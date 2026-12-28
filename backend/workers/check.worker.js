import { Worker } from 'bullmq';
import { setTimeout as delay } from 'node:timers/promises';
import { runCheck } from '../modules/monitoring/check.service.js';

export async function runCheckWorker({ db, queueName, connection, lifecycle, report }, transport) {
  const worker = new Worker(
    queueName,
    async (job) => {
      if (typeof job.data.id === 'string') await runCheck(db, job.data.id, transport);
    },
    { connection, concurrency: 16 },
  );
  worker.on('error', report);
  worker.on('failed', (_job, error) => report(error));
  while (!lifecycle.isStopping) {
    try {
      await db.$queryRaw`SELECT 1`;
      if ((await worker.client).status === 'ready' && worker.isRunning())
        lifecycle.lastSuccessMs = Date.now();
    } catch (error) {
      report(error);
    }
    await delay(2000);
  }
  await worker.close();
}
