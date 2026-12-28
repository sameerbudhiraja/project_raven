import { PrismaClient } from '@prisma/client';
import { createServer } from 'node:http';
import { runScheduler } from './workers/scheduler.js';
import { runCheckWorker } from './workers/check.worker.js';
import { apiLogger, errorClass } from './config/logger.js';
import { network } from './probes/network.js';

const role = process.argv[2];
if (
  !['scheduler', 'worker'].includes(role ?? '') ||
  !process.env.REDIS_HOST ||
  !process.env.DATABASE_URL
)
  throw new Error('Missing background service configuration');
const logger = apiLogger('info', role);
function report(error) {
  logger.error('monitoring error', {
    errorClass: errorClass(error),
  });
}
const db = new PrismaClient();
const connection = {
  host: process.env.REDIS_HOST,
  port: Number(process.env.REDIS_PORT ?? 6379),
  connectTimeout: 3000,
};
const lifecycle = { isStopping: false, lastSuccessMs: 0 };
const health = createServer((_req, res) => {
  const healthy = !lifecycle.isStopping && Date.now() - lifecycle.lastSuccessMs < 30_000;
  res.writeHead(healthy ? 200 : 503);
  res.end();
});
health.listen(3081, '127.0.0.1');

function stop() {
  lifecycle.isStopping = true;
}
process.once('SIGTERM', stop);
process.once('SIGINT', stop);

const options = { db, queueName: 'raven-checks', connection, lifecycle, report };
try {
  if (role === 'scheduler') {
    await runScheduler(options);
  } else {
    if (!process.env.EGRESS_ORIGIN) throw new Error('Missing outbound service');
    await runCheckWorker(options, network(process.env.EGRESS_ORIGIN));
  }
} finally {
  health.close();
  await db.$disconnect();
}
