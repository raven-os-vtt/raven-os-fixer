/** Haggle and the general bonus (0.5.6): the rules, then the real executor on the simulated Foundry. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { world, MOD, RIFLE, KEVLAR } from './sim/world.mjs';
import { saleAfter, buyAfter, readAttempt, bargainer, BARGAINERS, haggleKey } from '../scripts/core/haggle.js';
import { foldOrder, npcTotal, goodsPay, forPlayer, actionsFor, bonusFor } from '../scripts/core/orders.js';

test('selling: 10% over market from Rank 1, 20% from Rank 9, and never worse than the offer', () => {
  assert.deepEqual([saleAfter(1000, 1000, 6), saleAfter(1000, 1000, 9), saleAfter(900, 1000, 6), saleAfter(1100, 1000, 6), saleAfter(1300, 1000, 6)], [1100, 1200, 1100, 1100, 1300]);
});
test('buying: 10% off, or six for the price of five from Rank 3, whichever saves more; never both', () => {
  assert.deepEqual([buyAfter(500, 2, 6), buyAfter(500, 6, 6), buyAfter(500, 6, 2), buyAfter(500, 12, 6), buyAfter(500, 6, 9), buyAfter(500, 5, 6)].map((x) => x.cost), [900, 2500, 2700, 5400, 2400, 2250]);
});
test('an attempt is read from its two totals: a tie is no deal, and a claimed win is ignored', () => {
  assert.equal(readAttempt({ side: 'buy', mine: 20, theirs: 20, rank: 6, won: true }).won, false); assert.equal(readAttempt({ side: 'buy', mine: 21, theirs: 20, rank: 6 }).won, true);
  for (const bad of [{ side: 'x', mine: 1, theirs: 0, rank: 6 }, { side: 'buy', mine: '30', theirs: 0, rank: 6 }, { side: 'buy', mine: 30, theirs: 0, rank: 0 }, { side: 'buy', mine: 30, theirs: 0, rank: 99 }]) assert.equal(readAttempt(bad), null);
  assert.deepEqual([Object.values(BARGAINERS).map((b) => b.base), bargainer('nonsense').base], [[6, 8, 10, 12, 13, 14, 16, 18], 10]);
});

const offer = (npc = {}, o = {}) => ({ type: 'npcoffer', role: 'executor', author: 'gm', orderId: 'n', time: 1, fixerActorId: 'IVARS', fixerUserId: 'steven', routeId: 'fixer:IVARS', line: { uuid: RIFLE.uuid, name: 'Assault Rifle', unitPrice: 500, qty: 2, unitSize: 1 }, total: 1000, live: true, ...o,
  npc: { name: 'Rourke', handoff: 'either', bonus: 200, condition: true, notes: 'Black tie.', opponent: { label: 'Ordinary', base: 11 }, ...npc } });
const ev = (type, time, x = {}) => ({ type, role: 'fixer', author: 'steven', orderId: 'n', time, rev: 0, ...x });
const roll = (side, time, mine, theirs, rank = 6) => ev('haggle', time, { side, mine, theirs, rank, rev: side === 'sale' ? 0 : 1 });

test('the bonus is for the condition, not the handoff: counted once, only when ticked, never touched by Haggle', () => {
  for (const h of ['collection', 'delivery']) { const o = foldOrder([offer(), roll('sale', 2, 30, 20), ev('take', 3)]); assert.deepEqual([npcTotal(o, h, false), npcTotal(o, h, true)], [1100, 1300]); }
  const end = (x) => foldOrder([offer(), ev('take', 2), ev('fulfil', 3, x)]);
  assert.equal(end({ handoff: 'collection', met: true, total: 1200 }).charge, 1200); assert.equal(end({ handoff: 'delivery', met: false, total: 1000 }).charge, 1000);
  for (const x of [{ handoff: 'delivery', total: 1200 }, { handoff: 'delivery', met: true, total: 1000 }, { handoff: 'collection', met: 'yes', total: 1200 }]) assert.equal(end(x).state, 'accepted');
  assert.deepEqual([bonusFor({ bonus: 50 }, 'delivery'), bonusFor({ bonus: 50 }, 'collection', true)], [50, 0]); // an offer written by 0.5.5 keeps its own terms
});
test('a lost Haggle leaves the original offer; there is one attempt per side and only at its moment', () => {
  const lost = foldOrder([offer(), roll('sale', 2, 15, 25), roll('sale', 3, 40, 5)]); assert.equal(goodsPay(lost), 1000); assert.equal(lost.haggle.sale.won, false); assert.equal(lost.state, 'requested');
  assert.ok(!actionsFor(lost, { userId: 'steven' }).includes('haggle-sale'));
  assert.equal(foldOrder([offer(), roll('buy', 2, 30, 5)]).haggle.buy, null); assert.equal(foldOrder([offer(), ev('take', 2), roll('sale', 3, 30, 5)]).haggle.sale, null);
  assert.equal(foldOrder([offer(), { ...roll('sale', 2, 30, 5), author: 'peon' }]).haggle.sale, null);
  assert.equal(foldOrder([offer(), ev('take', 2), ev('fulfil', 3, { handoff: 'collection', met: false, total: 1000 }), roll('buy', 4, 30, 5)]).haggle.buy, null);
});
test('the offer needs a sane number on the other side', () => { assert.equal(foldOrder([offer({ opponent: { label: 'X', base: -3 } })]).state, 'attention'); assert.equal(foldOrder([offer({ opponent: undefined })]).state, 'requested'); });

/* ---------------- on the simulated Foundry ---------------- */
const post = async (w, { total = 1000, bonus = 200, live = true, qty = 2, product = RIFLE } = {}) => { await w.gm.store.append('npcoffer', 'n', { fixerActorId: 'IVARS', fixerUserId: 'steven', routeId: 'fixer:IVARS', npc: { name: 'Rourke', handoff: 'either', bonus, condition: true, notes: 'x', opponent: { label: 'Ordinary', base: 11 } },
  line: { uuid: product.uuid, name: product.name, img: '', type: product.type, unitPrice: product.price, qty, unitSize: 1 }, total, delivery: { kind: 'npc' }, live }); await w.settle(); };
const haggle = async (w, side, mine, theirs, id = 'n') => { await w.steven.store.append('haggle', id, { side, mine, theirs, rank: 6, opponent: 'x' }, side === 'sale' ? 0 : 1); await w.settle(); };
const hand = async (w, handoff, met) => { await w.steven.store.append('fulfil', 'n', { total: npcTotal(w.order('n'), handoff, met), rev: 0, handoff, met }); await w.settle(); };
const run = async (w, c = w.gm) => { await c.executor.reconcile(); await w.settle(); };
const books = (w) => [w.eb('IVARS'), w.bank('IVARS'), w.daysOf('IVARS')];
const take = async (w) => { await w.steven.store.append('take', 'n', {}); await w.settle(); };

test('both sides won, delivered, condition met: 1,100 + 200 in, 900 out, 6 hours in all', async () => {
  const w = await world({ fixer: 2000 }); await post(w); await haggle(w, 'sale', 30, 20); await run(w); assert.deepEqual(books(w), [2000, 7.5, 0]); // the half hour at once
  await take(w); await haggle(w, 'buy', 30, 20); await hand(w, 'delivery', true); await run(w); await run(w);
  assert.equal(w.order('n').state, 'delivered'); assert.deepEqual(books(w), [2400, 2, 0]);
  assert.deepEqual(w.A('IVARS').system.wealth.transactions.map((t) => t[0].match(/by (\d+)/)[1]), ['900', '1100', '200']); w.close();
});
test('both lost: the original terms, and the hour is gone', async () => {
  const w = await world({ fixer: 2000 }); await post(w); await haggle(w, 'sale', 10, 20); await take(w); await haggle(w, 'buy', 20, 20); await hand(w, 'collection', false); await run(w); await run(w);
  assert.equal(w.order('n').state, 'delivered'); assert.deepEqual(books(w), [2000, 2.5, 0]); w.close();
});
test('haggle, lose and walk away: the half hour is still spent, once, by two GM clients', async () => {
  const w = await world({ fixer: 2000 }); const gm2 = await w.join('gm2'); await post(w); await haggle(w, 'sale', 10, 20); await w.steven.store.append('refuse', 'n', {}); await w.settle();
  await Promise.all([run(w), run(w, gm2)]); await run(w); assert.equal(w.order('n').state, 'declined'); assert.deepEqual(books(w), [2000, 7.5, 0]); w.close();
});
test('a crew order: what the Fixer saves is his, and the customer neither pays less nor hears of it', async () => {
  const w = await world({ fixer: 600 }); await w.request('o1'); await haggle(w, 'buy', 30, 10, 'o1'); await w.steven.store.append('fulfil', 'o1', { total: 500, rev: 0, hours: 5 }); await w.settle(); await run(w); await run(w);
  assert.equal(w.order('o1').state, 'delivered'); assert.deepEqual([w.eb('RONIN'), ...books(w), w.items('RONIN', 'o1')], [0, 650, 2.5, 0, 1]);
  assert.equal(w.peon.store.visibleOrders()[0].haggle.buy, null); assert.equal(w.steven.store.visibleOrders()[0].haggle.buy.won, true); w.close();
});
test('a won price also lowers the capital he needs up front', async () => {
  const w = await world({ fixer: 900 }); await post(w); await take(w); await haggle(w, 'buy', 30, 10); await hand(w, 'collection', false); await run(w); await run(w); assert.equal(w.order('n').state, 'delivered'); assert.equal(w.eb('IVARS'), 1000); w.close();
});
test('no downtime left: the Haggle is owed, the order waits, and both go on when a day comes', async () => {
  const w = await world({ fixer: 2000, days: 0 }); await post(w); await haggle(w, 'sale', 30, 10); await take(w); await hand(w, 'collection', false); await run(w);
  assert.deepEqual([w.order('n').state, w.order('n').waiting.kind], ['ready', 'downtime']); assert.match(w.order('n').waiting.private.text, /0\.5 work hours for the Haggle/);
  await w.gm.send({ op: 'crewSet', actor: 'IVARS', data: { ...w.s.world.crew.IVARS, events: [{ id: 'x', actorId: 'IVARS', kind: 'award', days: 1 }] } }); await run(w); await run(w);
  assert.equal(w.order('n').state, 'delivered'); assert.deepEqual(books(w), [2100, 3, 0]); w.close();
});
test('the GM\'s browser dies while the half hour is being charged: no second day and no second half hour', async () => {
  const w = await world({ fixer: 2000, days: 2 }); const gm2 = await w.join('gm2'); await post(w); await haggle(w, 'sale', 30, 10);
  const nap = w.gm.hold((op) => op.op === 'updateActors' && Object.keys(op.updates[0]).some((k) => k.includes('.hours.tx.'))); const going = w.gm.executor.reconcile(); await nap.arrived; w.gm.close(); nap.release(); void going;
  assert.deepEqual(books(w), [2000, 0, 1]); await w.takeOver(gm2); await run(w, gm2); assert.deepEqual(books(w), [2000, 7.5, 1]);
  assert.equal(w.A('IVARS').flags[MOD].hours.tx[haggleKey('n', 'sale')], 0.5); w.close();
});
test('refunding the order gives back the order, not the Haggle', async () => {
  const w = await world({ fixer: 2000 }); await post(w); await haggle(w, 'sale', 30, 10); await run(w); await take(w); await hand(w, 'collection', true); w.gm.executor.testing.failAfter = 'wallet'; await run(w); assert.deepEqual(books(w), [2300, 3, 0]);
  await w.gm.executor.gmReview('n'); await w.wait(80); await w.gm.executor.gmResolve('n', 'refund'); await run(w); assert.equal(w.order('n').state, 'refunded'); assert.deepEqual(books(w), [2000, 7.5, 0]); w.close();
});
test('the catalogue price changes while an offer is open: the Fixer pays and works what he was shown (Orrin, 0.5.5 review)', async () => {
  const w = await world({ fixer: 2000 }); const was = KEVLAR.price;
  try { await post(w, { product: KEVLAR, qty: 1, total: 100, bonus: 0 }); await take(w); KEVLAR.price = 500; await hand(w, 'delivery', false); await run(w); assert.equal(w.order('n').state, 'delivered'); assert.deepEqual(books(w), [2050, 6, 0]); } finally { KEVLAR.price = was; }
  w.close();
});
test('a preview never spends the half hour', async () => { const w = await world({ fixer: 2000 }); await post(w, { live: false }); await haggle(w, 'sale', 30, 10); await run(w); assert.deepEqual(books(w), [2000, 0, 1]); w.close(); });
test('the Haggle record is removed after the settlement began: the order keeps the terms it was settled on', async () => {
  const w = await world({ fixer: 2000 }); await post(w); await haggle(w, 'sale', 30, 10); await run(w); await take(w); await hand(w, 'collection', false); w.gm.executor.testing.failAfter = 'wallet'; await run(w);
  await w.steven.store.outboxOf('steven').pages.find((p) => p.flags[MOD].evt?.type === 'haggle').delete(); await w.settle(); const o = w.order('n'); assert.equal(o.haggle.sale.won, true); assert.equal(o.charge, 1100); assert.equal(w.eb('IVARS'), 2100); w.close();
});
test('random: haggles, walk-aways, two GMs and dying clients. Money and hours always add up', async () => {
  let seed = 11; const r = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; }; const ends = {};
  for (let i = 0; i < 60; i++) {
    const w = await world({ fixer: 3000, days: 2, latency: () => 1 + r(6) }), gm2 = await w.join('gm2'); let tries = 0; await post(w);
    const bg = [w.gm.executor.reconcile()]; if (r(2)) { await haggle(w, 'sale', 10 + r(20), 20); tries++; } await take(w); bg.push(gm2.executor.reconcile()); if (r(2)) { await haggle(w, 'buy', 10 + r(20), 20); tries++; }
    const met = !!r(2), kind = r(2) ? 'delivery' : 'collection'; if (r(4)) await hand(w, kind, met); else { await w.steven.store.append('refuse', 'n', {}); await w.settle(); }
    if (!r(3)) w.gm.executor.testing.failAfter = ['claim', 'time', 'wallet'][r(3)];
    bg.push(w.gm.executor.reconcile(), gm2.executor.reconcile()); await Promise.all(bg); await w.settle(); for (let k = 0; k < 4; k++) await w.takeOver(gm2);
    const o = w.order('n', gm2), s = o.haggle.sale?.won, b = o.haggle.buy?.won, spent = 16 - (w.bank('IVARS') + 8 * w.daysOf('IVARS')); ends[o.state] = (ends[o.state] ?? 0) + 1;
    const [money, hours] = o.state === 'delivered' ? [3000 + (s ? 1100 : 1000) + (met ? 200 : 0) - (b ? 900 : 1000), kind === 'delivery' ? 5 : 4.5] : [3000, 0];
    assert.deepEqual([w.eb('IVARS'), spent], [money, hours + tries * 0.5], `run ${i}: ${o.state}`); w.close();
  }
  assert.ok(ends.delivered > 20 && ends.declined > 3, JSON.stringify(ends));
});
