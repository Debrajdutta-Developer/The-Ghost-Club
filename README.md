# The Ghost Club

Ultra-private invitation-only club platform with a dark obsidian / matte-gold UI.

## Stack
- Node.js + Express
- SQLite via better-sqlite3
- JWT role-based authentication
- Zod request validation
- Helmet, CORS, rate limiting
- Atomic wallet/entry/POS transactions
- Responsive vanilla frontend

## Local setup
1. Install Node.js 20+.
2. `npm install`
3. Copy `.env.example` to `.env` and set `JWT_SECRET` plus admin credentials.
4. `npm run seed`
5. `npm start`
6. Open `http://localhost:3000`

The first admin is seeded from environment variables. Public member signup is disabled. Members can only register through a single-use invite.

## Roles
- `ADMIN`: invite generation, member/branch oversight, audit ledger.
- `BRANCH_MANAGER`: entry/exit scanner and POS.
- `MEMBER`: Ghost Card, wallet, profile and invite redemption.

## Payments
Cash-desk top-ups are implemented as an immediate verified internal ledger operation. Card/UPI/netbanking/USDT are represented as payment intents and deliberately require a real payment provider before money is accepted. Do not pretend a client-side payment confirmation is settlement.

## Payments

The platform now contains a **Ghost Payment Sandbox** for deterministic testing without a payment provider.

- Payment intents are stored with unique idempotency keys.
- Confirmation events require an HMAC signature.
- Confirmation events are idempotent and cannot credit the same event twice.
- Coin credit and the wallet ledger are committed atomically in one SQLite transaction.
- `PAYMENT_MODE=sandbox` enables the sandbox confirmation endpoint outside production.
- The sandbox is not a real UPI/card/netbanking/USDT settlement rail. It creates test settlement events only.
- A production payment rail still requires integration with the relevant bank/card/UPI/crypto network and legal/compliance controls.

### Payment stress tests

`npm run test:payments` runs 1,000 atomic wallet credits.

`npm run test:payments:100k` runs 100,000 atomic wallet credits and verifies the final balance and transaction count.

For local sandbox confirmation, set `PAYMENT_MODE=sandbox` and `PAYMENT_HMAC_SECRET` in `.env`. Never enable the sandbox in production.

## Security
Never commit `.env`, real payment keys, production JWT secrets, or member PII. For production, move uploads to object storage, use PostgreSQL, HTTPS, a managed secrets store, and a real payment provider/webhook verifier.

## Brand asset
The supplied Ghost Club visual is represented by `public/assets/ghost-club.svg`.


<!-- CI verification trigger: Node 26 + payment stress suite -->
