/**
 * foundry/console.js — the Fixer in the RAVEN//OS console (Interface Core 0.11+). Without it, nothing here runs.
 * The console only lists and opens. Every decision stays in the Fixer's own window, except a GM's Hold, which is one record.
 */
import { MOD, warn } from './config.js';
import { visibleOrders, serverNow } from './store.js';
import { tasksFor } from '../core/tasks.js';
import { gmKeep, gmArrive, gmMeet, gmDealer, gmStand, gmBid, executorOnline } from './executor.js';
import { contacts, merchantById } from './merchants.js';
import { gigs, playerName, setGig } from './gigs.js';
import { gigTasks, gigDone, knowsGig } from '../core/gigs.js';
import { pendingOf, TRADES } from '../core/merchants.js';
import { inTransit } from '../core/orders.js';
import { etaText } from '../core/transit.js';
import { withBuys, lineText } from '../core/requisition.js';
import { news, putAway, newsAt } from '../ui/news.js';
import { downtimeStatus } from './downtime.js';
import { charactersOf, myFixers } from './crew.js';
import { book } from './people.js';
import { potentialHours } from '../core/hours.js';
import { watches, eyeKept } from './watch.js';
import { goodsState } from './goods.js';

const eb = (n) => `${Number(n).toLocaleString('en-US')}eb`;
const first = (id, or) => (game.actors.get(id)?.name ?? or).split(' ')[0];
export const names = (o) => ({ fixer: first(o.fixerActorId, 'The Fixer'), buyer: o.npc ? o.npc.name : first(o.customerActorId, 'Someone') });
/** This user's open orders, one line each. A GM may ask for one player's lines. */
export const tasks = (user = game.user) => [...tasksFor(visibleOrders(), { userId: user.id, isGM: user.isGM, who: names, eb, now: serverNow(), world: world(), online: executorOnline(), goods: goodsState, eye: eyes(user), kept: user.id === game.user.id && !user.isGM ? eyeKept : undefined }), ...turnedUp(user), ...searching(user), ...gigTasks(gigs(), { userId: user.id, isGM: user.isGM, who: playerName, eb, when: (at) => etaText({ at }, world()).replace(' (now)', ''), names: list })];
const deckOn = () => !!game.modules.get('raven-os-interface-core')?.api?.deck?.on;
/** His own watches, never somebody else's: a GM who asks for a player's lines does not get them. */
const own = (user) => (user.id === game.user.id && !user.isGM ? watches() : []);
const eyes = (user) => { const out = new Map(); for (const w of own(user)) if (w.order) { if (!w.part) out.set(w.order, { hit: w.hit }); else { const e = out.get(w.order) ?? { hit: null, parts: new Map() }; e.parts.set(w.part, { hit: w.hit, came: w.came }); out.set(w.order, e); } } return out; };
/** The jobs of his that rest: everything that is missing is something he keeps an eye out for, nothing turned up, and nothing else is to be done. The lines on Home decide it, so the Desk and the messages say the same. */
export const restingJobs = () => { try { return new Set(tasks().filter((t) => t.eye && t.orderId && t.tab === 'desk').map((t) => t.orderId)); } catch { return new Set(); } };
/** Something he looks for himself turned up: it stays here until he says what to do about it. What the crew looks for is in his Watchlist and calls nobody. */
const turnedUp = (user) => (!deckOn() ? [] : own(user).filter((w) => !w.order && !w.of && w.hit).map((w) => ({ id: `watch-${w.id}`, tab: 'watch', watch: w.id, state: 'needs', title: `${w.fresh.some((x) => x.sure) ? 'One turned up' : 'A possible match'}: ${w.item.name}`, detail: w.hit, action: 'Have a look', icon: 'fa-solid fa-eye', actorId: w.actorId, hold: null, arrive: false })));
const world = () => Number(game.time?.worldTime) || 0;
const list = (l) => (l.length < 2 ? l[0] ?? '' : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`);
/** A Fixer looking for a contact, as a line: he knows only the trade, a GM knows who it will be. */
const searching = (user) => pendingOf(contacts()).filter((p) => user.isGM || p.userId === user.id).map((p) => { const m = merchantById(p.merchantId), trade = TRADES[m?.trade]?.label.toLowerCase() ?? 'some trade', when = p.eta ? etaText(p.eta, world()) : null;
  return { id: `search-${p.id}`, tab: user.isGM ? 'gm' : 'contacts', search: p, state: user.isGM ? 'deal' : 'waiting', title: user.isGM ? `${first(p.actorId, 'A Fixer')} is looking to make contact with ${m?.name ?? 'someone'}` : `A contact in ${trade}`, detail: when ? `${user.isGM ? 'They meet' : 'Someone wants to meet you'} ${when}.` : user.isGM ? 'Waiting for the work hours.' : 'Starts when a GM is connected.', action: 'Open', icon: 'fa-solid fa-magnifying-glass', actorId: user.isGM ? null : p.actorId, hold: null, arrive: false, waitsOn: when ? 'Word is out' : 'Waiting for the work hours', ...(p.eta?.at > p.eta?.from ? { bar: { from: p.eta.from, to: p.eta.at } } : {}) }; });
const days = (n) => `${n} day${n === 1 ? '' : 's'}`;

export function joinConsole(hub, { open, offerForm, gigNew, showing = () => null, hours = () => open({ tab: 'desk' }) }) {
  if (!hub?.register) return;
  /** Deck (Interface Core 0.21+) shows these as apps in a dock, and there the colours say what a button does: green now, cyan price and dealer, amber wait. */
  const deck = game.modules.get('raven-os-interface-core')?.api?.interface?.() === 'deck', fixer = () => myFixers().length > 0 || visibleOrders().some((o) => o.fixerUserId === game.user.id); // as the window itself: whoever has, or had, a job has a Desk
  /** A Fixer's search for a contact: on Deck it is on the phone's Contacts page. */
  const people = (or) => () => { if (deck && !game.user.isGM && book()?.sections) book().open(); else or(); };
  /** Lines for the console: a click opens the right place, and a GM's quickest way to step in is a button of its own. */
  /** Deck: a Fixer who gets something for himself reads it as his own, not as somebody who wants something from him. */
  const forHimself = (t) => { const o = deck && !game.user.isGM && t.orderId && !t.gigId ? visibleOrders().find((x) => x.id === t.orderId) : null; return o?.customerUserId === game.user.id && o.fixerUserId === game.user.id ? { title: `${o.line.name}, for yourself` } : {}; };
  const rows = (l) => l.map((t) => ({...t, ...forHimself(t), open: t.search ? people(() => open({ tab: t.tab })) : t.watch ? () => open({ tab: 'watch', actorId: t.actorId, watchId: t.watch }) : () => open({ tab: t.tab, orderId: t.gigId ? `gig-${t.gigId}` : t.orderId }),
      extra: game.user.isGM ? extras(t) : [] }));
  /** Coloured as in the Deals window (ui/deal-view.js). */
  const extras = (t) => [
    ...(t.meet ? [{ label: `Pay ${eb(t.meet.pay)}`, tone: 'green', run: async () => { await gmStand(t.orderId, 'npc'); return 'Paid. It changes hands.'; } },
      ...(t.meet.noFee === undefined ? [] : [{ label: `Not for the delivery: ${eb(t.meet.noFee)}`, tone: 'amber', run: async () => { await gmBid(t.orderId, t.meet.noFee, ''); return `Offered ${eb(t.meet.noFee)}. They take it, or keep the goods.`; } }])] : []),
    ...(t.search?.eta ? [{ label: 'They meet now', tone: deck ? 'green' : 'yellow', run: async () => { await gmMeet(t.search.id, t.search.live); return 'They meet now.'; } }] : []),
    ...(t.arrive ? [{ label: 'It arrives now', tone: deck ? 'green' : 'yellow', run: async () => { await gmArrive(t.orderId); return 'It is here.'; } }] : []),
    ...(t.dealer ? [{ label: "I'll play the dealer", tone: deck ? 'cyan' : 'yellow', run: async () => { await gmDealer(t.orderId, true); return 'You play the dealer. Once the money is down, it waits for you.'; } }] : []),
    ...(t.close ? [{ label: 'Close gig', tone: deck ? 'green' : 'yellow', run: async () => { const g = await setGig(t.gigId, 'done'); return `${g.title} is closed. Now pay the crew.`; } }] : []),
    ...(t.hold && !t.arrive && !t.dealer ? [{ label: t.hold === 'keep' ? 'Hold' : 'Let it go on', tone: t.hold === 'keep' ? (deck ? 'amber' : 'purple') : deck ? 'green' : 'cyan', run: async () => { await gmKeep(t.orderId, t.hold === 'keep'); return t.hold === 'keep' ? 'You are holding this deal. Nothing changes hands until you let it go on.' : 'The deal goes on.'; } }] : []),
  ];
  /** Deck: whoever has no Fixer in the family has a Shop, and a Fixer has the Shop as an app beside the Fixer. Classic: one app, as before. */
  const shopApp = () => deck && !game.user.isGM && fixer(), away = () => ['merchants', 'gigs', ...(shopApp() ? ['shop'] : [])];
  let was = null;
  const main = () => { was = fixer(); hub.register({
    id: MOD, dock: 'raven-os-fixer', showing: () => !away().includes(showing()), label: game.user.isGM ? 'Requisitions' : deck && !was ? 'Shop' : 'Fixer', icon: deck && !was && !game.user.isGM ? 'fa-solid fa-store' : 'fa-solid fa-handshake', order: 10,
    open: ({ isGM, actor }) => open(isGM ? { tab: 'gm' } : { actorId: actor?.id, ...(deck ? (['gigs', 'shop', null].includes(showing()) ? { tab: myFixers().length ? 'desk' : 'shop' } : {}) : ['gigs', null].includes(showing()) ? { tab: 'shop' } : {}) }),
    news: ({ isGM }) => (isGM ? [] : news().map((n) => ({ id: n.id, icon: { contact: 'fa-solid fa-handshake-angle', arrived: 'fa-solid fa-box-open', sold: 'fa-solid fa-coins', lost: 'fa-solid fa-truck-fast', ready: 'fa-solid fa-hand-holding-dollar', found: 'fa-solid fa-user-secret' }[n.kind], title: n.kind === 'contact' ? `${n.title} is your contact now` : n.kind === 'arrived' ? `${n.title} arrived` : n.kind === 'ready' ? `${n.title} is ready` : n.kind === 'found' ? `The dealer has ${n.title}` : n.kind === 'sold' ? `${n.title} handed over` : `${n.title} fell through`, detail: n.kind === 'contact' ? `“${n.text}”` : n.text, open: () => { open(newsAt(n)); } }))),
    putAway,
    /* What falls on a campaign date, for the calendar: goods on their way, contacts, and the dates of gigs. */
    dates: ({ isGM, user }) => [...withBuys(visibleOrders()).filter((o) => inTransit(o) && o.eta?.at).map((o) => ({ id: `o-${o.id}`, at: o.eta.at, name: o.of ? `${o.lines.map(lineText).join(', ')} ${o.lines.length > 1 ? 'arrive' : 'arrives'}` : `${o.line.name} arrives`, open: () => { open({ tab: isGM ? 'gm' : o.customerUserId === user.id ? 'orders' : 'desk', orderId: o.of ?? o.id }); } })),
      ...pendingOf(contacts()).filter((p) => p.eta?.at && (isGM || p.userId === user.id)).map((p) => ({ id: `c-${p.id}`, at: p.eta.at, name: isGM ? `${first(p.actorId, 'A Fixer')} meets ${merchantById(p.merchantId)?.name ?? 'a contact'}` : 'Meet a new contact', open: people(() => { open({ tab: isGM ? 'gm' : 'contacts' }); }) })),
      ...gigs().filter((g) => !gigDone(g) && (isGM || knowsGig(g, user.id))).flatMap((g) => [['acceptBy', 'answer by'], ['finishBy', 'finish by']].filter(([k]) => g[k]).map(([k, t]) => ({ id: `g-${g.id}-${k}`, at: g[k], name: `${g.title}: ${t}`, open: () => { open({ tab: 'gigs', orderId: `gig-${g.id}` }); } })))],
    tasks: () => rows(tasks().filter((t) => !t.gigId)),
    tiles: ({ actor, isGM }) => {
      if (isGM) { const all = tasks().filter((t) => t.state === 'deal' || t.state === 'needs'), g = all.filter((t) => t.gigId).length, n = all.length - g; // gigs have a page of their own
        return [{ id: 'deals', order: 20, label: 'Open requisitions', value: String(n), tone: n ? '' : 'dim', run: () => { open({ tab: 'gm' }); } }, { id: 'gigs', order: 25, label: 'Open gigs', value: String(g), tone: g ? '' : 'dim', run: () => { open({ tab: 'gigs' }); } }]; }
      const t = actor ? downtimeStatus(actor) : null, n = t?.kind === 'ok' ? potentialHours(t) : 0;
      return t?.kind === 'ok' ? [{ id: 'hours', order: 20, label: 'Hours to spend', value: `${n} h`, tone: n ? 'good' : 'dim', note: `${days(t.days)} and ${t.bank} h left over`, run: () => hours(actor) }] : [];
    },
    spend: () => [...(charactersOf().length ? [{ id: 'shop', order: 10, label: 'Buy gear', hint: 'Retail, or ask your Fixer', run: () => { open({ tab: 'shop' }); } }] : []),
      ...(myFixers().length ? [{ id: 'contacts', order: 20, label: 'Find a contact', hint: 'Someone new who sells', run: people(() => { open({ tab: 'contacts' }); }) }] : [])],
    actions: () => [{ id: 'gig', order: 5, icon: 'fa-solid fa-bolt', label: 'Send a gig', run: gigNew }, { id: 'npc', order: 10, icon: 'fa-solid fa-box-open', label: 'NPC requisition', run: offerForm }],
    about: ({ user, actor }) => {
      const mine = tasks(user).filter((t) => t.actorId === actor.id || t.gigId), need = mine.filter((t) => t.state === 'needs').length, wait = mine.length - need, t = downtimeStatus(actor), out = [];
      if (need) out.push({ text: `${need} thing${need === 1 ? '' : 's'} to do`, pressing: true });
      if (wait) out.push({ text: `Waiting on ${wait === 1 ? 'a deal' : `${wait} deals`}` });
      if (t.kind === 'ok' && t.days) out.push({ text: `${days(t.days)} unspent`, tag: 'downtime' });
      return out;
    },
  });
    if (shopApp()) hub.register({ id: `${MOD}-shop`, dock: 'raven-os-fixer', showing: () => showing() === 'shop', label: 'Shop', icon: 'fa-solid fa-store', order: 14, open: ({ actor }) => open({ actorId: actor?.id, tab: 'shop' }) }); else if (deck) hub.unregister(`${MOD}-shop`);
  };
  main();
  hub.register({ id: `${MOD}-gigs`, dock: 'raven-os-fixer', showing: () => showing() === 'gigs', label: 'Gigs', icon: 'fa-solid fa-bolt', order: 12, tasks: () => rows(tasks().filter((t) => t.gigId)), open: () => open({ tab: 'gigs' }) });
  if (game.user.isGM) hub.register({ id: `${MOD}-merchants`, dock: 'raven-os-fixer', showing: () => showing() === 'merchants', label: 'Merchants', icon: 'fa-solid fa-store', order: 15, open: () => open({ tab: 'merchants' }) });
  Hooks.on(`${MOD}.changed`, () => { try { if (deck && was !== fixer()) main(); hub.refresh(); } catch (e) { warn('console', e); } });
}
