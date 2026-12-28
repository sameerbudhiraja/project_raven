import { ownerOnly } from '../../middleware/auth.js';
import { noBody, noQuery, validateJsonRequest } from '../../middleware/validation.js';
import {
  issueChallenge,
  verifyHost,
  activateMonitor,
  runManualCheck,
  listMonitors,
  saveDraft,
  getMonitor,
  updateMonitorSettings,
  archiveMonitor,
} from './monitor.controller.js';

export function registerMonitorRoutes(
  router,
  { service, verification, manualChecks, cursorSecret },
) {
  router.get(
    '/apps/:appId/monitors',
    ownerOnly,
    noBody,
    listMonitors.bind(null, service, cursorSecret),
  );
  router.post(
    '/apps/:appId/monitors',
    ownerOnly,
    ...validateJsonRequest,
    saveDraft.bind(null, service),
  );
  router.get('/monitors/:monitorId', ownerOnly, noQuery, noBody, getMonitor.bind(null, service));
  router.patch(
    '/monitors/:monitorId',
    ownerOnly,
    ...validateJsonRequest,
    updateMonitorSettings.bind(null, service),
  );
  router.delete(
    '/monitors/:monitorId',
    ownerOnly,
    noQuery,
    noBody,
    archiveMonitor.bind(null, service),
  );

  router.post(
    '/monitors/:monitorId/challenges',
    ownerOnly,
    ...validateJsonRequest,
    issueChallenge.bind(null, verification),
  );
  router.post(
    '/monitors/:monitorId/verify',
    ownerOnly,
    ...validateJsonRequest,
    verifyHost.bind(null, verification),
  );
  router.post(
    '/monitors/:monitorId/activate',
    ownerOnly,
    ...validateJsonRequest,
    activateMonitor.bind(null, service),
  );
  router.post(
    '/monitors/:monitorId/check',
    ownerOnly,
    ...validateJsonRequest,
    runManualCheck.bind(null, manualChecks),
  );
}
