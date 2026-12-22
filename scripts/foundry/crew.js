/**
 * foundry/crew.js — commerce groups and Fixers. One adapter, three sources, first one that answers:
 *   1. this module's own `groups` setting (GM, optional);
 *   2. a shared RAVEN//OS crew registry on Interface Core, when it exists (api.crews.list());
 *   3. the HQ Extension's crews (api.crews.list()).
 * No dependency on any of them. No financial data ever goes into a crew record.
 */
import { MOD, setting } from './config.js';
import { eligibleFixers } from '../core/groups.js';

const norm = (g) => ({ id: g.id, name: g.name, userIds: [...(g.userIds ?? [])], actorIds: [...(g.actorIds ?? [])], fixerActorIds: [...(g.fixerActorIds ?? [])] });
export function groups() {
  const own = setting('groups');
  if (Array.isArray(own) && own.length) return { source: 'fixer', list: own.map(norm) };
  if (setting('useCrews')) {
    for (const [source, id] of [['interface-core', 'raven-os-interface-core'], ['hq', 'raven-crew-hq']]) {
      const m = game.modules.get(id);
      try { const list = m?.active ? m.api?.crews?.list?.() : null; if (Array.isArray(list) && list.length) return { source, list: list.map(norm) }; } catch { /* next source */ }
    }
  }
  return { source: 'none', list: [] };
}

const playerOwners = (actor) => game.users.filter((u) => !u.isGM && actor.testUserPermission(u, 'OWNER')).map((u) => u.id);
/** RED keeps a role as an item: Fixer's main ability is Operator and its rank is `system.rank`. */
export function operatorRank(actor) {
  const roles = actor?.itemTypes?.role ?? [];
  return Math.max(0, ...roles.filter((r) => r.system?.mainRoleAbility === 'Operator').map((r) => Number(r.system?.rank) || 0));
}
export function fixerCandidates() {
  return game.actors.filter((a) => a.type === 'character' && operatorRank(a) >= 1)
    .map((a) => ({ actorId: a.id, name: a.name, rank: operatorRank(a), ownerUserIds: playerOwners(a) })).filter((c) => c.ownerUserIds.length);
}
export const fixersFor = (userId) => eligibleFixers(userId, groups().list, fixerCandidates());

/** Characters this user can shop as: their own, their assigned one first. */
export function charactersOf(user = game.user) {
  if (user.isGM) return []; // 0.1.x: a GM watches and resolves exceptions; players shop
  return game.actors.filter((a) => a.type === 'character' && a.testUserPermission(user, 'OWNER'))
    .sort((a, b) => (b.id === user.character?.id) - (a.id === user.character?.id) || a.name.localeCompare(b.name));
}
/** Fixer characters this user plays (they see the Fixer desk). */
export const myFixers = (user = game.user) => fixerCandidates().filter((c) => c.ownerUserIds.includes(user.id));
export { MOD };
