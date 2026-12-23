// radar/pse-watch.js
//
// PSE watchlists: briefings-bob/pse-watch-<uid>, one per person. The app writes
// `items` ({SYMBOL: {addedAt, target}}, target = an optional buy-below price);
// this job, after the close, adds for each list:
//   rows       the stocks it watches that are NOT among the 30 PSEi stocks
//              (those already sit on radar-ph), fetched from PSE Edge
//   missing    codes PSE Edge does not know
//   alerts     watchAlerts() for the session (ph-metrics.js), then the
//              event alerts (pse-events.js: last day to buy before an
//              ex-date, new filings), read by the morning push
//   alertsAsOf the session the alerts are for
//   news       its stocks' filings worth reading, last 14 days
// A row also gets `quarter` (pse-research.js buildQuarter) when the job passes
// a reader for it; the 30's are on the shared pse-research doc. `opts.extras`
// adds last year's dividend and a REIT's payout (pse-dividends.js).
// It writes with update(), which replaces those fields whole and leaves the
// person's `items` and `uid` alone.
//
// The repo is public and so are its Actions logs: log counts only, never a
// watched code, a target price or an alert's text.

import { stockMetrics, watchAlerts, finishedBars } from './ph-metrics.js';
import { fetchEdgeStock } from './pse-edge.js';
import { dividendStats, newsFor, watchEventAlerts, addSessions } from './pse-events.js';

// PSE Edge stamps filings in Manila time; rowsAt is UTC.
function manila(iso) { return new Date(Date.parse(iso) + 8 * 3600000).toISOString().slice(0, 16); }
function isoMinusDays(iso, n) { return new Date(Date.parse(iso + 'T00:00:00Z') - n * 86400000).toISOString().slice(0, 10); }

var SYMBOL = /^[A-Z0-9]{1,8}$/;
var MAX_ITEMS = 30;

// The codes a list watches: valid PSE-style codes only, at most 30.
function watchSymbols(doc) {
  return Object.keys((doc && doc.items) || {}).filter(function (s) { return SYMBOL.test(s); }).sort().slice(0, MAX_ITEMS);
}

async function refreshWatchlists(db, coll, ph, today, opts) {
  opts = opts || {};
  var fetchStock = opts.fetchStock || fetchEdgeStock;
  var events = opts.events || null;   // fetchEvents() output, when it came back
  var phtTime=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Manila',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date());
  var minutes=opts.minutesNow==null ? Number(phtTime.slice(0,2))%24*60+Number(phtTime.slice(3,5)) : opts.minutesNow;
  var snap = await db.collection(coll).where('kind', '==', 'pse-watch').get();
  var docs = snap.docs.filter(function (d) { return d.data() && d.data().uid; });
  var board = {};
  (ph.board || []).forEach(function (s) { board[s.symbol] = s; });

  // Every code any list watches that the board doesn't carry, fetched once.
  var known = {}, extra = {};
  docs.forEach(function (d) {
    var data = d.data();
    Object.keys(data.rows || {}).forEach(function (k) { known[k] = data.rows[k]; });
    watchSymbols(data).forEach(function (s) { if (!board[s]) extra[s] = true; });
  });
  var fetched = {}, missing = {};
  var codes = Object.keys(extra).sort();
  for (var i = 0; i < codes.length; i++) {
    var sym = codes[i];
    try {
      var got = await fetchStock(sym, known[sym], today, 400);
      var m = stockMetrics(finishedBars(got.bars,today,minutes));
      if (!m) throw new Error('no daily bars');
      fetched[sym] = Object.assign({ symbol: sym, name: got.name, cmpyId: got.cmpyId, securityId: got.securityId, marketCap: got.page.marketCap }, m,
        events && events.dividends ? dividendStats(events.dividends, got.cmpyId, m.asOf, m.close,events.dividendCoverage) : {});
      if (opts.extras) Object.assign(fetched[sym], opts.extras(fetched[sym]));
      if (opts.quarter) {
        var quarter = await opts.quarter({ symbol: sym, name: got.name, cmpyId: got.cmpyId }, known[sym] && known[sym].quarter);
        if (quarter) fetched[sym].quarter = quarter;
      }
    } catch (e) {
      missing[sym] = e.message || String(e);
    }
  }

  var asOf = ph.breadth && ph.breadth.asOf;
  var summary = { lists: docs.length, extra: codes.length, fetched: Object.keys(fetched).length, missing: Object.keys(missing).length, alerts: 0 };
  for (var j = 0; j < docs.length; j++) {
    var data = docs[j].data(), syms = watchSymbols(data);
    var rows = {}, gone = [];
    syms.forEach(function (s) {
      if (board[s]) return;
      if (fetched[s]) rows[s] = fetched[s]; else gone.push(s);
    });
    var items = {};
    syms.forEach(function (s) { items[s] = data.items[s] || {}; });
    var all = Object.assign({}, board, rows);
    var alerts = watchAlerts(items, all, asOf);
    var update = { rows: rows, missing: gone, alertsAsOf: asOf || null, rowsAt: new Date().toISOString(),
      alertsCalendarVerified: !!(events && addSessions(asOf,2,events.calendar)) };
    if (events && asOf) {
      // News since this list was last refreshed (the first time: since the
      // afternoon before this session).
      var since = data.rowsAt ? manila(data.rowsAt) : isoMinusDays(asOf, 1) + 'T16:00';
      alerts = alerts.concat(watchEventAlerts(items, all, events, asOf, since));
      if (events.filings) {
        var ids = syms.map(function (s) { return all[s] && all[s].cmpyId; }).filter(Boolean);
        var bySym = {};
        syms.forEach(function (s) { if (all[s] && all[s].cmpyId) bySym[all[s].cmpyId] = s; });
        update.news = newsFor(events.filings, ids, isoMinusDays(asOf, 14) + 'T23:59', 20)
          .map(function (n) { return Object.assign({ symbol: bySym[n.cmpyId] || null }, n); });
      }
    }
    update.alerts = alerts;
    summary.alerts += alerts.length;
    if (opts.dryRun && opts.verbose) console.log('  [local] ' + syms.length + ' stocks: ' + (alerts.map(function (a) { return a.text; }).join('; ') || 'no alerts'));
    if (!opts.dryRun) await docs[j].ref.update(update);
  }
  return summary;
}

export { refreshWatchlists, watchSymbols };
