import { ownerOnly } from '../../middleware/auth.js';
import { noBody } from '../../middleware/validation.js';
import { getChecks, getSeries, getIncidents } from './history.controller.js';

export function registerHistoryRoutes(router, history) {
  router.get('/monitors/:monitorId/checks', ownerOnly, noBody, getChecks.bind(null, history));
  router.get('/monitors/:monitorId/series', ownerOnly, noBody, getSeries.bind(null, history));
  router.get('/apps/:appId/incidents', ownerOnly, noBody, getIncidents.bind(null, history));
}
