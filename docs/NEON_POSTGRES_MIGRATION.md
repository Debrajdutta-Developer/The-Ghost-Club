# Neon PostgreSQL migration

## Current code status
The migration branch now contains an asynchronous PostgreSQL adapter used by `server.js`, `auth.js`, and `scripts/seed.js`. The production start command runs the schema migrator, then the idempotent admin seed, then the Express server.

The CI workflow checks JavaScript syntax and runs the repository test suite. A successful CI run is not proof that a real Neon database or Render deployment has been cut over.

## Target architecture
- Neon PostgreSQL: users, roles, branches, invites, memberships, access logs, sessions and audit records.
- Google Drive: intended location for approved profile images/files only. **Drive integration is not implemented yet.** Do not upload member files there until access controls, sharing rules, and service credentials have been reviewed.
- Render: application hosting and secret environment variables.

## Neon setup and cutover
1. Create or select the intended Neon project and database.
2. Confirm the target database is empty. If it contains data, stop and take a verified backup before applying schema changes.
3. Configure Render's `DATABASE_URL` with the Neon pooled connection string.
4. Configure `DATABASE_URL_UNPOOLED` with the unpooled connection string for schema migration. Keep both values private; never paste them into chat or commit them.
5. Ensure Render has a strong `JWT_SECRET` and a strong `ADMIN_PASSWORD`. Set `ADMIN_EMAIL` to the intended administrator address.
6. Deploy the migration branch to a staging service first. Its startup command runs `npm start`, which applies migrations, seeds an admin only if none exists, and starts the server.
7. Check Render deployment logs for successful migration/seed/server startup, then verify `/api/health`.
8. Verify in Neon that `schema_migrations` contains `001_initial_postgres` and that the expected tables and indexes exist.
9. Test admin login, invite creation/redemption, member login, sessions, branch operations, dashboards, and audit logs against the staging database before considering production cutover.

The migration runner targets the database identified by the supplied connection string. Double-check the Neon project and branch before deployment. The initial schema is designed for a fresh database and does not import old SQLite data.

## Deployment limitations and open work
- The GitHub CI workflow currently does not connect to a live Neon database. Add an isolated PostgreSQL integration-test database before claiming end-to-end database verification.
- Render deployment and live health checks have not been independently verified from this repository change.
- Google Drive upload/download integration and private-file permission tests remain future work.
- The free Render service configuration does not provision a persistent disk. Do not rely on local uploads for durable member assets.
- There is no committed `package-lock.json`; dependency installation currently uses `npm install`.

## Security and product boundaries
- Never commit connection strings, Google service-account keys, OAuth tokens, passwords or member PII.
- Legacy `coin_balance` and `wallet_transactions` are historical/non-cash only. They do not represent stored value or a payment wallet.
- Coin purchase, member transfer, cash-out, UPI/card settlement and prepaid issuance remain disabled. Render's `PAYMENT_MODE` is explicitly `disabled`, and the legacy payment endpoints return HTTP 410.
- Do not activate payments based only on Udyam registration. Use an appropriately authorised provider and obtain applicable legal/compliance approvals.
- Do not store Aadhaar/PAN scans or other identity documents in this application database.
- Use parameterized SQL, least-privilege database credentials, TLS, and reviewed backups.
