/**
 * RAVEN//OS — Fixer 0.1.1 — entry point.
 * Settings, the public API, the executor's triggers, live refresh and the ways in (Crew HUD, sheet menu).
 */
import { MOD, SIMULATED, registerSettings, setting, log, warn } from './foundry/config.js';
import { products, clearCatalogue, priceTiers } from './foundry/catalogue.js';
import { groups, fixersFor, fixerCandidates } from './foundry/crew.js';
import { isOurs, allOrders, visibleOrders, provision } from './foundry/store.js';
import { reconcile, scheduleReconcile, executorOnline } from './foundry/executor.js';
import { registry } from './foundry/registry.js';
import { DEFAULT_ACTIVITIES, DAY_HOURS, spendHours, fixerSourcingHours } from './core/hours.js';
import { STATUSES } from './core/overrides.js';
import { openFixer, refreshFixer } from './ui/app.js';

Hooks.once('init', () => {
  foundry.applications.handlebars.loadTemplates({ rfxOrder: `modules/${MOD}/templates/order.hbs` });
  registerSettings(() => { clearCatalogue(); refreshFixer(); scheduleReconcile('settings'); });
});

Hooks.once('ready', async () => {
  const gmOnly = (fn) => (...a) => { if (!game.user.isGM) throw new Error('Only a GM can change this.'); return fn(...a); };
  game.modules.get(MOD).api = Object.freeze({
    version: game.modules.get(MOD).version, simulated: SIMULATED,
    open: (opts) => openFixer(opts),
    orders: () => visibleOrders(),
    catalogue: Object.freeze({ products, refresh: () => { clearCatalogue(); refreshFixer(); }, setPack: gmOnly((id, on) => game.settings.set(MOD, 'catalogPacks', { ...setting('catalogPacks'), [id]: !!on })) }),
    routes: Object.freeze({ register: (p) => { registry.register(p); refreshFixer(); }, unregister: (id) => { registry.unregister(id); refreshFixer(); }, ids: () => registry.ids }),
    groups: Object.freeze({ current: groups, fixersFor, candidates: fixerCandidates, set: gmOnly((list) => game.settings.set(MOD, 'groups', list ?? [])) }),
    overrides: Object.freeze({ statuses: STATUSES, get: () => foundry.utils.deepClone(setting('overrides')), set: gmOnly((rules) => game.settings.set(MOD, 'overrides', rules ?? [])) }),
    hours: Object.freeze({ dayHours: DAY_HOURS, activities: DEFAULT_ACTIVITIES, spend: spendHours, fixerSourcing: fixerSourcingHours }),
    executor: Object.freeze({ online: executorOnline, reconcile: gmOnly(() => reconcile('api')), provision: gmOnly(provision), allOrders: gmOnly(allOrders) }),
  });
  priceTiers();
  if (game.user.isGM) await reconcile('ready');
  addHudButton();
  Hooks.callAll(`${MOD}.ready`, game.modules.get(MOD).api);
  log(`${game.modules.get(MOD).version} ready${SIMULATED ? ' (settlement is a preview: nothing is moved)' : ''}.`);
});

// Records changed anywhere: redraw open windows; a GM client reconciles. No sockets needed: documents sync by themselves.
const onPage = (page) => { if (isOurs(page?.parent)) { refreshFixer(); scheduleReconcile('record'); } };
for (const h of ['createJournalEntryPage', 'updateJournalEntryPage', 'deleteJournalEntryPage']) Hooks.on(h, onPage);
Hooks.on('createJournalEntry', (j) => { if (isOurs(j)) refreshFixer(); });
Hooks.on('userConnected', () => { refreshFixer(); scheduleReconcile('user'); });
Hooks.on('createUser', () => scheduleReconcile('new user'));
for (const h of ['createCombat', 'updateCombat', 'deleteCombat']) Hooks.on(h, () => refreshFixer());
Hooks.on('updateActor', (actor, changes) => { if (changes?.system?.wealth !== undefined) refreshFixer(); });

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
    if (actor?.type !== 'character' || !actor.isOwner) return;
    if (app.options?.actions && !app.options.actions.rfxOpen) app.options.actions.rfxOpen = function () { openFixer({ actorId: (this.document ?? this.actor)?.id }); };
    if (!controls.some((c) => c.action === 'rfxOpen')) controls.unshift({ action: 'rfxOpen', icon: 'fas fa-handshake', label: 'Fixer', visible: true });
  } catch (e) { warn('sheet menu', e); }
});
