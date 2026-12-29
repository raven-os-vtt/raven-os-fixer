/**
 * 0.24.0: what 0.23.1 began, this version finishes, and the other way round. The old side is the real 0.23.1 code, taken out of git: a world
 * that is updated in the middle of a deal, and browsers of both versions at the same table. Without that commit (a plain download) this is skipped.
 */
import node from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { world, MOD, RIFLE } from './sim/world.mjs';
import { dealerPrice } from '../scripts/core/deal.js';
import { npcTotal, feeFor, goodsPay } from '../scripts/core/orders.js';
import { coversOf } from '../scripts/core/haggle.js';

/** The deals of 0.24.1 run in a process of their own (legacy241.test.mjs): every simulated browser loads the module anew, and together they take more memory than there is. */
const PART = process.env.RFX_PART, test = Object.assign((name, ...a) => (name.startsWith('the same from 0.24.1') === (PART === '0.24.1') ? node(name, ...a) : null), { after: node.after });
/** Which version the "old" side is: 0.23.1, or with RFX_OLD another commit. */
const FROM = process.env.RFX_OLD || '430a59d', C1 = 'e006cfd';
const HERE = join(dirname(fileURLToPath(import.meta.url)), '..'), code = (commit) => { try { const dir = mkdtempSync(join(tmpdir(), 'rfx-old-')); execFileSync('tar', ['-x', '-C', dir], { input: execFileSync('git', ['-C', HERE, 'archive', commit, 'scripts', 'module.json'], { maxBuffer: 1e8, stdio: ['ignore', 'pipe', 'ignore'] }) }); return dir; } catch { return null; } }, OLD = code(FROM), OLD24 = code(C1), OLD241 = code('be728aa'), versionOf = (root) => JSON.parse(readFileSync(join(root, 'module.json'), 'utf8')).version, has = (root, v) => versionOf(root).localeCompare(v, undefined, { numeric: true }) >= 0;
const opts = { skip: OLD ? false : 'the 0.23.1 commit is not here' }; test.after(() => { for (const d of [OLD, OLD24, OLD241]) if (d) rmSync(d, { recursive: true, force: true }); });
/** By name, never by leaving it out: until 0.24.1 this was `undefined`, which the simulated world read as "the version it started with", so nothing here ever changed over. */
const NEW = HERE, is = (c) => c.root === HERE; // is this browser on the new version?

const run = async (w) => { for (let i = 0; i < 2; i++) { await w.gm.executor.reconcile(); await w.settle(); } };
const O = (w, id) => w.order(id, w.gm), say = async (w, who, type, id, x = {}) => { await w[who].store.appendNext(type, id, { attempt: O(w, id).attempt, ...x }); await w.settle(); await run(w); };
const line = (qty) => ({ uuid: RIFLE.uuid, name: RIFLE.name, img: '', type: RIFLE.type, unitPrice: 500, qty, unitSize: 1 });
const haggle = (id, side, mine = 30) => async (w) => { const o = O(w, id); await w.steven.store.append('haggle', id, { side, mine, theirs: 10, rank: 6, opponent: 'x', ...(side === 'sale' ? { onOffer: true } : { merchantId: null, ...(is(w.steven) ? coversOf(o) : {}) }), hours: 0.5 }, side === 'sale' ? 0 : 1); await w.settle(); await run(w); };
const ask = (id, qty) => async (w) => { await w.peon.store.append('request', id, { customerActorId: 'RONIN', fixerActorId: 'IVARS', fixerUserId: 'steven', routeId: 'fixer:IVARS', line: line(qty), total: 500 * qty, delivery: { kind: 'inventory' }, live: true }); await w.settle(); await run(w); };
const lock = (id, x = {}) => async (w) => { const o = O(w, id); await w.steven.store.append('fulfil', id, { total: o.authorizedTotal, rev: 0, hours: 5, ...x }); await w.settle(); await run(w); };
const buy = (id, deal = 'off') => async (w) => say(w, 'steven', 'buy', id, { total: dealerPrice(O(w, id), deal), deal });
const give = (id) => async (w) => say(w, 'steven', 'give', id), pay = (id) => async (w) => say(w, 'peon', 'receive', id, { total: O(w, id).charge, where: w.peon.goods.whereIs(O(w, id)).at });
const own = (id) => async (w) => { const c = (await w.steven.own.ownChoices(w.order(id, w.steven), RIFLE)).find((x) => !x.no); await lock(id, { source: { kind: 'own', from: c.from, items: c.items } })(w); };
const undo = (id) => async (w) => { await w.gm.executor.gmUndo(id); await w.settle(); await run(w); };
const job = (id, npc = {}) => async (w) => { await w.gm.store.append('npcoffer', id, { fixerActorId: 'IVARS', fixerUserId: 'steven', routeId: 'fixer:IVARS', line: line(5), total: 3000, live: true, npc: { name: 'Rourke', handoff: 'delivery', bonus: 100, condition: true, notes: 'x', opponent: { label: 'R', base: 10 }, ...npc } }); await w.settle(); await w.steven.store.append('take', id, {}); await w.settle(); await run(w); };
const RATE = { kind: 'pct', n: 10 }, meetHim = (id, deal) => async (w) => { const o = O(w, id); await w.steven.store.append('fulfil', id, { total: npcTotal(o, 'delivery', true, feeFor(o, RATE)), rev: 0, handoff: 'delivery', met: true, rate: RATE, hours: 5, deal }); await w.settle(); await run(w); };
const STASHED = [{ _id: 'mine', type: 'weapon', name: 'Assault Rifle', _stats: { compendiumSource: RIFLE.uuid }, system: { price: { market: 500 }, equipped: 'carried', installedItems: { list: [], slots: 3 } }, flags: {} }];

/** Whole deals, click by click. */
const DEALS = {
  'five for a crewmate, Haggle won, the free one taken, then undone': [ask('o', 5), haggle('o', 'buy'), lock('o', { deal: 'extra' }), buy('o', 'extra'), give('o'), pay('o'), undo('o')],
  'five for a crewmate, money off': [ask('o', 5), haggle('o', 'buy'), lock('o'), buy('o'), give('o'), pay('o')],
  'an NPC, both Haggles, a rate in percent, a bonus, pays less, then undone': [job('o'), haggle('o', 'sale'), haggle('o', 'buy'), meetHim('o', 'off'), buy('o'), give('o'), async (w) => { await w.gm.executor.gmBid('o', 3000, ''); await w.settle(); }, async (w) => say(w, 'steven', 'fine', 'o', { total: 3000 }), undo('o')],
  'something he has, to a crewmate, then undone': [ask('o', 1), own('o'), give('o'), pay('o'), undo('o')],
  'lost at the dealer, then he walks away': [ask('o', 5), haggle('o', 'buy', 5), lock('o'), async (w) => say(w, 'steven', 'walk', 'o')],
  'bought, and then they both end it': [ask('o', 5), lock('o'), buy('o'), async (w) => { for (const [who, side] of [['steven', 'fixer'], ['peon', 'customer']]) { await w[who].store.appendNext('out', 'o', { say: 'yes', side }); await w.settle(); } await run(w); }],
};
/** Everything that counts afterwards: the state, the money, the hours, what lies where under which mark, and every mark on the two sheets. */
const books = (w) => { const o = O(w, 'o'), f = (id) => w.A(id).flags[MOD] ?? {}, keys = (x) => Object.entries(x ?? {}).sort(); return { state: o.state, charge: o.charge, fee: o.fee?.total ?? null, eb: [w.eb('RONIN'), w.eb('IVARS')], hours: w.bank('IVARS') + 8 * w.daysOf('IVARS'),
  things: ['RONIN', 'IVARS', 'STASH'].flatMap((a) => w.A(a).items.filter((i) => i.type !== 'role').map((i) => `${a}:${i.name}:${['hold', 'order', 'extra', 'kept'].filter((k) => i.flags?.[MOD]?.[k]).join('+')}`)).sort(), marks: ['RONIN', 'IVARS'].map((a) => [keys(f(a).paid), keys(f(a).refunded), keys(f(a).hours?.tx), keys(f(a).hours?.rtx)]), result: o.result, lines: w.A('IVARS').system.wealth.transactions }; };
/** This browser loaded the version it was asked to: read from the files it was given, not from what the test calls it. */
const runs = (c, root) => assert.deepEqual([c.root, c.version], [root, versionOf(root)]);
const start = async (root) => { const w = await world({ buyer: 9000, fixer: 9000, days: 5, handOff: true, root }); for (const id of ['gm', 'peon', 'steven']) runs(w[id], root); w.s.run('gm', { op: 'updateActors', updates: [{ _id: 'STASH', 'ownership.steven': 3 }] }); w.s.run('gm', { op: 'createItems', actor: 'STASH', items: structuredClone(STASHED), keepId: true }); await w.settle(); return w; };
const swap = async (w, whom, root) => { assert.ok(root, 'say which version'); for (const id of whom) { w[id].close(); w[id] = await w.join(id, root); runs(w[id], root); } await w.settle(); };
const play = async (deal, root, at = -1, whom = ['gm', 'peon', 'steven'], to = NEW) => { const w = await start(root); for (const [i, act] of deal.entries()) { if (i === at) await swap(w, whom, to); await act(w); } if (at === deal.length) { await swap(w, whom, to); await run(w); } const b = books(w); w.close(); return b; };

test('every side is the version it says: read from its own files, and its claims look as they did in that version', opts, async () => {
  assert.deepEqual([OLD24, OLD241].filter(Boolean).map(versionOf), ['0.24.0', '0.24.1']); assert.equal(versionOf(OLD), FROM === '430a59d' ? '0.23.1' : versionOf(OLD)); assert.ok(has(HERE, '0.25.0'));
  const at3 = async (w) => { for (const act of DEALS['five for a crewmate, money off'].slice(w.done ?? 0, 3)) await act(w); return O(w, 'o'); }; let w = await start(OLD); await ask('o', 5)(w); w.done = 1; await swap(w, ['gm', 'peon', 'steven'], NEW); assert.ok((await at3(w)).claim.plan.job, 'after the update it is the new version that claims'); w.close();
  for (const root of [OLD, OLD24, OLD241, NEW].filter(Boolean)) { w = await start(root); const o = await at3(w), claim = w.gm.store.allEvents().find((e) => e.type === 'settling'); assert.equal(!!o.claim.plan.job, has(root, '0.24.0'), versionOf(root)); assert.equal(!!claim.terms.haggle.buy.covers, is(w.steven) || has(root, '0.24.1'), versionOf(root)); w.close(); }
});
for (const [name, deal] of Object.entries(DEALS)) test(`updated in the middle of it: ${name}`, opts, async () => {
  const old = await play(deal, OLD); assert.deepEqual(await play(deal, NEW), old, 'the new version alone comes to the same');
  for (let at = 1; at <= deal.length; at++) assert.deepEqual(await play(deal, OLD, at), old, `updated before step ${at + 1}`);
});
for (const [v, was] of [['0.24.0', OLD24], ['0.24.1', OLD241]]) for (const [name, deal] of Object.entries(DEALS)) test(`the same from ${v}: ${name}`, { skip: was ? false : 'that commit is not here' }, async () => {
  const old = await play(deal, was); assert.deepEqual(await play(deal, NEW), old); for (let at = 1; at <= deal.length; at++) assert.deepEqual(await play(deal, was, at), old, `updated before step ${at + 1}`);
});
for (const [name, deal] of Object.entries(DEALS)) test(`one browser is still on the old version: ${name}`, opts, async () => {
  const old = await play(deal, OLD);
  for (const whom of [['gm'], ['steven'], ['peon']]) for (const at of [0, Math.floor(deal.length / 2)]) assert.deepEqual(await play(deal, OLD, at, whom), old, `${whom} is new from step ${at + 1}`);
  assert.deepEqual(await play(deal, NEW, 3, ['gm'], OLD), old, 'the GM goes back to the old version');
});
for (const [first, then] of [['old', 'new'], ['new', 'old']]) test(`the GM's browser dies after any write on the ${first} version, and a GM on the ${then} one takes over: once each`, opts, async () => {
  const root = { old: OLD, new: NEW }; let died = 0;
  for (const name of [0, 2, 3]) { const deal = Object.values(DEALS)[name], right = await play(deal, OLD);
    for (const step of ['claim', 'hold', 'time', 'buy', 'stock', 'extra', 'wallet', 'item']) {
      const w = await start(OLD); await swap(w, ['gm'], root[first]); w.gm.executor.testing.failAfter = step; let dead = false;
      for (const act of deal) { await act(w).catch((e) => { if (!/died|test stop|busy/.test(e.message)) throw e; });
        if (!dead && w.gm.executor.testing.failAfter === null) { dead = true; died++; w.gm.close(); const next = await w.join('gm2', root[then]); runs(next, root[then]); await w.wait(90); await w.takeOver(next); w.gm = next; await run(w); } }
      const now = books(w), where = step === 'item' && !process.env.PLACE ? (b) => ({ ...b, result: { ...b.result, place: undefined } }) : (b) => b; // where it lies is only in the head of the browser that moved it, in both versions
      assert.deepEqual(where(now), where(right), `deal ${name}, died after ${step}`); w.close();
    } }
  assert.ok(died >= 17, `${died} of them really died`);
});
test('a refund that the old version began is finished by the new one, once', opts, async () => {
  const deal = Object.values(DEALS)[0], right = await play(deal, OLD);
  for (const step of ['gate', 'wallet', 'goods', 'time']) { const w = await start(OLD); for (const act of deal.slice(0, -1)) await act(w); w.gm.executor.testing.failAfterRefund = step; await w.gm.executor.gmUndo('o'); await w.settle(); await w.gm.executor.reconcile(); await w.settle(); assert.equal(w.gm.executor.testing.failAfterRefund, null); assert.equal(O(w, 'o').state, 'refunding');
    w.gm.close(); w.gm = await w.join('gm2', NEW); await w.wait(90); await w.takeOver(w.gm); await run(w); assert.deepEqual(books(w), right, step); w.close(); }
});
test('two GMs at the same moment, one on each version: every deal is settled once', opts, async () => {
  let seed = 5; const r = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
  for (let i = 0; i < 30; i++) {
    const name = [0, 1, 2, 3][i % 4], deal = Object.values(DEALS)[name], w = await start(OLD), other = await w.join('gm2', NEW), right = i < 4 ? (play[name] = await play(deal, OLD)) : play[name];
    for (const act of deal) { const bg = [other.executor.reconcile()]; if (r(2)) bg.push(w.wait(r(9)).then(() => other.executor.reconcile())); await act(w); await Promise.all(bg); await w.settle(); }
    await run(w); await other.executor.reconcile(); await w.settle(); const now = books(w); delete now.lines; const was = { ...right }; delete was.lines; assert.deepEqual(now, was, `run ${i}, deal ${name}`); w.close();
  }
});

/* ---------------- one rifle through several deals, across versions (0.24.1) ---------------- */
const things = (w, a) => w.A(a).items.filter((i) => i.type !== 'role' && i._id !== 'mine'), sums = (w) => [w.eb('RONIN'), w.eb('IVARS'), things(w, 'RONIN').length, things(w, 'IVARS').length, 40 - w.bank('IVARS') - 8 * w.daysOf('IVARS')];
const carry = async (w) => { const its = structuredClone(things(w, 'RONIN')); w.s.run('gm', { op: 'createItems', actor: 'IVARS', items: its.map(({ _id, ...i }) => i) }); w.s.run('gm', { op: 'deleteItems', actor: 'RONIN', ids: its.map((i) => i._id) }); await w.settle(); };
const round = (id) => async (w) => { if (id !== 'a') await carry(w); await ask(id, 1)(w); if (id === 'a') { await lock(id)(w); await buy(id)(w); } else { const c = (await w.steven.own.ownChoices(w.order(id, w.steven), RIFLE)).find((x) => !x.no && x.items[0].id !== 'mine'); await lock(id, { source: { kind: 'own', from: c.from, items: c.items } })(w); } await give(id)(w); await pay(id)(w); assert.equal(O(w, id).state, 'delivered'); };
const TIED = /into another deal/, DOUBT = /old record doesn't say/, no = async (w, id, why) => { const was = sums(w); await assert.rejects(w.gm.executor.gmUndo(id), why); await run(w); assert.deepEqual([O(w, id).state, ...sums(w)], ['delivered', ...was]); };
for (const [name, root] of [['0.23.1', () => OLD], ['0.24.0', () => OLD24]]) test(`one rifle sold three times, updated from ${name} somewhere on the way: nothing is given back over a deal that stands, or where nobody can tell`, { skip: root() ? false : 'that commit is not here' }, async () => {
  for (let at = 1; at <= 3; at++) {
    const w = await start(root()); for (const [i, id] of ['a', 'b', 'c'].entries()) { if (i === at) await swap(w, ['gm', 'peon', 'steven'], NEW); await round(id)(w); } if (at === 3) await swap(w, ['gm', 'peon', 'steven'], NEW);
    // The old version kept one step only: what it did to the third deal can't be told any more, and that is said.
    const lost = at === 3; await no(w, 'a', lost ? DOUBT : TIED); await no(w, 'b', TIED);
    await undo('c')(w); assert.equal(O(w, 'c').state, 'refunded'); await no(w, 'a', lost ? DOUBT : TIED); await undo('b')(w); assert.equal(O(w, 'b').state, 'refunded'); assert.deepEqual(sums(w).slice(2, 4), [0, 1]);
    if (lost) { await no(w, 'a', DOUBT); assert.deepEqual(sums(w).slice(0, 2), [8500, 9000], 'he keeps the rifle and nobody is paid twice'); } else { await undo('a')(w); assert.deepEqual(sums(w), [9000, 9000, 0, 0, 0]); } w.close();
  }
});
test('a GM still on 0.24.0 sells it on in between: the new version notices that a step is missing, or still knows', { skip: OLD24 ? false : 'that commit is not here' }, async () => {
  for (const by of ['b', 'c']) { const w = await start(NEW); for (const id of ['a', 'b', 'c']) { if (id === by) await swap(w, ['gm'], OLD24); await round(id)(w); if (id === by) await swap(w, ['gm'], NEW); }
    await no(w, 'b', TIED); await no(w, 'a', /into another deal|old record doesn't say/); await undo('c')(w); await no(w, 'a', /into another deal|old record doesn't say/); await undo('b')(w); assert.deepEqual(sums(w).slice(2, 4), [0, 1]); const v = w.gm.executor.assessOrder('a').refund; if (v.ok) { await undo('a')(w); assert.deepEqual(sums(w), [9000, 9000, 0, 0, 0]); } else assert.match(v.blocked.join(), DOUBT); w.close(); }
});

/* ---------------- a win of 0.23.1, a changed number, and three versions reading it (Orrin, 0.24.1) ---------------- */
test('two haggled for on 0.23.1, five agreed later: whoever claims it sets the terms, and no later version changes what was agreed or paid', { skip: OLD24 && OLD241 ? false : 'those commits are not here' }, async () => {
  const more = async (w) => { const o = O(w, 'o'); await w.steven.store.append('revise', 'o', { rev: 1, total: 2500, line: { ...o.line, qty: 5 } }, 1); await w.settle(); await w.peon.store.append('accept', 'o', { rev: 1, total: 2500 }, 1); await w.settle(); await run(w); };
  const five = async (w) => { await w.steven.store.append('fulfil', 'o', { total: 2500, rev: 1, hours: 5 }, 1); await w.settle(); await run(w); }, steps = [ask('o', 2), haggle('o', 'buy'), more, five, buy('o'), give('o'), pay('o')], all = ['gm', 'peon', 'steven'];
  // The price belongs to the version that claimed it (step 4). Up to 0.24.0 that was all five, from 0.24.1 on the two he haggled over.
  for (const [by, paid] of [[OLD, 2250], [OLD24, 2250], [OLD241, 2400], [NEW, 2400]]) for (let at = 4; at <= steps.length; at++) {
    const w = await start(OLD); for (const [i, act] of steps.entries()) { if (i === 2) await swap(w, all, by); if (i === at) await swap(w, all, NEW); await act(w); } if (at === steps.length) await swap(w, all, NEW); await run(w);
    const o = O(w, 'o'), why = `claimed by ${versionOf(by)}, updated before step ${at + 1}`; assert.deepEqual([o.state, o.buy?.total, dealerPrice(o), 9000 - w.eb('RONIN'), w.eb('IVARS') - 9000], ['delivered', paid, paid, 2500, 2500 - paid], why); assert.equal(-w.A('IVARS').flags[MOD].paid['o-buy'], paid, why); assert.equal(w.A('IVARS').system.wealth.transactions.length, 2, why); w.close(); }
});
