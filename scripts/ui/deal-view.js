/**
 * ui/deal-view.js — a deal on the track (core/deal.js) in words and buttons, for whoever looks: the Fixer, the buyer or a GM.
 * No game calls: everything it needs is handed in, so the tests read exactly what people read.
 */
import { asking, dealerPrice, dealerLine, atDealer, onHim, playing, inTrouble, bidLine } from '../core/deal.js';
import { inTransit, payParts } from '../core/orders.js';
import { BAD } from '../core/handover.js';

const B = (action, text, kind = '', more = {}) => ({ action, text, kind, ...more });
/** What each button does, for when someone points at it. By action, or by action and what it is for. */
const TIP = {
  accept: 'You agree to the new price. Nothing is paid yet.', decline: 'The price you agreed to before stands.', receive: 'Takes this amount from your eurobucks and closes the deal.',
  buy: 'Pays from your own pocket. The goods go on your sheet.', give: 'Tells the buyer it is ready. They pay with a click of their own.', 'give/npc': 'You go and meet the client with the goods. They still have to agree to what you ask.',
  outYes: 'Ends the deal for both of you. Hours stay spent; the Fixer keeps what was bought.', outNo: 'The deal goes on as it was.', outAsk: 'Asks the other one to end the deal. It only ends if they agree.', outBack: 'Takes back that you want out.',
  reprice: 'Asks the buyer for another price. If they say no, the old one stands.', 'walk/dealer': 'You leave without buying. Your hours stay spent and the buyer pays nothing.', 'walk/has': 'The goods stay yours. The client gets nothing and pays nothing.',
  arrive: "Ends the wait for this deal only and moves it to its next step. The campaign date and the Fixer's hours don't change.", asks: 'Change what the dealer wants, and what they say about it. The Fixer pays this.',
  fine: 'You take what they offer and hand over the goods.', 'walk/bid': 'You leave with the goods. They stay yours; the client gets nothing and pays nothing.',
  'bid/fee': 'They pay for the goods only. The Fixer can take that, or keep the goods.', 'bid/less': 'You name an amount. The Fixer can take that, or keep the goods.',
  dealer: 'You act as the dealer: once the Fixer puts the money down, the deal waits for you.', undealer: 'The deal no longer waits for you at the dealer.', delay: 'Pick a later date, with a reason if you like.',
  keep: 'When everyone has agreed, nothing is paid or handed over until you let it go on.', letgo: 'The deal goes on by itself again.',
  undo: 'Takes back money, goods and hours, as if the deal never happened. Shows what changes first.',
  inParts: 'They get what is there, and pay for it when they get it. There is no way back from this.', cutOpen: 'What nobody has locked in yet is off the job. Nothing is owed for it.', takeBack: 'The goods wait with the rest again. Nothing was paid for them.',
  byHand: 'Asks once more, with the goods and the amount. Nothing more is handed over after that.', 'stand/npc': 'You pay as the client and take the goods.', 'stand/fixer': "For a player who isn't here: says the order is ready.", 'stand/customer': "For a player who isn't here: pays from their eurobucks.",
  'move/hand': 'You take the money and hand over the goods.', 'move/off': 'You end it. Nothing changes hands.', 'move/say': 'A line the Fixer sees, said to their face.',
  'move/shit': "Tells the Fixer it's going sideways. Nothing is taken or paid: play it out, then say here how it ended.",
  'move/rob': 'They got what they came for and the Fixer is left with nothing. The deal is over.', 'move/take': 'The Fixer walks off with the goods and keeps the money too. The deal goes on from there.', 'move/gone': 'Nobody has the goods any more, and nobody paid. The deal is over.',
};
const tipped = (b, o) => { const more = b.go ?? b.side ?? b.what ?? (o.npc && b.action === 'give' ? 'npc' : b.action === 'walk' ? (o.bid ? 'bid' : onHim(o) ? 'has' : 'dealer') : null); return { ...b, tip: TIP[`${b.action}/${more}`] ?? TIP[b.action] ?? '' }; };
/** `x`: { me: 'fixer' | 'customer' | 'gm', fixer, buyer, eb, online, where (goods.js whereIs), goods (core/handover.js tellHandover, while the goods wait to change hands), wait (why it is parked, for this person), extra (would he take the extra unit) } */
export function dealView(o, can, x) {
  const { me, fixer, buyer, eb, online, where, wait } = x, his = me === 'fixer', hers = me === 'customer', gm = me === 'gm', item = o.line.name, due = eb(o.charge ?? o.authorizedTotal), part = o.npc && !hers ? payParts(o) : null;
  const cost = hers ? null : eb(dealerPrice(o, x.extra ? 'extra' : 'off')), kind = o.paused?.kind, on = where?.at ?? 'none', G = onHim(o) ? x.goods ?? null : null, later = online ? '' : ' It goes on when a GM is connected.';
  /** What the Fixer asks a client for, in parts. */
  const asks = part ? `${eb(part.goods)} for the goods${part.bonus ? `, ${eb(part.bonus)} bonus` : ''}${part.fee ? ` and ${eb(part.fee)} for the delivery` : ''}` : '', bidSays = o.bid ? `“${bidLine(o, !!part?.fee && o.bid.total === o.charge - part.fee)}”` : '';
  let label = 'Under way', note = '', cls = 'fixer';
  const said = !hers && o.meet?.note && ['say', 'shit'].includes(o.meet.go) ? `“${o.meet.note}” ` : '', bad = inTrouble(o) && !hers, as = playing(o), them = as === 'client' ? buyer : 'the dealer';
  if (bad) { label = "It's going sideways"; cls = 'attention'; note = gm ? `${said ? `You said: ${said}` : ''}You are ${them}, and it's going sideways. Nothing has been taken or paid. Play it out, then say how it ended.` : `${said}It's going sideways with ${them}. Nothing has been taken or paid yet. Play it out.`; }
  else if (o.buys && !o.steps.stock) { // a list: each purchase says for itself how far it is (ui/list-view.js)
    const n = o.lines.filter((l) => hers ? o.have.includes(l.id) : o.buys.some((y) => y.state === 'delivered' && y.lines.some((z) => z.id === l.id))).length, there = n ? ` ${n} of ${o.lines.length} things ${n === 1 ? 'is' : 'are'} there.` : '';
    label = 'Sourcing'; cls = 'transit'; const t = o.parts ? o.tally.lines.reduce((s, l) => ({ here: s.here + l.there, more: s.more + l.open + l.coming, given: s.given + l.given }), { here: 0, more: 0, given: 0 }) : null; if (t && t.here && his) { label = 'You have some of it'; cls = 'holding'; }
    if (t) note = his ? (t.here ? `${buyer} takes it in parts. Bring what you have, or wait for the rest.` : `${buyer} takes it in parts: bring some of it as soon as you have it.`) : hers ? `${fixer} brings it in parts. You pay for each delivery when you get it, with a click of your own.` : `${buyer} takes it in parts. Every purchase and every delivery runs by itself.`;
    else note = his ? `You hand it over when you have all of it.${there}` : hers ? `${fixer} is getting it together. You pay nothing until you say so yourself.${there}` : `Every purchase runs by itself. Step in below if you want to.${there}`; }
  else if (inTransit(o)) { label = 'Sourcing'; cls = 'transit';
    note = his ? (o.track.dealer ? 'Your hours are in. When it turns up, the dealer wants to see you.' : 'Your hours are in. It is on its way.') : hers ? `${fixer} is asking around. You pay nothing until you say so yourself.` : "Leave it, or meddle: the dealer's price, how long it takes, or play the dealer yourself."; }
  else if (kind === 'dealer') { label = 'With the dealer'; cls = 'waiting'; note = his ? `${said || 'You put the money down. They look at it, then at you. '}`.trim() : hers ? `${fixer} is getting it for you.` : `You are the dealer. ${fixer} puts ${eb(o.buy?.total ?? 0)} on the table.`; }
  else if (kind === 'funds-fixer' || kind === 'funds-customer') { label = kind === 'funds-fixer' ? 'Short of money' : 'Waiting for the money'; cls = 'waiting'; note = `${wait}${his && can.walk ? ' Get the money, or walk away.' : ''}`; }
  else if (G?.bad) { label = o.buys || o.line.qty > 1 ? BAD : 'Where is it?'; cls = 'waiting'; note = `${G.say}${his && !o.npc ? ' If something is gone for good, end the deal.' : ''}`; }
  else if (G?.byHand && !(o.hands.customer?.got)) { label = "It can't be found"; cls = 'waiting'; const it = o.buys || o.line.qty > 1 ? 'them' : 'it', none = o.buys || o.line.qty > 1 ? 'None of it can be found any more.' : `The ${item} can't be found any more.`;
    note = hers ? (o.hands.fixer ? `${none} Did ${fixer} hand ${it} to you at the table? Then say so, and you pay ${due}. If not, don't: ${fixer} or the GM has to sort it out.` : `${none} ${fixer} has to sort it out. You have not paid.`) : his ? (o.hands.fixer ? `${none} ${buyer} has to say that they have ${it}. Nothing is paid until then.` : `${none} If you handed ${it} over at the table, say so: ${buyer} confirms it and pays. Otherwise put ${it} back, or end the deal.`)
      : `${none} If ${buyer} got ${it} from hand to hand, they say so, or you say it for them. If not, undo the deal.`; }
  else if (kind === 'goods' && G && !o.hands.customer?.got) { label = 'Changing hands'; cls = 'waiting'; note = `It is all together again, so the deal goes on.${later}`; }
  else if (['combat', 'identity', 'goods'].includes(kind)) { label = kind === 'goods' ? 'Where is it?' : kind === 'combat' ? 'In combat' : 'On hold'; cls = 'waiting'; note = `${wait}${kind === 'goods' && his && !x.own ? ' Put it back on you or in a stash.' : ''} Nothing was paid for it yet.`; }
  else if (atDealer(o)) { label = his ? 'The dealer is waiting' : hers ? 'Found it' : 'At the dealer'; cls = 'waiting';
    note = hers ? `${fixer} found it and is off to get it.` : o.buy ? `The dealer gets ${eb(o.buy.total)}.${later}` : his ? `${said || `“${dealerLine(o)}” `}${o.noExtra ? 'The free one is gone from the shelf, so nothing was paid. Your Haggle still counts: this is the price with the money off. ' : ''}They want ${cost}, out of your own pocket.${o.of ? '' : ' '}${o.of ? '' : o.npc ? `You ask ${buyer} ${asks}` : `${buyer} pays you ${due}`}${o.of ? '' : '.'}` : `${fixer} can pay ${cost} or walk away.${o.dealer ? ' You play the dealer: they wait for you once the money is down.' : ''}`; }
  else if (onHim(o)) {
    const at = on === 'fixer' ? 'on' : on === 'place' ? 'place' : on === 'buyer' ? 'buyer' : 'none';
    if (o.hands.fixer) {
      const paid = o.hands.customer || o.hands.npc;
      label = o.bid ? (his ? 'Take it or leave it' : 'Waiting for an answer') : paid ? (o.kept ? 'The GM is holding it' : online ? 'Changing hands' : 'Waiting for a GM to connect') : o.npc ? `Meeting ${buyer}` : hers ? 'Ready for you' : `Waiting for ${buyer} to pay`; cls = hers && !paid ? 'handoff' : o.npc && !paid && !o.bid ? 'holding' : 'waiting'; // amber while the goods wait with the Fixer (Lawless, 2026-12-27)
      note = o.bid ? (his ? `${bidSays} ${buyer} pays ${eb(o.bid.total)}, not ${due}. Take it, or keep the goods.` : `You offered ${eb(o.bid.total)} instead of ${due}. ${bidSays} ${fixer} takes it or keeps the goods.`) : paid ? (hers ? `You said yes to ${due}.${later}` : `${buyer} pays ${due}.${later}`) : o.npc ? (gm ? `You are ${buyer}. ${fixer} is standing there with your ${item} and asks ${asks}.` : `${said || `You are there and ask ${asks}. ${buyer} looks it over. `}${later}`.trim())
        : hers && x.own && on !== 'buyer' ? `${fixer} has it set aside for you. Pay, and it's yours.` : hers ? { on: `${fixer} is carrying it. Pay, and it's yours.`, place: o.buys ? `${fixer} has all of it: ${where?.name}. Pay, and it's yours.` : `It's ${where?.how ?? 'in'} ${where?.name}. Pay to close it; it stays there for you.`, buyer: 'You have it already. Pay to close it.', none: o.hands.customer?.got ? `You said you have it. You pay ${due}.${later}` : '' }[at]
          : `${buyer} has to pay ${due}. Only their own click does that.`;
    } else {
      label = his ? (x.own ? 'Set aside' : on === 'place' ? 'In the stash' : 'You have it') : `${fixer} has it`; if (his) cls = 'holding';
      note = hers ? `${fixer} tells you when it's ready.` : his && x.own ? `It's ${on === 'fixer' ? 'on your sheet' : on === 'buyer' ? `with ${buyer}` : `${where?.how ?? 'in'} ${where?.name}`}, set aside for ${buyer}. ${o.npc ? `You ask ${buyer} ${asks}.` : 'Tell them when it is ready.'}` : his ? { on: `${o.buys ? 'All of it is' : "It's"} on your sheet, marked “for ${buyer}”.${o.npc ? '' : ' Drop it in a stash if that is easier.'} ${o.npc ? `You ask ${buyer} ${asks}. ${part.fee ? 'They say yes or no to that when you meet.' : 'They pay when you meet.'}` : 'Then tell them it is ready.'}`, place: o.buys ? `You have all of it, marked “for ${buyer}”. Below is where each thing lies.` : `It's ${where?.how ?? 'in'} ${where?.name}, marked “for ${buyer}”.`, buyer: `${buyer} has it already.`, none: '' }[at] : x.own ? `${fixer} has it set aside for ${buyer}, where it was. ${o.npc ? '' : `They say when it is ready.`}`.trim() : `${fixer} ${o.took ? 'took it from the dealer without paying' : 'paid the dealer'} and carries it for ${buyer}.${o.took?.note ? ` “${o.took.note}”` : ''}`;
    }
  } else if (o.state === 'settling') note = online ? 'One moment.' : 'It goes on when a GM is connected.';
  const more = [];
  if (o.pending) more.push(hers ? `${fixer} asks ${eb(o.pending.total)} now. Say no and it stays ${eb(o.pending.original)}.` : `${his ? 'You' : fixer} asked for ${eb(o.pending.total)}. No answer yet.`);
  else if (o.refused && !hers) more.push(`${buyer} said no to ${eb(o.refused.total)}: it stays ${due}.`);
  if (o.state === 'settling' && (o.out.customer || o.out.fixer)) { const who = o.out.customer ? 'customer' : 'fixer', bought = o.buys ? boughtOf(o).length > 0 : o.steps.buy;
    more.push(me === who ? `You want out. Waiting for ${who === 'customer' ? fixer : buyer} to agree.` : gm ? `${who === 'customer' ? buyer : fixer} wants to end this deal.` : who === 'customer' ? `${buyer} wants out. You put in ${o.hours ?? 'your'}${o.hours ? 'h' : ' hours'}${bought ? ' and your own money. If you agree, the goods are yours to keep' : '. If you agree, those stay spent'}.` : `${fixer} wants to end the deal. You paid nothing.`); }
  if (gm && o.npc && onHim(o) && !o.hands.fixer) more.push(`You answer for ${buyer} when they meet.`); else if (gm && o.kept && !o.npc && !o.hands.fixer) more.push('You are holding this deal: it waits for you at the end.');
  // What this person can do, the one thing that moves it on first.
  const b = [];
  if (can.accept) b.push(B('accept', `Fine, ${eb(o.pending.total)}`, 'go'), B('decline', `No, ${eb(o.pending.original)} it is`, 'mini'));
  if (can.answer) b.push(B('answer', `Fine, ${eb(o.pending.total)}`, 'go', { go: 'yes' }), B('answer', `No, ${eb(o.pending.original)} it is`, 'mini', { go: 'no' }));
  // Something is missing: nobody can say ready, or pay, until it is together. Nothing can be found at all: only the buyer, or a GM for him, can say that he has it.
  const ready = !G || (!G.bad && !G.byHand), hand = !!G?.byHand && !!o.hands.fixer && !o.hands.customer?.got;
  if (can.fine && !G?.bad) b.push(B('fine', `Take ${eb(o.bid.total)}`, 'go'));
  if (can.receive && ready) b.push(B('receive', `Pay ${due}`, 'go'));
  if (hand && (can.receive || can.got)) b.push(B('byHand', `I got ${x.count > 1 ? `all ${x.count}` : 'it'} by hand…`, 'go'));
  if (can.buy) b.push(B('buy', `Pay ${x.shop ?? 'the dealer'} ${cost}`, 'go'));
  if (can.give && G?.byHand) b.push(B('give', `I handed ${x.count > 1 ? 'all of it' : 'it'} to ${buyer} already`, 'go'));
  else if (can.give && ready) b.push(o.npc ? B('give', `Meet ${buyer} and hand it over`, 'go') : B('give', o.buys ? "Order's ready: I have all of it" : on === 'place' ? `Order's ready: it's ${where.how ?? 'in'} ${where.name}` : on === 'fixer' ? "Order's ready: it's on me" : "Order's ready: they have it", 'go'));
  if (can['out-yes']) b.push(B('outYes', 'End the deal', 'set'), B('outNo', "No, the deal's on", 'mini'));
  const mid = b.length;
  if (can.revise) b.push(B('reprice', `Ask ${buyer} for more…`, 'cyan'));
  if (can.takeback && !gm) b.push(B('takeBack', 'Take it back', 'cyan'));
  if (can.inparts) b.push(B('inParts', hers ? 'Take it in parts' : `Let ${buyer} take it in parts`, 'cyan'));
  if (can.cut) b.push(B('cutOpen', hers ? "Don't wait for the rest…" : gm ? `${buyer} doesn't wait for the rest…` : "Stop looking for the rest…", 'amber'));
  if (can.walk) b.push(B('walk', o.bid ? 'Keep the goods…' : onHim(o) ? 'Keep it yourself…' : o.buys ? 'Drop the job…' : 'Walk away…', 'bad'));
  if (can['out-ask']) b.push(B('outAsk', his ? 'End this deal…' : 'I want out…', 'bad'));
  if (can['out-back']) b.push(B('outBack', 'Never mind, go on', 'cyan'));
  if (gm) {
    const say = B('move', 'Say something…', 'cyan', { go: 'say' }), shit = B('move', 'Start shit…', 'bad', { go: 'shit' }), money = eb(o.buy?.total ?? 0);
    if (can['meet-dealer']) b.push(...(bad ? [B('move', 'They hand it over after all', 'go', { go: 'hand' }), B('move', `The dealer keeps the ${money}…`, 'bad', { go: 'rob' }), B('move', `${fixer} takes it without paying…`, 'amber', { go: 'take' }), B('move', 'No deal, nobody paid…', 'mini', { go: 'off' }), say] : [B('move', 'Hand it over', 'go', { go: 'hand' }), say, shit, B('move', 'Call it off…', 'bad', { go: 'off' })]));
    if (can['meet-client']) b.push(...(bad ? [...(ready ? [B('stand', `They pay ${due} after all`, 'go', { side: 'npc' })] : []), B('move', 'They got away with it…', 'bad', { go: 'rob' }), B('move', `${fixer} keeps the goods, no deal…`, 'amber', { go: 'off' }), B('move', 'The goods are gone…', 'mini', { go: 'gone' }), say] : [...(ready ? [B('stand', o.bid ? `Pay ${due} after all` : `Pay ${due} and take it`, 'go', { side: 'npc' })] : []),
      ...(can.bid && part.fee && o.bid?.total !== o.charge - part.fee ? [B('bid', `Not for the delivery: ${eb(o.charge - part.fee)}`, 'amber', { what: 'fee', total: o.charge - part.fee })] : []), ...(can.bid && o.charge > 0 ? [B('bid', 'Pay less…', 'amber', { what: 'less' })] : []), say, shit, B('move', 'Walk away…', 'bad', { go: 'off' })]));
    if (can.arrive) b.push(B('arrive', 'It arrives now', 'go'));
    if (can.asks) b.push(B('asks', `Dealer's price: ${eb(asking(o))}…`, 'amber'));
    if (can.dealer) b.push(B('dealer', "I'll play the dealer", 'yellow')); if (can.undealer) b.push(B('undealer', 'Let the dealer run by himself', 'purple'));
    if (can['meet-say']) b.push(B('move', 'Say something as the dealer…', 'cyan', { go: 'say' }));
    if (can.delay) b.push(B('delay', 'Delay…', 'cyan'));
    if (can.keep) b.push(B('keep', 'Hold this deal', 'purple')); if (can.letgo) b.push(B('letgo', 'Let it go on', 'set'));
    if (can['stand-fixer'] && !G?.bad) b.push(B('stand', o.npc ? `Act for ${fixer}: meet ${buyer}` : `Act for ${fixer}: say it's ready`, 'cyan', { side: 'fixer' })); if (can['stand-customer'] && ready) b.push(B('stand', `Pay for ${buyer}`, 'cyan', { side: 'customer' }));
    if (hand && (can['stand-customer'] || can['stand-got'])) b.push(B('byHand', `${buyer} got ${x.count > 1 ? 'all of it' : 'it'} by hand…`, 'cyan'));
    if (can.takeback) b.push(B('takeBack', 'Take this delivery back', 'amber'));
    if (can.undo) b.push(B('undo', o.of ? 'Undo this purchase…' : 'Undo everything…', 'bad'));
  }
  return { label, cls, note: [note, ...more].filter(Boolean).join(' '), first: b.slice(0, mid).map((x) => tipped(x, o)), rest: b.slice(mid).map((x) => tipped(x, o)) };
}
/** How it ended when nobody got what they asked for. */
/** Of a list: what he paid a dealer for, as it stands (not what a GM took back). His own things are not bought. */
export const boughtOf = (o) => (o.buys ?? []).filter((b) => b.steps.buy && b.source?.kind !== 'own' && b.state !== 'refunded');
export function endedText(o, { me, fixer, buyer, eb }) {
  const e = o.ended ?? {}, his = me === 'fixer', who = his ? 'You' : fixer, word = e.note && me !== 'customer' ? ` “${e.note}”` : '', kept = o.buys ? `${boughtOf(o).some((b) => b.steps.stock) ? ` What ${his ? 'you' : fixer} bought stays with ${his ? 'you' : fixer}.` : ''}${o.buys.some((b) => b.source?.kind === 'own' && b.claim) ? ` ${his ? 'Your' : `${fixer}'s`} own things are back where they were.` : ''}` : o.source?.kind === 'own' ? ` ${his ? 'Your' : `${fixer}'s`} own things are back where they were.` : o.steps.stock ? ` What ${his ? 'you' : fixer} bought stays with ${his ? 'you' : fixer}.` : '', gone = ` The hours stay spent${o.steps.buy && !o.steps.stock ? `, and so is the ${eb(o.buy?.total ?? 0)}` : ''}.`;
  if (o.parts && o.drops?.some((d) => d.state === 'delivered')) { const paid = o.tally.money.paid; return `${e.how === 'agreed' ? 'It was called off together' : his ? 'You dropped the rest' : `${fixer} dropped the rest`}. ${me === 'customer' ? `You paid ${eb(paid)} for what you got, and it stays yours.` : `${buyer} paid ${eb(paid)} for what they got.${kept}`}`; }
  if (e.how === 'cut') return `${me === 'customer' ? 'You' : e.by === 'fixer' ? who : buyer} took everything off the list. Nobody paid.${me === 'customer' ? '' : kept}`;
  if (me === 'customer') return `${e.how === 'agreed' ? 'You both called it off.' : `It came to nothing on ${fixer}'s side.`} You paid nothing.`;
  if (e.how === 'agreed') return `${his ? `You and ${buyer}` : `${fixer} and ${buyer}`} called it off together.${o.buys ? `${kept}${gone}` : kept || gone}`;
  if (o.buys && ['walked', 'kept'].includes(e.how)) return `${who} dropped the job. ${buyer} paid nothing.${o.buys.some((b) => b.steps.stock) ? ` What was bought stays with ${his ? 'you' : fixer}.` : ''}`;
  if (e.how === 'walked') return `${who} walked away from the dealer.${gone}`;
  if (e.how === 'kept') return `${who} kept what ${buyer} ordered.${o.source?.kind === 'own' ? kept : ''}`;
  if (e.by === 'client') return e.how === 'gone' ? `The goods are gone. Nobody paid.${word}` : e.how === 'robbed' ? `${buyer} got away with the goods. No money.${word}` : `${buyer} walked away without buying.${word}${kept}`;
  return e.how === 'robbed' ? `The dealer kept the money and the goods.${word}${gone}` : `The dealer called it off.${word}${gone}`;
}
