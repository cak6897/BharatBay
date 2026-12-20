import { withTransaction } from './db.js';

export async function deleteExpiredListings() {
  return withTransaction(async (client) => {
    await client.query(
      `UPDATE purchases SET status = 'FAILED'
       WHERE kind = 'LISTING_RENEWAL' AND status = 'PENDING'
         AND created_at <= now() - INTERVAL '30 minutes'
         AND listing_id IN (SELECT id FROM listings WHERE expires_at <= now())`,
    );
    const { rows } = await client.query(
      `SELECT l.id FROM listings l
       WHERE l.expires_at <= now()
         AND NOT EXISTS (
           SELECT 1 FROM purchases p
           WHERE p.listing_id = l.id AND p.kind = 'LISTING_RENEWAL' AND p.status = 'PENDING'
         )
       ORDER BY l.expires_at
       LIMIT 100
       FOR UPDATE OF l SKIP LOCKED`,
    );
    if (!rows.length) return 0;
    const ids = rows.map((row) => row.id);
    await client.query(
      `INSERT INTO audit_log (actor_type, actor_id, action, detail)
       SELECT 'system', seller_id, 'listing_deleted_after_expiry',
              jsonb_build_object('listing_id', id)
       FROM listings WHERE id = ANY($1)`,
      [ids],
    );
    await client.query('DELETE FROM offers WHERE listing_id = ANY($1)', [ids]);
    await client.query('DELETE FROM unmask_events WHERE listing_id = ANY($1)', [ids]);
    await client.query('DELETE FROM listings WHERE id = ANY($1)', [ids]);
    return ids.length;
  });
}

export function startListingExpiryJob() {
  const run = () => deleteExpiredListings().catch((error) => {
    console.error('listing_expiry_job_failed', error);
  });
  void run();
  const timer = setInterval(run, 60_000);
  timer.unref();
  return () => clearInterval(timer);
}
