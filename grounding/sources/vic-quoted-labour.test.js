'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const V = require('../validate');
const { produce } = require('../producer');
const { run } = require('../publisher/publish');
const REGISTRY = require('../series');
const vic = require('./vic-quoted-labour');

const MANUAL_DIR = path.join(__dirname, '..', 'manual');
const NOW = '2026-12-24T21:20:00Z';
const page = (name) => fs.readFileSync(path.join(__dirname, 'fixtures', name + '-2026-12-24.html'), 'utf8');
const PAGES = {
  [vic.NETWORKS.powercor.listingUrl]: page('powercor-pricing'),
  [vic.NETWORKS.united.listingUrl]: page('united-energy-affordability'),
  [vic.NETWORKS.jemena.listingUrl]: page('jemena-network-information'),
  [vic.NETWORKS.ausnet.listingUrl]: page('ausnet-key-documents'),
};
const ENTRIES = vic.registryEntries();
const byId = Object.fromEntries(ENTRIES.map((e) => [e.seriesId, e]));
const capture = (id) => JSON.parse(fs.readFileSync(path.join(MANUAL_DIR, id + '.json'), 'utf8'));
const latest = (id) => capture(id).slice(-1)[0].evidence[0];
const html = (body) => ({ ok: true, headers: new Map([['content-type', 'text/html']]), arrayBuffer: async () => Buffer.from(body) });
const file = (day) => ({ ok: true, headers: new Map(day ? [['last-modified', new Date(day + 'T05:00:00Z').toUTCString()]] : []), arrayBuffer: async () => Buffer.from('') });
// The real pages, and each captured file unchanged since its capture.
function sources(over) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push([url, (init && init.method) || 'GET']);
    if (over && url in over) { const r = over[url]; if (r instanceof Error) throw r; return r; }
    if (PAGES[url]) return html(PAGES[url]);
    const s = vic.SERIES.find((x) => latest(x.seriesId).url === url);
    if (s && init && init.method === 'HEAD') return file(latest(s.seriesId).asOf);
    throw new Error('unexpected request ' + url);
  };
  return { fetch, calls };
}
const watch = (id, over, manualDir) => byId[id].fetch({ fetch: sources(over).fetch, now: NOW, manualDir: manualDir || MANUAL_DIR });
const swap = (net, from, to) => {
  const url = vic.NETWORKS[net].listingUrl, was = PAGES[url];
  assert.ok(was.includes(from), 'the page has ' + from);
  return { [url]: html(was.split(from).join(to)) };
};

test('the captures carry each network\'s rate, by year, as the price lists show it', () => {
  const values = Object.fromEntries(vic.SERIES.map((s) => [s.seriesId, capture(s.seriesId).map((c) => [c.observationKey, c.value])]));
  assert.deepEqual(values, {
    powercor_quoted_labour_field_ordinary: [['2026-07-01', 223.75]],
    powercor_quoted_labour_field_after_hours: [['2026-07-01', 291.24]],
    citipower_quoted_labour_field_ordinary: [['2026-07-01', 223.75]],
    citipower_quoted_labour_field_after_hours: [['2026-07-01', 291.94]],
    united_energy_quoted_labour_field_ordinary: [['2026-07-01', 218.97]],
    united_energy_quoted_labour_field_after_hours: [['2026-07-01', 269.54]],
    jemena_quoted_labour_field_worker_ordinary: [['2025-07-01', 192.38], ['2026-07-01', 222.2]],
    jemena_quoted_labour_field_worker_after_hours: [['2025-07-01', 292.8], ['2026-07-01', 388.22]],
    ausnet_quoted_labour_overhead_construction_ordinary: [['2025-07-01', 148.48], ['2026-07-01', 154.52]],
    ausnet_quoted_labour_overhead_construction_after_hours: [['2025-07-01', 180.33], ['2026-07-01', 270.4]],
  });
  for (const s of vic.SERIES) {
    for (const c of capture(s.seriesId)) {
      assert.equal(c.title, s.title); assert.equal(c.scope.jurisdiction, 'VIC');
      assert.equal(c.kind, 'regulated_fee'); assert.equal(c.basisCode, 'regulated_fee_max'); assert.equal(c.unitCode, 'aud_per_hour');
      assert.equal(c.effectiveTo, (Number(c.effectiveFrom.slice(0, 4)) + 1) + '-06-30');
      const ev = c.evidence[0];
      assert.equal(ev.publisher, vic.NETWORKS[s.network].publisher);
      assert.match(ev.licence, /Quoted in part for citation only \(Copyright Act 1968\); no licence to reproduce is given\./);
      // The rate's own row and hours, not a neighbour's.
      assert.match(ev.quote, s.network === 'ausnet' ? /Construction Overhead Install [\d.]+ [\d.]+$/ : /field( worker)?\b/i);
      assert.match(ev.locator.table + ' ' + ev.locator.row, s.when === 'after hours' ? /after.hours|\bAH\b/i : /business hours|\bBH\b/i);
    }
  }
  assert.ok(!fs.readdirSync(path.join(MANUAL_DIR, 'sources')).some((f) => /powercor|citipower|united|jen-|jemena|ausnet/i.test(f)), 'no price list is kept');
});

test('AusNet is named overhead construction with no GST basis; the others are excl GST', () => {
  for (const s of vic.SERIES) {
    for (const c of capture(s.seriesId)) {
      if (s.network === 'ausnet') {
        assert.match(c.title, /^AusNet overhead construction labour rate, .*GST not stated\)$/);
        assert.match(c.scope.classification, /Construction Overhead Install \(no general field worker rate is published\).*GST not stated$/);
        assert.doesNotMatch(c.title + c.scope.classification, /excl GST/);
        assert.ok(c.qualifications.some((q) => /does not say whether its hourly rates include GST/.test(q.text)));
      } else {
        assert.match(c.title, /excl GST\)$/); assert.match(c.scope.classification, /excl GST$/);
        assert.match(c.evidence[0].quote, /GST EXCLUSIVE|excluding GST|ex\. GST/);
      }
    }
  }
});

test('every record publishes as current, fact-verified and plausible, whatever order they arrive in', () => {
  const obs = vic.SERIES.flatMap((s) => capture(s.seriesId));
  for (const order of [obs, obs.slice().reverse()]) {
    const r = produce({ previous: null, registry: ENTRIES, observations: order, now: NOW, producerCommit: 'test' });
    assert.deepEqual(r.skipped, []);
    assert.equal(r.snapshot.facts.length, 14);
    assert.ok(r.snapshot.facts.every((f) => f.lifecycle === 'current' && f.supersedes === null));
    for (const res of r.validation.results) assert.deepEqual(res.checks, { sourceLinked: true, factVerified: true, crossChecked: false, plausible: true }, res.recordId);
  }
});

test('each page links this network\'s price list, newest first, and nothing else counts', () => {
  const read = (net) => vic.parseListing(PAGES[vic.NETWORKS[net].listingUrl], net);
  assert.deepEqual(Object.keys(vic.NETWORKS).map((net) => [net, read(net).map((l) => l.edition)]),
    [['powercor', ['2026-27']], ['citipower', ['2026-27']], ['united', ['2026-27']], ['jemena', ['2026-27', '2025-26']], ['ausnet', ['2026-27', '2025-26']]]);
  for (const s of vic.SERIES) for (const c of capture(s.seriesId)) assert.ok(read(s.network).some((l) => l.href === c.evidence[0].url && l.edition === c.effectiveFrom.slice(0, 4) + '-' + c.effectiveTo.slice(2, 4)), c.evidence[0].url);
  assert.deepEqual(vic.parseListing('<a href="/x/Powercor-2026-28-Pricing.pdf">', 'powercor'), [], 'years that do not follow on');
  assert.deepEqual(vic.parseListing('<a href="%E0%A4%A.pdf"><a href="http://[bad">', 'powercor'), [], 'a link that cannot be read is passed over');
  assert.equal(vic.parseListing('{\\"content\\":\\"<a href=\\"/contentassets/a/jen-2027-28-schedule-of-services.pdf\\">\\"}', 'jemena')[0].href, 'https://www.jemena.com.au/contentassets/a/jen-2027-28-schedule-of-services.pdf');
});

test('unchanged lists say nothing, each page and file asked for once, and no price list is downloaded', async () => {
  const src = sources();
  for (const e of ENTRIES) assert.deepEqual(await e.fetch({ fetch: src.fetch, now: NOW, manualDir: MANUAL_DIR }), { observations: [] }, e.seriesId);
  assert.equal(src.calls.length, 9, 'four pages and five files');
  assert.ok(src.calls.every(([url, method]) => method === (PAGES[url] ? 'GET' : 'HEAD')), JSON.stringify(src.calls));
});

test('a new year, another file or a later date turns a series stale; a page it cannot read is blocked', async () => {
  for (const s of vic.SERIES) {
    const url = latest(s.seriesId).url, name = url.split('/').pop();
    const next = await watch(s.seriesId, swap(s.network, name, name.replace('2026-27', '2027-28')));
    assert.equal(next.status.state, 'stale', s.seriesId);
    assert.match(next.status.detail, /now lists its 2027-28 prices \(.*\), which have not been captured\. Check the .* rate and capture it in grounding\/manual\//);
    assert.ok(next.status.detail.includes('Check the ' + s.row + ' ' + s.when + ' rate'), next.status.detail);
    const other = await watch(s.seriesId, swap(s.network, name, name.replace(/\.(pdf|xlsx)$/, '-v9.$1')));
    assert.match(other.status.detail, /links another file for its 2026-27 prices: .*-v9\./);
    const later = await watch(s.seriesId, { [url]: file('2027-01-15') });
    assert.match(later.status.detail, /has revised its 2026-27 prices: last modified 2027-01-15, after the capture of /);
    assert.deepEqual(await watch(s.seriesId, { [url]: file(null) }), { observations: [] }, 'no date given, nothing claimed');
    const down = await watch(s.seriesId, { [vic.NETWORKS[s.network].listingUrl]: html('<html>Maintenance</html>') });
    assert.deepEqual([down.status.state, down.status.url], ['blocked', vic.NETWORKS[s.network].listingUrl]);
    const empty = await watch(s.seriesId, {}, fs.mkdtempSync(path.join(os.tmpdir(), 'grounding-vic-')));
    assert.equal(empty.status.state, 'awaiting_publication');
  }
  // Only last year's list left on the page: this year's cannot be checked.
  const old = await watch('jemena_quoted_labour_field_worker_ordinary', swap('jemena', 'jen-2026-27-schedule-of-services', 'removed'));
  assert.match(old.status.detail, /no longer links its 2026-27 prices/);
  await assert.rejects(watch('powercor_quoted_labour_field_ordinary', { [latest('powercor_quoted_labour_field_ordinary').url]: Object.assign(new Error('HTTP 503'), { status: 503 }) }), /503/);
});

test('through the real publisher with every series, the release carries exactly the fourteen Victorian rates', async () => {
  const data = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'grounding-h7c-')), 'gdata'); fs.mkdirSync(data);
  const out = await run({ dataDir: data, manualDir: MANUAL_DIR, registry: REGISTRY, firestore: false, now: NOW, fetchImpl: sources().fetch });
  const ids = vic.SERIES.flatMap((s) => capture(s.seriesId).map((c) => s.seriesId + '@' + c.observationKey + '#r1')).sort();
  assert.equal(ids.length, 14);
  const rates = out.result.snapshot.facts.filter((f) => f.scope.jurisdiction === 'VIC' && f.unitCode === 'aud_per_hour');
  assert.deepEqual(rates.map((f) => f.recordId).sort(), ids);
  const mine = out.result.snapshot.watch.filter((w) => byId[w.seriesId]);
  assert.deepEqual([mine.length, mine.every((w) => w.state === 'published')], [10, true]);
  const rel = out.result.release, d = rel.dir, f = rel.files;
  const release = V.validateRelease({ latestText: f['latest.json'], manifestText: f[d + '/manifest.json'],
    fileTexts: { 'facts.json': f[d + '/facts.json'], 'watch.json': f[d + '/watch.json'], 'insights.json': f[d + '/insights.json'] }, directorySequence: rel.sequence }, { bounds: Object.fromEntries(REGISTRY.map((s) => [s.seriesId, s.bounds])) });
  assert.equal(release.ok, true, release.errors.join('; '));
});
