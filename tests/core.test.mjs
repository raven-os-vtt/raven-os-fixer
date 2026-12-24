import test from 'node:test';
import assert from 'node:assert/strict';
import { categoryOf, purchaseUnit, lineTotal, reviewFlags } from '../scripts/core/prices.js';
import { operatorCap } from '../scripts/core/reach.js';
import { resolveOverride } from '../scripts/core/overrides.js';
import { baselineRegistry, availability, RouteRegistry, retailProvider } from '../scripts/core/routes.js';
import { fixerSourcingHours, spendHours, stockHours, potentialHours, retailHours } from '../scripts/core/hours.js';
import { foldOrder, foldAll, actionsFor, canSee, canWithdraw, forPlayer, gmQueue, legacyCommitted, stepsDone, termsOf, STATE } from '../scripts/core/orders.js';
import { crewToolsDays } from '../scripts/core/crewtools.js';
import { assess, refundPlan, signature, withdrawal } from '../scripts/core/recovery.js';
import { buildPlan, publicPlan, fundsShort } from '../scripts/core/settlement.js';
import { tradesAs, explicitPairs } from '../scripts/core/identity.js';
import { eligibleFixers, normGroup, inGroup, settleGroups, resolveMember, unsettled } from '../scripts/core/groups.js';
import { stableId, eventId } from '../scripts/core/ids.js';

const P = (o) => ({ uuid: 'Compendium.x.Item.' + o.name, pack: 'x', type: 'gear', hasSource: true, isSystemPack: true, ...o });
const rifle = P({ name: 'Assault Rifle', type: 'weapon', price: 500 });
const agent = P({ name: 'Agent', price: 100 });
const sniper = P({ name: 'Very Expensive Thing', price: 1000 });
const ammo = P({ name: 'Rifle Ammo', type: 'ammo', variety: 'heavyRifle', price: 10 });
const grenade = P({ name: 'AP Grenade', type: 'ammo', variety: 'grenade', price: 100 });
const ivars = { actorId: 'IVARS', name: 'Ivars', rank: 5 };
const reg = baselineRegistry();

test('price categories use the covering tier', () => {
  assert.equal(categoryOf(500), 'expensive'); assert.equal(categoryOf(100), 'premium');
  assert.equal(categoryOf(600), 'veryExpensive'); assert.equal(categoryOf(0), 'free'); assert.equal(categoryOf(99999), 'superLuxury');
});
test('purchase units: ammo in tens, grenades and rockets singly', () => {
  assert.equal(purchaseUnit(ammo).size, 10); assert.equal(purchaseUnit(grenade).size, 1); assert.equal(purchaseUnit(rifle).size, 1);
  assert.equal(lineTotal(500, 2), 1000); assert.throws(() => lineTotal(500, 0)); assert.throws(() => lineTotal(12.5, 1));
});
test('unpriced items need review and are never free; missing sources are configurable', () => {
  assert.deepEqual(reviewFlags(P({ name: 'z', price: 0 })), ['Priced at 0eb']);
  assert.equal(reviewFlags(P({ name: 'z', price: undefined })).length, 1);
  const third = P({ name: 't', price: 50, hasSource: false, isSystemPack: false });
  assert.deepEqual(reviewFlags(third), []); assert.equal(reviewFlags(third, { requireSources: true }).length, 1);
});
test('Operator reach by rank', () => {
  assert.deepEqual([1, 2, 3, 6, 7, 8, 9, 10].map((r) => operatorCap(r)), [100, 100, 500, 500, 1000, 1000, 5000, Infinity]);
});
test('ACCEPTANCE empty merchant world: 100eb ordinary, 500eb via an Operator 3+ Fixer, 1,000eb needs another route', () => {
  const ctx = { fixers: [ivars], overrides: [] };
  assert.deepEqual(availability(agent, ctx, reg).offers.map((o) => o.kind), ['retail', 'fixer']);
  const r = availability(rifle, ctx, reg); assert.deepEqual(r.offers.map((o) => o.routeId), ['fixer:IVARS']);
  assert.equal(availability(rifle, { fixers: [{ ...ivars, rank: 3 }] }, reg).offers.length, 1);
  assert.equal(availability(rifle, { fixers: [{ ...ivars, rank: 2 }] }, reg).reason, 'Needs another route');
  const v = availability(sniper, ctx, reg); assert.equal(v.offers.length, 0); assert.equal(v.reason, 'Needs another route'); assert.equal(v.hidden, false);
  assert.equal(availability(sniper, { fixers: [{ ...ivars, rank: 7 }] }, reg).offers.length, 1);
  assert.equal(availability(agent, { fixers: [] }, reg).offers[0].routeId, 'retail'); // no Fixers, no shops: still works
});
test('ACCEPTANCE last shop sells out: its offer goes, the baseline stays; overrides still win', () => {
  let stock = 1;
  const shop = { id: 'shop:test', offers: (p) => (p === rifle && stock > 0 ? [{ routeId: 'shop:test', kind: 'shop', label: 'Shop', unitPrice: 450, stock }] : []) };
  const r2 = baselineRegistry().register(shop); const ctx = { fixers: [ivars] };
  assert.deepEqual(availability(rifle, ctx, r2).offers.map((o) => o.kind), ['fixer', 'shop']);
  stock = 0; assert.deepEqual(availability(rifle, ctx, r2).offers.map((o) => o.kind), ['fixer']);
  assert.equal(availability(rifle, { ...ctx, overrides: [{ scope: 'item', key: rifle.uuid, status: 'disabled' }] }, r2).hidden, true);
  const res = availability(rifle, { ...ctx, overrides: [{ scope: 'item', key: rifle.uuid, status: 'restricted' }] }, r2);
  assert.equal(res.offers.length, 1); assert.equal(res.offers[0].needsApproval, true);
  const broken = new RouteRegistry().register(retailProvider).register({ id: 'bad', offers: () => { throw new Error('x'); } });
  assert.equal(availability(agent, {}, broken).offers.length, 1); // a broken provider loses only its own offers
});
test('override resolver: item beats pack; specialist and market-only need an authorized route', () => {
  const rules = [{ scope: 'pack', key: 'x', status: 'disabled' }, { scope: 'item', key: rifle.uuid, status: 'allowed' }];
  assert.equal(resolveOverride(rifle, rules).status, 'allowed'); assert.equal(resolveOverride(agent, rules).status, 'disabled');
  const spec = [{ scope: 'item', key: rifle.uuid, status: 'specialist', routes: ['fixer:IVARS'] }];
  assert.equal(availability(rifle, { fixers: [ivars, { actorId: 'B', name: 'B', rank: 9 }], overrides: spec }, reg).offers.length, 1);
  assert.equal(availability(rifle, { fixers: [ivars], overrides: [{ scope: 'item', key: rifle.uuid, status: 'marketOnly', routes: ['market'] }] }, reg).reason, 'Market only');
  assert.equal(resolveOverride(rifle, [{ scope: 'item', key: rifle.uuid, status: 'military' }]).status, 'allowed'); // unknown labels are ignored, never invented
});
test('hours: a 500eb rifle is 5h sourced, 5.5h with Haggle, 0.5h from stock', () => {
  assert.equal(fixerSourcingHours('expensive'), 5); assert.equal(fixerSourcingHours('expensive', { haggle: true }), 5.5); assert.equal(stockHours(), 0.5);
});
test('ACCEPTANCE time: three days, use 5h then 0.5h → two whole days and 2.5h remain', () => {
  const a = spendHours({ days: 3, bank: 0 }, 5); assert.deepEqual([a.ok, a.drawDays, a.days, a.bank], [true, 1, 2, 3]);
  const b = spendHours(a, 0.5); assert.deepEqual([b.drawDays, b.days, b.bank], [0, 2, 2.5]);
  const c = spendHours({ days: 3, bank: 0 }, 16); assert.deepEqual([c.drawDays, c.days, c.bank], [2, 1, 0]); // work may span days
  assert.equal(spendHours({ days: 0, bank: 1 }, 5).ok, false); assert.deepEqual(spendHours({ days: 0, bank: 1 }, 5).days, 0);
});

/* ---------------- orders ---------------- */
let clock = 1000;
const ev = (type, role, author, extra = {}) => ({ orderId: 'O1', type, role, author, time: clock += 10, edited: false, ...extra });
const request = (extra = {}) => ev('request', 'customer', 'ronin', { customerActorId: 'RONIN', fixerActorId: 'IVARS', fixerUserId: 'kieran', routeId: 'fixer:IVARS',
  line: { uuid: rifle.uuid, name: 'Assault Rifle', unitPrice: 500, qty: 1 }, total: 500, ...extra });
const fulfil = (total = 500, rev = 0, extra = {}) => ev('fulfil', 'fixer', 'kieran', { total, rev, ...extra });

test('ACCEPTANCE default request: one click at 500, Fixer fulfils at 500 without the customer returning', () => {
  const o = foldOrder([request(), fulfil(500)]); assert.equal(o.state, STATE.READY); assert.equal(o.charge, 500);
  const d = foldOrder([request(), fulfil(500), ev('settling', 'executor', 'gm'), ev('settled', 'executor', 'gm', { ok: true, result: {} })]);
  assert.equal(d.state, STATE.DELIVERED);
  assert.deepEqual(actionsFor(foldOrder([request()]), { userId: 'kieran' }), ['fulfil', 'revise', 'refuse', 'haggle-buy']);
  assert.deepEqual(actionsFor(foldOrder([request()]), { userId: 'ronin' }), ['cancel']);
});
test('ACCEPTANCE changed terms: 550 blocks until accepted; decline, cancel and stale approvals cannot charge; 480 proceeds', () => {
  assert.equal(foldOrder([request(), fulfil(550)]).state, STATE.REQUESTED); // a fulfil above approval is ignored
  const rev = ev('revise', 'fixer', 'kieran', { rev: 1, total: 550, reason: 'Supplier raised the price' });
  const pend = foldOrder([request(), rev]); assert.equal(pend.state, STATE.REVISED);
  assert.deepEqual([pend.pending.original, pend.pending.total, pend.pending.delta, pend.pending.reason], [500, 550, 50, 'Supplier raised the price']);
  assert.equal(foldOrder([request(), rev, fulfil(550, 1)]).state, STATE.REVISED); // cannot fulfil an unapproved revision
  const acc = ev('accept', 'customer', 'ronin', { rev: 1 });
  const ok = foldOrder([request(), rev, acc, fulfil(550, 1)]); assert.equal(ok.state, STATE.READY); assert.equal(ok.charge, 550);
  assert.equal(foldOrder([request(), rev, ev('decline', 'customer', 'ronin', { rev: 1 }), fulfil(550, 1)]).state, STATE.DECLINED);
  assert.equal(foldOrder([request(), ev('cancel', 'customer', 'ronin'), fulfil(500)]).state, STATE.CANCELLED);
  const rev2 = ev('revise', 'fixer', 'kieran', { rev: 2, total: 600, reason: 'again' });
  const stale = foldOrder([request(), rev, rev2, ev('accept', 'customer', 'ronin', { rev: 1 }), fulfil(600, 2)]);
  assert.equal(stale.state, STATE.REVISED); assert.equal(stale.authorizedTotal, 500); // approval of rev 1 does not approve rev 2
  assert.equal(foldOrder([request(), rev, acc, fulfil(500, 0)]).state, STATE.REQUESTED); // fulfil for the old terms is stale
  const low = foldOrder([request(), fulfil(480)]); assert.equal(low.state, STATE.READY); assert.equal(low.charge, 480);
});
test('only the entitled party counts; edited records isolate the order', () => {
  assert.equal(foldOrder([request(), ev('fulfil', 'fixer', 'mallory', { total: 500, rev: 0 })]).state, STATE.REQUESTED);
  assert.equal(foldOrder([request(), ev('fulfil', 'customer', 'kieran', { total: 500, rev: 0 })]).state, STATE.REQUESTED); // right user, wrong record
  const forged = foldOrder([request(), ev('revise', 'fixer', 'kieran', { rev: 1, total: 900 }), ev('accept', 'customer', 'kieran', { rev: 1 })]);
  assert.equal(forged.state, STATE.REVISED); // the Fixer cannot approve for the customer
  assert.equal(foldOrder([request(), ev('settled', 'executor', 'gm', { ok: true })]).state, STATE.REQUESTED); // no settle without a claim
  const ed = foldOrder([request(), { ...fulfil(500), edited: true }]); assert.equal(ed.state, STATE.ATTENTION);
  assert.equal(foldOrder([{ ...request(), edited: true }]).state, STATE.ATTENTION);
  assert.equal(foldOrder([request({ total: 400 })]).state, STATE.ATTENTION); // total must equal price × quantity
  assert.equal(foldOrder([fulfil(500)]), null);
});
test('direct retail is Ready at once; cancel after the claim is too late', () => {
  const r = ev('request', 'customer', 'ronin', { customerActorId: 'RONIN', routeId: 'retail', line: { uuid: agent.uuid, name: 'Agent', unitPrice: 100, qty: 1 }, total: 100 });
  assert.equal(foldOrder([r]).state, STATE.READY);
  assert.equal(foldOrder([r, ev('settling', 'executor', 'gm'), ev('cancel', 'customer', 'ronin')]).state, STATE.SETTLING);
});
test('GM approval is a stored state, separate from waiting for authority', () => {
  const hold = ev('hold', 'executor', 'gm', { reason: 'Restricted item' });
  const h = foldOrder([request(), hold]); assert.equal(h.state, STATE.APPROVAL);
  assert.deepEqual(actionsFor(h, { userId: 'gm', isGM: true }), ['approve', 'reject']);
  const hf = [request(), hold, fulfil(500)]; assert.equal(foldOrder(hf).state, STATE.APPROVAL); // nothing proceeds while held
  assert.equal(foldOrder([...hf, ev('approve', 'executor', 'gm')]).state, STATE.READY); // the Fixer's fulfil is kept and applies once approved
  const ap = foldOrder([request(), hold, ev('approve', 'executor', 'gm'), fulfil(500)]); assert.equal(ap.state, STATE.READY); assert.equal(ap.approved, true);
  assert.equal(foldOrder([request(), fulfil(500), ev('hold', 'executor', 'gm'), ev('approve', 'executor', 'gm')]).state, STATE.READY); // returns to where it was
  assert.equal(foldOrder([request(), hold, ev('reject', 'executor', 'gm', { reason: 'No' })]).state, STATE.DECLINED);
  assert.equal(foldOrder([request(), hold, ev('approve', 'executor', 'gm'), ev('hold', 'executor', 'gm')]).state, STATE.REQUESTED); // approved once, not held again
  assert.equal(foldOrder([request(), ev('approve', 'customer', 'ronin')]).approved, false); // players cannot approve
  const att = foldOrder([request(), { ...fulfil(500), edited: true }, ev('close', 'executor', 'gm')]); assert.equal(att.state, STATE.CANCELLED);
  const stuck = foldOrder([request(), fulfil(500), ev('settling', 'executor', 'gm')]);
  assert.equal(gmQueue([h, stuck, foldOrder([request()])], { now: stuck.claimedAt + 120000 }).length, 2);
});
test('ACCEPTANCE two buyers: independent approvals; visibility stays with the parties', () => {
  const a = request(); const b = { ...request({ total: 500 }), orderId: 'O2', author: 'tito', customerActorId: 'TITO' };
  const all = foldAll([a, fulfil(450), b, { ...fulfil(550), orderId: 'O2' }]);
  const o1 = all.find((o) => o.id === 'O1'), o2 = all.find((o) => o.id === 'O2');
  assert.equal(o1.charge, 450); assert.equal(o2.state, STATE.REQUESTED); assert.equal(o2.charge, null); // B's surcharge is not covered by A's saving
  assert.equal(canSee(o1, 'tito', false), false); assert.equal(canSee(o1, 'kieran', false), true); assert.equal(canSee(o1, 'x', true), true);
});

/* ---------------- settlement plan ---------------- */
const facts = (over = {}) => ({ product: rifle, customer: { exists: true, identity: { ok: true }, wealth: 800, inCombat: false },
  fixer: { exists: true, identity: { ok: true }, sameGroup: true, wealth: 600, rank: 5, time: { kind: 'ok', days: 3, bank: 0 } }, overrides: [], handOff: false, ...over });
test('plan: customer pays once, Fixer nets charge − supplier cost, item issued once, 5h', () => {
  const p = buildPlan(foldOrder([request(), fulfil(500)]), facts());
  assert.equal(p.ok, true); assert.deepEqual(p.wallets.map((w) => [w.actorId, w.delta]), [['RONIN', -500], ['IVARS', 0]]);
  assert.deepEqual(p.deliver, { uuid: rifle.uuid, name: 'Assault Rifle', amount: 1, qty: 1, unitSize: 1, to: 'RONIN', mode: 'inventory' });
  assert.deepEqual([p.time.hours, p.time.drawDays, p.time.daysAfter, p.time.bankAfter], [5, 1, 2, 3]);
  const low = buildPlan(foldOrder([request(), fulfil(480)]), facts()); assert.deepEqual(low.wallets.map((w) => w.delta), [-480, -20]);
  const pub = publicPlan(p); assert.equal(pub.supplierCost, undefined); assert.equal(pub.wallets, undefined); // privacy
});
test('plan refuses: cannot pay, cannot front, beyond reach, wrong owner, other group, price rise, combat holds goods', () => {
  const o = foldOrder([request(), fulfil(500)]);
  assert.equal(buildPlan(o, facts({ customer: { exists: true, identity: { ok: true }, wealth: 499 } })).wait, 'funds-customer'); // a wait, not a failure
  assert.equal(buildPlan(o, facts({ fixer: { ...facts().fixer, wealth: 499 } })).wait, 'funds-fixer');
  assert.match(buildPlan(o, facts({ fixer: { ...facts().fixer, rank: 2 } })).problems[0], /reach/);
  assert.equal(buildPlan(o, facts({ customer: { exists: true, identity: { ok: false, why: 'not-owner' }, wealth: 800 } })).ok, false);
  assert.equal(buildPlan(o, facts({ fixer: { ...facts().fixer, sameGroup: false } })).ok, false);
  assert.equal(buildPlan(o, facts({ product: null })).ok, false);
  assert.equal(buildPlan(o, facts({ product: { ...rifle, price: 0 } })).ok, false);
  assert.equal(buildPlan(o, facts({ fixer: { ...facts().fixer, time: { kind: 'ok', days: 0, bank: 1 } } })).wait, 'downtime');
  assert.equal(buildPlan(o, facts({ customer: { exists: true, identity: { ok: true }, wealth: 800, inCombat: true } })).wait, 'combat');
  const r = foldOrder([ev('request', 'customer', 'ronin', { customerActorId: 'RONIN', routeId: 'retail', line: { uuid: agent.uuid, name: 'Agent', unitPrice: 100, qty: 1 }, total: 100 })]);
  assert.equal(buildPlan(r, facts({ product: agent, fixer: undefined, customer: { exists: true, identity: { ok: true }, wealth: 800 } })).charge, 100);
  assert.match(buildPlan(r, facts({ product: { ...agent, price: 120 }, fixer: undefined })).problems[0], /retail/);
  const restricted = facts({ overrides: [{ scope: 'item', key: rifle.uuid, status: 'restricted' }] });
  assert.equal(buildPlan(o, restricted).needsApproval, true); assert.equal(buildPlan({ ...o, approved: true }, restricted).ok, true);
  const amm = foldOrder([ev('request', 'customer', 'ronin', { customerActorId: 'RONIN', routeId: 'retail', line: { uuid: ammo.uuid, name: 'Rifle Ammo', unitPrice: 10, qty: 3 }, total: 30 })]);
  assert.equal(buildPlan(amm, facts({ product: ammo, fixer: undefined })).deliver.amount, 30); // 3 boxes of 10
});

test('downtime: live never bypasses an unknown balance; retail costs 0.5h per transaction; GM can switch it off', () => {
  const o = foldOrder([request(), fulfil(500)]);
  const f = (time, live = true) => facts({ live, fixer: { ...facts().fixer, time } });
  assert.equal(buildPlan(o, f({ kind: 'no-account' })).wait, 'downtime-setup');
  assert.equal(buildPlan(o, f({ kind: 'no-crewtools' })).wait, 'downtime-setup');
  assert.equal(buildPlan(o, f({ kind: 'no-account' }, false)).ok, true);             // a preview may proceed, marked unchecked
  assert.equal(buildPlan(o, f({ kind: 'no-account' }, false)).time.known, false);
  const off = buildPlan(o, f({ kind: 'off' })); assert.equal(off.ok, true); assert.equal(off.time.charge, false); assert.equal(off.time.hours, 0);
  assert.equal(buildPlan(o, f({ kind: 'ok', days: 0, bank: 4.5 })).wait, 'downtime');  // 5h needed
  const part = buildPlan(o, f({ kind: 'ok', days: 1, bank: 2.5 })); assert.deepEqual([part.time.drawDays, part.time.daysAfter, part.time.bankAfter], [1, 0, 5.5]);
  const r = foldOrder([ev('request', 'customer', 'ronin', { customerActorId: 'RONIN', routeId: 'retail', line: { uuid: ammo.uuid, name: 'Rifle Ammo', unitPrice: 10, qty: 5 }, total: 50 })]);
  const rp = buildPlan(r, facts({ live: true, product: ammo, fixer: undefined, customer: { exists: true, identity: { ok: true }, wealth: 800, time: { kind: 'ok', days: 0, bank: 0.5 } } }));
  assert.deepEqual([rp.time.hours, rp.time.actorId, rp.time.drawDays, rp.time.bankAfter, rp.deliver.amount], [0.5, 'RONIN', 0, 0, 50]); // five boxes, one transaction, 0.5h
  assert.equal(buildPlan(r, facts({ live: true, product: ammo, fixer: undefined, customer: { exists: true, identity: { ok: true }, wealth: 800, time: { kind: 'ok', days: 0, bank: 0 } } })).wait, 'downtime');
});
test('live settlement records: claim carries the plan; release returns to Ready; recovery and waits', () => {
  const base = [request({ live: true }), fulfil(500)];
  assert.equal(foldOrder(base).live, true); assert.equal(foldOrder([request(), fulfil(500)]).live, false); // old requests are never live
  const w = foldOrder([...base, ev('wait', 'executor', 'gm', { kind: 'downtime' })]); assert.equal(w.state, STATE.READY); assert.equal(w.waiting.kind, 'downtime');
  assert.equal(gmQueue([w]).length, 0);
  assert.equal(gmQueue([foldOrder([...base, ev('wait', 'executor', 'gm', { kind: 'downtime-setup' })])]).length, 1); // needs a GM
  const claim = ev('settling', 'executor', 'gm', { rev: 0, live: true, plan: { charge: 500 } });
  const c = foldOrder([...base, ev('wait', 'executor', 'gm', { kind: 'combat' }), claim]); assert.equal(c.state, STATE.SETTLING); assert.equal(c.waiting, null); assert.equal(c.claim.plan.charge, 500);
  const rel = foldOrder([...base, claim, ev('released', 'executor', 'gm', { attempt: 0, kind: 'downtime', reason: 'A day is reserved.' })]);
  assert.deepEqual([rel.state, rel.attempt, rel.waiting.kind], [STATE.READY, 1, 'downtime']);
  assert.equal(foldOrder([...base, claim, ev('released', 'executor', 'gm', { attempt: 0, kind: 'downtime' }), ev('settling', 'executor', 'gm', { rev: 0, live: true })]).state, STATE.READY); // a stale claim id cannot re-claim
  assert.equal(foldOrder([...base, claim, ev('released', 'executor', 'gm', { attempt: 0, kind: 'downtime' }), ev('settling', 'executor', 'gm', { rev: 1, live: true })]).state, STATE.SETTLING);
  const mid = foldOrder([...base, claim, ev('step', 'executor', 'gm', { attempt: 0, step: 'time' }), ev('step', 'executor', 'gm', { attempt: 0, step: 'wallet' })]);
  assert.deepEqual(Object.keys(mid.steps), ['time', 'wallet']);
  assert.equal(foldOrder([...base, claim, ev('step', 'executor', 'gm', { attempt: 0, step: 'time' }), ev('released', 'executor', 'gm', { attempt: 0, kind: 'downtime' })]).state, STATE.SETTLING); // no release once something moved
  assert.equal(foldOrder([...base, claim, ev('resume', 'executor', 'gm', { rev: 1 })]).resumes, 1);
  assert.equal(foldOrder([...base, claim, ev('cancel', 'customer', 'ronin')]).state, STATE.SETTLING); // too late to cancel
});

test('ACCEPTANCE awaiting funds: two distinct waits, the shortfall goes to the affected player only, nothing is isolated', () => {
  const o = foldOrder([request(), ev('fulfil', 'fixer', 'kieran', { total: 500, rev: 0 })]);
  const c = buildPlan(o, facts({ customer: { exists: true, identity: { ok: true }, wealth: 380 } }));
  assert.equal(c.ok, false); assert.equal(c.wait, 'funds-customer');
  assert.equal(c.private.actorId, 'RONIN'); assert.match(c.private.text, /120eb short/);
  assert.doesNotMatch(c.problems.join(' '), /\d/);                    // the public reason carries no numbers
  const f = buildPlan(o, facts({ fixer: { ...facts().fixer, wealth: 350 } }));
  assert.equal(f.wait, 'funds-fixer'); assert.equal(f.private.actorId, 'IVARS'); assert.match(f.private.text, /150eb short/);
  assert.doesNotMatch(f.problems.join(' '), /\d/);
  assert.equal(buildPlan(o, facts({ customer: { exists: true, identity: { ok: true }, wealth: 380 }, fixer: { ...facts().fixer, wealth: 0 } })).wait, 'funds-customer'); // the customer first
  assert.equal(fundsShort({ customerActorId: 'A', fixerActorId: null }, { customer: 100 }, { charge: 100, supplierCost: 100 }), null);
  // Downtime is private in the same way: the customer learns that the Fixer's time is awaited, not how much the Fixer has.
  const d = buildPlan(o, facts({ fixer: { ...facts().fixer, time: { kind: 'ok', days: 0, bank: 2 } } }));
  assert.equal(d.wait, 'downtime'); assert.equal(d.private.actorId, 'IVARS'); assert.match(d.private.text, /5 work hours/); assert.doesNotMatch(d.problems.join(' '), /\d/);
  // The wait shows on a Ready order; both sides may still back out; it is not in the GM queue.
  const w = foldOrder([request(), ev('fulfil', 'fixer', 'kieran', { total: 500, rev: 0 }), ev('wait', 'executor', 'gm', { kind: 'funds-customer', reason: c.problems[0], private: c.private })]);
  assert.equal(w.state, STATE.READY); assert.equal(w.waiting.kind, 'funds-customer'); assert.equal(w.waiting.private.actorId, 'RONIN');
  assert.ok(actionsFor(w, { userId: 'ronin' }).includes('cancel')); assert.ok(actionsFor(w, { userId: 'kieran' }).includes('refuse'));
  assert.deepEqual(gmQueue([w]), []); assert.deepEqual(actionsFor(w, { userId: 'gm', isGM: true }), []);
  assert.equal(foldOrder([request(), ev('fulfil', 'fixer', 'kieran', { total: 500, rev: 0 }), ev('wait', 'executor', 'gm', { kind: 'funds-fixer' }), ev('refuse', 'fixer', 'kieran', {})]).state, STATE.DECLINED);
});
test('ACCEPTANCE a settlement parked part-way keeps its progress, cannot be cancelled, carries on after a resume', () => {
  const base = [request({ live: true }), ev('fulfil', 'fixer', 'kieran', { total: 500, rev: 0 })];
  const claim = ev('settling', 'executor', 'gm', { rev: 0, live: true, plan: { ok: true } });
  const time = ev('step', 'executor', 'gm', { attempt: 0, step: 'time' });
  const pause = ev('pause', 'executor', 'gm', { rev: 0, attempt: 0, kind: 'funds-customer', reason: 'Waiting for the customer to have the funds.', private: { actorId: 'RONIN', text: 'You need 500eb for this order and are 120eb short.' } });
  const p = foldOrder([...base, claim, time, pause]);
  assert.equal(p.state, STATE.SETTLING); assert.equal(p.paused.kind, 'funds-customer'); assert.deepEqual(stepsDone(p), ['work hours spent']);
  assert.deepEqual(actionsFor(p, { userId: 'ronin' }), []); assert.deepEqual(actionsFor(p, { userId: 'kieran' }), []); // committed: no backing out
  assert.deepEqual(gmQueue([p], { now: clock + 10 ** 9 }), []);            // parked is not "stuck": no GM needed
  assert.deepEqual(actionsFor(p, { userId: 'gm', isGM: true }), ['review']); // 0.4.0: never closed outright, paused for review
  assert.equal(foldOrder([...base, claim, time, pause, ev('cancel', 'customer', 'ronin')]).state, STATE.SETTLING);
  const r = foldOrder([...base, claim, time, pause, ev('resume', 'executor', 'gm', { rev: 1 })]);
  assert.equal(r.paused, null); assert.equal(r.steps.time, true); assert.equal(r.resumes, 1);
  const again = foldOrder([...base, claim, time, pause, ev('resume', 'executor', 'gm', { rev: 1 }), ev('pause', 'executor', 'gm', { rev: 1, attempt: 0, kind: 'combat' })]);
  assert.equal(again.paused.kind, 'combat');
  const done = foldOrder([...base, claim, time, pause, ev('resume', 'executor', 'gm', { rev: 1 }), ev('step', 'executor', 'gm', { attempt: 0, step: 'wallet' }), ev('step', 'executor', 'gm', { attempt: 0, step: 'item' }), ev('settled', 'executor', 'gm', { ok: true, result: { ok: true } })]);
  assert.equal(done.state, STATE.DELIVERED);
  // A close written by 0.3.x is still read (never reopened), and is listed for a look by hand until a GM marks it reviewed.
  const closed = foldOrder([...base, claim, time, pause, ev('close', 'executor', 'gm', {})]);
  assert.equal(closed.state, STATE.CANCELLED); assert.match(closed.reason, /work hours spent/); assert.deepEqual(closed.legacyCommitted, ['work hours spent']);
  assert.equal(legacyCommitted([closed]).length, 1); assert.deepEqual(actionsFor(closed, { userId: 'gm', isGM: true }), ['ack']);
  assert.equal(legacyCommitted([foldOrder([...base, claim, time, pause, ev('close', 'executor', 'gm', {}), ev('ack', 'executor', 'gm', {})])]).length, 0);
  // Claimed with nothing done and short of funds: handed back to Ready with the reason, where it can be cancelled.
  const back = foldOrder([...base, claim, ev('released', 'executor', 'gm', { attempt: 0, kind: 'funds-fixer', reason: 'x' })]);
  assert.equal(back.state, STATE.READY); assert.equal(back.waiting.kind, 'funds-fixer'); assert.ok(actionsFor(back, { userId: 'ronin' }).includes('cancel'));
});
test('a cancel or refusal that reaches the server before the claim wins; after it, it is too late', () => {
  const base = [request({ live: true }), ev('fulfil', 'fixer', 'kieran', { total: 500, rev: 0 })];
  const cancelFirst = foldOrder([...base, ev('cancel', 'customer', 'ronin'), ev('settling', 'executor', 'gm', { rev: 0, live: true })]);
  assert.equal(cancelFirst.state, STATE.CANCELLED);
  const claimFirst = foldOrder([...base, ev('settling', 'executor', 'gm', { rev: 0, live: true }), ev('cancel', 'customer', 'ronin')]);
  assert.equal(claimFirst.state, STATE.SETTLING); assert.match(claimFirst.notes.join(' '), /too late/);
  // A fulfil sent from a stale window after the customer cancelled does nothing.
  const stale = foldOrder([request(), ev('cancel', 'customer', 'ronin'), ev('fulfil', 'fixer', 'kieran', { total: 500, rev: 0 })]);
  assert.equal(stale.state, STATE.CANCELLED); assert.equal(stale.charge, null);
});

/* ---------------- recovery (0.4.0) ---------------- */
const live = () => [request({ live: true }), ev('fulfil', 'fixer', 'kieran', { total: 500, rev: 0 }), ev('settling', 'executor', 'gm', { rev: 0, live: true, plan: { ok: true } })];
const stepEv = (s) => ev('step', 'executor', 'gm', { attempt: 0, step: s });
test('ACCEPTANCE pause for review: stops automatic continuation and player cancels, stays in the GM queue, keeps late step evidence', () => {
  const base = [...live(), stepEv('time'), ev('pause', 'executor', 'gm', { rev: 0, attempt: 0, kind: 'funds-customer' })];
  const r = foldOrder([...base, ev('review', 'executor', 'gm', { rev: 0 })]);
  assert.equal(r.state, STATE.REVIEW); assert.equal(r.paused, null); assert.equal(r.review.was.kind, 'funds-customer');
  assert.deepEqual(actionsFor(r, { userId: 'ronin' }), []); assert.deepEqual(actionsFor(r, { userId: 'kieran' }), []);
  assert.deepEqual(actionsFor(r, { userId: 'gm', isGM: true }), ['resolve']); assert.equal(gmQueue([r]).length, 1);
  // The executor's automatic resume loses: the order is no longer Settling. A cancel is too late. A wallet step that landed a moment later still counts.
  const after = foldOrder([...base, ev('review', 'executor', 'gm', { rev: 0 }), ev('resume', 'executor', 'gm', { rev: 1 }), ev('cancel', 'customer', 'ronin'), stepEv('wallet')]);
  assert.equal(after.state, STATE.REVIEW); assert.equal(after.resumes, 0); assert.equal(after.steps.wallet, true);
  // A second pause, or one from a stale window, does nothing. A preview cannot be paused.
  assert.equal(foldOrder([...base, ev('review', 'executor', 'gm', { rev: 0 }), ev('review', 'executor', 'gm', { rev: 0 })]).reviews, 1);
  assert.equal(foldOrder([request(), ev('fulfil', 'fixer', 'kieran', { total: 500, rev: 0 }), ev('settling', 'executor', 'gm', { rev: 0, live: false }), ev('review', 'executor', 'gm', { rev: 0 })]).state, STATE.SETTLING);
  // Ordinary automatic waits are untouched: a parked order with no review still carries on.
  assert.equal(foldOrder([...base, ev('resume', 'executor', 'gm', { rev: 1 })]).paused, null);
});
test('ACCEPTANCE resolve: resume, refund and manual; one decision per round; no resume once a refund has begun', () => {
  const rev = [...live(), stepEv('time'), stepEv('wallet'), ev('review', 'executor', 'gm', { rev: 0 })];
  const resumed = foldOrder([...rev, ev('decide', 'executor', 'gm', { rev: 0, choice: 'resume' })]);
  assert.equal(resumed.state, STATE.SETTLING); assert.equal(resumed.claimedAt, 0); assert.equal(resumed.steps.wallet, true); // due at once, progress kept
  const done = foldOrder([...rev, ev('decide', 'executor', 'gm', { rev: 0, choice: 'resume' }), ev('resume', 'executor', 'gm', { rev: 1 }), stepEv('item'), ev('settled', 'executor', 'gm', { ok: true, result: { ok: true } })]);
  assert.equal(done.state, STATE.DELIVERED);
  const refunding = foldOrder([...rev, ev('decide', 'executor', 'gm', { rev: 0, choice: 'refund' })]);
  assert.equal(refunding.state, STATE.REFUNDING); assert.equal(refunding.compensating, true); assert.deepEqual(actionsFor(refunding, { userId: 'gm', isGM: true }), ['withdraw']); // asked for, not begun
  const refunded = foldOrder([...rev, ev('decide', 'executor', 'gm', { rev: 0, choice: 'refund' }), ev('rstep', 'executor', 'gm', { step: 'wallet' }), ev('refunded', 'executor', 'gm', { adjust: [{ kind: 'eb', actorId: 'RONIN', amount: 500 }] })]);
  assert.equal(refunded.state, STATE.REFUNDED); assert.equal(refunded.refund.adjust[0].amount, 500); assert.equal(refunded.rsteps.wallet, true);
  // Two GM clients: both write decision 0; the server keeps one page, and a second decision with the same number is ignored anyway.
  const two = foldOrder([...rev, ev('decide', 'executor', 'gm', { rev: 0, choice: 'refund' }), ev('decide', 'executor', 'gm2', { rev: 0, choice: 'resume' })]);
  assert.equal(two.state, STATE.REFUNDING);
  // The refund cannot be paid: back to the GM. Resume is refused from now on; a retry of the refund or a manual resolution is not.
  const held = [...rev, ev('decide', 'executor', 'gm', { rev: 0, choice: 'refund' }), ev('reconcile', 'executor', 'gm', { rev: 1, reason: 'Ivars is 20eb short.' })];
  const h = foldOrder(held);
  assert.equal(h.state, STATE.RECONCILE); assert.match(h.reconcile.reason, /short/); assert.equal(gmQueue([h]).length, 1);
  assert.equal(foldOrder([...held, ev('decide', 'executor', 'gm', { rev: 1, choice: 'resume' })]).state, STATE.RECONCILE);
  assert.equal(foldOrder([...held, ev('decide', 'executor', 'gm', { rev: 1, choice: 'refund' })]).state, STATE.REFUNDING);
  // Manual: needs an explanation; closes for good; the explanation and what was kept stay on the order.
  assert.equal(foldOrder([...rev, ev('decide', 'executor', 'gm', { rev: 0, choice: 'manual', note: '  ' })]).state, STATE.REVIEW);
  const m = foldOrder([...rev, ev('decide', 'executor', 'gm', { rev: 0, choice: 'manual', note: 'Shipment intercepted.', kept: ['Ronin paid 500eb'], outstanding: ['Delivery: not delivered'] }), ev('resume', 'executor', 'gm', { rev: 1 }), stepEv('item'), ev('decide', 'executor', 'gm', { rev: 1, choice: 'refund' })]);
  assert.equal(m.state, STATE.RESOLVED); assert.equal(m.resolution.note, 'Shipment intercepted.'); assert.deepEqual(m.resolution.kept, ['Ronin paid 500eb']);
  assert.equal(m.steps.item, undefined); assert.deepEqual(actionsFor(m, { userId: 'gm', isGM: true }), []); assert.equal(gmQueue([m]).length, 0);
});
test('a live settlement that stops part-way waits for reconciliation; one refused before anything started can still simply be closed', () => {
  const part = foldOrder([...live(), stepEv('time'), ev('settled', 'executor', 'gm', { ok: false, result: { problems: ['Settlement stopped: partial.'] } })]);
  assert.equal(part.state, STATE.RECONCILE); assert.deepEqual(actionsFor(part, { userId: 'gm', isGM: true }), ['resolve']);
  const none = foldOrder([...live(), ev('settled', 'executor', 'gm', { ok: false, result: { problems: ['Not sold here'] } })]);
  assert.equal(none.state, STATE.ATTENTION); assert.deepEqual(actionsFor(none, { userId: 'gm', isGM: true }), ['close', 'resolve']);
  assert.equal(foldOrder([...live(), ev('settled', 'executor', 'gm', { ok: false, result: {} }), ev('decide', 'executor', 'gm', { rev: 0, choice: 'manual', note: 'x' })]).state, STATE.RESOLVED);
});
const proofs = (o = {}) => ({
  time: { applies: true, actorId: 'IVARS', exists: true, charged: null, spendDays: null, refunded: null, ...(o.time ?? {}) },
  wallets: o.wallets ?? [{ actorId: 'RONIN', exists: true, paid: null, refunded: null, wealth: 0 }, { actorId: 'IVARS', exists: true, paid: null, refunded: null, wealth: 600 }],
  item: { actorId: 'RONIN', exists: true, want: 1, have: 0, name: 'Assault Rifle', amount: 1, ...(o.item ?? {}) },
});
const paidWallets = (fixerWealth = 650) => [{ actorId: 'RONIN', exists: true, paid: -500, refunded: null, wealth: 0 }, { actorId: 'IVARS', exists: true, paid: 50, refunded: null, wealth: fixerWealth }];
test('ACCEPTANCE refund reverses what is confirmed: customer +500, Fixer -50 (not -500), exactly the hours spent', () => {
  const o = foldOrder([...live(), stepEv('time'), stepEv('wallet')]);
  const p = proofs({ time: { charged: 5 }, wallets: paidWallets() }), a = assess(o, p), r = refundPlan(o, a, p);
  assert.deepEqual(a.done, ['time', 'wallet']); assert.deepEqual(a.outstanding, ['item']); assert.deepEqual(a.uncertain, []);
  assert.equal(r.ok, true);
  assert.deepEqual(r.adjust, [{ kind: 'eb', actorId: 'RONIN', amount: 500 }, { kind: 'eb', actorId: 'IVARS', amount: -50 }, { kind: 'hours', actorId: 'IVARS', amount: 5 }]);
  // Downtime: one 8h day drawn, 5h spent, 3h left -> +5h = 8h; with 2h more spent since (1h left) -> 6h. A Crew Tools day is never restored as well.
  assert.equal(3 + r.adjust[2].amount, 8); assert.equal(1 + r.adjust[2].amount, 6);
  // The Fixer has spent the margin since: no debt. Nothing is refunded and it waits for the GM.
  const poor = proofs({ time: { charged: 5 }, wallets: paidWallets(30) }), rp = refundPlan(o, assess(o, poor), poor);
  assert.equal(rp.ok, false); assert.deepEqual(rp.short, [{ actorId: 'IVARS', by: 20, needs: 50 }]);
  // Already given back once: never twice.
  const again = proofs({ time: { charged: 5, refunded: 5 }, wallets: paidWallets().map((w) => ({ ...w, refunded: -w.paid })) });
  assert.equal(refundPlan(o, assess(o, again), again).nothing, true);
  // Interrupted after the wallets were reversed: only the hours are left to give back.
  const half = proofs({ time: { charged: 5 }, wallets: paidWallets().map((w) => ({ ...w, refunded: -w.paid })) });
  assert.deepEqual(refundPlan(o, assess(o, half), half).adjust, [{ kind: 'hours', actorId: 'IVARS', amount: 5 }]);
  // Only the customer's wallet carries the mark: only that one is reversed.
  const one = proofs({ wallets: [paidWallets()[0], { ...paidWallets()[1], paid: null }] });
  assert.deepEqual(refundPlan(o, assess(o, one), one).adjust, [{ kind: 'eb', actorId: 'RONIN', amount: 500 }]);
  // A day was drawn from Crew Tools but the hours were never booked: the whole day comes back as hours.
  const day = proofs({ time: { spendDays: 1 } });
  assert.deepEqual(refundPlan(o, assess(o, day), day).adjust, [{ kind: 'hours', actorId: 'IVARS', amount: 8 }]);
});
test('ACCEPTANCE merchandise protection and uncertain outcomes', () => {
  const o = foldOrder([...live(), stepEv('time'), stepEv('wallet')]);
  // Delivered (proof on the character, record or not): never refunded automatically, never taken back.
  const got = proofs({ time: { charged: 5 }, wallets: paidWallets(), item: { have: 1 } }), ag = assess(o, got);
  assert.deepEqual(ag.done, ['time', 'wallet', 'item']); assert.equal(refundPlan(o, ag, got).ok, false); assert.match(refundPlan(o, ag, got).blocked[0], /never takes an item back/);
  // The record says delivered but the item is not there under this order: treated as delivered (it may have been sold or moved).
  const moved = foldOrder([...live(), stepEv('time'), stepEv('wallet'), stepEv('item')]), am = assess(moved, proofs({ time: { charged: 5 }, wallets: paidWallets() }));
  assert.equal(am.steps.item.status, 'done'); assert.equal(am.steps.item.moved, true);
  // Two of three items found: uncertain. No resume, no automatic refund.
  const part = proofs({ time: { charged: 5 }, wallets: paidWallets(), item: { want: 3, have: 2, amount: 3 } }), ap = assess(o, part);
  assert.deepEqual(ap.uncertain, ['item']); assert.equal(refundPlan(o, ap, part).ok, false);
  // The record says paid, the wallets do not: uncertain. A character is gone: uncertain.
  assert.deepEqual(assess(o, proofs({ time: { charged: 5 } })).uncertain, ['wallet']);
  assert.deepEqual(assess(o, proofs({ time: { charged: 5, exists: false }, wallets: paidWallets() })).uncertain, ['time']);
  // The fingerprint changes when anything the GM was shown changes.
  const p1 = proofs({ time: { charged: 5 }, wallets: paidWallets() }), p2 = proofs({ time: { charged: 5 }, wallets: paidWallets(), item: { have: 1 } });
  assert.notEqual(signature(o, assess(o, p1)), signature(o, assess(o, p2)));
  assert.equal(signature(o, assess(o, p1)), signature(o, assess(o, proofs({ time: { charged: 5 }, wallets: paidWallets(9999) })))); // a balance alone is not a change of state
});

/* ---------------- 0.5.0: work hours, withdrawal, private notes, tampering ---------------- */
test('ACCEPTANCE work hours: 7 days could fund 56h but stay 7 days; a 5h job leaves 6 days + 3h; the bank has no limit and is used first', () => {
  assert.equal(potentialHours({ days: 7, bank: 0 }), 56);
  const a = spendHours({ days: 7, bank: 0 }, 5); assert.deepEqual([a.days, a.bank, a.drawDays], [6, 3, 1]);
  const over = { days: a.days, bank: a.bank + 5 + 5 };                       // two refunds later: 13h banked
  const b = spendHours(over, 5); assert.deepEqual([b.days, b.bank, b.drawDays], [6, 8, 0]);
  const c = spendHours({ days: 0, bank: 21.5 }, 20); assert.deepEqual([c.ok, c.bank], [true, 1.5]);
  assert.equal(retailHours(), 0.5);
});
test('ACCEPTANCE reserved and allocated Crew Tools days are not counted', () => {
  const ev7 = (kind, days, actorId = 'A') => ({ kind, days, actorId });
  const day = (o = {}) => ({ actorId: 'A', kind: 'medicalDay', status: 'active', details: { hours: 4, tasks: [] }, ...o });
  assert.deepEqual(crewToolsDays({ events: [ev7('award', 7)] }, 'A'), { balance: 7, reserved: 0, available: 7 });
  assert.deepEqual(crewToolsDays({ events: [ev7('award', 7)], activities: [day()] }, 'A'), { balance: 7, reserved: 1, available: 6 });
  assert.equal(crewToolsDays({ events: [ev7('award', 7)], activities: [day({ status: 'done' })] }, 'A').reserved, 0);
  assert.equal(crewToolsDays({ events: [ev7('award', 7)], activities: [day({ details: { hours: 0 } })] }, 'A').reserved, 0);
  assert.equal(crewToolsDays({ events: [ev7('award', 7)], activities: [day({ actorId: 'B' })] }, 'A').reserved, 0);
  assert.equal(crewToolsDays({ events: [ev7('award', 7), ev7('hustle', 5), ev7('rejected', 0), ev7('award', 9, 'B')] }, 'A').available, 2);
  assert.equal(crewToolsDays({ events: [], activities: [day()] }, 'A').available, 0);
});
test('one search per started group of five: 1 to 5 rifles 5h, 6 to 10 9h, 13 13h (Kieran, 2026-12-23)', () => {
  const plan = (qty) => buildPlan(foldOrder([request({ total: 500 * qty, line: { uuid: rifle.uuid, name: rifle.name, unitPrice: 500, qty } }), ev('fulfil', 'fixer', 'kieran', { total: 500 * qty, rev: 0 })]),
    { product: rifle, customer: { exists: true, identity: { ok: true }, wealth: 99999 }, fixer: { exists: true, identity: { ok: true }, sameGroup: true, wealth: 99999, rank: 6, time: { kind: 'ok', days: 7, bank: 0 } }, live: true, overrides: [] });
  assert.deepEqual([1, 5, 6, 10, 13].map((q) => plan(q).time.hours), [5, 5, 9, 9, 13]);
});
const refundAsked = () => [...live(), stepEv('time'), stepEv('wallet'), ev('review', 'executor', 'gm', { rev: 0 }), ev('decide', 'executor', 'gm', { rev: 0, choice: 'refund' })];
test('ACCEPTANCE withdrawing a refund request: back to Paused, only before it begins; the gate decides', () => {
  const held = [...refundAsked(), ev('reconcile', 'executor', 'gm', { rev: 1, reason: 'short', from: 'refund' })];
  assert.equal(canWithdraw(foldOrder(held)), true);
  const back = foldOrder([...held, ev('rgate', 'executor', 'gm', { rev: 1, go: 'withdraw' })]);
  assert.equal(back.state, STATE.REVIEW); assert.equal(back.compensating, false); assert.equal(back.decisions, 2); assert.equal(back.reconcile, null);
  assert.deepEqual(actionsFor(back, { userId: 'gm', isGM: true }), ['resolve']); assert.deepEqual(actionsFor(back, { userId: 'ronin' }), []);
  // Ordinary resume works again after a withdrawal, and only then. So does asking for the refund once more.
  const again = [...held, ev('rgate', 'executor', 'gm', { rev: 1, go: 'withdraw' })];
  assert.equal(foldOrder([...again, ev('decide', 'executor', 'gm', { rev: 2, choice: 'resume' })]).state, STATE.SETTLING);
  assert.equal(foldOrder([...again, ev('decide', 'executor', 'gm', { rev: 2, choice: 'refund' })]).state, STATE.REFUNDING);
  assert.equal(foldOrder([...again, ev('decide', 'executor', 'gm2', { rev: 1, choice: 'manual', note: 'late' })]).state, STATE.REVIEW); // decided on what was shown before
  // Begun: no withdrawal, no resume, also after the refund was held again.
  const begun = [...refundAsked(), ev('rgate', 'executor', 'gm', { rev: 1, go: 'begin' })];
  assert.equal(canWithdraw(foldOrder(begun)), false);
  assert.equal(foldOrder([...begun, ev('rgate', 'executor', 'gm', { rev: 1, go: 'withdraw' })]).state, STATE.REFUNDING);
  const stuck = foldOrder([...begun, ev('reconcile', 'executor', 'gm', { rev: 1, reason: 'x', from: 'refund' })]); assert.equal(stuck.state, STATE.RECONCILE); assert.equal(canWithdraw(stuck), false);
  // A refund step that turns up on an order that is not being refunded is never ignored: a GM has to look.
  assert.equal(foldOrder([...again, ev('rstep', 'executor', 'gm', { step: 'wallet' })]).state, STATE.RECONCILE);
});
test('withdrawal needs positive proof: any mark, any uncertainty, or a started gate refuses it', () => {
  const o = foldOrder(refundAsked()), can = (order, p) => withdrawal(order, assess(order, p), p);
  o.claim.plan = { ok: true };
  const clean = proofs({ time: { charged: 5 }, wallets: paidWallets() });
  assert.equal(can(o, clean).ok, true);
  assert.match(can(o, proofs({ time: { charged: 5 }, wallets: paidWallets().map((w, i) => (i ? w : { ...w, refunded: 500 })) })).reasons[0], /already given back/);
  assert.equal(can(o, proofs({ time: { charged: 5, refunded: 5 }, wallets: paidWallets() })).ok, false);
  assert.match(can(o, proofs({ time: { charged: 5 } })).reasons[0], /uncertain/);                        // the record says paid, the wallets do not
  assert.match(can(o, proofs({ time: { charged: 5 }, wallets: paidWallets(), item: { want: 3, have: 1, amount: 3 } })).reasons[0], /uncertain/);
  assert.equal(can({ ...o, began: true }, clean).ok, false); assert.equal(can({ ...o, rsteps: { wallet: true } }, clean).ok, false); assert.equal(can({ ...o, compensating: false }, clean).ok, false);
  assert.notEqual(signature(o, assess(o, clean)), signature({ ...o, began: true }, assess(o, clean)));     // an open window notices
});
test('ACCEPTANCE a private GM note never becomes part of an order', () => {
  const base = [...live(), stepEv('time'), ev('review', 'executor', 'gm', { rev: 0 }), ev('decide', 'executor', 'gm', { rev: 0, choice: 'manual', note: 'Lost on the way.', kept: ['IVARS spent 5 work hours'] })];
  const o = foldOrder([...base, ev('gmnote', 'executor', 'gm', { rev: 1, note: 'SECRET' })]);
  assert.equal(o.state, STATE.RESOLVED); assert.equal(JSON.stringify(o).includes('SECRET'), false);
  assert.equal(foldOrder([...base, ev('gmnote', 'executor', 'gm', { rev: 1, note: 'SECRET', edited: true })]).state, STATE.RESOLVED); // a GM correcting a note breaks nothing
});
test('what a player is handed: own refund lines and shortfalls only; no plan, log, breakdown or other side', () => {
  const o = foldOrder([...refundAsked(), ev('refunded', 'executor', 'gm', { adjust: [{ kind: 'eb', actorId: 'RONIN', amount: 500 }, { kind: 'eb', actorId: 'IVARS', amount: -50 }] })]);
  assert.deepEqual(forPlayer(o, 'ronin').refund.adjust.map((x) => x.actorId), ['RONIN']); assert.deepEqual(forPlayer(o, 'kieran').refund.adjust.map((x) => x.actorId), ['IVARS']);
  assert.deepEqual(forPlayer(o, 'ronin').claim, { live: true });
  const w = foldOrder([...live(), ev('pause', 'executor', 'gm', { attempt: 0, kind: 'funds-fixer', reason: 'Waiting for the Fixer', private: { actorId: 'IVARS', text: 'You are 150eb short.', gm: 'is 150eb short' } })]);
  assert.equal(forPlayer(w, 'ronin').paused.private, null); assert.deepEqual(forPlayer(w, 'kieran').paused.private, { actorId: 'IVARS', text: 'You are 150eb short.' });
  const m = foldOrder([...live(), ev('review', 'executor', 'gm', { rev: 0 }), ev('decide', 'executor', 'gm', { rev: 0, choice: 'manual', note: 'Gone.', kept: ['IVARS received 50eb net'] })]);
  assert.deepEqual(Object.keys(forPlayer(m, 'ronin').resolution), ['note', 'at']);
});
test('ACCEPTANCE player records changed or removed after the claim never hide what was committed', () => {
  const req = request({ live: true }), ful = ev('fulfil', 'fixer', 'kieran', { total: 500, rev: 0 });
  const terms = termsOf(foldOrder([req, ful])), claim = ev('settling', 'executor', 'gm', { rev: 0, live: true, plan: { ok: true }, terms });
  const paid = [claim, stepEv('time'), stepEv('wallet')];
  const gm = { userId: 'gm', isGM: true };
  for (const [name, list] of Object.entries({ edited: [{ ...req, edited: true }, ful, ...paid], 'fulfil edited': [req, { ...ful, edited: true }, ...paid], 'request removed': [ful, ...paid], 'fulfil removed': [req, ...paid] })) {
    const o = foldOrder(list);
    assert.equal(o?.state, STATE.ATTENTION, name); assert.equal(o.claim.live, true, name); assert.deepEqual(o.steps, { time: true, wallet: true }, name); assert.equal(o.customerActorId, req.customerActorId, name); assert.equal(o.tampered, true, name);
    assert.ok(actionsFor(o, gm).includes('resolve'), name); assert.equal(gmQueue([o]).length, 1, name);
    // It can be refunded; it is never carried on from records that changed.
    assert.equal(foldOrder([...list, ev('decide', 'executor', 'gm', { rev: 0, choice: 'refund' })]).state, STATE.REFUNDING, name);
    assert.equal(foldOrder([...list, ev('decide', 'executor', 'gm', { rev: 0, choice: 'resume' })]).state, STATE.ATTENTION, name);
    // A settlement that had finished before the change stays finished.
    assert.equal(foldOrder([...list, stepEv('item'), ev('settled', 'executor', 'gm', { ok: true, result: { ok: true } })]).state, STATE.DELIVERED, name);
  }
  // Everyone keeps seeing the terms it was settled on, not the edited ones, and once something was committed "Close" is not offered.
  const bent = foldOrder([{ ...req, line: { ...req.line, qty: 5 }, total: 1, customerActorId: 'SOMEONE', edited: true }, ful, ...paid]);
  assert.deepEqual([bent.line.qty, bent.authorizedTotal, bent.customerActorId, bent.charge], [req.line.qty, req.total, req.customerActorId, 500]);
  assert.deepEqual(actionsFor(bent, gm), ['resolve']);
  // After the claim a player's own late, edited record means nothing: it cannot stop a settlement or a refund.
  const junk = ev('cancel', 'customer', 'ronin', { edited: true });
  assert.equal(foldOrder([req, ful, ...paid, junk]).state, STATE.SETTLING);
  // A request that was removed before anything was claimed is simply gone; a cancel that got in before the claim still wins.
  assert.equal(foldOrder([ful]), null);
  assert.equal(foldOrder([req, ful, ev('cancel', 'customer', 'ronin'), ev('settling', 'executor', 'gm', { rev: 0, live: true, plan: { ok: true }, terms })]).state, STATE.CANCELLED);
});

/* ---------------- 0.5.1: who may trade as whom ---------------- */
test('ACCEPTANCE eligibility: a character, OWNER, and assigned or explicitly paired; other owners never matter', () => {
  const own = { kieran: ['IVARS', 'REDLINE', 'PARTY', 'LENT'], dylan: ['PARTY', 'IVARS'] };
  const ctx = (o = {}) => ({ character: (a) => !['STASH', 'GONE'].includes(a), owns: (u, a) => (own[u] ?? []).includes(a), assigned: (u) => ({ kieran: 'IVARS' })[u] ?? null, pairs: [{ userId: 'kieran', actorId: 'REDLINE' }], ...o });
  const t = (u, a, o) => { const r = tradesAs(u, a, ctx(o)); return r.ok ? r.how : r.why; };
  assert.equal(t('kieran', 'IVARS'), 'assigned');                       // Dylan owning him as well changes nothing
  assert.equal(t('dylan', 'IVARS'), 'not-theirs');                      // lent for a session
  assert.equal(t('kieran', 'REDLINE'), 'paired'); assert.equal(t('kieran', 'REDLINE', { pairs: [] }), 'not-theirs');
  assert.equal(t('kieran', 'PARTY'), 'not-theirs'); assert.equal(t('kieran', 'LENT'), 'not-theirs');
  assert.equal(t('kieran', 'STASH', { owns: () => true, assigned: () => 'STASH' }), 'missing');
  assert.equal(t('kieran', 'IVARS', { owns: () => false }), 'not-owner'); // a pairing or assignment without ownership is not enough
  assert.equal(t('kieran', 'REDLINE', { owns: () => false }), 'not-owner'); assert.equal(t(null, 'IVARS'), 'missing');
});
test('only what a GM chose counts as a pairing; an automatic membership, no registry and an empty one give none', () => {
  assert.deepEqual(explicitPairs([{ members: [{ userId: 'a', actorId: null, character: 'X', how: 'only' }, { userId: 'b', actorId: 'Y', character: null, problem: 'not-owner' }] }]), [{ userId: 'b', actorId: 'Y' }]);
  for (const none of [undefined, null, [], [{}], [{ userIds: ['a'] }]]) assert.deepEqual(explicitPairs(none), []);
});
test('an unconfirmed character is a wait on either side, shown to that player and the GM only', () => {
  const o = foldOrder([request(), ev('fulfil', 'fixer', 'kieran', { total: 500, rev: 0 })]);
  const c = buildPlan(o, facts({ customer: { exists: true, identity: { ok: false, why: 'not-owner' }, wealth: 800 } })); assert.equal(c.wait, 'identity'); assert.equal(c.private.actorId, o.customerActorId);
  const f = buildPlan(o, facts({ fixer: { ...facts().fixer, identity: { ok: false, why: 'not-theirs' }, sameGroup: false } })); assert.equal(f.wait, 'identity'); assert.equal(f.private.actorId, o.fixerActorId); assert.match(f.private.gm, /nor paired/);
  assert.equal(buildPlan(o, facts({ customer: { exists: true, wealth: 800 } })).wait, 'identity'); // never assumed
  const parked = foldOrder([...live(), stepEv('time'), ev('pause', 'executor', 'gm', { attempt: 0, kind: 'identity', reason: 'x' })]); assert.equal(gmQueue([parked]).length, 1); // needs a look, unlike a funds wait
});

/* ---------------- groups and ids ---------------- */
const OWNER = { RONIN: 'ronin', IVARS: 'kieran', JAY: 'jason', NEON: 'jason', ALEX: 'alex' };
const world = ({ assigned = {} } = {}) => ({ exists: (a) => a in OWNER, owns: (u, a) => OWNER[a] === u, assigned: (u) => assigned[u] ?? null, owned: (u) => Object.keys(OWNER).filter((a) => OWNER[a] === u) });
const WORLD = world();
test('ACCEPTANCE one user, two characters, two campaigns: no access or Fixers leak through the shared user', () => {
  // Jason plays NEON (a Fixer) in campaign B and JAY in campaign A. Kieran's Ivars is A's Fixer.
  const groups = settleGroups([
    { id: 'a', name: 'Unlucky', members: [{ userId: 'ronin', actorId: 'RONIN' }, { userId: 'kieran', actorId: 'IVARS' }, { userId: 'jason', actorId: 'JAY' }] },
    { id: 'b', name: 'CyberRats', members: [{ userId: 'jason', actorId: 'NEON' }, { userId: 'alex', actorId: 'ALEX' }] },
  ], WORLD);
  const cands = [{ actorId: 'IVARS', name: 'Ivars', rank: 6, ownerUserIds: ['kieran'] }, { actorId: 'NEON', name: 'NeonMeow', rank: 4, ownerUserIds: ['jason'] }];
  const ids = (who) => eligibleFixers(who, groups, cands).map((f) => f.actorId);
  assert.deepEqual(ids({ userId: 'jason', actorId: 'JAY' }), ['IVARS']);      // as JAY: campaign A's Fixer only, not his own NEON
  assert.deepEqual(ids({ userId: 'jason', actorId: 'NEON' }), ['NEON']);      // as NEON: campaign B only, not Ivars
  assert.deepEqual(ids({ userId: 'alex', actorId: 'ALEX' }), ['NEON']);
  assert.deepEqual(ids({ userId: 'ronin', actorId: 'RONIN' }), ['IVARS']);    // NEON is not offered to campaign A through Jason
  assert.deepEqual(ids({ userId: 'kieran', actorId: 'IVARS' }), ['IVARS']);
  assert.deepEqual(ids({ userId: 'stranger', actorId: 'X' }), []);
  assert.deepEqual(ids({ userId: 'ronin', actorId: 'RONIN-ALT' }), []);       // a character not in the crew gets nothing
  assert.equal(inGroup(groups[0], 'jason', 'NEON'), false); assert.equal(inGroup(groups[1], 'jason', 'NEON'), true);
});
test('old user-only crews: a member means their assigned character, never "any character"; GM exceptions still work', () => {
  const raw = [{ id: 'a', name: 'A', userIds: ['ronin', 'kieran', 'jason'], fixerActorIds: [] }];
  const cands = [{ actorId: 'IVARS', name: 'Ivars', rank: 6, ownerUserIds: ['kieran'] }, { actorId: 'NEON', name: 'NeonMeow', rank: 4, ownerUserIds: ['jason'] }];
  const g = settleGroups(raw, world({ assigned: { ronin: 'RONIN', kieran: 'IVARS', jason: 'JAY' } }));
  assert.deepEqual(eligibleFixers({ userId: 'ronin', actorId: 'RONIN' }, g, cands).map((f) => f.actorId), ['IVARS']); // Jason's NEON is not his assigned character here
  assert.deepEqual(eligibleFixers({ userId: 'jason', actorId: 'NEON' }, g, cands).map((f) => f.actorId), ['NEON']);   // NEON is outside the crew: itself only
  // Nobody assigned. Kieran and Ronin own one character each, so that one is meant; Jason owns two, so neither is.
  const none = settleGroups(raw, world());
  assert.deepEqual(eligibleFixers({ userId: 'ronin', actorId: 'RONIN' }, none, cands).map((f) => f.actorId), ['IVARS']);
  assert.deepEqual(eligibleFixers({ userId: 'jason', actorId: 'JAY' }, none, cands).map((f) => f.actorId), []);
  assert.equal(unsettled({ userId: 'jason', actorId: 'JAY' }, none), true); assert.equal(unsettled({ userId: 'ronin', actorId: 'RONIN' }, none), false);
  const ex = settleGroups([{ id: 'b', name: 'B', members: [{ userId: 'alex', actorId: 'ALEX' }], fixerActorIds: ['IVARS'] }], WORLD);
  assert.deepEqual(eligibleFixers({ userId: 'alex', actorId: 'ALEX' }, ex, cands).map((f) => [f.actorId, f.fixerUserId]), [['IVARS', 'kieran']]);
});
test('ambiguous membership grants nothing: several crews without pairings, a deleted pairing, someone else\'s character', () => {
  const cands = [{ actorId: 'IVARS', name: 'Ivars', rank: 6, ownerUserIds: ['kieran'] }, { actorId: 'NEON', name: 'NeonMeow', rank: 4, ownerUserIds: ['jason'] }];
  const w = world({ assigned: { jason: 'JAY', kieran: 'IVARS', alex: 'ALEX', ronin: 'RONIN' } });
  // Jason is in both crews with no pairing: his assigned JAY must not get campaign B's access as well, so he gets neither.
  const two = settleGroups([{ id: 'a', name: 'A', userIds: ['jason', 'kieran'] }, { id: 'b', name: 'B', userIds: ['jason', 'alex'] }], w);
  assert.deepEqual(eligibleFixers({ userId: 'jason', actorId: 'JAY' }, two, cands).map((f) => f.actorId), []);
  assert.deepEqual(eligibleFixers({ userId: 'alex', actorId: 'ALEX' }, two, cands).map((f) => f.actorId), []); // and his NEON reaches nobody
  assert.equal(unsettled({ userId: 'jason', actorId: 'JAY' }, two), true);
  // Pairing one of the two is not enough for the other.
  const half = settleGroups([{ id: 'a', name: 'A', members: [{ userId: 'jason', actorId: 'JAY' }, { userId: 'kieran' }] }, { id: 'b', name: 'B', userIds: ['jason', 'alex'] }], w);
  assert.deepEqual(eligibleFixers({ userId: 'jason', actorId: 'JAY' }, half, cands).map((f) => f.actorId), ['IVARS']);
  assert.deepEqual(eligibleFixers({ userId: 'alex', actorId: 'ALEX' }, half, cands).map((f) => f.actorId), []);
  // A pairing whose character was deleted, or belongs to someone else, means nobody. It does not fall back to the assigned character.
  assert.equal(resolveMember({ userId: 'jason', actorId: 'GONE' }, w), null);
  assert.equal(resolveMember({ userId: 'jason', actorId: 'IVARS' }, w), null);
  assert.equal(resolveMember({ userId: 'nobody', actorId: null }, w), null); // no character at all
  // A membership the shared registry already settled is taken as given, null included.
  const given = settleGroups([{ id: 'a', name: 'A', members: [{ userId: 'jason', actorId: null, character: null }, { userId: 'kieran', actorId: null, character: 'IVARS' }] }], w);
  assert.deepEqual(given[0].members, [{ userId: 'jason', actorId: null }, { userId: 'kieran', actorId: 'IVARS' }]);
  assert.equal(inGroup(given[0], 'jason', undefined), false); assert.equal(inGroup(given[0], 'jason', null), false);
  // "Your GM has to choose" is only said when a membership is really open, not for a spare character of a player who is settled elsewhere.
  assert.equal(unsettled({ userId: 'jason', actorId: 'NEON' }, half), true);   // crew b is still open for Jason
  const done = settleGroups([{ id: 'a', name: 'A', members: [{ userId: 'jason', actorId: 'JAY' }] }], w);
  assert.equal(unsettled({ userId: 'jason', actorId: 'NEON' }, done), false);  // NEON is simply not in a crew
});
test('stable ids are 16 alphanumeric characters and repeatable', () => {
  const a = eventId('O1', 'settling'); assert.match(a, /^[A-Za-z0-9]{16}$/); assert.equal(a, eventId('O1', 'settling'));
  assert.notEqual(a, eventId('O1', 'settled')); assert.notEqual(stableId('a', 'bc'), stableId('ab', 'c'));
  const seen = new Set(); for (let i = 0; i < 20000; i++) seen.add(stableId('evt', 'order' + i, 'request', '0')); assert.equal(seen.size, 20000);
});
