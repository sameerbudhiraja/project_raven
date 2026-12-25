import { receipts } from './receipts.js';
import { Prisma } from '@prisma/client';
import { ApiError } from '../utils/apiError.js';

const summary = { id: true, serviceName: true, environment: true };
const receipt = { id: true, aiEnabled: true, emailEnabled: true };
export function ownedApplication({ ownerId, appId }) {
  return { id: appId, ownerId, deletingAt: null };
}

function findApplication(db) {
  return (scope) =>
    db.application.findUnique({
      where: ownedApplication(scope),
      select: { ...summary, ...receipt },
    });
}

function transactionQueries(db) {
  return {
    find: findApplication(db),
    ...receipts(db),
    async insert(ownerId, { serviceName, environment }) {
      try {
        return await db.application.create({
          data: { ownerId, serviceName, environment },
          select: receipt,
        });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
          throw new ApiError(
            409,
            'APP_EXISTS',
            'This service is already registered in that environment.',
            'serviceName',
            { cause: error },
          );
        throw error;
      }
    },
    async update(scope, { aiEnabled, emailEnabled }) {
      return db.application.update({
        where: ownedApplication(scope),
        data: { aiEnabled, emailEnabled },
        select: receipt,
      });
    },
    async erase(scope) {
      const { ownerId, appId } = scope;
      await db.application.update({
        where: ownedApplication(scope),
        data: {
          deletingAt: new Date(),
          serviceName: '_' + appId,
          aiEnabled: false,
          emailEnabled: false,
        },
      });
      await db.idempotency.deleteMany({
        where: { ownerId, resultRef: appId, monitorId: { not: null } },
      });
      await db.monitor.deleteMany({ where: { appId } });
    },
    async audit({ ownerId, appId }, action, requestId) {
      await db.auditEvent.create({
        data: { actor: ownerId, appId, action, resource: appId, result: 'success', requestId },
      });
    },
  };
}

export function applications(db) {
  return {
    find: findApplication(db),
    list(ownerId, take, after) {
      return db.application.findMany({
        where: {
          ownerId,
          deletingAt: null,
          OR: after
            ? [
                { createdAt: { lt: after.createdAt } },
                { createdAt: after.createdAt, id: { lt: after.id } },
              ]
            : undefined,
        },
        select: { ...summary, createdAt: true },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take,
      });
    },
    transaction(work) {
      return db.$transaction((tx) => work(transactionQueries(tx)));
    },
  };
}
