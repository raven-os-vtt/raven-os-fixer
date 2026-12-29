/**
 * foundry/watch.js — Watchlists in this world (0.23.0; the rules are in core/watch.js).
 *
 * Every record is a page in the outbox of the player it belongs to, so it needs no GM to be there, and nobody else can write it. A player's own browser
 * looks after his own watches: it compares, marks what he was told, and takes away what is over. Nothing is ever sent to anybody: who is meant by a
 * `wanted` finds it, and looks in his own places only. What he finds is his to tell; it is written down nowhere but in his own private record.
 */
import { MOD, warn, liveAllowed } from './config.js';
import { outboxOf, visibleOrders, allOrders, isOurs } from './store.js';
import { outboxId, stableId } from '../core/ids.js';
import { products, lookup } from './catalogue.js';
import { charactersOf, myFixers, groups, identity, operatorRank } from './crew.js';
import { contacts, merchants, shelf, campaignWeek } from './merchants.js';
import { trusts } from './people.js';
import { mayTakeFrom } from './own.js';
import { STATE } from '../core/orders.js';
import { purchaseUnit } from '../core/prices.js';
import { beyondReach } from '../core/settlement.js';
import { tradeOf, knows, leftOf } from '../core/merchants.js';
import { readWatch, readWanted, presence, together, markOf, step, seenAll, oppText, whereText, meant, WATCH_MAX } from '../core/watch.js';

const raw = (i) => (typeof i?.toObject === 'function' ? i.toObject() : i), me = () => game.user.id;
const box = () => outboxOf(me());
const pagesOf = (journal, key, read) => (journal ? [...journal.pages].map((p) => { const r = read(p.flags?.[MOD]?.[key]); return r && { ...r, id: p.id, page: p }; }).filter(Boolean) : []);
const saved = () => pagesOf(box(), 'watch', readWatch);
/** A job that still waits for him to say where it comes from. Sent but not begun: it may come back to him, so the watch rests and stays. */
const OPEN = new Set([STATE.REQUESTED, STATE.ACCEPTED, STATE.REVISED, STATE.APPROVAL]);
const resting = (o) => o.state === STATE.READY || (OPEN.has(o.state) && !!o.source);

/* ---------------- what others let him know ---------------- */

const alive = (o) => !!o && (OPEN.has(o.state) || resting(o));
/**
 * What somebody in a crew with one of this player's characters is looking for, for each character it is meant for: [{ id, by, actorId, item }].
 * A `wanted` counts only while the watch it belongs to stands and points at it, and the job behind that is still open: so one write ends it for everybody,
 * also when tidying up fails, or its owner is not there. The same item for a job and for himself is one request. Nothing else of theirs is passed on.
 */
export function crewWants() {
  const mine = charactersOf(), out = new Map(); if (!mine.length) return []; const crews = groups().list; let jobs = null;
  for (const u of game.users) {
    if (u.isGM || u.id === me()) continue; const j = outboxOf(u.id); if (!isOurs(j) || j.id !== outboxId(u.id)) continue; const theirs = pagesOf(j, 'watch', readWatch);
    for (const w of pagesOf(j, 'wanted', readWanted)) { if (w.page._stats?.lastModifiedBy !== u.id || !identity(u.id, w.actorId).ok) continue;
      const of = theirs.find((x) => x.share === w.id && x.actorId === w.actorId && x.item.uuid === w.item.uuid); if (!of) continue;
      if (of.order) { jobs ??= new Map(allOrders().map((o) => [o.id, o])); if (!alive(jobs.get(of.order))) continue; }
      for (const a of mine) if (meant(w, { by: { userId: u.id }, me: { userId: me(), actorId: a.id } }, crews)) { const id = stableId('want', w.actorId, w.item.uuid); if (!out.has(`${id}/${a.id}`)) out.set(`${id}/${a.id}`, { id, by: w.actorId, actorId: a.id, item: w.item }); } }
  }
  return [...out.values()];
}
/** For whoever asked: does her Fixer keep an eye out for it? Yes or no, and never what he found, where he looks or whom he told. */
export function eyeKept(o) {
  if (!o.fixerUserId || o.fixerUserId === me() || !OPEN.has(o.state) || o.source) return false; const j = outboxOf(o.fixerUserId);
  return isOurs(j) && j.id === outboxId(o.fixerUserId) && pagesOf(j, 'watch', readWatch).some((w) => w.order === o.id && w.actorId === o.fixerActorId);
}
/** Whom this character can let know: everybody else in a crew with him. */
export function crewmates(actorId) {
  const out = new Map(); for (const g of groups().list) if (g.members.some((m) => m.userId === me() && m.actorId === actorId)) for (const m of g.members) if (m.actorId && m.userId !== me() && m.actorId !== actorId && game.actors.get(m.actorId)) out.set(m.actorId, game.actors.get(m.actorId).name);
  return [...out].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
}

/* ---------------- what he could get ---------------- */

/** Everything this character could get it from right now, in his own places and from his own contacts. `order`: the job it is for. null: nobody sells such a thing here any more. */
async function oppsFor(id, actorId, item, order = null) {
  await products(); const cat = lookup(), product = cat.get(item.uuid); if (!product) return null;
  const qty = order?.line.qty ?? 1, need = qty * purchaseUnit(product).size, places = [];
  for (const a of game.actors) { if (!mayTakeFrom(a, actorId, me())) continue; const items = [...a.items]; if (!items.some((i) => i.type === product.type)) continue;
    const found = presence(product, need, items.map(raw), { mod: MOD, cat, give: !!order, worn: a.type === 'character' }); if (found.length) places.push({ id: a.id, name: a.name, found }); }
  const out = together(id, places); if (!myFixers().some((f) => f.actorId === actorId)) return out;
  // A Fixer hears what is on the shelves of people he knows. Beyond his reach only of who trusts him. That a search is possible, or that somebody could ask around, was so all along: it calls nobody.
  const far = beyondReach(product.price, operatorRank(game.actors.get(actorId))) !== null, live = order ? order.live : liveAllowed([actorId]), week = campaignWeek(), all = contacts(), orders = allOrders();
  for (const m of merchants()) {
    if (tradeOf(product) !== m.trade || !knows(all.find((c) => c.merchantId === m.id && c.actorId === actorId), live) || (far && !trusts(actorId, m.id))) continue;
    const line = (await shelf(m, week)).find((l) => l.uuid === product.uuid); if (line && leftOf(line, m.id, week, orders) >= qty) out.push({ k: markOf(id, 'shelf', m.id), kind: 'shelf', n: 1, ok: 1, sure: true, who: m.name, merchantId: m.id, at: [], text: item.name });
  }
  return out;
}

/* ---------------- looking ---------------- */

let state = [], tellers = { tell: () => {}, redraw: () => {} }, soon = null, busy = null, again = false;
/** This player's watches as the last look found them: [{ id, actorId, item, order, of, by, share, to, opps, fresh, there, gone }]. */
export const watches = (actorId = null) => state.filter((s) => !actorId || s.actorId === actorId);
/** The watch on a job, or null. `hit`: why it calls him, in a sentence. */
export const eyeOf = (orderId) => state.find((s) => s.order === orderId) ?? null;
/** Would anything be looked at when this item changes? */
export const watched = (item) => !!item?.parent && state.some((s) => s.item.type === item.type && mayTakeFrom(item.parent, s.actorId, me()));
export function startWatch(t) { tellers = { ...tellers, ...t }; lookSoon(1500); }
/** Something changed: look again once the burst is over. */
export function lookSoon(ms = 350) { if (game.user.isGM) return; clearTimeout(soon); soon = setTimeout(() => lookNow().catch((e) => warn('Watchlist', e)), ms); }
/** One look at a time; whoever asks in the middle of one gets another after it. */
export function lookNow() {
  if (game.user.isGM) return Promise.resolve();
  if (busy) { again = true; return busy; }
  busy = (async () => { do { again = false; await once(); } while (again); })().finally(() => { busy = null; }); return busy;
}
/** Do it, and look whether it is so. A request can fail before it is done, or be done and never answered: only what stands in the world counts. */
async function sure(act, so, else_) { let why = null; try { await act(); } catch (e) { why = e; } if (!so()) { if (why) warn('Watchlist', why); throw new Error(`That did not go through. ${else_} Try again.`); } }
/** Tidying up a shared record nobody reads any more. If it fails, the next look does it. */
const tidy = async (page) => { try { await page?.delete(); } catch { /* gone already, or next time */ } };
let line = Promise.resolve(); const inLine = (fn) => { const p = line.then(fn); line = p.catch(() => {}); return p; }; // one change of his at a time: two quick clicks are two steps
async function once() {
  if (!box()) { state = []; return; } // no GM has been here since this player was added: there is nowhere to keep anything yet
  for (const p of pagesOf(box(), 'wanted', (x) => x ?? null)) if (!saved().some((w) => w.share === p.id)) await tidy(p.page); // left behind by a change that broke off
  const mine = saved(), wants = crewWants(), chars = new Set(charactersOf().map((a) => a.id)), orders = visibleOrders(), out = [], now = Date.now();
  for (const w of wants) if (!mine.some((m) => m.of === w.id && m.actorId === w.actorId)) { // new to him: what he has already is no news, the card says it
    const id = stableId('follow', w.actorId, w.id), opps = await oppsFor(id, w.actorId, w.item) ?? [], marks = seenAll([], opps); try { await write(id, { v: 1, actorId: w.actorId, item: w.item, order: null, of: w.id, share: null, since: 0, seen: marks, told: marks }); } catch (e) { warn('Watchlist', e); continue; } const p = box()?.pages.get(id); if (p) mine.push({ ...readWatch(p.flags[MOD].watch), id, page: p });
  }
  for (const w of mine) {
    if (!game.actors.get(w.actorId)) { await over(w); continue; }
    if (!chars.has(w.actorId)) continue; // not his to play any more: it rests, and nobody reads what it shared (crewWants)
    const want = w.of ? wants.find((x) => x.id === w.of && x.actorId === w.actorId) : null, o = w.order ? orders.find((x) => x.id === w.order) : null;
    if (w.of ? !want : w.order && !alive(o)) { await over(w); continue; } // taken back, or the job has gone on or ended
    const item = want?.item ?? w.item, opps = o && resting(o) ? [] : await oppsFor(w.id, w.actorId, item, o), s = opps && !(o && resting(o)) ? step(w, opps, now) : { seen: w.seen, told: w.told, fresh: [], tell: [], changed: false };
    if (s.changed) { const p = () => box()?.pages.get(w.id), at = (k) => JSON.stringify(readWatch(p()?.flags?.[MOD]?.watch)?.[k]); if (!p()) continue;
      try { await sure(() => p().update({ [`flags.${MOD}.watch.seen`]: s.seen, [`flags.${MOD}.watch.told`]: s.told }), () => at('told') === JSON.stringify(s.told), 'The marks were not saved.'); } catch { if (!p()) continue; s.tell = []; } } // not written down is not said: the next look says it
    const share = w.share ? readWanted(box()?.pages.get(w.share)?.flags?.[MOD]?.wanted) : null, how = { name: item.name, me: w.actorId, qty: o?.line.qty ?? 1 }, say = (x) => oppText(x, how), words = (x) => ({ ...x, say: say(x), where: whereText(x, how) });
    const one = { id: w.id, actorId: w.actorId, item, order: w.order, of: w.of, by: want?.by ?? null, since: w.since, to: share?.to ?? [], price: lookup().get(item.uuid)?.price ?? null, gone: !opps, fresh: s.fresh.map(words), there: (opps ?? []).filter((x) => x.ok > 0 && !s.fresh.includes(x)).map(words) };
    one.hit = one.fresh.length ? one.fresh.map((x) => x.say).join(' ') : null; out.push(one);
    const tell = w.order || w.of ? s.tell : s.tell.filter((x) => x.kind === 'shelf' || x.at.some((a) => a.id !== w.actorId)); // what he looks for himself and has on him now, he put there: no message about that
    if (tell.length) try { tellers.tell({ ...one, news: tell.map(say).join(' ') }); } catch (e) { warn('Watchlist', e); }
  }
  const was = JSON.stringify(state); state = out; if (JSON.stringify(out) !== was) tellers.redraw();
}

/* ---------------- what he does ---------------- */

const mineOnly = (id) => { const w = saved().find((x) => x.id === id && !x.of); if (!w) throw new Error('That is not on your Watchlist any more.'); return w; };
async function write(id, watch) {
  const b = box(); if (!b) throw new Error('Your Fixer record has not been set up yet. It is created the next time a GM is connected.');
  if (b.pages.get(id)) return false;
  await sure(() => JournalEntryPage.create({ _id: id, name: 'watch', type: 'text', text: { content: '' }, flags: { [MOD]: { watch } } }, { parent: b, keepId: true }), () => !!box().pages.get(id), 'You are not watching for it yet.'); return true;
}
/** The end of a watch: his own record goes first. With it the sharing is over for everybody (crewWants); the shared page is only tidied up after that. */
async function remove(w) { const page = () => box()?.pages.get(w.id), share = w.share ? box()?.pages.get(w.share) : null; await sure(async () => { await page()?.delete(); }, () => !page(), `You are still watching${share ? ', and your crew still sees it' : ''}.`); await tidy(share); }
const over = (w) => remove(w).catch(() => {}); // his browser tries again at the next look
/** The one place an id comes from: the same wish twice is one record. */
const idFor = (actorId, uuid, orderId) => stableId('watch', me(), actorId, orderId ?? uuid);
/** Watch for something, for himself or for a job. What is there already is no reason to call him. Returns false when he was watching already. */
export async function watchFor({ actorId, item, orderId = null }) {
  if (!identity(me(), actorId).ok) throw new Error('You can\'t do that as that character.');
  const o = orderId ? visibleOrders().find((x) => x.id === orderId) : null; if (orderId && !(o && o.fixerUserId === me() && o.fixerActorId === actorId && OPEN.has(o.state))) throw new Error('That job has changed. Nothing was sent.');
  if (saved().filter((w) => !w.of).length >= WATCH_MAX) throw new Error(`You are watching for ${WATCH_MAX} things already. Take one off your Watchlist first.`);
  const id = idFor(actorId, item.uuid, orderId), { uuid, name, type, img } = item, opps = await oppsFor(id, actorId, item, o); if (!opps) throw new Error('That is not in the catalogue any more.');
  const marks = seenAll([], opps), made = await write(id, { v: 1, actorId, item: { uuid, name, type, img: img ?? '' }, order: orderId, of: null, share: null, since: Number(game.time?.worldTime) || 0, seen: marks, told: marks }); await lookNow(); return made;
}
export const watchingFor = (actorId, uuid) => state.some((s) => s.id === idFor(actorId, uuid, null));
/** Not this one: he goes on watching for the next. */
export const keepWatching = (id) => inLine(async () => { const w = mineOnly(id), s = state.find((x) => x.id === id), seen = seenAll(w.seen, [...(s?.fresh ?? []), ...(s?.there ?? [])]);
  await sure(() => box().pages.get(id).update({ [`flags.${MOD}.watch.seen`]: seen }), () => JSON.stringify(readWatch(box().pages.get(id)?.flags?.[MOD]?.watch)?.seen) === JSON.stringify(seen), 'It still waits for you.'); await lookNow(); });
/** Over: found, bought, or not wanted any more. */
export const stopWatching = (id) => inLine(async () => { await remove(mineOnly(id)); await lookNow(); });
/** Who may know that he is looking: 'crew', or characters. Nobody: his watch lets go of the shared record, and it is taken away. The pointer is always written first, so nothing is ever read that he does not see as shared. */
export const shareWatch = (id, to) => inLine(async () => {
  const w = mineOnly(id), may = new Set(crewmates(w.actorId).map((c) => c.id)), who = to === 'crew' ? 'crew' : [...new Set(to)].filter((x) => may.has(x)), none = who !== 'crew' && !who.length, page = (x) => box().pages.get(x), now = () => readWatch(page(id)?.flags?.[MOD]?.watch), old = w.share ? page(w.share) : null;
  const point = (x, else_) => sure(() => page(id).update({ [`flags.${MOD}.watch.share`]: x }), () => !!now()?.share === !!x, else_), meantFor = (x) => JSON.stringify(readWanted(page(x)?.flags?.[MOD]?.wanted)?.to) === JSON.stringify(who);
  if (none) { if (w.share) await point(null, 'They can still see it.'); await tidy(old); }
  else if (old) await sure(() => old.update({ [`flags.${MOD}.wanted.to`]: who }), () => meantFor(w.share), 'It is shared as it was.');
  else { if (!w.share) await point(foundry.utils.randomID(16), 'Nobody else sees it.'); // its id says nothing about the watch it belongs to
    const share = now().share; // his other browser may have been first: then it is that one
    await sure(() => JournalEntryPage.create({ _id: share, name: 'wanted', type: 'text', text: { content: '' }, flags: { [MOD]: { wanted: { v: 1, actorId: w.actorId, item: w.item, to: who } } } }, { parent: box(), keepId: true }), () => meantFor(share), 'Nobody else sees it.'); }
  await lookNow();
});
