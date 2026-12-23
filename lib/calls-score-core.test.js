import {test} from 'node:test';
import assert from 'node:assert/strict';
import './calls-score-core.js';
const S = globalThis.CallsScoreCore;

// The real records on 28 Nov 2026.
const taker = {picks: 116, resolved: 88, pending: 28, beat: 33, meanExcessReturn: -2.78, medianExcessReturn: -3.36, effectiveSample: 20, calendarWindows: 4, since: '2026-10-05'};
const forecasts = {resolved: 104, panelBrier: 0.25815865384615383, neutralBrier: 0.25, since: '2026-10-08'};
const journal = {journalConfig: {horizonBars: 20}, informationCoefficient: {meanIC: 0.001, nDates: 686},
  byStatus: {confirmed: {n: 1535, avgExcessReturn: 1.33}, forming: {n: 9525, avgExcessReturn: 0.35}, invalidated: {n: 3942, avgExcessReturn: -0.06}}};
const miro = {stats: {nResolved: 7, brierOurs: 0.1769, brierMarket: 0.1303, skill: -0.0466}};

test('Radar, as on 28 Nov: picks behind, forecasts a coin flip, score no ranking, status some', () => {
  const card = S.radarCard({takerRecord: taker, forecastJournal: {stats: forecasts}}, journal);
  assert.equal(card.title, 'Can you trust these calls?');
  assert.deepEqual(card.rows.map((r) => r.label + ': ' + r.verdict + ' [' + r.tone + ']'), [
    'Taker picks: Behind their benchmarks [bad]',
    'Forecasts: No better than a coin flip [flat]',
    'Score: Higher scores have not done better [flat]',
    'Status: Confirmed has done better than Invalidated [good]'
  ]);
  assert.equal(card.rows[0].detail, '33 of 88 scored picks beat their benchmark over ten sessions; the average pick trailed by 2.8 points (since 5 Oct, 4 separate ten-session periods).');
  assert.equal(card.rows[1].detail, '104 scored since 8 Oct: 0.258 against 0.250 for always saying 50/50 (lower is better).');
  assert.match(card.rows[2].detail, /686 days: rank correlation 0\.00 .* flatters this/);
  assert.equal(card.rows[3].detail, 'Back-tested, 20 sessions: Confirmed +1.3 against Invalidated −0.1 points versus their benchmarks.');
  assert.match(card.bottom, /lagged their benchmarks: treat them as names to read about/);
});

test('verdicts need a sample, and a small edge is called level', () => {
  assert.equal(S.takerRow({picks: 9, resolved: 6, beat: 5, meanExcessReturn: 3}).verdict, 'Too few scored yet');
  assert.equal(S.takerRow({...taker, beat: 60, meanExcessReturn: 1.2}).tone, 'good');
  assert.equal(S.takerRow({...taker, beat: 44, meanExcessReturn: 0.2}).verdict, 'About level with their benchmarks');
  assert.equal(S.forecastRow({...forecasts, resolved: 12}).tone, 'wait');
  assert.equal(S.forecastRow({...forecasts, panelBrier: 0.231}).verdict, 'Better than a coin flip');
  assert.equal(S.forecastRow({...forecasts, panelBrier: 0.27}).verdict, 'Worse than a coin flip');
  assert.equal(S.rankingRow({informationCoefficient: {meanIC: 0.05, nDates: 30}}), null, 'too few days: no row');
  assert.equal(S.rankingRow({informationCoefficient: {meanIC: -0.05, nDates: 200}}).tone, 'bad');
  assert.equal(S.statusRow({byStatus: {confirmed: {n: 50, avgExcessReturn: 3}, invalidated: {n: 500, avgExcessReturn: 0}}}), null);
  assert.equal(S.radarCard(null, null), null);
  const good = S.radarCard({takerRecord: {...taker, beat: 60, meanExcessReturn: 1.2}}, null);
  assert.match(good.bottom, /Some sign of an edge/);
  const none = S.radarCard({forecastJournal: {stats: forecasts}}, journal);
  assert.match(none.bottom, /No proven edge yet/, 'no Taker record yet: the general line');
});

test('Markets, as on 28 Nov: too few settled, but the direction is shown', () => {
  const card = S.marketsCard(miro);
  assert.equal(card.rows[0].verdict, 'Too few settled yet');
  assert.equal(card.rows[0].detail, '7 questions have settled; a verdict needs 30. So far the market price has been closer: 0.130 for the price against 0.177 for our read (lower is better).');
  assert.match(card.bottom, /the market price is the better guess/);
  assert.equal(S.marketsCard({stats: {nResolved: 3, brierOurs: 0.1, brierMarket: 0.2}}).rows[0].detail, '3 questions have settled; a verdict needs 30.', 'under five: no direction');
  assert.equal(S.marketsCard({stats: {nResolved: 40, brierOurs: 0.15, brierMarket: 0.17}}).rows[0].verdict, 'Has beaten the market price');
  assert.equal(S.marketsCard({stats: {nResolved: 40, brierOurs: 0.171, brierMarket: 0.17}}).rows[0].verdict, 'About level with the market price');
  assert.equal(S.marketsCard(null), null);
});

// 28 Nov 2026: the picks against every name on the list, on the same runs.
test('picks vs the whole list: the replay\'s figures read worse, and the bottom line says so', () => {
  const list = {picks: 474, resolved: 393, beat: 210, meanExcessReturn: -0.3, medianExcessReturn: 0.52, effectiveSample: 56, since: '2026-10-05'};
  const row = S.listRow(taker, list);
  assert.equal(row.label, 'Picks vs list'); assert.equal(row.tone, 'bad'); assert.equal(row.verdict, 'Picks have done worse than the whole list');
  assert.equal(row.detail, 'On the same runs, 38% of picks beat their benchmark against 53% of every listed name; average −2.8 against −0.3 points over ten sessions.');
  const card = S.radarCard({takerRecord: taker, listRecord: list, forecastJournal: {stats: forecasts}}, journal);
  assert.deepEqual(card.rows.map((r) => r.key), ['taker', 'list', 'forecasts', 'ranking', 'status'], 'right after the picks');
  assert.match(card.bottom, /lagged both their benchmarks and the rest of the list/);
  assert.equal(S.listRow(taker, {...list, resolved: 30}).verdict, 'Too few scored yet');
  assert.equal(S.listRow({...taker, beat: 50, meanExcessReturn: 0.1}, list).verdict, 'Picks about level with the whole list', 'a higher share but a lower average is level');
  assert.equal(S.listRow({...taker, beat: 60, meanExcessReturn: 1.5}, list).tone, 'good');
  assert.equal(S.listRow(taker, null), null, 'no list record yet: no row');
  const listOnly = S.radarCard({takerRecord: {...taker, beat: 44, meanExcessReturn: -1.0}, listRecord: {...list, meanExcessReturn: 0.4}}, null);
  assert.match(listOnly.bottom, /picking the top names has done worse than the list as a whole/);
});

// 28 Nov 2026: the challenger rule, tracked forward beside the picks. From
// 23 Dec it is judged run by run, only where the two rules picked differently.
const side = {picks: 30, resolved: 24, beat: 12, meanExcessReturn: 0};
const paired = (cm, tm, ahead, windows = 10, runs = 28) => ({since: '2026-11-30', challenger: side, taker: side, runs: {total: 40, differ: 32}, paired: {runs, ahead, challengerMean: cm, takerMean: tm, calendarWindows: windows}});
test('challenger: tracked, then compared on the runs where the rules differed', () => {
  assert.match(S.challengerRow(null, ['XLV']).detail, /recorded beside the picks from this run\. This run it would pick XLV\./, 'the first run, before any record');
  assert.equal(S.challengerRow(null, undefined), null, 'an older Radar doc: no row');
  const now = S.challengerRow({...paired(3.51, 4.2, 0, 1, 1), runs: {total: 11, differ: 9}}, ['ITA', 'XLY', 'XLI']);
  assert.equal(now.label, 'Challenger'); assert.equal(now.tone, 'wait'); assert.equal(now.verdict, 'Being tracked');
  assert.equal(now.detail, 'No chase, one per theme, recorded since 30 Nov. The two rules picked different names on 9 of 11 runs; only those can tell them apart, and 1 has been scored, over 1 separate ten-session period. A verdict needs 10 separate ten-session periods of such runs. This run it would pick ITA, XLY, XLI.');
  const ahead = S.challengerRow(paired(0.9, -1.2, 17), ['XLV']);
  assert.equal(ahead.verdict, 'Ahead of the current picks'); assert.equal(ahead.tone, 'good');
  assert.equal(ahead.detail, 'No chase, one per theme: on the 28 scored runs since 30 Nov where the two rules picked different names, its picks averaged +0.9 against −1.2 for the current picks, and it was ahead on 17 (ten sessions, over 10 separate ten-session periods). This run it would pick XLV.');
  assert.equal(S.challengerRow(paired(-1.5, 0.8, 9), []).verdict, 'Behind the current picks');
  assert.equal(S.challengerRow(paired(0.2, 0.1, 14), []).verdict, 'Level with the current picks');
  assert.equal(S.challengerRow(paired(2, 0, 9), []).verdict, 'Level with the current picks', 'a lead made by a few runs is not ahead');
  const card = S.radarCard({takerRecord: taker, challengerRecord: paired(0.9, -1.2, 17), challengerPicks: ['XLV'], forecastJournal: {stats: forecasts}}, journal);
  assert.deepEqual(card.rows.map((r) => r.key), ['taker', 'challenger', 'forecasts', 'ranking', 'status']);
  assert.match(card.bottom, /lagged their benchmarks/, 'the challenger never changes the bottom line');
});

// 23 Dec 2026: the Wildcard box, as replayed on the real runs that day.
test('Wildcard: scored like Taker, then against forming names on the same days', () => {
  const wild = {picks: 41, resolved: 34, beat: 5, meanExcessReturn: -4.24, effectiveSample: 14, calendarWindows: 1, since: '2026-10-05', sameDay: {days: 21, ahead: 5, picksMean: -4.01, peersMean: 0.86}};
  const row = S.wildcardRow(wild);
  assert.equal(row.label, 'Wildcard'); assert.equal(row.tone, 'bad');
  assert.equal(row.detail, '5 of 34 scored picks beat their benchmark over ten sessions; the average pick trailed by 4.2 points (since 5 Oct, 1 separate ten-session period). On the same days the other forming names averaged +0.9 against −4.0; Wildcard was ahead on 5 of 21 days.');
  assert.equal(S.wildcardLine(wild), 'Record: 5 of 34 beat their benchmark since 5 Oct.');
  assert.doesNotMatch(S.wildcardRow({...wild, sameDay: {days: 4, ahead: 3, picksMean: 1, peersMean: 0}}).detail, /same days/, 'too few days to compare');
  assert.equal(S.wildcardRow({...wild, resolved: 9}).tone, 'wait'); assert.equal(S.wildcardLine({...wild, resolved: 9}), '');
  assert.equal(S.wildcardRow(null), null); assert.equal(S.wildcardLine(undefined), '');
  const card = S.radarCard({takerRecord: taker, wildcardRecord: wild, forecastJournal: {stats: forecasts}}, journal);
  assert.deepEqual(card.rows.map((r) => r.key), ['taker', 'wildcard', 'forecasts', 'ranking', 'status']);
  assert.match(card.bottom, /Taker and Wildcard picks have both lagged their benchmarks: treat them/);
  const list = {picks: 611, resolved: 515, beat: 268, meanExcessReturn: -0.2};
  assert.match(S.radarCard({takerRecord: taker, listRecord: list, wildcardRecord: wild}, null).bottom, /, and the whole list has done better than Taker: treat/);
  assert.match(S.radarCard({takerRecord: {...taker, beat: 60, meanExcessReturn: 1.2}, wildcardRecord: wild}, null).bottom, /So far the Wildcard picks have lagged/);
});

// 23 Dec 2026: many picks can come from two fortnights, so the challenger needs
// ten separate periods, and no row shows the per-stock count.
test('challenger: too few separate periods is not a verdict', () => {
  assert.equal(S.challengerRow(paired(2, -2, 25, 2), []).tone, 'wait'); assert.equal(S.challengerRow(paired(2, -2, 25, 9), []).tone, 'wait');
  assert.equal(S.challengerRow(paired(2, -2, 25, 10), []).tone, 'good');
  const old = S.challengerRow({...paired(2, -2, 25), paired: undefined}, []);
  assert.equal(old.tone, 'wait', 'a run from before the comparison was stored'); assert.doesNotMatch(old.detail, /undefined|NaN|scored/);
});
test('a record without the calendar count shows no count at all', () => {
  const row = S.takerRow({picks: 148, resolved: 125, beat: 52, meanExcessReturn: -1.93, effectiveSample: 32, since: '2026-10-05'});
  assert.match(row.detail, /\(since 5 Oct\)\.$/); assert.doesNotMatch(row.detail, /32|independent/);
});
