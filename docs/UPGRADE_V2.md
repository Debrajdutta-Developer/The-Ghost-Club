# Ghost Club Upgrade V2

## Scope

Upgrade V2 turns the foundation into a safer operational baseline without enabling regulated money movement.

### Security
- JWT sessions now carry a random server-side session identifier.
- Every authenticated request verifies that the session exists, is not revoked, is not expired, and still belongs to an ACTIVE user with the same role.
- Logout revokes the current server-side session.
- Authentication endpoints have a dedicated rate limit.
- Production CORS requires an explicit `CORS_ORIGIN` allowlist.
- The browser no longer hard-codes a specific administrator email; authorization is server-side RBAC.

### Data layer
- Added a server-side `sessions` table with expiry, revocation and last-seen timestamps.
- Session records are separate from identity, membership and audit records.
- Existing legacy coin fields remain historical/non-cash only and are not promoted to a payment balance.

### Product boundary
This upgrade does **not** enable:
- wallet custody
- member-to-member transfers
- cash-out
- UPI settlement
- prepaid card issuance
- card-network transactions

Those remain issuer-dependent and disabled until the required legal entity, contracts, KYC/eligibility controls and authorised payment programme are in place.

## Deployment variables

Production should set:
- `JWT_SECRET`
- `ADMIN_PASSWORD`
- `CORS_ORIGIN` to the exact allowed frontend origin(s), comma-separated if multiple

Never commit these values to Git.
