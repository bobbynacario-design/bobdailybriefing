// radar/research-volume.js
//
// RESEARCH ONLY. Lives on the radar-volume-test branch and is never merged.
//
// Question (30 Nov 2026): the Radar's bars come from Alpaca's IEX feed, which
// carries only a few percent of US share trading. Would full-market (SIP)
// daily bars make the score rank better? Volume and accumulation are 40% of
// the score, and the IEX "close" is the last IEX trade, not the official one.
//
// Fetches the same equity history twice (feed=iex and feed=sip, end an hour
// ago so the free plan's 15-minute SIP limit does not apply), plus crypto once
// from CoinGecko (identical in every arm). Three arms are scored point-in-time
// on every past date with the shipped scoring.js:
//   iex    - what the Radar uses today
//   sip    - full-market bars (prices and volume)
//   hybrid - IEX prices with full-market volume (separates volume from prices)
// Every arm's outcomes are measured on the SAME full-market closes, from the
// next session's close to 10 and 20 sessions on, against each name's
// benchmark, on SPY's trading calendar. The real buildJournal also runs on the
// iex and sip arms. Prints aggregates only (the repo is public): no raw prices.
//
//   node radar/research-volume.js            (needs APCA_API_KEY_ID / _SECRET_KEY)
//   RESEARCH_FAKE=1 node radar/research-volume.js   (synthetic bars, pipeline check)

import { writeFileSync } from 'fs';
import { CONFIG } from './config.js';
import { scoreUniverse } from './scoring.js';
import { buildJournal } from './journal.js';
import { focusPicks } from './catalysts.js';
import { fetchRetry } from '../lib/http.js';

var FAKE = process.env.RESEARCH_FAKE === '1';
var KEY = process.env.APCA_API_KEY_ID || '';
var SECRET = process.env.APCA_API_SECRET_KEY || '';
var END = new Date(Date.now() - 60 * 60 * 1000).toISOString();
var HORIZONS = [10, 20];
var WINDOWS = [
  { id: 'all', from: '0000-00-00', to: '9999-99-99' },
  { id: 'chosenOn', from: '0000-00-00', to: '2025-10-30' },
  { id: 'checked', from: '2025-10-31', to: '2026-10-02' },
  { id: 'live', from: '2026-10-05', to: '9999-99-99' }
];
var SUBS = ['trend', 'volume', 'relStrength', 'accumulation', 'regime'];

// ── data ──

async function fetchEquity(symbols, feed) {
  var out = {};
  symbols.forEach(function (s) { out[s] = []; });
  var start = new Date(Date.now() - CONFIG.barsLookbackDays * 86400000).toISOString();
  var token = null, pages = 0;
  do {
    var url = 'https://data.alpaca.markets/v2/stocks/bars?symbols=' + encodeURIComponent(symbols.join(',')) +
      '&timeframe=1Day&adjustment=split&feed=' + feed + '&limit=10000&start=' + encodeURIComponent(start) +
      '&end=' + encodeURIComponent(END) + (token ? '&page_token=' + encodeURIComponent(token) : '');
    var res = await fetchRetry(url, { headers: { 'APCA-API-KEY-ID': KEY, 'APCA-API-SECRET-KEY': SECRET } }, 'Alpaca ' + feed);
    if (!res.ok) {
      var body = await res.text();
      throw new Error('Alpaca ' + feed + ' HTTP ' + res.status + ': ' + body.slice(0, 200));
    }
    var json = await res.json();
    Object.keys(json.bars || {}).forEach(function (sym) {
      json.bars[sym].forEach(function (b) {
        out[sym].push({ date: String(b.t).slice(0, 10), open: b.o, high: b.h, low: b.l, close: b.c, volume: b.v });
      });
    });
    token = json.next_page_token || null;
    pages++;
  } while (token);
  Object.keys(out).forEach(function (s) { out[s].sort(function (a, b) { return a.date < b.date ? -1 : 1; }); });
  console.log('Alpaca ' + feed + ': ' + pages + ' page(s)');
  return out;
}

async function fetchCrypto(ids) {
  var out = {};
  for (var sym of Object.keys(ids)) {
    var url = 'https://api.coingecko.com/api/v3/coins/' + ids[sym] + '/market_chart?vs_currency=usd&days=' +
      CONFIG.cryptoLookbackDays + '&interval=daily';
    var res = await fetchRetry(url, { headers: { accept: 'application/json' } }, 'CoinGecko ' + sym);
    if (!res.ok) throw new Error('CoinGecko ' + sym + ' HTTP ' + res.status);
    var json = await res.json(), vol = {}, seen = {}, bars = [];
    (json.total_volumes || []).forEach(function (v) { vol[new Date(v[0]).toISOString().slice(0, 10)] = v[1]; });
    (json.prices || []).forEach(function (p) {
      var d = new Date(p[0]).toISOString().slice(0, 10);
      if (seen[d]) return;
      seen[d] = true;
      bars.push({ date: d, open: p[1], high: p[1], low: p[1], close: p[1], volume: vol[d] || 0 });
    });
    out[sym] = bars;
    await new Promise(function (r) { setTimeout(r, 1500); });
  }
  return out;
}

// Synthetic bars for a pipeline check: a random walk per name, IEX volume a
// random 1.5-4% of full-market volume, IEX closes a few basis points off.
function fakeData(equity, crypto) {
  var seed = 7;
  function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
  function gauss() { return Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd()); }
  var days = [], d = new Date(Date.now() - CONFIG.barsLookbackDays * 86400000);
  while (d < new Date()) { if (d.getUTCDay() % 6) days.push(d.toISOString().slice(0, 10)); d = new Date(d.getTime() + 86400000); }
  var iex = {}, sip = {}, cr = {};
  equity.forEach(function (s) {
    var p = 50 + 100 * rnd(); iex[s] = []; sip[s] = [];
    days.forEach(function (day) {
      p *= 1 + 0.015 * gauss() + 0.0003;
      var v = 1e6 * Math.exp(0.4 * gauss()), hi = p * (1 + 0.01 * rnd()), lo = p * (1 - 0.01 * rnd());
      sip[s].push({ date: day, open: p, high: hi, low: lo, close: p, volume: v });
      var q = p * (1 + 0.0004 * gauss());
      iex[s].push({ date: day, open: q, high: Math.max(hi, q), low: Math.min(lo, q), close: q, volume: v * (0.015 + 0.025 * rnd()) });
    });
  });
  Object.keys(crypto).forEach(function (s) {
    var p = 100; cr[s] = [];
    var dd = new Date(Date.now() - CONFIG.cryptoLookbackDays * 86400000);
    while (dd < new Date()) { p *= 1 + 0.03 * gauss(); cr[s].push({ date: dd.toISOString().slice(0, 10), open: p, high: p, low: p, close: p, volume: 1e9 * Math.exp(0.3 * gauss()) }); dd = new Date(dd.getTime() + 86400000); }
  });
  return { iex: iex, sip: sip, crypto: cr };
}

// ── helpers ──

function avg(a) { return a.length ? a.reduce(function (s, v) { return s + v; }, 0) / a.length : null; }
function median(a) { if (!a.length) return null; var s = a.slice().sort(function (x, y) { return x - y; }), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }
function pct(a, q) { if (!a.length) return null; var s = a.slice().sort(function (x, y) { return x - y; }); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; }
function r(v, dp) { if (v == null || !isFinite(v)) return null; var m = Math.pow(10, dp == null ? 3 : dp); return Math.round(v * m) / m; }
function lastIdxOnOrBefore(bars, date) {
  var lo = 0, hi = bars.length - 1, ans = -1;
  while (lo <= hi) { var mid = (lo + hi) >> 1; if (bars[mid].date <= date) { ans = mid; lo = mid + 1; } else hi = mid - 1; }
  return ans;
}
function closeOnOrBefore(bars, date) { var i = lastIdxOnOrBefore(bars || [], date); return i < 0 ? null : bars[i].close; }
function ranks(a) {
  var s = a.map(function (v, i) { return [v, i]; }).sort(function (x, y) { return x[0] - y[0]; }), out = new Array(a.length), i = 0;
  while (i < s.length) { var j = i; while (j + 1 < s.length && s[j + 1][0] === s[i][0]) j++; for (var k = i; k <= j; k++) out[s[k][1]] = (i + j) / 2; i = j + 1; }
  return out;
}
function pearson(x, y) {
  var n = x.length, mx = avg(x), my = avg(y), a = 0, b = 0, c = 0;
  for (var i = 0; i < n; i++) { a += (x[i] - mx) * (y[i] - my); b += (x[i] - mx) * (x[i] - mx); c += (y[i] - my) * (y[i] - my); }
  return b > 0 && c > 0 ? a / Math.sqrt(b * c) : null;
}
function spearman(x, y) { return pearson(ranks(x), ranks(y)); }
function sliceTo(barsByAsset, date) {
  var out = {};
  Object.keys(barsByAsset).forEach(function (s) {
    var b = barsByAsset[s], i = lastIdxOnOrBefore(b, date);
    if (i >= 0) out[s] = b.slice(0, i + 1);
  });
  return out;
}

// IEX prices with full-market volume, matched by date (a day missing from
// the full-market feed keeps nothing rather than a mixed bar).
function hybridBars(iex, sip) {
  var out = {}, missed = 0;
  Object.keys(iex).forEach(function (s) {
    var vol = {};
    (sip[s] || []).forEach(function (b) { vol[b.date] = b.volume; });
    out[s] = iex[s].filter(function (b) { if (vol[b.date] == null) { missed++; return false; } return true; })
      .map(function (b) { return { date: b.date, open: b.open, high: b.high, low: b.low, close: b.close, volume: vol[b.date] }; });
  });
  return { bars: out, missed: missed };
}

// ── feed comparison (aggregates only) ──

function compareFeeds(iex, sip) {
  var share = [], closeBp = [], lowBp = [], perSym = {}, onlyIex = 0, onlySip = 0;
  Object.keys(sip).forEach(function (s) {
    var byDate = {};
    (iex[s] || []).forEach(function (b) { byDate[b.date] = b; });
    var mine = [], seen = {};
    sip[s].forEach(function (b) {
      seen[b.date] = true;
      var x = byDate[b.date];
      if (!x) { onlySip++; return; }
      if (b.volume > 0) { share.push(x.volume / b.volume); mine.push(x.volume / b.volume); }
      if (b.close > 0) closeBp.push(Math.abs(x.close / b.close - 1) * 10000);
      if (b.low > 0) lowBp.push(Math.abs(x.low / b.low - 1) * 10000);
    });
    (iex[s] || []).forEach(function (b) { if (!seen[b.date]) onlyIex++; });
    perSym[s] = r(median(mine) * 100, 2);
  });
  return {
    symbolDays: share.length,
    daysOnlyInIex: onlyIex,
    daysOnlyInSip: onlySip,
    iexVolumeSharePct: { median: r(median(share) * 100, 2), p10: r(pct(share, 0.1) * 100, 2), p90: r(pct(share, 0.9) * 100, 2) },
    iexVolumeSharePctBySymbol: perSym,
    closeGapBp: { median: r(median(closeBp), 1), p90: r(pct(closeBp, 0.9), 1), over25bpPct: r(100 * closeBp.filter(function (v) { return v > 25; }).length / closeBp.length, 1) },
    lowGapBp: { median: r(median(lowBp), 1), p90: r(pct(lowBp, 0.9), 1), over25bpPct: r(100 * lowBp.filter(function (v) { return v > 25; }).length / lowBp.length, 1) }
  };
}

// ── scoring every date, outcomes on the full-market closes ──

function scoreArm(name, bars, emit, truth, calendar) {
  var t0 = Date.now(), rows = [];
  var calIdx = {};
  calendar.forEach(function (d, i) { calIdx[d] = i; });
  emit.forEach(function (D) {
    var res = scoreUniverse(sliceTo(bars, D), CONFIG);
    var sigs = res.signals || [];
    var picks = focusPicks(sigs).taker.map(function (s) { return s.symbol; });
    var ci = calIdx[D];
    sigs.forEach(function (s) {
      if (!s.benchmark || s.symbol === s.benchmark) return;
      var out = {};
      HORIZONS.forEach(function (h) {
        var fillDate = calendar[ci + 1], exitDate = calendar[ci + 1 + h];
        if (!fillDate || !exitDate) return;
        var a0 = closeOnOrBefore(truth[s.symbol], fillDate), a1 = closeOnOrBefore(truth[s.symbol], exitDate);
        var b0 = closeOnOrBefore(truth[s.benchmark], fillDate), b1 = closeOnOrBefore(truth[s.benchmark], exitDate);
        if (!(a0 > 0 && a1 > 0 && b0 > 0 && b1 > 0)) return;
        out[h] = ((a1 / a0 - 1) - (b1 / b0 - 1)) * 100;
      });
      rows.push({
        date: D, symbol: s.symbol, theme: s.theme, score: s.score, status: s.status, early: s.early,
        sub: s.subScores, volRatio: s.volRatio, acc: s.accumulation, taker: picks.indexOf(s.symbol) >= 0, x: out
      });
    });
  });
  console.log(name + ': scored ' + emit.length + ' dates, ' + rows.length + ' signals in ' + Math.round((Date.now() - t0) / 1000) + 's');
  return rows;
}

function statsFor(rows, h, win) {
  var byDate = {};
  rows.forEach(function (x) {
    if (x.date < win.from || x.date > win.to || x.x[h] == null) return;
    (byDate[x.date] = byDate[x.date] || []).push(x);
  });
  var dates = Object.keys(byDate).sort();
  function icOf(get) {
    var ics = [];
    dates.forEach(function (d) {
      var g = byDate[d].filter(function (x) { var v = get(x); return v != null && isFinite(v); });
      if (g.length < 8) return;
      var c = spearman(g.map(get), g.map(function (x) { return x.x[h]; }));
      if (c != null) ics.push(c);
    });
    return { meanIC: r(avg(ics)), positiveDays: r(100 * ics.filter(function (v) { return v > 0; }).length / (ics.length || 1), 1), days: ics.length };
  }
  var ic = { score: icOf(function (x) { return x.score; }) };
  SUBS.forEach(function (k) { ic[k] = icOf(function (x) { return x.sub ? x.sub[k] : null; }); });
  var top5 = [], takerX = [], listX = [], conf = [], form = [], inval = [], early = [];
  dates.forEach(function (d) {
    var g = byDate[d], dayMean = avg(g.map(function (x) { return x.x[h]; }));
    var t = g.slice().sort(function (a, b) { return b.score - a.score; }).slice(0, 5);
    top5.push(avg(t.map(function (x) { return x.x[h]; })) - dayMean);
    g.forEach(function (x) {
      if (x.taker) takerX.push(x.x[h]);
      if (x.status !== 'invalidated') listX.push(x.x[h]);
      if (x.status === 'confirmed') conf.push(x.x[h]);
      else if (x.status === 'forming') form.push(x.x[h]);
      else inval.push(x.x[h]);
      if (x.early) early.push(x.x[h]);
    });
  });
  function grp(a) { return { n: a.length, mean: r(avg(a), 2), beatPct: r(100 * a.filter(function (v) { return v > 0; }).length / (a.length || 1), 1) }; }
  return {
    dates: dates.length, effectiveWindows: r(dates.length / h, 1), ic: ic,
    top5VsDay: r(avg(top5), 2), taker: grp(takerX), list: grp(listX),
    confirmed: grp(conf), forming: grp(form), invalidated: grp(inval), early: grp(early)
  };
}

// How differently two arms see the same dates.
function armDiff(a, b, from) {
  var key = {}, volA = [], volB = [], accA = [], accB = [], statusSame = 0, statusN = 0;
  b.forEach(function (x) { key[x.date + '|' + x.symbol] = x; });
  var takerA = {}, takerB = {};
  a.forEach(function (x) {
    if (x.date < from) return;
    var y = key[x.date + '|' + x.symbol];
    if (x.taker) (takerA[x.date] = takerA[x.date] || []).push(x.symbol);
    if (!y) return;
    if (x.volRatio != null && y.volRatio != null) { volA.push(x.volRatio); volB.push(y.volRatio); }
    if (x.acc != null && y.acc != null) { accA.push(x.acc); accB.push(y.acc); }
    statusN++; if (x.status === y.status) statusSame++;
  });
  b.forEach(function (x) { if (x.date >= from && x.taker) (takerB[x.date] = takerB[x.date] || []).push(x.symbol); });
  var dates = Object.keys(takerA).concat(Object.keys(takerB)).filter(function (d, i, all) { return all.indexOf(d) === i; });
  var differ = dates.filter(function (d) { return (takerA[d] || []).slice().sort().join() !== (takerB[d] || []).slice().sort().join(); }).length;
  return {
    volRatioCorr: r(spearman(volA, volB)), accumulationCorr: r(spearman(accA, accB)),
    statusSamePct: r(100 * statusSame / (statusN || 1), 1), takerDates: dates.length, takerDatesDiffer: differ
  };
}

function journalSummary(j) {
  var ic = j.informationCoefficient || {}, mc = (j.modelCheck && j.modelCheck.windows) || {};
  var w = {};
  Object.keys(mc).forEach(function (k) { w[k] = mc[k].current; });
  var bs = {};
  Object.keys(j.byStatus || {}).forEach(function (k) { var v = j.byStatus[k]; bs[k] = { n: v.n, avgExcessReturn: v.avgExcessReturn }; });
  return { asOf: j.asOf, meanIC: ic.meanIC, medianIC: ic.medianIC, positiveDayRate: ic.positiveDayRate, nDates: ic.nDates, modelCheck: w, byStatus: bs };
}

// ── main ──

async function main() {
  var t0 = Date.now();
  var equity = CONFIG.watchlist.map(function (w) { return w.symbol; }).filter(function (s) { return !CONFIG.coingeckoIds[s]; });
  var iex, sip, crypto;
  if (FAKE) {
    var f = fakeData(equity, CONFIG.coingeckoIds); iex = f.iex; sip = f.sip; crypto = f.crypto;
  } else {
    iex = await fetchEquity(equity, 'iex');
    try { sip = await fetchEquity(equity, 'sip'); }
    catch (e) { console.log('FULL-MARKET FEED REFUSED: ' + e.message); process.exitCode = 2; return; }
    crypto = await fetchCrypto(CONFIG.coingeckoIds);
  }
  console.log('bars iex: ' + equity.map(function (s) { return s + ':' + (iex[s] || []).length; }).join(' '));
  console.log('bars sip: ' + equity.map(function (s) { return s + ':' + (sip[s] || []).length; }).join(' '));

  var feeds = compareFeeds(iex, sip);
  console.log('\nFEEDS ' + JSON.stringify(feeds));

  var hy = hybridBars(iex, sip);
  var arms = {
    iex: Object.assign({}, iex, crypto),
    sip: Object.assign({}, sip, crypto),
    hybrid: Object.assign({}, hy.bars, crypto)
  };
  var truth = arms.sip;
  var calendar = sip.SPY.map(function (b) { return b.date; });
  var jc = CONFIG.journal;
  var start = Math.max(jc.minBarsToScore, calendar.length - 1 - jc.lookbackDays);
  var emit = calendar.slice(start);
  console.log('hybrid days dropped (no full-market bar): ' + hy.missed + ' | dates ' + emit[0] + '..' + emit[emit.length - 1] + ' (' + emit.length + ')');

  var rows = {};
  Object.keys(arms).forEach(function (k) { rows[k] = scoreArm(k, arms[k], emit, truth, calendar); });

  var results = {};
  Object.keys(rows).forEach(function (k) {
    results[k] = {};
    HORIZONS.forEach(function (h) {
      results[k][h] = {};
      WINDOWS.forEach(function (w) { results[k][h][w.id] = statsFor(rows[k], h, w); });
    });
  });
  var diff = {
    sipVsIex: { all: armDiff(rows.iex, rows.sip, '0000'), live: armDiff(rows.iex, rows.sip, '2026-10-05') },
    hybridVsIex: { all: armDiff(rows.iex, rows.hybrid, '0000'), live: armDiff(rows.iex, rows.hybrid, '2026-10-05') }
  };

  console.log('\nARM DIFFERENCES ' + JSON.stringify(diff));
  HORIZONS.forEach(function (h) {
    console.log('\n===== ' + h + ' sessions =====');
    WINDOWS.forEach(function (w) {
      console.log('-- ' + w.id);
      Object.keys(results).forEach(function (k) {
        var s = results[k][h][w.id];
        console.log('  ' + k.padEnd(7) + ' dates ' + s.dates + ' (~' + s.effectiveWindows + ' windows) | IC score ' + s.ic.score.meanIC +
          ' vol ' + s.ic.volume.meanIC + ' acc ' + s.ic.accumulation.meanIC + ' trend ' + s.ic.trend.meanIC + ' rs ' + s.ic.relStrength.meanIC +
          ' | top5-day ' + s.top5VsDay + ' | Taker ' + s.taker.beatPct + '% ' + s.taker.mean + ' (n' + s.taker.n + ') list ' + s.list.beatPct + '% ' + s.list.mean +
          ' | conf ' + s.confirmed.mean + ' form ' + s.forming.mean + ' inval ' + s.invalidated.mean + ' early ' + s.early.mean);
      });
    });
  });

  var journals = {};
  if (process.env.RESEARCH_SKIP_JOURNAL !== '1') {
    ['iex', 'sip'].forEach(function (k) {
      var t = Date.now();
      journals[k] = journalSummary(buildJournal(arms[k], CONFIG, CONFIG.journal));
      console.log('\nJOURNAL ' + k + ' (' + Math.round((Date.now() - t) / 1000) + 's) ' + JSON.stringify(journals[k]));
    });
  }

  writeFileSync(new URL('./research-volume.json', import.meta.url), JSON.stringify({
    generatedAt: new Date().toISOString(), fake: FAKE, end: END, emit: { from: emit[0], to: emit[emit.length - 1], n: emit.length },
    feeds: feeds, hybridMissed: hy.missed, diff: diff, results: results, journals: journals
  }, null, 1));
  console.log('\ndone in ' + Math.round((Date.now() - t0) / 1000) + 's');
}

main().catch(function (e) { console.error(e && e.stack || e); process.exitCode = 1; });
