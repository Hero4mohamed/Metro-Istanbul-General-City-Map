# V6.8: by boat

**Why:** step 3 of the approved Tourist mode design (24 Dec 2026): the Bosphorus and the Princes' Islands by boat. The owner asked for it as V6.8 on 2 Jan 2027.

## What a visitor sees
The tab "Walks" becomes "Walks & boats" and starts with four trips. Each opens one screen, with its line and piers on the map.
- **Princes' Islands:** pick a day (this week), a pier (Kabataş, Kadıköy, Beşiktaş, Bostancı) and an island. The screen lists the boats there, the boats back and the last one home, with the price each way and there and back.
- **Short and long Bosphorus tour:** when it leaves each pier, the break at Anadolu Kavağı, the visitors' price, and what it passes on each shore.
- **Bosphorus by ordinary ferry:** the Eminönü – Rumeli Kavağı ferry, shown like the islands: there, back and the last one home. 76.90 ₺ each way. A card in the rider's name gets money back for a shorter ride; an anonymous card does not (İBB, since 2023), and most visitors have one.
- All join My day with their price. The Bosphorus trips are also in Explore, under Bosphorus.

## Rules
- A boat that lands after the last one home is not listed, and the screen says so. Boats between midnight and 05:00 are not listed either: a visitor would take them for the next evening, and they cost double.
- Sundays and public holidays have their own timetable. Fixed holidays come from law 2429, the religious ones from `walks.json`.
- Times and prices are copied from the operator's pages by `boat-times.cjs`, never typed, and hidden 90 days after they were read.
- Bad weather cancels boats: the operator's list of cancelled trips is linked on every trip, next to the notices the app already has.

## Not known, so not shown
Where the short tour turns and when it is back; the opening hours of Yoros Castle; a one-way price of the long tour for visitors from abroad.

## Not chosen
- The ordinary ferries of the Asian shore (Üsküdar – Anadolu Kavağı): few boats a day, and only some stop everywhere.
- Private tour boats: no official source for their times and prices.
- Live positions of boats.

## Later
Turkish cards, mosque visiting times, Fener and Balat, Üsküdar. Run `node transit_data/boat-times.cjs` again before 2 April 2027.
