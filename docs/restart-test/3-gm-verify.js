// RAVEN//OS Fixer — restart test, step 3. Paste into the console as the GM: once BEFORE the restart, and again AFTER
// (sign in as the GM, wait one minute, then paste). It only reads. It prints what is there and what is expected.
(async () => {
  const MOD = 'raven-os-fixer', fx = game.modules.get(MOD).api, z = JSON.parse(localStorage.getItem('zzr') ?? '{}');
  const { downtimeStatus, hoursOf } = await import(`/modules/${MOD}/scripts/foundry/downtime.js`);
  const buyer = game.actors.get(z.buyer), broke = game.actors.get(z.broke), lent = game.actors.get(z.lent), mine = [buyer, broke, lent], all = fx.executor.allOrders();
  const orders = (z.orders ?? all.filter((o) => [z.buyer, z.broke, z.lent].includes(o.customerActorId)).sort((a, b) => a.created - b.created).map((o) => o.id)).map((id) => all.find((o) => o.id === id));
  const settled = orders.slice(0, 5).every((o) => o?.state === 'delivered');
  const pages = game.journal.contents.flatMap((j) => j.pages.contents).map((p) => p.flags?.[MOD]?.evt).filter(Boolean);
  const count = (id, type) => pages.filter((e) => e.orderId === id && e.type === type).length;
  console.table(orders.map((o, i) => ({ order: i + 1, state: o?.state, waiting: o?.suspended ? 'on hold' : o?.waiting?.kind ?? '', done: Object.keys(o?.steps ?? {}).join('+'), takeovers: o?.resumes, claims: count(o?.id, 'settling'), receipts: count(o?.id, 'settled'),
    paid: mine.map((a) => a.flags?.[MOD]?.paid?.[o?.id]).find((v) => v !== undefined) ?? '', refunded: buyer.flags?.[MOD]?.refunded?.[o?.id] ?? '', hoursBack: hoursOf(buyer).rtx[o?.id] ?? '', items: mine.reduce((n, a) => n + a.items.filter((it) => it.flags?.[MOD]?.order === o?.id).length, 0) })));
  const d = downtimeStatus(buyer), spends = game.modules.get('pneuma-crewtools').api.downtime.getState(buyer.id).events.filter((e) => e.actorId === buyer.id && e.kind === 'spend').length;
  const now = { eurobucks: buyer.system.wealth.value, agents: buyer.items.filter((it) => it.flags?.[MOD]?.order).length, days: d.days, hoursBank: hoursOf(buyer).bank, crewToolsSpends: spends, ledgerLines: (buyer.system.wealth.transactions ?? []).length, brokeEurobucks: broke.system.wealth.value, lentEurobucks: lent.system.wealth.value };
  const want = settled ? { eurobucks: 1500, agents: 5, days: 1, hoursBank: 5.5, crewToolsSpends: 1, ledgerLines: 7, brokeEurobucks: 0, lentEurobucks: 500 } : { eurobucks: 1700, agents: 2, days: 1, hoursBank: 5.5, crewToolsSpends: 1, ledgerLines: 5, brokeEurobucks: 0, lentEurobucks: 500 };
  const states = [...(settled ? ['delivered', 'delivered', 'delivered', 'delivered', 'delivered', 'refunded'] : ['settling', 'settling', 'settling', 'settling', 'delivered', 'refunding']), 'ready', 'ready'], waits = { 6: 'funds-customer', 7: 'on hold' };
  console.table({ now, expected: want });
  const ok = Object.keys(want).every((k) => now[k] === want[k]) && orders.length === 8 && orders.every((o, i) => o?.state === states[i] && (!waits[i] || (o.suspended ? 'on hold' : o.waiting?.kind) === waits[i]) && count(o.id, 'settling') <= 1 && count(o.id, 'settled') <= 1 && count(o.id, 'refunded') <= 1);
  console.log(`%c${settled ? 'AFTER the restart' : 'BEFORE the restart'}: ${ok ? 'as expected' : 'NOT as expected — do not clean up, tell Claude'}. Fixer ${game.modules.get(MOD).version}, Interface Core ${game.modules.get('raven-os-interface-core').version}, identity revision ${game.modules.get('raven-os-interface-core').api.identity.revision()}, world time ${game.time.worldTime}.`, `color:${ok ? '#3fffa8' : '#ff4655'}`);
  if (settled) console.log('Now give ZZR Broke 100eb on its sheet: order 7 should deliver within a few seconds without a click. Order 8 stays held: ZZR Lent is only lent to Peon Claude.');
  return ok;
})();
