-- CreateEnum
CREATE TYPE "Health" AS ENUM ('UP', 'SUSPECT', 'DOWN');

-- CreateEnum
CREATE TYPE "Coverage" AS ENUM ('UNKNOWN', 'KNOWN');

-- CreateEnum
CREATE TYPE "Outcome" AS ENUM ('PASS', 'FAIL', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "JobState" AS ENUM ('READY', 'LEASED', 'FINAL', 'CANCELLED');

-- CreateEnum
CREATE TYPE "IncidentState" AS ENUM ('OPEN', 'RESOLVED');

-- CreateEnum
CREATE TYPE "EventKind" AS ENUM ('OPENED', 'RESOLVED');

-- CreateEnum
CREATE TYPE "IntentState" AS ENUM ('PENDING', 'SKIPPED');

-- AlterTable
ALTER TABLE "Monitor" ADD COLUMN     "candidateAt" TIMESTAMPTZ(3),
ADD COLUMN     "coverage" "Coverage" NOT NULL DEFAULT 'UNKNOWN',
ADD COLUMN     "health" "Health",
ADD COLUMN     "incidentId" VARCHAR(64),
ADD COLUMN     "nextDueAt" TIMESTAMPTZ(3),
ADD COLUMN     "recoveryAt" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "CheckJob" (
    "id" VARCHAR(64) NOT NULL,
    "appId" VARCHAR(64) NOT NULL,
    "monitorId" VARCHAR(64) NOT NULL,
    "version" INTEGER NOT NULL,
    "intervalSec" INTEGER NOT NULL,
    "scheduledAt" TIMESTAMPTZ(3) NOT NULL,
    "state" "JobState" NOT NULL DEFAULT 'READY',
    "dispatchAt" TIMESTAMPTZ(3) NOT NULL,
    "publishedAt" TIMESTAMPTZ(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "leaseToken" UUID,
    "leaseUntil" TIMESTAMPTZ(3),
    "startedAt" TIMESTAMPTZ(3),
    "observedAt" TIMESTAMPTZ(3),
    "outcome" "Outcome",
    "reason" VARCHAR(40),
    "status" INTEGER,
    "durationMs" INTEGER,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CheckJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HourlyStat" (
    "appId" VARCHAR(64) NOT NULL,
    "monitorId" VARCHAR(64) NOT NULL,
    "hour" TIMESTAMPTZ(3) NOT NULL,
    "pass" INTEGER NOT NULL DEFAULT 0,
    "fail" INTEGER NOT NULL DEFAULT 0,
    "unknown" INTEGER NOT NULL DEFAULT 0,
    "durationCount" INTEGER NOT NULL DEFAULT 0,
    "durationSumMs" INTEGER NOT NULL DEFAULT 0,
    "histogram" INTEGER[],

    CONSTRAINT "HourlyStat_pkey" PRIMARY KEY ("monitorId","hour")
);

-- CreateTable
CREATE TABLE "Incident" (
    "id" VARCHAR(64) NOT NULL,
    "appId" VARCHAR(64) NOT NULL,
    "monitorId" VARCHAR(64) NOT NULL,
    "state" "IncidentState" NOT NULL DEFAULT 'OPEN',
    "version" INTEGER NOT NULL,
    "reason" VARCHAR(40) NOT NULL,
    "firstFailedAt" TIMESTAMPTZ(3) NOT NULL,
    "openedAt" TIMESTAMPTZ(3) NOT NULL,
    "recoveredAt" TIMESTAMPTZ(3),
    "resolvedAt" TIMESTAMPTZ(3),

    CONSTRAINT "Incident_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IncidentEvent" (
    "id" VARCHAR(64) NOT NULL,
    "appId" VARCHAR(64) NOT NULL,
    "incidentId" VARCHAR(64) NOT NULL,
    "kind" "EventKind" NOT NULL,
    "occurredAt" TIMESTAMPTZ(3) NOT NULL,
    "jobId" VARCHAR(64) NOT NULL,
    "delivery" "IntentState" NOT NULL,
    "analysis" "IntentState" NOT NULL,

    CONSTRAINT "IncidentEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CheckJob_state_dispatchAt_idx" ON "CheckJob"("state", "dispatchAt");

-- CreateIndex
CREATE INDEX "CheckJob_scheduledAt_idx" ON "CheckJob"("scheduledAt");

-- CreateIndex
CREATE UNIQUE INDEX "CheckJob_monitorId_scheduledAt_key" ON "CheckJob"("monitorId", "scheduledAt");

-- CreateIndex
CREATE INDEX "HourlyStat_hour_idx" ON "HourlyStat"("hour");

-- CreateIndex
CREATE INDEX "Incident_appId_openedAt_id_idx" ON "Incident"("appId", "openedAt" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "Incident_monitorId_openedAt_idx" ON "Incident"("monitorId", "openedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Incident_appId_id_key" ON "Incident"("appId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "IncidentEvent_incidentId_kind_key" ON "IncidentEvent"("incidentId", "kind");

-- AddForeignKey
ALTER TABLE "CheckJob" ADD CONSTRAINT "CheckJob_appId_monitorId_fkey" FOREIGN KEY ("appId", "monitorId") REFERENCES "Monitor"("appId", "id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "HourlyStat" ADD CONSTRAINT "HourlyStat_appId_monitorId_fkey" FOREIGN KEY ("appId", "monitorId") REFERENCES "Monitor"("appId", "id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Incident" ADD CONSTRAINT "Incident_appId_monitorId_fkey" FOREIGN KEY ("appId", "monitorId") REFERENCES "Monitor"("appId", "id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "IncidentEvent" ADD CONSTRAINT "IncidentEvent_appId_incidentId_fkey" FOREIGN KEY ("appId", "incidentId") REFERENCES "Incident"("appId", "id") ON DELETE CASCADE ON UPDATE RESTRICT;

CREATE INDEX "active_schedule" ON "Monitor" ("nextDueAt") WHERE state='ACTIVE';
CREATE UNIQUE INDEX "one_open_incident" ON "Incident" ("monitorId") WHERE state='OPEN';
CREATE UNIQUE INDEX "one_unfinished_slot" ON "CheckJob" ("monitorId") WHERE state IN ('READY','LEASED');
ALTER TABLE "Monitor" ADD CONSTRAINT "valid_schedule" CHECK (
  (state='ACTIVE') = ("nextDueAt" IS NOT NULL) AND (state<>'ACTIVE' OR "verifiedHost" IS NOT NULL));
ALTER TABLE "CheckJob" ADD CONSTRAINT "valid_slot" CHECK (
  (state='FINAL') = (outcome IS NOT NULL) AND
  (state='LEASED') = ("leaseToken" IS NOT NULL) AND
  (state='LEASED') = ("leaseUntil" IS NOT NULL) AND
  attempts BETWEEN 0 AND 3 AND "intervalSec" IN (300,600,900));
