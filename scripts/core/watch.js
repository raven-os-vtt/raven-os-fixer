/**
 * core/watch.js (pure). Keeping an eye out (0.23.0): a character's own Watchlist, a Fixer's jobs that wait for a way, and what
 * somebody lets his crew know he is looking for.
 *
 * Watching is free. It rolls nothing, reserves nothing and buys nothing: it compares what can be reached now with what was there before.
 * Three things are kept apart. What is there now (`opps`). What he has seen and passed over (`seen`): that never calls him again. What he has been told
 * about (`told`): a message comes once, also after a reload, while the thing itself stays in "Needs you" until he answers.
 *
 * The records. `watch` is private: whose it is, what for, and marks. `wanted` is what others get to read, a record of its own with nothing in it but the item
 * and who is looking. Foundry sends every record to every browser whoever may open it, so nothing that is private may be in `wanted`,
 * and `watch` says as little as it can: its marks are hashes, never the name of a merchant or of something in a stash.
 *
 * A job for several of something (0.27.0). Its watch is about what is still to be found of one thing, so one of the three he needs is a lead by itself:
 * there everything is counted in units (`units`). How many he needs is never written down. It follows from the job each time, whatever was bought, called off
 * or taken back. What he watches for himself, and a job for one of something, are counted as they were.
 */
import { stableId } from './ids.js';
import { fits, blocked, amountOf, partsOf, ownText } from './own.js';

/** Something put back within this time (real milliseconds) is the same thing, not a new one: gear gets dragged around at a table. */
export const GRACE = 30 * 60 * 1000;
export const WATCH_MAX = 60;

/* ---------------- the records ---------------- */

const str = (x, n = 300) => (typeof x === 'string' && x ? x.slice(0, n) : null);
const thing = (l) => { const uuid = str(l?.uuid), name = str(l?.name), type = str(l?.type, 40); return uuid && name && type ? { uuid, name, type, img: str(l.img, 500) ?? '' } : null; };
const marksOf = (l) => (Array.isArray(l) ? l.filter((m) => Array.isArray(m) && typeof m[0] === 'string' && Number.isSafeInteger(m[1]) && m[1] > 0).slice(0, 200).map(([k, n, ...x]) => [k, n, ...[0, 1, 2].map((i) => Number(x[i]) || 0)]) : []);
/** A private record as it was saved, or null when it cannot be read. `order`: the job it is for, `part`: which thing of it, `back`: up to when he knows about purchases that came back to him. `of`: somebody else's `wanted` this character follows. `share`: his own `wanted`. */
export function readWatch(w) {
  const item = thing(w?.item), actorId = str(w?.actorId, 40); if (w?.v !== 1 || !item || !actorId) return null;
  return { v: 1, actorId, item, order: str(w.order, 40), of: str(w.of, 40), share: str(w.share, 40), since: Number(w.since) || 0, seen: marksOf(w.seen), told: marksOf(w.told), part: str(w.part, 20), units: w.units === true, back: Number(w.back) || 0 };
}
/** What others may read: the item, who is looking, and for whom it is meant. Whether it is for a job is not in it. */
export function readWanted(w) {
  const item = thing(w?.item), actorId = str(w?.actorId, 40), to = w?.to === 'crew' ? 'crew' : Array.isArray(w?.to) ? [...new Set(w.to.filter((x) => str(x, 40)))].slice(0, 60) : [];
  return w?.v !== 1 || !item || !actorId || (to !== 'crew' && !to.length) ? null : { v: 1, actorId, item, to };
}

/* ---------------- what is there ---------------- */

/** A mark that says nothing to whoever reads the record: 'o…' something of his own, 's…' a merchant's shelf. */
export const markOf = (id, kind, what) => `${kind === 'own' ? 'o' : 's'}${stableId('mark', id, kind, String(what))}`;
/**
 * What one place has: [{ look, n, ok, sure, text }]. `n`: how many are there, whatever state they are in; `ok`: how many he could take now.
 * The same thing (name and parts) in two places is one `look`, so carrying it from one stash to another is nothing new. Set aside for a deal: not there.
 * `give`: it has to be fit to hand over (a job). Otherwise it only has to exist. More than one wanted: only whether this place has enough.
 * `units`: how much one of them is (10 rounds, or 1). Then it counts how many of them are here, however many are wanted.
 */
export function presence(product, need, list, { mod, cat, give = false, worn = false, units = 0 } = {}) {
  const all = []; for (const i of list) {
    const f = fits(i, product, cat); if (!f || f === 'other' || i.flags?.[mod]?.hold) continue;
    const have = amountOf(i); if (have === 0) continue;
    all.push({ i, have, sure: f === 'sure', ok: !give || !blocked(i, list, { mod, worn }), parts: partsOf(i, list) });
  }
  if (units) return all.map((x) => ({ x, n: x.have === null ? 1 : Math.floor(x.have / units) })).filter(({ n }) => n > 0).map(({ x, n }) => ({ look: JSON.stringify([x.i.type, x.i.name, x.parts]), n, ok: x.ok ? n : 0, sure: x.sure, text: ownText([{ name: x.i.name, n: null, parts: x.parts }], product.name) }));
  const stack = (x) => x.have !== null, say = (l) => ownText(l.map((x) => ({ name: x.i.name, n: stack(x) ? need : null, parts: x.parts })), product.name);
  if (need > 1 && all.some((x) => !stack(x))) { const ok = all.filter((x) => x.ok).length >= need ? 1 : 0; return all.length >= need ? [{ look: 'many', n: 1, ok, sure: all.every((x) => x.sure), text: `${need} × ${product.name}` }] : []; }
  return all.filter((x) => !stack(x) || x.have >= need).map((x) => ({ look: JSON.stringify([x.i.type, x.i.name, x.parts]), n: 1, ok: x.ok ? 1 : 0, sure: x.sure, text: say([x]) }));
}
/** All places together: one line per look. `at`: only where he could take one from, `n`: how many there. `places`: [{ id, name, found: presence() }]. */
export function together(id, places) {
  const by = new Map();
  for (const p of places) for (const x of p.found) { const o = by.get(x.look) ?? { k: markOf(id, 'own', x.look), kind: 'own', n: 0, ok: 0, sure: x.sure, text: x.text, at: [] };
    if (x.ok) { o.sure = o.ok ? o.sure && x.sure : x.sure; const a = o.at.find((y) => y.id === p.id); if (a) a.n += x.ok; else o.at.push({ id: p.id, name: p.name, n: x.ok }); } o.n += x.n; o.ok += x.ok; by.set(x.look, o); }
  return [...by.values()].sort((a, b) => b.ok - a.ok || b.sure - a.sure || a.text.localeCompare(b.text));
}

/* ---------------- what is new ---------------- */

/**
 * A mark: [k, ok, gone, not, left]. `ok`: how many he could take and knows about. `not`: how many more were there that he could not take (equipped, loaded):
 * those were never offered, so one of them put away is new. `gone`: since when some of the known ones are missing, and `left`: how many of them were there at the last look.
 * This brings the marks up to date. One he knows about that is only equipped now is still that one, however long. One that went away is remembered
 * for GRACE, so taking it out and putting it back calls nobody; after that it is another one, whether or not anybody looked in between. A shelf has no such rest.
 */
export function settle(marks, opps, now) {
  const by = new Map(opps.map((o) => [o.k, o])), out = [];
  for (let [k, s, gone = 0, not = 0, left = 0] of marks) {
    const { n = 0, ok = 0 } = by.get(k) ?? {}, off = n - ok, own = k[0] === 'o';
    if (gone && now - gone >= GRACE) { s = Math.min(s, left); gone = 0; }
    if (gone && ok > left && off < not) { s = Math.max(0, ok - (not - off)); gone = 0; } // not the missing one: another, which he could not take before
    const there = Math.max(ok, n - not);
    if (!s) continue;
    if (ok >= s) out.push([k, s, 0, off, 0]);
    else if (own && there >= s) out.push([k, s, 0, not, 0]);
    else if (own) out.push([k, s, gone || now, Math.min(not, off), there]); // one that came back in time has stayed (0.24.0); the rest is still on the clock
    else if (ok) out.push([k, ok, 0, 0, 0]);
  }
  return out;
}
const upTo = (marks, k) => marks.find((m) => m[0] === k)?.[1] ?? 0;
const put = (marks, opps) => { const out = new Map(marks.map((m) => [m[0], m])); for (const o of opps) if (o.ok > 0 && o.ok >= upTo(marks, o.k)) out.set(o.k, [o.k, o.ok, 0, o.n - o.ok, 0]); return [...out.values()]; };
/** Everything he could take now counts as seen: at the start, and when he keeps watching. */
export const seenAll = (marks, opps) => put(marks, opps);
/**
 * One look: { seen, told, fresh, tell, changed }. `fresh`: what he can take now and has not passed over, the reason to call him. `tell`: the part of it
 * he has not had a message about. Nothing in here depends on the day a browser was open: the same records give the same answer.
 * `need`: how many he still looks for. Once he knows of enough of something, more of the same is no news.
 */
export function step(w, opps, now, need = Infinity) {
  const seen = settle(w.seen, opps, now); let told = settle(w.told, opps, now);
  const fresh = opps.filter((o) => o.ok > upTo(seen, o.k) && upTo(seen, o.k) < need), tell = fresh.filter((o) => o.ok > upTo(told, o.k) && upTo(told, o.k) < need); told = put(told, tell);
  return { seen, told, fresh, tell, changed: JSON.stringify([seen, told]) !== JSON.stringify([w.seen, w.told]) };
}

/**
 * A watch from before 0.27.0 on a job for several: it knew a place only when that had enough for all of it. What it knew then he knows still, however many
 * there are of it: so nothing he passed over calls him again because of the update. Fewer than he needs was never said, and is news.
 */
export function asUnits(w, opps) {
  if (w.units) return w; const many = markOf(w.id, 'own', 'many');
  const conv = (marks) => { const all = marks.some((m) => m[0] === many), rest = marks.filter((m) => m[0] !== many); return put(rest, opps.filter((o) => (o.kind === 'own' ? all : rest.some((m) => m[0] === o.k)))); };
  return { ...w, seen: conv(w.seen), told: conv(w.told), units: true };
}

/* ---------------- in words ---------------- */

const list = (l) => (l.length < 2 ? l[0] ?? '' : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`);
/** Where something is: "in The Last Haiku (“Widowmaker”)", "on you", "on Brass Tacks' shelf". `me`: his own sheet. */
export function whereText(o, { name, me = null }) {
  if (o.kind === 'shelf') return `on ${o.who}${/s$/i.test(o.who) ? "'" : "'s"} shelf`;
  return `${list(o.at.map((a) => (a.id === me ? 'on you' : `in ${a.name}`)))}${o.text !== name && !/^\d+ × /.test(o.text) ? ` (${o.text})` : ''}`;
}
/** One opportunity as a sentence. A match by name alone says so, and is never called more than possible. `need`: how many the job still needs, when it is about units. */
export function oppText(o, { name, me = null, qty = 1, need = 0 }) {
  if (need) { const all = o.ok >= need, n = all ? (need > 1 ? `all ${need} you still need` : 'one') : `${o.ok} of the ${need} you still need`;
    if (o.kind === 'shelf') return `${o.who} has ${n} this week.`;
    return `${all && need > 1 ? `${n[0].toUpperCase()}${n.slice(1)} are` : `There ${o.ok > 1 && !all ? 'are' : 'is'} ${n}`} ${whereText(o, { name, me })}.${o.sure ? '' : ` Only the name says ${o.ok > 1 ? 'they are' : 'it is'} the same thing: look first.`}`; }
  if (o.kind === 'shelf') return `${o.who} has ${qty > 1 ? `${qty} of them` : 'one'} this week.`;
  return `There ${qty > 1 ? `are ${qty}` : 'is one'} ${whereText(o, { name, me })}.${o.sure ? '' : ' Only the name says it is the same thing: look at it first.'}`;
}
/** May this character read that record? He has to be meant by it, and be in a crew with whoever wrote it, now and not only then. `groups` as core/groups.js settles them. */
export function meant(wanted, { by, me }, groups) {
  if (by.userId === me.userId || wanted.actorId === me.actorId) return false;
  const inIt = (g, x) => g.members.some((m) => m.userId === x.userId && m.actorId === x.actorId);
  return (wanted.to === 'crew' || wanted.to.includes(me.actorId)) && groups.some((g) => inIt(g, { userId: by.userId, actorId: wanted.actorId }) && inIt(g, me));
}
