/**
 * foundry/goods.js — the goods of a deal on the track, as real items. They carry the order's mark (`hold`) and the buyer's name
 * from the moment the dealer is paid, and are found by that mark wherever someone puts them: on the Fixer, in a stash, a car.
 */
import { MOD } from './config.js';
import { isOwn, ownHeld, deliverOwn, giveOwn, restoreOwn, thirdParty } from './own.js';
import { isLoaded, isPlace, pastOf } from '../core/own.js';

const mark = (i) => i.flags?.[MOD] ?? {};
const amountOf = (items) => items.reduce((n, i) => n + (Number.isFinite(Number(i.system?.amount)) && i.system?.amount !== undefined ? Number(i.system.amount) : 1), 0);
/** Something of its own inside (a loaded magazine, an attachment): moving it by hand would lose that. */
const loaded = (i) => (i.system?.installedItems?.list?.length ?? 0) > 0;
const buyerName = (o) => (o.npc ? o.npc.name : game.actors.get(o.customerActorId)?.name ?? 'the buyer').split(' (')[0];
/** Everyone who may have them: the two, then stashes and cars. Asked often, so not the whole city. */
function* holders(o) {
  const own = [o.fixerActorId, o.customerActorId].map((id) => id && game.actors.get(id)).filter(Boolean); yield* own;
  for (const a of game.actors) if (!own.includes(a) && (a.type === 'character' || isPlace(a))) yield a;
}
const carries = (o, i, keys) => { const m = mark(i); return keys.some((k) => m[k] === o.id); };
/** Everything with this order's mark, wherever it is: [{ actorId, ids, name, amount, stuck }]. For a reset. */
export function heldOf(o) {
  if (isOwn(o)) return ownHeld(o);
  const out = [];
  for (const a of holders(o)) { const items = a.items.filter((i) => carries(o, i, ['hold', 'order', 'extra', 'kept'])); if (items.length) out.push({ actorId: a.id, ids: items.map((i) => i.id), name: o.line.name, amount: amountOf(items), stuck: items.some(loaded), third: thirdParty(o, a) }); }
  return out;
}
/** Are some of the goods this deal brought missing? What an NPC took is not. */
function missing(o, held) {
  if (!o.steps.stock) return false; const size = o.line.unitSize ?? 1;
  return isOwn(o) ? held.length < o.claim.plan.own.items.length : held.reduce((n, h) => n + h.amount, 0) < (o.npc && o.steps.item ? 0 : o.line.qty * size) + (o.steps.extra ? size : 0);
}
/**
 * Goods of this deal that went on into another one, however many deals ago: sold on, the free one, or what he kept of a deal that ended.
 * [{ name, order, line, who, unsure? }]. That other deal has been paid for them, so they are not this one's to take back any more. A deal that was
 * itself taken back gave them up. `unsure`: goods of this deal are missing, and there is one of the kind whose marks don't say where it came from.
 */
export function tiedTo(o, orders, held) {
  const out = new Map(), maybe = new Map(), gone = !o.began && missing(o, held);
  const look = (i, at) => {
    const m = mark(i), x = at ? orders.find((y) => y.id === at) : null; if (at === o.id || x?.state === 'refunded') return;
    const { deals, gap } = pastOf({ ...m, order: at === m.order ? null : m.order, hold: at }), of = { order: at, name: i.name, line: x?.line.name ?? null, who: x ? buyerName(x) : null };
    if (deals.includes(o.id)) { if (at) out.set(at, of); } else if (gap && gone && i.type === o.line.type) maybe.set(at, { ...of, unsure: true });
  };
  for (const a of game.actors) for (const i of a.items) { const m = mark(i); if (m.own || m.doubt || m.extra || m.kept) look(i, m.hold ?? m.order ?? null); }
  for (const x of orders) for (const g of x.gave?.items ?? []) if (g.data?.[0]) look(g.data[0], x.id); // an NPC has it: only the record knows
  return [...out.values(), ...(out.size ? [] : maybe.values())];
}
/** Where all of the goods are now: { at: 'fixer' | 'buyer' | 'place' | 'none', actorId, name, stuck, items }. */
export function whereIs(o) {
  const want = o.line.qty * (o.line.unitSize ?? 1);
  for (const a of holders(o)) { const items = a.items.filter((i) => carries(o, i, ['hold'])); if (!items.length || amountOf(items) < want) continue;
    return { at: a.id === o.fixerActorId ? 'fixer' : a.id === o.customerActorId ? 'buyer' : 'place', how: a.type === 'character' ? 'with' : 'in', actorId: a.id, name: a.name, stuck: isOwn(o) ? items.some((i) => isLoaded(i, [...a.items])) : a.id === o.fixerActorId && items.some(loaded), items }; }
  return { at: 'none', actorId: null, name: null, stuck: false, items: [] };
}
/** The buyer's name on it, so it doesn't blend in with his own gear. */
export const holdData = (o) => { const who = buyerName(o); return (data) => { data.name = `${data.name} (for ${who})`; }; };
/** Deal done: from the Fixer to the buyer, or left where it is. Safe to run again. Returns { at, name } for the receipt. */
export async function moveHeld(o, plan) {
  if (isOwn(o)) return deliverOwn(o);
  const to = game.actors.get(o.customerActorId), w = whereIs(o), given = to.items.filter((i) => mark(i).order === o.id);
  const from = game.actors.get(o.fixerActorId), left = from.items.filter((i) => mark(i).hold === o.id);
  if (given.length) { if (left.length) await from.deleteEmbeddedDocuments('Item', left.map((i) => i.id)); return { at: 'buyer', name: to.name }; } // a browser died in between: finish it
  if (w.at === 'none') return { at: 'none', name: null };
  if (w.at !== 'fixer') { await rename(game.actors.get(w.actorId), w.items, plan.deliver.name, { hold: null, order: o.id }); return { at: w.at, name: w.name, how: w.how }; }
  const doc = await fromUuid(plan.deliver.uuid); if (!doc) throw new Error('The item is no longer in the catalogue.');
  const stack = doc.system?.amount !== undefined, data = doc.toObject(); delete data._id; data.flags = { ...(data.flags ?? {}), [MOD]: { order: o.id } }; if (stack) data.system.amount = plan.deliver.amount;
  await to.createEmbeddedDocuments('Item', Array.from({ length: stack ? 1 : plan.deliver.amount }, () => foundry.utils.deepClone(data)), { CPRsplitStack: true });
  await from.deleteEmbeddedDocuments('Item', w.items.map((i) => i.id));
  return { at: 'buyer', name: to.name };
}
/** An NPC has them now: off the Fixer's sheet. Something of his own is written down first (`record`), so a reset can bring it back. */
export async function takeHeld(o, record) { if (isOwn(o)) return giveOwn(o, record); const w = whereIs(o); if (w.at !== 'none') await game.actors.get(w.actorId).deleteEmbeddedDocuments('Item', w.items.map((i) => i.id)); }
/** The deal fell through: they are his own now. Something he had already goes back to where it was. */
export async function release(o) {
  if (isOwn(o)) { await restoreOwn(o); return; }
  for (const a of holders(o)) { const items = a.items.filter((i) => mark(i).hold === o.id); if (items.length) await rename(a, items, o.line.name, { hold: null, kept: o.id }); }
}
const rename = (actor, items, name, flags) => actor.updateEmbeddedDocuments('Item', items.map((i) => ({ _id: i.id, name, ...Object.fromEntries(Object.entries(flags).map(([k, v]) => [`flags.${MOD}.${k}`, v])) })));
