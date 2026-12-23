/**
 * RAVEN//OS — Fixer 0.6.0 — entry point.
 * Settings, the public API, the executor's triggers, live refresh and the ways in (Crew HUD, sheet menu).
 */
import { MOD, registerSettings, setting, liveAllowed, log, warn } from './foundry/config.js';
import { products, clearCatalogue, priceTiers } from './foundry/catalogue.js';
import { groups, fixersFor, fixerCandidates, identity, service, shareGroups, authorityOf } from './foundry/crew.js';
import { isOurs, allOrders, visibleOrders, provision } from './foundry/store.js';
import { reconcile, scheduleReconcile, executorOnline, hasOpenWork, testing, assessOrder, gmReview, gmResolve, gmWithdraw, gmAck, seeLosses, recordLosses } from './foundry/executor.js';
import { registry } from './foundry/registry.js';
import { DEFAULT_ACTIVITIES, DAY_HOURS, spendHours, fixerSourcingHours, potentialHours } from './core/hours.js';
import { downtimeStatus } from './foundry/downtime.js';
import { STATUSES } from './core/overrides.js';
import { openFixer, refreshFixer } from './ui/app.js';

Hooks.once('init', () => {
  foundry.applications.handlebars.loadTemplates({ rfxOrder: `modules/${MOD}/templates/order.hbs`, rfxAccount: `modules/${MOD}/templates/account.hbs` });
  registerSettings(() => { clearCatalogue(); refreshFixer(); scheduleReconcile('settings'); }, () => { shareGroups(); rights('groups'); });
});

Hooks.once('ready', async () => {
  const gmOnly = (fn) => (...a) => { if (!game.user.isGM) throw new Error('Only a GM can change this.'); return fn(...a); };
  game.modules.get(MOD).api = Object.freeze({
    version: game.modules.get(MOD).version,
    live: Object.freeze({ on: () => setting('liveMode'), allowed: liveAllowed, actors: () => [...(setting('liveActors') ?? [])], setActors: gmOnly((ids) => game.settings.set(MOD, 'liveActors', [...new Set(ids ?? [])])) }),
    open: (opts) => openFixer(opts),
    orders: () => visibleOrders(),
    catalogue: Object.freeze({ products, refresh: () => { clearCatalogue(); refreshFixer(); }, setPack: gmOnly((id, on) => game.settings.set(MOD, 'catalogPacks', { ...setting('catalogPacks'), [id]: !!on })) }),
    routes: Object.freeze({ register: (p) => { registry.register(p); refreshFixer(); }, unregister: (id) => { registry.unregister(id); refreshFixer(); }, ids: () => registry.ids }),
    groups: Object.freeze({ current: groups, fixersFor, candidates: fixerCandidates, tradesAs: (userId, actorId, action, scopeId) => identity(userId, actorId, action, scopeId), set: gmOnly((list) => game.settings.set(MOD, 'groups', list ?? [])) }),
    /** The identity service as the Fixer sees it, and what it makes of one order (GM). */
    identity: Object.freeze({ service: () => { const { state, text } = service(); return { state, text }; }, authority: gmOnly((orderId) => { const o = allOrders().find((x) => x.id === orderId); return o ? authorityOf(o) : null; }) }),
    overrides: Object.freeze({ statuses: STATUSES, get: () => foundry.utils.deepClone(setting('overrides')), set: gmOnly((rules) => game.settings.set(MOD, 'overrides', rules ?? [])) }),
    hours: Object.freeze({ dayHours: DAY_HOURS, activities: DEFAULT_ACTIVITIES, spend: spendHours, fixerSourcing: fixerSourcingHours, potential: potentialHours,
      /** { kind, days (whole, available), reserved, bank } of a character you own. Read only. */
      account: (actorId) => { const a = game.actors.get(actorId); if (!a?.isOwner) throw new Error('Not your character.'); return downtimeStatus(a); } }),
    executor: Object.freeze({ online: executorOnline, reconcile: gmOnly(() => reconcile('api')), provision: gmOnly(provision), allOrders: gmOnly(allOrders), testing,
      assess: gmOnly(assessOrder), review: gmOnly(gmReview), resolve: gmOnly(gmResolve), withdraw: gmOnly(gmWithdraw), ack: gmOnly(gmAck) }),
  });
  shareGroups(); // our own commerce groups, if a GM set any: the identity service decides who counts in them
  priceTiers();
  if (game.user.isGM) await reconcile('ready');
  addHudButton();
  Hooks.callAll(`${MOD}.ready`, game.modules.get(MOD).api);
  // Waits clear by themselves (downtime awarded, combat over, GM came back): look again once a minute while anything is open.
  if (game.user.isGM) setInterval(() => { if (hasOpenWork()) scheduleReconcile('timer'); }, 60000);
  log(`${game.modules.get(MOD).version} ready (${setting('liveMode') ? 'live settlement ON for test-list characters' : 'settlement is a preview: nothing is moved'}).`);
});

// Records changed anywhere: redraw open windows; a GM client reconciles. No sockets needed: documents sync by themselves.
const onPage = (page) => { if (isOurs(page?.parent)) { refreshFixer(); scheduleReconcile('record'); } };
for (const h of ['createJournalEntryPage', 'updateJournalEntryPage', 'deleteJournalEntryPage']) Hooks.on(h, onPage);
Hooks.on('createJournalEntry', (j) => { if (isOurs(j)) refreshFixer(); });
Hooks.on('userConnected', () => { refreshFixer(); scheduleReconcile('user'); });
Hooks.on('createUser', () => scheduleReconcile('new user'));
// Who may trade as whom can change without a crew changing: an assigned character, or ownership lent or taken back.
// A right that is lost, even for a moment, holds an open order until its player confirms it again. So it is judged right here, not in the
// next pass. The first active GM writes it down almost at once; others only step in if that has not happened.
const rights = (why, delay) => { refreshFixer(); if (!game.user?.isGM || !game.ready) return; const lost = seeLosses(); if (lost.length) setTimeout(() => recordLosses(lost), game.user.isActiveGM ? Math.random() * 250 : 2500); scheduleReconcile(why, delay); };
Hooks.on('updateUser', (_u, c) => { if (c?.character !== undefined || c?.role !== undefined) rights('account'); });
Hooks.on('deleteUser', () => rights('account'));
Hooks.on('updateActor', (a, c) => { if (a?.type === 'character' && c?.ownership !== undefined) rights('ownership', 1000); });
Hooks.on('deleteActor', (a) => { if (a?.type === 'character') rights('character deleted'); });
for (const h of ['updateItem', 'deleteItem', 'createItem']) Hooks.on(h, (i) => { if (i?.type === 'role' && i.parent?.type === 'character') rights('role', 1000); });
Hooks.on('raven-os.identityChanged', () => rights('characters', 300));
Hooks.on('raven-os.identityUi', () => refreshFixer());
// Crews changed, or what a membership means changed (shared registry), or HQ's own crew list changed: Fixers on offer may differ.
Hooks.on('raven-os.crewsChanged', () => rights('crews', 1000));
Hooks.on('updateSetting', (s) => { if (s?.key === 'raven-crew-hq.crews') { refreshFixer(); scheduleReconcile('crews', 1000); } });
for (const h of ['createCombat', 'updateCombat', 'deleteCombat', 'createCombatant', 'deleteCombatant']) Hooks.on(h, () => { refreshFixer(); scheduleReconcile('combat', 1500); });
Hooks.on('updateActor', (actor, changes) => { if (changes?.system?.wealth !== undefined) { refreshFixer(); scheduleReconcile('wealth', 1500); } });
// Crew Tools keeps downtime in journal pages: a change there may clear an "Awaiting downtime".
Hooks.on('updateJournalEntryPage', (page) => { if (!isOurs(page?.parent) && game.user.isGM && page?.flags?.['pneuma-crewtools']) scheduleReconcile('downtime', 2000); });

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
