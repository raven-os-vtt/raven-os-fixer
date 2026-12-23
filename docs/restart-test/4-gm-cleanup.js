// RAVEN//OS Fixer — restart test, step 4. Paste into the console as the GM when the test is done.
// Removes the three disposable characters, the test crew, their order records and their Crew Tools journals, and puts
// Peon Claude's assigned character and the live settings back as they were. It asks before deleting.
(async () => {
  if (!location.host.startsWith('localhost:30013')) throw new Error('This is not the V13 test copy. Stopping.');
  const MOD = 'raven-os-fixer', fx = game.modules.get(MOD).api, z = JSON.parse(localStorage.getItem('zzr') ?? '{}');
  const actors = game.actors.filter((a) => /^ZZR /.test(a.name) || /^Upgrade Projects — ZZR /.test(a.name));
  const ids = new Set(actors.map((a) => a.id));
  const pages = game.journal.contents.filter((j) => j.flags?.[MOD]?.record).flatMap((j) => j.pages.contents).filter((p) => { const e = p.flags?.[MOD]?.evt; return e && fx.executor.allOrders().some((o) => o.id === e.orderId && ids.has(o.customerActorId)); });
  const journals = game.journal.filter((j) => /^Crew Tools — ZZR /.test(j.name));
  const ok = await foundry.applications.api.DialogV2.confirm({ window: { title: 'Remove the restart test data?' }, content: `<p>Delete ${actors.length} character(s) (${actors.map((a) => a.name).join(', ')}), ${pages.length} order record(s) and ${journals.length} Crew Tools journal(s)?</p>`, rejectClose: false });
  if (!ok) return;
  const crews = game.modules.get('raven-os-interface-core')?.api?.crews, player = game.users.getName('Peon Claude');
  if (z.crew && crews?.get(z.crew)) await crews.remove(z.crew);
  if (z.before && player) await player.update({ character: z.before.character ?? null });
  for (const p of pages) await p.delete();
  // Crew Tools lists every character's downtime account in its directory page: take the test characters out of it.
  for (const page of game.journal.contents.flatMap((j) => j.pages.contents)) {
    const acc = page.flags?.['pneuma-crewtools']?.downtime?.accounts;
    if (Array.isArray(acc) && !/^Crew Tools — ZZR /.test(page.parent.name) && acc.some((a) => ids.has(a.actorId))) await page.update({ 'flags.pneuma-crewtools.downtime.accounts': acc.filter((a) => !ids.has(a.actorId)) });
  }
  for (const j of journals) await j.delete();
  for (const a of actors) await a.delete();
  // Their claims, marks and grants in the identity record. (The record itself is an audit trail and keeps its pages.)
  const identity = crews?.identity?.gm;
  if (identity) for (const id of ids) for (const op of ['unmark', 'release']) await identity.change({ op, actorId: id });
  if (z.before) { await game.settings.set(MOD, 'liveMode', z.before.liveMode); await fx.live.setActors(z.before.liveActors); }
  localStorage.removeItem('zzr');
  console.log('%cRestart test data removed. Live settlement is ' + (game.settings.get(MOD, 'liveMode') ? 'ON' : 'off') + '.', 'color:#3fffa8');
})();
