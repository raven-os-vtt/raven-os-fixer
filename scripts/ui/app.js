/**
 * ui/app.js — the Fixer window (ApplicationV2 on the RAVEN//OS kit). It shows the real state from the
 * records and re-renders in place. One primary action per view: Buy/Ask for a customer, Fulfil for a Fixer, Hand Off for both.
 */
import { MOD, setting, liveAllowed, supplier as supplierOpponent, leadTable, dealTrack } from '../foundry/config.js';

import { products, cached, TYPE_LABEL, SELLABLE, priceTiers } from '../foundry/catalogue.js';
import { fixersFor, fixerCandidates, charactersOf, myFixers, operatorRank, groups, needsPairing, identity, deliveryRate, setDeliveryRate } from '../foundry/crew.js';
import { rateText, readRate } from '../core/delivery.js';
import { explainHours } from './hours-help.js';
import { append, appendNext, allOrders, findOrder, visibleOrders, hasRecord, serverNow, gmNotes, clearedIds, clearOrders, showCleared } from '../foundry/store.js';
import { executorOnline, gmDecide, scheduleReconcile, assessOrder, gmReview, gmResolve, gmWithdraw, gmAck, gmStand, gmKeep, gmCallOff, gmArrive, gmStop, gmMeet, gmMeetOther, gmNoMeet, gmAsk, gmBid, gmAnswer, gmDealer, gmMove, gmUndo, gmInParts, gmCut, gmTakeBack, cutText, Stale } from '../foundry/executor.js';
import { STEP_NAME } from '../core/recovery.js';
import { availability } from '../core/routes.js';
import { categoryOf, purchaseUnit, lineTotal, TIER_LABELS } from '../core/prices.js';
import { fixerSourcingHours, retailHours, spendHours, potentialHours, askSaves, contactHours, DAY_HOURS, DEFAULT_ACTIVITIES } from '../core/hours.js';
import { merchants, merchantById, campaignWeek, shelf, contacts, strangers, callOff, grantContact, saveMerchant, setStock, resetStock, stockChoices } from '../foundry/merchants.js';
import { TRADES, SIZES, tradeOf, bargains, levelLabel, knows, settled, leftOf, extraGone, askedThisWeek, pendingOf, helloOf } from '../core/merchants.js';
import { OPEN_SOURCE } from '../core/source.js';
import { dateText, etaText, progress, onTheWay, leadHours, leadOf, spanText } from '../core/transit.js';
import { DANGER, gigDone, winText, gigPot, splitText, mostEach } from '../core/gigs.js';
import { visibleGigs, gigCan, answerGig, haggleGig, setGig, addToGig, splitGig, expectPayout, playerName, talker } from '../foundry/gigs.js';
import { gigForm, gigEditForm, shareForm, addForm, someForm, unaware } from './gig-form.js';
import { fillGigPayout } from '../foundry/payout.js';
import { delayForm, timesForm } from './dates.js';
import { operatorCap } from '../core/reach.js';
import { book, personOf, trusts } from '../foundry/people.js';
import { mayTakeFrom, ownChoices, ownSome } from '../foundry/own.js';
import { watches, eyeOf, eyeKept, watchFor, lookNow, watchingFor, keepWatching, stopWatching, shareWatch, crewmates } from '../foundry/watch.js';
import { watchDeck } from './watch-view.js';
import { ownText, special } from '../core/own.js';
import { merchantForm } from './merchant-form.js';
import { downtimeStatus } from '../foundry/downtime.js';
import { STATE, STATE_LABEL, WAIT, RECOVERY, actionsFor, canWithdraw, gmQueue, legacyCommitted, openOffers, npcTotal, goodsPay, bonusFor, feeFor, haggledPay, handoffsOf, stepsDone, fulfilRev, inHand, inTransit, atHand, handsLeft, payParts } from '../core/orders.js';
import { offerFigures } from '../foundry/offers.js';
import { rollHaggle } from '../foundry/haggle.js';
import { saleAfter, buyAfter, buyDeal, extraAllowed, extraOpen, dealOf, dealHolds, coversOf, coversList, wonPrice, triedWith } from '../core/haggle.js';
import { supplierOf, isList, withBuys, linesOf, lineText, unitsIn, linePrice, listTotal, isOpenSupplier, LIST_MAX, faceOf, liveDrop, isDrop, dropGiven, dropPaid } from '../core/requisition.js';
import { openLines, canChoose, termsFor, nextBuy, canList, dropTerms, bonusOpen, openUnits } from '../core/job.js';
import { takesItems } from './item-drop.js';
import { draftOf, lockOf, bestShelf, sourceOf, lineState, lotState, sumsOf, dropsText, supplierTalk, otherTries, sharesOf, sellerName, dealerOf, goodsText, goodsBrief } from './list-view.js';
import { postList, noLists } from '../foundry/lists.js';
import { supplierPays, beyondReach } from '../core/settlement.js';
import { npcOfferForm } from './offer-form.js';
import { dealView, endedText, boughtOf } from './deal-view.js';
import { placeOf, gmStep, seekStep, gigDeck } from './deck-view.js';
import { goLook } from './look.js';
import { hasDealer, dealerPrice, asking, trackOf, dealerLine, paidDealer, playing, stage, onHim } from '../core/deal.js';
import { whereIs, handover, lotsNow } from '../foundry/goods.js';
import { tellHandover, handText, gotOf, BAD } from '../core/handover.js';
import { registry } from '../foundry/registry.js';
import { tasks as homeRows, restingJobs } from '../foundry/console.js';

const { ApplicationV2, HandlebarsApplicationMixin, DialogV2 } = foundry.applications.api;
const eb = (n) => `${Number(n).toLocaleString('en-US')}eb`;
/** "Ivars'", "Cog's". */
const poss = (n) => `${n}${/s$/i.test(n) ? "'" : "'s"}`;
const esc = (t) => foundry.utils.escapeHTML(String(t ?? ''));
let app = null;
/** Is the Deck interface running (Interface Core 0.21+)? Classic keeps templates/*.hbs; Deck draws templates/deck/*.hbs with the same data-actions. */
const deckOn = () => !!game.modules.get('raven-os-interface-core')?.api?.deck?.on;
/** Bumped with every change to styles/fixer-deck.css, so no browser keeps an old copy. */
const DECK_BUILD = '22';
let deckParts = false;
/** Deck's stylesheet for this module: only asked for while Deck runs, and every rule in it sits under html.ros-deck. */
export function deckStyle(doc = globalThis.document) {
  const file = 'styles/fixer-deck.css'; if (!doc?.head?.querySelector || doc.head.querySelector(`link[data-raven-os-fixer="${file}"]`)) return;
  const link = doc.createElement('link'); link.rel = 'stylesheet'; link.dataset.ravenOsFixer = file; link.href = `${foundry.utils.getRoute(`modules/${MOD}/${file}`)}?v=${game.modules.get(MOD).version}-${DECK_BUILD}`; doc.head.append(link);
}
/** Deck with the shared Contacts: a Fixer looks for new contacts there (ui/look.js), and this window keeps their shelves. */
const phoneLook = () => deckOn() && !!book()?.sections;
/** A buyer's own order that waits for them. */
/** Deck: something a Fixer gets for himself. */
const selfOrder = (o) => !!o.fixerUserId && o.fixerUserId === o.customerUserId;
const mineNow = (v) => !!(v.can.accept || v.can.receive || v.can.got || v.can['out-yes']);
const world = () => Number(game.time?.worldTime) || 0;
/** Until the Fixer sends the job, the deal shown is the one picked on screen. */
const OPEN_FOR_DEAL = new Set([STATE.REQUESTED, STATE.ACCEPTED, STATE.REVISED, STATE.APPROVAL]);
/** In a list: what this person can do something about, then what is still going on, then what is done. Newest first within each. */
const DONE = new Set([STATE.DELIVERED, STATE.DECLINED, STATE.CANCELLED, STATE.REFUNDED, STATE.RESOLVED, STATE.ENDED]);
const openFirst = (list) => { const rank = (v) => (v.can.accept || v.can.receive || v.can.got || v.can.give || v.can.bring || v.can.buy || v.can.fine || v.can['out-yes'] ? 0 : v.done ? 2 : 1); return list.map((v, i) => [v, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(([v]) => v); };
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const cap1 = (t) => (t ? t[0].toUpperCase() + t.slice(1) : t);
/** When it is there, said on its own: the work hours come first, and what is ordered travels after them. */
const spanless = (h) => (h ? `here ${spanText(h)} after the work` : 'here once the work is done');
/** The same behind the hours it takes: "2.5h of work, then here in a day". */
const workThen = (hours, h) => `${hours}, then here ${h ? `in ${spanText(h)}` : 'at once'}`;
/** What a reset gives back, added up per person: someone who paid and was paid the same reads nothing. */
const added = (adjust) => { const by = new Map(); for (const x of adjust ?? []) { const k = `${x.actorId}/${x.kind}/${x.kind === 'goods' ? `${x.name}${x.back ? '/back' : ''}` : ''}`; by.set(k, { ...x, amount: (by.get(k)?.amount ?? 0) + x.amount }); } return [...by.values()].filter((x) => x.amount); };
const lines0 = (o, isGM, who, mine) => { const l = added(o.refund?.adjust).filter((x) => isGM || mine(x.actorId) || x.back).map((x) => x.back && x.place ? backText(isGM ? x : { ...x, from: null }) : `${isGM ? `${who(x.actorId)}: ` : ''}${x.kind === 'eb' ? `${x.amount > 0 ? '+' : '−'}${eb(Math.abs(x.amount))}` : x.kind === 'goods' ? `−${x.amount} × ${x.name}` : `+${x.amount}h of work`}`); return l.length ? `${l.join('; ')}.` : ''; };
/** What the state of a gig means, for when someone points at it. */
const GIG_TIP = { 'Done, not paid yet': 'The job is over. The GM still has to pay everyone who was in.', Failed: 'It went wrong. Nobody is paid.', 'Called off': 'The client no longer wants it.', Paid: 'The job is over and everyone has their pay.', 'Nobody took it': 'The date to answer has passed and nobody said yes.', 'Past its date': 'It should have been finished by now. The GM decides what that means.', 'Under way': 'At least one of them said yes.', Offered: 'It is out there. Nobody has to answer yet.', "You're in": 'You said yes. You get paid when it is done.', 'You passed': 'You said no. You can still change your mind while it is open.', 'Too late to join': 'The date to answer has passed.' };
/** What the state of an order means. A deal on the track is told by where it is. */
const orderTip = (o) => { const at = stage(o); if (at) return { way: 'The work is done. The goods are on their way to the Fixer.', found: 'The dealer has it and waits for the Fixer.', dealer: 'The money is on the table. The dealer decides.', has: 'The Fixer has bought it and carries it.', ready: o.npc ? 'The Fixer is with the client, who has to agree to what is asked.' : 'The Fixer has it ready. The buyer pays with a click.', paid: 'Both said yes. It changes hands.', held: 'Something is in the way. It goes on by itself when that clears.' }[at];
  return { requested: 'Asked for. The Fixer has not answered yet.', accepted: 'The Fixer took it and still has to get it.', revised: 'The Fixer asks another price. The buyer has to answer.', ready: 'Agreed. It goes on by itself.', settling: 'It is being carried out.', delivered: 'Finished: paid and handed over.', approval: 'A GM has to say yes first.', declined: 'Turned down. Nothing was paid.', cancelled: 'Called off before it started. Nothing was paid.', attention: 'Something does not add up. A GM has to look.', review: 'A GM stopped it to have a look.', reconcile: 'It stopped halfway. A GM has to decide.', refunding: 'A GM is giving everything back.', refunded: 'Taken back: everyone has what they had.', resolved: 'Closed by a GM by hand.', ended: 'It came to nothing.' }[o.state] ?? ''; };
/** Will this order run on the deal track, or does it already? */
const onTrack = (o) => !!o.track || (o.live && !o.claim && !!o.fixerActorId && o.fixerActorId !== o.customerActorId && dealTrack());
/** Something of his own went back to its place. */
const backText = (x) => x.stays ? `${x.amount} × ${x.name} stays where it is now${x.place ? ` (${x.place})` : ''}` : x.from ? `${x.amount} × ${x.name}: from ${x.from} back to ${x.place ?? 'where it was'}` : `${x.amount} × ${x.name} back ${x.place ? `where it was (${x.place})` : 'where it was'}`;
const over0 = (o) => o.state === STATE.DELIVERED && !o.result?.simulated;

export function openFixer(opts = {}) {
  app ??= new FixerApp(); let warned = false;
  if (opts.tab === 'contacts' && !opts.merchantId && !game.user.isGM && phoneLook()) { book().open(); return app; } // Deck: whom a Fixer knows is on the phone
  if (opts.actorId) {
    app.actorId = opts.actorId;
    // Never quietly shop as someone else than the sheet it was opened from.
    if (!game.user.isGM && !identity(game.user.id, opts.actorId).ok) { warned = true; app.status = `You can't trade as ${game.actors.get(opts.actorId)?.name ?? 'that character'}: it has to be your assigned character, or be paired with you in the crew editor.`; }
  }
  if (opts.tab) { if (app.tab && app.tab !== opts.tab) { if (!warned) app.status = ''; app.deckOpen = false; } app.tab = opts.tab; } // what the last tab said is not about this one
  if (opts.merchantId) { app.unfolded.add(opts.merchantId); app.showMerchant = app.shelfOf = opts.merchantId; app.find = { text: '', trade: '', who: '', retired: false }; }
  if (opts.tab === 'desk' && opts.orderId && deckOn() && selfOrder(visibleOrders().find((o) => o.id === opts.orderId) ?? {})) app.tab = 'orders'; // his own: on My orders
  if (opts.watchId) { app.watchSel = opts.watchId; app.deckOpen = true; }
  if (opts.orderId) app.jumpTo = opts.orderId; // shown and marked once it is drawn
  if (deckOn()) deckStyle();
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
/** The things he has picked “Keep an eye out” for and is not watching yet, or that came back to him since. */
const eyesOf = (D) => [...new Set(D.open.filter((l) => D.picks.get(l.key)?.key === 'eye').map((l) => l.id))].filter((part) => { const w = eyeOf(D.id, part); return !w || w.came; });
export const onOffer = (item) => app?.rendered && app.tab === 'desk' && !!item?.parent && allOrders().some((o) => (isList(o) ? canChoose(o) : OPEN_FOR_DEAL.has(o.state) && !o.source) && o.fixerUserId === game.user.id && (o.lines ?? [o.line]).some((l) => l.type === item.type) && mayTakeFrom(item.parent, o.fixerActorId, o.fixerUserId));

/** GM: the NPC offer form. Answers with a line saying what happened, or null when it was closed. */
export async function postFromForm() {
  const r = await npcOfferForm(); if (r?.orderId && app?.rendered && app.tab === 'gm' && deckOn()) app.jumpTo = r.orderId; // Deck: the one just sent is the one in view
  return r ? `Requisition sent to ${r.target.name}. ${r.live ? 'It really moves money and hours.' : 'It is a preview: nothing will move.'}` : null;
}

class FixerApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: 'raven-os-fixer', classes: ['ros', 'rfx'], tag: 'div',
    window: { title: 'RAVEN//OS — Fixer', icon: 'fas fa-handshake', resizable: true },
    position: { width: 920, height: 660 },
    actions: {
      view: FixerApp.#view, pick: FixerApp.#pick, qty: FixerApp.#qty, route: FixerApp.#route, request: FixerApp.#request,
      cancel: FixerApp.#customer, accept: FixerApp.#customer, decline: FixerApp.#customer,
      haggle: FixerApp.#haggle, look: FixerApp.#look, callOff: FixerApp.#callOff, merchantEdit: FixerApp.#merchantEdit, merchantRetire: FixerApp.#merchantRetire, grant: FixerApp.#grant, take: FixerApp.#take, handover: FixerApp.#handover, npcOffer: FixerApp.#npcOffer,
      fulfil: FixerApp.#fulfil, reprice: FixerApp.#reprice, refuse: FixerApp.#refuse, lock: FixerApp.#lock, way: FixerApp.#way, jobRate: FixerApp.#jobRate, hoursHelp: FixerApp.#hoursHelp,
      approve: FixerApp.#gm, reject: FixerApp.#gm, closeOrder: FixerApp.#gm, openItem: FixerApp.#openItem,
      receive: FixerApp.#hand, give: FixerApp.#hand, byHand: FixerApp.#byHand, buy: FixerApp.#buy, walk: FixerApp.#walk, outAsk: FixerApp.#out, outYes: FixerApp.#out, outNo: FixerApp.#out, outBack: FixerApp.#out,
      asks: FixerApp.#asks, bid: FixerApp.#bid, answer: FixerApp.#answer, fine: FixerApp.#fine, rate: FixerApp.#rate, dealer: FixerApp.#dealer, undealer: FixerApp.#dealer, move: FixerApp.#move, undo: FixerApp.#undo, stand: FixerApp.#stand, keep: FixerApp.#keep, letgo: FixerApp.#keep, calloff: FixerApp.#panelOpen, callOffGo: FixerApp.#callOffGo,
      clearDone: FixerApp.#clearDone, showDone: FixerApp.#showDone, newOrder: FixerApp.#newOrder, stock: FixerApp.#stock, stockAdd: FixerApp.#stockAdd, stockReset: FixerApp.#stockReset, fold: FixerApp.#foldAll,
      arrive: FixerApp.#arrive, delay: FixerApp.#delay, stop: FixerApp.#stop, meet: FixerApp.#meet, times: FixerApp.#times, goto: FixerApp.#goTo,
      gigNew: FixerApp.#gigNew, gigIn: FixerApp.#gigSay, gigOut: FixerApp.#gigSay, gigShare: FixerApp.#gigShare, gigHaggle: FixerApp.#gigHaggle, gigEdit: FixerApp.#gigEdit, gigSet: FixerApp.#gigSet, gigPay: FixerApp.#gigPay, gigAdd: FixerApp.#gigAdd, gigSplit: FixerApp.#gigSplit,
      review: FixerApp.#panelOpen, resolve: FixerApp.#panelOpen, withdraw: FixerApp.#panelOpen, panelMode: FixerApp.#panelMode, panelGo: FixerApp.#panelGo, panelShut: FixerApp.#panelShut, ack: FixerApp.#ack,
      deckPick: FixerApp.#deckPick, deckSeg: FixerApp.#deckSeg, deckBack: FixerApp.#deckBack, eye: FixerApp.#eye, eyeList: FixerApp.#eyeList, eyeKeep: FixerApp.#eyeKeep, eyeStop: FixerApp.#eyeStop, watchPick: FixerApp.#watchPick, watchAdd: FixerApp.#watchAdd, watchGo: FixerApp.#watchGo,
      listItem: FixerApp.#listItem, asList: FixerApp.#asList, splitAdd: FixerApp.#splitAdd, splitQty: FixerApp.#splitQty, bring: FixerApp.#bring, deliver: FixerApp.#deliver, deliverHand: FixerApp.#deliver, takeBack: FixerApp.#takeBack, inParts: FixerApp.#inParts, cutOpen: FixerApp.#cutOpen, haggleList: FixerApp.#haggleList, lockList: FixerApp.#lockList, unlock: FixerApp.#unlock, basketAdd: FixerApp.#basketAdd, basketOpen: FixerApp.#basketOpen, basketQty: FixerApp.#basketQty, basketDrop: FixerApp.#basketDrop, basketTo: FixerApp.#basketTo, basketSend: FixerApp.#basketSend,
      gigPick: FixerApp.#gigPick, gigPart: FixerApp.#gigPart, toContacts: FixerApp.#toContacts, shopFor: FixerApp.#shopFor,
    },
  };
  static PARTS = { body: { template: `modules/${MOD}/templates/fixer.hbs`, scrollable: ['.rfx-list', '.rfx-orders'] } };
  /** Deck has its own templates (templates/deck). Asked at every draw, so a Deck that stopped gives the Classic page back. */
  _configureRenderParts(options) {
    const parts = super._configureRenderParts(options);
    if (deckOn()) Object.assign(parts.body, { template: `modules/${MOD}/templates/deck/fixer.hbs`, scrollable: ['.rfx-orders', '.rfd-queue', '.rfd-pane'] });
    return parts;
  }
  /** Deck's partials are asked for once, before the first Deck draw: Classic never loads them. */
  async _preRender(context, options) {
    if (deckOn() && !deckParts) { await foundry.applications.handlebars.loadTemplates(Object.fromEntries(['deal', 'row', 'step', 'shop', 'gigs', 'haggle', 'watch', 'list', 'free'].map((n) => [`rfxDeck${n[0].toUpperCase()}${n.slice(1)}`, `modules/${MOD}/templates/deck/${n}.hbs`]))); deckParts = true; }
    const el = deckOn() ? this.element?.ownerDocument?.activeElement : null; this.held = el && this.element.contains(el) && el.dataset?.action ? Object.entries(el.dataset).map(([k, v]) => `[data-${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}="${CSS.escape(v)}"]`).join('') : null;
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
  /** The Desk's finished deals are folded away until this user opens them. */
  finOpen = false;
  /** Finished gigs are folded away until this user opens them. */
  overOpen = false;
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
  /** Deck: the deal selected beside the queue (an order id, or `search:<id>:<live>`), whether the queue shows History, and in a narrow window whether the deal is in front. */
  sel = null; hist = false; deckOpen = false;
  /** Deck: the tab the selection belongs to, and whether the selected deal is gone altogether (then nothing is selected until the player picks). */
  selTab = null; lost = false;
  /** Deck: the gig in view and the part of the list it is in, how far the Shop's list was scrolled, and whether the way back has just been pressed (then the row gets the keyboard). */
  told = { text: '', now: '', at: 0 };
  gigAt = { part: null, sel: null, lost: false }; shopTop = 0; backTo = false;
  /** Deck: the order just placed in the Shop (its page has a way back there), and what had the keyboard before a redraw. */
  fromShop = null; held = null;
  /** Deck: the entry in view on the Watchlist. */
  watchSel = null;
  /** Deck: the merchant whose shelf is shown, by id (the page behind "See the shelf" on their card in Contacts). */
  shelfOf = null;
  /** A merchant to bring into view on the next redraw, by id. */
  showMerchant = null;
  /** What the window needs to know about merchants right now: { week, list, contacts, orders, shelves }. */
  market = null;
  /** What the Shop's list showed last: a click sends exactly that. */
  basketShown = null; deliverShown = new Map();

  #say(text) { this.status = text; if (!/^You're ready\./.test(text)) this.sayFor = null; this.render(); }
  #order(id) { return findOrder(id, visibleOrders()); }
  /** What a click on a job is about: the delivery that is going on, if there is one. */
  #target(id) { const o = this.#order(id), f = o ? faceOf(o) : null; return f?.self ? this.#order(f.self) : o; }

  async _prepareContext() {
    const user = game.user, isGM = user.isGM;
    const chars = charactersOf(user), actor = chars.find((a) => a.id === this.actorId) ?? chars[0] ?? null;
    this.actorId = actor?.id ?? null;
    const fixerChars = myFixers(user);
    const tabs = [];
    if (!isGM) tabs.push({ id: 'shop', label: 'Shop' }, { id: 'orders', label: 'My orders' });
    if (fixerChars.length || visibleOrders().some((o) => o.fixerUserId === user.id)) tabs.push({ id: 'desk', label: 'Fixer desk' });
    if (fixerChars.length) tabs.push({ id: 'contacts', label: book() ? 'Merchants' : 'Contacts' }); // with the shared Contacts, that word is the phone's
    if (!isGM && actor && deckOn()) tabs.push({ id: 'watch', label: 'Watchlist' }); // Classic goes once Deck is signed off: it gets no new page
    tabs.push({ id: 'gigs', label: 'Gigs' });
    if (isGM) tabs.unshift({ id: 'gm', label: 'Requisitions' }); if (isGM) tabs.push({ id: 'merchants', label: 'Merchants' });
    if (!tabs.some((t) => t.id === this.tab)) this.tab = (deckOn() && fixerChars.length ? 'desk' : tabs[0]?.id) ?? 'shop'; // Deck: a Fixer starts at the Desk, everybody else in the Shop
    if (this.tab === 'contacts' && phoneLook() && !this.shelfOf) this.tab = 'desk'; // no list of merchants here on Deck: they are in Contacts
    const orders = visibleOrders();
    if (this.sayFor && DONE.has(orders.find((o) => o.id === this.sayFor)?.state)) { this.status = ''; this.sayFor = null; } // "still has to accept" is over
    const online = executorOnline();
    await this.#loadMarket(fixerChars);
    const view = (o) => this.#orderView(o, { online, isGM });
    const mine = openFirst(orders.filter((o) => o.customerUserId === user.id).map(view));
    // Deck: the Desk is work for others. What a Fixer gets for himself is one of his own orders, with his steps on it there (Kieran, 2026-12-28).
    const desk = openFirst(orders.filter((o) => o.fixerUserId === user.id && !(deckOn() && selfOrder(o))).map(view));
    const jobs = visibleGigs(), gigViews = jobs.map((g) => this.#gigView(g, isGM));
    const still = restingJobs(), resting = (o) => still.has(o.id); // he keeps an eye out: it waits for a way, not for him
    const waiting = (o) => o.can.fulfil || o.can.take || o.can.handover || o.list?.needs || (o.deal && (o.can.buy || o.can.give || o.can.bring || o.can.fine || o.can['out-yes']));
    const holding = desk.filter((o) => o.hand && !waiting(o)), todo = desk.filter(waiting), queue = isGM ? gmQueue(orders, { now: serverNow() }).map(view) : [];
    for (const t of tabs) { t.active = t.id === this.tab; t.count = { orders: mine.filter((o) => mineNow(o) || (deckOn() && waiting(o) && !resting(o))).length, desk: todo.filter((o) => !resting(o)).length + holding.filter((o) => o.can.give).length, gm: queue.length, gigs: gigViews.filter((g) => g.calls).length, watch: watches(actor?.id).filter((w) => !w.of && w.hit).length }[t.id] || null; }

    // Finished orders pile up. Each user clears their own view; the records stay.
    const gone = clearedIds(), split = (l) => { const done = l.filter((v) => v.done), hid = done.filter((v) => gone.has(v.id) && v.id !== this.jumpTo && v.id !== this.sel); return { open: l.filter((v) => !v.done), done: this.unclear ? done : done.filter((v) => !hid.includes(v)), hidden: this.unclear ? 0 : hid.length, back: this.unclear && hid.length > 0, clear: done.some((v) => !gone.has(v.id)) }; };
    const allViews = isGM ? orders.filter((o) => !inTransit(o) && !openOffers([o]).length && !(inHand(o) && o.paused) && !(o.track && o.state === STATE.SETTLING)).map(view).map((x) => (queue.some((q) => q.id === x.id) ? { ...x, panel: null, can: { ...x.can, review: false, resolve: false } } : x)) : [];
    const liveHere = isGM ? setting('liveMode') : liveAllowed([actor?.id]);
    const ctx = { tab: this.tab, tabs, isGM, contactHours: contactHours(), simulated: !liveHere, liveNote: isGM && liveHere, status: this.status, busy: this.busy, online,
      noRecord: !isGM && !hasRecord(), noShopper: !isGM && !actor, actor: actor ? { id: actor.id, name: actor.name, wealth: eb(actor.system?.wealth?.value ?? 0) } : null,
      chars: chars.length > 1 ? chars.map((a) => ({ id: a.id, name: a.name, sel: a.id === actor?.id })) : null,
      time: !isGM && actor ? this.#account(actor) : null,
      mine, mineView: split(mine), desk: { todo, holding, rest: desk.filter((o) => !waiting(o) && !o.hand), view: split(desk.filter((o) => !waiting(o) && !o.hand)) }, queue,
      way: isGM ? orders.filter((o) => inTransit(o) && !queue.some((q) => q.id === o.id)).map(view) : [], searches: isGM ? this.#searches() : [],
      gigs: { open: gigViews.filter((g) => !g.done), done: gigViews.filter((g) => g.done), doneOpen: this.overOpen || gigViews.some((g) => g.done && g.jump), any: gigViews.length > 0 },
      hands: isGM ? orders.filter((o) => (atHand(o) || (!!o.track && o.state === STATE.SETTLING && !inTransit(o))) && !queue.some((q) => q.id === o.id)).map(view) : [],
      all: allViews, allView: split(allViews), offers: isGM ? openOffers(orders).map(view) : [], legacy: isGM ? legacyCommitted(orders).map(view) : [],
      groupSource: { fixer: 'this module\'s commerce groups', 'interface-core': 'the shared crew registry', hq: 'HQ Extension crews', none: 'none set' }[groups().source], noCrews: groups().source === 'none' };
    if (this.tab === 'desk') { ctx.noAccount = fixerChars.map((f) => this.#account(game.actors.get(f.actorId))).filter((a) => a?.unknown); ctx.finOpen = this.finOpen || this.unclear || ctx.desk.view.done.some((v) => v.jump); ctx.rates = fixerChars.map((f) => ({ id: f.actorId, name: fixerChars.length > 1 ? f.name.split(' ')[0] : null, text: rateText(deliveryRate(game.actors.get(f.actorId)), eb) })); }
    if (this.tab === 'contacts') ctx.fixers = fixerChars.map((f) => this.#contactsView(f));
    if (this.tab === 'merchants') Object.assign(ctx, await this.#merchantsView());
    if (this.tab === 'shop') Object.assign(ctx, await this.#shop(user, actor));
    if (this.tab === 'watch') { ctx.watch = watchDeck(watches(actor.id), { sel: this.watchSel, open: this.deckOpen, eb, first: (id) => (game.actors.get(id)?.name ?? 'Somebody').split(' ')[0], name: (id) => game.actors.get(id)?.name ?? 'Somebody', crew: crewmates(actor.id), fixer: fixerChars.some((f) => f.actorId === actor.id), client: (id) => { const o = this.#order(id); return o ? (o.npc ? o.npc.name : (game.actors.get(o.customerActorId)?.name ?? 'the buyer').split(' ')[0]) : 'a job'; }, since: (t) => dateText(t).split(',')[0] }); this.watchSel = ctx.watch.sel; }
    if (deckOn()) this.#deckPage(ctx);
    return ctx;
  }

  /** Deck (0.20.0): the app this tab belongs to, its heading, and the page under it. */
  #deckPage(ctx) {
    const { isGM } = ctx, place = ctx.place = placeOf(this.tab, ctx.tabs, { isGM, phone: phoneLook() }), tool = (action, icon, text, tip, id) => ({ action, icon, text, tip, id });
    if (['desk', 'orders', 'gm'].includes(this.tab)) ctx.deck = this.#deckView(ctx);
    if (this.tab === 'gigs') { ctx.gigDeck = gigDeck([...ctx.gigs.open, ...ctx.gigs.done], this.gigAt, { isGM, jump: this.jumpTo?.startsWith('gig-') ? this.jumpTo.slice(4) : null, open: this.deckOpen }); if (ctx.gigDeck.one?.jump) ctx.gigDeck.open = this.deckOpen = true; else if (!ctx.gigDeck.one) ctx.gigDeck.open = false; }
    if (this.tab === 'contacts' && phoneLook()) ctx.shelfPage = { id: this.shelfOf, known: ctx.fixers.flatMap((f) => f.known.map((m) => ({ ...m, open: true, toShop: !ctx.noShopper }))).filter((m, i, l) => m.id === this.shelfOf && l.findIndex((x) => x.id === m.id) === i) };
    if (this.tab === 'shop') ctx.shopOpen = this.deckOpen && !!(ctx.detail || ctx.basket?.in);
    place.head = !isGM ? [] : this.tab === 'gm' ? [tool('npcOffer', 'fa-solid fa-plus', 'New NPC requisition…', 'Send a Fixer a job from someone in Night City.')] : this.tab === 'gigs' ? [tool('gigNew', 'fa-solid fa-plus', 'Send a gig…', 'A job for one player, a crew or everyone.')] : this.tab === 'merchants' ? [tool('merchantEdit', 'fa-solid fa-plus', 'Add merchant…', 'Someone new who sells.', '')] : [];
    place.seg = this.tab === 'gm' ? ctx.deck.seg.map((s) => ({ ...s, action: 'deckSeg' })) : this.tab === 'gigs' ? ctx.gigDeck.seg.map((s) => ({ ...s, action: 'gigPart' })) : null;
    // What the bottom line said is about the deal as it was: once that has moved on, and there was time to read it, it goes.
    const now = ctx.deck?.one ? `${ctx.deck.one.id} ${ctx.deck.one.label}` : ctx.gigDeck?.one ? `${ctx.gigDeck.one.id} ${ctx.gigDeck.one.label}` : this.tab;
    if (this.told.text !== this.status) this.told = { text: this.status, now, at: Date.now() }; else if (this.status && now !== this.told.now && Date.now() - this.told.at > 5000) { ctx.status = this.status = ''; this.told = { text: '', now, at: 0 }; }
    place.open = !!(ctx.deck?.open || ctx.gigDeck?.open || ctx.shopOpen || ctx.watch?.open);
  }

  /**
   * Deck (0.19.0): this tab's orders as a short queue beside one selected deal. The groups are the Classic page's own, and an
   * order is listed once. Every row carries what the console's Home says about that order (core/tasks.js): its stage, who it
   * waits for and the next decision. Nothing is worked out twice: the deal shown is the same view the Classic card draws.
   */
  #deckView(ctx) {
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
    const own = (v) => side === 'customer' && selfOrder(this.#order(v.id) ?? {}), yours = (v) => mineNow(v) || !!(v.can.fulfil || v.can.take || v.can.handover);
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
  #account(actor) {
    if (!actor?.isOwner) return null;
    const t = downtimeStatus(actor);
    if (t.kind === 'off') return null;
    if (t.kind !== 'ok') return { name: actor.name, unknown: true };
    return { name: actor.name, days: t.days, dayWord: t.days === 1 ? 'day' : 'days', reserved: t.reserved, bank: t.bank, dayPart: t.days * DAY_HOURS, potential: potentialHours(t), dayHours: DAY_HOURS, t };
  }
  /** What a job of `hours` would do to it, in words. Nothing is spent by showing this. */
  #jobLine(account, hours) {
    if (!account?.t || !(hours > 0)) return null;
    const r = spendHours(account.t, hours), days = (n) => `${n} downtime day${n === 1 ? '' : 's'}`;
    const sum = (d, h) => [d ? days(d) : '', h ? `${h}h` : ''].filter(Boolean).join(' and ') || 'nothing', have = sum(account.t.days, account.t.bank), left = sum(r.days, r.bank);
    if (!r.ok) return `This takes ${hours}h. You have ${have}, and a day is ${DAY_HOURS} work hours: not enough yet.`;
    return `This takes ${hours}h. You have ${have}, and will have ${left} left.`;
  }

  /** Merchants, contacts and this week's shelves, read once per redraw. The catalogue is only loaded when a shelf is needed. */
  async #loadMarket(fixerChars) {
    this.market = { week: campaignWeek(), list: merchants(), contacts: [], orders: [], shelves: new Map() };
    if (!['desk', 'contacts', 'merchants', 'gm'].includes(this.tab) && !(this.tab === 'orders' && fixerChars.length && deckOn())) return;
    const mine = new Set(fixerChars.map((f) => f.actorId)), M = this.market;
    M.contacts = contacts(); M.orders = allOrders(); if (mine.size && ['desk', 'orders'].includes(this.tab)) await products(); // his own things are matched with what was asked for
    const need = this.tab === 'merchants' ? M.list : this.tab === 'gm' ? [] : M.list.filter((m) => M.contacts.some((c) => c.merchantId === m.id && mine.has(c.actorId) && knows(c, false)));
    for (const m of need) M.shelves.set(m.id, await shelf(m, M.week));
  }
  /** Everywhere the goods for this job could come from right now, quickest first: only what is open. */
  #sources(o) { return this.#ways(o).filter((s) => !s.no); }
  /** The same with what is closed, and why (`no`). His own things first, then who has it, who asks around, and an ordinary search. */
  #ways(o) {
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
  }
  /**
   * The source picked for a job that has not been sent. A favour is only picked when he chose it or haggled there: he gets one a week from each.
   * Something of his own is never picked for him. null: nothing is open, or he has to say it himself. What he picked by hand and is gone, or is
   * not the same any more, never turns into something else: he picks again.
   */
  #chosen(o, list = this.#sources(o)) {
    const b = Object.values(o.tries ?? {}).find((t) => t.won) ?? o.haggle.buy; if (this.#eyePicked(o)) return null;
    if (this.from.has(o.id)) return list.find((s) => s.key === this.from.get(o.id)) ?? null;
    return (b?.won && b.merchantId ? list.find((s) => s.merchantId === b.merchantId) : null) ?? (b?.won ? null : list.find((s) => s.kind === 'shelf')) ?? list.find((s) => s.kind === 'open') ?? null;
  }
  /** May this job wait until there is a way? On Deck, for somebody else's job that has no source yet. */
  #mayWait(o) { return deckOn() && !isList(o) && !selfOrder(o) && hasRecord() && [STATE.REQUESTED, STATE.ACCEPTED].includes(o.state) && !o.source; }
  /** "Keep an eye out" is what he picked, or what he is doing: then no other way is picked for him. */
  #eyePicked(o) { return this.#mayWait(o) && (this.from.get(o.id) === 'wait' || (!this.from.has(o.id) && !!eyeOf(o.id))); }
  /** The choice of source on a job, for the Fixer whose job it is. null when there is only one way, it is open, and it is the one he has. */
  #sourceView(o) {
    const list = this.#ways(o), on = this.#chosen(o, list.filter((s) => !s.no)); const wait = this.#mayWait(o); if (list.length < 2 && !list[0].no && on && !wait) return null;
    const hours = (s) => (o.npc ? handoffsOf(o.npc) : [onTrack(o) ? 'collection' : 'delivery']).map((h) => fixerSourcingHours(categoryOf(o.line.unitPrice), { delivery: h === 'delivery', qty: o.line.qty, source: s.kind })), some = o.line.qty > 1;
    const own = (s) => ({ text: `You have ${some ? (s.no ? 'some' : o.line.qty) : 'one'} ${s.place}`, says: null, tell: s.no ? null : [special(s.items, o.line.name) ? `${ownText(s.items, o.line.name)}.` : '', s.sure ? '' : 'Only the name says it is the same thing: look at it before you give it away.', s.shared ? 'Others use this place too.' : ''].filter(Boolean).join(' ') || null, when: 'ready at once', title: 'That very item goes to them, with what is fitted to it. If the deal falls through it goes back where it was.' });
    const eye = wait ? [{ key: 'wait', on: this.#eyePicked(o), no: null, when: 'free, it stays on the job', text: 'Keep an eye out', says: null, tell: 'Nothing is spent or set aside. You hear when there is a way.', title: 'You hear when somebody you know has one for you, or one turns up on you or in a place you can use. A search you pay hours for never starts by itself.' }] : [];
    return { id: o.id, options: [...list.map((s) => ({ key: s.key, on: s === on, no: s.no ?? null, ...(s.kind === 'own' ? own(s) : { text: s.kind === 'open' ? 'Ordinary search' : s.kind === 'shelf' ? `${s.name} has it` : `${s.name} asks around`,
      says: s.kind === 'open' || s.no ? null : s.kind === 'shelf' ? (some ? 'Got all of that right here.' : 'Got one right here.') : 'Nothing left here, but I can call around.',
      when: workThen(`${[...new Set(hours(s))].join(' or ')}h of work`, leadHours(categoryOf(o.line.unitPrice), s.kind, leadTable())), title: s.kind === 'open' ? 'You look for it yourself, wherever it can be found.' : s.kind === 'shelf' ? 'From the shelf: nothing to search for.' : `Halves the search for up to five of them. ${s.name} does this for you once a week.` }) })), ...eye] };
  }
  /** Where the goods of a sent job come from, for its Fixer and the GM. */
  #sourceNote(o) {
    const s = o.source; if (!s || s.kind === 'open') return null;
    if (s.kind === 'own') { const his = s.from === o.fixerActorId, over = DONE.has(o.state); return `${ownText(s.items, o.line.name)}, ${his ? (game.user.isGM ? 'off their own sheet' : 'your own') : `out of ${game.actors.get(s.from)?.name ?? 'a place that is gone'}`}.${over ? '' : ' It goes back there if the deal falls through.'}`; }
    const name = merchantById(s.merchantId)?.name ?? 'a merchant who is gone'; return s.kind === 'shelf' ? `From ${name}'s shelf.` : `${name} asked around.`;
  }
  /** For the buyer, before he pays and after: what exactly it is, when it is more than a plain one from the catalogue. */
  #exactNote(o) { const l = o.exact?.items; return !l || o.fixerUserId === game.user.id || !special(l, o.line.name) ? null : `${l.length > 1 ? 'These very ones' : 'This very one'}: ${ownText(l, o.line.name)}.`; }
  /** He won an extra one: is it still on the shelf? The reason when it is not. The shelf of another week is the executor's to look at. */
  #extraShut(o) { const line = o.lines ? o.lines.find((l) => l.id === o.extraPart) : null, s = line ? line.source : o.source, M = this.market; if (s?.kind !== 'shelf' || s.week !== M?.week || !M.shelves.has(s.merchantId) || !extraGone(o, { shelf: M.shelves.get(s.merchantId), orders: M.orders })) return null; return `${merchantById(s.merchantId)?.name ?? 'They'} ${merchantById(s.merchantId) ? 'has' : 'have'} no more than the ${(line ?? o.line).qty} you need. Your Haggle still counts: take the money off.`; }
  #shelfLines(m, rank = null) {
    const M = this.market, KIND = { staple: 'always', weekly: 'this week', rare: 'rare', gm: 'always' };
    return (M.shelves.get(m.id) ?? []).map((l) => { const left = leftOf(l, m.id, M.week, M.orders), pack = l.type === 'ammo' ? purchaseUnit(cached().find((p) => p.uuid === l.uuid) ?? l) : { size: 1 };
      return { uuid: l.uuid, id: m.id, qty: l.qty, less: Math.max(0, l.qty - 1), more: Math.min(99, l.qty + 1), sum: `${left} of ${l.qty}`, byGM: !!l.byGM, name: l.name, price: eb(l.price), left: left ? `${left} left${pack.size > 1 ? ` (${pack.label})` : ''}` : 'sold out', sold: !left, kind: KIND[l.kind], rare: l.kind === 'rare', far: rank !== null && l.price > operatorCap(rank) }; })
      .sort((a, b) => b.rare - a.rare || a.name.localeCompare(b.name));
  }
  /** One Fixer character's contacts: whom he knows and what they have, whom he is still working on, and where he could look. */
  #contactsView({ actorId, rank }) {
    const M = this.market, actor = game.actors.get(actorId), live = liveAllowed([actorId]), mine = M.contacts.filter((c) => c.actorId === actorId), by = (id) => M.list.find((m) => m.id === id), hours = contactHours();
    const account = this.#account(actor), waits = mine.flatMap((c) => c.wants.filter((w) => w.live === live && !settled(c, live) && !knows(c, live)).map((w) => { const k = live ? 'live' : 'preview', e = c.eta[k]; return { id: c.id, live: w.live, name: by(c.merchantId)?.name, trade: TRADES[by(c.merchantId)?.trade]?.label.toLowerCase(), eta: e && e.time >= w.time ? e : null }; })).filter((p) => p.name);
    return { actorId, name: actor.name, account, hours, preview: !live, job: this.#jobLine(account, hours),
      trades: Object.entries(TRADES).map(([id, t]) => { const n = strangers(actorId, id, live, M.contacts).length; return { id, label: t.label, none: !n, left: n ? `${n} to find` : 'You know them all', title: n ? `Find someone who deals in ${t.label.toLowerCase()} and win them over: ${hours} work hours.` : 'There is nobody new to find here.' }; }),
      rings: mine.filter((c) => c.rings).map((c) => c.id), phone: !!book(),
      meetIn: leadTable().contact ? spanText(leadTable().contact) : null,
      waits: waits.map((p) => ({ ...p, pct: p.eta ? progress(p.eta, world()) : null, off: !(p.live && p.eta), why: p.eta && onTheWay(p.eta, world()) ? `Word is out. Someone wants to meet you ${etaText(p.eta, world())}.${p.eta.note ? ` “${p.eta.note}”` : ''}` : executorOnline() ? (live && account?.t && !spendHours(account.t, hours).ok ? 'Waiting until you have the hours.' : 'Being settled now.') : 'Settles when a GM is connected.' })),
      known: M.list.filter((m) => knows(mine.find((c) => c.merchantId === m.id), live)).map((m) => ({ id: m.id, name: m.name, trade: TRADES[m.trade].label, who: levelLabel(m), hello: helloOf(m), asked: askedThisWeek(actorId, m.id, M.week, M.orders), open: this.unfolded.has(m.id), lines: this.#shelfLines(m, rank) })) };
  }
  async #merchantsView() {
    const M = this.market, fixers = fixerCandidates();
    const rows = M.list.map((m) => ({ ...m, tradeId: m.trade, key: [m.name, TRADES[m.trade].label, levelLabel(m), ...(M.shelves.get(m.id) ?? []).map((l) => l.name)].join(' ').toLowerCase(), changed: (m.stock ?? []).length, off: (m.stock ?? []).filter((l) => !l.qty).map((l) => ({ id: m.id, uuid: l.uuid, name: cached().find((p) => p.uuid === l.uuid)?.name ?? 'an item that is gone' })), stocking: this.stocking === m.id, trade: TRADES[m.trade].label, size: SIZES[m.size].label, who: levelLabel(m), number: bargains(m), open: this.unfolded.has(m.id) || this.stocking === m.id, lines: this.#shelfLines(m),
      fixers: fixers.map((f) => { const c = M.contacts.find((x) => x.actorId === f.actorId && x.merchantId === m.id); return { actorId: f.actorId, name: f.name, whose: `${f.name.split(' ')[0]}${/s$/i.test(f.name.split(' ')[0]) ? '’' : '’s'}`, granted: !!c?.granted && c.book !== false, worked: knows(c, true) && !c.granted, calls: !!c?.rings, looking: !!c && !settled(c, true) && !knows(c, true) && c.wants.some((w) => w.live) }; }) }))
      .sort((a, b) => a.retired - b.retired);
    for (const r of rows) r.known = r.fixers.filter((f) => f.granted || f.worked).map((f) => f.actorId).join(' ');
    const m = rows.find((r) => r.stocking);
    return { merchants: rows, phone: !!book(), find: this.find, trades: Object.entries(TRADES).map(([id, t]) => ({ id, label: t.label, sel: this.find.trade === id })), anyRetired: rows.some((r) => r.retired), allOpen: rows.every((r) => r.open),
      knowers: fixers.map((f) => ({ id: f.actorId, name: f.name, sel: this.find.who === f.actorId })), nobody: this.find.who === 'none',
      choices: m ? (await stockChoices(M.list.find((x) => x.id === m.id))).filter((p) => !m.lines.some((l) => l.uuid === p.uuid)).sort((a, b) => a.name.localeCompare(b.name)).map((p) => ({ uuid: p.uuid, text: `${p.name} (${eb(p.price)})` })) : null };
  }

  async #shop(user, actor) {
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
      const mineOf = (o) => deckOn() && !!actor && o?.fixerActorId === actor.id, self = mineOf(offer); // Deck: a Fixer who gets something for himself asks nobody
      detail = { kind: row.type, chip: row.chip, self, name: p.name, price: row.price, img: p.img, uuid: p.uuid, broken: row.av.review?.length ? row.av.review.join(', ') : null, source: p.source, pack: p.packLabel, category: cat ? TIER_LABELS[cat] : null,
        unit: unit.size > 1 ? `Sold as a ${unit.label}` : 'Sold singly', gets: this.qty * unit.size, qty: this.qty, reason: row.av.reason,
        choose: offers.length > 1 && !offer,
        routes: offers.map((o) => { const retail = o.kind === 'retail', price = eb(lineTotal(o.unitPrice, this.qty)); return { id: o.routeId, on: o.routeId === offer?.routeId, retail, label: retail ? 'Buy retail' : mineOf(o) ? 'Source it yourself' : `Ask ${named(o)}`, price: retail ? price : `up to ${price}`,
          cost: retail ? `${own} of your own work hour${own === 1 ? '' : 's'}` : mineOf(o) ? 'your own work hours, as any job does' : 'none of your work hours', how: retail ? 'You order it online yourself.' : mineOf(o) ? 'You find a seller and settle the price, on My orders.' : o.beyond ? `They see if they have one, or know somebody who does.${handOff && dealTrack() ? ' You pay last, with a click of your own.' : ''}` : handOff ? dealTrack() ? 'They find it for you. You pay last, with a click of your own.' : 'They find it for you. You pay when you both accept the Hand Off.' : 'They find it for you.' }; }),
        total: total === null ? null : eb(total), needsApproval: !!row.av.needsApproval,
        beyond: offer?.beyond ? (self ? `Beyond your reach (${eb(offer.beyond)} an item). You can't go looking for it: it takes a contact who trusts you with one on the shelf.` : `Beyond ${poss(named(offer))} reach (${eb(offer.beyond)} an item). You can ask. ${named(offer).split(' ')[0]} needs one of their own, or a contact who trusts them with one, so it may not work out.`) : null,
        time: offer && !offer.beyond ? (self ? `You spend up to ${hours} work hours on this` : fixer ? `${fixer.name} spends up to ${hours} work hours on this` : `Takes ${hours} of your own work hours (online order)`) : null,
        lead: offer && !offer.beyond ? this.#leadLine(p.price) || null : null,
        account: offer && !fixer ? this.#account(actor) : null, job: offer && !fixer ? this.#jobLine(this.#account(actor), hours) : null,
        button: offer && actor ? (self ? `Start on it · up to ${eb(total)}` : fixer ? `Ask ${fixer.name.split(' ')[0]} · up to ${eb(total)}` : `Buy · ${eb(total)}`) : null,
        fixerName: self ? null : fixer?.name ?? null };
      if (deckOn() && actor && !row.av.review?.length) detail.eye = { on: watchingFor(actor.id, p.uuid) };
    }
    this._rows = rows;
    const withFixer = deckOn() && actor ? fixers.filter((f) => f.actorId !== actor.id && !noLists([actor.id, f.actorId])) : [], basket = this.#basketView(actor, withFixer);
    if (detail && withFixer.length && row.av.offers.some((o) => o.kind === 'fixer' && o.fixerActorId !== actor.id) && !row.av.review?.length) detail.inParts = this.qty > 1 && this.routeId?.startsWith('fixer:') && this.routeId !== `fixer:${actor.id}` ? { on: this.partsOk } : null;
    if (detail && withFixer.length && row.av.offers.some((o) => o.kind === 'fixer' && o.fixerActorId !== actor.id) && !row.av.review?.length) detail.toList = { on: this.basket.some((x) => x.uuid === row.uuid) };
    const noFixers = !fixers.length, pairing = !!actor && noFixers && needsPairing(user.id, actor.id);
    // What this player can really do here, said before anything is picked.
    const hint = !actor ? 'You can look around: pick something to see what it is and what it costs. Ordering has to wait until one of your characters is set up to shop.'
      : `Pick something on the left. Anything up to 100eb you can buy yourself${!noFixers ? '; your crew\'s Fixer can get more.' : pairing ? '. For more, your GM first has to say which of your characters is in the crew.' : '. For more you need a Fixer in your crew, and none is set up yet.'}`;
    return { basket, rows: rows.map(({ av, p, ...r }) => r), count: rows.length, detail, hint, search: this.search,
      types: [{ id: 'all', label: 'Everything', sel: this.type === 'all' }, ...SELLABLE.map((t) => ({ id: t, label: TYPE_LABEL[t], sel: this.type === t }))],
      noFixers, needsPairing: pairing };
  }

  /** The list a buyer is putting together for one Fixer. null while there is nothing on it. */
  #basketView(actor, fixers) {
    this.basketShown = null; if (!this.basket.length || !fixers.length) return null; if (!fixers.some((f) => f.actorId === this.basketTo)) this.basketTo = fixers.length === 1 ? fixers[0].actorId : null;
    const lines = this.basket.map((x) => { const p = cached().find((y) => y.uuid === x.uuid); return { ...x, name: p?.name ?? 'Something that is gone', img: p?.img, unitPrice: p?.price ?? 0, gone: !p }; }), total = listTotal(lines), to = fixers.find((f) => f.actorId === this.basketTo) ?? null, ready = lines.length > 1 && !!to && !lines.some((l) => l.gone), n = lines.reduce((k, l) => k + l.qty, 0);
    this.basketShown = { total, to: to?.actorId ?? null, ready };
    return { inParts: { on: this.partsOk }, in: this.basketIn, n, words: plural(n, 'item'), items: lines.map((l) => ({ uuid: l.uuid, name: l.name, img: l.img, qty: l.qty, per: l.qty > 1 ? `${eb(l.unitPrice)} each` : 'Market price', price: eb(linePrice(l)) })), total: eb(total), to: fixers.map((f) => ({ id: f.actorId, name: f.name, on: f.actorId === to?.actorId })), many: fixers.length > 1, ready, who: to?.name.split(' ')[0] ?? null, why: ready ? null : lines.length < 2 ? 'Put another thing on it. For one thing, ask for it by itself.' : !to ? 'Say who you ask.' : 'Take off what is gone.', for: actor.name, wealth: eb(actor.system?.wealth?.value ?? 0) };
  }
  /** Is all of it there to change hands, in this person's words: the one count the settlement goes by too (foundry/goods.js, handover). */
  #goodsOf(o, me) { const first = (id) => (game.actors.get(id)?.name ?? 'Someone').split(' ')[0];
    return tellHandover(handover(o), { me, fixer: first(o.fixerActorId), buyer: o.npc ? o.npc.name : first(o.customerActorId), list: isList(o) && deckOn(), sees: (s) => me !== 'customer' || !!game.actors.get(s.actorId)?.testUserPermission(game.user, 'LIMITED') }); }
  #orderView(o, { online, isGM }) {
    const acts = actionsFor(o, { userId: game.user.id, isGM });
    const can = Object.fromEntries(acts.map((a) => [a, true]));
    let label = STATE_LABEL[o.state], cls = o.state, note = o.reason ?? '';
    // A shortfall is shown to the player whose wallet it is (and the GM), never to the other side of the deal.
    const userOf = (actorId) => (actorId === o.customerActorId ? o.customerUserId : actorId === o.fixerActorId ? o.fixerUserId : null);
    const why = (w) => (!w.private ? w.reason : isGM ? `${game.actors.get(w.private.actorId)?.name ?? 'The character'} ${w.private.gm ?? w.private.text}` : userOf(w.private.actorId) === game.user.id ? w.private.text : w.reason);
    if (o.state === STATE.READY && o.waiting && online) { label = WAIT[o.waiting.kind]?.label ?? 'Waiting'; cls = 'waiting'; note = `${why(o.waiting)} The order is kept and settles by itself when this clears. Nothing has moved.`; }
    if (o.state === STATE.READY && !online) { label = 'Awaiting authority'; cls = 'waiting'; note = 'Approved by everyone. Settles by itself when a GM is connected.'; }
    const npc = o.npc, buyer = npc ? npc.name : game.actors.get(o.customerActorId)?.name ?? '?', first = (id) => (game.actors.get(id)?.name ?? 'The Fixer').split(' ')[0];
    if (npc && o.state === STATE.REQUESTED) label = 'Offer';
    const way = inTransit(o) && o.eta ? { text: `Arrives ${etaText(o.eta, world())}`, pct: progress(o.eta, world()), word: o.eta.note } : null;
    if (way) { label = 'On its way'; cls = 'transit'; const mine = o.fixerActorId && o.fixerUserId === game.user.id;
      note = isGM ? 'Nothing has been paid yet. Leave it, or step in.' : npc ? `Nothing is paid yet. ${buyer} gets it when it's here.` : !o.fixerActorId ? 'It goes through by itself when it gets here.' : `When it's here, you both accept the Hand Off${mine ? `: ${eb(o.charge ?? o.authorizedTotal)} and the goods change hands` : ` and you pay ${eb(o.charge ?? o.authorizedTotal)}`}. Changed your mind? Ask the GM to call it off.`; }
    if (npc && isGM && o.state === STATE.REQUESTED) note = `Waiting for ${first(o.fixerActorId)} to accept or decline.`;
    if (npc && isGM && o.state === STATE.ACCEPTED) note = `${first(o.fixerActorId)} took the job. The goods still have to be sourced and handed over.`;
    if (o.returned && (can.fulfil || can.handover)) note = `${o.returned.reason} Choose again where to get it. Nothing was spent.`;
    if (o.state === STATE.DELIVERED && o.result?.simulated) { label = 'Delivered (preview)'; note = `Preview only: ${npc ? `${buyer} would pay ${eb(o.result.charge)} for` : `${eb(o.result.charge)} would be charged and`} ${o.result.deliver?.amount} × ${o.result.deliver?.name}${npc ? '' : ` would go to ${buyer}'s inventory`}. Nothing was moved.`; }
    if (o.state === STATE.DELIVERED && o.result && !o.result.simulated) note = npc ? `${buyer} ${o.result.npc?.handoff === 'delivery' ? 'took delivery of' : 'collected'} ${o.result.deliver?.amount} × ${o.result.deliver?.name} and paid ${eb(o.result.charge)}${o.result.npc?.bonus ? `, ${eb(o.result.npc.bonus)} of it ${o.result.npc.condition ? 'as the bonus' : 'for the delivery'}` : ''}${o.result.npc?.fee ? `, ${eb(o.result.npc.fee)} of it for the delivery` : ''}.` : `Paid ${eb(o.result.charge)}. ${o.result.deliver?.amount} × ${o.result.deliver?.name} delivered to ${buyer}'s inventory.`;
    if (!way && o.state === STATE.SETTLING && o.claim?.live) note = 'Being settled now.';
    if (!way && o.state === STATE.SETTLING && o.paused) { const done = stepsDone(o); label = `Part-settled · ${(WAIT[o.paused.kind]?.label ?? 'waiting').toLowerCase()}`; cls = 'waiting';
      note = `${why(o.paused)} Already done: ${done.length ? done.join(', ') : 'nothing'}. That is kept, and the rest follows by itself when this clears.`; }
    // Recovery states. Players get one plain line; the breakdown, with the other side's money, is the GM's.
    const who = (id) => game.actors.get(id)?.name ?? 'a character that no longer exists';
    const mineActor = (id) => userOf(id) === game.user.id;
    if (o.state === STATE.REVIEW) { cls = 'review'; note = isGM ? 'Paused by a GM. Nothing continues by itself and the players cannot cancel. Choose Resolve.' : 'A GM is looking at this order. Nothing more happens until they decide.'; }
    if (o.state === STATE.RECONCILE) { cls = 'attention'; note = isGM ? `${o.reconcile?.reason ?? ''} Choose Resolve.`.trim() : 'This order is waiting for a GM to sort it out. Nothing more happens until they decide.'; }
    if (o.state === STATE.ATTENTION && o.claim?.live && !isGM) note = 'This order is waiting for a GM to sort it out.';
    if (o.state === STATE.REFUNDING) { cls = 'waiting'; note = 'Being refunded now.'; }
    if (o.tampered && isGM && o.state === STATE.ATTENTION && o.claim?.live) note = `${o.reason} What had already happened is on record: choose Resolve.`;
    if (o.state === STATE.REFUNDED) { cls = 'refunded';
      const line = (x) => (x.back && (isGM || o.fixerUserId === game.user.id) ? backText(isGM ? x : { ...x, from: null }) : x.kind === 'goods' ? `${isGM ? `${who(x.actorId)} gave` : 'You gave'} back ${x.amount} × ${x.name}` : x.kind === 'eb' ? (isGM ? `${who(x.actorId)} ${x.amount > 0 ? '+' : '−'}${eb(Math.abs(x.amount))}` : x.amount > 0 ? `${eb(x.amount)} returned to you` : `${eb(-x.amount)} taken back from you`)
        : (isGM ? `${who(x.actorId)} +${x.amount}h banked Fixer work hours` : `${x.amount}h put back in your banked Fixer work hours`));
      const lines = (o.refund?.adjust ?? []).filter((x) => isGM || mineActor(x.actorId) || x.back).map(line);
      note = `Refunded by the GM. ${lines.length ? `${lines.join('; ')}.` : (isGM ? 'Nothing had to be given back.' : 'Nothing of yours had been taken.')} Nothing was delivered.`; }
    if (o.state === STATE.RESOLVED) { cls = 'resolved';
      note = `Resolved by the GM: “${o.resolution?.note ?? ''}”${isGM ? ` Kept: ${o.resolution?.kept?.join('; ') || 'nothing'}. Not carried out: ${o.resolution?.outstanding?.join(' ') || 'nothing.'}${o.resolution?.uncertain?.length ? ` Uncertain at the time: ${o.resolution.uncertain.join(' ')}` : ''}` : ' Nothing more will happen on this order.'}`; }
    if (o.state === STATE.CANCELLED && o.legacyCommitted?.length) { label = 'Cancelled · resources committed'; cls = 'attention'; }
    if (!way && o.state === STATE.SETTLING && o.paused && isGM) note += ' To stop it, use Pause for review.';
    const hand = inHand(o) && o.paused && !way && !o.track ? this.#handView(o, can, { online, isGM, why }) : null;
    if (hand) { label = hand.label; cls = 'handoff'; note = hand.note; }
    if (o.state === STATE.REFUNDED && o.calledOff) { label = 'Called off'; const his = isGM || o.fixerUserId === game.user.id;
      note = `The GM called this deal off. Nothing was paid and nothing changed hands.${!his ? '' : o.keepHours ? ` The hours ${isGM ? `${first(o.fixerActorId)} ` : 'you '}put in stay spent.` : (o.refund?.adjust ?? []).some((x) => x.kind === 'hours') ? ` ${o.refund.adjust.find((x) => x.kind === 'hours').amount}h went back into ${isGM ? `${first(o.fixerActorId)}'s` : 'your'} banked work hours.` : ''}`; }
    if (isGM && o.kept && !hand) note = `${note} You are holding this deal: it will wait for you at the Hand Off.`.trim();
    let deal = null;
    if (o.track && (o.state === STATE.SETTLING || (isGM && can.undo))) {
      const F = faceOf(o), D = F.self ? { ...F, id: F.self } : null; if (D) Object.assign(can, Object.fromEntries(actionsFor(D, { userId: game.user.id, isGM }).filter((a) => a !== 'undo').map((a) => [a, true]))); // in parts: what is in front of them is this delivery
      const me = isGM ? 'gm' : o.fixerUserId === game.user.id ? 'fixer' : 'customer', nm = (id) => first(id), G = onHim(F) ? this.#goodsOf(F, me) : null;
      // What nobody can do while something is missing calls nobody; what the Fixer has to bring together calls him.
      if (G?.bad) for (const a of ['receive', 'give', 'got', 'fine', 'stand-fixer', 'stand-customer', 'stand-got']) delete can[a]; else if (!G?.byHand) { delete can.got; delete can['stand-got']; }
      if (G && me === 'fixer' && G.bad) can.bring = true;
      deal = dealView(D ?? o, can, { me, fixer: nm(o.fixerActorId), buyer: npc ? npc.name : nm(o.customerActorId), eb, online, where: F.steps.stock && F.state === STATE.SETTLING ? whereIs(findOrder(F.self ?? o.id) ?? F) : null, own: o.source?.kind === 'own' || (!!o.exact && !D), goods: G, count: unitsIn(linesOf(F)), wait: F.paused ? why(F.paused) : '', extra: this.extra.has(o.id) && extraOpen(o) });
      if (o.state === STATE.SETTLING) { label = D && me === 'fixer' && openLines(o).length && !D.hands.customer && !D.hands.npc && !D.bid ? 'The rest is still to find' : deal.label; cls = deal.cls; note = `${D ? `This delivery: ${goodsText(D.lines)}. ` : ''}${D && D.state === STATE.READY ? (D.waiting ? why(D.waiting) : online ? 'One moment.' : 'It goes on when a GM is connected.') : deal.note}`; }
    }
    if (o.state === STATE.ENDED) { cls = 'resolved'; note = endedText(o, { me: isGM ? 'gm' : o.fixerUserId === game.user.id ? 'fixer' : 'customer', fixer: first(o.fixerActorId), buyer: npc ? npc.name : first(o.customerActorId), eb }); }
    if (o.state === STATE.DELIVERED && o.track && o.result) { const p = o.result.place, paid = eb(o.result.charge), it = isList(o) ? (o.parts ? `what they got, in ${o.result.deliveries} deliver${o.result.deliveries === 1 ? 'y' : 'ies'}` : 'all of it') : `${o.result.deliver?.amount} × ${o.line.name}`; label = 'Done'; note = npc ? `${buyer} paid ${paid} for ${it}${o.fee?.total ? `, ${eb(o.fee.total)} of it for the delivery` : ''}${o.asked ? `. ${isGM ? first(o.fixerActorId) : 'You'} asked ${eb(o.asked)}` : ''}.` : `${first(o.customerActorId)} paid ${paid}. ${p?.at === 'place' ? `${cap1(it)} is ${p.how ?? 'in'} ${p.name}.` : p?.at === 'none' ? 'The goods had changed hands already.' : o.parts ? '' : `${cap1(it)} is with ${first(o.customerActorId)} now.`}`; }
    if (o.state === STATE.REFUNDED && o.undone) { label = 'Reset by the GM'; note = `The GM took this whole deal back. ${lines0(o, isGM, who, mineActor) || 'Nothing of yours had moved.'}`; }
    const about = isGM && this.panel ? (this.panel.id === o.id ? o : [...(o.buys ?? []), ...(o.drops ?? [])].find((b) => b.id === this.panel.id)) : null, panel = about ? this.#panelView(about) : null;
    const priv = isGM && o.state === STATE.RESOLVED ? gmNotes(o.id).map((n) => ({ text: n.text, by: game.users.get(n.by)?.name ?? 'a GM' })) : [];
    const offer = npc ? this.#offerView(o, can, isGM) : null, list = isList(o) ? this.#listView(o, can, { isGM, online, why, first, userOf }) : null, sources = !list && !isGM && (can.fulfil || can.handover || can.take) ? this.#sourceView(o) : null, from = list ? null : isGM || o.fixerUserId === game.user.id ? this.#sourceNote(o) : this.#exactNote(o);
    const job = !list && !isGM && can.fulfil && o.fixerActorId ? this.#jobLine(this.#account(game.actors.get(o.fixerActorId)), this.#hoursFor(o)) : null;
    if (!isGM && !list && o.customerUserId === game.user.id && eyeKept(o)) note = `${first(o.fixerActorId)} is keeping an eye out for ${o.line.qty > 1 ? 'them' : 'one'}. Your order stays open, and you pay nothing yet.`; // that he does, and nothing about how, where or whom he told
    if (o.state === STATE.REQUESTED && o.fixerUserId && o.fixerUserId !== game.user.id) note ||= `Waiting for ${game.actors.get(o.fixerActorId)?.name ?? 'the Fixer'}.`;
    const pend = o.pending && !DONE.has(o.state) ? { ...o.pending, was: eb(o.pending.original), now: eb(o.pending.total), delta: `${o.pending.delta >= 0 ? '+' : '−'}${eb(Math.abs(o.pending.delta))}` } : null;
    const haggle = o.fixerActorId && !list ? this.#haggleView(o, can, isGM) : null;
    if (list?.talking) { label = 'Negotiation'; note = ''; }
    if (list?.eyes) { if (list.eyes.hits.length) note = `A way opened. ${list.eyes.hits.join(' ')} ${note}`.trim(); else if (list.eyes.rests) label = 'Keeping an eye out'; }
    if (list && !isGM && o.customerUserId === game.user.id && o.state === STATE.REQUESTED) note = `Until the first thing is locked in, ${first(o.fixerActorId)} can still ask you for another price. After that it stands.`;
    const nego = !list && !isGM && o.fixerUserId === game.user.id && [STATE.REQUESTED, STATE.ACCEPTED].includes(o.state) && (can.take || can.handover || can.fulfil) ? this.#negoView(o, can, { offer, haggle, job }) : null;
    if (nego) { label = 'Negotiation'; if (!o.returned) note = ''; const w = eyeOf(o.id); if (w && this.#mayWait(o)) { label = w.hit ? 'A way opened' : 'Keeping an eye out'; note = w.hit ? `${w.hit}${w.fresh.some((x) => x.ok >= w.need) ? ' Choose it below, or keep watching.' : ''}` : `${w.gone ? 'This is not sold here any more, so nothing can turn up.' : `Nothing new yet.${w.there.length ? ` You know about: ${w.there.map((x) => x.where).join(', ')}.` : ''}`}${note ? ` ${note}` : ''}`; } }
    return { id: o.id, nego, list, done: DONE.has(o.state), name: isList(o) && o.lines.length === 1 ? lineText(o.lines[0]) : o.line.name, img: o.line.img, qty: o.line.qty, uuid: o.line.uuid, total: eb(npc ? goodsPay(o) : o.authorizedTotal), charge: o.charge === null ? null : eb(o.charge),
      customer: buyer, npc: !!npc, way, offer, sources, from, fixer: o.fixerActorId ? (game.actors.get(o.fixerActorId)?.name ?? '?') : 'Retail',
      hand, jump: this.jumpTo === o.id, fulfilText: this.#fulfilText(o),
      label, tip: orderTip(o), cls, note, pend, can, deal, payee: list ? 'to the dealers' : this.#picked(o).source?.kind === 'own' ? 'to pay' : onTrack(o) ? 'dealer' : 'supplier', keepText: !can.keep || (npc && onTrack(o)) ? null : !npc ? 'Hold this deal' : npc.play ? null : `I'll play ${npc.name}`, steps: trackOf(this.#picked(o), { live: onTrack(o) }), haggle, live: o.live, parked: !!o.paused, panel, priv: priv.length ? priv : null, job, hours: o.fixerActorId && !npc && !list ? this.#hoursFor(o) : null, authorized: o.authorizedTotal,
      gmDetail: isGM && o.notes.length ? o.notes.join(' ') : null };
  }
  #fulfilText(o) { const h = o.fixerActorId && !o.npc && !isList(o) ? this.#hoursFor(o) : null; return `${onTrack(o) ? 'Take it' : 'Fulfil'} · ${eb(o.authorizedTotal)}${h ? ` · ${h}h of work` : ''}`; }
  /** A deal whose goods are there, waiting to change hands: who is ready, and what each may do about it. */
  #handView(o, can, { online, isGM, why }) {
    const first = (id, or) => (game.actors.get(id)?.name ?? or).split(' ')[0], fixer = first(o.fixerActorId, 'The Fixer'), buyer = o.npc ? o.npc.name : first(o.customerActorId, 'The buyer');
    const me = isGM ? null : o.fixerUserId === game.user.id ? 'fixer' : 'customer', left = handsLeft(o), due = eb(o.charge ?? o.authorizedTotal), all = o.npc ? ['fixer', 'npc'] : ['fixer', 'customer'];
    const sides = all.map((s) => ({ who: s === me ? 'You' : s === 'fixer' ? fixer : buyer, ready: !left.includes(s) || !o.sides.includes(s), byGM: !!o.hands[s]?.gm && s !== 'npc' }));
    const stuck = o.paused.kind !== 'handoff' && !left.length;
    const label = stuck ? WAIT[o.paused.kind]?.label ?? 'Waiting' : !left.length ? (o.kept ? 'Waiting for the GM' : online ? 'Changing hands' : 'Waiting for a GM to connect') : me && !left.includes(me) ? `Waiting for ${me === 'fixer' ? buyer : fixer}` : 'Ready for Hand Off';
    const note = stuck ? `${why(o.paused)} Both sides are ready. It changes hands by itself when this clears; nothing has been paid.`
      : !left.length ? (o.kept ? `${isGM ? 'Both sides are ready. You are holding it: let it go on, or call it off.' : 'Both of you are ready. The GM is holding this one for now.'} Nothing has been paid.` : online ? 'Both sides are ready. It changes hands now.' : 'Both sides are ready. It changes hands by itself when a GM is connected. Nothing has been paid yet.')
      : me === 'customer' ? `${fixer} has it. When you both accept, you pay ${due} and get the goods.` : me === 'fixer' ? `Not your own gear: you are holding this for ${buyer}. When ${o.npc ? 'they accept' : 'you both accept'}, ${due} and the goods change hands.` : `${fixer} has the goods. ${due} is due from ${buyer}.${o.kept ? ' You are holding this one.' : ''}`;
    const stop = me && !stuck && !o.npc ? ' Changed your mind? Ask the GM to call it off.' : '';
    const stand = isGM ? left.map((s) => ({ side: s, text: s === 'npc' ? `Hand Off as ${buyer} · pay ${due}` : `Accept for ${s === 'fixer' ? fixer : buyer}`, main: s === 'npc' })) : [];
    return { label, note: `${note}${stop}`, sides, due, stand, title: `Holding for ${buyer}: ${o.line.name}${o.line.qty > 1 ? ` ×${o.line.qty}` : ''}, ${due} due`, receive: `Hand Off · pay ${due}`, give: `Hand Off to ${buyer}` };
  }
  /** An NPC's terms as the Fixer weighs them: the notes, and for each handoff what comes in, goes out and stays. */
  #offerView(o, can, isGM) {
    const deciding = can.take || can.handover, account = !isGM && deciding ? this.#account(game.actors.get(o.fixerActorId)) : null;
    let rows = [];
    const met = o.handoff ? o.met : this.met.has(o.id), n = o.npc, withDeal = this.#picked(o), keeps = dealOf(withDeal) === 'extra' ? ` and ${over0(o) ? 'kept' : isGM ? 'keeps' : 'keep'} 1 extra` : '';
    const now = o.handoff && o.charge !== null ? payParts(o.bid ? { ...o, charge: o.bid.total } : o) : null; // an offer on the table: what taking it would mean
    try { rows = offerFigures({ unitPrice: o.line.unitPrice, qty: o.line.qty, payment: now ? now.goods : goodsPay(o), handoff: n.handoff, bonus: (kind) => (now ? now.bonus : bonusFor(n, kind, met)), fee: () => (now ? now.fee : feeFor(o, this.#rateFor(o))), cost: o.track ? (o.steps.buy && o.buy ? paidDealer(o) : dealerPrice(o)) : supplierPays(withDeal, o.line.unitPrice), source: withDeal.source?.kind }); } catch { /* an unreadable offer has no figures */ }
    if (isList(o)) { rows = []; if (o.claim && (o.steps.stock || over0(o))) { const cost = paidDealer(o), all = now ? now.goods + now.bonus + now.fee : o.charge; rows = [{ kind: o.handoff, total: all, extra: now?.bonus ?? 0, fee: now?.fee ?? 0, cost, profit: all - cost, hours: o.buys.reduce((h, b) => h + (b.claim ? b.hours ?? 0 : 0), 0) + (o.handoff === 'delivery' ? DEFAULT_ACTIVITIES.arrangeDelivery : 0) }];
      if (o.parts) { const went = o.drops.filter((d) => dropPaid(d) > 0), n0 = (k) => went.reduce((x, d) => x + (d[k] ?? 0), 0), trips = o.drops.filter((d) => d.trip && d.steps.time).length + (o.steps.time ? 1 : 0), paid = o.tally.money.paid; Object.assign(rows[0], { total: paid, extra: n0('bonusAsked'), fee: n0('feeAsked'), profit: paid - cost, hours: o.buys.reduce((h, b) => h + (b.claim ? b.hours ?? 0 : 0), 0) + trips * DEFAULT_ACTIVITIES.arrangeDelivery }); } } } // in parts: what every delivery really brought, and every trip he made
    if ([STATE.DECLINED, STATE.CANCELLED, STATE.REFUNDED, STATE.RESOLVED, STATE.ENDED].includes(o.state)) rows = []; // it did not happen: no figures
    const over = o.state === STATE.DELIVERED && !o.result?.simulated, you = isGM ? (game.actors.get(o.fixerActorId)?.name ?? 'The Fixer').split(' ')[0] : 'You';
    const promise = n.condition && n.bonus > 0 && !deciding && !o.handoff && rows.length ? eb(n.bonus) : null;
    if (o.handoff) rows = rows.filter((r) => r.kind === o.handoff); if (isGM) rows = []; // what it costs the Fixer and what he makes of it is his: a GM answers for the client (Kieran, 2026-12-29)
    return { notes: o.npc.notes || null, name: o.npc.name,
      tick: n.condition && n.bonus > 0 && deciding ? { on: met, amount: eb(n.bonus) } : null, promise,
      rows: rows.map((r, i) => ({ kind: r.kind, label: r.kind !== 'delivery' ? (over ? 'They collected' : 'They collect') : `${you}${over ? ' delivered' : isGM ? ' delivers' : ' deliver'}`, result: r.profit === 0 ? (keeps ? `${you}${keeps.replace(' and', '')}` : 'No profit') : `${you} ${r.profit < 0 ? (over ? 'lost' : isGM ? 'loses' : 'lose') : (over ? 'made' : isGM ? 'makes' : 'make')} ${eb(Math.abs(r.profit))}${keeps}`, total: eb(r.total), bonus: r.extra ? eb(r.extra) : null, fee: r.fee ? eb(r.fee) : null, cost: eb(r.cost), hours: r.hours,
        good: r.profit > 0 || (r.profit === 0 && !!keeps), profit: r.profit, sum: r.total, job: account ? this.#jobLine(account, r.hours) : null, go: !!can.handover, first: i === 0, button: `${r.kind === 'delivery' ? 'Source and deliver' : 'Source, they collect'} · ${r.hours}h` })) };
  }
  /** What a delivery of this job costs the client: the price set for this job alone, else the Fixer's standing rate. */
  #rateFor(o) { return this.jobRate.get(o.id) ?? deliveryRate(game.actors.get(o.fixerActorId)); }
  /**
   * The Negotiation (0.18.0): everything the Fixer settles before any sourcing hours are spent, on one card.
   * The client's price and the Haggle with them, the dealer's price and the Haggle with them, how it is handed over
   * and at what delivery price, and what all of that leaves. null when there is nothing to show.
   */
  #negoView(o, can, { offer, haggle, job }) {
    const npc = o.npc, first = (n) => String(n ?? '').split(' ')[0], buyer = npc ? npc.name : first(game.actors.get(o.customerActorId)?.name ?? 'The buyer');
    const said = (side) => haggle?.lines.find((l) => l.side === side) ?? null, open = (side) => haggle?.open.find((h) => h.side === side) ?? null;
    const p = this.#picked(o), mine = p.source?.kind === 'own', off = this.#unready(o), shop = p.source?.merchantId ? merchantById(p.source.merchantId) : null, track = onTrack(o), pocket = track && hasDealer(o.line.unitPrice);
    const keeps = dealOf(p) === 'extra' ? 'and keep 1 extra' : null, signed = (n) => `${n < 0 ? '−' : ''}${eb(Math.abs(n))}`;
    let sum, lock, ways = null, rate = null, jobLine = job ?? null, pays;
    if (npc) {
      const rows = offer?.rows ?? []; if (!rows.length) return null;
      const kind = rows.some((r) => r.kind === this.way.get(o.id)) ? this.way.get(o.id) : rows[0].kind, row = rows.find((r) => r.kind === kind), own = this.jobRate.get(o.id);
      ways = rows.map((r) => ({ kind: r.kind, on: r.kind === kind, only: rows.length === 1, label: r.kind === 'delivery' ? `You bring it${r.fee ? ` · +${r.fee}` : ''}` : 'They collect' }));
      if (rows.some((r) => r.kind === 'delivery')) rate = { own: !!own, text: own ? `This job: ${rateText(own, eb)} · change…` : 'Another price for this job…' };
      pays = `${buyer} pays ${eb(goodsPay(o))} for the goods`;
      sum = { pay: row.total, payNote: [row.bonus ? `with ${row.bonus} bonus` : '', row.fee ? `with ${row.fee} for the delivery` : ''].filter(Boolean).join(', ') || null, cost: row.cost, hours: row.hours, make: signed(row.profit), lost: row.profit < 0, good: row.good, keeps };
      lock = { handoff: kind, total: row.sum, text: mine ? `Lock it in · set it aside${row.hours ? ` · ${row.hours}h` : ''}` : `Lock it in · start sourcing · ${row.hours}h` }; jobLine = row.job ?? null;
    } else {
      let cost = 0; try { cost = supplierPays(p, o.line.unitPrice); } catch { return null; }
      const hours = this.#hoursFor(o), left = o.authorizedTotal - cost;
      pays = `${buyer} pays up to ${eb(o.authorizedTotal)}, all in`;
      sum = { pay: eb(o.authorizedTotal), payNote: null, cost: eb(cost), hours, make: signed(left), lost: left < 0, good: left > 0 || (left === 0 && !!keeps), keeps };
      sum.own = left > 0 ? `You pay ${eb(cost)}, ${eb(left)} under the list price` : `You pay ${eb(cost)}${keeps ? ' and keep 1 extra' : ', the list price'}`;
      lock = { handoff: null, total: null, text: `Lock it in · ${mine ? 'set it aside' : 'start sourcing'}${hours ? ` · ${hours}h` : ''}` };
    }
    lock.off = off; if (!p.source) { sum.tbd = pays; lock.text = 'Lock it in'; jobLine = null; } if (mine) sum.gives = `You give up ${ownText(p.source.items, o.line.name)}, worth ${eb(o.line.unitPrice * o.line.qty)}${p.source.parts.length ? ` without what is fitted to ${o.line.qty > 1 ? 'them' : 'it'}` : ''}.`; this.shown.set(o.id, { key: p.source?.key ?? null, name: p.source?.name ?? null });
    // Keeping an eye out is no deal: the button says what it is, and that it is free. Nothing is locked in by it.
    const w = eyeOf(o.id), some = w?.hit && w.need > 1 && canList(o) && !noLists([o.customerActorId, o.fixerActorId].filter(Boolean)) && w.fresh.every((x) => x.ok < w.need) ? Math.max(...w.fresh.map((x) => x.ok)) : 0, eye = this.#eyePicked(o) ? { on: !!w, hit: !!w?.hit, some: some ? `Get ${some} of the ${w.need}…` : null, note: w ? (w.hit ? (some ? `Take what there is and go on watching for the rest, or wait for more.` : 'Pick where it comes from, or go on watching.') : 'It stays open and costs nothing. Pick a way above whenever you like.') : `${npc && can.take ? 'You take the job and wait for a way. ' : ''}Free. No hours, no money, nothing set aside.` } : null; if (eye) lock.off = null;
    return { eye, client: { name: buyer, text: pays, haggle: open('sale'), said: said('sale'), reprice: !npc && !!can.revise },
      dealer: mine || !p.source ? { head: 'The goods', text: mine ? `${p.source.place[0].toUpperCase()}${p.source.place.slice(1)}. Nobody has to be paid for ${o.line.qty > 1 ? 'them' : 'it'}` : eye ? 'You keep an eye out for it' : 'Nowhere to get it yet', haggle: null, said: said('buy') } : { head: shop?.name ?? (track ? 'The dealer' : 'The supplier'), text: `asks ${sum.cost}${pocket ? ', out of your own pocket' : ''}`, haggle: open('buy'), said: said('buy') },
      ways, rate, sum, lock, split: canList(o) && !noLists([o.customerActorId, o.fixerActorId].filter(Boolean)) ? { id: o.id } : null, job: jobLine, drop: !npc ? 'Turn down' : can.take ? 'Decline' : 'Drop the job' };
  }
  /** The order with the deal and the source the player has picked but not sent yet. */
  #picked(o) { return OPEN_FOR_DEAL.has(o.state) && !o.source && !isList(o) && !o.of ? this.#withTry({ ...o, deal: this.extra.has(o.id) ? 'extra' : 'off', source: this.#chosen(o) }) : o; }
  /** The Haggle that counts is the one with whoever he buys from: every supplier is a try of its own (D52). */
  #withTry(o) { const t = o.source ? triedWith(o, supplierOf(o.source)) : null; return t ? { ...o, haggle: { ...o.haggle, buy: t } } : o; }
  /** Why the terms cannot be sent as they stand. null: they can. */
  #unready(o) { if (this.#eyePicked(o)) return 'Choose where it comes from to lock it in.'; const p = this.#picked(o); return !p.source ? (this.from.has(o.id) ? 'What you picked is gone or has changed. Choose again where it comes from.' : this.#sources(o).length ? 'First choose where it comes from.' : `It takes one of your own, or a contact who trusts you with one.${this.#mayWait(o) ? ' Or keep an eye out.' : ''}`) : dealOf(p) === 'extra' ? this.#extraShut(p) : null; }
  /** What a Haggle did or could do, for the Fixer whose order it is and the GM. One line per attempt, one button per attempt still open. */
  #haggleView(o, can, isGM) {
    const list = o.track ? asking(o) : o.line.unitPrice * o.line.qty, off = (rank) => buyAfter(list, 1, rank), lines = [], open = [], fixer = game.actors.get(o.fixerActorId), rank = operatorRank(fixer), first = isGM ? (fixer?.name ?? 'The Fixer').split(' ')[0] : 'You';
    const s = o.haggle.sale, p = this.#picked(o), b = p.haggle.buy, tryBuy = can['haggle-buy'] || (!!can['haggle-more'] && !!p.source && p.source.kind !== 'own' && !triedWith(o, supplierOf(p.source))), here = dealHolds(p), them = b?.merchantId ? b.opponent : onTrack(o) ? 'the dealer' : 'the supplier', shop = tryBuy && p.source?.merchantId ? merchantById(p.source.merchantId) : null, choice = !isGM && b?.won && here && (can.handover || can.fulfil || can.buy || can.take) && extraOpen(p), won = here ? wonPrice(p, list) : list;
    if (s) lines.push({ side: 'sale', won: s.won, text: `${first} haggled with ${o.npc.name}: ${s.mine} against ${s.theirs}. ${s.won ? `Won: ${eb(haggledPay(o))} for the goods.` : `${s.mine === s.theirs ? 'A tie is no deal' : 'No deal'}: the original offer stands.`}` });
    for (const t of Object.values(o.tries ?? {}).filter((x) => x !== b && !o.source)) lines.push({ side: 'buy', won: t.won, text: `${first} haggled with ${t.merchantId ? t.opponent : onTrack(o) ? 'a dealer from an ordinary search' : 'a supplier'} too: ${t.mine} against ${t.theirs}. ${t.won ? 'Won, but that only counts there.' : 'No deal. There is no second try with them.'}` });
    if (b) lines.push({ side: 'buy', won: b.won, text: `${first} haggled with ${them}: ${b.mine} against ${b.theirs}. ${b.won ? (!here ? (o.source ? 'Won, but the goods came from elsewhere.' : `Won, but the deal only counts if you buy ${b.merchantId ? `from ${b.opponent}` : 'through an ordinary search'}.`) : choice ? 'Won: choose your deal.' : dealOf(o) === 'extra' ? (isGM ? `Won: ${first} keeps an extra one.` : `Won: ${eb(list)} for ${o.line.qty + 1}. You keep the extra one.`) : isGM ? 'Won.' : `Won: ${eb(won)} instead of ${eb(list)} (${buyDeal(b.rank)}).`) : `${b.mine === b.theirs ? 'A tie is no deal' : 'No deal'}: the list price stands.`}` });
    if (rank >= 1 && !isGM) {
      const h = `${DEFAULT_ACTIVITIES.haggle}h`;
      if (can['haggle-sale']) { const more = saleAfter(o.authorizedTotal, rank) - o.authorizedTotal; if (more > 0) open.push({ side: 'sale', action: 'haggle', id: o.id, who: o.npc.name, win: `they pay ${eb(more)} more for the goods`, lose: 'the offer stays as it is', rule: `One try · ${h} of work · COOL + Trading + Operator Rank against ${o.npc.opponent?.label ?? 'a regular buyer'}`, button: `Haggle · ${h}`, text: `Haggle · ${h} · win +${eb(more)}`, title: `Roll against ${o.npc.opponent?.label ?? 'a regular buyer'}. If you lose, the offer stays as it is. Ctrl-click to add LUCK or a modifier.` }); }
      if (tryBuy && (p.source ? p.source.kind !== 'own' : !!o.track || !OPEN_FOR_DEAL.has(o.state))) { const less = list - off(rank), more = extraAllowed(o.line.qty, rank); if (less > 0 || more) open.push({ side: 'buy', action: 'haggle', id: o.id, who: shop?.name ?? (onTrack(o) ? 'the dealer' : 'the supplier'), win: `${less > 0 ? `you pay ${eb(less)} less` : ''}${less > 0 && more ? ', or ' : ''}${more ? 'you keep 1 extra' : ''}`, lose: 'you pay the list price', rule: `One try with them on this job · ${h} of work · COOL + Trading + Operator Rank${shop ? ` against ${levelLabel(shop).toLowerCase()}` : ''} · only counts if you buy there`, button: `Haggle · ${h}`, text: `Haggle with ${shop?.name ?? (onTrack(o) ? 'the dealer' : 'the supplier')} · ${h} · win −${eb(less)}${more ? ' or 1 extra' : ''}`, title: `${shop ? `${levelLabel(shop)}. ` : ''}What you save is yours. If you lose, you pay the list price. You get one try with each supplier, and the deal only counts with whoever you haggled with. Ctrl-click to add LUCK or a modifier.` }); }
    }
    const pick = choice ? { id: o.id, extra: this.extra.has(o.id), no: this.#extraShut(p), off: `${buyDeal(b.rank)}: pay ${eb(won)}`,
      one: `Pay ${eb(list)} · ${o.npc?.name ?? game.actors.get(o.customerActorId)?.name ?? 'the client'} gets ${o.line.qty} · you keep 1${o.line.unitSize > 1 ? ` (a pack of ${o.line.unitSize})` : ''}` } : null;
    return lines.length || open.length ? { lines, open, pick, tries: open } : null;
  }
  /* ---- several things on one requisition (0.25.0) ---- */
  /** One thing of a list, asked about as an order of its own. A crewmate's list goes by today's price; a client's keeps the one it was written with. */
  #lineNow(o, line) { return { ...o, buys: undefined, lines: undefined, line: { ...line, unitPrice: this.#priceNow(o, line) }, source: null, claim: null, track: null, state: STATE.REQUESTED }; }
  #priceNow(o, line) { return o.npc ? line.unitPrice : cached().find((p) => p.uuid === line.uuid)?.price ?? line.unitPrice; }
  #shopOf(supplier) { return isOpenSupplier(supplier) ? null : merchantById(supplier)?.name ?? null; }
  /** What he has picked for everything that is still open: { ways: Map(line → list), picks: Map(line → way or null), draft }. What he picked by hand and is gone turns into nothing, never into something else. */
  #draft(o) {
    const open = openLines(o).flatMap((l) => this.#splitOf(o, l).map((qty, k) => ({ ...l, qty, key: k ? `${l.id}#${k}` : l.id, slot: k }))), ways = new Map(open.map((l) => [l.key, this.#ways(this.#lineNow(o, l))])), best = bestShelf([...ways.values()]), picks = new Map();
    const eye = this.#mayWatch(o) ? new Map(open.map((l) => [l.id, eyeOf(o.id, l.id)])) : new Map();
    for (const l of open) { // one of his own things can only go once
      if (l.slot) { const used = new Set(open.filter((x) => x.id === l.id && x.slot < l.slot).flatMap((x) => picks.get(x.key)?.items?.map((i) => i.id) ?? [])); if (used.size) ways.set(l.key, ways.get(l.key).map((w) => (w.kind === 'own' && !w.no && w.items.some((i) => used.has(i.id)) ? { ...w, no: 'You have picked that already.' } : w))); }
      const list = ways.get(l.key).filter((w) => !w.no), key = this.picks.get(`${o.id}/${l.key}`), won = Object.values(o.tries).find((t) => t.won && t.merchantId && t.purchase === nextBuy(o, t.supplier) && t.covers.some((c) => c.part === l.id));
      const taken = new Set(l.slot ? open.filter((x) => x.id === l.id && x.slot < l.slot).map((x) => picks.get(x.key)?.key) : []), fresh = list.filter((w) => !taken.has(w.key)); // another place is somewhere else, or left for later: never the same dealer twice by itself
      const w = eye.get(l.id), lead = w?.hit ? this.#leadOf(w, l) : null; // what he keeps an eye out for is not looked for by the hour, unless he says so: only what turned up on a shelf is picked by itself
      picks.set(l.key, ['later', 'eye'].includes(key) ? { kind: 'later', key } : !key && w && !w.came ? (!l.slot && lead && list.find((x) => x.kind === 'shelf' && x.merchantId === lead.merchantId)) || { kind: 'later', key: 'eye' } : key ? list.find((w) => w.key === key) ?? null : (won && fresh.find((w) => w.merchantId === won.merchantId)) ?? fresh.find((w) => w.kind === 'shelf' && w.merchantId === best) ?? fresh.find((w) => w.kind === 'shelf') ?? fresh.find((w) => w.kind === 'open') ?? (l.slot ? { kind: 'later', key: 'later' } : null)); }
    const draft = draftOf(o, open, picks, { price: (l) => this.#priceNow(o, l), free: (s) => this.free.get(`${o.id}/${s}`) ?? null });
    return { id: o.id, ways, picks, draft, open };
  }
  /** May he keep an eye out for one thing of this job (0.27.0)? As long as he can choose where it comes from. */
  #mayWatch(o) { return deckOn() && isList(o) && hasRecord() && o.fixerUserId === game.user.id; }
  /** What turned up on somebody's shelf, the most of it first. Something of his own is never picked for him. */
  #leadOf(w) { return [...w.fresh].filter((x) => x.kind === 'shelf').sort((a, b) => b.ok - a.ok)[0] ?? null; }
  /** The numbers he divided a thing into, as long as they still add up to what is open. */
  #splitOf(o, l) {
    const s = this.splits.get(`${o.id}/${l.id}`); if (s?.length > 1 && s.reduce((n, x) => n + x, 0) === l.qty) return s; if (s || this.picks.has(`${o.id}/${l.id}`) || !this.#mayWatch(o)) return [l.qty];
    const w = eyeOf(o.id, l.id), lead = w?.hit && !w.came ? this.#leadOf(w) : null; return lead && lead.ok < l.qty ? [lead.ok, l.qty - lead.ok] : [l.qty]; // a merchant got some of what he waits for: those, and he goes on watching for the rest
  }
  /** Who has some of it but not enough: a shelf, or a place of his own. Each with how many (`some`). `others`: what the other parts of this thing take already: { w, qty }. */
  #someOf(o, l, others = []) {
    const one = this.#lineNow(o, l), M = this.market, product = cached().find((p) => p.uuid === l.uuid); if (!product || l.qty < 2) return []; const cap = beyondReach(one.line.unitPrice, operatorRank(game.actors.get(o.fixerActorId)));
    return [...ownSome(one, product).filter((c) => !others.some((x) => x.w?.kind === 'own' && x.w.from === c.from)).map((c) => ({ ...c, text: `${c.some} of the ${l.qty} ${c.some > 1 ? 'are' : 'is'} ${c.place}`, lead: 'ready at once' })), ...(M?.list ?? []).flatMap((m) => {
      if (tradeOf(product) !== m.trade || !knows(M.contacts.find((c) => c.merchantId === m.id && c.actorId === o.fixerActorId), o.live)) return []; const at = M.shelves.get(m.id)?.find((x) => x.uuid === l.uuid), some = at ? leftOf(at, m.id, M.week, M.orders) - others.filter((x) => x.w?.kind === 'shelf' && x.w.merchantId === m.id).reduce((n, x) => n + x.qty, 0) : 0;
      return some < 1 || some >= l.qty ? [] : [{ kind: 'shelf', key: `shelf:${m.id}`, some, merchantId: m.id, week: M.week, name: m.name, text: `${m.name} has ${some} of the ${l.qty}`, no: cap === null || trusts(o.fixerActorId, m.id) ? null : `And won't part with it: ${m.name} sells a piece like this only to somebody they trust.` }]; })];
  }
  /** He takes the few there are: they are a part of their own, and he keeps an eye out for the rest. */
  #takeSome(o, l, slot, n, key) {
    const D = this.#draft(o), mine = D.open.filter((x) => x.id === l.id), at = mine[slot]; if (!at || n >= at.qty || n < 1) return; const list = mine.map((x) => ({ n: x.qty, key: this.picks.get(`${o.id}/${x.key}`) ?? D.picks.get(x.key)?.key })), rest = at.qty - n;
    list[slot] = { n, key }; const other = list.find((x, k) => k !== slot && ['eye', 'later'].includes(x.key)); if (other) other.n += rest; else list.push({ n: rest, key: this.#mayWatch(o) ? 'eye' : 'later' });
    list.forEach((x, k) => { const name = `${o.id}/${l.id}${k ? `#${k}` : ''}`; if (x.key) this.picks.set(name, x.key); else this.picks.delete(name); }); this.splits.set(`${o.id}/${l.id}`, list.map((x) => x.n));
  }
  /** A way picked by hand, for a whole thing or for one part of it (`<job>/<thing>#<part>`). */
  #pickWay(name, value) {
    const [, id, part, slot = 0] = /^(.+)\/([^/#]+)(?:#(\d+))?$/.exec(name) ?? [], o = this.#order(id), l = o && isList(o) ? openLines(o).find((x) => x.id === part) : null; if (!l) return; this.#pin(o, l);
    const some = /^some:(\d+):(.+)$/s.exec(value); if (some) this.#takeSome(o, l, Number(slot), Number(some[1]), some[2]); else this.picks.set(name, value);
  }
  /** The page had divided it by itself, for what turned up: from here on that is what he has picked, so changing one part leaves the others alone. */
  #pin(o, l) { const s = this.#splitOf(o, l), k = `${o.id}/${l.id}`; if (s.length < 2 || this.splits.has(k)) return; const D = this.#draft(o); for (const x of D.open.filter((y) => y.id === l.id)) { const w = D.picks.get(x.key); if (w) this.picks.set(`${o.id}/${x.key}`, w.key); } this.splits.set(k, s); }
  /** What he picked by hand for a thing is forgotten: the page goes by what there is again. */
  #unpick(id, part) { for (const k of [...this.picks.keys()]) if (k === `${id}/${part}` || k.startsWith(`${id}/${part}#`)) this.picks.delete(k); this.splits.delete(`${id}/${part}`); }
  /** The terms with the client as he has set them here. Once something is locked in they are fixed. */
  #listTerms(o) {
    if (!o.npc) return { handoff: null, met: false, rate: null, total: Math.min(this.less.get(o.id) ?? o.authorizedTotal, o.authorizedTotal) };
    const kinds = handoffsOf(o.npc), handoff = kinds.includes(this.way.get(o.id)) ? this.way.get(o.id) : kinds[0], t = { handoff, met: !o.parts && this.met.has(o.id) && o.npc.bonus > 0, rate: handoff === 'delivery' ? this.#rateFor(o) : null }; // in parts the bonus is said at the delivery that earns it
    return { ...t, total: termsFor(o, t).charge };
  }
  #listView(o, can, { isGM, online, why, first, userOf }) {
    const his = !isGM && o.fixerUserId === game.user.id, me = isGM ? 'gm' : his ? 'fixer' : 'customer', fixer = first(o.fixerActorId), over = DONE.has(o.state), talking = his && (can.take || can.handover || can.fulfil), choose = his && (talking || canChoose(o)) && openLines(o).length > 0;
    const D = choose ? this.#draft(o) : null, goods = o.npc ? goodsPay(o) : Math.min(o.charge ?? o.authorizedTotal, this.less.get(o.id) ?? o.authorizedTotal), shares = sharesOf(o, goods), shopOf = (s) => this.#shopOf(s), spots = o.state === STATE.SETTLING ? whereIs(me === 'customer' ? findOrder(o.id) ?? o : o).all ?? [] : [], G = !over && o.state === STATE.SETTLING && !o.steps.wallet && (o.steps.stock || (me !== 'customer' && spots.length)) ? this.#goodsOf(o, me) : null, when = (eta) => etaText(eta, world());
    const items = o.lines.map((l) => {
      const mine = D?.open.filter((x) => x.id === l.id) ?? [], w = mine.length ? D.picks.get(l.id) : null, ways = mine.length ? D.ways.get(l.id) : null, key = `${o.id}/${l.id}`, opens = !!ways;
      const wayText = opens ? mine.length > 1 ? mine.map((x) => `${x.qty}: ${this.#wayText(o, x, D.picks.get(x.key), D.ways.get(x.key), D.draft.find((b) => b.lines.some((y) => y.id === l.id && y.source.kind === D.picks.get(x.key)?.kind)))}`).join(' · ') : this.#wayText(o, mine[0], w, ways, D.draft.find((b) => b.lines.some((x) => x.id === l.id))) : null, partly = lotState(o, l, { me, fixer, shopOf, when, why, wayText: mine.length === 1 && w?.key === 'later' ? null : wayText }), seen = opens && this.#mayWatch(o) ? eyeOf(o.id, l.id) : null, kept = me !== 'fixer' && !over && eyeKept(o, l.id) ? openLines(o).find((x) => x.id === l.id)?.qty ?? 0 : 0;
      const g = G?.lines.get(l.id), lost = g && !g.ok && !o.parts && (o.steps.stock || spots.some((x) => x.piece.line.id === l.id)) && !o.hands.customer?.got; // what has been brought and is not (all) there: in numbers, and where the rest is
      const st = over ? { text: '', tone: '', done: false, note: null } : lost ? { text: cap1(g.text), tone: 'amber', done: false, note: null } : me === 'customer' ? (g?.mine && o.steps.stock ? { text: 'You have it', tone: 'green', done: true } : o.have?.includes(l.id) ? { text: `${fixer} has it`, tone: 'green', done: true } : { text: o.claim ? 'Not there yet' : '', tone: 'dim', done: false }) : lineState(o, l, { me, fixer, shopOf, when, why, w, wayText, spot: spots.find((x) => x.piece.line.id === l.id) });
      if (kept) st.note = `${fixer} is keeping an eye out for ${kept > 1 ? kept : 'one'}.`; // that he does, and nothing about how, where or whom he told
      else if (seen?.hit && !seen.came) st.note = `A way opened: ${seen.hit}`; else if (seen?.gone) st.note = 'This is not sold here any more, so nothing can turn up.';
      if (st.text === 'you keep an eye out') st.text = cap1(st.text);
      return { id: key, watch: seen ? { id: seen.id, hit: !!seen.hit || seen.came, known: !seen.hit && seen.there.length ? `You know about: ${seen.there.map((x) => x.where).join(', ')}.` : null } : null, uuid: l.uuid, name: l.qty > 1 ? `${l.qty} × ${l.name}` : l.name, img: l.img, price: eb(shares.get(l.id)), ...st, ...(partly && !lost ? { text: '', tone: st.tone, done: partly.done, lots: partly.lots } : {}), opens, open: opens && this.itemOpen.has(key), places: opens && this.itemOpen.has(key) ? mine.map((x, k) => ({ ...this.#lineSources(o, x, D.ways.get(x.key), D.picks.get(x.key), mine.filter((y) => y !== x).map((y) => ({ w: D.picks.get(y.key), qty: y.qty })), D), id: `${o.id}/${x.key}`, of: key, k, qty: x.qty, many: mine.length > 1, last: k === mine.length - 1 })) : null, more: opens && mine.length < Math.min(l.qty, 9) && mine.reduce((n, x) => n + x.qty, 0) > mine.length ? { id: key, name: l.name } : null, exact: me === 'customer' ? this.#exactLine(o, l) : null };
    });
    const list = { id: o.id, below: !choose && !over && (!!o.steps.stock || !!can['out-yes'] || !!can.accept || [STATE.REVIEW, STATE.RECONCILE, STATE.ATTENTION].includes(o.state)), says: [me === 'customer' ? 'What you asked for' : 'What they want', over ? 'Agreed' : me === 'customer' ? 'You pay' : 'They pay'], goods: goodsBrief(o.lines), one: o.lines.length === 1, items, talking, choose, buys: me === 'customer' ? [] : o.buys.map((b) => this.#buyCard(o, b, { me, isGM, online, why, fixer, shopOf })).filter(Boolean), haggle: null, bar: null, parts: o.parts, sums: sumsOf(o, { me, eb }), handed: o.drops.map((d, k) => ({ d, k })).filter(({ d }) => d.state !== STATE.CANCELLED && !(liveDrop(o)?.id === d.id && d.state !== STATE.ENDED && ![STATE.REVIEW, STATE.RECONCILE, STATE.ATTENTION].includes(d.state))).map(({ d }) => this.#dropRow(o, d, isGM)).filter(Boolean), deliver: can.deliver ? this.#deliverView(o) : null };
    if (isGM) { const lines = [...(o.haggle.sale ? [{ won: o.haggle.sale.won, text: `${fixer} haggled with ${o.npc.name}: ${o.haggle.sale.mine} against ${o.haggle.sale.theirs}. ${o.haggle.sale.won ? `Won: ${eb(haggledPay(o))} for the goods.` : 'No deal.'}` }] : []), ...Object.values(o.tries).map((t) => ({ won: t.won, text: `${fixer} haggled with ${sellerName(t.supplier, shopOf(t.supplier))}: ${t.mine} against ${t.theirs}. ${t.won ? 'Won.' : 'No deal.'}` }))]; if (lines.length) list.haggle = { lines, tries: [], picks: [] }; }
    list.needs = his && !over && ((choose && !openLines(o).every((l) => { const w = this.#mayWatch(o) ? eyeOf(o.id, l.id) : null; return w && !w.hit && !w.came; })) || !!list.deliver || list.buys.some((b) => b.hot || b.back));
    if (choose && this.#mayWatch(o)) { const open = openLines(o).map((l) => eyeOf(o.id, l.id)); list.eyes = { hits: open.filter((w) => w?.hit && !w.came).map((w) => `${o.lines.length > 1 ? `${w.item.name}: ` : ''}${w.hit}`), rests: restingJobs().has(o.id) }; }
    if (!choose) { if (his && (Object.keys(o.tries).length || o.haggle.sale)) list.haggle = { lines: [...(o.haggle.sale ? [this.#saleLine(o)] : []), ...Object.values(o.tries).map((t) => ({ won: t.won, text: `You haggled with ${sellerName(t.supplier, shopOf(t.supplier))}: ${t.mine} against ${t.theirs}. ${t.won ? 'You won.' : 'No deal.'}` }))], tries: [], picks: [] }; return list; }
    return this.#listDeal(o, can, list, D, { shopOf, talking });
  }
  #saleLine(o) { const s = o.haggle.sale; return { won: s.won, text: `You haggled with ${o.npc.name}: ${s.mine} against ${s.theirs}. ${s.won ? `Won: ${eb(haggledPay(o))} for the goods.` : `${s.mine === s.theirs ? 'A tie is no deal' : 'No deal'}: the original offer stands.`}` }; }
  /** The Fixer's side while there is something to choose: the client's terms, the Haggles, and the bar with what it comes to. */
  #listDeal(o, can, list, D, { shopOf, talking }) {
    const actor = game.actors.get(o.fixerActorId), rank = operatorRank(actor), h = `${DEFAULT_ACTIVITIES.haggle}h`, terms = this.#listTerms(o), buyer = o.npc ? o.npc.name : (game.actors.get(o.customerActorId)?.name ?? 'The buyer').split(' ')[0], lines = [], tries = [], picks = [];
    if (talking && o.npc) {
      const kinds = handoffsOf(o.npc), fee = termsFor(o, { ...terms, handoff: 'delivery', rate: this.#rateFor(o) }).fee?.total ?? 0, own = this.jobRate.get(o.id);
      list.ways = kinds.map((k) => ({ kind: k, on: k === terms.handoff, only: kinds.length === 1, label: k === 'delivery' ? `You bring it${fee ? ` · +${eb(fee)}` : ''}` : 'They collect' }));
      if (kinds.includes('delivery')) list.rate = own ? `This job: ${rateText(own, eb)} · change…` : 'Another price for this job…';
      if (can['haggle-sale']) { const more = saleAfter(o.authorizedTotal, rank) - o.authorizedTotal; if (rank >= 1 && more > 0) tries.push({ side: 'sale', action: 'haggle', id: o.id, who: buyer, win: `they pay ${eb(more)} more for the goods`, lose: 'the offer stays as it is', rule: `One try, before you lock anything in · ${h} of work · COOL + Trading + Operator Rank against ${o.npc.opponent?.label ?? 'a regular buyer'}`, button: `Haggle · ${h}`, title: 'Ctrl-click to add LUCK or a modifier.' }); }
    }
    if (o.haggle.sale) lines.push(this.#saleLine(o));
    for (const b of D.draft.filter((x) => x.source.kind !== 'own')) { const m = isOpenSupplier(b.supplier) ? null : merchantById(b.supplier), t = supplierTalk(o, b, { eb, rank, shop: m?.name, level: m ? levelLabel(m).toLowerCase() : null, hours: h, shut: (x) => this.#extraShut({ ...x, track: null }) });
      if (t.open) tries.push(t.open); if (t.line) lines.push(t.line); if (t.pick) picks.push(t.pick); }
    lines.push(...otherTries(o, D.draft, shopOf)); if (lines.length || tries.length) list.haggle = { lines, tries, picks, rule: tries.some((t) => t.side === 'buy') ? `One try with each dealer on this job · ${h} of work each · COOL + Trading + Operator Rank. It counts for what you buy there now. Lose, and you pay the list price.` : null };
    const cost = D.draft.reduce((n, b) => n + b.quote.total, 0), trip = talking && terms.handoff === 'delivery' ? DEFAULT_ACTIVITIES.arrangeDelivery : 0, hours = Math.round(D.draft.reduce((n, b) => n + b.quote.hours, 0) * 100) / 100, left = D.open.filter((l) => { const w = D.picks.get(l.key); return !w || w.kind === 'later'; }), cut = D.open.some((l) => l.slot) || D.open.some((l) => l.qty < o.lines.find((x) => x.id === l.id).qty), n = cut ? unitsIn(D.open) - unitsIn(left) : D.open.length - left.length, all = cut ? unitsIn(D.open) : D.open.length, things = cut ? 'items' : 'things', leftText = left.map((l) => (cut ? lineText(l) : l.name)).join(', ');
    const before = o.claim ? o.buys.filter((b) => b.claim && b.state !== STATE.REFUNDED && b.state !== STATE.ENDED).reduce((x, b) => x + (b.steps.buy ? paidDealer(b) : b.track ? dealerPrice(b) : 0), 0) + o.buys.filter((b) => b.state === STATE.ENDED && b.steps.buy).reduce((x, b) => x + paidDealer(b), 0) : 0, pay = talking ? terms.total : o.charge, net = pay - cost - before, extras = D.draft.filter((b) => b.deal === 'extra').length, gives = D.draft.filter((b) => b.source.kind === 'own').map((b) => ownText(b.source.items, b.lines[0].name));
    const gone = D.open.filter((l) => this.picks.has(`${o.id}/${l.key}`) && !D.picks.get(l.key)), clash = D.draft.clash[0], few = D.draft.flatMap((b) => b.lines.filter((l) => l.source.kind === 'shelf').map((l) => ({ l, b }))).find(({ l, b }) => !this.#ways(this.#lineNow(o, l)).some((w) => w.kind === 'shelf' && w.merchantId === b.supplier)), shut = D.draft.map((b) => (b.deal === 'extra' ? this.#extraShut({ ...b, track: null }) : null)).find(Boolean);
    const off = gone.length ? `What you picked for the ${gone[0].name} is gone or has changed. Choose again.` : clash ? `Get the ${clash.name} from ${shopOf(clash.source.merchantId)} in one way: from the shelf, or let them ask around.` : few ? `${shopOf(few.b.supplier)} doesn't have ${few.l.qty} × ${few.l.name} on the shelf.` : shut ?? (n ? null : 'Open an item to choose where it comes from.');
    // While something is missing he carries what it has cost so far (D51): it is his loss if the rest never turns up.
    const paid = o.buys.filter((b) => b.steps.buy && b.state !== STATE.REFUNDED).reduce((x, b) => x + paidDealer(b), 0), worked = o.buys.filter((b) => b.claim && b.state !== STATE.REFUNDED).reduce((x, b) => x + (b.hours ?? 0), 0), carry = o.claim ? ` So far you have put in ${eb(paid)} and ${worked} work hours.` : '';
    // What he keeps an eye out for: is it going on, or does it start with this button?
    const eyes = left.filter((l) => D.picks.get(l.key)?.key === 'eye'), start = eyesOf(D), all4 = eyes.length === left.length && left.length > 0, eyeText = eyes.map((l) => (cut ? lineText(l) : l.name)).join(', ');
    const missing = left.length ? `${n ? `Not in this: ${leftText}. ` : ''}${eyes.length ? `${all4 ? `You keep an eye out for ${unitsIn(eyes) > 1 ? 'them' : 'it'}: free, and you hear when there is a way. ` : `You keep an eye out for ${eyeText}: free, and you hear when there is a way. `}` : ''}${o.parts ? `You can bring ${buyer} what you have before that.` : `${buyer} gets nothing and pays nothing until you have all of it.`}${carry}` : null, none = !n && left.every((l) => !(D.ways.get(l.key) ?? []).some((x) => !x.no));
    list.client = talking ? { name: buyer, text: `${o.npc ? `${buyer} pays ${eb(goodsPay(o))}` : `${buyer} pays up to ${eb(terms.total)}`} for all of it, ${o.parts ? 'and takes it in parts: each delivery is paid when they get it' : 'handed over together'}. The first thing you lock in settles this price${o.npc ? ': no Haggle with them after that' : ': no asking for more after that'}.`, reprice: !o.npc && !!can.revise } : null;
    list.bar = { title: !n ? `${all4 && !start.length ? 'Keeping an eye out' : 'Still to find'}: ${leftText}` : left.length ? `${eb(cost)} for ${n} of ${all} ${things}` : `You ${net < 0 ? 'lose' : 'make'} ${eb(Math.abs(net))}`, good: !left.length && (net > 0 || (net === 0 && extras > 0)), bad: !left.length && net < 0, keeps: extras ? `and keep ${extras} extra` : null,
      text: left.length ? missing : `${o.drops.length ? 'In all they pay' : 'They pay'} ${eb(pay)}. It costs you ${eb(cost + before)}${hours ? ` and ${o.claim ? 'another ' : ''}${hours} work hours` : ''}.${trip ? ` Bringing it takes ${trip}h more${o.parts ? ' each time' : ''}, when you go.` : ''}${gives.length ? ` You give up ${gives.join(' and ')}.` : ''}`, off: none || (!n && eyes.length && !gone.length) ? null : off, eye: !n && start.length && !gone.length ? { title: 'Free: no hours, no money, nothing set aside. You hear when there is a way.' } : null, shut: !n || !!off, quiet: !n && (!talking || eyes.length > 0), lock: `${left.length && n ? `Lock in ${n} of ${all}` : 'Lock it in'}${hours ? ` · ${hours}h` : ''}`, drop: talking && can.refuse ? (!o.npc ? 'Turn down' : can.take ? 'Decline' : 'Drop the job') : null };
    list.job = this.#jobLine(this.#account(actor), hours); this.listShown.set(o.id, JSON.stringify(lockOf(D.draft, terms)));
    return list;
  }
  /** One line of words for the way that is picked for a thing. */
  #wayText(o, l, w, ways, with_ = null) {
    if (!w) return this.picks.has(`${o.id}/${l.key ?? l.id}`) ? 'What you picked is gone. Choose again' : (() => { const held = ways.find((x) => x.no && x.kind === 'shelf'); return held ? `${held.name} has it, but only for somebody they trust` : ways.find((x) => x.no && x.kind === 'open')?.no ?? 'Nowhere to get it yet'; })();
    if (w.key === 'eye') return 'you keep an eye out'; if (w.kind === 'later') return 'Left for later'; const free = w.kind === 'own' ? this.#freeOne(o, w) : null; if (free) return `Your free one from ${free}`;
    const lead = spanless(leadOf((with_?.lines ?? [{ ...l, unitPrice: this.#priceNow(o, l), source: w }]).map((x) => ({ category: categoryOf(x.unitPrice), kind: x.source?.kind ?? w.kind })), leadTable())); // what one dealer gets him comes together, with the slowest of it
    return w.kind === 'own' ? `You have ${l.qty > 1 ? l.qty : 'one'} ${w.place}` : w.kind === 'shelf' ? `${w.name} has it · ${lead}` : w.kind === 'ask' ? `${w.name} asks around · ${lead}` : `${cap1(sellerName(`open_${l.trade ?? 'other'}`, null, true))} · ${lead}`;
  }
  /**
   * What a way for one part of a thing adds to the work, next to everything else as he has picked it, and when it is there. Asking around halves a search, but it is
   * a search of its own: when he looks for something in that trade anyway, the ordinary one takes this along for nothing (0.27.1).
   */
  #adds(o, D, l, w, qty = l.qty) {
    const how = { price: (x) => this.#priceNow(o, x), free: () => null }, off = D.open.map((x) => (x.key === l.key ? { ...x, qty } : x)), pick = (way) => new Map(D.picks).set(l.key, way);
    const sum = (draft) => draft.reduce((n, b) => n + b.quote.hours, 0), without = draftOf(o, off, pick({ kind: 'later', key: 'later' }), how); let by = draftOf(o, off, pick(w), how), hours = sum(by) - sum(without);
    if (by.clash.some((x) => x.id === l.id)) { by = draftOf(o, off.filter((x) => x.key === l.key), pick(w), how); hours = sum(by); } // that merchant can't do both: what it takes by itself
    const b = by.find((x) => x.lines.some((y) => y.id === l.id && y.source.kind === w.kind && (y.source.merchantId ?? null) === (w.merchantId ?? null))), h = Math.round(Math.max(0, hours) * 100) / 100;
    return workThen(h ? `+${h}h of work` : 'no extra work', b ? leadOf(b.lines.map((x) => ({ category: categoryOf(x.unitPrice), kind: x.source.kind })), leadTable()) : 0);
  }
  /** The ways to get one thing, as on an order for one thing, and "later". The hours are what each adds to the rest as it is picked now; the bar has the sum. */
  #lineSources(o, l, ways, w, others = [], D = null) {
    const eye = this.#mayWatch(o), on = eye ? eyeOf(o.id, l.id) : null, some = l.qty > 1, few = this.#someOf(o, l, others);
    return { id: o.id, part: l.id, options: [...ways.filter((s) => !(s.kind === 'own' && s.no && few.some((x) => x.from === s.from))).map((s) => ({ key: s.key, on: s.key === w?.key, no: s.no ?? null, lead: s.no ? null : s.kind === 'own' ? 'ready at once' : this.#adds(o, D, l, s),
      text: s.kind === 'own' && this.#freeOne(o, s) ? `Your free one from ${this.#freeOne(o, s)}` : s.kind === 'own' ? `You have ${some ? (s.no ? 'some' : l.qty) : 'one'} ${s.place}` : s.kind === 'shelf' ? `${s.name} has it` : s.kind === 'ask' ? `${s.name} asks around` : `Ordinary search: ${sellerName(`open_${l.trade ?? 'other'}`, null, true)}`,
      tell: s.no ? null : s.kind === 'own' ? [special(s.items, l.name) ? `${ownText(s.items, l.name)}.` : '', s.sure ? '' : 'Only the name says it is the same thing: look at it before you give it away.', s.shared ? 'Others use this place too.' : ''].filter(Boolean).join(' ') || null : null,
      title: { own: 'That very item goes to them. If the job falls through it goes back where it was.', shelf: 'From the shelf: nothing to search for.', ask: 'Halves the search, as a search of its own. They do this for you once a week, for everything you ask them here.', open: 'You look for it yourself. Everything you look for in one trade is one search and one dealer.' }[s.kind] })),
      ...few.map((s) => ({ key: `some:${s.some}:${s.key}`, on: false, no: s.no ?? null, lead: s.no ? null : s.lead ?? this.#adds(o, D, l, s, s.some), text: s.text, tell: s.no ? null : `Get ${s.some > 1 ? `these ${s.some}` : 'this one'} there. The other ${l.qty - s.some > 1 ? l.qty - s.some : 'one'} stay${l.qty - s.some > 1 ? '' : 's'} on the job${eye ? ', and you keep an eye out' : ''}.`, title: 'You see what it costs before you lock it in.' })),
      ...(eye ? [{ key: 'eye', on: w?.key === 'eye', no: null, lead: 'free', text: 'Keep an eye out', tell: `Nothing is spent or set aside. You hear when there is a way${l.qty > 1 ? ', also for only some of them' : ''}.`, title: 'You hear when somebody you know has one for you, or one turns up on you or in a place you can use. A search you pay hours for never starts by itself.' }] : []),
      ...(on ? [] : [{ key: 'later', on: w?.key === 'later', no: null, lead: 'stays on the job', text: 'Leave it for later', tell: null, title: `You can lock in the rest and look for this one afterwards. ${o.parts ? '' : 'Nothing is handed over until it is there.'}`.trim() }])] };
  }
  /** Is this the extra one that a dealer of this very job threw in? It is his: he may use it here, and only by choosing it. */
  #freeOne(o, w) { const i = w.items?.length === 1 ? game.actors.get(w.from)?.items.get?.(w.items[0].id) ?? [...(game.actors.get(w.from)?.items ?? [])].find((x) => x.id === w.items[0].id) : null, b = i ? o.buys.find((x) => x.id === i.flags?.[MOD]?.extra) : null; return b ? sellerName(b.supplier, this.#shopOf(b.supplier)) : null; }
  /** One delivery that is over, or stuck, in a line. A GM can take it back by itself. */
  #dropRow(o, d, isGM) {
    const t = dropsText(d, { eb, buyer: o.npc?.name ?? (game.actors.get(o.customerActorId)?.name ?? 'The buyer').split(' ')[0] }); if (!t) return null; const can = isGM ? actionsFor(d, { userId: game.user.id, isGM }) : [];
    return { id: d.id, ...t, buttons: [...(can.includes('resolve') ? [{ action: 'resolve', text: 'Resolve…', tone: 'cyan', tip: '' }] : []), ...(can.includes('undo') ? [{ action: 'undo', text: 'Undo this delivery…', tone: 'red', tip: 'Gives back what was paid for it. The Fixer has the goods again, for the same client. Shows what changes first.' }] : [])] };
  }
  /** What he can bring right now: every lot he has, how many of it, what the client pays for that, and one button. */
  #deliverView(o) {
    const lots = lotsNow(o), buyer = o.npc ? o.npc.name : (game.actors.get(o.customerActorId)?.name ?? 'The buyer').split(' ')[0], shopOf = (s) => this.#shopOf(s), key = (l) => `${o.id}|${l.part}|${l.from}`, seller = (l) => { const b = o.buys.find((x) => x.id === l.from); return l.own ? 'your own' : `from ${sellerName(b.supplier, shopOf(b.supplier))}`; };
    const rows = lots.map((l) => { const n = Math.min(l.ready, this.bringing.get(key(l)) ?? l.ready), at = l.places.map((p) => `${p.n} ${p.at === 'fixer' ? 'on you' : p.at === 'buyer' ? `with ${buyer}` : `${p.how} ${p.name}`}`).join(', ');
      return { key: key(l), part: l.part, from: l.from, name: l.line.name, n, max: l.ready, one: l.ready === 1 || l.own, on: n > 0, text: l.why ? l.why : l.ready < l.free ? `${l.found} of ${l.free} found${at ? `: ${at}` : ''}${l.found ? `. Put them ${o.npc ? 'on you' : 'in one place'}.` : ''}` : `${seller(l)} · ${l.places.length === 1 && l.places[0].at !== 'fixer' ? `${l.places[0].at === 'buyer' ? `${buyer} has ${l.free > 1 ? 'them' : 'it'} already` : `${l.places[0].how} ${l.places[0].name}`}` : 'on you'}`, bad: !!l.why || l.ready < l.free, less: n <= 0, more: n >= l.ready }; });
    const units = rows.filter((r) => r.n > 0).map((r) => ({ part: r.part, from: r.from, qty: r.n })), bonus = bonusOpen(o), met = bonus && this.met.has(o.id), t = units.length ? dropTerms(o, units, met) : null, count = unitsIn(units), trip = t?.trip ? DEFAULT_ACTIVITIES.arrangeDelivery : 0;
    // Things of the same kind go together only when they are in one place; the executor asks the same before anything is sent.
    const lost = o.npc ? [] : lots.filter((l) => !l.own && l.found < l.free).map((l) => ({ part: l.part, from: l.from, qty: l.free - l.found, name: l.line.name })), account = this.#account(game.actors.get(o.fixerActorId));
    const view = { id: o.id, rows, buyer, tick: bonus ? { on: met, amount: eb(o.npc.bonus) } : null, sum: t ? `${buyer} pays ${eb(t.total)}${t.fee || t.bonus ? `: ${eb(t.goods)} for the goods${t.fee ? `, ${eb(t.fee)} for the delivery` : ''}${t.bonus ? `, ${eb(t.bonus)} bonus` : ''}` : ''}.` : 'Pick at least one thing to bring.', trip: trip ? this.#jobLine(account, trip) : null, off: !t,
      button: o.npc ? `Meet ${buyer}${t ? ` with ${plural(count, 'item')}` : ''}${trip ? ` · ${trip}h` : ''}` : `Ready for ${buyer}${t ? `: ${plural(count, 'item')} · ${eb(t.total)}` : ''}`, hand: lost.length ? { text: `${lost.map((l) => lineText(l)).join(', ')} can't be found. If you handed ${unitsIn(lost) > 1 ? 'them' : 'it'} over at the table, say so: ${buyer} confirms it and pays.`, button: `I handed ${unitsIn(lost) > 1 ? 'them' : 'it'} to ${buyer} already` } : null };
    this.deliverShown.set(o.id, { units, met, total: t?.total ?? null, hand: lost.map(({ part, from, qty }) => ({ part, from, qty })) }); return view;
  }
  #exactLine(o, l) { const x = (o.exact?.items ?? []).filter((i) => i.line === l.name); return x.length && special(x, l.name) ? `${x.length > 1 ? 'These very ones' : 'This very one'}: ${ownText(x, l.name)}.` : null; }
  /** One purchase that somebody has to look at now; for a GM every one of them, folded. */
  #buyCard(o, b, { me, isGM, online, why, fixer, shopOf }) {
    if ([STATE.ACCEPTED, STATE.CANCELLED].includes(b.state) || (b.state === STATE.REFUNDED && !isGM)) return null;
    const can = Object.fromEntries(actionsFor(b, { userId: game.user.id, isGM }).map((a) => [a, true])), shop = sellerName(b.supplier, shopOf(b.supplier)), own = b.source?.kind === 'own', goods = goodsText(b.lines), free = this.#freeFor(b);
    const deal = b.track && (b.state === STATE.SETTLING || (isGM && can.undo)) ? dealView(b, can, { me, fixer, buyer: o.npc ? o.npc.name : 'the client', eb, online, where: null, own, shop, wait: b.paused ? why(b.paused) : '', extra: !!free }) : null, at = b.state === STATE.SETTLING ? stage(b) : null;
    const settled = b.state === STATE.DELIVERED, stuck = [STATE.REVIEW, STATE.RECONCILE, STATE.ATTENTION].includes(b.state), waits = b.state === STATE.READY && b.waiting;
    if (!isGM && !(at === 'found' || at === 'dealer' || waits || stuck || (at === 'held' && b.paused && b.paused.kind !== 'transit'))) return null;
    const title = at === 'found' ? `${cap1(shop)} has what you ordered` : waits ? WAIT[b.waiting.kind]?.label ?? 'Waiting' : stuck ? 'A GM has to look at this' : deal?.label ?? '', call = this.#mayCall(b);
    const pick = !isGM && can.buy && call.length ? { id: b.id, who: shop, off: { on: !free, text: `${buyDeal(b.haggle.buy.rank)}: pay ${eb(dealerPrice(b, 'off'))}` }, extra: call.map((id) => ({ part: id, on: free === id, no: this.#extraShut({ ...b, deal: 'extra', extraPart: id }), text: `Pay ${eb(dealerPrice(b, 'extra'))} and keep 1 extra ${b.lines.find((l) => l.id === id).name}` })) } : null;
    const note = !isGM && at === 'found' ? `${deal.note.replace(/^The dealer/, cap1(shop))}` : waits ? why(b.waiting) : stuck ? (isGM ? `${b.reconcile?.reason ?? b.reason ?? ''} Choose Resolve.`.trim() : 'Nothing more happens with this purchase until they decide. The rest of the job goes on.') : settled ? '' : b.state === STATE.ENDED ? endedText(b, { me, fixer, buyer: 'the client', eb }) : b.state === STATE.REFUNDED ? '' : deal?.note ?? '';
    const view = { id: b.id, deal, panel: null, npc: true, can, hand: null, keepText: null }, step = isGM ? gmStep(view, at === 'dealer' || stuck || !!(b.state === STATE.READY && WAIT[b.waiting?.kind]?.gm)) : null;
    return { id: b.id, shop: cap1(own ? `${fixer}'s own` : shop), goods, state: isGM ? { DELIVERED: o.state === STATE.DELIVERED || b.lines.every((l) => o.drops.filter((d) => dropGiven(d)).reduce((n, d) => n + d.units.filter((u) => u.part === l.id && u.from === b.id).reduce((m, u) => m + u.qty, 0), 0) >= l.qty) ? 'Handed over' : `${fixer} has it`, REFUNDED: 'Taken back' }[b.state.toUpperCase()] ?? (stuck ? 'Needs your decision' : inTransit(b) ? `On its way · ${etaText(b.eta, world())}` : b.state === STATE.READY ? title || 'Being settled' : b.state === STATE.ENDED ? 'Came to nothing' : deal?.label ?? '') : '', flat: isGM && !note && !step?.decide && !step?.steps?.length && !step?.back?.length, tone: settled ? 'green' : [STATE.REFUNDED, STATE.ENDED].includes(b.state) ? 'dim' : stuck ? 'red' : 'amber', title, note, hot: !!step?.decide || at === 'found', open: !!step?.decide, buttons: isGM ? null : deal ? [...deal.first, ...deal.rest].map((x) => ({ ...x, kind: x.action === 'buy' ? 'cyan' : x.kind })) : [], step, pick, back: !isGM && can.unlock ? { tries: b.returns } : null };
  }
  /** Of a purchase that is at the counter: the things he could have one more of, and the one he has chosen (locked in with the purchase, until he says otherwise). */
  #mayCall(b) { return b.lines.map((l) => l.id).filter((id) => extraOpen({ ...b, extraPart: id })); }
  #freeFor(b) { const now = this.free.has(b.id) ? this.free.get(b.id) : b.deal === 'extra' ? b.extraPart : null; return now && this.#mayCall(b).includes(now) ? now : null; }

  /** The recovery panel for one order: what is done, outstanding and uncertain, what is committed, and what each choice would do. */
  #panelView(o) {
    const v = assessOrder(o.id), p = this.panel;
    if (!v) return null;
    // The order moved on under the panel (another GM, or the settlement itself): show what is possible now, or nothing.
    const can = actionsFor(o, { userId: game.user.id, isGM: true });
    let moved = false;
    if (p.mode === 'review' && !can.includes('review')) { if (!can.includes('resolve')) { this.panel = null; return null; } p.mode = 'resolve'; moved = true; }
    else if (p.mode === 'calloff') { if (!can.includes('calloff')) { this.panel = null; return null; }
      const h = v.a.committed.hours, who = (id) => game.actors.get(id)?.name ?? 'a character that no longer exists', first = who(o.fixerActorId).split(' ')[0];
      return { mode: 'calloff', busy: this.busy, title: 'Call this deal off?', first, hours: h ? h.hours : null, keep: h ? `Call off, ${h.hours}h stay spent` : null, give: h ? `Call off, give ${h.hours}h back` : 'Call off',
        money: `Nobody has paid. ${o.npc ? o.npc.name : who(o.customerActorId)} keeps ${eb(o.charge ?? o.authorizedTotal)}, and ${first} pays the supplier nothing.`, time: h ? `${first} spent ${h.hours} work hours finding it. You decide if they come back.` : 'No work hours were spent.',
        goods: `Nobody gets the ${o.line.name}.${o.source?.kind === 'shelf' ? ` It goes back on ${merchantById(o.source.merchantId)?.name ?? 'the merchant'}'s shelf.` : ''}` }; }
    else if (p.mode === 'withdraw' && !can.includes('withdraw')) { if (!can.includes('resolve')) { this.panel = null; return null; } p.mode = 'resolve'; moved = true; }
    else if (p.mode !== 'review' && p.mode !== 'withdraw' && !can.includes('resolve')) { this.panel = null; return null; }
    const changed = moved || (p.sig !== undefined && p.sig !== v.sig); // ask again on the new state
    p.sig = v.sig;
    const who = (id) => game.actors.get(id)?.name ?? 'a character that no longer exists';
    const c = v.a.committed, steps = (list) => list.map((s) => ({ name: STEP_NAME[s], text: v.a.steps[s].text }));
    const ebLines = c.eb.filter((e) => e.delta !== 0).map((e) => `${who(e.actorId)} ${e.delta < 0 ? `paid ${eb(-e.delta)}` : `received ${eb(e.delta)} net`}${e.refunded !== null ? ' (given back)' : ''}`);
    const refund = v.refund, live = o.state === STATE.SETTLING;
    const adj = refund.adjust.map((x) => (x.kind === 'eb' ? `${who(x.actorId)} ${x.amount > 0 ? '+' : '−'}${eb(Math.abs(x.amount))}` : x.back ? backText(x) : x.kind === 'goods' ? `${who(x.actorId)} loses ${x.amount} × ${x.name}` : `${who(x.actorId)} +${x.amount}h banked Fixer work hours`));
    const short = refund.short.map((x) => `${who(x.actorId)} is ${eb(x.by)} short of the ${eb(x.needs)} to give back`);
    const noResume = o.compensating ? (canWithdraw(o) ? 'A refund was asked for. Withdraw that request first.' : 'A refund has already begun.') : o.tampered ? 'A record of this order was changed after it was sent.' : !o.claim?.plan ? 'Nothing was started.' : v.a.uncertain.length ? 'An outcome is uncertain.' : null;
    return { mode: p.mode, changed, note: p.note ?? '', gmNote: p.gmNote ?? '', gmOpen: !!p.gmOpen, busy: this.busy,
      asked: !!o.compensating, canWithdraw: v.withdraw.ok, withdrawWhy: v.withdraw.reasons,
      title: p.mode === 'review' ? 'Pause this settlement for review?' : p.mode === 'refund' ? 'Refund: what will change' : p.mode === 'manual' ? 'Resolve manually' : p.mode === 'withdraw' ? 'Withdraw the refund request?' : 'Resolve this order',
      done: steps(v.a.done), outstanding: steps(v.a.outstanding), uncertain: steps(v.a.uncertain),
      characters: `${o.npc ? `${o.npc.name} (NPC customer)` : `${who(o.customerActorId)} (customer)`}${o.fixerActorId ? `, ${who(o.fixerActorId)} (Fixer)` : ''}`,
      eb: ebLines.join('; ') || 'None', hours: c.hours ? `${who(c.hours.actorId)}: ${c.hours.hours} work hours${c.hours.refunded !== null ? ' (given back)' : ''}` : 'None',
      items: c.items?.delivered ? `${c.items.amount} × ${c.items.name} delivered to ${who(c.items.actorId)}` : c.items?.have ? `${c.items.have} of ${c.items.want} items found (uncertain)` : c.extra ? `${c.extra.amount} × ${c.extra.name} extra received by ${who(c.extra.actorId)}` : o.npc ? 'For an NPC: nothing is put on a sheet' : 'Nothing delivered',
      consequence: p.mode === 'review' ? `Nothing is undone. ${live ? 'The settlement stops where it is: it' : 'It'} no longer continues by itself, the players cannot cancel it, and it stays in this queue until you choose Resume, Refund or Resolve manually. Other orders carry on as usual.`
        : p.mode === 'manual' ? 'Everything above stays exactly as it is, on purpose: money, work hours and merchandise are neither returned nor completed. The order is closed, your explanation is kept with it, and it is never processed again.'
        : p.mode === 'refund' ? (refund.blocked.length ? '' : `${adj.length ? 'Only what each character\'s own record confirms is reversed, from balances as they are now.' : 'Nothing has to be given back.'} Once the refund has begun, the order can no longer be resumed.`)
        : p.mode === 'withdraw' ? 'The order goes back to "Paused for review" and nothing on the characters changes. This only goes through while nothing has been given back and nothing is under way: the executor checks that again first.'
        : 'Nothing has been changed by opening this.',
      adjust: adj, short, blocked: refund.blocked, canRefund: !refund.blocked.length, noResume, noneLeft: v.a.uncertain.length ? 'Nothing else.' : 'Nothing but the receipt.',
      resumeText: noResume ? null : `Carries on from ${v.a.outstanding.length ? v.a.outstanding.map((s) => STEP_NAME[s].toLowerCase()).join(', then ') : 'the receipt'}. Finished steps are not repeated.` };
  }
  /** How long it will be on its way, in words; '' when it is there at once. */
  #leadLine(price, source = 'open') { let h = 0; try { h = leadHours(categoryOf(price), source, leadTable()); } catch { /* no price */ } return h ? `It takes ${spanText(h)} to get here.` : ''; }
  #hoursFor(o, delivery = !onTrack(o)) { try { return fixerSourcingHours(categoryOf(o.line.unitPrice), { delivery, qty: o.line.qty, source: this.#picked(o).source?.kind ?? 'open' }); } catch { return null; } }

  _onRender() {
    const root = this.element; if (this._tabShown !== this.tab) { this._tabShown = this.tab; Hooks.callAll(`${MOD}.changed`); } // the console marks where you are
    const queue = root.querySelector('.rfd-queue');
    if (root.querySelector('.rfd-root')) deckStyle(root.ownerDocument);
    // Deck: the keyboard stays on what was pressed. When that is out of sight (Compact shows the picked thing instead of the list), it goes to the way back.
    const seen = (el) => !!el && el.offsetParent !== null && getComputedStyle(el).visibility !== 'hidden', take = (el) => seen(el) && (el.focus({ preventScroll: true }), true);
    if (this.backTo) { this.backTo = false; take(root.querySelector(':is(.rfd-row, .rfd-item).sel')); } else if (this.held) take(root.querySelector(this.held)) || take(root.querySelector('.rfd-pane .rfd-back'));
    this.held = null;
    if (queue) { if (this._selShown !== this.sel) { this._selShown = this.sel; const pane = root.querySelector('.rfd-pane'); if (pane) pane.scrollTop = 0; } if (this.jumpTo) queue.querySelector('.rfd-row.sel')?.scrollIntoView({ block: 'nearest' }); }
    if (this.jumpTo) { const el = root.querySelector('.rfx-order.jump'); this.jumpTo = null; el?.scrollIntoView({ block: 'center' }); }
    if (this.showMerchant) { const el = root.querySelector(`.rfx-merchant [data-shelf="${CSS.escape(this.showMerchant)}"]`)?.closest('.rfx-merchant'); this.showMerchant = null; el?.scrollIntoView({ block: deckOn() ? 'start' : 'center' }); }
    const input = root.querySelector('.rfx-search');
    if (input) {
      const apply = () => { const q = input.value.trim().toLowerCase(); this.search = input.value; let n = 0;
        for (const el of root.querySelectorAll('.rfx-list .ros-row')) { const hit = !q || el.dataset.key.includes(q); el.hidden = !hit; if (hit) n++; }
        const c = root.querySelector('.rfx-count'); if (c) c.textContent = `${n} item${n === 1 ? '' : 's'}`; };
      input.addEventListener('input', apply); apply();
      // Deck: the list stays where it was, also after an order or a look at another page. New words or another kind start at the top.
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
    root.querySelector('details[data-over]')?.addEventListener('toggle', (ev) => { this.overOpen = ev.target.open; });
    root.querySelector('details[data-fin]')?.addEventListener('toggle', (ev) => { this.finOpen = ev.target.open; });
    for (const r of root.querySelectorAll('input[data-from]')) r.addEventListener('change', () => { this.from.set(r.dataset.from, r.value); this.render(); });
    // An item dropped where one is asked for: onto a shelf that is being changed, and into the Shop.
    for (const box of root.querySelectorAll('.rfx-restock')) { const m = merchantById(box.querySelector('[data-action="stockAdd"]')?.dataset.id), field = box.querySelector('[name="item"]'); if (m && field) takesItems(box, { list: () => stockChoices(m), miss: (name) => this.#say(`${name} is nothing ${m.name} could sell: they deal in ${TRADES[m.trade]?.label.toLowerCase() ?? 'other things'}.`),
      take: (p) => { field.value = `${p.name} (${eb(p.price)})`; Object.assign(field.dataset, { uuid: p.uuid, text: field.value }); } }); } // the item search keeps the cursor: Esc closes that, and not the window under it
    takesItems(root.querySelector('.rfd-shop'), { take: (p) => FixerApp.#pick.call(this, null, { dataset: { uuid: p.uuid } }), miss: (name) => this.#say(`${name} is not in the Shop's catalogue.`) });
    for (const r of root.querySelectorAll('input[data-pick]')) r.addEventListener('change', () => { this.#pickWay(r.dataset.pick, r.value); this.render(); });
    for (const b of root.querySelectorAll('input[data-bring]')) b.addEventListener('change', () => { this.bringing.set(b.dataset.bring, b.checked ? Number(b.dataset.max) : 0); this.render(); });
    for (const b of root.querySelectorAll('input[data-parts]')) b.addEventListener('change', () => { this.partsOk = b.checked; this.render(); });
    for (const r of root.querySelectorAll('input[data-free]')) r.addEventListener('change', () => { this.free.set(r.dataset.free, r.value || null); this.render(); });
    for (const b of root.querySelectorAll('input[data-share]')) b.addEventListener('change', () => { const id = b.dataset.watch, all = [...root.querySelectorAll('input[data-share]')], to = b.dataset.share === 'crew' ? (b.checked ? 'crew' : []) : all.filter((x) => x.dataset.share !== 'crew' && x.checked).map((x) => x.dataset.share); this.#do(async () => { await shareWatch(id, to); return !to.length ? 'Only you see it now.' : to === 'crew' ? 'The whole crew sees it now: the item and your name.' : `${to.length === 1 ? 'One crewmate sees' : `${to.length} crewmates see`} it now: the item and your name.`; }); });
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
  #searches() {
    const list = merchants(), known = this.market.contacts;
    return pendingOf(known).map((p) => { const m = list.find((x) => x.id === p.merchantId), who = game.actors.get(p.actorId); if (!m || !who) return null;
      const free = list.filter((x) => x.trade === m.trade && x.id !== m.id && !x.retired && !knows(known.find((c) => c.actorId === p.actorId && c.merchantId === x.id), p.live));
      return { id: p.id, live: p.live, fixer: who.name.split(' ')[0], name: m.name, trade: TRADES[m.trade].label, who: levelLabel(m), ready: !!p.eta, pct: progress(p.eta, world()), when: p.eta ? `They meet ${etaText(p.eta, world())}` : 'Waiting for his work hours', word: p.eta?.note ?? null, others: free.map((x) => ({ id: x.id, name: x.name })) }; }).filter(Boolean);
  }
  /** A gig as this person sees it. */
  #gigView(g, isGM) {
    const can = Object.fromEntries(gigCan(g).map((a) => [a, true])), said = g.said.get(game.user.id)?.answer ?? null, now = world(), when = (at) => (at ? etaText({ at }, now).replace('(now)', '(past)') : null), done = gigDone(g), t = talker();
    const label = { done: 'Done, not paid yet', failed: 'Failed', withdrawn: 'Called off', paid: 'Paid' }[g.state] ?? (g.expired ? 'Nobody took it' : g.late ? 'Past its date' : isGM ? (g.in.length ? 'Under way' : 'Offered') : said === 'in' ? "You're in" : said === 'out' ? 'You passed' : g.shut ? 'Too late to join' : 'Offered');
    const cls = g.state === 'paid' ? 'ok' : g.state === 'failed' ? 'attention' : g.state === 'done' || g.late ? 'waiting' : said === 'in' || g.in.length ? 'fixer' : '';
    // Whoever haggled and the GM know how it went; for everyone else the pay is what the client offered. (Before 0.16.0 it was everyone's.)
    const his = g.haggle?.by === game.user.id, told = !!g.haggle && (!g.haggle.own || isGM || his), him = his ? 'You' : g.haggle ? playerName(g.haggle.by) : '', pot = gigPot(g);
    const h = told ? { won: g.haggle.won, text: `${him} haggled with ${g.opponent.label}: ${g.haggle.mine} against ${g.haggle.theirs}. ${!g.haggle.won ? 'No deal: the pay stays as it was.' : !g.haggle.own ? `Won: ${eb(g.pay)} each instead of ${eb(g.basePay)}.` : `Won: ${eb(g.extra)} extra a head${pot ? `, ${eb(pot)} in all` : ''}. Only ${his ? 'you and the GM know' : `${him} and the GMs know`}.`}` } : null;
    const split = told && g.extra && pot && ['open', 'done', 'paid'].includes(g.state) ? { ask: !!can.split, how: g.split?.how ?? null, all: eb(pot), each: eb(g.extra), some: can.split && mostEach(g) > 0,
      text: g.state === 'open' ? (his ? 'When the job is done, you say what happens to it.' : null) : g.split || g.over ? splitText(g, { me: his, who: him, eb }) : his ? `What happens to the extra ${eb(pot)}? If you say nothing, you keep it.` : `${him} hasn't said yet what happens to the extra ${eb(pot)}. Until then it all goes to ${him}.` } : null;
    const far = can.share ? unaware(g) : { crew: [], rest: [] }, others = isGM ? game.users.filter((u) => !u.isGM && (g.all || g.knows.has(u.id)) && !g.said.has(u.id)).map((u) => playerName(u.id)) : [], teller = g.told.get(game.user.id);
    return { id: g.id, done, said, calls: isGM ? !done && (g.state === 'done' || g.late) : (!!can.in && !said) || (!!can.split && !g.split), title: g.title, client: g.client, pitch: g.pitch, danger: DANGER[g.danger].label, hot: g.danger === 'dangerous', pay: eb(g.pay), label, cls, can, jump: this.jumpTo === `gig-${g.id}`,
      answer: g.state === 'open' ? when(g.acceptBy) : null, finish: g.state === 'open' ? when(g.finishBy) : null, late: g.late, in: g.in.map((u) => ({ who: u === game.user.id ? 'You' : playerName(u) })), out: isGM ? g.out.map((u) => ({ who: playerName(u) })) : [], quiet: others.map((who) => ({ who })), reach: isGM ? (g.all ? 'Everyone knows about it.' : `${[...g.knows].map(playerName).join(', ')} ${g.knows.size === 1 ? 'knows' : 'know'} about it.`) : teller ? `${playerName(teller)} told you about it.` : null,
      note: g.note, haggle: h, haggles: h ? [h] : [], split, tries: can.haggle ? [{ action: 'gigHaggle', id: g.id, who: g.opponent.label.replace(/^(An?|The) /, (x) => x.toLowerCase()), win: `${winText(g.danger, t?.rank ?? 0)}, a head`, lose: 'the pay stays as it was', rule: 'One try for this gig · no work hours · COOL + Trading + Operator Rank · you say who gets the extra when the job is done', button: 'Haggle', title: 'Ctrl-click to add LUCK or a modifier.' }] : [],
      tryIt: can.haggle ? { text: `Haggle · win ${winText(g.danger, t?.rank ?? 0)}`, title: `Roll against ${g.opponent.label} for more pay a head. Only you and the GM see how it goes, and when the job is done you say who gets it. Once for this gig, and it costs no work hours. Ctrl-click to add LUCK or a modifier.` } : null, priv: isGM ? gmNotes(g.id).map((n) => n.text) : [], img: g.img, tellCrew: far.crew.length > 0, tellOther: !far.crew.length && far.rest.length > 0,
      dangerTip: `How dangerous it is: ${DANGER[g.danger].label.toLowerCase()} work usually pays ${eb(DANGER[g.danger].pay)} each.`, tip: GIG_TIP[label] ?? '' };
  }

  /* ---------------- actions ---------------- */
  /** One way to run a GM's or player's click: once at a time, and whatever comes of it ends up in the status line. */
  async #do(work) { if (this.busy) return; this.busy = true; try { const said = await work(); if (typeof said === 'string') this.status = said; } catch (e) { this.status = e.message; } finally { this.busy = false; this.render(); } }
  static #goTo(ev, el) { this.tab = el.dataset.tab; this.status = ''; this.deckOpen = false; this.render(); }
  static #arrive(ev, el) { return this.#do(async () => { const o = this.#order(el.dataset.id); await gmArrive(el.dataset.id); return `${o?.line.name ?? 'It'} is here.`; }); }
  static #delay(ev, el) { return this.#do(async () => { const o = this.#order(el.dataset.id); if (!o) throw new Error('That order no longer exists.'); const d = await delayForm({ title: `Delay · ${o.line.name}`, eta: o.eta }); if (!d) return; await gmArrive(o.id, d.at, d.note); return `${o.line.name} now arrives ${etaText(d, world())}.`; }); }
  static #stop(ev, el) { return this.#do(async () => { const o = this.#order(el.dataset.id); if (!o) throw new Error('That order no longer exists.');
    const why = await DialogV2.prompt({ window: { title: `Stop · ${o.line.name}` }, classes: ['ros', 'rfx'], position: { width: 420 }, rejectClose: false, content: '<div class="ros-root ros-pad rfx-form"><p class="ros-note">It never arrives. Nothing is paid.</p><label>What the players hear about it<input type="text" name="why" maxlength="200" placeholder="Maelstrom hit the truck. It\'s gone." autocomplete="off" autofocus></label></div>', ok: { label: 'Stop it', class: 'rfx-go', callback: (_e, b) => b.form.elements.why.value.trim() } });
    if (why === null || why === undefined) return; await gmStop(o.id, why); return `${o.line.name} never arrives. Nothing was paid.`; }); }
  static #times() { return this.#do(() => timesForm()); }
  /** GM: a Fixer's search for a contact: now, later, someone else, or nobody. */
  static #meet(ev, el) { const { id, live: l, how } = el.dataset, live = l === 'true'; return this.#do(async () => {
    const s = this.#searches().find((x) => x.id === id && x.live === live); if (!s) throw new Error('That search is over.');
    if (how === 'now') { await gmMeet(id, live); return `${s.fixer} meets ${s.name} now.`; }
    if (how === 'none') { await gmNoMeet(id, live); return `Nobody wants to talk to ${s.fixer}. ${s.name} can still be found later.`; }
    if (how === 'later') { const p = pendingOf(contacts()).find((x) => x.id === id && x.live === live), d = await delayForm({ title: `Delay · ${s.name}`, eta: p?.eta, hint: 'They want to check you out first.' }); if (!d) return; await gmMeet(id, live, d.at, d.note); return `They now meet ${etaText(d, world())}.`; }
    const other = await DialogV2.prompt({ window: { title: 'Meet someone else' }, classes: ['ros', 'rfx'], position: { width: 380 }, rejectClose: false, content: `<div class="ros-root ros-pad rfx-form"><label>Who ${esc(s.fixer)} meets instead of ${esc(s.name)}<select name="who">${s.others.map((o) => `<option value="${o.id}">${esc(o.name)}</option>`).join('')}</select></label></div>`, ok: { label: 'They meet', class: 'rfx-go', callback: (_e, b) => b.form.elements.who.value } });
    if (!other) return; await gmMeetOther(id, live, other); return `${s.fixer} met ${merchantById(other)?.name}.`; }); }
  /* ---- gigs ---- */
  static #gigNew() { return this.#do(async () => { const g = await gigForm(); return g ? `${g.title} is out. ${g.to === 'all' ? 'Everyone' : plural(g.to.length, 'player')} can answer.` : undefined; }); }
  static #gigSay(ev, el) { return this.#do(async () => { const yes = el.dataset.action === 'gigIn', g = await answerGig(el.dataset.id, yes ? 'in' : 'out'); return yes ? `You're in for ${g.title}: ${eb(g.pay)}.` : `You pass on ${g.title}.`; }); }
  static #gigShare(ev, el) { return this.#do(async () => { const g = visibleGigs().find((x) => x.id === el.dataset.id); if (!g) throw new Error('That gig is gone.'); const to = await shareForm(g); return to ? `You told ${to.map(playerName).join(', ')} about ${g.title}.` : undefined; }); }
  static #gigHaggle(ev, el) { return this.#do(async () => (await haggleGig(el.dataset.id, { ask: !!(ev?.ctrlKey || ev?.metaKey) })) ?? 'No roll was made.'); }
  static #gigEdit(ev, el) { return this.#do(async () => { const g = visibleGigs().find((x) => x.id === el.dataset.id); if (!g) throw new Error('That gig is gone.'); return (await gigEditForm(g)) ? `${g.title}: the terms are changed, and they are told.` : undefined; }); }
  static #gigSet(ev, el) { const to = el.dataset.to; return this.#do(async () => { let note = ''; if (to === 'failed' || to === 'withdrawn') { note = await DialogV2.prompt({ window: { title: to === 'failed' ? 'It failed' : 'Call it off' }, classes: ['ros', 'rfx'], position: { width: 420 }, rejectClose: false, content: '<div class="ros-root ros-pad rfx-form"><label>What the players hear about it<input type="text" name="why" maxlength="300" autocomplete="off" autofocus></label></div>', ok: { label: to === 'failed' ? 'It failed' : 'Call it off', class: 'rfx-go', callback: (_e, b) => b.form.elements.why.value.trim() } }); if (note === null || note === undefined) return; }
    const g = await setGig(el.dataset.id, to, note); return { done: `${g.title} is closed. Now pay the crew.`, failed: `${g.title} is closed as failed.`, withdrawn: `${g.title} is called off.`, paid: `${g.title} is paid and closed.`, open: `${g.title} is on again.` }[to]; }); }
  /** GM: Crew Tools' own payout window, with this gig filled in. Nothing is paid until the GM applies it there. */
  static #gigPay(ev, el) { return this.#do(async () => { const g = visibleGigs().find((x) => x.id === el.dataset.id), fill = game.modules.get('raven-os-interface-core')?.api?.payout?.fill; if (!g) throw new Error('That gig is gone.'); if (!fill) throw new Error('Pay them in Crew Tools\' payout window, then press "Already paid".');
    expectPayout(g); await fillGigPayout(g, fill); const by = g.extra ? playerName(g.haggle.by) : null;
    return `${by ? `${splitText(g, { who: by, eb })} That is filled in. ` : ''}Check the payout and apply it. The gig closes by itself.`; }); }
  /** The Fixer says what happens to what he haggled out of the client. Until they are paid he can change his mind. */
  static #gigSplit(ev, el) { const how = el.dataset.how; return this.#do(async () => { const g = visibleGigs().find((x) => x.id === el.dataset.id); if (!g) throw new Error('That gig is gone.');
    const each = how === 'some' ? await someForm(g) : 0; if (each === null) return; const now = await splitGig(g.id, how, each); return splitText(now, { me: true, eb }); }); }
  /** GM: people who were there but never pressed "I'm in". */
  static #gigAdd(ev, el) { return this.#do(async () => { const g = visibleGigs().find((x) => x.id === el.dataset.id); if (!g) throw new Error('That gig is gone.'); const users = await addForm(g); if (!users) return; await addToGig(g.id, users); return `${users.map(playerName).join(', ')} ${users.length === 1 ? 'is' : 'are'} in for ${g.title}.`; }); }
  /** Finished orders: out of sight for this user, or back. Nothing is deleted. */
  static async #clearDone(ev, el) {
    const user = game.user, which = el.dataset.list, ids = visibleOrders().filter((o) => DONE.has(o.state) && (user.isGM || (which === 'desk' ? o.fixerUserId === user.id : o.customerUserId === user.id)) && !actionsFor(o, { userId: user.id, isGM: user.isGM }).includes('ack')).map((o) => o.id);
    try { this.unclear = false; await clearOrders(ids); this.#say('Cleared from your view. The records are kept.'); } catch (e) { this.#say(e.message); }
  }
  static async #showDone(ev, el) { this.unclear = el.dataset.on === 'true'; this.status = ''; this.render(); }
  static #newOrder() { this.tab = 'shop'; this.status = ''; this.deckOpen = false; this.backTo = true; this.render(); }
  static #foldAll(ev, el) { const on = el.dataset.on === 'true'; for (const m of merchants()) if (on) this.unfolded.add(m.id); else this.unfolded.delete(m.id); this.render(); }
  /* ---- a merchant's shelf by hand (GM) ---- */
  static async #stock(ev, el) {
    const { id, uuid, to } = el.dataset; if (!uuid) { this.stocking = this.stocking === id ? null : id; if (!this.stocking) this.unfolded.delete(id); return this.#say(''); }
    if (this.busy) return; this.busy = true;
    try { await setStock(id, uuid, to === 'usual' ? null : Number(to)); this.status = Number(to) === 0 ? 'Taken off the shelf, until you put it back.' : 'Changed. They restock to this every week, until you change it back.'; } catch (e) { this.status = e.message; } finally { this.busy = false; this.render(); }
  }
  static async #stockAdd(ev, el) {
    const box = el.closest('.rfx-restock'), field = box?.querySelector('[name="item"]'), text = field?.value.trim(), qty = Number(box?.querySelector('[name="qty"]').value), m = merchantById(el.dataset.id); if (!m) return this.#say('That merchant no longer exists.');
    const all = await stockChoices(m), low = text.toLowerCase(), dropped = field.dataset.text === text ? all.find((p) => p.uuid === field.dataset.uuid) : null, named = dropped ? [dropped] : all.filter((p) => `${p.name} (${eb(p.price)})`.toLowerCase() === low || p.name.toLowerCase() === low);
    if (!text || !named.length) return this.#say(text ? `Nothing called "${text}" that ${m.name} could sell. Pick one from the list.` : 'Type what to put on the shelf.');
    if (!Number.isSafeInteger(qty) || qty < 1 || qty > 99) return this.#say('1 to 99 of one item.');
    try { await setStock(m.id, named[0].uuid, qty); this.#say(`${m.name} now has ${qty} × ${named[0].name}. They restock to that every week.`); } catch (e) { this.#say(e.message); }
  }
  static async #stockReset(ev, el) { try { const m = await resetStock(el.dataset.id); this.#say(`${m.name} is back to the usual shelf.`); } catch (e) { this.#say(e.message); } }
  static #view(ev, el) { this.tab = el.dataset.tab; this.status = ''; this.hist = false; this.deckOpen = false; this.render(); }
  /* ---- Deck: the queue beside one selected deal ---- */
  static #deckPick(ev, el) { const id = el.dataset.id; if (this.panel && this.panel.id !== id) this.panel = null; this.sel = id; this.lost = false; this.deckOpen = true; this.status = ''; this.render(); }
  static #deckSeg(ev, el) { this.hist = el.dataset.on === 'true'; this.sel = null; this.lost = false; this.deckOpen = false; this.panel = null; this.status = ''; this.render(); }
  static #deckBack() { this.deckOpen = false; this.basketIn = false; this.backTo = true; this.render(); }
  /* ---- keeping an eye out (0.23.0): free, and nothing is locked in ---- */
  /** On a job. An NPC's offer he has not answered is taken with it: the client waits for him. */
  static #eye(ev, el) { return this.#do(async () => {
    const o = this.#order(el.dataset.id), can = o ? actionsFor(o, { userId: game.user.id }) : []; if (!o || !this.#mayWait(o) || !['take', 'handover', 'fulfil'].some((a) => can.includes(a))) throw new Error('That job has changed. Nothing was sent.');
    if (can.includes('take')) await append('take', o.id, {}, 0, `Accepted ${o.npc.name}'s offer for ${o.line.name} ×${o.line.qty}.`);
    await watchFor({ actorId: o.fixerActorId, item: o.line, orderId: o.id }); this.from.delete(o.id); return `You keep an eye out for ${o.line.name}. Nothing was spent.`; }); }
  /** On a job for several things: everything he picked it for, one watch each. Nothing is bought with this button. */
  static #eyeList(ev, el) { return this.#do(async () => {
    const id = el.dataset.id, o = this.#order(id), can = o ? actionsFor(o, { userId: game.user.id }) : []; if (!o || !this.#mayWatch(o) || !(can.includes('take') || canChoose(o))) throw new Error('That job has changed. Nothing was sent.');
    const D = this.#draft(o), parts = eyesOf(D); if (!parts.length || D.draft.length) throw new Error('Something changed a moment ago. Nothing was sent: look at it again.');
    if (can.includes('take')) { await append('take', id, {}, 0, `Accepted ${o.npc.name}'s offer for ${o.line.name}.`); for (let i = 0; i < 20 && this.#order(id)?.state !== STATE.ACCEPTED; i++) await new Promise((r) => { setTimeout(r, 100); }); }
    return `You keep an eye out for ${await this.#watchParts(id, parts)}. Nothing was spent.`; }); }
  async #watchParts(id, parts) { const said = []; for (const part of parts) { const o = this.#order(id), l = o && openLines(o).find((x) => x.id === part); if (!l) continue; await watchFor({ actorId: o.fixerActorId, item: l, orderId: id, part }); this.#unpick(id, part); this.itemOpen.delete(`${id}/${part}`); said.push(lineText(l)); } return said.join(', '); }
  static #eyeKeep(ev, el) { return this.#do(async () => { const w = eyeOf(el.dataset.id) ?? watches().find((x) => x.id === el.dataset.id); if (!w) throw new Error('That is not on your Watchlist any more.'); await keepWatching(w.id); if (w.part) this.#unpick(w.order, w.part); if (w.order) this.from.delete(w.order); return 'You go on watching. You hear when there is something new.'; }); }
  static #eyeStop(ev, el) { return this.#do(async () => { const w = eyeOf(el.dataset.id) ?? watches().find((x) => x.id === el.dataset.id); if (!w) throw new Error('That is not on your Watchlist any more.'); await stopWatching(w.id); if (w.part) this.#unpick(w.order, w.part); if (w.order) this.from.delete(w.order); this.deckOpen = !!w.order && this.tab !== 'watch'; return w.order ? `You stopped watching for ${w.item.name}. The job is still yours: choose where it comes from.` : el.dataset.got ? `${w.item.name} is off your Watchlist.` : `You stopped watching for ${w.item.name}.`; }); }
  static #watchPick(ev, el) { this.watchSel = el.dataset.id; this.deckOpen = true; this.status = ''; this.render(); }
  static #watchAdd(ev, el) { return this.#do(async () => { const p = cached().find((x) => x.uuid === el.dataset.uuid); if (!p) throw new Error('That is not in the catalogue any more.'); await watchFor({ actorId: this.actorId, item: p }); return `${p.name} is on your Watchlist. It is free, and only you see it.`; }); }
  /** To where it is: the job, the Shop, the stash or car, or his own sheet. Nothing is taken or bought by this. */
  static #watchGo(ev, el) { const { to, id } = el.dataset, w = watches().find((x) => x.id === id);
    if (to === 'list') { this.watchSel = watches(this.actorId).find((x) => !x.of && !x.order && x.item.uuid === id)?.id ?? null; this.tab = 'watch'; this.deckOpen = true; this.status = ''; return this.render(); }
    if (!w) return this.#say('That is not on your Watchlist any more.');
    if (to === 'job') { this.tab = 'desk'; this.jumpTo = w.order; this.status = ''; return this.render(); }
    if (to === 'shop') { Object.assign(this, { tab: 'shop', search: '', type: 'all', picked: w.item.uuid, qty: 1, routeId: null, status: '', deckOpen: true }); return this.render(); }
    const a = game.actors.get(to); if (!a?.isOwner) return this.#say('You can\'t open that place any more.'); a.sheet?.render(true); }
  static #gigPick(ev, el) { Object.assign(this.gigAt, { sel: el.dataset.id, lost: false }); this.deckOpen = true; this.status = ''; this.render(); }
  static #gigPart(ev, el) { Object.assign(this.gigAt, { part: el.dataset.on, sel: null, lost: false }); this.deckOpen = false; this.status = ''; this.render(); }
  /** Deck: back to that merchant's card on the phone's Contacts page. This window is at the Desk again, or the next click on Fixer would land on the shelf. */
  static async #toContacts(ev, el) { const who = personOf(el.dataset.id); this.shelfOf = null; this.tab = 'desk'; await this.render(); book()?.open?.(who); }
  /** One side of a Hand Off: this player's own. Money and goods move once every side has accepted. */
  static async #hand(ev, el) {
    const o = this.#target(el.dataset.id), type = el.dataset.action;
    if (!o || !actionsFor(o, { userId: game.user.id }).includes(type)) return this.#say('That Hand Off has changed. Nothing was sent.');
    if (this.busy) return; this.busy = true;
    const other = type === 'give' ? game.actors.get(o.customerActorId)?.name : game.actors.get(o.fixerActorId)?.name, last = handsLeft(o).length === 1;
    if (o.track) {
      try { const c = handover(o); // counted now, not when the window was drawn: an offer that is still on screen is no proof
        if (type === 'receive' && c.byHand) return await this.#gotIt(o);
        if (!c.ok && !c.byHand) { this.render(); throw new Error(`${BAD}. ${tellHandover(c, { me: type === 'give' ? 'fixer' : 'customer', fixer: other, buyer: o.npc?.name ?? other, sees: () => type === 'give' }).say}${type === 'receive' ? ' You have not paid.' : ''}`); }
        const w = whereIs(findOrder(o.id) ?? o);
        await appendNext(type, o.id, { attempt: o.attempt, where: w.at, ...(type === 'receive' ? { total: o.charge } : {}) }, type === 'give' ? `${o.line.name} is ready.` : `Pays ${eb(o.charge)} for ${isDrop(o) ? o.line.name : `${o.line.name} ×${o.line.qty}`}.`);
        this.#say(type === 'receive' ? `${eb(o.charge)} for ${o.line.name}. ${executorOnline() ? 'Done.' : 'It goes through when a GM is connected.'}` : o.npc ? `You meet ${o.npc.name}.` : `You told ${game.actors.get(o.customerActorId)?.name} it's ready.`);
      } catch (e) { this.#say(e.message); } finally { this.busy = false; } return;
    }
    try { await append(type, o.id, { attempt: o.attempt }, o.attempt, `Accepts the Hand Off of ${o.line.name} ×${o.line.qty}.`);
      this.sayFor = last ? null : o.id; this.#say(!last ? `You're ready. ${other} still has to accept.` : o.kept ? 'You are both ready. The GM is holding this one for now.' : executorOnline() ? 'You are both ready. It changes hands now.' : 'You are both ready. It changes hands when a GM is connected.');
    } catch (e) { this.#say(e.message); } finally { this.busy = false; }
  }
  /**
   * Nobody can find any of it any more. If it went from hand to hand at the table only he can know: he reads what and how much once more, and that is what he
   * says yes to (core/handover.js). The GM's browser counts again before it takes a eurobuck: should some of it turn up, his word is not enough.
   */
  async #gotIt(o0) {
    const o = o0 && this.#order(o0.id), gm = game.user.isGM, may = (x) => actionsFor(x, { userId: game.user.id, isGM: gm }), can = (x) => x && may(x).some((a) => (gm ? ['stand-customer', 'stand-got'] : ['receive', 'got']).includes(a)) && handover(x).byHand; if (!can(o)) { this.#say('That has changed. Look once more. Nothing was sent.'); return; }
    const t = handText(o), it = t.n > 1 ? `all ${t.n} items` : 'it', name = (id) => esc((game.actors.get(id)?.name ?? 'Someone').split(' ')[0]), buyer = name(o.customerActorId), who = gm ? `${buyer} has` : 'You have', due = eb(o.charge);
    if (!(await DialogV2.confirm({ window: { title: gm ? 'Did they get it by hand?' : 'Did you get it by hand?' }, classes: ['ros'], position: { width: 420 }, rejectClose: false, yes: { label: gm ? `${buyer} has ${it} · Pay ${due}` : `I received ${it} by hand · Pay ${due}` }, no: { label: 'No, not yet', default: true },
      content: `<div class="ros-root ros-pad"><p>None of this can be found any more. Only say yes if ${name(o.fixerActorId)} handed all of it over at the table:</p><ul>${t.goods.map((g) => `<li>${esc(g)}</li>`).join('')}</ul><p>${who} all of that, and ${gm ? `${buyer} pays` : 'you pay'} <b>${due}</b>. ${isDrop(o) ? 'Nothing is taken from a sheet for this delivery.' : 'Nothing more is handed over after this.'}</p></div>` }))) return;
    const now = this.#order(o.id); if (!can(now) || now.charge !== o.charge) { this.#say('That has changed. Look once more. Nothing was sent.'); return; }
    if (gm) await gmStand(o.id, 'customer', { byHand: true }); else await appendNext('receive', o.id, { attempt: now.attempt, where: 'none', total: now.charge, got: gotOf(now) }, `Has ${t.goods.join(', ')} from hand to hand. Pays ${due}.`);
    this.#say(gm ? 'Written down. The deal goes on.' : executorOnline() ? `You have it. ${due} paid.` : `You said that you have it. ${due} goes through when a GM is connected.`);
  }
  static #byHand(ev, el) { return this.#do(() => this.#gotIt(this.#target(el.dataset.id))); }
  /* ---- the deal track ---- */
  #may(el, what) { const o = ['undo', 'deliver', 'takeback', 'inparts', 'cut', 'unlock'].includes(what) ? this.#order(el.dataset.id) : this.#target(el.dataset.id); if (!o || !actionsFor(o, { userId: game.user.id, isGM: game.user.isGM }).includes(what)) throw new Error('That deal has changed. Nothing was sent.'); return o; }
  /** The Fixer pays the dealer: exactly what the button said. */
  static #buy(ev, el) { return this.#do(async () => {
    const o0 = this.#may(el, 'buy'), one = o0.of ? this.#freeFor(o0) : null, o = o0.of ? { ...o0, extraPart: one ?? o0.extraPart } : o0, deal = o.of ? (one ? 'extra' : 'off') : this.extra.has(o.id) && extraOpen(o) ? 'extra' : 'off', total = dealerPrice(o, deal), has = Number(game.actors.get(o.fixerActorId)?.system?.wealth?.value) || 0;
    if (deal === 'extra') { this.market.orders = allOrders(); const shut = this.#extraShut(o); if (shut) throw new Error(shut); }
    if (has < total) throw new Error(`That is ${eb(total)}, and you have ${eb(has)}. Get the money or walk away.`);
    await appendNext('buy', o.id, { attempt: o.attempt, total, deal, ...(one ? { extra: one } : {}) }, `Pays the dealer ${eb(total)} for ${o.of ? goodsText(o.lines) : `${o.line.name} ×${o.line.qty}`}.`); return `You put ${eb(total)} on the table. ${executorOnline() ? '' : 'It goes on when a GM is connected.'}`.trim(); }); }
  static #walk(ev, el) { return this.#do(async () => {
    const o = this.#may(el, 'walk'), has = !!o.steps.stock, who = o.npc ? o.npc.name : game.actors.get(o.customerActorId)?.name, back = o.source?.kind === 'own';
    if (!(await DialogV2.confirm({ window: { title: isList(o) && !has ? 'Drop the job?' : has ? 'Keep it yourself?' : 'Walk away?' }, classes: ['ros'], rejectClose: false, content: `<div class="ros-root ros-pad"><p>${o.jobId ? `${esc(who)} gets nothing now and pays nothing for this. You keep the goods for the job and can bring them again.` : o.parts ? `What ${esc(who)} has got and paid for stays as it is. ${o.buys.some((b) => b.steps.stock) ? 'What you still have is yours, and your own things go back where they were. ' : ''}What you have not paid for is off, and your hours stay spent.` : o.of ? `You leave without the ${esc(goodsText(o.lines))}. The hours for it stay spent. The job goes on: you can look for it somewhere else.` : isList(o) ? `${esc(who)} gets nothing and pays nothing. ${o.buys.some((b) => b.steps.stock) ? 'What you have bought is yours, and your own things go back where they were. ' : ''}What you have not paid for is off, and your hours stay spent.` : has ? `${esc(who)} gets nothing and pays nothing. The ${esc(o.line.name)} ${back ? 'goes back where it was' : 'is yours'}.` : `You leave without the ${esc(o.line.name)}. Your hours stay spent and ${esc(who)} pays nothing.`}</p></div>` }))) return;
    this.#may(el, 'walk'); await appendNext('walk', o.id, { attempt: o.attempt }, has ? 'Keeps the goods.' : 'Walks away from the dealer.'); if (o.jobId) return 'You leave with the goods. They stay with the job.'; if (o.of) return 'You walked away. Choose where else to get it.'; if (isList(o)) return 'You dropped the job.'; return has ? (back ? `The ${o.line.name} goes back where it was.` : `The ${o.line.name} is yours now.`) : 'You walked away.'; }); }
  /** Ending it together: ask, agree, refuse, or take it back. */
  static #out(ev, el) { const say = { outAsk: 'yes', outYes: 'yes', outNo: 'no', outBack: 'back' }[el.dataset.action], what = { outAsk: 'out-ask', outYes: 'out-yes', outNo: 'out-no', outBack: 'out-back' }[el.dataset.action];
    return this.#do(async () => { const o = this.#may(el, what), side = o.fixerUserId === game.user.id ? 'fixer' : 'customer', other = game.actors.get(side === 'fixer' ? o.customerActorId : o.fixerActorId)?.name;
      if (say === 'yes') { const text = o.parts && o.drops.length ? `What was handed over and paid stays as it is. The rest of the job is off${side === 'fixer' ? ', and what you still have is yours' : ''}.` : side === 'customer' ? `You pay nothing. ${esc(other)}'s hours${o.steps.buy ? ' and money' : ''} are spent.` : `${isList(o) ? [boughtOf(o).some((b) => b.steps.stock) ? 'What you bought stays yours.' : boughtOf(o).length ? '' : 'You did not buy anything yet.', o.buys.some((b) => b.claim && b.source?.kind === 'own') ? 'Your own things go back where they were.' : ''].filter(Boolean).join(' ') : o.source?.kind === 'own' ? 'Your own things go back where they were.' : o.steps.buy ? `What you bought stays yours.` : 'You did not buy anything yet.'} Your hours stay spent.`;
        if (!(await DialogV2.confirm({ window: { title: 'End this deal?' }, classes: ['ros'], rejectClose: false, content: `<div class="ros-root ros-pad"><p>${text}${what === 'out-ask' ? ` ${esc(other)} has to agree.` : ''}</p></div>` }))) return; this.#may(el, what); }
      await appendNext('out', o.id, { say, side }, `${say === 'yes' ? 'Wants to end' : say === 'no' ? 'Does not want to end' : 'Goes on with'} the deal.`); return what === 'out-ask' ? `${other} has to agree.` : say === 'yes' ? 'The deal is off.' : "The deal's on."; }); }
  static #asks(ev, el) { return this.#do(async () => { const o = this.#may(el, 'asks');
    const d = await DialogV2.prompt({ window: { title: `The dealer's price · ${o.line.name}` }, classes: ['ros', 'rfx'], position: { width: 420 }, rejectClose: false, content: `<div class="ros-root ros-pad rfx-form"><p class="ros-note">Market price: <b>${eb(o.track.list)}</b> for ${o.of ? esc(goodsText(o.lines)) : o.line.qty}. ${esc(game.actors.get(o.fixerActorId)?.name)} pays this himself.${o.of ? '' : ` ${o.npc ? esc(o.npc.name) : 'The buyer'} has agreed to ${eb(o.charge)}.`}</p><label>They want (eb)<input type="number" name="total" min="0" step="1" value="${asking(o)}" autofocus></label><label>What the dealer says about it<input type="text" name="note" maxlength="200" placeholder="${esc(dealerLine(o))}" value="${esc(o.ask?.note ?? '')}" autocomplete="off"></label></div>`, ok: { label: "That's the price", class: 'rfx-go', callback: (_e, b) => ({ total: b.form.elements.total.value.trim() === '' ? NaN : Number(b.form.elements.total.value), note: b.form.elements.note.value }) } });
    if (!d) return; await gmAsk(o.id, d.total, d.note); return `The dealer wants ${eb(d.total)} now.`; }); }
  /** GM, as the client: not for the delivery (one click), or any amount below what is asked. */
  static #bid(ev, el) { const what = el.dataset.what; return this.#do(async () => { const o = this.#may(el, 'bid'), name = o.npc.name, first = (game.actors.get(o.fixerActorId)?.name ?? 'The Fixer').split(' ')[0], part = payParts(o); let d = { total: o.charge - part.fee, note: '' };
    if (what !== 'fee') d = await DialogV2.prompt({ window: { title: `${name} pays less · ${o.line.name}` }, classes: ['ros', 'rfx'], position: { width: 420 }, rejectClose: false,
      content: `<div class="ros-root ros-pad rfx-form"><p class="ros-note">${esc(first)} asks <b>${eb(o.charge)}</b>: ${eb(part.goods)} for the goods${part.bonus ? `, ${eb(part.bonus)} bonus` : ''}${part.fee ? ` and ${eb(part.fee)} for the delivery` : ''}. ${esc(first)} can take your offer, or keep the goods.</p><label>${esc(name)} pays (eb)<input type="number" name="total" min="0" max="${o.charge - 1}" step="1" value="${o.bid?.total ?? o.charge - part.fee - (part.fee ? 0 : 1)}" autofocus></label><label>What ${esc(name)} says (optional)<input type="text" name="note" maxlength="200" placeholder="You want money for a cab ride?" autocomplete="off"></label></div>`,
      ok: { label: 'Take it or leave it', class: 'rfx-go', callback: (_e, b) => ({ total: b.form.elements.total.value.trim() === '' ? NaN : Number(b.form.elements.total.value), note: b.form.elements.note.value }) } });
    if (!d || typeof d !== 'object') return; await gmBid(o.id, d.total, d.note); return `${name} offers ${eb(d.total)}. ${first} takes it or keeps the goods.`; }); }
  /** GM: the client's answer when the Fixer asks for more. */
  static #answer(ev, el) { const yes = el.dataset.go === 'yes'; return this.#do(async () => { const o = this.#may(el, 'answer'), asked = eb(o.pending.total), old = eb(o.pending.original); await gmAnswer(o.id, yes); return yes ? `${o.npc.name} pays ${asked}.` : `${o.npc.name} says no. It stays ${old}.`; }); }
  /** The Fixer takes what the client offers. */
  static #fine(ev, el) { return this.#do(async () => { const o = this.#may(el, 'fine'); await appendNext('fine', o.id, { attempt: o.attempt, total: o.bid.total }, `Takes ${eb(o.bid.total)} from ${o.npc.name} instead of ${eb(o.charge)}.`); return `You take ${eb(o.bid.total)} from ${o.npc.name}. ${executorOnline() ? '' : 'It changes hands when a GM is connected.'}`.trim(); }); }
  /** The Fixer's own price for bringing goods to a client. */
  static #rate(ev, el) { return this.#do(async () => { const actor = game.actors.get(el.dataset.id), now = deliveryRate(actor);
    const d = await DialogV2.prompt({ window: { title: 'Your delivery rate', icon: 'fas fa-truck-fast' }, classes: ['ros', 'rfx'], position: { width: 420 }, rejectClose: false,
      content: `<div class="ros-root ros-pad rfx-form"><p class="ros-note">What an NPC client pays on top when you bring it to them. Not when they collect, and never for your crew. Your GM can haggle or refuse on the spot.</p><div class="rfx-two"><label>You charge<select name="kind">${[['none', 'Nothing extra'], ['flat', 'A fixed amount (eb)'], ['pct', '% of what they pay']].map(([k, t]) => `<option value="${k}" ${now.kind === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label><label data-n ${now.kind === 'none' ? 'hidden' : ''}>How much<input type="number" name="n" min="1" step="1" value="${now.n || 10}"></label></div></div>`,
      render: (_ev, dialog) => { const root = dialog.element ?? dialog, sel = root.querySelector('[name="kind"]'), box = root.querySelector('[data-n]'); sel.addEventListener('change', () => { box.hidden = sel.value === 'none'; }); },
      ok: { label: "That's my rate", class: 'rfx-go', callback: (_e, b) => ({ kind: b.form.elements.kind.value, n: Number(b.form.elements.n.value) }) } });
    if (!d) return; const r = await setDeliveryRate(actor.id, d); return r.kind === 'none' ? 'You charge nothing extra for a delivery.' : `You charge ${rateText(r, eb)} for a delivery from now on.`; }); }
  static #dealer(ev, el) { const on = el.dataset.action === 'dealer'; return this.#do(async () => { await gmDealer(el.dataset.id, on); return on ? 'You play the dealer. Once the money is down, it waits for you.' : 'The dealer runs by himself.'; }); }
  /** GM as the dealer or the client. Everything but handing it over asks for a line first. */
  static #move(ev, el) { const go = el.dataset.go; return this.#do(async () => { let note = '';
    if (go !== 'hand') { const bad = !!this.#target(el.dataset.id)?.trouble, [title, hint, ok, what] = { say: ['Say something', 'You alone?', 'Say it', 'What the Fixer hears'], shit: ['Start shit', "That's not what we agreed on.", 'Here we go', 'What sets it off (the Fixer sees this; you can leave it empty)'],
      rob: ['They got away with it', 'Two of them, one with a shotgun.', "That's how it ended", null], take: ['The Fixer took it without paying', 'He never saw the shotgun.', "That's how it ended", null], gone: ['The goods are gone', 'In the canal, with the car.', "That's how it ended", null], off: bad ? ['No deal', 'Everyone walked away.', "That's how it ended", null] : ['Call it off', 'Too many eyes here. Forget it.', 'Call it off', null] }[go];
      note = await DialogV2.prompt({ window: { title }, classes: ['ros', 'rfx'], position: { width: 420 }, rejectClose: false, content: `<div class="ros-root ros-pad rfx-form"><label>${what ?? 'What happened, in a line (the Fixer sees this; you can leave it empty)'}<input type="text" name="note" maxlength="300" placeholder="${esc(hint)}" autocomplete="off" autofocus></label></div>`, ok: { label: ok, class: 'rfx-go', callback: (_e, b) => b.form.elements.note.value.trim() } }); if (note === null || note === undefined) return; }
    await gmMove(el.dataset.id, go, note); return { say: 'Said.', shit: "It's going sideways. Play it out, then say here how it ended.", hand: 'You hand it over.', rob: 'They got away with it.', take: 'The Fixer has the goods and kept the money.', gone: 'The goods are gone.', off: 'No deal.' }[go]; }); }
  /** GM: the emergency button. Shows exactly what changes first. */
  static #undo(ev, el) { return this.#do(async () => { const o = this.#may(el, 'undo'), v = assessOrder(o.id), who = (id) => game.actors.get(id)?.name ?? 'someone who no longer exists';
    if (v.refund.blocked.length) throw new Error(v.refund.blocked.join(' '));
    const home = isDrop(o) ? who(o.fixerActorId).split(' ')[0] : null, rows = added(v.refund.adjust).map((x) => (x.recall ? `<li>${x.gift || !x.actorId || x.actorId === o.fixerActorId ? `${esc(home)} has ${x.amount} × ${esc(x.name)} again` : `${esc(who(x.actorId))} gives ${x.amount} × ${esc(x.name)} back to ${esc(home)}`}</li>` : x.back ? `<li>${esc(backText(x))}</li>` : `<li>${esc(who(x.actorId))} ${x.kind === 'eb' ? `${x.amount > 0 ? '+' : '−'}${eb(Math.abs(x.amount))}` : x.kind === 'goods' ? `loses ${x.amount} × ${esc(x.name)}` : `gets ${x.amount}h back`}</li>`)), third = [...new Set(v.refund.adjust.filter((x) => x.third && !x.stays).map((x) => x.from ?? who(x.actorId)))], list = (l) => (l.length < 2 ? l[0] : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`), lost = o.steps.stock && !isList(o) && !isDrop(o) && !v.refund.adjust.some((x) => x.kind === 'goods') && !(o.npc && o.steps.wallet); // a client who has it is not on any sheet
    if (!(await DialogV2.confirm({ window: { title: isDrop(o) ? `Undo this delivery · ${goodsText(o.lines)}` : o.of ? `Undo this purchase · ${goodsText(o.lines)}` : `Undo everything · ${o.line.name}` }, classes: ['ros', 'rfx'], position: { width: 440 }, rejectClose: false, yes: { label: third.length ? `Undo, and take it from ${list(third)}` : isDrop(o) ? 'Undo this delivery' : o.of ? 'Undo this purchase' : 'Undo everything' }, no: { label: 'Leave it' }, content: `<div class="ros-root ros-pad"><p>${isDrop(o) ? 'As if this delivery never happened. The rest of the job stays as it is, and these things can be brought again:' : o.of ? 'As if this purchase never happened. The rest of the job stays as it is, and these things have to be found again:' : 'As if this deal never happened:'}</p><ul class="rfx-undo">${rows.join('') || '<li>Nothing has moved yet.</li>'}</ul>${third.length ? `<p class="ros-note warn"><b>${esc(list(third))} ${third.length > 1 ? 'have' : 'has'} no part in this deal.</b> This takes the goods from there all the same, and whatever was given for them does not come back by itself. To leave them where they are, choose “Leave it” and settle it at the table.</p>` : ''}${lost ? '<p class="ros-note">The goods can no longer be found (used, sold or stacked). Take those back by hand.</p>' : ''}</div>` }))) return;
    await gmUndo(o.id, v.refund.adjust); return isDrop(o) ? 'The delivery is being taken back.' : o.of ? 'The purchase is being taken back.' : 'The deal is being taken back.'; }); }
  static async #stand(ev, el) { try { await gmStand(el.dataset.id, el.dataset.side); this.#say('Accepted.'); } catch (e) { this.#say(e.message); } }
  static async #keep(ev, el) { const on = el.dataset.action === 'keep'; try { await gmKeep(el.dataset.id, on); this.#say(on ? 'You are holding this deal. Nothing changes hands until you let it go on.' : 'It goes on as soon as both sides have accepted.'); } catch (e) { this.#say(e.message); } }
  static async #callOffGo(ev, el) {
    const p = this.panel, keepHours = el.dataset.keep === 'true', o = p && this.#order(p.id); if (!o || this.busy) return; this.busy = true;
    try { await gmCallOff(o.id, { keepHours }); this.panel = null; this.status = `Called off: ${o.line.name}. Nothing was paid${keepHours ? ', and the hours stay spent' : ''}.`; } catch (e) { this.status = e.message; } finally { this.busy = false; this.render(); }
  }
  static #pick(ev, el) { this.picked = el.dataset.uuid; this.qty = 1; this.routeId = null; this.basketIn = false; if (deckOn()) { this.deckOpen = true; this.status = ''; } this.render(); }
  /** Deck: from a contact's shelf to the same thing in the Shop, as the character whose contact it is. */
  static #shopFor(ev, el) { const f = myFixers(game.user)[0]; if (f && charactersOf(game.user).some((a) => a.id === f.actorId)) this.actorId = f.actorId; Object.assign(this, { tab: 'shop', search: '', type: 'all', picked: el.dataset.uuid, qty: 1, routeId: null, status: '', deckOpen: true }); this.render(); }
  static #qty(ev, el) { this.qty = Math.max(1, Math.min(99, this.qty + Number(el.dataset.d))); this.render(); }
  static #route(ev, el) { this.routeId = el.dataset.route; this.render(); }
  static async #openItem(ev, el) { (await fromUuid(el.dataset.uuid))?.sheet?.render(true); }

  /** The one click: authorizes exactly this item and quantity, up to the total shown. Moves nothing. */
  static async #request() {
    if (this.busy) return;
    const row = this._rows?.find((r) => r.uuid === this.picked), actor = game.actors.get(this.actorId);
    const offer = row?.av.offers.find((o) => o.routeId === this.routeId);
    if (!row || !offer || !actor) return;
    if (!identity(game.user.id, actor.id).ok) return this.#say(`You can't trade as ${actor.name} any more. Nothing was sent.`);
    const fixer = offer.fixerActorId ? fixersFor(game.user.id, actor.id).find((f) => f.actorId === offer.fixerActorId) : null;
    if (offer.fixerActorId && !fixer) return this.#say('That Fixer is no longer available to you.');
    const unit = purchaseUnit(row.p), total = lineTotal(offer.unitPrice, this.qty), orderId = foundry.utils.randomID(16);
    const who = fixer ? `from ${fixer.name}` : 'retail';
    this.busy = true;
    try {
      if (this.partsOk && fixer && deckOn() && this.qty > 1 && fixer.actorId !== actor.id && !noLists([actor.id, fixer.actorId])) { const r = await postList({ actorId: actor.id, fixerActorId: fixer.actorId, items: [{ uuid: row.p.uuid, qty: this.qty }], parts: true }); this.partsOk = false; this.tab = 'orders'; this.jumpTo = this.fromShop = r.orderId; this.status = `Asked ${fixer.name} for ${this.qty} × ${row.p.name}, up to ${eb(r.total)}, in parts. You pay for each delivery when you get it.`; return; }
      await append('request', orderId, { customerActorId: actor.id, fixerActorId: fixer?.actorId ?? null, fixerUserId: fixer?.fixerUserId ?? null, routeId: offer.routeId,
        line: { uuid: row.p.uuid, name: row.p.name, img: row.p.img, type: row.p.type, unitPrice: offer.unitPrice, qty: this.qty, unitSize: unit.size }, total, delivery: { kind: 'inventory' }, live: liveAllowed([actor.id, fixer?.actorId]) },
      0, `${actor.name} requests ${row.p.name} ×${this.qty} ${who}, up to ${eb(total)} all in.`);
      this.tab = 'orders';
      if (deckOn()) this.jumpTo = this.fromShop = orderId; // Deck: the order just placed is the one in view, not whatever was first in the list
      this.status = fixer ? `Asked ${fixer.name} for ${row.p.name} at up to ${eb(total)}. You pay nothing until you click Pay yourself.` : `Ordered ${row.p.name} for ${eb(total)}. ${executorOnline() ? this.#leadLine(offer.unitPrice) || 'It arrives right away.' : 'It goes on when a GM is connected.'}`;
    } catch (e) { this.status = e.message; } finally { this.busy = false; this.render(); }
  }

  static async #customer(ev, el) {
    const o = this.#order(el.dataset.id), type = el.dataset.action;
    if (!o || !actionsFor(o, { userId: game.user.id }).includes(type)) return this.#say('That order has changed. Nothing was sent.');
    try {
      if (type === 'cancel') { await append('cancel', o.id, {}, 0, `Cancelled ${o.line.name}.`); return this.#say(`Cancelled ${o.line.name}. Nothing was charged.`); }
      const rev = o.pending.rev;
      await append(type, o.id, { rev, total: o.pending.total }, rev, `${type === 'accept' ? 'Accepted' : 'Declined'} the revised offer of ${eb(o.pending.total)} for ${o.line.name}.`);
      this.#say(type === 'accept' ? `Accepted ${eb(o.pending.total)} for ${o.line.name}.` : `Declined. Nothing was charged.`);
    } catch (e) { this.#say(e.message); }
  }

  /** The Fixer's one click: fulfil on the approved terms. */
  static async #fulfil(ev, el) {
    const o = this.#order(el.dataset.id);
    if (!o || isList(o) || !actionsFor(o, { userId: game.user.id }).includes('fulfil')) return this.#say('That order has changed. Nothing was sent.');
    await this.#sendFulfil(o, o.authorizedTotal);
  }
  async #sendFulfil(o, total) {
    if (this.busy) return; // a second click while the first is on its way does nothing
    const source = await this.#sending(o); if (!source || this.busy) return;
    this.busy = true;
    try {
      await append('fulfil', o.id, { total, rev: fulfilRev(o), deal: this.extra.has(o.id) ? 'extra' : 'off', hours: this.#hoursFor(o), source }, fulfilRev(o), `Fulfilled ${o.line.name} ×${o.line.qty} at ${eb(total)}.`);
      this.#say(source.kind === 'own' ? `${o.line.name} is set aside for ${game.actors.get(o.customerActorId)?.name}. ${executorOnline() ? '' : 'It goes on when a GM is connected.'}`.trim() : `${onTrack(o) ? 'Sourcing' : 'Fulfilled'} ${o.line.name} for ${game.actors.get(o.customerActorId)?.name} at ${eb(total)}. ${this.#leadLine(o.line.unitPrice, source.kind) ? `${this.#leadLine(o.line.unitPrice, source.kind)}${executorOnline() ? '' : ' The clock starts when a GM is connected.'}` : !o.live || setting('handOff') === false ? (executorOnline() ? 'Settling now.' : 'It settles when a GM is connected.') : o.track || onTrack(o) ? (executorOnline() ? 'You are on it.' : 'It goes on when a GM is connected.') : executorOnline() ? 'Next: you both accept the Hand Off.' : 'It goes on when a GM is connected; then you both accept the Hand Off.'}`);
    } catch (e) { this.#say(e.message); } finally { this.busy = false; }
  }

  /**
   * The source to send with a job: what the window shows, checked against the orders and items as they are this moment. null (and says so) if
   * it is gone. Taking something out of a place others use is asked once; `first` keeps that yes for the send that follows it.
   */
  async #sending(o, first = false) {
    /** What he looks at, if it still holds. Anything else stops here: a click never sends another source than the one on the card. */
    const same = () => { this.market.orders = allOrders(); const now = this.#chosen(o), off = this.#unready(o), was = this.shown.get(o.id);
      if (now && !off && (!was || was.key === now.key)) return now;
      this.#say(was?.name && was.key !== now?.key ? `${was.name} can't supply this any more. Nothing was sent: check where to get it.` : `Nothing was sent. ${off ?? 'What you picked is gone or has changed. Look again where it comes from.'}`); return null; };
    let pick = same(); if (!pick) return null;
    if (pick.kind === 'own' && pick.shared && this.sure !== pick.key) { const place = game.actors.get(pick.from)?.name ?? 'This place';
      if (!(await DialogV2.confirm({ window: { title: `Take it from ${place}?` }, classes: ['ros'], rejectClose: false, content: `<div class="ros-root ros-pad"><p>${esc(place)} is shared with others. This leaves it: <b>${esc(ownText(pick.items, o.line.name))}</b>. The money comes to you.</p></div>` }))) return null;
      const agreed = pick.key; pick = same(); if (!pick) return null; if (pick.key !== agreed) { this.#say('Nothing was sent. What you picked changed while you were asked. Look again.'); return null; } }
    this.sure = first ? pick.key : null; this.from.set(o.id, pick.key); // the send that follows this one is for the same thing, or for nothing
    if (pick.kind !== 'own') return { kind: pick.kind, merchantId: pick.merchantId, week: pick.week };
    return { kind: 'own', from: pick.from, items: pick.items.map(({ id, n, sig, name, parts }) => ({ id, n, sig, name, parts })) };
  }

  /** One Haggle: RED's own roll, recorded, then shown. Its half hour is spent whatever comes of it. */
  static async #haggle(ev, el) {
    const id = el.dataset.id, side = el.dataset.side, ask = () => { const o = this.#order(id), can = o ? actionsFor(o, { userId: game.user.id }) : []; return can.includes(`haggle-${side}`) || (side === 'buy' && can.includes('haggle-more') && !triedWith(o, supplierOf(this.#picked(o).source))) ? o : null; };
    const o = ask(), actor = o ? game.actors.get(o.fixerActorId) : null;
    if (!o || !actor) return this.#say('That order has changed. Nothing was rolled.');
    if (this.busy) return;
    const cost = DEFAULT_ACTIVITIES.haggle, t = downtimeStatus(actor);
    if (o.live && t.kind !== 'off' && !(t.kind === 'ok' && spendHours(t, cost).ok)) return this.#say(`A Haggle takes ${cost} work hours, and ${actor.name} doesn't have them.`);
    this.busy = true;
    try {
      const at = side === 'buy' ? (o.track ? { merchantId: o.source?.merchantId ?? null, key: null } : this.#chosen(o)) : null;
      const opponent = side === 'buy' ? supplierOpponent(at.merchantId ? merchantById(at.merchantId) : null) : { label: o.npc.name, base: o.npc.opponent?.base ?? 10 };
      if (side === 'buy' && !opponent.merchantId && onTrack(o)) opponent.label = 'Dealer';
      const r = await rollHaggle(actor, opponent, { ask: !!(ev?.ctrlKey || ev?.metaKey) }); // straight away; Ctrl opens RED's dialog for LUCK
      if (!r) return this.#say('No roll was made. Nothing was spent.');
      if (!ask()) return this.#say('That order changed while you were rolling. The roll does not count and nothing was spent.');
      await append('haggle', o.id, { side, mine: r.mine, theirs: r.theirs, rank: r.rank, opponent: opponent.label, ...(side === 'buy' ? { merchantId: opponent.merchantId ?? null, ...coversOf(o) } : { onOffer: true }), hours: cost }, side === 'sale' ? 0 : `buy:${opponent.merchantId ?? 'open'}`, `Haggled with ${opponent.label}: ${r.mine} against ${r.theirs}.`);
      if (at?.key) this.from.set(id, at.key); // still buying where he haggled, until he says otherwise
      const now = this.#order(id), can = Object.fromEntries(actionsFor(now, { userId: game.user.id }).map((a) => [a, true]));
      const line = this.#haggleView(now, can, false).lines.at(side === 'sale' ? 0 : -1);
      this.#say(line.text); await r.show(line.text);
    } catch (e) { this.#say(e.message); } finally { this.busy = false; }
  }
  /** NPC offer: agree to the terms. Nothing is bought, spent or paid yet. */
  static async #take(ev, el) {
    const o = this.#order(el.dataset.id);
    if (!o || !actionsFor(o, { userId: game.user.id }).includes('take')) return this.#say('That offer has changed. Nothing was sent.');
    if (this.busy) return; this.busy = true;
    try { await append('take', o.id, {}, 0, `Accepted ${o.npc.name}'s offer for ${o.line.name} ×${o.line.qty}.`); this.#say(`You took ${o.npc.name}'s job. Nothing has moved yet: source the goods when you're ready.`); } catch (e) { this.#say(e.message); } finally { this.busy = false; }
  }
  /** NPC offer: buy the goods and hand them over, in the way chosen. This is the click that spends. */
  static async #handover(ev, el) {
    const o = this.#order(el.dataset.id), handoff = el.dataset.handoff;
    if (!o || isList(o) || !actionsFor(o, { userId: game.user.id }).includes('handover') || !handoffsOf(o.npc).includes(handoff)) return this.#say('That job has changed. Nothing was sent.');
    if (this.busy) return; const source = await this.#sending(o); if (!source || this.busy) return;
    const delivery = handoff === 'delivery', met = this.met.has(o.id) && o.npc.bonus > 0, rate = delivery ? this.#rateFor(o) : null, total = npcTotal(o, handoff, met, delivery ? feeFor(o, rate) : 0);
    if (Number(el.dataset.total) >= 0 && Number(el.dataset.total) !== total) return this.#say('The price changed a moment ago. Look again before you send it.');
    this.busy = true;
    try {
      await append('fulfil', o.id, { total, rev: fulfilRev(o), handoff, met, ...(rate ? { rate } : {}), deal: this.extra.has(o.id) ? 'extra' : 'off', hours: this.#hoursFor(o, delivery), source }, fulfilRev(o), `${delivery ? 'Delivers' : 'Hands over'} ${o.line.name} ×${o.line.qty} to ${o.npc.name} for ${eb(total)}.`);
      this.#say(`${o.line.name} ×${o.line.qty} for ${o.npc.name}: ${eb(total)}. ${onTrack(o) ? (executorOnline() ? 'You are on it.' : 'It goes on when a GM is connected.') : executorOnline() ? 'Settling now.' : 'It settles when a GM is connected.'}`);
    } catch (e) { this.#say(e.message); } finally { this.busy = false; }
  }
  /**
   * The end of the Negotiation: the terms as the card shows them are sent and the sourcing starts. This is the click
   * that spends. On an NPC's job it also says yes to it first, if that was not done yet.
   */
  static async #lock(ev, el) {
    const id = el.dataset.id, o = this.#order(id), may = (a) => { const now = this.#order(id); return !!now && actionsFor(now, { userId: game.user.id }).includes(a); };
    if (!o) return this.#say('That job has changed. Nothing was sent.');
    if (!o.npc) return FixerApp.#fulfil.call(this, ev, el);
    // Checked before he says yes: a card that is out of date takes nothing and sends nothing.
    const handoff = el.dataset.handoff, shown = Number(el.dataset.total);
    if (!handoffsOf(o.npc).includes(handoff) || !(may('take') || may('handover'))) return this.#say('That job has changed. Nothing was sent.');
    if (shown >= 0 && shown !== npcTotal(o, handoff, this.met.has(o.id) && o.npc.bonus > 0, handoff === 'delivery' ? feeFor(o, this.#rateFor(o)) : 0)) return this.#say('The price changed a moment ago. Look again before you lock it in.');
    if (!(await this.#sending(o, true))) return;
    if (may('take')) {
      if (this.busy) return; this.busy = true;
      try { await append('take', id, {}, 0, `Accepted ${o.npc.name}'s offer for ${o.line.name} ×${o.line.qty}.`); } catch (e) { return this.#say(e.message); } finally { this.busy = false; }
      for (let i = 0; i < 20 && !may('handover'); i++) await new Promise((r) => setTimeout(r, 100)); // the yes has to be on record before the terms can follow it
      if (!may('handover')) return this.#say(`You took ${o.npc.name}'s job. Nothing has moved yet: lock it in again to start the sourcing.`);
    }
    return FixerApp.#handover.call(this, ev, el);
  }
  /* ---- several things on one requisition (0.25.0) ---- */
  static #listItem(ev, el) { const k = el.dataset.id; if (this.itemOpen.has(k)) this.itemOpen.delete(k); else this.itemOpen.add(k); this.render(); }
  /* ---- one thing from several places, and in parts (0.26.0) ---- */
  /** An order for several of one thing becomes a list of one line: he wants more than one place for it. What he had picked stays picked. */
  static #asList(ev, el) { return this.#do(async () => {
    const id = el.dataset.id, o = this.#order(id); if (!o || !canList(o) || o.fixerUserId !== game.user.id) throw new Error('That job has changed. Nothing was sent.'); const no = noLists([o.customerActorId, o.fixerActorId].filter(Boolean)); if (no) throw new Error(no);
    const p = this.#picked(o), key = p.source?.key ?? null, eye = eyeOf(id), product = cached().find((x) => x.uuid === o.line.uuid) ?? { type: o.line.type };
    if (!(await append('aslist', id, { trade: tradeOf(product), who: o.npc?.name ?? (game.actors.get(o.customerActorId)?.name ?? '').split(' (')[0] }, 0, `Gets ${o.line.qty} × ${o.line.name} from more than one place.`))) return;
    // What a shelf has comes first, the rest from where he had picked.
    const shelfSome = Math.max(0, ...(this.market?.list ?? []).map((m) => { const l = this.market.shelves.get(m.id)?.find((x) => x.uuid === o.line.uuid); return l ? leftOf(l, m.id, this.market.week, this.market.orders) : 0; }).filter((n) => n < o.line.qty));
    const own = !shelfSome && (eye || !key) ? ownSome(o, product)[0] : null, some = shelfSome || own?.some || 0; if (own) this.picks.set(`${id}/L1`, own.key);
    if (eye || this.from.get(id) === 'wait') this.picks.set(`${id}/L1#1`, 'eye'); else if (key) this.picks.set(`${id}/L1${some ? '#1' : ''}`, key); this.from.delete(id); this.splits.set(`${id}/L1`, some ? [some, o.line.qty - some] : [o.line.qty - 1, 1]); this.itemOpen.add(`${id}/L1`);
    for (let i = 0; i < 20 && !isList(this.#order(id) ?? {}); i++) await new Promise((r) => { setTimeout(r, 100); });
    if (eye) await lookNow(); // the same watch goes on, for what is still to be found
    return 'Say how many come from where. Nothing is spent until you lock it in.'; }); }
  /** One more place for a thing: it starts with one of them, taken from the largest part. */
  static #splitAdd(ev, el) { const [id, part] = el.dataset.id.split('/'), o = this.#order(id), l = o && isList(o) ? openLines(o).find((x) => x.id === part) : null; if (!l) return; this.#pin(o, l); const s = [...this.#splitOf(o, l)], k = s.indexOf(Math.max(...s)); if (s[k] < 2) return; s[k] -= 1; s.push(1); this.splits.set(`${id}/${part}`, s); this.status = ''; this.render(); }
  /** More or fewer from one place: the others make up for it. At none that place is gone. */
  static #splitQty(ev, el) {
    const [id, part] = el.dataset.id.split('/'), o = this.#order(id), l = o && isList(o) ? openLines(o).find((x) => x.id === part) : null; if (!l) return; this.#pin(o, l); const s = [...this.#splitOf(o, l)], k = Number(el.dataset.k), d = Number(el.dataset.d), other = k === s.length - 1 ? k - 1 : s.length - 1; if (s.length < 2 || !(k in s)) return;
    s[k] += d; s[other] -= d; const name = (i) => `${id}/${part}${i ? `#${i}` : ''}`, keys = s.map((_, i) => this.picks.get(name(i))), left = s.map((n, i) => ({ n, key: keys[i] })).filter((x) => x.n > 0); if (left.some((x) => x.n > l.qty)) return;
    s.forEach((_, i) => this.picks.delete(name(i))); left.forEach((x, i) => { if (x.key !== undefined) this.picks.set(name(i), x.key); }); this.splits.set(`${id}/${part}`, left.map((x) => x.n)); this.status = ''; this.render();
  }
  static #bring(ev, el) { const [id, part, from] = el.dataset.key.split('|'), max = Number(el.dataset.max), now = this.deliverShown.get(id)?.units.find((u) => u.part === part && u.from === from)?.qty ?? 0, d = Number(el.dataset.d); this.bringing.set(el.dataset.key, Math.max(0, Math.min(max, now + d))); this.status = ''; this.render(); }
  /** He goes to the client with some of it, or says that it went from hand to hand. Exactly what the page showed, for exactly that amount. */
  static #deliver(ev, el) { const hand = el.dataset.action === 'deliverHand'; return this.#do(async () => {
    const id = el.dataset.id, was = JSON.stringify(this.deliverShown.get(id) ?? null), o = this.#may(el, 'deliver'); this.#deliverView(o); const shown = this.deliverShown.get(id); if (was !== JSON.stringify(shown)) { this.render(); throw new Error('Something changed a moment ago. Nothing was sent: look at it again.'); }
    const units = hand ? shown.hand : shown.units, t = units.length ? dropTerms(o, units, !hand && shown.met) : null; if (!t || (hand && o.npc)) throw new Error('Pick at least one thing to bring.');
    const actor = game.actors.get(o.fixerActorId), d = downtimeStatus(actor), h = DEFAULT_ACTIVITIES.arrangeDelivery; if (t.trip && d.kind !== 'off' && !(d.kind === 'ok' && spendHours(d, h).ok)) throw new Error(`Going there takes ${h} work hours, and ${actor.name} doesn't have them.`);
    const who = o.npc?.name ?? game.actors.get(o.customerActorId)?.name, goods = goodsText(o.lines.map((l) => ({ ...l, qty: units.filter((u) => u.part === l.id).reduce((n, u) => n + u.qty, 0) })).filter((l) => l.qty));
    await appendNext('deliver', id, { units, met: !hand && shown.met, total: t.total, ...(hand ? { hand: true } : {}) }, `${goods} for ${who}: ${eb(t.total)}.`); for (const k of [...this.bringing.keys()]) if (k.startsWith(`${id}|`)) this.bringing.delete(k); this.met.delete(id);
    return `${hand ? `${who} has to say that they have it` : o.npc ? `You meet ${who}` : `You told ${who} that it's ready`}: ${goods}. ${executorOnline() ? '' : 'It goes on when a GM is connected.'}`.trim(); }); }
  static #takeBack(ev, el) { return this.#do(async () => { const o = this.#may(el, 'takeback'), d = liveDrop(o); if (game.user.isGM) await gmTakeBack(o.id); else await append('takeback', o.id, { drop: d.id }, `back:${d.id}`, `Takes ${goodsText(d.lines)} back.`); return `${goodsText(d.lines)}: back with the rest. Nothing was paid.`; }); }
  static #inParts(ev, el) { return this.#do(async () => { const o = this.#may(el, 'inparts'); if (game.user.isGM) await gmInParts(o.id); else await append('inparts', o.id, {}, 0, 'Takes it in parts.'); return game.user.isGM ? `${o.npc?.name ?? 'They'} takes it in parts now.` : 'You take it in parts now: you pay for each delivery when you get it.'; }); }
  /** What nobody has locked in yet comes off the job. He sees what, and can leave some of it on. */
  static #cutOpen(ev, el) { return this.#do(async () => {
    const o = this.#may(el, 'cut'), open = openLines(o), mine = !game.user.isGM && o.customerUserId === game.user.id, buyer = o.npc?.name ?? (game.actors.get(o.customerActorId)?.name ?? 'The buyer').split(' ')[0];
    const got = await DialogV2.prompt({ window: { title: mine ? "Don't wait for the rest?" : game.user.isGM ? `${buyer} doesn't wait for the rest?` : 'Stop looking for the rest?' }, classes: ['ros', 'rfx'], position: { width: 420 }, rejectClose: false,
      content: `<div class="ros-root ros-pad rfx-form"><p>This comes off the job. Nobody has bought it yet, and nothing is owed for it. ${o.parts ? 'Everything else goes on as it was.' : 'The rest is handed over together, as agreed.'}</p>${open.map((l) => `<label class="rfx-inparts"><input type="checkbox" name="${l.id}" checked> ${esc(lineText(l))}</label>`).join('')}</div>`,
      ok: { label: 'Take it off', class: 'rfx-go', callback: (_e, b) => open.filter((l) => b.form.elements[l.id]?.checked).map((l) => ({ part: l.id, qty: l.qty })) } });
    if (!got?.length) return; const now = this.#may(el, 'cut'); if (JSON.stringify(openUnits(now)) !== JSON.stringify(openUnits(o))) throw new Error('Something changed while you were asked. Nothing was sent.');
    if (game.user.isGM) await gmCut(o.id, got); else await append('cut', o.id, { side: mine ? 'customer' : 'fixer', units: got }, `cut:${(o.cuts ?? []).length}`, `Takes ${cutText(o, got)} off the job.`); return `Off the job: ${cutText(o, got)}.`; }); }
  /** One Haggle with one supplier, about what he would buy there as it stands on the page. The goods, how many, their price and the purchase go into the record with the roll. */
  static async #haggleList(ev, el) {
    const [id, supplier] = el.dataset.id.split('/'), look = () => { const o = this.#order(id); return o && isList(o) && canChoose({ ...o, state: o.state === STATE.REQUESTED && o.npc ? STATE.ACCEPTED : o.state }) && o.fixerUserId === game.user.id && !triedWith(o, supplier) ? { o, b: this.#draft(o).draft.find((x) => x.supplier === supplier) } : null; };
    const at = look(), actor = at?.b ? game.actors.get(at.o.fixerActorId) : null; if (!actor) return this.#say('That job has changed. Nothing was rolled.'); if (this.busy) return;
    const cost = DEFAULT_ACTIVITIES.haggle, t = downtimeStatus(actor), what = (b) => JSON.stringify([b.id, b.lines.map((l) => [l.id, l.qty, l.unitPrice, l.source.merchantId])]);
    if (t.kind !== 'off' && !(t.kind === 'ok' && spendHours(t, cost).ok)) return this.#say(`A Haggle takes ${cost} work hours, and ${actor.name} doesn't have them.`);
    this.busy = true;
    try {
      const m = isOpenSupplier(supplier) ? null : merchantById(supplier), who = supplierOpponent(m), about = what(at.b); if (!m) who.label = cap1(dealerOf(supplier));
      const r = await rollHaggle(actor, who, { ask: !!(ev?.ctrlKey || ev?.metaKey) }); if (!r) return this.#say('No roll was made. Nothing was spent.');
      const now = look(); if (!now?.b || what(now.b) !== about) return this.#say('That job changed while you were rolling. The roll does not count and nothing was spent.');
      const ok = await append('haggle', id, { side: 'buy', supplier, mine: r.mine, theirs: r.theirs, rank: r.rank, opponent: who.label, merchantId: m?.id ?? null, ...coversList(now.b.id, now.b.lines), hours: cost }, `buy:${supplier}`, `Haggled with ${who.label} over ${goodsText(now.b.lines)}: ${r.mine} against ${r.theirs}.`);
      if (!ok) return this.#say(`You have haggled with ${sellerName(supplier, m?.name)} on this job already, in another window. This roll does not count.`);
      { const d = this.#draft(now.o); for (const l of d.open) { const w = d.picks.get(l.key); if (w?.key && now.b.lines.some((x) => x.id === l.id)) this.picks.set(`${id}/${l.key}`, w.key); } } // still buying there, until he says otherwise
      const line = `You haggled with ${sellerName(supplier, m?.name)}: ${r.mine} against ${r.theirs}. ${r.mine > r.theirs ? 'You won.' : 'No deal: the list price stands.'}`; this.#say(line); await r.show(line);
    } catch (e) { this.#say(e.message); } finally { this.busy = false; }
  }
  /** "Lock it in" for a list: what is picked, bought from each supplier at the price and hours on the page. What is left for later stays open. */
  static async #lockList(ev, el) {
    const id = el.dataset.id, mine = () => { const o = this.#order(id), can = o ? actionsFor(o, { userId: game.user.id }) : []; return o && isList(o) && o.fixerUserId === game.user.id && (can.includes('take') || canChoose(o)) ? o : null; };
    let o = mine(); if (!o || this.busy) return o ? undefined : this.#say('That job has changed. Nothing was sent.');
    /** What he looks at, if it still holds: any other price, source or number of hours stops here, and he sees the new one first. */
    const same = () => { this.market.orders = allOrders(); const D = this.#draft(o), terms = o.claim ? { handoff: null, met: false, rate: null, total: null } : this.#listTerms(o), data = lockOf(D.draft, terms); return !D.draft.length || (this.listShown.has(id) && this.listShown.get(id) !== JSON.stringify(lockOf(D.draft, this.#listTerms(o)))) ? null : { D, data }; };
    let now = same(); if (!now) return this.#say('Something changed a moment ago. Nothing was sent: look at it again before you lock it in.');
    const wayOf = (at, b) => (b.source.kind === 'own' ? [...at.D.picks.values()].find((w) => w?.kind === 'own' && w.from === b.source.from && w.items[0]?.id === b.source.items[0]?.id) : null);
    const shared = [...new Set(now.D.draft.flatMap((b) => { const w = wayOf(now, b); return w?.kind === 'own' && w.shared ? [game.actors.get(w.from)?.name ?? 'a shared place'] : []; }))];
    if (shared.length) { if (!(await DialogV2.confirm({ window: { title: `Take it from ${shared.join(' and ')}?` }, classes: ['ros'], rejectClose: false, content: `<div class="ros-root ros-pad"><p>${esc(shared.join(' and '))} ${shared.length > 1 ? 'are' : 'is'} shared with others. This leaves it: <b>${esc(now.D.draft.filter((b) => wayOf(now, b)?.shared).map((b) => ownText(b.source.items, b.lines[0].name)).join(', '))}</b>. The money comes to you.</p></div>` }))) return; o = mine(); now = o && same(); if (!now) return this.#say('Nothing was sent. What you picked changed while you were asked. Look again.'); }
    this.busy = true;
    try {
      if (actionsFor(o, { userId: game.user.id }).includes('take')) { await append('take', id, {}, 0, `Accepted ${o.npc.name}'s offer for ${o.line.name}.`); for (let i = 0; i < 20 && this.#order(id)?.state !== STATE.ACCEPTED; i++) await new Promise((r) => { setTimeout(r, 100); }); if (this.#order(id)?.state !== STATE.ACCEPTED) return this.#say(`You took ${o.npc.name}'s job. Nothing has moved yet: lock it in again to start.`); }
      const left = now.D.open.filter((l) => { const w = now.D.picks.get(l.key); return !w || w.kind === 'later'; }).length, n = now.D.open.length - left, whole = now.data.buys.every((b) => b.lines.every((l) => l.qty === o.lines.find((x) => x.id === l.part).qty)); await appendNext(whole ? 'lock' : 'locksplit', id, now.data, `Locks in ${now.D.draft.map((b) => `${goodsText(b.lines)} (${b.quote.total}eb, ${b.quote.hours}h)`).join('; ')}.`);
      const eyes = eyesOf(now.D); for (const l of now.D.open) { this.picks.delete(`${id}/${l.key}`); this.splits.delete(`${id}/${l.id}`); if (now.D.draft.some((b) => b.lines.some((x) => x.id === l.id))) this.itemOpen.delete(`${id}/${l.id}`); }
      for (const l of now.D.open) if (now.D.picks.get(l.key)?.key === 'later') this.picks.set(`${id}/${l.id}`, 'later'); // what he left for later stays that
      const eyed = now.D.open.filter((l) => now.D.picks.get(l.key)?.key === 'eye').map(lineText).join(', '), more = now.D.open.some((l) => { const w = now.D.picks.get(l.key); return !w || w.key === 'later'; }); let shy = ''; if (eyes.length) try { await this.#watchParts(id, eyes); } catch (e) { shy = ` ${e.message}`; } // free, and after the lock-in: if it fails, what he bought is bought all the same
      this.#say(`${left ? (now.D.open.some((l) => l.slot) ? `${unitsIn(now.D.open) - unitsIn(now.D.open.filter((l) => ['later', undefined].includes(now.D.picks.get(l.key)?.kind)))} of ${unitsIn(now.D.open)} items` : `${n} of ${now.D.open.length} things`) + ` are locked in. ${eyed && !shy ? `You keep an eye out for ${eyed}.${more ? ' What is left stays open.' : ''}` : 'The rest stays open.'}${shy}` : 'Locked in.'} ${executorOnline() ? 'You are on it.' : 'It goes on when a GM is connected.'}`);
    } catch (e) { this.#say(e.message); } finally { this.busy = false; this.render(); }
  }
  /** A purchase that waits and has cost nothing yet: back to choosing. */
  static #unlock(ev, el) { return this.#do(async () => { const b = this.#may(el, 'unlock'); await append('unlock', b.of, { buy: b.id, tries: b.returns }, `${b.id}:${b.returns}`, `Takes back ${goodsText(b.lines)}.`); return `${goodsText(b.lines)}: choose again where to get it. Nothing was spent.`; }); }
  /* ---- the Shop's list ---- */
  static #basketAdd(ev, el) { const uuid = el.dataset.uuid, at = this.basket.find((x) => x.uuid === uuid); if (at) at.qty = Math.min(99, at.qty + this.qty); else if (this.basket.length >= LIST_MAX) return this.#say(`A list has at most ${LIST_MAX} different things on it.`); else this.basket.push({ uuid, qty: this.qty }); if (this.routeId?.startsWith('fixer:')) this.basketTo = this.routeId.slice(6); this.qty = 1; this.#say(`${cached().find((p) => p.uuid === uuid)?.name ?? 'It'} is on your list. Nothing is sent until you ask for it.`); }
  static #basketOpen() { this.basketIn = true; this.deckOpen = true; this.status = ''; this.render(); }
  static #basketQty(ev, el) { const x = this.basket.find((y) => y.uuid === el.dataset.uuid); if (x) x.qty = Math.max(1, Math.min(99, x.qty + Number(el.dataset.d))); this.render(); }
  static #basketDrop(ev, el) { this.basket = this.basket.filter((y) => y.uuid !== el.dataset.uuid); if (!this.basket.length) { this.basketIn = false; this.deckOpen = false; } this.render(); }
  static #basketTo(ev, el) { this.basketTo = el.dataset.to; this.render(); }
  static #basketSend() { return this.#do(async () => {
    const seen = this.basketShown; if (!seen?.ready) throw new Error('Put at least two things on it, and say who you ask.'); const items = this.basket.map((x) => ({ ...x }));
    if (listTotal(items.map((x) => ({ ...x, unitPrice: cached().find((p) => p.uuid === x.uuid)?.price ?? NaN }))) !== seen.total) throw new Error('A price changed a moment ago. Look again before you send it.');
    const { orderId, fixer, total } = await postList({ actorId: this.actorId, fixerActorId: seen.to, items, parts: this.partsOk }); this.partsOk = false; this.basket = []; this.basketIn = false; this.tab = 'orders'; this.jumpTo = this.fromShop = orderId; return `Asked ${fixer.name} for all of it, up to ${eb(total)}. You pay nothing until you click Pay yourself.`; }); }
  /** How a job being negotiated will be handed over. Nothing is sent: the card shows what it would mean. */
  static #way(ev, el) { this.way.set(el.dataset.id, el.dataset.kind); this.status = ''; this.render(); }
  /** A delivery price for this job alone. Kept in this window until the job is locked in; the standing rate is not changed. */
  static async #jobRate(ev, el) {
    const o = this.#order(el.dataset.id); if (!o?.npc) return;
    const usual = deliveryRate(game.actors.get(o.fixerActorId)), now = this.jobRate.get(o.id) ?? usual;
    const d = await DialogV2.prompt({ window: { title: `Delivery price · ${o.npc.name}`, icon: 'fas fa-truck-fast' }, classes: ['ros', 'rfx'], position: { width: 420 }, rejectClose: false,
      content: `<div class="ros-root ros-pad rfx-form"><p class="ros-note">What ${esc(o.npc.name)} pays on top if you bring this one to them. For this job only: your usual rate (${esc(rateText(usual, eb))}) stays as it is.</p><div class="rfx-two"><label>You charge<select name="kind">${[['usual', 'My usual rate'], ['none', 'Nothing extra'], ['flat', 'A fixed amount (eb)'], ['pct', '% of what they pay']].map(([k, t]) => `<option value="${k}" ${(this.jobRate.has(o.id) ? now.kind : 'usual') === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label><label data-n ${this.jobRate.has(o.id) && now.kind !== 'none' ? '' : 'hidden'}>How much<input type="number" name="n" min="1" step="1" value="${now.n || 50}"></label></div></div>`,
      render: (_ev, dialog) => { const root = dialog.element ?? dialog, sel = root.querySelector('[name="kind"]'), box = root.querySelector('[data-n]'); sel.addEventListener('change', () => { box.hidden = ['none', 'usual'].includes(sel.value); }); },
      ok: { label: 'For this job', class: 'rfx-go', callback: (_e, b) => ({ kind: b.form.elements.kind.value, n: Number(b.form.elements.n.value) }) } });
    if (!d || typeof d !== 'object') return;
    if (d.kind === 'usual') { this.jobRate.delete(o.id); return this.#say(`Back to your usual rate for this job: ${rateText(usual, eb)}.`); }
    const r = readRate(d.kind === 'none' ? null : d);
    if (d.kind !== 'none' && r.kind === 'none') return this.#say('Enter a whole amount of 1 or more.');
    this.jobRate.set(o.id, r); this.way.set(o.id, 'delivery');
    this.#say(r.kind === 'none' ? 'You bring this one for nothing extra.' : `For this job you charge ${rateText(r, eb)} to bring it. Nothing is sent until you lock it in.`);
  }
  /** Work hours, explained once and in one place (0.18.0): the same words as behind Home's "Hours to spend". */
  static async #hoursHelp(ev, el) { await explainHours(game.actors.get(el.dataset.id) ?? null, { fromFixer: true }); }
  /* ---- merchants and contacts ---- */
  /** Go looking for a contact. A big spend, so it is asked first; the executor charges it. */
  static async #look(ev, el) {
    const { actor: actorId, trade } = el.dataset, actor = game.actors.get(actorId); if (!actor || this.busy) return;
    let mine = false;
    try { const said = await goLook(actorId, trade, { job: this.#jobLine(this.#account(actor), contactHours()), begin: () => !this.busy && (mine = this.busy = true) }); if (said) this.#say(said); } catch (e) { this.#say(e.message); } finally { if (mine) this.busy = false; }
  }
  static async #callOff(ev, el) { try { await callOff(el.dataset.id, el.dataset.live === 'true'); this.#say('Called off. No hours were spent.'); } catch (e) { this.#say(e.message); } }
  static async #merchantEdit(ev, el) {
    if (!game.user.isGM || this.busy) return;
    try { const m = await merchantForm(el.dataset.id ? merchantById(el.dataset.id) : null); if (m) this.#say(`${m.name} is saved.`); } catch (e) { this.#say(e.message); }
  }
  static async #merchantRetire(ev, el) {
    const m = merchantById(el.dataset.id); if (!m) return this.#say('That merchant no longer exists.');
    try { await saveMerchant({ id: m.id, retired: !m.retired }); this.#say(m.retired ? `${m.name} can be found again.` : `${m.name} is retired: nobody new can find them. Whoever knows them still does.`); } catch (e) { this.#say(e.message); }
  }
  static async #grant(ev, el) {
    const on = el.dataset.on === 'true', m = merchantById(el.dataset.id), who = game.actors.get(el.dataset.actor)?.name;
    try { await grantContact(el.dataset.actor, el.dataset.id, on); this.#say(on ? `${who} now knows ${m.name}. No hours were spent.` : `${who} no longer knows ${m.name}.`); } catch (e) { this.#say(e.message); }
  }
  static async #npcOffer() {
    if (!game.user.isGM || this.busy) return;
    try { const said = await postFromForm(); if (said) this.#say(said); } catch (e) { this.#say(e.message); }
  }

  /** Exception path: a lower price goes straight through; a higher one becomes a revised offer the customer must accept. */
  static async #reprice(ev, el) {
    const o = this.#order(el.dataset.id);
    if (!o || !actionsFor(o, { userId: game.user.id }).includes('revise')) return this.#say('That order has changed. Nothing was sent.');
    const data = await DialogV2.prompt({ window: { title: `Change price · ${o.line.name}` }, classes: ['ros', 'rfx'], position: { width: 420 }, rejectClose: false,
      content: `<div class="ros-root ros-pad rfx-form"><p class="ros-note">${o.track ? `They agreed to <b>${eb(o.charge)}</b>. The dealer wants ${eb(dealerPrice(o))}. If they say no, the old price stands.</p><p class="ros-note" hidden>` : ''}Approved: <b>${eb(o.authorizedTotal)}</b> all in. The same or less goes straight through. More becomes a revised offer that ${esc(game.actors.get(o.customerActorId)?.name)} must accept.</p>
        <label>New total (eb)<input type="number" name="total" min="0" step="1" value="${o.track ? Math.max(o.charge, dealerPrice(o)) : o.authorizedTotal}" autofocus></label>
        <label>Reason (shown to the customer when the price goes up)<input type="text" name="reason" maxlength="160" placeholder="e.g. supplier raised the price"></label></div>`,
      ok: { label: 'Send', callback: (e, button) => ({ total: Number(button.form.elements.total.value), reason: button.form.elements.reason.value.trim() }) } });
    if (!data) return;
    if (!Number.isSafeInteger(data.total) || data.total < 0) return this.#say('Enter a whole number of eb.');
    const fresh = this.#order(o.id);
    if (fresh?.npc && data.total <= fresh.charge) return this.#say(`Ask for more than the ${eb(fresh.charge)} you agreed on.`);
    if (fresh?.track) { if (!actionsFor(fresh, { userId: game.user.id }).includes('revise') || data.total === fresh.charge) return this.#say(data.total === fresh.charge ? 'That is the price already.' : 'That deal has changed. Nothing was sent.'); const rev = fresh.lastRev + 1, less = data.total < fresh.charge;
      try { await append('revise', fresh.id, { rev, total: data.total, reason: data.reason }, rev, `Asks ${eb(data.total)} instead of ${eb(fresh.charge)}. ${data.reason}`); this.#say(less ? `They pay ${eb(data.total)} now.` : `Asked for ${eb(data.total)}. You can pay the dealer without waiting for the answer.`); } catch (e) { this.#say(e.message); } return; }
    if (!fresh || !actionsFor(fresh, { userId: game.user.id }).includes('revise')) return this.#say('That order changed while you were typing. Nothing was sent.');
    if (data.total <= fresh.authorizedTotal && fresh.state === STATE.REQUESTED && isList(fresh)) { this.less.set(fresh.id, data.total); return this.#say(`They pay ${eb(data.total)} when you lock it in. Nothing is sent until then.`); }
    if (data.total <= fresh.authorizedTotal && fresh.state === STATE.REQUESTED) return this.#sendFulfil(fresh, data.total);
    if (data.total <= fresh.authorizedTotal) return this.#say(`${eb(data.total)} is not above the approved ${eb(fresh.authorizedTotal)}.`);
    if (!data.reason) return this.#say('A higher price needs a reason for the customer.');
    const rev = fresh.lastRev + 1;
    try {
      await append('revise', fresh.id, { rev, total: data.total, reason: data.reason }, rev, `Revised offer: ${eb(fresh.authorizedTotal)} → ${eb(data.total)} for ${fresh.line.name}. ${data.reason}`);
      this.#say(`Sent a revised offer of ${eb(data.total)}. Nothing proceeds until it's accepted.`);
    } catch (e) { this.#say(e.message); }
  }
  static async #refuse(ev, el) {
    const o = this.#order(el.dataset.id);
    if (!o || !actionsFor(o, { userId: game.user.id }).includes('refuse')) return;
    const ok = await DialogV2.confirm({ window: { title: 'Turn this job down?' }, classes: ['ros'], content: `<div class="ros-root ros-pad"><p>${o.npc ? `You pass on ${esc(o.npc.name)}'s offer for ${esc(o.line.name)}. Nothing was bought or paid.` : `${esc(game.actors.get(o.customerActorId)?.name)} will see the request for ${esc(o.line.name)} as declined. Nothing is charged.`}</p></div>`, rejectClose: false });
    if (!ok) return;
    try { await append('refuse', o.id, { reason: 'The Fixer turned the job down.' }, 0, `Turned down ${o.line.name}.`); this.#say(`Turned down ${o.line.name}.`); } catch (e) { this.#say(e.message); }
  }
  /* ---- recovery panel (GM queue) ---- */
  static #panelOpen(ev, el) {
    const o = this.#order(el.dataset.id), mode = el.dataset.action; // 'review', 'resolve', 'withdraw' or 'calloff'
    if (!o || !actionsFor(o, { userId: game.user.id, isGM: game.user.isGM }).includes(mode)) return this.#say('That order has changed.');
    this.panel = { id: o.id, mode, note: '', gmNote: '' }; this.status = ''; this.render();
  }
  static #panelMode(ev, el) { if (!this.panel) return; this.panel.mode = el.dataset.mode; this._whyFocus = el.dataset.mode === 'manual'; this.render(); }
  static #panelShut() { this.panel = null; this.status = 'Nothing was changed.'; this.render(); }
  /** Confirm: pause for review, resume, refund or resolve manually. The executor checks the order again against what was shown. */
  static async #panelGo(ev, el) {
    const p = this.panel, go = el.dataset.go;
    if (!p || this.busy) return; // a second click while the first is on its way does nothing
    const o = this.#order(p.id);
    if (!o) { this.panel = null; return this.#say('That order no longer exists.'); }
    this.busy = true;
    try {
      if (go === 'review') { await gmReview(o.id, p.sig); this.panel = { id: o.id, mode: 'resolve', note: '', gmNote: '' }; this.status = `${o.line.name} is paused for review. Nothing was undone.`; }
      else if (go === 'withdraw') { await gmWithdraw(o.id, p.sig); this.panel = { id: o.id, mode: 'resolve', note: '', gmNote: '' }; this.status = `${o.line.name}: refund request withdrawn. Paused for review again; nothing had been given back.`; }
      else {
        const done = await gmResolve(o.id, go, { sig: p.sig, note: p.note, gmNote: p.gmNote });
        this.panel = null;
        this.status = { resume: `${o.line.name}: resumed. It carries on from the first step that is not done.`, refund: `${o.line.name}: refund started. The result shows on the order.`, manual: `${o.line.name}: resolved manually. Nothing was changed on the characters.` }[go];
        if (done?.noteLost) this.status += ` Your private note could NOT be saved (${done.noteLost}). It said: “${p.gmNote}”`;
      }
    } catch (e) {
      if (e instanceof Stale) { if (!this.#order(p.id)) this.panel = null; else if (this.panel) this.panel.sig = undefined; }
      this.status = e.message;
    } finally { this.busy = false; this.render(); }
  }
  static async #ack(ev, el) { try { await gmAck(el.dataset.id); this.#say('Marked as reviewed. Nothing was changed.'); } catch (e) { this.#say(e.message); } }
  static async #gm(ev, el) {
    const o = this.#order(el.dataset.id), type = el.dataset.action === 'closeOrder' ? 'close' : el.dataset.action; // 'close' is ApplicationV2's own window action
    if (!o || !actionsFor(o, { userId: game.user.id, isGM: game.user.isGM }).includes(type)) return this.#say('That order has changed.');
    try { await gmDecide(o, type); this.#say({ approve: 'Approved. It carries on by itself.', reject: 'Not approved. Nothing was charged.', close: o.npc && o.state !== STATE.ATTENTION ? 'Offer withdrawn. Nothing was moved.' : o.paused ? 'Closed. What was already done stays done; nothing more moves.' : 'Closed. Nothing was moved.' }[type]); } catch (e) { this.#say(e.message); }
  }
}
