/**
 * core/hours.js (pure). The RAVEN//OS working-hours framework: house rules, all adjustable.
 * Pneuma Crew Tools keeps whole downtime days; we convert a day into hours only when work needs it,
 * keep the unused part of that day, and never touch world time or the calendar.
 */
export const DAY_HOURS = 8;
export const DEFAULT_ACTIVITIES = Object.freeze({
  onlineRetail: 0.5, buyStocked: 0.5, localTrip: 1, specialistTrip: 2, collectOrder: 1,
  source: Object.freeze({ free: 0.5, dirtCheap: 0.5, cheap: 0.5, everyday: 0.5, costly: 1, premium: 2, expensive: 4, veryExpensive: 6, luxury: 8, superLuxury: 16 }),
  contactSupplier: 0.5, arrangeDelivery: 0.5, haggle: 1, locateSupplier: 2, establishSupplier: 4, fulfilFromStock: 0.5,
});

/** One abstract Fixer sourcing order: base sourcing + supplier contact + delivery (+ Haggle). */
export function fixerSourcingHours(category, { haggle = false } = {}, table = DEFAULT_ACTIVITIES) {
  const base = table.source[category];
  if (base === undefined) throw new Error(`No sourcing time for category "${category}".`);
  return base + table.contactSupplier + table.arrangeDelivery + (haggle ? table.haggle : 0);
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
