/**
 * foundry/haggle.js — the roll itself. The Fixer's side is RED-Core's own Haggle ability roll, with its criticals and its
 * chat card, read from 0.93.2. The other side is one number plus the same critical die. Whoever sits at the Fixer's screen
 * rolls both: this is a table of friends. It rolls at once; RED's dialog (LUCK, situational modifiers) only opens when asked
 * for. Card and dice are for the Fixer and the GMs (0.8.0): RED itself would show both to the whole table.
 */
import { warn } from './config.js';
import { operatorRank } from './crew.js';
import { dieOf } from '../core/haggle.js';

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
const audience = () => [game.user.id, ...game.users.filter((u) => u.isGM && u.id !== game.user.id).map((u) => u.id)];
/** 3D dice, if there are any, for the same people as the card. They are decoration: the roll waits a moment for them, never longer (in a background tab the animation does not end). */
const DICE_WAIT = 5000;
const dice3d = async (roll) => { try { if (game.modules.get('dice-so-nice')?.active) await Promise.race([game.dice3d?.showForRoll?.(roll, game.user, true, audience(), false), new Promise((r) => { setTimeout(r, DICE_WAIT); })]); } catch (e) { warn('3D dice', e); } };
/**
 * RED's own roll (0.93.2, modules/rolls/cpr-rolls.js), without showing the dice to everyone. RED's total is worked out from the
 * roll object itself, so that very object has to be rolled: a die beside it never counts (0.8.0 to 0.11.0 did that, and every
 * Haggle came out at the bare base).
 */
export async function rollQuietly(roll) {
  if (!roll._evaluated) await roll.evaluate();
  await dice3d(roll);
  await roll.roll(); // already evaluated: this only reads the faces and adds everything up
  return roll;
}
/**
 * Roll one attempt. Resolves to null when the player closed the dialog (nothing happened), else to the two totals and a
 * `show()` that posts the cards. The caller records the attempt first, so nothing is announced that was not kept.
 */
export async function rollHaggle(actor, opponent, { ask = false } = {}) {
  const rank = operatorRank(actor);
  const { roll, role } = await fixerRoll(actor, rank);
  if (ask && !(await roll.handleRollDialog({ type: 'macro', ctrlKey: false, metaKey: false }, actor, role))) return null;
  await rollQuietly(roll);
  const other = await new foundry.dice.Roll(`1d10red + ${opponent.base}`).evaluate();
  const mine = Math.trunc(roll.resultTotal), theirs = Math.trunc(other.total);
  return { mine, theirs, rank,
    async show(outcome) {
      try {
        const luck = Number(roll.luck) || 0, have = Number(actor.system.stats.luck.value) || 0;
        if (luck > 0) await actor.update({ 'system.stats.luck.value': have - Math.min(luck, have) });
        roll.entityData = { actor: actor.id, token: null, tokens: [], item: role?.id };
        roll.criticalCard = roll.wasCritical();
        const card = await foundry.applications.handlebars.renderTemplate(roll.rollCard, roll);
        // All of it is between the Fixer and the GM. No `rolls` on the message: Foundry tells the whole table "… privately rolled some dice" about a whisper that has them.
        dice3d(other);
        const esc = foundry.utils.escapeHTML, sum = (who, total, die) => `<div class="rfx-roll"><b>${esc(who)}</b><span>${die ? `${total - die.total} + <i class="rfx-die" title="The die">${die.text}</i> = ` : ''}<b>${total}</b></span></div>`;
        await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor }), whisper: audience(), sound: CONFIG.sounds.dice,
          content: `${card}<div class="rfx-chat">${sum(actor.name, mine, dieOf(roll))}${sum(opponent.label, theirs, dieOf(other))}<p>${esc(outcome)}</p></div>` });
      } catch (e) { warn('Haggle card', e); }
    } };
}
