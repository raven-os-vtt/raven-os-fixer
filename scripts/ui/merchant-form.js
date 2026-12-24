/** ui/merchant-form.js — the GM's form for one merchant. Everything has a sensible start, so a name is enough. */
import { TRADES, SIZES, MERCHANT_LEVELS } from '../core/merchants.js';
import { saveMerchant } from '../foundry/merchants.js';
const { DialogV2 } = foundry.applications.api;
const esc = (t) => foundry.utils.escapeHTML(String(t ?? ''));
const options = (set, on, text) => Object.entries(set).map(([k, v]) => `<option value="${k}" ${k === on ? 'selected' : ''}>${esc(text(v))}</option>`).join('');

/** Resolves to the saved merchant, or null when it was closed. Throws with a plain reason if it could not be saved. */
export async function merchantForm(m = null) {
  const v = m ?? { name: '', trade: 'weapons', size: 'retailer', level: 'merchant', fixerRank: 0 };
  const data = await DialogV2.prompt({ window: { title: m ? `Edit ${m.name}` : 'Add a merchant', icon: 'fas fa-store' }, classes: ['ros', 'rfx'], position: { width: 460 }, rejectClose: false,
    content: `<div class="ros-root ros-pad rfx-form"><label>Name<input type="text" name="name" maxlength="60" value="${esc(v.name)}" placeholder="e.g. Earl" autocomplete="off" autofocus></label>
      <div class="rfx-two"><label>Trade<select name="trade">${options(TRADES, v.trade, (t) => t.label)}</select></label>
        <label>Shelf<select name="size">${options(SIZES, v.size, (s) => `${s.label} (${s.lines[0]} to ${s.lines[1]} lines)`)}</select></label></div>
      <label>How they bargain<select name="level">${options(MERCHANT_LEVELS, v.level, (l) => `${l.label} (${l.base})`)}</select></label>
      <div class="rfx-isfixer"><label><input type="checkbox" name="isFixer" ${v.fixerRank ? 'checked' : ''}> Is a Fixer?</label><label ${v.fixerRank ? '' : 'hidden'} data-rank>Operator rank<select name="rank">${Array.from({ length: 10 }, (_, i) => `<option value="${i + 1}" ${i + 1 === (v.fixerRank || 4) ? 'selected' : ''}>${i + 1}</option>`).join('')}</select></label></div>
      ${m ? '<p class="ros-note">Another trade or shelf size changes what is on the shelf right away.</p>' : ''}</div>`,
    render: (_ev, dialog) => { const root = dialog.element ?? dialog, box = root.querySelector('input[name="isFixer"]'); box.addEventListener('change', () => { root.querySelector('[data-rank]').hidden = !box.checked; }); },
    ok: { label: m ? 'Save' : 'Add merchant', class: 'rfx-go', callback: (_ev, button) => { const f = button.form.elements; return { name: f.name.value.trim(), trade: f.trade.value, size: f.size.value, level: f.level.value, fixerRank: f.isFixer.checked ? Number(f.rank.value) : 0 }; } } });
  return data ? saveMerchant({ ...(m ? { id: m.id } : {}), ...data }) : null;
}
