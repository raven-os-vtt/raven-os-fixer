/**
 * foundry/downtime.js — Pneuma Crew Tools downtime (read from 2.0.7's source). We never edit Crew Tools.
 * Crew Tools keeps whole days. We keep, per character, the hours left over from a day already drawn
 * (`flags.raven-os-fixer.hours.bank`) and which orders have been charged (`hours.tx`), so a retry can never
 * charge twice. World time and the calendar are never touched.
 */
import { MOD, setting } from './config.js';
const api = () => (game.modules.get('pneuma-crewtools')?.active ? game.modules.get('pneuma-crewtools').api?.downtime : null);
/** bank: hours left from days already drawn · tx: hours charged per order · rtx: hours given back per order (a refund, once). */
export const hoursOf = (actor) => ({ bank: Number(actor?.flags?.[MOD]?.hours?.bank) || 0, tx: { ...(actor?.flags?.[MOD]?.hours?.tx ?? {}) }, rtx: { ...(actor?.flags?.[MOD]?.hours?.rtx ?? {}) } });
const events = (actorId) => { try { return api()?.getState?.(actorId)?.events?.filter((e) => e.actorId === actorId) ?? []; } catch { return []; } };

/** { kind: 'ok', days, bank } | { kind: 'off' } | { kind: 'no-crewtools' } | { kind: 'no-account' } */
export function downtimeStatus(actor) {
  if (setting('downtimeMode') === 'off') return { kind: 'off' };
  if (!api()?.getState || !api()?.use) return { kind: 'no-crewtools' };
  try {
    const state = api().getState(actor.id);
    if (!state?.accounts?.some((a) => a.actorId === actor.id)) return { kind: 'no-account' };
    // Same sum as Crew Tools' own balance: awards minus everything spent.
    const days = state.events.filter((e) => e.actorId === actor.id).reduce((n, e) => n + (e.kind === 'award' ? e.days : e.kind === 'rejected' ? 0 : -e.days), 0);
    return { kind: 'ok', days, bank: hoursOf(actor).bank };
  } catch { return { kind: 'no-crewtools' }; }
}
export const tagOf = (orderId) => `[rfx:${orderId}]`;
/** The Crew Tools spend made for this order, if any (found by our tag in its reason). */
export const findSpend = (actorId, orderId) => events(actorId).find((e) => e.kind === 'spend' && String(e.reason ?? '').includes(tagOf(orderId))) ?? null;

/**
 * Spend whole days through Crew Tools' own API. Crew Tools refuses when the balance is short or a day is reserved
 * (its Medtech work list); that error is passed up untouched and nothing has been spent.
 * Returns the days actually spent, read back from Crew Tools.
 */
export async function spendDays(actor, days, orderId, label) {
  const before = findSpend(actor.id, orderId);
  if (before) return before.days;
  await api().use(days, 'spend', `Fixer: ${label} ${tagOf(orderId)}`.slice(0, 480), actor.id);
  const made = findSpend(actor.id, orderId);
  if (!made) throw new Error('Crew Tools did not record the downtime spend.');
  return made.days;
}
