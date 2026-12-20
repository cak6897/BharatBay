# BharatBay 🚗

**BharatBay** — a used-car **seller ↔ buyer marketplace** for **Karnataka and Goa**.
Sellers list their cars; buyers search by PIN code, unmask seller contacts, and
make offers up to 60% above list price. Aadhaar eKYC via DigiLocker powers trust.
No financing, no exchange, no RC-transfer service — buyers and sellers transact
directly; BharatBay is the verified meeting place.

© gr8Holdings India Private Limited, 2027. All rights reserved.

## Monorepo layout

```
server/    Node.js 20 (ESM) + Express + PostgreSQL 16
android/   Kotlin 2.0.20 + Jetpack Compose (minSdk 24, targetSdk 35)
docs/      Pricing, KYC/DigiLocker design
```

## Feature set (v1.0.0)

- **Phone OTP auth** (30-day JWT) for both roles; one user can be seller, buyer, or both
- **DigiLocker Aadhaar eKYC** — required to publish listings (sellers) and to
  unmask contacts / place offers (buyers); mock mode for dev
- **Listings** — 1 listing + up to 4 images per ₹299 pack; Karnataka (56–59xxxx)
  and Goa (403xxx) PIN codes only; photo upload to server (`/uploads`)
- **PINCODE search** — exact PIN or expanding radius (10/25/50 km) using
  haversine distance over PIN centroids; Karnataka + Goa only
- **Contact masking** — seller mobile + email masked until a buyer spends
  1 unmask credit per listing
- **₹299 packs** (Razorpay, HMAC-verified webhook):
  Seller Pack (1 listing, 4 images) · Extra listing (₹299) ·
  Buyer Pack (9 unmaskings) · Extra unmaskings (₹299)
- **Offers** — buyer must unmask first; amount restricted to
  1.0×–1.6× of list price; seller dashboard shows all offers **with buyer
  contact details + KYC status**; accepting marks the car SOLD

## Quick start (server)

```bash
cd server
cp .env.example .env       # set JWT_SECRET (32+ chars)
npm install
npm run migrate            # creates schema + seeds KA/GA PIN centroids
npm start                  # http://localhost:8080/health
```

Or with Docker:

```bash
JWT_SECRET=$(openssl rand -hex 32) DEV_MODE=true docker compose up --build
```

Dev conveniences (dev only): OTP returned in the OTP response (`dev_otp`),
pack purchases granted instantly (`DEV_MODE=true`), mock KYC completes inline.

## Android

Open `android/` in Android Studio, or build with Gradle 8.9 + JDK 17:
`gradle -p android assembleDebug`. The API base URL is a BuildConfig field
(`BB_API_BASE_URL` env override; default `http://10.0.2.2:8080/` for emulator).

CI (`.github/workflows/android-apk.yml`) publishes
`bharatbay-debug-apk` and `bharatbay-release-apk-unsigned` artifacts on every
push touching `android/**`.

## API surface

| Area | Endpoints |
|---|---|
| Auth | `POST /auth/otp/request`, `POST /auth/otp/verify`, `GET/POST /me` |
| KYC | `POST /kyc/init`, `POST /kyc/mock-verify`, `GET /kyc/digilocker/callback`, `GET /kyc/status` |
| Listings | `POST /listings`, `GET /listings` (pincode/radius/state/q/sort), `GET /listings/:id`, `GET /seller/listings`, `GET /seller/dashboard` |
| Offers | `POST /offers`, `POST /offers/:id/decision`, `GET /offers/mine` |
| Packs | `GET /wallet`, `POST /packs/purchase`, `POST /payments/verify`, `POST /payments/webhook`, `POST /payments/dev-confirm` |

**Razorpay flow:** the app calls `POST /packs/purchase` (server creates a
Razorpay order for exactly ₹299 — amount is enforced server-side), opens the
native Razorpay Checkout sheet, and on success calls `POST /payments/verify`.
The server then fetches the payment entity **directly from the Razorpay API**
and grants the pack only if order_id matches, amount matches, and the payment
is captured. The HMAC-verified webhook remains the redundant grant path.
| Contacts | `POST /contacts/unmask` |

See `docs/PRICING.md` and `docs/KYC-DIGILOCKER.md` for rules and compliance design.
