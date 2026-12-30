/** 0.26.0: jobs that began on 0.25.1, two GMs at once, and random jobs from several places and in parts. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { start, run, askList, npcList, lock, L, PISTOL, RIFLE, KEVLAR, TOOL, OPEN, payAll, job, has, money, spent, meet, haggle, lockUnits, send, pay, bring, partly, marks, unitsFor, AMMO, AMMOS, MOD } from './sim/parts.mjs';
import { dropTerms, openLines, lotsOf, freeLots } from '../scripts/core/job.js';
import { liveDrop, dropPaid } from '../scripts/core/requisition.js';
import { actionsFor } from '../scripts/core/orders.js';
const HERE = join(dirname(fileURLToPath(import.meta.url)), '..'), oldCode = (commit) => { try { const dir = mkdtempSync(join(tmpdir(), 'rfx-old-')); execFileSync('tar', ['-x', '-C', dir], { input: execFileSync('git', ['-C', HERE, 'archive', commit, 'scripts', 'module.json'], { maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'ignore'] }) }); return dir; } catch { return null; } };
const V251 = oldCode('3d9e143'); test.after(() => { if (V251) rmSync(V251, { recursive: true, force: true }); });

test('a job from 0.25.1 goes on as it was agreed; made one in parts, its first trip is the one it has paid for', { skip: V251 ? false : 'that commit is not here' }, async () => {
  for (const parts of [false, true]) for (const at of ['taken', 'locked', 'bought']) {
    const w = await start({ root: V251, lead: { expensive: 24 } }); assert.equal(w.gm.goods.lotsNow, undefined, 'this one is on 0.25.1'); await npcList(w, [L(RIFLE), L(TOOL, 2)], { total: 700 }); if (at !== 'taken') { await lock(w, { L1: OPEN, L2: OPEN }, { handoff: 'delivery', rate: { kind: 'flat', n: 100 } }); await run(w); } if (at === 'bought') { await w.pass(25); await payAll(w); } const before = spent(w);
    w.gm.close(); w.gm = await w.join('gm2', null); w.steven = await w.join('steven', null); assert.equal(typeof w.gm.goods.lotsNow, 'function'); await w.takeOver(w.gm); assert.equal(spent(w), before); if (at === 'taken') { await lock(w, { L1: OPEN, L2: OPEN }, { handoff: 'delivery', rate: { kind: 'flat', n: 100 } }); await run(w); } const work = 4.5 + 2.5;
    if (parts) { await w.gm.executor.gmInParts('j1'); await run(w); await bring(w, [['L2', 2]]); assert.equal(spent(w), work + 0.5, at); } if (at !== 'bought') { await w.pass(25); await payAll(w); } if (parts) await bring(w, [['L1', 1]]); else await meet(w);
    assert.deepEqual([job(w).state, money(w)[1], has(w, 'IVARS'), marks(w)], ['delivered', 800 - 700, {}, 0], `${parts} ${at}`); assert.equal(spent(w), work + (parts ? 1 : 0.5)); await w.gm.executor.gmUndo('j1'); await w.settle(); await run(w); assert.deepEqual([money(w)[1], spent(w)], [0, 0]); w.close();
  }
});
test('somebody at the table is still on 0.25.1: what he does not understand he leaves alone', { skip: V251 ? false : 'that commit is not here' }, async () => {
  const w = await start({ root: V251 }), S = await w.join('steven', null); w.steven = S; await npcList(w, [L(RIFLE, 3), L(TOOL)], { total: 1600 }); await lockUnits(w, [['L1', 1, OPEN]]); await run(w); assert.deepEqual([w.gm.store.allOrders()[0].buys.length, money(w)[1]], [0, 0], 'an old GM buys nothing rather than three'); w.gm.close(); w.gm = await w.join('gm2', null); await w.takeOver(w.gm); await run(w); assert.deepEqual(job(w).buys.map((b) => b.lines[0].qty), [1]); w.close();
});
test('two clicks at once: the client pays while he takes it back, a GM undoes it, or a second GM is at it. One of them counts', async () => {
  let seed = 7; const r = (n) => (seed = (seed * 48271) % 2147483647) % n;
  for (let i = 0; i < 24; i++) {
    const w = await start({ latency: () => 1 + r(12) }), gm2 = await w.join('gm2'); await partly(w, { lines: [L(PISTOL, 4)] }); await lockUnits(w, [['L1', 4, OPEN]]); await send(w, [['L1', 2]]); const d = liveDrop(job(w)), wait = () => w.s.clock.sleep(r(30));
    await Promise.all([wait().then(() => w.peon.store.appendNext('receive', d.id, { attempt: d.attempt, total: d.charge, where: 'fixer' })), wait().then(() => (i % 3 === 0 ? w.steven.store.append('takeback', 'j1', { drop: d.id }, `back:${d.id}`) : i % 3 === 1 ? w.gm.executor.gmUndo(d.id).catch(() => {}) : null)), wait().then(() => w.gm.executor.reconcile()), wait().then(() => gm2.executor.reconcile())]);
    await w.settle(); await run(w); await w.takeOver(gm2); await run(w); const o = job(w), e = o.drops[0], paid = e.state === 'delivered' ? 200 : 0; assert.ok(['delivered', 'ended', 'refunded'].includes(e.state), e.state); assert.deepEqual([0 - money(w)[0], has(w, 'RONIN')['Heavy Pistol'] ?? 0, marks(w)], [paid, paid / 100, 4 - paid / 100], `${i} ${e.state}`); await bring(w, unitsFor(w, [['L1', 4 - paid / 100]])); assert.deepEqual([job(w).state, ...money(w), marks(w)], ['delivered', -400, 0, 0], `${i}`); w.close();
  }
});
test('random jobs: bought here and there, brought in any order, taken off, taken back, robbed, undone. Every eurobuck, item and hour adds up', async () => {
  let seed = 90210; const r = (n) => (seed = (seed * 48271) % 2147483647) % n;
  for (let i = 0; i < 40; i++) {
    const w = await start({ products: [AMMO] }), npc = r(3) > 0 ? { bonus: 50 } : null, lines = [L(PISTOL, 1 + r(6)), L(KEVLAR, 1 + r(3)), AMMOS(1 + r(4))].slice(0, 1 + r(3)); if (lines.length === 1 && lines[0].qty === 1) lines[0].qty = 3; const total = npc ? 100 + r(900) : lines.reduce((n, l) => n + l.unitPrice * l.qty, 0); await partly(w, { npc, lines, total }); const log = [];
    if (r(3) === 0) await haggle(w, 'open_weapons', [job(w).lines[0].id]);
    for (let k = 0; k < 14 && ['requested', 'accepted', 'settling'].includes(job(w).state); k++) {
      const o = job(w), open = openLines(o), free = freeLots(o), live = liveDrop(o), what = r(10); log.push(what);
      if (live) { if (live.state !== 'settling') { await run(w); continue; } if (npc && what === 0) { await w.gm.executor.gmMove('j1', ['off', 'rob'][r(2)], ''); await w.settle(); await run(w); } else if (npc && what === 1 && live.charge > 5) { await w.gm.executor.gmBid('j1', live.charge - 1 - r(5), ''); await w.settle(); const d = liveDrop(job(w)); await w.steven.store.appendNext('fine', d.id, { attempt: d.attempt, total: d.bid.total }); await w.settle(); await run(w); } else await pay(w); }
      else if (what < 4 && open.length) { const l = open[r(open.length)]; await lockUnits(w, [[l.id, 1 + r(l.qty), OPEN]]); await payAll(w); }
      else if (what < 8 && free.length) { const pick = free.filter(() => r(2)), use = pick.length ? pick : [free[0]], units = use.map((x) => ({ part: x.part, from: x.from, qty: 1 + r(x.free) })), met = r(3) === 0, t = dropTerms(o, units, met); await w.steven.store.appendNext('deliver', 'j1', { units, met, total: t.total }); await w.settle(); await run(w); }
      else if (what === 8 && o.claim && open.length && r(2)) { const l = open[r(open.length)]; await w.steven.store.append('cut', 'j1', { side: 'fixer', units: [{ part: l.id, qty: 1 + r(l.qty) }] }, k); await w.settle(); await run(w); }
      else if (what === 9 && o.drops.some((d) => d.state === 'delivered' && !d.fixed)) { const l = o.drops.filter((d) => d.state === 'delivered' && !d.fixed); await w.gm.executor.gmUndo(l[r(l.length)].id); await w.settle(); await run(w); }
      const x = job(w), sold = x.drops.reduce((n, d) => n + dropPaid(d), 0), bought = x.buys.filter((b) => b.steps.buy && b.state !== 'refunded').reduce((n, b) => n - (w.A('IVARS').flags[MOD].paid[`${b.id}-buy`] ?? 0), 0), where = `${i}: ${log}`; assert.equal(money(w)[1], sold - bought, where); if (!npc) assert.equal(money(w)[0], 0 - sold, where); assert.ok(x.drops.filter((d) => d.feeAsked > 0 && ['delivered', 'settling'].includes(d.state)).length <= 1, where);
      const t = x.tally; for (const l of t.lines) assert.equal(l.given + l.there + l.out + l.coming + l.open, l.want, `${where} ${JSON.stringify(l)}`); assert.equal(marks(w) > 0, t.lines.some((l) => l.there + l.out > 0), where); if (!npc) for (const l of x.lines) assert.equal(has(w, 'RONIN')[l.name] ?? 0, t.lines.find((y) => y.id === l.id).given * (l.unitSize ?? 1), where);
      if (npc && x.claim && !x.drops.some((d) => d.asked || d.ended?.how === 'robbed') && !x.cut) assert.equal(t.money.paid + t.money.owing, total * (x.haggle.sale?.won ? 1 : 1) + 100 + x.drops.filter((d) => d.state === 'delivered').reduce((n, d) => n + d.bonusAsked, 0) + (liveDrop(x)?.bonusAsked ?? 0), where);
    }
    const o = job(w); if (o.claim) { await w.gm.executor.gmUndo('j1'); await w.settle(); await run(w); assert.deepEqual([job(w).state, ...money(w), marks(w)], ['refunded', 0, 0, 0], `${i}: ${log}`); assert.ok(spent(w) <= 0.5, `${i}: only a Haggle stays spent`); assert.deepEqual([has(w, 'IVARS'), has(w, 'RONIN')], [{}, {}], `${i}: ${log}`); } w.close();
  }
});
