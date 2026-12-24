# cheerio-select 2.1.0, with three changes

cheerio 1.2.0 finds elements through this small library (by Felix Boehm,
BSD-2-Clause, see LICENSE). The published copy only works with domutils 3,
which can be made very slow by a deliberately malformed page (GHSA-42h4-gpjh-8xhf
and GHSA-67qx-9g9r-35qr, fixed in domutils 4.1). cheerio has no release on the
fixed version yet, so this copy lets it run there.

`index.js`, `helpers.js` and `positionals.js` are the published ES module files.
Only `index.js` differs, at the three places marked "Daybook change".

**Remove this folder** once cheerio ships with domutils 4.1 or later: delete it,
take `cheerio-select` out of `dependencies` in `flights/package.json`, drop every
override except `parse5`, and run `npm --prefix flights install`.
