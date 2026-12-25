# V6.7: the bazaars walk

**Why:** step 2 of the approved Tourist mode design (24 Dec 2026): Grand Bazaar, Süleymaniye, Spice Bazaar. The owner asked for it as V6.7 on 25 Dec 2026.

## The walk
Grand Bazaar (Nuruosmaniye Gate), Book Bazaar, Süleymaniye Mosque, Rüstem Paşa Mosque, Spice Bazaar: 2.3 km. The Book Bazaar and Rüstem Paşa Mosque are not in the design; both lie on the way and have an official page.
- **Sunday and religious holidays:** the Grand Bazaar is closed. The walk offers a second route that starts at the Book Bazaar (2.0 km). Its lines never cross the bazaar, whichever stop is skipped (`via` in `walks.json`).
- **Friday:** the warning no longer names two Old City mosques; it says "the mosques on this walk".
- **Not known, so not shown:** hours of the Book Bazaar (its text says so) and visiting hours of both mosques.
- Rüstem Paşa Mosque: the district governor writes 1560, İBB's heritage site 1561. The text says "around 1560".
- Pages read on 25 Dec 2026; hours are hidden from 26 Mar 2027 if nobody reads them again.

## A stop on two walks
The Grand Bazaar and the Spice Bazaar are also on the Old City walk. Their words and hours stay there; here the stop is written as `"baz": "old-city"`, and `walk.js` fills it in when it loads.
- Not chosen: a second copy (hours would be corrected in one place and stay wrong in the other).
- "Walk here" opens the open walk if the stop is on it, else the first walk that usually goes there. So the Grand Bazaar opens this walk (the Old City walk goes there on Tuesdays only), and the Spice Bazaar the Old City walk.
- Ticks belong to a walk, not to a stop.

Link: `?walk=bazaars`.

## Later
Turkish cards, mosque visiting times, boats, Fener and Balat, Üsküdar. Hours again before 25 March 2027.
