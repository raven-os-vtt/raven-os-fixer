/**
 * RAVEN//OS — Fixer · core/prices.js (pure: no Foundry globals)
 * Price categories, purchase units and "needs review" flags.
 * Tier values mirror Cyberpunk RED-Core 0.93.2 `CPR.itemPriceCategoryMap`; the Foundry adapter passes the
 * installed system's own map when it can read it.
 */
export const DEFAULT_TIERS = Object.freeze({
  free: 0, dirtCheap: 5, cheap: 10, everyday: 20, costly: 50, premium: 100,
  expensive: 500, veryExpensive: 1000, luxury: 5000, superLuxury: 10000,
});
export const TIER_LABELS = Object.freeze({
  free: 'Free', dirtCheap: 'Dirt Cheap', cheap: 'Cheap', everyday: 'Everyday', costly: 'Costly', premium: 'Premium',
  expensive: 'Expensive', veryExpensive: 'Very Expensive', luxury: 'Luxury', superLuxury: 'Super Luxury',
});

/** Smallest category whose price covers this unit price (a 600eb item is Very Expensive, not Expensive). */
export function categoryOf(price, tiers = DEFAULT_TIERS) {
  const sorted = Object.entries(tiers).sort((a, b) => a[1] - b[1]);
  for (const [key, max] of sorted) if (price <= max) return key;
  return sorted.at(-1)[0];
}

/**
 * How an item is sold. Core p.344–345: ammunition is bought in tens, grenades and rockets singly.
 * RED stores `price.market` as the price of that purchase unit.
 */
export function purchaseUnit(product) {
  const tens = product.type === 'ammo' && !['grenade', 'rocket'].includes(product.variety);
  return tens ? { size: 10, label: 'box of 10' } : { size: 1, label: 'each' };
}

export const isWholeEb = (n) => Number.isSafeInteger(n) && n >= 0;

/** Total in whole eb for `qty` purchase units. Throws on bad input rather than guessing. */
export function lineTotal(unitPrice, qty) {
  if (!isWholeEb(unitPrice)) throw new Error('Unit price must be a whole number of eb.');
  if (!Number.isSafeInteger(qty) || qty < 1) throw new Error('Quantity must be a whole number, 1 or more.');
  const total = unitPrice * qty;
  if (!Number.isSafeInteger(total)) throw new Error('Total is too large.');
  return total;
}

/**
 * Reasons a product can't be sold until a GM looks at it. Never treats a missing price as free.
 * `requireSources`: GM option; off by default so third-party gear without a book reference still sells.
 */
export function reviewFlags(product, { requireSources = false } = {}) {
  const flags = [];
  if (!isWholeEb(product.price)) flags.push('No usable price');
  else if (product.price === 0) flags.push('Priced at 0eb');
  if (requireSources && !product.hasSource && !product.isSystemPack) flags.push('No source reference');
  return flags;
}
