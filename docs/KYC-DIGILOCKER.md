# Aadhaar KYC integration status

## Current state: unavailable

The repository contains no authorized Aadhaar/DigiLocker KYC integration or provider credentials. The app does not simulate verification and will not mark a user verified. `POST /kyc/init` requires explicit consent, records only that consent and the resulting provider status, and returns `503 kyc_provider_unavailable` while no provider adapter is installed. Listing creation, contact unmasking, and offers remain server-gated on a real `VERIFIED` status.

The KYC adapter seam is in `server/src/kycProvider.js`. A production adapter must implement `startVerification` and `verifyCallback`; the callback adapter is responsible for authenticating the provider's signed response and returning only a validated session ID, safe provider transaction reference, and `VERIFIED` or `FAILED` status. The route itself never accepts Aadhaar identifiers or client assertions of success.

## Required provider setup

Before enabling KYC, BharatBay needs:

- A real KYC provider with the legal authority and contractual approval to perform Aadhaar identity verification, and approval for BharatBay's intended use.
- Provider integration documentation, credentials, registered HTTPS redirect/callback URLs, and callback-signature verification details.
- A completed adapter that exchanges consent with the provider and validates provider results server-to-server. Do not treat credentials or a user-supplied callback as proof of KYC.
- A privacy, consent, retention, deletion, and incident-response review appropriate to the provider and applicable Indian law.

Until that work is complete, `KYC_PROVIDER=none` is the only supported value. Do not configure production to accept mock results. Existing records created by the former mock flow are reset to `UNVERIFIED` the first time the updated migration runs.

## Data handling

BharatBay must never collect or persist raw Aadhaar numbers, scans, biometrics, or Aadhaar OTPs. The current schema retains only the user's verification status, a consent record, an internal session identifier, the provider name, and a provider transaction/reference ID if an approved adapter supplies one. Do not place identity payloads, access tokens, or provider responses in logs, audit records, or analytics.

## State and endpoint behavior

- `UNVERIFIED`: no completed provider verification.
- `IN_PROGRESS`: an approved provider has started a real verification.
- `VERIFIED`: only a provider adapter's authenticated result can set this.
- `FAILED`: provider-reported failure.
- `UNAVAILABLE`: consent was recorded but no provider is configured.

`POST /kyc/init` JSON body: `{"consent": true}`. `GET /kyc/status` returns the current state. The unauthenticated `POST /kyc/provider/callback` is disabled unless an adapter exists and must only be enabled when that adapter verifies callback authenticity.
