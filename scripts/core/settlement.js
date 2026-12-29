/**
 * core/settlement.js (pure). Builds and checks the settlement plan from facts the executor read itself.
 * Nothing a client sent is trusted for price, eligibility or identity: the plan is rebuilt from the current
 * product, the actors' current wallets and the order as replayed from its records.
 */
import { operatorCap, retailOk, DEFAULT_REACH } from './reach.js';
import { categoryOf, purchaseUnit, lineTotal, reviewFlags } from './prices.js';
import { resolveOverride, filterOffers } from './overrides.js';
import { fixerSourcingHours, retailHours, spendHours } from './hours.js';
import { identityWait } from './identity.js';
import { handoffsOf, npcTotal, bonusFor } from './orders.js';
import { wonPrice, dealOf, dealHolds } from './haggle.js';
import { jobFor } from './requisition.js';
import { hasDealer } from './deal.js';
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
