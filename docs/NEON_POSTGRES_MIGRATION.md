# Neon PostgreSQL migration plan

## Status
This PR adds the initial PostgreSQL schema only. It does **not** switch the live application from SQLite to Neon and must not be described as a completed production migration.

## Target architecture
- Neon PostgreSQL: accounts, roles, clubs, invites, memberships, access events, sessions and audit records.
- Google Drive: profile images and other approved file assets only. Store file IDs and safe metadata in PostgreSQL, never file bytes or Google credentials.
- Render: application hosting and secret environment variables.

## Fresh database setup
1. Confirm the selected Neon project/branch is the intended Ghost Club production database.
2. Back up/export any data that must be retained.
3. For a genuinely empty database only, run `migrations/001_initial_postgres.sql` once in the Neon SQL Editor.
4. Confirm the tables and indexes exist before application cutover.

## Application cutover is a separate required change
The current application still uses synchronous `better-sqlite3` calls. PostgreSQL access is asynchronous, so the server routes, authentication/session middleware, seed process and transaction boundaries must be refactored to use a PostgreSQL pool and awaited queries. Merely setting `DATABASE_URL` in Render does not switch the application.

Use the pooled Neon connection string as `DATABASE_URL` for the long-running Render web service. Keep the unpooled connection string private for administrative/migration tasks. Never paste either value into chat or commit it to Git.

## Security and product boundaries
- Never commit connection strings, Google service-account keys, OAuth tokens, passwords or member PII.
- The legacy `coin_balance` and `wallet_transactions` fields are historical/non-cash only. They are not a payment wallet or stored value.
- Coin purchase, transfer, cash-out, UPI/card settlement and prepaid issuance stay disabled unless an authorised provider and applicable legal/compliance approvals are in place.
- Use parameterized SQL, least-privilege database credentials, TLS, and reviewed backups.
- Do not store Aadhaar/PAN scans or other identity documents in this application database.

## Validation required before production cutover
- CI tests against PostgreSQL, not only SQLite.
- Admin seed is idempotent and does not overwrite an existing admin.
- Login, invite redemption, referral, member search, card-level changes, dashboard, sessions and audit logging are tested.
- Verify Render deployment and health endpoint after cutover.
