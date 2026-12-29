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
 * For now the whole list is handed over together: the meeting can only start when everything is there.
 */
import { STATE, replay, inOrder, foldOrder, npcTotal, feeFor, handoffsOf } from './orders.js';
import { readAttempt } from './haggle.js';
import { readRate } from './delivery.js';
import { moving } from './deal.js';
import { readLines, asOne, buyId, jobIdOf, lineSupplier, isOpenSupplier } from './requisition.js';

const ASKS = ['listrequest', 'npclist'];
/** Does this record show that its order is a list? The request, or the claim of one of its purchases when the request is gone. */
const isListRecord = (e) => ASKS.includes(e.type) || (e.type === 'settling' && !!e.of && !!e.job);
/** A purchase that is over: its goods are open again, to be bought somewhere else. */
const OVER = new Set(['accepted', 'ended', 'refunded', 'cancelled', 'declined', 'resolved']);
export const buyLives = (b) => !OVER.has(b.state);
/** The Fixer has what was bought. */
export const buyDone = (b) => b.state === 'delivered';
/** The purchase a line is in, or null: nothing has been locked in for it, or that came to nothing. */
export const buyOf = (o, lineId) => o.buys.find((b) => buyLives(b) && b.lines.some((l) => l.id === lineId)) ?? null;
/** What is still to be found. */
export const openLines = (o) => o.lines.filter((l) => !buyOf(o, l.id));
export const allThere = (o) => o.lines.every((l) => { const b = buyOf(o, l.id); return !!b && buyDone(b); });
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
  for (const e of events) { if (!e?.orderId) continue; const job = lists.size ? jobIdOf(e.orderId) : null, id = lists.has(job) ? job : e.orderId; if (!by.has(id)) by.set(id, []); by.get(id).push(e); }
  return [...by].map(([id, l]) => (lists.has(id) ? foldJob(id, l) : foldOrder(l))).filter(Boolean).sort((a, b) => b.created - a.created);
}

/** Replay one list. Returns null when there is nothing to go by. */
export function foldJob(id, events) {
  const sorted = inOrder(events), asked = sorted.find((e) => e.orderId === id && ((e.type === 'listrequest' && e.role === 'customer') || (e.type === 'npclist' && e.role === 'executor')));
  const claim = sorted.find((e) => e.type === 'settling' && e.role === 'executor' && e.live && !e.edited && e.job?.ask), from = asked ?? (claim ? { ...claim.job.ask, orderId: id, live: true, edited: false } : null);
  if (!from) return null;
  const lines = readLines(from.lines), npc = !!from.npc, head = { ...from, type: npc ? 'npcoffer' : 'request', role: npc ? 'executor' : 'customer', line: lines ? asOne(lines) : null };
  const R = replay([head]), o = R.o; Object.assign(o, { lines: lines ?? [], buys: [], who: String(from.who ?? from.npc?.name ?? '').slice(0, 80) || null });
  const buys = new Map(), note = (t) => o.notes.push(t), talking = () => [STATE.REQUESTED, STATE.ACCEPTED].includes(o.state);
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
    const got = (Array.isArray(x?.lines) ? x.lines : []).map((l) => { const line = o.lines.find((y) => y.id === l?.part); return line && !buyOf(o, line.id) && Number.isSafeInteger(l.price) && l.price >= 0 ? { ...line, unitPrice: l.price, source: l.source ?? { kind: 'open' } } : null; });
    if (!got.length || got.includes(null) || new Set(got.map((l) => l.id)).size !== got.length || got.some((l) => lineSupplier(l.source, l) !== x.supplier) || nextBuy(o, x.supplier) !== x.id) return null;
    return { supplier: x.supplier, lines: got };
  };
  const lock = (e) => {
    const first = !o.claim, may = e.author === o.fixerUserId && e.role === 'fixer' && !e.edited && canChoose(o);
    const list = may && Array.isArray(e.buys) ? e.buys : [], defs = list.map(readBuy), parts = defs.flatMap((d) => d?.lines.map((l) => l.id) ?? []);
    const terms = first && may ? { handoff: e.handoff ?? null, met: e.met === true, rate: e.rate ?? null, total: Number.isSafeInteger(e.total) ? e.total : null } : null;
    if (!list.length || defs.includes(null) || new Set(parts).size !== parts.length || (terms && ((o.npc && !handoffsOf(o.npc).includes(terms.handoff)) || termsFor(o, terms).charge !== e.total))) { note('Ignored a lock-in that no longer fitted the list.'); return; }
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
    o.tries[s] = { ...a, supplier: s, purchase: e.purchase, covers };
  };
  /** The first purchase is claimed: the client is held to the terms, and he to them. */
  const commit = (e, was) => {
    const t = e.job.terms, kept = o.state === STATE.ATTENTION; open = { state: was, charge: o.charge }; o.sending = null; // a list whose records changed stays with the GM
    Object.assign(o, { state: kept ? STATE.ATTENTION : STATE.SETTLING, claim: { live: true, plan: e.job.plan }, claimedBy: e.author, claimedAt: e.time, attempt: o.attempt, steps: {}, hands: {}, gates: {}, waiting: null, track: { dealer: false, list: 0 }, sides: [...(e.job.plan.handoff ?? [])],
      charge: t.charge, handoff: t.handoff ?? null, met: t.met === true, fee: t.fee ? { ...t.fee } : null, haggle: { ...o.haggle, sale: t.haggle?.sale ?? null }, kept: o.npc ? null : o.kept, paused: { kind: 'parts', reason: 'Getting it together.', private: null } });
  };
  const reopen = () => { Object.assign(o, { state: open.state, charge: open.charge, claim: null, track: null, sides: [], hands: {}, gates: {}, paused: null, handoff: null, met: false, fee: null }); open = null; };
  /** It is claimed on a job that is not (or no longer) his to buy for. Nothing has moved: it is as if it had come back. */
  const unclaim = (b) => Object.assign(b.o, { state: STATE.ACCEPTED, claim: null, track: null, attempt: b.o.attempt + 1, returns: b.o.returns + 1, source: null, sourcedAt: null, eta: null, paused: null, sides: [], gates: {} });
  /** The job is over: what was not bought yet is not bought any more. What he has stays his, and is let go once (executor.js). */
  const stop = (time) => { for (const { o: b } of buys.values()) { if (b.state === STATE.SETTLING) Object.assign(b, { state: STATE.ENDED, paused: null, ended: { how: 'stopped', by: null, at: time, note: null } }); else if (b.state === STATE.READY) Object.assign(b, { state: STATE.CANCELLED, waiting: null }); } };
  const about = (e) => {
    const bid = e.orderId; let b = buys.get(bid);
    if (!b) { // a claim without the lock-in it came from: that record was changed or removed. Believe the ledger, and leave it to a GM.
      const def = e.type === 'settling' && e.role === 'executor' && !e.edited && e.buy?.lines?.length ? { supplier: String(e.buy.supplier), lines: e.buy.lines } : null; if (!def) return; b = begin(bid, def, e.time); }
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
    if (e.orderId !== id) { about(e); continue; }
    if (e.type === 'lock') lock(e);
    else if (e.type === 'unlock') { const b = buys.get(e.buy); if (b?.o.state === STATE.READY && e.author === o.fixerUserId && e.role === 'fixer' && !e.edited && e.tries === b.o.returns) b.take({ type: 'returned', role: 'executor', orderId: e.buy, time: e.time, rev: e.tries, reason: 'You took it back.' }); }
    else if (e.type === 'haggle' && e.side === 'buy') haggle(e);
    else if (['walk', 'out'].includes(e.type) && moving(o)) note('Ignored a wish to end it while money was changing hands.');
    else if (['fulfil', 'settling', 'returned', 'buy', 'eta'].includes(e.type)) note(`Ignored "${e.type}": a list is locked in purchase by purchase.`);
    else R.take(e);
    if (![STATE.REQUESTED, STATE.ACCEPTED, STATE.REVISED, STATE.APPROVAL, STATE.SETTLING, STATE.REVIEW, STATE.RECONCILE, STATE.ATTENTION].includes(o.state)) stop(e.time);
  }
  for (const b of o.buys) {
    if (o.state === STATE.REFUNDED && b.claim) b.state = STATE.REFUNDED; // taken back as a whole: its goods are back on the shelf
    b.fixed = !!o.steps.stock || o.state !== STATE.SETTLING; // from here on it is part of the whole, and only the whole can be taken back
  }
  return o;
}
