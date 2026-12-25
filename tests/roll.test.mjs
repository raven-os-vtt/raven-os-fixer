/** The Fixer's Haggle roll has to include the die. Stand-in for RED 0.93.2's roll: the total is read from the roll object itself. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { world } from './sim/world.mjs';

class RedRoll {
  constructor(face, base) { this.face = face; this.base = base; this._evaluated = false; this.resultTotal = 0; this.faces = []; this.times = 0; }
  async evaluate() { if (this._evaluated) throw new Error('already evaluated'); this._evaluated = true; this.times += 1; this.total = this.face; return this; }
  async roll() { if (!this._evaluated) await this.evaluate(); this.faces = [this.face]; this.resultTotal = (this._evaluated ? this.total : 0) + this.base; return this; }
}
test('the die is rolled once and counts', async () => {
  const w = await world(); const { rollQuietly } = await import('../scripts/foundry/haggle.js');
  for (const face of [1, 7, 10]) { const r = await rollQuietly(new RedRoll(face, 20)); assert.equal(r.resultTotal, 20 + face); assert.deepEqual(r.faces, [face]); assert.equal(r.times, 1); }
  w.close();
});
