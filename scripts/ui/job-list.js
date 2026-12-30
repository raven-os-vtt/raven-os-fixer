/**
 * ui/job-list.js — a requisition for several things: each line with its own source, sent as a whole or in parts.
 */
import { MOD, supplier as supplierOpponent, leadTable } from '../foundry/config.js';
import { cached } from '../foundry/catalogue.js';
import { operatorRank } from '../foundry/crew.js';
import { rateText } from '../core/delivery.js';
import { append, appendNext, allOrders, findOrder } from '../foundry/store.js';
import { executorOnline, gmInParts, gmCut, gmTakeBack, cutText } from '../foundry/executor.js';
import { categoryOf } from '../core/prices.js';
import { spendHours, DEFAULT_ACTIVITIES } from '../core/hours.js';
import { merchantById } from '../foundry/merchants.js';
import { tradeOf, levelLabel, knows, leftOf } from '../core/merchants.js';
import { etaText, leadHours, leadOf, spanText } from '../core/transit.js';
import { trusts } from '../foundry/people.js';
import { ownSome } from '../foundry/own.js';
import { eyeOf, eyeKept, lookNow } from '../foundry/watch.js';
import { ownText, special } from '../core/own.js';
import { downtimeStatus } from '../foundry/downtime.js';
import { STATE, WAIT, actionsFor, goodsPay, haggledPay, handoffsOf, inTransit } from '../core/orders.js';
import { rollHaggle } from '../foundry/haggle.js';
import { saleAfter, buyDeal, coversList, triedWith } from '../core/haggle.js';
import { isList, lineText, unitsIn, isOpenSupplier, liveDrop, dropGiven } from '../core/requisition.js';
import { openLines, canChoose, termsFor, canList, dropTerms, bonusOpen, openUnits } from '../core/job.js';
import { draftOf, lockOf, lineState, lotState, sumsOf, dropsText, supplierTalk, otherTries, sharesOf, sellerName, dealerOf, goodsText, goodsBrief } from './list-view.js';
import { noLists } from '../foundry/lists.js';
import { beyondReach } from '../core/settlement.js';
import { dealView, endedText } from './deal-view.js';
import { gmStep } from './deck-view.js';
import { dealerPrice, paidDealer, stage } from '../core/deal.js';
import { whereIs, lotsNow } from '../foundry/goods.js';
import { restingJobs } from '../foundry/console.js';
import { eb, esc, world, DONE, plural, cap1, spanless, workThen, eyesOf } from './common.js';

const { DialogV2 } = foundry.applications.api;

/** What the page shows. Part of the window (app.js): `this` is the window. */
export const listView = {
  /** Who has some of it but not enough: a shelf, or a place of his own. Each with how many (`some`). `others`: what the other parts of this thing take already: { w, qty }. */
  _someOf(o, l, others = []) {
    const one = this._lineNow(o, l), M = this.market, product = cached().find((p) => p.uuid === l.uuid); if (!product || l.qty < 2) return []; const cap = beyondReach(one.line.unitPrice, operatorRank(game.actors.get(o.fixerActorId)));
    return [...ownSome(one, product).filter((c) => !others.some((x) => x.w?.kind === 'own' && x.w.from === c.from)).map((c) => ({ ...c, text: `${c.some} of the ${l.qty} ${c.some > 1 ? 'are' : 'is'} ${c.place}`, lead: 'ready at once' })), ...(M?.list ?? []).flatMap((m) => {
      if (tradeOf(product) !== m.trade || !knows(M.contacts.find((c) => c.merchantId === m.id && c.actorId === o.fixerActorId), o.live)) return []; const at = M.shelves.get(m.id)?.find((x) => x.uuid === l.uuid), some = at ? leftOf(at, m.id, M.week, M.orders) - others.filter((x) => x.w?.kind === 'shelf' && x.w.merchantId === m.id).reduce((n, x) => n + x.qty, 0) : 0;
      return some < 1 || some >= l.qty ? [] : [{ kind: 'shelf', key: `shelf:${m.id}`, some, merchantId: m.id, week: M.week, name: m.name, text: `${m.name} has ${some} of the ${l.qty}`, no: cap === null || trusts(o.fixerActorId, m.id) ? null : `And won't part with it: ${m.name} sells a piece like this only to somebody they trust.` }]; })];
  },
  /** He takes the few there are: they are a part of their own, and he keeps an eye out for the rest. */
  _takeSome(o, l, slot, n, key) {
    const D = this._draft(o), mine = D.open.filter((x) => x.id === l.id), at = mine[slot]; if (!at || n >= at.qty || n < 1) return; const list = mine.map((x) => ({ n: x.qty, key: this.picks.get(`${o.id}/${x.key}`) ?? D.picks.get(x.key)?.key })), rest = at.qty - n;
    list[slot] = { n, key }; const other = list.find((x, k) => k !== slot && ['eye', 'later'].includes(x.key)); if (other) other.n += rest; else list.push({ n: rest, key: this._mayWatch(o) ? 'eye' : 'later' });
    list.forEach((x, k) => { const name = `${o.id}/${l.id}${k ? `#${k}` : ''}`; if (x.key) this.picks.set(name, x.key); else this.picks.delete(name); }); this.splits.set(`${o.id}/${l.id}`, list.map((x) => x.n));
  },
  /** The terms with the client as he has set them here. Once something is locked in they are fixed. */
  _listTerms(o) {
    if (!o.npc) return { handoff: null, met: false, rate: null, total: Math.min(this.less.get(o.id) ?? o.authorizedTotal, o.authorizedTotal) };
    const kinds = handoffsOf(o.npc), handoff = kinds.includes(this.way.get(o.id)) ? this.way.get(o.id) : kinds[0], t = { handoff, met: !o.parts && this.met.has(o.id) && o.npc.bonus > 0, rate: handoff === 'delivery' ? this._rateFor(o) : null }; // in parts the bonus is said at the delivery that earns it
    return { ...t, total: termsFor(o, t).charge };
  },
  _listView(o, can, { isGM, online, why, first, userOf }) {
    const his = !isGM && o.fixerUserId === game.user.id, me = isGM ? 'gm' : his ? 'fixer' : 'customer', fixer = first(o.fixerActorId), over = DONE.has(o.state), talking = his && (can.take || can.handover || can.fulfil), choose = his && (talking || canChoose(o)) && openLines(o).length > 0;
    const D = choose ? this._draft(o) : null, goods = o.npc ? goodsPay(o) : Math.min(o.charge ?? o.authorizedTotal, this.less.get(o.id) ?? o.authorizedTotal), shares = sharesOf(o, goods), shopOf = (s) => this._shopOf(s), spots = o.state === STATE.SETTLING ? whereIs(me === 'customer' ? findOrder(o.id) ?? o : o).all ?? [] : [], G = !over && o.state === STATE.SETTLING && !o.steps.wallet && (o.steps.stock || (me !== 'customer' && spots.length)) ? this._goodsOf(o, me) : null, when = (eta) => etaText(eta, world());
    const items = o.lines.map((l) => {
      const mine = D?.open.filter((x) => x.id === l.id) ?? [], w = mine.length ? D.picks.get(l.id) : null, ways = mine.length ? D.ways.get(l.id) : null, key = `${o.id}/${l.id}`, opens = !!ways;
      const wayText = opens ? mine.length > 1 ? mine.map((x) => `${x.qty}: ${this._wayText(o, x, D.picks.get(x.key), D.ways.get(x.key), D.draft.find((b) => b.lines.some((y) => y.id === l.id && y.source.kind === D.picks.get(x.key)?.kind)))}`).join(' · ') : this._wayText(o, mine[0], w, ways, D.draft.find((b) => b.lines.some((x) => x.id === l.id))) : null, partly = lotState(o, l, { me, fixer, shopOf, when, why, wayText: mine.length === 1 && w?.key === 'later' ? null : wayText }), seen = opens && this._mayWatch(o) ? eyeOf(o.id, l.id) : null, kept = me !== 'fixer' && !over && eyeKept(o, l.id) ? openLines(o).find((x) => x.id === l.id)?.qty ?? 0 : 0;
      const g = G?.lines.get(l.id), lost = g && !g.ok && !o.parts && (o.steps.stock || spots.some((x) => x.piece.line.id === l.id)) && !o.hands.customer?.got; // what has been brought and is not (all) there: in numbers, and where the rest is
      const st = over ? { text: '', tone: '', done: false, note: null } : lost ? { text: cap1(g.text), tone: 'amber', done: false, note: null } : me === 'customer' ? (g?.mine && o.steps.stock ? { text: 'You have it', tone: 'green', done: true } : o.have?.includes(l.id) ? { text: `${fixer} has it`, tone: 'green', done: true } : { text: o.claim ? 'Not there yet' : '', tone: 'dim', done: false }) : lineState(o, l, { me, fixer, shopOf, when, why, w, wayText, spot: spots.find((x) => x.piece.line.id === l.id) });
      if (kept) st.note = `${fixer} is keeping an eye out for ${kept > 1 ? kept : 'one'}.`; // that he does, and nothing about how, where or whom he told
      else if (seen?.hit && !seen.came) st.note = `A way opened: ${seen.hit}`; else if (seen?.gone) st.note = 'This is not sold here any more, so nothing can turn up.';
      if (st.text === 'you keep an eye out') st.text = cap1(st.text);
      return { id: key, watch: seen ? { id: seen.id, hit: !!seen.hit || seen.came, known: !seen.hit && seen.there.length ? `You know about: ${seen.there.map((x) => x.where).join(', ')}.` : null } : null, uuid: l.uuid, name: l.qty > 1 ? `${l.qty} × ${l.name}` : l.name, img: l.img, price: eb(shares.get(l.id)), ...st, ...(partly && !lost ? { text: '', tone: st.tone, done: partly.done, lots: partly.lots } : {}), opens, open: opens && this.itemOpen.has(key), places: opens && this.itemOpen.has(key) ? mine.map((x, k) => ({ ...this._lineSources(o, x, D.ways.get(x.key), D.picks.get(x.key), mine.filter((y) => y !== x).map((y) => ({ w: D.picks.get(y.key), qty: y.qty })), D), id: `${o.id}/${x.key}`, of: key, k, qty: x.qty, many: mine.length > 1, last: k === mine.length - 1 })) : null, more: opens && mine.length < Math.min(l.qty, 9) && mine.reduce((n, x) => n + x.qty, 0) > mine.length ? { id: key, name: l.name } : null, exact: me === 'customer' ? this._exactLine(o, l) : null };
    });
    const list = { id: o.id, below: !choose && !over && (!!o.steps.stock || !!can['out-yes'] || !!can.accept || [STATE.REVIEW, STATE.RECONCILE, STATE.ATTENTION].includes(o.state)), says: [me === 'customer' ? 'What you asked for' : 'What they want', over ? 'Agreed' : me === 'customer' ? 'You pay' : 'They pay'], goods: goodsBrief(o.lines), one: o.lines.length === 1, items, talking, choose, buys: me === 'customer' ? [] : o.buys.map((b) => this._buyCard(o, b, { me, isGM, online, why, fixer, shopOf })).filter(Boolean), haggle: null, bar: null, parts: o.parts, sums: sumsOf(o, { me, eb }), handed: o.drops.map((d, k) => ({ d, k })).filter(({ d }) => d.state !== STATE.CANCELLED && !(liveDrop(o)?.id === d.id && d.state !== STATE.ENDED && ![STATE.REVIEW, STATE.RECONCILE, STATE.ATTENTION].includes(d.state))).map(({ d }) => this._dropRow(o, d, isGM)).filter(Boolean), deliver: can.deliver ? this._deliverView(o) : null };
    if (isGM) { const lines = [...(o.haggle.sale ? [{ won: o.haggle.sale.won, text: `${fixer} haggled with ${o.npc.name}: ${o.haggle.sale.mine} against ${o.haggle.sale.theirs}. ${o.haggle.sale.won ? `Won: ${eb(haggledPay(o))} for the goods.` : 'No deal.'}` }] : []), ...Object.values(o.tries).map((t) => ({ won: t.won, text: `${fixer} haggled with ${sellerName(t.supplier, shopOf(t.supplier))}: ${t.mine} against ${t.theirs}. ${t.won ? 'Won.' : 'No deal.'}` }))]; if (lines.length) list.haggle = { lines, tries: [], picks: [] }; }
    list.needs = his && !over && ((choose && !openLines(o).every((l) => { const w = this._mayWatch(o) ? eyeOf(o.id, l.id) : null; return w && !w.hit && !w.came; })) || !!list.deliver || list.buys.some((b) => b.hot || b.back));
    if (choose && this._mayWatch(o)) { const open = openLines(o).map((l) => eyeOf(o.id, l.id)); list.eyes = { hits: open.filter((w) => w?.hit && !w.came).map((w) => `${o.lines.length > 1 ? `${w.item.name}: ` : ''}${w.hit}`), rests: restingJobs().has(o.id) }; }
    if (!choose) { if (his && (Object.keys(o.tries).length || o.haggle.sale)) list.haggle = { lines: [...(o.haggle.sale ? [this._saleLine(o)] : []), ...Object.values(o.tries).map((t) => ({ won: t.won, text: `You haggled with ${sellerName(t.supplier, shopOf(t.supplier))}: ${t.mine} against ${t.theirs}. ${t.won ? 'You won.' : 'No deal.'}` }))], tries: [], picks: [] }; return list; }
    return this._listDeal(o, can, list, D, { shopOf, talking });
  },
  _saleLine(o) { const s = o.haggle.sale; return { won: s.won, text: `You haggled with ${o.npc.name}: ${s.mine} against ${s.theirs}. ${s.won ? `Won: ${eb(haggledPay(o))} for the goods.` : `${s.mine === s.theirs ? 'A tie is no deal' : 'No deal'}: the original offer stands.`}` }; },
  /** The Fixer's side while there is something to choose: the client's terms, the Haggles, and the bar with what it comes to. */
  _listDeal(o, can, list, D, { shopOf, talking }) {
    const actor = game.actors.get(o.fixerActorId), rank = operatorRank(actor), h = `${DEFAULT_ACTIVITIES.haggle}h`, terms = this._listTerms(o), buyer = o.npc ? o.npc.name : (game.actors.get(o.customerActorId)?.name ?? 'The buyer').split(' ')[0], lines = [], tries = [], picks = [];
    if (talking && o.npc) {
      const kinds = handoffsOf(o.npc), fee = termsFor(o, { ...terms, handoff: 'delivery', rate: this._rateFor(o) }).fee?.total ?? 0, own = this.jobRate.get(o.id);
      list.ways = kinds.map((k) => ({ kind: k, on: k === terms.handoff, only: kinds.length === 1, label: k === 'delivery' ? `You bring it${fee ? ` · +${eb(fee)}` : ''}` : 'They collect' }));
      if (kinds.includes('delivery')) list.rate = own ? `This job: ${rateText(own, eb)} · change…` : 'Another price for this job…';
      if (can['haggle-sale']) { const more = saleAfter(o.authorizedTotal, rank) - o.authorizedTotal; if (rank >= 1 && more > 0) tries.push({ side: 'sale', action: 'haggle', id: o.id, who: buyer, win: `they pay ${eb(more)} more for the goods`, lose: 'the offer stays as it is', rule: `One try, before you lock anything in · ${h} of work · COOL + Trading + Operator Rank against ${o.npc.opponent?.label ?? 'a regular buyer'}`, button: `Haggle · ${h}`, title: 'Ctrl-click to add LUCK or a modifier.' }); }
    }
    if (o.haggle.sale) lines.push(this._saleLine(o));
    for (const b of D.draft.filter((x) => x.source.kind !== 'own')) { const m = isOpenSupplier(b.supplier) ? null : merchantById(b.supplier), t = supplierTalk(o, b, { eb, rank, shop: m?.name, level: m ? levelLabel(m).toLowerCase() : null, hours: h, shut: (x) => this._extraShut({ ...x, track: null }) });
      if (t.open) tries.push(t.open); if (t.line) lines.push(t.line); if (t.pick) picks.push(t.pick); }
    lines.push(...otherTries(o, D.draft, shopOf)); if (lines.length || tries.length) list.haggle = { lines, tries, picks, rule: tries.some((t) => t.side === 'buy') ? `One try with each dealer on this job · ${h} of work each · COOL + Trading + Operator Rank. It counts for what you buy there now. Lose, and you pay the list price.` : null };
    const cost = D.draft.reduce((n, b) => n + b.quote.total, 0), trip = talking && terms.handoff === 'delivery' ? DEFAULT_ACTIVITIES.arrangeDelivery : 0, hours = Math.round(D.draft.reduce((n, b) => n + b.quote.hours, 0) * 100) / 100, left = D.open.filter((l) => { const w = D.picks.get(l.key); return !w || w.kind === 'later'; }), cut = D.open.some((l) => l.slot) || D.open.some((l) => l.qty < o.lines.find((x) => x.id === l.id).qty), n = cut ? unitsIn(D.open) - unitsIn(left) : D.open.length - left.length, all = cut ? unitsIn(D.open) : D.open.length, things = cut ? 'items' : 'things', leftText = left.map((l) => (cut ? lineText(l) : l.name)).join(', ');
    const before = o.claim ? o.buys.filter((b) => b.claim && b.state !== STATE.REFUNDED && b.state !== STATE.ENDED).reduce((x, b) => x + (b.steps.buy ? paidDealer(b) : b.track ? dealerPrice(b) : 0), 0) + o.buys.filter((b) => b.state === STATE.ENDED && b.steps.buy).reduce((x, b) => x + paidDealer(b), 0) : 0, pay = talking ? terms.total : o.charge, net = pay - cost - before, extras = D.draft.filter((b) => b.deal === 'extra').length, gives = D.draft.filter((b) => b.source.kind === 'own').map((b) => ownText(b.source.items, b.lines[0].name));
    const gone = D.open.filter((l) => this.picks.has(`${o.id}/${l.key}`) && !D.picks.get(l.key)), clash = D.draft.clash[0], few = D.draft.flatMap((b) => b.lines.filter((l) => l.source.kind === 'shelf').map((l) => ({ l, b }))).find(({ l, b }) => !this._ways(this._lineNow(o, l)).some((w) => w.kind === 'shelf' && w.merchantId === b.supplier)), shut = D.draft.map((b) => (b.deal === 'extra' ? this._extraShut({ ...b, track: null }) : null)).find(Boolean);
    const off = gone.length ? `What you picked for the ${gone[0].name} is gone or has changed. Choose again.` : clash ? `Get the ${clash.name} from ${shopOf(clash.source.merchantId)} in one way: from the shelf, or let them ask around.` : few ? `${shopOf(few.b.supplier)} doesn't have ${few.l.qty} × ${few.l.name} on the shelf.` : shut ?? (n ? null : 'Open an item to choose where it comes from.');
    // While something is missing he carries what it has cost so far (D51): it is his loss if the rest never turns up.
    const paid = o.buys.filter((b) => b.steps.buy && b.state !== STATE.REFUNDED).reduce((x, b) => x + paidDealer(b), 0), worked = o.buys.filter((b) => b.claim && b.state !== STATE.REFUNDED).reduce((x, b) => x + (b.hours ?? 0), 0), carry = o.claim ? ` So far you have put in ${eb(paid)} and ${worked} work hours.` : '';
    // What he keeps an eye out for: is it going on, or does it start with this button?
    const eyes = left.filter((l) => D.picks.get(l.key)?.key === 'eye'), start = eyesOf(D), all4 = eyes.length === left.length && left.length > 0, eyeText = eyes.map((l) => (cut ? lineText(l) : l.name)).join(', ');
    const missing = left.length ? `${n ? `Not in this: ${leftText}. ` : ''}${eyes.length ? `${all4 ? `You keep an eye out for ${unitsIn(eyes) > 1 ? 'them' : 'it'}: free, and you hear when there is a way. ` : `You keep an eye out for ${eyeText}: free, and you hear when there is a way. `}` : ''}${o.parts ? `You can bring ${buyer} what you have before that.` : `${buyer} gets nothing and pays nothing until you have all of it.`}${carry}` : null, none = !n && left.every((l) => !(D.ways.get(l.key) ?? []).some((x) => !x.no));
    list.client = talking ? { name: buyer, text: `${o.npc ? `${buyer} pays ${eb(goodsPay(o))}` : `${buyer} pays up to ${eb(terms.total)}`} for all of it, ${o.parts ? 'and takes it in parts: each delivery is paid when they get it' : 'handed over together'}. The first thing you lock in settles this price${o.npc ? ': no Haggle with them after that' : ': no asking for more after that'}.`, reprice: !o.npc && !!can.revise } : null;
    list.bar = { title: !n ? `${all4 && !start.length ? 'Keeping an eye out' : 'Still to find'}: ${leftText}` : left.length ? `${eb(cost)} for ${n} of ${all} ${things}` : `You ${net < 0 ? 'lose' : 'make'} ${eb(Math.abs(net))}`, good: !left.length && (net > 0 || (net === 0 && extras > 0)), bad: !left.length && net < 0, keeps: extras ? `and keep ${extras} extra` : null,
      text: left.length ? missing : `${o.drops.length ? 'In all they pay' : 'They pay'} ${eb(pay)}. It costs you ${eb(cost + before)}${hours ? ` and ${o.claim ? 'another ' : ''}${hours} work hours` : ''}.${trip ? ` Bringing it takes ${trip}h more${o.parts ? ' each time' : ''}, when you go.` : ''}${gives.length ? ` You give up ${gives.join(' and ')}.` : ''}`, off: none || (!n && eyes.length && !gone.length) ? null : off, eye: !n && start.length && !gone.length ? { title: 'Free: no hours, no money, nothing set aside. You hear when there is a way.' } : null, shut: !n || !!off, quiet: !n && (!talking || eyes.length > 0), lock: `${left.length && n ? `Lock in ${n} of ${all}` : 'Lock it in'}${hours ? ` · ${hours}h` : ''}`, drop: talking && can.refuse ? (!o.npc ? 'Turn down' : can.take ? 'Decline' : 'Drop the job') : null };
    list.job = this._jobLine(this._account(actor), hours); this.listShown.set(o.id, JSON.stringify(lockOf(D.draft, terms)));
    return list;
  },
  /** One line of words for the way that is picked for a thing. */
  _wayText(o, l, w, ways, with_ = null) {
    if (!w) return this.picks.has(`${o.id}/${l.key ?? l.id}`) ? 'What you picked is gone. Choose again' : (() => { const held = ways.find((x) => x.no && x.kind === 'shelf'); return held ? `${held.name} has it, but only for somebody they trust` : ways.find((x) => x.no && x.kind === 'open')?.no ?? 'Nowhere to get it yet'; })();
    if (w.key === 'eye') return 'you keep an eye out'; if (w.kind === 'later') return 'Left for later'; const free = w.kind === 'own' ? this._freeOne(o, w) : null; if (free) return `Your free one from ${free}`;
    const lead = spanless(leadOf((with_?.lines ?? [{ ...l, unitPrice: this._priceNow(o, l), source: w }]).map((x) => ({ category: categoryOf(x.unitPrice), kind: x.source?.kind ?? w.kind })), leadTable())); // what one dealer gets him comes together, with the slowest of it
    return w.kind === 'own' ? `You have ${l.qty > 1 ? l.qty : 'one'} ${w.place}` : w.kind === 'shelf' ? `${w.name} has it · ${lead}` : w.kind === 'ask' ? `${w.name} asks around · ${lead}` : `${cap1(sellerName(`open_${l.trade ?? 'other'}`, null, true))} · ${lead}`;
  },
  /**
   * What a way for one part of a thing adds to the work, next to everything else as he has picked it, and when it is there. Asking around halves a search, but it is
   * a search of its own: when he looks for something in that trade anyway, the ordinary one takes this along for nothing (0.27.1).
   */
  _adds(o, D, l, w, qty = l.qty) {
    const how = { price: (x) => this._priceNow(o, x), free: () => null }, off = D.open.map((x) => (x.key === l.key ? { ...x, qty } : x)), pick = (way) => new Map(D.picks).set(l.key, way);
    const sum = (draft) => draft.reduce((n, b) => n + b.quote.hours, 0), without = draftOf(o, off, pick({ kind: 'later', key: 'later' }), how); let by = draftOf(o, off, pick(w), how), hours = sum(by) - sum(without);
    if (by.clash.some((x) => x.id === l.id)) { by = draftOf(o, off.filter((x) => x.key === l.key), pick(w), how); hours = sum(by); } // that merchant can't do both: what it takes by itself
    const b = by.find((x) => x.lines.some((y) => y.id === l.id && y.source.kind === w.kind && (y.source.merchantId ?? null) === (w.merchantId ?? null))), h = Math.round(Math.max(0, hours) * 100) / 100;
    return workThen(h ? `+${h}h of work` : 'no extra work', b ? leadOf(b.lines.map((x) => ({ category: categoryOf(x.unitPrice), kind: x.source.kind })), leadTable()) : 0);
  },
  /** The ways to get one thing, as on an order for one thing, and "later". The hours are what each adds to the rest as it is picked now; the bar has the sum. */
  _lineSources(o, l, ways, w, others = [], D = null) {
    const eye = this._mayWatch(o), on = eye ? eyeOf(o.id, l.id) : null, some = l.qty > 1, few = this._someOf(o, l, others);
    return { id: o.id, part: l.id, options: [...ways.filter((s) => !(s.kind === 'own' && s.no && few.some((x) => x.from === s.from))).map((s) => ({ key: s.key, on: s.key === w?.key, no: s.no ?? null, lead: s.no ? null : s.kind === 'own' ? 'ready at once' : this._adds(o, D, l, s),
      text: s.kind === 'own' && this._freeOne(o, s) ? `Your free one from ${this._freeOne(o, s)}` : s.kind === 'own' ? `You have ${some ? (s.no ? 'some' : l.qty) : 'one'} ${s.place}` : s.kind === 'shelf' ? `${s.name} has it` : s.kind === 'ask' ? `${s.name} asks around` : `Ordinary search: ${sellerName(`open_${l.trade ?? 'other'}`, null, true)}`,
      tell: s.no ? null : s.kind === 'own' ? [special(s.items, l.name) ? `${ownText(s.items, l.name)}.` : '', s.sure ? '' : 'Only the name says it is the same thing: look at it before you give it away.', s.shared ? 'Others use this place too.' : ''].filter(Boolean).join(' ') || null : null,
      title: { own: 'That very item goes to them. If the job falls through it goes back where it was.', shelf: 'From the shelf: nothing to search for.', ask: 'Halves the search, as a search of its own. They do this for you once a week, for everything you ask them here.', open: 'You look for it yourself. Everything you look for in one trade is one search and one dealer.' }[s.kind] })),
      ...few.map((s) => ({ key: `some:${s.some}:${s.key}`, on: false, no: s.no ?? null, lead: s.no ? null : s.lead ?? this._adds(o, D, l, s, s.some), text: s.text, tell: s.no ? null : `Get ${s.some > 1 ? `these ${s.some}` : 'this one'} there. The other ${l.qty - s.some > 1 ? l.qty - s.some : 'one'} stay${l.qty - s.some > 1 ? '' : 's'} on the job${eye ? ', and you keep an eye out' : ''}.`, title: 'You see what it costs before you lock it in.' })),
      ...(eye ? [{ key: 'eye', on: w?.key === 'eye', no: null, lead: 'free', text: 'Keep an eye out', tell: `Nothing is spent or set aside. You hear when there is a way${l.qty > 1 ? ', also for only some of them' : ''}.`, title: 'You hear when somebody you know has one for you, or one turns up on you or in a place you can use. A search you pay hours for never starts by itself.' }] : []),
      ...(on ? [] : [{ key: 'later', on: w?.key === 'later', no: null, lead: 'stays on the job', text: 'Leave it for later', tell: null, title: `You can lock in the rest and look for this one afterwards. ${o.parts ? '' : 'Nothing is handed over until it is there.'}`.trim() }])] };
  },
  /** Is this the extra one that a dealer of this very job threw in? It is his: he may use it here, and only by choosing it. */
  _freeOne(o, w) { const i = w.items?.length === 1 ? game.actors.get(w.from)?.items.get?.(w.items[0].id) ?? [...(game.actors.get(w.from)?.items ?? [])].find((x) => x.id === w.items[0].id) : null, b = i ? o.buys.find((x) => x.id === i.flags?.[MOD]?.extra) : null; return b ? sellerName(b.supplier, this._shopOf(b.supplier)) : null; },
  /** One delivery that is over, or stuck, in a line. A GM can take it back by itself. */
  _dropRow(o, d, isGM) {
    const t = dropsText(d, { eb, buyer: o.npc?.name ?? (game.actors.get(o.customerActorId)?.name ?? 'The buyer').split(' ')[0] }); if (!t) return null; const can = isGM ? actionsFor(d, { userId: game.user.id, isGM }) : [];
    return { id: d.id, ...t, buttons: [...(can.includes('resolve') ? [{ action: 'resolve', text: 'Resolve…', tone: 'cyan', tip: '' }] : []), ...(can.includes('undo') ? [{ action: 'undo', text: 'Undo this delivery…', tone: 'red', tip: 'Gives back what was paid for it. The Fixer has the goods again, for the same client. Shows what changes first.' }] : [])] };
  },
  /** What he can bring right now: every lot he has, how many of it, what the client pays for that, and one button. */
  _deliverView(o) {
    const lots = lotsNow(o), buyer = o.npc ? o.npc.name : (game.actors.get(o.customerActorId)?.name ?? 'The buyer').split(' ')[0], shopOf = (s) => this._shopOf(s), key = (l) => `${o.id}|${l.part}|${l.from}`, seller = (l) => { const b = o.buys.find((x) => x.id === l.from); return l.own ? 'your own' : `from ${sellerName(b.supplier, shopOf(b.supplier))}`; };
    const rows = lots.map((l) => { const n = Math.min(l.ready, this.bringing.get(key(l)) ?? l.ready), at = l.places.map((p) => `${p.n} ${p.at === 'fixer' ? 'on you' : p.at === 'buyer' ? `with ${buyer}` : `${p.how} ${p.name}`}`).join(', ');
      return { key: key(l), part: l.part, from: l.from, name: l.line.name, n, max: l.ready, one: l.ready === 1 || l.own, on: n > 0, text: l.why ? l.why : l.ready < l.free ? `${l.found} of ${l.free} found${at ? `: ${at}` : ''}${l.found ? `. Put them ${o.npc ? 'on you' : 'in one place'}.` : ''}` : `${seller(l)} · ${l.places.length === 1 && l.places[0].at !== 'fixer' ? `${l.places[0].at === 'buyer' ? `${buyer} has ${l.free > 1 ? 'them' : 'it'} already` : `${l.places[0].how} ${l.places[0].name}`}` : 'on you'}`, bad: !!l.why || l.ready < l.free, less: n <= 0, more: n >= l.ready }; });
    const units = rows.filter((r) => r.n > 0).map((r) => ({ part: r.part, from: r.from, qty: r.n })), bonus = bonusOpen(o), met = bonus && this.met.has(o.id), t = units.length ? dropTerms(o, units, met) : null, count = unitsIn(units), trip = t?.trip ? DEFAULT_ACTIVITIES.arrangeDelivery : 0;
    // Things of the same kind go together only when they are in one place; the executor asks the same before anything is sent.
    const lost = o.npc ? [] : lots.filter((l) => !l.own && l.found < l.free).map((l) => ({ part: l.part, from: l.from, qty: l.free - l.found, name: l.line.name })), account = this._account(game.actors.get(o.fixerActorId));
    const view = { id: o.id, rows, buyer, tick: bonus ? { on: met, amount: eb(o.npc.bonus) } : null, sum: t ? `${buyer} pays ${eb(t.total)}${t.fee || t.bonus ? `: ${eb(t.goods)} for the goods${t.fee ? `, ${eb(t.fee)} for the delivery` : ''}${t.bonus ? `, ${eb(t.bonus)} bonus` : ''}` : ''}.` : 'Pick at least one thing to bring.', trip: trip ? this._jobLine(account, trip) : null, off: !t,
      button: o.npc ? `Meet ${buyer}${t ? ` with ${plural(count, 'item')}` : ''}${trip ? ` · ${trip}h` : ''}` : `Ready for ${buyer}${t ? `: ${plural(count, 'item')} · ${eb(t.total)}` : ''}`, hand: lost.length ? { text: `${lost.map((l) => lineText(l)).join(', ')} can't be found. If you handed ${unitsIn(lost) > 1 ? 'them' : 'it'} over at the table, say so: ${buyer} confirms it and pays.`, button: `I handed ${unitsIn(lost) > 1 ? 'them' : 'it'} to ${buyer} already` } : null };
    this.deliverShown.set(o.id, { units, met, total: t?.total ?? null, hand: lost.map(({ part, from, qty }) => ({ part, from, qty })) }); return view;
  },
  _exactLine(o, l) { const x = (o.exact?.items ?? []).filter((i) => i.line === l.name); return x.length && special(x, l.name) ? `${x.length > 1 ? 'These very ones' : 'This very one'}: ${ownText(x, l.name)}.` : null; },
  /** One purchase that somebody has to look at now; for a GM every one of them, folded. */
  _buyCard(o, b, { me, isGM, online, why, fixer, shopOf }) {
    if ([STATE.ACCEPTED, STATE.CANCELLED].includes(b.state) || (b.state === STATE.REFUNDED && !isGM)) return null;
    const can = Object.fromEntries(actionsFor(b, { userId: game.user.id, isGM }).map((a) => [a, true])), shop = sellerName(b.supplier, shopOf(b.supplier)), own = b.source?.kind === 'own', goods = goodsText(b.lines), free = this._freeFor(b);
    const deal = b.track && (b.state === STATE.SETTLING || (isGM && can.undo)) ? dealView(b, can, { me, fixer, buyer: o.npc ? o.npc.name : 'the client', eb, online, where: null, own, shop, wait: b.paused ? why(b.paused) : '', extra: !!free }) : null, at = b.state === STATE.SETTLING ? stage(b) : null;
    const settled = b.state === STATE.DELIVERED, stuck = [STATE.REVIEW, STATE.RECONCILE, STATE.ATTENTION].includes(b.state), waits = b.state === STATE.READY && b.waiting;
    if (!isGM && !(at === 'found' || at === 'dealer' || waits || stuck || (at === 'held' && b.paused && b.paused.kind !== 'transit'))) return null;
    const title = at === 'found' ? `${cap1(shop)} has what you ordered` : waits ? WAIT[b.waiting.kind]?.label ?? 'Waiting' : stuck ? 'A GM has to look at this' : deal?.label ?? '', call = this._mayCall(b);
    const pick = !isGM && can.buy && call.length ? { id: b.id, who: shop, off: { on: !free, text: `${buyDeal(b.haggle.buy.rank)}: pay ${eb(dealerPrice(b, 'off'))}` }, extra: call.map((id) => ({ part: id, on: free === id, no: this._extraShut({ ...b, deal: 'extra', extraPart: id }), text: `Pay ${eb(dealerPrice(b, 'extra'))} and keep 1 extra ${b.lines.find((l) => l.id === id).name}` })) } : null;
    const note = !isGM && at === 'found' ? `${deal.note.replace(/^The dealer/, cap1(shop))}` : waits ? why(b.waiting) : stuck ? (isGM ? `${b.reconcile?.reason ?? b.reason ?? ''} Choose Resolve.`.trim() : 'Nothing more happens with this purchase until they decide. The rest of the job goes on.') : settled ? '' : b.state === STATE.ENDED ? endedText(b, { me, fixer, buyer: 'the client', eb }) : b.state === STATE.REFUNDED ? '' : deal?.note ?? '';
    const view = { id: b.id, deal, panel: null, npc: true, can, hand: null, keepText: null }, step = isGM ? gmStep(view, at === 'dealer' || stuck || !!(b.state === STATE.READY && WAIT[b.waiting?.kind]?.gm)) : null;
    return { id: b.id, shop: cap1(own ? `${fixer}'s own` : shop), goods, state: isGM ? { DELIVERED: o.state === STATE.DELIVERED || b.lines.every((l) => o.drops.filter((d) => dropGiven(d)).reduce((n, d) => n + d.units.filter((u) => u.part === l.id && u.from === b.id).reduce((m, u) => m + u.qty, 0), 0) >= l.qty) ? 'Handed over' : `${fixer} has it`, REFUNDED: 'Taken back' }[b.state.toUpperCase()] ?? (stuck ? 'Needs your decision' : inTransit(b) ? `On its way · ${etaText(b.eta, world())}` : b.state === STATE.READY ? title || 'Being settled' : b.state === STATE.ENDED ? 'Came to nothing' : deal?.label ?? '') : '', flat: isGM && !note && !step?.decide && !step?.steps?.length && !step?.back?.length, tone: settled ? 'green' : [STATE.REFUNDED, STATE.ENDED].includes(b.state) ? 'dim' : stuck ? 'red' : 'amber', title, note, hot: !!step?.decide || at === 'found', open: !!step?.decide, buttons: isGM ? null : deal ? [...deal.first, ...deal.rest].map((x) => ({ ...x, kind: x.action === 'buy' ? 'cyan' : x.kind })) : [], step, pick, back: !isGM && can.unlock ? { tries: b.returns } : null };
  },
  /** How long it will be on its way, in words; '' when it is there at once. */
  _leadLine(price, source = 'open') { let h = 0; try { h = leadHours(categoryOf(price), source, leadTable()); } catch { /* no price */ } return h ? `It takes ${spanText(h)} to get here.` : ''; },
};
/** What its buttons do. `this` is the window. */
export const listDoes = {
  /* ---- several things on one requisition (0.25.0) ---- */
  listItem(ev, el) { const k = el.dataset.id; if (this.itemOpen.has(k)) this.itemOpen.delete(k); else this.itemOpen.add(k); this.render(); },
  /* ---- one thing from several places, and in parts (0.26.0) ---- */
  /** An order for several of one thing becomes a list of one line: he wants more than one place for it. What he had picked stays picked. */
  asList(ev, el) { return this._do(async () => {
    const id = el.dataset.id, o = this._order(id); if (!o || !canList(o) || o.fixerUserId !== game.user.id) throw new Error('That job has changed. Nothing was sent.'); const no = noLists([o.customerActorId, o.fixerActorId].filter(Boolean)); if (no) throw new Error(no);
    const p = this._picked(o), key = p.source?.key ?? null, eye = eyeOf(id), product = cached().find((x) => x.uuid === o.line.uuid) ?? { type: o.line.type };
    if (!(await append('aslist', id, { trade: tradeOf(product), who: o.npc?.name ?? (game.actors.get(o.customerActorId)?.name ?? '').split(' (')[0] }, 0, `Gets ${o.line.qty} × ${o.line.name} from more than one place.`))) return;
    // What a shelf has comes first, the rest from where he had picked.
    const shelfSome = Math.max(0, ...(this.market?.list ?? []).map((m) => { const l = this.market.shelves.get(m.id)?.find((x) => x.uuid === o.line.uuid); return l ? leftOf(l, m.id, this.market.week, this.market.orders) : 0; }).filter((n) => n < o.line.qty));
    const own = !shelfSome && (eye || !key) ? ownSome(o, product)[0] : null, some = shelfSome || own?.some || 0; if (own) this.picks.set(`${id}/L1`, own.key);
    if (eye || this.from.get(id) === 'wait') this.picks.set(`${id}/L1#1`, 'eye'); else if (key) this.picks.set(`${id}/L1${some ? '#1' : ''}`, key); this.from.delete(id); this.splits.set(`${id}/L1`, some ? [some, o.line.qty - some] : [o.line.qty - 1, 1]); this.itemOpen.add(`${id}/L1`);
    for (let i = 0; i < 20 && !isList(this._order(id) ?? {}); i++) await new Promise((r) => { setTimeout(r, 100); });
    if (eye) await lookNow(); // the same watch goes on, for what is still to be found
    return 'Say how many come from where. Nothing is spent until you lock it in.'; }); },
  /** One more place for a thing: it starts with one of them, taken from the largest part. */
  splitAdd(ev, el) { const [id, part] = el.dataset.id.split('/'), o = this._order(id), l = o && isList(o) ? openLines(o).find((x) => x.id === part) : null; if (!l) return; this._pin(o, l); const s = [...this._splitOf(o, l)], k = s.indexOf(Math.max(...s)); if (s[k] < 2) return; s[k] -= 1; s.push(1); this.splits.set(`${id}/${part}`, s); this.status = ''; this.render(); },
  /** More or fewer from one place: the others make up for it. At none that place is gone. */
  splitQty(ev, el) {
    const [id, part] = el.dataset.id.split('/'), o = this._order(id), l = o && isList(o) ? openLines(o).find((x) => x.id === part) : null; if (!l) return; this._pin(o, l); const s = [...this._splitOf(o, l)], k = Number(el.dataset.k), d = Number(el.dataset.d), other = k === s.length - 1 ? k - 1 : s.length - 1; if (s.length < 2 || !(k in s)) return;
    s[k] += d; s[other] -= d; const name = (i) => `${id}/${part}${i ? `#${i}` : ''}`, keys = s.map((_, i) => this.picks.get(name(i))), left = s.map((n, i) => ({ n, key: keys[i] })).filter((x) => x.n > 0); if (left.some((x) => x.n > l.qty)) return;
    s.forEach((_, i) => this.picks.delete(name(i))); left.forEach((x, i) => { if (x.key !== undefined) this.picks.set(name(i), x.key); }); this.splits.set(`${id}/${part}`, left.map((x) => x.n)); this.status = ''; this.render();
  },
  bring(ev, el) { const [id, part, from] = el.dataset.key.split('|'), max = Number(el.dataset.max), now = this.deliverShown.get(id)?.units.find((u) => u.part === part && u.from === from)?.qty ?? 0, d = Number(el.dataset.d); this.bringing.set(el.dataset.key, Math.max(0, Math.min(max, now + d))); this.status = ''; this.render(); },
  /** He goes to the client with some of it, or says that it went from hand to hand. Exactly what the page showed, for exactly that amount. */
  deliver(ev, el) { const hand = el.dataset.action === 'deliverHand'; return this._do(async () => {
    const id = el.dataset.id, was = JSON.stringify(this.deliverShown.get(id) ?? null), o = this._may(el, 'deliver'); this._deliverView(o); const shown = this.deliverShown.get(id); if (was !== JSON.stringify(shown)) { this.render(); throw new Error('Something changed a moment ago. Nothing was sent: look at it again.'); }
    const units = hand ? shown.hand : shown.units, t = units.length ? dropTerms(o, units, !hand && shown.met) : null; if (!t || (hand && o.npc)) throw new Error('Pick at least one thing to bring.');
    const actor = game.actors.get(o.fixerActorId), d = downtimeStatus(actor), h = DEFAULT_ACTIVITIES.arrangeDelivery; if (t.trip && d.kind !== 'off' && !(d.kind === 'ok' && spendHours(d, h).ok)) throw new Error(`Going there takes ${h} work hours, and ${actor.name} doesn't have them.`);
    const who = o.npc?.name ?? game.actors.get(o.customerActorId)?.name, goods = goodsText(o.lines.map((l) => ({ ...l, qty: units.filter((u) => u.part === l.id).reduce((n, u) => n + u.qty, 0) })).filter((l) => l.qty));
    await appendNext('deliver', id, { units, met: !hand && shown.met, total: t.total, ...(hand ? { hand: true } : {}) }, `${goods} for ${who}: ${eb(t.total)}.`); for (const k of [...this.bringing.keys()]) if (k.startsWith(`${id}|`)) this.bringing.delete(k); this.met.delete(id);
    return `${hand ? `${who} has to say that they have it` : o.npc ? `You meet ${who}` : `You told ${who} that it's ready`}: ${goods}. ${executorOnline() ? '' : 'It goes on when a GM is connected.'}`.trim(); }); },
  takeBack(ev, el) { return this._do(async () => { const o = this._may(el, 'takeback'), d = liveDrop(o); if (game.user.isGM) await gmTakeBack(o.id); else await append('takeback', o.id, { drop: d.id }, `back:${d.id}`, `Takes ${goodsText(d.lines)} back.`); return `${goodsText(d.lines)}: back with the rest. Nothing was paid.`; }); },
  inParts(ev, el) { return this._do(async () => { const o = this._may(el, 'inparts'); if (game.user.isGM) await gmInParts(o.id); else await append('inparts', o.id, {}, 0, 'Takes it in parts.'); return game.user.isGM ? `${o.npc?.name ?? 'They'} takes it in parts now.` : 'You take it in parts now: you pay for each delivery when you get it.'; }); },
  /** What nobody has locked in yet comes off the job. He sees what, and can leave some of it on. */
  cutOpen(ev, el) { return this._do(async () => {
    const o = this._may(el, 'cut'), open = openLines(o), mine = !game.user.isGM && o.customerUserId === game.user.id, buyer = o.npc?.name ?? (game.actors.get(o.customerActorId)?.name ?? 'The buyer').split(' ')[0];
    const got = await DialogV2.prompt({ window: { title: mine ? "Don't wait for the rest?" : game.user.isGM ? `${buyer} doesn't wait for the rest?` : 'Stop looking for the rest?' }, classes: ['ros', 'rfx'], position: { width: 420 }, rejectClose: false,
      content: `<div class="ros-root ros-pad rfx-form"><p>This comes off the job. Nobody has bought it yet, and nothing is owed for it. ${o.parts ? 'Everything else goes on as it was.' : 'The rest is handed over together, as agreed.'}</p>${open.map((l) => `<label class="rfx-inparts"><input type="checkbox" name="${l.id}" checked> ${esc(lineText(l))}</label>`).join('')}</div>`,
      ok: { label: 'Take it off', class: 'rfx-go', callback: (_e, b) => open.filter((l) => b.form.elements[l.id]?.checked).map((l) => ({ part: l.id, qty: l.qty })) } });
    if (!got?.length) return; const now = this._may(el, 'cut'); if (JSON.stringify(openUnits(now)) !== JSON.stringify(openUnits(o))) throw new Error('Something changed while you were asked. Nothing was sent.');
    if (game.user.isGM) await gmCut(o.id, got); else await append('cut', o.id, { side: mine ? 'customer' : 'fixer', units: got }, `cut:${(o.cuts ?? []).length}`, `Takes ${cutText(o, got)} off the job.`); return `Off the job: ${cutText(o, got)}.`; }); },
  /** One Haggle with one supplier, about what he would buy there as it stands on the page. The goods, how many, their price and the purchase go into the record with the roll. */
  async haggleList(ev, el) {
    const [id, supplier] = el.dataset.id.split('/'), look = () => { const o = this._order(id); return o && isList(o) && canChoose({ ...o, state: o.state === STATE.REQUESTED && o.npc ? STATE.ACCEPTED : o.state }) && o.fixerUserId === game.user.id && !triedWith(o, supplier) ? { o, b: this._draft(o).draft.find((x) => x.supplier === supplier) } : null; };
    const at = look(), actor = at?.b ? game.actors.get(at.o.fixerActorId) : null; if (!actor) return this._say('That job has changed. Nothing was rolled.'); if (this.busy) return;
    const cost = DEFAULT_ACTIVITIES.haggle, t = downtimeStatus(actor), what = (b) => JSON.stringify([b.id, b.lines.map((l) => [l.id, l.qty, l.unitPrice, l.source.merchantId])]);
    if (t.kind !== 'off' && !(t.kind === 'ok' && spendHours(t, cost).ok)) return this._say(`A Haggle takes ${cost} work hours, and ${actor.name} doesn't have them.`);
    this.busy = true;
    try {
      const m = isOpenSupplier(supplier) ? null : merchantById(supplier), who = supplierOpponent(m), about = what(at.b); if (!m) who.label = cap1(dealerOf(supplier));
      const r = await rollHaggle(actor, who, { ask: !!(ev?.ctrlKey || ev?.metaKey) }); if (!r) return this._say('No roll was made. Nothing was spent.');
      const now = look(); if (!now?.b || what(now.b) !== about) return this._say('That job changed while you were rolling. The roll does not count and nothing was spent.');
      const ok = await append('haggle', id, { side: 'buy', supplier, mine: r.mine, theirs: r.theirs, rank: r.rank, opponent: who.label, merchantId: m?.id ?? null, ...coversList(now.b.id, now.b.lines), hours: cost }, `buy:${supplier}`, `Haggled with ${who.label} over ${goodsText(now.b.lines)}: ${r.mine} against ${r.theirs}.`);
      if (!ok) return this._say(`You have haggled with ${sellerName(supplier, m?.name)} on this job already, in another window. This roll does not count.`);
      { const d = this._draft(now.o); for (const l of d.open) { const w = d.picks.get(l.key); if (w?.key && now.b.lines.some((x) => x.id === l.id)) this.picks.set(`${id}/${l.key}`, w.key); } } // still buying there, until he says otherwise
      const line = `You haggled with ${sellerName(supplier, m?.name)}: ${r.mine} against ${r.theirs}. ${r.mine > r.theirs ? 'You won.' : 'No deal: the list price stands.'}`; this._say(line); await r.show(line);
    } catch (e) { this._say(e.message); } finally { this.busy = false; }
  },
  /** "Lock it in" for a list: what is picked, bought from each supplier at the price and hours on the page. What is left for later stays open. */
  async lockList(ev, el) {
    const id = el.dataset.id, mine = () => { const o = this._order(id), can = o ? actionsFor(o, { userId: game.user.id }) : []; return o && isList(o) && o.fixerUserId === game.user.id && (can.includes('take') || canChoose(o)) ? o : null; };
    let o = mine(); if (!o || this.busy) return o ? undefined : this._say('That job has changed. Nothing was sent.');
    /** What he looks at, if it still holds: any other price, source or number of hours stops here, and he sees the new one first. */
    const same = () => { this.market.orders = allOrders(); const D = this._draft(o), terms = o.claim ? { handoff: null, met: false, rate: null, total: null } : this._listTerms(o), data = lockOf(D.draft, terms); return !D.draft.length || (this.listShown.has(id) && this.listShown.get(id) !== JSON.stringify(lockOf(D.draft, this._listTerms(o)))) ? null : { D, data }; };
    let now = same(); if (!now) return this._say('Something changed a moment ago. Nothing was sent: look at it again before you lock it in.');
    const wayOf = (at, b) => (b.source.kind === 'own' ? [...at.D.picks.values()].find((w) => w?.kind === 'own' && w.from === b.source.from && w.items[0]?.id === b.source.items[0]?.id) : null);
    const shared = [...new Set(now.D.draft.flatMap((b) => { const w = wayOf(now, b); return w?.kind === 'own' && w.shared ? [game.actors.get(w.from)?.name ?? 'a shared place'] : []; }))];
    if (shared.length) { if (!(await DialogV2.confirm({ window: { title: `Take it from ${shared.join(' and ')}?` }, classes: ['ros'], rejectClose: false, content: `<div class="ros-root ros-pad"><p>${esc(shared.join(' and '))} ${shared.length > 1 ? 'are' : 'is'} shared with others. This leaves it: <b>${esc(now.D.draft.filter((b) => wayOf(now, b)?.shared).map((b) => ownText(b.source.items, b.lines[0].name)).join(', '))}</b>. The money comes to you.</p></div>` }))) return; o = mine(); now = o && same(); if (!now) return this._say('Nothing was sent. What you picked changed while you were asked. Look again.'); }
    this.busy = true;
    try {
      if (actionsFor(o, { userId: game.user.id }).includes('take')) { await append('take', id, {}, 0, `Accepted ${o.npc.name}'s offer for ${o.line.name}.`); for (let i = 0; i < 20 && this._order(id)?.state !== STATE.ACCEPTED; i++) await new Promise((r) => { setTimeout(r, 100); }); if (this._order(id)?.state !== STATE.ACCEPTED) return this._say(`You took ${o.npc.name}'s job. Nothing has moved yet: lock it in again to start.`); }
      const left = now.D.open.filter((l) => { const w = now.D.picks.get(l.key); return !w || w.kind === 'later'; }).length, n = now.D.open.length - left, whole = now.data.buys.every((b) => b.lines.every((l) => l.qty === o.lines.find((x) => x.id === l.part).qty)); await appendNext(whole ? 'lock' : 'locksplit', id, now.data, `Locks in ${now.D.draft.map((b) => `${goodsText(b.lines)} (${b.quote.total}eb, ${b.quote.hours}h)`).join('; ')}.`);
      const eyes = eyesOf(now.D); for (const l of now.D.open) { this.picks.delete(`${id}/${l.key}`); this.splits.delete(`${id}/${l.id}`); if (now.D.draft.some((b) => b.lines.some((x) => x.id === l.id))) this.itemOpen.delete(`${id}/${l.id}`); }
      for (const l of now.D.open) if (now.D.picks.get(l.key)?.key === 'later') this.picks.set(`${id}/${l.id}`, 'later'); // what he left for later stays that
      const eyed = now.D.open.filter((l) => now.D.picks.get(l.key)?.key === 'eye').map(lineText).join(', '), more = now.D.open.some((l) => { const w = now.D.picks.get(l.key); return !w || w.key === 'later'; }); let shy = ''; if (eyes.length) try { await this._watchParts(id, eyes); } catch (e) { shy = ` ${e.message}`; } // free, and after the lock-in: if it fails, what he bought is bought all the same
      this._say(`${left ? (now.D.open.some((l) => l.slot) ? `${unitsIn(now.D.open) - unitsIn(now.D.open.filter((l) => ['later', undefined].includes(now.D.picks.get(l.key)?.kind)))} of ${unitsIn(now.D.open)} items` : `${n} of ${now.D.open.length} things`) + ` are locked in. ${eyed && !shy ? `You keep an eye out for ${eyed}.${more ? ' What is left stays open.' : ''}` : 'The rest stays open.'}${shy}` : 'Locked in.'} ${executorOnline() ? 'You are on it.' : 'It goes on when a GM is connected.'}`);
    } catch (e) { this._say(e.message); } finally { this.busy = false; this.render(); }
  },
  /** A purchase that waits and has cost nothing yet: back to choosing. */
  unlock(ev, el) { return this._do(async () => { const b = this._may(el, 'unlock'); await append('unlock', b.of, { buy: b.id, tries: b.returns }, `${b.id}:${b.returns}`, `Takes back ${goodsText(b.lines)}.`); return `${goodsText(b.lines)}: choose again where to get it. Nothing was spent.`; }); },
};
