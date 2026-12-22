# RAVEN//OS — Fixer

Procurement for Cyberpunk RED crews on Foundry VTT 13. Players request gear, the crew's Fixer fulfils it, and a GM client settles it without GM clicks. It works in a world with no shops, markets or stashes.

**0.1.x is a preview build:** orders are real and saved, but settlement is simulated. No eurobucks, items or downtime move.

Requires [RAVEN//OS — Interface Core](https://github.com/raven-os-vtt/raven-os-interface-core). Recommended: Pneuma's Crew Tools (HUD button, downtime) and the HQ Extension (crews).

Open it from the Crew HUD's FIXER button, the character sheet menu, or `game.modules.get('raven-os-fixer').api.open()`.

Tests: `npm test` (pure core, no Foundry needed).
