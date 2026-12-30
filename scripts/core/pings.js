/**
 * core/pings.js — what is worth telling one person about one order, worked out from how it was and how it is now.
 * Pure. Nobody is told about his own click: each line goes to the side that was waiting for it.
 * A ping is { kind, tab, orderId, text }: enough for any window (or a later hub) to open exactly that order.
 */
import { STATE, WAIT, handsLeft, atHand, inTransit, actionsFor, payParts, canAnswer } from './orders.js';
import { stage, playing, dealerPrice, bidLine } from './deal.js';
import { faceOf, unitsIn, lineText } from './requisition.js';

const waits = atHand;
/** Only what a GM has to do something about, and did not cause himself. */
const forGM = (o) => (o.track && o.state === STATE.SETTLING ? (canAnswer(o) ? 'raise' : stage(o) === 'dealer' ? 'dealer' : playing(o) === 'client' && !o.bid ? 'npc' : null) : o.state === STATE.APPROVAL ? 'approval' : o.state === STATE.ATTENTION || o.state === STATE.RECONCILE ? 'trouble'
  : waits(o) && handsLeft(o).includes('npc') ? 'npc' : (o.state === STATE.READY && WAIT[o.waiting?.kind]?.gm) || (o.state === STATE.SETTLING && WAIT[o.paused?.kind]?.gm) ? 'trouble' : null);

/** The part of an order that pings look at. Kept from one look to the next. */
export const snapshot = (o) => ({ state: o.state, waits: waits(o), left: waits(o) ? handsLeft(o) : [], returns: o.returns ?? 0, rev: o.pending?.rev ?? null, gm: forGM(o), way: inTransit(o), etas: o.etas ?? 0,
  ...(o.buys ? { parts: !!o.parts, cuts: o.cuts?.length ?? 0 } : {}),
  ...(o.track ? { t: stage(o), ask: o.ask?.total ?? null, meets: o.meets, out: `${o.out.customer}/${o.out.fixer}`, charge: o.charge, no: o.refused?.at ?? null, fee: o.fee?.total ?? null, bids: o.bids } : {}) });

/** `was` is the earlier snapshot, or null for an order never seen before. `who` has the names { fixer, buyer }, `eb` writes an amount. */
export function pingFor(was, o, { userId, isGM = false, who, eb }) {
  if (o.of && (!was || ['stopped', 'walked'].includes(o.ended?.how) || (o.state === STATE.DELIVERED && was.state !== o.state))) return null; // one purchase of a list: what comes of it is told with the whole job
  if (o.jobId && !was) was = { state: null, waits: false, left: [], returns: 0, rev: null, gm: null, way: false, etas: 0, t: null, out: 'false/false', charge: o.charge, no: null, bids: 0, meets: 0 }; // a delivery is new, not something he missed
  if (o.buys && was) { const p = aboutList(was, o, { userId, who }); if (p) return p; if (o.parts && o.state === STATE.DELIVERED && was.state !== o.state) return null; } // each delivery said so itself
  const now = snapshot(o), item = o.of && o.lines.length > 1 ? o.lines.map((l) => (l.qty > 1 ? `${l.qty} × ${l.name}` : l.name)).join(', ') : `${o.line.name}${o.line.qty > 1 ? ` ×${o.line.qty}` : ''}`, to = (s) => now.state === s && was?.state !== s;
  const ping = (kind, tab, text, card = false) => ({ kind, tab, orderId: o.of ?? o.jobId ?? o.id, text, ...(o.npc?.img && o.fixerUserId === userId && !['found', 'shit', 'said'].includes(kind) ? { img: o.npc.img } : {}), ...(card ? { card } : {}) }); // card: told by a card of its own (ui/news.js), so no message as well
  if (isGM) {
    if (!now.gm && now.way && !was?.way) return ping('news', 'gm', `${o.fixerActorId && o.fixerActorId !== o.customerActorId ? `${who.fixer} has ${item} coming for ${who.buyer}` : `${who.buyer} has ${item} coming`}. Step in if you like.`);
    if (!now.gm || now.gm === was?.gm) return null;
    if (now.gm === 'raise') return ping('revised', 'gm', `${who.fixer} asks ${who.buyer} for ${eb(o.pending.total)} instead of ${eb(o.pending.original)} for ${item}. You answer for ${who.buyer}.`);
    if (now.gm === 'dealer') return ping('handoff', 'gm', `You are the dealer: ${who.fixer} is here for ${item}.`);
    return now.gm === 'npc' ? ping('handoff', 'gm', `${who.fixer} is at ${who.buyer}'s door with ${item}${o.track ? ` and asks ${eb(o.charge)}` : ''}. ${who.buyer}'s side is yours.`) : now.gm === 'approval' ? ping('approval', 'gm', `${who.buyer} asks for ${item}. It needs your approval.`) : ping('trouble', 'gm', `${item} for ${who.buyer} needs you.`);
  }
  const fixer = o.fixerUserId === userId, mine = o.customerUserId === userId;
  if (was && o.track && (fixer || mine)) { const p = onTrack(was, now, o, { fixer, who, eb, item, ping }); if (p) return p; if (now.t || was.t) { if (!(now.way && was.way) && now.t) return null; } }
  if (fixer) {
    if (!was && now.state === STATE.REQUESTED) return ping('order', 'desk', o.npc ? `${who.buyer} has a new requisition for you: ${item}, ${eb(o.authorizedTotal)}.` : `${who.buyer} asks you for ${item}, up to ${eb(o.authorizedTotal)}.`);
    if (!was) return null;
    if (now.returns > was.returns) return ping('returned', 'desk', `${item} for ${who.buyer} came back to you. ${o.returned?.reason ?? ''}`.trim());
    if (was.state === STATE.REVISED && now.state === STATE.REQUESTED) return ping('accepted', 'desk', `${who.buyer} accepts ${eb(o.authorizedTotal)} for ${item}. Yours to source.`);
    if (was.state === STATE.REVISED && now.state === STATE.DECLINED && o.reason === 'Revised offer declined.') return ping('declined', 'desk', `${who.buyer} says no to your price for ${item}.`);
    if (to(STATE.CANCELLED)) return ping('cancelled', 'desk', o.reason ? `${item}: ${o.reason}` : `${who.buyer} no longer wants ${item}.`);
    if (to(STATE.DELIVERED)) return ping('delivered', 'desk', `${item} went to ${who.buyer}.${o.result && !o.result.simulated ? ` ${eb(o.result.charge)} paid.` : ''}`);
  }
  if (mine && !fixer) {
    if (!was) return null;
    if (now.rev !== null && now.rev !== was.rev) return ping('revised', 'orders', `${who.fixer} asks ${eb(o.pending.total)} for ${item}.`);
    if (to(STATE.DECLINED) && o.reason !== 'Revised offer declined.') return ping('declined', 'orders', `${item}: ${o.reason || 'turned down.'}`);
    if (to(STATE.CANCELLED) && o.reason) return ping('cancelled', 'orders', `${item}: ${o.reason}`);
    if (to(STATE.DELIVERED)) return ping('delivered', 'orders', o.result?.simulated ? `${item}: delivered as a preview.` : `${item} is yours.`);
  }
  if (was && (fixer || mine) && now.way && was.way && now.etas > was.etas && o.eta?.byGM && o.eta.at > 0) return ping('delay', fixer ? 'desk' : 'orders', `${item} will take longer.${o.eta.note ? ` “${o.eta.note}”` : ''}`);
  if (was && (fixer || mine)) {
    const side = fixer ? 'fixer' : 'customer', other = fixer ? who.buyer : who.fixer, tab = fixer ? 'desk' : 'orders';
    if (now.left.includes(side)) {
      if (!was.waits) return fixer ? null : ping('handoff', tab, `${who.fixer} has your ${item}. Ready for the Hand Off.`); // the Fixer has just sourced it himself: his desk shows it
      if (was.left.length > now.left.length) return ping('handoff', tab, `${other} is ready to hand off ${item}. Waiting for you.`);
    }
    if (to(STATE.REFUNDED)) return ping('off', tab, `${item}: the GM ${o.calledOff ? 'called the deal off' : 'refunded this order'}.`);
    if (to(STATE.RESOLVED)) return ping('off', tab, `${item}: the GM closed this order. See why.`);
  }
  return null;
}

/** What was agreed about a list as a whole: parts are fine, or something is not wanted any more. */
function aboutList(was, o, { userId, who }) {
  const fixer = o.fixerUserId === userId, mine = o.customerUserId === userId, tab = fixer ? 'desk' : 'orders', cut = (o.cuts?.length ?? 0) > (was.cuts ?? 0) ? o.cuts.at(-1) : null; if (!fixer && !mine) return null;
  const say = (kind, text) => ({ kind, tab, orderId: o.id, text, ...(o.npc?.img && fixer ? { img: o.npc.img } : {}) });
  if (cut && (cut.by === 'fixer') !== fixer) return say('revised', `${fixer ? who.buyer : who.fixer} ${fixer ? "doesn't want" : 'stops looking for'} ${cut.units.map((u) => lineText({ ...o.lines.find((l) => l.id === u.part), qty: u.qty })).join(', ')}${fixer ? ' any more' : ''}. Nothing is owed for that.`);
  return o.parts && was.parts === false && fixer ? say('accepted', `${who.buyer} takes it in parts: you can bring what you have.`) : null;
}
/** A deal on the track: what the other side, the dealer or a GM just did. */
function onTrack(was, now, o, { fixer, who, eb, item, ping }) {
  const tab = fixer ? 'desk' : 'orders', side = fixer ? 'customer' : 'fixer', other = fixer ? who.buyer : who.fixer;
  if (o.state === STATE.ENDED && was.state !== STATE.ENDED) return o.ended?.how === 'agreed' ? ping('off', tab, `${item}: you and ${other} called it off.`) : fixer && ['walked', 'kept'].includes(o.ended?.how) ? null : o.ended?.how === 'back' ? (fixer ? null : ping('off', tab, `${who.fixer} took it back for now: ${item}. You have not paid.`)) : o.ended?.how === 'cut' ? null : ping('off', tab, fixer ? `${item}: it went wrong. See what happened.` : `${item}: it came to nothing. You paid nothing.`, true);
  if (o.state === STATE.REFUNDED && was.state !== STATE.REFUNDED && o.undone) return ping('off', tab, `${item}: the GM took ${o.jobId ? 'this delivery' : 'the whole deal'} back.`);
  if (!now.t) return null;
  if (o.out[side] && was.out && !was.out.split('/')[side === 'customer' ? 0 : 1].startsWith('true')) return ping('out', tab, `${other} wants to end the deal over ${item}.`);
  if (fixer) {
    if (now.t === 'has' && was.t === 'parts') return { ...ping('accepted', tab, `You have everything for ${who.buyer}.`), from: 'All of it' };
    if (now.t === 'found' && was.t !== 'found') return ping('found', tab, `The dealer has ${item}: ${eb(dealerPrice(o))}.`);
    if (o.meets > (was.meets ?? 0) && ['say', 'shit'].includes(o.meet?.go) && (o.meet.note || o.meet.go === 'shit')) return { ...(o.of || o.jobId ? { about: o.id } : {}), ...ping(o.meet.go === 'shit' ? 'shit' : 'said', tab, o.meet.note ? `“${o.meet.note}”` : `It's going sideways over ${item}.`), from: o.meet.as === 'client' ? who.buyer : 'The dealer', face: true }; // said to his face, not over the phone
    if (o.bid && o.bids > (was.bids ?? 0)) return { ...(o.jobId ? { about: o.id } : {}), ...ping('bid', tab, `${eb(o.bid.total)}, not ${eb(o.charge)}. “${bidLine(o, o.bid.total === o.charge - payParts(o).fee)}”`), from: who.buyer, face: true };
    if (now.t === 'has' && was.t === 'dealer') return o.took ? ping('accepted', tab, `You have ${item}, and you kept your money.${o.took.note ? ` “${o.took.note}”` : ''}`) : ping('accepted', tab, `The dealer hands you ${item}.`);
    if (now.t === 'found' && now.ask !== was.ask) return ping('revised', tab, `The dealer wants ${eb(dealerPrice(o))} for ${item} now.`);
    if (now.no !== was.no && now.no) return ping('declined', tab, `${who.buyer} says no to ${eb(o.refused.total)}. It stays ${eb(o.charge)}.`);
    if (was.rev !== null && now.rev === null && now.charge !== was.charge) return ping('accepted', tab, `${who.buyer} is fine with ${eb(o.charge)} for ${item}.`);
    return null;
  }
  if (now.rev !== null && now.rev !== was.rev) return ping('revised', tab, `${who.fixer} asks ${eb(o.pending.total)} for ${item}.`);
  if (now.t === 'ready' && was.t !== 'ready') return ping('ready', tab, `${item} ${o.lines && unitsIn(o.lines) > 1 ? 'are' : 'is'} ready: ${eb(o.charge)}.`);
  return null;
}
/** What was already waiting for this person when they came in: at most one line for each list it is in. With one order, `orderId` opens it. */
export function waitingFor(orders, { userId, isGM = false }) {
  const by = { desk: [], orders: [], gm: [] };
  for (const job of orders) { const f = faceOf(job), o = f !== job && (isGM ? forGM(f) : actionsFor({ ...f, id: f.self }, { userId }).length) ? f : job;
    if (isGM) { if (forGM(o)) by.gm.push(o); continue; }
    const can = actionsFor(o, { userId });
    if (o.fixerUserId === userId && o.buys?.some((b) => actionsFor(b, { userId }).includes('buy'))) by.desk.push(o); else if (can.some((a) => ['fulfil', 'take', 'handover', 'give', 'buy', 'fine'].includes(a) || (a === 'out-yes' && o.fixerUserId === userId))) by.desk.push(o); else if (can.some((a) => ['accept', 'receive', 'out-yes'].includes(a))) by.orders.push(o);
  }
  return Object.entries(by).filter(([, l]) => l.length).map(([tab, l]) => ({ kind: 'waiting', tab, orderId: l.length === 1 ? l[0].id : null,
    text: `${l.length === 1 ? `${l[0].line.name} is` : `${l.length} orders are`} waiting for ${isGM ? 'a GM' : 'you'}.` }));
}
/**
 * GM: Fixers who started looking for a contact since the last look (0.18.0). `seen`: the keys of the last look, or null on the
 * first one, which only learns who is looking already. `pending` as pendingOf() gives them; `fixer(actorId)` and `merchant(id)`
 * give a first name and { name, trade } (the trade in words).
 */
export function searchPings(seen, pending, { fixer, merchant }) {
  const key = (p) => `${p.id}:${p.live}`, keys = new Set(pending.map(key));
  const pings = seen ? pending.filter((p) => !seen.has(key(p))).map((p) => { const m = merchant(p.merchantId);
    return { kind: 'search', tab: 'gm', orderId: `search-${p.id}`, text: `${fixer(p.actorId)} is looking to make contact with ${m?.name ?? 'someone'}${m?.trade ? `, in ${m.trade}` : ''}. Step in if you like.` }; }) : [];
  return { keys, pings };
}

/** What a message is to the one who gets it: something that needs them (or went wrong), or routine; and which sound goes with it. */
const ROUTINE = new Set(['news', 'accepted', 'delivered', 'delay', 'search', 'contact', 'cancelled', 'returned', 'crewwatch']);
export const soundFor = (p) => (['order', 'offer', 'gig'].includes(p.kind) ? 'offer' : ['delivered'].includes(p.kind) ? 'done' : ROUTINE.has(p.kind) ? 'update' : 'alert');
export const needsYou = (p) => !ROUTINE.has(p.kind);
