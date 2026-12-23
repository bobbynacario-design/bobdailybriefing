// radar/taker-record.js
//
// The Taker picks' own record (28 Nov 2026). The Money line on Today shows
// Radar's Taker picks, and nothing measured them: the forecast journal scores
// the forecast panel's probabilities, and radar-journal re-scores history. This
// scores every published Taker pick forward, exactly as the forecasts are
// scored (forecast-journal.js): from the first completed close after the day
// the pick was published to ten matched sessions later, against the benchmark
// the pick was judged against. No trading costs. Display only: it never feeds
// the score, the status or the picks.
//
// Stored in briefings-bob/radar-taker-record (no uid, like the other Radar
// docs). One entry per pick, a few hundred bytes each; at two picks a run and
// three runs a week that is well under 100 KB a year.
import { HORIZON, completedThrough, pairedBars, effectiveSample } from './forecast-journal.js';

const RECORD_DOC = 'radar-taker-record';
// The whole list on the same runs (28 Nov 2026): every name that was not
// Invalidated, scored the same way, so the card can say whether picking the
// top names has added anything over the list itself. On replay the average
// listed name (53% beat their benchmark, -0.3 points) had done better than the
// Taker picks (38%, -2.8). About eleven names a run at about 220 bytes each
// (104 KB after two months), so it keeps one year and at most 3,000 names,
// about 660 KB, under Firestore's 1 MB a document.
const LIST_DOC = 'radar-list-record';
const LIST_KEEP_DAYS = 365;
const LIST_MAX_ENTRIES = 3000;
const UNAVAILABLE_AFTER_DAYS = 60;
const RECENT = 12;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

function pickKey(symbol, dateKey) { return symbol + '|' + dateKey; }

// One Radar run's Taker picks as pending entries. A pick whose benchmark the
// run does not name cannot be scored, so it is left out.
function picksFromRun(doc, dateKey) {
  if (!doc || !DAY.test(String(dateKey || '')) || !doc.picks || !Array.isArray(doc.picks.taker)) return [];
  const signals = Array.isArray(doc.signals) ? doc.signals : [];
  return doc.picks.taker.map((symbol) => {
    const s = signals.find((x) => x && x.symbol === symbol) || {};
    if (!symbol || !s.benchmark) return null;
    return {key: pickKey(symbol, dateKey), symbol, benchmark: s.benchmark, theme: s.theme || null, dateKey,
      generatedAt: doc.generatedAt || dateKey + 'T00:00:00.000Z', score: Number.isFinite(s.score) ? s.score : null, status: 'pending'};
  }).filter(Boolean);
}

// The challenger rule's picks (catalysts.js challengerPicks), stored on each
// run from 30 Nov 2026 as doc.challengerPicks and scored exactly like the
// Taker picks, forward only: older runs have none, so nothing is backfilled.
const CHALLENGER_DOC = 'radar-challenger-record';
function challengerFromRun(doc, dateKey) {
  if (!doc || !Array.isArray(doc.challengerPicks)) return [];
  return picksFromRun({generatedAt: doc.generatedAt, signals: doc.signals, picks: {taker: doc.challengerPicks}}, dateKey);
}

// Every listed name on a run that made Taker picks (the same runs the picks
// come from), as compact pending entries.
function listFromRun(doc, dateKey) {
  if (!doc || !DAY.test(String(dateKey || '')) || !doc.picks || !Array.isArray(doc.picks.taker) || !doc.picks.taker.length) return [];
  return (Array.isArray(doc.signals) ? doc.signals : []).filter((s) => s && s.symbol && s.benchmark && s.symbol !== s.benchmark && s.status !== 'invalidated')
    .map((s) => ({key: pickKey(s.symbol, dateKey), symbol: s.symbol, benchmark: s.benchmark, dateKey,
      generatedAt: doc.generatedAt || dateKey + 'T00:00:00.000Z', status: 'pending'}));
}

// The Wildcard picks (23 Dec 2026). Nothing had measured that box: on replay 5
// of its 34 scored picks since 5 Oct beat their benchmark (mean -4.2). Its
// peers are the other forming names on the same run that neither box took, so
// a bad week for the whole market is not read as a bad pick.
const WILDCARD_DOC = 'radar-wildcard-record';
function wildcardFromRun(doc, dateKey) {
  const wild = doc && doc.picks && Array.isArray(doc.picks.wildcard) ? doc.picks.wildcard : [];
  const picks = picksFromRun({generatedAt: doc && doc.generatedAt, signals: doc && doc.signals, picks: {taker: wild}}, dateKey);
  if (!picks.length) return {picks: [], peers: []};
  const taken = new Set(wild.concat(Array.isArray(doc.picks.taker) ? doc.picks.taker : []));
  const peers = doc.signals.filter((s) => s && s.symbol && s.benchmark && s.symbol !== s.benchmark && s.status === 'forming' && !taken.has(s.symbol))
    .map((s) => ({key: pickKey(s.symbol, dateKey), symbol: s.symbol, benchmark: s.benchmark, dateKey,
      generatedAt: doc.generatedAt || dateKey + 'T00:00:00.000Z', status: 'pending'}));
  return {picks, peers};
}

// Returns a new object; a stored entry is never edited in place. The start is
// a close after the day the pick was published, never one already known then.
function resolvePick(entry, bars, now) {
  if (entry.status !== 'pending') return entry;
  const pairs = pairedBars(bars, entry.symbol, entry.benchmark)
    .filter((b) => b.date > entry.generatedAt.slice(0, 10) && b.date <= completedThrough(now, entry.benchmark));
  if (pairs.length >= HORIZON + 1) {
    const start = pairs[0], end = pairs[HORIZON];
    const excess = (end.asset / start.asset - end.benchmark / start.benchmark) * 100;
    return {...entry, status: 'resolved', result: {start: start.date, end: end.date, excessReturn: Math.round(excess * 100) / 100}};
  }
  // Missing data cannot become a loss or a win.
  if (Date.parse(now) - Date.parse(entry.generatedAt) > UNAVAILABLE_AFTER_DAYS * 86400000) return {...entry, status: 'unavailable'};
  return entry;
}

// How many ten-session periods the record really covers (23 Dec 2026): the
// most scored windows that can be laid end to end on the calendar, whatever
// the symbol. effectiveSample counts per symbol and adds them up, which read
// as 32 on 125 picks when every pick since 5 Oct fitted into 5 periods, and
// names picked in the same weeks mostly rise and fall together.
function calendarWindows(entries) {
  const windows = entries.filter((e) => e.status === 'resolved' && e.result && e.result.start && e.result.end).map((e) => e.result)
    .sort((a, b) => a.end.localeCompare(b.end));
  let count = 0, lastEnd = '';
  for (const w of windows) if (w.start >= lastEnd) { count++; lastEnd = w.end; }
  return count;
}

function takerStats(entries) {
  const resolved = entries.filter((e) => e.status === 'resolved' && e.result);
  const excess = resolved.map((e) => e.result.excessReturn).sort((a, b) => a - b);
  const mean = excess.length ? excess.reduce((a, b) => a + b, 0) / excess.length : null;
  const median = excess.length ? (excess.length % 2 ? excess[(excess.length - 1) / 2] : (excess[excess.length / 2 - 1] + excess[excess.length / 2]) / 2) : null;
  const round = (v) => (v == null ? null : Math.round(v * 100) / 100);
  const days = entries.map((e) => e.dateKey).filter(Boolean).sort();
  return {
    picks: entries.length, resolved: resolved.length,
    pending: entries.filter((e) => e.status === 'pending').length,
    unavailable: entries.filter((e) => e.status === 'unavailable').length,
    beat: resolved.filter((e) => e.result.excessReturn > 0).length,
    meanExcessReturn: round(mean), medianExcessReturn: round(median),
    effectiveSample: effectiveSample(resolved).total, calendarWindows: calendarWindows(resolved),
    since: days[0] || null,
    recent: resolved.slice().sort((a, b) => b.result.end.localeCompare(a.result.end) || a.key.localeCompare(b.key)).slice(0, RECENT)
      .map((e) => ({symbol: e.symbol, dateKey: e.dateKey, benchmark: e.benchmark, excessReturn: e.result.excessReturn}))
  };
}

// prior: the stored record (or null); additions: picksFromRun (or
// listFromRun) entries, from this run and recent ones (a pick already stored
// is kept as first stored). opts.keepDays drops entries from runs older than
// that many days, so a long record cannot outgrow its document.
function measureTakerRecord(prior, additions, bars, now, opts) {
  const current = {...((prior && prior.entries) || {})};
  for (const entry of additions || []) if (entry && entry.key && !current[entry.key]) current[entry.key] = {...entry};
  const keepDays = opts && opts.keepDays;
  const cutoff = keepDays ? new Date(Date.parse(now) - keepDays * 86400000).toISOString().slice(0, 10) : '';
  let kept = Object.values(current).filter((entry) => !cutoff || entry.dateKey >= cutoff);
  // opts.maxEntries keeps only the newest runs' entries.
  if (opts && opts.maxEntries && kept.length > opts.maxEntries) kept = kept.sort((a, b) => b.dateKey.localeCompare(a.dateKey) || a.key.localeCompare(b.key)).slice(0, opts.maxEntries);
  const entries = kept.map((entry) => resolvePick(entry, bars, now));
  return {
    version: 1, horizon: HORIZON, generatedAt: now,
    entries: Object.fromEntries(entries.map((e) => [e.key, e])),
    stats: takerStats(entries),
    method: (opts && opts.method) || 'Every published Taker pick, from the first completed close after the day it was published to ten matched sessions later, against the benchmark it was judged against. No trading costs. Effective sample counts non-overlapping ten-session windows per symbol; related symbols still move together, so calendar windows counts the separate ten-session periods across all of them.'
  };
}

// Picks against peers day by day, each day counting once however many names it
// had. A day counts only when nothing on it is still waiting for its sessions.
function sameDayStats(picks, peers) {
  const byDay = (entries) => entries.reduce((days, e) => { (days[e.dateKey] = days[e.dateKey] || []).push(e); return days; }, {});
  const mean = (values) => values.reduce((a, b) => a + b, 0) / values.length;
  const a = byDay(picks), b = byDay(peers), rows = [];
  for (const day of Object.keys(a)) {
    const all = a[day].concat(b[day] || []);
    if (all.some((e) => e.status === 'pending')) continue;
    const mine = a[day].filter((e) => e.result), others = (b[day] || []).filter((e) => e.result);
    if (mine.length && others.length) rows.push([mean(mine.map((e) => e.result.excessReturn)), mean(others.map((e) => e.result.excessReturn))]);
  }
  const round = (v) => Math.round(v * 100) / 100;
  return {days: rows.length, ahead: rows.filter((r) => r[0] > r[1]).length,
    picksMean: rows.length ? round(mean(rows.map((r) => r[0]))) : null, peersMean: rows.length ? round(mean(rows.map((r) => r[1]))) : null};
}

// The challenger against the Taker picks run by run (23 Dec 2026), only on runs
// where the two rules picked different names: the same basket on both sides
// says nothing about which rule is better, and the challenger often picks one
// name against three, so each run counts once, not each pick. A run counts when
// nothing on either side is still waiting. calendarWindows takes each run's
// whole span. differs: {runDay: true when the baskets differed}.
function pairedStats(challenger, taker, differs) {
  const on = (entries) => entries.filter((e) => differs && differs[e.dateKey] === true);
  const mine = on(challenger), theirs = on(taker), s = sameDayStats(mine, theirs);
  const runs = {};
  for (const e of mine.concat(theirs)) (runs[e.dateKey] = runs[e.dateKey] || []).push(e);
  const spans = Object.keys(runs).filter((day) => sameDayStats(mine.filter((e) => e.dateKey === day), theirs.filter((e) => e.dateKey === day)).days).map((day) => {
    const done = runs[day].filter((e) => e.result).map((e) => e.result);
    return {status: 'resolved', result: {start: done.map((r) => r.start).sort()[0], end: done.map((r) => r.end).sort().pop()}};
  });
  return {runs: s.days, ahead: s.ahead, challengerMean: s.picksMean, takerMean: s.peersMean, calendarWindows: calendarWindows(spans)};
}

// The stored Wildcard record: both sides, and the stats the trust card reads.
// Like the list record, runs over a year old drop out.
function measureWildcardRecord(prior, additions, bars, now) {
  const opts = {keepDays: LIST_KEEP_DAYS, maxEntries: LIST_MAX_ENTRIES};
  const picks = measureTakerRecord(prior && prior.picks, additions.picks, bars, now, {...opts,
    method: 'Every published Wildcard pick, scored as the Taker picks are.'});
  const peers = measureTakerRecord(prior && prior.peers, additions.peers, bars, now, {...opts,
    method: 'The other forming names on the same runs that neither box picked, scored the same way.'});
  const s = picks.stats;
  return {version: 1, horizon: HORIZON, generatedAt: now, picks, peers,
    stats: {picks: s.picks, resolved: s.resolved, pending: s.pending, beat: s.beat, meanExcessReturn: s.meanExcessReturn, medianExcessReturn: s.medianExcessReturn,
      effectiveSample: s.effectiveSample, calendarWindows: s.calendarWindows, since: s.since, sameDay: sameDayStats(Object.values(picks.entries), Object.values(peers.entries))}};
}

export { WILDCARD_DOC, wildcardFromRun, sameDayStats, measureWildcardRecord, RECORD_DOC, LIST_DOC, LIST_KEEP_DAYS, LIST_MAX_ENTRIES, CHALLENGER_DOC, pickKey, picksFromRun, challengerFromRun, listFromRun, resolvePick, calendarWindows, pairedStats, takerStats, measureTakerRecord };
