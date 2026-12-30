/**
 * ui/job-source.js — where a thing comes from: his own, a contact, a search, or keeping an eye out; and the Watch list.
 */
import { leadTable } from '../foundry/config.js';
import { cached } from '../foundry/catalogue.js';
import { operatorRank } from '../foundry/crew.js';
import { append, hasRecord } from '../foundry/store.js';
import { categoryOf } from '../core/prices.js';
import { fixerSourcingHours, askSaves } from '../core/hours.js';
import { merchantById } from '../foundry/merchants.js';
import { tradeOf, knows, leftOf, extraGone, askedThisWeek } from '../core/merchants.js';
import { OPEN_SOURCE } from '../core/source.js';
import { leadHours } from '../core/transit.js';
import { trusts } from '../foundry/people.js';
import { ownChoices } from '../foundry/own.js';
import { watches, eyeOf, watchFor, keepWatching, stopWatching } from '../foundry/watch.js';
import { ownText, special } from '../core/own.js';
import { STATE, actionsFor, handoffsOf } from '../core/orders.js';
import { isList, lineText } from '../core/requisition.js';
import { openLines, canChoose } from '../core/job.js';
import { beyondReach } from '../core/settlement.js';
import { eb, selfOrder, OPEN_FOR_DEAL, DONE, workThen, onTrack, eyesOf } from './common.js';

/** What the page shows. Part of the window (app.js): `this` is the window. */
export const sourceView = {
  /** Everywhere the goods for this job could come from right now, quickest first: only what is open. */
  _sources(o) { return this._ways(o).filter((s) => !s.no); },
  /** The same with what is closed, and why (`no`). His own things first, then who has it, who asks around, and an ordinary search. */
  _ways(o) {
    const cap = beyondReach(o.line.unitPrice, operatorRank(game.actors.get(o.fixerActorId))), M = this.market, out = [{ ...OPEN_SOURCE, key: 'open', ...(cap === null ? {} : { no: `Beyond your reach: you can find things up to ${eb(cap)} an item.` }) }];
    let category; try { category = categoryOf(o.line.unitPrice); } catch { return out; }
    const known = cached().find((p) => p.uuid === o.line.uuid), product = known ?? { type: o.line.type };
    if (known && (onTrack(o) || !o.live)) out.push(...ownChoices(o, known));
    for (const m of M?.list ?? []) {
      if (!knows(M.contacts.find((c) => c.merchantId === m.id && c.actorId === o.fixerActorId), o.live) || tradeOf(product) !== m.trade) continue;
      const line = M.shelves.get(m.id)?.find((l) => l.uuid === o.line.uuid), at = { merchantId: m.id, week: M.week, name: m.name };
      if (line && leftOf(line, m.id, M.week, M.orders) >= o.line.qty) out.push({ kind: 'shelf', ...at, key: `shelf:${m.id}`, ...(cap === null || trusts(o.fixerActorId, m.id) ? {} : { no: `And won't part with it: ${m.name} sells a piece like this only to somebody they trust.` }) });
      else if (cap === null && askSaves(category) && !askedThisWeek(o.fixerActorId, m.id, M.week, M.orders)) out.push({ kind: 'ask', ...at, key: `ask:${m.id}` });
    }
    const rank = { own: 0, shelf: 1, ask: 2, open: 3 };
    return out.sort((a, b) => !!a.no - !!b.no || rank[a.kind] - rank[b.kind]);
  },
  /**
   * The source picked for a job that has not been sent. A favour is only picked when he chose it or haggled there: he gets one a week from each.
   * Something of his own is never picked for him. null: nothing is open, or he has to say it himself. What he picked by hand and is gone, or is
   * not the same any more, never turns into something else: he picks again.
   */
  _chosen(o, list = this._sources(o)) {
    const b = Object.values(o.tries ?? {}).find((t) => t.won) ?? o.haggle.buy; if (this._eyePicked(o)) return null;
    if (this.from.has(o.id)) return list.find((s) => s.key === this.from.get(o.id)) ?? null;
    return (b?.won && b.merchantId ? list.find((s) => s.merchantId === b.merchantId) : null) ?? (b?.won ? null : list.find((s) => s.kind === 'shelf')) ?? list.find((s) => s.kind === 'open') ?? null;
  },
  /** May this job wait until there is a way? On Deck, for somebody else's job that has no source yet. */
  _mayWait(o) { return !isList(o) && !selfOrder(o) && hasRecord() && [STATE.REQUESTED, STATE.ACCEPTED].includes(o.state) && !o.source; },
  /** "Keep an eye out" is what he picked, or what he is doing: then no other way is picked for him. */
  _eyePicked(o) { return this._mayWait(o) && (this.from.get(o.id) === 'wait' || (!this.from.has(o.id) && !!eyeOf(o.id))); },
  /** The choice of source on a job, for the Fixer whose job it is. null when there is only one way, it is open, and it is the one he has. */
  _sourceView(o) {
    const list = this._ways(o), on = this._chosen(o, list.filter((s) => !s.no)); const wait = this._mayWait(o); if (list.length < 2 && !list[0].no && on && !wait) return null;
    const hours = (s) => (o.npc ? handoffsOf(o.npc) : [onTrack(o) ? 'collection' : 'delivery']).map((h) => fixerSourcingHours(categoryOf(o.line.unitPrice), { delivery: h === 'delivery', qty: o.line.qty, source: s.kind })), some = o.line.qty > 1;
    const own = (s) => ({ text: `You have ${some ? (s.no ? 'some' : o.line.qty) : 'one'} ${s.place}`, says: null, tell: s.no ? null : [special(s.items, o.line.name) ? `${ownText(s.items, o.line.name)}.` : '', s.sure ? '' : 'Only the name says it is the same thing: look at it before you give it away.', s.shared ? 'Others use this place too.' : ''].filter(Boolean).join(' ') || null, when: 'ready at once', title: 'That very item goes to them, with what is fitted to it. If the deal falls through it goes back where it was.' });
    const eye = wait ? [{ key: 'wait', on: this._eyePicked(o), no: null, when: 'free, it stays on the job', text: 'Keep an eye out', says: null, tell: 'Nothing is spent or set aside. You hear when there is a way.', title: 'You hear when somebody you know has one for you, or one turns up on you or in a place you can use. A search you pay hours for never starts by itself.' }] : [];
    return { id: o.id, options: [...list.map((s) => ({ key: s.key, on: s === on, no: s.no ?? null, ...(s.kind === 'own' ? own(s) : { text: s.kind === 'open' ? 'Ordinary search' : s.kind === 'shelf' ? `${s.name} has it` : `${s.name} asks around`,
      says: s.kind === 'open' || s.no ? null : s.kind === 'shelf' ? (some ? 'Got all of that right here.' : 'Got one right here.') : 'Nothing left here, but I can call around.',
      when: workThen(`${[...new Set(hours(s))].join(' or ')}h of work`, leadHours(categoryOf(o.line.unitPrice), s.kind, leadTable())), title: s.kind === 'open' ? 'You look for it yourself, wherever it can be found.' : s.kind === 'shelf' ? 'From the shelf: nothing to search for.' : `Halves the search for up to five of them. ${s.name} does this for you once a week.` }) })), ...eye] };
  },
  /** Where the goods of a sent job come from, for its Fixer and the GM. */
  _sourceNote(o) {
    const s = o.source; if (!s || s.kind === 'open') return null;
    if (s.kind === 'own') { const his = s.from === o.fixerActorId, over = DONE.has(o.state); return `${ownText(s.items, o.line.name)}, ${his ? (game.user.isGM ? 'off their own sheet' : 'your own') : `out of ${game.actors.get(s.from)?.name ?? 'a place that is gone'}`}.${over ? '' : ' It goes back there if the deal falls through.'}`; }
    const name = merchantById(s.merchantId)?.name ?? 'a merchant who is gone'; return s.kind === 'shelf' ? `From ${name}'s shelf.` : `${name} asked around.`;
  },
  /** For the buyer, before he pays and after: what exactly it is, when it is more than a plain one from the catalogue. */
  _exactNote(o) { const l = o.exact?.items; return !l || o.fixerUserId === game.user.id || !special(l, o.line.name) ? null : `${l.length > 1 ? 'These very ones' : 'This very one'}: ${ownText(l, o.line.name)}.`; },
  /** He won an extra one: is it still on the shelf? The reason when it is not. The shelf of another week is the executor's to look at. */
  _extraShut(o) { const line = o.lines ? o.lines.find((l) => l.id === o.extraPart) : null, s = line ? line.source : o.source, M = this.market; if (s?.kind !== 'shelf' || s.week !== M?.week || !M.shelves.has(s.merchantId) || !extraGone(o, { shelf: M.shelves.get(s.merchantId), orders: M.orders })) return null; return `${merchantById(s.merchantId)?.name ?? 'They'} ${merchantById(s.merchantId) ? 'has' : 'have'} no more than the ${(line ?? o.line).qty} you need. Your Haggle still counts: take the money off.`; },
  /** The order with the deal and the source the player has picked but not sent yet. */
  _picked(o) { return OPEN_FOR_DEAL.has(o.state) && !o.source && !isList(o) && !o.of ? this._withTry({ ...o, deal: this.extra.has(o.id) ? 'extra' : 'off', source: this._chosen(o) }) : o; },
  /** May he keep an eye out for one thing of this job (0.27.0)? As long as he can choose where it comes from. */
  _mayWatch(o) { return isList(o) && hasRecord() && o.fixerUserId === game.user.id; },
  /** What turned up on somebody's shelf, the most of it first. Something of his own is never picked for him. */
  _leadOf(w) { return [...w.fresh].filter((x) => x.kind === 'shelf').sort((a, b) => b.ok - a.ok)[0] ?? null; },
  /** A way picked by hand, for a whole thing or for one part of it (`<job>/<thing>#<part>`). */
  _pickWay(name, value) {
    const [, id, part, slot = 0] = /^(.+)\/([^/#]+)(?:#(\d+))?$/.exec(name) ?? [], o = this._order(id), l = o && isList(o) ? openLines(o).find((x) => x.id === part) : null; if (!l) return; this._pin(o, l);
    const some = /^some:(\d+):(.+)$/s.exec(value); if (some) this._takeSome(o, l, Number(slot), Number(some[1]), some[2]); else this.picks.set(name, value);
  },
  /** The page had divided it by itself, for what turned up: from here on that is what he has picked, so changing one part leaves the others alone. */
  _pin(o, l) { const s = this._splitOf(o, l), k = `${o.id}/${l.id}`; if (s.length < 2 || this.splits.has(k)) return; const D = this._draft(o); for (const x of D.open.filter((y) => y.id === l.id)) { const w = D.picks.get(x.key); if (w) this.picks.set(`${o.id}/${x.key}`, w.key); } this.splits.set(k, s); },
  /** What he picked by hand for a thing is forgotten: the page goes by what there is again. */
  _unpick(id, part) { for (const k of [...this.picks.keys()]) if (k === `${id}/${part}` || k.startsWith(`${id}/${part}#`)) this.picks.delete(k); this.splits.delete(`${id}/${part}`); },
  async _watchParts(id, parts) { const said = []; for (const part of parts) { const o = this._order(id), l = o && openLines(o).find((x) => x.id === part); if (!l) continue; await watchFor({ actorId: o.fixerActorId, item: l, orderId: id, part }); this._unpick(id, part); this.itemOpen.delete(`${id}/${part}`); said.push(lineText(l)); } return said.join(', '); },
};
/** What its buttons do. `this` is the window. */
export const sourceDoes = {
  /* ---- keeping an eye out (0.23.0): free, and nothing is locked in ---- */
  /** On a job. An NPC's offer he has not answered is taken with it: the client waits for him. */
  eye(ev, el) { return this._do(async () => {
    const o = this._order(el.dataset.id), can = o ? actionsFor(o, { userId: game.user.id }) : []; if (!o || !this._mayWait(o) || !['take', 'handover', 'fulfil'].some((a) => can.includes(a))) throw new Error('That job has changed. Nothing was sent.');
    if (can.includes('take')) await append('take', o.id, {}, 0, `Accepted ${o.npc.name}'s offer for ${o.line.name} ×${o.line.qty}.`);
    await watchFor({ actorId: o.fixerActorId, item: o.line, orderId: o.id }); this.from.delete(o.id); return `You keep an eye out for ${o.line.name}. Nothing was spent.`; }); },
  /** On a job for several things: everything he picked it for, one watch each. Nothing is bought with this button. */
  eyeList(ev, el) { return this._do(async () => {
    const id = el.dataset.id, o = this._order(id), can = o ? actionsFor(o, { userId: game.user.id }) : []; if (!o || !this._mayWatch(o) || !(can.includes('take') || canChoose(o))) throw new Error('That job has changed. Nothing was sent.');
    const D = this._draft(o), parts = eyesOf(D); if (!parts.length || D.draft.length) throw new Error('Something changed a moment ago. Nothing was sent: look at it again.');
    if (can.includes('take')) { await append('take', id, {}, 0, `Accepted ${o.npc.name}'s offer for ${o.line.name}.`); for (let i = 0; i < 20 && this._order(id)?.state !== STATE.ACCEPTED; i++) await new Promise((r) => { setTimeout(r, 100); }); }
    return `You keep an eye out for ${await this._watchParts(id, parts)}. Nothing was spent.`; }); },
  eyeKeep(ev, el) { return this._do(async () => { const w = eyeOf(el.dataset.id) ?? watches().find((x) => x.id === el.dataset.id); if (!w) throw new Error('That is not on your Watchlist any more.'); await keepWatching(w.id); if (w.part) this._unpick(w.order, w.part); if (w.order) this.from.delete(w.order); return 'You go on watching. You hear when there is something new.'; }); },
  eyeStop(ev, el) { return this._do(async () => { const w = eyeOf(el.dataset.id) ?? watches().find((x) => x.id === el.dataset.id); if (!w) throw new Error('That is not on your Watchlist any more.'); await stopWatching(w.id); if (w.part) this._unpick(w.order, w.part); if (w.order) this.from.delete(w.order); this.deckOpen = !!w.order && this.tab !== 'watch'; return w.order ? `You stopped watching for ${w.item.name}. The job is still yours: choose where it comes from.` : el.dataset.got ? `${w.item.name} is off your Watchlist.` : `You stopped watching for ${w.item.name}.`; }); },
  watchPick(ev, el) { this.watchSel = el.dataset.id; this.deckOpen = true; this.status = ''; this.render(); },
  watchAdd(ev, el) { return this._do(async () => { const p = cached().find((x) => x.uuid === el.dataset.uuid); if (!p) throw new Error('That is not in the catalogue any more.'); await watchFor({ actorId: this.actorId, item: p }); return `${p.name} is on your Watchlist. It is free, and only you see it.`; }); },
  /** To where it is: the job, the Shop, the stash or car, or his own sheet. Nothing is taken or bought by this. */
  watchGo(ev, el) { const { to, id } = el.dataset, w = watches().find((x) => x.id === id);
    if (to === 'list') { this.watchSel = watches(this.actorId).find((x) => !x.of && !x.order && x.item.uuid === id)?.id ?? null; this.tab = 'watch'; this.deckOpen = true; this.status = ''; return this.render(); }
    if (!w) return this._say('That is not on your Watchlist any more.');
    if (to === 'job') { this.tab = 'desk'; this.jumpTo = w.order; this.status = ''; return this.render(); }
    if (to === 'shop') { Object.assign(this, { tab: 'shop', search: '', type: 'all', picked: w.item.uuid, qty: 1, routeId: null, status: '', deckOpen: true }); return this.render(); }
    const a = game.actors.get(to); if (!a?.isOwner) return this._say('You can\'t open that place any more.'); a.sheet?.render(true); },
};
