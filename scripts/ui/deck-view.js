/**
 * ui/deck-view.js — what the Deck pages show, worked out from the views the Classic window already makes (0.20.0). No game calls and no
 * new rules: which page belongs to which app, a GM's buttons by what they do, and the gigs as a queue beside one of them.
 */

/**
 * On Deck the one window is four apps: the Fixer (for a buyer without a Fixer in the family: the Shop), Gigs, and a GM's Requisitions
 * and Merchants. `phone`: the shared Contacts keep a Fixer's merchants, so they are no tab here (Kieran, 2026-12-27). `tabs` are the window's own; this says which of them belong together with the one on screen, and what they are called.
 */
export function placeOf(tab, tabs, { isGM = false, phone = false } = {}) {
  const has = (id) => tabs.some((t) => t.id === id), fixer = has('desk') || has('contacts');
  const [id, title, icon, ids] = tab === 'gigs' ? ['gigs', 'Gigs', 'fa-solid fa-bolt', ['gigs']] : tab === 'merchants' ? ['merchants', 'Merchants', 'fa-solid fa-store', ['merchants']] : isGM ? ['gm', 'Requisitions', 'fa-solid fa-handshake', ['gm']]
    : fixer ? ['fixer', 'Fixer', 'fa-solid fa-handshake', ['desk', 'orders', 'shop', 'watch', ...(phone ? [] : ['contacts'])]] : ['shop', 'Shop', 'fa-solid fa-store', ['shop', 'orders', 'watch']];
  const name = { desk: 'Desk' }, mine = ids.map((x) => tabs.find((t) => t.id === x)).filter(Boolean).map((t) => ({ ...t, label: name[t.id] ?? t.label }));
  return { id, title, icon, tabs: mine.length > 1 ? mine : [] };
}

/* ---------------- a GM steps in ---------------- */
/** What each of a GM's buttons does to the deal: moves it on now, touches price or dealer, makes it wait, or turns it back. */
const GROUP = Object.freeze({ arrive: 'now', stand: 'now', byHand: 'now', approve: 'now', letgo: 'now', 'answer/yes': 'now', 'move/hand': 'now', 'meet/now': 'now',
  asks: 'talk', inParts: 'talk', dealer: 'talk', undealer: 'talk', bid: 'talk', 'move/say': 'talk', resolve: 'talk', withdraw: 'talk', ack: 'talk', 'meet/other': 'talk',
  delay: 'wait', cutOpen: 'wait', keep: 'wait', review: 'wait', 'meet/later': 'wait',
  undo: 'back', takeBack: 'back', stop: 'back', calloff: 'back', closeOrder: 'back', reject: 'back', 'answer/no': 'back', 'move/off': 'back', 'move/shit': 'back', 'move/rob': 'back', 'move/take': 'back', 'move/gone': 'back', 'meet/none': 'back' });
export const TONES = Object.freeze({ now: 'green', talk: 'cyan', wait: 'amber', back: 'red' });
const groupOf = (b) => GROUP[`${b.action}/${b.go ?? ''}`] ?? GROUP[b.action] ?? 'talk';
/** The buttons of a deal that is not on the track, as the Classic card shows them, in the same words. `v` is the order view. */
function plainOnes(v) {
  const c = v.can, B = (action, text, tip = '', more = {}) => ({ action, text, tip, ...more });
  return [c.inparts && B('inParts', `Let ${String(v.customer).split(' ')[0]} take it in parts`, 'They get what is there, and pay for it when they get it.'), c.approve && B('approve', 'Approve'), c.reject && B('reject', "Don't approve"), ...(v.panel ? [] : [
    ...(v.hand?.stand ?? []).map((s) => B('stand', s.text, '', { side: s.side })), c.arrive && B('arrive', 'It arrives now', "Ends the wait for this order only. The campaign date doesn't change."), c.delay && B('delay', 'Delay…', 'Pick a later date, with a reason if you like.'),
    c.letgo && B('letgo', 'Let it go on', 'The deal goes on by itself again.'), v.keepText && B('keep', v.keepText, 'The deal waits for you before anything is paid or handed over.'),
    c.stop && B('stop', 'It never arrives…', 'Ends it: nothing arrives and nothing is paid.'), c.calloff && B('calloff', 'Call it off…', 'Ends the deal before anyone paid. You decide about the hours.'), c.resolve && B('resolve', 'Resolve…'),
    c.withdraw && !c.resolve && B('withdraw', 'Withdraw refund request…'), c.review && B('review', 'Pause for review…'), c.ack && B('ack', 'Mark as reviewed')]),
    c.close && B('closeOrder', v.npc ? 'Withdraw it' : 'Close order')].filter(Boolean);
}
/**
 * A GM's buttons for the selected deal: { decide, steps, back }. `decide` is the one thing the deal waits for the GM with, when it does
 * (yellow); `steps` move it on, talk about it or make it wait; `back` ends or reverses it and stands apart.
 */
export function gmStep(v, waits = false) {
  const all = (v.deal ? [...v.deal.first, ...v.deal.rest, ...(v.can.resolve ? [{ action: 'resolve', text: 'Resolve…', tip: '' }] : [])] : plainOnes(v)).map((b) => ({ ...b, id: v.id, group: groupOf(b), tone: TONES[groupOf(b)] }));
  const decide = waits ? all.find((b) => b.group === 'now') ?? all.find((b) => b.action === 'resolve') ?? null : null, rest = all.filter((b) => b !== decide), rank = ['now', 'talk', 'wait'];
  return { decide, steps: rest.filter((b) => b.group !== 'back').sort((a, b) => rank.indexOf(a.group) - rank.indexOf(b.group)), back: rest.filter((b) => b.group === 'back'), any: all.length > 0 };
}
/** The same for a Fixer's search for a contact. */
export const seekStep = (s) => (!s.ready ? { decide: null, steps: [], back: [], any: false } : { decide: null, any: true, back: [{ action: 'meet', how: 'none', text: 'Nobody bites', tone: 'red', tip: 'They find nobody. That contact can still be found later.' }],
  steps: [{ action: 'meet', how: 'now', text: 'They meet now', tone: 'green', tip: 'Ends the wait for this search only.' }, ...(s.others.length ? [{ action: 'meet', how: 'other', text: 'Someone else…', tone: 'cyan', tip: 'You choose who it is.' }] : []), { action: 'meet', how: 'later', text: 'Delay…', tone: 'amber', tip: 'Pick a later date, with a reason if you like.' }].map((b) => ({ ...b })) });

/* ---------------- gigs as a queue ---------------- */
/** In which part of the list a gig stands: an offer nobody has taken (for a player: that he has not taken), one that is on, or one that is over. */
export const gigPart = (g, isGM) => (g.done && !g.calls ? 'history' : isGM ? (g.in.length || g.calls ? 'active' : 'offers') : g.said === 'in' || (g.calls && !g.can?.in) ? 'active' : 'offers');
const PARTS = Object.freeze([['offers', 'Offers'], ['active', 'Active'], ['history', 'History']]);
/**
 * The gigs beside one of them. `at`: { part, sel, lost } as the window remembers it, changed here: the gig in view stays in view when it
 * moves (accepted: from Offers to Active), and when it is gone nothing is picked. `jump` is one to bring into view.
 */
export function gigDeck(gigs, at, { isGM = false, jump = null, open = false } = {}) {
  const all = gigs.map((g) => ({ ...g, part: gigPart(g, isGM) })), inPart = (p) => all.filter((g) => g.part === p), find = (id) => all.find((g) => g.id === id);
  if (jump && find(jump)) { at.sel = jump; at.part = find(jump).part; at.lost = false; }
  if (at.sel) { const g = find(at.sel); if (g) at.part = g.part; else { at.sel = null; at.lost = true; } }
  if (!at.part) at.part = (PARTS.find(([p]) => p !== 'history' && inPart(p).some((g) => g.calls)) ?? PARTS.find(([p]) => p !== 'history' && inPart(p).length) ?? PARTS[0])[0];
  const list = inPart(at.part); if (!at.sel && !at.lost) at.sel = list[0]?.id ?? null;
  const tone = (g) => (g.cls === 'attention' ? 'red' : g.late ? 'amber' : g.calls ? 'yellow' : g.done ? (g.cls === 'ok' ? 'green' : 'dim') : g.part === 'active' ? 'green' : 'cyan');
  const rows = list.map((g) => ({ id: g.id, img: g.img, title: g.title, client: g.client, pay: g.pay, label: g.label, tone: tone(g), when: g.finish && g.part === 'active' ? `by ${g.finish}` : g.answer ? `answer by ${g.answer}` : null, calls: g.calls, sel: g.id === at.sel })), one = find(at.sel);
  const empty = { offers: isGM ? 'No offers out. Send a gig to a player, a crew or everyone.' : 'No offers right now. When someone in Night City wants you, it shows up here.', active: isGM ? 'Nobody is on a job.' : 'You are not on a job.', history: 'Nothing here yet.' }[at.part];
  return { part: at.part, open, rows, one: one ? { ...one, tone: tone(one), private: !!(one.haggle || one.split?.text || one.tryIt) } : null, seg: PARTS.map(([value, label]) => ({ value, label, on: value === at.part, n: value === 'history' ? 0 : inPart(value).length })), empty, pick: rows.length ? (at.lost ? 'That gig is no longer here. Pick one on the left.' : 'Pick a gig on the left.') : empty };
}
