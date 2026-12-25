/** The Hand Off (0.8.0): sourcing spends the hours, both sides accept, then money and goods move together. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { world, RIFLE } from './sim/world.mjs';
import { STARTERS } from '../scripts/core/merchants.js';

const setup = (o = {}) => world({ buyer: 5000, fixer: 5000, days: 5, handOff: true, track: false, ...o });
const run = async (w, c = w.gm) => { await c.executor.reconcile(); await w.settle(); };
const hours = (w) => w.bank('IVARS') + 8 * w.daysOf('IVARS');
const at = (w, id) => w.order(id).attempt;
const receive = async (w, id) => { const a = at(w, id), r = await w.peon.store.append('receive', id, { attempt: a }, a); await w.settle(); return r; };
const give = async (w, id) => { const a = at(w, id), r = await w.steven.store.append('give', id, { attempt: a }, a); await w.settle(); return r; };
const books = (w, id) => [w.order(id).state, w.eb('RONIN'), w.eb('IVARS'), w.items('RONIN', id), hours(w)];
const post = async (w, id, npc = {}) => { await w.gm.store.append('npcoffer', id, { fixerActorId: 'IVARS', fixerUserId: 'steven', routeId: 'fixer:IVARS', line: { uuid: RIFLE.uuid, name: RIFLE.name, img: '', type: RIFLE.type, unitPrice: RIFLE.price, qty: 1, unitSize: 1 }, total: RIFLE.price + 100, live: true, npc: { name: 'Rourke', handoff: 'collection', bonus: 0, notes: '', ...npc } }); await w.settle();
  await w.steven.store.append('take', id, {}); await w.settle(); await w.steven.store.append('fulfil', id, { total: RIFLE.price + 100, rev: 0, handoff: 'collection', met: false, hours: 5 }); await w.settle(); };
import * as orders from '../scripts/core/orders.js';
const acts = (w, id, userId) => orders.actionsFor(w.order(id), { userId, isGM: userId === 'gm' });
const fight = [{ started: true, combatants: [{ actorId: 'RONIN' }] }];

test('sourcing spends the hours and nothing else; then both sides are asked', async () => {
  const w = await setup(); await w.place('o1'); await run(w);
  assert.deepEqual(books(w, 'o1'), ['settling', 5000, 5000, 0, 35]); assert.equal(w.order('o1').paused.kind, 'handoff');
  assert.deepEqual(acts(w, 'o1', 'peon'), ['receive']); assert.deepEqual(acts(w, 'o1', 'steven'), ['give']);
  assert.deepEqual(acts(w, 'o1', 'gm'), ['stand-fixer', 'stand-customer', 'calloff', 'keep']);
  assert.equal(orders.gmQueue([w.order('o1')], { now: Date.now() + 1e9 }).length, 0, 'waiting for players is not the GM\'s problem'); assert.equal(w.gm.executor.hasOpenWork(), false); w.close();
});
for (const first of ['receive', 'give']) test(`either order, any time apart: "${first}" first`, async () => {
  const w = await setup(); await w.place('o1'); await run(w); const [a, b] = first === 'receive' ? [receive, give] : [give, receive];
  await a(w, 'o1'); await run(w); assert.deepEqual(books(w, 'o1'), ['settling', 5000, 5000, 0, 35]); await w.wait(200); await run(w); assert.equal(w.order('o1').state, 'settling');
  await b(w, 'o1'); await run(w); assert.deepEqual(books(w, 'o1'), ['delivered', 4500, 5000, 1, 35]); await run(w); assert.deepEqual(books(w, 'o1'), ['delivered', 4500, 5000, 1, 35]); w.close();
});
test('nobody can accept for the other side, for someone else, twice, or before the goods are there', async () => {
  const w = await setup(); await w.place('o1');
  await w.peon.store.append('receive', 'o1', { attempt: 0 }, 0); await w.settle(); await run(w); assert.deepEqual(w.order('o1').hands, {}, 'accepted before it was sourced: does not count');
  await w.peon.store.append('give', 'o1', { attempt: 0 }, 0); await w.steven.store.append('receive', 'o1', { attempt: 0 }, 0); await w.peon.store.append('stand', 'o1', { side: 'fixer', attempt: 0 }, 1); await w.settle(); await run(w);
  assert.deepEqual(w.order('o1').hands, {}); assert.deepEqual(books(w, 'o1'), ['settling', 5000, 5000, 0, 35]);
  await assert.rejects(w.peon.executor.gmStand('o1', 'fixer'), /Only a GM/); await give(w, 'o1'); assert.equal(await give(w, 'o1'), false); w.close();
});
test('the GM accepts for whoever is away; the record says it was the GM', async () => {
  const w = await setup(); await w.place('o1'); await run(w); await give(w, 'o1'); await w.gm.executor.gmStand('o1', 'customer'); await w.settle(); await run(w);
  assert.deepEqual(books(w, 'o1'), ['delivered', 4500, 5000, 1, 35]); assert.deepEqual([w.order('o1').hands.customer.gm, w.order('o1').hands.fixer.gm], [true, false]);
  await assert.rejects(w.gm.executor.gmStand('o1', 'fixer'), /has changed/); w.close();
});
test('both accept with no GM there: it waits, and goes through once when one connects', async () => {
  const w = await setup(); await w.place('o1'); await run(w); w.gm.close(); await receive(w, 'o1'); await give(w, 'o1');
  const gm2 = await w.join('gm2'); await w.takeOver(gm2); await run(w, gm2); assert.deepEqual(books(w, 'o1'), ['delivered', 4500, 5000, 1, 35]); w.close();
});
test('the buyer spent the money meanwhile: nothing moves, and it goes on when the money is back', async () => {
  const w = await setup(); await w.place('o1'); await run(w); const a = () => w.gm.game.actors.get('RONIN'); await a().update({ 'system.wealth.value': 100 }); await w.settle();
  await receive(w, 'o1'); await give(w, 'o1'); await run(w); assert.deepEqual(books(w, 'o1'), ['settling', 100, 5000, 0, 35]); assert.equal(w.order('o1').paused.kind, 'funds-customer');
  assert.ok(acts(w, 'o1', 'gm').includes('calloff')); await a().update({ 'system.wealth.value': 700 }); await w.settle(); await run(w); assert.deepEqual(books(w, 'o1'), ['delivered', 200, 5000, 1, 35]); w.close();
});
test('the buyer is in a fight: the Fixer can still source; the goods change hands after it', async () => {
  const w = await setup(); await w.gm.send({ op: 'combats', value: fight }); await w.place('o1'); await run(w); assert.deepEqual([w.order('o1').paused?.kind, hours(w)], ['handoff', 35]);
  await receive(w, 'o1'); await give(w, 'o1'); await run(w); assert.deepEqual([w.order('o1').paused.kind, w.eb('RONIN')], ['combat', 5000]);
  await w.gm.send({ op: 'combats', value: [] }); await run(w); assert.deepEqual(books(w, 'o1'), ['delivered', 4500, 5000, 1, 35]); w.close();
});
test('called off: nothing was paid; the hours go back, or stay spent if the GM says so', async () => {
  for (const [keepHours, left] of [[false, 40], [true, 35]]) { const w = await setup(); await w.place('o1'); await run(w); await give(w, 'o1'); await w.gm.executor.gmCallOff('o1', { keepHours }); await w.settle(); await run(w);
    assert.deepEqual(books(w, 'o1'), ['refunded', 5000, 5000, 0, left]); assert.equal(w.order('o1').calledOff, true);
    await receive(w, 'o1'); await run(w); assert.deepEqual(books(w, 'o1'), ['refunded', 5000, 5000, 0, left], 'a late acceptance changes nothing'); w.close(); }
});
test('called off: the piece is back on the merchant\'s shelf, whatever happens to the hours', async () => {
  const goods = ['weapon', 'ammo'].flatMap((type) => Array.from({ length: 60 }, (_, i) => ({ uuid: `Compendium.sim.gear.Item.${type}${i}`, name: `${type} ${i}`, type, price: [20, 50, 100, 500][i % 4] })));
  for (const keepHours of [false, true]) { const w = await setup({ products: goods }), m = STARTERS.find((x) => x.id === 'rfxBrassTacks'); await w.gm.merchants.grantContact('IVARS', m.id); await w.settle();
    const l = (await w.gm.merchants.shelf(m)).find((x) => x.kind === 'rare'), week = w.gm.merchants.campaignWeek(), source = { kind: 'shelf', merchantId: m.id, week }; const { leftOf } = await import('../scripts/core/merchants.js'), left = () => leftOf(l, m.id, week, w.gm.store.allOrders());
    await w.request('o1', l); await w.steven.store.append('fulfil', 'o1', { total: l.price, rev: 0, source }, 0); await w.settle(); await run(w); assert.deepEqual([w.order('o1').paused?.kind, left()], ['handoff', 0]);
    await w.gm.executor.gmCallOff('o1', { keepHours }); await w.settle(); await run(w); assert.equal(left(), 1); w.close(); }
});
test('called off in the same moment as the last acceptance: one of the two, never half', async () => {
  let off = 0, sold = 0;
  for (let i = 0; i < 40; i++) { const w = await setup({ latency: () => (i * 7) % 11 }); await w.place('o1'); await run(w); await give(w, 'o1');
    const a = at(w, 'o1'), late = i % 8, p = [w.peon.store.append('receive', 'o1', { attempt: a }, a), (async () => { await w.wait(late * 4); return w.gm.executor.gmCallOff('o1').catch((e) => e); })(), (async () => { await w.wait((i % 5) * 5); return w.gm.executor.reconcile(); })()];
    await Promise.all(p); for (let n = 0; n < 4; n++) { await w.settle(); await run(w); await w.wait(20); }
    const got = JSON.stringify(books(w, 'o1')); if (got === '["refunded",5000,5000,0,40]') off++; else { assert.equal(got, '["delivered",4500,5000,1,35]'); sold++; } w.close(); }
  assert.ok(off > 0 && sold > 0, `both happen (${off} off, ${sold} sold)`);
});
test('held before it is sourced: survives everything, both may accept, nothing moves until the GM lets go', async () => {
  const w = await setup(); await w.request('o1'); await w.gm.executor.gmKeep('o1', true); await w.settle(); await w.steven.store.append('fulfil', 'o1', { total: 500, rev: 0, hours: 5 }); await w.settle(); await run(w); await receive(w, 'o1'); await give(w, 'o1');
  const gm2 = await w.join('gm2'); await w.takeOver(gm2); assert.deepEqual(books(w, 'o1'), ['settling', 5000, 5000, 0, 35]); assert.equal(orders.gmQueue([w.order('o1')]).length, 1, 'the GM finds it in his queue');
  assert.deepEqual(acts(w, 'o1', 'gm'), ['calloff', 'letgo']); await gm2.executor.gmKeep('o1', false); await w.settle(); await w.takeOver(gm2); await run(w); assert.deepEqual(books(w, 'o1'), ['delivered', 4500, 5000, 1, 35]);
  await assert.rejects(w.gm.executor.gmKeep('o1', true), /has changed/); w.close();
});
test('held with the Hand Off switched off for the world: still held', async () => {
  const w = await setup({ handOff: false }); await w.request('o1'); await w.gm.executor.gmKeep('o1', true); await w.settle(); await w.steven.store.append('fulfil', 'o1', { total: 500, rev: 0, hours: 5 }); await w.settle(); await run(w); assert.equal(w.order('o1').paused?.kind, 'handoff'); w.close();
});
test('NPC: by itself as before; ticked, it waits for the GM\'s one click; a hold can still be put on it', async () => {
  let w = await setup(); await post(w, 'n1'); await run(w); assert.deepEqual([w.order('n1').state, w.eb('IVARS'), hours(w)], ['delivered', 5100, 35.5]); w.close();
  w = await setup(); await post(w, 'n1', { play: true }); await run(w); assert.deepEqual([w.order('n1').paused?.kind, w.eb('IVARS'), orders.gmQueue([w.order('n1')]).length], ['handoff', 5000, 1]); assert.deepEqual(acts(w, 'n1', 'steven'), []);
  assert.deepEqual(acts(w, 'n1', 'gm'), ['stand-npc', 'calloff']); await w.gm.executor.gmStand('n1', 'npc'); await w.settle(); await run(w); assert.deepEqual([w.order('n1').state, w.eb('IVARS')], ['delivered', 5100]); w.close();
  w = await setup(); await post(w, 'n1', { play: true }); await run(w); await w.gm.executor.gmCallOff('n1', { keepHours: true }); await w.settle(); await run(w); assert.deepEqual([w.order('n1').state, w.eb('IVARS'), hours(w)], ['refunded', 5000, 35.5]); w.close();
});
test('NPC not ticked: holding the offer beforehand gives it a Hand Off after all', async () => {
  const w = await setup(); await w.gm.store.append('npcoffer', 'n1', { fixerActorId: 'IVARS', fixerUserId: 'steven', routeId: 'fixer:IVARS', line: { uuid: RIFLE.uuid, name: RIFLE.name, img: '', type: RIFLE.type, unitPrice: 500, qty: 1, unitSize: 1 }, total: 600, live: true, npc: { name: 'Rourke', handoff: 'collection', bonus: 0, notes: '' } }); await w.settle();
  await w.steven.store.append('take', 'n1', {}); await w.settle(); await w.gm.executor.gmKeep('n1', true); await w.settle(); await w.steven.store.append('fulfil', 'n1', { total: 600, rev: 0, handoff: 'collection', met: false }); await w.settle(); await run(w); assert.equal(w.order('n1').paused?.kind, 'handoff');
  await w.gm.executor.gmStand('n1', 'npc'); await w.settle(); await run(w); assert.deepEqual([w.order('n1').state, w.eb('IVARS')], ['delivered', 5100]); w.close();
});
for (const seed of [3, 4, 5]) test(`random: accepts, holds, denials, two GMs, dying browsers (seed ${seed}). Every order is paid and delivered, or neither`, async () => {
  let x = seed; const rnd = (n) => { x = (x * 1103515245 + 12345) & 0x7fffffff; return (x >> 8) % n; };
  for (let round = 0; round < 8; round++) {
    const w = await setup({ latency: () => rnd(9) }), gm2 = await w.join('gm2'), ids = ['a', 'b', 'c', 'd'], quiet = (p) => p.catch(() => {});
    for (const id of ids) await w.place(id);
    for (let n = 0; n < 40; n++) { const id = ids[rnd(4)], g = rnd(2) ? w.gm : gm2, o = w.order(id), a = o.attempt;
      const does = [() => w.peon.store.append('receive', id, { attempt: a }, a), () => w.steven.store.append('give', id, { attempt: a }, a), () => g.executor.reconcile(), () => g.executor.reconcile(), () => g.executor.gmKeep(id, !o.kept), () => g.executor.gmStand(id, rnd(2) ? 'fixer' : 'customer'), () => g.executor.gmCallOff(id, { keepHours: !!rnd(2) }),
        () => { if (!rnd(3)) g.executor.testing.failAfter = ['time', 'wallet', 'item'][rnd(3)]; }][rnd(8)];
      const p = quiet(Promise.resolve().then(does)); if (rnd(3)) await p; await w.wait(rnd(12)); }
    for (const g of [w.gm, gm2]) g.executor.testing.failAfter = null; await w.wait(200); await w.settle();
    for (const id of ids) { if (w.order(id).kept) await quiet(w.gm.executor.gmKeep(id, false)); }
    for (let n = 0; n < 6; n++) { await w.takeOver(w.gm); await w.takeOver(gm2); for (const id of ids) for (const s of ['fixer', 'customer']) await quiet(w.gm.executor.gmStand(id, s)); await w.settle(); }
    const end = ids.map((id) => w.order(id)), sold = end.filter((o) => o.state === 'delivered'), off = end.filter((o) => o.state === 'refunded');
    assert.equal(sold.length + off.length, 4, end.map((o) => `${o.state}/${o.paused?.kind}`).join()); for (const o of end) assert.equal(w.items('RONIN', o.id), o.state === 'delivered' ? 1 : 0);
    assert.deepEqual([w.eb('RONIN'), w.eb('IVARS')], [5000 - 500 * sold.length, 5000]); assert.equal(hours(w), 40 - 5 * (sold.length + off.filter((o) => o.keepHours).length)); w.close();
  }
});
test('retail and a Fixer\'s own order have no Hand Off', async () => {
  const w = await setup(); await w.retail('r1'); await run(w); assert.equal(w.order('r1').state, 'delivered'); assert.ok(!acts(w, 'r1', 'gm').includes('keep')); w.close();
});
for (const step of ['time', 'wallet', 'item']) test(`the GM's browser dies after "${step}": once, and exact`, async () => {
  const w = await setup(); await w.place('o1'); w.gm.executor.testing.failAfter = step === 'time' ? 'time' : null; await run(w); const gm2 = await w.join('gm2'); await w.takeOver(gm2); await w.takeOver(gm2);
  await receive(w, 'o1'); await give(w, 'o1'); if (step !== 'time') { gm2.executor.testing.failAfter = step; await run(w, gm2); await w.takeOver(w.gm); await w.takeOver(w.gm); } else await run(w, gm2);
  assert.deepEqual(books(w, 'o1'), ['delivered', 4500, 5000, 1, 35]); w.close();
});
test('what the customer is not told: who holds what, the supplier, and that the GM is holding it back is no detail either', async () => {
  const w = await setup(); await w.place('o1'); await run(w); await w.gm.executor.gmKeep('o1', true); await w.settle();
  const seen = JSON.stringify(orders.forPlayer(w.order('o1'), 'peon')); assert.ok(!seen.includes('supplierCost')); assert.ok(!/"by":"gm"/.test(seen.replace(/"hands":\{[^}]*\}/, '')), seen); w.close();
});
