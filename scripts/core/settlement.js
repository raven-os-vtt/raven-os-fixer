/**
 * core/settlement.js (pure). Builds and checks the settlement plan from facts the executor read itself.
 * Nothing a client sent is trusted for price, eligibility or identity: the plan is rebuilt from the current
 * product, the actors' current wallets and the order as replayed from its records.
 */
import { operatorCap, retailOk, DEFAULT_REACH } from './reach.js';
import { categoryOf, purchaseUnit, lineTotal, reviewFlags } from './prices.js';
import { resolveOverride, filterOffers } from './overrides.js';
import { fixerSourcingHours, retailHours, spendHours } from './hours.js';

/**
 * facts: { product | null, customer: {exists, ownedByAuthor, wealth, inCombat}, fixer?: {exists, ownedByAuthor, wealth, rank, sameGroup, days, bank},
 *          overrides, reach, tiers, activities, options }
 */
export function buildPlan(order, facts) {
  const problems = [];
  const { product, customer, fixer } = facts;
  const viaFixer = !!order.fixerActorId;
  if (!product) problems.push('The item no longer exists in the catalogue.');
  if (!customer?.exists) problems.push('The customer character is missing.');
  else if (!customer.ownedByAuthor) problems.push('The requester does not own the customer character.');
  if (viaFixer) {
    if (!fixer?.exists) problems.push('The Fixer character is missing.');
    else {
      if (!fixer.ownedByAuthor) problems.push('The Fixer record was not written by that character\'s player.');
      if (!fixer.sameGroup) problems.push('Customer and Fixer are not in the same commerce group.');
    }
  }
  if (problems.length) return { ok: false, problems };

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
  if (customer.wealth < finalCharge) problems.push(`The customer cannot pay ${finalCharge}eb.`);
  if (viaFixer && fixer.wealth < supplierCost) problems.push(`The Fixer cannot front the ${supplierCost}eb supplier payment.`);

  const category = categoryOf(product.price, facts.tiers);
  const hours = viaFixer ? fixerSourcingHours(category, {}, facts.activities) : retailHours('onlineRetail', facts.activities);
  const who = viaFixer ? fixer : customer;
  const time = (who.days === null || who.days === undefined) ? null : spendHours({ days: who.days, bank: who.bank ?? 0 }, hours);
  if (time && !time.ok) problems.push(`${viaFixer ? 'The Fixer' : 'The customer'} lacks the ${hours}h of downtime this takes.`);
  if (problems.length) return { ok: false, problems };

  const amount = order.line.qty * unit.size;
  const plan = {
    ok: true, problems: [],
    charge: finalCharge, supplierCost, category, unit,
    wallets: [{ actorId: order.customerActorId, delta: -finalCharge, lines: [[-finalCharge, `Fixer order ${order.id}: ${order.line.name} ×${order.line.qty}`]] }],
    deliver: { uuid: product.uuid, name: product.name, amount, to: order.customerActorId, mode: customer.inCombat ? 'held-for-collection' : 'inventory' },
    time: { actorId: viaFixer ? order.fixerActorId : order.customerActorId, hours, known: !!time, drawDays: time?.drawDays ?? null, daysAfter: time?.days ?? null, bankAfter: time?.bank ?? null },
  };
  if (viaFixer) plan.wallets.push({ actorId: order.fixerActorId, delta: finalCharge - supplierCost, private: true,
    lines: [[-supplierCost, `Supplier payment, order ${order.id}`], [finalCharge, `Customer payment, order ${order.id}`]] });
  return plan;
}

/** Customer-safe view of a plan: no supplier cost, no Fixer wallet. */
export function publicPlan(plan) {
  if (!plan?.ok) return { ok: false, problems: plan?.problems ?? [] };
  return { ok: true, problems: [], charge: plan.charge, deliver: plan.deliver, unit: plan.unit };
}
