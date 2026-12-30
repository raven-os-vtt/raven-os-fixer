/**
 * ui/news.js — the moment something happens to you: goods arrive, a contact says yes, an order comes to nothing. A card on this
 * player's own screen, once, also when it happened while they were away. What was shown last is remembered on their user.
 * This session's news stays on the console's Home until it is put away. GMs have the console's own lists.
 */
import { MOD, setting, warn } from '../foundry/config.js';
import { visibleOrders } from '../foundry/store.js';
import { contacts, merchantById } from '../foundry/merchants.js';
import { myFixers } from '../foundry/crew.js';
import { helloOf, levelLabel, TRADES } from '../core/merchants.js';
import { newsFor } from '../core/news.js';
import { goodsState } from '../foundry/goods.js';
import { signals } from './pings.js';

const eb = (n) => `${Number(n).toLocaleString('en-US')}eb`, esc = (t) => foundry.utils.escapeHTML(String(t ?? ''));
const HEAD = { ready: "Order's ready", found: 'Found it', arrived: 'Delivered', sold: 'Handed over', lost: 'It fell through', contact: 'New contact' };
const ICON = { weapons: 'fa-gun', armor: 'fa-vest', gear: 'fa-toolbox', chrome: 'fa-microchip', net: 'fa-network-wired' };
let session = [], mark = null, soon = null, first = true;
const all = (since) => newsFor({ orders: visibleOrders(), contacts: contacts() }, { userId: game.user.id, actorIds: myFixers().map((f) => f.actorId), since, eb, goods: goodsState, name: (id) => game.actors.get(id)?.name ?? 'Someone',
  merchant: (id) => { const m = merchantById(id); return m && { name: m.name, hello: helloOf(m), who: levelLabel(m), trade: TRADES[m.trade].label, icon: ICON[m.trade] }; } });

/** Where a line of news leads. Deck: a new merchant's own shelf. */
export const newsAt = (n) => ({ tab: n.tab, ...(n.orderId ? { orderId: n.orderId } : {}), ...(n.merchantId && game.modules.get('raven-os-interface-core')?.api?.deck?.on ? { merchantId: n.merchantId } : {}) });
/** This session's news, newest first, for the console. */
export const news = () => session;
export function putAway() { session = []; document.getElementById('rfx-fanfare')?.remove(); }
/** "Go see them" and "Pay" are only true until it's done, and a deal can be taken back: take a card away once it is no longer true. */
function stale() { const el = document.getElementById('rfx-fanfare'); if (!el) return; const now = new Set(all(0).map((n) => n.id));
  if (shown.every((n) => !now.has(n.id))) el.remove(); else for (const [i, n] of shown.entries()) if (!now.has(n.id)) el.querySelector(`[data-go="${i}"]`)?.closest('article')?.remove(); }
let shown = [];
/** Anything new since this player last looked? The very first look only learns how things are. */
export function watchNews(open, delay = 400) {
  if (game.user.isGM) return; clearTimeout(soon);
  soon = setTimeout(async () => {
    try {
      stale(); const known = new Set(all(0).map((n) => n.id)); session = session.filter((n) => known.has(n.id));
      const saved = game.user.flags?.[MOD]?.newsAt, since = Math.max(saved ?? 0, mark ?? 0), fresh = all(since), late = first; first = false;
      if (!fresh.length) { if (saved === undefined) { mark ??= 0; await game.user.update({ [`flags.${MOD}.newsAt`]: 1 }); } return; }
      mark = fresh.at(-1).at; await game.user.update({ [`flags.${MOD}.newsAt`]: mark });
      if (saved === undefined) return;
      session = [...fresh.toReversed(), ...session.filter((n) => !fresh.some((f) => f.id === n.id))].slice(0, 12);
      Hooks.callAll(`${MOD}.changed`);
      for (const n of fresh) if (n.kind === 'contact') Hooks.callAll(`${MOD}.ping`, { kind: 'contact', tab: 'contacts', orderId: n.id, text: `${n.title} is a contact now.`, open: () => open(newsAt(n)) });
      // What is only good to know waits in Recent on Home; a card over the map is for a decision or a deal that fell through, unless the user wants them all.
      const up = fresh.filter((n) => signals()?.shows(['ready', 'found', 'lost'].includes(n.kind)) ?? true); signals()?.play(fresh.some((n) => ['ready', 'found', 'lost'].includes(n.kind)) ? 'alert' : fresh.some((n) => n.kind === 'contact') ? 'message' : 'done');
      if (setting('pings') !== false && up.length) fanfare(up, open, late);
    } catch (e) { warn('news', e); }
  }, delay);
}
function fanfare(list, open, late) {
  document.getElementById('rfx-fanfare')?.remove(); shown = list;
  const el = document.createElement('section'); el.id = 'rfx-fanfare'; el.className = list.some((n) => n.kind === 'contact') ? 'contact' : list.every((n) => n.kind === 'lost') ? 'lost' : list.some((n) => n.kind === 'found') ? 'found' : ''; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'News from the Fixer');
  const card = (n, i) => (n.kind === 'contact' ? `<article class="who"><span class="sign"><i class="fa-solid ${ICON[Object.keys(TRADES).find((k) => TRADES[k].label === n.trade)] ?? 'fa-user-secret'}" aria-hidden="true"></i></span><div><small>${HEAD.contact}${n.preview ? ' · preview' : ''}</small><h2>${esc(n.title)}</h2><p>${esc(n.trade)} · ${esc(n.who)}</p><blockquote>“${esc(n.text)}”</blockquote><button type="button" data-go="${i}">See what they have</button></div></article>`
    : `<article class="${n.kind}"><img src="${esc(n.img)}" alt=""><div><small>${HEAD[n.kind]}${n.preview ? ' · preview' : ''}</small><h3>${esc(n.title)}</h3>${n.kind === 'found' ? `${n.text ? `<blockquote>${esc(n.text)}</blockquote>` : ''}<p>${esc(n.extra)}</p>` : `<p>${esc(n.text)}</p>`}<button type="button" class="${n.go ? 'main' : ''}" data-go="${i}">${esc(n.go ?? 'Show me')}</button></div></article>`);
  el.innerHTML = `<header><b>${late ? 'While you were out' : 'Just in'}</b><button type="button" data-shut aria-label="Close">×</button></header>${list.map(card).join('')}`;
  for (const img of el.querySelectorAll('img')) img.addEventListener('error', () => img.remove());
  el.addEventListener('click', (ev) => { const b = ev.target.closest('button'); if (!b) return; el.remove(); if (b.dataset.go) { const n = list[Number(b.dataset.go)]; open(newsAt(n)); } });
  document.body.append(el);
  if (!signals()) try { if (CONFIG.sounds?.notification) foundry.audio.AudioHelper.play({ src: CONFIG.sounds.notification, volume: 0.4, autoplay: true, loop: false }, false); } catch { /* a card without a sound is still a card */ }
}
