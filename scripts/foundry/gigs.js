/** foundry/gigs.js — gigs in this world: reading them, and writing one record per click. The rules are in core/gigs.js. */
import { allEvents, append, outboxOf } from './store.js';
import { charactersOf, myFixers, operatorRank } from './crew.js';
import { rollHaggle } from './haggle.js';
import { gigsFrom, gigActions, knowsGig, readGig, haggled, winText, gigPaidBy, splitText, mostEach, SPLITS, HAGGLE_RANK } from '../core/gigs.js';

const world = () => Number(game.time?.worldTime) || 0;
export const gigs = () => gigsFrom(allEvents(), world());
/** GMs see all of them; a player those they know about. */
export const visibleGigs = () => gigs().filter((g) => game.user.isGM || knowsGig(g, game.user.id));
/** A player by the name of their character. */
export const playerName = (userId) => { const u = game.users.get(userId); return ((u ? charactersOf(u)[0]?.name ?? u.name : null) ?? 'Someone').split(' ')[0]; };
/** This player's best Fixer, for a Haggle: { actorId, rank } or null. */
export const talker = () => myFixers().filter((f) => f.rank >= HAGGLE_RANK).sort((a, b) => b.rank - a.rank)[0] ?? null;
const rank = () => talker()?.rank ?? 0;
export const gigCan = (g) => gigActions(g, { userId: game.user.id, isGM: game.user.isGM, rank: game.user.isGM ? 0 : rank() });
const mine = (id, what) => { const g = visibleGigs().find((x) => x.id === id); if (!g || !gigCan(g).includes(what)) throw new Error('That gig has changed. Nothing was sent.'); return g; };

/* ---- a player ---- */
export async function answerGig(id, answer) {
  const g = mine(id, answer), n = g.said.get(game.user.id)?.n ?? 0;
  await append('gigsay', id, { answer, at: world() }, n, `${playerName(game.user.id)} ${answer === 'in' ? 'is in for' : 'passes on'} ${g.title}.`); return g;
}
export async function shareGig(id, to) {
  const g = mine(id, 'share'); let n = 0; const box = outboxOf(game.user.id);
  while (box?.pages.some((p) => p.flags?.['raven-os-fixer']?.evt?.type === 'gigshare' && p.flags['raven-os-fixer'].evt.orderId === id && p.flags['raven-os-fixer'].evt.rev === n)) n++;
  await append('gigshare', id, { to, at: world() }, n, `${playerName(game.user.id)} tells ${to === 'all' ? 'everyone' : to.map(playerName).join(', ')} about ${g.title}.`); return g;
}
/** One Haggle over the pay. Costs no work hours: it is part of the job. Only he and the GMs hear how it went. null when the player closed the roll. */
export async function haggleGig(id, { ask = false } = {}) {
  const g = mine(id, 'haggle'), t = talker(), actor = game.actors.get(t.actorId), r = await rollHaggle(actor, g.opponent, { ask });
  if (!r) return null; mine(id, 'haggle');
  await append('gigtalk', id, { actorId: actor.id, mine: r.mine, theirs: r.theirs, rank: r.rank, own: true }, 0, `${actor.name} haggled over ${g.title}: ${r.mine} against ${r.theirs}.`);
  const won = r.mine > r.theirs, text = won ? `Won: ${winText(g.danger, r.rank)}, ${(haggled(g.basePay, g.danger, r.rank) - g.basePay).toLocaleString('en-US')}eb extra a head. The crew doesn't hear about it. When the job is done, you say what happens to it.` : `${r.mine === r.theirs ? 'A tie is no deal' : 'No deal'}: the pay stays as it is.`;
  await r.show(text); return text;
}

/** What happens to the extra he haggled out of them: 'keep', 'share', or 'some' with an amount for each of the others. Answers with the gig as it is now. */
export async function splitGig(id, how, each = 0) {
  const g = mine(id, 'split'); if (!SPLITS.includes(how)) throw new Error('Choose what happens to it.'); if (how === 'some' && (!Number.isSafeInteger(each) || each < 1 || each > mostEach(g))) throw new Error(`Each of the others can get 1 to ${mostEach(g).toLocaleString('en-US')}eb.`);
  const next = { ...g, split: { how, each } }, line = splitText(next, { who: playerName(game.user.id), eb: (n) => `${n.toLocaleString('en-US')}eb` });
  if (!(await append('gigsplit', id, { how, each: how === 'some' ? each : 0 }, g.splits, `${g.title}: ${line}`))) throw new Error('That was not saved. Try again.'); return next;
}

/* ---- the GM ---- */
const gm = () => { if (!game.user.isGM) throw new Error('Only a GM can do that.'); };
export async function postGig(data) {
  gm(); const t = readGig(data), now = world(); if (!t) throw new Error('A gig needs a title, a client, a whole number for the pay, and someone to hear about it.');
  if (t.acceptBy && t.acceptBy <= now) throw new Error('"Answer by" has to be still to come.'); if (t.finishBy && t.finishBy <= now) throw new Error('"Finish by" has to be still to come.');
  if (t.acceptBy && t.finishBy && t.finishBy < t.acceptBy) throw new Error('"Finish by" is before "Answer by".');
  const id = foundry.utils.randomID(16); if (!(await append('gig', id, t, 0, `${t.client} offers a gig: ${t.title}, ${t.pay}eb each.`))) throw new Error('The gig was not saved. Try again.');
  const note = String(data.gmNote ?? '').trim().slice(0, 2000); if (note) await append('gmnote', id, { note, by: game.user.id }, 0, 'Private GM note (shown to GMs in the Fixer window).');
  return { id, ...t };
}
export async function editGig(id, { pay, acceptBy, finishBy }) { const g = mine(id, 'edit'); if (!Number.isSafeInteger(pay) || pay < 0) throw new Error('The pay has to be a whole number of eb.'); await append('gigedit', id, { pay, acceptBy: acceptBy ?? null, finishBy: finishBy ?? null }, g.edits, `Terms changed: ${pay}eb each.`); return g; }
/** GM: puts people on a gig who were there but never said so. */
export async function addToGig(id, users) { const g = mine(id, 'add'), who = users.filter((u) => game.users.get(u) && !g.in.includes(u)); if (!who.length) throw new Error('Tick who to add.'); if (!(await append('gigadd', id, { users: who }, g.adds, `${who.map(playerName).join(', ')} added to ${g.title}.`))) throw new Error('That was not saved. Try again.'); return g; }
/** The gig this GM is paying right now. */
let paying = null;
export const expectPayout = (g) => { paying = g.id; };
/**
 * Crew Tools wrote down a payout this GM applied. When it was for a gig, whoever got paid counts as having been on it, and the
 * gig is closed. It takes its record back when a payout fails halfway, so `still` is asked a moment later.
 */
export async function payoutApplied(record, still = () => true, wait = 1500) {
  if (!game.user.isGM || !gigPaidBy(record, gigs(), paying)) return null;
  if (wait) await new Promise((r) => { setTimeout(r, wait); }); if (!still()) return null;
  const g = gigPaidBy(record, gigs(), paying); if (!g) return null; paying = null;
  const more = [...new Set(record.participants.map((p) => p.userId))].filter((u) => game.users.get(u) && !game.users.get(u).isGM && !g.in.includes(u)); if (more.length) await addToGig(g.id, more);
  return setGig(g.id, 'paid');
}
/** GM: 'done', 'failed', 'withdrawn', 'paid', or 'open' again. */
export async function setGig(id, to, note = '') { const g = mine(id, { open: 'reopen', withdrawn: 'withdraw' }[to] ?? to); await append('gigstate', id, { to, note }, g.states, `${g.title}: ${to}. ${note}`.trim()); return g; }
