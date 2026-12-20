import { Router } from 'express';
import { query, withTransaction } from '../db.js';
import { requireAuth, requireKyc, audit } from '../auth.js';
import { config } from '../config.js';
import { isValidOfferAmount, offerBounds } from '../rules.js';

export const offersRouter = Router();

export async function unmaskCredits(userId, runQuery = query) {
  const { rows } = await runQuery(
    `SELECT COALESCE(SUM(qty),0) AS packs FROM purchases
     WHERE user_id = $1 AND status = 'PAID' AND kind IN ('BUYER_PACK','BUYER_EXTRA_UNMASKS')`,
    [userId],
  );
  const { rows: used } = await runQuery(
    'SELECT COUNT(*)::int AS n FROM unmask_events WHERE buyer_id = $1', [userId]);
  return Number(rows[0].packs) * config.pricing.unmasksPerPack - Number(used[0].n);
}

/**
 * POST /offers { listing_id, amount_paise }
 * Buyer must be KYC-verified, must have unmasked the seller contact for this
 * listing, and the offer must be between 1.0x and 1.6x the list price.
 */
offersRouter.post('/offers', requireAuth, requireKyc, async (req, res) => {
  const listingId = Number(req.body?.listing_id);
  const rawAmount = req.body?.amount_paise;
  const amount = String(rawAmount ?? '');
  if (!Number.isSafeInteger(listingId) || listingId < 1 ||
      (typeof rawAmount === 'number' && !Number.isSafeInteger(rawAmount)) || !/^\d+$/.test(amount)) {
    return res.status(400).json({ error: 'invalid_body' });
  }

  const { rows } = await query('SELECT * FROM listings WHERE id = $1 AND expires_at > now()', [listingId]);
  const listing = rows[0];
  if (!listing || listing.status !== 'ACTIVE') return res.status(404).json({ error: 'listing_not_active' });
  if (listing.seller_id === req.auth.userId) return res.status(400).json({ error: 'own_listing' });

  const bounds = offerBounds(listing.price_paise);
  if (!isValidOfferAmount(amount, bounds)) {
    return res.status(400).json({
      error: 'offer_out_of_range',
      min_paise: String(bounds.min), max_paise: String(bounds.max),
    });
  }

  const { rows: ev } = await query(
    'SELECT 1 FROM unmask_events WHERE buyer_id = $1 AND listing_id = $2',
    [req.auth.userId, listingId],
  );
  if (!ev[0]) return res.status(403).json({ error: 'unmask_required_before_offer' });

  try {
    const offer = await withTransaction(async (client) => {
      const { rows: ins } = await client.query(
        `INSERT INTO offers (listing_id, buyer_id, amount_paise) VALUES ($1,$2,$3) RETURNING *`,
        [listingId, req.auth.userId, amount],
      );
      return ins[0];
    });
    await audit('user', req.auth.userId, 'offer_placed', { listing_id: listingId, amount_paise: amount });
    res.status(201).json(offer);
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'offer_already_pending' });
    throw err;
  }
});

// Seller accepts/rejects an offer on their own listing
offersRouter.post('/offers/:id/decision', requireAuth, async (req, res) => {
  const action = String(req.body?.action || '').toUpperCase();
  if (!['ACCEPTED', 'REJECTED'].includes(action)) return res.status(400).json({ error: 'invalid_action' });
  const offerId = Number(req.params.id);
  if (!Number.isSafeInteger(offerId) || offerId < 1) return res.status(404).json({ error: 'not_found' });

  const { rows } = await query(
    `SELECT o.*, l.seller_id FROM offers o JOIN listings l ON l.id = o.listing_id
     WHERE o.id = $1 AND l.expires_at > now()`,
    [offerId],
  );
  const offer = rows[0];
  if (!offer) return res.status(404).json({ error: 'not_found' });
  if (offer.seller_id !== req.auth.userId) return res.status(403).json({ error: 'not_your_listing' });
  if (offer.status !== 'PENDING') return res.status(409).json({ error: 'already_decided' });

  await withTransaction(async (client) => {
    await client.query('UPDATE offers SET status = $2 WHERE id = $1', [offer.id, action]);
    if (action === 'ACCEPTED') {
      await client.query(`UPDATE offers SET status = 'REJECTED' WHERE listing_id = $1 AND id <> $2 AND status = 'PENDING'`,
        [offer.listing_id, offer.id]);
      await client.query(`UPDATE listings SET status = 'SOLD' WHERE id = $1`, [offer.listing_id]);
    }
  });
  await audit('user', req.auth.userId, `offer_${action.toLowerCase()}`, { offer_id: offer.id });
  res.json({ id: offer.id, status: action });
});

// Buyer's own offers
offersRouter.get('/offers/mine', requireAuth, async (req, res) => {
  const { rows } = await query(
    `SELECT o.*, l.title AS listing_title, l.price_paise AS list_price_paise, l.city
     FROM offers o JOIN listings l ON l.id = o.listing_id
     WHERE o.buyer_id = $1 ORDER BY o.created_at DESC`, [req.auth.userId],
  );
  res.json({ offers: rows });
});
