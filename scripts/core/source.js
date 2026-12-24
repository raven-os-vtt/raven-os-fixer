/**
 * core/source.js (pure). Where a Fixer gets the goods for one order: an ordinary search ('open'), a contact's shelf
 * ('shelf'), or a contact who asks around ('ask'). The week is the campaign week he chose it in: that week's shelf counts.
 */
export const OPEN_SOURCE = Object.freeze({ kind: 'open', merchantId: null, week: null });
/** The choice as he sent it. Anything unreadable, and every order from before merchants, is an ordinary search. */
export const readSource = (s) => (['shelf', 'ask'].includes(s?.kind) && typeof s.merchantId === 'string' && s.merchantId && Number.isSafeInteger(s.week) ? { kind: s.kind, merchantId: s.merchantId, week: s.week } : { ...OPEN_SOURCE });
