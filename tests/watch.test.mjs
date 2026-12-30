/** 0.23.0: keeping an eye out. Watching is free and moves nothing; it calls once, for something new; and others read only the item and who is looking. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { world, MOD, RIFLE, KEVLAR } from './sim/world.mjs';
import { settle, step, seenAll, presence, together, readWanted, readWatch, meant, oppText, GRACE } from '../scripts/core/watch.js';
import { STARTERS, contactId } from '../scripts/core/merchants.js';
import { purchaseUnit } from '../scripts/core/prices.js';

const TACKS = STARTERS.find((m) => m.id === 'rfxBrassTacks');
const goods = ['weapon', 'ammo'].flatMap((type) => Array.from({ length: 60 }, (_, i) => ({ uuid: `Compendium.sim.gear.Item.${type}${i}`, name: `${type} ${i}`, type, price: [20, 50, 100, 500, 5000][i % 5] })));
const gun = (id, x = {}) => ({ _id: id, type: 'weapon', name: x.name ?? 'Assault Rifle', ...(x.from === null ? {} : { _stats: { compendiumSource: x.from ?? RIFLE.uuid } }), system: { price: { market: 500 }, equipped: 'carried', installedItems: { list: [], slots: 3 }, ...x.system }, flags: x.flags ?? {} });
const GROUPS = [{ id: 'a', name: 'A', members: [{ userId: 'peon', actorId: 'RONIN' }, { userId: 'steven', actorId: 'IVARS' }, { userId: 'alex', actorId: 'ALEX' }] }];
/** Peon is Ronin, Steven is Ivars the Fixer, Alex is Alex. The stash is Steven's to use, ALEXBOX is Alex's. */
const setup = async (o = {}) => { const box = (name, ...own) => ({ name, type: 'container', ownership: { default: 0, ...Object.fromEntries(own.map((x) => [x, 3])) }, system: {}, flags: {}, items: [] });
  const w = await world({ buyer: 9000, fixer: 9000, days: 3, handOff: true, products: goods, places: { ALEXBOX: box('Alex\'s box', 'alex'), OTHER: box('Another stash', 'steven') }, ...o });
  w.s.run('gm', { op: 'updateActors', updates: [{ _id: 'STASH', 'ownership.steven': 3 }] }); w.s.run('gm', { op: 'setting', key: 'groups', value: GROUPS }); w.alex = await w.join('alex'); w.told = [];
  for (const c of [w.peon, w.steven, w.alex]) { c.deck = true; hear(w, c); } await w.settle(); return w; };
const hear = (w, c) => { c.watch.startWatch({ tell: (x) => w.told.push([c.userId, x.item.name, x.news]) }); };
const P = async (w, o) => { w.s.run('gm', o); await w.settle(); }, put = (w, actor, ...items) => P(w, { op: 'createItems', actor, items, keepId: true }), gone = (w, actor, ...ids) => P(w, { op: 'deleteItems', actor, ids });
const look = async (w, ...cs) => { for (const c of cs.length ? cs : [w.peon, w.steven, w.alex]) { await c.watch.lookNow(); await w.settle(); } };
const run = async (w) => { await w.gm.executor.reconcile(); await w.settle(); };
const job = async (w, { id = 'n1', product = RIFLE, qty = 1, take = false } = {}) => { await w.gm.store.append('npcoffer', id, { fixerActorId: 'IVARS', fixerUserId: 'steven', routeId: 'fixer:IVARS', line: { uuid: product.uuid, name: product.name, img: '', type: product.type, unitPrice: product.price, qty, unitSize: 1 }, total: 700 * qty, live: true, npc: { name: 'Rourke', handoff: 'collection', bonus: 0, notes: 'Bring it to the docks' } }); await w.settle(); if (take) { await w.steven.store.append('take', id, {}); await w.settle(); } };
const open = async (c, tab) => { const app = c.ui.openFixer({ tab }), ctx = await app._prepareContext(); return { app, ctx, act: async (name, dataset = {}) => { await app.constructor.DEFAULT_OPTIONS.actions[name].call(app, null, { dataset: { action: name, ...dataset } }); return app.status; } }; };
const eye = async (w, id = 'n1') => { const d = await open(w.steven, 'desk'); const s = await d.act('eye', { id }); await w.settle(); return s; };
const row = async (w, id = 'n1') => (await w.steven.tasks()).find((t) => t.orderId === id);
const pages = (w, user, key) => Object.values(Object.values(w.s.world.journals).find((j) => j.flags?.[MOD]?.userId === user).pages).filter((p) => p.flags?.[MOD]?.[key]);
const hours = (w) => 24 - w.bank('IVARS') - 8 * w.daysOf('IVARS');
const know = async (w) => { await w.gm.merchants.grantContact('IVARS', TACKS.id); await w.settle(); };
const news = (w, user) => w.told.filter((t) => t[0] === user).map((t) => t[2]);

/* ---------------- the rules ---------------- */

test('marks: what went away and comes back soon is the same thing; later, or one more, is new; a shelf has no such rest', () => {
  const o = (k, n = 1, ok = n) => ({ k, n, ok }), w0 = { seen: [], told: [] };
  let s = step(w0, [o('oA')], 0); assert.deepEqual([s.fresh.length, s.tell.length], [1, 1]); s = step(s, [o('oA')], 1); assert.deepEqual([s.fresh.length, s.tell.length, s.changed], [1, 0, false], 'it stays, and is said once');
  const kept = { ...s, seen: seenAll(s.seen, [o('oA')]) }; assert.equal(step(kept, [o('oA')], 2).fresh.length, 0);
  const out = step(kept, [], 10); assert.equal(step(out, [o('oA')], 20).fresh.length, 0, 'put back'); assert.equal(step(step(out, [], 10 + GRACE), [o('oA')], 11 + GRACE).fresh.length, 1, 'another one, much later'); assert.equal(step(kept, [o('oA', 2)], 3).fresh.length, 1, 'a second one');
  const shelf = { ...w0, seen: seenAll([], [o('sB')]), told: seenAll([], [o('sB')]) }; assert.equal(step(step(shelf, [], 5), [o('sB')], 6).tell.length, 1, 'sold out and back is news');
  assert.deepEqual(settle([['oA', 2, 0, 0, 0]], [o('oA', 1)], 5), [['oA', 2, 5, 0, 1]]); assert.deepEqual(settle([['oA', 2, 5, 0, 1]], [o('oA', 1)], 5 + GRACE), [['oA', 1, 0, 0, 0]]); assert.equal(step(w0, [o('oC', 1, 0)], 0).fresh.length, 0, 'there, but not to be had now');
});
test('what is there: carried from one stash to another is one thing; enough of them or none; by name alone is only possible', () => {
  const at = (l, need = 1, o = {}) => presence(RIFLE, need, l, { mod: MOD, ...o }), both = together('w', [{ id: 'A', name: 'Attic', found: at([gun('a')]) }, { id: 'B', name: 'Boat', found: at([gun('b')]) }]);
  assert.deepEqual(both.map((x) => [x.n, x.ok, x.at.map((a) => a.id)]), [[2, 2, ['A', 'B']]]); const one = (id) => together('w', [{ id, name: id, found: at([gun(id)]) }])[0].k; assert.equal(one('A'), one('B')); assert.doesNotMatch(one('A'), /Rifle/);
  assert.deepEqual(at([gun('a')], 2), []); assert.equal(at([gun('a'), gun('b', { system: { equipped: 'equipped' } })], 2, { give: true, worn: true })[0].ok, 0); assert.equal(at([gun('a', { flags: { [MOD]: { hold: 'x' } } })]).length, 0, 'set aside for a deal');
  const maybe = together('w', [{ id: 'A', name: 'Attic', found: at([gun('a', { from: null })]) }])[0]; assert.equal(maybe.sure, false); assert.match(oppText(maybe, { name: 'Assault Rifle' }), /^There is one in Attic\. Only the name says it is the same thing/);
  const ammo = { uuid: 'u', name: 'Rounds', type: 'ammo', price: 10, variety: 'rifle' }, n = (amount) => presence(ammo, purchaseUnit(ammo).size, [{ _id: 'x', type: 'ammo', name: 'Rounds', _stats: { compendiumSource: 'u' }, system: { amount } }], { mod: MOD }).length; assert.deepEqual([n(9), n(10), n(40)], [0, 1, 1]);
});
test('the records: anything unreadable is nothing, and what is shared has room for the item and a name only', () => {
  assert.equal(readWatch({ v: 1, actorId: 'a' }), null); assert.equal(readWanted({ v: 1, actorId: 'a', item: RIFLE, to: [] }), null);
  assert.deepEqual(readWanted({ v: 1, actorId: 'a', item: { ...RIFLE, client: 'Rourke' }, to: ['b', 'b', 7], order: 'n1', note: 'x' }), { v: 1, actorId: 'a', item: { uuid: RIFLE.uuid, name: RIFLE.name, type: 'weapon', img: '' }, to: ['b'] });
  const g = [{ members: [{ userId: 'u1', actorId: 'a' }, { userId: 'u2', actorId: 'b' }] }], me = { userId: 'u2', actorId: 'b' }, by = { userId: 'u1' }; assert.ok(meant({ actorId: 'a', to: 'crew' }, { by, me }, g)); assert.ok(!meant({ actorId: 'a', to: ['c'] }, { by, me }, g)); assert.ok(!meant({ actorId: 'a', to: ['b'] }, { by, me }, []), 'no crew any more'); assert.ok(!meant({ actorId: 'x', to: 'crew' }, { by, me }, g), 'not a character of whoever wrote it');
});

/* ---------------- on a job ---------------- */

test('a job on watch: free, nothing locked in, out of Needs you; then a rifle turns up and it is back, said once, also after a reload', async () => {
  const w = await setup(); await put(w, 'STASH', gun('old')); await job(w); assert.match((await open(w.steven, 'desk')).ctx.deck.one.sources.options.at(-1).text, /Keep an eye out/);
  assert.match(await eye(w), /You keep an eye out for Assault Rifle\. Nothing was spent/); assert.deepEqual([w.order('n1').state, w.order('n1').source, hours(w), w.eb('IVARS')], ['accepted', null, 0, 9000]);
  let r = await row(w); assert.deepEqual([r.state, r.waitsOn], ['waiting', 'Keeping an eye out']); let { ctx } = await open(w.steven, 'desk'); assert.deepEqual(ctx.deck.groups.map((g) => g.label), ['Keeping an eye out']); assert.equal(ctx.tabs.find((t) => t.id === 'desk').count, null);
  assert.equal(ctx.deck.one.label, 'Keeping an eye out'); assert.match(ctx.deck.one.note, /You know about: in The Last Haiku\./); assert.ok(ctx.deck.one.nego.eye.on); await look(w); assert.deepEqual(news(w, 'steven'), [], 'what was there is no reason to call');
  await put(w, 'STASH', gun('new')); await look(w); await look(w); assert.deepEqual(news(w, 'steven'), ['There is one in The Last Haiku.']); r = await row(w); assert.deepEqual([r.state, r.title], ['needs', 'A way opened: Assault Rifle']); assert.deepEqual((await open(w.steven, 'desk')).ctx.deck.groups.map((g) => g.label), ['Needs you']);
  const again = await w.join('steven'); again.deck = true; hear(w, again); await look(w, again); assert.equal(news(w, 'steven').length, 1, 'a new browser does not say it again'); assert.equal((await again.tasks()).find((t) => t.orderId === 'n1').state, 'needs', 'but it still waits for him');
  assert.deepEqual([hours(w), w.eb('IVARS'), w.A('STASH').items.filter((i) => i.flags?.[MOD]).length], [0, 9000, 0], 'nothing reserved, bought or spent'); w.close();
});
test('keep watching: not this one, and carrying it about calls nobody; one more does', async () => {
  const w = await setup(); await job(w); await eye(w); await put(w, 'STASH', gun('a')); await look(w); const d = await open(w.steven, 'desk'); assert.match(await d.act('eyeKeep', { id: 'n1' }), /You go on watching/); await w.settle(); assert.equal((await row(w)).state, 'waiting');
  await gone(w, 'STASH', 'a'); await look(w); await put(w, 'OTHER', gun('b')); await look(w); assert.equal((await row(w)).state, 'waiting', 'the same rifle in another stash'); assert.equal(news(w, 'steven').length, 1); await put(w, 'STASH', gun('c')); await look(w); assert.equal((await row(w)).state, 'needs'); assert.equal(news(w, 'steven').length, 2); w.close();
});
test('gone again before he looked, or out of his hands: he goes on watching by himself', async () => {
  for (const off of [(w) => gone(w, 'STASH', 'a'), (w) => P(w, { op: 'updateActors', updates: [{ _id: 'STASH', 'ownership.steven': 0 }] }), (w) => P(w, { op: 'updateActors', updates: [{ _id: 'STASH', 'flags.cyberpunk-red-core.container-type': 'shop' }] })]) {
    const w = await setup(); await job(w); await eye(w); await put(w, 'STASH', gun('a')); await look(w); assert.equal((await row(w)).state, 'needs'); await off(w); await look(w); assert.equal((await row(w)).state, 'waiting'); assert.equal((await open(w.steven, 'desk')).ctx.deck.one.label, 'Keeping an eye out'); w.close(); }
});
test('the way that opened goes through as any other, is looked at again by the executor, and the watch is over with the job', async () => {
  const w = await setup(); await job(w); await eye(w); await put(w, 'STASH', gun('a')); await look(w); let d = await open(w.steven, 'desk'); const key = d.ctx.deck.one.sources.options[0].key; d.app.from.set('n1', key); d = await open(w.steven, 'desk'); assert.ok(d.ctx.deck.one.nego.lock.off === null && !d.ctx.deck.one.nego.eye);
  assert.match(await d.act('lock', { id: 'n1', handoff: 'collection', total: 700 }), /You are on it/); await w.settle(); await look(w); assert.equal(pages(w, 'steven', 'watch').length, 1, 'sent, not begun: it may still come back'); await gone(w, 'STASH', 'a'); await run(w); assert.match(w.order('n1').returned.reason, /not where it was/); await look(w); assert.equal((await row(w)).state, 'waiting'); assert.equal(hours(w), 0);
  await put(w, 'STASH', gun('b', { name: 'Widowmaker' })); await look(w); d = await open(w.steven, 'desk'); d.app.from.set('n1', d.ctx.deck.one.sources.options[0].key); d = await open(w.steven, 'desk'); await d.act('lock', { id: 'n1', handoff: 'collection', total: 700 }); await w.settle(); await run(w); assert.equal(w.order('n1').state, 'settling'); await look(w); assert.deepEqual(pages(w, 'steven', 'watch'), []); w.close();
});
test('a paid search is never started by watching, only by picking it: then it costs what it always costs', async () => {
  const w = await setup(); await job(w); await eye(w); let d = await open(w.steven, 'desk'); const opts = d.ctx.deck.one.sources.options; assert.deepEqual(opts.map((o) => [o.text, o.when, o.on]), [['Ordinary search', '4.5h of work, then here at once', false], ['Keep an eye out', 'free, it stays on the job', true]]); assert.match(await d.act('lock', { id: 'n1', handoff: 'collection', total: 1 }), /Nothing was sent|price changed/); await w.settle(); assert.equal(w.order('n1').state, 'accepted'); await look(w); assert.equal(w.told.length, 0, 'that a search is possible is no news');
  d.app.from.set('n1', 'open'); d = await open(w.steven, 'desk'); await d.act('lock', { id: 'n1', handoff: 'collection', total: 700 }); await w.settle(); await run(w); assert.equal(hours(w), 4.5); await look(w); assert.deepEqual(pages(w, 'steven', 'watch'), []); w.close();
});
test('a crewmate\'s request waits the same way; stopping gives it back to him; ended or turned down, nothing is left behind', async () => {
  const w = await setup(); await w.request('o1'); await eye(w, 'o1'); assert.equal((await row(w, 'o1')).waitsOn, 'Keeping an eye out'); const d = await open(w.steven, 'desk'); assert.match(await d.act('eyeStop', { id: 'o1' }), /The job is still yours/); await w.settle(); assert.equal((await row(w, 'o1')).state, 'needs'); assert.deepEqual(pages(w, 'steven', 'watch'), []);
  await eye(w, 'o1'); await w.steven.watch.shareWatch(w.steven.watch.eyeOf('o1').id, 'crew'); await w.settle(); assert.equal(pages(w, 'steven', 'wanted').length, 1); await w.peon.store.append('cancel', 'o1', {}); await w.settle(); await look(w); assert.deepEqual([pages(w, 'steven', 'watch').length, pages(w, 'steven', 'wanted').length], [0, 0]); w.close();
});
test('two of them wanted: one is a lead (0.27.0), and the second is one more; a guess by name comes back as a possible match', async () => {
  const w = await setup(); await job(w, { qty: 2 }); await eye(w); await put(w, 'STASH', gun('a')); await look(w); assert.match(news(w, 'steven')[0], /^There is 1 of the 2 you still need in /); await put(w, 'OTHER', gun('b')); await look(w); assert.equal(news(w, 'steven').length, 2); assert.match(news(w, 'steven')[1], /^All 2 you still need are in .* and /); await put(w, 'STASH', gun('c')); await look(w); assert.equal(w.told.length, 2, 'he knows of enough'); w.close();
  const v = await setup(); await job(v); await eye(v); await put(v, 'STASH', gun('a', { from: null })); await look(v); assert.match(news(v, 'steven')[0], /Only the name says it is the same thing/); v.close();
});

/* ---------------- people he knows ---------------- */

test('a contact\'s shelf: called when they have it, not for staying there; sold out and back is new; a stranger\'s shelf says nothing', async () => {
  const w = await setup(), at = (week) => P(w, { op: 'world', key: 'time', value: week * 604800 + 60 }), week = w.gm.merchants.campaignWeek(), has = async (wk) => (await w.gm.merchants.shelf(TACKS, wk)); await know(w);
  let item, on; for (let k = week + 1; !item; k++) { const [a, b] = [await has(k - 1), await has(k)]; item = b.find((l) => l.type === 'weapon' && l.price <= 500 && l.price > 100 && !a.some((x) => x.uuid === l.uuid)); on = k; } await at(on - 1); await job(w, { product: item }); await eye(w); await look(w); assert.equal(w.told.length, 0);
  await at(on); await look(w); await look(w); assert.deepEqual(news(w, 'steven'), ['Brass Tacks has one this week.']); assert.equal((await row(w)).state, 'needs'); await w.gm.merchants.setStock(TACKS.id, item.uuid, 0); await w.settle(); await look(w); assert.equal((await row(w)).state, 'waiting', 'taken off the shelf'); await w.gm.merchants.setStock(TACKS.id, item.uuid, 2); await w.settle(); await look(w); assert.equal(news(w, 'steven').length, 2);
  await w.gm.merchants.grantContact('IVARS', TACKS.id, false); await w.settle(); await look(w); assert.equal((await row(w)).state, 'waiting', 'not a contact any more'); w.close();
});
test('beyond his reach only somebody who trusts him opens a way, and losing that trust closes it', async () => {
  const w = await setup(); let trust = false; const pid = 'pTacks', people = { version: 1, save: 1, introduce: 1, actions: {}, knows: () => true, pending: () => [], characters: () => [{ actor: w.steven.game.actors.get('IVARS') }], of: () => [{ id: pid, word: trust ? 'Trusted' : 'Good' }], cast: () => [] };
  await P(w, { op: 'setting', key: 'people', value: { v: 1, by: { [TACKS.id]: { p: pid, name: TACKS.name, told: ['IVARS'] } } } }); w.s.contacts = () => people; const dear = goods.find((g) => g.type === 'weapon' && g.price === 5000); await job(w, { product: dear }); await eye(w); await w.gm.merchants.setStock(TACKS.id, dear.uuid, 1); await w.settle(); await look(w); assert.equal(w.told.length, 0);
  trust = true; await look(w); assert.deepEqual(news(w, 'steven'), ['Brass Tacks has one this week.']); trust = false; await look(w); assert.equal((await row(w)).state, 'waiting'); w.close();
});

/* ---------------- everybody's own list ---------------- */

test('anybody, for himself: from the Shop, private, found in his own places, over when he has it', async () => {
  const w = await setup(); await P(w, { op: 'updateActors', updates: [{ _id: 'OTHER', 'ownership.peon': 3 }] }); let d = await open(w.peon, 'shop'); d.app.picked = RIFLE.uuid; d = await open(w.peon, 'shop'); assert.equal(d.ctx.detail.eye.on, false); assert.match(await d.act('watchAdd', { uuid: RIFLE.uuid }), /on your Watchlist\. It is free, and only you see it/); await w.settle(); await d.act('watchAdd', { uuid: RIFLE.uuid }); await w.settle(); assert.equal(pages(w, 'peon', 'watch').length, 1, 'twice is once');
  assert.equal((await open(w.peon, 'shop')).ctx.detail.eye.on, true); let l = (await open(w.peon, 'watch')).ctx.watch; assert.deepEqual([l.groups.map((g) => g.label), l.one.share.note.slice(0, 9), l.one.keep], [['For yourself'], 'Only you,', false]);
  await put(w, 'STASH', gun('a')); await look(w); assert.deepEqual(w.told, [], 'not a place of his'); await put(w, 'OTHER', gun('b')); await look(w); assert.deepEqual(news(w, 'peon'), ['There is one in Another stash.']); const t = (await w.peon.tasks()).find((x) => x.watch); assert.deepEqual([t.state, t.title, t.tab], ['needs', 'One turned up: Assault Rifle', 'watch']);
  l = (await open(w.peon, 'watch')).ctx; assert.deepEqual([l.watch.groups[0].label, l.watch.one.main.text, l.tabs.find((x) => x.id === 'watch').count], ['Turned up', 'Open Another stash', 1]); assert.ok(!(await w.gm.tasks()).some((x) => x.watch) && !(await w.steven.tasks()).some((x) => x.watch)); d = await open(w.peon, 'watch'); assert.match(await d.act('eyeStop', { id: l.watch.one.id, got: 'true' }), /off your Watchlist/); await w.settle(); assert.deepEqual(pages(w, 'peon', 'watch'), []); w.close();
});

test('what he puts on himself is no message, only an entry that waits for his answer; in a stash it is both', async () => {
  const w = await setup(); await P(w, { op: 'updateActors', updates: [{ _id: 'OTHER', 'ownership.peon': 3 }] }); await w.peon.watch.watchFor({ actorId: 'RONIN', item: RIFLE }); await w.settle(); await put(w, 'RONIN', gun('mine')); await look(w); assert.deepEqual(w.told, []); assert.equal((await w.peon.tasks()).find((x) => x.watch).state, 'needs'); await w.peon.watch.keepWatching(w.peon.watch.watches()[0].id); await w.settle();
  await put(w, 'OTHER', gun('b')); await look(w); assert.deepEqual(news(w, 'peon'), ['There is one on you and in Another stash.']); w.close();
});

/* ---------------- what the crew gets to know ---------------- */

test('shared from a job: they read the item and a name; no client, job, price, notes, place or supplier, on screen or in the record', async () => {
  const w = await setup(); await job(w); await eye(w); const id = w.steven.watch.eyeOf('n1').id; await look(w); assert.deepEqual(w.peon.watch.watches(), [], 'private until he says so'); await w.steven.watch.shareWatch(id, ['RONIN']); await w.settle(); await look(w);
  const [p] = pages(w, 'steven', 'wanted'); assert.deepEqual(p.flags, { [MOD]: { wanted: { v: 1, actorId: 'IVARS', item: { uuid: RIFLE.uuid, name: RIFLE.name, type: 'weapon', img: '' }, to: ['RONIN'] } } }); assert.deepEqual([p.name, p.text.content], ['wanted', '']); assert.ok(!p._id.includes(id) && !JSON.stringify(p).includes(id) && !JSON.stringify(p).includes('n1'));
  const mine = pages(w, 'steven', 'watch')[0]; assert.doesNotMatch(JSON.stringify(mine), /Rourke|docks|700|Haiku|Tacks/, 'and his private one names nobody either'); assert.deepEqual(w.alex.watch.watches(), [], 'not meant for Alex');
  const { ctx } = await open(w.peon, 'watch'); assert.deepEqual(ctx.watch.groups.map((g) => [g.label, g.rows[0].sub]), [['Your crew is looking for', 'Ivars is looking for one']]); assert.doesNotMatch(JSON.stringify(ctx), /Rourke|docks|700|n1|Haiku|on a job/); assert.equal(ctx.watch.one.share, null); assert.ok(!(await w.peon.tasks()).length, 'it is no task of theirs'); await assert.rejects(w.peon.watch.shareWatch(ctx.watch.one.id, 'crew'), /not on your Watchlist/); await assert.rejects(w.peon.watch.stopWatching(ctx.watch.one.id), /not on your Watchlist/); w.close();
});
test('whoever is told looks in his own places, is told once, and gives nothing away; nobody else hears of it', async () => {
  const w = await setup(); await put(w, 'ALEXBOX', gun('had')); await job(w); await eye(w); await w.steven.watch.shareWatch(w.steven.watch.eyeOf('n1').id, 'crew'); await w.settle(); await look(w); await look(w); assert.deepEqual(w.told, []); assert.match((await open(w.alex, 'watch')).ctx.watch.one.note, /You could help: there is one in Alex's box/);
  await put(w, 'ALEXBOX', gun('more')); await look(w); await look(w); assert.deepEqual(news(w, 'alex'), ["There is one in Alex's box."]); assert.deepEqual([news(w, 'steven'), news(w, 'peon')], [[], []]); const seen = JSON.stringify([(await open(w.steven, 'watch')).ctx, (await open(w.steven, 'desk')).ctx, (await open(w.peon, 'watch')).ctx, w.steven.watch.watches(), w.peon.watch.watches()]); assert.doesNotMatch(seen, /Alex's box/);
  assert.doesNotMatch(JSON.stringify(pages(w, 'alex', 'watch')), /box|had|more/i, 'nor does the record say where'); const again = await w.join('alex'); again.deck = true; hear(w, again); await look(w, again); assert.equal(news(w, 'alex').length, 1); w.close();
});
test('taken back, stopped, out of the crew, or the character is not his any more: it leaves their list, and their own record of it goes', async () => {
  const cases = { 'taken back': (w, id) => w.steven.watch.shareWatch(id, []), 'for somebody else now': (w, id) => w.steven.watch.shareWatch(id, ['ALEX']), stopped: (w, id) => w.steven.watch.stopWatching(id), 'out of the crew': (w) => P(w, { op: 'setting', key: 'groups', value: [{ ...GROUPS[0], members: GROUPS[0].members.slice(1) }] }), 'not his character': (w) => P(w, { op: 'updateActors', updates: [{ _id: 'IVARS', 'ownership.steven': 0 }] }), 'the job is over': async (w) => { await w.gm.store.append('withdraw', 'n1', {}).catch(() => {}); await w.steven.store.append('refuse', 'n1', { reason: 'no' }); } };
  for (const [what, off] of Object.entries(cases)) { const w = await setup(); await job(w); await eye(w); const id = w.steven.watch.eyeOf('n1').id; await w.steven.watch.shareWatch(id, ['RONIN']); await w.settle(); await look(w); assert.equal(w.peon.watch.watches().length, 1, what); assert.equal(pages(w, 'peon', 'watch').length, 1);
    await off(w, id); await w.settle(); if (what === 'the job is over') await look(w, w.steven); await look(w); assert.deepEqual(w.peon.watch.watches(), [], what); /* his own browser clears up when the job ends; theirs hears of that page like any other */ assert.deepEqual(pages(w, 'peon', 'watch'), [], what); await look(w); w.close(); }
});
test('a player cannot be told by a forged record: not from a character he does not play, not written by somebody else', async () => {
  const w = await setup(), rec = (actorId) => ({ [MOD]: { wanted: { v: 1, actorId, item: { ...RIFLE, img: '' }, to: 'crew' } } }), box = Object.values(w.s.world.journals).find((j) => j.flags?.[MOD]?.userId === 'alex')._id;
  await w.alex.send({ op: 'createPage', parent: box, data: { _id: 'forgedForged0001', name: 'wanted', flags: rec('IVARS') } }); await w.settle(); await look(w); assert.deepEqual(w.peon.watch.watches(), []); w.close();
});
test('watching has a limit, a preview is watched the same way, and Classic shows no page for it', async () => {
  const w = await setup(); await assert.rejects(w.peon.watch.watchFor({ actorId: 'IVARS', item: RIFLE }), /as that character/); await assert.rejects(w.steven.watch.watchFor({ actorId: 'IVARS', item: { ...RIFLE, uuid: 'Compendium.gone.x.Item.y' } }), /not in the catalogue/); w.steven.deck = false; await job(w, { take: true }); const { ctx } = await open(w.steven, 'desk'); assert.ok(!ctx.tabs.some((t) => t.id === 'watch')); assert.equal(ctx.desk.todo[0].sources, null); w.close();
});
test('a random hour at the table: nothing is ever spent, reserved or bought by watching; nobody reads more than he was let; nothing is said twice', async () => {
  for (const seed of (process.env.SEEDS ?? '1 2 3 4 5 6').split(' ').map(Number)) {
    let s = seed * 7919; const rnd = (n) => { s = (s * 1103515245 + 12345) % 2147483648; return Math.floor((s / 2147483648) * n); }, w = await setup(); await job(w); await eye(w); await w.steven.watch.watchFor({ actorId: 'IVARS', item: KEVLAR }); await w.settle(); let n = 0, to = [], crew = true; const log = [];
    const kevlar = (id) => ({ _id: id, type: 'armor', name: 'Kevlar', _stats: { compendiumSource: KEVLAR.uuid }, system: { price: { market: 50 }, installedItems: { list: [], slots: 0 } }, flags: {} }), spots = ['STASH', 'OTHER', 'IVARS', 'ALEXBOX', 'RONIN'];
    for (let k = 0; k < 22; k++) { const what = rnd(10), at = spots[rnd(spots.length)], id = w.steven.watch.eyeOf('n1')?.id, there = w.A(at).items.filter((i) => ['weapon', 'armor'].includes(i.type)); log.push(`${what}@${at}`);
      if (what <= 1) await put(w, at, rnd(2) ? gun(`g${n++}`) : kevlar(`k${n++}`)); else if (what === 2 && there.length) await gone(w, at, there[rnd(there.length)]._id); else if (what === 3 && id) await w.steven.watch.keepWatching(id);
      else if (what === 4 && id) { to = [[], ['RONIN'], ['ALEX'], 'crew'][rnd(4)]; await w.steven.watch.shareWatch(id, to); if (!crew && to !== 'crew') to = []; /* nobody to tell */ } else if (what === 5) await P(w, { op: 'updateActors', updates: [{ _id: 'OTHER', 'ownership.steven': rnd(2) ? 3 : 0 }] });
      else if (what === 6) { crew = !crew; await P(w, { op: 'setting', key: 'groups', value: crew ? GROUPS : [] }); } else if (what === 7) { const c = await w.join('steven'); c.deck = true; const before = w.told.length; await look(w); const had = w.told.length; hear(w, c); await look(w, c); assert.equal(w.told.length, had, `said again after a reload, seed ${seed}: ${log}`); c.close(); assert.ok(before <= had); }
      else if (what === 8 && there.some((i) => i.type === 'weapon')) { const g = there.find((i) => i.type === 'weapon'); await wear(w, at, g._id, g.system.equipped !== 'equipped'); }
      else if (what === 9 && id) { const last = w.steven.watch.eyeOf('n1').to; w.steven.fail((op) => /Page$/.test(op.op), { late: !!rnd(2) }); await w.steven.watch.shareWatch(id, ['RONIN']).catch(() => {}); w.steven.fails.length = 0; await look(w); to = w.steven.watch.eyeOf('n1').to; assert.ok([JSON.stringify(last), '["RONIN"]', '[]'].includes(JSON.stringify(to))); }
      await w.settle(); await look(w); const t0 = w.told.length; await look(w); assert.equal(w.told.length, t0, `twice, seed ${seed}: ${log}`);
      const sees = (c, a) => c.watch.watches().length === (crew && (to === 'crew' || to.includes(a)) ? 1 : 0); assert.ok(sees(w.peon, 'RONIN') && sees(w.alex, 'ALEX'), `who reads it, seed ${seed}: ${log}`);
      assert.deepEqual([w.order('n1').state, w.order('n1').source, hours(w), w.eb('IVARS'), w.eb('RONIN')], ['accepted', null, 0, 9000, 9000]); assert.ok(spots.every((a) => w.A(a).items.every((i) => !i.flags?.[MOD]?.hold)));
      for (const p of pages(w, 'steven', 'wanted')) assert.deepEqual(Object.keys(p.flags[MOD].wanted).sort(), ['actorId', 'item', 'to', 'v']); assert.doesNotMatch(JSON.stringify(['peon', 'alex', 'steven'].flatMap((u) => pages(w, u, 'watch'))), /Rourke|docks|Haiku|stash|box/i);
      const want = [...w.A('STASH').items, ...w.A('IVARS').items, ...(w.A('OTHER').ownership.steven === 3 ? w.A('OTHER').items : [])].some((i) => i.type === 'weapon' && !(i.system.equipped === 'equipped' && w.A('IVARS').items.includes(i))); if (!want) assert.equal(w.steven.watch.eyeOf('n1').hit, null, 'calls him for nothing'); }
    w.close(); }
});

/* ---------------- 0.23.1: Orrin's review of 0.23.0 ---------------- */

const shared = async (to = ['RONIN']) => { const w = await setup(); await job(w); await eye(w); const id = w.steven.watch.eyeOf('n1').id; if (to) await w.steven.watch.shareWatch(id, to); await w.settle(); await look(w); return { w, id }; };
const reload = async (w, user) => { const c = await w.join(user); c.deck = true; hear(w, c); await look(w, c); return c; };
const quietly = (p) => p.then(() => null, (e) => e.message);

test('stopping ends the sharing whatever fails on the way: he is told it did not go through, or it is over for everybody', async () => {
  for (const late of [false, true]) for (const nth of [0, 1]) { // the first request of Stop fails, or the second; not sent at all, or done and never answered
    const { w, id } = await shared(); let k = 0; w.steven.fail((op) => ['deletePage', 'updatePage'].includes(op.op) && k++ === nth, { late }); const what = `late ${late}, request ${nth + 1}`;
    const d = await open(w.steven, 'desk'), said = await d.act('eyeStop', { id: 'n1' }); await w.settle(); await look(w, w.peon); const sees = w.peon.watch.watches().length === 1;
    if (/still yours/.test(said)) assert.equal(sees, false, `said to be over, and Ronin still reads it: ${what}`); else { assert.match(said, /did not go through/i, what); await look(w); assert.equal(w.steven.watch.eyeOf('n1') !== null, w.peon.watch.watches().length === 1, `he and his crew see the same: ${what}`); }
    const again = await reload(w, 'steven'); await w.settle(); await look(w); const on = !!again.watch.eyeOf('n1'); assert.equal(w.peon.watch.watches().length, on ? 1 : 0, `after a reload: ${what}`); assert.equal(pages(w, 'steven', 'wanted').length, on ? 1 : 0, `nothing is left lying about: ${what}`); if (on) { await again.watch.stopWatching(id); await w.settle(); await look(w); assert.equal(w.peon.watch.watches().length, 0); } w.close(); }
});
test('sharing and taking it back: a request that fails says so, and nobody reads what he does not see as shared', async () => {
  for (const [what, to, from] of [['share', ['RONIN'], null], ['take back', [], ['RONIN']], ['fewer', ['ALEX'], 'crew']]) for (const late of [false, true]) for (const nth of [0, 1]) {
    const { w, id } = await shared(from); let k = 0; w.steven.fail((op) => ['createPage', 'updatePage', 'deletePage'].includes(op.op) && k++ === nth, { late }); const err = await quietly(w.steven.watch.shareWatch(id, to)); await w.settle(); await look(w); await look(w); const note = `${what}, late ${late}, request ${nth + 1}`; w.steven.fails.length = 0;
    const mine = w.steven.watch.eyeOf('n1').to, reads = (c, a) => c.watch.watches().some((x) => x.of) === (mine === 'crew' || mine.includes(a)); assert.ok(reads(w.peon, 'RONIN') && reads(w.alex, 'ALEX'), `what he sees is what they get: ${note}`); if (!err) assert.deepEqual(mine, to, note); else assert.match(err, /did not go through/i, note);
    await reload(w, 'steven'); await w.settle(); await look(w); assert.ok(pages(w, 'steven', 'wanted').length <= 1, note); await w.steven.watch.shareWatch(id, []); await w.settle(); await look(w); assert.deepEqual([w.peon.watch.watches().length, w.alex.watch.watches().length, pages(w, 'steven', 'wanted').length], [0, 0, 0], note); w.close(); }
});
test('two clicks at once, or two browsers of his: one shared record, and stopping takes it from everybody', async () => {
  for (const two of [false, true]) { const { w, id } = await shared(null), other = two ? await reload(w, 'steven') : w.steven; await Promise.all([w.steven.watch.shareWatch(id, ['RONIN']), other.watch.shareWatch(id, ['RONIN'])]); await w.settle(); await look(w); await look(w); assert.equal(w.peon.watch.watches().length, 1); assert.equal(pages(w, 'steven', 'wanted').length, 1);
    await w.steven.watch.stopWatching(id); await w.settle(); await look(w); assert.deepEqual([w.peon.watch.watches().length, pages(w, 'steven', 'wanted').length], [0, 0]); w.close(); }
});
test('what 0.23.0 left behind counts for nothing: a shared record without its watch is read by nobody and goes at his next visit', async () => {
  const w = await setup(), box = Object.values(w.s.world.journals).find((j) => j.flags?.[MOD]?.userId === 'steven')._id; await w.steven.send({ op: 'createPage', parent: box, data: { _id: 'orphanOrphan0001', name: 'wanted', flags: { [MOD]: { wanted: { v: 1, actorId: 'IVARS', item: { ...RIFLE, img: '' }, to: 'crew' } } } } }); await w.settle();
  await look(w, w.peon); assert.deepEqual(w.peon.watch.watches(), []); await look(w, w.steven); assert.deepEqual(pages(w, 'steven', 'wanted'), []); w.close();
});
test('the job is called off while its Fixer is away: his crew stops seeing it at once', async () => {
  const w = await setup(); await w.request('o1'); await eye(w, 'o1'); await w.steven.watch.shareWatch(w.steven.watch.eyeOf('o1').id, ['ALEX']); await w.settle(); await look(w); assert.equal(w.alex.watch.watches().length, 1); w.steven.close(); await w.peon.store.append('cancel', 'o1', {}); await w.settle(); await look(w, w.alex); assert.deepEqual(w.alex.watch.watches(), []); assert.deepEqual(pages(w, 'alex', 'watch'), []); w.close();
});

const worn = (id) => gun(id, { system: { equipped: 'equipped' } }), wear = (w, actor, id, on) => P(w, { op: 'updateItems', actor, updates: [{ _id: id, 'system.equipped': on ? 'equipped' : 'carried' }] });
test('what counts is what he could hand over: the one he puts away calls him, one he has equipped does not', async () => {
  let w = await setup(); await put(w, 'IVARS', worn('mine')); await job(w); await eye(w); await look(w); assert.deepEqual(w.told, []); assert.doesNotMatch((await open(w.steven, 'desk')).ctx.deck.one.note, /You know about/, 'nothing he could use'); await wear(w, 'IVARS', 'mine', false); await look(w); assert.deepEqual(news(w, 'steven'), ['There is one on you.']); assert.equal((await row(w)).state, 'needs'); w.close();
  w = await setup(); await put(w, 'IVARS', gun('a'), worn('b')); await job(w); await eye(w); await look(w); await wear(w, 'IVARS', 'b', false); await look(w); assert.equal(news(w, 'steven').length, 1, 'the second of two'); w.close();
  w = await setup(); await put(w, 'STASH', gun('a')); await job(w); await eye(w); await put(w, 'IVARS', worn('new')); await look(w); assert.deepEqual(w.told, [], 'an equipped one is no way'); assert.equal((await row(w)).state, 'waiting'); assert.match((await open(w.steven, 'desk')).ctx.deck.one.note, /You know about: in The Last Haiku\./); await wear(w, 'IVARS', 'new', false); await look(w); assert.equal(news(w, 'steven').length, 1); w.close();
});
test('the same gun, drawn and put away all evening, calls nobody again; sold, and his own put away after that, does', async () => {
  let w = await setup(); await put(w, 'IVARS', gun('a')); await job(w); await eye(w); for (let k = 0; k < 3; k++) { await wear(w, 'IVARS', 'a', true); await look(w); await w.s.clock.sleep(GRACE + 60000); await look(w); await wear(w, 'IVARS', 'a', false); await look(w); } assert.deepEqual(w.told, []); assert.equal((await row(w)).state, 'waiting'); w.close();
  w = await setup(); await put(w, 'STASH', gun('a')); await put(w, 'IVARS', worn('b')); await job(w); await eye(w); await look(w); await gone(w, 'STASH', 'a'); await look(w); await w.s.clock.sleep(GRACE + 60000); await look(w); await wear(w, 'IVARS', 'b', false); await look(w); assert.equal(news(w, 'steven').length, 1); w.close();
});
test('away longer than the rest is another one, whether or not anybody looked in the meantime', async () => {
  for (const looked of [false, true]) { const w = await setup(); await put(w, 'STASH', gun('a')); await job(w); await eye(w); await look(w); await gone(w, 'STASH', 'a'); await look(w); await w.s.clock.sleep(GRACE + 60000); if (looked) await look(w); await put(w, 'STASH', gun('b')); await look(w); assert.equal(news(w, 'steven').length, 1, `looked: ${looked}`); w.close(); }
  const o = (ok, n = ok) => [{ k: 'oA', n, ok }]; let s = { seen: seenAll([], o(2)), told: seenAll([], o(2)) }; s = step(s, o(1), 10); assert.equal(step(s, o(2), 20).tell.length, 0); assert.equal(step(s, o(2), 11 + GRACE).tell.length, 1, 'one of two was away that long');
});
test('for a job and for himself, one item is one request to his crew, and stays while one of them does', async () => {
  const { w, id } = await shared(); await w.steven.watch.watchFor({ actorId: 'IVARS', item: RIFLE }); await w.settle(); const own = w.steven.watch.watches('IVARS').find((x) => !x.order).id; await w.steven.watch.shareWatch(own, 'crew'); await w.settle(); await put(w, 'RONIN', gun('had')); await look(w);
  const { ctx } = await open(w.peon, 'watch'); assert.equal(ctx.watch.groups.flatMap((g) => g.rows).length, 1); assert.equal(pages(w, 'peon', 'watch').length, 1); assert.equal(w.told.filter((t) => t[0] === 'peon').length <= 1, true); const n = w.told.length; await w.steven.watch.stopWatching(id); await w.settle(); await look(w); assert.equal(w.peon.watch.watches().length, 1, 'the other still stands'); assert.equal(w.told.length, n, 'and that is no news'); await w.steven.watch.stopWatching(own); await w.settle(); await look(w); assert.equal(w.peon.watch.watches().length, 0); w.close();
});
test('whoever asked sees that her Fixer keeps an eye out, and nothing else; nothing calls her', async () => {
  const w = await setup(); await w.request('o1'); const at = async (c = w.peon) => { const { ctx } = await open(c, 'orders'); return { one: ctx.deck.one, all: JSON.stringify(ctx) }; }, QUIET = /Ivars is keeping an eye out/; assert.doesNotMatch((await at()).all, QUIET); await eye(w, 'o1'); await put(w, 'STASH', gun('a')); await look(w); assert.ok(w.steven.watch.eyeOf('o1').hit);
  const { one, all } = await at(); assert.match(`${one.label} ${one.note}`, QUIET); assert.doesNotMatch(all, /Haiku|A way opened|There is one/, 'not where, and not that something turned up'); const t = (await w.peon.tasks()).find((x) => x.orderId === 'o1'); assert.deepEqual([t.state, t.detail], ['waiting', 'Ivars is keeping an eye out.']); assert.deepEqual(news(w, 'peon'), []); assert.doesNotMatch(JSON.stringify([(await open(w.alex, 'orders')).ctx, await w.alex.tasks()]), QUIET);
  await w.steven.watch.stopWatching(w.steven.watch.eyeOf('o1').id); await w.settle(); assert.doesNotMatch((await at()).all, QUIET); w.close();
});
test('two known, both taken out, one put back in time: that one is known for good, and the other one coming later still calls (Orrin, 0.23.1)', () => {
  const MIN = 60 * 1000, look = (n, not = 0) => (n + not ? [{ k: 'oX', kind: 'own', n: n + not, ok: n, sure: true, text: 'Assault Rifle', at: [{ id: 'STASH', name: 'The Last Haiku' }] }] : []);
  /** Looks at [minute, how many he could take, how many he could not]; which of them had something to tell. */
  const day = (looks, start = 2) => { let w = { seen: seenAll([], look(start)), told: [] }; return looks.flatMap(([t, n, not]) => { const r = step(w, look(n, not), 1e12 + t * MIN); w = { seen: r.seen, told: r.told }; return r.tell.length ? [t] : []; }); };
  assert.deepEqual(day([[0, 0], [5, 1], [31, 1], [90, 1]]), [], 'the one that came back after five minutes is not news at minute 31');
  assert.deepEqual(day([[0, 0], [5, 1], [31, 1], [40, 2]]), [40], 'the second one after 40 minutes is'); assert.deepEqual(day([[0, 0], [5, 1], [40, 2]]), [40], 'also when nobody looked in between');
  assert.deepEqual(day([[0, 0], [5, 1], [10, 2], [60, 2]]), [], 'both in time: nothing'); assert.deepEqual(day([[0, 0], [31, 1]]), [31], 'late is late'); assert.deepEqual(day([[0, 0], [5, 1], [31, 1], [32, 0], [70, 1]]), [70], 'and that one can go for good like any other');
  assert.deepEqual(day([[0, 1], [5, 0], [31, 0], [32, 1]]), [32], 'both gone, one after the other'); assert.deepEqual(day([[0, 0], [5, 1], [6, 1, 1], [31, 1, 1], [32, 2]]), [], 'one that turns up equipped is the missing one, worn');
});
