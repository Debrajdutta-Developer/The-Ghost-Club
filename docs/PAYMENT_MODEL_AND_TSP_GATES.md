# Ghost Club payment model and TSP approval gates

## Decision recorded in software

Ghost Club may develop a provider-neutral TSP marketplace architecture, but the repository remains simulation-only. This is a software architecture decision, not a legal conclusion, payment licence, provider approval, or permission to collect money.

The implementation does not connect to a live Payment Aggregator, bank, UPI rail, card network, wallet issuer, escrow account, or settlement API.

## Business and registration checks

The project owner has stated that an Udyam registration exists for a proprietorship. Before any provider application, the actual proprietor and legal entity must be verified against the certificate, business records, contracts, and provider requirements.

A proprietorship is not a separate legal person from its proprietor. The proprietor is responsible for the business and its contracts. Udyam registration is MSME registration; it does not by itself authorise payment aggregation, PPI issuance, wallet operation, or marketplace settlement.

Do not represent one proprietor's business as the owner of independent Sub-Clubs unless that is the genuine legal and commercial arrangement and the proprietor accepts the obligations. Never commit PAN, Aadhaar, certificate scans, bank details, or identity documents to this repository.

## Supported software modes

Set GHOST_PAYMENT_MODEL to one of:

- SANDBOX (default): UI and test simulation only.
- SINGLE_ENTITY_CLOSED_LOOP: eligibility checks model a single legal supplier. Every participating outlet must genuinely belong to the configured same legal entity. Independent third-party clubs, member-to-member transfers, cash-out, and third-party settlement are not supported.
- TSP_MARKETPLACE: models merchant onboarding through an authorised PA. Every merchant needs its own verified legal-entity reference, approved KYC status, and explicit PA onboarding approval. Provider approval for the platform/programme and documented compliance approval for the exact business model and funds flow are also required.

The mode flag is not an activation switch. liveMoneyEnabled remains false in every mode. The code blocks real-money operations. The project has no live PA integration.

## Legal-entity mapping

Before any real provider application, the adult proprietor and qualified advisers must map each Main Club, Sub-Club, branch, merchant, and service seller to the actual legal entity that owns and supplies the service.

Recommended conceptual fields (references/statuses only; no identity documents):

- legal_entity_id: internal reference to a separately verified entity record.
- legal_entity_type: proprietorship, partnership, LLP, or company.
- relationship_type: same_entity_branch, franchisee, independent_merchant, or platform_operator.
- merchant_kyc_status: not_started, pending, approved, rejected, suspended.
- pa_onboarding_status: not_started, pending, approved, rejected, suspended.
- provider_merchant_reference: opaque provider-issued merchant reference.
- agreement_reference: reference to the applicable signed agreement.

Never infer common ownership from a shared brand, common website, club hierarchy, or common administrator login.

## TSP marketplace boundary

Ghost Club may provide merchant catalogue, order/checkout presentation, QR session display, member interface, status display, audit references, and reconciliation views.

Only the authorised contracted provider should perform payment acceptance, fund custody, pooling, routing, escrow handling, merchant settlement, refunds, and any regulated payment operation, according to its approved product and contracts. The platform must not receive merchant funds into its own account and redistribute them.

A normal payment gateway account or Udyam certificate does not automatically create a compliant marketplace split-settlement arrangement. The PA must confirm in writing that the exact business model, merchant category, onboarding structure, settlement flow, and platform role are supported.

## Required gates before live money movement

1. The adult proprietor confirms the real business ownership and accepts legal, tax, consumer, and contractual responsibility.
2. A qualified Indian payments lawyer or CA reviews the exact funds flow and written legal classification.
3. The chosen authorised PA confirms platform eligibility and approves the programme in writing.
4. The exact payment model and funds flow receive documented compliance approval.
5. Each independent merchant completes provider-required KYC, due diligence, and agreement.
6. Provider documentation confirms settlement, refunds, disputes, chargebacks, reserves, fees, reconciliation, and grievance handling.
7. The provider supplies a production integration contract and sandbox certification.
8. Security review, webhook verification, idempotency, audit, incident response, privacy, and data-retention controls are tested.
9. Any product involving stored value, PPI, member transfer, cash withdrawal, UPI interoperability, or cards receives the separate issuer/provider approvals it requires.

A pending or rejected gate means no live payment flow. Never use another person's PAN merely as a nominal identity or to bypass eligibility.

## Safe development path

- Keep all payment interactions visibly labelled SANDBOX — NO REAL MONEY.
- Continue membership, invitation, branch access, merchant catalogue, and non-financial reporting.
- Keep QR tokens opaque and short-lived.
- Do not store member PINs, Aadhaar/PAN images, card details, or bank credentials.
- Do not display a local database field as a wallet balance or redeemable money.
- Do not implement member transfers, cash-out, fund pooling, or platform settlement.
- Do not merge or deploy this branch as a live-payment release.

## Environment example

    GHOST_PAYMENT_MODEL=SANDBOX
    PAYMENT_MODE=sandbox

SINGLE_ENTITY_CLOSED_LOOP and TSP_MARKETPLACE are currently eligibility/documentation modes only. Neither enables money movement.
