/** Merchants and contacts as the window shows and sends them (0.7.0): the real window code, without a screen. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { world, RIFLE, KEVLAR } from './sim/world.mjs';
import { STARTERS, contactId } from '../scripts/core/merchants.js';

const TACKS = STARTERS.find((m) => m.id === 'rfxBrassTacks');
const goods = ['weapon', 'ammo'].flatMap((type) => Array.from({ length: 60 }, (_, i) => ({ uuid: `Compendium.sim.gear.Item.${type}${i}`, name: `${type} ${i}`, type, price: [20, 50, 100, 500][i % 4] })));
const setup = async (o = {}) => { const w = await world({ buyer: 20000, fixer: 20000, days: 5, products: goods, ...o }); return w; };
const know = async (w) => { await w.gm.merchants.grantContact('IVARS', TACKS.id); await w.settle(); };
const run = async (w) => { await w.gm.executor.reconcile(); await w.settle(); };
const open = async (c, tab) => { const app = c.ui.openFixer({ tab }), ctx = await app._prepareContext(); return { app, ctx, act: async (name, dataset) => { await app.constructor.DEFAULT_OPTIONS.actions[name].call(app, null, { dataset: { action: name, ...dataset } }); return app.status; } }; };
/** The ways to get it, without "Keep an eye out". */
const ways = (o) => o.sources.options.filter((s) => s.key !== 'wait').map((s) => [s.text, s.when.split(' of work')[0], s.on]);
const looking = (w) => w.steven.look.lookSection(w.steven.game.actors.get('IVARS'))[0].items, trade = (w, label) => looking(w).find((x) => x.label === label);
const rare = async (w) => (await w.gm.merchants.shelf(TACKS)).find((l) => l.kind === 'rare' && l.type === 'weapon');
const yes = (c, answer = true) => { c.dialogs = []; c.ui.openFixer(); globalThis[Object.keys(globalThis).filter((k) => k.startsWith('__rfx_')).find((k) => globalThis[k].game === c.game)].foundry.applications.api.DialogV2.confirm = async (d) => { c.dialogs.push(d.content); return answer; }; };

test('without contacts there is the ordinary search, at its own hours', async () => { const w = await setup(); await w.request('o1'); const { ctx } = await open(w.steven, 'desk'); assert.deepEqual([ways(ctx.desk.todo[0]), ctx.desk.todo[0].hours], [[['Ordinary search', '5h', true]], 5]); w.close(); });
test('a contact who has it is picked by itself; a favour is offered but never picked by itself', async () => {
  const w = await setup(); await know(w); const l = await rare(w), shelf = (await w.gm.merchants.shelf(TACKS)).map((x) => x.uuid); await w.request('o1', l); await w.request('o2', goods.find((g) => g.type === 'weapon' && g.price === 500 && !shelf.includes(g.uuid)));
  const { ctx } = await open(w.steven, 'desk'), of = (id) => ctx.desk.todo.find((o) => o.id === id);
  assert.deepEqual(ways(of('o1')), [['Brass Tacks has it', '1h', true], ['Ordinary search', '5h', false]]); assert.equal(of('o1').hours, 1);
  assert.deepEqual(ways(of('o2')), [['Brass Tacks asks around', '3h', false], ['Ordinary search', '5h', true]]); w.close();
});
test('fulfil sends what the window shows, and settles for those hours', async () => {
  const w = await setup(); await know(w); const l = await rare(w); await w.request('o1', l); const d = await open(w.steven, 'desk'); await d.act('fulfil', { id: 'o1' }); await w.settle(); assert.deepEqual([w.order('o1').source.kind, w.order('o1').hours], ['shelf', 1]); await run(w); await run(w);
  assert.equal(w.order('o1').state, 'delivered'); assert.equal(w.bank('IVARS') + 8 * w.daysOf('IVARS'), 39); const after = (await open(w.steven, 'desk')).ctx.desk.rest[0]; assert.match(after.from, /Brass Tacks's shelf/); assert.equal((await open(w.gm, 'gm')).ctx.all[0].from, after.from);
  const mine = (await open(w.peon, 'orders')).ctx.mine[0]; assert.deepEqual([mine.from, mine.sources], [null, null]); assert.ok(!JSON.stringify(mine).includes('Brass')); w.close();
});
test('sold a moment before the click: nothing is sent; sold just after it: back on the desk with the reason', async () => {
  const w = await setup(); await know(w); const l = await rare(w); await w.request('o1', l); await w.request('o2', l); const d = await open(w.steven, 'desk');
  await w.steven.store.append('fulfil', 'o2', { total: l.price, rev: 0, source: { kind: 'shelf', merchantId: TACKS.id, week: w.gm.merchants.campaignWeek() } }); await w.settle();
  // the window has not been redrawn since: it still shows the shelf
  assert.match(await d.act('fulfil', { id: 'o1' }), /Brass Tacks can't supply this any more\. Nothing was sent/); await w.settle(); assert.equal(w.order('o1').state, 'requested');
  const { ctx } = await open(w.steven, 'desk'), o = ctx.desk.todo.find((x) => x.id === 'o1'); assert.ok(o, 'still his to do'); assert.ok(o.sources.options.every((s) => !s.text.includes('has it'))); w.close();
});
test('an order that came back says why, and can be sent again from the window', async () => {
  const w = await setup(); await know(w); const l = await rare(w), source = { kind: 'shelf', merchantId: TACKS.id, week: w.gm.merchants.campaignWeek() }; await w.request('o1', l); await w.request('o2', l); for (const id of ['o1', 'o2']) await w.steven.store.append('fulfil', id, { total: l.price, rev: 0, source }); await w.settle(); await run(w); await run(w);
  const d = await open(w.steven, 'desk'), o = d.ctx.desk.todo[0]; assert.equal(o.id, 'o2'); assert.match(o.note, /sold out\. Someone else was faster\. Choose again where to get it\. Nothing was spent\./); await d.act('fulfil', { id: 'o2' }); await w.settle(); await run(w); await run(w); assert.equal(w.order('o2').state, 'delivered'); assert.equal(w.order('o2').source.kind, 'open'); w.close();
});
test('a won Haggle: the desk says when the deal counts, and shows the price of what is picked', async () => {
  const w = await setup(); await know(w); const l = await rare(w); await w.request('o1', l); const d = await open(w.steven, 'desk'); assert.match(d.ctx.desk.todo[0].haggle.open[0].text, /^Haggle with Brass Tacks · 0.5h/);
  await w.steven.store.append('haggle', 'o1', { side: 'buy', mine: 30, theirs: 10, rank: 6, opponent: 'Brass Tacks', merchantId: TACKS.id }, 1); await w.settle();
  let o = (await open(w.steven, 'desk')).ctx.desk.todo[0]; assert.match(o.haggle.lines[0].text, /You haggled with Brass Tacks: 30 against 10\. Won: 450eb instead of 500eb/); d.app.from.set('o1', 'open'); o = (await open(w.steven, 'desk')).ctx.desk.todo[0]; assert.match(o.haggle.lines[0].text, /only counts if you buy from Brass Tacks/); assert.deepEqual([o.haggle.open.map((x) => x.who), o.hours], [['the supplier'], 5], 'an ordinary search is another supplier: a try of its own (D52, 0.25.0)');
  await w.steven.store.append('haggle', 'o1', { side: 'buy', mine: 5, theirs: 10, rank: 6, opponent: 'Dealer', merchantId: null }, 'buy:open'); await w.settle(); o = (await open(w.steven, 'desk')).ctx.desk.todo[0]; assert.deepEqual(o.haggle.open, []); assert.match(o.haggle.lines.map((x) => x.text).join(' '), /Won, but that only counts there\..*5 against 10\. No deal/); d.app.from.delete('o1'); o = (await open(w.steven, 'desk')).ctx.desk.todo[0]; assert.match(o.haggle.lines.at(-1).text, /Won: 450eb instead of 500eb/); w.close();
});
test('an NPC job shows hours and profit for the picked source', async () => {
  const w = await setup(); await know(w); const l = await rare(w); await w.gm.store.append('npcoffer', 'n', { fixerActorId: 'IVARS', fixerUserId: 'steven', routeId: 'fixer:IVARS', npc: { name: 'Rourke', handoff: 'either', bonus: 0, condition: true, notes: '', opponent: { label: 'Regular', base: 10 } }, line: { uuid: l.uuid, name: l.name, img: '', type: l.type, unitPrice: 500, qty: 1, unitSize: 1 }, total: 600, delivery: { kind: 'npc' }, live: true }); await w.settle(); await w.steven.store.append('take', 'n', {}); await w.settle();
  const d = await open(w.steven, 'desk'), o = d.ctx.desk.todo[0]; assert.deepEqual(o.offer.rows.map((r) => r.hours), [0.5, 1]); assert.equal(o.sources.options[0].when.split(' of work')[0], '0.5 or 1h'); await d.act('handover', { id: 'n', handoff: 'collection' }); await w.settle(); await run(w); await run(w); assert.equal(w.order('n').state, 'delivered'); assert.equal(w.bank('IVARS'), 7.5); w.close();
});
test('looking for a contact: ask first, then the hours; shelf with what is left; players without a Fixer have none of it', async () => {
  const w = await setup(), T = (await import('../scripts/core/merchants.js')).TRADES, L = T.weapons.label; assert.equal(looking(w).length, 5); assert.match(trade(w, L).action, /8 h/);
  yes(w.steven, false); assert.equal(await trade(w, L).run(), null); await w.settle(); assert.equal(w.gm.merchants.contacts().length, 0); assert.match(w.steven.dialogs[0], /8 work hours/);
  yes(w.steven); assert.match(await trade(w, L).run(), /Word is out/); await w.settle(); assert.equal(looking(w).filter((x) => x.pinned).length, 1); await run(w); assert.equal(looking(w).filter((x) => x.pinned).length, 0); assert.equal(w.steven.merchants.contacts().length, 1);
  await know(w); await w.gm.merchants.grantContact('IVARS', 'rfxSwitchback'); await w.settle(); assert.equal(trade(w, L).off, true, 'he knows them all');
  const { ctx } = await (async () => { const app = w.steven.ui.openFixer({ tab: 'contacts', merchantId: TACKS.id }); return { ctx: await app._prepareContext() }; })(); assert.deepEqual([ctx.tab, ctx.shelfPage.known.length], ['contacts', 1]); assert.ok(ctx.known[0].lines.length >= 4);
  assert.deepEqual(w.peon.look.lookSection(w.peon.game.actors.get('RONIN')), []); assert.equal((await open(w.peon, 'contacts')).ctx.tab, 'shop'); w.close();
});
test('too few hours: said at once, nothing recorded', async () => { const w = await setup({ days: 0 }); yes(w.steven); assert.match(await trade(w, 'Cyberdecks and programs').run(), /takes 8 work hours, and Ivars doesn't have them/); await w.settle(); assert.equal(w.gm.merchants.contacts().length, 0); w.close(); });
test('the GM\'s merchants tab: grant, take back, retire', async () => {
  const w = await setup(); let g = await open(w.gm, 'merchants'); assert.equal(g.ctx.merchants.length, 10); const tacks = () => g.ctx.merchants.find((m) => m.id === TACKS.id); assert.deepEqual([tacks().number, tacks().fixers.map((f) => f.name)], [16, ['Ivars']]);
  assert.match(await g.act('grant', { id: TACKS.id, actor: 'IVARS', on: 'true' }), /Ivars now knows Brass Tacks\. No hours/); await w.settle(); g = await open(w.gm, 'merchants'); assert.equal(tacks().fixers[0].granted, true); await g.act('grant', { id: TACKS.id, actor: 'IVARS', on: 'false' }); await w.settle(); g = await open(w.gm, 'merchants'); assert.equal(tacks().fixers[0].granted, false);
  assert.match(await g.act('merchantRetire', { id: TACKS.id }), /is retired/); await w.settle(); g = await open(w.gm, 'merchants'); assert.equal(g.ctx.merchants.at(-1).id, TACKS.id); w.close();
});
test('the customer is told "up to", for the quantity he picked', async () => { const w = await setup(); const p = await open(w.peon, 'shop'); p.app.picked = RIFLE.uuid; p.app.qty = 6; const ctx = await p.app._prepareContext(); assert.match(ctx.detail.time, /Ivars spends up to 9 work hours/); p.app.picked = KEVLAR.uuid; p.app.qty = 1; w.close(); });
