# RAVEN//OS — Fixer

Procurement for Cyberpunk RED crews on Foundry VTT 13. Players request gear, the crew's Fixer sources it, both accept the Hand Off, and a GM client settles it without GM clicks. When an NPC is the client, a GM answers for them. Merchants live in Interface Core's Contacts where that is there (0.17+). It works in a world with no shops, markets or stashes. A Fixer can get to know merchants, who make sourcing faster.

**Development build, not released.** Settlement is a preview (nothing moves) unless a GM switches on live settlement, which for now still applies only to characters on a GM test list. This repository is private; there is no install manifest yet.

Requires [RAVEN//OS — Interface Core](https://github.com/raven-os-vtt/raven-os-interface-core). Recommended: Pneuma's Crew Tools (HUD button, downtime) and the HQ Extension (crews).

Open it from the Crew HUD's FIXER button, the character sheet menu, or `game.modules.get('raven-os-fixer').api.open()`.

Tests: `npm test` (no Foundry needed: the pure core, and the real executor on a simulated Foundry with several clients, `tests/sim/`). `docs/RESTART_TEST.md` is the controlled full-server-restart test.
