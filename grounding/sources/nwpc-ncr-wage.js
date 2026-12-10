'use strict';
// The NCR daily minimum wage, non-agriculture: the Philippine counterpart in
// Your numbers to the FWO award rate. Read each day from the National Wages and
// Productivity Commission's page for the Regional Tripartite Wages and
// Productivity Board - NCR, whose "Current Daily Minimum Wage Rates" table
// names the wage order in force and its effective date. The site states that
// all its content is in the public domain.
//
// One observation per wage order (keyed by its effective date): a new order,
// or a tranche the board moves into the current table, supersedes the last.
// There is no second source to cross-check against: the wage orders themselves
// are PDFs, so the figure is source-linked and fact-verified, not cross-checked.
// No dependencies.
//
// Fails closed. Anything the parser does not recognise is a "blocked" watch
// state that says what it saw, and nothing is published. A failed fetch holds
// the figure for the day (an ordinary thrown error).

const crypto = require('crypto');

const SERIES_ID = 'rtwpb_ncr_minimum_wage_non_agriculture';
const TITLE = 'NCR daily minimum wage, non-agriculture (Metro Manila)';
const PUBLISHER = 'National Wages and Productivity Commission (RTWPB-NCR)';
const PAGE_URL = 'https://nwpc.dole.gov.ph/ncr/';
const LICENCE = 'Public domain: "All content is in the public domain unless otherwise stated" (NWPC website; RA 8293 s.176). ' +
  'Source: National Wages and Productivity Commission, Regional Tripartite Wages and Productivity Board - NCR.';
const HEADING = 'CURRENT DAILY MINIMUM WAGE RATES';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const pad2 = (n) => String(n).padStart(2, '0');
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

class SourceChanged extends Error {}
const changed = (message) => new SourceChanged(message);

function decodeEntities(s) {
  return s
    .replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (m, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, '&');
}
function textOf(html) {
  return decodeEntities(String(html).replace(/<[^>]*>/g, ' ')).replace(/[​﻿]/g, '').replace(/\s+/g, ' ').trim();
}
// "26 September 2026" -> "2026-09-26", or null.
function isoFromDayMonthYear(text) {
  const m = /^(\d{1,2}) ([A-Z][a-z]+) (\d{4})$/.exec(String(text).trim());
  if (!m) return null;
  const i = MONTHS.indexOf(m[2]);
  if (i < 0) return null;
  const iso = m[3] + '-' + pad2(i + 1) + '-' + pad2(m[1]);
  const d = new Date(iso + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso ? iso : null;
}

// Read the NCR page. Returns { order, effective, published, issued, valueText, pageTitle }
// or throws SourceChanged.
function parsePage(html) {
  if (typeof html !== 'string' || !html) throw changed('the page was empty');
  const t = /<title>([\s\S]*?)<\/title>/.exec(html);
  const pageTitle = t ? textOf(t[1]) : '';
  if (!/^NCR\b/.test(pageTitle) || !/National Wages and Productivity Commission/.test(pageTitle)) throw changed('the page title is "' + pageTitle.slice(0, 80) + '"');
  // The heading appears twice: once in the page's menu, once over the table.
  const heads = [...html.matchAll(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/g)].filter((m) => textOf(m[1]) === HEADING);
  if (heads.length !== 1) throw changed('the page has ' + heads.length + ' "' + HEADING + '" headings');
  const after = html.slice(heads[0].index + heads[0][0].length);
  const tableAt = after.search(/<table\b/);
  if (tableAt < 0) throw changed('no table follows "' + HEADING + '"');
  const intro = textOf(after.slice(0, tableAt));
  if (!/^NATIONAL CAPITAL REGION \(NCR\)/.test(intro)) throw changed('the rates are introduced as "' + intro.slice(0, 80) + '"');
  const order = /Per Wage Order No\. (NCR-\d{1,3})\b/.exec(intro);
  const eff = /\(Effective: (\d{1,2} [A-Z][a-z]+ \d{4})\)/.exec(intro);
  if (!order || !eff) throw changed('the rates are introduced as "' + intro.slice(0, 120) + '"');
  const effective = isoFromDayMonthYear(eff[1]);
  if (!effective) throw changed('the effective date reads "' + eff[1] + '"');

  const tableEnd = after.indexOf('</table>', tableAt);
  if (tableEnd < 0) throw changed('the rates table does not end');
  const rows = [...after.slice(tableAt, tableEnd).matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)].map((r) => [...r[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map((c) => textOf(c[1])));
  if (!rows.length || rows[0].length !== 4 || rows[0][0] !== 'Sectors/Industry' || rows[0][3] !== 'Daily Minimum Wage Rates') {
    throw changed('the rates table\'s columns are "' + (rows[0] || []).join(' | ').slice(0, 120) + '"');
  }
  const non = rows.filter((r) => r[0] === 'Non-Agriculture');
  if (non.length !== 1 || non[0].length !== 4) throw changed('the rates table has ' + non.length + ' Non-Agriculture rows');
  const value = /^₱ ?(\d{3,4}\.\d{2})$/.exec(non[0][3]);
  if (!value) throw changed('the Non-Agriculture rate reads "' + non[0][3].slice(0, 30) + '"');

  // The order's own footnote, before the next order's heading: "Issued on 07
  // September 2026; published on 11 September 2026 at Daily Tribune."
  const rest = textOf(after.slice(tableEnd, tableEnd + 6000));
  const nextOrder = rest.search(/Per Wage Order No\./);
  const foot = nextOrder < 0 ? rest : rest.slice(0, nextOrder);
  const dates = /Issued on (\d{1,2} [A-Z][a-z]+ \d{4}); published on (\d{1,2} [A-Z][a-z]+ \d{4})/.exec(foot);
  const issued = dates && isoFromDayMonthYear(dates[1]);
  const published = dates && isoFromDayMonthYear(dates[2]);
  if (!issued || !published) throw changed('the wage order\'s footnote does not say when it was issued and published');
  if (published < issued || published > effective) throw changed('Wage Order No. ' + order[1] + ' was published on ' + published + ' but takes effect on ' + effective);
  return { order: order[1], effective, published, issued, valueText: value[1], cellText: non[0][3], pageTitle };
}

function observation(page, fetched) {
  return {
    seriesId: SERIES_ID, observationKey: page.effective, kind: 'award_wage', title: TITLE,
    value: Number(page.valueText), range: null, unitCode: 'php_per_day', basisCode: 'statutory_rate',
    scope: { jurisdiction: 'PH', classification: 'Non-agriculture, National Capital Region, Wage Order No. ' + page.order, period: { from: page.effective, to: null } },
    qualifications: [{ text: 'The basic daily minimum wage for non-agriculture workers in the 16 cities and the municipality of Pateros. Lower rates apply to agriculture and to small service, retail and manufacturing establishments.', evidenceId: 'page' }],
    valueBindings: [{ field: 'value', token: page.valueText, evidenceId: 'page' }],
    observationDate: page.effective, publishedAt: page.published, effectiveFrom: page.effective, effectiveTo: null,
    evidence: [
      {
        evidenceId: 'page', role: 'release', url: PAGE_URL, publisher: PUBLISHER,
        title: 'RTWPB-NCR: Current Daily Minimum Wage Rates, National Capital Region, per Wage Order No. ' + page.order,
        quote: page.cellText, locator: { table: 'Current Daily Minimum Wage Rates (Wage Order No. ' + page.order + ')', row: 'Non-Agriculture' },
        asOf: page.published, tier: 'primary', retrievedAt: fetched.at, contentSha256: fetched.pageSha256, licence: LICENCE,
      },
    ],
    derivation: null, plausibilityOverride: null, captureMethod: 'page',
  };
}

// The registry's fetch: ({ fetch, now }) -> { observations, status }.
async function fetchNcrWage(ctx) {
  const bytes = Buffer.from(await (await ctx.fetch(PAGE_URL)).arrayBuffer());
  let page;
  try { page = parsePage(bytes.toString('utf8')); } catch (e) {
    if (!(e instanceof SourceChanged)) throw e;
    return { observations: [], status: { state: 'blocked', url: PAGE_URL, detail: 'Not published: the NWPC\'s NCR page did not read as expected: ' + e.message + '.' } };
  }
  return { observations: [observation(page, { at: ctx.now, pageSha256: sha256(bytes) })] };
}

module.exports = { SERIES_ID, TITLE, PUBLISHER, PAGE_URL, LICENCE, parsePage, observation, fetchNcrWage, SourceChanged };
