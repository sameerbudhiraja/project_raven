import { test, expect } from 'vitest';
import { dashboardQuery } from '../../shared/schemas/dashboard.schema.js';
import {
  dashboardRange,
  metrics,
  summarizeDashboard,
} from '../../backend/modules/dashboard/dashboard.metrics.js';

test('coverage and availability keep absent, uncertain and failing samples distinct', () => {
  expect(metrics()).toMatchObject({
    total: 0,
    uptime: null,
    coverage: null,
    availability: null,
    p95Ms: null,
  });
  expect(metrics({ unknown: 2 })).toMatchObject({
    total: 2,
    uptime: null,
    coverage: 0,
    availability: null,
  });
  expect(metrics({ fail: 1, failedMs: 1000 })).toMatchObject({
    uptime: 0,
    coverage: 1,
    availability: 0,
  });
  expect(
    metrics({ pass: 1, fail: 1, unknown: 1, passedMs: 300000, failedMs: 60000 }),
  ).toMatchObject({
    total: 3,
    uptime: 0.5,
    coverage: 2 / 3,
    availability: 5 / 6,
  });
});

test.each([
  ['1h', 12, 5],
  ['24h', 24, 60],
  ['7d', 28, 360],
])(
  '%s preserves every empty bucket and aligns the end to the snapshot',
  (window, count, minutes) => {
    const to = new Date('2026-12-27T12:17:45.657Z');
    const range = dashboardRange(window, to);
    const { overall } = summarizeDashboard([], [], [], range);
    expect(overall.series).toHaveLength(count);
    expect(overall.series.at(-1).start.getTime() + minutes * 60000).toBe(to.getTime());
    expect(overall.series[0].start).toEqual(range.from);
    expect(overall.series.every((row) => row.meanMs === null && row.uptime === null)).toBe(true);
  },
);

test('only retained windows and explicit query fields are supported', () => {
  expect(dashboardQuery.parse({})).toEqual({ window: '24h' });
  for (const query of [{ window: '8d' }, { ownerId: 'other' }, { window: ['1h', '7d'] }])
    expect(dashboardQuery.safeParse(query).success).toBe(false);
});
