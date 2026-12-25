CREATE TYPE "MonitorState" AS ENUM ('DRAFT', 'ARCHIVED');

CREATE TABLE "Monitor" (
    "id" VARCHAR(64) PRIMARY KEY,
    "appId" VARCHAR(64) NOT NULL REFERENCES "Application"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    "url" VARCHAR(2048) NOT NULL,
    "expectedStatus" INTEGER NOT NULL CHECK ("expectedStatus" BETWEEN 200 AND 599),
    "intervalSec" INTEGER NOT NULL CHECK ("intervalSec" IN (300, 600, 900)),
    "assertion" JSONB CHECK (jsonb_typeof("assertion") = 'object'),
    "state" "MonitorState" NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 1 CHECK ("version" > 0),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL
);

CREATE UNIQUE INDEX "Monitor_appId_id_key" ON "Monitor"("appId", "id");
CREATE INDEX "Monitor_appId_state_createdAt_id_idx" ON "Monitor"("appId", "state", "createdAt" DESC, "id" DESC);

-- resultRef continues to identify the owned application for both kinds of receipt.
ALTER TABLE "Idempotency" ADD COLUMN "monitorId" VARCHAR(64),
  ADD CONSTRAINT "Idempotency_resultRef_monitorId_fkey" FOREIGN KEY ("resultRef", "monitorId")
    REFERENCES "Monitor"("appId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
