/**
 * core/reach.js (pure). Who can buy what, from the unit's market price only (never the order total or a discount).
 * Published baseline: Core v1.25 p.159–161, 385; FAQ v1.3 p.6–7. Anyone: through Premium (100eb).
 * Operator 3–6: Expensive (500). 7–8: Very Expensive (1,000). 9: Luxury (5,000). 10: Super Luxury.
 */
export const DEFAULT_REACH = Object.freeze({
  retailCap: 100,
  operator: Object.freeze([
    { minRank: 3, cap: 500 }, { minRank: 7, cap: 1000 }, { minRank: 9, cap: 5000 }, { minRank: 10, cap: Infinity },
  ]),
});

/** Highest unit price a Fixer of this Operator rank can source without a market. */
export function operatorCap(rank, reach = DEFAULT_REACH) {
  let cap = reach.retailCap;
  for (const step of reach.operator) if (rank >= step.minRank) cap = Math.max(cap, step.cap);
  return cap;
}
export const retailOk = (unitPrice, reach = DEFAULT_REACH) => unitPrice <= reach.retailCap;
