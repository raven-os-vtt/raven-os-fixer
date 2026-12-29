/**
 * foundry/goods.js — the goods of a deal on the track, as real items. They carry the order's mark (`hold`) and the buyer's name
 * from the moment the dealer is paid, and are found by that mark wherever someone puts them: on the Fixer, in a stash, a car.
 */
import { MOD } from './config.js';
import { isOwn, ownHeld, deliverOwn, giveOwn, restoreOwn, thirdParty } from './own.js';
import { isLoaded, isPlace } from '../core/own.js';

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
/**
 * Goods of this deal that went on into another one: the free one he sold on, or what he kept of a deal that ended. [{ name, order, line, who }].
 * That other deal has been paid for them, so they are not this one's to take back any more. A deal that was itself taken back gave them up.
 */
export function tiedTo(o, orders) {
  const out = new Map(), from = (m) => m.extra === o.id || m.kept === o.id || m.own?.before?.order === o.id;
  const add = (id, name) => { if (id === o.id || out.has(id)) return; const x = orders.find((y) => y.id === id); if (x?.state === 'refunded') return; out.set(id, { order: id, name, line: x?.line.name ?? null, who: x ? buyerName(x) : null }); };
  for (const a of game.actors) for (const i of a.items) { const m = mark(i), at = m.hold ?? m.order; if (at && from(m)) add(at, i.name); }
  for (const x of orders) for (const g of x.gave?.items ?? []) { const i = g.data?.[0]; if (i && from(mark(i))) add(x.id, i.name); } // an NPC has it: only the record knows
  return [...out.values()];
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
