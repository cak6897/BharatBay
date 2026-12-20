export const MAX_SEARCH_RADIUS_KM = 10;

export function parseSearchRadius(value) {
  const radius = Number(value ?? 0);
  if (!Number.isFinite(radius) || radius < 0 || radius > MAX_SEARCH_RADIUS_KM) return null;
  return radius;
}

export function offerBounds(listPricePaise) {
  const price = BigInt(listPricePaise);
  return { min: price, max: price * 160n / 100n };
}

export function isValidOfferAmount(value, bounds) {
  if (!/^\d+$/.test(String(value ?? ''))) return false;
  const amount = BigInt(value);
  return amount >= bounds.min && amount <= bounds.max;
}
