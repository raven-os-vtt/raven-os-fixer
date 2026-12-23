// RAVEN//OS Fixer — restart test, step 1. Paste into the browser console (F12) signed in as a GM on the V13 TEST COPY.
// For Fixer 0.6.0 or newer with Interface Core 0.10.0 or newer. Makes three disposable characters for Peon Claude, gives him two
// of them in a test crew (one primary, one alternate) and leaves one merely lent to him. Switches live settlement on for those three alone, and arranges
// for orders to stop dead at the interruption points. Changes nothing else. Undo with 4-gm-cleanup.js.
(async () => {
  if (!location.host.startsWith('localhost:30013')) throw new Error('This is not the V13 test copy. Stopping.');
  const MOD = 'raven-os-fixer', fx = game.modules.get(MOD).api, wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const player = game.users.getName('Peon Claude'); if (!player) throw new Error('No user "Peon Claude".');
  if (game.users.filter((u) => u.active && u.isGM).length !== 1 ) throw new Error('Have exactly one GM signed in for this test.');
  if (!fx.identity || fx.identity.service().state !== 'ready') throw new Error(`This kit is for Fixer 0.6.0 or newer with Interface Core 0.10.0 or newer; Fixer ${game.modules.get(MOD).version} is installed (${fx.identity?.service().text ?? 'no identity service'}).`);
  const crews = game.modules.get('raven-os-interface-core')?.api?.crews; if (!crews) throw new Error('Interface Core\'s crew registry is not available.');
  if (localStorage.getItem('zzr')) throw new Error('A restart test is already set up. Run 4-gm-cleanup.js first.');
  if (crews.ofUser(player.id).length) throw new Error('Peon Claude is already in a crew. Take him out first.');
  const before = { liveMode: game.settings.get(MOD, 'liveMode'), liveActors: fx.live.actors(), character: player.character?.id ?? null };
  const mk = async (name, eb) => { const a = await Actor.create({ name, type: 'character', ownership: { default: 0, [player.id]: 3 } }); await a.update({ 'system.wealth.value': eb }); return a; };
  const buyer = await mk('ZZR Buyer', 2000), broke = await mk('ZZR Broke', 0), lent = await mk('ZZR Lent', 500);
  await player.update({ character: buyer.id });
  const identity = crews.identity.gm, must = async (req) => { const r = await identity.change(req); if (!r.ok && r.code !== 'nothing') throw new Error(r.text); };
  await must({ op: 'mark', actorId: lent.id, kind: 'borrowed', note: 'ZZR restart test' });
  const crew = await crews.save({ name: 'ZZR crew', members: [{ userId: player.id, actorId: broke.id }] });
  await must({ op: 'add', scopeId: crew, userId: player.id, actorId: buyer.id });
  await fx.live.setActors([buyer.id, broke.id, lent.id]); await game.settings.set(MOD, 'liveMode', true);
  // Two downtime days for the buyer through Crew Tools' own "Adjust Player Downtime" window.
  const award = async (actorId, days) => {
    let dash = document.getElementById('pneuma-crewtools-gm-dashboard');
    if (!dash) { [...document.querySelectorAll('#pneuma-crewtools-calendar button')].find((b) => (b.title || b.dataset.tooltip || '').startsWith('GM Hub')).click(); await wait(1500); dash = document.getElementById('pneuma-crewtools-gm-dashboard'); }
    dash.querySelector('[data-gm-dashboard-action="adjustDowntime"]').click(); await wait(900);
    const form = document.querySelector('.crew-downtime-adjustment'), root = form.closest('.application, dialog');
    form.querySelector('[name="actorId"]').value = actorId; form.querySelector('[name="adjustment"]').value = String(days); form.querySelector('[name="reason"]').value = 'ZZR restart test';
    root.querySelector('[data-action="apply"]').click(); await wait(1500);
  };
  try { await award(buyer.id, 2); await award(broke.id, 1); await award(lent.id, 1); } catch (e) { console.warn('Could not award downtime automatically. Give ZZR Buyer 2 days, ZZR Broke 1 day and ZZR Lent 1 day in GM Hub > Adjust Player Downtime, then carry on.', e); }
  // This GM client must not rescue its own interrupted orders before the restart.
  fx.executor.testing.stuckMs = 3600000;
  const points = ['claim', 'time', 'wallet', 'item', null, 'wallet'], T = fx.executor.testing, seen = [];
  Hooks.on('createJournalEntryPage', (page) => {
    const e = page.flags?.[MOD]?.evt; if (!e) return;
    if (e.type === 'request' && e.customerActorId === buyer.id) { seen.push(e.orderId); T.failAfter = points.shift() ?? null; }
    // Order 6 stops once it is paid. It is then paused and refunded, and the refund stops once the money is back but not the hours.
    if (e.type === 'step' && e.step === 'wallet' && e.orderId === seen[5]) setTimeout(async () => {
      const x = await import(`/modules/${MOD}/scripts/foundry/executor.js`);
      await x.gmReview(e.orderId, x.assessOrder(e.orderId).sig); await wait(500);
      // Stop after the money, and from then on before anything more: this browser must not finish the refund itself.
      let at = 'wallet'; Object.defineProperty(T, 'failAfterRefund', { configurable: true, get: () => at, set: () => { at = 'gate'; } });
      await x.gmResolve(e.orderId, 'refund', { sig: x.assessOrder(e.orderId).sig });
    }, 1500);
  });
  localStorage.setItem('zzr', JSON.stringify({ buyer: buyer.id, broke: broke.id, lent: lent.id, crew, before, started: Date.now() }));
  console.log('%cRestart test ready. Now run 2-player-orders.js signed in as Peon Claude (another browser or a private window).', 'color:#3fffa8');
})();
