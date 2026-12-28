import { z } from 'zod';
import { id, listQuery, nextCursor } from './common.schema.js';
import { observation } from './monitor.schema.js';

const range = { from: z.iso.datetime().optional(), to: z.iso.datetime().optional() };
export const checksQuery = listQuery.extend(range);
export const seriesQuery = z.strictObject({ ...range, bucket: z.literal('hour').default('hour') });
export const incidentsQuery = listQuery.extend({
  ...range,
  monitorId: id.optional(),
  state: z.enum(['OPEN', 'RESOLVED']).optional(),
});
export const checksPage = z.strictObject({
  items: z.array(
    z.strictObject({
      id,
      scheduledAt: z.iso.datetime(),
      observedAt: z.iso.datetime(),
      version: z.int(),
      outcome: observation.shape.outcome,
      reason: z.string(),
      status: z.int().nullable(),
      durationMs: z.int().nullable(),
    }),
  ),
  next: nextCursor,
});
export const series = z.strictObject({
  items: z.array(
    z.strictObject({
      hour: z.iso.datetime(),
      pass: z.int(),
      fail: z.int(),
      unknown: z.int(),
      uptime: z.number().nullable(),
      coverage: z.number().nullable(),
      durationCount: z.int(),
      meanMs: z.number().nullable(),
      p95MsApprox: z.number().nullable(),
    }),
  ),
});
export const incidentPage = z.strictObject({
  items: z.array(
    z.strictObject({
      id,
      monitorId: id,
      state: z.enum(['OPEN', 'RESOLVED']),
      reason: z.string(),
      firstFailedAt: z.iso.datetime(),
      openedAt: z.iso.datetime(),
      recoveredAt: z.iso.datetime().nullable(),
      resolvedAt: z.iso.datetime().nullable(),
    }),
  ),
  next: nextCursor,
});
