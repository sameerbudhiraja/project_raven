-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('owner', 'operator');

-- CreateEnum
CREATE TYPE "Environment" AS ENUM ('development', 'staging', 'production');

-- CreateTable
CREATE TABLE "Account" (
    "id" VARCHAR(64) NOT NULL,
    "clerkSubject" VARCHAR(255) NOT NULL,
    "role" "Role" NOT NULL DEFAULT 'owner',
    "disabledAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Application" (
    "id" VARCHAR(64) NOT NULL,
    "ownerId" VARCHAR(64) NOT NULL,
    "serviceName" VARCHAR(64) NOT NULL,
    "environment" "Environment" NOT NULL,
    "aiEnabled" BOOLEAN NOT NULL DEFAULT false,
    "emailEnabled" BOOLEAN NOT NULL DEFAULT false,
    "deletingAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Application_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Idempotency" (
    "id" VARCHAR(64) NOT NULL,
    "ownerId" VARCHAR(64) NOT NULL,
    "route" VARCHAR(128) NOT NULL,
    "key" UUID NOT NULL,
    "digest" CHAR(64) NOT NULL,
    "resultRef" VARCHAR(64) NOT NULL,
    "status" INTEGER NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Idempotency_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditEvent" (
    "id" VARCHAR(64) NOT NULL,
    "actor" VARCHAR(64) NOT NULL,
    "appId" VARCHAR(64),
    "action" VARCHAR(64) NOT NULL,
    "resource" VARCHAR(128) NOT NULL,
    "result" VARCHAR(32) NOT NULL,
    "requestId" VARCHAR(64) NOT NULL,
    "occurredAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Account_clerkSubject_key" ON "Account"("clerkSubject");

-- CreateIndex
CREATE INDEX "Application_ownerId_createdAt_id_idx" ON "Application"("ownerId", "createdAt" DESC, "id" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "Application_ownerId_serviceName_environment_key" ON "Application"("ownerId", "serviceName", "environment");

-- CreateIndex
CREATE UNIQUE INDEX "Application_ownerId_id_key" ON "Application"("ownerId", "id");

-- CreateIndex
CREATE INDEX "Idempotency_expiresAt_idx" ON "Idempotency"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "Idempotency_ownerId_route_key_key" ON "Idempotency"("ownerId", "route", "key");

-- CreateIndex
CREATE INDEX "AuditEvent_actor_occurredAt_idx" ON "AuditEvent"("actor", "occurredAt");

-- AddForeignKey
ALTER TABLE "Application" ADD CONSTRAINT "Application_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Idempotency" ADD CONSTRAINT "Idempotency_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Idempotency" ADD CONSTRAINT "Idempotency_ownerId_resultRef_fkey" FOREIGN KEY ("ownerId", "resultRef") REFERENCES "Application"("ownerId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_appId_fkey" FOREIGN KEY ("appId") REFERENCES "Application"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- Constraints not expressible in the Prisma schema.
ALTER TABLE "Application" ADD CONSTRAINT "application_slug"
  CHECK ("serviceName" ~ '^[a-z0-9]+(-[a-z0-9]+)*$');
ALTER TABLE "Idempotency" ADD CONSTRAINT "valid_receipt"
  CHECK ("status" BETWEEN 200 AND 299 AND "digest" ~ '^[0-9a-f]{64}$' AND "expiresAt" > "createdAt");

CREATE FUNCTION reject_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Immutable record or field in %', TG_TABLE_NAME USING ERRCODE = '23514';
END;
$$;

CREATE TRIGGER application_identity BEFORE UPDATE ON "Application"
  FOR EACH ROW WHEN ((OLD.id, OLD."ownerId", OLD."serviceName", OLD.environment)
    IS DISTINCT FROM (NEW.id, NEW."ownerId", NEW."serviceName", NEW.environment))
  EXECUTE FUNCTION reject_mutation();

CREATE TRIGGER audit_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON "AuditEvent"
  FOR EACH STATEMENT EXECUTE FUNCTION reject_mutation();
