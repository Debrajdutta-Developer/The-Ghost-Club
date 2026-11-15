# Ghost Club payment card platform

## Product target
A co-branded debit card programme with online, POS and ATM capabilities, plus international use only if the contracted issuer and card network approve it.

## Current implementation state
The card module currently runs in SANDBOX mode only. The sandbox adapter creates an internal demo profile. It does not issue a bank card, connect to a card network, authorise merchant purchases, settle funds or permit ATM withdrawals.

The card domain uses PostgreSQL. Existing membership, branch, access and loyalty modules still use the legacy SQLite database. The repository is therefore in a staged database migration and must not yet be described as fully PostgreSQL-backed.

## PostgreSQL setup
1. Provision a dedicated PostgreSQL database.
2. Set DATABASE_URL in the deployment environment.
3. Set PGSSLMODE=disable only for a trusted local database without TLS.
4. Run npm run db:migrate:card.
5. Set CARD_ISSUER_MODE=sandbox for development.

## API
- GET /api/member/payment-card
- POST /api/member/payment-card/sandbox-issue
- PATCH /api/member/payment-card/controls
- GET /api/member/payment-card/transactions

All endpoints require a member session. Sandbox controls only update demo state.

## Security boundaries
- Never store or accept full card number (PAN), CVV, PIN, OTP or internet-banking credentials.
- Do not treat the existing club coin wallet as a bank account or card balance.
- Store only issuer references, card status, optional last four digits when issuer policy permits, and approved transaction metadata.
- Do not store raw issuer webhook payloads. Verify signatures and store a payload hash plus event reference.
- A production adapter must be implemented against the contracted issuer's documented API and test environment.

## Production prerequisites
A real card programme requires an eligible legal entity and adult representatives where required, issuer due diligence, signed co-branding/issuer agreements, issuer-approved KYC/onboarding, network certification, dispute operations, customer support, privacy and security review. International payments and ATM cash access are subject to issuer product rules and applicable law.
