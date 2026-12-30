/**
 * foundry/store.js — where orders live.
 *
 * Each player has one "outbox": a JournalEntry only they (and GMs) can write. Each thing a player authorizes
 * is one page in their own outbox. The executor writes to a GM-only ledger journal. An order is the replay of
 * its pages (core/orders.js). Why this shape (tested on Foundry 13.351, see docs/FIXER_DESIGN.md):
 *   - a player can add pages to a journal they own with no GM connected, and they persist;
 *   - a player cannot create journals, write another player's journal, or write world settings;
 *   - the server stamps who last wrote a page and when, and refuses a second page with the same id,
 *     so authorship can be checked and a double click or a second GM tab cannot record anything twice.
 * Privacy: these journals have permission None for everyone else and never appear in their UI, which is the
 * same protection Foundry gives another player's character sheet. Private GM notes are kept the same way. Foundry sends every world document to every
 * client, so this is not secrecy against someone reading data from the browser console.
 */
import { MOD, warn } from './config.js';
import { eventId, outboxId, stableId, LEDGER_ID, FOLDER_ID } from '../core/ids.js';
import { foldAll, canSee, forPlayer } from '../core/orders.js';
import { withAll } from '../core/requisition.js';

const isDup = (e) => /already exists/i.test(e?.message ?? '');
/**
 * The server's clock, as far as this client can tell. Records are dated by the server, so "how long ago" has to be
 * measured against the server's clock, not this computer's. The difference is learned from the server's own stamp on
 * each record this client writes. (Foundry's game.time.serverTime is not a wall clock.)
 */
let skew = 0, clockKnown = false; // nothing written yet: the server's clock is a guess
const learn = (doc) => { const t = doc?._stats?.createdTime; if (Number.isFinite(t)) { skew = t - Date.now(); clockKnown = true; } return doc; };
export const serverNow = () => Date.now() + skew;
/**
 * GM: make sure the server's clock is known before judging whether another client has gone quiet. A client that has not
 * written anything yet would go by its own computer's clock, and one that runs fast would take a living settlement for a
 * dead one. One small write to the ledger per session. Returns false if it could not be learned (then nobody is relieved).
 */
export async function learnClock() {
  if (clockKnown) return true;
  try { await ledger().update({ [`flags.${MOD}.clock`]: SESSION }); const t = ledger()?._stats?.modifiedTime; if (Number.isFinite(t)) { skew = t - Date.now(); clockKnown = true; } } catch { /* next time */ }
  return clockKnown;
}
const SESSION = foundry.utils.randomID();
export const outboxOf = (userId) => game.journal.get(outboxId(userId));
export const ledger = () => game.journal.get(LEDGER_ID);
export const myRecord = () => (game.user.isGM ? ledger() : outboxOf(game.user.id));
export const isOurs = (journal) => !!journal?.flags?.[MOD]?.record;

/** GM: make sure the folder, the ledger and every player's outbox exist. Safe to run from several GM tabs. */
export async function provision() {
  if (!game.user.isGM) return { created: 0 };
  let created = 0;
  const make = async (cls, data) => { try { await cls.create(data, { keepId: true }); created++; } catch (e) { if (!isDup(e)) throw e; } };
  if (!game.folders.get(FOLDER_ID)) await make(Folder, { _id: FOLDER_ID, name: 'RAVEN//OS Fixer records', type: 'JournalEntry', color: '#3f141b', flags: { [MOD]: { record: 'folder' } } });
  if (!ledger()) await make(JournalEntry, { _id: LEDGER_ID, name: 'Fixer · GM ledger', folder: FOLDER_ID, ownership: { default: 0 }, flags: { [MOD]: { record: 'ledger' } } });
  for (const user of game.users.filter((u) => !u.isGM)) {
    const box = outboxOf(user.id);
    if (!box) await make(JournalEntry, { _id: outboxId(user.id), name: `Fixer · ${user.name}`, folder: FOLDER_ID, ownership: { default: 0, [user.id]: 3 }, flags: { [MOD]: { record: 'outbox', userId: user.id } } });
    else if (box.ownership?.[user.id] !== 3 || (box.ownership?.default ?? 0) !== 0) await box.update({ ownership: { default: 0, [user.id]: 3 } });
  }
  return { created };
}

/** Write one record. Returns true if written, false if that exact record already existed (double click, second tab). */
/** Executor only: set or clear the one "why is this waiting" note of an order. It is informational and may be rewritten. */
export async function setWait(orderId, wait) {
  const page = ledger()?.pages.get(eventId(orderId, 'wait', 0));
  if (!wait) { if (page) await page.delete(); return; }
  const evt = { v: 1, type: 'wait', orderId, rev: 0, kind: wait.kind, reason: wait.reason, private: wait.private ?? null };
  const same = (cur) => cur?.kind === evt.kind && cur?.reason === evt.reason && JSON.stringify(cur?.private ?? null) === JSON.stringify(evt.private);
  if (page) { if (!same(page.flags?.[MOD]?.evt)) await page.update({ [`flags.${MOD}.evt`]: evt, 'text.content': `<p>${foundry.utils.escapeHTML(wait.reason)}</p>` }); return; }
  try { await JournalEntryPage.create({ _id: eventId(orderId, 'wait', 0), name: `wait · ${orderId}`, type: 'text', text: { content: `<p>${foundry.utils.escapeHTML(wait.reason)}</p>` }, flags: { [MOD]: { evt } } }, { parent: ledger(), keepId: true }); }
  catch (e) { if (!isDup(e)) throw e; }
}

/**
 * The till: one live settlement at a time in the whole world, whichever GM client runs it. Wallets and downtime
 * have no atomic "subtract", so two settlements that read the same balance at the same moment could both spend it.
 * Holding the till from the last check to the last write rules that out. It is a ledger page with a fixed id
 * (the server accepts one); a client that dies holding it is relieved after `staleMs`.
 */
const TILL_ID = stableId('till', 'live');
const tillPage = () => ledger()?.pages.get(TILL_ID);
export const tillMine = () => tillPage()?.flags?.[MOD]?.till?.session === SESSION;
export async function acquireTill(orderId, staleMs = 30000) {
  const page = tillPage();
  if (page) {
    if (page.flags?.[MOD]?.till?.session === SESSION) return true;
    if (!(await learnClock()) || serverNow() - (page._stats?.modifiedTime ?? 0) < staleMs) return false; // still alive, or we cannot tell
    try { await page.delete(); } catch { /* someone else relieved it first */ }
  }
  try { learn(await JournalEntryPage.create({ _id: TILL_ID, name: 'till', type: 'text', text: { content: `<p>Settling ${foundry.utils.escapeHTML(orderId)}</p>` }, flags: { [MOD]: { till: { session: SESSION, orderId, by: game.user.id } } } }, { parent: ledger(), keepId: true })); return true; }
  catch (e) { if (isDup(e)) return false; throw e; }
}
/**
 * "Do I still hold the till, as the server sees it?" Touching the page makes the server answer after everything it did
 * before, so a client that stalled hears that it was relieved before it writes anything. It also keeps a slow but living
 * settlement from being taken for a dead one. (A write that is already on its way cannot be called back.)
 */
let beat = 0;
export async function holdTill() {
  if (!tillMine()) return false;
  try { await tillPage().update({ [`flags.${MOD}.till.beat`]: ++beat }); } catch { return false; } // the page is gone: someone relieved us
  return tillMine();
}
export async function releaseTill() {
  const page = tillPage();
  if (page?.flags?.[MOD]?.till?.session === SESSION) { try { await page.delete(); } catch { /* already gone */ } }
}

/**
 * A player's click that can come a moment too late (the GM just changed the price) and then has to be possible again: written under
 * the first free number. The replay (core/orders.js) takes the first one that fits the order as it was at that time.
 */
export async function appendNext(type, orderId, payload = {}, summary = '') {
  const box = outboxOf(game.user.id); let n = 0; while (box?.pages.get(eventId(orderId, type, n))) n++;
  return append(type, orderId, payload, n, summary);
}
export async function append(type, orderId, payload = {}, rev = 0, summary = '') {
  const parent = myRecord();
  if (!parent) throw new Error('Your Fixer record has not been set up yet. It is created the next time a GM is connected.');
  const evt = { v: 1, type, orderId, rev, ...payload };
  // Already there: the answer is no. Asking the server would say the same, but Foundry shows its refusal as a red error.
  // (When two clients ask in the same moment the server still decides, and the slower one still sees that message.)
  if (parent.pages.get(eventId(orderId, type, rev))) return false;
  try {
    learn(await JournalEntryPage.create({ _id: eventId(orderId, type, rev), name: `${type} · ${orderId}`, type: 'text', text: { content: `<p>${foundry.utils.escapeHTML(summary || type)}</p>` }, flags: { [MOD]: { evt } } }, { parent, keepId: true }));
    return true;
  } catch (e) { if (isDup(e)) return false; throw e; }
}

/** Every record in the world, with the server's stamps. Role comes from which journal a page sits in. */
export function allEvents() {
  const out = [];
  for (const journal of game.journal) {
    const rec = journal.flags?.[MOD];
    if (rec?.record !== 'outbox' && rec?.record !== 'ledger') continue;
    const isLedger = rec.record === 'ledger';
    if (isLedger ? journal.id !== LEDGER_ID : journal.id !== outboxId(rec.userId)) continue; // a look-alike journal is not a record
    for (const page of journal.pages) {
      const evt = page.flags?.[MOD]?.evt;
      if (!evt?.orderId || !evt.type) continue;
      const st = page._stats ?? {};
      const author = st.lastModifiedBy ?? null;
      const authorUser = game.users.get(author);
      // In an outbox only its owner's own writes count; in the ledger only a GM's. Anything else reads as "edited".
      const rightful = isLedger ? !!authorUser?.isGM : author === rec.userId;
      const note = isLedger && evt.type === 'wait'; // a rewritable note: dated by its last change, never "edited"
      const untouched = (note || st.createdTime === st.modifiedTime) && page.id === eventId(evt.orderId, evt.type, evt.rev ?? 0);
      const role = isLedger ? 'executor' : (['request', 'listrequest', 'splitrequest', 'inparts', 'accept', 'decline', 'cancel', 'receive'].includes(evt.type) || (evt.type === 'cut' && evt.side === 'customer') ? 'customer' : 'fixer');
      out.push({ ...evt, role, author: isLedger ? author : rec.userId, time: (note ? st.modifiedTime : st.createdTime) ?? 0, edited: !(rightful && untouched), pageId: page.id });
    }
  }
  return out;
}
export const allOrders = () => foldAll(allEvents());
/** One order by its id, also a purchase of a list (its id is made of the list's own: core/requisition.js). */
export const findOrder = (id, orders = allOrders()) => withAll(orders).find((o) => o.id === id);
/** GMs get the orders as they are. A player gets only the orders they are part of, without the GM's side (core/orders.js, forPlayer). */
export const visibleOrders = () => allOrders().filter((o) => canSee(o, game.user.id, game.user.isGM)).map((o) => (game.user.isGM ? o : forPlayer(o, game.user.id)));
/** Private GM notes of one order. For GMs only; never part of an order, a receipt or a player's window. */
export const gmNotes = (orderId) => (game.user.isGM ? allEvents().filter((e) => e.type === 'gmnote' && e.orderId === orderId && e.role === 'executor')
  .sort((a, b) => a.time - b.time).map((e) => ({ text: String(e.note ?? ''), by: e.author, at: e.time })) : []);
export const hasRecord = () => !!myRecord();

/* ---- finished orders this user has put out of sight ----
 * Only a list of ids on their own user. The records stay: shelves, hours and refunds are worked out from them. */
export const clearedIds = () => new Set(game.user.flags?.[MOD]?.cleared ?? []);
export async function clearOrders(ids) {
  const known = new Set(allOrders().map((o) => o.id)), all = [...new Set([...clearedIds(), ...ids])].filter((id) => known.has(id));
  await game.user.update({ [`flags.${MOD}.cleared`]: all });
}
export const showCleared = (ids) => { const back = new Set(ids), left = [...clearedIds()].filter((id) => !back.has(id)); return game.user.update({ [`flags.${MOD}.cleared`]: left }); };
