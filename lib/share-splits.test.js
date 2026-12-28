import {test} from 'node:test';
import assert from 'node:assert/strict';
import './share-splits.js';
const S = globalThis.ShareSplits;
const near = (a, b, m) => assert.ok(Math.abs(a - b) < 0.01, (m || '') + ' ' + a + ' vs ' + b);

// The real closes around SOXX's 3-for-1 of 5 Nov 2026, as stored on the day and
// as the provider gives them now.
const run = (dateKey, asOf, close, symbol = 'SOXX') => ({dateKey, prices: {[symbol]: {close, asOf}}});
const RUNS = [run('2026-10-03', '2026-10-02', 588.61), run('2026-11-03', '2026-11-02', 453.73), run('2026-11-04', '2026-11-03', 464.86), run('2026-11-05', '2026-11-04', 150.4), run('2026-11-06', '2026-11-05', 130.94)];
const BARS = {SOXX: [['2026-10-02', 196.2], ['2026-11-02', 151.24], ['2026-11-03', 154.95], ['2026-11-04', 150.4], ['2026-11-05', 130.94]].map(([date, close]) => ({date, close}))};
const SOXX = {symbol: 'SOXX', ratio: 3, label: '3-for-1', lastAsOf: '2026-11-03', lastClose: 464.86, firstAsOf: '2026-11-04'};

test('SOXX is found from its stored prices, with the days either side', () => {
  assert.deepEqual(S.findSplits(RUNS, BARS, '2026-12-24'), {splits: [SOXX], unclear: []});
  assert.deepEqual(S.findSplits(RUNS.slice().reverse(), BARS, '2026-12-24').splits, [SOXX], 'in any order');
});

test('a split since the last stored run ends on today', () => {
  assert.deepEqual(S.findSplits(RUNS.slice(0, 3), BARS, '2026-11-04').splits, [SOXX]);
});

test('a crash is never read as a split: the same day is compared, not two days', () => {
  const crash = [run('2026-11-06', '2026-11-05', 300, 'MSTR'), run('2026-11-09', '2026-11-06', 100, 'MSTR')];
  assert.deepEqual(S.findSplits(crash, {MSTR: [{date: '2026-11-05', close: 300}, {date: '2026-11-06', close: 100}]}, '2026-11-06'), {splits: [], unclear: []});
});

test('a close stored part-way through the day is a few points off, not a split', () => {
  assert.deepEqual(S.findSplits([run('2026-07-27', '2026-07-27', 96.37, 'GEV')], {GEV: [{date: '2026-07-27', close: 100}]}, '2026-07-28'), {splits: [], unclear: []});
});

test('a step that is no known split is reported and left alone', () => {
  const r = S.findSplits([run('2026-11-04', '2026-11-03', 170, 'X')], {X: [{date: '2026-11-03', close: 100}]}, '2026-11-04');
  assert.deepEqual(r, {splits: [], unclear: [{symbol: 'X', step: 1.7, lastAsOf: '2026-11-03'}]});
});

test('a share with no adjusted bars is left out', () => {
  assert.deepEqual(S.findSplits(RUNS, {}, '2026-12-24'), {splits: [], unclear: []});
});

test('two splits, one after the other, multiply for the oldest prices only', () => {
  const runs = [run('2026-01-02', '2026-01-02', 1200, 'X'), run('2026-02-02', '2026-02-02', 400, 'X'), run('2026-03-02', '2026-03-02', 200, 'X')];
  const bars = {X: ['2026-01-02', '2026-02-02', '2026-03-02'].map((date) => ({date, close: 200}))};
  const {splits} = S.findSplits(runs, bars, '2026-03-02');
  assert.deepEqual(splits.map((s) => s.ratio), [3, 2]);
  assert.equal(S.factorFor(splits, 'X', 1200, '2026-01-02'), 6);
  assert.equal(S.factorFor(splits, 'X', 400, '2026-02-02'), 2);
  assert.equal(S.factorFor(splits, 'X', 200, '2026-03-02'), 1);
});

test('a reverse split multiplies the old price up', () => {
  const {splits} = S.findSplits([run('2026-03-02', '2026-03-02', 2, 'X')], {X: [{date: '2026-03-02', close: 20}]}, '2026-03-03');
  assert.equal(splits[0].label, '1-for-10');
  near(2 / S.factorFor(splits, 'X', 2, '2026-03-02'), 20);
});

test('found again on the next run, a split is kept once', () => {
  const again = S.mergeSplits([SOXX], S.findSplits(RUNS, BARS, '2026-12-24').splits);
  assert.deepEqual(again, [SOXX]);
  const ita = {...SOXX, symbol: 'ITA', lastClose: 216.39};
  assert.deepEqual(S.mergeSplits([SOXX], [ita]).map((s) => s.symbol), ['ITA', 'SOXX']);
  assert.deepEqual(S.mergeSplits(null, [SOXX]), [SOXX]);
});

test('his SOXX call: 588.61 on 2 Oct is 196.20 now, and only SOXX before the split moves', () => {
  near(588.61 / S.factorFor([SOXX], 'SOXX', 588.61, '2026-10-02'), 196.2);
  assert.equal(S.factorFor([SOXX], 'SOXX', 150.4, '2026-11-04'), 1, 'the first day on the new scale');
  assert.equal(S.factorFor([SOXX], 'SOXX', 141.72, '2026-12-24'), 1);
  assert.equal(S.factorFor([SOXX], 'SMH', 630.63, '2026-10-02'), 1);
  assert.equal(S.factorFor(null, 'SOXX', 588.61, '2026-10-02'), 1, 'no list, no change');
  assert.equal(S.factorFor([SOXX], 'SOXX', 588.61, ''), 1, 'no day, no change');
});

test('one day stored on both scales (runs either side of a weekend) is told apart by its price', () => {
  const weekend = {...SOXX, firstAsOf: '2026-11-03'};
  assert.equal(S.factorFor([weekend], 'SOXX', 464.86, '2026-11-03'), 3);
  assert.equal(S.factorFor([weekend], 'SOXX', 154.95, '2026-11-03'), 1);
});

test('a typed price may be what he paid or what his broker shows since', () => {
  assert.equal(S.typedFactorFor([SOXX], 'SOXX', 590, '2026-10-02', 196.2), 3);
  assert.equal(S.typedFactorFor([SOXX], 'SOXX', 196.67, '2026-10-02', 196.2), 1);
  assert.equal(S.typedFactorFor([SOXX], 'SOXX', 142, '2026-12-24', 141.72), 1);
  assert.equal(S.typedFactorFor([SOXX], 'SOXX', 590, '2026-10-02', null), 3, 'no close that day: as a stored price');
});

test('labels and notes', () => {
  assert.deepEqual([3, 1.5, 0.1, 6, 1.25].map(S.label), ['3-for-1', '3-for-2', '1-for-10', '6-for-1', '5-for-4']);
  assert.equal(S.note(3), 'adjusted for a 3-for-1 split');
  assert.equal(S.note(1), ''); assert.equal(S.note(undefined), '');
});
