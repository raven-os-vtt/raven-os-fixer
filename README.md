# RAVEN//OS — Fixer

Procurement for Cyberpunk RED crews on Foundry VTT 13. Players request gear, the crew's Fixer fulfils it, and a GM client settles it without GM clicks. It works in a world with no shops, markets or stashes.

**Development build, not released.** Settlement is a preview (nothing moves) unless a GM switches on live settlement, which in 0.6.x still applies only to characters on a GM test list. This repository is private; there is no install manifest yet.

Requires [RAVEN//OS — Interface Core](https://github.com/raven-os-vtt/raven-os-interface-core); **0.10.0 or newer** for new orders (it decides who may trade as which character). Recommended: Pneuma's Crew Tools (HUD button, downtime) and the HQ Extension (crews).

Open it from the Crew HUD's FIXER button, the character sheet menu, or `game.modules.get('raven-os-fixer').api.open()`.

Tests: `npm test` (no Foundry needed: the pure core, and the real executor on a simulated Foundry with several clients, `tests/sim/`, together with the real Interface Core in `tests/vendor/`). `docs/RESTART_TEST.md` is the controlled full-server-restart test.
