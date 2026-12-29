/** 0.24.0 (step C1): what an order is made of, what a won Haggle covers, and what hangs together when a deal is taken back. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { world, MOD, RIFLE } from './sim/world.mjs';
import { jobFor, jobOf, keysOf, partsOf, supplierOf, purchaseId, handoverId, hoursKey, dealerKey, clientKey, receiptOf } from '../scripts/core/requisition.js';
import { coversOf, readCovers, coveredQty, dealHolds, dealOf, extraOpen, wonPrice, haggleKey } from '../scripts/core/haggle.js';
import { foldOrder, forPlayer, npcTotal, feeFor, fulfilRev, actionsFor } from '../scripts/core/orders.js';
import { supplierPays } from '../scripts/core/settlement.js';
import { dealerPrice } from '../scripts/core/deal.js';
import { STARTERS } from '../scripts/core/merchants.js';

/* ---------------- the record ---------------- */
test('one order is one part, one purchase and one handover, under the ids and marks it always had', () => {
  const o = { id: 'abc', line: { uuid: 'u', name: 'Rifle', qty: 5, unitPrice: 500, unitSize: 1 }, source: { kind: 'shelf', merchantId: 'tacks', week: 3 } }, j = jobFor(o, { hours: { purchase: 1, handover: 0.5 }, fee: 60, bonus: 20 });
  assert.deepEqual(j, { v: 1, id: 'abc', parts: [{ id: 'abc', uuid: 'u', name: 'Rifle', qty: 5, size: 1, price: 500 }], purchases: [{ id: 'abc', supplier: 'tacks', units: [{ part: 'abc', qty: 5 }], hours: 1 }], handovers: [{ id: 'abc', units: [{ part: 'abc', qty: 5, from: 'abc' }], hours: 0.5, fee: 60, bonus: 20 }] });
  assert.deepEqual(keysOf(o), { hours: 'abc', dealer: 'abc-buy', client: 'abc' }); assert.deepEqual([supplierOf(null), supplierOf({ kind: 'open' }), supplierOf({ kind: 'ask', merchantId: 'm' }), supplierOf({ kind: 'own' })], ['open', 'open', 'm', 'own']);
  const all = [1, 2, 3].flatMap((n) => { const p = { id: purchaseId('abc', n) }, h = { id: handoverId('abc', n) }; return n === 1 ? [p.id, dealerKey(p)] : [hoursKey(p), dealerKey(p), clientKey(h)]; }).concat(haggleKey('abc', 'buy'), haggleKey('abc', 'sale'), partsOf(o)[0].id === 'abc' ? [] : ['x']); assert.equal(new Set(all).size, all.length, 'a second one could never share a mark with the first');
});
test('what was claimed is read from the claim, not worked out again; a claim from before has the same ids', () => {
  const o = { id: 'abc', line: { uuid: 'u', name: 'Rifle', qty: 5, unitPrice: 500 }, source: null }, j = jobFor(o, { hours: { purchase: 4.5, handover: 0 } }); o.line = { ...o.line, qty: 9 };
  assert.equal(jobOf({ ...o, claim: { plan: { job: j } } }).parts[0].qty, 5); assert.deepEqual(keysOf({ ...o, claim: { plan: {} } }), keysOf({ ...o, claim: { plan: { job: j } } })); assert.deepEqual(keysOf({ ...o, claim: { plan: { job: { v: 7 } } } }), keysOf(o));
  assert.deepEqual(receiptOf(j, { agreed: 1300, paid: 1200, fee: 100, bonus: 50 }), { handover: 'abc', units: j.handovers[0].units, agreed: 1300, paid: 1200, waived: 100, goods: 1050, fee: 100, bonus: 50 });
});

/* ---------------- what a won Haggle covers ---------------- */
const L = (qty, uuid = 'u') => ({ uuid, name: uuid, img: '', type: 'weapon', unitPrice: 500, qty, unitSize: 1 });
const ev = (type, time, x = {}) => ({ type, role: ['request', 'accept'].includes(type) ? 'customer' : 'fixer', author: ['request', 'accept'].includes(type) ? 'peon' : 'steven', orderId: 'o', time, rev: 0, ...x });
const asked = (qty) => ev('request', 1, { customerActorId: 'RONIN', fixerActorId: 'IVARS', fixerUserId: 'steven', routeId: 'fixer:IVARS', line: L(qty), total: 500 * qty, live: true });
const won = (qty, x = {}) => ev('haggle', 2, { rev: 1, side: 'buy', mine: 30, theirs: 10, rank: 6, merchantId: null, ...coversOf({ id: 'o', line: L(qty) }), ...x });
const changed = (line, t = 3) => [ev('revise', t, { rev: t, total: 500 * line.qty, line }), ev('accept', t + 0.5, { rev: t })];
const terms = (o, deal = 'extra') => { const p = { ...o, deal, source: { kind: 'open', merchantId: null } }; return [coveredQty(p), extraOpen(p), dealOf(p), supplierPays({ ...p, deal: 'off' }, 500)]; };
test('added after the roll: the list price for those, and they never make up a free one (Orrin: two and three)', () => {
  assert.deepEqual(terms(foldOrder([asked(2), won(2), ...changed(L(5))])), [2, false, 'off', 2500 - 100]); assert.deepEqual(terms(foldOrder([asked(5), won(5)])), [5, true, 'extra', 2250]); assert.deepEqual(terms(foldOrder([asked(5), won(5), ...changed(L(9))])), [5, true, 'extra', 4500 - 250], 'five of the nine');
});
test('taken away: what is left is cheaper, the free one is gone; put back, it is no more than it was', () => {
  assert.deepEqual(terms(foldOrder([asked(5), won(5), ...changed(L(3))])), [3, false, 'off', 1350]); assert.deepEqual(terms(foldOrder([asked(5), won(5), ...changed(L(3)), ...changed(L(7), 5)])), [5, true, 'extra', 3500 - 250]);
});
test('something else instead: the deal is about what he haggled for; that asked for again, it counts again', () => {
  const o = foldOrder([asked(5), won(5), ...changed(L(5, 'other'))]); assert.deepEqual(terms(o), [0, false, 'off', 2500]); assert.equal(dealHolds({ ...o, source: null }), false); assert.equal(terms(foldOrder([asked(5), won(5), ...changed(L(5, 'other')), ...changed(L(5), 5)]))[3], 2250);
});
test('a record cannot claim more than was on the list, or another purchase', () => {
  assert.equal(foldOrder([asked(2), won(9)]).haggle.buy.covers[0].qty, 2); for (const covers of [[], [{ part: 'x', uuid: 'u', qty: 2 }], [{ part: 'o', uuid: 'u', qty: 1.5 }], [null]]) assert.deepEqual(terms(foldOrder([asked(2), won(2, { covers })])).slice(0, 2), [0, false]);
  assert.deepEqual(terms(foldOrder([asked(5), won(5, { purchase: 'o-p2' })])), [0, false, 'off', 2500], 'won in another purchase: it stays there');  assert.deepEqual(readCovers({ side: 'sale', covers: [] }, { id: 'o', line: L(2) }), {}); const half = { ...foldOrder([asked(3), won(3), ...changed(L(7))]), source: null }; assert.equal(wonPrice(half, 1000), 1000 - 43, 'whole eurobucks: a tenth of 429');
});
test('a Haggle from before 0.24.0: the replay knows what was on the list; a deal the old version has claimed keeps its terms, and what was paid on them stays paid', () => {
  const old = won(2); delete old.covers; delete old.purchase; const list = [asked(2), old, ...changed(L(5))], gm = (type, time, x) => ({ ...ev(type, time, x), role: 'executor', author: 'gm' }), send = ev('fulfil', 5, { rev: 3, total: 2500, deal: 'extra', source: { kind: 'open' } });
  assert.deepEqual(terms(foldOrder(list)), [2, false, 'off', 2400]); const plan = { track: true, dealer: true, list: 2500, handoff: ['fixer', 'customer'] }, go = (p) => [...list, send, gm('settling', 6, { live: true, plan: p }), gm('step', 7, { step: 'time', attempt: 0 }), gm('pause', 8, { attempt: 0, kind: 'found' })];
  const was = foldOrder([...go(plan), ev('buy', 9, { attempt: 0, total: 2500, deal: 'extra' })]); assert.deepEqual([was.haggle.buy.covers, was.buy?.total, was.deal], [undefined, 2500, 'extra'], 'claimed on the old terms'); assert.equal(dealerPrice(foldOrder(go(plan)), 'off'), 2250);
  const now = foldOrder([...go({ ...plan, job: jobFor({ id: 'o', line: L(5), source: null }) }), ev('buy', 9, { attempt: 0, total: 2500, deal: 'extra' })]); assert.deepEqual([now.haggle.buy.covers[0].qty, now.buy, dealerPrice(now, 'off')], [2, null, 2400]);
});
test('one attempt with a supplier on a job, whatever comes after it', () => {
  const again = won(5, { time: 4, mine: 40 }), lost = foldOrder([asked(5), won(5, { mine: 5 }), again]); assert.equal(lost.haggle.buy.won, false); assert.ok(!actionsFor(lost, { userId: 'steven' }).includes('haggle-buy'));
  const back = [asked(5), won(5, { mine: 5, merchantId: 'm' }), ev('fulfil', 5, { total: 2500, source: { kind: 'shelf', merchantId: 'm', week: 1 } }), { ...ev('returned', 6, { reason: 'gone' }), role: 'executor', author: 'gm' }], o = foldOrder([...back, won(5, { time: 7, merchantId: 'm' })]); assert.deepEqual([o.state, o.returns, o.haggle.buy.won], ['requested', 1, false]);
});

/* ---------------- on the simulated Foundry ---------------- */
const run = async (w, c = w.gm) => { for (let i = 0; i < 2; i++) { await c.executor.reconcile(); await w.settle(); } };
const setup = (o = {}) => world({ buyer: 20000, fixer: 20000, days: 5, handOff: true, ...o }), hours = (w) => 40 - w.bank('IVARS') - 8 * w.daysOf('IVARS');
const say = async (w, who, type, id, x = {}) => { await w[who].store.appendNext(type, id, { attempt: w.order(id).attempt, ...x }); await w.settle(); await run(w); };
const order = async (w, id, qty = 5, p = RIFLE) => { await w.request(id, p, p.price * qty); };
const haggle = async (w, id, { mine = 30, merchantId = null, who = w.steven } = {}) => { const ok = await who.store.append('haggle', id, { side: 'buy', mine, theirs: 10, rank: 6, opponent: 'x', merchantId, ...coversOf(w.order(id)) }, 1); await w.settle(); await run(w); return ok; };
const lock = async (w, id, x = {}) => { const o = w.order(id); await w.steven.store.append('fulfil', id, { total: o.authorizedTotal, rev: fulfilRev(o), hours: 5, ...x }, fulfilRev(o)); await w.settle(); await run(w); };
const buy = (w, id, deal = 'off') => say(w, 'steven', 'buy', id, { total: dealerPrice(w.order(id), deal), deal });
const finish = async (w, id) => { await say(w, 'steven', 'give', id); await say(w, 'peon', 'receive', id, { total: w.order(id).charge, where: w.peon.goods.whereIs(w.order(id)).at }); };
const bag = (w, a) => w.A(a).items.filter((i) => i.type !== 'role');
const revise = async (w, id, qty) => { const o = w.order(id), rev = o.lastRev + 1; await w.steven.store.append('revise', id, { rev, total: 500 * qty, line: { ...o.line, qty } }, rev); await w.settle(); await w.peon.store.append('accept', id, { rev, total: 500 * qty }, rev); await w.settle(); };

test('five haggled for, three more asked for before he locks it in: he pays the dealer for eight, less a tenth of five, and once', async () => {
  const w = await setup(); await order(w, 'o1', 5); await haggle(w, 'o1'); await revise(w, 'o1', 8); await lock(w, 'o1'); await say(w, 'steven', 'buy', 'o1', { total: 3600, deal: 'off' }); assert.equal(w.order('o1').buy, null, 'a tenth of all eight is not the price');
  await buy(w, 'o1'); assert.equal(w.eb('IVARS'), 20000 - 4000 + 250); await finish(w, 'o1'); assert.deepEqual([w.order('o1').state, w.eb('IVARS'), w.eb('RONIN'), bag(w, 'RONIN').length], ['delivered', 20250, 16000, 8]); w.close();
});
test('five haggled for and two taken off: the free one can no longer be bought, the money off can', async () => {
  const w = await setup(); await order(w, 'o1', 5); await haggle(w, 'o1'); await revise(w, 'o1', 3); await lock(w, 'o1', { deal: 'extra' }); assert.equal(w.order('o1').deal, 'off'); await say(w, 'steven', 'buy', 'o1', { total: 1500, deal: 'extra' }); assert.deepEqual([w.order('o1').buy, w.eb('IVARS')], [null, 20000]);
  await buy(w, 'o1'); await finish(w, 'o1'); assert.deepEqual([w.order('o1').state, w.eb('IVARS'), bag(w, 'IVARS').length], ['delivered', 20000 - 1350 + 1500, 0]); w.close();
});
test('two windows of the same Fixer roll at the same moment: one attempt, half an hour once', async () => {
  const w = await setup(), tab = await w.join('steven'); await order(w, 'o1'); const c = coversOf(w.order('o1')), roll = (who, mine) => who.store.append('haggle', 'o1', { side: 'buy', mine, theirs: 10, rank: 6, opponent: 'x', merchantId: null, ...c }, 1);
  const got = await Promise.all([roll(w.steven, 5), roll(tab, 30)]); await w.settle(); await run(w); await run(w); assert.deepEqual([got.filter(Boolean).length, w.order('o1').haggle.buy.won, hours(w)], [1, false, 0.5]); w.close();
});
const TACKS = STARTERS.find((m) => m.id === 'rfxBrassTacks');
test('won, and then the lock-in fails because the shelf is empty: nothing more is spent, the win stands for the same goods, no second roll', async () => {
  const GUN = { uuid: 'Compendium.sim.gear.Item.gun', name: 'Heavy Pistol', type: 'weapon', price: 100 }, w = await setup({ products: [GUN] }), m = w.gm.merchants, from = { kind: 'shelf', merchantId: TACKS.id, week: m.campaignWeek() }; await m.grantContact('IVARS', TACKS.id); await m.setStock(TACKS.id, GUN.uuid, 5); await w.settle();
  await order(w, 'o1', 5, GUN); await haggle(w, 'o1', { merchantId: TACKS.id }); await order(w, 'o2', 1, GUN); await lock(w, 'o2', { source: from }); assert.equal(w.order('o2').state, 'settling'); const was = [w.eb('IVARS'), hours(w)];
  await lock(w, 'o1', { source: from, deal: 'extra' }); let o = w.order('o1'); assert.deepEqual([o.state, o.returns, o.claim, w.eb('IVARS'), hours(w)], ['requested', 1, null, ...was]); assert.match(o.returned.reason, /only 4 left/);
  assert.equal(await haggle(w, 'o1', { merchantId: TACKS.id, mine: 40 }), false); assert.equal(hours(w), was[1], 'the half hour is not charged again'); assert.deepEqual([o.haggle.buy.won, o.haggle.buy.covers[0].qty], [true, 5]);
  await m.setStock(TACKS.id, GUN.uuid, 7); await w.settle(); await lock(w, 'o1', { source: from, deal: 'extra' }); o = w.order('o1'); assert.deepEqual([o.state, w.eb('IVARS'), o.steps.extra], ['settling', was[0] - 500, true]); await finish(w, 'o1'); assert.deepEqual([w.order('o1').state, bag(w, 'IVARS').filter((i) => i.flags[MOD]?.extra === 'o1').length], ['delivered', 1]); w.close();
});

const job = async (w, id, { qty = 5, total = 3000, npc = {} } = {}) => { await w.gm.store.append('npcoffer', id, { fixerActorId: 'IVARS', fixerUserId: 'steven', routeId: 'fixer:IVARS', line: { ...L(qty, RIFLE.uuid), name: RIFLE.name }, total, live: true, npc: { name: 'Rourke', handoff: 'either', bonus: 100, condition: true, notes: 'x', opponent: { label: 'R', base: 10 }, ...npc } }); await w.settle(); await w.steven.store.append('take', id, {}); await w.settle(); };
test('a percentage is an amount from the moment it is agreed: asking for more later leaves it alone, and the claim, the receipt and the books say the same', async () => {
  const w = await setup(), rate = { kind: 'pct', n: 10 }; await job(w, 'n1'); let o = w.order('n1'); await lock(w, 'n1', { total: npcTotal(o, 'delivery', true, feeFor(o, rate)), handoff: 'delivery', met: true, rate });
  o = w.order('n1'); const j = o.claim.plan.job; assert.deepEqual([o.fee.total, o.charge, j.handovers[0].fee, j.handovers[0].bonus, j.purchases[0].hours, j.handovers[0].hours, o.claim.plan.time.hours], [300, 3400, 300, 100, 4.5, 0.5, 5]);
  await buy(w, 'n1'); await w.steven.store.append('revise', 'n1', { rev: 1, total: 3600, reason: 'x' }, 1); await w.settle(); await w.gm.executor.gmAnswer('n1', true); await w.settle(); await run(w); o = w.order('n1'); assert.deepEqual([o.charge, o.fee.total], [3600, 300], 'not a tenth of the new price');
  await say(w, 'steven', 'give', 'n1'); await w.gm.executor.gmBid('n1', 3400, ''); await w.settle(); await say(w, 'steven', 'fine', 'n1', { total: 3400 }); assert.equal(w.order('n1').state, 'delivered');
  const r = w.gm.store.allEvents().find((e) => e.type === 'settled' && e.orderId === 'n1').gmOnly.receipt; assert.deepEqual([r.handover, r.agreed, r.paid, r.waived, r.goods, r.fee, r.bonus], ['n1', 3600, 3400, 200, 3200, 100, 100], 'less is taken off the delivery first, as before'); assert.equal(w.eb('IVARS'), 20000 - 2500 + 3400); w.close();
});
test('something he has already: locking it in ends the talk with the client as well; given back to choose again, the talk is open again', async () => {
  const w = await setup({ track: true }); w.s.run('gm', { op: 'createItems', actor: 'IVARS', keepId: true, items: [{ _id: 'mine', type: 'weapon', name: RIFLE.name, _stats: { compendiumSource: RIFLE.uuid }, system: { price: { market: 500 }, equipped: 'carried', installedItems: { list: [], slots: 3 } }, flags: {} }] }); await job(w, 'n1', { qty: 1, total: 600, npc: { bonus: 0, condition: false } });
  const can = () => actionsFor(w.order('n1'), { userId: 'steven' }).includes('haggle-sale'), c = (await w.steven.own.ownChoices(w.order('n1', w.steven), RIFLE))[0], send = (items) => lock(w, 'n1', { total: 600, handoff: 'collection', met: false, source: { kind: 'own', from: c.from, items } }); assert.ok(can());
  await send([{ ...c.items[0], sig: 'other' }]); assert.deepEqual([w.order('n1').state, w.order('n1').returns, can()], ['accepted', 1, true], 'nothing was set aside');
  await send(c.items); assert.deepEqual([w.order('n1').state, can()], ['settling', false]); await w.steven.store.append('haggle', 'n1', { side: 'sale', mine: 40, theirs: 5, rank: 6, opponent: 'R', onOffer: true }, 0); await w.settle(); assert.equal(w.order('n1').haggle.sale, null); assert.equal(w.order('n1').claim.plan.job.purchases[0].supplier, 'own'); w.close();
});
test('the buyer is told nothing of it: not what was haggled over, not where it comes from, not how the job is put together', async () => {
  const w = await setup(); await order(w, 'o1'); await haggle(w, 'o1'); await lock(w, 'o1', { deal: 'extra' }); const seen = () => JSON.stringify(w.peon.store.visibleOrders()); for (const word of ['covers', 'purchases', 'handovers', '"job"', 'supplier']) assert.ok(!seen().includes(word), word);
  await buy(w, 'o1', 'extra'); await finish(w, 'o1'); assert.equal(w.order('o1').state, 'delivered'); for (const word of ['covers', 'purchases', 'handover"', '"job"', 'supplier', 'receipt', 'waived']) assert.ok(!seen().includes(word), word); assert.equal(forPlayer(w.order('o1'), 'steven').haggle.buy.covers[0].qty, 5); w.close();
});

/* ---------------- goods of one deal in another ---------------- */
/** Five for Ronin with a free one, and then that free one goes to somebody else. */
const sixth = async (w) => { await order(w, 'a', 5); await haggle(w, 'a'); await lock(w, 'a', { deal: 'extra' }); await buy(w, 'a', 'extra'); await finish(w, 'a'); assert.deepEqual([w.order('a').state, bag(w, 'IVARS').length], ['delivered', 1]); };
const mine = async (w, id) => { const c = (await w.steven.own.ownChoices(w.order(id, w.steven), RIFLE)).find((x) => !x.no); return { source: { kind: 'own', from: c.from, items: c.items } }; };
const total = (w) => [w.eb('RONIN'), w.eb('IVARS'), bag(w, 'RONIN').length, bag(w, 'IVARS').length];
test('the free one was sold on to a crewmate: the first deal cannot be taken back over their head. The later one first, then it can', async () => {
  const w = await setup(); await sixth(w); await order(w, 'b', 1); await lock(w, 'b', await mine(w, 'b')); await assert.rejects(w.gm.executor.gmUndo('a'), /went on into another deal \(Assault Rifle for Ronin\)\. Undo that one first/, 'also while it is only set aside');
  await finish(w, 'b'); assert.equal(w.order('b').state, 'delivered'); const was = total(w); await assert.rejects(w.gm.executor.gmUndo('a'), /went on into another deal/); await run(w); assert.deepEqual([w.order('a').state, ...total(w)], ['delivered', ...was]);
  await w.gm.executor.gmUndo('b'); await w.settle(); await run(w); assert.deepEqual([w.order('b').state, bag(w, 'IVARS').length], ['refunded', 1]); await w.gm.executor.gmUndo('a'); await w.settle(); await run(w); assert.deepEqual([w.order('a').state, ...total(w), hours(w)], ['refunded', 20000, 20000, 0, 0, 0.5]); w.close();
});
test('the same with an NPC, who took it off every sheet: only the record knows, and it does', async () => {
  const w = await setup(); await sixth(w); await job(w, 'b', { qty: 1, total: 700, npc: { bonus: 0, condition: false } }); await lock(w, 'b', { total: 700, handoff: 'collection', met: false, ...(await mine(w, 'b')) }); await say(w, 'steven', 'give', 'b'); await w.gm.executor.gmStand('b', 'npc'); await w.settle(); await run(w);
  assert.deepEqual([w.order('b').state, bag(w, 'IVARS').length], ['delivered', 0]); await assert.rejects(w.gm.executor.gmUndo('a'), /\(Assault Rifle for Rourke\)/); await w.gm.executor.gmUndo('b'); await w.settle(); await run(w); assert.equal(bag(w, 'IVARS').length, 1); await w.gm.executor.gmUndo('a'); await w.settle(); await run(w); assert.deepEqual([w.order('a').state, ...total(w)], ['refunded', 20000, 20000, 0, 0]); w.close();
});
test('kept from a deal that ended, and sold on: the same; and what fell through or stayed with him stands in nobody\'s way', async () => {
  const w = await setup(); await order(w, 'a', 1); await lock(w, 'a'); await buy(w, 'a'); for (const [who, side] of [['steven', 'fixer'], ['peon', 'customer']]) await say(w, who, 'out', 'a', { say: 'yes', side }); await run(w); assert.deepEqual([w.order('a').state, bag(w, 'IVARS')[0].flags[MOD].kept], ['ended', 'a']);
  await order(w, 'b', 1); await lock(w, 'b', await mine(w, 'b')); await assert.rejects(w.gm.executor.gmUndo('a'), /into another deal/); for (const [who, side] of [['steven', 'fixer'], ['peon', 'customer']]) await say(w, who, 'out', 'b', { say: 'yes', side }); await run(w); assert.equal(w.order('b').state, 'ended');
  await w.gm.executor.gmUndo('a'); await w.settle(); await run(w); assert.deepEqual([w.order('a').state, ...total(w)], ['refunded', 20000, 20000, 0, 0]); w.close();
});
test('it goes into another deal between the GM\'s yes and the first write: nothing is taken back, and a GM is asked', async () => {
  const w = await setup(); await sixth(w); await order(w, 'b', 1); const from = await mine(w, 'b'); w.gm.executor.testing.beforeRefund = async () => { w.s.run('gm', { op: 'updateItems', actor: 'IVARS', updates: [{ _id: from.source.items[0].id, [`flags.${MOD}.hold`]: 'b' }] }); await w.settle(); };
  const was = total(w); await w.gm.executor.gmUndo('a'); await w.settle(); await run(w); assert.deepEqual([w.order('a').state, ...total(w)], ['reconcile', ...was]); assert.match(w.order('a').reconcile.reason, /into another deal/); w.close();
});
/** Everybody's own things carried from one sheet to another by hand: new ids, the marks stay on them, as Foundry does it. */
const carry = async (w, from, to) => { const its = structuredClone(bag(w, from).filter((i) => !i.flags?.[MOD]?.hold)); if (!its.length) return; w.s.run('gm', { op: 'createItems', actor: to, items: its.map(({ _id, ...i }) => i) }); w.s.run('gm', { op: 'deleteItems', actor: from, ids: its.map((i) => i._id) }); await w.settle(); };
const undo = async (w, id) => { await w.gm.executor.gmUndo(id); await w.settle(); await run(w); assert.equal(w.order(id).state, 'refunded'); };
const refused = async (w, id, why = /went on into another deal/) => { const was = total(w), h = hours(w); await assert.rejects(w.gm.executor.gmUndo(id), why); await run(w); assert.deepEqual([w.order(id).state, ...total(w), hours(w)], ['delivered', ...was, h]); };
/** An ordinary rifle is procured for Ronin; then the same one goes round: back to Ivars, and sold as his own. */
const first = async (w) => { await order(w, 'a', 1); await lock(w, 'a'); await buy(w, 'a'); await finish(w, 'a'); assert.equal(w.order('a').state, 'delivered'); };
const again = async (w, id, { end = 'paid' } = {}) => { await carry(w, 'RONIN', 'IVARS'); await order(w, id, 1); await lock(w, id, await mine(w, id)); if (end === 'paid') { await finish(w, id); assert.equal(w.order(id).state, 'delivered'); } else if (end === 'off') { for (const [who, side] of [['steven', 'fixer'], ['peon', 'customer']]) await say(w, who, 'out', id, { say: 'yes', side }); await run(w); assert.equal(w.order(id).state, 'ended'); } };
test('one rifle sold three times (Orrin): no earlier deal is taken back while a later one stands, and backwards nobody is left with anything', async () => {
  const w = await setup(); await first(w); await again(w, 'b'); await refused(w, 'a'); await again(w, 'c'); await refused(w, 'a'); await refused(w, 'b'); assert.deepEqual(total(w), [18500, 21000, 1, 0]);
  await undo(w, 'c'); assert.deepEqual(total(w), [19000, 20500, 0, 1]); await refused(w, 'a'); await undo(w, 'b'); assert.deepEqual([...total(w), hours(w)], [19500, 20000, 0, 1, 4.5]); await undo(w, 'a'); assert.deepEqual([...total(w), hours(w)], [20000, 20000, 0, 0, 0]); w.close();
});
for (const end of ['held', 'off']) test(`the third deal is ${end === 'held' ? 'only set aside' : 'called off'}: the first one still waits for the second`, async () => {
  const w = await setup(); await first(w); await again(w, 'b'); await again(w, 'c', { end }); await refused(w, 'a'); if (end === 'held') { await refused(w, 'b'); await undo(w, 'c'); } await undo(w, 'b'); await undo(w, 'a'); assert.deepEqual([...total(w), hours(w)], [20000, 20000, 0, 0, 0]); w.close();
});
test('the third one goes to an NPC, off every sheet: the same, and it comes back through all of them', async () => {
  const w = await setup(); await first(w); await again(w, 'b'); await carry(w, 'RONIN', 'IVARS'); await job(w, 'c', { qty: 1, total: 700, npc: { bonus: 0, condition: false } }); await lock(w, 'c', { total: 700, handoff: 'collection', met: false, ...(await mine(w, 'c')) }); await say(w, 'steven', 'give', 'c'); await w.gm.executor.gmStand('c', 'npc'); await w.settle(); await run(w);
  assert.deepEqual([w.order('c').state, ...total(w)], ['delivered', 19000, 21200, 0, 0]); await refused(w, 'a', /for Rourke/); await refused(w, 'b', /for Rourke/); for (const id of ['c', 'b', 'a']) await undo(w, id); assert.deepEqual([...total(w), hours(w)], [20000, 20000, 0, 0, 0]); w.close();
});
test('a rifle with a scope and a name of its own, five deals long: the same thing after every step, wherever it lies', async () => {
  const w = await setup(); await first(w); const it = bag(w, 'RONIN')[0]; w.s.run('gm', { op: 'updateItems', actor: 'RONIN', updates: [{ _id: it._id, name: 'Widowmaker', '_stats.compendiumSource': RIFLE.uuid, 'system.installedItems': { list: ['scope'] } }] }); w.s.run('gm', { op: 'createItems', actor: 'RONIN', keepId: true, items: [{ _id: 'scope', type: 'itemUpgrade', name: 'Smartgun Link', system: {}, flags: {} }] }); await w.settle();
  const ids = ['b', 'c', 'd', 'e'], hers = () => { const l = bag(w, 'RONIN').concat(bag(w, 'IVARS')); return [l.length, l.find((i) => i.type === 'weapon').name, l.find((i) => i.type === 'weapon').system.installedItems.list.length]; };
  const back = async () => { const its = structuredClone(bag(w, 'RONIN')); w.s.run('gm', { op: 'createItems', actor: 'IVARS', keepId: true, items: its }); w.s.run('gm', { op: 'deleteItems', actor: 'RONIN', ids: its.map((i) => i._id) }); await w.settle(); };
  w.s.run('gm', { op: 'updateItems', actor: 'RONIN', updates: [{ _id: it._id, [`flags.${MOD}`]: { order: 'a' } }] }); for (const id of ids) { await back(); await order(w, id, 1); await lock(w, id, await mine(w, id)); await finish(w, id); assert.equal(w.order(id).state, 'delivered'); assert.deepEqual(hers(), [2, 'Widowmaker', 1]); for (const x of ['a', ...ids.slice(0, ids.indexOf(id))]) await refused(w, x); }
  for (const id of [...ids].reverse()) { await undo(w, id); assert.deepEqual(hers(), [2, 'Widowmaker', 1]); for (const x of ['a', ...ids.slice(0, ids.indexOf(id))].slice(0, -1)) await refused(w, x); } assert.deepEqual([w.eb('RONIN'), w.eb('IVARS')], [19500, 20000]); w.close();
});
for (const at of ['gate', 'wallet', 'restore', 'goods', 'time']) test(`backwards, and the GM's browser dies after "${at}" each time: one rifle, everything once`, async () => {
  const w = await setup(); await first(w); await again(w, 'b'); await again(w, 'c'); let n = 0;
  for (const id of ['c', 'b', 'a']) { w.gm.executor.testing.failAfterRefund = at; await w.gm.executor.gmUndo(id); await w.settle(); await w.gm.executor.reconcile(); await w.settle(); if (w.gm.executor.testing.failAfterRefund === null) { n++; w.gm.close(); const next = await w.join(n % 2 ? 'gm2' : 'gm'); await w.wait(90); await w.takeOver(next); w.gm = next; await run(w); } w.gm.executor.testing.failAfterRefund = null; assert.equal(w.order(id, w.gm).state, 'refunded'); assert.ok(bag(w, 'RONIN').length + bag(w, 'IVARS').length === (id === 'a' ? 0 : 1), id); }
  assert.ok(n >= (at === 'restore' ? 2 : at === 'time' ? 1 : 3), `${n} died`); assert.deepEqual([...total(w), hours(w)], [20000, 20000, 0, 0, 0]); w.close();
});
test('some of a stack sold on: the deal it came with waits for that one', async () => {
  const AMMO = { uuid: 'Compendium.sim.gear.Item.ammo', name: 'Basic Rifle Ammo', type: 'ammo', price: 10, amount: 10, variety: 'rifle' }, w = await setup({ products: [AMMO] }), req = async (id, qty) => { await w.peon.store.append('request', id, { customerActorId: 'RONIN', fixerActorId: 'IVARS', fixerUserId: 'steven', routeId: 'fixer:IVARS', line: { uuid: AMMO.uuid, name: AMMO.name, img: '', type: 'ammo', unitPrice: 10, qty, unitSize: 10 }, total: 10 * qty, delivery: { kind: 'inventory' }, live: true }); await w.settle(); };
  await req('a', 3); await lock(w, 'a'); await finish(w, 'a'); assert.equal(w.order('a').state, 'delivered'); await carry(w, 'RONIN', 'IVARS'); await req('b', 1); const c = (await w.steven.own.ownChoices(w.order('b', w.steven), AMMO)).find((x) => !x.no); await lock(w, 'b', { source: { kind: 'own', from: c.from, items: c.items } }); await finish(w, 'b'); assert.equal(w.order('b').state, 'delivered'); await refused(w, 'a'); await undo(w, 'b'); await undo(w, 'a');
  assert.deepEqual([w.eb('RONIN'), w.eb('IVARS'), bag(w, 'RONIN').length, bag(w, 'IVARS').length], [20000, 20000, 0, 0]); w.close();
});
test('random: one rifle on a long way round, to Ronin and to NPCs, some deals called off, Undo tried anywhere, GMs that die: only the newest that stands can be undone', async () => {
  let seed = Number(process.env.RFX_SEED) || 3; const r = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; }; const seen = { no: 0, yes: 0, died: 0, npc: 0 };
  for (let i = 0; i < (Number(process.env.RFX_RUNS) || 20); i++) {
    const w = await setup(); await first(w); const up = ['a'], at = () => up.at(-1); let where = 'RONIN', n = 0;
    /** One Undo, perhaps with the GM's browser dying in it. It works exactly when nothing newer stands on it. */
    const tryIt = async (id) => { if (id !== at()) { await refused(w, id); seen.no++; return; } const step = r(3) ? null : ['gate', 'wallet', 'restore', 'goods', 'time'][r(5)]; w.gm.executor.testing.failAfterRefund = step; await w.gm.executor.gmUndo(id); await w.settle(); await w.gm.executor.reconcile(); await w.settle();
      if (step && w.gm.executor.testing.failAfterRefund === null) { seen.died++; w.gm.close(); const next = await w.join(++n % 2 ? 'gm2' : 'gm'); await w.wait(90); await w.takeOver(next); w.gm = next; } w.gm.executor.testing.failAfterRefund = null; await run(w); assert.equal(w.order(id, w.gm).state, 'refunded', `run ${i} ${id}`); up.pop(); seen.yes++; where = up.length ? 'IVARS' : null; };
    for (let k = 0; k < 6 && up.length; k++) { const id = `d${k}`;
      if (where === 'NPC') { await tryIt(up[r(up.length)]); continue; } if (where === 'RONIN') { await carry(w, 'RONIN', 'IVARS'); where = 'IVARS'; } const kind = r(4);
      if (kind === 3) { await job(w, id, { qty: 1, total: 700, npc: { bonus: 0, condition: false } }); await lock(w, id, { total: 700, handoff: 'collection', met: false, ...(await mine(w, id)) }); await say(w, 'steven', 'give', id); await w.gm.executor.gmStand(id, 'npc'); await w.settle(); await run(w); where = 'NPC'; seen.npc++; up.push(id); }
      else { await order(w, id, 1); await lock(w, id, await mine(w, id)); if (kind) { await finish(w, id); where = 'RONIN'; up.push(id); } else for (const [who, side] of [['steven', 'fixer'], ['peon', 'customer']]) await say(w, who, 'out', id, { say: 'yes', side }); await run(w); }
      if (!r(2) && up.length) await tryIt(up[r(up.length)]); assert.equal(bag(w, 'RONIN').length + bag(w, 'IVARS').length, up.length && where !== 'NPC' ? 1 : 0, `run ${i} after ${id}`); }
    while (up.length) await tryIt(at()); assert.deepEqual([...total(w), hours(w)], [20000, 20000, 0, 0, 0], `run ${i}`); w.close();
  }
  assert.ok(seen.no > 5 && seen.yes > 30 && seen.died > 5 && seen.npc > 4, JSON.stringify(seen));
});
test('really used up or thrown away: that is said, and the deal can still be taken back', async () => {
  const w = await setup(); await first(w); await order(w, 'z', 1); await lock(w, 'z'); await buy(w, 'z'); await finish(w, 'z'); const i = bag(w, 'RONIN').find((x) => x.flags[MOD].order === 'a'); w.s.run('gm', { op: 'deleteItem', actor: 'RONIN', id: i._id }); await w.settle(); await undo(w, 'a'); assert.deepEqual(total(w), [19500, 20000, 1, 0]); w.close();
});
test('random: jobs, haggles, free ones sold on, undone in any order, two GMs, dying browsers. Taken back completely, everybody has what he had', async () => {
  let seed = Number(process.env.RFX_SEED) || 7; const r = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; }; const seen = { refused: 0, died: 0, done: 0 };
  for (let i = 0; i < (Number(process.env.RFX_RUNS) || 25); i++) {
    const w = await setup({ latency: () => 1 + r(4) }), first = w.gm, gm2 = await w.join('gm2'); let tries = 0; const all = async () => { for (let k = 0; k < 3; k++) { const a = [w.gm, gm2].filter((c) => c.open).map((c) => c.executor.reconcile()); await Promise.all(a); await w.settle(); } }, step = async (f) => { try { await f(); } catch (e) { if (!/another deal|no longer|changed|another GM|executor|went through|test stop/i.test(e.message)) throw e; } await all(); };
    const O = (id) => w.order(id, gm2), ids = [];
    for (let n = 0; n < 4; n++) { const id = `j${n}`, qty = r(2) ? 5 : 1; ids.push(id); await w.request(id, RIFLE, 500 * qty); const spare = qty === 1 && bag(w, 'IVARS').some((x) => !x.flags[MOD]?.hold), own = spare && r(3) ? { source: { kind: 'own', ...(({ from, items }) => ({ from, items }))((await w.steven.own.ownChoices(w.order(id, w.steven), RIFLE)).find((x) => !x.no)) } } : null; let deal = 'off';
      if (!own && qty === 5) { tries++; const mine = r(4) ? 30 : 5; await w.steven.store.append('haggle', id, { side: 'buy', mine, theirs: 10, rank: 6, opponent: 'x', merchantId: null, ...coversOf(O(id)) }, 1); await w.settle(); if (mine === 30 && r(3)) deal = 'extra'; }
      if (first.open && !r(5)) { first.executor.testing.failAfter = ['claim', 'time', 'buy', 'stock', 'extra', 'wallet', 'item'][r(7)]; }
      const act = async (f) => { await f(); await all(); if (first.open && first.notices.some((x) => /test stop/.test(x))) { first.close(); w.gm = gm2; seen.died++; await w.takeOver(gm2); await all(); } }, sayIt = (c, type, x) => c.store.appendNext(type, id, { attempt: O(id).attempt, ...x }).then(() => w.settle());
      await act(async () => { await w.steven.store.append('fulfil', id, { total: 500 * qty, rev: 0, deal, hours: 5, ...(own ?? {}) }); await w.settle(); }); if (!own) await act(() => sayIt(w.steven, 'buy', { total: dealerPrice(O(id), deal), deal })); if (r(5)) { await act(() => sayIt(w.steven, 'give', {})); await act(() => sayIt(w.peon, 'receive', { total: O(id).charge, where: 'fixer' })); }
      if (!r(4)) { const at = ids[r(ids.length)]; await step(async () => { try { await gm2.executor.gmUndo(at); } catch (e) { if (/another deal/.test(e.message)) seen.refused++; throw e; } }); } }
    // Backwards nothing is ever in the way: whatever a later deal used was there before it.
    for (const id of [...ids].reverse()) { if (O(id).state === 'refunded') continue; await gm2.executor.gmUndo(id); await w.settle(); await all(); await w.takeOver(gm2); await all(); assert.equal(O(id).state, 'refunded', `run ${i}: ${id} is ${O(id).state} ${O(id).reconcile?.reason ?? ''}`); seen.done++; }
    assert.deepEqual([...total(w), hours(w)], [20000, 20000, 0, 0, tries * 0.5], `run ${i}`); w.close();
  }
  assert.ok(seen.refused > 1 && seen.died > 1 && seen.done > 40, JSON.stringify(seen));
});
