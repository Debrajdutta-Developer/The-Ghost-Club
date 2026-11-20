# Ghost Club Issuer-Ready Checkout Architecture

## Legacy wallet migration warning

The existing `main` application still contains legacy wallet behaviour that conflicts with the new purchased-only, issuer-led model:
- member login grants a 300-coin welcome credit;
- branch cash-top-up directly increases the local SQLite balance;
- branch entry/POS and admin adjustment directly mutate the local SQLite balance;
- the old sandbox payment confirmation credits the local SQLite balance.

These legacy paths are not part of the new mock issuer adapter and must not be treated as real funds or carried into the live issuer programme. Before enabling the new checkout in a release, migrate/deactivate these paths, reconcile existing balances with the issuer's opening-balance process, and keep access-control entry separate from monetary wallet debits. This PR intentionally does not change the currently deployed application behaviour.

## Current implementation boundary

This repository currently runs its existing SQLite application. The new issuer adapter is an isolated sandbox foundation; it does not connect to a bank, PPI issuer, UPI network, card network, or payment gateway. It does not hold funds, maintain a wallet balance, perform settlement, verify a member PIN, or execute transfers/cash-outs.

The mock adapter refuses to initialise when `NODE_ENV=production` or `PAYMENT_MODE` is not exactly `sandbox`. Its checkout approvals are simulation statuses only and explicitly state that no funds moved.

## Product decisions

- Membership has no fee.
- Coins are purchased only; there are no activity/reward coin credits.
- Any member-to-member transfer or cash-out remains disabled until an authorised issuer confirms the product, KYC policy, limits, and contract in writing.
- Merchant discounts are merchant-funded pricing adjustments, not coin rewards.
- Member membership-card tier is separate from financial KYC tier, issuer limits, and payment-card product.
- Minors may have a club membership only under an approved policy; financial account eligibility and guardian consent are decided by the issuer and applicable law.
- The Ghost Club must not collect Aadhaar/PAN documents or member PINs in its own application unless a qualified legal/compliance review and approved provider design explicitly requires a permitted workflow.

## Checkout sequence

1. An authenticated merchant creates a checkout with a gross amount and optional merchant discount, in integer paise.
2. The server creates a one-time opaque QR token. The database should store only its hash, never the raw QR token.
3. QR lifetime is short (45 seconds by default in the mock adapter; configurable within 10-120 seconds).
4. Scanning resolves only the merchant name, amount, discount, payable amount, and expiry. It must not expose member PII, balance, PAN, Aadhaar, or PIN.
5. The member reviews the amount in their own app and approves through an issuer-hosted/issuer-SDK authentication flow in production.
6. The issuer's signed server-to-server result is verified and deduplicated before the merchant sees a final status.
7. Merchant settlement and refunds are confirmed by the issuer/acquirer, not inferred from a client redirect or QR scan.

## Production adapter contract

A future provider adapter must implement, only where contractually supported:

- `createPaymentRequest`
- `getPaymentStatus`
- `verifyWebhookSignature`
- `requestRefund`
- `getSettlementReport`
- `transfer` and `cashOut` only when explicitly enabled for this programme by the issuer.

Never treat a browser/mobile success screen as proof of payment. Use provider transaction IDs, signed webhooks, idempotency keys, replay protection, reconciliation, and audit logs.

## Suggested data model (to be implemented only after provider contract)

- `merchant_profiles`: legal entity, issuer merchant reference, KYC status, settlement configuration reference.
- `merchant_terminals`: terminal identity, branch, staff role, revocation state.
- `checkout_sessions`: reference, member reference, merchant reference, gross/discount/net amounts in minor units, currency, QR token hash, expiry, state, issuer reference.
- `issuer_events`: provider event ID unique, payload hash, signature result, processing state.
- `issuer_transactions`: provider transaction ID unique, type, status, amount, currency, idempotency key.
- `settlement_records`: issuer/acquirer settlement reference, merchant reference, net amount, fee, settlement date, status.
- `refund_records`: original issuer transaction, requested amount, status, issuer refund reference.
- `compliance_status_refs`: issuer customer reference and minimal status metadata only; avoid copying KYC documents.

Use append-only financial event records and derive any display balance from the issuer's authoritative ledger. Do not use the existing legacy `coin_balance` column as a real-money balance.

## Before selecting an issuer

Obtain written confirmation for:
1. Ghost Club's eligible legal entity and co-branding arrangement.
2. Whether the provider is the authorised PPI issuer or only a technology/payment-gateway partner.
3. Permitted PPI type and supported use cases: purchases, inter-member transfer, cash withdrawal, merchant acceptance, UPI interoperability.
4. Whether independent clubs can be onboarded as merchants/sub-merchants and who performs merchant KYC/acquiring.
5. Settlement flow, escrow obligations, refunds, disputes, chargebacks, and reconciliation.
6. Virtual/physical card programme, network, issuer, cardholder agreement, and fees.
7. Minor policy, guardian consent, and restrictions.
8. API access, sandbox, webhook signing, idempotency, SLAs, security review, and data retention.

## Activation gates

Live money movement must remain disabled until all of the following are complete:
- Eligible adult-led legal entity and signed issuer/acquirer agreements.
- Written compliance approval for the exact product flow.
- Provider sandbox certification and security testing.
- KYC/AML, grievance, fraud, dispute, refund, and reconciliation operating procedures.
- Production secrets stored in the hosting secret manager, never committed to Git.
- Independent review of the implementation and deployment configuration.

## Current project constraints and no-cost path

The project owner has stated that they currently do not have a PAN and cannot spend INR 4,500 on company registration. Do not make company incorporation, PAN acquisition, paid provider onboarding, or live payment activation a prerequisite for continuing software-only development.

Continue with:
- premium digital membership-card design and server-assigned tier display;
- merchant checkout UI and a clearly labelled local simulation;
- provider-neutral adapter contracts and test fixtures;
- documentation, threat modelling, and automated tests;
- non-financial club membership and merchant service catalogue features.

Do not:
- create a real-money wallet or represent a local database balance as redeemable funds;
- enable member-to-member monetary transfers, cash-out, live UPI, or card-network transactions;
- ask the minor project owner to enter false details, borrow another person's identity, or bypass provider onboarding;
- collect Aadhaar/PAN images, bank details, card data, or PINs in Ghost Club's own database.

A future adult-led, legally eligible entity and qualified compliance review may evaluate issuer partnership when the project is ready. Until then, the software must remain in simulation mode.
