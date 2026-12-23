# Tourist walk: the design (23 Dec 2026)

**Status: approved 23 Dec 2026, named V6.3** (update 1, the walk). Visitor entrances approved too.

## 1. What it is and why

A first-time visitor opens TurkMaps in the Old City and gets one complete day: seven numbered stops, what each costs, what is closed today, the way back when they get lost, and the Turkish they need. It works without internet.

**It works if:** five first-time visitors try it offline, at least four finish four or more stops without opening Google Maps or asking how the app works, and nobody meets a closed gate or a wrong fare without a warning.

**It fails if:** it shows a price, an hour or a direction that is wrong and looks certain.

## 2. The way you picked

| | Idea | Trade-off |
|---|---|---|
| **A, picked 23 Dec** | A walk panel on the main map | Uses the map, location, offline support and fares we have. Must stay clear on a small phone. |
| B | Inside the Adventure tab | Least work, but tourists would not find it. |
| C | A separate tourist page | Cleanest look, but a second map and second offline setup to maintain. |

## 3. What the tourist sees

**Three ways in**
- A "Walks" row at the top of Layers, shown for İstanbul only.
- A "Walk here" button when they tap one of the seven sights on the map.
- A link, `?city=istanbul&walk=old-city`, for a QR card or a message. It opens the walk directly and skips the province picker.

**The panel, low** (the map stays visible above it)

```
 Old City walk                        2 of 7
 ● 2  Blue Mosque                  about 180 m
      Free · closes to visitors at prayer times
 [ ✓ I've been here ]        [ Skip this one ]
```

**The panel, pulled up**

```
 Old City walk · 7 stops · about 3.4 km
 ⚠ Today is Tuesday: Topkapı Palace is closed.
   [ Use the Tuesday walk ]
 ✓ 1  Hippodrome              free
 ● 2  Blue Mosque             free
   3  Basilica Cistern        2,250 TL    09:00-18:00
   4  Hagia Sophia            check price at the door
   5  Topkapı Palace          2,750 TL    closed Tuesday
   6  Gülhane Park            free
   7  Spice Bazaar            free to enter
 Your day   5,000 TL + rides 92.40 TL + food ___
            about €91 · rate of 22 Dec
 [ Back to route ]  [ Turkish help ]  [ Start again ]
```

This shows the layout. "Free" appears only where section 6 has an official page for it.

**The map while a walk is open** (the look you liked in the book, drawn by us)
- Pale streets. Metro and tram lines fade; buses and other pins are hidden.
- Big red dots numbered 1 to 7, with the names in bold beside them. A done stop turns green with a tick.
- One walking line: the part to the next stop is strong, the rest is light.
- A small corner map shows where in the city you are.
- Closing the walk puts the map back as it was.

**One stop, when tapped:** one or two sentences in our own words, price, hours, closed days, "checked on" date with a link to the official page, and "Show the driver".

## 4. The rules

**Checking off.** Only by tapping, never automatically, because location is unreliable between tall walls. Skipping a stop takes its ticket out of the total and joins the line past it. Progress stays on the phone only. If they come back on a later day, the app asks: carry on, or start again.

**Closed days.** Uses İstanbul time, wherever the phone thinks it is.
- Tuesday: offers the Tuesday walk (Hippodrome, Blue Mosque, Hagia Sophia, Cistern, Grand Bazaar, Spice Bazaar, about 2.9 km).
- Friday: warns about Hagia Sophia at midday, and that mosques pause visits for Friday prayer.
- Sunday: if someone opened the Tuesday walk, warns that the Grand Bazaar is closed.
- Religious holidays and 29 October: warns for the bazaars. The holiday dates come from an official list.
- Less than an hour to closing: says so on that stop.

**Back to route.** Shows your dot, the nearest point of the line to the next stop, and how far it is in a straight line. No arrow and no "turn left", because a straight line in Sultanahmet can point through a wall. If the location is weak, it says so instead of guessing. "Open in my phone's map" is the fallback. Location is asked for only when they tap, and it is not saved or sent.

**Day total.**
- Tickets of the stops they keep.
- Rides: a counter, starting at 2, priced on the card chosen in Settings, without transfer discounts. A note says a new İstanbulkart costs 165 TL.
- Food: one empty box they may fill in. We never suggest an amount.
- Prices stay in the currency the seller uses. The total is also shown in the tourist's currency with the rate's date, marked "reference rate; exchange offices differ".
- A price we cannot confirm is not guessed. The total says "without the Hagia Sophia ticket".

**Out-of-date facts.** Every price and hour carries its source, the day it was checked and a "check again by" date, 90 days later. After that date the app shows "check at the door" and leaves it out of the total.

**No internet.** The walk, line, prices and phrases are saved after the first visit. The last exchange rate is kept with its date. With no rate saved, amounts show only in their own currency.

## 5. Turkish help

Three cards: **café, taxi, ticket machine**. Each has what to say (large Turkish, how it sounds, what it means), four or five answers you may hear back, and three rescue phrases ("Please write it down", "Slowly, please", "I don't understand").

**Show the driver:** the stop's Turkish name and area, full screen, in big letters.

Text only at first. Recorded audio comes when a native speaker has recorded it. **A native speaker must read the Turkish before it goes live.**

## 6. What I could confirm (23 Dec 2026)

| Stop | Official | Still open |
|---|---|---|
| Hippodrome | an open square | |
| Blue Mosque | | visiting hours, and an official page saying entry is free. İBB's tourism page gives no hours and travel sites disagree, so we show none |
| Basilica Cistern | 2,250 TL, 09:00-18:00 daily | |
| Hagia Sophia | prayer floor free. The Education Ministry's page says €25 upstairs, 09:00-19:30, closed Friday 12:30-14:30 | the operator's own page. Its site gives hours only for its separate museum nearby |
| Topkapı Palace | 2,750 TL, closed Tuesday, ticket office 09:00-17:00 | |
| Gülhane Park | | opening hours, and an official page saying entry is free |
| Spice Bazaar | 08:00-19:30 every day, closed 29 October and religious holidays (İBB) | that page is from July 2022, so check again |
| Grand Bazaar | 08:30-19:00, closed Sunday and religious holidays (Culture Ministry) | |

Sources: millisaraylar.gov.tr, bilet.yerebatansarnici.gov.tr, kulturportali.gov.tr, istanbulseninhaber.ibb.istanbul, visit.istanbul, demmuseums.com.

**Prices may change on 1 January.** All of them get checked again in January, just before release.

## 7. How it is built (my calls)

- **One file for the walk**, `transit_data/walks.json`: stops, texts in four languages, prices, hours, sources, dates, the line and the phrases. A new walk later means new data, not new code. The app keeps this file for offline use.
- **The line** is made once from real footpaths, checked by hand, and stored. It is not fetched live.
- **Stops use the visitor entrance.** The app marks Hagia Sophia and the Blue Mosque at the middle of the building, 30 to 45 m from the path. I measure the distances again after moving them.
- **Exchange rates** come from Frankfurter (free, no key), once a day, only when the total is opened. That needs a line on our privacy page and one new allowed address.
- **Existing parts reused:** the sliding panel, the location button's code, the fare cards, the sights list.
- **Four languages.** The Arabic and French are not checked by native speakers, as in the rest of the app.
- An entry on the new Updates page goes in with each release.
- Work starts after V6.2.1 (the Updates page) is merged, because both change some of the same files.

## 8. Order of work

**Before any code:** a desk test of "back to route". I place points 100 to 200 m off the line near Topkapı, the Cistern and Tahtakale, and compare the nearest point with the real walking path. If it often lands behind a wall, that part changes before we build it.

Then three updates, each useful alone:
1. **The walk:** map, stops, check-off, skip, closed days, the Tuesday walk, the link, offline.
2. **Money and getting lost:** day total, currencies, back to route.
3. **Turkish help:** three cards and "Show the driver".

**Tests that must exist:** every weekday and Friday noon in İstanbul time with the phone set to another time zone; a skipped stop leaving the total and the line; an expired price not shown; no rate and no internet; weak location; broken saved progress; closing the walk restoring the map; Arabic right to left; a 360 px wide phone.

## 9. Not in this version

A second walk (Fener and Balat is the idea), museum pass calculator, taxi price verdict, "trending" places, restaurant prices, cruise plans, prayer timetables, Russian and Persian, recorded audio.

## 10. What I need from you

1. Your OK on this design, or what to change. That includes using the visitor entrances for Hagia Sophia and the Blue Mosque (section 7).
2. A version name.
3. Later, before update 3: a native Turkish speaker to read the phrases.

## 11. Update 2 as built (V6.4, 23 Dec 2026)

- **Back to the route** draws the real way on foot to the NEXT STOP, not to the nearest point of the line: the nearest point can lie behind a wall. It says after how many metres that way meets the route again. It uses the app's own `fetchFoot` (FOSSGIS OSRM).
- It explains what is sent and asks before the first use in each session, whatever the Online look-ups setting. Nothing is sent when the location is weaker than 60 m, the stop is more than 3 km away, or the visitor is already at the stop or on the route.
- **Day total** is `day-money.js`. It knows nothing about walks, so a Tourist mode screen can show it with other tickets.
- **Currencies:** none until the visitor picks one of 40. IRR and DZD are left out (official rate far from the real one). A rate older than 30 days is not shown.
- **Privacy notice** goes to version 4, so the app asks its question again.
- **Open:** the full FOSSGIS rules page was not read (bot check); the owner is asked for its text.
