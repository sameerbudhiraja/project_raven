import { ownerOnly } from '../../middleware/auth.js';
import { noBody } from '../../middleware/validation.js';
import { getDashboard, getDashboardChecks, getDashboardIncidents } from './dashboard.controller.js';

export function registerDashboardRoutes(router, service) {
  router.get('/dashboard', ownerOnly, noBody, getDashboard.bind(null, service));
  router.get('/dashboard/checks', ownerOnly, noBody, getDashboardChecks.bind(null, service));
  router.get('/dashboard/incidents', ownerOnly, noBody, getDashboardIncidents.bind(null, service));
}
