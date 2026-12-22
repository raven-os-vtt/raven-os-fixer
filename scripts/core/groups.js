/**
 * core/groups.js (pure). Commerce groups keep two campaigns in one world apart.
 * group: { id, name, userIds: [], actorIds?: [] (when set, only these characters belong: one user, several campaigns),
 *          fixerActorIds?: [] (GM exceptions: shared NPCs or named Fixers) }
 */
export const groupsOf = (userId, groups = []) => groups.filter((g) => (g.userIds ?? []).includes(userId));
export const shareGroup = (a, b, groups = []) => a === b || groups.some((g) => g.userIds?.includes(a) && g.userIds?.includes(b));

/**
 * candidates: [{ actorId, name, rank, ownerUserIds: [] }] — characters with an Operator rank.
 * Returns the Fixers this customer may ask: owned by someone in one of the customer's groups (themselves included),
 * or listed as a group exception. Each carries fixerUserId: the player who will act for it.
 */
export function eligibleFixers(customerUserId, groups = [], candidates = []) {
  const mine = groupsOf(customerUserId, groups);
  const out = [];
  for (const c of candidates) {
    if (!(c.rank >= 1)) continue;
    const inGroup = (g, u) => g.userIds.includes(u) && (!g.actorIds?.length || g.actorIds.includes(c.actorId));
    const owner = (c.ownerUserIds ?? []).find((u) => (mine.length ? mine.some((g) => inGroup(g, u)) : false))
      ?? ((c.ownerUserIds ?? []).includes(customerUserId) && !mine.some((g) => g.actorIds?.length) ? customerUserId : undefined);
    const excepted = mine.some((g) => (g.fixerActorIds ?? []).includes(c.actorId));
    const fixerUserId = owner ?? (excepted ? (c.ownerUserIds ?? [])[0] : null);
    if (fixerUserId) out.push({ actorId: c.actorId, name: c.name, rank: c.rank, fixerUserId });
  }
  return out.sort((a, b) => b.rank - a.rank || a.name.localeCompare(b.name));
}
