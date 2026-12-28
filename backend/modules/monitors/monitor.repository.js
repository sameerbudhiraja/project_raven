import { dayMs } from '../../utils/time.js';
import { Prisma } from '@prisma/client';
import { cancelJobs } from '../monitoring/job.repository.js';
import { firstDue } from '../monitoring/rules.js';
import { ownedApplication } from '../applications/application.repository.js';

export function findMonitor(db, ownerId, id) {
  return db.monitor.findUnique({
    where: { id, application: { ownerId, deletingAt: null } },
  });
}

function monitorChanges(changes, shouldResetProof) {
  if (changes === 'archive') return { state: 'ARCHIVED' };
  if (changes === 'pause') return { state: 'PAUSED' };
  return {
    ...changes,
    assertion: changes.assertion === null ? Prisma.DbNull : changes.assertion,
    health: null,
    ...(shouldResetProof ? { state: 'DRAFT' } : {}),
  };
}

export function listMonitors(db, scope, state, take, after) {
  return db.application.findUnique({
    where: ownedApplication(scope),
    select: {
      monitors: {
        where: {
          state: state ?? { not: 'ARCHIVED' },
          OR: after
            ? [
                { createdAt: { lt: after.createdAt } },
                { createdAt: after.createdAt, id: { lt: after.id } },
              ]
            : undefined,
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take,
      },
    },
  });
}

export async function lockMonitor(tx, ownerId, id) {
  await tx.$queryRaw`SELECT m.id FROM "Monitor" m JOIN "Application" a ON a.id=m."appId" WHERE m.id=${id} AND a."ownerId"=${ownerId} AND a."deletingAt" IS NULL FOR UPDATE OF m`;
  return findMonitor(tx, ownerId, id);
}

export async function activateMonitor(tx, row, role, limit) {
  if (role !== 'admin') {
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(7219301)`;
    const active = await tx.monitor.count({
      where: { state: 'ACTIVE', application: { owner: { role: { not: 'admin' } } } },
    });
    if (active >= limit) return null;
  }
  return tx.monitor.update({
    where: { id: row.id },
    data: {
      state: 'ACTIVE',
      nextDueAt: firstDue(row.id, row.intervalSec),
      version: { increment: 1 },
      coverage: 'UNKNOWN',
      candidateAt: null,
      recoveryAt: null,
    },
  });
}

export function findParentApplication(tx, scope) {
  return tx.application.findUnique({ where: ownedApplication(scope), select: { id: true } });
}

export function countLiveMonitors(tx, ownerId) {
  return tx.monitor.count({ where: { application: { ownerId }, state: { not: 'ARCHIVED' } } });
}

export function insertMonitor(tx, appId, input) {
  return tx.monitor.create({ data: { appId, ...input }, select: { id: true } });
}

export function findPendingChallenge(tx, monitorId) {
  return tx.challenge.findFirst({ where: { monitorId, usedAt: null } });
}

export async function replaceChallenge(tx, data) {
  await tx.challenge.deleteMany({ where: { monitorId: data.monitorId } });
  return tx.challenge.create({ data });
}

export async function consumeChallenge(tx, id, monitorId, host, now) {
  const cancelled = await cancelJobs(tx, monitorId);
  await tx.challenge.update({
    where: { id, monitorId, usedAt: null, expiresAt: { gt: now } },
    data: { usedAt: now },
  });
  return tx.monitor.update({
    where: { id: monitorId },
    data: {
      ...(cancelled.count ? { coverage: 'UNKNOWN', candidateAt: null, recoveryAt: null } : {}),
      verifiedHost: host,
      proofUntil: new Date(now.getTime() + 30 * dayMs),
      version: { increment: 1 },
    },
  });
}

export async function updateMonitor(
  tx,
  scope,
  { id, version, changes, shouldResetProof, shouldSchedule, intervalSec },
) {
  await cancelJobs(tx, id);
  if (shouldResetProof) await tx.challenge.deleteMany({ where: { monitorId: id } });
  return tx.monitor.update({
    where: { id, version, application: ownedApplication(scope) },
    data: {
      ...monitorChanges(changes, shouldResetProof),
      nextDueAt: shouldSchedule ? firstDue(id, intervalSec) : null,
      coverage: 'UNKNOWN',
      candidateAt: null,
      recoveryAt: null,
      ...(shouldResetProof ? { verifiedHost: null, proofUntil: null } : {}),
      version: { increment: 1 },
    },
  });
}
