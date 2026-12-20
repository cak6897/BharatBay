import crypto from 'node:crypto';
import { query } from './db.js';

// Karnataka: 56xxxx–59xxxx ; Goa: 403xxx
const KA_RE = /^5[6-9]\d{4}$/;
const GA_RE = /^403\d{3}$/;

export function validatePincode(pincode) {
  if (KA_RE.test(pincode)) return 'Karnataka';
  if (GA_RE.test(pincode)) return 'Goa';
  return null;
}

export async function pincodeMeta(pincode) {
  const { rows } = await query('SELECT city, state, lat, lng FROM pincodes WHERE pincode = $1', [pincode]);
  return rows[0] || null;
}

// Pincodes within `radiusKm` of the given pincode's centroid (haversine).
export async function nearbyPincodes(pincode, radiusKm) {
  const meta = await pincodeMeta(pincode);
  if (!meta) return { states: [], pincodes: [pincode] };
  const { rows } = await query(
    `SELECT pincode FROM pincodes
     WHERE (6371 * acos(least(1, greatest(-1,
       cos(radians($1)) * cos(radians(lat)) * cos(radians(lng) - radians($2))
       + sin(radians($1)) * sin(radians(lat)))))) <= $3`,
    [meta.lat, meta.lng, radiusKm],
  );
  return { pincodes: rows.map((r) => r.pincode) };
}

export function randomOtp() {
  return String(crypto.randomInt(100000, 1000000));
}

export function randomId(bytes = 16) {
  return crypto.randomBytes(bytes).toString('hex');
}
