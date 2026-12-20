# BharatBay — Pricing & Packs

**BharatBay** connects used-car sellers and buyers in **Karnataka and Goa**.
The platform never finances, exchanges, or transfers vehicles — sellers and
buyers transact directly. Revenue comes from flat ₹299 packs.

## Packs (all ₹299, paid via Razorpay)

| Pack | Kind code | What you get |
|---|---|---|
| Seller Pack | `SELLER_PACK` | Publish **1 listing** with up to **4 images** |
| Extra listing | `SELLER_EXTRA_LISTING` | **+1 listing** (4 images) |
| Buyer Pack | `BUYER_PACK` | Unmask **9 seller contacts** (mobile + email) |
| Extra unmaskings | `BUYER_EXTRA_UNMASKS` | **+9 unmaskings** |

## Rules

- **Seller contact masking:** mobile number and email are masked
  (`+91 ••••• 3210`, `ra•••••@gmail.com`) in all listings. A buyer spends
  1 unmask credit per listing to reveal them (repeat views are free).
- **Offers:** a buyer can offer **only after unmasking** the seller contact,
  and the offer must be between **1.0× and 1.6×** the seller's list price
  (i.e. at most 60% above list). Configurable via `OFFER_MIN_FACTOR` /
  `OFFER_MAX_FACTOR`.
- **Seller dashboard:** shows every offer **with the buyer's name, mobile,
  email and KYC status**. Accepting an offer marks the listing SOLD and
  auto-rejects other pending offers.
- **KYC (trust):** Aadhaar eKYC via **DigiLocker** is required to publish a
  listing (sellers) and to unmask contacts or place offers (buyers).
  BharatBay stores only the verified name and a masked reference — never
  the Aadhaar number.
- **Geography:** listings accept only Karnataka (56–59xxxx) and Goa (403xxx)
  PIN codes. Buyers search by PIN code with a radius (10/25/50 km).

## Unit economics

Revenue per pack: **₹299**, Razorpay fee ≈ 2% + GST (~₹7), payment-infra and
server costs amortized across volume. No subscription, no commission on the
car itself.
