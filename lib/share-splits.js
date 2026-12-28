(function(root) {
  'use strict';
  // Share splits (28 Dec 2026). Radar fetches its price history adjusted for
  // splits on every run, but a price stored on an earlier day is never touched
  // again: a call logged from Radar, and each day's stored run, keep the price
  // as it was. SOXX split 3-for-1 from 5 Nov 2026, so a call logged at 588.61
  // read as 76% down when the fund had fallen 28%.
  //
  // How a split is found: a stored close is divided by the adjusted close for
  // the SAME day. That is 1 for every share that has not split since, whatever
  // its price did, so a crash can never be read as a split. The two sides come
  // from the same provider, so the answer is the split itself (3.00 for SOXX).
  //
  // Pure: radar/splits.js does the reading, the Decisions page and
  // lib/decision-drift.js do the adjusting.
  var DOC = 'radar-splits';
  var MIN_STEP = 1.2, TOLERANCE = 0.03;
  var RATIOS = [5 / 4, 4 / 3, 3 / 2, 2, 5 / 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 15, 20, 25, 30, 40, 50];

  function num(v) { var n = v == null || v === '' ? NaN : Number(v); return isFinite(n) && n > 0 ? n : null; }
  function isDay(v) { return /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')); }
  // How far apart two prices are, as a proportion either way.
  function gap(a, b) { return Math.abs(Math.log(a / b)); }

  // The split a step stands for: 3.0001 is 3, 0.1 is a 1-for-10. Null when it is
  // big enough to matter but is no split anyone makes.
  function snapRatio(step) {
    var up = step >= 1 ? step : 1 / step, best = null;
    RATIOS.forEach(function(r) { if (Math.abs(up / r - 1) <= TOLERANCE && (best == null || Math.abs(up / r - 1) < Math.abs(up / best - 1))) best = r; });
    return best == null ? null : step >= 1 ? best : 1 / best;
  }

  // 3 → "3-for-1", 1.5 → "3-for-2", 0.1 → "1-for-10".
  function label(factor) {
    var up = factor >= 1 ? factor : 1 / factor;
    for (var q = 1; q <= 4; q++) {
      var p = Math.round(up * q);
      if (Math.abs(up * q - p) < 0.001) return factor >= 1 ? p + '-for-' + q : q + '-for-' + p;
    }
    return '';
  }
  function note(factor) {
    if (!factor || Math.abs(factor - 1) < 0.001) return '';
    var l = label(factor);
    return l ? 'adjusted for a ' + l + ' split' : 'adjusted for share splits';
  }

  // The adjusted close on a day, or on the last trading day before it.
  function closeOn(bars, day) {
    var hit = null;
    (bars || []).forEach(function(b) { if (b && b.date <= day && num(b.close) && (!hit || b.date > hit.date)) hit = b; });
    return hit ? Number(hit.close) : null;
  }

  // runs: [{dateKey, prices: {SYMBOL: {close, asOf}}}], as stored on the day.
  // bars: {SYMBOL: [{date, close}]}, adjusted as of now. nowAsOf: their last day.
  // Each split carries the last day still on the old scale with its stored
  // close, and the first day on the new one: a price for a day between the two
  // can be on either, and the close tells them apart.
  function findSplits(runs, bars, nowAsOf) {
    var splits = [], unclear = [], last = {};
    function step(symbol, was, now) {
      var s = was.factor / now.factor;
      if (s < MIN_STEP && s > 1 / MIN_STEP) return;
      var ratio = snapRatio(s);
      if (ratio == null) { unclear.push({symbol: symbol, step: Math.round(s * 1000) / 1000, lastAsOf: was.asOf}); return; }
      splits.push({symbol: symbol, ratio: ratio, label: label(ratio), lastAsOf: was.asOf, lastClose: was.close, firstAsOf: now.asOf});
    }
    (runs || []).slice().sort(function(a, b) { return a.dateKey < b.dateKey ? -1 : a.dateKey > b.dateKey ? 1 : 0; }).forEach(function(run) {
      Object.keys(run.prices || {}).forEach(function(symbol) {
        var p = run.prices[symbol], close = p && num(p.close), adjusted = close && isDay(p.asOf) ? closeOn(bars && bars[symbol], p.asOf) : null;
        if (!adjusted) return;
        var now = {factor: close / adjusted, asOf: p.asOf, close: close};
        if (last[symbol]) step(symbol, last[symbol], now);
        last[symbol] = now;
      });
    });
    Object.keys(last).forEach(function(symbol) { step(symbol, last[symbol], {factor: 1, asOf: nowAsOf}); });
    return {splits: splits, unclear: unclear};
  }

  // A split found again (a run is compared twice) is the one already kept.
  function mergeSplits(prior, found) {
    var out = (prior || []).slice();
    (found || []).forEach(function(s) {
      if (!out.some(function(o) { return o.symbol === s.symbol && o.lastAsOf === s.lastAsOf && Math.abs(o.ratio / s.ratio - 1) < 0.001; })) out.push(s);
    });
    return out.sort(function(a, b) { return a.lastAsOf < b.lastAsOf ? -1 : a.lastAsOf > b.lastAsOf ? 1 : a.symbol < b.symbol ? -1 : 1; });
  }

  // Splits a price for that day could still be waiting for, newest first.
  function after(splits, symbol, day) {
    return (splits || []).filter(function(s) { return s && s.symbol === symbol && num(s.ratio) && day <= s.firstAsOf; })
      .sort(function(a, b) { return a.lastAsOf < b.lastAsOf ? 1 : -1; });
  }

  // What to divide a price Radar stored for that day by, to compare it with today's.
  function factorFor(splits, symbol, price, day) {
    var p = num(price);
    if (!p || !isDay(day)) return 1;
    return after(splits, symbol, day).reduce(function(f, s) {
      if (day >= s.lastAsOf && num(s.lastClose) && gap(p, s.lastClose) > gap(p, s.lastClose / s.ratio)) return f;
      return f * s.ratio;
    }, 1);
  }

  // The same for a price Bob typed. He may have typed what he paid at the time,
  // or the figure his broker shows since the split, so the day's close (already
  // on today's scale) decides which. Without one, it is treated as stored.
  function typedFactorFor(splits, symbol, price, day, close) {
    var p = num(price), c = num(close);
    if (!p || !isDay(day)) return 1;
    if (!c) return factorFor(splits, symbol, price, day);
    var f = 1, best = 1;
    after(splits, symbol, day).forEach(function(s) { f *= s.ratio; if (gap(p / f, c) < gap(p / best, c)) best = f; });
    return best;
  }

  root.ShareSplits = {DOC: DOC, snapRatio: snapRatio, label: label, note: note, findSplits: findSplits, mergeSplits: mergeSplits, factorFor: factorFor, typedFactorFor: typedFactorFor};
  if (typeof module !== 'undefined' && module.exports) module.exports = root.ShareSplits;
})(typeof globalThis !== 'undefined' ? globalThis : this);
