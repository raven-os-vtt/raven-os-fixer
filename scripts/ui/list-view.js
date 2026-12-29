/**
 * ui/list-view.js — a requisition for several things in words, for whoever looks (0.25.0). No game calls: ui/app.js hands in what it knows, and the tests read
 * what people read. The job stays one thing: the client on top, one line per item, what needs somebody right now, and one bar with what it comes to.
 */
import { STATE, WAIT, inTransit } from '../core/orders.js';
import { buyOf, buyDone, openLines, nextBuy } from '../core/job.js';
import { atDealer, inTrouble } from '../core/deal.js';
import { lineText, lineSupplier, isOpenSupplier, shareOut } from '../core/requisition.js';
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
 * `picks`: line id → the way he chose (its source), `price(line)`: what it costs today, `free(supplier)`: the line he wants one more of, or null.
 */
export function draftOf(o, picks, { price, free, tiers }) {
  const by = new Map();
  for (const line of openLines(o)) { const w = picks.get(line.id); if (!w || w.kind === 'later') continue; const source = sourceOf(w), l = { ...line, unitPrice: price(line), source }, s = lineSupplier(source, line); by.set(s, [...(by.get(s) ?? []), l]); }
  return [...by].map(([supplier, lines]) => {
    const id = nextBuy(o, supplier), t = o.tries[supplier], m = lines.find((l) => l.source.merchantId)?.source, b = { id, supplier, lines, line: { type: null }, live: o.live, fixerActorId: o.fixerActorId, haggle: { buy: t?.purchase === id ? t : null }, deal: 'off', extraPart: null, steps: {}, state: STATE.READY, sourcedAt: Infinity,
      source: lines[0].source.kind === 'own' ? lines[0].source : m ? { kind: 'ask', merchantId: m.merchantId, week: m.week } : { kind: 'open', merchantId: null, week: null } };
    const f = free(supplier); if (f && extraParts(b).includes(f)) Object.assign(b, { deal: 'extra', extraPart: f });
    return { ...b, quote: quoteFor(b, { tiers }) };
  });
}
/** The part of a way that is written down. */
export const sourceOf = (w) => (w.kind === 'own' ? { kind: 'own', from: w.from, items: w.items.map(({ id, n, sig, name, parts }) => ({ id, n, sig, name, parts })) } : { kind: w.kind, merchantId: w.merchantId ?? null, week: w.week ?? null });
/** What "Lock it in" sends. */
export const lockOf = (draft, terms) => ({ ...terms, buys: draft.map((b) => ({ id: b.id, supplier: b.supplier, lines: b.lines.map((l) => ({ part: l.id, price: l.unitPrice, source: l.source })), deal: b.deal, extra: b.extraPart, total: b.quote.total, hours: b.quote.hours })) });
/** Which merchant to pick by himself for what is open: the one who has most of it on the shelf, so it is one contact and one payment. */
export function bestShelf(ways) { const n = new Map(); for (const list of ways) for (const w of list) if (w.kind === 'shelf' && !w.no) n.set(w.merchantId, (n.get(w.merchantId) ?? 0) + 1); return [...n].sort((x, y) => y[1] - x[1])[0]?.[0] ?? null; }

/** Where one thing of a job stands: { text, tone, done }. `w`: how he picked it (still open), `spot`: where it lies when it is there. */
export function lineState(o, line, { me, fixer, shopOf, when, why, w = null, wayText = null, spot = null }) {
  const b = buyOf(o, line.id), his = me === 'fixer', you = his ? 'You have' : `${fixer} has`;
  if (!b) { const came = o.buys.filter((x) => x.state === STATE.ACCEPTED && x.returned && x.lines.some((l) => l.id === line.id)).at(-1), lost = o.buys.filter((x) => x.state === STATE.ENDED && x.ended?.how !== 'stopped' && x.lines.some((l) => l.id === line.id)).at(-1), undone = o.buys.filter((x) => x.state === STATE.REFUNDED && x.lines.some((l) => l.id === line.id)).at(-1);
    return { text: wayText ?? (his ? 'Choose where it comes from' : 'Not found yet'), tone: w && w.kind !== 'later' ? 'cyan' : 'amber', done: false, note: came ? `It came back: ${came.returned.reason}` : lost ? 'That purchase came to nothing. Look somewhere else.' : undone ? 'A GM took that purchase back.' : null }; }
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
export const sharesOf = (o, goods) => new Map(shareOut(o.lines, goods).map((s) => [s.id, s.agreed]));
