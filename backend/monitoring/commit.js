import { hourMs } from '../utils/time.js';
import { latencyBoundsMs, transition } from './rules.js';

// Called only under the monitor row lock. Slot, counters, incident and intents
// commit together. The one-unfinished-slot index keeps observations in order.
export async function finalize(tx, row, job, sample, now) {
  const { id: monitorId, appId } = row;
  const { state, event } = transition(row, sample.outcome, now);
  let incidentId = row.incidentId;
  if (event) {
    const app = await tx.application.findUniqueOrThrow({
      where: { id: appId },
      select: { emailEnabled: true, aiEnabled: true },
    });
    if (event === 'OPENED') {
      const incident = await tx.incident.create({
        data: {
          appId,
          monitorId,
          version: row.version,
          reason: sample.reason,
          firstFailedAt: row.candidateAt,
          openedAt: now,
        },
      });
      incidentId = incident.id;
    } else {
      await tx.incident.update({
        where: { id: incidentId, state: 'OPEN' },
        data: { state: 'RESOLVED', recoveredAt: row.recoveryAt, resolvedAt: now },
      });
    }
    await tx.incidentEvent.create({
      data: {
        appId,
        incidentId,
        kind: event,
        jobId: job.id,
        occurredAt: now,
        delivery: app.emailEnabled ? 'PENDING' : 'SKIPPED',
        analysis: event === 'OPENED' && app.aiEnabled ? 'PENDING' : 'SKIPPED',
      },
    });
    if (event === 'RESOLVED') incidentId = null;
  }
  await tx.checkJob.update({
    where: { id: job.id },
    data: { ...sample, state: 'FINAL', observedAt: now, leaseToken: null, leaseUntil: null },
  });
  await tx.monitor.update({ where: { id: monitorId }, data: { ...state, incidentId } });
  await updateHourlyStats(tx, job, sample);
}

async function updateHourlyStats(tx, job, sample) {
  const { monitorId, appId } = job;
  const timestamp = new Date(Math.floor(job.scheduledAt.getTime() / hourMs) * hourMs);
  const key = { monitorId, hour: timestamp };
  const previous = await tx.hourlyStat.findUnique({ where: { monitorId_hour: key } });
  const histogram = previous?.histogram ?? latencyBoundsMs.map(() => 0);
  const durationMs = sample.status === null ? null : sample.durationMs;
  if (durationMs !== null) {
    const index = latencyBoundsMs.findIndex((bound) => durationMs <= bound);
    const bin = index < 0 ? latencyBoundsMs.length - 1 : index;
    histogram[bin]++;
  }
  const values = {
    pass: (previous?.pass ?? 0) + Number(sample.outcome === 'PASS'),
    fail: (previous?.fail ?? 0) + Number(sample.outcome === 'FAIL'),
    unknown: (previous?.unknown ?? 0) + Number(sample.outcome === 'UNKNOWN'),
    durationCount: (previous?.durationCount ?? 0) + Number(durationMs !== null),
    durationSumMs: (previous?.durationSumMs ?? 0) + (durationMs ?? 0),
    histogram,
  };
  await tx.hourlyStat.upsert({
    where: { monitorId_hour: key },
    create: { ...key, appId, ...values },
    update: values,
  });
}
