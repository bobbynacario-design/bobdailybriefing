import test from 'node:test';
import assert from 'node:assert/strict';
import { replayNba, summarizeReplay } from './replay-nba.js';

const at = hour => new Date(Date.UTC(2026, 11, 10, hour)).toISOString();
const game = { id: 'one', stage: 'regular-season', home: 'H', away: 'A', utcDate: at(18) };
const history = [1, 2, 3].map(day => ({
  ...game, id: 'prior-' + day, utcDate: at(-48 * day), status: 'FINISHED', score: { home: 110, away: 100 }
}));
const snapshot = (hour, match) => ({
  refreshStatus: 'ok', lastSuccessfulAt: at(hour), matches: [...history, match]
});
const scheduled = (hour, p) => snapshot(hour, {
  ...game, status: 'SCHEDULED', market: { observedAt: at(hour), pHome: 0.6 },
  projection: { favorite: p >= 0.55 ? 'H' : null, probs: { home: p } }
});
const result = snapshot(22, { ...game, status: 'FINISHED', score: { home: 100, away: 101 } });
const journal = { preds: { one: {
  ...game, firstSeen: at(-100), pHome: 0.7, favorite: 'H', resolved: true, winner: 'A'
} } };

test('a later toss-up replaces the pick and still counts for probability scoring', () => {
  const replay = replayNba([result, scheduled(15, 0.51), scheduled(12, 0.65)], journal);
  const stats = summarizeReplay(replay);
  assert.equal(stats.withOriginal.original, 0.49);
  assert.equal(stats.paired.form, 0.2601);
  assert.equal(stats.directional.n, 0);
  assert.equal(replay.rows[0].margin, 1 / (1 + Math.exp(-(60 / 11 + 2) / 8)));
});

test('ignore late observations, changed opponents, retained data and time moved forward', () => {
  const changed = scheduled(14, 0.9);
  changed.matches.at(-1).away = 'B';
  const moved = scheduled(17, 0.9);
  moved.matches.at(-1).utcDate = at(16);
  const replay = replayNba([scheduled(12, 0.65), changed, moved,
    { ...scheduled(15, 0.9), fallback: true }, scheduled(18, 0.9), result], journal);
  assert.equal(replay.rows.length, 1);
  assert.equal(replay.rows[0].form, 0.65);
  assert.equal(summarizeReplay(replay).directional.originalHits, 0);
});

test('do not reach back to a different snapshot to find a quote or use a future lock', () => {
  const stale = scheduled(14, 0.68);
  stale.matches.at(-1).market.observedAt = at(12);
  const later = { preds: { one: { ...journal.preds.one, firstSeen: at(15) } } };
  const replay = replayNba([scheduled(12, 0.65), stale, result], later);
  assert.equal(replay.rows[0].original, null);
  assert.equal(summarizeReplay(replay).paired.n, 0);
  assert.equal(summarizeReplay(replayNba([scheduled(-7, 0.62), result], journal)).withinDay, 0);
});
