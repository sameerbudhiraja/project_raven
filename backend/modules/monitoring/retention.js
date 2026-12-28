import { dayMs } from '../../utils/time.js';
import { checkRetentionDays, historyRetentionDays } from './rules.js';

export async function pruneHistory(db, nowMs = Date.now()) {
  const checksBefore = new Date(nowMs - checkRetentionDays * dayMs);
  const historyBefore = new Date(nowMs - historyRetentionDays * dayMs);
  await db.checkJob.deleteMany({
    where: { state: { in: ['FINAL', 'CANCELLED'] }, scheduledAt: { lt: checksBefore } },
  });
  await db.hourlyStat.deleteMany({ where: { hour: { lt: historyBefore } } });
  await db.incident.deleteMany({
    where: { state: 'RESOLVED', resolvedAt: { lt: historyBefore } },
  });
}
