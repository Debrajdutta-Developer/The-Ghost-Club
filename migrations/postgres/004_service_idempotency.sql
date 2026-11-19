BEGIN;

ALTER TABLE service_redemptions
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS uq_service_redemptions_idempotency
  ON service_redemptions(idempotency_key)
  WHERE idempotency_key IS NOT NULL;

COMMIT;
