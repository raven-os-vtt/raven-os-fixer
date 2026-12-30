/**
 * ui/page-shop.js — the Shop: the catalogue, one item in view, and the basket.
 */
import { setting, liveAllowed, dealTrack } from '../foundry/config.js';
import { products, cached, TYPE_LABEL, SELLABLE, priceTiers } from '../foundry/catalogue.js';
import { fixersFor, charactersOf, myFixers, needsPairing, identity } from '../foundry/crew.js';
import { append, allOrders } from '../foundry/store.js';
import { executorOnline } from '../foundry/executor.js';
import { availability } from '../core/routes.js';
import { categoryOf, purchaseUnit, lineTotal, TIER_LABELS } from '../core/prices.js';
import { fixerSourcingHours, retailHours } from '../core/hours.js';
import { merchants, campaignWeek, shelf, contacts } from '../foundry/merchants.js';
import { knows } from '../core/merchants.js';
import { watchingFor } from '../foundry/watch.js';
import { actionsFor } from '../core/orders.js';
import { isList, linePrice, listTotal, LIST_MAX } from '../core/requisition.js';
import { postList, noLists } from '../foundry/lists.js';
import { handover } from '../foundry/goods.js';
import { tellHandover } from '../core/handover.js';
import { registry } from '../foundry/registry.js';
import { eb, poss, plural } from './common.js';

/** What the page shows. Part of the window (app.js): `this` is the window. */
export const shopView = {
  /** Merchants, contacts and this week's shelves, read once per redraw. The catalogue is only loaded when a shelf is needed. */
  async _loadMarket(fixerChars) {
    this.market = { week: campaignWeek(), list: merchants(), contacts: [], orders: [], shelves: new Map() };
    if (!['desk', 'contacts', 'merchants', 'gm'].includes(this.tab) && !(this.tab === 'orders' && fixerChars.length)) return;
    const mine = new Set(fixerChars.map((f) => f.actorId)), M = this.market;
    M.contacts = contacts(); M.orders = allOrders(); if (mine.size && ['desk', 'orders'].includes(this.tab)) await products(); // his own things are matched with what was asked for
    const need = this.tab === 'merchants' ? M.list : this.tab === 'gm' ? [] : M.list.filter((m) => M.contacts.some((c) => c.merchantId === m.id && mine.has(c.actorId) && knows(c, false)));
    for (const m of need) M.shelves.set(m.id, await shelf(m, M.week));
  },
  async _shop(user, actor) {
    const list = await products(), tiers = await priceTiers();
    const fixers = fixersFor(user.id, actor?.id);
    const ctx = { fixers, overrides: setting('overrides'), options: { requireSources: setting('requireSources') } };
    const rows = [];
    for (const p of list) {
      if (this.type !== 'all' && p.type !== this.type) continue;
      const av = availability(p, ctx, registry);
      if (av.hidden) continue;
      const retail = av.offers.some((o) => o.kind === 'retail'), via = av.offers.filter((o) => o.kind !== 'retail');
      const chip = av.offers.length ? (retail ? { text: 'Retail', cls: 'ok', tip: 'You can order this yourself, online.' } : via.every((o) => o.beyond) ? { text: 'Ask a Fixer', cls: 'fixer', tip: "Beyond your Fixer's reach, but you can ask: they may have one, or know somebody who does." } : { text: 'Via a Fixer', cls: 'fixer', tip: 'Not in any shop. A Fixer can get it for you.' })
        : { text: av.review?.length ? `⚠ ${av.review.join(', ')}` : av.reason, cls: av.review?.length ? 'review' : 'none', tip: av.review?.length ? "Can't be sold until the GM has looked at it." : av.reason };
      if (av.needsApproval && av.offers.length) { chip.text += ' · GM approval'; chip.tip += ' The GM has to say yes first.'; }
      const unit = purchaseUnit(p);
      rows.push({ uuid: p.uuid, name: p.name, img: p.img, key: p.name.toLowerCase(), type: TYPE_LABEL[p.type] ?? p.type, price: Number.isSafeInteger(p.price) ? eb(p.price) : '?', unit: unit.size > 1 ? unit.label : '', chip, sel: p.uuid === this.picked, av, p });
    }
    let detail = null;
    const row = rows.find((r) => r.sel) ?? null;
    if (row) {
      const p = row.p, unit = purchaseUnit(p), offers = row.av.offers;
      // Where there is a choice, nothing is chosen for them.
      const offer = offers.find((o) => o.routeId === this.routeId) ?? (offers.length === 1 ? offers[0] : null);
      this.routeId = offer?.routeId ?? null;
      const total = offer ? lineTotal(offer.unitPrice, this.qty) : null;
      const cat = Number.isSafeInteger(p.price) ? categoryOf(p.price, tiers) : null;
      const fixer = offer?.fixerActorId ? fixers.find((f) => f.actorId === offer.fixerActorId) : null;
      const hours = offer ? (fixer ? fixerSourcingHours(cat, { qty: this.qty, delivery: fixer.actorId === actor.id || !(dealTrack() && liveAllowed([actor.id, fixer.actorId])) }) : retailHours()) : null;
      const named = (o) => fixers.find((f) => f.actorId === o.fixerActorId)?.name ?? o.label, own = retailHours(), handOff = liveAllowed([actor?.id]) && setting('handOff') !== false;
      const mineOf = (o) => !!actor && o?.fixerActorId === actor.id, self = mineOf(offer); // a Fixer who gets something for himself asks nobody
      detail = { kind: row.type, chip: row.chip, self, name: p.name, price: row.price, img: p.img, uuid: p.uuid, broken: row.av.review?.length ? row.av.review.join(', ') : null, source: p.source, pack: p.packLabel, category: cat ? TIER_LABELS[cat] : null,
        unit: unit.size > 1 ? `Sold as a ${unit.label}` : 'Sold singly', gets: this.qty * unit.size, qty: this.qty, reason: row.av.reason,
        choose: offers.length > 1 && !offer,
        routes: offers.map((o) => { const retail = o.kind === 'retail', price = eb(lineTotal(o.unitPrice, this.qty)); return { id: o.routeId, on: o.routeId === offer?.routeId, retail, label: retail ? 'Buy retail' : mineOf(o) ? 'Source it yourself' : `Ask ${named(o)}`, price: retail ? price : `up to ${price}`,
          cost: retail ? `${own} of your own work hour${own === 1 ? '' : 's'}` : mineOf(o) ? 'your own work hours, as any job does' : 'none of your work hours', how: retail ? 'You order it online yourself.' : mineOf(o) ? 'You find a seller and settle the price, on My orders.' : o.beyond ? `They see if they have one, or know somebody who does.${handOff && dealTrack() ? ' You pay last, with a click of your own.' : ''}` : handOff ? dealTrack() ? 'They find it for you. You pay last, with a click of your own.' : 'They find it for you. You pay when you both accept the Hand Off.' : 'They find it for you.' }; }),
        total: total === null ? null : eb(total), needsApproval: !!row.av.needsApproval,
        beyond: offer?.beyond ? (self ? `Beyond your reach (${eb(offer.beyond)} an item). You can't go looking for it: it takes a contact who trusts you with one on the shelf.` : `Beyond ${poss(named(offer))} reach (${eb(offer.beyond)} an item). You can ask. ${named(offer).split(' ')[0]} needs one of their own, or a contact who trusts them with one, so it may not work out.`) : null,
        time: offer && !offer.beyond ? (self ? `You spend up to ${hours} work hours on this` : fixer ? `${fixer.name} spends up to ${hours} work hours on this` : `Takes ${hours} of your own work hours (online order)`) : null,
        lead: offer && !offer.beyond ? this._leadLine(p.price) || null : null,
        account: offer && !fixer ? this._account(actor) : null, job: offer && !fixer ? this._jobLine(this._account(actor), hours) : null,
        button: offer && actor ? (self ? `Start on it · up to ${eb(total)}` : fixer ? `Ask ${fixer.name.split(' ')[0]} · up to ${eb(total)}` : `Buy · ${eb(total)}`) : null,
        fixerName: self ? null : fixer?.name ?? null };
      if (actor && !row.av.review?.length) detail.eye = { on: watchingFor(actor.id, p.uuid) };
    }
    this._rows = rows;
    const withFixer = actor ? fixers.filter((f) => f.actorId !== actor.id && !noLists([actor.id, f.actorId])) : [], basket = this._basketView(actor, withFixer);
    if (detail && withFixer.length && row.av.offers.some((o) => o.kind === 'fixer' && o.fixerActorId !== actor.id) && !row.av.review?.length) detail.inParts = this.qty > 1 && this.routeId?.startsWith('fixer:') && this.routeId !== `fixer:${actor.id}` ? { on: this.partsOk } : null;
    if (detail && withFixer.length && row.av.offers.some((o) => o.kind === 'fixer' && o.fixerActorId !== actor.id) && !row.av.review?.length) detail.toList = { on: this.basket.some((x) => x.uuid === row.uuid) };
    const noFixers = !fixers.length, pairing = !!actor && noFixers && needsPairing(user.id, actor.id);
    // What this player can really do here, said before anything is picked.
    const hint = !actor ? 'You can look around: pick something to see what it is and what it costs. Ordering has to wait until one of your characters is set up to shop.'
      : `Pick something on the left. Anything up to 100eb you can buy yourself${!noFixers ? '; your crew\'s Fixer can get more.' : pairing ? '. For more, your GM first has to say which of your characters is in the crew.' : '. For more you need a Fixer in your crew, and none is set up yet.'}`;
    return { basket, rows: rows.map(({ av, p, ...r }) => r), count: rows.length, detail, hint, search: this.search,
      types: [{ id: 'all', label: 'Everything', sel: this.type === 'all' }, ...SELLABLE.map((t) => ({ id: t, label: TYPE_LABEL[t], sel: this.type === t }))],
      noFixers, needsPairing: pairing };
  },
  /** The list a buyer is putting together for one Fixer. null while there is nothing on it. */
  _basketView(actor, fixers) {
    this.basketShown = null; if (!this.basket.length || !fixers.length) return null; if (!fixers.some((f) => f.actorId === this.basketTo)) this.basketTo = fixers.length === 1 ? fixers[0].actorId : null;
    const lines = this.basket.map((x) => { const p = cached().find((y) => y.uuid === x.uuid); return { ...x, name: p?.name ?? 'Something that is gone', img: p?.img, unitPrice: p?.price ?? 0, gone: !p }; }), total = listTotal(lines), to = fixers.find((f) => f.actorId === this.basketTo) ?? null, ready = lines.length > 1 && !!to && !lines.some((l) => l.gone), n = lines.reduce((k, l) => k + l.qty, 0);
    this.basketShown = { total, to: to?.actorId ?? null, ready };
    return { inParts: { on: this.partsOk }, in: this.basketIn, n, words: plural(n, 'item'), items: lines.map((l) => ({ uuid: l.uuid, name: l.name, img: l.img, qty: l.qty, per: l.qty > 1 ? `${eb(l.unitPrice)} each` : 'Market price', price: eb(linePrice(l)) })), total: eb(total), to: fixers.map((f) => ({ id: f.actorId, name: f.name, on: f.actorId === to?.actorId })), many: fixers.length > 1, ready, who: to?.name.split(' ')[0] ?? null, why: ready ? null : lines.length < 2 ? 'Put another thing on it. For one thing, ask for it by itself.' : !to ? 'Say who you ask.' : 'Take off what is gone.', for: actor.name, wealth: eb(actor.system?.wealth?.value ?? 0) };
  },
  /** Is all of it there to change hands, in this person's words: the one count the settlement goes by too (foundry/goods.js, handover). */
  _goodsOf(o, me) { const first = (id) => (game.actors.get(id)?.name ?? 'Someone').split(' ')[0];
    return tellHandover(handover(o), { me, fixer: first(o.fixerActorId), buyer: o.npc ? o.npc.name : first(o.customerActorId), list: isList(o), sees: (s) => me !== 'customer' || !!game.actors.get(s.actorId)?.testUserPermission(game.user, 'LIMITED') }); },
};
/** What its buttons do. `this` is the window. */
export const shopDoes = {
  pick(ev, el) { this.picked = el.dataset.uuid; this.qty = 1; this.routeId = null; this.basketIn = false; this.deckOpen = true; this.status = ''; this.render(); },
  /** from a contact's shelf to the same thing in the Shop, as the character whose contact it is. */
  shopFor(ev, el) { const f = myFixers(game.user)[0]; if (f && charactersOf(game.user).some((a) => a.id === f.actorId)) this.actorId = f.actorId; Object.assign(this, { tab: 'shop', search: '', type: 'all', picked: el.dataset.uuid, qty: 1, routeId: null, status: '', deckOpen: true }); this.render(); },
  qty(ev, el) { this.qty = Math.max(1, Math.min(99, this.qty + Number(el.dataset.d))); this.render(); },
  route(ev, el) { this.routeId = el.dataset.route; this.render(); },
  async openItem(ev, el) { (await fromUuid(el.dataset.uuid))?.sheet?.render(true); },
  /** The one click: authorizes exactly this item and quantity, up to the total shown. Moves nothing. */
  async request() {
    if (this.busy) return;
    const row = this._rows?.find((r) => r.uuid === this.picked), actor = game.actors.get(this.actorId);
    const offer = row?.av.offers.find((o) => o.routeId === this.routeId);
    if (!row || !offer || !actor) return;
    if (!identity(game.user.id, actor.id).ok) return this._say(`You can't trade as ${actor.name} any more. Nothing was sent.`);
    const fixer = offer.fixerActorId ? fixersFor(game.user.id, actor.id).find((f) => f.actorId === offer.fixerActorId) : null;
    if (offer.fixerActorId && !fixer) return this._say('That Fixer is no longer available to you.');
    const unit = purchaseUnit(row.p), total = lineTotal(offer.unitPrice, this.qty), orderId = foundry.utils.randomID(16);
    const who = fixer ? `from ${fixer.name}` : 'retail';
    this.busy = true;
    try {
      if (this.partsOk && fixer && this.qty > 1 && fixer.actorId !== actor.id && !noLists([actor.id, fixer.actorId])) { const r = await postList({ actorId: actor.id, fixerActorId: fixer.actorId, items: [{ uuid: row.p.uuid, qty: this.qty }], parts: true }); this.partsOk = false; this.tab = 'orders'; this.jumpTo = this.fromShop = r.orderId; this.status = `Asked ${fixer.name} for ${this.qty} × ${row.p.name}, up to ${eb(r.total)}, in parts. You pay for each delivery when you get it.`; return; }
      await append('request', orderId, { customerActorId: actor.id, fixerActorId: fixer?.actorId ?? null, fixerUserId: fixer?.fixerUserId ?? null, routeId: offer.routeId,
        line: { uuid: row.p.uuid, name: row.p.name, img: row.p.img, type: row.p.type, unitPrice: offer.unitPrice, qty: this.qty, unitSize: unit.size }, total, delivery: { kind: 'inventory' }, live: liveAllowed([actor.id, fixer?.actorId]) },
      0, `${actor.name} requests ${row.p.name} ×${this.qty} ${who}, up to ${eb(total)} all in.`);
      this.tab = 'orders';
      this.jumpTo = this.fromShop = orderId; // the order just placed is the one in view, not whatever was first in the list
      this.status = fixer ? `Asked ${fixer.name} for ${row.p.name} at up to ${eb(total)}. You pay nothing until you click Pay yourself.` : `Ordered ${row.p.name} for ${eb(total)}. ${executorOnline() ? this._leadLine(offer.unitPrice) || 'It arrives right away.' : 'It goes on when a GM is connected.'}`;
    } catch (e) { this.status = e.message; } finally { this.busy = false; this.render(); }
  },
  async customer(ev, el) {
    const o = this._order(el.dataset.id), type = el.dataset.action;
    if (!o || !actionsFor(o, { userId: game.user.id }).includes(type)) return this._say('That order has changed. Nothing was sent.');
    try {
      if (type === 'cancel') { await append('cancel', o.id, {}, 0, `Cancelled ${o.line.name}.`); return this._say(`Cancelled ${o.line.name}. Nothing was charged.`); }
      const rev = o.pending.rev;
      await append(type, o.id, { rev, total: o.pending.total }, rev, `${type === 'accept' ? 'Accepted' : 'Declined'} the revised offer of ${eb(o.pending.total)} for ${o.line.name}.`);
      this._say(type === 'accept' ? `Accepted ${eb(o.pending.total)} for ${o.line.name}.` : `Declined. Nothing was charged.`);
    } catch (e) { this._say(e.message); }
  },
  /* ---- the Shop's list ---- */
  basketAdd(ev, el) { const uuid = el.dataset.uuid, at = this.basket.find((x) => x.uuid === uuid); if (at) at.qty = Math.min(99, at.qty + this.qty); else if (this.basket.length >= LIST_MAX) return this._say(`A list has at most ${LIST_MAX} different things on it.`); else this.basket.push({ uuid, qty: this.qty }); if (this.routeId?.startsWith('fixer:')) this.basketTo = this.routeId.slice(6); this.qty = 1; this._say(`${cached().find((p) => p.uuid === uuid)?.name ?? 'It'} is on your list. Nothing is sent until you ask for it.`); },
  basketOpen() { this.basketIn = true; this.deckOpen = true; this.status = ''; this.render(); },
  basketQty(ev, el) { const x = this.basket.find((y) => y.uuid === el.dataset.uuid); if (x) x.qty = Math.max(1, Math.min(99, x.qty + Number(el.dataset.d))); this.render(); },
  basketDrop(ev, el) { this.basket = this.basket.filter((y) => y.uuid !== el.dataset.uuid); if (!this.basket.length) { this.basketIn = false; this.deckOpen = false; } this.render(); },
  basketTo(ev, el) { this.basketTo = el.dataset.to; this.render(); },
  basketSend() { return this._do(async () => {
    const seen = this.basketShown; if (!seen?.ready) throw new Error('Put at least two things on it, and say who you ask.'); const items = this.basket.map((x) => ({ ...x }));
    if (listTotal(items.map((x) => ({ ...x, unitPrice: cached().find((p) => p.uuid === x.uuid)?.price ?? NaN }))) !== seen.total) throw new Error('A price changed a moment ago. Look again before you send it.');
    const { orderId, fixer, total } = await postList({ actorId: this.actorId, fixerActorId: seen.to, items, parts: this.partsOk }); this.partsOk = false; this.basket = []; this.basketIn = false; this.tab = 'orders'; this.jumpTo = this.fromShop = orderId; return `Asked ${fixer.name} for all of it, up to ${eb(total)}. You pay nothing until you click Pay yourself.`; }); },
  /** How a job being negotiated will be handed over. Nothing is sent: the card shows what it would mean. */
  way(ev, el) { this.way.set(el.dataset.id, el.dataset.kind); this.status = ''; this.render(); },
};
