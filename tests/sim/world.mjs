/** A small crew for the simulated Foundry: Peon buys as RONIN, Steven is the Fixer IVARS, two GM users. */
import { Server, connect, settle } from './foundry.mjs';
export const MOD = 'raven-os-fixer';
export const RIFLE = { uuid: 'Compendium.sim.gear.Item.rifle', name: 'Assault Rifle', type: 'weapon', price: 500 };
export const KEVLAR = { uuid: 'Compendium.sim.gear.Item.kevlar', name: 'Kevlar', type: 'armor', price: 50 };
const award = (actorId, days) => ({ events: days ? [{ id: `aw-${actorId}`, actorId, kind: 'award', days, payoutId: 'p' }] : [], activities: [] });
export async function world({ buyer = 500, fixer = 600, days = 1, stuckMs = 60, latency, skew = 5000, products = [], handOff = false, track = true, lead = { expensive: 0, veryExpensive: 0, luxury: 0, superLuxury: 0, contact: 0 }, askGM = 'off', time = 2385833512, places = {}, root } = {}) {
  const s = new Server({ skew, products: [RIFLE, KEVLAR, ...products] });
  const char = (name, owner, eb, items = []) => ({ name, type: 'character', ownership: { default: 0, [owner]: 3 }, system: { wealth: { value: eb, transactions: [] } }, flags: {}, items });
  Object.assign(s.world, {
    users: { gm: { name: 'GM', isGM: true }, gm2: { name: 'GM Two', isGM: true }, peon: { name: 'Peon', isGM: false, character: 'RONIN' }, steven: { name: 'Steven', isGM: false, character: 'IVARS' }, alex: { name: 'Alex', isGM: false, character: 'ALEX' } },
    actors: { RONIN: char('Ronin', 'peon', buyer), IVARS: char('Ivars', 'steven', fixer, [{ _id: 'r', type: 'role', name: 'Fixer', system: { mainRoleAbility: 'Operator', rank: 6 } }]), ALEX: char('Alex', 'alex', 900), STASH: { ...char('The Last Haiku', 'gm', 0), type: 'container' }, ...places },
    crew: { RONIN: award('RONIN', days), IVARS: award('IVARS', days), ALEX: award('ALEX', days) },
    settings: { groups: [{ id: 'a', name: 'A', members: [{ userId: 'peon', actorId: 'RONIN' }, { userId: 'steven', actorId: 'IVARS' }] }], overrides: [], catalogPacks: {}, liveActors: ['RONIN', 'IVARS', 'ALEX'], liveMode: true, handOff, lead, askGM, downtimeMode: 'required', useCrews: true, requireSources: false },
  });
  s.world.time = time;
  const join = async (id, from = root) => { const c = await connect(s, id, { ...(latency ? { latency } : {}), ...(from ? { root: from } : {}) }); c.executor.testing.stuckMs = stuckMs; c.executor.testing.noBackoff = true; c.config.oldWay.on = !track; return c; };
  const gm = await join('gm'); await gm.store.provision(); await settle(s);
  const peon = await join('peon'), steven = await join('steven');
  const A = (id) => s.world.actors[id];
  return { s, gm, peon, steven, join, A, wait: (ms) => s.clock.sleep(ms), settle: () => settle(s),
    eb: (id) => A(id).system.wealth.value, bank: (id) => A(id).flags[MOD]?.hours?.bank ?? 0, daysOf: (id) => s.world.crew[id].events.reduce((n, e) => n + (e.kind === 'award' ? e.days : -e.days), 0),
    items: (id, order) => A(id).items.filter((i) => i.flags?.[MOD]?.order === order).length,
    order: (id, c = gm) => c.store.allOrders().find((o) => o.id === id),
    /** The GM moves the campaign clock on. */
    async pass(hours) { s.run('gm', { op: 'world', key: 'time', value: s.world.time + hours * 3600 }); await settle(s); await (this.gm ?? gm).executor.reconcile(); await settle(s); },
    /** Place and fulfil one Fixer order (nothing settles until a GM client reconciles). */
    async request(id, product = RIFLE, total = product.price) {
      await peon.store.append('request', id, { customerActorId: 'RONIN', fixerActorId: 'IVARS', fixerUserId: 'steven', routeId: 'fixer:IVARS', line: { uuid: product.uuid, name: product.name, img: '', type: product.type, unitPrice: product.price, qty: total / product.price, unitSize: 1 }, total, delivery: { kind: 'inventory' }, live: true }); await settle(s);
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
