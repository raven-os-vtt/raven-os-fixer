/**
 * core/merchants.js (pure). Merchants, what is on their shelves this week, and who knows them.
 *
 * A merchant is one profile: a name, a trade, a size and a bargaining level. A contact is a separate thing: this Fixer
 * CHARACTER knows that merchant. Only a contact can buy from the shelf or ask the merchant to ask around.
 *
 * The shelf is worked out, never stored: from the merchant, the campaign week and the catalogue. So nothing has to run
 * when a week passes, and a date that jumps ahead or back has nothing to replay. Staples are the same every week; the
 * other lines change with it. Every client works out the same shelf.
 *
 * What was sold is not stored either: it is counted from the orders (ordersHold), under the till when it matters. A
 * refunded or cancelled order simply stops counting, so its goods are back.
 */
import { pick01, stableId } from './ids.js';
import { categoryOf, reviewFlags } from './prices.js';
import { resolveOverride } from './overrides.js';
import { STATE } from './orders.js';
import { askSaves } from './hours.js';
import { dealOf, extraLine } from './haggle.js';
import { linesOf, withBuys, isList } from './requisition.js';

export const WEEK_SECONDS = 7 * 24 * 60 * 60;
export const weekOf = (worldTime) => Math.floor((Number(worldTime) || 0) / WEEK_SECONDS);

export const TRADES = Object.freeze({
  weapons: { label: 'Weapons and ammo', types: ['weapon', 'ammo'], upgrades: 'weapon' },
  armor: { label: 'Armor and clothing', types: ['armor', 'clothing'], upgrades: 'clothing' },
  gear: { label: 'Gear', types: ['gear'] },
  chrome: { label: 'Cyberware and drugs', types: ['cyberware', 'drug'] },
  net: { label: 'Cyberdecks and programs', types: ['cyberdeck', 'program'], upgrades: 'cyberdeck' },
});
/** Which trade sells this product? null: nobody's (vehicles, and upgrades that are really HQ rooms or vehicle parts). */
export function tradeOf(product) {
  if (product.unsupported) return null;
  if (product.type === 'itemUpgrade') return Object.keys(TRADES).find((t) => TRADES[t].upgrades && TRADES[t].upgrades === product.upgradeFor) ?? null;
  return Object.keys(TRADES).find((t) => TRADES[t].types.includes(product.type)) ?? null;
}
/** How much is on the shelf: lines in all, and how many of them are pieces above 100eb. Starting values, to be tuned. */
export const SIZES = Object.freeze({
  street: { label: 'Street vendor', lines: [4, 8], rare: [0, 1], staples: 2, rareCap: 500 },
  retailer: { label: 'Small retailer', lines: [8, 16], rare: [1, 3], staples: 4, rareCap: 1000 },
  specialist: { label: 'Specialist', lines: [16, 30], rare: [2, 5], staples: 8, rareCap: 1000 },
});
export const COMMON_CAP = 100;
/** Who the Fixer is dealing with (COOL + Trading as one number, Operator Rank apart). Names and numbers: Lawless. */
export const MERCHANT_LEVELS = Object.freeze({
  novice: { label: 'Inexperienced clerk', base: 6 }, clerk: { label: 'Store clerk', base: 8 }, vendor: { label: 'Street vendor', base: 10 }, merchant: { label: 'Experienced merchant', base: 12 },
  dealer: { label: 'Back-alley dealer', base: 13 }, corporate: { label: 'Corporate salesperson', base: 14 }, specialist: { label: 'Specialist dealer', base: 16 },
});
/** The world starts with these: two in every trade. A GM can change any of them, but never has to. */
export const STARTERS = Object.freeze([
  ['rfxSwitchback', 'Switchback', 'weapons', 'street', 'dealer'], ['rfxBrassTacks', 'Brass Tacks', 'weapons', 'specialist', 'specialist'],
  ['rfxThreadCount', 'Thread Count', 'armor', 'retailer', 'clerk'], ['rfxLastOffer', 'Last Offer', 'armor', 'street', 'merchant'],
  ['rfxCornerStatic', 'Corner Static', 'gear', 'retailer', 'novice'], ['rfxHardReset', 'Hard Reset', 'gear', 'specialist', 'merchant'],
  ['rfxSecondPulse', 'Second Pulse', 'chrome', 'specialist', 'corporate'], ['rfxSplice', 'Splice', 'chrome', 'street', 'vendor'],
  ['rfxColdBoot', 'Cold Boot', 'net', 'specialist', 'specialist'], ['rfxLoosePacket', 'Loose Packet', 'net', 'street', 'vendor'],
].map(([id, name, trade, size, level]) => Object.freeze({ id, name, trade, size, level, fixerRank: 0, retired: false })));

/** What they say when you first sit down together. The ten starters have words of their own; anyone else speaks like their kind. */
const HELLO = Object.freeze({
  rfxSwitchback: "Cash first, questions never. You'll do fine.", rfxBrassTacks: 'I know every serial number in this room. Now I know your face too.',
  rfxThreadCount: 'If it stops a nine and hangs right, I sell it.', rfxLastOffer: "I say a number once. Tonight it's a friendly one.",
  rfxCornerStatic: 'Um. Hi. Most of this works. I tested, like, half of it.', rfxHardReset: 'Broken in a week? Bring it back. Broken by you? Bring eddies.',
  rfxSecondPulse: 'Sterile, sealed, certified. You were never here.', rfxSplice: "Chrome's chrome, choom. Don't ask whose it was.",
  rfxColdBoot: "I don't do names. I do hardware that doesn't phone home.", rfxLoosePacket: 'Fell off a data truck. Funny how often that happens.',
});
const HELLO_LEVEL = Object.freeze({ novice: "First week. Be nice and I'll be cheap.", clerk: 'Ask for me by name. Saves us both time.', vendor: "See something? Say something. Preferably a number.", merchant: "I've been at this a while. We'll get along.",
  dealer: 'Back door, two knocks. Now you know.', corporate: "Let's keep this professional, and off the books.", specialist: 'Tell me exactly what you need. Exactly.' });
export const helloOf = (m) => HELLO[m.id] ?? HELLO_LEVEL[m.level];

/** A merchant as stored, made safe to use. null when it cannot be one. */
export function readMerchant(m) {
  const name = String(m?.name ?? '').trim().slice(0, 60);
  if (!name || !/^[A-Za-z0-9]{1,32}$/.test(m.id ?? '') || !TRADES[m.trade]) return null;
  const rank = Number.isSafeInteger(m.fixerRank) && m.fixerRank >= 1 && m.fixerRank <= 10 ? m.fixerRank : 0;
  const stock = readStock(m.stock);
  return { id: m.id, name, trade: m.trade, size: SIZES[m.size] ? m.size : 'retailer', level: MERCHANT_LEVELS[m.level] ? m.level : 'merchant', fixerRank: rank, retired: m.retired === true, ...(stock.length ? { stock } : {}) };
}
/** What a GM set by hand: [{ uuid, qty }], qty 0 for a line taken off the shelf. It counts every week, until it is taken back. */
export const STOCK_MAX = 60;
export function readStock(list) {
  const by = new Map();
  for (const l of Array.isArray(list) ? list : []) if (typeof l?.uuid === 'string' && l.uuid && l.uuid.length <= 200 && Number.isSafeInteger(l.qty) && l.qty >= 0 && l.qty <= 99) by.set(l.uuid, l.qty);
  return [...by].slice(-STOCK_MAX).map(([uuid, qty]) => ({ uuid, qty }));
}
/** The number to beat. A merchant who is a Fixer adds their rank once. */
export const bargains = (m) => MERCHANT_LEVELS[m.level].base + m.fixerRank;
export const levelLabel = (m) => `${MERCHANT_LEVELS[m.level].label}${m.fixerRank ? `, Fixer rank ${m.fixerRank}` : ''}`;

/* ---------------- the shelf ---------------- */

const between = ([lo, hi], roll) => lo + Math.floor(roll * (hi - lo + 1));
/** The `n` best of a list, by a draw that depends on each product alone: adding an item to the catalogue moves at most one line. */
function draw(list, n, seed, weight = () => 1) {
  return list.map((p) => ({ p, at: Math.log(pick01(...seed, p.uuid) || 1e-12) / weight(p) })).sort((a, b) => b.at - a.at || (a.p.uuid < b.p.uuid ? -1 : 1)).slice(0, Math.max(0, n)).map((x) => x.p);
}
/** Taken in turn from each kind of goods in the trade, so an arms dealer always has both guns and ammunition. */
function drawMixed(list, n, seed, weight) {
  const kinds = [...new Set(list.map((p) => p.type))].sort((a, b) => pick01(...seed, a) - pick01(...seed, b)), piles = kinds.map((k) => draw(list.filter((p) => p.type === k), n, seed, weight)), out = [];
  for (let i = 0; out.length < n && piles.some((p) => p.length); i++) { const p = piles[i % piles.length].shift(); if (p) out.push(p); }
  return out;
}
/** Everyday stock is the plain article from the system's own packs before anything exotic. */
const plain = (p) => (p.isSystemPack ? 4 : 1) * (p.quality && p.quality !== 'standard' ? 0.25 : 1);
/** What a merchant could ever put on a shelf: goods of the trade with a sound price, open to every player, with no GM rule against them. */
export const stockable = (p, trade, overrides = []) => tradeOf(p) === trade && p.open !== false && !reviewFlags(p).length && resolveOverride(p, overrides).status === 'allowed';

/** This week's lines: [{ uuid, name, img, type, price, qty, kind: 'staple' | 'weekly' | 'rare' | 'gm', byGM? }]. */
export function shelfOf(merchant, week, catalogue, { overrides = [] } = {}) {
  const size = SIZES[merchant.size], id = merchant.id, pool = catalogue.filter((p) => stockable(p, merchant.trade, overrides));
  const common = pool.filter((p) => p.price <= COMMON_CAP), dear = pool.filter((p) => p.price > COMMON_CAP && p.price <= size.rareCap);
  const staples = drawMixed(common, size.staples, [id, 'staple'], plain), known = new Set(staples.map((p) => p.uuid));
  const rare = draw(dear, between(size.rare, pick01(id, week, 'rare count')), [id, week, 'rare'], (p) => (categoryOf(p.price) === 'expensive' ? 3 : 1));
  const lines = between(size.lines, pick01(id, week, 'line count'));
  const weekly = draw(common.filter((p) => !known.has(p.uuid)), lines - staples.length - rare.length, [id, week, 'weekly']);
  // Quantities in sale units (ammunition in packs). Several of the everyday things, one of anything above 100eb.
  const many = (p, ...seed) => (p.price <= 20 ? between([5, 10], pick01(id, 'qty', p.uuid, ...seed)) : between([2, 5], pick01(id, 'qty', p.uuid, ...seed)));
  const line = (kind, qty) => (p) => ({ uuid: p.uuid, name: p.name, img: p.img, type: p.type, price: p.price, qty: qty(p), kind });
  const lines0 = [...staples.map(line('staple', (p) => many(p))), ...weekly.map(line('weekly', (p) => many(p, week))), ...rare.map(line('rare', () => 1))];
  // On top of that, what a GM set. An item that is not (or no longer) this trade's to sell is passed over, not forced in.
  for (const { uuid, qty } of merchant.stock ?? []) {
    const at = lines0.findIndex((l) => l.uuid === uuid), p = at < 0 && qty ? pool.find((x) => x.uuid === uuid) : null;
    if (at >= 0) { if (qty) lines0[at] = { ...lines0[at], qty, byGM: true }; else lines0.splice(at, 1); } else if (p) lines0.push({ ...line('gm', () => qty)(p), byGM: true });
  }
  return lines0;
}

/* ---------------- where the goods for one order come from ---------------- */

/** Orders that hold what they were sent for: sent off and not over, or finished. Refused, cancelled and refunded ones do not. */
const HOLDING = new Set([STATE.READY, STATE.SETTLING, STATE.DELIVERED, STATE.REVIEW, STATE.RECONCILE, STATE.REFUNDING, STATE.RESOLVED]);
export function ordersHold(o) {
  if (isList(o) || !o.live || !o.source || o.source.kind === 'open' || o.source.kind === 'own') return false; // a preview takes nothing from anyone
  if (o.state === STATE.APPROVAL) return o.held?.state === STATE.READY; // sent off, waiting for the GM
  if (o.state === STATE.ATTENTION) return !!o.claim?.live;
  if (o.state === STATE.ENDED) return !!o.steps.buy; // he bought it, whoever has it now
  return HOLDING.has(o.state);
}
const onShelf = (l, merchantId, week, uuid) => l.source?.kind === 'shelf' && l.source.merchantId === merchantId && l.source.week === week && l.uuid === uuid;
const sameFavour = (a, b) => linesOf(a).some((x) => x.source?.kind === 'ask' && linesOf(b).some((y) => y.source?.kind === 'ask' && x.source.merchantId === y.source.merchantId && x.source.week === y.source.week)) && a.fixerActorId === b.fixerActorId;
/** Was `a` there first? What is already being settled comes before what is not; then the earlier click; then the id. */
const first = (a, b) => { const c = (o) => (o.claim ? 0 : 1); return (c(a) - c(b) || (a.sourcedAt ?? 0) - (b.sourcedAt ?? 0) || (a.id < b.id ? -1 : 1)) < 0; };
/** Does he get one more of this line? A deal that is over took the extra one only if he really got it. */
const extraOf = (o, line) => dealOf(o) === 'extra' && (!o.lines || extraLine(o)?.id === line.id) && (![STATE.ENDED, STATE.RESOLVED].includes(o.state) || !!o.steps?.extra);
/**
 * What an order takes off a shelf: what was asked for, and the extra one of a won Haggle (0.22.0; it was not counted before, so a shelf of
 * five could give six). A purchase of several things (0.25.0) counts line by line, and its one extra with the line it is of.
 */
export const unitsOff = (o, line = linesOf(o)[0]) => line.qty + (extraOf(o, line) ? 1 : 0);
/** Units of one article that these orders hold from one shelf. */
const spoken = (orders, merchantId, week, uuid) => withBuys(orders).filter(ordersHold).flatMap((o) => linesOf(o).filter((l) => onShelf(l, merchantId, week, uuid)).map((l) => unitsOff(o, l))).reduce((n, x) => n + x, 0);
/** Units of this line already spoken for by orders that were there before this one. */
export const takenBefore = (order, orders, line = linesOf(order)[0]) => spoken(withBuys(orders).filter((o) => o.id !== order.id && !isList(o) && first(o, order)), line.source.merchantId, line.source.week, line.uuid);
export const favourUsedBefore = (order, orders) => withBuys(orders).some((o) => o.id !== order.id && ordersHold(o) && sameFavour(o, order) && first(o, order));
/** For the window: what is left of a line right now, and whether this Fixer already asked this merchant this week. */
export const leftOf = (line, merchantId, week, orders) => Math.max(0, line.qty - spoken(orders, merchantId, week, line.uuid));
/** How many of this line this order could take, whoever came first: a choice changed after the claim yields to everybody who is there already. */
export const leftFor = (order, shelved, orders, line = linesOf(order)[0]) => (shelved?.qty ?? 0) - spoken(withBuys(orders).filter((o) => o.id !== order.id && !isList(o)), line.source.merchantId, line.source.week, line.uuid);
/** Won the extra one, and is it still there? Only a shelf can run out of it. market: { shelf, orders } as in sourceProblem. */
export const extraGone = (order, market) => { const line = order.lines ? extraLine(order) : linesOf(order)[0]; return line?.source?.kind === 'shelf' && !!market && leftFor(order, market.shelf?.find((l) => l.uuid === line.uuid), market.orders ?? [], line) < line.qty + 1; };
export const askedThisWeek = (fixerActorId, merchantId, week, orders) => { const like = { source: { kind: 'ask', merchantId, week }, line: {}, fixerActorId }; return withBuys(orders).some((o) => ordersHold(o) && sameFavour(o, like)); };

/**
 * Why the goods cannot come from where the Fixer said. null: they can. Nothing has moved yet when this is asked, so the
 * answer is always the same: the order goes back to him, to choose again.
 * market: { merchant, known, shelf (that week's lines), orders }
 */
export function sourceProblem(order, product, market) {
  const line = linesOf(order).find((l) => l.uuid === product.uuid) ?? linesOf(order)[0], s = line.source; if (!s || s.kind === 'open' || s.kind === 'own') return null;
  const m = market?.merchant;
  if (!m) return 'That merchant is not in business any more.';
  if (!market.known) return `${m.name} is not a contact of this Fixer.`;
  if (tradeOf(product) !== m.trade) return `${m.name} doesn't deal in this.`;
  if (s.kind === 'ask') {
    if (!askSaves(categoryOf(product.price))) return `There is nothing for ${m.name} to ask around for: the search is short anyway.`;
    return favourUsedBefore(order, market.orders) ? `${m.name} already asked around for this Fixer that week.` : null;
  }
  const there = market.shelf.find((l) => l.uuid === line.uuid), left = there ? there.qty - takenBefore(order, market.orders, line) : 0;
  if (left >= unitsOff(order, line)) return null;
  if (left >= line.qty) return `${m.name} has only ${left} left: enough for this job, not for the extra one. Your Haggle still counts there: take the money off instead, or get it elsewhere.`;
  return left > 0 ? `${m.name} has only ${left} left. Someone else was faster.` : there ? `${m.name} is sold out. Someone else was faster.` : `${m.name} doesn't have this any more.`;
}

/* ---------------- contacts ---------------- */

/** One id per Fixer character and merchant. It names the record, and it is the key its work hours are charged under. */
export const contactId = (actorId, merchantId) => stableId('contact', actorId, merchantId);
/** The Fixer's own record of going looking: revision 1 for real, 0 as a preview, so trying it out never stands in the way of the real thing. */
export const contactRev = (live) => (live ? 1 : 0);
/**
 * Everything on record about contacts: contact (the Fixer went looking) · met (the executor charged the hours and it is
 * done) · grant (a GM: they know each other, no hours). Returns [{ id, actorId, merchantId, granted, met: {live, preview}, wants: [...] }].
 */
export function contactsFrom(events) {
  const by = new Map();
  const at = (e) => { const id = contactId(e.fixerActorId, e.merchantId); if (e.orderId !== id) return null; if (!by.has(id)) by.set(id, { id, actorId: e.fixerActorId, merchantId: e.merchantId, granted: false, met: { live: false, preview: false }, metAt: { live: null, preview: null }, eta: { live: null, preview: null }, grantedAt: null, wants: [] }); return by.get(id); };
  for (const e of events) {
    if (!['contact', 'met', 'grant', 'eta'].includes(e.type) || e.edited || !e.fixerActorId || !e.merchantId || (e.type === 'contact' ? e.role !== 'fixer' : e.role !== 'executor')) continue;
    const c = at(e); if (!c) continue;
    const kind = e.live ? 'live' : 'preview';
    if (e.type === 'grant') { c.granted = true; c.grantedAt = e.time; } else if (e.type === 'met') { c.met[kind] = true; c.metAt[kind] = e.time; }
    else if (e.type === 'eta') { if (Number.isFinite(e.at) && (e.n ?? 0) >= (c.eta[kind]?.n ?? 0)) c.eta[kind] = { at: e.at, from: e.from ?? e.at, n: e.n ?? 0, note: e.note ?? null, time: e.time }; } else c.wants.push({ live: e.live === true, userId: e.author, time: e.time });
  }
  return [...by.values()];
}
/** The records say it is settled: hours spent, or a GM gave them. */
export const settled = (c, live) => !!c && (c.granted || c.met.live || (!live && c.met.preview));
/** Is it a contact for this order? A preview may use a contact that was made for real, never the other way round. `book`: what the Fixer's phone says, where merchants are in Contacts (core/people.js). */
export const knows = (c, live) => (c?.book === undefined ? settled(c, live) : c.book || (!live && c.met.preview));
/** Went looking, and the hours are still to be spent. A grant in the meantime saves them. */
export const pendingOf = (contacts) => contacts.flatMap((c) => c.wants.filter((w) => !settled(c, w.live) && !knows(c, w.live)).map((w) => { const e = c.eta[w.live ? 'live' : 'preview']; return { ...w, eta: e && e.time >= w.time ? e : null, id: c.id, actorId: c.actorId, merchantId: c.merchantId }; })).sort((a, b) => a.time - b.time);
