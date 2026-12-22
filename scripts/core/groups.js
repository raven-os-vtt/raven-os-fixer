/**
 * core/groups.js (pure). Commerce groups keep two campaigns in one world apart.
 * Membership is a (user, character) pair, because one user may play different characters in different campaigns.
 * group: { id, name, members: [{ userId, actorId | null }], fixerActorIds?: [] (GM exceptions) }
 * A member with no actorId means that user's assigned character. Only if the user has no assigned character
 * does it mean "any character of theirs" (old user-only crews).
 * `assigned`: { userId: actorId } — each user's assigned character.
 */
export function normGroup(g) {
  const members = Array.isArray(g.members) ? g.members.map((m) => ({ userId: m.userId, actorId: m.actorId ?? null }))
    : (g.userIds ?? []).map((userId) => ({ userId, actorId: null }));
  return { id: g.id, name: g.name, members, userIds: [...new Set(members.map((m) => m.userId))], fixerActorIds: [...(g.fixerActorIds ?? [])] };
}
export function inGroup(group, userId, actorId, assigned = {}) {
  return group.members.some((m) => {
    if (m.userId !== userId) return false;
    const pinned = m.actorId ?? assigned[userId] ?? null;
    return pinned === null ? true : pinned === actorId;
  });
}
export const groupsOf = (who, groups = [], assigned = {}) => groups.filter((g) => inGroup(g, who.userId, who.actorId, assigned));

/**
 * customer: { userId, actorId } — the character that is buying, not just the user.
 * candidates: [{ actorId, name, rank, ownerUserIds: [] }] — characters with an Operator rank.
 * A Fixer is offered when that Fixer character (with its player) is in one of the buying character's groups,
 * when it is a group's GM exception, or when it is the buying character itself.
 */
export function eligibleFixers(customer, groups = [], candidates = [], assigned = {}) {
  const mine = groupsOf(customer, groups, assigned);
  const out = [];
  for (const c of candidates) {
    if (!(c.rank >= 1)) continue;
    const owners = c.ownerUserIds ?? [];
    let fixerUserId = owners.find((u) => mine.some((g) => inGroup(g, u, c.actorId, assigned))) ?? null;
    if (!fixerUserId && c.actorId === customer.actorId && owners.includes(customer.userId)) fixerUserId = customer.userId;
    if (!fixerUserId && mine.some((g) => g.fixerActorIds.includes(c.actorId))) fixerUserId = owners[0] ?? null;
    if (fixerUserId) out.push({ actorId: c.actorId, name: c.name, rank: c.rank, fixerUserId });
  }
  return out.sort((a, b) => b.rank - a.rank || a.name.localeCompare(b.name));
}
