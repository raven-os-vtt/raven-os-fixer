/**
 * core/requisition.js (pure). What one order is made of (0.24.0): the requisition, its parts, the purchase and the handover.
 *
 *   part       some units of one article that was asked for
 *   purchase   what the Fixer gets from one supplier in one go: its search hours, one payment to the dealer, one Haggle there
 *   handover   what the client gets at one meeting: one payment to the Fixer, one receipt
 *
 * Every order so far has one of each. The first of each carries the order's own id, so the marks on wallets, hours and items are
 * the ones they always were: an order that was begun by an older version goes on, and a browser that has not been reloaded yet
 * finds what a newer one did.
 *
 * A requisition for several things (0.25.0) has a list of parts (`lines`), a purchase for every supplier it buys from (`buys`) and one handover.
 * Each purchase has an id of its own, made of the requisition, the supplier and how many times he bought there before (`buyId`): known at the moment
 * he haggles, so a deal can name the purchase it is for, and the same however many windows are open. core/job.js replays it.
 *
 * One thing from several places, and handing over in parts (0.26.0): a purchase holds units of a line, not the whole line, and a line may be in several purchases.
 * A client who agreed to it gets the goods in several deliveries (`drops`), each an order of its own with its own trip, payment and receipt (`<job>-m<n>`).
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
/** The marks of an order with one purchase and one handover: { hours, dealer, client }. A purchase of a list, and the list itself, carry their own ids: hours and dealer with the first, the trip and the client's money with the second. */
export const keysOf = (order, plan) => { if (order.of || order.jobId || isList(order)) return { hours: order.id, dealer: `${order.id}-buy`, client: order.id }; const j = jobOf(order, plan); return { hours: hoursKey(j.purchases[0]), dealer: dealerKey(j.purchases[0]), client: clientKey(j.handovers[0]) }; };
/** What one handover came to, for the receipt. `waived`: agreed, and let go at the meeting. */
export const receiptOf = (job, { agreed, paid, fee = 0, bonus = 0 }) => { const h = job.handovers[0]; return { handover: h.id, units: h.units, agreed, paid, waived: Math.max(0, agreed - paid), goods: paid - fee - bonus, fee, bonus }; };

/* ---------------- a requisition for several things (0.25.0) ---------------- */

/** A list has 2 to this many different things on it. */
export const LIST_MAX = 20;
/** Is this order for several things? Then its goods and purchases are in `lines` and `buys`, and its own `line` only says "8 items". */
export const isList = (o) => Array.isArray(o?.buys);
/** The lines of any order, each with where it comes from. An order for one thing has one, under the order's own id. */
export const linesOf = (o) => (o.cut ? nowLines(o) : o.lines ?? [{ ...o.line, id: o.id, source: o.source }]);
/** An order and, for a list, its purchases: everything that holds goods, hours or a dealer. */
export const withBuys = (orders) => orders.flatMap((o) => (isList(o) ? [o, ...o.buys] : [o]));
/** The same with the deliveries of a job in parts: everything that has records, or marks on a character, under an id of its own. */
export const withAll = (orders) => orders.flatMap((o) => (isList(o) ? [o, ...o.buys, ...(o.drops ?? [])] : [o]));
/** Is this order one delivery of a job in parts? */
export const isDrop = (o) => !!o?.jobId;
/** Whom one line is bought from, as one word that can be part of an id. An ordinary search in a trade finds one dealer of that trade. */
export const lineSupplier = (source, line) => (source?.kind === 'own' ? `own_${line.id}` : source?.merchantId || `open_${line.trade ?? 'other'}`);
/** May a line from this place be bought from the one called `s`? His own things can come from several places, so there may be a second and a third of those. */
export const isSupplierOf = (s, source, line) => (source?.kind === 'own' ? s === `own_${line.id}` || new RegExp(`^own_${line.id}_[2-9]$`).test(s) : s === lineSupplier(source, line));
export const isOpenSupplier = (s) => String(s).startsWith('open');
export const dropId = (orderId, n) => `${orderId}-m${n}`;
export const isDropId = (id) => /^[^-]+-m\d+$/.test(String(id));
export const buyId = (orderId, supplier, n = 1) => `${orderId}-${supplier}-${n}`;
/** The requisition a purchase belongs to. An order's own id has no dash in it. */
export const jobIdOf = (id) => String(id).split('-')[0];
export const linePrice = (l) => l.unitPrice * l.qty;
export const listTotal = (lines) => lines.reduce((n, l) => n + linePrice(l), 0);
/** "5 × Heavy Pistol" */
export const lineText = (l) => (l.qty > 1 ? `${l.qty} × ${l.name}` : l.name);
export const unitsIn = (lines) => lines.reduce((n, l) => n + l.qty, 0);
/** A list as one line, for everything that shows or sums an order: "8 items" at the market price of all of it. */
export const asOne = (lines) => (lines.length === 1 ? { ...lines[0] } : { uuid: 'list', name: `${unitsIn(lines)} items`, img: 'icons/svg/item-bag.svg', type: 'list', unitPrice: listTotal(lines), qty: 1, unitSize: 1 });
/** The lines of a request made safe to use, with an id each; null when it is no list. */
export function readLines(list, least = 2) {
  const whole = (n, low) => Number.isSafeInteger(n) && n >= low;
  if (!Array.isArray(list) || list.length < least || list.length > LIST_MAX || !list.every((l) => l?.uuid && String(l.name ?? '').trim() && whole(l.unitPrice, 0) && whole(l.qty, 1) && l.qty <= 99) || new Set(list.map((l) => l.uuid)).size !== list.length || !Number.isSafeInteger(listTotal(list))) return null;
  return list.map((l, i) => ({ id: `L${i + 1}`, uuid: l.uuid, name: l.name, img: l.img, type: l.type, trade: /^[a-z]{1,20}$/.test(l.trade ?? '') ? l.trade : null, unitPrice: l.unitPrice, qty: l.qty, unitSize: l.unitSize ?? 1 }));
}
/** `total` divided in whole eurobucks in proportion to `weights`: what is left over goes to those who were cut shortest, the earlier one first. The sum is always the total. */
export function divide(total, weights) {
  const all = weights.reduce((n, w) => n + w, 0), exact = weights.map((w) => (all ? (total * w) / all : total / weights.length)), out = exact.map(Math.floor);
  const order = exact.map((x, i) => [x - out[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let left = total - out.reduce((n, x) => n + x, 0), k = 0; left > 0; left--, k++) out[order[k % order.length][1]] += 1;
  return out;
}
/** What each thing on the list, and each unit of it, is worth of an agreed total: by market price, once, over the lines as they were asked for (D47). */
export function shareOut(lines, total) { const of = divide(total, lines.map(linePrice)); return lines.map((l, i) => ({ id: l.id, agreed: of[i], each: divide(of[i], Array.from({ length: l.qty }, () => 1)) })); }
/** The record of a list, for its claim and its receipt: the parts with what was agreed for each unit. The purchases are added as they are made. */
export function listJob(order, { goods, fee = 0, bonus = 0, hours = 0 }) {
  const lines = linesOf(order), share = shareOut(lines, goods);
  return { v: 2, id: order.id, parts: lines.map((l, i) => ({ id: l.id, uuid: l.uuid, name: l.name, qty: l.qty, size: l.unitSize ?? 1, price: l.unitPrice, agreed: share[i].agreed, each: share[i].each })), handover: { id: handoverId(order.id), hours, fee, bonus } };
}
/** One handover of a list: every unit, the purchase it came out of and what was agreed for it. */
export const listReceipt = (order, job, { agreed, paid, fee = 0, bonus = 0 }) => ({ handover: job.handover.id, units: linesOf(order).flatMap((l) => { const p = job.parts.find((x) => x.id === l.id), each = p.each.slice(0, l.qty), from = order.buys.filter((b) => !!b.steps.stock && !['refunded', 'ended'].includes(b.state)).flatMap((b) => b.lines.filter((x) => x.id === l.id).map((x) => ({ id: b.id, qty: x.qty })));
  return (from.length ? from : [{ id: null, qty: l.qty }]).map((f) => ({ part: l.id, qty: f.qty, from: f.id, agreed: each.splice(0, f.qty).reduce((n, x) => n + x, 0) })); }), agreed, paid, waived: Math.max(0, agreed - paid), goods: paid - fee - bonus, fee, bonus });

/* ---------------- one thing from several places, several deliveries (0.26.0) ---------------- */

/** What is left of the list: without what was taken off it (`cut`). */
export const nowLines = (o) => o.lines.map((l) => ({ ...l, qty: l.qty - (o.cut?.[l.id] ?? 0) })).filter((l) => l.qty > 0);
/** The delivery that is going on: only one at a time. One that came to nothing keeps its place until its goods are back with the rest. */
const LIVE = new Set(['ready', 'settling', 'review', 'reconcile', 'refunding', 'attention']), WENT = new Set(['robbed', 'gone']);
export const dropLive = (d) => LIVE.has(d.state) || (d.state === 'ended' && !WENT.has(d.ended?.how) && !!d.steps.stock && !d.steps.release);
/** The client has them: paid for, settled by hand, or walked off with. */
export const dropGiven = (d) => d.state === 'delivered' || d.state === 'resolved' || (d.state === 'ended' && d.ended?.how === 'robbed');
/** Nobody has them any more. */
export const dropLost = (d) => d.state === 'ended' && d.ended?.how === 'gone';
export const liveDrop = (o) => (o?.drops ?? []).find(dropLive) ?? null;
/** What a delivery really brought in. */
export const dropPaid = (d) => (d.state === 'delivered' || (d.state === 'resolved' && d.steps.wallet) ? d.charge : 0);
/** The order that somebody has in front of him: the delivery that is going on, under the name of its job, or the job itself. `self` is the id it really has. */
export const faceOf = (o) => { const d = o?.drops ? liveDrop(o) : null; return d && o.state === 'settling' && d.state !== 'ended' ? { ...d, self: d.id, id: o.id } : o; };
