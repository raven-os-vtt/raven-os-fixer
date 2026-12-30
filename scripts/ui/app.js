/**
 * ui/app.js — the Fixer window (ApplicationV2 on the RAVEN//OS kit). It shows the real state from the
 * records and re-renders in place. One primary action per view: Buy/Ask for a customer, Fulfil for a Fixer, Hand Off for both.
 */
import { MOD, setting, liveAllowed } from '../foundry/config.js';
import { charactersOf, myFixers, groups, identity, deliveryRate } from '../foundry/crew.js';
import { rateText } from '../core/delivery.js';
import { explainHours } from './hours-help.js';
import { allOrders, findOrder, visibleOrders, hasRecord, serverNow, clearedIds, clearOrders } from '../foundry/store.js';
import { executorOnline } from '../foundry/executor.js';
import { potentialHours, contactHours, DAY_HOURS } from '../core/hours.js';
import { merchants, merchantById, stockChoices } from '../foundry/merchants.js';
import { TRADES, levelLabel, knows, pendingOf } from '../core/merchants.js';
import { dateText, etaText, progress } from '../core/transit.js';
import { visibleGigs } from '../foundry/gigs.js';
import { book, personOf } from '../foundry/people.js';
import { mayTakeFrom } from '../foundry/own.js';
import { watches, shareWatch, crewmates } from '../foundry/watch.js';
import { watchDeck } from './watch-view.js';
import { downtimeStatus } from '../foundry/downtime.js';
import { STATE, actionsFor, gmQueue, legacyCommitted, openOffers, inHand, inTransit, atHand } from '../core/orders.js';
import { isList, faceOf } from '../core/requisition.js';
import { canChoose } from '../core/job.js';
import { takesItems } from './item-drop.js';
import { npcOfferForm } from './offer-form.js';
import { placeOf, gmStep, seekStep, gigDeck } from './deck-view.js';
import { tasks as homeRows, restingJobs } from '../foundry/console.js';
import { eb, selfOrder, mineNow, world, OPEN_FOR_DEAL, DONE, openFirst } from './common.js';
import { shopView, shopDoes } from './page-shop.js';
import { sourceView, sourceDoes } from './job-source.js';
import { stepsView, stepsDoes } from './job-steps.js';
import { listView, listDoes } from './job-list.js';
import { merchantView, merchantDoes } from './page-merchants.js';
import { gigsView, gigsDoes } from './page-gigs.js';
import { gmView, gmDoes } from './page-gm.js';
import { orderPageView } from './job-view.js';

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
let app = null;
/** The pieces the page is put together from. Asked for once, before the first draw. */
const PIECES = Object.freeze({ rfxSources: 'sources', rfxShelf: 'shelf', rfxDealBtn: 'deal-btn', ...Object.fromEntries(['deal', 'row', 'step', 'shop', 'gigs', 'haggle', 'watch', 'list', 'free'].map((n) => [`rfxDeck${n[0].toUpperCase()}${n.slice(1)}`, `deck/${n}`])) });
let pieces = null;
const parts = () => (pieces ??= foundry.applications.handlebars.loadTemplates(Object.fromEntries(Object.entries(PIECES).map(([k, f]) => [k, `modules/${MOD}/templates/${f}.hbs`]))));
/** Bumped with every change to styles/fixer-deck.css, so no browser keeps an old copy. */
const DECK_BUILD = '24';
/** This module's look, on top of Interface Core's. Also for a window that was popped out: that is a page of its own. */
export function deckStyle(doc = globalThis.document) {
  const file = 'styles/fixer-deck.css'; if (!doc?.head?.querySelector || doc.head.querySelector(`link[data-raven-os-fixer="${file}"]`)) return;
  const link = doc.createElement('link'); link.rel = 'stylesheet'; link.dataset.ravenOsFixer = file; link.href = `${foundry.utils.getRoute(`modules/${MOD}/${file}`)}?v=${game.modules.get(MOD).version}-${DECK_BUILD}`; doc.head.append(link);
}

export function openFixer(opts = {}) {
  app ??= new FixerApp(); let warned = false;
  if (opts.tab === 'contacts' && !opts.merchantId && !game.user.isGM) { book()?.open(); return app; } // whom a Fixer knows is on the phone: this window only has their shelves
  if (opts.actorId) {
    app.actorId = opts.actorId;
    // Never quietly shop as someone else than the sheet it was opened from.
    if (!game.user.isGM && !identity(game.user.id, opts.actorId).ok) { warned = true; app.status = `You can't trade as ${game.actors.get(opts.actorId)?.name ?? 'that character'}: it has to be your assigned character, or be paired with you in the crew editor.`; }
  }
  if (opts.tab) { if (app.tab && app.tab !== opts.tab) { if (!warned) app.status = ''; app.deckOpen = false; } app.tab = opts.tab; } // what the last tab said is not about this one
  if (opts.merchantId) { app.unfolded.add(opts.merchantId); app.showMerchant = app.shelfOf = opts.merchantId; app.find = { text: '', trade: '', who: '', retired: false }; }
  if (opts.tab === 'desk' && opts.orderId && selfOrder(visibleOrders().find((o) => o.id === opts.orderId) ?? {})) app.tab = 'orders'; // his own: on My orders
  if (opts.watchId) { app.watchSel = opts.watchId; app.deckOpen = true; }
  if (opts.orderId) app.jumpTo = opts.orderId; // shown and marked once it is drawn
  deckStyle();
  app.render({ force: true });
  return app;
}
/** The tab on screen, or null while the window is shut. */
export const fixerTab = () => (app?.rendered ? app.tab : null);
let pending = null;
/** Something about the orders may have changed. The hook tells the console, also while this window is shut. */
export function refreshFixer() {
  Hooks.callAll(`${MOD}.changed`);
  if (!app?.rendered) return;
  clearTimeout(pending); pending = setTimeout(() => app?.rendered && app.render(), 80);
}

/** Could this item be what an open job on the Desk is filled with? Then the list of places on the card is not what it was. */
export const onOffer = (item) => app?.rendered && app.tab === 'desk' && !!item?.parent && allOrders().some((o) => (isList(o) ? canChoose(o) : OPEN_FOR_DEAL.has(o.state) && !o.source) && o.fixerUserId === game.user.id && (o.lines ?? [o.line]).some((l) => l.type === item.type) && mayTakeFrom(item.parent, o.fixerActorId, o.fixerUserId));

/** GM: the NPC offer form. Answers with a line saying what happened, or null when it was closed. */
export async function postFromForm() {
  const r = await npcOfferForm(); if (r?.orderId && app?.rendered && app.tab === 'gm') app.jumpTo = r.orderId; // the one just sent is the one in view
  return r ? `Requisition sent to ${r.target.name}. ${r.live ? 'It really moves money and hours.' : 'It is a preview: nothing will move.'}` : null;
}

class FixerApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: 'raven-os-fixer', classes: ['ros', 'rfx'], tag: 'div',
    window: { title: 'RAVEN//OS — Fixer', icon: 'fas fa-handshake', resizable: true },
    position: { width: 920, height: 660 },
    actions: {
      view: FixerApp.#view, pick: shopDoes.pick, qty: shopDoes.qty, route: shopDoes.route, request: shopDoes.request,
      cancel: shopDoes.customer, accept: shopDoes.customer, decline: shopDoes.customer,
      haggle: stepsDoes.haggle, merchantEdit: merchantDoes.merchantEdit, merchantRetire: merchantDoes.merchantRetire, grant: merchantDoes.grant, take: stepsDoes.take, handover: stepsDoes.handover, npcOffer: gmDoes.npcOffer,
      fulfil: stepsDoes.fulfil, reprice: gmDoes.reprice, refuse: gmDoes.refuse, lock: stepsDoes.lock, way: shopDoes.way, jobRate: stepsDoes.jobRate, hoursHelp: FixerApp.#hoursHelp,
      approve: gmDoes.gm, reject: gmDoes.gm, closeOrder: gmDoes.gm, openItem: shopDoes.openItem,
      receive: stepsDoes.hand, give: stepsDoes.hand, byHand: stepsDoes.byHand, buy: stepsDoes.buy, walk: stepsDoes.walk, outAsk: stepsDoes.out, outYes: stepsDoes.out, outNo: stepsDoes.out, outBack: stepsDoes.out,
      asks: stepsDoes.asks, bid: stepsDoes.bid, answer: stepsDoes.answer, fine: stepsDoes.fine, rate: stepsDoes.rate, dealer: stepsDoes.dealer, undealer: stepsDoes.dealer, move: stepsDoes.move, undo: stepsDoes.undo, stand: stepsDoes.stand, keep: stepsDoes.keep, letgo: stepsDoes.keep, calloff: gmDoes.panelOpen, callOffGo: stepsDoes.callOffGo,
      clearDone: FixerApp.#clearDone, showDone: FixerApp.#showDone, newOrder: gmDoes.newOrder, stock: merchantDoes.stock, stockAdd: merchantDoes.stockAdd, stockReset: merchantDoes.stockReset, fold: FixerApp.#foldAll,
      arrive: gmDoes.arrive, delay: gmDoes.delay, stop: gmDoes.stop, meet: gmDoes.meet, times: gmDoes.times,
      gigNew: gigsDoes.gigNew, gigIn: gigsDoes.gigSay, gigOut: gigsDoes.gigSay, gigShare: gigsDoes.gigShare, gigHaggle: gigsDoes.gigHaggle, gigEdit: gigsDoes.gigEdit, gigSet: gigsDoes.gigSet, gigPay: gigsDoes.gigPay, gigAdd: gigsDoes.gigAdd, gigSplit: gigsDoes.gigSplit,
      review: gmDoes.panelOpen, resolve: gmDoes.panelOpen, withdraw: gmDoes.panelOpen, panelMode: gmDoes.panelMode, panelGo: gmDoes.panelGo, panelShut: gmDoes.panelShut, ack: gmDoes.ack,
      deckPick: FixerApp.#deckPick, deckSeg: FixerApp.#deckSeg, deckBack: FixerApp.#deckBack, eye: sourceDoes.eye, eyeList: sourceDoes.eyeList, eyeKeep: sourceDoes.eyeKeep, eyeStop: sourceDoes.eyeStop, watchPick: sourceDoes.watchPick, watchAdd: sourceDoes.watchAdd, watchGo: sourceDoes.watchGo,
      listItem: listDoes.listItem, asList: listDoes.asList, splitAdd: listDoes.splitAdd, splitQty: listDoes.splitQty, bring: listDoes.bring, deliver: listDoes.deliver, deliverHand: listDoes.deliver, takeBack: listDoes.takeBack, inParts: listDoes.inParts, cutOpen: listDoes.cutOpen, haggleList: listDoes.haggleList, lockList: listDoes.lockList, unlock: listDoes.unlock, basketAdd: shopDoes.basketAdd, basketOpen: shopDoes.basketOpen, basketQty: shopDoes.basketQty, basketDrop: shopDoes.basketDrop, basketTo: shopDoes.basketTo, basketSend: shopDoes.basketSend,
      gigPick: gigsDoes.gigPick, gigPart: gigsDoes.gigPart, toContacts: FixerApp.#toContacts, shopFor: shopDoes.shopFor,
    },
  };
  static PARTS = { body: { template: `modules/${MOD}/templates/deck/fixer.hbs`, scrollable: ['.rfx-orders', '.rfd-queue', '.rfd-pane'] } };
  async _preRender(context, options) {
    await parts();
    const el = this.element?.ownerDocument?.activeElement ?? null; this.held = el && this.element.contains(el) && el.dataset?.action ? Object.entries(el.dataset).map(([k, v]) => `[data-${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}="${CSS.escape(v)}"]`).join('') : null;
    return super._preRender?.(context, options);
  }

  tab = null; type = 'all'; search = ''; picked = null; qty = 1; routeId = null; actorId = null; status = ''; busy = false;
  /** The one open recovery panel in the GM queue: { id, mode: 'review' | 'resolve' | 'refund' | 'manual' | 'withdraw', sig, note, gmNote, gmOpen }. */
  panel = null;
  /** Jobs whose special condition this player has ticked as met. Unticked until they do; only counts at the handover. */
  met = new Set();
  /** Won supplier deals where this player would rather have the extra unit than the money off. Sent with the job. */
  extra = new Set();
  /** Where this player wants to get the goods for a job, by order id. Not chosen: a contact who has it, else an ordinary search. */
  from = new Map();
  /** A list: where each open thing comes from as he picked it ("order/line" → the key of a way, or 'later'), what he takes one more of ("order/supplier" → the line), and which things are folded open. */
  picks = new Map(); free = new Map(); itemOpen = new Set(); listShown = new Map();
  /** A total below the one approved, for a crewmate's list: used when it is locked in. */
  less = new Map();
  /** The Shop: things put together for one request, [{ uuid, qty }], whom it goes to, and whether it is in view. */
  basket = []; basketTo = null; basketIn = false;
  /** How he divides a thing over several places (job/line → numbers), what he picked to bring (job|part|purchase → how many), and whether the buyer takes it in parts. */
  splits = new Map(); bringing = new Map(); partsOk = false;
  /** How this player means to hand a job over ('collection' or 'delivery'), by order id, while it is being negotiated. */
  way = new Map();
  /** A delivery price for one job alone, by order id. Not set: the Fixer's standing rate. Sent with the job, never saved. */
  jobRate = new Map();
  /** Shelves this user has folded open, by merchant id: they stay open when the window redraws. */
  unfolded = new Set();
  /** The merchant list: what is typed and picked above it, and the merchant whose shelf the GM is changing. */
  find = { text: '', trade: '', who: '', retired: false }; stocking = null; sure = null;
  /** Where the goods come from as each card shows it: a click counts only for that. */
  shown = new Map();
  /** Lists where finished orders that were cleared are shown again for now. */
  unclear = false;
  /** An order to bring into view on the next redraw, by id. */
  jumpTo = null;
  /** the deal selected beside the queue (an order id, or `search:<id>:<live>`), whether the queue shows History, and in a narrow window whether the deal is in front. */
  sel = null; hist = false; deckOpen = false;
  /** the tab the selection belongs to, and whether the selected deal is gone altogether (then nothing is selected until the player picks). */
  selTab = null; lost = false;
  /** the gig in view and the part of the list it is in, how far the Shop's list was scrolled, and whether the way back has just been pressed (then the row gets the keyboard). */
  told = { text: '', now: '', at: 0 };
  gigAt = { part: null, sel: null, lost: false }; shopTop = 0; backTo = false;
  /** the order just placed in the Shop (its page has a way back there), and what had the keyboard before a redraw. */
  fromShop = null; held = null;
  /** the entry in view on the Watchlist. */
  watchSel = null;
  /** the merchant whose shelf is shown, by id (the page behind "See the shelf" on their card in Contacts). */
  shelfOf = null;
  /** A merchant to bring into view on the next redraw, by id. */
  showMerchant = null;
  /** What the window needs to know about merchants right now: { week, list, contacts, orders, shelves }. */
  market = null;
  /** What the Shop's list showed last: a click sends exactly that. */
  basketShown = null; deliverShown = new Map();

  _say(text) { this.status = text; if (!/^You're ready\./.test(text)) this.sayFor = null; this.render(); }
  _order(id) { return findOrder(id, visibleOrders()); }
  /** What a click on a job is about: the delivery that is going on, if there is one. */
  _target(id) { const o = this._order(id), f = o ? faceOf(o) : null; return f?.self ? this._order(f.self) : o; }

  async _prepareContext() {
    const user = game.user, isGM = user.isGM;
    const chars = charactersOf(user), actor = chars.find((a) => a.id === this.actorId) ?? chars[0] ?? null;
    this.actorId = actor?.id ?? null;
    const fixerChars = myFixers(user);
    const tabs = [];
    if (!isGM) tabs.push({ id: 'shop', label: 'Shop' }, { id: 'orders', label: 'My orders' });
    if (fixerChars.length || visibleOrders().some((o) => o.fixerUserId === user.id)) tabs.push({ id: 'desk', label: 'Fixer desk' });
    if (fixerChars.length) tabs.push({ id: 'contacts', label: 'Merchants' });
    if (!isGM && actor) tabs.push({ id: 'watch', label: 'Watchlist' });
    tabs.push({ id: 'gigs', label: 'Gigs' });
    if (isGM) tabs.unshift({ id: 'gm', label: 'Requisitions' }); if (isGM) tabs.push({ id: 'merchants', label: 'Merchants' });
    if (!tabs.some((t) => t.id === this.tab)) this.tab = (fixerChars.length ? 'desk' : tabs[0]?.id) ?? 'shop'; // a Fixer starts at the Desk, everybody else in the Shop
    if (this.tab === 'contacts' && !this.shelfOf) this.tab = 'desk'; // no list of merchants here: they are in Contacts
    const orders = visibleOrders();
    if (this.sayFor && DONE.has(orders.find((o) => o.id === this.sayFor)?.state)) { this.status = ''; this.sayFor = null; } // "still has to accept" is over
    const online = executorOnline();
    await this._loadMarket(fixerChars);
    const view = (o) => this._orderView(o, { online, isGM });
    const mine = openFirst(orders.filter((o) => o.customerUserId === user.id).map(view));
    // The Desk is work for others. What a Fixer gets for himself is one of his own orders, with his steps on it there (Kieran, 2026-12-28).
    const desk = openFirst(orders.filter((o) => o.fixerUserId === user.id && !selfOrder(o)).map(view));
    const jobs = visibleGigs(), gigViews = jobs.map((g) => this._gigView(g, isGM));
    const still = restingJobs(), resting = (o) => still.has(o.id); // he keeps an eye out: it waits for a way, not for him
    const waiting = (o) => o.can.fulfil || o.can.take || o.can.handover || o.list?.needs || (o.deal && (o.can.buy || o.can.give || o.can.bring || o.can.fine || o.can['out-yes']));
    const holding = desk.filter((o) => o.hand && !waiting(o)), todo = desk.filter(waiting), queue = isGM ? gmQueue(orders, { now: serverNow() }).map(view) : [];
    for (const t of tabs) { t.active = t.id === this.tab; t.count = { orders: mine.filter((o) => mineNow(o) || (waiting(o) && !resting(o))).length, desk: todo.filter((o) => !resting(o)).length + holding.filter((o) => o.can.give).length, gm: queue.length, gigs: gigViews.filter((g) => g.calls).length, watch: watches(actor?.id).filter((w) => !w.of && w.hit).length }[t.id] || null; }

    // Finished orders pile up. Each user clears their own view; the records stay.
    const gone = clearedIds(), split = (l) => { const done = l.filter((v) => v.done), hid = done.filter((v) => gone.has(v.id) && v.id !== this.jumpTo && v.id !== this.sel); return { open: l.filter((v) => !v.done), done: this.unclear ? done : done.filter((v) => !hid.includes(v)), hidden: this.unclear ? 0 : hid.length, back: this.unclear && hid.length > 0, clear: done.some((v) => !gone.has(v.id)) }; };
    const allViews = isGM ? orders.filter((o) => !inTransit(o) && !openOffers([o]).length && !(inHand(o) && o.paused) && !(o.track && o.state === STATE.SETTLING)).map(view).map((x) => (queue.some((q) => q.id === x.id) ? { ...x, panel: null, can: { ...x.can, review: false, resolve: false } } : x)) : [];
    const liveHere = isGM ? setting('liveMode') : liveAllowed([actor?.id]);
    const ctx = { tab: this.tab, tabs, isGM, contactHours: contactHours(), simulated: !liveHere, liveNote: isGM && liveHere, status: this.status, busy: this.busy, online,
      noRecord: !isGM && !hasRecord(), noShopper: !isGM && !actor, actor: actor ? { id: actor.id, name: actor.name, wealth: eb(actor.system?.wealth?.value ?? 0) } : null,
      chars: chars.length > 1 ? chars.map((a) => ({ id: a.id, name: a.name, sel: a.id === actor?.id })) : null,
      time: !isGM && actor ? this._account(actor) : null,
      mine, mineView: split(mine), desk: { todo, holding, rest: desk.filter((o) => !waiting(o) && !o.hand), view: split(desk.filter((o) => !waiting(o) && !o.hand)) }, queue,
      way: isGM ? orders.filter((o) => inTransit(o) && !queue.some((q) => q.id === o.id)).map(view) : [], searches: isGM ? this._searches() : [],
      gigs: { open: gigViews.filter((g) => !g.done), done: gigViews.filter((g) => g.done) },
      hands: isGM ? orders.filter((o) => (atHand(o) || (!!o.track && o.state === STATE.SETTLING && !inTransit(o))) && !queue.some((q) => q.id === o.id)).map(view) : [],
      all: allViews, allView: split(allViews), offers: isGM ? openOffers(orders).map(view) : [], legacy: isGM ? legacyCommitted(orders).map(view) : [],
      groupSource: { fixer: 'this module\'s commerce groups', 'interface-core': 'the shared crew registry', hq: 'HQ Extension crews', none: 'none set' }[groups().source], noCrews: groups().source === 'none' };
    if (this.tab === 'desk') { ctx.noAccount = fixerChars.map((f) => this._account(game.actors.get(f.actorId))).filter((a) => a?.unknown); ctx.rates = fixerChars.map((f) => ({ id: f.actorId, name: fixerChars.length > 1 ? f.name.split(' ')[0] : null, text: rateText(deliveryRate(game.actors.get(f.actorId)), eb) })); }
    if (this.tab === 'contacts') ctx.known = this._shelfPage(fixerChars);
    if (this.tab === 'merchants') Object.assign(ctx, await this._merchantsView());
    if (this.tab === 'shop') Object.assign(ctx, await this._shop(user, actor));
    if (this.tab === 'watch') { ctx.watch = watchDeck(watches(actor.id), { sel: this.watchSel, open: this.deckOpen, eb, first: (id) => (game.actors.get(id)?.name ?? 'Somebody').split(' ')[0], name: (id) => game.actors.get(id)?.name ?? 'Somebody', crew: crewmates(actor.id), fixer: fixerChars.some((f) => f.actorId === actor.id), client: (id) => { const o = this._order(id); return o ? (o.npc ? o.npc.name : (game.actors.get(o.customerActorId)?.name ?? 'the buyer').split(' ')[0]) : 'a job'; }, since: (t) => dateText(t).split(',')[0] }); this.watchSel = ctx.watch.sel; }
    this._deckPage(ctx);
    return ctx;
  }

  /** The app this tab belongs to, its heading, and the page under it. */
  _deckPage(ctx) {
    const { isGM } = ctx, place = ctx.place = placeOf(this.tab, ctx.tabs, { isGM }), tool = (action, icon, text, tip, id) => ({ action, icon, text, tip, id });
    if (['desk', 'orders', 'gm'].includes(this.tab)) ctx.deck = this._deckView(ctx);
    if (this.tab === 'gigs') { ctx.gigDeck = gigDeck([...ctx.gigs.open, ...ctx.gigs.done], this.gigAt, { isGM, jump: this.jumpTo?.startsWith('gig-') ? this.jumpTo.slice(4) : null, open: this.deckOpen }); if (ctx.gigDeck.one?.jump) ctx.gigDeck.open = this.deckOpen = true; else if (!ctx.gigDeck.one) ctx.gigDeck.open = false; }
    if (this.tab === 'contacts') ctx.shelfPage = { id: this.shelfOf, known: ctx.known.map((m) => ({ ...m, toShop: !ctx.noShopper })) };
    if (this.tab === 'shop') ctx.shopOpen = this.deckOpen && !!(ctx.detail || ctx.basket?.in);
    place.head = !isGM ? [] : this.tab === 'gm' ? [tool('npcOffer', 'fa-solid fa-plus', 'New NPC requisition…', 'Send a Fixer a job from someone in Night City.')] : this.tab === 'gigs' ? [tool('gigNew', 'fa-solid fa-plus', 'Send a gig…', 'A job for one player, a crew or everyone.')] : this.tab === 'merchants' ? [tool('merchantEdit', 'fa-solid fa-plus', 'Add merchant…', 'Someone new who sells.', '')] : [];
    place.seg = this.tab === 'gm' ? ctx.deck.seg.map((s) => ({ ...s, action: 'deckSeg' })) : this.tab === 'gigs' ? ctx.gigDeck.seg.map((s) => ({ ...s, action: 'gigPart' })) : null;
    // What the bottom line said is about the deal as it was: once that has moved on, and there was time to read it, it goes.
    const now = ctx.deck?.one ? `${ctx.deck.one.id} ${ctx.deck.one.label}` : ctx.gigDeck?.one ? `${ctx.gigDeck.one.id} ${ctx.gigDeck.one.label}` : this.tab;
    if (this.told.text !== this.status) this.told = { text: this.status, now, at: Date.now() }; else if (this.status && now !== this.told.now && Date.now() - this.told.at > 5000) { ctx.status = this.status = ''; this.told = { text: '', now, at: 0 }; }
    place.open = !!(ctx.deck?.open || ctx.gigDeck?.open || ctx.shopOpen || ctx.watch?.open);
  }

  /**
   * This tab's orders as a short queue beside one selected deal. An order is listed once. Every row carries what the console's Home says about that order (core/tasks.js): its stage, who it
   * waits for and the next decision. Nothing is worked out twice.
   */
  _deckView(ctx) {
    const tab = this.tab, side = { desk: 'fixer', orders: 'customer', gm: 'gm' }[tab], name = tab === 'desk' ? 'Desk' : ctx.tabs.find((t) => t.id === tab)?.label ?? 'The list';
    let home = new Map(); try { home = new Map(homeRows().filter((t) => t.orderId && !t.gigId).map((t) => [t.orderId, t])); } catch { /* the list still works without Home's words */ }
    const row = (v) => { const h = home.get(v.id), now = v.steps?.find((s) => s.at === 'now'), k = v.steps ? v.steps.filter((s) => s.at === 'done').length + (now ? 1 : 0) : 0;
      const needs = !v.done && h?.state === 'needs', waits = !v.done && !needs ? h?.waitsOn ?? null : null;
      const tone = needs ? 'yellow' : v.done ? (v.cls === 'delivered' ? 'green' : 'dim') : ['attention', 'review'].includes(v.cls) ? 'red' : waits ? 'amber' : 'cyan';
      if (v.list) return { key: v.id, view: v, img: v.list.one ? v.img : null, icon: v.list.one ? 'fa-solid fa-box' : 'fa-solid fa-list-check', title: side === 'fixer' ? `${v.name} for ${v.customer}` : v.name, sub: `${side === 'customer' ? `from ${v.fixer} · ` : side === 'gm' ? `${v.fixer} → ${v.customer} · ` : ''}${v.list.one ? (v.list.parts ? 'in parts' : 'all at once') : v.list.goods}`, state: now?.label ?? v.label, steps: v.steps, stepK: k, stepN: v.steps?.length ?? 0, needs: needs ? h.action : null, waits, when: h?.bar && !v.done ? `Arrives ${etaText({ at: h.bar.to }, world())}` : null, pct: h?.bar ? progress({ from: h.bar.from, at: h.bar.to }, world()) : null, price: v.charge ?? v.total, tone, npc: false, live: v.live };
      return { key: v.id, view: v, img: v.img, icon: 'fa-solid fa-box', title: `${v.name}${v.qty > 1 ? ` ×${v.qty}` : ''}`, sub: side === 'customer' ? (v.fixer === 'Retail' ? 'Bought retail' : own(v) ? 'You source it yourself' : `from ${v.fixer}`) : side === 'fixer' ? `for ${v.customer}` : `${v.fixer} → ${v.customer}`,
        state: now?.label ?? v.label, steps: v.steps, stepK: k, stepN: v.steps?.length ?? 0, needs: needs ? h.action : null, waits, when: v.way?.text ?? null, pct: v.way?.pct ?? null, price: v.charge ?? v.total, tone, npc: v.npc, live: v.live }; };
    const still = restingJobs(), resting = (v) => still.has(v.id);
    const seek = (s) => ({ key: `search:${s.id}:${s.live}`, search: s, icon: 'fa-solid fa-magnifying-glass', title: `${s.fixer} → ${s.name}`, sub: `${s.trade} · ${s.who}`, state: 'Looking', steps: null, needs: null, waits: s.ready ? 'Word is out' : 'Waiting for the work hours', when: s.ready ? s.when : null, pct: s.ready ? s.pct : null, price: null, tone: 'amber', npc: false, live: s.live });
    const own = (v) => side === 'customer' && selfOrder(this._order(v.id) ?? {}), yours = (v) => mineNow(v) || !!(v.can.fulfil || v.can.take || v.can.handover);
    const src = tab === 'desk' ? { v: ctx.desk.view, g: [['Needs you', 'yellow', ctx.desk.todo.filter((v) => !resting(v))], ['Holding for others', 'yellow', ctx.desk.holding], ['Keeping an eye out', 'amber', [...ctx.desk.todo, ...ctx.desk.view.open].filter(resting)], ['Under way', 'cyan', ctx.desk.view.open]] }
      : tab === 'orders' ? { v: ctx.mineView, g: [['Needs you', 'yellow', ctx.mineView.open.filter((v) => yours(v) && !resting(v))], ['Keeping an eye out', 'amber', ctx.mineView.open.filter(resting)], ['Under way', 'cyan', ctx.mineView.open.filter((v) => !yours(v))]] }
        : { v: ctx.allView, g: [['Needs a GM decision', 'yellow', ctx.queue], ['On its way', 'cyan', ctx.way], ['Looking for a contact', 'cyan', ctx.searches.map(seek)], ['Requisitions going on', 'cyan', ctx.hands, 'These run by themselves. Step in only if you want to.'], ['NPC requisitions out', 'amber', ctx.offers],
          ['Closed earlier with resources committed', 'red', ctx.legacy, 'An older version let a GM close these for good after something had been spent. They are not reopened or refunded. Check each by hand, then mark it reviewed.'], ['Under way', 'cyan', ctx.allView.open]] };
    const active = [], seen = new Set();
    for (const [label, tone, list, note] of src.g) { const rows = list.map((x) => (x.search ? x : row(x))).filter((r) => !seen.has(r.key)); for (const r of rows) seen.add(r.key); if (rows.length) active.push({ label, tone, rows, note: note ?? null }); }
    const done = src.v.done.map(row), flat = (g) => g.flatMap((x) => x.rows);
    const inA = (k) => flat(active).some((r) => r.key === k), inD = (k) => done.some((r) => r.key === k);
    if (this.selTab !== tab) { this.selTab = tab; this.sel = null; this.lost = false; this.hist = false; } // another page: its own selection
    if (this.jumpTo && (inA(this.jumpTo) || inD(this.jumpTo))) { this.sel = this.jumpTo; this.hist = !inA(this.jumpTo); this.lost = false; this.deckOpen = true; }
    // The deal in view stays in view (0.19.1, Orrin's Fixer review 01). When it finishes it is followed into History, and back when it is reopened.
    // When it is gone altogether nothing is selected: the window never moves on to another deal by itself, whose buttons would then be under the cursor.
    if (this.sel && !(this.hist ? inD : inA)(this.sel)) { if ((this.hist ? inA : inD)(this.sel)) this.hist = !this.hist; else { this.sel = null; this.lost = true; this.deckOpen = false; } }
    const groups = !this.hist ? active : done.length ? [{ label: 'Finished', tone: 'green', rows: done, note: null }] : [], rows = flat(groups);
    if (!this.sel && !this.lost) this.sel = rows[0]?.key ?? null; // a page just opened: its first deal
    for (const r of rows) r.sel = r.key === this.sel;
    const pick = rows.find((r) => r.sel) ?? null, v = pick?.view ?? null;
    if (['See the job', 'Choose where'].includes(pick?.needs)) pick.needs = v?.list && v.deal ? 'Choose where' : 'Set terms'; // it is in view now: say what there is to do
    const one = v ? { ...v, side, tone: pick.tone, gm: side === 'gm' && !v.panel ? gmStep(v, !!pick.needs && !v.list?.buys.some((b) => b.open)) : side === 'gm' && !v.list ? gmStep({ ...v, deal: null, can: { approve: v.can.approve, reject: v.can.reject, close: v.can.close } }) : null, needs: pick.needs ? 'Needs you' : null, waits: pick.waits === v.label ? null : pick.waits, stepK: pick.stepK, stepN: pick.stepN, backText: name, shop: v.id === this.fromShop,
      own: own(v), kicker: side === 'customer' ? (own(v) ? 'For yourself' : 'My order') : v.npc ? 'NPC requisition' : v.fixer === 'Retail' ? 'Retail order' : 'Requisition' } : null;
    const tools = [];
    if (tab === 'gm') tools.push({ action: 'times', icon: 'fa-solid fa-clock', text: 'How long things take…', tip: 'Days on the campaign calendar until sourced goods and contacts are there.' });
    if (tab === 'orders' && !ctx.noShopper) tools.push({ action: 'newOrder', icon: 'fa-solid fa-plus', text: 'Place a new order', tip: 'To the shop.' });
    if (tab === 'desk') for (const r of ctx.rates ?? []) tools.push({ action: 'rate', id: r.id, icon: 'fa-solid fa-truck-fast', text: `${r.name ? `${r.name}: ` : ''}Delivery rate · ${r.text}`, tip: 'Your own price for bringing goods to an NPC client. Your crew never pays it. You can set another price for one job while you negotiate it.' });
    const listTools = [];
    if (this.hist && src.v.back) listTools.push({ action: 'showDone', on: 'false', icon: 'fa-solid fa-eye-slash', text: 'Hide cleared', tip: 'Puts the cleared ones out of sight again.' });
    if (this.hist && src.v.clear) listTools.push({ action: 'clearDone', list: { desk: 'desk', orders: 'mine', gm: 'gm' }[tab], icon: 'fa-solid fa-broom', text: tab === 'desk' ? 'Clear finished' : 'Clear finished orders', tip: 'Out of your view. The records are kept.' });
    const empty = this.hist ? 'Nothing finished yet.' : tab === 'gm' ? (ctx.all.length ? 'Nothing is open. Routine orders go on by themselves.' : 'No orders in this world yet.') : tab === 'desk' ? 'No jobs right now. Requests from your crew and from clients land here.' : ctx.mine.length ? 'Nothing open.' : `No orders yet.${ctx.noShopper ? '' : ' Place your first one from the shop.'}`;
    const purpose = { desk: 'Jobs you do as a Fixer, for your crew and for clients.', orders: ctx.tabs.some((t) => t.id === 'desk') ? 'What you are getting for yourself.' : null }[tab] ?? null;
    return { side, name, purpose, open: this.deckOpen, hist: this.hist, groups, one, search: pick?.search ? { ...pick.search, step: seekStep(pick.search) } : null, tools, listTools, empty, hidden: this.hist ? src.v.hidden : 0,
      seg: [{ label: 'Active', value: 'false', on: !this.hist, n: flat(active).length }, { label: 'History', value: 'true', on: this.hist, n: done.length }],
      notes: tab === 'desk' ? (ctx.noAccount ?? []).map((a) => `${a.name} has no Crew Tools downtime account yet. A GM opens Downtime once to make it.`) : [],
      foot: tab === 'gm' && ctx.noCrews ? 'No crews are set up yet, so players can only buy retail. Set them under Edit crews.' : null, pick: rows.length ? (this.lost ? 'That deal is no longer here. Pick one on the left.' : 'Pick a deal on the left.') : empty };
  }

  /** One character's two balances, kept apart: whole Crew Tools days, and banked Fixer work hours. Own characters only. */
  _account(actor) {
    if (!actor?.isOwner) return null;
    const t = downtimeStatus(actor);
    if (t.kind === 'off') return null;
    if (t.kind !== 'ok') return { name: actor.name, unknown: true };
    return { name: actor.name, days: t.days, dayWord: t.days === 1 ? 'day' : 'days', reserved: t.reserved, bank: t.bank, dayPart: t.days * DAY_HOURS, potential: potentialHours(t), dayHours: DAY_HOURS, t };
  }

  _onRender() {
    const root = this.element; if (this._tabShown !== this.tab) { this._tabShown = this.tab; Hooks.callAll(`${MOD}.changed`); } // the console marks where you are
    const queue = root.querySelector('.rfd-queue');
    if (root.querySelector('.rfd-root')) deckStyle(root.ownerDocument);
    // the keyboard stays on what was pressed. When that is out of sight (Compact shows the picked thing instead of the list), it goes to the way back.
    const seen = (el) => !!el && el.offsetParent !== null && getComputedStyle(el).visibility !== 'hidden', take = (el) => seen(el) && (el.focus({ preventScroll: true }), true);
    if (this.backTo) { this.backTo = false; take(root.querySelector(':is(.rfd-row, .rfd-item).sel')); } else if (this.held) take(root.querySelector(this.held)) || take(root.querySelector('.rfd-pane .rfd-back'));
    this.held = null;
    if (queue) { if (this._selShown !== this.sel) { this._selShown = this.sel; const pane = root.querySelector('.rfd-pane'); if (pane) pane.scrollTop = 0; } if (this.jumpTo) queue.querySelector('.rfd-row.sel')?.scrollIntoView({ block: 'nearest' }); }
    if (this.jumpTo) { const el = root.querySelector('.rfx-order.jump'); this.jumpTo = null; el?.scrollIntoView({ block: 'center' }); }
    if (this.showMerchant) { const el = root.querySelector(`.rfx-merchant [data-shelf="${CSS.escape(this.showMerchant)}"]`)?.closest('.rfx-merchant'); this.showMerchant = null; el?.scrollIntoView({ block: 'start' }); }
    const input = root.querySelector('.rfx-search');
    if (input) {
      const apply = () => { const q = input.value.trim().toLowerCase(); this.search = input.value; let n = 0;
        for (const el of root.querySelectorAll('.rfx-list .ros-row')) { const hit = !q || el.dataset.key.includes(q); el.hidden = !hit; if (hit) n++; }
        const c = root.querySelector('.rfx-count'); if (c) c.textContent = `${n} item${n === 1 ? '' : 's'}`; };
      input.addEventListener('input', apply); apply();
      // the list stays where it was, also after an order or a look at another page. New words or another kind start at the top.
      const list = root.querySelector('.rfd-shoplist'); if (list) { list.scrollTop = this.shopTop; list.addEventListener('scroll', () => { this.shopTop = list.scrollTop; }); input.addEventListener('input', () => { list.scrollTop = 0; }); }
    }
    const mf = root.querySelector('.rfx-find-merchant');
    if (mf) {
      const F = this.find, box = (n) => mf.querySelector(`[name="${n}"]`);
      const apply = () => { let n = 0; const q = F.text.trim().toLowerCase(); for (const el of root.querySelectorAll('.rfx-merchant[data-key]')) { const d = el.dataset, on = (!q || q.split(/\s+/).every((w) => d.key.includes(w))) && (!F.trade || d.trade === F.trade) && (!F.who || (F.who === 'none' ? !d.known : d.known.split(' ').includes(F.who))) && (F.retired || d.retired !== 'true'); el.hidden = !on; if (on) n++; for (const l of el.querySelectorAll('.rfx-stock')) l.classList.toggle('hit', !!q && l.textContent.toLowerCase().includes(q)); }
        const c = root.querySelector('.rfx-mcount'); if (c) c.textContent = n ? `${n} merchant${n === 1 ? '' : 's'}` : 'No merchant fits.'; };
      box('text').addEventListener('input', (ev) => { F.text = ev.target.value; apply(); });
      for (const k of ['trade', 'who']) box(k).addEventListener('change', (ev) => { F[k] = ev.target.value; apply(); });
      box('retired')?.addEventListener('change', (ev) => { F.retired = ev.target.checked; apply(); });
      apply();
    }
    root.querySelector('.rfx-type')?.addEventListener('change', (ev) => { this.type = ev.target.value; this.shopTop = 0; this.render(); });
    for (const d of root.querySelectorAll('details[data-shelf]')) d.addEventListener('toggle', () => { if (d.open) this.unfolded.add(d.dataset.shelf); else this.unfolded.delete(d.dataset.shelf); });
    for (const r of root.querySelectorAll('input[data-from]')) r.addEventListener('change', () => { this.from.set(r.dataset.from, r.value); this.render(); });
    // An item dropped where one is asked for: onto a shelf that is being changed, and into the Shop.
    for (const box of root.querySelectorAll('.rfx-restock')) { const m = merchantById(box.querySelector('[data-action="stockAdd"]')?.dataset.id), field = box.querySelector('[name="item"]'); if (m && field) takesItems(box, { list: () => stockChoices(m), miss: (name) => this._say(`${name} is nothing ${m.name} could sell: they deal in ${TRADES[m.trade]?.label.toLowerCase() ?? 'other things'}.`),
      take: (p) => { field.value = `${p.name} (${eb(p.price)})`; Object.assign(field.dataset, { uuid: p.uuid, text: field.value }); } }); } // the item search keeps the cursor: Esc closes that, and not the window under it
    takesItems(root.querySelector('.rfd-shop'), { take: (p) => shopDoes.pick.call(this, null, { dataset: { uuid: p.uuid } }), miss: (name) => this._say(`${name} is not in the Shop's catalogue.`) });
    for (const r of root.querySelectorAll('input[data-pick]')) r.addEventListener('change', () => { this._pickWay(r.dataset.pick, r.value); this.render(); });
    for (const b of root.querySelectorAll('input[data-bring]')) b.addEventListener('change', () => { this.bringing.set(b.dataset.bring, b.checked ? Number(b.dataset.max) : 0); this.render(); });
    for (const b of root.querySelectorAll('input[data-parts]')) b.addEventListener('change', () => { this.partsOk = b.checked; this.render(); });
    for (const r of root.querySelectorAll('input[data-free]')) r.addEventListener('change', () => { this.free.set(r.dataset.free, r.value || null); this.render(); });
    for (const b of root.querySelectorAll('input[data-share]')) b.addEventListener('change', () => { const id = b.dataset.watch, all = [...root.querySelectorAll('input[data-share]')], to = b.dataset.share === 'crew' ? (b.checked ? 'crew' : []) : all.filter((x) => x.dataset.share !== 'crew' && x.checked).map((x) => x.dataset.share); this._do(async () => { await shareWatch(id, to); return !to.length ? 'Only you see it now.' : to === 'crew' ? 'The whole crew sees it now: the item and your name.' : `${to.length === 1 ? 'One crewmate sees' : `${to.length} crewmates see`} it now: the item and your name.`; }); });
    root.querySelector('.rfx-char')?.addEventListener('change', (ev) => { this.actorId = ev.target.value; this.render(); });
    for (const r of root.querySelectorAll('input[data-deal]')) r.addEventListener('change', () => { if (r.value === 'extra') this.extra.add(r.dataset.deal); else this.extra.delete(r.dataset.deal); this.render(); });
    for (const box of root.querySelectorAll('input[data-met]')) box.addEventListener('change', () => { if (box.checked) this.met.add(box.dataset.met); else this.met.delete(box.dataset.met); this.render(); });
    const priv = root.querySelector('.rfx-panel textarea[name="gmNote"]');
    if (priv) {
      priv.addEventListener('input', () => { if (this.panel) this.panel.gmNote = priv.value; });
      priv.closest('details').addEventListener('toggle', (ev) => { if (this.panel) this.panel.gmOpen = ev.target.open; });
    }
    const why = root.querySelector('.rfx-panel textarea[name="note"]');
    if (why) { why.addEventListener('input', () => { if (this.panel) this.panel.note = why.value; }); if (this._whyFocus) { why.focus(); why.setSelectionRange(why.value.length, why.value.length); } }
    this._whyFocus = false;
  }

  /** GM: Fixers who are looking for a contact right now, and who they are about to find. */
  _searches() {
    const list = merchants(), known = this.market.contacts;
    return pendingOf(known).map((p) => { const m = list.find((x) => x.id === p.merchantId), who = game.actors.get(p.actorId); if (!m || !who) return null;
      const free = list.filter((x) => x.trade === m.trade && x.id !== m.id && !x.retired && !knows(known.find((c) => c.actorId === p.actorId && c.merchantId === x.id), p.live));
      return { id: p.id, live: p.live, fixer: who.name.split(' ')[0], name: m.name, trade: TRADES[m.trade].label, who: levelLabel(m), ready: !!p.eta, pct: progress(p.eta, world()), when: p.eta ? `They meet ${etaText(p.eta, world())}` : 'Waiting for his work hours', word: p.eta?.note ?? null, others: free.map((x) => ({ id: x.id, name: x.name })) }; }).filter(Boolean);
  }

  /* ---------------- actions ---------------- */
  /** One way to run a GM's or player's click: once at a time, and whatever comes of it ends up in the status line. */
  async _do(work) { if (this.busy) return; this.busy = true; try { const said = await work(); if (typeof said === 'string') this.status = said; } catch (e) { this.status = e.message; } finally { this.busy = false; this.render(); } }
  /** Finished orders: out of sight for this user, or back. Nothing is deleted. */
  static async #clearDone(ev, el) {
    const user = game.user, which = el.dataset.list, ids = visibleOrders().filter((o) => DONE.has(o.state) && (user.isGM || (which === 'desk' ? o.fixerUserId === user.id : o.customerUserId === user.id)) && !actionsFor(o, { userId: user.id, isGM: user.isGM }).includes('ack')).map((o) => o.id);
    try { this.unclear = false; await clearOrders(ids); this._say('Cleared from your view. The records are kept.'); } catch (e) { this._say(e.message); }
  }
  static async #showDone(ev, el) { this.unclear = el.dataset.on === 'true'; this.status = ''; this.render(); }
  static #foldAll(ev, el) { const on = el.dataset.on === 'true'; for (const m of merchants()) if (on) this.unfolded.add(m.id); else this.unfolded.delete(m.id); this.render(); }
  static #view(ev, el) { this.tab = el.dataset.tab; this.status = ''; this.hist = false; this.deckOpen = false; this.render(); }
  /* ---- Deck: the queue beside one selected deal ---- */
  static #deckPick(ev, el) { const id = el.dataset.id; if (this.panel && this.panel.id !== id) this.panel = null; this.sel = id; this.lost = false; this.deckOpen = true; this.status = ''; this.render(); }
  static #deckSeg(ev, el) { this.hist = el.dataset.on === 'true'; this.sel = null; this.lost = false; this.deckOpen = false; this.panel = null; this.status = ''; this.render(); }
  static #deckBack() { this.deckOpen = false; this.basketIn = false; this.backTo = true; this.render(); }
  /** back to that merchant's card on the phone's Contacts page. This window is at the Desk again, or the next click on Fixer would land on the shelf. */
  static async #toContacts(ev, el) { const who = personOf(el.dataset.id); this.shelfOf = null; this.tab = 'desk'; await this.render(); book()?.open?.(who); }
  /** Work hours, explained once and in one place (0.18.0): the same words as behind Home's "Hours to spend". */
  static async #hoursHelp(ev, el) { await explainHours(game.actors.get(el.dataset.id) ?? null, { fromFixer: true }); }
}
Object.assign(FixerApp.prototype, shopView, sourceView, orderPageView, stepsView, listView, merchantView, gigsView, gmView); // its pages, each in a file of its own
