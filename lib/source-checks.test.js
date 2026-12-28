import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sourceProblems, sourceNames} from './source-checks.js';

const now = Date.parse('2026-12-28T23:19:00Z');
const check = (seriesId, extra) => ({seriesId, title: 'Title of ' + seriesId, lastCheckedAt: '2026-12-28T21:20:21Z', lastOkAt: '2026-12-28T21:20:21Z', failures: 0, blocked: false, error: null, ...extra});
const abs = {lastOkAt: '2026-12-22T21:20:22Z', failures: 13, error: 'HTTP 503 from https://www.abs.gov.au/statistics/economy/latest-release (server: AmazonS3)'};

test('the 29 Dec 2026 record: the ABS and Fair Work have stopped, the gazette never worked, the rest are fine', () => {
  const r = sourceProblems([
    check('abs_cpi_all_groups_annual_change', abs), check('abs_wpi_construction_annual_change', abs),
    check('fwo_ma000020_cw2_ordinary', {lastOkAt: '2026-12-23T21:20:23Z', failures: 10, error: 'The operation was aborted due to timeout'}),
    check('vic_atsa_accident_tow_base_fee', {lastOkAt: null, failures: 29, error: 'fetch failed (UND_ERR_CONNECT_TIMEOUT)'}),
    check('rba_cash_rate_target'),
  ], now);
  assert.deepEqual(r.stopped.map((g) => [g.source, g.series.length, g.since, g.runs, g.reasons]), [
    ['abs', 2, '2026-12-22T21:20:22Z', 13, ['HTTP 503 from www.abs.gov.au (server: AmazonS3)']],
    ['fwo', 1, '2026-12-23T21:20:23Z', 10, ['The operation was aborted due to timeout']]]);
  assert.deepEqual(r.never.map((g) => [g.source, g.since]), [['vic', null]]);
  assert.equal(sourceNames(r.stopped[0]), 'Title of abs_cpi_all_groups_annual_change and 1 more');
  assert.equal(sourceNames(r.stopped[1]), 'Title of fwo_ma000020_cw2_ordinary');
});

test('a short outage, a refusal and a source that is back say nothing', () => {
  const r = sourceProblems([
    check('aip_tgp_diesel_sydney', {lastOkAt: '2026-12-26T21:20:00Z', failures: 4, error: 'HTTP 502'}),
    check('fwo_ma000020_cw2_ordinary', {lastOkAt: '2026-12-01T00:00:00Z', failures: 40, blocked: true, error: 'HTTP 403'}),
    check('abs_cpi_all_groups_annual_change', {lastOkAt: '2026-12-01T00:00:00Z'}),
  ], now);
  assert.deepEqual(r, {stopped: [], never: []});
});

test('two reasons from one publisher are both named, and the oldest good read counts', () => {
  const [g] = sourceProblems([check('abs_a', abs), check('abs_b', {lastOkAt: '2026-12-20T00:00:00Z', failures: 2, error: 'fetch failed'})], now).stopped;
  assert.deepEqual([g.reasons.length, g.since, g.runs], [2, '2026-12-20T00:00:00Z', 13]);
});

test('a record without checks, as every other feed has, says nothing', () => {
  for (const none of [undefined, null, {}, [], [null, {}]]) assert.deepEqual(sourceProblems(none, now), {stopped: [], never: []});
});
