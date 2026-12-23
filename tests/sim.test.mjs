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
  assert.deepEqual(c.accounts.map((a) => [a.name, a.days, a.bank, a.potential]), [['Ivars', 7, 0, 56]]); assert.match(c.desk.todo[0].job, /Draws 1 downtime day\. Leaves 6 downtime days and 3h banked/);
  await w.steven.store.append('fulfil', 'o1', { total: 500, rev: 0, hours: 5 }); await w.gm.executor.reconcile(); await w.settle(); c = await w.steven.ui.openFixer({ tab: 'desk' })._prepareContext(); assert.deepEqual([c.accounts[0].days, c.accounts[0].bank], [6, 3]);
  assert.equal(JSON.stringify(await w.peon.ui.openFixer({ tab: 'orders' })._prepareContext()).includes('banked'), false); w.close();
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
