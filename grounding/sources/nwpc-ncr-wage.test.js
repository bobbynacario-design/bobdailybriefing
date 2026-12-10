'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { produce, formatValue } = require('../producer');
const REGISTRY = require('../series');
const ncr = require('./nwpc-ncr-wage');

// Verbatim fragments of https://nwpc.dole.gov.ph/ncr/ (fetched 2026-12-10 with
// Daybook's user agent): the title and the NCR rates section. Public domain.
const PAGE = fs.readFileSync(path.join(__dirname, 'fixtures', 'nwpc-ncr-2026-12-10.html'), 'utf8');
const NOW = '2026-12-10T21:20:00Z';
const series = REGISTRY.find((s) => s.seriesId === ncr.SERIES_ID);

function source(body) {
  const calls = [];
  const fetch = async (url) => {
    calls.push(url);
    if (typeof body === 'number') throw Object.assign(new Error('HTTP ' + body + ' from ' + url), { status: body, url });
    return { ok: true, arrayBuffer: async () => Buffer.from(body, 'utf8') };
  };
  return { fetch, calls };
}
function runWith(previous, out, now) {
  return produce({ previous, registry: [series], observations: out.observations, seriesStatus: out.status ? { [series.seriesId]: out.status } : {}, now, producerCommit: 'test' });
}
function asPrevious(result) {
  const f = result.release.files, d = result.release.dir;
  return { sequence: result.release.sequence, fileTexts: { 'facts.json': f[d + '/facts.json'], 'watch.json': f[d + '/watch.json'], 'insights.json': f[d + '/insights.json'] },
    facts: JSON.parse(f[d + '/facts.json']).records, watch: JSON.parse(f[d + '/watch.json']).records, insights: JSON.parse(f[d + '/insights.json']).records };
}
// The current order rewritten as a later one would read: the order and its
// dates, and the non-agriculture rate (the first ₱755.00 is that row's cell).
function nextOrder(page) {
  return page.replace('Per Wage Order No. NCR-28', 'Per Wage Order No. NCR-29').replace('(Effective: 26 September 2026)', '(Effective: 20 January 2027)')
    .replace('Issued on 07 September 2026; published on 11 September 2026', 'Issued on 22 December 2026; published on 4 January 2027')
    .replace(/(Non-Agriculture[\s\S]*?)₱755\.00/, (m, before) => before + '₱780.00');
}

test('the NCR page reads as the board publishes it', () => {
  assert.deepEqual(ncr.parsePage(PAGE), {
    order: 'NCR-28', effective: '2026-09-26', published: '2026-09-11', issued: '2026-09-07', valueText: '755.00', cellText: '₱755.00',
    pageTitle: 'NCR – National Wages and Productivity Commission',
  });
});

test('the current rate becomes a fact-verified, plausible record in pesos per day', async () => {
  const src = source(PAGE);
  const out = await ncr.fetchNcrWage({ fetch: src.fetch, now: NOW });
  assert.deepEqual(src.calls, [ncr.PAGE_URL]);
  const o = out.observations[0];
  assert.deepEqual([o.observationKey, o.value, o.unitCode, o.basisCode, o.kind, o.scope.jurisdiction, o.publishedAt, o.effectiveFrom, o.effectiveTo],
    ['2026-09-26', 755, 'php_per_day', 'statutory_rate', 'award_wage', 'PH', '2026-09-11', '2026-09-26', null]);
  assert.equal(o.scope.classification, 'Non-agriculture, National Capital Region, Wage Order No. NCR-28');
  assert.deepEqual(o.evidence.map((e) => [e.role, e.url, e.quote, e.locator]), [
    ['release', ncr.PAGE_URL, '₱755.00', { table: 'Current Daily Minimum Wage Rates (Wage Order No. NCR-28)', row: 'Non-Agriculture' }],
  ]);
  assert.ok(o.evidence[0].licence.length <= 300 && /public domain/i.test(o.evidence[0].licence));
  assert.equal(formatValue(o), '₱755.00/day');

  const r = runWith(null, out, NOW);
  assert.deepEqual(r.skipped, []);
  assert.equal(r.snapshot.facts[0].recordId, 'rtwpb_ncr_minimum_wage_non_agriculture@2026-09-26#r1');
  // No second source: source-linked and fact-verified, not cross-checked.
  assert.deepEqual(r.validation.results[0].checks, { sourceLinked: true, factVerified: true, crossChecked: false, plausible: true });
  assert.equal(r.changes[0].summary, 'NCR daily minimum wage, non-agriculture (Metro Manila): ₱755.00/day (2026-09-26)');
  // Read again the next day: no release.
  assert.equal(runWith(asPrevious(r), await ncr.fetchNcrWage({ fetch: source(PAGE).fetch, now: '2026-12-11T21:20:00Z' }), '2026-12-11T21:20:00Z').changed, false);
});

test('a later wage order supersedes the current one', async () => {
  const first = runWith(null, await ncr.fetchNcrWage({ fetch: source(PAGE).fetch, now: NOW }), NOW);
  const now = '2027-01-20T21:20:00Z';
  const out = await ncr.fetchNcrWage({ fetch: source(nextOrder(PAGE)).fetch, now });
  assert.deepEqual([out.observations[0].observationKey, out.observations[0].value, out.observations[0].publishedAt], ['2027-01-20', 780, '2027-01-04']);
  const next = runWith(asPrevious(first), out, now);
  const byId = Object.fromEntries(next.snapshot.facts.map((f) => [f.recordId, f]));
  assert.equal(byId['rtwpb_ncr_minimum_wage_non_agriculture@2026-09-26#r1'].lifecycle, 'superseded');
  assert.equal(byId['rtwpb_ncr_minimum_wage_non_agriculture@2027-01-20#r1'].supersedes, 'rtwpb_ncr_minimum_wage_non_agriculture@2026-09-26#r1');
  assert.equal(next.changes[0].summary, 'NCR daily minimum wage, non-agriculture (Metro Manila): ₱755.00/day → ₱780.00/day (2026-09-26 → 2027-01-20)');
});

test('a page that does not read as expected is blocked, and publishes nothing', async () => {
  const cases = [
    [PAGE.replace(/<title>[\s\S]*?<\/title>/, '<title>Page not found</title>'), /the page title is "Page not found"/],
    [PAGE.replace('Non-Agriculture', 'Non-agricultural sector'), /0 Non-Agriculture rows/],
    [PAGE.replace(/(Non-Agriculture[\s\S]*?)₱755\.00/, (m, before) => before + '₱755'), /the Non-Agriculture rate reads "₱755"/],
    [PAGE.replace('(Effective: 26 September 2026)', '(Effective upon publication)'), /the rates are introduced as/],
    [PAGE.replace('published on 11 September 2026', 'published on 11 October 2026'), /was published on 2026-10-11 but takes effect on 2026-09-26/],
    [PAGE.replace('<strong>Daily Minimum Wage Rates</strong>', '<strong>New Rates</strong>'), /the rates table's columns are/],
  ];
  for (const [page, pattern] of cases) {
    const out = await ncr.fetchNcrWage({ fetch: source(page).fetch, now: NOW });
    assert.deepEqual(out.observations, [], String(pattern));
    assert.equal(out.status.state, 'blocked');
    assert.match(out.status.detail, pattern);
  }
  // A refusal is the publisher's to report: the fetch throws.
  await assert.rejects(ncr.fetchNcrWage({ fetch: source(403).fetch, now: NOW }), /HTTP 403/);
});

test('the registry carries the series, inside its bounds', () => {
  assert.deepEqual([series.capture, series.cadenceHours, series.freshnessDays, series.fetch], ['page', 12, 450, ncr.fetchNcrWage]);
  assert.ok(755 >= series.bounds.min && 755 <= series.bounds.max && 85 <= series.bounds.maxChange);
});
