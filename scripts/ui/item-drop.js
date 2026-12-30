/**
 * ui/item-drop.js — an item dragged onto a place where one is asked for (0.27.1): from the item search on Ctrl+Space (Quick Insert), a compendium, the sidebar or a
 * sheet. They all hand over Foundry's own drop data, so nothing here knows about any of them. What counts is what the catalogue sells: a character's own pistol
 * stands for the one from the book, and nothing is ever taken from where it was dragged.
 */
import { products } from '../foundry/catalogue.js';

/** The uuid of the item in a drag, or null when it is something else. */
export function draggedItem(ev) { try { const d = JSON.parse(ev.dataTransfer?.getData('text/plain') || 'null'); return d?.type === 'Item' && typeof d.uuid === 'string' ? d.uuid : null; } catch { return null; } }
/** The product that item is, among `list`: itself, what it was made from, or the one of that name and kind. */
export async function productOf(uuid, list = null) {
  const all = list ?? await products(), own = all.find((p) => p.uuid === uuid); if (own) return { product: own };
  let doc = null; try { doc = await fromUuid(uuid); } catch { /* gone, or not his to see */ } if (!doc) return { name: null, product: null };
  const from = doc._stats?.compendiumSource ?? null; return { name: doc.name, product: all.find((p) => from && p.uuid === from) ?? all.find((p) => p.type === doc.type && p.name === doc.name) ?? null };
}
/** A drag takes the cursor out of the item search, and Esc would then close the windows under it instead. Quick Insert, when it is what is open, gets it back. */
const backToSearch = () => { try { const q = globalThis.QuickInsert?.app; if (q?.visible) q.focus?.(); } catch { /* another version, or none */ } };
/** Lets go of an item over `el`: `take(product)`, or `miss(name)` when it is nothing that can be had here. */
export function takesItems(el, { list = () => null, take, miss }) {
  if (!el) return; let deep = 0; const mark = (on) => el.classList.toggle('rfx-drop', on);
  el.addEventListener('dragenter', (ev) => { ev.preventDefault(); deep += 1; mark(true); }); el.addEventListener('dragleave', () => { deep = Math.max(0, deep - 1); if (!deep) mark(false); });
  el.addEventListener('dragover', (ev) => { ev.preventDefault(); if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'copy'; });
  el.addEventListener('drop', async (ev) => { deep = 0; mark(false); const uuid = draggedItem(ev); if (!uuid) return; ev.preventDefault(); ev.stopPropagation(); const { product, name } = await productOf(uuid, await list()); if (product) take(product); else miss(name ?? 'That'); backToSearch(); });
}
