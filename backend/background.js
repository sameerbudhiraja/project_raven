import { PrismaClient } from '@prisma/client';
import { Queue, Worker } from 'bullmq';
import { setTimeout as delay } from 'node:timers/promises';
import { createServer } from 'node:http';
import { monitoring } from './monitoring/schedule.js';
import { network } from './probes/network.js';
import { apiLogger, errorClass } from './config/logger.js';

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
const tasks = monitoring(db);
const connection = {
  host: process.env.REDIS_HOST,
  port: Number(process.env.REDIS_PORT ?? 6379),
  connectTimeout: 3000,
};
const queueName = 'raven-checks';
let isStopping = false;
let lastSuccessMs = 0;
const health = createServer((_req, res) => {
  res.writeHead(!isStopping && Date.now() - lastSuccessMs < 30000 ? 200 : 503);
  res.end();
});
health.listen(3081, '127.0.0.1');
process.once('SIGTERM', () => {
  isStopping = true;
});
process.once('SIGINT', () => {
  isStopping = true;
});

async function scheduler() {
  const queue = new Queue(queueName, {
    connection: { ...connection, maxRetriesPerRequest: 1, enableOfflineQueue: false },
  });
  queue.on('error', report);
  let nextPruneMs = 0;
  while (!isStopping) {
    try {
      await tasks.publish((id) =>
        queue.add('check', { id }, { removeOnComplete: true, removeOnFail: 100 }),
      );
      if (Date.now() >= nextPruneMs) {
        await tasks.prune();
        nextPruneMs = Date.now() + 3600000;
      }
      lastSuccessMs = Date.now();
    } catch (error) {
      report(error);
    }
    await delay(1000);
  }
  await queue.close();
}

async function worker() {
  if (!process.env.EGRESS_ORIGIN) throw new Error('Missing outbound service');
  const transport = network(process.env.EGRESS_ORIGIN);
  const worker = new Worker(
    queueName,
    async (job) => {
      if (typeof job.data.id === 'string') await tasks.work(job.data.id, transport);
    },
    { connection, concurrency: 16 },
  );
  worker.on('error', report);
  worker.on('failed', (_job, error) => report(error));
  while (!isStopping) {
    try {
      await db.$queryRaw`SELECT 1`;
      if ((await worker.client).status === 'ready' && worker.isRunning())
        lastSuccessMs = Date.now();
    } catch (error) {
      report(error);
    }
    await delay(2000);
  }
  await worker.close();
}
try {
  await (role === 'scheduler' ? scheduler() : worker());
} finally {
  health.close();
  await db.$disconnect();
}
