# The Ghost Club

Private invitation-only club platform with a dark obsidian / matte-gold UI.

## Stack

- Node.js + Express
- PostgreSQL on Neon
- JWT role-based authentication
- Zod request validation
- Helmet, CORS and rate limiting
- PostgreSQL transactions for registration, branch creation and access events
- Responsive vanilla frontend
- Render for deployment

## Database architecture

Runtime application data is stored in Neon PostgreSQL. The repository contains an idempotent migration runner:

`npm run db:migrate`

Production startup runs the migration runner before the admin seed and Express server.

Required production variables:

- `DATABASE_URL`: pooled Neon connection for application runtime
- `DATABASE_URL_UNPOOLED`: direct Neon connection for migrations/admin tasks
- `JWT_SECRET`
- `ADMIN_EMAIL`
- `ADMIN_PASSWORD`

Never commit connection strings or secrets.

## Existing SQLite data: cutover warning

Migration 001 creates a fresh PostgreSQL schema. It does **not** export or import records from the currently deployed SQLite database. Do not point the live Render service at a new Neon database or merge/deploy this runtime cutover until a verified SQLite backup/export, a tested import for all required tables, and post-import row-count and login checks are complete. Existing member accounts, invites, branches, sessions and audit history must not be assumed to exist in Neon.

The current CI test validates the PostgreSQL schema and invite-row locking against a disposable CI PostgreSQL service. It does not validate a production SQLite-to-Neon data transfer or the live Neon/Render environment.

## Roles

- `ADMIN`: invite generation, member/branch oversight and audit records.
- `BRANCH_MANAGER`: entry/exit verification.
- `MEMBER`: Ghost Card and invite redemption.

## Payments and coins

Payment and stored-value functionality is intentionally disabled in the current build.

The historical `wallet_transactions` / `coin_balance` fields remain for compatibility and audit visibility, but they must not be treated as a wallet, deposit account or payment instrument.

The following endpoints currently return `410` and do not move money or credit balances:

- member payment-intent creation
- sandbox payment confirmation
- cash-to-coin top-up
- legacy coin POS
- member wallet access

Do not enable payment collection or coin purchase/transfer/cash-out until the required authorised issuer/provider, contractual controls and legal/compliance review are in place.

## Storage

Google Drive is reserved for profile photos/files in the planned storage layer. Database records and secrets must not be stored in Drive.

Do not store Aadhaar/PAN scans in this application.

## Local setup

1. Install Node.js 26+.
2. Run `npm install`.
3. Copy `.env.example` to `.env`.
4. Set `DATABASE_URL` and `DATABASE_URL_UNPOOLED` to your Neon connections.
5. Set `JWT_SECRET`, `ADMIN_EMAIL` and `ADMIN_PASSWORD`.
6. Run `npm run db:migrate`.
7. Run `npm run seed`.
8. Run `npm start`.
9. Open `http://localhost:3000`.

The first admin is seeded from environment variables. Members can only register through a single-use invite.

## Security

Never commit `.env`, production JWT secrets, database credentials or private storage credentials.

For production, use HTTPS, managed secrets, PostgreSQL and a private storage integration for member assets.
