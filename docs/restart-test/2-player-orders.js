// RAVEN//OS Fixer — restart test, step 2. Paste into the console signed in as PEON CLAUDE on the V13 test copy.
// Places six retail orders for one Agent (100eb) each: four that the GM client will drop part-way, one normal one,
// and one for a character with no money (it waits).
(async () => {
  if (!location.host.startsWith('localhost:30013')) throw new Error('This is not the V13 test copy. Stopping.');
  const MOD = 'raven-os-fixer', fx = game.modules.get(MOD).api, wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const imp = (f) => import(`/modules/${MOD}/scripts/${f}`);
  const { append } = await imp('foundry/store.js'), { purchaseUnit, lineTotal } = await imp('core/prices.js'), { liveAllowed } = await imp('foundry/config.js');
  const agent = (await fx.catalogue.products()).find((p) => p.name === 'Agent' && p.price === 100);
  const order = async (actor) => {
    const id = foundry.utils.randomID(16), unit = purchaseUnit(agent);
    await append('request', id, { customerActorId: actor.id, fixerActorId: null, fixerUserId: null, routeId: 'retail',
      line: { uuid: agent.uuid, name: agent.name, img: agent.img, type: agent.type, unitPrice: agent.price, qty: 1, unitSize: unit.size }, total: lineTotal(agent.price, 1), delivery: { kind: 'inventory' }, live: liveAllowed([actor.id]) }, 0, `Restart test: ${actor.name} orders ${agent.name}`);
    return id;
  };
  const buyer = game.actors.getName('ZZR Buyer'), broke = game.actors.getName('ZZR Broke');
  if (!buyer?.isOwner || !broke?.isOwner) throw new Error('Run 1-gm-setup.js as the GM first.');
  const ids = [];
  for (let i = 0; i < 5; i++) { ids.push(await order(buyer)); await wait(5000); }   // 1-4 are dropped at claim / downtime / wallet / item; 5 goes through
  ids.push(await order(broke));                                                    // 6 waits for funds
  await wait(4000);
  const z = JSON.parse(localStorage.getItem('zzr') ?? '{}'); z.orders = ids; localStorage.setItem('zzr', JSON.stringify(z));
  console.table(ids.map((id, i) => { const o = fx.orders().find((x) => x.id === id); return { order: i + 1, state: o?.state, waiting: o?.waiting?.kind ?? '', done: Object.keys(o?.steps ?? {}).join('+') }; }));
  console.log('%cExpected: 1 settling (nothing), 2 settling (time), 3 settling (time+wallet), 4 settling (time+wallet+item), 5 delivered, 6 ready / funds-customer.\nNow run 3-gm-verify.js as the GM, then close the Foundry server window, start it again and launch the world.', 'color:#3fffa8');
})();
