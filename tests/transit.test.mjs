/** Things take time (0.11.0): goods and contacts arrive on a campaign date, a GM can step in, players get their news, gigs. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { world, RIFLE, KEVLAR } from './sim/world.mjs';
import { leadHours, readLead, DEFAULT_LEAD, awayText, dateText, spanText, progress, toDays, fromDays } from '../scripts/core/transit.js';
import { foldGig, haggled, gigActions, gigTasks, gigPing, gigShot, gigPaidBy, payNote } from '../scripts/core/gigs.js';
import { newsFor } from '../scripts/core/news.js';
import { tasksFor } from '../scripts/core/tasks.js';

const LEAD = { ...DEFAULT_LEAD }, RICH = { buyer: 5000, fixer: 5000, days: 5, lead: LEAD };
const run = async (w) => { await w.gm.executor.reconcile(); await w.settle(); };
const act = async (c, tab, name, data, w) => { const app = c.ui.openFixer({ tab }); await app._prepareContext(); await app.constructor.DEFAULT_OPTIONS.actions[name].call(app, null, { dataset: { action: name, ...data } }); await w.settle(); return app; };
const view = async (c, tab) => { const app = c.ui.openFixer({ tab }); return app._prepareContext(); };

test('lead times: by category, halved by a favour, none from a shelf; a bad table falls back', () => {
  assert.deepEqual(['premium', 'expensive', 'veryExpensive', 'luxury', 'superLuxury', 'cheap'].map((c) => leadHours(c)), [0, 24, 168, 336, 720, 0]);
  assert.equal(leadHours('expensive', 'ask'), 12); assert.equal(leadHours('superLuxury', 'shelf'), 0);
  assert.equal(readLead({ expensive: 6, luxury: -1, contact: 'x' }).expensive, 6); assert.equal(readLead({ luxury: -1 }).luxury, 336); assert.equal(readLead(null).contact, 24);
  assert.equal(dateText(2385833512), '8 Aug, 19:31'); assert.deepEqual([0, 60, 5400, 86400, 200000].map((s) => awayText(s, 0)), ['now', 'in 1 minute', 'in 2 hours', 'in 1 day', 'in 2 days']);
  assert.deepEqual([24, 48, 12, 36, 1].map(spanText), ['a day', '2 days', 'half a day', '1.5 days', '1 hour']); assert.deepEqual([24, 12, 6].map(toDays), [1, .5, .25]); assert.deepEqual([1, .5, 1.5].map(fromDays), [24, 12, 36]); assert.equal(progress({ from: 0, at: 100 }, 25), 25);
});
test('live: the hours go at once, the goods a day later, then the Hand Off; nobody can accept before', async () => {
  const w = await world({ ...RICH, handOff: true, track: false }); await w.place('o1'); await run(w);
  let o = w.order('o1'); assert.equal(o.state, 'settling'); assert.equal(o.paused.kind, 'transit'); assert.ok(o.steps.time); assert.equal(w.eb('RONIN'), 5000); assert.equal(o.eta.at - o.eta.from, 86400);
  assert.ok(!w.peon.orders.actionsFor(w.order('o1', w.peon), { userId: 'peon' }).includes('receive'));
  await w.peon.store.append('receive', 'o1', { attempt: o.attempt }, o.attempt); await w.settle(); assert.deepEqual(w.order('o1').hands, {});
  await w.pass(23); assert.equal(w.order('o1').paused.kind, 'transit'); await w.pass(1); o = w.order('o1'); assert.equal(o.paused.kind, 'handoff');
  await w.gm.executor.gmStand('o1', 'customer'); await w.gm.executor.gmStand('o1', 'fixer'); await run(w); assert.equal(w.order('o1').state, 'delivered'); assert.equal(w.items('RONIN', 'o1'), 1); assert.equal(w.eb('RONIN'), 4500); w.close();
});
test('without a Hand Off it pays and delivers by itself on the day, once, also with two GMs looking', async () => {
  const w = await world(RICH), gm2 = await w.join('gm2'); await w.place('o1'); await run(w); assert.equal(w.eb('RONIN'), 5000);
  w.s.run('gm', { op: 'world', key: 'time', value: w.s.world.time + 90000 }); await w.settle(); await Promise.all([w.gm.executor.reconcile(), gm2.executor.reconcile()]); await w.settle(); await run(w);
  assert.equal(w.order('o1').state, 'delivered'); assert.equal(w.eb('RONIN'), 4500); assert.equal(w.items('RONIN', 'o1'), 1); w.close();
});
test('up to 100eb is there at once; a preview waits as well and can still be cancelled', async () => {
  const w = await world(RICH); await w.retail('r1'); await run(w); assert.equal(w.order('r1').state, 'delivered');
  w.s.run('gm', { op: 'setting', key: 'liveMode', value: false }); await w.settle();
  for (const id of ['p1', 'p2']) { await w.peon.store.append('request', id, { customerActorId: 'RONIN', fixerActorId: 'IVARS', fixerUserId: 'steven', routeId: 'fixer:IVARS', line: { uuid: RIFLE.uuid, name: RIFLE.name, img: '', type: 'weapon', unitPrice: 500, qty: 1, unitSize: 1 }, total: 500, delivery: { kind: 'inventory' }, live: false }); await w.steven.store.append('fulfil', id, { total: 500, rev: 0, hours: 5 }); }
  await w.settle(); await run(w); assert.equal(w.order('p1').waiting.kind, 'transit'); assert.equal(w.order('p1').state, 'ready');
  await w.peon.store.append('cancel', 'p2'); await w.pass(24); assert.equal(w.order('p1').state, 'delivered'); assert.ok(w.order('p1').result.simulated); assert.equal(w.order('p2').state, 'cancelled'); assert.equal(w.eb('RONIN'), 4950); w.close();
});
test('GM: sees everything on its way, brings it in, delays it with a word, stops it; a player cannot', async () => {
  const w = await world({ ...RICH, handOff: true, track: false }); await w.place('o1'); await run(w); let v = await view(w.gm, 'gm');
  assert.equal(v.way.length, 1); assert.match(v.way[0].way.text, /^Arrives 9 Aug, 19:31 \(in 1 day\)$/); assert.ok(v.way[0].can.arrive && v.way[0].can.delay && v.way[0].can.calloff && !v.way[0].can.review); assert.equal(v.allView.open.length, 0);
  assert.deepEqual([v.way[0].label, v.way[0].hand], ['On its way', null]); { const m = (await view(w.peon, 'orders')).mine[0], f = (await view(w.steven, 'desk')).desk; assert.equal(m.label, 'On its way'); assert.match(m.note, /both accept the Hand Off and you pay 500eb/); assert.equal(f.holding.length, 0); assert.match(f.view.open[0].note, /500eb and the goods change hands/); }
  await w.gm.executor.gmArrive('o1', w.s.world.time + 3 * 86400, 'Held at the port.'); await w.settle(); await w.pass(24); assert.equal(w.order('o1').paused.kind, 'transit');
  assert.match((await view(w.peon, 'orders')).mine[0].way.word, /port/); await assert.rejects(w.peon.executor.gmArrive('o1'));
  await act(w.gm, 'gm', 'arrive', { id: 'o1' }, w); await run(w); assert.equal(w.order('o1').paused.kind, 'handoff'); await assert.rejects(w.gm.executor.gmArrive('o1'));
  await w.place('o2'); await run(w); await w.gm.executor.gmCallOff('o2'); await run(w); assert.equal(w.order('o2').state, 'refunded'); assert.equal(w.eb('RONIN'), 5000); w.close();
});
test('GM: an order that was only Ready is stopped, and the buyer is told why', async () => {
  const w = await world({ ...RICH }); w.s.run('gm', { op: 'setting', key: 'liveMode', value: false }); await w.settle();
  await w.peon.store.append('request', 'p1', { customerActorId: 'RONIN', fixerActorId: 'IVARS', fixerUserId: 'steven', routeId: 'fixer:IVARS', line: { uuid: RIFLE.uuid, name: RIFLE.name, img: '', type: 'weapon', unitPrice: 500, qty: 1, unitSize: 1 }, total: 500, delivery: { kind: 'inventory' }, live: false }); await w.steven.store.append('fulfil', 'p1', { total: 500, rev: 0, hours: 5 }); await w.settle(); await run(w);
  await w.gm.executor.gmStop('p1', 'Maelstrom hit the truck.'); await w.pass(48); const o = w.order('p1'); assert.equal(o.state, 'declined');
  const n = newsFor({ orders: [o] }, { userId: 'peon', eb: String, name: (x) => x }); assert.deepEqual([n[0].kind, n[0].text], ['lost', 'Maelstrom hit the truck.']); w.close();
});
test('the GM can ask to see dear orders first', async () => {
  const w = await world({ ...RICH, askGM: '100' }); await w.retail('r1'); await w.request('o1'); await run(w); assert.equal(w.order('r1').state, 'delivered'); assert.equal(w.order('o1').state, 'approval');
  await w.gm.executor.gmDecide(w.order('o1'), 'approve'); await w.settle(); await w.steven.store.append('fulfil', 'o1', { total: 500, rev: 0, hours: 5 }); await w.settle(); await run(w); assert.equal(w.order('o1').paused.kind, 'transit'); w.close();
});
test('the console lists a Fixer\'s own order and a retail one for the GM while they are on their way', async () => {
  const w = await world({ ...RICH, lead: { ...LEAD, costly: 5 } }); await w.retail('r1'); await run(w);
  const t = tasksFor(w.gm.store.visibleOrders(), { isGM: true, who: () => ({ fixer: 'The Fixer', buyer: 'Ronin' }), eb: (n) => `${n}eb`, now: w.gm.store.serverNow(), world: w.s.world.time });
  assert.equal(t.length, 1); assert.equal(t[0].arrive, true); assert.match(t[0].detail, /^Ronin, retail, 50eb\. Arrives 9 Aug, 00:31 \(in 5 hours\)\.$/); w.close();
});
const look = async (w, live = true) => { const m = await w.steven.merchants.lookFor('IVARS', 'weapons', live); await w.settle(); return m; };
const known = (w, m) => w.gm.merchants.contacts().find((c) => c.merchantId === m);
test('a contact: hours at once, a day to meet, then a contact; the Fixer is not told who it will be', async () => {
  const w = await world(RICH), m = await look(w); await run(w); assert.equal(w.daysOf('IVARS'), 4); assert.equal(w.bank('IVARS'), 0); assert.equal(known(w, m.id).met.live, false);
  const v = w.steven.look.lookSection(w.steven.game.actors.get('IVARS'))[0].items.filter((x) => x.pinned); assert.equal(v.length, 1); assert.match(v[0].detail, /want to meet you 9 Aug/); assert.ok(!v[0].run, 'too late to call off'); assert.ok(!JSON.stringify(v[0]).includes(m.name));
  await assert.rejects(w.steven.merchants.callOff(known(w, m.id).id, true), /hours already/);
  await w.pass(24); assert.equal(known(w, m.id).met.live, true); assert.equal(w.daysOf('IVARS'), 4); w.close();
});
test('GM and a search: now, someone else, nobody; a second try costs no hours twice', async () => {
  const w = await world({ ...RICH, days: 9 }); let m = await look(w); await run(w); const other = m.id === 'rfxBrassTacks' ? 'rfxSwitchback' : 'rfxBrassTacks';
  await act(w.gm, 'gm', 'meet', { id: known(w, m.id).id, live: 'true', how: 'none' }, w); assert.equal(known(w, m.id), undefined); const spent = w.daysOf('IVARS');
  while ((m = await look(w)).id === other) { await w.steven.merchants.callOff(known(w, m.id).id, true); await w.settle(); }
  await run(w); assert.equal(w.daysOf('IVARS'), spent); await w.gm.executor.gmMeetOther(known(w, m.id).id, true, other); await w.settle(); assert.ok(known(w, other).met.live); assert.equal(known(w, m.id), undefined);
  m = await look(w); await run(w); await w.gm.executor.gmMeet(known(w, m.id).id, true); await w.settle(); await run(w); assert.ok(known(w, m.id).met.live); w.close();
});
test('a preview search called off and started again waits its full time', async () => {
  const w = await world({ ...RICH }); let m = await look(w, false); await run(w); await w.steven.merchants.callOff(known(w, m.id).id, false); await w.settle(); await w.pass(30);
  const first = m.id; do { m = await look(w, false); if (m.id !== first) { await w.steven.merchants.callOff(known(w, m.id).id, false); await w.settle(); } } while (m.id !== first);
  await run(w); assert.equal(known(w, first).met.preview, false); await w.pass(24); assert.equal(known(w, first).met.preview, true); w.close();
});
test('news: what arrived and whom you met, once, only yours', async () => {
  const w = await world(RICH); await w.retail('r1'); const m = await look(w); await run(w); await w.pass(24);
  const get = (c, userId, actorIds, since = 0) => newsFor({ orders: c.store.visibleOrders(), contacts: c.merchants.contacts() }, { userId, actorIds, since, name: (id) => id, eb: (n) => `${n}eb`, merchant: () => ({ name: m.name, hello: 'Hi.', who: 'x', trade: 'Weapons' }) });
  const mine = get(w.peon, 'peon', []); assert.deepEqual(mine.map((n) => [n.kind, n.text]), [['arrived', "In RONIN's inventory. 50eb paid."]]); assert.deepEqual(get(w.steven, 'steven', ['IVARS']).map((n) => n.kind), ['contact']); assert.deepEqual(get(w.peon, 'peon', [], mine[0].at), []); w.close();
});

/* ---- gigs ---- */
const T = 1000, gig = (more = {}) => ({ type: 'gig', role: 'executor', author: 'gm', orderId: 'g1', time: 1, title: 'Dry Cleaning', client: 'Rourke', pay: 1000, danger: 'typical', to: ['a'], ...more });
const say = (author, answer, time, rev = 0, at = T) => ({ type: 'gigsay', role: 'fixer', author, orderId: 'g1', time, rev, answer, at });
test('gig: only who knows may answer; anyone who knows may tell others or everyone', () => {
  const E = [gig(), say('b', 'in', 2), { type: 'gigshare', role: 'fixer', author: 'a', orderId: 'g1', time: 3, to: ['b'], at: T }, say('b', 'in', 4, 0)];
  assert.deepEqual(foldGig(E, T).in, ['b']); assert.equal(foldGig(E.slice(0, 2), T).in.length, 0); assert.equal(foldGig(E, T).told.get('b'), 'a');
  const all = foldGig([...E, { type: 'gigshare', role: 'fixer', author: 'b', orderId: 'g1', time: 5, to: 'all', at: T }, say('c', 'in', 6)], T); assert.deepEqual(all.in, ['b', 'c']);
  assert.equal(foldGig([gig({ to: [] })], T), null); assert.equal(foldGig([gig({ pay: 1.5 })], T), null); assert.equal(foldGig([{ ...gig(), role: 'fixer' }], T), null);
});
test('gig: the answer date shuts it by itself, dropping out stays possible, the finish date only warns', () => {
  const E = [gig({ to: 'all', acceptBy: 2000, finishBy: 3000 }), say('a', 'in', 2), say('b', 'in', 3, 0, 2500)];
  let g = foldGig(E, 2500); assert.deepEqual(g.in, ['a']); assert.ok(g.shut && !g.expired && !g.late); assert.deepEqual(gigActions(g, { userId: 'b' }), []); assert.deepEqual(gigActions(g, { userId: 'a' }), ['out']);
  g = foldGig(E, 3500); assert.ok(g.late); assert.equal(g.state, 'open'); assert.equal(foldGig([...E, say('a', 'out', 4, 1, 3500)], 3500).expired, true); assert.equal(foldGig(E.slice(0, 1), 2500).expired, true);
  const row = gigTasks([foldGig(E, 3500)], { isGM: true, who: (x) => x, eb: String, when: String, names: (l) => l.join() })[0]; assert.equal(row.state, 'needs');
});
test('gig: one Haggle, any time before it is paid, only from rank 5; the book\'s numbers', () => {
  assert.deepEqual([haggled(1000, 'typical', 5), haggled(2000, 'dangerous', 9), haggled(2000, 'dangerous', 10), haggled(500, 'easy', 10)], [1200, 2400, 4000, 600]);
  const talk = (author, rank, mine, time) => ({ type: 'gigtalk', role: 'fixer', author, orderId: 'g1', time, rank, mine, theirs: 15 }), G = gig({ to: ['a', 'b'] });
  assert.equal(foldGig([G, talk('a', 4, 20, 2)], T).haggle, null); let g = foldGig([G, say('a', 'in', 2), { type: 'gigstate', role: 'executor', orderId: 'g1', time: 3, to: 'done' }, talk('a', 6, 20, 4), talk('b', 6, 1, 5)], T); assert.equal(g.pay, 1200); assert.equal(g.haggle.by, 'a');
  assert.ok(!gigActions(g, { userId: 'b', rank: 6 }).includes('haggle')); g = foldGig([G, { type: 'gigstate', role: 'executor', orderId: 'g1', time: 3, to: 'paid' }, talk('a', 6, 20, 4)], T); assert.equal(g.haggle, null); assert.equal(foldGig([G, talk('a', 6, 15, 2)], T).pay, 1000);
});
test('gig: messages go to whoever was waiting', () => {
  const o = { who: (x) => x, eb: (n) => `${n}eb` }, a = foldGig([gig()], T), E = [gig(), { type: 'gigshare', role: 'fixer', author: 'a', orderId: 'g1', time: 3, to: ['b'], at: T }], b = foldGig(E, T);
  assert.match(gigPing(null, a, { userId: 'a', ...o }).text, /Rourke has a gig for you/); assert.equal(gigPing(null, a, { userId: 'b', ...o }), null); assert.match(gigPing(gigShot(a), b, { userId: 'b', ...o }).text, /a tells you/); assert.equal(gigPing(gigShot(a), b, { userId: 'a', ...o }), null);
  assert.match(gigPing(gigShot(b), foldGig([...E, say('b', 'in', 4)], T), { isGM: true, ...o }).text, /b is in/);
});
test('gig in the windows: sent by the GM, answered, told on, done, paid', async () => {
  const w = await world(RICH), alex = await w.join('alex');
  await w.gm.store.append('gig', 'G1', { title: 'Dry Cleaning', client: 'Rourke', pay: 1000, danger: 'typical', to: ['peon'], acceptBy: w.s.world.time + 3600, finishBy: null }); await w.gm.store.append('gmnote', 'G1', { note: 'bait', by: 'gm' }); await w.settle();
  let v = await view(w.peon, 'gigs'); assert.equal(v.gigs.open.length, 1); assert.ok(v.gigs.open[0].can.in && v.gigs.open[0].can.share); assert.deepEqual(v.gigs.open[0].priv, []); assert.equal((await view(alex, 'gigs')).gigs.open.length, 0); assert.equal(w.gm.store.allOrders().length, 0);
  await act(w.peon, 'gigs', 'gigIn', { id: 'G1' }, w); await act(w.peon, 'gigs', 'gigOut', { id: 'G1' }, w); await act(w.peon, 'gigs', 'gigIn', { id: 'G1' }, w); v = await view(w.gm, 'gigs'); assert.deepEqual(v.gigs.open[0].in.map((x) => x.who), ['Ronin']); assert.deepEqual(v.gigs.open[0].priv, ['bait']);
  await act(alex, 'gigs', 'gigIn', { id: 'G1' }, w); assert.deepEqual((await view(w.gm, 'gigs')).gigs.open[0].in.map((x) => x.who), ['Ronin']);
  await act(w.gm, 'gigs', 'gigSet', { id: 'G1', to: 'done' }, w); v = await view(w.gm, 'gigs'); assert.ok(v.gigs.open[0].can.pay && v.gigs.open[0].calls); await act(w.gm, 'gigs', 'gigSet', { id: 'G1', to: 'paid' }, w); assert.equal((await view(w.peon, 'gigs')).gigs.done[0].label, 'Paid'); w.close();
});

test('gig: a GM adds people who never said yes, also when nobody did or it is done; they hear about it and can still drop out', () => {
  const add = (users, time, rev = 0) => ({ type: 'gigadd', role: 'executor', orderId: 'g1', time, rev, users }), o = { who: (x) => x, eb: (n) => `${n}eb` }, before = foldGig([gig()], T);
  assert.deepEqual(gigActions(before, { isGM: true }), ['add', 'edit', 'withdraw']); let g = foldGig([gig(), add(['a', 'c'], 2)], T); assert.deepEqual(g.in, ['a', 'c']); assert.ok(gigActions(g, { isGM: true }).includes('done'));
  assert.match(gigPing(gigShot(before), g, { userId: 'c', ...o }).text, /put you on Dry Cleaning/); assert.equal(gigPing(gigShot(g), g, { userId: 'c', ...o }), null);
  assert.equal(gigPing(gigShot(before), g, { isGM: true, ...o }), null);
  g = foldGig([gig(), add(['a', 'c'], 2), say('c', 'out', 3), { type: 'gigstate', role: 'executor', orderId: 'g1', time: 4, to: 'done' }, add(['b'], 5, 1)], T); assert.deepEqual(g.in, ['a', 'b']); assert.ok(gigActions(g, { isGM: true }).includes('add'));
  assert.deepEqual(foldGig([gig(), { ...add(['b'], 2), role: 'fixer', author: 'b' }], T).in, []); assert.deepEqual(foldGig([gig(), { type: 'gigstate', role: 'executor', orderId: 'g1', time: 2, to: 'withdrawn' }, add(['a'], 3)], T).in, []);
});
test('gig: an applied payout finds its gig, and only its own', () => {
  const g = (id, title = 'Dry Cleaning', state = 'done') => ({ id, title, client: 'Rourke', state }), rec = (more = {}) => ({ sessionLabel: 'Dry Cleaning', notes: 'Dry Cleaning, for Rourke', participants: [{ userId: 'a' }], correctsRecordId: null, ...more }), A = g('1'), B = g('2', 'Cold Storage');
  assert.equal(gigPaidBy(rec(), [A, B]), A); assert.equal(gigPaidBy(rec({ sessionLabel: 'Session 12' }), [A, B], '1'), A); assert.equal(gigPaidBy(rec({ sessionLabel: 'Session 12' }), [A, B]), null);
  assert.equal(gigPaidBy(rec({ sessionLabel: 'x', notes: 'y' }), [A, B], '1'), null); assert.equal(gigPaidBy(rec(), [A, g('3')]), null); assert.equal(gigPaidBy(rec(), [A, g('3')], '3').id, '3');
  assert.equal(gigPaidBy(rec({ correctsRecordId: 'r' }), [A], '1'), null); assert.equal(gigPaidBy(rec({ participants: [] }), [A], '1'), null); assert.equal(gigPaidBy(rec(), [g('1', 'Dry Cleaning', 'open')], '1'), null); assert.equal(payNote(g('1', 'x'.repeat(120))).length, 100);
});
test('gig: applying the payout closes it, with whoever was paid on it; a payout taken back does not', async () => {
  const w = await world(RICH), gigs = w.gm.gigs; await w.gm.store.append('gig', 'G1', { title: 'Dry Cleaning', client: 'Rourke', pay: 1000, danger: 'typical', to: ['peon', 'alex'] }); await w.settle(); await act(w.peon, 'gigs', 'gigIn', { id: 'G1' }, w); await act(w.gm, 'gigs', 'gigSet', { id: 'G1', to: 'done' }, w);
  const rec = { sessionLabel: 'Dry Cleaning', notes: 'Dry Cleaning, for Rourke', participants: [{ userId: 'peon' }, { userId: 'alex' }], correctsRecordId: null }, state = () => gigs.gigs().find((g) => g.id === 'G1');
  assert.equal(await gigs.payoutApplied(rec, () => false, 0), null); await w.settle(); assert.equal(state().state, 'done');
  await gigs.payoutApplied(rec, () => true, 0); await w.settle(); assert.equal(state().state, 'paid'); assert.deepEqual([...state().in].sort(), ['alex', 'peon']); w.close();
});

test('gig: "Tell the Crew" only while a crewmate does not know; after that someone else, or nothing', async () => {
  const w = await world(RICH), alex = await w.join('alex'), gig = (to, id) => w.gm.store.append('gig', id, { title: 'Dry Cleaning', client: 'Rourke', img: 'rourke.webp', pay: 1000, danger: 'typical', to, acceptBy: null, finishBy: null }), of = async () => { const v = await view(w.peon, 'gigs'), g = v.gigs.open[0]; return [g.tellCrew, g.tellOther]; };
  await gig(['peon'], 'G1'); await w.settle(); assert.deepEqual(await of(), [true, false]); await w.peon.gigs.shareGig('G1', ['steven']); await w.settle(); assert.deepEqual(await of(), [false, true]); await w.peon.gigs.shareGig('G1', ['alex']); await w.settle(); assert.deepEqual(await of(), [false, false]);
  const g = alex.gigs.visibleGigs()[0]; assert.equal(gigPing(null, g, { userId: 'alex', who: (x) => x, eb: String }).img, 'rourke.webp'); const chips = (await view(w.gm, 'gigs')).gigs.open[0]; assert.ok(chips.tip && chips.dangerTip); w.close();
});
test('gig: finished ones are in History, and the one you were sent to is brought up', async () => {
  const w = await world(RICH); await w.gm.store.append('gig', 'G1', { title: 'Dry Cleaning', client: 'Rourke', pay: 1000, danger: 'typical', to: 'all', acceptBy: null, finishBy: null }); await w.gm.store.append('gigstate', 'G1', { to: 'withdrawn', note: '' }, 0); await w.settle();
  assert.notEqual((await view(w.peon, 'gigs')).gigDeck.part, 'active'); const app = w.peon.ui.openFixer({ tab: 'gigs', orderId: 'gig-G1' }), d = (await app._prepareContext()).gigDeck; assert.deepEqual([d.part, d.one.id], ['history', 'G1']); w.close();
});
test('gig: the console can close it once somebody is in; then it asks to pay', async () => {
  const w = await world(RICH), row = () => gigTasks(w.gm.gigs.visibleGigs(), { isGM: true, who: (x) => x, eb: String, when: String, names: (l) => l.join() })[0]; await w.gm.store.append('gig', 'G1', { title: 'Dry Cleaning', client: 'Rourke', pay: 1000, danger: 'typical', to: 'all', acceptBy: null, finishBy: null }); await w.settle();
  assert.deepEqual([row().close, row().waitsOn], [false, 'Waiting for an answer']); await w.peon.gigs.answerGig('G1', 'in'); await w.settle(); assert.deepEqual([row().close, row().waitsOn], [true, 'On the job']); await w.gm.gigs.setGig('G1', 'done'); await w.settle(); assert.deepEqual([row().close, row().state, row().action], [false, 'needs', 'Pay']); w.close();
});
