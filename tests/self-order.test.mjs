/** A Fixer who orders for himself pays for it (0.18.2). Until then his two wallet entries were two writes to one sheet, and the second undid the first. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { world, RIFLE, KEVLAR, MOD } from './sim/world.mjs';
import { walletsOf, fundsShort } from '../scripts/core/settlement.js';

const setup = (o = {}) => world({ buyer: 5000, fixer: 5000, days: 5, handOff: true, ...o });
const run = async (w, c = w.gm) => { await c.executor.reconcile(); await w.settle(); };
const own = async (w, id, product = RIFLE, qty = 1) => { const total = product.price * qty;
  await w.steven.store.append('request', id, { customerActorId: 'IVARS', fixerActorId: 'IVARS', fixerUserId: 'steven', routeId: 'fixer:IVARS', line: { uuid: product.uuid, name: product.name, img: '', type: product.type, unitPrice: product.price, qty, unitSize: 1 }, total, delivery: { kind: 'inventory' }, live: true }); await w.settle();
  await w.steven.store.append('fulfil', id, { total, rev: 0 }); await w.settle(); };
const ledger = (w) => w.A('IVARS').system.wealth.transactions.map(([, why]) => why);

for (const [product, qty] of [[RIFLE, 1], [KEVLAR, 1], [KEVLAR, 3]]) test(`his own order costs him the price, once: ${qty} × ${product.price}eb`, async () => {
  const w = await setup(); await own(w, 's', product, qty); await run(w); await run(w);
  assert.equal(w.order('s').state, 'delivered'); assert.equal(w.eb('IVARS'), 5000 - product.price * qty); assert.equal(w.items('IVARS', 's'), qty);
  assert.equal(ledger(w).length, 1, 'one line, not a payment to himself'); assert.equal(w.eb('RONIN'), 5000); w.close();
});
test('it needs the price and no more; without it the order waits and nothing moves', async () => {
  const poor = await setup({ fixer: 499 }); await own(poor, 's'); await run(poor); assert.deepEqual([poor.order('s').state, poor.eb('IVARS'), poor.items('IVARS', 's')], ['ready', 499, 0]); poor.close();
  const just = await setup({ fixer: 500 }); await own(just, 's'); await run(just); assert.deepEqual([just.order('s').state, just.eb('IVARS'), just.items('IVARS', 's')], ['delivered', 0, 1]); just.close();
  const me = { customerActorId: 'I', fixerActorId: 'I' }; assert.equal(fundsShort(me, { customer: 450, fixer: 450 }, { charge: 500, supplierCost: 450 }), null, 'after a won Haggle he pays the lower price');
});
for (const step of ['time', 'wallet', 'item']) test(`the GM's browser dies after "${step}": paid once`, async () => {
  const w = await setup(); await own(w, 's'); w.gm.executor.testing.failAfter = step; await run(w); const gm2 = await w.join('gm2'); await w.takeOver(gm2); await w.takeOver(gm2);
  assert.deepEqual([w.order('s').state, w.eb('IVARS'), w.items('IVARS', 's')], ['delivered', 4500, 1]); w.close();
});
test('a GM\'s refund gives back what he paid', async () => {
  const w = await setup(); await own(w, 's'); w.gm.executor.testing.failAfter = 'wallet'; await run(w); assert.equal(w.eb('IVARS'), 4500);
  await w.gm.executor.gmReview('s'); await w.wait(80); await w.settle(); await w.gm.executor.gmResolve('s', 'refund'); await run(w);
  assert.deepEqual([w.order('s').state, w.eb('IVARS')], ['refunded', 5000]); w.close();
});
test('a plan claimed by 0.18.1 or older, still on its way, is paid too', () => {
  const old = { wallets: [{ actorId: 'I', delta: -500, lines: [[-500, 'Fixer order s']] }, { actorId: 'I', delta: 50, private: true, lines: [[-450, 'Supplier'], [500, 'Customer']] }] };
  assert.deepEqual(walletsOf(old), [{ actorId: 'I', delta: -450, lines: [[-450, 'Fixer order s']] }]);
  const crew = { wallets: [{ actorId: 'R', delta: -500, lines: [] }, { actorId: 'I', delta: 50, lines: [] }] }; assert.deepEqual(walletsOf(crew), crew.wallets, 'two people stay two entries'); assert.deepEqual(walletsOf(null), []);
});
test('... all the way: claimed with two entries before the update, on its way, then it arrives', async () => {
  const w = await setup({ lead: { expensive: 24, veryExpensive: 0, luxury: 0, superLuxury: 0, contact: 0 } }); await own(w, 's'); await run(w); assert.equal(w.order('s').paused.kind, 'transit');
  let seen = 0; const walk = (x) => { if (!x || typeof x !== 'object') return; if (x.type === 'settling' && x.orderId === 's' && x.plan) { seen++; x.plan.supplierCost = 450; x.plan.wallets = [{ actorId: 'IVARS', delta: -500, lines: [[-500, 'Fixer order s']] }, { actorId: 'IVARS', delta: 50, private: true, lines: [[-450, 'Supplier'], [500, 'Customer']] }]; } for (const y of Object.values(x)) walk(y); }; walk(w.s.world);
  assert.equal(seen, 1); const gm2 = await w.join('gm2'); assert.equal(w.order('s', gm2).claim.plan.wallets.length, 2); w.gm.close(); await w.wait(90); // a GM who loads the world after the update reads the old plan
  w.s.run('gm2', { op: 'world', key: 'time', value: w.s.world.time + 25 * 3600 }); await w.settle(); await w.takeOver(gm2); await w.takeOver(gm2);
  assert.deepEqual([w.order('s', gm2).state, w.eb('IVARS'), w.items('IVARS', 's')], ['delivered', 4550, 1]); w.close();
});
test('an NPC with a sheet gets nothing on it: the goods leave the Fixer and are gone', async () => {
  const w = await setup(), before = JSON.stringify(w.A('ALEX')); // ALEX stands for the actor picked as "Who is asking"
  await w.gm.store.append('npcoffer', 'n', { fixerActorId: 'IVARS', fixerUserId: 'steven', routeId: 'fixer:IVARS', line: { uuid: RIFLE.uuid, name: RIFLE.name, img: '', type: RIFLE.type, unitPrice: 500, qty: 1, unitSize: 1 }, total: 600, live: true, npc: { name: 'Alex', handoff: 'collection', bonus: 0, notes: '' } }); await w.settle();
  await w.steven.store.append('take', 'n', {}); await w.settle(); await w.steven.store.append('fulfil', 'n', { total: 600, rev: 0, handoff: 'collection', met: false }); await w.settle(); await run(w);
  await w.steven.store.appendNext('buy', 'n', { attempt: w.order('n').attempt, total: 500, deal: 'off' }); await w.settle(); await run(w);
  const held = () => Object.values(w.s.world.actors).flatMap((a) => a.items.filter((i) => i.flags?.[MOD]?.hold === 'n').map(() => a.name)); assert.deepEqual(held(), ['Ivars']);
  await w.gm.executor.gmStand('n', 'fixer'); await w.settle(); await run(w); await w.gm.executor.gmStand('n', 'npc'); await w.settle(); await run(w);
  assert.equal(w.order('n').state, 'delivered'); assert.deepEqual(held(), []); assert.equal(w.eb('IVARS'), 5100); assert.equal(JSON.stringify(w.A('ALEX')), before); w.close();
});
