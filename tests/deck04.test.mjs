/** Deck 0.21: the Desk is work for others, his own orders are on My orders with his steps on them; every Haggle says what it is worth; pop-ups ask the shared switch. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { world, RIFLE, KEVLAR } from './sim/world.mjs';
import { needsYou } from '../scripts/core/pings.js';

const setup = async (o = {}) => { const w = await world({ buyer: 5000, fixer: 5000, days: 5, handOff: true, ...o }); for (const c of [w.gm, w.peon, w.steven]) c.deck = true; return w; };
const own = async (w, id, p = RIFLE) => { await w.steven.store.append('request', id, { customerActorId: 'IVARS', fixerActorId: 'IVARS', fixerUserId: 'steven', routeId: 'fixer:IVARS', line: { uuid: p.uuid, name: p.name, img: '', type: p.type, unitPrice: p.price, qty: 1, unitSize: 1 }, total: p.price, delivery: { kind: 'inventory' }, live: true }); await w.settle(); };
const open = async (c, tab, more = {}) => { const app = c.ui.openFixer({ tab, ...more }); return { app, ctx: await app._prepareContext() }; };
const ids = (ctx) => ctx.deck.groups.flatMap((g) => g.rows.map((r) => r.key));

test('Deck: what a Fixer gets for himself is on My orders only, with every step he can take there; a job for the crew is on the Desk only', async () => {
  const w = await setup(); await own(w, 'mine'); await w.request('crew', KEVLAR); await w.settle();
  let s = await open(w.steven, 'desk'); assert.deepEqual(ids(s.ctx), ['crew']); assert.match(s.ctx.deck.purpose, /as a Fixer/);
  s = await open(w.steven, 'orders'); assert.deepEqual(ids(s.ctx), ['mine']); const one = s.ctx.deck.one;
  assert.equal(one.own, true); assert.equal(one.kicker, 'For yourself'); assert.ok(one.can.fulfil && one.nego, 'he can take it and settle where it comes from'); assert.equal(s.ctx.deck.groups[0].label, 'Needs you');
  assert.equal(s.ctx.tabs.find((t) => t.id === 'orders').count, 1); assert.equal(s.ctx.tabs.find((t) => t.id === 'desk').count, 1);
  assert.ok(one.can.cancel, 'his way out is Cancel order');
  s = await open(w.steven, 'desk', { orderId: 'mine' }); assert.equal(s.ctx.tab, 'orders', 'a notice about his own order opens it where it is'); assert.equal(s.ctx.deck.one.id, 'mine');
  s = await open(w.peon, 'orders'); assert.deepEqual(ids(s.ctx), ['crew']); assert.equal(s.ctx.deck.one.own, false); w.close();
});
test('Classic: the Desk lists his own order as before', async () => {
  const w = await setup(); w.steven.deck = false; await own(w, 'mine'); const s = await open(w.steven, 'desk'); assert.equal(s.ctx.desk.todo.length, 1); assert.equal(s.ctx.deck, undefined); w.close();
});
test('a Haggle that can be tried says with whom, what is won, what is lost and what it takes', async () => {
  const w = await setup(); await w.request('o', RIFLE); await w.settle(); const s = await open(w.steven, 'desk'), t = s.ctx.deck.one.haggle?.tries ?? [];
  assert.ok(t.length, 'one is open'); for (const x of t) for (const k of ['who', 'win', 'lose', 'rule', 'button', 'action', 'id']) assert.ok(x[k], k); w.close();
});
test('Deck templates: a Haggle is only offered inside the private box, and a GM adds a merchant to somebody\'s contacts', () => {
  const rd = (f) => readFileSync(new URL(`../templates/deck/${f}.hbs`, import.meta.url), 'utf8');
  for (const f of ['deal', 'gigs', 'fixer', 'shop']) assert.doesNotMatch(rd(f), /data-action="(haggle|gigHaggle)"/, f); assert.match(rd('haggle'), /data-action="\{\{action\}\}"/);
  for (const f of ['deal', 'gigs']) for (const m of rd(f).matchAll(/rfxDeckHaggle/g)) assert.match(rd(f).slice(Math.max(0, m.index - 420), m.index), /rfd-private/);
  assert.doesNotMatch(rd('fixer'), /Grant to/); assert.match(rd('fixer'), /Add to \{\{whose\}\} contacts/);
});
test('messages: a decision or a deal in trouble needs somebody; news of its progress does not', () => {
  assert.deepEqual(['order', 'approval', 'trouble', 'offer', 'gig', 'ready', 'bid'].map((kind) => needsYou({ kind })), Array(7).fill(true));
  assert.deepEqual(['news', 'accepted', 'delivered', 'delay', 'search', 'contact'].map((kind) => needsYou({ kind })), Array(6).fill(false));
});
