import { Router } from 'express';
import { query } from '../db.js';
import { requireAuth, audit } from '../auth.js';
import { randomId } from '../pincodes.js';
import { kycProvider } from '../kycProvider.js';
import { config } from '../config.js';

export const kycRouter = Router();

kycRouter.post('/kyc/init', requireAuth, async (req, res) => {
  if (req.body?.consent !== true) {
    return res.status(400).json({ error: 'explicit_kyc_consent_required' });
  }

  const sessionId = randomId(24);
  await query(
    `INSERT INTO kyc_verifications (user_id, provider, session_id, provider_transaction_id,
       status, consent_artifact)
     VALUES ($1,$2,$3,NULL,'IN_PROGRESS',$4::jsonb)`,
    [
      req.auth.userId,
      kycProvider.name,
      sessionId,
      JSON.stringify({ consent: 'aadhaar_ekyc_share', version: '1', at: new Date().toISOString() }),
    ],
  );
  await query('UPDATE users SET kyc_status = $2 WHERE id = $1', [req.auth.userId, 'IN_PROGRESS']);

  // DEV_MODE only: mock completion path so local end-to-end flows work.
  // Never enabled in production; no identity data is collected.
  if (config.devMode) {
    return res.json({ mock: true, session: sessionId, kyc_status: 'IN_PROGRESS', provider_available: true });
  }

  let started;
  let status = 'UNAVAILABLE';
  try {
    started = await kycProvider.startVerification({
      userId: req.auth.userId,
      sessionId,
    });
    status = ['IN_PROGRESS', 'UNAVAILABLE', 'FAILED'].includes(started?.status) ? started.status : 'FAILED';
  } catch {
    status = 'FAILED';
  }
  const transactionId = String(started?.transactionId || '').slice(0, 200) || null;
  await query(
    `UPDATE kyc_verifications SET status = $2, provider_transaction_id = $3
     WHERE session_id = $1`,
    [sessionId, status, transactionId],
  );
  await query('UPDATE users SET kyc_status = $2 WHERE id = $1', [req.auth.userId, status]);
  await audit('user', req.auth.userId, 'kyc_init', { provider: kycProvider.name, status });

  if (status === 'UNAVAILABLE') {
    return res.status(503).json({
      error: 'kyc_provider_unavailable',
      kyc_status: status,
      message: 'No approved KYC provider is configured. Your consent was recorded; no identity data was collected.',
    });
  }
  if (status === 'FAILED') return res.status(502).json({ error: 'kyc_provider_error', kyc_status: status });
  res.json({ kyc_status: status, provider_available: kycProvider.available, redirect_url: started?.redirectUrl || null });
});

kycRouter.post('/kyc/provider/callback', async (req, res) => {
  if (!kycProvider.available) return res.status(503).json({ error: 'kyc_provider_unavailable' });
  const result = await kycProvider.verifyCallback({
    body: req.body,
    rawBody: req.rawBody,
    headers: req.headers,
  });
  if (!result || !/^[a-f0-9]{48}$/.test(String(result.sessionId || '')) ||
      !['VERIFIED', 'FAILED'].includes(result.status)) {
    return res.status(400).json({ error: 'invalid_provider_callback' });
  }
  const transactionId = String(result.transactionId || '').slice(0, 200);
  const { rows } = await query(
    `UPDATE kyc_verifications SET status = $2, provider_transaction_id = $3,
       verified_at = CASE WHEN $2 = 'VERIFIED' THEN now() ELSE NULL END
     WHERE session_id = $1 AND provider = $4 AND status = 'IN_PROGRESS'
     RETURNING user_id`,
    [result.sessionId, result.status, transactionId || null, kycProvider.name],
  );
  if (!rows[0]) return res.status(404).json({ error: 'kyc_session_not_found' });
  await query('UPDATE users SET kyc_status = $2 WHERE id = $1', [rows[0].user_id, result.status]);
  await audit('system', rows[0].user_id, 'kyc_provider_result', { provider: kycProvider.name, status: result.status });
  res.json({ received: true });
});

kycRouter.get('/kyc/status', requireAuth, async (req, res) => {
  const { rows } = await query('SELECT kyc_status FROM users WHERE id = $1', [req.auth.userId]);
  res.json({ kyc_status: rows[0]?.kyc_status || 'UNVERIFIED', provider_available: kycProvider.available });
});

/**
 * POST /kyc/mock-verify  (DEV_MODE only)
 * Completes a mock verification started via /kyc/init in dev mode so local
 * end-to-end flows (listing, unmask, offers) can be exercised without a
 * licensed KYC provider. Stores derived data only, never an Aadhaar number.
 */
kycRouter.post('/kyc/mock-verify', requireAuth, async (req, res) => {
  if (!config.devMode) return res.status(403).json({ error: 'disabled' });
  const session = String(req.body?.session || '');
  const name = String(req.body?.name || '').slice(0, 80) || 'Verified User';
  const { rows } = await query(
    `UPDATE kyc_verifications
     SET status = 'VERIFIED', name_on_id = $2, last4_ref = $3, verified_at = now()
     WHERE session_id = $1 AND user_id = $4 AND status = 'IN_PROGRESS'
     RETURNING id`,
    [session, name, 'XXXX-XXXX-' + session.slice(-4), req.auth.userId],
  );
  if (!rows[0]) return res.status(400).json({ error: 'no_pending_session' });
  await query(`UPDATE users SET kyc_status = 'VERIFIED' WHERE id = $1`, [req.auth.userId]);
  await audit('user', req.auth.userId, 'kyc_verified', { provider: 'dev-mock' });
  res.json({ kyc_status: 'VERIFIED' });
});
