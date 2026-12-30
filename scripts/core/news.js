/**
 * core/news.js (pure). What happened to this player since they last looked: goods that arrived, a contact who said yes, an order
 * that came to nothing. Worked out from the records, so it is right after a night offline as well. Times are the server's.
 */
import { STATE } from './orders.js';
import { stage, dealerLine, dealerPrice, paidDealer } from './deal.js';
import { withAll, isList, lineText } from './requisition.js';

/** Dealers of one job who have what he ordered there: one card for all of them. */
function foundAll(o, there, { name, eb }) {
  const goods = there.flatMap((b) => b.lines), sum = there.reduce((n, b) => n + dealerPrice(b), 0), one = there.length === 1;
  return { id: `found-${o.id}`, at: Math.max(...there.map((b) => b.foundAt)), kind: 'found', actorId: o.fixerActorId, tab: 'desk', orderId: o.id, img: there[0].line.img, uuid: there[0].line.uuid, preview: false, go: 'Go see them',
    title: one ? goods.map(lineText).join(', ') : `${there.length} dealers have what you ordered`, text: one ? `“${dealerLine(there[0])}”` : null,
    extra: `${one ? '' : `${goods.map(lineText).join(', ')}. `}${eb(sum)}${one ? '' : ' in all'}, from your own pocket. For ${o.npc ? o.npc.name : name(o.customerActorId)}.` };
}
/** Oldest first: [{ id, kind: 'arrived' | 'sold' | 'lost' | 'contact', at, title, text, img?, uuid?, orderId?, merchantId?, actorId, preview }]. `since`: only what is newer. */
export function newsFor({ orders = [], contacts = [] }, { userId, actorIds = [], since = 0, name, merchant, eb, goods = () => null }) {
  const out = [], mine = new Set(actorIds);
  for (const o of withAll(orders)) {
    const job = o.jobId ? orders.find((x) => x.id === o.jobId) : null, item = o.of || o.jobId ? o.lines.map(lineText).join(', ') : `${o.line.name}${o.line.qty > 1 ? ` ×${o.line.qty}` : ''}`, base = { id: `order-${o.id}`, at: o.updated, title: item, img: o.line.img, uuid: o.line.uuid, orderId: o.of ?? o.jobId ?? o.id, preview: !!o.result?.simulated };
    const buyer = o.customerUserId === userId, fixer = o.fixerUserId === userId;
    if (!buyer && !fixer) continue; if (o.of && (o.state === STATE.DELIVERED || ['stopped', 'walked'].includes(o.ended?.how))) continue; // told with the whole job
    if (job && (o.ended?.how === 'back' || (fixer && o.state === STATE.DELIVERED && job.state === STATE.DELIVERED && job.drops.filter((d) => d.state === STATE.DELIVERED).at(-1)?.id === o.id))) continue; // the last delivery is told with the job
    if (buyer && o.parts && o.state === STATE.DELIVERED) continue; // he has heard of each delivery
    if (fixer && isList(o)) { const there = o.buys.filter((b) => stage(b) === 'found' && b.foundAt); if (there.length) out.push(foundAll(o, there, { name, eb })); } // one card for the job, however many dealers wait
    if (o.of && stage(o) === 'found') continue;
    const at = stage(o), other = o.npc ? o.npc.name : name(buyer ? o.fixerActorId : o.customerActorId);
    const g = at === 'ready' && buyer ? goods(o) : null; if (g === 'bad' || g === 'hand') continue; // no "Pay" on a card while something can't be found
    if (at === 'ready' && buyer) { out.push({ ...base, id: `ready-${o.id}`, at: o.hands.fixer.at, kind: 'ready', actorId: o.customerActorId, tab: 'orders', go: `Pay ${eb(o.charge)}`, text: `${other} has ${job ? 'this part' : o.lines ? 'all of it' : 'it'} for you.` }); continue; }
    if (at === 'found' && fixer && o.foundAt) { out.push({ ...base, id: `found-${o.id}`, at: o.foundAt, kind: 'found', actorId: o.fixerActorId, tab: 'desk', go: 'Go see them', text: `“${dealerLine(o)}”`, extra: `${eb(dealerPrice(o))}, from your own pocket. For ${other}.` }); continue; }
    if (o.state === STATE.ENDED) { if (o.ended?.by !== 'fixer' || buyer) out.push({ ...base, kind: 'lost', actorId: buyer ? o.customerActorId : o.fixerActorId, tab: buyer ? 'orders' : 'desk', text: buyer ? (o.tally?.money.paid ? `You paid ${eb(o.tally.money.paid)} for what you got.` : 'You paid nothing.') : o.ended?.note ? `“${o.ended.note}”` : 'The deal is off.' }); continue; }
    if (o.state === STATE.DELIVERED && job && !buyer) { out.push({ ...base, kind: 'sold', actorId: o.fixerActorId, tab: 'desk', text: `${other} paid ${eb(o.charge)} for this part.` }); continue; }
    if (o.state === STATE.DELIVERED && o.track && !buyer) { const made = (o.result?.charge ?? 0) - paidDealer(o); out.push({ ...base, kind: 'sold', actorId: o.fixerActorId, tab: 'desk', text: `${other} paid ${eb(o.result?.charge ?? 0)}. ${made > 0 ? `You made ${eb(made)}.` : made < 0 ? `It cost you ${eb(-made)}.` : 'You broke even.'}` }); continue; }
    if (o.state === STATE.DELIVERED && o.track && buyer) { const p = o.result?.place; out.push({ ...base, kind: 'arrived', actorId: o.customerActorId, tab: 'orders', text: `${p?.at === 'place' ? `Waiting for you ${p.how ?? 'in'} ${p.name}.` : `Yours. ${name(o.customerActorId).split(' ')[0]} has it.`} ${eb(o.result?.charge ?? 0)} paid.` }); continue; }
    if (o.state === STATE.DELIVERED) {
      if (buyer) out.push({ ...base, kind: 'arrived', actorId: o.customerActorId, tab: 'orders', text: o.result?.simulated ? `A preview: for real it would be in ${name(o.customerActorId)}'s inventory now. No money moved.` : `In ${name(o.customerActorId)}'s inventory. ${eb(o.result?.charge ?? o.charge ?? 0)} paid.` });
      else out.push({ ...base, kind: 'sold', actorId: o.fixerActorId, tab: 'desk', text: `${o.npc ? o.npc.name : name(o.customerActorId)} has it${o.result?.simulated ? ' (preview, nothing moved)' : `. ${eb(o.result?.charge ?? 0)} paid`}.` });
    } else if ((o.state === STATE.DECLINED || o.state === STATE.CANCELLED) && o.eta && o.reason && !/^Revised offer/.test(o.reason)) out.push({ ...base, kind: 'lost', actorId: buyer ? o.customerActorId : o.fixerActorId, tab: buyer ? 'orders' : 'desk', text: o.reason });
  }
  for (const c of contacts) {
    if (!mine.has(c.actorId) || (c.book !== undefined && !(c.met.preview && !c.met.live && !c.granted))) continue; // someone in Contacts calls by themselves
    const at = Math.max(c.metAt.live ?? 0, c.metAt.preview ?? 0, c.grantedAt ?? 0), m = at ? merchant(c.merchantId) : null; if (!m) continue;
    out.push({ id: `contact-${c.id}`, kind: 'contact', at, title: m.name, text: m.hello, who: m.who, trade: m.trade, merchantId: c.merchantId, actorId: c.actorId, tab: 'contacts', preview: !c.granted && !c.met.live });
  }
  return out.filter((n) => n.at > since).sort((a, b) => a.at - b.at);
}
