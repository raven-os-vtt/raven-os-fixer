/**
 * core/settlement.js (pure). Builds and checks the settlement plan from facts the executor read itself.
 * Nothing a client sent is trusted for price, eligibility or identity: the plan is rebuilt from the current
 * product, the actors' current wallets and the order as replayed from its records.
 */
import { operatorCap, retailOk, DEFAULT_REACH } from './reach.js';
import { categoryOf, purchaseUnit, lineTotal, reviewFlags } from './prices.js';
import { resolveOverride, filterOffers } from './overrides.js';
import { fixerSourcingHours, purchaseHours, retailHours, spendHours, DEFAULT_ACTIVITIES } from './hours.js';
import { identityWait } from './identity.js';
import { handoffsOf, npcTotal, bonusFor, goodsPay } from './orders.js';
import { wonPrice, dealOf, dealHolds } from './haggle.js';
import { jobFor, listJob, listTotal, unitsIn } from './requisition.js';
import { termsFor } from './job.js';
import { hasDealer, listDealer } from './deal.js';
import { sourceProblem } from './merchants.js';

/**
 * facts: { product | null, customer: {exists, identity (core/identity.js), wealth, inCombat, time}, fixer?: {exists, identity, wealth, rank, sameGroup, time},
 *          overrides, reach, tiers, activities, options, live }
 * time: { kind: 'ok', days (available, reserved ones already taken off), reserved, bank } | { kind: 'off' } (GM switched the downtime requirement off)
 *     | { kind: 'no-crewtools' } | { kind: 'no-account' }
 * handOff: false when the world delivers crew orders directly (0.7.0's way). Otherwise the plan names who has to accept first.
 * track: true when a live deal through a Fixer runs on the deal track (core/deal.js). Then only his hours have to be there: he pays the dealer later, the buyer last.
 * market: { merchant, known, trusted, shelf, orders } for an order whose goods come from a contact (core/merchants.js), else absent.
 * own: { problem } or { own: { from, place, items } } for an order he fills with something he has already (foundry/own.js checkOwn), else absent.
 * A result with `giveBack` means the chosen source cannot supply it: nothing moves and the Fixer chooses again.
 * A result with `wait` means "not yet": the order stays Ready and nothing moves.
 */
export function buildPlan(order, facts) {
  if (order.of) return buyPlan(order, facts);
  if (order.jobId) return dropPlan(order, facts);
  if (order.npc) return npcPlan(order, facts);
  const problems = [];
  const { product, customer, fixer } = facts;
  const viaFixer = !!order.fixerActorId;
  if (!product) problems.push('The item no longer exists in the catalogue.');
  if (!customer?.exists) problems.push('The customer character is missing.');
  if (viaFixer && !fixer?.exists) problems.push('The Fixer character is missing.');
  if (problems.length) return { ok: false, problems };
  // Each side has to be playing its own character. Not confirmed is a wait: access may only be gone for a session.
  if (!customer.identity?.ok) return identityWait('customer', order.customerActorId, customer.identity);
  if (viaFixer && !fixer.identity?.ok) return identityWait('fixer', order.fixerActorId, fixer.identity);
  if (viaFixer && !fixer.sameGroup) return { ok: false, problems: ['Customer and Fixer are not in the same commerce group.'] };

  const reach = facts.reach ?? DEFAULT_REACH;
  const unit = purchaseUnit(product);
  if (product.uuid !== order.line.uuid) problems.push('The item is not the one that was approved.');
  const review = reviewFlags(product, facts.options);
  if (review.length) problems.push(`Item needs review: ${review.join(', ')}.`);
  const route = viaFixer ? { routeId: `fixer:${order.fixerActorId}`, kind: 'fixer' } : { routeId: 'retail', kind: 'retail' };
  const override = resolveOverride(product, facts.overrides);
  if (override.status === 'restricted') { if (!order.approved) return { ok: false, needsApproval: true, problems: ['Restricted item: needs GM approval.'] }; }
  else { const gate = filterOffers([route], override); if (!gate.offers.length) problems.push(gate.reason ?? 'This item is not available by this route.'); }
  // Eligibility is judged on the unit's market price, never on the order total or a discounted price.
  if (!viaFixer && !retailOk(product.price, reach)) problems.push('Not an ordinary retail item: needs a Fixer or another route.');
  if (problems.length) return { ok: false, problems };

  const listTotal = lineTotal(product.price, order.line.qty);
  const charge = order.charge;
  if (!Number.isSafeInteger(charge) || charge < 0 || charge > order.authorizedTotal) problems.push('The charge is above what the customer approved.');
  if (!viaFixer && listTotal > order.authorizedTotal) problems.push(`The price is now ${listTotal}eb, above the approved ${order.authorizedTotal}eb.`);
  // The supplier is abstract and sells at market, or at what a won Haggle made of it. The Fixer keeps the difference.
  const mine = order.source?.kind === 'own', supplierCost = viaFixer ? supplierPays(order, product.price) : listTotal;
  const finalCharge = viaFixer ? charge : listTotal;  // retail never charges more than list, nor more than approved
  if (problems.length) return { ok: false, problems };

  if (viaFixer) { const why = cannotGet(order, product, fixer.rank, facts); if (why) return giveBack(why); }
  // Money that is not there yet is a wait, not a failure: the order is kept and settles when the funds are.
  // The shortfall is for the affected player only (`private`); everyone else just sees the kind of wait.
  const track = viaFixer && !!facts.track && !!facts.live && order.customerActorId !== order.fixerActorId;
  const short = track ? null : fundsShort(order, { customer: customer.wealth, fixer: fixer?.wealth }, { charge: finalCharge, supplierCost });
  if (short) return short;

  // Personal inventory is the only destination so far: never deliver into a fight. The whole settlement waits.
  // With a Hand Off the goods only change hands later, and the fight is looked at then.
  const handoff = viaFixer && (track || facts.handOff !== false || order.kept) && order.customerActorId !== order.fixerActorId ? ['fixer', 'customer'] : null; // nobody hands something to himself
  if (customer.inCombat && !handoff) return fighting('The buyer');
  const more = extraUnit(order, product, unit);
  if (more.extra && fixer.inCombat && !handoff) return fighting('The Fixer');

  const category = categoryOf(product.price, facts.tiers);
  // One transaction, one charge of time: the Fixer's sourcing, or the buyer's own retail order (not per item).
  const hours = viaFixer ? fixerSourcingHours(category, { qty: order.line.qty, source: order.source?.kind, delivery: !track }, facts.activities) : retailHours('onlineRetail', facts.activities);
  const t = timeFor(viaFixer ? order.fixerActorId : order.customerActorId, viaFixer ? 'fixer' : 'buyer', viaFixer ? fixer : customer, hours, facts.live);
  if (!t.time) return t;
  const time = t.time, job = viaFixer ? { job: jobFor(order, { hours: workOf(order, category, !track, time, facts) }) } : {};

  const amount = order.line.qty * unit.size;
  const plan = {
    ok: true, problems: [],
    charge: finalCharge, supplierCost, category, unit,
    wallets: [{ actorId: order.customerActorId, delta: -finalCharge, lines: [[-finalCharge, `Fixer order ${order.id}: ${order.line.name} ×${order.line.qty}`]] }],
    deliver: { uuid: product.uuid, name: product.name, amount, qty: order.line.qty, unitSize: unit.size, to: order.customerActorId, mode: 'inventory' }, ...more,
    time, ...(handoff ? { handoff } : {}), ...(track ? { track: true, dealer: !mine && hasDealer(product.price), list: mine ? 0 : listTotal } : {}), ...(mine && facts.own?.own ? { own: facts.own.own } : {}), ...job,
  };
  if (viaFixer) plan.wallets.push({ actorId: order.fixerActorId, delta: finalCharge - supplierCost, private: true,
    lines: [[-supplierCost, `Supplier payment, order ${order.id}`], [finalCharge, `Customer payment, order ${order.id}`]] });
  plan.wallets = walletsOf(plan);
  return plan;
}
/**
 * What each sheet pays or gets, one entry per sheet. A Fixer who orders for himself is buyer and Fixer at once: two entries for one
 * wallet would be two writes, and the second undoes the first (0.1 to 0.18.1: his own orders were free). He pays what the supplier
 * gets, in one line. Also asked when a plan is carried out, because one claimed by an older version still has two entries.
 */
export function walletsOf(plan) {
  const by = new Map();
  for (const w of plan?.wallets ?? []) { const had = by.get(w.actorId); by.set(w.actorId, had ? { actorId: w.actorId, delta: had.delta + w.delta, lines: [[had.delta + w.delta, had.lines[0][1]]] } : w); }
  return [...by.values()];
}

/** Whose the charged hours are: the trip to the client belongs to the handover, everything else to the purchase. */
function workOf(order, category, delivery, time, facts) {
  if (!time.charge) return { purchase: 0, handover: 0 };
  const purchase = fixerSourcingHours(category, { qty: order.line.qty, source: order.source?.kind, delivery: false }, facts.activities);
  return { purchase, handover: delivery ? time.hours - purchase : 0 };
}
/** What the supplier gets for this order's goods at this unit price. */
export const supplierPays = (order, unitPrice) => (order.source?.kind === 'own' ? 0 : dealHolds(order) && dealOf(order) === 'off' ? wonPrice(order, lineTotal(unitPrice, order.line.qty)) : lineTotal(unitPrice, order.line.qty));
/** The extra unit of a Haggle deal: one sale unit of the same thing, into the Fixer's own inventory. {} when there is none. */
const extraUnit = (order, product, unit) => (order.fixerActorId && dealOf(order) === 'extra' ? { extra: { uuid: product.uuid, name: product.name, amount: unit.size, to: order.fixerActorId } } : {});
const giveBack = (why) => ({ ok: false, giveBack: true, problems: [why] });
const fighting = (who) => ({ ok: false, wait: 'combat', problems: [`${who} is in combat. Nothing moves until it ends.`] });

/**
 * An NPC's order. The same sourcing, reach, hours and till, with one wallet instead of two: the Fixer pays the supplier
 * first, then receives the NPC's payment. Nothing is put on a sheet, because the NPC has none.
 * Price and hours are the ones the offer was written with: a catalogue change in between is not the Fixer's problem.
 */
function npcPlan(order, facts) {
  const { product, fixer } = facts, npc = order.npc, no = (...problems) => ({ ok: false, problems });
  if (!product) return no('The item no longer exists in the catalogue.');
  if (!fixer?.exists) return no('The Fixer character is missing.');
  if (!fixer.identity?.ok) return identityWait('fixer', order.fixerActorId, fixer.identity);
  if (product.uuid !== order.line.uuid) return no('The item is not the one that was offered for.');
  const quoted = { ...product, price: order.line.unitPrice }, bad = offerProblems(quoted, facts), mine = order.source?.kind === 'own';
  if (bad.length) return no(...bad);
  if (!handoffsOf(npc).includes(order.handoff)) return no('The offer does not allow that handoff.');
  const charge = npcTotal(order, order.handoff, order.met), delivered = order.handoff === 'delivery', bonus = bonusFor(npc, order.handoff, order.met), fee = delivered ? order.fee?.total ?? 0 : 0;
  if (!Number.isSafeInteger(charge) || order.charge !== charge) return no('The payment is not what the offer says.');
  const why = cannotGet(order, quoted, fixer.rank, facts); if (why) return giveBack(why);
  const unit = purchaseUnit(product), supplierCost = supplierPays(order, quoted.price);
  const track = !!facts.track && !!facts.live;
  const short = track ? null : fundsShort({ fixerActorId: order.fixerActorId, customerActorId: null }, { customer: Infinity, fixer: fixer.wealth }, { charge, supplierCost });
  if (short) return short;
  const more = extraUnit(order, product, unit);
  if (more.extra && fixer.inCombat && !track) return fighting('The Fixer');
  const category = categoryOf(quoted.price, facts.tiers);
  const t = timeFor(order.fixerActorId, 'fixer', fixer, fixerSourcingHours(category, { delivery: delivered, qty: order.line.qty, source: order.source?.kind }, facts.activities), facts.live);
  if (!t.time) return t;
  return {
    ok: true, problems: [], charge, supplierCost, category, unit, npc: { name: npc.name, handoff: order.handoff, bonus, condition: !!npc.condition, ...(fee ? { fee } : {}) },
    wallets: [{ actorId: order.fixerActorId, delta: charge - supplierCost, private: true,
      lines: [[-supplierCost, `Supplier payment, order ${order.id}`], [charge - bonus - fee, `Payment from ${npc.name}, order ${order.id}`], ...(fee ? [[fee, `Delivery to ${npc.name}, order ${order.id}`]] : []), ...(bonus ? [[bonus, `${npc.condition ? 'Bonus' : 'Delivery bonus'} from ${npc.name}, order ${order.id}`]] : [])] }],
    deliver: { uuid: product.uuid, name: product.name, amount: order.line.qty * unit.size, qty: order.line.qty, unitSize: unit.size, to: null, mode: 'npc' }, ...more,
    job: jobFor(order, { hours: workOf(order, category, delivered, t.time, facts), fee, bonus }),
    time: t.time, ...(mine && facts.own?.own ? { own: facts.own.own } : {}), ...(track ? { track: true, dealer: !mine && hasDealer(quoted.price), list: mine ? 0 : lineTotal(quoted.price, order.line.qty), handoff: ['fixer', 'npc'] } : npc.play || order.kept ? { handoff: ['npc'] } : {}), // before the track his own click was the Fixer's side
  };
}
/* ---------------- a requisition for several things (0.25.0) ---------------- */

/**
 * One purchase of a list: everything he gets from one supplier in one go. The same questions as for an order, thing by thing, and one more: is it still what he
 * said yes to? What it costs and how long it takes were on the button (`quote`). Anything else than that comes back to him before a single hour is spent.
 * facts: as for an order, with `products` by line id instead of `product`, and `job`: the requisition as it is now.
 */
function buyPlan(buy, facts) {
  const no = (...problems) => ({ ok: false, problems }), { fixer, customer, job } = facts, own = buy.source?.kind === 'own', T = facts.activities ?? DEFAULT_ACTIVITIES;
  if (!fixer?.exists) return no('The Fixer character is missing.');
  if (!fixer.identity?.ok) return identityWait('fixer', buy.fixerActorId, fixer.identity);
  if (!job.npc) {
    if (!customer?.exists) return no('The customer character is missing.');
    if (!customer.identity?.ok) return identityWait('customer', job.customerActorId, customer.identity);
    if (!fixer.sameGroup) return giveBack('You are not in the same crew any more.');
  }
  const goods = [];
  for (const l of buy.lines) {
    const product = facts.products?.[l.id]; if (!product || product.uuid !== l.uuid) return giveBack(`${l.name} is no longer in the catalogue.`);
    const price = job.npc ? job.lines.find((x) => x.id === l.id).unitPrice : product.price; // an NPC's offer keeps the prices it was written with
    if (l.unitPrice !== price) return giveBack(`${l.name} costs ${price}eb now, not ${l.unitPrice}eb. Look at it again before you lock it in.`);
    const bad = offerProblems({ ...product, price }, facts); if (bad.length) return giveBack(`${l.name}: ${bad.join(' ')}`);
    if (resolveOverride(product, facts.overrides).status === 'restricted' && !job.approved) return { ok: false, needsApproval: true, problems: ['Restricted item: needs GM approval.'] };
    const why = cannotGet({ ...buy, line: l, source: l.source, customerActorId: job.npc ? null : job.customerActorId }, { ...product, price }, fixer.rank, facts); if (why) return giveBack(why);
    const unit = purchaseUnit(product); goods.push({ part: l.id, uuid: product.uuid, name: product.name, qty: l.qty, unitSize: unit.size, amount: l.qty * unit.size, category: categoryOf(price, facts.tiers), kind: l.source.kind });
  }
  const list = own ? 0 : listTotal(buy.lines), cost = own ? 0 : dealHolds(buy) && dealOf(buy) === 'off' ? wonPrice(buy, list) : list, hours = purchaseHours(goods, T);
  if (buy.deal !== 'extra' && buy.extraPart) return giveBack('The free one you chose is not part of this deal any more. Look at it again.');
  const q = buy.quote; if (q && (q.total !== cost || q.hours !== hours)) return giveBack(`${q.total !== cost ? `It costs ${cost}eb now, not ${q.total}eb` : `It takes ${hours}h now, not ${q.hours}h`}. Look at it again before you lock it in.`);
  const t = timeFor(buy.fixerActorId, 'fixer', fixer, hours, facts.live); if (!t.time) return t;
  return { ok: true, problems: [], charge: 0, supplierCost: cost, goods, wallets: [], time: t.time, track: true, dealer: !own && listDealer(buy.lines), list, ...(own ? { own: facts.own.own } : {}),
    deliver: { uuid: buy.line.uuid, name: buy.line.name, amount: unitsIn(buy.lines), qty: unitsIn(buy.lines), unitSize: 1, to: null, mode: 'npc' },
    job: { v: 2, id: job.id, purchase: { id: buy.id, supplier: buy.supplier, units: buy.lines.map((l) => ({ part: l.id, qty: l.qty })), hours: t.time.charge ? hours : 0 } } };
}
/** What `buyPlan` will say it costs and takes: the quote on the button. lines: [{ ...line, unitPrice, source }]; `buy` carries haggle, deal and extraPart. */
export function quoteFor(buy, { tiers, activities } = {}) {
  const own = buy.lines[0]?.source?.kind === 'own', list = own ? 0 : listTotal(buy.lines), won = !own && dealHolds(buy);
  return { list, total: won && dealOf(buy) === 'off' ? wonPrice(buy, list) : list, hours: purchaseHours(buy.lines.map((l) => ({ category: categoryOf(l.unitPrice, tiers), qty: l.qty, kind: l.source.kind })), activities ?? DEFAULT_ACTIVITIES) };
}
/**
 * What the client and he are held to from the first purchase on, kept in that purchase's claim: the terms, and the plan for the one meeting. The trip is half an
 * hour of its own, spent once, apart from what any purchase takes.
 */
export function jobClaim(job, facts) {
  const t = termsFor(job, job.sending ?? {}), delivered = t.handoff === 'delivery', bonus = job.npc ? bonusFor(job.npc, t.handoff, t.met) : 0, fee = t.fee?.total ?? 0, trip = delivered ? (facts.activities ?? DEFAULT_ACTIVITIES).arrangeDelivery : 0;
  const pays = facts.fixer.time?.kind === 'off' ? 0 : trip, goods = job.npc ? goodsPay(job) : t.charge, n = unitsIn(job.lines);
  const plan = { ok: true, problems: [], charge: t.charge, supplierCost: 0, track: true, dealer: false, list: 0, wallets: [], handoff: ['fixer', job.npc ? 'npc' : 'customer'],
    time: { actorId: job.fixerActorId, hours: pays, charge: pays > 0, known: true }, deliver: { uuid: 'list', name: job.line.name, amount: n, qty: n, unitSize: 1, to: job.npc ? null : job.customerActorId, mode: job.npc ? 'npc' : 'inventory' }, unit: { size: 1, label: '' },
    ...(job.npc ? { npc: { name: job.npc.name, handoff: t.handoff, bonus, condition: !!job.npc.condition, ...(fee ? { fee } : {}) } } : {}), job: listJob(job, { goods, fee, bonus, hours: pays }) };
  const { created, customerUserId, customerActorId, fixerUserId, fixerActorId, routeId, delivery, npc, who } = job;
  return { plan, terms: { ...t, haggle: { sale: job.haggle.sale } }, ask: { created, time: created, author: customerUserId, customerUserId, customerActorId, fixerUserId, fixerActorId, routeId, delivery, who, ...(npc ? { npc: { ...npc } } : {}), ...(job.parts ? { parts: true } : {}), ...(job.lines.length < 2 ? { least: 1 } : {}), lines: job.lines.map((l) => ({ ...l })), total: job.originalTotal } };
}

/**
 * One delivery of a job in parts (0.26.0): are the two still who they are, can he spend the half hour of the trip, and is every unit there? Its price was fixed with the
 * job and is on the delivery (core/job.js, dropTerms). facts: as for an order, with `trouble`: what is missing, or null.
 */
function dropPlan(d, facts) {
  const { fixer, customer } = facts, hours = d.trip ? (facts.activities ?? DEFAULT_ACTIVITIES).arrangeDelivery : 0, n = unitsIn(d.lines);
  if (!fixer?.exists) return { ok: false, problems: ['The Fixer character is missing.'] }; if (!fixer.identity?.ok) return identityWait('fixer', d.fixerActorId, fixer.identity);
  if (!d.npc) { if (!customer?.exists) return { ok: false, problems: ['The customer character is missing.'] }; if (!customer.identity?.ok) return identityWait('customer', d.customerActorId, customer.identity); }
  if (facts.trouble) return { ok: false, wait: 'goods', problems: [facts.trouble] };
  const t = timeFor(d.fixerActorId, 'fixer', fixer, hours, facts.live); if (!t.time) return t;
  return { ok: true, problems: [], charge: d.charge, supplierCost: 0, track: true, dealer: false, list: 0, wallets: [], time: t.time, handoff: ['fixer', d.npc ? 'npc' : 'customer'], goods: d.lines.map((l) => ({ part: l.id, uuid: l.uuid, name: l.name, qty: l.qty, unitSize: l.unitSize ?? 1, amount: l.qty * (l.unitSize ?? 1) })),
    deliver: { uuid: d.line.uuid, name: d.line.name, amount: n, qty: n, unitSize: 1, to: d.npc ? null : d.customerActorId, mode: d.npc ? 'npc' : 'inventory' }, unit: { size: 1, label: '' },
    ...(d.npc ? { npc: { name: d.npc.name, handoff: d.handoff, bonus: d.bonusAsked, condition: true, ...(d.feeAsked ? { fee: d.feeAsked } : {}) } } : {}), drop: { job: d.jobId, n: d.n, units: d.units, fee: d.feeAsked, bonus: d.bonusAsked, trip: d.trip } };
}

/** What a Fixer of this rank can go and find: null, or the highest price of one item. */
export const beyondReach = (price, rank, reach = DEFAULT_REACH) => (price > operatorCap(rank, reach) ? operatorCap(rank, reach) : null);
/**
 * Why the goods cannot come from where he said; null: they can. Above his reach he cannot search, and nobody asks around for him: it takes a
 * thing that is there already. His own, or one on the shelf of a contact whose word for him is "Trusted" (Lawless, 2026-12-28).
 */
function cannotGet(order, product, rank, facts) {
  const s = order.source, cap = beyondReach(product.price, rank, facts.reach);
  if (s?.kind === 'own') {
    if (order.customerActorId && order.customerActorId === order.fixerActorId) return 'That is yours already.';
    if (facts.live && !facts.track) return 'Things you have already can only go through a deal that is played out. A GM can switch that on.';
    return facts.own?.own ? null : facts.own?.problem ?? 'It is not where it was.';
  }
  if (cap !== null && s?.kind !== 'shelf') return `Beyond your reach (${cap}eb an item): nobody can go looking for it. It takes one you have already, or a contact who trusts you with one on the shelf.`;
  if (cap !== null && !facts.market?.trusted) return `${facts.market?.merchant?.name ?? 'They'} only ${facts.market?.merchant ? 'sells' : 'sell'} a piece like this to somebody they trust.`;
  return sourceProblem(order, product, facts.market);
}
/** Why nobody can be asked for this item. Asked when the GM writes an offer and again when it settles. A Fixer's reach is no reason: see cannotGet. */
export function offerProblems(product, { overrides = [], options } = {}) {
  const review = reviewFlags(product, options);
  if (review.length) return [`Item needs review: ${review.join(', ')}.`];
  const override = resolveOverride(product, overrides);
  if (override.status !== 'restricted') { const gate = filterOffers([{ routeId: 'fixer', kind: 'fixer' }], override); if (!gate.offers.length) return [gate.reason ?? 'This item is not available by this route.']; }
  return [];
}
/** The work hours one side spends: { time } when it can be charged now (or needs no charge), else the wait that says why not. */
function timeFor(actorId, side, who, hours, live) {
  const whoName = side === 'fixer' ? 'The Fixer' : 'The buyer', t = who.time ?? { kind: 'no-crewtools' };
  const time = { actorId, hours, charge: false, known: false, drawDays: 0, daysAfter: null, bankAfter: null };
  if (hours === 0) return { time: { ...time, known: true } }; // nothing to spend: it needs no downtime account
  if (t.kind === 'ok') {
    const spend = spendHours({ days: t.days, bank: t.bank ?? 0 }, hours);
    // Like a wallet, someone's downtime balance is theirs: the other side only learns that the order is waiting for it.
    if (!spend.ok) return { ok: false, wait: 'downtime', problems: [`Waiting for ${side === 'fixer' ? 'the Fixer' : 'the buyer'} to have the downtime.`],
      private: { actorId, text: `You need ${hours} work hours for this. You have ${accountText(t)}.`, gm: `needs ${hours} work hours for this and has ${accountText(t)}.` } };
    return { time: { ...time, charge: true, known: true, drawDays: spend.drawDays, daysAfter: spend.days, bankAfter: spend.bank } };
  }
  if (t.kind === 'off') return { time: { ...time, hours: 0, known: true } };
  // unknown downtime never passes silently when things really move
  if (live) return { ok: false, wait: 'downtime-setup', problems: [t.kind === 'no-account' ? `${whoName} has no Crew Tools downtime account yet.` : 'Crew Tools downtime is not available.'] };
  return { time };
}

/** "2 available Crew Tools downtime days (1 more is reserved) and 3h of banked Fixer work hours" */
export const accountText = ({ days = 0, reserved = 0, bank = 0 }) => `${days} available Crew Tools downtime day${days === 1 ? '' : 's'}${reserved ? ` (${reserved} more is reserved for Medtech work)` : ''} and ${bank}h of banked Fixer work hours`;

/**
 * Can both wallets cover this order right now? The customer must hold the charge; a Fixer must hold the supplier
 * payment before the customer's money arrives. Returns null, or a wait result naming who is short.
 */
export function fundsShort(order, wealth, { charge, supplierCost }) {
  if (order.fixerActorId && order.customerActorId === order.fixerActorId) charge = supplierCost; // for himself: he only needs what the supplier gets
  if ((wealth.customer ?? 0) < charge) {
    const short = charge - (wealth.customer ?? 0);
    return { ok: false, wait: 'funds-customer', problems: ['Waiting for the customer to have the funds.'],
      private: { actorId: order.customerActorId, text: `You need ${charge}eb for this order and are ${short}eb short.`, gm: `needs ${charge}eb for this order and is ${short}eb short.` } };
  }
  if (order.fixerActorId && (wealth.fixer ?? 0) < supplierCost) {
    const short = supplierCost - (wealth.fixer ?? 0);
    return { ok: false, wait: 'funds-fixer', problems: ['Waiting for the Fixer to have the working capital.'],
      private: { actorId: order.fixerActorId, text: `You need ${supplierCost}eb to pay the supplier up front and are ${short}eb short.`, gm: `needs ${supplierCost}eb to pay the supplier up front and is ${short}eb short.` } };
  }
  return null;
}

/** Customer-safe view of a plan: no supplier cost, no Fixer wallet. */
export function publicPlan(plan) {
  if (!plan?.ok) return { ok: false, problems: plan?.problems ?? [] };
  return { ok: true, problems: [], charge: plan.charge, deliver: plan.deliver, unit: plan.unit, ...(plan.npc ? { npc: plan.npc } : {}) };
}
