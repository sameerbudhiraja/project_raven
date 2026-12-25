import { latencyBoundsMs, ratios } from '../monitoring/rules.js';
import { ApiError } from '../utils/apiError.js';

function requireResource(value) {
  if (!value) throw new ApiError(404, 'NOT_FOUND', 'Resource not found.');
  return value;
}
function estimateP95(histogram, durationCount) {
  if (!durationCount) return null;
  const rank = Math.ceil(durationCount * 0.95);
  let count = 0;
  for (const [index, samples] of histogram.entries()) {
    count += samples;
    if (count >= rank) return latencyBoundsMs[index] ?? null;
  }
  return null;
}

const incidentSelect = {
  id: true,
  monitorId: true,
  state: true,
  reason: true,
  firstFailedAt: true,
  openedAt: true,
  recoveredAt: true,
  resolvedAt: true,
};

export function history(db) {
  return {
    async checks(ownerId, id, range, take, after) {
      const row = await db.monitor.findUnique({
        where: { id, application: { ownerId, deletingAt: null } },
        select: {
          jobs: {
            where: {
              state: 'FINAL',
              scheduledAt: { ...range, ...(after ? { lt: after.createdAt } : {}) },
            },
            select: {
              id: true,
              version: true,
              scheduledAt: true,
              observedAt: true,
              outcome: true,
              reason: true,
              status: true,
              durationMs: true,
            },
            orderBy: { scheduledAt: 'desc' },
            take,
          },
        },
      });
      return requireResource(row).jobs;
    },
    async series(ownerId, id, range) {
      const row = await db.monitor.findUnique({
        where: { id, application: { ownerId, deletingAt: null } },
        select: { hours: { where: { hour: range }, orderBy: { hour: 'asc' } } },
      });
      return requireResource(row).hours.map(
        ({ hour, pass, fail, unknown, durationCount, durationSumMs, histogram }) => {
          return {
            hour,
            pass,
            fail,
            unknown,
            ...ratios({ pass, fail, unknown }),
            durationCount,
            meanMs: durationCount ? durationSumMs / durationCount : null,
            p95MsApprox: estimateP95(histogram, durationCount),
          };
        },
      );
    },
    async incidents(ownerId, id, filters, openedAt, take, after) {
      const app = await db.application.findUnique({
        where: {
          id,
          ownerId,
          deletingAt: null,
          ...(filters.monitorId ? { monitors: { some: { id: filters.monitorId } } } : {}),
        },
        select: { id: true },
      });
      requireResource(app);
      return db.incident.findMany({
        where: {
          appId: id,
          monitor: { application: { ownerId, deletingAt: null } },
          ...filters,
          openedAt,
          OR: after
            ? [
                { openedAt: { lt: after.createdAt } },
                { openedAt: after.createdAt, id: { lt: after.id } },
              ]
            : undefined,
        },
        select: incidentSelect,
        orderBy: [{ openedAt: 'desc' }, { id: 'desc' }],
        take,
      });
    },
  };
}
