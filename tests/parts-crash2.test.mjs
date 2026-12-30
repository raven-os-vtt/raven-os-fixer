/** As parts-crash: a client, with a delivery or the whole job taken back. */
import { dies } from './sim/parts.mjs';
dies('a client, the first delivery taken back', { npc: true, undo: 'one' }, 3);
dies('a client, the whole job taken back', { npc: true, undo: 'all' }, 5);
