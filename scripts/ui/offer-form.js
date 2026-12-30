/**
 * ui/offer-form.js — the GM's form for an NPC offer. Filled in once. The payment fills itself in at the market price and
 * follows the item and the amount, until a GM types a price. Below it: what the Fixer would make, also with a won Haggle.
 * Several things (0.25.0): every item picked is a line with its own number; the payment is one amount for all of them.
 */
import { takesItems } from './item-drop.js';
import { setting } from '../foundry/config.js';
import { products, priceTiers } from '../foundry/catalogue.js';
import { offerTargets, offerFigures, postOffer } from '../foundry/offers.js';
import { offerProblems, beyondReach } from '../core/settlement.js';
import { purchaseUnit } from '../core/prices.js';
import { BARGAINERS, saleAfter } from '../core/haggle.js';
import { bargainBase } from '../foundry/haggle.js';
import { deliveryRate } from '../foundry/crew.js';
import { rateFee } from '../core/delivery.js';
import { noLists } from '../foundry/lists.js';
import { LIST_MAX, listTotal, unitsIn } from '../core/requisition.js';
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
  let picked = [], rival = null, typed = false; // what they want: [{ p, qty }], and the actor on the other side when it is not a preset
  const people = everyone(); let box = { hidden: true };
  const read = (form) => { const f = form.elements, num = (n) => (f[n].value.trim() === '' ? NaN : Number(f[n].value)); const [fixerActorId, fixerUserId] = f.fixer.value.split(':'), sender = actorOf(people, f.name.value), own = !!ownStats(form, sender), byActor = !own && f.bargaining.value === 'actor';
    return { fixerActorId, fixerUserId, name: f.name.value.trim(), senderActorId: sender?.id ?? null, own, items: picked.map(({ p, qty }) => ({ uuid: p.uuid, qty })), payment: num('payment'), handoff: f.handoff.value, parts: !!f.parts?.checked && !box.hidden, bonus: num('bonus'), notes: f.notes.value.trim(), bargaining: own || byActor ? 'regular' : f.bargaining.value, opponentRank: !own && !byActor && f.isFixer.checked ? Number(f.rank.value) : 0, opponentActorId: own ? sender.id : byActor ? rival?.id ?? null : null }; };
  const content = `<div class="ros-root ros-pad rfx-form rfx-offer">
    <div class="rfx-two"><label>For<select name="fixer">${targets.map((t) => `<option value="${t.key}">${esc(t.name)} · Operator ${t.rank}${t.shared ? ` · ${esc(t.player)}` : ''}</option>`).join('')}</select></label>
      ${senderField({ label: 'Who is asking', name: 'name', placeholder: 'e.g. Rourke, or pick an actor', list: people, autofocus: true })}</div>
    ${senderBox}
    <div class="rfx-wants" data-wants hidden></div>
    <div class="rfx-find"><label><span data-findlabel>What they want</span><input type="search" name="find" placeholder="Search gear, or drop an item here…" autocomplete="off"></label>
    <div class="rfx-hits" role="listbox" aria-label="Matching gear"></div></div>
    <div class="rfx-two"><label><span><span data-paylabel>Payment for the goods (eb)</span><button type="button" class="ros-mini cyan" data-msrp hidden title="Go back to the market price">Market price</button></span><input type="number" name="payment" min="0" step="1" placeholder="Pick an item first"></label>
      <label>Handoff<select name="handoff"><option value="either">Either: the Fixer chooses</option><option value="collection">They collect</option><option value="delivery">The Fixer delivers</option></select></label></div>
    <label class="rfx-inparts" data-parts hidden title="The Fixer may bring some of it now and the rest later. Each delivery is paid when they get it; the delivery price is asked once."><input type="checkbox" name="parts"> They take it in parts</label>
    <div class="rfx-two"><label data-how>How they bargain<select name="bargaining">${Object.entries(BARGAINERS).map(([k, b]) => `<option value="${k}" ${k === 'regular' ? 'selected' : ''}>${b.label} (${b.base})</option>`).join('')}<option value="actor">Use an actor's sheet…</option></select></label>
    <div class="rfx-isfixer" data-preset><label><input type="checkbox" name="isFixer"> Is a Fixer?</label><label hidden data-rank>Operator rank<select name="rank">${Array.from({ length: 10 }, (_, i) => `<option value="${i + 1}" ${i === 3 ? 'selected' : ''}>${i + 1}</option>`).join('')}</select></label></div></div>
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
        const found = !q ? [] : list.filter((p) => !p.unsupported && !picked.some((x) => x.p.uuid === p.uuid) && Number.isSafeInteger(p.price) && p.name.toLowerCase().includes(q))
          .sort((a, b) => b.name.toLowerCase().startsWith(q) - a.name.toLowerCase().startsWith(q) || a.name.localeCompare(b.name));
        hits.innerHTML = found.slice(0, SHOWN).map((p) => `<button type="button" class="ros-row" role="option" data-uuid="${esc(p.uuid)}"><span class="top"><span class="nm">${esc(p.name)}</span><span class="src">${esc(p.source ?? p.packLabel)}</span><span class="rfx-price">${eb(p.price)}</span></span></button>`).join('')
          + (found.length > SHOWN ? `<p class="ros-note">${found.length - SHOWN} more: keep typing.</p>` : q && !found.length ? '<p class="ros-note">Nothing by that name.</p>' : '');
      };
      box = root.querySelector('[data-parts]') ?? box;
      const back = root.querySelector('[data-msrp]');
      /** The payment follows item and amount until a GM types one. */
      const market = () => (picked.length && picked.every((x) => Number.isSafeInteger(x.qty) && x.qty >= 1) ? listTotal(picked.map((x) => ({ unitPrice: x.p.price, qty: x.qty }))) : null);
      const price = () => { const all = market(); if (!typed) f.payment.value = all ?? ''; back.hidden = !typed || all === null || Number(f.payment.value) === all; };
      const wants = root.querySelector('[data-wants]'), rows = () => { wants.hidden = !picked.length; root.querySelector('[data-findlabel]').textContent = picked.length ? 'Add another item' : 'What they want'; root.querySelector('[data-paylabel]').textContent = picked.length > 1 ? 'Payment for the whole list (eb)' : 'Payment for the goods (eb)';
        wants.innerHTML = `${picked.length > 1 ? '<b>What they want</b>' : ''}${picked.map(({ p, qty }, k) => `<div class="rfx-want"><img src="${esc(p.img ?? '')}" alt="" onerror="this.style.visibility='hidden'"><span><b>${esc(p.name)}</b><small data-each="${k}"></small></span><input type="number" min="1" max="99" step="1" value="${Number.isFinite(qty) ? qty : ''}" data-qty="${k}" aria-label="How many ${esc(p.name)}"><span class="rfx-price" data-sum="${k}"></span><button type="button" class="ros-mini bad" data-off="${k}" aria-label="Take ${esc(p.name)} off">×</button></div>`).join('')}`; };
      const sums = () => { const t = targets.find((x) => x.key === f.fixer.value); for (const [k, { p, qty }] of picked.entries()) { const unit = purchaseUnit(p), cap = beyondReach(p.price, t?.rank ?? 0), him = (t?.name ?? 'the Fixer').split(' ')[0], el = wants.querySelector(`[data-each="${k}"]`); if (!el) continue; el.textContent = `Market price ${eb(p.price)}${unit.size > 1 ? `, a ${unit.label}` : ' each'}${cap === null ? '' : ` · beyond ${him}${/s$/i.test(him) ? "'" : "'s"} reach`}`; el.classList.toggle('rfx-warn', cap !== null); wants.querySelector(`[data-sum="${k}"]`).textContent = Number.isSafeInteger(qty) && qty >= 1 ? eb(p.price * qty) : '?'; } };
      /** The form grows with every item: it moves up, so "Send it" stays on the screen. */
      const fit = () => { const box = root.getBoundingClientRect?.(), over = box ? box.bottom - (globalThis.innerHeight - 8) : 0; if (over > 0 && box.top > 8) dialog.setPosition?.({ top: Math.max(8, box.top - over) }); };
      const show = () => {
        price(); sums(); box.hidden = !(picked.length && picked.every((x) => Number.isSafeInteger(x.qty)) && unitsIn(picked) > 1); const v = read(form), t = targets.find((x) => x.actorId === v.fixerActorId && x.userId === v.fixerUserId), lines = [], miss = [];
        showSender(root, actorOf(people, f.name.value)); const own = v.own && !!ownStats(root, actorOf(people, f.name.value)), byActor = !own && f.bargaining.value === 'actor'; f.bargaining.disabled = own; rbox.hidden = !byActor; root.querySelector('[data-preset]').hidden = byActor || own; root.querySelector('[data-rank]').hidden = !f.isFixer.checked;
        if (!v.name) miss.push('who is asking'); if (!picked.length) miss.push('the item');
        const qtyOk = picked.every(({ qty }) => Number.isSafeInteger(qty) && qty >= 1 && qty <= 99), payOk = Number.isSafeInteger(v.payment) && v.payment >= 0, bonusOk = Number.isSafeInteger(v.bonus) && v.bonus >= 0;
        if (!qtyOk) miss.push('a quantity from 1 to 99'); if (!payOk) miss.push('the payment'); if (!bonusOk) miss.push('the bonus as a whole number'); if (byActor && !rival) miss.push('whose sheet to roll against');
        if (bonusOk && v.bonus > 0 && !v.notes) miss.push('a note saying what earns the bonus');
        let bad = []; const one = picked.length === 1 ? picked[0].p : null, rules = { overrides: setting('overrides'), options: { requireSources: setting('requireSources') } }, him = esc(t.name.split(' ')[0]);
        if (picked.length > 1) {
          bad = picked.flatMap(({ p }) => offerProblems(p, rules).map((x) => `${p.name}: ${x}`)); const no = noLists([t.actorId]); if (no) bad.push(no);
          if (qtyOk) lines.push(`<p><b>${unitsIn(picked)} items, one job.</b> Market price <b>${eb(market())}</b>. ${v.parts ? 'They take it in parts and pay for each delivery.' : 'It is handed over all together, for one payment.'}</p>`);
          const far = picked.filter(({ p }) => beyondReach(p.price, t.rank) !== null); if (far.length) lines.push(`<p class="rfx-warn">${esc(far.map(({ p }) => p.name).join(', '))}: beyond ${him}${/s$/i.test(him) ? "'" : "'s"} reach (${eb(beyondReach(far[0].p.price, t.rank))} an item). You can still ask: it takes one of their own, or a contact who trusts them and has one. ${v.parts ? 'The rest can go ahead of it.' : 'The client gets nothing until all of it is there.'}</p>`);
          if (qtyOk && payOk && !bad.length) { const made = v.payment - market(), won = saleAfter(v.payment, t.rank); lines.push(`<p>At market prices ${him} makes <b class="${made > 0 ? 'good' : 'bad'}">${eb(made)}</b> on the goods.${won > v.payment ? ` If ${him} wins a Haggle with them, they pay <b>${eb(won)}</b>.` : ''}</p>`); }
        }
        if (one) { const qty = picked[0].qty;
          bad = offerProblems(one, rules);
          const unit = purchaseUnit(one);
          if (v.parts) { const no = noLists([t.actorId]); if (no) bad.push(no); else lines.push('<p>They take it in parts and pay for each delivery.</p>'); }
          if (qtyOk) lines.push(`<p>Market price <b>${eb(one.price * qty)}</b>${unit.size > 1 ? ` (sold as a ${unit.label}: ${qty * unit.size} in all)` : ''}.</p>`);
          const cap = bad.length ? null : beyondReach(one.price, t.rank);
          if (cap !== null) lines.push(`<p class="rfx-warn">Beyond ${him}${/s$/i.test(him) ? "'" : "'s"} reach (${eb(cap)} an item). You can still ask, but ${him} can't go looking for it: it takes one of their own, or a contact who trusts them and has one. You can put one on a merchant's shelf.</p>`);
          const figures = (more) => offerFigures({ ...more, unitPrice: one.price, qty: qty, payment: v.payment, handoff: v.handoff, fee: () => rateFee(deliveryRate(game.actors.get(t.actorId)), v.payment) }, tiers);
          if (qtyOk && payOk && bonusOk && !bad.length) for (const x of figures(cap === null ? {} : { source: 'shelf' }))
            lines.push(`<p>${cap === null ? him : `From a contact who trusts them, ${him}`} makes <b class="${x.profit > 0 ? 'good' : 'bad'}">${eb(x.profit)}</b> for ${x.hours} work hours ${HANDOFF_LABEL[x.kind]}${x.fee ? `, with ${eb(x.fee)} for the delivery on top (you can refuse that when they meet)` : ''}${v.bonus > 0 ? `, or ${eb(x.profit + v.bonus)} with the bonus` : ''}.</p>`);
          if (cap !== null && qtyOk && payOk && bonusOk) lines.push(`<p>With one of their own ${him} pays nobody: ${figures({ source: 'own', cost: 0 }).map((x) => `${x.hours} work hours ${HANDOFF_LABEL[x.kind]}`).join(', ')}.</p>`);
          if (qtyOk && payOk && !bad.length) { const won = saleAfter(v.payment, t.rank); if (won > v.payment) lines.push(`<p>If ${esc(t.name.split(' ')[0])} wins a Haggle with them, they pay <b>${eb(won)}</b> for the goods.</p>`); }
        }
        if (bad.length) lines.push(`<p class="bad">${esc(bad.join(' '))}</p>`); else if (miss.length) lines.push(`<p>Still needed: ${miss.join(', ')}.</p>`);
        sum.innerHTML = lines.join(''); if (ok) ok.disabled = !!(miss.length || bad.length); fit();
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
      hits.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-uuid]'); if (!b) return; add(list.find((x) => x.uuid === b.dataset.uuid)); });
      /** `dropped`: he goes on in the item search, for the next one. Esc is for that window then, and not for this form. */
      const add = (p, dropped = false) => { if (p && picked.length < LIST_MAX) picked.push({ p, qty: 1 }); f.find.value = ''; hits.innerHTML = ''; rows(); show(); if (dropped) return; if (picked.length > 1) f.find.focus(); else wants.querySelector('input')?.select(); };
      const cannot = (text) => { hits.innerHTML = `<p class="ros-note">${esc(text)}</p>`; };
      takesItems(form, { list: () => list.filter((p) => Number.isSafeInteger(p.price)), miss: (name) => cannot(`${name} has no price in the catalogue, so nobody can be asked for it.`),
        take: (p) => { if (p.unsupported) cannot(`${p.name}: ${p.unsupported}.`); else if (picked.some((x) => x.p.uuid === p.uuid)) cannot(`${p.name} is on the list already.`); else if (picked.length >= LIST_MAX) cannot(`A list has at most ${LIST_MAX} different things on it.`); else add(p, true); } });
      wants.addEventListener('input', (ev) => { const k = ev.target.dataset.qty; if (k !== undefined) picked[k].qty = ev.target.value.trim() === '' ? NaN : Number(ev.target.value); });
      wants.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-off]'); if (!b) return; picked.splice(Number(b.dataset.off), 1); rows(); show(); });
      show();
    },
    ok: { label: 'Send it', class: 'rfx-go', icon: 'fas fa-paper-plane', callback: (_ev, button) => read(button.form) } })
    .then((v) => (v ? postOffer(v) : null));
}
