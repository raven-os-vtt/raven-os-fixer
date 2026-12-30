/**
 * ui/list-view.js — a requisition for several things in words, for whoever looks (0.25.0). No game calls: ui/app.js hands in what it knows, and the tests read
 * what people read. The job stays one thing: the client on top, one line per item, what needs somebody right now, and one bar with what it comes to.
 */
import { STATE, WAIT, inTransit } from '../core/orders.js';
import { buyOf, buysOf, buyDone, nextBuy } from '../core/job.js';
import { atDealer, inTrouble } from '../core/deal.js';
import { lineText, lineSupplier, isOpenSupplier, shareOut, dropGiven, dropLive, dropPaid } from '../core/requisition.js';
import { coveredLines, coveredQty, dealHolds, extraParts, buyDeal, wonPrice, extraAllowed, buyAfter } from '../core/haggle.js';
import { quoteFor } from '../core/settlement.js';

const KIND = { weapons: 'weapons', armor: 'armor', gear: 'gear', chrome: 'cyberware', net: 'netrunning' };
/** Whom an ordinary search finds: a dealer of that trade. */
export const dealerOf = (supplier) => { const k = KIND[String(supplier).split('_')[1]]; return k ? `${k} dealer` : 'dealer'; };
const a = (w) => `${/^[aeiou]/.test(w) ? 'an' : 'a'} ${w}`, cap = (t) => t[0].toUpperCase() + t.slice(1);
export const goodsText = (lines) => lines.map(lineText).join(', ');
/** The same for a row in a list: a long job names its first things and counts the rest. */
export const goodsBrief = (lines) => (lines.length > 4 ? `${goodsText(lines.slice(0, 3))} and ${lines.length - 3} more` : goodsText(lines));
/** "Brass Tacks", "the weapons dealer"; `first`: said for the first time, "a weapons dealer". */
export const sellerName = (supplier, shop, first = false) => (isOpenSupplier(supplier) ? (first ? a(dealerOf(supplier)) : `the ${dealerOf(supplier)}`) : shop ?? 'a merchant who is gone');

/**
 * What he has picked so far, as the purchases it would be: [{ id, supplier, lines, haggle, deal, extraPart, source, quote }].
 * `open`: what is still to be found, thing by thing; a thing he wants from several places is there several times, each with its own number and `key`.
 * `picks`: that key → the way he chose (its source), `price(line)`: what it costs today, `free(supplier)`: the line he wants one more of, or null.
 */
export function draftOf(o, open, picks, { price, free, tiers }) {
  const by = new Map(), clash = [];
  for (const { key, ...line } of open) { const w = picks.get(key); if (!w || w.kind === 'later') continue; const source = sourceOf(w), l = { ...line, unitPrice: price(line), source }; let s = lineSupplier(source, line);
    if (w.kind === 'own') for (let k = 2; by.has(s); k++) s = `own_${line.id}_${k}`; // each place of his own is a purchase of its own
    const have = by.get(s) ?? [], same = have.find((x) => x.id === line.id); if (same && same.source.kind !== source.kind) clash.push(l); else if (same) same.qty += l.qty; else by.set(s, [...have, l]); }
  return Object.assign([...by].map(([supplier, lines]) => {
    const id = nextBuy(o, supplier), t = o.tries[supplier], m = lines.find((l) => l.source.merchantId)?.source, b = { id, supplier, lines, line: { type: null }, live: o.live, fixerActorId: o.fixerActorId, haggle: { buy: t?.purchase === id ? t : null }, deal: 'off', extraPart: null, steps: {}, state: STATE.READY, sourcedAt: Infinity,
      source: lines[0].source.kind === 'own' ? lines[0].source : m ? { kind: 'ask', merchantId: m.merchantId, week: m.week } : { kind: 'open', merchantId: null, week: null } };
    const f = free(supplier); if (f && extraParts(b).includes(f)) Object.assign(b, { deal: 'extra', extraPart: f });
    return { ...b, quote: quoteFor(b, { tiers }) };
  }), { clash }); // `clash`: some from the shelf and some asked for, with one merchant: he has to say which
}
/** The part of a way that is written down. */
export const sourceOf = (w) => (w.kind === 'own' ? { kind: 'own', from: w.from, items: w.items.map(({ id, n, sig, name, parts }) => ({ id, n, sig, name, parts })) } : { kind: w.kind, merchantId: w.merchantId ?? null, week: w.week ?? null });
/** What "Lock it in" sends. */
export const lockOf = (draft, terms) => ({ ...terms, buys: draft.map((b) => ({ id: b.id, supplier: b.supplier, lines: b.lines.map((l) => ({ part: l.id, qty: l.qty, price: l.unitPrice, source: l.source })), deal: b.deal, extra: b.extraPart, total: b.quote.total, hours: b.quote.hours })) });
/** Which merchant to pick by himself for what is open: the one who has most of it on the shelf, so it is one contact and one payment. */
export function bestShelf(ways) { const n = new Map(); for (const list of ways) for (const w of list) if (w.kind === 'shelf' && !w.no) n.set(w.merchantId, (n.get(w.merchantId) ?? 0) + 1); return [...n].sort((x, y) => y[1] - x[1])[0]?.[0] ?? null; }

/** Where one thing of a job stands: { text, tone, done }. `w`: how he picked it (still open), `spot`: where it lies when it is there. */
export function lineState(o, line, { me, fixer, shopOf, when, why, w = null, wayText = null, spot = null }) {
  const b = wayText ? null : buyOf(o, line.id), his = me === 'fixer', you = his ? 'You have' : `${fixer} has`;
  if (!b) { const came = o.buys.filter((x) => x.state === STATE.ACCEPTED && x.returned && x.lines.some((l) => l.id === line.id)).at(-1), lost = o.buys.filter((x) => x.state === STATE.ENDED && x.ended?.how !== 'stopped' && x.lines.some((l) => l.id === line.id)).at(-1), undone = o.buys.filter((x) => x.state === STATE.REFUNDED && x.lines.some((l) => l.id === line.id)).at(-1);
    return { text: wayText ?? (his || !o.claim ? '' : 'Not found yet'), tone: w && w.kind !== 'later' ? 'cyan' : 'amber', done: false, note: came ? `It came back: ${came.returned.reason}` : lost ? 'That purchase came to nothing. Look somewhere else.' : undone ? 'A GM took that purchase back.' : null }; }
  const shop = sellerName(b.supplier, shopOf(b.supplier));
  if (buyDone(b)) return { text: b.source?.kind === 'own' ? 'Set aside' : spot?.at === 'none' ? "It can't be found where it was" : spot?.at === 'place' ? `${cap(spot.how ?? 'in')} ${spot.name}` : `${you} it`, tone: spot?.at === 'none' ? 'amber' : 'green', done: true, note: null };
  if ([STATE.REVIEW, STATE.RECONCILE, STATE.ATTENTION].includes(b.state)) return { text: me === 'gm' ? 'Needs your decision' : 'A GM has to look at this', tone: 'red', done: false, note: null };
  if (b.state === STATE.REFUNDING) return { text: 'Being taken back', tone: 'amber', done: false, note: null };
  if (b.state === STATE.READY) return { text: b.waiting ? why(b.waiting) : 'Being settled now', tone: 'amber', done: false, note: null };
  if (inTrouble(b)) return { text: "It's going sideways", tone: 'red', done: false, note: null };
  if (inTransit(b)) return { text: `On its way · ${when(b.eta)}`, tone: 'amber', done: false, note: null };
  if (atDealer(b) && !b.buy) return { text: his ? `${cap(shop)} has it` : `At ${shop}`, tone: his ? 'yellow' : 'amber', done: false, note: null };
  return { text: b.paused && b.paused.kind !== 'found' ? WAIT[b.paused.kind]?.label ?? 'Under way' : 'Under way', tone: 'amber', done: false, note: null };
}

/** One thing that comes from several places, or of which only a part has gone: each lot in a line of its own. null: it is all in one place, and `lineState` says it. */
export function lotState(o, line, x) {
  const lots = buysOf(o, line.id), t = o.tally?.lines.find((l) => l.id === line.id); if (!t || (lots.length < 2 && !t.given && !t.out && !t.cut && !(lots.length && t.open) && !(x.me === 'customer' && t.there && t.there < t.want))) return null;
  const out = [], add = (n, text, tone) => { if (n > 0) out.push({ text: `${n} ${text}`, tone }); }, you = x.me === 'fixer' ? 'with you' : `with ${x.fixer}`;
  add(t.given, x.me === 'customer' ? 'yours' : 'handed over', 'green'); add(t.out, x.me === 'customer' ? 'ready for you' : 'in this delivery', 'amber');
  if (x.me === 'customer') add(t.there, `with ${x.fixer}`, 'green');
  else { let there = t.there; for (const { b, qty } of lots.filter((y) => buyDone(y.b) && there > 0)) { const used = (o.drops ?? []).filter((d) => dropLive(d) || dropGiven(d)).reduce((n, d) => n + d.units.filter((u) => u.part === line.id && u.from === b.id).reduce((m, u) => m + u.qty, 0), 0), n = Math.min(there, qty - used); add(n, b.source?.kind === 'own' ? 'set aside' : you, 'green'); there -= Math.max(0, n); }
    for (const { b, qty } of lots.filter((y) => !buyDone(y.b))) { const s = lineState({ ...o, buys: [b] }, line, x); if (qty > 0) out.push({ text: `${qty}: ${s.text || 'Under way'}`, tone: s.tone }); } }
  if ([STATE.ENDED, STATE.REFUNDED, STATE.CANCELLED, STATE.DECLINED].includes(o.state)) { /* over: nothing is waited for */ } else if (x.me === 'customer') add(t.coming + t.open, 'not there yet', 'dim'); else add(t.open, `still to find${x.wayText ? `: ${x.wayText}` : ''}`, x.wayText ? 'cyan' : 'amber'); add(t.cut, 'not wanted any more', 'dim'); 
  const same = []; for (const y of out) { const m = /^(\d+)( .*)$/.exec(y.text), was = m && same.find((z) => z.end === m[2]); if (was) was.n += Number(m[1]); else same.push(m ? { n: Number(m[1]), end: m[2], tone: y.tone } : y); } // from two dealers and both with him: that is one number
  return { lots: same.map((y) => (y.end ? { text: `${y.n}${y.end}`, tone: y.tone } : y)), done: t.want > 0 && t.given >= t.want };
}
/** The whole job in figures, as soon as it is more than one simple handover: { label, value, tone }. What the Fixer has put into it is on his own page only. */
export function sumsOf(o, { me, eb }) {
  const t = o.tally, own = me === 'customer', n = (k) => t.lines.reduce((x, l) => x + l[k], 0); if (!t || !o.claim || !(o.parts || o.cut) || [STATE.REFUNDED, STATE.CANCELLED, STATE.DECLINED].includes(o.state)) return null; const off = o.state === STATE.ENDED;
  const want = n('want'), given = n('given'), here = n('there') + n('out'), open = n('open') + n('coming'), m = t.money;
  return [{ label: own ? 'You want' : 'They want', value: String(want) }, { label: own ? 'You have' : 'Handed over', value: String(given), tone: given ? 'green' : '' }, ...(off ? [] : [{ label: 'Here now', value: String(here), tone: here ? 'green' : '' }, { label: 'Still to come', value: String(open), tone: open ? 'amber' : '' }]),
    { label: own ? 'You paid' : 'They paid', value: eb(m.paid), tone: m.paid ? 'green' : '' }, ...(off ? [] : [{ label: own ? 'You still pay' : 'They still owe', value: eb(m.owing), tone: m.owing ? 'amber' : '' }]), ...(me !== 'fixer' || m.committed === null ? [] : [{ label: 'You committed', value: eb(m.committed) }])];
}
/** The deliveries so far, in words. */
export function dropsText(d, { eb, buyer }) {
  const goods = goodsText(d.lines), how = d.ended?.how;
  if (d.state === STATE.DELIVERED) return { goods, state: `${eb(d.charge)} paid${d.asked ? `, asked ${eb(d.asked)}` : ''}`, tone: 'green' };
  if (d.state === STATE.RESOLVED) return { goods, state: d.steps.wallet ? `${eb(dropPaid(d))} paid · settled by the GM` : 'Settled by the GM', tone: 'dim' };
  if (d.state === STATE.REFUNDED) return { goods, state: 'Taken back by the GM', tone: 'dim' }; if (d.state === STATE.REFUNDING) return { goods, state: 'Being taken back', tone: 'amber' };
  if (d.state === STATE.ENDED) return { goods, state: { robbed: `${buyer} got away with it`, gone: 'The goods are gone', off: `${buyer} walked away`, kept: 'No deal', back: 'Taken back' }[how] ?? 'Came to nothing', tone: ['robbed', 'gone'].includes(how) ? 'red' : 'dim' };
  if (d.state === STATE.CANCELLED) return null; if ([STATE.REVIEW, STATE.RECONCILE, STATE.ATTENTION].includes(d.state)) return { goods, state: 'Needs a GM', tone: 'red' };
  return { goods, state: 'Going on now', tone: 'amber' };
}

/** The Haggle with one supplier, over what he would buy there: what he could win, or how it went and what he can choose now. */
export function supplierTalk(o, b, { eb, rank, shop, level, hours, shut = () => null }) {
  const t = o.tries[b.supplier], who = sellerName(b.supplier, shop), list = b.quote.list;
  if (!t) { const less = list - buyAfter(list, 1, rank), five = b.lines.filter((l) => extraAllowed(l.qty, rank)); if (rank < 1 || !(less > 0 || five.length)) return {};
    return { open: { side: 'buy', action: 'haggleList', id: `${o.id}/${b.supplier}`, who: cap(who), about: goodsText(b.lines), win: `${less > 0 ? `you pay ${eb(less)} less` : ''}${less > 0 && five.length ? ', or ' : ''}${five.length ? `you keep 1 extra ${five.map((l) => l.name).join(' or ')}` : ''}`,
      rule: level ? `Against ${level}.` : null, button: `Haggle · ${hours}`, title: 'Ctrl-click to add LUCK or a modifier.' } }; }
  const on = coveredLines(b), all = coveredQty(b) === b.lines.reduce((n, l) => n + l.qty, 0), some = !dealHolds(b) ? null : all ? '' : ` It is about ${goodsText(on.map((x) => ({ ...x.line, qty: x.qty })))}; the rest costs the list price.`, parts = extraParts(b), won = dealHolds(b) ? wonPrice(b, list) : list;
  const line = { won: t.won, text: `You haggled with ${who}: ${t.mine} against ${t.theirs}. ${!t.won ? `${t.mine === t.theirs ? 'A tie is no deal' : 'No deal'}: the list price stands.` : some === null ? 'You won, but that was for something else than this.' : `Won: ${parts.length ? 'choose your deal.' : `${eb(won)} instead of ${eb(list)}.`}${some}`}` };
  return { line, pick: parts.length ? { id: `${o.id}/${b.supplier}`, who, off: { on: !b.extraPart, text: `${buyDeal(t.rank)}: pay ${eb(won)}` }, extra: parts.map((id) => { const l = b.lines.find((x) => x.id === id), no = shut({ ...b, deal: 'extra', extraPart: id }); return { part: id, on: b.extraPart === id, no, text: `Pay ${eb(list)} and keep 1 extra ${l.name}` }; }) } : null };
}
/** Tries with somebody he buys nothing from right now: said in a line, so nobody rolls twice in his head. */
export const otherTries = (o, draft, shopOf) => Object.values(o.tries).filter((t) => !draft.some((b) => b.supplier === t.supplier) && !o.buys.some((b) => b.id === t.purchase && b.state !== STATE.ACCEPTED)).map((t) => ({ won: t.won, text: `${cap(sellerName(t.supplier, shopOf(t.supplier)))}: ${t.won ? 'won, and it counts if you buy that there' : 'lost'}. No second try there.` }));
/** What the client pays, thing by thing. */
export const sharesOf = (o, goods) => { const all = o.claim ? o.shares : null; return new Map(all ? all.map((s) => [s.id, s.each.reduce((n, x, i) => n + ((o.cutAt?.[s.id] ?? []).includes(i) ? 0 : x), 0)]) : shareOut(o.lines, goods).map((s) => [s.id, s.agreed])); };
