import { randomUUID } from 'node:crypto';
import { minuteMs } from '../../utils/time.js';
import { findJob, lockJobMonitor, suspendMonitor, leaseJob, releaseJob } from './job.repository.js';
import { canRunChecks, maxAttempts, maxJobAgeMs } from './rules.js';
import { gap, probe } from './probe.js';
import { finalize } from './finalize.js';

const leaseMs = 20_000;
const retryDelayMs = 2_000;
const systemClock = () => new Date();

async function withLockedJob(db, id, clock, logic) {
  // STEP: 8 return row and token (lock and validate and then run claiming logic and then return the claimed monitor and unique token).
  return db.$transaction(async (tx) => {
    // STEP: 3 started locking and validating monitor for job
    const row = await lockJobMonitor(tx, id);
    if (!row || row.state !== 'ACTIVE') return;
    const job = await findJob(tx, id);
    if (!job || job.version !== row.version || job.state === 'CANCELLED' || job.state === 'FINAL')
      return;
    const now = clock();
    if (!canRunChecks(row, row.ownerRole, now)) {
      await suspendMonitor(tx, row);
      return;
    }

    // STEP: 4 started claiming the monitor (lease).
    // STEP: 7 return the row and token
    return logic(tx, row, job, now);
  });
}

export function claimCheck(db, id, clock = systemClock) {
  // STEP: 5 started leasing the monitor
  const claimingLogic = async (tx, row, job, now) => {
    if (job.state !== 'READY' || job.scheduledAt > now || job.attempts >= maxAttempts) return;
    if (now.getTime() - job.scheduledAt.getTime() >= minuteMs) {
      await finalize(tx, row, job, gap('MISSED'), now);
      return;
    }
    const token = randomUUID();
    const until = new Date(
      Math.min(now.getTime() + leaseMs, job.scheduledAt.getTime() + maxJobAgeMs),
    );
    await leaseJob(tx, id, token, now, until);

    // STEP: 6 Return the claimed monitor row and unique lease token
    return { row, token };
  };

  // STEP: 2 Enters and Executes the withLockedJob() with claimingLogic as argument.
  return withLockedJob(db, id, clock, claimingLogic);
}

export function finishCheck(db, id, token, result, clock = systemClock) {
  return withLockedJob(db, id, clock, async (tx, row, job, now) => {
    if (job.state !== 'LEASED' || job.leaseToken !== token || job.leaseUntil <= now) return;
    if (
      result.reason === 'UNAVAILABLE' &&
      job.attempts < maxAttempts &&
      now.getTime() + retryDelayMs < job.scheduledAt.getTime() + minuteMs
    ) {
      await releaseJob(tx, id, new Date(now.getTime() + retryDelayMs));
      return;
    }
    await finalize(tx, row, job, result, now);
  });
}

export async function runCheck(db, id, network, clock = systemClock) {
  // STEP: 1 Enter ClaimCheck
  // STEP: 9 got leased monitor with unique token in lease variable.
  const lease = await claimCheck(db, id, clock);

  if (!lease) return;

  // return { status, reason, outcome: reason === 'PASS' ? 'PASS' : 'FAIL' };
  const result = await probe(lease.row, network);

  // finilize the result in the DB -> PASS or FAIL or Incident etc.
  await finishCheck(db, id, lease.token, result, clock);
}
