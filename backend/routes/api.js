import { historyController } from '../controllers/history.js';
import { monitorController } from '../controllers/monitor.js';
import { Router } from 'express';
import { applicationController } from '../controllers/application.js';
import { getCurrentUser } from '../controllers/user.js';
import { ownerOnly } from '../middleware/auth.js';
import { noBody, noQuery, validateJsonRequest } from '../middleware/validation.js';

// All routes here run after authentication and rate limiting under /api/v1.
export function apiRoutes(service, monitorService, proofs, history, cursorSecret) {
  const router = Router({ caseSensitive: true, strict: true });
  const applications = applicationController(service, cursorSecret);

  router.get('/me', noQuery, noBody, getCurrentUser);

  router.get('/apps', ownerOnly, noBody, applications.list);
  router.post('/apps', ownerOnly, ...validateJsonRequest, applications.create);
  router.get('/apps/:appId', ownerOnly, noQuery, noBody, applications.get);
  router.delete('/apps/:appId', ownerOnly, noQuery, noBody, applications.erase);
  router.patch('/apps/:appId', ownerOnly, ...validateJsonRequest, applications.updatePreferences);

  const monitors = monitorController(monitorService, proofs, cursorSecret);
  router.get('/apps/:appId/monitors', ownerOnly, noBody, monitors.list);
  router.post('/apps/:appId/monitors', ownerOnly, ...validateJsonRequest, monitors.create);
  router.get('/monitors/:monitorId', ownerOnly, noQuery, noBody, monitors.get);
  router.patch('/monitors/:monitorId', ownerOnly, ...validateJsonRequest, monitors.update);
  router.delete('/monitors/:monitorId', ownerOnly, noQuery, noBody, monitors.archive);

  router.post('/monitors/:monitorId/challenges', ownerOnly, ...validateJsonRequest, monitors.issue);
  router.post('/monitors/:monitorId/verify', ownerOnly, ...validateJsonRequest, monitors.verify);
  router.post(
    '/monitors/:monitorId/activate',
    ownerOnly,
    ...validateJsonRequest,
    monitors.activate,
  );
  router.post('/monitors/:monitorId/check', ownerOnly, ...validateJsonRequest, monitors.check);

  const records = historyController(history, cursorSecret);
  router.get('/monitors/:monitorId/checks', ownerOnly, noBody, records.checks);
  router.get('/monitors/:monitorId/series', ownerOnly, noBody, records.series);
  router.get('/apps/:appId/incidents', ownerOnly, noBody, records.incidents);
  return router;
}
