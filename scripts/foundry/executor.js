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
 */
import { MOD, setting, liveAllowed, log, warn } from './config.js';
import { STATE } from '../core/orders.js';
import { buildPlan, publicPlan } from '../core/settlement.js';
import { resolveOverride } from '../core/overrides.js';
import { eligibleFixers } from '../core/groups.js';
import { append, setWait, allOrders, allEvents, provision } from './store.js';
import { resolveProduct, packOf, priceTiers } from './catalogue.js';
import { groups, fixerCandidates, operatorRank, assigned } from './crew.js';
import { downtimeStatus, hoursOf, findSpend, spendDays } from './downtime.js';

/** Test hooks (GM console only): stop dead after a step, as if the client had died; shorten the takeover delay. */
export const testing = { failAfter: null, stuckMs: 30000, noBackoff: false };
class Interrupted extends Error {}
const STEP = { time: 1, wallet: 2, item: 3 };
let queue = Promise.resolve(), timer = null;

export const isExecutor = () => game.user.isGM;
export const executorOnline = () => game.users.some((u) => u.active && u.isGM);
const inCombat = (actorId) => game.combats.some((c) => c.started && c.combatants.some((cb) => cb.actorId === actorId));
const eb = (n) => `${n}eb`;

async function facts(order) {
  const product = await resolveProduct(order.line.uuid);
  const cUser = game.users.get(order.customerUserId), cActor = game.actors.get(order.customerActorId);
  const live = order.live && liveAllowed([order.customerActorId, order.fixerActorId]);
  const customer = { exists: cActor?.type === 'character', ownedByAuthor: !!(cUser && cActor?.testUserPermission(cUser, 'OWNER') && !cUser.isGM),
    wealth: Number(cActor?.system?.wealth?.value) || 0, inCombat: inCombat(order.customerActorId), time: cActor ? downtimeStatus(cActor) : null };
  let fixer;
  if (order.fixerActorId) {
    const fUser = game.users.get(order.fixerUserId), fActor = game.actors.get(order.fixerActorId);
    // Membership is judged for the buying CHARACTER and the Fixer CHARACTER, not just their users.
    const ok = eligibleFixers({ userId: order.customerUserId, actorId: order.customerActorId }, groups().list, fixerCandidates(), assigned())
      .some((f) => f.actorId === order.fixerActorId && f.fixerUserId === order.fixerUserId);
    fixer = { exists: fActor?.type === 'character', ownedByAuthor: !!(fUser && fActor?.testUserPermission(fUser, 'OWNER')), sameGroup: ok,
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
  // Days come out of Crew Tools first (tagged, so they are found again); then our hours bank and the mark, together.
  const spent = t.drawDays > 0 ? await spendDays(actor, t.drawDays, order.id, `${order.line.name} ×${order.line.qty}`) : (findSpend(actor.id, order.id)?.days ?? 0);
  const bank = Math.round((h.bank + spent * 8 - t.hours) * 100) / 100;
  if (bank < 0) throw new Error(`The hours do not add up (bank ${h.bank}h, drew ${spent} day(s), needs ${t.hours}h).`);
  await actor.update({ [`flags.${MOD}.hours`]: { bank, tx: { ...h.tx, [order.id]: t.hours } } }, { render: false });
}

function walletUpdate(actor, w, orderId) {
  let value = Number(actor.system?.wealth?.value) || 0;
  const lines = [...(actor.system?.wealth?.transactions ?? [])];
  for (const [delta, reason] of w.lines) {
    value += delta;
    const key = delta >= 0 ? 'CPR.ledger.increaseSentence' : 'CPR.ledger.decreaseSentence';
    lines.push([game.i18n.format(key, { property: 'wealth', amount: Math.abs(delta), total: value }), reason]);
  }
  if (value < 0) throw new Error(`${actor.name} can no longer cover this (${eb(value)} after payment).`);
  return { _id: actor.id, 'system.wealth.value': value, 'system.wealth.transactions': lines, [`flags.${MOD}.paid.${orderId}`]: w.delta };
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
  const data = doc.toObject(); delete data._id;
  data.flags = { ...(data.flags ?? {}), [MOD]: { order: order.id } };
  if (stackable) data.system.amount = plan.deliver.amount;
  // CPRsplitStack: RED must not merge this into an existing stack, or the order mark would be lost.
  await actor.createEmbeddedDocuments('Item', Array.from({ length: want - have }, () => foundry.utils.deepClone(data)), { CPRsplitStack: true });
}

/** Am I still the one carrying this order? (A later resume by another client takes it away from me.) */
function stillMine(orderId, myResume) {
  const newest = Math.max(0, ...allEvents().filter((e) => e.orderId === orderId && e.type === 'resume').map((e) => e.rev ?? 0));
  if (newest !== myResume) throw new Interrupted('another executor took over');
}
async function runLive(order, plan, attempt, myResume) {
  const done = { ...order.steps };
  const mark = async (step) => { await append('step', order.id, { step, attempt }, attempt * 10 + STEP[step], `Done: ${step}`); done[step] = true; if (testing.failAfter === step) { testing.failAfter = null; throw new Interrupted(`test stop after ${step}`); } };
  try {
    if (testing.failAfter === 'claim') { testing.failAfter = null; throw new Interrupted('test stop after claim'); }
    if (!done.time) {
      try { stillMine(order.id, myResume); await stepTime(order, plan); }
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
    if (!done.wallet) { stillMine(order.id, myResume); await stepWallet(order, plan); await mark('wallet'); }
    if (!done.item) { stillMine(order.id, myResume); await stepItem(order, plan); await mark('item'); }
    stillMine(order.id, myResume);
    await append('settled', order.id, { ok: true, simulated: false, result: { ...publicPlan(plan), simulated: false }, gmOnly: plan }, 0,
      `Settled: ${order.line.name} ×${order.line.qty}, ${eb(plan.charge)}.`);
  } catch (e) {
    if (e instanceof Interrupted) { warn(`order ${order.id}: ${e.message}`); return; }
    // Something no longer adds up after the claim. Isolate it for the GM with exactly what did and did not happen.
    const progress = ['time', 'wallet', 'item'].map((s) => `${s}: ${done[s] ? 'done' : 'not done'}`).join(', ');
    await append('settled', order.id, { ok: false, simulated: false, result: { ok: false, simulated: false, problems: [`Settlement stopped: ${e.message}`, `Steps — ${progress}.`] } }, 0, `Stopped: ${e.message} (${progress})`);
  }
}

/* ---------------- one pass over one order ---------------- */

async function previewFinish(order) {
  let plan;
  try { plan = buildPlan(order, { ...(await facts(order)), live: false }); } catch (e) { plan = { ok: false, problems: [`Could not check this order: ${e.message}`] }; }
  if (plan.wait) plan = { ok: false, problems: plan.problems }; // only reached for an already claimed preview
  await append('settled', order.id, { ok: !!plan.ok, simulated: true, result: { ...publicPlan(plan), simulated: true }, gmOnly: plan },
    0, plan.ok ? `Settlement preview OK: ${order.line.name} ×${order.line.qty}, ${eb(plan.charge)}. Nothing was moved.` : `Settlement refused: ${plan.problems.join(' ')}`);
}

async function step(order) {
  if ((order.state === STATE.REQUESTED || order.state === STATE.READY) && !order.approved) {
    const status = resolveOverride({ uuid: order.line.uuid, pack: packOf(order.line.uuid) }, setting('overrides')).status;
    if (status === 'restricted') { await append('hold', order.id, { reason: 'Restricted item: needs GM approval.' }, 0, `Held for GM approval: ${order.line.name}`); return; }
  }
  if (order.state === STATE.READY) {
    const f = await facts(order);
    // An order asked for as live never quietly becomes a preview, and a preview never becomes live.
    if (order.live && !f.live) { await setWait(order.id, { kind: 'live-off', reason: 'This order was placed as a live order, and live settlement is now off for these characters.' }); return; }
    let plan;
    try { plan = buildPlan(order, f); } catch (e) { plan = { ok: false, problems: [`Could not check this order: ${e.message}`] }; }
    if (plan.wait) { await setWait(order.id, { kind: plan.wait, reason: plan.problems.join(' ') }); return; } // stays Ready; nothing moves
    if (plan.needsApproval) return;
    const attempt = order.attempt;
    // After a release (Crew Tools refused the spend) try again later, not on every change: 5 minutes per earlier attempt.
    if (attempt > 0 && Date.now() - order.updated < Math.min(attempt, 12) * 300000 && !testing.noBackoff) return;
    const won = await append('settling', order.id, { live: !!f.live, simulated: !f.live, plan: f.live && plan.ok ? plan : null }, attempt, `Settling ${order.line.name} ×${order.line.qty}${f.live ? ' (live)' : ' (preview)'}`);
    if (!won) return; // another GM client has it
    await setWait(order.id, null);
    if (!f.live) return previewFinish(order);
    if (!plan.ok) { await append('settled', order.id, { ok: false, simulated: false, result: { ok: false, simulated: false, problems: plan.problems } }, 0, `Settlement refused: ${plan.problems.join(' ')}`); return; }
    await runLive({ ...order, steps: {} }, plan, attempt, 0);
  } else if (order.state === STATE.SETTLING && Date.now() - (order.claimedAt ?? 0) > testing.stuckMs) {
    if (!order.claim?.live) return previewFinish(order); // a preview has no side effects: just complete it
    if (!order.claim.plan) return;
    const n = order.resumes + 1;
    const won = await append('resume', order.id, { by: game.user.id }, n, `Taking over an interrupted settlement (attempt ${n}).`);
    if (won) await runLive(order, order.claim.plan, order.attempt, n);
  }
}

export function reconcile(reason = '') {
  if (!isExecutor()) return Promise.resolve();
  queue = queue.then(async () => {
    try {
      const made = await provision();
      if (made.created) log(`set up ${made.created} record(s)`);
      for (const order of allOrders()) { try { await step(order); } catch (e) { warn(`order ${order.id}`, e); } }
    } catch (e) { warn('reconcile', reason, e); }
  });
  return queue;
}
/** Coalesce bursts of changes into one pass. */
export function scheduleReconcile(reason, delay = 250) {
  if (!isExecutor()) return;
  clearTimeout(timer); timer = setTimeout(() => reconcile(reason), delay);
}
/** Anything still open that a later pass could move along? (Avoids work when the world is idle.) */
export const hasOpenWork = () => allOrders().some((o) => o.state === STATE.READY || o.state === STATE.SETTLING);

/** Explicit GM decisions (the exception queue). */
export async function gmDecide(order, decision, reason = '') {
  if (!game.user.isGM) throw new Error('Only a GM can do that.');
  const label = { approve: 'Approved', reject: 'Not approved', close: 'Closed' }[decision];
  if (!label) throw new Error('Unknown decision.');
  await append(decision, order.id, { reason }, 0, `${label} by ${game.user.name}${reason ? `: ${reason}` : ''}`);
  scheduleReconcile('gm decision');
}
