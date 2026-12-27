/** RAVEN//OS — Fixer · settings and constants. */
import { BARGAINERS, bargainer } from '../core/haggle.js';
import { bargains, levelLabel } from '../core/merchants.js';
import { readLead } from '../core/transit.js';
export const MOD = 'raven-os-fixer';
/**
 * Live settlement really changes wallets, inventories and downtime. It is off unless a GM switches it on, and from
 * 0.17.2 the switch covers every character. Before that it additionally applied only to characters on the
 * `liveActors` test list; TEST_LIST_REQUIRED = true brings that back.
 * An order is live only if it was requested as live; orders made as previews stay previews for ever.
 */
export const TEST_LIST_REQUIRED = false;
export const log = (...a) => console.info(`[${MOD}]`, ...a);
export const warn = (...a) => console.warn(`[${MOD}]`, ...a);

export function registerSettings(onChange) {
  const hidden = (key, def) => game.settings.register(MOD, key, { scope: 'world', config: false, type: Object, default: def, onChange });
  hidden('groups', []);       // [{ id, name, userIds, actorIds?, fixerActorIds? }] — only used when set; else shared/HQ crews
  hidden('overrides', []);    // [{ scope, key, status, routes? }]
  hidden('catalogPacks', {});
  game.settings.register(MOD, 'handOff', { name: 'Deals are played out', hint: 'The Fixer sources the goods, pays the dealer himself and says when the order is ready; the buyer pays last. A GM can play the dealer or an NPC client. Off: goods and money move by themselves as soon as the Fixer has sourced them.', scope: 'world', config: true, type: Boolean, default: true, onChange });
  hidden('lead', {});         // hours until goods arrive, by price category, and until a contact is found; empty: core/transit.js
  game.settings.register(MOD, 'askGM', { name: 'Ask the GM about player orders', hint: 'Orders above this amount wait for a GM to approve them before anything happens. Off: they go ahead by themselves, and a GM can still step in while the goods are on their way.', scope: 'world', config: true, type: String, choices: { off: 'Off', 0: 'Every order', 100: 'Above 100eb', 500: 'Above 500eb', 1000: 'Above 1,000eb' }, default: 'off', onChange });
  hidden('merchants', {});    // { v, list } once a GM changed something; empty: the ten merchants the module comes with (core/merchants.js)
  hidden('people', {});       // { v, by: { merchantId: { p, name, told } } }: which person in Contacts each merchant is (core/people.js)
  hidden('liveActors', []);   // only read when TEST_LIST_REQUIRED is on (off since 0.17.2): actor ids allowed to settle for real
  game.settings.register(MOD, 'liveMode', { name: 'Live settlement', hint: 'Off: every settlement is a preview and nothing moves. On: new orders really move eurobucks, items and downtime. An order made while this was off stays a preview.', scope: 'world', config: true, type: Boolean, default: false, onChange });
  game.settings.register(MOD, 'downtimeMode', { name: 'Downtime for purchases', hint: 'Required: a live purchase spends working hours from Crew Tools downtime and waits when there is not enough. Off: purchases cost no time.', scope: 'world', config: true, type: String, choices: { required: 'Required', off: 'Off' }, default: 'required', onChange }); // { packId: true | false } — GM overrides of the default pack choice
  game.settings.register(MOD, 'useCrews', { name: 'Use RAVEN//OS crews as commerce groups', hint: 'When no commerce groups are set here, each crew (from the HQ Extension) is a group: players only see Fixers and orders inside their own crew.', scope: 'world', config: true, type: Boolean, default: true, onChange });
  game.settings.register(MOD, 'requireSources', { name: 'Items without a book reference need review', hint: 'Off: third-party gear with a price but no source can be bought. On: it waits for a GM override.', scope: 'world', config: true, type: Boolean, default: false, onChange });
  game.settings.register(MOD, 'supplierHaggle', { name: 'How hard suppliers bargain', hint: 'What a Fixer rolls against when he Haggles over goods from an ordinary search (COOL + Trading as one number). Merchants he knows have a level of their own.', scope: 'world', config: true, type: String, choices: Object.fromEntries(Object.entries(BARGAINERS).map(([k, b]) => [k, `${b.label} (${b.base})`])), default: 'professional', onChange });
  game.settings.register(MOD, 'pings', { name: 'Fixer messages on my screen', hint: 'A small private note when an order needs you or is done. Click it to open that order.', scope: 'client', config: true, type: Boolean, default: true });
  game.settings.register(MOD, 'showSheetButton', { name: 'Show "Fixer" in the character sheet menu', scope: 'world', config: true, type: Boolean, default: true });
}
/** Test hook: settle live deals the way 0.8 to 0.12 did (Hand Off only). Orders claimed then still finish that way. */
export const oldWay = { on: false };
/** Do live deals through a Fixer run on the deal track (core/deal.js)? */
export const dealTrack = () => setting('handOff') !== false && !oldWay.on;
export const setting = (key) => game.settings.get(MOD, key);
export const leadTable = () => readLead(setting('lead'));
/** Who a Fixer haggles with when he buys: the merchant he buys from, or for an ordinary search a supplier nobody knows by name. */
export const supplier = (merchant = null) => { if (merchant) return { label: merchant.name, base: bargains(merchant), merchantId: merchant.id, who: levelLabel(merchant) }; const b = bargainer(setting('supplierHaggle'), 'professional'); return { label: 'Supplier', base: b.base }; };
/** May these characters settle for real right now? */
export function liveAllowed(actorIds) {
  if (!setting('liveMode')) return false;
  const list = setting('liveActors') ?? [];
  const ids = actorIds.filter(Boolean);
  return ids.length > 0 && (!TEST_LIST_REQUIRED || ids.every((id) => list.includes(id)));
}
