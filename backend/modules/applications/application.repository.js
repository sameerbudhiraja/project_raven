import { Prisma } from '@prisma/client';
import { ApiError } from '../../utils/apiError.js';

const summary = { id: true, serviceName: true, environment: true };
const receipt = { id: true, aiEnabled: true, emailEnabled: true };
export function ownedApplication({ ownerId, appId }) {
  return { id: appId, ownerId, deletingAt: null };
}

export function findApplication(db, scope) {
  return db.application.findUnique({
    where: ownedApplication(scope),
    select: { ...summary, ...receipt },
  });
}

export function listApplications(db, ownerId, take, after) {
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
}

export async function insertApplication(tx, ownerId, { serviceName, environment }) {
  try {
    return await tx.application.create({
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
}

export async function updatePreferences(tx, scope, { aiEnabled, emailEnabled }) {
  return tx.application.update({
    where: ownedApplication(scope),
    data: { aiEnabled, emailEnabled },
    select: receipt,
  });
}

export async function eraseApplication(tx, scope) {
  const { ownerId, appId } = scope;
  await tx.application.update({
    where: ownedApplication(scope),
    data: {
      deletingAt: new Date(),
      serviceName: '_' + appId,
      aiEnabled: false,
      emailEnabled: false,
    },
  });
  await tx.idempotency.deleteMany({
    where: { ownerId, resultRef: appId, monitorId: { not: null } },
  });
  await tx.monitor.deleteMany({ where: { appId } });
}
