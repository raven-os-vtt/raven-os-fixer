/** 0.25.0 (step C2): several things on one requisition. One client, one total, one meeting; one purchase for every supplier. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { start, run, askList, npcList, lockIn, lock, haggle, payAll, meet, L, sum, RIFLE, KEVLAR, PISTOL, KNIFE, TOOL, SNIPER, OPEN, shelf, askFrom, job, buy, has, money, spent, MOD } from './sim/list.mjs';
import { divide, shareOut, readLines, asOne, buyId } from '../scripts/core/requisition.js';
import { purchaseHours } from '../scripts/core/hours.js';
import { openLines, allThere, nextBuy, foldAll } from '../scripts/core/job.js';
import { forPlayer, actionsFor, gmQueue } from '../scripts/core/orders.js';
import { dealerPrice, trackOf, stage } from '../scripts/core/deal.js';
import { shelfOf, STARTERS } from '../scripts/core/merchants.js';

const M = 'rfxBrassTacks', M2 = 'rfxSwitchback';
/** Two gun dealers he knows and trusts, with these on their shelves every week. */
const shops = async (w, stock = {}, more = {}) => { const put = (s) => Object.entries(s).map(([k, qty]) => ({ uuid: { pistol: PISTOL, rifle: RIFLE, knife: KNIFE, sniper: SNIPER, kevlar: KEVLAR }[k].uuid, qty }));
  const none = { pistol: 0, rifle: 0, knife: 0, sniper: 0 };
  await w.gm.game.settings.set(MOD, 'merchants', { v: 1, list: STARTERS.map((m) => ({ ...m, ...(m.id === M ? { stock: put({ ...none, ...stock }) } : m.id === M2 ? { stock: put({ ...none, ...more }) } : {}) })) });
  for (const id of [M, M2]) await w.gm.merchants.grantContact('IVARS', id); await w.settle(); };
const states = (w) => job(w).buys.map((b) => `${b.supplier}:${b.state}`);

/* ---------------- the numbers ---------------- */
test('the agreed total is divided once, by market price, in whole eurobucks (the two cases of the plan, and 3,000 random lists)', () => {
  const two = [{ id: 'L1', ...L(PISTOL, 5) }, { id: 'L2', ...L(PISTOL, 1), uuid: 'x' }];
  assert.deepEqual(shareOut(two, 500).map((x) => x.agreed), [417, 83]); assert.deepEqual(shareOut(two, 502).map((x) => x.agreed), [418, 84]); assert.deepEqual(shareOut(two, 500)[0].each, [84, 84, 83, 83, 83]);
  let seed = 7; const r = (n) => (seed = (seed * 48271) % 2147483647) % n;
  for (let i = 0; i < 3000; i++) { const lines = Array.from({ length: 2 + r(8) }, (_, k) => ({ id: `L${k}`, unitPrice: [0, 10, 20, 50, 100, 500, 1000][r(7)], qty: 1 + r(9) })), total = r(20000), s = shareOut(lines, total); assert.equal(s.reduce((n, x) => n + x.agreed, 0), total); for (const [k, x] of s.entries()) { assert.equal(x.each.length, lines[k].qty); assert.equal(x.each.reduce((n, y) => n + y, 0), x.agreed); assert.ok(x.agreed >= 0); } }
  assert.deepEqual(divide(5, [0, 0]), [3, 2]); assert.deepEqual(shareOut([{ id: 'a', unitPrice: 500, qty: 1 }, { id: 'b', unitPrice: 50, qty: 3 }], 650).map((x) => x.agreed), [500, 150], 'at the market price everybody pays exactly that');
});
test('a list is 2 to 20 different things; anything else is no list', () => {
  const l = [L(PISTOL, 5), L(RIFLE)]; assert.deepEqual(readLines(l).map((x) => x.id), ['L1', 'L2']); assert.deepEqual([asOne(readLines(l)).name, asOne(readLines(l)).unitPrice], ['6 items', 1000]);
  for (const bad of [null, [], [l[0]], [l[0], l[0]], [l[0], { ...l[1], qty: 0 }], [l[0], { ...l[1], unitPrice: 1.5 }], [l[0], { ...l[1], qty: 100 }], Array.from({ length: 21 }, (_, i) => ({ ...l[0], uuid: `u${i}` }))]) assert.equal(readLines(bad), null);
});
test('one search for everything from one supplier: longest first, in groups of five; the shelf costs no search, asking halves the longest group (D30)', () => {
  const g = (category, qty, kind = 'open') => ({ category, qty, kind }), h = (...l) => purchaseHours(l) - 0.5;
  assert.equal(h(g('expensive', 1), g('premium', 4)), 4); assert.equal(h(g('premium', 5), g('expensive', 1)), 6); assert.equal(h(g('premium', 12)), 6); assert.equal(h(g('expensive', 3), g('premium', 3), g('costly', 5)), 4 + 2 + 1); assert.equal(h(g('expensive', 2, 'shelf'), g('premium', 2, 'shelf')), 0);
  assert.equal(h(g('expensive', 2, 'shelf'), g('premium', 6, 'ask')), 1 + 2); assert.equal(h(g('expensive', 1, 'ask'), g('premium', 6, 'ask')), 2 + 2); assert.equal(purchaseHours([g('expensive', 1, 'own')]), 0);
  assert.ok(purchaseHours([g('expensive', 1), g('premium', 4)]) < purchaseHours([g('expensive', 1)]) + purchaseHours([g('premium', 4)]), 'together is one search and one contact');
});

/* ---------------- one job from start to end ---------------- */
test('three things from one trade: one contact, one arrival with the slowest, one payment, one try; then the whole list at once', async () => {
  const w = await start({ lead: { premium: 12, expensive: 24, costly: 6 } }); await askList(w, [L(PISTOL, 5), L(RIFLE), L(KNIFE)]); await haggle(w, 'open_weapons', ['L1', 'L2', 'L3']); assert.equal(job(w).tries.open_weapons.covers.length, 3);
  await lock(w, { L1: OPEN, L2: OPEN, L3: OPEN }); await run(w); let o = job(w), b = o.buys[0]; assert.deepEqual([o.buys.length, o.state, stage(o), b.paused.kind, b.quote.total, b.eta.at - b.eta.from], [1, 'settling', 'parts', 'transit', 945, 24 * 3600]); assert.equal(spent(w), 0.5 + 4 + 2 + 0.5, 'the Haggle; rifle with four pistols, a pistol with the knife; one contact');
  await w.pass(23); assert.equal(job(w).buys[0].paused.kind, 'transit'); await w.pass(2); assert.equal(job(w).buys[0].paused.kind, 'found'); await payAll(w); assert.deepEqual(money(w), [0, -945]); assert.equal(w.A('IVARS').system.wealth.transactions.length, 1); assert.deepEqual(has(w, 'IVARS'), { 'Assault Rifle (for Ronin)': 1, 'Heavy Pistol (for Ronin)': 5, 'Light Melee Weapon (for Ronin)': 1 });
  assert.equal(stage(job(w)), 'has'); await meet(w); o = job(w); assert.deepEqual([o.state, ...money(w)], ['delivered', -1050, 105]); assert.deepEqual(has(w, 'RONIN'), { 'Assault Rifle': 1, 'Heavy Pistol': 5, 'Light Melee Weapon': 1 }); assert.deepEqual(has(w, 'IVARS'), {});
  const rec = w.gm.store.allEvents().find((e) => e.type === 'settled' && e.orderId === 'j1').gmOnly; assert.equal(rec.supplierCost, 945); assert.deepEqual(rec.receipt.units.map((u) => [u.part, u.qty, u.agreed, u.from]), [['L1', 5, 500, b.id], ['L2', 1, 500, b.id], ['L3', 1, 50, b.id]]); w.close();
});
test('guns and armor are two dealers: each is paid on its own, and nobody meets the client before both are there', async () => {
  const w = await start({ lead: { expensive: 24 } }); await npcList(w, [L(RIFLE), L(TOOL, 2), L(KEVLAR)], { total: 1000 }); await lock(w, { L1: OPEN, L2: OPEN, L3: OPEN }, { handoff: 'delivery', rate: { kind: 'pct', n: 10 } }); await run(w); let o = job(w);
  assert.deepEqual(states(w), ['open_weapons:settling', 'open_gear:delivered', 'open_armor:delivered'], 'up to 100eb a piece there is no dealer to meet'); assert.deepEqual([o.charge, o.fee.total, o.steps.time], [1100, 100, undefined]); assert.equal(spent(w), 4.5 + 2.5 + 1.5, 'three purchases; the trip is spent when he goes');
  await payAll(w); assert.deepEqual(states(w), ['open_weapons:settling', 'open_gear:delivered', 'open_armor:delivered']); assert.equal(await w.steven.store.appendNext('give', 'j1', { attempt: 0, where: 'fixer' }), true); await w.settle(); assert.deepEqual(job(w).hands, {}, 'too early: that word does not count'); assert.ok(!actionsFor(job(w), { userId: 'steven' }).includes('give'));
  await w.pass(25); await payAll(w); o = job(w); assert.ok(allThere(o)); assert.ok(actionsFor(o, { userId: 'steven' }).includes('give')); await meet(w); assert.deepEqual([job(w).state, ...money(w)], ['delivered', 0, 1100 - 500 - 200 - 50]); assert.equal(spent(w), 9); assert.deepEqual(has(w, 'IVARS'), {}); w.close();
});
test('something of his own next to what he buys: set aside, never paid for, handed over with the rest, and back in its place when it is undone', async () => {
  const w = await start(); w.A('IVARS').items.push({ _id: 'mine', type: 'weapon', name: 'Assault Rifle', system: { price: { market: 500 } }, flags: {}, _stats: { compendiumSource: RIFLE.uuid } }); for (const c of [w.gm, w.steven, w.peon]) c.world.actors.IVARS.items.push(structuredClone(w.A('IVARS').items.at(-1)));
  await askList(w, [L(RIFLE), L(PISTOL, 2)]); const { choicesIn } = await import('../scripts/core/own.js'), pick = w.steven.own.ownChoices({ ...job(w), line: job(w).lines[0] }, { uuid: RIFLE.uuid, name: RIFLE.name, type: 'weapon', price: 500, kind: { hard: {}, soft: {} } }).find((c) => !c.no); assert.ok(pick);
  const own = { kind: 'own', from: pick.from, items: pick.items }; await lock(w, { L1: own, L2: OPEN }); await run(w); assert.deepEqual(states(w), ['own_L1:delivered', 'open_weapons:delivered']); assert.equal(job(w).haggle.sale, null); assert.equal(w.A('IVARS').items.find((i) => i._id === 'mine').flags[MOD].hold, 'j1-own_L1-1');
  await payAll(w); assert.equal(w.eb('IVARS'), 20000 - 200); await meet(w); assert.deepEqual([job(w).state, has(w, 'RONIN'), has(w, 'IVARS'), ...money(w)], ['delivered', { 'Assault Rifle': 1, 'Heavy Pistol': 2 }, {}, -700, 500]);
  await w.gm.executor.gmUndo('j1'); await run(w); assert.deepEqual([job(w).state, has(w, 'IVARS'), has(w, 'RONIN'), ...money(w), spent(w)], ['refunded', { 'Assault Rifle': 1 }, {}, 0, 0, 0]); assert.equal(w.A('IVARS').items.find((i) => i.name === 'Assault Rifle').flags[MOD].hold ?? null, null); w.close();
});

/* ---------------- the Haggle: one try with each supplier ---------------- */
test('each supplier is a try of its own; the same one never twice, not by another way, another window or a later purchase', async () => {
  const w = await start(); await shops(w, { pistol: 9, rifle: 1 }, { pistol: 9, rifle: 1 }); await npcList(w, [L(PISTOL, 5), L(RIFLE), L(KEVLAR)]); const tab = await w.join('steven');
  assert.equal(await haggle(w, M, ['L1', 'L2'], { mine: 5 }), true); assert.equal(await haggle(w, M, ['L1', 'L2'], { mine: 30, c: tab }), false, 'the server has that try already'); assert.equal(await haggle(w, M2, ['L1', 'L2']), true); assert.equal(await haggle(w, 'open_weapons', ['L1']), true); assert.equal(await haggle(w, M, ['L1'], { mine: 30 }), false, 'back to the first');
  const t = job(w).tries; assert.deepEqual([Object.keys(t), t[M].won, t[M2].won], [[M, M2, 'open_weapons'], false, true]); await run(w); assert.equal(spent(w), 1.5, 'half an hour each'); assert.deepEqual(Object.keys(w.A('IVARS').flags[MOD].hours.tx), ['j1-hbuy', `j1-hbuy-${M2}`, 'j1-hbuy-open_weapons']); await run(w); assert.equal(spent(w), 1.5);
  await lock(w, { L1: shelf(M2, w), L2: shelf(M2, w), L3: OPEN }); await run(w); assert.deepEqual([buy(w, M2).quote.total, buy(w, M2).state], [900, 'settling']); assert.equal(buy(w, 'open_armor').state, 'delivered'); w.close();
});
test('two windows and the same supplier at the same moment: one try; two suppliers: two tries', async () => {
  const w = await start(); await shops(w, { pistol: 9 }, { pistol: 9 }); await npcList(w, [L(PISTOL, 5), L(KEVLAR)]); const tab = await w.join('steven'); const r = await Promise.all([haggle(w, M, ['L1'], { mine: 5 }), haggle(w, M, ['L1'], { mine: 40, c: tab }), haggle(w, M2, ['L1'], { c: tab })]); assert.deepEqual(r.filter(Boolean).length, 2); await run(w); assert.equal(Object.keys(job(w).tries).length, 2); assert.equal(spent(w), 1); w.close();
});
test('a deal is about the goods, the number, the price and the purchase of the roll: added goods cost the list price, and nothing travels', async () => {
  const w = await start(); await shops(w, { pistol: 9, rifle: 2, knife: 9 }); await npcList(w, [L(PISTOL, 5), L(RIFLE), L(KNIFE, 5), L(KEVLAR)]); await haggle(w, M, ['L1']); const at = shelf(M, w);
  assert.equal(lockIn(w, { L1: at }).data.buys[0].total, 450); assert.equal(lockIn(w, { L1: at, L2: at }).data.buys[0].total, 950, 'the rifle came later'); assert.equal(lockIn(w, { L2: at }).data.buys[0].total, 500, 'without the pistols there is no deal');
  const no = lockIn(w, { L1: at, L3: at }, { deals: { [M]: 'L3' } }); assert.equal(no.data.buys[0].total, 700, 'no free knife: he never haggled over knives'); await w.steven.store.append('lock', 'j1', no.data, no.rev); await w.settle(); await run(w); assert.equal(job(w).buys[0].state, 'accepted'); assert.match(job(w).buys[0].returned.reason, /free one/); assert.equal(job(w).claim, null);
  await lock(w, { L1: at }); await run(w); await payAll(w); assert.equal(w.eb('IVARS'), 20000 - 450); assert.equal(await haggle(w, M, ['L2']), false); await lock(w, { L2: at }); await run(w); const b = buy(w, M); assert.deepEqual([b.id, b.quote.total, b.haggle.buy], [`j1-${M}-2`, 500, null], 'a later purchase there: the list price'); assert.equal(job(w).buys.length, 2); w.close();
});
test('money off all of it, or one more of something he buys five of; never both, and one per purchase', async () => {
  const w = await start(); await shops(w, { pistol: 6, knife: 9, rifle: 1 }); await npcList(w, [L(PISTOL, 5), L(KNIFE, 6), L(RIFLE)]); await haggle(w, M, ['L1', 'L2', 'L3']); const at = shelf(M, w), all = { L1: at, L2: at, L3: at };
  assert.equal(lockIn(w, all).data.buys[0].total, 1170); await lock(w, all, { deals: { [M]: 'L1' } }); assert.equal(job(w).buys[0].deal, 'extra'); await run(w); const left = async (p) => { const m = w.gm.merchants.merchantById(M), { leftOf } = await import('../scripts/core/merchants.js'), week = w.gm.merchants.campaignWeek(); return leftOf((await w.gm.merchants.shelf(m, week)).find((l) => l.uuid === p.uuid), M, week, w.gm.store.allOrders()); };
  assert.deepEqual([await left(PISTOL), await left(KNIFE), await left(RIFLE)], [0, 3, 0], 'five and the free one, counted once'); assert.equal(dealerPrice(job(w).buys[0], 'off'), 1170, 'he may still take the money off at the counter'); await payAll(w, { deal: 'extra' });
  assert.deepEqual(has(w, 'IVARS'), { 'Assault Rifle (for Cog)': 1, 'Heavy Pistol': 1, 'Heavy Pistol (for Cog)': 5, 'Light Melee Weapon (for Cog)': 6 }); await meet(w); assert.deepEqual([has(w, 'IVARS'), ...money(w)], [{ 'Heavy Pistol': 1 }, 0, 0]); w.close();
});
test('five on the shelf: no free sixth. It is said before anything is spent, and the win still counts as money off', async () => {
  const w = await start(); await shops(w, { pistol: 5 }); await npcList(w, [L(PISTOL, 5), L(KEVLAR)]); await haggle(w, M, ['L1']); await lock(w, { L1: shelf(M, w), L2: OPEN }, { deals: { [M]: 'L1' } }); await run(w); const b = buy(w, M); assert.deepEqual([b.state, spent(w)], ['accepted', 0.5 + 1.5]); assert.match(b.returned.reason, /only 5 left: enough for this job, not for the extra one/);
  await lock(w, { L1: shelf(M, w) }); await run(w); assert.deepEqual([buy(w, M).id, buy(w, M).quote.total, buy(w, M).state], [b.id, 450, 'delivered']); w.close();
});
test('the free one is bought away between the lock-in and the counter: nothing is paid, and he chooses again without a roll', async () => {
  const w = await start(); await shops(w, { rifle: 6 }); await npcList(w, [L(RIFLE, 5), L(KEVLAR)]); await haggle(w, M, ['L1']); await lock(w, { L1: shelf(M, w), L2: OPEN }); await run(w); // money off: the sixth stays on the shelf
  await askList(w, [L(RIFLE, 1), L(KNIFE)], { id: 'j2' }); await lock(w, { L1: shelf(M, w) }, { id: 'j2' }); await run(w); const b = buy(w, M); await w.steven.store.appendNext('buy', b.id, { attempt: 0, total: 2500, deal: 'extra', extra: 'L1' }); await w.settle(); await run(w);
  assert.deepEqual([buy(w, M).buy, buy(w, M).noExtra, w.eb('IVARS')], [null, true, 20000 - 50]); await payAll(w, { deal: 'off', only: M }); assert.deepEqual([buy(w, M).state, w.eb('IVARS')], ['delivered', 20000 - 50 - 2250]); w.close();
});

/* ---------------- a lock-in that does not go through ---------------- */
test('gone, short or dearer when it is claimed: that whole purchase comes back with the reason and has cost nothing; the other one goes on; the win stays', async () => {
  const w = await start(); await shops(w, { pistol: 5, rifle: 1 }); await askList(w, [L(PISTOL, 5), L(RIFLE), L(KEVLAR)]); await haggle(w, M, ['L1', 'L2']); await run(w); const at = shelf(M, w); await lock(w, { L1: at, L2: at, L3: OPEN }); await shops(w, { pistol: 5, rifle: 0 }); await run(w); let o = job(w);
  assert.deepEqual(states(w), [`${M}:accepted`, 'open_armor:delivered']); assert.deepEqual(openLines(o).map((l) => l.id), ['L1', 'L2']); assert.match(o.buys[0].returned.reason, /doesn't have this|sold out/); assert.deepEqual([spent(w), w.eb('IVARS')], [2, 19950]);
  await lock(w, { L1: at }, {}); await run(w); assert.deepEqual([buy(w, M).id, buy(w, M).quote.total, buy(w, M).state], [`j1-${M}-1`, 450, 'delivered'], 'the same purchase, smaller: the deal narrows with it'); assert.deepEqual(openLines(job(w)).map((l) => l.id), ['L2']); w.close();
});
test('the price moved after he saw it: it comes back with the new amount and goes through only when he says yes to that', async () => {
  const w = await start(); await askList(w, [L(PISTOL, 5), L(KEVLAR)]); await haggle(w, 'open_weapons', ['L1']); await lock(w, { L1: OPEN, L2: OPEN }); w.s.products.find((p) => p.uuid === PISTOL.uuid).price = 200; await run(w); let b = buy(w, 'open_weapons'); assert.equal(b.state, 'accepted'); assert.match(b.returned.reason, /costs 200eb now, not 100eb/); assert.equal(spent(w), 2);
  assert.equal(lockIn(w, { L1: OPEN }, { prices: { L1: 200 } }).data.buys[0].total, 950, 'the win stays, for the goods at the price of the roll'); await lock(w, { L1: OPEN }, { prices: { L1: 200 } }); await run(w); assert.deepEqual([buy(w, 'open_weapons').state, buy(w, 'open_weapons').quote.total], ['settling', 950]); await payAll(w); await meet(w); assert.deepEqual([job(w).state, ...money(w)], ['delivered', -550, 550 - 1000], 'the client pays what was agreed'); w.close();
});
test('a quote that is not what it comes to is never carried out, whichever way it is wrong', async () => {
  for (const q of [{ total: 1 }, { hours: 0.5 }, { total: 501 }]) { const w = await start(); await askList(w, [L(RIFLE), L(KEVLAR)]); await lock(w, { L1: OPEN }, { quotes: { open_weapons: q } }); await run(w); assert.equal(job(w).buys[0].state, 'accepted'); assert.equal(job(w).state, 'requested'); assert.deepEqual([spent(w), ...money(w)], [0, 0, 0]); w.close(); }
});
test('not enough hours for the second purchase: it waits, the first goes on, and he can take it back', async () => {
  const w = await start({ days: 1 }); await askList(w, [L(RIFLE), L(TOOL, 6)]); await lock(w, { L1: OPEN, L2: OPEN }); await run(w); assert.deepEqual(states(w), ['open_weapons:settling', 'open_gear:ready']); const b = buy(w, 'open_gear'); assert.equal(b.waiting.kind, 'downtime'); assert.ok(actionsFor(b, { userId: 'steven' }).includes('unlock')); assert.ok(!actionsFor(b, { userId: 'peon' }).length);
  await w.steven.store.append('unlock', 'j1', { buy: b.id, tries: 0 }, `${b.id}:0`); await w.settle(); assert.equal(buy(w, 'open_gear').state, 'accepted'); assert.deepEqual(openLines(job(w)).map((l) => l.id), ['L2']); await lock(w, { L2: OPEN }); assert.equal(buy(w, 'open_gear').state, 'ready'); assert.equal(buy(w, 'open_gear').returns, 1); w.close();
});
test('the first purchase is let go before an hour is spent: the client can be talked to again', async () => {
  const w = await start(); await npcList(w, [L(RIFLE), L(KEVLAR)]); await lock(w, { L1: OPEN }); w.gm.executor.testing.failAfter = null; w.s.run('gm', { op: 'world', key: 'crew', value: w.s.world.crew }); const spend = w.gm.fail((op) => op.op === 'crewUse'); await run(w); // Crew Tools says no once
  assert.equal(spend.n, 0); assert.ok(['ready', 'settling'].includes(job(w).buys[0].state)); const ev = w.gm.store.allEvents(); assert.ok(ev.some((e) => e.type === 'released')); const cut = foldAll(ev.filter((e) => e.time <= ev.find((x) => x.type === 'released').time)).find((o) => o.id === 'j1'); assert.deepEqual([cut.state, cut.claim, cut.charge], ['accepted', null, null]); assert.ok(actionsFor(cut, { userId: 'steven' }).includes('haggle-sale')); w.close();
});

/* ---------------- the client ---------------- */
test('the Haggle with the client ends with the first thing he commits, also when that is something of his own', async () => {
  const sale = (w, rev = 0) => w.steven.store.append('haggle', 'j1', { side: 'sale', mine: 30, theirs: 10, rank: 6, onOffer: true, hours: 0.5 }, rev);
  let w = await start(); await npcList(w, [L(RIFLE), L(KEVLAR)], { total: 1000 }); await sale(w); await w.settle(); await lock(w, { L2: OPEN }); await run(w); assert.equal(job(w).charge, 1100); await payAll(w); w.close();
  w = await start(); await npcList(w, [L(RIFLE), L(KEVLAR)], { total: 1000 }); await lock(w, { L2: OPEN }); await run(w); assert.ok(!actionsFor(job(w), { userId: 'steven' }).some((a) => a.startsWith('haggle'))); await sale(w); await w.settle(); assert.deepEqual([job(w).haggle.sale, job(w).charge], [null, 1000]); await run(w); assert.equal(spent(w), 1.5, 'and that roll costs nothing'); w.close();
});
test('he buys what there is and looks for the rest later: one job, one price, and nothing handed over in between', async () => {
  const w = await start(); await npcList(w, [L(SNIPER), L(RIFLE), L(KEVLAR)]); await lock(w, { L2: OPEN, L3: OPEN }); await run(w); await payAll(w); let o = job(w); assert.deepEqual([o.state, stage(o), openLines(o).map((l) => l.id), o.charge], ['settling', 'parts', ['L1'], 1550]); assert.ok(!actionsFor(o, { userId: 'steven' }).includes('give')); assert.ok(!actionsFor(o, { userId: null, isGM: true }).some((a) => a.startsWith('stand')));
  await lock(w, { L1: OPEN }); await run(w); assert.match(buy(w, 'open_weapons').returned?.reason ?? '', /Beyond your reach/); assert.equal(buy(w, 'open_weapons').id, 'j1-open_weapons-2');
  await shops(w, { sniper: 1 }); const at = shelf(M, w); await lock(w, { L1: at }); await run(w); if (buy(w, M).state === 'accepted') assert.match(buy(w, M).returned.reason, /trust/); w.close();
});
test('cancelled while nothing is claimed: nothing happens. A cancel that comes after the claim is too late', async () => {
  let w = await start(); await askList(w, [L(RIFLE), L(KEVLAR)]); await lock(w, { L1: OPEN, L2: OPEN }); await w.peon.store.append('cancel', 'j1'); await w.settle(); await run(w); assert.deepEqual([job(w).state, states(w), spent(w)], ['cancelled', ['open_weapons:cancelled', 'open_armor:cancelled'], 0]); w.close();
  w = await start(); await askList(w, [L(RIFLE), L(KEVLAR)]); await lock(w, { L1: OPEN, L2: OPEN }); await run(w); await w.peon.store.append('cancel', 'j1'); await w.settle(); assert.equal(job(w).state, 'settling'); w.close();
});
test('they call it off together, or he walks away from a client: what he bought is his, what he had goes back, and nothing more is bought', async () => {
  let w = await start({ lead: { expensive: 24 } }); await askList(w, [L(RIFLE), L(KEVLAR, 2), L(TOOL)]); await lock(w, { L1: OPEN, L2: OPEN, L3: OPEN }); await run(w); await w.peon.store.appendNext('out', 'j1', { say: 'yes', side: 'customer' }); await w.settle(); await w.steven.store.appendNext('out', 'j1', { say: 'yes', side: 'fixer' }); await w.settle(); await run(w); let o = job(w);
  assert.deepEqual([o.state, o.ended.how, states(w)], ['ended', 'agreed', ['open_weapons:ended', 'open_armor:delivered', 'open_gear:delivered']]); assert.deepEqual([has(w, 'IVARS'), ...money(w)], [{ Kevlar: 2, 'Tech Tool': 1 }, 0, -200]); await w.pass(48); assert.deepEqual([...money(w)], [0, -200]); assert.equal(w.A('IVARS').items.at(-1).flags[MOD].hold, null);
  await w.gm.executor.gmUndo('j1'); await run(w); assert.deepEqual([job(w).state, has(w, 'IVARS'), ...money(w), spent(w)], ['refunded', {}, 0, 0, 0]); w.close();
  w = await start(); await npcList(w, [L(RIFLE), L(KEVLAR)]); await lock(w, { L1: OPEN, L2: OPEN }); await run(w); assert.ok(actionsFor(job(w), { userId: 'steven' }).includes('walk')); await w.steven.store.appendNext('walk', 'j1', { attempt: 0 }); await w.settle(); await run(w); assert.deepEqual([job(w).state, has(w, 'IVARS'), w.eb('IVARS')], ['ended', { Kevlar: 1 }, 19950]); w.close();
});
test('nobody walks out while money is changing hands', async () => {
  const w = await start(); await npcList(w, [L(RIFLE), L(KEVLAR)]); await lock(w, { L1: OPEN, L2: OPEN }); await run(w); const b = buy(w, 'open_weapons'); let hold; w.gm.executor.testing.beforeWallet = null;
  hold = w.gm.hold((op) => op.op === 'updateActors' && op.updates.some((u) => JSON.stringify(u).includes('-buy'))); await w.steven.store.appendNext('buy', b.id, { attempt: 0, total: 500, deal: 'off' }); await w.settle(); const going = w.gm.executor.reconcile(); await hold.arrived; await w.settle(); assert.ok(!actionsFor(job(w, 'j1', w.steven), { userId: 'steven' }).includes('walk')); await w.steven.store.appendNext('walk', 'j1', { attempt: 0 }); await w.settle(); hold.release(); await going; await w.settle(); await run(w);
  assert.deepEqual([job(w).state, w.eb('IVARS'), has(w, 'IVARS')], ['settling', 19450, { 'Assault Rifle (for Cog)': 1, 'Kevlar (for Cog)': 1 }]); w.close();
});

/* ---------------- one purchase goes wrong ---------------- */
test('the dealer calls it off, or robs him: that purchase is over, the job is not, and he can look somewhere else', async () => {
  for (const how of ['off', 'rob']) { const w = await start(); await npcList(w, [L(RIFLE), L(KEVLAR)]); await lock(w, { L1: OPEN, L2: OPEN }); await run(w); const b = buy(w, 'open_weapons'); await w.gm.executor.gmDealer(b.id, true); await w.settle(); await payAll(w); assert.equal(buy(w, 'open_weapons').paused.kind, 'dealer'); await w.gm.executor.gmMove(b.id, how, 'x'); await w.settle(); await run(w); assert.deepEqual([buy(w, 'open_weapons').state, job(w).state, openLines(job(w)).map((l) => l.id), w.eb('IVARS')], ['ended', 'settling', ['L1'], how === 'rob' ? 19450 : 19950]);
    await lock(w, { L1: OPEN }); await run(w); assert.equal(buy(w, 'open_weapons').id, 'j1-open_weapons-2'); await payAll(w); await meet(w); assert.equal(job(w).state, 'delivered'); assert.equal(w.eb('IVARS'), 20000 - 50 - 500 * (how === 'rob' ? 2 : 1) + 550); w.close(); }
});
test('a GM takes one purchase back while the job goes on; once everything is there only the whole job can be taken back', async () => {
  const w = await start(); await npcList(w, [L(RIFLE), L(KEVLAR)]); await lock(w, { L1: OPEN, L2: OPEN }); await run(w); const b = buy(w, 'open_armor'); assert.ok(actionsFor(b, { userId: null, isGM: true }).includes('undo')); await w.gm.executor.gmUndo(b.id); await run(w); assert.deepEqual([buy(w, 'open_armor').state, job(w).state, has(w, 'IVARS'), w.eb('IVARS'), spent(w)], ['refunded', 'settling', {}, 20000, 4.5]);
  await lock(w, { L2: OPEN }); await run(w); await payAll(w); assert.equal(stage(job(w)), 'has'); assert.ok(!actionsFor(buy(w, 'open_armor'), { userId: null, isGM: true }).includes('undo')); await meet(w); await w.gm.executor.gmUndo('j1'); await run(w); assert.deepEqual([job(w).state, ...money(w), spent(w), has(w, 'IVARS')], ['refunded', 0, 0, 0, {}]); w.close();
});
test('something breaks after a dealer is paid: only that purchase waits for a GM; the other finishes, and the client waits', async () => {
  const w = await start(); await npcList(w, [L(RIFLE, 2), L(TOOL)]); await lock(w, { L1: OPEN, L2: OPEN }); await run(w); w.gm.fail((op) => op.op === 'createItems', { n: 1 }); await payAll(w); assert.deepEqual(states(w), ['open_weapons:reconcile', 'open_gear:delivered']); assert.equal(job(w).state, 'settling'); assert.equal(w.eb('IVARS'), 20000 - 1100);
  const b = buy(w, 'open_weapons'); assert.ok(actionsFor(b, { userId: null, isGM: true }).includes('resolve')); await w.gm.executor.gmResolve(b.id, 'resume', {}); await run(w); assert.deepEqual(states(w), ['open_weapons:delivered', 'open_gear:delivered']); await meet(w); assert.deepEqual([job(w).state, ...money(w)], ['delivered', 0, 0]); w.close();
});
test('taken back as a whole, whatever has happened: before the goods, with one paid, with everything there, and long after', async () => {
  for (const at of [0, 1, 2, 3]) { const w = await start({ lead: { expensive: 24 } }); await askList(w, [L(RIFLE), L(PISTOL, 5), L(TOOL, 2), L(KEVLAR)]); await haggle(w, 'open_weapons', ['L1', 'L2']); await run(w); await lock(w, { L1: OPEN, L2: OPEN, L3: OPEN, L4: OPEN }, { deals: { open_weapons: 'L2' } }); await run(w); if (at) await payAll(w); if (at > 1) { await w.pass(25); await payAll(w); } if (at > 2) await meet(w);
    await w.gm.executor.gmUndo('j1'); await run(w); assert.deepEqual([job(w).state, has(w, 'IVARS'), has(w, 'RONIN'), ...money(w), spent(w)], ['refunded', {}, {}, 0, 0, 0.5], `at ${at}`); assert.deepEqual(states(w), ['open_weapons:refunded', 'open_gear:refunded', 'open_armor:refunded']); w.close(); }
});
