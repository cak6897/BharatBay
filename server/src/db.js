import pg from 'pg';
import fs from 'node:fs';
import { config } from './config.js';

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
      `INSERT INTO pincodes (pincode, city, state, lat, lng) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (pincode) DO NOTHING`,
      [pincode, city, state, lat, lng],
    );
  }
}
