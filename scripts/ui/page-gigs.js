/**
 * ui/page-gigs.js — gigs: a job the crew is sent on.
 */
import { gmNotes } from '../foundry/store.js';
import { etaText } from '../core/transit.js';
import { DANGER, gigDone, winText, gigPot, splitText, mostEach } from '../core/gigs.js';
import { visibleGigs, gigCan, answerGig, haggleGig, setGig, addToGig, splitGig, expectPayout, playerName, talker } from '../foundry/gigs.js';
import { gigForm, gigEditForm, shareForm, addForm, someForm, unaware } from './gig-form.js';
import { fillGigPayout } from '../foundry/payout.js';
import { eb, world, plural, GIG_TIP } from './common.js';

const { DialogV2 } = foundry.applications.api;

/** What the page shows. Part of the window (app.js): `this` is the window. */
export const gigsView = {
  /** A gig as this person sees it. */
  _gigView(g, isGM) {
    const can = Object.fromEntries(gigCan(g).map((a) => [a, true])), said = g.said.get(game.user.id)?.answer ?? null, now = world(), when = (at) => (at ? etaText({ at }, now).replace('(now)', '(past)') : null), done = gigDone(g), t = talker();
    const label = { done: 'Done, not paid yet', failed: 'Failed', withdrawn: 'Called off', paid: 'Paid' }[g.state] ?? (g.expired ? 'Nobody took it' : g.late ? 'Past its date' : isGM ? (g.in.length ? 'Under way' : 'Offered') : said === 'in' ? "You're in" : said === 'out' ? 'You passed' : g.shut ? 'Too late to join' : 'Offered');
    const cls = g.state === 'paid' ? 'ok' : g.state === 'failed' ? 'attention' : g.state === 'done' || g.late ? 'waiting' : said === 'in' || g.in.length ? 'fixer' : '';
    // Whoever haggled and the GM know how it went; for everyone else the pay is what the client offered. (Before 0.16.0 it was everyone's.)
    const his = g.haggle?.by === game.user.id, told = !!g.haggle && (!g.haggle.own || isGM || his), him = his ? 'You' : g.haggle ? playerName(g.haggle.by) : '', pot = gigPot(g);
    const h = told ? { won: g.haggle.won, text: `${him} haggled with ${g.opponent.label}: ${g.haggle.mine} against ${g.haggle.theirs}. ${!g.haggle.won ? 'No deal: the pay stays as it was.' : !g.haggle.own ? `Won: ${eb(g.pay)} each instead of ${eb(g.basePay)}.` : `Won: ${eb(g.extra)} extra a head${pot ? `, ${eb(pot)} in all` : ''}. Only ${his ? 'you and the GM know' : `${him} and the GMs know`}.`}` } : null;
    const split = told && g.extra && pot && ['open', 'done', 'paid'].includes(g.state) ? { ask: !!can.split, how: g.split?.how ?? null, all: eb(pot), each: eb(g.extra), some: can.split && mostEach(g) > 0,
      text: g.state === 'open' ? (his ? 'When the job is done, you say what happens to it.' : null) : g.split || g.over ? splitText(g, { me: his, who: him, eb }) : his ? `What happens to the extra ${eb(pot)}? If you say nothing, you keep it.` : `${him} hasn't said yet what happens to the extra ${eb(pot)}. Until then it all goes to ${him}.` } : null;
    const far = can.share ? unaware(g) : { crew: [], rest: [] }, others = isGM ? game.users.filter((u) => !u.isGM && (g.all || g.knows.has(u.id)) && !g.said.has(u.id)).map((u) => playerName(u.id)) : [], teller = g.told.get(game.user.id);
    return { id: g.id, done, said, calls: isGM ? !done && (g.state === 'done' || g.late) : (!!can.in && !said) || (!!can.split && !g.split), title: g.title, client: g.client, pitch: g.pitch, danger: DANGER[g.danger].label, hot: g.danger === 'dangerous', pay: eb(g.pay), label, cls, can, jump: this.jumpTo === `gig-${g.id}`,
      answer: g.state === 'open' ? when(g.acceptBy) : null, finish: g.state === 'open' ? when(g.finishBy) : null, late: g.late, in: g.in.map((u) => ({ who: u === game.user.id ? 'You' : playerName(u) })), out: isGM ? g.out.map((u) => ({ who: playerName(u) })) : [], quiet: others.map((who) => ({ who })), reach: isGM ? (g.all ? 'Everyone knows about it.' : `${[...g.knows].map(playerName).join(', ')} ${g.knows.size === 1 ? 'knows' : 'know'} about it.`) : teller ? `${playerName(teller)} told you about it.` : null,
      note: g.note, haggle: h, haggles: h ? [h] : [], split, tries: can.haggle ? [{ action: 'gigHaggle', id: g.id, who: g.opponent.label.replace(/^(An?|The) /, (x) => x.toLowerCase()), win: `${winText(g.danger, t?.rank ?? 0)}, a head`, lose: 'the pay stays as it was', rule: 'One try for this gig · no work hours · COOL + Trading + Operator Rank · you say who gets the extra when the job is done', button: 'Haggle', title: 'Ctrl-click to add LUCK or a modifier.' }] : [],
      tryIt: can.haggle ? { text: `Haggle · win ${winText(g.danger, t?.rank ?? 0)}`, title: `Roll against ${g.opponent.label} for more pay a head. Only you and the GM see how it goes, and when the job is done you say who gets it. Once for this gig, and it costs no work hours. Ctrl-click to add LUCK or a modifier.` } : null, priv: isGM ? gmNotes(g.id).map((n) => n.text) : [], img: g.img, tellCrew: far.crew.length > 0, tellOther: !far.crew.length && far.rest.length > 0,
      dangerTip: `How dangerous it is: ${DANGER[g.danger].label.toLowerCase()} work usually pays ${eb(DANGER[g.danger].pay)} each.`, tip: GIG_TIP[label] ?? '' };
  },
};
/** What its buttons do. `this` is the window. */
export const gigsDoes = {
  /* ---- gigs ---- */
  gigNew() { return this._do(async () => { const g = await gigForm(); return g ? `${g.title} is out. ${g.to === 'all' ? 'Everyone' : plural(g.to.length, 'player')} can answer.` : undefined; }); },
  gigSay(ev, el) { return this._do(async () => { const yes = el.dataset.action === 'gigIn', g = await answerGig(el.dataset.id, yes ? 'in' : 'out'); return yes ? `You're in for ${g.title}: ${eb(g.pay)}.` : `You pass on ${g.title}.`; }); },
  gigShare(ev, el) { return this._do(async () => { const g = visibleGigs().find((x) => x.id === el.dataset.id); if (!g) throw new Error('That gig is gone.'); const to = await shareForm(g); return to ? `You told ${to.map(playerName).join(', ')} about ${g.title}.` : undefined; }); },
  gigHaggle(ev, el) { return this._do(async () => (await haggleGig(el.dataset.id, { ask: !!(ev?.ctrlKey || ev?.metaKey) })) ?? 'No roll was made.'); },
  gigEdit(ev, el) { return this._do(async () => { const g = visibleGigs().find((x) => x.id === el.dataset.id); if (!g) throw new Error('That gig is gone.'); return (await gigEditForm(g)) ? `${g.title}: the terms are changed, and they are told.` : undefined; }); },
  gigSet(ev, el) { const to = el.dataset.to; return this._do(async () => { let note = ''; if (to === 'failed' || to === 'withdrawn') { note = await DialogV2.prompt({ window: { title: to === 'failed' ? 'It failed' : 'Call it off' }, classes: ['ros', 'rfx'], position: { width: 420 }, rejectClose: false, content: '<div class="ros-root ros-pad rfx-form"><label>What the players hear about it<input type="text" name="why" maxlength="300" autocomplete="off" autofocus></label></div>', ok: { label: to === 'failed' ? 'It failed' : 'Call it off', class: 'rfx-go', callback: (_e, b) => b.form.elements.why.value.trim() } }); if (note === null || note === undefined) return; }
    const g = await setGig(el.dataset.id, to, note); return { done: `${g.title} is closed. Now pay the crew.`, failed: `${g.title} is closed as failed.`, withdrawn: `${g.title} is called off.`, paid: `${g.title} is paid and closed.`, open: `${g.title} is on again.` }[to]; }); },
  /** GM: Crew Tools' own payout window, with this gig filled in. Nothing is paid until the GM applies it there. */
  gigPay(ev, el) { return this._do(async () => { const g = visibleGigs().find((x) => x.id === el.dataset.id), fill = game.modules.get('raven-os-interface-core')?.api?.payout?.fill; if (!g) throw new Error('That gig is gone.'); if (!fill) throw new Error('Pay them in Crew Tools\' payout window, then press "Already paid".');
    expectPayout(g); await fillGigPayout(g, fill); const by = g.extra ? playerName(g.haggle.by) : null;
    return `${by ? `${splitText(g, { who: by, eb })} That is filled in. ` : ''}Check the payout and apply it. The gig closes by itself.`; }); },
  /** The Fixer says what happens to what he haggled out of the client. Until they are paid he can change his mind. */
  gigSplit(ev, el) { const how = el.dataset.how; return this._do(async () => { const g = visibleGigs().find((x) => x.id === el.dataset.id); if (!g) throw new Error('That gig is gone.');
    const each = how === 'some' ? await someForm(g) : 0; if (each === null) return; const now = await splitGig(g.id, how, each); return splitText(now, { me: true, eb }); }); },
  /** GM: people who were there but never pressed "I'm in". */
  gigAdd(ev, el) { return this._do(async () => { const g = visibleGigs().find((x) => x.id === el.dataset.id); if (!g) throw new Error('That gig is gone.'); const users = await addForm(g); if (!users) return; await addToGig(g.id, users); return `${users.map(playerName).join(', ')} ${users.length === 1 ? 'is' : 'are'} in for ${g.title}.`; }); },
  gigPick(ev, el) { Object.assign(this.gigAt, { sel: el.dataset.id, lost: false }); this.deckOpen = true; this.status = ''; this.render(); },
  gigPart(ev, el) { Object.assign(this.gigAt, { part: el.dataset.on, sel: null, lost: false }); this.deckOpen = false; this.status = ''; this.render(); },
};
