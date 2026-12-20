import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { query, withTransaction } from '../db.js';
import { requireAuth, requireKyc, audit } from '../auth.js';
import { maskSellerContact } from '../masking.js';
import { validatePincode, pincodeMeta, nearbyPincodes } from '../pincodes.js';
import { config } from '../config.js';

export const listingsRouter = Router();

const UPLOAD_DIR = process.env.UPLOAD_DIR || path.resolve(path.dirname(new URL('../index.js', import.meta.url).pathname), '../uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

// ---------- image upload (base64 -> file) ----------
function saveImage(b64) {
  const buf = Buffer.from(String(b64).replace(/^data:[^;]+;base64,/, ''), 'base64');
  if (buf.length === 0) throw Object.assign(new Error('empty_image'), { status: 400 });
  if (buf.length > 3 * 1024 * 1024) throw Object.assign(new Error('image_too_large_3mb'), { status: 400 });
  let ext = '.bin';
  if (buf[0] === 0xff && buf[1] === 0xd8) ext = '.jpg';
  else if (buf[0] === 0x89 && buf[1] === 0x50) ext = '.png';
  const name = `${crypto.randomUUID()}${ext}`;
  fs.writeFileSync(path.join(UPLOAD_DIR, name), buf);
  return `/uploads/${name}`;
}

// ---------- credits ----------
export async function listingCredits(userId) {
  const { rows } = await query(
    `SELECT COALESCE(SUM(qty),0) AS bought FROM purchases
     WHERE user_id = $1 AND status = 'PAID' AND kind IN ('SELLER_PACK','SELLER_EXTRA_LISTING')`,
    [userId],
  );
  const { rows: created } = await query('SELECT COUNT(*)::int AS n FROM listings WHERE seller_id = $1', [userId]);
  return Number(rows[0].bought) - Number(created[0].n);
}

// ---------- create listing (KYC + 1 listing credit + max 4 images) ----------
listingsRouter.post('/listings', requireAuth, requireKyc, async (req, res) => {
  const b = req.body || {};
  const pincode = String(b.pincode || '');
  const state = validatePincode(pincode);
  if (!state) return res.status(400).json({ error: 'pincode_outside_karnataka_goa' });

  const images = Array.isArray(b.images_base64) ? b.images_base64.slice(0, config.pricing.imagesPerListing) : [];
  if (images.length > config.pricing.imagesPerListing) {
    return res.status(400).json({ error: `max_${config.pricing.imagesPerListing}_images` });
  }

  const meta = await pincodeMeta(pincode);
  const city = String(b.city || meta?.city || '').slice(0, 60) || state;

  try {
    const listing = await withTransaction(async (client) => {
      const credits = await listingCredits(req.auth.userId);
      if (credits < 1) {
        throw Object.assign(new Error('no_listing_credits'), { status: 402, code: 'no_listing_credits' });
      }
      const { rows } = await client.query(
        `INSERT INTO listings (seller_id, title, make, model, year, km, fuel, transmission,
           price_paise, description, pincode, city, state)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
        [req.auth.userId, String(b.title || `${b.make || ''} ${b.model || ''}`).slice(0, 120),
         String(b.make || 'Unknown').slice(0, 40), String(b.model || '').slice(0, 40),
         Number(b.year) || 2015, Number(b.km) || 0, String(b.fuel || 'Petrol').slice(0, 20),
         String(b.transmission || 'Manual').slice(0, 20), Number(b.price_paise) || 0,
         String(b.description || '').slice(0, 2000), pincode, city, state],
      );
      const saved = [];
      for (let i = 0; i < images.length; i++) {
        const url = saveImage(images[i]);
        await client.query('INSERT INTO listing_images (listing_id, url, ord) VALUES ($1,$2,$3)',
          [rows[0].id, url, i]);
        saved.push(url);
      }
      return { ...rows[0], images: saved };
    });
    await audit('user', req.auth.userId, 'listing_created', { listing_id: listing.id });
    res.status(201).json(listing);
  } catch (err) {
    if (err.code === 'no_listing_credits') return res.status(402).json({ error: err.code });
    res.status(err.status || 500).json({ error: err.code || 'server_error' });
  }
});

// ---------- search (pincode exact or radius; Karnataka + Goa only) ----------
listingsRouter.get('/listings', async (req, res) => {
  const { pincode, radius_km, state, q, min_price, max_price, sort, limit } = req.query;
  const params = [];
  const where = ["l.status = 'ACTIVE'"];

  if (state && config.allowedStates.includes(state)) {
    params.push(state);
    where.push(`l.state = $${params.length}`);
  }
  if (pincode) {
    const st = validatePincode(String(pincode));
    if (!st) return res.status(400).json({ error: 'pincode_outside_karnataka_goa' });
    const radius = Number(radius_km) || 0;
    let pins = [String(pincode)];
    if (radius > 0) {
      const nearby = await nearbyPincodes(String(pincode), radius);
      pins = nearby.pincodes.length ? nearby.pincodes : pins;
    }
    params.push(pins);
    where.push(`l.pincode = ANY($${params.length})`);
  }
  if (q) {
    params.push(`%${String(q).slice(0, 60)}%`);
    where.push(`(l.title ILIKE $${params.length} OR l.make ILIKE $${params.length} OR l.model ILIKE $${params.length})`);
  }
  if (min_price) { params.push(Number(min_price)); where.push(`l.price_paise >= $${params.length}`); }
  if (max_price) { params.push(Number(max_price)); where.push(`l.price_paise <= $${params.length}`); }

  const order = sort === 'price_asc' ? 'l.price_paise ASC' :
    sort === 'price_desc' ? 'l.price_paise DESC' : 'l.created_at DESC';
  params.push(Math.min(Number(limit) || 50, 100));

  const { rows } = await query(
    `SELECT l.id, l.title, l.make, l.model, l.year, l.km, l.fuel, l.transmission,
            l.price_paise, l.pincode, l.city, l.state, l.created_at, u.name AS seller_name,
            COALESCE((SELECT json_agg(li.url ORDER BY li.ord) FROM listing_images li
              WHERE li.listing_id = l.id), '[]'::json) AS images
     FROM listings l JOIN users u ON u.id = l.seller_id
     WHERE ${where.join(' AND ')}
     ORDER BY ${order} LIMIT $${params.length}`,
    params,
  );
  res.json({ listings: rows });
});

// ---------- detail (contact masked unless owner or already unmasked) ----------
listingsRouter.get('/listings/:id', async (req, res) => {
  const { rows } = await query(
    `SELECT l.*, u.name AS seller_name, u.phone AS seller_phone, u.email AS seller_email
     FROM listings l JOIN users u ON u.id = l.seller_id WHERE l.id = $1`,
    [Number(req.params.id)],
  );
  const l = rows[0];
  if (!l) return res.status(404).json({ error: 'not_found' });

  const { rows: imgs } = await query(
    'SELECT url FROM listing_images WHERE listing_id = $1 ORDER BY ord', [l.id]);

  let authUserId = null;
  try {
    const token = (req.headers.authorization || '').replace(/^Bearer /, '');
    if (token) {
      const { jwt } = await import('jsonwebtoken');
      const payload = jwt.verify(token, config.jwtSecret);
      authUserId = Number(payload.userId);
    }
  } catch { /* anonymous browsing allowed */ }

  const isOwner = authUserId === l.seller_id;
  let unmasked = false;
  if (authUserId && !isOwner) {
    const { rows: ev } = await query(
      'SELECT 1 FROM unmask_events WHERE buyer_id = $1 AND listing_id = $2', [authUserId, l.id]);
    unmasked = Boolean(ev[0]);
  }

  const seller_contact = isOwner || unmasked
    ? { name: l.seller_name, phone: l.seller_phone, email: l.seller_email, unmasked: true }
    : { ...maskSellerContact({ name: l.seller_name, phone: l.seller_phone, email: l.seller_email }), unmasked: false };

  delete l.seller_phone; delete l.seller_email;
  res.json({ ...l, images: imgs.map((r) => r.url), seller_contact, is_owner: isOwner });
});

// ---------- seller: my listings ----------
listingsRouter.get('/seller/listings', requireAuth, async (req, res) => {
  const { rows } = await query(
    `SELECT l.*, COALESCE((SELECT json_agg(li.url ORDER BY li.ord) FROM listing_images li
       WHERE li.listing_id = l.id), '[]'::json) AS images
     FROM listings l WHERE l.seller_id = $1 ORDER BY l.created_at DESC`,
    [req.auth.userId],
  );
  res.json({ listings: rows });
});

// ---------- seller dashboard: listings + offers WITH buyer contact ----------
listingsRouter.get('/seller/dashboard', requireAuth, async (req, res) => {
  const credits = await listingCredits(req.auth.userId);
  const { rows: listings } = await query(
    `SELECT id, title, price_paise, status, pincode, city, created_at FROM listings
     WHERE seller_id = $1 ORDER BY created_at DESC`, [req.auth.userId],
  );
  const { rows: offers } = await query(
    `SELECT o.id, o.listing_id, o.amount_paise, o.status, o.created_at,
            l.title AS listing_title, l.price_paise AS list_price_paise,
            b.name AS buyer_name, b.phone AS buyer_phone, b.email AS buyer_email,
            b.kyc_status AS buyer_kyc
     FROM offers o
     JOIN listings l ON l.id = o.listing_id
     JOIN users b ON b.id = o.buyer_id
     WHERE l.seller_id = $1
     ORDER BY o.created_at DESC`, [req.auth.userId],
  );
  res.json({ listing_credits: credits, listings, offers });
});
