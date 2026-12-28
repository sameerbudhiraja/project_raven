import { Router } from 'express';
import { noBody, noQuery } from '../middleware/validation.js';
import { getCurrentUser } from '../modules/auth/auth.controller.js';
import { ApplicationService } from '../modules/applications/application.service.js';
import { registerApplicationRoutes } from '../modules/applications/application.routes.js';
import { DashboardService } from '../modules/dashboard/dashboard.service.js';
import { registerDashboardRoutes } from '../modules/dashboard/dashboard.routes.js';
import { HistoryService } from '../modules/history/history.service.js';
import { registerHistoryRoutes } from '../modules/history/history.routes.js';
import { registerMonitorRoutes } from '../modules/monitors/monitor.routes.js';
import { MonitorService } from '../modules/monitors/monitor.service.js';
import { VerificationService } from '../modules/monitors/verification.service.js';
import { ManualCheckService } from '../modules/monitors/manualCheck.service.js';
import { HostLimits } from '../modules/monitors/hostLimits.js';

export function apiRoutes({ db, network, cursorSecret }) {
  const router = Router({ caseSensitive: true, strict: true });
  const limits = new HostLimits();

  router.get('/me', noQuery, noBody, getCurrentUser);
  registerApplicationRoutes(router, new ApplicationService(db), cursorSecret);
  registerMonitorRoutes(router, {
    service: new MonitorService(db, network),
    verification: new VerificationService(db, network, limits),
    manualChecks: new ManualCheckService(db, network, limits),
    cursorSecret,
  });
  registerDashboardRoutes(router, new DashboardService(db, cursorSecret));
  registerHistoryRoutes(router, new HistoryService(db, cursorSecret));
  return router;
}
