/**
 * core/requisition.js (pure). What one order is made of (0.24.0): the requisition, its parts, the purchase and the handover.
 *
 *   part       some units of one article that was asked for
 *   purchase   what the Fixer gets from one supplier in one go: its search hours, one payment to the dealer, one Haggle there
 *   handover   what the client gets at one meeting: one payment to the Fixer, one receipt
 *
 * Every order so far has one of each. The first of each carries the order's own id, so the marks on wallets, hours and items are
 * the ones they always were: an order that was begun by an older version goes on, and a browser that has not been reloaded yet
 * finds what a newer one did. A second purchase or handover would get an id of its own; nothing makes one yet.
 *
 * The claim keeps this record (`plan.job`). What was agreed is read from there, never worked out again by a later version. A claim
 * from before 0.24.0 has none: it is read from the order, and comes to the same ids.
 */
/** Whom he buys from, as one word: a merchant's id, 'open' for whoever an ordinary search turns up, 'own' for what he has already. */
export const supplierOf = (source) => (source?.kind === 'own' ? 'own' : source?.merchantId || 'open');
export const purchaseId = (orderId, n = 1) => (n === 1 ? orderId : `${orderId}-p${n}`);
export const handoverId = (orderId, n = 1) => (n === 1 ? orderId : `${orderId}-m${n}`);
/** Under what each thing is marked on a character, so that it happens once: the hours and the dealer's money by purchase, the client's money by handover. */
export const hoursKey = (purchase) => purchase.id;
export const dealerKey = (purchase) => `${purchase.id}-buy`;
export const clientKey = (handover) => handover.id;

export const partsOf = (order) => [{ id: order.id, uuid: order.line.uuid, name: order.line.name, qty: order.line.qty, size: order.line.unitSize ?? 1, price: order.line.unitPrice }];
/**
 * The record for a claim. `hours`: { purchase, handover }, who of the two the work is for; they are still charged together, before the
 * search. `fee` and `bonus` are amounts, fixed here: a percentage was worked out when the terms were agreed and is not looked at again (D51).
 * Units say which purchase they came out of. That is what "taking back what hangs together" will need.
 */
export function jobFor(order, { hours = { purchase: 0, handover: 0 }, fee = 0, bonus = 0 } = {}) {
  const parts = partsOf(order), p = purchaseId(order.id), h = handoverId(order.id);
  return { v: 1, id: order.id, parts,
    purchases: [{ id: p, supplier: supplierOf(order.source), units: parts.map(({ id, qty }) => ({ part: id, qty })), hours: hours.purchase }],
    handovers: [{ id: h, units: parts.map(({ id, qty }) => ({ part: id, qty, from: p })), hours: hours.handover, fee, bonus }] };
}
/** The record this order was claimed with, or what an older claim comes to. */
export const jobOf = (order, plan = order.claim?.plan) => { const j = plan?.job; return j?.v === 1 && j.purchases?.length && j.handovers?.length ? j : jobFor(order); };
/** The marks of an order with one purchase and one handover: { hours, dealer, client }. */
export const keysOf = (order, plan) => { const j = jobOf(order, plan); return { hours: hoursKey(j.purchases[0]), dealer: dealerKey(j.purchases[0]), client: clientKey(j.handovers[0]) }; };
/** What one handover came to, for the receipt. `waived`: agreed, and let go at the meeting. */
export const receiptOf = (job, { agreed, paid, fee = 0, bonus = 0 }) => { const h = job.handovers[0]; return { handover: h.id, units: h.units, agreed, paid, waived: Math.max(0, agreed - paid), goods: paid - fee - bonus, fee, bonus }; };
