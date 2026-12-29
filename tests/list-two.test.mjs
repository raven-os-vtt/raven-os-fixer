/** 0.25.0: two GMs at the same moment. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { start, run, npcList, lock, L, KEVLAR, PISTOL, OPEN, job, has, money, spent, dying, ready, everything, result } from './sim/list.mjs';
test('two GMs at the same moment, with networks of any speed: every purchase, payment and handover once', async () => {
  const want = (await dying(1e9, { npc: true })).r;
  for (let seed = 1; seed <= 12; seed++) { let x = seed * 7919; const w = await ready({ latency: () => 1 + ((x = (x * 48271) % 2147483647) % 9) }), two = await w.join('gm2');
    await everything(w, { npc: true, drive: async () => { for (let i = 0; i < 6; i++) { await Promise.all([w.gm.executor.reconcile(), two.executor.reconcile()]); await w.settle(); await w.wait(80); } } }); assert.equal(result(w), want, `seed ${seed}`); w.close(); }
});
test('two GMs answer for the client in the same moment, and one takes it back while the other hands it over: one of the two, whole', async () => {
  for (let seed = 1; seed <= 8; seed++) { let x = seed * 104729; const w = await start({ latency: () => 1 + ((x = (x * 48271) % 2147483647) % 7) }), two = await w.join('gm2'); await npcList(w, [L(PISTOL, 2), L(KEVLAR)]); await lock(w, { L1: OPEN, L2: OPEN }); await run(w); await w.steven.store.appendNext('give', 'j1', { attempt: 0, where: 'fixer' }); await w.settle();
    await Promise.allSettled([w.gm.executor.gmStand('j1', 'npc').then(() => w.gm.executor.reconcile()), two.executor.gmUndo('j1').then(() => two.executor.reconcile())]); for (let i = 0; i < 4; i++) { await run(w); await two.executor.reconcile(); await w.wait(80); await w.settle(); }
    const o = job(w), end = [o.state, ...money(w), JSON.stringify(has(w, 'IVARS'))]; assert.ok([['refunded', 0, 0, '{}'], ['delivered', 0, 0, '{}']].some((y) => JSON.stringify(y) === JSON.stringify(end)), JSON.stringify(end)); if (o.state === 'refunded') assert.equal(spent(w), 0); w.close(); }
});
