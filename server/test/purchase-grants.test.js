import test from 'node:test';
import assert from 'node:assert/strict';
import { markPurchasePaid } from '../src/purchase-grants.js';

test('verified payment can grant a purchase after expiry', async () => {
  const queries = [];
  let persistedStatus = 'EXPIRED';
  const client = {
    async query(sql, params) {
      queries.push({ sql, params });
      if (sql.startsWith('UPDATE purchases') && ['PENDING', 'EXPIRED'].includes(persistedStatus)) {
        persistedStatus = 'PAID';
        return { rows: [{ status: persistedStatus }] };
      }
      return { rows: [] };
    },
  };

  const status = await markPurchasePaid(
    client,
    12,
    'purchase_paid_verified',
    { purchase_id: 12, payment_id: 'pay_12345678' },
  );

  assert.equal(status, 'PAID');
  assert.match(queries[0].sql, /status IN \('PENDING','EXPIRED'\)/);
  assert.equal(queries[1].params[1], 'purchase_paid_verified');
});

test('concurrent grant returns the already-persisted state without duplicate audit', async () => {
  const queries = [];
  const client = {
    async query(sql, params) {
      queries.push({ sql, params });
      if (sql.startsWith('UPDATE purchases')) return { rows: [] };
      return { rows: [{ status: 'PAID' }] };
    },
  };

  const status = await markPurchasePaid(
    client,
    12,
    'purchase_paid_verified',
    { purchase_id: 12, payment_id: 'pay_12345678' },
  );

  assert.equal(status, 'PAID');
  assert.equal(queries.length, 2);
  assert.match(queries[1].sql, /SELECT status FROM purchases/);
});

test('a concurrent failure is returned instead of a false paid status', async () => {
  const client = {
    async query(sql) {
      if (sql.startsWith('UPDATE purchases')) return { rows: [] };
      return { rows: [{ status: 'FAILED' }] };
    },
  };

  const status = await markPurchasePaid(client, 12, 'purchase_paid_verified', {});

  assert.equal(status, 'FAILED');
});
