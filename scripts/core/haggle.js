/**
 * core/haggle.js (pure). The Fixer's Haggle (Core v1.25 p.159–161): COOL + Trading + Operator Rank + 1d10 against the
 * other side's COOL + Trading (+ Operator Rank for a Fixer) + 1d10. It has to be beaten: a tie is no deal.
 * A win gives ONE deal of the Fixer's rank or lower; one Fixer deal per transaction. Selling to a client and buying from
 * a supplier are two transactions (FAQ v1.3 p.7), so an order can carry one of each: side 'sale' and side 'buy'.
 * Not handled: 5–6 and 10 (pay for a Job) and 7–8 (half now, half in a month): they are not about the price of an order.
 * House rules: each attempt costs HAGGLE work hours (Kieran), a lost attempt leaves the original terms, no second try.
 */
export const SIDES = Object.freeze(['sale', 'buy']);
/**
 * How hard someone bargains when they have no sheet: COOL + Trading (+ rank) as one number. House numbers, from Orrin's
 * drafts (buyers 8–14, a supplier at 14, skill bands 10–13 normal, 14–17 professional, 18+ exceptional).
 */
export const BARGAINERS = Object.freeze({
  novice: { label: 'Novice', base: 8 }, ordinary: { label: 'Ordinary', base: 11 }, professional: { label: 'Professional', base: 14 }, exceptional: { label: 'Exceptional', base: 18 },
});
export const bargainer = (key, fallback = 'ordinary') => { const k = BARGAINERS[key] ? key : fallback; return { key: k, ...BARGAINERS[k] }; };
export const validOpponent = (o) => !!o && Number.isSafeInteger(o.base) && o.base >= 0 && o.base <= 60 && !!String(o.label ?? '').trim();

const percent = (rank) => (rank >= 9 ? 20 : rank >= 1 ? 10 : 0);
const share = (total, rank) => Math.round((total * percent(rank)) / 100);

/** Selling: 10% (20% from Rank 9) above the MARKET price, never below what is already offered. */
export const saleAfter = (offer, market, rank) => Math.max(offer, market + share(market, rank));
/** Buying: 10% (20%) off, or from Rank 3 one free when buying 5 or more (so 6 for the price of 5), whichever saves more. */
export function buyAfter(unitPrice, qty, rank) {
  const list = unitPrice * qty, off = share(list, rank), free = rank >= 3 && qty >= 6 ? unitPrice : 0;
  return free > off ? { cost: list - free, deal: 'one free' } : { cost: list - off, deal: `${percent(rank)}% off` };
}
/** A recorded attempt, read back: who won is worked out from the two totals, never taken from the record. */
export function readAttempt(e) {
  const ok = SIDES.includes(e?.side) && [e.mine, e.theirs, e.rank].every(Number.isSafeInteger) && e.rank >= 1 && e.rank <= 10;
  return ok ? { side: e.side, mine: e.mine, theirs: e.theirs, rank: e.rank, opponent: String(e.opponent ?? ''), won: e.mine > e.theirs } : null;
}
/** The key under which an attempt's work hours are charged: its own charge, apart from the order's. */
export const haggleKey = (orderId, side) => `${orderId}-h${side}`;
