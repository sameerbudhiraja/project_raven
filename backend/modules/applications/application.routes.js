import { cursors } from '../../utils/pagination.js';
import { ownerOnly } from '../../middleware/auth.js';
import { noBody, noQuery, validateJsonRequest } from '../../middleware/validation.js';
import {
  listApplications,
  registerApplication,
  getApplication,
  eraseApplication,
  updatePreferences,
} from './application.controller.js';

export function registerApplicationRoutes(router, service, cursorSecret) {
  const cursor = cursors(cursorSecret);
  router.get('/apps', ownerOnly, noBody, listApplications.bind(null, service, cursor));
  router.post('/apps', ownerOnly, ...validateJsonRequest, registerApplication.bind(null, service));
  router.get('/apps/:appId', ownerOnly, noQuery, noBody, getApplication.bind(null, service));
  router.delete('/apps/:appId', ownerOnly, noQuery, noBody, eraseApplication.bind(null, service));
  router.patch(
    '/apps/:appId',
    ownerOnly,
    ...validateJsonRequest,
    updatePreferences.bind(null, service),
  );
}
