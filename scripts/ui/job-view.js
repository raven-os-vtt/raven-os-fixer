/**
 * ui/job-view.js — one order as each side sees it: the stages, the talk about price, the Haggle, the delivery.
 */
import { cached } from '../foundry/catalogue.js';
import { operatorRank, deliveryRate } from '../foundry/crew.js';
import { rateText } from '../core/delivery.js';
import { findOrder, gmNotes } from '../foundry/store.js';
import { spendHours, DAY_HOURS, DEFAULT_ACTIVITIES } from '../core/hours.js';
import { merchantById } from '../foundry/merchants.js';
import { levelLabel } from '../core/merchants.js';
import { etaText, progress } from '../core/transit.js';
import { eyeOf, eyeKept } from '../foundry/watch.js';
import { ownText } from '../core/own.js';
import { STATE, STATE_LABEL, WAIT, actionsFor, goodsPay, bonusFor, feeFor, haggledPay, stepsDone, inHand, inTransit, handsLeft, payParts } from '../core/orders.js';
import { offerFigures } from '../foundry/offers.js';
import { saleAfter, buyAfter, buyDeal, extraAllowed, extraOpen, dealOf, dealHolds, wonPrice, triedWith } from '../core/haggle.js';
import { supplierOf, isList, linesOf, lineText, unitsIn, isOpenSupplier, faceOf, dropPaid } from '../core/requisition.js';
import { openLines, nextBuy, canList } from '../core/job.js';
import { draftOf, bestShelf, goodsText } from './list-view.js';
import { noLists } from '../foundry/lists.js';
import { supplierPays } from '../core/settlement.js';
import { dealView, endedText } from './deal-view.js';
import { hasDealer, dealerPrice, asking, trackOf, paidDealer, onHim } from '../core/deal.js';
import { whereIs } from '../foundry/goods.js';
import { eb, world, OPEN_FOR_DEAL, DONE, cap1, lines0, orderTip, onTrack, backText, over0 } from './common.js';

/** What the page shows. Part of the window (app.js): `this` is the window. */
export const orderPageView = {
  /** What a job of `hours` would do to it, in words. Nothing is spent by showing this. */
  _jobLine(account, hours) {
    if (!account?.t || !(hours > 0)) return null;
    const r = spendHours(account.t, hours), days = (n) => `${n} downtime day${n === 1 ? '' : 's'}`;
    const sum = (d, h) => [d ? days(d) : '', h ? `${h}h` : ''].filter(Boolean).join(' and ') || 'nothing', have = sum(account.t.days, account.t.bank), left = sum(r.days, r.bank);
    if (!r.ok) return `This takes ${hours}h. You have ${have}, and a day is ${DAY_HOURS} work hours: not enough yet.`;
    return `This takes ${hours}h. You have ${have}, and will have ${left} left.`;
  },
  _orderView(o, { online, isGM }) {
    const acts = actionsFor(o, { userId: game.user.id, isGM });
    const can = Object.fromEntries(acts.map((a) => [a, true]));
    let label = STATE_LABEL[o.state], cls = o.state, note = o.reason ?? '';
    // A shortfall is shown to the player whose wallet it is (and the GM), never to the other side of the deal.
    const userOf = (actorId) => (actorId === o.customerActorId ? o.customerUserId : actorId === o.fixerActorId ? o.fixerUserId : null);
    const why = (w) => (!w.private ? w.reason : isGM ? `${game.actors.get(w.private.actorId)?.name ?? 'The character'} ${w.private.gm ?? w.private.text}` : userOf(w.private.actorId) === game.user.id ? w.private.text : w.reason);
    if (o.state === STATE.READY && o.waiting && online) { label = WAIT[o.waiting.kind]?.label ?? 'Waiting'; cls = 'waiting'; note = `${why(o.waiting)} The order is kept and settles by itself when this clears. Nothing has moved.`; }
    if (o.state === STATE.READY && !online) { label = 'Awaiting authority'; cls = 'waiting'; note = 'Approved by everyone. Settles by itself when a GM is connected.'; }
    const npc = o.npc, buyer = npc ? npc.name : game.actors.get(o.customerActorId)?.name ?? '?', first = (id) => (game.actors.get(id)?.name ?? 'The Fixer').split(' ')[0];
    if (npc && o.state === STATE.REQUESTED) label = 'Offer';
    const way = inTransit(o) && o.eta ? { text: `Arrives ${etaText(o.eta, world())}`, pct: progress(o.eta, world()), word: o.eta.note } : null;
    if (way) { label = 'On its way'; cls = 'transit'; const mine = o.fixerActorId && o.fixerUserId === game.user.id;
      note = isGM ? 'Nothing has been paid yet. Leave it, or step in.' : npc ? `Nothing is paid yet. ${buyer} gets it when it's here.` : !o.fixerActorId ? 'It goes through by itself when it gets here.' : `When it's here, you both accept the Hand Off${mine ? `: ${eb(o.charge ?? o.authorizedTotal)} and the goods change hands` : ` and you pay ${eb(o.charge ?? o.authorizedTotal)}`}. Changed your mind? Ask the GM to call it off.`; }
    if (npc && isGM && o.state === STATE.REQUESTED) note = `Waiting for ${first(o.fixerActorId)} to accept or decline.`;
    if (npc && isGM && o.state === STATE.ACCEPTED) note = `${first(o.fixerActorId)} took the job. The goods still have to be sourced and handed over.`;
    if (o.returned && (can.fulfil || can.handover)) note = `${o.returned.reason} Choose again where to get it. Nothing was spent.`;
    if (o.state === STATE.DELIVERED && o.result?.simulated) { label = 'Delivered (preview)'; note = `Preview only: ${npc ? `${buyer} would pay ${eb(o.result.charge)} for` : `${eb(o.result.charge)} would be charged and`} ${o.result.deliver?.amount} × ${o.result.deliver?.name}${npc ? '' : ` would go to ${buyer}'s inventory`}. Nothing was moved.`; }
    if (o.state === STATE.DELIVERED && o.result && !o.result.simulated) note = npc ? `${buyer} ${o.result.npc?.handoff === 'delivery' ? 'took delivery of' : 'collected'} ${o.result.deliver?.amount} × ${o.result.deliver?.name} and paid ${eb(o.result.charge)}${o.result.npc?.bonus ? `, ${eb(o.result.npc.bonus)} of it ${o.result.npc.condition ? 'as the bonus' : 'for the delivery'}` : ''}${o.result.npc?.fee ? `, ${eb(o.result.npc.fee)} of it for the delivery` : ''}.` : `Paid ${eb(o.result.charge)}. ${o.result.deliver?.amount} × ${o.result.deliver?.name} delivered to ${buyer}'s inventory.`;
    if (!way && o.state === STATE.SETTLING && o.claim?.live) note = 'Being settled now.';
    if (!way && o.state === STATE.SETTLING && o.paused) { const done = stepsDone(o); label = `Part-settled · ${(WAIT[o.paused.kind]?.label ?? 'waiting').toLowerCase()}`; cls = 'waiting';
      note = `${why(o.paused)} Already done: ${done.length ? done.join(', ') : 'nothing'}. That is kept, and the rest follows by itself when this clears.`; }
    // Recovery states. Players get one plain line; the breakdown, with the other side's money, is the GM's.
    const who = (id) => game.actors.get(id)?.name ?? 'a character that no longer exists';
    const mineActor = (id) => userOf(id) === game.user.id;
    if (o.state === STATE.REVIEW) { cls = 'review'; note = isGM ? 'Paused by a GM. Nothing continues by itself and the players cannot cancel. Choose Resolve.' : 'A GM is looking at this order. Nothing more happens until they decide.'; }
    if (o.state === STATE.RECONCILE) { cls = 'attention'; note = isGM ? `${o.reconcile?.reason ?? ''} Choose Resolve.`.trim() : 'This order is waiting for a GM to sort it out. Nothing more happens until they decide.'; }
    if (o.state === STATE.ATTENTION && o.claim?.live && !isGM) note = 'This order is waiting for a GM to sort it out.';
    if (o.state === STATE.REFUNDING) { cls = 'waiting'; note = 'Being refunded now.'; }
    if (o.tampered && isGM && o.state === STATE.ATTENTION && o.claim?.live) note = `${o.reason} What had already happened is on record: choose Resolve.`;
    if (o.state === STATE.REFUNDED) { cls = 'refunded';
      const line = (x) => (x.back && (isGM || o.fixerUserId === game.user.id) ? backText(isGM ? x : { ...x, from: null }) : x.kind === 'goods' ? `${isGM ? `${who(x.actorId)} gave` : 'You gave'} back ${x.amount} × ${x.name}` : x.kind === 'eb' ? (isGM ? `${who(x.actorId)} ${x.amount > 0 ? '+' : '−'}${eb(Math.abs(x.amount))}` : x.amount > 0 ? `${eb(x.amount)} returned to you` : `${eb(-x.amount)} taken back from you`)
        : (isGM ? `${who(x.actorId)} +${x.amount}h banked Fixer work hours` : `${x.amount}h put back in your banked Fixer work hours`));
      const lines = (o.refund?.adjust ?? []).filter((x) => isGM || mineActor(x.actorId) || x.back).map(line);
      note = `Refunded by the GM. ${lines.length ? `${lines.join('; ')}.` : (isGM ? 'Nothing had to be given back.' : 'Nothing of yours had been taken.')} Nothing was delivered.`; }
    if (o.state === STATE.RESOLVED) { cls = 'resolved';
      note = `Resolved by the GM: “${o.resolution?.note ?? ''}”${isGM ? ` Kept: ${o.resolution?.kept?.join('; ') || 'nothing'}. Not carried out: ${o.resolution?.outstanding?.join(' ') || 'nothing.'}${o.resolution?.uncertain?.length ? ` Uncertain at the time: ${o.resolution.uncertain.join(' ')}` : ''}` : ' Nothing more will happen on this order.'}`; }
    if (o.state === STATE.CANCELLED && o.legacyCommitted?.length) { label = 'Cancelled · resources committed'; cls = 'attention'; }
    if (!way && o.state === STATE.SETTLING && o.paused && isGM) note += ' To stop it, use Pause for review.';
    const hand = inHand(o) && o.paused && !way && !o.track ? this._handView(o, can, { online, isGM, why }) : null;
    if (hand) { label = hand.label; cls = 'handoff'; note = hand.note; }
    if (o.state === STATE.REFUNDED && o.calledOff) { label = 'Called off'; const his = isGM || o.fixerUserId === game.user.id;
      note = `The GM called this deal off. Nothing was paid and nothing changed hands.${!his ? '' : o.keepHours ? ` The hours ${isGM ? `${first(o.fixerActorId)} ` : 'you '}put in stay spent.` : (o.refund?.adjust ?? []).some((x) => x.kind === 'hours') ? ` ${o.refund.adjust.find((x) => x.kind === 'hours').amount}h went back into ${isGM ? `${first(o.fixerActorId)}'s` : 'your'} banked work hours.` : ''}`; }
    if (isGM && o.kept && !hand) note = `${note} You are holding this deal: it will wait for you at the Hand Off.`.trim();
    let deal = null;
    if (o.track && (o.state === STATE.SETTLING || (isGM && can.undo))) {
      const F = faceOf(o), D = F.self ? { ...F, id: F.self } : null; if (D) Object.assign(can, Object.fromEntries(actionsFor(D, { userId: game.user.id, isGM }).filter((a) => a !== 'undo').map((a) => [a, true]))); // in parts: what is in front of them is this delivery
      const me = isGM ? 'gm' : o.fixerUserId === game.user.id ? 'fixer' : 'customer', nm = (id) => first(id), G = onHim(F) ? this._goodsOf(F, me) : null;
      // What nobody can do while something is missing calls nobody; what the Fixer has to bring together calls him.
      if (G?.bad) for (const a of ['receive', 'give', 'got', 'fine', 'stand-fixer', 'stand-customer', 'stand-got']) delete can[a]; else if (!G?.byHand) { delete can.got; delete can['stand-got']; }
      if (G && me === 'fixer' && G.bad) can.bring = true;
      deal = dealView(D ?? o, can, { me, fixer: nm(o.fixerActorId), buyer: npc ? npc.name : nm(o.customerActorId), eb, online, where: F.steps.stock && F.state === STATE.SETTLING ? whereIs(findOrder(F.self ?? o.id) ?? F) : null, own: o.source?.kind === 'own' || (!!o.exact && !D), goods: G, count: unitsIn(linesOf(F)), wait: F.paused ? why(F.paused) : '', extra: this.extra.has(o.id) && extraOpen(o) });
      if (o.state === STATE.SETTLING) { label = D && me === 'fixer' && openLines(o).length && !D.hands.customer && !D.hands.npc && !D.bid ? 'The rest is still to find' : deal.label; cls = deal.cls; note = `${D ? `This delivery: ${goodsText(D.lines)}. ` : ''}${D && D.state === STATE.READY ? (D.waiting ? why(D.waiting) : online ? 'One moment.' : 'It goes on when a GM is connected.') : deal.note}`; }
    }
    if (o.state === STATE.ENDED) { cls = 'resolved'; note = endedText(o, { me: isGM ? 'gm' : o.fixerUserId === game.user.id ? 'fixer' : 'customer', fixer: first(o.fixerActorId), buyer: npc ? npc.name : first(o.customerActorId), eb }); }
    if (o.state === STATE.DELIVERED && o.track && o.result) { const p = o.result.place, paid = eb(o.result.charge), it = isList(o) ? (o.parts ? `what they got, in ${o.result.deliveries} deliver${o.result.deliveries === 1 ? 'y' : 'ies'}` : 'all of it') : `${o.result.deliver?.amount} × ${o.line.name}`; label = 'Done'; note = npc ? `${buyer} paid ${paid} for ${it}${o.fee?.total ? `, ${eb(o.fee.total)} of it for the delivery` : ''}${o.asked ? `. ${isGM ? first(o.fixerActorId) : 'You'} asked ${eb(o.asked)}` : ''}.` : `${first(o.customerActorId)} paid ${paid}. ${p?.at === 'place' ? `${cap1(it)} is ${p.how ?? 'in'} ${p.name}.` : p?.at === 'none' ? 'The goods had changed hands already.' : o.parts ? '' : `${cap1(it)} is with ${first(o.customerActorId)} now.`}`; }
    if (o.state === STATE.REFUNDED && o.undone) { label = 'Reset by the GM'; note = `The GM took this whole deal back. ${lines0(o, isGM, who, mineActor) || 'Nothing of yours had moved.'}`; }
    const about = isGM && this.panel ? (this.panel.id === o.id ? o : [...(o.buys ?? []), ...(o.drops ?? [])].find((b) => b.id === this.panel.id)) : null, panel = about ? this._panelView(about) : null;
    const priv = isGM && o.state === STATE.RESOLVED ? gmNotes(o.id).map((n) => ({ text: n.text, by: game.users.get(n.by)?.name ?? 'a GM' })) : [];
    const offer = npc ? this._offerView(o, can, isGM) : null, list = isList(o) ? this._listView(o, can, { isGM, online, why, first, userOf }) : null, sources = !list && !isGM && (can.fulfil || can.handover || can.take) ? this._sourceView(o) : null, from = list ? null : isGM || o.fixerUserId === game.user.id ? this._sourceNote(o) : this._exactNote(o);
    const job = !list && !isGM && can.fulfil && o.fixerActorId ? this._jobLine(this._account(game.actors.get(o.fixerActorId)), this._hoursFor(o)) : null;
    if (!isGM && !list && o.customerUserId === game.user.id && eyeKept(o)) note = `${first(o.fixerActorId)} is keeping an eye out for ${o.line.qty > 1 ? 'them' : 'one'}. Your order stays open, and you pay nothing yet.`; // that he does, and nothing about how, where or whom he told
    if (o.state === STATE.REQUESTED && o.fixerUserId && o.fixerUserId !== game.user.id) note ||= `Waiting for ${game.actors.get(o.fixerActorId)?.name ?? 'the Fixer'}.`;
    const pend = o.pending && !DONE.has(o.state) ? { ...o.pending, was: eb(o.pending.original), now: eb(o.pending.total), delta: `${o.pending.delta >= 0 ? '+' : '−'}${eb(Math.abs(o.pending.delta))}` } : null;
    const haggle = o.fixerActorId && !list ? this._haggleView(o, can, isGM) : null;
    if (list?.talking) { label = 'Negotiation'; note = ''; }
    if (list?.eyes) { if (list.eyes.hits.length) note = `A way opened. ${list.eyes.hits.join(' ')} ${note}`.trim(); else if (list.eyes.rests) label = 'Keeping an eye out'; }
    if (list && !isGM && o.customerUserId === game.user.id && o.state === STATE.REQUESTED) note = `Until the first thing is locked in, ${first(o.fixerActorId)} can still ask you for another price. After that it stands.`;
    const nego = !list && !isGM && o.fixerUserId === game.user.id && [STATE.REQUESTED, STATE.ACCEPTED].includes(o.state) && (can.take || can.handover || can.fulfil) ? this._negoView(o, can, { offer, haggle, job }) : null;
    if (nego) { label = 'Negotiation'; if (!o.returned) note = ''; const w = eyeOf(o.id); if (w && this._mayWait(o)) { label = w.hit ? 'A way opened' : 'Keeping an eye out'; note = w.hit ? `${w.hit}${w.fresh.some((x) => x.ok >= w.need) ? ' Choose it below, or keep watching.' : ''}` : `${w.gone ? 'This is not sold here any more, so nothing can turn up.' : `Nothing new yet.${w.there.length ? ` You know about: ${w.there.map((x) => x.where).join(', ')}.` : ''}`}${note ? ` ${note}` : ''}`; } }
    return { id: o.id, nego, list, done: DONE.has(o.state), name: isList(o) && o.lines.length === 1 ? lineText(o.lines[0]) : o.line.name, img: o.line.img, qty: o.line.qty, uuid: o.line.uuid, total: eb(npc ? goodsPay(o) : o.authorizedTotal), charge: o.charge === null ? null : eb(o.charge),
      customer: buyer, npc: !!npc, way, offer, sources, from, fixer: o.fixerActorId ? (game.actors.get(o.fixerActorId)?.name ?? '?') : 'Retail',
      hand, jump: this.jumpTo === o.id, fulfilText: this._fulfilText(o),
      label, tip: orderTip(o), cls, note, pend, can, deal, payee: list ? 'to the dealers' : this._picked(o).source?.kind === 'own' ? 'to pay' : onTrack(o) ? 'dealer' : 'supplier', keepText: !can.keep || (npc && onTrack(o)) ? null : !npc ? 'Hold this deal' : npc.play ? null : `I'll play ${npc.name}`, steps: trackOf(this._picked(o), { live: onTrack(o) }), haggle, live: o.live, parked: !!o.paused, panel, priv: priv.length ? priv : null, job, hours: o.fixerActorId && !npc && !list ? this._hoursFor(o) : null, authorized: o.authorizedTotal,
      gmDetail: isGM && o.notes.length ? o.notes.join(' ') : null };
  },
  _fulfilText(o) { const h = o.fixerActorId && !o.npc && !isList(o) ? this._hoursFor(o) : null; return `${onTrack(o) ? 'Take it' : 'Fulfil'} · ${eb(o.authorizedTotal)}${h ? ` · ${h}h of work` : ''}`; },
  /** A deal whose goods are there, waiting to change hands: who is ready, and what each may do about it. */
  _handView(o, can, { online, isGM, why }) {
    const first = (id, or) => (game.actors.get(id)?.name ?? or).split(' ')[0], fixer = first(o.fixerActorId, 'The Fixer'), buyer = o.npc ? o.npc.name : first(o.customerActorId, 'The buyer');
    const me = isGM ? null : o.fixerUserId === game.user.id ? 'fixer' : 'customer', left = handsLeft(o), due = eb(o.charge ?? o.authorizedTotal), all = o.npc ? ['fixer', 'npc'] : ['fixer', 'customer'];
    const sides = all.map((s) => ({ who: s === me ? 'You' : s === 'fixer' ? fixer : buyer, ready: !left.includes(s) || !o.sides.includes(s), byGM: !!o.hands[s]?.gm && s !== 'npc' }));
    const stuck = o.paused.kind !== 'handoff' && !left.length;
    const label = stuck ? WAIT[o.paused.kind]?.label ?? 'Waiting' : !left.length ? (o.kept ? 'Waiting for the GM' : online ? 'Changing hands' : 'Waiting for a GM to connect') : me && !left.includes(me) ? `Waiting for ${me === 'fixer' ? buyer : fixer}` : 'Ready for Hand Off';
    const note = stuck ? `${why(o.paused)} Both sides are ready. It changes hands by itself when this clears; nothing has been paid.`
      : !left.length ? (o.kept ? `${isGM ? 'Both sides are ready. You are holding it: let it go on, or call it off.' : 'Both of you are ready. The GM is holding this one for now.'} Nothing has been paid.` : online ? 'Both sides are ready. It changes hands now.' : 'Both sides are ready. It changes hands by itself when a GM is connected. Nothing has been paid yet.')
      : me === 'customer' ? `${fixer} has it. When you both accept, you pay ${due} and get the goods.` : me === 'fixer' ? `Not your own gear: you are holding this for ${buyer}. When ${o.npc ? 'they accept' : 'you both accept'}, ${due} and the goods change hands.` : `${fixer} has the goods. ${due} is due from ${buyer}.${o.kept ? ' You are holding this one.' : ''}`;
    const stop = me && !stuck && !o.npc ? ' Changed your mind? Ask the GM to call it off.' : '';
    const stand = isGM ? left.map((s) => ({ side: s, text: s === 'npc' ? `Hand Off as ${buyer} · pay ${due}` : `Accept for ${s === 'fixer' ? fixer : buyer}`, main: s === 'npc' })) : [];
    return { label, note: `${note}${stop}`, sides, due, stand, title: `Holding for ${buyer}: ${o.line.name}${o.line.qty > 1 ? ` ×${o.line.qty}` : ''}, ${due} due`, receive: `Hand Off · pay ${due}`, give: `Hand Off to ${buyer}` };
  },
  /** An NPC's terms as the Fixer weighs them: the notes, and for each handoff what comes in, goes out and stays. */
  _offerView(o, can, isGM) {
    const deciding = can.take || can.handover, account = !isGM && deciding ? this._account(game.actors.get(o.fixerActorId)) : null;
    let rows = [];
    const met = o.handoff ? o.met : this.met.has(o.id), n = o.npc, withDeal = this._picked(o), keeps = dealOf(withDeal) === 'extra' ? ` and ${over0(o) ? 'kept' : isGM ? 'keeps' : 'keep'} 1 extra` : '';
    const now = o.handoff && o.charge !== null ? payParts(o.bid ? { ...o, charge: o.bid.total } : o) : null; // an offer on the table: what taking it would mean
    try { rows = offerFigures({ unitPrice: o.line.unitPrice, qty: o.line.qty, payment: now ? now.goods : goodsPay(o), handoff: n.handoff, bonus: (kind) => (now ? now.bonus : bonusFor(n, kind, met)), fee: () => (now ? now.fee : feeFor(o, this._rateFor(o))), cost: o.track ? (o.steps.buy && o.buy ? paidDealer(o) : dealerPrice(o)) : supplierPays(withDeal, o.line.unitPrice), source: withDeal.source?.kind }); } catch { /* an unreadable offer has no figures */ }
    if (isList(o)) { rows = []; if (o.claim && (o.steps.stock || over0(o))) { const cost = paidDealer(o), all = now ? now.goods + now.bonus + now.fee : o.charge; rows = [{ kind: o.handoff, total: all, extra: now?.bonus ?? 0, fee: now?.fee ?? 0, cost, profit: all - cost, hours: o.buys.reduce((h, b) => h + (b.claim ? b.hours ?? 0 : 0), 0) + (o.handoff === 'delivery' ? DEFAULT_ACTIVITIES.arrangeDelivery : 0) }];
      if (o.parts) { const went = o.drops.filter((d) => dropPaid(d) > 0), n0 = (k) => went.reduce((x, d) => x + (d[k] ?? 0), 0), trips = o.drops.filter((d) => d.trip && d.steps.time).length + (o.steps.time ? 1 : 0), paid = o.tally.money.paid; Object.assign(rows[0], { total: paid, extra: n0('bonusAsked'), fee: n0('feeAsked'), profit: paid - cost, hours: o.buys.reduce((h, b) => h + (b.claim ? b.hours ?? 0 : 0), 0) + trips * DEFAULT_ACTIVITIES.arrangeDelivery }); } } } // in parts: what every delivery really brought, and every trip he made
    if ([STATE.DECLINED, STATE.CANCELLED, STATE.REFUNDED, STATE.RESOLVED, STATE.ENDED].includes(o.state)) rows = []; // it did not happen: no figures
    const over = o.state === STATE.DELIVERED && !o.result?.simulated, you = isGM ? (game.actors.get(o.fixerActorId)?.name ?? 'The Fixer').split(' ')[0] : 'You';
    const promise = n.condition && n.bonus > 0 && !deciding && !o.handoff && rows.length ? eb(n.bonus) : null;
    if (o.handoff) rows = rows.filter((r) => r.kind === o.handoff); if (isGM) rows = []; // what it costs the Fixer and what he makes of it is his: a GM answers for the client (Kieran, 2026-12-29)
    return { notes: o.npc.notes || null, name: o.npc.name,
      tick: n.condition && n.bonus > 0 && deciding ? { on: met, amount: eb(n.bonus) } : null, promise,
      rows: rows.map((r, i) => ({ kind: r.kind, label: r.kind !== 'delivery' ? (over ? 'They collected' : 'They collect') : `${you}${over ? ' delivered' : isGM ? ' delivers' : ' deliver'}`, result: r.profit === 0 ? (keeps ? `${you}${keeps.replace(' and', '')}` : 'No profit') : `${you} ${r.profit < 0 ? (over ? 'lost' : isGM ? 'loses' : 'lose') : (over ? 'made' : isGM ? 'makes' : 'make')} ${eb(Math.abs(r.profit))}${keeps}`, total: eb(r.total), bonus: r.extra ? eb(r.extra) : null, fee: r.fee ? eb(r.fee) : null, cost: eb(r.cost), hours: r.hours,
        good: r.profit > 0 || (r.profit === 0 && !!keeps), profit: r.profit, sum: r.total, job: account ? this._jobLine(account, r.hours) : null, go: !!can.handover, first: i === 0, button: `${r.kind === 'delivery' ? 'Source and deliver' : 'Source, they collect'} · ${r.hours}h` })) };
  },
  /** What a delivery of this job costs the client: the price set for this job alone, else the Fixer's standing rate. */
  _rateFor(o) { return this.jobRate.get(o.id) ?? deliveryRate(game.actors.get(o.fixerActorId)); },
  /**
   * The Negotiation (0.18.0): everything the Fixer settles before any sourcing hours are spent, on one card.
   * The client's price and the Haggle with them, the dealer's price and the Haggle with them, how it is handed over
   * and at what delivery price, and what all of that leaves. null when there is nothing to show.
   */
  _negoView(o, can, { offer, haggle, job }) {
    const npc = o.npc, first = (n) => String(n ?? '').split(' ')[0], buyer = npc ? npc.name : first(game.actors.get(o.customerActorId)?.name ?? 'The buyer');
    const said = (side) => haggle?.lines.find((l) => l.side === side) ?? null, open = (side) => haggle?.open.find((h) => h.side === side) ?? null;
    const p = this._picked(o), mine = p.source?.kind === 'own', off = this._unready(o), shop = p.source?.merchantId ? merchantById(p.source.merchantId) : null, track = onTrack(o), pocket = track && hasDealer(o.line.unitPrice);
    const keeps = dealOf(p) === 'extra' ? 'and keep 1 extra' : null, signed = (n) => `${n < 0 ? '−' : ''}${eb(Math.abs(n))}`;
    let sum, lock, ways = null, rate = null, jobLine = job ?? null, pays;
    if (npc) {
      const rows = offer?.rows ?? []; if (!rows.length) return null;
      const kind = rows.some((r) => r.kind === this.way.get(o.id)) ? this.way.get(o.id) : rows[0].kind, row = rows.find((r) => r.kind === kind), own = this.jobRate.get(o.id);
      ways = rows.map((r) => ({ kind: r.kind, on: r.kind === kind, only: rows.length === 1, label: r.kind === 'delivery' ? `You bring it${r.fee ? ` · +${r.fee}` : ''}` : 'They collect' }));
      if (rows.some((r) => r.kind === 'delivery')) rate = { own: !!own, text: own ? `This job: ${rateText(own, eb)} · change…` : 'Another price for this job…' };
      pays = `${buyer} pays ${eb(goodsPay(o))} for the goods`;
      sum = { pay: row.total, payNote: [row.bonus ? `with ${row.bonus} bonus` : '', row.fee ? `with ${row.fee} for the delivery` : ''].filter(Boolean).join(', ') || null, cost: row.cost, hours: row.hours, make: signed(row.profit), lost: row.profit < 0, good: row.good, keeps };
      lock = { handoff: kind, total: row.sum, text: mine ? `Lock it in · set it aside${row.hours ? ` · ${row.hours}h` : ''}` : `Lock it in · start sourcing · ${row.hours}h` }; jobLine = row.job ?? null;
    } else {
      let cost = 0; try { cost = supplierPays(p, o.line.unitPrice); } catch { return null; }
      const hours = this._hoursFor(o), left = o.authorizedTotal - cost;
      pays = `${buyer} pays up to ${eb(o.authorizedTotal)}, all in`;
      sum = { pay: eb(o.authorizedTotal), payNote: null, cost: eb(cost), hours, make: signed(left), lost: left < 0, good: left > 0 || (left === 0 && !!keeps), keeps };
      sum.own = left > 0 ? `You pay ${eb(cost)}, ${eb(left)} under the list price` : `You pay ${eb(cost)}${keeps ? ' and keep 1 extra' : ', the list price'}`;
      lock = { handoff: null, total: null, text: `Lock it in · ${mine ? 'set it aside' : 'start sourcing'}${hours ? ` · ${hours}h` : ''}` };
    }
    lock.off = off; if (!p.source) { sum.tbd = pays; lock.text = 'Lock it in'; jobLine = null; } if (mine) sum.gives = `You give up ${ownText(p.source.items, o.line.name)}, worth ${eb(o.line.unitPrice * o.line.qty)}${p.source.parts.length ? ` without what is fitted to ${o.line.qty > 1 ? 'them' : 'it'}` : ''}.`; this.shown.set(o.id, { key: p.source?.key ?? null, name: p.source?.name ?? null });
    // Keeping an eye out is no deal: the button says what it is, and that it is free. Nothing is locked in by it.
    const w = eyeOf(o.id), some = w?.hit && w.need > 1 && canList(o) && !noLists([o.customerActorId, o.fixerActorId].filter(Boolean)) && w.fresh.every((x) => x.ok < w.need) ? Math.max(...w.fresh.map((x) => x.ok)) : 0, eye = this._eyePicked(o) ? { on: !!w, hit: !!w?.hit, some: some ? `Get ${some} of the ${w.need}…` : null, note: w ? (w.hit ? (some ? `Take what there is and go on watching for the rest, or wait for more.` : 'Pick where it comes from, or go on watching.') : 'It stays open and costs nothing. Pick a way above whenever you like.') : `${npc && can.take ? 'You take the job and wait for a way. ' : ''}Free. No hours, no money, nothing set aside.` } : null; if (eye) lock.off = null;
    return { eye, client: { name: buyer, text: pays, haggle: open('sale'), said: said('sale'), reprice: !npc && !!can.revise },
      dealer: mine || !p.source ? { head: 'The goods', text: mine ? `${p.source.place[0].toUpperCase()}${p.source.place.slice(1)}. Nobody has to be paid for ${o.line.qty > 1 ? 'them' : 'it'}` : eye ? 'You keep an eye out for it' : 'Nowhere to get it yet', haggle: null, said: said('buy') } : { head: shop?.name ?? (track ? 'The dealer' : 'The supplier'), text: `asks ${sum.cost}${pocket ? ', out of your own pocket' : ''}`, haggle: open('buy'), said: said('buy') },
      ways, rate, sum, lock, split: canList(o) && !noLists([o.customerActorId, o.fixerActorId].filter(Boolean)) ? { id: o.id } : null, job: jobLine, drop: !npc ? 'Turn down' : can.take ? 'Decline' : 'Drop the job' };
  },
  /** The Haggle that counts is the one with whoever he buys from: every supplier is a try of its own (D52). */
  _withTry(o) { const t = o.source ? triedWith(o, supplierOf(o.source)) : null; return t ? { ...o, haggle: { ...o.haggle, buy: t } } : o; },
  /** Why the terms cannot be sent as they stand. null: they can. */
  _unready(o) { if (this._eyePicked(o)) return 'Choose where it comes from to lock it in.'; const p = this._picked(o); return !p.source ? (this.from.has(o.id) ? 'What you picked is gone or has changed. Choose again where it comes from.' : this._sources(o).length ? 'First choose where it comes from.' : `It takes one of your own, or a contact who trusts you with one.${this._mayWait(o) ? ' Or keep an eye out.' : ''}`) : dealOf(p) === 'extra' ? this._extraShut(p) : null; },
  /** What a Haggle did or could do, for the Fixer whose order it is and the GM. One line per attempt, one button per attempt still open. */
  _haggleView(o, can, isGM) {
    const list = o.track ? asking(o) : o.line.unitPrice * o.line.qty, off = (rank) => buyAfter(list, 1, rank), lines = [], open = [], fixer = game.actors.get(o.fixerActorId), rank = operatorRank(fixer), first = isGM ? (fixer?.name ?? 'The Fixer').split(' ')[0] : 'You';
    const s = o.haggle.sale, p = this._picked(o), b = p.haggle.buy, tryBuy = can['haggle-buy'] || (!!can['haggle-more'] && !!p.source && p.source.kind !== 'own' && !triedWith(o, supplierOf(p.source))), here = dealHolds(p), them = b?.merchantId ? b.opponent : onTrack(o) ? 'the dealer' : 'the supplier', shop = tryBuy && p.source?.merchantId ? merchantById(p.source.merchantId) : null, choice = !isGM && b?.won && here && (can.handover || can.fulfil || can.buy || can.take) && extraOpen(p), won = here ? wonPrice(p, list) : list;
    if (s) lines.push({ side: 'sale', won: s.won, text: `${first} haggled with ${o.npc.name}: ${s.mine} against ${s.theirs}. ${s.won ? `Won: ${eb(haggledPay(o))} for the goods.` : `${s.mine === s.theirs ? 'A tie is no deal' : 'No deal'}: the original offer stands.`}` });
    for (const t of Object.values(o.tries ?? {}).filter((x) => x !== b && !o.source)) lines.push({ side: 'buy', won: t.won, text: `${first} haggled with ${t.merchantId ? t.opponent : onTrack(o) ? 'a dealer from an ordinary search' : 'a supplier'} too: ${t.mine} against ${t.theirs}. ${t.won ? 'Won, but that only counts there.' : 'No deal. There is no second try with them.'}` });
    if (b) lines.push({ side: 'buy', won: b.won, text: `${first} haggled with ${them}: ${b.mine} against ${b.theirs}. ${b.won ? (!here ? (o.source ? 'Won, but the goods came from elsewhere.' : `Won, but the deal only counts if you buy ${b.merchantId ? `from ${b.opponent}` : 'through an ordinary search'}.`) : choice ? 'Won: choose your deal.' : dealOf(o) === 'extra' ? (isGM ? `Won: ${first} keeps an extra one.` : `Won: ${eb(list)} for ${o.line.qty + 1}. You keep the extra one.`) : isGM ? 'Won.' : `Won: ${eb(won)} instead of ${eb(list)} (${buyDeal(b.rank)}).`) : `${b.mine === b.theirs ? 'A tie is no deal' : 'No deal'}: the list price stands.`}` });
    if (rank >= 1 && !isGM) {
      const h = `${DEFAULT_ACTIVITIES.haggle}h`;
      if (can['haggle-sale']) { const more = saleAfter(o.authorizedTotal, rank) - o.authorizedTotal; if (more > 0) open.push({ side: 'sale', action: 'haggle', id: o.id, who: o.npc.name, win: `they pay ${eb(more)} more for the goods`, lose: 'the offer stays as it is', rule: `One try · ${h} of work · COOL + Trading + Operator Rank against ${o.npc.opponent?.label ?? 'a regular buyer'}`, button: `Haggle · ${h}`, text: `Haggle · ${h} · win +${eb(more)}`, title: `Roll against ${o.npc.opponent?.label ?? 'a regular buyer'}. If you lose, the offer stays as it is. Ctrl-click to add LUCK or a modifier.` }); }
      if (tryBuy && (p.source ? p.source.kind !== 'own' : !!o.track || !OPEN_FOR_DEAL.has(o.state))) { const less = list - off(rank), more = extraAllowed(o.line.qty, rank); if (less > 0 || more) open.push({ side: 'buy', action: 'haggle', id: o.id, who: shop?.name ?? (onTrack(o) ? 'the dealer' : 'the supplier'), win: `${less > 0 ? `you pay ${eb(less)} less` : ''}${less > 0 && more ? ', or ' : ''}${more ? 'you keep 1 extra' : ''}`, lose: 'you pay the list price', rule: `One try with them on this job · ${h} of work · COOL + Trading + Operator Rank${shop ? ` against ${levelLabel(shop).toLowerCase()}` : ''} · only counts if you buy there`, button: `Haggle · ${h}`, text: `Haggle with ${shop?.name ?? (onTrack(o) ? 'the dealer' : 'the supplier')} · ${h} · win −${eb(less)}${more ? ' or 1 extra' : ''}`, title: `${shop ? `${levelLabel(shop)}. ` : ''}What you save is yours. If you lose, you pay the list price. You get one try with each supplier, and the deal only counts with whoever you haggled with. Ctrl-click to add LUCK or a modifier.` }); }
    }
    const pick = choice ? { id: o.id, extra: this.extra.has(o.id), no: this._extraShut(p), off: `${buyDeal(b.rank)}: pay ${eb(won)}`,
      one: `Pay ${eb(list)} · ${o.npc?.name ?? game.actors.get(o.customerActorId)?.name ?? 'the client'} gets ${o.line.qty} · you keep 1${o.line.unitSize > 1 ? ` (a pack of ${o.line.unitSize})` : ''}` } : null;
    return lines.length || open.length ? { lines, open, pick, tries: open } : null;
  },
  /* ---- several things on one requisition (0.25.0) ---- */
  /** One thing of a list, asked about as an order of its own. A crewmate's list goes by today's price; a client's keeps the one it was written with. */
  _lineNow(o, line) { return { ...o, buys: undefined, lines: undefined, line: { ...line, unitPrice: this._priceNow(o, line) }, source: null, claim: null, track: null, state: STATE.REQUESTED }; },
  _priceNow(o, line) { return o.npc ? line.unitPrice : cached().find((p) => p.uuid === line.uuid)?.price ?? line.unitPrice; },
  _shopOf(supplier) { return isOpenSupplier(supplier) ? null : merchantById(supplier)?.name ?? null; },
  /** What he has picked for everything that is still open: { ways: Map(line → list), picks: Map(line → way or null), draft }. What he picked by hand and is gone turns into nothing, never into something else. */
  _draft(o) {
    const open = openLines(o).flatMap((l) => this._splitOf(o, l).map((qty, k) => ({ ...l, qty, key: k ? `${l.id}#${k}` : l.id, slot: k }))), ways = new Map(open.map((l) => [l.key, this._ways(this._lineNow(o, l))])), best = bestShelf([...ways.values()]), picks = new Map();
    const eye = this._mayWatch(o) ? new Map(open.map((l) => [l.id, eyeOf(o.id, l.id)])) : new Map();
    for (const l of open) { // one of his own things can only go once
      if (l.slot) { const used = new Set(open.filter((x) => x.id === l.id && x.slot < l.slot).flatMap((x) => picks.get(x.key)?.items?.map((i) => i.id) ?? [])); if (used.size) ways.set(l.key, ways.get(l.key).map((w) => (w.kind === 'own' && !w.no && w.items.some((i) => used.has(i.id)) ? { ...w, no: 'You have picked that already.' } : w))); }
      const list = ways.get(l.key).filter((w) => !w.no), key = this.picks.get(`${o.id}/${l.key}`), won = Object.values(o.tries).find((t) => t.won && t.merchantId && t.purchase === nextBuy(o, t.supplier) && t.covers.some((c) => c.part === l.id));
      const taken = new Set(l.slot ? open.filter((x) => x.id === l.id && x.slot < l.slot).map((x) => picks.get(x.key)?.key) : []), fresh = list.filter((w) => !taken.has(w.key)); // another place is somewhere else, or left for later: never the same dealer twice by itself
      const w = eye.get(l.id), lead = w?.hit ? this._leadOf(w, l) : null; // what he keeps an eye out for is not looked for by the hour, unless he says so: only what turned up on a shelf is picked by itself
      picks.set(l.key, ['later', 'eye'].includes(key) ? { kind: 'later', key } : !key && w && !w.came ? (!l.slot && lead && list.find((x) => x.kind === 'shelf' && x.merchantId === lead.merchantId)) || { kind: 'later', key: 'eye' } : key ? list.find((w) => w.key === key) ?? null : (won && fresh.find((w) => w.merchantId === won.merchantId)) ?? fresh.find((w) => w.kind === 'shelf' && w.merchantId === best) ?? fresh.find((w) => w.kind === 'shelf') ?? fresh.find((w) => w.kind === 'open') ?? (l.slot ? { kind: 'later', key: 'later' } : null)); }
    const draft = draftOf(o, open, picks, { price: (l) => this._priceNow(o, l), free: (s) => this.free.get(`${o.id}/${s}`) ?? null });
    return { id: o.id, ways, picks, draft, open };
  },
  /** The numbers he divided a thing into, as long as they still add up to what is open. */
  _splitOf(o, l) {
    const s = this.splits.get(`${o.id}/${l.id}`); if (s?.length > 1 && s.reduce((n, x) => n + x, 0) === l.qty) return s; if (s || this.picks.has(`${o.id}/${l.id}`) || !this._mayWatch(o)) return [l.qty];
    const w = eyeOf(o.id, l.id), lead = w?.hit && !w.came ? this._leadOf(w) : null; return lead && lead.ok < l.qty ? [lead.ok, l.qty - lead.ok] : [l.qty]; // a merchant got some of what he waits for: those, and he goes on watching for the rest
  },
};
