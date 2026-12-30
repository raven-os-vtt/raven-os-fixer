/** 0.22.0: a Fixer fills a job with something he has already. That very item moves, once, and comes back whole if the deal does not hold. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { world, MOD, RIFLE } from './sim/world.mjs';
import { sigOf, choicesIn, changedText, partsOf, ownText, fits, kindOf } from '../scripts/core/own.js';
import { forPlayer } from '../scripts/core/orders.js';
import { fixerSourcingHours } from '../scripts/core/hours.js';
import { readSource } from '../scripts/core/source.js';

const AMMO = { uuid: 'Compendium.sim.gear.Item.ammo', name: 'Basic Rifle Ammo', type: 'ammo', price: 10, amount: 10, variety: 'rifle' };
const POOR = { uuid: 'Compendium.sim.gear.Item.poor', name: 'Assault Rifle (Poor)', type: 'weapon', price: 100 }, TWIN = { uuid: 'Compendium.sim.other.Item.rifle', name: 'Assault Rifle', type: 'weapon', price: 500 };
const SNIPER = { uuid: 'Compendium.sim.gear.Item.sniper', name: 'Sniper Rifle', type: 'weapon', price: 5000 };
const gun = (id, x = {}) => ({ _id: id, type: 'weapon', name: 'Assault Rifle', _stats: { compendiumSource: RIFLE.uuid }, system: { price: { market: 500 }, equipped: 'carried', installedItems: { list: [], slots: 3 }, ...x.system }, flags: { 'raven-os-go-bag': {}, ...x.flags }, ...(x.name ? { name: x.name } : {}) });
/** "Widowmaker": a named rifle with a scope that has a part of its own, as RED keeps them. */
const WIDOW = () => [gun('widow', { name: 'Widowmaker', system: { quality: 'excellent', installedItems: { list: ['scope'], slots: 3 } } }), { _id: 'scope', type: 'itemUpgrade', name: 'Smartgun Link', system: { installedItems: { list: ['chip'] } }, flags: {} }, { _id: 'chip', type: 'itemUpgrade', name: 'Chip', system: {}, flags: {} }];
const HOURS = 0, run = async (w, c = w.gm) => { await c.executor.reconcile(); await w.settle(); };
const setup = async ({ stash = WIDOW(), ivars = [], ...o } = {}) => { const w = await world({ buyer: 9000, fixer: 1000, days: 3, handOff: true, products: [AMMO, SNIPER, POOR, TWIN], ...o });
  w.s.run('gm', { op: 'updateActors', updates: [{ _id: 'STASH', 'ownership.steven': 3 }] }); w.s.run('gm', { op: 'createItems', actor: 'STASH', items: stash, keepId: true }); w.s.run('gm', { op: 'createItems', actor: 'IVARS', items: ivars, keepId: true }); await w.settle(); return w; };
const bag = (w, id) => w.A(id).items.filter((i) => i.type !== 'role');
/** The items of an actor without this module's marks: what a person would call the same thing. */
const look = (w, id) => bag(w, id).map((i) => { const { [MOD]: _, ...flags } = i.flags ?? {}; return { ...i, flags }; }).sort((a, b) => a._id.localeCompare(b._id));
const pick = async (w, id, product = RIFLE, at = 0) => (await w.steven.own.ownChoices(w.order(id, w.steven), product)).filter((c) => !c.no)[at];
const own = (c) => ({ kind: 'own', from: c.from, items: c.items });
const ask = async (w, { product = RIFLE, qty = 1, unitSize = 1, id = 'o1' } = {}) => { await w.peon.store.append('request', id, { customerActorId: 'RONIN', fixerActorId: 'IVARS', fixerUserId: 'steven', routeId: 'fixer:IVARS', line: { uuid: product.uuid, name: product.name, img: '', type: product.type, unitPrice: product.price, qty, unitSize }, total: product.price * qty, delivery: { kind: 'inventory' }, live: true }); await w.settle(); };
const send = async (w, id, c, total = w.order(id).originalTotal) => { await w.steven.store.append('fulfil', id, { total, rev: 0, hours: HOURS, source: own(c) }); await w.settle(); };
const job = async (w, { id = 'n1', product = RIFLE, qty = 1, total = 700 } = {}) => { await w.gm.store.append('npcoffer', id, { fixerActorId: 'IVARS', fixerUserId: 'steven', routeId: 'fixer:IVARS', line: { uuid: product.uuid, name: product.name, img: '', type: product.type, unitPrice: product.price, qty, unitSize: 1 }, total, live: true, npc: { name: 'Rourke', handoff: 'collection', bonus: 0, notes: '' } }); await w.settle(); await w.steven.store.append('take', id, {}); await w.settle(); };
const fill = async (w, c, id = 'n1', total = 700) => { await w.steven.store.append('fulfil', id, { total, rev: 0, handoff: 'collection', met: false, source: own(c) }); await w.settle(); };
const say = async (w, c, type, id, data = {}) => { await c.store.appendNext(type, id, { attempt: w.order(id).attempt, ...data }); await w.settle(); };
const pay = (w, id = 'o1') => say(w, w.peon, 'receive', id, { total: w.order(id).charge, where: w.peon.goods.whereIs(w.order(id)).at });
const both = async (w, id = 'o1') => { await say(w, w.steven, 'give', id); await run(w); await pay(w, id); await run(w); };
/** Both say the deal is off. */
const off = async (w, id = 'o1') => { for (const [c, side] of [[w.steven, 'fixer'], [w.peon, 'customer']]) await say(w, c, 'out', id, { say: 'yes', side }); await run(w); await run(w); };
const spent = (w) => 24 - w.bank('IVARS') - 8 * w.daysOf('IVARS');
const marks = (w) => ['IVARS', 'STASH', 'RONIN'].flatMap((a) => bag(w, a)).filter((i) => i.flags?.[MOD]?.hold);

test('the rules: what fits, what it is called, what is in the way, and what counts as changed', () => {
  const list = WIDOW(), [w] = list, p = { ...RIFLE }, one = (l, need = 1, o = {}) => choicesIn(p, need, l, { mod: MOD, ...o });
  assert.deepEqual(one(list).map((c) => [c.label, c.parts, c.sure, c.items[0].id]), [['“Widowmaker”', ['Chip', 'Smartgun Link'], true, 'widow']]); assert.equal(ownText(one(list)[0].items, p.name), '“Widowmaker” with Chip, Smartgun Link');
  const no = (l, o) => one(l, 1, o)[0].no;
  assert.match(no([gun('a', { system: { equipped: 'equipped' } })], { worn: true }), /equipped/); assert.equal(no([gun('a', { system: { equipped: 'equipped' } })]), undefined, 'in a stash that word means nothing');
  assert.match(no([gun('a', { system: { installedItems: { list: ['m'] } } }), { _id: 'm', type: 'ammo', name: 'x', system: {} }]), /loaded/); assert.match(no([gun('a'), { _id: 'b', type: 'gear', name: 'Bag', system: { installedItems: { list: ['a'] } } }]), /fitted/);
  assert.match(no([gun('a'), { _id: 'b', type: 'gear', name: 'Tin', system: {}, flags: { 'raven-os-go-bag': { containedIn: 'a' } } }]), /packed/); assert.match(no([gun('a', { flags: { [MOD]: { hold: 'other' } } })]), /another deal/);
  assert.equal(one([gun('a'), gun('b')], 2)[0].items.length, 2); assert.match(one([gun('a')], 2)[0].no, /have 1 here and this needs 2/); assert.deepEqual(one([{ _id: 'x', type: 'weapon', name: 'Knife', system: {} }]), []);
  const was = { name: 'Widowmaker', sig: sigOf(w, list), parts: partsOf(w, list) }, change = (f) => { const l = structuredClone(list); f(l); return changedText(was, l[0], l); };
  assert.equal(change((l) => { l[0].system.equipped = 'owned'; }), null); assert.match(change((l) => { l[0].system.installedItems.list = []; }), /Chip, Smartgun Link is gone/); assert.match(change((l) => { l[0].name = 'Bob'; }), /called “Bob”/); assert.match(change((l) => { l[0].system.quality = 'poor'; }), /not as it was agreed/);
  assert.deepEqual([fixerSourcingHours('expensive', { source: 'own', qty: 7 }), fixerSourcingHours('expensive', { source: 'own', delivery: false })], [0.5, 0]);
  for (const bad of [{ kind: 'own' }, { kind: 'own', from: 'a', items: [] }, { kind: 'own', from: 'a', items: [{ id: 'x' }] }, { kind: 'own', from: 'a', items: [{ id: 'x', sig: 's', name: 'n', n: -1 }] }]) assert.deepEqual([readSource(bad).kind, readSource(bad).items.length], ['own', 0]);
});

test('Widowmaker out of a stash to the buyer: the same rifle with its parts, no hours, nobody paid but him', async () => {
  const w = await setup(), was = look(w, 'STASH'); await ask(w); const c = await pick(w, 'o1'); assert.deepEqual([c.place, c.shared, c.label], ['in The Last Haiku', false, '“Widowmaker”']);
  await send(w, 'o1', c); await run(w); assert.deepEqual([w.order('o1').paused.kind, spent(w), w.eb('IVARS'), w.eb('RONIN')], ['handoff', HOURS, 1000, 9000]); assert.deepEqual(look(w, 'STASH'), was, 'set aside where it lies, name and all'); assert.equal(marks(w).length, 1);
  const p = forPlayer(w.order('o1'), 'peon'); assert.deepEqual(p.exact.items[0], { n: null, name: 'Widowmaker', parts: ['Chip', 'Smartgun Link'] }); assert.ok(!JSON.stringify(p).includes('STASH') && !JSON.stringify(p).includes('Haiku'), 'where it lay is his business');
  await both(w); assert.deepEqual([w.order('o1').state, w.eb('IVARS'), w.eb('RONIN')], ['delivered', 1500, 8500]); assert.deepEqual([look(w, 'STASH'), look(w, 'RONIN')], [[], was]); await run(w); assert.equal(bag(w, 'RONIN').length, 3); w.close();
});
test('undone: the same rifle back in the same stash, once, and everybody as before', async () => {
  const w = await setup(), was = look(w, 'STASH'); await ask(w); await send(w, 'o1', await pick(w, 'o1')); await run(w); await both(w);
  await w.gm.executor.gmUndo('o1'); await w.settle(); await run(w); await run(w); assert.deepEqual([w.order('o1').state, w.eb('IVARS'), w.eb('RONIN'), spent(w)], ['refunded', 1000, 9000, 0]); assert.deepEqual([look(w, 'STASH'), look(w, 'RONIN')], [was, []]); assert.equal(marks(w).length, 0); w.close();
});
test('to an NPC, straight from the stash: off every sheet, paid once; undone, the very rifle comes back', async () => {
  const w = await setup(), was = look(w, 'STASH'); await job(w); await fill(w, await pick(w, 'n1')); await run(w); assert.deepEqual([w.order('n1').paused?.kind, spent(w)], ['handoff', 0]);
  await say(w, w.steven, 'give', 'n1'); await run(w); if (w.order('n1').state !== 'delivered') { await w.gm.executor.gmStand('n1', 'npc'); await run(w); }
  assert.deepEqual([w.order('n1').state, w.eb('IVARS'), look(w, 'STASH'), look(w, 'IVARS')], ['delivered', 1700, [], []]); await run(w);
  await w.gm.executor.gmUndo('n1'); await w.settle(); await run(w); await run(w); assert.deepEqual([w.order('n1').state, w.eb('IVARS')], ['refunded', 1000]); assert.deepEqual([look(w, 'STASH'), look(w, 'IVARS')], [was, []]); w.close();
});
test('called off before anybody paid: it is his again, where it was', async () => {
  const w = await setup(), was = look(w, 'STASH'); await ask(w); await send(w, 'o1', await pick(w, 'o1')); await run(w); await off(w);
  assert.deepEqual([w.order('o1').state, w.eb('RONIN'), marks(w).length], ['ended', 9000, 0]); assert.deepEqual(look(w, 'STASH'), was); await run(w); assert.deepEqual(look(w, 'STASH'), was); w.close();
});
test('changed after it was agreed: nobody pays until it is as it was, or the deal ends', async () => {
  const w = await setup(), scope = (list) => w.s.run('gm', { op: 'updateItems', actor: 'STASH', updates: [{ _id: 'widow', 'system.installedItems.list': list }] }); await ask(w); await send(w, 'o1', await pick(w, 'o1')); await run(w); scope([]); await w.settle();
  await both(w); assert.deepEqual([w.order('o1').state, w.order('o1').paused.kind, w.eb('RONIN'), bag(w, 'RONIN').length], ['settling', 'goods', 9000, 0]); assert.match(w.order('o1').paused.reason, /Smartgun Link is gone/); await run(w); assert.equal(w.eb('RONIN'), 9000);
  scope(['scope']); await w.settle(); await run(w); assert.deepEqual([w.order('o1').state, w.eb('RONIN'), bag(w, 'RONIN').length], ['delivered', 8500, 3]); w.close();
});
test('changed between choosing and sending: it is his job again, and nothing was spent', async () => {
  const w = await setup(); await ask(w); const c = await pick(w, 'o1'); w.s.run('gm', { op: 'updateItems', actor: 'STASH', updates: [{ _id: 'widow', 'system.quality': 'poor' }] }); await w.settle(); await send(w, 'o1', c); await run(w);
  assert.deepEqual([w.order('o1').state, spent(w), marks(w).length], ['requested', 0, 0]); assert.match(w.order('o1').returned.reason, /changed since you picked it/); w.close();
});
test('one rifle, two jobs: the second hears it is set aside, and keeps his job', async () => {
  const w = await setup(); await ask(w); await ask(w, { id: 'o2' }); const c = await pick(w, 'o1'); await send(w, 'o1', c); await send(w, 'o2', c); await run(w); await run(w);
  assert.deepEqual([w.order('o1').state, w.order('o2').state], ['settling', 'requested']); assert.match(w.order('o2').returned.reason, /set aside for another deal/); assert.equal((await w.steven.own.ownChoices(w.order('o2', w.steven), RIFLE))[0].no, 'It is set aside for another deal.'); assert.equal(marks(w).length, 1); w.close();
});
test('not his: a stash he cannot open, a shop, the buyer\'s own things, and his own order', async () => {
  const w = await setup({ stash: WIDOW() }); await ask(w); const c = await pick(w, 'o1'); w.s.run('gm', { op: 'updateActors', updates: [{ _id: 'STASH', 'ownership.steven': 0 }] }); await w.settle(); assert.equal(await pick(w, 'o1'), undefined); await send(w, 'o1', c); await run(w); assert.match(w.order('o1').returned.reason, /not yours to take/);
  w.s.run('gm', { op: 'updateActors', updates: [{ _id: 'STASH', 'ownership.steven': 3, 'flags.cyberpunk-red-core.container-type': 'shop' }] }); await w.settle(); assert.equal(await pick(w, 'o1'), undefined);
  w.s.run('gm', { op: 'updateActors', updates: [{ _id: 'STASH', 'flags.cyberpunk-red-core.container-type': 'stash', 'flags.pneuma-crewtools': { projectsFor: 'IVARS' } }] }); await w.settle(); assert.equal(await pick(w, 'o1'), undefined, 'what a Tech is working on is no stock'); w.close();
});
test('part of a stack: only that many leave, the rest stays; called off or undone, the stack is whole again', async () => {
  const stack = { _id: 'box', type: 'ammo', name: AMMO.name, _stats: { compendiumSource: AMMO.uuid }, system: { amount: 50, variety: 'rifle' }, flags: {} };
  for (const end of ['off', 'undo', 'deliver']) { const w = await setup({ stash: [stack] }), was = look(w, 'STASH'); await ask(w, { product: AMMO, qty: 2, unitSize: 10 }); const c = await pick(w, 'o1', AMMO); assert.equal(c.items[0].n, 20); await send(w, 'o1', c); await run(w);
    assert.deepEqual(bag(w, 'STASH').map((i) => i.system.amount).sort(), [20, 30]);
    if (end === 'off') await off(w); else { await both(w); assert.deepEqual([bag(w, 'STASH').map((i) => i.system.amount), bag(w, 'RONIN').map((i) => i.system.amount)], [[30], [20]]); if (end === 'deliver') { w.close(); continue; } await w.gm.executor.gmUndo('o1'); }
    await w.settle(); await run(w); await run(w); assert.equal(w.order('o1').state, end === 'off' ? 'ended' : 'refunded'); assert.deepEqual([look(w, 'STASH'), look(w, 'RONIN')], [was, []], end); w.close(); }
});
test('sold on: a rifle bought in one deal can go into the next one, and a deal that falls through leaves the first one undoable', async () => {
  const w = await setup({ ivars: WIDOW().map((i) => i), stash: [] }); await ask(w); await send(w, 'o1', await pick(w, 'o1')); await run(w); await both(w); assert.equal(w.order('o1').state, 'delivered');
  w.s.run('gm', { op: 'updateActors', updates: [{ _id: 'RONIN', 'ownership.steven': 3 }] }); await w.settle(); assert.equal(await pick(w, 'o1'), undefined, 'somebody else\'s sheet is never a place to take from'); w.close();
  const v = await setup({ stash: [] }); await v.gm.store.append('request', 'x', { customerActorId: 'RONIN' }).catch(() => {}); const bought = gun('b', { flags: { [MOD]: { order: 'old', own: { id: 'zz', from: 'RONIN', cut: true } } } }); v.s.run('gm', { op: 'createItems', actor: 'IVARS', items: [bought], keepId: true }); await v.settle();
  await ask(v); await send(v, 'o1', await pick(v, 'o1')); await run(v); assert.deepEqual([bag(v, 'IVARS')[0].flags[MOD].hold, bag(v, 'IVARS')[0].flags[MOD].order], ['o1', null]); await off(v); assert.deepEqual([bag(v, 'IVARS')[0].flags[MOD].hold, bag(v, 'IVARS')[0].flags[MOD].order, bag(v, 'IVARS')[0].flags[MOD].own.id], [null, 'old', 'zz']); v.close();
});

/* ---------------- a GM's browser that dies: after every single write ---------------- */
const mine = (o) => /Items$/.test(o.op) || o.op === 'updateActors';
for (const [what, end] of [['to the buyer', 'buy'], ['part of a stack', 'stack'], ['to an NPC', 'npc'], ['undone', 'undo'], ['undone, from an NPC', 'npcundo'], ['a stack undone', 'stackundo']]) test(`dies after each write, ${what}: never two, never none`, async () => {
  let n = 0, died = 0;
  for (;; n++) {
    const stack = end.startsWith('stack'), w = await setup(stack ? { stash: [{ _id: 'box', type: 'ammo', name: AMMO.name, _stats: { compendiumSource: AMMO.uuid }, system: { amount: 50, variety: 'rifle' }, flags: {} }] } : {}), npc = end.startsWith('npc'), id = npc ? 'n1' : 'o1', was = look(w, 'STASH');
    let left = n, c = w.gm, gone = false; const arm = (x) => { const real = x.send.bind(x); x.send = async (op) => { if (!x.open) return new Promise(() => {}); await real(op); if (!gone && (mine(op) || op.op === 'createPage') && left-- === 0) { gone = true; x.close(); return new Promise(() => {}); } }; };
    arm(w.gm); const go = async () => { if (c.open) await Promise.race([c.executor.reconcile().catch(() => {}), w.wait(400)]); await w.settle(); if (!c.open) { c = await w.join('gm2'); await w.takeOver(c); await w.takeOver(c); } };
    if (npc) { gone = true; await job(w); gone = false; await fill(w, await pick(w, id)); } else { await ask(w, stack ? { product: AMMO, qty: 2, unitSize: 10 } : {}); await send(w, id, await pick(w, id, stack ? AMMO : RIFLE)); }
    await go(); await go(); await say(w, w.steven, 'give', id); await go(); await go(); if (!npc) { await pay(w, id); await go(); await go(); }
    if (npc && w.order(id, c).state !== 'delivered') { await Promise.race([c.executor.gmStand(id, 'npc').catch(() => {}), w.wait(300)]); await go(); if (w.order(id, c).state !== 'delivered') await Promise.race([c.executor.gmStand(id, 'npc').catch(() => {}), w.wait(300)]); await go(); await go(); }
    const all = () => ['IVARS', 'STASH', 'RONIN'].map((a) => bag(w, a).reduce((s, i) => s + (i.system.amount ?? 1), 0));
    assert.equal(w.order(id, c).state, 'delivered', `write ${n}: ${JSON.stringify(w.order(id, c).paused)}`); assert.deepEqual(all(), stack ? [0, 30, 20] : npc ? [0, 0, 0] : [0, 0, 3], `write ${n}`); assert.deepEqual([w.eb('IVARS'), spent(w)], [stack ? 1020 : npc ? 1700 : 1500, 0], `write ${n}`);
    if (end.endsWith('undo')) { await Promise.race([c.executor.gmUndo(id).catch(() => {}), w.wait(300)]); await w.settle(); await go(); await go(); await go(); if (w.order(id, c).state !== 'refunded') { await Promise.race([c.executor.gmUndo(id).catch(() => {}), w.wait(300)]); await go(); await go(); }
      assert.equal(w.order(id, c).state, 'refunded', `write ${n}: ${JSON.stringify(w.order(id, c).paused)}`); assert.deepEqual([look(w, 'STASH'), all()[0], all()[2], w.eb('IVARS'), spent(w)], [was, 0, 0, 1000, 0], `write ${n}`); }
    w.close(); if (!gone) break; died++;
  }
  assert.ok(died > 8, `it died ${died} times`);
});

/* ---------------- what he sees and clicks ---------------- */
const open = async (c, tab = 'desk') => { const app = c.ui.openFixer({ tab }), ctx = await app._prepareContext(); return { app, ctx, act: async (name, dataset) => { await app.constructor.DEFAULT_OPTIONS.actions[name].call(app, null, { dataset: { action: name, ...dataset } }); return app.status; } }; };
const dialog = (c) => { c.ui.openFixer(); return globalThis[Object.keys(globalThis).filter((k) => k.startsWith('__rfx_')).find((k) => globalThis[k].game === c.game)].foundry.applications.api.DialogV2; };
const card = async (w, id, c = w.steven, tab = 'desk') => { const x = await open(c, tab), v = [...(x.ctx.desk?.todo ?? []), ...(x.ctx.desk?.rest ?? []), ...(x.ctx.queue ?? []), ...(x.ctx.hands ?? []), ...(x.ctx.offers ?? []), ...(x.ctx.desk?.view?.done ?? [])].find((o) => o.id === id); return { ...x, v }; };
const low = async (w) => { w.s.run('gm', { op: 'updateItems', actor: 'IVARS', updates: [{ _id: 'r', 'system.rank': 2 }] }); await w.settle(); };

test('the choice on the card: his own is offered, never picked for him, and says what he gives up', async () => {
  const w = await setup({ ivars: [gun('worn', { flags: { [MOD]: { hold: 'other' } } })] }); await job(w); let { v, app } = await card(w, 'n1'); const [a, search, b] = v.sources.options;
  assert.deepEqual([a.text, a.tell, a.on, a.when], ['You have one in The Last Haiku', '“Widowmaker” with Chip, Smartgun Link.', false, 'ready at once']); assert.deepEqual([search.text, search.on], ['Ordinary search', true]); assert.deepEqual([b.no, b.on], ['It is set aside for another deal.', false]);
  app.from.set('n1', a.key); v = (await card(w, 'n1')).v; assert.match(v.nego.sum.gives, /^You give up “Widowmaker” with Chip, Smartgun Link, worth 500eb without what is fitted to it\.$/); assert.deepEqual([v.nego.sum.cost, v.nego.dealer.head, v.nego.lock.text, v.nego.lock.off, v.haggle?.open.some((h) => h.side === 'buy')], ['0eb', 'The goods', 'Lock it in · set it aside', null, false]);
  const { act } = await open(w.steven); await act('lock', { id: 'n1', handoff: 'collection', total: 700 }); await w.settle(); await run(w); assert.deepEqual([w.order('n1').state, w.order('n1').source.kind], ['settling', 'own']);
  v = (await card(w, 'n1')).v; assert.equal(v.label, 'Set aside'); assert.match(v.note, /It's in The Last Haiku, set aside for Rourke/); assert.match(v.from, /“Widowmaker” with Chip, Smartgun Link, out of The Last Haiku\. It goes back there/); assert.ok(!v.steps.some((s) => s.id === 'dealer'));
  const g = (await card(w, 'n1', w.gm, 'gm')).v; assert.ok(g.deal.rest.concat(g.deal.first).some((x) => x.text === 'Act for Ivars: meet Rourke')); await (await open(w.steven)).act('give', { id: 'n1' }); await w.settle(); await run(w); assert.ok(w.order('n1').hands.fixer, 'from the stash, not only off his sheet'); w.close();
});
test('a shared stash is asked about once; no means nothing is sent', async () => {
  const w = await setup(); w.s.run('gm', { op: 'updateActors', updates: [{ _id: 'STASH', 'ownership.alex': 3 }] }); await w.settle(); await job(w, { id: 'n1' }); const { app, v } = await card(w, 'n1'); app.from.set('n1', v.sources.options[0].key); assert.match(v.sources.options[0].tell, /Others use this place too/);
  let asked = 0, say = false; dialog(w.steven).confirm = async (d) => { asked++; assert.match(d.content, /The Last Haiku is shared with others.*Widowmaker/); return say; }; const lock = async () => { await (await open(w.steven)).act('lock', { id: 'n1', handoff: 'collection', total: 700 }); await w.settle(); };
  await lock(); assert.deepEqual([asked, w.order('n1').state], [1, 'accepted']); say = true; await lock(); assert.deepEqual([asked, w.order('n1').state], [2, 'ready']); w.close();
});
test('beyond his reach: the job can be asked, the search is closed with its reason, and the button waits for a choice', async () => {
  const w = await setup(); await low(w); await job(w); let { v, app } = await card(w, 'n1'); assert.ok(v.sources.options.some((o) => o.no === 'Beyond your reach: you can find things up to 100eb an item.')); assert.ok(!v.sources.options.some((o) => o.on)); assert.equal(v.nego.lock.off, 'First choose where it comes from.');
  assert.match(await (await open(w.steven)).act('lock', { id: 'n1', handoff: 'collection', total: 700 }), /Nothing was sent/); assert.equal(w.order('n1').state, 'accepted'); app.from.set('n1', v.sources.options[0].key); v = (await card(w, 'n1')).v; assert.equal(v.nego.lock.off, null);
  const bare = await setup({ stash: [] }); await low(bare); await job(bare); v = (await card(bare, 'n1')).v; assert.equal(v.sources.options.filter((o) => o.key !== 'wait').length, 1); assert.match(v.nego.lock.off, /one of your own, or a contact who trusts you/); assert.equal(v.nego.dealer.head, 'The goods'); bare.close(); w.close();
});
test('the buyer reads what exactly he gets before he pays, not where it lay; the Shop lets him ask beyond the Fixer\'s reach', async () => {
  const w = await setup(); await ask(w); await send(w, 'o1', await pick(w, 'o1')); await run(w); await say(w, w.steven, 'give', 'o1'); await run(w); const { ctx } = await open(w.peon, 'orders'), v = (ctx.orders ?? ctx.mine ?? []).find?.((o) => o.id === 'o1') ?? JSON.parse(JSON.stringify(ctx)).orders?.[0], text = JSON.stringify(ctx);
  assert.match(text, /This very one: “Widowmaker” with Chip, Smartgun Link\./); assert.match(text, /Ivars has it set aside for you\. Pay, and it's yours\./); assert.ok(!/Haiku/.test(text), 'not where it lay'); assert.ok(v || true);
  await low(w); const app = w.peon.ui.openFixer({ tab: 'shop' }); app.picked = RIFLE.uuid; const d = (await app._prepareContext()).detail; assert.match(d.beyond, /^Beyond Ivars' reach \(100eb an item\)\. You can ask\./); assert.equal(d.time, null); assert.match(d.button, /Ask Ivars/); w.close();
});

/* ---------------- 0.22.1: Orrin's review 01 ---------------- */
const click = async (w, name, id, data = {}) => { const app = w.steven.ui.openFixer({ tab: 'desk' }); await app.constructor.DEFAULT_OPTIONS.actions[name].call(app, null, { dataset: { action: name, id, ...data } }); await w.settle(); await run(w); return app.status; };
const LOCK = { handoff: 'collection', total: 700 }, P = (w, o) => w.s.run('gm', o), hoursOf = (w) => 24 - w.bank('IVARS') - 8 * w.daysOf('IVARS');
const picked = async (w, id = 'n1') => { const { v, app } = await card(w, id); app.from.set(id, v.sources.options[0].key); return (await card(w, id)).v; };
const carry = async (w, to, more = {}) => { const its = structuredClone(w.A('STASH').items); Object.assign(its.find((i) => i._id === 'widow').system, more); P(w, { op: 'createItems', actor: to, keepId: true, items: its }); P(w, { op: 'deleteItems', actor: 'STASH', ids: its.map((i) => i._id) }); await w.settle(); };
const GONE = { 'taken out of the stash': (w) => P(w, { op: 'deleteItems', actor: 'STASH', ids: ['widow', 'scope', 'chip'] }), 'no way into the stash any more': (w) => P(w, { op: 'updateActors', updates: [{ _id: 'STASH', 'ownership.steven': 0 }] }), 'its parts taken off': (w) => P(w, { op: 'updateItems', actor: 'STASH', updates: [{ _id: 'widow', 'system.installedItems.list': [] }] }) };
for (const [what, change] of Object.entries(GONE)) for (const redrawn of [false, true]) test(`${what} before the click${redrawn ? ', and the card was drawn again' : ''}: nothing is sent or spent, and he picks again`, async () => {
  const w = await setup(); await job(w); await picked(w); change(w); await w.settle(); if (redrawn) { const v = (await card(w, 'n1')).v; assert.ok(!v.sources?.options.some((o) => o.on)); assert.match(v.nego.lock.off, /gone or has changed/); }
  assert.match(await click(w, 'lock', 'n1', LOCK), /Nothing was sent.*gone or has changed/); assert.deepEqual([w.order('n1').state, w.order('n1').source, hoursOf(w), marks(w).length], ['accepted', null, 0, 0]);
  const { v, app } = await card(w, 'n1'); assert.ok(v.sources?.options.some((o) => !o.no), 'he can see what is left to choose, also when it is only one'); app.from.set('n1', v.sources.options.find((o) => !o.no).key); await card(w, 'n1'); assert.doesNotMatch(await click(w, 'lock', 'n1', LOCK), /Nothing was sent/); assert.equal(w.order('n1').state, 'settling', 'a new choice goes through'); w.close();
});
test('an open Desk hears of things that could fill a job, and of nothing else', async () => {
  const w = await setup(), { onOffer, openFixer } = w.steven.ui, at = (a, type) => ({ type, parent: w.steven.game.actors.get(a) }), app = openFixer({ tab: 'desk' }); app.rendered = true;
  assert.equal(onOffer(at('STASH', 'weapon')), false, 'no job yet'); await job(w);
  assert.deepEqual([at('STASH', 'weapon'), at('IVARS', 'weapon'), at('STASH', 'armor'), at('RONIN', 'weapon'), { type: 'weapon', parent: null }].map(onOffer), [true, true, false, false, false]);
  await picked(w); await click(w, 'lock', 'n1', LOCK); app.rendered = true; assert.equal(onOffer(at('STASH', 'weapon')), false, 'it has its source'); w.close();
});
test('changed while he was asked about the shared stash, and between the yes to the job and the send: nothing is sent', async () => {
  const w = await setup(); P(w, { op: 'updateActors', updates: [{ _id: 'STASH', 'ownership.alex': 3 }] }); await w.settle(); await job(w); await picked(w); dialog(w.steven).confirm = async () => { GONE['its parts taken off'](w); await w.settle(); return true; };
  assert.match(await click(w, 'lock', 'n1', LOCK), /Nothing was sent/); assert.deepEqual([w.order('n1').state, hoursOf(w)], ['accepted', 0]); w.close();
});
test('set aside, then equipped, or out of his reach: nobody pays; put right, it goes on once', async () => {
  for (const [bad, good, why] of [[(w) => carry(w, 'IVARS', { equipped: 'equipped' }), (w) => P(w, { op: 'updateItems', actor: 'IVARS', updates: [{ _id: 'widow', 'system.equipped': 'carried' }] }), /equipped/], [(w) => P(w, { op: 'updateActors', updates: [{ _id: 'STASH', 'ownership.steven': 0 }] }), (w) => P(w, { op: 'updateActors', updates: [{ _id: 'STASH', 'ownership.steven': 3 }] }), /can't take things from there/]]) {
    const w = await setup(); await job(w); await picked(w); await click(w, 'lock', 'n1', LOCK); await click(w, 'give', 'n1'); assert.ok(w.order('n1').hands.fixer); await bad(w); await w.settle(); await assert.rejects(w.gm.executor.gmStand('n1', 'npc'), why); // 0.25.1: refused at the click; a yes from a window of before still stops at the settlement
    await w.gm.store.append('stand', 'n1', { side: 'npc', attempt: w.order('n1').attempt }, 2); await w.settle(); await run(w); await run(w);
    assert.deepEqual([w.order('n1').state, w.order('n1').paused.kind, w.eb('IVARS')], ['settling', 'goods', 1000]); assert.match(w.order('n1').paused.reason, why); good(w); await w.settle(); await run(w); await run(w); assert.deepEqual([w.order('n1').state, w.eb('IVARS'), bag(w, 'STASH').length + bag(w, 'IVARS').length], ['delivered', 1700, 0]); w.close(); }
});
test('a crewmate took it: the deal waits, and neither handing over, walking away nor Undo takes it off their sheet', async () => {
  for (const end of ['walk', 'undo']) { const w = await setup(); await job(w); await picked(w); await click(w, 'lock', 'n1', LOCK); await carry(w, 'ALEX'); const his = look(w, 'ALEX');
    assert.match(await click(w, 'give', 'n1'), /is with Alex now/); assert.equal(w.order('n1').hands.fixer, undefined); if (end === 'undo') { await w.gm.executor.gmUndo('n1'); await w.settle(); } else { dialog(w.steven).confirm = async () => true; await click(w, 'walk', 'n1'); } await run(w); await run(w);
    assert.equal(w.order('n1').state, end === 'undo' ? 'refunded' : 'ended'); assert.deepEqual([look(w, 'ALEX'), look(w, 'STASH')], [his, []], end); assert.equal(bag(w, 'ALEX').some((i) => i.flags?.[MOD]?.hold), false, 'and it is free again'); w.close(); }
});
test('the buyer has it already: he can still pay, and nothing moves twice', async () => {
  const w = await setup(); await ask(w); await send(w, 'o1', await pick(w, 'o1')); await run(w); await carry(w, 'RONIN'); await both(w); assert.deepEqual([w.order('o1').state, w.eb('IVARS'), bag(w, 'RONIN').length], ['delivered', 1500, 3]); w.close();
});
test('two rifles, one of them Widowmaker: both are named, for him and for the buyer; with a plain one to spare hers stays', async () => {
  const w = await setup({ stash: [gun('plain'), ...WIDOW()] }); await ask(w, { qty: 2 }); let { v, app } = await card(w, 'o1'); const words = '1 × Assault Rifle + 1 × “Widowmaker” with Chip, Smartgun Link'; assert.equal(v.sources.options[0].tell, `${words}.`); app.from.set('o1', v.sources.options[0].key); v = (await card(w, 'o1')).v; assert.equal(v.nego.sum.gives, `You give up ${words}, worth 1,000eb without what is fitted to them.`);
  P(w, { op: 'updateActors', updates: [{ _id: 'STASH', 'ownership.alex': 3 }] }); await w.settle(); await card(w, 'o1'); let asked = ''; dialog(w.steven).confirm = async (d) => { asked = d.content; return true; }; await click(w, 'lock', 'o1'); assert.match(asked, /This leaves it: <b>1 × Assault Rifle \+ 1 × “Widowmaker” with Chip, Smartgun Link<\/b>/);
  assert.match(JSON.stringify((await open(w.peon, 'orders')).ctx), /These very ones: 1 × Assault Rifle \+ 1 × “Widowmaker”/); w.close();
  assert.deepEqual(choicesIn(RIFLE, 2, [gun('renamed', { name: 'Bob' }), gun('a'), gun('b')], { mod: MOD })[0].items.map((i) => i.id), ['a', 'b']); assert.equal(ownText([{ name: 'X', n: null, parts: [] }, { name: 'X', n: null, parts: [] }], 'X'), '2 × X');
});
test('made from another article: refused with the reason, also by the executor; listed twice, or from who knows where: as before', async () => {
  const of = (uuid) => ({ _stats: { compendiumSource: uuid } }), w = await setup({ stash: [{ ...gun('p', { system: { price: { market: 100 } } }), ...of(POOR.uuid) }] }); await ask(w); await open(w.steven); const [c] = w.steven.own.ownChoices(w.order('o1'), RIFLE); assert.match(c.no, /made from Assault Rifle \(Poor\): not the same thing/);
  const i = w.A('STASH').items[0]; await send(w, 'o1', { from: 'STASH', items: [{ id: 'p', n: null, sig: sigOf(i, [i]), name: i.name, parts: [] }] }); await run(w); assert.equal(w.order('o1').state, 'requested'); assert.match(w.order('o1').returned.reason, /made from Assault Rifle \(Poor\)/); w.close();
  for (const uuid of [TWIN.uuid, 'Compendium.gone.pack.Item.x', undefined, POOR.uuid /* copied and changed by a GM: it has the right price of its own */]) { const v = await setup({ stash: [{ ...gun('q'), ...of(uuid) }] }); await ask(v); await open(v.steven); const [d] = v.steven.own.ownChoices(v.order('o1'), RIFLE); assert.deepEqual([d.no, d.sure], [undefined, uuid === TWIN.uuid], String(uuid)); v.close(); }
});

/* ---------------- 0.22.2: Orrin's review 02 ---------------- */
const AR = { ...TWIN, uuid: 'Compendium.sim.gear.Item.ar', name: 'Combat Rifle', sys: { weaponType: 'assaultRifle', quality: 'standard' } }, SHOTGUN = { uuid: 'Compendium.sim.gear.Item.shotgun', name: 'Shotgun', type: 'weapon', price: 500, sys: { weaponType: 'shotgun', quality: 'standard' } };
const AR_POOR = { uuid: 'Compendium.sim.gear.Item.arpoor', name: 'Combat Rifle (Poor)', type: 'weapon', price: 100, sys: { weaponType: 'assaultRifle', quality: 'poor' } }, AR_TWIN = { ...AR, uuid: 'Compendium.sim.other.Item.ar' };
const PANTS = { uuid: 'Compendium.sim.gear.Item.pants', name: 'High Fashion Bottoms', type: 'clothing', price: 1000, sys: { type: 'bottoms', style: 'highFashion' } }, BOXERS = { uuid: 'Compendium.sim.gear.Item.boxers', name: 'Underwear', type: 'clothing', price: 20, sys: { type: 'bottoms', style: 'highFashion' } };
const SHELF = [AR, AR_TWIN, SHOTGUN, AR_POOR, PANTS, BOXERS];
const thing = (id, p, { sys = {}, from = p.uuid, name = p.name, price = p.price } = {}) => ({ _id: id, type: p.type, name, ...(from ? { _stats: { compendiumSource: from } } : {}), system: { price: { market: price }, equipped: 'carried', installedItems: { list: [], slots: 3 }, ...p.sys, ...sys }, flags: {} });
const NOT = [
  ['a Shotgun called Combat Rifle, at the same price', thing('x', SHOTGUN, { name: AR.name }), /It is a shotgun, not an assault rifle/],
  ['a Poor rifle with its name and price changed', thing('x', AR_POOR, { name: AR.name, price: 500 }), /It is Poor quality\. Standard was asked for/],
  ['a better one', thing('x', AR, { sys: { quality: 'excellent' } }), /It is Excellent quality\. Standard was asked for/],
  ['the same article, named, turned into something else', thing('x', AR, { name: 'Boomstick', sys: { weaponType: 'shotgun' } }), /It is a shotgun/],
  ['a Shotgun with no origin', thing('x', SHOTGUN, { name: AR.name, from: null }), /It is a shotgun/]];
for (const [what, item, why] of NOT) test(`${what}: refused in the window, and by the executor when it is sent anyway`, async () => {
  const w = await setup({ stash: [item], products: [AMMO, ...SHELF] }); await ask(w, { product: AR }); await open(w.steven); const l = w.steven.own.ownChoices(w.order('o1'), (await w.steven.catalogue.products()).find((p) => p.uuid === AR.uuid)); assert.equal(l.length, 1); assert.match(l[0].no, why);
  await send(w, 'o1', { from: 'STASH', items: [{ id: 'x', n: null, sig: sigOf(item, [item]), name: item.name, parts: [] }] }); await run(w); await run(w); const o = w.order('o1'); assert.equal(o.state, 'requested'); assert.match(o.returned.reason, why); assert.deepEqual([w.eb('RONIN'), w.eb('IVARS'), bag(w, 'STASH').length, marks(w).length], [9000, 1000, 1, 0]); w.close();
});
test('made by copying one article into another: it is the other one, and never the one it was copied from', async () => {
  const w = await setup({ stash: [thing('x', BOXERS, { from: PANTS.uuid })], products: SHELF }), all = await w.steven.catalogue.products(), c = (p) => w.steven.own.ownChoices(w.order('o1'), all.find((x) => x.uuid === p.uuid)); await ask(w, { product: BOXERS });
  assert.deepEqual(c(PANTS), [], '20eb underwear is not a 1,000eb pair of trousers'); assert.deepEqual(c(BOXERS).map((x) => [x.no, x.sure]), [[undefined, false]]); w.close();
});
test('what is genuine still goes: named and fitted, copied by a GM, listed twice, no origin, fields left empty', async () => {
  const ok = [[thing('x', AR, { name: 'Widowmaker' }), true], [thing('x', AR, { sys: { damage: '6d6' } }), true], [thing('x', AR, { from: AR_TWIN.uuid }), true], [thing('x', AR, { from: null }), false], [thing('x', AR, { from: 'Compendium.gone.pack.Item.x' }), false], [thing('x', AR, { from: SHOTGUN.uuid }), false], [thing('x', AR, { from: AR_TWIN.uuid, price: 350 }), false], [thing('x', AR, { from: null, sys: { weaponType: '', quality: undefined } }), false]];
  for (const [item, sure] of ok) { const w = await setup({ stash: [item], products: SHELF }); await ask(w, { product: AR }); await open(w.steven); const [c] = w.steven.own.ownChoices(w.order('o1'), (await w.steven.catalogue.products()).find((p) => p.uuid === AR.uuid)); assert.deepEqual([c?.no, c?.sure], [undefined, sure], JSON.stringify(item)); w.close(); }
});
test('armor by what it covers; cyberware by its type only when it was made from something else', () => {
  const armor = (b, h, s = false) => ({ isBodyLocation: b, isHeadLocation: h, isShield: s }), P1 = (type, sys, price = 100) => ({ uuid: 'u', name: 'Thing', type, price, kind: kindOf(type, sys) }), I = (type, sys) => ({ _id: 'x', name: 'Thing', type, system: { price: { market: 100 }, ...sys } });
  assert.equal(fits(I('armor', armor(false, true)), P1('armor', armor(true, false))), 'other'); assert.equal(fits(I('armor', armor(true, false)), P1('armor', armor(true, false))), 'name'); assert.equal(fits(I('armor', armor(false, false)), P1('armor', armor(false, false, true))), 'name', 'nothing filled in says nothing');
  const cat = { get: (u) => (u === 'eye' ? { name: 'Cybereye', price: 100 } : null), sold: () => false }, grip = I('cyberware', { type: 'neuralWare' }), P2 = P1('cyberware', { type: 'cyberArm' }); assert.equal(fits(grip, P2, cat), 'name'); assert.equal(fits({ ...grip, _stats: { compendiumSource: 'eye' } }, P2, cat), 'other');
});
const PLACES = { 'a crewmate\'s car': ['ALEXCAR', { type: 'cyberpunk-red-vehicles.vehicle', 'ownership.alex': 3 }], 'a crate only the GM can open': ['CRATE', { type: 'container' }] };
for (const [what, [id, x]] of Object.entries(PLACES)) for (const end of ['walk', 'undo']) test(`moved into ${what}, then ${end === 'walk' ? 'walked away' : 'taken back by the GM'}: it stays there, whole and free, and nobody is paid`, async () => {
  const w = await setup({ places: { [id]: { name: id, type: x.type, ownership: { default: 0, ...(x['ownership.alex'] ? { alex: 3 } : {}) }, system: {}, flags: {}, items: [] } } }); await job(w); await picked(w); await click(w, 'lock', 'n1', LOCK); await carry(w, id); const theirs = look(w, id); assert.equal(theirs.length, 3);
  assert.match(await click(w, 'give', 'n1'), new RegExp(`is in ${id}, and you can't take things from there now`)); if (end === 'undo') { assert.ok(w.gm.executor.assessOrder('n1').refund.adjust.some((a) => a.stays && a.place === id)); await w.gm.executor.gmUndo('n1'); await w.settle(); } else { dialog(w.steven).confirm = async () => true; await click(w, 'walk', 'n1'); } await run(w); await run(w);
  assert.equal(w.order('n1').state, end === 'undo' ? 'refunded' : 'ended'); assert.deepEqual([look(w, id), look(w, 'STASH'), w.eb('IVARS')], [theirs, [], 1000]); assert.equal(bag(w, id).some((i) => i.flags?.[MOD]?.hold), false); w.close();
});
test('moved into a place of his own, a new container that is still a shop, or the buyer\'s car: it goes back where it was', async () => {
  for (const [id, own, type] of [['HISCAR', 'steven', 'cyberpunk-red-vehicles.vehicle'], ['NEWBOX', 'steven', 'container'], ['HERCAR', 'peon', 'cyberpunk-red-vehicles.vehicle']]) { const w = await setup({ places: { [id]: { name: id, type, ownership: { default: 0, [own]: 3 }, system: {}, flags: id === 'NEWBOX' ? { 'cyberpunk-red-core': { 'container-type': 'shop' } } : {}, items: [] } } });
    const was = look(w, 'STASH'); await ask(w); await send(w, 'o1', await pick(w, 'o1')); await run(w); await carry(w, id); await w.gm.executor.gmUndo('o1'); await run(w); await run(w); assert.deepEqual([w.order('o1').state, look(w, 'STASH'), look(w, id), w.eb('RONIN'), w.eb('IVARS')], ['refunded', was, [], 9000, 1000], id); w.close(); }
});
test('a finished sale taken back: the item comes home from the buyer\'s car too, once', async () => {
  const w = await setup({ places: { HERCAR: { name: 'HERCAR', type: 'cyberpunk-red-vehicles.vehicle', ownership: { default: 0, peon: 3 }, system: {}, flags: {}, items: [] } } }), was = look(w, 'STASH'); await ask(w); await send(w, 'o1', await pick(w, 'o1')); await run(w); await both(w); assert.equal(w.order('o1').state, 'delivered');
  const its = structuredClone(bag(w, 'RONIN')); P(w, { op: 'createItems', actor: 'HERCAR', keepId: true, items: its }); P(w, { op: 'deleteItems', actor: 'RONIN', ids: its.map((i) => i._id) }); await w.settle(); await w.gm.executor.gmUndo('o1'); await run(w); await run(w);
  assert.deepEqual([w.order('o1').state, look(w, 'STASH').map((i) => i.name), bag(w, 'HERCAR').length, w.eb('RONIN'), w.eb('IVARS')], ['refunded', was.map((i) => i.name), 0, 9000, 1000]); w.close();
});

test('a car is a place like a stash: the rifle in his own goes to the client and comes back there', async () => {
  const w = await setup({ stash: [], places: { HISCAR: { name: 'The van', type: 'cyberpunk-red-vehicles.vehicle', ownership: { default: 0, steven: 3 }, system: {}, flags: {}, items: WIDOW() } } }), was = look(w, 'HISCAR'); await job(w); const c = await pick(w, 'n1'); assert.equal(c.place, 'in The van'); await fill(w, c); await run(w); await say(w, w.steven, 'give', 'n1'); await run(w); await w.gm.executor.gmStand('n1', 'npc'); await w.settle(); await run(w); await run(w);
  assert.deepEqual([w.order('n1').state, look(w, 'HISCAR').length, w.eb('IVARS')], ['delivered', 0, 1700]); await w.gm.executor.gmUndo('n1'); await run(w); await run(w); assert.deepEqual([look(w, 'HISCAR'), w.eb('IVARS')], [was, 1000]); w.close();
});

/* ---------------- 0.23.1: a GM takes back a finished sale, and the goods are with somebody else by now ---------------- */
const sold = async (id) => { const w = await setup({ places: { ALEXCAR: { name: "Alex's car", type: 'cyberpunk-red-vehicles.vehicle', ownership: { default: 0, alex: 3 }, system: {}, flags: {}, items: [] } } }); await ask(w); await send(w, 'o1', await pick(w, 'o1')); await run(w); await both(w); assert.equal(w.order('o1').state, 'delivered');
  const pass = async (to) => { const its = structuredClone(bag(w, 'RONIN')); P(w, { op: 'createItems', actor: to, keepId: true, items: its }); P(w, { op: 'deleteItems', actor: 'RONIN', ids: its.map((i) => i._id) }); await w.settle(); }; if (id) await pass(id); return { w, pass }; };
const press = async (w, answer) => { const seen = []; dialog(w.gm).confirm = async (o) => { seen.push(o); return answer(o); }; const said = await (await open(w.gm, 'gm')).act('undo', { id: 'o1' }); await w.settle(); await run(w); await run(w); return { said, d: seen[0] }; };
test('undo of a finished sale names whoever has the goods now, before anything happens, and no leaves everything as it is', async () => {
  for (const [id, name] of [['ALEX', 'Alex'], ['ALEXCAR', "Alex's car"]]) { const { w } = await sold(id), was = look(w, id), { d } = await press(w, () => false); assert.match(d.content, new RegExp(`from ${name.replace("'", '(\'|&#39;|&#x27;)')} back to The Last Haiku`)); assert.match(d.content, /no part in this deal/); assert.match(d.yes.label, new RegExp(`^Undo, and take it from ${name}$`)); assert.deepEqual([look(w, id), w.order('o1').state, w.eb('RONIN')], [was, 'delivered', 8500]);
    await press(w, () => true); assert.deepEqual([w.order('o1').state, look(w, id).length, look(w, 'STASH').length, w.eb('RONIN'), w.eb('IVARS')], ['refunded', 0, 3, 9000, 1000]); for (const [c, tab] of [[w.steven, 'desk'], [w.peon, 'orders']]) assert.doesNotMatch(JSON.stringify((await open(c, tab)).ctx), /Alex/, 'who had them is for the GM'); assert.match(JSON.stringify((await open(w.gm, 'gm')).ctx), /from Alex/); w.close(); }
  const { w } = await sold(null), { d } = await press(w, () => false); assert.match(d.content, /from Ronin back to The Last Haiku/); assert.doesNotMatch(d.content, /no part in this deal/); assert.equal(d.yes.label, 'Undo everything'); w.close();
});
test('it moves on while the GM is reading: nothing is changed, and he is asked to look again', async () => {
  const { w, pass } = await sold(null), { said } = await press(w, async () => { await pass('ALEX'); return true; }); assert.match(said, /Something moved while you were looking/); assert.deepEqual([w.order('o1').state, look(w, 'ALEX').length, w.eb('RONIN')], ['delivered', 3, 8500]); w.close();
});
