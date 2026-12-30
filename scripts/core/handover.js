/**
 * core/handover.js (pure). Is all of it there to change hands? (0.25.1)
 *
 * Every unit of every thing is counted, wherever its mark is found (foundry/goods.js), and judged here once: by the window that offers "Pay", by the one
 * that says "It's ready", and by the GM's browser right before the money moves. They cannot disagree.
 *
 *   ok      all of it, in one place, where it can go from (or stay)
 *   split   all of it, but in several places
 *   short   some of it is missing
 *   none    not one of them can be found
 *   away    with somebody, or somewhere, it cannot be handed over from. For an NPC: anywhere but on the Fixer
 *   stuck   something is loaded or built into it
 *   back    said to have gone from hand to hand, and there it is again (0.26.0, one delivery of a job in parts)
 *   own     a thing of the Fixer's own that is not as it was agreed: `why` says what
 *
 * A mark that is not found proves nothing. Only when no mark of the whole job is left anywhere may it have gone from hand to hand at the table, and then
 * the buyer says so himself, for these numbers and this amount (`got`), or a GM says it for him. One thing missing while others are there is never that.
 */
import { linesOf, lineText, unitsIn } from './requisition.js';

/** `pieces`: [{ id, name, want, own, why, stuck, moved, spots: [{ at: 'fixer' | 'buyer' | 'place' | 'away', how, name, n }] }] */
export function judge(pieces, { npc = false } = {}) {
  const lines = pieces.map((p) => {
    const have = p.spots.reduce((n, s) => n + s.n, 0), whole = p.spots.find((s) => s.n >= p.want && (npc ? s.at === 'fixer' : s.at !== 'away'));
    const state = p.moved ? 'ok' : p.back ? 'back' : p.own ? (p.why ? 'own' : p.stuck ? 'stuck' : 'ok') : whole ? (p.stuck ? 'stuck' : 'ok') : !have ? 'none' : have < p.want ? 'short' : p.spots.length === 1 ? 'away' : 'split';
    return { ...p, have, state };
  });
  // Something of his own is never 'none': it is that very thing, and it says itself what is wrong with it.
  const none = lines.length > 0 && lines.every((l) => l.state === 'none');
  return { npc, ok: lines.length > 0 && lines.every((l) => l.state === 'ok'), none, byHand: none && !npc, lines };
}

/** What somebody says he got from hand to hand: every thing with its number. */
export const gotOf = (o) => linesOf(o).map((l) => ({ part: l.id, qty: l.qty }));
/** Did the buyer (or a GM for him) say so, for exactly this job? */
export const saidGot = (o) => { const g = o.hands?.customer?.got, want = gotOf(o); return Array.isArray(g) && g.length === want.length && want.every((w) => g.some((x) => x.part === w.part && x.qty === w.qty)); };

export const BAD = 'Not all of it is together';
const WHOLE = (l) => (l.want > 1 ? `${l.want} × ${l.name}` : l.name);
const howMany = (l) => ({ short: `${l.have} of ${l.want} found`, none: l.want > 1 ? `none of ${l.want} found` : 'not found', split: `in ${l.spots.length} places`, away: 'not where it can be handed over', back: 'there again, so it did not go by hand', stuck: 'something is loaded or built into it, and has to come out first' }[l.state] ?? '');
/** For the record, which the GM and both players may read: which thing, and how many. Not where the rest is. null: nothing stands in the way. */
export function troubleOf(c, said = false) {
  if (c.ok || (c.byHand && said)) return null;
  if (c.byHand) return 'None of the goods can be found. If they changed hands at the table, the buyer has to say so.';
  const bad = c.lines.filter((l) => l.state !== 'ok'); return `${BAD}. ${(bad.length ? bad : c.lines).map((l) => (l.state === 'own' ? l.why.replace(/([^.!?])$/, '$1.') : `${l.name}: ${howMany(l)}.`)).join(' ')}`.trim();
}

/**
 * The same in words for one of the people: { bad, byHand, say, lines: Map(id → { text, ok, mine }) }. `bad`: nobody can say ready or pay (`BAD` is the headline for that).
 * `sees(spot)`: may this person be told where that is? The buyer is not told of places he can't open.
 */
export function tellHandover(c, { me, fixer, buyer, sees = () => true, list = false }) {
  const his = me === 'fixer', hers = me === 'customer';
  const at = (s) => (s.at === 'fixer' ? (his ? 'on you' : `with ${fixer}`) : s.at === 'buyer' ? (hers ? 'with you' : `with ${buyer}`) : sees(s) ? `${s.how} ${s.name}` : 'somewhere else');
  const spots = (l) => l.spots.map((s) => `${s.n} ${at(s)}`).join(', ');
  const text = (l) => ({ ok: l.own || !l.spots.length ? null : at(l.spots.find((s) => s.n >= l.want) ?? l.spots[0]), own: hers ? 'not ready to change hands' : l.why?.startsWith(`${l.name}: `) ? l.why.slice(l.name.length + 2) : l.why, short: `${howMany(l)}: ${spots(l)}`, split: spots(l), away: l.want > 1 ? spots(l) : at(l.spots[0] ?? {}), none: howMany(l), stuck: howMany(l), back: howMany(l) }[l.state] ?? null);
  const lines = new Map(); // one thing can come from several purchases: what is wrong with one of them is said
  for (const l of c.lines) { const now = { text: text(l), ok: l.state === 'ok', mine: l.state === 'ok' && l.spots.some((s) => s.at === 'buyer' && s.n >= l.want) }, was = lines.get(l.id); lines.set(l.id, !was ? now : { text: was.ok ? now.text : was.text, ok: was.ok && now.ok, mine: was.mine && now.mine }); }
  const bad = !c.ok && !c.byHand;
  if (!bad) return { bad, byHand: c.byHand, say: null, lines };
  const off = c.lines.filter((l) => l.state !== 'ok'), split = off.some((l) => l.state === 'short' && l.stack), mine = off.some((l) => l.spots.some((s) => s.at === 'buyer'));
  const end = (t) => t.replace(/([^.!?])$/, '$1.'), what = list ? '' : `${off.map((l) => end(l.state === 'own' ? (hers ? `${l.name} is ${text(l)}` : l.why) : `${WHOLE(l)}: ${text(l)}`)).join(' ')} `;
  const only = off.every((l) => ['own', 'stuck'].includes(l.state)); // said by the thing itself: nothing to bring together
  const say = hers ? `${what}There is nothing to pay yet. ${mine ? `You have part of it: get the rest from ${fixer}, or give yours back.` : `${fixer} has to bring it together.`}`
    : only ? `${what}Nothing is paid until that is put right.`
      : his ? `${what}Nothing can change hands yet. ${c.npc ? 'You need all of it on you.' : `Put each thing in one place: on you, in a stash, or with ${buyer}.`}${split ? ' A stack that was split has to be one stack again.' : ''}`
        : `${what}Nothing is paid yet. It can go on once ${c.npc ? `${fixer} has all of it` : 'each thing is in one place'}. If something is gone for good, the deal has to be ended or undone.`;
  return { bad, byHand: false, say, lines };
}
/** What the buyer is asked before he pays for goods that nobody can find any more. */
export const handText = (o) => ({ n: unitsIn(linesOf(o)), goods: linesOf(o).map(lineText) });
