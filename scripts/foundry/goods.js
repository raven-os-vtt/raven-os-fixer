/**
 * foundry/goods.js — the goods of a deal on the track, as real items. They carry the order's mark (`hold`) and the buyer's name
 * from the moment the dealer is paid, and are found by that mark wherever someone puts them: on the Fixer, in a stash, a car.
 *
 * A list (0.25.0) has its goods in its purchases: they carry the purchase's id, and `part`, which thing of the list it is. Everything asked about the list here is
 * asked about each of those, and moved one by one; each finds out for itself whether it has moved already.
 *
 * In parts (0.26.0): what he bought waits under the mark of its purchase until he brings some of it to the client. Then exactly those get the mark of the delivery
 * (`hold`: the delivery, `from`: the purchase they came out of), so the rest is never touched, and a browser that dies half-way finds them again.
 */
import { MOD } from './config.js';
import { findOrder } from './store.js';
import { isOwn, ownHeld, deliverOwn, giveOwn, restoreOwn, recallOwn, thirdParty, ownTrouble, ownMoved } from './own.js';
import { isLoaded, isPlace, pastOf } from '../core/own.js';
import { isList, isDrop, linesOf, dropGiven, dropLive, dropLost } from '../core/requisition.js';
import { lotsOf } from '../core/job.js';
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
/** A list or a delivery: several things, each asked about by itself. */
const many = (o) => isList(o) || isDrop(o);
/** The things of one delivery: ordinary goods, thing by thing, under the delivery's own mark, and his own things under that of their purchase. */
function dropPieces(d) {
  const job = findOrder(d.jobId), of = (u) => job?.buys.find((b) => b.id === u.from), own = d.units.filter((u) => of(u)?.claim?.plan?.own), rest = d.units.filter((u) => !own.includes(u));
  return [...d.lines.flatMap((l) => { const lots = rest.filter((u) => u.part === l.id), qty = lots.reduce((n, u) => n + u.qty, 0); return qty ? [{ ...d, jobId: null, lines: undefined, line: { ...l, qty }, part: l.id, lots }] : []; }),
    ...own.map((u) => { const b = of(u); return { ...forClient(d, b), line: b.lines[0], part: null, lines: undefined }; })];
}
const parts = (o) => (isDrop(o) ? dropPieces(o) : pieces(o));
const buyerName = (o) => (o.npc ? o.npc.name : game.actors.get(o.customerActorId)?.name ?? 'the buyer').split(' (')[0];
/** Everyone who may have them: the two, then crewmates, stashes and cars, then the rest of the city. */
function* holders(o) {
  const own = [o.fixerActorId, o.customerActorId].map((id) => id && game.actors.get(id)).filter(Boolean); yield* own;
  const rest = []; for (const a of game.actors) if (!own.includes(a)) { if (a.type === 'character' || isPlace(a)) yield a; else rest.push(a); } yield* rest;
}
const carries = (o, i, keys) => { const m = mark(i); return keys.some((k) => m[k] === o.id) && (!o.part || !m.part || m.part === o.part); };
/** Everything with this order's mark, wherever it is: [{ actorId, ids, name, amount, stuck }]. For a reset. */
export function heldOf(o) {
  if (isDrop(o)) return dropHeld(o);
  if (isList(o)) return [...brought(o).flatMap(heldOf), ...(o.drops ?? []).flatMap((d) => dropPieces(d).filter((p) => !isOwn(p)).flatMap(heldOf))];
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
  if (isDrop(o)) { const own = dropPieces(o).filter(isOwn), all = [...tiedTo({ ...o, jobId: null, lines: undefined, npc: true, steps: { stock: true, item: true } }, orders, held), ...own.flatMap((p) => tiedTo({ ...p, gone: true }, orders, heldOf(p)))].filter((x) => !x.unsure); return [...new Map(all.map((x) => [`${x.order}/${x.name}`, x])).values()]; }
  if (isList(o)) { const went = new Set((o.drops ?? []).flatMap((d) => d.units.map((u) => u.from))), all = [...brought(o).flatMap((b) => tiedTo({ ...b, gone: o.steps.item || went.has(b.id), ...(went.has(b.id) ? { npc: b.npc ?? true } : {}) }, orders, heldOf(b))), ...(o.drops ?? []).filter(dropGiven).flatMap((d) => tiedTo(d, orders, []))].filter((x) => !o.buys.some((b) => b.id === x.order) && !(o.drops ?? []).some((d) => d.id === x.order)); return [...new Map(all.map((x) => [`${x.order}/${x.name}`, x])).values()]; }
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
  if (!many(o)) return placeOf(o, spotsOf([o])[0]);
  const list = parts(o), spots = spotsOf(list), all = list.map((p, k) => ({ ...placeOf(p, spots[k]), piece: p })), at = new Set(all.map((w) => w.at)), names = [...new Set(all.map((w) => w.name).filter(Boolean))];
  return { at: !all.length ? 'none' : at.size === 1 ? all[0].at : at.has('none') || at.has('part') ? 'part' : 'place', how: all[0]?.how, actorId: null, name: names.join(' and ') || null, stuck: all.some((w) => w.stuck), items: all.flatMap((w) => w.items), all };
}
/**
 * Is all of it there to change hands? The one answer to that (core/handover.js), for every window and for the settlement. A player's window knows less of an
 * order than the records say, so it is always asked of the records: what comes back names things, numbers and places, never a supplier.
 * `moved`: part of it may have reached the buyer already (a browser died in between), and that counts as there.
 */
export function handover(o0, { moved = false } = {}) {
  const o = o0.claim?.plan && !o0.self ? o0 : findOrder(o0.self ?? o0.id) ?? o0; if (isDrop(o) && (o.byHand || !o.steps.stock)) return judge(beforehand(o), { npc: !!o.npc });
  const list = many(o) ? parts(o) : [o], spots = spotsOf(list), gone = moved ? spotsOf(list, ['order']) : null;
  const out = list.map((p, k) => { const own = isOwn(p) || p.source?.kind === 'own', w = placeOf(p, spots[k]), want = wantOf(p);
    return { id: p.part ?? p.line.id ?? o.id, name: p.line.name, want, own, spots: spots[k], stuck: w.stuck, stack: spots[k].some((s) => s.items.some((i) => i.system?.amount !== undefined)), why: own ? ownTrouble(p, { moved }) : null, moved: moved && (own ? ownMoved(p) : gone[k].some((s) => s.n >= want)) }; });
  if (isList(o)) for (const l of linesOf(o)) { const short = l.qty * (l.unitSize ?? 1) - out.filter((p) => p.id === l.id || list[out.indexOf(p)]?.line.id === l.id).reduce((n, p) => n + p.want, 0); if (short > 0) out.push({ id: out.some((p) => p.id === l.id) ? `${l.id}+` : l.id, name: l.name, want: short, own: false, spots: [], stuck: false, why: null, moved: false }); } // nothing was bought for it: not there, whatever the rest says
  return judge(out, { npc: !!o.npc });
}
/**
 * A delivery that has not begun, asked of the goods as they wait: is there one place with enough of everything? Said to have gone from hand to hand (`byHand`),
 * it is the other way round: as many as that have to be missing.
 */
function beforehand(d) {
  const job = findOrder(d.jobId), lots = lotsOf(job), size = (l) => l.unitSize ?? 1;
  return dropPieces(d).map((p) => {
    if (isOwn(p)) { const w = placeOf(p, spotsOf([p])[0]); return { id: p.line.id, name: p.line.name, want: wantOf(p), own: true, spots: [], stuck: w.stuck, stack: false, why: ownTrouble(p), moved: false }; }
    const from = p.lots.map((u) => ({ u, spots: spotsOf([lotPiece(job, u)])[0], free: lots.find((l) => l.part === u.part && l.from === u.from)?.free ?? 0 })), by = new Map(); let gone = 0;
    for (const { u, spots, free } of from) { const want = u.qty * size(p.line), there = spots.reduce((n, s) => n + s.n, 0); gone += Math.min(want, Math.max(0, (free + (dropLive(d) ? u.qty : 0)) * size(p.line) - there));
      for (const s of spots) { const x = by.get(s.actorId); if (x) { x.n += Math.min(s.n, want); x.items.push(...s.items); } else by.set(s.actorId, { ...s, n: Math.min(s.n, want), items: [...s.items] }); } }
    const want = wantOf(p); let spots = [...by.values()]; if (d.byHand) { let back = want - gone; spots = back > 0 ? spots.map((s) => { const n = Math.min(s.n, back); back -= n; return { ...s, n }; }).filter((s) => s.n) : []; }
    return { id: p.line.id, name: p.line.name, want, own: false, spots, stuck: !d.byHand && spots.some((s) => s.n >= want && s.at === 'fixer' && s.items.some(loaded)), stack: spots.some((s) => s.items.some((i) => i.system?.amount !== undefined)), why: null, moved: false, back: !!d.byHand && spots.length > 0 };
  });
}
/** Some units of a purchase, as they wait under its mark. */
const lotPiece = (job, u) => { const b = job.buys.find((x) => x.id === u.from); return { ...forClient(job, b), line: { ...b.lines.find((l) => l.id === u.part), qty: u.qty }, part: b.lines.length > 1 ? u.part : null, lines: undefined }; };
/** For the page where he picks what to bring: every lot he still has, and how many of it can be found and where. `why`: what keeps something of his own from going. */
export function lotsNow(job0) {
  const job = job0.claim?.plan ? job0 : findOrder(job0.id) ?? job0, lots = lotsOf(job).filter((l) => l.free > 0), spots = spotsOf(lots.map((l) => lotPiece(job, { ...l, qty: l.free })));
  return lots.map((l, k) => { const size = l.line.unitSize ?? 1, found = spots[k].reduce((n, s) => n + s.n, 0), best = Math.max(0, ...spots[k].filter((s) => (job.npc ? s.at === 'fixer' : s.at !== 'away')).map((s) => s.n)), why = l.own ? ownTrouble(lotPiece(job, { ...l, qty: l.free })) : null;
    return { ...l, found: Math.floor(found / size), ready: l.own ? (why ? 0 : l.free) : Math.min(l.free, Math.floor(best / size)), why, places: spots[k].map((s) => ({ at: s.at, how: s.how, name: s.name, n: Math.floor(s.n / size) })) }; });
}
/**
 * A delivery begins: these units get its mark, all of a thing from one place. Of a stack only as many as go: the stack is made smaller first and says for whom, so
 * whoever carries on after a crash makes the missing part, and only once.
 */
export async function assign(d) {
  if (d.byHand) return; const job = findOrder(d.jobId), made = (a, u) => [...a.items].filter((i) => mark(i).hold === d.id && mark(i).part === u.part && mark(i).from === u.from);
  for (const p of dropPieces(d).filter((x) => !isOwn(x))) {
    const size = p.line.unitSize ?? 1, begun = [...game.actors].find((a) => p.lots.some((u) => made(a, u).length || [...a.items].some((i) => mark(i).cuts?.[d.id] && mark(i).part === u.part)));
    const ok = beforehand({ ...d, units: d.units.filter((u) => p.lots.includes(u)), lines: [p.line], byHand: false })[0].spots.find((s) => s.n >= wantOf(p) && (d.npc ? s.at === 'fixer' : s.at !== 'away')), a = begun ?? game.actors.get(ok?.actorId); if (!a) throw new Error(`Not all of the ${p.line.name} is in one place any more.`);
    for (const u of p.lots) {
      for (const i of [...a.items].filter((x) => mark(x).cuts?.[d.id] && mark(x).hold === u.from && mark(x).part === u.part)) if (!made(a, u).some((x) => mark(x).cutOf === i.id)) await part(a, i, mark(i).cuts[d.id], { hold: d.id, from: u.from, part: u.part, cutOf: i.id });
      let need = u.qty * size - amountOf(made(a, u)); if (need <= 0) continue; const one = lotPiece(job, u), list = [...a.items].filter((i) => carries(one, i, ['hold'])).sort((x, y) => (amountOf([y]) === need) - (amountOf([x]) === need)), whole = [];
      for (const i of list) { const n = amountOf([i]); if (need <= 0) break; if (n <= need) { whole.push(i); need -= n; } else { await a.updateEmbeddedDocuments('Item', [{ _id: i.id, 'system.amount': n - need, [`flags.${MOD}.cuts.${d.id}`]: need }]); await part(a, i, need, { hold: d.id, from: u.from, part: u.part, cutOf: i.id }); need = 0; } }
      if (need > 0) throw new Error(`Not all of the ${p.line.name} is in one place any more.`);
      if (whole.length) await a.updateEmbeddedDocuments('Item', whole.map((i) => ({ _id: i.id, [`flags.${MOD}.hold`]: d.id, [`flags.${MOD}.from`]: u.from, [`flags.${MOD}.part`]: u.part })));
    }
  }
}
/** A part of a stack as a stack of its own, beside it. */
async function part(a, i, n, flags) { const data = typeof i.toObject === 'function' ? i.toObject() : structuredClone(i); delete data._id; data.system.amount = n; const m = { ...(data.flags?.[MOD] ?? {}) }; delete m.cuts; data.flags = { ...(data.flags ?? {}), [MOD]: { ...m, ...flags } }; await a.createEmbeddedDocuments('Item', [data], { CPRsplitStack: true }); }
/** The delivery came to nothing: what is still marked for it waits with the rest again. */
async function unassign(d, note = false) {
  for (const a of holders(d)) { const items = [...a.items].filter((i) => mark(i).hold === d.id); if (items.length) await a.updateEmbeddedDocuments('Item', items.map((i) => ({ _id: i.id, [`flags.${MOD}.hold`]: mark(i).from, [`flags.${MOD}.from`]: null, ...(note ? { [`flags.${MOD}.back`]: `${d.id}/${i.id}` } : {}) }))); }
}
/** Did the goods of this delivery leave the sheets with an NPC? Then no item can be taken back, and he gets the same again from the catalogue. */
const npcTook = (d) => !!d.npc && (!!d.steps.wallet || ['robbed', 'gone'].includes(d.ended?.how));
/** What taking one delivery back would move: { actorId, ids, name, amount, stuck, third, recall }. It goes to the Fixer again, set aside for the client as before. */
function dropHeld(d) {
  return dropPieces(d).flatMap((p) => {
    if (isOwn(p)) return ownHeld(p).filter((h) => h.gift || !!npcTook(d) || d.steps.wallet).map(({ from, stays, ...h }) => ({ ...h, back: false, recall: true, own: true }));
    const out = heldOf(p).map((h) => ({ ...h, recall: true })), left = npcTook(d) ? wantOf(p) - out.reduce((n, h) => n + h.amount, 0) : 0; return left > 0 ? [...out, { actorId: d.fixerActorId, ids: [], name: p.line.name, amount: left, stuck: false, recall: true, gift: true }] : out;
  });
}
/** One delivery is taken back: its goods are with the Fixer again, under the mark of the purchase they came from. Safe to run again. */
export async function recall(d) {
  const home = game.actors.get(d.fixerActorId); if (!home) throw new Error('The Fixer is missing.'); await unassign(d, true); // what never left counts as back already
  for (const p of dropPieces(d)) {
    if (isOwn(p)) { if (d.steps.wallet || npcTook(d)) await recallOwn(p); continue; }
    const size = p.line.unitSize ?? 1, back = (u) => amountOf([...game.actors].flatMap((a) => [...a.items]).filter((i) => mark(i).back?.startsWith(`${d.id}/`) && mark(i).hold === u.from && mark(i).part === u.part)), room = p.lots.map((u) => ({ u, n: u.qty * size - back(u) }));
    const next = (n) => { const x = room.find((r) => r.n > 0) ?? room[0]; x.n -= n; return x.u.from; };
    for (const a of holders(d)) for (const i of [...a.items].filter((x) => mark(x).order === d.id && mark(x).part === p.part)) {
      const key = `${d.id}/${i.id}`, done = [...home.items].some((x) => mark(x).back === key);
      if (a.id !== d.customerActorId) { await rename(a, [i], `${p.line.name} (for ${buyerName(d)})`, { order: null, hold: next(amountOf([i])), back: key }); continue; } // it was left in a stash: it stays there
      if (!done) { const data = typeof i.toObject === 'function' ? i.toObject() : structuredClone(i); delete data._id; data.name = `${p.line.name} (for ${buyerName(d)})`; data.flags = { ...(data.flags ?? {}), [MOD]: { hold: next(amountOf([i])), part: p.part, back: key } }; await home.createEmbeddedDocuments('Item', [data], { CPRsplitStack: true }); }
      await a.deleteEmbeddedDocuments('Item', [i.id]);
    }
    if (!npcTook(d)) continue; const doc = await fromUuid(goodOf(p).uuid); if (!doc) throw new Error('The item is no longer in the catalogue.');
    for (const u of p.lots) { const n = u.qty * size - back(u); if (n <= 0) continue;
      const stack = doc.system?.amount !== undefined, data = doc.toObject(); delete data._id; holdData(d)(data); data.flags = { ...(data.flags ?? {}), [MOD]: { hold: u.from, part: u.part, back: `${d.id}/${u.from}` } }; if (stack) data.system.amount = n;
      await home.createEmbeddedDocuments('Item', Array.from({ length: stack ? 1 : n }, () => foundry.utils.deepClone(data)), { CPRsplitStack: true }); }
  }
}
/** For a list or a pop-up: 'ok', 'bad' (something is missing: nobody can say ready or pay), 'hand' (not one of them can be found: only the buyer can say that he has them), or null when it is not about that. */
export const goodsState = (o) => { if (!onHim(o)) return null; const c = handover(o); return c.ok ? 'ok' : c.byHand ? 'hand' : 'bad'; };
/** The buyer's name on it, so it doesn't blend in with his own gear. */
export const holdData = (o) => { const who = buyerName(o); return (data) => { data.name = `${data.name} (for ${who})`; }; };
/** What the purchase of this one thing brought, from its claim. */
const goodOf = (p) => p.claim.plan.goods.find((g) => g.part === p.line.id);
/** Deal done: from the Fixer to the buyer, or left where it is. Safe to run again. Returns { at, name } for the receipt. */
export async function moveHeld(o, plan) {
  if (many(o)) {
    const went = []; for (const p of parts(o)) went.push({ line: p.line.name, ...(await moveHeld(p, isOwn(p) ? null : { deliver: goodOf(p) })) });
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
export async function takeHeld(o, record) { if (many(o)) { for (const p of parts(o)) await takeHeld(p, (gift) => record(gift, p.id)); return; } if (isOwn(o)) return giveOwn(o, record); const w = whereIs(o); if (w.at !== 'none') await takeOff(o, game.actors.get(w.actorId ?? o.fixerActorId)); await release(o); }
/** The deal fell through: they are his own now. Something he had already goes back to where it was. */
export async function release(o) {
  if (isDrop(o)) return unassign(o);
  if (isList(o)) { // what the client has had already stays theirs
    for (const d of o.drops ?? []) await unassign(d); const had = new Set((o.drops ?? []).filter((d) => dropGiven(d) || dropLost(d)).flatMap((d) => d.units.map((u) => u.from)));
    for (const b of brought(o)) if (!(isOwn(b) && had.has(b.id))) await release(b); return; }
  if (o.lines?.length > 1) { for (const l of o.lines) await release({ ...o, line: l, part: l.id, lines: undefined }); return; }
  if (isOwn(o)) { await restoreOwn(o); return; }
  for (const a of holders(o)) { const items = a.items.filter((i) => carries(o, i, ['hold'])); if (items.length) await rename(a, items, o.line.name, { hold: null, kept: o.id }); }
}
const rename = (actor, items, name, flags) => actor.updateEmbeddedDocuments('Item', items.map((i) => ({ _id: i.id, name, ...Object.fromEntries(Object.entries(flags).map(([k, v]) => [`flags.${MOD}.${k}`, v])) })));
