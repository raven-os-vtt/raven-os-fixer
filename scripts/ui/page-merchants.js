/**
 * ui/page-merchants.js — merchants: a contact's shelf for a Fixer, all of them for a GM.
 */
import { liveAllowed } from '../foundry/config.js';
import { cached } from '../foundry/catalogue.js';
import { fixerCandidates } from '../foundry/crew.js';
import { purchaseUnit } from '../core/prices.js';
import { merchantById, grantContact, saveMerchant, setStock, resetStock, stockChoices } from '../foundry/merchants.js';
import { TRADES, SIZES, bargains, levelLabel, knows, settled, leftOf, askedThisWeek, helloOf } from '../core/merchants.js';
import { operatorCap } from '../core/reach.js';
import { book } from '../foundry/people.js';
import { merchantForm } from './merchant-form.js';
import { eb } from './common.js';

/** What the page shows. Part of the window (app.js): `this` is the window. */
export const merchantView = {
  _shelfLines(m, rank = null) {
    const M = this.market, KIND = { staple: 'always', weekly: 'this week', rare: 'rare', gm: 'always' };
    return (M.shelves.get(m.id) ?? []).map((l) => { const left = leftOf(l, m.id, M.week, M.orders), pack = l.type === 'ammo' ? purchaseUnit(cached().find((p) => p.uuid === l.uuid) ?? l) : { size: 1 };
      return { uuid: l.uuid, id: m.id, qty: l.qty, less: Math.max(0, l.qty - 1), more: Math.min(99, l.qty + 1), sum: `${left} of ${l.qty}`, byGM: !!l.byGM, name: l.name, price: eb(l.price), left: left ? `${left} left${pack.size > 1 ? ` (${pack.label})` : ''}` : 'sold out', sold: !left, kind: KIND[l.kind], rare: l.kind === 'rare', far: rank !== null && l.price > operatorCap(rank) }; })
      .sort((a, b) => b.rare - a.rare || a.name.localeCompare(b.name));
  },
  /** One Fixer character's contacts: whom he knows and what they have, whom he is still working on, and where he could look. */
  _shelfPage(fixerChars) {
    const M = this.market, m = M.list.find((x) => x.id === this.shelfOf), f = m && fixerChars.find((x) => knows(M.contacts.find((c) => c.actorId === x.actorId && c.merchantId === m.id), liveAllowed([x.actorId]))); if (!f) return [];
    return [{ id: m.id, name: m.name, trade: TRADES[m.trade].label, who: levelLabel(m), hello: helloOf(m), asked: askedThisWeek(f.actorId, m.id, M.week, M.orders), open: true, lines: this._shelfLines(m, f.rank) }];
  },
  async _merchantsView() {
    const M = this.market, fixers = fixerCandidates();
    const rows = M.list.map((m) => ({ ...m, tradeId: m.trade, key: [m.name, TRADES[m.trade].label, levelLabel(m), ...(M.shelves.get(m.id) ?? []).map((l) => l.name)].join(' ').toLowerCase(), changed: (m.stock ?? []).length, off: (m.stock ?? []).filter((l) => !l.qty).map((l) => ({ id: m.id, uuid: l.uuid, name: cached().find((p) => p.uuid === l.uuid)?.name ?? 'an item that is gone' })), stocking: this.stocking === m.id, trade: TRADES[m.trade].label, size: SIZES[m.size].label, who: levelLabel(m), number: bargains(m), open: this.unfolded.has(m.id) || this.stocking === m.id, lines: this._shelfLines(m),
      fixers: fixers.map((f) => { const c = M.contacts.find((x) => x.actorId === f.actorId && x.merchantId === m.id); return { actorId: f.actorId, name: f.name, whose: `${f.name.split(' ')[0]}${/s$/i.test(f.name.split(' ')[0]) ? '’' : '’s'}`, granted: !!c?.granted && c.book !== false, worked: knows(c, true) && !c.granted, calls: !!c?.rings, looking: !!c && !settled(c, true) && !knows(c, true) && c.wants.some((w) => w.live) }; }) }))
      .sort((a, b) => a.retired - b.retired);
    for (const r of rows) r.known = r.fixers.filter((f) => f.granted || f.worked).map((f) => f.actorId).join(' ');
    const m = rows.find((r) => r.stocking);
    return { merchants: rows, phone: !!book(), find: this.find, trades: Object.entries(TRADES).map(([id, t]) => ({ id, label: t.label, sel: this.find.trade === id })), anyRetired: rows.some((r) => r.retired), allOpen: rows.every((r) => r.open),
      knowers: fixers.map((f) => ({ id: f.actorId, name: f.name, sel: this.find.who === f.actorId })), nobody: this.find.who === 'none',
      choices: m ? (await stockChoices(M.list.find((x) => x.id === m.id))).filter((p) => !m.lines.some((l) => l.uuid === p.uuid)).sort((a, b) => a.name.localeCompare(b.name)).map((p) => ({ uuid: p.uuid, text: `${p.name} (${eb(p.price)})` })) : null };
  },
};
/** What its buttons do. `this` is the window. */
export const merchantDoes = {
  /* ---- a merchant's shelf by hand (GM) ---- */
  async stock(ev, el) {
    const { id, uuid, to } = el.dataset; if (!uuid) { this.stocking = this.stocking === id ? null : id; if (!this.stocking) this.unfolded.delete(id); return this._say(''); }
    if (this.busy) return; this.busy = true;
    try { await setStock(id, uuid, to === 'usual' ? null : Number(to)); this.status = Number(to) === 0 ? 'Taken off the shelf, until you put it back.' : 'Changed. They restock to this every week, until you change it back.'; } catch (e) { this.status = e.message; } finally { this.busy = false; this.render(); }
  },
  async stockAdd(ev, el) {
    const box = el.closest('.rfx-restock'), field = box?.querySelector('[name="item"]'), text = field?.value.trim(), qty = Number(box?.querySelector('[name="qty"]').value), m = merchantById(el.dataset.id); if (!m) return this._say('That merchant no longer exists.');
    const all = await stockChoices(m), low = text.toLowerCase(), dropped = field.dataset.text === text ? all.find((p) => p.uuid === field.dataset.uuid) : null, named = dropped ? [dropped] : all.filter((p) => `${p.name} (${eb(p.price)})`.toLowerCase() === low || p.name.toLowerCase() === low);
    if (!text || !named.length) return this._say(text ? `Nothing called "${text}" that ${m.name} could sell. Pick one from the list.` : 'Type what to put on the shelf.');
    if (!Number.isSafeInteger(qty) || qty < 1 || qty > 99) return this._say('1 to 99 of one item.');
    try { await setStock(m.id, named[0].uuid, qty); this._say(`${m.name} now has ${qty} × ${named[0].name}. They restock to that every week.`); } catch (e) { this._say(e.message); }
  },
  async stockReset(ev, el) { try { const m = await resetStock(el.dataset.id); this._say(`${m.name} is back to the usual shelf.`); } catch (e) { this._say(e.message); } },
  /* ---- merchants and contacts ---- */
  async merchantEdit(ev, el) {
    if (!game.user.isGM || this.busy) return;
    try { const m = await merchantForm(el.dataset.id ? merchantById(el.dataset.id) : null); if (m) this._say(`${m.name} is saved.`); } catch (e) { this._say(e.message); }
  },
  async merchantRetire(ev, el) {
    const m = merchantById(el.dataset.id); if (!m) return this._say('That merchant no longer exists.');
    try { await saveMerchant({ id: m.id, retired: !m.retired }); this._say(m.retired ? `${m.name} can be found again.` : `${m.name} is retired: nobody new can find them. Whoever knows them still does.`); } catch (e) { this._say(e.message); }
  },
  async grant(ev, el) {
    const on = el.dataset.on === 'true', m = merchantById(el.dataset.id), who = game.actors.get(el.dataset.actor)?.name;
    try { await grantContact(el.dataset.actor, el.dataset.id, on); this._say(on ? `${who} now knows ${m.name}. No hours were spent.` : `${who} no longer knows ${m.name}.`); } catch (e) { this._say(e.message); }
  },
};
