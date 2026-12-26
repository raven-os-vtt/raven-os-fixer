/** ui/gig-form.js — the GM writes a gig, or changes its terms; a player tells others about one. */
import { DANGER, mostEach, splitText, gigPot } from '../core/gigs.js';
import { BARGAINERS } from '../core/haggle.js';
import { dateText } from '../core/transit.js';
import { postGig, editGig, shareGig, playerName } from '../foundry/gigs.js';
import { pickDate, canPickDate, dayEnd } from './dates.js';
import { people as everyone, senderField, senderBox, actorOf, ownStats, showSender } from './sender.js';
import { whoHtml, whoWire, whoPicked, crewsOf } from './who.js';

const { DialogV2 } = foundry.applications.api;
const esc = (t) => foundry.utils.escapeHTML(String(t ?? ''));
const world = () => Number(game.time?.worldTime) || 0;
const players = () => game.users.filter((u) => !u.isGM).map((u) => ({ id: u.id, name: u.name, who: playerName(u.id), on: u.active })).sort((a, b) => a.who.localeCompare(b.who));

/** Two date fields that open the campaign calendar. They keep their value in `dates`. */
const dateRow = (dates) => (canPickDate() ? `<div class="rfx-two">${[['acceptBy', 'Answer by'], ['finishBy', 'Finish by']].map(([k, l]) => `<div class="rfx-date"><span>${l}</span><button type="button" class="ros-btn small set" data-date="${k}">${dates[k] ? esc(dateText(dates[k])) : 'No date'}</button><button type="button" class="ros-mini" data-undate="${k}" aria-label="No date for ${l}" ${dates[k] ? '' : 'hidden'}>×</button></div>`).join('')}</div>` : '');
function wireDates(root, dates) {
  const show = (k) => { root.querySelector(`[data-date="${k}"]`).textContent = dates[k] ? dateText(dates[k]) : 'No date'; root.querySelector(`[data-undate="${k}"]`).hidden = !dates[k]; };
  for (const b of root.querySelectorAll('[data-date]')) b.addEventListener('click', async () => { const k = b.dataset.date, at = await pickDate({ title: k === 'acceptBy' ? 'Answer by' : 'Finish by', at: dates[k] ?? dayEnd(world() + 86400), min: world() }); if (at) { dates[k] = at; show(k); } });
  for (const b of root.querySelectorAll('[data-undate]')) b.addEventListener('click', () => { dates[b.dataset.undate] = null; show(b.dataset.undate); });
}

/** GM: write a gig and send it. Resolves to the gig, or null when it was closed. */
export async function gigForm() {
  const all = players(); if (!all.length) throw new Error('There are no players in this world.');
  const dates = { acceptBy: null, finishBy: null }, cast = everyone();
  /** What a Fixer rolls against: their own sheet, or one of the presets with a Fixer's rank on top. */
  const versus = (form) => { const f = form.elements, own = ownStats(form, actorOf(cast, f.client.value)); return own ? own.base : BARGAINERS[f.bargaining.value].base + (f.isFixer.checked ? Number(f.rank.value) : 0); };
  const data = await DialogV2.prompt({ window: { title: 'Send a gig', icon: 'fas fa-bolt' }, classes: ['ros', 'rfx'], position: { width: 600 }, rejectClose: false,
    content: `<div class="ros-root ros-pad rfx-form rfx-gigform">
      <div class="rfx-two"><label>What it's called<input type="text" name="title" maxlength="80" placeholder="e.g. Dry Cleaning" autocomplete="off" autofocus></label>${senderField({ label: 'Who is hiring', name: 'client', placeholder: 'e.g. Rourke, or pick an actor', list: cast })}</div>
      ${senderBox}
      <label>The pitch (everyone who hears about it reads this)<textarea name="pitch" rows="4" maxlength="1200" placeholder="In, grab the ledger, out. No bodies. My people meet you at the pier."></textarea></label>
      <div class="rfx-three"><label>How dangerous<select name="danger">${Object.entries(DANGER).map(([k, d]) => `<option value="${k}" ${k === 'typical' ? 'selected' : ''}>${d.label} (${d.pay.toLocaleString('en-US')}eb)</option>`).join('')}</select></label><label>Pay for each of them (eb)<input type="number" name="pay" min="0" step="1" value="${DANGER.typical.pay}"></label>
        <label title="What a Fixer rolls against to get everyone more.">How they bargain<select name="bargaining">${Object.entries(BARGAINERS).map(([k, b]) => `<option value="${k}" ${k === 'regular' ? 'selected' : ''}>${esc(b.label)} (${b.base})</option>`).join('')}</select></label></div>
      <div class="rfx-isfixer" data-preset><label><input type="checkbox" name="isFixer"> Is a Fixer?</label><label hidden data-rank>Operator rank<select name="rank">${Array.from({ length: 10 }, (_, i) => `<option value="${i + 1}" ${i === 3 ? 'selected' : ''}>${i + 1}</option>`).join('')}</select></label></div>
      ${dateRow(dates)}
      ${whoHtml({ label: 'Who hears about it', list: all, on: () => true })}
      <label>Private GM note<textarea name="gmNote" rows="2" maxlength="2000" placeholder="e.g. The ledger is bait."></textarea></label>
      <p class="ros-note" role="status" data-need></p></div>`,
    render: (_ev, dialog) => {
      const root = dialog.element ?? dialog, form = root.querySelector('form') ?? root.closest('form'), f = form.elements, ok = root.querySelector('button[data-action="ok"]'); let typed = false;
      const show = () => { const actor = actorOf(cast, f.client.value); showSender(root, actor, 'the players'); const own = !!ownStats(root, actor); f.bargaining.disabled = own; root.querySelector('[data-preset]').hidden = own; root.querySelector('[data-rank]').hidden = !f.isFixer.checked; const miss = []; if (!f.title.value.trim()) miss.push('a title'); if (!f.client.value.trim()) miss.push('who is hiring'); if (!/^\d+$/.test(f.pay.value.trim())) miss.push('the pay'); if (!whoPicked(root).length) miss.push('who hears about it');
        root.querySelector('[data-need]').textContent = miss.length ? `Still needed: ${miss.join(', ')}.` : 'They can tell others about it, and say yes or no by themselves.'; if (ok) ok.disabled = !!miss.length; };
      f.pay.addEventListener('input', () => { typed = true; }); f.danger.addEventListener('change', () => { if (!typed) f.pay.value = DANGER[f.danger.value].pay; });
      form.addEventListener('input', show); form.addEventListener('change', show); wireDates(root, dates); whoWire(root); show();
    },
    ok: { label: 'Send it', class: 'rfx-go', icon: 'fas fa-paper-plane', callback: (_ev, b) => { const f = b.form.elements, to = whoPicked(b.form); return { title: f.title.value, client: f.client.value, img: actorOf(cast, f.client.value)?.img ?? null, pitch: f.pitch.value, danger: f.danger.value, pay: Number(f.pay.value), ...dates, gmNote: f.gmNote.value,
      to: to.length === all.length ? 'all' : to, opponent: { label: f.client.value, base: versus(b.form) } }; } } });
  return data ? postGig(data) : null;
}
/** GM: other pay or other dates. */
export async function gigEditForm(g) {
  const dates = { acceptBy: g.acceptBy, finishBy: g.finishBy };
  const data = await DialogV2.prompt({ window: { title: `Change ${g.title}`, icon: 'fas fa-bolt' }, classes: ['ros', 'rfx'], position: { width: 460 }, rejectClose: false,
    content: `<div class="ros-root ros-pad rfx-form"><label>Pay for each of them (eb)<input type="number" name="pay" min="0" step="1" value="${g.basePay}" autofocus></label>${g.haggle?.won ? '<p class="ros-note">What the Fixer haggled for is worked out from this.</p>' : ''}${dateRow(dates)}</div>`,
    render: (_ev, dialog) => wireDates(dialog.element ?? dialog, dates), ok: { label: 'Change it', class: 'rfx-go', callback: (_ev, b) => ({ pay: Number(b.form.elements.pay.value), ...dates }) } });
  return data ? editGig(g.id, data) : null;
}
/** The players in this user's crews, without themselves. */
export const crewmates = (userId = game.user.id) => new Set(crewsOf().filter((c) => c.users.includes(userId)).flatMap((c) => c.users).filter((u) => u !== userId));
/** Who has not heard about it: { crew: [player], rest: [player] }. */
export function unaware(g) { const mates = crewmates(), list = players().filter((p) => p.id !== game.user.id && !g.all && !g.knows.has(p.id)); return { crew: list.filter((p) => mates.has(p.id)), rest: list.filter((p) => !mates.has(p.id)) }; }
const askWho = ({ title, icon, note, label, list, on, ok }) => DialogV2.prompt({ window: { title, icon }, classes: ['ros', 'rfx'], position: { width: 440 }, rejectClose: false,
  content: `<div class="ros-root ros-pad rfx-form"><p class="ros-note">${note}</p>${whoHtml({ label, list, on })}</div>`,
  render: (_ev, dialog) => { const root = dialog.element ?? dialog, go = root.querySelector('button[data-action="ok"]'), show = () => { if (go) go.disabled = !whoPicked(root).length; }; whoWire(root); root.addEventListener('change', show); show(); },
  ok: { label: ok, class: 'rfx-go', callback: (_ev, b) => whoPicked(b.form) } });
/** A player tells others about a gig: the crew is ticked to begin with, everyone else is there to tick. */
export async function shareForm(g) {
  const { crew, rest } = unaware(g), list = [...crew, ...rest]; if (!list.length) throw new Error('Everyone knows about it already.');
  const to = await askWho({ title: `${crew.length ? 'Tell the Crew' : 'Tell someone else'} · ${g.title}`, icon: 'fas fa-bullhorn', note: 'They see the whole pitch and can say yes or no by themselves.', label: 'Who you tell', list, on: (p) => crew.includes(p), ok: 'Tell them' });
  if (!to?.length) return null; await shareGig(g.id, to); return to;
}
/** GM: who was there but never pressed "I'm in". Resolves to user ids, or null. */
export async function addForm(g) {
  const list = players().filter((p) => !g.in.includes(p.id)); if (!list.length) throw new Error('Everyone is on it already.');
  const users = await askWho({ title: `Who else was on ${g.title}?`, icon: 'fas fa-user-plus', note: 'They count as in, and get paid with the rest.', label: 'Who was there', list, on: () => false, ok: 'Add them' });
  return users?.length ? users : null;
}
/** The Fixer gives the others some of what he haggled out. Resolves to the amount for each of them, or null. */
export async function someForm(g) {
  const eb = (n) => `${n.toLocaleString('en-US')}eb`, max = mostEach(g), n = g.in.filter((u) => u !== game.user.id).length;
  const each = await DialogV2.prompt({ window: { title: `Give them some · ${g.title}`, icon: 'fas fa-coins' }, classes: ['ros', 'rfx'], position: { width: 420 }, rejectClose: false,
    content: `<div class="ros-root ros-pad rfx-form"><p class="ros-note">You got ${eb(gigPot(g))} extra out of ${esc(g.client)}. Everyone's own pay stays ${eb(g.pay)}.</p><label>${n === 1 ? 'The other one gets' : `Each of the ${n} others gets`} (eb)<input type="number" name="each" min="1" max="${max}" step="1" value="${Math.min(max, g.split?.how === 'some' ? g.split.each : g.extra)}" autofocus></label><p class="rfx-sum" role="status"></p></div>`,
    render: (_ev, dialog) => { const root = dialog.element ?? dialog, input = root.querySelector('[name="each"]'), say = root.querySelector('.rfx-sum'), ok = root.querySelector('button[data-action="ok"]');
      const show = () => { const v = Number(input.value), good = Number.isSafeInteger(v) && v >= 1 && v <= max; say.textContent = good ? splitText({ ...g, split: { how: 'some', each: v } }, { me: true, eb }) : `1 to ${eb(max)}.`; if (ok) ok.disabled = !good; }; input.addEventListener('input', show); show(); },
    ok: { label: 'Give them that', class: 'rfx-go', callback: (_ev, b) => Number(b.form.elements.each.value) } });
  return Number.isSafeInteger(each) ? each : null;
}
