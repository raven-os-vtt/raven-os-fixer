/** 0.27.0: jobs and watches begun on 0.26.0, saves that fail, two browsers, and a long random walk with everything on the watch. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { start, run, L, RIFLE, KEVLAR, PISTOL, TOOL, OPEN, askList, payAll, job, buy, has, money, spent, MOD, M, stock, partly, lockUnits, bring, unitsFor, marks } from './sim/parts.mjs';
import { openLines, freeLots, dropTerms } from '../scripts/core/job.js';
const HERE = join(dirname(fileURLToPath(import.meta.url)), '..'), oldCode = (commit) => { try { const dir = mkdtempSync(join(tmpdir(), 'rfx-old-')); execFileSync('tar', ['-x', '-C', dir], { input: execFileSync('git', ['-C', HERE, 'archive', commit, 'scripts', 'module.json'], { maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'ignore'] }) }); return dir; } catch { return null; } };
const V260 = oldCode('9f6a2f2'), skip = V260 ? false : 'that commit is not here'; test.after(() => { if (V260) rmSync(V260, { recursive: true, force: true }); });
const hear = (w, c = w.steven) => { c.deck = true; c.watch.startWatch({ tell: (t) => w.told.push(t.news) }); }, look = async (w, c = w.steven) => { await c.watch.lookNow(); await w.settle(); };
const pages = (w, user, key) => Object.values(Object.values(w.s.world.journals).find((j) => j.flags?.[MOD]?.userId === user).pages).filter((p) => p.flags?.[MOD]?.[key]).map((p) => p.flags[MOD][key]);
const eye = async (w, part, id = 'j1') => { const o = job(w, id); await w.steven.watch.watchFor({ actorId: 'IVARS', item: o.lines?.find((l) => l.id === part) ?? o.line, orderId: id, part }); await w.settle(); };
const row = async (w, id = 'j1') => (await w.steven.tasks()).find((t) => t.orderId === id);

test('watches from 0.26.0 go on: for himself, shared, on an order for one and on one for several; nothing he knew is said again', { skip }, async () => {
  const w = await start({ root: V260, products: [] }); w.told = []; w.s.run('gm', { op: 'setting', key: 'groups', value: [{ id: 'a', name: 'A', members: [{ userId: 'peon', actorId: 'RONIN' }, { userId: 'steven', actorId: 'IVARS' }] }] }); await stock(w, { [M]: { [PISTOL.uuid]: 5, [RIFLE.uuid]: 0 } }); hear(w);
  await w.request('j1', PISTOL, 300); await w.request('j2', RIFLE, 500); await w.steven.watch.watchFor({ actorId: 'IVARS', item: job(w, 'j1').line, orderId: 'j1' }); await w.steven.watch.watchFor({ actorId: 'IVARS', item: job(w, 'j2').line, orderId: 'j2' }); await w.steven.watch.watchFor({ actorId: 'IVARS', item: KEVLAR }); await w.settle(); await w.steven.watch.shareWatch(w.steven.watch.watches().find((x) => !x.order).id, ['RONIN']); await w.settle(); assert.equal(pages(w, 'steven', 'watch').length, 3); assert.deepEqual(w.told, []);
  w.gm.close(); w.gm = await w.join('gm2', null); w.steven = await w.join('steven', null); await w.gm.catalogue?.products?.(); hear(w); await look(w); await look(w); assert.deepEqual(w.told, [], 'five on the shelf: he knew'); assert.equal(pages(w, 'steven', 'watch').length, 3); assert.equal(pages(w, 'steven', 'wanted').length, 1); assert.equal(w.steven.watch.eyeOf('j1').need, 3); assert.equal((await row(w)).eye, true); assert.equal((await row(w, 'j2')).eye, true);
  await stock(w, { [M]: { [PISTOL.uuid]: 0, [RIFLE.uuid]: 1 } }); await look(w); assert.deepEqual(w.told, ['Brass Tacks has one this week.']); await stock(w, { [M]: { [PISTOL.uuid]: 1, [RIFLE.uuid]: 1 } }); await look(w); assert.equal(w.told[1], 'Brass Tacks has 1 of the 3 you still need this week.'); w.close();
});
test('jobs from 0.26.0, in parts and all at once, half done: they keep their terms, and what is missing can go on the watch', { skip }, async () => {
  for (const parts of [true, false]) {
    const w = await start({ root: V260 }); w.told = []; if (parts) await partly(w, { lines: [L(PISTOL, 4), L(TOOL)] }); else await askList(w, [L(PISTOL, 4), L(TOOL)]); await lockUnits(w, [['L1', 2, OPEN], ['L2', 1, OPEN]]); await payAll(w); if (parts) await bring(w, [['L1', 1]]); const before = [money(w), spent(w), has(w, 'RONIN')];
    w.gm.close(); w.gm = await w.join('gm2', null); w.steven = await w.join('steven', null); hear(w); await w.takeOver(w.gm); assert.deepEqual([money(w), spent(w), has(w, 'RONIN')], before); await eye(w, 'L1'); assert.equal(w.steven.watch.eyeOf('j1', 'L1').need, 2); const r = await row(w); assert.deepEqual([r.state, !!r.eye], parts ? ['needs', false] : ['waiting', true]);
    await stock(w, { [M]: { [PISTOL.uuid]: 1 } }); await look(w); assert.equal(w.told.length, 1); await lockUnits(w, [['L1', 2, OPEN]]); await payAll(w); await look(w); assert.equal(w.steven.watch.eyeOf('j1', 'L1'), null); assert.equal(job(w).parts, parts); w.close();
  }
});
test('the marks are not saved: not said either, and said once when they are', async () => {
  const w = await start(); w.told = []; hear(w); await partly(w, { lines: [L(PISTOL, 3)] }); await eye(w, 'L1'); const real = w.s.run.bind(w.s); let off = true; w.s.run = (u, op) => { if (off && u === 'steven' && JSON.stringify(op).includes('watch.told')) throw new Error('no'); return real(u, op); };
  await stock(w, { [M]: { [PISTOL.uuid]: 1 } }); await look(w); assert.deepEqual(w.told, []); off = false; await look(w); await look(w); assert.equal(w.told.length, 1); w.close();
});
test('two browsers of the same player, and a reload: one watch, one message', async () => {
  const w = await start(); w.told = []; hear(w); const two = await w.join('steven'); hear(w, two); await partly(w, { lines: [L(PISTOL, 3), L(TOOL)] }); await Promise.all([eye(w, 'L1'), two.watch.watchFor({ actorId: 'IVARS', item: job(w).lines[0], orderId: 'j1', part: 'L1' }).catch(() => {})]); await w.settle(); assert.equal(pages(w, 'steven', 'watch').length, 1);
  await stock(w, { [M]: { [PISTOL.uuid]: 1 } }); await look(w); await look(w, two); assert.equal(w.told.length, 1); w.steven.close(); w.steven = await w.join('steven'); hear(w); await look(w); assert.equal(w.told.length, 1); assert.equal(w.steven.watch.eyeOf('j1', 'L1').hit, 'Brass Tacks has 1 of the 3 you still need this week.', 'it still waits for him'); w.close();
});
test('random jobs with everything on the watch: the number is always what is missing, a look moves nothing, and the row says the same as the job', async () => {
  let seed = 4711; const r = (n) => (seed = (seed * 48271) % 2147483647) % n; let rested = 0, led = 0;
  for (let i = 0; i < 40; i++) {
    const w = await start(); w.told = []; hear(w); const parts = r(3) > 0, lines = [L(PISTOL, 2 + r(5)), L(TOOL, 1 + r(3))]; const npc = r(2) ? {} : null; if (parts) await partly(w, { npc, lines, ...(npc ? { total: 1000 } : {}) }); else await askList(w, lines); await stock(w, { [M]: { [PISTOL.uuid]: 0 } }); await eye(w, 'L1'); await eye(w, 'L2'); let shelf = 0, on = new Set(['L1', 'L2']); const log = [];
    for (let k = 0; k < 12 && ['requested', 'accepted', 'settling'].includes(job(w).state); k++) {
      const o = job(w), open = openLines(o), free = freeLots(o), what = r(9); log.push(what);
      if (what < 3 && open.length) { const l = open[r(open.length)]; await lockUnits(w, [[l.id, 1 + r(l.qty), OPEN]]); await payAll(w); }
      else if (what === 3 && parts && free.length) await bring(w, unitsFor(w, [[free[0].part, 1 + r(free[0].free)]]));
      else if (what === 4 && o.buys.some((b) => b.state === 'delivered')) { const l = o.buys.filter((b) => b.state === 'delivered'); await w.gm.executor.gmUndo(l[r(l.length)].id).catch(() => {}); await w.settle(); await run(w); }
      else if (what === 5 && parts && o.drops.some((d) => d.state === 'delivered')) { await w.gm.executor.gmUndo(o.drops.find((d) => d.state === 'delivered').id).catch(() => {}); await w.settle(); await run(w); }
      else if (what === 6 && parts && o.claim && open.length) { await w.steven.store.append('cut', 'j1', { side: 'fixer', units: [{ part: open[0].id, qty: 1 }] }, k); await w.settle(); await run(w); }
      else if (what > 6) { shelf = r(4); await stock(w, { [M]: { [PISTOL.uuid]: shelf } }); }
      const where = `${i}: ${log}`, was = [...money(w), spent(w), marks(w)]; await look(w); const n = w.told.length; await look(w); await look(w); assert.equal(w.told.length, n, `${where}: said twice`); assert.deepEqual([...money(w), spent(w), marks(w)], was, where);
      const x = job(w), over = !['requested', 'accepted', 'settling'].includes(x.state), mine = pages(w, 'steven', 'watch').map((p) => p.part).sort();
      on = new Set(over ? [] : x.tally.lines.filter((l) => on.has(l.id) && l.want > l.given).map((l) => l.id)); assert.deepEqual(mine, [...on], where); // handed over is the end of it, also when a GM takes that delivery back: then he has the goods, and nothing is missing for (const l of x.tally.lines) assert.equal(w.steven.watch.eyeOf('j1', l.id)?.need ?? 0, on.has(l.id) ? l.open : 0, where);
      const t = over ? null : await row(w); if (t?.eye) { rested++; assert.ok(openLines(x).length > 0, where); assert.ok(!openLines(x).some((l) => w.steven.watch.eyeOf('j1', l.id)?.hit !== null), where); assert.ok(!(parts && x.tally.lines.some((l) => l.there)), `${where}: he has something to bring`); }
      const hit = !over && w.steven.watch.eyeOf('j1', 'L1')?.hit; if (hit) { led++; const need = x.tally.lines[0].open; assert.match(hit, shelf >= need ? /has (one|all \d+)/ : new RegExp(`has ${shelf} of the ${need} `), where); assert.equal(t.state, 'needs', where); }
      if (hit && r(2)) { await w.steven.watch.keepWatching(w.steven.watch.eyeOf('j1', 'L1').id); await w.settle(); assert.equal(w.steven.watch.eyeOf('j1', 'L1').hit, null, where); }
    }
    w.close();
  }
  assert.ok(rested > 20 && led > 20, `${rested} ${led}`);
});
