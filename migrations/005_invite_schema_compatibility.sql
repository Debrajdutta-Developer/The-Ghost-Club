-- Restore invitation attribution and card-level columns on older production schemas.
-- Additive and safe for existing invitation records.
BEGIN;

ALTER TABLE invites
  ADD COLUMN IF NOT EXISTS referrer_user_id BIGINT REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS card_level SMALLINT NOT NULL DEFAULT 1
    CHECK (card_level BETWEEN 1 AND 10);

CREATE INDEX IF NOT EXISTS idx_invites_referrer ON invites(referrer_user_id);

COMMIT;
