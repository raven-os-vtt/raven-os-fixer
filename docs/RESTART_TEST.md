# Full server restart test (V13 test copy only)

Checks that orders, part-finished settlements and waits survive a complete stop and start of the Foundry server
process, and that nothing is charged, delivered or spent twice. It uses two disposable characters ("ZZR Buyer",
"ZZR Broke") owned by Peon Claude. No campaign character is touched. World time is never changed.

**Who does what.** Kieran stops and starts the server window. Everything else is pasted into the browser console
(F12), or Claude does it in the built-in browser. Claude never restarts the server.

## Before you start
- Test copy only: http://localhost:30013, started with `CPRED\V13-Test-2-Start.bat`. The scripts refuse to run anywhere else.
- Exactly one GM signed in (a second GM client would rescue the orders before the restart).
- A second browser (or a private window) signed in as Peon Claude.

## Steps
1. **GM:** paste `restart-test/1-gm-setup.js`. It makes the two characters (2,000eb and 0eb), gives them downtime
   through Crew Tools' own window, switches live settlement on for those two only, and arms four interruption points.
2. **Peon Claude:** paste `restart-test/2-player-orders.js`. It places six retail orders for one Agent (100eb) each,
   five seconds apart. It ends with a table:

   | Order | Stopped | State before the restart | Already done |
   |---|---|---|---|
   | 1 | right after the claim | settling | nothing |
   | 2 | after downtime | settling | time |
   | 3 | after the wallet | settling | time, wallet |
   | 4 | after the item, before the receipt | settling | time, wallet, item |
   | 5 | not stopped | delivered | everything |
   | 6 | no money (ZZR Broke) | ready, awaiting customer funds | nothing |

3. **GM:** paste `restart-test/3-gm-verify.js`. Expected before the restart: ZZR Buyer 1,700eb, 2 Agents, 1 day and
   6h of downtime, 1 Crew Tools spend, 3 ledger lines.
4. **Kieran:** close the Foundry server window (the black window the .bat opened). Start `V13-Test-2-Start.bat`
   again, launch the world, sign in as the GM. Sign Peon Claude in again if you want to watch from the player side.
5. Wait one minute. Nobody clicks anything.
6. **GM:** paste `restart-test/3-gm-verify.js` again. Expected after: orders 1 to 5 delivered, each with exactly one
   claim, one receipt, one payment and one Agent; ZZR Buyer 1,500eb, 5 Agents, 1 day and 5.5h, still 1 Crew Tools
   spend, 5 ledger lines. Order 6 still waiting.
7. **GM:** open ZZR Broke's sheet and set its eurobucks to 100. Order 6 delivers by itself within a few seconds.
8. **GM:** paste `restart-test/4-gm-cleanup.js` and confirm. It removes the test characters, their records and Crew
   Tools journals, and puts the live settings back.

## If something is not as expected
Don't clean up. Note what step 6 printed (or screenshot it) and tell Claude: the records stay in the "RAVEN//OS Fixer
records" journal folder and say exactly what was and wasn't done for each order.

## What this does not cover
A restart while a GM approval is pending, or while a settlement is parked part-way for funds or combat. Those states
are stored the same way (ledger pages) and were tested across a world relaunch, not across a server restart.
