/**
 * core/haggle.js (pure). The Fixer's Haggle (Core v1.25 p.159–161): COOL + Trading + Operator Rank + 1d10 against the
 * other side's COOL + Trading (+ Operator Rank for a Fixer) + 1d10. It has to be beaten: a tie is no deal.
 * A win gives ONE deal of the Fixer's rank or lower; one Fixer deal per transaction. Selling to a client and buying from
 * a supplier are two transactions (FAQ v1.3 p.7), so an order can carry one of each: side 'sale' and side 'buy'.
 * Not handled: 5–6 and 10 (pay for a Job) and 7–8 (half now, half in a month): they are not about the price of an order.
 * House rules: each attempt costs HAGGLE work hours (Lawless), a lost attempt leaves the original terms, no second try.
 */
import { purchaseId, linePrice } from './requisition.js';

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
 * What a Haggle with a supplier is about (0.24.0): the purchase, and the goods that were on the list when he rolled. Written with the roll and
 * never widened: what is added later is bought at the list price, and a deal does not move to another purchase. Less of it is less off.
 */
export const coversOf = (order) => order && { purchase: purchaseId(order.id), covers: [{ part: order.id, uuid: order.line.uuid, qty: order.line.qty, price: order.line.unitPrice }] };
/**
 * That part of a record, read back against the order as it was at the roll: never more than there was. An attempt from before 0.24.0 says nothing about
 * it; the replay knows what was on the list then (`old`). A deal that was claimed by such a version keeps the terms it was claimed on (`oldTerms`).
 */
export function readCovers(e, order) {
  if (e?.side !== 'buy') return {}; if (!Array.isArray(e.covers)) return { ...coversOf(order), old: true };
  const said = (now) => e.covers.find((c) => c?.part === now.part && c.uuid === now.uuid && Number.isSafeInteger(c.qty) && c.qty >= 1), was = coversOf(order);
  return { purchase: String(e.purchase ?? ''), covers: was.covers.flatMap((now) => { const c = said(now); return c ? [{ ...now, qty: Math.min(c.qty, now.qty) }] : []; }) };
}
/**
 * The attempts of an order that has been claimed. The claim keeps the terms it was made on. Does an attempt of before 0.24.0 stand in them without the goods
 * it was about, then whoever claimed it (up to 0.24.0) counted it for the whole order, and that is what was agreed and paid. 0.24.1 and later write them down.
 */
export function oldTerms(haggle, { plan, terms } = {}) { const b = haggle?.buy; if (!b?.old || !plan || (terms?.haggle?.buy ? terms.haggle.buy.covers : plan.job)) return haggle; const { covers, purchase, old, ...rest } = b; return { ...haggle, buy: rest }; }
/* ---- a purchase of several things (0.25.0): the same rules, thing by thing ---- */
const coverFor = (h, line) => h?.covers?.find((c) => c.part === line.id && c.uuid === line.uuid) ?? null;
/** What of this purchase the deal is about: [{ line, qty, price }]. The price is the one at the roll; a thing that got cheaper since counts at what it costs. */
export const coveredLines = (order) => (order.haggle?.buy?.purchase !== order.id ? [] : order.lines.map((line) => { const c = coverFor(order.haggle.buy, line); return { line, qty: Math.min(line.qty, c?.qty ?? 0), price: Math.min(line.unitPrice, c?.price ?? line.unitPrice) }; }).filter((x) => x.qty > 0));
/** Which things of this purchase could he have one more of? */
export const extraParts = (order) => (dealHolds(order) ? order.lines ? coveredLines(order).filter((x) => extraAllowed(x.qty, order.haggle.buy.rank)).map((x) => x.line.id) : extraAllowed(coveredQty(order), order.haggle.buy.rank) ? [order.id] : [] : []);
/** The line the free one is of. */
export const extraLine = (order) => (order.lines ? order.lines.find((l) => l.id === order.extraPart) ?? null : order.line);
/** What a Haggle over these lines is about, written with the roll. `purchase` is the purchase it is for (core/requisition.js, buyId). */
export const coversList = (purchase, lines) => ({ purchase, covers: lines.map((l) => ({ part: l.id, uuid: l.uuid, qty: l.qty, price: l.unitPrice })) });

/** How many of the units he buys now his Haggle was about. */
export function coveredQty(order) {
  if (order.lines) return coveredLines(order).reduce((n, x) => n + x.qty, 0);
  const h = order.haggle?.buy; if (!h?.covers) return order.line.qty;
  return h.purchase !== purchaseId(order.id) ? 0 : Math.min(order.line.qty, h.covers.find((c) => c.part === order.id && c.uuid === order.line.uuid)?.qty ?? 0);
}
/**
 * Does the deal he won still count? Only when the goods come from the one he haggled with. He may walk away and buy
 * elsewhere at the list price: the deal stays behind, and there is no second attempt (Lawless, 2026-12-23).
 */
export const dealHolds = (order) => !!order.haggle?.buy?.won && order.source?.kind !== 'own' && (order.haggle.buy.merchantId ?? null) === (order.source?.merchantId ?? null) && (!order.haggle.buy.covers || coveredQty(order) > 0);
/** May he take one more instead? Counted over the units the deal is about. */
export const extraOpen = (order) => (order.lines ? extraParts(order).includes(order.extraPart) : dealHolds(order) && extraAllowed(coveredQty(order), order.haggle.buy.rank));
/** The deal an order really carries: 'extra' only when it was chosen, won and allowed. Never both. */
export const dealOf = (order) => (order.deal === 'extra' && extraOpen(order) ? 'extra' : 'off');
/** What the supplier's price for all of it (`total`) comes to with the money off. Only the units the deal is about get cheaper. */
export const wonPrice = (order, total) => { if (order.lines) { const all = order.lines.reduce((n, l) => n + linePrice(l), 0), on = coveredLines(order).reduce((n, x) => n + x.qty * x.price, 0); return total - share(on === all || !all ? total : Math.round((total * on) / all), order.haggle.buy.rank); }
  const n = coveredQty(order), all = order.line?.qty, part = !order.haggle.buy.covers || n === all ? total : Math.round((total * n) / all); return total - share(part, order.haggle.buy.rank); };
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
/**
 * Every attempt of an order with its key (0.25.0): with the client, and one with each supplier. The first with a supplier keeps the key it always had, so the
 * half hour an older version charged for it is found again.
 */
export const attemptsOf = (o) => [...(o.haggle?.sale ? [{ key: haggleKey(o.id, 'sale'), try: o.haggle.sale }] : []), ...(o.tries && Object.keys(o.tries).length ? Object.entries(o.tries).map(([supplier, t], i) => ({ key: i ? `${haggleKey(o.id, 'buy')}-${t.as ?? supplier}` : haggleKey(o.id, 'buy'), try: t })) : o.haggle?.buy && !o.of ? [{ key: haggleKey(o.id, 'buy'), try: o.haggle.buy }] : [])];
/** Has he haggled with this supplier on this job? One try each (D49, D52): not again by another route, another window or a later purchase. */
export const triedWith = (o, supplier) => o.tries?.[supplier] ?? null;
