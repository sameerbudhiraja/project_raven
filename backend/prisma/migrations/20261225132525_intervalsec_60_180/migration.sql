-- IntervalSec constraint migration
ALTER TABLE "CheckJob"
  DROP CONSTRAINT IF EXISTS "valid_slot";

ALTER TABLE "CheckJob"
  ADD CONSTRAINT "valid_slot" CHECK (
    (state = 'FINAL') = (outcome IS NOT NULL) AND
    (state = 'LEASED') = ("leaseToken" IS NOT NULL) AND
    (state = 'LEASED') = ("leaseUntil" IS NOT NULL) AND
    attempts BETWEEN 0 AND 3 AND
    "intervalSec" IN (60, 180, 300, 600, 900)
  );

ALTER TABLE "Monitor"
  DROP CONSTRAINT IF EXISTS "Monitor_intervalSec_check";

ALTER TABLE "Monitor"
  ADD CONSTRAINT "Monitor_intervalSec_check"
  CHECK ("intervalSec" IN (60, 180, 300, 600, 900));