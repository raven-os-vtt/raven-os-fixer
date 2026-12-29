/**
 * core/haggle.js (pure). The Fixer's Haggle (Core v1.25 p.159–161): COOL + Trading + Operator Rank + 1d10 against the
 * other side's COOL + Trading (+ Operator Rank for a Fixer) + 1d10. It has to be beaten: a tie is no deal.
 * A win gives ONE deal of the Fixer's rank or lower; one Fixer deal per transaction. Selling to a client and buying from
 * a supplier are two transactions (FAQ v1.3 p.7), so an order can carry one of each: side 'sale' and side 'buy'.
 * Not handled: 5–6 and 10 (pay for a Job) and 7–8 (half now, half in a month): they are not about the price of an order.
 * House rules: each attempt costs HAGGLE work hours (Lawless), a lost attempt leaves the original terms, no second try.
 */
export const SIDES = Object.freeze(['sale', 'buy']);
/**
 * How hard someone bargains when they have no sheet: COOL + Trading as one number, Operator Rank not included.
 * Lawless's approved levels (2026-12-23). A client who is a Fixer adds their rank once, on top.
 */
export const BARGAINERS = Object.freeze({
  inexperienced: { label: 'Inexperienced', base: 6 }, casual: { label: 'Casual', base: 8 }, regular: { label: 'Regular', base: 10 }, experienced: { label: 'Experienced', base: 12 },
  shrewd: { label: 'Shrewd', base: 13 }, professional: { label: 'Professional', base: 14 }, expert: { label: 'Expert', base: 16 }, legendary: { label: 'Legendary', base: 18 },
});
export const bargainer = (key, fallback = 'regular') => { const k = BARGAINERS[key] ? key : fallback; return { key: k, ...BARGAINERS[k] }; };
export const validOpponent = (o) => !!o && Number.isSafeInteger(o.base) && o.base >= 0 && o.base <= 60 && !!String(o.label ?? '').trim();

const percent = (rank) => (rank >= 9 ? 20 : rank >= 1 ? 10 : 0);
const share = (total, rank) => Math.round((total * percent(rank)) / 100);

/**
 * Selling: 10% (20% from Rank 9) on top of what the GM offered, whatever that was (Lawless, 2026-12-25). At a market price offer
 * this is the book's own number; above it, it is a house rule.
 */
export const saleAfter = (offer, rank) => offer + share(offer, rank);
/** Attempts from before 0.12.0: on top of the MARKET price, never below the offer. Kept, so an old job is still worth what it said. */
export const saleAfterOld = (offer, market, rank) => Math.max(offer, market + share(market, rank));
/** Buying: 10% off the list price (20% from Rank 9). */
export const buyAfter = (unitPrice, qty, rank) => unitPrice * qty - share(unitPrice * qty, rank);
export const buyDeal = (rank) => `${percent(rank)}% off`;
/**
 * The other deal, from Rank 3 when buying 5 or more of the same thing: pay the list price and get one more of it free.
 * The Fixer chooses; the client still gets everything they asked for, and the extra one is the Fixer's (Lawless, 2026-12-23).
 */
export const extraAllowed = (qty, rank) => rank >= 3 && qty >= 5;
/**
 * Does the deal he won still count? Only when the goods come from the one he haggled with. He may walk away and buy
 * elsewhere at the list price: the deal stays behind, and there is no second attempt (Lawless, 2026-12-23).
 */
export const dealHolds = (order) => !!order.haggle?.buy?.won && order.source?.kind !== 'own' && (order.haggle.buy.merchantId ?? null) === (order.source?.merchantId ?? null);
/** The deal an order really carries: 'extra' only when it was chosen, won and allowed. Never both. */
export const dealOf = (order) => (order.deal === 'extra' && dealHolds(order) && extraAllowed(order.line.qty, order.haggle.buy.rank) ? 'extra' : 'off');
/** A recorded attempt, read back: who won is worked out from the two totals, never taken from the record. */
export function readAttempt(e) {
  const ok = SIDES.includes(e?.side) && [e.mine, e.theirs, e.rank].every(Number.isSafeInteger) && e.rank >= 1 && e.rank <= 10;
  return ok ? { side: e.side, mine: e.mine, theirs: e.theirs, rank: e.rank, opponent: String(e.opponent ?? ''), merchantId: e.side === 'buy' && e.merchantId ? String(e.merchantId) : null, onOffer: e.onOffer === true, won: e.mine > e.theirs } : null;
}
/** The die of an evaluated 1d10red as people read it: "7", "10 + 4" for a critical, "1 − 6" for a fumble; and what it adds up to. */
export function dieOf(roll) {
  const r = roll?.dice?.[0]?.results ?? [], n = (x) => x.count ?? x.result, face = r.filter((x) => x.active !== false && !x.cprBonus), more = r.filter((x) => x.cprBonus);
  if (!face.length) return null;
  const sum = (l) => l.reduce((t, x) => t + n(x), 0), extra = sum(more);
  return { text: `${sum(face)}${more.length ? ` ${extra < 0 ? '−' : '+'} ${Math.abs(extra)}` : ''}`, total: sum(face) + extra };
}
/** The key under which an attempt's work hours are charged: its own charge, apart from the order's. */
export const haggleKey = (orderId, side) => `${orderId}-h${side}`;
