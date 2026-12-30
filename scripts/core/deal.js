/**
 * core/deal.js (pure). The deal track (0.13.0): what a live deal through a Fixer goes through once he has taken it.
 *
 *   Ordered -> Negotiation (0.18.0: the price, both Haggles, the delivery) -> Sourcing (hours spent, the bar runs) -> The dealer -> Order's ready -> Paid
 *
 * The Fixer pays the dealer with his own money and then really has the goods, marked with who they are for. The buyer pays with
 * a click of their own once he says the order is ready; nobody can take their money. What has been sourced has happened: hours
 * are never given back and goods never return, except when a GM resets the whole deal (`undo`).
 * Up to SMALL eurobucks an item there is no dealer to meet: the goods are bought as soon as they are sourced (Lawless, 2026-12-25).
 * An NPC's order ends with meeting the client: the Fixer goes there, and a GM answers for the client (always, since 0.17.0). A GM can play the dealer too.
 *
 * Records (core/orders.js replays them):
 *   Fixer:  buy (pays the dealer) · walk (leaves without the goods, or keeps an NPC's) · fine (takes the client's lower offer) · give (the order is ready) · revise (asks the buyer for more)
 *   buyer:  receive (pays) · accept / decline (a new price)
 *   both:   out (wants to end the deal; it ends when the other one agrees)
 *   GM:     bid (the client pays less than asked) · asks (the dealer's price) · dealer (plays them, or not) · meet (what the dealer or client he plays does) · undo
 *           meet: say · shit (it goes sideways: nothing moves, it is played out at the table) · then how it ended: hand · rob · off,
 *           and only after trouble: take (the Fixer has the goods and paid nothing) · gone (nobody has them any more)
 *   executor: gate (from here on nobody can walk away: money is about to move) · ended
 * An order carries `track: { dealer, list }` from its claim on. Orders claimed before 0.13.0 have none and finish the old way.
 */
import { wonPrice, dealHolds } from './haggle.js';
import { dropLive, unitsIn, linesOf } from './requisition.js';
import { pick01 } from './ids.js';

export const SMALL = 100;
/** Does buying this mean meeting a dealer? Judged by the price of one, like how long it takes to arrive. */
export const hasDealer = (unitPrice) => unitPrice > SMALL;
/** Goods bought together: one meeting for all of it, when there is anything among them that takes one. */
export const listDealer = (lines) => lines.some((l) => hasDealer(l.unitPrice));
/** What the dealer asks for all of it: the market price, or what a GM made of it. */
export const asking = (o) => o.ask?.total ?? o.track?.list ?? o.line.unitPrice * o.line.qty;
/** What the Fixer pays him: with a won Haggle less, unless he takes one extra unit instead. */
export const dealerPrice = (o, deal = o.buy?.deal ?? o.deal) => (dealHolds(o) && deal !== 'extra' ? wonPrice(o, asking(o)) : asking(o));

/** A list: is money or a thing on its way from a dealer to him this very moment? Then nobody walks out until it has landed. */
export const moving = (o) => !!o.buys?.some((b) => b.state === 'settling' && !b.steps.stock && (b.gates.buy || b.steps.buy));
/** In parts: is one delivery going on? Then the job as a whole waits for how that ends. */
export const delivering = (o) => !!o.drops?.some(dropLive);
/** The goods are here and the dealer waits for the Fixer. */
export const atDealer = (o) => !!o.track?.dealer && o.state === 'settling' && !!o.steps.time && !o.steps.buy && !!o.paused && o.paused.kind !== 'transit';
/** The Fixer has the goods and nobody has paid him yet. */
export const onHim = (o) => !!o.track && o.state === 'settling' && !!o.steps.stock && !o.steps.wallet;
/** May this deal still be ended by the people in it? Not once money is about to move for good. */
export const canEnd = (o) => !!o.track && !o.of && !o.jobId && !moving(o) && !delivering(o) && o.state === 'settling' && !o.steps.wallet && !o.gates.wallet && !(o.gates.buy && !o.steps.buy);
const TALK = ['say', 'shit'];
/** Has the dealer or client a GM plays made up his mind? 'hand', 'rob', 'off', 'take', 'gone', or null. */
export const verdict = (o) => (o.meet && !TALK.includes(o.meet.go) ? o.meet.go : null);
/** It went sideways and nobody has said yet how it ended. */
export const inTrouble = (o) => !!o.trouble && !verdict(o) && !!playing(o);
/** What the Fixer really paid the dealer: nothing when he just took it. A purchase made for him (up to 100eb an item there is no dealer step) keeps no record of its own: then it is the dealer's price, with a won Haggle counted, as the desk's own figures have it (0.19.1; it was the list price). */
export const paidDealer = (o) => (o.buys ? o.buys.filter((b) => b.steps.buy && b.state !== 'refunded').reduce((n, b) => n + paidDealer(b), 0) : o.took ? 0 : o.buy?.total ?? (o.track ? dealerPrice(o) : 0));
/** May a GM make this move now, as whom he plays? */
export const mayMove = (o, go, as) => (go === 'say' ? (!!o.dealer && !!o.track && o.state === 'settling' && !o.steps.buy) || playing(o) === 'client' : playing(o) === as && (go === 'shit' ? !o.trouble : go === 'take' ? as === 'dealer' && !!o.trouble : go === 'gone' ? as === 'client' && !!o.trouble : ['hand', 'rob', 'off'].includes(go)));
/** What a GM may do as the dealer or the client, right now: which of the two he is, or null. */
export const playing = (o) => (o.track && o.state === 'settling' && o.paused?.kind === 'dealer' ? 'dealer' : onHim(o) && o.npc && o.sides.includes('npc') && o.hands.fixer && !o.hands.npc ? 'client' : null);
/** May a GM offer less for the client, and the Fixer answer that? While they stand there and nobody has started anything. */
export const mayBid = (o) => playing(o) === 'client' && !o.trouble && !verdict(o) && !o.gates.wallet;

const LINES = Object.freeze({
  list: ["Got what you're after. Cash, and we never met.", "It's in the trunk. You buying or window shopping?", 'Clean serials, more or less. You want it or not?', 'Took some digging. Same price we said.', "Right here, still in the wrap. Don't ask whose."],
  up: ['Price went up. Blame the port.', 'Somebody else wants it too. So it costs more now.', "It was harder to get than I said. You're paying for that.", 'New price. The old one was before the shooting.'],
  down: ["Need it gone tonight. You're in luck.", 'Took a scratch on the way. I knocked some off.', 'I owe you one. Call it even after this.'],
});
/** What the dealer says when the goods are there. The same for everyone who looks, today and tomorrow. */
export function dealerLine(o) { if (o.ask?.note) return o.ask.note; const list = o.track?.list ?? 0, l = LINES[asking(o) > list ? 'up' : asking(o) < list ? 'down' : 'list']; return l[Math.floor(pick01('dealer', o.id) * l.length)]; }

const NO_FEE = ["I'm not paying extra for the ride over.", "Delivery? You're standing here anyway.", 'I pay for the goods. Not for the taxi.'], LESS = ["That's what I've got. Take it or leave it.", 'Price went down while I was waiting.', "I looked it up. It isn't worth more than this."];
/** What the client says with a lower offer. `noFee`: they only leave out the delivery. */
export function bidLine(o, noFee = false) { if (o.bid?.note) return o.bid.note; const l = noFee ? NO_FEE : LESS; return l[Math.floor(pick01('bid', o.id) * l.length)]; }

/** Where a deal on the track is, in one word. For messages and lists: 'way', 'found', 'dealer', 'has', 'ready', 'paid', 'held'; null: not on the track, or over. */
export function stage(o) {
  if (!o.track || o.state !== 'settling') return null;
  if (o.buys && !o.steps.stock) return 'parts'; // several things, and not all of them are here
  if (o.paused?.kind === 'transit') return 'way';
  if (o.paused?.kind === 'dealer') return 'dealer';
  if (atDealer(o)) return o.buy ? 'held' : 'found';
  if (!onHim(o)) return 'held';
  return !o.hands.fixer ? 'has' : o.hands.customer || o.hands.npc ? 'paid' : 'ready';
}
/** The track as steps to draw: [{ id, label, at: 'done' | 'now' | '' }]. null for orders that have none. */
export function trackOf(o, { live = o.live } = {}) {
  if (['cancelled', 'declined', 'resolved'].includes(o.state)) return null; // it never got anywhere
  if (!live || !o.fixerActorId || o.fixerActorId === o.customerActorId || (o.claim?.live && !o.track)) return null;
  if (o.buys) return listTrack(o);
  const s = o.steps ?? {}, over = o.state === 'delivered', dealer = o.track ? o.track.dealer : o.source?.kind !== 'own' && hasDealer(o.line.unitPrice);
  const list = [['ordered', 'Ordered', true], ['negotiation', 'Negotiation', !!o.claim || !(['requested', 'accepted', 'revised'].includes(o.state) || (o.state === 'approval' && o.held?.state !== 'ready'))], ['sourcing', 'Sourcing', !!s.buy || (dealer && atDealer(o))], ...(dealer ? [['dealer', 'The dealer', !!s.stock]] : []), ['ready', o.npc ? 'The client' : "Order's ready", o.npc ? !!s.wallet || over : !!o.hands.fixer], ...(o.npc ? [] : [['paid', 'Paid', over]])];
  let now = !['refunded', 'ended', 'refunding'].includes(o.state);
  return list.map(([id, label, done]) => { const at = done ? 'done' : now ? 'now' : ''; if (!done) now = false; return { id, label, at, tip: STEP[o.npc && id === 'ready' ? 'client' : id] }; });
}
/** A list has the same track without the dealer: there may be several of them, and each says so on its own. */
function listTrack(o) {
  if (o.parts && (o.claim || o.state === 'delivered')) return partsTrack(o);
  const over = o.state === 'delivered', all = !!o.steps.stock || over; let now = !['refunded', 'ended', 'refunding'].includes(o.state);
  return [['negotiation', 'Negotiation', !!o.claim || over], ['sourcing', 'Sourcing', all], ['have', o.npc ? 'You have it' : 'All of it', !!o.hands.fixer || over], o.npc ? ['client', 'The client', !!o.steps.wallet || over] : ['paid', 'Paid', over]]
    .map(([id, label, done]) => { const at = done ? 'done' : now ? 'now' : ''; if (!done) now = false; return { id, label, at, tip: STEP[id] }; });
}
/** In parts: the last step counts what has been handed over. */
function partsTrack(o) {
  const over = o.state === 'delivered', want = unitsIn(linesOf(o)), given = o.tally?.lines.reduce((n, l) => n + l.given, 0) ?? 0, open = o.tally?.lines.some((l) => l.open || l.coming), on = !['refunded', 'ended', 'refunding'].includes(o.state);
  return [['negotiation', 'Negotiation', 'done'], ['sourcing', 'Sourcing', over || !open ? 'done' : on ? 'now' : ''], ['handed', `Handed over ${given} of ${want}`, over ? 'done' : on && (given || !open || o.drops.length) ? 'now' : '']].map(([id, label, at]) => ({ id, label, at, tip: STEP[id] }));
}
const STEP = { handed: 'The client takes it in parts. Each delivery is paid when it changes hands.', have: 'Everything on the list is there. It is handed over together.', ordered: 'Asked for.', negotiation: 'The price, both Haggles and the delivery are settled here, before any sourcing hours are spent.', sourcing: "The Fixer's hours are spent and the goods are on their way.", dealer: 'Found it. The Fixer buys it from the dealer with their own money.', ready: 'The Fixer has the goods and says when they are ready.', client: 'The Fixer meets the client, hands it over and is paid.', paid: 'The buyer pays, with a click of their own.' };
