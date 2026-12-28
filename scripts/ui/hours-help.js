/**
 * ui/hours-help.js — what work hours are, said in one place (0.18.0). It opens from the "Hours to spend" tile on the console's
 * Home and from the hours in the Fixer's own header; the pages themselves only show the number (Lawless, 2026-12-27).
 */
import { downtimeStatus } from '../foundry/downtime.js';
import { DAY_HOURS, hoursLine, potentialHours } from '../core/hours.js';

const esc = (t) => foundry.utils.escapeHTML(String(t ?? ''));
/** Deck (Interface Core 0.22+) explains work hours in one window for every module: this says how many a character has. */
export const hoursNow = (actor) => { const t = actor?.isOwner ? downtimeStatus(actor) : null; return !t || t.kind === 'off' ? null : t.kind !== 'ok' ? { text: hoursLine(actor.name, t) } : { hours: potentialHours(t), days: t.days, bank: t.bank, dayHours: DAY_HOURS, ...(t.reserved ? { note: `${t.reserved} more downtime day${t.reserved === 1 ? ' is' : 's are'} kept for Medtech work.` } : {}) }; };
const shared = () => { const api = game.modules.get('raven-os-interface-core')?.api; return api?.deck?.on ? api.hours ?? null : null; };
/** Resolves to true when the player wants the Fixer opened. From the Fixer's own window (`fromFixer`) there is only Close. */
export async function explainHours(actor, { fromFixer = false } = {}) {
  if (shared()) { let go = false; await shared().open(actor, fromFixer ? {} : { more: [{ label: 'Open the Fixer', icon: 'fas fa-handshake', run: () => { go = true; } }] }); return go; }
  const { DialogV2 } = foundry.applications.api, t = actor ? downtimeStatus(actor) : null;
  const frame = { window: { title: 'Work hours', icon: 'fas fa-hourglass-half' }, classes: ['ros', 'rfx'], position: { width: 460 }, rejectClose: false,
    content: `<div class="ros-root ros-pad rfx-form"><p><b>${esc(hoursLine(actor?.name ?? 'This character', t))}</b></p>
      <p><b>1 downtime day = ${DAY_HOURS} work hours.</b> A job costs a few hours, not a whole day, and what is left of the day stays yours for the next one.</p>
      <p class="ros-note">Work hours are your own legwork: calling around, meeting people, haggling. Your GM's payouts give you downtime days; the first time a job needs one, that day is opened and becomes ${DAY_HOURS} hours.</p>
      <p class="ros-note">Arrival dates are something else: how long the city needs, on the campaign calendar. Waiting costs you no work hours.</p></div>` };
  if (fromFixer) { await DialogV2.prompt({ ...frame, ok: { label: 'Close', icon: 'fas fa-xmark' } }); return false; }
  return DialogV2.confirm({ ...frame, yes: { label: 'Open the Fixer', icon: 'fas fa-handshake' }, no: { label: 'Close', icon: 'fas fa-xmark' } });
}
