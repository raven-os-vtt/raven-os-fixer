/**
 * foundry/goods.js — the goods of a deal on the track, as real items. They carry the order's mark (`hold`) and the buyer's name
 * from the moment the dealer is paid, and are found by that mark wherever someone puts them: on the Fixer, in a stash, a car.
 *
 * A list (0.25.0) has its goods in its purchases: they carry the purchase's id, and `part`, which thing of the list it is. Everything asked about the list here is
 * asked about each of those, and moved one by one; each finds out for itself whether it has moved already.
 */
import { MOD } from './config.js';
import { isOwn, ownHeld, deliverOwn, giveOwn, restoreOwn, thirdParty } from './own.js';
import { isLoaded, isPlace, pastOf } from '../core/own.js';
import { isList } from '../core/requisition.js';

const mark = (i) => i.flags?.[MOD] ?? {};
const amountOf = (items) => items.reduce((n, i) => n + (Number.isFinite(Number(i.system?.amount)) && i.system?.amount !== undefined ? Number(i.system.amount) : 1), 0);
/** Something of its own inside (a loaded magazine, an attachment): moving it by hand would lose that. */
const loaded = (i) => (i.system?.installedItems?.list?.length ?? 0) > 0;
/** A purchase as an order for the client of its list: who it is for, and who may have it by now. */
export const forClient = (o, b) => ({ ...b, customerActorId: o.customerActorId, customerUserId: o.customerUserId, npc: o.npc, hands: o.hands });
/** The purchases of a list that brought goods. */
const brought = (o) => o.buys.filter((b) => b.steps.stock || b.claim).map((b) => forClient(o, b));
/** One thing of a purchase, asked about as if it were the whole order. */
const pieces = (o) => o.buys.filter((b) => b.state === 'delivered').flatMap((b) => b.lines.map((l) => ({ ...forClient(o, b), line: l, part: b.lines.length > 1 ? l.id : null, lines: undefined })));
const buyerName = (o) => (o.npc ? o.npc.name : game.actors.get(o.customerActorId)?.name ?? 'the buyer').split(' (')[0];
/** Everyone who may have them: the two, then stashes and cars. Asked often, so not the whole city. */
function* holders(o) {
  const own = [o.fixerActorId, o.customerActorId].map((id) => id && game.actors.get(id)).filter(Boolean); yield* own;
  for (const a of game.actors) if (!own.includes(a) && (a.type === 'character' || isPlace(a))) yield a;
}
const carries = (o, i, keys) => { const m = mark(i); return keys.some((k) => m[k] === o.id) && (!o.part || !m.part || m.part === o.part); };
/** Everything with this order's mark, wherever it is: [{ actorId, ids, name, amount, stuck }]. For a reset. */
export function heldOf(o) {
  if (isList(o)) return brought(o).flatMap(heldOf);
  if (o.lines?.length > 1) return o.lines.flatMap((l) => heldOf({ ...o, line: l, part: l.id, lines: undefined }));
  if (isOwn(o)) return ownHeld(o);
  const out = [];
  for (const a of holders(o)) { const items = a.items.filter((i) => carries(o, i, ['hold', 'order', 'extra', 'kept'])); if (items.length) out.push({ actorId: a.id, ids: items.map((i) => i.id), name: o.line.name, amount: amountOf(items), stuck: items.some(loaded), third: thirdParty(o, a) }); }
  return out;
}
/** Are some of the goods this deal brought missing? What an NPC took is not. */
function missing(o, held) {
  if (!o.steps.stock) return false; const size = o.line.unitSize ?? 1;
  if (o.lines && !isOwn(o)) return held.reduce((n, h) => n + h.amount, 0) < (o.npc && o.gone ? 0 : o.lines.reduce((n, l) => n + l.qty * (l.unitSize ?? 1), 0)) + (o.steps.extra ? o.lines.find((l) => l.id === o.extraPart)?.unitSize ?? 1 : 0);
  return isOwn(o) ? held.length < o.claim.plan.own.items.length : held.reduce((n, h) => n + h.amount, 0) < (o.npc && o.steps.item ? 0 : o.line.qty * size) + (o.steps.extra ? size : 0);
}
/**
 * Goods of this deal that went on into another one, however many deals ago: sold on, the free one, or what he kept of a deal that ended.
 * [{ name, order, line, who, unsure? }]. That other deal has been paid for them, so they are not this one's to take back any more. A deal that was
 * itself taken back gave them up. `unsure`: goods of this deal are missing, and there is one of the kind whose marks don't say where it came from.
 */
export function tiedTo(o, orders, held) {
  if (isList(o)) { const all = brought(o).flatMap((b) => tiedTo({ ...b, gone: o.steps.item }, orders, heldOf(b))).filter((x) => !o.buys.some((b) => b.id === x.order)); return [...new Map(all.map((x) => [`${x.order}/${x.name}`, x])).values()]; }
  const out = new Map(), maybe = new Map(), gone = !o.began && missing(o, held);
  const look = (i, at) => {
    const m = mark(i), x = at ? orders.find((y) => y.id === at) : null; if (at === o.id || x?.state === 'refunded') return;
    const { deals, gap } = pastOf({ ...m, order: at === m.order ? null : m.order, hold: at }), of = { order: at, name: i.name, line: x?.line.name ?? null, who: x ? buyerName(x) : null };
    if (deals.includes(o.id)) { if (at) out.set(at, of); } else if (gap && gone && (o.lines ?? [o.line]).some((l) => l.type === i.type)) maybe.set(at, { ...of, unsure: true });
  };
  for (const a of game.actors) for (const i of a.items) { const m = mark(i); if (m.own || m.doubt || m.extra || m.kept) look(i, m.hold ?? m.order ?? null); }
  for (const x of orders) for (const g of x.gave?.items ?? []) if (g.data?.[0]) look(g.data[0], x.id); // an NPC has it: only the record knows
  return [...out.values(), ...(out.size ? [] : maybe.values())];
}
/**
 * The same for the client of a list: his browser is told of no purchase (core/orders.js, forPlayer), but the things themselves carry the mark of the job
 * and of the line. Without this his "Pay" would say that the goods are nowhere, and that means: he has them already.
 */
function unseen(o) {
  const ours = (i, l) => { const m = mark(i); return typeof m.hold === 'string' && m.hold.startsWith(`${o.id}-`) && (m.part === l.id || m.hold.startsWith(`${o.id}-own_${l.id}-`)); };
  return o.lines.map((line) => { for (const a of holders(o)) { const items = a.items.filter((i) => ours(i, line)); if (!items.length || amountOf(items) < line.qty * (line.unitSize ?? 1)) continue;
    return { at: a.id === o.fixerActorId ? 'fixer' : a.id === o.customerActorId ? 'buyer' : 'place', how: a.type === 'character' ? 'with' : 'in', actorId: a.id, name: a.name, stuck: false, items, own: mark(items[0]).hold.includes('-own_'), piece: { line } }; }
    return { at: 'none', actorId: null, name: null, stuck: false, items: [], own: false, piece: { line } }; });
}
/** Where all of the goods are now: { at: 'fixer' | 'buyer' | 'place' | 'none', actorId, name, stuck, items }. */
export function whereIs(o) {
  if (isList(o)) {
    const all = !o.buys.length && o.steps.stock ? unseen(o) : pieces(o).map((p) => ({ ...whereIs(p), piece: p, own: isOwn(p) || p.source?.kind === 'own' })), at = new Set(all.map((w) => w.at)), names = [...new Set(all.map((w) => w.name).filter(Boolean))], lost = all.filter((w) => w.at === 'none');
    return { at: lost.length || !all.length ? 'none' : at.size === 1 ? all[0].at : 'place', how: all[0]?.how, actorId: null, name: names.join(' and ') || null, stuck: all.some((w) => w.stuck), items: all.flatMap((w) => w.items), all, lost: lost.map((w) => w.piece.line.name), part: lost.length > 0 && lost.length < all.length, stuckOn: all.find((w) => w.stuck)?.piece.line.name ?? null };
  }
  const want = o.line.qty * (o.line.unitSize ?? 1);
  for (const a of holders(o)) { const items = a.items.filter((i) => carries(o, i, ['hold'])); if (!items.length || amountOf(items) < want) continue;
    return { at: a.id === o.fixerActorId ? 'fixer' : a.id === o.customerActorId ? 'buyer' : 'place', how: a.type === 'character' ? 'with' : 'in', actorId: a.id, name: a.name, stuck: isOwn(o) ? items.some((i) => isLoaded(i, [...a.items])) : a.id === o.fixerActorId && items.some(loaded), items }; }
  return { at: 'none', actorId: null, name: null, stuck: false, items: [] };
}
/** The buyer's name on it, so it doesn't blend in with his own gear. */
export const holdData = (o) => { const who = buyerName(o); return (data) => { data.name = `${data.name} (for ${who})`; }; };
/** What the purchase of this one thing brought, from its claim. */
const goodOf = (p) => p.claim.plan.goods.find((g) => g.part === p.line.id);
/** Deal done: from the Fixer to the buyer, or left where it is. Safe to run again. Returns { at, name } for the receipt. */
export async function moveHeld(o, plan) {
  if (isList(o)) {
    const went = []; for (const p of pieces(o)) went.push({ line: p.line.name, ...(await moveHeld(p, isOwn(p) ? null : { deliver: goodOf(p) })) });
    const elsewhere = went.filter((x) => x.at === 'place'), names = [...new Set(elsewhere.map((x) => x.name))]; return { ...(elsewhere.length ? { at: 'place', name: names.join(' and '), how: elsewhere[0].how } : { at: went.some((x) => x.at === 'none') ? 'none' : 'buyer', name: game.actors.get(o.customerActorId)?.name ?? null }), all: went };
  }
  if (isOwn(o)) return deliverOwn(o);
  const to = game.actors.get(o.customerActorId), w = whereIs(o), given = to.items.filter((i) => carries(o, i, ['order']));
  const from = game.actors.get(o.fixerActorId), left = from.items.filter((i) => carries(o, i, ['hold']));
  if (given.length) { if (left.length) await from.deleteEmbeddedDocuments('Item', left.map((i) => i.id)); return { at: 'buyer', name: to.name }; } // a browser died in between: finish it
  if (w.at === 'none') return { at: 'none', name: null };
  if (w.at !== 'fixer') { await rename(game.actors.get(w.actorId), w.items, plan.deliver.name, { hold: null, order: o.id }); return { at: w.at, name: w.name, how: w.how }; }
  const doc = await fromUuid(plan.deliver.uuid); if (!doc) throw new Error('The item is no longer in the catalogue.');
  const stack = doc.system?.amount !== undefined, data = doc.toObject(); delete data._id; data.flags = { ...(data.flags ?? {}), [MOD]: { order: o.id, ...(o.part ? { part: o.part } : {}) } }; if (stack) data.system.amount = plan.deliver.amount;
  await to.createEmbeddedDocuments('Item', Array.from({ length: stack ? 1 : plan.deliver.amount }, () => foundry.utils.deepClone(data)), { CPRsplitStack: true });
  await from.deleteEmbeddedDocuments('Item', w.items.map((i) => i.id));
  return { at: 'buyer', name: to.name };
}
/** An NPC has them now: off the Fixer's sheet. Something of his own is written down first (`record`), so a reset can bring it back. */
export async function takeHeld(o, record) { if (isList(o)) { for (const p of pieces(o)) await takeHeld(p, (gift) => record(gift, p.id)); return; } if (isOwn(o)) return giveOwn(o, record); const w = whereIs(o); if (w.at !== 'none') await game.actors.get(w.actorId).deleteEmbeddedDocuments('Item', w.items.map((i) => i.id)); }
/** The deal fell through: they are his own now. Something he had already goes back to where it was. */
export async function release(o) {
  if (isList(o)) { for (const b of brought(o)) await release(b); return; }
  if (o.lines?.length > 1) { for (const l of o.lines) await release({ ...o, line: l, part: l.id, lines: undefined }); return; }
  if (isOwn(o)) { await restoreOwn(o); return; }
  for (const a of holders(o)) { const items = a.items.filter((i) => carries(o, i, ['hold'])); if (items.length) await rename(a, items, o.line.name, { hold: null, kept: o.id }); }
}
const rename = (actor, items, name, flags) => actor.updateEmbeddedDocuments('Item', items.map((i) => ({ _id: i.id, name, ...Object.fromEntries(Object.entries(flags).map(([k, v]) => [`flags.${MOD}.${k}`, v])) })));
