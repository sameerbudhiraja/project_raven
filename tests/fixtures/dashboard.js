import { randomUUID } from 'node:crypto';
import { ApplicationService } from '../../backend/modules/applications/application.service.js';
import { setTimeout as delay } from 'node:timers/promises';
import { database } from '../../backend/database/connection.js';
import { createScheduledJob } from '../../backend/modules/monitoring/job.repository.js';
import { runCheck } from '../../backend/modules/monitoring/check.service.js';
import { testUrl } from './database.js';

// Advance one browser fixture's schedule without touching other test accounts.
export async function runDashboardCycle(appId) {
  const db = database(testUrl());
  const sql = db.client;
  try {
    const monitor = await sql.monitor.findFirstOrThrow({
      where: {
        appId,
        application: { owner: { clerkSubject: 'user_raven_browser' } },
        url: 'https://browser.example.com/health',
        state: 'ACTIVE',
      },
    });
    const statuses = [200, 200, 503, 503, 200, 200, 200, 200];
    const start = Date.now() - statuses.length * monitor.intervalSec * 1000;
    await sql.monitor.update({ where: { id: monitor.id }, data: { nextDueAt: new Date(start) } });
    for (const status of statuses) {
      const slot = await sql.$transaction(async (tx) => {
        const current = await tx.monitor.findUniqueOrThrow({ where: { id: monitor.id } });
        return createScheduledJob(tx, current, current.nextDueAt);
      });
      await runCheck(
        sql,
        slot.id,
        {
          get: async () => {
            await delay(status === 503 ? 95 : 20);
            return { status, body: '{}' };
          },
        },
        () => slot.scheduledAt,
      );
    }
  } finally {
    await db.close();
  }
}

// A failed browser assertion must not leave an active slot in the shared test database.
export async function cleanupDashboardFixture(serviceName, clerkSubject = 'user_raven_browser') {
  if (!/^temp-[a-f0-9-]{36}$/.test(serviceName))
    throw new Error('Expected a dashboard test application.');
  const db = database(testUrl());
  try {
    const app = await db.client.application.findFirst({
      where: { serviceName, owner: { clerkSubject }, deletingAt: null },
      select: { id: true, owner: { select: { id: true, role: true } } },
    });
    if (app)
      await new ApplicationService(db.client).erase(app.owner, app.id, app.id, true, randomUUID());
  } finally {
    await db.close();
  }
}

export async function createAdminFixture(serviceName) {
  const db = database(testUrl());
  const clerkSubject = 'user_raven_admin_' + randomUUID();
  try {
    await db.client.account.create({
      data: {
        clerkSubject,
        role: 'admin',
        applications: {
          create: {
            serviceName,
            environment: 'production',
            monitors: {
              create: Array.from({ length: 25 }, (_, index) => ({
                url: 'https://browser.example.com/seed/' + index,
                expectedStatus: 200,
                intervalSec: 300,
              })),
            },
          },
        },
      },
    });
    return clerkSubject;
  } finally {
    await db.close();
  }
}
