import { checkSelect, incidentSelect } from '../history/history.repository.js';
import { ApiError } from '../../utils/apiError.js';

function ownedMonitors(ownerId) {
  return { application: { ownerId, deletingAt: null }, state: { not: 'ARCHIVED' } };
}

export function listDashboardMonitors(db, ownerId) {
  return db.monitor.findMany({
    where: ownedMonitors(ownerId),
    select: {
      id: true,
      url: true,
      state: true,
      health: true,
      coverage: true,
      incidentId: true,
      recoveryAt: true,
      version: true,
      nextDueAt: true,
      intervalSec: true,
      application: { select: { id: true, serviceName: true, environment: true } },
    },
    orderBy: [{ application: { serviceName: 'asc' } }, { url: 'asc' }, { id: 'asc' }],
  });
}

// Scope in SQL so large accounts do not need one bound parameter per monitor.
// Group the original samples at all four levels so no percentile is averaged.
export function aggregateChecks(db, ownerId, { from, to, bucketMs }) {
  return db.$queryRaw`
    WITH slots AS (
      SELECT "monitorId", outcome, "scheduledAt", "intervalSec",
        CASE WHEN status IS NOT NULL THEN "durationMs" END AS latency,
        LEAD("scheduledAt") OVER (PARTITION BY "monitorId" ORDER BY "scheduledAt") AS next_slot
      FROM "CheckJob"
      WHERE "monitorId" IN (
        SELECT m.id FROM "Monitor" m JOIN "Application" a ON a.id = m."appId"
        WHERE a."ownerId" = ${ownerId} AND a."deletingAt" IS NULL AND m.state <> 'ARCHIVED'
      ) AND state = 'FINAL'
        AND "scheduledAt" >= ${from} AND "scheduledAt" < ${to}
    ), samples AS (
      SELECT "monitorId", outcome, latency,
        FLOOR(EXTRACT(EPOCH FROM ("scheduledAt" - ${from}::timestamptz)) * 1000 / ${bucketMs})::int AS bucket,
        EXTRACT(EPOCH FROM (LEAST(
          "scheduledAt" + "intervalSec" * INTERVAL '1 second', next_slot, ${to}::timestamptz
        ) - "scheduledAt")) * 1000 AS weight_ms
      FROM slots
    )
    SELECT "monitorId", bucket,
      COUNT(*) FILTER (WHERE outcome='PASS')::int AS pass,
      COUNT(*) FILTER (WHERE outcome='FAIL')::int AS fail,
      COUNT(*) FILTER (WHERE outcome='UNKNOWN')::int AS unknown,
      COALESCE(SUM(weight_ms) FILTER (WHERE outcome='PASS'),0)::float8 AS "passedMs",
      COALESCE(SUM(weight_ms) FILTER (WHERE outcome='FAIL'),0)::float8 AS "failedMs",
      COUNT(latency)::int AS "durationCount", AVG(latency)::float8 AS "meanMs",
      percentile_disc(0.50) WITHIN GROUP (ORDER BY latency) AS "p50Ms",
      percentile_disc(0.95) WITHIN GROUP (ORDER BY latency) AS "p95Ms",
      percentile_disc(0.99) WITHIN GROUP (ORDER BY latency) AS "p99Ms"
    FROM samples
    GROUP BY GROUPING SETS ((), ("monitorId"), (bucket), ("monitorId", bucket))`;
}

export function countFailures(db, ownerId, { from, to }) {
  return db.checkJob.groupBy({
    by: ['monitorId', 'reason'],
    where: {
      monitor: ownedMonitors(ownerId),
      state: 'FINAL',
      outcome: 'FAIL',
      scheduledAt: { gte: from, lt: to },
    },
    _count: true,
  });
}

function olderThan(field, after) {
  if (!after) return {};
  return {
    OR: [{ [field]: { lt: after.createdAt } }, { [field]: after.createdAt, id: { lt: after.id } }],
  };
}

export async function readHistory(db, ownerId, collection, filters, range, after, take) {
  const { monitorId } = filters;
  const monitor = ownedMonitors(ownerId);
  if (
    monitorId &&
    !(await db.monitor.findUnique({ where: { id: monitorId, ...monitor }, select: { id: true } }))
  )
    throw new ApiError(404, 'NOT_FOUND', 'Monitor not found.');
  const scope = { monitorId, monitor };
  if (collection === 'checks') {
    return db.checkJob.findMany({
      where: {
        ...scope,
        state: 'FINAL',
        outcome: filters.outcome,
        scheduledAt: { gte: range.from, lt: range.to },
        ...olderThan('scheduledAt', after),
      },
      select: { ...checkSelect, monitorId: true },
      orderBy: [{ scheduledAt: 'desc' }, { id: 'desc' }],
      take,
    });
  }
  return db.incident.findMany({
    where: {
      ...scope,
      state: filters.state,
      openedAt: { lt: range.to },
      AND: [
        { OR: [{ resolvedAt: null }, { resolvedAt: { gte: range.from } }] },
        olderThan('openedAt', after),
      ],
    },
    select: incidentSelect,
    orderBy: [{ openedAt: 'desc' }, { id: 'desc' }],
    take,
  });
}
