CREATE TABLE IF NOT EXISTS card_profiles (
 id UUID PRIMARY KEY, user_id TEXT NOT NULL UNIQUE, issuer_code TEXT NOT NULL DEFAULT 'GHOST_SANDBOX',
 issuer_customer_ref TEXT, issuer_card_ref TEXT, product_type TEXT NOT NULL DEFAULT 'DEBIT' CHECK(product_type='DEBIT'),
 card_network TEXT, card_status TEXT NOT NULL DEFAULT 'PENDING' CHECK(card_status IN('PENDING','ACTIVE','FROZEN','BLOCKED','CLOSED')),
 environment TEXT NOT NULL DEFAULT 'SANDBOX' CHECK(environment IN('SANDBOX','PRODUCTION')),
 card_last4 CHAR(4), currency CHAR(3) NOT NULL DEFAULT 'INR',
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS card_controls (
 card_profile_id UUID PRIMARY KEY REFERENCES card_profiles(id) ON DELETE CASCADE,
 online_enabled BOOLEAN NOT NULL DEFAULT TRUE, pos_enabled BOOLEAN NOT NULL DEFAULT TRUE,
 atm_enabled BOOLEAN NOT NULL DEFAULT TRUE, international_enabled BOOLEAN NOT NULL DEFAULT FALSE,
 updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS card_transactions (
 id UUID PRIMARY KEY, card_profile_id UUID NOT NULL REFERENCES card_profiles(id) ON DELETE CASCADE,
 issuer_transaction_ref TEXT, amount_minor BIGINT NOT NULL CHECK(amount_minor>0),
 currency CHAR(3) NOT NULL DEFAULT 'INR', merchant_label TEXT NOT NULL,
 channel TEXT NOT NULL CHECK(channel IN('ONLINE','POS','ATM')),
 transaction_status TEXT NOT NULL CHECK(transaction_status IN('PENDING','APPROVED','DECLINED','REVERSED','SIMULATED')),
 source TEXT NOT NULL DEFAULT 'SANDBOX' CHECK(source IN('SANDBOX','ISSUER')),
 occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS issuer_webhook_events (
 id UUID PRIMARY KEY, issuer_code TEXT NOT NULL, issuer_event_ref TEXT NOT NULL,
 event_type TEXT NOT NULL, payload_sha256 CHAR(64) NOT NULL,
 signature_verified BOOLEAN NOT NULL DEFAULT FALSE, processed_at TIMESTAMPTZ,
 received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE(issuer_code,issuer_event_ref)
);
CREATE TABLE IF NOT EXISTS card_audit_events (
 id UUID PRIMARY KEY, actor_user_id TEXT, card_profile_id UUID REFERENCES card_profiles(id) ON DELETE SET NULL,
 action TEXT NOT NULL, metadata JSONB NOT NULL DEFAULT '{}'::jsonb, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_card_transactions_profile_time ON card_transactions(card_profile_id,occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_card_audit_profile_time ON card_audit_events(card_profile_id,created_at DESC);
