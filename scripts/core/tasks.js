/**
 * core/tasks.js — every open order as one line for one person: what needs them, and what waits on someone else.
 * Pure. Worked out from the orders as they are now, so nothing depends on a message having been read. It uses the same
 * rules as the window (`actionsFor`, `gmQueue`). Made for the RAVEN//OS console; any window can use it.
 * A row is { id, orderId, tab, state: 'needs' | 'waiting' | 'deal', title, detail, action, actorId, hold: 'keep' | 'letgo' | null, arrive }.
 * `world` is the campaign clock (seconds), for goods that are on their way.
 * For the console's "In progress" (0.17.0) a row also says who or what it waits for (`waitsOn`), how far it is (`steps`: [{ label, state }]) and,
 * for goods on their way, since when and until when in campaign time (`bar`: { from, to }).
 */
import { STATE, STATE_LABEL, WAIT, actionsFor, gmQueue, handsLeft, atHand, inTransit, payParts, canAnswer, goodsPay } from './orders.js';
import { etaText } from './transit.js';
import { stage, asking, dealerLine, dealerPrice, playing, inTrouble, bidLine, trackOf, atDealer } from './deal.js';
import { openLines, buyDone } from './job.js';
import { lineText, faceOf, liveDrop, unitsIn, linesOf } from './requisition.js';

const DONE = new Set([STATE.DELIVERED, STATE.DECLINED, STATE.CANCELLED, STATE.REFUNDED, STATE.RESOLVED, STATE.ENDED]);
const WITH_GM = new Set([STATE.ATTENTION, STATE.REVIEW, STATE.RECONCILE, STATE.REFUNDING]);
const item = (o) => `${o.line.name}${o.line.qty > 1 ? ` ×${o.line.qty}` : ''}`;
const waits = atHand;
const coming = (o, world) => (inTransit(o) && o.eta ? `Arrives ${etaText(o.eta, world)}.` : null);
const why = (w) => w?.private?.text || (WAIT[w?.kind] ? `${WAIT[w.kind].label}.` : null);

const goods = (b) => b.lines.map(lineText).join(', ');
/** Of a list: the purchase that needs the Fixer first, those on their way (the slowest first), and how many things are there. */
const parts = (o) => { const live = o.buys.filter((b) => b.state === STATE.SETTLING || b.state === STATE.READY), way = live.filter(inTransit).sort((a, b) => b.eta.at - a.eta.at);
  return { trouble: live.find(inTrouble), dealer: live.find((b) => atDealer(b) && !b.buy), stuck: o.buys.find((b) => WITH_GM.has(b.state)), way, open: openLines(o), has: o.buys.filter(buyDone).flatMap((b) => b.lines).length }; };
/** What is still to be found, by what it asks of him: to choose where it comes from, a way that opened, or nothing, because he keeps an eye out for it (0.27.0). `eye.parts`: thing → { hit, came }. */
const eyesOn = (open, eye) => { const on = (l) => eye?.parts?.get(l.id) ?? null; return { choose: open.filter((l) => !on(l) || on(l).came), hits: open.filter((l) => on(l) && !on(l).came && on(l).hit), quiet: open.filter((l) => on(l) && !on(l).came && !on(l).hit), say: (l) => on(l).hit }; };
/** "2 of 4 items are there." */
const many = (o) => !!o.lines && unitsIn(o.lines) > 1;
const hasText = (o, n) => (o.parts && o.tally ? `${o.tally.lines.reduce((k, l) => k + l.given, 0)} of ${unitsIn(linesOf(o))} handed over.` : n ? ((k) => `${k} of ${unitsIn(linesOf(o))} items ${k === 1 ? 'is' : 'are'} there.`)(o.tally ? o.tally.lines.reduce((m, l) => m + l.there, 0) : n) : '');

/** Who or what an open order waits for, in a few words. `me`: 'fixer', 'customer' or 'gm'; what waits for them themselves is not said here. */
export function waitsOn(o, { who, me, online = true, state = () => null }) {
  const at = stage(o), g = at ? state(o) : null, fixer = me === 'fixer' ? 'you' : who.fixer, buyer = me === 'customer' ? 'you' : who.buyer, on = (n) => `Waiting for ${n}`;
  if (at === 'parts') { const p = parts(o); return p.stuck || p.trouble ? 'Waiting for the GM' : p.way.length && !p.dealer && !p.open.length ? 'Items being delivered' : me === 'fixer' && !p.dealer && !p.open.length ? 'Under way' : on(me === 'fixer' ? 'you' : o.parts ? `${fixer} to bring it` : `${fixer} to get all of it`); }
  if (inTransit(o)) return 'Items being delivered';
  if (at) {
    if (inTrouble(o)) return me === 'gm' ? on('you') : 'Waiting for the GM';
    if (g === 'bad') return on(me === 'fixer' ? 'you' : `${fixer} to bring it together`);
    if (g === 'hand' && !o.hands.customer?.got) return on(o.hands.fixer ? `${buyer} to say they have it`.replace('you to say they', 'you to say you') : fixer);
    if (o.pending) return on(`${buyer} to answer`);
    if (at === 'found') return on(me === 'fixer' ? 'you' : `${fixer} to see the dealer`);
    if (at === 'dealer') return 'Waiting for the dealer';
    if (at === 'has') return on(me === 'fixer' ? 'you' : o.npc ? `${fixer} to meet ${buyer}` : `${fixer} to say it's ready`);
    if (at === 'ready') return o.npc ? (o.bid ? on(`${fixer} to answer`) : on(buyer)) : on(`${buyer} to pay`);
    return online ? 'Going through' : 'Waiting for the GM';
  }
  if (o.state === STATE.REQUESTED) return on(o.fixerActorId ? `${fixer} to negotiate` : 'the GM'); // the Negotiation (0.18.0): it ends when he locks it in
  if (o.state === STATE.ACCEPTED) return on(`${fixer} to lock it in`);
  if (o.state === STATE.REVISED) return on(`${buyer} to answer`);
  if (o.state === STATE.APPROVAL || WITH_GM.has(o.state)) return 'Waiting for the GM';
  if (waits(o)) { const left = handsLeft(o); return left.length ? on(left.map((s) => (s === 'npc' ? 'the GM' : s === 'fixer' ? fixer : buyer)).join(' and ')) : 'Waiting for the GM'; }
  const w = o.paused ?? o.waiting; if (!w) return online ? 'Going through' : 'Waiting for the GM';
  return { downtime: on(`${o.fixerActorId ? fixer : buyer}'s work hours`), combat: 'Waiting for the fight to end', 'funds-customer': on(`${buyer} to have the money`), 'funds-fixer': on(`${fixer} to have the money`), goods: on('the goods') }[w.kind]?.replace("you's", 'your') ?? 'Waiting for the GM';
}
/** What the console draws on a row: who it waits for, the bar and the steps. */
function drawn(o, job, x) {
  const steps = trackOf(job, { live: !!job.track || (job.live && !job.claim) }), slow = job.buys?.length ? parts(job).way[0] : null, e = slow ? slow.eta : inTransit(o) && o.eta?.at ? o.eta : null;
  return { waitsOn: waitsOn(o, x), ...(e && e.at > e.from ? { bar: { from: e.from, to: e.at } } : {}), ...(steps ? { steps: steps.map((s) => ({ label: s.label, state: s.at || 'todo' })) } : {}) };
}

/** `who(order)` gives { fixer, buyer } as this person knows them; `eb` writes an amount; `now` is the server's time. */
/** `eye` (0.23.0): the jobs he keeps an eye out for, by order id: { hit }, where `hit` says in a sentence what turned up, or is null. Of a job for several things: { parts: Map(thing → { hit, came }) }. `kept(order)`: does the Fixer of somebody's own order keep an eye out for it? */
export function tasksFor(orders, { userId, isGM = false, who, eb, now = Date.now(), world = 0, online = true, eye = new Map(), kept = () => false, goods: state = () => null }) {
  // In parts, with a delivery going on: that is what the row is about, unless something else about the job needs him.
  const by = new Map(), one = (o) => (isGM ? forGM([o], { who, eb, now, world, state })[0] ?? null : forPerson(o, { userId, who: who(o), eb, world, eye: eye.get(o.id), kept, state }));
  const rows = orders.map((o) => { const f = faceOf(o), a = one(f), b = f === o || a?.state === 'needs' ? null : one(o), r = b?.state === 'needs' ? b : a ?? b; by.set(o.id, r === b && b ? o : f); return r; }).filter(Boolean), whole = new Map(orders.map((o) => [o.id, o]));
  return rows.map((r) => { const o = by.get(r.orderId), d = drawn(o, whole.get(r.orderId), { who: who(o), me: isGM ? 'gm' : r.tab === 'desk' ? 'fixer' : 'customer', online, state }); if (r.state === 'needs') delete d.waitsOn; else if (r.eye) d.waitsOn = 'Keeping an eye out'; else if (r.looks && state(o) !== 'bad') { d.waitsOn = r.looks; delete r.looks; }
    /** A client's answer a GM can give without opening the deal: pay what is asked, or not for the delivery. */
    const fee = isGM && r.state === 'needs' && o.npc && playing(o) === 'client' && !o.bid && !inTrouble(o) && state(o) !== 'bad' ? payParts(o).fee : null;
    return { ...r, ...d, ...(fee === null ? {} : { meet: { pay: o.charge, ...(fee > 0 ? { noFee: o.charge - fee } : {}) } }) }; });
}

function forPerson(o, { userId, who, eb, world, eye = null, kept, state = () => null }) {
  const fixer = o.fixerUserId === userId, mine = o.customerUserId === userId;
  if ((!fixer && !mine) || DONE.has(o.state)) return null;
  const can = new Set(actionsFor(o, { userId })), due = eb(o.charge ?? o.authorizedTotal), left = waits(o) ? handsLeft(o) : [];
  const row = (side, state, title, detail, action = 'Open') => ({ id: o.id, orderId: o.id, tab: side === 'fixer' ? 'desk' : 'orders', state, title, detail, action, hold: null, actorId: side === 'fixer' ? o.fixerActorId : o.customerActorId, arrive: false });
  const at = stage(o);
  if (at) { // a deal on the track
    if (mine && can.has('accept')) return row('customer', 'needs', `${who.fixer} asks ${eb(o.pending.total)} for ${item(o)}`, `Say no and it stays ${eb(o.pending.original)}.`, 'Answer');
    if (can.has('out-yes')) return row(fixer ? 'fixer' : 'customer', 'needs', `${fixer ? who.buyer : who.fixer} wants out: ${item(o)}`, fixer ? 'Your hours stay spent. What you bought stays yours.' : 'You paid nothing.', 'Answer');
    if (fixer && at === 'parts') { const p = parts(o), name = `${item(o)} for ${who.buyer}`, came = o.buys.find((b) => b.state === STATE.ACCEPTED && b.returned && p.open.some((l) => b.lines.some((x) => x.id === l.id)));
      if (p.trouble) return row('fixer', 'needs', `It's going sideways: ${goods(p.trouble)}`, 'With the dealer. Play it out.', 'Open');
      if (p.dealer) return row('fixer', 'needs', `The dealer has ${goods(p.dealer)}`, `${eb(dealerPrice(p.dealer))}. For ${who.buyer}.`, 'Go see them');
      const E = eyesOn(p.open, eye);
      if (E.choose.length) return row('fixer', 'needs', name, came && came.lines.some((x) => E.choose.some((l) => l.id === x.id)) ? `${goods(came)}: ${came.returned.reason}` : `Still to find: ${E.choose.map(lineText).join(', ')}.`, 'Choose where');
      if (E.hits.length) return row('fixer', 'needs', `A way opened: ${E.hits.map((l) => l.name).join(', ')}`, `${E.hits.map(E.say).join(' ')} For ${who.buyer}.`, 'Choose where');
      const here = o.parts ? o.tally.lines.reduce((n, l) => n + l.there, 0) : 0; if (here && !p.way.length && !liveDrop(o)) return row('fixer', 'needs', name, `You have ${here} of them here. ${hasText(o)}`, 'Hand over');
      // Everything else is done or on its way: it rests only when nothing is going on at all.
      const looks = E.quiet.length ? `You keep an eye out for ${E.quiet.map(lineText).join(', ')}. ` : '', rests = !!looks && !liveDrop(o) && !p.stuck && !o.buys.some((b) => [STATE.SETTLING, STATE.READY, STATE.REFUNDING].includes(b.state));
      return { ...(rests ? { eye: true } : looks ? { looks: p.way.length ? 'Items being delivered' : 'Under way' } : {}), ...row('fixer', 'waiting', name, `${looks}${here ? `${here} here to bring. ` : ''}${p.way.length ? `Arrives ${etaText(p.way[0].eta, world)}. ` : ''}${hasText(o, p.has)}`.trim() || 'Under way.') }; }
    if (mine && at === 'parts') return row('customer', 'waiting', `${item(o)} from ${who.fixer}`, `${who.fixer} is ${kept(o) ? 'keeping an eye out for the rest' : 'on it'}. ${hasText(o, o.have?.length ?? 0)}`.trim());
    const g = state(o); // counted, thing by thing (foundry/goods.js): no "ready" and no "Pay" while something is missing
    if (g === 'bad' && fixer && !inTrouble(o)) return row('fixer', 'needs', `${item(o)} for ${who.buyer}`, 'Not all of it is together. Nothing can change hands until it is.', 'See what is missing');
    if (g === 'bad' && mine) return row('customer', 'waiting', `${item(o)} from ${who.fixer}`, `Not all of it is together. ${who.fixer} has to sort it out, and you pay nothing yet.`);
    if (g === 'hand' && !o.hands.customer?.got) {
      if (mine && o.hands.fixer) return row('customer', 'needs', `${item(o)} from ${who.fixer}`, `It can't be found any more. Did you get it by hand? ${due}.`, 'Answer');
      if (fixer) return row('fixer', o.hands.fixer ? 'waiting' : 'needs', `${item(o)} for ${who.buyer}`, o.hands.fixer ? `${who.buyer} has to say that they have it.` : "It can't be found any more. Say so if you handed it over.", o.hands.fixer ? 'Open' : 'Look'); }
    if (fixer && at === 'found') return row('fixer', 'needs', `The dealer has ${item(o)}`, `“${dealerLine(o)}” ${eb(dealerPrice(o))}.`, 'Go see them');
    if (fixer && at === 'has') return row('fixer', 'needs', `${item(o)} for ${who.buyer}`, o.pending ? `Waiting for ${who.buyer} to answer ${eb(o.pending.total)}.` : o.npc ? `You have it. You ask ${who.buyer} ${due}.` : `You have it. Tell ${who.buyer} when it's ready.`, o.npc ? 'Meet them' : "It's ready");
    if (mine && at === 'ready' && can.has('receive')) return row('customer', 'needs', `${item(o)} ${many(o) ? 'are' : 'is'} ready`, `${who.fixer} has ${o.jobId ? 'this part' : o.lines ? 'all of it' : 'it'} for you. ${due}.`, 'Pay');
    if (fixer && inTrouble(o)) return row('fixer', 'needs', `It's going sideways: ${item(o)}`, `With ${playing(o) === 'client' ? who.buyer : 'the dealer'}. Play it out.`, 'Open');
    if (fixer && o.bid) return row('fixer', 'needs', `${who.buyer} offers ${eb(o.bid.total)}, not ${due}`, `“${bidLine(o, o.bid.total === o.charge - payParts(o).fee)}” Take it, or keep the ${o.line.name}.`, 'Answer');
    const side = fixer ? 'fixer' : 'customer', name = fixer ? `${item(o)} for ${who.buyer}` : `${item(o)} from ${who.fixer}`;
    return row(side, 'waiting', name, coming(o, world) ? `${coming(o, world)}${o.eta.note ? ` “${o.eta.note}”` : ''}` : at === 'dealer' && fixer ? 'The dealer is looking at your money.' : at === 'ready' ? (o.npc ? `You are with ${who.buyer}. They look it over.` : `Waiting for ${who.buyer} to pay ${due}.`) : at === 'paid' ? 'It goes through when a GM is connected.' : at === 'held' && o.paused ? why(o.paused) ?? 'Under way.' : fixer ? 'Under way.' : `${who.fixer} is on it.`);
  }
  if (fixer) {
    const E = o.lines && eye ? eyesOn(openLines(o), eye) : null, free = ['take', 'handover', 'fulfil'].some((a) => can.has(a));
    if (E && free && !E.choose.length && E.hits.length) return row('fixer', 'needs', `A way opened: ${E.hits.map((l) => l.name).join(', ')}`, `${E.hits.map(E.say).join(' ')} For ${who.buyer}.`, 'See the job');
    if (eye && free && (!E || (!E.choose.length && E.quiet.length))) return eye.hit ? row('fixer', 'needs', `A way opened: ${item(o)}`, `${eye.hit} For ${who.buyer}.`, 'See the job') : { ...row('fixer', 'waiting', `${item(o)} for ${who.buyer}`, 'It stays open. You hear when there is a way.'), eye: true };
    if (can.has('take')) return row('fixer', 'needs', `${who.buyer} has a new requisition for you: ${item(o)}`, `Pays ${eb(goodsPay(o))}.`, 'See the job');
    if (can.has('handover')) return row('fixer', 'needs', `Get ${item(o)} for ${who.buyer}`, `You took the job for ${eb(goodsPay(o))}. Lock it in to start the sourcing.`, 'Negotiate');
    if (can.has('fulfil')) return row('fixer', 'needs', `${who.buyer} wants ${item(o)}`, `Up to ${eb(o.authorizedTotal)}.`, 'Negotiate');
    if (can.has('give')) return row('fixer', 'needs', `${item(o)} for ${who.buyer}`, o.sides.includes('customer') && !left.includes('customer') ? `${who.buyer} is ready and pays ${due}. Waiting for you.` : `You are holding it. ${due} changes hands when you both accept.`, 'Hand Off');
  }
  if (mine) {
    if (can.has('accept')) return row('customer', 'needs', `${who.fixer} asks ${eb(o.pending.total)} for ${item(o)}`, `You had approved ${eb(o.pending.original)}.`, 'Answer');
    if (can.has('receive')) return row('customer', 'needs', `${item(o)} from ${who.fixer}`, `${!left.includes('fixer') ? `${who.fixer} is ready.` : `${who.fixer} has it.`} You pay ${due}.`, 'Hand Off');
  }
  const side = mine ? 'customer' : 'fixer', other = mine ? who.fixer : who.buyer;
  if (mine && !fixer && kept(o)) return { ...row('customer', 'waiting', `${item(o)} from ${who.fixer}`, `${who.fixer} is keeping an eye out.`), eye: true };
  const detail = coming(o, world) ? `${coming(o, world)}${o.eta.note ? ` “${o.eta.note}”` : ''}` : waits(o) ? (o.paused.kind !== 'handoff' ? why(o.paused) : left.length ? `You are ready. Waiting for ${other}. ${due}.` : o.kept ? 'You are both ready. The GM is holding this deal.' : 'You are both ready. It changes hands when a GM is connected.')
    : o.state === STATE.REQUESTED || o.state === STATE.ACCEPTED ? `Waiting for ${other} to source it.`
      : o.state === STATE.REVISED ? `Waiting for ${who.buyer} to answer ${eb(o.pending?.total ?? o.authorizedTotal)}.`
        : o.state === STATE.APPROVAL ? 'Waiting for the GM to approve it.' : WITH_GM.has(o.state) ? 'With the GM.' : why(o.paused ?? o.waiting) ?? `${STATE_LABEL[o.state] ?? 'Open'}.`;
  return row(side, 'waiting', !o.fixerActorId ? item(o) : mine ? `${item(o)} from ${who.fixer}` : `${item(o)} for ${who.buyer}`, detail);
}

function forGM(orders, { who, eb, now, world, state = () => null }) {
  const queue = new Set(gmQueue(orders, { now }).map((o) => o.id)), out = [];
  for (const o of orders) {
    if (DONE.has(o.state)) continue;
    const w = who(o), can = new Set(actionsFor(o, { userId: null, isGM: true })), due = eb(o.charge ?? o.authorizedTotal), left = waits(o) ? handsLeft(o) : [];
    const hold = o.npc && (o.track || !o.claim) ? null : can.has('letgo') ? 'letgo' : can.has('keep') ? 'keep' : null, pair = !o.fixerActorId ? `${w.buyer}, retail, ${due}.` : o.fixerActorId === o.customerActorId ? `${w.fixer}, for their own use, ${due}.` : `${w.fixer} to ${w.buyer}, ${due}.`, way = coming(o, world);
    const row = (state, title, detail, action = 'Open') => out.push({ id: o.id, orderId: o.id, tab: 'gm', state, title, detail, action, actorId: null, hold, arrive: can.has('arrive') });
    const at = stage(o), asDealer = can.has('dealer'), push = (state, title, detail, action = 'Open') => { row(state, title, detail, action); Object.assign(out.at(-1), { dealer: asDealer }); };
    if (at) {
      if (at === 'parts') { const p = parts(o), d = o.buys.find((b) => stage(b) === 'dealer'), name = `${item(o)} for ${w.buyer}`;
        if (p.trouble) push('needs', `It's going sideways: ${goods(p.trouble)}`, 'You are the dealer. Say how it ended.', 'How it ended');
        else if (d) push('needs', `You are the dealer: ${goods(d)}`, `${w.fixer} puts ${eb(d.buy.total)} on the table.`, 'Play the deal');
        else if (p.stuck || queue.has(o.id)) push('needs', name, p.stuck ? `${goods(p.stuck)} needs a look.` : why(o.buys.map((b) => b.paused ?? b.waiting).find((x) => WAIT[x?.kind]?.gm)) ?? 'Something is stuck.', 'Look');
        else push('deal', name, `${pair} ${p.way.length ? `Arrives ${etaText(p.way[0].eta, world)}. ` : ''}${hasText(o, p.has)}${p.dealer ? ` The dealer has ${goods(p.dealer)}.` : ''}`.trim());
        continue; }
      if (inTrouble(o)) push('needs', `It's going sideways: ${item(o)}`, `You are ${playing(o) === 'client' ? w.buyer : 'the dealer'}. Say how it ended.`, 'How it ended');
      else if (canAnswer(o)) push('needs', `You are ${w.buyer}`, `${w.fixer} asks ${eb(o.pending.total)} instead of ${eb(o.pending.original)} for ${item(o)}.`, 'Answer them');
      else if (state(o) === 'bad') push('deal', item(o), `${pair} Not all of it is together: nothing can change hands.`);
      else if (state(o) === 'hand' && !o.hands.customer?.got) push('deal', item(o), `${pair} It can't be found any more. ${o.hands.fixer ? `${w.buyer} has to say that they have it.` : ''}`.trim());
      else if (at === 'dealer') push('needs', `You are the dealer: ${item(o)}`, `${w.fixer} puts ${eb(o.buy.total)} on the table.`, 'Play the deal');
      else if (playing(o) === 'client' && !o.bid) push('needs', `You are ${w.buyer}`, `${w.fixer} is there with ${item(o)} and asks ${due}.`, 'Answer them');
      else if (o.kept && at === 'paid') push('needs', `You are holding ${item(o)}`, pair);
      else push('deal', item(o), `${pair} ${way ?? { found: `The dealer wants ${eb(asking(o))}.`, has: `${w.fixer} has it.`, ready: o.bid ? `You offered ${eb(o.bid.total)}. ${w.fixer} has to answer.` : o.npc ? 'They are meeting.' : `Ready. ${w.buyer} still has to pay.`, paid: 'Going through.' }[at] ?? why(o.paused) ?? 'Under way.'}${o.dealer ? ' You play the dealer.' : ''}${o.kept && !o.npc ? ' You are holding it.' : ''}`);
      continue;
    }
    if (queue.has(o.id)) {
      if (left.includes('npc')) row('needs', `You are ${w.buyer}`, `${w.fixer} has ${item(o)} for you. You pay ${due}.`, 'Play the deal');
      else if (waits(o) && o.kept) row('needs', `You are holding ${item(o)}`, `${pair}${left.length ? '' : ' Both are ready.'}`);
      else if (o.state === STATE.APPROVAL) row('needs', `${item(o)} for ${w.buyer}`, `Needs your approval. ${eb(o.authorizedTotal)}.`, 'Decide');
      else row('needs', `${item(o)} for ${w.buyer}`, why(o.paused ?? o.waiting) ?? `${STATE_LABEL[o.state] ?? 'Stuck'}.`, 'Look');
    } else if (way) row('deal', item(o), `${pair} ${way}${o.kept ? ' You will hold it at the Hand Off.' : ''}`);
    else if (o.fixerActorId && o.fixerActorId !== o.customerActorId) {
      const ready = waits(o) ? o.sides.filter((s) => !left.includes(s)).map((s) => (s === 'fixer' ? w.fixer : w.buyer)) : [];
      const at = waits(o) ? (o.paused.kind !== 'handoff' ? why(o.paused) : ready.length ? `${ready.join(' and ')} ${ready.length === 1 ? 'is' : 'are'} ready.` : 'The goods are there. Nobody has accepted yet.')
        : o.state === STATE.REQUESTED ? (o.npc ? 'Not answered yet.' : 'Not sourced yet.') : o.state === STATE.ACCEPTED ? 'Taken, not sourced yet.' : o.state === STATE.REVISED ? 'A new price is on the table.' : why(o.paused ?? o.waiting) ?? `${STATE_LABEL[o.state] ?? 'Open'}.`;
      row('deal', item(o), `${pair} ${at}${o.kept && !waits(o) ? ' You will hold it at the Hand Off.' : ''}`);
    }
  }
  return out;
}
