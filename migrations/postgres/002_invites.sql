-- PostgreSQL invitation ledger for single-use member/owner onboarding.
BEGIN;

CREATE TABLE IF NOT EXISTS invites_pg (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code_hash TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  designation TEXT NOT NULL,
  contact TEXT,
  email TEXT,
  phone TEXT,
  watermark_id TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  redeemed_at TIMESTAMPTZ,
  organization_id BIGINT REFERENCES organizations(id) ON DELETE SET NULL,
  invited_by_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  invite_type TEXT NOT NULL DEFAULT 'MEMBER'
    CHECK (invite_type IN ('MEMBER','ORG_OWNER','ORG_MANAGER','ORG_STAFF')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_invites_pg_active
  ON invites_pg(code_hash, expires_at, redeemed_at);

COMMIT;
