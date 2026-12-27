/** 0.17.0: meeting an NPC's client is settled by both: the GM pays, pays less or starts something; less takes the Fixer's yes. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { world, RIFLE } from './sim/world.mjs';
import * as orders from '../scripts/core/orders.js';
import { dealerPrice } from '../scripts/core/deal.js';
import { snapshot, pingFor } from '../scripts/core/pings.js';
import { tasksFor } from '../scripts/core/tasks.js';

const eb = (n) => `${n}eb`, who = { fixer: 'Ivars', buyer: 'Rourke' };
const run = async (w, c = w.gm) => { await c.executor.reconcile(); await w.settle(); };
const open = async (c, tab) => { const app = c.ui.openFixer({ tab }), ctx = await app._prepareContext(); return { app, ctx, act: async (name, dataset) => { await app.constructor.DEFAULT_OPTIONS.actions[name].call(app, null, { dataset: { action: name, ...dataset } }); return app.status; } }; };
const dialog = (c) => { c.ui.openFixer(); return globalThis[Object.keys(globalThis).filter((k) => k.startsWith('__rfx_')).find((k) => globalThis[k].game === c.game)].foundry.applications.api.DialogV2; };
const say = async (w, type, data = {}) => { await w.steven.store.appendNext(type, 'n1', { attempt: 0, ...data }); await w.settle(); await run(w); };
/** At the client's door: 600eb for the goods, a bonus, and 75eb for bringing it. The Fixer paid 500eb. */
const there = async ({ bonus = 0 } = {}) => {
  const w = await world({ buyer: 5000, fixer: 5000, days: 5, handOff: true });
  await w.gm.store.append('npcoffer', 'n1', { fixerActorId: 'IVARS', fixerUserId: 'steven', routeId: 'fixer:IVARS', line: { uuid: RIFLE.uuid, name: RIFLE.name, img: '', type: RIFLE.type, unitPrice: 500, qty: 1, unitSize: 1 }, total: 600, live: true, npc: { name: 'Rourke', img: 'rourke.webp', handoff: 'delivery', bonus, condition: true, notes: 'x' } }); await w.settle();
  await w.steven.store.append('take', 'n1', {}); await w.settle(); await w.steven.store.append('fulfil', 'n1', { total: 675 + bonus, rev: 0, handoff: 'delivery', met: bonus > 0, rate: { kind: 'flat', n: 75 } }); await w.settle(); await run(w);
  await say(w, 'buy', { total: dealerPrice(w.order('n1')), deal: 'off' }); await say(w, 'give'); return w;
};
const mine = (w) => w.steven.store.visibleOrders().find((o) => o.id === 'n1'), has = (w) => w.A('IVARS').items.filter((i) => i.name.startsWith(RIFLE.name)).length;
const lines = (w) => w.A('IVARS').system.wealth.transactions.map((t) => String(t[1] ?? t[0]).replace(/ ×1/, ''));
const desk = async (w) => { const { ctx } = await open(w.steven, 'desk'); return [...ctx.desk.todo, ...ctx.desk.rest].find((o) => o.id === 'n1'); };
const texts = (v) => [...v.deal.first, ...v.deal.rest].map((b) => b.text);

test('the GM sees what is asked, in parts, and four ways to answer', async () => {
  const w = await there(), r = tasksFor([w.order('n1')], { isGM: true, who: () => who, eb })[0];
  assert.deepEqual(r.meet, { pay: 675, noFee: 600 }); assert.equal(tasksFor([mine(w)], { userId: 'steven', who: () => who, eb })[0].meet, undefined, 'never on a player\'s row');
  const g = (await open(w.gm, 'gm')).ctx.queue[0]; assert.equal(w.eb('IVARS'), 4500); assert.match(g.note, /Ivars is standing there with your Assault Rifle and asks 600eb for the goods and 75eb for the delivery/);
  assert.deepEqual(texts(g).slice(0, 6), ['Pay 675eb and take it', 'Not for the delivery: 600eb', 'Pay less…', 'Say something…', 'Start shit…', 'Walk away…']); w.close();
});
test('not for the delivery: he is asked, takes it, and is paid exactly that, once', async () => {
  const w = await there(), was = snapshot(mine(w)); assert.match(await (await open(w.gm, 'gm')).act('bid', { id: 'n1', what: 'fee' }), /Rourke offers 600eb\. Ivars takes it or keeps the goods/); await w.settle(); await run(w); await run(w); assert.deepEqual([w.order('n1').state, w.eb('IVARS')], ['settling', 4500], 'nothing moves before he says yes');
  const p = pingFor(was, mine(w), { userId: 'steven', who, eb }); assert.deepEqual([p.kind, p.from, p.face], ['bid', 'Rourke', true]); assert.match(p.text, /^600eb, not 675eb\. “.+”$/);
  let f = await desk(w); assert.ok((await open(w.steven, 'desk')).ctx.desk.todo.some((o) => o.id === 'n1'), 'under Needs you'); assert.match(f.offer.rows[0].result, /You make 100eb/); assert.equal(f.label, 'Take it or leave it'); assert.match(f.note, /“.+” Rourke pays 600eb, not 675eb\. Take it, or keep the goods\./); assert.deepEqual(texts(f), ['Take 600eb', 'Keep the goods…']);
  assert.equal(orders.gmQueue([w.order('n1')]).length, 0, 'the GM waits for him now'); assert.equal(tasksFor([w.order('n1')], { isGM: true, who: () => who, eb })[0].meet, undefined, 'no second offer from Home while one is on the table'); const t = tasksFor([mine(w)], { userId: 'steven', who: () => who, eb })[0]; assert.deepEqual([t.state, t.action], ['needs', 'Answer']); assert.equal(tasksFor([w.order('n1')], { isGM: true, who: () => who, eb })[0].waitsOn, 'Waiting for Ivars to answer');
  assert.match(await (await open(w.steven, 'desk')).act('fine', { id: 'n1' }), /You take 600eb from Rourke/); await w.settle(); await run(w); await run(w); assert.deepEqual([w.order('n1').state, w.eb('IVARS'), has(w)], ['delivered', 5100, 0]); assert.deepEqual(lines(w), ['The dealer, Assault Rifle', 'Rourke, for Assault Rifle']);
  f = (await open(w.steven, 'desk')).ctx.desk.view.done[0]; assert.match(f.note, /Rourke paid 600eb for 1 × Assault Rifle\. You asked 675eb\./); assert.match(f.offer.rows[0].result, /You made 100eb/); await w.gm.executor.gmUndo('n1'); await run(w); await run(w); assert.deepEqual([w.order('n1').state, w.eb('IVARS'), has(w)], ['refunded', 5000, 0]); w.close();
});
test('less: the delivery goes first, then the bonus stays and the goods pay for it; the books add up', async () => {
  for (const [bid, want] of [[660, ['Rourke, for Assault Rifle', 'Rourke, for the delivery', 'Bonus from Rourke']], [500, ['Rourke, for Assault Rifle', 'Bonus from Rourke']], [0, []]]) {
    const w = await there({ bonus: 50 }); dialog(w.gm).prompt = async () => ({ total: bid, note: 'That is it.' }); await (await open(w.gm, 'gm')).act('bid', { id: 'n1', what: 'less' }); await w.settle(); assert.equal(mine(w).bid.note, 'That is it.');
    await say(w, 'fine', { total: bid }); await run(w); assert.deepEqual([w.order('n1').state, w.eb('IVARS')], ['delivered', 4500 + bid], String(bid)); const l = lines(w).slice(1); for (const x of want) assert.ok(l.includes(x), `${bid}: ${l}`);
    const sum = w.A('IVARS').system.wealth.transactions.length; assert.ok(sum >= 1); const r = w.order('n1').result.npc; assert.equal(r.goods + r.bonus + r.fee, bid); w.close();
  }
});
test('he keeps the goods instead: no money, they are his', async () => {
  const w = await there(); await w.gm.executor.gmBid('n1', 300, ''); await w.settle(); await say(w, 'walk'); await run(w); assert.deepEqual([w.order('n1').state, w.order('n1').ended.how, w.eb('IVARS'), has(w)], ['ended', 'kept', 4500, 1]); await assert.rejects(w.gm.executor.gmStand('n1', 'npc')); w.close();
});
test('a yes to an offer that has changed does not count; the GM may still pay it all, or lose his temper', async () => {
  let w = await there(); await w.gm.executor.gmBid('n1', 600, ''); await w.settle(); await w.gm.executor.gmBid('n1', 400, ''); await w.settle(); await say(w, 'fine', { total: 600 }); await run(w); assert.deepEqual([w.order('n1').state, w.eb('IVARS')], ['settling', 4500]);
  await assert.rejects(w.gm.executor.gmBid('n1', 400), /on the table already/); await assert.rejects(w.gm.executor.gmBid('n1', 675), /Pay it, or offer less/); await assert.rejects(w.gm.executor.gmBid('n1', -1), /whole/);
  await w.gm.executor.gmStand('n1', 'npc'); await w.settle(); await run(w); assert.deepEqual([w.order('n1').state, w.eb('IVARS')], ['delivered', 5175]); w.close();
  w = await there(); await w.gm.executor.gmBid('n1', 600, ''); await w.settle(); await w.gm.executor.gmMove('n1', 'shit', 'Funny.'); await run(w); assert.equal(w.order('n1').bid, null); await say(w, 'fine', { total: 600 }); assert.equal(w.order('n1').state, 'settling'); await assert.rejects(w.gm.executor.gmBid('n1', 100), /passed/); w.close();
});
test('before he is there nobody can answer for the client, and a player cannot either', async () => {
  const w = await world({ buyer: 5000, fixer: 5000, days: 5, handOff: true }); await w.gm.store.append('npcoffer', 'n1', { fixerActorId: 'IVARS', fixerUserId: 'steven', routeId: 'fixer:IVARS', line: { uuid: RIFLE.uuid, name: RIFLE.name, img: '', type: RIFLE.type, unitPrice: 500, qty: 1, unitSize: 1 }, total: 600, live: true, npc: { name: 'Rourke', handoff: 'collection', bonus: 0, notes: '' } }); await w.settle();
  const p = pingFor(null, mine(w), { userId: 'steven', who, eb }); assert.match(p.text, /^Rourke has a new requisition for you: Assault Rifle, 600eb\.$/); await w.steven.store.append('take', 'n1', {}); await w.settle(); await w.steven.store.append('fulfil', 'n1', { total: 600, rev: 0, handoff: 'collection' }); await w.settle(); await run(w);
  await assert.rejects(w.gm.executor.gmBid('n1', 100), /passed/); await say(w, 'fine', { total: 100 }); await say(w, 'bid', { total: 1 }); assert.deepEqual([w.order('n1').bid, w.order('n1').charge], [null, 600]); w.close();
});
test('a deal that was claimed by 0.16, without the client\'s side in its plan, waits for the GM as well', async () => {
  const w = await there(), ev = w.gm.store.allEvents().filter((e) => e.orderId === 'n1').map((e) => (e.type === 'settling' ? { ...e, plan: { ...e.plan, handoff: ['fixer'] } } : e)); assert.deepEqual(orders.foldOrder(ev).sides, ['fixer', 'npc']); w.close();
});
for (const at of ['wallet', 'item']) test(`the GM's browser dies after "${at}" on a lower offer: another one finishes it once`, async () => {
  const w = await there(), gm2 = await w.join('gm2'); await w.gm.executor.gmBid('n1', 600, ''); await w.settle(); w.gm.executor.testing.failAfter = at; await w.steven.store.appendNext('fine', 'n1', { attempt: 0, total: 600 }); await w.settle(); await w.gm.executor.reconcile(); w.gm.close(); await w.wait(90); await w.takeOver(gm2);
  assert.equal(w.order('n1', gm2).state, 'delivered'); assert.equal(w.eb('IVARS'), 5100); w.close();
});
test('the client\'s picture goes with what they send, not with the dealer', async () => {
  const w = await there(); const o = mine(w), of = (x) => pingFor(x, o, { userId: 'steven', who, eb }); assert.equal(of({ ...snapshot(o), t: 'way', way: true, state: 'settling' })?.img, undefined);
  assert.equal(pingFor(null, { ...o, state: 'requested', track: null }, { userId: 'steven', who, eb }).img, 'rourke.webp'); w.close();
});
test('console rows: who it waits for, how far it is, and the bar while goods travel', async () => {
  const w = await world({ buyer: 5000, fixer: 5000, days: 5, handOff: true, lead: undefined }), rows = (c, u) => tasksFor(c.store.visibleOrders(), { userId: u, isGM: u === 'gm', who: () => ({ fixer: 'Ivars', buyer: 'Ronin' }), eb, world: 0 });
  await w.request('o1'); assert.equal(rows(w.gm, 'gm')[0].waitsOn, 'Waiting for Ivars to negotiate'); assert.deepEqual(rows(w.gm, 'gm')[0].steps.map((s) => s.state), ['done', 'now', 'todo', 'todo', 'todo', 'todo']); assert.equal(rows(w.steven, 'steven')[0].waitsOn, undefined, 'it is his turn');
  await w.steven.store.append('fulfil', 'o1', { total: 500, rev: 0 }); await w.settle(); await run(w); assert.equal(rows(w.gm, 'gm')[0].waitsOn, 'Waiting for Ivars to see the dealer');
  const o = { ...w.order('o1'), paused: { kind: 'transit' }, eta: { from: 100, at: 900 } }, r = tasksFor([o], { isGM: true, who: () => ({ fixer: 'Ivars', buyer: 'Ronin' }), eb, world: 200 })[0]; assert.deepEqual([r.waitsOn, r.bar], ['Items being delivered', { from: 100, to: 900 }]); w.close();
});
