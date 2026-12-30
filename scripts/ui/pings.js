/**
 * ui/pings.js — small private notes on this player's own screen. A click opens exactly that order, in its own list.
 * Nothing is sent to anyone: every client compares the orders it may see with how they were a moment ago.
 * Every ping is also announced as the hook "raven-os-fixer.ping" (with `open()`), so another window can list them later.
 */
import { MOD, setting } from '../foundry/config.js';
import { visibleOrders } from '../foundry/store.js';
import { goodsState } from '../foundry/goods.js';
import { snapshot, pingFor, waitingFor, searchPings, needsYou, soundFor } from '../core/pings.js';
import { gigShot, gigPing } from '../core/gigs.js';
import { gigs, playerName } from '../foundry/gigs.js';
import { showFace, dropFace } from './face.js';
import { contacts, merchantById } from '../foundry/merchants.js';
import { pendingOf, TRADES } from '../core/merchants.js';
import { withBuys } from '../core/requisition.js';

const eb = (n) => `${Number(n).toLocaleString('en-US')}eb`;
/** Interface Core's one place for sounds and pop-ups (0.23), or nothing with an older one. */
export const signals = () => game.modules.get('raven-os-interface-core')?.api?.signals ?? null;
const KEEP = 4, STAY = 20000;
let seen = null, soon = null, seenGigs = null, seenSearch = null;
const first = (id, or) => (game.actors.get(id)?.name ?? or).split(' ')[0];
const names = (o) => ({ fixer: first(o.fixerActorId, 'Your Fixer'), buyer: o.npc ? o.npc.name : first(o.customerActorId, 'Someone') });

/** GM: a Fixer has started looking for a contact (0.18.0). The first look only learns who is looking already. */
function searches() {
  if (!game.user.isGM) return [];
  const r = searchPings(seenSearch, pendingOf(contacts()), { fixer: (id) => first(id, 'A Fixer'), merchant: (id) => { const m = merchantById(id); return m ? { name: m.name, trade: TRADES[m.trade]?.label.toLowerCase() } : null; } });
  seenSearch = r.keys; return r.pings;
}
/** Compare with the last look. The first look only learns how things are. Returns what is new. */
export function look() {
  const user = { userId: game.user.id, isGM: game.user.isGM }, orders = withBuys(visibleOrders()), before = seen;
  seen = new Map(orders.map((o) => [o.id, snapshot(o)]));
  dropFace(orders); if (before) for (const [id, now] of seen) if (before.has(id) && JSON.stringify(before.get(id)) !== JSON.stringify(now)) drop(id.split('-')[0]);
  const jobs = gigs(), was = seenGigs; seenGigs = new Map(jobs.map((g) => [g.id, gigShot(g)])); let found = []; try { found = searches(); } catch { /* merchants are not ready yet */ }
  return before ? [...found, ...orders.map((o) => pingFor(before.get(o.id) ?? null, o, { ...user, who: names(o), eb })), ...jobs.map((g) => gigPing(was.get(g.id) ?? null, g, { ...user, who: playerName, eb }))].filter(Boolean) : [];
}
/** On coming in: what was already waiting, in a line or two. */
/** Jobs he keeps an eye out for wait for a way, not for him. */
let resting = () => false; export const restingBy = (fn) => { resting = fn; };
export const catchUp = (open) => { for (const p of waitingFor(visibleOrders().filter((o) => !resting(o.id) && !(o.customerUserId === game.user.id && goodsState(o) === 'bad')), { userId: game.user.id, isGM: game.user.isGM })) announce(p, open); };
/** Records changed: look again once the burst is over. */
export function watchPings(open) {
  clearTimeout(soon); soon = setTimeout(() => { for (const p of look()) announce(p, open); }, 150);
}
/** Something turned up that he, or somebody in his crew, keeps an eye out for (foundry/watch.js says it once). */
export function sayWatch(w, open) {
  const job = w.order ? visibleOrders().find((o) => o.id === w.order) : null, by = w.by ? first(w.by, 'Somebody in your crew') : null;
  announce({ kind: w.of ? 'crewwatch' : 'watch', tab: job ? 'desk' : 'watch', orderId: job ? job.id : `watch-${w.id}`, img: w.item.img || undefined, text: job ? `${job.line.name} for ${names(job).buyer}: there is a way now. ${w.news}` : by ? `${by} is looking for this: ${w.item.name}. ${w.news}` : `${w.item.name}: ${w.news[0].toLowerCase() === 't' ? `t${w.news.slice(1)}` : w.news}`,
    go: () => open(job ? { tab: 'desk', orderId: job.id } : { tab: 'watch', actorId: w.actorId, watchId: w.id }) }, open);
}
/** What was said about something that is gone, answered or looked at is not true any more: take those messages away. `still(id)`: does it call him? */
export function dropWatch(still) { for (const el of [...(document.getElementById('rfx-pings')?.querySelectorAll('.rfx-ping:is(.watch, .crewwatch)') ?? [])]) if (!still(el.dataset.order)) el.remove(); }
function announce(p, open) {
  const go = p.go ?? (() => open({ tab: p.tab, orderId: p.orderId }));
  Hooks.callAll(`${MOD}.ping`, { ...p, open: go });
  const deck = document.documentElement.classList.contains('ros-deck');
  if (deck && p.kind === 'order') { const o = visibleOrders().find((x) => x.id === p.orderId); if (o?.customerUserId && o.customerUserId === o.fixerUserId) return; } // he has just asked himself: it is in front of him
  if (deck) signals()?.play(soundFor(p));
  if (p.face) { const o = withBuys(visibleOrders()).find((x) => x.id === (p.about ?? p.orderId)); if (o) showFace(o, { name: p.from, img: p.kind === 'bid' || o.meet?.as === 'client' ? o.npc?.img : null, place: `${o.line.name}${o.line.qty > 1 ? ` ×${o.line.qty}` : ''}` }, go); return; } // part of the scene, whatever the setting for messages says
  // A finished deal comes with a card of its own (ui/news.js), for the buyer and since 0.18.0 for the Fixer too: one notification, not two.
  if (setting('pings') !== false && p.kind !== 'delivered' && !['ready', 'found'].includes(p.kind) && !p.card && (signals()?.shows(needsYou(p)) ?? true)) toast(p, go);
}
/** An order moved on: what was said about it before is no longer true ("Waiting for you"). */
function drop(id) { for (const old of [...(document.getElementById('rfx-pings')?.querySelectorAll('.rfx-ping') ?? [])]) if (old.dataset.order === id) old.remove(); }
/** Title and icon per kind of message. */
const LOOK = { watch: ['One turned up', 'fa-eye'], crewwatch: ['For your crew', 'fa-eye'], order: ['New requisition', 'fa-box'], bid: ['Their offer', 'fa-hand-holding-dollar'], approval: ['Your OK is needed', 'fa-stamp'], trouble: ['Something is stuck', 'fa-triangle-exclamation'], handoff: ['Your turn', 'fa-handshake'], revised: ['New price', 'fa-tag'], accepted: ['Agreed', 'fa-check'], declined: ['No', 'fa-xmark'], out: ['Second thoughts', 'fa-person-walking-arrow-right'], off: ['Deal off', 'fa-ban'], cancelled: ['Cancelled', 'fa-ban'], returned: ['Back to you', 'fa-rotate-left'], delay: ['Running late', 'fa-clock'], delivered: ['Done', 'fa-circle-check'], ready: ["Order's ready", 'fa-hand-holding-dollar'], found: ['Found it', 'fa-user-secret'], gig: ['Gig', 'fa-bolt'], news: ['Gig', 'fa-bolt'], waiting: ['Waiting for you', 'fa-bell'], contact: ['New contact', 'fa-address-card'], search: ['Looking for a contact', 'fa-magnifying-glass'] };
/** Drag it sideways to be rid of it, like on a phone. */
function swipe(el, away) {
  let from = null;
  el.addEventListener('pointerdown', (ev) => { from = ev.clientX; delete el.dataset.swiped; });
  el.addEventListener('pointermove', (ev) => { if (from === null) return; const d = ev.clientX - from; if (Math.abs(d) < 8 && !el.dataset.swiped) return; if (!el.dataset.swiped) { el.dataset.swiped = '1'; el.setPointerCapture(ev.pointerId); } el.style.transform = `translateX(${d}px)`; el.style.opacity = String(Math.max(0.2, 1 - Math.abs(d) / 260)); });
  const end = (ev) => { if (from === null) return; const d = ev.clientX - from; from = null; if (el.dataset.swiped && Math.abs(d) > 90) return away(); el.style.transform = ''; el.style.opacity = ''; };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', () => { from = null; el.style.transform = ''; el.style.opacity = ''; });
}
const notes = (box) => [...box.querySelectorAll('.rfx-ping')];
/** Two or more notes: one button that takes them all away, always under the last. */
function tidy(box) {
  box.querySelector('.rfx-clear')?.remove(); if (notes(box).length < 2) return;
  const b = document.createElement('button'); b.type = 'button'; b.className = 'rfx-clear'; b.textContent = 'Clear all'; b.addEventListener('click', () => box.replaceChildren()); box.append(b);
}
function toast(p, go) {
  let box = document.getElementById('rfx-pings');
  if (!box) { box = document.createElement('div'); box.id = 'rfx-pings'; box.setAttribute('role', 'log'); box.setAttribute('aria-label', 'Fixer messages'); document.body.append(box); new MutationObserver(() => { if (notes(box).length < 2) box.querySelector('.rfx-clear')?.remove(); }).observe(box, { childList: true });
    new ResizeObserver(() => document.documentElement.style.setProperty('--rfx-pings', `${box.offsetHeight ? box.offsetHeight + 8 : 0}px`)).observe(box); } // the "Just in" card makes room (styles/fixer.css)
  const el = document.createElement('div'), main = document.createElement('button'), shut = document.createElement('button'), [title, icon] = (p.kind === 'news' && p.tab !== 'gigs' ? ['On its way', 'fa-truck-fast'] : LOOK[p.kind]) ?? (p.tab === 'gigs' ? LOOK.gig : ['Fixer', 'fa-handshake']);
  el.className = `rfx-ping ${p.kind}`; main.type = shut.type = 'button'; main.className = 'go'; shut.className = 'shut'; shut.textContent = '×'; shut.setAttribute('aria-label', 'Dismiss');
  main.innerHTML = `${p.img ? '<img class="app" alt="">' : ''}<i class="app fa-solid ${icon}" aria-hidden="true"></i><span class="txt"><span class="top"><b></b><small>${p.tab === 'gm' ? 'Fixer · GM' : p.tab === 'gigs' ? 'Gigs' : 'Fixer'} · now</small></span><span class="msg"></span></span>`; main.querySelector('b').textContent = p.from ?? title; main.querySelector('.msg').textContent = p.text; const pic = main.querySelector('img'), sign = main.querySelector('i'); if (pic) { pic.src = p.img; sign.remove(); pic.addEventListener('error', () => pic.replaceWith(sign)); } el.append(main, shut);
  let timer; const wait = () => { timer = setTimeout(() => el.remove(), STAY); }, stop = () => clearTimeout(timer);
  swipe(el, () => { stop(); el.remove(); }); main.addEventListener('click', () => { if (el.dataset.swiped) return; stop(); el.remove(); go(); }); shut.addEventListener('click', () => { stop(); el.remove(); });
  el.addEventListener('pointerenter', stop); el.addEventListener('pointerleave', wait);
  // One line per order: a newer one takes the place of the older.
  el.dataset.order = p.orderId ?? p.tab; for (const old of notes(box)) if (old.dataset.order === el.dataset.order) old.remove();
  box.append(el); while (notes(box).length > KEEP) notes(box)[0].remove(); tidy(box); wait();
}
