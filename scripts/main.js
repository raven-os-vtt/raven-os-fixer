/**
 * RAVEN//OS — Fixer — entry point.
 * Settings, the public API, the executor's triggers, live refresh and the ways in (Crew HUD, sheet menu).
 */
import { MOD, registerSettings, setting, liveAllowed, log, warn } from './foundry/config.js';
import { products, clearCatalogue, priceTiers } from './foundry/catalogue.js';
import { groups, fixersFor, fixerCandidates, identity, myFixers } from './foundry/crew.js';
import { explainHours, hoursNow } from './ui/hours-help.js';
import { lookSection } from './ui/look.js';
import { isOurs, allOrders, visibleOrders, provision } from './foundry/store.js';
import { reconcile, scheduleReconcile, executorOnline, hasOpenWork, testing, assessOrder, gmReview, gmResolve, gmWithdraw, gmAck, gmStand, gmKeep, gmCallOff, arrivals } from './foundry/executor.js';
import { registry } from './foundry/registry.js';
import { DEFAULT_ACTIVITIES, DAY_HOURS, spendHours, fixerSourcingHours, potentialHours } from './core/hours.js';
import { downtimeStatus } from './foundry/downtime.js';
import { postOffer } from './foundry/offers.js';
import { merchants, merchantById, campaignWeek, shelf, contacts, grantContact, saveMerchant } from './foundry/merchants.js';
import { contactHours } from './core/hours.js';
import { joinContacts, syncSoon } from './foundry/people.js';
import { STATUSES } from './core/overrides.js';
import { deckStyle, openFixer, refreshFixer, onOffer, postFromForm, fixerTab } from './ui/app.js';
import { joinConsole, tasks } from './foundry/console.js';
import { look, watchPings, catchUp, restingBy, sayWatch, dropWatch } from './ui/pings.js';
import { isPlace } from './core/own.js';
import { startWatch, lookSoon, lookNow, watched, eyeOf, watches } from './foundry/watch.js';
import { watchNews } from './ui/news.js';
import { gigForm } from './ui/gig-form.js';
import { visibleGigs, postGig, payoutApplied } from './foundry/gigs.js';

Hooks.once('init', () => {
  foundry.applications.handlebars.loadTemplates({ rfxOrder: `modules/${MOD}/templates/order.hbs`, rfxSources: `modules/${MOD}/templates/sources.hbs`, rfxShelf: `modules/${MOD}/templates/shelf.hbs`, rfxGig: `modules/${MOD}/templates/gig.hbs`, rfxDealBtn: `modules/${MOD}/templates/deal-btn.hbs` });
  registerSettings(() => { clearCatalogue(); refreshFixer(); scheduleReconcile('settings'); if (game.ready) syncSoon(); });
});

Hooks.once('ready', async () => {
  const gmOnly = (fn) => (...a) => { if (!game.user.isGM) throw new Error('Only a GM can change this.'); return fn(...a); };
  game.modules.get(MOD).api = Object.freeze({
    version: game.modules.get(MOD).version,
    live: Object.freeze({ on: () => setting('liveMode'), allowed: liveAllowed, actors: () => [...(setting('liveActors') ?? [])], setActors: gmOnly((ids) => game.settings.set(MOD, 'liveActors', [...new Set(ids ?? [])])) }),
    /** { tab, actorId, orderId }: with an orderId it opens that order, in the list it belongs to. */
    open: (opts) => openFixer(opts),
    orders: () => visibleOrders(),
    /** This user's open orders as lines: what needs them, what waits on someone else (GM: deals to step into). core/tasks.js */
    tasks: () => tasks(),
    /** GM: post an NPC's offer without the form. { fixerActorId, name, uuid, qty, payment, handoff, bonus, notes, bargaining, opponentRank, opponentActorId } */
    npc: Object.freeze({ offer: gmOnly(postOffer), form: gmOnly(postFromForm) }),
    /** Gigs this user knows about. GM: send one without the form: { title, client, pitch, danger, pay, acceptBy, finishBy, to: 'all' | [userId], gmNote } */
    gigs: Object.freeze({ list: visibleGigs, send: gmOnly(postGig), form: gmOnly(gigForm) }),
    /** Merchants and contacts. Read: anyone. grant(actorId, merchantId, on = true) and save({ id?, name, trade, size, level, fixerRank, retired }): GM. */
    merchants: Object.freeze({ list: merchants, week: campaignWeek, contacts, contactHours, shelf: async (id, week = campaignWeek()) => { const m = merchantById(id); return m ? shelf(m, week) : []; }, grant: gmOnly(grantContact), save: gmOnly(saveMerchant) }),
    catalogue: Object.freeze({ products, refresh: () => { clearCatalogue(); refreshFixer(); }, setPack: gmOnly((id, on) => game.settings.set(MOD, 'catalogPacks', { ...setting('catalogPacks'), [id]: !!on })) }),
    routes: Object.freeze({ register: (p) => { registry.register(p); refreshFixer(); }, unregister: (id) => { registry.unregister(id); refreshFixer(); }, ids: () => registry.ids }),
    groups: Object.freeze({ current: groups, fixersFor, candidates: fixerCandidates, tradesAs: (userId, actorId) => identity(userId, actorId), set: gmOnly((list) => game.settings.set(MOD, 'groups', list ?? [])) }),
    overrides: Object.freeze({ statuses: STATUSES, get: () => foundry.utils.deepClone(setting('overrides')), set: gmOnly((rules) => game.settings.set(MOD, 'overrides', rules ?? [])) }),
    hours: Object.freeze({ dayHours: DAY_HOURS, activities: DEFAULT_ACTIVITIES, spend: spendHours, fixerSourcing: fixerSourcingHours, potential: potentialHours,
      /** { kind, days (whole, available), reserved, bank } of a character you own. Read only. */
      account: (actorId) => { const a = game.actors.get(actorId); if (!a?.isOwner) throw new Error('Not your character.'); return downtimeStatus(a); } }),
    executor: Object.freeze({ online: executorOnline, reconcile: gmOnly(() => reconcile('api')), provision: gmOnly(provision), allOrders: gmOnly(allOrders), testing,
      assess: gmOnly(assessOrder), review: gmOnly(gmReview), resolve: gmOnly(gmResolve), withdraw: gmOnly(gmWithdraw), ack: gmOnly(gmAck), stand: gmOnly(gmStand), keep: gmOnly(gmKeep), callOff: gmOnly(gmCallOff) }),
  });
  priceTiers();
  if (game.user.isGM) await reconcile('ready');
  look(); // how things are now: only what changes from here on is worth a message
  // Watchlists (foundry/watch.js): what he keeps an eye out for is looked at first, so one line about what was already waiting leaves those out.
  startWatch({ tell: (w) => sayWatch(w, openFixer), redraw: () => { dropWatch((id) => watches().some((w) => w.hit && (w.order === id || `watch-${w.id}` === id))); refreshFixer(); } }); restingBy((orderId) => { const w = eyeOf(orderId); return !!w && !w.hit; });
  lookNow().catch((e) => warn('Watchlist', e)).finally(() => catchUp(openFixer));
  watchNews(openFixer, 3000); // what happened while this player was away
  addHudButton();
  try { const hub = game.modules.get('raven-os-interface-core'); if (hub?.active) joinConsole(hub.api?.console, { open: openFixer, offerForm: gmOnly(postFromForm), gigNew: gmOnly(async () => { const g = await gigForm(); return g ? `${g.title} is out.` : null; }), showing: fixerTab, hours: async (actor) => { if (await explainHours(actor)) openFixer({ actorId: actor?.id, tab: myFixers().length ? 'desk' : 'shop' }); } }); } catch (e) { warn('console', e); }
  try { joinContacts(openFixer); } catch (e) { warn('Contacts', e); }
  // Deck (Interface Core 0.22+): the hours window knows this module's balance, and a Fixer looks for new contacts on the phone's Contacts page.
  try { const api = game.modules.get('raven-os-interface-core')?.api; if (api?.interface?.() === 'deck') { deckStyle(); api.hours?.provide(MOD, hoursNow); api.contacts?.sections?.register(MOD, ({ actor }) => lookSection(actor)); } } catch (e) { warn('Deck', e); }
  Hooks.callAll(`${MOD}.ready`, game.modules.get(MOD).api);
  // Waits clear by themselves (downtime awarded, combat over, GM came back): look again once a minute while anything is open.
  if (game.user.isGM) setInterval(() => { if (hasOpenWork()) scheduleReconcile('timer'); }, 60000);
  log(`${game.modules.get(MOD).version} ready (${setting('liveMode') ? 'live settlement ON' : 'settlement is a preview: nothing is moved'}).`);
});

// Records changed anywhere: redraw open windows; a GM client reconciles. No sockets needed: documents sync by themselves.
const onPage = (page) => { if (isOurs(page?.parent)) { refreshFixer(); scheduleReconcile('record'); if (['met', 'grant'].includes(page.flags?.[MOD]?.evt?.type)) syncSoon(); if (game.ready) { watchPings(openFixer); watchNews(openFixer); } } };
for (const h of ['createJournalEntryPage', 'updateJournalEntryPage', 'deleteJournalEntryPage']) Hooks.on(h, onPage);
// The goods of a deal moved, or are gone: the windows say where they are, the settlement looks again, and the card that offers to pay goes with them.
for (const h of ['createItem', 'updateItem', 'deleteItem']) Hooks.on(h, (i) => { if (i?.flags?.[MOD]?.hold && i.parent) { refreshFixer(); scheduleReconcile('goods', 1500); if (game.ready) watchNews(openFixer); } else if (onOffer(i)) refreshFixer(); if (watched(i)) lookSoon(); });
Hooks.on(`${MOD}.changed`, () => { if (game.ready) lookSoon(); }); // orders, contacts, crews, a new week: anything that can open a way or close one
for (const h of ['createActor', 'deleteActor']) Hooks.on(h, (a) => { if (isPlace(a)) lookSoon(); });
Hooks.on('updateActor', (a, c) => { if (isPlace(a) && (c?.ownership !== undefined || c?.flags?.[game.system.id] !== undefined)) refreshFixer(); }); // a place he may take things from, or not any more
Hooks.on('raven-os-interface-core.deckStopped', () => refreshFixer()); // Deck gave up in the middle of a session: the Classic page, at once
Hooks.on(`${MOD}.people`, () => refreshFixer()); // somebody added a contact, or a GM changed who knows whom
Hooks.on('createJournalEntry', (j) => { if (isOurs(j)) refreshFixer(); });
// The campaign date moves on: only a new week changes anything here. Combat rounds move it by seconds, so the week is compared.
// Goods and contacts arrive on a campaign date (0.11.0): look once a campaign minute, and only when something is open.
let week = null, minute = null;
Hooks.on('updateWorldTime', () => {
  const now = campaignWeek(), at = Math.floor((Number(game.time.worldTime) || 0) / 60); if (now !== week) { week = now; refreshFixer(); }
  if (at === minute) return; minute = at;
  if (game.user.isGM && arrivals()) scheduleReconcile('campaign time', 300); refreshFixer();
});
Hooks.on('userConnected', () => { refreshFixer(); scheduleReconcile('user'); });
Hooks.on('createUser', () => scheduleReconcile('new user'));
// Who may trade as whom can change without a crew changing: an assigned character, or ownership lent or taken back.
Hooks.on('updateUser', (_u, c) => { if (c?.character !== undefined) { refreshFixer(); scheduleReconcile('assigned character'); } });
Hooks.on('updateActor', (a, c) => { if (a?.type === 'character' && c?.ownership !== undefined) { refreshFixer(); scheduleReconcile('ownership', 1000); } });
// Crews changed, or what a membership means changed (shared registry), or HQ's own crew list changed: Fixers on offer may differ.
Hooks.on('raven-os.crewsChanged', () => { refreshFixer(); scheduleReconcile('crews', 1000); });
Hooks.on('updateSetting', (s) => { if (s?.key === 'raven-crew-hq.crews') { refreshFixer(); scheduleReconcile('crews', 1000); } });
for (const h of ['createCombat', 'updateCombat', 'deleteCombat', 'createCombatant', 'deleteCombatant']) Hooks.on(h, () => { refreshFixer(); scheduleReconcile('combat', 1500); });
Hooks.on('updateActor', (_a, c) => { if (c?.flags?.[MOD]?.delivery !== undefined) refreshFixer(); }); // a Fixer set another delivery rate
Hooks.on('updateActor', (actor, changes) => { if (changes?.system?.wealth !== undefined) { refreshFixer(); scheduleReconcile('wealth', 1500); } });
// Crew Tools keeps downtime in journal pages: a change there may clear an "Awaiting downtime".
Hooks.on('updateJournalEntryPage', (page) => { if (!isOurs(page?.parent) && game.user.isGM && page?.flags?.['pneuma-crewtools']) scheduleReconcile('downtime', 2000); });

// A payout this GM applied is written down as a page in Crew Tools' ledger: the gig it paid for closes by itself.
Hooks.on('createJournalEntryPage', (page, _o, userId) => {
  if (userId !== game.user.id || !game.user.isGM || page?.parent?.flags?.['pneuma-crewtools']?.recordKind !== 'payoutLedger') return;
  payoutApplied(page.flags?.['pneuma-crewtools']?.data, () => page.parent.pages.has(page.id)).then((g) => { if (g) ui.notifications.info(`${g.title} is paid and closed.`); }).catch((e) => warn('closing a paid gig', e));
});

// Ways in. Crew Tools' HUD when it's there; the RED character sheet menu always.
let hudBtn = null;
function addHudButton() {
  const shortcuts = game.modules.get('pneuma-crewtools')?.active ? game.modules.get('pneuma-crewtools').api?.hudShortcuts : null;
  if (!shortcuts?.register || hudBtn) return;
  hudBtn = document.createElement('button'); hudBtn.type = 'button'; hudBtn.className = 'rfx-hudbtn'; hudBtn.textContent = 'FIXER';
  hudBtn.title = 'Buy gear or ask your crew\'s Fixer (RAVEN//OS — Fixer)';
  hudBtn.addEventListener('click', (ev) => { ev.preventDefault(); openFixer(); });
  try { shortcuts.register(MOD, hudBtn); } catch (e) { warn('Crew HUD button', e); hudBtn = null; }
}
Hooks.on('getHeaderControlsActorSheetV2', (app, controls) => {
  try {
    if (!setting('showSheetButton')) return;
    const actor = app?.document ?? app?.actor;
    if (actor?.type !== 'character' || !actor.isOwner || (!game.user.isGM && !identity(game.user.id, actor.id).ok)) return;
    if (app.options?.actions && !app.options.actions.rfxOpen) app.options.actions.rfxOpen = function () { openFixer({ actorId: (this.document ?? this.actor)?.id }); };
    if (!controls.some((c) => c.action === 'rfxOpen')) controls.unshift({ action: 'rfxOpen', icon: 'fas fa-handshake', label: 'Fixer', visible: true });
  } catch (e) { warn('sheet menu', e); }
});
