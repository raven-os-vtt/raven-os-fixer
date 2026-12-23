/**
 * core/identity.js (pure). Words and small rules around "may this player trade with this character?".
 *
 * The answer itself comes from Interface Core's identity service (0.10+), asked through foundry/crew.js; nothing here
 * decides it. An order is bound to its two players, their characters and the crew it was made in. When one side loses the
 * right to trade before anything is committed, the order is held and that side has to confirm it afresh once the right is
 * back (orders.js, `suspend` / `confirm`). After a commitment it is paused for a GM instead.
 */
const OWN = {
  user: 'This account can\'t trade as a character any more.', deleted: 'The character no longer exists.', 'not-owner': 'You don\'t have owner access to this character right now.',
  'not-yours': 'This is another player\'s character. Having the sheet on loan doesn\'t let you trade with it.', unclaimed: 'This isn\'t set up as your character. See Manage characters.', borrowed: 'This sheet is marked as on loan.',
  retired: 'You retired this character. Add it again under Manage characters if this order should go on.', choose: 'Choose which of your characters is in this crew, under Manage characters.', 'not-enrolled': 'This character isn\'t in that crew any more.',
  'not-in-crew': 'You\'re not in the crew this order was made in.', 'group-gone': 'The crew this order was made in is no longer used for trading.', blocked: 'Your GM has blocked trading with this character for now.', storage: 'This sheet is storage, not a character that trades.', conflict: 'It isn\'t settled whose character this is. Your GM has to decide.',
  'retail-other': 'Without a crew you can only buy with the character you started with.', 'no-operator': 'This character no longer has a Fixer\'s Operator ability.', self: 'A character can\'t buy from itself, and you can\'t buy from your own other character.',
  'loan-ended': 'The loan of this character has ended.', 'loan-expired': 'The loan of this character has run out.', 'loan-scope': 'The loan of this character doesn\'t cover this.', 'loan-crew': 'The loan of this character no longer fits the crew.', 'loan-no-date': 'The campaign date can\'t be read, so the loan of this character is on hold.', 'loan-not-started': 'The loan of this character hasn\'t started yet.',
  confirm: 'The right to trade with this character was gone for a while.',
};
/** Why one side is held, for that side's own player. */
export const ownText = (code) => OWN[code] ?? 'This character can\'t trade right now.';
/** The same for a GM. */
export const gmText = (code) => ({ user: 'the account can\'t trade any more', deleted: 'the character was deleted', 'not-owner': 'the player no longer has owner access', 'not-yours': 'it is another player\'s character', unclaimed: 'nobody has claimed the character', retired: 'the player retired the character', 'not-in-crew': 'the player is not in that crew',
  'group-gone': 'that crew is no longer used for trading', 'no-operator': 'the character has no Operator ability any more', self: 'both sides belong to the same player', blocked: 'a GM blocked the character', storage: 'the sheet is marked as storage', conflict: 'it is not settled whose character it is', confirm: 'the right was gone for a while and is back' }[code] ?? code);
/** Sides of `lost` ({ customer: code, fixer: code }) that this order is not already waiting on. */
export function newlyLost(order, lost = {}) {
  const out = {};
  for (const side of ['customer', 'fixer']) { const s = order.suspended?.sides[side]; if (lost[side] && !(s && !s.confirmed)) out[side] = lost[side]; }
  return Object.keys(out).length ? out : null;
}
/** Safety net in the plan: a side whose right was not positively confirmed never settles. */
export function identityWait(side, actorId, identity) {
  return { ok: false, wait: 'identity', side, code: identity?.code ?? 'unclaimed', problems: [`Waiting until ${side === 'fixer' ? 'the Fixer\'s' : 'the buyer\'s'} character is confirmed.`], private: { actorId, text: ownText(identity?.code), gm: gmText(identity?.code) } };
}
