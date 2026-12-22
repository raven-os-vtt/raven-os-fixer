/**
 * core/identity.js (pure). May this player trade as this character?
 *
 * Yes when the character is a RED `character`, the player has OWNER permission on it, AND at least one of:
 *   - it is the player's assigned Foundry character;
 *   - a GM explicitly paired the two in the shared crew registry.
 * Ownership alone is never enough (it is lent out when someone misses a session), and how many other players own the
 * character does not matter. A crew membership the registry worked out by itself ("their only character") is not a pairing.
 * The same rule decides who may shop as a character, who may work as a Fixer, and what the executor accepts.
 *
 * ctx: { character(actorId) -> bool, owns(userId, actorId) -> bool, assigned(userId) -> actorId | null, pairs: [{ userId, actorId }] }
 */
export function tradesAs(userId, actorId, ctx) {
  const no = (why) => ({ ok: false, how: null, why });
  if (!userId || !actorId || !ctx.character(actorId)) return no('missing');
  if (!ctx.owns(userId, actorId)) return no('not-owner');
  if (ctx.assigned(userId) === actorId) return { ok: true, how: 'assigned', why: null };
  if ((ctx.pairs ?? []).some((p) => p.userId === userId && p.actorId === actorId)) return { ok: true, how: 'paired', why: null };
  return no('not-theirs');
}
/** Only what a GM chose: `actorId`. Never `character`, which may have been worked out automatically. */
export const explicitPairs = (crews) => (Array.isArray(crews) ? crews : []).flatMap((c) => (c.members ?? []).filter((m) => m?.userId && m.actorId).map((m) => ({ userId: m.userId, actorId: m.actorId })));

const WHY = {
  'not-owner': { player: 'You no longer have owner access to this character.', gm: 'is no longer owned by the player who placed or took this order.' },
  'not-theirs': { player: 'This character has to be your assigned character, or be paired with you in the crew editor.', gm: 'is neither that player\'s assigned character nor paired with them in the crew editor.' },
};
/** The wait an order gets while one side's character is not confirmed. Kept, not refused: access is often only gone for a while. */
export function identityWait(side, actorId, identity) {
  const w = WHY[identity?.why] ?? WHY['not-theirs'], who = side === 'fixer' ? 'the Fixer\'s' : 'the buyer\'s';
  return { ok: false, wait: 'identity', problems: [`Waiting until ${who} character is confirmed.`], private: { actorId, text: w.player, gm: w.gm } };
}
