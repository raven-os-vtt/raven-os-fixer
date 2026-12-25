/** 0.16.0: a Fixer's own delivery rate, and who gets what he haggled out of a gig. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { world, RIFLE, MOD } from './sim/world.mjs';
import * as orders from '../scripts/core/orders.js';
import { dealerPrice } from '../scripts/core/deal.js';
import { readRate, rateFee, rateText } from '../scripts/core/delivery.js';
import { foldGig, gigPays, gigPot, mostEach, splitText, gigActions, gigTasks, gigPing, gigShot } from '../scripts/core/gigs.js';
import { payLines } from '../scripts/foundry/payout.js';
import { spanText } from '../scripts/core/transit.js';
import { snapshot, pingFor } from '../scripts/core/pings.js';

const eb = (n) => `${n}eb`, setup = (o = {}) => world({ buyer: 5000, fixer: 5000, days: 5, handOff: true, ...o });
const run = async (w, c = w.gm) => { await c.executor.reconcile(); await w.settle(); };
const open = async (c, tab) => { const app = c.ui.openFixer({ tab }), ctx = await app._prepareContext(); return { app, ctx, act: async (name, dataset) => { await app.constructor.DEFAULT_OPTIONS.actions[name].call(app, null, { dataset: { action: name, ...dataset } }); return app.status; } }; };
const answer = (c, data) => { c.ui.openFixer(); const D = globalThis[Object.keys(globalThis).filter((k) => k.startsWith('__rfx_')).find((k) => globalThis[k].game === c.game)].foundry.applications.api.DialogV2; D.prompt = D.wait = async () => data; };

/* ---- the delivery rate ---- */
test('a rate: flat, a percentage, or nothing; nonsense is nothing', () => {
  assert.deepEqual([rateFee({ kind: 'flat', n: 50 }, 600), rateFee({ kind: 'pct', n: 15 }, 610), rateFee({ kind: 'none', n: 9 }, 600), rateFee(undefined, 600)], [50, 92, 0, 0]);
  for (const bad of [{ kind: 'pct', n: 101 }, { kind: 'pct', n: 0 }, { kind: 'flat', n: 1.5 }, { kind: 'flat', n: -5 }, { kind: 'x', n: 5 }, { kind: 'flat', n: 1e9 }]) assert.equal(readRate(bad).kind, 'none');
  assert.deepEqual([rateText({ kind: 'pct', n: 10 }, eb), rateText(null, eb), rateText({ kind: 'flat', n: 5 }, eb)], ['10% of the payment', 'nothing extra', '5eb']); assert.deepEqual([24, 168, 336, 720, 84].map(spanText), ['a day', 'a week', '2 weeks', '30 days', '3.5 days']);
});
const post = async (w, npc = {}, total = 600) => { await w.gm.store.append('npcoffer', 'n1', { fixerActorId: 'IVARS', fixerUserId: 'steven', routeId: 'fixer:IVARS', line: { uuid: RIFLE.uuid, name: RIFLE.name, img: '', type: RIFLE.type, unitPrice: 500, qty: 1, unitSize: 1 }, total, live: true, npc: { name: 'Rourke', handoff: 'either', bonus: 0, notes: '', ...npc } }); await w.settle(); await w.steven.store.append('take', 'n1', {}); await w.settle(); };
const rate = async (w, kind, n) => { answer(w.steven, { kind, n }); const s = await (await open(w.steven, 'desk')).act('rate', { id: 'IVARS' }); await w.settle(); return s; };
const say = async (w, type, data = {}) => { await w.steven.store.appendNext(type, 'n1', { attempt: w.order('n1').attempt, ...data }); await w.settle(); await run(w); };
const toClient = async (w) => { await run(w); await say(w, 'buy', { total: dealerPrice(w.order('n1')), deal: 'off' }); };
const lines = (w) => w.A('IVARS').system.wealth.transactions.map((t) => t[1] ?? t[0]);
const row = async (w) => { const { ctx } = await open(w.steven, 'desk'); return ctx.desk.todo.find((o) => o.id === 'n1'); };

test('the Fixer sets his rate; it shows on the desk and on the job, only for a delivery', async () => {
  const w = await setup(); assert.equal((await open(w.steven, 'desk')).ctx.rates[0].text, 'nothing extra'); assert.match(await rate(w, 'pct', 10), /You charge 10% of the payment/); assert.deepEqual(w.A('IVARS').flags[MOD].delivery, { kind: 'pct', n: 10 });
  await post(w); const v = await row(w); assert.deepEqual(v.offer.rows.map((r) => [r.kind, r.total, r.fee]), [['collection', '600eb', null], ['delivery', '660eb', '60eb']]);
  assert.match(await rate(w, 'pct', 300), /1 to 100 percent/); assert.deepEqual(w.A('IVARS').flags[MOD].delivery, { kind: 'pct', n: 10 }); w.close();
});
test('delivered on the track: the client pays it, a line of its own, exact to the eurobuck', async () => {
  const w = await setup(); await rate(w, 'flat', 75); await post(w); await (await open(w.steven, 'desk')).act('handover', { id: 'n1', handoff: 'delivery', total: '675' }); await w.settle(); assert.equal(w.order('n1').charge, 675);
  await toClient(w); const g = (await open(w.gm, 'gm')).ctx.hands.find((o) => o.id === 'n1'); assert.match(g.note, /75eb of that is for the delivery, Ivars's own rate/); assert.ok(g.deal.rest.some((b) => b.text === 'Delivery: 75eb…' && b.tip));
  await say(w, 'give'); await run(w); assert.equal(w.order('n1').state, 'delivered'); assert.equal(w.eb('IVARS'), 5000 - 500 + 675); assert.deepEqual(lines(w).map((l) => l.replace(/ ×1/, '')), ['The dealer, Assault Rifle', 'Rourke, for Assault Rifle', 'Rourke, for the delivery']);
  assert.equal(w.order('n1').result.npc.fee, 75); assert.match((await open(w.steven, 'desk')).ctx.desk.view.done[0].note, /Rourke paid 675eb for 1 × Assault Rifle, 75eb of it for the delivery/); w.close();
});
test('collected: his rate is not in it; a changed rate stops the old button', async () => {
  const w = await setup(); await rate(w, 'flat', 75); await post(w); assert.match(await (await open(w.steven, 'desk')).act('handover', { id: 'n1', handoff: 'delivery', total: '600' }), /price changed/); assert.equal(w.order('n1').state, 'accepted');
  await (await open(w.steven, 'desk')).act('handover', { id: 'n1', handoff: 'collection', total: '600' }); await w.settle(); assert.deepEqual([w.order('n1').charge, w.order('n1').fee], [600, null]); await toClient(w); assert.ok(!orders.actionsFor(w.order('n1'), { userId: 'gm', isGM: true }).includes('fee')); w.close();
});
test('a total that does not fit the rate does not count', async () => {
  const w = await setup(); await post(w); for (const [n, d] of [[0, { total: 700, rate: { kind: 'flat', n: 50 } }], [0, { total: 650, rate: { kind: 'flat', n: 50 }, handoff: 'collection' }]]) { const o = orders.foldOrder([...w.gm.store.allEvents().filter((e) => e.orderId === 'n1'), { type: 'fulfil', role: 'fixer', author: 'steven', orderId: 'n1', time: 9e15, rev: n, handoff: 'delivery', met: false, ...d }]); assert.equal(o.state, 'accepted'); } w.close();
});
test('the GM changes it, refuses it, and cannot any more once it is paid; the Fixer hears about it', async () => {
  const w = await setup(); await rate(w, 'flat', 75); await post(w, { bonus: 0 }); await (await open(w.steven, 'desk')).act('handover', { id: 'n1', handoff: 'delivery', total: '675' }); await toClient(w);
  const mine = () => w.steven.store.visibleOrders().find((o) => o.id === 'n1'), hear = (was) => pingFor(was, mine(), { userId: 'steven', who: { fixer: 'Ivars', buyer: 'Rourke' }, eb })?.text; let was = snapshot(mine());
  answer(w.gm, { total: 20, note: 'Gas money.' }); assert.match(await (await open(w.gm, 'gm')).act('fee', { id: 'n1' }), /Rourke pays 20eb/); await w.settle(); assert.equal(w.order('n1').charge, 620); assert.equal(hear(was), 'Rourke pays 20eb for the delivery, not 75eb.'); was = snapshot(mine());
  assert.match((await row(w)).note, /You asked 75eb for the delivery\. Rourke pays 20eb\. “Gas money\.”/);
  await w.gm.executor.gmFee('n1', 0, 'No.'); await w.settle(); assert.equal(w.order('n1').charge, 600); assert.equal(hear(was), "Rourke won't pay for the delivery."); assert.match((await row(w)).note, /won't pay for that/); await assert.rejects(w.gm.executor.gmFee('n1', 0), /already/); await assert.rejects(w.gm.executor.gmFee('n1', -1), /whole/);
  await say(w, 'give'); await run(w); assert.equal(w.eb('IVARS'), 5100); assert.equal(lines(w).length, 2); await assert.rejects(w.gm.executor.gmFee('n1', 50), /paid already/); w.close();
});
test('with a won Haggle and a bonus: a percentage of the goods only, and the undo takes it all back', async () => {
  const w = await setup(); await rate(w, 'pct', 10); await w.gm.store.append('npcoffer', 'n1', { fixerActorId: 'IVARS', fixerUserId: 'steven', routeId: 'fixer:IVARS', line: { uuid: RIFLE.uuid, name: RIFLE.name, img: '', type: RIFLE.type, unitPrice: 500, qty: 1, unitSize: 1 }, total: 1000, live: true, npc: { name: 'Rourke', handoff: 'delivery', bonus: 50, condition: true, notes: 'x', opponent: { label: 'R', base: 10 } } }); await w.settle();
  await w.steven.store.append('haggle', 'n1', { side: 'sale', mine: 30, theirs: 10, rank: 6, opponent: 'R', onOffer: true, hours: 0.5 }, 0); await w.steven.store.append('take', 'n1', {}); await w.settle(); const s = await open(w.steven, 'desk'); s.app.met.add('n1'); assert.match(await s.act('handover', { id: 'n1', handoff: 'delivery', total: '1260' }), /1,260eb/); await w.settle();
  assert.equal(w.order('n1').charge, 1100 + 110 + 50); const h = w.bank('IVARS') + 8 * w.daysOf('IVARS'); await toClient(w); await say(w, 'give'); await run(w); assert.equal(w.eb('IVARS'), 5000 - 500 + 1260); assert.equal(lines(w).length, 4);
  await w.gm.executor.gmUndo('n1'); await run(w); await run(w); assert.equal(w.order('n1').state, 'refunded'); assert.equal(w.eb('IVARS'), 5000); assert.ok(w.bank('IVARS') + 8 * w.daysOf('IVARS') >= h - 0.5); w.close();
});
for (const at of ['buy', 'wallet', 'item']) test(`the GM's browser dies after "${at}" on a delivery: another one finishes it once`, async () => {
  const w = await setup(); const gm2 = await w.join('gm2'); await rate(w, 'flat', 75); await post(w); await (await open(w.steven, 'desk')).act('handover', { id: 'n1', handoff: 'delivery', total: '675' }); await run(w);
  if (at === 'buy') w.gm.executor.testing.failAfter = at; await w.steven.store.appendNext('buy', 'n1', { attempt: 0, total: 500, deal: 'off' }); await w.settle(); await w.gm.executor.reconcile(); await w.settle();
  if (at !== 'buy') { w.gm.executor.testing.failAfter = at; await w.steven.store.appendNext('give', 'n1', { attempt: 0 }); await w.settle(); await w.gm.executor.reconcile(); }
  w.gm.close(); await w.wait(90); await w.takeOver(gm2); if (at === 'buy') { await w.steven.store.appendNext('give', 'n1', { attempt: 0 }); await w.settle(); await run(w, gm2); await run(w, gm2); }
  assert.equal(w.order('n1', gm2).state, 'delivered'); assert.equal(w.eb('IVARS'), 5175); w.close();
});
test('before the track: the delivery is settled in one go, with its own line', async () => {
  const w = await world({ fixer: 2000, days: 3, track: false }); await rate(w, 'flat', 75); await post(w); const o = w.order('n1'); assert.equal(o.npc.handoff, 'either'); await w.steven.store.append('fulfil', 'n1', { total: 675, rev: 0, handoff: 'delivery', rate: { kind: 'flat', n: 75 } }); await w.settle(); await run(w); await run(w);
  assert.equal(w.order('n1').state, 'delivered'); assert.equal(w.eb('IVARS'), 2175); assert.ok(lines(w).some((l) => /^Delivery to Rourke/.test(l)), lines(w).join('|')); w.close();
});

/* ---- who gets what he haggled out of a gig ---- */
const G = { type: 'gig', role: 'executor', author: 'gm', orderId: 'g1', time: 1, title: 'Dry Cleaning', client: 'Rourke', pay: 1000, danger: 'typical', to: 'all' }, inn = (u, t) => ({ type: 'gigsay', role: 'fixer', author: u, orderId: 'g1', time: t, rev: 0, answer: 'in', at: 1 });
const talk = (more = {}) => ({ type: 'gigtalk', role: 'fixer', author: 'a', orderId: 'g1', time: 5, rank: 6, mine: 20, theirs: 15, own: true, ...more }), state = (to, time, rev = 0) => ({ type: 'gigstate', role: 'executor', orderId: 'g1', time, rev, to }), split = (how, each, time = 8, rev = 0, author = 'a') => ({ type: 'gigsplit', role: 'fixer', author, orderId: 'g1', time, rev, how, each });
const crew = [G, inn('a', 2), inn('b', 3), inn('c', 4)], done = (...more) => foldGig([...crew, talk(), state('done', 7), ...more], 1), pays = (g) => Object.fromEntries(gigPays(g));
test('only he and the GM know: the crew\'s pay, messages and actions stay as they were', () => {
  const o = { who: (x) => x, eb }, before = foldGig(crew, 1), g = foldGig([...crew, talk()], 1); assert.deepEqual([g.pay, g.extra, gigPot(g)], [1000, 200, 600]);
  assert.equal(gigPing(gigShot(before), g, { userId: 'b', ...o }), null); assert.match(gigPing(gigShot(before), g, { isGM: true, ...o }).text, /200eb extra a head\. The crew doesn't know/);
  const rows = (u, x, more = {}) => gigTasks([x], { userId: u, who: (y) => y, eb, when: String, names: (l) => l.join(), ...more }).map((r) => `${r.state}: ${r.title} ${r.detail}`).join(); assert.doesNotMatch(rows('b', done()), /200|600|extra/); assert.match(rows('a', done()), /needs: Dry Cleaning: 600eb extra/);
  assert.match(rows('a', done(split('keep', 0))), /1600eb is on its way/); assert.match(rows(null, done(), { isGM: true }), /1000eb each for a,b,c\. a keeps the extra 600eb\./);
  assert.ok(gigActions(done(), { userId: 'a' }).includes('split')); for (const [u, x] of [['b', done()], ['a', g], ['a', foldGig([...crew, talk({ theirs: 30 }), state('done', 7)], 1)], ['a', done(state('paid', 9, 1))]]) assert.ok(!gigActions(x, { userId: u, rank: 0 }).includes('split'));
  assert.match(gigPing(gigShot(g), done(), { userId: 'a', ...o }).text, /What happens to the extra 600eb/); assert.match(gigPing(gigShot(g), done(), { userId: 'b', ...o }).text, /Your GM pays you out/); assert.match(gigPing(gigShot(done()), done(split('share', 0)), { isGM: true, ...o }).text, /a shares the extra 600eb: everyone gets 1200eb/);
});
test('keep, share, some, nothing said; he may change his mind until it is paid', () => {
  assert.deepEqual(pays(done()), { a: 1600, b: 1000, c: 1000 }); assert.deepEqual(pays(done(split('keep', 0))), { a: 1600, b: 1000, c: 1000 }); assert.deepEqual(pays(done(split('share', 0))), { a: 1200, b: 1200, c: 1200 });
  assert.deepEqual(pays(done(split('some', 50))), { a: 1500, b: 1050, c: 1050 }); assert.deepEqual(pays(done(split('some', 300))), { a: 1000, b: 1300, c: 1300 }); assert.deepEqual(pays(done(split('some', 9999))), { a: 1000, b: 1300, c: 1300 }); assert.equal(mostEach(done()), 300);
  assert.equal(done(split('share', 0, 8, 0, 'b')).split, null); assert.equal(done(split('share', 0), split('keep', 0, 9, 1)).split.how, 'keep'); assert.equal(done(state('paid', 8, 1), split('share', 0, 9)).split, null); assert.equal(done(split('some', -1)).split, null);
  assert.equal(splitText(done(split('some', 50)), { me: true, eb }), 'You give the others 50eb each and keep 500eb of the extra 600eb.'); assert.equal(splitText(done(split('some', 300)), { who: 'Ivars', eb }), 'Ivars gives the others 300eb each and keeps nothing of the extra 600eb.');
});
test('it always adds up: alone, not on the job himself, people added, pay changed, rank 10', () => {
  assert.deepEqual(pays(foldGig([G, inn('a', 2), talk(), state('done', 7)], 1)), { a: 1200 }); assert.deepEqual(pays(foldGig([G, inn('b', 2), talk(), state('done', 7)], 1)), { b: 1000, a: 200 }); assert.deepEqual(pays(foldGig([G, talk(), state('done', 7)], 1)), {});
  for (let i = 0; i < 400; i++) { const r = (n) => Math.floor(Math.random() * n), who = ['a', 'b', 'c', 'd', 'e'].filter(() => r(3)), how = ['keep', 'share', 'some', null][r(4)], danger = r(2) ? 'dangerous' : 'easy';
    const g = foldGig([{ ...G, pay: r(3000), danger }, ...who.map((u, n) => inn(u, 2 + n / 10)), talk({ rank: 5 + r(6) }), { type: 'gigadd', role: 'executor', orderId: 'g1', time: 6, rev: 0, users: r(2) ? ['f'] : [] }, state('done', 7), ...(how ? [split(how, r(900))] : [])], 1), p = gigPays(g), { all, more } = payLines(p), sum = [...p.values()].reduce((a, b) => a + b, 0);
    assert.equal(sum, (g.pay + g.extra) * g.in.length); assert.ok([...p.values()].every((n) => Number.isSafeInteger(n) && n >= 0)); assert.ok(g.in.every((u) => p.get(u) >= g.pay)); assert.equal(all * p.size + [...more.values()].reduce((a, b) => a + b, 0), sum); }
});
test('a Haggle from before 0.16.0 stays everyone\'s', () => { const g = foldGig([...crew, talk({ own: undefined }), state('done', 7), split('keep', 0)], 1); assert.deepEqual([g.pay, g.extra, g.split], [1200, 0, null]); assert.deepEqual(pays(g), { a: 1200, b: 1200, c: 1200 }); });
test('in the windows: he reads it, the crew does not, and his choice reaches the GM', async () => {
  const w = await setup(); await w.gm.store.append('gig', 'G1', { title: 'Dry Cleaning', client: 'Rourke', pay: 1000, danger: 'typical', to: ['peon', 'steven'] }); await w.settle(); for (const c of [w.peon, w.steven]) { await (await open(c, 'gigs')).act('gigIn', { id: 'G1' }); await w.settle(); }
  await w.steven.store.append('gigtalk', 'G1', { actorId: 'IVARS', mine: 20, theirs: 15, rank: 6, own: true }, 0); await w.settle(); const see = async (c) => (await open(c, 'gigs')).ctx.gigs.open[0];
  let p = await see(w.peon), s = await see(w.steven), g = await see(w.gm); assert.deepEqual([p.haggle, p.split, p.pay], [null, null, '1,000eb']); assert.match(s.haggle.text, /200eb extra a head, 400eb in all\. Only you and the GM know/); assert.match(g.haggle.text, /Only Ivars and the GMs know/); assert.ok(!s.split.ask); assert.equal(g.split.text, null);
  await (await open(w.gm, 'gigs')).act('gigSet', { id: 'G1', to: 'done' }); await w.settle(); s = await see(w.steven); p = await see(w.peon); assert.ok(s.split.ask && s.split.some && s.calls); assert.match(s.split.text, /If you say nothing, you keep it/); assert.equal(p.split, null); assert.match((await see(w.gm)).split.text, /Ivars keeps the extra 400eb\. Ivars can still say something else/);
  answer(w.steven, 150); assert.match(await (await open(w.steven, 'gigs')).act('gigSplit', { id: 'G1', how: 'some' }), /You give the others 150eb each and keep 250eb/); await w.settle(); assert.match((await see(w.gm)).split.text, /^Ivars gives the others 150eb each and keeps 250eb of the extra 400eb\. Ivars can still|^Ivars gives the others 150eb each and keeps 250eb of the extra 400eb\.$/);
  await (await open(w.peon, 'gigs')).act('gigSplit', { id: 'G1', how: 'share' }); await w.settle(); assert.equal(w.gm.gigs.gigs()[0].split.how, 'some'); await (await open(w.steven, 'gigs')).act('gigSplit', { id: 'G1', how: 'share' }); await w.settle(); assert.equal(w.gm.gigs.gigs()[0].split.how, 'share'); w.close();
});
