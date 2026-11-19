-- PostgreSQL bootstrap schema for the existing user model.
-- This is intentionally separate from the organization migration so the
-- foreign keys in later migrations always have a known target.
BEGIN;

CREATE TABLE IF NOT EXISTS users (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  role TEXT NOT NULL CHECK (role IN ('ADMIN','BRANCH_MANAGER','MEMBER','ORG_OWNER','ORG_MANAGER','ORG_STAFF')),
  email TEXT UNIQUE,
  phone TEXT,
  password_hash TEXT,
  full_name TEXT NOT NULL,
  designation TEXT,
  serial_id TEXT UNIQUE,
  watermark_id TEXT UNIQUE,
  watermark_hash TEXT,
  coin_balance BIGINT NOT NULL DEFAULT 0 CHECK (coin_balance >= 0),
  welcome_credited BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);
CREATE INDEX IF NOT EXISTS idx_users_email_role ON users(email, role);
CREATE INDEX IF NOT EXISTS idx_users_watermark ON users(watermark_id);

COMMIT;
