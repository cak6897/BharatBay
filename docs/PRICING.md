# BharatBay pricing and payment rules

All amounts are stored and sent to the server as integer paise. Each pack costs ₹299 (29,900 paise).

| Pack | Kind | Entitlement |
|---|---|---|
| Seller pack | `SELLER_PACK` | One listing with up to four images, valid for 90 days |
| Extra listing | `SELLER_EXTRA_LISTING` | One additional listing with up to four images, valid for 90 days |
| Listing renewal | `LISTING_RENEWAL` | Extend one active seller listing by 90 days |
| Buyer pack | `BUYER_PACK` | Nine seller-contact unmask credits |
| Buyer top-up | `BUYER_EXTRA_UNMASKS` | Nine additional seller-contact unmask credits |

## Enforcement

- The backend, not the Android client, checks and consumes listing/unmask entitlements.
- Each listing expires 90 days after creation. Sellers can pay ₹299 before expiry to add another 90 days; listings with no completed renewal are deleted after expiry, including their images, offers, and unmask events.
- Listing-credit usage is retained after listing deletion, so expiry does not restore a previously used listing credit.
- One unmask credit is consumed per buyer/listing pair; repeat unmask requests do not consume additional credits.
- Offers require a successful unmask for the same listing and are limited to the list price through 160% of it (at most 60% above).
- Sellers see buyer email and phone only in offers for their own listings and only when a matching unmask event exists.
- Search results never include seller email or phone. Listing detail returns masked fields until a valid unmask exists.
- The database records purchase amount and provider reference; client messages cannot mark a purchase paid.

## Payment provider

Payments use Razorpay Orders and the Android Checkout SDK when all of these are configured on the backend: `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET`. Configure Razorpay to send `payment.captured` events to `POST /payments/webhook`. The server verifies the webhook HMAC, order reference, INR currency, and amount before changing a purchase to `PAID`. The app's payment callback does not grant credits.

To renew a listing, the authenticated seller requests a Razorpay order using `POST /packs/purchase` with `{"kind":"LISTING_RENEWAL","listing_id":123}`. The server verifies ownership and active status, and adds 90 days only after payment verification or the signed webhook.

If any required key is missing, `POST /packs/purchase` returns `503 payments_not_configured`; no purchase is marked paid and no credits are added. There is intentionally no payment simulation or client-side confirmation endpoint.

## Offer amount format

The API uses `amount_paise`; for example ₹50,000 is `5000000`. The Android form accepts rupees and converts to paise. The server validates the integer amount using exact integer arithmetic.
