import { z } from 'zod';
import { id, listQuery, nextCursor } from './common.schema.js';
import { summary } from './application.schema.js';
import { monitor, observation } from './monitor.schema.js';
import { checksPage, incidentPage } from './history.schema.js';

export const dashboardWindows = ['1h', '24h', '7d'];
export const dashboardQuery = z.strictObject({ window: z.enum(dashboardWindows).default('24h') });
const historyQuery = listQuery.extend({ ...dashboardQuery.shape, monitorId: id.optional() });
export const dashboardChecksQuery = historyQuery.extend({
  outcome: observation.shape.outcome.optional(),
});
export const dashboardIncidentsQuery = historyQuery.extend({
  window: z.enum([...dashboardWindows, 'retained']).default('24h'),
  state: incidentPage.shape.items.element.shape.state.optional(),
});

const count = z.int().nonnegative();
const ratio = z.number().min(0).max(1).nullable();
const metrics = z.strictObject({
  total: count,
  pass: count,
  fail: count,
  unknown: count,
  coverage: ratio,
  uptime: ratio,
  availability: ratio,
  durationCount: count,
  meanMs: z.number().nonnegative().nullable(),
  p50Ms: count.nullable(),
  p95Ms: count.nullable(),
  p99Ms: count.nullable(),
});
const report = z.strictObject({
  metrics,
  series: z.array(metrics.extend({ start: z.iso.datetime() })),
  failures: z.array(z.strictObject({ reason: z.string(), count })),
});
export const dashboard = z.strictObject({
  from: z.iso.datetime(),
  to: z.iso.datetime(),
  bucketMinutes: z.int().positive(),
  activeCount: count,
  openIncidentCount: count,
  overall: report,
  monitors: z.array(
    monitor
      .pick({
        id: true,
        url: true,
        state: true,
        health: true,
        coverage: true,
        intervalSec: true,
        incidentId: true,
        recovering: true,
        nextDueAt: true,
        version: true,
      })
      .extend({ application: summary, ...report.shape }),
  ),
});
export const dashboardChecks = z.strictObject({
  items: z.array(checksPage.shape.items.element.extend({ monitorId: id })),
  next: nextCursor,
});
