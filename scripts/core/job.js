/**
 * core/job.js (pure). A requisition for several things (0.25.0): the replay of its records.
 *
 *   one client, one list, one agreed total, one meeting       the requisition itself: the order everybody sees
 *   one purchase for every supplier he buys from               `buys`, each replayed by the very rules of an order (core/orders.js)
 *
 * Records of its own:
 *   listrequest (a crewmate) · npclist (a GM)    the list and the total. Nothing about them changes later except the total, while it is still being talked about.
 *   haggle      (the Fixer, side 'buy')          one try with each supplier: `supplier`, the purchase it is for, and the goods it is about, as they were at the roll.
 *   lock        (the Fixer)                      "Lock it in": the terms with the client, and one purchase for each supplier, each with its goods, its deal and the quote
 *                                                he said yes to. He can lock in some of the list now and the rest later (D51): a later lock is a new purchase.
 *   unlock      (the Fixer)                      takes a purchase back that still waits and has cost nothing.
 *
 * A purchase's records carry its own id (core/requisition.js, buyId), so its hours, its arrival, its dealer, its payment and its goods each happen once, whatever
 * becomes of the others. The claim of the first one is also what closes the talking with the client: it is one record, so there is no moment in between.
 * It keeps the terms and the list, so what was agreed is known even if a player's records are gone.
 *
 * Unless the client agreed to something else, the whole list is handed over together: the meeting can only start when everything is there.
 *
 * From several places, and in parts (0.26.0). A purchase holds units of a line, so five pistols can come from two dealers and a stash. More records of its own:
 *   aslist      (the Fixer)                an order for several of one thing becomes a list of one line, so he can get them from several places.
 *   splitrequest · npcsplit                a list of one line from the start: several of one thing, in parts.
 *   locksplit   (the Fixer)                a lock-in that takes only some units of a line. A word of its own, so a browser with an older version buys nothing rather than too much.
 *   inparts     (the client, or a GM)      the client takes it in parts from now on. There is no way back from that.
 *   cut         (the client, a GM for them, or the Fixer when it is in parts)   what nobody has locked in yet is not wanted any more.
 *   deliver     (the Fixer)                one delivery: units of what he has. It is replayed as an order between him and the client (`drops`), with its own id.
 *   takeback    (the Fixer, or a GM)       a delivery that nobody has said yes to is taken back.
 * What was agreed is divided over the units once, when the first thing is locked in. A delivery costs what its units cost; what is taken off the list is never owed.
 */
import { STATE, replay, inOrder, foldOrder, npcTotal, bonusFor, feeFor, handoffsOf, canTakeBack } from './orders.js';
import { readAttempt } from './haggle.js';
import { readRate } from './delivery.js';
import { moving, delivering, paidDealer, dealerPrice } from './deal.js';
import { readLines, asOne, buyId, jobIdOf, lineSupplier, isSupplierOf, isOpenSupplier, dropId, isDropId, nowLines, linesOf, liveDrop, dropLive, dropGiven, dropLost, dropPaid, shareOut, unitsIn, lineText } from './requisition.js';

const ASKS = ['listrequest', 'npclist', 'splitrequest', 'npcsplit'], LOCKS = ['lock', 'locksplit'];
/** Does this record show that its order is a list? The request, or the claim of one of its purchases when the request is gone. */
const isListRecord = (e) => ASKS.includes(e.type) || (e.type === 'settling' && !!e.of && !!e.job);
/** A purchase that is over: its goods are open again, to be bought somewhere else. */
const OVER = new Set(['accepted', 'ended', 'refunded', 'cancelled', 'declined', 'resolved']);
export const buyLives = (b) => !OVER.has(b.state);
/** The Fixer has what was bought. */
export const buyDone = (b) => b.state === 'delivered';
/** The purchase a line is in, or null: nothing has been locked in for it, or that came to nothing. */
export const buyOf = (o, lineId) => o.buys.find((b) => buyLives(b) && b.lines.some((l) => l.id === lineId)) ?? null;
/** Every purchase that holds units of a line, with how many: [{ b, qty }]. */
export const buysOf = (o, lineId) => o.buys.filter(buyLives).flatMap((b) => b.lines.filter((l) => l.id === lineId).map((l) => ({ b, qty: l.qty })));
const sum = (l, f) => l.reduce((n, x) => n + f(x), 0), wantOf = (o, l) => l.qty - (o.cut?.[l.id] ?? 0);
/** Units of a line in deliveries that ended one way or another. */
const inDrops = (o, part, which) => sum((o.drops ?? []).filter(which), (d) => sum(d.units.filter((u) => u.part === part), (u) => u.qty));
/** How many of a line still have to be found: not bought, or lost on the way to the client. */
export const openQty = (o, l) => Math.max(0, wantOf(o, l) - sum(buysOf(o, l.id), (x) => x.qty) + inDrops(o, l.id, dropLost));
/** What is still to be found: the lines, each with how many. A buyer is not told of the purchases, so what the records say is asked once and kept (`tally`). */
export const openLines = (o) => o.lines.map((l) => ({ ...l, qty: o.tally ? o.tally.lines.find((x) => x.id === l.id).open : openQty(o, l) })).filter((l) => l.qty > 0);
export const openUnits = (o) => openLines(o).map((l) => ({ part: l.id, qty: l.qty }));
export const allThere = (o) => o.lines.every((l) => openQty(o, l) === 0 && buysOf(o, l.id).every((x) => buyDone(x.b)));
/** In parts: has the client got everything that was not taken off the list? */
export const allGiven = (o) => linesOf(o).every((l) => inDrops(o, l.id, dropGiven) >= l.qty) && !delivering(o);
/**
 * What he has for this client, by where he got it: [{ part, from, line, qty, free, own }]. `free` is what is in no delivery. His own things go in one piece:
 * they are those very items.
 */
export const lotsOf = (o) => o.buys.filter((b) => buyLives(b) && buyDone(b)).flatMap((b) => b.lines.map((line) => { const used = sum((o.drops ?? []).filter((d) => dropLive(d) || dropGiven(d) || dropLost(d)), (d) => sum(d.units.filter((u) => u.part === line.id && u.from === b.id), (u) => u.qty)); return { part: line.id, from: b.id, line, qty: line.qty, free: line.qty - used, own: b.source?.kind === 'own' }; }));
export const freeLots = (o) => lotsOf(o).filter((l) => l.free > 0);
/** May the client still say that parts are fine? Until he stands there with all of it. */
export const canParts = (o) => !o.parts && unitsIn(linesOf(o)) > 1 && ([STATE.REQUESTED, STATE.ACCEPTED].includes(o.state) || (o.state === STATE.SETTLING && !!o.track && !o.hands.fixer && !o.steps.wallet));
/** What was agreed for each unit of a line, in whole eurobucks: from the claim. Before that, from the terms as they stand. */
const eachOf = (o, part) => (o.claim?.plan?.job?.parts ?? o.shares ?? []).find((p) => p.id === part)?.each ?? [];
/** Which units of a line are spoken for: in a delivery, or taken off the list. The rest, in their order. */
const freeUnits = (o, part) => { const used = new Set([...(o.cutAt?.[part] ?? []), ...(o.drops ?? []).filter((d) => dropLive(d) || dropGiven(d)).flatMap((d) => d.units.filter((u) => u.part === part).flatMap((u) => u.at))]); return eachOf(o, part).map((_, i) => i).filter((i) => !used.has(i)); };
/** The delivery price is asked once, with the first delivery that goes through; a client who paid less has settled it. The bonus likewise. */
const asked = (o, what) => (o.drops ?? []).some((d) => (dropLive(d) || dropGiven(d)) && d.ended?.how !== 'robbed' && d[what] > 0);
/**
 * What the client pays for these units: { goods, fee, bonus, total, trip, units }. `trip`: he has to go there, and that is half an hour of its own each time.
 * A job that an older version claimed has paid for its first trip already.
 */
export function dropTerms(o, units, met = false) {
  const taken = new Map(), out = units.map((u) => { const from = freeUnits(o, u.part), n = taken.get(u.part) ?? 0; taken.set(u.part, n + u.qty); return { part: u.part, qty: u.qty, from: u.from, at: from.slice(n, n + u.qty) }; });
  if (out.some((u) => u.at.length !== u.qty)) return null;
  const goods = sum(out, (u) => { const each = eachOf(o, u.part); return sum(u.at, (i) => each[i]); }), brings = !!o.npc && o.handoff === 'delivery', fee = brings && !asked(o, 'feeAsked') ? o.fee?.total ?? 0 : 0, bonus = o.npc && met && !asked(o, 'bonusAsked') ? o.npc.bonus : 0;
  return { units: out, goods, fee, bonus, total: goods + fee + bonus, trip: brings && !(o.steps.time && !o.drops.some((d) => d.track || d.steps.time)) };
}
export const bonusOpen = (o) => !!o.npc && o.npc.bonus > 0 && !asked(o, 'bonusAsked');
/** How far a list is, thing by thing and in money. For whoever looks; the Fixer's own costs are taken out for others (forPlayer). */
export function tallyOf(o) {
  const whole = o.state === STATE.DELIVERED && !o.parts, lots = whole ? [] : lotsOf(o), lines = o.lines.map((l) => { const given = inDrops(o, l.id, dropGiven), out = inDrops(o, l.id, dropLive), mine = lots.filter((x) => x.part === l.id);
    return { id: l.id, asked: l.qty, cut: o.cut?.[l.id] ?? 0, want: wantOf(o, l), open: openQty(o, l), coming: sum(buysOf(o, l.id).filter((x) => !buyDone(x.b)), (x) => x.qty), there: sum(mine, (x) => x.free), out, given: whole ? wantOf(o, l) : given }; });
  const paid = o.parts ? sum(o.drops, dropPaid) : o.state === STATE.DELIVERED ? o.charge ?? 0 : 0, worth = (l) => sum(freeUnits(o, l.id), (i) => eachOf(o, l.id)[i] ?? 0), live = liveDrop(o), left = o.parts ? sum(o.lines, worth) + (live && live.state !== STATE.ENDED ? live.charge ?? 0 : 0) + (o.npc && o.handoff === 'delivery' && !asked(o, 'feeAsked') ? o.fee?.total ?? 0 : 0) : (o.charge ?? o.authorizedTotal) - paid;
  const over = ![STATE.REQUESTED, STATE.ACCEPTED, STATE.REVISED, STATE.APPROVAL, STATE.SETTLING].includes(o.state);
  return { lines, money: { paid, owing: over ? 0 : left, waived: sum(o.drops.filter((d) => d.state === STATE.DELIVERED && d.asked), (d) => d.asked - d.charge), committed: o.claim ? sum(o.buys.filter((b) => b.claim && (b.steps.buy ? b.state !== STATE.REFUNDED : buyLives(b)) && b.source?.kind !== 'own'), (b) => (b.steps.buy ? paidDealer(b) : dealerPrice(b))) : 0 } };
}
/** May the Fixer still choose where things come from? While they are talking, and later for whatever is still open. */
export const canChoose = (o) => (o.npc ? o.state === STATE.ACCEPTED : o.state === STATE.REQUESTED) || (o.state === STATE.SETTLING && !!o.track && !o.steps.stock && !o.hands.fixer);
/** The id the next purchase from this supplier has. One that came back before it cost anything keeps its id: it is still the same purchase. */
export function nextBuy(o, supplier) { for (let n = 1; ; n++) { const id = buyId(o.id, supplier, n), b = o.buys.find((x) => x.id === id); if (!b || b.state === STATE.ACCEPTED) return id; } }
/** What the client pays on these terms, as it stands: { charge, fee }. */
export function termsFor(o, { handoff = null, met = false, rate = null, total = null } = {}) {
  if (!o.npc) return { charge: Math.min(total ?? o.authorizedTotal, o.authorizedTotal), handoff: null, met: false, fee: null };
  const r = readRate(handoff === 'delivery' ? rate : null), f = feeFor(o, r), ok = met === true && o.npc.bonus > 0;
  return { charge: npcTotal(o, handoff, ok, f), handoff, met: ok, fee: f > 0 ? { rate: r, asked: f, total: f, note: null } : null };
}

/** Group a flat event list by order and fold each. */
export function foldAll(events) {
  const by = new Map(), lists = new Set(events.filter((e) => e?.orderId && isListRecord(e)).map((e) => jobIdOf(e.orderId)));
  for (const e of events) if (e?.type === 'aslist' && !lists.has(e.orderId) && becomesList(e, events)) lists.add(e.orderId);
  for (const e of events) { if (!e?.orderId) continue; const job = lists.size ? jobIdOf(e.orderId) : null, id = lists.has(job) ? job : e.orderId; if (!by.has(id)) by.set(id, []); by.get(id).push(e); }
  return [...by].map(([id, l]) => (lists.has(id) ? foldJob(id, l) : foldOrder(l))).filter(Boolean).sort((a, b) => b.created - a.created);
}

/** May an order for several of one thing become a list at this moment? While nothing is locked in. */
export const canList = (o) => !!o && !o.buys && o.live && !o.claim && !!o.fixerActorId && o.fixerActorId !== o.customerActorId && o.line.qty > 1 && [STATE.REQUESTED, STATE.ACCEPTED].includes(o.state);
const splits = (e) => e.type === 'aslist' && e.role === 'fixer' && !e.edited;
function becomesList(e, events) { if (!splits(e)) return false; const before = events.filter((x) => x?.orderId === e.orderId && x.type !== 'aslist' && x.type !== 'wait' && x.time <= e.time), o = foldOrder(before); return canList(o) && o.fixerUserId === e.author; }
/** The records of such an order as those of a list with one line: the request, and the tries he had with suppliers. */
function relist(sorted) {
  const e = sorted.find(splits), req = sorted.find((x) => ['request', 'npcoffer'].includes(x.type)); if (!e || !req) return sorted;
  const trade = /^[a-z]{1,20}$/.test(e.trade ?? '') ? e.trade : null, line = { ...req.line, trade };
  return sorted.map((x) => {
    if (x === req) return { ...req, type: req.type === 'npcoffer' ? 'npclist' : 'listrequest', least: 1, lines: [line], who: req.npc?.name ?? e.who ?? null };
    if (x.type !== 'haggle' || x.side !== 'buy' || x.supplier) return x;
    const s = x.merchantId ?? `open_${trade ?? 'other'}`; return { ...x, supplier: s, as: x.merchantId ?? 'open', purchase: buyId(x.orderId, s), covers: [{ part: 'L1', uuid: line.uuid, qty: Math.min(line.qty, x.covers?.[0]?.qty ?? line.qty), price: line.unitPrice }] };
  });
}

/** Replay one list. Returns null when there is nothing to go by. */
export function foldJob(id, events) {
  const sorted = relist(inOrder(events)).map((e) => (e.type === 'splitrequest' ? { ...e, type: 'listrequest', least: 1 } : e.type === 'npcsplit' ? { ...e, type: 'npclist', least: 1 } : e)), asked = sorted.find((e) => e.orderId === id && ((e.type === 'listrequest' && e.role === 'customer') || (e.type === 'npclist' && e.role === 'executor')));
  const claim = sorted.find((e) => e.type === 'settling' && e.role === 'executor' && e.live && !e.edited && e.job?.ask), from = asked ?? (claim ? { ...claim.job.ask, orderId: id, live: true, edited: false } : null);
  if (!from) return null;
  const lines = readLines(from.lines, from.least ?? 2), npc = !!from.npc, head = { ...from, type: npc ? 'npcoffer' : 'request', role: npc ? 'executor' : 'customer', line: lines ? asOne(lines) : null };
  const R = replay([head]), o = R.o; Object.assign(o, { lines: lines ?? [], buys: [], drops: [], parts: from.parts === true, cut: null, cutAt: {}, closings: 0, who: String(from.who ?? from.npc?.name ?? '').slice(0, 80) || null });
  const buys = new Map(), drops = new Map(), note = (t) => o.notes.push(t), talking = () => [STATE.REQUESTED, STATE.ACCEPTED].includes(o.state);
  let open = null; // how it stood when the first purchase was claimed, to go back to when that is let go again
  if (!asked) R.tampered('The request was removed after its settlement had started.');

  /** The replay of one purchase, as an order between the Fixer and a dealer: nobody pays for it but him. */
  const begin = (bid, def, time) => {
    const r = replay([{ type: 'npcoffer', role: 'executor', author: null, orderId: bid, time, fixerActorId: o.fixerActorId, fixerUserId: o.fixerUserId, routeId: o.routeId, line: asOne(def.lines), npc: { name: o.who ?? 'the client', handoff: 'collection', bonus: 0, condition: true }, total: 0, live: true }]);
    Object.assign(r.o, { of: id, supplier: def.supplier, lines: def.lines, extraPart: null, quote: null }); r.take({ type: 'take', role: 'fixer', author: o.fixerUserId, orderId: bid, time });
    const b = { o: r.o, take: r.take }; buys.set(bid, b); o.buys.push(r.o); return b;
  };
  /** What one purchase of a lock is, checked against the list as it is now: null when it cannot be. */
  const readBuy = (x) => {
    const got = (Array.isArray(x?.lines) ? x.lines : []).map((l) => { const line = o.lines.find((y) => y.id === l?.part), qty = l?.qty ?? line?.qty; return line && Number.isSafeInteger(qty) && qty >= 1 && qty <= openQty(o, line) && Number.isSafeInteger(l.price) && l.price >= 0 ? { ...line, qty, unitPrice: l.price, source: l.source ?? { kind: 'open' } } : null; });
    if (!got.length || got.includes(null) || new Set(got.map((l) => l.id)).size !== got.length || got.some((l) => !isSupplierOf(x.supplier, l.source, l)) || nextBuy(o, x.supplier) !== x.id) return null;
    return { supplier: x.supplier, lines: got };
  };
  const lock = (e) => {
    const first = !o.claim, may = e.author === o.fixerUserId && e.role === 'fixer' && !e.edited && canChoose(o);
    const list = may && Array.isArray(e.buys) ? e.buys : [], defs = list.map(readBuy), all = defs.flatMap((d) => d?.lines ?? []), over = o.lines.some((l) => sum(all.filter((x) => x.id === l.id), (x) => x.qty) > openQty(o, l));
    const terms = first && may ? { handoff: e.handoff ?? null, met: e.met === true, rate: e.rate ?? null, total: Number.isSafeInteger(e.total) ? e.total : null } : null;
    if (!list.length || defs.includes(null) || over || new Set(list.map((x) => x.id)).size !== list.length || (terms && ((o.npc && !handoffsOf(o.npc).includes(terms.handoff)) || termsFor(o, terms).charge !== e.total))) { note('Ignored a lock-in that no longer fitted the list.'); return; }
    if (terms) o.sending = terms;
    for (const [i, def] of defs.entries()) {
      const x = list[i], b = buys.get(x.id) ?? begin(x.id, def, e.time), p = b.o, t = o.tries[def.supplier], kinds = def.lines.map((l) => l.source.kind), own = kinds.includes('own'), m = def.lines.find((l) => l.source.merchantId)?.source;
      Object.assign(p, { lines: def.lines, line: asOne(def.lines), haggle: { sale: null, buy: t?.purchase === p.id ? t : null }, extraPart: x.extra ? String(x.extra) : null, quote: { total: x.total, hours: x.hours } });
      // One word for where the whole purchase comes from: that is what a dealer's deal and the week's favour ask about. Each line keeps its own.
      const source = own ? def.lines[0].source : m ? { kind: kinds.includes('ask') ? 'ask' : 'shelf', merchantId: m.merchantId, week: m.week } : { kind: 'open' };
      b.take({ type: 'fulfil', role: 'fixer', author: e.author, orderId: p.id, time: e.time, rev: 10000 * p.returns, handoff: 'collection', total: 0, deal: x.deal, hours: x.hours, source });
    }
  };
  const haggle = (e) => {
    const a = readAttempt(e), s = String(e.supplier ?? ''), ok = a && a.side === 'buy' && e.author === o.fixerUserId && e.role === 'fixer' && !e.edited && (talking() || canChoose(o)) && s && !s.startsWith('own') && !o.tries[s] && (isOpenSupplier(s) ? a.merchantId === null : a.merchantId === s) && e.purchase === nextBuy(o, s);
    const covers = ok && Array.isArray(e.covers) ? openLines(o).flatMap((l) => { const c = e.covers.find((x) => x?.part === l.id && x.uuid === l.uuid && Number.isSafeInteger(x.qty) && x.qty >= 1 && Number.isSafeInteger(x.price) && x.price >= 0); return c ? [{ part: l.id, uuid: l.uuid, qty: Math.min(c.qty, l.qty), price: c.price }] : []; }) : [];
    if (!covers.length) { note('Ignored a Haggle that no longer applied.'); return; }
    o.tries[s] = { ...a, supplier: s, purchase: e.purchase, covers, ...(e.as ? { as: e.as } : {}) };
  };
  /** The first purchase is claimed: the client is held to the terms, and he to them. */
  const commit = (e, was) => {
    const t = e.job.terms, kept = o.state === STATE.ATTENTION; open = { state: was, charge: o.charge }; o.sending = null; // a list whose records changed stays with the GM
    Object.assign(o, { state: kept ? STATE.ATTENTION : STATE.SETTLING, claim: { live: true, plan: e.job.plan }, claimedBy: e.author, claimedAt: e.time, attempt: o.attempt, steps: {}, hands: {}, gates: {}, waiting: null, track: { dealer: false, list: 0 }, sides: [...(e.job.plan.handoff ?? [])],
      charge: t.charge, handoff: t.handoff ?? null, met: t.met === true, fee: t.fee ? { ...t.fee } : null, haggle: { ...o.haggle, sale: t.haggle?.sale ?? null }, kept: o.npc ? null : o.kept, paused: { kind: 'parts', reason: 'Getting it together.', private: null } });
  };
  /** Something was taken off, or the client agreed to parts: what is still to be paid follows from the units that are left. */
  const again = () => { const all = o.claim?.plan?.job?.parts; if (all && o.cut) o.goodsLeft = sum(all, (p) => sum(p.each.filter((_, i) => !(o.cutAt[p.id] ?? []).includes(i)), (x) => x)); if (o.claim) o.charge = (o.goodsLeft ?? o.charge - (o.fee?.total ?? 0) - bonusFor(o.npc ?? {}, o.handoff, o.met)) + (o.npc ? bonusFor(o.npc, o.handoff, o.met) + (o.handoff === 'delivery' ? o.fee?.total ?? 0 : 0) : 0); };
  /** Who may speak for the client: the player whose order it is, or a GM. */
  const client = (e) => !e.edited && ((!npc && e.author === o.customerUserId && e.role === 'customer') || e.role === 'executor');
  const inparts = (e) => {
    if (!client(e) || !canParts(o)) { note('Ignored a yes to parts that came too late.'); return; }
    o.parts = true; o.kept = null; if (o.state === STATE.SETTLING) { delete o.steps.stock; o.paused = { kind: 'parts', reason: 'Getting it together.', private: null }; }
  };
  const cut = (e) => {
    const list = Array.isArray(e.units) ? e.units : [], may = client(e) || (o.parts && !e.edited && e.role === 'fixer' && e.author === o.fixerUserId), fits = list.length && new Set(list.map((u) => u?.part)).size === list.length && list.every((u) => { const l = o.lines.find((x) => x.id === u?.part); return l && Number.isSafeInteger(u.qty) && u.qty >= 1 && u.qty <= openQty(o, l); });
    if (!may || !fits || o.state !== STATE.SETTLING || !o.claim || o.steps.wallet || o.hands.fixer) { note('Ignored something taken off the list that no longer fitted it.'); return; }
    for (const u of list) { const free = freeUnits(o, u.part); o.cutAt[u.part] = [...(o.cutAt[u.part] ?? []), ...free.slice(-u.qty)]; o.cut = { ...(o.cut ?? {}), [u.part]: (o.cut?.[u.part] ?? 0) + u.qty }; }
    o.cuts = [...(o.cuts ?? []), { by: e.role === 'executor' ? 'gm' : e.role, at: e.time, units: list }]; again();
    if (!nowLines(o).length) { o.state = STATE.ENDED; o.paused = null; o.ended = { how: 'cut', by: e.role === 'fixer' ? 'fixer' : 'client', at: e.time, note: null }; }
  };
  /** One delivery, as an order between him and the client for exactly these units. The price was fixed with the job; it is on the button he clicked (`total`). */
  const beginDrop = (e, n, terms) => {
    const did = dropId(id, n), parts = [...new Set(terms.units.map((u) => u.part))], list = parts.map((p) => ({ ...o.lines.find((l) => l.id === p), qty: sum(terms.units.filter((u) => u.part === p), (u) => u.qty) })), name = list.length === 1 ? lineText(list[0]) : `${unitsIn(list)} items`;
    const base = { orderId: did, time: e.time, live: true, fixerActorId: o.fixerActorId, fixerUserId: o.fixerUserId, routeId: o.routeId, line: { uuid: list.length === 1 ? list[0].uuid : 'list', name, img: list.length === 1 ? list[0].img : 'icons/svg/item-bag.svg', type: 'list', unitPrice: terms.goods, qty: 1, unitSize: 1 }, total: terms.goods, delivery: o.delivery };
    const x = replay([npc ? { ...base, type: 'npcoffer', role: 'executor', author: null, npc: { ...o.npc, handoff: o.handoff ?? 'collection', condition: true } } : { ...base, type: 'request', role: 'customer', author: o.customerUserId, customerActorId: o.customerActorId }]);
    Object.assign(x.o, { jobId: id, n, units: terms.units, lines: list, trip: terms.trip, byHand: e.hand === true, approved: true, state: STATE.READY, sentAt: e.time, handoff: npc ? o.handoff : null, met: terms.bonus > 0, feeAsked: terms.fee, bonusAsked: terms.bonus, fee: terms.fee ? { ...o.fee, total: terms.fee } : null, charge: terms.total });
    const d = { o: x.o, take: x.take }; drops.set(did, d); o.drops.push(x.o); return d;
  };
  const deliver = (e) => {
    const list = Array.isArray(e.units) ? e.units.map((u) => ({ part: String(u?.part), from: String(u?.from), qty: u?.qty })) : [], lots = lotsOf(o), key = (u) => `${u.part}/${u.from}`;
    const fits = e.author === o.fixerUserId && e.role === 'fixer' && !e.edited && o.parts && o.state === STATE.SETTLING && !delivering(o) && list.length && new Set(list.map(key)).size === list.length && list.every((u) => { const l = lots.find((x) => key(x) === key(u)); return l && Number.isSafeInteger(u.qty) && u.qty >= 1 && u.qty <= l.free && (!l.own || u.qty === l.qty); });
    const t = fits ? dropTerms(o, list, e.met === true) : null; if (!t || t.total !== e.total || (e.hand && npc)) { note('Ignored a delivery that no longer fitted what he has.'); return; }
    beginDrop(e, o.drops.length + 1, t);
  };
  const takeback = (e) => {
    const d = drops.get(String(e.drop)), may = !e.edited && ((e.role === 'fixer' && e.author === o.fixerUserId) || e.role === 'executor'); if (!d || !may || !dropLive(d.o) || !canTakeBack(d.o)) { note('Ignored a delivery taken back too late.'); return; }
    Object.assign(d.o, d.o.state === STATE.READY ? { state: STATE.CANCELLED, waiting: null } : { state: STATE.ENDED, paused: null, ended: { how: 'back', by: 'fixer', at: e.time, note: null } });
  };
  const aboutDrop = (e) => {
    const d = drops.get(e.orderId); if (!d) { note('Ignored a record of a delivery that is not there.'); return; }
    if (e.role !== 'executor' && o.state !== STATE.SETTLING) { note('Ignored an answer to a delivery of a job that is over.'); return; }
    if (e.type === 'undo' && (![STATE.SETTLING, STATE.DELIVERED].includes(o.state) || (delivering(o) && !dropLive(d.o)))) { note('Ignored a delivery taken back while something else was going on.'); return; }
    const was = d.o.state, over = o.state === STATE.DELIVERED; d.take(e);
    if (e.type === 'settling' && d.o.claim && was === STATE.READY) d.o.hands.fixer = { by: o.fixerUserId, gm: false, at: d.o.sentAt }; // sending it off was his yes
    if (e.type === 'undo' && d.o.state === STATE.REFUNDING && over) { Object.assign(o, { state: STATE.SETTLING, result: null, paused: { kind: 'parts', reason: 'Getting it together.', private: null }, closings: o.closings + 1 }); } // what was done is open again
  };
  const reopen = () => { Object.assign(o, { cut: null, cutAt: {}, goodsLeft: undefined, state: open.state, charge: open.charge, claim: null, track: null, sides: [], hands: {}, gates: {}, paused: null, handoff: null, met: false, fee: null }); open = null; };
  /** It is claimed on a job that is not (or no longer) his to buy for. Nothing has moved: it is as if it had come back. */
  const unclaim = (b) => Object.assign(b.o, { state: STATE.ACCEPTED, claim: null, track: null, attempt: b.o.attempt + 1, returns: b.o.returns + 1, source: null, sourcedAt: null, eta: null, paused: null, sides: [], gates: {} });
  /** The job is over: what was not bought yet is not bought any more. What he has stays his, and is let go once (executor.js). */
  const stop = (time) => { for (const { o: b } of buys.values()) { if (b.state === STATE.SETTLING) Object.assign(b, { state: STATE.ENDED, paused: null, ended: { how: 'stopped', by: null, at: time, note: null } }); else if (b.state === STATE.READY) Object.assign(b, { state: STATE.CANCELLED, waiting: null }); } for (const { o: d } of drops.values()) if (d.state === STATE.READY) Object.assign(d, { state: STATE.CANCELLED, waiting: null }); };
  const inUse = (bid) => o.drops.some((d) => (dropLive(d) || dropGiven(d) || dropLost(d)) && d.units.some((u) => u.from === bid));
  const about = (e) => {
    const bid = e.orderId; let b = buys.get(bid);
    if (!b) { // a claim without the lock-in it came from: that record was changed or removed. Believe the ledger, and leave it to a GM.
      const def = e.type === 'settling' && e.role === 'executor' && !e.edited && e.buy?.lines?.length ? { supplier: String(e.buy.supplier), lines: e.buy.lines } : null; if (!def) return; b = begin(bid, def, e.time); }
    if (e.type === 'undo' && inUse(bid)) { note('Ignored a purchase taken back while some of it was with the client.'); return; }
    const was = o.state; if (e.type === 'settling') b.claimed = e; b.take(e.type === 'settling' ? { ...e, terms: e.was } : e);
    if (e.type === 'decide' && b.o.state === STATE.SETTLING && o.claim && o.state !== STATE.SETTLING) { Object.assign(b.o, { state: STATE.RECONCILE, reconcile: { reason: 'The job this was bought for is over. Give it back, or settle it by hand.', from: 'settle' } }); return; }
    if (b.o.claim && !b.counted) { // from now on it is one of the job's purchases, and the first of them holds the client to the terms
      const mine = b.claimed, may = o.tampered || (o.npc ? was === STATE.ACCEPTED : was === STATE.REQUESTED); b.counted = true;
      if (o.claim ? [STATE.SETTLING, STATE.ATTENTION].includes(o.state) : may && !!mine.job) { if (!o.claim) commit(mine, was); } else if (b.o.state === STATE.SETTLING) { unclaim(b); b.counted = false; }
    }
    if (e.type === 'released') b.counted = !!b.o.claim;
    if (e.type === 'released' && open && b.o.state === STATE.READY && !Object.keys(o.steps).length && ![...buys.values()].some((x) => x.o.claim || Object.keys(x.o.steps).length)) reopen();
  };
  for (const e of sorted) {
    if (e === asked) continue;
    if (e.orderId !== id) { if (isDropId(e.orderId)) aboutDrop(e); else about(e); continue; }
    if (LOCKS.includes(e.type)) lock(e);
    else if (e.type === 'aslist') continue;
    else if (e.type === 'inparts') inparts(e);
    else if (e.type === 'cut') cut(e);
    else if (e.type === 'deliver') deliver(e);
    else if (e.type === 'takeback') takeback(e);
    else if (e.type === 'unlock') { const b = buys.get(e.buy); if (b?.o.state === STATE.READY && e.author === o.fixerUserId && e.role === 'fixer' && !e.edited && e.tries === b.o.returns) b.take({ type: 'returned', role: 'executor', orderId: e.buy, time: e.time, rev: e.tries, reason: 'You took it back.' }); }
    else if (e.type === 'haggle' && e.side === 'buy') haggle(e);
    else if (['walk', 'out'].includes(e.type) && (moving(o) || delivering(o))) note('Ignored a wish to end it while something was changing hands.');
    else if (['fulfil', 'settling', 'returned', 'buy', 'eta'].includes(e.type)) note(`Ignored "${e.type}": a list is locked in purchase by purchase.`);
    else R.take(e);
    if (![STATE.REQUESTED, STATE.ACCEPTED, STATE.REVISED, STATE.APPROVAL, STATE.SETTLING, STATE.REVIEW, STATE.RECONCILE, STATE.ATTENTION].includes(o.state)) stop(e.time);
  }
  for (const b of o.buys) {
    if (o.state === STATE.REFUNDED && b.claim) b.state = STATE.REFUNDED; // taken back as a whole: its goods are back on the shelf
    // From here on it is part of the whole, and only the whole can be taken back. In parts: as long as some of it is with the client, or on its way there.
    b.fixed = !!o.steps.stock || o.state !== STATE.SETTLING || inUse(b.id);
  }
  for (const d of o.drops) {
    if (o.state === STATE.REFUNDED && d.claim && d.state !== STATE.CANCELLED) d.state = STATE.REFUNDED;
    d.fixed = ![STATE.SETTLING, STATE.DELIVERED].includes(o.state) || (d.state !== STATE.SETTLING && delivering(o) && !dropLive(d)); // one thing at a time: first the delivery that is going on
  }
  o.shares = o.claim?.plan?.job?.parts?.map(({ id: p, each }) => ({ id: p, each })) ?? shareOut(o.lines, o.npc ? npcTotal(o, null, false, 0) : Math.min(o.charge ?? o.authorizedTotal, o.authorizedTotal)).map(({ id: p, each }) => ({ id: p, each }));
  if (o.lines.length) o.tally = tallyOf(o);
  return o;
}
