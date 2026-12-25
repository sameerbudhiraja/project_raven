import { history } from './history.js';
import { Prisma, PrismaClient } from '@prisma/client';
import { monitors } from './monitors.js';
import { accounts } from './accounts.js';
import { applications } from './applications.js';

export function database(url) {
  const db = new PrismaClient({ datasourceUrl: url });
  return {
    history: history(db),
    accounts: accounts(db),
    applications: applications(db),
    monitors: monitors(db),
    async ready() {
      await db.$queryRaw`SELECT a.id,b."serviceName",c."requestId",d.digest,d."monitorId",m.version,m."nextDueAt",m."proofUntil",d.response,v.digest FROM "Account" a, "Application" b, "AuditEvent" c, "Idempotency" d, "Monitor" m, "Challenge" v LIMIT 0`;
    },
    close: () => db.$disconnect(),
  };
}

export function isDatabaseUnavailable(error) {
  return (
    error instanceof Prisma.PrismaClientInitializationError ||
    (error instanceof Prisma.PrismaClientKnownRequestError &&
      ['P1001', 'P1002', 'P1008', 'P1017', 'P2021', 'P2022', 'P2024', 'P2028'].includes(error.code))
  );
}
