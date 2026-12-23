# Full server restart test (V13 test copy only)

For Fixer **0.6.0 and newer** with Interface Core **0.10.0 and newer** (it checks; 0.5.x has its own kit). Shows that orders, part-finished settlements, a part-finished refund and waits
survive a complete stop and start of the Foundry server process, and that nothing is charged, delivered, refunded or spent
twice. It uses three disposable characters for Peon Claude: "ZZR Broke" (his primary in a test
crew), "ZZR Buyer" (his alternate there) and "ZZR Lent" (only owned and marked as on loan). No campaign character is touched.
World time is never changed.

**Who does what.** Kieran stops and starts the server window. Everything else is pasted into the browser console (F12), or
Claude does it in the built-in browser. Claude never restarts the server.

## Before you start
- Test copy only: http://localhost:30013, started with `CPRED\V13-Test-2-Start.bat`. The scripts refuse to run anywhere else.
- Exactly one GM signed in (a second GM client would rescue the orders before the restart), and no other players.
- A second browser (or a private window) signed in as Peon Claude.

## Steps
1. **GM:** paste `1-gm-setup.js`.
2. **Peon Claude:** paste `2-player-orders.js`. It places eight orders for one Agent (100eb) and takes about 40 seconds.

   | Order | Stopped | State before the restart | Already done | After the restart |
   |---|---|---|---|---|
   | 1 | right after the claim | settling | nothing | delivered |
   | 2 | after downtime | settling | time | delivered |
   | 3 | after the wallet | settling | time, wallet | delivered |
   | 4 | after the item, before the receipt | settling | time, wallet, item | delivered |
   | 5 | not stopped | delivered | everything | unchanged |
   | 6 | refund, after the money came back but not the hours | refunding | time, wallet; money returned | refunded |
   | 7 | no money (ZZR Broke) | ready, awaiting customer funds | nothing | unchanged |
   | 8 | character only lent (ZZR Lent) | ready, on hold: confirm again | nothing | unchanged |

3. **GM:** paste `3-gm-verify.js`. It must say "BEFORE the restart: as expected" (ZZR Buyer 1,700eb, 2 Agents, 1 day + 5.5h).
4. **Kieran:** close the Foundry server window (the black window the .bat opened). Start `V13-Test-2-Start.bat` again,
   launch the world, sign in as the GM.
5. Wait one minute. Nobody clicks anything.
6. **GM:** paste `3-gm-verify.js` again. It must say "AFTER the restart: as expected" (1,500eb, 5 Agents, 1 day + 5.5h,
   still one Crew Tools spend, one claim and at most one receipt per order).
7. **GM:** set ZZR Broke's eurobucks to 100. Order 7 delivers by itself within a few seconds; order 8 stays on hold.
8. **GM:** paste `4-gm-cleanup.js` and confirm. It removes the characters, the crew, their records and Crew Tools journals,
   and puts Peon Claude's assigned character and the live settings back.

## If something is not as expected
Don't clean up. Note what step 6 printed (or screenshot it) and tell Claude: the records stay in the "RAVEN//OS Fixer
records" journal folder and say exactly what was and wasn't done for each order.

## What this does not cover
A restart while a GM approval is pending, or while a settlement is parked part-way for funds or combat. Those states are
stored the same way (ledger pages).
