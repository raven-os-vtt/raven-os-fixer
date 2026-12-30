/** 0.27.0: keeping an eye out for what is still to be found on a job. Some of it is a lead; the number follows from the job; it rests only when nothing else is to be done. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { start, run, askList, npcList, L, RIFLE, KEVLAR, PISTOL, TOOL, OPEN, payAll, job, buy, has, money, spent, haggle, MOD, M, stock, partly, lockUnits, bring, send, pay } from './sim/parts.mjs';
import { readWatch, readWanted, asUnits, markOf, step, oppText, presence } from '../scripts/core/watch.js';
import { STARTERS } from '../scripts/core/merchants.js';

const M2 = STARTERS.find((m) => m.trade === 'weapons' && m.id !== M)?.id;
const GROUPS = [{ id: 'a', name: 'A', members: [{ userId: 'peon', actorId: 'RONIN' }, { userId: 'steven', actorId: 'IVARS' }, { userId: 'alex', actorId: 'ALEX' }] }];
const gun = (id, p = PISTOL) => ({ _id: id, type: p.type, name: p.name, _stats: { compendiumSource: p.uuid }, system: { price: { market: p.price }, equipped: 'carried', installedItems: { list: [], slots: 3 } }, flags: {} });
const deck = async (x) => { const w = await start(x); w.told = []; for (const c of [w.gm, w.peon, w.steven]) c.deck = true; w.steven.watch.startWatch({ tell: (t) => w.told.push(t.news) }); await w.settle(); return w; };
const look = async (w, c = w.steven) => { await c.watch.lookNow(); await w.settle(); };
/** What is on the shelves of people he knows: { merchant: { uuid: n } }. The page of a merchant stays when it is not named. */
const shelves = async (w, by) => { await stock(w, by); await look(w); };
const TAB = { fixer: ['steven', 'desk'], buyer: ['peon', 'orders'], gm: ['gm', 'gm'], list: ['steven', 'watch'] };
const chair = (w, who, id = 'j1') => { const [c, tab] = TAB[who]; const app = w[c].ui.openFixer({ tab }); app.jumpTo = id; return { app, see: async () => app._prepareContext(), one: async () => (await app._prepareContext()).deck?.one, click: async (action, data = {}) => { await app._prepareContext(); await app.constructor.DEFAULT_OPTIONS.actions[action].call(app, null, { dataset: { action, id, ...data } }); await w.settle(); await run(w); await look(w); return app.status; } }; };
const line = (v, name) => v.list.items.find((i) => i.name.includes(name));
const row = async (w, c = w.steven, id = 'j1') => (await c.tasks()).find((t) => t.orderId === id);
const pages = (w, user, key) => Object.values(Object.values(w.s.world.journals).find((j) => j.flags?.[MOD]?.userId === user).pages).filter((p) => p.flags?.[MOD]?.[key]).map((p) => p.flags[MOD][key]);
const eye = async (w, part = 'L1', id = 'j1') => { const o = job(w, id); await w.steven.watch.watchFor({ actorId: 'IVARS', item: o.lines?.find((l) => l.id === part) ?? o.line, orderId: id, part }); await w.settle(); };
const left = (w, part = 'L1', id = 'j1') => w.steven.watch.eyeOf(id, part)?.need ?? null;
const P = async (w, o) => { w.s.run('gm', o); await w.settle(); };

/* ---------------- the rules ---------------- */

test('six wanted, three bought, three watched: one that turns up is told as one of three; he buys it and two stay on the watch', async () => {
  const w = await deck(); await partly(w, { lines: [L(PISTOL, 6)] }); await lockUnits(w, [['L1', 3, OPEN]]); await payAll(w); await eye(w); assert.equal(left(w), 3); assert.deepEqual(w.told, []);
  await shelves(w, { [M]: { [PISTOL.uuid]: 1 } }); assert.deepEqual(w.told, ['Brass Tacks has 1 of the 3 you still need this week.']); await look(w); await look(w); assert.equal(w.told.length, 1, 'once');
  const s = chair(w, 'fixer'); let v = await s.one(); const i = v.list.items[0]; assert.match(i.note, /^A way opened: Brass Tacks has 1 of the 3/); assert.deepEqual([v.list.bar.title, v.list.bar.lock.slice(0, 14)], ['100eb for 1 of 3 items', 'Lock in 1 of 3']); assert.match(v.list.bar.text, /^Not in this: 2 × Heavy Pistol\. You keep an eye out for them: free/); assert.match(v.note, /^A way opened\. Brass Tacks has 1 of the 3 you still need this week\. /);
  assert.match(await s.click('lockList'), /^1 of 3 items are locked in\. You keep an eye out for 2 × Heavy Pistol\. /); assert.deepEqual(job(w).buys.map((b) => [b.supplier, b.lines[0].qty]), [['open_weapons', 3], [M, 1]]); await payAll(w); await look(w); assert.equal(left(w), 2); assert.equal(w.told.length, 1); w.close();
});
test('two merchants with some of it: both are told, each is a purchase of its own', async () => {
  const w = await deck(); await partly(w, { lines: [L(PISTOL, 6)] }); await eye(w); assert.ok(M2, 'two weapons merchants'); await shelves(w, { [M]: { [PISTOL.uuid]: 2 }, [M2]: { [PISTOL.uuid]: 1 } }); assert.equal(w.told.length, 1); assert.match(w.told[0], /Brass Tacks has 2 of the 6 you still need this week\./); assert.match(w.told[0], / has 1 of the 6 you still need this week\./);
  const s = chair(w, 'fixer'); await s.click('listItem', { id: 'j1/L1' }); let v = await s.one(); assert.deepEqual(v.list.items[0].places.map((p) => [p.qty, p.options.find((o) => o.on)?.key]), [[2, `shelf:${M}`], [4, 'eye']]); const some = v.list.items[0].places[1].options.find((o) => /has 1 of the 4/.test(o.text)); assert.ok(some, 'what the other one has is offered for the rest');
  assert.ok(!v.list.items[0].places[1].options.some((o) => /Brass Tacks has/.test(o.text)), 'those two are taken by the first part'); await pickBy(s, 'j1/L1#1', some.key); v = await s.one(); assert.deepEqual(v.list.items[0].places.map((p) => [p.qty, p.options.find((o) => o.on)?.key]), [[2, `shelf:${M}`], [1, `shelf:${M2}`], [3, 'eye']]); assert.equal(v.list.haggle?.tries.length ?? 0, 2); await s.click('lockList'); await payAll(w); await look(w); assert.equal(left(w), 3); assert.equal(job(w).buys.length, 2); w.close();
});
/** The radio button on the page. */
const pickBy = async (s, name, value) => { let on; const el = { dataset: { pick: name }, value, addEventListener: (_e, f) => { on = f; } }; const root = { querySelectorAll: (q) => (q.includes('data-pick') ? [el] : []), querySelector: () => null, classList: { toggle() {}, add() {}, remove() {} }, dataset: {} }; const { app } = s; const was = Object.getOwnPropertyDescriptor(app, 'element'); Object.defineProperty(app, 'element', { value: root, configurable: true, writable: true }); try { app._onRender({}, {}); } catch { /* the rest of the page is not there */ } if (was) Object.defineProperty(app, 'element', was); else delete app.element; if (!on) throw new Error('no radio'); on(); };

test('called off, undone, taken off: the number follows, and the watch ends with what it was for', async () => {
  const w = await deck({ lead: { premium: 24, costly: 24, expensive: 24, everyday: 24, cheap: 24 } }); await partly(w, { lines: [L(PISTOL, 6), L(TOOL)] }); await eye(w); await lockUnits(w, [['L1', 2, OPEN]]); await look(w); assert.equal(left(w), 4);
  await w.gm.executor.gmUndo(buy(w, 'open_weapons').id); await w.settle(); await run(w); await look(w); assert.equal(left(w), 6, 'a GM took it back'); await lockUnits(w, [['L1', 6, OPEN]]); await look(w); assert.equal(left(w), null, 'nothing is missing'); assert.equal(pages(w, 'steven', 'watch').length, 1, 'it rests: a purchase can fall through');
  await w.gm.executor.gmUndo(buy(w, 'open_weapons').id); await w.settle(); await run(w); await look(w); assert.equal(left(w), 6); await w.peon.store.append('cut', 'j1', { side: 'customer', units: [{ part: 'L1', qty: 4 }] }, 'cut:0'); await w.settle(); await look(w); assert.equal(left(w), 2); await w.peon.store.append('cut', 'j1', { side: 'customer', units: [{ part: 'L1', qty: 2 }] }, 'cut:1'); await w.settle(); await look(w);
  assert.deepEqual([left(w), pages(w, 'steven', 'watch').length], [null, 0], 'not wanted any more'); assert.deepEqual(w.told, []); w.close();
});
test('handed over in parts: the watch ends when they have them all, and with the job', async () => {
  const w = await deck(); await partly(w, { npc: {}, lines: [L(PISTOL, 2), L(TOOL)] }); await eye(w); await eye(w, 'L2'); await lockUnits(w, [['L1', 2, OPEN]]); await payAll(w); await look(w); assert.equal(pages(w, 'steven', 'watch').length, 2); await bring(w, [['L1', 2]]); await look(w); assert.deepEqual(pages(w, 'steven', 'watch').map((p) => p.part), ['L2']);
  await w.steven.store.appendNext('walk', 'j1', { attempt: job(w).attempt }); await w.settle(); await run(w); await look(w); assert.equal(job(w).state, 'ended'); assert.equal(pages(w, 'steven', 'watch').length, 0); w.close();
});

/* ---------------- what it asks of him ---------------- */

test('it rests only when all that is missing is on the watch and nothing else is to be done; goods he can bring stay in front', async () => {
  const w = await deck(); await partly(w, { lines: [L(PISTOL, 2), L(TOOL)] }); await eye(w); assert.equal((await row(w)).state, 'needs', 'the tool is still to choose'); assert.deepEqual((await chair(w, 'fixer').see()).deck.groups.map((g) => g.label), ['Needs you']); await eye(w, 'L2'); let r = await row(w); assert.deepEqual([r.state, r.eye, r.waitsOn], ['waiting', true, 'Keeping an eye out']);
  const s = chair(w, 'fixer'), groups = async () => (await s.see()).deck.groups.map((g) => [g.label, g.rows.length]); assert.deepEqual(await groups(), [['Keeping an eye out', 1]]); assert.equal((await s.see()).tabs.find((t) => t.id === 'desk').count, null);
  await lockUnits(w, [['L2', 1, OPEN]]); await payAll(w); await look(w); r = await row(w); assert.deepEqual([r.state, r.action], ['needs', 'Hand over'], 'one is here'); assert.deepEqual(await groups(), [['Needs you', 1]]); await bring(w, [['L2', 1]]); r = await row(w); assert.deepEqual([r.state, r.eye], ['waiting', true]); assert.match(r.detail, /You keep an eye out for 2 × Heavy Pistol\. 1 of 3 handed over/);
  await shelves(w, { [M]: { [PISTOL.uuid]: 1 } }); r = await row(w); assert.deepEqual([r.state, r.title, r.action], ['needs', 'A way opened: Heavy Pistol', 'Choose where']); assert.match(r.detail, /Brass Tacks has 1 of the 2 you still need this week\. For Ronin\./); assert.deepEqual(await groups(), [['Needs you', 1]]);
  const o = (await s.one()).list.items[0]; await s.click('eyeKeep', { id: o.watch.id }); r = await row(w); assert.deepEqual([r.state, r.eye], ['waiting', true], 'not this one'); const v = await s.one(); assert.deepEqual([v.label, v.list.bar.title, v.list.bar.quiet, v.list.bar.eye], ['Keeping an eye out', 'Keeping an eye out: Heavy Pistol', true, null]); assert.equal(w.told.length, 1); w.close();
});
test('one on its way, the other on the watch: under way, and it calls nobody', async () => {
  const w = await deck({ lead: { expensive: 24 } }); await partly(w, { lines: [L(PISTOL), L(RIFLE)] }); await eye(w); await lockUnits(w, [['L2', 1, OPEN]]); await look(w); const r = await row(w); assert.deepEqual([r.state, !!r.eye, r.waitsOn], ['waiting', false, 'Items being delivered']); assert.deepEqual((await chair(w, 'fixer').see()).deck.groups.map((g) => g.label), ['Under way']); w.close();
});
test('under way, one on the watch and one still to choose: it needs him', async () => {
  const w = await deck(); await partly(w, { lines: [L(PISTOL, 2), L(TOOL), L(RIFLE)] }); await lockUnits(w, [['L3', 1, OPEN]]); await payAll(w); await bring(w, [['L3', 1]]); await eye(w); assert.deepEqual((await chair(w, 'fixer').see()).deck.groups.map((g) => g.label), ['Needs you']); assert.match((await row(w)).detail, /^Still to find: Tech Tool\.$/); w.close();
});
test('all at once: what he has waits with him, nothing is handed over, and the agreement stays', async () => {
  const w = await deck(); await askList(w, [L(PISTOL, 3), L(TOOL)]); await lockUnits(w, [['L2', 1, OPEN]]); await payAll(w); await eye(w); const r = await row(w); assert.deepEqual([r.state, r.eye], ['waiting', true]); assert.match(r.detail, /1 of 4 items is there/); const s = chair(w, 'fixer'); assert.equal((await s.one()).list.deliver, null); assert.equal(job(w).parts, false);
  await shelves(w, { [M]: { [PISTOL.uuid]: 1 } }); await s.click('lockList'); await payAll(w); await look(w); assert.deepEqual([left(w), job(w).parts, job(w).drops.length], [2, false, 0]); await shelves(w, { [M]: { [PISTOL.uuid]: 3 } }); assert.match(w.told.at(-1), /Brass Tacks has all 2 you still need/); await s.click('lockList'); await payAll(w); await look(w); assert.equal(left(w), null); await s.click('give'); await chair(w, 'buyer').click('receive'); assert.equal(job(w).state, 'delivered'); await look(w); assert.equal(pages(w, 'steven', 'watch').length, 0); w.close();
});

/* ---------------- buying what turned up ---------------- */

test('a purchase from a watch is a new one: its own Haggle, no earlier deal, one try with each merchant on the job', async () => {
  const w = await deck(); await stock(w, { [M]: { [PISTOL.uuid]: 1 } }); await partly(w, { lines: [L(PISTOL, 3)] }); assert.ok(await haggle(w, M, ['L1'])); await lockUnits(w, [['L1', 1, { kind: 'shelf', merchantId: M, week: w.gm.merchants.campaignWeek() }]]); await payAll(w); const first = buy(w, M); await eye(w); await shelves(w, { [M]: { [PISTOL.uuid]: 3 } });
  const s = chair(w, 'fixer'); let v = await s.one(); assert.equal(left(w), 2); assert.match(v.list.bar.text + v.list.bar.title, /200eb|You/); assert.ok(!(v.list.haggle?.tries ?? []).some((t) => t.who === 'Brass Tacks'), 'no second try'); await s.click('lockList'); const next = buy(w, M); assert.notEqual(next.id, first.id); assert.equal(next.quote.total, 200, 'the list price: a deal from before does not carry over'); w.close();
});
test('gone before he locks it in: nothing is spent, he is told, and he watches on when he says so', async () => {
  const w = await deck(); await partly(w, { lines: [L(PISTOL, 3)] }); await eye(w); await shelves(w, { [M]: { [PISTOL.uuid]: 2 } }); const s = chair(w, 'fixer'), eb = w.eb('IVARS'); await s.app._prepareContext(); await stock(w, { [M]: { [PISTOL.uuid]: 0 } }); await s.app.constructor.DEFAULT_OPTIONS.actions.lockList.call(s.app, null, { dataset: { action: 'lockList', id: 'j1' } }); await w.settle(); await run(w); await look(w); assert.equal(w.eb('IVARS'), eb); assert.equal(spent(w), 0);
  assert.equal(left(w), 3); if (job(w).buys.length) { let r = await row(w); assert.equal(r.state, 'needs'); assert.match((await s.one()).list.items[0].note, /^It came back: /); await s.click('eyeKeep', { id: w.steven.watch.eyeOf('j1', 'L1').id }); r = await row(w); assert.deepEqual([r.state, r.eye], ['waiting', true]); } w.close();
});
test('a purchase that comes back calls him, also while he watches; “Keep an eye out” answers it', async () => {
  const w = await deck({ days: 0 }); await partly(w, { lines: [L(PISTOL, 2)] }); await eye(w); await lockUnits(w, [['L1', 2, OPEN]]); await look(w); assert.equal(left(w), null); const b = buy(w, 'open_weapons'); assert.equal(b.state, 'ready'); await w.steven.store.append('unlock', 'j1', { buy: b.id, tries: b.returns }, `${b.id}:0`); await w.settle(); await look(w);
  assert.equal(left(w), 2); assert.equal((await row(w)).state, 'needs'); const s = chair(w, 'fixer'); await pickBy(s, 'j1/L1', 'eye'); const v = await s.one(); assert.ok(v.list.bar.eye); assert.match(await s.click('eyeList'), /^You keep an eye out for 2 × Heavy Pistol\. Nothing was spent\.$/); assert.equal((await row(w)).eye, true); assert.equal(pages(w, 'steven', 'watch').length, 1); w.close();
});

test('enough of it: more of the same is no second message, before and after he has looked', async () => {
  const w = await deck(); await partly(w, { lines: [L(PISTOL, 2)] }); await eye(w); await shelves(w, { [M]: { [PISTOL.uuid]: 1 } }); await shelves(w, { [M]: { [PISTOL.uuid]: 2 } }); assert.equal(w.told.length, 2); await shelves(w, { [M]: { [PISTOL.uuid]: 5 } }); assert.equal(w.told.length, 2); await w.steven.watch.keepWatching(w.steven.watch.eyeOf('j1', 'L1').id); await shelves(w, { [M]: { [PISTOL.uuid]: 9 } }); assert.deepEqual([w.told.length, (await row(w)).eye], [2, true]); w.close();
});
test('the page divided it by itself: changing where the first part comes from leaves the rest on the watch', async () => {
  const w = await deck(); await partly(w, { lines: [L(PISTOL, 4)] }); await eye(w); await shelves(w, { [M]: { [PISTOL.uuid]: 1 } }); const s = chair(w, 'fixer'); await s.click('listItem', { id: 'j1/L1' }); const now = async () => (await s.one()).list.items[0].places.map((p) => [p.qty, p.options.find((o) => o.on)?.key]); assert.deepEqual(await now(), [[1, `shelf:${M}`], [3, 'eye']]); await pickBy(s, 'j1/L1', 'open'); assert.deepEqual(await now(), [[1, 'open'], [3, 'eye']], 'not a paid search for all four');
  await s.click('splitQty', { id: 'j1/L1', k: '0', d: '1' }); assert.deepEqual(await now(), [[2, 'open'], [2, 'eye']]); await s.click('eyeStop', { id: w.steven.watch.eyeOf('j1', 'L1').id }); assert.deepEqual([pages(w, 'steven', 'watch').length, job(w).state], [0, 'requested']); w.close();
});
test('while a GM looks into the job nothing calls him; afterwards it does', async () => {
  const w = await deck(); await partly(w, { lines: [L(PISTOL, 3), L(TOOL)] }); await lockUnits(w, [['L2', 1, OPEN]]); await payAll(w); await eye(w); await w.gm.executor.gmReview('j1'); await w.settle(); assert.equal(job(w).state, 'review'); await shelves(w, { [M]: { [PISTOL.uuid]: 1 } }); assert.equal(w.told.length, 0); await w.gm.executor.gmResolve('j1', 'resume'); await w.settle(); await run(w); await look(w); assert.equal(w.told.length, 1); w.close();
});

/* ---------------- his own things ---------------- */

test('some of it in a stash: told, offered with how many, never picked for him; bought goods of the job are no lead', async () => {
  const w = await deck(); await partly(w, { lines: [L(PISTOL, 4)] }); await lockUnits(w, [['L1', 1, OPEN]]); await payAll(w); await eye(w); await look(w); assert.deepEqual(w.told, [], 'what he carries for this client is spoken for'); await P(w, { op: 'updateActors', updates: [{ _id: 'STASH', 'ownership.steven': 3 }] }); await P(w, { op: 'createItems', actor: 'STASH', items: [gun('a'), gun('b')], keepId: true }); await look(w); assert.equal(w.told.length, 1); assert.match(w.told[0], /^There are 2 of the 3 you still need in /);
  const s = chair(w, 'fixer'); await s.click('listItem', { id: 'j1/L1' }); let v = await s.one(), p = v.list.items[0].places; assert.deepEqual(p.map((x) => [x.qty, x.options.find((o) => o.on)?.key]), [[3, 'eye']], 'his own is never picked by itself'); const own = p[0].options.find((o) => /^2 of the 3 are in /.test(o.text)); assert.ok(own); assert.ok(!p[0].options.some((o) => /You have 2 here/.test(o.no ?? '')));
  await pickBy(s, 'j1/L1', own.key); v = await s.one(); assert.deepEqual(v.list.items[0].places.map((x) => x.qty), [2, 1]); await s.click('lockList'); await look(w); assert.equal(left(w), 1); assert.equal(job(w).buys.filter((b) => b.source.kind === 'own')[0].lines[0].qty, 2); w.close();
});

/* ---------------- one order for several ---------------- */

test('an order for three of one thing, watched as before: one of them is a lead now; taking it makes it a job from two places with the same watch', async () => {
  const w = await deck(); await w.request('j1', PISTOL, 300, 3).catch(() => {}); let o = job(w); if (!o || o.line.qty !== 3) { w.close(); return assert.fail('no order for three'); }
  const s = chair(w, 'fixer'); s.app.from.set('j1', 'wait'); await s.click('eye'); assert.equal(pages(w, 'steven', 'watch').length, 1); await shelves(w, { [M]: { [PISTOL.uuid]: 1 } }); assert.deepEqual(w.told, ['Brass Tacks has 1 of the 3 you still need this week.']); let v = await s.one(); assert.deepEqual([v.nego.eye.hit, v.nego.eye.some], [true, 'Get 1 of the 3…']);
  await s.click('asList'); v = await s.one(); assert.deepEqual(v.list.items[0].places.map((x) => [x.qty, x.options.find((y) => y.on)?.key]), [[1, `shelf:${M}`], [2, 'eye']]); assert.equal(pages(w, 'steven', 'watch').length, 1); await s.click('lockList'); await payAll(w); await look(w); assert.equal(left(w), 2); assert.deepEqual([pages(w, 'steven', 'watch').length, w.told.length, (await row(w)).eye], [1, 1, true]); w.close();
});

/* ---------------- records from before ---------------- */

test('a watch from 0.26.0 on an order for several goes on: what he knew calls him no second time, what was never said does', () => {
  const id = 'w1', own = (look, n) => ({ k: markOf(id, 'own', look), kind: 'own', n, ok: n, sure: true, at: [], text: 'x' }), sh = (m, n) => ({ k: markOf(id, 'shelf', m), kind: 'shelf', n, ok: n, who: m, at: [] }), old = readWatch({ v: 1, actorId: 'IVARS', item: { uuid: 'u', name: 'n', type: 'weapon' }, order: 'j1', seen: [[markOf(id, 'own', 'many'), 1], [markOf(id, 'shelf', 'A'), 1]], told: [[markOf(id, 'own', 'many'), 1], [markOf(id, 'shelf', 'A'), 1]] }); assert.deepEqual([old.part, old.units, old.back], [null, false, 0]);
  const now = asUnits({ ...old, id }, [own('a', 3), sh('A', 5), sh('B', 1)]), s = step(now, [own('a', 3), sh('A', 5), sh('B', 1)], 1000, 3); assert.deepEqual(s.tell.map((x) => x.who), ['B']); assert.equal(asUnits(now, []), now, 'once');
  const w = { seen: [[sh('A').k, 3, 0, 0, 0]], told: [[sh('A').k, 3, 0, 0, 0]] }; assert.deepEqual(step(w, [sh('A', 4)], 1, 3).fresh, [], 'enough of it was there already'); assert.equal(step(w, [sh('A', 4)], 1, 5).fresh.length, 1);
});
test('in words', () => {
  const x = (o, need) => oppText({ sure: true, at: [{ id: 's', name: 'The Haiku' }], kind: 'own', text: 'Gun', ...o }, { name: 'Gun', me: 'me', need }); assert.equal(x({ ok: 1 }, 1), 'There is one in The Haiku.'); assert.equal(x({ ok: 1 }, 3), 'There is 1 of the 3 you still need in The Haiku.'); assert.equal(x({ ok: 2 }, 3), 'There are 2 of the 3 you still need in The Haiku.'); assert.equal(x({ ok: 5 }, 3), 'All 3 you still need are in The Haiku.');
  assert.equal(presence({ ...PISTOL, kind: { hard: {}, soft: {} } }, 1, [gun('a'), gun('b')], { mod: MOD, cat: new Map(), units: 1 }).reduce((n, p) => n + p.ok, 0), 2);
});

/* ---------------- who sees what ---------------- */

test('the client reads that he looks for it, and how many are missing; never where, for how much or with whom', async () => {
  const w = await deck({ lead: {} }); w.s.run('gm', { op: 'setting', key: 'groups', value: GROUPS }); await askList(w, [L(PISTOL, 3), L(TOOL)]); await lockUnits(w, [['L1', 1, OPEN], ['L2', 1, OPEN]]); await payAll(w); await eye(w); await shelves(w, { [M]: { [PISTOL.uuid]: 1 } }); const id = w.steven.watch.eyeOf('j1', 'L1').id; await w.steven.watch.shareWatch(id, ['ALEX']); await w.settle();
  const v = await chair(w, 'buyer').one(), t = JSON.stringify([v, await w.peon.tasks()]); assert.equal(line(v, 'Pistol').note, 'Ivars is keeping an eye out for 2.'); assert.equal(line(v, 'Tool').note ?? null, null); assert.doesNotMatch(v.note, /eye out for one|pay nothing yet\.$/); assert.doesNotMatch(t, /Brass Tacks|rfxBrass|weapons dealer|open_weapons|committed|Alex|way opened/i); assert.deepEqual(v.list.buys, []); assert.match((await row(w, w.peon)).detail, /^Ivars is keeping an eye out for the rest\./);
  const wanted = pages(w, 'steven', 'wanted'); assert.deepEqual(wanted.map((x) => Object.keys(x).sort()), [['actorId', 'item', 'to', 'v']]); assert.ok(readWanted(wanted[0])); const watch = JSON.stringify(pages(w, 'steven', 'watch')); assert.doesNotMatch(watch, /Brass|STASH|Ronin/); w.close();
});
test('a crewmate he told: the item and who is looking, also for part of a job; gone while nothing is missing', async () => {
  const w = await deck(); w.s.run('gm', { op: 'setting', key: 'groups', value: GROUPS }); await w.settle(); w.alex = await w.join('alex'); w.alex.deck = true; w.alex.watch.startWatch({}); await partly(w, { lines: [L(PISTOL, 3), L(TOOL)] }); await eye(w); await w.steven.watch.shareWatch(w.steven.watch.eyeOf('j1', 'L1').id, ['ALEX']); await w.settle(); const theirs = async () => { await look(w, w.alex); return w.alex.watch.watches(); };
  const [x] = await theirs(); assert.deepEqual([x.item.name, x.by, x.order, x.part, x.to], ['Heavy Pistol', 'IVARS', null, null, []]); await lockUnits(w, [['L1', 3, OPEN]]); await look(w); assert.deepEqual(await theirs(), [], 'he has them all'); await w.gm.executor.gmUndo(buy(w, 'open_weapons').id); await w.settle(); await run(w); await look(w); assert.equal((await theirs()).length, 1, 'and looks again'); w.close();
});
test('the GM answers for the client: what the Fixer paid and what he makes of it is not on that page; it is on his own', async () => {
  const w = await deck(); await partly(w, { npc: { bonus: 50, handoff: 'collection' }, lines: [L(PISTOL, 2), L(TOOL)], total: 777 }); await lockUnits(w, [['L1', 2, OPEN], ['L2', 1, OPEN]], { handoff: 'collection', rate: null }); await payAll(w); await bring(w, [['L1', 2]]); const says = async (who) => JSON.stringify(await chair(w, who).one());
  let g = await says('gm'); const own = await says('fixer'); assert.match(own, /You committed/); assert.doesNotMatch(g, /ommitted|Ivars paid|makes|to the dealers"?,"rows":\[\{/); let v = await chair(w, 'gm').one(); assert.deepEqual([v.offer.rows, v.list.buys.map((b) => b.note)], [[], ['', '']]); assert.ok(v.list.sums.some((x) => x.label === 'They paid')); await bring(w, [['L2', 1]]); assert.equal(job(w).state, 'delivered'); const a = w.gm.ui.openFixer({ tab: 'gm' }); a.jumpTo = 'j1'; v = (await a._prepareContext()).deck.one; assert.deepEqual(v.offer.rows, []); const f = w.steven.ui.openFixer({ tab: 'desk' }); f.jumpTo = 'j1'; v = (await f._prepareContext()).deck.one; assert.match(v.offer.rows[0].result, /^You made /); w.close();
});
test('the Watchlist page: which job, how many are left to find, and the way there', async () => {
  const w = await deck(); await partly(w, { lines: [L(PISTOL, 3), L(TOOL)] }); await eye(w); const c = await chair(w, 'list').see(), r = c.watch.groups[0].rows[0]; assert.deepEqual([c.watch.groups[0].label, r.sub], ['For your jobs', 'For Ronin · 3 of 3 to find']); assert.equal(c.watch.one.go[0].to, 'job'); w.close();
});
