import {
  latencyBoundsMs,
  ratios,
  checkRetentionDays,
  historyRetentionDays,
} from '../monitoring/rules.js';
import { ApiError } from '../../utils/apiError.js';
import { hourMs, dayMs } from '../../utils/time.js';
import { cursors } from '../../utils/pagination.js';
import { listChecks, listHourlyStats, listIncidents } from './history.repository.js';

function parseRange(query, days, isHourly = false) {
  const now = Date.now();
  const defaultStart = isHourly ? Math.floor(now / hourMs) * hourMs - 23 * hourMs : now - dayMs;
  const gte = new Date(query.from ?? defaultStart);
  const lt = query.to ? new Date(query.to) : new Date(now);
  if (
    !!query.from !== !!query.to ||
    gte >= lt ||
    gte.getTime() < now - days * dayMs - 1000 ||
    lt.getTime() > now + 1000
  )
    throw new ApiError(422, 'RANGE', 'Supply a valid UTC time range within retention.');
  return { gte, lt };
}

function historyPage(rows, limit, dateField, codec, ownerId) {
  const items = rows.slice(0, limit);
  if (rows.length <= limit) return { items, next: null };
  const last = items.at(-1);
  const next = codec.encode(ownerId, { id: last.id, createdAt: last[dateField] });
  return { items, next };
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

export function summarizeHour({
  hour,
  pass,
  fail,
  unknown,
  durationCount,
  durationSumMs,
  histogram,
}) {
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
}

export class HistoryService {
  constructor(db, cursorSecret) {
    this.db = db;
    this.cursorSecret = cursorSecret;
  }

  async getChecks(ownerId, monitorId, query) {
    const { cursor, limit, ...filters } = query;
    const codec = cursors(this.cursorSecret, 'checks:' + monitorId + JSON.stringify(filters));
    const range = parseRange(filters, checkRetentionDays);
    const rows = await listChecks(
      this.db,
      ownerId,
      monitorId,
      range,
      limit + 1,
      codec.decode(ownerId, cursor),
    );
    return historyPage(rows, limit, 'scheduledAt', codec, ownerId);
  }

  async getSeries(ownerId, monitorId, query) {
    const rows = await listHourlyStats(
      this.db,
      ownerId,
      monitorId,
      parseRange(query, historyRetentionDays, true),
    );
    return { items: rows.map(summarizeHour) };
  }

  async getIncidents(ownerId, appId, query) {
    const { cursor, limit, ...filters } = query;
    const { from, to, monitorId, state } = filters;
    const codec = cursors(this.cursorSecret, 'incidents:' + appId + JSON.stringify(filters));
    const range = from || to ? parseRange(filters, historyRetentionDays) : undefined;
    const rows = await listIncidents(
      this.db,
      ownerId,
      appId,
      { monitorId, state },
      range,
      limit + 1,
      codec.decode(ownerId, cursor),
    );
    return historyPage(rows, limit, 'openedAt', codec, ownerId);
  }
}
