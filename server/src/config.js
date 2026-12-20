const env = (k, d) => process.env[k] ?? d;

export const config = {
  port: Number(env('PORT', 8080)),
  nodeEnv: env('NODE_ENV', 'development'),

  jwtSecret: env('JWT_SECRET', ''),
  authJwtTtlSeconds: Number(env('AUTH_JWT_TTL_SECONDS', 2592000)), // 30 days

  db: {
    host: env('PGHOST', 'localhost'),
    port: Number(env('PGPORT', 5432)),
    user: env('PGUSER', 'bharatbay'),
    password: env('PGPASSWORD', 'bharatbay'),
    database: env('PGDATABASE', 'bharatbay'),
  },

  // Karnataka + Goa only
  allowedStates: ['Karnataka', 'Goa'],

  pricing: {
    packAmountPaise: Number(env('PACK_AMOUNT_PAISE', 29900)), // Rs 299
    imagesPerListing: Number(env('IMAGES_PER_LISTING', 4)),
    unmasksPerPack: Number(env('UNMASKS_PER_PACK', 9)),
  },

  // Buyer offers: between minFactor x and maxFactor x of the seller list price.
  // Default: offer must be >= list price and <= 1.6 x list price (max 60% above).
  offer: {
    minFactor: Number(env('OFFER_MIN_FACTOR', 1.0)),
    maxFactor: Number(env('OFFER_MAX_FACTOR', 1.6)),
  },

  digilocker: {
    mock: env('DIGILOCKER_MOCK', 'true') === 'true',
    clientId: env('DIGILOCKER_CLIENT_ID', ''),
    clientSecret: env('DIGILOCKER_CLIENT_SECRET', ''),
    redirectUri: env('DIGILOCKER_REDIRECT_URI', ''),
    authUrl: 'https://api.digitallocker.gov.in/public/oauth2/1/authorize',
    tokenUrl: 'https://api.digitallocker.gov.in/public/oauth2/1/token',
    xmlUrl: 'https://api.digitallocker.gov.in/public/oauth2/1/xml/eadhaar',
  },

  razorpay: {
    keyId: env('RAZORPAY_KEY_ID', ''),
    keySecret: env('RAZORPAY_KEY_SECRET', ''),
    webhookSecret: env('RAZORPAY_WEBHOOK_SECRET', ''),
    enabled: Boolean(env('RAZORPAY_KEY_ID', '') && env('RAZORPAY_KEY_SECRET', '')),
  },

  // Dev-only shortcuts: OTP returned in response, payments auto-granted.
  devMode: env('DEV_MODE', 'true') === 'true',
};

if (!config.jwtSecret || config.jwtSecret.length < 32) {
  throw new Error('JWT_SECRET must be set and at least 32 characters long');
}
