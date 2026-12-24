/** The Hand Off, the shop's choice and the private messages, as each person sees them (0.8.0): the real window code, without a screen. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { world, RIFLE, KEVLAR } from './sim/world.mjs';
import { snapshot, pingFor, waitingFor } from '../scripts/core/pings.js';

const setup = (o = {}) => world({ buyer: 5000, fixer: 5000, days: 5, handOff: true, ...o });
const run = async (w) => { await w.gm.executor.reconcile(); await w.settle(); };
const open = async (c, tab) => { const app = c.ui.openFixer({ tab }), ctx = await app._prepareContext(); return { app, ctx, act: async (name, dataset, ev = null) => { await app.constructor.DEFAULT_OPTIONS.actions[name].call(app, ev, { dataset: { action: name, ...dataset } }); return app.status; } }; };
const hours = (w) => w.bank('IVARS') + 8 * w.daysOf('IVARS');
const names = { fixer: 'Ivars', buyer: 'Ronin' }, eb = (n) => `${n}eb`;
const eye = (w, userId) => { let was = new Map(); const see = () => { const c = { peon: w.peon, steven: w.steven, gm: w.gm }[userId], out = [], next = new Map();
  for (const o of c.store.visibleOrders()) { const p = pingFor(was.get(o.id) ?? null, o, { userId, isGM: userId === 'gm', who: o.npc ? { ...names, buyer: o.npc.name } : names, eb }); if (p) out.push(`${p.kind}: ${p.text}`); next.set(o.id, snapshot(o)); } was = next; return out; }; see(); return see; };

test('shop: with a Fixer who can get it nothing is chosen beforehand; the two ways say what they cost', async () => {
  const w = await setup(), s = await open(w.peon, 'shop'); await s.act('pick', { uuid: KEVLAR.uuid }); let d = (await s.app._prepareContext()).detail;
  assert.deepEqual([d.choose, d.button, d.total, d.routes.map((r) => [r.label, r.on])], [true, null, null, [['Buy retail', false], ['Ask Ivars', false]]]);
  assert.match(d.routes[0].cost, /of your own work hour/); assert.match(d.routes[1].cost, /none of your work hours/); assert.match(d.routes[1].how, /both accept the Hand Off/);
  await s.act('request', {}); await w.settle(); assert.equal(w.gm.store.allOrders().length, 0, 'nothing can be sent before choosing');
  await s.act('route', { route: d.routes[1].id }); d = (await s.app._prepareContext()).detail; assert.match(d.button, /^Ask Ivars · up to /); assert.equal(d.choose, false);
  await s.act('pick', { uuid: RIFLE.uuid }); d = (await s.app._prepareContext()).detail; assert.equal(d.routes.length, 1); assert.match(d.button, /^Ask Ivars/); w.close();
});
test('the whole way through both windows', async () => {
  const w = await setup(); await w.request('o1'); let f = await open(w.steven, 'desk'); assert.match(f.ctx.desk.todo[0].fulfilText, /500eb · 5h of work/);
  assert.match(await f.act('fulfil', { id: 'o1' }), /you both accept the Hand Off/); await w.settle(); await run(w);
  f = await open(w.steven, 'desk'); let c = await open(w.peon, 'orders'), h = f.ctx.desk.holding[0], m = c.ctx.mine[0];
  assert.equal(f.ctx.desk.todo.length, 0); assert.match(h.hand.title, /^Holding for Ronin: Assault Rifle.*, 500eb due$/); assert.match(h.note, /Not your own gear/); assert.deepEqual([h.can.give, m.can.receive, h.label, m.label], [true, true, 'Ready for Hand Off', 'Ready for Hand Off']);
  assert.deepEqual(['orders', 'desk'].map((id) => [...c.ctx.tabs, ...f.ctx.tabs].find((t) => t.id === id && t.active)?.count), [1, 1]);
  assert.match(await c.act('receive', { id: 'o1' }), /Ivars still has to accept/); await w.settle(); await run(w); m = (await open(w.peon, 'orders')).ctx.mine[0]; assert.equal(m.label, 'Waiting for Ivars'); assert.deepEqual(m.hand.sides, [{ who: 'Ivars', ready: false, byGM: false }, { who: 'You', ready: true, byGM: false }]);
  assert.match(await c.act('receive', { id: 'o1' }), /has changed/); assert.match(await f.act('give', { id: 'o1' }), /It changes hands now/); await w.settle(); await run(w); assert.equal(w.order('o1').state, 'delivered'); assert.equal(w.eb('RONIN'), 4500); w.close();
});
test('GM: sees the Hand Off apart, can hold it, let it go, and calls it off knowing what that does', async () => {
  const w = await setup(); await w.place('o1'); await run(w); let g = await open(w.gm, 'gm'); assert.deepEqual([g.ctx.queue.length, g.ctx.hands.length, g.ctx.all.length], [0, 1, 0]); assert.deepEqual(g.ctx.hands[0].hand.stand.map((s) => s.text), ['Accept for Ivars', 'Accept for Ronin']);
  assert.match(await g.act('keep', { id: 'o1' }), /holding this deal/); await w.settle(); g = await open(w.gm, 'gm'); assert.deepEqual([g.ctx.queue.length, g.ctx.hands.length], [1, 0]);
  for (const s of ['fixer', 'customer']) await g.act('stand', { id: 'o1', side: s }); await w.settle(); await run(w); assert.equal((await open(w.peon, 'orders')).ctx.mine[0].label, 'Waiting for the GM'); assert.equal(w.eb('RONIN'), 5000);
  await g.act('calloff', { id: 'o1' }); const p = (await g.app._prepareContext()).queue[0].panel; assert.match(p.money, /Nobody has paid\. Ronin keeps 500eb/); assert.deepEqual([p.give, p.keep], ['Call off, give 5h back', 'Call off, 5h stay spent']);
  await g.act('callOffGo', { keep: 'true' }); await w.settle(); await run(w); assert.deepEqual([w.order('o1').state, hours(w), w.eb('RONIN')], ['refunded', 35, 5000]);
  const f = (await open(w.steven, 'desk')).ctx.desk.rest[0], m = (await open(w.peon, 'orders')).ctx.mine[0]; assert.deepEqual([f.label, m.label], ['Called off', 'Called off']); assert.match(f.note, /hours you put in stay spent/); assert.doesNotMatch(m.note, /hour/); w.close();
});
test('a revised offer has Accept and Decline, and no Cancel beside them', async () => {
  const w = await setup(); await w.request('o1'); assert.equal((await open(w.peon, 'orders')).ctx.mine[0].can.cancel, true); await w.steven.store.append('revise', 'o1', { rev: 1, total: 700, reason: 'x' }, 1); await w.settle();
  const { can } = (await open(w.peon, 'orders')).ctx.mine[0]; assert.deepEqual([can.accept, can.decline, can.cancel], [true, true, undefined]); w.close();
});
test('messages: each to the side that was waiting, never about one\'s own click', async () => {
  const w = await setup(), P = eye(w, 'peon'), S = eye(w, 'steven'), G = eye(w, 'gm'), all = () => [P(), S(), G()];
  await w.request('o1'); assert.deepEqual(all(), [[], ['order: Ronin asks you for Assault Rifle, up to 500eb.'], []]);
  await w.steven.store.append('revise', 'o1', { rev: 1, total: 600, reason: 'x' }, 1); await w.settle(); assert.deepEqual(all(), [['revised: Ivars asks 600eb for Assault Rifle.'], [], []]);
  await w.peon.store.append('accept', 'o1', { rev: 1, total: 600 }, 1); await w.settle(); assert.deepEqual(all(), [[], ['accepted: Ronin accepts 600eb for Assault Rifle. Yours to source.'], []]);
  const rev = (await import('../scripts/core/orders.js')).fulfilRev(w.order('o1')); await w.steven.store.append('fulfil', 'o1', { total: 600, rev, hours: 5 }, rev); await w.settle(); await run(w);
  assert.deepEqual(all(), [['handoff: Ivars has your Assault Rifle. Ready for the Hand Off.'], ['handoff: You have Assault Rifle for Ronin. Ready for the Hand Off.'], []]);
  await w.peon.store.append('receive', 'o1', { attempt: 0 }, 0); await w.settle(); assert.deepEqual(all(), [[], ['handoff: Ronin is ready to hand off Assault Rifle. Waiting for you.'], []]);
  await w.steven.store.append('give', 'o1', { attempt: 0 }, 0); await w.settle(); await run(w); assert.deepEqual(all(), [['delivered: Assault Rifle is yours.'], ['delivered: Assault Rifle went to Ronin. 600eb paid.'], []]); assert.deepEqual(all(), [[], [], []]);
  await w.request('o2'); all(); await w.steven.store.append('refuse', 'o2', { reason: 'The Fixer turned the job down.' }); await w.settle(); assert.deepEqual(all(), [['declined: Assault Rifle: The Fixer turned the job down.'], [], []]);
  await w.request('o3'); all(); await w.peon.store.append('cancel', 'o3', {}); await w.settle(); assert.deepEqual(all(), [[], ['cancelled: Ronin no longer wants Assault Rifle.'], []]);
  await w.place('o4'); await run(w); all(); await w.gm.executor.gmCallOff('o4'); await w.settle(); await run(w); assert.deepEqual(all(), [['off: Assault Rifle: the GM called the deal off.'], ['off: Assault Rifle: the GM called the deal off.'], []]); w.close();
});
test('messages: the first look says nothing about what was already there; a player\'s message never names a merchant', async () => {
  const w = await setup(); await w.place('o1'); await run(w); const P = eye(w, 'peon'); assert.deepEqual(P(), []); await w.peon.store.append('receive', 'o1', { attempt: 0 }, 0); await w.steven.store.append('give', 'o1', { attempt: 0 }, 0); await w.settle(); await run(w); assert.deepEqual(P(), ['delivered: Assault Rifle is yours.']); w.close();
});
test('NPC: ticked, the GM is asked once and answers as them; the Fixer only knows he waits for Rourke', async () => {
  const w = await setup(), G = eye(w, 'gm'); await w.gm.store.append('npcoffer', 'n1', { fixerActorId: 'IVARS', fixerUserId: 'steven', routeId: 'fixer:IVARS', line: { uuid: RIFLE.uuid, name: RIFLE.name, img: '', type: RIFLE.type, unitPrice: 500, qty: 1, unitSize: 1 }, total: 600, live: true, npc: { name: 'Rourke', handoff: 'collection', bonus: 0, notes: '', play: true } }); await w.settle();
  await w.steven.store.append('take', 'n1', {}); await w.settle(); const f = await open(w.steven, 'desk'); await f.act('handover', { id: 'n1', handoff: 'collection' }); await w.settle(); await run(w);
  assert.deepEqual(G(), ["handoff: Ivars is ready to hand over Assault Rifle. Rourke's side is yours."]); const h = (await open(w.steven, 'desk')).ctx.desk.holding[0]; assert.deepEqual([h.label, h.can.give], ['Waiting for Rourke', undefined]); assert.doesNotMatch(JSON.stringify(h), /\bGM\b/);
  const g = await open(w.gm, 'gm'); assert.deepEqual(g.ctx.queue[0].hand.stand, [{ side: 'npc', text: 'Hand Off as Rourke · pay 600eb', main: true }]); await g.act('stand', { id: 'n1', side: 'npc' }); await w.settle(); await run(w); assert.deepEqual([w.order('n1').state, w.eb('IVARS')], ['delivered', 5100]); w.close();
});

test('coming in later: one line for what was waiting, the open order first, and each wait named', async () => {
  const w = await setup(), W = (c, userId) => waitingFor(c.store.visibleOrders(), { userId, isGM: userId === 'gm' }).map((p) => [p.tab, p.orderId, p.text]);
  await w.place('o1'); await run(w); await w.wait(5); await w.retail('r1'); await run(w); assert.deepEqual([W(w.peon, 'peon'), W(w.steven, 'steven'), W(w.gm, 'gm')], [[['orders', 'o1', 'Assault Rifle is waiting for you.']], [['desk', 'o1', 'Assault Rifle is waiting for you.']], []]);
  let m = (await open(w.peon, 'orders')).ctx.mine; assert.deepEqual(m.map((o) => o.id), ['o1', 'r1'], 'the delivered one is newer, and still below'); assert.match(m[0].note, /Ask the GM to call it off/);
  await w.request('o2'); assert.deepEqual(W(w.steven, 'steven'), [['desk', null, '2 orders are waiting for you.']]);
  await w.peon.store.append('receive', 'o1', { attempt: 0 }, 0); await w.settle(); assert.deepEqual(W(w.peon, 'peon'), []); w.gm.close(); await w.steven.store.append('give', 'o1', { attempt: 0 }, 0); await w.settle();
  m = (await open(w.peon, 'orders')).ctx.mine.find((o) => o.id === 'o1'); assert.equal(m.label, 'Waiting for a GM to connect'); w.close();
});
