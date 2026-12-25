-- Retain the FK anchor for immutable audits, replacing the original slug with
-- a unique value outside the set of names an owner can register.
ALTER TABLE "Application" DROP CONSTRAINT "application_slug",
  ADD CONSTRAINT "application_slug" CHECK (
    ("deletingAt" IS NULL AND "serviceName" ~ '^[a-z0-9]+(-[a-z0-9]+)*$') OR
    ("deletingAt" IS NOT NULL AND "serviceName" = '_' || id AND NOT "aiEnabled" AND NOT "emailEnabled")
  );
DROP TRIGGER application_identity ON "Application";
CREATE TRIGGER application_identity BEFORE UPDATE ON "Application"
  FOR EACH ROW WHEN (
    OLD."deletingAt" IS NOT NULL OR
    (OLD.id, OLD."ownerId", OLD.environment) IS DISTINCT FROM (NEW.id, NEW."ownerId", NEW.environment) OR
    (OLD."serviceName" <> NEW."serviceName" AND NEW."deletingAt" IS NULL)
  ) EXECUTE FUNCTION reject_mutation();

ALTER TABLE "Idempotency" ADD COLUMN "response" JSONB;
ALTER TABLE "Monitor" ADD COLUMN "verifiedHost" VARCHAR(253), ADD COLUMN "proofUntil" TIMESTAMPTZ(3),
  ADD CONSTRAINT "proof_pair" CHECK (("verifiedHost" IS NULL) = ("proofUntil" IS NULL));

CREATE TYPE "ProofMethod" AS ENUM ('dns', 'http');
CREATE TABLE "Challenge" (
  "id" VARCHAR(64) PRIMARY KEY,
  "appId" VARCHAR(64) NOT NULL,
  "monitorId" VARCHAR(64) NOT NULL,
  "host" VARCHAR(253) NOT NULL,
  "method" "ProofMethod" NOT NULL,
  "digest" CHAR(64) NOT NULL,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "usedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Challenge_appId_monitorId_fkey" FOREIGN KEY ("appId","monitorId")
    REFERENCES "Monitor"("appId","id") ON DELETE CASCADE ON UPDATE RESTRICT
);
CREATE INDEX "Challenge_monitorId_expiresAt_idx" ON "Challenge"("monitorId","expiresAt");
CREATE UNIQUE INDEX "Challenge_pending" ON "Challenge"("monitorId") WHERE "usedAt" IS NULL;
