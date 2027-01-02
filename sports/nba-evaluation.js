const DAY = 86400000;
const probability = p => Number.isFinite(p) && p >= 0 && p <= 1;
const final = m => m.stage === 'regular-season' && m.status === 'FINISHED' &&
  Number.isFinite(m.score?.home) && Number.isFinite(m.score?.away) && m.score.home !== m.score.away;
const identical = (a, b) => a && a.home === b.home && a.away === b.away;

// Exploratory alternative. Only scores already final in this snapshot contribute.
function marginModel(matches, at) {
  const teams = new Map();
  for (const m of matches) {
    const age = at - Date.parse(m.utcDate);
    if (!final(m) || !(age > 0 && age <= 45 * DAY)) continue;
    for (const side of ['home', 'away']) {
      const row = teams.get(m[side]) || { games: 0, total: 0 };
      row.games++;
      row.total += side === 'home' ? m.score.home - m.score.away : m.score.away - m.score.home;
      teams.set(m[side], row);
    }
  }
  const strength = row => row.total / (row.games + 8);
  return m => {
    const h = teams.get(m.home), a = teams.get(m.away);
    if (!(h?.games >= 3 && a?.games >= 3)) return null;
    const rest = Number(!!m.rest?.away?.backToBack) - Number(!!m.rest?.home?.backToBack);
    const margin = strength(h) - strength(a) + 2 + 1.5 * rest;
    return 1 / (1 + Math.exp(-margin / 8));
  };
}

// Paired differences, resampling whole UTC dates to keep same-day games together.
function interval(rows, a, b) {
  if (!rows.length) return null;
  const dates = new Map();
  for (const r of rows) {
    const block = dates.get(r.date) || { n: 0, sum: 0 };
    block.n++;
    block.sum += (r[a] - r.y) ** 2 - (r[b] - r.y) ** 2;
    dates.set(r.date, block);
  }
  const blocks = [...dates.values()];
  if (blocks.length < 2) return null;
  let seed = 42;
  const draws = Array.from({ length: 10000 }, () => {
    let n = 0, sum = 0;
    for (let i = 0; i < blocks.length; i++) {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      const block = blocks[Math.floor(seed / 4294967296 * blocks.length)];
      n += block.n;
      sum += block.sum;
    }
    return sum / n;
  }).sort((x, y) => x - y);
  return [draws[250], draws[9749]].map(x => +x.toFixed(4));
}

export { DAY, probability, final, identical, marginModel, interval };

const TRIAL = 'margin-45d-v1';
const TARGET = 300;
const round = x => Math.round(x * 1e4) / 1e4;
const average = (rows, fn) => rows.length ? round(rows.reduce((sum, r) => sum + fn(r), 0) / rows.length) : null;
const brier = (rows, key) => average(rows, r => (r[key] - r.y) ** 2);
const hits = (rows, key) => rows.filter(r => (r[key] > 0.5) === !!r.y).length;
export function onGameDay(at, tip) {
  const lead = Date.parse(tip) - Date.parse(at);
  return lead > 0 && lead <= DAY;
}
export function sameQuote(at, seen, tip) {
  return Date.parse(seen) < Date.parse(tip) && Math.abs(Date.parse(at) - Date.parse(seen)) < 60000;
}

// Keep the entire observation together. A single text field avoids indexing each
// diagnostic in every one of the 500 active rows.
export function captureGameDay(row, game, at, estimate) {
  if (!onGameDay(at, game.utcDate) || !probability(game.projection?.probs?.home) ||
      Date.parse(row.gdSeenAt) > Date.parse(at)) return;
  const quote = game.market;
  const matched = probability(quote?.pHome) && Date.parse(quote.observedAt) <= Date.parse(at) && sameQuote(at, quote.observedAt, game.utcDate);
  const version = game.projection.modelVersion;
  const trial = version === 'nba-form-v1' && game.stage === 'regular-season';
  row.gdHome = game.projection.probs.home;
  row.gdSeenAt = at;
  row.gdSnapshot = JSON.stringify({
    tip: game.utcDate, version, pick: game.projection.favorite || null,
    quote: matched ? quote.pHome : null, quoteAt: matched ? quote.observedAt : null,
    trial: trial ? TRIAL : null, margin: trial ? estimate(game) : null
  });
}

function observation(p) {
  const tip = p.finalTip || p.utcDate;
  if (!probability(p.gdHome) || !onGameDay(p.gdSeenAt, tip) ||
      !(Date.parse(p.firstSeen) <= Date.parse(p.gdSeenAt))) return null;
  const meta = p.gdSnapshot ? JSON.parse(p.gdSnapshot) : null;
  if (meta && !onGameDay(p.gdSeenAt, meta.tip)) return null;
  // Before paired snapshots, only keep a price verifiably from the same refresh.
  const q = meta ? meta.quote : p.mktHome;
  const seen = meta ? meta.quoteAt : p.mktSeenAt;
  const paired = probability(q) && sameQuote(p.gdSeenAt, seen, tip) &&
    (meta ? sameQuote(p.gdSeenAt, seen, meta.tip) : p.mktBrier != null);
  return {
    id: p.id, date: tip.slice(0, 10), resolvedAt: p.resolvedAt, y: Number(p.winner === p.home),
    first: p.favorite ? p.pHome : null, form: p.gdHome,
    pick: meta ? !!meta.pick : p.gdHome >= .55 || p.gdHome <= .45,
    quote: paired ? q : null, legacy: !meta || !!meta.historical,
    eligible: meta?.trial === TRIAL && meta.version === 'nba-form-v1', margin: meta?.margin
  };
}

function trialStats(rows) {
  const eligible = rows.filter(r => r.eligible).sort((a, b) =>
    String(a.resolvedAt).localeCompare(String(b.resolvedAt)) || String(a.id).localeCompare(String(b.id)));
  const pairs = [];
  let total = 0;
  for (const r of eligible) {
    total++;
    if (probability(r.margin)) pairs.push(r);
    if (pairs.length === TARGET) break;
  }
  const scores = key => {
    const picks = pairs.filter(r => key === 'form' ? r.pick : r[key] >= .55 || r[key] <= .45);
    return { brier: brier(pairs, key), logLoss: average(pairs, r =>
      -Math.log(Math.max(1e-12, r.y ? r[key] : 1 - r[key]))),
      picks: picks.length, correct: hits(picks, key) };
  };
  const form = scores('form'), margin = scores('margin');
  const quoted = pairs.filter(r => probability(r.quote));
  const complete = pairs.length === TARGET;
  const range = complete ? interval(pairs, 'margin', 'form') : null;
  const better = range && range[1] < 0 && margin.logLoss < form.logLoss && total === TARGET;
  return { version: TRIAL, n: pairs.length, eligible: total, target: TARGET, form, margin, range,
    decision: !complete ? 'collecting' : better ? 'review' : 'extend',
    market: { n: quoted.length, form: brier(quoted, 'form'), margin: brier(quoted, 'margin'), quote: brier(quoted, 'quote') } };
}

export function evaluateGameDay(resolved) {
  const rows = resolved.map(observation).filter(Boolean);
  const picks = rows.filter(r => r.pick && probability(r.first));
  const paired = rows.filter(r => probability(r.quote) && probability(r.first));
  const quoted = paired.filter(r => r.pick && r.quote !== .5);
  return {
    trial: trialStats(rows),
    gameDay: !rows.length ? null : {
      n: rows.length, picks: picks.length, correct: hits(picks, 'form'), firstCorrect: hits(picks, 'first'),
      brier: brier(rows, 'form'), legacy: rows.filter(r => r.legacy).length,
      quoted: quoted.length, marketCorrect: hits(quoted, 'quote'),
      paired: { n: paired.length, firstBrier: brier(paired, 'first'), formBrier: brier(paired, 'form'),
        marketBrier: brier(paired, 'quote'), firstCorrect: hits(quoted, 'first'), formCorrect: hits(quoted, 'form') }
    }
  };
}
