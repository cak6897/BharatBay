-- BharatBay schema (idempotent — safe to re-run)

CREATE TABLE IF NOT EXISTS users (
  id BIGSERIAL PRIMARY KEY,
  phone TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  kyc_status TEXT NOT NULL DEFAULT 'UNVERIFIED'
    CHECK (kyc_status IN ('UNVERIFIED','IN_PROGRESS','VERIFIED','FAILED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS otp_codes (
  phone TEXT PRIMARY KEY,
  code TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  attempts INT NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS kyc_verifications (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id),
  provider TEXT NOT NULL DEFAULT 'digilocker',
  session_id TEXT UNIQUE,
  status TEXT NOT NULL DEFAULT 'IN_PROGRESS',
  name_on_id TEXT NOT NULL DEFAULT '',
  last4_ref TEXT NOT NULL DEFAULT '',
  consent_artifact JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  verified_at TIMESTAMPTZ
);

-- Reference pincodes with centroids for radius search (Karnataka + Goa only)
CREATE TABLE IF NOT EXISTS pincodes (
  pincode TEXT PRIMARY KEY,
  city TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('Karnataka','Goa')),
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL
);

CREATE TABLE IF NOT EXISTS listings (
  id BIGSERIAL PRIMARY KEY,
  seller_id BIGINT NOT NULL REFERENCES users(id),
  title TEXT NOT NULL,
  make TEXT NOT NULL,
  model TEXT NOT NULL,
  year INT NOT NULL,
  km INT NOT NULL,
  fuel TEXT NOT NULL,
  transmission TEXT NOT NULL,
  price_paise BIGINT NOT NULL CHECK (price_paise > 0),
  description TEXT NOT NULL DEFAULT '',
  pincode TEXT NOT NULL REFERENCES pincodes(pincode),
  city TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','SOLD','EXPIRED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_listings_pincode ON listings(pincode);
CREATE INDEX IF NOT EXISTS idx_listings_status ON listings(status);

CREATE TABLE IF NOT EXISTS listing_images (
  id BIGSERIAL PRIMARY KEY,
  listing_id BIGINT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  ord INT NOT NULL DEFAULT 0
);

-- Rs 299 packs. SELLER_PACK: 1 listing (4 images). SELLER_EXTRA_LISTING: +1 listing.
-- BUYER_PACK: 9 contact unmaskings. BUYER_EXTRA_UNMASKS: +9 unmaskings.
CREATE TABLE IF NOT EXISTS purchases (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL CHECK (kind IN
    ('SELLER_PACK','SELLER_EXTRA_LISTING','BUYER_PACK','BUYER_EXTRA_UNMASKS')),
  qty INT NOT NULL DEFAULT 1,
  amount_paise BIGINT NOT NULL,
  provider TEXT NOT NULL DEFAULT 'razorpay',
  provider_ref TEXT UNIQUE,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','PAID','FAILED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  paid_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_purchases_user ON purchases(user_id, status);

-- One unmask per (buyer, listing); consumes 1 credit the first time only
CREATE TABLE IF NOT EXISTS unmask_events (
  id BIGSERIAL PRIMARY KEY,
  buyer_id BIGINT NOT NULL REFERENCES users(id),
  listing_id BIGINT NOT NULL REFERENCES listings(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (buyer_id, listing_id)
);

-- Buyer offers: only after unmasking; amount between minFactor x and maxFactor x of list price
CREATE TABLE IF NOT EXISTS offers (
  id BIGSERIAL PRIMARY KEY,
  listing_id BIGINT NOT NULL REFERENCES listings(id),
  buyer_id BIGINT NOT NULL REFERENCES users(id),
  amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
  status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING','ACCEPTED','REJECTED','WITHDRAWN')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_offers_listing ON offers(listing_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_active_offer ON offers(listing_id, buyer_id)
  WHERE status = 'PENDING';

CREATE TABLE IF NOT EXISTS audit_log (
  id BIGSERIAL PRIMARY KEY,
  actor_type TEXT NOT NULL,
  actor_id BIGINT,
  action TEXT NOT NULL,
  detail JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
