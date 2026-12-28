import {
  dashboardQuery,
  dashboardChecksQuery,
  dashboardIncidentsQuery,
} from '../../../shared/schemas/dashboard.schema.js';
import { parse } from '../../middleware/validation.js';

export async function getDashboard(service, req, res) {
  res.json(await service.overview(res.locals.principal.id, parse(dashboardQuery, req.query)));
}

export async function getDashboardChecks(service, req, res) {
  const query = parse(dashboardChecksQuery, req.query);
  res.json(await service.history(res.locals.principal.id, 'checks', query));
}

export async function getDashboardIncidents(service, req, res) {
  const query = parse(dashboardIncidentsQuery, req.query);
  res.json(await service.history(res.locals.principal.id, 'incidents', query));
}
