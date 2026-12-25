/**
 * core/tasks.js — every open order as one line for one person: what needs them, and what waits on someone else.
 * Pure. Worked out from the orders as they are now, so nothing depends on a message having been read. It uses the same
 * rules as the window (`actionsFor`, `gmQueue`). Made for the RAVEN//OS console; any window can use it.
 * A row is { id, orderId, tab, state: 'needs' | 'waiting' | 'deal', title, detail, action, actorId, hold: 'keep' | 'letgo' | null, arrive }.
 * `world` is the campaign clock (seconds), for goods that are on their way.
 */
import { STATE, STATE_LABEL, WAIT, actionsFor, gmQueue, handsLeft, atHand, inTransit } from './orders.js';
import { etaText } from './transit.js';

const DONE = new Set([STATE.DELIVERED, STATE.DECLINED, STATE.CANCELLED, STATE.REFUNDED, STATE.RESOLVED]);
const WITH_GM = new Set([STATE.ATTENTION, STATE.REVIEW, STATE.RECONCILE, STATE.REFUNDING]);
const item = (o) => `${o.line.name}${o.line.qty > 1 ? ` ×${o.line.qty}` : ''}`;
const waits = atHand;
const coming = (o, world) => (inTransit(o) && o.eta ? `Arrives ${etaText(o.eta, world)}.` : null);
const why = (w) => w?.private?.text || (WAIT[w?.kind] ? `${WAIT[w.kind].label}.` : null);

/** `who(order)` gives { fixer, buyer } as this person knows them; `eb` writes an amount; `now` is the server's time. */
export function tasksFor(orders, { userId, isGM = false, who, eb, now = Date.now(), world = 0 }) {
  return isGM ? forGM(orders, { who, eb, now, world }) : orders.map((o) => forPerson(o, { userId, who: who(o), eb, world })).filter(Boolean);
}

function forPerson(o, { userId, who, eb, world }) {
  const fixer = o.fixerUserId === userId, mine = o.customerUserId === userId;
  if ((!fixer && !mine) || DONE.has(o.state)) return null;
  const can = new Set(actionsFor(o, { userId })), due = eb(o.charge ?? o.authorizedTotal), left = waits(o) ? handsLeft(o) : [];
  const row = (side, state, title, detail, action = 'Open') => ({ id: o.id, orderId: o.id, tab: side === 'fixer' ? 'desk' : 'orders', state, title, detail, action, hold: null, actorId: side === 'fixer' ? o.fixerActorId : o.customerActorId, arrive: false });
  if (fixer) {
    if (can.has('take')) return row('fixer', 'needs', `${who.buyer} has a job for you: ${item(o)}`, `Pays ${eb(o.authorizedTotal)}.`, 'See the job');
    if (can.has('handover')) return row('fixer', 'needs', `Get ${item(o)} for ${who.buyer}`, `You took the job for ${eb(o.authorizedTotal)}.`, 'Source it');
    if (can.has('fulfil')) return row('fixer', 'needs', `${who.buyer} wants ${item(o)}`, `Up to ${eb(o.authorizedTotal)}.`, 'Source it');
    if (can.has('give')) return row('fixer', 'needs', `${item(o)} for ${who.buyer}`, o.sides.includes('customer') && !left.includes('customer') ? `${who.buyer} is ready and pays ${due}. Waiting for you.` : `You are holding it. ${due} changes hands when you both accept.`, 'Hand Off');
  }
  if (mine) {
    if (can.has('accept')) return row('customer', 'needs', `${who.fixer} asks ${eb(o.pending.total)} for ${item(o)}`, `You had approved ${eb(o.pending.original)}.`, 'Answer');
    if (can.has('receive')) return row('customer', 'needs', `${item(o)} from ${who.fixer}`, `${!left.includes('fixer') ? `${who.fixer} is ready.` : `${who.fixer} has it.`} You pay ${due}.`, 'Hand Off');
  }
  const side = mine ? 'customer' : 'fixer', other = mine ? who.fixer : who.buyer;
  const detail = coming(o, world) ? `${coming(o, world)}${o.eta.note ? ` “${o.eta.note}”` : ''}` : waits(o) ? (o.paused.kind !== 'handoff' ? why(o.paused) : left.length ? `You are ready. Waiting for ${other}. ${due}.` : o.kept ? 'You are both ready. The GM is holding this deal.' : 'You are both ready. It changes hands when a GM is connected.')
    : o.state === STATE.REQUESTED || o.state === STATE.ACCEPTED ? `Waiting for ${other} to source it.`
      : o.state === STATE.REVISED ? `Waiting for ${who.buyer} to answer ${eb(o.pending?.total ?? o.authorizedTotal)}.`
        : o.state === STATE.APPROVAL ? 'Waiting for the GM to approve it.' : WITH_GM.has(o.state) ? 'With the GM.' : why(o.paused ?? o.waiting) ?? `${STATE_LABEL[o.state] ?? 'Open'}.`;
  return row(side, 'waiting', !o.fixerActorId ? item(o) : mine ? `${item(o)} from ${who.fixer}` : `${item(o)} for ${who.buyer}`, detail);
}

function forGM(orders, { who, eb, now, world }) {
  const queue = new Set(gmQueue(orders, { now }).map((o) => o.id)), out = [];
  for (const o of orders) {
    if (DONE.has(o.state)) continue;
    const w = who(o), can = new Set(actionsFor(o, { userId: null, isGM: true })), due = eb(o.charge ?? o.authorizedTotal), left = waits(o) ? handsLeft(o) : [];
    const hold = can.has('letgo') ? 'letgo' : can.has('keep') ? 'keep' : null, pair = !o.fixerActorId ? `${w.buyer}, retail, ${due}.` : o.fixerActorId === o.customerActorId ? `${w.fixer}, for their own use, ${due}.` : `${w.fixer} to ${w.buyer}, ${due}.`, way = coming(o, world);
    const row = (state, title, detail, action = 'Open') => out.push({ id: o.id, orderId: o.id, tab: 'gm', state, title, detail, action, actorId: null, hold, arrive: can.has('arrive') });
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
