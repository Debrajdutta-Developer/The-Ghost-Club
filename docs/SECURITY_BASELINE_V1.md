# Security Baseline v1

## Authentication
- Short-lived access tokens and secure session handling.
- Revoke sessions after logout or account suspension.
- Never store raw passwords, PINs, payment credentials or provider secrets.
- Production secrets belong in the hosting secret manager.

## Authorization
Use server-side RBAC on every protected route:

- SUPER_ADMIN: platform-wide administration.
- CLUB_OWNER: own club and direct child operations.
- CLUB_MANAGER: assigned operational functions.
- MEMBER: own membership and access identity.
- MERCHANT: assigned merchant checkout functions.

Never trust role values supplied by the browser.

## Input and API controls
- Validate every request body, query and path parameter.
- Apply strict CORS allowlists in production.
- Use Helmet/security headers.
- Rate-limit authentication, invite redemption, QR operations and sensitive mutations.
- Use idempotency for provider callbacks and payment operations.
- Return generic authentication errors to reduce account enumeration.

## QR security
- QR values are opaque and short-lived.
- Store only a hash where persistence is required.
- Bind checkout/access events to the intended member/session.
- Reject expired, replayed and already-consumed tokens.

## Audit
Record security-sensitive actions with:
- actor reference
- action
- target/entity reference
- timestamp
- outcome
- request correlation/reference ID

Do not put Aadhaar, PAN, passwords, PINs, full card numbers or secrets into audit logs.

## Payment boundary
The application must never infer successful payment from a browser redirect. A future issuer integration must verify signed server-to-server events, provider transaction IDs, replay protection and reconciliation.

## Data minimization
Store references and status where possible instead of copying provider KYC documents. Financial records must be append-only and reconciled against the authoritative issuer ledger.
