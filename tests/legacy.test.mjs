/**
 * 0.24.0: what 0.23.1 began, this version finishes, and the other way round. The old side is the real 0.23.1 code, taken out of git: a world
 * that is updated in the middle of a deal, and browsers of both versions at the same table. Without that commit (a plain download) this is skipped.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { world, MOD, RIFLE } from './sim/world.mjs';
import { dealerPrice } from '../scripts/core/deal.js';
import { npcTotal, feeFor, goodsPay } from '../scripts/core/orders.js';
import { coversOf } from '../scripts/core/haggle.js';

const HERE = join(dirname(fileURLToPath(import.meta.url)), '..'), OLD = (() => { try { const dir = mkdtempSync(join(tmpdir(), 'rfx-old-')); execFileSync('tar', ['-x', '-C', dir], { input: execFileSync('git', ['-C', HERE, 'archive', '430a59d', 'scripts'], { maxBuffer: 1e8, stdio: ['ignore', 'pipe', 'ignore'] }) }); return dir; } catch { return null; } })();
const opts = { skip: OLD ? false : 'the 0.23.1 commit is not here' }; test.after(() => { if (OLD) rmSync(OLD, { recursive: true, force: true }); });
const NEW = undefined, is = (c) => c.root !== OLD; // is this browser on the new version?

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
const start = async (root) => { const w = await world({ buyer: 9000, fixer: 9000, days: 5, handOff: true, root }); w.s.run('gm', { op: 'updateActors', updates: [{ _id: 'STASH', 'ownership.steven': 3 }] }); w.s.run('gm', { op: 'createItems', actor: 'STASH', items: structuredClone(STASHED), keepId: true }); await w.settle(); return w; };
const swap = async (w, whom, root) => { for (const id of whom) { w[id].close(); w[id] = await w.join(id, root); } await w.settle(); };
const play = async (deal, root, at = -1, whom = ['gm', 'peon', 'steven'], to = NEW) => { const w = await start(root); for (const [i, act] of deal.entries()) { if (i === at) await swap(w, whom, to); await act(w); } if (at === deal.length) { await swap(w, whom, to); await run(w); } const b = books(w); w.close(); return b; };

test('the old side really is the old version: its claims have no record of parts, purchase and handover, the new ones do', opts, async () => {
  for (const [root, has] of [[OLD, false], [NEW, true]]) { const w = await start(root); for (const act of DEALS['five for a crewmate, money off'].slice(0, 3)) await act(w); const o = O(w, 'o'); assert.equal(!!o.claim.plan.job, has); assert.equal(!!o.haggle.buy.covers, has); w.close(); }
});
for (const [name, deal] of Object.entries(DEALS)) test(`updated in the middle of it: ${name}`, opts, async () => {
  const old = await play(deal, OLD); assert.deepEqual(await play(deal, NEW), old, 'the new version alone comes to the same');
  for (let at = 1; at <= deal.length; at++) assert.deepEqual(await play(deal, OLD, at), old, `updated before step ${at + 1}`);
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
        if (!dead && w.gm.executor.testing.failAfter === null) { dead = true; died++; w.gm.close(); const next = await w.join('gm2', root[then]); await w.wait(90); await w.takeOver(next); w.gm = next; await run(w); } }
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
