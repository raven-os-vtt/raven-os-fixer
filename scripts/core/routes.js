/**
 * core/routes.js (pure). Supply routes as a registry of providers.
 * A provider turns (product, ctx) into offers: { routeId, kind, label, fixerActorId?, unitPrice, stock? }.
 * Baseline providers need nothing configured. Later providers (player stock, shops, markets, NPC Fixers,
 * generated economies) only ADD offers; an empty provider never removes baseline access.
 */
import { reviewFlags } from './prices.js';
import { operatorCap, retailOk, DEFAULT_REACH } from './reach.js';
import { resolveOverride, filterOffers } from './overrides.js';

export class RouteRegistry {
  #providers = new Map();
  register(provider) {
    if (!provider?.id || typeof provider.offers !== 'function') throw new Error('A route provider needs an id and offers().');
    this.#providers.set(provider.id, provider);
    return this;
  }
  unregister(id) { this.#providers.delete(id); }
  get ids() { return [...this.#providers.keys()]; }
  offers(product, ctx) {
    const out = [];
    for (const p of this.#providers.values()) {
      try { out.push(...(p.offers(product, ctx) ?? [])); } catch (e) { ctx?.onError?.(p.id, e); } // a broken provider loses only its own offers
    }
    return out;
  }
}

/** Ordinary retail: anyone, through Premium. An abstract transaction, not a merchant. */
export const retailProvider = {
  id: 'retail',
  offers: (product, ctx) => (retailOk(product.price, ctx.reach ?? DEFAULT_REACH)
    ? [{ routeId: 'retail', kind: 'retail', label: 'Retail', unitPrice: product.price }] : []),
};

/**
 * A crew Fixer's own sourcing, by Operator rank. ctx.fixers: [{ actorId, name, rank }]. Anyone may ask for more than that (Lawless, 2026-12-28):
 * `beyond` says it then takes something he has already, or a contact who trusts him with one on the shelf (settlement.js).
 */
export const fixerReachProvider = {
  id: 'fixer-reach',
  offers: (product, ctx) => (ctx.fixers ?? [])
    .map((f) => ({ routeId: `fixer:${f.actorId}`, kind: 'fixer', label: f.name, fixerActorId: f.actorId, unitPrice: product.price, ...(product.price > operatorCap(f.rank, ctx.reach ?? DEFAULT_REACH) ? { beyond: operatorCap(f.rank, ctx.reach ?? DEFAULT_REACH) } : {}) })),
};

export const baselineRegistry = () => new RouteRegistry().register(retailProvider).register(fixerReachProvider);

/** Everything the shop needs to know about one product for one customer. */
export function availability(product, ctx, registry) {
  if (product.unsupported) return { hidden: false, offers: [], reason: product.unsupported, review: [] };
  const review = reviewFlags(product, ctx.options);
  if (review.length) return { hidden: false, offers: [], reason: `Needs review: ${review.join(', ')}`, review };
  const filtered = filterOffers(registry.offers(product, ctx), resolveOverride(product, ctx.overrides));
  if (!filtered.hidden && !filtered.offers.length && !filtered.reason) filtered.reason = 'Needs another route';
  return { ...filtered, review };
}
