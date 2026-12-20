export const MAX_SEARCH_RADIUS_KM = 10;

export function parseSearchRadius(value) {
  const radius = Number(value ?? 0);
  if (!Number.isFinite(radius) || radius < 0 || radius > MAX_SEARCH_RADIUS_KM) return null;
  return radius;
}

export function offerBounds(listPricePaise) {
  const price = BigInt(listPricePaise);
  // Offers must be 60%-100% of the listing price.
  return { min: price * 60n / 100n, max: price };
}

export function isValidOfferAmount(value, bounds) {
  if (!/^\d+$/.test(String(value ?? ''))) return false;
  const amount = BigInt(value);
  return amount >= bounds.min && amount <= bounds.max;
}

/**
 * Pure decision for granting a pack purchase from a Razorpay payment entity.
 * Returns { ok: true } or { ok: false, error, ...detail }.
 * Grants require: order matches the purchase, INR, exact amount, captured.
 */
export function evaluatePayment(payment, purchase) {
  if (!payment || !purchase) return { ok: false, error: 'missing_data' };
  if (payment.order_id !== purchase.provider_ref) return { ok: false, error: 'order_mismatch' };
  if (payment.currency !== 'INR') return { ok: false, error: 'currency_mismatch' };
  if (Number(payment.amount) !== Number(purchase.amount_paise)) {
    return { ok: false, error: 'amount_mismatch' };
  }
  if (payment.status !== 'captured') {
    return { ok: false, error: 'payment_not_captured', status: payment.status };
  }
  return { ok: true };
}
