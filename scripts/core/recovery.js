/**
 * core/recovery.js (pure). What really happened to a started settlement, and what a refund would do.
 *
 * Two sources are compared for each step: the step record in the ledger ("mark") and the proof left on the
 * characters themselves (the per-order paid mark, the hours charge, the tagged Crew Tools spend, the delivered
 * item's order flag). The proof is what counts; a disagreement is reported as uncertain, never guessed.
 *
 * proofs: {
 *   time:    { applies, actorId, exists, charged: hours | null, spendDays: n | null, refunded: hours | null },
 *   wallets: [{ actorId, exists, paid: delta | null, refunded: delta | null, wealth }],
 *   item:    { actorId, exists, want, have, name, amount, applies? (false: an NPC's order, nothing is put on a sheet) },
 *   buy?:    { actorId, exists, paid, refunded } the Fixer's payment to the dealer (0.13.0; only on a deal track)
 *   buys?, times?: a list (0.25.0): the same as `buy` and `time`, one for each purchase (and the trip). `buy` and `time` then say what they add up to.
 *   part?:   this is one purchase of a list: nobody pays the Fixer for it alone.
 *   goods?:  [{ actorId, ids, name, amount, stuck }] everything that carries this order's mark, wherever it is now (deal track)
 *   tied?:   [{ name, order, line, who }] goods of this deal that another deal was filled with (0.24.0; only on a deal track): that one comes first
 *   extra?:  the same shape, for the one extra unit a Haggle deal gives the Fixer (none: no such deal),
 * }
 */
import { DAY_HOURS } from './hours.js';

export const STEPS = Object.freeze(['time', 'buy', 'stock', 'wallet', 'item', 'extra']);
export const STEP_NAME = Object.freeze({ time: 'Work hours', buy: 'The dealer', stock: 'Goods with the Fixer', wallet: 'Payment', item: 'Delivery', extra: 'Extra unit' });

export function assess(order, proofs) {
  const mark = order.steps ?? {}, steps = {};
  const t = proofs.time;
  if (!t?.applies) steps.time = { status: 'na', text: 'No work hours are charged for this order.' };
  else if (!t.exists) steps.time = { status: 'uncertain', text: 'The character who spends the time no longer exists.' };
  else if (t.charged !== null) steps.time = { status: 'done', text: `${t.charged} work hours spent.` };
  else if (t.spendDays) steps.time = { status: 'done', partial: true, text: `${t.spendDays} Crew Tools downtime day(s) drawn (${t.spendDays * DAY_HOURS} work hours); the hours were not booked yet.` };
  else if (mark.time) steps.time = { status: 'uncertain', text: 'The record says work hours were spent, but the character shows no charge for this order.' };
  else steps.time = { status: 'outstanding', text: 'No work hours spent yet.' };

  const b = proofs.buy;
  if (!b) { steps.buy = { status: 'na', text: 'No dealer in this order.' }; steps.stock = { status: 'na', text: 'The goods go straight to the buyer.' }; }
  else {
    steps.buy = b.paid !== null ? { status: 'done', text: b.paid === 0 ? 'Nothing to pay a dealer.' : `${-b.paid}eb paid to the dealer.` } : !b.exists ? { status: 'uncertain', text: 'The Fixer no longer exists.' } : mark.buy ? { status: 'uncertain', text: 'The record says the dealer was paid, but the Fixer does not carry this order\'s mark.' } : { status: 'outstanding', text: 'The dealer is not paid yet.' };
    const there = (proofs.goods ?? []).length > 0; steps.stock = mark.stock || there ? { status: 'done', text: 'The Fixer got the goods.' } : { status: 'outstanding', text: 'The Fixer does not have the goods yet.' };
  }

  const w = proofs.wallets ?? [], paid = w.filter((x) => x.paid !== null);
  if (proofs.part) steps.wallet = { status: 'na', text: 'The client pays for the whole list, when it is handed over.' };
  else if (w.some((x) => !x.exists)) steps.wallet = { status: 'uncertain', text: 'A character in this order no longer exists.' };
  else if (paid.length === w.length && w.length) steps.wallet = { status: 'done', text: 'Payment made.' };
  else if (paid.length) steps.wallet = { status: 'done', partial: true, text: `Payment made for ${paid.length} of ${w.length} wallets.` };
  else if (mark.wallet) steps.wallet = { status: 'uncertain', text: 'The record says payment was made, but neither wallet carries this order\'s mark.' };
  else steps.wallet = { status: 'outstanding', text: 'No payment made yet.' };

  const i = proofs.item;
  if (i?.applies === false) steps.item = { status: 'na', text: 'The goods go to an NPC. No item is put on a sheet.' };
  else if (!i?.exists) steps.item = { status: 'uncertain', text: 'The buyer no longer exists.' };
  else if (i.have >= i.want) steps.item = { status: 'done', text: `${i.amount} × ${i.name} delivered.` };
  else if (i.have > 0) steps.item = { status: 'uncertain', text: `Only ${i.have} of ${i.want} items carry this order's mark. Delivery may be partial.` };
  else if (mark.item) steps.item = { status: 'done', moved: true, text: `${i.amount} × ${i.name} delivered (the record says so; it is no longer in the buyer's inventory under this order).` };
  else steps.item = { status: 'outstanding', text: `${i.amount} × ${i.name} not delivered.` };

  // The extra unit of a Haggle deal comes last, and only when the deal has one.
  const x = proofs.extra;
  if (!x?.applies) steps.extra = { status: 'na', text: 'No extra unit in this deal.' };
  else if (!x.exists) steps.extra = { status: 'uncertain', text: 'The Fixer no longer exists.' };
  else if (x.have >= x.want) steps.extra = { status: 'done', text: `${x.amount} × ${x.name} extra received.` };
  else if (x.have > 0) steps.extra = { status: 'uncertain', text: `Only ${x.have} of ${x.want} extra items carry this order's mark.` };
  else if (mark.extra) steps.extra = { status: 'done', moved: true, text: `${x.amount} × ${x.name} extra received (the record says so; it is no longer in the Fixer's inventory under this order).` };
  else steps.extra = { status: 'outstanding', text: `${x.amount} × ${x.name} extra not received.` };

  const list = (status) => STEPS.filter((s) => steps[s].status === status);
  const committed = {
    eb: [...(proofs.buys ?? (b ? [b] : [])), ...w].filter((x) => x.paid !== null).map((x) => ({ actorId: x.actorId, delta: x.paid, refunded: x.refunded })),
    hours: t?.applies && (t.charged !== null || t.spendDays) ? { actorId: t.actorId, hours: t.charged !== null ? t.charged : t.spendDays * DAY_HOURS, refunded: t.refunded } : null,
    items: i && i.applies !== false ? { actorId: i.actorId, have: i.have, want: i.want, name: i.name, amount: i.amount, delivered: steps.item.status === 'done' } : null,
    extra: x?.applies && steps.extra.status === 'done' ? { actorId: x.actorId, name: x.name, amount: x.amount } : null,
  };
  const anything = (proofs.goods ?? []).length > 0 || committed.eb.length > 0 || !!committed.hours || (i?.have ?? 0) > 0 || !!mark.item || (x?.have ?? 0) > 0 || !!mark.extra;
  return { steps, done: list('done'), outstanding: list('outstanding'), uncertain: list('uncertain'), committed, anything };
}

/**
 * What an automatic refund would do. It reverses exactly what is confirmed on each character (the per-order
 * net wallet change, the hours charged unless the GM decided they stay spent), never more, and only when the merchandise is confirmed not delivered.
 * Returns { ok, blocked: [reasons], adjust: [{ kind: 'eb' | 'hours', actorId, amount }], short: [{ actorId, by }], nothing }.
 */
export function refundPlan(order, a, proofs) {
  if (proofs.buy) return resetPlan(proofs);
  const blocked = [];
  if (a.steps.item.status === 'done') blocked.push('The merchandise was delivered. A refund never takes an item back: resume to finish the receipt, or resolve manually.');
  if (a.steps.item.status === 'uncertain') blocked.push(`Delivery is uncertain. ${a.steps.item.text}`);
  if (a.steps.extra.status === 'done') blocked.push('The Fixer already has the extra unit. A refund never takes an item back: resume to finish the receipt, or resolve manually.');
  if (a.steps.extra.status === 'uncertain') blocked.push(a.steps.extra.text);
  if (a.steps.wallet.status === 'uncertain') blocked.push(a.steps.wallet.text);
  if (a.steps.time.status === 'uncertain') blocked.push(a.steps.time.text);
  const adjust = [];
  for (const x of proofs.wallets ?? []) if (x.paid !== null && x.refunded === null && x.paid !== 0) adjust.push({ kind: 'eb', actorId: x.actorId, amount: -x.paid });
  const h = a.committed.hours;
  if (h && h.refunded === null && h.hours > 0 && !order.keepHours) adjust.push({ kind: 'hours', actorId: h.actorId, amount: h.hours });
  const short = [];
  for (const adj of adjust) {
    if (adj.kind !== 'eb' || adj.amount >= 0) continue;
    const wealth = (proofs.wallets ?? []).find((x) => x.actorId === adj.actorId)?.wealth ?? 0;
    if (wealth + adj.amount < 0) short.push({ actorId: adj.actorId, by: -(wealth + adj.amount), needs: -adj.amount });
  }
  return { ok: !blocked.length && !short.length, blocked, adjust, short, nothing: !adjust.length };
}

/**
 * A deal track is taken back as a whole: every payment, the hours, and the goods wherever they are now. Goods that are gone (sold,
 * used, stacked with others) cannot be taken; that is said, not guessed. Something loaded or built into them stops it first.
 */
function resetPlan(proofs) {
  const adjust = [], blocked = [], short = [], sums = new Map();
  for (const x of proofs.tied ?? []) blocked.push(x.unsure ? `Some of these goods are not where this deal left them, and ${x.name}${x.who ? ` (${x.line} for ${x.who})` : ''} may be one of them. Its old record doesn't say. Nothing is given back by itself: settle it at the table.` : `${x.name} from this deal went on into another deal${x.who ? ` (${x.line} for ${x.who})` : ''}. Undo that one first, or settle it at the table.`);
  for (const x of [...(proofs.buys ?? [proofs.buy]), ...(proofs.wallets ?? [])]) {
    if (x.paid === null || x.paid === 0 || x.refunded !== null) continue;
    if (!x.exists) { blocked.push('A character in this deal no longer exists.'); continue; }
    adjust.push({ kind: 'eb', actorId: x.actorId, amount: -x.paid, key: x.key }); sums.set(x.actorId, { sum: (sums.get(x.actorId)?.sum ?? 0) - x.paid, wealth: x.wealth });
  }
  for (const [actorId, { sum, wealth }] of sums) if (sum < 0 && wealth + sum < 0) short.push({ actorId, by: -(wealth + sum), needs: -sum });
  for (const g of proofs.goods ?? []) if (g.stuck) blocked.push(`${g.name} has something loaded or built in. Take that out first.`); else adjust.push({ kind: 'goods', actorId: g.actorId, ids: g.ids, name: g.name, amount: g.amount, ...(g.recall ? { recall: true, ...(g.gift ? { gift: true } : {}), ...(g.own ? { own: true } : {}) } : {}), ...(g.third ? { third: true } : {}), ...(g.back ? { back: true, gift: !!g.gift, place: g.place, ...(g.from ? { from: g.from } : {}), ...(g.stays ? { stays: true } : {}) } : {}) });
  for (const t of proofs.times ?? [proofs.time]) {
    const hours = t?.applies ? t.charged ?? (t.spendDays ? t.spendDays * DAY_HOURS : null) : null;
    if (hours && t.refunded === null) adjust.push({ kind: 'hours', actorId: t.actorId, amount: hours, ...(t.key ? { key: t.key } : {}) });
  }
  return { ok: !blocked.length && !short.length, blocked, adjust, short, nothing: !adjust.length };
}

/** Has anything already been given back for this order? Judged from the characters' own marks. */
export const compensated = (proofs) => (proofs.time?.refunded ?? null) !== null || (proofs.times ?? []).some((x) => x.refunded !== null) || (proofs.buys ?? []).some((x) => x.refunded !== null) || (proofs.buy?.refunded ?? null) !== null || (proofs.wallets ?? []).some((x) => (x.refunded ?? null) !== null);
/**
 * May a refund request be withdrawn (back to "Paused for review")? Only with positive proof that nothing was given
 * back, nothing has been started and no outcome is uncertain. Everything else stays with reconciliation.
 * This is the evidence half. The other half is the gate (orders.js, `rgate`): the executor must win the same
 * single-use record to begin a refund, so a withdrawal and a refund can never both go through.
 */
export function withdrawal(order, a, proofs) {
  const reasons = [];
  if (!order.compensating || !order.claim?.plan) reasons.push('There is no refund request to withdraw.');
  if (order.began || Object.keys(order.rsteps ?? {}).length) reasons.push('The refund has already begun.');
  else if (compensated(proofs)) reasons.push('Something was already given back for this order.');
  if (a.uncertain.length) reasons.push(`An outcome is uncertain. ${a.uncertain.map((s) => `${STEP_NAME[s]}: ${a.steps[s].text}`).join(' ')}`);
  return { ok: !reasons.length, reasons };
}

/** A fingerprint of everything a GM was shown. If it differs when they confirm, they are shown the new state first. */
export const signature = (order, a) => JSON.stringify([order.state, order.attempt, order.resumes, order.reviews, order.decisions, !!order.compensating, !!order.began, order.paused?.kind ?? null,
  STEPS.map((s) => [!!order.steps?.[s], a.steps[s].status, !!a.steps[s].partial]), a.committed.eb.map((e) => [e.actorId, e.delta, e.refunded]), a.committed.hours && [a.committed.hours.hours, a.committed.hours.refunded], a.committed.items?.have ?? null, a.committed.extra?.amount ?? null]);
