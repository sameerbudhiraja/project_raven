import { minuteMs } from '../../utils/time.js';
import {
  cancelJobs,
  lockDueMonitors,
  findPendingJob,
  createScheduledJob,
  releaseJob,
  markPublished,
  suspendMonitor,
} from './job.repository.js';
import { canRunChecks, maxAttempts, maxJobAgeMs } from './rules.js';
import { gap } from './probe.js';
import { finalize } from './finalize.js';

const redispatchDelayMs = 5_000;

async function getDueJob(tx, row, now) {
  const job = await findPendingJob(tx, row.id);
  if (job?.version === row.version) return job;
  if (job) await cancelJobs(tx, row.id);
  if (row.nextDueAt > now) return;
  return createScheduledJob(tx, row, now);
}

// Lease publication separately from execution. If Redis loses an accepted
// message, dispatchAt makes the same durable job eligible for publication again.
export function planChecks(db, now = new Date()) {
  return db.$transaction(
    async (tx) => {
      const rows = await lockDueMonitors(tx, now);
      const dispatch = [];
      for (const row of rows) {
        if (!canRunChecks(row, row.ownerRole, now)) {
          await suspendMonitor(tx, row);
          continue;
        }
        const job = await getDueJob(tx, row, now);
        if (!job) continue;
        if (
          job.state === 'LEASED' &&
          job.leaseUntil > now &&
          now.getTime() < job.scheduledAt.getTime() + maxJobAgeMs
        )
          continue;
        if (now.getTime() - job.scheduledAt.getTime() >= minuteMs || job.attempts >= maxAttempts) {
          await finalize(tx, row, job, gap(job.attempts ? 'LEASE_EXPIRED' : 'MISSED'), now);
          continue;
        }
        if (job.dispatchAt <= now) {
          await releaseJob(tx, job.id, new Date(now.getTime() + redispatchDelayMs));
          dispatch.push(job.id);
        }
      }
      return dispatch;
    },
    { timeout: 10000 },
  );
}

export async function publishChecks(db, send) {
  const ids = await planChecks(db);
  await Promise.all(
    ids.map(async (id) => {
      await send(id);
      await markPublished(db, id, new Date());
    }),
  );
}
