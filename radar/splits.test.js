import {test} from 'node:test';
import assert from 'node:assert/strict';
import { SPLITS_DOC, pricesFromRun, measureSplits, runsFrom } from './splits.js';

const NOW = '2026-11-05T02:08:00.000Z';
const day = (dateKey, asOf, soxx, spy) => ({dateKey, doc: {asOf, benchmarks: {SPY: spy, BTC: 77000}, signals: [
  {symbol: 'SOXX', close: soxx, dataAsOf: asOf, theme: 'AI semis'}, {symbol: 'ETH', close: 2000, dataAsOf: asOf, theme: 'Crypto'}, {symbol: 'NVDA', close: null}]}});
const A = day('2026-11-04', '2026-11-03', 464.86, 754.38), B = day('2026-11-05', '2026-11-04', 150.4, 766.73);
const BARS = {SOXX: [{date: '2026-11-03', close: 154.95}, {date: '2026-11-04', close: 150.4}], SPY: [{date: '2026-11-03', close: 754.38}, {date: '2026-11-04', close: 766.73}],
  ETH: [{date: '2026-11-03', close: 1000}]};
const SYMBOLS = ['SOXX', 'SPY', 'NVDA'];

test('a run gives its shares and index funds, never crypto or a missing price', () => {
  assert.equal(SPLITS_DOC, 'radar-splits');
  assert.deepEqual(pricesFromRun(A.doc, SYMBOLS), {SPY: {close: 754.38, asOf: '2026-11-03'}, SOXX: {close: 464.86, asOf: '2026-11-03'}});
  assert.deepEqual(pricesFromRun(null, SYMBOLS), {});
  assert.deepEqual(pricesFromRun({asOf: '2026-08-01', signals: [{symbol: 'SOXX', close: 500}]}, SYMBOLS), {SOXX: {close: 500, asOf: '2026-08-01'}}, 'older runs have one date for all');
});

test('the run after a split finds it, and the one after that keeps it once', () => {
  const first = measureSplits(null, [A], BARS, SYMBOLS, '2026-11-04', NOW);
  assert.deepEqual(first.splits, [{symbol: 'SOXX', ratio: 3, label: '3-for-1', lastAsOf: '2026-11-03', lastClose: 464.86, firstAsOf: '2026-11-04'}]);
  assert.equal(first.checkedThrough, '2026-11-04');
  assert.equal(runsFrom(first), '2026-11-04', 'the last run compared is compared again');
  const second = measureSplits(first, [A, B], BARS, SYMBOLS, '2026-11-05', NOW);
  assert.deepEqual(second.splits, first.splits);
  assert.equal(second.checkedThrough, '2026-11-05');
  const third = measureSplits(second, [B], BARS, SYMBOLS, '2026-11-06', NOW);
  assert.deepEqual(third.splits, first.splits, 'and it stays once its runs are no longer read');
});

test('with no record every stored run is read; with no new run nothing is lost', () => {
  assert.equal(runsFrom(null), '2026-06-01');
  const prior = {checkedThrough: '2026-11-05', splits: [{symbol: 'SOXX', ratio: 3, lastAsOf: '2026-11-03'}]};
  const same = measureSplits(prior, [], BARS, SYMBOLS, '2026-11-05', NOW);
  assert.equal(same.checkedThrough, '2026-11-05'); assert.equal(same.splits.length, 1);
});
