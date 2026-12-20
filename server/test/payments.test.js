import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluatePayment } from '../src/rules.js';

const purchase = { id: 1, amount_paise: 29900, provider_ref: 'order_ABC123', status: 'PENDING' };

function payment(overrides = {}) {
  return {
    order_id: 'order_ABC123',
    currency: 'INR',
    amount: 29900,
    status: 'captured',
    ...overrides,
  };
}

test('matching captured payment is granted', () => {
  assert.deepEqual(evaluatePayment(payment(), purchase), { ok: true });
});

test('order mismatch is rejected', () => {
  const v = evaluatePayment(payment({ order_id: 'order_OTHER' }), purchase);
  assert.equal(v.ok, false);
  assert.equal(v.error, 'order_mismatch');
});

test('amount mismatch is rejected', () => {
  const v = evaluatePayment(payment({ amount: 100 }), purchase);
  assert.equal(v.ok, false);
  assert.equal(v.error, 'amount_mismatch');
});

test('non-INR currency is rejected', () => {
  const v = evaluatePayment(payment({ currency: 'USD' }), purchase);
  assert.equal(v.ok, false);
  assert.equal(v.error, 'currency_mismatch');
});

test('authorized (not captured) payment is rejected', () => {
  const v = evaluatePayment(payment({ status: 'authorized' }), purchase);
  assert.equal(v.ok, false);
  assert.equal(v.error, 'payment_not_captured');
  assert.equal(v.status, 'authorized');
});

test('failed payment is rejected', () => {
  const v = evaluatePayment(payment({ status: 'failed' }), purchase);
  assert.equal(v.ok, false);
  assert.equal(v.error, 'payment_not_captured');
});

test('missing payment or purchase is rejected', () => {
  assert.equal(evaluatePayment(null, purchase).ok, false);
  assert.equal(evaluatePayment(payment(), null).ok, false);
});

test('string-vs-number amount still matches exactly', () => {
  assert.deepEqual(evaluatePayment(payment({ amount: '29900' }), purchase), { ok: true });
  assert.equal(evaluatePayment(payment({ amount: '29900.5' }), purchase).ok, false);
});
