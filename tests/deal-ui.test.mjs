/** The deal track as each person reads and clicks it (0.13.0): the real window code, without a screen. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { world, RIFLE, KEVLAR, MOD } from './sim/world.mjs';
import { snapshot, pingFor } from '../scripts/core/pings.js';

const setup = (o = {}) => world({ buyer: 5000, fixer: 5000, days: 5, handOff: true, ...o });
const run = async (w) => { await w.settle(); await w.gm.executor.reconcile(); await w.settle(); };
const open = async (c, tab) => { const app = c.ui.openFixer({ tab }), ctx = await app._prepareContext(); return { app, ctx, act: async (name, dataset) => { await app.constructor.DEFAULT_OPTIONS.actions[name].call(app, null, { dataset: { action: name, ...dataset } }); return app.status; } }; };
const find = (ctx, id) => [...(ctx.mine ?? []), ...Object.values(ctx.desk ?? {}).flatMap((x) => (Array.isArray(x) ? x : [])), ...(ctx.queue ?? []), ...(ctx.hands ?? []), ...(ctx.way ?? []), ...(ctx.all ?? [])].find((o) => o?.id === id);
const see = async (w, who, id) => { const [c, tab] = { fixer: [w.steven, 'desk'], buyer: [w.peon, 'orders'], gm: [w.gm, 'gm'] }[who]; const v = find((await open(c, tab)).ctx, id); return v && { label: v.label, note: v.note, texts: [...(v.deal?.first ?? []), ...(v.deal?.rest ?? [])].map((b) => b.text), steps: (v.steps ?? []).map((s) => `${s.label}${s.at ? `:${s.at}` : ''}`) }; };
const click = async (w, who, name, data) => { const [c, tab] = { fixer: [w.steven, 'desk'], buyer: [w.peon, 'orders'], gm: [w.gm, 'gm'] }[who]; const s = await (await open(c, tab)).act(name, data); await run(w); return s; };
const names = { fixer: 'Ivars', buyer: 'Ronin' }, eb = (n) => `${n}eb`;
const eye = (w, userId) => { let was = new Map(); const look = () => { const c = { peon: w.peon, steven: w.steven, gm: w.gm }[userId], out = [], next = new Map(); for (const o of c.store.visibleOrders()) { const p = pingFor(was.get(o.id) ?? null, o, { userId, isGM: userId === 'gm', who: o.npc ? { ...names, buyer: o.npc.name } : names, eb }); if (p) out.push(`${p.kind}: ${p.text}`); next.set(o.id, snapshot(o)); } was = next; return out; }; look(); return look; };

const post = async (w, npc = {}) => { await w.gm.store.append('npcoffer', 'n1', { fixerActorId: 'IVARS', fixerUserId: 'steven', routeId: 'fixer:IVARS', line: { uuid: RIFLE.uuid, name: RIFLE.name, img: '', type: RIFLE.type, unitPrice: 500, qty: 1, unitSize: 1 }, total: 600, live: true, npc: { name: 'Rourke', handoff: 'collection', bonus: 0, notes: '', play: false, ...npc } }); await w.settle(); await click(w, 'fixer', 'take', { id: 'n1' }); await click(w, 'fixer', 'handover', { id: 'n1', handoff: 'collection' }); };

test('a deal between two players, read and clicked from all three chairs', async () => {
  const w = await setup(); await w.request('o1'); const P = eye(w, 'peon'), S = eye(w, 'steven'), G = eye(w, 'gm'), all = () => [P(), S(), G()], v = (who) => see(w, who, 'o1');
  assert.deepEqual((await v('buyer')).steps, ['Ordered:done', 'Negotiation:now', 'Sourcing', 'The dealer', "Order's ready", 'Paid']);
  assert.match(await click(w, 'fixer', 'fulfil', { id: 'o1' }), /^Sourcing Assault Rifle for Ronin at 500eb/);
  let f = await v('fixer'), b = await v('buyer'), g = await v('gm'); assert.deepEqual(f.steps, ['Ordered:done', 'Negotiation:done', 'Sourcing:done', 'The dealer:now', "Order's ready", 'Paid']);
  assert.equal(f.label, 'The dealer is waiting'); assert.match(f.note, /They want 500eb, out of your own pocket\. Ronin pays you 500eb\./); assert.deepEqual(f.texts, ['Pay the dealer 500eb', 'Ask Ronin for more…', 'Walk away…']);
  assert.deepEqual([b.label, b.texts], ['Found it', ['I want out…']]); assert.doesNotMatch(b.note, /eb/); assert.deepEqual(g.texts, ["Dealer's price: 500eb…", "I'll play the dealer", 'Undo everything…']);
  assert.deepEqual(all(), [[], ['found: The dealer has Assault Rifle: 500eb.'], []]);
  await click(w, 'fixer', 'buy', { id: 'o1' }); f = await v('fixer'); b = await v('buyer'); assert.deepEqual(f.texts, ["Order's ready: it's on me", 'Ask Ronin for more…', 'End this deal…']); assert.match(f.note, /marked “for Ronin”/); assert.deepEqual([b.label, b.texts], ['Ivars has it', ['I want out…']]);
  await click(w, 'fixer', 'give', { id: 'o1' }); b = await v('buyer'); assert.deepEqual([b.label, b.texts, b.note], ['Ready for you', ['Pay 500eb', 'I want out…'], "Ivars is carrying it. Pay, and it's yours."]); assert.deepEqual((await v('fixer')).texts, ['End this deal…'], 'he cannot take her money');
  assert.deepEqual(all(), [['ready: Assault Rifle is ready: 500eb.'], [], []]);
  assert.match(await click(w, 'buyer', 'receive', { id: 'o1' }), /^500eb for Assault Rifle\. Done\.$/); assert.deepEqual([(await v('buyer')).label, w.eb('RONIN'), w.eb('IVARS')], ['Done', 4500, 5000]); assert.match((await v('buyer')).note, /Ronin paid 500eb/); w.close();
});
test('left in the stash: both read where it is, she pays, it stays', async () => {
  const w = await setup(); await w.place('o1'); await run(w); await click(w, 'fixer', 'buy', { id: 'o1' }); const i = w.A('IVARS').items.find((x) => x.flags?.[MOD]?.hold); w.s.run('gm', { op: 'createItems', actor: 'STASH', items: [i] }); w.s.run('gm', { op: 'deleteItem', actor: 'IVARS', id: i._id }); await run(w);
  const f = await see(w, 'fixer', 'o1'); assert.equal(f.label, 'In the stash'); assert.equal(f.texts[0], "Order's ready: it's in The Last Haiku"); await click(w, 'fixer', 'give', { id: 'o1' }); assert.match((await see(w, 'buyer', 'o1')).note, /in The Last Haiku\. Pay to close it; it stays there for you/); await click(w, 'buyer', 'receive', { id: 'o1' }); assert.match((await see(w, 'buyer', 'o1')).note, /is in The Last Haiku\./); w.close();
});
test('she wants out: he is told what it costs him, and can say no', async () => {
  const w = await setup(), S = eye(w, 'steven'), P = eye(w, 'peon'); await w.place('o1'); await run(w); await click(w, 'fixer', 'buy', { id: 'o1' }); S(); P(); await w.peon.store.appendNext('out', 'o1', { say: 'yes', side: 'customer', attempt: 0 }); await run(w);
  assert.deepEqual(S(), ['out: Ronin wants to end the deal over Assault Rifle.']); let f = await see(w, 'fixer', 'o1'); assert.match(f.note, /Ronin wants out\..*the goods are yours to keep/); assert.ok(f.texts.includes('End the deal')); assert.match((await see(w, 'buyer', 'o1')).note, /Waiting for Ivars to agree/);
  assert.match(await click(w, 'fixer', 'outNo', { id: 'o1' }), /deal's on/); assert.ok(!(await see(w, 'fixer', 'o1')).texts.includes('End the deal')); await w.peon.store.appendNext('out', 'o1', { say: 'yes', side: 'customer', attempt: 0 }); await w.steven.store.appendNext('out', 'o1', { say: 'yes', side: 'fixer', attempt: 0 }); await run(w); await run(w);
  assert.equal(w.order('o1').state, 'ended'); assert.match((await see(w, 'fixer', 'o1')).note, /called it off together\. What you bought stays with you\./); assert.match((await see(w, 'buyer', 'o1')).note, /You paid nothing/); assert.deepEqual([w.eb('RONIN'), w.eb('IVARS')], [5000, 4500]); w.close();
});
test('NPC client, the GM plays dealer and client', async () => {
  const w = await setup(), S = eye(w, 'steven'), G = eye(w, 'gm'), v = (who) => see(w, who, 'n1'); await post(w, { play: true }); S(); G();
  let f = await v('fixer'); assert.deepEqual(f.texts, ['Pay the dealer 500eb', 'Walk away…']); assert.deepEqual(f.steps.at(-1), 'The client'); await click(w, 'gm', 'dealer', { id: 'n1' }); await click(w, 'fixer', 'buy', { id: 'n1' });
  assert.equal(w.eb('IVARS'), 5000, 'the dealer has not decided'); let g = await v('gm'); assert.match(g.note, /You are the dealer\. Ivars puts 500eb on the table/); assert.deepEqual(g.texts.slice(0, 4), ['Hand it over', 'Say something…', 'Start shit…', 'Call it off…']); assert.deepEqual(G(), ['handoff: You are the dealer: Ivars is here for Assault Rifle.']);
  await w.gm.executor.gmMove('n1', 'say', 'You alone?'); await run(w); assert.equal((await v('fixer')).note, '“You alone?”'); assert.deepEqual(S(), ['said: “You alone?”']); await click(w, 'gm', 'move', { id: 'n1', go: 'hand' }); assert.deepEqual(S(), ['accepted: The dealer hands you Assault Rifle.']); assert.equal(w.eb('IVARS'), 4500);
  g = await v('gm'); assert.ok(!g.texts.some((t) => /play Rourke/.test(t))); assert.match(g.note, /You answer for Rourke when they meet/); await click(w, 'fixer', 'give', { id: 'n1' }); g = await v('gm'); assert.match(g.note, /You are Rourke\. Ivars is standing there with your Assault Rifle and asks 600eb for the goods\./); assert.deepEqual(g.texts.slice(0, 5), ['Pay 600eb and take it', 'Pay less…', 'Say something…', 'Start shit…', 'Walk away…']); assert.doesNotMatch(JSON.stringify(await v('fixer')), /\bGM\b/);
  await click(w, 'gm', 'stand', { id: 'n1', side: 'npc' }); assert.deepEqual([(await v('fixer')).label, w.eb('IVARS')], ['Done', 5100]); w.close();
});
for (const [how, go, end] of [['pays', null, ['delivered', 5100, /Rourke paid 600eb/]], ['gets away with it', 'rob', ['ended', 4500, /got away with the goods\. No money\. “Thanks”/]], ['walks', 'off', ['ended', 4500, /walked away without buying.*stays with you/]]]) test(`every client is the GM's: ${how}`, async () => {
  const w = await setup(), G = eye(w, 'gm'); await post(w); await click(w, 'fixer', 'buy', { id: 'n1' }); await click(w, 'fixer', 'give', { id: 'n1' });
  assert.deepEqual(G(), ["handoff: Ivars is at Rourke's door with Assault Rifle and asks 600eb. Rourke's side is yours."]); assert.equal((await see(w, 'gm', 'n1')).texts[0], 'Pay 600eb and take it');
  if (go) { await w.gm.executor.gmMove('n1', go, 'Thanks'); await run(w); } else await click(w, 'gm', 'stand', { id: 'n1', side: 'npc' }); await run(w); assert.deepEqual([w.order('n1').state, w.eb('IVARS')], end.slice(0, 2)); assert.match((await see(w, 'fixer', 'n1')).note, end[2]); w.close();
});
test('nobody is paid by going there: the client has to answer', async () => { const w = await setup(); await post(w); await click(w, 'fixer', 'buy', { id: 'n1' }); await click(w, 'fixer', 'give', { id: 'n1' }); await run(w); await run(w); assert.deepEqual([w.order('n1').state, w.eb('IVARS')], ['settling', 4500]); const f = await see(w, 'fixer', 'n1'); assert.match(f.note, /You are there and ask 600eb for the goods\. Rourke looks it over\./); assert.deepEqual(f.texts, []); w.close(); });
test('the reset reads the same to everyone it concerned', async () => {
  const w = await setup(), P = eye(w, 'peon'); await w.place('o1'); await run(w); await click(w, 'fixer', 'buy', { id: 'o1' }); await click(w, 'fixer', 'give', { id: 'o1' }); await click(w, 'buyer', 'receive', { id: 'o1' }); P(); await w.gm.executor.gmUndo('o1'); await run(w); await run(w);
  assert.deepEqual([w.order('o1').state, w.eb('RONIN'), w.eb('IVARS'), w.bank('IVARS') + 8 * w.daysOf('IVARS')], ['refunded', 5000, 5000, 40]); assert.deepEqual(P(), ['off: Assault Rifle: the GM took the whole deal back.']); const b = await see(w, 'buyer', 'o1'); assert.equal(b.label, 'Reset by the GM'); assert.match(b.note, /\+500eb/); const f = await see(w, 'fixer', 'o1'); assert.match(f.note, /whole deal back\. \+4\.5h of work\.$/, 'he paid 500 and got 500: no eurobucks to mention'); w.close();
});
test('no old Hand Off strip on the track, and no track on an order that never got anywhere', async () => {
  const w = await setup(); await w.place('o1'); await run(w); for (const [c, tab] of [[w.steven, 'desk'], [w.peon, 'orders'], [w.gm, 'gm']]) assert.equal(find((await open(c, tab)).ctx, 'o1').hand, null);
  await w.request('o2'); await w.peon.store.append('cancel', 'o2', {}); await w.settle(); assert.deepEqual((await see(w, 'buyer', 'o2')).steps, []); w.close();
});
test('every button of a deal says what it does, and a line comes from whoever says it', async () => {
  const w = await setup(), S = eye(w, 'steven'); const views = async (id) => { const out = []; for (const [c, tab] of [[w.steven, 'desk'], [w.peon, 'orders'], [w.gm, 'gm']]) { const v = find((await open(c, tab)).ctx, id); if (v?.deal) out.push(...v.deal.first, ...v.deal.rest); if (v) assert.ok((v.steps ?? []).every((x) => x.tip)); } return out; }; const all = [];
  await w.place('o1'); await run(w); all.push(...await views('o1')); await click(w, 'fixer', 'buy', { id: 'o1' }); all.push(...await views('o1')); await click(w, 'fixer', 'give', { id: 'o1' }); all.push(...await views('o1'));
  await post(w); all.push(...await views('n1')); await click(w, 'gm', 'dealer', { id: 'n1' }); await click(w, 'fixer', 'buy', { id: 'n1' }); all.push(...await views('n1')); await click(w, 'gm', 'move', { id: 'n1', go: 'hand' }); await click(w, 'fixer', 'give', { id: 'n1' }); all.push(...await views('n1')); await w.gm.executor.gmBid('n1', 100, ''); await w.settle(); all.push(...await views('n1'));
  assert.deepEqual(all.filter((b) => !b.tip).map((b) => b.text), []); assert.equal(all.find((b) => b.action === 'asks').kind, 'amber'); S();
  const was = new Map(w.steven.store.visibleOrders().map((o) => [o.id, snapshot(o)])); await w.gm.executor.gmMove('n1', 'say', 'You alone?'); await run(w); const o = w.steven.store.visibleOrders().find((x) => x.id === 'n1'); assert.equal(pingFor(was.get('n1'), o, { userId: 'steven', isGM: false, who: { fixer: 'Ivars', buyer: 'Rourke' }, eb }).from, 'Rourke'); w.close();
});

test('start shit at the client: nothing moves until the GM says how it ended; each ending says so', async () => {
  for (const [go, state, eb, mine, text] of [['stand', 'delivered', 5100, 0, /Rourke paid 600eb/], ['rob', 'ended', 4500, 0, /got away with the goods\. No money\. “Fast car\.”/], ['off', 'ended', 4500, 1, /stays with you/], ['gone', 'ended', 4500, 0, /The goods are gone\. Nobody paid\. “Fast car\.”/]]) {
    const w = await setup(), S = eye(w, 'steven'), v = (who) => see(w, who, 'n1'), has = () => w.A('IVARS').items.filter((i) => i.name.startsWith(RIFLE.name)).length; await post(w, { play: true }); await click(w, 'fixer', 'buy', { id: 'n1' }); await click(w, 'fixer', 'give', { id: 'n1' }); S();
    await assert.rejects(w.gm.executor.gmMove('n1', 'gone'), /passed/); await w.gm.executor.gmMove('n1', 'shit', 'Drugs are mine now.'); await run(w); await run(w); assert.deepEqual([w.order('n1').state, w.eb('IVARS'), has()], ['settling', 4500, 1]);
    const f = await v('fixer'), g = await v('gm'); assert.equal(f.label, "It's going sideways"); assert.match(f.note, /“Drugs are mine now\.” It's going sideways with Rourke\. Nothing has been taken/); assert.deepEqual(f.texts, []); assert.deepEqual(S(), ['shit: “Drugs are mine now.”']); assert.doesNotMatch(JSON.stringify(f), /\bGM\b/);
    assert.deepEqual(g.texts, ['They pay 600eb after all', 'They got away with it…', 'Ivars keeps the goods, no deal…', 'The goods are gone…', 'Say something…', 'Undo everything…']); await assert.rejects(w.gm.executor.gmMove('n1', 'shit'), /sideways already/); await w.gm.executor.gmMove('n1', 'say', 'Last chance.'); await run(w); assert.deepEqual([S(), (await v('fixer')).label, w.steven.store.visibleOrders()[0].talk.map((t) => t.note)], [['said: “Last chance.”'], "It's going sideways", ['Drugs are mine now.', 'Last chance.']]);
    if (go === 'stand') await click(w, 'gm', 'stand', { id: 'n1', side: 'npc' }); else await w.gm.executor.gmMove('n1', go, 'Fast car.'); await run(w); await run(w); assert.deepEqual([w.order('n1').state, w.eb('IVARS'), has()], [state, eb, mine], go); assert.match((await v('fixer')).note, text);
    await w.gm.executor.gmUndo('n1'); await run(w); await run(w); assert.deepEqual([w.order('n1').state, w.eb('IVARS'), has(), w.bank('IVARS') + 8 * w.daysOf('IVARS')], ['refunded', 5000, 0, 40], `${go}: taken back`); w.close();
  }
});
test('start shit at the dealer: he can even walk off with it, and the buyer hears nothing of it', async () => {
  for (const [go, state, eb, mine] of [['hand', 'settling', 4500, 1], ['rob', 'ended', 4500, 0], ['off', 'ended', 5000, 0], ['take', 'settling', 5000, 1]]) {
    const w = await setup(), has = () => w.A('IVARS').items.filter((i) => i.name.startsWith(RIFLE.name)).length; await w.place('o1'); await run(w); await w.gm.executor.gmDealer('o1', true); await run(w); await assert.rejects(w.gm.executor.gmMove('o1', 'shit'), /passed/, 'not before he is there with the money'); await click(w, 'fixer', 'buy', { id: 'o1' }); const P = eye(w, 'peon');
    await w.gm.executor.gmMove('o1', 'shit', 'You a cop?'); await run(w); const b = await see(w, 'buyer', 'o1'); assert.equal(b.label, 'With the dealer'); assert.doesNotMatch(JSON.stringify(w.peon.store.visibleOrders()), /cop|Bang|"took":[^f]/); assert.deepEqual((await see(w, 'fixer', 'o1')).texts, []); await w.peon.store.appendNext('out', 'o1', { say: 'yes', side: 'customer', attempt: 0 }); await run(w); assert.equal(w.order('o1').state, 'settling'); await w.peon.store.appendNext('out', 'o1', { say: 'back', side: 'customer', attempt: 0 }); await run(w); assert.deepEqual(P(), []);
    assert.deepEqual((await see(w, 'gm', 'o1')).texts, ['They hand it over after all', 'The dealer keeps the 500eb…', 'Ivars takes it without paying…', 'No deal, nobody paid…', 'Say something…', 'Undo everything…']); await w.gm.executor.gmMove('o1', go, 'Bang.'); await run(w); await run(w); assert.deepEqual([w.order('o1').state, w.eb('IVARS'), has()], [state, eb, mine], go);
    if (state === 'settling') { assert.equal(w.order('o1').trouble, null); await click(w, 'fixer', 'give', { id: 'o1' }); await click(w, 'buyer', 'receive', { id: 'o1' }); await run(w); assert.deepEqual([w.order('o1').state, w.eb('IVARS'), w.eb('RONIN')], ['delivered', eb + 500, 4500]); }
    await w.gm.executor.gmUndo('o1'); await run(w); await run(w); assert.deepEqual([w.order('o1').state, w.eb('IVARS'), w.eb('RONIN'), has()], ['refunded', 5000, 5000, 0], `${go}: taken back`); w.close();
  }
});
