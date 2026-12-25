/**
 * foundry/payout.js — a gig's pay in Pneuma Crew Tools' payout window (read from 2.0.7's source). Interface Core opens it and fills in
 * who was there and what each of them gets. When not everyone gets the same, because the Fixer haggled out more and keeps some of
 * it, the difference goes in as an individual entry of Crew Tools' own, by pressing its own buttons. Nothing is paid here: a GM
 * checks it and applies it there. Crew Tools' code and data are untouched.
 */
import { gigPays, payNote } from '../core/gigs.js';

const tick = (el, value) => { el.value = String(value); for (const t of ['input', 'change']) el.dispatchEvent(new Event(t, { bubbles: true })); };
/** What everyone gets, and what some get on top: { all, more: Map(user -> eb) }. Exact, whatever the split. */
export function payLines(pays) {
  const all = pays.size ? Math.min(...pays.values()) : 0;
  return { all, more: new Map([...pays].filter(([, n]) => n > all).map(([u, n]) => [u, n - all])) };
}
export async function fillGigPayout(g, fill, root = () => document.querySelector('#pneuma-crewtools-window .payout-form')) {
  const pays = gigPays(g), { all, more } = payLines(pays);
  await fill({ label: g.title, money: all, note: payNote(g), userIds: [...pays.keys()] }); if (!more.size) return;
  const form = root(), fail = (who) => { throw new Error(`The payout is filled in with ${all.toLocaleString('en-US')}eb each. Add by hand under "Individual": ${who}.`); }, name = (u) => game.users.get(u)?.character?.name ?? game.users.get(u)?.name ?? 'someone';
  const byHand = [...more].map(([u, n]) => `${name(u)} ${n.toLocaleString('en-US')}eb`).join(', ');
  form?.querySelector('[data-next-step]')?.click(); // its second step draws a row for everyone who is ticked
  const row = (u) => { const id = form?.querySelector(`[data-player-row][data-user-id="${CSS.escape(u)}"] [data-actor-toggle]:checked`)?.dataset.actorId; return id ? form.querySelector(`[data-individual-row][data-actor-id="${CSS.escape(id)}"]`) : null; };
  const rows = [...more].map(([u, n]) => [row(u), n]); if (rows.some(([r]) => !r)) fail(byHand); // all of them or none: never half filled in
  for (const [r, n] of rows) {
    r.querySelectorAll('[data-rfx-extra]').forEach((x) => x.remove());
    r.querySelector('[data-add-individual-entry]')?.click(); const entry = r.querySelector('[data-individual-entries]')?.lastElementChild, amount = entry?.querySelector('[data-entry-amount]'); if (!amount) fail(byHand);
    entry.dataset.rfxExtra = ''; tick(amount, n); const why = entry.querySelector('[data-entry-field="description"]'); if (why) tick(why, `${payNote(g)}: extra`.slice(0, 100));
  }
}
