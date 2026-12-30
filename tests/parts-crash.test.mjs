/** 0.26.0: the GM's browser dies after a write of a job in parts, done or lost on the way; another GM carries on. It always comes out the same. RFX_LONG=1 tries every single write. */
import { dies } from './sim/parts.mjs';
dies('a client, two deliveries', { npc: true, undo: null }, 1);
