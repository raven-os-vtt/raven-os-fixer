/**
 * core/source.js (pure). Where a Fixer gets the goods for one order: an ordinary search ('open'), a contact's shelf
 * ('shelf'), or a contact who asks around ('ask'). The week is the campaign week he chose it in: that week's shelf counts.
 * 'own' (0.22.0): something that is there already, on him or in a place he can use; the record says which items (core/own.js).
 */
export const OPEN_SOURCE = Object.freeze({ kind: 'open', merchantId: null, week: null });
/** The choice as he sent it. Anything unreadable, and every order from before merchants, is an ordinary search. */
export const readSource = (s) => (s?.kind === 'own' ? readOwn(s) ?? { ...OPEN_SOURCE, kind: 'own', from: null, items: [] } : ['shelf', 'ask'].includes(s?.kind) && typeof s.merchantId === 'string' && s.merchantId && Number.isSafeInteger(s.week) ? { kind: s.kind, merchantId: s.merchantId, week: s.week } : { ...OPEN_SOURCE });
/** Which items he picked. Anything unreadable names nothing, so it is refused and comes back to him; it never turns into a search. */
function readOwn(s) {
  const ok = (i) => typeof i?.id === 'string' && typeof i.sig === 'string' && typeof i.name === 'string' && (i.n === null || (Number.isSafeInteger(i.n) && i.n >= 1));
  if (typeof s.from !== 'string' || !Array.isArray(s.items) || !s.items.length || s.items.length > 99 || !s.items.every(ok)) return null;
  return { kind: 'own', merchantId: null, week: null, from: s.from, items: s.items.map(({ id, n, sig, name, parts }) => ({ id, n, sig, name, parts: Array.isArray(parts) ? parts.filter((p) => typeof p === 'string').slice(0, 20) : [] })) };
}
