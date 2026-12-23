import test from 'node:test';
import assert from 'node:assert/strict';
import { picksFromRun, resolvePick, measureTakerRecord, RECORD_DOC } from './taker-record.js';

// Weekday closes from a start day: asset grows by `a` a day, benchmark by `b`.
function series(start, n, first, step) {
  const out = [];
  let d = new Date(start + 'T00:00:00Z'), v = first;
  while (out.length < n) {
    const wd = d.getUTCDay();
    if (wd !== 0 && wd !== 6) { out.push({date: d.toISOString().slice(0, 10), close: Math.round(v * 1000) / 1000}); v += step; }
    d = new Date(d.getTime() + 86400000);
  }
  return out;
}

const run = (taker, extra = {}) => Object.assign({generatedAt: '2026-11-02T04:01:00.000Z', picks: {taker, wildcard: []},
  signals: [{symbol: 'XLV', benchmark: 'SPY', theme: 'Healthcare', score: 79}, {symbol: 'LMT', benchmark: 'SPY', theme: 'Defense', score: 61}, {symbol: 'ODD', score: 10}]}, extra);

test('a run gives one pending entry per Taker pick it can score', () => {
  assert.equal(RECORD_DOC, 'radar-taker-record');
  const picks = picksFromRun(run(['XLV', 'LMT', 'ODD']), '2026-11-02');
  assert.deepEqual(picks.map((p) => p.key), ['XLV|2026-11-02', 'LMT|2026-11-02'], 'a pick with no benchmark is left out');
  assert.equal(picks[0].benchmark, 'SPY'); assert.equal(picks[0].theme, 'Healthcare'); assert.equal(picks[0].score, 79); assert.equal(picks[0].status, 'pending');
  assert.deepEqual(picksFromRun(null, '2026-11-02'), []); assert.deepEqual(picksFromRun(run(['XLV']), 'bad'), []);
});

test('a pick resolves after ten sessions that start after the day it was published', () => {
  const bars = {XLV: series('2026-11-02', 20, 100, 1), SPY: series('2026-11-02', 20, 100, 0.5)};
  const [pick] = picksFromRun(run(['XLV']), '2026-11-02');
  // Published Mon 2 Nov: the start is Tue 3 Nov's close, the end ten sessions later (Tue 17 Nov).
  const early = resolvePick(pick, bars, '2026-11-16T22:00:00.000Z');
  assert.equal(early.status, 'pending', 'only nine sessions done');
  const done = resolvePick(pick, bars, '2026-11-17T22:00:00.000Z');
  assert.equal(done.status, 'resolved'); assert.equal(done.result.start, '2026-11-03'); assert.equal(done.result.end, '2026-11-17');
  // XLV 101 -> 111 (+9.90%), SPY 100.5 -> 105.5 (+4.98%): +4.93 points.
  assert.equal(done.result.excessReturn, 4.93);
  assert.equal(pick.status, 'pending', 'the stored entry is not edited in place');
  const lost = resolvePick({...pick, symbol: 'GONE'}, bars, '2027-01-15T00:00:00.000Z');
  assert.equal(lost.status, 'unavailable', 'no bars after 60 days: unavailable, never a loss');
});

test('the record keeps the first stored pick, counts wins and the recent list', () => {
  const up = {XLV: series('2026-10-01', 60, 100, 1), LMT: series('2026-10-01', 60, 100, -0.2), SPY: series('2026-10-01', 60, 100, 0.3)};
  const first = measureTakerRecord(null, picksFromRun(run(['XLV', 'LMT'], {generatedAt: '2026-10-05T04:00:00.000Z'}), '2026-10-05'), up, '2026-11-27T22:00:00.000Z');
  assert.equal(first.stats.picks, 2); assert.equal(first.stats.resolved, 2); assert.equal(first.stats.beat, 1);
  assert.equal(first.stats.since, '2026-10-05');
  assert.deepEqual(first.stats.recent.map((r) => r.symbol).sort(), ['LMT', 'XLV']);
  assert.ok(first.stats.meanExcessReturn != null && first.stats.medianExcessReturn === first.stats.meanExcessReturn, 'two picks: median is the mean');
  assert.equal(first.stats.effectiveSample, 2);
  // A later run re-sends the same day (a forced rerun) and adds a new one: the stored pick stays.
  const again = measureTakerRecord(first, picksFromRun(run(['XLV'], {generatedAt: '2026-10-05T09:00:00.000Z'}), '2026-10-05')
    .concat(picksFromRun(run(['XLV'], {generatedAt: '2026-11-25T04:00:00.000Z'}), '2026-11-25')), up, '2026-11-27T22:00:00.000Z');
  assert.equal(again.entries['XLV|2026-10-05'].generatedAt, '2026-10-05T04:00:00.000Z', 'first stored wins');
  assert.equal(again.stats.picks, 3); assert.equal(again.stats.pending, 1, 'the 25 Nov pick has not had ten sessions');
  assert.match(again.method, /ten matched sessions/);
});

// 28 Nov 2026: the whole list on the same runs, to compare the picks with.
test('the list record holds every name that was not Invalidated, on runs that made picks, for two years', async () => {
  const {listFromRun, LIST_DOC, LIST_KEEP_DAYS, LIST_MAX_ENTRIES} = await import('./taker-record.js');
  assert.equal(LIST_DOC, 'radar-list-record'); assert.equal(LIST_KEEP_DAYS, 365); assert.equal(LIST_MAX_ENTRIES, 3000);
  const doc = {generatedAt: '2026-11-02T04:01:00.000Z', picks: {taker: ['XLV'], wildcard: []}, signals: [
    {symbol: 'XLV', benchmark: 'SPY', status: 'confirmed', score: 79}, {symbol: 'LMT', benchmark: 'SPY', status: 'forming', score: 50},
    {symbol: 'XOM', benchmark: 'SPY', status: 'invalidated', score: 20}, {symbol: 'SPY', benchmark: 'SPY', status: 'forming'}, {symbol: 'NOB', status: 'forming'}]};
  assert.deepEqual(listFromRun(doc, '2026-11-02').map((e) => e.key), ['XLV|2026-11-02', 'LMT|2026-11-02'], 'not Invalidated, not the benchmark itself, not without one');
  assert.deepEqual(Object.keys(listFromRun(doc, '2026-11-02')[0]).sort(), ['benchmark', 'dateKey', 'generatedAt', 'key', 'status', 'symbol'], 'compact');
  assert.deepEqual(listFromRun({...doc, picks: {taker: []}}, '2026-11-02'), [], 'a run with no picks is not compared');
  const bars = {XLV: series('2026-11-02', 20, 100, 1), LMT: series('2026-11-02', 20, 100, 0), SPY: series('2026-11-02', 20, 100, 0.5)};
  const old = {key: 'LMT|2024-10-01', symbol: 'LMT', benchmark: 'SPY', dateKey: '2024-10-01', generatedAt: '2024-10-01T04:00:00.000Z', status: 'unavailable'};
  const rec = measureTakerRecord({entries: {[old.key]: old}}, listFromRun(doc, '2026-11-02'), bars, '2026-11-27T22:00:00.000Z', {keepDays: LIST_KEEP_DAYS, method: 'The whole list.'});
  assert.deepEqual(Object.keys(rec.entries).sort(), ['LMT|2026-11-02', 'XLV|2026-11-02'], 'a run over a year old drops out');
  assert.equal(rec.stats.resolved, 2); assert.equal(rec.stats.beat, 1); assert.equal(rec.method, 'The whole list.');
  // The cap keeps the newest runs' names (104 KB after two months on 28 Nov 2026).
  const later = listFromRun({...doc, generatedAt: '2026-11-03T04:01:00.000Z'}, '2026-11-03');
  const capped = measureTakerRecord(rec, later, bars, '2026-11-27T22:00:00.000Z', {maxEntries: 2});
  assert.deepEqual(Object.keys(capped.entries).sort(), ['LMT|2026-11-03', 'XLV|2026-11-03']);
});

// 28 Nov 2026: the challenger rule's picks, forward only.
test('challenger picks are scored like Taker picks, and older runs have none', async () => {
  const {challengerFromRun, CHALLENGER_DOC} = await import('./taker-record.js');
  assert.equal(CHALLENGER_DOC, 'radar-challenger-record');
  const doc = run(['XLV'], {challengerPicks: ['LMT']});
  assert.deepEqual(challengerFromRun(doc, '2026-11-30').map((p) => p.key), ['LMT|2026-11-30'], 'its own picks, not the Taker ones');
  assert.equal(challengerFromRun(doc, '2026-11-30')[0].benchmark, 'SPY');
  assert.deepEqual(challengerFromRun(run(['XLV']), '2026-11-27'), [], 'a run from before the challenger began adds nothing');
});

// 23 Dec 2026: the Wildcard picks, against the other forming names that day.
test('Wildcard picks are scored, and set against forming names neither box took', async () => {
  const {wildcardFromRun, measureWildcardRecord, WILDCARD_DOC} = await import('./taker-record.js');
  assert.equal(WILDCARD_DOC, 'radar-wildcard-record');
  const f = (symbol, status = 'forming') => ({symbol, benchmark: 'SPY', status, score: 50});
  const doc = {generatedAt: '2026-11-02T04:01:00.000Z', picks: {taker: ['XLV'], wildcard: ['LMT']},
    signals: [f('XLV'), f('LMT'), f('XOM'), f('CVX'), f('AMD', 'confirmed'), f('ETN', 'invalidated'), f('SPY'), {symbol: 'ODD', status: 'forming'}]};
  const adds = wildcardFromRun(doc, '2026-11-02');
  assert.deepEqual(adds.picks.map((e) => e.key), ['LMT|2026-11-02']);
  assert.deepEqual(adds.peers.map((e) => e.symbol), ['XOM', 'CVX'], 'forming only, never a Taker or Wildcard name, never without a benchmark');
  assert.deepEqual(wildcardFromRun({...doc, picks: {taker: ['XLV'], wildcard: []}}, '2026-11-02'), {picks: [], peers: []}, 'an empty box has nothing to compare');
  assert.deepEqual(wildcardFromRun({signals: []}, '2026-11-02'), {picks: [], peers: []}); assert.deepEqual(wildcardFromRun(null, 'x'), {picks: [], peers: []});
  const bars = {LMT: series('2026-11-02', 20, 100, 0), XOM: series('2026-11-02', 20, 100, 1), CVX: series('2026-11-02', 20, 100, 0.5), SPY: series('2026-11-02', 20, 100, 0.5)};
  const waiting = measureWildcardRecord(null, adds, {...bars, CVX: bars.CVX.slice(0, 5)}, '2026-11-27T22:00:00.000Z');
  assert.equal(waiting.stats.resolved, 1); assert.equal(waiting.stats.sameDay.days, 0, 'a day still waiting on one name is not compared yet');
  assert.equal(waiting.stats.sameDay.picksMean, null);
  const rec = measureWildcardRecord(waiting, {picks: [], peers: []}, bars, '2026-11-27T22:00:00.000Z');
  assert.equal(rec.stats.picks, 1); assert.equal(rec.stats.beat, 0); assert.equal(rec.stats.since, '2026-11-02');
  const got = (r, k) => r.entries[k + '|2026-11-02'].result.excessReturn;
  assert.deepEqual(rec.stats.sameDay, {days: 1, ahead: 0, picksMean: got(rec.picks, 'LMT'), peersMean: Math.round((got(rec.peers, 'XOM') + got(rec.peers, 'CVX')) / 2 * 100) / 100});
});

test('each day counts once, however many names it had', async () => {
  const {sameDayStats} = await import('./taker-record.js');
  const e = (dateKey, excessReturn) => ({dateKey, status: 'resolved', result: {excessReturn}});
  assert.deepEqual(sameDayStats([e('a', 6), e('a', 6), e('a', 6), e('b', -8), e('c', 1)], [e('a', 0), e('b', 0), e('b', 2)]),
    {days: 2, ahead: 1, picksMean: -1, peersMean: 0.5}, 'day c has no peers, so it is left out');
  assert.equal(sameDayStats([], []).days, 0);
});

// 23 Dec 2026: periods on the calendar, not summed per symbol.
test('calendar windows count separate ten-session periods whatever the symbol', async () => {
  const {calendarWindows, takerStats} = await import('./taker-record.js');
  const e = (symbol, start, end, status = 'resolved') => ({key: symbol + start, symbol, dateKey: start, status, result: {start, end, excessReturn: 1}});
  const same = ['AAA', 'BBB', 'CCC'].map((s) => e(s, '2026-10-06', '2026-10-20'));
  assert.equal(calendarWindows(same), 1, 'three names in the same fortnight are one period');
  assert.equal(takerStats(same).effectiveSample, 3); assert.equal(takerStats(same).calendarWindows, 1);
  assert.equal(calendarWindows([...same, e('DDD', '2026-10-13', '2026-10-27')]), 1, 'an overlap adds nothing');
  assert.equal(calendarWindows([...same, e('DDD', '2026-10-20', '2026-11-03')]), 2, 'one that starts where the last ended does');
  assert.equal(calendarWindows([e('AAA', '2026-10-06', '2026-10-20', 'pending')]), 0); assert.equal(calendarWindows([]), 0);
});

// 23 Dec 2026: the challenger run by run, on the real first three scored runs.
test('the challenger is compared only on scored runs where the rules differed, each run once', async () => {
  const {pairedStats} = await import('./taker-record.js');
  const e = (symbol, dateKey, x, start, end) => ({key: symbol + '|' + dateKey, symbol, dateKey, status: x == null ? 'pending' : 'resolved', ...(x == null ? {} : {result: {start, end, excessReturn: x}})});
  const a = ['2026-12-01', '2026-12-15'], b = ['2026-12-02', '2026-12-16'], c = ['2026-12-15', '2026-12-30'];
  const ch = [e('XLY', '2026-11-30', 0.44, ...a), e('RTX', '2026-11-30', 6.57, ...a), e('XLY', '2026-12-02', -0.8, ...b), e('LMT', '2026-12-04')];
  const tk = [...ch.slice(0, 2), e('ITA', '2026-11-30', 5.58, ...a), e('XLY', '2026-12-02', -0.8, ...b), e('RTX', '2026-12-04', 2, ...b)];
  const differs = {'2026-11-30': true, '2026-12-02': false, '2026-12-04': true, '2026-12-14': true};
  assert.deepEqual(pairedStats(ch, tk, differs), {runs: 1, ahead: 0, challengerMean: 3.51, takerMean: 4.2, calendarWindows: 1}, 'the same basket and the unfinished run are left out');
  // One name against three: the run counts once, not one pick against three.
  const more = pairedStats([...ch, e('RTX', '2026-12-14', 3, ...c)], [...tk, ...['AAA', 'BBB', 'CCC'].map((s) => e(s, '2026-12-14', -1, ...c))], differs);
  assert.deepEqual(more, {runs: 2, ahead: 1, challengerMean: 3.25, takerMean: 1.6, calendarWindows: 2});
  assert.deepEqual(pairedStats([], [], {}), {runs: 0, ahead: 0, challengerMean: null, takerMean: null, calendarWindows: 0});
});
