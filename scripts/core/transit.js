/**
 * core/transit.js (pure). How long things take on the campaign calendar (0.11.0): goods that have to come from somewhere,
 * and a contact who has to be found. Work hours (core/hours.js) are what the Fixer puts in; this is what the city needs.
 *
 * Nothing runs while the calendar stands still. A GM client writes down once when something will be there (`eta`), and a
 * GM may move that: sooner, later or now, with a word about why. Whoever has it on a shelf hands it over at once; a contact
 * who asks around halves the wait. All times are world time in seconds.
 */
export const HOUR = 3600;
/** Hours until it arrives, by price category, for an ordinary search; and until a new contact sits down with you. */
export const DEFAULT_LEAD = Object.freeze({ costly: 0, premium: 0, expensive: 24, veryExpensive: 168, luxury: 336, superLuxury: 720, contact: 24 }); // Lawless, 2026-12-25
export const LEAD_LABEL = Object.freeze({ costly: 'Costly (50eb)', premium: 'Premium (100eb)', expensive: 'Expensive (500eb)', veryExpensive: 'Very Expensive (1,000eb)', luxury: 'Luxury (5,000eb)', superLuxury: 'Super Luxury (10,000eb and up)', contact: 'Finding a new contact' });
export const LEAD_MAX = 24 * 60;
/** The table as a GM left it, made safe to use. */
export const readLead = (own) => Object.fromEntries(Object.entries(DEFAULT_LEAD).map(([k, d]) => [k, Number.isFinite(own?.[k]) && own[k] >= 0 && own[k] <= LEAD_MAX ? own[k] : d]));
/** Hours for one order. `source`: 'open', 'ask', 'shelf' or 'own' (core/source.js). */
export function leadHours(category, source = 'open', table = DEFAULT_LEAD) {
  if (source === 'shelf' || source === 'own') return 0;
  const h = table[category] ?? 0; return source === 'ask' ? h / 2 : h;
}

/** Goods ordered together arrive together, with the slowest of them. lines: [{ category, kind }] */
export const leadOf = (lines, table = DEFAULT_LEAD) => Math.max(0, ...lines.map((l) => leadHours(l.category, l.kind, table)));
/** Has it still to arrive? `at` 0 is "a GM said it is here". */
export const onTheWay = (eta, now) => !!eta && Number(now) < eta.at;
/** How far along it is, 0 to 100. */
export const progress = (eta, now) => (!eta || eta.at <= eta.from ? 100 : Math.round(Math.min(1, Math.max(0, (now - eta.from) / (eta.at - eta.from))) * 100));

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], two = (n) => String(n).padStart(2, '0');
/** "9 Aug, 19:31" */
export function dateText(at) { const d = new Date(at * 1000); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}, ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`; }
/** "in 3 hours", "in 2 days"; "now" when it is due. Rounded up, so it never promises too early. */
export function awayText(at, now) {
  const s = at - now; if (s <= 0) return 'now';
  const m = Math.ceil(s / 60), h = Math.ceil(s / HOUR), d = Math.round(s / 86400), n = (x, w) => `in ${x} ${w}${x === 1 ? '' : 's'}`;
  return m < 60 ? n(m, 'minute') : h < 24 ? n(h, 'hour') : n(d, 'day');
}
/** "a day", "half a day", "1.5 days", "a week"; hours only for what does not fit a half day. */
export const spanText = (hours) => (hours > 0 && hours % 168 === 0 ? (hours === 168 ? 'a week' : `${hours / 168} weeks`) : hours % 12 === 0 && hours > 0 ? (hours === 12 ? 'half a day' : hours === 24 ? 'a day' : `${hours / 24} days`) : `${hours} hour${hours === 1 ? '' : 's'}`);
/** The table is kept in hours and shown to a GM in days, so it never looks like work hours. */
export const toDays = (hours) => Math.round((hours / 24) * 100) / 100;
export const fromDays = (days) => Math.round(days * 24);
export const etaText = (eta, now) => `${dateText(eta.at)} (${awayText(eta.at, now)})`;
