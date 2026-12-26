/**
 * ui/who.js — which players: everybody on screen to tick, with a box above for everyone or a whole crew. It is Interface Core's
 * picker (0.17+), the same as in every RAVEN//OS window. With an older one it is the plain list of ticks.
 */
import { groups } from '../foundry/crew.js';

const esc = (t) => foundry.utils.escapeHTML(String(t ?? '')), api = () => game.modules.get('raven-os-interface-core')?.api?.picker ?? null, NAME = 'user';
/** Crews by their players: [{ id, name, users }]. */
export const crewsOf = () => groups().list.map((g) => ({ id: g.id, name: g.name, users: [...new Set(g.members.map((m) => m.userId))] }));
/** `list`: [{ id, name, who }]; `on(player)`: ticked to begin with. */
export function whoHtml({ label, list, on = () => false }) {
  const p = api(), crews = crewsOf().filter((c) => c.users.some((u) => list.some((x) => x.id === u)));
  if (p) return p.html({ label, name: NAME, people: list.map((x) => ({ value: x.id, name: x.who, player: x.name, on: on(x) })), crews: crews.map((c) => ({ id: c.id, name: c.name, values: c.users })) });
  return `<label>${esc(label)}</label><div class="rfx-people" role="group" aria-label="${esc(label)}">${list.map((x) => `<label><input type="checkbox" name="${NAME}" value="${x.id}" ${on(x) ? 'checked' : ''}> ${esc(x.who)}${x.who === x.name ? '' : ` <i>(${esc(x.name)})</i>`}</label>`).join('')}</div>`;
}
export const whoWire = (root) => { api()?.wire(root); };
export const whoPicked = (root) => [...root.querySelectorAll(`input[name="${NAME}"]:checked`)].map((x) => x.value);
