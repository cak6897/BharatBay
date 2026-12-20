# BharatBay — DigiLocker Aadhaar eKYC

## Why
Trust is the core problem of a C2C used-car marketplace. Aadhaar eKYC via
DigiLocker (consent-based, paperless) verifies both sellers and buyers.

## Legal design (Aadhaar Act + UIDAI regulations + DPDP Act 2023)
- BharatBay never integrates UIDAI directly and never stores the Aadhaar
  number, photo, or raw eAadhaar XML.
- Flow uses **DigiLocker OAuth** (user-initiated consent) or the licensed
  KYC provider of choice. Only **derived data** is persisted:
  `kyc_status`, `name_on_id`, a masked reference (`XXXX-XXXX-1234`),
  and the consent artifact (who/when/what was shared).
- Consent artifact is stored per verification in `kyc_verifications.consent_artifact`.
- PII is minimal by design; retention is limited to the verification record.

## Flows

### Mock (dev/demo, `DIGILOCKER_MOCK=true` — default)
1. App → `POST /kyc/init` → `{ mock: true, session }`
2. App → `POST /kyc/mock-verify { session, name }` → user becomes `VERIFIED`

### Production (`DIGILOCKER_MOCK=false`)
1. App → `POST /kyc/init` → `{ redirect_url }` (DigiLocker authorize URL)
2. User completes DigiLocker consent in a browser/webview
3. DigiLocker redirects to `GET /kyc/digilocker/callback?code=...&state=<session>`
4. Server exchanges the code, fetches the signed eAadhaar XML, parses only
   the name, marks the user VERIFIED, and shows a success page.

## Gating (enforced server-side)
| Action | Requires KYC |
|---|---|
| Browse / search listings | No |
| Publish a listing (seller) | **Yes** |
| Unmask a seller contact (buyer) | **Yes** |
| Place an offer (buyer) | **Yes** |

## Environment
```
DIGILOCKER_MOCK=true|false
DIGILOCKER_CLIENT_ID=...
DIGILOCKER_CLIENT_SECRET=...
DIGILOCKER_REDIRECT_URI=https://your-domain/kyc/digilocker/callback
```
