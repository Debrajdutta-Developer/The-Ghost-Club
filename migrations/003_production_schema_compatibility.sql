-- Additive compatibility migration for production databases created before
-- the full mainline schema was applied. Safe to run on existing populated data.
BEGIN;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'ACTIVE'
    CHECK (status IN ('ACTIVE','SUSPENDED')),
  ADD COLUMN IF NOT EXISTS card_level SMALLINT NOT NULL DEFAULT 1
    CHECK (card_level BETWEEN 1 AND 10),
  ADD COLUMN IF NOT EXISTS referred_by_user_id BIGINT REFERENCES users(id);

ALTER TABLE branches
  ADD COLUMN IF NOT EXISTS parent_branch_id BIGINT REFERENCES branches(id),
  ADD COLUMN IF NOT EXISTS hierarchy_level SMALLINT NOT NULL DEFAULT 9
    CHECK (hierarchy_level BETWEEN 1 AND 9);

CREATE INDEX IF NOT EXISTS idx_users_referred_by ON users(referred_by_user_id);
CREATE INDEX IF NOT EXISTS idx_branches_parent ON branches(parent_branch_id);

COMMIT;
