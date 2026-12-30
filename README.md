# RAVEN//OS — Fixer

Procurement for **Cyberpunk RED** (RED-Core) crews on **Foundry VTT V13**. Players request gear, the crew's Fixer sources it, both meet for the Hand Off, and a GM's browser settles it without GM clicks. When an NPC is the client, a GM answers for them. A Fixer can get to know merchants, who make sourcing faster; merchants are people in Interface Core's Contacts. It works in a world with no shops, markets or stashes.

## Install

In Foundry: **Add-on Modules → Install Module**, paste this manifest URL, then enable the module in your world:

```
https://github.com/raven-os-vtt/raven-os-fixer/releases/latest/download/module.json
```

Needs Foundry VTT V13, Cyberpunk RED-Core 0.93.x and [RAVEN//OS — Interface Core](https://github.com/raven-os-vtt/raven-os-interface-core) 0.26.0 or newer (built and tested on 13.351 + 0.93.2). Recommended: Pneuma's Crew Tools (the HUD button and downtime) and the [RAVEN//OS HQ Extension](https://github.com/raven-os-vtt/raven-crew-hq) (crews). Updates arrive through Foundry's normal **Update** button.

## Preview first, then live

Out of the box every settlement is a **preview**: orders are real and saved, but no eurobucks, items or downtime move. When your table is ready, a GM turns on **Live settlement** under Configure Settings. From then on new orders move money, goods and working hours for real. An order made as a preview stays a preview.

**Work hours need Pneuma's Crew Tools.** By default a live purchase or job also costs downtime, taken from the character's Crew Tools account. Without Crew Tools, or for a character with no downtime account yet, live orders wait for the GM. To play without work hours, set **Downtime for purchases** to Off in the same settings.

Players can request, accept and hand off at any time. Settling needs a GM's browser: a waiting order settles by itself when a GM logs in.

## Open it

From the RAVEN//OS console, the Crew HUD's FIXER button, the character sheet menu, or `game.modules.get('raven-os-fixer').api.open()`.

## Known limits

- Made for a table of friends. Privacy is Foundry's own level: supplier prices and other players' wallets are not shown in any window, but they are not secret from the browser console.
- GMs watch and step in; a GM user does not shop.

## More

- [Changelog](docs/CHANGELOG.md)
- Tests: `npm test` (no Foundry needed: the pure core, and the real executor on a simulated Foundry with several clients, `tests/sim/`). `docs/RESTART_TEST.md` is the controlled full-server-restart test.

---

Part of the [RAVEN//OS modules](https://github.com/raven-os-vtt). MIT licensed.
Unofficial fan-made module. Not affiliated with or endorsed by R. Talsorian Games, the Cyberpunk RED-Core system team, or Foundry VTT.
