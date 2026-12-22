/**
 * core/overrides.js (pure). GM exceptions as binding filters over every route.
 * Rule: { scope: 'item' | 'pack', key: <item uuid | pack id>, status, routes?: [route id or kind] }
 * status: 'allowed' | 'disabled' (hidden) | 'restricted' (needs approval) | 'specialist' | 'marketOnly'
 * A specific item rule beats a pack default. No rule is ever inferred from a name, pack or price.
 */
export const STATUSES = Object.freeze(['allowed', 'disabled', 'restricted', 'specialist', 'marketOnly']);

export function resolveOverride(product, rules = []) {
  const valid = rules.filter((r) => r && STATUSES.includes(r.status));
  const item = valid.findLast((r) => r.scope === 'item' && r.key === product.uuid);
  const pack = valid.findLast((r) => r.scope === 'pack' && r.key === product.pack);
  const rule = item ?? pack ?? null;
  return { status: rule?.status ?? 'allowed', routes: rule?.routes ?? [], source: item ? 'item' : pack ? 'pack' : null };
}

/** Apply an override to a list of offers. Returns { hidden, offers, reason }. */
export function filterOffers(offers, override) {
  switch (override.status) {
    case 'disabled': return { hidden: true, offers: [], reason: 'Not sold here' };
    case 'restricted': return { hidden: false, offers: offers.map((o) => ({ ...o, needsApproval: true })), reason: offers.length ? null : 'Needs another route', needsApproval: true };
    case 'specialist':
    case 'marketOnly': {
      const ok = offers.filter((o) => override.routes.includes(o.routeId) || override.routes.includes(o.kind));
      return { hidden: false, offers: ok, reason: ok.length ? null : (override.status === 'marketOnly' ? 'Market only' : 'Specialist supplier only') };
    }
    default: return { hidden: false, offers, reason: null };
  }
}
