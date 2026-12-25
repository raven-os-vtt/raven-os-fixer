/**
 * ui/pings.js — small private notes on this player's own screen. A click opens exactly that order, in its own list.
 * Nothing is sent to anyone: every client compares the orders it may see with how they were a moment ago.
 * Every ping is also announced as the hook "raven-os-fixer.ping" (with `open()`), so another window can list them later.
 */
import { MOD, setting } from '../foundry/config.js';
import { visibleOrders } from '../foundry/store.js';
import { snapshot, pingFor, waitingFor } from '../core/pings.js';
import { gigShot, gigPing } from '../core/gigs.js';
import { gigs, playerName } from '../foundry/gigs.js';

const eb = (n) => `${Number(n).toLocaleString('en-US')}eb`;
const KEEP = 4, STAY = 20000;
let seen = null, soon = null, seenGigs = null;
const first = (id, or) => (game.actors.get(id)?.name ?? or).split(' ')[0];
const names = (o) => ({ fixer: first(o.fixerActorId, 'Your Fixer'), buyer: o.npc ? o.npc.name : first(o.customerActorId, 'Someone') });

/** Compare with the last look. The first look only learns how things are. Returns what is new. */
export function look() {
  const user = { userId: game.user.id, isGM: game.user.isGM }, orders = visibleOrders(), before = seen;
  seen = new Map(orders.map((o) => [o.id, snapshot(o)]));
  if (before) for (const [id, now] of seen) if (before.has(id) && JSON.stringify(before.get(id)) !== JSON.stringify(now)) drop(id);
  const jobs = gigs(), was = seenGigs; seenGigs = new Map(jobs.map((g) => [g.id, gigShot(g)]));
  return before ? [...orders.map((o) => pingFor(before.get(o.id) ?? null, o, { ...user, who: names(o), eb })), ...jobs.map((g) => gigPing(was.get(g.id) ?? null, g, { ...user, who: playerName, eb }))].filter(Boolean) : [];
}
/** On coming in: what was already waiting, in a line or two. */
export const catchUp = (open) => { for (const p of waitingFor(visibleOrders(), { userId: game.user.id, isGM: game.user.isGM })) announce(p, open); };
/** Records changed: look again once the burst is over. */
export function watchPings(open) {
  clearTimeout(soon); soon = setTimeout(() => { for (const p of look()) announce(p, open); }, 150);
}
function announce(p, open) {
  const go = () => open({ tab: p.tab, orderId: p.orderId });
  Hooks.callAll(`${MOD}.ping`, { ...p, open: go });
  // Goods for you come with a card of their own (ui/news.js).
  if (setting('pings') !== false && !(p.kind === 'delivered' && p.tab === 'orders') && !['ready', 'found'].includes(p.kind)) toast(p, go);
}
/** An order moved on: what was said about it before is no longer true ("Waiting for you"). */
function drop(id) { for (const old of [...(document.getElementById('rfx-pings')?.children ?? [])]) if (old.dataset.order === id) old.remove(); }
function toast(p, go) {
  let box = document.getElementById('rfx-pings');
  if (!box) { box = document.createElement('div'); box.id = 'rfx-pings'; box.setAttribute('role', 'log'); box.setAttribute('aria-label', 'Fixer messages'); document.body.append(box); }
  const el = document.createElement('div'), main = document.createElement('button'), shut = document.createElement('button');
  el.className = `rfx-ping ${p.kind}`; main.type = shut.type = 'button'; main.className = 'go'; shut.className = 'shut'; shut.textContent = '×'; shut.setAttribute('aria-label', 'Dismiss');
  const head = document.createElement('b'); head.textContent = p.tab === 'gigs' ? 'Gigs' : p.tab === 'gm' ? 'Fixer · GM' : 'Fixer'; const text = document.createElement('span'); text.textContent = p.text; main.append(head, text); el.append(main, shut);
  let timer; const wait = () => { timer = setTimeout(() => el.remove(), STAY); }, stop = () => clearTimeout(timer);
  main.addEventListener('click', () => { stop(); el.remove(); go(); }); shut.addEventListener('click', () => { stop(); el.remove(); });
  el.addEventListener('pointerenter', stop); el.addEventListener('pointerleave', wait);
  // One line per order: a newer one takes the place of the older.
  el.dataset.order = p.orderId ?? p.tab; for (const old of [...box.children]) if (old.dataset.order === el.dataset.order) old.remove();
  box.append(el); while (box.children.length > KEEP) box.firstChild.remove(); wait();
}
