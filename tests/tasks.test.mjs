/** What the RAVEN//OS console is told about each order, for each person, along a whole deal in the simulated Foundry. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { world } from './sim/world.mjs';
import { tasksFor } from '../scripts/core/tasks.js';
import { waitingFor } from '../scripts/core/pings.js';

const eb = (n) => `${n}eb`, who = (o) => ({ fixer: 'Ivars', buyer: o.npc ? o.npc.name : 'Ronin' });
const run = async (w) => { await w.gm.executor.reconcile(); await w.settle(); };
const see = (w) => { const f = (c, userId, isGM = false) => tasksFor(c.store.visibleOrders(), { userId, isGM, who, eb, now: c.store.serverNow() }); return { buyer: f(w.peon, 'peon'), fixer: f(w.steven, 'steven'), gm: f(w.gm, 'gm', true) }; };
const short = (l) => l.map((t) => `${t.state}: ${t.title} | ${t.detail} | ${t.action}`);

test('a whole deal: each side sees its own next step, whoever goes first, and nothing once it is done', async () => {
  const w = await world({ buyer: 5000, fixer: 5000, days: 5, handOff: true, track: false });
  assert.deepEqual(see(w), { buyer: [], fixer: [], gm: [] });
  await w.request('o1'); await w.settle(); let s = see(w);
  assert.deepEqual(short(s.fixer), ['needs: Ronin wants Assault Rifle | Up to 500eb. | Source it']);
  assert.deepEqual(short(s.buyer), ['waiting: Assault Rifle from Ivars | Waiting for Ivars to source it. | Open']);
  assert.deepEqual(short(s.gm), ['deal: Assault Rifle | Ivars to Ronin, 500eb. Not sourced yet. | Open']); assert.equal(s.gm[0].hold, 'keep');
  assert.deepEqual([s.fixer[0].actorId, s.buyer[0].actorId, s.fixer[0].tab, s.buyer[0].tab], ['IVARS', 'RONIN', 'desk', 'orders']);
  await w.steven.store.append('fulfil', 'o1', { total: 500, rev: 0, hours: 5 }); await w.settle(); await run(w); s = see(w);
  assert.deepEqual(short(s.buyer), ['needs: Assault Rifle from Ivars | Ivars has it. You pay 500eb. | Hand Off']);
  assert.deepEqual(short(s.fixer), ['needs: Assault Rifle for Ronin | You are holding it. 500eb changes hands when you both accept. | Hand Off']);
  assert.match(s.gm[0].detail, /Nobody has accepted yet/);
  const act = async (c, tab, name) => { const app = c.ui.openFixer({ tab }); await app._prepareContext(); await app.constructor.DEFAULT_OPTIONS.actions[name].call(app, null, { dataset: { action: name, id: 'o1' } }); await w.settle(); };
  await act(w.peon, 'orders', 'receive'); s = see(w);
  assert.deepEqual(short(s.buyer), ['waiting: Assault Rifle from Ivars | You are ready. Waiting for Ivars. 500eb. | Open']);
  assert.match(s.fixer[0].detail, /^Ronin is ready and pays 500eb/); assert.match(s.gm[0].detail, /Ronin is ready\.$/);
  await w.gm.executor.gmKeep('o1', true); await w.settle(); await act(w.steven, 'desk', 'give'); await run(w); s = see(w);
  assert.match(s.buyer[0].detail, /The GM is holding this deal/); assert.equal(s.gm[0].state, 'needs'); assert.equal(s.gm[0].hold, 'letgo'); assert.match(s.gm[0].title, /^You are holding Assault Rifle/);
  await w.gm.executor.gmKeep('o1', false); await w.settle(); await run(w); assert.equal(w.order('o1').state, 'delivered'); assert.deepEqual(see(w), { buyer: [], fixer: [], gm: [] }); w.close();
});
test('the buyer never learns the Fixer\'s terms, and the lines agree with what the login message counts', async () => {
  const w = await world({ buyer: 5000, fixer: 5000, days: 5, handOff: true, track: false });
  await w.request('o1'); await w.request('o2'); await w.steven.store.append('fulfil', 'o1', { total: 500, rev: 0, hours: 5 }); await w.settle(); await run(w);
  const s = see(w); assert.ok(!/hour|supplier|haggle|margin/i.test(JSON.stringify(s.buyer)));
  for (const [c, id, list] of [[w.peon, 'peon', s.buyer], [w.steven, 'steven', s.fixer]]) {
    const n = waitingFor(c.store.visibleOrders(), { userId: id }).reduce((a, x) => a + (x.orderId ? 1 : Number(x.text.split(' ')[0])), 0);
    assert.equal(list.filter((t) => t.state === 'needs').length, n);
  }
  w.close();
});
test('a bystander sees nothing; a retail order has no deal line for the GM', async () => {
  const w = await world({ buyer: 0, fixer: 5000, days: 5 }), alex = await w.join('alex'); await w.request('o1'); await w.retail('o2'); await run(w);
  assert.deepEqual(tasksFor(alex.store.visibleOrders(), { userId: 'alex', who, eb }), []);
  assert.deepEqual(see(w).gm.map((t) => t.orderId), ['o1']);
  const mine = see(w).buyer.find((t) => t.orderId === 'o2'); assert.equal(mine.state, 'waiting'); assert.ok(mine.detail.length > 3); w.close();
});
