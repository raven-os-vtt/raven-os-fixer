/** 0.17.0: merchants live in the shared Contacts (Interface Core). The Contacts here are a stand-in with the same calls and rules. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { world } from './sim/world.mjs';
import { STARTERS } from '../scripts/core/merchants.js';

const TACKS = 'rfxBrassTacks', goods = ['weapon', 'ammo'].flatMap((type) => Array.from({ length: 40 }, (_, i) => ({ uuid: `Compendium.sim.gear.Item.${type}${i}`, name: `${type} ${i}`, type, price: [20, 50, 100, 500][i % 4] })));
/** One store for everyone; what a user may read is asked per user, as Interface Core does. */
function phones() {
  const P = { people: {}, knows: {}, rings: [], n: 0, actions: [], said: [] }, clean = (l) => (l ?? []).map((x) => (typeof x === 'string' ? { t: x, quiet: false } : x));
  const api = (c) => { const may = (a) => c.game.user.isGM || c.game.actors.get(a)?.isOwner, gm = () => { if (!c.game.user.isGM) throw new Error('Only a GM can change the cast.'); };
    return { version: 1, characters: () => ['RONIN', 'IVARS', 'ALEX'].map((id) => ({ actor: c.game.actors.get(id) })), knows: (a, p) => !!may(a) && !!P.knows[p]?.has(a), pending: (a) => (may(a) ? P.rings.filter((r) => r.to === a) : []), of: (a) => (may(a) ? Object.keys(P.knows).filter((p) => P.knows[p].has(a)).map((id) => ({ id, word: P.words?.[id] ?? 'Good' })) : []),
      cast: () => (c.game.user.isGM ? Object.entries(P.people).map(([id, person]) => ({ id, person: { ...person } })) : []),
      save: async ({ id = null, ...f }) => { gm(); if (id && !P.people[id]) throw new Error('That person is no longer on the list.'); const key = id ?? `P${++P.n}`; P.people[key] = { retired: false, ...(P.people[key] ?? {}), ...f, labels: clean(f.labels ?? P.people[key]?.labels) }; return key; },
      introduce: async ({ personId, to, how, line = '' }) => { gm(); if (P.people[personId].retired) throw new Error('They are retired. Bring them back first.'); for (const a of to) { if (how === 'quiet') (P.knows[personId] ??= new Set()).add(a); else P.rings.push({ personId, to: a, line }); } P.said.push([how, ...to]); },
      forget: async (p, a) => { gm(); P.knows[p]?.delete(a); P.rings = P.rings.filter((r) => !(r.personId === p && r.to === a)); }, actions: { register: (id, fn) => { P.actions.push(fn); } } }; };
  return { P, api, add: (p, a) => { P.rings = P.rings.filter((r) => !(r.personId === p && r.to === a)); (P.knows[p] ??= new Set()).add(a); } };
}
const setup = async (before = async () => {}) => { const w = await world({ buyer: 20000, fixer: 20000, days: 5, products: goods }); await before(w); const ph = phones(); w.s.contacts = ph.api; const sync = async () => { await w.gm.people.syncPeople(); await w.settle(); }; await sync(); return { w, ...ph, sync, pid: (m) => w.gm.config.setting('people').by[m]?.p }; };
const run = async (w) => { await w.gm.executor.reconcile(); await w.settle(); };
/** Whose shelf this Fixer can open in the window: the page behind "See the shelf" on a card in Contacts. */
const known = async (w, c = w.steven) => { const out = []; for (const m of c.merchants.merchants()) { const x = await c.ui.openFixer({ tab: 'contacts', merchantId: m.id })._prepareContext(); if (x.tab === 'contacts' && x.known.length) out.push(x.known[0].name); } return out; };
/** What stands on top of his own Contacts page: who he is looking for, and the trades. */
const looking = (w) => w.steven.look.lookSection(w.steven.game.actors.get('IVARS'))[0].items;

test('every merchant is on the cast once, with how they talk; a second look adds nobody', async () => {
  const { w, P, sync, pid } = await setup(); assert.equal(Object.keys(P.people).length, STARTERS.length); const p = P.people[pid(TACKS)]; assert.equal(p.name, 'Brass Tacks'); assert.deepEqual(p.labels.map((l) => l.t), ['Merchant', 'Weapons and ammo'].slice(0, 1).concat(p.labels[1].t)); assert.match(p.hello, /serial number/);
  await sync(); await sync(); assert.equal(Object.keys(P.people).length, STARTERS.length); await w.gm.game.settings.set('raven-os-fixer', 'people', {}); await w.settle(); await sync(); assert.equal(Object.keys(P.people).length, STARTERS.length, 'a tie that was lost is found again by name and label'); w.close();
});
test('whom a Fixer knew already comes along without a call', async () => {
  const { w, P } = await setup(async (w) => { await w.gm.merchants.grantContact('IVARS', TACKS); await w.settle(); }); assert.deepEqual(P.said, [['quiet', 'IVARS']]); assert.deepEqual(P.rings, []); assert.deepEqual(await known(w), ['Brass Tacks']); w.close();
});
test('someone he found himself calls him; the shelf opens when he adds the contact, not before; the hours are spent once', async () => {
  const { w, P, add, sync, pid } = await setup(), hours = () => w.bank('IVARS') + 8 * w.daysOf('IVARS'), h = hours(); const m = await w.steven.merchants.lookFor('IVARS', 'weapons', true); await w.settle(); await run(w); await run(w);
  if (w.gm.merchants.contacts().some((c) => c.eta.live?.at)) { await w.wait?.(0); w.s.world.time += 40 * 86400; await w.settle(); await run(w); } await sync(); assert.equal(hours(), h - 8); assert.deepEqual(P.rings.map((r) => [r.to, r.personId, !!r.line]), [['IVARS', pid(m.id), true]]);
  assert.deepEqual(await known(w), []); assert.equal(w.steven.merchants.contacts().filter((c) => c.rings).length, 1); assert.equal(looking(w).filter((x) => x.pinned).length, 0, 'the search itself is over'); await run(w); await run(w); await sync(); assert.equal(P.rings.length, 1, 'called once'); assert.equal(hours(), h - 8);
  add(pid(m.id), 'IVARS'); assert.deepEqual(await known(w), [m.name]); assert.equal(w.steven.merchants.contacts().filter((c) => c.rings).length, 0); w.close();
});
test('a GM introduces a merchant in Contacts: a Fixer can buy there, a player who is no Fixer only knows them', async () => {
  const { w, add, pid, P } = await setup(); add(pid(TACKS), 'IVARS'); add(pid(TACKS), 'RONIN'); assert.deepEqual(await known(w), ['Brass Tacks']); assert.deepEqual(w.peon.merchants.contacts().map((c) => c.actorId), []);
  const l = (await w.gm.merchants.shelf(STARTERS.find((m) => m.id === TACKS))).find((x) => x.type === 'weapon'); await w.request('o1', l); const src = { kind: 'shelf', merchantId: TACKS, week: w.gm.merchants.campaignWeek() }; await w.steven.store.append('fulfil', 'o1', { total: l.price, rev: 0, source: src }); await w.settle(); await run(w); await run(w); assert.notEqual(w.order('o1').state, 'requested', w.order('o1').returned?.reason);
  w.steven.people.joinContacts(() => {}); const act = P.actions.at(-1), card = { id: pid(TACKS) }; assert.deepEqual(act({ person: card, actor: w.steven.game.actors.get('IVARS') }).map((a) => a.label), ['See the shelf']); assert.deepEqual(act({ person: card, actor: w.steven.game.actors.get('RONIN') }), []); assert.deepEqual(act({ person: { id: 'nobody' }, actor: w.steven.game.actors.get('IVARS') }), []); w.close();
});
test('grant and take back in our window reach the phone; strangers again in Contacts takes the grant with it', async () => {
  const { w, P, sync, pid } = await setup(), p = pid(TACKS); await w.gm.merchants.grantContact('IVARS', TACKS); await w.settle(); assert.ok(P.knows[p].has('IVARS')); assert.deepEqual(await known(w), ['Brass Tacks']);
  await w.gm.merchants.grantContact('IVARS', TACKS, false); await w.settle(); assert.ok(!P.knows[p].has('IVARS')); assert.deepEqual(await known(w), []); await w.gm.merchants.grantContact('IVARS', TACKS); await w.settle(); assert.deepEqual(await known(w), ['Brass Tacks']);
  P.knows[p].delete('IVARS'); assert.deepEqual(await known(w), []); await sync(); assert.equal(w.gm.merchants.recorded().some((c) => c.granted), false); await sync(); assert.ok(!P.knows[p].has('IVARS'), 'and it stays that way'); w.close();
});
test('a new name on either side reaches the other', async () => {
  const { w, P, sync, pid } = await setup(); P.people[pid(TACKS)].name = 'Mister Tacks'; await sync(); assert.equal(w.gm.merchants.merchantById(TACKS).name, 'Mister Tacks'); await w.gm.merchants.saveMerchant({ id: TACKS, name: 'Old Tacks' }); await w.settle(); await sync(); assert.equal(P.people[pid(TACKS)].name, 'Old Tacks'); assert.equal(w.gm.merchants.merchantById(TACKS).name, 'Old Tacks'); w.close();
});
test('taken off the cast: the merchant stays, works as before, and is not put back', async () => {
  const { w, P, sync, pid } = await setup(async (w) => { await w.gm.merchants.grantContact('IVARS', TACKS); await w.settle(); }); delete P.people[pid(TACKS)]; P.knows = {}; await sync(); await sync(); assert.equal(Object.keys(P.people).length, STARTERS.length - 1); assert.equal(pid(TACKS), ''); assert.deepEqual(await known(w), ['Brass Tacks']); w.close();
});
test('without Contacts nothing changes, and only the GM in charge writes', async () => {
  const w = await world({ buyer: 20000, fixer: 20000, days: 5, products: goods }); await w.gm.merchants.grantContact('IVARS', TACKS); await w.settle(); assert.equal(await w.gm.people.syncPeople(), false); assert.deepEqual(await known(w), ['Brass Tacks']); const ph = phones(); w.s.contacts = ph.api; const gm2 = await w.join('gm2'); assert.equal(await gm2.people.syncPeople(), false); assert.equal(await w.steven.people.syncPeople(), false); assert.equal(Object.keys(ph.P.people).length, 0); w.close();
});

test('beyond his reach: no search and nobody asks around; from the shelf only with somebody whose word for him is Trusted', async () => {
  const { w, P, add, pid } = await setup(async (w) => { w.s.run('gm', { op: 'updateItems', actor: 'IVARS', updates: [{ _id: 'r', 'system.rank': 2 }] }); await w.settle(); }); add(pid(TACKS), 'IVARS'); let week = w.gm.merchants.campaignWeek(), l; const m = STARTERS.find((x) => x.id === TACKS);
  for (;; week++) { l = (await w.gm.merchants.shelf(m, week)).find((x) => x.type === 'weapon' && x.price === 500); if (l) break; } await w.gm.send({ op: 'world', key: 'time', value: week * 604800 + 60 }); await w.settle();
  const at = (kind) => ({ kind, merchantId: TACKS, week }), send = async (source) => { const o = w.order('o1'); await w.steven.store.append('fulfil', 'o1', { total: 500, rev: o.returns ? w.gm.orders.fulfilRev(o) : 0, source }, w.gm.orders.fulfilRev(o)); await w.settle(); await run(w); await run(w); return w.order('o1'); }, hours = () => 40 - w.bank('IVARS') - 8 * w.daysOf('IVARS');
  await w.request('o1', l); assert.match((await send(undefined)).returned.reason, /Beyond your reach \(100eb an item\)/); assert.match((await send(at('ask'))).returned.reason, /Beyond your reach/); assert.match((await send(at('shelf'))).returned.reason, /Brass Tacks only sells a piece like this to somebody they trust/);
  assert.equal(hours(), 0); P.words = { [pid(TACKS)]: 'Trusted' }; const o = await send(at('shelf')); assert.deepEqual([o.state, hours(), w.eb('IVARS')], ['delivered', 1, 20000]); assert.ok(!JSON.stringify(w.peon.store.visibleOrders()).includes('reach'), 'the buyer hears nothing of it'); w.close();
});
