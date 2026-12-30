/**
 * foundry/goods.js — the goods of a deal on the track, as real items. They carry the order's mark (`hold`) and the buyer's name
 * from the moment the dealer is paid, and are found by that mark wherever someone puts them: on the Fixer, in a stash, a car.
 *
 * A list (0.25.0) has its goods in its purchases: they carry the purchase's id, and `part`, which thing of the list it is. Everything asked about the list here is
 * asked about each of those, and moved one by one; each finds out for itself whether it has moved already.
 */
import { MOD } from './config.js';
import { findOrder } from './store.js';
import { isOwn, ownHeld, deliverOwn, giveOwn, restoreOwn, thirdParty, ownTrouble, ownMoved } from './own.js';
import { isLoaded, isPlace, pastOf } from '../core/own.js';
import { isList } from '../core/requisition.js';
import { judge } from '../core/handover.js';
import { onHim } from '../core/deal.js';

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
/** Everyone who may have them: the two, then crewmates, stashes and cars, then the rest of the city. */
function* holders(o) {
  const own = [o.fixerActorId, o.customerActorId].map((id) => id && game.actors.get(id)).filter(Boolean); yield* own;
  const rest = []; for (const a of game.actors) if (!own.includes(a)) { if (a.type === 'character' || isPlace(a)) yield a; else rest.push(a); } yield* rest;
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
/** Where someone stands in this deal. 'away': on somebody it can't be handed over from (a mook, say). */
const sideOf = (o, a) => (a.id === o.fixerActorId ? 'fixer' : a.id === o.customerActorId ? 'buyer' : a.type === 'character' || isPlace(a) ? 'place' : 'away');
const spotOf = (o, actor, items) => ({ at: sideOf(o, actor), how: isPlace(actor) ? 'in' : 'with', actorId: actor.id, name: actor.name, n: amountOf(items), items });
/** Every one of these things that carries its mark, wherever it lies: for each of `list` its spots, the Fixer's first. All of it in one walk through the actors. */
function spotsOf(list, keys = ['hold']) {
  const out = list.map(() => []); if (!list.length) return out;
  for (const a of holders(list[0])) { const got = [...a.items].filter((i) => keys.some((k) => mark(i)[k])); if (got.length) list.forEach((o, k) => { const items = got.filter((i) => carries(o, i, keys)); if (items.length) out[k].push(spotOf(o, a, items)); }); }
  return out;
}
const wantOf = (o) => o.line.qty * (o.line.unitSize ?? 1);
/** Something is loaded or built into it, where that matters: moving it by hand would lose that. */
const stuckAt = (o, s) => (isOwn(o) ? s.items.some((i) => isLoaded(i, [...(game.actors.get(s.actorId)?.items ?? [])])) : s.at === 'fixer' && s.items.some(loaded));
function placeOf(o, spots) {
  const w = spots.find((s) => s.n >= wantOf(o)); if (w) return { ...w, stuck: stuckAt(o, w) };
  return { at: spots.length ? 'part' : 'none', how: null, actorId: null, name: null, stuck: false, items: [] };
}
/** Where all of the goods are now: { at: 'fixer' | 'buyer' | 'place' | 'away' | 'none' | 'part', actorId, name, stuck, items }. 'none': not one with a mark; 'part': some, but not all of it in one place. */
export function whereIs(o) {
  if (!isList(o)) return placeOf(o, spotsOf([o])[0]);
  const list = pieces(o), spots = spotsOf(list), all = list.map((p, k) => ({ ...placeOf(p, spots[k]), piece: p })), at = new Set(all.map((w) => w.at)), names = [...new Set(all.map((w) => w.name).filter(Boolean))];
  return { at: !all.length ? 'none' : at.size === 1 ? all[0].at : at.has('none') || at.has('part') ? 'part' : 'place', how: all[0]?.how, actorId: null, name: names.join(' and ') || null, stuck: all.some((w) => w.stuck), items: all.flatMap((w) => w.items), all };
}
/**
 * Is all of it there to change hands? The one answer to that (core/handover.js), for every window and for the settlement. A player's window knows less of an
 * order than the records say, so it is always asked of the records: what comes back names things, numbers and places, never a supplier.
 * `moved`: part of it may have reached the buyer already (a browser died in between), and that counts as there.
 */
export function handover(o0, { moved = false } = {}) {
  const o = o0.claim?.plan ? o0 : findOrder(o0.id) ?? o0, list = isList(o) ? pieces(o) : [o], spots = spotsOf(list), gone = moved ? spotsOf(list, ['order']) : null;
  const out = list.map((p, k) => { const own = isOwn(p) || p.source?.kind === 'own', w = placeOf(p, spots[k]), want = wantOf(p);
    return { id: p.part ?? p.line.id ?? o.id, name: p.line.name, want, own, spots: spots[k], stuck: w.stuck, stack: spots[k].some((s) => s.items.some((i) => i.system?.amount !== undefined)), why: own ? ownTrouble(p, { moved }) : null, moved: moved && (own ? ownMoved(p) : gone[k].some((s) => s.n >= want)) }; });
  if (isList(o)) for (const l of o.lines) if (!out.some((p) => p.id === l.id)) out.push({ id: l.id, name: l.name, want: l.qty * (l.unitSize ?? 1), own: false, spots: [], stuck: false, why: null, moved: false }); // nothing was bought for it: not there, whatever the rest says
  return judge(out, { npc: !!o.npc });
}
/** For a list or a pop-up: 'ok', 'bad' (something is missing: nobody can say ready or pay), 'hand' (not one of them can be found: only the buyer can say that he has them), or null when it is not about that. */
export const goodsState = (o) => { if (!onHim(o)) return null; const c = handover(o); return c.ok ? 'ok' : c.byHand ? 'hand' : 'bad'; };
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
  const to = game.actors.get(o.customerActorId), w = whereIs(o), given = to.items.some((i) => carries(o, i, ['order'])), from = game.actors.get(o.fixerActorId);
  if (given) { await takeOff(o, from); await release(o); return { at: 'buyer', name: to.name }; } // a browser died in between: finish it
  const lies = spotsOf([o], ['order'])[0].find((s) => s.n >= wantOf(o)); if (lies) { await release(o); return { at: lies.at, name: lies.name, how: lies.how }; }
  if (w.at === 'none') return { at: 'none', name: null }; // from hand to hand, and somebody said so (executor.js asks)
  if (w.at === 'part') throw new Error(`Not all of the ${o.line.name} is there.`);
  if (w.at !== 'fixer') { await rename(game.actors.get(w.actorId), w.items, plan.deliver.name, { hold: null, order: o.id }); await release(o); return { at: w.at, name: w.name, how: w.how }; }
  const doc = await fromUuid(plan.deliver.uuid); if (!doc) throw new Error('The item is no longer in the catalogue.');
  const stack = doc.system?.amount !== undefined, data = doc.toObject(); delete data._id; data.flags = { ...(data.flags ?? {}), [MOD]: { order: o.id, ...(o.part ? { part: o.part } : {}) } }; if (stack) data.system.amount = plan.deliver.amount;
  await to.createEmbeddedDocuments('Item', Array.from({ length: stack ? 1 : plan.deliver.amount }, () => foundry.utils.deepClone(data)), { CPRsplitStack: true });
  await takeOff(o, from); await release(o);
  return { at: 'buyer', name: to.name };
}
/**
 * As many as were asked for come off this sheet. Should there be more with the mark than that, the rest is let go first and stays where it is, so a
 * browser that dies in between leaves exactly what still has to go, and the next one takes that.
 */
async function takeOff(o, actor) {
  let need = wantOf(o); const go = [], stay = [], cut = [];
  for (const i of actor?.items.filter((x) => carries(o, x, ['hold'])) ?? []) { const n = amountOf([i]); if (need <= 0) stay.push(i); else if (n <= need) { go.push(i); need -= n; } else { cut.push({ _id: i.id, name: o.line.name, 'system.amount': n - need, [`flags.${MOD}.hold`]: null, [`flags.${MOD}.kept`]: o.id }); need = 0; } }
  if (stay.length || cut.length) await actor.updateEmbeddedDocuments('Item', [...cut, ...stay.map((i) => ({ _id: i.id, name: o.line.name, [`flags.${MOD}.hold`]: null, [`flags.${MOD}.kept`]: o.id }))]);
  if (go.length) await actor.deleteEmbeddedDocuments('Item', go.map((i) => i.id));
}
/** An NPC has them now: off the Fixer's sheet. Something of his own is written down first (`record`), so a reset can bring it back. */
export async function takeHeld(o, record) { if (isList(o)) { for (const p of pieces(o)) await takeHeld(p, (gift) => record(gift, p.id)); return; } if (isOwn(o)) return giveOwn(o, record); const w = whereIs(o); if (w.at !== 'none') await takeOff(o, game.actors.get(w.actorId ?? o.fixerActorId)); await release(o); }
/** The deal fell through: they are his own now. Something he had already goes back to where it was. */
export async function release(o) {
  if (isList(o)) { for (const b of brought(o)) await release(b); return; }
  if (o.lines?.length > 1) { for (const l of o.lines) await release({ ...o, line: l, part: l.id, lines: undefined }); return; }
  if (isOwn(o)) { await restoreOwn(o); return; }
  for (const a of holders(o)) { const items = a.items.filter((i) => carries(o, i, ['hold'])); if (items.length) await rename(a, items, o.line.name, { hold: null, kept: o.id }); }
}
const rename = (actor, items, name, flags) => actor.updateEmbeddedDocuments('Item', items.map((i) => ({ _id: i.id, name, ...Object.fromEntries(Object.entries(flags).map(([k, v]) => [`flags.${MOD}.${k}`, v])) })));
