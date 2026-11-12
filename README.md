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

## Security
Never commit `.env`, real payment keys, production JWT secrets, or member PII. For production, move uploads to object storage, use PostgreSQL, HTTPS, a managed secrets store, and a real payment provider/webhook verifier.

## Brand asset
The supplied Ghost Club visual is represented by `public/assets/ghost-club.svg`.
