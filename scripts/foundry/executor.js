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
 *   wallet    one update per wallet: new balance, ledger lines and a per-order "paid" mark, written together.
 *   item      created with the order id in its flags, never merged into a stack.
 *   settled   the receipt.
 * If a client dies part-way, any GM client takes over after a delay by winning a numbered "resume" page and
 * runs the same sequence; steps already marked are skipped, never repeated. If something no longer adds up,
 * the order is isolated for the GM with a list of what did and did not happen.
 *
 * Everything that can run out is checked again at the last moment, while holding the till (store.js): funds,
 * downtime, combat, the item, and whether both sides still have the right to trade with their characters (Interface Core's
 * identity service). Money or time that is not there is a wait, not a failure:
 *   before the claim, or claimed with nothing done -> the order goes back to Ready with the reason (it can still be cancelled);
 *   after an irreversible step                      -> the settlement is parked ("pause"), keeps its progress and
 *                                                      carries on by itself when the reason clears.
 * A side that has lost that right is something else than a wait. Nothing committed yet: the order is held (`suspend`), and
 * the player concerned has to confirm it afresh when the right is back. Something committed: it stops for a GM (`reconcile`),
 * who can refund it to the original characters; nobody else ever takes a side over.
 * Orders are taken oldest first, so two orders after the same eurobucks or the same hours settle in that order
 * and the later one waits.
 */
import { MOD, setting, liveAllowed, log, warn } from './config.js';
import { STATE, RECOVERY, termsOf, canWithdraw, isOpen } from '../core/orders.js';
import { assess, refundPlan, signature, withdrawal, compensated, STEP_NAME } from '../core/recovery.js';
import { buildPlan, publicPlan, fundsShort } from '../core/settlement.js';
import { resolveOverride } from '../core/overrides.js';
import { DAY_HOURS } from '../core/hours.js';
import { append, setWait, allOrders, allEvents, provision, acquireTill, releaseTill, holdTill, learnClock, serverNow } from './store.js';
import { resolveProduct, packOf, priceTiers } from './catalogue.js';
import { operatorRank, authorityOf } from './crew.js';
import { newlyLost, gmText } from '../core/identity.js';
import { downtimeStatus, hoursOf, findSpend, spendDays } from './downtime.js';

/** Test hooks (GM console only): stop dead after a step, as if the client had died; shorten the takeover delay. */
export const testing = { failAfter: null, stuckMs: 30000, noBackoff: false, beforeWallet: null, beforeItem: null, failAfterRefund: null, beforeRefund: null };
class Interrupted extends Error { constructor(msg, died = false) { super(msg); this.died = died; } }
const now = serverNow; // records carry the server's time stamps
const STEP = { time: 1, wallet: 2, item: 3 };
let queue = Promise.resolve(), timer = null;

export const isExecutor = () => game.user.isGM;
export const executorOnline = () => game.users.some((u) => u.active && u.isGM);
const inCombat = (actorId) => game.combats.some((c) => c.started && c.combatants.some((cb) => cb.actorId === actorId));
const eb = (n) => `${n}eb`;

async function facts(order) {
  const product = await resolveProduct(order.line.uuid);
  const cActor = game.actors.get(order.customerActorId);
  const live = order.live && liveAllowed([order.customerActorId, order.fixerActorId]);
  const right = authorityOf(order), side = (d, k) => (right.ok ? d : { ok: false, code: right.lost?.[k] ?? (right.service ? 'service' : 'confirm') });
  const customer = { exists: cActor?.type === 'character', identity: side(right.buyer, 'customer'),
    wealth: Number(cActor?.system?.wealth?.value) || 0, inCombat: inCombat(order.customerActorId), time: cActor ? downtimeStatus(cActor) : null };
  let fixer;
  if (order.fixerActorId) {
    const fActor = game.actors.get(order.fixerActorId);
    fixer = { exists: fActor?.type === 'character', identity: side(right.provider, 'fixer'), sameGroup: !!right.ok,
      wealth: Number(fActor?.system?.wealth?.value) || 0, rank: operatorRank(fActor), time: fActor ? downtimeStatus(fActor) : null };
  }
  return { product, customer, fixer, live, overrides: setting('overrides'), tiers: await priceTiers(), options: { requireSources: setting('requireSources') } };
}

/* ---------------- live steps (each is safe to run again) ---------------- */

async function stepTime(order, plan) {
  const t = plan.time;
  if (!t.charge) return;
  const actor = game.actors.get(t.actorId);
  if (!actor) throw new Error('The character who spends the time is missing.');
  const h = hoursOf(actor);
  if (h.tx[order.id] !== undefined) return; // already charged for this order
  // How many whole days to draw is worked out now, from the bank as it is now: the plan fixes the hours, and other
  // orders may have drawn a day since it was made. Days come out of Crew Tools first (tagged, so they are found
  // again after an interruption); then our hours bank and the mark, together.
  const already = findSpend(actor.id, order.id)?.days ?? 0;
  const draw = Math.max(0, Math.ceil((t.hours - h.bank - already * DAY_HOURS) / DAY_HOURS - 1e-9));
  const spent = draw > 0 ? await spendDays(actor, draw, order.id, `${order.line.name} ×${order.line.qty}`) : already;
  const bank = Math.round((h.bank + spent * DAY_HOURS - t.hours) * 100) / 100;
  if (bank < 0) throw new Error(`The hours do not add up (bank ${h.bank}h, drew ${spent} day(s), needs ${t.hours}h).`);
  await actor.update({ [`flags.${MOD}.hours.bank`]: bank, [`flags.${MOD}.hours.tx.${order.id}`]: t.hours }, { render: false }); // one write: the bank and this order's mark
}

function walletUpdate(actor, w, orderId) {
  let value = Number(actor.system?.wealth?.value) || 0;
  const lines = [...(actor.system?.wealth?.transactions ?? [])];
  for (const [delta, reason] of w.lines) {
    value += delta;
    // The balance may never dip below zero on the way: a Fixer must hold the supplier payment before the customer's money arrives.
    if (value < 0) throw new Error(`${actor.name} can no longer cover this (${eb(-value)} short).`);
    const key = delta >= 0 ? 'CPR.ledger.increaseSentence' : 'CPR.ledger.decreaseSentence';
    lines.push([game.i18n.format(key, { property: 'wealth', amount: Math.abs(delta), total: value }), reason]);
  }
  return { _id: actor.id, 'system.wealth.value': value, 'system.wealth.transactions': lines, [`flags.${MOD}.paid.${orderId}`]: w.delta };
}
/** Right now, can the wallets that still have to pay for this order cover it? null, or the wait that says who is short. */
function shortNow(order, plan) {
  const unpaid = (actorId) => game.actors.get(actorId)?.flags?.[MOD]?.paid?.[order.id] === undefined;
  const wealth = (actorId) => Number(game.actors.get(actorId)?.system?.wealth?.value) || 0;
  return fundsShort({ customerActorId: order.customerActorId, fixerActorId: order.fixerActorId && unpaid(order.fixerActorId) ? order.fixerActorId : null },
    { customer: unpaid(order.customerActorId) ? wealth(order.customerActorId) : Infinity, fixer: order.fixerActorId ? wealth(order.fixerActorId) : 0 },
    { charge: plan.charge, supplierCost: plan.supplierCost });
}
async function stepWallet(order, plan) {
  const updates = [];
  for (const w of plan.wallets) {
    const actor = game.actors.get(w.actorId);
    if (!actor) throw new Error('A character in this order is missing.');
    if (actor.flags?.[MOD]?.paid?.[order.id] !== undefined) continue; // this wallet was already settled for this order
    updates.push(walletUpdate(actor, w, order.id));
  }
  if (updates.length) await Actor.updateDocuments(updates, { render: false }); // both wallets in one request
}

async function stepItem(order, plan) {
  const actor = game.actors.get(plan.deliver.to);
  if (!actor) throw new Error('The buyer is missing.');
  const have = actor.items.filter((i) => i.flags?.[MOD]?.order === order.id).length;
  const doc = await fromUuid(plan.deliver.uuid);
  if (!doc) throw new Error('The item is no longer in the catalogue.');
  const stackable = doc.system?.amount !== undefined;
  const want = stackable ? 1 : plan.deliver.amount;
  if (have >= want) return;
  // Some, but not all, of the items are there: never top a delivery up blind. A GM reconciles it.
  if (have > 0) throw new Error(`Only ${have} of ${want} items carry this order's mark. Delivery may be partial.`);
  const data = doc.toObject(); delete data._id;
  data.flags = { ...(data.flags ?? {}), [MOD]: { order: order.id } };
  if (stackable) data.system.amount = plan.deliver.amount;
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
const stillSettling = (orderId) => allOrders().find((o) => o.id === orderId)?.state === STATE.SETTLING;

async function runLive(order, plan, attempt, myResume) {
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
  /** Asked right before every irreversible step. true: both sides still have the right. Otherwise the order has been stopped the right way. */
  const mayGoOn = async () => {
    const right = authorityOf(order);
    if (right.ok) return true;
    if (right.service) await notNow({ wait: 'service', problems: [right.service] }); // no answer is not a "no": it carries on when there is one
    else if (any()) await append('reconcile', order.id, { reason: lostText(order, right.lost ?? {}, 'after something had been committed'), from: 'identity', lost: right.lost ?? null }, order.decisions, 'Stopped: a side lost the right to its character after something had been committed.');
    else { await append('released', order.id, { attempt, kind: 'identity', reason: 'A side lost the right to its character.' }, attempt, 'Released: a side lost the right to its character. Nothing had moved.'); await suspend(allOrders().find((o) => o.id === order.id), right.lost ?? {}); }
    return false;
  };
  const combat = { ok: false, wait: 'combat', problems: ['The buyer is in combat. Nothing more moves until it ends.'] };
  try {
    testStop('claim');
    if (!any()) { // last look before the first irreversible step
      await stillMine(order.id, myResume);
      if (!(await mayGoOn())) return;
      const short = shortNow(order, plan); if (short) return await notNow(short);
      if (inCombat(plan.deliver.to)) return await notNow(combat);
    }
    if (!done.time) {
      if (any() && !(await mayGoOn())) return;
      try { await stillMine(order.id, myResume); await stepTime(order, plan); }
      catch (e) {
        if (e instanceof Interrupted) throw e;
        // Crew Tools said no (short balance, reserved day, journal missing) before anything of ours moved: give the order back.
        const t = game.actors.get(plan.time.actorId), charged = t && hoursOf(t).tx[order.id] !== undefined, spent = t && findSpend(t.id, order.id);
        if (charged || spent) throw e;
        await append('released', order.id, { attempt, kind: 'downtime', reason: `Downtime could not be spent: ${e.message}` }, attempt, `Released: ${e.message}`);
        return;
      }
      await mark('time');
    }
    if (!done.wallet) {
      await stillMine(order.id, myResume);
      if (testing.beforeWallet) { const fn = testing.beforeWallet; testing.beforeWallet = null; await fn(order); }
      if (!(await mayGoOn())) return;
      const short = shortNow(order, plan); if (short) return await notNow(short);
      await stepWallet(order, plan); await mark('wallet');
    }
    if (!done.item) {
      await stillMine(order.id, myResume);
      if (testing.beforeItem) { const fn = testing.beforeItem; testing.beforeItem = null; await fn(order); }
      if (!(await mayGoOn())) return;
      if (inCombat(plan.deliver.to)) return await notNow(combat);
      await stepItem(order, plan); await mark('item');
    }
    await stillMine(order.id, myResume);
    await append('settled', order.id, { ok: true, simulated: false, result: { ...publicPlan(plan), simulated: false }, gmOnly: plan }, 0,
      `Settled: ${order.line.name} ×${order.line.qty}, ${eb(plan.charge)}.`);
  } catch (e) {
    if (e instanceof Interrupted) { warn(`order ${order.id}: ${e.message}`); if (e.died) throw e; return; }
    // Something no longer adds up after the claim. Isolate it for the GM with exactly what did and did not happen.
    const progress = ['time', 'wallet', 'item'].map((s) => `${s}: ${done[s] ? 'done' : 'not done'}`).join(', ');
    await append('settled', order.id, { ok: false, simulated: false, result: { ok: false, simulated: false, problems: [`Settlement stopped: ${e.message}`, `Steps — ${progress}.`] } }, 0, `Stopped: ${e.message} (${progress})`);
  }
}

/* ---------------- the right to trade ---------------- */

const lostText = (order, lost, when) => `${Object.entries(lost).map(([side, code]) => `${actorName(side === 'fixer' ? order.fixerActorId : order.customerActorId)} (${side === 'fixer' ? 'Fixer' : 'buyer'}): ${gmText(code)}`).join('; ')}, ${when}.`;
/** Hold an order on which nothing is committed. `lost`: { customer?: code, fixer?: code }. */
async function suspend(order, lost) {
  const sides = order && isOpen(order) ? newlyLost(order, lost) : null; if (!sides) return;
  await setWait(order.id, null);
  await append('suspend', order.id, { sides }, order.holds, `On hold: ${lostText(order, sides, 'nothing has moved')} It needs a fresh confirmation once the right is back.`);
}
/**
 * An open order, before anything else happens to it: do both sides have the right to it? Holds it if not. The first time (and
 * again after a hold) the finding is written down: who trades as whom, in which crew, on which grounds. true: go on.
 */
async function guard(order) {
  const right = authorityOf(order);
  if (right.service) { if (order.state === STATE.READY && !order.suspended) await setWait(order.id, { kind: 'service', reason: right.service }); return false; }
  if (right.ambiguous) { if (order.state !== STATE.APPROVAL && !order.suspended) await append('hold', order.id, { reason: `Placed before characters were tied to crews, and more than one crew fits (${right.ambiguous.join(', ')}). Approve it to go on with the first one.` }, 0, 'Held for a GM: more than one crew fits this older order.'); return false; }
  const lost = { ...(right.lost ?? {}) };
  // Held by 0.5.x for the same reason: the right may be back, but the player has not said yes again.
  if (order.waiting?.kind === 'identity' && !order.suspended) { const side = order.waiting.private?.actorId === order.fixerActorId && order.fixerActorId ? 'fixer' : 'customer'; lost[side] ??= 'confirm'; }
  if (Object.keys(lost).length) { await suspend(order, lost); return false; }
  if (order.suspended) return false; // both have the right again; the confirmation is still missing
  if (order.binds <= order.holds) {
    const row = (d, userId, actorId) => (d ? { userId, actorId, basis: d.basis, how: d.how, role: d.role, grantId: d.grantId, revision: d.revision } : null);
    await append('bind', order.id, { scopeId: right.scopeId, buyer: row(right.buyer, order.customerUserId, order.customerActorId), provider: row(right.provider, order.fixerUserId, order.fixerActorId) }, order.binds, 'Checked: both sides may trade with their characters.');
  }
  return true;
}
/**
 * Who has just lost their right? Judged at once, on what is true at this moment, so that a right that is gone for a second is
 * noticed too. Returns what to write down; recordLosses() does it (the first active GM at once, others only if nobody has).
 */
export function seeLosses() {
  if (!isExecutor()) return [];
  const out = [];
  for (const o of allOrders()) {
    const parked = o.state === STATE.SETTLING && o.claim?.live && o.paused && Object.keys(o.steps).length;
    if (!isOpen(o) && !parked) continue;
    const { lost } = authorityOf(o); if (lost && (parked || newlyLost(o, lost))) out.push({ id: o.id, lost, parked: !!parked });
  }
  return out;
}
export async function recordLosses(found) {
  for (const { id, lost, parked } of found) {
    const o = allOrders().find((x) => x.id === id); if (!o) continue;
    try {
      if (!parked) await suspend(o, lost);
      else if (o.state === STATE.SETTLING && o.paused) await append('reconcile', id, { reason: lostText(o, lost, 'after something had been committed'), from: 'identity', lost }, o.decisions, 'Stopped: a side lost the right to its character after something had been committed.');
    } catch (e) { warn(`order ${id}`, e); }
  }
}

/* ---------------- one pass over one order ---------------- */

async function previewFinish(order) {
  const right = authorityOf(order);
  if (right.lost) { await append('released', order.id, { attempt: order.attempt, kind: 'identity', reason: 'A side lost the right to its character.' }, order.attempt, 'Released: a side lost the right to its character.'); await suspend(allOrders().find((o) => o.id === order.id), right.lost); return; }
  let plan;
  try { plan = buildPlan(order, { ...(await facts(order)), live: false }); } catch (e) { plan = { ok: false, problems: [`Could not check this order: ${e.message}`] }; }
  if (plan.wait) { // something ran out between the look and the claim: back to Ready, where it waits like any other order
    await append('released', order.id, { attempt: order.attempt, kind: plan.wait, reason: plan.problems.join(' '), private: plan.private ?? null }, order.attempt, `Released: ${plan.problems.join(' ')}`);
    return;
  }
  await append('settled', order.id, { ok: !!plan.ok, simulated: true, result: { ...publicPlan(plan), simulated: true }, gmOnly: plan },
    0, plan.ok ? `Settlement preview OK: ${order.line.name} ×${order.line.qty}, ${eb(plan.charge)}. Nothing was moved.` : `Settlement refused: ${plan.problems.join(' ')}`);
}

async function step(order) {
  if (isOpen(order)) {
    if (!(await guard(order))) return;
    order = allOrders().find((o) => o.id === order.id) ?? order; // with the crew it is bound to now
  }
  if ((order.state === STATE.REQUESTED || order.state === STATE.READY) && !order.approved) {
    const status = resolveOverride({ uuid: order.line.uuid, pack: packOf(order.line.uuid) }, setting('overrides')).status;
    if (status === 'restricted') { await append('hold', order.id, { reason: 'Restricted item: needs GM approval.' }, 0, `Held for GM approval: ${order.line.name}`); return; }
  }
  if (order.state === STATE.READY) {
    // One look without the till: most waiting orders stop here and cost nothing.
    const look = await check(order);
    if (!look) return;
    const attempt = order.attempt;
    // After Crew Tools refused a spend, try again later, not on every change: 5 minutes per earlier attempt.
    if (attempt > 0 && order.releasedKind === 'downtime' && now() - order.updated < Math.min(attempt, 12) * 300000 && !testing.noBackoff) return;
    if (!look.f.live) { // a preview moves nothing, so it needs no till
      const won = await append('settling', order.id, { live: false, simulated: true, plan: null }, attempt, `Settling ${order.line.name} ×${order.line.qty} (preview)`);
      if (!won) return; // another GM client has it
      await setWait(order.id, null);
      if (stillSettling(order.id)) await previewFinish(order);
      return;
    }
    await withTill(order, async () => {
      // The same checks again, now that nothing else can settle underneath us: this is the plan that is carried out.
      const cur = allOrders().find((o) => o.id === order.id);
      if (cur?.state !== STATE.READY || cur.attempt !== attempt) return; // it moved on while we waited for the till
      const sure = await check(cur);
      if (!sure || !sure.f.live) return;
      const { plan } = sure;
      const won = await append('settling', order.id, { live: true, simulated: false, plan: plan.ok ? plan : null, terms: termsOf(cur) }, attempt, `Settling ${order.line.name} ×${order.line.qty} (live)`);
      if (!won) return;
      await setWait(order.id, null);
      if (!stillSettling(order.id)) return; // cancelled or turned down a moment before the claim: nothing has moved
      if (!plan.ok) { await append('settled', order.id, { ok: false, simulated: false, result: { ok: false, simulated: false, problems: plan.problems } }, 0, `Settlement refused: ${plan.problems.join(' ')}`); return; }
      await runLive({ ...cur, steps: {} }, plan, attempt, 0);
    });
  } else if (order.state === STATE.REFUNDING) {
    // The GM chose a refund. Carried out under the till, step by step; each step leaves its own mark, so an
    // interrupted refund is finished by the next pass (any GM client) and nothing is given back twice.
    await withTill(order, async () => {
      const cur = allOrders().find((o) => o.id === order.id);
      if (cur?.state === STATE.REFUNDING) await runRefund(cur);
    });
  } else if (order.state === STATE.SETTLING) {
    const stuck = order.claimedAt === 0 || ((await learnClock()) && now() - (order.claimedAt ?? 0) > testing.stuckMs);
    if (!order.claim?.live) { if (stuck) await previewFinish(order); return; } // a preview has no side effects: just complete it
    if (!order.claim.plan) return;
    if (order.paused?.kind === 'identity') { // parked by 0.5.x, which would have gone on by itself: a GM decides now
      await append('reconcile', order.id, { reason: 'A side had lost the right to its character after something had been committed.', from: 'identity' }, order.decisions, 'Waits for a GM: a side had lost the right to its character after something had been committed.'); return;
    }
    if (order.paused) { if (!pauseCleared(order)) return; } // parked: carry on as soon as the reason is gone
    else if (!stuck) return;                                 // someone is on it; take over only if they went quiet
    await withTill(order, async () => {
      const fresh = allOrders().find((o) => o.id === order.id);
      if (fresh?.state !== STATE.SETTLING || fresh.resumes !== order.resumes) return;
      const n = fresh.resumes + 1;
      const won = await append('resume', order.id, { by: game.user.id }, n, fresh.paused ? `Carrying on (${n}).` : `Taking over an interrupted settlement (${n}).`);
      if (won && stillSettling(order.id)) await runLive(fresh, fresh.claim.plan, fresh.attempt, n); // a GM may have closed it a moment earlier
    });
  }
}
/** Read the facts and build the plan. Returns { f, plan } when the order can be claimed now; otherwise records why it waits and returns null. */
async function check(order) {
  const f = await facts(order);
  // An order asked for as live never quietly becomes a preview, and a preview never becomes live.
  if (order.live && !f.live) { await setWait(order.id, { kind: 'live-off', reason: 'This order was placed as a live order, and live settlement is now off for these characters.' }); return null; }
  let plan;
  try { plan = buildPlan(order, f); } catch (e) { plan = { ok: false, problems: [`Could not check this order: ${e.message}`] }; }
  if (plan.wait === 'identity') { const right = authorityOf(order); if (right.lost) await suspend(order, right.lost); return null; } // gone since the look a moment ago
  if (plan.wait) { await setWait(order.id, { kind: plan.wait, reason: plan.problems.join(' '), private: plan.private ?? null }); return null; } // stays Ready; nothing moves
  if (plan.needsApproval) return null;
  return { f, plan };
}
/** Is whatever parked this settlement gone? */
function pauseCleared(order) {
  const plan = order.claim.plan;
  if (order.paused.kind === 'combat') return !inCombat(plan.deliver.to);
  if (order.paused.kind === 'service') return !authorityOf(order).service;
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
export const hasOpenWork = () => allOrders().some((o) => o.state === STATE.READY || o.state === STATE.SETTLING || o.state === STATE.REFUNDING);

/* ---------------- recovery: what really happened, and the GM's three ways out ---------------- */

/** Read the proof each step left on the characters themselves (core/recovery.js says what it means). */
export function proofsOf(order) {
  const plan = order.claim?.plan ?? null, A = (id) => (id ? game.actors.get(id) : null);
  const t = plan?.time ?? {}, ta = A(t.actorId), h = ta ? hoursOf(ta) : null;
  const time = { applies: !!t.charge, actorId: t.actorId ?? null, exists: !!ta,
    charged: h && h.tx[order.id] !== undefined ? h.tx[order.id] : null, spendDays: ta ? (findSpend(ta.id, order.id)?.days ?? null) : null,
    refunded: h && h.rtx[order.id] !== undefined ? h.rtx[order.id] : null };
  const wallets = (plan?.wallets ?? []).map((w) => { const a = A(w.actorId), f = a?.flags?.[MOD];
    return { actorId: w.actorId, exists: !!a, paid: f?.paid?.[order.id] ?? null, refunded: f?.refunded?.[order.id] ?? null, wealth: Number(a?.system?.wealth?.value) || 0 }; });
  const buyer = A(plan?.deliver?.to ?? order.customerActorId);
  const got = buyer ? buyer.items.filter((i) => i.flags?.[MOD]?.order === order.id) : [];
  const amount = plan?.deliver?.amount ?? order.line.qty * (order.line.unitSize ?? 1);
  const stack = got.length ? got[0].system?.amount !== undefined : null; // a stack is one item, however many it holds
  const item = { actorId: buyer?.id ?? null, exists: !!buyer, want: got.length ? (stack ? 1 : amount) : 1, have: got.length, name: plan?.deliver?.name ?? order.line.name, amount };
  return { time, wallets, item };
}
/** Everything a GM is shown about one order, with the fingerprint that must still match when they confirm. */
export function assessOrder(orderId) {
  const order = allOrders().find((o) => o.id === orderId);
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
/** Why a started settlement cannot be carried on for want of the right to a character; null when it can. Only the receipt left: nothing moves any more. */
export function noRight(v) {
  if (!v.a.outstanding.length) return null;
  const right = authorityOf(v.order);
  return right.service ? right.service : right.lost ? `${lostText(v.order, right.lost, 'so nothing more can move')} Give it back to resume, or refund or resolve the order.` : null;
}
/** GM: choose how a paused or isolated settlement ends. The choice is written first; the executor then acts on it. */
export async function gmResolve(orderId, choice, { sig, note = '', gmNote = '' } = {}) {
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
    const stop = noRight(v); if (stop) throw new Error(stop);
    summary = `Resume chosen by ${game.user.name}. Carries on from: ${v.a.outstanding.map((s) => STEP_NAME[s]).join(', ') || 'the receipt'}.`;
  } else if (choice === 'refund') {
    if (v.refund.blocked.length) throw new Error(v.refund.blocked.join(' '));
    summary = `Refund chosen by ${game.user.name}: ${v.refund.adjust.map((x) => `${actorName(x.actorId)} ${x.kind === 'eb' ? `${x.amount > 0 ? '+' : '−'}${eb(Math.abs(x.amount))}` : `+${x.amount}h banked work hours`}`).join('; ') || 'nothing to give back'}.`;
  } else if (choice === 'manual') {
    note = String(note).trim();
    if (!note) throw new Error('Write a short explanation first. It is kept with the order.');
    summary = `RESOLVED MANUALLY by ${game.user.name}: "${note}". Kept as they are, on purpose (intentional loss where one remains): ${b.kept.join('; ') || 'nothing'}. Outstanding and not carried out: ${b.outstanding.join(' ') || 'nothing.'}${b.uncertain.length ? ` Uncertain at the time: ${b.uncertain.join(' ')}` : ''} Nothing further will be done automatically.`;
  } else throw new Error('Unknown decision.');
  const won = await append('decide', o.id, { choice, note, by: game.user.id, kept: b.kept, outstanding: b.outstanding, uncertain: b.uncertain, intentional: choice === 'manual' }, o.decisions, summary);
  // Both can be written in the same moment, yet only one counts: read back which.
  const now = won ? assessOrder(o.id)?.order : null;
  if (!now || now.path !== choice || now.decisions !== o.decisions + 1) throw new Stale('Another GM has already decided this one.');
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
  const round = order.decisions;
  const hold = (reason) => append('reconcile', order.id, { reason, from: 'refund' }, round, `Refund held: ${reason}`);
  const look = () => { const o = allOrders().find((x) => x.id === order.id), proofs = proofsOf(o), a = assess(o, proofs); return { o, plan: refundPlan(o, a, proofs) }; };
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
    if (!allOrders().find((x) => x.id === order.id)?.began) throw new Interrupted('the refund request was withdrawn');
    stop('gate');

    let adjust = await left(); if (!adjust) return;
    const ups = [];
    for (const adj of adjust.filter((x) => x.kind === 'eb')) {
      const actor = game.actors.get(adj.actorId);
      const value = (Number(actor.system?.wealth?.value) || 0) + adj.amount; // from the balance as it is now: later activity is kept
      if (value < 0) throw new Error(`${actor.name} can no longer cover the refund.`);
      const key = adj.amount >= 0 ? 'CPR.ledger.increaseSentence' : 'CPR.ledger.decreaseSentence';
      const lines = [...(actor.system?.wealth?.transactions ?? []), [game.i18n.format(key, { property: 'wealth', amount: Math.abs(adj.amount), total: value }), `${adj.amount >= 0 ? 'Refund' : 'Refund to the customer'}, order ${order.id}`]];
      ups.push({ _id: actor.id, 'system.wealth.value': value, 'system.wealth.transactions': lines, [`flags.${MOD}.refunded.${order.id}`]: adj.amount });
    }
    if (ups.length) { await Actor.updateDocuments(ups, { render: false }); await append('rstep', order.id, { step: 'wallet' }, round * 10 + 1, 'Refund: wallets reversed'); stop('wallet'); }

    adjust = await left(); if (!adjust) return;
    for (const adj of adjust.filter((x) => x.kind === 'hours')) {
      const actor = game.actors.get(adj.actorId), h = hoursOf(actor);
      // Hours go back into the banked work hours, which have no upper limit. A Crew Tools day is never restored as well, so nothing is counted twice.
      await actor.update({ [`flags.${MOD}.hours.bank`]: Math.round((h.bank + adj.amount) * 100) / 100, [`flags.${MOD}.hours.rtx.${order.id}`]: adj.amount }, { render: false });
      await append('rstep', order.id, { step: 'time' }, round * 10 + 2, `Refund: ${adj.amount} work hours put back in the bank`); stop('time');
    }
    if (!(await left())) return;
    // The receipt lists what the characters' own marks now show, so it is right even after an interruption.
    const after = proofsOf(order), given = [];
    for (const w of after.wallets) if (w.refunded !== null && w.refunded !== 0) given.push({ kind: 'eb', actorId: w.actorId, amount: w.refunded });
    if (after.time.refunded !== null) given.push({ kind: 'hours', actorId: after.time.actorId, amount: after.time.refunded });
    await append('refunded', order.id, { adjust: given }, 0, `Refunded: ${given.map((x) => `${actorName(x.actorId)} ${x.kind === 'eb' ? `${x.amount > 0 ? '+' : '−'}${eb(Math.abs(x.amount))}` : `+${x.amount}h banked work hours`}`).join('; ') || 'nothing had to be given back'}.`);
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
  if (decision === 'approve') { const right = authorityOf(order); if (order.suspended || right.lost) throw new Error('One side no longer has the right to its character. The order is on hold until that is back and confirmed.'); if (right.service) throw new Error(right.service); }
  if (decision === 'close') {
    if (order.claim?.live && assessOrder(order.id)?.a.anything) throw new Error('Something was already committed for this order. Use Resolve instead of Close.');
    // Whatever the records say: if any character still carries this order's mark, money, hours or goods moved.
    const marked = game.actors.filter((a) => { const f = a.flags?.[MOD]; return f?.paid?.[order.id] !== undefined || f?.hours?.tx?.[order.id] !== undefined || a.items.some((i) => i.flags?.[MOD]?.order === order.id); });
    if (marked.length && !order.claim?.live) throw new Error(`Something was already committed for this order (see ${marked.map((a) => a.name).join(', ')}), but its settlement record cannot be read. Sort it out by hand first; it stays in this queue.`);
  }
  await append(decision, order.id, { reason }, 0, `${label} by ${game.user.name}${reason ? `: ${reason}` : ''}`);
  scheduleReconcile('gm decision');
}
