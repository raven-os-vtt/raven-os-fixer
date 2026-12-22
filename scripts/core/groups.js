/**
 * core/groups.js (pure). Commerce groups keep two campaigns in one world apart.
 * Membership is a (user, character) pair, because one user may play different characters in different campaigns.
 * group: { id, name, members: [{ userId, actorId | null }], fixerActorIds?: [] (GM exceptions) }
 *
 * A membership means exactly one character, or none. It never means "any character of that user":
 *   1. an explicit actorId, if that character still exists and is still that user's
 *      (a broken pairing means nobody; it does not fall back to another character);
 *   2. no actorId, and the user is in one group only: their assigned character;
 *   3. else, if they own exactly one player character: that one;
 *   4. otherwise nobody, until a GM chooses.
 * These are the shared crew registry's rules (Interface Core, crews-core.js); they are repeated here so the
 * Fixer applies them to its own groups and to HQ's user-only crews as well.
 * ctx: { exists(actorId), owns(userId, actorId), assigned(userId), owned(userId) -> [actorId] }
 */
export function normGroup(g) {
  const members = Array.isArray(g.members) ? g.members.map((m) => ({ userId: m.userId, actorId: m.actorId ?? null, ...(m.character !== undefined ? { character: m.character ?? null } : {}) }))
    : (g.userIds ?? []).map((userId) => ({ userId, actorId: null }));
  return { id: g.id, name: g.name, members, userIds: [...new Set(members.map((m) => m.userId))], fixerActorIds: [...(g.fixerActorIds ?? [])] };
}
export function resolveMember(member, ctx, crewCount = 1) {
  if (member.actorId) return ctx.exists(member.actorId) && ctx.owns(member.userId, member.actorId) ? member.actorId : null;
  if (crewCount > 1) return null;
  const assigned = ctx.assigned(member.userId);
  if (assigned) return assigned;
  const own = ctx.owned(member.userId);
  return own.length === 1 ? own[0] : null;
}
/**
 * Settle every membership to one character or none. A member that already carries `character` (the shared
 * registry resolved it) is taken as given. Returns groups whose members are { userId, actorId: resolved | null }.
 */
export function settleGroups(groups = [], ctx) {
  const list = groups.map(normGroup);
  const count = {};
  for (const g of list) for (const u of g.userIds) count[u] = (count[u] ?? 0) + 1;
  return list.map((g) => ({ ...g, members: g.members.map((m) => ({ userId: m.userId, actorId: m.character !== undefined ? m.character : resolveMember(m, ctx, count[m.userId]) })) }));
}
/** Is this user, playing exactly this character, in this (settled) group? */
export const inGroup = (group, userId, actorId) => !!actorId && group.members.some((m) => m.userId === userId && m.actorId === actorId);
export const groupsOf = (who, groups = []) => groups.filter((g) => inGroup(g, who.userId, who.actorId));
/** This character is in no group, and one of its player's memberships means nobody yet (the GM still has to choose a character). */
export const unsettled = (who, groups = []) => !groupsOf(who, groups).length && groups.some((g) => g.members.some((m) => m.userId === who.userId && !m.actorId));

/**
 * customer: { userId, actorId } — the character that is buying, not just the user.
 * candidates: [{ actorId, name, rank, ownerUserIds: [] }] — characters with an Operator rank.
 * groups: settled groups (settleGroups).
 * A Fixer is offered when that Fixer character (with its player) is in one of the buying character's groups,
 * when it is a group's GM exception, or when it is the buying character itself.
 */
export function eligibleFixers(customer, groups = [], candidates = []) {
  const mine = groupsOf(customer, groups);
  const out = [];
  for (const c of candidates) {
    if (!(c.rank >= 1)) continue;
    const owners = c.ownerUserIds ?? [];
    let fixerUserId = owners.find((u) => mine.some((g) => inGroup(g, u, c.actorId))) ?? null;
    if (!fixerUserId && c.actorId === customer.actorId && owners.includes(customer.userId)) fixerUserId = customer.userId;
    if (!fixerUserId && mine.some((g) => g.fixerActorIds.includes(c.actorId))) fixerUserId = owners[0] ?? null;
    if (fixerUserId) out.push({ actorId: c.actorId, name: c.name, rank: c.rank, fixerUserId });
  }
  return out.sort((a, b) => b.rank - a.rank || a.name.localeCompare(b.name));
}
