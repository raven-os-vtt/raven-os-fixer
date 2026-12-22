/** The real executor, store and window code on a simulated Foundry with several clients (tests/sim/). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { world, MOD, KEVLAR } from './sim/world.mjs';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const told = async (p) => { try { await p; return 'ok'; } catch (e) { return e.message; } };
/** Paid (buyer 550 → 0, Fixer +50, 5h spent, 3h banked), then paused. */
const paid = async (opts = {}) => { const w = await world({ buyer: 550, ...opts }); await w.pausedAfter('o1', 'wallet', { total: 500 }); return w; };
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
  await w.gm.executor.gmResolve('o1', 'refund'); w.gm.executor.testing.failAfterRefund = at; await w.gm.executor.reconcile(); w.gm.close(); await wait(90);
  assert.match(await told(gm2.executor.gmWithdraw('o1')), /already begun/);
  assert.match(await told(gm2.executor.gmResolve('o1', 'resume')), /no longer waiting/);
  await w.takeOver(gm2); await gm2.executor.reconcile(); await w.settle();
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
  let go; w.gm.executor.testing.beforeWallet = () => new Promise((r) => { go = r; }); const run = w.gm.executor.reconcile(); while (!go) await wait(2);
  await gm2.executor.reconcile(); await w.settle(); assert.equal(w.order('o1').resumes, 0); assert.equal(w.eb('RONIN'), 500);
  go(); await run; await w.settle(); assert.equal(w.order('o1').state, 'delivered'); assert.deepEqual([...books(w), w.items('RONIN', 'o1')], [0, 600, 3, 0, 1]); w.close();
});

/* ---------------- withdrawing a refund request ---------------- */
const short = async (opts) => { const w = await paid(opts); await w.gm.game.actors.get('IVARS').update({ 'system.wealth.value': 10 }); return w; };
/** A deal with a 50eb margin, so the Fixer has something to give back. */
const margin = async () => { const w = await world({ buyer: 550 });
  await w.peon.store.append('request', 'o1', { customerActorId: 'RONIN', fixerActorId: 'IVARS', fixerUserId: 'steven', routeId: 'fixer:IVARS', line: { uuid: 'Compendium.sim.gear.Item.rifle', name: 'Assault Rifle', img: '', type: 'weapon', unitPrice: 500, qty: 1, unitSize: 1 }, total: 500, delivery: { kind: 'inventory' }, live: true });
  await w.steven.store.append('revise', 'o1', { rev: 1, total: 550, reason: 'Rush' }, 1); await w.peon.store.append('accept', 'o1', { rev: 1, total: 550 }, 1); await w.steven.store.append('fulfil', 'o1', { total: 550, rev: 1, hours: 5 }, 1);
  w.gm.executor.testing.failAfter = 'wallet'; await w.gm.executor.reconcile(); await w.settle(); await w.gm.executor.gmReview('o1'); await wait(80); return w; };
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
  const w = await paid(); const gm2 = await w.join('gm2'); await w.gm.executor.gmResolve('o1', 'refund'); gm2.executor.testing.stuckMs = 30000;
  let go; w.gm.executor.testing.beforeRefund = () => new Promise((r) => { go = r; });
  const run = w.gm.executor.reconcile(); while (!go) await wait(2);
  assert.match(await told(gm2.executor.gmWithdraw('o1')), /settling or refunding something right now/); assert.equal(w.order('o1').state, 'refunding');
  go(); await run; await w.settle(); assert.equal(w.order('o1').state, 'refunded'); assert.deepEqual(books(w), [550, 600, 8, 0]); w.close();
});
test('race B: the withdrawal gets in while a worker sleeps → the worker wakes up and gives nothing back', async () => {
  const w = await paid(); const gm2 = await w.join('gm2'); await w.gm.executor.gmResolve('o1', 'refund'); const start = books(w);
  let go; w.gm.executor.testing.beforeRefund = () => new Promise((r) => { go = r; });
  const run = w.gm.executor.reconcile(); while (!go) await wait(2);
  assert.match(await told(gm2.executor.gmWithdraw('o1')), /right now/); await wait(90);  // longer than the takeover delay
  assert.equal(await told(gm2.executor.gmWithdraw('o1')), 'ok');
  go(); await run; await w.settle(); assert.equal(w.order('o1').state, 'review'); assert.deepEqual(books(w), start); assert.equal(w.order('o1').began, false); w.close();
});
test('race B2: the worker\'s "begin" is already on its way when the withdrawal lands → refused by the server', async () => {
  const w = await paid(); const gm2 = await w.join('gm2'); await w.gm.executor.gmResolve('o1', 'refund'); const start = books(w);
  const late = w.gm.hold((op) => op.op === 'createPage' && op.data.flags[MOD].evt?.type === 'rgate'); const run = w.gm.executor.reconcile(); await late.arrived; await told(gm2.executor.gmWithdraw('o1')); await wait(90);
  assert.equal(await told(gm2.executor.gmWithdraw('o1')), 'ok'); late.release(); await run; await w.settle();
  assert.equal(w.order('o1').state, 'review'); assert.deepEqual(books(w), start); w.close();
});
test('race B3: the other way round: the withdrawal is on its way when the refund begins → refused, refund exact', async () => {
  const w = await paid(); const gm2 = await w.join('gm2'); await w.gm.executor.gmResolve('o1', 'refund');
  const late = gm2.hold((op) => op.op === 'createPage' && op.data.flags[MOD].evt?.type === 'rgate'); const ask = told(gm2.executor.gmWithdraw('o1')); await late.arrived;
  await w.takeOver(w.gm); assert.equal(w.order('o1').state, 'refunded'); late.release();
  assert.match(await ask, /began first/); await w.settle(); assert.equal(w.order('o1').state, 'refunded'); assert.deepEqual(books(w), [550, 600, 8, 0]); w.close();
});
test('race, 60 rounds with random delays and takeovers: always exactly one of the two, books always exact', async () => {
  const seen = { review: 0, refunded: 0 }; let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let i = 0; i < 60; i++) {
    const w = await paid({ stuckMs: 8, latency: () => rnd() * 4 }); const gm2 = await w.join('gm2'); const start = books(w); await w.gm.executor.gmResolve('o1', 'refund'); await w.settle();
    const a = wait(rnd() * 45).then(() => w.gm.executor.reconcile()), b = wait(rnd() * 15).then(() => told(gm2.executor.gmWithdraw('o1')));
    await a; const said = await b; await w.settle(); await wait(20);
    if (w.order('o1').state === 'refunding') await w.takeOver(gm2);
    const st = w.order('o1').state; seen[st]++;
    if (st === 'review') { assert.equal(said, 'ok'); assert.deepEqual(books(w), start); } else { assert.equal(st, 'refunded'); assert.notEqual(said, 'ok'); assert.deepEqual(books(w), [550, 600, 8, 0]); }
    w.close();
  }
  assert.ok(seen.review > 8 && seen.refunded > 8, JSON.stringify(seen)); console.log(`race rounds: ${JSON.stringify(seen)}`);
});
test('withdrawal against another decision in the same moment: one GM is told it did not count', async () => {
  for (const other of ['manual', 'refund']) for (let i = 0; i < 6; i++) {
    const w = await margin(); const gm2 = await w.join('gm2'); await w.gm.game.actors.get('IVARS').update({ 'system.wealth.value': 20 }); await w.gm.executor.gmResolve('o1', 'refund'); await w.gm.executor.reconcile(); await w.settle(); const start = books(w);
    const [a, b] = await Promise.all([wait(i).then(() => told(w.gm.executor.gmWithdraw('o1'))), wait(5 - i).then(() => told(gm2.executor.gmResolve('o1', other, { note: 'Gone.' })))]); await w.settle();
    const st = w.order('o1').state;
    assert.equal(a === 'ok', st === 'review' , `${other} ${i} ${st} ${a} / ${b}`); assert.equal(b === 'ok', st !== 'review', `${other} ${i} ${st} ${a} / ${b}`); assert.deepEqual(books(w), start); w.close();
  }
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
test('crews: a buyer outside the Fixer\'s crew, or a character that is not theirs, gets nothing settled', async () => {
  const w = await world(); const alex = await w.join('alex');
  const line = { uuid: KEVLAR.uuid, name: 'Kevlar', img: '', type: 'armor', unitPrice: 50, qty: 1, unitSize: 1 }, base = { line, total: 50, delivery: { kind: 'inventory' }, live: true };
  await alex.store.append('request', 'x1', { ...base, customerActorId: 'ALEX', fixerActorId: 'IVARS', fixerUserId: 'steven', routeId: 'fixer:IVARS' }); await w.steven.store.append('fulfil', 'x1', { total: 50, rev: 0 });
  await alex.store.append('request', 'x2', { ...base, customerActorId: 'RONIN', fixerActorId: null, fixerUserId: null, routeId: 'retail' });
  assert.match(await told(alex.game.actors.get('RONIN').update({ 'system.wealth.value': 0 })), /permission/);
  await w.gm.executor.reconcile(); await w.settle();
  assert.match(w.order('x1').reason, /not in the same commerce group/); assert.match(w.order('x2').reason, /does not own/); assert.deepEqual([w.eb('RONIN'), w.eb('ALEX'), w.eb('IVARS')], [500, 900, 600]);
  assert.equal(alex.store.visibleOrders().length, 2); assert.equal(w.peon.store.visibleOrders().length, 0); w.close();
});
for (const how of ['edit', 'delete']) for (const whose of ['request', 'fulfil']) test(`a player's ${how} of the ${whose} after paying hides nothing: refundable, not closable, not resumable`, async () => {
  const w = await world(); await w.place('o1'); w.gm.executor.testing.failAfter = 'wallet'; await w.gm.executor.reconcile(); await w.settle(); await wait(80);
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
