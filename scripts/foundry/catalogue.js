/**
 * foundry/catalogue.js — products from the item compendiums the user may see. Index only; documents load lazily.
 * Mirrors the rules of RED-Core 0.93.2's document browser index (pack eligibility, the GM's active-compendia
 * setting, ignoredByBrowser, excluded item types) without importing its private class.
 */
import { MOD, setting, warn } from './config.js';
import { DEFAULT_TIERS } from '../core/prices.js';
import { KIND_FIELDS, kindOf } from '../core/own.js';

export const SELLABLE = ['weapon', 'ammo', 'armor', 'clothing', 'gear', 'cyberware', 'cyberdeck', 'drug', 'itemUpgrade', 'program', 'vehicle'];
export const TYPE_LABEL = { weapon: 'Weapons', ammo: 'Ammo', armor: 'Armor', clothing: 'Clothing', gear: 'Gear', cyberware: 'Cyberware', cyberdeck: 'Cyberdecks', drug: 'Drugs', itemUpgrade: 'Upgrades', program: 'Programs', vehicle: 'Vehicles' };
/** Item packs that hold records, not merchandise. A GM can switch any pack on or off (setting `catalogPacks`). */
const NOT_MERCHANDISE = ['simple-weather-night-city.weather-conditions', 'pneuma-nettools.black-ice-programs'];
const FIELDS = ['img', 'system.price.market', 'system.sources', 'system.ignoredByBrowser', 'system.variety', 'system.core', 'system.quality', 'system.type', ...KIND_FIELDS.map((f) => `system.${f}`)].filter((f, i, l) => l.indexOf(f) === i);

let cache = null, building = null, tiers = null;

export function packEnabled(pack) {
  if (pack.documentName !== 'Item') return false;
  const id = pack.collection;
  if (id.startsWith(`${game.system.id}.internal_`)) return false;
  if (!(pack.metadata.packageType === 'world' || pack.metadata.system === game.system.id)) return false;
  if (!game.user.isGM && !pack.visible) return false;
  try { if (game.settings.get(game.system.id, 'browserActiveCompendia')?.[id] === false) return false; } catch { /* older RED: no such setting */ }
  const choice = setting('catalogPacks')?.[id];
  return choice ?? !NOT_MERCHANDISE.includes(id);
}

/** May every player see this pack? A merchant's shelf has to look the same to a GM and to a player. */
function openToPlayers(pack) { const level = pack.ownership?.PLAYER; return level === undefined ? pack.visible !== false : level === 'OBSERVER' || level === 'OWNER' || Number(level) >= 2; }
function toProduct(entry, pack) {
  const sys = entry.system ?? {};
  const src = Array.isArray(sys.sources) ? sys.sources.filter((s) => s?.book) : [];
  return {
    uuid: entry.uuid, name: entry.name, img: entry.img, type: entry.type, variety: sys.variety ?? null, quality: sys.quality ?? null, open: openToPlayers(pack), kind: kindOf(entry.type, sys), ...(entry.type === 'itemUpgrade' ? { upgradeFor: sys.type ?? null } : {}),
    pack: pack.collection, packLabel: pack.metadata.label, isSystemPack: pack.metadata.packageType === 'system',
    price: sys.price?.market, hasSource: src.length > 0, source: src[0] ? `${src[0].book}${src[0].page ? ` p.${src[0].page}` : ''}` : null,
    unsupported: entry.type === 'vehicle' ? 'Vehicles are not sold here yet' : null,
  };
}
const sellable = (entry) => SELLABLE.includes(entry.type) && entry.system?.ignoredByBrowser !== true && entry.system?.core !== true;

async function build() {
  const packs = game.packs.filter(packEnabled);
  const lists = await Promise.all(packs.map(async (pack) => {
    try { return [...(await pack.getIndex({ fields: FIELDS }))].filter(sellable).map((e) => toProduct(e, pack)); }
    catch (e) { warn(`could not index ${pack.collection}`, e); return []; }
  }));
  return lists.flat().sort((a, b) => a.name.localeCompare(b.name));
}
export async function products() {
  if (cache) return cache;
  building ??= build().then((list) => { cache = list; return list; }).finally(() => { building = null; });
  return building;
}
export function clearCatalogue() { cache = null; }
export const cached = () => cache ?? [];
let book = null;
/** The same list, to look things up in: `get(uuid)`, and `sold(type, name)`: is anything for sale under that name? (core/own.js) */
export function lookup() {
  if (book?.of !== cache) { const l = cached(), by = new Map(l.map((p) => [p.uuid, p])), names = new Set(l.map((p) => `${p.type}|${p.name}`)); book = { of: cache, get: (uuid) => by.get(uuid) ?? null, sold: (type, name) => names.has(`${type}|${name}`) }; }
  return book;
}

/** Authoritative re-read of one product from its document (used by the executor; never trusts a client's price). */
export async function resolveProduct(uuid) {
  let doc = null;
  try { doc = await fromUuid(uuid); } catch { /* gone */ }
  if (!doc || doc.documentName !== 'Item' || !doc.pack) return null;
  const pack = game.packs.get(doc.pack);
  if (!pack || !packEnabled(pack) || !sellable(doc)) return null;
  return toProduct({ uuid: doc.uuid, name: doc.name, img: doc.img, type: doc.type, system: doc.system }, pack);
}
export const packOf = (uuid) => { const m = /^Compendium\.(.+)\.Item\.[^.]+$/.exec(uuid ?? ''); return m ? m[1] : null; };

/** The installed system's own price categories, read from its config file; our mirrored defaults if that fails. */
export async function priceTiers() {
  if (tiers) return tiers;
  try { const cfg = (await import(`/systems/${game.system.id}/modules/system/config.js`)).default; if (cfg?.itemPriceCategoryMap?.premium === 100) tiers = { ...cfg.itemPriceCategoryMap }; }
  catch (e) { warn('using built-in price categories', e?.message); }
  return (tiers ??= { ...DEFAULT_TIERS });
}
