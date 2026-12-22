# Changelog

## 0.1.2 (2026-12-22)
- Shop rows: names left, access chip and price in a right-hand column (they were centred).

## 0.1.1 (2026-12-22)
- Fix: the GM's "Close order" button closed the window instead of the order (its action name clashed with Foundry's own window close).
- The Fixer desk no longer says "Waiting for <yourself>".

## 0.1.0 (2026-12-22) — P1a, preview build
- Catalogue from the item compendiums a player may see (index only), with purchase units (ammo in tens), price categories and "needs review" for unpriced items.
- Baseline access with nothing configured: retail through Premium (100eb); a crew Fixer by Operator rank. Supply routes are a registry of providers.
- GM override resolver (disabled, restricted, specialist, market-only; item beats pack).
- One-click requests, Fixer fulfil, lower price straight through, higher price as a revised offer, accept / decline / cancel / turn down.
- Orders are records each party writes to their own journal; they work with no GM connected and persist.
- GM executor: claims each step once (safe with two GM tabs), re-checks everything itself, holds restricted items for explicit GM approval, GM exception queue.
- Settlement is a validated preview only. No eurobucks, items or downtime are changed.
