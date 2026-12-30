/** 0.25.0: who may see what of a list, records that were tampered with, single orders and the new Haggle rule, older versions at the same table, and random jobs. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { start, run, askList, npcList, lockIn, lock, haggle, payAll, meet, L, sum, RIFLE, KEVLAR, PISTOL, KNIFE, TOOL, OPEN, shelf, job, buy, has, money, spent, MOD } from './sim/list.mjs';
import { openLines, foldAll, buyOf, allThere } from '../scripts/core/job.js';
import { actionsFor, gmQueue } from '../scripts/core/orders.js';
import { coversOf, attemptsOf } from '../scripts/core/haggle.js';
import { STARTERS, leftOf } from '../scripts/core/merchants.js';
import { atDealer, dealerPrice } from '../scripts/core/deal.js';

const M = 'rfxBrassTacks', M2 = 'rfxSwitchback', HERE = join(dirname(fileURLToPath(import.meta.url)), '..');
const stock = async (w, by) => { await w.gm.game.settings.set(MOD, 'merchants', { v: 1, list: STARTERS.map((m) => ({ ...m, ...(by[m.id] ? { stock: Object.entries(by[m.id]).map(([uuid, qty]) => ({ uuid, qty })) } : {}) })) }); for (const id of Object.keys(by)) await w.gm.merchants.grantContact('IVARS', id); await w.settle(); };
const oldCode = (commit) => { try { const dir = mkdtempSync(join(tmpdir(), 'rfx-old-')); execFileSync('tar', ['-x', '-C', dir], { input: execFileSync('git', ['-C', HERE, 'archive', commit, 'scripts', 'module.json'], { maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'ignore'] }) }); return dir; } catch { return null; } };
const OLD = oldCode('be728aa'); test.after(() => { if (OLD) rmSync(OLD, { recursive: true, force: true }); });

test('the buyer reads what they asked for and how far it is; not who sells it, what it costs him, how it is split up or that he haggled', async () => {
  const w = await start({ lead: { expensive: 24 } }); await stock(w, { [M]: { [PISTOL.uuid]: 9 } }); await askList(w, [L(RIFLE), L(PISTOL, 5), L(KEVLAR)]); await haggle(w, M, ['L2']); await lock(w, { L1: OPEN, L2: shelf(M, w), L3: OPEN }); await run(w);
  const o = w.peon.store.visibleOrders()[0], text = JSON.stringify(o); for (const secret of [M, 'Brass Tacks', 'open_weapons', 'open_armor', '"mine"', 'covers', 'supplierCost', '450', 'quote', '-buy']) assert.ok(!text.includes(secret), secret);
  assert.deepEqual([o.buys, o.tries, o.haggle, o.lines.map((l) => l.name), o.have, o.source], [[], {}, { sale: null, buy: null }, ['Assault Rifle', 'Heavy Pistol', 'Kevlar'], ['L2', 'L3'], null]); assert.equal(o.state, 'settling');
  const his = w.steven.store.visibleOrders()[0]; assert.equal(his.buys.length, 3); assert.equal(his.buys[0].claim.plan, undefined); assert.equal(his.buys[1].haggle.buy.won, true); const third = await w.join('alex'); assert.deepEqual(third.store.visibleOrders(), []);
  await w.pass(30); await payAll(w); await meet(w); const end = JSON.stringify(w.peon.store.visibleOrders()[0]); for (const secret of [M, 'open_weapons', 'supplierCost', 'receipt', '950']) assert.ok(!end.includes(secret), secret); w.close();
});
test('a request that was changed or taken away: before anything is claimed nothing runs; after it, a GM decides and can give everything back', async () => {
  const w = await start(); await askList(w, [L(RIFLE), L(KEVLAR)]); await lock(w, { L1: OPEN, L2: OPEN }); const box = Object.values(w.s.world.journals).find((j) => j.flags[MOD]?.userId === 'peon').pages, id = Object.keys(box).find((k) => box[k].flags[MOD].evt.type === 'listrequest'), jid = Object.values(w.s.world.journals).find((j) => j.flags[MOD]?.userId === 'peon')._id;
  w.s.run('peon', { op: 'updatePage', parent: jid, id, changes: { [`flags.${MOD}.evt.total`]: 1 } }); await w.settle(); await run(w); assert.deepEqual([job(w).state, spent(w)], ['attention', 0]); w.close();
  const v = await start(); await askList(v, [L(RIFLE), L(KEVLAR)]); await lock(v, { L1: OPEN, L2: OPEN }); await run(v); const J = Object.values(v.s.world.journals).find((j) => j.flags[MOD]?.userId === 'peon'), pid = Object.keys(J.pages)[0]; v.s.run('peon', { op: 'deletePage', parent: J._id, id: pid }); await v.settle(); await run(v);
  let o = job(v); assert.deepEqual([o.state, o.lines.map((l) => l.name), o.authorizedTotal, o.customerActorId], ['attention', ['Assault Rifle', 'Kevlar'], 550, 'RONIN'], 'the claim knows what was agreed'); assert.ok(gmQueue([o]).length); await v.gm.executor.gmResolve('j1', 'refund', {}); await run(v); o = job(v); assert.deepEqual([o.state, ...money(v), spent(v), has(v, 'IVARS')], ['refunded', 0, 0, 0, {}]); v.close();
});
test('a lock-in that was taken away after its claim: that purchase stops for a GM with everything it did on record', async () => {
  const w = await start(); await npcList(w, [L(RIFLE), L(KEVLAR)]); await lock(w, { L1: OPEN, L2: OPEN }); await run(w); const J = Object.values(w.s.world.journals).find((j) => j.flags[MOD]?.userId === 'steven'), id = Object.keys(J.pages).find((k) => J.pages[k].flags[MOD].evt.type === 'lock'); w.s.run('steven', { op: 'deletePage', parent: J._id, id }); await w.settle(); await run(w);
  assert.deepEqual(job(w).buys.map((b) => b.state).sort(), ['attention', 'delivered']); assert.equal(job(w).charge, 550); const b = buy(w, 'open_weapons'); await w.gm.executor.gmResolve(b.id, 'refund', {}); await run(w); assert.equal(buy(w, 'open_weapons').state, 'refunded'); assert.equal(spent(w), 1.5); w.close();
});
test('nobody can lock in for somebody else, twice, more than is on the list, or below what a thing costs', async () => {
  const w = await start(); await askList(w, [L(RIFLE), L(PISTOL, 5)]); const l = lockIn(w, { L1: OPEN, L2: OPEN }), send = async (c, d, rev) => { await c.store.append('lock', 'j1', d, rev); await w.settle(); return job(w).buys.length; };
  assert.equal(await send(w.peon, l.data, 0), 0); const B = l.data.buys[0]; for (const [i, bad] of [[{ ...B, lines: [B.lines[0], B.lines[0]] }], [{ ...B, lines: [{ ...B.lines[0], part: 'L9' }] }], [{ ...B, id: 'j1-open_weapons-2' }], [{ ...B, supplier: M }], [B, { ...B, id: 'j1-open_armor-1', supplier: 'open_armor' }], []].entries()) assert.equal(await send(w.steven, { ...l.data, buys: bad }, i), 0);
  assert.equal(await send(w.steven, { ...l.data, total: 99999 }, 20), 0); await send(w.steven, { ...l.data, buys: [{ ...B, total: 5 }] }, 21); await run(w); assert.deepEqual([job(w).buys[0].state, spent(w)], ['accepted', 0]); await lock(w, { L1: OPEN, L2: OPEN }); await lock(w, { L1: OPEN }).catch(() => {}); assert.equal(job(w).buys.length, 1); w.close();
});

test('a record that lands in the moment between his click and the claim: a cancel wins, a late roll with the client or a second one with a supplier does not count', async () => {
  const w = await start(); await npcList(w, [L(RIFLE), L(KEVLAR)], { total: 1000 }); await haggle(w, 'open_weapons', ['L1'], { mine: 5 }); await lock(w, { L1: OPEN, L2: OPEN }); await run(w); const all = w.gm.store.allEvents(), claim = all.filter((e) => e.type === 'settling').sort((a, b) => a.time - b.time)[0], at = claim.time - 0.5, his = { orderId: 'j1', role: 'fixer', author: 'steven', edited: false, time: at };
  const fold = (e, upTo = Infinity) => foldAll([...all.filter((x) => x.time <= upTo), { ...his, ...e }]).find((o) => o.id === 'j1');
  const again = { type: 'haggle', side: 'buy', supplier: 'open_weapons', mine: 40, theirs: 10, rank: 6, opponent: 'x', merchantId: null, purchase: 'j1-open_weapons-1', covers: [{ part: 'L1', uuid: RIFLE.uuid, qty: 1, price: 500 }], rev: 9 }, before = all.find((e) => e.type === 'lock').time - 0.5; assert.equal(fold({ ...again, time: before }).tries.open_weapons.won, false);
  const sale = fold({ type: 'haggle', side: 'sale', mine: 30, theirs: 10, rank: 6, onOffer: true, rev: 0 }); assert.deepEqual([sale.haggle.sale, sale.charge], [null, 1000]);
  const off = fold({ type: 'refuse', rev: 0 }, claim.time); assert.deepEqual([off.state, off.claim, off.buys.map((b) => [b.state, b.claim])], ['declined', null, [['cancelled', null], ['cancelled', null]]]); w.close();
  const v = await start(); await askList(v, [L(RIFLE), L(KEVLAR)]); await lock(v, { L1: OPEN, L2: OPEN }); await run(v); const l = v.gm.store.allEvents(), c = l.filter((e) => e.type === 'settling').sort((x, y) => x.time - y.time)[0], ask = foldAll([...l.filter((x) => x.time <= c.time), { ...his, time: c.time - 0.5, type: 'revise', rev: 1, total: 900, reason: 'x' }]).find((o) => o.id === 'j1');
  assert.deepEqual([ask.state, ask.claim, ask.buys.map((b) => [b.id, b.state, b.claim])], ['revised', null, [['j1-open_weapons-1', 'accepted', null], ['j1-open_armor-1', 'ready', null]]], 'he asked for another price first: that claim is none, nothing moves, and the purchase keeps its id'); v.close();
});

/* ---------------- an order for one thing: another supplier is another try (D52) ---------------- */
test('one thing: lost with one supplier, won with another; back to the first is no new try, and the win stays where it was won', async () => {
  const w = await start(); await stock(w, { [M]: { [RIFLE.uuid]: 9 }, [M2]: { [RIFLE.uuid]: 9 } }); await w.request('o', RIFLE, 2500); const o = () => w.order('o'), roll = (merchantId, mine, rev) => w.steven.store.append('haggle', 'o', { side: 'buy', mine, theirs: 10, rank: 6, opponent: 'x', merchantId, ...coversOf(o()), hours: 0.5 }, rev).then(() => w.settle());
  assert.ok(actionsFor(o(), { userId: 'steven' }).includes('haggle-buy')); await roll(M, 5, `buy:${M}`); assert.ok(actionsFor(o(), { userId: 'steven' }).includes('haggle-more')); await roll(M2, 30, `buy:${M2}`); await roll(M, 40, 1); await roll(null, 5, 'buy:open'); assert.deepEqual(Object.entries(o().tries).map(([k, t]) => [k, t.won]), [[M, false], [M2, true], ['open', false]]);
  await run(w); assert.equal(spent(w), 1.5); assert.deepEqual(attemptsOf(o()).map((a) => a.key), ['o-hbuy', `o-hbuy-${M2}`, 'o-hbuy-open']);
  const send = async (m) => { await w.steven.store.append('fulfil', 'o', { total: 2500, rev: 0, hours: 0.5, source: shelf(m, w) }); await w.settle(); await run(w); }; await send(M2); assert.equal(dealerPrice(o()), 2250); await w.steven.store.appendNext('buy', 'o', { attempt: 0, total: 2250, deal: 'off' }); await w.settle(); await run(w); assert.equal(w.eb('IVARS'), 20000 - 2250); w.close();
  const v = await start(); await stock(v, { [M]: { [RIFLE.uuid]: 9 }, [M2]: { [RIFLE.uuid]: 9 } }); await v.request('o', RIFLE, 2500); await v.steven.store.append('haggle', 'o', { side: 'buy', mine: 30, theirs: 10, rank: 6, opponent: 'x', merchantId: M2, ...coversOf(v.order('o')) }, `buy:${M2}`); await v.settle(); await v.steven.store.append('fulfil', 'o', { total: 2500, rev: 0, hours: 0.5, source: shelf(M, v) }); await v.settle(); await run(v); assert.equal(dealerPrice(v.order('o')), 2500); v.close();
});

test('something of his own, set aside while he is in a fight, and then they call it off: it is free again', async () => {
  const w = await start(); const mine = { _id: 'mine', type: 'weapon', name: 'Assault Rifle', system: { price: { market: 500 } }, flags: {}, _stats: { compendiumSource: RIFLE.uuid } }; for (const x of [w.s, w.gm, w.steven, w.peon]) x.world.actors.IVARS.items.push(structuredClone(mine)); await w.request('o', RIFLE, 500);
  const c = w.steven.own.ownChoices(w.order('o'), { uuid: RIFLE.uuid, name: RIFLE.name, type: 'weapon', price: 500, kind: { hard: {}, soft: {} } }).find((x) => !x.no); await w.steven.store.append('fulfil', 'o', { total: 500, rev: 0, hours: 0, source: { kind: 'own', from: c.from, items: c.items } }); w.s.run('gm', { op: 'combats', value: [{ started: true, combatants: [{ actorId: 'IVARS' }] }] }); await w.settle(); await run(w);
  assert.deepEqual([w.order('o').paused?.kind, !!w.order('o').steps.stock], ['combat', false]); for (const [who, side] of [['peon', 'customer'], ['steven', 'fixer']]) { await w[who].store.appendNext('out', 'o', { say: 'yes', side }); await w.settle(); } await run(w); assert.equal(w.order('o').state, 'ended'); assert.equal(w.A('IVARS').items.find((i) => i._id === 'mine').flags[MOD].hold ?? null, null); w.close();
});
test('a deal that stopped part-way and was resumed gets its receipt (it never did, up to 0.24.1)', async () => {
  const w = await start(); await w.request('o', RIFLE, 1000); await w.steven.store.append('fulfil', 'o', { total: 1000, rev: 0, hours: 5 }); await w.settle(); await run(w); w.gm.fail((op) => op.op === 'createItems'); await w.steven.store.appendNext('buy', 'o', { attempt: 0, total: 1000, deal: 'off' }); await w.settle(); await run(w); assert.equal(w.order('o').state, 'reconcile');
  await w.gm.executor.gmResolve('o', 'resume', {}); await run(w); await w.steven.store.appendNext('give', 'o', { attempt: 0, where: 'fixer' }); await w.settle(); await w.peon.store.appendNext('receive', 'o', { attempt: 0, total: 1000, where: 'fixer' }); await w.settle(); await run(w); assert.deepEqual([w.order('o').state, ...money(w)], ['delivered', -1000, 0]); w.close();
});

/* ---------------- an older version at the same table ---------------- */
test('a browser that still runs 0.24.1 sees nothing of a list and does nothing to it; its own kind of orders go on', { skip: OLD ? false : 'that commit is not here' }, async () => {
  const w = await start(), old = await w.join('gm2', OLD); assert.equal(old.version, '0.24.1'); await askList(w, [L(RIFLE), L(KEVLAR)]); await w.request('s', RIFLE, 500); await lock(w, { L1: OPEN, L2: OPEN }); const before = w.gm.store.allEvents().length; await old.executor.reconcile(); await w.settle(); assert.equal(w.gm.store.allEvents().length, before); assert.deepEqual(old.store.allOrders().map((o) => o.id), ['s']);
  await run(w); for (let i = 0; i < 3; i++) { await old.executor.reconcile(); await w.settle(); await w.wait(80); } assert.deepEqual(old.store.allOrders().map((o) => o.id), ['s'], 'also not from the claim'); await payAll(w); await old.executor.reconcile(); await meet(w); await old.executor.reconcile(); assert.deepEqual([job(w).state, ...money(w)], ['delivered', -550, 0]); const peon = await w.join('peon', OLD); assert.deepEqual(peon.store.visibleOrders().map((o) => o.id), ['s']); w.close();
});

/* ---------------- random jobs ---------------- */
test('random lists, suppliers, deals, refusals, dying browsers and second thoughts: nothing is ever made or lost', async () => {
  let seed = Number(process.env.RFX_SEED ?? 20251229); const r = (n) => (seed = (seed * 48271) % 2147483647) % n, RUNS = Number(process.env.RFX_RUNS ?? 45), seen = {};
  const GUN = { uuid: 'Compendium.sim.gear.Item.smg', name: 'Heavy SMG', type: 'weapon', price: 250 }, all = [RIFLE, KEVLAR, PISTOL, KNIFE, TOOL, GUN];
  for (let k = 0; k < RUNS; k++) {
    const w = await start({ products: [GUN], lead: { expensive: r(2) * 24 } }), npc = r(2) === 0, picks = all.map((p) => [r(100), p]).sort((a, b) => a[0] - b[0]).slice(0, 2 + r(4)).map(([, p]) => L(p, 1 + r(7))), total = npc ? Math.round(sum(picks) * (0.8 + r(60) / 100)) : sum(picks), why = () => `run ${k} seed ${process.env.RFX_SEED ?? 'default'}`;
    await stock(w, { [M]: { [PISTOL.uuid]: r(9), [RIFLE.uuid]: r(8), [GUN.uuid]: r(8) }, [M2]: { [PISTOL.uuid]: r(9), [KNIFE.uuid]: r(9) } });
    if (npc) await npcList(w, picks, { total, npc: { bonus: r(3) * 50 } }); else await askList(w, picks); if (npc && r(3) === 0) { await w.steven.store.append('haggle', 'j1', { side: 'sale', mine: r(2) * 30, theirs: 10, rank: 6, onOffer: true, hours: 0.5 }, 0); await w.settle(); }
    const go = async () => { if (r(4) === 0) { const step = ['claim', 'time', 'buy', 'stock', 'extra', 'wallet', 'item'][r(7)]; w.gm.executor.testing.failAfter = step; } await w.gm.executor.reconcile(); await w.settle(); w.gm.executor.testing.failAfter = null; await w.wait(90); await run(w); };
    for (let turn = 0; turn < 9 && !['delivered', 'ended', 'refunded'].includes(job(w).state); turn++) {
      const o = job(w), open = openLines(o);
      if (open.length && (o.state === 'accepted' || o.state === 'requested' || o.state === 'settling') && r(5)) {
        const from = {}; for (const l of open) if (r(6)) { const shops = [M, M2].filter((m) => l.trade === 'weapons'); from[l.id] = r(3) && shops.length ? shelf(shops[r(2)], w) : OPEN; }
        const by = new Map(); for (const [id, s] of Object.entries(from)) { const l = o.lines.find((x) => x.id === id), key = s.merchantId ?? `open_${l.trade}`; by.set(key, [...(by.get(key) ?? []), id]); }
        const deals = {}; for (const [s, ids] of by) { if (r(2) && !o.tries[s]) await haggle(w, s, ids, { mine: r(3) ? 30 : 5 }); const t = job(w).tries[s], five = t?.won && ids.find((id) => (t.covers.find((c) => c.part === id)?.qty ?? 0) >= 5); if (five && r(2) && t.purchase === lockIn(w, { [five]: from[five] }).data.buys[0].id) deals[s] = five; }
        if (Object.keys(from).length) { await lock(w, from, { deals, handoff: r(2) ? 'delivery' : 'collection', met: r(2) === 0, rate: { kind: 'pct', n: 10 } }); }
      } else if (o.state === 'settling' && r(12) === 0) { if (npc) await w.steven.store.appendNext('walk', 'j1', { attempt: 0 }); else for (const [c, side] of [['peon', 'customer'], ['steven', 'fixer']]) await w[c].store.appendNext('out', 'j1', { say: 'yes', side }); }
      else if (o.state === 'settling' && r(12) === 0) { const b = o.buys.find((x) => actionsFor(x, { userId: null, isGM: true }).includes('undo')); if (b) await w.gm.executor.gmUndo(b.id).catch(() => {}); }
      else { for (const b of o.buys.filter((x) => atDealer(x) && !x.buy)) { if (r(10) === 0) await w.steven.store.appendNext('walk', b.id, { attempt: b.attempt }); else await w.steven.store.appendNext('buy', b.id, { attempt: b.attempt, total: dealerPrice(b), deal: b.deal, ...(b.deal === 'extra' ? { extra: b.extraPart } : {}) }); } }
      await w.settle(); await go(); if (r(3) === 0) await w.pass(25); if (job(w).state === 'settling' && allThere(job(w))) { assert.ok(job(w).steps.stock, `it is all there, and nobody noticed: ${why()}`); if (r(4)) await meet(w); }
      const left = await w.gm.merchants.shelf(w.gm.merchants.merchantById(M)); for (const l of left) assert.ok(leftOf(l, M, w.gm.merchants.campaignWeek(), w.gm.store.allOrders()) >= 0);
    }
    let o = job(w); seen[o.state] = (seen[o.state] ?? 0) + 1; const paid = o.buys.reduce((n, b) => n - (w.A('IVARS').flags[MOD]?.paid?.[`${b.id}-buy`] ?? 0) - (w.A('IVARS').flags[MOD]?.refunded?.[`${b.id}-buy`] ?? 0), 0);
    const got = o.state === 'delivered' ? o.charge : 0; assert.deepEqual(money(w), [npc || !got ? 0 : -got, got - paid], why()); if (!npc) assert.ok(got <= total, why());
    // Goods: everything a purchase brought is somewhere, once, and nothing else is.
    const want = {}; for (const b of o.buys.filter((x) => x.steps.stock && x.state !== 'refunded')) { if (!(npc && o.state === 'delivered')) for (const l of b.lines) want[l.name] = (want[l.name] ?? 0) + l.qty; if (b.steps.extra) { const n = b.lines.find((l) => l.id === b.extraPart).name; want[n] = (want[n] ?? 0) + 1; } }
    const real = {}; for (const a of ['IVARS', 'RONIN']) for (const [n, q] of Object.entries(has(w, a))) { const name = n.replace(/ \(for .*\)$/, ''); real[name] = (real[name] ?? 0) + q; } assert.deepEqual(Object.entries(real).sort(), Object.entries(want).sort(), why());
    const booked = Object.entries(w.A('IVARS').flags[MOD]?.hours?.tx ?? {}).reduce((n, [, h]) => n + h, 0) - Object.values(w.A('IVARS').flags[MOD]?.hours?.rtx ?? {}).reduce((n, h) => n + h, 0); assert.equal(spent(w), booked, why()); for (const t of Object.keys(o.tries)) assert.ok(o.tries[t]);
    if (actionsFor(o, { userId: null, isGM: true }).includes('undo') && r(2)) { await w.gm.executor.gmUndo('j1'); await run(w); o = job(w); assert.deepEqual([o.state, ...money(w), JSON.stringify(has(w, 'IVARS')), JSON.stringify(has(w, 'RONIN'))], ['refunded', 0, 0, '{}', '{}'], `undo, ${why()}`); assert.equal(spent(w), attemptsOf(o).length * 0.5, `undo hours, ${why()}`); }
    w.close();
  }
  assert.ok(seen.delivered > 5, JSON.stringify(seen));
});
test('a purchase undone before is not in the receipt of the whole again: what is told is what moved', async () => {
  const w = await start(); await stock(w, { [M]: { [RIFLE.uuid]: 3 } }); await askList(w, [L(RIFLE), L(KEVLAR)]); await lock(w, { L1: shelf(M, w) }); await run(w); await payAll(w, { only: M });
  await w.gm.executor.gmUndo(buy(w, M).id); await run(w); await lock(w, { L1: shelf(M, w), L2: OPEN }); await run(w); await payAll(w); await meet(w);
  const o = job(w), rec = w.gm.store.allEvents().find((e) => e.type === 'settled' && e.orderId === 'j1').gmOnly, cost = o.buys.filter((b) => b.state === 'delivered').reduce((n, b) => n + (b.quote?.total ?? b.buy?.total ?? 0), 0), before = money(w), hours = spent(w);
  assert.equal(o.state, 'delivered'); assert.equal(before[1], 550 - cost); assert.equal(rec.supplierCost, cost); assert.equal(rec.receipt.units[0].from, `j1-${M}-2`);
  await w.gm.executor.gmUndo('j1'); await run(w); const done = w.gm.store.allEvents().filter((e) => e.type === 'refunded' && e.orderId === 'j1').at(-1), eb = Object.fromEntries(done.adjust.filter((x) => x.kind === 'eb').map((x) => [x.actorId, x.amount])), h = done.adjust.find((x) => x.kind === 'hours');
  assert.deepEqual(money(w), [0, 0]); assert.equal(spent(w), 0); assert.deepEqual(eb, { RONIN: 550, ...(before[1] ? { IVARS: -before[1] } : {}) }); assert.equal(h.amount, hours); w.close();
});
test("the buyer's browser is not told of the purchases, and still sees where his things are: what goes missing stops the payment", async () => {
  const w = await start(); await askList(w, [L(RIFLE), L(PISTOL, 5), L(TOOL, 2)]); await lock(w, { L1: OPEN, L2: OPEN, L3: OPEN }); await run(w); await payAll(w);
  const o = () => job(w), mine = () => w.peon.store.visibleOrders().find((x) => x.id === 'j1'), where = () => w.peon.goods.whereIs(mine()); assert.deepEqual([mine().buys.length, where().at, where().all.map((x) => x.at)], [0, 'fixer', ['fixer', 'fixer', 'fixer']]);
  await w.steven.store.appendNext('give', 'j1', { attempt: o().attempt, where: 'fixer' }); await w.settle(); const at = where().at; await w.peon.store.appendNext('receive', 'j1', { attempt: 0, total: mine().charge, where: at });
  const gone = w.A('IVARS').items.find((i) => i.flags?.[MOD]?.part === 'L2'); await w.gm.game.actors.get('IVARS').deleteEmbeddedDocuments('Item', [gone._id]); await w.settle(); await run(w);
  assert.equal(o().state, 'settling'); assert.deepEqual(money(w)[0], 0); assert.match(o().paused.reason, /Heavy Pistol can't be found/); assert.deepEqual([where().at, where().part, where().lost], ['none', true, ['Heavy Pistol']]); w.close();
});
test('one thing gone while the rest is there is missing, whatever the buyer says; all of it gone means it went from hand to hand', async () => {
  for (const all of [false, true]) {
    const w = await start(); await askList(w, [L(RIFLE), L(PISTOL, 5), L(TOOL, 2)]); await lock(w, { L1: OPEN, L2: OPEN, L3: OPEN }); await run(w); await payAll(w); await w.steven.store.appendNext('give', 'j1', { attempt: 0, where: 'fixer' }); await w.settle();
    const gone = w.A('IVARS').items.filter((i) => i.flags?.[MOD]?.hold && (all || i.flags[MOD].part === 'L3')).map((i) => i._id); await w.gm.game.actors.get('IVARS').deleteEmbeddedDocuments('Item', gone); await w.settle();
    await w.peon.store.appendNext('receive', 'j1', { attempt: 0, total: 1200, where: 'none' }); await w.settle(); await run(w);
    assert.deepEqual([job(w).state, money(w)[0]], all ? ['delivered', -1200] : ['settling', 0]); if (!all) assert.match(job(w).paused.reason, /Tech Tool can't be found/); w.close();
  }
});
