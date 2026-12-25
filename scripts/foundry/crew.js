/**
 * foundry/crew.js — commerce groups and Fixers. One adapter, three sources, first one that answers:
 *   1. this module's own `groups` setting (GM, optional);
 *   2. the shared RAVEN//OS crew registry on Interface Core 0.9+ (api.crews.list(), with user + character pairs);
 *   3. the HQ Extension's crews (api.crews.list(), users only).
 * No dependency on any of them. No financial data ever goes into a crew record.
 */
import { MOD, setting } from './config.js';
import { eligibleFixers, settleGroups, unsettled } from '../core/groups.js';
import { tradesAs, explicitPairs } from '../core/identity.js';
import { readRate } from '../core/delivery.js';

/** What the membership rules need to know about this world. */
const ctx = () => ({
  exists: (actorId) => !!game.actors.get(actorId),
  owns: (userId, actorId) => { const u = game.users.get(userId), a = game.actors.get(actorId); return !!(u && a?.testUserPermission(u, 'OWNER')); },
  assigned: (userId) => game.users.get(userId)?.character?.id ?? null,
  owned: (userId) => game.actors.filter((a) => a.type === 'character' && a.ownership?.[userId] === CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER).map((a) => a.id),
});
/** Commerce groups, every membership already settled to one character or none (core/groups.js). */
export function groups() {
  const own = setting('groups');
  if (Array.isArray(own) && own.length) return { source: 'fixer', list: settleGroups(own, ctx()) };
  if (setting('useCrews')) {
    for (const [source, id] of [['interface-core', 'raven-os-interface-core'], ['hq', 'raven-crew-hq']]) {
      const m = game.modules.get(id);
      try { const list = m?.active ? m.api?.crews?.list?.() : null; if (Array.isArray(list) && list.length) return { source, list: settleGroups(list, ctx()) }; } catch { /* next source */ }
    }
  }
  return { source: 'none', list: [] };
}

/** The pairs a GM chose in the shared registry (Interface Core 0.9+). No registry, or an empty one: no pairs. */
function registryPairs() {
  try { const m = game.modules.get('raven-os-interface-core'); return m?.active ? explicitPairs(m.api?.crews?.list?.()) : []; } catch { return []; }
}
/** May this player trade (shop, or work as a Fixer) as this character right now? core/identity.js has the rule. */
export function identity(userId, actorId, pairs = registryPairs()) {
  const user = game.users.get(userId);
  if (!user || user.isGM) return { ok: false, how: null, why: 'missing' };
  return tradesAs(userId, actorId, { pairs, character: (id) => game.actors.get(id)?.type === 'character', owns: (_u, id) => !!game.actors.get(id)?.testUserPermission(user, 'OWNER'), assigned: () => user.character?.id ?? null });
}
/** The players who may work as this Fixer. Someone it is only lent to is not one of them. */
const playersOf = (actor, pairs) => game.users.filter((u) => !u.isGM && identity(u.id, actor.id, pairs).ok).map((u) => u.id);
/** RED keeps a role as an item: Fixer's main ability is Operator and its rank is `system.rank`. */
export function operatorRank(actor) {
  const roles = actor?.itemTypes?.role ?? [];
  return Math.max(0, ...roles.filter((r) => r.system?.mainRoleAbility === 'Operator').map((r) => Number(r.system?.rank) || 0));
}
/** What this Fixer charges for bringing goods to a client. Theirs to set, so it is kept on their own sheet. */
export const deliveryRate = (actor) => readRate(actor?.flags?.[MOD]?.delivery);
export async function setDeliveryRate(actorId, rate) {
  const actor = game.actors.get(actorId); if (!actor?.isOwner) throw new Error('That is not your Fixer.');
  const r = readRate(rate); if (rate.kind !== 'none' && r.kind === 'none') throw new Error('A whole number: 1 to 100 percent, or an amount in eb.');
  await actor.update({ [`flags.${MOD}.delivery`]: r }); return r;
}
export function fixerCandidates() {
  const pairs = registryPairs();
  return game.actors.filter((a) => a.type === 'character' && operatorRank(a) >= 1)
    .map((a) => ({ actorId: a.id, name: a.name, rank: operatorRank(a), ownerUserIds: playersOf(a, pairs) })).filter((c) => c.ownerUserIds.length);
}
/** Fixers the buying CHARACTER may ask (not merely the user: one user can play in two campaigns). */
export const fixersFor = (userId, actorId) => eligibleFixers({ userId, actorId: actorId ?? null }, groups().list, fixerCandidates());
/** This user is listed in a crew, but not as this character: the GM still has to say which character is in it. */
export const needsPairing = (userId, actorId) => unsettled({ userId, actorId: actorId ?? null }, groups().list);

/** Characters this user can shop as: their assigned one first, then those a GM paired with them. */
export function charactersOf(user = game.user) {
  if (user.isGM) return []; // 0.1.x: a GM watches and resolves exceptions; players shop
  const pairs = registryPairs();
  return game.actors.filter((a) => a.type === 'character' && identity(user.id, a.id, pairs).ok)
    .sort((a, b) => (b.id === user.character?.id) - (a.id === user.character?.id) || a.name.localeCompare(b.name));
}
/** Fixer characters this user plays (they see the Fixer desk). */
export const myFixers = (user = game.user) => fixerCandidates().filter((c) => c.ownerUserIds.includes(user.id));
export { MOD };
