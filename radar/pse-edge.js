// radar/pse-edge.js
//
// Daily prices for PSE-listed stocks from PSE Edge (edge.pse.com.ph), the
// exchange's own disclosure site. Free, no key, in pesos, with about a year of
// daily bars per stock. Found 13 Oct 2026; until then the PSE tab used US OTC
// proxies because Yahoo has no `.PS` stock data.
//
// Three calls, all public pages the PSE Edge site itself uses:
//   symbol -> company id:   GET  /autoComplete/searchCompanyNameSymbol.ax?term=BDO
//   company -> security id, market cap and the page's own figures:
//                           GET  /companyPage/stockData.do?cmpy_id=260
//   daily bars:             POST /common/DisclosureCht.ax {cmpy_id, security_id, startDate, endDate}
// Requests go one at a time with a pause between them, about 60 a day.

var EDGE = 'https://edge.pse.com.ph';
var HEADERS = { 'User-Agent': 'Mozilla/5.0', 'Accept': 'application/json, text/html' };

async function fetchRetry(url, opts, label) {
  var lastErr;
  for (var i = 0; i < 3; i++) {
    try {
      var res = await fetch(url, Object.assign({ signal: AbortSignal.timeout(20000) }, opts));
      if (res.status >= 500) throw new Error('HTTP ' + res.status);
      return res;
    } catch (e) {
      lastErr = e;
      console.log('  ' + label + ' transient (' + ((e && e.cause && e.cause.code) || e.message) + '), retry ' + (i + 1) + '/3');
      await pause(1500 * (i + 1));
    }
  }
  throw lastErr;
}
function pause(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

// "Oct 12, 2026 00:00:00" -> "2026-10-12"
var MONTHS = { Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06', Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12' };
function edgeDate(s) {
  var m = String(s || '').match(/^([A-Z][a-z]{2}) (\d{1,2}), (\d{4})/);
  return m && MONTHS[m[1]] ? m[3] + '-' + MONTHS[m[1]] + '-' + (m[2].length === 1 ? '0' : '') + m[2] : null;
}
// 2026-10-12 -> "10-12-2026", the form the chart endpoint takes.
function edgeQueryDate(iso) { return iso.slice(5, 7) + '-' + iso.slice(8, 10) + '-' + iso.slice(0, 4); }

function num(s) {
  var t = String(s == null ? '' : s).replace(/<[^>]*>/g, '').replace(/,/g, '').trim();
  return t !== '' && isFinite(Number(t)) ? Number(t) : null;
}

// One bar per date. The chart repeats some sessions (13 Mar 2026 came three
// times, 15 Jun twice, for every stock): each copy is a 0% day, which halved
// PSE30's move on 15 Jun (+2.02% for +4.04%) and shortened the averages. Copies
// that agree collapse to one. Where they don't, the last one received is kept
// and its date is listed, so the job can say so.
function uniqueBars(bars, conflicts) {
  var at = {}, out = [];
  (bars || []).forEach(function (b) {
    var i = at[b.date];
    if (i == null) { at[b.date] = out.length; out.push(b); return; }
    if (conflicts && JSON.stringify(out[i]) !== JSON.stringify(b) && conflicts.indexOf(b.date) === -1) conflicts.push(b.date);
    out[i] = b;
  });
  return out;
}

// Chart JSON -> ascending bars, one per date. Rows without a close are dropped.
function parseEdgeChart(json, conflicts) {
  return uniqueBars(((json && json.chartData) || []).map(function (r) {
    return { date: edgeDate(r.CHART_DATE), open: num(r.OPEN), high: num(r.HIGH), low: num(r.LOW), close: num(r.CLOSE), value: num(r.VALUE) };
  }).filter(function (b) { return b.date && b.close != null; }), conflicts)
    .sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
}

// The stock page: the security id for `symbol` (a company can list several
// securities, e.g. preferred shares) and the page's own figures, kept so the
// computed numbers can be checked against PSE's.
function parseEdgeStockPage(html, symbol) {
  var securityId = null, re = /<option value="(\d+)"[^>]*>\s*([^<\s]+)\s*<\/option>/g, m;
  while ((m = re.exec(html || ''))) {
    if (m[2].toUpperCase() === String(symbol).toUpperCase()) { securityId = m[1]; break; }
  }
  function field(label) {
    var f = new RegExp('<th>\\s*' + label + '\\s*</th>\\s*<td[^>]*>([\\s\\S]*?)</td>', 'i').exec(html || '');
    return f ? num(f[1]) : null;
  }
  var asOf = /As of ([A-Z][a-z]{2} \d{1,2}, \d{4})/.exec(html || '');
  var prev = /<th>\s*Previous Close and Date\s*<\/th>\s*<td[^>]*>\s*([\d,.]+)\s*\(([A-Z][a-z]{2} \d{1,2}, \d{4})\)/i.exec(html || '');
  return {
    securityId: securityId,
    marketCap: field('Market Capitalization'),
    lastPrice: field('Last Traded Price'),
    high52: field('52-Week High'),
    low52: field('52-Week Low'),
    // The session the page shows ("As of Oct 19, 2026 02:50 PM"), for sessionBar().
    asOf: asOf ? edgeDate(asOf[1]) : null,
    open: field('Open'),
    high: field('High'),
    low: field('Low'),
    value: field('Value'),
    volume: field('Volume'),
    prevClose: prev ? num(prev[1]) : null,
    prevDate: prev ? edgeDate(prev[2]) : null
  };
}

// The chart has no bar for a session until after midnight PHT, so every
// after-close run showed the stocks one session behind the PSEi (13-16 Oct
// 2026: PSEi on Friday's close, BDO still on Thursday's 113.50, not 115.70).
// The stock page already has that session, so it becomes the last bar. Only
// when the page picks up exactly where the chart ends: its previous close and
// date are the chart's last bar, so a suspension or a changed page adds
// nothing. A page shown before the close is dropped later by finishedBars().
//
// One known fault is allowed for: Maynilad's page carries a previous close that
// is a session old under the right date (on 23 Dec 2026 it said 15.02 for
// 22 Dec, which was the 21 Dec close; the chart had 16.00. Same on 16 Oct). The
// guard refused it on every evening run, so it ranked on yesterday's price.
// That exact slip is accepted: the date is the chart's last bar, the price is
// the close of the bar before it, and today's whole range is near the chart's
// own last close. A split or any other mismatch is still refused.
var LAGGED_RANGE = 0.15;
function followsChart(bars, page) {
  var last = bars[bars.length - 1], before = bars[bars.length - 2];
  if (page.prevDate !== last.date || page.prevClose == null) return false;
  if (Math.abs(page.prevClose - last.close) <= 0.005) return true;
  return !!before && Math.abs(page.prevClose - before.close) <= 0.005 &&
    page.low >= last.close * (1 - LAGGED_RANGE) && page.high <= last.close * (1 + LAGGED_RANGE);
}
function sessionBar(bars, page) {
  var last = bars && bars[bars.length - 1];
  if (!last || !page || !page.asOf || page.asOf <= last.date) return null;
  if (!followsChart(bars, page)) return null;
  var close = page.lastPrice, open = page.open, high = page.high, low = page.low;
  if ([close, open, high, low].some(function (v) { return v == null || !(v > 0); })) return null;
  if (!(page.volume > 0) || low > high || close < low || close > high) return null;
  return { date: page.asOf, open: open, high: high, low: low, close: close, value: page.value };
}

// The PSEi row of PSE Edge's index page: {value, change}, the change signed by
// its colour or arrow. Null when the row is not there or reads oddly.
function parseEdgeIndex(html) {
  var row = /<td class="label">\s*PSEi\s*<\/td>([\s\S]*?)<\/tr>/i.exec(html || '');
  if (!row) return null;
  var cells = [], re = /<td([^>]*)>([\s\S]*?)<\/td>/gi, m;
  while ((m = re.exec(row[1]))) cells.push({ attrs: m[1], text: m[2].replace(/<[^>]*>/g, '').trim() });
  if (cells.length < 3) return null;
  var value = num(cells[0].text), change = num(cells[1].text);
  if (!(value > 0) || change == null) return null;
  var down = /▼/.test(cells[2].text) || /color:\s*(red|#f00\b|#ff0000)/i.test(cells[1].attrs) || change < 0;
  return { value: value, change: (down ? -1 : 1) * Math.abs(change) };
}
async function fetchEdgeIndex() {
  var res = await fetchRetry(EDGE + '/index/form.do', { headers: HEADERS }, 'PSE Edge index');
  if (!res.ok) throw new Error('index HTTP ' + res.status);
  return parseEdgeIndex(await res.text());
}

async function lookupCompanyId(symbol) {
  var res = await fetchRetry(EDGE + '/autoComplete/searchCompanyNameSymbol.ax?term=' + encodeURIComponent(symbol), { headers: HEADERS }, 'PSE Edge lookup ' + symbol);
  if (!res.ok) throw new Error('lookup HTTP ' + res.status);
  var list = await res.json();
  var hit = (list || []).find(function (c) { return String(c.symbol).toUpperCase() === symbol.toUpperCase(); });
  return hit ? { cmpyId: String(hit.cmpyId), name: String(hit.cmpyNm || '') } : null;
}

async function fetchStockPage(cmpyId, symbol) {
  var res = await fetchRetry(EDGE + '/companyPage/stockData.do?cmpy_id=' + encodeURIComponent(cmpyId), { headers: HEADERS }, 'PSE Edge page ' + symbol);
  if (!res.ok) throw new Error('page HTTP ' + res.status);
  return parseEdgeStockPage(await res.text(), symbol);
}

async function fetchBars(cmpyId, securityId, fromIso, toIso, symbol, conflicts) {
  var res = await fetchRetry(EDGE + '/common/DisclosureCht.ax', {
    method: 'POST',
    headers: Object.assign({ 'Content-Type': 'application/json' }, HEADERS),
    body: JSON.stringify({ cmpy_id: cmpyId, security_id: securityId, startDate: edgeQueryDate(fromIso), endDate: edgeQueryDate(toIso) })
  }, 'PSE Edge bars ' + symbol);
  if (!res.ok) throw new Error('bars HTTP ' + res.status);
  return parseEdgeChart(await res.json(), conflicts);
}

// One stock: ids (reused from the last doc when known), the page, ~400 days of
// bars. Returns { cmpyId, securityId, name, page, bars } or throws. `name` is
// PSE Edge's company name on a fresh lookup, else the one already known.
// `conflicts` lists dates the chart gave twice with different figures.
async function fetchEdgeStock(symbol, known, todayIso, days) {
  var cmpyId = known && known.cmpyId, name = (known && known.name) || '';
  if (!cmpyId) {
    var hit = await lookupCompanyId(symbol);
    await pause(300);
    if (hit) { cmpyId = hit.cmpyId; name = name || hit.name; }
  }
  if (!cmpyId) throw new Error('not found on PSE Edge');
  var page = await fetchStockPage(cmpyId, symbol);
  var securityId = page.securityId || (known && known.securityId);
  if (!securityId) throw new Error('no security id on the stock page');
  await pause(300);
  var from = new Date(Date.parse(todayIso + 'T00:00:00Z') - (days || 400) * 86400000).toISOString().slice(0, 10);
  var conflicts = [];
  var bars = await fetchBars(cmpyId, securityId, from, todayIso, symbol, conflicts);
  await pause(300);
  var extra = sessionBar(bars, page);
  if (extra) bars = bars.concat([extra]);
  return { cmpyId: cmpyId, securityId: securityId, name: name, page: page, bars: bars, fromPage: !!extra, conflicts: conflicts };
}

export { fetchEdgeStock, fetchEdgeIndex, parseEdgeIndex, uniqueBars, parseEdgeChart, parseEdgeStockPage, sessionBar, edgeDate, edgeQueryDate };
