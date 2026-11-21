# Database Structure v1

The current application remains SQLite-based. This document defines the logical structure for the next database evolution and keeps the model PostgreSQL-migration friendly.

## Core identity
- users: account identity, authentication metadata, status.
- roles: role definitions.
- user_roles: many-to-many role assignments.
- member_profiles: member serial, watermark, designation and membership status.

## Club hierarchy
- clubs: club identity, parent_club_id, owner/manager references, status.
- club_memberships: user/member to club relationship and membership status.
- club_invites: single-use invitation, expiry, redemption state.
- access_events: entry/exit events with actor, club and member references.

## Membership
- membership_cards: card reference, member reference, tier, serial, status, issued_at, revoked_at.
- card_events: issuance, activation, suspension and revocation audit trail.

## Commerce
- merchants: merchant profile and provider reference.
- merchant_services: service catalogue and price/discount rules.
- checkout_sessions: opaque reference, merchant/member references, integer minor-unit amounts, currency, expiry and state.
- issuer_transactions: provider transaction reference, type, status, amount and idempotency key.
- issuer_events: unique provider event ID, payload hash, signature result and processing state.
- refund_records: original transaction and provider refund reference.
- settlement_records: provider settlement reference and reconciliation status.

## Security and audit
- sessions: session/device metadata and revocation.
- audit_events: immutable security/business audit events.
- rate_limit_events: only where persistent abuse analysis is required.

## Rules

1. Never use the legacy coin balance as a real-money balance.
2. Money amounts use integer minor units plus an explicit ISO currency code.
3. Provider IDs must have uniqueness constraints where the provider guarantees uniqueness.
4. Sensitive documents are not stored in the Ghost Club database unless a reviewed provider workflow requires it.
5. Deletion/retention policies must follow applicable legal and provider requirements.
6. Financial events are append-only; corrections are compensating events, not destructive edits.
