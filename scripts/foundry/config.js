/** RAVEN//OS — Fixer · settings and constants. */
export const MOD = 'raven-os-fixer';
/** 0.1.x never writes wallets, inventories or downtime: every settlement is a preview. */
export const SIMULATED = true;
export const log = (...a) => console.info(`[${MOD}]`, ...a);
export const warn = (...a) => console.warn(`[${MOD}]`, ...a);

export function registerSettings(onChange) {
  const hidden = (key, def) => game.settings.register(MOD, key, { scope: 'world', config: false, type: Object, default: def, onChange });
  hidden('groups', []);       // [{ id, name, userIds, actorIds?, fixerActorIds? }] — only used when set; else shared/HQ crews
  hidden('overrides', []);    // [{ scope, key, status, routes? }]
  hidden('catalogPacks', {}); // { packId: true | false } — GM overrides of the default pack choice
  game.settings.register(MOD, 'useCrews', { name: 'Use RAVEN//OS crews as commerce groups', hint: 'When no commerce groups are set here, each crew (from the HQ Extension) is a group: players only see Fixers and orders inside their own crew.', scope: 'world', config: true, type: Boolean, default: true, onChange });
  game.settings.register(MOD, 'requireSources', { name: 'Items without a book reference need review', hint: 'Off: third-party gear with a price but no source can be bought. On: it waits for a GM override.', scope: 'world', config: true, type: Boolean, default: false, onChange });
  game.settings.register(MOD, 'showSheetButton', { name: 'Show "Fixer" in the character sheet menu', scope: 'world', config: true, type: Boolean, default: true });
}
export const setting = (key) => game.settings.get(MOD, key);
