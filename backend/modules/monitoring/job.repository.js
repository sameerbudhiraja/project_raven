/**
 * States -
 *    READY - JOB is waiting to be picked by the worker
 *    LEASED - JOB is picked (Temp) by the the worker
 *    CANCLED - JOB is cancelled and should not be processed
 */

// Reusable query filter
const pending = { state: { in: ['READY', 'LEASED'] } };

/**
 * Prisma Transaction Client - tx
 * Help to perform many transaction from one client and easy to roll back all if error happens
 * 
 * monitorId for which monitor the jobs are cancelled.
 */
export async function cancelJobs(tx, monitorId) {
  return tx.checkJob.updateMany({
    where: { monitorId, ...pending },
    data: { state: 'CANCELLED', leaseToken: null, leaseUntil: null },
  });
}

// cancle all the jobs and pause the monitor.
export async function suspendMonitor(tx, row) {
  await cancelJobs(tx, row.id);
  await tx.monitor.update({
    where: { id: row.id },
    data: {
      state: 'PAUSED',
      nextDueAt: null,
      version: { increment: 1 }, // prevent the old jobs to update the mointoring after the monitor is expired
      coverage: 'UNKNOWN',
      candidateAt: null,
      recoveryAt: null,
    },
  });
}

// DB level lock for all the running and due monitors
export function lockDueMonitors(tx, now) {
  return tx.$queryRaw`
        SELECT m.* FROM "Monitor" m WHERE m.state='ACTIVE' AND (
          m."proofUntil" <= ${now} OR m."nextDueAt" <= ${now} OR EXISTS (
            SELECT 1 FROM "CheckJob" j WHERE j."monitorId"=m.id AND j.state IN ('READY','LEASED') AND j."dispatchAt" <= ${now}
          )) ORDER BY m."nextDueAt",m.id LIMIT 24 FOR UPDATE SKIP LOCKED`;
}

// lock monitor of specific job
export async function lockJobMonitor(tx, id) {
  const [row] =
    await tx.$queryRaw`SELECT m.* FROM "Monitor" m INNER JOIN "CheckJob" j ON j."monitorId" = m.id WHERE j.id=${id} FOR UPDATE OF m`;
  return row;
}

export function findJob(tx, id) {
  return tx.checkJob.findUnique({ where: { id } });
}

export function findPendingJob(tx, monitorId) {
  return tx.checkJob.findFirst({ where: { monitorId, ...pending } });
}

export async function createScheduledJob(tx, row, now) {
  const scheduledAt = row.nextDueAt;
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

// Returned a claimed job to waiting state so i can be processes again.
export function releaseJob(tx, id, dispatchAt) {
  return tx.checkJob.update({
    where: { id },
    data: { state: 'READY', leaseToken: null, leaseUntil: null, dispatchAt },
  });
}

// Temp claim job
export function leaseJob(tx, id, token, now, until) {
  return tx.checkJob.update({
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
}

// mark when the ready job is plublished to queu
export function markPublished(db, id, publishedAt) {
  return db.checkJob.updateMany({ where: { id, state: 'READY' }, data: { publishedAt } });
}
