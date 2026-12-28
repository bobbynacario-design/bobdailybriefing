// radar/refresh-radar.js
//
// Runner for the Daily Briefer Market Radar. This is the ONLY file that does
// I/O: it fetches daily bars (Alpaca for equities/ETFs, CoinGecko for crypto),
// hands them to the pure engine in scoring.js, and writes one Firestore doc per
// day plus a `radar-latest` pointer. scoring.js never sees any of this.
//
// Run locally on the Windows box:
//   cd radar
//   npm install
//   set APCA_API_KEY_ID=...        (or ALPACA_KEY_ID)
//   set APCA_API_SECRET_KEY=...    (or ALPACA_SECRET_KEY)
//   set ANTHROPIC_API_KEY=...      (optional — enables catalysts and focus reads)
//   node refresh-radar.js
//
// A run is a no-op if today's radar-<PHT date> doc already exists (so the 08:30
// catch-up trigger costs nothing when the 06:00 run succeeded). Pass --force
// (or RADAR_FORCE=1) to re-run and overwrite the day.
//
// Firestore auth (firebase-admin, Admin SDK — bypasses security rules):
//   place a service-account key at radar/serviceAccountKey.json (gitignored),
//   OR set GOOGLE_APPLICATION_CREDENTIALS to a key file path.
//
// To promote this to a scheduled Cloud Function later, wrap fetchAll() +
// scoreUniverse() + writeDoc() in an onSchedule handler. scoring.js is untouched.

import { readFileSync, existsSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { lookup as dnsLookup } from 'dns/promises';
import { initializeApp, cert, applicationDefault } from 'firebase-admin/app';
import { getFirestore, FieldPath } from 'firebase-admin/firestore';
import { CONFIG } from './config.js';
import { scoreUniverse } from './scoring.js';
import { buildJournal } from './journal.js';
import { safeThemeMoves } from './themes.js';
import { tagCatalysts, focusPicks, challengerPicks, usageForLedger, DEFAULT_MODEL as CATALYST_DEFAULT_MODEL } from './catalysts.js';
import { runForecastPanel } from './forecast.js';
import { stageForecastJournal, JOURNAL_DOC } from './forecast-journal.js';
import { RECORD_DOC as TAKER_RECORD_DOC, LIST_DOC, LIST_KEEP_DAYS, LIST_MAX_ENTRIES, CHALLENGER_DOC, WILDCARD_DOC, wildcardFromRun, measureWildcardRecord, picksFromRun, challengerFromRun, listFromRun, takerStats, pairedStats, measureTakerRecord } from './taker-record.js';
import { SPLITS_DOC, measureSplits, runsFrom } from './splits.js';
import { recordUsage } from '../lib/llm-usage.js';
import { recordRunHealth, makeStage } from '../lib/feed-health.js';
import { fetchRetry } from '../lib/http.js';
import { computeDrift, groupByUid } from '../lib/decision-drift.js';

var __dirname = dirname(fileURLToPath(import.meta.url));

// ── run banner ──
// refresh.log is append-only and used to have no timestamps, so a run that
// started 97 minutes late (Task Scheduler catch-up after a Modern-Standby
// resume) was indistinguishable from one that never happened. Every run now
// brackets itself with a stamped header/footer.

function nowStamp() {
  var d = new Date();
  var pht = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
  }).format(d).replace(', ', ' ');
  return pht + ' PHT (' + d.toISOString() + ')';
}

var RUN_STARTED = Date.now();
console.log('\n===== refresh-radar run started ' + nowStamp() + ' =====');

function runFooter(outcome) {
  console.log('===== refresh-radar ' + outcome + ' ' + nowStamp() +
    ' after ' + Math.round((Date.now() - RUN_STARTED) / 1000) + 's =====');
}

// Load radar/.env (gitignored) into process.env before any keys are read, so a
// single local file holds all secrets — no per-run env setup, Task-Scheduler-friendly.
// Format: KEY=value per line; # comments and blank lines ignored. Real env vars win.
(function loadDotEnv() {
  try {
    var p = join(__dirname, '.env');
    if (!existsSync(p)) return;
    readFileSync(p, 'utf8').split(/\r?\n/).forEach(function (line) {
      if (/^\s*(#|$)/.test(line)) return;
      var m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (!m) return;
      var val = m[2].replace(/^['"]|['"]$/g, '');
      if (process.env[m[1]] === undefined) process.env[m[1]] = val;
    });
    console.log('Loaded radar/.env');
  } catch (e) { console.warn('.env load failed:', e.message); }
})();

var PROJECT_ID = 'pokerhq-a67e4';
var COLL = 'briefings-bob';

var ALPACA_KEY = process.env.APCA_API_KEY_ID || process.env.ALPACA_KEY_ID || '';
var ALPACA_SECRET = process.env.APCA_API_SECRET_KEY || process.env.ALPACA_SECRET_KEY || '';

// Catalysts and the focus reads (display-only), on Claude: see catalysts.js.
// Optional: if no key is set, the run still completes and writes signals
// without catalysts, so the radar never depends on the news layer.
var ANTHROPIC_KEY = process.env.ANTHROPIC_API_KEY || '';
var CATALYST_MODEL = process.env.RADAR_CATALYST_MODEL || CATALYST_DEFAULT_MODEL;
var CATALYST_EFFORT = process.env.RADAR_CATALYST_EFFORT || 'medium';

// ── helpers ──

function isoDateOf(d) {
  return d.toISOString().slice(0, 10);
}

// Today's date in Philippine time (PHT, UTC+8), as YYYY-MM-DD — used as the doc id.
function phtDateKey() {
  var parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(new Date());
  return parts; // en-CA formats as YYYY-MM-DD
}

function daysAgoIso(n) {
  var d = new Date(Date.now() - n * 86400000);
  return d.toISOString();
}

// fetch with retry + backoff. This box's network intermittently resets
// connections (ECONNRESET), so a single transient failure should not abort
// the whole run — important for unattended Task Scheduler runs.
// Budget ~22s (1.5/3/6/12) so a brief mid-run drop is survivable; a cold link
// at startup is handled by waitForNetwork() below, not here.
// ── network preflight ──
// The scheduled run fires at 06:00, and on this Modern-Standby (S0) box it
// often starts seconds after a resume — before Wi-Fi has associated and DNS is
// up. fetchRetry's ladder is a mid-session safety net, far too short for that:
// runs died on the very first Alpaca call with four ENOTFOUNDs inside 15s
// (2026-07-04/05/09/11/25). Wait for real connectivity before touching any API.

var NET_WAIT_MS = Number(process.env.RADAR_NET_WAIT_MS || 300000); // 5 min
var NET_PROBE_HOST = process.env.RADAR_NET_PROBE_HOST || 'data.alpaca.markets';

async function waitForNetwork() {
  var started = Date.now();
  var deadline = started + NET_WAIT_MS;
  var attempt = 0;
  for (;;) {
    attempt++;
    try {
      await dnsLookup(NET_PROBE_HOST);
      // DNS can answer from cache while the link is still dead, so make one
      // real request too. Any HTTP status proves the path works.
      await fetch('https://' + NET_PROBE_HOST + '/', {
        method: 'HEAD', signal: AbortSignal.timeout(8000)
      });
      if (attempt > 1) {
        console.log('Network ready after ' + Math.round((Date.now() - started) / 1000) +
          's (' + attempt + ' probes).');
      }
      return;
    } catch (e) {
      // dns.lookup puts the code on .code; undici fetch nests it under .cause.
      var code = (e && e.cause && e.cause.code) || (e && e.code) || e.name || e.message;
      if (Date.now() >= deadline) {
        throw new Error('no network after ' + Math.round(NET_WAIT_MS / 1000) +
          's waiting on ' + NET_PROBE_HOST + ' (last: ' + code + ')');
      }
      if (attempt === 1) console.log('Waiting for network to come up (' + code + ')...');
      await new Promise(function (r) { setTimeout(r, 5000); });
    }
  }
}

// ── data: Alpaca daily bars for all equity/ETF symbols ──

async function fetchEquityBars(symbols) {
  if (!ALPACA_KEY || !ALPACA_SECRET) {
    throw new Error('Missing Alpaca credentials (APCA_API_KEY_ID / APCA_API_SECRET_KEY).');
  }
  var out = {};
  symbols.forEach(function (s) { out[s] = []; });
  var headers = {
    'APCA-API-KEY-ID': ALPACA_KEY,
    'APCA-API-SECRET-KEY': ALPACA_SECRET
  };
  // Bounded by config.barsLookbackDays — this is what caps how much history the
  // journal can ever measure, so it lives with the other knobs rather than here.
  // The page loop below already follows next_page_token, so a multi-year window
  // is fetched in full rather than truncated at one page.
  var start = daysAgoIso(CONFIG.barsLookbackDays || 400);
  var pageToken = null;
  do {
    var url = 'https://data.alpaca.markets/v2/stocks/bars'
      + '?symbols=' + encodeURIComponent(symbols.join(','))
      + '&timeframe=1Day&adjustment=split&feed=iex&limit=10000'
      + '&start=' + encodeURIComponent(start)
      + (pageToken ? '&page_token=' + encodeURIComponent(pageToken) : '');
    var res = await fetchRetry(url, { headers: headers }, 'Alpaca');
    if (!res.ok) {
      var body = await res.text();
      throw new Error('Alpaca ' + res.status + ': ' + body.slice(0, 300));
    }
    var json = await res.json();
    var bars = json.bars || {};
    Object.keys(bars).forEach(function (sym) {
      (bars[sym] || []).forEach(function (b) {
        out[sym].push({
          date: String(b.t).slice(0, 10),
          open: b.o, high: b.h, low: b.l, close: b.c, volume: b.v
        });
      });
    });
    pageToken = json.next_page_token || null;
  } while (pageToken);
  return out;
}

// ── data: CoinGecko daily close + volume for crypto ──
// Free tier (no key). market_chart gives prices + total_volumes but no OHLC, so
// high/low are set to the daily close (a proxy). This only affects the stop level
// and the close-below-stop check for crypto; trend/volume/relStrength are exact.

async function fetchCryptoBars(symbolToId) {
  var out = {};
  var syms = Object.keys(symbolToId);
  for (var i = 0; i < syms.length; i++) {
    var sym = syms[i];
    var id = symbolToId[sym];
    var url = 'https://api.coingecko.com/api/v3/coins/' + id
      + '/market_chart?vs_currency=usd&days=' + (CONFIG.cryptoLookbackDays || 365)
      + '&interval=daily';
    try {
      var res = await fetchRetry(url, { headers: { 'accept': 'application/json' } }, 'CoinGecko ' + sym);
      if (!res.ok) {
        var body = await res.text();
        throw new Error('CoinGecko ' + sym + ' ' + res.status + ': ' + body.slice(0, 200));
      }
      var json = await res.json();
      var prices = json.prices || [];
      var vols = json.total_volumes || [];
      var volByDay = {};
      vols.forEach(function (v) { volByDay[isoDateOf(new Date(v[0]))] = v[1]; });
      var bars = [];
      var seen = {};
      prices.forEach(function (p) {
        var day = isoDateOf(new Date(p[0]));
        if (seen[day]) return; // collapse to one bar per day
        seen[day] = true;
        var c = p[1];
        bars.push({ date: day, open: c, high: c, low: c, close: c, volume: volByDay[day] || 0 });
      });
      out[sym] = bars;
    } catch (e) {
      out[sym] = [];
      console.log('  ' + sym + ' crypto bars skipped: ' + (e.message || e));
    }
    // gentle pacing for the free tier
    if (i < syms.length - 1) await new Promise(function (r) { setTimeout(r, 1500); });
  }
  return out;
}

async function fetchAll() {
  var equitySymbols = CONFIG.watchlist
    .map(function (w) { return w.symbol; })
    .filter(function (s) { return !CONFIG.coingeckoIds[s]; });
  var cryptoIds = CONFIG.coingeckoIds;

  console.log('Fetching equity bars for ' + equitySymbols.length + ' symbols...');
  var equity = await fetchEquityBars(equitySymbols);
  console.log('Fetching crypto bars for ' + Object.keys(cryptoIds).length + ' coins...');
  var crypto = await fetchCryptoBars(cryptoIds);

  var barsByAsset = {};
  Object.keys(equity).forEach(function (s) { barsByAsset[s] = equity[s]; });
  Object.keys(crypto).forEach(function (s) { barsByAsset[s] = crypto[s]; });
  return barsByAsset;
}

// ── Firestore (Admin SDK) ──

var _db = null;

function initAdmin() {
  if (_db) return _db; // initializeApp throws if called twice
  var keyPath = join(__dirname, 'serviceAccountKey.json');
  if (existsSync(keyPath)) {
    var sa = JSON.parse(readFileSync(keyPath, 'utf8'));
    initializeApp({ credential: cert(sa), projectId: PROJECT_ID });
    console.log('firebase-admin: using radar/serviceAccountKey.json');
  } else {
    initializeApp({ credential: applicationDefault(), projectId: PROJECT_ID });
    console.log('firebase-admin: using application default credentials');
  }
  _db = getFirestore();
  return _db;
}

async function writeDoc(db, dateKey, doc, bars, forecasts) {
  // No `uid` field: the front end reads these under the rule that allows reads
  // of briefings-bob docs that carry no uid. Admin SDK writes bypass rules.
  // Theme per symbol for the compact forecast history; forecast entries carry
  // no theme of their own.
  var themes = Object.fromEntries(CONFIG.watchlist.map(function (a) { return [a.symbol, a.theme]; }));
  try { await db.runTransaction(async function (tx) {
    // Reads the journal and all forecast history, then stages their writes.
    var journal = await stageForecastJournal(tx, db.collection(COLL), forecasts, bars, new Date().toISOString(), themes);
    // The first stored forecast wins even if a local/forced refresh overlaps.
    doc.signals.forEach(function (s) {
      if (s.forecast && s.forecast.key && journal.entries[s.forecast.key]) s.forecast = journal.entries[s.forecast.key];
    });
    doc.forecastJournal = {stats:journal.stats,method:journal.method,horizon:journal.horizon};
    tx.set(db.collection(COLL).doc('radar-' + dateKey), doc);
    tx.set(db.collection(COLL).doc('radar-latest'), { value: dateKey });
  }); } catch (e) {
    console.warn('Forecast journal write failed; publishing Radar without untracked estimates:', e.message || e);
    doc.signals.forEach(function (s) { delete s.forecast; });
    doc.forecastRun.status = 'failed';doc.forecastRun.error = 'Forecast journal unavailable';
    delete doc.forecastJournal;
    var batch = db.batch();
    batch.set(db.collection(COLL).doc('radar-' + dateKey), doc);
    batch.set(db.collection(COLL).doc('radar-latest'), { value: dateKey });
    await batch.commit();
  }
}

// ── decision drift digest ──
// Reads Bob's open calls and writes, per owner, the ones whose setup no longer
// reads the way it did. The Admin SDK bypasses rules so it can see the
// uid-scoped journal — which means the OUTPUT must carry the owner's uid, or
// the briefings-bob read rule (`!('uid' in resource.data)`) would expose one
// user's positions to every signed-in account.
async function writeDecisionDrift(db, result, dateKey, splits) {
  var snap = await db.collection('journal-bob').get();
  var decisions = [];
  snap.forEach(function (d) {
    var v = d.data() || {};
    v.id = d.id;
    decisions.push(v);
  });

  var signalsBySymbol = {};
  (result.signals || []).forEach(function (s) {
    if (s && s.symbol) signalsBySymbol[String(s.symbol).toUpperCase()] = s;
  });

  var byUid = groupByUid(decisions);
  var uids = Object.keys(byUid);
  var totalFlagged = 0;
  for (var i = 0; i < uids.length; i++) {
    var uid = uids[i];
    var items = computeDrift(byUid[uid], signalsBySymbol, splits);
    totalFlagged += items.length;
    // Written even when empty, so the app can tell "checked, all clear" apart
    // from "never ran" — the same distinction feed-health draws.
    await db.collection(COLL).doc('radar-drift-' + uid).set({
      uid: uid,
      generatedAt: new Date().toISOString(),
      asOf: result.asOf,
      dateKey: dateKey,
      openTracked: byUid[uid].filter(function (d) {
        return (d.status || 'open') !== 'closed' && (d.action || 'watched') !== 'skipped';
      }).length,
      items: items
    });
  }
  console.log('decision drift: ' + totalFlagged + ' flagged across ' + uids.length +
    ' owner' + (uids.length === 1 ? '' : 's') + ' (' + decisions.length + ' journal entries scanned).');
}

// ── share splits ──
// The prices above are adjusted for splits on every run; a price stored on an
// earlier day is not. Finds the splits since, from the runs not yet compared
// (radar/splits.js), and returns the whole list.
async function writeSplits(db, barsByAsset, asOf, dateKey) {
  var ref = db.collection(COLL).doc(SPLITS_DOC);
  var snap = await ref.get(), prior = snap.exists ? snap.data() : null;
  var symbols = Object.keys(barsByAsset).filter(function (s) { return !CONFIG.coingeckoIds[s]; });
  var runs = await db.collection(COLL).where(FieldPath.documentId(), '>=', 'radar-' + runsFrom(prior))
    .where(FieldPath.documentId(), '<', 'radar-' + dateKey).get();
  var record = measureSplits(prior, runs.docs.map(function (d) { return { dateKey: d.id.slice(6), doc: d.data() }; }), barsByAsset, symbols, asOf, new Date().toISOString());
  await ref.set(record);
  console.log('share splits: ' + (record.splits.map(function (s) { return s.symbol + ' ' + s.label + ' after ' + s.lastAsOf; }).join(', ') || 'none') +
    ' (' + runs.size + ' stored runs compared)');
  record.unclear.forEach(function (u) { console.warn('  ' + u.symbol + ': stored prices are ' + u.step + ' times the adjusted ones after ' + u.lastAsOf + ', which is no split we know. Left as they are.'); });
  return record.splits;
}

// ── main ──

// Which step the run is on, so a failure reports where it died rather than just
// that it died. Read by the top-level catch.
var STAGE = makeStage('start');

async function main() {
  STAGE.set('network');
  await waitForNetwork();

  STAGE.set('init');
  var dateKey = phtDateKey();
  var db = initAdmin();

  // Idempotence guard. The 08:30 catch-up trigger exists only to cover a 06:00
  // run that never fired or died on a cold network; when 06:00 succeeded there
  // is no new data and no reason to pay for a second catalyst call.
  if (process.env.RADAR_FORCE === '1' || process.argv.includes('--force')) {
    console.log('--force: re-running and overwriting radar-' + dateKey + '.');
  } else {
    var existing = await db.collection(COLL).doc('radar-' + dateKey).get();
    if (existing.exists) {
      var prev = existing.data() || {};
      console.log('radar-' + dateKey + ' already written at ' +
        (prev.generatedAt || '?') + ' — nothing to do (--force to re-run).');
      // Still record the run: the app needs to know the 08:30 catch-up fired and
      // found the feed healthy, not that nothing happened at all.
      await recordRunHealth(db, 'radar', {
        status: 'skipped', asOf: prev.asOf || dateKey,
        durationMs: Date.now() - RUN_STARTED,
        message: 'already written at ' + (prev.generatedAt || '?')
      });
      return;
    }
  }

  STAGE.set('fetch-bars');
  var barsByAsset = await fetchAll();

  var counts = Object.keys(barsByAsset).map(function (s) {
    return s + ':' + (barsByAsset[s] ? barsByAsset[s].length : 0);
  });
  console.log('Bars loaded -> ' + counts.join('  '));

  STAGE.set('score');
  var result = scoreUniverse(barsByAsset, CONFIG);

  // Tag each signal with a sourced catalyst, and write the why / what-would-
  // break-it read on the cards shown first (display-only; score unchanged).
  STAGE.set('catalysts');
  if (!ANTHROPIC_KEY) {
    console.log('ANTHROPIC_API_KEY not set — skipping catalyst tagging (signals written without catalysts).');
  } else {
    console.log('Tagging catalysts via Claude (' + CATALYST_MODEL + ', effort ' + CATALYST_EFFORT +
      ', web search) for ' + result.signals.length + ' symbols...');
  }
  var catResult = await tagCatalysts({
    signals: result.signals, apiKey: ANTHROPIC_KEY, model: CATALYST_MODEL,
    effort: CATALYST_EFFORT, today: dateKey
  });
  var cs = catResult.stats || { tagged: 0, unsourced: 0, reads: 0, readsUnsourced: 0 };
  var cu = catResult.usage || {};
  if (catResult.error && ANTHROPIC_KEY) console.log('  Catalyst tagging failed (' + catResult.error + ') — signals written without catalysts.');
  console.log('Catalysts tagged: ' + cs.tagged + '/' + result.signals.length +
    (cs.unsourced ? ' (' + cs.unsourced + ' dropped: source not in its own searches)' : '') +
    ' · reads ' + cs.reads + '/' + catResult.focus.length +
    (cs.readsUnsourced ? ' (' + cs.readsUnsourced + ' dropped unsourced)' : '') +
    (catResult.usage ? ' · ' + cu.searches + ' searches, ' + cu.calls + ' turn(s), ' + catResult.seconds + 's' : '') +
    (catResult.served && catResult.served.some(function (m) { return m !== CATALYST_MODEL; })
      ? ' · served by ' + catResult.served.join(',') : ''));

  var picks = focusPicks(result.signals);
  STAGE.set('forecast-panel');
  var priorForecasts = null, forecastReadFailed = false;
  try {
    var forecastSnapshot = await db.collection(COLL).doc(JOURNAL_DOC).get();
    priorForecasts = forecastSnapshot.exists ? forecastSnapshot.data() : null;
  } catch (e) {
    forecastReadFailed = true;
    console.warn('Forecast journal unavailable; panel paused to avoid duplicate calls.');
  }
  var forecastResult = await runForecastPanel({signals:result.signals,bars:barsByAsset,prior:priorForecasts,
    apiKey:ANTHROPIC_KEY,paused:forecastReadFailed || process.env.RADAR_FORECAST_PAUSED === '1' || process.argv.includes('--no-forecast')});
  console.log('Radar forecasts: ' + forecastResult.run.status + ' / ' + forecastResult.run.estimated + '/' + forecastResult.run.selected.length +
    ' estimates' + (forecastResult.run.error ? ' / ' + forecastResult.run.error : ''));
  // Completed calls are billed even if a later write fails; no searches in this lane.
  for (var forecastUsage of forecastResult.run.usage) {
    await recordUsage(db,forecastUsage.model === forecastResult.run.draftModel ? 'radar-forecast-drafts' : 'radar-forecast-review',
      forecastUsage.model,usageForLedger(forecastUsage),dateKey,forecastUsage.calls);
  }
  var symbolsOf = function (list) { return list.map(function (s) { return s.symbol; }); };
  var doc = {
    generatedAt: new Date().toISOString(),
    asOf: result.asOf,
    regime: result.regime,
    // Benchmark closes (SPY/QQQ/BTC). The index symbols are not scored, so
    // without this the app can only express a decision's result as a raw
    // return, never as excess over the benchmark that signal was judged against.
    benchmarks: result.benchmarks,
    forecastRun: forecastResult.run,
    // How the catalyst step went, so the app can say why a day has none
    // (no key, a failed call) instead of showing a radar that looks quiet.
    catalystRun: {
      model: catResult.model, effort: catResult.effort, focus: catResult.focus,
      tagged: cs.tagged, unsourced: cs.unsourced, reads: cs.reads, readsUnsourced: cs.readsUnsourced,
      searches: cu.searches || 0, seconds: catResult.seconds,
      error: ANTHROPIC_KEY ? catResult.error : 'not configured'
    },
    // The names the Radar shows first, by the app's own rules, so Search and
    // Ask can say which are today's Taker and Wildcard picks.
    picks: { taker: symbolsOf(picks.taker), wildcard: symbolsOf(picks.wildcard) },
    // What the challenger rule would pick (catalysts.js challengerPicks):
    // recorded and scored beside the Taker picks, never shown as picks.
    challengerPicks: symbolsOf(challengerPicks(result.signals)),
    // Where money moved: each theme's names against SPY over a week and four
    // weeks (radar/themes.js). Display only; null when the bars can't give it.
    themes: safeThemeMoves(barsByAsset, CONFIG),
    signals: result.signals
  };

  console.log('Theme moves: ' + (doc.themes ? doc.themes.rows.map(function (r) { return r.theme + ' ' + (r.month > 0 ? '+' : '') + r.month; }).join(', ') + ' (4 weeks vs SPY)' : 'none'));
  console.log('\n===== briefings-bob/radar-' + dateKey + ' =====');
  console.log('  asOf=' + doc.asOf + ' signals=' + ((doc.signals || []).length) +
    ' generatedAt=' + doc.generatedAt);

  // V3: rebuild the calibration journal from the same bars (pure, deterministic
  // re-scoring). buildJournal returns the full doc body; we only stamp the
  // time/data fields (the I/O concerns) and write it.
  STAGE.set('journal');
  var journalBody = buildJournal(barsByAsset, CONFIG, CONFIG.journal);
  var journalDoc = Object.assign({
    generatedAt: new Date().toISOString(),
    asOf: result.asOf
  }, journalBody);

  console.log('\n===== radar-journal calibration (H=' + journalBody.journalConfig.horizonBars +
    ', ' + journalBody.journalConfig.entryMode + ', benchmark-excess) =====');
  ['confirmed', 'forming', 'invalidated'].forEach(function (st) {
    var g = journalBody.byStatus[st];
    console.log('  ' + st.padEnd(12) + ' n=' + String(g.n).padStart(4) +
      '  winRate=' + (g.winRate == null ? '—' : g.winRate + '%') +
      '  avgFwd=' + (g.avgForwardReturn == null ? '—' : g.avgForwardReturn + '%') +
      '  excessWin=' + (g.excessWinRate == null ? '—' : g.excessWinRate + '%') +
      '  avgExcess=' + (g.avgExcessReturn == null ? '—' : g.avgExcessReturn + '%') +
      '  amb=' + g.ambiguousN);
  });
  ['80-100', '60-79', '40-59', '0-39'].forEach(function (bk) {
    var g = journalBody.byScoreBucket[bk];
    console.log('  score ' + bk.padEnd(7) + ' n=' + String(g.n).padStart(4) +
      '  avgExcess=' + (g.avgExcessReturn == null ? '—' : g.avgExcessReturn + '%') +
      '  excessWin=' + (g.excessWinRate == null ? '—' : g.excessWinRate + '%'));
  });
  console.log('  counts: raw=' + journalBody.counts.raw + ' nonOverlapping=' + journalBody.counts.nonOverlapping +
    ' uniqueDates=' + journalBody.counts.uniqueDates + ' pending=' + journalBody.counts.pending +
    ' unfillable=' + journalBody.counts.unfillable +
    ' (belowStop ' + journalBody.counts.unfillableBelowStop +
    ', aboveTarget ' + journalBody.counts.unfillableAboveTarget + ')');
  var cov = journalBody.coverage;
  console.log('  coverage: ' + cov.firstDate + '..' + cov.lastDate +
    '  emitDates=' + cov.emitDates + ' (with outcomes ' + cov.datesWithOutcomes + ')' +
    '  effectiveWindows=' + cov.effectiveWindows +
    '  universe/date ' + cov.universePerDate.min + '-' + cov.universePerDate.max +
    ' (median ' + cov.universePerDate.median + ')' +
    '  warmup=' + cov.minBarsToScore + 'b, thin skipped=' + cov.thinAssetDatesSkipped);
  if (journalBody.counts.unfillable) {
    console.log('    unfillable by status: ' + Object.keys(journalBody.counts.unfillableByStatus)
      .map(function (k) { return k + '=' + journalBody.counts.unfillableByStatus[k]; }).join(' '));
  }
  journalBody.caveats.forEach(function (c) { console.log('  caveat: ' + c); });

  // Does the score RANK correctly day to day, and does the answer depend on the
  // tape? The bucket table above pools the whole window and cannot separate the
  // two; this is the diagnostic that can.
  var ic = journalBody.informationCoefficient;
  console.log('\n  --- ranking skill (information coefficient) ---');
  console.log('    meanIC=' + (ic.meanIC == null ? '—' : ic.meanIC) +
    '  median=' + (ic.medianIC == null ? '—' : ic.medianIC) +
    '  sd=' + (ic.stdIC == null ? '—' : ic.stdIC) +
    '  days+=' + (ic.positiveDayRate == null ? '—' : ic.positiveDayRate + '%') +
    '  nDates=' + ic.nDates);
  console.log('    t=' + (ic.tStat == null ? '—' : ic.tStat) +
    '  overlap-adj t=' + (ic.tStatOverlapAdj == null ? '—' : ic.tStatOverlapAdj) +
    '  (effective windows ' + (ic.effectiveNDates == null ? '—' : ic.effectiveNDates) + ')');
  console.log('    verdict: ' + ic.verdict);

  console.log('\n  --- selection control (does the result survive names nobody hand-picked?) ---');
  ['single', 'etf', 'crypto'].forEach(function (k) {
    var g = journalBody.bySelection[k] || {};
    console.log('    ' + k.padEnd(7) +
      ' n=' + String(g.n == null ? 0 : g.n).padStart(5) +
      '  syms=' + String((g.symbols || []).length).padStart(2) +
      '  avgExcess=' + (g.avgExcessReturn == null ? '—' : g.avgExcessReturn + '%') +
      '  meanIC=' + (g.meanIC == null ? '—' : g.meanIC) +
      '  days+=' + (g.positiveDayRate == null ? '—' : g.positiveDayRate + '%') +
      '  band spread=' + (g.spread == null ? '—' : (g.spread > 0 ? '+' : '') + g.spread + 'pp'));
  });
  console.log('  ' + journalBody.selectionControl.verdict);
  console.log('  ' + journalBody.selectionControl.partialNote);

  console.log('\n  --- by market regime ---');
  ['risk-on', 'mixed', 'risk-off'].forEach(function (r) {
    var g = journalBody.byRegime[r] || {};
    console.log('    ' + r.padEnd(9) +
      ' n=' + String(g.n == null ? 0 : g.n).padStart(4) +
      '  dates=' + String(g.dates == null ? 0 : g.dates).padStart(3) +
      '  avgExcess=' + (g.avgExcessReturn == null ? '—' : g.avgExcessReturn + '%') +
      '  meanIC=' + (g.meanIC == null ? '—' : g.meanIC) +
      '  band 80-100 vs 0-39 = ' + (g.spread == null ? '—' : (g.spread > 0 ? '+' : '') + g.spread + 'pp'));
  });
  console.log('  ' + journalBody.regimeCoverage.note);

  var wc = journalBody.weightCalibration;
  console.log('\n  --- weight calibration (holdout from ' + wc.holdoutFrom + ') ---');
  ['trend', 'volume', 'relStrength', 'accumulation', 'riskQuality', 'regime'].forEach(function (c) {
    var g = wc.components[c] || {};
    console.log('    ' + c.padEnd(12) +
      ' spreadFit=' + (g.spreadFit == null ? '—' : g.spreadFit + 'pp') +
      '  spreadHoldout=' + (g.spreadHoldout == null ? '—' : g.spreadHoldout + 'pp') +
      '  robust=' + (g.robust ? 'YES' : 'no') +
      '   w ' + wc.currentWeights[c] + ' -> ' + wc.suggestedWeights[c]);
  });
  console.log('  ' + wc.note);

  var mc = journalBody.modelCheck;
  if (mc) {
    console.log('\n  --- model check: ' + mc.current.label + ' vs ' + mc.previous.label + ' on the same signals ---');
    ['chosenOn', 'checked', 'live'].forEach(function (k) {
      var w = mc.windows[k];
      console.log('    ' + k.padEnd(9) + ' ' + (w.from || '—') + '..' + (w.to || '—') + '  days=' + w.current.days +
        '  top5 vs day ' + w.current.top5VsDay + ' (was ' + w.previous.top5VsDay + ')' +
        '  IC ' + w.current.meanIC + ' (was ' + w.previous.meanIC + ')');
    });
    console.log('  ' + mc.verdict);
  }
  var ez = journalBody.earlyZone;
  if (ez) {
    console.log('\n  --- early zone (forming, up-day volume >= ' + ez.threshold + 'x down-day) ---');
    ['all', 'live'].forEach(function (k) {
      var w = ez[k];
      if (!w) return;
      console.log('    ' + k.padEnd(5) + ' early n=' + w.early.n + ' excess ' + w.early.avgExcessReturn +
        ' | other forming n=' + w.otherForming.n + ' excess ' + w.otherForming.avgExcessReturn +
        ' | confirmed n=' + w.confirmed.n + ' excess ' + w.confirmed.avgExcessReturn);
    });
  }

  // The Taker picks' own record (radar/taker-record.js), scored from these
  // bars. Picks come from this run and the runs of the last 14 days, so one
  // run whose record write failed is not lost; with no record yet, from every
  // run since 1 Oct 2026. Best effort: without it Radar is written as before.
  // The list record (every name not Invalidated, on the same runs) rides
  // with it, so the card can compare the picks with the list they came from.
  STAGE.set('taker-record');
  var takerRecord = null, listRecord = null, challengerRecord = null, wildcardRecord = null;
  try {
    var recordSnaps = await Promise.all([TAKER_RECORD_DOC, LIST_DOC, CHALLENGER_DOC, WILDCARD_DOC].map(function (id) { return db.collection(COLL).doc(id).get(); }));
    var priorTaker = recordSnaps[0].exists ? recordSnaps[0].data() : null, priorList = recordSnaps[1].exists ? recordSnaps[1].data() : null;
    var priorChallenger = recordSnaps[2].exists ? recordSnaps[2].data() : null;
    var priorWildcard = recordSnaps[3].exists ? recordSnaps[3].data() : null;
    var takerFrom = priorTaker && priorList && priorWildcard ? new Date(Date.parse(dateKey + 'T00:00:00Z') - 14 * 86400000).toISOString().slice(0, 10) : '2026-10-01';
    // Ids between 'radar-<from>' and 'radar-<today>' are only the dated run docs:
    // 'radar-drift-…', 'radar-journal' and the rest sort after the digits.
    var pastRuns = await db.collection(COLL).where(FieldPath.documentId(), '>=', 'radar-' + takerFrom)
      .where(FieldPath.documentId(), '<', 'radar-' + dateKey).get();
    var takerAdds = [], listAdds = [], challengerAdds = [], wildcardAdds = {picks: [], peers: []};
    var addWildcard = function (d, day) {
      var w = wildcardFromRun(d, day);
      wildcardAdds.picks = wildcardAdds.picks.concat(w.picks);
      wildcardAdds.peers = wildcardAdds.peers.concat(w.peers);
    };
    // How often the two rules picked differently: on 16-27 Nov 2026 they would
    // have differed on one run in ten, and only those runs can tell them apart.
    var challengerRuns = priorChallenger && priorChallenger.runs ? Object.assign({}, priorChallenger.runs) : {};
    var noteRun = function (d, day) {
      if (!d || !Array.isArray(d.challengerPicks) || !d.picks || !Array.isArray(d.picks.taker)) return;
      challengerRuns[day] = d.challengerPicks.slice().sort().join(',') !== d.picks.taker.slice().sort().join(',');
    };
    pastRuns.forEach(function (snap) {
      takerAdds = takerAdds.concat(picksFromRun(snap.data(), snap.id.slice(6)));
      listAdds = listAdds.concat(listFromRun(snap.data(), snap.id.slice(6)));
      challengerAdds = challengerAdds.concat(challengerFromRun(snap.data(), snap.id.slice(6)));
      noteRun(snap.data(), snap.id.slice(6));
      addWildcard(snap.data(), snap.id.slice(6));
    });
    noteRun(doc, dateKey);
    addWildcard(doc, dateKey);
    takerAdds = takerAdds.concat(picksFromRun(doc, dateKey));
    listAdds = listAdds.concat(listFromRun(doc, dateKey));
    challengerAdds = challengerAdds.concat(challengerFromRun(doc, dateKey));
    var recordNow = new Date().toISOString();
    takerRecord = measureTakerRecord(priorTaker, takerAdds, barsByAsset, recordNow);
    doc.takerRecord = takerRecord.stats;
    listRecord = measureTakerRecord(priorList, listAdds, barsByAsset, recordNow, {keepDays: LIST_KEEP_DAYS, maxEntries: LIST_MAX_ENTRIES,
      method: 'Every Radar name that was not Invalidated, on each run that made Taker picks, scored as the picks are: from the first completed close after the run day to ten matched sessions later, against its benchmark. No trading costs. Runs older than a year drop out, and at most 3,000 names are kept.'});
    var ls = listRecord.stats;
    doc.listRecord = {picks: ls.picks, resolved: ls.resolved, pending: ls.pending, beat: ls.beat, meanExcessReturn: ls.meanExcessReturn, medianExcessReturn: ls.medianExcessReturn, effectiveSample: ls.effectiveSample, calendarWindows: ls.calendarWindows, since: ls.since};
    var ts = takerRecord.stats;
    console.log('Taker record: ' + ts.picks + ' picks, ' + ts.resolved + ' scored, ' + ts.beat + ' beat their benchmark' +
      (ts.meanExcessReturn == null ? '' : ', mean ' + ts.meanExcessReturn + ' pts') + ', ' + ts.pending + ' pending');
    console.log('List record: ' + ls.picks + ' names, ' + ls.resolved + ' scored, ' + ls.beat + ' beat' + (ls.meanExcessReturn == null ? '' : ', mean ' + ls.meanExcessReturn + ' pts'));
    // The challenger, forward only, against the Taker picks on the same runs.
    challengerRecord = measureTakerRecord(priorChallenger, challengerAdds, barsByAsset, recordNow, {
      method: 'What the challenger rule (no name more than 5% above its 20-day average, one per theme) would have picked on each run from 30 Nov 2026, scored as the Taker picks are. Never shown as picks.'});
    var cs2 = challengerRecord.stats, compact = function (s) {
      return {picks: s.picks, resolved: s.resolved, pending: s.pending, beat: s.beat, meanExcessReturn: s.meanExcessReturn, medianExcessReturn: s.medianExcessReturn, effectiveSample: s.effectiveSample, calendarWindows: s.calendarWindows, since: s.since};
    };
    var sameRuns = Object.values(takerRecord.entries).filter(function (e) { return cs2.since && e.dateKey >= cs2.since; });
    challengerRecord.runs = challengerRuns;
    var runDays = Object.keys(challengerRuns);
    doc.challengerRecord = {rule: 'No name more than 5% above its 20-day average; at most one per theme', since: cs2.since,
      challenger: compact(cs2), taker: compact(takerStats(sameRuns)),
      paired: pairedStats(Object.values(challengerRecord.entries), sameRuns, challengerRuns),
      runs: {total: runDays.length, differ: runDays.filter(function (k) { return challengerRuns[k]; }).length}};
    console.log('Challenger record: ' + cs2.picks + ' picks since ' + cs2.since + ', ' + cs2.resolved + ' scored, ' + cs2.beat + ' beat; ' + doc.challengerRecord.paired.runs + ' scored runs where the rules differed, over ' + doc.challengerRecord.paired.calendarWindows + ' separate periods');
    // The Wildcard box, against the other forming names on the same days.
    wildcardRecord = measureWildcardRecord(priorWildcard, wildcardAdds, barsByAsset, recordNow);
    doc.wildcardRecord = wildcardRecord.stats;
    var ws = wildcardRecord.stats;
    console.log('Wildcard record: ' + ws.picks + ' picks, ' + ws.resolved + ' scored, ' + ws.beat + ' beat' + (ws.meanExcessReturn == null ? '' : ', mean ' + ws.meanExcessReturn + ' pts') +
      (ws.sameDay.days ? '; same days ' + ws.sameDay.picksMean + ' vs ' + ws.sameDay.peersMean + ' for other forming names, ahead on ' + ws.sameDay.ahead + ' of ' + ws.sameDay.days : ''));
  } catch (e) {
    console.warn('Taker record unavailable; Radar written without it:', e.message || e);
  }

  STAGE.set('write');
  await writeDoc(db, dateKey, doc, barsByAsset, forecastResult.entries);
  await db.collection(COLL).doc('radar-journal').set(journalDoc);
  if (takerRecord) {
    try { await db.collection(COLL).doc(TAKER_RECORD_DOC).set(takerRecord); } catch (e) { console.warn('Taker record not saved (the next run re-reads these picks):', e.message || e); }
  }
  if (listRecord) {
    try { await db.collection(COLL).doc(LIST_DOC).set(listRecord); } catch (e) { console.warn('List record not saved (the next run re-reads these runs):', e.message || e); }
  }
  if (challengerRecord) {
    try { await db.collection(COLL).doc(CHALLENGER_DOC).set(challengerRecord); } catch (e) { console.warn('Challenger record not saved (the next run re-reads these runs):', e.message || e); }
  }
  if (wildcardRecord) {
    try { await db.collection(COLL).doc(WILDCARD_DOC).set(wildcardRecord); } catch (e) { console.warn('Wildcard record not saved (the next run re-reads these runs):', e.message || e); }
  }
  console.log('\nWrote briefings-bob/radar-' + dateKey + ', radar-latest = ' + dateKey + ', radar-journal' + (takerRecord ? ', ' + TAKER_RECORD_DOC : '') + (listRecord ? ' and ' + LIST_DOC : '') + '.');

  // The radar itself is now safely written — record health before the optional
  // PH leg so a PH failure can never mask a good radar run.
  await recordRunHealth(db, 'radar', {
    status: 'ok', asOf: result.asOf, durationMs: Date.now() - RUN_STARTED
  });

  // Record the catalyst call's cost to the shared LLM ledger (no-throw): tokens
  // under the model, and the web searches (billed per search, not per token)
  // as their own line so the Help tab can price them.
  if (catResult.usage) {
    await recordUsage(db, 'radar-catalyst', CATALYST_MODEL, usageForLedger(catResult.usage), dateKey, catResult.usage.calls);
    if (catResult.usage.searches) {
      await recordUsage(db, 'radar-search', 'web-search', null, dateKey, catResult.usage.searches, { perDay: false });
    }
  }

  // Decision drift digest (non-fatal — never blocks or invalidates the radar).
  STAGE.set('share-splits');
  var splits = [];
  try {
    splits = await writeSplits(db, barsByAsset, result.asOf, dateKey);
  } catch (e) {
    console.log('share splits skipped (the next run compares these runs again): ' + (e.message || e));
  }
  STAGE.set('drift');
  try {
    await writeDecisionDrift(db, result, dateKey, splits);
  } catch (e) {
    console.log('decision drift skipped: ' + (e.message || e));
  }
  // The PSE snapshot (radar-ph) is no longer built here: radar/refresh-ph.js
  // writes it after the PSE close (GitHub feed "pse", 16:30 PHT weekdays).
}

main().then(function () {
  runFooter('OK');
  process.exit(0);
}).catch(async function (e) {
  console.error('\nrefresh-radar failed:', e.message || e);
  // Record the failure and WHERE it died, so the app shows a cause instead of
  // silent staleness. _db is null when the run never got past waitForNetwork —
  // nothing to write with, and the app infers "never ran" from a stale
  // lastRunAt, which is the correct reading anyway.
  if (_db) {
    await recordRunHealth(_db, 'radar', {
      status: 'failed', stage: STAGE.get(),
      durationMs: Date.now() - RUN_STARTED, message: e.message || String(e)
    });
  }
  runFooter('FAILED');
  process.exit(1);
});
