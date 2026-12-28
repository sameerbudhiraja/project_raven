BEGIN;

ALTER TYPE "Role" ADD VALUE 'admin';

-- Keep proof fields factual. An active schedule without proof requires the
-- current owner's admin role, which a row-local CHECK cannot look up.
ALTER TABLE "Monitor" DROP CONSTRAINT "valid_schedule",
  ADD CONSTRAINT "valid_schedule" CHECK ((state = 'ACTIVE') = ("nextDueAt" IS NOT NULL));

CREATE FUNCTION require_monitor_proof_or_admin() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "Application" a JOIN "Account" u ON u.id = a."ownerId"
    WHERE a.id = NEW."appId" AND a."deletingAt" IS NULL
      AND u.role = 'admin' AND u."disabledAt" IS NULL
  ) THEN
    RAISE EXCEPTION 'Active monitor requires host verification' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER active_monitor_proof
  BEFORE INSERT OR UPDATE OF state, "verifiedHost", "appId" ON "Monitor"
  FOR EACH ROW WHEN (NEW.state = 'ACTIVE' AND NEW."verifiedHost" IS NULL)
  EXECUTE FUNCTION require_monitor_proof_or_admin();

COMMIT;
