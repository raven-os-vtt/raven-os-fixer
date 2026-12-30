/**
 * foundry/lists.js — a requisition for several things is asked for: by a crewmate from the Shop, or by a GM for a client (offers.js). One record holds the whole
 * list, so it arrives complete or not at all. A list is a deal that is played out: with live settlement or that way of dealing switched off there are none.
 */
import { liveAllowed, dealTrack, setting } from './config.js';
import { resolveProduct, priceTiers } from './catalogue.js';
import { fixersFor, identity } from './crew.js';
import { append } from './store.js';
import { purchaseUnit } from '../core/prices.js';
import { offerProblems } from '../core/settlement.js';
import { tradeOf } from '../core/merchants.js';
import { LIST_MAX, listTotal, readLines, unitsIn } from '../core/requisition.js';

/** Why there can be no list between these two right now; null: there can. */
export const noLists = (actorIds) => (liveAllowed(actorIds) && dealTrack() ? null : 'Several things on one requisition need live settlement and deals that are played out. A GM can switch that on; until then, ask for one thing at a time.');
/** [{ uuid, qty }] as the lines of a request, at today's prices. Throws with a plain reason when something on it can't be asked for. */
export async function linesFor(items, least = 2) {
  if (items.length > LIST_MAX) throw new Error(`A list has at most ${LIST_MAX} different things on it.`);
  const lines = [], rules = { overrides: setting('overrides'), options: { requireSources: setting('requireSources') } }; await priceTiers();
  for (const { uuid, qty } of items) {
    const p = await resolveProduct(uuid); if (!p) throw new Error('Something on the list is no longer in the catalogue. Take it off first.');
    if (!Number.isSafeInteger(qty) || qty < 1 || qty > 99) throw new Error(`${p.name}: 1 to 99 of one thing.`);
    const bad = offerProblems(p, rules); if (bad.length) throw new Error(`${p.name}: ${bad.join(' ')}`);
    lines.push({ uuid: p.uuid, name: p.name, img: p.img, type: p.type, trade: tradeOf(p), unitPrice: p.price, qty, unitSize: purchaseUnit(p).size });
  }
  if (!readLines(lines, least)) throw new Error('Put at least two different things on the list, each of them once.');
  return lines;
}
/** A crewmate asks a Fixer for all of it: up to the market price, all in. `parts`: they take it bit by bit, and pay for each delivery. Then it may be several of one thing, too. */
export async function postList({ actorId, fixerActorId, items, parts = false }) {
  const actor = game.actors.get(actorId); if (!actor || !identity(game.user.id, actorId).ok) throw new Error('You can\'t trade as that character. Nothing was sent.');
  const fixer = fixersFor(game.user.id, actorId).find((f) => f.actorId === fixerActorId); if (!fixer || fixer.actorId === actorId) throw new Error('That Fixer is no longer available to you.');
  const no = noLists([actorId, fixer.actorId]); if (no) throw new Error(no);
  const lines = await linesFor(items, parts ? 1 : 2), total = listTotal(lines), orderId = foundry.utils.randomID(16);
  const ok = await append(lines.length > 1 ? 'listrequest' : 'splitrequest', orderId, { customerActorId: actorId, fixerActorId: fixer.actorId, fixerUserId: fixer.fixerUserId, routeId: `fixer:${fixer.actorId}`, who: actor.name.split(' (')[0], lines, total, ...(parts ? { parts: true } : {}), delivery: { kind: 'inventory' }, live: true },
    0, `${actor.name} requests ${unitsIn(lines)} items from ${fixer.name}, up to ${total}eb all in.`);
  if (!ok) throw new Error('That was not saved. Try again.');
  return { orderId, fixer, total, lines };
}
