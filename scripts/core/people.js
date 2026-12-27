/**
 * core/people.js (pure). A merchant is a person like any other contact (Lawless, 2026-12-26): who they are and who knows them lives
 * in the shared Contacts (Interface Core 0.17+, `api.contacts`); what they sell and how they bargain stays here.
 *
 * What ties them together, in one world setting: { merchantId: { p: personId, name, told: [actorId] } }.
 *   p     '' when a GM took that person off the cast: then this merchant works the way it did without Contacts
 *   name  as it was when both had the same, so whichever side was renamed is the one that counts
 *   told  Fixers whose record here was handed on to Contacts. From then on Contacts says whether they know them.
 */
const idOk = (v) => typeof v === 'string' && /^[A-Za-z0-9]{1,32}$/.test(v);
export function cleanTies(raw) {
  const out = {};
  for (const [id, t] of Object.entries(raw?.by && typeof raw.by === 'object' ? raw.by : {})) if (idOk(id) && t && typeof t === 'object') out[id] = { p: idOk(t.p) ? t.p : '', name: String(t.name ?? ''), told: [...new Set((Array.isArray(t.told) ? t.told : []).filter(idOk))] };
  return out;
}
/** Has this Fixer earned them for real, by the records here? */
export const earned = (c) => !!c && (c.granted || c.met.live);
/**
 * Contacts as the records say, and then as the phone says. `has(actorId, personId)`: true, false, or null when this user may not look.
 * `calls(actorId, personId)`: an unknown number is ringing. `book`: knows them; `rings`: not answered yet. Without a tie nothing is added.
 */
export function withBook(list, ties, { fixers = [], has, calls = () => false, idFor }) {
  const out = [...list], blank = (id, actorId, merchantId) => ({ id, actorId, merchantId, granted: false, met: { live: false, preview: false }, metAt: { live: null, preview: null }, eta: { live: null, preview: null }, grantedAt: null, wants: [] });
  for (const [merchantId, t] of Object.entries(ties)) {
    if (!t.p) continue;
    for (const actorId of new Set([...fixers, ...list.filter((c) => c.merchantId === merchantId).map((c) => c.actorId)])) {
      const at = out.findIndex((c) => c.merchantId === merchantId && c.actorId === actorId), c = at < 0 ? null : out[at], in_ = has(actorId, t.p);
      if (in_ === null || (!c && !in_)) continue;
      const known = in_ || (!!c?.granted && !t.told.includes(actorId)), rings = !known && earned(c) && (!t.told.includes(actorId) || calls(actorId, t.p));
      const next = { ...(c ?? blank(idFor(actorId, merchantId), actorId, merchantId)), book: known, rings };
      if (at < 0) out.push(next); else out[at] = next;
    }
  }
  return out;
}
/**
 * What still has to be handed on: [{ actorId, how }]. A tie made just now moves over what was there without a word; after that, someone
 * a Fixer found by himself calls him up (`call`: his phone rings; an Interface Core before 0.20 shows a card instead), and someone a GM gave him is simply there (`quiet`).
 */
export const toTell = (contacts, merchantId, tie, isNew) => contacts.filter((c) => c.merchantId === merchantId && earned(c) && !tie.told.includes(c.actorId)).map((c) => ({ actorId: c.actorId, how: isNew || c.granted ? 'quiet' : 'call' }));
