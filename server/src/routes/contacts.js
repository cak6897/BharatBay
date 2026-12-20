import { Router } from 'express';
import { query, withTransaction } from '../db.js';
import { requireAuth, requireKyc, audit } from '../auth.js';
import { config } from '../config.js';
import { unmaskCredits } from './offers.js';

export const contactsRouter = Router();

contactsRouter.use((req, res, next) => requireAuth(req, res, next));

/**
 * POST /contacts/unmask { listing_id }
 * Consumes 1 unmask credit (first time only — repeat calls are free).
 * Returns the seller's full email + mobile.
 */
contactsRouter.post('/contacts/unmask', requireKyc, async (req, res) => {
  const listingId = Number(req.body?.listing_id);
  if (!Number.isSafeInteger(listingId) || listingId < 1) return res.status(400).json({ error: 'invalid_listing_id' });
  const { rows } = await query(
    `SELECT l.id, l.seller_id, l.status, u.name, u.phone, u.email
     FROM listings l JOIN users u ON u.id = l.seller_id
     WHERE l.id = $1 AND l.expires_at > now()`,
    [listingId],
  );
  const listing = rows[0];
  if (!listing) return res.status(404).json({ error: 'not_found' });
  if (Number(listing.seller_id) === req.auth.userId) return res.status(400).json({ error: 'own_listing' });
  if (listing.status !== 'ACTIVE') return res.status(404).json({ error: 'listing_not_active' });

  let consumed = false;
  try {
    await withTransaction(async (client) => {
      await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [req.auth.userId]);
      const { rows: existing } = await client.query(
        'SELECT 1 FROM unmask_events WHERE buyer_id = $1 AND listing_id = $2',
        [req.auth.userId, listingId],
      );
      if (existing[0]) return;
      const credits = await unmaskCredits(req.auth.userId, client.query.bind(client));
      if (credits < 1) {
        throw Object.assign(new Error('no_unmask_credits'), { code: 'no_unmask_credits' });
      }
      await client.query(
        'INSERT INTO unmask_events (buyer_id, listing_id) VALUES ($1,$2)',
        [req.auth.userId, listingId],
      );
      consumed = true;
    });
  } catch (err) {
    if (err.code === 'no_unmask_credits') return res.status(402).json({ error: err.code });
    throw err;
  }
  if (consumed) {
    await audit('user', req.auth.userId, 'contact_unmasked', { listing_id: listingId });
  }

  res.json({
    listing_id: listingId,
    seller: { name: listing.name || 'Seller', phone: listing.phone, email: listing.email },
  });
});
