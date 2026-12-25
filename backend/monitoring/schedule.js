import { randomUUID } from 'node:crypto';
import { dayMs, minuteMs } from '../utils/time.js';
import { hasProof } from './rules.js';
import { gap, probe } from './probe.js';
import { finalize } from './commit.js';

const maxAttempts = 3;
const leaseMs = 20_000;
const maxJobAgeMs = 75_000;
const retryDelayMs = 2_000;
const redispatchDelayMs = 5_000;
const unclaimed = { state: 'READY', leaseToken: null, leaseUntil: null };
const pending = { state: { in: ['READY', 'LEASED'] } };

export async function cancelJobs(tx, monitorId) {
  return tx.checkJob.updateMany({
    where: { monitorId, ...pending },
    data: { state: 'CANCELLED', leaseToken: null, leaseUntil: null },
  });
}
async function suspend(tx, row) {
  await cancelJobs(tx, row.id);
  await tx.monitor.update({
    where: { id: row.id },
    data: {
      state: 'PAUSED',
      nextDueAt: null,
      version: { increment: 1 },
      coverage: 'UNKNOWN',
      candidateAt: null,
      recoveryAt: null,
    },
  });
}

async function getDueJob(tx, row, now) {
  const job = await tx.checkJob.findFirst({ where: { monitorId: row.id, ...pending } });
  if (job?.version === row.version) return job;
  if (job) await cancelJobs(tx, row.id);

  const scheduledAt = row.nextDueAt;
  if (scheduledAt > now) return;
  const created = await tx.checkJob.create({
    data: {
      monitorId: row.id,
      appId: row.appId,
      version: row.version,
      intervalSec: row.intervalSec,
      scheduledAt,
      dispatchAt: now,
    },
  });
  await tx.monitor.update({
    where: { id: row.id },
    data: { nextDueAt: new Date(scheduledAt.getTime() + row.intervalSec * 1000) },
  });
  return created;
}

export function monitoring(db, clock = () => new Date()) {
  // Lease publication separately from execution. If Redis loses an accepted
  // message, dispatchAt makes the same durable job eligible for publication again.
  async function plan() {
    const now = clock();
    return db.$transaction(
      async (tx) => {
        const rows = await tx.$queryRaw`
        SELECT m.* FROM "Monitor" m WHERE m.state='ACTIVE' AND (
          m."proofUntil" <= ${now} OR m."nextDueAt" <= ${now} OR EXISTS (
            SELECT 1 FROM "CheckJob" j WHERE j."monitorId"=m.id AND j.state IN ('READY','LEASED') AND j."dispatchAt" <= ${now}
          )) ORDER BY m."nextDueAt",m.id LIMIT 24 FOR UPDATE SKIP LOCKED`;
        const dispatch = [];
        for (const row of rows) {
          if (!hasProof(row, now)) {
            await suspend(tx, row);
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
          if (
            now.getTime() - job.scheduledAt.getTime() >= minuteMs ||
            job.attempts >= maxAttempts
          ) {
            await finalize(tx, row, job, gap(job.attempts ? 'LEASE_EXPIRED' : 'MISSED'), now);
            continue;
          }
          if (job.dispatchAt <= now) {
            await tx.checkJob.update({
              where: { id: job.id },
              data: { ...unclaimed, dispatchAt: new Date(now.getTime() + redispatchDelayMs) },
            });
            dispatch.push(job.id);
          }
        }
        return dispatch;
      },
      { timeout: 10000 },
    );
  }
  async function withLockedJob(id, work) {
    return db.$transaction(async (tx) => {
      const [row] =
        await tx.$queryRaw`SELECT m.* FROM "Monitor" m INNER JOIN "CheckJob" j ON j."monitorId"=m.id WHERE j.id=${id} FOR UPDATE OF m`;
      if (!row || row.state !== 'ACTIVE') return;
      const job = await tx.checkJob.findUnique({ where: { id } });
      if (!job || job.version !== row.version || job.state === 'CANCELLED' || job.state === 'FINAL')
        return;
      const now = clock();
      if (!hasProof(row, now)) {
        await suspend(tx, row);
        return;
      }
      return work(tx, row, job, now);
    });
  }
  async function claim(id) {
    return withLockedJob(id, async (tx, row, job, now) => {
      if (job.state !== 'READY' || job.scheduledAt > now || job.attempts >= maxAttempts) return;
      if (now.getTime() - job.scheduledAt.getTime() >= minuteMs) {
        await finalize(tx, row, job, gap('MISSED'), now);
        return;
      }
      const token = randomUUID();
      const until = new Date(
        Math.min(now.getTime() + leaseMs, job.scheduledAt.getTime() + maxJobAgeMs),
      );
      await tx.checkJob.update({
        where: { id },
        data: {
          state: 'LEASED',
          leaseToken: token,
          leaseUntil: until,
          dispatchAt: until,
          attempts: { increment: 1 },
          startedAt: now,
        },
      });
      return { row, token };
    });
  }
  async function finish(id, token, result) {
    return withLockedJob(id, async (tx, row, job, now) => {
      if (job.state !== 'LEASED' || job.leaseToken !== token || job.leaseUntil <= now) return;
      if (
        result.reason === 'UNAVAILABLE' &&
        job.attempts < maxAttempts &&
        now.getTime() + retryDelayMs < job.scheduledAt.getTime() + minuteMs
      ) {
        await tx.checkJob.update({
          where: { id },
          data: { ...unclaimed, dispatchAt: new Date(now.getTime() + retryDelayMs) },
        });
        return;
      }
      await finalize(tx, row, job, result, now);
    });
  }
  return {
    plan,
    claim,
    finish,
    async work(id, network) {
      const lease = await claim(id);
      if (!lease) return;
      await finish(id, lease.token, await probe(lease.row, network));
    },
    async publish(send) {
      const ids = await plan();
      await Promise.all(
        ids.map(async (id) => {
          await send(id);
          await db.checkJob.updateMany({
            where: { id, state: 'READY' },
            data: { publishedAt: clock() },
          });
        }),
      );
    },
    async prune() {
      const now = clock().getTime();
      await db.checkJob.deleteMany({
        where: {
          state: { in: ['FINAL', 'CANCELLED'] },
          scheduledAt: { lt: new Date(now - 7 * dayMs) },
        },
      });
      await db.hourlyStat.deleteMany({ where: { hour: { lt: new Date(now - 90 * dayMs) } } });
      await db.incident.deleteMany({
        where: { state: 'RESOLVED', resolvedAt: { lt: new Date(now - 90 * dayMs) } },
      });
    },
  };
}
