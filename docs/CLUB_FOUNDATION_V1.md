# The Ghost Club — Foundation v1

## Product structure

The platform is intentionally split into six bounded areas:

1. Identity — member, club, staff and role records.
2. Membership — invitation, approval, tier and digital membership card.
3. Access — short-lived identity QR and branch entry/exit events.
4. Commerce — merchant catalogue and issuer-ready checkout boundary.
5. Administration — clubs, members, approvals, reports and audit.
6. Security — authentication, authorization, rate limits, validation and audit.

## Authority hierarchy

Super Admin
→ Main Club
→ Sub-Club
→ Member

A parent club controls its direct child clubs. Membership-card tier is a presentation/membership benefit level and must not be treated as a financial limit.

## Card model

### Membership Card
- Digital identity/access card.
- Server-assigned member serial and watermark.
- QR contains only a short-lived opaque identity token.
- No PIN, Aadhaar, PAN, wallet balance or payment credential in the QR.
- Not transferable.

### Prepaid Payment Card
- Separate regulated product.
- Must be issued through an approved bank/PPI/card programme.
- Ghost Club database must not represent its own balance as issuer funds.
- Issuer KYC, eligibility, transaction limits and card controls remain authoritative.

## Current release boundary

This branch is software-only. Live money movement remains disabled.

The membership card and prepaid card are intentionally separate so the product can be developed now without falsely representing a membership card as a payment instrument.
