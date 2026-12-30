/** Deck 0.20: which page belongs to which app, a GM's buttons by what they do, gigs as a queue, and that no action got lost on the way. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { world, RIFLE, KEVLAR } from './sim/world.mjs';
import { placeOf, gmStep, seekStep, gigPart, gigDeck, TONES } from '../scripts/ui/deck-view.js';

const T = (...ids) => ids.map((id) => ({ id, label: id }));
const open = async (c, tab) => { const app = c.ui.openFixer({ tab }), ctx = await app._prepareContext(); return { app, ctx, act: async (name, dataset = {}) => { await app.constructor.DEFAULT_OPTIONS.actions[name].call(app, null, { dataset: { action: name, ...dataset } }); return app._prepareContext(); } }; };
const setup = async (o = {}) => { const w = await world({ buyer: 5000, fixer: 5000, days: 5, handOff: true, ...o }); return w; };
const run = async (w) => { await w.settle(); await w.gm.executor.reconcile(); await w.settle(); };
const words = (list) => list.map((b) => [b.text, b.tone]);

test('one window, four apps: each page has its own heading and only its own tabs', () => {
  const all = T('shop', 'orders', 'desk', 'contacts', 'gigs');
  assert.deepEqual([placeOf('desk', all).title, placeOf('desk', all).tabs.map((t) => t.label)], ['Fixer', ['Desk', 'orders', 'shop']], 'merchants are people in Contacts, and no tab here');
  assert.deepEqual([placeOf('gigs', all).title, placeOf('gigs', all).tabs], ['Gigs', []]);
  const buyer = T('shop', 'orders', 'gigs'); assert.deepEqual([placeOf('shop', buyer).title, placeOf('shop', buyer).tabs.map((t) => t.id)], ['Shop', ['shop', 'orders']], 'without a Fixer in the family the app is the Shop');
  const gm = T('gm', 'gigs', 'merchants'); assert.deepEqual(['gm', 'gigs', 'merchants'].map((t) => placeOf(t, gm, { isGM: true })).map((p) => [p.title, p.tabs.length]), [['Requisitions', 0], ['Gigs', 0], ['Merchants', 0]]);
});

test('a Fixer starts at the Desk, everybody else in the Shop', async () => {
  const w = await setup(); assert.equal((await open(w.steven)).ctx.tab, 'desk'); assert.equal((await open(w.peon)).ctx.tab, 'shop'); assert.equal((await open(w.gm)).ctx.tab, 'gm'); w.close();
});

test('a GM steps in: now is green, price and dealer cyan, waiting amber, taking it back stands apart in red', async () => {
  const w = await setup({ lead: { expensive: 24, veryExpensive: 0, luxury: 0, superLuxury: 0, contact: 0 } }); await w.place('o1'); await run(w);
  const s = await open(w.gm, 'gm'), one = s.ctx.deck.one; assert.equal(one.gm.decide, null, 'nothing waits for the GM');
  assert.deepEqual(words(one.gm.steps), [['It arrives now', 'green'], ["Dealer's price: 500eb…", 'cyan'], ["I'll play the dealer", 'cyan'], ['Delay…', 'amber'], ['Hold this deal', 'amber']]);
  assert.deepEqual(words(one.gm.back), [['Undo everything…', 'red']]); assert.ok([...one.gm.steps, ...one.gm.back].every((b) => b.id === 'o1' && b.tip));
  // When the deal waits for the GM, the step that lets it go on is the one yellow button.
  w.close();
  const v = { id: 'x', can: {}, deal: { first: [], rest: [{ action: 'move', go: 'say', text: 'Say' }, { action: 'move', go: 'hand', text: 'Hand it over' }, { action: 'move', go: 'shit', text: 'Start shit…' }] } };
  assert.deepEqual([gmStep(v, true).decide.text, words(gmStep(v, true).steps), words(gmStep(v, true).back)], ['Hand it over', [['Say', 'cyan']], [['Start shit…', 'red']]]); assert.equal(gmStep(v).decide, null);
});

test('a GM has every button, also for a deal that is not on the track', () => {
  const can = { approve: true, reject: true, arrive: true, delay: true, letgo: true, stop: true, calloff: true, resolve: true, review: true, ack: true, close: true }, v = { id: 'x', can, keepText: 'Hold this deal', hand: { stand: [{ side: 'npc', text: 'Hand Off as Rourke' }] } };
  const g = gmStep(v), got = [...g.steps, ...g.back].map((b) => b.action).sort(); assert.deepEqual(got, ['ack', 'approve', 'arrive', 'calloff', 'closeOrder', 'delay', 'keep', 'letgo', 'reject', 'resolve', 'review', 'stand', 'stop'].sort());
  assert.ok(gmStep({ ...v, can: { withdraw: true } }).steps.some((b) => b.action === 'withdraw')); assert.deepEqual(gmStep({ ...v, panel: {} }).steps.map((b) => b.action), ['approve'], 'while a recovery panel is open, only what is not part of it');
  assert.ok([...g.steps, ...g.back].every((b) => Object.values(TONES).includes(b.tone)));
  assert.deepEqual([...seekStep({ ready: true, others: [1] }).steps, ...seekStep({ ready: true, others: [1] }).back].map((b) => b.how), ['now', 'other', 'later', 'none']); assert.equal(seekStep({ ready: false, others: [] }).any, false);
});

test('gigs: offers, active and history; the gig in view is followed, and a gone one leaves nothing picked', () => {
  const g = (id, more = {}) => ({ id, title: id, client: 'c', pay: '1eb', label: 'Offered', cls: '', in: [], can: { in: true }, calls: true, said: null, done: false, ...more });
  assert.deepEqual([gigPart(g('a')), gigPart(g('a', { said: 'in', calls: false, can: {} })), gigPart(g('a', { said: 'out', calls: false })), gigPart(g('a', { done: true, calls: false })), gigPart(g('a', { calls: false, in: [1] }), true), gigPart(g('a', { calls: false }), true)], ['offers', 'active', 'offers', 'history', 'active', 'offers']);
  const at = { part: null, sel: null, lost: false }; let d = gigDeck([g('a'), g('b')], at); assert.deepEqual([d.part, d.one.id, d.seg.map((s) => s.n)], ['offers', 'a', [2, 0, 0]]);
  d = gigDeck([g('a', { said: 'in', calls: false, can: {} }), g('b')], at); assert.deepEqual([d.part, d.one.id], ['active', 'a'], 'accepted: followed to Active');
  d = gigDeck([g('b')], at); assert.equal(d.one, null); assert.match(d.pick, /not on a job|no longer here/); d = gigDeck([g('b')], at, { jump: 'b' }); assert.deepEqual([d.part, d.one.id], ['offers', 'b']);
  assert.equal(gigDeck([g('a', { tryIt: { text: 'Haggle' } })], { part: null, sel: null, lost: false }).one.private, true);
});

test('Deck Shop: a pick brings the item to the front, the way back keeps the search and the kind, an order lands on My orders', async () => {
  const w = await setup(), s = await open(w.peon, 'shop'); s.app.search = 'kev'; s.app.type = 'armor'; let c = await s.act('pick', { uuid: KEVLAR.uuid }); assert.deepEqual([c.shopOpen, c.detail.name, c.detail.kind, c.place.open], [true, 'Kevlar', c.rows[0].type, true]);
  c = await s.act('deckBack'); assert.deepEqual([c.shopOpen, c.search, s.app.type, c.rows.find((r) => r.sel)?.name], [false, 'kev', 'armor', 'Kevlar']);
  c = await s.act('pick', { uuid: KEVLAR.uuid }); await s.act('route', { route: c.detail.routes[0].id }); await s.app.constructor.DEFAULT_OPTIONS.actions.request.call(s.app, null, { dataset: {} }); c = await s.app._prepareContext(); assert.deepEqual([c.tab, c.deck.one.name, c.place.title], ['orders', 'Kevlar', 'Shop']);
  c = await s.act('view', { tab: 'shop' }); assert.deepEqual([c.shopOpen, c.search], [false, 'kev'], 'back in the Shop: the list, as it was'); w.close();
});

/** What the window could do before 0.28.0 as well (looking for a contact moved to the phone's Contacts page). */
const ALWAYS = Object.freeze(['accept', 'ack', 'approve', 'arrive', 'callOffGo', 'calloff', 'cancel', 'clearDone', 'closeOrder', 'decline', 'delay', 'fold', 'fulfil', 'gigAdd', 'gigEdit', 'gigHaggle', 'gigIn', 'gigNew', 'gigOut', 'gigPay', 'gigSet', 'gigShare', 'gigSplit', 'give', 'grant', 'haggle', 'handover', 'hoursHelp', 'jobRate', 'keep', 'letgo', 'lock', 'meet', 'merchantEdit', 'merchantRetire', 'newOrder', 'npcOffer', 'openItem', 'panelGo', 'panelMode', 'panelShut', 'pick', 'qty', 'rate', 'receive', 'refuse', 'reject', 'reprice', 'request', 'resolve', 'review', 'route', 'showDone', 'stand', 'stock', 'stockAdd', 'stockReset', 'stop', 'take', 'times', 'view', 'way', 'withdraw']);
test('nothing got lost with the old pages: every action is on a page, and every action on a page is one the window knows', async () => {
  const w = await setup(), known = new Set(Object.keys(w.gm.ui.openFixer().constructor.DEFAULT_OPTIONS.actions)); w.close();
  const rd = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'), dir = (d) => readdirSync(new URL(`../${d}`, import.meta.url), { recursive: true }).map((f) => `${d}/${String(f).replaceAll('\\', '/')}`);
  const pages = dir('templates').filter((f) => f.endsWith('.hbs')).map(rd).join('\n'), code = dir('scripts/ui').filter((f) => f.endsWith('.js')).map(rd).join('\n'), on = new Set([...pages.matchAll(/data-action="([a-zA-Z]+)"/g)].map((m) => m[1]));
  assert.deepEqual(ALWAYS.filter((a) => !on.has(a) && !new RegExp(`(B|tool)\\('${a}'|action: '${a}'`).test(code)), []);
  assert.deepEqual([...on].filter((a) => !known.has(a)), []); assert.deepEqual(ALWAYS.filter((a) => !known.has(a)), []);
});
