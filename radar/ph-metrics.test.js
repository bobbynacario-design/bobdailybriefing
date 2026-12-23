import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boardSessions, sessionBefore, missedClose, mergeHistory, finishedBars, completedSnapshotDate, indexMetrics, stockMetrics, buildBreadth, retDays } from './ph-metrics.js';

test('stored pre-close dates do not prevent repairing a partial snapshot',()=>{
  const partial={generatedAt:'2026-10-13T01:56:13Z',asOf:'2026-10-13',index:{asOf:'2026-10-13'},breadth:{asOf:'2026-10-12'}};
  assert.equal(completedSnapshotDate(partial),'2026-10-12');
  assert.equal(completedSnapshotDate({...partial,generatedAt:'2026-10-13T08:30:00Z'}),'2026-10-13');
  assert.equal(completedSnapshotDate({asOf:'2026-10-12'}),'2026-10-12','legacy timestamp unavailable: preserve the write guard');
  assert.equal(finishedBars([{date:'2026-10-14'}],'2026-10-13',1000).length,0,'future dates never become closes');
});

test('current breadth cannot be improved by older bullish rows, even when most rows are old',()=>{
  const rows=[{symbol:'A',asOf:'2026-10-12',close:100,above200:true},
    {symbol:'B',asOf:'2026-10-12',close:100,above200:false},
    ...['C','D','E'].map(symbol=>({symbol,asOf:'2026-10-09',close:100,above200:true,ret1m:99}))];
  const b=buildBreadth(rows);
  assert.equal(b.asOf,'2026-10-12');assert.equal(b.currentCount,2);assert.equal(b.with200,2);assert.equal(b.above200,1);assert.equal(b.mood,'mixed');assert.equal(b.medianRet1m,null);
});
import { parseEdgeChart, parseEdgeStockPage, parseEdgeIndex, uniqueBars, sessionBar, edgeDate, edgeQueryDate } from './pse-edge.js';

// n weekday bars ending on `end`, closes from fn(i).
function weekdays(end, n, fn) {
  var out = [], t = Date.parse(end + 'T00:00:00Z');
  while (out.length < n) {
    var d = new Date(t), wd = d.getUTCDay();
    if (wd !== 0 && wd !== 6) out.unshift(d.toISOString().slice(0, 10));
    t -= 86400000;
  }
  return out.map(function (date, i) { var c = fn(i); return { date: date, open: c, high: c * 1.01, low: c * 0.99, close: c, value: 1000 + i }; });
}

test('PSEi history keeps the newest close per date, ascending, capped, and drops junk', () => {
  const h = mergeHistory(
    [{ date: '2026-10-08', close: 5610.39 }, { date: '2026-10-09', close: 5700 }, { date: 'bad', close: 1 }, { date: '2026-10-07', close: null }],
    [{ date: '2026-10-09', close: 5700.99 }, { date: '2026-10-12', close: 5743.18 }], 2);
  assert.deepEqual(h, [{ date: '2026-10-09', close: 5700.99 }, { date: '2026-10-12', close: 5743.18 }]);
});

test('before 15:45 Manila time today’s bar is partial and left out; after it, kept', () => {
  const bars = [{ date: '2026-10-12', close: 5743.18 }, { date: '2026-10-13', close: 5699.01 }];
  assert.deepEqual(finishedBars(bars, '2026-10-13', 9 * 60 + 56).map(b => b.date), ['2026-10-12'], 'the 09:56 run on 13 Oct');
  assert.deepEqual(finishedBars(bars, '2026-10-13', 15 * 60 + 44).map(b => b.date), ['2026-10-12']);
  assert.deepEqual(finishedBars(bars, '2026-10-13', 16 * 60 + 30).map(b => b.date), ['2026-10-12', '2026-10-13'], 'the 16:30 run');
  assert.deepEqual(finishedBars(bars, '2026-10-14', 60).map(b => b.date), ['2026-10-12', '2026-10-13'], 'after midnight, yesterday is finished');
  assert.deepEqual(finishedBars(null, '2026-10-13', 600), []);
});

test('one stored PSEi close gives no trend, no returns and no range, never a false downtrend', () => {
  const ix = indexMetrics([{ date: '2026-10-12', close: 5743.18 }]);
  assert.equal(ix.historyDays, 1);
  assert.equal(ix.aboveSma20, null); assert.equal(ix.aboveSma50, null); assert.equal(ix.aboveSma200, null);
  assert.equal(ix.dayChangePct, null); assert.equal(ix.ret1m, null); assert.equal(ix.retYtd, null);
  assert.equal(ix.high52, null); assert.equal(ix.low52, null);
});

test('returns are date-based: a missing day does not stretch 1M, a long gap gives none', () => {
  const bars = [
    { date: '2026-09-10', close: 100 }, { date: '2026-09-12', close: 105 },
    { date: '2026-10-09', close: 108 }, { date: '2026-10-12', close: 110 }
  ];
  assert.equal(Math.round(retDays(bars, 30) * 100) / 100, 4.76);  // vs 12 Sep (on or before 12 Sep)
  assert.equal(retDays(bars, 91), null);                           // history too short
  assert.equal(retDays([{ date: '2026-08-01', close: 100 }, { date: '2026-10-12', close: 110 }], 30), null); // 72-day gap
});

test('a PSE stock row: 52-week range, position in it, averages only with enough bars', () => {
  const bars = weekdays('2026-10-12', 280, i => 100 + i);   // steady climb
  const s = stockMetrics(bars);
  assert.equal(s.close, 379); assert.equal(s.asOf, '2026-10-12');
  assert.equal(s.above200, true); assert.equal(s.above50, true);
  // the 52-week low is the first bar after 364 days back, not the series low
  const yearStart = bars.find(b => b.date > '2025-10-13');
  assert.equal(s.low52, Math.round(yearStart.low * 100) / 100);
  assert.equal(s.high52, Math.round(379 * 1.01 * 100) / 100);
  assert.ok(s.rangePos > 90 && s.rangePos <= 100);
  assert.equal(s.avgValue20, Math.round((1260 + 1279) / 2));
  const short = stockMetrics(weekdays('2026-10-12', 120, i => 50));
  assert.equal(short.above200, null); assert.equal(short.sma200, null);
});

test('breadth counts the board and labels the mood by the share above the 200-day', () => {
  const row = (symbol, o) => Object.assign({ symbol, asOf: '2026-10-12', close: 10, dayChangePct: 0, above50: false, above200: false, high52: 20, low52: 9.6, ret1m: 0, retYtd: 0 }, o);
  const b = buildBreadth([
    row('A', { above200: true, above50: true, dayChangePct: 1.2, high52: 10.2, low52: 5 }),
    row('B', { dayChangePct: -0.5 }),
    row('C', { dayChangePct: -2 }),
    row('D', { asOf: '2026-10-09', above200: true }),
    row('E', { above200: null, above50: null })
  ]);
  assert.equal(b.asOf, '2026-10-12'); assert.deepEqual(b.staleSymbols, ['D']);
  assert.equal(b.above200, 1); assert.equal(b.with200, 3);assert.equal(b.currentCount,4);
  assert.equal(b.advancers, 1); assert.equal(b.decliners, 2); assert.equal(b.unchanged, 1);  // D's close is older, so not counted today
  assert.deepEqual(b.nearHigh, ['A']); assert.deepEqual(b.nearLow, ['B', 'C', 'E']);
  assert.equal(b.mood, 'weak');                                   // 1 of 3 current known averages
  assert.equal(buildBreadth([row('X', { above200: true })]).mood, 'healthy');
  assert.equal(buildBreadth([row('X')]).mood, 'weak');
  assert.equal(buildBreadth([row('X', { above200: null })]).mood, null);
});

test('PSE Edge chart rows become ascending ISO-dated bars; rows without a close are dropped', () => {
  const bars = parseEdgeChart({ chartData: [
    { OPEN: 112.6, VALUE: 254085476, CLOSE: 112, CHART_DATE: 'Oct 12, 2026 00:00:00', HIGH: 113.1, LOW: 111 },
    { OPEN: 1, CLOSE: null, CHART_DATE: 'Oct 10, 2026 00:00:00' },
    { OPEN: 113, VALUE: '1,000', CLOSE: '113.00', CHART_DATE: 'Oct 9, 2026 00:00:00', HIGH: 114, LOW: 112 }
  ] });
  assert.deepEqual(bars.map(b => b.date), ['2026-10-09', '2026-10-12']);
  assert.equal(bars[0].close, 113); assert.equal(bars[0].value, 1000);
  assert.equal(edgeDate('Sep 8, 2025 00:00:00'), '2025-09-08'); assert.equal(edgeDate('junk'), null);
  assert.equal(edgeQueryDate('2026-10-12'), '10-12-2026');
});

test('PSE Edge stock page: the security id for the symbol asked, and the page figures', () => {
  const html = '<select name="security_id"><option value="100">BDOP</option><option value="468" selected>BDO</option></select>' +
    '<th>Market Capitalization</th>\n  <td style="text-align:right">\n    602,968,557,090.00</td>' +
    '<th>Last Traded Price</th><td>\n112.00</td><th>52-Week High</th><td>144.60</td><th>52-Week Low</th><td>109.20</td>';
  const p = parseEdgeStockPage(html, 'BDO');
  assert.equal(p.securityId, '468'); assert.equal(p.marketCap, 602968557090);
  assert.equal(p.lastPrice, 112); assert.equal(p.high52, 144.6); assert.equal(p.low52, 109.2);
  assert.equal(parseEdgeStockPage(html, 'XYZ').securityId, null);
});

// The page as PSE Edge served it for BDO on 19 Oct 2026, 21:00 PHT, when the
// chart still ended on Friday 16 Oct.
const BDO_PAGE = '<select name="security_id" onchange="document.form1.submit();"> <option value="468" selected>BDO</option> </select> <span style="margin-left:1em;">As of Oct 19, 2026 02:50 PM</span>' +
  '<tr><th>Status</th><td>Open</td><th>Market Capitalization</th><td>617,388,739,676.80</td></tr>' +
  '<tr><th>Last Traded Price</th><td>117.00</td><th>Open</th><td>115.70</td></tr>' +
  '<tr><th>Previous Close and Date</th><td>115.70 (Oct 16, 2026)</td><th>Change(% Change)</th><td>up&nbsp; 1.30 (1.12%)</td></tr>' +
  '<tr><th>High</th><td>117.90</td><th>P/E Ratio</th><td></td></tr><tr><th>Value</th><td>294,267,393.00</td><th>Low</th><td>115.70</td></tr>' +
  '<tr><th>Volume</th><td>2,511,580</td><th>52-Week High</th><td>144.60</td></tr><tr><th>52-Week Low</th><td>109.20</td></tr>';
const BDO_CHART = [{ date: '2026-10-15', open: 112.3, high: 113.9, low: 112.2, close: 113.5, value: 178287172 },
  { date: '2026-10-16', open: 114.2, high: 116.4, low: 113.1, close: 115.7, value: 474429503 }];

test('PSE Edge stock page: the session it shows and the close before it', () => {
  const p = parseEdgeStockPage(BDO_PAGE, 'BDO');
  assert.equal(p.asOf, '2026-10-19'); assert.equal(p.lastPrice, 117);
  assert.equal(p.open, 115.7); assert.equal(p.high, 117.9); assert.equal(p.low, 115.7);
  assert.equal(p.value, 294267393); assert.equal(p.volume, 2511580);
  assert.equal(p.prevClose, 115.7); assert.equal(p.prevDate, '2026-10-16');
  assert.equal(p.high52, 144.6); assert.equal(p.low52, 109.2);
});

test('the session the chart lacks comes from the page, only where the page follows on from the chart', () => {
  const p = parseEdgeStockPage(BDO_PAGE, 'BDO');
  assert.deepEqual(sessionBar(BDO_CHART, p), { date: '2026-10-19', open: 115.7, high: 117.9, low: 115.7, close: 117, value: 294267393 });
  // The chart has caught up: nothing to add.
  assert.equal(sessionBar(BDO_CHART.concat([{ date: '2026-10-19', close: 117 }]), p), null);
  // The page skips a session the chart does not have, or its previous close differs.
  assert.equal(sessionBar(BDO_CHART.slice(0, 1), p), null);
  assert.equal(sessionBar([BDO_CHART[0], Object.assign({}, BDO_CHART[1], { close: 115.2 })], p), null);
  // No trades, a missing figure, or a close outside the day's range.
  assert.equal(sessionBar(BDO_CHART, Object.assign({}, p, { volume: 0 })), null);
  assert.equal(sessionBar(BDO_CHART, Object.assign({}, p, { high: null })), null);
  assert.equal(sessionBar(BDO_CHART, Object.assign({}, p, { lastPrice: 118.5 })), null);
  assert.equal(sessionBar([], p), null); assert.equal(sessionBar(BDO_CHART, null), null);
  // An older page (no "As of") adds nothing.
  assert.equal(sessionBar(BDO_CHART, Object.assign({}, p, { asOf: null })), null);
});

test('a page bar shown before the close is dropped, so a daytime run stays on the last close', () => {
  const bars = BDO_CHART.concat([sessionBar(BDO_CHART, parseEdgeStockPage(BDO_PAGE, 'BDO'))]);
  assert.equal(finishedBars(bars, '2026-10-19', 14 * 60 + 50).pop().date, '2026-10-16');
  assert.equal(finishedBars(bars, '2026-10-19', 21 * 60).pop().date, '2026-10-19');
});

test('a session the chart repeats counts once, and copies that disagree are named', () => {
  const day = (d, close) => ({ OPEN: 10, HIGH: 11, LOW: 9, CLOSE: close, VALUE: 5, CHART_DATE: d + ' 00:00:00' });
  const conflicts = [];
  const bars = parseEdgeChart({ chartData: [day('Jun 11, 2026', 10), day('Jun 15, 2026', 10.4), day('Jun 15, 2026', 10.4), day('Jun 16, 2026', 10.5), day('Jun 16, 2026', 10.6)] }, conflicts);
  assert.deepEqual(bars.map(b => [b.date, b.close]), [['2026-06-11', 10], ['2026-06-15', 10.4], ['2026-06-16', 10.6]]);
  assert.deepEqual(conflicts, ['2026-06-16']);
  assert.deepEqual(uniqueBars(null), []);
});

// Maynilad on 22 Dec 2026: the chart ended on 21 Dec at 15.02, and the page
// gave the 18 Dec close (15.50) as the 21 Dec one.
const MYNLD_CHART = [{ date: '2026-12-17', close: 15.72 }, { date: '2026-12-18', close: 15.5 }, { date: '2026-12-21', close: 15.02 }];
const MYNLD_PAGE = { asOf: '2026-12-22', prevDate: '2026-12-21', prevClose: 15.5, open: 15.1, high: 16.2, low: 15.02, lastPrice: 16, volume: 3468700, value: 54787046 };
test('a previous close that is exactly one session old is accepted; anything else still is not', () => {
  assert.equal(sessionBar(MYNLD_CHART, MYNLD_PAGE).close, 16);
  assert.equal(sessionBar(MYNLD_CHART, { ...MYNLD_PAGE, prevClose: 15.72 }), null, 'two sessions old');
  assert.equal(sessionBar(MYNLD_CHART, { ...MYNLD_PAGE, prevClose: 15.3 }), null, 'no close it matches');
  assert.equal(sessionBar(MYNLD_CHART, { ...MYNLD_PAGE, prevDate: '2026-12-18' }), null, 'the wrong date');
  assert.equal(sessionBar(MYNLD_CHART, { ...MYNLD_PAGE, open: 7.6, high: 8.1, low: 7.5, lastPrice: 8 }), null, 'a split-sized move');
  assert.equal(sessionBar(MYNLD_CHART.slice(-1), MYNLD_PAGE), null);
});

test('PSE Edge index page: the PSEi and its change, signed by the arrow', () => {
  const row = (name, v, c, arrow, col) => '<tr>\n<td class="label">' + name + '</td><td class="alignR">' + v + '</td><td class="alignR" style="color:' + col + '">\n ' + c + '</td><td class="alignR" style="color:' + col + '">0.24' + arrow + '</td></tr>';
  assert.deepEqual(parseEdgeIndex(row('PSEi', '5,608.59', '13.34', '▲', 'green') + row('All Shares', '1', '2', '▲', 'green')), { value: 5608.59, change: 13.34 });
  assert.deepEqual(parseEdgeIndex(row('All Shares', '1', '2', '▲', 'green') + row('PSEi', '5,527.63', '69.49', '▼', 'red')), { value: 5527.63, change: -69.49 });
  assert.equal(parseEdgeIndex('<html>Maintenance</html>'), null);
});

test('a PSEi close a late run missed is recovered only when date and figure are both confirmed', () => {
  // 16 Dec 2026, 11:51 Manila: Yahoo has the open session only.
  const board = [['2026-12-11', '2026-12-14', '2026-12-15'], ['2026-12-11', '2026-12-14', '2026-12-15'], ['2026-12-11', '2026-12-14']];
  const sessions = boardSessions(board), bar = { date: '2026-12-16', close: 5530 };
  assert.deepEqual(sessions, ['2026-12-11', '2026-12-14', '2026-12-15']);
  assert.deepEqual(missedClose(bar, 5551.234, sessions, { value: 5530.11, change: -21.12 }), { bar: { date: '2026-12-15', close: 5551.23 } });
  assert.match(missedClose(bar, 5551.234, sessions, { value: 5530.11, change: 3 }).reason, /different/);
  assert.match(missedClose(bar, 5551.234, sessions, null).reason, /unavailable/);
  assert.match(missedClose(bar, undefined, sessions, { value: 1, change: 0 }).reason, /no previous close/);
  assert.match(missedClose(bar, 5551.234, ['2026-11-27'], { value: 5530.11, change: -21.12 }).reason, /no board session/);
  assert.equal(sessionBefore(sessions, '2026-12-11'), null);
  assert.deepEqual(boardSessions([['2026-12-14'], ['2026-12-14'], ['2026-12-14', '2026-12-13']]), ['2026-12-14'], 'one odd date is not a session');
});
