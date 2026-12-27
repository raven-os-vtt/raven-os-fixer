/**
 * The Negotiation (0.18.0, Lawless's pass on 0.17.2): the price, both Haggles and the delivery are settled on one card,
 * before any sourcing hours are spent. The real window code on the simulated Foundry, without a screen.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { world, RIFLE, MOD } from './sim/world.mjs';
import { trackOf, dealerPrice } from '../scripts/core/deal.js';
import { contactHours, hoursLine } from '../scripts/core/hours.js';
import { searchPings } from '../scripts/core/pings.js';

const setup = (o = {}) => world({ buyer: 5000, fixer: 5000, days: 5, handOff: true, ...o }); // the deal track, as the campaign plays it
const run = async (w) => { await w.gm.executor.reconcile(); await w.settle(); };
const open = async (c, tab) => { const app = c.ui.openFixer({ tab }), ctx = await app._prepareContext(); return { app, ctx, act: async (name, dataset) => { await app.constructor.DEFAULT_OPTIONS.actions[name].call(app, null, { dataset: { action: name, ...dataset } }); return app.status; } }; };
const api = (c) => { c.ui.openFixer(); return globalThis[Object.keys(globalThis).filter((k) => k.startsWith('__rfx_')).find((k) => globalThis[k].game === c.game)].foundry.applications.api.DialogV2; };
const post = async (w, { handoff = 'either', total = 700, bonus = 0 } = {}) => { await w.gm.store.append('npcoffer', 'n', { fixerActorId: 'IVARS', fixerUserId: 'steven', routeId: 'fixer:IVARS', npc: { name: 'Rourke', handoff, bonus, condition: false, notes: '', opponent: { label: 'Regular', base: 10 } },
  line: { uuid: RIFLE.uuid, name: RIFLE.name, img: '', type: RIFLE.type, unitPrice: RIFLE.price, qty: 1, unitSize: 1 }, total, delivery: { kind: 'npc' }, live: true }); await w.settle(); };
const job = async (w, id = 'n') => (await open(w.steven, 'desk')).ctx.desk.todo.find((o) => o.id === id);

test('the track has a Negotiation step before Sourcing; a contact takes 8 work hours', async () => {
  const w = await setup(); await w.request('o1');
  assert.deepEqual(trackOf(w.order('o1')).map((s) => `${s.label}:${s.at}`), ['Ordered:done', 'Negotiation:now', 'Sourcing:', 'The dealer:', "Order's ready:", 'Paid:']);
  assert.equal(contactHours(), 8); w.close();
});

test('an NPC job on one card: both Haggles before he says yes, the way it is handed over, and one click that takes it and starts the sourcing', async () => {
  const w = await setup(); await post(w);
  let o = await job(w); assert.equal(o.label, 'Negotiation'); assert.equal(w.order('n').state, 'requested');
  assert.match(o.nego.client.text, /^Rourke pays 700eb for the goods$/); assert.match(o.nego.client.haggle.text, /^Haggle · 0\.5h/); assert.match(o.nego.dealer.haggle.text, /^Haggle with the dealer · 0\.5h/, 'also for goods above 100eb');
  assert.deepEqual(o.nego.ways.map((x) => x.kind).sort(), ['collection', 'delivery']); assert.equal(o.nego.ways.filter((x) => x.on).length, 1); assert.equal(o.nego.drop, 'Decline');
  assert.deepEqual([o.nego.sum.pay, o.nego.sum.cost, o.nego.sum.make, o.nego.sum.good], ['700eb', '500eb', '200eb', true]);
  const d = await open(w.steven, 'desk'); await d.act('way', { id: 'n', kind: 'collection' }); o = await job(w); assert.equal(o.nego.lock.handoff, 'collection'); assert.match(o.nego.lock.text, /^Lock it in · start sourcing · \d/);
  assert.match(await d.act('lock', { id: 'n', handoff: o.nego.lock.handoff, total: String(o.nego.lock.total) }), /^Assault Rifle ×1 for Rourke: 700eb\./); await w.settle();
  assert.deepEqual([w.order('n').handoff, w.order('n').charge], ['collection', 700], 'taken and sent with one click'); assert.equal((await job(w)), undefined, 'no longer waiting for him');
  await run(w); assert.equal(trackOf(w.order('n')).find((s) => s.id === 'negotiation').at, 'done'); w.close();
});

test('another delivery price for one job: it is in the total he locks in, and his standing rate stays', async () => {
  const w = await setup(); await post(w); const d = await open(w.steven, 'desk');
  api(w.steven).prompt = async () => ({ kind: 'flat', n: 80 });
  assert.match(await d.act('jobRate', { id: 'n' }), /For this job you charge 80eb to bring it/); let o = await job(w);
  assert.equal(o.nego.ways.find((x) => x.kind === 'delivery').label, 'You bring it · +80eb'); assert.deepEqual([o.nego.lock.handoff, o.nego.lock.total, o.nego.sum.pay], ['delivery', 780, '780eb']); assert.match(o.nego.rate.text, /^This job: 80eb/);
  await d.act('lock', { id: 'n', handoff: 'delivery', total: '780' }); await w.settle();
  assert.deepEqual([w.order('n').handoff, w.order('n').charge, w.order('n').fee?.total], ['delivery', 780, 80]); assert.equal(w.A('IVARS').flags[MOD]?.delivery, undefined, 'the standing rate was not touched');
  w.close();
});

test('the price the card showed is the price that is sent: a stale total sends nothing', async () => {
  const w = await setup(); await post(w); const d = await open(w.steven, 'desk');
  assert.match(await d.act('lock', { id: 'n', handoff: 'collection', total: '999' }), /The price changed a moment ago/); await w.settle(); assert.deepEqual([w.order('n').state, w.order('n').handoff ?? null], ['requested', null], 'not even taken'); w.close();
});

test('a crewmate\'s order: the dealer\'s Haggle is part of the Negotiation, also above 100eb, and there is none at the dealer', async () => {
  const w = await setup(); await w.request('o1');
  const o = await job(w, 'o1'); assert.equal(o.label, 'Negotiation'); assert.match(o.nego.client.text, /^Ronin pays up to 500eb, all in$/); assert.equal(o.nego.client.reprice, true); assert.equal(o.nego.ways, null);
  assert.match(o.nego.dealer.haggle.text, /^Haggle with the dealer/); assert.equal(o.nego.drop, 'Turn down'); assert.equal(o.nego.lock.handoff, null);
  await w.steven.store.append('haggle', 'o1', { side: 'buy', mine: 30, theirs: 5, rank: 6, opponent: 'Dealer', merchantId: null, hours: 0.5 }, 1); await w.settle(); assert.equal(w.order('o1').haggle.buy.won, true);
  const d = await open(w.steven, 'desk'); assert.match(await d.act('lock', { id: 'o1' }), /^Sourcing Assault Rifle for Ronin at 500eb/); await w.settle(); await run(w);
  const now = w.order('o1'), acts = w.steven.orders.actionsFor(now, { userId: 'steven' }); assert.ok(acts.includes('buy')); assert.ok(!acts.includes('haggle-buy'));
  assert.ok(dealerPrice(now) < 500, 'what he won in the Negotiation counts at the dealer'); w.close();
});

test('what one tab said is not carried to the next; the same tab keeps it', async () => {
  const w = await world(); const app = w.steven.ui.openFixer({ tab: 'desk' }); app.status = 'Turned down Kevlar.';
  w.steven.ui.openFixer({ tab: 'desk' }); assert.equal(app.status, 'Turned down Kevlar.'); w.steven.ui.openFixer({ tab: 'shop' }); assert.equal(app.status, ''); w.close();
});

test('the GM is told when a Fixer starts looking for a contact: once, and not for what was there already', () => {
  const who = { fixer: () => 'Ivars', merchant: (id) => (id === 'm1' ? { name: 'Brass Tacks', trade: 'weapons' } : null) }, p = (id, merchantId = 'm1') => ({ id, live: true, actorId: 'IVARS', merchantId });
  const first = searchPings(null, [p('a')], who); assert.deepEqual(first.pings, [], 'the first look only learns');
  const next = searchPings(first.keys, [p('a'), p('b'), p('c', 'gone')], who);
  assert.deepEqual(next.pings.map((x) => [x.kind, x.tab, x.orderId, x.text]), [['search', 'gm', 'search-b', 'Ivars is looking to make contact with Brass Tacks, in weapons. Step in if you like.'], ['search', 'gm', 'search-c', 'Ivars is looking to make contact with someone. Step in if you like.']]);
  assert.deepEqual(searchPings(next.keys, [p('a'), p('b'), p('c', 'gone')], who).pings, []);
});

test('work hours in words, for the one place that explains them', () => {
  assert.equal(hoursLine('Ivars', { kind: 'ok', days: 5, bank: 1.5, reserved: 0 }), '41.5 hours Ivars can spend: 5 downtime days (40 hours) and 1.5h left over from a day already started.');
  assert.equal(hoursLine('Ivars', { kind: 'off' }), 'Purchases cost no time in this world.'); assert.match(hoursLine('Ivars', { kind: 'none' }), /no Crew Tools downtime account yet/);
});

/* ---- asking an NPC for more once the goods are found (Lawless, 2026-12-27) ---- */
const atTheDealer = async (w) => { await post(w); const d = await open(w.steven, 'desk'); await d.act('lock', { id: 'n', handoff: 'collection', total: '700' }); await w.settle(); await run(w); assert.equal(w.order('n').paused.kind, 'found'); await w.gm.executor.gmAsk('n', 650); await w.settle(); return d; };
const ask = async (w, d, total) => { api(w.steven).prompt = async () => ({ total, reason: 'The port is closed.' }); const said = await d.act('reprice', { id: 'n' }); await w.settle(); return said; };
const can = (w, user) => w.gm.orders.actionsFor(w.order('n'), { userId: user, isGM: user === 'gm' });

test('the dealer wants more: an NPC can be asked for more, a GM says yes for them, and that is what is paid', async () => {
  const w = await setup(), d = await atTheDealer(w); assert.ok(can(w, 'steven').includes('revise')); assert.ok(!can(w, 'gm').includes('answer'));
  assert.match(await ask(w, d, 700), /Ask for more than the 700eb/); assert.equal(w.order('n').pending, null);
  await ask(w, d, 850); assert.deepEqual([w.order('n').pending.total, w.order('n').charge], [850, 700], 'the old price stands until there is an answer');
  assert.ok(!can(w, 'steven').includes('accept'), 'he cannot answer himself'); const g = await open(w.gm, 'gm'), row = g.ctx.queue.find((o) => o.id === 'n');
  assert.deepEqual(row.deal.first.filter((b) => b.action === 'answer').map((b) => b.text), ['Fine, 850eb', 'No, 700eb it is']);
  await g.act('answer', { id: 'n', go: 'yes' }); await w.settle(); assert.deepEqual([w.order('n').charge, w.order('n').pending, w.gm.orders.payParts(w.order('n'))], [850, null, { goods: 850, bonus: 0, fee: 0 }], 'it is for the goods, not a delivery');
  const before = w.eb('IVARS'); await d.act('buy', { id: 'n' }); await w.settle(); await run(w); assert.equal(w.eb('IVARS'), before - 650);
  await d.act('give', { id: 'n' }); await w.settle(); await run(w); await w.gm.executor.gmStand('n', 'npc'); await w.settle(); await run(w); await run(w);
  assert.deepEqual([w.order('n').state, w.eb('IVARS'), w.order('n').result.charge], ['delivered', before + 200, 850]); w.close();
});

test('the NPC says no: the old price stands; the Fixer cannot meet them while the question is open; two GMs answer once', async () => {
  const w = await setup(), d = await atTheDealer(w), gm2 = await w.join('gm2'); await d.act('buy', { id: 'n' }); await w.settle(); await run(w);
  await ask(w, d, 900); assert.ok(!can(w, 'steven').includes('give')); await w.gm.executor.gmAnswer('n', false); await w.settle();
  await assert.rejects(gm2.executor.gmAnswer('n', true), /asking for more/); assert.deepEqual([w.order('n').charge, w.order('n').refused.total, w.order('n').pending], [700, 900, null]); assert.ok(can(w, 'steven').includes('give')); w.close();
});

test('an old answer to a price that is no longer asked changes nothing, and a player cannot write one', async () => {
  const w = await setup(), d = await atTheDealer(w); await ask(w, d, 800); const old = w.order('n').pending.rev; await ask(w, d, 820);
  await w.gm.store.append('answer', 'n', { rev: old, total: 800, yes: true }, old); await w.settle(); assert.deepEqual([w.order('n').charge, w.order('n').pending.total], [700, 820]);
  await w.steven.store.append('answer', 'n', { rev: w.order('n').pending.rev, total: 820, yes: true }, 99).catch(() => {}); await w.settle(); assert.equal(w.order('n').charge, 700); w.close();
});

test('after a won Haggle the row says what the client pays now', async () => {
  const w = await setup(); await post(w); await w.steven.store.append('haggle', 'n', { side: 'sale', mine: 30, theirs: 5, rank: 6, opponent: 'Rourke', onOffer: true, hours: 0.5 }, 0); await w.settle();
  const o = await job(w); assert.deepEqual([o.total, o.charge], ['770eb', null]); assert.match(o.nego.client.said.text, /Won: 770eb for the goods/); w.close();
});
