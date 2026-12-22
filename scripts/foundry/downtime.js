/**
 * foundry/downtime.js — read-only view of Pneuma Crew Tools downtime (2.0.7). 0.1.x never spends a day.
 * Balance = awards − spends, the same sum Crew Tools' own model uses. Returns null when it can't be read,
 * and the preview then says the time is unchecked instead of guessing.
 */
import { MOD } from './config.js';
export function downtimeDays(actorId) {
  try {
    const api = game.modules.get('pneuma-crewtools')?.active ? game.modules.get('pneuma-crewtools').api?.downtime : null;
    const state = api?.getState?.(actorId);
    if (!state?.accounts?.some((a) => a.actorId === actorId)) return null;
    return state.events.filter((e) => e.actorId === actorId).reduce((n, e) => n + (e.kind === 'award' ? e.days : e.kind === 'rejected' ? 0 : -e.days), 0);
  } catch { return null; }
}
/** Hours left over from a day already drawn. Kept on the actor from P1b on; 0 until then. */
export const hoursBank = (actor) => Number(actor?.flags?.[MOD]?.hoursBank) || 0;
