/** The real executor, store and window code on a simulated Foundry with several clients (tests/sim/). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { world, MOD, KEVLAR } from './sim/world.mjs';
const told = async (p) => { try { await p; return 'ok'; } catch (e) { return e.message; } };
/** Paid (buyer 550 → 0, Fixer +50, 5h spent, 3h banked), then paused. */
const paid = async (opts = {}) => { const w = await world({ buyer: 550, ...opts }); await w.pausedAfter('o1', 'wallet', { total: 500 }); return w; };
/** Stop a client at one of the executor's test points until the test lets it go on. */
const stopAt = (client, point) => { let go; const at = new Promise((reached) => { client.executor.testing[point] = () => new Promise((r) => { go = r; reached(); }); }); return { arrived: at, release: () => go() }; };
const isGate = (op) => op.op === 'createPage' && op.data.flags[MOD].evt?.type === 'rgate';
const books = (w) => [w.eb('RONIN'), w.eb('IVARS'), w.bank('IVARS'), w.daysOf('IVARS')];

test('the Live switch covers every character: nobody has to be on a list (0.17.2)', async () => {
  const w = await world(); await w.gm.send({ op: 'setting', key: 'liveActors', value: [] }); await w.settle();
  await w.place('o1'); await w.gm.executor.reconcile(); await w.settle();
  assert.equal(w.order('o1').state, 'delivered'); assert.notEqual(w.order('o1').result?.simulated, true); assert.deepEqual([...books(w), w.items('RONIN', 'o1')], [0, 600, 3, 0, 1]); w.close();
});
test('Live switched off: an order asked for as live waits and nothing moves; switched on again, it settles', async () => {
  const w = await world(); const before = books(w); await w.gm.send({ op: 'setting', key: 'liveMode', value: false }); await w.settle();
  await w.place('o1'); await w.gm.executor.reconcile(); await w.settle();
  assert.equal(w.order('o1').state, 'ready'); assert.deepEqual([...books(w), w.items('RONIN', 'o1')], [...before, 0]);
  await w.gm.send({ op: 'setting', key: 'liveMode', value: true }); await w.settle(); await w.gm.executor.reconcile(); await w.settle();
  assert.equal(w.order('o1').state, 'delivered'); assert.deepEqual([...books(w), w.items('RONIN', 'o1')], [0, 600, 3, 0, 1]); w.close();
});
test('two GM clients, one order: settled once', async () => {
  const w = await world(); const gm2 = await w.join('gm2');
  await w.place('o1'); await Promise.all([w.gm.executor.reconcile(), gm2.executor.reconcile()]); await w.settle();
  assert.equal(w.order('o1').state, 'delivered'); assert.deepEqual([...books(w), w.items('RONIN', 'o1')], [0, 600, 3, 0, 1]); w.close();
});
test('refund: exact amounts, hours into the bank above 8h, no day restored; the next job uses the bank and draws no day', async () => {
  const w = await world({ buyer: 5000, days: 3 });
  await w.place('a'); await w.gm.executor.reconcile(); await w.settle(); assert.deepEqual([w.bank('IVARS'), w.daysOf('IVARS')], [3, 2]);
  await w.pausedAfter('b', 'wallet'); assert.deepEqual([w.bank('IVARS'), w.daysOf('IVARS')], [6, 1]);
  await w.gm.executor.gmResolve('b', 'refund'); await w.gm.executor.reconcile(); await w.settle();
  assert.equal(w.order('b').state, 'refunded'); assert.deepEqual([w.eb('RONIN'), w.eb('IVARS'), w.bank('IVARS'), w.daysOf('IVARS')], [4500, 600, 11, 1]);
  await w.place('c'); await w.gm.executor.reconcile(); await w.settle();
  assert.equal(w.order('c').state, 'delivered'); assert.deepEqual([w.bank('IVARS'), w.daysOf('IVARS')], [6, 1]); w.close();
});
test('a reserved Medtech day is not counted: the order waits before anything is claimed, and settles when it is freed', async () => {
  const w = await world();
  const crew = w.s.world.crew.IVARS, set = (activities) => w.gm.send({ op: 'crewSet', actor: 'IVARS', data: { ...crew, activities } });
  await set([{ id: 'm', actorId: 'IVARS', kind: 'medicalDay', status: 'active', details: { hours: 1, tasks: [] }, events: [] }]);
  await w.place('o1'); await w.gm.executor.reconcile(); await w.settle();
  const o = w.order('o1'); assert.equal(o.state, 'ready'); assert.equal(o.waiting.kind, 'downtime'); assert.equal(o.attempt, 0); assert.match(o.waiting.private.text, /0 available Crew Tools downtime days \(1 more is reserved/);
  assert.equal(w.steven.store.visibleOrders()[0].waiting.private.text, o.waiting.private.text); assert.equal(w.peon.store.visibleOrders()[0].waiting.private, null);
  await set([]); await w.gm.executor.reconcile(); await w.settle(); assert.equal(w.order('o1').state, 'delivered'); w.close();
});

/* ---------------- refunds: interruption and stale workers ---------------- */
for (const at of ['gate', 'wallet', 'time']) test(`refund interrupted after "${at}" is finished once by another GM client`, async () => {
  const w = await paid(); const gm2 = await w.join('gm2'); const start = books(w);
  await w.gm.executor.gmResolve('o1', 'refund'); w.gm.executor.testing.failAfterRefund = at; await w.gm.executor.reconcile(); w.gm.close(); await w.wait(90);
  assert.match(await told(gm2.executor.gmWithdraw('o1')), /already begun/);
  assert.match(await told(gm2.executor.gmResolve('o1', 'resume')), /no longer waiting/);
  await w.takeOver(gm2); await gm2.executor.reconcile(); await w.settle();
  assert.equal(w.s.refused, 0); // no pointless request that Foundry would show the GM as a red error
  assert.equal(w.order('o1', gm2).state, 'refunded'); assert.deepEqual(books(w), [start[0] + 500, start[1], 8, 0]);
  assert.equal(w.A('RONIN').system.wealth.transactions.filter((t) => /Refund/.test(t[1])).length, 1); w.close();
});
test('a refund worker that stalls and wakes up after another finished writes nothing (later spending survives)', async () => {
  const w = await paid(); const gm2 = await w.join('gm2');
  await w.gm.executor.gmResolve('o1', 'refund');
  let n = 0; const nap = w.gm.hold((op) => op.op === 'updatePage' && Object.keys(op.changes).some((k) => k.endsWith('till.beat')) && ++n === 2); // right before the wallets
  const run = w.gm.executor.reconcile(); await nap.arrived;
  await w.takeOver(gm2); assert.equal(w.order('o1', gm2).state, 'refunded'); assert.equal(w.eb('RONIN'), 550);
  await w.peon.game.actors.get('RONIN').update({ 'system.wealth.value': 450 });
  nap.release(); await run; await w.settle();
  assert.deepEqual(books(w), [450, 600, 8, 0]); assert.equal(w.order('o1').state, 'refunded'); w.close();
});
test('the same for a settlement: a stalled client that was relieved does not pay a second time', async () => {
  const w = await world({ buyer: 1000 }); const gm2 = await w.join('gm2'); await w.place('o1');
  let n = 0; const nap = w.gm.hold((op) => op.op === 'updatePage' && Object.keys(op.changes).some((k) => k.endsWith('till.beat')) && ++n === 3);
  const run = w.gm.executor.reconcile(); await nap.arrived;
  await w.takeOver(gm2); assert.equal(w.order('o1', gm2).state, 'delivered'); assert.equal(w.eb('RONIN'), 500);
  await w.peon.game.actors.get('RONIN').update({ 'system.wealth.value': 400 });
  nap.release(); await run; await w.settle(); assert.deepEqual([w.eb('RONIN'), w.items('RONIN', 'o1'), w.bank('IVARS')], [400, 1, 3]); w.close();
});

for (const skew of [-600000, 600000]) test(`a computer clock ${skew < 0 ? 'ten minutes fast' : 'ten minutes slow'} never takes a living settlement for a dead one`, async () => {
  const w = await world({ skew, stuckMs: 400 }); const gm2 = await w.join('gm2'); await w.place('o1');
  const pay = stopAt(w.gm, 'beforeWallet'), run = w.gm.executor.reconcile(); await pay.arrived;
  await gm2.executor.reconcile(); await w.settle(); assert.equal(w.order('o1').resumes, 0); assert.equal(w.eb('RONIN'), 500);
  pay.release(); await run; await w.settle(); assert.equal(w.order('o1').state, 'delivered'); assert.deepEqual([...books(w), w.items('RONIN', 'o1')], [0, 600, 3, 0, 1]); w.close();
});

/* ---------------- withdrawing a refund request ---------------- */
const short = async (opts) => { const w = await paid(opts); await w.gm.game.actors.get('IVARS').update({ 'system.wealth.value': 10 }); return w; };
/** A deal with a 50eb margin, so the Fixer has something to give back. */
const margin = async () => { const w = await world({ buyer: 550 });
  await w.peon.store.append('request', 'o1', { customerActorId: 'RONIN', fixerActorId: 'IVARS', fixerUserId: 'steven', routeId: 'fixer:IVARS', line: { uuid: 'Compendium.sim.gear.Item.rifle', name: 'Assault Rifle', img: '', type: 'weapon', unitPrice: 500, qty: 1, unitSize: 1 }, total: 500, delivery: { kind: 'inventory' }, live: true });
  await w.steven.store.append('revise', 'o1', { rev: 1, total: 550, reason: 'Rush' }, 1); await w.peon.store.append('accept', 'o1', { rev: 1, total: 550 }, 1); await w.steven.store.append('fulfil', 'o1', { total: 550, rev: 1, hours: 5 }, 1);
  w.gm.executor.testing.failAfter = 'wallet'; await w.gm.executor.reconcile(); await w.settle(); await w.gm.executor.gmReview('o1'); await w.wait(80); return w; };
test('all or nothing: a Fixer who cannot cover it leaves everything as it was; the request can be withdrawn, then resumed', async () => {
  const w = await margin(); assert.deepEqual(books(w), [0, 650, 3, 0]); await w.gm.game.actors.get('IVARS').update({ 'system.wealth.value': 20 });
  await w.gm.executor.gmResolve('o1', 'refund'); await w.gm.executor.reconcile(); await w.settle();
  assert.equal(w.order('o1').state, 'reconcile'); assert.match(w.order('o1').reconcile.reason, /30eb short/); assert.deepEqual(books(w), [0, 20, 3, 0]); assert.equal(w.order('o1').began, false);
  assert.match(await told(w.gm.executor.gmResolve('o1', 'resume')), /Withdraw that request first/);
  assert.equal(await told(w.gm.executor.gmWithdraw('o1')), 'ok'); assert.equal(w.order('o1').state, 'review'); assert.deepEqual(books(w), [0, 20, 3, 0]);
  await w.gm.executor.reconcile(); assert.equal(w.order('o1').state, 'review'); // stays paused until a GM decides
  await w.gm.executor.gmResolve('o1', 'resume'); await w.gm.executor.reconcile(); await w.settle();
  assert.equal(w.order('o1').state, 'delivered'); assert.deepEqual([...books(w), w.items('RONIN', 'o1')], [0, 20, 3, 0, 1]); w.close();
});
test('withdrawn, topped up, refunded after all: once, and exactly', async () => {
  const w = await margin(); await w.gm.game.actors.get('IVARS').update({ 'system.wealth.value': 20 });
  await w.gm.executor.gmResolve('o1', 'refund'); await w.gm.executor.reconcile(); await w.gm.executor.gmWithdraw('o1');
  await w.gm.game.actors.get('IVARS').update({ 'system.wealth.value': 300 }); await w.gm.executor.gmResolve('o1', 'refund'); await w.gm.executor.reconcile(); await w.settle();
  assert.equal(w.order('o1').state, 'refunded'); assert.deepEqual(books(w), [550, 250, 8, 0]); w.close();
});
test('race A: a refund worker is at work → withdrawal refused, refund completes', async () => {
  const w = await paid(); const gm2 = await w.join('gm2'); await w.gm.executor.gmResolve('o1', 'refund');
  const work = stopAt(w.gm, 'beforeRefund'), run = w.gm.executor.reconcile(); await work.arrived;
  assert.match(await told(gm2.executor.gmWithdraw('o1')), /settling or refunding something right now/); assert.equal(w.order('o1').state, 'refunding');
  work.release(); await run; await w.settle(); assert.equal(w.order('o1').state, 'refunded'); assert.deepEqual(books(w), [550, 600, 8, 0]); w.close();
});
test('race B: the withdrawal gets in while a worker sleeps → the worker wakes up and gives nothing back', async () => {
  const w = await paid(); const gm2 = await w.join('gm2'); await w.gm.executor.gmResolve('o1', 'refund'); const start = books(w);
  const work = stopAt(w.gm, 'beforeRefund'), run = w.gm.executor.reconcile(); await work.arrived;
  assert.match(await told(gm2.executor.gmWithdraw('o1')), /right now/); await w.wait(90); // longer than the takeover delay
  assert.equal(await told(gm2.executor.gmWithdraw('o1')), 'ok');
  work.release(); await run; await w.settle(); assert.equal(w.order('o1').state, 'review'); assert.deepEqual(books(w), start); assert.equal(w.order('o1').began, false); w.close();
});
// B2: the worker's "begin" has left its computer but not reached the server. Whether the first withdrawal is refused or
// goes through depends only on how long the worker has been silent, so both are tested, each on purpose.
test('race B2, worker still counted as alive: the first withdrawal is refused, the next one wins, the late "begin" is refused by the server', async () => {
  const w = await paid(); const gm2 = await w.join('gm2'); await w.gm.executor.gmResolve('o1', 'refund'); const start = books(w);
  const late = w.gm.hold(isGate), run = w.gm.executor.reconcile(); await late.arrived;
  assert.match(await told(gm2.executor.gmWithdraw('o1')), /right now/); assert.equal(w.order('o1').state, 'refunding');
  await w.wait(90); assert.equal(await told(gm2.executor.gmWithdraw('o1')), 'ok');
  late.release(); await run; await w.settle(); assert.equal(w.s.refused, 1);
  assert.equal(w.order('o1').state, 'review'); assert.equal(w.order('o1').began, false); assert.deepEqual(books(w), start); w.close();
});
test('race B2, worker silent for longer than the takeover delay: the first withdrawal wins, a second finds nothing to withdraw, the late "begin" is refused', async () => {
  const w = await paid(); const gm2 = await w.join('gm2'); await w.gm.executor.gmResolve('o1', 'refund'); const start = books(w);
  const late = w.gm.hold(isGate), run = w.gm.executor.reconcile(); await late.arrived; await w.wait(90);
  assert.equal(await told(gm2.executor.gmWithdraw('o1')), 'ok'); assert.match(await told(gm2.executor.gmWithdraw('o1')), /no refund request to withdraw/);
  late.release(); await run; await w.settle(); assert.equal(w.s.refused, 1);
  assert.equal(w.order('o1').state, 'review'); assert.equal(w.order('o1').began, false); assert.deepEqual(books(w), start); w.close();
});
test('race B3: the other way round: the withdrawal is on its way when the refund begins → refused, refund exact', async () => {
  const w = await paid(); const gm2 = await w.join('gm2'); await w.gm.executor.gmResolve('o1', 'refund');
  const late = gm2.hold(isGate), ask = told(gm2.executor.gmWithdraw('o1')); await late.arrived;
  await w.takeOver(w.gm); assert.equal(w.order('o1').state, 'refunded'); late.release();
  assert.match(await ask, /began first/); await w.settle(); assert.equal(w.order('o1').state, 'refunded'); assert.deepEqual(books(w), [550, 600, 8, 0]); w.close();
});
/**
 * Stress: random delays and takeovers. The same seed gives the same rounds on every computer; other seeds explore other
 * orders. RFX_SEED=<n> starts elsewhere ("random" picks one), RFX_BATCHES=<n> runs more batches of 60. A failure names its round.
 */
const FIRST = process.env.RFX_SEED === 'random' ? Math.floor(Math.random() * 1e6) : Number(process.env.RFX_SEED ?? 7), BATCHES = Number(process.env.RFX_BATCHES ?? 5);
for (let b = 0; b < BATCHES; b++) test(`race, 60 rounds with random delays and takeovers (seed ${FIRST + b}): always exactly one of the two, books always exact`, async () => {
  const seen = { review: 0, refunded: 0 }; let seed = FIRST + b; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let i = 0; i < 60; i++) {
    const at = `seed ${FIRST + b}, round ${i}`;
    const w = await paid({ stuckMs: 8, latency: () => rnd() * 4 }); const gm2 = await w.join('gm2'); const start = books(w); await w.gm.executor.gmResolve('o1', 'refund'); await w.settle();
    const a = w.wait(rnd() * 45).then(() => w.gm.executor.reconcile()), ask = w.wait(rnd() * 15).then(() => told(gm2.executor.gmWithdraw('o1')));
    await a; const said = await ask; await w.settle(); await w.wait(20);
    if (w.order('o1').state === 'refunding') await w.takeOver(gm2);
    const st = w.order('o1').state; seen[st]++;
    if (st === 'review') { assert.equal(said, 'ok', at); assert.deepEqual(books(w), start, at); } else { assert.equal(st, 'refunded', at); assert.notEqual(said, 'ok', at); assert.deepEqual(books(w), [550, 600, 8, 0], at); }
    w.close();
  }
  console.log(`race rounds, seed ${FIRST + b}: ${JSON.stringify(seen)}`);
  assert.ok(seen.review > 8 && seen.refunded > 8, JSON.stringify(seen)); // both ways round must really have been exercised
});
/** A refund that was asked for and is held, because the Fixer cannot cover it. */
const heldRefund = async () => { const w = await margin(); const gm2 = await w.join('gm2'); await w.gm.game.actors.get('IVARS').update({ 'system.wealth.value': 20 }); await w.gm.executor.gmResolve('o1', 'refund'); await w.gm.executor.reconcile(); await w.settle(); return { w, gm2, start: books(w) }; };
for (const other of ['manual', 'refund']) for (const first of ['withdrawal', other]) test(`withdrawal against "${other}" in the same moment, the ${first} reaching the server first: that one counts, the other GM is told`, async () => {
  const { w, gm2, start } = await heldRefund();
  // Both GMs have confirmed on the same state and both requests are on their way; only then does either arrive.
  const mine = w.gm.hold(isGate), theirs = gm2.hold((op) => op.op === 'createPage' && op.data.flags[MOD].evt?.type === 'decide');
  const a = told(w.gm.executor.gmWithdraw('o1')), b = told(gm2.executor.gmResolve('o1', other, { note: 'Gone.' })); await Promise.all([mine.arrived, theirs.arrived]);
  const [one, two] = first === 'withdrawal' ? [mine, theirs] : [theirs, mine]; one.release(); await w.settle(); two.release();
  if (first === 'withdrawal') { assert.equal(await a, 'ok'); assert.match(await b, /already decided/); } else { assert.equal(await b, 'ok'); assert.match(await a, /decided first/); }
  await w.settle(); const o = w.order('o1');
  assert.equal(o.state, first === 'withdrawal' ? 'review' : other === 'manual' ? 'resolved' : 'refunding'); assert.equal(o.decisions, 2); assert.deepEqual(books(w), start); w.close();
});
test('withdrawal and another decision at every distance from each other: whatever a GM is told was done counted exactly once', async () => {
  const seen = new Set();
  for (const other of ['manual', 'refund']) for (let i = 0; i < 12; i++) {
    const { w, gm2, start } = await heldRefund();
    const [a, b] = await Promise.all([w.wait(i).then(() => told(w.gm.executor.gmWithdraw('o1'))), w.wait(11 - i).then(() => told(gm2.executor.gmResolve('o1', other, { note: 'Gone.' })))]); await w.settle();
    // Close together one of the two is refused. Far enough apart the second GM has seen the first one's result and acts on that: then both count, in order.
    const o = w.order('o1'), ok = (a === 'ok') + (b === 'ok'), at = `${other} ${i} ${o.state} ${a} / ${b}`; seen.add(ok);
    assert.ok(ok >= 1, at); assert.equal(o.decisions, 1 + ok, at); assert.deepEqual(books(w), start, at);
    if (ok === 1) assert.equal(o.state === 'review', a === 'ok', at); else assert.ok(['review', other === 'manual' ? 'resolved' : 'refunding'].includes(o.state), at);
    w.close();
  }
  assert.deepEqual([...seen].sort(), [1, 2]);
});
test('withdrawal is refused when an outcome is uncertain or the window is out of date', async () => {
  const w = await margin(); await w.gm.game.actors.get('IVARS').update({ 'system.wealth.value': 20 }); await w.gm.executor.gmResolve('o1', 'refund'); const old = w.gm.executor.assessOrder('o1').sig; await w.gm.executor.reconcile(); await w.settle();
  assert.match(await told(w.gm.executor.gmWithdraw('o1', old)), /changed while you were looking/);
  await w.gm.send({ op: 'deleteActor', id: 'IVARS' }); await w.settle();
  assert.match(await told(w.gm.executor.gmWithdraw('o1')), /stays where it is.*uncertain/); assert.equal(w.order('o1').state, 'reconcile');
  assert.match(await told(w.peon.executor.gmWithdraw('o1')), /Only a GM/); w.close();
});

/* ---------------- players, crews, privacy ---------------- */
test('private GM note: a GM reads it back; nothing a player\'s window, orders or receipts hold contains it', async () => {
  const w = await paid();
  await w.gm.executor.gmResolve('o1', 'manual', { note: 'Shipment intercepted.', gmNote: 'SECRET: Maelstrom has it' }); await w.settle();
  assert.deepEqual(w.gm.store.gmNotes('o1').map((n) => n.text), ['SECRET: Maelstrom has it']); assert.deepEqual(w.peon.store.gmNotes('o1'), []); assert.deepEqual(w.steven.store.gmNotes('o1'), []);
  const text = (x) => JSON.stringify(x);
  for (const [c, tab, id] of [[w.peon, 'orders', 'RONIN'], [w.steven, 'desk', 'IVARS'], [w.steven, 'orders', 'IVARS']]) {
    const app = c.ui.openFixer({ tab, actorId: id }), ctx = await app._prepareContext(); assert.equal(ctx.tab, tab);
    for (const x of [ctx, c.store.visibleOrders(), c.notices]) { assert.equal(text(x).includes('SECRET'), false); }
    const all = text([ctx.mine, ctx.desk]); assert.ok(all.includes('Shipment intercepted.')); assert.equal(/Kept:|received 50eb|"plan"|Log:/.test(all + text(c.store.visibleOrders())), false);
  }
  const g = await w.gm.ui.openFixer({ tab: 'gm' })._prepareContext(); assert.equal(g.all[0].priv[0].text, 'SECRET: Maelstrom has it');
  // The note is only in its own flag: not in a page's readable text, not in the decision, not in a wallet line.
  const ledger = Object.values(w.s.world.journals).flatMap((j) => Object.values(j.pages)); const holding = ledger.filter((p) => text(p).includes('SECRET'));
  assert.equal(holding.length, 1); assert.equal(holding[0].flags[MOD].evt.type, 'gmnote'); assert.equal(holding[0].text.content.includes('SECRET'), false); assert.equal(text(w.s.world.actors).includes('SECRET'), false);
  w.close();
});
test('the window keeps whole days and banked work hours apart, for the player\'s own character only', async () => {
  const w = await world({ days: 7, buyer: 5000 }); await w.request('o1');
  let c = await w.steven.ui.openFixer({ tab: 'desk' })._prepareContext();
  assert.deepEqual([c.time.name, c.time.days, c.time.bank, c.time.potential], ['Ivars', 7, 0, 56]); assert.equal(c.accounts, undefined, 'the hours are in the header; the panel left the Desk in 0.18.0'); assert.match(c.desk.todo[0].job, /This takes 5h\. You have 7 downtime days, and will have 6 downtime days and 3h left/);
  await w.steven.store.append('fulfil', 'o1', { total: 500, rev: 0, hours: 5 }); await w.gm.executor.reconcile(); await w.settle(); c = await w.steven.ui.openFixer({ tab: 'desk' })._prepareContext(); assert.deepEqual([c.time.days, c.time.bank], [6, 3]);
  assert.equal(JSON.stringify(await w.peon.ui.openFixer({ tab: 'orders' })._prepareContext()).includes('banked'), false); w.close();
});
test('crews: a buyer outside the Fixer\'s crew, or a character that is not theirs, gets nothing settled', async () => {
  const w = await world(); const alex = await w.join('alex');
  const line = { uuid: KEVLAR.uuid, name: 'Kevlar', img: '', type: 'armor', unitPrice: 50, qty: 1, unitSize: 1 }, base = { line, total: 50, delivery: { kind: 'inventory' }, live: true };
  await alex.store.append('request', 'x1', { ...base, customerActorId: 'ALEX', fixerActorId: 'IVARS', fixerUserId: 'steven', routeId: 'fixer:IVARS' }); await w.steven.store.append('fulfil', 'x1', { total: 50, rev: 0 });
  await alex.store.append('request', 'x2', { ...base, customerActorId: 'RONIN', fixerActorId: null, fixerUserId: null, routeId: 'retail' });
  assert.match(await told(alex.game.actors.get('RONIN').update({ 'system.wealth.value': 0 })), /permission/);
  await w.gm.executor.reconcile(); await w.settle();
  assert.match(w.order('x1').reason, /not in the same commerce group/); assert.equal(w.order('x2').state, 'ready'); assert.equal(w.order('x2').waiting.kind, 'identity'); assert.deepEqual([w.eb('RONIN'), w.eb('ALEX'), w.eb('IVARS')], [500, 900, 600]);
  assert.equal(alex.store.visibleOrders().length, 2); assert.equal(w.peon.store.visibleOrders().length, 0); w.close();
});
for (const how of ['edit', 'delete']) for (const whose of ['request', 'fulfil']) test(`a player's ${how} of the ${whose} after paying hides nothing: refundable, not closable, not resumable`, async () => {
  const w = await world(); await w.place('o1'); w.gm.executor.testing.failAfter = 'wallet'; await w.gm.executor.reconcile(); await w.settle(); await w.wait(80);
  const c = whose === 'request' ? w.peon : w.steven, page = [...c.store.outboxOf(c.userId).pages][0]; await (how === 'edit' ? page.update({ name: 'x' }) : page.delete()); await w.settle();
  await w.gm.executor.reconcile(); const o = w.order('o1'); assert.equal(o.state, 'attention'); assert.equal(w.gm.executor.assessOrder('o1').a.anything, true);
  assert.match(await told(w.gm.executor.gmDecide(o, 'close')), /already committed/); assert.match(await told(w.gm.executor.gmResolve('o1', 'resume')), /changed or removed/);
  await w.gm.executor.gmResolve('o1', 'refund'); await w.gm.executor.reconcile(); await w.settle();
  assert.equal(w.order('o1').state, 'refunded'); assert.deepEqual(books(w), [500, 600, 8, 0]); w.close();
});
test('other orders carry on while one is held', async () => {
  const w = await margin(); await w.gm.game.actors.get('IVARS').update({ 'system.wealth.value': 20 }); await w.gm.executor.gmResolve('o1', 'refund'); await w.gm.executor.reconcile();
  await w.gm.game.actors.get('RONIN').update({ 'system.wealth.value': 60 }); await w.retail('r1'); await w.gm.executor.reconcile(); await w.settle();
  assert.equal(w.order('r1').state, 'delivered'); assert.equal(w.order('o1').state, 'reconcile'); assert.equal(w.eb('RONIN'), 10); w.close();
});

/* ---------------- 0.5.1: who may trade as whom ---------------- */
const lend = (w, actor, map) => w.gm.send({ op: 'updateActors', updates: [{ _id: actor, ...Object.fromEntries(Object.entries(map).map(([u, l]) => [`ownership.${u}`, l])) }] });
const can = async (c, actorId) => { const ctx = await c.ui.openFixer({ tab: 'orders', actorId })._prepareContext(); return (ctx.chars ?? (ctx.actor ? [ctx.actor] : [])).map((x) => x.id).sort(); };
const crew = (...members) => [{ id: 'c', name: 'C', members: members.map(([userId, actorId, character = actorId]) => ({ userId, actorId, character })) }];
test('the shop offers the assigned character and paired alternates; not a lent sheet, not a party sheet, whoever else owns them', async () => {
  const w = await world(); await lend(w, 'RONIN', { alex: 3, steven: 3 }); await lend(w, 'ALEX', { peon: 3 }); await w.settle();
  assert.deepEqual(await can(w.peon), ['RONIN']);                                   // Alex' sheet is only lent; Ronin having three owners is fine
  assert.deepEqual(await can(w.steven), ['IVARS']);
  await w.gm.send({ op: 'world', key: 'registry', value: crew(['peon', null, 'ALEX']) }); assert.deepEqual(await can(w.peon), ['RONIN']); // worked out automatically: not a pairing
  await w.gm.send({ op: 'world', key: 'registry', value: crew(['peon', 'ALEX']) }); assert.deepEqual(await can(w.peon), ['ALEX', 'RONIN']);
  await lend(w, 'ALEX', { peon: 0 }); assert.deepEqual(await can(w.peon), ['RONIN']); // paired, but no longer owned
  for (const reg of [null, []]) { await w.gm.send({ op: 'world', key: 'registry', value: reg }); assert.deepEqual(await can(w.peon), ['RONIN']); }
  await w.gm.send({ op: 'user', id: 'peon', changes: { character: null } }); assert.deepEqual(await can(w.peon), []); w.close();
});
test('no crews, no groups, no registry: the assigned character still buys retail, and only retail', async () => {
  const w = await world(); await w.gm.send({ op: 'setting', key: 'groups', value: [] }); await w.retail('r'); await w.place('f'); await w.gm.executor.reconcile(); await w.settle();
  assert.equal(w.order('r').state, 'delivered'); assert.equal(w.order('f').state, 'attention'); assert.match(w.order('f').reason, /same commerce group/); w.close();
});
test('a request sent anyway for a lent character is held with nothing moved, and goes on once a GM pairs them', async () => {
  const w = await world(); const alex = await w.join('alex'); await lend(w, 'RONIN', { alex: 3 }); await w.retail('x', KEVLAR, 1, alex); await w.gm.executor.reconcile(); await w.settle();
  const o = w.order('x'); assert.equal(o.waiting.kind, 'identity'); assert.equal(o.attempt, 0); assert.equal(w.eb('RONIN'), 500); assert.ok(w.gm.orders.gmQueue([o]).length);
  await w.gm.send({ op: 'world', key: 'registry', value: crew(['alex', 'RONIN']) }); await w.gm.executor.reconcile(); await w.settle(); assert.equal(w.order('x').state, 'delivered'); assert.equal(w.eb('RONIN'), 450); w.close();
});
test('access taken away while an order waits: held; given back: settles. Before the hours, before the money, and after it', async () => {
  const w = await world({ buyer: 5000, days: 9 }); await w.place('a'); await lend(w, 'RONIN', { peon: 0 }); await w.gm.executor.reconcile(); await w.settle();
  assert.equal(w.order('a').waiting.kind, 'identity'); assert.equal(w.eb('RONIN'), 5000); assert.equal(w.peon.store.visibleOrders().length, 1); // still sees their order
  await lend(w, 'RONIN', { peon: 3 }); await w.gm.executor.reconcile(); await w.settle(); assert.equal(w.order('a').state, 'delivered');
  // Hours spent, then access goes: parked for a GM, nothing paid; access back: carries on by itself, hours not charged twice.
  await w.place('b'); w.gm.executor.testing.beforeWallet = () => lend(w, 'RONIN', { peon: 0 }); await w.gm.executor.reconcile(); await w.settle();
  let o = w.order('b'); assert.equal(o.paused.kind, 'identity'); assert.deepEqual(o.steps, { time: true }); assert.equal(w.eb('RONIN'), 4500); assert.equal(w.gm.orders.gmQueue([o]).length, 1); const bank = [w.bank('IVARS'), w.daysOf('IVARS')];
  await w.gm.executor.reconcile(); assert.equal(w.order('b').resumes, 0); await lend(w, 'RONIN', { peon: 3 }); await w.gm.executor.reconcile(); await w.settle();
  assert.equal(w.order('b').state, 'delivered'); assert.equal(w.eb('RONIN'), 4000); assert.deepEqual([w.bank('IVARS'), w.daysOf('IVARS')], bank);
  // Or the GM refunds it while access is gone.
  await w.place('c'); w.gm.executor.testing.beforeWallet = () => lend(w, 'RONIN', { peon: 0 }); const before = w.bank('IVARS') + 8 * w.daysOf('IVARS'); await w.gm.executor.reconcile(); await w.settle(); await w.gm.executor.gmReview('c'); await w.gm.executor.gmResolve('c', 'refund'); await w.gm.executor.reconcile(); await w.settle();
  assert.equal(w.order('c').state, 'refunded'); assert.equal(w.bank('IVARS') + 8 * w.daysOf('IVARS'), before);
  // Paid, then access goes: the goods are owed and arrive.
  await lend(w, 'RONIN', { peon: 3 }); await w.place('d'); w.gm.executor.testing.beforeItem = () => lend(w, 'RONIN', { peon: 0 }); await w.gm.executor.reconcile(); await w.settle();
  o = w.order('d'); assert.equal(o.state, 'delivered'); assert.equal(w.items('RONIN', 'd'), 1); w.close();
});
test('Fixer desk: someone the Fixer is lent to gets no desk, is never chosen as the Fixer, and cannot fulfil; the real one is untouched', async () => {
  const w = await world({ days: 5, buyer: 5000 }); const alex = await w.join('alex'); await lend(w, 'IVARS', { alex: 3 });
  await w.gm.send({ op: 'setting', key: 'groups', value: [{ id: 'a', name: 'A', members: [{ userId: 'peon', actorId: 'RONIN' }], fixerActorIds: ['IVARS'] }] }); // a GM exception used to take the first owner found
  assert.equal((await alex.ui.openFixer({ tab: 'desk' })._prepareContext()).tabs.some((t) => t.id === 'desk'), false);
  const off = w.peon.ui.openFixer({ tab: 'shop' }); await off._prepareContext(); const via = off._rows.find((r) => r.name === 'Assault Rifle').av.offers; assert.deepEqual(via.map((x) => x.fixerActorId), ['IVARS']);
  await w.request('o1'); await alex.store.append('fulfil', 'o1', { total: 500, rev: 0 }); await w.settle(); assert.equal(w.order('o1').state, 'requested');
  // The Fixer loses access mid-job: held. The desk stays, so they can still see their job.
  await w.steven.store.append('fulfil', 'o1', { total: 500, rev: 0, hours: 5 }); await lend(w, 'IVARS', { steven: 0 }); await w.gm.executor.reconcile(); await w.settle();
  assert.equal(w.order('o1').waiting.kind, 'identity'); assert.match(w.order('o1').waiting.private.gm, /no longer owned/); assert.equal((await w.steven.ui.openFixer({ tab: 'desk' })._prepareContext()).tab, 'desk'); assert.equal(w.peon.store.visibleOrders()[0].waiting.private, null);
  await lend(w, 'IVARS', { steven: 3 }); await w.gm.executor.reconcile(); await w.settle(); assert.equal(w.order('o1').state, 'delivered'); w.close();
});

/* ---------------- 0.5.4: what the shop says matches what the player can do ---------------- */
test('shop guidance: no character → look only, nothing to buy with; no Fixer → retail only; a Fixer → both', async () => {
  const w = await world(); const shop = async (c, pick) => { const app = c.ui.openFixer({ tab: 'shop' }); app.picked = pick ?? null; return app._prepareContext(); };
  let c = await shop(w.peon); assert.equal(c.noShopper, false); assert.match(c.hint, /buy yourself; your crew's Fixer can get more/);
  await w.gm.send({ op: 'user', id: 'peon', changes: { character: null } }); await w.gm.send({ op: 'setting', key: 'groups', value: [] }); await w.settle();
  c = await shop(w.peon, KEVLAR.uuid); assert.equal(c.noShopper, true); assert.ok(c.rows.length > 0); assert.match(c.hint, /look around/); assert.equal(/buy yourself|Pick something on the left/.test(c.hint), false);
  assert.equal(c.detail.price, '50eb'); assert.equal(c.detail.button, null);
  await w.gm.send({ op: 'user', id: 'peon', changes: { character: 'RONIN' } }); await w.settle();
  c = await shop(w.peon, KEVLAR.uuid); assert.equal(c.noShopper, false); assert.match(c.hint, /none is set up yet/); assert.match(c.detail.button, /^Buy/); w.close();
});
