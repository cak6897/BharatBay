import test from 'node:test';
import assert from 'node:assert/strict';
import { maskSellerContact } from '../src/masking.js';
import { isValidOfferAmount, offerBounds, parseSearchRadius } from '../src/rules.js';

test('PIN search radius cannot exceed 10 km', () => {
  assert.equal(parseSearchRadius('0'), 0);
  assert.equal(parseSearchRadius('10'), 10);
  assert.equal(parseSearchRadius('10.1'), null);
  assert.equal(parseSearchRadius('-1'), null);
  assert.equal(parseSearchRadius('NaN'), null);
});

test('offer bounds use integer paise and range 60-100 percent of list price', () => {
  const bounds = offerBounds('29900');
  assert.equal(String(bounds.min), '17940');
  assert.equal(String(bounds.max), '29900');
  assert.equal(isValidOfferAmount('17940', bounds), true);
  assert.equal(isValidOfferAmount('29900', bounds), true);
  assert.equal(isValidOfferAmount('29901', bounds), false);
  assert.equal(isValidOfferAmount('17939', bounds), false);
  assert.equal(isValidOfferAmount('47840', bounds), false);
  assert.equal(isValidOfferAmount('299.00', bounds), false);
});

test('masked seller contact never contains full phone or email', () => {
  const fullPhone = '9876543210';
  const fullEmail = 'private.seller@example.com';
  const masked = maskSellerContact({ name: 'Seller', phone: fullPhone, email: fullEmail });
  assert.equal(JSON.stringify(masked).includes(fullPhone), false);
  assert.equal(JSON.stringify(masked).includes(fullEmail), false);
});
