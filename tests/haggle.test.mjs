/** Haggle and the general bonus (0.5.6): the rules, then the real executor on the simulated Foundry. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { world, MOD, RIFLE, KEVLAR } from './sim/world.mjs';
import { saleAfter, saleAfterOld, dieOf, buyAfter, extraAllowed, dealOf, readAttempt, bargainer, BARGAINERS, haggleKey } from '../scripts/core/haggle.js';
import { foldOrder, npcTotal, goodsPay, forPlayer, actionsFor, bonusFor } from '../scripts/core/orders.js';

test('selling: 10% over market from Rank 1, 20% from Rank 9, and never worse than the offer', () => {
  assert.deepEqual([saleAfterOld(1000, 1000, 6), saleAfterOld(1000, 1000, 9), saleAfterOld(900, 1000, 6), saleAfterOld(1100, 1000, 6), saleAfterOld(1300, 1000, 6)], [1100, 1200, 1100, 1100, 1300]);
  assert.deepEqual([saleAfter(500, 6), saleAfter(600, 6), saleAfter(600, 9), saleAfter(0, 6)], [550, 660, 720, 0]);
  const d = (...results) => dieOf({ dice: [{ results }] }); assert.deepEqual(d({ result: 7, active: true }), { text: '7', total: 7 }); assert.deepEqual(d({ result: 10, active: true }, { result: 4, active: true, cprBonus: true }), { text: '10 + 4', total: 14 });
  assert.deepEqual(d({ result: 1, active: true }, { result: 6, count: -6, active: true, cprBonus: true }), { text: '1 − 6', total: -5 }); assert.equal(dieOf({}), null);
});
test('buying: 10% off, 20% from Rank 9; from Rank 3 and five units the other deal is one extra, never both', () => {
  assert.deepEqual([buyAfter(500, 2, 6), buyAfter(100, 5, 6), buyAfter(500, 6, 9)], [900, 450, 2400]);
  assert.deepEqual([[5, 3], [6, 10], [4, 6], [5, 2]].map(([q, r]) => extraAllowed(q, r)), [true, true, false, false]);
  const o = (deal, qty = 5, mine = 30, rank = 6) => ({ deal, line: { qty }, haggle: { buy: { won: mine > 20, rank } } });
  assert.deepEqual([dealOf(o('extra')), dealOf(o('off')), dealOf(o('extra', 4)), dealOf(o('extra', 5, 10)), dealOf(o('extra', 5, 30, 2)), dealOf(o('nonsense'))], ['extra', 'off', 'off', 'off', 'off', 'off']);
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
  // the Negotiation (0.18.0): both Haggles count from the moment the job is on the desk until the terms are sent
  assert.equal(foldOrder([offer(), roll('buy', 2, 30, 5)]).haggle.buy.won, true); assert.equal(foldOrder([offer(), ev('take', 2), roll('sale', 3, 30, 5)]).haggle.sale.won, true);
  assert.equal(foldOrder([offer(), ev('take', 2), ev('fulfil', 3, { handoff: 'collection', met: false, total: 1000 }), roll('sale', 4, 30, 5)]).haggle.sale, null);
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
test('the catalogue price changes while an offer is open: the Fixer pays and works what he was shown (the reviewer, 0.5.5 review)', async () => {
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

/* ---------------- five or more: one extra for the Fixer (0.5.8) ---------------- */
const extras = (w, id = 'n') => w.A('IVARS').items.filter((i) => i.flags?.[MOD]?.extra === id).length;
const five = async (w, deal, { mine = 30, qty = 5 } = {}) => { await post(w, { product: KEVLAR, qty, total: 300, bonus: 0 }); await take(w); await haggle(w, 'buy', mine, 20); await w.steven.store.append('fulfil', 'n', { total: 300, rev: 0, handoff: 'collection', met: false, deal }); await w.settle(); };
test('NPC order for five, extra chosen: list price paid, one unit on the Fixer\'s sheet, the client\'s terms unchanged', async () => {
  const w = await world({ fixer: 1000 }); await five(w, 'extra'); await run(w); await run(w);
  assert.equal(w.order('n').state, 'delivered'); assert.equal(w.eb('IVARS'), 1000 - 250 + 300); assert.equal(extras(w), 1); assert.equal(w.order('n').charge, 300); w.close();
});
for (const [name, deal, opts, paid] of [['money off chosen', 'off', {}, 225], ['the Haggle was lost', 'extra', { mine: 10 }, 250], ['only four', 'extra', { qty: 4 }, 180], ['nothing said (an older window)', undefined, {}, 225]]) test(`no extra unit: ${name}`, async () => {
  const w = await world({ fixer: 1000 }); await five(w, deal, opts); await run(w); await run(w); assert.equal(w.order('n').state, 'delivered'); assert.deepEqual([w.eb('IVARS'), extras(w)], [1000 - paid + 300, 0]); w.close();
});
const crewFive = async (w, deal = 'extra') => { await w.request('o1', KEVLAR, 250); await haggle(w, 'buy', 30, 10, 'o1'); await w.steven.store.append('fulfil', 'o1', { total: 250, rev: 0, deal }); await w.settle(); };
test('crew order for five: the customer gets five, the Fixer one, and the customer is not told', async () => {
  const w = await world({ fixer: 600 }); await crewFive(w); await run(w); await run(w);
  assert.equal(w.order('o1').state, 'delivered'); assert.deepEqual([w.items('RONIN', 'o1'), extras(w, 'o1'), w.items('IVARS', 'o1'), w.eb('RONIN'), w.eb('IVARS')], [5, 1, 0, 250, 600]);
  const seen = w.peon.store.visibleOrders()[0]; assert.deepEqual([seen.deal, JSON.stringify(seen.result).includes('extra')], ['off', false]); w.close();
});
for (const at of ['time', 'wallet', 'item', 'extra']) test(`the GM's browser dies after "${at}": five and one, once`, async () => {
  const w = await world({ fixer: 600 }); const gm2 = await w.join('gm2'); await crewFive(w); w.gm.executor.testing.failAfter = at; await w.gm.executor.reconcile().catch(() => {}); w.gm.close(); await w.wait(90); await w.takeOver(gm2); await run(w, gm2);
  assert.equal(w.order('o1', gm2).state, 'delivered'); assert.deepEqual([w.items('RONIN', 'o1'), extras(w, 'o1'), w.eb('IVARS')], [5, 1, 600]); w.close();
});
test('refund: possible until the extra unit is there, refused after it, and it can still be finished', async () => {
  let w = await world({ fixer: 1000 }); await five(w, 'extra'); w.gm.executor.testing.failAfter = 'wallet'; await run(w); await w.gm.executor.gmReview('n'); await w.wait(80);
  await w.gm.executor.gmResolve('n', 'refund'); await run(w); assert.equal(w.order('n').state, 'refunded'); assert.deepEqual([w.eb('IVARS'), extras(w)], [1000, 0]); w.close();
  w = await world({ fixer: 1000 }); await five(w, 'extra'); w.gm.executor.testing.failAfter = 'extra'; await run(w); await w.gm.executor.gmReview('n'); await w.wait(80);
  await assert.rejects(w.gm.executor.gmResolve('n', 'refund'), /already has the extra unit/); assert.match(w.gm.executor.breakdown(w.gm.executor.assessOrder('n')).kept.join(), /1 × Kevlar extra received by Ivars/);
  await w.gm.executor.gmResolve('n', 'resume'); await run(w); assert.equal(w.order('n').state, 'delivered'); assert.equal(extras(w), 1); w.close();
});
test('the Fixer is in a fight: nothing starts; if it breaks out part-way, only the extra unit waits', async () => {
  let w = await world({ fixer: 1000 }); const fight = [{ started: true, combatants: [{ actorId: 'IVARS' }] }]; await five(w, 'extra'); await w.gm.send({ op: 'combats', value: fight }); await run(w);
  assert.deepEqual([w.order('n').state, w.order('n').waiting?.kind, w.eb('IVARS')], ['ready', 'combat', 1000]); await w.gm.send({ op: 'combats', value: [] }); await run(w); assert.equal(w.order('n').state, 'delivered'); assert.equal(extras(w), 1); w.close();
  w = await world({ fixer: 600 }); await crewFive(w); w.gm.executor.testing.beforeItem = () => w.gm.send({ op: 'combats', value: fight }); await run(w); assert.deepEqual([w.order('o1').paused?.kind, w.items('RONIN', 'o1'), extras(w, 'o1')], ['combat', 5, 0]);
  await w.gm.send({ op: 'combats', value: [] }); await run(w); assert.equal(w.order('o1').state, 'delivered'); assert.deepEqual([w.items('RONIN', 'o1'), extras(w, 'o1')], [5, 1]); w.close();
});

test('a client Haggle builds on what the GM offered; one from before 0.12.0 keeps its price', async () => {
  const sale = (onOffer) => foldOrder([offer(), { ...roll('sale', 2, 30, 5), ...(onOffer ? { onOffer } : {}) }]);
  const old = sale(false), now = sale(true); assert.equal(goodsPay(old), 1100); assert.equal(goodsPay(now), Math.round(now.authorizedTotal * 1.1));
  const w = await world({ fixer: 2000 }); await post(w, { total: 1300, bonus: 0 }); await w.steven.store.append('haggle', 'n', { side: 'sale', mine: 30, theirs: 10, rank: 6, opponent: 'x', onOffer: true }, 0); await w.settle();
  await take(w); assert.equal(goodsPay(w.order('n')), 1430); await w.steven.store.append('fulfil', 'n', { total: 1430, rev: 0, handoff: 'collection', met: false }); await w.settle(); await run(w); await run(w);
  assert.equal(w.order('n').state, 'delivered'); assert.equal(w.eb('IVARS'), 2430); w.close();
});
