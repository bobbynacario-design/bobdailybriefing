// radar/themes.js
//
// Where money moved (1 Dec 2026). The 30 Nov check found that about half of a
// Radar name's ten-session result is simply which sector moved (a name's
// result correlated 0.74 with its theme-mates' on the same run), and the score
// cannot see that: it reads each name's own bars. So each run also records,
// for every theme, how its names did against one yardstick, the S&P 500 (SPY),
// over the last week (5 sessions) and four weeks (20), plus the four-week
// figure as it stood a week earlier, so the app can say which themes are
// gaining or fading. Display only: it never feeds the score, the status or
// the picks, and it shows past moves, not where money goes next.
//
// PURE: no I/O. Every theme is the plain average of its names (equal weight);
// a name counts only where it has a close within a few days of each date.

var YARDSTICK = 'SPY';
var WEEK = 5;
var MONTH = 20;
var MAX_GAP_DAYS = 4;

function lastIdxOnOrBefore(bars, date) {
  var lo = 0, hi = bars.length - 1, ans = -1;
  while (lo <= hi) {
    var mid = (lo + hi) >> 1;
    if (bars[mid].date <= date) { ans = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return ans;
}

function dayGap(a, b) {
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
}

// The close on or just before a date; null when the name has no bar within
// MAX_GAP_DAYS of it (stale or missing data, or not yet listed).
function closeNear(bars, date) {
  if (!Array.isArray(bars) || !bars.length) return null;
  var i = lastIdxOnOrBefore(bars, date);
  if (i < 0) return null;
  var b = bars[i];
  if (!(b.close > 0) || dayGap(b.date, date) > MAX_GAP_DAYS) return null;
  return b.close;
}

// Percentage points a name gained over the yardstick between two dates.
function excessBetween(bars, yard, from, to) {
  var a0 = closeNear(bars, from), a1 = closeNear(bars, to);
  var y0 = closeNear(yard, from), y1 = closeNear(yard, to);
  if (a0 == null || a1 == null || y0 == null || y1 == null) return null;
  return ((a1 / a0 - 1) - (y1 / y0 - 1)) * 100;
}

function round1(v) { return v == null || !isFinite(v) ? null : Math.round(v * 10) / 10; }
function mean(a) { return a.length ? a.reduce(function (s, v) { return s + v; }, 0) / a.length : null; }

function themeMoves(barsByAsset, config) {
  var yard = barsByAsset && barsByAsset[YARDSTICK];
  if (!Array.isArray(yard) || yard.length < MONTH + WEEK + 1) return null;
  var cal = yard.map(function (b) { return b.date; });
  var last = cal.length - 1;
  var at = { now: cal[last], week: cal[last - WEEK], month: cal[last - MONTH], monthWeekAgo: cal[last - WEEK - MONTH] };
  var index = {};
  (config.indexSymbols || []).forEach(function (s) { index[s] = true; });

  var byTheme = {}, order = [];
  (config.watchlist || []).forEach(function (item) {
    if (!item || !item.symbol || !item.theme || index[item.symbol] || item.symbol === YARDSTICK) return;
    if (!byTheme[item.theme]) { byTheme[item.theme] = { week: [], month: [], monthWeekAgo: [], names: [] }; order.push(item.theme); }
    var g = byTheme[item.theme], bars = barsByAsset[item.symbol];
    var week = excessBetween(bars, yard, at.week, at.now);
    var month = excessBetween(bars, yard, at.month, at.now);
    var before = excessBetween(bars, yard, at.monthWeekAgo, at.week);
    if (week != null) g.week.push(week);
    if (month != null) { g.month.push(month); g.names.push(item.symbol); }
    if (before != null) g.monthWeekAgo.push(before);
  });

  var rows = order.map(function (theme) {
    var g = byTheme[theme];
    return { theme: theme, names: g.names, week: round1(mean(g.week)), month: round1(mean(g.month)), monthWeekAgo: round1(mean(g.monthWeekAgo)) };
  }).filter(function (r) { return r.month != null; });
  rows.sort(function (a, b) { return b.month - a.month; });
  if (!rows.length) return null;
  return {
    yardstick: YARDSTICK, asOf: at.now, sessions: { week: WEEK, month: MONTH },
    weekAgo: at.week, rows: rows
  };
}

// Never costs the run its Radar doc: any failure means no strip that day.
function safeThemeMoves(barsByAsset, config) {
  try { return themeMoves(barsByAsset, config); }
  catch (e) { console.warn('Theme moves skipped: ' + (e && e.message || e)); return null; }
}

export { themeMoves, safeThemeMoves, excessBetween, closeNear, YARDSTICK, WEEK, MONTH, MAX_GAP_DAYS };
