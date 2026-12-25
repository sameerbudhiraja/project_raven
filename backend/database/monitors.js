import { dayMs } from '../utils/time.js';
import { Prisma } from '@prisma/client';
import { cancelJobs } from '../monitoring/schedule.js';
import { firstDue } from '../monitoring/rules.js';
import { receipts } from './receipts.js';
import { ownedApplication } from './applications.js';

function find(db, ownerId, id) {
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

function transaction(db) {
  return {
    ...receipts(db),
    async find(ownerId, id) {
      await db.$queryRaw`SELECT m.id FROM "Monitor" m JOIN "Application" a ON a.id=m."appId" WHERE m.id=${id} AND a."ownerId"=${ownerId} AND a."deletingAt" IS NULL FOR UPDATE OF m`;
      return find(db, ownerId, id);
    },
    async activate(row, limit) {
      await db.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(7219301)`;
      if ((await db.monitor.count({ where: { state: 'ACTIVE' } })) >= limit) return null;
      return db.monitor.update({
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
    },
    application(scope) {
      return db.application.findUnique({ where: ownedApplication(scope), select: { id: true } });
    },
    countLive(ownerId) {
      return db.monitor.count({ where: { application: { ownerId }, state: { not: 'ARCHIVED' } } });
    },
    insert(appId, input) {
      return db.monitor.create({ data: { appId, ...input }, select: { id: true } });
    },
    pending(monitorId) {
      return db.challenge.findFirst({ where: { monitorId, usedAt: null } });
    },
    async issue(data) {
      await db.challenge.deleteMany({ where: { monitorId: data.monitorId } });
      return db.challenge.create({ data });
    },
    async consume(id, monitorId, host, now) {
      const cancelled = await cancelJobs(db, monitorId);
      await db.challenge.update({
        where: { id, monitorId, usedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now },
      });
      return db.monitor.update({
        where: { id: monitorId },
        data: {
          ...(cancelled.count ? { coverage: 'UNKNOWN', candidateAt: null, recoveryAt: null } : {}),
          verifiedHost: host,
          proofUntil: new Date(now.getTime() + 30 * dayMs),
          version: { increment: 1 },
        },
      });
    },
    async change(scope, { id, version, changes, shouldResetProof, shouldSchedule, intervalSec }) {
      await cancelJobs(db, id);
      if (shouldResetProof) await db.challenge.deleteMany({ where: { monitorId: id } });
      return db.monitor.update({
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
    },
    audit({ ownerId, appId }, resource, action, requestId) {
      return db.auditEvent.create({
        data: { actor: ownerId, appId, resource, action, result: 'success', requestId },
      });
    },
  };
}

export function monitors(db) {
  return {
    find: (ownerId, id) => find(db, ownerId, id),
    list(scope, state, take, after) {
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
    },
    transaction(work) {
      return db.$transaction((tx) => work(transaction(tx)));
    },
  };
}
