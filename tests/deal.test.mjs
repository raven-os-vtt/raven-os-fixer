/** The deal track (0.13.0): the Fixer pays the dealer, has the goods, says the order is ready, and the buyer pays. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { world, RIFLE, KEVLAR, MOD } from './sim/world.mjs';
import * as orders from '../scripts/core/orders.js';
import { dealerPrice, dealerLine, trackOf, hasDealer } from '../scripts/core/deal.js';

const setup = (o = {}) => world({ buyer: 5000, fixer: 5000, days: 5, handOff: true, ...o });
const run = async (w, c = w.gm) => { await c.executor.reconcile(); await w.settle(); };
const hours = (w) => w.bank('IVARS') + 8 * w.daysOf('IVARS');
const acts = (w, id, userId) => orders.actionsFor(w.order(id), { userId, isGM: userId === 'gm' });
const held = (w, id, actor = 'IVARS') => w.A(actor).items.filter((i) => i.flags?.[MOD]?.hold === id);
const goods = (w, id) => ['RONIN', 'IVARS', 'STASH', 'ALEX'].flatMap((a) => w.A(a).items.filter((i) => ['hold', 'order', 'kept', 'extra'].some((k) => i.flags?.[MOD]?.[k] === id)).map((i) => `${a}:${i.name}`));
const say = async (c, w, type, id, data = {}, rev) => { const p = { attempt: w.order(id).attempt, ...data }, r = await (rev === undefined ? c.store.appendNext(type, id, p) : c.store.append(type, id, p, rev)); await w.settle(); return r; };
const buy = (w, id, deal = 'off') => say(w.steven, w, 'buy', id, { total: dealerPrice(w.order(id), deal), deal });
const ready = (w, id) => say(w.steven, w, 'give', id);
const pay = (w, id, more = {}) => say(w.peon, w, 'receive', id, { total: w.order(id).charge, where: w.peon.goods.whereIs(w.order(id)).at, ...more });
const out = (w, side, id, s = 'yes') => say(side === 'fixer' ? w.steven : w.peon, w, 'out', id, { say: s, side });
const books = (w, id) => [w.order(id).state, w.eb('RONIN'), w.eb('IVARS'), hours(w), goods(w, id)];
const NPC = { name: 'Rourke', handoff: 'collection', bonus: 0, notes: '' };
const post = async (w, id, { product = RIFLE, qty = 1, total = 600, npc = {} } = {}) => { await w.gm.store.append('npcoffer', id, { fixerActorId: 'IVARS', fixerUserId: 'steven', routeId: 'fixer:IVARS', line: { uuid: product.uuid, name: product.name, img: '', type: product.type, unitPrice: product.price, qty, unitSize: 1 }, total, live: true, npc: { ...NPC, ...npc } }); await w.settle();
  await w.steven.store.append('take', id, {}); await w.settle(); await w.steven.store.append('fulfil', id, { total, rev: 0, handoff: 'collection', met: false }); await w.settle(); };
const FOR = 'Assault Rifle (for Ronin)';

test('the whole way: hours, dealer, order\'s ready, paid. Each click moves only its own part', async () => {
  const w = await setup(); await w.place('o1'); await run(w); assert.equal(w.order('o1').paused.kind, 'found'); assert.deepEqual(books(w, 'o1'), ['settling', 5000, 5000, 35.5, []], 'no hours for handing it to crew');
  assert.deepEqual(acts(w, 'o1', 'steven'), ['buy', 'walk', 'revise'], 'no Haggle at the dealer: that was the Negotiation'); assert.deepEqual(acts(w, 'o1', 'peon'), ['out-ask']); assert.deepEqual(acts(w, 'o1', 'gm'), ['asks', 'dealer', 'undo']);
  await pay(w, 'o1'); await ready(w, 'o1'); await run(w); assert.deepEqual(books(w, 'o1'), ['settling', 5000, 5000, 35.5, []], 'too early for either'); w.close();
});
test('the dealer is paid by the Fixer, the Fixer by the buyer, and only by the buyer\'s own click', async () => {
  const w = await setup(); await w.place('o1'); await run(w); await buy(w, 'o1'); await run(w); assert.deepEqual(books(w, 'o1'), ['settling', 5000, 4500, 35.5, [`IVARS:${FOR}`]]);
  assert.deepEqual(acts(w, 'o1', 'peon'), ['out-ask']); assert.ok(acts(w, 'o1', 'steven').includes('give')); await ready(w, 'o1'); await run(w); assert.deepEqual(books(w, 'o1').slice(0, 3), ['settling', 5000, 4500], 'ready is not paid');
  assert.ok(acts(w, 'o1', 'peon').includes('receive')); await pay(w, 'o1', { total: 499 }); assert.deepEqual(Object.keys(w.order('o1').hands), ['fixer'], 'another amount is not a yes');
  await pay(w, 'o1'); await run(w); await run(w);
  assert.deepEqual(books(w, 'o1'), ['delivered', 4500, 5000, 35.5, ['RONIN:Assault Rifle']]); assert.equal(w.order('o1').result.place.at, 'buyer'); w.close();
});
test('left in the stash: she pays, it stays there under its own name', async () => {
  const w = await setup(); await w.place('o1'); await run(w); await buy(w, 'o1'); await run(w); const i = w.A('IVARS').items.find((x) => x.flags?.[MOD]?.hold); w.s.run('gm', { op: 'createItems', actor: 'STASH', items: [i] }); w.s.run('gm', { op: 'deleteItem', actor: 'IVARS', id: i._id }); await w.settle();
  await ready(w, 'o1'); await pay(w, 'o1'); await run(w); assert.deepEqual(books(w, 'o1'), ['delivered', 4500, 5000, 35.5, ['STASH:Assault Rifle']]); assert.deepEqual(w.order('o1').result.place, { at: 'place', name: 'The Last Haiku', how: 'in' }); w.close();
});
test('gone after she said yes: nobody is paid until it is back', async () => {
  const w = await setup(); await w.place('o1'); await run(w); await buy(w, 'o1'); await run(w); await ready(w, 'o1'); await pay(w, 'o1'); const i = held(w, 'o1')[0]; w.s.run('gm', { op: 'deleteItem', actor: 'IVARS', id: i._id }); await w.settle(); await run(w);
  assert.equal(w.order('o1').paused.kind, 'goods'); assert.equal(w.eb('RONIN'), 5000); w.s.run('gm', { op: 'createItems', actor: 'IVARS', items: [i] }); await w.settle(); await run(w); assert.deepEqual(books(w, 'o1').slice(0, 3), ['delivered', 4500, 5000]); w.close();
});
test('handed over outside the module and she knows it: an ordinary yes is not enough, saying what she has is (0.25.1)', async () => {
  const w = await setup(); await w.place('o1'); await run(w); await buy(w, 'o1'); await run(w); w.s.run('gm', { op: 'deleteItem', actor: 'IVARS', id: held(w, 'o1')[0]._id }); await w.settle(); await ready(w, 'o1'); await pay(w, 'o1'); await run(w); assert.deepEqual([w.order('o1').state, w.eb('RONIN')], ['settling', 5000]);
  await w.peon.store.appendNext('receive', 'o1', { attempt: 0, where: 'none', total: 500, got: [{ part: 'o1', qty: 1 }] }); await w.settle(); await run(w); assert.deepEqual(books(w, 'o1'), ['delivered', 4500, 5000, 35.5, []]); w.close();
});
test('something loaded into it: it waits, and nothing is lost', async () => {
  const w = await setup(); await w.place('o1'); await run(w); await buy(w, 'o1'); await run(w); const id = held(w, 'o1')[0]._id, load = async (list) => { w.s.run('gm', { op: 'updateItems', actor: 'IVARS', updates: [{ _id: id, 'system.installedItems': { list } }] }); await w.settle(); }; await load(['mag']);
  await ready(w, 'o1'); await pay(w, 'o1'); await run(w); assert.equal(w.order('o1').paused.kind, 'goods'); assert.equal(w.eb('RONIN'), 5000); await assert.rejects(w.gm.executor.gmUndo('o1'), /loaded or built in/); await load([]); await run(w); assert.equal(w.order('o1').state, 'delivered'); w.close();
});
test('up to 100eb: no dealer, no price talk. Taken, bought at once, ready, paid', async () => {
  assert.deepEqual([hasDealer(100), hasDealer(101)], [false, true]); const w = await setup(); await w.place('o1', KEVLAR, { total: 250 }); await run(w); assert.deepEqual([w.eb('IVARS'), held(w, 'o1').length, w.order('o1').paused.kind], [4750, 5, 'handoff']); assert.ok(!acts(w, 'o1', 'gm').includes('asks'));
  await ready(w, 'o1'); await pay(w, 'o1'); await run(w); assert.deepEqual([w.order('o1').state, w.eb('RONIN'), w.eb('IVARS'), w.items('RONIN', 'o1'), held(w, 'o1').length], ['delivered', 4750, 5000, 5, 0]); w.close();
});
test('the GM makes it dearer: he can simply pay it, or ask her for more; the old price stands until she says yes', async () => {
  const w = await setup(); await w.place('o1'); await run(w); await w.gm.executor.gmAsk('o1', 560, 'Port trouble.'); await w.settle(); assert.equal(dealerLine(w.order('o1')), 'Port trouble.');
  await say(w.steven, w, 'buy', 'o1', { total: 500, deal: 'off' }); assert.equal(w.order('o1').buy, null, 'the old price is gone');
  await say(w.steven, w, 'revise', 'o1', { rev: 1, total: 560, reason: 'port' }, 1); assert.ok(acts(w, 'o1', 'peon').includes('accept')); assert.equal(w.order('o1').charge, 500); await say(w.peon, w, 'decline', 'o1', { rev: 1, total: 560 }, 1); assert.deepEqual([w.order('o1').charge, w.order('o1').refused.total], [500, 560]);
  await buy(w, 'o1'); await run(w); assert.equal(w.eb('IVARS'), 4440); await say(w.steven, w, 'revise', 'o1', { rev: 2, total: 580, reason: 'please' }, 2); await ready(w, 'o1'); assert.deepEqual(w.order('o1').hands, {}, 'not ready while she still has a price to answer');
  await say(w.peon, w, 'accept', 'o1', { rev: 2, total: 580 }, 2); await ready(w, 'o1'); await pay(w, 'o1'); await run(w); assert.deepEqual(books(w, 'o1').slice(0, 3), ['delivered', 4420, 5020]); await assert.rejects(w.gm.executor.gmAsk('o1', 1), /paid already/); w.close();
});
test('haggling with the dealer, on his price; or one extra for five', async () => {
  let w = await setup(); await w.place('o1'); await run(w); await w.gm.executor.gmAsk('o1', 600); await w.settle(); await say(w.steven, w, 'haggle', 'o1', { side: 'buy', mine: 30, theirs: 10, rank: 6, opponent: 'x', merchantId: null }, 1); assert.equal(dealerPrice(w.order('o1')), 540); await buy(w, 'o1'); await run(w); assert.deepEqual([w.eb('IVARS'), hours(w)], [4460, 35]); w.close();
  w = await setup({ fixer: 9000, buyer: 9000 }); await w.place('o1', RIFLE, { total: 2500 }); await run(w); await say(w.steven, w, 'haggle', 'o1', { side: 'buy', mine: 30, theirs: 10, rank: 6, opponent: 'x', merchantId: null }, 1); await buy(w, 'o1', 'extra'); await run(w);
  assert.deepEqual([w.eb('IVARS'), held(w, 'o1').length, w.A('IVARS').items.filter((i) => i.flags?.[MOD]?.extra === 'o1').length], [6500, 5, 1]); await ready(w, 'o1'); await pay(w, 'o1'); await run(w); assert.deepEqual([w.eb('IVARS'), w.items('RONIN', 'o1'), w.A('IVARS').items.filter((i) => i.type === 'weapon').length], [9000, 5, 1]); w.close();
});
test('walking away from the dealer: the hours are gone, nothing else', async () => {
  const w = await setup(); await w.place('o1'); await run(w); await say(w.steven, w, 'walk', 'o1'); await run(w); assert.deepEqual(books(w, 'o1'), ['ended', 5000, 5000, 35.5, []]); await buy(w, 'o1'); await run(w); assert.equal(w.eb('IVARS'), 5000); w.close();
});
test('ending it together: both have to want it; he keeps what he bought, as his own', async () => {
  const w = await setup(); await w.place('o1'); await run(w); await buy(w, 'o1'); await run(w); await out(w, 'customer', 'o1'); assert.equal(w.order('o1').state, 'settling'); assert.ok(acts(w, 'o1', 'steven').includes('out-yes')); await out(w, 'fixer', 'o1', 'no'); assert.equal(w.order('o1').out.customer, false);
  await out(w, 'customer', 'o1'); await out(w, 'customer', 'o1', 'back'); await out(w, 'fixer', 'o1'); assert.equal(w.order('o1').state, 'settling'); await out(w, 'customer', 'o1'); await run(w); await run(w); assert.deepEqual(books(w, 'o1'), ['ended', 5000, 4500, 35.5, ['IVARS:Assault Rifle']]); assert.equal(w.gm.executor.hasOpenWork(), false); w.close();
});
test('the GM plays the dealer: it waits for him. He hands it over, robs him, or calls it off', async () => {
  for (const [go, want] of [['hand', ['settling', 4500, 1]], ['rob', ['ended', 4500, 0]], ['off', ['ended', 5000, 0]]]) { const w = await setup(); await w.place('o1'); await run(w); await w.gm.executor.gmDealer('o1', true); await w.settle(); await w.gm.executor.gmMove('o1', 'say', 'Nice coat.'); await w.settle(); assert.equal(w.order('o1').meet.note, 'Nice coat.');
    await assert.rejects(w.gm.executor.gmMove('o1', 'rob'), /passed/, 'not before he puts the money down'); await buy(w, 'o1'); await run(w); assert.equal(w.order('o1').paused.kind, 'dealer'); assert.equal(w.eb('IVARS'), 5000); assert.equal(orders.gmQueue([w.order('o1')]).length, 1);
    await w.gm.executor.gmMove('o1', go, 'So long.'); await w.settle(); await run(w); await run(w); assert.deepEqual([w.order('o1').state, w.eb('IVARS'), held(w, 'o1').length], want, go); w.close(); }
});
test('an NPC client: small goods, one meeting, his money, and only with the GM\'s yes', async () => {
  const COKE = { uuid: 'Compendium.sim.gear.Item.coke', name: 'Synthcoke', type: 'drug', price: 20 };
  let w = await setup({ products: [COKE] }); await post(w, 'n1', { product: COKE, qty: 5, total: 120 }); await run(w); assert.deepEqual([w.eb('IVARS'), held(w, 'n1').length, held(w, 'n1')[0].name], [4900, 5, 'Synthcoke (for Rourke)']); assert.deepEqual(acts(w, 'n1', 'steven'), ['walk', 'revise', 'give']);
  await ready(w, 'n1'); await run(w); assert.deepEqual([w.order('n1').state, w.eb('IVARS'), held(w, 'n1').length], ['settling', 4900, 5]); await w.gm.executor.gmStand('n1', 'npc'); await w.settle(); await run(w); assert.deepEqual([w.order('n1').state, w.eb('IVARS'), held(w, 'n1').length], ['delivered', 5020, 0]); w.close();
  for (const [go, want] of [['hand', ['delivered', 5020, 0, 0]], ['rob', ['ended', 4900, 0, 0]], ['off', ['ended', 4900, 0, 5]]]) { w = await setup({ products: [COKE] }); await post(w, 'n1', { product: COKE, qty: 5, total: 120, npc: { play: true } }); await run(w); assert.equal(orders.gmQueue([w.order('n1')]).length, 0, 'not before he is there'); await ready(w, 'n1'); await run(w); assert.ok(acts(w, 'n1', 'gm').includes('meet-client'));
    await w.gm.executor.gmMove('n1', go, 'Hm.'); await w.settle(); await run(w); await run(w); assert.deepEqual([w.order('n1').state, w.eb('IVARS'), held(w, 'n1').length, w.A('IVARS').items.filter((i) => i.name === 'Synthcoke').length], want, go); w.close(); }
});
test('an NPC\'s dear order meets a dealer too; holding it is not needed any more; the Fixer may keep the goods', async () => {
  let w = await setup(); await post(w, 'n1'); await run(w); assert.equal(w.order('n1').paused.kind, 'found'); await buy(w, 'n1'); await run(w); await assert.rejects(w.gm.executor.gmKeep('n1', true)); await ready(w, 'n1'); await run(w); assert.equal(w.order('n1').state, 'settling'); await w.gm.executor.gmStand('n1', 'npc'); await w.settle(); await run(w); assert.deepEqual(books(w, 'n1').slice(0, 3), ['delivered', 5000, 5100]); w.close();
  w = await setup(); await post(w, 'n1'); await run(w); await buy(w, 'n1'); await run(w); await say(w.steven, w, 'walk', 'n1'); await run(w); assert.deepEqual(books(w, 'n1'), ['ended', 5000, 4500, 35.5, ['IVARS:Assault Rifle']]); w.close();
});
test('the emergency button takes everything back, whenever it is pressed, once', async () => {
  const stages = { sourced: 0, bought: 1, ready: 2, done: 3, ended: 4 };
  for (const [name, n] of Object.entries(stages)) { const w = await setup(); await w.place('o1'); await run(w); if (n > 0) { await buy(w, 'o1'); await run(w); } if (n === 2 || n === 3) await ready(w, 'o1'); if (n === 3) { await pay(w, 'o1'); await run(w); } if (n === 4) { await out(w, 'customer', 'o1'); await out(w, 'fixer', 'o1'); await run(w); }
    await w.gm.executor.gmUndo('o1'); await w.settle(); await run(w); await run(w); assert.deepEqual(books(w, 'o1'), ['refunded', 5000, 5000, 40, []], name); await assert.rejects(w.gm.executor.gmUndo('o1'), /no longer be reset/); await run(w); assert.deepEqual(books(w, 'o1'), ['refunded', 5000, 5000, 40, []], name); w.close(); }
});
test('a reset that cannot be paid back changes nothing; one that dies half-way is finished once', async () => {
  let w = await setup(); await w.place('o1'); await run(w); await buy(w, 'o1'); await run(w); await ready(w, 'o1'); await pay(w, 'o1'); await run(w); await w.gm.game.actors.get('IVARS').update({ 'system.wealth.value': 0 }); await w.settle(); await w.gm.executor.gmUndo('o1'); await w.settle(); await run(w); assert.deepEqual([w.eb('IVARS'), w.eb('RONIN')], [0, 5000], 'his two payments even out'); w.close();
  for (const step of ['gate', 'wallet', 'goods', 'time']) { w = await setup(); await w.place('o1'); await run(w); await buy(w, 'o1'); await run(w); w.gm.executor.testing.failAfterRefund = step; await w.gm.executor.gmUndo('o1'); await w.settle(); await run(w); const gm2 = await w.join('gm2'); await w.takeOver(gm2); await w.takeOver(gm2); assert.deepEqual(books(w, 'o1'), ['refunded', 5000, 5000, 40, []], step); w.close(); }
});
for (const step of ['time', 'buy', 'stock', 'wallet', 'item']) test(`the GM's browser dies after "${step}": once, and exact`, async () => {
  const w = await setup(), gm2 = await w.join('gm2'); let c = w.gm; const go = async () => { await run(w, c); if (c === w.gm && !c.executor.testing.failAfter) { c = gm2; } await w.takeOver(gm2); await w.takeOver(gm2); }; w.gm.executor.testing.failAfter = step;
  await w.place('o1'); await go(); await buy(w, 'o1'); await go(); await ready(w, 'o1'); await pay(w, 'o1'); await go(); assert.deepEqual(books(w, 'o1'), ['delivered', 4500, 5000, 35.5, ['RONIN:Assault Rifle']]); w.close();
});
test('short of money: he waits at the dealer, she waits at the Hand Off; both go on by themselves', async () => {
  const w = await setup({ fixer: 100, buyer: 100 }); await w.place('o1'); await run(w); await buy(w, 'o1'); await run(w); assert.equal(w.order('o1').paused.kind, 'funds-fixer'); assert.ok(acts(w, 'o1', 'steven').includes('walk')); await w.gm.game.actors.get('IVARS').update({ 'system.wealth.value': 600 }); await w.settle(); await run(w); assert.equal(w.eb('IVARS'), 100);
  await ready(w, 'o1'); await pay(w, 'o1'); await run(w); assert.equal(w.order('o1').paused.kind, 'funds-customer'); await w.gm.game.actors.get('RONIN').update({ 'system.wealth.value': 700 }); await w.settle(); await run(w); assert.deepEqual(books(w, 'o1').slice(0, 3), ['delivered', 200, 600]); w.close();
});
test('it waits for the campaign date first; nobody can buy before it is there', async () => {
  const w = await setup({ lead: { expensive: 24 } }); await w.place('o1'); await run(w); assert.equal(w.order('o1').paused.kind, 'transit'); await w.gm.executor.gmAsk('o1', 450); await w.settle(); assert.ok(!acts(w, 'o1', 'steven').includes('buy')); await w.pass(24); assert.equal(w.order('o1').paused.kind, 'found'); await buy(w, 'o1'); await run(w); assert.equal(w.eb('IVARS'), 4550); w.close();
});
test('what she may not know: the dealer, his price, what he haggled', async () => {
  const w = await setup(); await w.place('o1'); await run(w); await w.gm.executor.gmAsk('o1', 411, 'psst'); await w.gm.executor.gmDealer('o1', true); await w.settle(); const seen = JSON.stringify(orders.forPlayer(w.order('o1'), 'peon')); assert.ok(!/411|psst|supplierCost/.test(seen), seen); assert.ok(!/"by":"gm"/.test(JSON.stringify(orders.forPlayer(w.order('o1'), 'steven').dealer))); w.close();
});
test('the drawn track follows the deal', async () => {
  const w = await setup(), at = () => trackOf(w.order('o1')).map((s) => s.at[0] ?? '-').join(''); await w.request('o1'); assert.equal(at(), 'dn----'); await w.steven.store.append('fulfil', 'o1', { total: 500, rev: 0 }); await w.settle(); await run(w); assert.equal(at(), 'dddn--'); await buy(w, 'o1'); await run(w); assert.equal(at(), 'ddddn-'); await ready(w, 'o1'); assert.equal(at(), 'dddddn'); await pay(w, 'o1'); await run(w); assert.equal(at(), 'dddddd'); w.close();
});
for (const seed of [11, 12, 13, 14]) test(`random: everyone clicks everything, two GMs, dying browsers (seed ${seed}). Money, hours and goods always add up`, async () => {
  let x = seed; const rnd = (n) => { x = (x * 1103515245 + 12345) & 0x7fffffff; return (x >> 8) % n; }, quiet = (p) => p.catch(() => {}), ends = {};
  for (let round = 0; round < 6; round++) {
    const w = await setup({ latency: () => rnd(9), buyer: 9000, fixer: 9000, days: 9 }), gm2 = await w.join('gm2'), ids = ['a', 'b', 'c']; for (const id of ids) await w.place(id, RIFLE);
    for (let n = 0; n < 70; n++) { const id = ids[rnd(3)], g = rnd(2) ? w.gm : gm2, o = w.order(id), E = g.executor;
      const does = [() => buy(w, id), () => buy(w, id), () => ready(w, id), () => ready(w, id), () => pay(w, id), () => pay(w, id), () => out(w, 'customer', id), () => out(w, 'fixer', id, ['yes', 'no', 'back'][rnd(3)]), () => E.reconcile(), () => E.reconcile(), () => E.reconcile(), () => (rnd(4) ? E.gmDealer(id, !o.dealer) : E.gmAsk(id, 400 + 50 * rnd(5))), () => E.gmMove(id, ['say', 'shit', 'shit', 'hand', 'hand', 'rob', 'off', 'take', 'take'][rnd(9)], 'x'),
        () => (rnd(5) ? null : E.gmUndo(id)), () => (rnd(6) ? null : say(w.steven, w, 'walk', id)), () => { if (!rnd(3)) E.testing.failAfter = ['time', 'buy', 'stock', 'wallet', 'item'][rnd(5)]; }][rnd(16)];
      const p = quiet(Promise.resolve().then(does)); if (rnd(3)) await p; await w.wait(rnd(12)); }
    for (const g of [w.gm, gm2]) { g.executor.testing.failAfter = null; } await w.wait(300); await w.settle();
    for (let n = 0; n < 8; n++) { await w.takeOver(w.gm); await w.takeOver(gm2); for (const id of ids) { const o = w.order(id); if (o.paused?.kind === 'found') await quiet(say(w.steven, w, 'walk', id)); if (o.dealer) { await quiet(w.gm.executor.gmMove(id, 'hand')); } await quiet(ready(w, id)); await quiet(w.gm.executor.gmStand(id, 'fixer')); await quiet(w.gm.executor.gmStand(id, 'customer')); } await w.settle(); }
    let eb = 18000; for (const id of ids) { const o = w.order(id), g = goods(w, id), paid = w.A('IVARS').flags[MOD].paid?.[`${id}-buy`] ?? 0; ends[o.state] = (ends[o.state] ?? 0) + 1; assert.ok(['delivered', 'ended', 'refunded'].includes(o.state), `${o.state}/${o.paused?.kind} ${JSON.stringify(o.reconcile)}`);
      if (o.state === 'refunded') assert.deepEqual(g, []); else { eb += paid; assert.deepEqual(g, o.state === 'delivered' ? ['RONIN:Assault Rifle'] : o.steps.stock ? ['IVARS:Assault Rifle'] : [], id); } }
    assert.equal(w.eb('RONIN') + w.eb('IVARS'), eb); assert.equal(hours(w), 72 - 4.5 * ids.filter((id) => w.order(id).state !== 'refunded').length); w.close();
  }
  assert.ok(Object.keys(ends).length === 3, JSON.stringify(ends));
});
