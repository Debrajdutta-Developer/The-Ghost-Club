BEGIN;

CREATE TABLE IF NOT EXISTS organization_access_logs (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  organization_id BIGINT NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  member_user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  entry_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  exit_at TIMESTAMPTZ,
  entry_reference TEXT NOT NULL UNIQUE,
  entry_coin_cost BIGINT NOT NULL DEFAULT 100 CHECK (entry_coin_cost > 0),
  created_by_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_org_access_active
  ON organization_access_logs(organization_id, exit_at, entry_at DESC);

CREATE INDEX IF NOT EXISTS idx_org_access_member
  ON organization_access_logs(member_user_id, entry_at DESC);

CREATE TABLE IF NOT EXISTS organization_services (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  organization_id BIGINT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  price_coins BIGINT NOT NULL CHECK (price_coins > 0),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organization_id, name)
);

CREATE TABLE IF NOT EXISTS service_redemptions (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  organization_id BIGINT NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  member_user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  service_id BIGINT REFERENCES organization_services(id) ON DELETE SET NULL,
  amount_coins BIGINT NOT NULL CHECK (amount_coins > 0),
  gross_amount_minor BIGINT NOT NULL CHECK (gross_amount_minor > 0),
  currency CHAR(3) NOT NULL DEFAULT 'INR',
  transaction_group_id UUID NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'COMPLETED'
    CHECK (status IN ('COMPLETED','REVERSED')),
  reference TEXT NOT NULL UNIQUE,
  created_by_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_service_redemptions_org_time
  ON service_redemptions(organization_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_service_redemptions_member_time
  ON service_redemptions(member_user_id, created_at DESC);

COMMIT;
