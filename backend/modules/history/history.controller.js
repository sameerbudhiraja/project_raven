import { monitorParams } from '../../../shared/schemas/monitor.schema.js';
import { appParams } from '../../../shared/schemas/common.schema.js';
import {
  checksQuery,
  seriesQuery,
  incidentsQuery,
} from '../../../shared/schemas/history.schema.js';
import { parse } from '../../middleware/validation.js';

export async function getChecks(history, req, res) {
  const { monitorId } = parse(monitorParams, req.params);
  const query = parse(checksQuery, req.query);
  res.json(await history.getChecks(res.locals.principal.id, monitorId, query));
}

export async function getSeries(history, req, res) {
  const { monitorId } = parse(monitorParams, req.params);
  const query = parse(seriesQuery, req.query);
  res.json(await history.getSeries(res.locals.principal.id, monitorId, query));
}

export async function getIncidents(history, req, res) {
  const { appId } = parse(appParams, req.params);
  const query = parse(incidentsQuery, req.query);
  res.json(await history.getIncidents(res.locals.principal.id, appId, query));
}
