import pg from 'pg';
import fs from 'node:fs';
import { config } from './config.js';

pg.types.setTypeParser(pg.types.builtins.INT8, (value) => {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) throw new RangeError('Database integer exceeds JSON-safe range');
  return parsed;
});

export const pool = new pg.Pool({ ...config.db, max: 10 });

export async function query(sql, params = []) {
  return pool.query(sql, params);
}

export async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { /* ignore */ }
    throw err;
  } finally {
    client.release();
  }
}

export async function migrate() {
  const sql = fs.readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');
  await pool.query(sql);
  await pool.query(`CREATE TABLE IF NOT EXISTS applied_migrations (
    name TEXT PRIMARY KEY,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`);
  const { rows } = await query(
    "SELECT 1 FROM applied_migrations WHERE name = 'disable_legacy_mock_entitlements_v1'",
  );
  if (!rows[0]) {
    await withTransaction(async (client) => {
      await client.query("UPDATE users SET kyc_status = 'UNVERIFIED' WHERE kyc_status = 'VERIFIED'");
      await client.query(
        "UPDATE kyc_verifications SET status = 'UNAVAILABLE', verified_at = NULL WHERE status = 'VERIFIED'",
      );
      await client.query(
        "UPDATE purchases SET status = 'FAILED' WHERE provider = 'dev' AND status <> 'FAILED'",
      );
      await client.query(
        "INSERT INTO applied_migrations (name) VALUES ('disable_legacy_mock_entitlements_v1')",
      );
    });
  }
  await seedPincodes();
}

async function seedPincodes() {
  const rows = [
    ['560001', 'Bengaluru', 'Karnataka', 12.9762, 77.5993],
    ['560034', 'Bengaluru', 'Karnataka', 12.9352, 77.6245],
    ['560066', 'Bengaluru', 'Karnataka', 12.9279, 77.6271],
    ['560100', 'Bengaluru', 'Karnataka', 12.9698, 77.7500],
    ['570001', 'Mysuru', 'Karnataka', 12.2958, 76.6394],
    ['575001', 'Mangaluru', 'Karnataka', 12.9141, 74.8560],
    ['580020', 'Hubballi', 'Karnataka', 15.3647, 75.1240],
    ['590001', 'Belagavi', 'Karnataka', 15.8497, 74.4977],
    ['577001', 'Davanagere', 'Karnataka', 14.4644, 75.9218],
    ['403001', 'Panaji', 'Goa', 15.4909, 73.8278],
    ['403601', 'Margao', 'Goa', 15.2717, 73.9570],
    ['403802', 'Vasco da Gama', 'Goa', 15.3988, 73.8143],
    ['403401', 'Ponda', 'Goa', 15.4029, 74.0155],
    ['403507', 'Mapusa', 'Goa', 15.5912, 73.8084],
  ];
  for (const [pincode, city, state, lat, lng] of rows) {
    await pool.query(
      `INSERT INTO pincodes (pincode, city, state, lat, lng, source) VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (pincode) DO NOTHING`,
      [pincode, city, state, lat, lng, 'Approximate starter centroids; incomplete and not authoritative'],
    );
  }
}
