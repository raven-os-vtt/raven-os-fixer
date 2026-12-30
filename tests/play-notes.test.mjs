/** 0.27.1: Kieran's notes from playing 0.27.0. What a way costs in work is said on the way itself, a finished purchase is no fold, and an item can be dropped in. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { start, run, askList, L, RIFLE, PISTOL, TOOL, OPEN, payAll, job, buy, M, stock, partly, lockUnits, bring } from './sim/parts.mjs';
import { draggedItem } from '../scripts/ui/item-drop.js';
const deck = async (x) => { const w = await start(x); for (const c of [w.gm, w.peon, w.steven]) c.deck = true; return w; };
const page = async (w, c = 'steven', tab = 'desk') => { const app = w[c].ui.openFixer({ tab }); app.jumpTo = 'j1'; return { app, one: async () => (await app._prepareContext()).deck.one }; };
const hoursOf = (v) => Number(/· ([\d.]+)h$/.exec(v.list.bar.lock)?.[1] ?? 0), lead = (v, k, name) => v.list.items[k].places[0].options.find((o) => o.text.startsWith(name)).lead;

test('a way says the work it adds next to the rest, and the bar has the sum: asking around for a second thing can cost more than taking it along', async () => {
  const w = await deck({ lead: { expensive: 24 } }); await stock(w, { [M]: { [RIFLE.uuid]: 0, [PISTOL.uuid]: 0 } }); await askList(w, [L(RIFLE), L(PISTOL)]); const { app, one } = await page(w); for (const p of ['L1', 'L2']) app.itemOpen.add(`j1/${p}`); const pick = (a, b) => { app.picks.set('j1/L1', a); app.picks.set('j1/L2', b); }, ask = `ask:${M}`;
  const seen = {}; for (const [n, a, b] of [['both ask', ask, ask], ['both search', 'open', 'open'], ['rifle asks', ask, 'open'], ['pistol asks', 'open', ask]]) { pick(a, b); seen[n] = hoursOf(await one()); } assert.deepEqual(seen, { 'both ask': 2.5, 'both search': 4.5, 'rifle asks': 5, 'pistol asks': 6 }, 'the four sums of his screenshots');
  pick('open', 'open'); let v = await one(); assert.equal(lead(v, 1, 'Ordinary search'), 'no extra work, then here in a day', 'one search finds both, and they come together'); assert.equal(lead(v, 1, 'Brass Tacks asks'), '+1.5h of work, then here at once'); assert.equal(lead(v, 0, 'Ordinary search'), '+2h of work, then here in a day'); assert.equal(lead(v, 0, 'Brass Tacks asks'), '+2.5h of work, then here in half a day');
  for (const [a, b] of [['open', 'open'], [ask, 'open'], ['open', ask], [ask, ask]]) { pick(a, b); const now = await one(), was = hoursOf(now); for (const [k, other] of [[0, a === ask ? 'open' : ask], [1, b === ask ? 'open' : ask]]) { const h = (key) => { const t = now.list.items[k].places[0].options.find((o) => o.key === key).lead; return Number(/^\+([\d.]+)h/.exec(t)?.[1] ?? 0); }; if (k === 0) pick(other, b); else pick(a, other); assert.equal(hoursOf(await one()) - was, h(other) - h(k === 0 ? a : b), `${a} ${b} ${k}`); pick(a, b); } } w.close();
});
test('nothing that takes work is “here at once” without saying so', async () => {
  const w = await deck(); await partly(w, { lines: [L(PISTOL, 4)] }); const { app, one } = await page(w); app.itemOpen.add('j1/L1'); const v = await one(), i = v.list.items[0]; assert.match(i.text, /^A weapons dealer · here once the work is done$/); assert.equal(i.places[0].options.find((o) => o.key === 'open').lead, '+2.5h of work, then here at once');
  await w.request('j2', PISTOL, 200); app.jumpTo = 'j2'; await stock(w, { [M]: { [PISTOL.uuid]: 9 } }); const s = (await one()).sources; assert.deepEqual(s.options.filter((o) => o.key !== 'wait').map((o) => o.when), ['0.5h of work, then here at once', '2.5h of work, then here at once']); w.close();
});
test('the GM: a purchase with nothing left to say or do is a line; one he can still take back opens', async () => {
  const w = await deck(); await partly(w, { npc: { handoff: 'collection' }, lines: [L(PISTOL, 2), L(TOOL)], total: 400 }); await lockUnits(w, [['L1', 2, OPEN], ['L2', 1, OPEN]], { handoff: 'collection', rate: null }); await payAll(w); await bring(w, [['L1', 2]]); const g = await page(w, 'gm', 'gm'), flat = async () => Object.fromEntries((await g.one()).list.buys.map((b) => [b.goods, b.flat])); assert.deepEqual(await flat(), { '2 × Heavy Pistol': true, 'Tech Tool': false }); await w.gm.executor.gmUndo(buy(w, 'open_gear').id); await w.settle(); await run(w); assert.equal((await flat())['Tech Tool'], true, 'taken back: said on the line'); assert.equal(job(w).state, 'settling'); w.close();
});
test('a drag: the item in it, and nothing else', () => {
  const ev = (d) => ({ dataTransfer: { getData: () => (typeof d === 'string' ? d : JSON.stringify(d)) } }); assert.equal(draggedItem(ev({ type: 'Item', uuid: 'Compendium.x.Item.1' })), 'Compendium.x.Item.1'); for (const d of [{ type: 'Actor', uuid: 'Actor.1' }, { type: 'Item' }, 'some words', '']) assert.equal(draggedItem(ev(d)), null); assert.equal(draggedItem({}), null);
});
