# V6.6: the Beyoğlu and Galata walk, and a smaller page

**Why:** the owner approved walks "in different areas as well" (23 Dec 2026) and asked for this one as V6.6 (25 Dec 2026). The start page was 120 bytes under its limit, so room had to come first.

## A smaller page
Long comments ship as their first line only (`slim-comments.cjs`, used by `build.cjs`); `src/` keeps everything. The page went from 1,782 KB to about 1,596 KB. The code is the same: the JavaScript tokens before and after were compared and are identical, and `slim.test.cjs` checks that everything shortened is a comment. The size bar went up with it (`wave0.test.cjs`).
Not chosen: a minifier (a new dependency, and an unreadable page), moving more code to lazy files (more risk for the same gain).

## The walk
Taksim, İstiklal (with Çiçek Pasajı), St Anthony's Church, Galata Mevlevi Lodge, Galata Tower, Camondo Stairs, Galata Bridge: 2.5 km, all downhill. The approved design named Taksim, İstiklal, the tower and the bridge; the other three lie on the way.
- Words, prices and hours are in `walks.json` only; `tourist.json` and `attractions.json` point at them.
- Read on 25 Dec 2026, hidden from 26 Mar 2027 if nobody reads them again.
- The church lists Sunday 09:00-19:30 and weekdays 08:00-19:30, and nothing for Saturday: the app shows the hours of the day (`hours.days`), none on Saturday, and says so in the text.
- The Mevlevi Lodge is closed on Monday (its own page; an old directive says Tuesday).
- Nobody knows the exact year or the architect of the Camondo Stairs (visit.istanbul): the text says "around 1880" and that the architect is unknown.
- The way from the lodge to the tower goes down Galip Dede Street (`via` in `walks.json`); the shortest one used a private road.

## Two walks in one app
A stop's name is used once in the file, so "Walk here" finds its walk by the stop. Progress is kept per walk in `irn_tourwalk` (the last one, the others under `more`; an old record is still read). Euro tickets are in the day total. If Tourist mode comes back while a walk is open (a link, or the mode left on), the walk stays open in it; before V6.6 the mode closed it. The Walks row in Layers opens the list in Tourist mode. Links: `?walk=old-city`, `?walk=beyoglu`.

## Later
The bazaars walk, Turkish cards, mosque times. Prices and hours again in January and before 23 March 2027.
