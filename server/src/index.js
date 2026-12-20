import express from 'express';
import path from 'node:path';
import { config } from './config.js';
import { pool, migrate } from './db.js';
import { authRouter } from './routes/auth.js';
import { kycRouter } from './routes/kyc.js';
import { listingsRouter } from './routes/listings.js';
import { offersRouter } from './routes/offers.js';
import { packsRouter } from './routes/packs.js';
import { contactsRouter } from './routes/contacts.js';
import { catalogRouter } from './routes/catalog.js';
import { startListingExpiryJob } from './listingLifecycle.js';

const app = express();

// Keep raw body for webhook signature verification
app.use(express.json({ limit: '18mb', verify: (req, res, buf) => { req.rawBody = buf; } }));

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});

const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(path.dirname(new URL(import.meta.url).pathname), '../uploads');
app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '7d' }));

app.get('/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ ok: true, service: 'bharatbay', states: config.allowedStates });
  } catch {
    res.status(503).json({ ok: false });
  }
});

app.use(authRouter);
app.use(kycRouter);
app.use(listingsRouter);
app.use(offersRouter);
app.use(packsRouter);
app.use(contactsRouter);
app.use(catalogRouter);

// centralized error handler
app.use((err, req, res, next) => {
  console.error('unhandled_error', err);
  if (res.headersSent) return;
  res.status(err.status || 500).json({ error: err.code || 'server_error' });
});

if (process.env.RUN_MIGRATE_ON_BOOT === 'true') {
  await migrate();
}

const server = app.listen(config.port, () => {
  console.log(`bharatbay server listening on :${config.port} (states: ${config.allowedStates.join(', ')})`);
});
const stopListingExpiryJob = startListingExpiryJob();

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    stopListingExpiryJob();
    server.close(() => process.exit(0));
  });
}
