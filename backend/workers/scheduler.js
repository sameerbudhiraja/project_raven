import { Queue } from 'bullmq';
import { setTimeout as delay } from 'node:timers/promises';
import { publishChecks } from '../modules/monitoring/schedule.service.js';
import { pruneHistory } from '../modules/monitoring/retention.js';
import { hourMs } from '../utils/time.js';

export async function runScheduler({ db, queueName, connection, lifecycle, report }) {
  const queue = new Queue(queueName, {
    connection: { ...connection, maxRetriesPerRequest: 1, enableOfflineQueue: false },
  });
  queue.on('error', report);
  let nextPruneMs = 0;
  while (!lifecycle.isStopping) {
    try {
      await publishChecks(db, (id) =>
        queue.add('check', { id }, { removeOnComplete: true, removeOnFail: 100 }),
      );
      if (Date.now() >= nextPruneMs) {
        await pruneHistory(db);
        nextPruneMs = Date.now() + hourMs;
      }
      lifecycle.lastSuccessMs = Date.now();
    } catch (error) {
      report(error);
    }
    await delay(1000);
  }
  await queue.close();
}
