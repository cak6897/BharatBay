import crypto from 'node:crypto';
import { Router } from 'express';
import { query, withTransaction } from '../db.js';
import { config } from '../config.js';
import { validatePincode } from '../pincodes.js';

export const catalogRouter = Router();

function isCatalogAdmin(req) {
  const token = String(req.headers.authorization || '').replace(/^Bearer /, '');
  const expected = config.catalogAdminToken;
  const actualBytes = Buffer.from(token);
  const expectedBytes = Buffer.from(expected);
  return Boolean(expected) && actualBytes.length === expectedBytes.length &&
    crypto.timingSafeEqual(actualBytes, expectedBytes);
}

catalogRouter.get('/catalog', async (req, res) => {
  const type = String(req.query.type || '').toUpperCase();
  if (!['CAR', 'BIKE'].includes(type)) return res.status(400).json({ error: 'invalid_vehicle_type' });
  const { rows } = await query(
    `SELECT make, model, variant, source FROM vehicle_catalog
     WHERE vehicle_type = $1 ORDER BY make, model, variant`,
    [type],
  );
  res.json({ vehicle_type: type, is_exhaustive: false, variants: rows });
});

catalogRouter.post('/admin/catalog/import', async (req, res) => {
  if (!isCatalogAdmin(req)) return res.status(config.catalogAdminToken ? 403 : 503)
    .json({ error: config.catalogAdminToken ? 'admin_required' : 'catalog_admin_not_configured' });
  const source = String(req.body?.source || '').trim().slice(0, 500);
  const variants = req.body?.variants;
  if (!source || !Array.isArray(variants) || variants.length < 1 || variants.length > 10000) {
    return res.status(400).json({ error: 'source_and_variants_required' });
  }
  for (const item of variants) {
    if (!['CAR', 'BIKE'].includes(String(item?.vehicle_type || '').toUpperCase()) ||
        !String(item?.make || '').trim() || !String(item?.model || '').trim() ||
        String(item.make).length > 100 || String(item.model).length > 100 ||
        String(item.variant || '').length > 120) {
      return res.status(400).json({ error: 'invalid_catalog_entry' });
    }
  }
  await withTransaction(async (client) => {
    for (const item of variants) {
      await client.query(
        `INSERT INTO vehicle_catalog (vehicle_type, make, model, variant, source)
         VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (vehicle_type, make, model, variant)
         DO UPDATE SET source = EXCLUDED.source, imported_at = now()`,
        [
          String(item.vehicle_type).toUpperCase(),
          String(item.make).trim(),
          String(item.model).trim(),
          String(item.variant || '').trim(),
          source,
        ],
      );
    }
  });
  res.json({ imported: variants.length, is_exhaustive: false });
});

catalogRouter.post('/admin/pincodes/import', async (req, res) => {
  if (!isCatalogAdmin(req)) return res.status(config.catalogAdminToken ? 403 : 503)
    .json({ error: config.catalogAdminToken ? 'admin_required' : 'catalog_admin_not_configured' });
  const source = String(req.body?.source || '').trim().slice(0, 500);
  const pincodes = req.body?.pincodes;
  if (!source || !Array.isArray(pincodes) || pincodes.length < 1 || pincodes.length > 10000) {
    return res.status(400).json({ error: 'source_and_pincodes_required' });
  }
  for (const item of pincodes) {
    const state = validatePincode(String(item?.pincode || ''));
    if (!state || state !== item.state || !String(item.city || '').trim() ||
        typeof item.lat !== 'number' || typeof item.lng !== 'number' ||
        !Number.isFinite(item.lat) || !Number.isFinite(item.lng) ||
        Number(item.lat) < -90 || Number(item.lat) > 90 ||
        Number(item.lng) < -180 || Number(item.lng) > 180) {
      return res.status(400).json({ error: 'invalid_pincode_entry' });
    }
  }
  await withTransaction(async (client) => {
    for (const item of pincodes) {
      await client.query(
        `INSERT INTO pincodes (pincode, city, state, lat, lng, source)
         VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (pincode)
         DO UPDATE SET city = EXCLUDED.city, state = EXCLUDED.state, lat = EXCLUDED.lat,
           lng = EXCLUDED.lng, source = EXCLUDED.source`,
        [item.pincode, item.city.trim(), item.state, Number(item.lat), Number(item.lng), source],
      );
    }
  });
  res.json({ imported: pincodes.length });
});
