/* İZBAN's two geometry gaps (fix-fragments.cjs, step 2): the OSM rail ways just north of Hilal (where the line leaves the
   Alsancak track for Halkapınar) and around Develi. Fetch to a FILE, izban-gaps-geom.json (not committed). First fetched
   2026-11-24 (osm_base 2026-11-24T01:29:51Z) from maps.mail.ru/osm/tools/overpass; overpass-api.de answered 502 that day. */
[out:json][timeout:60];
(
  way["railway"="rail"](38.4200,27.1440,38.4400,27.1720);
  way["railway"="rail"](38.1950,27.1590,38.2110,27.1760);
);
out body geom;
