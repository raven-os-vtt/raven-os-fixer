// RAVEN//OS Fixer — restart test, step 1. Paste into the browser console (F12) signed in as a GM on the V13 TEST COPY.
// Makes one disposable buyer for Peon Claude, switches live settlement on for it alone, and arranges for the next
// four orders to stop dead at the four interruption points. Changes nothing else. Undo with 4-gm-cleanup.js.
(async () => {
  if (!location.host.startsWith('localhost:30013')) throw new Error('This is not the V13 test copy. Stopping.');
  const MOD = 'raven-os-fixer', fx = game.modules.get(MOD).api, wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const player = game.users.getName('Peon Claude'); if (!player) throw new Error('No user "Peon Claude".');
  if (game.users.filter((u) => u.active && u.isGM).length !== 1 ) throw new Error('Have exactly one GM signed in for this test.');
  const before = { liveMode: game.settings.get(MOD, 'liveMode'), liveActors: fx.live.actors() };
  const mk = async (name, eb) => { const a = await Actor.create({ name, type: 'character', ownership: { default: 0, [player.id]: 3 } }); await a.update({ 'system.wealth.value': eb }); return a; };
  const buyer = await mk('ZZR Buyer', 2000), broke = await mk('ZZR Broke', 0);
  await fx.live.setActors([buyer.id, broke.id]); await game.settings.set(MOD, 'liveMode', true);
  // Two downtime days for the buyer through Crew Tools' own "Adjust Player Downtime" window.
  const award = async (actorId, days) => {
    let dash = document.getElementById('pneuma-crewtools-gm-dashboard');
    if (!dash) { [...document.querySelectorAll('#pneuma-crewtools-calendar button')].find((b) => (b.title || b.dataset.tooltip || '').startsWith('GM Hub')).click(); await wait(1500); dash = document.getElementById('pneuma-crewtools-gm-dashboard'); }
    dash.querySelector('[data-gm-dashboard-action="adjustDowntime"]').click(); await wait(900);
    const form = document.querySelector('.crew-downtime-adjustment'), root = form.closest('.application, dialog');
    form.querySelector('[name="actorId"]').value = actorId; form.querySelector('[name="adjustment"]').value = String(days); form.querySelector('[name="reason"]').value = 'ZZR restart test';
    root.querySelector('[data-action="apply"]').click(); await wait(1500);
  };
  try { await award(buyer.id, 2); await award(broke.id, 1); } catch (e) { console.warn('Could not award downtime automatically. Give ZZR Buyer 2 days and ZZR Broke 1 day in GM Hub > Adjust Player Downtime, then carry on.', e); }
  // This GM client must not rescue its own interrupted orders before the restart.
  fx.executor.testing.stuckMs = 3600000;
  const points = ['claim', 'time', 'wallet', 'item'];
  Hooks.on('createJournalEntryPage', (page) => { const e = page.flags?.[MOD]?.evt; if (e?.type === 'request' && game.actors.get(e.customerActorId)?.name === 'ZZR Buyer') fx.executor.testing.failAfter = points.shift() ?? null; });
  localStorage.setItem('zzr', JSON.stringify({ buyer: buyer.id, broke: broke.id, before, started: Date.now() }));
  console.log('%cRestart test ready. Now run 2-player-orders.js signed in as Peon Claude (another browser or a private window).', 'color:#3fffa8');
})();
