'use strict';
// Two Philippine counterparts for Your numbers, read from the Bangko Sentral ng
// Pilipinas (BSP), beside the ABS CPI and the RBA cash rate target:
//
//   - Philippine headline inflation: the Philippine Statistics Authority's
//     all-items CPI (2018=100), annual change. The PSA's own site answers
//     automated readers with a challenge page, so the figure is read as the BSP
//     reports it on release day. The value is bound to the headline of the
//     BSP's media release ("November inflation drops to 7.4 percent") and
//     cross-checked against the BSP's Table 34, whose source is the PSA.
//   - The BSP target reverse repurchase (RRP) rate, the policy rate: one
//     observation per Monetary Board policy decision, holds included. The value
//     is bound to the release's decision sentence and cross-checked against the
//     BSP's daily RRP rate table. The next decision day comes from the BSP's
//     events calendar.
//
// The media releases and the calendar are the SharePoint lists the BSP's own
// pages load (the same JSON, read the same way); the tables are plain pages.
// The release list is read once per run and shared by both series.
// No dependencies.
//
// Fails closed, as rba-cash-rate.js. Anything the parser does not recognise is
// a "blocked" watch state that says what it saw, and nothing is published. A
// failed fetch holds the figure for the day (an ordinary thrown error: the
// publisher keeps the previous watch state). A release the BSP's table does not
// show yet is held quietly ({ keep: true }) and published on a later run.

const crypto = require('crypto');

const PUBLISHER = 'Bangko Sentral ng Pilipinas';
const SITE = 'https://www.bsp.gov.ph';
const RELEASE_LIST = SITE + "/_api/web/lists/getByTitle('Media%20Releases%20and%20Advisories')/items";
// The newest 150 releases by ID: about four months, and at least two Monetary
// Board decisions. (A filter on the title is refused: the list is too large.)
const RELEASES_URL = RELEASE_LIST + '?$select=Id,Title,PDate&$orderby=ID%20desc&$top=150';
const releaseItemUrl = (id) => RELEASE_LIST + '(' + id + ')?$select=Id,Title,PDate,Content';
const releasePageUrl = (id) => SITE + '/SitePages/MediaAndResearch/MediaDisp.aspx?ItemId=' + id + '&MType=MediaReleases';
const TABLE34_URL = SITE + '/statistics/Prices/tab34_inf_2018_data.aspx';
const RRP_URL = SITE + '/Statistics/Financial%20System%20Accounts/BSPrates_rrp_data.aspx';
const CALENDAR_URL = SITE + "/_api/web/lists/getByTitle('Events%20Calendar')/items?$select=Title,EventDate,Category&$orderby=ID%20desc&$top=100";
// Where a person sees that calendar: the agenda on the BSP's home page.
const CALENDAR_PAGE = SITE + '/SitePages/Default.aspx';
const JSON_ACCEPT = { headers: { accept: 'application/json;odata=nometadata' } };
// The site's footer reads "All Rights Reserved": short quotes (a headline, a
// sentence, a table cell) with attribution only, as for the AIP's prices.
const LICENCE = '© Bangko Sentral ng Pilipinas, all rights reserved: short quotes with attribution only. ' +
  'A Philippine government work (RA 8293 s.176): using it for profit needs the BSP\'s prior approval.';

// The BSP reports the PSA's figure: both are named, so Your numbers, the
// Morning 5 and "Copy for report" credit the PSA.
const INFLATION_PUBLISHER = PUBLISHER + ' (source: Philippine Statistics Authority)';
const INFLATION = {
  seriesId: 'psa_cpi_headline_annual_change',
  title: 'Philippine CPI, all items, annual change (headline inflation, 2018=100)',
  licence: LICENCE + ' Inflation figures: Philippine Statistics Authority.',
};
const POLICY = {
  seriesId: 'bsp_target_rrp_rate',
  title: 'BSP target RRP rate (policy rate)',
  licence: LICENCE,
};

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTH_RE = '(' + MONTHS.join('|') + ')';
const pad2 = (n) => String(n).padStart(2, '0');
const lastDay = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate();
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

// The page changed in a way the parser does not recognise: a "blocked" state.
class SourceChanged extends Error {}
const changed = (message) => new SourceChanged(message);

function decodeEntities(s) {
  return s
    .replace(/&nbsp;/g, ' ').replace(/&rsquo;|&apos;/g, '\'').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (m, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, '&');
}
// The text a reader sees: tags removed, entities decoded, zero-width spaces
// dropped, spaces collapsed.
function textOf(html) {
  return decodeEntities(String(html).replace(/<[^>]*>/g, ' ')).replace(/[​‌‍﻿]/g, '').replace(/\s+/g, ' ').trim();
}
// The calendar date in Manila, where the BSP publishes and decides.
function manilaDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
function longDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? Number(m[3]) + ' ' + MONTHS[Number(m[2]) - 1] + ' ' + m[1] : iso;
}
function parseJson(bytes, what) {
  let data;
  try { data = JSON.parse(bytes.toString('utf8')); } catch (e) { throw changed(what + ' was not JSON'); }
  return data;
}

// ── the media releases ──────────────────────────────────────────────────────
// The list, newest first: [{ id, title, date }], date being the Manila date of
// PDate (the BSP stores midnight Manila as 16:00 UTC the day before).
function parseReleaseList(data) {
  if (!data || !Array.isArray(data.value)) throw changed('the release list has no "value" array');
  const items = data.value.map((it) => ({ id: Number(it.Id), title: String(it.Title || '').replace(/\s+/g, ' ').trim(), date: it.PDate ? manilaDate(it.PDate) : null }))
    .filter((it) => Number.isInteger(it.id) && it.title && it.date);
  if (!items.length) throw changed('the release list is empty');
  return items.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.id - a.id));
}
// One release with its text: { id, title, date, text }.
function parseReleaseItem(data) {
  if (!data || !Number.isInteger(Number(data.Id)) || typeof data.Content !== 'string') throw changed('the release has no Id or Content');
  const date = data.PDate ? manilaDate(data.PDate) : null;
  if (!date) throw changed('release ' + data.Id + ' has no date');
  return { id: Number(data.Id), title: String(data.Title || '').replace(/\s+/g, ' ').trim(), date, text: textOf(data.Content) };
}

// ── inflation ───────────────────────────────────────────────────────────────
// English headlines only (each release also appears in Filipino). Forecasts
// ("Statement on the inflation forecast for November 2026") do not match.
const NUM = '(\\d{1,2}(?:\\.\\d{1,2})?)';
const INFLATION_TITLES = [
  // "November inflation drops to 7.4 percent" (or "November 2026 inflation …")
  { re: new RegExp('^' + MONTH_RE + '(?: (\\d{4}))? (?:headline )?inflation (?:[a-z]+ ){1,3}(?:to|at) ' + NUM + ' percent$', 'i'), month: 1, year: 2, value: 3 },
  // "Inflation eases further to 6.1 percent in August" (or "… in August 2026")
  { re: new RegExp('^(?:headline )?inflation (?:[a-z]+ ){1,3}(?:to|at) ' + NUM + ' percent in ' + MONTH_RE + '(?: (\\d{4}))?$', 'i'), month: 2, year: 3, value: 1 },
];
// The newest release that reports a month's headline inflation:
// { id, title, date, month (1-12), year, valueText } or null.
function latestInflationRelease(items) {
  for (const it of items) {
    for (const t of INFLATION_TITLES) {
      const m = t.re.exec(it.title);
      if (!m) continue;
      const month = MONTHS.findIndex((name) => name.toLowerCase() === m[t.month].toLowerCase()) + 1;
      // The figure is for a month before the release: December's comes out in January.
      const relYear = Number(it.date.slice(0, 4)), relMonth = Number(it.date.slice(5, 7));
      const year = m[t.year] ? Number(m[t.year]) : month < relMonth ? relYear : relYear - 1;
      return { id: it.id, title: it.title, date: it.date, month, year, valueText: m[t.value] };
    }
  }
  return null;
}
// Table 34: { years: { 2022: column, … }, rows: { January: [cells], … } }.
// The years sit in alternate columns with blank spacers between them, and a
// month's figure is in its year's column.
function parseTable34(html) {
  if (typeof html !== 'string' || !html) throw changed('Table 34 was empty');
  const t = /<table\b[\s\S]*?<\/table>/i.exec(html);
  if (!t) throw changed('Table 34 has no table');
  const rows = [...t[0].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map((r) => [...r[1].matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((c) => textOf(c[1])));
  const all = rows.map((r) => r.join(' ')).join(' ');
  // About 15 Dec 2026 the BSP rebuilt the page: "2018=100" lost its spaces and
  // the month names moved to the second column, with the same figures.
  if (!/Table 34 Inflation Rates/.test(all) || !/2018 ?= ?100/.test(all)) throw changed('Table 34 is not "Inflation Rates, 2018 = 100"');
  if (!/Source: Philippine Statistics Authority/.test(textOf(html))) throw changed('Table 34 no longer names the Philippine Statistics Authority as its source');
  const head = rows.find((r) => !r[0] && r.filter(Boolean).length >= 2 && r.filter(Boolean).every((c) => /^\d{4}$/.test(c)));
  if (!head) throw changed('Table 34 has no row of years');
  const years = {};
  head.forEach((c, i) => { if (c) years[c] = i; });
  const out = {};
  // A month's row: its first filled cell is the month's name. Its figures stay
  // under the year heading's columns.
  rows.forEach((r) => { const label = r.find(Boolean); if (MONTHS.indexOf(label) >= 0 && r.indexOf(label) <= 1) out[label] = r; });
  if (Object.keys(out).length !== 12) throw changed('Table 34 has ' + Object.keys(out).length + ' month rows');
  return { years, rows: out };
}
// The cell for a month, or '' when the table does not show it yet.
function table34Cell(table, year, month) {
  const col = table.years[year];
  if (col == null) return '';
  return String(table.rows[MONTHS[month - 1]][col] || '').trim();
}

function inflationObservation(rel, cell, fetched) {
  const key = rel.year + '-' + pad2(rel.month);
  const from = new Date(Date.UTC(rel.year - 1, rel.month, 1)).toISOString().slice(0, 10);
  const to = key + '-' + pad2(lastDay(rel.year, rel.month));
  const monthName = MONTHS[rel.month - 1] + ' ' + rel.year;
  return {
    seriesId: INFLATION.seriesId, observationKey: key, kind: 'index', title: INFLATION.title,
    value: Number(rel.valueText), range: null, unitCode: 'pct', basisCode: 'annual_change',
    scope: { jurisdiction: 'PH', classification: 'All items CPI (2018=100), Philippines, year-on-year', period: { from, to } },
    qualifications: [{ text: 'The Philippine Statistics Authority\'s figure, as the BSP reports it on release day. The PSA\'s own site does not admit automated readers.', evidenceId: 'release' }],
    valueBindings: [{ field: 'value', token: rel.valueText, evidenceId: 'release' }],
    observationDate: to, publishedAt: rel.date, effectiveFrom: null, effectiveTo: null,
    evidence: [
      {
        evidenceId: 'release', role: 'release', url: releasePageUrl(rel.id), publisher: INFLATION_PUBLISHER,
        title: 'BSP media release, ' + longDate(rel.date) + ': ' + rel.title,
        quote: rel.title, locator: { paragraph: 'Headline' },
        asOf: rel.date, tier: 'secondary', retrievedAt: fetched.at, contentSha256: fetched.listSha256, licence: INFLATION.licence,
      },
      {
        // The value cell alone: a row also carries other years' figures.
        evidenceId: 'table', role: 'cross_check', url: TABLE34_URL, publisher: INFLATION_PUBLISHER,
        title: 'Table 34: Inflation Rates, 2018 = 100 (source: Philippine Statistics Authority)',
        quote: cell, locator: { table: 'Table 34 Inflation Rates, 2018 = 100', row: monthName },
        asOf: rel.date, tier: 'secondary', retrievedAt: fetched.at, contentSha256: fetched.tableSha256, licence: INFLATION.licence,
      },
    ],
    derivation: null, plausibilityOverride: null, captureMethod: 'api',
  };
}

// ── the policy rate ─────────────────────────────────────────────────────────
// The decision sentence, as the BSP has worded it since 2024:
//   "the Monetary Board decided to raise the BSP’s Target Reverse Repurchase
//    (RRP) Rate by 50 basis points to 5.50 percent."
//   "the Monetary Board met today and decided to maintain the policy rate at 4.25 percent."
//   "the Monetary Board decided to keep the BSP’s Target Reverse Repurchase Rate at 5.75 percent."
const DECISION = new RegExp('the Monetary Board (?:met today and )?decided to (raise|increase|hike|reduce|lower|cut|keep|maintain|retain|hold|leave) ' +
  '(?:the BSP[’\']s |the )?(?:Target Reverse Repurchase (?:\\(RRP\\) )?Rate|target RRP rate|(?:key )?policy rate)(?: unchanged| steady)?' +
  '(?: by (\\d{1,3}) basis points)? (?:to|at) (\\d{1,2}(?:\\.\\d{1,2})?) percent\\.', 'gi');
const RISE = /^(raise|increase|hike)$/i, FALL = /^(reduce|lower|cut)$/i;
// A release title worth opening to look for a decision.
const DECISION_TITLE = /\bMonetary Board\b|\bpolicy rate\b|\bRRP\b/i;

// The decision in a release: { verb, basisPoints, rateText, sentence } or null.
function parseDecision(release) {
  const found = [...release.text.matchAll(DECISION)];
  if (!found.length) return null;
  if (found.length > 1) throw changed('release ' + release.id + ' has ' + found.length + ' decision sentences');
  const m = found[0];
  const verb = m[1].toLowerCase();
  if ((RISE.test(verb) || FALL.test(verb)) !== Boolean(m[2])) throw changed('release ' + release.id + ' reads "' + m[0].slice(0, 160) + '"');
  // The quote is the decision's own sentence, from its start to "percent.".
  const from = release.text.lastIndexOf('. ', m.index);
  return { verb, basisPoints: m[2] ? Number(m[2]) : 0, rateText: m[3], sentence: release.text.slice(from < 0 ? 0 : from + 2, m.index + m[0].length) };
}

// The RRP table: [{ date, text }] for every day with a rate, oldest first, and its year.
function parseRrpTable(html) {
  if (typeof html !== 'string' || !html) throw changed('the RRP rate page was empty');
  const t = /<table\b[\s\S]*?<\/table>/i.exec(html);
  if (!t) throw changed('the RRP rate page has no table');
  const rows = [...t[0].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map((r) => [...r[1].matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((c) => textOf(c[1])));
  if (!rows.length || rows[0][0] !== 'Target Reverse Repurchase (RRP) Rate') throw changed('the table is not "Target Reverse Repurchase (RRP) Rate"');
  const head = rows.find((r) => /^\d{4}$/.test(r[0]) && r.slice(1).join(' ') === MONTHS.join(' '));
  if (!head) throw changed('the RRP table has no row of a year and twelve months');
  const year = Number(head[0]);
  const days = [];
  rows.forEach((r) => {
    if (!/^\d{1,2}$/.test(r[0]) || r.length !== 13) return;
    const day = Number(r[0]);
    r.slice(1).forEach((cell, i) => {
      if (!/^\d{1,2}\.\d{1,2}$/.test(cell)) {
        if (cell && !/^(\.\.|…)$/.test(cell)) throw changed('the RRP table\'s ' + day + ' ' + MONTHS[i] + ' reads "' + cell.slice(0, 20) + '"');
        return;
      }
      if (day > lastDay(year, i + 1)) throw changed('the RRP table has a rate on ' + day + ' ' + MONTHS[i]);
      days.push({ date: year + '-' + pad2(i + 1) + '-' + pad2(day), text: cell });
    });
  });
  return { year, days: days.sort((a, b) => (a.date < b.date ? -1 : 1)) };
}

// The Monetary Board's policy meetings on the BSP's calendar, sorted.
function parseCalendar(data) {
  if (!data || !Array.isArray(data.value)) throw changed('the events calendar has no "value" array');
  return data.value
    .filter((it) => /^(Monetary Policy Stance \(MB Meeting No\. ?\d+\)|Monetary Board Meeting No\. ?\d+)$/i.test(String(it.Title || '').replace(/\s+/g, ' ').trim()))
    .map((it) => manilaDate(it.EventDate)).filter(Boolean).sort();
}

function policyObservation(release, decision, latest, fetched) {
  return {
    seriesId: POLICY.seriesId, observationKey: release.date, kind: 'rate', title: POLICY.title,
    value: Number(decision.rateText), range: null, unitCode: 'pct_pa', basisCode: 'policy_rate_target',
    scope: { jurisdiction: 'PH', classification: 'Target reverse repurchase (RRP) rate', period: { from: release.date, to: null } },
    qualifications: [],
    valueBindings: [{ field: 'value', token: decision.rateText, evidenceId: 'release' }],
    observationDate: release.date, publishedAt: release.date, effectiveFrom: null, effectiveTo: null,
    evidence: [
      {
        evidenceId: 'release', role: 'release', url: releasePageUrl(release.id), publisher: PUBLISHER,
        title: 'BSP media release, ' + longDate(release.date) + ': ' + release.title,
        quote: decision.sentence, locator: { paragraph: 'First paragraph' },
        asOf: release.date, tier: 'primary', retrievedAt: fetched.at, contentSha256: fetched.releaseSha256, licence: POLICY.licence,
      },
      {
        // The value cell alone, for a day after the decision: the rate in force.
        evidenceId: 'table', role: 'cross_check', url: RRP_URL, publisher: PUBLISHER,
        title: 'Target Reverse Repurchase (RRP) Rate, in percent per annum',
        quote: latest.text, locator: { table: 'Target Reverse Repurchase (RRP) Rate ' + latest.date.slice(0, 4), row: longDate(latest.date) },
        asOf: latest.date, tier: 'primary', retrievedAt: fetched.at, contentSha256: fetched.tableSha256, licence: POLICY.licence,
      },
    ],
    derivation: null, plausibilityOverride: null, captureMethod: 'api',
  };
}

// ── fetching ────────────────────────────────────────────────────────────────
// The release list is read once per publisher run and shared by both series
// (the publisher passes the same fetch and time to each).
const runs = new WeakMap();
function readReleaseList(ctx) {
  const prior = runs.get(ctx.fetch);
  if (prior && prior.now === ctx.now) return prior.result;
  const result = (async () => {
    const bytes = Buffer.from(await (await ctx.fetch(RELEASES_URL, JSON_ACCEPT)).arrayBuffer());
    try { return { items: parseReleaseList(parseJson(bytes, 'the release list')), sha256: sha256(bytes) }; } catch (e) {
      if (!(e instanceof SourceChanged)) throw e;
      return { blocked: 'Not published: the BSP\'s media release list did not read as expected: ' + e.message + '.' };
    }
  })();
  runs.set(ctx.fetch, { now: ctx.now, result });
  return result;
}
const blocked = (detail, url) => ({ observations: [], status: { state: 'blocked', url: url || RELEASES_URL, detail } });

// Headline inflation: ({ fetch, now, published }) -> { observations, status }.
// published: the figure in the last release, if any. A table that cannot be read
// only matters while there is a figure to cross-check: from 15 to 20 Dec 2026
// Daybook said November's 7.4% was "not published" though it had been in the app
// since 11 December. Once the newest release's month and figure are published,
// the series keeps reading as published, and a new month is still held back.
async function fetchInflation(ctx) {
  const list = await readReleaseList(ctx);
  if (list.blocked) return blocked(list.blocked);
  const rel = latestInflationRelease(list.items);
  if (!rel) return blocked('Not published: none of the BSP\'s latest 150 media releases reports a month\'s headline inflation.');
  const tableBytes = Buffer.from(await (await ctx.fetch(TABLE34_URL)).arrayBuffer());
  let table;
  try { table = parseTable34(tableBytes.toString('utf8')); } catch (e) {
    if (!(e instanceof SourceChanged)) throw e;
    const have = ctx.published;
    if (have && have.observationKey === rel.year + '-' + pad2(rel.month) && have.value === Number(rel.valueText)) return { observations: [] };
    return blocked('Not published: the BSP\'s Table 34 did not read as expected: ' + e.message + '.', TABLE34_URL);
  }
  const cell = table34Cell(table, rel.year, rel.month);
  // Released, but not in the table yet: held for the day.
  if (!cell) return { observations: [], status: { keep: true } };
  if (!/^-?\d{1,2}\.\d$/.test(cell) || Number(cell) !== Number(rel.valueText)) {
    return blocked('Not published: the BSP\'s release says ' + rel.valueText + ' percent for ' + MONTHS[rel.month - 1] + ' ' + rel.year +
      ' but its Table 34 shows "' + cell.slice(0, 20) + '".', TABLE34_URL);
  }
  return { observations: [inflationObservation(rel, cell, { at: ctx.now, listSha256: list.sha256, tableSha256: sha256(tableBytes) })] };
}

// The policy rate: ({ fetch, now }) -> { observations, status }.
async function fetchPolicyRate(ctx) {
  const list = await readReleaseList(ctx);
  if (list.blocked) return blocked(list.blocked);
  // The newest release that holds a decision sentence. Titles vary ("Monetary
  // Board maintains vigilance against inflation risks" was a hold), so the
  // candidates are opened, newest first, at most eight of them.
  let release = null, decision = null, releaseBytes = null;
  for (const it of list.items.filter((x) => DECISION_TITLE.test(x.title)).slice(0, 8)) {
    const bytes = Buffer.from(await (await ctx.fetch(releaseItemUrl(it.id), JSON_ACCEPT)).arrayBuffer());
    try {
      const r = parseReleaseItem(parseJson(bytes, 'release ' + it.id));
      const d = parseDecision(r);
      if (d) { release = r; decision = d; releaseBytes = bytes; break; }
    } catch (e) {
      if (!(e instanceof SourceChanged)) throw e;
      return blocked('Not published: a BSP media release did not read as expected: ' + e.message + '.', releasePageUrl(it.id));
    }
  }
  if (!release) return blocked('Not published: none of the BSP\'s latest media releases holds a Monetary Board policy decision.');

  // The next decision day. A calendar that does not read as expected only
  // means no expected date; a failed fetch holds everything for today.
  const calendarBytes = Buffer.from(await (await ctx.fetch(CALENDAR_URL, JSON_ACCEPT)).arrayBuffer());
  let next = null;
  try { next = parseCalendar(parseJson(calendarBytes, 'the events calendar')).find((day) => day > release.date) || null; } catch (e) {
    if (!(e instanceof SourceChanged)) throw e;
  }
  if (next && manilaDate(ctx.now) > next) {
    return { observations: [], status: { state: 'overdue', expectedBy: next, url: CALENDAR_PAGE,
      detail: 'The BSP\'s calendar has a Monetary Board policy meeting on ' + next + '; its latest policy release is from ' + release.date + '.' } };
  }

  const tableBytes = Buffer.from(await (await ctx.fetch(RRP_URL)).arrayBuffer());
  let table;
  try { table = parseRrpTable(tableBytes.toString('utf8')); } catch (e) {
    if (!(e instanceof SourceChanged)) throw e;
    return blocked('Not published: the BSP\'s RRP rate table did not read as expected: ' + e.message + '.', RRP_URL);
  }
  const latest = table.days[table.days.length - 1];
  // Decided, but not yet in force in the table: held for the day.
  if (!latest || latest.date <= release.date) return { observations: [], status: { keep: true } };
  const rate = Number(decision.rateText);
  if (Number(latest.text) !== rate) {
    return blocked('Not published: the BSP\'s release of ' + release.date + ' sets ' + decision.rateText + ' percent but its RRP table shows ' +
      latest.text + ' on ' + latest.date + '.', RRP_URL);
  }
  // The rate before the decision, when this year's table shows it, must agree
  // with the move the release describes.
  const before = table.days.filter((d) => d.date <= release.date).pop();
  if (before) {
    const sign = RISE.test(decision.verb) ? 1 : FALL.test(decision.verb) ? -1 : 0;
    const moved = Math.round((rate - Number(before.text)) * 100);
    if (moved !== sign * decision.basisPoints) {
      return blocked('Not published: the BSP\'s release of ' + release.date + ' says "' + decision.verb + (decision.basisPoints ? ' by ' + decision.basisPoints + ' basis points' : '') +
        '" but its RRP table moved from ' + before.text + ' to ' + latest.text + '.', RRP_URL);
    }
  }
  const obs = policyObservation(release, decision, latest, { at: ctx.now, releaseSha256: sha256(releaseBytes), tableSha256: sha256(tableBytes) });
  const status = next ? { expectedBy: next, url: CALENDAR_PAGE, detail: 'Next: a Monetary Board policy meeting, on the BSP\'s calendar for ' + next + '.' } : undefined;
  return { observations: [obs], status };
}

module.exports = {
  PUBLISHER, INFLATION_PUBLISHER, SITE, INFLATION, POLICY, LICENCE, RELEASES_URL, TABLE34_URL, RRP_URL, CALENDAR_URL, CALENDAR_PAGE, releaseItemUrl, releasePageUrl,
  parseReleaseList, parseReleaseItem, latestInflationRelease, parseTable34, table34Cell, parseDecision, parseRrpTable, parseCalendar,
  inflationObservation, policyObservation, fetchInflation, fetchPolicyRate, manilaDate, SourceChanged,
};
