/**
 * core/gigs.js (pure). A gig: a job a GM sends to one player, some, or everyone (0.11.0). Like an order it is the replay of
 * records in time order, each in a journal only its author can write:
 *   GM (ledger):   gig · gigedit (pay and dates) · gigadd (puts people on it) · gigstate (done, failed, withdrawn, paid, or open again)
 *   player:        gigsay (in, or out) · gigshare (tells others) · gigtalk (haggles over the pay)
 *
 * Whoever knows about it may tell others, or everyone. The pay is per person. A Fixer of Operator Rank 5 or more who knows
 * about it may haggle for more: once per gig, at any time until it is paid (Core v1.25 p.159 to 161: 20% more for everyone; at
 * Rank 10 double, for a Dangerous Job). Kieran, 2026-12-24.
 *
 * Dates are campaign time in seconds. `acceptBy` closes the offer by itself: whoever is in by then is in. `finishBy` only
 * tells people: a GM decides what being late means. Nothing here moves money: that is Crew Tools' payout.
 */
export const DANGER = Object.freeze({ easy: { label: 'Easy', pay: 500 }, typical: { label: 'Typical', pay: 1000 }, dangerous: { label: 'Dangerous', pay: 2000 } });
export const HAGGLE_RANK = 5;
export const GIG_STATES = Object.freeze(['open', 'done', 'failed', 'withdrawn', 'paid']);
const OVER = new Set(['failed', 'withdrawn', 'paid']);
const whole = (n) => Number.isSafeInteger(n) && n >= 0;
const day = (n) => (Number.isFinite(n) && n > 0 ? Math.round(n) : null);
const text = (t, max) => String(t ?? '').trim().slice(0, max);
/** What everyone gets after a won Haggle. */
export const haggled = (pay, danger, rank) => (rank >= 10 && danger === 'dangerous' ? pay * 2 : Math.round(pay * 1.2));
export const winText = (danger, rank) => (rank >= 10 && danger === 'dangerous' ? 'double pay' : '20% more');

/** Terms as a GM wrote them, or null when they cannot stand. `to` is 'all' or a list of user ids. */
export function readGig(e) {
  const title = text(e?.title, 80), client = text(e?.client, 80), to = e?.to === 'all' ? 'all' : [...new Set((Array.isArray(e?.to) ? e.to : []).filter((u) => typeof u === 'string' && u))];
  if (!title || !client || !whole(e.pay) || (to !== 'all' && !to.length)) return null;
  return { title, client, pitch: text(e.pitch, 1200), pay: e.pay, danger: DANGER[e.danger] ? e.danger : 'typical', acceptBy: day(e.acceptBy), finishBy: day(e.finishBy), to,
    opponent: e.opponent && Number.isFinite(e.opponent.base) ? { label: text(e.opponent.label, 80) || client, base: e.opponent.base } : { label: client, base: 10 } };
}

/** Replay one gig. `now` is the campaign clock. null: no valid gig. */
export function foldGig(events, now = 0) {
  const sorted = [...events].filter((e) => !e.edited).sort((a, b) => a.time - b.time || String(a.type).localeCompare(String(b.type)));
  const first = sorted.find((e) => e.type === 'gig' && e.role === 'executor'), terms = first && readGig(first);
  if (!terms) return null;
  const g = { id: first.orderId, ...terms, basePay: terms.pay, created: first.time, updated: first.time, state: 'open', states: 0, edits: 0, adds: 0, added: new Set(), note: null, haggle: null, all: terms.to === 'all', knows: new Set(terms.to === 'all' ? [] : terms.to), told: new Map(), said: new Map() };
  const knows = (u) => g.all || g.knows.has(u), shut = (at) => !!g.acceptBy && Number.isFinite(at) && at > g.acceptBy;
  for (const e of sorted) {
    if (e === first) continue;
    if (e.role === 'executor') {
      if (e.type === 'gigedit' && (e.rev ?? 0) === g.edits) { g.edits += 1; if (whole(e.pay)) g.basePay = e.pay; if ('acceptBy' in e) g.acceptBy = day(e.acceptBy); if ('finishBy' in e) g.finishBy = day(e.finishBy); if (text(e.pitch, 1200)) g.pitch = text(e.pitch, 1200); g.updated = e.time; }
      if (e.type === 'gigadd' && (e.rev ?? 0) === g.adds && !OVER.has(g.state)) { g.adds += 1; for (const u of (Array.isArray(e.users) ? e.users : []).filter((x) => typeof x === 'string' && x)) { g.knows.add(u); g.added.add(u); g.said.set(u, { answer: 'in', at: e.time, n: g.said.get(u)?.n ?? 0 }); } g.updated = e.time; }
      if (e.type === 'gigstate' && (e.rev ?? 0) === g.states && GIG_STATES.includes(e.to)) { g.states += 1; g.state = e.to; g.note = text(e.note, 300) || null; g.updated = e.time; }
      continue;
    }
    if (OVER.has(g.state) || !knows(e.author)) continue;
    if (e.type === 'gigshare') {
      if (shut(e.at)) continue;
      const to = e.to === 'all' ? 'all' : (Array.isArray(e.to) ? e.to : []).filter((u) => typeof u === 'string' && !knows(u));
      if (to === 'all') { if (!g.all) { g.all = true; g.toldAll = e.author; g.updated = e.time; } } else for (const u of to) { g.knows.add(u); g.told.set(u, e.author); g.updated = e.time; }
    } else if (e.type === 'gigsay' && (e.answer === 'in' || e.answer === 'out')) {
      if (e.answer === 'in' && shut(e.at) && g.said.get(e.author)?.answer !== 'in') continue; // too late to join; dropping out is always possible
      g.said.set(e.author, { answer: e.answer, at: e.time, n: (e.rev ?? 0) + 1 }); g.updated = e.time;
    } else if (e.type === 'gigtalk' && !g.haggle && e.rank >= HAGGLE_RANK && Number.isFinite(e.mine) && Number.isFinite(e.theirs)) { g.haggle = { by: e.author, actorId: e.actorId ?? null, mine: e.mine, theirs: e.theirs, rank: e.rank, won: e.mine > e.theirs, at: e.time }; g.updated = e.time; }
  }
  g.pay = g.haggle?.won ? haggled(g.basePay, g.danger, g.haggle.rank) : g.basePay;
  g.in = [...g.said].filter(([, s]) => s.answer === 'in').map(([u]) => u); g.out = [...g.said].filter(([, s]) => s.answer === 'out').map(([u]) => u);
  g.over = OVER.has(g.state); g.shut = g.state !== 'open' || shut(now); g.expired = g.state === 'open' && shut(now) && !g.in.length;
  g.late = g.state === 'open' && !!g.finishBy && now > g.finishBy && g.in.length > 0;
  return g;
}
const TYPES = new Set(['gig', 'gigedit', 'gigadd', 'gigstate', 'gigsay', 'gigshare', 'gigtalk']);
export function gigsFrom(events, now) {
  const by = new Map(); for (const e of events) { if (!TYPES.has(e.type) || !e.orderId) continue; if (!by.has(e.orderId)) by.set(e.orderId, []); by.get(e.orderId).push(e); }
  return [...by.values()].map((l) => foldGig(l, now)).filter(Boolean).sort((a, b) => b.created - a.created);
}
export const knowsGig = (g, userId) => g.all || g.knows.has(userId);
/** Finished with: nothing more to do or to wait for. */
export const gigDone = (g) => g.over || g.expired;

/** What someone may do. `rank`: this player's highest Operator Rank. */
export function gigActions(g, { userId, isGM = false, rank = 0 } = {}) {
  if (isGM) return g.over ? ['reopen'] : g.state === 'done' ? ['pay', 'add', 'paid', 'reopen'] : [...(g.in.length ? ['done', 'failed'] : []), 'add', 'edit', 'withdraw'];
  if (!knowsGig(g, userId) || g.over) return [];
  const said = g.said.get(userId)?.answer ?? null, a = [];
  if (g.state === 'open') { if (!g.shut && said !== 'in') a.push('in'); if (said === 'in' || (!g.shut && said !== 'out')) a.push('out'); if (!g.shut) a.push('share'); }
  if (!g.haggle && rank >= HAGGLE_RANK && !g.expired) a.push('haggle');
  return a;
}
/** Every open gig as a line for the console, in the shape core/tasks.js uses. `who(userId)` names a player's character. */
export function gigTasks(gigs, { userId, isGM = false, who, eb, when, names }) {
  const out = [], row = (g, state, title, detail, action = 'Open') => out.push({ id: `gig-${g.id}`, gigId: g.id, tab: 'gigs', state, title, detail, action, actorId: null, hold: null, arrive: false });
  for (const g of gigs) {
    if (gigDone(g)) continue;
    const by = g.finishBy ? ` Finish by ${when(g.finishBy)}.` : '';
    if (isGM) {
      const ins = g.in.map(who);
      if (g.state === 'done') row(g, 'needs', `Pay the crew for ${g.title}`, `${eb(g.pay)} each for ${names(ins)}.`, 'Pay');
      else if (g.late) row(g, 'needs', `${g.title} is past its date`, `It was due ${when(g.finishBy)}. ${names(ins)} took it.`, 'Decide');
      else row(g, 'deal', g.title, `${g.client}, ${eb(g.pay)} each. ${ins.length ? `In: ${names(ins)}.` : `Nobody has said yes.${g.acceptBy ? ` Open until ${when(g.acceptBy)}.` : ''}`}${ins.length ? by : ''}`);
      continue;
    }
    if (!knowsGig(g, userId)) continue;
    const said = g.said.get(userId)?.answer ?? null;
    if (g.state === 'done') { if (said === 'in') row(g, 'waiting', g.title, `Done. ${eb(g.pay)} is on its way from your GM.`); }
    else if (!said && !g.shut) row(g, 'needs', `${g.client} has a gig: ${g.title}`, `${eb(g.pay)} each.${g.acceptBy ? ` Answer by ${when(g.acceptBy)}.` : ''}`, 'See the gig');
    else if (said === 'in') row(g, 'waiting', g.title, `You're in for ${eb(g.pay)}.${by}${g.late ? ' It is past that date.' : ''}`);
  }
  return out;
}
/** What is worth a message, from how a gig was to how it is. `was` null: never seen before. */
export const gigShot = (g) => ({ states: g.states, state: g.state, edits: g.edits, in: g.in.length, out: g.out.length, haggle: !!g.haggle, added: [...g.added].join(), known: g.all ? 'all' : [...g.knows].join() });
export function gigPing(was, g, { userId, isGM = false, who, eb }) {
  const ping = (kind, text) => ({ kind, tab: 'gigs', gigId: g.id, orderId: `gig-${g.id}`, text }), now = gigShot(g), last = (l) => [...g.said].filter(([, s]) => s.answer === l).sort((a, b) => b[1].at - a[1].at)[0]?.[0];
  if (isGM) {
    if (!was) return null;
    if (now.haggle && !was.haggle) return ping('news', `${who(g.haggle.by)} haggled over ${g.title}: ${g.haggle.won ? `now ${eb(g.pay)} each` : 'no deal'}.`);
    if (now.in > was.in && now.added === (was.added ?? '')) return ping('news', `${who(last('in'))} is in for ${g.title}.`); if (now.out > was.out) return ping('news', `${who(last('out'))} passes on ${g.title}.`);
    return null;
  }
  if (!knowsGig(g, userId)) return null;
  const knew = was && (was.known === 'all' || was.known.split(',').includes(userId)), said = g.said.get(userId)?.answer, teller = g.told.get(userId) ?? g.toldAll;
  if (g.added.has(userId) && said === 'in' && g.state !== 'paid' && !(was?.added ?? '').split(',').includes(userId) && was) return ping('gig', `Your GM put you on ${g.title}.`);
  if (!knew) return g.shut || said || g.toldAll === userId ? null : ping('gig', `${teller && teller !== userId ? `${who(teller)} tells you about a gig: ` : `${g.client} has a gig for you: `}${g.title}, ${eb(g.pay)} each.`);
  if (now.haggle && !was.haggle && g.haggle.by !== userId && g.haggle.won) return ping('gig', `${who(g.haggle.by)} got you ${eb(g.pay)} each for ${g.title}.`);
  if (now.states > was.states && said === 'in') return ping('gig', { done: `${g.title} is done. Your GM pays you out.`, paid: `${g.title}: paid.`, failed: `${g.title} failed.${g.note ? ` ${g.note}` : ''}`, withdrawn: `${g.client} called off ${g.title}.${g.note ? ` ${g.note}` : ''}`, open: `${g.title} is on again.` }[g.state]);
  if (now.edits > was.edits && said !== 'out') return ping('gig', `The terms of ${g.title} changed. Have a look.`);
  return null;
}

/* ---- paying: which gig an applied Crew Tools payout belongs to ---- */
/** What the payout says it is for. Crew Tools cuts its fields at 100 characters. */
export const payNote = (g) => `${g.title}, for ${g.client}`.slice(0, 100).trim();
/**
 * `record`: the payout as Crew Tools wrote it down. `expected`: the gig whose "Pay the crew" was pressed last on this screen, or null.
 * It has to carry that gig's name or note (a GM may have changed one of them); without an expected gig both have to fit, and only one gig may.
 */
export function gigPaidBy(record, gigs, expected = null) {
  if (!record || record.correctsRecordId || !Array.isArray(record.participants) || !record.participants.length) return null;
  const label = text(record.sessionLabel, 100), note = text(record.notes, 100), due = gigs.filter((g) => g.state === 'done');
  const byName = (g) => label === g.title.slice(0, 100).trim(), byNote = (g) => note === payNote(g), mine = due.find((g) => g.id === expected);
  if (mine && (byName(mine) || byNote(mine))) return mine;
  const fit = due.filter((g) => byName(g) && byNote(g)); return fit.length === 1 ? fit[0] : null;
}
