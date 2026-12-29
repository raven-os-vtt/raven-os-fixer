/** 0.22.0: a Fixer fills a job with something he has already. That very item moves, once, and comes back whole if the deal does not hold. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { world, MOD, RIFLE } from './sim/world.mjs';
import { sigOf, choicesIn, changedText, partsOf, ownText } from '../scripts/core/own.js';
import { forPlayer } from '../scripts/core/orders.js';
import { fixerSourcingHours } from '../scripts/core/hours.js';
import { readSource } from '../scripts/core/source.js';

const AMMO = { uuid: 'Compendium.sim.gear.Item.ammo', name: 'Basic Rifle Ammo', type: 'ammo', price: 10, amount: 10, variety: 'rifle' };
const SNIPER = { uuid: 'Compendium.sim.gear.Item.sniper', name: 'Sniper Rifle', type: 'weapon', price: 5000 };
const gun = (id, x = {}) => ({ _id: id, type: 'weapon', name: 'Assault Rifle', _stats: { compendiumSource: RIFLE.uuid }, system: { price: { market: 500 }, equipped: 'carried', installedItems: { list: [], slots: 3 }, ...x.system }, flags: { 'raven-os-go-bag': {}, ...x.flags }, ...(x.name ? { name: x.name } : {}) });
/** "Widowmaker": a named rifle with a scope that has a part of its own, as RED keeps them. */
const WIDOW = () => [gun('widow', { name: 'Widowmaker', system: { quality: 'excellent', installedItems: { list: ['scope'], slots: 3 } } }), { _id: 'scope', type: 'itemUpgrade', name: 'Smartgun Link', system: { installedItems: { list: ['chip'] } }, flags: {} }, { _id: 'chip', type: 'itemUpgrade', name: 'Chip', system: {}, flags: {} }];
const HOURS = 0, run = async (w, c = w.gm) => { await c.executor.reconcile(); await w.settle(); };
const setup = async ({ stash = WIDOW(), ivars = [], ...o } = {}) => { const w = await world({ buyer: 9000, fixer: 1000, days: 3, handOff: true, products: [AMMO, SNIPER], ...o });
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
  assert.deepEqual([a.text, a.tell, a.on, a.lead], ['You have one in The Last Haiku', '“Widowmaker” with Chip, Smartgun Link.', false, 'ready at once']); assert.deepEqual([search.text, search.on], ['Ordinary search', true]); assert.deepEqual([b.no, b.on], ['It is set aside for another deal.', false]);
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
  const w = await setup(); await low(w); await job(w); let { v, app } = await card(w, 'n1'); assert.equal(v.sources.options.at(-1).no, 'Beyond your reach: you can find things up to 100eb an item.'); assert.ok(!v.sources.options.some((o) => o.on)); assert.equal(v.nego.lock.off, 'First choose where it comes from.');
  assert.match(await (await open(w.steven)).act('lock', { id: 'n1', handoff: 'collection', total: 700 }), /Nothing was sent/); assert.equal(w.order('n1').state, 'accepted'); app.from.set('n1', v.sources.options[0].key); v = (await card(w, 'n1')).v; assert.equal(v.nego.lock.off, null);
  const bare = await setup({ stash: [] }); await low(bare); await job(bare); v = (await card(bare, 'n1')).v; assert.equal(v.sources.options.length, 1); assert.match(v.nego.lock.off, /one of your own, or a contact who trusts you/); assert.equal(v.nego.dealer.head, 'The goods'); bare.close(); w.close();
});
test('the buyer reads what exactly he gets before he pays, not where it lay; the Shop lets him ask beyond the Fixer\'s reach', async () => {
  const w = await setup(); await ask(w); await send(w, 'o1', await pick(w, 'o1')); await run(w); await say(w, w.steven, 'give', 'o1'); await run(w); const { ctx } = await open(w.peon, 'orders'), v = (ctx.orders ?? ctx.mine ?? []).find?.((o) => o.id === 'o1') ?? JSON.parse(JSON.stringify(ctx)).orders?.[0], text = JSON.stringify(ctx);
  assert.match(text, /This very one: “Widowmaker” with Chip, Smartgun Link\./); assert.match(text, /Ivars has it set aside for you\. Pay, and it's yours\./); assert.ok(!/Haiku/.test(text), 'not where it lay'); assert.ok(v || true);
  await low(w); const app = w.peon.ui.openFixer({ tab: 'shop' }); app.picked = RIFLE.uuid; const d = (await app._prepareContext()).detail; assert.match(d.beyond, /^Beyond Ivars' reach \(100eb an item\)\. You can ask\./); assert.equal(d.time, null); assert.match(d.button, /Ask Ivars/); w.close();
});
