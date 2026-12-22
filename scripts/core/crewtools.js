/**
 * core/crewtools.js (pure). How many whole downtime days a character can really spend, read from the state
 * Pneuma Crew Tools' `downtime.getState(actorId)` returns (rules read from its 2.0.7 source).
 *   balance  = awards − everything spent or allocated (days given to a hustle or a craft are already out of it);
 *   reserved = 1 while a Medtech workday is under way (an active "medicalDay" activity with hours on it):
 *              Crew Tools refuses to spend that day, so it is not ours to count either;
 *   available = what is left. Never negative.
 */
export function crewToolsDays(state, actorId) {
  const balance = (state?.events ?? []).filter((e) => e.actorId === actorId)
    .reduce((n, e) => n + (e.kind === 'award' ? e.days : e.kind === 'rejected' ? 0 : -e.days), 0);
  const reserved = (state?.activities ?? []).some((a) => a.actorId === actorId && a.kind === 'medicalDay' && a.status === 'active' && a.details?.hours) ? 1 : 0;
  return { balance, reserved, available: Math.max(0, balance - reserved) };
}
