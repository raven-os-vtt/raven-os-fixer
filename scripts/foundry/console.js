/**
 * foundry/console.js — the Fixer in the RAVEN//OS console (Interface Core 0.11+). Without it, nothing here runs.
 * The console only lists and opens. Every decision stays in the Fixer's own window, except a GM's Hold, which is one record.
 */
import { MOD, warn } from './config.js';
import { visibleOrders, serverNow } from './store.js';
import { tasksFor } from '../core/tasks.js';
import { gmKeep } from './executor.js';
import { downtimeStatus } from './downtime.js';
import { charactersOf, myFixers } from './crew.js';
import { potentialHours } from '../core/hours.js';

const eb = (n) => `${Number(n).toLocaleString('en-US')}eb`;
const first = (id, or) => (game.actors.get(id)?.name ?? or).split(' ')[0];
export const names = (o) => ({ fixer: first(o.fixerActorId, 'The Fixer'), buyer: o.npc ? o.npc.name : first(o.customerActorId, 'Someone') });
/** This user's open orders, one line each. A GM may ask for one player's lines. */
export const tasks = (user = game.user) => tasksFor(visibleOrders(), { userId: user.id, isGM: user.isGM, who: names, eb, now: serverNow() });
const days = (n) => `${n} day${n === 1 ? '' : 's'}`;

export function joinConsole(hub, { open, offerForm, showing = () => null }) {
  if (!hub?.register) return;
  hub.register({
    id: MOD, dock: 'raven-os-fixer', showing: ({ isGM }) => !isGM || showing() !== 'merchants', label: game.user.isGM ? 'Deals' : 'Fixer', icon: 'fa-solid fa-handshake', order: 10,
    open: ({ isGM, actor }) => open(isGM ? { tab: 'gm' } : { actorId: actor?.id }),
    tasks: () => tasks().map((t) => ({ ...t, open: () => open({ tab: t.tab, orderId: t.orderId }),
      extra: t.hold ? [{ label: t.hold === 'keep' ? 'Hold' : 'Let it go on', run: async () => { await gmKeep(t.orderId, t.hold === 'keep'); return t.hold === 'keep' ? 'You are holding this deal. Nothing changes hands until you let it go on.' : 'The deal goes on.'; } }] : [] })),
    tiles: ({ actor, isGM }) => {
      if (isGM) { const n = tasks().filter((t) => t.state === 'deal' || t.state === 'needs').length; return [{ id: 'deals', order: 20, label: 'Open deals', value: String(n), tone: n ? '' : 'dim', run: () => { open({ tab: 'gm' }); } }]; }
      const t = actor ? downtimeStatus(actor) : null, n = t?.kind === 'ok' ? potentialHours(t) : 0;
      return t?.kind === 'ok' ? [{ id: 'hours', order: 20, label: 'Hours to spend', value: `${n} h`, tone: n ? 'good' : 'dim', note: `${days(t.days)} and ${t.bank} h left over`, run: () => { open({ tab: myFixers().length ? 'desk' : 'shop' }); } }] : [];
    },
    spend: () => [...(charactersOf().length ? [{ id: 'shop', order: 10, label: 'Buy gear', hint: 'Retail, or ask your Fixer', run: () => { open({ tab: 'shop' }); } }] : []),
      ...(myFixers().length ? [{ id: 'contacts', order: 20, label: 'Ask around', hint: 'Find a new contact', run: () => { open({ tab: 'contacts' }); } }] : [])],
    actions: () => [{ id: 'npc', order: 10, icon: 'fa-solid fa-user-secret', label: 'Send an NPC job', run: offerForm }],
    about: ({ user, actor }) => {
      const mine = tasks(user).filter((t) => t.actorId === actor.id), need = mine.filter((t) => t.state === 'needs').length, wait = mine.length - need, t = downtimeStatus(actor), out = [];
      if (need) out.push({ text: `${need} thing${need === 1 ? '' : 's'} to do`, pressing: true });
      if (wait) out.push({ text: `Waiting on ${wait === 1 ? 'a deal' : `${wait} deals`}` });
      if (t.kind === 'ok' && t.days) out.push({ text: `${days(t.days)} unspent`, tag: 'downtime' });
      return out;
    },
  });
  if (game.user.isGM) hub.register({ id: `${MOD}-merchants`, dock: 'raven-os-fixer', showing: () => showing() === 'merchants', label: 'Merchants', icon: 'fa-solid fa-store', order: 15, open: () => open({ tab: 'merchants' }) });
  Hooks.on(`${MOD}.changed`, () => { try { hub.refresh(); } catch (e) { warn('console', e); } });
}
