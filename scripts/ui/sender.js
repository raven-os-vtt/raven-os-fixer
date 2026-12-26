/**
 * ui/sender.js — "Who is asking" in the GM's forms: a name you type, or an actor of this world picked from the same field. An actor
 * brings a picture the players see, and can haggle with the numbers on their own sheet. Shared by requisitions and gigs.
 */
import { bargainBase } from '../foundry/haggle.js';

const esc = (t) => foundry.utils.escapeHTML(String(t ?? ''));
/** Everyone who can stand behind a name. Two actors with one name: the first counts. */
export const people = () => game.actors.filter((a) => ['character', 'mook'].includes(a.type)).sort((a, b) => a.name.localeCompare(b.name));
export const senderField = ({ label, name, placeholder, list, autofocus = false }) => `<label>${label}<input type="text" name="${name}" maxlength="80" placeholder="${placeholder}" list="rfx-people-${name}" autocomplete="off" ${autofocus ? 'autofocus' : ''}></label><datalist id="rfx-people-${name}">${list.map((a) => `<option value="${esc(a.name)}"></option>`).join('')}</datalist>`;
/** Where the picture and the choice of numbers appear once the name is an actor's. */
export const senderBox = '<div class="rfx-sender" data-sender hidden></div>';
export const actorOf = (list, text) => list.find((a) => a.name === String(text ?? '').trim()) ?? null;
/** Their own numbers, when the GM ticked that: { base, cool, trading, rank } or null. */
export const ownStats = (root, actor) => (actor && root.querySelector('[data-sender] input[name="own"]')?.checked ? bargainBase(actor) : null);
/** Draw the box for this actor. The tick stays while it is the same one. */
export function showSender(root, actor, seen = 'the Fixer') {
  const box = root.querySelector('[data-sender]'); if ((box.dataset.actor ?? '') === (actor?.id ?? '')) return;
  box.dataset.actor = actor?.id ?? ''; box.hidden = !actor; if (!actor) { box.innerHTML = ''; return; }
  const b = bargainBase(actor);
  box.innerHTML = `<img src="${esc(actor.img)}" alt=""><span>${esc(seen[0].toUpperCase() + seen.slice(1))} see${seen === 'the players' ? '' : 's'} ${esc(actor.name)}'s picture.${b ? `<label><input type="checkbox" name="own"> Haggle with their own stats: COOL ${b.cool} + Trading ${b.trading}${b.rank ? ` + Operator ${b.rank}` : ''} = <b>${b.base}</b></label>` : ''}</span>`;
}
