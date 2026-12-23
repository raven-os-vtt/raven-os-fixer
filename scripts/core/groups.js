/**
 * core/groups.js (pure). Commerce groups keep two campaigns in one world apart.
 * group: { id, name, members: [{ userId, actorId | null }], fixerActorIds?: [] (GM exceptions) }
 *
 * Who counts as which character in a group is decided by Interface Core's identity service (0.10+), for crews and for this
 * module's own groups alike. An actorId here was set by a GM and means exactly that character, in this group only; without
 * one it is the player's own character, if there is no doubt which. (Until 0.5.4 these rules were repeated here.)
 */
export function normGroup(g) {
  const members = Array.isArray(g.members) ? g.members.map((m) => ({ userId: m.userId, actorId: m.actorId ?? null })) : (g.userIds ?? []).map((userId) => ({ userId, actorId: null }));
  return { id: g.id, name: g.name, members, userIds: [...new Set(members.map((m) => m.userId))], fixerActorIds: [...(g.fixerActorIds ?? [])] };
}
/**
 * This module's groups as the identity service wants them. A GM exception ("this Fixer also works for this group") becomes a
 * member who may only fulfil. playerOf(actorId) -> the player it belongs to, or null.
 */
export function asScopes(groups = [], playerOf = () => null) {
  return groups.map(normGroup).map((g) => {
    const members = g.members.map((m) => ({ ...m }));
    for (const actorId of g.fixerActorIds) { const userId = playerOf(actorId); if (userId && !g.userIds.includes(userId)) members.push({ userId, actorId, only: ['fulfil'] }); }
    return { id: g.id, name: g.name, members };
  });
}
/**
 * The Fixers one buying character may ask. rows: [{ scopeId, userId, actorId, basis, name, rank }], everyone allowed to work
 * as a Fixer in a group this character may order in. Never the buyer's own player, whichever character: nobody deals with themselves.
 */
export function eligibleFixers(customer, rows = []) {
  const by = new Map();
  for (const r of rows) {
    if (!(r.rank >= 1) || r.userId === customer.userId || r.actorId === customer.actorId) continue;
    const key = `${r.actorId}/${r.userId}`; if (by.has(key)) continue;
    by.set(key, { actorId: r.actorId, name: r.name, rank: r.rank, fixerUserId: r.userId, scopeId: r.scopeId, basis: r.basis, routeId: r.basis === 'loan' ? `fixer:${r.actorId}:${r.userId}` : `fixer:${r.actorId}` });
  }
  return [...by.values()].sort((a, b) => b.rank - a.rank || a.name.localeCompare(b.name) || (a.basis === 'loan') - (b.basis === 'loan'));
}
