# The Ghost Club

Invitation-only club membership platform with an obsidian and matte-gold interface.

## Stack
- Node.js 20+ and Express 5
- Neon PostgreSQL via node-postgres (`pg`)
- Neon private Object Storage via the S3-compatible API
- Neon Functions for isolated server-side workloads
- JWT role-based authentication and Zod validation
- Atomic wallet, entry, POS and payment-ledger transactions

## Local setup
1. Install Node.js 20+.
2. Install dependencies with `npm install`.
3. Copy `.env.example` to `.env`, then set the Neon variables. The app also reads the CLI-generated `.env.local`.
4. Run `npm run build`.
5. Run `npm run migrate` to apply the versioned SQL migration. Schema migrations use `DATABASE_URL_UNPOOLED` when available.
6. Run `npm run seed` to create the first admin account.
7. Run `npm start` and open `http://localhost:3000`.

Use the Neon pooled `DATABASE_URL` for application traffic and the direct `DATABASE_URL_UNPOOLED` for migrations. Never commit either connection string or the storage credentials.

## Neon service verification
Run `npm run verify:neon` after configuring the Neon variables. It checks:
- PostgreSQL connectivity with a real query.
- Private Object Storage write/read/delete round-trip.
- The deployed `hello` Neon Function HTTP response.

The Function URL can be set explicitly with `NEON_FUNCTION_URL`, or derived from `NEON_BRANCH_ID` and `NEON_FUNCTION_HOST_SUFFIX`.

## Roles
- `ADMIN`: invitation generation, member/branch oversight and audit ledger.
- `BRANCH_MANAGER`: entry/exit scanner and internal POS.
- `MEMBER`: membership card, wallet, profile and invite redemption.

## Payments
The Ghost Payment Sandbox stores payment intents with unique idempotency keys. Confirmation events require an HMAC signature and wallet credits are committed atomically. This is not a real UPI, debit-card, netbanking or crypto settlement rail. A real payment card or payment rail requires an eligible regulated issuer/provider and compliance checks. Never store card PAN, CVV or PIN in this app.

## Assets
Member assets are stored in the private Neon `assets` bucket. The API records object keys in PostgreSQL and issues short-lived signed read URLs after checking account ownership. Files are not made public.

## Deployment
The Render blueprint expects pooled and unpooled Neon connection strings plus Object Storage credentials and Function routing variables as environment secrets. The start command applies migrations before seeding and starting Express.

The free Render filesystem is not used for database or uploaded asset persistence. Render Free and Neon compute may scale down when idle; this setup does not guarantee always-on compute.
