import { test, expect } from 'vitest';
import { transition, ratios, firstDue } from '../../backend/modules/monitoring/rules.js';

test('gaps break both streaks without closing incidents', () => {
  const blank = {
    candidateAt: null,
    recoveryAt: null,
    coverage: 'UNKNOWN',
    health: null,
    incidentId: null,
  };
  const at = new Date();
  const first = transition(blank, 'FAIL', at);
  expect(first.state.health).toBe('SUSPECT');
  const gap = transition({ ...first.state, incidentId: null }, 'UNKNOWN', at);
  expect(gap.state.candidateAt).toBeNull();
  expect(transition({ ...gap.state, incidentId: null }, 'FAIL', at).event).toBeNull();
  const open = transition({ ...first.state, incidentId: null }, 'FAIL', at);
  expect(open.event).toBe('OPENED');
  let row = { ...open.state, incidentId: 'incident' };
  for (const outcome of ['FAIL', 'PASS', 'UNKNOWN', 'PASS']) {
    const result = transition(row, outcome, at);
    expect(result.event).toBeNull();
    expect(result.state.health).toBe('DOWN');
    row = { ...result.state, incidentId: 'incident' };
  }
  expect(transition(row, 'PASS', at).event).toBe('RESOLVED');
});
test('sample uptime and coverage handle empty history and gaps independently', () => {
  expect(ratios({ pass: 3, fail: 2, unknown: 1 })).toEqual({ uptime: 0.6, coverage: 5 / 6 });
  expect(ratios({ pass: 0, fail: 0, unknown: 1 })).toEqual({ uptime: null, coverage: 0 });
  expect(ratios({ pass: 0, fail: 0, unknown: 0 })).toEqual({ uptime: null, coverage: null });
});
test('first due time spreads monitors over one interval', () => {
  const epoch = new Date(0);
  const times = Array.from({ length: 100 }, (_, i) => firstDue(String(i), 300, epoch).getTime());
  expect(Math.max(...times)).toBeLessThanOrEqual(300000);
  expect(Math.min(...times)).toBeGreaterThan(0);
  expect(new Set(times).size).toBeGreaterThan(60);
});
