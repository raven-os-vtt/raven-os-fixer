/** ui/dates.js — small GM forms about time: when something arrives instead, and how long things take in general. */
import { MOD, leadTable } from '../foundry/config.js';
import { DEFAULT_LEAD, LEAD_LABEL, LEAD_MAX, HOUR, etaText, dateText, toDays, fromDays } from '../core/transit.js';

const { DialogV2 } = foundry.applications.api;
const esc = (t) => foundry.utils.escapeHTML(String(t ?? ''));
const world = () => Number(game.time?.worldTime) || 0;
/** Interface Core's calendar as a date picker. Resolves to a campaign time in seconds, or null. */
export const pickDate = (opts) => game.modules.get('raven-os-interface-core')?.api?.pickDate?.(opts) ?? Promise.resolve(null);
export const canPickDate = () => typeof game.modules.get('raven-os-interface-core')?.api?.pickDate === 'function';

/** One minute to midnight on that day: so that picking today still leaves time. */
export const dayEnd = (t) => Math.floor(t / 86400) * 86400 + 86340;

/** GM: a later (or earlier) moment for something on its way, with a word about why. Resolves to { at, note } or null. */
export async function delayForm({ title, eta, hint = 'Held up at the port. Someone is counting crates twice.' }) {
  const now = world(), from = Math.max(now, eta?.at ?? now); let own = null;
  const steps = [[12, 'Half a day later'], [24, 'A day later'], [48, '2 days later'], [168, 'A week later']];
  return DialogV2.prompt({ window: { title, icon: 'fas fa-hourglass-half' }, classes: ['ros', 'rfx'], position: { width: 440 }, rejectClose: false,
    content: `<div class="ros-root ros-pad rfx-form">${eta?.at ? `<p class="ros-note">Now: ${esc(etaText({ at: from }, now))}.</p>` : ''}
      <label>When instead<select name="when">${steps.map(([h, t]) => `<option value="${h}" ${h === 24 ? 'selected' : ''}>${t} (${esc(dateText(from + h * HOUR))})</option>`).join('')}${canPickDate() ? '<option value="own">Pick a date…</option>' : ''}</select></label>
      <label>What the players hear about it<input type="text" name="note" maxlength="200" placeholder="${esc(hint)}" autocomplete="off"></label></div>`,
    render: (_ev, dialog) => { const sel = (dialog.element ?? dialog).querySelector('select[name="when"]'); let last = sel.value;
      sel.addEventListener('change', async () => { if (sel.value !== 'own') { last = sel.value; return; } const at = await pickDate({ title: 'When does it arrive?', at: dayEnd(from), min: now }); if (!at) { sel.value = last; return; } own = at; sel.selectedOptions[0].textContent = dateText(at); }); },
    ok: { label: 'Change it', class: 'rfx-go', callback: (_ev, b) => { const f = b.form.elements; return { at: f.when.value === 'own' ? own : from + Number(f.when.value) * HOUR, note: f.note.value.trim() }; } } });
}

/** GM: how long goods and contacts take on the calendar. Resolves to a line saying what happened, or null. */
export async function timesForm() {
  const now = leadTable();
  const data = await DialogV2.prompt({ window: { title: 'How long things take', icon: 'fas fa-clock' }, classes: ['ros', 'rfx'], position: { width: 460 }, rejectClose: false,
    content: `<div class="ros-root ros-pad rfx-form rfx-times"><p class="ros-note">Days on the campaign calendar until sourced goods are there. Half days are fine: 0.5. A contact who asks around halves it. Shop purchases and what a contact has on the shelf come at once.</p>
      ${Object.entries(LEAD_LABEL).map(([k, l]) => `<label>${esc(l)}<input type="number" name="${k}" min="0" max="${toDays(LEAD_MAX)}" step="${now[k] % 12 ? 'any' : '0.5'}" value="${toDays(now[k])}"></label>`).join('')}<p class="ros-note">Orders already on their way keep their date.</p></div>`,
    ok: { label: 'Save', class: 'rfx-go', callback: (_ev, b) => Object.fromEntries(Object.keys(DEFAULT_LEAD).map((k) => [k, fromDays(Number(b.form.elements[k].value))])) } });
  if (!data) return null;
  if (Object.values(data).some((n) => !Number.isFinite(n) || n < 0 || n > LEAD_MAX)) throw new Error(`Each has to be 0 to ${toDays(LEAD_MAX)} days.`);
  await game.settings.set(MOD, 'lead', data); return 'Saved. New orders and searches use these times.';
}
