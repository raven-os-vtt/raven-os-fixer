/**
 * foundry/executor.js — the one authority. Runs on GM clients only; players never settle anything.
 * It needs no GM click: it reconciles on connect, whenever a record appears, and when a wait may have cleared.
 *
 * Two kinds of settlement:
 *   preview — validates and records what WOULD happen. Reads wallets and downtime, writes neither.
 *   live    — only for orders requested as live, while live settlement is on for both characters.
 *
 * Live settlement is a fixed sequence, and every step can tell whether it has already happened:
 *   claim     ledger page with a fixed id; the server accepts it once (two GM clients, one winner).
 *             The claim stores the plan, so a recovery carries out exactly what was claimed.
 *   time      Crew Tools spend tagged with the order id, then our hours bank + a per-order mark on the actor.
 *   (Hand Off) an order whose plan names sides waits here until they have accepted (0.8.0): only the time is spent so far.
 *   wallet    one update per wallet: new balance, ledger lines and a per-order "paid" mark, written together.
 *   extra     only for a Haggle deal that has one: one more unit, for the Fixer.
 *   item      created with the order id in its flags, never merged into a stack.
 *   settled   the receipt.
 * If a client dies part-way, any GM client takes over after a delay by winning a numbered "resume" page and
 * runs the same sequence; steps already marked are skipped, never repeated. If something no longer adds up,
 * the order is isolated for the GM with a list of what did and did not happen.
 *
 * Before the claim the source of the goods is checked too (0.7.0): a last unit someone else got first, a favour already used.
 * Then nothing is claimed and the order goes back to the Fixer ("returned"). Because this is asked under the till, and sold
 * units are counted from the orders themselves, two orders can never both get the same unit.
 * Work that belongs to no order is charged here as well: the hours for making a contact (chargeContacts).
 *
 * Goods that have to come from somewhere (0.11.0) arrive on a campaign date, written once as `eta` (core/transit.js). A live order is
 * claimed and its hours are spent, then it waits there until that date; a preview waits while it is Ready.
 *
 * The deal track (0.13.0, core/deal.js) has a sequence of its own, runTrack: time, (arrival), (the dealer), buy, stock, extra, (order's ready),
 * wallet, item. Before each of its two payments it writes a `gate`: a walk-out that reached the server first wins, one that comes later is too late.
 *
 * Something he has already (0.22.0, own.js): no search, no dealer and no copy. The very item is set aside before the hours are spent, looked at
 * again right before anybody pays, and moves once. Ended or taken back, it returns to its place.
 *
 * A list (0.25.0, core/job.js): each of its purchases is carried out by the same steps as an order on the track, under its own id: claim, hours, arrival, dealer,
 * payment, goods. When all of them are done the list itself goes on from there: one meeting, one payment, everything handed over. A purchase that goes wrong stops
 * alone. The claim of the first purchase carries the client's terms, so the talking with the client ends in that same record.
 *
 * In parts (0.26.0): each delivery is carried out by the same steps as an order whose goods he has already, under its own id: the goods get its mark, the trip costs its half
 * hour, then the meeting, the payment and the handover. The list itself is done when the client has everything that was not taken off it.
 *
 * An NPC's order (0.5.5) runs the same sequence with one wallet, the Fixer's, and no item step: the NPC has no sheet.
 *
 * Everything that can run out is checked again at the last moment, while holding the till (store.js): funds,
 * downtime, combat, eligibility (both sides still playing their own characters), the item. Money or time that is not there is a wait, not a failure:
 *   before the claim, or claimed with nothing done -> the order goes back to Ready with the reason (it can still be cancelled);
 *   after an irreversible step                      -> the settlement is parked ("pause"), keeps its progress and
 *                                                      carries on by itself when the reason clears.
 * Orders are taken oldest first, so two orders after the same eurobucks or the same hours settle in that order
 * and the later one waits.
 */
import { MOD, setting, liveAllowed, leadTable, dealTrack, log, warn } from './config.js';
import { dealerPrice, verdict, mayMove } from '../core/deal.js';
import { heldOf, tiedTo, whereIs, handover, holdData, moveHeld, takeHeld, release, forClient, assign, recall } from './goods.js';
import { troubleOf, saidGot, gotOf, tellHandover, BAD } from '../core/handover.js';
import { isOwn, checkOwn, holdOwn, ownTrouble, restoreOwn, freeOwn } from './own.js';
import { HOUR, leadOf, onTheWay, etaText } from '../core/transit.js';
import { categoryOf } from '../core/prices.js';
import { STATE, RECOVERY, termsOf, canWithdraw, handedOver, inTransit, actionsFor, HAND_SIDES, payParts } from '../core/orders.js';
import { assess, refundPlan, signature, withdrawal, compensated, STEP_NAME } from '../core/recovery.js';
import { buildPlan, publicPlan, fundsShort, walletsOf, jobClaim } from '../core/settlement.js';
import { allThere, allGiven } from '../core/job.js';
import { resolveOverride } from '../core/overrides.js';
import { DAY_HOURS, DEFAULT_ACTIVITIES, spendHours, contactHours } from '../core/hours.js';
import { pendingOf, contactRev, contactId, knows, extraGone } from '../core/merchants.js';
import { attemptsOf } from '../core/haggle.js';
import { jobOf, keysOf, receiptOf, listReceipt, isList, isDrop, withAll, withBuys, linesOf, lineText, faceOf, dropPaid, dropGiven, unitsIn } from '../core/requisition.js';
import { eligibleFixers } from '../core/groups.js';
import { append, setWait, allOrders, findOrder, allEvents, provision, acquireTill, releaseTill, holdTill, learnClock, serverNow } from './store.js';
import { resolveProduct, packOf, priceTiers, products as catalogue } from './catalogue.js';
import { groups, fixerCandidates, operatorRank, identity } from './crew.js';
import { identityWait } from '../core/identity.js';
import { contacts, marketFor, merchantById, dropSearch, clearDates } from './merchants.js';
import { downtimeStatus, hoursOf, findSpend, spendDays } from './downtime.js';

/** Test hooks (GM console only): stop dead after a step, as if the client had died; shorten the takeover delay. */
export const testing = { failAfter: null, stuckMs: 30000, noBackoff: false, beforeWallet: null, beforeItem: null, failAfterRefund: null, beforeRefund: null };
class Interrupted extends Error { constructor(msg, died = false) { super(msg); this.died = died; } }
const now = serverNow; // records carry the server's time stamps
const STEP = { time: 1, wallet: 2, item: 3, extra: 4, buy: 5, stock: 6, release: 7 };
let queue = Promise.resolve(), timer = null;

export const isExecutor = () => game.user.isGM;
export const executorOnline = () => game.users.some((u) => u.active && u.isGM);
/** Who is in a fight that has begun, as one line: it changes when somebody's deals start or stop being held by one. */
export const fightersKey = () => game.combats.filter((c) => c.started).flatMap((c) => c.combatants.map((cb) => cb.actorId)).sort().join();
const inCombat = (actorId) => !!actorId && game.combats.some((c) => c.started && c.combatants.some((cb) => cb.actorId === actorId));
const eb = (n) => `${n}eb`;

async function facts(order) {
  if (order.of) return buyFacts(order);
  if (isDrop(order)) { const f = await facts({ ...order, jobId: null, line: order.lines[0], source: null }), c = handover(order); return { ...f, product: null, trouble: c.ok || (c.byHand && order.byHand) ? null : troubleOf(c) }; }
  const product = await resolveProduct(order.line.uuid);
  const cActor = game.actors.get(order.customerActorId);
  const live = order.live && liveAllowed([order.customerActorId, order.fixerActorId]);
  const customer = { exists: cActor?.type === 'character', identity: identity(order.customerUserId, order.customerActorId),
    wealth: Number(cActor?.system?.wealth?.value) || 0, inCombat: inCombat(order.customerActorId), time: cActor ? downtimeStatus(cActor) : null };
  let fixer;
  if (order.fixerActorId) {
    const fActor = game.actors.get(order.fixerActorId);
    // The GM chose the Fixer of an NPC offer; for players, membership is judged for the buying CHARACTER and the Fixer CHARACTER, not just their users.
    const ok = !!order.npc || eligibleFixers({ userId: order.customerUserId, actorId: order.customerActorId }, groups().list, fixerCandidates())
      .some((f) => f.actorId === order.fixerActorId && f.fixerUserId === order.fixerUserId);
    fixer = { exists: fActor?.type === 'character', identity: identity(order.fixerUserId, order.fixerActorId), sameGroup: ok,
      wealth: Number(fActor?.system?.wealth?.value) || 0, rank: operatorRank(fActor), inCombat: inCombat(order.fixerActorId), time: fActor ? downtimeStatus(fActor) : null };
  }
  if (order.source?.kind === 'own') await catalogue(); // checkOwn asks the catalogue what an item was made from
  return { product, customer, fixer, live, handOff: setting('handOff') !== false, track: dealTrack(), market: await marketFor(order), ...(order.source?.kind === 'own' && product ? { own: checkOwn(order, product) } : {}), overrides: setting('overrides'), tiers: await priceTiers(), options: { requireSources: setting('requireSources') } };
}

/** The same for one purchase of a list: the things on it, and the job it is for. */
async function buyFacts(buy) {
  const job = current(buy.of), products = {}; for (const l of buy.lines) products[l.id] = await resolveProduct(l.uuid);
  if (buy.source?.kind === 'own') await catalogue(); // checkOwn asks the catalogue what an item was made from
  const f = await facts({ ...job, line: buy.lines[0], source: buy.lines[0].source.kind === 'own' ? null : buy.source }), own = buy.source?.kind === 'own' && products[buy.lines[0].id] ? checkOwn({ ...buy, customerActorId: job.customerActorId, npc: job.npc }, products[buy.lines[0].id]) : null;
  return { ...f, product: null, products, job, track: true, market: await marketFor(buy), ...(own ? { own } : {}) };
}

/* ---------------- live steps (each is safe to run again) ---------------- */

async function stepTime(order, plan) {
  const t = plan.time;
  if (!t.charge) return;
  const actor = game.actors.get(t.actorId);
  if (!actor) throw new Error('The character who spends the time is missing.');
  await chargeHours(actor, keysOf(order, plan).hours, t.hours, isList(order) || isDrop(order) ? `Bringing ${order.line.name} to ${order.npc?.name ?? 'the client'}` : itemText(order));
}
/** "Assault Rifle ×2"; of a purchase, everything in it. */
const itemText = (o) => (o.lines && !isList(o) ? o.lines.map(lineText).join(', ') : o.lines ? o.line.name : `${o.line.name} ×${o.line.qty}`);
/** Spend work hours once under this key: whatever was already done for it is found again and not repeated. */
async function chargeHours(actor, key, hours, label) {
  const h = hoursOf(actor);
  if (h.tx[key] !== undefined) return; // already charged for this
  // How many whole days to draw is worked out now, from the bank as it is now: the plan fixes the hours, and other
  // orders may have drawn a day since it was made. Days come out of Crew Tools first (tagged, so they are found
  // again after an interruption); then our hours bank and the mark, together.
  const already = findSpend(actor.id, key)?.days ?? 0;
  const draw = Math.max(0, Math.ceil((hours - h.bank - already * DAY_HOURS) / DAY_HOURS - 1e-9));
  const spent = draw > 0 ? await spendDays(actor, draw, key, label) : already;
  const bank = Math.round((h.bank + spent * DAY_HOURS - hours) * 100) / 100;
  if (bank < 0) throw new Error(`The hours do not add up (bank ${h.bank}h, drew ${spent} day(s), needs ${hours}h).`);
  await actor.update({ [`flags.${MOD}.hours.bank`]: bank, [`flags.${MOD}.hours.tx.${key}`]: hours }, { render: false }); // one write: the bank and this charge's mark
}

/* ---- Haggle: its half hour is spent when it was tried, won or lost, whatever becomes of the order ---- */

/** Attempts on live orders whose work hours are not on the Fixer's books yet. */
function haggleDue(order) {
  const tries = order.live && order.fixerActorId && !order.of && !order.jobId ? attemptsOf(order) : []; if (!tries.length) return [];
  const actor = game.actors.get(order.fixerActorId); if (!actor || downtimeStatus(actor).kind === 'off') return [];
  const { tx } = hoursOf(actor); return tries.filter((t) => tx[t.key] === undefined).map((t) => t.key);
}
/** Charge them. Returns true when nothing is owed (any more); false when it has to wait for downtime. */
async function chargeHaggles(order) {
  if (!haggleDue(order).length) return true;
  if (!liveAllowed([order.fixerActorId])) return false;
  let ok = false;
  await withTill(order, async () => {
    for (const key of haggleDue(order)) {
      const actor = game.actors.get(order.fixerActorId), t = downtimeStatus(actor), hours = DEFAULT_ACTIVITIES.haggle;
      if (t.kind !== 'ok' || !spendHours({ days: t.days, bank: t.bank }, hours).ok || !(await holdTill())) return;
      try { await chargeHours(actor, key, hours, `Haggle, ${order.line.name}`); } catch (e) { warn(`haggle hours ${order.id}`, e); return; }
    }
    ok = !haggleDue(order).length;
  });
  return ok;
}

/* ---- contacts: the Fixer went looking for a merchant. Not part of any order ---- */

/** Contacts this client could finish now: the Fixer still plays the character, the merchant exists, the hours can be spent. */
const contactsDue = () => pendingOf(contacts()).filter((p) => merchantById(p.merchantId) && identity(p.userId, p.actorId).ok && (!p.live || liveAllowed([p.actorId])));
const canSpend = (actor, hours) => { const t = downtimeStatus(actor); return t.kind === 'off' || (t.kind === 'ok' && spendHours({ days: t.days, bank: t.bank }, hours).ok); };
/** When a contact will sit down with him, as things stand: { at } or null when that has not been written down yet. */
const meeting = (p) => { const e = p.eta; return e && e.time >= p.time ? e : null; };
async function setMeeting(p, at, note = null, byGM = false) {
  if (!p.eta) await clearDates(p); // left over from a search he called off
  const n = p.eta ? p.eta.n + 1 : 0, name = merchantById(p.merchantId)?.name ?? 'someone';
  return append('eta', p.id, { fixerActorId: p.actorId, merchantId: p.merchantId, live: p.live, at, from: world(), n, note, byGM }, 2 * n + contactRev(p.live), at ? `${name} will meet him ${etaText({ at }, world())}.` : `${name} meets him now.`);
}
/**
 * Charge the hours once, then wait for the campaign date on which they meet, then write down that they know each other.
 * Too few hours: it simply waits, and the Fixer can call it off.
 */
async function chargeContacts() {
  for (const p of contactsDue()) {
    const actor = game.actors.get(p.actorId), hours = contactHours(), name = merchantById(p.merchantId).name, met = meeting(p);
    if (met && onTheWay(met, world())) continue;
    const wait = Math.round(leadTable().contact * HOUR);
    /** The hours are in: either they meet now, or the date is set. */
    const next = async () => { if (!met && wait > 0) { await setMeeting(p, world() + wait); return; }
      await append('met', p.id, { fixerActorId: p.actorId, merchantId: p.merchantId, live: p.live, hours: p.live && downtimeStatus(actor).kind !== 'off' ? hours : 0 }, contactRev(p.live), `${actor.name} got to know ${name}.`); };
    if (!p.live) { await next(); continue; } // a preview spends nothing
    if (hoursOf(actor).tx[p.id] === undefined && !canSpend(actor, hours)) continue;
    await withTill({ id: p.id }, async () => {
      if (!pendingOf(contacts()).some((x) => x.id === p.id && x.live)) return; // called off, granted or finished while we waited for the till
      const paid = hoursOf(actor).tx[p.id] !== undefined;
      if ((!paid && !canSpend(actor, hours)) || !(await holdTill())) return;
      if (!paid && downtimeStatus(actor).kind !== 'off') { try { await chargeHours(actor, p.id, hours, `Contact: ${name}`); } catch (e) { warn(`contact ${p.id}`, e); return; } }
      await next();
    });
  }
}
/* ---- a GM's hand in a search for a contact ---- */
const search = (id, live) => { if (!game.user.isGM) throw new Error('Only a GM can do that.'); const p = pendingOf(contacts()).find((x) => x.id === id && x.live === live); if (!p) throw new Stale('That search is over.'); return p; };
/** GM: they meet now, or (with `at`) on another date. */
export async function gmMeet(id, live, at = null, note = '') {
  const p = search(id, live); if (!p.eta) throw new Error('He is still putting in the hours. Try again in a moment.');
  if (at !== null && !(Number.isFinite(at) && at > world())) throw new Error('Choose a time that is still to come.');
  await setMeeting(p, at === null ? 0 : Math.round(at), String(note).trim().slice(0, 200) || null, true); scheduleReconcile('meeting', 50);
}
/** GM: he finds someone else than the dice said. His hours count for the one he meets. */
export async function gmMeetOther(id, live, merchantId) {
  const p = search(id, live), m = merchantById(merchantId); if (!m) throw new Error('That merchant no longer exists.');
  if (!p.eta) throw new Error('He is still putting in the hours. Try again in a moment.');
  const other = contactId(p.actorId, m.id); if (knows(contacts().find((c) => c.id === other), live)) throw new Error('They know each other already.');
  await append('met', other, { fixerActorId: p.actorId, merchantId: m.id, live, hours: 0, instead: p.id }, contactRev(live), `${actorName(p.actorId)} got to know ${m.name} (chosen by ${game.user.name}).`);
  await dropSearch(p);
}
/** GM: nobody wants to talk. The search ends; hours already put in stay with this merchant, so a second try with them costs none. */
export async function gmNoMeet(id, live) { await dropSearch(search(id, live)); }

function walletUpdate(actor, w, key0) {
  let value = Number(actor.system?.wealth?.value) || 0;
  const lines = [...(actor.system?.wealth?.transactions ?? [])];
  for (const [delta, reason] of w.lines) {
    value += delta;
    // The balance may never dip below zero on the way: a Fixer must hold the supplier payment before the customer's money arrives.
    if (value < 0) throw new Error(`${actor.name} can no longer cover this (${eb(-value)} short).`);
    const key = delta >= 0 ? 'CPR.ledger.increaseSentence' : 'CPR.ledger.decreaseSentence';
    lines.push([game.i18n.format(key, { property: 'wealth', amount: Math.abs(delta), total: value }), reason]);
  }
  return { _id: actor.id, 'system.wealth.value': value, 'system.wealth.transactions': lines, [`flags.${MOD}.paid.${key0}`]: w.delta };
}
/** Right now, can the wallets that still have to pay for this order cover it? null, or the wait that says who is short. */
function shortNow(order, plan) {
  const unpaid = (actorId) => game.actors.get(actorId)?.flags?.[MOD]?.paid?.[keysOf(order, plan).client] === undefined;
  const wealth = (actorId) => Number(game.actors.get(actorId)?.system?.wealth?.value) || 0;
  return fundsShort({ customerActorId: order.customerActorId, fixerActorId: order.fixerActorId && unpaid(order.fixerActorId) ? order.fixerActorId : null },
    { customer: order.customerActorId && unpaid(order.customerActorId) ? wealth(order.customerActorId) : Infinity, fixer: order.fixerActorId ? wealth(order.fixerActorId) : 0 },
    { charge: plan.charge, supplierCost: plan.supplierCost });
}
/** Are both sides still playing their own characters? null, or the wait. Asked again before hours are spent and before money moves. */
function unconfirmed(order) {
  if (!order.npc) { const c = identity(order.customerUserId, order.customerActorId); if (!c.ok) return identityWait('customer', order.customerActorId, c); }
  if (!order.fixerActorId) return null;
  const f = identity(order.fixerUserId, order.fixerActorId); return f.ok ? null : identityWait('fixer', order.fixerActorId, f);
}
async function stepWallet(order, plan) {
  const updates = [], key = keysOf(order, plan).client;
  for (const w of walletsOf(plan)) {
    const actor = game.actors.get(w.actorId);
    if (!actor) throw new Error('A character in this order is missing.');
    if (actor.flags?.[MOD]?.paid?.[key] !== undefined) continue; // this wallet was already settled for this order
    updates.push(walletUpdate(actor, w, key));
  }
  if (updates.length) await Actor.updateDocuments(updates, { render: false }); // all wallets in one request, one update per sheet
}

const stepItem = (order, plan) => give(plan.deliver, 'order', order.id, 'The buyer is missing.');
/** The extra unit of a Haggle deal, into the Fixer's own inventory. Its own mark, so it is never taken for the client's goods. */
const stepExtra = (order, plan) => give(plan.extra, 'extra', order.id, 'The Fixer is missing.');
/** Put goods on a sheet once: what already carries this order's mark is not given again. */
async function give({ to, uuid, amount, dress, part = null }, mark, orderId, missing) {
  const actor = game.actors.get(to);
  if (!actor) throw new Error(missing);
  const have = actor.items.filter((i) => i.flags?.[MOD]?.[mark] === orderId && (!part || i.flags[MOD].part === part)).length;
  const doc = await fromUuid(uuid);
  if (!doc) throw new Error('The item is no longer in the catalogue.');
  const stackable = doc.system?.amount !== undefined;
  const want = stackable ? 1 : amount;
  if (have >= want) return;
  // Some, but not all, of the items are there: never top a delivery up blind. A GM reconciles it.
  if (have > 0) throw new Error(`Only ${have} of ${want} items carry this order's mark. Delivery may be partial.`);
  const data = doc.toObject(); delete data._id; data._stats = { ...(data._stats ?? {}), compendiumSource: uuid }; // where it comes from, so it is known for what it is when he uses it later
  data.flags = { ...(data.flags ?? {}), [MOD]: { [mark]: orderId, ...(part ? { part } : {}) } };
  if (stackable) data.system.amount = amount;
  if (dress) dress(data);
  // CPRsplitStack: RED must not merge this into an existing stack, or the order mark would be lost.
  await actor.createEmbeddedDocuments('Item', Array.from({ length: want - have }, () => foundry.utils.deepClone(data)), { CPRsplitStack: true });
}

/**
 * Am I still the one carrying this order? Asked right before every write, and asked of the server (holdTill), so a client
 * that stalled for a while finds out that it was relieved. A later resume by another client takes the order away too.
 */
async function stillMine(orderId, myResume) {
  if (!(await holdTill())) throw new Interrupted('the till was taken over');
  const newest = Math.max(0, ...allEvents().filter((e) => e.orderId === orderId && e.type === 'resume').map((e) => e.rev ?? 0));
  if (newest !== myResume) throw new Interrupted('another executor took over');
  if (!stillSettling(orderId)) throw new Interrupted('no longer settling (paused for review)'); // a GM's pause stops it between steps
}
/** A cancel or refusal that reached the server before our claim wins: look again after claiming, before anything moves. */
const current = (orderId) => findOrder(orderId);
const stillSettling = (orderId) => current(orderId)?.state === STATE.SETTLING;

/**
 * Under which number a receipt is written. A deal that stopped has one that says so; once a GM has let it go on it needs a number of its own, or the server refuses
 * the second and a deal that is done never says it is (up to 0.24.1).
 */
const receiptNo = (id) => { const o = current(id); return (o?.decisions ?? 0) + 1000 * (o?.closings ?? 0); }; // a job in parts can be opened again: one of its deliveries was taken back
async function runLive(order, plan, attempt, myResume) {
  if (plan.track) return runTrack(order, plan, attempt, myResume);
  const done = { ...order.steps };
  const testStop = (step) => { if (testing.failAfter === step) { testing.failAfter = null; throw new Interrupted(`test stop after ${step}`, true); } };
  const mark = async (step) => { await append('step', order.id, { step, attempt }, attempt * 10 + STEP[step], `Done: ${step}`); done[step] = true; testStop(step); };
  const any = () => Object.keys(done).some((k) => done[k]);
  // Not possible right now. Nothing done yet: hand the order back (Ready, can be cancelled). Part-way: park it with its progress.
  const notNow = async (wait) => {
    const payload = { attempt, kind: wait.wait, reason: wait.problems.join(' '), private: wait.private ?? null };
    if (any()) await append('pause', order.id, payload, myResume, `Waiting part-way: ${payload.reason}`);
    else await append('released', order.id, payload, attempt, `Released: ${payload.reason}`);
  };
  const combat = { ok: false, wait: 'combat', problems: ['The buyer is in combat. Nothing more moves until it ends.'] };
  try {
    testStop('claim');
    if (!any()) { // last look before the first irreversible step
      await stillMine(order.id, myResume);
      const who = unconfirmed(order); if (who) return await notNow(who);
      const short = shortNow(order, plan); if (short) return await notNow(short);
      if (inCombat(plan.deliver.to) && !plan.handoff) return await notNow(combat);
    }
    if (!done.time) {
      try { await stillMine(order.id, myResume); await stepTime(order, plan); }
      catch (e) {
        if (e instanceof Interrupted) throw e;
        // Crew Tools said no (short balance, reserved day, journal missing) before anything of ours moved: give the order back.
        const t = game.actors.get(plan.time.actorId), mark = keysOf(order, plan).hours, charged = t && hoursOf(t).tx[mark] !== undefined, spent = t && findSpend(t.id, mark);
        if (charged || spent) throw e;
        await append('released', order.id, { attempt, kind: 'downtime', reason: `Downtime could not be spent: ${e.message}` }, attempt, `Released: ${e.message}`);
        return;
      }
      await mark('time');
    }
    if (!done.wallet) {
      await stillMine(order.id, myResume);
      const eta = current(order.id).eta; if (onTheWay(eta, world())) return await notNow(coming(eta));
      if (plan.handoff) { // the goods are in the Fixer's hands. Nothing is paid before everyone has accepted.
        if (!handedOver(current(order.id))) return await notNow({ wait: 'handoff', problems: ['Ready for the Hand Off.'] });
        if (inCombat(plan.deliver.to) || inCombat(plan.extra?.to)) return await notNow({ ...combat, problems: ['One of them is in combat. It changes hands when that ends.'] });
      }
      if (testing.beforeWallet) { const fn = testing.beforeWallet; testing.beforeWallet = null; await fn(order); }
      // After this the buyer has paid: from there on the goods are owed, and the order finishes whoever owns the sheet by then.
      const who = unconfirmed(order); if (who) return await notNow(who);
      const short = shortNow(order, plan); if (short) return await notNow(short);
      await stepWallet(order, plan); await mark('wallet');
    }
    if (!done.item && plan.deliver.mode !== 'npc') {
      await stillMine(order.id, myResume);
      if (testing.beforeItem) { const fn = testing.beforeItem; testing.beforeItem = null; await fn(order); }
      if (inCombat(plan.deliver.to)) return await notNow(combat);
      await stepItem(order, plan); await mark('item');
    }
    if (!done.extra && plan.extra) {
      await stillMine(order.id, myResume);
      if (inCombat(plan.extra.to)) return await notNow({ ...combat, problems: ['The Fixer is in combat. The extra unit follows when it ends.'] });
      await stepExtra(order, plan); await mark('extra');
    }
    await stillMine(order.id, myResume);
    await append('settled', order.id, { ok: true, simulated: false, result: { ...publicPlan(plan), simulated: false }, gmOnly: plan }, receiptNo(order.id),
      `Settled: ${order.line.name} ×${order.line.qty}, ${eb(plan.charge)}.`);
  } catch (e) {
    if (e instanceof Interrupted) { warn(`order ${order.id}: ${e.message}`); if (e.died) throw e; return; }
    // Something no longer adds up after the claim. Isolate it for the GM with exactly what did and did not happen.
    const progress = ['time', 'wallet', ...(plan.deliver.mode === 'npc' ? [] : ['item']), ...(plan.extra ? ['extra'] : [])].map((s) => `${s}: ${done[s] ? 'done' : 'not done'}`).join(', ');
    await append('settled', order.id, { ok: false, simulated: false, result: { ok: false, simulated: false, problems: [`Settlement stopped: ${e.message}`, `Steps — ${progress}.`] } }, receiptNo(order.id), `Stopped: ${e.message} (${progress})`);
  }
}

/* ---------------- a live deal on the deal track (core/deal.js) ---------------- */

/** Who still has to be able to pay what, right now? null, or the wait. */
const shortOf = (actorId, needs, kind, reason, what) => { const has = Number(game.actors.get(actorId)?.system?.wealth?.value) || 0;
  return has >= needs ? null : { wait: kind, problems: [reason], private: { actorId, text: `You need ${eb(needs)} ${what} and are ${eb(needs - has)} short.`, gm: `needs ${eb(needs)} ${what} and is ${eb(needs - has)} short.` } }; };
const dealerShort = (o) => shortOf(o.fixerActorId, dealerPrice(o), 'funds-fixer', 'Waiting for the Fixer to have the money for the dealer.', 'to pay the dealer');
const buyerShort = (o) => (o.npc ? null : shortOf(o.customerActorId, o.charge, 'funds-customer', 'Waiting for the buyer to have the money.', 'to pay for this'));
const FIGHT = (who) => ({ wait: 'combat', problems: [`${who} is in combat. Nothing changes hands until it ends.`] });
/** What stands in the way of handing it over, counted thing by thing. null: nothing. `moved`: it was paid for, and part of it may be with the buyer already. */
const goodsTrouble = (o, x) => troubleOf(handover(o, x), saidGot(o));

/** Whose name is on the goods of a purchase: the client of its list. */
const forWhom = (b) => { const j = findOrder(b.of); return j?.npc?.name ?? (game.actors.get(j?.customerActorId)?.name ?? 'the buyer').split(' (')[0]; };
/** Can these hours be spent, or have they been already? */
const canPay = (actor, time, key) => !time.charge || (!!actor && (hoursOf(actor).tx[key] !== undefined || canSpend(actor, time.hours)));
async function runTrack(order, plan, attempt, myResume) {
  const done = { ...order.steps }, id = order.id, K = keysOf(order, plan), me = game.actors.get(order.fixerActorId);
  const testStop = (step) => { if (testing.failAfter === step) { testing.failAfter = null; throw new Interrupted(`test stop after ${step}`, true); } };
  const mark = async (step) => { await append('step', id, { step, attempt }, attempt * 10 + STEP[step], `Done: ${step}`); done[step] = true; testStop(step); };
  const wait = async (w) => { await append('pause', id, { attempt, kind: w.wait, reason: w.problems.join(' '), private: w.private ?? null }, myResume, `Waiting: ${w.problems.join(' ')}`); };
  /** Ours to go on with? Asked of the server before every write; returns the order as it is now. */
  const mine = async () => { await stillMine(id, myResume); return current(id); };
  /** Money moves next. Whoever walked out before this record wins. */
  const gate = async (step) => { await append('gate', id, { step, attempt }, myResume * 10 + STEP[step], `Goes ahead: ${step}`); if (!stillSettling(id)) throw new Interrupted('the deal was called off first'); };
  /** What an NPC takes of his own things, before it leaves the sheet. */
  let justPaid = false; const list = isList(order), drop = isDrop(order), record = (gift, from = id) => append('gave', from, gift, 0, `${order.npc?.name ?? 'The client'} takes ${gift.items.length} item${gift.items.length === 1 ? '' : 's'} of the Fixer's own.`);
  const end = (how, as, note) => append('ended', id, { how, as, note: note ?? null }, 0, `The deal is off: ${how}${note ? `. ${note}` : ''}`);
  try {
    testStop('claim');
    const undo = async () => { if (plan.own) await restoreOwn(current(id)); }; // nothing was agreed yet: it is simply his again
    if (plan.own && !done.stock) { // first of all: set it aside, so nobody else gets it
      await mine(); const why = await holdOwn(order, plan.own);
      if (why) { if (done.time) return await wait({ wait: 'goods', problems: [why] }); await append('released', id, { attempt, kind: null, reason: why }, attempt, `Released: ${why}`); return; } // the next pass gives it back to him, to choose again
      testStop('hold');
    }
    /** The half hour of a trip to the client: spent when he goes there, once for each time (0.26.0; before, with the first purchase). null: spent. Else what it waits for. */
    const travel = async () => {
      if (!canPay(me, plan.time, K.hours)) return { wait: 'downtime', problems: ['Waiting for the Fixer to have the downtime.'], private: { actorId: order.fixerActorId, text: `Bringing it to them takes ${plan.time.hours} work hours, and you don't have those.`, gm: `needs ${plan.time.hours} work hours to bring it.` } };
      await mine(); try { await stepTime(order, plan); } catch (e) { if (hoursOf(me).tx[K.hours] !== undefined || findSpend(me.id, K.hours)) throw e; return { wait: 'downtime', problems: ['Waiting for the Fixer to have the downtime.'] }; }
      await mark('time'); return null;
    };
    if (list && (await mine()).parts) { // in parts: its deliveries see to themselves (step). When the client has everything, so does the job
      const o = await mine(); if (!allGiven(o)) return await wait({ wait: 'parts', problems: ['Getting it together.'] });
      const paid = o.drops.reduce((n, d) => n + dropPaid(d), 0), went = o.drops.filter(dropGiven), n = unitsIn(linesOf(o)), of = (k) => went.reduce((x, d) => x + (d.state === STATE.DELIVERED && o.npc ? payParts(d)[k] : 0), 0);
      await append('settled', id, { ok: true, simulated: false, result: { ...publicPlan({ ...plan, charge: paid, deliver: { ...plan.deliver, amount: n, qty: n }, ...(o.npc ? { npc: { ...plan.npc, bonus: of('bonus'), fee: of('fee') } } : {}) }), deliveries: went.length, simulated: false }, gmOnly: { ...plan, charge: paid, receipt: { handovers: went.map((d) => d.id), agreed: went.reduce((x, d) => x + (d.asked ?? d.charge), 0), paid } } }, receiptNo(id), `Settled: ${itemText(o)} in ${went.length} deliver${went.length === 1 ? 'y' : 'ies'}, ${eb(paid)}.`); return;
    }
    if (drop && !done.stock) { await mine(); await assign(order); await mark('stock'); }
    if (drop && !done.time) { const w = await travel(); if (w) return await wait(w); }
    if (!done.time && !list && !drop) {
      await mine(); const who = unconfirmed(order); if (who) { await undo(); await append('released', id, { attempt, kind: who.wait, reason: who.problems.join(' '), private: who.private ?? null }, attempt, 'Released.'); return; }
      try { await stepTime(order, plan); } catch (e) {
        const t = game.actors.get(plan.time.actorId); if (t && (hoursOf(t).tx[K.hours] !== undefined || findSpend(t.id, K.hours))) throw e;
        await undo(); await append('released', id, { attempt, kind: 'downtime', reason: `Downtime could not be spent: ${e.message}` }, attempt, `Released: ${e.message}`); return;
      }
      await mark('time');
    }
    if (list && !done.stock) { // the purchases see to themselves (step); here it is only asked if that was all of them
      if (!allThere(await mine())) return await wait({ wait: 'parts', problems: ['Getting it together.'] });
      await mark('stock');
    }
    if (!done.buy && !list && !drop) {
      let o = await mine(); if (onTheWay(o.eta, world())) return await wait(coming(o.eta));
      if (plan.dealer && !o.buy) return await wait({ wait: 'found', problems: ['The dealer has it.'] });
      if (o.dealer && !verdict(o)) return await wait({ wait: 'dealer', problems: ['The dealer is counting the money.'] });
      if (verdict(o) === 'off') return await end('off', 'dealer', o.meet.note);
      const who = unconfirmed(order); if (who) return await wait(who);
      const short = o.took ? null : dealerShort(o); if (short) return await wait(short);
      if (inCombat(order.fixerActorId)) return await wait(FIGHT('The Fixer'));
      if (testing.beforeWallet) { const fn = testing.beforeWallet; testing.beforeWallet = null; await fn(order); }
      if (o.buy?.deal === 'extra' && extraGone(o, await marketFor(o))) { await append('nobuy', id, { attempt }, myResume, 'The extra one was gone from the shelf. Nothing was paid; he can take the money off instead.'); return await wait({ wait: 'found', problems: ['The dealer has it.'] }); }
      await gate('buy'); o = await mine(); const cost = o.took ? 0 : dealerPrice(o), actor = game.actors.get(order.fixerActorId);
      if (actor.flags?.[MOD]?.paid?.[K.dealer] === undefined) await Actor.updateDocuments([walletUpdate(actor, { delta: 0 - cost, lines: cost ? [[-cost, `The dealer, ${itemText(order)}`]] : [] }, K.dealer)], { render: false });
      await mark('buy');
    }
    if (!done.stock) {
      const o = await mine(); if (verdict(o) === 'rob') return await end('robbed', 'dealer', o.meet.note);
      if (order.of && !plan.own) for (const g of plan.goods) { await mine(); const line = o.lines.find((l) => l.id === g.part), one = { ...o, line, part: g.part, lines: undefined, npc: { name: forWhom(o) } }; if (whereIs(one).at === 'none') await give({ to: order.fixerActorId, uuid: g.uuid, amount: g.amount, part: g.part, dress: holdData(one) }, 'hold', id, 'The Fixer is missing.'); testStop(`stock:${g.part}`); }
      else if (!plan.own && whereIs(o).at === 'none') await give({ to: order.fixerActorId, uuid: plan.deliver.uuid, amount: plan.deliver.amount, dress: holdData(o) }, 'hold', id, 'The Fixer is missing.');
      await mark('stock');
    }
    if (!done.extra && current(id).deal === 'extra') {
      const g = order.of ? plan.goods.find((x) => x.part === current(id).extraPart) : null;
      await mine(); await give({ to: order.fixerActorId, uuid: g?.uuid ?? plan.deliver.uuid, amount: g?.unitSize ?? plan.unit.size, part: g?.part ?? null }, 'extra', id, 'The Fixer is missing.'); await mark('extra');
    }
    if (order.of) { // what he bought is his to hand over with the rest: a purchase ends here
      const o = await mine(), paid = -(me?.flags?.[MOD]?.paid?.[K.dealer] ?? 0);
      await append('settled', id, { ok: true, simulated: false, result: { ok: true, simulated: false, paid }, gmOnly: { ...plan, supplierCost: paid } }, receiptNo(id), `Bought: ${itemText(o)}, ${eb(paid)}.`); return;
    }
    if (!done.wallet) {
      let o = await mine();
      if (verdict(o) === 'off') return await end('off', 'client', o.meet.note);
      if (['rob', 'gone'].includes(verdict(o))) { await gate('wallet'); await takeHeld(o, record); return await end(verdict(o) === 'rob' ? 'robbed' : 'gone', 'client', o.meet.note); }
      if (list && !done.time && o.hands.fixer) { const w = await travel(); if (w) return await wait(w); o = await mine(); }
      if (!handedOver(o) || o.pending) return await wait({ wait: 'handoff', problems: [o.npc ? 'The goods are with the Fixer.' : 'Ready when they are.'] });
      // The money moved and the browser died before it could say so: then it is finished, and what is missing is looked at below.
      const w = whereIs(o), moved = [o.customerActorId, o.fixerActorId].some((a) => game.actors.get(a)?.flags?.[MOD]?.paid?.[K.client] !== undefined), off = moved ? null : goodsTrouble(o); if (off) return await wait({ wait: 'goods', problems: [off] });
      const who = unconfirmed(order); if (who) return await wait(who);
      const short = buyerShort(o); if (short) return await wait(short);
      if ((w.at === 'fixer' || list || drop) && !o.npc && (inCombat(order.customerActorId) || inCombat(order.fixerActorId))) return await wait(FIGHT('One of them'));
      if (testing.beforeWallet) { const fn = testing.beforeWallet; testing.beforeWallet = null; await fn(order); }
      await gate('wallet'); o = await mine();
      const late = moved ? null : goodsTrouble(o); if (late) return await wait({ wait: 'goods', problems: [late] }); // the last look: nothing is asked of anybody between this and the money
      const from = o.npc ? o.npc.name : actorName(o.customerActorId), { bonus, fee } = o.npc ? payParts(o) : { bonus: 0, fee: 0 };
      const pays = [...(o.npc ? [] : [{ actorId: o.customerActorId, delta: -o.charge, lines: [[-o.charge, `${me?.name ?? 'The Fixer'}, for ${itemText(order)}`]] }]),
        { actorId: o.fixerActorId, delta: o.charge, lines: [[o.charge - bonus - fee, `${from}, for ${itemText(order)}`], ...(fee ? [[fee, `${from}, for the delivery`]] : []), ...(bonus ? [[bonus, `Bonus from ${from}`]] : [])] }];
      const ups = pays.filter((p) => game.actors.get(p.actorId).flags?.[MOD]?.paid?.[K.client] === undefined).map((p) => walletUpdate(game.actors.get(p.actorId), p, K.client));
      if (ups.length) await Actor.updateDocuments(ups, { render: false });
      justPaid = true; await mark('wallet');
    }
    let place = null;
    if (!done.item) {
      const o = await mine(); if (testing.beforeItem) { const fn = testing.beforeItem; testing.beforeItem = null; await fn(order); }
      // Paid for, and gone in that very moment: a GM decides, and nothing is called delivered. (What an NPC took leaves no mark, so for him it is only asked in the same breath as the payment.)
      const off = !o.npc || justPaid ? goodsTrouble(o, { moved: true }) : null; if (off) throw new Error(`it was paid for, but it can't be handed over. ${off}`);
      if (o.npc) await takeHeld(o, record); else place = await moveHeld(o, plan);
      await mark('item');
    }
    const o = await mine(), sold = { ...plan, charge: o.charge, ...(o.npc ? { npc: { ...plan.npc, ...payParts(o) } } : {}) };
    await append('settled', id, { ok: true, simulated: false, result: { ...publicPlan(sold), place, simulated: false }, gmOnly: { ...sold, supplierCost: -(list ? o.buys.filter((b) => b.state !== STATE.REFUNDED).map((b) => keysOf(b).dealer) : [K.dealer]).reduce((n, k) => n + (game.actors.get(o.fixerActorId)?.flags?.[MOD]?.paid?.[k] ?? 0), 0), receipt: (drop ? (x) => ({ handover: id, job: o.jobId, units: o.units, waived: Math.max(0, x.agreed - x.paid), ...x }) : list ? (x) => listReceipt(o, plan.job, x) : (x) => receiptOf(jobOf(order, plan), x))({ agreed: o.asked ?? o.charge, paid: o.charge, ...(o.npc ? payParts(o) : {}) }) } }, receiptNo(id), `Settled: ${itemText(order)}, ${eb(o.charge)}.`);
  } catch (e) {
    if (e instanceof Interrupted) { warn(`order ${id}: ${e.message}`); if (e.died) throw e; return; }
    const progress = ['time', 'buy', 'stock', 'wallet', 'item'].map((s) => `${s}: ${done[s] ? 'done' : 'not done'}`).join(', ');
    await append('settled', id, { ok: false, simulated: false, result: { ok: false, simulated: false, problems: [`It stopped: ${e.message}`, `Steps — ${progress}.`] } }, receiptNo(id), `Stopped: ${e.message} (${progress})`);
  }
}

/* ---------------- one pass over one order ---------------- */

async function previewFinish(order) {
  let plan;
  try { plan = buildPlan(order, { ...(await facts(order)), live: false }); } catch (e) { plan = { ok: false, problems: [`Could not check this order: ${e.message}`] }; }
  if (plan.giveBack) { await append('released', order.id, { attempt: order.attempt, kind: null, reason: plan.problems.join(' ') }, order.attempt, `Released: ${plan.problems.join(' ')}`); return; } // the next pass returns it to the Fixer
  if (plan.wait) { // something ran out between the look and the claim: back to Ready, where it waits like any other order
    await append('released', order.id, { attempt: order.attempt, kind: plan.wait, reason: plan.problems.join(' '), private: plan.private ?? null }, order.attempt, `Released: ${plan.problems.join(' ')}`);
    return;
  }
  await append('settled', order.id, { ok: !!plan.ok, simulated: true, result: { ...publicPlan(plan), simulated: true }, gmOnly: plan },
    0, plan.ok ? `Settlement preview OK: ${order.line.name} ×${order.line.qty}, ${eb(plan.charge)}. Nothing was moved.` : `Settlement refused: ${plan.problems.join(' ')}`);
}

const world = () => Number(game.time?.worldTime) || 0;
const coming = (eta) => ({ wait: 'transit', problems: [`Arrives ${etaText(eta, world())}.`] });
/** Write down when the goods will be there. Once: from then on only a GM moves it. Returns the order as it is now. */
async function setArrival(order) {
  if (order.eta) return order;
  let hours = 0; try { const tiers = await priceTiers(); hours = leadOf(linesOf(order).map((l) => ({ category: categoryOf(l.unitPrice, tiers), kind: l.source?.kind })), leadTable()); } catch { /* no usable price: the plan says so */ }
  if (!(hours > 0)) return order;
  const from = world(), at = from + Math.round(hours * HOUR);
  await append('eta', order.id, { from, at }, order.etas, `${order.line.name} arrives ${etaText({ at }, from)}.`);
  return current(order.id) ?? order;
}
/** A GM can ask to see player orders above an amount first (setting `askGM`). An NPC's job is the GM's own. */
const wantsLook = (order) => { const from = setting('askGM'); return !!from && from !== 'off' && !order.npc && order.authorizedTotal > Number(from); };
/** Over, and something still carries the buyer's name or is still set aside for them. A thing of his own is set aside before it counts as "with the Fixer". */
const needsRelease = (o) => !o.steps.release && (o.steps.stock || !!o.claim?.plan?.own || !!o.buys?.some((b) => b.steps.stock || b.claim?.plan?.own));
async function step(order) {
  const owes = !(await chargeHaggles(order.of || order.jobId ? current(order.of ?? order.jobId) ?? order : order)); // before the order itself: it was spent first
  if ((order.state === STATE.REQUESTED || order.state === STATE.READY) && !order.approved) {
    const barred = linesOf(order).some((l) => resolveOverride({ uuid: l.uuid, pack: packOf(l.uuid) }, setting('overrides')).status === 'restricted');
    if (barred) { await append('hold', order.id, { reason: 'Restricted item: needs GM approval.' }, 0, `Held for GM approval: ${order.line.name}`); return; }
    if (wantsLook(order)) { await append('hold', order.id, { reason: 'The GM wants a look at this one first.' }, 0, `Held for the GM: ${order.line.name}`); return; }
  }
  if (isList(order)) { // each purchase on its own: what stops one stops no other
    for (const b of order.buys) { const job = current(order.id), b1 = findOrder(b.id); if (b1 && (b1.state === STATE.REFUNDING || [STATE.REQUESTED, STATE.ACCEPTED, STATE.SETTLING].includes(job?.state))) { try { await step(b1); } catch (e) { if (e instanceof Interrupted && e.died) throw e; warn(`purchase ${b.id}`, e); } } }
    for (const d of current(order.id)?.drops ?? []) { const job = current(order.id), d1 = findOrder(d.id); if (d1 && [STATE.SETTLING, STATE.DELIVERED].includes(job?.state) && [STATE.READY, STATE.SETTLING, STATE.ENDED, STATE.REFUNDING].includes(d1.state)) { try { await step(d1); } catch (e) { if (e instanceof Interrupted && e.died) throw e; warn(`delivery ${d.id}`, e); } } }
    order = current(order.id) ?? order;
  }
  if (order.state === STATE.READY && owes && order.live && liveAllowed([order.customerActorId, order.fixerActorId])) { // no new work on top of hours that are still owed
    if (haggleDue(order).length) await setWait(order.id, { kind: 'downtime', reason: 'Waiting for the Fixer to have the downtime.', private: { actorId: order.fixerActorId, text: `You need ${DEFAULT_ACTIVITIES.haggle} work hours for the Haggle first.`, gm: `still needs ${DEFAULT_ACTIVITIES.haggle} work hours for a Haggle.` } });
    else scheduleReconcile('haggle', 1500);
    return;
  }
  if (order.state === STATE.READY) {
    // One look without the till: most waiting orders stop here and cost nothing.
    const look = await check(order);
    if (!look) return;
    if (look.plan.giveBack && !look.f.live) { await giveBack(order, look.plan); return; }
    const attempt = order.attempt;
    // After Crew Tools refused a spend, try again later, not on every change: 5 minutes per earlier attempt.
    if (attempt > 0 && order.releasedKind === 'downtime' && now() - order.updated < Math.min(attempt, 12) * 300000 && !testing.noBackoff) return;
    if (look.plan.ok && !order.jobId) order = await setArrival(order); if (order.state !== STATE.READY) return; // what cannot be settled at all is said now, not on the day
    if (!look.f.live && onTheWay(order.eta, world())) { const c = coming(order.eta); await setWait(order.id, { kind: c.wait, reason: `Arrives ${etaText({ at: order.eta.at }, order.eta.at).split(' (')[0]}.` }); return; }
    if (!look.f.live) { // a preview moves nothing, so it needs no till
      const won = await append('settling', order.id, { live: false, simulated: true, plan: null }, attempt, `Settling ${order.line.name} ×${order.line.qty} (preview)`);
      if (!won) return; // another GM client has it
      await setWait(order.id, null);
      if (stillSettling(order.id)) await previewFinish(order);
      return;
    }
    await withTill(order, async () => {
      // The same checks again, now that nothing else can settle underneath us: this is the plan that is carried out.
      const cur = current(order.id);
      if (cur?.state !== STATE.READY || cur.attempt !== attempt) return; // it moved on while we waited for the till
      const sure = await check(cur);
      if (!sure || !sure.f.live) return;
      const { plan } = sure;
      if (plan.giveBack) { await giveBack(cur, plan); return; }
      const won = await append('settling', order.id, { live: true, simulated: false, plan: plan.ok ? plan : null, ...(cur.of ? claimOf(cur, sure.f) : cur.jobId ? {} : { terms: termsOf(cur) }) }, attempt, `Settling ${itemText(order)} (live)`);
      if (!won) return;
      await setWait(order.id, null);
      if (!stillSettling(order.id)) return; // cancelled or turned down a moment before the claim: nothing has moved
      if (!plan.ok) { await append('settled', order.id, { ok: false, simulated: false, result: { ok: false, simulated: false, problems: plan.problems } }, 0, `Settlement refused: ${plan.problems.join(' ')}`); return; }
      await runLive({ ...cur, steps: {} }, plan, attempt, 0);
    });
  } else if (order.state === STATE.ENDED) {
    // Over, and the goods are simply his: take the buyer's name off them, once.
    if (needsRelease(order) && !order.of) await withTill(order, async () => { const cur = current(order.id); if (cur?.state !== STATE.ENDED || !needsRelease(cur) || !(await holdTill())) return; await release(cur); await append('step', order.id, { step: 'release', attempt: cur.attempt }, cur.attempt * 10 + STEP.release, 'The goods are the Fixer\'s own now.'); });
  } else if (order.state === STATE.REFUNDING) {
    // The GM chose a refund. Carried out under the till, step by step; each step leaves its own mark, so an
    // interrupted refund is finished by the next pass (any GM client) and nothing is given back twice.
    await withTill(order, async () => {
      const cur = current(order.id);
      if (cur?.state === STATE.REFUNDING) await runRefund(cur);
    });
  } else if (order.state === STATE.SETTLING) {
    const stuck = order.claimedAt === 0 || ((await learnClock()) && now() - (order.claimedAt ?? 0) > testing.stuckMs);
    if (!order.claim?.live) { if (stuck) await previewFinish(order); return; } // a preview has no side effects: just complete it
    if (!order.claim.plan) return;
    if (order.paused) { if (!pauseCleared(order)) return; } // parked: carry on as soon as the reason is gone
    else if (!stuck) return;                                 // someone is on it; take over only if they went quiet
    await withTill(order, async () => {
      const fresh = current(order.id);
      if (fresh?.state !== STATE.SETTLING || fresh.resumes !== order.resumes) return;
      const n = fresh.resumes + 1;
      const won = await append('resume', order.id, { by: game.user.id }, n, fresh.paused ? `Carrying on (${n}).` : `Taking over an interrupted settlement (${n}).`);
      if (won && stillSettling(order.id)) await runLive(fresh, fresh.claim.plan, fresh.attempt, n); // a GM may have closed it a moment earlier
    });
  }
}
/** What the claim of a purchase keeps: what he locked in, and, for the first one of a list, what the client agreed to. */
const claimOf = (buy, f) => ({ of: buy.of, was: { ...termsOf(buy), lines: buy.lines }, buy: { supplier: buy.supplier, lines: buy.lines, quote: buy.quote, extra: buy.extraPart }, ...(f.job.claim ? {} : { job: jobClaim(f.job, f) }) });
/** The chosen source cannot supply this order: back to the Fixer, to choose again. Nothing was claimed, spent or paid. */
async function giveBack(order, plan) {
  if (await append('returned', order.id, { reason: plan.problems.join(' ') }, order.returns, `Back to the Fixer: ${plan.problems.join(' ')}`)) await setWait(order.id, null);
}
/** Read the facts and build the plan. Returns { f, plan } when the order can be claimed now; otherwise records why it waits and returns null. */
async function check(order) {
  const f = await facts(order);
  // An order asked for as live never quietly becomes a preview, and a preview never becomes live.
  if (order.live && !f.live) { await setWait(order.id, { kind: 'live-off', reason: 'This order was placed as a live order, and live settlement is now off for these characters.' }); return null; }
  let plan;
  try { plan = buildPlan(order, f); } catch (e) { plan = { ok: false, problems: [`Could not check this order: ${e.message}`] }; }
  if (plan.wait) { await setWait(order.id, { kind: plan.wait, reason: plan.problems.join(' '), private: plan.private ?? null }); return null; } // stays Ready; nothing moves
  if (plan.needsApproval) return null;
  return { f, plan };
}
/** Is whatever parked this settlement gone? */
function pauseCleared(order) {
  const plan = order.claim.plan;
  if (order.track) {
    const kind = order.paused.kind;
    if (kind === 'parts') return order.parts ? allGiven(order) : allThere(order);
    if (kind === 'downtime') return canPay(game.actors.get(plan.time.actorId), plan.time, order.id) && (testing.noBackoff || now() - order.updated > 300000);
    if (kind === 'transit') return !onTheWay(order.eta, world());
    if (kind === 'found') return !!order.buy;
    if (kind === 'dealer') return !order.dealer || !!verdict(order);
    if (kind === 'handoff') return (handedOver(order) && !order.pending) || !!verdict(order);
    if (kind === 'funds-fixer') return !dealerShort(order);
    if (kind === 'funds-customer') return !buyerShort(order);
    if (kind === 'goods') return order.steps.stock ? !goodsTrouble(order) : !ownTrouble(order); // before that: something of his own that could not be set aside
    if (kind === 'combat') return !inCombat(order.fixerActorId) && !inCombat(order.customerActorId);
    if (kind === 'identity') return !unconfirmed(order);
    return true;
  }
  if (order.paused.kind === 'handoff') return handedOver(order);
  if (order.paused.kind === 'transit') return !onTheWay(order.eta, world());
  if (order.paused.kind === 'combat') return !inCombat(plan.deliver.to) && !inCombat(plan.extra?.to);
  if (order.paused.kind === 'identity') return !!order.steps.wallet || !unconfirmed(order);
  if (order.paused.kind.startsWith('funds')) return !order.steps.wallet ? !shortNow(order, plan) : true;
  return true;
}
/** Run `fn` holding the till. A test stop "dies" without giving it back, exactly like a closed browser. */
async function withTill(order, fn) {
  if (!(await acquireTill(order.id, testing.stuckMs))) { scheduleReconcile('till busy', 1500); return; }
  let died = false;
  try { await fn(); } catch (e) { if (e instanceof Interrupted && e.died) died = true; else throw e; }
  finally { if (!died) await releaseTill(); }
}

export function reconcile(reason = '') {
  if (!isExecutor()) return Promise.resolve();
  queue = queue.then(async () => {
    try {
      const made = await provision();
      if (made.created) log(`set up ${made.created} record(s)`);
      if (!(await learnClock())) warn('the server clock is not known yet; interrupted settlements are left alone for now');
      try { await chargeContacts(); } catch (e) { warn('contacts', e); }
      // Oldest first: orders after the same wallet or the same hours settle in the order they were made.
      for (const order of allOrders().sort((a, b) => a.created - b.created)) { try { await step(order); } catch (e) { warn(`order ${order.id}`, e); } }
    } catch (e) { warn('reconcile', reason, e); }
  });
  return queue;
}
/**
 * Run a GM's action in the executor's own line, holding the till: no settlement or refund of this client or any other is
 * under way while it runs. Gives up (and will not run later) if its turn does not come.
 */
function exclusively(orderId, fn, waitMs = 15000) {
  let gaveUp = false, started = false;
  const mine = queue.then(async () => {
    if (gaveUp) return undefined;
    started = true;
    if (!(await acquireTill(orderId, testing.stuckMs))) throw new Stale('Another GM client is settling or refunding something right now. Nothing was changed. Try again in a moment.');
    try { return await fn(); } finally { await releaseTill(); }
  });
  queue = mine.catch(() => {});
  let limit;
  const late = new Promise((_, no) => { limit = setTimeout(() => { if (!started) { gaveUp = true; no(new Stale('The executor is still busy. Nothing was changed. Try again in a moment.')); } }, waitMs); });
  return Promise.race([mine, late]).finally(() => clearTimeout(limit));
}
/** Coalesce bursts of changes into one pass. */
export function scheduleReconcile(reason, delay = 250) {
  if (!isExecutor()) return;
  clearTimeout(timer); timer = setTimeout(() => reconcile(reason), delay);
}
/** Anything still open that a later pass could move along? (Avoids work when the world is idle.) */
/** Is something due by the campaign clock that nobody has moved along yet? */
export const arrivals = () => withBuys(allOrders()).some((o) => inTransit(o) && !onTheWay(o.eta, world())) || pendingOf(contacts()).some((p) => p.eta && !onTheWay(p.eta, world()));
/** A deal that only waits for a person: looking again changes nothing. */
const resting = (o) => !!o.track && !!o.paused && ['found', 'dealer', 'handoff', 'parts', 'downtime'].includes(o.paused.kind) && !pauseCleared(o);
export const hasOpenWork = () => withAll(allOrders()).some((o) => o.state === STATE.READY || (o.state === STATE.ENDED && !o.of && needsRelease(o)) || (o.state === STATE.SETTLING && !resting(o) && !(o.paused?.kind === 'handoff' && !handedOver(o)) && !(o.paused?.kind === 'transit' && onTheWay(o.eta, world()))) || o.state === STATE.REFUNDING || haggleDue(o).length > 0) || contactsDue().length > 0;

/* ---------------- recovery: what really happened, and the GM's three ways out ---------------- */

/** Read the proof each step left on the characters themselves (core/recovery.js says what it means). */
export function proofsOf(order) {
  if (isList(order)) return listProofs(order);
  const held = order.claim?.plan?.track ? heldOf(order) : [], all = () => withAll(allOrders());
  const plan = order.claim?.plan ?? null, K = keysOf(order), A = (id) => (id ? game.actors.get(id) : null);
  const t = plan?.time ?? {}, ta = A(t.actorId), h = ta ? hoursOf(ta) : null;
  const time = { applies: !!t.charge, actorId: t.actorId ?? null, exists: !!ta,
    charged: h && h.tx[K.hours] !== undefined ? h.tx[K.hours] : null, spendDays: ta ? (findSpend(ta.id, K.hours)?.days ?? null) : null,
    refunded: h && h.rtx[K.hours] !== undefined ? h.rtx[K.hours] : null };
  const track = !!plan?.track, wallet = walletProof;
  const wallets = order.of ? [] : track ? [...(order.npc ? [] : [wallet(order.customerActorId, K.client)]), wallet(order.fixerActorId, K.client)] : walletsOf(plan).map((w) => { const a = A(w.actorId), f = a?.flags?.[MOD];
    return { actorId: w.actorId, exists: !!a, paid: f?.paid?.[K.client] ?? null, refunded: f?.refunded?.[K.client] ?? null, wealth: Number(a?.system?.wealth?.value) || 0 }; });
  const buyer = A(plan?.deliver?.to ?? order.customerActorId);
  const got = buyer ? buyer.items.filter((i) => i.flags?.[MOD]?.order === order.id) : [];
  const amount = plan?.deliver?.amount ?? order.line.qty * (order.line.unitSize ?? 1);
  const stack = got.length ? got[0].system?.amount !== undefined : null; // a stack is one item, however many it holds
  const item = { applies: !order.npc, actorId: buyer?.id ?? null, exists: !!buyer, want: got.length ? (stack ? 1 : amount) : 1, have: got.length, name: plan?.deliver?.name ?? order.line.name, amount };
  const keeper = A(plan?.extra?.to), kept = keeper ? keeper.items.filter((i) => i.flags?.[MOD]?.extra === order.id) : [];
  const extra = { applies: !!plan?.extra, actorId: plan?.extra?.to ?? null, exists: !!keeper, want: kept.length && kept[0].system?.amount === undefined ? plan.extra.amount : 1, have: kept.length, name: plan?.extra?.name ?? order.line.name, amount: plan?.extra?.amount ?? 0 };
  return { time, wallets, item, extra: track ? { applies: false } : extra, ...(order.of ? { part: true } : {}), ...(track ? { buy: wallet(order.fixerActorId, K.dealer), goods: held, tied: tiedTo(order, all(), held) } : {}) };
}
const walletProof = (actorId, key) => { const a = game.actors.get(actorId), f = a?.flags?.[MOD]; return { actorId, key, exists: !!a, paid: f?.paid?.[key] ?? null, refunded: f?.refunded?.[key] ?? null, wealth: Number(a?.system?.wealth?.value) || 0 }; };
/**
 * A list as a whole: what every purchase cost and brought, the trip, and what the client paid. Each keeps its own mark, so what was given back already (one
 * purchase that a GM undid before) is not given back again. A purchase a GM settled by hand stays as he left it.
 */
function listProofs(order) {
  const parts = order.buys.filter((b) => b.claim && b.state !== STATE.RESOLVED).map((b) => ({ b, p: proofsOf(b) })), me = game.actors.get(order.fixerActorId), h = me ? hoursOf(me) : null, t = order.claim?.plan?.time;
  const trip = { applies: !!t?.charge, key: order.id, actorId: order.fixerActorId, exists: !!me, charged: h?.tx[order.id] ?? null, spendDays: me ? findSpend(me.id, order.id)?.days ?? null : null, refunded: h?.rtx[order.id] ?? null };
  const drops = order.drops.filter((d) => d.claim && d.state !== STATE.RESOLVED).map((d) => ({ d, p: proofsOf(d) }));
  const times = [...parts.map(({ b, p }) => ({ ...p.time, key: b.id })), ...drops.map(({ d, p }) => ({ ...p.time, key: d.id })), trip].filter((x) => x.applies), buys = parts.map(({ p }) => p.buy).filter(Boolean), held = heldOf(order);
  const some = (l, k) => (l.some((x) => x[k] !== null) ? l.reduce((n, x) => n + (x[k] ?? 0), 0) : null), left = (l, k) => l.some((x) => x[k] !== null && x[k] !== 0 && x.refunded === null);
  return { time: { applies: times.length > 0, actorId: order.fixerActorId, exists: !!me, charged: some(times, 'charged'), spendDays: null, refunded: left(times, 'charged') ? null : some(times, 'refunded') }, times,
    buy: { actorId: order.fixerActorId, exists: !!me, paid: some(buys, 'paid'), refunded: left(buys, 'paid') ? null : some(buys, 'refunded'), wealth: Number(me?.system?.wealth?.value) || 0 }, buys,
    wallets: [...drops.flatMap(({ p }) => p.wallets.filter((w) => w.paid !== null)), ...(order.npc ? [] : [walletProof(order.customerActorId, order.id)]), walletProof(order.fixerActorId, order.id)].filter((w, _, l) => !drops.length || w.paid !== null || !l.some((x) => x.paid !== null)), item: { applies: false }, extra: { applies: false }, goods: held, tied: tiedTo(order, withAll(allOrders()), held) };
}
/** Everything a GM is shown about one order, with the fingerprint that must still match when they confirm. */
export function assessOrder(orderId) {
  const order = findOrder(orderId);
  if (!order) return null;
  const proofs = proofsOf(order), a = assess(order, proofs);
  return { order, proofs, a, refund: refundPlan(order, a, proofs), withdraw: withdrawal(order, a, proofs), sig: signature(order, a) };
}
export class Stale extends Error {}
const actorName = (id) => game.actors.get(id)?.name ?? 'A character that no longer exists';
/** Plain lines for the audit record: what is committed, what is outstanding, what is uncertain. */
export function breakdown(v) {
  const c = v.a.committed, kept = [], outstanding = [], uncertain = [];
  for (const e of c.eb) if (e.delta !== 0) kept.push(`${actorName(e.actorId)} ${e.delta < 0 ? `paid ${eb(-e.delta)}` : `received ${eb(e.delta)} net`}${e.refunded !== null ? ' (already given back)' : ''}`);
  if (c.hours) kept.push(`${actorName(c.hours.actorId)} spent ${c.hours.hours} work hours${c.hours.refunded !== null ? ' (already given back)' : ''}`);
  if (c.items?.delivered) kept.push(`${c.items.amount} × ${c.items.name} delivered to ${actorName(c.items.actorId)}`);
  if (c.extra) kept.push(`${c.extra.amount} × ${c.extra.name} extra received by ${actorName(c.extra.actorId)}`);
  for (const s of v.a.outstanding) outstanding.push(`${STEP_NAME[s]}: ${v.a.steps[s].text}`);
  for (const s of v.a.uncertain) uncertain.push(`${STEP_NAME[s]}: ${v.a.steps[s].text}`);
  return { kept, outstanding, uncertain };
}
const fresh = (orderId, sig) => {
  if (!game.user.isGM) throw new Error('Only a GM can do that.');
  const v = assessOrder(orderId);
  if (!v) throw new Stale('That order no longer exists.');
  if (sig !== undefined && v.sig !== sig) throw new Stale('This order changed while you were looking at it. Check it again.');
  return v;
};

/** GM: take a started live settlement out of automatic processing. Nothing is undone and nothing more moves. */
export async function gmReview(orderId, sig) {
  const v = fresh(orderId, sig), o = v.order;
  if (o.state === STATE.REVIEW) throw new Stale('Another GM has already paused it. Choose how to resolve it.');
  if (o.state !== STATE.SETTLING || !o.claim?.live) throw new Stale('That order is no longer being settled.');
  const b = breakdown(v);
  const won = await append('review', o.id, { by: game.user.id, kept: b.kept, outstanding: b.outstanding, uncertain: b.uncertain }, o.reviews,
    `Paused for review by ${game.user.name}. Committed so far: ${b.kept.join('; ') || 'nothing'}. Outstanding: ${b.outstanding.join('; ') || 'nothing'}.`);
  if (!won || !(assessOrder(o.id)?.order.reviews > o.reviews)) throw new Stale('Another GM has already paused it, or it finished first.');
  scheduleReconcile('gm review');
}
/** GM: choose how a paused or isolated settlement ends. The choice is written first; the executor then acts on it. */
export async function gmResolve(orderId, choice, { sig, note = '', gmNote = '', keepHours = false, calledOff = false } = {}) {
  const v = fresh(orderId, sig), o = v.order;
  if (!(RECOVERY.has(o.state) || (o.state === STATE.ATTENTION && o.claim?.live))) throw new Stale('That order is no longer waiting for a decision.');
  const b = breakdown(v);
  let summary;
  if (choice === 'resume') {
    if (o.compensating) throw new Error(canWithdraw(o) ? 'A refund was asked for. Withdraw that request first.' : 'A refund has already begun for this order, so it can no longer be resumed.');
    if (compensated(v.proofs)) throw new Error('Something was already given back for this order, so it can no longer be resumed.');
    if (o.tampered) throw new Error('A record of this order was changed or removed by its author after it was sent. It can be refunded or resolved manually, not resumed.');
    if (!o.claim?.plan) throw new Error('This order was refused before anything started. There is nothing to resume.');
    if (v.a.uncertain.length) throw new Error(`Not safe to resume: ${b.uncertain.join(' ')} Check it by hand, then resolve it manually.`);
    summary = `Resume chosen by ${game.user.name}. Carries on from: ${v.a.outstanding.map((s) => STEP_NAME[s]).join(', ') || 'the receipt'}.`;
  } else if (choice === 'refund') {
    if (v.refund.blocked.length) throw new Error(v.refund.blocked.join(' '));
    summary = `${calledOff ? 'Called off' : 'Refund chosen'} by ${game.user.name}: ${v.refund.adjust.filter((x) => !(keepHours && x.kind === 'hours')).map((x) => `${actorName(x.actorId)} ${x.kind === 'eb' ? `${x.amount > 0 ? '+' : '−'}${eb(Math.abs(x.amount))}` : `+${x.amount}h banked work hours`}`).join('; ') || 'nothing to give back'}.`;
  } else if (choice === 'manual') {
    note = String(note).trim();
    if (!note) throw new Error('Write a short explanation first. It is kept with the order.');
    summary = `RESOLVED MANUALLY by ${game.user.name}: "${note}". Kept as they are, on purpose (intentional loss where one remains): ${b.kept.join('; ') || 'nothing'}. Outstanding and not carried out: ${b.outstanding.join(' ') || 'nothing.'}${b.uncertain.length ? ` Uncertain at the time: ${b.uncertain.join(' ')}` : ''} Nothing further will be done automatically.`;
  } else throw new Error('Unknown decision.');
  const won = await append('decide', o.id, { choice, note, ...(choice === 'refund' ? { keepHours, calledOff } : {}), by: game.user.id, kept: b.kept, outstanding: b.outstanding, uncertain: b.uncertain, intentional: choice === 'manual' }, o.decisions, summary);
  // Both can be written in the same moment, yet only one counts: read back which.
  const now = won ? assessOrder(o.id)?.order : null;
  if (!now || now.path !== choice || now.decisions !== o.decisions + 1) throw new Stale('Another GM has already decided this one.');
  if (choice === 'manual' && isOwn(o)) await freeOwn(o); // it stays where it is, and is nobody's promise any more
  scheduleReconcile('gm decision', 50);
  // The private note is a record of its own, so nothing that players are shown can carry it.
  gmNote = String(gmNote).trim();
  if (choice === 'manual' && gmNote) {
    try { await append('gmnote', o.id, { note: gmNote, by: game.user.id }, now.decisions, 'Private GM note (shown to GMs in the Fixer window).'); }
    catch (e) { return { noteLost: e.message }; }
  }
  return {};
}
/**
 * GM: take a refund request back, to "Paused for review". Runs in the executor's line and under the till, and only with
 * positive proof that nothing was given back, nothing is under way and nothing is uncertain. What finally decides is the
 * gate: a refund cannot begin without winning the same record, so a worker that comes late finds it taken and stops.
 */
export async function gmWithdraw(orderId, sig) {
  const seen = fresh(orderId, sig).order;
  if (!canWithdraw(seen)) throw new Stale(seen.compensating ? 'The refund has already begun, so it can no longer be withdrawn.' : 'There is no refund request to withdraw.');
  await exclusively(orderId, async () => {
    if (!(await holdTill())) throw new Stale('Another GM client took over. Nothing was changed.');
    const v = assessOrder(orderId);
    if (!v || !canWithdraw(v.order) || v.order.decisions !== seen.decisions) throw new Stale('This order changed a moment ago. Check it again.');
    if (!v.withdraw.ok) throw new Error(`The refund request stays where it is. ${v.withdraw.reasons.join(' ')}`);
    const won = await append('rgate', orderId, { go: 'withdraw', by: game.user.id }, v.order.decisions, `Refund request withdrawn by ${game.user.name}. Nothing had been given back. Paused for review again.`);
    if (!won || assessOrder(orderId)?.order.state !== STATE.REVIEW) throw new Stale('The refund began first, or another GM decided first. Nothing was withdrawn.');
  });
  scheduleReconcile('gm withdraw');
}
/* ---- a GM's hand in a Hand Off ---- */

/** A click on a job is about the delivery that is going on, if there is one. */
const atHandId = (id) => { const o = findOrder(id), f = o ? faceOf(o) : null; return f?.self ?? id; };
const mayI = (order, what) => actionsFor(order, { userId: game.user.id, isGM: game.user.isGM }).includes(what);
/**
 * GM: accept a Hand Off for someone: an absent player, or the NPC he plays. Not while something is missing. `byHand`: nobody can find any of it any more, and
 * he says for the buyer that it went from hand to hand; without that the answer is no.
 */
export async function gmStand(orderId, side, { byHand = false } = {}) {
  const { order: o } = fresh(orderId = atHandId(orderId));
  if (!HAND_SIDES.includes(side) || !mayI(o, byHand && o.hands.customer ? 'stand-got' : `stand-${side}`)) throw new Stale('That Hand Off has changed. Nothing was sent.');
  const who = side === 'npc' ? o.npc.name : actorName(side === 'fixer' ? o.fixerActorId : o.customerActorId), hand = side === 'customer' && byHand;
  if (o.track) { const c = handover(o); if (hand ? !c.byHand : !c.ok && !(side === 'fixer' && c.byHand)) throw new Stale(hand ? 'Some of it has turned up again. Look once more. Nothing was sent.' : c.byHand ? `None of it can be found. Say that ${who} has it from hand to hand, or undo the deal.` : `${BAD}. ${tellHandover(c, { me: 'gm', fixer: actorName(o.fixerActorId), buyer: o.npc?.name ?? actorName(o.customerActorId) }).say}`); }
  await append('stand', o.id, { side, attempt: o.attempt, ...(hand ? { got: gotOf(o), total: o.charge } : {}) }, o.attempt * 10 + HAND_SIDES.indexOf(side) + (hand ? 5 : 0), `${game.user.name} ${hand ? `says that ${who} has all of it, from hand to hand` : `accepts the Hand Off for ${who}`}.`);
  scheduleReconcile('hand off', 50);
}
/** GM: hold a Hand Off, before or while it waits, or let it go on. */
export async function gmKeep(orderId, on) {
  const { order: o } = fresh(orderId = atHandId(orderId));
  if (!mayI(o, on ? 'keep' : 'letgo')) throw new Stale('That Hand Off has changed. Nothing was sent.');
  await append('keep', o.id, { on: !!on }, o.keeps, `${game.user.name} ${on ? 'holds this Hand Off' : 'lets this Hand Off go on'}.`);
  scheduleReconcile('hold', 50);
}
/** GM: goods that are on their way. `at` null: they are here now; else the campaign time they will be. The note is for the players. */
export async function gmArrive(orderId, at = null, note = '') {
  const { order: o } = fresh(orderId);
  if (!mayI(o, 'arrive')) throw new Stale('That order is no longer on its way.');
  if (at !== null && !(Number.isFinite(at) && at > world())) throw new Error('Choose a time that is still to come.');
  await append('eta', o.id, { at: at === null ? 0 : Math.round(at), from: o.eta?.from ?? world(), note: String(note).trim().slice(0, 200) || null, byGM: true }, o.etas, at === null ? `${game.user.name} brings it in now.` : `${game.user.name}: arrives ${etaText({ at }, world())}. ${note}`.trim());
  scheduleReconcile('arrival', 50);
}
/** GM: nothing comes of an order that was still on its way and has cost nothing yet. The reason is shown to the players. */
export async function gmStop(orderId, reason = '') {
  const { order: o } = fresh(orderId);
  if (!mayI(o, 'stop')) throw new Stale('That order is no longer on its way.');
  await append('reject', o.id, { reason: String(reason).trim().slice(0, 200) || 'It never arrived.' }, 0, `Stopped by ${game.user.name}. ${reason}`.trim());
}
/**
 * GM: call a deal off while the goods are still in the Fixer's hands. Nothing has been paid, so this only decides about the
 * hours. It uses the ordinary refund (one record to stop it, one to decide), in the executor's line and under the till, so a
 * Hand Off that goes through in the same moment is either finished first or never starts.
 */
export async function gmCallOff(orderId, { keepHours = false } = {}) {
  fresh(orderId);
  await exclusively(orderId, async () => {
    if (!(await holdTill())) throw new Stale('Another GM client took over. Nothing was changed.');
    const o = current(orderId);
    if (!o || !mayI(o, 'calloff') || assessOrder(orderId).a.steps.wallet.status !== 'outstanding') throw new Stale('That Hand Off went through, or changed, a moment ago. Nothing was called off.');
    await gmReview(orderId);
    await gmResolve(orderId, 'refund', { keepHours, calledOff: true });
  });
  scheduleReconcile('called off', 50);
}
/* ---- a GM's hand in a deal on the track ---- */

/** GM: what the dealer asks. His word about it is shown to the Fixer. */
export async function gmAsk(orderId, total, note = '') {
  const { order: o } = fresh(orderId); if (!mayI(o, 'asks')) throw new Stale('The Fixer has paid already, or the deal is off.');
  if (!Number.isSafeInteger(total) || total < 0) throw new Error('The price has to be a whole number of eb.');
  await append('asks', o.id, { total, note: String(note).trim().slice(0, 200) || null }, o.asks, `${game.user.name}: the dealer asks ${eb(total)}. ${note}`.trim());
}
/** GM, as the client: pays this much and no more. The Fixer takes it, or keeps the goods. Without a note the client finds words of their own (core/deal.js). */
export async function gmBid(orderId, total, note = '') {
  const { order: o } = fresh(orderId = atHandId(orderId)); if (!mayI(o, 'bid')) throw new Stale('That moment has passed.');
  if (!Number.isSafeInteger(total) || total < 0) throw new Error('It has to be a whole number of eb.'); if (total >= o.charge) throw new Error(`That is what they were asked. Pay it, or offer less than ${eb(o.charge)}.`); if (total === o.bid?.total) throw new Error('That is on the table already.');
  await append('bid', o.id, { total, note: String(note).trim().slice(0, 200) || null }, o.bids, `${game.user.name}: ${o.npc.name} offers ${eb(total)} instead of ${eb(o.charge)}. ${note}`.trim());
}
/** GM, for an NPC who is asked for more: yes, or no and the old price stands. */
export async function gmAnswer(orderId, yes) {
  const { order: o } = fresh(orderId); if (!mayI(o, 'answer')) throw new Stale('Nobody is asking for more any longer.');
  await append('answer', o.id, { rev: o.pending.rev, total: o.pending.total, yes: !!yes }, o.pending.rev, `${game.user.name}: ${o.npc.name} says ${yes ? `yes to ${eb(o.pending.total)}` : `no to ${eb(o.pending.total)}; it stays ${eb(o.charge)}`}.`); scheduleReconcile('an answer', 50);
}
/** GM: play the dealer yourself, or let it run by itself after all. */
export async function gmDealer(orderId, on) {
  const { order: o } = fresh(orderId); if (!mayI(o, on ? 'dealer' : 'undealer')) throw new Stale('That moment has passed.');
  await append('dealer', o.id, { on: !!on }, o.dealers, `${game.user.name} ${on ? 'plays' : 'no longer plays'} the dealer.`); scheduleReconcile('dealer', 50);
}
/** GM, as the dealer or the client: 'say' something, start 'shit', and how it ends: 'hand', 'rob', 'off', 'take' or 'gone' (core/deal.js). */
export async function gmMove(orderId, go, note = '') {
  const { order: o } = fresh(orderId = atHandId(orderId)), as = mayI(o, 'meet-dealer') ? 'dealer' : mayI(o, 'meet-client') ? 'client' : mayI(o, 'meet-say') && go === 'say' ? 'dealer' : null;
  note = String(note).trim().slice(0, 300); if (!as) throw new Stale('That moment has passed.'); if (go === 'say' && !note) throw new Error('Write what they say.');
  if (go === 'hand' && as === 'client') return gmStand(orderId, 'npc');
  if (!mayMove(o, go, as)) throw new Stale(o.trouble && go === 'shit' ? 'It is going sideways already.' : 'That moment has passed.');
  await append('meet', o.id, { go, as, note: note || null }, o.meets, `${game.user.name} as the ${as}: ${go}. ${note}`.trim()); scheduleReconcile('a move', 50);
}
/** GM: take the whole deal back: money, goods and hours. In the executor's line and under the till, so nothing else is moving. `seen`: the changes he said yes to; if they are others by now, he is asked again. */
export async function gmUndo(orderId, seen = null) {
  fresh(orderId);
  await exclusively(orderId, async () => {
    if (!(await holdTill())) throw new Stale('Another GM client took over. Nothing was changed.');
    const v = assessOrder(orderId); if (!v || !mayI(v.order, 'undo')) throw new Stale('That deal can no longer be reset.');
    if (v.refund.blocked.length) throw new Error(`Nothing was changed. ${v.refund.blocked.join(' ')}`);
    if (v.refund.short.length) throw new Error(`Nothing was changed. ${v.refund.short.map((x) => `${actorName(x.actorId)} is ${eb(x.by)} short of the ${eb(x.needs)} to give back.`).join(' ')}`);
    if (seen && JSON.stringify(seen) !== JSON.stringify(v.refund.adjust)) throw new Stale('Something moved while you were looking at it. Nothing was changed: press Undo again and look at the list.');
    await append('undo', orderId, { by: game.user.id }, v.order.undos, `${game.user.name} resets the whole deal.`);
  });
  scheduleReconcile('undo', 50);
}
/* ---- a list: what the client agrees to, and what is handed over (0.26.0) ---- */
/** GM, for the client: they take it in parts from now on. */
export async function gmInParts(orderId) {
  const { order: o } = fresh(orderId); if (!mayI(o, 'inparts')) throw new Stale('That job has changed. Nothing was sent.');
  await append('inparts', o.id, {}, 0, `${game.user.name}: ${o.npc?.name ?? actorName(o.customerActorId)} takes it in parts.`); scheduleReconcile('in parts', 50);
}
/** GM, for the client: what nobody has found yet is not wanted any more. */
export async function gmCut(orderId, units) {
  const { order: o } = fresh(orderId); if (!mayI(o, 'cut')) throw new Stale('That job has changed. Nothing was sent.');
  await append('cut', o.id, { units }, `cut:${(o.cuts ?? []).length}`, `${game.user.name}: ${o.npc?.name ?? actorName(o.customerActorId)} no longer wants ${cutText(o, units)}.`); scheduleReconcile('off the list', 50);
}
export const cutText = (o, units) => units.map((u) => lineText({ ...o.lines.find((l) => l.id === u.part), qty: u.qty })).join(', ');
/** GM: a delivery that nobody has said yes to is taken back, for a Fixer who isn't here. */
export async function gmTakeBack(orderId) {
  const { order: o } = fresh(orderId), d = faceOf(o); if (!mayI(o, 'takeback') || !d.self) throw new Stale('That delivery has changed. Nothing was sent.');
  await append('takeback', o.id, { drop: d.self }, `back:${d.self}`, `${game.user.name} takes a delivery back.`); scheduleReconcile('taken back', 50);
}
/** GM: an order closed for good by an older version after something was spent has been looked at. Nothing is reopened or refunded. */
export async function gmAck(orderId) {
  if (!game.user.isGM) throw new Error('Only a GM can do that.');
  await append('ack', orderId, { by: game.user.id }, 0, `Reviewed by ${game.user.name}. Nothing was changed.`);
}

/**
 * Carry out a chosen refund. Runs under the till. Reverses only what each character's own mark confirms.
 * It starts by winning the gate of this round (or finding that a refund worker already did). Before every write it asks
 * the server whether it is still the one, and works out what is left from the marks as they are then.
 */
async function runRefund(order) {
  const round = order.decisions, K = keysOf(order);
  const hold = (reason) => append('reconcile', order.id, { reason, from: 'refund' }, round, `Refund held: ${reason}`);
  const look = () => { const o = current(order.id), proofs = proofsOf(o), a = assess(o, proofs); return { o, plan: refundPlan(o, a, proofs) }; };
  /** Throws if this client is no longer the one, holds the refund if it cannot be done; else returns what is still to give back. */
  const left = async () => {
    if (!(await holdTill())) throw new Interrupted('the till was taken over');
    const { o, plan } = look();
    if (o?.state !== STATE.REFUNDING || o.decisions !== round) throw new Interrupted('this refund is no longer open');
    if (plan.blocked.length) { await hold(plan.blocked.join(' ')); return null; }
    if (plan.short.length) { await hold(`${plan.short.map((x) => `${actorName(x.actorId)} is ${eb(x.by)} short of the ${eb(x.needs)} to give back.`).join(' ')} ${o.began ? 'The rest waits' : 'Nothing was refunded'}; no debt is created.`); return null; }
    return plan.adjust;
  };
  const stop = (step) => { if (testing.failAfterRefund === step) { testing.failAfterRefund = null; throw new Interrupted(`test stop after refund ${step}`, true); } };
  try {
    if (!(await left())) return; // all or nothing: if it cannot be paid in full, it does not begin
    if (testing.beforeRefund) { const fn = testing.beforeRefund; testing.beforeRefund = null; await fn(order); }
    await append('rgate', order.id, { go: 'begin', by: game.user.id }, round, 'Refund begins.'); // refused by the server if it was withdrawn (or begun) already
    if (!current(order.id)?.began) throw new Interrupted('the refund request was withdrawn');
    stop('gate');

    let adjust = await left(); if (!adjust) return;
    const ups = [], sums = new Map();
    for (const x of adjust.filter((y) => y.kind === 'eb')) { const s = sums.get(x.actorId) ?? { actorId: x.actorId, amount: 0, marks: {} }; s.amount += x.amount; s.marks[`flags.${MOD}.refunded.${x.key ?? K.client}`] = x.amount; sums.set(x.actorId, s); } // one write per wallet
    for (const adj of sums.values()) {
      const actor = game.actors.get(adj.actorId);
      const value = (Number(actor.system?.wealth?.value) || 0) + adj.amount; // from the balance as it is now: later activity is kept
      if (value < 0) throw new Error(`${actor.name} can no longer cover the refund.`);
      const key = adj.amount >= 0 ? 'CPR.ledger.increaseSentence' : 'CPR.ledger.decreaseSentence';
      const lines = [...(actor.system?.wealth?.transactions ?? []), [game.i18n.format(key, { property: 'wealth', amount: Math.abs(adj.amount), total: value }), order.undone ? `Deal reset by the GM: ${order.lines ? itemText(order) : order.line.name}` : `${adj.amount >= 0 ? 'Refund' : 'Refund to the customer'}, order ${order.id}`]];
      ups.push({ _id: actor.id, 'system.wealth.value': value, 'system.wealth.transactions': lines, ...adj.marks });
    }
    if (ups.length) { await Actor.updateDocuments(ups, { render: false }); await append('rstep', order.id, { step: 'wallet' }, round * 10 + 1, 'Refund: wallets reversed'); stop('wallet'); }

    adjust = await left(); if (!adjust) return; const took = [];
    if (adjust.some((x) => x.back)) { // his own things, or a stash's: they go back where they were
      const lost = [], all = current(order.id); for (const o of isList(all) ? all.buys.filter((b) => b.claim && b.state !== STATE.RESOLVED && isOwn(b)).map((b) => forClient(all, b)) : [all]) lost.push(...await restoreOwn(o, { gift: true })); stop('restore');
      for (const adj of adjust.filter((x) => x.back)) if (!lost.includes(adj.name)) took.push({ kind: 'goods', back: true, actorId: adj.actorId, name: adj.name, amount: adj.amount, place: adj.place, ...(adj.third && adj.from ? { from: adj.from } : {}), ...(adj.stays ? { stays: true } : {}) });
    }
    if (isDrop(order)) { // one delivery: nothing goes back to a dealer. The Fixer has them again, set aside as before
      const back = adjust.filter((x) => x.kind === 'goods'); if (back.length) { await recall(current(order.id)); stop('restore'); took.push(...back.map(({ actorId, name, amount, gift, own }) => ({ kind: 'goods', recall: true, actorId, name, amount, ...(gift ? { gift: true } : {}), ...(own ? { own: true } : {}) }))); }
    }
    if (took.length && isList(order)) { adjust = await left(); if (!adjust) return; } // a thing of one purchase may have come home with another
    for (const adj of adjust.filter((x) => x.kind === 'goods' && !x.back && !x.recall)) {
      await game.actors.get(adj.actorId).deleteEmbeddedDocuments('Item', adj.ids); took.push({ kind: 'goods', actorId: adj.actorId, name: adj.name, amount: adj.amount });
    }
    if (took.length) { await append('rstep', order.id, { step: 'goods', took }, round * 10 + 3, `Refund: ${took.map((x) => (x.recall ? `${x.amount} × ${x.name} with ${actorName(order.fixerActorId)} again` : x.back ? `${x.amount} × ${x.name} ${x.stays ? 'stays where it is now:' : `${x.from ? `from ${x.from} ` : ''}back in`} ${x.place}` : `${x.amount} × ${x.name} taken back from ${actorName(x.actorId)}`)).join('; ')}`); stop('goods'); }

    adjust = await left(); if (!adjust) return;
    for (const adj of adjust.filter((x) => x.kind === 'hours')) {
      const actor = game.actors.get(adj.actorId), h = hoursOf(actor);
      // Hours go back into the banked work hours, which have no upper limit. A Crew Tools day is never restored as well, so nothing is counted twice.
      await actor.update({ [`flags.${MOD}.hours.bank`]: Math.round((h.bank + adj.amount) * 100) / 100, [`flags.${MOD}.hours.rtx.${adj.key ?? K.hours}`]: adj.amount }, { render: false });
      await append('rstep', order.id, { step: 'time', ...(adj.key ? { key: adj.key } : {}) }, adj.key ? `${round * 10 + 2}:${adj.key}` : round * 10 + 2, `Refund: ${adj.amount} work hours put back in the bank`); stop('time');
    }
    if (!(await left())) return;
    // The receipt lists what the characters' own marks now show, so it is right even after an interruption.
    // A purchase of a list that a GM undid on its own before has a receipt already: it is not in this one.
    const after = proofsOf(order), given = [], was = new Set([...(current(order.id)?.buys ?? []), ...(current(order.id)?.drops ?? [])].filter((b) => b.state === STATE.REFUNDED).flatMap((b) => [keysOf(b).dealer, b.id]));
    for (const w of [...(after.buys ?? (after.buy ? [after.buy] : [])), ...after.wallets].filter((x) => !was.has(x.key))) if (w.refunded !== null && w.refunded !== 0) { const same = given.find((x) => x.actorId === w.actorId); if (same) same.amount += w.refunded; else given.push({ kind: 'eb', actorId: w.actorId, amount: w.refunded }); }
    for (const x of given.filter((y) => !y.amount)) given.splice(given.indexOf(x), 1); // paid and was paid the same: nothing came back to them
    given.push(...took);
    const back = after.times ? after.times.filter((x) => !was.has(x.key) && x.refunded !== null).reduce((n, x) => n + x.refunded, 0) || null : after.time.refunded;
    if (back !== null) given.push({ kind: 'hours', actorId: after.time.actorId, amount: back });
    await append('refunded', order.id, { adjust: given }, 0, `Refunded: ${given.map((x) => `${actorName(x.actorId)} ${x.kind === 'eb' ? `${x.amount > 0 ? '+' : '−'}${eb(Math.abs(x.amount))}` : x.recall ? `gives back ${x.amount} × ${x.name}` : x.back ? `${x.amount} × ${x.name} ${x.stays ? 'stays where it is now:' : 'back in'} ${x.place}` : x.kind === 'goods' ? `−${x.amount} × ${x.name}` : `+${x.amount}h banked work hours`}`).join('; ') || 'nothing had to be given back'}.`);
  } catch (e) {
    if (e instanceof Interrupted) { warn(`refund ${order.id}: ${e.message}`); if (e.died) throw e; return; }
    await hold(`The refund stopped: ${e.message}`);
  }
}

/** Explicit GM decisions on orders where nothing has been committed (approve, reject, close). */
export async function gmDecide(order, decision, reason = '') {
  if (!game.user.isGM) throw new Error('Only a GM can do that.');
  const label = { approve: 'Approved', reject: 'Not approved', close: 'Closed' }[decision];
  if (!label) throw new Error('Unknown decision.');
  if (decision === 'close') {
    if (order.claim?.live && assessOrder(order.id)?.a.anything) throw new Error('Something was already committed for this order. Use Resolve instead of Close.');
    // Whatever the records say: if any character still carries this order's mark, money, hours or goods moved.
    const marked = game.actors.filter((a) => { const f = a.flags?.[MOD]; return f?.paid?.[order.id] !== undefined || f?.hours?.tx?.[order.id] !== undefined || a.items.some((i) => i.flags?.[MOD]?.order === order.id || i.flags?.[MOD]?.extra === order.id || i.flags?.[MOD]?.hold === order.id); });
    if (marked.length && !order.claim?.live) throw new Error(`Something was already committed for this order (see ${marked.map((a) => a.name).join(', ')}), but its settlement record cannot be read. Sort it out by hand first; it stays in this queue.`);
  }
  if (decision === 'close' && order.npc && order.state !== STATE.ATTENTION) reason ||= 'The offer was withdrawn.';
  await append(decision, order.id, { reason }, 0, `${label} by ${game.user.name}${reason ? `: ${reason}` : ''}`);
  scheduleReconcile('gm decision');
}
