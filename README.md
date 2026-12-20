# BharatBay

BharatBay is an Android marketplace for used cars and bikes in Goa and Karnataka. Sellers publish PIN-code listings; buyers search within a maximum 10 km PIN-centroid radius, buy seller-contact credits, unmask contacts, and make offers. Prices and payments are represented in integer paise.

## Repository

```text
server/    Node.js 20, Express, PostgreSQL 16
android/   Kotlin, Jetpack Compose, Retrofit, Razorpay Checkout
docs/      Pricing, KYC provider setup, catalog and PIN-centroid import
```

## Run the backend

Use Node.js 20.6 or newer, start PostgreSQL, then:

```bash
cd server
Copy-Item .env.example .env
# Set PG* values and a JWT_SECRET of at least 32 characters in .env
npm install
npm run migrate
npm test
npm start
```

The API listens on port 8080. Docker Compose is also available; supply the environment file explicitly, for example `docker compose --env-file server/.env up --build`. Production must use HTTPS, private database credentials, and a securely stored JWT secret.

OTP login requires an SMS provider adapter in production. For local-only development, `DEV_MODE=true` returns the generated OTP in the response; this switch does not simulate or grant payments.

## Android

Open `android/` in Android Studio or build with Gradle 8.9 and JDK 17:

```bash
gradle -p android assembleDebug
```

Set `BB_API_BASE_URL` when building to point the app to the backend. The default `http://10.0.2.2:8080/` is for the Android emulator only. Use HTTPS for deployed services.

## Marketplace rules

- New listings must be Car or Bike, belong to Goa or Karnataka, and contain no more than four images.
- Exact PIN search is supported; radius search is capped server-side at 10 km. Distance is estimated using the PIN-centroid dataset, not a seller's exact address.
- Seller contact details are excluded from public listing/search responses. The server reveals email and phone only to a KYC-verified buyer who consumes one unmask credit, and only once per listing.
- Seller packs and each additional listing cost ₹299 (29,900 paise) for one listing with up to four images and 90 days of validity. Sellers can renew an active listing for another 90 days for ₹299; listings that are not renewed are deleted after expiry. Buyer packs and each additional buyer top-up cost ₹299 for nine unmask credits.
- Offers require a prior unmask and are limited to 100–160% of the listing price. Seller dashboards show buyer contact details only for offers associated with a valid unmask.
- No development route or client assertion can grant payment credits. Razorpay-confirmed payments are applied only by the server's signature-verified webhook.
- KYC and payment-provider integrations are deliberately unavailable until configured. No Aadhaar numbers, scans, biometrics, or OTPs are collected or stored by the KYC flow. See [KYC provider setup](docs/KYC-DIGILOCKER.md).

## Catalog and geographic coverage

Car and Bike variants have separate catalog categories and an authenticated import endpoint. The repository does not include an authoritative, complete manufacturer/OEM variant dataset, so the API explicitly reports catalog data as non-exhaustive and listings remain manually enterable. A catalog import must cite its source.

The migration seeds a small set of approximate PIN centroids for demonstration. It is not complete or authoritative; radius search is only as accurate and complete as the centroid dataset. Import an authoritative dataset before using nearby results as a complete service. See [catalog and centroid imports](docs/CATALOG-AND-GEOGRAPHY.md).

## API overview

| Area | Endpoints |
|---|---|
| Auth/profile | `POST /auth/otp/request`, `POST /auth/otp/verify`, `GET/POST /me` |
| KYC | `POST /kyc/init`, `POST /kyc/provider/callback`, `GET /kyc/status` |
| Catalog | `GET /catalog?type=CAR`, `GET /catalog?type=BIKE`, `POST /admin/catalog/import` |
| Listings | `POST /listings`, `GET /listings`, `GET /listings/:id`, `GET /seller/listings`, `GET /seller/dashboard` |
| Offers/contacts | `POST /offers`, `POST /offers/:id/decision`, `GET /offers/mine`, `POST /contacts/unmask` |
| Payments | `GET /wallet`, `POST /packs/purchase`, `POST /payments/webhook` |
| PIN centroids | `POST /admin/pincodes/import` |

Set `CATALOG_ADMIN_TOKEN` to enable the two import endpoints. They require a `Bearer` token and a source description in every import. Further setup details are in [pricing](docs/PRICING.md), [KYC](docs/KYC-DIGILOCKER.md), and [catalog/geography](docs/CATALOG-AND-GEOGRAPHY.md).

## Razorpay payment flow

Purchases (₹299 packs) work like this:

1. App calls `POST /packs/purchase` — the server creates a Razorpay order for
   exactly ₹299 (amount enforced server-side) and stores a `PENDING` purchase.
2. The app opens the native Razorpay Checkout sheet with that `order_id`.
3. On success the app calls `POST /payments/verify`; the server **fetches the
   payment entity directly from the Razorpay API** and grants the pack only if
   the order matches, the amount matches, and the payment is captured.
4. The HMAC-verified `POST /payments/webhook` remains the redundant grant path.

## Local development (DEV_MODE=true)

- OTP responses include the generated code (`dev_otp`).
- `POST /kyc/init` returns a mock session and `POST /kyc/mock-verify` completes
  verification — so the full sell/buy flow is testable without a licensed KYC
  provider. Both shortcuts are hard-disabled unless `DEV_MODE=true`.
- Payments are never simulated: without Razorpay keys, purchase endpoints
  return `503 payments_not_configured`.
