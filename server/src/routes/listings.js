import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { query, withTransaction } from '../db.js';
import { requireAuth, requireKyc, audit } from '../auth.js';
import { maskSellerContact } from '../masking.js';
import { validatePincode, pincodeMeta, nearbyPincodes } from '../pincodes.js';
import { config } from '../config.js';
import { parseSearchRadius } from '../rules.js';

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
  else if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') ext = '.webp';
  else throw Object.assign(new Error('unsupported_image_type'), { status: 400 });
  const name = `${crypto.randomUUID()}${ext}`;
  fs.writeFileSync(path.join(UPLOAD_DIR, name), buf);
  return `/uploads/${name}`;
}

// ---------- credits ----------
export async function listingCredits(userId, runQuery = query) {
  const { rows } = await runQuery(
    `SELECT COALESCE(SUM(qty),0) AS bought FROM purchases
     WHERE user_id = $1 AND status = 'PAID' AND kind IN ('SELLER_PACK','SELLER_EXTRA_LISTING')`,
    [userId],
  );
  const { rows: used } = await runQuery(
    `SELECT COUNT(*)::int AS n FROM listing_credit_uses u
     JOIN purchases p ON p.id = u.purchase_id WHERE p.user_id = $1`,
    [userId],
  );
  return Number(rows[0].bought) - Number(used[0].n);
}

// ---------- create listing (KYC + 1 listing credit + max 4 images) ----------
listingsRouter.post('/listings', requireAuth, requireKyc, async (req, res) => {
  const b = req.body || {};
  const pincode = String(b.pincode || '');
  const state = validatePincode(pincode);
  if (!state) return res.status(400).json({ error: 'pincode_outside_karnataka_goa' });

  const images = Array.isArray(b.images_base64) ? b.images_base64 : [];
  if (images.length > config.pricing.imagesPerListing) {
    return res.status(400).json({ error: `max_${config.pricing.imagesPerListing}_images` });
  }
  const vehicleType = String(b.vehicle_type || '').toUpperCase();
  if (!['CAR', 'BIKE'].includes(vehicleType)) return res.status(400).json({ error: 'invalid_vehicle_type' });
  const rawPrice = String(b.price_paise ?? '');
  if ((typeof b.price_paise === 'number' && !Number.isSafeInteger(b.price_paise)) ||
      !/^\d+$/.test(rawPrice) || BigInt(rawPrice) < 1n || BigInt(rawPrice) > BigInt(Number.MAX_SAFE_INTEGER)) {
    return res.status(400).json({ error: 'invalid_price_paise' });
  }
  if (!Number.isInteger(Number(b.year)) || Number(b.year) < 1886 || Number(b.year) > new Date().getFullYear() + 1 ||
      !Number.isInteger(Number(b.km)) || Number(b.km) < 0 || Number(b.km) > 2147483647) {
    return res.status(400).json({ error: 'invalid_vehicle_details' });
  }

  const meta = await pincodeMeta(pincode);
  const city = String(b.city || meta?.city || '').slice(0, 60) || state;
  const savedImages = [];

  try {
    for (const image of images) savedImages.push(saveImage(image));
    const listing = await withTransaction(async (client) => {
      await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [req.auth.userId]);
      const credits = await listingCredits(req.auth.userId, client.query.bind(client));
      if (credits < 1) {
        throw Object.assign(new Error('no_listing_credits'), { status: 402, code: 'no_listing_credits' });
      }
      const { rows: availableCredits } = await client.query(
        `SELECT p.id FROM purchases p
         WHERE p.user_id = $1 AND p.status = 'PAID'
           AND p.kind IN ('SELLER_PACK','SELLER_EXTRA_LISTING')
           AND p.qty > (SELECT COUNT(*) FROM listing_credit_uses u WHERE u.purchase_id = p.id)
         ORDER BY p.paid_at, p.id LIMIT 1 FOR UPDATE`,
        [req.auth.userId],
      );
      if (!availableCredits[0]) {
        throw Object.assign(new Error('no_listing_credits'), { status: 402, code: 'no_listing_credits' });
      }
      const { rows } = await client.query(
        `INSERT INTO listings (seller_id, vehicle_type, title, make, model, year, km, fuel, transmission,
           price_paise, description, pincode, city, state)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
        [req.auth.userId, vehicleType, String(b.title || `${b.make || ''} ${b.model || ''}`).slice(0, 120),
         String(b.make || 'Unknown').slice(0, 100), String(b.model || '').slice(0, 100),
         Number(b.year), Number(b.km), String(b.fuel || 'Petrol').slice(0, 20),
         String(b.transmission || 'Manual').slice(0, 20), String(b.price_paise),
         String(b.description || '').slice(0, 2000), pincode, city, state],
      );
      await client.query(
        'INSERT INTO listing_credit_uses (purchase_id, listing_id) VALUES ($1,$2)',
        [availableCredits[0].id, rows[0].id],
      );
      for (let i = 0; i < savedImages.length; i++) {
        const url = savedImages[i];
        await client.query('INSERT INTO listing_images (listing_id, url, ord) VALUES ($1,$2,$3)',
          [rows[0].id, url, i]);
      }
      return { ...rows[0], images: savedImages };
    });
    await audit('user', req.auth.userId, 'listing_created', { listing_id: listing.id });
    res.status(201).json(listing);
  } catch (err) {
    for (const image of savedImages) {
      try { fs.unlinkSync(path.join(UPLOAD_DIR, path.basename(image))); } catch { /* best-effort cleanup */ }
    }
    if (err.code === 'no_listing_credits') return res.status(402).json({ error: err.code });
    res.status(err.status || 500).json({ error: err.code || 'server_error' });
  }
});

// ---------- search (pincode exact or radius; Karnataka + Goa only) ----------
listingsRouter.get('/listings', async (req, res) => {
  const { pincode, radius_km, state, q, min_price, max_price, sort, limit, vehicle_type } = req.query;
  const params = [];
  const where = ["l.status = 'ACTIVE'", 'l.expires_at > now()'];
  const type = vehicle_type ? String(vehicle_type).toUpperCase() : null;
  if (type && !['CAR', 'BIKE'].includes(type)) return res.status(400).json({ error: 'invalid_vehicle_type' });
  if (type) {
    params.push(type);
    where.push(`l.vehicle_type = $${params.length}`);
  }
  if (!pincode && radius_km !== undefined) return res.status(400).json({ error: 'pincode_required_for_radius' });

  if (state && !config.allowedStates.includes(state)) return res.status(400).json({ error: 'unsupported_state' });
  if (state) {
    params.push(state);
    where.push(`l.state = $${params.length}`);
  }
  if (pincode) {
    const st = validatePincode(String(pincode));
    if (!st) return res.status(400).json({ error: 'pincode_outside_karnataka_goa' });
    const radius = parseSearchRadius(radius_km);
    if (radius === null) return res.status(400).json({ error: 'radius_must_be_between_0_and_10_km' });
    let pins = [String(pincode)];
    if (radius > 0) {
      if (!await pincodeMeta(String(pincode))) {
        return res.status(503).json({ error: 'pincode_centroid_unavailable' });
      }
      const nearby = await nearbyPincodes(String(pincode), radius);
      pins = nearby.pincodes;
    }
    params.push(pins);
    where.push(`l.pincode = ANY($${params.length})`);
  }
  if (q) {
    params.push(`%${String(q).slice(0, 60)}%`);
    where.push(`(l.title ILIKE $${params.length} OR l.make ILIKE $${params.length} OR l.model ILIKE $${params.length})`);
  }
  if (min_price) {
    if (!/^\d+$/.test(String(min_price)) || BigInt(min_price) > BigInt(Number.MAX_SAFE_INTEGER)) {
      return res.status(400).json({ error: 'invalid_min_price_paise' });
    }
    params.push(String(min_price)); where.push(`l.price_paise >= $${params.length}`);
  }
  if (max_price) {
    if (!/^\d+$/.test(String(max_price)) || BigInt(max_price) > BigInt(Number.MAX_SAFE_INTEGER)) {
      return res.status(400).json({ error: 'invalid_max_price_paise' });
    }
    params.push(String(max_price)); where.push(`l.price_paise <= $${params.length}`);
  }

  const order = sort === 'price_asc' ? 'l.price_paise ASC' :
    sort === 'price_desc' ? 'l.price_paise DESC' : 'l.created_at DESC';
  params.push(Math.min(Math.max(Number(limit) || 50, 1), 100));

  const { rows } = await query(
    `SELECT l.id, l.vehicle_type, l.title, l.make, l.model, l.year, l.km, l.fuel, l.transmission,
            l.price_paise, l.pincode, l.city, l.state, l.created_at, u.name AS seller_name,
            COALESCE((SELECT json_agg(li.url ORDER BY li.ord) FROM listing_images li
              WHERE li.listing_id = l.id), '[]'::json) AS images
     FROM listings l JOIN users u ON u.id = l.seller_id
     WHERE ${where.join(' AND ')}
     ORDER BY ${order} LIMIT $${params.length}`,
    params,
  );
  res.json({ listings: rows, distance_basis: pincode && Number(radius_km) > 0 ? 'pincode_centroids' : null });
});

// ---------- detail (contact masked unless owner or already unmasked) ----------
listingsRouter.get('/listings/:id', async (req, res) => {
  const listingId = Number(req.params.id);
  if (!Number.isSafeInteger(listingId) || listingId < 1) return res.status(404).json({ error: 'not_found' });
  const { rows } = await query(
    `SELECT l.*, u.name AS seller_name, u.phone AS seller_phone, u.email AS seller_email
     FROM listings l JOIN users u ON u.id = l.seller_id
     WHERE l.id = $1 AND l.expires_at > now()`,
    [listingId],
  );
  const l = rows[0];
  if (!l) return res.status(404).json({ error: 'not_found' });

  const { rows: imgs } = await query(
    'SELECT url FROM listing_images WHERE listing_id = $1 ORDER BY ord', [l.id]);

  let authUserId = null;
  try {
    const token = (req.headers.authorization || '').replace(/^Bearer /, '');
    if (token) {
      const payload = jwt.verify(token, config.jwtSecret);
      authUserId = Number(payload.userId);
    }
  } catch { /* anonymous browsing allowed */ }

  const isOwner = authUserId === Number(l.seller_id);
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
     FROM listings l WHERE l.seller_id = $1 AND l.expires_at > now() ORDER BY l.created_at DESC`,
    [req.auth.userId],
  );
  res.json({ listings: rows });
});

// ---------- seller dashboard: listings + offers WITH buyer contact ----------
listingsRouter.get('/seller/dashboard', requireAuth, async (req, res) => {
  const credits = await listingCredits(req.auth.userId);
  const { rows: listings } = await query(
    `SELECT id, title, price_paise, status, pincode, city, created_at, expires_at FROM listings
     WHERE seller_id = $1 AND expires_at > now() ORDER BY created_at DESC`, [req.auth.userId],
  );
  const { rows: offers } = await query(
    `SELECT o.id, o.listing_id, o.amount_paise, o.status, o.created_at,
            l.title AS listing_title, l.price_paise AS list_price_paise,
            b.name AS buyer_name, b.phone AS buyer_phone, b.email AS buyer_email,
            b.kyc_status AS buyer_kyc
     FROM offers o
     JOIN listings l ON l.id = o.listing_id
     JOIN users b ON b.id = o.buyer_id
     WHERE l.seller_id = $1 AND l.expires_at > now()
       AND EXISTS (SELECT 1 FROM unmask_events u WHERE u.buyer_id = o.buyer_id AND u.listing_id = o.listing_id)
     ORDER BY o.created_at DESC`, [req.auth.userId],
  );
  res.json({ listing_credits: credits, listings, offers });
});
