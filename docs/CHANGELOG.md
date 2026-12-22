# Changelog

## 0.3.3 (2026-12-22)
- A settlement taken over after an interruption works out how many downtime days to draw from the hours bank as it is then, so it no longer draws a day it does not need.
- Wording: "Waiting for the Fixer to have the downtime." Adds the restart test (`docs/RESTART_TEST.md`, `docs/restart-test/`).

## 0.3.2 (2026-12-22)
- Fix (found in testing 0.3.0/0.3.1): an interrupted settlement was never taken over, because the takeover delay was measured against Foundry's `game.time.serverTime`, which is not a wall clock. It is now measured against the server's own stamps on our records.
- "Awaiting downtime" keeps the other side's balance private, like the funds waits. The GM sees who is short and by how much.

## 0.3.1 (2026-12-22)
- The shop refreshes when crews change or a membership's meaning changes. The "your GM hasn't chosen your character" note only shows when a membership is really open.

## 0.3.0 (2026-12-22) — P1b, second round
- Awaiting funds: an order whose customer cannot pay yet, or whose Fixer cannot front the supplier payment yet, waits ("Awaiting customer funds" / "Awaiting Fixer funds") and settles by itself when the money is there. No GM needed. The shortfall is shown only to the player whose wallet it is (and the GM). Either side can still back out while it waits. This applies to previews too.
- A settlement that runs out of funds, or whose buyer enters combat, after an irreversible step is parked with its progress ("Part-settled") and carries on by itself; a GM can stop and close it, and the record names what was already done.
- The till: one live settlement at a time across all GM clients, held from the last check to the last write. Funds, downtime, combat, eligibility and the item are checked again under it, so two orders can never both spend the same eurobucks or hours. Orders are taken oldest first.
- A cancel or a turn-down that reaches the server a moment before the claim wins: the executor looks again after claiming and moves nothing.
- Crews: a membership means exactly one character or none, never "any character". A player in several crews without a chosen character, a deleted paired character, or several unassigned characters gets no crew access until the GM chooses (Interface Core's crew editor). The shop says so.

## 0.2.0 (2026-12-22) — P1b preparation
- Live settlement engine, off by default and limited to characters on a GM test list. Orders placed as previews stay previews for ever.
- Live sequence: claim (stores the plan) → downtime → wallets → item → receipt. Every step is marked per order, so an interrupted settlement is taken over and finished without repeating anything; if it no longer adds up it is isolated for the GM with what did and did not happen.
- Downtime: 0.5h per retail transaction, Fixer sourcing hours by price category, hours bank on the character, whole days drawn through Crew Tools with the order id in the reason. New waits: Awaiting downtime, Held: in combat, Awaiting GM: downtime not set up, Awaiting GM: live settlement is off. Setting to switch the downtime requirement off.
- The whole settlement waits while the buyer is in combat.
- Crews: membership is a user + character pair. Fixers are worked out for the buying character, so one user with characters in two campaigns gets neither campaign's Fixers or orders through the other. Reads the shared crew registry on Interface Core 0.9+.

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
