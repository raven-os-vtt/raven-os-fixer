/**
 * foundry/people.js — merchants in the shared Contacts (Interface Core 0.17+). Without it nothing here runs and contacts work as before.
 * One GM's browser keeps the two in step: it puts every merchant on the cast, hands on who knows whom, and follows a new name from
 * either side. Nothing is deleted on either side. The rules are in core/people.js.
 */
import { MOD, setting, warn } from './config.js';
import { operatorRank } from './crew.js';
import { merchants, merchantById, recorded, saveMerchant, ungrant } from './merchants.js';
import { cleanTies, withBook, toTell } from '../core/people.js';
import { TRADES, SIZES, helloOf, contactId } from '../core/merchants.js';

/** The shared Contacts, or null. */
export const book = () => { const m = game.modules.get('raven-os-interface-core'), c = m?.active ? m.api?.contacts : null; return c?.version >= 1 && c.save && c.introduce && c.actions ? c : null; };
const ties = () => cleanTies(setting('people'));
const low = (t) => String(t).trim().toLowerCase();
/** The characters who can be a Fixer with a phone. */
const fixers = (api) => api.characters().map((c) => c.actor).filter((a) => operatorRank(a) >= 1).map((a) => a.id);
const mayLook = (id) => { const a = game.actors.get(id); return !!a && (game.user.isGM || a.isOwner); };
/** The records, with what the phones say on top. Used by `contacts()` in merchants.js. */
export function onPhones(list) {
  const api = book(), t = api ? ties() : {}; if (!Object.keys(t).length) return list;
  return withBook(list, t, { fixers: fixers(api).filter(mayLook), has: (a, p) => (mayLook(a) ? api.knows(a, p) : null), calls: (a, p) => api.pending(a).some((x) => x.personId === p), idFor: contactId });
}
/** Which merchant this person is, or null. */
export const merchantOf = (personId) => { const id = Object.entries(ties()).find(([, t]) => t.p && t.p === personId)?.[0]; return id ? merchantById(id) : null; };
/** And the other way round: who that merchant is in Contacts, or null. */
export const personOf = (merchantId) => ties()[merchantId]?.p ?? null;

/** Does this merchant go out on a limb for this character? The word a GM gave them in Contacts ("Trusted"). Without the shared Contacts nobody does. */
export function trusts(actorId, merchantId) { const api = book(), p = personOf(merchantId); try { return !!(api && p && mayLook(actorId) && api.of?.(actorId)?.find((x) => x.id === p)?.word === 'Trusted'); } catch { return false; } }

const person = (m) => ({ name: m.name, about: `Deals in ${TRADES[m.trade].label.toLowerCase()}. ${SIZES[m.size].label}.`, hello: helloOf(m), labels: ['Merchant', TRADES[m.trade].label, ...(m.fixerRank ? ['Fixer'] : [])] });
let line = Promise.resolve(), soon = null;
const inTurn = (fn) => { const run = line.then(fn, fn); line = run.catch(() => {}); return run; };
const store = (by) => game.settings.set(MOD, 'people', { v: 1, by });
const lead = () => game.user.isGM && game.users.activeGM?.id === game.user.id;

/** Bring both sides in step. Only one GM's browser does this. Returns true when something was written. */
export function syncPeople() { return lead() && book() ? inTurn(sync) : Promise.resolve(false); }
export function syncSoon(ms = 400) { if (!lead() || !book()) return; clearTimeout(soon); soon = setTimeout(() => syncPeople().catch((e) => warn('merchants in Contacts', e)), ms); }
async function sync() {
  const api = book(), by = ties(), was = JSON.stringify(by), cast = new Map(api.cast().map((x) => [x.id, x.person]));
  const introduce = async (m, t, actorId, how) => {
    if (!api.knows(actorId, t.p)) {
      if (cast.get(t.p)?.retired) await api.save({ id: t.p, retired: false }); // a Fixer earned them: they are around
      await api.introduce({ personId: t.p, to: [actorId], how, line: how === 'quiet' ? '' : helloOf(m) });
    }
    t.told.push(actorId);
  };
  for (const m of merchants()) {
    const records = recorded(); let t = by[m.id], isNew = false;
    if (!t) {
      if (m.retired && !records.some((c) => c.merchantId === m.id)) continue;
      const taken = new Set(Object.values(by).map((x) => x.p)), there = [...cast].find(([id, p]) => !taken.has(id) && low(p.name) === low(m.name) && p.labels.some((l) => low(l.t) === 'merchant'))?.[0];
      t = by[m.id] = { p: there ?? await api.save(person(m)), name: m.name, told: [] }; isNew = true; if (!there) cast.set(t.p, { ...person(m), labels: [], retired: false }); // whoever carries on after this browser finds them by name and label, and does not put them on the cast twice
    }
    if (!t.p) continue;
    const p = cast.get(t.p); if (!p) { t.p = ''; t.told = []; continue; } // a GM took them off the cast
    if (p.name !== t.name && p.name !== m.name) { try { await saveMerchant({ id: m.id, name: p.name }); } catch (e) { warn(`${m.name} is called ${p.name} in Contacts`, e); } t.name = p.name; }
    else if (m.name !== t.name) { if (p.name !== m.name) await api.save({ id: t.p, name: m.name }); t.name = m.name; }
    for (const { actorId, how } of toTell(records, m.id, t, isNew)) if (game.actors.get(actorId)) await introduce(m, t, actorId, how);
    if (isNew) await store(by); // only now: until then the records here count, so nobody is a stranger for a moment
    // Strangers again, by a GM's hand in Contacts: a grant of ours goes with it, so it can be given again.
    for (const actorId of [...t.told]) { const c = records.find((x) => x.merchantId === m.id && x.actorId === actorId); if (c?.granted && !api.knows(actorId, t.p) && !api.pending(actorId).some((x) => x.personId === t.p)) { await ungrant(actorId, m.id); if (!c.met.live) t.told = t.told.filter((x) => x !== actorId); } }
  }
  if (JSON.stringify(by) === was) return false; await store(by); return true;
}
/** GM: a grant in our own window is there at once, and taking it back takes the number out of the phone too. */
export function tellGrant(actorId, merchantId, on) {
  const api = book(); if (!api) return Promise.resolve();
  return inTurn(async () => {
    const by = ties(), t = by[merchantId]; if (!t?.p || !api.cast().some((x) => x.id === t.p)) return;
    if (on) { if (!api.knows(actorId, t.p)) await api.introduce({ personId: t.p, to: [actorId], how: 'quiet' }); if (!t.told.includes(actorId)) t.told.push(actorId); }
    else { if (api.knows(actorId, t.p) || api.pending(actorId).some((x) => x.personId === t.p)) await api.forget(t.p, actorId); t.told = t.told.filter((x) => x !== actorId); }
    await store(by);
  });
}
/** Their shelf, as a button on their card. Only a Fixer gets it, and a GM who is looking. */
export function joinContacts(open) {
  const api = book(); if (!api) return;
  api.actions.register(MOD, ({ person: p, actor }) => { const m = merchantOf(p?.id); if (!m || !(actor && operatorRank(actor) >= 1)) return [];
    return [{ id: 'shelf', label: 'See the shelf', hint: `What ${m.name} has this week. They can also ask around for you.`, run: () => { open({ tab: game.user.isGM ? 'merchants' : 'contacts', merchantId: m.id }); } }]; });
  Hooks.on('raven-os.contactsChanged', () => { Hooks.callAll(`${MOD}.people`); syncSoon(); });
  syncSoon(1500);
}
