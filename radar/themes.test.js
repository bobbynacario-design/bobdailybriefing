import test from 'node:test';
import assert from 'node:assert/strict';
import { themeMoves, safeThemeMoves, closeNear, MAX_GAP_DAYS } from './themes.js';
import { scoreUniverse } from './scoring.js';
import { CONFIG } from './config.js';

// Bars from a start day, weekdays only (or every day for crypto); close(i) is
// the close of the i-th bar.
function bars(start, n, close, everyDay) {
  const out = [];
  let d = new Date(start + 'T00:00:00Z');
  while (out.length < n) {
    const wd = d.getUTCDay();
    if (everyDay || (wd !== 0 && wd !== 6)) {
      const c = close(out.length);
      out.push({date: d.toISOString().slice(0, 10), open: c, high: c * 1.01, low: c * 0.99, close: c, volume: 1000 + out.length});
    }
    d = new Date(d.getTime() + 86400000);
  }
  return out;
}

const cfg = (watchlist) => ({indexSymbols: ['SPY', 'QQQ'], watchlist});
const flat = () => bars('2026-09-01', 40, () => 100);
const pctMove = (from, to) => (to / from - 1) * 100;

test('each theme is its names against SPY over a week and four weeks', () => {
  const spy = flat(); // 40 sessions, last index 39
  const xlv = bars('2026-09-01', 40, (i) => 100 + i); // +1 a session
  const lmt = bars('2026-09-01', 40, (i) => 200 - i); // -1 a session
  const ita = bars('2026-09-01', 40, (i) => 50 + 0.5 * i);
  const m = themeMoves({SPY: spy, XLV: xlv, LMT: lmt, ITA: ita}, cfg([
    {symbol: 'XLV', theme: 'Healthcare'}, {symbol: 'LMT', theme: 'Defense'}, {symbol: 'ITA', theme: 'Defense'}, {symbol: 'SPY', theme: 'Index/regime'}
  ]));
  assert.equal(m.yardstick, 'SPY'); assert.equal(m.asOf, spy[39].date); assert.equal(m.weekAgo, spy[34].date);
  assert.deepEqual(m.sessions, {week: 5, month: 20});
  const hc = m.rows.find((r) => r.theme === 'Healthcare'), df = m.rows.find((r) => r.theme === 'Defense');
  assert.equal(hc.month, Math.round(pctMove(119, 139) * 10) / 10);
  assert.equal(hc.week, Math.round(pctMove(134, 139) * 10) / 10);
  assert.equal(hc.monthWeekAgo, Math.round(pctMove(114, 134) * 10) / 10, 'four weeks to the day a week earlier');
  const dMonth = (pctMove(181, 161) + pctMove(59.5, 69.5)) / 2;
  assert.equal(df.month, Math.round(dMonth * 10) / 10, 'equal-weight average of its names');
  assert.deepEqual(df.names, ['LMT', 'ITA']);
  assert.deepEqual(m.rows.map((r) => r.theme), ['Healthcare', 'Defense'], 'ranked by the four-week figure; index symbols left out');
});

test('the four-week figure matches the score’s own 20-day lead for a name judged against SPY', () => {
  const spy = bars('2026-06-01', 90, (i) => 400 + 0.7 * i + 3 * Math.sin(i / 3));
  const qqq = bars('2026-06-01', 90, (i) => 500 + i);
  const xlv = bars('2026-06-01', 90, (i) => 150 + 0.2 * i + 2 * Math.cos(i / 4));
  const watchlist = [{symbol: 'XLV', theme: 'Healthcare', benchmark: 'SPY'}, {symbol: 'SPY', theme: 'Index/regime', benchmark: 'SPY'}, {symbol: 'QQQ', theme: 'Index/regime', benchmark: 'QQQ'}];
  const all = {SPY: spy, QQQ: qqq, XLV: xlv};
  const sig = scoreUniverse(all, Object.assign({}, CONFIG, {watchlist})).signals.find((s) => s.symbol === 'XLV');
  const row = themeMoves(all, Object.assign({}, CONFIG, {watchlist})).rows[0];
  assert.ok(Math.abs(row.month - sig.relStrength20d) <= 0.051, row.month + ' vs ' + sig.relStrength20d);
});

test('crypto trades every day and is read on SPY’s session dates', () => {
  const spy = flat();
  const btc = bars('2026-09-01', 60, (i) => 1000 + 10 * i, true);
  const m = themeMoves({SPY: spy, ETH: btc}, cfg([{symbol: 'ETH', theme: 'Crypto'}]));
  const at = (date) => btc.find((b) => b.date === date).close;
  assert.equal(m.rows[0].month, Math.round(pctMove(at(spy[19].date), at(spy[39].date)) * 10) / 10);
});

test('a name with stale or missing bars is left out, and a theme with none is dropped', () => {
  const spy = flat();
  const stale = bars('2026-09-01', 30, (i) => 100 + i); // ends ~2 weeks before SPY
  const fresh = bars('2026-09-01', 40, (i) => 100 + 2 * i);
  const m = themeMoves({SPY: spy, OLD: stale, NEW: fresh}, cfg([
    {symbol: 'OLD', theme: 'Energy/geo'}, {symbol: 'NEW', theme: 'Energy/geo'}, {symbol: 'GONE', theme: 'Consumer'}
  ]));
  assert.deepEqual(m.rows.map((r) => r.theme), ['Energy/geo']);
  assert.deepEqual(m.rows[0].names, ['NEW']);
  assert.equal(m.rows[0].month, Math.round(pctMove(138, 178) * 10) / 10);
  assert.equal(closeNear(spy, '2026-12-31'), null, 'no bar within ' + MAX_GAP_DAYS + ' days');
});

test('too little SPY history, or bad input, gives no strip rather than an error', () => {
  assert.equal(themeMoves({SPY: bars('2026-09-01', 20, () => 100)}, cfg([])), null);
  assert.equal(themeMoves({}, cfg([])), null);
  assert.equal(safeThemeMoves(null, null), null);
  assert.equal(themeMoves({SPY: flat()}, cfg([{symbol: 'X', theme: 'T'}])), null, 'no theme with data');
});
