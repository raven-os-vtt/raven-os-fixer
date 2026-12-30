/** Helpers for a job from several places and in parts (0.26.0). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { start, run, L, PISTOL, RIFLE, KEVLAR, TOOL, KNIFE, OPEN, askList, npcList, payAll, job, buy, has, money, spent, shelf, askFrom, haggle, MOD, sum } from './list.mjs';
import { quoteFor } from '../../scripts/core/settlement.js';
import { nextBuy, termsFor, lotsOf, dropTerms } from '../../scripts/core/job.js';
import { lineSupplier, liveDrop } from '../../scripts/core/requisition.js';
import { STARTERS } from '../../scripts/core/merchants.js';
export * from './list.mjs';
export const M = 'rfxBrassTacks';
export const stock = async (w, by) => { await w.gm.game.settings.set(MOD, 'merchants', { v: 1, list: STARTERS.map((m) => ({ ...m, ...(by[m.id] ? { stock: Object.entries(by[m.id]).map(([uuid, qty]) => ({ uuid, qty })) } : {}) })) }); for (const id of Object.keys(by)) await w.gm.merchants.grantContact('IVARS', id); await w.settle(); };
/** from: [[part, qty, source, supplier?]] : what he takes from where, each supplier one purchase. */
export async function lockUnits(w, from, { id = 'j1', deals = {}, handoff = 'delivery', met = false, rate = { kind: 'flat', n: 100 } } = {}) {
  const o = job(w, id), by = new Map();
  for (const [part, qty, source, as] of from) { const line = o.lines.find((l) => l.id === part), l = { ...line, qty, source }, s = as ?? lineSupplier(source, line); by.set(s, [...(by.get(s) ?? []), l]); }
  const buys = [...by].map(([supplier, lines]) => { const bid = nextBuy(o, supplier), t = o.tries[supplier], d = deals[supplier], b = { id: bid, lines, source: lines[0].source, haggle: { buy: t?.purchase === bid ? t : null }, deal: d ? 'extra' : 'off', extraPart: d ?? null }, q = quoteFor(b);
    return { id: bid, supplier, lines: lines.map((l) => ({ part: l.id, qty: l.qty, price: l.unitPrice, source: l.source })), deal: b.deal, extra: b.extraPart, total: q.total, hours: q.hours }; });
  const terms = { handoff: o.npc ? handoff : null, met, rate: o.npc && handoff === 'delivery' ? rate : null }; await w.steven.store.appendNext('locksplit', id, { ...terms, total: termsFor(o, terms).charge, buys }); await w.settle(); await run(w);
}
/** units: [[part, qty]] taken from his lots in order, or with a supplier. */
export function unitsFor(w, list, id = 'j1') { const lots = lotsOf(job(w, id)).map((l) => ({ ...l })), out = []; for (const [part, qty, supplier] of list) { let n = qty; for (const l of lots.filter((x) => x.part === part && (!supplier || x.from.includes(supplier)))) { const k = Math.min(n, l.free); if (k > 0) { out.push({ part, from: l.from, qty: k }); l.free -= k; n -= k; } } if (n) throw new Error(`only ${qty - n} of ${qty} ${part}`); } return out; }
export async function send(w, list, { id = 'j1', met = false, hand = false, total } = {}) { const units = Array.isArray(list[0]) ? unitsFor(w, list, id) : list, t = dropTerms(job(w, id), units, met); await w.steven.store.appendNext('deliver', id, { units, met, ...(hand ? { hand } : {}), total: total ?? t.total }); await w.settle(); await run(w); return t; }
/** The client pays for what is in front of them. */
export async function pay(w, id = 'j1') { const o = job(w, id), d = liveDrop(o); if (o.npc) await w.gm.executor.gmStand(id, 'npc'); else await w.peon.store.appendNext('receive', d.id, { attempt: d.attempt, total: d.charge, where: 'fixer' }); await w.settle(); await run(w); }
export async function bring(w, list, x = {}) { await send(w, list, x); await pay(w, x.id); }
export async function partly(w, { npc = null, lines, total, id = 'j1' } = {}) {
  if (npc) { await w.gm.store.append(lines.length > 1 ? 'npclist' : 'npcsplit', id, { fixerActorId: 'IVARS', fixerUserId: 'steven', routeId: 'fixer:IVARS', npc: { name: 'Cog', handoff: 'either', bonus: 0, condition: true, opponent: { label: 'Regular', base: 10 }, notes: '', ...npc }, who: 'Cog', lines, total: total ?? sum(lines), parts: true, delivery: { kind: 'npc' }, live: true }); await w.settle(); await w.steven.store.append('take', id, {}); await w.settle(); return; }
  await w.peon.store.append(lines.length > 1 ? 'listrequest' : 'splitrequest', id, { customerActorId: 'RONIN', fixerActorId: 'IVARS', fixerUserId: 'steven', routeId: 'fixer:IVARS', who: 'Ronin', lines, total: total ?? sum(lines), parts: true, delivery: { kind: 'inventory' }, live: true }); await w.settle();
}
/** Is every wallet, sheet, hour and mark as it was at the start? */
export const marks = (w) => Object.values(w.s.world.actors).flatMap((a) => a.items).filter((i) => i.flags?.[MOD]?.hold).length;
export const state = (w, id = 'j1') => { const o = job(w, id); return [o.state, o.drops.map((d) => d.state)]; };
export const AMMO = { uuid: 'Compendium.sim.gear.Item.ammo', name: 'Basic Rifle Ammo', type: 'ammo', price: 10, amount: 10, variety: 'rifle' };
export const AMMOS = (qty) => ({ uuid: AMMO.uuid, name: AMMO.name, img: '', type: 'ammo', trade: 'weapons', unitPrice: 10, qty, unitSize: 10 });

/* ---------------- a browser that dies ---------------- */
/** In parts, with everything in it: his own rifle, two purchases of the same pistol, ammunition cut from a stack, two deliveries. `undo`: takes one delivery back, or the whole job. */
export async function dyingParts(n, { npc, undo = null, lost = false }) {
  const w = await start({ products: [AMMO] }), mine = { _id: 'mine', type: 'weapon', name: 'Assault Rifle', system: { price: { market: 500 } }, flags: {}, _stats: { compendiumSource: RIFLE.uuid } }; for (const c of [w.s, w.gm, w.steven, w.peon]) c.world.actors.IVARS.items.push(structuredClone(mine));
  let count = 0, dead = false, armed = false, tell; const gone = new Promise((r) => { tell = r; }), real = w.s.run.bind(w.s), first = w.gm;
  w.s.run = (user, op) => { if (user === 'gm' && armed && !dead && ++count === n) { dead = true; tell(); if (!lost) real(user, op); first.close(); throw new Error('gone'); } return real(user, op); };
  const drive = async () => { for (let i = 0; i < 4; i++) { if (!dead) { await Promise.race([w.gm.executor.reconcile(), gone]); await w.settle(); } if (dead && w.gm === first) { w.gm = await w.join('gm2'); await w.takeOver(w.gm); } if (w.gm !== first) await w.takeOver(w.gm); } };
  const live = () => liveDrop(job(w, 'j1', w.steven));
  await partly(w, { npc: npc ? { bonus: 50 } : null, lines: [L(RIFLE), L(PISTOL, 4), AMMOS(3)], total: 930 }); const o = job(w), pick = w.steven.own.ownChoices({ ...o, line: o.lines[0] }, { ...RIFLE, kind: { hard: {}, soft: {} } }).find((c) => !c.no);
  await lockUnits(w, [['L1', 1, { kind: 'own', from: pick.from, items: pick.items }], ['L2', 2, OPEN], ['L3', 3, OPEN]]); await lockUnits(w, [['L2', 2, OPEN]]); armed = true;
  const go = async (list, met) => { const units = unitsFor(w, list), t = dropTerms(job(w, 'j1', w.steven).claim?.plan ? job(w, 'j1', w.steven) : job(w), units, met); await w.steven.store.appendNext('deliver', 'j1', { units, met, total: t.total }); await w.settle(); await drive();
    const d = live(); if (!d) throw new Error('no delivery'); if (npc) { for (let i = 0; i < 4 && live() && !live().hands.npc; i++) { if (!dead) await Promise.race([w.gm.executor.gmStand('j1', 'npc').catch(() => {}), gone]); else await w.gm.executor.gmStand('j1', 'npc').catch(() => {}); await drive(); } } else await w.peon.store.appendNext('receive', d.id, { attempt: d.attempt, total: d.charge, where: 'fixer' }); await w.settle(); await drive(); };
  await go([['L1', 1], ['L2', 3], ['L3', 1]], true); await go([['L2', 1], ['L3', 2]], false);
  if (undo) { const id = undo === 'all' ? 'j1' : 'j1-m1'; await Promise.race([w.gm.executor.gmUndo(id).catch(() => {}), gone]); await w.settle(); await drive(); const x = w.gm.store.findOrder(id); if (x.state === 'delivered') { await w.gm.executor.gmUndo(id); await drive(); } }
  const j = job(w), it = (a) => w.A(a).items.filter((i) => i.type !== 'role'), r = JSON.stringify([j.state, j.drops.map((d) => d.state), money(w), spent(w), has(w, 'IVARS'), has(w, 'RONIN'), w.A('IVARS').system.wealth.transactions.length, w.A('RONIN').system.wealth.transactions.length, marks(w), it('IVARS').filter((i) => i.flags?.[MOD]?.hold?.includes('-m')).length]); w.close(); return { r, count };
}
export const dies = (name, x, step) => test(name, async () => { const good = await dyingParts(1e9, x); assert.ok(good.count > 20); for (let n = 1; n <= good.count; n += process.env.RFX_LONG ? 1 : step) for (const lost of [false, true]) { const r = await dyingParts(n, { ...x, lost }); assert.equal(r.r, good.r, `write ${n}${lost ? ', lost' : ''}`); } });
