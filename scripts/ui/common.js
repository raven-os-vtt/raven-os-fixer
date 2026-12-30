/**
 * ui/common.js — the words and small questions every page of the Fixer window uses.
 */
import { dealTrack } from '../foundry/config.js';
import { spanText } from '../core/transit.js';
import { eyeOf } from '../foundry/watch.js';
import { STATE } from '../core/orders.js';
import { stage } from '../core/deal.js';

export const eb = (n) => `${Number(n).toLocaleString('en-US')}eb`;
/** "Ivars'", "Cog's". */
export const poss = (n) => `${n}${/s$/i.test(n) ? "'" : "'s"}`;
export const esc = (t) => foundry.utils.escapeHTML(String(t ?? ''));
/** Something a Fixer gets for himself. */
export const selfOrder = (o) => !!o.fixerUserId && o.fixerUserId === o.customerUserId;
export const mineNow = (v) => !!(v.can.accept || v.can.receive || v.can.got || v.can['out-yes']);
export const world = () => Number(game.time?.worldTime) || 0;
/** Until the Fixer sends the job, the deal shown is the one picked on screen. */
export const OPEN_FOR_DEAL = new Set([STATE.REQUESTED, STATE.ACCEPTED, STATE.REVISED, STATE.APPROVAL]);
/** In a list: what this person can do something about, then what is still going on, then what is done. Newest first within each. */
export const DONE = new Set([STATE.DELIVERED, STATE.DECLINED, STATE.CANCELLED, STATE.REFUNDED, STATE.RESOLVED, STATE.ENDED]);
export const openFirst = (list) => { const rank = (v) => (v.can.accept || v.can.receive || v.can.got || v.can.give || v.can.bring || v.can.buy || v.can.fine || v.can['out-yes'] ? 0 : v.done ? 2 : 1); return list.map((v, i) => [v, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(([v]) => v); };
export const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
export const cap1 = (t) => (t ? t[0].toUpperCase() + t.slice(1) : t);
/** When it is there, said on its own: the work hours come first, and what is ordered travels after them. */
export const spanless = (h) => (h ? `here ${spanText(h)} after the work` : 'here once the work is done');
/** The same behind the hours it takes: "2.5h of work, then here in a day". */
export const workThen = (hours, h) => `${hours}, then here ${h ? `in ${spanText(h)}` : 'at once'}`;
/** What a reset gives back, added up per person: someone who paid and was paid the same reads nothing. */
export const added = (adjust) => { const by = new Map(); for (const x of adjust ?? []) { const k = `${x.actorId}/${x.kind}/${x.kind === 'goods' ? `${x.name}${x.back ? '/back' : ''}` : ''}`; by.set(k, { ...x, amount: (by.get(k)?.amount ?? 0) + x.amount }); } return [...by.values()].filter((x) => x.amount); };
export const lines0 = (o, isGM, who, mine) => { const l = added(o.refund?.adjust).filter((x) => isGM || mine(x.actorId) || x.back).map((x) => x.back && x.place ? backText(isGM ? x : { ...x, from: null }) : `${isGM ? `${who(x.actorId)}: ` : ''}${x.kind === 'eb' ? `${x.amount > 0 ? '+' : '−'}${eb(Math.abs(x.amount))}` : x.kind === 'goods' ? `−${x.amount} × ${x.name}` : `+${x.amount}h of work`}`); return l.length ? `${l.join('; ')}.` : ''; };
/** What the state of a gig means, for when someone points at it. */
export const GIG_TIP = { 'Done, not paid yet': 'The job is over. The GM still has to pay everyone who was in.', Failed: 'It went wrong. Nobody is paid.', 'Called off': 'The client no longer wants it.', Paid: 'The job is over and everyone has their pay.', 'Nobody took it': 'The date to answer has passed and nobody said yes.', 'Past its date': 'It should have been finished by now. The GM decides what that means.', 'Under way': 'At least one of them said yes.', Offered: 'It is out there. Nobody has to answer yet.', "You're in": 'You said yes. You get paid when it is done.', 'You passed': 'You said no. You can still change your mind while it is open.', 'Too late to join': 'The date to answer has passed.' };
/** What the state of an order means. A deal on the track is told by where it is. */
export const orderTip = (o) => { const at = stage(o); if (at) return { way: 'The work is done. The goods are on their way to the Fixer.', found: 'The dealer has it and waits for the Fixer.', dealer: 'The money is on the table. The dealer decides.', has: 'The Fixer has bought it and carries it.', ready: o.npc ? 'The Fixer is with the client, who has to agree to what is asked.' : 'The Fixer has it ready. The buyer pays with a click.', paid: 'Both said yes. It changes hands.', held: 'Something is in the way. It goes on by itself when that clears.' }[at];
  return { requested: 'Asked for. The Fixer has not answered yet.', accepted: 'The Fixer took it and still has to get it.', revised: 'The Fixer asks another price. The buyer has to answer.', ready: 'Agreed. It goes on by itself.', settling: 'It is being carried out.', delivered: 'Finished: paid and handed over.', approval: 'A GM has to say yes first.', declined: 'Turned down. Nothing was paid.', cancelled: 'Called off before it started. Nothing was paid.', attention: 'Something does not add up. A GM has to look.', review: 'A GM stopped it to have a look.', reconcile: 'It stopped halfway. A GM has to decide.', refunding: 'A GM is giving everything back.', refunded: 'Taken back: everyone has what they had.', resolved: 'Closed by a GM by hand.', ended: 'It came to nothing.' }[o.state] ?? ''; };
/** Will this order run on the deal track, or does it already? */
export const onTrack = (o) => !!o.track || (o.live && !o.claim && !!o.fixerActorId && o.fixerActorId !== o.customerActorId && dealTrack());
/** Something of his own went back to its place. */
export const backText = (x) => x.stays ? `${x.amount} × ${x.name} stays where it is now${x.place ? ` (${x.place})` : ''}` : x.from ? `${x.amount} × ${x.name}: from ${x.from} back to ${x.place ?? 'where it was'}` : `${x.amount} × ${x.name} back ${x.place ? `where it was (${x.place})` : 'where it was'}`;
export const over0 = (o) => o.state === STATE.DELIVERED && !o.result?.simulated;
/** The things he has picked “Keep an eye out” for and is not watching yet, or that came back to him since. */
export const eyesOf = (D) => [...new Set(D.open.filter((l) => D.picks.get(l.key)?.key === 'eye').map((l) => l.id))].filter((part) => { const w = eyeOf(D.id, part); return !w || w.came; });
