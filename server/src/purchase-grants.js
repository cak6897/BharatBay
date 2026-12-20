export async function markPurchasePaid(client, purchaseId, auditAction, auditDetail) {
  const { rows } = await client.query(
    `UPDATE purchases SET status = 'PAID', paid_at = now()
     WHERE id = $1 AND status IN ('PENDING','EXPIRED') RETURNING status`,
    [purchaseId],
  );
  if (rows[0]) {
    await client.query(
      'INSERT INTO audit_log (actor_type, action, detail) VALUES ($1,$2,$3)',
      ['system', auditAction, JSON.stringify(auditDetail)],
    );
    return rows[0].status;
  }

  const { rows: current } = await client.query(
    'SELECT status FROM purchases WHERE id = $1',
    [purchaseId],
  );
  return current[0]?.status ?? null;
}
