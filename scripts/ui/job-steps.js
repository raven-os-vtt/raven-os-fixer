/**
 * ui/job-steps.js — what somebody can do about an order: every step of a deal, from taking the job to the money.
 */
import { setting, supplier as supplierOpponent } from '../foundry/config.js';
import { deliveryRate, setDeliveryRate } from '../foundry/crew.js';
import { rateText, readRate } from '../core/delivery.js';
import { append, appendNext, allOrders, findOrder } from '../foundry/store.js';
import { executorOnline, assessOrder, gmStand, gmKeep, gmCallOff, gmAsk, gmBid, gmAnswer, gmDealer, gmMove, gmUndo } from '../foundry/executor.js';
import { spendHours, DEFAULT_ACTIVITIES } from '../core/hours.js';
import { merchantById } from '../foundry/merchants.js';
import { ownText } from '../core/own.js';
import { downtimeStatus } from '../foundry/downtime.js';
import { actionsFor, npcTotal, feeFor, handoffsOf, fulfilRev, handsLeft, payParts } from '../core/orders.js';
import { rollHaggle } from '../foundry/haggle.js';
import { extraOpen, coversOf, triedWith } from '../core/haggle.js';
import { supplierOf, isList, isDrop } from '../core/requisition.js';
import { goodsText } from './list-view.js';
import { boughtOf } from './deal-view.js';
import { dealerPrice, asking, dealerLine } from '../core/deal.js';
import { whereIs, handover } from '../foundry/goods.js';
import { tellHandover, handText, gotOf, BAD } from '../core/handover.js';
import { eb, esc, added, onTrack, backText } from './common.js';

const { DialogV2 } = foundry.applications.api;

/** What the page shows. Part of the window (app.js): `this` is the window. */
export const stepsView = {
  /**
   * Nobody can find any of it any more. If it went from hand to hand at the table only he can know: he reads what and how much once more, and that is what he
   * says yes to (core/handover.js). The GM's browser counts again before it takes a eurobuck: should some of it turn up, his word is not enough.
   */
  async _gotIt(o0) {
    const o = o0 && this._order(o0.id), gm = game.user.isGM, may = (x) => actionsFor(x, { userId: game.user.id, isGM: gm }), can = (x) => x && may(x).some((a) => (gm ? ['stand-customer', 'stand-got'] : ['receive', 'got']).includes(a)) && handover(x).byHand; if (!can(o)) { this._say('That has changed. Look once more. Nothing was sent.'); return; }
    const t = handText(o), it = t.n > 1 ? `all ${t.n} items` : 'it', name = (id) => esc((game.actors.get(id)?.name ?? 'Someone').split(' ')[0]), buyer = name(o.customerActorId), who = gm ? `${buyer} has` : 'You have', due = eb(o.charge);
    if (!(await DialogV2.confirm({ window: { title: gm ? 'Did they get it by hand?' : 'Did you get it by hand?' }, classes: ['ros'], position: { width: 420 }, rejectClose: false, yes: { label: gm ? `${buyer} has ${it} · Pay ${due}` : `I received ${it} by hand · Pay ${due}` }, no: { label: 'No, not yet', default: true },
      content: `<div class="ros-root ros-pad"><p>None of this can be found any more. Only say yes if ${name(o.fixerActorId)} handed all of it over at the table:</p><ul>${t.goods.map((g) => `<li>${esc(g)}</li>`).join('')}</ul><p>${who} all of that, and ${gm ? `${buyer} pays` : 'you pay'} <b>${due}</b>. ${isDrop(o) ? 'Nothing is taken from a sheet for this delivery.' : 'Nothing more is handed over after this.'}</p></div>` }))) return;
    const now = this._order(o.id); if (!can(now) || now.charge !== o.charge) { this._say('That has changed. Look once more. Nothing was sent.'); return; }
    if (gm) await gmStand(o.id, 'customer', { byHand: true }); else await appendNext('receive', o.id, { attempt: now.attempt, where: 'none', total: now.charge, got: gotOf(now) }, `Has ${t.goods.join(', ')} from hand to hand. Pays ${due}.`);
    this._say(gm ? 'Written down. The deal goes on.' : executorOnline() ? `You have it. ${due} paid.` : `You said that you have it. ${due} goes through when a GM is connected.`);
  },
  /* ---- the deal track ---- */
  _may(el, what) { const o = ['undo', 'deliver', 'takeback', 'inparts', 'cut', 'unlock'].includes(what) ? this._order(el.dataset.id) : this._target(el.dataset.id); if (!o || !actionsFor(o, { userId: game.user.id, isGM: game.user.isGM }).includes(what)) throw new Error('That deal has changed. Nothing was sent.'); return o; },
  async _sendFulfil(o, total) {
    if (this.busy) return; // a second click while the first is on its way does nothing
    const source = await this._sending(o); if (!source || this.busy) return;
    this.busy = true;
    try {
      await append('fulfil', o.id, { total, rev: fulfilRev(o), deal: this.extra.has(o.id) ? 'extra' : 'off', hours: this._hoursFor(o), source }, fulfilRev(o), `Fulfilled ${o.line.name} ×${o.line.qty} at ${eb(total)}.`);
      this._say(source.kind === 'own' ? `${o.line.name} is set aside for ${game.actors.get(o.customerActorId)?.name}. ${executorOnline() ? '' : 'It goes on when a GM is connected.'}`.trim() : `${onTrack(o) ? 'Sourcing' : 'Fulfilled'} ${o.line.name} for ${game.actors.get(o.customerActorId)?.name} at ${eb(total)}. ${this._leadLine(o.line.unitPrice, source.kind) ? `${this._leadLine(o.line.unitPrice, source.kind)}${executorOnline() ? '' : ' The clock starts when a GM is connected.'}` : !o.live || setting('handOff') === false ? (executorOnline() ? 'Settling now.' : 'It settles when a GM is connected.') : o.track || onTrack(o) ? (executorOnline() ? 'You are on it.' : 'It goes on when a GM is connected.') : executorOnline() ? 'Next: you both accept the Hand Off.' : 'It goes on when a GM is connected; then you both accept the Hand Off.'}`);
    } catch (e) { this._say(e.message); } finally { this.busy = false; }
  },
  /**
   * The source to send with a job: what the window shows, checked against the orders and items as they are this moment. null (and says so) if
   * it is gone. Taking something out of a place others use is asked once; `first` keeps that yes for the send that follows it.
   */
  async _sending(o, first = false) {
    /** What he looks at, if it still holds. Anything else stops here: a click never sends another source than the one on the card. */
    const same = () => { this.market.orders = allOrders(); const now = this._chosen(o), off = this._unready(o), was = this.shown.get(o.id);
      if (now && !off && (!was || was.key === now.key)) return now;
      this._say(was?.name && was.key !== now?.key ? `${was.name} can't supply this any more. Nothing was sent: check where to get it.` : `Nothing was sent. ${off ?? 'What you picked is gone or has changed. Look again where it comes from.'}`); return null; };
    let pick = same(); if (!pick) return null;
    if (pick.kind === 'own' && pick.shared && this.sure !== pick.key) { const place = game.actors.get(pick.from)?.name ?? 'This place';
      if (!(await DialogV2.confirm({ window: { title: `Take it from ${place}?` }, classes: ['ros'], rejectClose: false, content: `<div class="ros-root ros-pad"><p>${esc(place)} is shared with others. This leaves it: <b>${esc(ownText(pick.items, o.line.name))}</b>. The money comes to you.</p></div>` }))) return null;
      const agreed = pick.key; pick = same(); if (!pick) return null; if (pick.key !== agreed) { this._say('Nothing was sent. What you picked changed while you were asked. Look again.'); return null; } }
    this.sure = first ? pick.key : null; this.from.set(o.id, pick.key); // the send that follows this one is for the same thing, or for nothing
    if (pick.kind !== 'own') return { kind: pick.kind, merchantId: pick.merchantId, week: pick.week };
    return { kind: 'own', from: pick.from, items: pick.items.map(({ id, n, sig, name, parts }) => ({ id, n, sig, name, parts })) };
  },
};
/** What its buttons do. `this` is the window. */
export const stepsDoes = {
  /** One side of a Hand Off: this player's own. Money and goods move once every side has accepted. */
  async hand(ev, el) {
    const o = this._target(el.dataset.id), type = el.dataset.action;
    if (!o || !actionsFor(o, { userId: game.user.id }).includes(type)) return this._say('That Hand Off has changed. Nothing was sent.');
    if (this.busy) return; this.busy = true;
    const other = type === 'give' ? game.actors.get(o.customerActorId)?.name : game.actors.get(o.fixerActorId)?.name, last = handsLeft(o).length === 1;
    if (o.track) {
      try { const c = handover(o); // counted now, not when the window was drawn: an offer that is still on screen is no proof
        if (type === 'receive' && c.byHand) return await this._gotIt(o);
        if (!c.ok && !c.byHand) { this.render(); throw new Error(`${BAD}. ${tellHandover(c, { me: type === 'give' ? 'fixer' : 'customer', fixer: other, buyer: o.npc?.name ?? other, sees: () => type === 'give' }).say}${type === 'receive' ? ' You have not paid.' : ''}`); }
        const w = whereIs(findOrder(o.id) ?? o);
        await appendNext(type, o.id, { attempt: o.attempt, where: w.at, ...(type === 'receive' ? { total: o.charge } : {}) }, type === 'give' ? `${o.line.name} is ready.` : `Pays ${eb(o.charge)} for ${isDrop(o) ? o.line.name : `${o.line.name} ×${o.line.qty}`}.`);
        this._say(type === 'receive' ? `${eb(o.charge)} for ${o.line.name}. ${executorOnline() ? 'Done.' : 'It goes through when a GM is connected.'}` : o.npc ? `You meet ${o.npc.name}.` : `You told ${game.actors.get(o.customerActorId)?.name} it's ready.`);
      } catch (e) { this._say(e.message); } finally { this.busy = false; } return;
    }
    try { await append(type, o.id, { attempt: o.attempt }, o.attempt, `Accepts the Hand Off of ${o.line.name} ×${o.line.qty}.`);
      this.sayFor = last ? null : o.id; this._say(!last ? `You're ready. ${other} still has to accept.` : o.kept ? 'You are both ready. The GM is holding this one for now.' : executorOnline() ? 'You are both ready. It changes hands now.' : 'You are both ready. It changes hands when a GM is connected.');
    } catch (e) { this._say(e.message); } finally { this.busy = false; }
  },
  byHand(ev, el) { return this._do(() => this._gotIt(this._target(el.dataset.id))); },
  /** The Fixer pays the dealer: exactly what the button said. */
  buy(ev, el) { return this._do(async () => {
    const o0 = this._may(el, 'buy'), one = o0.of ? this._freeFor(o0) : null, o = o0.of ? { ...o0, extraPart: one ?? o0.extraPart } : o0, deal = o.of ? (one ? 'extra' : 'off') : this.extra.has(o.id) && extraOpen(o) ? 'extra' : 'off', total = dealerPrice(o, deal), has = Number(game.actors.get(o.fixerActorId)?.system?.wealth?.value) || 0;
    if (deal === 'extra') { this.market.orders = allOrders(); const shut = this._extraShut(o); if (shut) throw new Error(shut); }
    if (has < total) throw new Error(`That is ${eb(total)}, and you have ${eb(has)}. Get the money or walk away.`);
    await appendNext('buy', o.id, { attempt: o.attempt, total, deal, ...(one ? { extra: one } : {}) }, `Pays the dealer ${eb(total)} for ${o.of ? goodsText(o.lines) : `${o.line.name} ×${o.line.qty}`}.`); return `You put ${eb(total)} on the table. ${executorOnline() ? '' : 'It goes on when a GM is connected.'}`.trim(); }); },
  walk(ev, el) { return this._do(async () => {
    const o = this._may(el, 'walk'), has = !!o.steps.stock, who = o.npc ? o.npc.name : game.actors.get(o.customerActorId)?.name, back = o.source?.kind === 'own';
    if (!(await DialogV2.confirm({ window: { title: isList(o) && !has ? 'Drop the job?' : has ? 'Keep it yourself?' : 'Walk away?' }, classes: ['ros'], rejectClose: false, content: `<div class="ros-root ros-pad"><p>${o.jobId ? `${esc(who)} gets nothing now and pays nothing for this. You keep the goods for the job and can bring them again.` : o.parts ? `What ${esc(who)} has got and paid for stays as it is. ${o.buys.some((b) => b.steps.stock) ? 'What you still have is yours, and your own things go back where they were. ' : ''}What you have not paid for is off, and your hours stay spent.` : o.of ? `You leave without the ${esc(goodsText(o.lines))}. The hours for it stay spent. The job goes on: you can look for it somewhere else.` : isList(o) ? `${esc(who)} gets nothing and pays nothing. ${o.buys.some((b) => b.steps.stock) ? 'What you have bought is yours, and your own things go back where they were. ' : ''}What you have not paid for is off, and your hours stay spent.` : has ? `${esc(who)} gets nothing and pays nothing. The ${esc(o.line.name)} ${back ? 'goes back where it was' : 'is yours'}.` : `You leave without the ${esc(o.line.name)}. Your hours stay spent and ${esc(who)} pays nothing.`}</p></div>` }))) return;
    this._may(el, 'walk'); await appendNext('walk', o.id, { attempt: o.attempt }, has ? 'Keeps the goods.' : 'Walks away from the dealer.'); if (o.jobId) return 'You leave with the goods. They stay with the job.'; if (o.of) return 'You walked away. Choose where else to get it.'; if (isList(o)) return 'You dropped the job.'; return has ? (back ? `The ${o.line.name} goes back where it was.` : `The ${o.line.name} is yours now.`) : 'You walked away.'; }); },
  /** Ending it together: ask, agree, refuse, or take it back. */
  out(ev, el) { const say = { outAsk: 'yes', outYes: 'yes', outNo: 'no', outBack: 'back' }[el.dataset.action], what = { outAsk: 'out-ask', outYes: 'out-yes', outNo: 'out-no', outBack: 'out-back' }[el.dataset.action];
    return this._do(async () => { const o = this._may(el, what), side = o.fixerUserId === game.user.id ? 'fixer' : 'customer', other = game.actors.get(side === 'fixer' ? o.customerActorId : o.fixerActorId)?.name;
      if (say === 'yes') { const text = o.parts && o.drops.length ? `What was handed over and paid stays as it is. The rest of the job is off${side === 'fixer' ? ', and what you still have is yours' : ''}.` : side === 'customer' ? `You pay nothing. ${esc(other)}'s hours${o.steps.buy ? ' and money' : ''} are spent.` : `${isList(o) ? [boughtOf(o).some((b) => b.steps.stock) ? 'What you bought stays yours.' : boughtOf(o).length ? '' : 'You did not buy anything yet.', o.buys.some((b) => b.claim && b.source?.kind === 'own') ? 'Your own things go back where they were.' : ''].filter(Boolean).join(' ') : o.source?.kind === 'own' ? 'Your own things go back where they were.' : o.steps.buy ? `What you bought stays yours.` : 'You did not buy anything yet.'} Your hours stay spent.`;
        if (!(await DialogV2.confirm({ window: { title: 'End this deal?' }, classes: ['ros'], rejectClose: false, content: `<div class="ros-root ros-pad"><p>${text}${what === 'out-ask' ? ` ${esc(other)} has to agree.` : ''}</p></div>` }))) return; this._may(el, what); }
      await appendNext('out', o.id, { say, side }, `${say === 'yes' ? 'Wants to end' : say === 'no' ? 'Does not want to end' : 'Goes on with'} the deal.`); return what === 'out-ask' ? `${other} has to agree.` : say === 'yes' ? 'The deal is off.' : "The deal's on."; }); },
  asks(ev, el) { return this._do(async () => { const o = this._may(el, 'asks');
    const d = await DialogV2.prompt({ window: { title: `The dealer's price · ${o.line.name}` }, classes: ['ros', 'rfx'], position: { width: 420 }, rejectClose: false, content: `<div class="ros-root ros-pad rfx-form"><p class="ros-note">Market price: <b>${eb(o.track.list)}</b> for ${o.of ? esc(goodsText(o.lines)) : o.line.qty}. ${esc(game.actors.get(o.fixerActorId)?.name)} pays this himself.${o.of ? '' : ` ${o.npc ? esc(o.npc.name) : 'The buyer'} has agreed to ${eb(o.charge)}.`}</p><label>They want (eb)<input type="number" name="total" min="0" step="1" value="${asking(o)}" autofocus></label><label>What the dealer says about it<input type="text" name="note" maxlength="200" placeholder="${esc(dealerLine(o))}" value="${esc(o.ask?.note ?? '')}" autocomplete="off"></label></div>`, ok: { label: "That's the price", class: 'rfx-go', callback: (_e, b) => ({ total: b.form.elements.total.value.trim() === '' ? NaN : Number(b.form.elements.total.value), note: b.form.elements.note.value }) } });
    if (!d) return; await gmAsk(o.id, d.total, d.note); return `The dealer wants ${eb(d.total)} now.`; }); },
  /** GM, as the client: not for the delivery (one click), or any amount below what is asked. */
  bid(ev, el) { const what = el.dataset.what; return this._do(async () => { const o = this._may(el, 'bid'), name = o.npc.name, first = (game.actors.get(o.fixerActorId)?.name ?? 'The Fixer').split(' ')[0], part = payParts(o); let d = { total: o.charge - part.fee, note: '' };
    if (what !== 'fee') d = await DialogV2.prompt({ window: { title: `${name} pays less · ${o.line.name}` }, classes: ['ros', 'rfx'], position: { width: 420 }, rejectClose: false,
      content: `<div class="ros-root ros-pad rfx-form"><p class="ros-note">${esc(first)} asks <b>${eb(o.charge)}</b>: ${eb(part.goods)} for the goods${part.bonus ? `, ${eb(part.bonus)} bonus` : ''}${part.fee ? ` and ${eb(part.fee)} for the delivery` : ''}. ${esc(first)} can take your offer, or keep the goods.</p><label>${esc(name)} pays (eb)<input type="number" name="total" min="0" max="${o.charge - 1}" step="1" value="${o.bid?.total ?? o.charge - part.fee - (part.fee ? 0 : 1)}" autofocus></label><label>What ${esc(name)} says (optional)<input type="text" name="note" maxlength="200" placeholder="You want money for a cab ride?" autocomplete="off"></label></div>`,
      ok: { label: 'Take it or leave it', class: 'rfx-go', callback: (_e, b) => ({ total: b.form.elements.total.value.trim() === '' ? NaN : Number(b.form.elements.total.value), note: b.form.elements.note.value }) } });
    if (!d || typeof d !== 'object') return; await gmBid(o.id, d.total, d.note); return `${name} offers ${eb(d.total)}. ${first} takes it or keeps the goods.`; }); },
  /** GM: the client's answer when the Fixer asks for more. */
  answer(ev, el) { const yes = el.dataset.go === 'yes'; return this._do(async () => { const o = this._may(el, 'answer'), asked = eb(o.pending.total), old = eb(o.pending.original); await gmAnswer(o.id, yes); return yes ? `${o.npc.name} pays ${asked}.` : `${o.npc.name} says no. It stays ${old}.`; }); },
  /** The Fixer takes what the client offers. */
  fine(ev, el) { return this._do(async () => { const o = this._may(el, 'fine'); await appendNext('fine', o.id, { attempt: o.attempt, total: o.bid.total }, `Takes ${eb(o.bid.total)} from ${o.npc.name} instead of ${eb(o.charge)}.`); return `You take ${eb(o.bid.total)} from ${o.npc.name}. ${executorOnline() ? '' : 'It changes hands when a GM is connected.'}`.trim(); }); },
  /** The Fixer's own price for bringing goods to a client. */
  rate(ev, el) { return this._do(async () => { const actor = game.actors.get(el.dataset.id), now = deliveryRate(actor);
    const d = await DialogV2.prompt({ window: { title: 'Your delivery rate', icon: 'fas fa-truck-fast' }, classes: ['ros', 'rfx'], position: { width: 420 }, rejectClose: false,
      content: `<div class="ros-root ros-pad rfx-form"><p class="ros-note">What an NPC client pays on top when you bring it to them. Not when they collect, and never for your crew. Your GM can haggle or refuse on the spot.</p><div class="rfx-two"><label>You charge<select name="kind">${[['none', 'Nothing extra'], ['flat', 'A fixed amount (eb)'], ['pct', '% of what they pay']].map(([k, t]) => `<option value="${k}" ${now.kind === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label><label data-n ${now.kind === 'none' ? 'hidden' : ''}>How much<input type="number" name="n" min="1" step="1" value="${now.n || 10}"></label></div></div>`,
      render: (_ev, dialog) => { const root = dialog.element ?? dialog, sel = root.querySelector('[name="kind"]'), box = root.querySelector('[data-n]'); sel.addEventListener('change', () => { box.hidden = sel.value === 'none'; }); },
      ok: { label: "That's my rate", class: 'rfx-go', callback: (_e, b) => ({ kind: b.form.elements.kind.value, n: Number(b.form.elements.n.value) }) } });
    if (!d) return; const r = await setDeliveryRate(actor.id, d); return r.kind === 'none' ? 'You charge nothing extra for a delivery.' : `You charge ${rateText(r, eb)} for a delivery from now on.`; }); },
  dealer(ev, el) { const on = el.dataset.action === 'dealer'; return this._do(async () => { await gmDealer(el.dataset.id, on); return on ? 'You play the dealer. Once the money is down, it waits for you.' : 'The dealer runs by himself.'; }); },
  /** GM as the dealer or the client. Everything but handing it over asks for a line first. */
  move(ev, el) { const go = el.dataset.go; return this._do(async () => { let note = '';
    if (go !== 'hand') { const bad = !!this._target(el.dataset.id)?.trouble, [title, hint, ok, what] = { say: ['Say something', 'You alone?', 'Say it', 'What the Fixer hears'], shit: ['Start shit', "That's not what we agreed on.", 'Here we go', 'What sets it off (the Fixer sees this; you can leave it empty)'],
      rob: ['They got away with it', 'Two of them, one with a shotgun.', "That's how it ended", null], take: ['The Fixer took it without paying', 'He never saw the shotgun.', "That's how it ended", null], gone: ['The goods are gone', 'In the canal, with the car.', "That's how it ended", null], off: bad ? ['No deal', 'Everyone walked away.', "That's how it ended", null] : ['Call it off', 'Too many eyes here. Forget it.', 'Call it off', null] }[go];
      note = await DialogV2.prompt({ window: { title }, classes: ['ros', 'rfx'], position: { width: 420 }, rejectClose: false, content: `<div class="ros-root ros-pad rfx-form"><label>${what ?? 'What happened, in a line (the Fixer sees this; you can leave it empty)'}<input type="text" name="note" maxlength="300" placeholder="${esc(hint)}" autocomplete="off" autofocus></label></div>`, ok: { label: ok, class: 'rfx-go', callback: (_e, b) => b.form.elements.note.value.trim() } }); if (note === null || note === undefined) return; }
    await gmMove(el.dataset.id, go, note); return { say: 'Said.', shit: "It's going sideways. Play it out, then say here how it ended.", hand: 'You hand it over.', rob: 'They got away with it.', take: 'The Fixer has the goods and kept the money.', gone: 'The goods are gone.', off: 'No deal.' }[go]; }); },
  /** GM: the emergency button. Shows exactly what changes first. */
  undo(ev, el) { return this._do(async () => { const o = this._may(el, 'undo'), v = assessOrder(o.id), who = (id) => game.actors.get(id)?.name ?? 'someone who no longer exists';
    if (v.refund.blocked.length) throw new Error(v.refund.blocked.join(' '));
    const home = isDrop(o) ? who(o.fixerActorId).split(' ')[0] : null, rows = added(v.refund.adjust).map((x) => (x.recall ? `<li>${x.gift || !x.actorId || x.actorId === o.fixerActorId ? `${esc(home)} has ${x.amount} × ${esc(x.name)} again` : `${esc(who(x.actorId))} gives ${x.amount} × ${esc(x.name)} back to ${esc(home)}`}</li>` : x.back ? `<li>${esc(backText(x))}</li>` : `<li>${esc(who(x.actorId))} ${x.kind === 'eb' ? `${x.amount > 0 ? '+' : '−'}${eb(Math.abs(x.amount))}` : x.kind === 'goods' ? `loses ${x.amount} × ${esc(x.name)}` : `gets ${x.amount}h back`}</li>`)), third = [...new Set(v.refund.adjust.filter((x) => x.third && !x.stays).map((x) => x.from ?? who(x.actorId)))], list = (l) => (l.length < 2 ? l[0] : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`), lost = o.steps.stock && !isList(o) && !isDrop(o) && !v.refund.adjust.some((x) => x.kind === 'goods') && !(o.npc && o.steps.wallet); // a client who has it is not on any sheet
    if (!(await DialogV2.confirm({ window: { title: isDrop(o) ? `Undo this delivery · ${goodsText(o.lines)}` : o.of ? `Undo this purchase · ${goodsText(o.lines)}` : `Undo everything · ${o.line.name}` }, classes: ['ros', 'rfx'], position: { width: 440 }, rejectClose: false, yes: { label: third.length ? `Undo, and take it from ${list(third)}` : isDrop(o) ? 'Undo this delivery' : o.of ? 'Undo this purchase' : 'Undo everything' }, no: { label: 'Leave it' }, content: `<div class="ros-root ros-pad"><p>${isDrop(o) ? 'As if this delivery never happened. The rest of the job stays as it is, and these things can be brought again:' : o.of ? 'As if this purchase never happened. The rest of the job stays as it is, and these things have to be found again:' : 'As if this deal never happened:'}</p><ul class="rfx-undo">${rows.join('') || '<li>Nothing has moved yet.</li>'}</ul>${third.length ? `<p class="ros-note warn"><b>${esc(list(third))} ${third.length > 1 ? 'have' : 'has'} no part in this deal.</b> This takes the goods from there all the same, and whatever was given for them does not come back by itself. To leave them where they are, choose “Leave it” and settle it at the table.</p>` : ''}${lost ? '<p class="ros-note">The goods can no longer be found (used, sold or stacked). Take those back by hand.</p>' : ''}</div>` }))) return;
    await gmUndo(o.id, v.refund.adjust); return isDrop(o) ? 'The delivery is being taken back.' : o.of ? 'The purchase is being taken back.' : 'The deal is being taken back.'; }); },
  async stand(ev, el) { try { await gmStand(el.dataset.id, el.dataset.side); this._say('Accepted.'); } catch (e) { this._say(e.message); } },
  async keep(ev, el) { const on = el.dataset.action === 'keep'; try { await gmKeep(el.dataset.id, on); this._say(on ? 'You are holding this deal. Nothing changes hands until you let it go on.' : 'It goes on as soon as both sides have accepted.'); } catch (e) { this._say(e.message); } },
  async callOffGo(ev, el) {
    const p = this.panel, keepHours = el.dataset.keep === 'true', o = p && this._order(p.id); if (!o || this.busy) return; this.busy = true;
    try { await gmCallOff(o.id, { keepHours }); this.panel = null; this.status = `Called off: ${o.line.name}. Nothing was paid${keepHours ? ', and the hours stay spent' : ''}.`; } catch (e) { this.status = e.message; } finally { this.busy = false; this.render(); }
  },
  /** The Fixer's one click: fulfil on the approved terms. */
  async fulfil(ev, el) {
    const o = this._order(el.dataset.id);
    if (!o || isList(o) || !actionsFor(o, { userId: game.user.id }).includes('fulfil')) return this._say('That order has changed. Nothing was sent.');
    await this._sendFulfil(o, o.authorizedTotal);
  },
  /** One Haggle: RED's own roll, recorded, then shown. Its half hour is spent whatever comes of it. */
  async haggle(ev, el) {
    const id = el.dataset.id, side = el.dataset.side, ask = () => { const o = this._order(id), can = o ? actionsFor(o, { userId: game.user.id }) : []; return can.includes(`haggle-${side}`) || (side === 'buy' && can.includes('haggle-more') && !triedWith(o, supplierOf(this._picked(o).source))) ? o : null; };
    const o = ask(), actor = o ? game.actors.get(o.fixerActorId) : null;
    if (!o || !actor) return this._say('That order has changed. Nothing was rolled.');
    if (this.busy) return;
    const cost = DEFAULT_ACTIVITIES.haggle, t = downtimeStatus(actor);
    if (o.live && t.kind !== 'off' && !(t.kind === 'ok' && spendHours(t, cost).ok)) return this._say(`A Haggle takes ${cost} work hours, and ${actor.name} doesn't have them.`);
    this.busy = true;
    try {
      const at = side === 'buy' ? (o.track ? { merchantId: o.source?.merchantId ?? null, key: null } : this._chosen(o)) : null;
      const opponent = side === 'buy' ? supplierOpponent(at.merchantId ? merchantById(at.merchantId) : null) : { label: o.npc.name, base: o.npc.opponent?.base ?? 10 };
      if (side === 'buy' && !opponent.merchantId && onTrack(o)) opponent.label = 'Dealer';
      const r = await rollHaggle(actor, opponent, { ask: !!(ev?.ctrlKey || ev?.metaKey) }); // straight away; Ctrl opens RED's dialog for LUCK
      if (!r) return this._say('No roll was made. Nothing was spent.');
      if (!ask()) return this._say('That order changed while you were rolling. The roll does not count and nothing was spent.');
      await append('haggle', o.id, { side, mine: r.mine, theirs: r.theirs, rank: r.rank, opponent: opponent.label, ...(side === 'buy' ? { merchantId: opponent.merchantId ?? null, ...coversOf(o) } : { onOffer: true }), hours: cost }, side === 'sale' ? 0 : `buy:${opponent.merchantId ?? 'open'}`, `Haggled with ${opponent.label}: ${r.mine} against ${r.theirs}.`);
      if (at?.key) this.from.set(id, at.key); // still buying where he haggled, until he says otherwise
      const now = this._order(id), can = Object.fromEntries(actionsFor(now, { userId: game.user.id }).map((a) => [a, true]));
      const line = this._haggleView(now, can, false).lines.at(side === 'sale' ? 0 : -1);
      this._say(line.text); await r.show(line.text);
    } catch (e) { this._say(e.message); } finally { this.busy = false; }
  },
  /** NPC offer: agree to the terms. Nothing is bought, spent or paid yet. */
  async take(ev, el) {
    const o = this._order(el.dataset.id);
    if (!o || !actionsFor(o, { userId: game.user.id }).includes('take')) return this._say('That offer has changed. Nothing was sent.');
    if (this.busy) return; this.busy = true;
    try { await append('take', o.id, {}, 0, `Accepted ${o.npc.name}'s offer for ${o.line.name} ×${o.line.qty}.`); this._say(`You took ${o.npc.name}'s job. Nothing has moved yet: source the goods when you're ready.`); } catch (e) { this._say(e.message); } finally { this.busy = false; }
  },
  /** NPC offer: buy the goods and hand them over, in the way chosen. This is the click that spends. */
  async handover(ev, el) {
    const o = this._order(el.dataset.id), handoff = el.dataset.handoff;
    if (!o || isList(o) || !actionsFor(o, { userId: game.user.id }).includes('handover') || !handoffsOf(o.npc).includes(handoff)) return this._say('That job has changed. Nothing was sent.');
    if (this.busy) return; const source = await this._sending(o); if (!source || this.busy) return;
    const delivery = handoff === 'delivery', met = this.met.has(o.id) && o.npc.bonus > 0, rate = delivery ? this._rateFor(o) : null, total = npcTotal(o, handoff, met, delivery ? feeFor(o, rate) : 0);
    if (Number(el.dataset.total) >= 0 && Number(el.dataset.total) !== total) return this._say('The price changed a moment ago. Look again before you send it.');
    this.busy = true;
    try {
      await append('fulfil', o.id, { total, rev: fulfilRev(o), handoff, met, ...(rate ? { rate } : {}), deal: this.extra.has(o.id) ? 'extra' : 'off', hours: this._hoursFor(o, delivery), source }, fulfilRev(o), `${delivery ? 'Delivers' : 'Hands over'} ${o.line.name} ×${o.line.qty} to ${o.npc.name} for ${eb(total)}.`);
      this._say(`${o.line.name} ×${o.line.qty} for ${o.npc.name}: ${eb(total)}. ${onTrack(o) ? (executorOnline() ? 'You are on it.' : 'It goes on when a GM is connected.') : executorOnline() ? 'Settling now.' : 'It settles when a GM is connected.'}`);
    } catch (e) { this._say(e.message); } finally { this.busy = false; }
  },
  /**
   * The end of the Negotiation: the terms as the card shows them are sent and the sourcing starts. This is the click
   * that spends. On an NPC's job it also says yes to it first, if that was not done yet.
   */
  async lock(ev, el) {
    const id = el.dataset.id, o = this._order(id), may = (a) => { const now = this._order(id); return !!now && actionsFor(now, { userId: game.user.id }).includes(a); };
    if (!o) return this._say('That job has changed. Nothing was sent.');
    if (!o.npc) return stepsDoes.fulfil.call(this, ev, el);
    // Checked before he says yes: a card that is out of date takes nothing and sends nothing.
    const handoff = el.dataset.handoff, shown = Number(el.dataset.total);
    if (!handoffsOf(o.npc).includes(handoff) || !(may('take') || may('handover'))) return this._say('That job has changed. Nothing was sent.');
    if (shown >= 0 && shown !== npcTotal(o, handoff, this.met.has(o.id) && o.npc.bonus > 0, handoff === 'delivery' ? feeFor(o, this._rateFor(o)) : 0)) return this._say('The price changed a moment ago. Look again before you lock it in.');
    if (!(await this._sending(o, true))) return;
    if (may('take')) {
      if (this.busy) return; this.busy = true;
      try { await append('take', id, {}, 0, `Accepted ${o.npc.name}'s offer for ${o.line.name} ×${o.line.qty}.`); } catch (e) { return this._say(e.message); } finally { this.busy = false; }
      for (let i = 0; i < 20 && !may('handover'); i++) await new Promise((r) => setTimeout(r, 100)); // the yes has to be on record before the terms can follow it
      if (!may('handover')) return this._say(`You took ${o.npc.name}'s job. Nothing has moved yet: lock it in again to start the sourcing.`);
    }
    return stepsDoes.handover.call(this, ev, el);
  },
  /** A delivery price for this job alone. Kept in this window until the job is locked in; the standing rate is not changed. */
  async jobRate(ev, el) {
    const o = this._order(el.dataset.id); if (!o?.npc) return;
    const usual = deliveryRate(game.actors.get(o.fixerActorId)), now = this.jobRate.get(o.id) ?? usual;
    const d = await DialogV2.prompt({ window: { title: `Delivery price · ${o.npc.name}`, icon: 'fas fa-truck-fast' }, classes: ['ros', 'rfx'], position: { width: 420 }, rejectClose: false,
      content: `<div class="ros-root ros-pad rfx-form"><p class="ros-note">What ${esc(o.npc.name)} pays on top if you bring this one to them. For this job only: your usual rate (${esc(rateText(usual, eb))}) stays as it is.</p><div class="rfx-two"><label>You charge<select name="kind">${[['usual', 'My usual rate'], ['none', 'Nothing extra'], ['flat', 'A fixed amount (eb)'], ['pct', '% of what they pay']].map(([k, t]) => `<option value="${k}" ${(this.jobRate.has(o.id) ? now.kind : 'usual') === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label><label data-n ${this.jobRate.has(o.id) && now.kind !== 'none' ? '' : 'hidden'}>How much<input type="number" name="n" min="1" step="1" value="${now.n || 50}"></label></div></div>`,
      render: (_ev, dialog) => { const root = dialog.element ?? dialog, sel = root.querySelector('[name="kind"]'), box = root.querySelector('[data-n]'); sel.addEventListener('change', () => { box.hidden = ['none', 'usual'].includes(sel.value); }); },
      ok: { label: 'For this job', class: 'rfx-go', callback: (_e, b) => ({ kind: b.form.elements.kind.value, n: Number(b.form.elements.n.value) }) } });
    if (!d || typeof d !== 'object') return;
    if (d.kind === 'usual') { this.jobRate.delete(o.id); return this._say(`Back to your usual rate for this job: ${rateText(usual, eb)}.`); }
    const r = readRate(d.kind === 'none' ? null : d);
    if (d.kind !== 'none' && r.kind === 'none') return this._say('Enter a whole amount of 1 or more.');
    this.jobRate.set(o.id, r); this.way.set(o.id, 'delivery');
    this._say(r.kind === 'none' ? 'You bring this one for nothing extra.' : `For this job you charge ${rateText(r, eb)} to bring it. Nothing is sent until you lock it in.`);
  },
};
