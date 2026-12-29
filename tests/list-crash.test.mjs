/** 0.25.0: a GM's browser that dies at any write of a job with several purchases, for a client. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { dying } from './sim/list.mjs';
/** Every write in turn: done and the answer never heard, or lost on the way. One of the two for each write; both with RFX_BOTH=1 (more memory). */
const BOTH = process.env.RFX_BOTH === '1';
test(`a GM's browser dies at any write of the whole group (a client): the next one finishes it, everything once`, async () => {
  const whole = await dying(1e9, { npc: true }), want = JSON.parse(whole.r); assert.equal(want[0], 'delivered', whole.r); assert.deepEqual(want[1], [0, 1750 - 1200]); assert.equal(want[8], 0); assert.ok(whole.count > 40, `${whole.count} writes`);
  for (let n = 1; n <= whole.count; n++) for (const lost of BOTH ? [false, true] : [n % 2 === 0]) { const x = await dying(n, { npc: true, lost }); assert.equal(x.r, whole.r, `write ${n}${lost ? ', lost' : ''}`); }
});
