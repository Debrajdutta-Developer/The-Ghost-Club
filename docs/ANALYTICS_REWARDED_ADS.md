# Google Analytics and Rewarded Ads: implementation boundary

## GA4
- The website supports an optional GA4 Measurement ID through `window.GHOST_GA_MEASUREMENT_ID` in `public/index.html`.
- It is blank by default, so no Google Analytics request is made until a valid `G-...` ID is configured and the visitor opts in.
- Analytics consent is separate from advertising consent. Ad storage, ad user data and ad personalization remain denied.
- No member name, email, phone, member serial, watermark, invite code, session token, payment reference, PIN, Aadhaar/PAN or other personal data may be sent as analytics parameters.
- GA4 is for aggregate measurement. It is not the source of truth for ad earnings or reward eligibility.

## Advertising format
Ordinary non-rewarded AdSense inventory must not be compensated by offering a discount for viewing it. Google policies prohibit compensating users for views/clicks outside rewarded inventory.

The intended future format is Google Ad Manager rewarded ads for web, subject to publisher account approval and inventory eligibility. The user must explicitly opt in. Ads must be sparse and never block normal checkout.

## Reward rules
- Reward only after a genuine completed rewarded-ad event is verified server-side.
- Never grant a reward based only on a browser callback, client-side event, screenshot or self-reported view.
- A reward is a discount voucher usable only by the same logged-in member inside Ghost Club.
- Vouchers are non-transferable, non-cash, non-withdrawable and cannot be converted into coins or payment balance.
- Google rewarded-ad policy says discounts/vouchers for physical items must not exceed 25% of the item's total value. Apply the same conservative cap to the club's reward engine unless policy/legal review confirms a narrower eligible case.
- The reward amount must be calculated from a conservative, actually attributable net ad-revenue budget after invalid-traffic adjustments, platform share, taxes and operating costs. Do not estimate a fixed rupee value per impression or promise that every impression earns revenue.
- Enforce daily/member/order caps, expiry, idempotency, one-time redemption and audit logs.
- If the verified ad revenue budget is unavailable, no discount is issued.

## Not enabled in this branch
- No live ad serving.
- No ad network API keys, publisher IDs, Ad Manager network code or ad unit IDs are present.
- No reward is issued from the browser.
- No payment checkout or monetary discount is active.

## Required before launch
1. An eligible adult/legal publisher account holder must obtain publisher approval and configure the ad inventory.
2. Complete privacy notice, consent and applicable child-data/legal review before collecting analytics or serving personalised ads.
3. Add the exact GA4 Measurement ID only after the account owner authorises it.
4. Implement the Google Ad Manager rewarded-web flow and server-side verification against the official publisher configuration.
5. Connect rewards to an approved checkout/issuer flow and reconcile realised net revenue before granting discounts.
