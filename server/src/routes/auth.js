import { Router } from 'express';
import { query } from '../db.js';
import { requireAuth, signToken, audit } from '../auth.js';
import { randomOtp } from '../pincodes.js';
import { config } from '../config.js';
import { smsProvider } from '../smsProvider.js';

export const authRouter = Router();

// Simple in-memory OTP throttle: 5 requests / 15 min per phone.
const otpHits = new Map();
function otpThrottled(phone) {
  const now = Date.now();
  const windowStart = now - 15 * 60 * 1000;
  const hits = (otpHits.get(phone) || []).filter((t) => t > windowStart);
  if (hits.length >= 5) return true;
  hits.push(now);
  otpHits.set(phone, hits);
  return false;
}

authRouter.post('/auth/otp/request', async (req, res) => {
  const phone = String(req.body?.phone || '').replace(/\D/g, '');
  if (!/^91?[6-9]\d{9}$/.test(phone) && !/^[6-9]\d{9}$/.test(phone)) {
    return res.status(400).json({ error: 'invalid_phone' });
  }
  const normalized = phone.slice(-10);
  if (!config.devMode && !smsProvider.available) {
    return res.status(503).json({ error: 'sms_provider_unavailable' });
  }
  if (otpThrottled(normalized)) return res.status(429).json({ error: 'too_many_requests' });

  const code = randomOtp();
  await query(
    `INSERT INTO otp_codes (phone, code, expires_at, attempts) VALUES ($1,$2, now() + interval '10 minutes', 0)
     ON CONFLICT (phone) DO UPDATE SET code = $2, expires_at = now() + interval '10 minutes', attempts = 0`,
    [normalized, code],
  );
  if (!config.devMode) {
    try {
      await smsProvider.sendOtp({ phone: normalized, code });
    } catch {
      await query('DELETE FROM otp_codes WHERE phone = $1', [normalized]);
      return res.status(502).json({ error: 'otp_delivery_failed' });
    }
  }
  await audit('user', null, 'otp_requested', { phone: `***${normalized.slice(-4)}` });

  const body = { otp_sent: true };
  if (config.devMode) body.dev_otp = code; // dev only — remove in production
  res.json(body);
});

authRouter.post('/auth/otp/verify', async (req, res) => {
  const phone = String(req.body?.phone || '').replace(/\D/g, '').slice(-10);
  const code = String(req.body?.code || '');
  const { rows } = await query('SELECT code, expires_at, attempts FROM otp_codes WHERE phone = $1', [phone]);
  const rec = rows[0];
  if (!rec || rec.attempts >= 5) return res.status(400).json({ error: 'otp_invalid' });
  if (rec.code !== code) {
    await query('UPDATE otp_codes SET attempts = attempts + 1 WHERE phone = $1', [phone]);
    return res.status(400).json({ error: 'otp_invalid' });
  }
  if (new Date(rec.expires_at).getTime() < Date.now()) return res.status(400).json({ error: 'otp_expired' });

  await query('DELETE FROM otp_codes WHERE phone = $1', [phone]);
  await query(
    `INSERT INTO users (phone) VALUES ($1) ON CONFLICT (phone) DO NOTHING`,
    [phone],
  );
  const { rows: urows } = await query('SELECT id FROM users WHERE phone = $1', [phone]);
  const user = urows[0];
  await audit('user', user.id, 'login_otp_verified', {});
  res.json({ token: signToken(user.id), user_id: user.id });
});

authRouter.get('/me', requireAuth, async (req, res) => {
  const { rows } = await query(
    'SELECT id, phone, name, email, kyc_status, created_at FROM users WHERE id = $1',
    [req.auth.userId],
  );
  if (!rows[0]) return res.status(404).json({ error: 'not_found' });
  res.json(rows[0]);
});

authRouter.post('/me', requireAuth, async (req, res) => {
  const name = String(req.body?.name || '').slice(0, 80);
  const email = String(req.body?.email || '').slice(0, 120).toLowerCase();
  await query('UPDATE users SET name = COALESCE(NULLIF($2, \'\'), name), email = COALESCE(NULLIF($3, \'\'), email) WHERE id = $1',
    [req.auth.userId, name, email]);
  res.json({ updated: true });
});
