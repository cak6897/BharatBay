-- BharatBay schema (idempotent — safe to re-run)

CREATE TABLE IF NOT EXISTS users (
  id BIGSERIAL PRIMARY KEY,
  phone TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  kyc_status TEXT NOT NULL DEFAULT 'UNVERIFIED'
    CHECK (kyc_status IN ('UNVERIFIED','IN_PROGRESS','VERIFIED','FAILED','UNAVAILABLE')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_kyc_status_check;
ALTER TABLE users ADD CONSTRAINT users_kyc_status_check
  CHECK (kyc_status IN ('UNVERIFIED','IN_PROGRESS','VERIFIED','FAILED','UNAVAILABLE'));

CREATE TABLE IF NOT EXISTS otp_codes (
  phone TEXT PRIMARY KEY,
  code TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  attempts INT NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS kyc_verifications (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id),
  provider TEXT NOT NULL DEFAULT 'none',
  session_id TEXT UNIQUE,
  provider_transaction_id TEXT,
  status TEXT NOT NULL DEFAULT 'IN_PROGRESS'
    CHECK (status IN ('IN_PROGRESS','VERIFIED','FAILED','UNAVAILABLE')),
  consent_artifact JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  verified_at TIMESTAMPTZ
);
ALTER TABLE kyc_verifications ADD COLUMN IF NOT EXISTS provider_transaction_id TEXT;
ALTER TABLE kyc_verifications DROP COLUMN IF EXISTS name_on_id;
ALTER TABLE kyc_verifications DROP COLUMN IF EXISTS last4_ref;
ALTER TABLE kyc_verifications DROP CONSTRAINT IF EXISTS kyc_verifications_status_check;
ALTER TABLE kyc_verifications ADD CONSTRAINT kyc_verifications_status_check
  CHECK (status IN ('IN_PROGRESS','VERIFIED','FAILED','UNAVAILABLE'));

-- Reference pincodes with centroids for radius search (Karnataka + Goa only)
CREATE TABLE IF NOT EXISTS pincodes (
  pincode TEXT PRIMARY KEY,
  city TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('Karnataka','Goa')),
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  source TEXT NOT NULL DEFAULT 'starter dataset'
);
ALTER TABLE pincodes ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'starter dataset';

CREATE TABLE IF NOT EXISTS vehicle_catalog (
  id BIGSERIAL PRIMARY KEY,
  vehicle_type TEXT NOT NULL CHECK (vehicle_type IN ('CAR','BIKE')),
  make TEXT NOT NULL,
  model TEXT NOT NULL,
  variant TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL,
  imported_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (vehicle_type, make, model, variant)
);

CREATE TABLE IF NOT EXISTS listings (
  id BIGSERIAL PRIMARY KEY,
  seller_id BIGINT NOT NULL REFERENCES users(id),
  vehicle_type TEXT NOT NULL DEFAULT 'CAR'
    CHECK (vehicle_type IN ('CAR','BIKE')),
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
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '90 days')
);
ALTER TABLE listings ADD COLUMN IF NOT EXISTS vehicle_type TEXT NOT NULL DEFAULT 'CAR';
ALTER TABLE listings ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;
UPDATE listings SET expires_at = created_at + INTERVAL '90 days' WHERE expires_at IS NULL;
ALTER TABLE listings ALTER COLUMN expires_at SET DEFAULT (now() + INTERVAL '90 days');
ALTER TABLE listings ALTER COLUMN expires_at SET NOT NULL;
ALTER TABLE listings DROP CONSTRAINT IF EXISTS listings_vehicle_type_check;
ALTER TABLE listings ADD CONSTRAINT listings_vehicle_type_check
  CHECK (vehicle_type IN ('CAR','BIKE'));
CREATE INDEX IF NOT EXISTS idx_listings_pincode ON listings(pincode);
CREATE INDEX IF NOT EXISTS idx_listings_status ON listings(status);
CREATE INDEX IF NOT EXISTS idx_listings_expires_at ON listings(expires_at);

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
    ('SELLER_PACK','SELLER_EXTRA_LISTING','LISTING_RENEWAL','BUYER_PACK','BUYER_EXTRA_UNMASKS')),
  qty INT NOT NULL DEFAULT 1,
  amount_paise BIGINT NOT NULL,
  provider TEXT NOT NULL DEFAULT 'razorpay',
  provider_ref TEXT UNIQUE,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','PAID','FAILED')),
  listing_id BIGINT REFERENCES listings(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  paid_at TIMESTAMPTZ
);
ALTER TABLE purchases ADD COLUMN IF NOT EXISTS listing_id BIGINT REFERENCES listings(id) ON DELETE SET NULL;
ALTER TABLE purchases DROP CONSTRAINT IF EXISTS purchases_kind_check;
ALTER TABLE purchases ADD CONSTRAINT purchases_kind_check CHECK (kind IN
  ('SELLER_PACK','SELLER_EXTRA_LISTING','LISTING_RENEWAL','BUYER_PACK','BUYER_EXTRA_UNMASKS'));
CREATE INDEX IF NOT EXISTS idx_purchases_user ON purchases(user_id, status);

-- Keeps consumed listing credits after the corresponding listing is deleted.
CREATE TABLE IF NOT EXISTS listing_credit_uses (
  id BIGSERIAL PRIMARY KEY,
  purchase_id BIGINT NOT NULL REFERENCES purchases(id),
  listing_id BIGINT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Backfill usage for listings created before credit usage was tracked.
WITH ranked_listings AS (
  SELECT id, seller_id,
         row_number() OVER (PARTITION BY seller_id ORDER BY created_at, id) AS credit_no
  FROM listings
), purchase_slots AS (
  SELECT p.user_id, p.id,
         row_number() OVER (PARTITION BY p.user_id ORDER BY p.paid_at, p.id, slot.n) AS credit_no
  FROM purchases p
  CROSS JOIN LATERAL generate_series(1, p.qty) AS slot(n)
  WHERE p.status = 'PAID' AND p.kind IN ('SELLER_PACK','SELLER_EXTRA_LISTING')
)
INSERT INTO listing_credit_uses (purchase_id, listing_id)
SELECT ps.id, rl.id
FROM ranked_listings rl
JOIN purchase_slots ps ON ps.user_id = rl.seller_id AND ps.credit_no = rl.credit_no
ON CONFLICT (listing_id) DO NOTHING;

-- One unmask per (buyer, listing); consumes 1 credit the first time only
CREATE TABLE IF NOT EXISTS unmask_events (
  id BIGSERIAL PRIMARY KEY,
  buyer_id BIGINT NOT NULL REFERENCES users(id),
  listing_id BIGINT NOT NULL REFERENCES listings(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (buyer_id, listing_id)
);

-- Buyer offers: only after unmasking; amount is limited to 100–160% of list price in the API.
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
