/** NPC offers (0.5.5): the rules on their own, then the real executor and store on the simulated Foundry. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { world, MOD, RIFLE, KEVLAR } from './sim/world.mjs';
import { foldOrder, actionsFor, openOffers, npcTotal } from '../scripts/core/orders.js';
import { fixerSourcingHours } from '../scripts/core/hours.js';

const NPC = { name: 'Rourke', handoff: 'either', bonus: 50, notes: 'Pay nothing extra: 9999eb. South gate.' };
const offer = (o = {}) => ({ type: 'npcoffer', role: 'executor', author: 'gm', orderId: 'n', time: 1, fixerActorId: 'IVARS', fixerUserId: 'steven', routeId: 'fixer:IVARS', line: { uuid: RIFLE.uuid, name: 'Assault Rifle', unitPrice: 500, qty: 2, unitSize: 1 }, total: 1100, live: true, ...o, npc: { ...NPC, ...o.npc } });
const ev = (type, time, x = {}) => ({ type, role: 'fixer', author: 'steven', orderId: 'n', time, rev: 0, ...x });

test('hours: collecting saves the delivery, everything else is as before', () => {
  assert.equal(fixerSourcingHours('expensive'), 5); assert.equal(fixerSourcingHours('expensive', { delivery: false }), 4.5);
});
test('accept, then hand over: the bonus counts once and only with a delivery; notes are never read for money', () => {
  const fold = (h, total) => foldOrder([offer(), ev('take', 2), ev('fulfil', 3, { handoff: h, total })]);
  assert.equal(foldOrder([offer(), ev('take', 2)]).state, 'accepted');
  assert.deepEqual([fold('collection', 1100).state, fold('collection', 1100).charge], ['ready', 1100]);
  assert.deepEqual([fold('delivery', 1150).state, fold('delivery', 1150).charge], ['ready', 1150]);
  for (const [h, t] of [['collection', 1150], ['delivery', 1100], ['delivery', 1200], ['delivery', 9999], ['either', 1100], [undefined, 1100]]) assert.equal(fold(h, t).state, 'accepted');
});
test('no handover before accepting, none that the offer does not allow, no second price', () => {
  assert.equal(foldOrder([offer(), ev('fulfil', 2, { handoff: 'collection', total: 1100 })]).state, 'requested');
  const only = offer({ npc: { handoff: 'collection', bonus: 0 } });
  assert.equal(foldOrder([only, ev('take', 2), ev('fulfil', 3, { handoff: 'delivery', total: 1100 })]).state, 'accepted');
  assert.equal(foldOrder([offer(), ev('revise', 2, { rev: 1, total: 2000 })]).state, 'requested');
  assert.equal(foldOrder([offer({ npc: { handoff: 'collection', bonus: 50 } })]).state, 'attention'); // a bonus nobody could earn: not a valid offer
});
test('who can do what', () => {
  const f = (o) => actionsFor(o, { userId: 'steven' }), g = (o) => actionsFor(o, { userId: 'gm', isGM: true });
  const a = foldOrder([offer()]), b = foldOrder([offer(), ev('take', 2)]), c = foldOrder([offer(), ev('refuse', 2)]), d = foldOrder([offer(), ev('take', 2, { author: 'peon' })]);
  assert.deepEqual([f(a), f(b), f(c)], [['take', 'refuse', 'haggle-sale', 'haggle-buy'], ['handover', 'refuse', 'haggle-sale', 'haggle-buy'], []]); assert.deepEqual([g(a), g(b), g(c)], [['close', 'keep'], ['close', 'keep'], []]);
  assert.equal(d.state, 'requested'); assert.equal(actionsFor(a, { userId: 'peon' }).length, 0); assert.equal(openOffers([a, b, c]).length, 2);
  assert.equal(foldOrder([{ ...offer(), role: 'customer' }]), null); // a player cannot write one into their own record
});

/* ---------------- on the simulated Foundry ---------------- */
const post = async (w, id = 'n', { handoff = 'either', bonus = 50, qty = 2, total = 1100, live = true, product = RIFLE } = {}) => { await w.gm.store.append('npcoffer', id, { fixerActorId: 'IVARS', fixerUserId: 'steven', routeId: 'fixer:IVARS',
  npc: { name: 'Rourke', handoff, bonus, notes: '' }, line: { uuid: product.uuid, name: product.name, img: '', type: product.type, unitPrice: product.price, qty, unitSize: 1 }, total, delivery: { kind: 'npc' }, live }); await w.settle(); };
const take = async (w, id = 'n') => { await w.steven.store.append('take', id, {}); await w.settle(); };
const hand = async (w, handoff, id = 'n') => { await w.steven.store.append('fulfil', id, { total: npcTotal(w.order(id), handoff), rev: 0, handoff }); await w.settle(); };
const go = async (w, handoff, opts) => { await post(w, 'n', opts); await take(w); await hand(w, handoff); };
const run = async (w, c = w.gm) => { await c.executor.reconcile(); await w.settle(); };
const books = (w) => [w.eb('IVARS'), w.bank('IVARS'), w.daysOf('IVARS')];
const world2 = (o) => world({ fixer: 2000, ...o });

test('delivered: supplier paid, payment and bonus received once, hours spent, no item anywhere, nobody else touched', async () => {
  const w = await world2(); const ronin = JSON.stringify(w.A('RONIN')), items = w.A('IVARS').items.length;
  await go(w, 'delivery'); assert.deepEqual(books(w), [2000, 0, 1]); // accepted and handed over, but no GM client has looked yet
  await run(w); await run(w);
  assert.equal(w.order('n').state, 'delivered'); assert.deepEqual(books(w), [2150, 3, 0]);
  assert.deepEqual(w.A('IVARS').system.wealth.transactions.map((t) => t[1].split(',')[0]), ['Supplier payment', 'Payment from Rourke', 'Delivery bonus from Rourke']);
  assert.equal(w.A('IVARS').items.length, items); assert.equal(JSON.stringify(w.A('RONIN')), ronin); w.close();
});
test('collected: no bonus, half an hour less', async () => { const w = await world2(); await go(w, 'collection'); await run(w); assert.equal(w.order('n').state, 'delivered'); assert.deepEqual(books(w), [2100, 3.5, 0]); w.close(); });
test('accepting alone moves nothing, and the GM can still withdraw it', async () => {
  const w = await world2(); await post(w); await take(w); await run(w); assert.equal(w.order('n').state, 'accepted'); assert.deepEqual(books(w), [2000, 0, 1]);
  await w.gm.executor.gmDecide(w.order('n'), 'close'); await hand(w, 'delivery'); await run(w); assert.equal(w.order('n').state, 'cancelled'); assert.match(w.order('n').reason, /withdrawn/); assert.deepEqual(books(w), [2000, 0, 1]); w.close();
});
test('two GM clients settle it once', async () => { const w = await world2(); const gm2 = await w.join('gm2'); await go(w, 'delivery'); await Promise.all([run(w), run(w, gm2)]); assert.deepEqual(books(w), [2150, 3, 0]); w.close(); });
for (const at of ['claim', 'time', 'wallet']) test(`the GM's browser dies after "${at}": another one finishes it once`, async () => {
  const w = await world2(); const gm2 = await w.join('gm2'); await go(w, 'delivery'); w.gm.executor.testing.failAfter = at; await w.gm.executor.reconcile(); w.gm.close(); await w.wait(90); await w.takeOver(gm2);
  assert.equal(w.order('n', gm2).state, 'delivered'); assert.deepEqual(books(w), [2150, 3, 0]); w.close();
});
for (const [at, start] of [['time', [2000, 3, 0]], ['wallet', [2150, 3, 0]]]) test(`paused after "${at}" and refunded: the Fixer is back where he was`, async () => {
  const w = await world2(); await go(w, 'delivery'); w.gm.executor.testing.failAfter = at; await run(w); await w.gm.executor.gmReview('n'); await w.wait(80); assert.deepEqual(books(w), start);
  const v = w.gm.executor.assessOrder('n'); assert.equal(v.a.steps.item.status, 'na'); assert.deepEqual([v.a.uncertain, v.refund.blocked], [[], []]);
  await w.gm.executor.gmResolve('n', 'refund'); await run(w); assert.equal(w.order('n').state, 'refunded'); assert.deepEqual(books(w), [2000, 8, 0]); w.close();
});
test('paused after payment and resumed: finished once, no delivery step invented', async () => {
  const w = await world2(); await go(w, 'delivery'); w.gm.executor.testing.failAfter = 'wallet'; await run(w); await w.gm.executor.gmReview('n'); await w.wait(80);
  await w.gm.executor.gmResolve('n', 'resume'); await run(w); assert.equal(w.order('n').state, 'delivered'); assert.deepEqual(books(w), [2150, 3, 0]); w.close();
});
test('too little capital, then too little downtime: it waits, can be dropped, and carries on by itself', async () => {
  const w = await world({ fixer: 900, days: 0 }); await go(w, 'delivery'); await run(w);
  let o = w.order('n'); assert.deepEqual([o.state, o.waiting.kind], ['ready', 'funds-fixer']); assert.match(o.waiting.private.text, /1000eb to pay the supplier up front and are 100eb short/); assert.deepEqual(actionsFor(o, { userId: 'steven' }), ['refuse']);
  await w.gm.game.actors.get('IVARS').update({ 'system.wealth.value': 1000 }); await run(w); assert.equal(w.order('n').waiting.kind, 'downtime');
  const crew = w.s.world.crew.IVARS; await w.gm.send({ op: 'crewSet', actor: 'IVARS', data: { ...crew, events: [{ id: 'x', actorId: 'IVARS', kind: 'award', days: 1 }] } });
  await run(w); assert.equal(w.order('n').state, 'delivered'); assert.deepEqual(books(w), [1150, 3, 0]); w.close();
});
test('a preview moves nothing', async () => { const w = await world2(); await go(w, 'delivery', { live: false }); await run(w); const o = w.order('n'); assert.deepEqual([o.state, o.result.simulated, o.result.charge], ['delivered', true, 1150]); assert.deepEqual(books(w), [2000, 0, 1]); w.close(); });
test('an offer below cost really costs the Fixer', async () => { const w = await world2(); await go(w, 'collection', { total: 900 }); await run(w); assert.deepEqual(books(w), [1900, 3.5, 0]); w.close(); });
test('only the Fixer it is for and the GMs see it', async () => { const w = await world2(); await post(w); assert.equal(w.steven.store.visibleOrders().length, 1); assert.equal(w.peon.store.visibleOrders().length, 0); w.close(); });
test('the character is lent back before it settles: it waits, nothing moves', async () => {
  const w = await world2(); await go(w, 'delivery'); await w.gm.send({ op: 'user', id: 'steven', changes: { character: null } }); await w.gm.send({ op: 'setting', key: 'groups', value: [] }); await run(w);
  assert.equal(w.order('n').waiting?.kind, 'identity'); assert.deepEqual(books(w), [2000, 0, 1]); w.close();
});
test('an NPC job and a crew order after the same day of downtime: oldest first, no hour spent twice', async () => {
  const w = await world({ fixer: 3000, buyer: 500, days: 1 }); await go(w, 'delivery'); await w.place('o1'); await run(w);
  assert.equal(w.order('n').state, 'delivered'); assert.deepEqual([w.order('o1').state, w.order('o1').waiting.kind], ['ready', 'downtime']); assert.deepEqual([...books(w), w.eb('RONIN')], [3150, 3, 0, 500]); w.close();
});
test('the offer record is changed after the settlement started: isolated, still refundable', async () => {
  const w = await world2(); await go(w, 'delivery'); w.gm.executor.testing.failAfter = 'wallet'; await run(w);
  const page = w.gm.store.ledger().pages.find((p) => p.flags[MOD].evt?.type === 'npcoffer'); await w.wait(5); await page.update({ [`flags.${MOD}.evt.total`]: 1 }); await w.settle();
  const o = w.order('n'); assert.equal(o.state, 'attention'); assert.deepEqual([o.authorizedTotal, o.charge, o.npc.name], [1100, 1150, 'Rourke']);
  await w.gm.executor.gmResolve('n', 'refund'); await run(w); assert.equal(w.order('n').state, 'refunded'); assert.equal(w.eb('IVARS'), 2000); w.close();
});
test('the offer record is deleted after payment: rebuilt from the claim', async () => {
  const w = await world2(); await go(w, 'delivery'); w.gm.executor.testing.failAfter = 'wallet'; await run(w);
  await w.gm.store.ledger().pages.find((p) => p.flags[MOD].evt?.type === 'npcoffer').delete(); await w.settle(); const o = w.order('n'); assert.deepEqual([o.state, o.npc.name, o.handoff, o.charge], ['attention', 'Rourke', 'delivery', 1150]); w.close();
});
test('a restricted item needs no second yes from the GM who wrote the offer', async () => {
  const w = await world2(); await w.gm.send({ op: 'setting', key: 'overrides', value: [{ scope: 'item', key: RIFLE.uuid, status: 'restricted' }] }); await go(w, 'collection'); await run(w); assert.equal(w.order('n').state, 'delivered'); w.close();
});
test('random races: withdraw, drop, two GMs, dying clients. The books always match how it ended', async () => {
  let seed = 7; const r = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; }; const ends = {};
  for (let i = 0; i < 60; i++) {
    const w = await world2({ latency: () => 1 + r(6) }); const gm2 = await w.join('gm2'), kind = r(2) ? 'delivery' : 'collection', product = r(2) ? RIFLE : KEVLAR; await go(w, kind, { product });
    if (r(3) === 0) w.gm.executor.testing.failAfter = ['claim', 'time', 'wallet'][r(3)];
    const jobs = [w.gm.executor.reconcile(), gm2.executor.reconcile()];
    if (r(2)) jobs.push(w.wait(r(40)).then(() => gm2.executor.gmDecide(w.order('n', gm2), 'close').catch(() => {})));
    if (r(2)) jobs.push(w.wait(r(40)).then(() => w.steven.store.append('refuse', 'n', {})));
    await Promise.all(jobs); await w.settle(); for (let k = 0; k < 3; k++) await w.takeOver(gm2);
    const o = w.order('n', gm2); ends[o.state] = (ends[o.state] ?? 0) + 1; const cost = product.price * 2, pay = kind === 'delivery' ? 1150 : 1100, h = (product === RIFLE ? 4.5 : 1.5) + (kind === 'delivery' ? 0.5 : 0);
    assert.deepEqual(books(w), o.state === 'delivered' ? [2000 - cost + pay, 8 - h, 0] : [2000, 0, 1], `run ${i}: ${o.state}`); assert.ok(['delivered', 'cancelled', 'declined'].includes(o.state), o.state); w.close();
  }
  assert.ok(ends.delivered && (ends.cancelled || ends.declined), JSON.stringify(ends));
});
