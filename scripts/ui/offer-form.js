/**
 * ui/offer-form.js — the GM's form for an NPC offer. Filled in once. The payment fills itself in at the market price and
 * follows the item and the amount, until a GM types a price. Below it: what the Fixer would make, also with a won Haggle.
 */
import { setting } from '../foundry/config.js';
import { products, priceTiers } from '../foundry/catalogue.js';
import { offerTargets, offerFigures, postOffer } from '../foundry/offers.js';
import { offerProblems, beyondReach } from '../core/settlement.js';
import { purchaseUnit } from '../core/prices.js';
import { BARGAINERS, saleAfter } from '../core/haggle.js';
import { bargainBase } from '../foundry/haggle.js';
import { deliveryRate } from '../foundry/crew.js';
import { rateFee } from '../core/delivery.js';
import { people as everyone, senderField, senderBox, actorOf, ownStats, showSender } from './sender.js';

const { DialogV2 } = foundry.applications.api;
const eb = (n) => `${Number(n).toLocaleString('en-US')}eb`;
const esc = (t) => foundry.utils.escapeHTML(String(t ?? ''));
const HANDOFF_LABEL = { collection: 'if they collect', delivery: 'if delivered' };
const SHOWN = 8;

/** Opens the form. Resolves to postOffer's answer, or null when it was closed. Throws with a plain reason if it could not be sent. */
export async function npcOfferForm() {
  const targets = offerTargets();
  if (!targets.length) throw new Error('No Fixer can take an offer yet. Their player has to have that character assigned, or be paired with it in the crew editor.');
  const list = await products(), tiers = await priceTiers();
  let picked = null, rival = null, typed = false; // the item, and the actor on the other side when it is not a preset
  const people = everyone();
  const read = (form) => { const f = form.elements, num = (n) => (f[n].value.trim() === '' ? NaN : Number(f[n].value)); const [fixerActorId, fixerUserId] = f.fixer.value.split(':'), sender = actorOf(people, f.name.value), own = !!ownStats(form, sender), byActor = !own && f.bargaining.value === 'actor';
    return { fixerActorId, fixerUserId, name: f.name.value.trim(), senderActorId: sender?.id ?? null, own, uuid: picked?.uuid ?? null, qty: num('qty'), payment: num('payment'), handoff: f.handoff.value, bonus: num('bonus'), notes: f.notes.value.trim(), bargaining: own || byActor ? 'regular' : f.bargaining.value, opponentRank: !own && !byActor && f.isFixer.checked ? Number(f.rank.value) : 0, opponentActorId: own ? sender.id : byActor ? rival?.id ?? null : null }; };
  const content = `<div class="ros-root ros-pad rfx-form rfx-offer">
    <div class="rfx-two"><label>For<select name="fixer">${targets.map((t) => `<option value="${t.key}">${esc(t.name)} · Operator ${t.rank}${t.shared ? ` · ${esc(t.player)}` : ''}</option>`).join('')}</select></label>
      ${senderField({ label: 'Who is asking', name: 'name', placeholder: 'e.g. Rourke, or pick an actor', list: people, autofocus: true })}</div>
    ${senderBox}
    <div class="rfx-find"><label>What they want<input type="search" name="find" placeholder="Search gear…" autocomplete="off"></label>
    <div class="rfx-hits" role="listbox" aria-label="Matching gear"></div></div>
    <div class="rfx-two"><label>How many<input type="number" name="qty" min="1" max="99" step="1" value="1"></label>
      <label><span>Payment for the goods (eb)<button type="button" class="ros-mini cyan" data-msrp hidden title="Go back to the market price">Market price</button></span><input type="number" name="payment" min="0" step="1" placeholder="Pick an item first"></label></div>
    <div class="rfx-two"><label>Handoff<select name="handoff"><option value="either">Either: the Fixer chooses</option><option value="collection">They collect</option><option value="delivery">The Fixer delivers</option></select></label>
      <label data-how>How they bargain<select name="bargaining">${Object.entries(BARGAINERS).map(([k, b]) => `<option value="${k}" ${k === 'regular' ? 'selected' : ''}>${b.label} (${b.base})</option>`).join('')}<option value="actor">Use an actor's sheet…</option></select></label></div>
    <div class="rfx-isfixer" data-preset><label><input type="checkbox" name="isFixer"> Is a Fixer?</label><label hidden data-rank>Operator rank<select name="rank">${Array.from({ length: 10 }, (_, i) => `<option value="${i + 1}" ${i === 3 ? 'selected' : ''}>${i + 1}</option>`).join('')}</select></label></div>
    <div class="rfx-find" data-rival hidden><label>Whose sheet<input type="search" name="rival" placeholder="Search characters and mooks…" autocomplete="off"></label>
      <div class="rfx-hits" role="listbox" aria-label="Matching actors"></div></div>
    <div class="rfx-notesrow"><label>Special notes (the Fixer reads these)<textarea name="notes" rows="2" maxlength="600" placeholder="e.g. Black tie. My people don't deal with anyone in a tracksuit."></textarea></label>
      <label title="Paid once, if the Fixer says at the handover that the special condition was met.">Bonus (eb)<input type="number" name="bonus" min="0" step="1" value="0"></label></div>
    <p class="ros-note">When the Fixer gets there with the goods, you answer for the client: pay what is asked, pay less, or start shit.</p>
    <div class="rfx-sum" role="status"></div></div>`;
  return DialogV2.prompt({ window: { title: 'NPC requisition', icon: 'fas fa-handshake' }, classes: ['ros', 'rfx'], position: { width: 560 }, rejectClose: false, content,
    render: (_ev, dialog) => {
      const root = dialog.element ?? dialog, form = root.querySelector('form') ?? root.closest('form'), f = form.elements;
      const [hits, rhits] = root.querySelectorAll('.rfx-hits'), rbox = root.querySelector('[data-rival]'), sum = root.querySelector('.rfx-sum'), ok = root.querySelector('button[data-action="ok"]');
      const search = () => {
        const q = f.find.value.trim().toLowerCase();
        if (picked && f.find.value !== picked.name) picked = null;
        const found = !q || picked ? [] : list.filter((p) => !p.unsupported && Number.isSafeInteger(p.price) && p.name.toLowerCase().includes(q))
          .sort((a, b) => b.name.toLowerCase().startsWith(q) - a.name.toLowerCase().startsWith(q) || a.name.localeCompare(b.name));
        hits.innerHTML = found.slice(0, SHOWN).map((p) => `<button type="button" class="ros-row" role="option" data-uuid="${esc(p.uuid)}"><span class="top"><span class="nm">${esc(p.name)}</span><span class="src">${esc(p.source ?? p.packLabel)}</span><span class="rfx-price">${eb(p.price)}</span></span></button>`).join('')
          + (found.length > SHOWN ? `<p class="ros-note">${found.length - SHOWN} more: keep typing.</p>` : q && !picked && !found.length ? '<p class="ros-note">Nothing by that name.</p>' : '');
      };
      const back = root.querySelector('[data-msrp]');
      /** The payment follows item and amount until a GM types one. */
      const price = () => { const n = Number(f.qty.value), list = picked && Number.isSafeInteger(n) && n >= 1 ? picked.price * n : null; if (!typed) f.payment.value = list ?? ''; back.hidden = !typed || list === null || Number(f.payment.value) === list; };
      const show = () => {
        price(); const v = read(form), t = targets.find((x) => x.actorId === v.fixerActorId && x.userId === v.fixerUserId), lines = [], miss = [];
        showSender(root, actorOf(people, f.name.value)); const own = v.own && !!ownStats(root, actorOf(people, f.name.value)), byActor = !own && f.bargaining.value === 'actor'; f.bargaining.disabled = own; rbox.hidden = !byActor; root.querySelector('[data-preset]').hidden = byActor || own; root.querySelector('[data-rank]').hidden = !f.isFixer.checked;
        if (!v.name) miss.push('who is asking'); if (!picked) miss.push('the item');
        const qtyOk = Number.isSafeInteger(v.qty) && v.qty >= 1 && v.qty <= 99, payOk = Number.isSafeInteger(v.payment) && v.payment >= 0, bonusOk = Number.isSafeInteger(v.bonus) && v.bonus >= 0;
        if (!qtyOk) miss.push('a quantity from 1 to 99'); if (!payOk) miss.push('the payment'); if (!bonusOk) miss.push('the bonus as a whole number'); if (byActor && !rival) miss.push('whose sheet to roll against');
        if (bonusOk && v.bonus > 0 && !v.notes) miss.push('a note saying what earns the bonus');
        let bad = [];
        if (picked) {
          bad = offerProblems(picked, { overrides: setting('overrides'), options: { requireSources: setting('requireSources') } });
          const unit = purchaseUnit(picked);
          if (qtyOk) lines.push(`<p>Market price <b>${eb(picked.price * v.qty)}</b>${unit.size > 1 ? ` (sold as a ${unit.label}: ${v.qty * unit.size} in all)` : ''}.</p>`);
          const cap = bad.length ? null : beyondReach(picked.price, t.rank), him = esc(t.name.split(' ')[0]);
          if (cap !== null) lines.push(`<p class="rfx-warn">Beyond ${him}${/s$/i.test(him) ? "'" : "'s"} reach (${eb(cap)} an item). You can still ask, but ${him} can't go looking for it: it takes one of their own, or a contact who trusts them and has one. You can put one on a merchant's shelf.</p>`);
          const figures = (more) => offerFigures({ ...more, unitPrice: picked.price, qty: v.qty, payment: v.payment, handoff: v.handoff, fee: () => rateFee(deliveryRate(game.actors.get(t.actorId)), v.payment) }, tiers);
          if (qtyOk && payOk && bonusOk && !bad.length) for (const x of figures(cap === null ? {} : { source: 'shelf' }))
            lines.push(`<p>${cap === null ? him : `From a contact who trusts them, ${him}`} makes <b class="${x.profit > 0 ? 'good' : 'bad'}">${eb(x.profit)}</b> for ${x.hours} work hours ${HANDOFF_LABEL[x.kind]}${x.fee ? `, with ${eb(x.fee)} for the delivery on top (you can refuse that when they meet)` : ''}${v.bonus > 0 ? `, or ${eb(x.profit + v.bonus)} with the bonus` : ''}.</p>`);
          if (cap !== null && qtyOk && payOk && bonusOk) lines.push(`<p>With one of their own ${him} pays nobody: ${figures({ source: 'own', cost: 0 }).map((x) => `${x.hours} work hours ${HANDOFF_LABEL[x.kind]}`).join(', ')}.</p>`);
          if (qtyOk && payOk && !bad.length) { const won = saleAfter(v.payment, t.rank); if (won > v.payment) lines.push(`<p>If ${esc(t.name.split(' ')[0])} wins a Haggle with them, they pay <b>${eb(won)}</b> for the goods.</p>`); }
        }
        if (bad.length) lines.push(`<p class="bad">${esc(bad.join(' '))}</p>`); else if (miss.length) lines.push(`<p>Still needed: ${miss.join(', ')}.</p>`);
        sum.innerHTML = lines.join(''); if (ok) ok.disabled = !!(miss.length || bad.length);
      };
      form.addEventListener('input', (ev) => { if (ev.target === f.find) search(); if (ev.target === f.rival) seek(); if (ev.target === f.payment) typed = f.payment.value.trim() !== ''; show(); });
      f.payment.addEventListener('blur', show);
      back.addEventListener('click', (ev) => { ev.preventDefault(); typed = false; show(); });
      form.addEventListener('change', show);
      f.find.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); hits.querySelector('button')?.click(); } }); // Enter picks the first match, it does not send
      const seek = () => {
        const q = f.rival.value.trim().toLowerCase();
        if (rival && f.rival.value !== rival.name) rival = null;
        const found = !q || rival ? [] : people.filter((a) => a.name.toLowerCase().includes(q));
        rhits.innerHTML = found.slice(0, SHOWN).map((a) => { const b = bargainBase(a); return `<button type="button" class="ros-row" role="option" data-actor="${a.id}"><span class="top"><span class="nm">${esc(a.name)}</span><span class="src">COOL ${b.cool} + Trading ${b.trading}${b.rank ? ` + Operator ${b.rank}` : ''}</span><span class="rfx-price">${b.base}</span></span></button>`; }).join('')
          + (found.length > SHOWN ? `<p class="ros-note">${found.length - SHOWN} more: keep typing.</p>` : q && !rival && !found.length ? '<p class="ros-note">Nobody by that name.</p>' : '');
      };
      f.rival.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); rhits.querySelector('button')?.click(); } });
      rhits.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-actor]'); if (!b) return; rival = game.actors.get(b.dataset.actor) ?? null; f.rival.value = rival?.name ?? ''; rhits.innerHTML = '';
        if (rival && !f.name.value.trim()) f.name.value = rival.name; show(); });
      hits.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-uuid]'); if (!b) return; picked = list.find((p) => p.uuid === b.dataset.uuid) ?? null; f.find.value = picked?.name ?? ''; hits.innerHTML = '';
        show(); });
      show();
    },
    ok: { label: 'Send it', class: 'rfx-go', icon: 'fas fa-paper-plane', callback: (_ev, button) => read(button.form) } })
    .then((v) => (v ? postOffer(v) : null));
}
