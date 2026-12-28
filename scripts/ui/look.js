/**
 * ui/look.js — a Fixer looks for a new contact, from wherever the button is: this window's Contacts page (Classic) or the phone's
 * Contacts page (Deck). The rules and the records are the ones in foundry/merchants.js; the question is asked here, once.
 */
import { liveAllowed, leadTable } from '../foundry/config.js';
import { contacts, strangers, lookFor, callOff, merchantById } from '../foundry/merchants.js';
import { executorOnline } from '../foundry/executor.js';
import { downtimeStatus } from '../foundry/downtime.js';
import { operatorRank } from '../foundry/crew.js';
import { TRADES, pendingOf } from '../core/merchants.js';
import { contactHours, spendHours } from '../core/hours.js';
import { spanText, etaText } from '../core/transit.js';

const esc = (t) => foundry.utils.escapeHTML(String(t ?? '')), world = () => Number(game.time?.worldTime) || 0;
/** Ask, and send him looking. Gives the line that says what happened, or null when he thought better of it. `job`: what the hours come to, in words. `begin`: asked once he said yes; false stops it. */
export async function goLook(actorId, trade, { job = '', begin = () => true } = {}) {
  const actor = game.actors.get(actorId), hours = contactHours(), live = liveAllowed([actorId]); if (!actor) return null;
  const t = downtimeStatus(actor), free = t.kind === 'off';
  if (live && !free && !(t.kind === 'ok' && spendHours(t, hours).ok)) return `Making a contact takes ${hours} work hours, and ${actor.name} doesn't have them.`;
  const ok = await foundry.applications.api.DialogV2.confirm({ window: { title: 'Make a contact' }, classes: ['ros'], rejectClose: false,
    content: `<div class="ros-root ros-pad"><p>${esc(actor.name)} looks for someone who deals in <b>${esc(TRADES[trade].label.toLowerCase())}</b>${live && !free ? ` and wins them over. That takes <b>${hours} work hours</b>, once.</p><p>${esc(job ?? '')}` : live ? ' and wins them over.' : '. This is a preview: no hours are spent.'}</p></div>` });
  if (!ok || !begin()) return null;
  const m = await lookFor(actorId, trade, live), days = leadTable().contact;
  return `Word is out. ${days ? `Someone in ${TRADES[m.trade].label.toLowerCase()} should get back to you in ${spanText(days)}.` : 'Someone should get back to you soon.'}${executorOnline() ? '' : ' The clock starts when a GM is connected.'}`;
}
/** The block on top of a Fixer's own Contacts page on Deck: who he is looking for, and the trades he can look in. Nothing for anybody else. */
export function lookSection(actor) {
  if (game.user.isGM || !actor?.isOwner || operatorRank(actor) < 1) return [];
  const live = liveAllowed([actor.id]), all = contacts(), hours = contactHours(), days = leadTable().contact;
  const waits = pendingOf(all).filter((p) => p.actorId === actor.id && p.live === live).map((p) => { const trade = TRADES[merchantById(p.merchantId)?.trade]?.label.toLowerCase() ?? 'some trade', off = !(p.live && p.eta);
    return { pinned: true, label: `Someone in ${trade}`, detail: p.eta ? `Word is out. They want to meet you ${etaText(p.eta, world())}.` : executorOnline() ? 'Waiting for the work hours.' : 'The clock starts when a GM is connected.', ...(p.eta?.at > p.eta?.from ? { bar: { from: p.eta.from, to: p.eta.at } } : {}), ...(off ? { action: 'Call it off', run: async () => { await callOff(p.id, p.live); return 'Called off. No hours were spent.'; } } : {}) }; });
  const trades = Object.entries(TRADES).map(([id, t]) => { const n = strangers(actor.id, id, live, all).length; return { label: t.label, detail: n ? `${n} to find` : 'You know them all', off: !n, action: `Look for one · ${hours} h`, run: () => goLook(actor.id, id) }; });
  return [{ title: 'Look for a new contact', hint: `${hours} work hours, once.${days ? ` Then the city needs ${spanText(days)} to get back to you.` : ''}`, note: 'You then know them for good: they sell you what is on their shelf without a search, and ask around for you once a week.', items: [...waits, ...trades] }];
}
