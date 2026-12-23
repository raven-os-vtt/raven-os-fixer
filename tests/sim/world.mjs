/** A small crew for the simulated Foundry: Peon buys as RONIN, Steven is the Fixer IVARS, two GM users. */
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join as path, dirname } from 'node:path';
import { Server, connect, settle } from './foundry.mjs';
import { interfaceCore, CORE } from './core.mjs';
export { CORE };
const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = path(HERE, '..', '..');
/** The Fixer's real files; Interface Core's real files are the copy in tests/vendor (its version is in VERSION.txt there). */
const fixerModule = { id: 'raven-os-fixer', files: Object.fromEntries(['core', 'foundry', 'ui'].flatMap((d) => readdirSync(path(ROOT, 'scripts', d)).map((f) => [`${d}/${f}`, path(ROOT, 'scripts', d, f)]))),
  async start(c, imp) {
    const x = await imp('foundry/executor.js'), crew = await imp('foundry/crew.js');
    Object.assign(c, { store: await imp('foundry/store.js'), downtime: await imp('foundry/downtime.js'), orders: await imp('core/orders.js'), ui: await imp('ui/app.js'), crew });
    // Timers are off in the simulation, so a pass of the executor first lets Interface Core do its own (as its hooks would).
    c.executor = { ...x, testing: x.testing, reconcile: async (...a) => { if (c.identity && c.game.user?.isGM) await c.identity.tick('test'); return x.reconcile(...a); } };
    crew.shareGroups();
    // What scripts/main.js listens to: a right that is lost is judged at that very moment.
    if (c.game.user.isGM) c.hooks.push((ev) => { if (!['actor', 'actorDelete', 'user', 'userDelete', 'setting', 'page', 'itemDelete'].includes(ev.e) || c.deafToLosses) return; const lost = x.seeLosses(); if (lost.length) x.recordLosses(lost); });
  } };
export const MOD = 'raven-os-fixer';
export const RIFLE = { uuid: 'Compendium.sim.gear.Item.rifle', name: 'Assault Rifle', type: 'weapon', price: 500 };
export const KEVLAR = { uuid: 'Compendium.sim.gear.Item.kevlar', name: 'Kevlar', type: 'armor', price: 50 };
const award = (actorId, days) => ({ events: days ? [{ id: `aw-${actorId}`, actorId, kind: 'award', days, payoutId: 'p' }] : [], activities: [] });
export async function world({ buyer = 500, fixer = 600, days = 1, stuckMs = 60, latency, skew = 5000, core = path(HERE, '..', 'vendor', 'interface-core'), change = () => {} } = {}) {
  const s = new Server({ skew, products: [RIFLE, KEVLAR], ns: MOD, load: [...(core ? [interfaceCore(core)] : []), fixerModule] });
  const char = (name, owner, eb, items = []) => ({ name, type: 'character', ownership: { default: 0, [owner]: 3 }, system: { wealth: { value: eb, transactions: [] } }, flags: {}, items });
  Object.assign(s.world, {
    users: { gm: { name: 'GM', isGM: true }, gm2: { name: 'GM Two', isGM: true }, peon: { name: 'Peon', isGM: false, character: 'RONIN' }, steven: { name: 'Steven', isGM: false, character: 'IVARS' }, alex: { name: 'Alex', isGM: false, character: 'ALEX' } },
    actors: { RONIN: char('Ronin', 'peon', buyer), IVARS: char('Ivars', 'steven', fixer, [{ _id: 'r', type: 'role', name: 'Fixer', system: { mainRoleAbility: 'Operator', rank: 6 } }]), ALEX: char('Alex', 'alex', 900) },
    crew: { RONIN: award('RONIN', days), IVARS: award('IVARS', days), ALEX: award('ALEX', days) },
    settings: Object.fromEntries(Object.entries({ groups: [{ id: 'a', name: 'A', members: [{ userId: 'peon', actorId: 'RONIN' }, { userId: 'steven', actorId: 'IVARS' }] }], overrides: [], catalogPacks: {}, liveActors: ['RONIN', 'IVARS', 'ALEX'], liveMode: true, downtimeMode: 'required', useCrews: true, requireSources: false }).map(([k, v]) => [`${MOD}.${k}`, v])),
  });
  change(s.world);
  const join = async (id) => { const c = await connect(s, id, latency ? { latency } : {}); c.executor.testing.stuckMs = stuckMs; c.executor.testing.noBackoff = true; return c; };
  const gm = await join('gm'); await gm.coreReady?.(); await gm.store.provision(); await settle(s);
  const peon = await join('peon'), steven = await join('steven');
  const A = (id) => s.world.actors[id];
  return { s, gm, peon, steven, join, A, wait: (ms) => s.clock.sleep(ms), settle: () => settle(s),
    eb: (id) => A(id).system.wealth.value, bank: (id) => A(id).flags[MOD]?.hours?.bank ?? 0, daysOf: (id) => s.world.crew[id].events.reduce((n, e) => n + (e.kind === 'award' ? e.days : -e.days), 0),
    items: (id, order) => A(id).items.filter((i) => i.flags?.[MOD]?.order === order).length,
    order: (id, c = gm) => c.store.allOrders().find((o) => o.id === id),
    /** Place and fulfil one Fixer order (nothing settles until a GM client reconciles). */
    async request(id, product = RIFLE, total = product.price) {
      await peon.store.append('request', id, { customerActorId: 'RONIN', fixerActorId: 'IVARS', fixerUserId: 'steven', routeId: 'fixer:IVARS', scopeId: `${MOD}:a`, line: { uuid: product.uuid, name: product.name, img: '', type: product.type, unitPrice: product.price, qty: total / product.price, unitSize: 1 }, total, delivery: { kind: 'inventory' }, live: true }); await settle(s);
    },
    async place(id, product = RIFLE, { total = product.price, charge = total } = {}) {
      await this.request(id, product, total);
      await steven.store.append('fulfil', id, { total: charge, rev: 0, hours: 5 }); await settle(s);
    },
    async retail(id, product = KEVLAR, qty = 1, user = peon, actorId = 'RONIN') {
      await user.store.append('request', id, { customerActorId: actorId, fixerActorId: null, fixerUserId: null, routeId: 'retail', line: { uuid: product.uuid, name: product.name, img: '', type: product.type, unitPrice: product.price, qty, unitSize: 1 }, total: product.price * qty, delivery: { kind: 'inventory' }, live: true }); await settle(s);
    },
    /** A second GM client finds work left behind: it has to watch the till go quiet for the takeover delay first. */
    async takeOver(c) { await c.executor.reconcile(); await s.clock.sleep(stuckMs + 15); await c.executor.reconcile(); await settle(s); },
    /** Settle until the given step, then stop as if the client had died there, and pause for review. */
    async pausedAfter(id, step, opts) { await this.place(id, RIFLE, opts); gm.executor.testing.failAfter = step; await gm.executor.reconcile(); await settle(s); await gm.executor.gmReview(id); await s.clock.sleep(stuckMs + 10); await settle(s); },
    close: () => s.close() };
}
