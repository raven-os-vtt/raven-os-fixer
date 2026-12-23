/**
 * foundry/haggle.js — the roll itself. The Fixer's side is RED-Core's own Haggle ability roll, with its dialog (LUCK,
 * situational modifiers), its criticals and its chat card, read from 0.93.2's `_onRoll`. The other side is one number
 * plus the same critical die. Whoever sits at the Fixer's screen rolls both: this is a table of friends.
 */
import { warn } from './config.js';
import { operatorRank } from './crew.js';

const sys = () => `/systems/${game.system.id}/modules`;
/** COOL + Trading + Operator Rank of a character or mook, as one number (wounds and other passing modifiers left out). */
export function bargainBase(actor) {
  if (!actor || !['character', 'mook'].includes(actor.type)) return null;
  const cool = Number(actor.system?.stats?.cool?.value) || 0, trading = Number(actor.itemTypes?.skill?.find((s) => s.name === 'Trading')?.system?.level) || 0, rank = operatorRank(actor);
  return { base: cool + trading + rank, cool, trading, rank };
}
async function fixerRoll(actor, rank) {
  const role = actor.itemTypes.role.filter((r) => r.system?.mainRoleAbility === 'Operator').sort((a, b) => (b.system.rank || 0) - (a.system.rank || 0))[0];
  const sub = role?.system?.abilities?.find((a) => a.name === 'Haggle' && a.stat === 'cool' && a.skill?.name);
  const { CPRRoleRoll } = await import(`${sys()}/rolls/cpr-rolls.js`);
  const roll = sub ? role.createRoll('roleAbility', actor, { rollSubType: 'subRoleAbility', subRoleName: 'Haggle' })
    : CPRRoleRoll.create('Haggle', rank, 'Trading', actor.getSkillLevel('Trading'), 'cool', actor.getStat('cool'), undefined); // a sheet without the ability
  roll.roleValue = rank; // the book uses the Operator Rank; some sheets carry an old number on the ability
  return { roll, role };
}
/**
 * Roll one attempt. Resolves to null when the player closed the dialog (nothing happened), else to the two totals and a
 * `show()` that posts the cards. The caller records the attempt first, so nothing is announced that was not kept.
 */
export async function rollHaggle(actor, opponent) {
  const rank = operatorRank(actor);
  const { roll, role } = await fixerRoll(actor, rank);
  if (!(await roll.handleRollDialog({ type: 'macro', ctrlKey: false, metaKey: false }, actor, role))) return null;
  await roll.roll();
  const other = await new foundry.dice.Roll(`1d10red + ${opponent.base}`).evaluate();
  const mine = Math.trunc(roll.resultTotal), theirs = Math.trunc(other.total);
  return { mine, theirs, rank,
    async show(outcome) {
      try {
        const luck = Number(roll.luck) || 0, have = Number(actor.system.stats.luck.value) || 0;
        if (luck > 0) await actor.update({ 'system.stats.luck.value': have - Math.min(luck, have) });
        roll.entityData = { actor: actor.id, token: null, tokens: [], item: role?.id };
        const CPRChat = (await import(`${sys()}/chat/cpr-chat.js`)).default;
        await CPRChat.RenderRollCard(roll);
        // What the deal was worth is between the Fixer and the GM.
        const esc = foundry.utils.escapeHTML;
        await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor }), whisper: [game.user.id, ...game.users.filter((u) => u.isGM).map((u) => u.id)], rolls: [other],
          content: `<div class="rfx-chat"><b>${esc(opponent.label)}: ${theirs}</b> against ${esc(actor.name)}'s ${mine}<br>${esc(outcome)}</div>` });
      } catch (e) { warn('Haggle card', e); }
    } };
}
