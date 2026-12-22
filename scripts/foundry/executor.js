/**
 * foundry/executor.js — the one authority. Runs on GM clients only; players never settle anything.
 * It needs no GM click: it reconciles on connect and whenever a record appears. Two GM clients (or two tabs of
 * one GM) may both run it: each step is claimed by creating a ledger page with a fixed id, which the server
 * accepts exactly once.
 * 0.1.x: settlement is a validated preview (SIMULATED). It reads wallets and downtime and writes neither.
 */
import { MOD, SIMULATED, setting, log, warn } from './config.js';
import { STATE } from '../core/orders.js';
import { buildPlan, publicPlan } from '../core/settlement.js';
import { resolveOverride } from '../core/overrides.js';
import { eligibleFixers } from '../core/groups.js';
import { append, allOrders, provision } from './store.js';
import { resolveProduct, packOf, priceTiers } from './catalogue.js';
import { groups, fixerCandidates, operatorRank } from './crew.js';
import { downtimeDays, hoursBank } from './downtime.js';

const STUCK_MS = 15000;
let queue = Promise.resolve(), timer = null;

export const isExecutor = () => game.user.isGM;
export const executorOnline = () => game.users.some((u) => u.active && u.isGM && game.modules.get(MOD)?.active);

const inCombat = (actorId) => game.combats.some((c) => c.started && c.combatants.some((cb) => cb.actorId === actorId));

async function facts(order) {
  const product = await resolveProduct(order.line.uuid);
  const cUser = game.users.get(order.customerUserId), cActor = game.actors.get(order.customerActorId);
  const customer = { exists: cActor?.type === 'character', ownedByAuthor: !!(cUser && cActor?.testUserPermission(cUser, 'OWNER') && !cUser.isGM),
    wealth: Number(cActor?.system?.wealth?.value) || 0, inCombat: inCombat(order.customerActorId), days: cActor ? downtimeDays(cActor.id) : null, bank: hoursBank(cActor) };
  let fixer;
  if (order.fixerActorId) {
    const fUser = game.users.get(order.fixerUserId), fActor = game.actors.get(order.fixerActorId);
    const ok = eligibleFixers(order.customerUserId, groups().list, fixerCandidates()).some((f) => f.actorId === order.fixerActorId && f.fixerUserId === order.fixerUserId);
    fixer = { exists: fActor?.type === 'character', ownedByAuthor: !!(fUser && fActor?.testUserPermission(fUser, 'OWNER')), sameGroup: ok,
      wealth: Number(fActor?.system?.wealth?.value) || 0, rank: operatorRank(fActor), days: fActor ? downtimeDays(fActor.id) : null, bank: hoursBank(fActor) };
  }
  return { product, customer, fixer, overrides: setting('overrides'), tiers: await priceTiers(), options: { requireSources: setting('requireSources') } };
}

async function finish(order) {
  let plan;
  try { plan = buildPlan(order, await facts(order)); } catch (e) { plan = { ok: false, problems: [`Could not check this order: ${e.message}`] }; }
  await append('settled', order.id, { ok: !!plan.ok, simulated: SIMULATED, result: { ...publicPlan(plan), simulated: SIMULATED }, gmOnly: plan },
    0, plan.ok ? `Settlement preview OK: ${order.line.name} ×${order.line.qty}, ${plan.charge}eb. Nothing was moved.` : `Settlement refused: ${plan.problems.join(' ')}`);
}

async function step(order) {
  if ((order.state === STATE.REQUESTED || order.state === STATE.READY) && !order.approved) {
    const status = resolveOverride({ uuid: order.line.uuid, pack: packOf(order.line.uuid) }, setting('overrides')).status;
    if (status === 'restricted') { await append('hold', order.id, { reason: 'Restricted item: needs GM approval.' }, 0, `Held for GM approval: ${order.line.name}`); return; }
  }
  if (order.state === STATE.READY) {
    const won = await append('settling', order.id, { simulated: SIMULATED }, 0, `Settling ${order.line.name} ×${order.line.qty}`);
    if (won) await finish(order); // lost: another GM client has it
  } else if (order.state === STATE.SETTLING && SIMULATED && Date.now() - (order.claimedAt ?? 0) > STUCK_MS) {
    await finish(order); // a preview has no side effects, so an interrupted one is simply completed. Live settlement will isolate instead.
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
/** Coalesce bursts of record changes into one pass. */
export function scheduleReconcile(reason) {
  if (!isExecutor()) return;
  clearTimeout(timer); timer = setTimeout(() => reconcile(reason), 250);
}

/** Explicit GM decisions (the exception queue). */
export async function gmDecide(order, decision, reason = '') {
  if (!game.user.isGM) throw new Error('Only a GM can do that.');
  const label = { approve: 'Approved', reject: 'Not approved', close: 'Closed' }[decision];
  if (!label) throw new Error('Unknown decision.');
  await append(decision, order.id, { reason }, 0, `${label} by ${game.user.name}${reason ? `: ${reason}` : ''}`);
  scheduleReconcile('gm decision');
}
