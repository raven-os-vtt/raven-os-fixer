/** Merchants and contacts (0.7.0): the rules, then the real executor and store on the simulated Foundry. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { world, MOD, RIFLE } from './sim/world.mjs';
import { searchHours, fixerSourcingHours, contactHours, askSaves } from '../scripts/core/hours.js';
import { STARTERS, SIZES, TRADES, MERCHANT_LEVELS, shelfOf, tradeOf, readMerchant, bargains, levelLabel, weekOf, WEEK_SECONDS, contactId, contactsFrom, knows, pendingOf, takenBefore, ordersHold } from '../scripts/core/merchants.js';
import { readSource } from '../scripts/core/source.js';
import { foldOrder, fulfilRev, forPlayer, npcTotal } from '../scripts/core/orders.js';
import { supplierPays } from '../scripts/core/settlement.js';
import { dealOf } from '../scripts/core/haggle.js';

/** A catalogue about the size of the real one: guns, ammunition, armor and so on at all prices. */
const PRICES = [10, 20, 50, 100, 100, 500, 500, 1000, 5000];
const goods = (type, n) => Array.from({ length: n }, (_, i) => ({ uuid: `Compendium.sim.gear.Item.${type}${i}`, name: `${type} ${i}`, type, price: PRICES[i % PRICES.length] }));
const CATALOGUE = [...goods('weapon', 180), ...goods('ammo', 130), ...goods('armor', 90), ...goods('clothing', 85), ...goods('gear', 240), ...goods('cyberware', 90), ...goods('drug', 40), ...goods('cyberdeck', 12), ...goods('program', 60)];
const M = (id) => STARTERS.find((m) => m.id === id), TACKS = M('rfxBrassTacks');

/* ---------------- the rules ---------------- */
test('hours: groups of five, the longest first; a shelf needs no search; asking around halves one group', () => {
  const s = (qty, o) => searchHours([{ category: 'expensive', qty }], o);
  assert.deepEqual([1, 5, 6, 10, 13].map((q) => s(q)), [4, 4, 8, 8, 12]); assert.deepEqual([1, 5, 6, 13].map((q) => s(q, { ask: true })), [2, 2, 6, 10]);
  const mixed = (beers) => searchHours([{ category: 'cheap', qty: beers }, { category: 'premium', qty: 2 }, { category: 'expensive', qty: 5 }, { category: 'premium', qty: 1 }]);
  assert.deepEqual([mixed(2), mixed(6)], [6, 6.5]); // the worked example: five rifles, two pistols, a Light Armorjack and beer
  const h = (c, source) => fixerSourcingHours(c, { source });
  assert.deepEqual(['costly', 'premium', 'expensive'].map((c) => [h(c, 'open'), h(c, 'ask'), h(c, 'shelf')]), [[2, 1.5, 1], [3, 2, 1], [5, 3, 1]]);
  assert.equal(fixerSourcingHours('expensive', { source: 'shelf', qty: 13, delivery: false }), 0.5); assert.equal(contactHours(), 8);
  assert.deepEqual(['everyday', 'costly'].map((c) => askSaves(c)), [false, true]); assert.throws(() => s(0));
});
test('the ten starters: two in every trade, sound, and with approved levels', () => {
  assert.deepEqual(Object.keys(TRADES).map((t) => STARTERS.filter((m) => m.trade === t).length), [2, 2, 2, 2, 2]); assert.equal(new Set(STARTERS.map((m) => m.id)).size, 10);
  for (const m of STARTERS) assert.deepEqual(readMerchant(m), { ...m }); assert.deepEqual(Object.values(MERCHANT_LEVELS).map((l) => l.base), [6, 8, 10, 12, 13, 14, 16]);
  assert.deepEqual([bargains(TACKS), bargains({ ...TACKS, fixerRank: 4 }), levelLabel({ ...TACKS, fixerRank: 4 })], [16, 20, 'Specialist dealer, Fixer rank 4']);
  assert.deepEqual([readMerchant({ id: 'x', name: ' ', trade: 'gear' }), readMerchant({ id: 'a.b', name: 'X', trade: 'gear' }), readMerchant({ id: 'x', name: 'X', trade: 'cars' })], [null, null, null]);
});
test('trades: upgrades go with what they upgrade; HQ rooms and vehicle parts are nobody\'s', () => {
  const up = (upgradeFor) => tradeOf({ type: 'itemUpgrade', upgradeFor }); assert.deepEqual([up('weapon'), up('cyberdeck'), up('clothing'), up('gear'), up('vehicle'), up(null)], ['weapons', 'net', 'armor', null, null, null]);
  assert.equal(tradeOf({ type: 'vehicle', unsupported: 'no' }), null);
});
test('shelves over 200 weeks: sizes in range, staples stay, at most the agreed rare pieces, one of each, nothing twice', () => {
  for (const m of STARTERS) {
    const size = SIZES[m.size]; let staples = null; const seen = new Set();
    for (let week = 400; week < 600; week++) {
      const s = shelfOf(m, week, CATALOGUE), of = (k) => s.filter((l) => l.kind === k), ids = of('staple').map((l) => `${l.uuid}:${l.qty}`).join();
      assert.ok(s.length >= size.lines[0] && s.length <= size.lines[1], `${m.name}: ${s.length}`); assert.equal(new Set(s.map((l) => l.uuid)).size, s.length);
      assert.ok(of('rare').length >= size.rare[0] && of('rare').length <= size.rare[1]); assert.ok(of('rare').every((l) => l.qty === 1 && l.price > 100 && l.price <= size.rareCap));
      assert.ok([...of('staple'), ...of('weekly')].every((l) => l.price <= 100 && l.qty >= 2 && l.qty <= 10)); assert.ok(s.every((l) => tradeOf(l) === m.trade));
      staples ??= ids; assert.equal(ids, staples); of('weekly').forEach((l) => seen.add(l.uuid));
    }
    if (m.size !== 'street') assert.ok(seen.size > 20, `${m.name} changes with the weeks`);
  }
  assert.deepEqual(new Set(shelfOf(TACKS, 1, CATALOGUE).filter((l) => l.kind === 'staple').map((l) => l.type)), new Set(['weapon', 'ammo']));
});
test('the same shelf whatever order the catalogue is in, and one more product moves at most one line of a kind', () => {
  const ids = (l) => l.map((x) => `${x.uuid}:${x.qty}`).sort(), a = ids(shelfOf(TACKS, 77, CATALOGUE)); assert.deepEqual(ids(shelfOf(TACKS, 77, [...CATALOGUE].reverse())), a);
  const b = ids(shelfOf(TACKS, 77, [...CATALOGUE, { uuid: 'new', name: 'New', type: 'weapon', price: 50 }])); assert.ok(a.filter((x) => !b.includes(x)).length <= 2);
});
test('not on a shelf: packs players cannot open, blocked or restricted items, goods without a price; an empty catalogue gives an empty shelf', () => {
  const only = (p, overrides) => shelfOf(TACKS, 5, [p], { overrides }).length, gun = { uuid: 'g', name: 'Gun', type: 'weapon', price: 50 };
  assert.equal(only(gun), 1); assert.deepEqual([only({ ...gun, open: false }), only({ ...gun, price: undefined }), only({ ...gun, price: 0 }), only(gun, [{ scope: 'item', key: 'g', status: 'restricted' }]), only(gun, [{ scope: 'item', key: 'g', status: 'disabled' }])], [0, 0, 0, 0, 0]);
  assert.deepEqual(shelfOf(TACKS, 5, []), []);
});
test('weeks: seven days of campaign time, also before the calendar starts', () => assert.deepEqual([0, WEEK_SECONDS - 1, WEEK_SECONDS, -1, undefined].map(weekOf), [0, 0, 1, -1, 0]));
test('a source is read strictly; anything else is an ordinary search', () => {
  assert.deepEqual(readSource({ kind: 'shelf', merchantId: 'm', week: 3 }), { kind: 'shelf', merchantId: 'm', week: 3 });
  for (const bad of [undefined, 'abstract', { kind: 'shelf' }, { kind: 'shelf', merchantId: 'm' }, { kind: 'free', merchantId: 'm', week: 1 }]) assert.equal(readSource(bad).kind, 'open');
});
test('the deal stays with whoever he haggled with', () => {
  const o = (haggled, bought, deal = 'off') => ({ deal, line: { qty: 5 }, haggle: { buy: { won: true, rank: 6, merchantId: haggled } }, source: bought && { kind: 'shelf', merchantId: bought, week: 1 } });
  assert.deepEqual([supplierPays(o('a', 'a'), 100), supplierPays(o('a', 'b'), 100), supplierPays(o('a', null), 100), supplierPays(o(null, 'a'), 100), supplierPays(o(null, null), 100)], [450, 500, 500, 500, 450]);
  assert.deepEqual([dealOf(o('a', 'a', 'extra')), dealOf(o('a', 'b', 'extra'))], ['extra', 'off']);
});
test('contacts: only the right author counts, a preview never becomes the real thing, a grant ends the wait', () => {
  const id = contactId('A', 'm'), e = (type, x = {}) => ({ type, orderId: id, role: type === 'contact' ? 'fixer' : 'executor', fixerActorId: 'A', merchantId: 'm', author: 'u', time: 1, ...x }), one = (...l) => contactsFrom(l)[0];
  assert.equal(knows(one(e('contact', { live: true })), true), false); assert.equal(pendingOf([one(e('contact', { live: true }))]).length, 1);
  assert.deepEqual([knows(one(e('met', { live: false })), true), knows(one(e('met', { live: false })), false), knows(one(e('met', { live: true })), false), knows(one(e('grant')), true)], [false, true, true, true]);
  assert.equal(pendingOf([one(e('contact', { live: true }), e('grant'))]).length, 0);
  assert.equal(contactsFrom([e('grant', { role: 'fixer' }), e('met', { edited: true }), e('met', { orderId: 'other' })]).length, 0);
});

/* ---------------- on the simulated Foundry ---------------- */
const setup = async (o = {}) => { const w = await world({ buyer: 20000, fixer: 20000, days: 5, products: CATALOGUE, ...o }); w.tacks = TACKS; w.week = w.gm.merchants.campaignWeek(); return w; };
const run = async (w, c = w.gm) => { await c.executor.reconcile(); await w.settle(); };
const spent = (w, days = 5) => days * 8 - w.daysOf('IVARS') * 8 - w.bank('IVARS');
const know = async (w, m = TACKS) => { await w.gm.merchants.grantContact('IVARS', m.id); await w.settle(); };
/** A line on this week's shelf that fits, as a product. */
const line = async (w, fits = (l) => l.kind === 'rare' && l.type === 'weapon' && l.price === 500, m = TACKS) => { for (let week = w.week; ; week++) { const l = (await w.gm.merchants.shelf(m, week)).find(fits); if (l) { if (week !== w.week) await setWeek(w, week); return l; } } };
const setWeek = async (w, week) => { await w.gm.send({ op: 'world', key: 'time', value: week * WEEK_SECONDS + 60 }); await w.settle(); w.week = week; };
const send = async (w, id, source, x = {}) => { const o = w.order(id); await w.steven.store.append('fulfil', id, { total: x.total ?? o.authorizedTotal, rev: fulfilRev(o), source, ...x }, fulfilRev(o)); await w.settle(); };
const from = (w, kind = 'shelf', m = TACKS) => ({ kind, merchantId: m.id, week: w.week });

test('making a contact: 8 hours, once, with two GM clients; two trades are two contacts', async () => {
  const w = await setup(); const gm2 = await w.join('gm2');
  const m = await w.steven.merchants.lookFor('IVARS', 'weapons', true); await w.settle(); assert.equal(m.trade, 'weapons'); assert.equal(w.gm.executor.hasOpenWork(), true);
  await Promise.all([run(w), run(w, gm2)]); await run(w); assert.equal(spent(w), 8); assert.equal(w.gm.executor.hasOpenWork(), false);
  const c = w.steven.merchants.contacts().find((x) => x.merchantId === m.id); assert.equal(knows(c, true), true); assert.deepEqual([w.eb('IVARS'), w.gm.store.allOrders().length], [20000, 0]);
  const m2 = await w.steven.merchants.lookFor('IVARS', 'weapons', true); assert.notEqual(m2.id, m.id); await w.settle(); await assert.rejects(w.steven.merchants.lookFor('IVARS', 'weapons', true), /nobody new/);
  await run(w); assert.equal(spent(w), 16); w.close();
});
test('the GM\'s browser dies while the hours are charged: another one finishes it, no second charge', async () => {
  const w = await setup(); const gm2 = await w.join('gm2'); await w.steven.merchants.lookFor('IVARS', 'net', true); await w.settle();
  const nap = w.gm.hold((op) => op.op === 'updateActors'); void w.gm.executor.reconcile(); await nap.arrived; w.gm.close(); nap.release(); await w.takeOver(gm2); await run(w, gm2); assert.equal(spent(w), 8); assert.equal(pendingOf(gm2.merchants.contacts()).length, 0); w.close();
  const v = await setup(); const g2 = await v.join('gm2'); await v.steven.merchants.lookFor('IVARS', 'net', true); await v.settle();
  const n2 = v.gm.hold((op) => op.op === 'createPage' && op.data.flags[MOD].evt?.type === 'met'); void v.gm.executor.reconcile(); await n2.arrived; v.gm.close(); n2.release(); await v.takeOver(g2); await run(v, g2);
  assert.equal(spent(v), 8); assert.equal(knows(g2.merchants.contacts()[0], true), true); v.close();
});
test('too few hours: it waits and moves nothing, can be called off, or finishes when days come', async () => {
  const w = await setup({ days: 0 }); const m = await w.steven.merchants.lookFor('IVARS', 'gear', true); await w.settle(); await run(w); assert.equal(spent(w, 0), 0); const [p] = pendingOf(w.steven.merchants.contacts());
  await w.steven.merchants.callOff(p.id, true); await w.settle(); assert.equal(pendingOf(w.gm.merchants.contacts()).length, 0);
  await w.steven.store.append('contact', p.id, { fixerActorId: 'IVARS', merchantId: m.id, live: true }, 1); await w.settle(); await w.gm.send({ op: 'crewSet', actor: 'IVARS', data: { ...w.s.world.crew.IVARS, events: [{ id: 'x', actorId: 'IVARS', kind: 'award', days: 2 }] } });
  await run(w); assert.equal(spent(w, 2), 8); await assert.rejects(w.steven.merchants.callOff(p.id, true), /settled already/); w.close();
});
test('granted by the GM: no hours, also while he is still looking; taking it back; players cannot grant', async () => {
  const w = await setup({ days: 0 }); const m = await w.steven.merchants.lookFor('IVARS', 'weapons', true); await w.settle(); await w.gm.merchants.grantContact('IVARS', m.id); await w.settle(); await run(w);
  assert.equal(knows(w.gm.merchants.contacts()[0], true), true); assert.equal(w.bank('IVARS'), 0); await assert.rejects(w.steven.merchants.grantContact('IVARS', m.id), /Only a GM/); await assert.rejects(w.gm.merchants.grantContact('RONIN', m.id), /Only a Fixer/);
  await w.gm.merchants.grantContact('IVARS', m.id, false); await w.settle(); assert.equal(knows(w.gm.merchants.contacts()[0], true), false); await w.gm.merchants.grantContact('IVARS', m.id); await w.settle(); assert.equal(knows(w.gm.merchants.contacts()[0], true), true); w.close();
});
test('a preview contact costs nothing and is not one for a live order; with downtime switched off a real one is free', async () => {
  const w = await setup(); const l = await line(w); await w.steven.store.append('contact', contactId('IVARS', TACKS.id), { fixerActorId: 'IVARS', merchantId: TACKS.id, live: false }, 0); await w.settle(); await run(w); assert.equal(spent(w), 0); assert.equal(knows(w.gm.merchants.contacts()[0], false), true);
  await w.request('o1', l); await send(w, 'o1', from(w)); await run(w); assert.equal(w.order('o1').state, 'requested'); assert.match(w.order('o1').returned.reason, /not a contact/); w.close();
  const v = await setup(); await v.gm.send({ op: 'setting', key: 'downtimeMode', value: 'off' }); const m = await v.steven.merchants.lookFor('IVARS', 'net', true); await v.settle(); await run(v); assert.equal(spent(v), 0); assert.equal(knows(v.gm.merchants.contacts().find((c) => c.merchantId === m.id), true), true); v.close();
});
test('from the shelf: one hour for a 500eb piece, sold once, gone for everyone; a crew customer hears nothing of it', async () => {
  const w = await setup(); await know(w); const l = await line(w); await w.request('o1', l); await send(w, 'o1', from(w)); await run(w); await run(w);
  assert.equal(w.order('o1').state, 'delivered'); assert.deepEqual([spent(w), w.items('RONIN', 'o1'), w.eb('RONIN'), w.eb('IVARS')], [1, 1, 19500, 20000]);
  const seen = JSON.stringify(w.peon.store.visibleOrders()); assert.ok(!seen.includes(TACKS.id) && !seen.includes('Brass')); assert.equal(w.steven.store.visibleOrders()[0].source.merchantId, TACKS.id);
  await w.request('o2', l); await send(w, 'o2', from(w)); await run(w); const o = w.order('o2'); assert.deepEqual([o.state, o.returned.reason], ['requested', 'Brass Tacks is sold out. Someone else was faster.']); assert.equal(spent(w), 1);
  assert.equal(w.peon.store.visibleOrders().find((x) => x.id === 'o2').returned, null);
  await send(w, 'o2', undefined); await run(w); await run(w); assert.equal(w.order('o2').state, 'delivered'); assert.equal(spent(w), 6); w.close();
});
test('two wanted, one there: not from the shelf, and nothing is split', async () => { const w = await setup(); await know(w); const l = await line(w); await w.request('o1', l, 1000); await send(w, 'o1', from(w)); await run(w); assert.equal(w.order('o1').state, 'requested'); assert.match(w.order('o1').returned.reason, /only 1 left/); assert.equal(spent(w), 0); w.close(); });
test('the last unit, two orders, two GM clients at once: the earlier click gets it, the other goes back', async () => {
  for (const flip of [false, true]) { const w = await setup({ latency: () => 3 }); const gm2 = await w.join('gm2'); await know(w); const l = await line(w); await w.request('o1', l); await w.request('o2', l); const [a, b] = flip ? ['o2', 'o1'] : ['o1', 'o2']; await send(w, a, from(w)); await send(w, b, from(w));
    await Promise.all([w.gm.executor.reconcile(), gm2.executor.reconcile()]); await w.settle(); await run(w); assert.deepEqual([w.order(a).state, w.order(b).state], ['delivered', 'requested']); assert.equal(spent(w), 1); w.close(); }
});
test('an order that waits for money keeps its piece; turning it down frees it', async () => {
  const w = await setup({ fixer: 100 }); await know(w); const l = await line(w); await w.request('o1', l); await w.request('o2', l); await send(w, 'o1', from(w)); await run(w); assert.equal(w.order('o1').waiting.kind, 'funds-fixer');
  await send(w, 'o2', from(w)); await run(w); assert.equal(w.order('o2').state, 'requested'); await w.steven.store.append('refuse', 'o1', {}); await w.settle(); await w.gm.game.actors.get('IVARS').update({ 'system.wealth.value': 5000 });
  await send(w, 'o2', from(w)); await run(w); await run(w); assert.equal(w.order('o2').state, 'delivered'); w.close();
});
test('a refund puts the unit back; dying and taking over does not sell it twice', async () => {
  const w = await setup(); const gm2 = await w.join('gm2'); await know(w); const l = await line(w); await w.request('o1', l); await send(w, 'o1', from(w)); w.gm.executor.testing.failAfter = 'wallet'; await run(w); await w.gm.executor.gmReview('o1'); await w.wait(80);
  await w.request('o2', l); await send(w, 'o2', from(w)); await run(w, gm2); assert.equal(w.order('o2').state, 'requested'); await w.gm.executor.gmResolve('o1', 'refund'); await run(w); assert.equal(w.order('o1').state, 'refunded');
  await send(w, 'o2', from(w)); w.gm.executor.testing.failAfter = 'time'; await w.gm.executor.reconcile(); w.gm.close(); await w.wait(90); await w.takeOver(gm2); await run(w, gm2); assert.equal(w.order('o2', gm2).state, 'delivered'); assert.deepEqual([w.items('RONIN', 'o1'), w.items('RONIN', 'o2'), spent(w)], [0, 1, 1]); w.close();
});
test('a new week: sold staples are back, and an order sent last week still counts against last week', async () => {
  const w = await setup(); await know(w); const l = await line(w, (x) => x.kind === 'staple' && x.price === 50 && x.type === 'weapon'); await w.request('o1', l, 50 * l.qty); await send(w, 'o1', from(w)); await run(w); await run(w); assert.equal(w.order('o1').state, 'delivered');
  await w.request('o2', l); await send(w, 'o2', from(w)); await run(w); assert.match(w.order('o2').returned.reason, /sold out/); await setWeek(w, w.week + 1); await send(w, 'o2', from(w)); await run(w); await run(w); assert.equal(w.order('o2').state, 'delivered');
  await setWeek(w, w.week - 1); await w.request('o3', l); await send(w, 'o3', from(w)); await run(w); assert.match(w.order('o3').returned.reason, /sold out/); w.close(); // turning the date back does not refill it
});
test('asking around: 3h for one 500eb rifle, once a week for each merchant and Fixer, again next week', async () => {
  const w = await setup(); await know(w); await w.request('o1'); await send(w, 'o1', from(w, 'ask')); await run(w); await run(w); assert.equal(w.order('o1').state, 'delivered'); assert.equal(spent(w), 3);
  await w.request('o2'); await send(w, 'o2', from(w, 'ask')); await run(w); assert.match(w.order('o2').returned.reason, /already asked around/); assert.equal(spent(w), 3);
  const other = M('rfxSwitchback'); await know(w, other); await send(w, 'o2', from(w, 'ask', other)); await run(w); await run(w); assert.equal(w.order('o2').state, 'delivered'); assert.equal(spent(w), 6);
  await setWeek(w, w.week + 1); await w.request('o3', RIFLE, 3000); await send(w, 'o3', from(w, 'ask')); await run(w); await run(w); assert.equal(w.order('o3').state, 'delivered'); assert.equal(spent(w), 13); w.close(); // six: 2 + 4 + 1
});
test('two favours sent in the same moment: one goes through', async () => { const w = await setup(); await know(w); await w.request('o1'); await w.request('o2'); await send(w, 'o1', from(w, 'ask')); await send(w, 'o2', from(w, 'ask')); await run(w); await run(w); assert.deepEqual([w.order('o1').state, w.order('o2').state, spent(w)], ['delivered', 'requested', 3]); w.close(); });
test('one Fixer using his favour leaves the other Fixer\'s alone', () => { const o = (id, who) => ({ id, live: true, state: 'ready', fixerActorId: who, sourcedAt: 1, line: { qty: 1, uuid: 'x' }, source: { kind: 'ask', merchantId: 'm', week: 1 } }); assert.ok(ordersHold(o('a', 'IVARS'))); assert.equal(takenBefore(o('a', 'IVARS'), [o('b', 'NEON')]), 0); });
test('outside the trade, a cheap search, a merchant who is gone: back to the Fixer', async () => {
  const w = await setup(); await know(w); const say = async (id, p, s) => { await w.request(id, p); await send(w, id, s); await run(w); return w.order(id).returned?.reason; };
  assert.match(await say('a', CATALOGUE.find((p) => p.type === 'armor' && p.price === 500), from(w, 'ask')), /doesn't deal in this/); assert.match(await say('b', CATALOGUE.find((p) => p.type === 'ammo' && p.price === 10), from(w, 'ask')), /search is short/); assert.match(await say('c', RIFLE, { kind: 'ask', merchantId: 'nobody', week: w.week }), /not in business/); assert.equal(spent(w), 0); w.close();
});
test('walk away after a won Haggle: list price elsewhere, half an hour gone; stay: the merchant\'s price', async () => {
  for (const [stay, paid, hours] of [[true, 450, 1.5], [false, 500, 5.5]]) { const w = await setup(); await know(w); const l = await line(w); await w.request('o1', l); await w.steven.store.append('haggle', 'o1', { side: 'buy', mine: 30, theirs: 10, rank: 6, opponent: TACKS.name, merchantId: TACKS.id }, 1); await w.settle();
    await send(w, 'o1', stay ? from(w) : undefined); await run(w); await run(w); assert.equal(w.order('o1').state, 'delivered'); assert.deepEqual([w.eb('IVARS'), spent(w)], [20000 + 500 - paid, hours]); assert.equal(w.peon.store.visibleOrders()[0].haggle.buy, null); w.close(); }
});
test('an NPC job from the shelf: collected in half an hour; sold out, it is his job again and can be sent once more', async () => {
  const w = await setup(); await know(w); const l = await line(w); const post = async (id) => { await w.gm.store.append('npcoffer', id, { fixerActorId: 'IVARS', fixerUserId: 'steven', routeId: 'fixer:IVARS', npc: { name: 'Rourke', handoff: 'either', bonus: 50, condition: true, notes: 'x', opponent: { label: 'Regular', base: 10 } }, line: { uuid: l.uuid, name: l.name, img: '', type: l.type, unitPrice: 500, qty: 1, unitSize: 1 }, total: 600, delivery: { kind: 'npc' }, live: true }); await w.settle(); await w.steven.store.append('take', id, {}); await w.settle(); };
  const go = (id, source, met = false) => send(w, id, source, { total: npcTotal(w.order(id), 'collection', met), handoff: 'collection', met });
  await post('n1'); await post('n2'); await go('n1', from(w)); await run(w); await run(w); assert.equal(w.order('n1').state, 'delivered'); assert.deepEqual([w.eb('IVARS'), spent(w)], [20100, 0.5]);
  await go('n2', from(w), true); await run(w); let o = w.order('n2'); assert.deepEqual([o.state, o.handoff, o.met, o.charge, o.returns], ['accepted', null, false, null, 1]); await go('n2', undefined, true); await run(w); await run(w); o = w.order('n2'); assert.equal(o.state, 'delivered'); assert.deepEqual([w.eb('IVARS'), spent(w)], [20250, 5]); w.close();
});
test('a restricted item: the source survives the wait for the GM\'s approval', async () => {
  const w = await setup(); await know(w); await w.request('o1'); await w.gm.send({ op: 'setting', key: 'overrides', value: [{ scope: 'item', key: RIFLE.uuid, status: 'restricted' }] }); await run(w); assert.equal(w.order('o1').state, 'approval');
  await send(w, 'o1', from(w, 'ask')); assert.equal(w.order('o1').source.kind, 'ask'); assert.equal(ordersHold(w.order('o1')), true); await w.gm.executor.gmDecide(w.order('o1'), 'approve'); await w.settle(); await run(w); await run(w); assert.equal(w.order('o1').state, 'delivered'); assert.equal(spent(w), 3); w.close();
});
test('the fulfil record is removed after the settlement began: the source is known from the claim', async () => {
  const w = await setup(); await know(w); const l = await line(w); await w.request('o1', l); await send(w, 'o1', from(w)); w.gm.executor.testing.failAfter = 'wallet'; await run(w); await w.steven.store.outboxOf('steven').pages.find((p) => p.flags[MOD].evt?.type === 'fulfil').delete(); await w.settle(); assert.equal(w.order('o1').source?.merchantId, TACKS.id); assert.equal(ordersHold(w.order('o1')), true); w.close();
});
test('a preview takes nothing off the shelf', async () => {
  const w = await setup(); await know(w); const l = await line(w); await w.gm.send({ op: 'setting', key: 'liveMode', value: false });
  await w.peon.store.append('request', 'p1', { customerActorId: 'RONIN', fixerActorId: 'IVARS', fixerUserId: 'steven', routeId: 'fixer:IVARS', line: { uuid: l.uuid, name: l.name, img: '', type: l.type, unitPrice: l.price, qty: 1, unitSize: 1 }, total: l.price, delivery: { kind: 'inventory' }, live: false }); await w.settle(); await send(w, 'p1', from(w)); await run(w); await run(w);
  assert.equal(w.order('p1').state, 'delivered'); assert.equal(w.order('p1').result.simulated, true); assert.equal(spent(w), 0); assert.equal(ordersHold(w.order('p1')), false); w.close();
});
test('the GM\'s list: the ten until something changes, then his; a retired merchant keeps old contacts and finds no new ones', async () => {
  const w = await setup(); assert.equal(w.steven.merchants.merchants().length, 10); await know(w); const l = await line(w);
  await w.gm.merchants.saveMerchant({ id: TACKS.id, retired: true, name: 'Tacks & Co' }); const m = await w.gm.merchants.saveMerchant({ name: 'Earl', trade: 'weapons', size: 'street', level: 'dealer', fixerRank: 4 }); await w.settle();
  assert.equal(w.steven.merchants.merchants().length, 11); assert.equal(bargains(w.steven.merchants.merchantById(m.id)), 17); assert.deepEqual(w.steven.merchants.strangers('IVARS', 'weapons', true).map((x) => x.name).sort(), ['Earl', 'Switchback']);
  await w.request('o1', l); await send(w, 'o1', from(w)); await run(w); await run(w); assert.equal(w.order('o1').state, 'delivered');
  await assert.rejects(w.gm.merchants.saveMerchant({ name: 'EARL', trade: 'gear' }), /already is/); await assert.rejects(w.gm.merchants.saveMerchant({ name: '', trade: 'gear' }), /needs a name/); await assert.rejects(w.steven.merchants.saveMerchant({ name: 'X', trade: 'gear' }), /Only a GM/); w.close();
});
test('orders from before merchants still settle as an ordinary search', async () => { const w = await setup(); await w.request('o1'); await w.steven.store.append('fulfil', 'o1', { total: 500, rev: 0, hours: 5, supplyRoute: 'abstract' }); await w.settle(); await run(w); await run(w); assert.equal(w.order('o1').state, 'delivered'); assert.equal(spent(w), 5); w.close(); });
test('random: shelves, favours, haggles, two GMs, dying clients. No unit is sold twice, money and hours add up', async () => {
  let seed = 23; const r = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; }; const ends = {};
  for (let i = 0; i < 40; i++) {
    const w = await setup({ latency: () => 1 + r(6) }), gm2 = await w.join('gm2'); await know(w); const l = await line(w), ids = ['a', 'b', 'c'], bg = []; let tries = 0;
    for (const id of ids) { await w.request(id, l); if (!r(3)) { await w.steven.store.append('haggle', id, { side: 'buy', mine: 10 + r(20), theirs: 20, rank: 6, opponent: 'x', merchantId: r(2) ? TACKS.id : null }, 1); await w.settle(); tries++; } }
    if (!r(2)) w.gm.executor.testing.failAfter = ['claim', 'time', 'wallet', 'item'][r(4)];
    for (const id of ids) { await send(w, id, [from(w), from(w), from(w, 'ask'), undefined][r(4)]); if (r(2)) bg.push(w.gm.executor.reconcile(), gm2.executor.reconcile()); }
    bg.push(w.gm.executor.reconcile().catch(() => {})); await Promise.all(bg); await w.settle(); for (let k = 0; k < 5; k++) await w.takeOver(gm2);
    const os = ids.map((id) => w.order(id, gm2)), done = os.filter((o) => o.state === 'delivered'), shelf = done.filter((o) => o.source.kind === 'shelf'), ask = done.filter((o) => o.source.kind === 'ask');
    assert.ok(os.every((o) => ['delivered', 'requested'].includes(o.state)), `run ${i}: ${os.map((o) => o.state)}`); assert.ok(shelf.length <= 1 && ask.length <= 1, `run ${i}`);
    const hours = shelf.length + ask.length * 3 + (done.length - shelf.length - ask.length) * 5 + tries * 0.5, saved = done.filter((o) => o.haggle.buy?.won && (o.haggle.buy.merchantId ?? null) === (o.source.merchantId ?? null)).length * 50;
    assert.deepEqual([spent(w), w.eb('IVARS'), w.eb('RONIN')], [hours, 20000 + saved, 20000 - done.length * 500], `run ${i}`); for (const o of os) assert.equal(w.items('RONIN', o.id), o.state === 'delivered' ? 1 : 0);
    for (const o of done) ends[o.source.kind] = (ends[o.source.kind] ?? 0) + 1; for (const o of os) if (o.returns) ends.returned = (ends.returned ?? 0) + 1; w.close();
  }
  assert.ok(ends.shelf > 15 && ends.ask > 5 && ends.open > 5 && ends.returned > 5, JSON.stringify(ends));
});

/* ---------------- 0.22.0: the extra one of a won Haggle comes off the same shelf; Trusted sells what is beyond his reach ---------------- */
import { takenBefore as before, unitsOff } from '../scripts/core/merchants.js';
const staple = (l) => l.kind === 'staple' && l.qty >= 7 && l.price <= 100 && l.type !== 'ammo';
/** A shelf with exactly `left` on it, and a won Haggle at that supplier for five. */
const nearly = async (left) => { const w = await setup(); await know(w); const m = STARTERS.find((x) => x.trade !== 'x' && x.id === TACKS.id), l = await line(w, staple, m); if (l.qty > left) { await w.request('o0', l, l.price * (l.qty - left)); await send(w, 'o0', from(w)); await run(w); await run(w); assert.equal(w.order('o0').state, 'delivered'); }
  await w.request('o1', l, l.price * 5); await w.steven.store.append('haggle', 'o1', { side: 'buy', mine: 30, theirs: 10, rank: 6, merchantId: TACKS.id }, 1); await w.settle(); await run(w); return { w, l }; };
test('five and one free from a shelf of five: not possible, the win stays, and 10% off goes through without a new roll', async () => {
  const { w, l } = await nearly(5), was = spent(w); await send(w, 'o1', from(w), { deal: 'extra' }); await run(w); assert.equal(w.order('o1').state, 'requested'); assert.match(w.order('o1').returned.reason, /only 5 left: enough for this job, not for the extra one.*still counts/); assert.equal(spent(w), was);
  assert.equal(w.order('o1').haggle.buy.won, true); assert.ok(!w.gm.orders.actionsFor(w.order('o1'), { userId: 'steven' }).includes('haggle-buy'), 'one attempt'); const eb = w.eb('IVARS');
  await send(w, 'o1', from(w), { deal: 'off' }); await run(w); await run(w); assert.equal(w.order('o1').state, 'delivered'); assert.equal(w.eb('IVARS') - eb, l.price * 5 / 10); w.close();
});
/** The same on the deal track: sourced, and the Fixer stands in front of the dealer or has the goods. */
const act = async (w, c, type, id, data = {}) => { await c.store.appendNext(type, id, { attempt: w.order(id).attempt, ...data }); await w.settle(); await run(w); await run(w); };
const close = async (w, id) => { await act(w, w.steven, 'give', id); await act(w, w.peon, 'receive', id, { total: w.order(id).charge, where: w.peon.goods.whereIs(w.order(id)).at }); };
const five = async (w, id, l) => { await w.request(id, l, l.price * 5); await w.steven.store.append('haggle', id, { side: 'buy', mine: 30, theirs: 10, rank: 6, merchantId: TACKS.id }, 1); await w.settle(); await run(w); };
test('six there: five and one leave it empty for everybody, and taken back all six are there again', async () => {
  const w = await setup({ handOff: true }); await know(w); const l = await line(w, staple), extra = l.qty - 6; if (extra) { await w.request('o0', l, l.price * extra); await send(w, 'o0', from(w)); await run(w); } await five(w, 'o1', l);
  await send(w, 'o1', from(w), { deal: 'extra' }); await run(w); await close(w, 'o1'); assert.deepEqual([w.order('o1').state, w.order('o1').steps.extra, unitsOff(w.order('o1'))], ['delivered', true, 6]);
  await w.request('o2', l, l.price); await send(w, 'o2', from(w)); await run(w); assert.match(w.order('o2').returned.reason, /sold out/);
  await w.gm.executor.gmUndo('o1'); await w.settle(); await run(w); await run(w); assert.equal(w.order('o1').state, 'refunded'); await w.request('o3', l, l.price * 6); await send(w, 'o3', from(w)); await run(w); assert.equal(w.order('o3').state, 'settling', 'all six'); w.close();
});
test('the free one is picked at the dealer, but somebody took it meanwhile: nothing is paid, and the money off goes through on the same win', async () => {
  const w = await setup({ handOff: true }); await know(w); const p = CATALOGUE.find((x) => x.type === 'weapon' && x.price === 500); await w.gm.merchants.setStock(TACKS.id, p.uuid, 6); await w.settle(); const l = (await w.gm.merchants.shelf(w.gm.merchants.merchantById(TACKS.id), w.week)).find((x) => x.uuid === p.uuid); assert.equal(l.qty, 6);
  await five(w, 'o1', l); await send(w, 'o1', from(w)); await run(w); assert.equal(w.order('o1').paused.kind, 'found'); await w.request('o2', l, l.price); await send(w, 'o2', from(w)); await run(w); assert.equal(w.order('o2').state, 'settling', 'the sixth is sold to someone else'); const eb = w.eb('IVARS');
  await act(w, w.steven, 'buy', 'o1', { total: l.price * 5, deal: 'extra' }); assert.deepEqual([w.eb('IVARS'), w.order('o1').buy, w.order('o1').deal, w.order('o1').noExtra, w.order('o1').paused.kind], [eb, null, 'off', true, 'found']); assert.equal(w.peon.store.visibleOrders().find((o) => o.id === 'o1').noExtra, false);
  await act(w, w.steven, 'buy', 'o1', { total: l.price * 4.5, deal: 'off' }); assert.equal(eb - w.eb('IVARS'), l.price * 4.5); await close(w, 'o1'); assert.deepEqual([w.order('o1').state, !!w.order('o1').steps.extra, w.order('o1').haggle.buy.won], ['delivered', false, true]); w.close();
});
test('the count itself: a deal still going counts its extra one, one that ended before he got it does not', () => {
  const o = (id, x = {}) => ({ id, state: 'settling', live: true, fixerActorId: 'IVARS', deal: 'extra', line: { uuid: 'u', qty: 5 }, haggle: { buy: { won: true, rank: 6, merchantId: 'm' } }, source: { kind: 'shelf', merchantId: 'm', week: 1 }, sourcedAt: 1, steps: {}, ...x });
  assert.deepEqual([unitsOff(o('a')), unitsOff(o('a', { deal: 'off' })), unitsOff(o('a', { state: 'ended' })), unitsOff(o('a', { state: 'ended', steps: { extra: true } }))], [6, 5, 5, 6]);
  assert.equal(before(o('b', { sourcedAt: 2 }), [o('a'), o('b', { sourcedAt: 2 })]), 6);
});
