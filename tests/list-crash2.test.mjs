/** 0.25.0: the same for a crewmate, and while the whole job is taken back. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { dying } from './sim/list.mjs';
/** Every write in turn: done and the answer never heard, or lost on the way. One of the two for each write; both with RFX_BOTH=1 (more memory). */
const BOTH = process.env.RFX_BOTH === '1';
test(`a GM's browser dies at any write of the whole group (a crewmate): the next one finishes it, everything once`, async () => {
  const whole = await dying(1e9, { npc: false }), want = JSON.parse(whole.r); assert.equal(want[0], 'delivered', whole.r); assert.deepEqual(want[1], [-1700, 500]); assert.equal(want[8], 0); assert.ok(whole.count > 40, `${whole.count} writes`);
  for (let n = 1; n <= whole.count; n++) for (const lost of BOTH ? [false, true] : [n % 2 === 0]) { const x = await dying(n, { npc: false, lost }); assert.equal(x.r, whole.r, `write ${n}${lost ? ', lost' : ''}`); }
});
test('the same while a GM takes the whole job back', async () => {
  const whole = await dying(1e9, { npc: false, undo: true }), before = (await dying(1e9, { npc: false })).count, want = JSON.parse(whole.r); assert.deepEqual([want[0], want[1], want[3], want[4], want[8]], ['refunded', [0, 0], { 'Assault Rifle': 1 }, {}, 0]);
  for (let n = before + 1; n <= whole.count; n++) for (const lost of BOTH ? [false, true] : [n % 2 === 0]) { const x = await dying(n, { npc: false, undo: true, lost }); assert.equal(x.r, whole.r, `write ${n}${lost ? ', lost' : ''}`); }
});
