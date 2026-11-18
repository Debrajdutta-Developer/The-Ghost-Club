-- The Ghost Club: PostgreSQL platform foundation
-- Apply only after the application has a PostgreSQL adapter and a verified backup.
-- Existing SQLite data is NOT modified by this migration.
BEGIN;

CREATE TABLE IF NOT EXISTS organizations (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  parent_organization_id BIGINT REFERENCES organizations(id) ON DELETE RESTRICT,
  owner_user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  organization_type TEXT NOT NULL CHECK (organization_type IN ('MAIN_CLUB','SUB_CLUB')),
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  country_code CHAR(2) NOT NULL DEFAULT 'IN',
  base_currency CHAR(3) NOT NULL DEFAULT 'INR',
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('PENDING','ACTIVE','SUSPENDED','REJECTED','CLOSED')),
  card_tier TEXT NOT NULL CHECK (card_tier IN ('BLACK','GOLD')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((organization_type = 'MAIN_CLUB' AND parent_organization_id IS NULL)
      OR (organization_type = 'SUB_CLUB' AND parent_organization_id IS NOT NULL)),
  CHECK (base_currency = 'INR')
);
CREATE INDEX IF NOT EXISTS idx_organizations_parent ON organizations(parent_organization_id);
CREATE INDEX IF NOT EXISTS idx_organizations_owner ON organizations(owner_user_id);
CREATE INDEX IF NOT EXISTS idx_organizations_status ON organizations(status);

CREATE TABLE IF NOT EXISTS organization_closure (
  ancestor_id BIGINT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  descendant_id BIGINT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  depth INTEGER NOT NULL CHECK (depth >= 0),
  PRIMARY KEY (ancestor_id, descendant_id),
  CHECK ((ancestor_id = descendant_id AND depth = 0)
      OR (ancestor_id <> descendant_id AND depth > 0))
);
CREATE INDEX IF NOT EXISTS idx_org_closure_descendant ON organization_closure(descendant_id, depth);

CREATE TABLE IF NOT EXISTS organization_applications (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  applicant_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  parent_organization_id BIGINT REFERENCES organizations(id) ON DELETE RESTRICT,
  application_type TEXT NOT NULL CHECK (application_type IN ('MAIN_CLUB','SUB_CLUB')),
  proposed_name TEXT NOT NULL,
  proposed_slug TEXT NOT NULL,
  contact_email TEXT NOT NULL,
  contact_phone TEXT,
  country_code CHAR(2) NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED','WITHDRAWN')),
  reviewed_by_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  review_note TEXT,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((application_type = 'MAIN_CLUB' AND parent_organization_id IS NULL)
      OR (application_type = 'SUB_CLUB' AND parent_organization_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_org_applications_parent_status
  ON organization_applications(parent_organization_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_org_applications_status
  ON organization_applications(status, created_at DESC);

CREATE TABLE IF NOT EXISTS organization_memberships (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  organization_id BIGINT NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  membership_role TEXT NOT NULL CHECK (membership_role IN ('OWNER','MANAGER','STAFF','MEMBER')),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('INVITED','ACTIVE','SUSPENDED','LEFT')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organization_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_org_memberships_user ON organization_memberships(user_id, status);

CREATE TABLE IF NOT EXISTS membership_cards (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  organization_id BIGINT REFERENCES organizations(id) ON DELETE CASCADE,
  card_tier TEXT NOT NULL CHECK (card_tier IN ('PLATINUM','BLACK','GOLD','SILVER')),
  card_number TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','SUSPENDED','REVOKED','EXPIRED')),
  issued_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_membership_cards_user ON membership_cards(user_id, status);

-- Internal accounting ledger only. Not a bank account or redeemable-money balance.
CREATE TABLE IF NOT EXISTS wallet_accounts (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  owner_user_id BIGINT REFERENCES users(id) ON DELETE CASCADE,
  organization_id BIGINT REFERENCES organizations(id) ON DELETE CASCADE,
  currency CHAR(3) NOT NULL DEFAULT 'INR',
  coin_balance BIGINT NOT NULL DEFAULT 0 CHECK (coin_balance >= 0),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','FROZEN','CLOSED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((owner_user_id IS NOT NULL AND organization_id IS NULL)
      OR (owner_user_id IS NULL AND organization_id IS NOT NULL)),
  CHECK (currency = 'INR')
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_wallet_user ON wallet_accounts(owner_user_id) WHERE owner_user_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_wallet_org ON wallet_accounts(organization_id) WHERE organization_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS wallet_ledger (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  wallet_account_id BIGINT NOT NULL REFERENCES wallet_accounts(id) ON DELETE RESTRICT,
  transaction_group_id UUID NOT NULL,
  entry_type TEXT NOT NULL CHECK (entry_type IN ('CREDIT','DEBIT','REVERSAL','ADJUSTMENT','SERVICE_REDEMPTION','PLATFORM_COMMISSION')),
  amount_coins BIGINT NOT NULL CHECK (amount_coins > 0),
  direction SMALLINT NOT NULL CHECK (direction IN (-1,1)),
  balance_after BIGINT NOT NULL CHECK (balance_after >= 0),
  reference TEXT NOT NULL UNIQUE,
  related_organization_id BIGINT REFERENCES organizations(id) ON DELETE RESTRICT,
  created_by_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_wallet_ledger_account_date ON wallet_ledger(wallet_account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_wallet_ledger_group ON wallet_ledger(transaction_group_id);

CREATE TABLE IF NOT EXISTS coin_transfers (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  transaction_group_id UUID NOT NULL UNIQUE,
  sender_wallet_id BIGINT NOT NULL REFERENCES wallet_accounts(id) ON DELETE RESTRICT,
  recipient_wallet_id BIGINT NOT NULL REFERENCES wallet_accounts(id) ON DELETE RESTRICT,
  amount_coins BIGINT NOT NULL CHECK (amount_coins > 0),
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','COMPLETED','REVERSED','CANCELLED')),
  idempotency_key TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ,
  CHECK (sender_wallet_id <> recipient_wallet_id)
);

CREATE TABLE IF NOT EXISTS expenses (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  organization_id BIGINT NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  entered_by_user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  currency CHAR(3) NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_expenses_org_date ON expenses(organization_id, occurred_at DESC);

CREATE TABLE IF NOT EXISTS platform_commissions (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  organization_id BIGINT NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  transaction_group_id UUID NOT NULL UNIQUE,
  gross_amount_minor BIGINT NOT NULL CHECK (gross_amount_minor > 0),
  commission_bps INTEGER NOT NULL DEFAULT 300 CHECK (commission_bps = 300),
  commission_amount_minor BIGINT NOT NULL CHECK (commission_amount_minor >= 0),
  currency CHAR(3) NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','EARNED','REVERSED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS payment_provider_events (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  provider TEXT NOT NULL,
  provider_event_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  signature_verified BOOLEAN NOT NULL DEFAULT FALSE,
  processed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_event_id)
);
COMMIT;
