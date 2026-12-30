/** 0.25.1: what stands between "it is ready" and the money. Every unit is counted, thing by thing, the same way by the window that offers "Pay" and by the GM's browser that settles (Orrin's review of 0.25.0). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tasksFor } from '../scripts/core/tasks.js';
import { newsFor } from '../scripts/core/news.js';
import { start, run, askList, npcList, lock, payAll, L, RIFLE, KEVLAR, PISTOL, TOOL, OPEN, job, buy, has, money, spent, MOD, ready } from './sim/list.mjs';

const TAB = { fixer: ['steven', 'desk'], buyer: ['peon', 'orders'], gm: ['gm', 'gm'] };
/** The window of one of the three on Deck, with the real handlers. */
const chair = (w, who) => { const [c, tab] = TAB[who]; w[c].deck = true; const app = w[c].ui.openFixer({ tab }); return { app, one: async () => { const x = await app._prepareContext(); app.jumpTo = null; return x.deck.one; }, click: async (action, data = {}, settle = true) => { await app.constructor.DEFAULT_OPTIONS.actions[action].call(app, null, { dataset: { action, id: 'j1', ...data } }); await w.settle(); if (settle) await run(w); return app.status; } }; };
const marked = (w, id) => w.A(id).items.filter((i) => i.flags?.[MOD]?.hold);
/** A thing carried from one sheet to another at the table: a new id, the marks stay on it. */
const carry = async (w, from, to, ids) => { const a = w.gm.game.actors, d = w.A(from).items.filter((i) => ids.includes(i._id)).map((i) => { const c = structuredClone(i); delete c._id; return c; }); await a.get(to).createEmbeddedDocuments('Item', d, { CPRsplitStack: true }); await a.get(from).deleteEmbeddedDocuments('Item', ids); await w.settle(); await run(w); };
const drop = async (w, from, ids) => { await w.gm.game.actors.get(from).deleteEmbeddedDocuments('Item', ids); await w.settle(); await run(w); };
const oneOfEach = (w, id = 'IVARS') => { const seen = new Set(); return marked(w, id).filter((i) => !seen.has(i.name) && seen.add(i.name)).map((i) => i._id); };
/** Orrin's job: two rifles and two pistols, bought and with the Fixer. */
const four = async (x) => { const w = await start(x); await askList(w, [L(RIFLE, 2), L(PISTOL, 2)]); await lock(w, { L1: OPEN, L2: OPEN }); await run(w); await payAll(w); assert.equal(marked(w, 'IVARS').length, 4); return w; };
const texts = (one) => [...(one.deal?.first ?? []), ...(one.deal?.rest ?? [])].map((b) => b.action);

for (const [name, spoil] of [['split between the two of them', (w) => carry(w, 'IVARS', 'RONIN', oneOfEach(w))], ['one of each gone', (w) => drop(w, 'IVARS', oneOfEach(w))]]) {
  test(`Orrin: two rifles and two pistols, ${name}: nobody can say ready or pay`, async () => {
    const w = await four(), F = chair(w, 'fixer'), B = chair(w, 'buyer'); await spoil(w); await F.one(); await F.click('give'); await B.one(); await B.click('receive'); assert.deepEqual([job(w).state, money(w)[0]], ['settling', 0]); w.close();
  });
  test(`Orrin: ${name} after "ready", and the buyer clicks an offer that was on his screen before`, async () => {
    const w = await four(), F = chair(w, 'fixer'); await F.one(); await F.click('give'); const at = job(w, 'j1', w.peon); await spoil(w);
    for (const where of ['fixer', 'none', undefined]) await w.peon.store.appendNext('receive', 'j1', { attempt: 0, total: at.charge, where }); await w.settle(); await run(w); assert.deepEqual([job(w).state, money(w)[0]], ['settling', 0]); w.close();
  });
  test(`an order for two of one thing, ${name}`, async () => {
    const w = await start(); await w.request('o', RIFLE, 1000); await w.steven.store.append('fulfil', 'o', { total: 1000, rev: 0, hours: 5 }); await w.settle(); await run(w); await w.steven.store.appendNext('buy', 'o', { attempt: 0, total: 1000, deal: 'off' }); await w.settle(); await run(w);
    await w.steven.store.appendNext('give', 'o', { attempt: 0, where: 'fixer' }); await w.settle(); await spoil(w); await w.peon.store.appendNext('receive', 'o', { attempt: 0, total: 1000, where: 'none' }); await w.settle(); await run(w); assert.deepEqual([w.order('o').state, money(w)[0]], ['settling', 0]); w.close();
  });
}
test('it all vanishes and the buyer clicks an ordinary "Pay": that is no proof that he has it', async () => {
  const w = await four(), F = chair(w, 'fixer'); await F.one(); await F.click('give'); await drop(w, 'IVARS', marked(w, 'IVARS').map((i) => i._id)); await w.peon.store.appendNext('receive', 'j1', { attempt: 0, total: 1200, where: 'none' }); await w.settle(); await run(w); assert.deepEqual([job(w).state, money(w)[0]], ['settling', 0]); w.close();
});
test('it goes missing in the very moment the money is about to move', async () => {
  const w = await four(), F = chair(w, 'fixer'); await F.one(); await F.click('give'); w.gm.executor.testing.beforeWallet = async () => { await w.steven.game.actors.get('IVARS').deleteEmbeddedDocuments('Item', oneOfEach(w)); await w.settle(); };
  await w.peon.store.appendNext('receive', 'j1', { attempt: 0, total: 1200, where: 'fixer' }); await w.settle(); await run(w); assert.deepEqual([job(w).state, money(w)[0]], ['settling', 0]); w.close();
});
test('it goes missing between the payment and the handover: never closed as delivered', async () => {
  const w = await four(), F = chair(w, 'fixer'); await F.one(); await F.click('give'); w.gm.executor.testing.beforeItem = async () => { await w.steven.game.actors.get('IVARS').deleteEmbeddedDocuments('Item', oneOfEach(w)); await w.settle(); };
  await w.peon.store.appendNext('receive', 'j1', { attempt: 0, total: 1200, where: 'fixer' }); await w.settle(); await run(w); assert.notEqual(job(w).state, 'delivered'); w.close();
});

/* ---------------- what they read, and how it goes on ---------------- */
const line = (one) => Object.fromEntries(one.list.items.map((i) => [i.name, i.text]));
const pays = (w) => [w.A('RONIN').system.wealth.transactions.length, w.A('IVARS').system.wealth.transactions.length];
/** The confirm box: what it asked, and the answer it gets. */
const dialog = (c) => { c.ui.openFixer(); return globalThis[Object.keys(globalThis).filter((k) => k.startsWith('__rfx_')).find((k) => globalThis[k].game === c.game)].foundry.applications.api.DialogV2; };
const answer = (c, yes) => { const asked = []; dialog(c).confirm = async (x) => { asked.push(`${x.window.title} | ${x.content.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()} | ${x.yes?.label ?? ''}`); return typeof yes === 'function' ? yes() : yes; }; return asked; };

test('split: every window says how many are where, nobody has a button, and once it is together again it goes through once', async () => {
  const w = await four(), F = chair(w, 'fixer'), B = chair(w, 'buyer'), G = chair(w, 'gm'), ids = oneOfEach(w), before = [has(w, 'IVARS'), money(w), spent(w)]; await carry(w, 'IVARS', 'RONIN', ids);
  let f = await F.one(); assert.deepEqual(texts(f).includes('give'), false); assert.equal(f.label, 'Not all of it is together'); assert.match(f.note, /^Nothing can change hands yet\. Put each thing in one place: on you, in a stash, or with Ronin\. .*end the deal/); assert.deepEqual(line(f), { '2 × Assault Rifle': '1 on you, 1 with Ronin', '2 × Heavy Pistol': '1 on you, 1 with Ronin' });
  assert.match(await F.click('give'), /has changed|Not all of it is together/); assert.equal(job(w).hands.fixer, undefined); assert.ok(!(await G.one()).deal.rest.some((b) => b.action === 'stand')); await assert.rejects(w.gm.executor.gmStand('j1', 'fixer'), /Not all of it is together/);
  await carry(w, 'RONIN', 'IVARS', marked(w, 'RONIN').map((i) => i._id)); f = await F.one(); assert.ok(texts(f).includes('give')); await F.click('give'); let b = await B.one(); assert.ok(texts(b).includes('receive')); assert.deepEqual([has(w, 'IVARS'), money(w), spent(w)], before);
  await carry(w, 'IVARS', 'RONIN', oneOfEach(w)); b = await B.one(); assert.deepEqual([texts(b).includes('receive'), texts(b).includes('byHand')], [false, false]); assert.match(b.note, /nothing to pay yet\. You have part of it: get the rest from Ivars, or give yours back/); assert.deepEqual(line(b), { '2 × Assault Rifle': '1 with Ivars, 1 with you', '2 × Heavy Pistol': '1 with Ivars, 1 with you' }); assert.match(await B.click('receive'), /You have not paid|has changed/); assert.equal(money(w)[0], 0);
  await carry(w, 'IVARS', 'RONIN', marked(w, 'IVARS').map((i) => i._id)); b = await B.one(); assert.match(b.note, /You have it already\. Pay to close it/); assert.deepEqual(line(b), { '2 × Assault Rifle': 'You have it', '2 × Heavy Pistol': 'You have it' }); await B.click('receive'); assert.deepEqual([job(w).state, money(w), has(w, 'RONIN'), has(w, 'IVARS'), pays(w), marked(w, 'IVARS').length + marked(w, 'RONIN').length], ['delivered', [-1200, 0], { 'Assault Rifle': 2, 'Heavy Pistol': 2 }, {}, [1, 2], 0]);
  await w.gm.executor.gmUndo('j1'); await run(w); assert.deepEqual([job(w).state, money(w), has(w, 'RONIN'), has(w, 'IVARS'), spent(w)], ['refunded', [0, 0], {}, {}, 0]); w.close();
});
test('he said yes, then part of it went: nothing moves, everything stands as it was, and it goes on by itself when it is back; also after everybody has reloaded', async () => {
  const w = await four(), F = chair(w, 'fixer'); await F.one(); await F.click('give'); const books = [spent(w), pays(w)], ids = oneOfEach(w), kept = w.A('IVARS').items.filter((i) => ids.includes(i._id)).map((i) => structuredClone(i));
  w.gm.executor.testing.beforeWallet = async () => { await w.gm.game.actors.get('IVARS').deleteEmbeddedDocuments('Item', ids); await w.settle(); }; const B = chair(w, 'buyer'); await B.one(); await B.click('receive');
  assert.deepEqual([job(w).state, job(w).paused.kind, money(w)[0], [spent(w), pays(w)], marked(w, 'IVARS').length, job(w).buys[0].state], ['settling', 'goods', 0, books, 2, 'delivered']); assert.match(job(w).paused.reason, /Not all of it is together\. Assault Rifle: 1 of 2 found\. Heavy Pistol: 1 of 2 found\./);
  let b = await B.one(); assert.match(b.note, /Ivars has to bring it together/); assert.deepEqual(line(b), { '2 × Assault Rifle': '1 of 2 found: 1 with Ivars', '2 × Heavy Pistol': '1 of 2 found: 1 with Ivars' }); assert.deepEqual(texts(b), ['outAsk']); for (let i = 0; i < 4; i++) await run(w); const n = w.gm.store.allEvents().filter((e) => e.type === 'pause').length; await run(w); assert.equal(w.gm.store.allEvents().filter((e) => e.type === 'pause').length, n, 'looking again writes nothing');
  w.gm.close(); w.gm = await w.join('gm2'); await w.takeOver(w.gm); assert.equal(money(w)[0], 0); w.gm.game.actors.get('IVARS').createEmbeddedDocuments('Item', kept, { CPRsplitStack: true }); await w.settle(); await w.takeOver(w.gm); await run(w); assert.deepEqual([job(w).state, money(w), has(w, 'RONIN'), pays(w), marked(w, 'IVARS').length], ['delivered', [-1200, 0], { 'Assault Rifle': 2, 'Heavy Pistol': 2 }, [1, 2], 0]); w.close();
});
test('nothing can be found any more: the buyer says what he has, for how much; only that pays, once', async () => {
  const w = await four(), F = chair(w, 'fixer'), B = chair(w, 'buyer'); await drop(w, 'IVARS', marked(w, 'IVARS').map((i) => i._id)); let f = await F.one(); assert.match(f.note, /None of it can be found any more\. If you handed them over at the table, say so/); assert.equal(f.deal.first[0].text, 'I handed all of it to Ronin already'); await F.click('give');
  let b = await B.one(); assert.deepEqual(b.deal.first.map((x) => x.text), ['I got all 4 by hand…']); assert.match(b.note, /Did Ivars hand them to you at the table\? Then say so, and you pay 1,200eb\. If not, don't/);
  let asked = answer(w.peon, false); await B.click('byHand'); assert.match(asked[0], /^Did you get it by hand\? \| .*2 × Assault Rifle 2 × Heavy Pistol You have all of that, and you pay 1,200eb.* \| I received all 4 items by hand · Pay 1,200eb$/); assert.deepEqual([job(w).state, job(w).hands.customer], ['settling', undefined]);
  asked = answer(w.peon, true); assert.match(await B.click('byHand'), /You have it\. 1,200eb paid/); assert.deepEqual([job(w).state, money(w), pays(w), has(w, 'RONIN')], ['delivered', [-1200, 0], [1, 2], {}]); await B.click('byHand'); await run(w); assert.deepEqual(pays(w), [1, 2]); w.close();
});
test('while he reads the question some of it turns up: his word is not enough any more. For other numbers or another amount it never was', async () => {
  const w = await four(), F = chair(w, 'fixer'), B = chair(w, 'buyer'), all = marked(w, 'IVARS').map((i) => structuredClone(i)); await drop(w, 'IVARS', all.map((i) => i._id)); await F.one(); await F.click('give'); await B.one();
  answer(w.peon, async () => { await w.gm.game.actors.get('IVARS').createEmbeddedDocuments('Item', [all[0]], { CPRsplitStack: true }); await w.settle(); return true; }); assert.match(await B.click('byHand'), /has changed/); assert.equal(job(w).hands.customer, undefined); await drop(w, 'IVARS', marked(w, 'IVARS').map((i) => i._id));
  const say = async (x) => { await w.peon.store.appendNext('receive', 'j1', { attempt: 0, where: 'none', ...x }); await w.settle(); await run(w); return [job(w).state, money(w)[0]]; }, got = [{ part: 'L1', qty: 2 }, { part: 'L2', qty: 2 }];
  for (const x of [{ total: 1200, got: [{ part: 'L1', qty: 2 }] }, { total: 1200, got: [] }, { total: 1200, got: [{ part: 'L1', qty: 1 }, { part: 'L2', qty: 2 }] }, { total: 700, got }, { got }]) assert.deepEqual(await say(x), ['settling', 0]);
  await w.gm.game.actors.get('IVARS').createEmbeddedDocuments('Item', [all[0]], { CPRsplitStack: true }); await w.settle(); assert.deepEqual(await say({ total: 1200, got }), ['settling', 0], 'one of them is there: that is a part, not a manual handover'); w.close();
});
test('he said an ordinary yes before it all went: he, or a GM for him, can still say that he has it; anybody else cannot', async () => {
  for (const by of ['buyer', 'gm']) {
    const w = await four(), F = chair(w, 'fixer'); await F.one(); await F.click('give'); w.gm.executor.testing.beforeWallet = async () => { await w.gm.game.actors.get('IVARS').deleteEmbeddedDocuments('Item', marked(w, 'IVARS').map((i) => i._id)); await w.settle(); }; const B = chair(w, 'buyer'); await B.one(); await B.click('receive'); assert.deepEqual([job(w).paused?.kind, money(w)[0]], ['goods', 0]); assert.match(job(w).paused.reason, /None of the goods can be found\. If they changed hands at the table, the buyer has to say so/);
    await w.steven.store.appendNext('receive', 'j1', { attempt: 0, total: 1200, where: 'none', got: [{ part: 'L1', qty: 2 }, { part: 'L2', qty: 2 }] }).catch(() => {}); await w.settle(); await run(w); assert.equal(money(w)[0], 0); await assert.rejects(w.gm.executor.gmStand('j1', 'customer'), /changed/); const C = by === 'gm' ? chair(w, 'gm') : B, one = await C.one(), btn = [...one.deal.first, ...one.deal.rest].find((x) => x.action === 'byHand'); assert.equal(btn.text, by === 'gm' ? 'Ronin got all of it by hand…' : 'I got all 4 by hand…');
    const asked = answer(by === 'gm' ? w.gm : w.peon, true); await C.click('byHand'); assert.match(asked[0], by === 'gm' ? /Ronin has all 4 items · Pay 1,200eb/ : /I received all 4 items by hand/); assert.deepEqual([job(w).state, money(w), pays(w)], ['delivered', [-1200, 0], [1, 2]]); w.close();
  }
});

/* ---------------- other goods, other clients ---------------- */
const AMMO = { uuid: 'Compendium.sim.gear.Item.ammo', name: 'Heavy Pistol Bullets', type: 'ammo', price: 10, amount: 10 };
test('a stack that was split: the part with the mark is not all of it; one stack again, and it goes on. What is too much stays with the Fixer', async () => {
  const w = await start({ products: [AMMO] }), A = { ...L(PISTOL, 1), uuid: AMMO.uuid, name: AMMO.name, type: 'ammo', trade: 'gear', unitPrice: 10, qty: 3, unitSize: 10 }; await askList(w, [A, L(PISTOL)]); await lock(w, { L1: OPEN, L2: OPEN }); await run(w); await payAll(w); const F = chair(w, 'fixer'), B = chair(w, 'buyer'), it = () => marked(w, 'IVARS').find((i) => i.system.amount !== undefined), set = async (n) => { await w.gm.game.actors.get('IVARS').updateEmbeddedDocuments('Item', [{ _id: it()._id, 'system.amount': n }]); await w.settle(); await run(w); };
  assert.equal(it().system.amount, 30); await F.one(); await F.click('give'); await set(18); let b = await B.one(); assert.equal(line(b)['3 × Heavy Pistol Bullets'], '18 of 30 found: 18 with Ivars'); assert.ok(!texts(b).includes('receive')); await w.peon.store.appendNext('receive', 'j1', { attempt: 0, total: job(w).charge, where: 'fixer' }); await w.settle(); await run(w); assert.deepEqual([job(w).state, money(w)[0]], ['settling', 0]); assert.match((await F.one()).note, /A stack that was split has to be one stack again/);
  await set(34); assert.equal(job(w).state, 'delivered'); assert.deepEqual([has(w, 'RONIN')[AMMO.name], has(w, 'IVARS')[AMMO.name], marked(w, 'IVARS').length], [30, 4, 0]); w.close();
});
test('something of his own, and another dealer: each is counted, his own is never "by hand"', async () => {
  const w = await ready(), F = chair(w, 'fixer'), B = chair(w, 'buyer'); await askList(w, [L(RIFLE), L(PISTOL, 2), L(TOOL, 2)]); const pick = w.steven.own.ownChoices({ ...job(w), line: job(w).lines[0] }, { uuid: RIFLE.uuid, name: RIFLE.name, type: 'weapon', price: 500, kind: { hard: {}, soft: {} } }).find((c) => !c.no); await lock(w, { L1: { kind: 'own', from: pick.from, items: pick.items }, L2: OPEN, L3: OPEN }); await run(w); await payAll(w); await F.one(); await F.click('give');
  await w.gm.game.actors.get('IVARS').updateEmbeddedDocuments('Item', [{ _id: 'mine', 'system.equipped': 'equipped' }]); await w.settle(); assert.equal(line(await F.one())['Assault Rifle'], 'You have it equipped. Put it away first.'); await drop(w, 'IVARS', ['mine']); let b = await B.one(); assert.deepEqual([line(b)['Assault Rifle'], texts(b).includes('receive')], ['Not ready to change hands', false]); await drop(w, 'IVARS', marked(w, 'IVARS').map((i) => i._id)); b = await B.one(); assert.ok(!texts(b).includes('byHand')); const got = [{ part: 'L1', qty: 1 }, { part: 'L2', qty: 2 }, { part: 'L3', qty: 2 }]; await w.peon.store.appendNext('receive', 'j1', { attempt: 0, total: job(w).charge, where: 'none', got }); await w.settle(); await run(w); assert.deepEqual([job(w).state, money(w)[0]], ['settling', 0]); assert.match(job(w).paused.reason, /Assault Rifle can't be found where it was/); w.close();
});
test('an NPC: all of it on the Fixer, in any number; neither he nor the GM can close it before that, and nobody is paid', async () => {
  const w = await start(); await npcList(w, [L(RIFLE, 2), L(PISTOL, 2)], { total: 1500 }); await lock(w, { L1: OPEN, L2: OPEN }); await run(w); await payAll(w); const F = chair(w, 'fixer'), G = chair(w, 'gm'), eb0 = w.eb('IVARS'); await carry(w, 'IVARS', 'STASH', marked(w, 'IVARS').map((i) => i._id)); assert.ok(!texts(await F.one()).includes('give'), 'whole, but in a stash'); await assert.rejects(w.gm.executor.gmStand('j1', 'fixer'), /has all of it/); await carry(w, 'STASH', 'IVARS', marked(w, 'STASH').map((i) => i._id)); await carry(w, 'IVARS', 'STASH', oneOfEach(w)); let f = await F.one(); assert.ok(!texts(f).includes('give')); assert.match(f.note, /You need all of it on you/); assert.equal(line(f)['2 × Assault Rifle'], '1 on you, 1 in The Last Haiku');
  await carry(w, 'STASH', 'IVARS', marked(w, 'STASH').map((i) => i._id)); await F.one(); await F.click('give'); await carry(w, 'IVARS', 'STASH', oneOfEach(w)); let g = await G.one(); assert.ok(![...g.deal.first, ...g.deal.rest].some((b) => b.action === 'stand')); await assert.rejects(w.gm.executor.gmStand('j1', 'npc'), /can go on once Ivars has all of it/);
  await w.gm.store.append('stand', 'j1', { side: 'npc', attempt: 0 }, 2); await w.settle(); await run(w); assert.deepEqual([job(w).state, w.eb('IVARS')], ['settling', eb0]); await carry(w, 'STASH', 'IVARS', marked(w, 'STASH').map((i) => i._id)); await run(w); assert.deepEqual([job(w).state, w.eb('IVARS') - eb0, has(w, 'IVARS')], ['delivered', 1500, {}]); w.close();
  const v = await start(); await npcList(v, [L(RIFLE, 2), L(PISTOL, 2)], { total: 1500 }); await lock(v, { L1: OPEN, L2: OPEN }); await run(v); await payAll(v); const H = chair(v, 'fixer'); await H.one(); await H.click('give'); v.gm.executor.testing.beforeItem = async () => { await v.steven.game.actors.get('IVARS').deleteEmbeddedDocuments('Item', oneOfEach(v)); await v.settle(); }; await v.gm.executor.gmStand('j1', 'npc'); await v.settle(); await run(v); assert.equal(job(v).state, 'reconcile'); assert.match(job(v).reconcile.reason, /it was paid for, but it can't be handed over/); v.close();
});
test('paid, and gone before it changed hands: a GM decides. Put back and resumed it is handed over once; or the money goes back', async () => {
  for (const how of ['resume', 'refund']) {
    const w = await four(), F = chair(w, 'fixer'); await F.one(); await F.click('give'); let ids, kept; w.gm.executor.testing.beforeItem = async () => { ids = oneOfEach(w); kept = w.A('IVARS').items.filter((i) => ids.includes(i._id)).map((i) => structuredClone(i)); await w.gm.game.actors.get('IVARS').deleteEmbeddedDocuments('Item', ids); await w.settle(); }; await w.peon.store.appendNext('receive', 'j1', { attempt: 0, total: 1200, where: 'fixer' }); await w.settle(); await run(w); assert.deepEqual([job(w).state, money(w)[0], has(w, 'RONIN')], ['reconcile', -1200, {}]);
    if (how === 'resume') { await w.gm.executor.gmResolve('j1', 'resume', {}); await run(w); assert.deepEqual([job(w).state, money(w)[0], has(w, 'RONIN')], ['reconcile', -1200, {}], 'still not all there'); await w.gm.game.actors.get('IVARS').createEmbeddedDocuments('Item', kept, { CPRsplitStack: true }); await w.settle(); }
    await w.gm.executor.gmResolve('j1', how, {}); await run(w); assert.deepEqual([job(w).state, money(w)[0], has(w, 'RONIN')], how === 'resume' ? ['delivered', -1200, { 'Assault Rifle': 2, 'Heavy Pistol': 2 }] : ['refunded', 0, {}]); w.close();
  }
});
test('on a mook it is not "somewhere": it is with somebody it cannot be handed over from, and the buyer is not told who', async () => {
  const w = await four({ places: { SCAV: { name: 'Scav Boss', type: 'mook', ownership: { default: 0 }, system: { wealth: { value: 0, transactions: [] } }, flags: {}, items: [] } } }), F = chair(w, 'fixer'), B = chair(w, 'buyer'); await F.one(); await F.click('give'); await carry(w, 'IVARS', 'SCAV', marked(w, 'IVARS').filter((i) => i.name.startsWith('Assault')).map((i) => i._id)); assert.equal(line(await F.one())['2 × Assault Rifle'], '2 with Scav Boss'); const b = await B.one(); assert.equal(line(b)['2 × Assault Rifle'], '2 somewhere else'); assert.ok(!texts(b).includes('receive') && !JSON.stringify(b.list).includes('Scav')); w.close();
});

test('the list beside the job: the Fixer has it under "Needs you", the buyer does not; and the other way round when only he can say', async () => {
  const w = await four(), F = chair(w, 'fixer'), B = chair(w, 'buyer'), where = async (c) => (await c.app._prepareContext()).deck.groups.map((g) => g.label).join(); await F.one(); await F.click('give'); assert.deepEqual([await where(F), await where(B)], ['Under way', 'Needs you']);
  await drop(w, 'IVARS', oneOfEach(w)); assert.deepEqual([await where(F), await where(B)], ['Needs you', 'Under way']); await drop(w, 'IVARS', marked(w, 'IVARS').map((i) => i._id)); assert.deepEqual([await where(F), await where(B)], ['Under way', 'Needs you']); w.close();
});
test('Home and the cards say the same: the Fixer is called to bring it together, nobody is called to pay', async () => {
  const w = await four(), F = chair(w, 'fixer'); await F.one(); await F.click('give'); const who = () => ({ fixer: 'Ivars', buyer: 'Ronin' }), eb = (n) => `${n}eb`;
  const row = (c, userId, isGM = false) => { const t = tasksFor(w[c].store.visibleOrders(), { userId, isGM, who, eb, goods: w[c].goods.goodsState })[0]; return [t.state, t.action, t.waitsOn ?? null]; }, news = () => newsFor({ orders: w.peon.store.visibleOrders() }, { userId: 'peon', name: (x) => x, eb, goods: w.peon.goods.goodsState }).map((n) => n.kind), all = () => [row('steven', 'steven'), row('peon', 'peon'), row('gm', 'gm', true), news()];
  assert.deepEqual(all(), [['waiting', 'Open', 'Waiting for Ronin to pay'], ['needs', 'Pay', null], ['deal', 'Open', 'Waiting for Ronin to pay'], ['ready']]);
  const kept = marked(w, 'IVARS').map((i) => structuredClone(i)); await drop(w, 'IVARS', oneOfEach(w)); assert.deepEqual(all(), [['needs', 'See what is missing', null], ['waiting', 'Open', 'Waiting for Ivars to bring it together'], ['deal', 'Open', 'Waiting for Ivars to bring it together'], []]);
  await drop(w, 'IVARS', marked(w, 'IVARS').map((i) => i._id)); assert.deepEqual(all(), [['waiting', 'Open', 'Waiting for Ronin to say they have it'], ['needs', 'Answer', null], ['deal', 'Open', 'Waiting for Ronin to say they have it'], []]);
  await w.gm.game.actors.get('IVARS').createEmbeddedDocuments('Item', kept, { CPRsplitStack: true }); await w.settle(); assert.deepEqual(all()[1], ['needs', 'Pay', null]); w.close();
});

/* ---------------- a browser that dies, two GMs, older versions ---------------- */
/** The GM's browser dies at its n-th write after the buyer's yes; another GM comes in. */
async function dies(n, lost, set) {
  const w = await set(); let count = 0, dead = false, tell; const gone = new Promise((r) => { tell = r; }), real = w.s.run.bind(w.s), first = w.gm;
  w.s.run = (user, op) => { if (user === 'gm' && !dead && ++count === n) { dead = true; tell(); if (!lost) real(user, op); first.close(); throw new Error('gone'); } return real(user, op); };
  for (let i = 0; i < 4; i++) { if (!dead) { await Promise.race([w.gm.executor.reconcile(), gone]); await w.settle(); } if (dead && w.gm === first) w.gm = await w.join('gm2'); if (w.gm !== first) await w.takeOver(w.gm); }
  const r = JSON.stringify([job(w).state, money(w), pays(w), has(w, 'RONIN'), has(w, 'IVARS'), has(w, 'STASH'), marked(w, 'IVARS').length + marked(w, 'RONIN').length + marked(w, 'STASH').length]); w.close(); return { r, count };
}
const SETS = {
  'by hand': async () => { const w = await four(), F = chair(w, 'fixer'); await drop(w, 'IVARS', marked(w, 'IVARS').map((i) => i._id)); await F.one(); await F.click('give'); await w.peon.store.appendNext('receive', 'j1', { attempt: 0, total: 1200, where: 'none', got: [{ part: 'L1', qty: 2 }, { part: 'L2', qty: 2 }] }); await w.settle(); return w; },
  'one thing in a stash, one with him, more than was asked for': async () => { const w = await start({ products: [AMMO] }); await askList(w, [L(RIFLE, 2), { ...L(PISTOL, 1), uuid: AMMO.uuid, name: AMMO.name, type: 'ammo', trade: 'gear', unitPrice: 10, qty: 3, unitSize: 10 }]); await lock(w, { L1: OPEN, L2: OPEN }); await run(w); await payAll(w); await carry(w, 'IVARS', 'STASH', marked(w, 'IVARS').filter((i) => i.name.startsWith('Assault')).map((i) => i._id)); await w.gm.game.actors.get('IVARS').updateEmbeddedDocuments('Item', [{ _id: marked(w, 'IVARS')[0]._id, 'system.amount': 34 }]); await w.settle(); const F = chair(w, 'fixer'); await F.one(); await F.click('give'); await w.peon.store.appendNext('receive', 'j1', { attempt: 0, total: job(w).charge, where: 'place' }); await w.settle(); return w; },
};
for (const [name, set] of Object.entries(SETS)) test(`the GM's browser dies after any write, done or lost on the way (${name}): paid once, handed over once, no mark left behind`, async () => {
  const whole = await dies(0, false, set); assert.match(whole.r, /^\["delivered"/); assert.ok(whole.count > 5); assert.ok(whole.r.endsWith(',0]'), whole.r); for (let n = 1; n <= whole.count; n++) for (const lost of [false, true]) assert.equal((await dies(n, lost, set)).r, whole.r, `write ${n}${lost ? ' lost' : ''}`);
});
test('two GMs at once, with goods that come and go while he pays: never paid for less than all of it', async () => {
  let seed = 41; const r = (n) => (seed = (seed * 48271) % 2147483647) % n;
  for (let i = 0; i < 25; i++) {
    const w = await four(), gm2 = await w.join('gm2'), F = chair(w, 'fixer'); await F.one(); await F.click('give'); const ids = marked(w, 'IVARS').map((x) => x._id).filter(() => r(2)), to = ['RONIN', 'STASH', null][r(3)], kept = w.A('IVARS').items.filter((x) => ids.includes(x._id)).map((x) => { const c = structuredClone(x); delete c._id; return c; });
    const spoil = async () => { if (!ids.length) return; await w.steven.game.actors.get('IVARS').deleteEmbeddedDocuments('Item', ids).catch(() => {}); if (to) await w.steven.game.actors.get(to).createEmbeddedDocuments('Item', kept, { CPRsplitStack: true }); };
    const B = chair(w, 'buyer'); await B.one(); await Promise.all([B.click('receive', {}, false), r(2) ? spoil() : w.s.clock.sleep(r(40)).then(spoil), w.gm.executor.reconcile(), gm2.executor.reconcile()]); await w.settle(); await run(w); await gm2.executor.reconcile(); await w.settle(); await run(w);
    const o = job(w), h = { ...has(w, 'RONIN') }, stash = has(w, 'STASH'), n = (h['Assault Rifle'] ?? 0) + (h['Heavy Pistol'] ?? 0) + (stash['Assault Rifle'] ?? 0) + (stash['Heavy Pistol'] ?? 0); assert.deepEqual([pays(w)[0] <= 1, -money(w)[0] === (o.state === 'settling' ? 0 : 1200)], [true, true], `${i} ${o.state}`); if (o.state === 'delivered') assert.equal(n, 4, `${i}: ${JSON.stringify([h, stash])}`); else assert.ok(['settling', 'reconcile'].includes(o.state)); w.close();
  }
});
const HERE = join(dirname(fileURLToPath(import.meta.url)), '..'), oldCode = (commit) => { try { const dir = mkdtempSync(join(tmpdir(), 'rfx-old-')); execFileSync('tar', ['-x', '-C', dir], { input: execFileSync('git', ['-C', HERE, 'archive', commit, 'scripts', 'module.json'], { maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'ignore'] }) }); return dir; } catch { return null; } };
const V250 = oldCode('94dcd91'); test.after(() => { if (V250) rmSync(V250, { recursive: true, force: true }); });
test('a job from 0.25.0, at every stage it can be in, goes on; and a player who has not reloaded cannot pay for less than all of it', { skip: V250 ? false : 'that commit is not here' }, async () => {
  for (const at of ['bought', 'ready', 'yes', 'yes to nothing']) for (const split of [false, true]) {
    const w = await start({ root: V250 }); for (const c of [w.gm, w.peon, w.steven]) assert.equal(c.goods.handover, undefined, 'this one is on 0.25.0'); await askList(w, [L(RIFLE, 2), L(PISTOL, 2)]); await lock(w, { L1: OPEN, L2: OPEN }); await run(w); await payAll(w); const ids = split ? oneOfEach(w) : [];
    if (at !== 'bought') { await w.steven.store.appendNext('give', 'j1', { attempt: 0, where: 'fixer' }); await w.settle(); } if (split) await carry(w, 'IVARS', 'RONIN', ids); if (at.startsWith('yes')) await w.peon.store.appendNext('receive', 'j1', { attempt: 0, total: 1200, where: at === 'yes' ? 'fixer' : 'none' }); await w.settle();
    w.gm.close(); w.gm = await w.join('gm2', null); assert.equal(typeof w.gm.goods.handover, 'function'); await w.takeOver(w.gm); const B = w.peon; // the buyer and the Fixer are still on 0.25.0
    if (at === 'bought') { await w.steven.store.appendNext('give', 'j1', { attempt: 0, where: 'none' }); await w.settle(); } if (!at.startsWith('yes')) await B.store.appendNext('receive', 'j1', { attempt: 0, total: 1200, where: split ? 'none' : 'fixer' }); await w.settle(); await w.takeOver(w.gm); await run(w);
    if (!split) assert.deepEqual([job(w).state, money(w), has(w, 'RONIN')], ['delivered', [-1200, 0], { 'Assault Rifle': 2, 'Heavy Pistol': 2 }], at); else { assert.deepEqual([job(w).state, money(w)[0]], ['settling', 0], at); await carry(w, 'RONIN', 'IVARS', marked(w, 'RONIN').map((i) => i._id)); await run(w); assert.deepEqual([job(w).state, money(w), has(w, 'RONIN'), pays(w)], ['delivered', [-1200, 0], { 'Assault Rifle': 2, 'Heavy Pistol': 2 }, [1, 2]], at); }
    w.close();
  }
});

test('before anything is locked in both of them read when the price is settled; after it the breakdown stays', async () => {
  const w = await start(); await askList(w, [L(RIFLE, 2), L(PISTOL, 2)]); const F = chair(w, 'fixer'), B = chair(w, 'buyer'); assert.match((await F.one()).list.client.text, /The first thing you lock in settles this price: no asking for more after that\./); assert.match((await B.one()).note, /Until the first thing is locked in, Ivars can still ask you for another price\. After that it stands\./);
  await lock(w, { L1: OPEN }); await run(w); const f = await F.one(), b = await B.one(); assert.equal(f.list.client, null); assert.ok(!/another price/.test(b.note)); for (const x of [f, b]) assert.deepEqual(x.list.items.map((i) => i.price), ['1,000eb', '200eb']); w.close();
});
test('the browser dies right after the money, before it could write that down, and then goods vanish: the next GM does not say "nothing was paid"', async () => {
  const w = await four(), F = chair(w, 'fixer'); await F.one(); await F.click('give'); await w.peon.store.appendNext('receive', 'j1', { attempt: 0, total: 1200, where: 'fixer' }); await w.settle(); const real = w.s.run.bind(w.s); let dead = false, tell; const gone = new Promise((r) => { tell = r; });
  w.s.run = (user, op) => { if (user === 'gm' && dead) throw new Error('gone'); const r = real(user, op); if (user === 'gm' && w.eb('RONIN') === 18800) { dead = true; tell(); throw new Error('gone'); } return r; };
  await Promise.race([w.gm.executor.reconcile(), gone]); w.gm.close(); assert.deepEqual([money(w)[0], job(w, 'j1', w.steven).steps.wallet], [-1200, undefined]); w.steven.game.actors.get('IVARS').deleteEmbeddedDocuments('Item', oneOfEach(w)); await w.settle(); w.gm = await w.join('gm2'); await w.takeOver(w.gm); await w.takeOver(w.gm);
  assert.deepEqual([job(w).state, money(w)[0], pays(w)[0]], ['reconcile', -1200, 1]); assert.match(job(w).reconcile.reason, /it was paid for, but it can't be handed over/); await w.gm.executor.gmResolve('j1', 'refund', {}); await run(w); assert.deepEqual([job(w).state, money(w)[0]], ['refunded', 0]); w.close();
});
test('the buyer has all of it and one too many lies with the Fixer: paid once, and that one is the Fixer\'s, without the mark', async () => {
  const w = await four(), F = chair(w, 'fixer'), more = marked(w, 'IVARS').filter((i) => i.name.startsWith('Assault')).slice(0, 1).map((i) => { const c = structuredClone(i); delete c._id; return c; }); await carry(w, 'IVARS', 'RONIN', marked(w, 'IVARS').map((i) => i._id)); await w.gm.game.actors.get('IVARS').createEmbeddedDocuments('Item', more, { CPRsplitStack: true }); await w.settle();
  await F.one(); await F.click('give'); const B = chair(w, 'buyer'); await B.one(); await B.click('receive'); assert.deepEqual([job(w).state, money(w)[0], has(w, 'RONIN'), has(w, 'IVARS'), marked(w, 'IVARS').length + marked(w, 'RONIN').length], ['delivered', -1200, { 'Assault Rifle': 2, 'Heavy Pistol': 2 }, { 'Assault Rifle': 1 }, 0]); w.close();
});
test('"Pay" is still on his screen when the last of it goes: the click asks him, and a no leaves everything as it is', async () => {
  const w = await four(), F = chair(w, 'fixer'), B = chair(w, 'buyer'); await F.one(); await F.click('give'); assert.ok(texts(await B.one()).includes('receive')); await drop(w, 'IVARS', marked(w, 'IVARS').map((i) => i._id)); const asked = answer(w.peon, false); await B.click('receive'); assert.equal(asked.length, 1); assert.deepEqual([job(w).state, job(w).hands.customer, money(w)[0]], ['settling', undefined, 0]); w.close();
});
test('the other way round: the Fixer has all of it and one too many lies in a stash: that one stays there, without the mark', async () => {
  const w = await four(), F = chair(w, 'fixer'), more = marked(w, 'IVARS').filter((i) => i.name.startsWith('Assault')).slice(0, 1).map((i) => { const c = structuredClone(i); delete c._id; return c; }); await w.gm.game.actors.get('STASH').createEmbeddedDocuments('Item', more, { CPRsplitStack: true }); await w.settle();
  await F.one(); await F.click('give'); const B = chair(w, 'buyer'); await B.one(); await B.click('receive'); assert.deepEqual([job(w).state, money(w)[0], has(w, 'RONIN'), has(w, 'IVARS'), has(w, 'STASH'), marked(w, 'STASH').length], ['delivered', -1200, { 'Assault Rifle': 2, 'Heavy Pistol': 2 }, {}, { 'Assault Rifle': 1 }, 0]); w.close();
});
