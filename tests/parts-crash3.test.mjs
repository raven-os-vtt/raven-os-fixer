/** As parts-crash: a crewmate. */
import { dies } from './sim/parts.mjs';
dies('a crewmate, two deliveries', { npc: false, undo: null }, 3);
dies('a crewmate, the first delivery taken back', { npc: false, undo: 'one' }, 4);
dies('a crewmate, the whole job taken back', { npc: false, undo: 'all' }, 5);
