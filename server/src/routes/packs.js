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

// GET /wallet — credits + purchase history
packsRouter.get('/wallet', requireAuth, async (req, res) => {
  const listingCredits = await (async () => {
    const { rows } = await query(
      `SELECT COALESCE(SUM(qty),0) AS bought FROM purchases
       WHERE user_id = $1 AND status = 'PAID' AND kind IN ('SELLER_PACK','SELLER_EXTRA_LISTING')`,
      [req.auth.userId]);
    const { rows: created } = await query(
      'SELECT COUNT(*)::int AS n FROM listings WHERE seller_id = $1', [req.auth.userId]);
    return Number(rows[0].bought) - Number(created[0].n);
  })();
  const availableUnmaskCredits = await unmaskCredits(req.auth.userId);
  const { rows: purchases } = await query(
    `SELECT id, kind, amount_paise, status, provider_ref, created_at, paid_at
     FROM purchases WHERE user_id = $1 ORDER BY created_at DESC`, [req.auth.userId]);
  res.json({ listing_credits: listingCredits, unmask_credits: availableUnmaskCredits, purchases });
});
/**
 * POST /packs/purchase { kind }
 * Returns a Razorpay order for checkout. Credits are granted only by the
 * verified provider webhook.
 */
packsRouter.post('/packs/purchase', requireAuth, async (req, res) => {
  const kind = String(req.body?.kind || '');
  const pack = PACKS[kind];
  if (!pack) return res.status(400).json({ error: 'invalid_pack' });

  if (!config.razorpay.enabled) return res.status(503).json({ error: 'payments_not_configured' });

  const receipt = `bb${Date.now()}${crypto.randomInt(100, 999)}`;
  let order;
  try {
    const orderRes = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`${config.razorpay.keyId}:${config.razorpay.keySecret}`).toString('base64')}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ amount: pack.amount_paise, currency: 'INR', receipt, notes: { kind } }),
      signal: AbortSignal.timeout(15000),
    });
    if (!orderRes.ok) return res.status(502).json({ error: 'order_create_failed' });
    order = await orderRes.json();
  } catch {
    return res.status(502).json({ error: 'payment_provider_unavailable' });
  }
  if (order.amount !== pack.amount_paise || order.currency !== 'INR' || !order.id) {
    return res.status(502).json({ error: 'invalid_payment_order' });
  }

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
  const signature = Buffer.from(String(sig));
  const expectedSignature = Buffer.from(expected);
  if (!config.razorpay.webhookSecret ||
      signature.length !== expectedSignature.length ||
      !/^[a-f0-9]{64}$/i.test(String(sig)) ||
      !crypto.timingSafeEqual(signature, expectedSignature)) {
    return res.status(400).json({ error: 'bad_signature' });
  }
  const event = JSON.parse(raw.toString('utf8'));
  if (event.event === 'payment.captured') {
    const orderId = event.payload?.payment?.entity?.order_id;
    const payment = event.payload?.payment?.entity;
    const payAmount = payment?.amount;
    const { rows } = await query(
      'SELECT id, amount_paise, status FROM purchases WHERE provider_ref = $1', [orderId]);
    const purchase = rows[0];
    if (purchase && purchase.status === 'PENDING') {
      if (payment?.currency !== 'INR' || Number(payAmount) !== Number(purchase.amount_paise)) {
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

/**
 * POST /payments/verify { purchase_id, razorpay_payment_id }
 * Client-side checkout callback: fetch the payment entity straight from the
 * Razorpay API and confirm order + amount + captured status before granting.
 * (Authoritative path; the HMAC-verified webhook remains the redundant grant.)
 */
packsRouter.post('/payments/verify', requireAuth, async (req, res) => {
  if (!config.razorpay.enabled) return res.status(503).json({ error: 'payments_not_configured' });
  const purchaseId = Number(req.body?.purchase_id);
  const paymentId = String(req.body?.razorpay_payment_id || '');
  if (!purchaseId || !/^pay_[A-Za-z0-9]{8,}$/.test(paymentId)) {
    return res.status(400).json({ error: 'invalid_body' });
  }

  const { rows } = await query(
    'SELECT id, amount_paise, provider_ref, status FROM purchases WHERE id = $1 AND user_id = $2',
    [purchaseId, req.auth.userId]);
  const purchase = rows[0];
  if (!purchase) return res.status(404).json({ error: 'no_purchase' });
  if (purchase.status === 'PAID') return res.json({ status: 'PAID' }); // idempotent
  if (purchase.status === 'FAILED') return res.status(409).json({ error: 'purchase_failed' });

  let payment;
  try {
    const payRes = await fetch(`https://api.razorpay.com/v1/payments/${paymentId}`, {
      headers: {
        Authorization: `Basic ${Buffer.from(
          `${config.razorpay.keyId}:${config.razorpay.keySecret}`).toString('base64')}`,
      },
      signal: AbortSignal.timeout(15000),
    });
    if (!payRes.ok) return res.status(502).json({ error: 'payment_lookup_failed' });
    payment = await payRes.json();
  } catch {
    return res.status(502).json({ error: 'payment_provider_unavailable' });
  }

  if (payment.order_id !== purchase.provider_ref) {
    return res.status(400).json({ error: 'order_mismatch' });
  }
  if (payment.currency !== 'INR' || Number(payment.amount) !== Number(purchase.amount_paise)) {
    await query(`UPDATE purchases SET status = 'FAILED' WHERE id = $1`, [purchase.id]);
    await audit('system', null, 'purchase_amount_mismatch_verify', { purchase_id: purchase.id });
    return res.status(400).json({ error: 'amount_mismatch' });
  }
  if (payment.status !== 'captured' && payment.status !== 'authorized') {
    return res.status(402).json({ error: 'payment_not_captured', status: payment.status });
  }

  await withTransaction(async (client) => {
    const r = await client.query(
      `UPDATE purchases SET status = 'PAID', paid_at = now()
       WHERE id = $1 AND status = 'PENDING' RETURNING id`, [purchase.id]);
    if (r.rows[0]) {
      await client.query(
        'INSERT INTO audit_log (actor_type, action, detail) VALUES ($1,$2,$3)',
        ['system', 'purchase_paid_verified', JSON.stringify({ purchase_id: purchase.id, payment_id: paymentId })]);
    }
  });
  res.json({ status: 'PAID' });
});
