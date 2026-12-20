import { Router } from 'express';
import { query } from '../db.js';
import { requireAuth, audit } from '../auth.js';
import { randomId } from '../pincodes.js';
import { config } from '../config.js';

export const kycRouter = Router();

// All routes require a logged-in user
kycRouter.use((req, res, next) => {
  requireAuth(req, res, next);
});

/**
 * POST /kyc/init
 * Mock mode (default): returns { mock: true, session } — the app then calls
 * POST /kyc/mock-verify to complete verification (dev/demo only).
 * Real mode: returns the DigiLocker OAuth authorize URL. User completes the
 * flow in a browser/webview; DigiLocker redirects to /kyc/digilocker/callback.
 */
kycRouter.post('/kyc/init', async (req, res) => {
  const userId = req.auth.userId;
  const sessionId = randomId(24);
  await query(
    `INSERT INTO kyc_verifications (user_id, session_id, status, consent_artifact)
     VALUES ($1, $2, 'IN_PROGRESS', $3::jsonb)`,
    [userId, sessionId, JSON.stringify({ consent: 'aadhaar_ekyc_share', at: new Date().toISOString() })],
  );
  await query(`UPDATE users SET kyc_status = 'IN_PROGRESS' WHERE id = $1`, [userId]);
  await audit('user', userId, 'kyc_init', { provider: config.digilocker.mock ? 'mock' : 'digilocker' });

  if (config.digilocker.mock) {
    return res.json({ mock: true, session: sessionId });
  }
  const url = new URL(config.digilocker.authUrl);
  url.searchParams.set('client_id', config.digilocker.clientId);
  url.searchParams.set('redirect_uri', config.digilocker.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('state', sessionId);
  res.json({ mock: false, redirect_url: url.toString(), session: sessionId });
});

/**
 * POST /kyc/mock-verify  (only when DIGILOCKER_MOCK=true)
 * Body: { session, name } — simulates a successful DigiLocker eKYC share.
 * Stores derived data only: verified name + masked reference. Never the Aadhaar number.
 */
kycRouter.post('/kyc/mock-verify', async (req, res) => {
  if (!config.digilocker.mock) return res.status(403).json({ error: 'disabled' });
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
  await audit('user', req.auth.userId, 'kyc_verified', { provider: 'mock' });
  res.json({ kyc_status: 'VERIFIED' });
});

/**
 * GET /kyc/digilocker/callback?code=...&state=...
 * Exchanges the OAuth code, fetches the signed eAadhaar XML via DigiLocker,
 * and stores only derived fields (name, masked ref). Best-effort real flow —
 * the exact XML parsing depends on the DigiLocker response contract.
 */
kycRouter.get('/kyc/digilocker/callback', async (req, res) => {
  if (config.digilocker.mock) return res.status(403).json({ error: 'disabled_in_mock_mode' });
  const code = String(req.query.code || '');
  const state = String(req.query.state || ''); // = session id
  if (!code || !state) return res.status(400).json({ error: 'missing_params' });

  try {
    const basic = Buffer.from(
      `${config.digilocker.clientId}:${config.digilocker.clientSecret}`,
    ).toString('base64');
    const tokenRes = await fetch(config.digilocker.tokenUrl, {
      method: 'POST',
      headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        grant_type: 'authorization_code',
        redirect_uri: config.digilocker.redirectUri,
      }),
    });
    if (!tokenRes.ok) throw new Error(`token_exchange_failed_${tokenRes.status}`);
    const token = await tokenRes.json();

    const xmlRes = await fetch(config.digilocker.xmlUrl, {
      headers: { Authorization: `Bearer ${token.access_token}` },
    });
    if (!xmlRes.ok) throw new Error(`xml_fetch_failed_${xmlRes.status}`);
    const xml = await xmlRes.text();

    // Parse minimal derived fields from the eAadhaar XML (never persisted raw).
    const nameMatch = xml.match(/name="([^"]+)"/i) || xml.match(/<name>([^<]+)<\/name>/i);
    const name = nameMatch ? nameMatch[1].slice(0, 80) : 'Verified User';
    const ref = String(token.access_token || '').slice(-4).padStart(4, 'X');

    const { rows } = await query(
      `UPDATE kyc_verifications
       SET status = 'VERIFIED', name_on_id = $2, last4_ref = $3, verified_at = now()
       WHERE session_id = $1 AND status = 'IN_PROGRESS' RETURNING user_id`,
      [state, name, `XXXX-XXXX-${ref}`],
    );
    if (rows[0]) {
      await query(`UPDATE users SET kyc_status = 'VERIFIED' WHERE id = $1`, [rows[0].user_id]);
      await audit('user', rows[0].user_id, 'kyc_verified', { provider: 'digilocker' });
    }
    res.type('text/html').send(
      '<html><body style="font-family:sans-serif;text-align:center;padding:40px">' +
      '<h2>✅ Aadhaar verification complete</h2><p>You can return to the BharatBay app.</p></body></html>',
    );
  } catch (err) {
    await query(
      `UPDATE kyc_verifications SET status = 'FAILED' WHERE session_id = $1`, [state],
    );
    await audit('user', null, 'kyc_failed', { reason: String(err.message || err) });
    res.status(502).json({ error: 'kyc_provider_error' });
  }
});

kycRouter.get('/kyc/status', async (req, res) => {
  const { rows } = await query('SELECT kyc_status FROM users WHERE id = $1', [req.auth.userId]);
  res.json({ kyc_status: rows[0]?.kyc_status || 'UNVERIFIED' });
});
