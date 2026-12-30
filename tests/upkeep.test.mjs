/** Clearing finished orders, and a merchant's shelf changed by a GM (0.10.0): the real window and rules, without a screen. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { world, KEVLAR } from './sim/world.mjs';
import { STARTERS, readMerchant, readStock, shelfOf } from '../scripts/core/merchants.js';

const TACKS = STARTERS.find((m) => m.id === 'rfxBrassTacks');
const goods = ['weapon', 'ammo'].flatMap((type) => Array.from({ length: 60 }, (_, i) => ({ uuid: `Compendium.sim.gear.Item.${type}${i}`, name: `${type} ${i}`, type, price: [20, 50, 100, 500][i % 4] })));
const open = async (c, tab) => { const app = c.ui.openFixer({ tab }), ctx = await app._prepareContext(); return { app, ctx, act: async (name, dataset = {}, el = {}) => { await app.constructor.DEFAULT_OPTIONS.actions[name].call(app, null, { dataset: { action: name, ...dataset }, ...el }); return app.status; } }; };
const run = async (w) => { await w.gm.executor.reconcile(); await w.settle(); };

test('clearing: only what is finished, only for the one who asked, nothing deleted, and it can be shown again', async () => {
  const w = await world({ buyer: 2000, fixer: 2000, days: 5 }); await w.retail('a'); await run(w); await w.request('b'); const pages = () => w.gm.store.allEvents().length, before = pages();
  let p = await open(w.peon, 'orders'); assert.deepEqual([p.ctx.mineView.open.map((o) => o.id), p.ctx.mineView.done.map((o) => o.id), p.ctx.mineView.clear], [['b'], ['a'], true]);
  await p.act('clearDone', { list: 'mine' }); await w.settle(); p = await open(w.peon, 'orders');
  assert.deepEqual([p.ctx.mineView.open.length, p.ctx.mineView.done.length, p.ctx.mineView.hidden, p.ctx.mineView.clear], [1, 0, 1, false]); assert.equal(pages(), before);
  assert.equal((await open(w.gm, 'gm')).ctx.allView.done.length, 1, 'the GM still sees it');
  await p.act('showDone', { on: 'true' }); p = await open(w.peon, 'orders'); assert.deepEqual([p.ctx.mineView.done.length, p.ctx.mineView.back], [1, true]); w.close();
});
test('clearing on the desk leaves the same player\'s own purchases alone', async () => {
  const w = await world({ buyer: 2000, fixer: 2000, days: 5 }); await w.place('job'); await run(w); await run(w); await w.retail('own', KEVLAR, 1, w.steven, 'IVARS'); await run(w);
  const d = await open(w.steven, 'desk'); assert.equal(d.ctx.desk.view.done.length, 1); await d.act('clearDone', { list: 'desk' }); await w.settle();
  assert.equal((await open(w.steven, 'desk')).ctx.desk.view.done.length, 0); assert.equal((await open(w.steven, 'orders')).ctx.mineView.done.length, 1); w.close();
});
test('stock by hand: more, off, added; every week; wrong trade and nonsense passed over', () => {
  const base = shelfOf(TACKS, 9, goods), one = base[0], other = goods.find((g) => g.price === 500 && !base.some((l) => l.uuid === g.uuid)), m = readMerchant({ ...TACKS, stock: [{ uuid: one.uuid, qty: 42 }, { uuid: base[1].uuid, qty: 0 }, { uuid: other.uuid, qty: 2 }, { uuid: 'nope', qty: 3 }, { uuid: one.uuid, qty: 41 }, { uuid: 'x', qty: -1 }, { qty: 4 }] });
  assert.equal(m.stock.length, 4); for (const week of [9, 10]) { const s = shelfOf(m, week, goods); assert.equal(s.find((l) => l.uuid === one.uuid)?.qty, 41); assert.ok(!s.some((l) => l.uuid === base[1].uuid)); assert.equal(s.find((l) => l.uuid === other.uuid)?.qty, 2); assert.ok(!s.some((l) => l.uuid === 'nope')); }
  assert.deepEqual(shelfOf(readMerchant(TACKS), 9, goods), base); assert.equal('stock' in readMerchant(TACKS), false); assert.deepEqual(readStock('no'), []);
  assert.ok(!shelfOf(m, 9, [...goods, { uuid: 'nope', name: 'Vest', type: 'armor', price: 50 }]).some((l) => l.uuid === 'nope'));
});
test('the GM puts an item on a shelf in the window; a Fixer who knows the merchant buys it there, and it runs out', async () => {
  const w = await world({ buyer: 9000, fixer: 9000, days: 5, products: goods }); await w.gm.merchants.grantContact('IVARS', TACKS.id); await w.settle(); const has = (await w.gm.merchants.shelf(TACKS)).map((l) => l.uuid), g = goods.find((x) => x.price === 500 && x.type === 'weapon' && !has.includes(x.uuid));
  let m = await open(w.gm, 'merchants'); await m.act('stock', { id: TACKS.id }); m = await open(w.gm, 'merchants'); assert.ok(m.ctx.choices.some((c) => c.uuid === g.uuid)); assert.ok(!m.ctx.choices.some((c) => has.includes(c.uuid)));
  const box = (item, qty) => ({ closest: () => ({ querySelector: (q) => ({ value: q.includes('item') ? item : String(qty), dataset: {} }) }) });
  assert.match(await m.act('stockAdd', { id: TACKS.id }, box('No such thing', 1)), /Nothing called/); assert.match(await m.act('stockAdd', { id: TACKS.id }, box(g.name, 1)), /now has 1 × weapon \d+\. They restock/); await w.settle();
  const line = async () => (await open(w.gm, 'merchants')).ctx.merchants.find((x) => x.id === TACKS.id).lines.find((l) => l.uuid === g.uuid); assert.deepEqual([(await line()).left, (await line()).byGM], ['1 left', true]);
  await w.request('o1', g); let d = await open(w.steven, 'desk'); assert.equal(d.ctx.desk.todo[0].sources.options[0].text, 'Brass Tacks has it'); await d.act('fulfil', { id: 'o1' }); await w.settle(); await run(w); await run(w);
  assert.equal(w.order('o1').state, 'delivered'); assert.equal((await line()).left, 'sold out');
  await (await open(w.gm, 'merchants')).act('stockReset', { id: TACKS.id }); await w.settle(); assert.equal(await line(), undefined); await assert.rejects(w.steven.merchants.setStock(TACKS.id, g.uuid, 5), /Only a GM/); w.close();
});
test('hours: one figure, made of whole days and what is left over', async () => {
  const w = await world({ days: 1 }); await w.gm.send({ op: 'updateActors', updates: [{ _id: 'IVARS', 'flags.raven-os-fixer.hours.bank': 4.5 }] }); await w.settle(); const { ctx } = await open(w.steven, 'desk'), a = ctx.time; assert.deepEqual([a.potential, a.days, a.dayPart, a.bank], [12.5, 1, 8, 4.5]); w.close();
});
