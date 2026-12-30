# Changelog

## 0.28.0 (2026-12-30, clean-up; released with everything since 0.18.1)

Nothing new to learn: the window looks and works as it did on Deck.
- **One look.** The Classic pages, their code and their styles are gone. **Needs Interface Core 0.26.0 or newer.**
- **A fight no longer redraws the Fixer.** Only who is fighting matters here, so a new turn or round is left alone.
- `ui/app.js` is the window itself; each page and each part of a job has a file of its own (`page-*.js`, `job-*.js`, `common.js`).
- What is dragged onto a window goes through Interface Core (`api.drops`), the same way in every module.
- Out: the test list for live settlement (`liveActors`, `api.live.actors`, `api.live.setActors`), which did nothing since 0.17.2. The old Hand Off stays: orders from before the deal track still need it, and "Deals are played out" switched off uses it.

## 0.27.1 (2026-12-30, branch `requisitions-c4-notes`, local only)

Kieran's notes from playing 0.27.0.
- **The ways to get a thing say what they cost in work.** "Ordinary search: a weapons dealer, +2.5h of work, then here at once" instead of only "here at once". On a job for several things the hours are what that way adds to the rest as it is picked now, so it shows that asking around for a second thing can cost more than taking it along in one search. The rules for hours are the same.
- **An item can be dropped where one is asked for:** onto a merchant's shelf that is being changed, into the GM's form for a new NPC requisition, and into the Shop. From the item search on Ctrl+Space (Quick Insert), a compendium, the sidebar or a sheet. Nothing is taken from where it was.
- On the GM's page a purchase with nothing left to say or do is a line, not a fold that opens on nothing.

## 0.27.0 (2026-12-29, step C4, branch `requisitions-c4`, local only)

Keeping an eye out for what is still missing on a job. The last planned step of the requisitions.
- **One thing of a job at a time.** The Fixer can keep an eye out for what is still to be found of one thing, buy the rest, and hand over what he has. It is free, takes no hours and buys nothing by itself.
- **How many follows from the job.** Bought, called off, undone by a GM or taken off the job: the number is what is missing right now. While nothing is missing the watch rests; it ends when the client has them all, does not want them any more, or the job is over.
- **Some of it is a lead.** Three wanted and one on a shelf: "Brass Tacks has 1 of the 3 you still need this week." He takes that one and goes on looking for two. The same for a stash that has some of it. This is for jobs for several of something, also those from before; what he watches for himself is as it was.
- **On the job itself** "Keep an eye out" is one of the ways for every thing, and a place that has only some of it is offered with how many. Taking those divides the thing by itself; the rest goes on the watch.
- **The job rests** ("Keeping an eye out") only when all that is missing is on the watch and nothing turned up, came back, waits for him or is on its way. Goods he can bring stay in front.
- A purchase that comes back to him needs his answer, also while he watches.
- **The client** reads "Ivars is keeping an eye out for 2", and nothing about where, with whom or for how much. The crew reads the item and who is looking, as before.
- **The GM's page of a job** no longer shows what the Fixer paid, has committed or makes of it: a GM answers for the client there. It stays on the Fixer's own page. What a dealer asks while the GM plays the dealer, and what an Undo gives back, stay.

## 0.26.0 (2026-12-29, step C3, branch `requisitions-c3`, local only)

One thing from several places, and a job handed over in parts.
- **Several places.** Five rifles can come from two or three suppliers, in as many purchases, now or later. "Several places" on a thing opens it; without it an order looks and works as before.
- **All at once or in parts** is the client's choice: a crewmate ticks it in the Shop or on his order, a GM for an NPC. A job can go from all at once to in parts, not back.
- **In parts:** the Fixer ticks what he brings and how many, sees what the client pays for it, and sends it. One delivery at a time, each with its own handover, payment and last look at the goods. The units of a thing keep the price that was agreed; odd eurobucks go with the first ones.
- **The delivery fee** is one amount for the job and goes with the first delivery that goes through. The bonus is paid once. Half an hour for every trip he makes, when he makes it. A list that is delivered all at once charges its trip then too, no longer with the first purchase.
- **Less than ordered:** the client can say at any time that he does not wait for the rest; the Fixer can on a job in parts. What was delivered stays delivered and paid.
- **By hand:** one whole delivery can be handed over at the table while others are still open. Not half of one.
- **Undo** follows what hangs together: this delivery (payment, trip and goods back to the Fixer, still for this client), then this purchase, or everything.
- The free one from a won Haggle is his. It is offered for the same job and never taken by itself.
- Requisitions that were under way on 0.25 go on as they were agreed.

## 0.25.1 (2026-12-29, correction of C2, branch `requisitions-c2-fix`, local only)

From Orrin's review of 0.25.0: a buyer could pay in full while part of the goods was missing or lay in two places.
- **Every unit is counted, thing by thing, once.** The window that offers "It's ready" or "Pay", the rows on Home, the cards and the GM's browser that settles all ask the same check (`core/handover.js`). Before, a thing of which not all lay in one place counted as "nowhere", and when that was so for everything it passed for handed over by hand. This also concerned an order for several of one thing, since 0.13.
- While something is missing or lies in several places nobody can say ready or pay. Each thing says how many are where, and what to do. Put together again, the deal goes on by itself and is paid once.
- **Handed over at the table:** only when not one mark of the job is left anywhere. The buyer is then asked, with every thing, its number and the amount. An ordinary "Pay" is never taken for that. A GM can say it for him. Something of the Fixer's own can't go that way.
- The last look is right before the money moves. Goods that vanish between the payment and the handover stop the deal for a GM; it was closed as delivered.
- A GM can no longer answer for a client, a buyer or a Fixer while something is missing.
- More of a stack than was asked for stays with the Fixer; it was deleted. Goods given to a mook are found.
- A list says when its price is settled: with the first thing that is locked in.

## 0.25.0 (2026-12-29)

Several things on one requisition (step C2).
- A GM's NPC requisition and a crewmate's request from the Shop can have 2 to 20 different things on them: one client, one total, one line in every queue, handed over together.
- One purchase for every supplier: one search (longest first, in groups of five), one contact, one payment, one arrival with the slowest. An ordinary search finds one dealer for each trade. Something of his own can be part of it.
- He can lock in some of the list now and the rest later. Nothing is handed over or paid by the client until everything is there; the bar says what he has put in so far.
- What the button said is what is bought: a price, stock or number of hours that moved sends that whole purchase back with the reason, before anything is spent. The others go on.
- Haggling: one try with every supplier on a job, also for one thing. A win is about the goods, their number, their price and the purchase of the roll. The one with the client ends with the first thing that is locked in.
- A purchase that goes wrong stops alone. A GM can take one back while the job is still being put together; after that the whole job.
- Fixed: a deal that stopped part-way and was resumed by a GM never got its receipt, and stayed "under way" for good. One that is stuck like that finishes by itself now.
- Fixed: something of his own stayed set aside when a deal was ended in the moment before it counted as his to hand over.
- One thing of a job that has gone missing holds the payment and names the thing. Only when all of it is gone does it count as handed over by hand.
- What there is to decide stands above the list. Several dealers with something for one job come with one pop-up. The receipt of a whole Undo leaves out a purchase that was undone before.
- Fixed: a win of 0.23.1 on a job that was made bigger, claimed under 0.24.0 and finished under 0.24.1, showed another price than was agreed and paid (Orrin). The version that claims a job sets its terms.

## 0.24.1 (2026-12-29, Requisitions C1, correction, branch `requisitions-c1`, local only)
From Orrin's review of 0.24.0.
- **A thing remembers every deal it has been in, not only the last one.** The same rifle sold three times: undoing the first deal gave the money back while the other two stood. Now it is refused until the later ones are undone, also when the last one is only set aside, was called off, or went to an NPC. Undone one after the other from the last to the first, nobody is left with a rifle he never paid for.
- **Where an older version left a gap, a GM settles it.** Things that were sold on by 0.22 to 0.24.0 kept one step only. If goods of a deal are missing and one like that is about, Undo says that it may be one of them and gives nothing back by itself.
- A Haggle from before 0.24.0 now counts for what was on the list at the roll as well. A deal that such a version has claimed keeps its terms.
- Tests: the runs across versions really change the version now. In 0.24.0 they stayed on the old one without saying so.

## 0.24.0 (2026-12-29, Requisitions C1, branch `requisitions-c1`, local only)
The ground for several items in one job (Kieran's go for C1). The windows look and work as before.
- **An order is written down as what it is: one part, one purchase, one handover** (`core/requisition.js`, `plan.job` in the claim). Hours and the dealer's money are marked by purchase, the client's money and the receipt by handover. The first of each has the order's own id, so every mark is the one it always was. Nothing is converted. What 0.23.1 began goes on, and a browser that was not reloaded yet can stay at the table.
- **A won Haggle with a supplier is about what was on the list at the roll.** More of it later costs the list price and never makes up a free one, less of it is less off, something else gets nothing off. A lock-in that fails uses up nothing: the win stands for the same goods, there is no second roll, and the half hour is charged once. A Haggle from before counts for the whole order, as it did.
- **A delivery fee in percent is an amount from the moment the terms are locked in.** It was so already; the claim and the receipt now say it, with what was agreed, paid and let go.
- **Undo leaves goods alone that another deal was filled with.** The free one of a deal, or something kept from one that ended, sold on to somebody else: until now undoing the first deal took it from whoever had paid for it, without a word. Now it says which deal has to be undone first.
- Watchlists: two known ones taken out and one put back within half an hour is no news later on. The second one coming back late still is.

## 0.23.1 (2026-12-29, Requisitions B corrections, branch `requisitions-b-fixes`, local only)
From Orrin's review of 0.23.0 and Kieran's own play test, on Kieran's go.
- **Stopping, or taking back what you shared, ends it for everybody at once, or says that it did not go through.** What is shared counts only while the watch behind it stands and its job is open, so one write ends it, also when the connection breaks, two browsers do it at the same moment, or the Fixer is away when the job is called off. What a broken change leaves behind is read by nobody and is tidied up at the next look.
- **What calls a Fixer is what he could hand over.** A gun he puts away calls him, also the second of two. One he has equipped does not, and is not named as a place to get it from. Drawing and putting away the same gun calls nobody, however long the evening.
- Something that was away for more than half an hour is another one when it comes back, whether or not anybody looked in the meantime.
- **The same item for a job and for yourself is one request to your crew,** and stays while one of the two does.
- A message is only said once it is written down as said. If that fails, the next look says it.
- **Whoever asked sees "Ivars is keeping an eye out"** on her own order and on Home: no place, no contact, not whether something turned up, and nothing calls her.
- **"Undo everything" says from whom the goods are taken.** If they are with somebody who has no part in the deal, it names them, says that nothing they gave for it comes back by itself, and the button says so too. If something moves while the GM is reading, nothing is changed and he looks again. An unpaid deal still leaves such goods where they are.

## 0.23.0 (2026-12-29, Requisitions B, branch `requisitions-b`, local only)
**Watchlists: keeping an eye out** (Kieran, 2026-12-28 and 29). On Deck.
- **On a job:** "Keep an eye out" is one of the ways under "Get it from". It is free: no hours, no roll, nothing bought or set aside. The job leaves "Needs you" and comes back when somebody he knows has one for him, or one turns up on him or in a place he can use. Beyond his reach only a contact who trusts him counts. That he could pay for a search was so all along, so it never calls him, and a search never starts by itself.
- **For yourself:** every character has a Watchlist, filled from the Shop. It looks in his own gear and in the stashes and cars he can use; a Fixer's also looks on the shelves of the people he knows.
- **Said once.** What was there before he started is no news. The same thing carried to another stash, or taken out and put back within half an hour, is no news. "Keep watching" passes over what is there now. A reload repeats nothing, and what turned up stays in "Needs you" until he answers.
- **Shared one by one,** with chosen crewmates or the whole crew, private until then. They read the item and who is looking, nothing else, and look in their own places. Whoever has one is told; the one who is looking is not.
- A match by name alone comes back as "a possible match" and says to look first.
- What turned up is looked at again before a deal, as any other choice. When a job is settled, dropped or cancelled, its watch and what was shared of it are gone.
- Fixed: a car (an actor of the vehicles module) counts as a place now, for watching and for a Fixer's own goods. Since 0.22.0 only stashes did, whatever the text said.
- How it is kept: private marks in the player's own record, as hashes, so they name no client, merchant or stash. What is shared is a record of its own with only the item and the character. No GM has to be connected.

## 0.22.2 (2026-12-29, Requisitions A, the last corrections, branch `requisitions-a`, local only)
From Orrin's review 02 of 0.22.1.
- **A name and a price no longer make a weapon.** What RED plays with decides: weapon type and quality, kind of ammunition, what armor covers, what an upgrade is for, the class of a program, the quality of a cyberdeck. A shotgun called "Assault Rifle" is refused, so is a Poor or an Excellent rifle when a Standard one was asked for (Kieran: the quality they asked for). The card says why, and the executor refuses the same when it is sent anyway.
- **Something made by copying one article into another is the other one.** "Underwear" copied from "High Fashion Bottoms" could fill an order for the trousers. 203 items on the test copy were made that way.
- Named, fitted and changed gear still goes, so does gear a GM copied, gear without an origin, and fields nobody filled in. The same article listed in two packs is now a sure match when the price is the same.
- **A deal that falls through takes nothing out of somebody else's car or container** any more, as it was already for another character's sheet: only the mark comes off, and the GM reads where the thing is. From a place of the Fixer's or the buyer's it goes back as before, and a finished sale can still be taken back from anywhere.

## 0.22.1 (2026-12-29, Requisitions A corrections, branch `requisitions-a`, local only)
From Orrin's review 01, as Kieran agreed them.
- **A click counts only for what the card shows.** If what the Fixer picked is gone or has changed, nothing is sent and he picks again. It could quietly become an ordinary search and spend the hours, or send a rifle that had lost its parts. What is left to choose is always on the card, also when it is one thing, and an open Desk keeps up when such an item is moved or changed.
- **Looked at again before anybody pays:** also when he has it equipped, when it lies somewhere he can't take things from, or when somebody else has it on them. No deal takes a thing off another character's sheet any more, going through or falling through. A buyer who has it already can still pay and close.
- **Several at once are named:** "1 × Assault Rifle + 1 × “Widowmaker” with Smartgun Link", on the card, in the question for a shared stash and for the buyer. Plain ones go first.
- **A renamed item that was made from another article** (a Poor rifle called "Assault Rifle") is refused, with the reason, when it still costs what that article costs. Gear a GM made by copying an article counts, so does the same thing listed in two packs, and an unknown origin is still only a warning.
- GM's form beyond reach: the hours say they are for a contact who trusts the Fixer, and what one of their own takes.

## 0.22.0 (2026-12-29, Requisitions A, branch `requisitions-a`, local only)
**A Fixer can fill a job with something he has already** (Kieran, 2026-12-28): on his own sheet, or in any stash or vehicle he can use.
- That very item goes to the client: its own name, what is fitted to it, its changes. Never a copy from the catalogue. The buyer reads what exactly it is before paying.
- It is set aside where it lies, before any hours are spent. No search, no dealer, nothing to pay; only a delivery to an NPC takes half an hour.
- Right before anybody pays it is looked at again. Changed, loaded, fitted, packed or gone: nobody pays until it is as it was, or the deal ends.
- Ended, called off or undone, it goes back where it was, under its own name, once. What an NPC takes is written down first, so that can be undone too. Part of a stack goes back onto the stack.
- It is never picked for him, and the card says what he gives up. A place others use as well is asked about once.
**Anyone may ask beyond a Fixer's reach**, players in the Shop and a GM for an NPC. The Fixer can't search for it: it takes one of his own, or a contact whose word for him is "Trusted" with one on the shelf.
**Fixed: the extra one of a won Haggle comes off the shelf.** It was not counted, so a shelf of five gave six. It counts for everybody and comes back when the deal does. When it is gone, also at the dealer's table, nothing is paid, the win stays and he takes the money off instead, without a new roll.
- A way that is closed stays in the list with its reason.
- GM: "Act for Ivars: meet Cog MP" and "Act for Ivars: say it's ready" instead of "Say it's ready for Ivars".
- The Shop shows the right hours for a Fixer who gets something for himself (it said 4.5 and took 5).

## 0.21.1 (2026-12-28, Deck polish, branch `deck`, not released)
Deck only.
- Requisitions and Gigs in Compact: with one job open, the button for a new one makes room for that job. It is on the list, one step back.
- Requisitions: the line about commerce groups only shows when no crews are set up.

## 0.21.0 (2026-12-28, Deck 04, branch `deck`, not released)
Deck only, unless it says otherwise. Rules, prices, hours, permissions and records are unchanged.
- The Desk holds the work a Fixer does for others. What he gets for himself is on My orders, once, with his own steps on it (take it, choose where from, Haggle).
- Every Haggle (client, dealer, gig) is offered and told in the same purple private box: with whom, what you win, what you lose, what it takes, then how it went.
- A page's own "new" button (New NPC requisition, Send a gig, Add merchant) is yellow.
- Merchants: "Add to Ivars' contacts" and "In Ivars' contacts ×" instead of "Grant to".
- A contact's shelf has "Order…" beside what is on it: the same thing in the Shop.
- "Just in" and the pop-ups ask Interface Core's `signals` (0.23+) what may show and what it sounds like. By default a decision or a deal in trouble pops up, and the rest waits on Home. With an older Interface Core, and in Classic, as before.

## 0.20.1 (2026-12-28, Deck 03, branch `deck`, not released)
- **A Fixer's Merchants tab is gone on Deck** (Kieran, 2026-12-27): a merchant is a contact with "See the shelf", which opens that one shelf with a way back to their card. Someone new is looked for on the phone's Contacts page. News of a new merchant leads to their shelf. Needs Interface Core 0.22 and the shared Contacts; without them the tab stays. A GM's Merchants page is as it was.
- If Deck stops in the middle of a session, an open Fixer window goes to its Classic page at once (Interface Core 0.22.1); it stayed as a page without its style until the next click.
- A shelf in a narrow window puts the item and its price on one line and what is left under it.

## 0.20.0 (2026-12-28, Deck 03, branch `deck`, not released)
Only while a player's interface is Deck; Classic is as it was. No rule, price, hour or record changed.
- **One window, four apps in the console.** The **Fixer** (Desk, My orders, Shop, Merchants), the **Shop** (for a player without a Fixer in the family it is the app itself, with My orders; a Fixer has it in the dock as well), **Gigs** (Offers, Active, History), and a GM's **Requisitions** and **Merchants**. A Fixer starts at the Desk, everybody else in the Shop.
- **Shop and Gigs are a list beside one thing.** In Compact it is the list, then that one thing with a way back; the search, the kind and the place in the list are kept.
- **What it comes to stays in reach:** the total and the order button in the Shop, and in a Negotiation the profit, the hours and "Lock it in".
- **A GM steps in with buttons of one size:** green does it now, cyan is price and dealer, amber waits, red takes it back and stands apart. Yellow only when the deal waits for the GM.
- Private terms are purple and say so. Labels are plain words, never boxes.
- **Work hours** open the console's own window, and a Fixer looks for new contacts on the phone's Contacts page (Interface Core 0.22; with an older one both stay here).
- Tests: `tests/deck-pages.test.mjs`, also that no action of the Classic pages is missing on Deck.

## 0.19.2 (2026-12-28, Deck, not released)
- The fix of 0.18.2 (a Fixer's order for himself is paid for). Nothing in the look changes.

## 0.19.1 (2026-12-27, branch `deck`, not released)
From Orrin's Fixer review 01 of the first cut.
- **What a Fixer made on a small job was shown 5eb short** in "Just in", "While you were out" and Home's Recent when a won Haggle with the dealer met a purchase made for him (up to 100eb an item): the news counted the list price. It now counts the dealer's price after the Haggle, as the desk's figures always did. Money was never wrong, only this line. Classic too.
- **Deck: the deal in view stays in view.** A finished deal is followed into History, an order just placed is the one selected, and when a deal is gone altogether nothing is selected. The window never moves on to another deal by itself.
- **Deck: the selected job says what there is to do:** "Set terms" where Home says "See the job".
- A GM at the dealer no longer reads that the Fixer can haggle there, and a Fixer short of money is no longer told to: both Haggles are in the Negotiation since 0.18.0. Classic too.
- Tests for the Deck page (`tests/deck-ui.test.mjs`).

## 0.19.0 (2026-12-27, branch `deck`, not released)
The first cut of the Fixer on Deck, the new RAVEN//OS interface (Interface Core 0.21, still a preview). Classic is untouched: its templates, its look and every rule are as in 0.18.1, and nothing here runs unless a player has picked Deck.
- **A short queue beside one selected deal.** On Deck, Requisitions, the Fixer desk and My orders are a list on the left and one deal on the right. A row says what it is, whose it is, how far it is and what it waits for, in the words and stages Home uses; the deal shows where it stands, who it waits for and the next decision first, then the Negotiation, the figures, the Haggle and a GM's tools.
- **Active and History** take the place of the folded "Finished" list. A link from Home ("Show me", "See the job") selects that deal, also when it is finished.
- In a narrow window (the console's Compact) it is the queue, or the deal with a way back.
- Every button is the Classic one: the Deck pages are `templates/deck/*.hbs` with the same `data-action`s, so `scripts/ui/app.js` handles both. The shop, contacts, merchants and gigs pages are not redrawn yet.

## 0.18.2 (2026-12-28)
- **Fixed: a Fixer's order for himself was free.** When a Fixer picked himself in the Shop, the goods arrived and the hours were spent, but his eurobucks stayed as they were. He now pays the price (or what a won Haggle made of it), as one line in his ledger. An order like that which is already on its way is paid when it arrives. Orders that are finished are not changed. Buying retail, buying from another Fixer and NPC requisitions were always right.

## 0.18.1 (2026-12-27)
- **An NPC client can be asked for more too.** From the moment the goods are found until the Fixer goes to meet them, "Ask … for more…" is on the deal, as on a crewmate's order. A GM answers for the client: "Fine" or "No". Until then the old price stands and the Fixer can still pay the dealer, but not hand it over. What a client agrees to on top is for the goods, not the delivery.
- **The row says what the client pays now:** after a won Haggle, or a yes to more, the price at the top right, "offers …" and the console's line follow.
- "It arrives now" is yellow inside the window too (0.18.0 only did it on the console).

## 0.18.0 (2026-12-27)
After Lawless's pass on 0.17.2. Rules and the Desk change; records, settlement and money handling do not.
- **Negotiation, a new step before Sourcing.** A job that waits for the Fixer is one card: what the client pays, what the dealer asks, how it is handed over, and what that leaves. Both Haggles happen here, with the client and with the dealer, for goods of any price. "Lock it in · start sourcing" sends the terms: on an NPC's job that is also the yes. Until then only a Haggle costs anything.
- **No Haggle at the dealer any more.** What was won in the Negotiation still counts there, also when a GM changes the dealer's price: the Fixer pays it, passes it on to the buyer or walks away (on an NPC's job since 0.18.1). A deal already standing at the dealer from 0.17 keeps a Haggle it made; one that had not haggled yet no longer can.
- **Another delivery price for one job**, set in the Negotiation. The standing delivery rate stays as it is.
- **A contact takes 8 work hours** (was 12).
- **The Desk is cleaner.** The work-hours panel is gone from the Shop, the Desk and Merchants: the hours stay in the header, and a click on them (or on "Hours to spend" on the console's Home) explains them once. The delivery rate is a button beside "Needs you", "Live" is a chip in the header, and finished deals are folded away.
- **GM: "Requisitions"** is the name of the GM's tab, in the window and on the console. A search reads "… is looking to make contact with …", "They meet now" and "It arrives now" are yellow, and a GM gets a note when a Fixer starts looking for a contact.
- **One notification when a job is paid**, not two: the "Handed over" card stays, the extra note is gone.
- Chips for goods that wait with the Fixer ("You have it", "Meeting …") are amber.
- Fixed: the line at the bottom of the window stayed when the console opened another tab.
- Not in this release, because they are the console's (Interface Core): the search for a contact on the phone's Contacts page, the amber "waiting" chip on Home's rows, the picker without its dropdown, ringtones and sounds.

## 0.17.2 (2026-12-26)
For the first public release. Nothing changes in how deals, gigs or merchants play.
- **Live settlement covers every character.** A GM turns on "Live settlement" in the module's settings and new orders move eurobucks, items and downtime for real. Characters no longer have to be on a GM test list. Off, as before: every settlement is a preview and nothing moves. An order made as a preview stays a preview.
- Needs Interface Core 0.20.2 or newer. (It said 0.13.0, but calls and merchants in Contacts were only ever tested with 0.20.)
- README for installing from GitHub.

## 0.17.1 (2026-12-26)
With Interface Core 0.20.
- **A merchant you were looking for calls you.** Your phone rings; pick up to see who it is and add the contact. A missed call waits under Needs you. With an older Interface Core it is the card as before.
- **A GM answers for a client from Home:** "Pay 150eb" and, when a delivery is in it, "Not for the delivery: 100eb" are on the row itself. Paying less, saying something and starting shit stay in the deal.

## 0.17.0 (2026-12-26)
- **Meeting the client takes both of you.** The Fixer goes there with the goods and says what he asks; a GM answers for the client, always: pay it all, leave out the delivery, pay less, start shit or walk away. Less than asked takes the Fixer's yes, or he keeps the goods. The "Delivery: 50eb…" button and the "I'll play the client" tick are gone.
- **Merchants are contacts.** With Interface Core 0.17 every merchant is a person in Contacts: who knows them, their name and how they talk are the same on both sides. Someone a Fixer found himself calls him as an unknown number; adding the contact opens their shelf. A Fixer's card for them has "See the shelf". Whoever was known stays known. Without Interface Core 0.17 everything works as before.
- **Who is hiring** can be an actor too, with their picture and, if you like, their own COOL and Trading for the Haggle. The same tick is on requisitions.
- **Who hears about it** is one list of all players with a box for everyone or a crew (Interface Core's picker).
- "Tell the Crew" only while someone in the crew doesn't know. Finished gigs are folded away. "Reopen gig" and "Close gig" say what they do, and every chip explains itself when you point at it.
- "Answer by" can be today: a picked day ends at 23:59.
- Messages carry the client's picture. Requisitions are amber, gigs yellow.
- In the console a row says who it waits for, how far it is and how long goods still take, with buttons in the colours of the Deals window. "Close gig" is there as well.

## 0.16.1 (2026-12-25)
From playing 0.16.0 through on the V13 copy.
- A "Just in" card goes away when its deal is taken back, a message about goods on their way is no longer titled "Gig", and undoing a finished NPC job no longer says the goods can't be found.
- Clearer words for the delivery and for the extra pay when there is one other person, or when the Fixer hasn't said yet.

## 0.16.0 (2026-12-25)
- **Your delivery rate.** Every Fixer sets a price for bringing goods to an NPC client on the desk: nothing, a fixed amount, or a percentage of what they pay. It comes on top when you deliver, never when they collect and never for your crew. A GM can change or refuse it on the deal ("Delivery: 60eb…") until the client pays.
- **The gig Haggle is yours.** Only you and the GMs hear how it went; the crew keeps seeing what the client offered. When the job is done you say what happens to the extra: keep it, share it equally, or give the others some of it. Say nothing and you keep it. The GM's payout is filled in that way. Haggles from before this version stay everyone's.
- **Arrival times:** Expensive a day, Very Expensive a week, Luxury 2 weeks, Super Luxury 30 days (were 1, 2, 4 and 7 days). A world where a GM saved other times keeps those.

## 0.15.1 (2026-12-25)
- The "Just in" card makes room for messages instead of lying on top of them, and a deal that fell through is told once, not twice.
- Walking off without paying reads as that, with the GM's line. The icon on a message sits in the middle.

## 0.15.0 (2026-12-25)
- **"Start shit…"** instead of "Grab it and run". Nothing is taken or paid: the deal shows "It's going sideways", it is played out at the table, and then the GM says how it ended. At the client: they pay after all, they got away with it, the Fixer keeps the goods, or the goods are gone. At the dealer: handed over after all, the dealer keeps the money, no deal, or the Fixer took it without paying.
- **Face to face:** what a dealer or client says at a meeting is a card with who is speaking, not a message.
- **Messages look like phone notifications:** icon, title, swipe or click away, "Clear all".
- **NPC requisition:** "Who is asking" suggests existing actors; pick one and their picture is on the card.

## 0.14.0 (2026-12-25)
From Lawless's fourth pass, playing whole deals.
- **Every button and step says what it does** when you point at it.
- **Colours:** dealer's price and Haggle amber, "I'll play the dealer" yellow, moving a deal on green.
- **Messages** say who is talking (the client's name, "The dealer") and have a "Clear all".
- **Shop:** "Via a Fixer" in the list, a "View item" button with the picture, and an item that can't be sold yet is marked red.

## 0.13.3 (2026-12-25)
- Long lines on an order now really wrap.

## 0.13.2 (2026-12-25)
- Wording: "dealer" instead of "supplier" on the track; an NPC's deal offers "I'll play <client>" instead of "Hold this deal", and nothing when the GM already does. Long lines on an order wrap instead of being cut off.
- 0.13.1 asked for Interface Core 0.13.1 by mistake; it is 0.13.0 again.

## 0.13.1 (2026-12-25)
From the first play-through of 0.13.0.
- The old "not yet / not yet" strip is gone from deals on the track, and orders that never got anywhere show no track.
- Dropping the goods in a stash shows at once on the "Order's ready" button.
- The "Found it" and "Order's ready" cards go away once that is done.
- A reset is added up per person: who paid 500 and was paid 500 reads nothing about money.

## 0.13.0 (2026-12-25)
**A deal is played out, step by step.** Every live order through a Fixer shows a track: Ordered, Sourcing, The dealer, Order's ready, Paid.
- **The dealer.** Once the goods are found (above 100eb), the Fixer hears what the dealer wants and pays it from their own pocket, haggles, or walks away. Asking the buyer for more is optional. Up to 100eb the goods are bought without a meeting.
- **The goods are real.** They sit on the Fixer's sheet as "(for Sess)", and can be dropped in a stash or a car.
- **Order's ready, then Pay.** Only the buyer's own click pays. Goods on the Fixer go to the buyer; goods in a stash stay there.
- **NPC clients:** the last step is meeting them. The GM can play them: pay, grab it and run, walk away, or say something.
- **For the GM:** set the dealer's price, play the dealer, and one button that undoes the whole deal, whenever it happened.
- **No way back otherwise:** hours stay spent and goods don't return. Buyer and Fixer can end a deal together; the Fixer keeps what was bought.
- Handing something to your own crew no longer costs half an hour.
- Cards for "Found it" and "Order's ready". Orders already under way finish the old way.

## 0.12.1 (2026-12-25)
- No message to the GM about people the GM added to a gig. "Nothing left" instead of "0 downtime days left". A shorter button beside the payment.

## 0.12.0 (2026-12-25)
From Lawless's third pass: less to work out for the GM, clearer for everyone.
- **NPC requisition:** the payment fills in at the market price times the amount and follows both, until the GM types a price. "Market price" undoes that.
- **Haggling with a client** adds 10% (20% from Rank 9) to whatever the GM offered. It used to stop at 10% above the market price, so a good offer left nothing to win. Jobs already haggled over keep their price.
- **The Haggle card shows the die:** 20 + 7 = 27, for both sides, criticals too.
- **Gigs:** "Tell the Crew" goes to the whole crew unless you untick someone. A GM can add people who never pressed "I'm in". Applying the payout closes the gig by itself, and whoever was paid counts as having been on it.
- **How long things take** is set in days, half days allowed. **Work hours** are explained where you spend them, with what a job leaves you.
- **Colours:** labels cyan, "Is a Fixer?" amber; merchant buttons green (knows them), purple (grant), amber (name and trade), red (retire).

## 0.11.2 (2026-12-25)
- Console: "Open deals" no longer counts gigs. They have a tile of their own.

## 0.11.1 (2026-12-25)
- **Haggle rolls count again.** Since 0.8.0 the Fixer's 1d10 was rolled but never added, so every Haggle came out at COOL + Trading + Operator Rank. The other side always rolled as it should.

## 0.11.0 (2026-12-24)
From Lawless's second pass through the console. Needs Interface Core 0.13.0.
- **Things take time.** Goods above 100eb arrive on a campaign date: a day for an Expensive item, longer for dearer ones, half of that when a contact asks around, at once from a contact's shelf. A new contact gets back to you after a day. A GM sets the times ("How long things take…").
- **The GM can step in.** Everything on its way is listed for the GM, retail and a Fixer's own orders included: it arrives now, it is delayed with a word about why, it never arrives. The same for a search for a contact: now, later, someone else, nobody. An optional setting asks a GM first about orders above an amount.
- **It feels like something.** A card shows goods that arrived and where they went, and a new contact with a line of their own; also for what happened while you were away.
- **Gigs.** A GM sends a gig to one player, a crew or everyone, with an answer-by and a finish-by date. Whoever knows about it can tell others. A Fixer of rank 5 or more can haggle over the pay once, at any time until it is paid. Paying opens Crew Tools' payout with the gig filled in.
- "NPC job" is now "NPC requisition". "Hide cleared" sits beside Finished. Shelves say how many are stocked and when they restock. The chosen way to buy is readable with every Visual Tools theme.

## 0.10.0 (2026-12-24)
From Lawless's first pass through the console.
- **Finished orders** have their own list with **Clear finished orders**, for the GM, the desk and My orders. It clears your own view only: the records stay, and "Show them" brings them back.
- The **Live** tag is gone. An order that moved nothing now says **Preview**, with an explanation when you point at it.
- **Merchants:** search by merchant or item, filter by trade and by who knows them, open or fold all shelves. **Change the shelf** lets a GM add an item, change how many there are a week, or take one off. It holds every week until it is undone.
- **Contacts:** making a contact is a clear choice of who to look for, with the hours on each button and how many there are to find.
- **Work hours:** one figure ("12.5 hours"), made of whole downtime days and the hours left over, also at the top of the window.
- **My orders** has **Place a new order**. "Authority online" is now "GM connected".
- Opens inside the RAVEN//OS console (Interface Core 0.12.0).

## 0.9.0 (2026-12-24)
**The Fixer in the RAVEN//OS console** (Interface Core 0.11.0 or newer; without it nothing changes).
- Every open order is a line in the console: what needs you, what waits on someone else, with the amount and the next step. A click opens that order here. Lines are worked out from the orders themselves, so a missed message hides nothing.
- **GM:** the exception queue, the open deals with Hold and Let it go on, and "Send an NPC job", which opens the offer form without this window.
- For other modules: `api.tasks()`, `api.npc.form()` and the hook `raven-os-fixer.changed`.

## 0.8.2 (2026-12-24)
- The Fixer no longer gets a message about goods he has just sourced himself. The tick box on the NPC offer form sits beside its text.

## 0.8.1 (2026-12-24)
From the first run of 0.8.0 in Foundry with three clients.
- **Haggle:** the table no longer sees "… privately rolled some dice". The roll no longer hangs while the 3D dice can't be drawn (a tab in the background).
- **Coming in:** one line says what was already waiting for you, and opens it.
- **My orders and the desk:** what needs you comes first, finished orders last.
- **Hand Off:** when both are ready and no GM is connected, the label says so. Both sides are told how to stop a deal: ask the GM to call it off.

## 0.8.0 (2026-12-24)
**The Hand Off.** A crew order no longer pays and delivers by itself the moment the Fixer has sourced it.
- **Sourcing** spends the Fixer's work hours and sets the goods aside. Nobody pays yet.
- **Hand Off:** the buyer and the Fixer each accept, in either order, at any time. Then money, goods and the Fixer's extra unit move together. If both are ready with no GM connected, it goes through when one connects. If the buyer has spent the money or is in a fight, it waits.
- The Fixer desk lists what he is **holding for others** apart from his own jobs, with who is ready and what is due.
- **The GM** can accept for someone who is away, hold a deal before or while it waits, let it go on, or call it off. Calling it off shows what it does first, and lets the GM choose: hours back (the normal choice) or spent. Nothing asks the GM for a routine deal.
- **NPC jobs** still finish by themselves. New on the offer form: "I'll handle this Hand Off". Then the job waits for one click by the GM, as the NPC.
- Retail orders, previews and a Fixer's order for himself have no Hand Off. A world setting ("Crew orders end with a Hand Off") brings the old way back.

**Messages.** A small private note on screen when an order comes in, comes back, is priced, is ready for its Hand Off, is delivered or is called off. A click opens that order. Each player can switch them off. Other modules can listen to the hook `raven-os-fixer.ping`, and `api.open({ orderId, tab })` opens one order.

**From the play test**
- **Shop:** where a Fixer can get it too, "Buy retail" and "Ask <Fixer>" stand side by side with price and hours, and nothing is chosen beforehand.
- **Haggle** rolls at once; Ctrl-click opens RED's dialog for LUCK. The card and the 3D dice are for the Fixer and the GMs only.
- After a won Haggle with a choice of deal, the private line no longer names a price the Fixer may not take.
- The Fulfil button shows the hours, and a contact says in a line what he can do.
- A revised offer shows Accept and Decline, no longer Cancel as well.

## 0.7.0 (2026-12-23) — not yet run in Foundry
(0.6.0 was the parked identity build.)

**Merchants and contacts.** A Fixer can get to know merchants, and a contact makes sourcing faster. Nothing has to be set up or looked after, and ordinary searches work exactly as before without any of it.
- **Ten merchants** come with the module, two in each of five trades. The GM can add, change and retire them in the new Merchants tab, but never has to.
- **Making a contact** takes 12 work hours, once (2 to find someone, 10 to win them over), in the new Contacts tab. The GM can grant one for nothing. A contact belongs to the Fixer character.
- **The shelf.** A contact sells what he has without a search: a 500eb rifle takes 1 hour instead of 5. Shelves have staples that are always there and lines that change with the campaign week. Most of it costs up to 100eb; there are a few single pieces above that. What is sold is gone until the next week, for every Fixer. Nothing is stored or scheduled: the shelf follows from the merchant and the week, and what is sold is counted from the orders.
- **Asking around.** When a contact doesn't have it, he can halve the search for up to five of them (3 hours for that rifle). Once a week for each Fixer and merchant.
- **The last one.** If someone else's order was there first, the job goes back to the Fixer with the reason, to choose again. Nothing is spent.
- **Haggle** is against the merchant he buys from. He can still buy elsewhere afterwards: the deal stays behind and there is no second try.
- The customer never sees where the goods came from.

**Bigger orders take longer.** The search counts once per started group of five: 1 to 5 rifles are 4 hours of searching, 6 to 10 are 8. Contact and delivery count once. This also applies to NPC offers that are already out. The Shop now says "up to" so many hours.

## 0.5.8 (2026-12-23) — not yet run in Foundry
- **Five or more: money off, or one extra.** A won Haggle with the supplier for 5 or more of the same thing (Operator 3+) lets the Fixer choose: 10% (20%) off, or pay the list price and keep one more unit himself. The client always gets everything they asked for, at the same terms. It replaces "six for the price of five".
- The extra unit (a pack of ten for ammunition) goes into the Fixer's own inventory as the last step, once, with its own mark. Before that step the order can still be refunded; after it, a refund is refused, like for any delivered item.

## 0.5.7 (2026-12-23)
- How a client bargains uses the levels Lawless approved: Inexperienced 6, Casual 8, Regular 10 (default), Experienced 12, Shrewd 13, Professional 14, Expert 16, Legendary 18. These are COOL + Trading. "Is a Fixer?" adds an Operator Rank on top, once. An actor's own sheet already includes it. Offers already out keep the number they were written with.

## 0.5.6 (2026-12-23)
**Haggle.** A Fixer can haggle once with the client, while an NPC's offer is open, and once with the supplier, before the goods are bought (crew orders too).
- The roll is RED's own Haggle roll with its dialog, LUCK, criticals and chat card, against the other side's COOL + Trading (+ rank) + 1d10. It has to be beaten; a tie is no deal.
- Won with the client: 10% over market price (20% from Rank 9). Won with the supplier: 10% (20%) off, or six for the price of five from Rank 3, whichever saves more. The Fixer keeps what he saves; a crew customer pays the same and is not told.
- Lost: the original offer or list price stands. No second try on the same side.
- Each try takes 0.5 work hours, spent straight away, won or lost, and not given back by a refund. No button where a win would change nothing.
- The GM picks how the NPC bargains on the offer form: Novice 8, Ordinary 11, Professional 14, Exceptional 18, or any character's or mook's own sheet. Suppliers: a world setting, Professional by default.

**General bonus.** "Bonus (eb)" beside the special notes, for any condition. At the handover the Fixer ticks "Special condition met"; it is paid once, whether collected or delivered, and Haggle never touches it. Offers written with 0.5.5 keep their delivery bonus.

**Fixed.** An NPC offer keeps the item price it was written with. If the catalogue price changed while an offer was open, the Fixer could be charged the new one (found in review).

## 0.5.5 (2026-12-23)
**NPC offers.** A GM can send a crew's Fixer a job from an NPC. Crew requests work exactly as before.
- GM queue, "New NPC offer…": Fixer, who is asking, item, quantity, payment for the goods, handoff (they collect, the Fixer delivers, or the Fixer chooses), a delivery bonus (0eb unless set) and special notes. The form shows the market price and what the Fixer would make.
- The Fixer accepts or declines. Accepting moves nothing. Then one click sources the goods and hands them over: he pays the supplier, receives the payment, and the bonus once and only with a delivery. The NPC has no wallet or sheet, so no item is created.
- Work hours come from the existing table. A job that is collected skips the 0.5h "arrange delivery".
- The GM is not asked again. An offer can be withdrawn, and a job dropped, until it is being settled. Waits, pause for review, resume, refund and manual resolution work as for any order.
- Special notes are only shown. No amount is ever read out of them.
- Left out on purpose: Haggle, selling from stock, generated jobs, deadlines.
- API (GM): `api.npc.offer({ fixerActorId, name, uuid, qty, payment, handoff, bonus, notes })`.

## 0.5.4 (2026-12-22)
From a review of 0.5.3. No change to who may trade, or to how money, hours or items move.
- A player with no character that can shop is no longer invited to buy. The catalogue stays open to browse; picking something shows what it is and what it costs, and says why it can't be ordered. The hint for players without a Fixer says so too.
- Tests: the simulated Foundry has its own clock, so results no longer depend on the computer's timers (0.5.3's suite failed on Windows). Races are forced both ways on purpose; the random stress is five batches of 60 with fixed seeds (`RFX_SEED`, `RFX_BATCHES` for more).

## 0.5.3 (2026-12-22)
- A refund that carried on after an interruption showed the GM a harmless red "_id already exists" error. It no longer asks the server for a record it can already see.
- Restart kit: the browser that sets the test up no longer finishes the interrupted refund itself before the restart.

## 0.5.2 (2026-12-22)
Found in the Foundry round on 0.5.1. No change to how money, hours or items move.
- A request its author edited after the settlement had started was shown with the edited quantity and price. Everyone now sees the terms it was settled on.
- "Close order" is no longer offered for an order that has committed something (it was refused when clicked). Only Resolve is.
- Long hold and GM notes wrap instead of being cut off.
- The active tab stays readable under Visual Tools' themes.
- The server restart kit matches the new identity rule, and also covers a part-finished refund and a lent character.

## 0.5.1 (2026-12-22)
- **Who may trade as whom.** A character can shop, or work as a Fixer, only for a player who has owner access to it AND whose assigned character it is, or who is explicitly paired with it in Interface Core's crew registry. Ownership alone is not enough any more (it is lent out when someone misses a session, and party sheets have many owners), and other owners do not matter. A membership the registry worked out by itself is not a pairing.
- The same rule is applied in the character list, when a request is sent, when a GM client checks an order, and again before work hours are spent and before money moves. Crew membership for sourced purchases is unchanged; an assigned character can always buy retail, with or without crews.
- If a side's character is not confirmed, the order is kept "On hold: character not confirmed" (in the GM queue, nothing moved) and goes on by itself when access is back. After the hours were spent it is parked the same way, and a GM can refund it. Once the money has moved, the goods are owed and still arrive.
- The Fixer desk follows the same rule: a player a Fixer sheet is only lent to gets no desk and is never picked as that Fixer. A player keeps seeing jobs already addressed to them.
- The "Fixer" entry in a sheet's menu only shows on characters you can trade as. The shop never quietly switches to another character.
- API: `api.groups.tradesAs(userId, actorId)`.

## 0.5.0 (2026-12-22) — Phase 1 release candidate (not yet run in Foundry)
**Approved refinements**
- Work hours: "Crew Tools downtime" (whole days) and "Banked Fixer work hours" are shown as two separate things, for a player's own characters, with what a job would draw and leave. One downtime day funds 8 work hours; it is an amount of work, never time on the clock. The bank has no upper limit and is used first; whole days are drawn only when needed.
- A day Crew Tools has reserved for a Medtech workday is no longer counted as available. The order waits straight away instead of being claimed, refused by Crew Tools and handed back.
- Private GM note: optional, folded away, beside the explanation players see. It is a record of its own and is never part of an order, a receipt or a player's window. (Foundry still sends every record to every browser: see the note under the field.)
- A refund request can be withdrawn (back to "Paused for review") while nothing has been given back, nothing is under way and nothing is uncertain. It runs in the executor's line under the till, and it competes with the refund for one single-use record, so exactly one of the two can happen.
- Refunds stay all or nothing, and manual resolution stays a recorded acknowledgement.

**Fixed (found in the Phase 1 review)**
- A refund worker that had stalled and been relieved could still write its old figures over later changes. Before every write, settlements and refunds now ask the server whether they still hold the till.
- A GM client that had just connected judged "that client is dead" by its own computer's clock, so a clock more than 30 s fast could take over a living settlement. It now learns the server's clock first (one small write per session).
- If a player edited or deleted their request or approval after money had moved, the order lost its settlement evidence: it could be closed as if nothing had happened, or vanish. The claim now carries its own terms, the evidence stays, and the GM can refund it or resolve it. It is never resumed from changed records.
- Two GMs deciding in the same moment: the one whose decision did not count is now told so.
- `api.orders()` and the window hand players a trimmed copy: no plan, supplier figures, log, breakdown or the other side's amounts.
- Long notes in an order row are no longer cut off.

## 0.4.2 (2026-12-22)
- Wording only: the resolved-order note, the "outstanding" line when a step is uncertain, and the message when Resume is refused.

## 0.4.1 (2026-12-22)
- The recovery panel follows the order: if another GM pauses or resolves it while the panel is open, the panel moves to what is possible now (with a notice), or closes.

## 0.4.0 (2026-12-22) — settlement recovery
- "Stop and close" is gone. A GM can **Pause for review** a live settlement that has started: nothing is undone, it stops continuing by itself, players cannot cancel it, and it stays in the GM queue (across reloads and restarts) until a GM resolves it. Ordinary automatic waits work as before.
- Three ways out, all in the GM queue: **Resume** (carries on from the first step that is not done; never repeats one), **Refund** (shows the exact changes first; reverses only what each character's own record confirms: the wallet changes of this order and the hours it spent; never takes an item back; never creates debt) and **Resolve manually** (closes the order on purpose and keeps what happened; needs an explanation, which is kept with the order and shown to the players).
- The panel shows done, outstanding and uncertain steps, the characters, and the eurobucks, downtime and merchandise committed, read from the characters themselves. If the order changes while the panel is open, the GM is shown the new state and asked again.
- A refund the Fixer or customer cannot cover, a delivery that may be partial, or a record that disagrees with the characters puts the order in **Awaiting reconciliation** for a GM. A live settlement that stops part-way now lands there too.
- Refunded downtime goes back as hours in Fixer's own hours bank (one mark per order, given back once). A Crew Tools day is never restored as well.
- New states and labels: Fulfilled, Refunded, Paused for review, Awaiting reconciliation, Manually resolved, Cancelled before commitment.
- Orders an older version closed for good after something was spent are listed in the GM tab for a look by hand ("Mark as reviewed"). They are never reopened or refunded.
- A partly delivered order (some items found, not all) is never topped up blind.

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
