/** Helpers for a requisition with several things on it (0.25.0): asking, locking in with the quote the window would show, paying, meeting. */
import { world, MOD, RIFLE, KEVLAR } from './world.mjs';
import { quoteFor } from '../../scripts/core/settlement.js';
import { nextBuy, termsFor } from '../../scripts/core/job.js';
import { lineSupplier } from '../../scripts/core/requisition.js';
import { coversList } from '../../scripts/core/haggle.js';
import { dealerPrice, atDealer } from '../../scripts/core/deal.js';
export const PISTOL = { uuid: 'Compendium.sim.gear.Item.pistol', name: 'Heavy Pistol', type: 'weapon', price: 100 };
export const KNIFE = { uuid: 'Compendium.sim.gear.Item.knife', name: 'Light Melee Weapon', type: 'weapon', price: 50 };
export const TOOL = { uuid: 'Compendium.sim.gear.Item.tool', name: 'Tech Tool', type: 'gear', price: 100 };
export const SNIPER = { uuid: 'Compendium.sim.gear.Item.sniper', name: 'Sniper System', type: 'weapon', price: 1000 };
export const trade = (p) => ({ weapon: 'weapons', armor: 'armor', gear: 'gear' })[p.type];
export const L = (p, qty = 1) => ({ uuid: p.uuid, name: p.name, img: '', type: p.type, trade: trade(p), unitPrice: p.price, qty, unitSize: 1 });
export { RIFLE, KEVLAR, MOD };
export const sum = (lines) => lines.reduce((n, l) => n + l.unitPrice * l.qty, 0);
export const job = (w, id = 'j1', c = w.gm) => c.store.allOrders().find((o) => o.id === id);
export const buy = (w, supplier, id = 'j1', c = w.gm) => job(w, id, c).buys.filter((b) => b.supplier === supplier).at(-1);
export const openTrade = { rifle: 'open_weapons' };
export const start = (x = {}) => world({ buyer: 20000, fixer: 20000, days: 30, handOff: true, ...x, products: [PISTOL, KNIFE, TOOL, SNIPER, ...(x.products ?? [])].map((p) => ({ ...p })) }); // copies: a test may change a price
export const run = async (w) => { for (let i = 0; i < 3; i++) { await w.gm.executor.reconcile(); await w.settle(); } };
/** A crewmate asks the Fixer for a list. */
export async function askList(w, lines, { id = 'j1', total = sum(lines), who = w.peon } = {}) {
  await who.store.append('listrequest', id, { customerActorId: 'RONIN', fixerActorId: 'IVARS', fixerUserId: 'steven', routeId: 'fixer:IVARS', who: 'Ronin', lines, total, delivery: { kind: 'inventory' }, live: true }); await w.settle(); }
/** A GM posts a list for a client, and the Fixer takes it. */
export async function npcList(w, lines, { id = 'j1', total = sum(lines), npc = {}, take = true } = {}) {
  await w.gm.store.append('npclist', id, { fixerActorId: 'IVARS', fixerUserId: 'steven', routeId: 'fixer:IVARS', npc: { name: 'Cog', handoff: 'either', bonus: 0, condition: true, opponent: { label: 'Regular', base: 10 }, notes: '', ...npc }, lines, total, delivery: { kind: 'npc' }, live: true });
  await w.settle(); if (take) { await w.steven.store.append('take', id, {}); await w.settle(); } }
/** What "Lock it in" writes: `from` says per line id where it comes from ({ kind, merchantId, week } or own); lines left out stay open. */
export function lockIn(w, from, { id = 'j1', deals = {}, handoff = 'collection', met = false, rate = null, total, prices = {}, quotes = {}, c = w.steven } = {}) {
  const o = job(w, id, c), by = new Map();
  for (const [part, source] of Object.entries(from)) { const line = o.lines.find((l) => l.id === part), l = { ...line, unitPrice: prices[part] ?? line.unitPrice, source }, s = lineSupplier(source, line); by.set(s, [...(by.get(s) ?? []), l]); }
  const buys = [...by].map(([supplier, lines]) => { const bid = nextBuy(o, supplier), t = o.tries[supplier], d = deals[supplier], b = { id: bid, lines, source: lines[0].source, haggle: { buy: t?.purchase === bid ? t : null }, deal: d ? 'extra' : 'off', extraPart: d ?? null }, q = { ...quoteFor(b), ...(quotes[supplier] ?? {}) };
    return { id: bid, supplier, lines: lines.map((l) => ({ part: l.id, price: l.unitPrice, source: l.source })), deal: b.deal, extra: b.extraPart, total: q.total, hours: q.hours }; });
  const terms = { handoff: o.npc ? handoff : null, met, rate }; return { rev: (o.claim ? 1000 : 0) + c.store.allEvents().filter((e) => e.type === 'lock' && e.orderId === id).length, data: { ...terms, total: total ?? termsFor(o, terms).charge, buys } };
}
export async function lock(w, from, x = {}) { const l = lockIn(w, from, x), ok = await (x.c ?? w.steven).store.append('lock', x.id ?? 'j1', l.data, l.rev); await w.settle(); return ok; }
/** One Haggle with a supplier, over the parts he would buy there. */
export async function haggle(w, supplier, parts, { id = 'j1', mine = 30, c = w.steven, rank = 6, merchantId = supplier.startsWith('open') ? null : supplier } = {}) {
  const o = job(w, id, c), ok = await c.store.append('haggle', id, { side: 'buy', supplier, mine, theirs: 10, rank, opponent: supplier, merchantId, ...coversList(nextBuy(o, supplier), o.lines.filter((l) => parts.includes(l.id))), hours: 0.5 }, `buy:${supplier}`); await w.settle(); return ok; }
/** He pays every dealer who waits for him, or only this one. */
export async function payAll(w, { id = 'j1', only = null, deal } = {}) {
  for (const b of job(w, id).buys.filter((x) => atDealer(x) && !x.buy && (!only || x.supplier === only))) { const d = deal ?? b.deal; await w.steven.store.appendNext('buy', b.id, { attempt: b.attempt, total: dealerPrice(b, d), deal: d, ...(d === 'extra' ? { extra: b.extraPart } : {}) }); }
  await w.settle(); await run(w); }
export async function meet(w, id = 'j1') { const o = job(w, id), at = w.steven.goods.whereIs(job(w, id, w.steven)).at; await w.steven.store.appendNext('give', id, { attempt: o.attempt, where: at }); await w.settle(); if (o.npc) await w.gm.executor.gmStand(id, 'npc'); else { const b = job(w, id, w.peon); await w.peon.store.appendNext('receive', id, { attempt: b.attempt, total: b.charge, where: w.peon.goods.whereIs(b).at }); } await w.settle(); await run(w); }
export const OPEN = { kind: 'open' }, shelf = (m, w) => ({ kind: 'shelf', merchantId: m, week: Math.floor(w.s.world.time / 604800) }), askFrom = (m, w) => ({ kind: 'ask', merchantId: m, week: Math.floor(w.s.world.time / 604800) });
/** What they carry, by name, without the marks. */
export const has = (w, id) => Object.fromEntries(Object.entries(w.A(id).items.filter((i) => i.type !== 'role').reduce((m, i) => ({ ...m, [i.name]: (m[i.name] ?? 0) + (i.system?.amount ?? 1) }), {})).sort());
export const money = (w) => [w.eb('RONIN') - 20000, w.eb('IVARS') - 20000];
/** Work hours the Fixer has spent since the start. */
export const spent = (w, days = 30) => (days - w.daysOf('IVARS')) * 8 - w.bank('IVARS');

/* ---------------- a browser that dies ---------------- */
/** A job with everything in it: something of his own, a purchase with a free one, a second supplier, a trip. Whoever is the GM at that moment carries it on. */
export async function everything(w, { npc, drive, alive = () => new Promise(() => {}), arm = () => {} }) {
  if (npc) await npcList(w, [L(RIFLE), L(PISTOL, 5), L(TOOL, 2), L(RADIO)], { total: 1600, npc: { bonus: 50 } }); else await askList(w, [L(RIFLE), L(PISTOL, 5), L(TOOL, 2), L(RADIO)]);
  const o = job(w), pick = w.steven.own.ownChoices({ ...o, line: o.lines[0] }, { uuid: RIFLE.uuid, name: RIFLE.name, type: 'weapon', price: 500, kind: { hard: {}, soft: {} } }).find((c) => !c.no);
  await haggle(w, 'open_weapons', ['L2']); await lock(w, { L1: { kind: 'own', from: pick.from, items: pick.items }, L2: OPEN, L3: OPEN, L4: OPEN }, { deals: { open_weapons: 'L2' }, handoff: 'delivery', met: true, rate: { kind: 'flat', n: 100 } }); arm(); await drive();
  for (const b of job(w).buys.filter((x) => atDealer(x) && !x.buy)) await w.steven.store.appendNext('buy', b.id, { attempt: b.attempt, total: dealerPrice(b), deal: 'off' }); await w.settle(); await drive();
  const at = job(w, 'j1', w.steven); if (at.steps.stock) { await w.steven.store.appendNext('give', 'j1', { attempt: at.attempt, where: 'fixer' }); await w.settle(); }
  if (npc) { for (let i = 0; i < 4; i++) if (!job(w).hands.npc) await (w.gm.open ? Promise.race([w.gm.executor.gmStand('j1', 'npc').catch(() => {}), alive()]) : drive()); } else await w.peon.store.appendNext('receive', 'j1', { attempt: 0, total: 1700, where: 'fixer' }); await w.settle(); await drive();
}
export const RADIO = { uuid: 'Compendium.sim.gear.Item.radio', name: 'Radio Scanner', type: 'gear', price: 500 };
export const ready = async (x = {}) => { const w = await start({ products: [RADIO], ...x }); w.s.world.actors.IVARS.items.push({ _id: 'mine', type: 'weapon', name: 'Assault Rifle', system: { price: { market: 500 } }, flags: {}, _stats: { compendiumSource: RIFLE.uuid } }); for (const c of [w.gm, w.steven, w.peon]) c.world.actors.IVARS.items.push(structuredClone(w.A('IVARS').items.at(-1))); return w; };
/** How it has to come out, whatever happened on the way. */
export const result = (w) => { const o = job(w); return JSON.stringify([o.state, money(w), spent(w), has(w, 'IVARS'), has(w, 'RONIN'), w.A('IVARS').system.wealth.transactions.length, w.A('RONIN').system.wealth.transactions.length, o.buys.map((b) => [b.id, b.state]), w.A('IVARS').items.concat(w.A('RONIN').items).filter((i) => i.flags?.[MOD]?.hold).length]); };
/** The GM's browser dies at its n-th write (done, or lost on the way); another GM comes in and carries on. */
export async function dying(n, { npc, undo, lost = false }) {
  const w = await ready(); let count = 0, dead = false, armed = false, tell; const gone = new Promise((r) => { tell = r; }); const real = w.s.run.bind(w.s), first = w.gm;
  w.s.run = (user, op) => { if (user === 'gm' && armed && !dead && ++count === n) { dead = true; tell(); if (!lost) real(user, op); first.close(); throw new Error('gone'); } return real(user, op); };
  const drive = async () => { for (let i = 0; i < 4; i++) { if (!dead) { await Promise.race([w.gm.executor.reconcile(), gone]); await w.settle(); } if (dead && w.gm === first) { w.gm = await w.join('gm2'); await w.takeOver(w.gm); } if (w.gm !== first) await w.takeOver(w.gm); } };
  await everything(w, { npc, drive, alive: () => gone, arm: () => { armed = true; } }); if (undo) { await Promise.race([w.gm.executor.gmUndo('j1').catch(() => {}), gone]); await drive(); if (job(w).state === 'delivered') await w.gm.executor.gmUndo('j1'); await drive(); }
  const r = result(w); w.close(); return { r, count };
}
