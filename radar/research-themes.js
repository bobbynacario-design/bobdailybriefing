// RESEARCH ONLY (radar-volume-test branch): themeMoves on real Radar bars.
// Same fetch as refresh-radar.js (IEX equities, CoinGecko crypto). Checks the
// four-week figure against the score's own 20-day lead for SPY-judged themes.
import { CONFIG } from './config.js';
import { scoreUniverse } from './scoring.js';
import { themeMoves } from './themes.js';
import { fetchRetry } from '../lib/http.js';

var KEY = process.env.APCA_API_KEY_ID || '', SECRET = process.env.APCA_API_SECRET_KEY || '';
async function equity(symbols) {
  var out = {}; symbols.forEach(function (s) { out[s] = []; });
  var start = new Date(Date.now() - CONFIG.barsLookbackDays * 86400000).toISOString(), token = null;
  do {
    var url = 'https://data.alpaca.markets/v2/stocks/bars?symbols=' + encodeURIComponent(symbols.join(',')) +
      '&timeframe=1Day&adjustment=split&feed=iex&limit=10000&start=' + encodeURIComponent(start) + (token ? '&page_token=' + encodeURIComponent(token) : '');
    var res = await fetchRetry(url, { headers: { 'APCA-API-KEY-ID': KEY, 'APCA-API-SECRET-KEY': SECRET } }, 'Alpaca');
    if (!res.ok) throw new Error('Alpaca ' + res.status);
    var json = await res.json();
    Object.keys(json.bars || {}).forEach(function (s) { json.bars[s].forEach(function (b) { out[s].push({ date: String(b.t).slice(0, 10), open: b.o, high: b.h, low: b.l, close: b.c, volume: b.v }); }); });
    token = json.next_page_token || null;
  } while (token);
  return out;
}
async function crypto(ids) {
  var out = {};
  for (var sym of Object.keys(ids)) {
    var res = await fetchRetry('https://api.coingecko.com/api/v3/coins/' + ids[sym] + '/market_chart?vs_currency=usd&days=' + CONFIG.cryptoLookbackDays + '&interval=daily', { headers: { accept: 'application/json' } }, 'CoinGecko');
    var json = await res.json(), seen = {}, bars = [];
    (json.prices || []).forEach(function (p) { var d = new Date(p[0]).toISOString().slice(0, 10); if (seen[d]) return; seen[d] = true; bars.push({ date: d, open: p[1], high: p[1], low: p[1], close: p[1], volume: 1 }); });
    out[sym] = bars; await new Promise(function (r) { setTimeout(r, 1500); });
  }
  return out;
}
var eq = CONFIG.watchlist.map(function (w) { return w.symbol; }).filter(function (s) { return !CONFIG.coingeckoIds[s]; });
var bars = Object.assign(await equity(eq), await crypto(CONFIG.coingeckoIds));
var last = function (s) { var b = bars[s] || []; return b.length ? b[b.length - 1].date : 'none'; };
console.log('last bars: SPY ' + last('SPY') + ' BTC ' + last('BTC') + ' GEV ' + last('GEV'));
var m = themeMoves(bars, CONFIG);
console.log('asOf ' + m.asOf + ' weekAgo ' + m.weekAgo);
m.rows.forEach(function (r) { console.log('  ' + r.theme.padEnd(14) + ' 4w ' + r.month + '  1w ' + r.week + '  4w a week ago ' + r.monthWeekAgo + '  [' + r.names.join(',') + ']'); });
var sig = scoreUniverse(bars, CONFIG).signals, worst = 0;
m.rows.forEach(function (r) {
  var s = sig.filter(function (x) { return x.theme === r.theme; });
  if (!s.length || s.some(function (x) { return x.benchmark !== 'SPY'; })) return;
  var avg = s.reduce(function (t, x) { return t + x.relStrength20d; }, 0) / s.length;
  worst = Math.max(worst, Math.abs(avg - r.month));
  console.log('  check ' + r.theme.padEnd(14) + ' themes ' + r.month + ' vs score leads ' + avg.toFixed(2));
});
console.log('largest gap vs the score’s leads: ' + worst.toFixed(2) + ' pts');
