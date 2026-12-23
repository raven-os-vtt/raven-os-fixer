/**
 * foundry/crew.js — commerce groups, characters and Fixers. Where groups come from, first one that answers:
 *   1. this module's own `groups` setting (GM, optional);
 *   2. the shared RAVEN//OS crew registry in Interface Core;
 *   3. the HQ Extension's crews (normally the same ones: Interface Core keeps both in step).
 * WHO may trade as WHICH character in them is never decided here: Interface Core 0.10+ answers that (api.crews.identity),
 * for every group. Without that service, or when it cannot read its records, nothing new can be ordered; that is never
 * taken for a world in which nobody is set up. No financial data ever goes into a crew record or to the service.
 */
import { MOD, setting } from './config.js';
import { asScopes, eligibleFixers, normGroup } from '../core/groups.js';

const CORE = 'raven-os-interface-core', CAPABILITY = 1;
const TEXT = {
  missing: 'The Fixer needs RAVEN//OS — Interface Core 0.10 or newer to know whose character is whose. Until it is updated you can look around, but nothing can be ordered or fulfilled. A GM can still refund or resolve orders that had already started.',
  incompatible: 'This Interface Core is too new for this version of the Fixer. Until the Fixer is updated nothing can be ordered or fulfilled. A GM can still refund or resolve orders that had already started.',
};
/** The identity service: { state: 'ready' | 'setup' | 'unavailable' | 'missing' | 'incompatible', api, text }. */
export function service() {
  const m = game.modules.get(CORE), api = m?.active ? m.api?.crews?.identity ?? null : null;
  if (!api?.decide) return { state: 'missing', api: null, text: TEXT.missing };
  if (api.capability !== CAPABILITY) return { state: 'incompatible', api: null, text: TEXT.incompatible };
  const s = api.status(); return { state: s.state, api, text: s.text };
}
/** Hand our own groups to the service (once at ready, and again when they change). */
export function shareGroups() { service().api?.registerScopes(MOD, () => asScopes(ownGroups(), playerOf)); }
const ownGroups = () => { const own = setting('groups'); return Array.isArray(own) ? own : []; };
/** The player a GM-exception Fixer belongs to: the one it is assigned to, else its only owner. The service still has to agree. */
function playerOf(actorId) {
  const a = game.actors.get(actorId), owners = a ? game.users.filter((u) => !u.isGM && a.testUserPermission(u, 'OWNER')) : [];
  return (owners.find((u) => u.character?.id === actorId) ?? (owners.length === 1 ? owners[0] : null))?.id ?? null;
}

/** Commerce groups in force: { source, list: [{ id, name }] }. `id` is what the identity service calls it. */
export function groups() {
  const own = ownGroups(), svc = service();
  if (own.length) return { source: 'fixer', list: own.map(normGroup).map((g) => ({ ...g, id: svc.api ? svc.api.scopeId(MOD, g.id) : g.id })) };
  if (setting('useCrews')) {
    for (const [source, id] of [['interface-core', CORE], ['hq', 'raven-crew-hq']]) {
      const m = game.modules.get(id);
      try { const list = m?.active ? m.api?.crews?.list?.() : null; if (Array.isArray(list) && list.length) return { source, list: list.map(normGroup) }; } catch { /* next source */ }
    }
  }
  return { source: 'none', list: [] };
}

/**
 * May this player do this as this character right now? action: 'retail' | 'request' | 'fulfil' (the last two in one group).
 * -> { ok, code, text, basis, how, role, grantId, revision }. code 'service': the service has no answer; not a "no" about the player.
 */
export function identity(userId, actorId, action = 'retail', scopeId = null) {
  const svc = service();
  return svc.state === 'ready' ? svc.api.decide({ userId, actorId, action, scopeId }) : { ok: false, code: 'service', text: svc.text };
}
/** RED keeps a role as an item: Fixer's main ability is Operator and its rank is `system.rank`. */
export function operatorRank(actor) {
  const roles = actor?.itemTypes?.role ?? [];
  return Math.max(0, ...roles.filter((r) => r.system?.mainRoleAbility === 'Operator').map((r) => Number(r.system?.rank) || 0));
}
/** Everyone who may work as a Fixer in this group: [{ scopeId, userId, actorId, basis, name, rank }]. */
function fixersIn(scopeId) {
  const svc = service(); if (svc.state !== 'ready') return [];
  return svc.api.membersFor(scopeId, 'fulfil').map((m) => ({ ...m, scopeId, name: game.actors.get(m.actorId)?.name ?? '', rank: operatorRank(game.actors.get(m.actorId)) })).filter((m) => m.rank >= 1);
}
export const fixerCandidates = () => groups().list.flatMap((g) => fixersIn(g.id));
/** Fixers the buying CHARACTER may ask (not merely the user: one user can play in two campaigns). */
export function fixersFor(userId, actorId) {
  if (!actorId) return [];
  return eligibleFixers({ userId, actorId }, groups().list.filter((g) => identity(userId, actorId, 'request', g.id).ok).flatMap((g) => fixersIn(g.id)));
}
/** Characters this user can shop as, the primary first: [{ actor, role, basis, where }]. */
export function charactersOf(user = game.user) {
  const svc = service();
  if (user.isGM || svc.state !== 'ready') return []; // a GM watches and resolves exceptions; players shop
  return svc.api.charactersOf(user.id).filter((c) => identity(user.id, c.actorId).ok).map((c) => ({ actor: game.actors.get(c.actorId), role: c.role, basis: c.basis, where: c.scopes.filter((s) => s.actions.includes('request')).map((s) => s.name) }));
}
/** Fixer characters this user may work as (they see the Fixer desk). */
export const myFixers = (user = game.user) => (user.isGM ? [] : [...new Map(groups().list.flatMap((g) => { const svc = service(); return svc.state === 'ready' && svc.api.myScopes(user.id).some((s) => s.id === g.id) ? fixersIn(g.id) : []; }).filter((c) => c.userId === user.id).map((c) => [c.actorId, c])).values()]);

/**
 * Do both sides of this order have the right to go through with it, in the crew it was made in? Judged from the ids stored on
 * the order and from what is true now; never replaced by another character.
 *   { ok: true, scopeId, buyer, provider }        yes; the two answers of the service
 *   { lost: { customer?: code, fixer?: code } }   no, and whose side it is
 *   { ambiguous: [names] }                        an older order that says nothing about the crew, and several fit
 *   { service: text }                             the service has no answer right now
 */
export function authorityOf(order) {
  const svc = service(); if (svc.state !== 'ready') return { service: svc.text };
  const buyer = (scope) => identity(order.customerUserId, order.customerActorId, order.fixerActorId ? 'request' : 'retail', scope);
  const provider = (scope) => { const d = identity(order.fixerUserId, order.fixerActorId, 'fulfil', scope); return d.ok && operatorRank(game.actors.get(order.fixerActorId)) < 1 ? { ...d, ok: false, code: 'no-operator' } : d; };
  if (!order.fixerActorId) { const c = buyer(null); return c.ok ? { ok: true, scopeId: null, buyer: c, provider: null } : ['service', 'pending'].includes(c.code) ? { service: c.text } : { lost: { customer: c.code } }; }
  if (order.customerUserId === order.fixerUserId || order.customerActorId === order.fixerActorId) return { lost: { customer: 'self' } };
  const now = groups().list, use = order.scopeId ? now.filter((g) => g.id === order.scopeId) : now;
  if (order.scopeId && !use.length) return { lost: { customer: 'group-gone', fixer: 'group-gone' } };
  const seen = use.map((g) => ({ g, c: buyer(g.id), f: provider(g.id) })), fit = seen.filter((x) => x.c.ok && x.f.ok);
  if (fit.length > 1 && !order.approved) return { ambiguous: fit.map((x) => x.g.name) };
  if (fit.length) return { ok: true, scopeId: fit[0].g.id, buyer: fit[0].c, provider: fit[0].f };
  const c = seen.some((x) => x.c.ok), f = seen.some((x) => x.f.ok), code = (k) => seen.map((x) => x[k].code).find((x) => x !== 'not-in-crew') ?? 'not-in-crew';
  if (c && f) return { lost: { customer: 'not-in-crew', fixer: 'not-in-crew' } }; // each is somewhere, but not together
  return { lost: { ...(c ? {} : { customer: code('c') }), ...(f ? {} : { fixer: code('f') }) } };
}
export { MOD };
