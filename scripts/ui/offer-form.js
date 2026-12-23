/**
 * ui/offer-form.js — the GM's form for an NPC offer. Filled in once. It shows the market price and what the Fixer would
 * make beside the payment, because an offer at market price leaves the Fixer nothing for the work.
 */
import { setting } from '../foundry/config.js';
import { products, priceTiers } from '../foundry/catalogue.js';
import { offerTargets, offerFigures, postOffer } from '../foundry/offers.js';
import { offerProblems } from '../core/settlement.js';
import { purchaseUnit } from '../core/prices.js';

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
  let picked = null;
  const read = (form) => { const f = form.elements, num = (n) => (f[n].value.trim() === '' ? NaN : Number(f[n].value)); const [fixerActorId, fixerUserId] = f.fixer.value.split(':');
    return { fixerActorId, fixerUserId, name: f.name.value.trim(), uuid: picked?.uuid ?? null, qty: num('qty'), payment: num('payment'), handoff: f.handoff.value, bonus: f.handoff.value === 'collection' ? 0 : num('bonus'), notes: f.notes.value.trim() }; };
  const content = `<div class="ros-root ros-pad rfx-form rfx-offer">
    <div class="rfx-two"><label>For<select name="fixer">${targets.map((t) => `<option value="${t.key}">${esc(t.name)} · Operator ${t.rank}${t.shared ? ` · ${esc(t.player)}` : ''}</option>`).join('')}</select></label>
      <label>Who is asking<input type="text" name="name" maxlength="80" placeholder="e.g. Rourke" autocomplete="off" autofocus></label></div>
    <div class="rfx-find"><label>What they want<input type="search" name="find" placeholder="Search gear…" autocomplete="off"></label>
    <div class="rfx-hits" role="listbox" aria-label="Matching gear"></div></div>
    <div class="rfx-two"><label>How many<input type="number" name="qty" min="1" max="99" step="1" value="1"></label>
      <label>Payment for the goods (eb)<input type="number" name="payment" min="0" step="1"></label></div>
    <div class="rfx-two"><label>Handoff<select name="handoff"><option value="either">Either: the Fixer chooses</option><option value="collection">They collect</option><option value="delivery">The Fixer delivers</option></select></label>
      <label>Delivery bonus (eb, paid once)<input type="number" name="bonus" min="0" step="1" value="0"></label></div>
    <label>Special notes (the Fixer reads these)<textarea name="notes" rows="2" maxlength="600" placeholder="e.g. My people can collect at the Haiku. If you deliver, use the south gate."></textarea></label>
    <div class="rfx-sum" role="status"></div></div>`;
  return DialogV2.prompt({ window: { title: 'New NPC offer', icon: 'fas fa-handshake' }, classes: ['ros', 'rfx'], position: { width: 560 }, rejectClose: false, content,
    render: (_ev, dialog) => {
      const root = dialog.element ?? dialog, form = root.querySelector('form') ?? root.closest('form'), f = form.elements;
      const hits = root.querySelector('.rfx-hits'), sum = root.querySelector('.rfx-sum'), ok = root.querySelector('button[data-action="ok"]');
      const search = () => {
        const q = f.find.value.trim().toLowerCase();
        if (picked && f.find.value !== picked.name) picked = null;
        const found = !q || picked ? [] : list.filter((p) => !p.unsupported && Number.isSafeInteger(p.price) && p.name.toLowerCase().includes(q))
          .sort((a, b) => b.name.toLowerCase().startsWith(q) - a.name.toLowerCase().startsWith(q) || a.name.localeCompare(b.name));
        hits.innerHTML = found.slice(0, SHOWN).map((p) => `<button type="button" class="ros-row" role="option" data-uuid="${esc(p.uuid)}"><span class="top"><span class="nm">${esc(p.name)}</span><span class="src">${esc(p.source ?? p.packLabel)}</span><span class="rfx-price">${eb(p.price)}</span></span></button>`).join('')
          + (found.length > SHOWN ? `<p class="ros-note">${found.length - SHOWN} more: keep typing.</p>` : q && !picked && !found.length ? '<p class="ros-note">Nothing by that name.</p>' : '');
      };
      const show = () => {
        const v = read(form), t = targets.find((x) => x.actorId === v.fixerActorId && x.userId === v.fixerUserId), lines = [], miss = [];
        f.bonus.disabled = v.handoff === 'collection';
        if (!v.name) miss.push('who is asking'); if (!picked) miss.push('the item');
        const qtyOk = Number.isSafeInteger(v.qty) && v.qty >= 1 && v.qty <= 99, payOk = Number.isSafeInteger(v.payment) && v.payment >= 0, bonusOk = Number.isSafeInteger(v.bonus) && v.bonus >= 0;
        if (!qtyOk) miss.push('a quantity from 1 to 99'); if (!payOk) miss.push('the payment'); if (!bonusOk) miss.push('the bonus as a whole number');
        let bad = [];
        if (picked) {
          bad = offerProblems(picked, t.rank, { overrides: setting('overrides'), options: { requireSources: setting('requireSources') } });
          const unit = purchaseUnit(picked);
          if (qtyOk) lines.push(`<p>Market price <b>${eb(picked.price * v.qty)}</b>${unit.size > 1 ? ` (sold as a ${unit.label}: ${v.qty * unit.size} in all)` : ''}.</p>`);
          if (qtyOk && payOk && bonusOk && !bad.length) for (const x of offerFigures({ unitPrice: picked.price, ...v }, tiers))
            lines.push(`<p>${esc(t.name.split(' ')[0])} makes <b class="${x.profit > 0 ? 'good' : 'bad'}">${eb(x.profit)}</b> for ${x.hours} work hours ${HANDOFF_LABEL[x.kind]}.</p>`);
        }
        if (bad.length) lines.push(`<p class="bad">${esc(bad.join(' '))}</p>`); else if (miss.length) lines.push(`<p>Still needed: ${miss.join(', ')}.</p>`);
        sum.innerHTML = lines.join(''); if (ok) ok.disabled = !!(miss.length || bad.length);
      };
      form.addEventListener('input', (ev) => { if (ev.target === f.find) search(); show(); });
      form.addEventListener('change', show);
      f.find.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); hits.querySelector('button')?.click(); } }); // Enter picks the first match, it does not send
      hits.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-uuid]'); if (!b) return; picked = list.find((p) => p.uuid === b.dataset.uuid) ?? null; f.find.value = picked?.name ?? ''; hits.innerHTML = '';
        if (picked && !f.payment.value) f.payment.focus(); show(); });
      show();
    },
    ok: { label: 'Post offer', class: 'rfx-go', icon: 'fas fa-paper-plane', callback: (_ev, button) => read(button.form) } })
    .then((v) => (v ? postOffer(v) : null));
}
