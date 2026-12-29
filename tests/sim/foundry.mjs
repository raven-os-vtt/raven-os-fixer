/**
 * tests/sim/foundry.mjs — a small stand-in for a Foundry 13 server with several connected clients.
 *
 * It runs the module's REAL adapter code (scripts/foundry/*.js), once per client, each with its own `game`,
 * its own copy of the world and its own network delay. The server behaves the way our code relies on (tested on
 * Foundry 13.351, docs/FIXER_DESIGN.md section 1): one operation at a time, a second document with an id that exists is refused,
 * stamps are the server's, every client hears about every change in the same order, and a client's own request
 * answers only after everything the server did before it has arrived.
 * Time is simulated too (clock.mjs), for the server, the network and the module's own `Date.now()`.
 * It is a simulation. It proves the logic and the races we can think of, not Foundry itself.
 */
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { SimClock } from './clock.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const GLOBALS = ['game', 'foundry', 'CONST', 'Hooks', 'Actor', 'Item', 'JournalEntry', 'JournalEntryPage', 'Folder', 'fromUuid', 'console', 'setTimeout', 'clearTimeout', 'Date'];
const clone = (x) => (x === undefined ? undefined : structuredClone(x));
const plain = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const merge = (t, s) => { for (const [k, v] of Object.entries(s)) { if (plain(v) && plain(t[k])) merge(t[k], v); else t[k] = clone(v); } return t; };
function applyChanges(doc, changes) {
  for (const [path, value] of Object.entries(changes)) {
    if (path === '_id') continue;
    const keys = path.split('.'); let at = doc;
    for (const k of keys.slice(0, -1)) at = (plain(at[k]) ? at[k] : (at[k] = {}));
    const last = keys.at(-1);
    if (plain(value) && plain(at[last])) merge(at[last], value); else at[last] = clone(value);
  }
}
class DocMap extends Map {
  *[Symbol.iterator]() { yield* this.values(); }
  filter(f) { return [...this.values()].filter(f); } some(f) { return [...this.values()].some(f); } find(f) { return [...this.values()].find(f); }
  map(f) { return [...this.values()].map(f); } get contents() { return [...this.values()]; }
}
let seq = 0;
const newId = () => `id${String(++seq).padStart(14, '0')}`;

export class Server {
  constructor({ skew = 5000, products = [] } = {}) {
    this.clock = new SimClock(); this.skew = skew; this.clients = []; this.products = products; this.log = []; this.refused = 0;
    this.world = { actors: {}, journals: {}, folders: {}, settings: {}, crew: {}, combats: [], users: {}, registry: null };
  }
  now() { return this.clock.now() + this.skew; }
  /** One operation, start to finish; then everyone is told, in the same order. */
  run(user, op) {
    const events = this.#exec(user, op);
    this.log.push({ user, ...op });
    for (const c of this.clients) c._receive(events);
  }
  #exec(user, op) {
    const w = this.world, u = w.users[user], t = this.now();
    const stamp = (d, created) => { d._stats = { ...(d._stats ?? {}), ...(created ? { createdTime: t } : {}), modifiedTime: t, lastModifiedBy: user }; };
    switch (op.op) {
      case 'createJournal': case 'createFolder': {
        if (!u.isGM) throw new Error(`User ${u.name} lacks permission to create`);
        const coll = op.op === 'createJournal' ? w.journals : w.folders, id = op.data._id ?? newId();
        if (coll[id]) throw new Error(`Document with _id ${id} already exists`);
        const d = clone({ ...op.data, _id: id }); if (coll === w.journals) d.pages = {}; stamp(d, true); coll[id] = d;
        return [{ e: op.op, d: clone(d) }];
      }
      case 'createPage': {
        const j = w.journals[op.parent]; if (!j) throw new Error('No such journal');
        if (!u.isGM && j.ownership?.[user] !== 3) throw new Error('lacks permission');
        const id = op.data._id ?? newId();
        if (j.pages[id]) { this.refused++; throw new Error(`JournalEntryPage with _id ${id} already exists`); }
        const d = clone({ ...op.data, _id: id }); stamp(d, true); j.pages[id] = d;
        return [{ e: 'page', parent: op.parent, d: clone(d) }];
      }
      case 'updatePage': {
        const j = w.journals[op.parent], d = j?.pages[op.id]; if (!d) throw new Error(`JournalEntryPage ${op.id} does not exist`);
        if (!u.isGM && j.ownership?.[user] !== 3) throw new Error('lacks permission');
        applyChanges(d, op.changes); stamp(d, false);
        return [{ e: 'pageUpdate', parent: op.parent, id: op.id, changes: clone(op.changes), stats: clone(d._stats) }];
      }
      case 'deletePage': {
        const j = w.journals[op.parent]; if (!j?.pages[op.id]) throw new Error(`JournalEntryPage ${op.id} does not exist`);
        if (!u.isGM && j.ownership?.[user] !== 3) throw new Error('lacks permission');
        delete j.pages[op.id]; return [{ e: 'pageDelete', parent: op.parent, id: op.id }];
      }
      case 'updateJournal': { if (!u.isGM) throw new Error('lacks permission'); const j = w.journals[op.id]; applyChanges(j, op.changes); stamp(j, false); return [{ e: 'journalUpdate', id: op.id, changes: { ...clone(op.changes), _stats: clone(j._stats) } }]; }
      case 'updateActors': {
        for (const up of op.updates) { const a = w.actors[up._id]; if (!a) throw new Error(`Actor ${up._id} does not exist`); if (!u.isGM && a.ownership?.[user] !== 3) throw new Error('lacks permission'); }
        for (const up of op.updates) applyChanges(w.actors[up._id], up);
        return op.updates.map((up) => ({ e: 'actor', id: up._id, changes: clone(up) }));
      }
      case 'createItems': {
        const a = w.actors[op.actor]; if (!a) throw new Error('Actor does not exist');
        if (op.keepId) for (const i of op.items) if (i._id && a.items.some((x) => x._id === i._id)) throw new Error(`Item with _id ${i._id} already exists`);
        const made = op.items.map((i) => ({ ...clone(i), _id: op.keepId && i._id ? i._id : newId() })); a.items.push(...clone(made));
        return [{ e: 'items', id: op.actor, items: made }];
      }
      case 'updateItems': { const a = w.actors[op.actor]; for (const up of op.updates) { const i = a.items.find((x) => x._id === up._id); if (!i) throw new Error('Item does not exist'); applyChanges(i, up); } return [{ e: 'itemsUpdate', actor: op.actor, updates: clone(op.updates) }]; }
      case 'deleteItems': { const a = w.actors[op.actor]; for (const id of op.ids) if (!a.items.some((x) => x._id === id)) throw new Error('Item does not exist'); a.items = a.items.filter((i) => !op.ids.includes(i._id)); return op.ids.map((id) => ({ e: 'itemDelete', actor: op.actor, id })); }
      case 'deleteItem': { const a = w.actors[op.actor]; a.items = a.items.filter((i) => i._id !== op.id); return [{ e: 'itemDelete', actor: op.actor, id: op.id }]; }
      case 'deleteActor': delete w.actors[op.id]; return [{ e: 'actorDelete', id: op.id }];
      case 'crewUse': { // Pneuma Crew Tools 2.0.7 `downtime.use`: whole days; refuses a short balance and a reserved Medtech day
        const c = w.crew[op.actor]; if (!c) throw new Error("A GM must open Downtime once to prepare this character's Journal.");
        const bal = c.events.reduce((n, e) => n + (e.kind === 'award' ? e.days : -e.days), 0);
        const reserved = c.activities.some((a) => a.kind === 'medicalDay' && a.status === 'active' && a.details?.hours) ? 1 : 0;
        if (reserved && op.days > bal - reserved) throw new Error('One downtime day is reserved for the Medtech work list. Finish that workday first.');
        if (op.days > bal) throw new Error('Not enough unspent downtime days.');
        c.events.push({ id: newId(), actorId: op.actor, kind: op.kind, days: op.days, reason: op.reason });
        return [{ e: 'crew', id: op.actor, d: clone(c) }];
      }
      case 'crewSet': w.crew[op.actor] = clone(op.data); return [{ e: 'crew', id: op.actor, d: clone(op.data) }];
      case 'setting': w.settings[op.key] = clone(op.value); return [{ e: 'setting', key: op.key, value: clone(op.value) }];
      case 'world': w[op.key] = clone(op.value); return [{ e: 'world', key: op.key, value: clone(op.value) }];
      case 'user': applyChanges(w.users[op.id], op.changes); return [{ e: 'user', id: op.id, changes: clone(op.changes) }];
      case 'combats': w.combats = clone(op.value); return [{ e: 'combats', value: clone(op.value) }];
      default: throw new Error(`unknown op ${op.op}`);
    }
  }
  close() { for (const c of this.clients) c.close(); }
}

export class Client {
  constructor(server, userId, { latency = () => 1, root = ROOT } = {}) {
    this.root = root; // another version of the module, for a browser that has not been reloaded
    this.server = server; this.userId = userId; this.latency = latency; this.inbox = []; this.busy = false; this.open = true;
    this.pausedIn = null; this.gates = []; this.fails = []; this.hooks = []; this.notices = [];
    this.world = clone(server.world);
  }
  /** Everything this client is told arrives in order, one delay apart. */
  _receive(events, done) { this.inbox.push({ events, done }); this.#pump(); }
  async #pump() {
    if (this.busy) return; this.busy = true;
    while (this.inbox.length) {
      await this.server.clock.sleep(this.latency());
      while (this.pausedIn) await this.pausedIn.promise;
      const { events, done } = this.inbox.shift();
      for (const ev of events ?? []) { this.#apply(ev); for (const h of this.hooks) h(ev); }
      done?.();
    }
    this.busy = false;
  }
  #apply(ev) {
    const w = this.world;
    if (ev.e === 'createJournal') w.journals[ev.d._id] = ev.d; else if (ev.e === 'createFolder') w.folders[ev.d._id] = ev.d;
    else if (ev.e === 'page') w.journals[ev.parent].pages[ev.d._id] = ev.d;
    else if (ev.e === 'pageUpdate') { const d = w.journals[ev.parent].pages[ev.id]; if (d) { applyChanges(d, ev.changes); d._stats = ev.stats; } }
    else if (ev.e === 'pageDelete') delete w.journals[ev.parent].pages[ev.id];
    else if (ev.e === 'journalUpdate') applyChanges(w.journals[ev.id], ev.changes);
    else if (ev.e === 'actor') { if (w.actors[ev.id]) applyChanges(w.actors[ev.id], ev.changes); }
    else if (ev.e === 'items') w.actors[ev.id].items.push(...ev.items);
    else if (ev.e === 'itemsUpdate') { for (const up of ev.updates) { const i = w.actors[ev.actor].items.find((x) => x._id === up._id); if (i) applyChanges(i, up); } }
    else if (ev.e === 'itemDelete') w.actors[ev.actor].items = w.actors[ev.actor].items.filter((i) => i._id !== ev.id);
    else if (ev.e === 'actorDelete') delete w.actors[ev.id];
    else if (ev.e === 'crew') w.crew[ev.id] = ev.d; else if (ev.e === 'setting') w.settings[ev.key] = ev.value; else if (ev.e === 'combats') w.combats = ev.value;
    else if (ev.e === 'world') w[ev.key] = ev.value; else if (ev.e === 'user') applyChanges(w.users[ev.id], ev.changes);
  }
  /** Send one operation; answers after everything that happened on the server before it has reached this client. */
  async send(op) {
    if (!this.open) return new Promise(() => {}); // a closed browser never answers
    await this.server.clock.sleep(this.latency());
    for (const g of [...this.gates]) if (g.match(op)) { this.gates.splice(this.gates.indexOf(g), 1); g.reached(); await g.promise; }
    if (!this.open) return new Promise(() => {});
    let err = null; const f = this.fails.find((x) => x.n > 0 && x.match(op)); if (f) f.n -= 1;
    try { if (f && !f.late) throw new Error('The connection was lost'); this.server.run(this.userId, clone(op)); if (f) throw new Error('The connection was lost'); } catch (e) { err = e; }
    await new Promise((r) => this._receive([], r));
    if (err) throw err;
  }
  /** Hold the next matching request on this client's side (a slow or sleeping computer). */
  hold(match) {
    let release, reached; const g = { match, promise: new Promise((r) => { release = r; }), arrived: new Promise((r) => { reached = r; }) };
    g.reached = reached; this.gates.push(g); return { arrived: g.arrived, release };
  }
  /** The next `n` matching requests fail: they never reach the server, or, with `late`, they are done and the answer is lost. */
  fail(match, { n = 1, late = false } = {}) { const f = { match, n, late }; this.fails.push(f); return f; }
  /** Stop (and later resume) hearing from the server. */
  deafen() { let release; const promise = new Promise((r) => { release = r; }); this.pausedIn = { promise }; return () => { this.pausedIn = null; release(); }; }
  close() { this.open = false; }

  async load() {
    const self = this, w = () => this.world, S = this.server;
    const user = (id) => { const u = w().users[id]; return u && { ...u, id, get character() { return u.character ? actor(u.character) : null; }, get active() { return S.clients.some((c) => c.open && c.userId === id); }, update: (changes) => self.send({ op: 'user', id, changes }) }; };
    const cache = new Map(); // one wrapper per document, like Foundry
    const actor = (id) => { if (!w().actors[id]) return undefined; if (!cache.has(id)) cache.set(id, wrapActor(id)); return cache.get(id); };
    const wrapActor = (id) => ({ id, documentName: 'Actor', get name() { return w().actors[id]?.name; }, get type() { return w().actors[id]?.type; }, get system() { return w().actors[id]?.system; }, get flags() { return w().actors[id]?.flags; }, get ownership() { return w().actors[id]?.ownership; },
      get items() { return (w().actors[id]?.items ?? []).map((i) => Object.defineProperty({ ...i }, 'id', { value: i._id })); }, get itemTypes() { return { role: (w().actors[id]?.items ?? []).filter((i) => i.type === 'role') }; },
      get isOwner() { return !!w().users[self.userId].isGM || w().actors[id]?.ownership?.[self.userId] === 3; }, testUserPermission: (u) => u.isGM || w().actors[id]?.ownership?.[u.id] === 3,
      update: (changes) => self.send({ op: 'updateActors', updates: [{ _id: id, ...changes }] }),
      createEmbeddedDocuments: (_t, items) => self.send({ op: 'createItems', actor: id, items }),
      updateEmbeddedDocuments: (_t, updates) => self.send({ op: 'updateItems', actor: id, updates }), deleteEmbeddedDocuments: (_t, ids) => self.send({ op: 'deleteItems', actor: id, ids }) });
    const page = (jid, d) => ({ id: d._id, name: d.name, get flags() { return w().journals[jid]?.pages[d._id]?.flags ?? d.flags; }, get _stats() { return w().journals[jid]?.pages[d._id]?._stats ?? d._stats; }, text: d.text, parent: { id: jid },
      update: (changes) => self.send({ op: 'updatePage', parent: jid, id: d._id, changes }), delete: () => self.send({ op: 'deletePage', parent: jid, id: d._id }) });
    const journal = (id) => { const j = w().journals[id]; if (!j) return undefined; const pages = new DocMap(Object.values(j.pages).map((d) => [d._id, page(id, d)])); return { id, name: j.name, get flags() { return w().journals[id].flags; }, get _stats() { return w().journals[id]._stats; }, ownership: j.ownership, pages, update: (changes) => self.send({ op: 'updateJournal', id, changes }) }; };
    const coll = (names, get) => { const m = new DocMap(names().map((id) => [id, get(id)])); return m; };
    const pack = { collection: 'sim.gear', documentName: 'Item', visible: true, metadata: { packageType: 'world', label: 'Sim' }, getIndex: async () => S.products.map((p) => ({ uuid: p.uuid, name: p.name, img: '', type: p.type ?? 'gear', system: { price: { market: p.price }, sources: [{ book: 'Core' }], ...p.sys } })) };
    const productDoc = (p) => ({ documentName: 'Item', pack: 'sim.gear', uuid: p.uuid, name: p.name, img: '', type: p.type ?? 'gear', system: { price: { market: p.price }, sources: [{ book: 'Core' }], ...(p.amount !== undefined ? { amount: p.amount, variety: p.variety } : {}), ...p.sys }, toObject() { return clone({ _id: 'x', name: p.name, type: p.type ?? 'gear', system: this.system, flags: {} }); } });
    const crewApi = { downtime: { getState: (id) => { const ids = id ? [id] : Object.keys(w().crew); const have = ids.filter((i) => w().crew[i]); return clone({ accounts: have.map((actorId) => ({ actorId })), events: have.flatMap((i) => w().crew[i].events), activities: have.flatMap((i) => w().crew[i].activities) }); },
      use: (days, kind, reason, actorId) => self.send({ op: 'crewUse', actor: actorId, days, kind, reason }) } };
    const game = {
      get user() { return user(self.userId); }, get users() { return Object.assign(coll(() => Object.keys(w().users), user), { activeGM: user('gm') }); },
      get actors() { return coll(() => Object.keys(w().actors), actor); }, get journal() { return coll(() => Object.keys(w().journals), journal); }, get folders() { return coll(() => Object.keys(w().folders), (id) => w().folders[id]); },
      get combats() { return w().combats; }, time: { get worldTime() { return w().time ?? 0; } }, system: { id: 'cyberpunk-red-core' }, packs: Object.assign(new DocMap([['sim.gear', pack]])),
      // The shared registry as Interface Core 0.9.2 answers; `registry: null` is an older Interface Core without one.
      get modules() { return new Map([['pneuma-crewtools', { active: true, api: crewApi }], ['raven-os-interface-core', { active: true, api: { ...(w().registry ? { crews: { list: () => clone(w().registry) } } : {}), ...(S.contacts ? { contacts: S.contacts(self) } : {}), ...(self.deck ? { deck: { on: true } } : {}) } }]]); },
      settings: { get: (_m, k) => clone(w().settings[k]), set: (_m, k, v) => self.send({ op: 'setting', key: k, value: v }), register: () => {} },
      i18n: { format: (k, d) => `${k.includes('increase') ? 'increased' : 'decreased'} by ${d.amount} to ${d.total}` },
    };
    const env = { game, CONST: { DOCUMENT_OWNERSHIP_LEVELS: { OWNER: 3 } }, Hooks: { on: () => {}, once: () => {}, callAll: () => {} },
      foundry: { utils: { randomID: () => newId(), escapeHTML: (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'), deepClone: clone },
        applications: { api: { ApplicationV2: class { rendered = false; render() { return this; } }, HandlebarsApplicationMixin: (B) => B, DialogV2: {} } } },
      // Foundry's own calls on the class, past RED's actor methods: ids kept, all items of one request or none.
      Item: { createDocuments: (items, { parent, keepId }) => self.send({ op: 'createItems', actor: parent.id, items, keepId }), deleteDocuments: (ids, { parent }) => self.send({ op: 'deleteItems', actor: parent.id, ids }) },
      Actor: { updateDocuments: (updates) => self.send({ op: 'updateActors', updates }) },
      JournalEntry: { create: (data) => self.send({ op: 'createJournal', data }) }, Folder: { create: (data) => self.send({ op: 'createFolder', data }) },
      JournalEntryPage: { create: async (data, { parent }) => { await self.send({ op: 'createPage', parent: parent.id, data }); return journal(parent.id).pages.get(data._id); } },
      // Timers of the module are switched off: a test decides when a client reconciles, so every race is on purpose.
      setTimeout: () => 0, clearTimeout: () => {}, Date: class extends Date { static now() { return S.clock.now(); } },
      fromUuid: async (uuid) => { const p = S.products.find((x) => x.uuid === uuid); return p ? productDoc(p) : null; },
      console: { ...console, info: (...a) => self.notices.push(a.join(' ')), warn: (...a) => self.notices.push(a.map((x) => x?.message ?? x).join(' ')) } };
    this.version = JSON.parse(readFileSync(join(this.root, 'module.json'), 'utf8')).version; // the version this browser really runs, for a test to look at
    // The real files, copied once per client with this client's globals put in front, so each client has its own module state.
    const dir = this.dir = mkdtempSync(join(tmpdir(), 'rfx-sim-')); const key = `__rfx_${newId()}`; globalThis[key] = env;
    writeFileSync(join(dir, 'package.json'), '{"type":"module"}');
    for (const sub of ['core', 'foundry', 'ui']) { mkdirSync(join(dir, sub)); for (const f of readdirSync(join(this.root, 'scripts', sub))) writeFileSync(join(dir, sub, f), `const { ${GLOBALS.join(', ')} } = globalThis['${key}'];\n${readFileSync(join(this.root, 'scripts', sub, f), 'utf8')}`); }
    const imp = (f) => import(pathToFileURL(join(dir, f)).href);
    this.game = game; this.executor = await imp('foundry/executor.js'); this.store = await imp('foundry/store.js'); this.downtime = await imp('foundry/downtime.js'); this.merchants = await imp('foundry/merchants.js'); this.orders = await imp('core/orders.js'); this.gigs = await imp('foundry/gigs.js'); this.goods = await imp('foundry/goods.js'); this.config = await imp('foundry/config.js'); this.catalogue = await imp('foundry/catalogue.js'); this.watch = await imp('foundry/watch.js'); this.people = await imp('foundry/people.js'); this.own = await imp('foundry/own.js'); this.tasks = async () => (await imp('foundry/console.js')).tasks(); this.ui = await imp('ui/app.js');
    await imp('foundry/console.js'); rmSync(dir, { recursive: true, force: true });
    return this;
  }
}
/** Join: the client starts from the server's world as it is now. */
export async function connect(server, userId, opts) { const c = new Client(server, userId, opts); server.clients.push(c); await server.clock.hold(() => c.load()); return c; }
/** Wait until nothing is on its way to anyone. */
export async function settle(server, ms = 25) { let quiet = 0; while (quiet < ms) { const busy = server.clients.some((c) => c.open && c.inbox.length && !c.pausedIn); quiet = busy ? 0 : quiet + 5; await server.clock.sleep(5); } }
