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

/**
 * facts: { product | null, customer: {exists, identity (the identity service's answer), wealth, inCombat, time}, fixer?: {exists, identity, wealth, rank, sameGroup, time},
 *          overrides, reach, tiers, activities, options, live }
 * time: { kind: 'ok', days (available, reserved ones already taken off), reserved, bank } | { kind: 'off' } (GM switched the downtime requirement off)
 *     | { kind: 'no-crewtools' } | { kind: 'no-account' }
 * A result with `wait` means "not yet": the order stays Ready and nothing moves.
 */
export function buildPlan(order, facts) {
  const problems = [];
  const { product, customer, fixer } = facts;
  const viaFixer = !!order.fixerActorId;
  if (!product) problems.push('The item no longer exists in the catalogue.');
  if (!customer?.exists) problems.push('The customer character is missing.');
  if (viaFixer && !fixer?.exists) problems.push('The Fixer character is missing.');
  if (problems.length) return { ok: false, problems };
  // Each side needs the right to trade with its character. The executor has asked already and holds the order if not; this never assumes it.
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
  if (viaFixer && product.price > operatorCap(fixer.rank, reach)) problems.push('Beyond this Fixer\'s reach: needs another route.');
  if (!viaFixer && !retailOk(product.price, reach)) problems.push('Not an ordinary retail item: needs a Fixer or another route.');
  if (problems.length) return { ok: false, problems };

  const listTotal = lineTotal(product.price, order.line.qty);
  const charge = order.charge;
  if (!Number.isSafeInteger(charge) || charge < 0 || charge > order.authorizedTotal) problems.push('The charge is above what the customer approved.');
  if (!viaFixer && listTotal > order.authorizedTotal) problems.push(`The price is now ${listTotal}eb, above the approved ${order.authorizedTotal}eb.`);
  const supplierCost = listTotal;                     // P1: abstract sourcing at market. Haggle and stock come later.
  const finalCharge = viaFixer ? charge : listTotal;  // retail never charges more than list, nor more than approved
  if (problems.length) return { ok: false, problems };

  // Money that is not there yet is a wait, not a failure: the order is kept and settles when the funds are.
  // The shortfall is for the affected player only (`private`); everyone else just sees the kind of wait.
  const short = fundsShort(order, { customer: customer.wealth, fixer: fixer?.wealth }, { charge: finalCharge, supplierCost });
  if (short) return short;

  // Personal inventory is the only destination so far: never deliver into a fight. The whole settlement waits.
  if (customer.inCombat) return { ok: false, wait: 'combat', problems: ['The buyer is in combat. Nothing moves until it ends.'] };

  const category = categoryOf(product.price, facts.tiers);
  // One transaction, one charge of time: the Fixer's sourcing, or the buyer's own retail order (not per item).
  const hours = viaFixer ? fixerSourcingHours(category, {}, facts.activities) : retailHours('onlineRetail', facts.activities);
  const who = viaFixer ? fixer : customer, whoName = viaFixer ? 'The Fixer' : 'The buyer';
  const t = who.time ?? { kind: 'no-crewtools' };
  let time = { actorId: viaFixer ? order.fixerActorId : order.customerActorId, hours, charge: false, known: false, drawDays: 0, daysAfter: null, bankAfter: null };
  if (t.kind === 'ok') {
    const spend = spendHours({ days: t.days, bank: t.bank ?? 0 }, hours);
    // Like a wallet, someone's downtime balance is theirs: the other side only learns that the order is waiting for it.
    if (!spend.ok) return { ok: false, wait: 'downtime', problems: [`Waiting for ${viaFixer ? 'the Fixer' : 'the buyer'} to have the downtime.`],
      private: { actorId: time.actorId, text: `You need ${hours} work hours for this. You have ${accountText(t)}.`, gm: `needs ${hours} work hours for this and has ${accountText(t)}.` } };
    time = { ...time, charge: true, known: true, drawDays: spend.drawDays, daysAfter: spend.days, bankAfter: spend.bank };
  } else if (t.kind === 'off') {
    time = { ...time, hours: 0, known: true };
  } else if (facts.live) { // unknown downtime never passes silently when things really move
    return { ok: false, wait: 'downtime-setup', problems: [t.kind === 'no-account' ? `${whoName} has no Crew Tools downtime account yet.` : 'Crew Tools downtime is not available.'] };
  }
  if (problems.length) return { ok: false, problems };

  const amount = order.line.qty * unit.size;
  const plan = {
    ok: true, problems: [],
    charge: finalCharge, supplierCost, category, unit,
    wallets: [{ actorId: order.customerActorId, delta: -finalCharge, lines: [[-finalCharge, `Fixer order ${order.id}: ${order.line.name} ×${order.line.qty}`]] }],
    deliver: { uuid: product.uuid, name: product.name, amount, qty: order.line.qty, unitSize: unit.size, to: order.customerActorId, mode: 'inventory' },
    time,
  };
  if (viaFixer) plan.wallets.push({ actorId: order.fixerActorId, delta: finalCharge - supplierCost, private: true,
    lines: [[-supplierCost, `Supplier payment, order ${order.id}`], [finalCharge, `Customer payment, order ${order.id}`]] });
  return plan;
}

/** "2 available Crew Tools downtime days (1 more is reserved) and 3h of banked Fixer work hours" */
export const accountText = ({ days = 0, reserved = 0, bank = 0 }) => `${days} available Crew Tools downtime day${days === 1 ? '' : 's'}${reserved ? ` (${reserved} more is reserved for Medtech work)` : ''} and ${bank}h of banked Fixer work hours`;

/**
 * Can both wallets cover this order right now? The customer must hold the charge; a Fixer must hold the supplier
 * payment before the customer's money arrives. Returns null, or a wait result naming who is short.
 */
export function fundsShort(order, wealth, { charge, supplierCost }) {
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
  return { ok: true, problems: [], charge: plan.charge, deliver: plan.deliver, unit: plan.unit };
}
