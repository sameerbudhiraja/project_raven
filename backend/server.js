import { network } from './probes/network.js';
import { apiLogger, errorClass } from './config/logger.js';
import { database } from './database/connection.js';
import { clerkSession } from './modules/auth/clerk.js';
import { configSchema } from './config/env.js';
import { createApp } from './app.js';

const result = configSchema.safeParse(process.env);
if (!result.success) {
  apiLogger('error').error('Invalid environment', {
    fields: result.error.issues.map((issue) => issue.path.join('.')),
  });
  process.exit(1);
}

const config = result.data;
const logger = apiLogger(config.LOG_LEVEL);

const db = database(config.DATABASE_URL);

const verify = clerkSession({
  secretKey: config.CLERK_SECRET_KEY,
  publishableKey: config.CLERK_PUBLISHABLE_KEY,
  issuer: config.CLERK_ISSUER,
  origin: config.PUBLIC_ORIGIN,
  audience: config.CLERK_AUDIENCE,
});

const { app, stop } = createApp({
  db,
  network: network(config.EGRESS_ORIGIN),
  logger,
  verify,
  origin: config.PUBLIC_ORIGIN,
  cursorSecret: config.CURSOR_SECRET,
});

const server = app.listen(config.PORT, config.BIND_HOST, () =>
  logger.info('listening', { port: config.PORT }),
);

function shutdown() {
  stop();
  const timeout = setTimeout(() => {
    logger.error('Shutdown timed out');
    process.exit(1);
  }, 15_000);
  timeout.unref();
  server.close(async (serverError) => {
    try {
      await db.close();
      if (serverError) throw serverError;
      logger.info('stopped');
    } catch (error) {
      logger.error('Shutdown failed', {
        errorClass: errorClass(error),
      });
      process.exitCode = 1;
    } finally {
      clearTimeout(timeout);
    }
  });
}

process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);
