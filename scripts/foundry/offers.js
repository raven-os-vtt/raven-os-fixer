/**
 * foundry/offers.js — a GM posts one offer from an NPC to one Fixer. It is a single record in the GM ledger; from there
 * the Fixer and the executor carry it (core/orders.js). The GM is not asked again unless something goes wrong.
 */
import { setting, liveAllowed } from './config.js';
import { resolveProduct, priceTiers } from './catalogue.js';
import { fixerCandidates } from './crew.js';
import { append } from './store.js';
import { purchaseUnit, lineTotal, categoryOf } from '../core/prices.js';
import { linesFor, noLists } from './lists.js';
import { unitsIn } from '../core/requisition.js';
import { fixerSourcingHours } from '../core/hours.js';
import { offerProblems } from '../core/settlement.js';
import { bargainer } from '../core/haggle.js';
import { bargainBase } from './haggle.js';
import { HANDOFFS, handoffsOf } from '../core/orders.js';

/** Every Fixer an offer can go to: one entry per character and player, because an offer is for both. */
export const offerTargets = () => fixerCandidates().flatMap((c) => c.ownerUserIds.map((userId) => ({ key: `${c.actorId}:${userId}`, actorId: c.actorId, userId, name: c.name, rank: c.rank, player: game.users.get(userId)?.name ?? '?', shared: c.ownerUserIds.length > 1 })))
  .sort((a, b) => a.name.localeCompare(b.name));

/**
 * What each allowed handoff means for the Fixer: total, supplier cost, hours and what is left over. The GM's form and the
 * Fixer's desk show the same numbers (the form for an ordinary search). `bonus(kind)` is what the handoff earns on top right now, `fee()` what the Fixer charges for bringing it; `cost` if it is not the list price.
 */
export function offerFigures({ unitPrice, qty, payment, handoff, bonus = () => 0, fee = () => 0, cost = lineTotal(unitPrice, qty), source = 'open' }, tiers) {
  const category = categoryOf(unitPrice, tiers);
  return handoffsOf({ handoff }).map((kind) => { const extra = bonus(kind), brings = kind === 'delivery' ? fee() : 0, total = payment + extra + brings; return { kind, total, extra, fee: brings, cost, profit: total - cost, hours: fixerSourcingHours(category, { delivery: kind === 'delivery', qty, source }) }; });
}

/** `items`: [{ uuid, qty }] for several things on one requisition; `uuid` and `qty` for one. */
export async function postOffer({ fixerActorId, fixerUserId, name, uuid, qty = 1, items = null, payment, handoff = 'either', bonus = 0, notes = '', bargaining = 'regular', opponentRank = 0, opponentActorId = null, senderActorId = null, parts = false } = {}) {
  if (!game.user.isGM) throw new Error('Only a GM can post an NPC offer.');
  const target = offerTargets().find((t) => t.actorId === fixerActorId && (!fixerUserId || t.userId === fixerUserId));
  if (!target) throw new Error('Choose a Fixer whose player is set up to trade as them.');
  const npcName = String(name ?? '').trim().slice(0, 80);
  if (!npcName) throw new Error('Say who is asking.');
  if (!HANDOFFS.includes(handoff)) throw new Error('Choose how it changes hands.');
  for (const [n, what] of [[payment, 'payment'], [bonus, 'bonus']]) if (!Number.isSafeInteger(n) || n < 0) throw new Error(`The ${what} has to be a whole number of eb.`);
  if (items?.length === 1) ({ uuid, qty } = items[0]);
  if (parts && !items && qty > 1) items = [{ uuid, qty }];
  const inParts = parts && !!items && unitsIn(items) > 1, several = items?.length > 1 || inParts; if (several) { const no = noLists([target.actorId]); if (no) throw new Error(no); }
  if (!several && (!Number.isSafeInteger(qty) || qty < 1 || qty > 99)) throw new Error('The quantity has to be 1 to 99.');
  const lines = several ? await linesFor(items, inParts ? 1 : 2) : null, p = several ? null : await resolveProduct(uuid);
  if (!several && !p) throw new Error('Choose an item from the list.');
  const bad = several ? [] : offerProblems(p, { overrides: setting('overrides'), options: { requireSources: setting('requireSources') } });
  if (bad.length) throw new Error(bad.join(' '));
  // Who the Fixer would be haggling with: a sheet's own numbers, or one of the presets. Kept as it is now.
  const actor = opponentActorId ? game.actors.get(opponentActorId) : null, own = actor ? bargainBase(actor) : null;
  if (opponentActorId && !own) throw new Error('That actor has no COOL and Trading to roll with. Choose a character or a mook, or one of the presets.');
  if (!Number.isSafeInteger(opponentRank) || opponentRank < 0 || opponentRank > 10) throw new Error('An Operator Rank is 1 to 10.');
  const preset = bargainer(bargaining);
  // A sheet's number already has the rank in it; a preset gets it added, once.
  const opponent = own ? { label: actor.name, base: own.base, actorId: actor.id } : { label: `${preset.label}${opponentRank ? `, Fixer rank ${opponentRank}` : ''}`, base: preset.base + opponentRank, preset: preset.key, rank: opponentRank };
  await priceTiers();
  const orderId = foundry.utils.randomID(16);
  const live = liveAllowed([target.actorId]);
  if (several) {
    const sent = await append(lines.length > 1 ? 'npclist' : 'npcsplit', orderId, { fixerActorId: target.actorId, fixerUserId: target.userId, routeId: `fixer:${target.actorId}`, npc: { name: npcName, handoff, bonus, condition: true, img: game.actors.get(senderActorId)?.img ?? null, opponent, notes: String(notes ?? '').trim().slice(0, 600) }, who: npcName, lines, total: payment, ...(inParts ? { parts: true } : {}), delivery: { kind: 'npc' }, live: true },
      0, `${npcName} offers ${target.name} ${payment}eb for ${unitsIn(lines)} items${bonus ? `, ${bonus}eb more if the special condition is met` : ''}.`);
    if (!sent) throw new Error('That offer was not saved. Try again.');
    return { orderId, live: true, target, lines };
  }
  const ok = await append('npcoffer', orderId, { fixerActorId: target.actorId, fixerUserId: target.userId, routeId: `fixer:${target.actorId}`,
    npc: { name: npcName, handoff, bonus, condition: true, img: game.actors.get(senderActorId)?.img ?? null, opponent, notes: String(notes ?? '').trim().slice(0, 600) },
    line: { uuid: p.uuid, name: p.name, img: p.img, type: p.type, unitPrice: p.price, qty, unitSize: purchaseUnit(p).size }, total: payment, delivery: { kind: 'npc' }, live },
  0, `${npcName} offers ${target.name} ${payment}eb for ${p.name} ×${qty}${bonus ? `, ${bonus}eb more if the special condition is met` : ''}.`);
  if (!ok) throw new Error('That offer was not saved. Try again.');
  return { orderId, live, target, product: p };
}
