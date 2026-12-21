'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { produce } = require('../producer');
const REGISTRY = require('../series');
const bsp = require('./bsp');

// Verbatim responses from the BSP's website (fetched 2026-12-10 with Daybook's
// user agent): the media release list and seven releases, the events calendar,
// Table 34 and the RRP rate table. © Bangko Sentral ng Pilipinas.
const fixture = (name) => fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8');
const LIST = fixture('bsp-media-releases-2026-12-10.json');
const TABLE34 = fixture('bsp-tab34-inf-2018-data-2026-12-10.html');
// Table 34 as the BSP rebuilt it about 15 Dec 2026, fetched 2026-12-21 with
// Daybook's user agent: the same figures in a new layout.
const TABLE34_REBUILT = fixture('bsp-tab34-inf-2018-data-2026-12-21.html');
const RRP = fixture('bsp-rrp-data-2026-12-10.html');
const CALENDAR = fixture('bsp-events-calendar-2026-12-10.json');
const RELEASES = [8168, 8133, 8115, 8120, 7853, 7424, 7767];
const release = (id) => fixture('bsp-mr-' + id + '.json');
const NOW = '2026-12-10T21:20:00Z'; // 05:20 Manila on 11 December, the morning run

// Table 34 with one month's 2026 figure set (or blanked): the 2026 column is
// the eleventh cell of a month's row.
function withTable34Cell(month, value) {
  return TABLE34.replace(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi, (row) => {
    if (!new RegExp('>\\s*' + month + '\\s*<').test(row)) return row;
    let i = -1;
    return row.replace(/<td\b([^>]*)>([\s\S]*?)<\/td>/gi, (cell, attrs) => (++i === 10 ? '<td' + attrs + '>' + value + '</td>' : cell));
  });
}
// The RRP table with one day's cell set: a day's row holds its day, then the
// twelve months' cells.
function withRrpCell(day, month, value, base) {
  return (base || RRP).replace(new RegExp('(<tr\\b[^>]*>\\s*<td\\b[^>]*>(?:<[^>]+>|\\s)*' + day + '(?:<[^>]+>|\\s)*<\\/td>)([\\s\\S]*?)(<\\/tr>)', 'i'), (m, head, cells, end) => {
    let i = -1;
    return head + cells.replace(/<td\b([^>]*)>([\s\S]*?)<\/td>/gi, (cell, attrs) => (++i === month - 1 ? '<td' + attrs + '>' + value + '</td>' : cell)) + end;
  });
}
// The release list with a release added at the top.
function withRelease(id, title, pdate) {
  const data = JSON.parse(LIST);
  data.value.unshift({ Id: id, Title: title, PDate: pdate, ID: id });
  return JSON.stringify(data);
}
const item = (id, title, pdate, html) => JSON.stringify({ Id: id, Title: title, PDate: pdate, Content: '<div class="ExternalClass"><p>​' + html + '</p></div>', ID: id });

// A mock of the publisher's fetchWithIdentity: throws on HTTP errors.
function source(extra) {
  const pages = { [bsp.RELEASES_URL]: LIST, [bsp.TABLE34_URL]: TABLE34, [bsp.RRP_URL]: RRP, [bsp.CALENDAR_URL]: CALENDAR };
  RELEASES.forEach((id) => { pages[bsp.releaseItemUrl(id)] = release(id); });
  Object.assign(pages, extra || {});
  const calls = [];
  const fetch = async (url, init) => {
    calls.push(url);
    const body = pages[url];
    if (typeof body === 'number') throw Object.assign(new Error('HTTP ' + body + ' from ' + url), { status: body, url });
    if (body === undefined) throw Object.assign(new Error('HTTP 404 from ' + url), { status: 404, url });
    if (/_api\//.test(url)) assert.equal(init && init.headers && init.headers.accept, 'application/json;odata=nometadata', 'the lists are asked for JSON');
    return { ok: true, arrayBuffer: async () => Buffer.from(body, 'utf8') };
  };
  return { fetch, calls };
}
const inflationSeries = REGISTRY.find((s) => s.seriesId === bsp.INFLATION.seriesId);
const policySeries = REGISTRY.find((s) => s.seriesId === bsp.POLICY.seriesId);
function runWith(series, previous, out, now) {
  return produce({ previous, registry: [series], observations: out.observations, seriesStatus: out.status ? { [series.seriesId]: out.status } : {}, now, producerCommit: 'test' });
}
function asPrevious(result) {
  const f = result.release.files, d = result.release.dir;
  return { sequence: result.release.sequence, fileTexts: { 'facts.json': f[d + '/facts.json'], 'watch.json': f[d + '/watch.json'], 'insights.json': f[d + '/insights.json'] },
    facts: JSON.parse(f[d + '/facts.json']).records, watch: JSON.parse(f[d + '/watch.json']).records, insights: JSON.parse(f[d + '/insights.json']).records };
}

test('the release list, releases, tables and calendar read as the BSP publishes them', () => {
  const items = bsp.parseReleaseList(JSON.parse(LIST));
  assert.equal(items.length, 150);
  // Newest first by publication date in Manila, then by ID.
  assert.deepEqual(items.slice(0, 2).map((x) => [x.id, x.date]), [[8180, '2026-12-10'], [8179, '2026-12-10']]);
  // March's Filipino release (8085) was added in October with a high ID: it sorts by its date.
  const at = (id) => items.findIndex((x) => x.id === id);
  assert.deepEqual(items[at(8085)].date, '2026-04-07');
  assert.ok(at(8085) > at(8053), 'after August\'s release (8053, 4 September)');
  assert.deepEqual(bsp.latestInflationRelease(items), { id: 8168, title: 'November inflation drops to 7.4 percent', date: '2026-12-04', month: 11, year: 2026, valueText: '7.4' });

  const t34 = bsp.parseTable34(TABLE34);
  assert.deepEqual(Object.keys(t34.years), ['2022', '2023', '2024', '2025', '2026']);
  assert.equal(bsp.table34Cell(t34, 2026, 11), '7.4');
  assert.equal(bsp.table34Cell(t34, 2023, 1), '8.7');
  assert.equal(bsp.table34Cell(t34, 2026, 12), '', 'December 2026 is not out yet');
  assert.equal(bsp.table34Cell(t34, 2027, 1), '', 'a year the table does not have');

  const decision = (id) => bsp.parseDecision(bsp.parseReleaseItem(JSON.parse(release(id))));
  const rise = decision(8115);
  assert.deepEqual([rise.verb, rise.basisPoints, rise.rateText], ['raise', 50, '5.50']);
  assert.equal(rise.sentence, 'At its monetary policy meeting today, the Monetary Board decided to raise the BSP’s Target Reverse Repurchase (RRP) Rate by 50 basis points to 5.50 percent.');
  // Holds are worded three ways; an off-cycle hold's title names no rate.
  assert.deepEqual(['verb', 'basisPoints', 'rateText'].map((k) => decision(7853)[k]), ['maintain', 0, '4.25']);
  assert.equal(decision(7853).sentence, 'As a data-driven monetary authority, and in light of fast-changing developments and uncertain economic conditions, the Monetary Board met today and decided to maintain the policy rate at 4.25 percent.');
  assert.deepEqual(['verb', 'basisPoints', 'rateText'].map((k) => decision(7424)[k]), ['keep', 0, '5.75']);
  assert.deepEqual(['verb', 'basisPoints', 'rateText'].map((k) => decision(7767)[k]), ['reduce', 25, '4.50']);
  assert.equal(decision(8120), null, 'a Monetary Board release that is not a policy decision');
  assert.equal(decision(8168), null);

  const rrp = bsp.parseRrpTable(RRP);
  assert.equal(rrp.year, 2026);
  assert.deepEqual(rrp.days.slice(-1)[0], { date: '2026-12-10', text: '5.50' });
  assert.deepEqual(rrp.days.filter((d) => d.date === '2026-10-22' || d.date === '2026-10-23'), [{ date: '2026-10-22', text: '5.00' }, { date: '2026-10-23', text: '5.50' }]);
  assert.deepEqual(bsp.parseCalendar(JSON.parse(CALENDAR)), ['2026-10-22', '2026-12-17']);
});

test('November inflation becomes a fact-verified, cross-checked, plausible record', async () => {
  const src = source();
  const out = await bsp.fetchInflation({ fetch: src.fetch, now: NOW });
  assert.deepEqual(src.calls, [bsp.RELEASES_URL, bsp.TABLE34_URL]);
  assert.equal(out.status, undefined);
  const o = out.observations[0];
  assert.deepEqual([o.observationKey, o.value, o.unitCode, o.basisCode, o.kind, o.scope.jurisdiction, o.publishedAt, o.observationDate, o.scope.period],
    ['2026-11', 7.4, 'pct', 'annual_change', 'index', 'PH', '2026-12-04', '2026-11-30', { from: '2025-12-01', to: '2026-11-30' }]);
  assert.deepEqual(o.evidence.map((e) => [e.role, e.url, e.quote, e.tier]), [
    ['release', bsp.releasePageUrl(8168), 'November inflation drops to 7.4 percent', 'secondary'],
    ['cross_check', bsp.TABLE34_URL, '7.4', 'secondary'],
  ]);
  assert.ok(o.evidence.every((e) => e.licence === bsp.INFLATION.licence && e.licence.length <= 300 && /Philippine Statistics Authority/.test(e.licence)));
  assert.ok(o.evidence.every((e) => e.publisher === 'Bangko Sentral ng Pilipinas (source: Philippine Statistics Authority)'));

  const r = runWith(inflationSeries, null, out, NOW);
  assert.deepEqual(r.skipped, []);
  assert.equal(r.snapshot.facts[0].recordId, 'psa_cpi_headline_annual_change@2026-11#r1');
  assert.deepEqual(r.validation.results[0].checks, { sourceLinked: true, factVerified: true, crossChecked: true, plausible: true });
  assert.equal(r.changes[0].summary, 'Philippine CPI, all items, annual change (headline inflation, 2018=100): 7.4% (2026-11)');
  assert.deepEqual([r.snapshot.watch[0].state, r.snapshot.watch[0].detail], ['published', 'Latest: 7.4% (2026-11), published 2026-12-04.']);
  // The same figure read again cuts no release.
  assert.equal(runWith(inflationSeries, asPrevious(r), await bsp.fetchInflation({ fetch: source().fetch, now: '2026-12-11T21:20:00Z' }), '2026-12-11T21:20:00Z').changed, false);
});

test('December\'s figure, released in January, supersedes November\'s', async () => {
  const first = runWith(inflationSeries, null, await bsp.fetchInflation({ fetch: source().fetch, now: NOW }), NOW);
  const now = '2027-01-05T21:20:00Z';
  const src = source({
    [bsp.RELEASES_URL]: withRelease(8250, 'December inflation eases to 7.0 percent', '2027-01-04T16:00:00Z'),
    [bsp.TABLE34_URL]: withTable34Cell('December', '7.0'),
  });
  const out = await bsp.fetchInflation({ fetch: src.fetch, now });
  assert.deepEqual([out.observations[0].observationKey, out.observations[0].value, out.observations[0].publishedAt], ['2026-12', 7, '2027-01-05']);
  const next = runWith(inflationSeries, asPrevious(first), out, now);
  const byId = Object.fromEntries(next.snapshot.facts.map((f) => [f.recordId, f]));
  assert.equal(byId['psa_cpi_headline_annual_change@2026-11#r1'].lifecycle, 'superseded');
  assert.equal(byId['psa_cpi_headline_annual_change@2026-12#r1'].supersedes, 'psa_cpi_headline_annual_change@2026-11#r1');
  assert.deepEqual(next.validation.results.find((x) => x.recordId === 'psa_cpi_headline_annual_change@2026-12#r1').checks,
    { sourceLinked: true, factVerified: true, crossChecked: true, plausible: true });
});

test('a release Table 34 does not show yet is held quietly; a disagreement is blocked', async () => {
  const pending = await bsp.fetchInflation({ fetch: source({ [bsp.TABLE34_URL]: withTable34Cell('November', '') }).fetch, now: NOW });
  assert.deepEqual(pending, { observations: [], status: { keep: true } });
  const differs = await bsp.fetchInflation({ fetch: source({ [bsp.TABLE34_URL]: withTable34Cell('November', '7.5') }).fetch, now: NOW });
  assert.deepEqual(differs.observations, []);
  assert.equal(differs.status.state, 'blocked');
  assert.equal(differs.status.detail, 'Not published: the BSP\'s release says 7.4 percent for November 2026 but its Table 34 shows "7.5".');
  const noSource = await bsp.fetchInflation({ fetch: source({ [bsp.TABLE34_URL]: TABLE34.replace('Source: Philippine Statistics Authority', 'Source: BSP') }).fetch, now: NOW });
  assert.match(noSource.status.detail, /no longer names the Philippine Statistics Authority/);
  const noList = await bsp.fetchInflation({ fetch: source({ [bsp.RELEASES_URL]: '<html>Access denied</html>' }).fetch, now: NOW });
  assert.deepEqual([noList.status.state, noList.status.detail], ['blocked', 'Not published: the BSP\'s media release list did not read as expected: the release list was not JSON.']);
  // A refusal is the publisher's to report: the fetch throws.
  await assert.rejects(bsp.fetchInflation({ fetch: source({ [bsp.TABLE34_URL]: 403 }).fetch, now: NOW }), /HTTP 403/);
});

test('Table 34 as the BSP rebuilt it in December reads the same figures as before', async () => {
  const before = bsp.parseTable34(TABLE34), after = bsp.parseTable34(TABLE34_REBUILT);
  for (const year of [2022, 2023, 2024, 2025]) for (let month = 1; month <= 12; month++) {
    assert.equal(bsp.table34Cell(after, year, month), bsp.table34Cell(before, year, month), year + '-' + month);
  }
  assert.equal(bsp.table34Cell(after, 2026, 11), '7.4');
  assert.equal(bsp.table34Cell(after, 2026, 12), '', 'December not out yet');
  const out = await bsp.fetchInflation({ fetch: source({ [bsp.TABLE34_URL]: TABLE34_REBUILT }).fetch, now: '2026-12-20T21:20:00Z' });
  assert.deepEqual([out.status, out.observations[0].observationKey, out.observations[0].value], [undefined, '2026-11', 7.4]);
  // Still fails closed: another base year, or no source line.
  assert.throws(() => bsp.parseTable34(TABLE34_REBUILT.replace('2018=100', '2025=100')), /not "Inflation Rates, 2018 = 100"/);
  assert.throws(() => bsp.parseTable34(TABLE34_REBUILT.replace(/Source:\s+Philippine Statistics Authority/, 'Source: BSP')), /Philippine Statistics Authority/);
});

// 15-20 Dec 2026: the publisher got a page without Table 34's heading, and a
// figure published on 11 December read as "not published".
test('an unreadable Table 34 does not unpublish the month already published, and still holds back a new one', async () => {
  const first = runWith(inflationSeries, null, await bsp.fetchInflation({ fetch: source().fetch, now: NOW }), NOW);
  const published = first.snapshot.facts[0];
  const broken = { [bsp.TABLE34_URL]: '<html><table><tr><td>Maintenance</td></tr></table></html>' };
  // The state it was in: the same figure, marked blocked by an earlier run.
  const day1 = '2026-12-15T14:58:00Z', day2 = '2026-12-20T21:20:00Z';
  const was = runWith(inflationSeries, asPrevious(first), await bsp.fetchInflation({ fetch: source(broken).fetch, now: day1 }), day1);
  assert.equal(was.snapshot.watch[0].state, 'blocked', 'without the published figure it cannot tell');
  const out = await bsp.fetchInflation({ fetch: source(broken).fetch, now: day2, published });
  assert.deepEqual(out, { observations: [] });
  const next = runWith(inflationSeries, asPrevious(was), out, day2);
  assert.deepEqual([next.snapshot.watch[0].state, next.snapshot.watch[0].detail], ['published', 'Latest: 7.4% (2026-11), published 2026-12-04.']);
  assert.equal(next.snapshot.facts.length, 1, 'the figure itself is untouched');
  // December comes out and the table still cannot be read: not published, and said so.
  const list = withRelease(8250, 'December inflation eases to 7.0 percent', '2027-01-04T16:00:00Z');
  const held = await bsp.fetchInflation({ fetch: source({ ...broken, [bsp.RELEASES_URL]: list }).fetch, now: '2027-01-05T21:20:00Z', published });
  assert.deepEqual([held.observations, held.status.state], [[], 'blocked']);
  // The release now says another figure for the same month: not waved through.
  const other = await bsp.fetchInflation({ fetch: source(broken).fetch, now: day2, published: { ...published, value: 7.3 } });
  assert.equal(other.status.state, 'blocked');
  // Read again, a table that disagrees is still reported.
  const differs = await bsp.fetchInflation({ fetch: source({ [bsp.TABLE34_URL]: withTable34Cell('November', '7.5') }).fetch, now: day2, published });
  assert.equal(differs.status.state, 'blocked');
});

test('the latest policy decision becomes a cross-checked record with the next meeting', async () => {
  const src = source();
  const out = await bsp.fetchPolicyRate({ fetch: src.fetch, now: NOW });
  // The list once, then the newest Monetary Board releases until one holds a decision.
  assert.deepEqual(src.calls, [bsp.RELEASES_URL, bsp.releaseItemUrl(8120), bsp.releaseItemUrl(8115), bsp.CALENDAR_URL, bsp.RRP_URL]);
  assert.deepEqual(out.status, { expectedBy: '2026-12-17', url: bsp.CALENDAR_PAGE, detail: 'Next: a Monetary Board policy meeting, on the BSP\'s calendar for 2026-12-17.' });
  const o = out.observations[0];
  assert.deepEqual([o.observationKey, o.value, o.valueBindings[0].token, o.unitCode, o.basisCode, o.kind, o.scope.jurisdiction, o.publishedAt],
    ['2026-10-22', 5.5, '5.50', 'pct_pa', 'policy_rate_target', 'rate', 'PH', '2026-10-22']);
  assert.deepEqual(o.evidence.map((e) => [e.role, e.url, e.quote, e.locator]), [
    ['release', bsp.releasePageUrl(8115), 'At its monetary policy meeting today, the Monetary Board decided to raise the BSP’s Target Reverse Repurchase (RRP) Rate by 50 basis points to 5.50 percent.', { paragraph: 'First paragraph' }],
    ['cross_check', bsp.RRP_URL, '5.50', { table: 'Target Reverse Repurchase (RRP) Rate 2026', row: '10 December 2026' }],
  ]);
  const r = runWith(policySeries, null, out, NOW);
  assert.deepEqual(r.validation.results[0].checks, { sourceLinked: true, factVerified: true, crossChecked: true, plausible: true });
  assert.equal(r.changes[0].summary, 'BSP target RRP rate (policy rate): 5.5% p.a. (2026-10-22)');
  const w = r.snapshot.watch[0];
  assert.deepEqual([w.state, w.expectedBy, w.evidence.url], ['published', '2026-12-17', bsp.CALENDAR_PAGE]);
  // The next day's table is another day's cell of the same rate: no release.
  assert.equal(runWith(policySeries, asPrevious(r), await bsp.fetchPolicyRate({ fetch: source().fetch, now: '2026-12-11T21:20:00Z' }), '2026-12-11T21:20:00Z').changed, false);
});

test('both series share one read of the release list per run', async () => {
  const src = source();
  await bsp.fetchInflation({ fetch: src.fetch, now: NOW });
  await bsp.fetchPolicyRate({ fetch: src.fetch, now: NOW });
  assert.equal(src.calls.filter((u) => u === bsp.RELEASES_URL).length, 1);
  await bsp.fetchInflation({ fetch: src.fetch, now: '2026-12-11T21:20:00Z' });
  assert.equal(src.calls.filter((u) => u === bsp.RELEASES_URL).length, 2, 'a later run reads it again');
});

test('a hold on the meeting day is held until the table shows it in force, then supersedes the rise', async () => {
  const first = runWith(policySeries, null, await bsp.fetchPolicyRate({ fetch: source().fetch, now: NOW }), NOW);
  const title = 'Monetary Board maintains Target RRP Rate';
  const hold = item(8260, title, '2026-12-16T16:00:00Z', 'At its monetary policy meeting today, the Monetary Board decided to keep the BSP&#8217;s Target Reverse Repurchase (RRP) Rate at 5.50 percent. The interest rates on the overnight deposit and lending facilities remain at 5.00 percent and 6.00 percent, respectively.');
  const extra = { [bsp.RELEASES_URL]: withRelease(8260, title, '2026-12-16T16:00:00Z'), [bsp.releaseItemUrl(8260)]: hold };
  // 05:20 on 18 December: the table's last day is still the 10th (as in the fixture).
  const early = await bsp.fetchPolicyRate({ fetch: source(extra).fetch, now: '2026-12-17T21:20:00Z' });
  assert.deepEqual(early, { observations: [], status: { keep: true } });
  // Once the table shows 18 December at 5.50, the hold publishes.
  const table = withRrpCell(18, 12, '5.50');
  assert.deepEqual(bsp.parseRrpTable(table).days.slice(-1)[0], { date: '2026-12-18', text: '5.50' });
  const out = await bsp.fetchPolicyRate({ fetch: source(Object.assign({ [bsp.RRP_URL]: table }, extra)).fetch, now: '2026-12-18T21:20:00Z' });
  assert.equal(out.observations[0].observationKey, '2026-12-17');
  assert.equal(out.status, undefined, 'no later meeting on the calendar yet');
  const next = runWith(policySeries, asPrevious(first), out, '2026-12-18T21:20:00Z');
  const byId = Object.fromEntries(next.snapshot.facts.map((f) => [f.recordId, f]));
  assert.equal(byId['bsp_target_rrp_rate@2026-10-22#r1'].lifecycle, 'superseded');
  assert.equal(byId['bsp_target_rrp_rate@2026-12-17#r1'].supersedes, 'bsp_target_rrp_rate@2026-10-22#r1');
  assert.equal(next.changes[0].summary, 'BSP target RRP rate (policy rate): 5.5% p.a. → 5.5% p.a. (2026-10-22 → 2026-12-17)');
});

test('on the morning after a rise, the table\'s last day is the decision day at the old rate: held, not blocked', async () => {
  const title = 'Monetary Board raises Target RRP Rate by 25 basis points';
  const rise = item(8261, title, '2026-12-16T16:00:00Z', 'At its monetary policy meeting today, the Monetary Board decided to raise the BSP&#8217;s Target Reverse Repurchase (RRP) Rate by 25 basis points to 5.75 percent.');
  const extra = { [bsp.RELEASES_URL]: withRelease(8261, title, '2026-12-16T16:00:00Z'), [bsp.releaseItemUrl(8261)]: rise };
  const decisionDay = withRrpCell(17, 12, '5.50');
  assert.deepEqual(bsp.parseRrpTable(decisionDay).days.slice(-1)[0], { date: '2026-12-17', text: '5.50' });
  assert.deepEqual(await bsp.fetchPolicyRate({ fetch: source(Object.assign({ [bsp.RRP_URL]: decisionDay }, extra)).fetch, now: '2026-12-17T21:20:00Z' }),
    { observations: [], status: { keep: true } });
  // The next day the table shows 5.75 in force, 25 bp above the decision day's 5.50.
  const inForce = withRrpCell(18, 12, '5.75', decisionDay);
  const out = await bsp.fetchPolicyRate({ fetch: source(Object.assign({ [bsp.RRP_URL]: inForce }, extra)).fetch, now: '2026-12-18T21:20:00Z' });
  const o = out.observations[0];
  assert.deepEqual([o.observationKey, o.value, o.valueBindings[0].token, o.evidence[1].quote, o.evidence[1].locator.row], ['2026-12-17', 5.75, '5.75', '5.75', '18 December 2026']);
});

test('a missed meeting is overdue; a table that disagrees with the release is blocked', async () => {
  // 08:00 Manila on 18 December, and no release from the 17th's meeting.
  const late = await bsp.fetchPolicyRate({ fetch: source().fetch, now: '2026-12-18T00:00:00Z' });
  assert.deepEqual(late, { observations: [], status: { state: 'overdue', expectedBy: '2026-12-17', url: bsp.CALENDAR_PAGE,
    detail: 'The BSP\'s calendar has a Monetary Board policy meeting on 2026-12-17; its latest policy release is from 2026-10-22.' } });
  const differs = await bsp.fetchPolicyRate({ fetch: source({ [bsp.RRP_URL]: RRP.split('5.50').join('5.25') }).fetch, now: NOW });
  assert.deepEqual([differs.status.state, differs.status.detail], ['blocked', 'Not published: the BSP\'s release of 2026-10-22 sets 5.50 percent but its RRP table shows 5.25 on 2026-12-10.']);
  // The release says a 50 bp rise, but the table moved 25 bp.
  const moved = await bsp.fetchPolicyRate({ fetch: source({ [bsp.RRP_URL]: RRP.split('5.00').join('5.25') }).fetch, now: NOW });
  assert.equal(moved.status.detail, 'Not published: the BSP\'s release of 2026-10-22 says "raise by 50 basis points" but its RRP table moved from 5.25 to 5.50.');
  const renamed = await bsp.fetchPolicyRate({ fetch: source({ [bsp.RRP_URL]: RRP.replace('Target Reverse Repurchase (RRP) Rate', 'Policy rates') }).fetch, now: NOW });
  assert.match(renamed.status.detail, /RRP rate table did not read as expected: the table is not "Target Reverse Repurchase \(RRP\) Rate"/);
});

test('the registry carries both series, and the fixtures\' figures sit inside their bounds', () => {
  assert.deepEqual([inflationSeries.capture, inflationSeries.cadenceHours, inflationSeries.freshnessDays], ['api', 12, 45]);
  assert.deepEqual([policySeries.capture, policySeries.cadenceHours, policySeries.freshnessDays], ['api', 12, 75]);
  assert.equal(inflationSeries.fetch, bsp.fetchInflation);
  assert.equal(policySeries.fetch, bsp.fetchPolicyRate);
  // Table 34's whole history, 2022 to November 2026, passes the inflation bounds.
  const t34 = bsp.parseTable34(TABLE34);
  const all = [];
  [2022, 2023, 2024, 2025, 2026].forEach((y) => { for (let m = 1; m <= 12; m++) { const c = bsp.table34Cell(t34, y, m); if (c) all.push(Number(c)); } });
  assert.equal(all.length, 59);
  const b = inflationSeries.bounds;
  assert.ok(all.every((v) => v >= b.min && v <= b.max));
  assert.ok(all.every((v, i) => i === 0 || Math.abs(v - all[i - 1]) <= b.maxChange));
  assert.ok([5.5, 5.0, 4.25].every((v) => v >= policySeries.bounds.min && v <= policySeries.bounds.max));
});
