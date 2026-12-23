/**
 * Q-01: characters, crews and loans in the Fixer. The real Fixer and the real Interface Core (tests/vendor) on a simulated
 * Foundry. Peon plays RONIN, Steven the Fixer IVARS, Alex ALEX; group "a" pairs the first two.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { world, MOD, CORE, KEVLAR, RIFLE } from './sim/world.mjs';
const told = async (p) => { try { await p; return 'ok'; } catch (e) { return e.message; } };
const own = async (w, actor, map) => { await w.gm.send({ op: 'updateActors', updates: [{ _id: actor, ...Object.fromEntries(Object.entries(map).map(([u, l]) => [`ownership.${u}`, l])) }] }); await w.settle(); };
const groups = async (w, value) => { await w.gm.send({ op: 'setting', key: 'groups', value }); await w.gm.identity.tick('groups'); await w.settle(); };
const pass = async (w, c = w.gm) => { await c.executor.reconcile(); await w.settle(); };
const gmId = async (w, req) => { const r = await w.gm.identity.gmDo(req); await w.settle(); return r; };
const can = async (c, tab = 'orders') => { const x = await c.ui.openFixer({ tab })._prepareContext(); return (x.chars ?? (x.actor ? [x.actor] : [])).map((a) => a.id).sort(); };
const confirm = async (w, c, id, side) => { const o = w.order(id); await c.store.append('confirm', id, { side }, o.suspended.rev); await w.settle(); };
const sides = (o) => Object.fromEntries(Object.entries(o.suspended?.sides ?? {}).map(([k, s]) => [k, s.confirmed ? 'yes' : s.code]));
const G = `${MOD}:a`, days = (actorId) => ({ events: [{ id: `aw-${actorId}`, actorId, kind: 'award', days: 1 }], activities: [] });
const char = (name, owner, eb = 1000, items = []) => ({ name, type: 'character', ownership: { default: 0, [owner]: 3 }, system: { wealth: { value: eb, transactions: [] } }, flags: {}, items });
const operator = (rank) => [{ _id: `op${rank}`, type: 'role', name: 'Fixer', system: { mainRoleAbility: 'Operator', rank } }];
const ask = async (w, c, req) => { await c.identity.request(req); await w.settle(); await w.gm.identity.tick('ask'); await w.settle(); return structuredClone(c.identity.lastResult()); };
const offers = async (c) => { const app = c.ui.openFixer({ tab: 'shop' }); await app._prepareContext(); return app._rows.find((r) => r.name === 'Assault Rifle').av.offers; };

/* ================ who is offered what ================ */
test('the shop offers a player\'s own character and added alternates; not a lent sheet, whoever else owns the own one', async () => {
  const w = await world({ change: (x) => { x.actors.ALT = char('Alt', 'peon'); } }); await own(w, 'RONIN', { alex: 3, steven: 3 }); await own(w, 'ALEX', { peon: 3 });
  assert.deepEqual(await can(w.peon), ['RONIN']); assert.deepEqual(await can(w.steven), ['IVARS']);
  await w.peon.send({ op: 'user', id: 'peon', changes: { character: 'ALEX' } }); await w.settle(); await w.gm.identity.tick(); assert.deepEqual(await can(w.peon), ['RONIN']); // he assigns the lent sheet to himself
  assert.equal((await ask(w, w.peon, { op: 'add', actorId: 'ALT', scopeId: G, confirm: true })).ok, true); assert.deepEqual(await can(w.peon), ['ALT', 'RONIN']);
  await own(w, 'ALT', { peon: 0 }); assert.deepEqual(await can(w.peon), ['RONIN']); w.close();
});
test('the window follows the character chosen under Manage characters, names the crew, and says who an alternate is', async () => {
  const w = await world({ change: (x) => { x.actors.ALT = char('Alt', 'peon'); } }); await ask(w, w.peon, { op: 'add', actorId: 'ALT', scopeId: G, confirm: true });
  const app = w.peon.ui.openFixer({ tab: 'shop' }); let c = await app._prepareContext(); assert.equal(c.actor.id, 'RONIN'); assert.deepEqual(c.chars.map((x) => x.name), ['Ronin', 'Alt · alternate']); assert.equal(c.forWhom, 'Ronin · A'); assert.equal(c.manage, true);
  await w.peon.identity.setActive('ALT'); await w.settle(); c = await app._prepareContext(); assert.equal(c.actor.id, 'ALT'); assert.equal(c.forWhom, 'Alt · A');
  assert.equal(w.peon.identity.decideNow({ userId: 'peon', actorId: 'ALT', action: 'retail' }).how, 'chosen'); await w.peon.identity.setActive('ALEX'); await w.settle(); c = await app._prepareContext(); assert.equal(c.actor.id, 'ALT'); w.close(); // choosing one you may not use changes nothing
});
test('shop guidance: no character → look only, nothing to buy with; no Fixer → retail only; a Fixer → both', async () => {
  const shop = async (c, pick) => { const app = c.ui.openFixer({ tab: 'shop' }); app.picked = pick ?? null; return app._prepareContext(); };
  let w = await world(), c = await shop(w.peon); assert.equal(c.noShopper, false); assert.match(c.hint, /buy yourself; your crew's Fixer can get more/);
  await groups(w, []); c = await shop(w.peon, KEVLAR.uuid); assert.equal(c.noShopper, false); assert.match(c.hint, /none is set up yet/); assert.match(c.detail.button, /^Buy/); w.close();
  w = await world({ change: (x) => { x.users.peon.character = null; x.settings[`${MOD}.groups`] = []; } });
  c = await shop(w.peon, KEVLAR.uuid); assert.equal(c.noShopper, true); assert.ok(c.rows.length > 0); assert.match(c.hint, /look around/); assert.equal(/buy yourself|Pick something on the left/.test(c.hint), false); assert.equal(c.detail.price, '50eb'); assert.equal(c.detail.button, null); w.close();
});
test('one player, two characters, two campaigns: no Fixer, order or character leaks through the shared player', async () => {
  // Peon plays RONIN in A and NEON (a Fixer) in B. Steven's IVARS is A's Fixer. Alex is in B only.
  const w = await world({ change: (x) => { x.actors.NEON = char('Neon', 'peon', 1000, operator(4)); } });
  await groups(w, [{ id: 'a', name: 'A', members: [{ userId: 'peon', actorId: 'RONIN' }, { userId: 'steven', actorId: 'IVARS' }] }, { id: 'b', name: 'B', members: [{ userId: 'peon', actorId: 'NEON' }, { userId: 'alex', actorId: 'ALEX' }] }]);
  const alex = await w.join('alex'), f = (c, u, a) => c.crew.fixersFor(u, a).map((x) => x.actorId);
  assert.deepEqual(f(w.peon, 'peon', 'RONIN'), ['IVARS']); assert.deepEqual(f(w.peon, 'peon', 'NEON'), []); // never his own other character, nor A's Fixer
  assert.deepEqual(f(alex, 'alex', 'ALEX'), ['NEON']); assert.deepEqual(f(alex, 'peon', 'RONIN'), []); assert.deepEqual(w.peon.crew.myFixers().map((x) => x.actorId), ['NEON']);
  // Forced across: Ronin asks through B, Neon asks Ivars in A. Both held, nothing moved.
  const line = { uuid: RIFLE.uuid, name: 'Rifle', img: '', type: 'weapon', unitPrice: 500, qty: 1, unitSize: 1 }, base = { line, total: 500, delivery: { kind: 'inventory' }, live: true, fixerActorId: 'IVARS', fixerUserId: 'steven', routeId: 'fixer:IVARS' };
  await w.peon.store.append('request', 'x1', { ...base, customerActorId: 'RONIN', scopeId: `${MOD}:b` }); await w.peon.store.append('request', 'x2', { ...base, customerActorId: 'NEON', scopeId: G }); await w.settle(); await pass(w);
  assert.deepEqual(sides(w.order('x1')), { customer: 'not-enrolled', fixer: 'not-in-crew' }); assert.deepEqual(sides(w.order('x2')), { customer: 'not-enrolled' }); assert.equal(w.eb('RONIN'), 500); w.close();
});
test('a player\'s own two characters cannot trade with each other through a Fixer order, even when sent past the window', async () => {
  const w = await world({ change: (x) => { x.actors.NEON = char('Neon', 'peon', 1000, operator(6)); x.settings[`${MOD}.liveActors`].push('NEON'); x.crew.NEON = days('NEON'); } }); await ask(w, w.peon, { op: 'add', actorId: 'NEON', scopeId: G, confirm: true });
  assert.deepEqual((await offers(w.peon)).map((o) => o.fixerActorId), ['IVARS']);
  await w.peon.store.append('request', 'x', { customerActorId: 'RONIN', fixerActorId: 'NEON', fixerUserId: 'peon', routeId: 'fixer:NEON', scopeId: G, line: { uuid: RIFLE.uuid, name: 'Rifle', img: '', type: 'weapon', unitPrice: 500, qty: 1, unitSize: 1 }, total: 500, delivery: { kind: 'inventory' }, live: true }); await w.peon.store.append('fulfil', 'x', { total: 500, rev: 0 }); await w.settle(); await pass(w);
  assert.deepEqual(sides(w.order('x')), { customer: 'self' }); assert.deepEqual([w.eb('RONIN'), w.eb('NEON')], [500, 1000]); await w.retail('r', KEVLAR, 1, w.peon, 'NEON'); await pass(w); assert.equal(w.order('r').state, 'delivered'); w.close(); // ordinary retail is fine
});

/* ================ held before anything is committed ================ */
test('ACCEPTANCE the right is lost while an order waits: held, nothing spent; giving it back is not enough; a fresh yes is', async () => {
  const w = await world(); await w.place('a'); await own(w, 'RONIN', { peon: 0 }); await pass(w); let o = w.order('a');
  assert.deepEqual(sides(o), { customer: 'not-owner' }); assert.equal(o.attempt, 0); assert.deepEqual([w.eb('RONIN'), w.eb('IVARS'), w.daysOf('IVARS')], [500, 600, 1]); assert.equal(w.gm.orders.gmQueue([o]).length, 0); // no work for the GM
  let v = (await w.peon.ui.openFixer({ tab: 'orders' })._prepareContext()).mine[0]; assert.equal(v.label, 'On hold: confirm again'); assert.equal(v.can.confirm, false); assert.match(v.note, /owner access/); assert.equal(v.can.cancel, true);
  assert.match((await w.steven.ui.openFixer({ tab: 'desk' })._prepareContext()).desk.rest[0].note, /Waiting for Ronin's player/); assert.equal(w.steven.store.visibleOrders()[0].suspended.sides.customer.code, null);
  await own(w, 'RONIN', { peon: 3 }); await pass(w); await pass(w); assert.equal(w.order('a').state, 'ready'); assert.equal(w.eb('RONIN'), 500);
  v = (await w.peon.ui.openFixer({ tab: 'orders' })._prepareContext()).mine[0]; assert.equal(v.can.confirm, true); await confirm(w, w.peon, 'a', 'customer'); await pass(w);
  o = w.order('a'); assert.equal(o.state, 'delivered'); assert.deepEqual([w.eb('RONIN'), w.items('RONIN', 'a')], [0, 1]); assert.equal(o.bound.buyer.userId, 'peon'); assert.equal(o.binds, 1); w.close(); // bound when it was first in order
});
test('gone for a moment only: noticed all the same', async () => {
  const w = await world(); await w.place('a'); await Promise.all([own(w, 'RONIN', { peon: 0 }), own(w, 'RONIN', { peon: 3 })]); await pass(w); assert.deepEqual(sides(w.order('a')), { customer: 'not-owner' }); assert.equal(w.eb('RONIN'), 500); w.close();
});
test('every stage before commitment is held: requested, revised offer, awaiting approval; and the other side loses its right as well', async () => {
  const w = await world({ buyer: 5000, change: (x) => { x.settings[`${MOD}.overrides`] = [{ scope: 'item', key: KEVLAR.uuid, status: 'restricted' }]; } });
  await w.request('a'); await w.request('b'); await w.steven.store.append('revise', 'b', { rev: 1, total: 600, reason: 'x' }, 1); await w.retail('c'); await pass(w); assert.deepEqual(['a', 'b', 'c'].map((i) => w.order(i).state), ['requested', 'revised', 'approval']);
  await own(w, 'RONIN', { peon: 0 }); await pass(w); assert.deepEqual(['a', 'b', 'c'].map((i) => sides(w.order(i)).customer), ['not-owner', 'not-owner', 'not-owner']);
  await w.steven.store.append('fulfil', 'a', { total: 500, rev: 0 }); await w.peon.store.append('accept', 'b', { rev: 1, total: 600 }, 1); await w.settle(); assert.equal(w.order('a').state, 'requested'); assert.equal(w.order('b').state, 'revised'); assert.match(await told(w.gm.executor.gmDecide(w.order('c'), 'approve')), /no longer has the right/);
  await own(w, 'IVARS', { steven: 0 }); await pass(w); assert.deepEqual(sides(w.order('a')), { customer: 'not-owner', fixer: 'not-owner' });
  await own(w, 'RONIN', { peon: 3 }); await own(w, 'IVARS', { steven: 3 }); await confirm(w, w.peon, 'a', 'customer'); await pass(w); assert.deepEqual(sides(w.order('a')), { customer: 'yes', fixer: 'not-owner' }); await confirm(w, w.steven, 'a', 'fixer'); assert.equal(w.order('a').suspended, null);
  await w.peon.store.append('cancel', 'b', {}); await w.settle(); assert.equal(w.order('b').state, 'cancelled'); w.close();
});
test('a yes given too early, or by a side that has lost its right again, holds it again', async () => {
  const w = await world(); await w.place('a'); await own(w, 'RONIN', { peon: 0 }); await pass(w); await confirm(w, w.peon, 'a', 'customer'); await pass(w); assert.deepEqual(sides(w.order('a')), { customer: 'not-owner' }); assert.equal(w.order('a').holds, 2); assert.equal(w.eb('RONIN'), 500); w.close();
});
for (const [what, lose, code] of [['the character is deleted', (w) => w.gm.send({ op: 'deleteActor', id: 'IVARS' }), 'deleted'], ['the Fixer loses the Operator ability', (w) => w.gm.send({ op: 'deleteItem', actor: 'IVARS', id: 'r' }), 'no-operator'], ['the account is switched off', (w) => w.gm.send({ op: 'user', id: 'steven', changes: { role: 0 } }), 'user'], ['the account is deleted', (w) => w.gm.send({ op: 'deleteUser', id: 'steven' }), 'user'],
  ['a GM blocks the character', (w) => w.gm.identity.gmDo({ op: 'mark', actorId: 'IVARS', kind: 'blocked' }), 'blocked'], ['the player leaves the crew', (w) => groups(w, [{ id: 'a', name: 'A', members: [{ userId: 'peon', actorId: 'RONIN' }] }]), 'not-in-crew'], ['the character becomes someone else\'s', async (w) => { await own(w, 'IVARS', { alex: 3 }); await w.gm.identity.gmDo({ op: 'claim', actorId: 'IVARS', userId: 'alex', displace: true }); }, 'not-yours']])
  test(`${what} before settlement: held with that reason, nothing moved, the buyer can cancel`, async () => {
    const w = await world(); await w.place('a'); await lose(w); await w.settle(); await pass(w); assert.deepEqual(sides(w.order('a')), { fixer: code }); assert.deepEqual([w.eb('RONIN'), w.items('RONIN', 'a')], [500, 0]);
    await w.peon.store.append('cancel', 'a', {}); await w.settle(); assert.equal(w.order('a').state, 'cancelled'); w.close();
  });
test('switching primary harms no open order; it settles from the character it was placed with. Retiring that one holds it', async () => {
  const w = await world({ change: (x) => { x.actors.ALT = char('Alt', 'peon'); } }); await ask(w, w.peon, { op: 'add', actorId: 'ALT', scopeId: G, confirm: true }); await w.place('a'); await w.request('b', KEVLAR);
  assert.equal((await ask(w, w.peon, { op: 'primary', actorId: 'ALT', scopeId: G })).ok, true); await w.peon.identity.setActive('ALT'); await pass(w);
  assert.equal(w.order('a').state, 'delivered'); assert.deepEqual([w.eb('RONIN'), w.eb('ALT'), w.items('RONIN', 'a'), w.order('a').holds], [0, 1000, 1, 0]);
  assert.equal((await ask(w, w.peon, { op: 'retire', actorId: 'RONIN', scopeId: G })).ok, true); await pass(w); assert.deepEqual(sides(w.order('b')), { customer: 'retired' }); assert.equal(w.order('b').customerActorId, 'RONIN'); // never moved to the other character
  await ask(w, w.peon, { op: 'add', actorId: 'RONIN', scopeId: G }); await confirm(w, w.peon, 'b', 'customer'); assert.equal(w.order('b').suspended, null); w.close();
});

/* ================ after something was committed ================ */
const at = { hours: 'beforeWallet', payment: 'beforeItem' };
for (const after of ['hours', 'payment']) test(`ACCEPTANCE the right is lost after the ${after}: stops for a GM with its evidence, does not go on by itself, refunds to the original characters without the right, survives a new GM client`, async () => {
  const w = await world({ buyer: 5000, days: 5 }); await w.place('b'); w.gm.executor.testing[at[after]] = () => own(w, 'RONIN', { peon: 0 }); const run = w.gm.executor.reconcile(); await run; await w.settle();
  let o = w.order('b'); assert.equal(o.state, 'reconcile'); assert.match(o.reconcile.reason, /Ronin \(buyer\): the player no longer has owner access, after something had been committed/); assert.deepEqual(Object.keys(o.steps), after === 'hours' ? ['time'] : ['time', 'wallet']);
  assert.equal(w.eb('RONIN'), after === 'hours' ? 5000 : 4500); assert.equal(w.items('RONIN', 'b'), 0); assert.equal(w.gm.orders.gmQueue([o]).length, 1);
  w.gm.close(); const gm2 = await w.join('gm2'); await gm2.coreReady(); await w.wait(90); await pass(w, gm2); assert.equal(w.order('b', gm2).state, 'reconcile'); assert.match(await told(gm2.executor.gmResolve('b', 'resume')), /no longer has owner access/);
  await gm2.executor.gmResolve('b', 'refund'); await pass(w, gm2); assert.equal(w.order('b', gm2).state, 'refunded'); assert.deepEqual([w.eb('RONIN'), w.eb('IVARS'), w.bank('IVARS') + 8 * w.daysOf('IVARS')], [5000, 600, 40]); w.close();
});
test('the right comes back: a GM may resume, and only what was missing is done; not before, and not by itself', async () => {
  const w = await world({ buyer: 5000, days: 5 }); await w.place('b'); w.gm.executor.testing.beforeItem = () => own(w, 'IVARS', { steven: 0 }); await pass(w); assert.equal(w.order('b').state, 'reconcile'); await own(w, 'IVARS', { steven: 3 }); await pass(w); assert.equal(w.order('b').state, 'reconcile');
  await w.gm.executor.gmResolve('b', 'resume'); await pass(w); assert.equal(w.order('b').state, 'delivered'); assert.deepEqual([w.eb('RONIN'), w.eb('IVARS'), w.items('RONIN', 'b')], [4500, 600, 1]); w.close();
});
test('resumed, and the right is lost once more: stops again. A deleted character: no automatic refund, manual resolution stays possible', async () => {
  const w = await world({ buyer: 5000, days: 5 }); await w.place('b'); w.gm.executor.testing.beforeWallet = () => own(w, 'RONIN', { peon: 0 }); await pass(w); await own(w, 'RONIN', { peon: 3 }); w.gm.executor.testing.beforeWallet = () => own(w, 'RONIN', { peon: 0 }); await w.gm.executor.gmResolve('b', 'resume'); await pass(w); assert.equal(w.order('b').state, 'reconcile'); assert.equal(w.order('b').decisions, 1);
  await w.gm.send({ op: 'deleteActor', id: 'RONIN' }); await w.settle(); assert.match(await told(w.gm.executor.gmResolve('b', 'refund')), /no longer exists/); assert.equal(await told(w.gm.executor.gmResolve('b', 'manual', { note: 'Gone.' })), 'ok'); await w.settle(); assert.equal(w.order('b').state, 'resolved'); assert.equal(w.bank('IVARS'), 3); w.close();
});
test('parked for money after the hours were spent, and the right goes meanwhile (even briefly): a GM decides, it does not carry on', async () => {
  const w = await world({ buyer: 500, days: 5 }); await w.place('b'); w.gm.executor.testing.beforeWallet = () => w.gm.game.actors.get('RONIN').update({ 'system.wealth.value': 10 }); await pass(w); assert.equal(w.order('b').paused.kind, 'funds-customer');
  await own(w, 'RONIN', { peon: 0 }); await own(w, 'RONIN', { peon: 3 }); assert.equal(w.order('b').state, 'reconcile'); await w.gm.game.actors.get('RONIN').update({ 'system.wealth.value': 900 }); await pass(w); assert.equal(w.order('b').state, 'reconcile'); assert.equal(w.eb('RONIN'), 900); w.close();
});

/* ================ loans ================ */
test('ACCEPTANCE Alex lends his sheet to Peon and logs out: nothing; a GM allows retail until a date: retail, only that, only that long; Alex\' own history stays his', async () => {
  const w = await world({ change: (x) => { x.settings[`${MOD}.groups`][0].members.push({ userId: 'alex', actorId: 'ALEX' }); } }); const alex = await w.join('alex'); await w.retail('old', KEVLAR, 1, alex, 'ALEX'); await pass(w); assert.equal(w.order('old').state, 'delivered'); alex.close();
  await own(w, 'ALEX', { peon: 3 }); assert.deepEqual(await can(w.peon), ['RONIN']); await w.retail('x', KEVLAR, 1, w.peon, 'ALEX'); await pass(w); assert.deepEqual(sides(w.order('x')), { customer: 'not-yours' }); assert.equal(w.eb('ALEX'), 850);
  assert.equal((await gmId(w, { op: 'delegate', actorId: 'ALEX', userId: 'peon', scopeId: G, until: '2045-08-10' })).ok, true); await pass(w); assert.equal(w.eb('ALEX'), 850); // the order sent before the loan still needs a yes
  await confirm(w, w.peon, 'x', 'customer'); await pass(w); assert.equal(w.order('x').state, 'delivered'); assert.equal(w.eb('ALEX'), 800); assert.equal(w.order('x').bound.buyer.basis, 'loan');
  const app = w.peon.ui.openFixer({ tab: 'shop', actorId: 'ALEX' }), c = await app._prepareContext(); assert.equal(c.actor.id, 'ALEX'); assert.deepEqual(app._rows.find((r) => r.name === 'Assault Rifle').av.offers, []); // no Fixer orders
  assert.deepEqual(w.peon.store.visibleOrders().map((o) => o.id), ['x']); assert.equal(JSON.stringify(await w.peon.ui.openFixer({ tab: 'orders' })._prepareContext()).includes('"old"'), false);
  await w.retail('y', RIFLE, 1, w.peon, 'ALEX'); await w.gm.send({ op: 'world', key: 'date', value: '2045-08-11' }); await pass(w); assert.deepEqual(sides(w.order('y')), { customer: 'loan-ended' }); assert.deepEqual(await can(w.peon), ['RONIN']); assert.equal(w.eb('ALEX'), 800); w.close();
});
test('a loan of the Fixer: its holder gets a desk and own jobs only; the Fixer\'s own player is untouched; ending it mid-job stops for a GM', async () => {
  const w = await world({ days: 9, buyer: 5000, change: (x) => { x.settings[`${MOD}.groups`][0].members.push({ userId: 'alex', actorId: 'ALEX' }); } }); const alex = await w.join('alex'); await own(w, 'IVARS', { alex: 3 });
  assert.equal((await alex.ui.openFixer({ tab: 'desk' })._prepareContext()).tabs.some((t) => t.id === 'desk'), false); await w.request('mine'); await alex.store.append('fulfil', 'mine', { total: 500, rev: 0 }); await w.settle(); assert.equal(w.order('mine').state, 'requested');
  await gmId(w, { op: 'delegate', id: 'loan', actorId: 'IVARS', userId: 'alex', scopeId: G, until: '2045-08-10', actions: ['fulfil'] }); const list = await offers(w.peon); assert.deepEqual(list.map((o) => o.fixerUserId), ['steven', 'alex']);
  await w.peon.store.append('request', 'his', { customerActorId: 'RONIN', fixerActorId: 'IVARS', fixerUserId: 'alex', routeId: 'fixer:IVARS:alex', scopeId: G, line: { uuid: RIFLE.uuid, name: 'Rifle', img: '', type: 'weapon', unitPrice: 500, qty: 1, unitSize: 1 }, total: 500, delivery: { kind: 'inventory' }, live: true }); await w.settle();
  assert.deepEqual((await alex.ui.openFixer({ tab: 'desk' })._prepareContext()).desk.todo.map((o) => o.id), ['his']); assert.deepEqual(w.steven.store.visibleOrders().map((o) => o.id), ['mine']);
  await alex.store.append('fulfil', 'his', { total: 500, rev: 0 }); await w.settle(); w.gm.executor.testing.beforeWallet = () => gmId(w, { op: 'revoke', id: 'loan' }); await pass(w); assert.equal(w.order('his').state, 'reconcile'); assert.match(w.order('his').reconcile.reason, /Ivars \(Fixer\)/); assert.equal(w.eb('RONIN'), 5000);
  await w.steven.store.append('fulfil', 'mine', { total: 500, rev: 0 }); await w.settle(); await pass(w); assert.equal(w.order('mine').state, 'delivered'); w.close();
});

/* ================ no crews, no service, older records ================ */
test('ACCEPTANCE no crews and no groups: own assigned character, retail only', async () => {
  const w = await world({ change: (x) => { x.settings[`${MOD}.groups`] = []; } }); await w.retail('r'); await w.place('f'); await pass(w); assert.equal(w.order('r').state, 'delivered'); assert.equal(w.order('r').bound.buyer.how, 'personal'); assert.equal(w.order('f').state, 'requested'); assert.ok(w.order('f').suspended); assert.equal(w.eb('RONIN'), 450); w.close();
});
test('leaving the last crew: an open retail order is not taken for a lost right while the player is being set up', async () => {
  const w = await world({ buyer: 10 }); await w.retail('r'); await pass(w); assert.equal(w.order('r').waiting.kind, 'funds-customer'); await groups(w, []); await pass(w); assert.equal(w.order('r').suspended, null); await w.gm.game.actors.get('RONIN').update({ 'system.wealth.value': 500 }); await pass(w); assert.equal(w.order('r').state, 'delivered'); w.close();
});
const APIS = { old: { crews: { version: 2, list: () => [{ id: 'c', name: 'C', userIds: ['peon', 'steven'], members: [{ userId: 'peon', actorId: 'RONIN', character: 'RONIN' }, { userId: 'steven', actorId: 'IVARS', character: 'IVARS' }] }] } }, later: { crews: { identity: { capability: 9, decide: () => ({ ok: true }) } } } };
for (const [what, modules] of [['an Interface Core without the service', { [CORE]: 'old' }], ['Interface Core switched off', { [CORE]: false }], ['a service this Fixer does not know', { [CORE]: 'later' }]])
  test(`ACCEPTANCE ${what}: look around, nothing new, never "an empty world"; started orders can still be refunded; it carries on by itself afterwards`, async () => {
    const w = await world({ buyer: 1100, days: 9 }); w.s.apis = APIS; await w.pausedAfter('paid', 'wallet'); const started = w.order('paid'), before = [w.eb('RONIN')]; assert.equal(started.state, 'review');
    await w.gm.send({ op: 'world', key: 'modules', value: modules }); await w.settle(); await w.retail('r'); await w.gm.executor.reconcile(); await w.settle();
    const c = await w.peon.ui.openFixer({ tab: 'shop' })._prepareContext(); assert.ok(c.blocked); assert.ok(c.rows.length); assert.equal(c.actor, null); assert.deepEqual(w.peon.crew.fixersFor('peon', 'RONIN'), []); assert.equal(w.order('r').state, 'ready'); assert.equal(w.order('r').waiting.kind, 'service'); assert.equal(w.order('r').suspended, null); assert.equal(w.eb('RONIN'), before[0]);
    assert.ok(w.gm.executor.assessOrder(started.id)); assert.match(await told(w.gm.executor.gmResolve(started.id, 'resume')), /Interface Core/); await w.gm.executor.gmResolve(started.id, 'refund'); await w.gm.executor.reconcile(); await w.settle(); assert.equal(w.order(started.id).state, 'refunded');
    await w.gm.send({ op: 'world', key: 'modules', value: {} }); await w.settle(); await pass(w); assert.equal(w.order('r').state, 'delivered'); assert.equal(w.order('r').holds, 0); w.close();
  });
test('the identity record is damaged: orders wait for it and are not held against their players; repaired, they go on', async () => {
  const w = await world(); await w.place('a'); const j = Object.entries(w.s.world.journals).find(([, x]) => Object.values(x.pages).some((p) => p.flags?.[CORE]))[0]; await w.gm.send({ op: 'deleteJournal', id: j }); await w.settle(); await pass(w);
  assert.equal(w.order('a').waiting.kind, 'service'); assert.equal(w.order('a').suspended, null); assert.equal(w.gm.orders.gmQueue([w.order('a')]).length, 1); await w.gm.identity.repair(); await w.settle(); await pass(w); assert.equal(w.order('a').state, 'delivered'); w.close();
});
test('orders from 0.5.x: one crew fits → bound to it; two fit → a GM is asked once; held then → a fresh yes; parked then → a GM', async () => {
  const w = await world({ buyer: 9000, days: 30 }); const bare = { fixerActorId: 'IVARS', fixerUserId: 'steven', customerActorId: 'RONIN', routeId: 'fixer:IVARS', line: { uuid: RIFLE.uuid, name: 'Rifle', img: '', type: 'weapon', unitPrice: 500, qty: 1, unitSize: 1 }, total: 500, delivery: { kind: 'inventory' }, live: true };
  const place = async (id) => { await w.peon.store.append('request', id, bare); await w.steven.store.append('fulfil', id, { total: 500, rev: 0 }); await w.settle(); };
  await place('one'); await pass(w); assert.equal(w.order('one').state, 'delivered'); assert.equal(w.order('one').scopeId, G);
  await place('held'); await w.gm.store.setWait('held', { kind: 'identity', reason: 'x', private: { actorId: 'IVARS', text: '', gm: '' } }); await w.settle(); await pass(w); assert.deepEqual(sides(w.order('held')), { fixer: 'confirm' }); await confirm(w, w.steven, 'held', 'fixer'); await pass(w); assert.equal(w.order('held').state, 'delivered');
  await place('parked'); w.gm.executor.testing.beforeWallet = () => w.gm.game.actors.get('RONIN').update({ 'system.wealth.value': 0 }); await pass(w); const p = Object.values(w.s.world.journals).flatMap((j) => Object.values(j.pages).map((x) => [j._id, x])).find(([, x]) => x.flags[MOD]?.evt?.type === 'pause');
  for (const v of [w.s.world, ...w.s.clients.map((c) => c.world)]) v.journals[p[0]].pages[p[1]._id].flags[MOD].evt.kind = 'identity'; await w.gm.game.actors.get('RONIN').update({ 'system.wealth.value': 900 }); await pass(w); assert.equal(w.order('parked').state, 'reconcile'); assert.equal(w.eb('RONIN'), 900);
  await groups(w, ['a', 'b'].map((id) => ({ id, name: id.toUpperCase(), members: [{ userId: 'peon', actorId: 'RONIN' }, { userId: 'steven', actorId: 'IVARS' }] }))); await place('two'); await pass(w); assert.equal(w.order('two').state, 'approval'); assert.match(w.order('two').reason, /more than one crew fits \(A, B\)/); await w.gm.executor.gmDecide(w.order('two'), 'approve'); await w.settle(); await pass(w); assert.equal(w.order('two').state, 'delivered'); w.close();
});
test('previews obey the same rules and stay previews', async () => {
  const w = await world(); await w.peon.store.append('request', 'p', { customerActorId: 'RONIN', fixerActorId: null, fixerUserId: null, routeId: 'retail', line: { uuid: KEVLAR.uuid, name: 'Kevlar', img: '', type: 'armor', unitPrice: 50, qty: 1, unitSize: 1 }, total: 50, delivery: { kind: 'inventory' }, live: false }); await own(w, 'RONIN', { peon: 0 }); await pass(w); assert.ok(w.order('p').suspended);
  await own(w, 'RONIN', { peon: 3 }); await confirm(w, w.peon, 'p', 'customer'); await pass(w); assert.equal(w.order('p').state, 'delivered'); assert.equal(w.order('p').result.simulated, true); assert.equal(w.eb('RONIN'), 500); w.close();
});
test('offline: with no GM an order, a yes and a new character all wait; the GM who connects judges what is true then', async () => {
  const w = await world({ change: (x) => { x.actors.ALT = char('Alt', 'peon'); x.settings[`${MOD}.liveActors`].push('ALT'); x.crew.ALT = days('ALT'); } }); w.gm.close(); await w.place('a'); await w.peon.identity.request({ op: 'add', actorId: 'ALT', scopeId: G, confirm: true }); await w.retail('early', KEVLAR, 1, w.peon, 'ALT'); assert.deepEqual(await can(w.peon), ['RONIN']); assert.equal(w.order('a', w.peon).state, 'ready');
  const gm2 = await w.join('gm2'); await gm2.coreReady(); await w.settle(); await pass(w, gm2); assert.equal(w.order('a', gm2).state, 'delivered'); assert.deepEqual(await can(w.peon), ['ALT', 'RONIN']); assert.equal(w.eb('ALT'), 950); w.close(); // enrolment is judged first, then the orders
});

/* ================ races ================ */
test('a hold and a claim at the same moment, both ways round: never both, and the order is not stuck afterwards', async () => {
  for (const first of ['hold', 'claim']) {
    const w = await world(); const gm2 = await w.join('gm2'); await w.place('a'); const type = (t) => (op) => op.op === 'createPage' && op.data.flags?.[MOD]?.evt?.type === t;
    const claim = w.gm.hold(type('settling')), hold = gm2.hold(type('suspend')); gm2.deafToLosses = true; const run = w.gm.executor.reconcile(); await claim.arrived; const rec = gm2.executor.recordLosses([{ id: 'a', lost: { customer: 'not-owner' }, parked: false }]); await hold.arrived;
    if (first === 'hold') { hold.release(); await rec; await w.settle(); claim.release(); } else { claim.release(); await run; hold.release(); } await run; await rec; await w.settle(); await pass(w); const o = w.order('a');
    if (first === 'claim') { assert.equal(o.state, 'delivered'); } else { assert.equal(o.state, 'ready'); assert.ok(o.suspended); assert.equal(w.eb('RONIN'), 500); await confirm(w, w.peon, 'a', 'customer'); await pass(w); assert.equal(w.order('a').state, 'delivered'); }
    assert.deepEqual([w.eb('RONIN'), w.items('RONIN', 'a')], [0, 1]); w.close();
  }
});
const FIRST = process.env.RFX_SEED === 'random' ? Math.floor(Math.random() * 1e6) : Number(process.env.RFX_SEED ?? 7), BATCHES = Math.max(1, Math.round(Number(process.env.RFX_BATCHES ?? 5) * 0.6));
for (let b = 0; b < BATCHES; b++) test(`60 rounds: rights taken and given back at random moments while two GMs settle (seed ${FIRST + b}): never money without evidence, never twice, always a way out`, async () => {
  let seed = FIRST + b; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648, seen = {};
  for (let i = 0; i < 60; i++) {
    const where = `seed ${FIRST + b}, round ${i}`, w = await world({ buyer: 5000, days: 9, stuckMs: 40, latency: () => rnd() * 4 }); const gm2 = await w.join('gm2'); await w.place('a'); await w.place('b');
    const who = rnd() < 0.5 ? ['RONIN', 'peon', w.peon, 'customer'] : ['IVARS', 'steven', w.steven, 'fixer'], later = (ms, fn) => w.wait(rnd() * ms).then(fn);
    await Promise.all([later(20, () => w.gm.executor.reconcile()), later(20, () => gm2.executor.reconcile()), later(260, async () => { await own(w, who[0], { [who[1]]: 0 }); await w.wait(rnd() * 20); await own(w, who[0], { [who[1]]: 3 }); })]); await w.settle(); await w.wait(60); await pass(w); await w.wait(60); await pass(w, gm2);
    let done = 0;
    for (const id of ['a', 'b']) {
      let o = w.order(id); const marks = w.gm.executor.assessOrder(id).a; const key = o.suspended ? 'held' : o.state; seen[key] = (seen[key] ?? 0) + 1;
      if (o.suspended) { assert.equal(marks.anything, false, `${where} ${id}: held although something is committed`); await confirm(w, who[2], id, who[3]); await pass(w); }
      else if (o.state === 'reconcile') { assert.equal(marks.anything, true, `${where} ${id}`); await w.gm.executor.gmResolve(id, rnd() < 0.5 ? 'resume' : 'refund').catch(async () => w.gm.executor.gmResolve(id, 'resume')); await pass(w); }
      o = w.order(id); assert.ok(['delivered', 'refunded'].includes(o.state), `${where} ${id}: ${o.state} ${JSON.stringify(o.suspended ?? o.waiting ?? o.reconcile)}`); if (o.state === 'delivered') done++; assert.equal(w.items('RONIN', id), o.state === 'delivered' ? 1 : 0, where);
    }
    assert.deepEqual([w.eb('RONIN'), w.eb('IVARS'), w.bank('IVARS') + 8 * w.daysOf('IVARS')], [5000 - 500 * done, 600, 72 - 5 * done], where); w.close();
  }
  console.log(`rights rounds, seed ${FIRST + b}: ${JSON.stringify(seen)}`); assert.ok(seen.held > 5 && seen.delivered > 5, JSON.stringify(seen));
});
