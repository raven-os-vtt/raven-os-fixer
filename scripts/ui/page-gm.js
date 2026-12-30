/**
 * ui/page-gm.js — the GM's side: stepping into a deal, travel times, what was refused, and orders that need repair.
 */
import { append } from '../foundry/store.js';
import { gmDecide, assessOrder, gmReview, gmResolve, gmWithdraw, gmAck, gmArrive, gmStop, gmMeet, gmMeetOther, gmNoMeet, Stale } from '../foundry/executor.js';
import { STEP_NAME } from '../core/recovery.js';
import { categoryOf } from '../core/prices.js';
import { fixerSourcingHours } from '../core/hours.js';
import { merchantById, contacts } from '../foundry/merchants.js';
import { pendingOf } from '../core/merchants.js';
import { etaText } from '../core/transit.js';
import { delayForm, timesForm } from './dates.js';
import { STATE, actionsFor, canWithdraw } from '../core/orders.js';
import { extraOpen } from '../core/haggle.js';
import { isList } from '../core/requisition.js';
import { dealerPrice } from '../core/deal.js';
import { eb, esc, world, onTrack, backText } from './common.js';
import { postFromForm } from './app.js'; // only called, never needed while the files load

const { DialogV2 } = foundry.applications.api;

/** What the page shows. Part of the window (app.js): `this` is the window. */
export const gmView = {
  /** Of a purchase that is at the counter: the things he could have one more of, and the one he has chosen (locked in with the purchase, until he says otherwise). */
  _mayCall(b) { return b.lines.map((l) => l.id).filter((id) => extraOpen({ ...b, extraPart: id })); },
  _freeFor(b) { const now = this.free.has(b.id) ? this.free.get(b.id) : b.deal === 'extra' ? b.extraPart : null; return now && this._mayCall(b).includes(now) ? now : null; },
  /** The recovery panel for one order: what is done, outstanding and uncertain, what is committed, and what each choice would do. */
  _panelView(o) {
    const v = assessOrder(o.id), p = this.panel;
    if (!v) return null;
    // The order moved on under the panel (another GM, or the settlement itself): show what is possible now, or nothing.
    const can = actionsFor(o, { userId: game.user.id, isGM: true });
    let moved = false;
    if (p.mode === 'review' && !can.includes('review')) { if (!can.includes('resolve')) { this.panel = null; return null; } p.mode = 'resolve'; moved = true; }
    else if (p.mode === 'calloff') { if (!can.includes('calloff')) { this.panel = null; return null; }
      const h = v.a.committed.hours, who = (id) => game.actors.get(id)?.name ?? 'a character that no longer exists', first = who(o.fixerActorId).split(' ')[0];
      return { mode: 'calloff', busy: this.busy, title: 'Call this deal off?', first, hours: h ? h.hours : null, keep: h ? `Call off, ${h.hours}h stay spent` : null, give: h ? `Call off, give ${h.hours}h back` : 'Call off',
        money: `Nobody has paid. ${o.npc ? o.npc.name : who(o.customerActorId)} keeps ${eb(o.charge ?? o.authorizedTotal)}, and ${first} pays the supplier nothing.`, time: h ? `${first} spent ${h.hours} work hours finding it. You decide if they come back.` : 'No work hours were spent.',
        goods: `Nobody gets the ${o.line.name}.${o.source?.kind === 'shelf' ? ` It goes back on ${merchantById(o.source.merchantId)?.name ?? 'the merchant'}'s shelf.` : ''}` }; }
    else if (p.mode === 'withdraw' && !can.includes('withdraw')) { if (!can.includes('resolve')) { this.panel = null; return null; } p.mode = 'resolve'; moved = true; }
    else if (p.mode !== 'review' && p.mode !== 'withdraw' && !can.includes('resolve')) { this.panel = null; return null; }
    const changed = moved || (p.sig !== undefined && p.sig !== v.sig); // ask again on the new state
    p.sig = v.sig;
    const who = (id) => game.actors.get(id)?.name ?? 'a character that no longer exists';
    const c = v.a.committed, steps = (list) => list.map((s) => ({ name: STEP_NAME[s], text: v.a.steps[s].text }));
    const ebLines = c.eb.filter((e) => e.delta !== 0).map((e) => `${who(e.actorId)} ${e.delta < 0 ? `paid ${eb(-e.delta)}` : `received ${eb(e.delta)} net`}${e.refunded !== null ? ' (given back)' : ''}`);
    const refund = v.refund, live = o.state === STATE.SETTLING;
    const adj = refund.adjust.map((x) => (x.kind === 'eb' ? `${who(x.actorId)} ${x.amount > 0 ? '+' : '−'}${eb(Math.abs(x.amount))}` : x.back ? backText(x) : x.kind === 'goods' ? `${who(x.actorId)} loses ${x.amount} × ${x.name}` : `${who(x.actorId)} +${x.amount}h banked Fixer work hours`));
    const short = refund.short.map((x) => `${who(x.actorId)} is ${eb(x.by)} short of the ${eb(x.needs)} to give back`);
    const noResume = o.compensating ? (canWithdraw(o) ? 'A refund was asked for. Withdraw that request first.' : 'A refund has already begun.') : o.tampered ? 'A record of this order was changed after it was sent.' : !o.claim?.plan ? 'Nothing was started.' : v.a.uncertain.length ? 'An outcome is uncertain.' : null;
    return { mode: p.mode, changed, note: p.note ?? '', gmNote: p.gmNote ?? '', gmOpen: !!p.gmOpen, busy: this.busy,
      asked: !!o.compensating, canWithdraw: v.withdraw.ok, withdrawWhy: v.withdraw.reasons,
      title: p.mode === 'review' ? 'Pause this settlement for review?' : p.mode === 'refund' ? 'Refund: what will change' : p.mode === 'manual' ? 'Resolve manually' : p.mode === 'withdraw' ? 'Withdraw the refund request?' : 'Resolve this order',
      done: steps(v.a.done), outstanding: steps(v.a.outstanding), uncertain: steps(v.a.uncertain),
      characters: `${o.npc ? `${o.npc.name} (NPC customer)` : `${who(o.customerActorId)} (customer)`}${o.fixerActorId ? `, ${who(o.fixerActorId)} (Fixer)` : ''}`,
      eb: ebLines.join('; ') || 'None', hours: c.hours ? `${who(c.hours.actorId)}: ${c.hours.hours} work hours${c.hours.refunded !== null ? ' (given back)' : ''}` : 'None',
      items: c.items?.delivered ? `${c.items.amount} × ${c.items.name} delivered to ${who(c.items.actorId)}` : c.items?.have ? `${c.items.have} of ${c.items.want} items found (uncertain)` : c.extra ? `${c.extra.amount} × ${c.extra.name} extra received by ${who(c.extra.actorId)}` : o.npc ? 'For an NPC: nothing is put on a sheet' : 'Nothing delivered',
      consequence: p.mode === 'review' ? `Nothing is undone. ${live ? 'The settlement stops where it is: it' : 'It'} no longer continues by itself, the players cannot cancel it, and it stays in this queue until you choose Resume, Refund or Resolve manually. Other orders carry on as usual.`
        : p.mode === 'manual' ? 'Everything above stays exactly as it is, on purpose: money, work hours and merchandise are neither returned nor completed. The order is closed, your explanation is kept with it, and it is never processed again.'
        : p.mode === 'refund' ? (refund.blocked.length ? '' : `${adj.length ? 'Only what each character\'s own record confirms is reversed, from balances as they are now.' : 'Nothing has to be given back.'} Once the refund has begun, the order can no longer be resumed.`)
        : p.mode === 'withdraw' ? 'The order goes back to "Paused for review" and nothing on the characters changes. This only goes through while nothing has been given back and nothing is under way: the executor checks that again first.'
        : 'Nothing has been changed by opening this.',
      adjust: adj, short, blocked: refund.blocked, canRefund: !refund.blocked.length, noResume, noneLeft: v.a.uncertain.length ? 'Nothing else.' : 'Nothing but the receipt.',
      resumeText: noResume ? null : `Carries on from ${v.a.outstanding.length ? v.a.outstanding.map((s) => STEP_NAME[s].toLowerCase()).join(', then ') : 'the receipt'}. Finished steps are not repeated.` };
  },
  _hoursFor(o, delivery = !onTrack(o)) { try { return fixerSourcingHours(categoryOf(o.line.unitPrice), { delivery, qty: o.line.qty, source: this._picked(o).source?.kind ?? 'open' }); } catch { return null; } },
};
/** What its buttons do. `this` is the window. */
export const gmDoes = {
  arrive(ev, el) { return this._do(async () => { const o = this._order(el.dataset.id); await gmArrive(el.dataset.id); return `${o?.line.name ?? 'It'} is here.`; }); },
  delay(ev, el) { return this._do(async () => { const o = this._order(el.dataset.id); if (!o) throw new Error('That order no longer exists.'); const d = await delayForm({ title: `Delay · ${o.line.name}`, eta: o.eta }); if (!d) return; await gmArrive(o.id, d.at, d.note); return `${o.line.name} now arrives ${etaText(d, world())}.`; }); },
  stop(ev, el) { return this._do(async () => { const o = this._order(el.dataset.id); if (!o) throw new Error('That order no longer exists.');
    const why = await DialogV2.prompt({ window: { title: `Stop · ${o.line.name}` }, classes: ['ros', 'rfx'], position: { width: 420 }, rejectClose: false, content: '<div class="ros-root ros-pad rfx-form"><p class="ros-note">It never arrives. Nothing is paid.</p><label>What the players hear about it<input type="text" name="why" maxlength="200" placeholder="Maelstrom hit the truck. It\'s gone." autocomplete="off" autofocus></label></div>', ok: { label: 'Stop it', class: 'rfx-go', callback: (_e, b) => b.form.elements.why.value.trim() } });
    if (why === null || why === undefined) return; await gmStop(o.id, why); return `${o.line.name} never arrives. Nothing was paid.`; }); },
  times() { return this._do(() => timesForm()); },
  /** GM: a Fixer's search for a contact: now, later, someone else, or nobody. */
  meet(ev, el) { const { id, live: l, how } = el.dataset, live = l === 'true'; return this._do(async () => {
    const s = this._searches().find((x) => x.id === id && x.live === live); if (!s) throw new Error('That search is over.');
    if (how === 'now') { await gmMeet(id, live); return `${s.fixer} meets ${s.name} now.`; }
    if (how === 'none') { await gmNoMeet(id, live); return `Nobody wants to talk to ${s.fixer}. ${s.name} can still be found later.`; }
    if (how === 'later') { const p = pendingOf(contacts()).find((x) => x.id === id && x.live === live), d = await delayForm({ title: `Delay · ${s.name}`, eta: p?.eta, hint: 'They want to check you out first.' }); if (!d) return; await gmMeet(id, live, d.at, d.note); return `They now meet ${etaText(d, world())}.`; }
    const other = await DialogV2.prompt({ window: { title: 'Meet someone else' }, classes: ['ros', 'rfx'], position: { width: 380 }, rejectClose: false, content: `<div class="ros-root ros-pad rfx-form"><label>Who ${esc(s.fixer)} meets instead of ${esc(s.name)}<select name="who">${s.others.map((o) => `<option value="${o.id}">${esc(o.name)}</option>`).join('')}</select></label></div>`, ok: { label: 'They meet', class: 'rfx-go', callback: (_e, b) => b.form.elements.who.value } });
    if (!other) return; await gmMeetOther(id, live, other); return `${s.fixer} met ${merchantById(other)?.name}.`; }); },
  newOrder() { this.tab = 'shop'; this.status = ''; this.deckOpen = false; this.backTo = true; this.render(); },
  async npcOffer() {
    if (!game.user.isGM || this.busy) return;
    try { const said = await postFromForm(); if (said) this._say(said); } catch (e) { this._say(e.message); }
  },
  /** Exception path: a lower price goes straight through; a higher one becomes a revised offer the customer must accept. */
  async reprice(ev, el) {
    const o = this._order(el.dataset.id);
    if (!o || !actionsFor(o, { userId: game.user.id }).includes('revise')) return this._say('That order has changed. Nothing was sent.');
    const data = await DialogV2.prompt({ window: { title: `Change price · ${o.line.name}` }, classes: ['ros', 'rfx'], position: { width: 420 }, rejectClose: false,
      content: `<div class="ros-root ros-pad rfx-form"><p class="ros-note">${o.track ? `They agreed to <b>${eb(o.charge)}</b>. The dealer wants ${eb(dealerPrice(o))}. If they say no, the old price stands.</p><p class="ros-note" hidden>` : ''}Approved: <b>${eb(o.authorizedTotal)}</b> all in. The same or less goes straight through. More becomes a revised offer that ${esc(game.actors.get(o.customerActorId)?.name)} must accept.</p>
        <label>New total (eb)<input type="number" name="total" min="0" step="1" value="${o.track ? Math.max(o.charge, dealerPrice(o)) : o.authorizedTotal}" autofocus></label>
        <label>Reason (shown to the customer when the price goes up)<input type="text" name="reason" maxlength="160" placeholder="e.g. supplier raised the price"></label></div>`,
      ok: { label: 'Send', callback: (e, button) => ({ total: Number(button.form.elements.total.value), reason: button.form.elements.reason.value.trim() }) } });
    if (!data) return;
    if (!Number.isSafeInteger(data.total) || data.total < 0) return this._say('Enter a whole number of eb.');
    const fresh = this._order(o.id);
    if (fresh?.npc && data.total <= fresh.charge) return this._say(`Ask for more than the ${eb(fresh.charge)} you agreed on.`);
    if (fresh?.track) { if (!actionsFor(fresh, { userId: game.user.id }).includes('revise') || data.total === fresh.charge) return this._say(data.total === fresh.charge ? 'That is the price already.' : 'That deal has changed. Nothing was sent.'); const rev = fresh.lastRev + 1, less = data.total < fresh.charge;
      try { await append('revise', fresh.id, { rev, total: data.total, reason: data.reason }, rev, `Asks ${eb(data.total)} instead of ${eb(fresh.charge)}. ${data.reason}`); this._say(less ? `They pay ${eb(data.total)} now.` : `Asked for ${eb(data.total)}. You can pay the dealer without waiting for the answer.`); } catch (e) { this._say(e.message); } return; }
    if (!fresh || !actionsFor(fresh, { userId: game.user.id }).includes('revise')) return this._say('That order changed while you were typing. Nothing was sent.');
    if (data.total <= fresh.authorizedTotal && fresh.state === STATE.REQUESTED && isList(fresh)) { this.less.set(fresh.id, data.total); return this._say(`They pay ${eb(data.total)} when you lock it in. Nothing is sent until then.`); }
    if (data.total <= fresh.authorizedTotal && fresh.state === STATE.REQUESTED) return this._sendFulfil(fresh, data.total);
    if (data.total <= fresh.authorizedTotal) return this._say(`${eb(data.total)} is not above the approved ${eb(fresh.authorizedTotal)}.`);
    if (!data.reason) return this._say('A higher price needs a reason for the customer.');
    const rev = fresh.lastRev + 1;
    try {
      await append('revise', fresh.id, { rev, total: data.total, reason: data.reason }, rev, `Revised offer: ${eb(fresh.authorizedTotal)} → ${eb(data.total)} for ${fresh.line.name}. ${data.reason}`);
      this._say(`Sent a revised offer of ${eb(data.total)}. Nothing proceeds until it's accepted.`);
    } catch (e) { this._say(e.message); }
  },
  async refuse(ev, el) {
    const o = this._order(el.dataset.id);
    if (!o || !actionsFor(o, { userId: game.user.id }).includes('refuse')) return;
    const ok = await DialogV2.confirm({ window: { title: 'Turn this job down?' }, classes: ['ros'], content: `<div class="ros-root ros-pad"><p>${o.npc ? `You pass on ${esc(o.npc.name)}'s offer for ${esc(o.line.name)}. Nothing was bought or paid.` : `${esc(game.actors.get(o.customerActorId)?.name)} will see the request for ${esc(o.line.name)} as declined. Nothing is charged.`}</p></div>`, rejectClose: false });
    if (!ok) return;
    try { await append('refuse', o.id, { reason: 'The Fixer turned the job down.' }, 0, `Turned down ${o.line.name}.`); this._say(`Turned down ${o.line.name}.`); } catch (e) { this._say(e.message); }
  },
  /* ---- recovery panel (GM queue) ---- */
  panelOpen(ev, el) {
    const o = this._order(el.dataset.id), mode = el.dataset.action; // 'review', 'resolve', 'withdraw' or 'calloff'
    if (!o || !actionsFor(o, { userId: game.user.id, isGM: game.user.isGM }).includes(mode)) return this._say('That order has changed.');
    this.panel = { id: o.id, mode, note: '', gmNote: '' }; this.status = ''; this.render();
  },
  panelMode(ev, el) { if (!this.panel) return; this.panel.mode = el.dataset.mode; this._whyFocus = el.dataset.mode === 'manual'; this.render(); },
  panelShut() { this.panel = null; this.status = 'Nothing was changed.'; this.render(); },
  /** Confirm: pause for review, resume, refund or resolve manually. The executor checks the order again against what was shown. */
  async panelGo(ev, el) {
    const p = this.panel, go = el.dataset.go;
    if (!p || this.busy) return; // a second click while the first is on its way does nothing
    const o = this._order(p.id);
    if (!o) { this.panel = null; return this._say('That order no longer exists.'); }
    this.busy = true;
    try {
      if (go === 'review') { await gmReview(o.id, p.sig); this.panel = { id: o.id, mode: 'resolve', note: '', gmNote: '' }; this.status = `${o.line.name} is paused for review. Nothing was undone.`; }
      else if (go === 'withdraw') { await gmWithdraw(o.id, p.sig); this.panel = { id: o.id, mode: 'resolve', note: '', gmNote: '' }; this.status = `${o.line.name}: refund request withdrawn. Paused for review again; nothing had been given back.`; }
      else {
        const done = await gmResolve(o.id, go, { sig: p.sig, note: p.note, gmNote: p.gmNote });
        this.panel = null;
        this.status = { resume: `${o.line.name}: resumed. It carries on from the first step that is not done.`, refund: `${o.line.name}: refund started. The result shows on the order.`, manual: `${o.line.name}: resolved manually. Nothing was changed on the characters.` }[go];
        if (done?.noteLost) this.status += ` Your private note could NOT be saved (${done.noteLost}). It said: “${p.gmNote}”`;
      }
    } catch (e) {
      if (e instanceof Stale) { if (!this._order(p.id)) this.panel = null; else if (this.panel) this.panel.sig = undefined; }
      this.status = e.message;
    } finally { this.busy = false; this.render(); }
  },
  async ack(ev, el) { try { await gmAck(el.dataset.id); this._say('Marked as reviewed. Nothing was changed.'); } catch (e) { this._say(e.message); } },
  async gm(ev, el) {
    const o = this._order(el.dataset.id), type = el.dataset.action === 'closeOrder' ? 'close' : el.dataset.action; // 'close' is ApplicationV2's own window action
    if (!o || !actionsFor(o, { userId: game.user.id, isGM: game.user.isGM }).includes(type)) return this._say('That order has changed.');
    try { await gmDecide(o, type); this._say({ approve: 'Approved. It carries on by itself.', reject: 'Not approved. Nothing was charged.', close: o.npc && o.state !== STATE.ATTENTION ? 'Offer withdrawn. Nothing was moved.' : o.paused ? 'Closed. What was already done stays done; nothing more moves.' : 'Closed. Nothing was moved.' }[type]); } catch (e) { this._say(e.message); }
  },
};
