/** The Fixer on Deck (0.19): the queue beside one selected deal, as the real window code works it out, without a screen. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { world, RIFLE, KEVLAR } from './sim/world.mjs';
import { paidDealer } from '../scripts/core/deal.js';

const setup = (o = {}) => world({ buyer: 5000, fixer: 5000, days: 5, handOff: true, ...o });
const run = async (w) => { await w.settle(); await w.gm.executor.reconcile(); await w.settle(); };
const open = async (c, tab) => { const app = c.ui.openFixer({ tab }), ctx = await app._prepareContext(); return { app, ctx, act: async (name, dataset) => { await app.constructor.DEFAULT_OPTIONS.actions[name].call(app, null, { dataset: { action: name, ...dataset } }); return app.status; } }; };
const again = (s) => s.app._prepareContext();
const post = async (w, id, product = RIFLE, total = 600) => { await w.gm.store.append('npcoffer', id, { fixerActorId: 'IVARS', fixerUserId: 'steven', routeId: 'fixer:IVARS', line: { uuid: product.uuid, name: product.name, img: '', type: product.type, unitPrice: product.price, qty: 1, unitSize: 1 }, total, live: true, npc: { name: 'Rourke', handoff: 'collection', bonus: 0, notes: '', play: false } }); await w.settle(); };
const rows = (d) => d.groups.flatMap((g) => g.rows);

test('Classic: no Deck view is worked out, the page is as it was', async () => {
  const w = await setup(); await post(w, 'n1'); const { ctx } = await open(w.steven, 'desk');
  assert.equal(ctx.deck, undefined); assert.equal(ctx.desk.todo[0].id, 'n1'); w.close();
});

test('Deck: the desk is a queue beside one selected deal, and the deal in view says what there is to do', async () => {
  const w = await setup(); w.steven.deck = true; await post(w, 'n1'); await post(w, 'n2', KEVLAR, 60);
  const s = await open(w.steven, 'desk'), d = s.ctx.deck;
  assert.deepEqual([d.side, d.hist, d.groups.map((g) => [g.label, g.rows.length])], ['fixer', false, [['Needs you', 2]]]);
  assert.deepEqual(d.seg.map((x) => [x.label, x.on, x.n]), [['Active', true, 2], ['History', false, 0]]);
  const [a, b] = rows(d); assert.equal(a.sel, true); assert.equal(d.one.id, a.key); assert.ok(d.one.nego, 'the Negotiation is on the selected deal');
  assert.deepEqual([a.needs, b.needs, d.one.needs, a.state, a.tone], ['Set terms', 'See the job', 'Needs you', 'Negotiation', 'yellow']);
  await s.act('deckPick', { id: b.key }); const e = (await again(s)).deck; assert.equal(e.one.id, b.key); assert.deepEqual(rows(e).map((r) => r.needs), ['See the job', 'Set terms']); w.close();
});

test('Deck: the deal in view is followed into History, and the window never moves on to another deal by itself', async () => {
  const w = await setup(); w.steven.deck = true; w.gm.deck = true; await post(w, 'n1'); await post(w, 'n2', KEVLAR, 60);
  const s = await open(w.steven, 'desk'); await s.act('deckPick', { id: 'n2' }); assert.equal((await again(s)).deck.one.id, 'n2');
  const g = await open(w.gm, 'gm'); await g.act('deckPick', { id: 'n2' }); await g.act('closeOrder', { id: 'n2' }); await run(w);
  for (const x of [s, g]) { const d = (await again(x)).deck; assert.deepEqual([d.hist, d.one?.id, d.one?.done, d.seg[1].on], [true, 'n2', true, true], 'the finished deal stays in view, in History'); }
  await s.act('deckSeg', { on: 'false' }); let d = (await again(s)).deck; assert.deepEqual([d.hist, d.one.id], [false, 'n1'], 'asked for Active: its first deal');
  s.app.sel = 'nothing-by-that-name'; d = (await again(s)).deck; assert.equal(d.one, null); assert.equal(rows(d).some((r) => r.sel), false); assert.match(d.pick, /no longer here/);
  await s.act('deckPick', { id: 'n1' }); assert.equal((await again(s)).deck.one.id, 'n1');
  await s.act('view', { tab: 'orders' }); await s.act('view', { tab: 'desk' }); assert.equal((await again(s)).deck.one.id, 'n1', 'another page and back: a fresh selection, the first deal'); w.close();
});

test('Deck: an order just placed is the one in view, also once it has arrived', async () => {
  const w = await setup(); w.peon.deck = true; await w.request('o1');
  const s = await open(w.peon, 'shop'); await s.act('pick', { uuid: KEVLAR.uuid }); const d = (await again(s)).detail; await s.act('route', { route: d.routes[0].id }); await s.act('request', {});
  let c = await again(s); assert.equal(s.app.tab, 'orders'); assert.equal(c.deck.one.name, 'Kevlar'); assert.notEqual(c.deck.one.id, 'o1');
  s.app.jumpTo = null; await run(w); c = await again(s); // as after a draw, and the GM's browser has settled it
  assert.equal(c.deck.one.name, 'Kevlar'); assert.equal(c.deck.hist, !!c.deck.one.done); w.close();
});

test('what the Fixer made counts a won Haggle when the purchase was made for him', () => {
  const o = { took: false, buy: null, ask: null, track: { list: 50 }, line: { unitPrice: 50, qty: 1 }, haggle: { buy: { won: true, rank: 6, merchantId: null } }, source: null, deal: 'off' };
  assert.equal(paidDealer(o), 45, 'no record of the purchase: the dealer\'s price after the Haggle, not the list price');
  assert.equal(paidDealer({ ...o, haggle: {} }), 50); assert.equal(paidDealer({ ...o, buy: { total: 40 } }), 40); assert.equal(paidDealer({ ...o, took: true }), 0);
});
