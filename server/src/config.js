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
    packAmountPaise: 29900,
    imagesPerListing: 4,
    unmasksPerPack: 9,
  },

  kycProvider: env('KYC_PROVIDER', 'none'),
  catalogAdminToken: env('CATALOG_ADMIN_TOKEN', ''),

  razorpay: {
    keyId: env('RAZORPAY_KEY_ID', ''),
    keySecret: env('RAZORPAY_KEY_SECRET', ''),
    webhookSecret: env('RAZORPAY_WEBHOOK_SECRET', ''),
    enabled: Boolean(
      env('RAZORPAY_KEY_ID', '') &&
      env('RAZORPAY_KEY_SECRET', '') &&
      env('RAZORPAY_WEBHOOK_SECRET', ''),
    ),
  },

  // Only exposes OTPs for local development. Payments are never simulated.
  devMode: env('DEV_MODE', 'false') === 'true',
};

if (!config.jwtSecret || config.jwtSecret.length < 32) {
  throw new Error('JWT_SECRET must be set and at least 32 characters long');
}
if (config.kycProvider !== 'none') {
  throw new Error('KYC_PROVIDER must remain "none" until an approved provider adapter is integrated');
}
