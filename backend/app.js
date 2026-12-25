import { network as defaultNetwork } from './probes/network.js';
import { ProofService } from './services/hostVerification.js';
import express from 'express';
import { authenticate } from './middleware/auth.js';
import { errorHandler } from './middleware/errorHandler.js';
import { rateLimit } from './middleware/rateLimit.js';
import { requestLogger } from './middleware/requestLogger.js';
import { checkBodySize } from './middleware/validation.js';
import { apiRoutes } from './routes/api.js';
import { healthRoutes } from './routes/health.js';
import { MonitorService } from './services/monitor.js';
import { ApplicationService } from './services/application.js';
import { AuthService } from './services/auth.js';
import { ApiError } from './utils/apiError.js';

export function createApp({
  db,
  logger,
  origin,
  cursorSecret,
  verify,
  network = defaultNetwork(),
}) {
  const app = express();
  const auth = new AuthService(verify, db.accounts);
  const applications = new ApplicationService(db.applications);
  let isStopping = false;

  app.disable('x-powered-by');
  app.enable('case sensitive routing');
  app.enable('strict routing');
  app.use(requestLogger(logger), checkBodySize);

  app.use((_req, _res, next) => {
    if (isStopping) throw new ApiError(503, 'PROCESS_STOPPING', 'Process stopping.');
    next();
  });

  app.use(healthRoutes(db));

  app.use(
    '/api/v1',
    authenticate(auth, origin),
    rateLimit(),
    apiRoutes(
      applications,
      new MonitorService(db.monitors, network),
      new ProofService(db.monitors, network),
      db.history,
      cursorSecret,
    ),
  );

  app.use(() => {
    throw new ApiError(404, 'NOT_FOUND', 'Route not found.');
  });

  app.use(errorHandler(logger));

  return {
    app,
    stop() {
      isStopping = true;
    },
  };
}
