/**
 * foundry/own.js — goods a Fixer has already, as the real items they are (0.22.0; the rules are in core/own.js).
 *
 * Nothing here ever makes a copy from the catalogue. An item is set aside where it lies (`hold`, and `own`: where it came from and what
 * it was), and moves once: to the buyer's sheet, or off every sheet to an NPC. Ended or taken back, that same item goes back to its place.
 *
 * Every move writes the new one first, item and fitted parts in ONE request, and takes the old one away after that. A browser that dies in
 * between leaves two for a moment, never none, and the next pass finds both by their marks and finishes. RED's own create and delete
 * on an actor are passed by on purpose: they would copy the fitted parts a second time, and unload or unfit them on the way out.
 * All writes run on a GM's client, under the till (executor.js).
 */
import { MOD } from './config.js';
import { GO_BAG, isPlace, treeOf, isLoaded, amountOf, choicesIn, blocked, changedText, sigOf, fits, partsOf, otherText, ownMark, markBefore } from '../core/own.js';
import { purchaseUnit } from '../core/prices.js';
import { lookup } from './catalogue.js';

const raw = (i) => (typeof i?.toObject === 'function' ? i.toObject() : structuredClone(i));
const listOf = (actor) => (actor?.items ? [...actor.items].map(raw) : []);
const mark = (i) => i?.flags?.[MOD] ?? {};
const Items = () => globalThis.Item?.implementation ?? Item;
const QUIET = Object.freeze({ keepId: true, render: true, cprSkipInstalledProcessing: true, CPRsplitStack: true, rgbKeepTags: true });

/** Is this a place he can take things from: his own sheet, or a stash or vehicle that is his player's too? RED calls every new container a shop until a GM says otherwise. */
export function mayTakeFrom(actor, fixerActorId, userId) {
  if (!actor) return false; if (actor.id === fixerActorId) return true;
  if (!isPlace(actor)) return false;
  if (actor.flags?.[game.system.id]?.['container-type'] === 'shop' || actor.flags?.['pneuma-crewtools']) return false; // for sale, or on a Tech's workbench ("Upgrade Projects")
  const user = game.users.get(userId); return !!user && !!actor.testUserPermission(user, 'OWNER');
}
/** Do other players use this place as well? Then he is asked once more before something leaves it. */
export const isShared = (actor, userId) => actor?.type !== 'character' && [...game.users].some((u) => !u.isGM && u.id !== userId && actor.testUserPermission(u, 'OWNER'));
const needOf = (o, product) => o.line.qty * purchaseUnit(product).size;
/** Everything he could fill this order with, place by place, his own sheet first. For the Fixer's window. */
export function ownChoices(o, product) {
  const out = [], cat = lookup(); if (!o.fixerActorId || o.customerActorId === o.fixerActorId) return out; // the catalogue is loaded by whoever asks: the window, or the executor's facts
  const places = [...game.actors].filter((a) => mayTakeFrom(a, o.fixerActorId, o.fixerUserId)).sort((a, b) => (b.id === o.fixerActorId) - (a.id === o.fixerActorId) || a.name.localeCompare(b.name));
  for (const a of places) {
    if (![...a.items].some((i) => fits(i, product, cat))) continue; // most places have nothing of the kind: look no further there
    for (const c of choicesIn(product, needOf(o, product), listOf(a), { mod: MOD, worn: a.type === 'character', cat })) out.push({ kind: 'own', key: `own:${a.id}:${c.items.map((i) => [i.id, i.n ?? '', i.sig].join('.')).join('+') || 'none'}`, // the thing as it is now: changed, it is another choice
      from: a.id, place: a.id === o.fixerActorId ? 'on you' : `${a.type === 'character' ? 'with' : 'in'} ${a.name}`, shared: isShared(a, o.fixerUserId), ...c });
  }
  return out;
}
/** Places that have some of it but not enough (0.27.0): as many as could go from there in one piece, `some` of them. */
export function ownSome(o, product) {
  const size = purchaseUnit(product).size;
  return ownChoices(o, product).filter((c) => c.no && c.most >= size).flatMap(({ from, most }) => { const some = Math.min(o.line.qty - 1, Math.floor(most / size)); return some < 1 ? [] : ownChoices({ ...o, line: { ...o.line, qty: some } }, product).filter((c) => c.from === from && !c.no).map((c) => ({ ...c, some })); });
}
/** The Fixer's choice, checked by the executor against the items as they are: { problem } or { own }, the record the plan keeps. */
export function checkOwn(o, product) {
  const s = o.source, a = game.actors.get(s?.from), gone = `The ${o.line.name} is not where it was.`;
  if (!a || !s.items?.length) return { problem: gone };
  if (!mayTakeFrom(a, o.fixerActorId, o.fixerUserId)) return { problem: `${a.name} is not yours to take things from.` };
  const list = listOf(a), items = [], cat = lookup(); let have = 0;
  for (const want of s.items) {
    const i = list.find((x) => x._id === want.id); if (!i || items.some((x) => x.id === want.id)) return { problem: gone };
    const f = fits(i, product, cat); if (!f || f === 'other') return { problem: f ? `${i.name}: ${otherText(i, product, cat)}` : `${i.name} is not what was asked for.` };
    const why = blocked(i, list, { mod: MOD, orderId: o.id, worn: a.type === 'character' }); if (why) return { problem: `${i.name}: ${why}` };
    if (sigOf(i, list) !== want.sig) return { problem: `${want.name} has changed since you picked it. Look at it again.` };
    const n = amountOf(i); if (n === null ? want.n !== null : !(Number.isSafeInteger(want.n) && want.n >= 1 && want.n <= n)) return { problem: `There are not enough of ${i.name} left.` };
    have += n === null ? 1 : want.n; items.push({ id: want.id, n: want.n, name: i.name, sig: want.sig, parts: partsOf(i, list), bag: i.flags?.[GO_BAG]?.containedIn ?? null });
  }
  if (have !== needOf(o, product)) return { problem: `This order needs ${needOf(o, product)}, and you picked ${have}.` };
  return { own: { from: a.id, place: a.name, items } };
}

/* ---------------- finding them again ---------------- */

const planOf = (o) => o.claim?.plan?.own ?? null;
export const isOwn = (o) => !!planOf(o);
/** The item of this order that was set aside as `id`, wherever it lies now, under one of these marks. */
function* found(o, id, keys) {
  for (const a of game.actors) for (const i of a.items) { const m = mark(i); if (m.own?.id === id && keys.some((k) => m[k] === o.id)) yield { actor: a, item: raw(i), list: listOf(a), key: keys.find((k) => m[k] === o.id) }; }
}
const one = (o, id, keys) => found(o, id, keys).next().value ?? null;
const owns = (actor, userId) => { const u = userId && game.users.get(userId); return !!u && !!actor.testUserPermission(u, 'OWNER'); };
/** Somebody who has no part in this deal: another character, or a car or container that belongs to neither the Fixer nor the buyer. */
export const thirdParty = (o, actor) => ![planOf(o)?.from, o.fixerActorId, o.customerActorId].includes(actor.id) && (actor.type === 'character' || (!owns(actor, o.fixerUserId) && !owns(actor, o.customerUserId)));
/**
 * It was set aside, and it lies with somebody else now: on them, or in a car or container that is neither the Fixer's nor the buyer's. It is theirs
 * to give back: a deal that falls through takes nothing from there, only our mark comes off. This is about a hold only: goods that were paid for
 * (`order`) come home from wherever they are when a GM takes the whole deal back, and he is told from whom before he says yes (`third`).
 */
const elsewhere = (o, f) => f?.key === 'hold' && thirdParty(o, f.actor);
/** Why it cannot go from where it is right now. The buyer having it already is fine: then he only pays. */
const reach = (o, f) => (f.actor.id === o.customerActorId || mayTakeFrom(f.actor, o.fixerActorId, o.fixerUserId) ? null : f.actor.type === 'character' ? `is with ${f.actor.name} now. Get it back first, or end the deal.` : `is in ${f.actor.name}, and you can't take things from there now. Move it, or end the deal.`);
/** What stands in the way of handing it over, as things are: something loaded, or not what was agreed. null: nothing. */
export function ownTrouble(o, { moved = false } = {}) {
  for (const p of planOf(o)?.items ?? []) { if (moved && one(o, p.id, ['order'])) continue; const f = one(o, p.id, ['hold']); if (!f) return `${p.name} can't be found where it was.`; const far = reach(o, f); if (far) return `${p.name} ${far}`; const t = changedText(p, f.item, f.list) ?? (blocked(f.item, f.list, { mod: MOD, orderId: o.id, worn: f.actor.id === o.fixerActorId }) || null); if (t) return t.startsWith(p.name) ? t : `${p.name}: ${t}`; if (p.n !== null && amountOf(f.item) !== p.n) return `There are ${amountOf(f.item)} of ${p.name} now, not ${p.n}.`; }
  return null;
}
/** The buyer has every one of them already. */
export const ownMoved = (o) => { const l = planOf(o)?.items ?? []; return l.length > 0 && l.every((p) => one(o, p.id, ['order'])); };
/** For a reset: where the goods are, or that an NPC took them and there is a record to bring them back from. */
export function ownHeld(o) {
  const plan = planOf(o), out = []; if (!plan) return out;
  for (const p of plan.items) {
    const f = one(o, p.id, ['hold', 'order']);
    if (f) out.push({ actorId: f.actor.id, ids: [f.item._id], name: p.name, amount: p.n ?? 1, back: true, stuck: f.key === 'order' && isLoaded(f.item, f.list), ...(elsewhere(o, f) ? { stays: true, place: f.actor.name } : { place: plan.place, ...(f.actor.id === plan.from ? {} : { from: f.actor.name, third: thirdParty(o, f.actor) }) }) });
    else if (o.gave?.items?.some((g) => g.id === p.id) && !o.rsteps?.goods) out.push({ actorId: plan.from, ids: [], name: p.name, amount: p.n ?? 1, back: true, gift: true, stuck: false, place: plan.place });
  }
  return out;
}

/* ---------------- moving them ---------------- */

const put = (actor, data) => Items().createDocuments(data, { parent: actor, ...QUIET });
const take = (actor, item, list) => Items().deleteDocuments(treeOf(item, list).map((i) => i._id), { parent: actor, rgbKeepTags: true, deleteInstalled: true });
const write = (actor, updates) => actor.updateEmbeddedDocuments('Item', updates);
const flagged = (id, flags, more = {}) => ({ _id: id, ...more, ...Object.fromEntries(Object.entries(flags).map(([k, v]) => [`flags.${MOD}.${k}`, v])) });
/** The item and its parts as new data for another sheet: same ids where they are free there, the links between them kept. */
function dataFor(actor, tree, { flags, bag = null, name = null, eq = null }) {
  const has = new Set([...actor.items].map((i) => i.id)), ids = new Map(tree.map((i) => [i._id, has.has(i._id) ? foundry.utils.randomID() : i._id]));
  return tree.map((i, at) => {
    const d = structuredClone(i); d._id = ids.get(i._id); delete d.folder; delete d.sort;
    if (d.system?.installedItems?.list) d.system.installedItems.list = d.system.installedItems.list.map((x) => ids.get(x)).filter(Boolean);
    if (d.system?.equipped === 'equipped') d.system.equipped = 'carried'; // nobody wears it the moment it arrives
    if (at === 0 && eq && d.system) d.system.equipped = eq;
    if (at === 0) { d.flags = { ...(d.flags ?? {}), [MOD]: { ...(d.flags?.[MOD] ?? {}), ...flags } }; if (name) d.name = name; if (d.flags[GO_BAG]) { if (bag) d.flags[GO_BAG].containedIn = bag; else delete d.flags[GO_BAG].containedIn; } else if (bag) d.flags[GO_BAG] = { containedIn: bag }; }
    return d;
  });
}

/** Set them aside where they lie. Safe to run again. Returns null, or why it cannot be done (then nothing is set aside). */
export async function holdOwn(o, own) {
  const a = game.actors.get(own.from);
  // It keeps the marks of the deals it was in before (core/own.js). They come back if this one falls through, so an earlier one can still be undone.
  const as = (p, i, cut = false) => ({ hold: o.id, order: null, back: null, own: ownMark(mark(i), { id: p.id, from: own.from, cut, eq: i.system?.equipped ?? null }) });
  const no = async (why) => { await letGo(o, own); return why; };
  for (const p of own.items) {
    if (one({ ...o, claim: { plan: { own } } }, p.id, ['hold'])) { if (p.n !== null) await cut(o, own, p); continue; }
    const list = listOf(a), i = list.find((x) => x._id === p.id), why = !i ? 'it is gone' : blocked(i, list, { mod: MOD, orderId: o.id, worn: a.type === 'character' }) ?? (sigOf(i, list) !== p.sig ? 'it has changed' : p.n !== null && amountOf(i) < p.n ? 'there are not enough left' : null);
    if (why) return no(`${p.name}: ${why}`);
    if (p.n === null || amountOf(i) === p.n) { await write(a, [flagged(p.id, as(p, i))]); continue; }
    const part = dataFor(a, [i], { flags: as(p, i, true), bag: p.bag }); part[0].system.amount = p.n; part[0]._id = foundry.utils.randomID();
    await put(a, part); await cut(o, own, p);
  }
  return null;
}
/** The rest of a stack he took some from: less by that many, once per order. */
async function cut(o, own, p) {
  const f = one({ ...o, claim: { plan: { own } } }, p.id, ['hold']); if (!f?.item.flags[MOD].own.cut) return;
  const a = game.actors.get(own.from), i = a && [...a.items].find((x) => x.id === p.id); if (!i || mark(i).cuts?.[o.id]) return;
  await write(a, [flagged(p.id, { [`cuts.${o.id}`]: p.n }, { 'system.amount': amountOf(i) - p.n })]);
}
const letGo = (o, own) => restoreOwn({ ...o, claim: { plan: { own } }, gave: null }, {});

/** To the buyer: this very item, with what is fitted to it. Safe to run again. */
export async function deliverOwn(o) {
  const to = game.actors.get(o.customerActorId); if (!to) throw new Error('The buyer is missing.');
  for (const p of planOf(o).items) {
    const there = one(o, p.id, ['order']), from = one(o, p.id, ['hold']);
    if (!there) {
      if (!from) throw new Error(`${p.name} can no longer be found.`);
      if (from.actor.id === to.id) { await write(to, [flagged(from.item._id, { hold: null, order: o.id })]); continue; }
      await put(to, dataFor(to, treeOf(from.item, from.list), { flags: { hold: null, order: o.id } }));
    }
    const left = one(o, p.id, ['hold']); if (left) await take(left.actor, left.item, left.list); // also what a browser that died in between left behind
  }
  return { at: 'buyer', name: to.name };
}
/** One delivery of a job is taken back (0.26.0): that very item comes home, still set aside for the client. From his sheet, or from the record of what an NPC took. Safe to run again. */
export async function recallOwn(o) {
  const plan = planOf(o), home = game.actors.get(plan.from) ?? game.actors.get(o.fixerActorId), flags = { hold: o.id, order: null }; if (!home) throw new Error('There is no place left to put it back.');
  for (const p of plan.items) {
    const f = one(o, p.id, ['order']), there = one(o, p.id, ['hold']), data = f ? treeOf(f.item, f.list) : o.gave?.items?.find((g) => g.id === p.id)?.data, bag = p.bag && [...home.items].some((i) => i.id === p.bag) ? p.bag : null;
    if (!there) { if (!data) throw new Error(`${p.name} can no longer be found.`); if (f?.actor.id === home.id) { await write(home, [flagged(f.item._id, flags)]); continue; } await put(home, dataFor(home, data, { flags, bag })); }
    if (f) await take(f.actor, f.item, f.list);
  }
}
/** What an NPC is about to take, for the record: written down before anything is taken off a sheet. */
export const giftOf = (o) => ({ items: planOf(o).items.map((p) => { const f = one(o, p.id, ['hold']); return f ? { id: p.id, data: treeOf(f.item, f.list) } : null; }).filter(Boolean) });
/** An NPC has them now. `record` keeps what giftOf saw; it is written first, and only once. */
export async function giveOwn(o, record) {
  if (!o.gave) await record(giftOf(o));
  for (const p of planOf(o).items) { const f = one(o, p.id, ['hold']); if (f) await take(f.actor, f.item, f.list); }
}
/**
 * Back where it came from: the same item, its own name, in the bag it was in. From wherever it is now, or, with `gift`, from the record of
 * what an NPC took. Once: what is back already is found and left alone. Returns the names of what could not be found anywhere.
 */
export async function restoreOwn(o, { gift = false } = {}) {
  const plan = planOf(o), lost = [], home = game.actors.get(plan.from) ?? game.actors.get(o.fixerActorId); if (!home) throw new Error('There is no place left to put it back.');
  for (const p of plan.items) {
    const bag = p.bag && home.items.get?.(p.bag) ? p.bag : p.bag && [...home.items].some((i) => i.id === p.bag) ? p.bag : null;
    const rest = () => [...home.items].find((i) => i.id === p.id), isBack = () => [...home.items].find((i) => mark(i).back === `${o.id}/${p.id}`);
    let f = one(o, p.id, ['hold', 'order']);
    const was = (i) => ({ ...markBefore(mark(i)), back: `${o.id}/${p.id}` }), eq = (i) => mark(i).own?.eq ?? null;
    // Some of a stack: they go back onto it, and the part he took off is gone. The stack's own mark says whether that has been done.
    const whole = p.n !== null && rest(), cuts = whole ? mark(whole).cuts : null;
    if (elsewhere(o, f)) { if (cuts?.[o.id]) await write(home, [flagged(p.id, { [`cuts.${o.id}`]: null })]); await write(f.actor, [flagged(f.item._id, was(f.item))]); continue; } // only our mark comes off
    if (cuts?.[o.id]) {
      if (!f && !gift) { lost.push(p.name); continue; }
      await write(home, [flagged(p.id, { [`cuts.${o.id}`]: null }, { 'system.amount': amountOf(whole) + (f ? amountOf(f.item) : p.n) })]); if (f) await take(f.actor, f.item, f.list); continue;
    }
    if (whole && (f ? mark(f.item).own?.cut : cuts && o.id in cuts)) { if (f) await take(f.actor, f.item, f.list); continue; } // back already, or the stack was never made less: only the part was left
    if (f && f.actor.id === home.id) { await write(home, [flagged(f.item._id, was(f.item), { ...(f.item.name === p.name ? {} : { name: p.name }), ...(eq(f.item) ? { 'system.equipped': eq(f.item) } : {}) })]); continue; }
    if (!f && isBack()) continue;
    const data = f ? treeOf(f.item, f.list) : gift ? o.gave?.items?.find((g) => g.id === p.id)?.data : null;
    if (!data) { lost.push(p.name); continue; }
    if (!isBack()) await put(home, dataFor(home, data, { flags: was(data[0]), bag, name: p.name, eq: eq(data[0]) }));
    f = one(o, p.id, ['hold', 'order']); if (f) await take(f.actor, f.item, f.list);
  }
  return lost;
}
/** A deal closed by hand keeps things as they are: only the marks go, so the item is free again. */
export async function freeOwn(o) { for (const p of planOf(o)?.items ?? []) { const f = one(o, p.id, ['hold']); if (f) await write(f.actor, [flagged(f.item._id, { hold: null, own: null })]); } }
