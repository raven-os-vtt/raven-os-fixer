/**
 * ui/item-drop.js — an item dragged onto a place where one is asked for (0.27.1): from the item search on Ctrl+Space (Quick Insert), a compendium, the sidebar or a
 * sheet. They all hand over Foundry's own drop data, so nothing here knows about any of them. What counts is what the catalogue sells: a character's own pistol
 * stands for the one from the book, and nothing is ever taken from where it was dragged.
 */
import { products } from '../foundry/catalogue.js';

/** The product that item is, among `list`: itself, what it was made from, or the one of that name and kind. */
export async function productOf(uuid, list = null) {
  const all = list ?? await products(), own = all.find((p) => p.uuid === uuid); if (own) return { product: own };
  let doc = null; try { doc = await fromUuid(uuid); } catch { /* gone, or not his to see */ } if (!doc) return { name: null, product: null };
  const from = doc._stats?.compendiumSource ?? null; return { name: doc.name, product: all.find((p) => from && p.uuid === from) ?? all.find((p) => p.type === doc.type && p.name === doc.name) ?? null };
}
/** Lets go of an item over `el`: `take(product)`, or `miss(name)` when it is nothing that can be had here. The dragging itself is Interface Core's (api.drops). */
export function takesItems(el, { list = () => null, take, miss }) {
  game.modules.get('raven-os-interface-core')?.api?.drops?.zone(el, { type: 'Item', take: async ({ uuid }) => { const { product, name } = await productOf(uuid, await list()); if (product) take(product); else miss(name ?? 'That'); } });
}
