/**
 * core/hours.js (pure). The RAVEN//OS working-hours framework: house rules, all adjustable.
 * Two different things, never mixed up:
 *   Crew Tools downtime      whole days, owned by Pneuma Crew Tools. They stay whole days until one is needed.
 *   Banked Fixer work hours  hours left over from days already drawn, plus hours a refund gave back. No upper limit.
 * One available day, once spent on work, funds DAY_HOURS (8) work hours. That is a work allowance, not eight hours
 * on the clock: nothing here reads or moves world time or the calendar.
 * Nothing in this file knows about Fixer orders or Foundry, so it can move into a shared service unchanged.
 */
export const DAY_HOURS = 8;
export const DEFAULT_ACTIVITIES = Object.freeze({
  onlineRetail: 0.5, buyStocked: 0.5, localTrip: 1, specialistTrip: 2, collectOrder: 1,
  source: Object.freeze({ free: 0.5, dirtCheap: 0.5, cheap: 0.5, everyday: 0.5, costly: 1, premium: 2, expensive: 4, veryExpensive: 6, luxury: 8, superLuxury: 16 }),
  contactSupplier: 0.5, arrangeDelivery: 0.5, haggle: 0.5, locateSupplier: 2, establishSupplier: 6, fulfilFromStock: 0.5,
});

/** One search finds up to this many units (Lawless, 2026-12-23). It measures the work: it is not a limit on stock or on an order. */
export const SEARCH_GROUP = 5;
/**
 * Hours of searching for a list of goods from one source: [{ category, qty }], qty in sale units. The longest searches come
 * first, in groups of five, and each group costs its longest one. Orders have one line today; the rule is ready for more.
 * `ask`: a contact asks around, which halves the longest group and no other.
 */
export function searchHours(lines, { ask = false } = {}, table = DEFAULT_ACTIVITIES) {
  const units = lines.map(({ category, qty = 1 }) => {
    if (table.source[category] === undefined) throw new Error(`No sourcing time for category "${category}".`);
    if (!Number.isSafeInteger(qty) || qty < 1) throw new Error('Quantity must be a whole number, 1 or more.');
    return { base: table.source[category], qty };
  }).sort((a, b) => b.base - a.base);
  let hours = 0, room = 0, first = null; // room: places left in the group that is already paid for
  for (const { base, qty } of units) {
    first ??= base;
    const more = Math.ceil(Math.max(0, qty - room) / SEARCH_GROUP);
    room += more * SEARCH_GROUP - qty; hours += more * base;
  }
  return ask && first !== null ? hours - first / 2 : hours;
}
/** Asking around is worth a favour from the costly category up; below that the search is half an hour anyway. */
export const askSaves = (category, table = DEFAULT_ACTIVITIES) => table.source[category] >= 1;
/** Making a contact: find them, then win them over. */
export const contactHours = (table = DEFAULT_ACTIVITIES) => table.locateSupplier + table.establishSupplier;
/**
 * One Fixer sourcing order: the search + supplier contact + delivery (+ Haggle). A buyer who collects saves the delivery.
 * source: 'open' (an ordinary search), 'ask' (a contact asks around) or 'shelf' (a contact has it: nothing to search for).
 */
export function fixerSourcingHours(category, { haggle = false, delivery = true, qty = 1, source = 'open' } = {}, table = DEFAULT_ACTIVITIES) {
  if (source === 'own') return (delivery ? table.arrangeDelivery : 0) + (haggle ? table.haggle : 0); // nobody to find and nobody to meet
  const search = searchHours([{ category, qty }], { ask: source === 'ask' }, table);
  return (source === 'shelf' ? 0 : search) + table.contactSupplier + (delivery ? table.arrangeDelivery : 0) + (haggle ? table.haggle : 0);
}
/**
 * One purchase of several things from one supplier (0.25.0): the search for what is not on their shelf, in groups, then the supplier once. The trip to the
 * client is not in here. lines: [{ category, qty, kind }], kind 'open', 'ask' or 'shelf' (core/source.js). What he has already costs nothing to get.
 */
export function purchaseHours(lines, table = DEFAULT_ACTIVITIES) {
  if (lines.every((l) => l.kind === 'own')) return 0; const seek = lines.filter((l) => l.kind !== 'shelf');
  return (seek.length ? searchHours(seek, { ask: seek.some((l) => l.kind === 'ask') }, table) : 0) + table.contactSupplier;
}
/** Ordinary shopping methods are alternatives: charge the one used, once. */
export const retailHours = (method = 'onlineRetail', table = DEFAULT_ACTIVITIES) => table[method];
export const stockHours = (table = DEFAULT_ACTIVITIES) => table.fulfilFromStock;

/**
 * Spend hours from an account of { days (whole, held by Crew Tools), bank (hours left of a day already drawn) }.
 * Uses banked hours first and draws whole days only when needed. Work may span several days.
 * Returns { ok, drawDays, days, bank } and never mutates its input.
 */
export function spendHours(account, hours, dayHours = DAY_HOURS) {
  const { days = 0, bank = 0 } = account;
  if (!(hours >= 0) || !Number.isFinite(hours)) throw new Error('Hours must be a non-negative number.');
  const short = Math.max(0, hours - bank);
  const drawDays = Math.max(0, Math.ceil(short / dayHours - 1e-9)) + 0;
  if (drawDays > days) return { ok: false, drawDays, days, bank, missingHours: short - days * dayHours };
  return { ok: true, drawDays, days: days - drawDays, bank: Math.round((bank + drawDays * dayHours - hours) * 100) / 100 };
}
export const hoursLabel = (h) => `${h}h`;
/**
 * What an account could fund if every available day were spent on work: 7 days and 0h -> 56.
 * For display only. The days are not converted and stay whole until spendHours draws one.
 */
export const potentialHours = ({ days = 0, bank = 0 } = {}, dayHours = DAY_HOURS) => Math.round((Math.max(0, days) * dayHours + bank) * 100) / 100;
/** What a character has to spend, in words (0.18.0). `t` is the downtime status: { kind: 'ok' | 'off' | …, days, bank, reserved }. */
export function hoursLine(name, t, dayHours = DAY_HOURS) {
  const days = (n) => `${n} downtime day${n === 1 ? '' : 's'}`;
  if (t?.kind === 'ok') return `${potentialHours(t, dayHours)} hours ${name} can spend: ${days(t.days)}${t.days ? ` (${t.days * dayHours} hours)` : ''} and ${t.bank}h left over from a day already started.${t.reserved ? ` ${t.reserved} more is kept for Medtech work.` : ''}`;
  if (t?.kind === 'off') return 'Purchases cost no time in this world.';
  return `${name} has no Crew Tools downtime account yet. It is made with the first payout.`;
}
