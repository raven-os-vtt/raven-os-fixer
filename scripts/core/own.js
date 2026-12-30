/**
 * core/own.js (pure). A Fixer fills a job with something that is there already: on his own sheet, in a stash, in a car (0.22.0).
 * It is that one thing, not a copy from the catalogue: its name, what is fitted to it and where it lay all count.
 *
 * Everything here reads plain item data. `list` is every item of the character or container it lies in, because RED keeps what is
 * fitted to a gun (a scope, a loaded box of ammo) as items of their own, named in `system.installedItems.list`.
 */
import { stableId } from './ids.js';

export const GO_BAG = 'raven-os-go-bag';
/** A stash or a car: a place things lie in, not somebody. A car is an actor of the vehicles module ("cyberpunk-red-vehicles.vehicle"). */
export const isPlace = (actor) => actor?.type === 'container' || /(^|\.)vehicle$/.test(actor?.type ?? '');
const idOf = (i) => i._id ?? i.id;
export const fittedIds = (i) => [...(i?.system?.installedItems?.list ?? [])];
/** The item and everything fitted to it, to any depth; the item first. */
export function treeOf(item, list) {
  const by = new Map(list.map((i) => [idOf(i), i])), out = [], seen = new Set();
  const walk = (i) => { if (!i || seen.has(idOf(i))) return; seen.add(idOf(i)); out.push(i); for (const id of fittedIds(i)) walk(by.get(id)); };
  walk(item); return out;
}
/** What is fitted to it, by name. Ammunition is not a part: a loaded gun is unloaded first. */
export const partsOf = (item, list) => treeOf(item, list).slice(1).filter((i) => i.type !== 'ammo').map((i) => i.name).sort();
export const isLoaded = (item, list) => treeOf(item, list).slice(1).some((i) => i.type === 'ammo');
/** Things that change without anybody changing the item: where it is worn, what is left in the magazine, how many are in the stack. */
const LOOSE = new Set(['equipped', 'installedItems', 'amount', 'favorite', 'magazine']);
const sorted = (x) => (Array.isArray(x) ? x.map(sorted) : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, sorted(x[k])])) : x);
/** The same item gives the same mark. A new name, another part, a changed number: another mark. */
export function sigOf(item, list) {
  const one = (i) => JSON.stringify([i.type, i.name, sorted(Object.fromEntries(Object.entries(i.system ?? {}).filter(([k]) => !LOOSE.has(k)))), i.system?.magazine?.max ?? null]);
  const [root, ...fitted] = treeOf(item, list); return stableId('sig', one(root), ...fitted.filter((i) => i.type !== 'ammo').map(one).sort());
}
export const amountOf = (i) => (i?.system?.amount === undefined ? null : Number(i.system.amount));
export const sourceOf = (item) => item._stats?.compendiumSource ?? item.flags?.core?.sourceId ?? null;

/* ---------------- is it what was asked for? (0.22.2) ---------------- */

/** What an item IS in RED, by type: these decide how it plays, so a difference means another thing whatever it is called or costs. */
const HARD = { weapon: ['weaponType', 'quality'], ammo: ['variety', 'type'], cyberdeck: ['quality'], itemUpgrade: ['type'], program: ['class'] };
/** What says less: RED has changed these for its own articles between versions. They only count for an item made from another article. */
const SOFT = { cyberware: ['type'], clothing: ['type', 'style'] };
/** The fields a catalogue entry needs so it can be compared (foundry/catalogue.js). */
export const KIND_FIELDS = [...new Set([...Object.values(HARD), ...Object.values(SOFT)].flat()), 'isBodyLocation', 'isHeadLocation', 'isShield'];
const read = (sys, names) => Object.fromEntries((names ?? []).map((k) => [k, sys?.[k]]).filter(([, v]) => typeof v === 'string' && v));
/** What it is, from its system data. Fields nobody filled in are left out: they say nothing. */
export function kindOf(type, sys) {
  const covers = type === 'armor' ? [sys?.isBodyLocation && 'body', sys?.isHeadLocation && 'head', sys?.isShield && 'shield'].filter(Boolean).join(' and ') : '';
  return { hard: { ...read(sys, HARD[type]), ...(covers ? { covers } : {}) }, soft: read(sys, SOFT[type]) };
}
const WORDS = { smg: 'SMG', heavySmg: 'heavy SMG', medPistol: 'medium pistol', vHeavyPistol: 'very heavy pistol', lightMelee: 'light melee weapon', medMelee: 'medium melee weapon', heavyMelee: 'heavy melee weapon', vHeavyMelee: 'very heavy melee weapon', emp: 'EMP', blackice: 'Black ICE', antipersonnelattacker: 'anti-personnel attacker', antiprogramattacker: 'anti-program attacker' };
const words = (v) => WORDS[v] ?? v.replace(/([A-Z])/g, ' $1').toLowerCase(), a = (v) => `${/^([aeio]|SMG)/.test(words(v)) ? 'an' : 'a'} ${words(v)}`, cap = (t) => t[0].toUpperCase() + t.slice(1);
const COVERS = (v) => (v === 'shield' ? 'a shield' : `for the ${v}`);
/** The first thing that makes it something else than what was asked for, in words. null: nothing speaks against it. */
export function clash(item, product) {
  const is = kindOf(item.type, item.system).hard, want = product.kind?.hard ?? {}, k = Object.keys(want).find((x) => is[x] && is[x] !== want[x]); if (!k) return null;
  if (k === 'weaponType') return `It is ${a(is[k])}, not ${a(want[k])}.`;
  if (k === 'quality') return `It is ${cap(is[k])} quality. ${cap(want[k])} was asked for.`;
  if (k === 'covers') return `It is ${COVERS(is[k])}, not ${COVERS(want[k])}.`;
  return `It is another kind: ${words(is[k])}, not ${words(want[k])}.`;
}
/** The catalogue as far as this needs it: `get(uuid)`: that article or null; `sold(type, name)`: is anything for sale under that name? */
const NONE = Object.freeze({ get: () => null, sold: () => false });
/**
 * 'sure': it came from that very article, or from the same one in another pack; 'name': only its name says so, and nothing speaks against it;
 * 'other': it looks like it and is not, `otherText` says why; null: no.
 * Name, origin and price prove little by themselves. Much of a world's own gear is made by copying an article and changing it: 203 items on the
 * test copy came from one article and are another (Underwear made from High Fashion Bottoms), so a name that is for sale by itself wins over the
 * origin. Others have the right name and price and an odd origin: those are genuine (sixteen in Paul's stashes, 2026-12-29).
 */
export function fits(item, product, cat = NONE) {
  if (item.type !== product.type) return null;
  const from = sourceOf(item), its = from === product.uuid, same = item.name === product.name;
  if (!same && (!its || cat.sold(item.type, item.name))) return null;
  if (clash(item, product)) return 'other';
  if (its) return 'sure';
  const was = from ? cat.get(from) : null; if (!was) return 'name';
  const costs = (item.system?.price?.market ?? was.price) === product.price;
  if (was.name === product.name) return costs ? 'sure' : 'name';
  const is = kindOf(item.type, item.system).soft, want = product.kind?.soft ?? {};
  return !costs || Object.keys(want).some((k) => is[k] && is[k] !== want[k]) ? 'other' : 'name';
}
export const otherText = (item, product, cat = NONE) => clash(item, product) ?? `It has that name, but it was made from ${cat.get(sourceOf(item))?.name ?? 'something else'}: not the same thing.`;

/** Why this one cannot go with a deal right now, in words that say what would change that. null: it can. */
export function blocked(item, list, { mod, orderId = null, worn = false } = {}) {
  const f = item.flags?.[mod] ?? {}, id = idOf(item);
  if (f.hold && f.hold !== orderId) return 'It is set aside for another deal.';
  if (list.some((i) => fittedIds(i).includes(id))) return item.type === 'ammo' ? 'It is loaded in a gun. Unload it first.' : 'It is fitted to something. Take it off first.';
  if (worn && item.system?.equipped === 'equipped') return 'You have it equipped. Put it away first.';
  if (isLoaded(item, list)) return 'It is loaded. Unload it first.';
  if (list.some((i) => i.flags?.[GO_BAG]?.containedIn === id)) return 'Something is packed in it. Take that out first.';
  return null;
}
const quoted = (item, product) => (item.name === product.name ? null : `“${item.name}”`);
/**
 * What one place has for this job: [{ items: [{ id, n, name, sig, parts, bag }], label, parts, sure, no? }]. One job line comes from one place.
 * A single thing: every one of them is a choice of its own. Several: enough of them together. `no`: it is there, and why it cannot be used.
 */
export function choicesIn(product, need, list, opts = {}) {
  const found = list.map((i) => ({ i, f: fits(i, product, opts.cat) })).filter((x) => x.f).map(({ i, f }) => ({ i, sure: f === 'sure', why: f === 'other' ? `${i.name === product.name ? '' : `${quoted(i, product)}: `}${otherText(i, product, opts.cat)}` : blocked(i, list, opts), n: amountOf(i) }));
  if (!found.length) return [];
  const pack = (x, n) => ({ id: idOf(x.i), n, name: x.i.name, sig: sigOf(x.i, list), parts: partsOf(x.i, list), bag: x.i.flags?.[GO_BAG]?.containedIn ?? null });
  const good = found.filter((x) => !x.why && (x.n === null || x.n > 0)), out = [];
  for (const x of good.filter((y) => y.n !== null && y.n >= need)) out.push({ items: [pack(x, need)], label: quoted(x.i, product), parts: partsOf(x.i, list), sure: x.sure });
  const single = good.filter((x) => x.n === null).sort((a, b) => b.sure - a.sure || (a.i.name !== product.name) - (b.i.name !== product.name) || partsOf(a.i, list).length - partsOf(b.i, list).length);
  if (need === 1) for (const x of single) out.push({ items: [pack(x, null)], label: quoted(x.i, product), parts: partsOf(x.i, list), sure: x.sure });
  else if (single.length >= need) { const l = single.slice(0, need); out.push({ items: l.map((x) => pack(x, null)), label: null, parts: [...new Set(l.flatMap((x) => partsOf(x.i, list)))], sure: l.every((x) => x.sure) }); }
  if (out.length) return out;
  const have = good.reduce((n, x) => n + (x.n ?? 1), 0);
  return [{ items: [], label: null, parts: [], sure: false, most: Math.max(single.length, ...good.map((x) => x.n ?? 0)), no: have >= need ? `You have ${have} here, in separate stacks. Put them together first.` : have ? `You have ${have} here and this needs ${need}. One order comes from one place.` : found[0].why ?? 'There is nothing left of it.' }];
}
/** What changed since it was agreed, in words. null: nothing. `was` is the record from the plan. */
export function changedText(was, item, list) {
  if (sigOf(item, list) === was.sig) return isLoaded(item, list) ? `${was.name} is loaded now. Unload it before it changes hands.` : null; // the marks and the bag are looked at where it lies (foundry/own.js)
  const parts = partsOf(item, list), off = was.parts.filter((p) => !parts.includes(p)), on = parts.filter((p) => !was.parts.includes(p));
  const what = [item.name !== was.name ? `it is called “${item.name}” now` : '', off.length ? `${off.join(', ')} is gone` : '', on.length ? `${on.join(', ')} was added` : ''].filter(Boolean).join(', ');
  return `${was.name} is not as it was agreed${what ? `: ${what}` : ''}. Put it back as it was, or end the deal.`;
}
/** The goods of a plan in words: "“Widowmaker” with Smartgun Link", "3 × Heavy Pistol", "1 × Assault Rifle + 1 × “Widowmaker” with Smartgun Link". */
export function ownText(items, name) {
  if (!items?.length) return name; const by = new Map();
  for (const i of items) { const t = `${i.name === name ? name : `“${i.name}”`}${i.parts?.length ? ` with ${i.parts.join(', ')}` : ''}`; by.set(t, (by.get(t) ?? 0) + (i.n ?? 1)); }
  return [...by].map(([t, n]) => (n > 1 || by.size > 1 ? `${n} × ${t}` : t)).join(' + ');
}
/** Is any of it more than a plain one from the catalogue? Then it is named, not only counted. */
export const special = (items, name) => (items ?? []).some((i) => i.name !== name || i.parts?.length > 0);

/* ---------------- which deals a thing has been in ---------------- */

/**
 * The marks of an item say which deal it belongs to now (`order`, `hold`), and since 0.24.1 `own` keeps everything from before: `before`, the whole
 * mark it had, so that taking a deal back gives that mark back however many there were, and `past`, every earlier deal in one list.
 * Until 0.24.0 only one step was kept, and of a stack he took some from, none: then there is a `gap`. `doubt`: such an item, back from a deal,
 * with nothing left on it to tell. Returns { deals: [ids], gap }: every deal its marks speak of, and whether there may have been more.
 */
export function pastOf(m) {
  const own = m && (m.hold || m.order) ? m.own : null;
  return { deals: [...new Set([m?.order, m?.extra, m?.kept, own?.before?.order, ...(own?.past ?? [])].filter(Boolean))], gap: !!m?.doubt || (!!own && gapIn(own)) };
}
const gapIn = (own) => (own.past ? own.gap === true : own.before === undefined || !!own.cut || !!own.before?.own);
/** The mark for something of his own that goes into a deal. */
export const ownMark = (m, { id, from, cut = false, eq = null }) => { const { deals, gap } = pastOf(m); return { id, from, cut, eq, before: { order: m.order ?? null, own: m.order && m.own ? whole(m.own) : null }, past: deals, gap }; };
/** Every key is there, because Foundry merges what it is given into what was there. */
const whole = (own) => ({ id: own.id, from: own.from, cut: !!own.cut, eq: own.eq ?? null, before: own.before ?? null, past: own.past ?? [own.before?.order].filter(Boolean), gap: gapIn(own) });
/** The marks it had before this deal, for when the deal falls through or is taken back. */
export const markBefore = (m) => { const b = m.own?.before; return { hold: null, order: b?.order ?? null, own: b?.order && b.own ? whole(b.own) : null, ...(m.own && !b?.order && gapIn(m.own) ? { doubt: true } : {}) }; };
