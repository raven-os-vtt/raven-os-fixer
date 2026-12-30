/**
 * core/orders.js (pure). An order is the result of replaying its events in time order.
 *
 * Every event is written by exactly one party into a record only that party can write:
 *   customer:  request · accept · decline · cancel · receive (their side of a Hand Off, 0.8.0)
 *   fixer:     revise · fulfil · refuse · take (an NPC offer accepted) · haggle (one attempt per side, 0.5.6)
 *              give (the Fixer's side of a Hand Off, 0.8.0)
 *              contact (went looking for a merchant, 0.7.0: not part of any order, see core/merchants.js)
 *   executor:  settling · step · pause · resume · released · returned · settled · hold · wait   (GM ledger, written automatically)
 *              rgate · rstep · refunded · reconcile   (recovery: refund gate, compensation steps, its receipt, "this needs a GM")
 *   GM:        approve · reject · close · review · decide · ack · gmnote · npcoffer
 *              stand (accepts a Hand Off for someone) · keep (holds one, or lets it go)   (GM ledger, written only by an explicit GM click)
 *
 * Recovery (0.4.0). A live settlement that has started can be taken out of automatic processing by a GM:
 *   review   -> "Paused for review": nothing continues by itself, players cannot cancel, it stays in the GM queue.
 *   decide   -> the GM's chosen path, written BEFORE anything is done about it:
 *               resume  back to Settling, carried on at once from the first step that is not done;
 *               refund  "Refunding": the executor reverses what was confirmed, then writes `refunded`;
 *               manual  "Manually resolved": closed on purpose with its consequences kept, with the GM's explanation.
 *   reconcile-> "Awaiting reconciliation": the executor could not finish safely (uncertain outcome, a refund that
 *               cannot be paid). Stays in the GM queue until a GM decides again.
 * Once a refund has been chosen, an ordinary resume is no longer accepted. Step records that arrive after a
 * pause are still counted: they are evidence of what really happened.
 *   rgate    -> one record per refund round, which the server accepts once. The executor must win it ("begin")
 *               before it gives anything back; a GM must win the same record ("withdraw") to take the request back.
 *               So exactly one of the two happens, whichever client or stale worker tries.
 * Private GM notes (`gmnote`) are never put on an order at all: store.js reads them for GMs only.
 *
 * Players own their outbox, so they can edit or delete their own records at any time. From the claim on, the ledger
 * is what counts: the claim carries the terms it was made on, and an order whose player records change afterwards
 * keeps its claim and its evidence ("tampered") and waits for a GM. It can be refunded or resolved, not resumed.
 * NPC offers (0.5.5). A GM posts one offer for one Fixer (`npcoffer`): who is asking, the item, one payment for the goods,
 * how it changes hands, an optional delivery bonus and special notes. There is no customer player, wallet or sheet:
 *   npcoffer -> "Offer" -> take -> "Accepted" (nothing moves) -> fulfil (with the handoff chosen) -> Ready -> settled as usual.
 * The Fixer may turn it down, and the GM may withdraw it, until it is claimed. The bonus is a number of its own, for
 * whatever the notes ask for; the Fixer says at the handover whether that was met (0.5.5 paid it for a delivery only, and
 * offers written then keep that). Notes are text for people: nothing is ever read out of them.
 * An offer keeps the item price it was written with, so what the Fixer agreed to is what he pays.
 *
 * Haggle (0.5.6): one attempt with the client while the offer is open, one with the supplier before the goods are sourced
 * (crew orders too). The record holds both totals; what it changes is worked out here and in settlement.js. The work hours
 * are charged by the executor, won or lost, whatever becomes of the order.
 *
 * Source (0.7.0): the fulfil record says where the goods come from (core/source.js). When that is no longer possible, such as
 * a last unit someone else got first, the executor writes `returned`: the order is back with the Fixer, nothing was spent,
 * and he sends it again under a new number (fulfilRev), because a record is never changed.
 *
 * Hand Off (0.8.0). Once the Fixer has sourced the goods, only his hours are spent. The order then waits, claimed, until every
 * side named in the claim's plan has accepted ("receive", "give", or a GM's "stand" for either, or for the NPC he plays).
 * Money, goods and the Fixer's extra unit move together after that. The sides may accept in any order and at any time.
 * A GM can hold it ("keep"), before or while it waits, and can call the deal off: nothing has been paid yet, so there is
 * only the time to give back, or not ("decide" with keepHours).
 *
 * On its way (0.11.0). Goods that have to come from somewhere arrive on a campaign date (`eta`, core/transit.js), written once by
 * the executor and moved by a GM. Until then nothing changes hands: a live order waits after the Fixer's hours are spent, a
 * preview waits while Ready. A GM may bring it in now, delay it with a word about why, or stop it.
 *
 * The deal track (0.13.0, core/deal.js). A live deal through a Fixer whose claim says so (`plan.track`): he pays the dealer himself ("buy"),
 * has the goods, says the order is ready ("give"), and only then can the buyer pay ("receive"). The rules above about calling off
 * and holding are for orders claimed before that.
 *
 * Delivery (0.16.0, core/delivery.js). The fulfil record of an NPC's job carries the Fixer's own rate (`rate`); it is part of the total, and
 * a GM may change what the client pays for it until they pay (`fee`, 0.16 only; since 0.17.0 that is settled when they meet).
 *
 * His own goods (0.22.0, foundry/own.js). The claim's plan says which items (`own`). What an NPC takes is written down first (`gave`), so a reset
 * can bring back that very item.
 *
 * Meeting the client (0.17.0). Every NPC's job on the track ends with a GM's click: the Fixer goes to meet them (`give`), and a GM pays what
 * is asked (`stand`), offers less (`bid`), or makes trouble (`meet`). Less takes the Fixer's yes (`fine`), or he keeps the goods (`walk`).
 *
 * Requisition, part, purchase, handover (0.24.0, core/requisition.js). An order is one of each, and the claim says so (`plan.job`). A Haggle with a supplier
 * is about the goods that were on the list at the roll (`covers`): added later costs the list price. The client's own Haggle ends when the Fixer sends
 * the job off, also when he fills it with something he has.
 *
 * Several things on one requisition (0.25.0, core/job.js). The list is one order: one client, one total, one meeting. Every purchase it takes is replayed by the rules
 * in this file as an order between the Fixer and a dealer (`of`), with its own hours, arrival, dealer and payment. Its own records are other words
 * (`listrequest`, `npclist`, `lock`, `unlock`), so a browser with an older version sees nothing rather than half of it.
 *
 * "Awaiting authority" is not a stored state: it is a Ready order while no executor is connected, and it
 * settles by itself when one connects. "Awaiting GM approval" IS a stored state and stays until a GM decides.
 * The Foundry adapter supplies, for each event: author (server-stamped user id), time (server-stamped),
 * edited (changed after it was written) and role ('customer' | 'fixer' | 'executor', from which record it sits in).
 * Nothing here moves money. A click is an authorization; only the executor settles.
 */
import { readAttempt, readCovers, oldTerms, saleAfter, saleAfterOld, validOpponent, dealOf, extraOpen, triedWith } from './haggle.js';
import { supplierOf, liveDrop, dropGiven } from './requisition.js';
import { freeLots, openUnits, canParts } from './job.js';
import { readSource } from './source.js';
import { readRate, rateFee } from './delivery.js';
import { dealerPrice, atDealer, onHim, canEnd, verdict, playing, mayMove, mayBid } from './deal.js';

export const STATE = Object.freeze({
  REQUESTED: 'requested', ACCEPTED: 'accepted', REVISED: 'revised', READY: 'ready', SETTLING: 'settling', DELIVERED: 'delivered',
  APPROVAL: 'approval', DECLINED: 'declined', CANCELLED: 'cancelled', ATTENTION: 'attention',
  REVIEW: 'review', RECONCILE: 'reconcile', REFUNDING: 'refunding', REFUNDED: 'refunded', RESOLVED: 'resolved', ENDED: 'ended',
});
export const STATE_LABEL = Object.freeze({
  requested: 'Requested', accepted: 'Accepted', revised: 'Revised offer pending', ready: 'Ready', settling: 'Settling', delivered: 'Fulfilled',
  approval: 'Awaiting GM approval', declined: 'Declined', cancelled: 'Cancelled before commitment', attention: 'Needs attention',
  review: 'Paused for review', reconcile: 'Awaiting reconciliation', refunding: 'Refunding', refunded: 'Refunded', resolved: 'Manually resolved', ended: 'Deal off',
});
/** States in which a GM chooses how a started settlement ends. */
export const RECOVERY = new Set([STATE.REVIEW, STATE.RECONCILE]);
export const CHOICES = Object.freeze(['resume', 'refund', 'manual']);
const OPEN = new Set([STATE.REQUESTED, STATE.ACCEPTED, STATE.REVISED, STATE.READY, STATE.APPROVAL]);
const CUSTOMER = new Set(['request', 'accept', 'decline', 'cancel', 'receive']);
const EITHER = new Set(['out']);
const FIXER = new Set(['revise', 'fulfil', 'refuse', 'take', 'haggle', 'give', 'buy', 'walk', 'fine']);
const EXECUTOR = new Set(['settling', 'settled', 'hold', 'approve', 'reject', 'close', 'wait', 'released', 'returned', 'step', 'resume', 'pause', 'review', 'decide', 'rgate', 'rstep', 'refunded', 'reconcile', 'ack', 'stand', 'keep', 'eta', 'asks', 'dealer', 'meet', 'gate', 'ended', 'undo', 'fee', 'bid', 'answer', 'gave', 'nobuy']);
/**
 * Why an order is not settling yet. `gm: true` kinds need a GM to change something; the others clear by themselves.
 * A wait may carry `private: { actorId, text }`: detail for that character's player only (a shortfall, never shown to the other side).
 */
export const WAIT = Object.freeze({
  parts: { label: 'Getting it together', gm: false }, found: { label: 'The dealer has it', gm: false }, dealer: { label: 'With the dealer', gm: true }, goods: { label: 'The goods are gone', gm: false },
  handoff: { label: 'Ready for Hand Off', gm: false }, transit: { label: 'On its way', gm: false }, downtime: { label: 'Awaiting downtime', gm: false }, combat: { label: 'Held: in combat', gm: false },
  'funds-customer': { label: 'Awaiting customer funds', gm: false }, 'funds-fixer': { label: 'Awaiting Fixer funds', gm: false },
  identity: { label: 'On hold: character not confirmed', gm: true },
  'downtime-setup': { label: 'Awaiting GM: downtime not set up', gm: true }, 'live-off': { label: 'Awaiting GM: live settlement is off', gm: true },
});
const waitOf = (e) => (WAIT[e.kind] ? { kind: e.kind, reason: e.reason || WAIT[e.kind].label, private: e.private ?? null } : null);
export const STEP_LABEL = Object.freeze({ time: 'work hours spent', buy: 'dealer paid', stock: 'goods with the Fixer', wallet: 'payment made', item: 'item delivered', extra: 'extra unit received' });
export const stepsDone = (o) => ['time', 'buy', 'stock', 'wallet', 'item', 'extra'].filter((s) => o.steps?.[s]).map((s) => STEP_LABEL[s]);
/** Who can be asked to accept a Hand Off. An NPC's side is the GM's. */
export const HAND_SIDES = Object.freeze(['fixer', 'customer', 'npc']);
/** The sides that still have to accept. */
export const handsLeft = (o) => o.sides.filter((s) => !o.hands[s]);
/** Everyone accepted and no GM is holding it: money and goods may move. */
export const handedOver = (o) => !handsLeft(o).length && !o.kept;
/** Sourced, claimed and nothing paid yet: the stretch in which a deal can still be accepted, held or called off. */
export const inHand = (o) => o.state === STATE.SETTLING && !!o.claim?.live && o.sides.length > 0 && !o.steps.wallet;
/** Its goods have not arrived yet: a live order whose hours are spent, or a preview that is Ready. */
export const inTransit = (o) => (o.state === STATE.SETTLING && o.paused?.kind === 'transit') || (o.state === STATE.READY && o.waiting?.kind === 'transit');
/** The goods are there and wait for the sides to accept. */
export const atHand = (o) => inHand(o) && !!o.paused && (o.track ? onHim(o) : o.paused.kind !== 'transit');
/** May a GM hold this deal? Also before the goods are there, and an NPC job that would run by itself: holding it gives it a Hand Off. */
const canKeep = (o) => (o.of || o.parts ? false : o.track && (o.npc || o.gates.wallet) ? false : OPEN.has(o.state) ? o.live && !!o.fixerActorId && o.fixerActorId !== o.customerActorId : inHand(o));
const whole = (n) => Number.isSafeInteger(n) && n >= 0;

export function validRequest(e) {
  const l = e?.line;
  return !!(e?.orderId && e.customerActorId && l?.uuid && whole(l.unitPrice) && Number.isSafeInteger(l.qty) && l.qty >= 1
    && whole(e.total) && e.total === l.unitPrice * l.qty && (e.fixerActorId ? !!e.fixerUserId : e.routeId === 'retail'));
}

/** How the goods can change hands. 'either' leaves the choice to the Fixer. */
export const HANDOFFS = Object.freeze(['collection', 'delivery', 'either']);
export const handoffsOf = (npc) => (npc?.handoff === 'either' ? ['collection', 'delivery'] : HANDOFFS.includes(npc?.handoff) ? [npc.handoff] : []);
/** What the NPC pays for the goods: the offer, or what a won Haggle made of it, and what they agreed to on top since (`raise`, 0.18.0). */
export const goodsPay = (order) => order.goodsLeft ?? haggledPay(order) + (order.raise ?? 0); // `goodsLeft`: something was taken off the list since (core/job.js)
/** The same without the raise: what the Haggle itself came to. */
export function haggledPay(order) {
  const h = order.haggle?.sale, offer = order.authorizedTotal; if (!h?.won) return offer;
  return h.onOffer ? saleAfter(offer, h.rank) : saleAfterOld(offer, order.line.unitPrice * order.line.qty, h.rank);
}
/** The bonus, once: when the Fixer says the special condition was met. (Offers from 0.5.5 pay it for a delivery.) */
export const bonusFor = (npc, handoff, met = false) => ((npc.condition ? met === true : handoff === 'delivery') ? npc.bonus : 0);
/** What the NPC pays in all. `fee`: what the Fixer gets for bringing it; it counts for a delivery only (core/delivery.js). */
export const npcTotal = (order, handoff, met = false, fee = order.fee?.total ?? 0) => goodsPay(order) + bonusFor(order.npc, handoff, met) + (handoff === 'delivery' ? fee : 0);
/** What the client's money is for, as it stands: { goods, bonus, fee }. A client who pays less than was asked saves on the delivery first. */
export function payParts(o) {
  const all = o.charge ?? o.authorizedTotal, base = npcTotal(o, o.handoff, o.met, 0), fee = Math.max(0, all - base), bonus = Math.min(bonusFor(o.npc, o.handoff, o.met), all - fee);
  return { goods: all - fee - bonus, bonus, fee };
}
/** What this Fixer's own rate comes to for this job. */
export const feeFor = (order, rate) => rateFee(rate, goodsPay(order));
/** Did a GM's word on the delivery (0.16) still count? Only read from old records: since 0.17.0 it is settled at the meeting. */
export const canFee = (o) => !!o.npc && !!o.track && !!o.fee && o.state === STATE.SETTLING && !o.steps.wallet && !o.gates.wallet && !o.hands.npc;
export function validOffer(e) {
  const l = e?.line, n = e?.npc;
  return !!(e?.orderId && e.fixerActorId && e.fixerUserId && l?.uuid && whole(l.unitPrice) && Number.isSafeInteger(l.qty) && l.qty >= 1 && whole(e.total)
    && String(n?.name ?? '').trim() && HANDOFFS.includes(n.handoff) && whole(n.bonus) && Number.isSafeInteger(e.total + n.bonus) && (n.condition || n.handoff !== 'collection' || n.bonus === 0)
    && (n.opponent === undefined || validOpponent(n.opponent)));
}

/** The number a fulfil record needs right now: the terms it is for, and how often the order came back to the Fixer. */
export const fulfilRev = (o) => (o.npc ? 0 : o.authorizedRev) + 10000 * (o.returns ?? 0);
export { foldAll } from './job.js';
export const inOrder = (events) => [...events].sort((a, b) => (a.time - b.time) || String(a.type).localeCompare(String(b.type)));
/** Replay one order's events. Returns null when there is no valid request. */
export function foldOrder(events) { const r = replay(inOrder(events)); if (!r) return null; for (const e of r.rest) r.take(e); return r.o; }
/** The replay of one order, record by record: { o, rest, take }. A list (core/job.js) runs one for itself and one for each purchase, side by side in time. */
export function replay(sorted) {
  const found = sorted.find((e) => (e.type === 'request' && e.role === 'customer') || (e.type === 'npcoffer' && e.role === 'executor'));
  const req = found ?? fromClaim(sorted);
  if (!req) return null;
  const notes = [], npc = req.npc && req.type === 'npcoffer' ? { ...req.npc } : null;
  const o = {
    id: req.orderId, v: req.v ?? 1, created: req.time,
    customerUserId: npc ? null : req.author, customerActorId: npc ? null : req.customerActorId, npc, raise: 0, handoff: null, met: false, fee: null, fees: 0, haggle: { sale: null, buy: null }, tries: {}, deal: 'off', // an NPC has no player and no sheet
    source: null, sourcedAt: null, returns: 0, returned: null, sides: [], hands: {}, kept: null, keeps: 0, eta: null, etas: 0, keepHours: false, calledOff: false,
    fixerUserId: req.fixerUserId ?? null, fixerActorId: req.fixerActorId ?? null, routeId: req.routeId,
    line: { ...req.line }, delivery: req.delivery ?? { kind: 'inventory' },
    originalTotal: req.total, authorizedTotal: req.total, authorizedRev: 0, lastRev: 0,
    pending: null, charge: null, state: STATE.REQUESTED, reason: null, result: null, notes, updated: req.time,
    approved: !!npc, held: null, // the GM wrote the offer: a restricted item needs no second yes
    live: req.live === true, waiting: null, attempt: 0, steps: {}, resumes: 0, claim: null, paused: null, releasedKind: null,
    reviews: 0, decisions: 0, review: null, path: null, compensating: false, rsteps: {}, refund: null, reconcile: null, resolution: null, legacyCommitted: null, acked: false,
    began: false, withdrawn: null, tampered: false,
    bid: null, bids: 0, asked: null, track: null, ask: null, asks: 0, buy: null, dealer: null, dealers: 0, meet: null, meets: 0, talk: [], trouble: null, took: false, out: { customer: false, fixer: false }, gates: {}, undos: 0, undone: false, refused: null, foundAt: null, ended: null, gave: null, noExtra: false,
  };
  const attention = (why) => { o.state = STATE.ATTENTION; o.reason = why; };
  const tampered = (why) => { o.tampered = true; attention(why); };
  const trackFrom = (e) => { o.track = e.live && e.plan?.track ? { dealer: !!e.plan.dealer, list: e.plan.list } : null; o.gates = {}; };
  /** On the track an NPC's side is always a GM's (0.17.0), also for a deal that was claimed before that. */
  const sidesFrom = (e) => { o.sides = [...(e.plan?.handoff ?? [])]; if (o.track && e.plan?.npc && !o.sides.includes('npc')) o.sides.push('npc'); };
  const takeClaim = (e) => { trackFrom(e); sidesFrom(e); o.hands = {}; o.claim = { live: e.live === true, plan: e.plan ?? null }; o.attempt = e.rev ?? 0; o.steps = {}; o.claimedBy = e.author; o.claimedAt = e.time; if (e.terms) o.charge = e.terms.charge ?? o.charge;
    // A request edited afterwards must not change what anyone is shown either: put back the terms the settlement was made on.
    if (e.terms && req.edited) { const { customerActorId, fixerActorId, fixerUserId, routeId, line, delivery, total } = e.terms; Object.assign(o, { customerActorId, fixerActorId, fixerUserId, routeId, line: { ...line }, delivery, authorizedTotal: total }); if (e.terms.npc) o.npc = { ...e.terms.npc }; }
    if (e.terms?.handoff) { o.handoff = e.terms.handoff; o.met = e.terms.met === true; o.fee = e.terms.fee ? { ...e.terms.fee } : null; }
    if (e.terms?.haggle) { o.haggle = { ...e.terms.haggle }; o.deal = e.terms.deal ?? 'off'; o.tries = { ...(e.terms.tries ?? o.tries) }; }
    if (e.live) o.haggle = oldTerms(o.haggle, e);
    if (e.terms?.source) o.source = readSource(e.terms.source); };
  /** The Fixer's own part of a fulfil: his hours, his source, his deal. */
  const sent = (e) => { o.charge = e.total; o.hours = e.hours ?? null; o.source = readSource(e.source); o.sourcedAt = e.time; o.returned = null; if (!o.of) o.haggle = { ...o.haggle, buy: triedWith(o, supplierOf(o.source)) ?? o.haggle.buy }; o.deal = dealOf({ ...o, deal: e.deal }); };
  let loose = null; // a claim that no longer fits the player records in front of it (one of them may have been removed)
  if (!found) tampered('The request was removed after its settlement had started.');
  else if (req.edited) tampered('The request was changed after it was sent.');
  else if (npc ? !validOffer(req) : !validRequest(req)) attention('The request is incomplete or its total does not match its price.');
  else if (!o.fixerActorId) { o.state = STATE.READY; o.charge = o.authorizedTotal; } // direct retail needs no Fixer step

  const take = (e) => {
    if (e === req) return;
    if (e.type === 'gmnote') return; // private to GMs: never part of an order
    // Player records were removed: the claim did not fit, yet the settlement really ran. Believe the ledger.
    if (loose && o.state !== STATE.SETTLING && e.role === 'executor' && !e.edited && ((e.type === 'step' && e.attempt === (loose.rev ?? 0)) || (e.type === 'settled' && e.ok))) {
      tampered('A record this settlement was based on was removed after it had started.'); takeClaim(loose); loose = null;
    }
    // Only an explicit GM decision moves an order out of the exception queue. A live settlement that was isolated
    // may still be resolved (decide), and late step records still count as evidence.
    if (o.state === STATE.ATTENTION && o.tampered && e.role === 'executor' && !e.edited) {
      if (e.type === 'settling') { takeClaim(e); return; }
      if (e.type === 'released' && o.claim && e.attempt === o.attempt && !Object.keys(o.steps).length) { o.claim = null; o.attempt += 1; return; }
      if (e.type === 'settled' && e.ok && o.claim) { o.state = STATE.DELIVERED; o.result = e.result ?? null; o.reason = null; o.updated = e.time; notes.push('A record of this order was changed or removed by its author. The settlement itself is unchanged.'); return; }
    }
    if (o.state === STATE.ATTENTION && !(o.claim?.live && (e.type === 'decide' || e.type === 'step'))) {
      if (e.type === 'close' && e.role === 'executor' && !e.edited) { o.state = STATE.CANCELLED; o.reason = e.reason || 'Closed by the GM.'; o.charge = null; o.updated = e.time; }
      return;
    }
    if (e.type === 'request' || e.type === 'npcoffer') { notes.push('Ignored a second request record.'); return; }
    const need = CUSTOMER.has(e.type) ? 'customer' : FIXER.has(e.type) ? 'fixer' : EITHER.has(e.type) ? (e.side === 'customer' ? 'customer' : 'fixer') : EXECUTOR.has(e.type) ? 'executor' : null;
    if (!need) { notes.push(`Ignored unknown record "${e.type}".`); return; }
    const rightAuthor = need === 'customer' ? e.author === o.customerUserId : need === 'fixer' ? e.author === o.fixerUserId : true;
    if ((EITHER.has(e.type) ? e.role === 'executor' : e.role !== need) || !rightAuthor) { notes.push(`Ignored "${e.type}" from someone not entitled to send it.`); return; }
    // After the claim (or once an order is over) nothing a player writes counts any more, edited or not.
    if (e.edited && need !== 'executor' && (o.claim || !(OPEN.has(o.state)))) { notes.push(`Ignored a "${e.type}" record that was changed after it was sent.`); return; }
    if (e.edited) { tampered(`A "${e.type}" record was changed after it was sent.`); if (e.type === 'settling') takeClaim(e); return; }
    o.updated = e.time;
    switch (e.type) {
      case 'cancel':
        if (OPEN.has(o.state)) { o.state = STATE.CANCELLED; o.charge = null; } else notes.push('Cancel came too late.');
        break;
      case 'refuse':
        if (OPEN.has(o.state)) { o.state = STATE.DECLINED; o.reason = e.reason || 'The Fixer turned the job down.'; o.charge = null; }
        break;
      case 'take': // the Fixer agrees to an NPC's terms. Nothing moves: the goods still have to be sourced and handed over.
        if (o.npc && o.state === STATE.REQUESTED) o.state = STATE.ACCEPTED; else notes.push('Ignored an acceptance that no longer applied.');
        break;
      case 'haggle': { // during the Negotiation (0.18.0): from the moment the job is on the desk until the sourcing starts.
        // A Haggle at the dealer is still read, for deals of before 0.18.0; nothing offers it any more.
        const h = readAttempt(e), talking = o.state === STATE.REQUESTED || (!!o.npc && o.state === STATE.ACCEPTED), open = h && (h.side === 'sale' ? !!o.npc && talking : talking || (atDealer(o) && !o.buy && o.fixerActorId));
        // One try with the client, and one with each supplier (0.25.0; before, one with whichever supplier it was).
        const them = h?.side === 'buy' ? h.merchantId ?? 'open' : null;
        if (!open || !o.fixerActorId || (them ? triedWith(o, them) : o.haggle.sale)) { notes.push('Ignored a Haggle that no longer applied.'); break; }
        o.haggle[h.side] = { ...h, ...readCovers(e, o) }; if (them) o.tries[them] = o.haggle.buy;
        break;
      }
      case 'revise': {
        if (o.npc && !(o.track && e.total > o.charge)) { notes.push('Ignored a revised price: an NPC offer is taken or left, until the goods are found.'); break; }
        if (o.track) { // the dealer wants more, or he does: the buyer is asked, and the old price stands until they say yes
          if (!canRaise(o) || !(e.rev > o.lastRev) || !whole(e.total) || e.total === o.charge) { notes.push('Ignored a new price that no longer applied.'); break; }
          o.lastRev = e.rev; o.refused = null; if (e.total < o.charge) { o.charge = e.total; o.authorizedTotal = e.total; o.pending = null; break; } // less needs no yes
          o.pending = { rev: e.rev, total: e.total, original: o.charge, delta: e.total - o.charge, reason: e.reason || '', line: null }; break;
        }
        const okLine = !e.line || (e.line.uuid && whole(e.line.unitPrice) && Number.isSafeInteger(e.line.qty) && e.line.qty >= 1);
        if (!OPEN.has(o.state) || !(e.rev > o.lastRev) || !whole(e.total) || !okLine) { notes.push('Ignored an out-of-date or invalid revised offer.'); break; }
        o.lastRev = e.rev; o.charge = null; o.state = STATE.REVISED;
        o.pending = { rev: e.rev, total: e.total, original: o.authorizedTotal, delta: e.total - o.authorizedTotal, reason: e.reason || '', line: e.line ? { ...e.line } : null };
        break;
      }
      case 'accept':
        if (o.track && o.pending && o.pending.rev === e.rev && o.state === STATE.SETTLING && !o.steps.wallet) { o.charge = o.pending.total; o.authorizedTotal = o.pending.total; o.authorizedRev = e.rev; o.pending = null; break; }
        if (o.state === STATE.REVISED && o.pending.rev === e.rev) {
          o.authorizedTotal = o.pending.total; o.authorizedRev = e.rev; if (o.pending.line) o.line = o.pending.line;
          o.pending = null; o.state = STATE.REQUESTED;
        } else notes.push('Ignored an approval of an offer that is no longer current.');
        break;
      case 'answer': // a GM, for an NPC who was asked for more (0.18.0): yes or no. A no leaves the old price.
        if (!canAnswer(o) || o.pending.rev !== e.rev || o.pending.total !== e.total) { notes.push('Ignored an answer to a price that is no longer asked.'); break; }
        if (e.yes === true) { o.raise += o.pending.total - o.charge; o.charge = o.pending.total; } else o.refused = { total: o.pending.total, at: e.time };
        o.pending = null; break;
      case 'decline':
        if (o.track && o.pending && o.pending.rev === e.rev && o.state === STATE.SETTLING) { o.refused = { total: o.pending.total, at: e.time }; o.pending = null; break; }
        if (o.state === STATE.REVISED && o.pending.rev === e.rev) { o.state = STATE.DECLINED; o.reason = 'Revised offer declined.'; o.pending = null; }
        else notes.push('Ignored a decline of an offer that is no longer current.');
        break;
      case 'fulfil':
        if (o.npc) { // accepted first, with a handoff the offer allows, for exactly what that handoff pays
          const rate = e.handoff === 'delivery' ? readRate(e.rate) : readRate(null), fee = feeFor(o, rate);
          if (o.state !== STATE.ACCEPTED || (e.rev ?? 0) !== fulfilRev(o) || !handoffsOf(o.npc).includes(e.handoff) || e.total !== npcTotal(o, e.handoff, e.met === true, fee)) { notes.push('Ignored a handover that did not match an accepted offer.'); break; }
          o.handoff = e.handoff; o.met = e.met === true && o.npc.bonus > 0; o.fee = fee > 0 ? { rate, asked: fee, total: fee, note: null } : null; sent(e); o.state = STATE.READY; break;
        }
        if (o.state === STATE.APPROVAL && o.held?.state === STATE.REQUESTED && e.rev === fulfilRev(o) && whole(e.total) && e.total <= o.authorizedTotal) {
          sent(e); o.held.state = STATE.READY; break; // the Fixer's work waits with the order; nothing moves before approval
        }
        if (o.state !== STATE.REQUESTED) { notes.push('Ignored a fulfil that did not match an open, approved order.'); break; }
        if (e.rev !== fulfilRev(o)) { notes.push('Ignored a fulfil for terms that are no longer current.'); break; }
        if (!whole(e.total) || e.total > o.authorizedTotal) { notes.push('Ignored a fulfil above the approved total.'); break; }
        sent(e); o.state = STATE.READY;
        break;
      case 'hold': // executor: this order needs an explicit GM decision before anything else happens
        if ((o.state === STATE.REQUESTED || o.state === STATE.READY) && !o.approved) { o.held = { state: o.state, reason: e.reason || 'Needs GM approval.' }; o.state = STATE.APPROVAL; o.reason = o.held.reason; }
        break;
      case 'approve':
        if (o.state === STATE.APPROVAL) { o.state = o.held.state; o.approved = true; o.approvedBy = e.author; o.reason = null; o.held = null; }
        else if (OPEN.has(o.state)) o.approved = true;
        break;
      case 'reject':
        if (OPEN.has(o.state)) { o.state = STATE.DECLINED; o.reason = e.reason || 'Not approved by the GM.'; o.charge = null; o.held = null; }
        break;
      case 'close':
        if (OPEN.has(o.state)) { o.state = STATE.CANCELLED; o.reason = e.reason || 'Closed by the GM.'; o.charge = null; }
        else if (o.state === STATE.SETTLING && o.paused) { // 0.3.x only: a GM ended a parked settlement for good. Kept readable; never reopened.
          const done = stepsDone(o);
          o.legacyCommitted = done;
          o.state = STATE.CANCELLED; o.reason = `${e.reason || 'Closed by the GM while it was waiting.'} Already done and not undone: ${done.length ? done.join(', ') : 'nothing'}.`; o.paused = null;
        }
        break;
      case 'eta': // executor, or a GM: when the goods will be there. `at` 0: they are here.
        if ((e.rev ?? 0) === o.etas && Number.isFinite(e.at) && (o.state === STATE.READY || o.state === STATE.SETTLING)) { o.etas += 1; o.eta = { from: e.from ?? o.eta?.from ?? e.at, at: e.at, note: e.note ? String(e.note) : null, byGM: e.byGM === true }; }
        else notes.push('Ignored an arrival that no longer applied.');
        break;
      case 'receive': case 'give': case 'stand': { // one side of a Hand Off, by its own player or by a GM for them
        const side = e.type === 'stand' ? e.side : e.type === 'give' ? 'fixer' : 'customer';
        const next = !o.track || (o.steps.stock && !o.pending && (side === 'fixer' || (o.hands.fixer && !(side === 'customer' && e.total !== undefined && e.total !== o.charge))));
        const fits = inHand(o) && o.paused?.kind !== 'transit' && next && o.sides.includes(side) && e.attempt === o.attempt, got = side === 'customer' && o.track && Array.isArray(e.got) && e.total === o.charge ? e.got.map((g) => ({ part: String(g?.part), qty: Number(g?.qty) })) : null; // `got`: he says he has it from hand to hand, for this amount (core/handover.js)
        if (fits && got && !o.steps.wallet && !o.gates.wallet) o.hands.customer = { ...(o.hands.customer ?? { at: e.time }), by: e.author, gm: e.type === 'stand', got }; // also when he had said yes before it went missing
        else if (fits) o.hands[side] ??= { by: e.author, gm: e.type === 'stand', at: e.time, ...(e.where ? { where: e.where } : {}) };
        else { notes.push('Ignored an acceptance of a Hand Off that no longer applied.'); break; }
        if (side === 'npc') o.kept = null; // he plays them: one click, not two
        break;
      }
      case 'keep': // GM: hold this Hand Off, or let it go on
        if (canKeep(o) && (e.rev ?? 0) === o.keeps && (e.on === true) !== !!o.kept) { o.keeps += 1; o.kept = e.on === true ? { by: e.author, at: e.time } : null; }
        else notes.push('Ignored a hold that no longer applied.');
        break;
      /* ---- the deal track ---- */
      case 'asks': // GM: the dealer's price, until the Fixer has paid it
        if (o.track?.dealer && o.state === STATE.SETTLING && !o.steps.buy && !o.buy && (e.rev ?? 0) === o.asks && whole(e.total)) { o.asks += 1; o.ask = { total: e.total, note: e.note ? String(e.note) : null }; } else notes.push('Ignored a dealer\'s price that no longer applied.');
        break;
      case 'fee': // GM: what the client pays for the delivery, until they pay
        if (canFee(o) && (e.rev ?? 0) === o.fees && whole(e.total) && e.total !== o.fee.total) { o.fees += 1; o.fee = { ...o.fee, total: e.total, note: e.note ? String(e.note) : null }; o.charge = npcTotal(o, o.handoff, o.met); } else notes.push('Ignored a delivery price that no longer applied.');
        break;
      case 'dealer': // GM: plays the dealer himself, or not after all
        if (o.track?.dealer && o.state === STATE.SETTLING && !o.steps.buy && !o.gates.buy && (e.rev ?? 0) === o.dealers && (e.on === true) !== !!o.dealer) { o.dealers += 1; o.dealer = e.on === true ? { by: e.author } : null; } else notes.push('Ignored a change of dealer that no longer applied.');
        break;
      case 'meet': { // GM, as the dealer or the client: says something, starts trouble, and how it ends
        if ((e.rev ?? 0) !== o.meets || verdict(o) || !mayMove(o, e.go, e.as)) { notes.push('Ignored a move that no longer applied.'); break; }
        o.meets += 1; o.meet = { go: e.go, note: e.note ? String(e.note) : null, at: e.time, as: e.as }; if (e.go === 'take') o.took = { note: o.meet.note };
        if (e.go === 'shit') { o.trouble = { as: e.as, at: e.time }; o.bid = null; } if (['say', 'shit'].includes(e.go)) o.talk = [...o.talk, { go: e.go, as: e.as, note: o.meet.note }].slice(-6);
        break;
      }
      case 'bid': // GM, as the client: this much and no more. The Fixer takes it, or keeps the goods.
        if (mayBid(o) && (e.rev ?? 0) === o.bids && whole(e.total) && e.total < o.charge && e.total !== o.bid?.total) { o.bids += 1; o.bid = { total: e.total, note: e.note ? String(e.note) : null, at: e.time }; o.talk = [...o.talk, { go: 'bid', as: 'client', note: o.bid.note, total: e.total }].slice(-6); }
        else notes.push('Ignored an offer that no longer applied.');
        break;
      case 'fine': // the Fixer takes what the client offers: that is both of them, so it changes hands now
        if (mayBid(o) && o.bid && e.total === o.bid.total && e.attempt === o.attempt) { o.asked = o.charge; o.charge = o.bid.total; if (o.fee) o.fee = { ...o.fee, total: payParts(o).fee, note: o.bid.note }; o.hands.npc = { by: e.author, gm: false, at: e.time }; o.kept = null; o.bid = null; }
        else notes.push('Ignored a yes to an offer that is no longer on the table.');
        break;
      case 'buy': // the Fixer pays the dealer: exactly what is asked at that moment
        if (o.lines && !o.buy && e.deal === 'extra' && e.extra) o.extraPart = String(e.extra); // which of them he takes one more of
        if (atDealer(o) && !o.buy && e.attempt === o.attempt && e.total === dealerPrice(o, e.deal === 'extra' ? 'extra' : 'off') && !(e.deal === 'extra' && o.haggle.buy?.covers && !extraOpen(o))) { o.buy = { total: e.total, deal: e.deal === 'extra' ? 'extra' : 'off', at: e.time }; o.deal = dealOf({ ...o, deal: o.buy.deal }); o.noExtra = false; }
        else notes.push('Ignored a payment for a price that is no longer current.');
        break;
      case 'nobuy': // executor: the extra one was gone when he put the money down. Nothing was paid; he won, so he chooses again without a roll
        if (o.track && o.buy && o.buy.deal === 'extra' && !o.steps.buy && !o.gates.buy && e.attempt === o.attempt) { o.buy = null; o.deal = 'off'; o.noExtra = true; }
        break;
      case 'walk': // the Fixer leaves the dealer without buying, or keeps what an NPC ordered
        if (canWalk(o)) { o.state = STATE.ENDED; o.paused = null; o.ended = { how: o.steps.stock ? 'kept' : 'walked', by: 'fixer', at: e.time }; o.reason = null; } else notes.push('Ignored a walk-out that came too late.');
        break;
      case 'out': { // one of them wants to end the deal, takes that back, or says no to the other
        const side = need, other = side === 'fixer' ? 'customer' : 'fixer';
        if (o.npc || !canEnd(o)) { notes.push('Ignored a wish to end the deal that no longer applied.'); break; }
        if (e.say === 'no') o.out[other] = false; else o.out[side] = e.say === 'yes';
        /* in the middle of trouble it is not over yet; the wish stays */ if (o.out.customer && o.out.fixer && !o.trouble) { o.state = STATE.ENDED; o.paused = null; o.pending = null; o.ended = { how: 'agreed', by: other, at: e.time }; o.reason = null; }
        break;
      }
      case 'gave': // executor: what an NPC takes with them, item by item, before it leaves the sheet
        if (o.claim?.plan?.own && !o.gave && Array.isArray(e.items)) o.gave = { items: e.items };
        break;
      case 'gate': // executor: money moves next, so nobody walks away from here on
        if (o.track && o.state === STATE.SETTLING) o.gates[e.step] = true;
        break;
      case 'ended': // executor: what the dealer or the client did ended it
        if (o.track && o.state === STATE.SETTLING) { o.state = STATE.ENDED; o.paused = null; o.ended = { how: e.how, by: e.as ?? null, at: e.time, note: e.note ?? null }; }
        break;
      case 'undo': // GM: the whole deal is taken back, whatever has happened
        if (canUndo(o) && (e.rev ?? 0) === o.undos) { o.undos += 1; o.undone = true; o.state = STATE.REFUNDING; o.compensating = true; o.path = 'refund'; o.decisions += 1; o.keepHours = false; o.paused = null; o.pending = null; o.reconcile = null; o.began = false; } else notes.push('Ignored a reset that no longer applied.');
        break;
      case 'wait': // informational: why a Ready order has not been claimed. Never moves anything.
        if (o.state === STATE.READY) o.waiting = waitOf(e);
        break;
      case 'settling': // the claim. Its payload is the plan that will be carried out, so a recovery never recomputes it.
        if (o.state === STATE.READY && (e.rev ?? 0) === o.attempt) { o.state = STATE.SETTLING; o.claimedBy = e.author; o.claimedAt = e.time; o.waiting = null; o.steps = {}; o.hands = {}; o.claim = { live: e.live === true, plan: e.plan ?? null }; if (e.live) o.haggle = oldTerms(o.haggle, e); trackFrom(e); sidesFrom(e); if (o.track && o.npc) o.kept = null; }
        else loose = e; // normally a cancel that got in first (then nothing follows)
        break;
      case 'step': // also counted while paused or isolated: a step that finished a moment after the GM's click still happened
        if ((o.state === STATE.SETTLING || RECOVERY.has(o.state) || o.state === STATE.ATTENTION || o.state === STATE.ENDED) && e.attempt === o.attempt) { o.steps[e.step] = true; if (e.step === 'stock' && o.state === STATE.SETTLING) { o.meet = null; o.trouble = null; o.talk = []; o.bid = null; } }
        break;
      case 'review': // GM: take a started live settlement out of automatic processing
        if (o.state === STATE.SETTLING && o.claim?.live && (e.rev ?? 0) === o.reviews) {
          o.state = STATE.REVIEW; o.reviews += 1; o.review = { by: e.author, at: e.time, was: o.paused }; o.paused = null; o.reason = null;
        } else notes.push('Ignored a pause for review that no longer applied.');
        break;
      case 'decide': { // GM: the chosen way out, recorded before anything is done about it
        const open = RECOVERY.has(o.state) || (o.state === STATE.ATTENTION && o.claim?.live);
        if (!open || (e.rev ?? 0) !== o.decisions || !CHOICES.includes(e.choice)) { notes.push('Ignored a GM decision that no longer applied.'); break; }
        if (e.choice === 'resume' && o.compensating) { notes.push('Ignored a resume after a refund had begun.'); break; }
        if (e.choice === 'manual' && !String(e.note ?? '').trim()) { notes.push('Ignored a manual resolution without an explanation.'); break; }
        o.decisions += 1; o.path = e.choice; o.keepHours = e.choice === 'refund' && e.keepHours === true; o.calledOff = e.choice === 'refund' && e.calledOff === true; o.reconcile = null; o.decidedBy = e.author;
        if (e.choice === 'resume' && o.tampered) { attention(o.reason ?? 'A record of this order was changed after it was sent.'); break; } // never carried on from records that changed
        o.reason = null;
        if (e.choice === 'resume') { o.state = STATE.SETTLING; o.paused = null; o.claimedAt = 0; o.result = null; } // due at once
        else if (e.choice === 'refund') { o.state = STATE.REFUNDING; o.compensating = true; }
        else { o.state = STATE.RESOLVED; o.resolution = { note: String(e.note).trim(), by: e.author, at: e.time, kept: e.kept ?? [], outstanding: e.outstanding ?? [], uncertain: e.uncertain ?? [] }; }
        break;
      }
      case 'rgate': // the refund gate: one record per round, so either the refund begins or the request is withdrawn
        if (e.go === 'begin') { o.began = true; strayCompensation(o); break; }
        if (e.go === 'withdraw' && o.compensating && !o.began && !Object.keys(o.rsteps).length && (e.rev ?? 0) === o.decisions && (o.state === STATE.REFUNDING || o.state === STATE.RECONCILE)) {
          o.state = STATE.REVIEW; o.compensating = false; o.path = null; o.reconcile = null; o.decisions += 1; o.withdrawn = { by: e.author, at: e.time };
          o.review ??= { by: e.author, at: e.time, was: null };
        } else notes.push('Ignored a withdrawal that no longer applied.');
        break;
      case 'rstep': // executor: one compensation step done. Always counted: it is evidence that something was given back.
        o.rsteps[e.step] = true; o.began = true; strayCompensation(o);
        break;
      case 'refunded': // executor: the refund's receipt
        if (o.state === STATE.REFUNDING) { o.state = STATE.REFUNDED; o.refund = { adjust: e.adjust ?? [], at: e.time }; }
        break;
      case 'reconcile': // executor: cannot finish safely; a GM has to decide
        if (o.state === STATE.REFUNDING || (o.state === STATE.SETTLING && o.claim?.live)) { o.state = STATE.RECONCILE; o.reconcile = { reason: e.reason || 'Needs a GM.', from: e.from ?? null }; o.paused = null; }
        break;
      case 'ack': // GM: an old cancelled order with resources committed has been looked at
        if (o.legacyCommitted) o.acked = true;
        break;
      case 'pause': // part-way through and something is missing (funds, a fight): parked, progress kept, carries on by itself
        if (o.state === STATE.SETTLING && e.attempt === o.attempt) { o.paused = waitOf(e); if (e.kind === 'found') o.foundAt ??= e.time; o.gates = {}; }
        break;
      case 'resume': // an executor carries on a parked settlement, or took over an interrupted one
        if (o.state === STATE.SETTLING) { o.resumes = Math.max(o.resumes, e.rev ?? 0); o.claimedAt = e.time; o.paused = null; }
        break;
      case 'released': // claimed, nothing moved, cannot proceed yet (e.g. Crew Tools refused the downtime): back to Ready
        if (o.state === STATE.SETTLING && e.attempt === o.attempt && !Object.keys(o.steps).length) { o.state = STATE.READY; o.attempt += 1; o.claim = null; o.track = null; o.gates = {}; o.sides = []; o.hands = {}; o.paused = null; o.waiting = waitOf(e); o.releasedKind = e.kind ?? null; }
        break;
      case 'returned': // nothing was claimed, and the source the Fixer chose cannot supply it (any more): his to choose again
        if (o.state === STATE.READY && o.fixerActorId && (e.rev ?? 0) === o.returns) {
          o.returns += 1; o.returned = { reason: e.reason || 'The goods are no longer there.', at: e.time }; o.state = o.npc ? STATE.ACCEPTED : STATE.REQUESTED;
          o.charge = null; o.hours = null; o.source = null; o.sourcedAt = null; o.deal = 'off'; o.waiting = null; o.handoff = null; o.met = false; o.eta = null;
        }
        break;
      case 'settled':
        if (o.state !== STATE.SETTLING) break;
        o.result = e.result ?? null;
        if (e.ok) o.state = STATE.DELIVERED;
        else if (o.claim?.live && Object.keys(o.steps).length) { o.state = STATE.RECONCILE; o.reconcile = { reason: (e.result?.problems ?? []).join(' ') || 'Settlement stopped part-way.', from: 'settle' }; o.paused = null; }
        else attention((e.result?.problems ?? []).join(' ') || 'Settlement was refused.');
        break;
    }
  };
  return { o, rest: sorted, take, tampered };
}

/** May the Fixer ask the buyer for another price? Once the goods are found, until he says the order is ready. */
export const canRaise = (o) => !!o.track && !o.of && !o.buys && !o.trouble && canEnd(o) && !o.hands.fixer && (atDealer(o) || onHim(o) || !!o.steps.buy);
/** Is an NPC asked for more, and does a GM still have to answer for them? */
export const canAnswer = (o) => !!o.npc && !!o.track && !!o.pending && o.state === STATE.SETTLING && !o.steps.wallet;
/** May the Fixer leave? From the dealer until he has paid; from an NPC's job also with the goods, until he goes to meet them, and again when they offer less than he asked. */
export const canWalk = (o) => (o.buys ? !!o.npc && canEnd(o) && o.state === STATE.SETTLING && (!o.hands.fixer || (!!o.bid && mayBid(o))) : false) || (atDealer(o) && !o.buy && !o.gates.buy) || (atDealer(o) && !!o.buy && !o.gates.buy && !!o.paused?.kind.startsWith('funds')) || (!!o.npc && !o.of && onHim(o) && !o.gates.wallet && ((!o.hands.fixer && !o.jobId) || (!!o.bid && mayBid(o))));
/** May a GM take the whole deal back? Any time after the claim, also when it is long done. */
export const canUndo = (o) => !!o.track && !o.fixed && !(o.jobId && (!o.steps.stock || (o.state === STATE.ENDED && !dropGiven(o) && o.ended?.how !== 'gone'))) && [STATE.SETTLING, STATE.ENDED, STATE.DELIVERED, STATE.REVIEW, STATE.RECONCILE].includes(o.state) && !(o.state === STATE.RECONCILE && o.compensating && !o.undone);

/** Compensation showed up on an order that was not being refunded: nothing may carry on by itself until a GM has looked. */
function strayCompensation(o) {
  if (o.state === STATE.REVIEW || o.state === STATE.SETTLING) { o.state = STATE.RECONCILE; o.compensating = true; o.paused = null; o.reconcile = { reason: 'A refund step was recorded although no refund was open. Check both wallets.', from: 'refund' }; }
  else if (o.state === STATE.RESOLVED) o.notes.push('A refund step was recorded after this order was resolved. Check both wallets.');
}
/** The terms a claim is made on, kept in the ledger with it. */
export const termsOf = (o) => ({ created: o.created, customerUserId: o.customerUserId, customerActorId: o.customerActorId, fixerUserId: o.fixerUserId, fixerActorId: o.fixerActorId, routeId: o.routeId,
  line: { ...o.line }, delivery: o.delivery, total: o.authorizedTotal, charge: o.charge, haggle: { ...o.haggle }, ...(Object.keys(o.tries ?? {}).length ? { tries: { ...o.tries } } : {}), deal: o.deal, source: o.source ? { ...o.source } : null, ...(o.npc ? { npc: { ...o.npc }, handoff: o.handoff, met: o.met, ...(o.fee ? { fee: { ...o.fee } } : {}) } : {}) });
/** The request is gone, but a live settlement was started on it: rebuild the order from the claim's own terms. */
function fromClaim(sorted) {
  const c = sorted.find((e) => e.type === 'settling' && e.role === 'executor' && e.live && e.terms);
  if (!c) return null;
  const { created, customerUserId, charge, ...t } = c.terms;
  if (t.npc) return { ...t, type: 'npcoffer', role: 'executor', orderId: c.orderId, v: 1, author: null, time: created, live: true, edited: false };
  return { ...t, type: 'request', role: 'customer', orderId: c.orderId, v: 1, author: customerUserId, time: created, live: true, edited: false };
}
/**
 * What one player may be handed of an order they are part of. The window only shows this much already; doing it here
 * as well means no player screen, receipt or `api.orders()` call can show the GM's side by accident.
 */
export function forPlayer(o, userId) {
  const own = (actorId) => (actorId === o.customerActorId && o.customerUserId === userId) || (!!actorId && actorId === o.fixerActorId && o.fixerUserId === userId);
  const wait = (w) => (w ? { ...w, private: w.private && own(w.private.actorId) ? { actorId: w.private.actorId, text: w.private.text } : null } : w);
  const isolated = o.claim?.live && (o.state === STATE.ATTENTION || o.state === STATE.RECONCILE);
  const his = o.fixerUserId === userId; // a list: the buyer knows what they asked for and how far it is, not where any of it comes from
  const list = o.buys ? { buys: his ? o.buys.map((b) => ({ ...forPlayer({ ...b, customerUserId: null }, userId), claim: b.claim ? { live: b.claim.live } : null })) : [], have: o.lines.filter((l) => { const t = o.tally?.lines.find((x) => x.id === l.id); return t ? t.want > 0 && t.there + t.out + t.given >= t.want : false; }).map((l) => l.id), ...(his ? {} : { sending: null, tally: o.tally ? { ...o.tally, money: { ...o.tally.money, committed: null } } : null }),
    drops: (o.drops ?? []).map((d) => ({ ...forPlayer(d, userId), ...(his ? {} : { units: d.units.map(({ part, qty }) => ({ part, qty })) }) })) } : {}; // what a delivery is made of says where he got it
  return { ...o, ...list, tries: his ? o.tries : {}, gave: null, exact: exactOf(o), haggle: o.fixerUserId === userId ? o.haggle : { sale: null, buy: null }, deal: o.fixerUserId === userId ? o.deal : 'off', notes: [], // what a Fixer got out of a supplier, and who that is, is his business
    ...(o.fixerUserId === userId ? {} : { noExtra: false, ask: null, buy: null, meet: null, talk: [], trouble: null, took: false, foundAt: null, ended: o.ended ? { ...o.ended, note: null } : null, track: o.track ? { dealer: o.track.dealer, list: null } : null, source: null, sourcedAt: null, returns: 0, returned: null, hours: null, keepHours: false }),
    dealer: null, kept: o.kept ? { at: o.kept.at } : null, waiting: wait(o.waiting), paused: wait(o.paused), claim: o.claim ? { live: o.claim.live } : null, review: null, withdrawn: null, decidedBy: null,
    reason: isolated ? null : o.reason, result: isolated ? null : o.result, reconcile: null,
    refund: o.refund ? { ...o.refund, adjust: o.refund.adjust.filter((x) => own(x.actorId) || (x.back && o.fixerUserId === userId)).map((x) => (x.back && o.fixerUserId !== userId ? { ...x, place: null } : x)) } : null, // where his things went back to is his business
    resolution: o.resolution ? { note: o.resolution.note, at: o.resolution.at } : null };
}

/** The very item somebody gets, when it is not a plain one from the catalogue: shown to them before they pay. Not where it lay. */
export const exactOf = (o) => { if (o.jobId) return o.exactly ?? null; if (o.buys) { const items = o.buys.filter((b) => b.state === STATE.DELIVERED).flatMap((b) => (exactOf(b)?.items ?? []).map((i) => ({ ...i, line: b.lines[0].name }))); return items.length ? { items } : null; } const l = o.source?.kind === 'own' ? o.claim?.plan?.own?.items ?? o.source.items : null; return l?.length ? { items: l.map(({ n, name, parts }) => ({ n, name, parts })) } : null; };

/** What each party may do next. The UI shows one primary action; everything else is an exception. */
export function actionsFor(order, { userId, isGM = false } = {}) {
  const mine = order.customerUserId === userId, fixer = order.fixerUserId === userId;
  const a = [], more = order.haggle.buy ? 'haggle-more' : 'haggle-buy'; // 'haggle-more': he has tried one supplier; another one is another try (D52)
  if (order.of) return buyActions(order, { fixer, isGM }); // a purchase of a list
  if (order.jobId) return dropActions(order, { mine, fixer, isGM }); // one delivery of a job in parts
  if (mine && OPEN.has(order.state) && order.state !== STATE.REVISED) a.push('cancel'); // a revised offer is accepted or declined: declining ends it
  if (mine && order.state === STATE.REVISED) a.push('accept', 'decline');
  if (order.npc) {
    const haggles = [...(order.haggle.sale ? [] : ['haggle-sale']), more]; // the Negotiation: with the client and with the dealer, before or after he says yes
    if (fixer && order.state === STATE.REQUESTED) a.push('take', 'refuse', ...haggles);
    if (fixer && order.state === STATE.ACCEPTED) a.push('handover', 'refuse', ...haggles);
    if (isGM && OPEN.has(order.state)) a.push('close'); // the GM's own offer: it can be withdrawn until it is claimed
  } else if (fixer && order.state === STATE.REQUESTED) a.push('fulfil', 'revise', 'refuse', more);
  if (fixer && order.state === STATE.REVISED) a.push('revise', 'refuse');
  if (fixer && order.state === STATE.APPROVAL && order.held?.state === STATE.REQUESTED) a.push('fulfil', 'refuse');
  if (fixer && order.state === STATE.READY && order.waiting) a.push('refuse'); // nothing is committed while it waits: the Fixer may still withdraw
  // A Hand Off: each side accepts for itself. A GM can accept for anyone, hold it, or call the deal off.
  const waits = atHand(order), coming = inTransit(order), held = inHand(order) && coming, T = order.track, left = waits ? handsLeft(order).filter((s) => !T || (s === 'fixer' && !(order.npc && order.pending)) || (order.hands.fixer && !order.pending)) : [];
  if (T) a.push(...trackActions(order, { mine, fixer, isGM }));
  if (mine && left.includes('customer')) a.push('receive');
  if (fixer && left.includes('fixer')) a.push('give');
  if (canGot(order) && (mine || isGM)) a.push(mine ? 'got' : 'stand-got');
  if (order.buys) a.push(...jobActions(order, { mine, fixer, isGM }));
  if (isGM) a.push(...left.map((s) => `stand-${s}`), ...(!T && (waits || held) ? ['calloff'] : []), ...(coming ? ['arrive', 'delay'] : []), ...(coming && order.state === STATE.READY ? ['stop'] : []), ...(canKeep(order) && !order.claim !== (waits || held) && !left.includes('npc') ? [order.kept ? 'letgo' : 'keep'] : []));
  if (isGM && order.state === STATE.APPROVAL) a.push('approve', 'reject');
  if (isGM && !a.includes('close') && ((order.state === STATE.ATTENTION && !(order.claim?.live && Object.keys(order.steps).length)) || (order.state === STATE.READY && order.waiting && WAIT[order.waiting.kind]?.gm))) a.push('close');
  // Recovery: a started live settlement is never closed outright. It is paused for review, then resolved.
  if (isGM && order.state === STATE.SETTLING && order.claim?.live && !T && !waits && !held) a.push('review');
  if (isGM && (RECOVERY.has(order.state) || (order.state === STATE.ATTENTION && order.claim?.live))) a.push('resolve');
  if (isGM && canWithdraw(order) && !order.undone) a.push('withdraw');
  if (isGM && order.state === STATE.CANCELLED && order.legacyCommitted?.length && !order.acked) a.push('ack');
  return a;
}
/** The buyer said yes, and then it could not be found any more. He can still say that it is his already, from hand to hand (the window offers it only when not one mark is left). */
const canGot = (o) => !!o.track && !o.npc && !o.of && o.state === STATE.SETTLING && !!o.steps.stock && !o.steps.wallet && !o.gates.wallet && o.paused?.kind === 'goods' && !!o.hands.customer && !o.hands.customer.got;
/** What a list has besides: taking it in parts, taking something off it, and handing over a part. */
function jobActions(o, { mine, fixer, isGM }) {
  const a = [], client = mine || isGM; // a GM answers for an NPC, and for a player who isn't here
  if (client && canParts(o)) a.push('inparts');
  if ((client || (fixer && o.parts)) && o.state === STATE.SETTLING && !o.steps.wallet && !o.hands.fixer && openUnits(o).length) a.push('cut');
  if (o.parts && o.state === STATE.SETTLING) { const d = liveDrop(o); if (fixer && !d && freeLots(o).length) a.push('deliver'); if ((fixer || isGM) && d && canTakeBack(d)) a.push('takeback'); }
  return a;
}
/** Can a delivery still be taken back, by the Fixer? Not once somebody said yes to it, and not when he is standing at the client's door. */
export const canTakeBack = (d) => d.state === STATE.READY || (d.state === STATE.SETTLING && !d.npc && !d.steps.wallet && !d.gates.wallet && !d.hands.customer);
/** One delivery: paying for it, the client at the door, and a GM's hand in it. */
function dropActions(o, { mine, fixer, isGM }) {
  const a = [], left = atHand(o) ? handsLeft(o).filter((s) => s !== 'fixer') : [];
  if (o.track) a.push(...trackActions(o, { mine, fixer, isGM })); if (mine && left.includes('customer')) a.push('receive');
  if (canGot(o) && (mine || isGM)) a.push(mine ? 'got' : 'stand-got');
  if (isGM) { a.push(...left.map((s) => `stand-${s}`)); if (RECOVERY.has(o.state) || (o.state === STATE.ATTENTION && o.claim?.live)) a.push('resolve'); if (canWithdraw(o) && !o.undone) a.push('withdraw');
    if (o.state === STATE.READY && WAIT[o.waiting?.kind]?.gm) a.push('close'); }
  return a;
}
/** What can be done about one purchase of a list. The rest is about the whole job. */
function buyActions(o, { fixer, isGM }) {
  const a = [], coming = inTransit(o); if (o.track) a.push(...trackActions(o, { mine: false, fixer, isGM }));
  if (fixer && o.state === STATE.READY && o.waiting) a.push('unlock');
  if (isGM && coming) a.push('arrive', 'delay');
  if (isGM && o.state === STATE.SETTLING && o.claim?.live && !o.track) a.push('review');
  if (isGM && (RECOVERY.has(o.state) || (o.state === STATE.ATTENTION && o.claim?.live))) a.push('resolve');
  if (isGM && canWithdraw(o) && !o.undone) a.push('withdraw');
  if (isGM && ((o.state === STATE.ATTENTION && !(o.claim?.live && Object.keys(o.steps).length)) || (o.state === STATE.READY && o.waiting && WAIT[o.waiting.kind]?.gm))) a.push('close');
  return a;
}
function trackActions(o, { mine, fixer, isGM }) {
  const a = [], can = canEnd(o), side = fixer ? 'fixer' : mine ? 'customer' : null, other = side === 'fixer' ? 'customer' : 'fixer';
  if (mine && o.pending) a.push('accept', 'decline');
  if (fixer && atDealer(o) && !o.buy) a.push('buy'); // no Haggle here since 0.18.0: that was the Negotiation
  if (fixer && o.bid && mayBid(o)) a.push('fine');
  if (fixer && canWalk(o)) a.push('walk');
  if (fixer && canRaise(o)) a.push('revise');
  if (side && can && !o.npc && !o.of && !(fixer && o.trouble) && !(fixer && canWalk(o))) a.push(...(o.out[other] ? ['out-yes', 'out-no'] : [o.out[side] ? 'out-back' : 'out-ask']));
  if (isGM) {
    if (canAnswer(o)) a.push('answer');
    if (T1(o)) a.push('asks', o.dealer ? 'undealer' : 'dealer');
    const as = playing(o); if (as && !verdict(o)) a.push(`meet-${as}`); else if (o.dealer && T1(o)) a.push('meet-say');
    if (mayBid(o)) a.push('bid');
    if (canUndo(o)) a.push('undo');
  }
  return a;
}
/** Is the dealer still a GM's to shape: his price, and who plays him? */
const T1 = (o) => o.track.dealer && o.state === STATE.SETTLING && !o.steps.buy && !o.buy && !o.gates.buy;
/** A refund was asked for and, as far as the records say, nothing has been started. The executor still has to prove it (recovery.js). */
export const canWithdraw = (o) => (o.state === STATE.REFUNDING || o.state === STATE.RECONCILE) && o.compensating && !o.began && !Object.keys(o.rsteps).length;
/** The GM exception queue: explicit approvals, anything isolated for review, and settlements that never finished. */
/** Offers the GM posted that are still open: waiting for the Fixer, or accepted and not handed over yet. */
export const openOffers = (orders) => orders.filter((o) => o.npc && OPEN.has(o.state));
export function gmQueue(orders, { now = Date.now(), stuckMs = 60000 } = {}) {
  return orders.filter((o) => o.state === STATE.APPROVAL || o.state === STATE.ATTENTION || RECOVERY.has(o.state)
    || (o.state === STATE.READY && o.waiting && WAIT[o.waiting.kind]?.gm)
    || (o.state === STATE.SETTLING && o.paused && WAIT[o.paused.kind]?.gm)
    || canAnswer(o)
    || (atHand(o) && (o.kept ? !o.track || !!o.hands.fixer : handsLeft(o).includes('npc') && (!o.track || (!!o.hands.fixer && !o.bid)))) // the client's side of a meeting, and what a GM chose to hold
    || (o.state === STATE.SETTLING && !o.paused && now - (o.claimedAt ?? 0) > stuckMs)
    || (o.state === STATE.REFUNDING && now - (o.updated ?? 0) > stuckMs)
    || (!!o.buys?.length && [STATE.REQUESTED, STATE.ACCEPTED, STATE.SETTLING].includes(o.state) && gmQueue([...o.buys, ...(o.drops ?? [])], { now, stuckMs }).length > 0)); // one of a list's purchases
}
/** Orders a 0.3.x GM closed for good after something had been spent. Listed for a look by hand; never reopened or refunded automatically. */
export const legacyCommitted = (orders) => orders.filter((o) => o.state === STATE.CANCELLED && o.legacyCommitted?.length && !o.acked);
export const canSee = (order, userId, isGM) => isGM || order.customerUserId === userId || order.fixerUserId === userId;
