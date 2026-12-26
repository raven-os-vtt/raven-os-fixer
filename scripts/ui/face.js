/**
 * ui/face.js — somebody stands in front of the Fixer and talks. Not a message on a phone: a card at the bottom of the screen with
 * who it is and what they said last, for as long as the two are face to face. It turns red when things go sideways.
 */
import { verdict, bidLine } from '../core/deal.js';
import { payParts } from '../core/orders.js';

const esc = (t) => foundry.utils.escapeHTML(String(t ?? '')), box = () => document.getElementById('rfx-face');
/** Are these two still standing there? */
const there = (o) => !!o && o.state === 'settling' && o.talk?.length > 0 && !verdict(o) && !(o.npc && o.hands.npc);
/** `who`: { name, img, place } */
export function showFace(o, who, go) {
  if (!there(o)) return; box()?.remove();
  const el = document.createElement('section'), bad = !!o.trouble, words = (l) => l.note ?? (l.go === 'bid' && o.bid ? bidLine(o, o.bid.total === o.charge - payParts(o).fee) : null), lines = o.talk.map((l) => ({ note: words(l) })).filter((l) => l.note).slice(-3), eb = (n) => `${Number(n).toLocaleString('en-US')}eb`; el.id = 'rfx-face'; el.dataset.order = o.id; el.className = bad ? 'bad' : ''; el.setAttribute('role', 'log'); el.setAttribute('aria-label', `${who.name}, face to face`);
  el.innerHTML = `<span class="who">${who.img ? `<img src="${esc(who.img)}" alt="">` : '<i class="fa-solid fa-user-secret" aria-hidden="true"></i>'}</span><div class="say"><header><b>${esc(who.name)}</b><small>${bad ? "It's going sideways" : 'Face to face'} · ${esc(who.place)}</small></header>${lines.map((l, i) => `<p class="${i === lines.length - 1 ? 'now' : ''}">“${esc(l.note)}”</p>`).join('') || '<p class="now">…</p>'}${o.bid ? `<p class="ask">Pays <b>${eb(o.bid.total)}</b>, not ${eb(o.charge)}. Take it, or keep the goods.</p>` : ''}<footer><button type="button" data-open>Open the deal</button></footer></div><button type="button" class="shut" aria-label="Close">×</button>`;
  el.querySelector('img')?.addEventListener('error', (ev) => ev.target.remove()); el.querySelector('.shut').addEventListener('click', () => el.remove()); el.querySelector('[data-open]').addEventListener('click', () => go()); document.body.append(el);
}
/** The deal moved on: they are no longer standing there. */
export function dropFace(orders) { const el = box(); if (el && !there(orders.find((o) => o.id === el.dataset.order))) el.remove(); }
