import { expect, test } from 'vitest';
import { HistoryService, summarizeHour } from '../../backend/modules/history/history.service.js';
import { dayMs } from '../../backend/utils/time.js';

test('hourly history separates uptime, coverage and completed-response latency', () => {
  const hour = new Date('2026-12-01T00:00:00Z');
  expect(
    summarizeHour({
      hour,
      pass: 15,
      fail: 5,
      unknown: 5,
      durationCount: 20,
      durationSumMs: 1200,
      histogram: [18, 1, 0, 1, 0, 0, 0, 0, 0, 0],
    }),
  ).toEqual({
    hour,
    pass: 15,
    fail: 5,
    unknown: 5,
    durationCount: 20,
    uptime: 0.75,
    coverage: 0.8,
    meanMs: 60,
    p95MsApprox: 100,
  });
  expect(
    summarizeHour({
      hour,
      pass: 0,
      fail: 0,
      unknown: 2,
      durationCount: 0,
      durationSumMs: 0,
      histogram: [],
    }),
  ).toMatchObject({ uptime: null, coverage: 0, meanMs: null, p95MsApprox: null });
});

test('history rejects incomplete, reversed and out-of-retention ranges before querying', async () => {
  const history = new HistoryService({}, 'fixture');
  const to = new Date().toISOString();
  const from = new Date(Date.now() - 8 * dayMs).toISOString();
  const invalid = { status: 422, code: 'RANGE' };
  await expect(history.getChecks('owner', 'monitor', { from, to, limit: 1 })).rejects.toMatchObject(
    invalid,
  );
  await expect(history.getSeries('owner', 'monitor', { from: to, to: from })).rejects.toMatchObject(
    invalid,
  );
  await expect(history.getIncidents('owner', 'app', { from, limit: 1 })).rejects.toMatchObject(
    invalid,
  );
});
