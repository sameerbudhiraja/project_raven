import {
  monitorParams,
  appParams,
  checksQuery,
  seriesQuery,
  incidentsQuery,
} from '../../api-schemas.js';
import { cursors } from '../utils/pagination.js';
import { ApiError } from '../utils/apiError.js';
import { parse } from '../middleware/validation.js';
import { hourMs, dayMs } from '../utils/time.js';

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

export function historyController(history, secret) {
  return {
    async checks(req, res) {
      const { monitorId } = parse(monitorParams, req.params);
      const ownerId = res.locals.principal.id;
      const { cursor, limit, ...filters } = parse(checksQuery, req.query);
      const codec = cursors(secret, 'checks:' + monitorId + JSON.stringify(filters));
      const rows = await history.checks(
        ownerId,
        monitorId,
        parseRange(filters, 7),
        limit + 1,
        codec.decode(ownerId, cursor),
      );
      res.json(historyPage(rows, limit, 'scheduledAt', codec, ownerId));
    },
    async series(req, res) {
      const { monitorId } = parse(monitorParams, req.params);
      const query = parse(seriesQuery, req.query);
      res.json({
        items: await history.series(
          res.locals.principal.id,
          monitorId,
          parseRange(query, 90, true),
        ),
      });
    },
    async incidents(req, res) {
      const { appId } = parse(appParams, req.params);
      const ownerId = res.locals.principal.id;
      const { cursor, limit, ...filters } = parse(incidentsQuery, req.query);
      const { from, to, monitorId, state } = filters;
      const codec = cursors(secret, 'incidents:' + appId + JSON.stringify(filters));
      const rows = await history.incidents(
        ownerId,
        appId,
        { monitorId, state },
        from || to ? parseRange(filters, 90) : undefined,
        limit + 1,
        codec.decode(ownerId, cursor),
      );
      res.json(historyPage(rows, limit, 'openedAt', codec, ownerId));
    },
  };
}
