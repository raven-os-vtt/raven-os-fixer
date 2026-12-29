/**
 * foundry/merchants.js — merchants and contacts in this world. The rules are in core/merchants.js.
 * Stored: the GM's merchant list (a world setting, only once a GM changes something) and the contact records (the Fixer's own
 * outbox, and the GM ledger). Not stored: shelves, what was sold, who was asked this week. The campaign date is only ever read.
 */
import { MOD, setting } from './config.js';
import { products } from './catalogue.js';
import { append, allEvents, allOrders, ledger, outboxOf } from './store.js';
import { fixerCandidates, identity } from './crew.js';
import { eventId } from '../core/ids.js';
import { linesOf } from '../core/requisition.js';
import { onPhones, tellGrant, trusts } from './people.js';
import { STARTERS, readMerchant, readStock, stockable, STOCK_MAX, shelfOf, weekOf, contactsFrom, contactId, contactRev, knows, pendingOf } from '../core/merchants.js';

/** The merchants of this world: the GM's list, or the ten the module comes with. */
export function merchants() {
  const own = setting('merchants')?.list;
  return Array.isArray(own) ? own.map(readMerchant).filter(Boolean) : STARTERS.map((m) => ({ ...m }));
}
export const merchantById = (id) => merchants().find((m) => m.id === id) ?? null;
export const campaignWeek = () => weekOf(game.time?.worldTime);

let shelves = { list: null, rules: '', by: new Map() };
/** What one merchant has in one campaign week, before anything is sold. */
export async function shelf(merchant, week = campaignWeek()) {
  const list = await products(), overrides = setting('overrides') ?? [], rules = JSON.stringify(overrides);
  if (shelves.list !== list || shelves.rules !== rules) shelves = { list, rules, by: new Map() };
  const key = JSON.stringify([merchant.id, merchant.trade, merchant.size, week, merchant.stock ?? []]);
  if (!shelves.by.has(key)) shelves.by.set(key, shelfOf(merchant, week, list, { overrides }));
  return shelves.by.get(key);
}
/** Who knows whom by the records of this module alone. */
export const recorded = () => contactsFrom(allEvents());
/** Who knows whom. Where merchants are in the shared Contacts, those have the last word (people.js). */
export const contacts = () => onPhones(recorded());
/** What settlement needs to know about the source of one order. undefined for an ordinary search. */
export async function marketFor(order) {
  const s = order.source; if (!s || s.kind === 'open' || s.kind === 'own') return undefined;
  const merchant = merchantById(s.merchantId), c = contacts().find((x) => x.actorId === order.fixerActorId && x.merchantId === s.merchantId);
  return { merchant, known: knows(c, order.live), trusted: trusts(order.fixerActorId, s.merchantId), shelf: merchant && linesOf(order).some((l) => l.source?.kind === 'shelf') ? await shelf(merchant, s.week) : [], orders: allOrders() };
}

/* ---- the Fixer goes looking ---- */

/** Merchants of a trade this Fixer could still get to know. */
export function strangers(actorId, trade, live, all = contacts()) {
  const mine = all.filter((c) => c.actorId === actorId && (knows(c, live) || c.wants.some((w) => w.live === live))).map((c) => c.merchantId);
  return merchants().filter((m) => m.trade === trade && !m.retired && !mine.includes(m.id));
}
/** Record that this Fixer goes looking in a trade. Who he finds is drawn here; the executor charges the hours and makes it a contact. */
export async function lookFor(actorId, trade, live) {
  if (!identity(game.user.id, actorId).ok) throw new Error('You can\'t trade as that character.');
  const open = strangers(actorId, trade, live); if (!open.length) throw new Error('There is nobody new to find in that trade.');
  const m = open[Math.floor(Math.random() * open.length)];
  if (!(await append('contact', contactId(actorId, m.id), { fixerActorId: actorId, merchantId: m.id, live }, contactRev(live), `Looks for a contact: ${m.name}.`))) throw new Error('You are already working on that contact.');
  return m;
}
/** Stop looking, while the hours have not been spent. */
export async function callOff(id, live) {
  if (!pendingOf(contacts()).some((p) => p.id === id && p.live === live && p.userId === game.user.id)) throw new Error('That is settled already. Nothing was changed.');
  const p = pendingOf(contacts()).find((x) => x.id === id && x.live === live); if (live && p?.eta) throw new Error('You have put in the hours already. They want to meet: wait for it, or ask your GM.');
  await outboxOf(game.user.id)?.pages.get(eventId(id, 'contact', contactRev(live)))?.delete();
}
/** GM: forget the dates of a search, also those left behind by one the Fixer called off himself. */
export async function clearDates(p) {
  gm();
  for (let n = 0, page; (page = ledger()?.pages.get(eventId(p.id, 'eta', 2 * n + contactRev(p.live)))); n++) await page.delete();
}
/** GM: end a search. The Fixer's record and the dates that went with it are taken away, so that merchant can be found again. */
export async function dropSearch(p) {
  gm();
  await clearDates(p);
  await outboxOf(p.userId)?.pages.get(eventId(p.id, 'contact', contactRev(p.live)))?.delete();
}

/* ---- the GM's side ---- */

const gm = () => { if (!game.user.isGM) throw new Error('Only a GM can change this.'); };
/** GM: these two know each other. No hours. `on: false` takes such a grant back (a contact the Fixer worked for stays). */
export async function grantContact(actorId, merchantId, on = true) {
  gm();
  const m = merchantById(merchantId), who = game.actors.get(actorId), id = contactId(actorId, merchantId);
  if (!m) throw new Error('That merchant no longer exists.');
  if (!on) { await ungrant(actorId, merchantId); await tellGrant(actorId, merchantId, false); return; }
  if (!fixerCandidates().some((f) => f.actorId === actorId)) throw new Error('Only a Fixer can have contacts.');
  await append('grant', id, { fixerActorId: actorId, merchantId, by: game.user.id }, 0, `${who.name} knows ${m.name} (granted by ${game.user.name}).`);
  await tellGrant(actorId, merchantId, true);
}
/** Take only the record of a grant away. */
export async function ungrant(actorId, merchantId) { gm(); await ledger()?.pages.get(eventId(contactId(actorId, merchantId), 'grant', 0))?.delete(); }
const store = (list) => game.settings.set(MOD, 'merchants', { v: 1, list });
/** GM: add a merchant (no id) or change one. Merchants are retired, never deleted, so a contact someone worked for keeps working. */
export async function saveMerchant(data) {
  gm();
  const list = merchants(), at = list.findIndex((m) => m.id === data.id);
  if (data.id && at < 0) throw new Error('That merchant no longer exists.');
  const m = readMerchant({ ...(at >= 0 ? list[at] : { id: foundry.utils.randomID(16) }), ...data, id: at >= 0 ? data.id : foundry.utils.randomID(16) });
  if (!m) throw new Error('A merchant needs a name and a trade.');
  if (list.some((x) => x.id !== m.id && x.name.toLowerCase() === m.name.toLowerCase())) throw new Error(`There already is a merchant called ${m.name}.`);
  if (at >= 0) list[at] = m; else list.push(m);
  await store(list); return m;
}
/** GM: how many of one item this merchant has each week. 0 takes it off the shelf; null goes back to what the week brings. */
export async function setStock(merchantId, uuid, qty) {
  gm();
  const m = merchantById(merchantId); if (!m) throw new Error('That merchant no longer exists.');
  const rest = (m.stock ?? []).filter((l) => l.uuid !== uuid);
  if (qty !== null) {
    if (!Number.isSafeInteger(qty) || qty < 0 || qty > 99) throw new Error('0 to 99 of one item.');
    if (rest.length >= STOCK_MAX) throw new Error(`That is ${STOCK_MAX} changes for one merchant already. Take one back first.`);
    rest.push({ uuid, qty });
  }
  return saveMerchant({ id: m.id, stock: readStock(rest) });
}
/** GM: the shelf as it would be without any changes by hand. */
export const resetStock = (merchantId) => saveMerchant({ id: merchantId, stock: [] });
/** What a GM can put on this merchant's shelf: everything of the trade with a sound price and no rule against it, whatever it costs. */
export async function stockChoices(merchant) { const rules = setting('overrides') ?? []; return (await products()).filter((p) => stockable(p, merchant.trade, rules)); }
