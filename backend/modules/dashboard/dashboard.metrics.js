import { ratios, checkRetentionDays } from '../monitoring/rules.js';
import { minuteMs, hourMs, dayMs } from '../../utils/time.js';

const windows = {
  '1h': { duration: hourMs, bucketMinutes: 5 },
  '24h': { duration: dayMs, bucketMinutes: 60 },
  '7d': { duration: checkRetentionDays * dayMs, bucketMinutes: 360 },
};

export function dashboardRange(window, to) {
  const { duration, bucketMinutes } = windows[window];
  const bucketMs = bucketMinutes * minuteMs;
  return {
    from: new Date(to.getTime() - duration),
    to,
    bucketMs,
    bucketCount: duration / bucketMs,
  };
}

export function metrics({
  pass = 0,
  fail = 0,
  unknown = 0,
  passedMs = 0,
  failedMs = 0,
  durationCount = 0,
  meanMs = null,
  p50Ms = null,
  p95Ms = null,
  p99Ms = null,
} = {}) {
  const knownMs = passedMs + failedMs;
  return {
    total: pass + fail + unknown,
    pass,
    fail,
    unknown,
    ...ratios({ pass, fail, unknown }),
    availability: knownMs ? passedMs / knownMs : null,
    durationCount,
    meanMs,
    p50Ms,
    p95Ms,
    p99Ms,
  };
}

function report({ from, bucketCount, bucketMs }) {
  const series = Array.from({ length: bucketCount }, (_, index) => ({
    start: new Date(from.getTime() + index * bucketMs),
    ...metrics(),
  }));
  return { metrics: metrics(), series, failures: [] };
}

export function summarizeDashboard(monitors, rows, failures, range) {
  const overall = report(range);
  const items = monitors.map(({ recoveryAt, ...monitor }) => ({
    ...monitor,
    recovering: !!recoveryAt,
    ...report(range),
  }));
  const byMonitor = new Map(items.map((item) => [item.id, item]));
  for (const row of rows) {
    const target = row.monitorId === null ? overall : byMonitor.get(row.monitorId);
    if (row.bucket === null) target.metrics = metrics(row);
    else Object.assign(target.series[row.bucket], metrics(row));
  }
  const totals = new Map();
  for (const { monitorId, reason, _count } of failures) {
    const label = reason ?? 'UNSPECIFIED';
    byMonitor.get(monitorId).failures.push({ reason: label, count: _count });
    totals.set(label, (totals.get(label) ?? 0) + _count);
  }
  overall.failures = Array.from(totals, ([reason, count]) => ({ reason, count }));
  for (const item of [overall, ...items]) {
    item.failures.sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason));
  }
  return {
    from: range.from,
    to: range.to,
    bucketMinutes: range.bucketMs / minuteMs,
    activeCount: items.filter((item) => item.state === 'ACTIVE').length,
    openIncidentCount: items.filter((item) => item.incidentId).length,
    overall,
    monitors: items,
  };
}
