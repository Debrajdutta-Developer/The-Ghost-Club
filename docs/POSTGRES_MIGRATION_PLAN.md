# PostgreSQL and organization-platform migration plan

## Current state
The production application currently uses SQLite (better-sqlite3) and a legacy branches table. The existing payment flow is a sandbox, not a real payment provider integration. Do not point the live service at PostgreSQL until the PostgreSQL repository adapter, migrations, seed path, and regression tests are complete.

## Approved product rules
- INR is the platform accounting/reporting currency.
- Main Club applications are reviewed by the Super Admin.
- Sub-Club applications are reviewed by their direct parent organization.
- Main Club owner card tier = BLACK; Sub-Club owner = GOLD.
- Directly invited elite users may receive PLATINUM; regular members receive SILVER.
- Platform commission target: 300 basis points (3%) on eligible completed service redemptions only. Do not charge commission on wallet transfers, top-ups, failed payments, or reversed transactions.
- Coins are planned as transferable internal accounting units. This migration only creates a data foundation. It does not activate coin transfers or represent a stored-value, deposit, cash-out, or payment product.
- Real payment-provider integration and transferable/redeemable coin functionality remain disabled pending adult-led legal/compliance review and provider approval. No provider credentials belong in source control.

## Migration sequence
1. Back up the current SQLite database and verify restore.
2. Add a PostgreSQL adapter using pg with parameterized SQL and transaction helpers. Keep SQLite available for local legacy tests until parity is proven.
3. Apply migrations/postgres/001_platform_foundation.sql only after the existing users table has been migrated and validated.
4. Backfill existing users and legacy branches as organizations in a separate, reviewed data migration. Never drop or rewrite the source SQLite database.
5. Add organization-scoped authorization. Every owner/manager query must verify the organization is in the actor's authorized subtree; never trust an organization ID supplied by the browser alone.
6. Add approval workflows and audit records, then run migration and access isolation tests.
7. Add provider-neutral payment-intent interfaces in test mode. Production payment activation requires a compliant provider contract, webhook signature verification, idempotency, settlement reconciliation, refunds, and adult oversight.
8. Only after tests and backup/restore checks pass should deployment move to a managed PostgreSQL database. Keep a rollback path.

## Data protection
Collect only data needed for membership. Do not add Aadhaar, bank-account, gender, or other sensitive fields by default. If a verified legal purpose later requires sensitive data, design a separate consented workflow with strict retention, encryption, access logging, and qualified adult/legal review.

## Ledger invariants
- Ledger entries are append-only; corrections use reversal entries.
- A transfer must debit and credit in one database transaction.
- Lock both wallet rows in a stable order before balance checks/updates.
- Require unique idempotency keys and transaction-group identifiers.
- Never compute revenue from welcome credits, top-ups, or transfers.
- Compute commission only once on a completed eligible service redemption.
- Store amounts as integer minor units / integer coins, never floating point.
- PostgreSQL constraints and transaction isolation support consistency, but application-level authorization and tests are still required.
