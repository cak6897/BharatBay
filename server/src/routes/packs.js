import { Router } from 'express';
import crypto from 'node:crypto';
import { query, withTransaction } from '../db.js';
import { requireAuth, requireKyc, audit } from '../auth.js';
import { config } from '../config.js';
import { unmaskCredits } from './offers.js';

export const packsRouter = Router();

export const PACKS = {
  SELLER_PACK: { amount_paise: config.pricing.packAmountPaise, qty: 1,
    label: 'Seller Pack: 1 listing (up to 4 images)' },
  SELLER_EXTRA_LISTING: { amount_paise: config.pricing.packAmountPaise, qty: 1,
    label: 'Additional listing (up to 4 images)' },
  BUYER_PACK: { amount_paise: config.pricing.packAmountPaise, qty: 1,
    label: `Buyer Pack: ${config.pricing.unmasksPerPack} seller contact unmaskings` },
  BUYER_EXTRA_UNMASKS: { amount_paise: config.pricing.packAmountPaise, qty: 1,
    label: `${config.pricing.unmasksPerPack} additional seller contact unmaskings` },
};

packsRouter.use((req, res, next) => requireAuth(req, res, next));

// GET /wallet — credits + purchase history
packsRouter.get('/wallet', async (req, res) => {
  const listingCredits = await (async () => {
    const { rows } = await query(
      `SELECT COALESCE(SUM(qty),0) AS bought FROM purchases
       WHERE user_id = $1 AND status = 'PAID' AND kind IN ('SELLER_PACK','SELLER_EXTRA_LISTING')`,
      [req.auth.userId]);
    const { rows: created } = await query(
      'SELECT COUNT(*)::int AS n FROM listings WHERE seller_id = $1', [req.auth.userId]);
    return Number(rows[0].bought) - Number(created[0].n);
  })();
  const unmaskCredits = await unmaskCredits(req.auth.userId);
  const { rows: purchases } = await query(
    `SELECT id, kind, amount_paise, status, provider_ref, created_at, paid_at
     FROM purchases WHERE user_id = $1 ORDER BY created_at DESC`, [req.auth.userId]);
  res.json({ listing_credits: listingCredits, unmask_credits: unmaskCredits, purchases });
});

/**
 * POST /packs/purchase { kind }
 * Returns a Razorpay order for checkout, or (DEV_MODE) grants immediately.
 */
packsRouter.post('/packs/purchase', async (req, res) => {
  const kind = String(req.body?.kind || '');
  const pack = PACKS[kind];
  if (!pack) return res.status(400).json({ error: 'invalid_pack' });

  if (!config.razorpay.enabled && config.devMode) {
    // Dev: grant instantly so flows can be exercised without keys
    const { rows } = await query(
      `INSERT INTO purchases (user_id, kind, qty, amount_paise, provider, status, paid_at)
       VALUES ($1,$2,$3,$4,'dev','PAID', now()) RETURNING id`,
      [req.auth.userId, kind, pack.qty, pack.amount_paise],
    );
    await audit('user', req.auth.userId, 'purchase_granted_dev', { kind });
    return res.json({ purchase_id: rows[0].id, status: 'PAID', dev: true });
  }
  if (!config.razorpay.enabled) return res.status(503).json({ error: 'payments_not_configured' });

  const receipt = `bb${Date.now()}${crypto.randomInt(100, 999)}`;
  const orderRes = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${config.razorpay.keyId}:${config.razorpay.keySecret}`).toString('base64')}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ amount: pack.amount_paise, currency: 'INR', receipt, notes: { kind } }),
  });
  if (!orderRes.ok) return res.status(502).json({ error: 'order_create_failed' });
  const order = await orderRes.json();

  const { rows } = await query(
    `INSERT INTO purchases (user_id, kind, qty, amount_paise, provider, provider_ref, status)
     VALUES ($1,$2,$3,$4,'razorpay',$5,'PENDING') RETURNING id`,
    [req.auth.userId, kind, pack.qty, pack.amount_paise, order.id],
  );
  res.json({
    purchase_id: rows[0].id,
    razorpay_order_id: order.id,
    amount_paise: pack.amount_paise,
    key_id: config.razorpay.keyId,
  });
});

// Razorpay webhook — HMAC-verified, marks purchase PAID (idempotent)
packsRouter.post('/payments/webhook', async (req, res) => {
  const raw = (req.rawBody && Buffer.isBuffer(req.rawBody)) ? req.rawBody : Buffer.from(JSON.stringify(req.body || {}));
  const sig = req.headers['x-razorpay-signature'] || '';
  const expected = crypto.createHmac('sha256', config.razorpay.webhookSecret).update(raw).digest('hex');
  if (!config.razorpay.webhookSecret ||
      sig.length !== expected.length ||
      !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
    return res.status(400).json({ error: 'bad_signature' });
  }
  const event = JSON.parse(raw.toString('utf8'));
  if (event.event === 'payment.captured') {
    const orderId = event.payload?.payment?.entity?.order_id;
    const payAmount = event.payload?.payment?.entity?.amount;
    const { rows } = await query(
      'SELECT id, amount_paise, status FROM purchases WHERE provider_ref = $1', [orderId]);
    const purchase = rows[0];
    if (purchase && purchase.status === 'PENDING') {
      if (Number(payAmount) !== Number(purchase.amount_paise)) {
        await query(`UPDATE purchases SET status = 'FAILED' WHERE id = $1`, [purchase.id]);
        await audit('system', null, 'purchase_amount_mismatch', { purchase_id: purchase.id });
      } else {
        await withTransaction(async (client) => {
          const r = await client.query(
            `UPDATE purchases SET status = 'PAID', paid_at = now()
             WHERE id = $1 AND status = 'PENDING' RETURNING id`, [purchase.id]);
          if (r.rows[0]) {
            await client.query(
              'INSERT INTO audit_log (actor_type, action, detail) VALUES ($1,$2,$3)',
              ['system', 'purchase_paid', JSON.stringify({ purchase_id: purchase.id, order_id: orderId })]);
          }
        });
      }
    }
  }
  res.json({ ok: true });
});

// Dev-only confirm (used when Razorpay keys are absent in dev/demo)
packsRouter.post('/payments/dev-confirm', async (req, res) => {
  if (!config.devMode) return res.status(403).json({ error: 'disabled' });
  const id = Number(req.body?.purchase_id);
  const { rows } = await query(
    `UPDATE purchases SET status = 'PAID', paid_at = now()
     WHERE id = $1 AND user_id = $2 AND status = 'PENDING' RETURNING id, kind`,
    [id, req.auth.userId],
  );
  if (!rows[0]) return res.status(404).json({ error: 'no_pending_purchase' });
  res.json({ status: 'PAID' });
});
