/**
 * core/own.js (pure). A Fixer fills a job with something that is there already: on his own sheet, in a stash, in a car (0.22.0).
 * It is that one thing, not a copy from the catalogue: its name, what is fitted to it and where it lay all count.
 *
 * Everything here reads plain item data. `list` is every item of the character or container it lies in, because RED keeps what is
 * fitted to a gun (a scope, a loaded box of ammo) as items of their own, named in `system.installedItems.list`.
 */
import { stableId } from './ids.js';

export const GO_BAG = 'raven-os-go-bag';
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
/**
 * Is this the thing that was asked for? 'sure': it came from that very article; 'name': only its name says so; 'other': it has the name, but it
 * was made from something else that is for sale and still costs what that costs (a Poor rifle somebody renamed); null: no. `known(uuid)`: that article in the catalogue, or null.
 * Much of a world's own gear is made by copying an article and changing it (sixteen such things in Paul's stashes, 2026-12-29): with the right
 * name and the right price of its own it is the real thing. So is one thing listed twice, in two packs.
 */
export const sourceOf = (item) => item._stats?.compendiumSource ?? item.flags?.core?.sourceId ?? null;
export function fits(item, product, known = () => null) {
  if (item.type !== product.type) return null;
  const from = sourceOf(item); if (from === product.uuid) return 'sure';
  if (item.name !== product.name) return null;
  const was = from ? known(from) : null, costs = item.system?.price?.market ?? was?.price;
  return was && was.name !== product.name && costs !== product.price ? 'other' : 'name';
}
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
export const otherText = (item, known) => `It has that name, but it was made from ${known(sourceOf(item)).name}: not the same thing.`;
const quoted = (item, product) => (item.name === product.name ? null : `“${item.name}”`);
/**
 * What one place has for this job: [{ items: [{ id, n, name, sig, parts, bag }], label, parts, sure, no? }]. One job line comes from one place.
 * A single thing: every one of them is a choice of its own. Several: enough of them together. `no`: it is there, and why it cannot be used.
 */
export function choicesIn(product, need, list, opts = {}) {
  const found = list.map((i) => ({ i, f: fits(i, product, opts.known) })).filter((x) => x.f).map(({ i, f }) => ({ i, sure: f === 'sure', why: f === 'other' ? otherText(i, opts.known) : blocked(i, list, opts), n: amountOf(i) }));
  if (!found.length) return [];
  const pack = (x, n) => ({ id: idOf(x.i), n, name: x.i.name, sig: sigOf(x.i, list), parts: partsOf(x.i, list), bag: x.i.flags?.[GO_BAG]?.containedIn ?? null });
  const good = found.filter((x) => !x.why && (x.n === null || x.n > 0)), out = [];
  for (const x of good.filter((y) => y.n !== null && y.n >= need)) out.push({ items: [pack(x, need)], label: quoted(x.i, product), parts: partsOf(x.i, list), sure: x.sure });
  const single = good.filter((x) => x.n === null).sort((a, b) => b.sure - a.sure || (a.i.name !== product.name) - (b.i.name !== product.name) || partsOf(a.i, list).length - partsOf(b.i, list).length);
  if (need === 1) for (const x of single) out.push({ items: [pack(x, null)], label: quoted(x.i, product), parts: partsOf(x.i, list), sure: x.sure });
  else if (single.length >= need) { const l = single.slice(0, need); out.push({ items: l.map((x) => pack(x, null)), label: null, parts: [...new Set(l.flatMap((x) => partsOf(x.i, list)))], sure: l.every((x) => x.sure) }); }
  if (out.length) return out;
  const have = good.reduce((n, x) => n + (x.n ?? 1), 0);
  return [{ items: [], label: null, parts: [], sure: false, no: have ? `You have ${have} here and this needs ${need}. One order comes from one place.` : found[0].why ?? 'There is nothing left of it.' }];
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
