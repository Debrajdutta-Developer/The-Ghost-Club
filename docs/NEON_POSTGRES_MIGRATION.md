# Neon PostgreSQL migration plan

## Status
This branch adds the initial PostgreSQL schema, a PostgreSQL connection pool/transaction helper, and a guarded migration command. It does **not** switch the live application from SQLite to Neon and must not be described as a completed production migration.

The existing `server.js`, `auth.js`, and `scripts/seed.js` still use synchronous `better-sqlite3` calls. The new `postgres.js` module is currently additive and is not imported by the live server.

## Target architecture
- Neon PostgreSQL: accounts, roles, clubs, invites, memberships, access events, sessions and audit records.
- Google Drive: profile images and other approved file assets only. Store file IDs and safe metadata in PostgreSQL, never file bytes or Google credentials.
- Render: application hosting and secret environment variables.

## Fresh database setup
1. Confirm the selected Neon project/branch is the intended Ghost Club database.
2. Confirm the database is empty, or take and verify a backup before any schema work.
3. Keep the pooled Neon connection string in Render as `DATABASE_URL`. Keep the unpooled string in a private administrative environment as `DATABASE_URL_UNPOOLED`.
4. From a trusted local/cloud shell with the repository checked out, run `npm install` and then `npm run db:migrate`. The runner prefers `DATABASE_URL_UNPOOLED`, uses a PostgreSQL advisory lock, records the migration in `schema_migrations`, and safely skips it on subsequent runs.
5. Alternatively, review and run `migrations/001_initial_postgres.sql` once in the Neon SQL Editor. Do not run both methods concurrently.
6. Verify the expected tables and indexes in Neon before application cutover.

The migration runner targets whichever database the supplied connection string identifies. Double-check the Neon project and branch before running it. Never paste either connection string into chat or commit it to Git.

## Application cutover is a separate required change
PostgreSQL access is asynchronous, so all server routes, authentication/session middleware, seed logic, and transaction boundaries must be refactored to use awaited queries from the pool. Merely setting `DATABASE_URL` in Render does not switch the application. Do not change Render's start command to assume PostgreSQL until that refactor and PostgreSQL CI tests are complete.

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
- Google Drive upload/download permissions are tested; no private profile image should become public by default.
- Verify Render deployment and health endpoint after cutover.
