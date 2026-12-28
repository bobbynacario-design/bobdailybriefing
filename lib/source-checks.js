// lib/source-checks.js
// Which of a feed's sources have stopped answering, from the per-source checks
// its run record keeps (feed-health `checks`, written by grounding/publisher).
//
// A run that loses some sources is only "partial", and the daily check warned
// on a failed feed or a refused series alone. From 23 to 29 Dec 2026 the ABS
// site was offline and it still said "OK, nothing needs you".
//
// Pure: no I/O, so it is tested without the database.

// Longer than the one or two bad days some sites give GitHub's machines (AIP,
// December 2026), which cost no figure.
export const QUIET_HOURS = 72;

const plain = (error) => String(error || 'no reason given').replace(/https?:\/\/([^/\s]+)\S*/g, '$1').slice(0, 140);

// { stopped, never }, each one entry per publisher (a series id starts with it:
// abs_, fwo_, aip_). `stopped` read before and has not for `hours`; `never` has
// no good read on record, so it is a known gap and not news.
// A refusal (blocked) is left out: the watch states already report it.
export function sourceProblems(checks, now = Date.now(), hours = QUIET_HOURS) {
  const stopped = new Map(), never = new Map();
  (Array.isArray(checks) ? checks : []).forEach((c) => {
    if (!c || !c.seriesId || !c.error || c.blocked) return;
    const ok = Date.parse(c.lastOkAt || '');
    if (Number.isFinite(ok) && now - ok < hours * 3600000) return;
    const to = Number.isFinite(ok) ? stopped : never, source = String(c.seriesId).split('_')[0];
    const g = to.get(source) || {source, series: [], titles: [], since: null, runs: 0, reasons: []};
    g.series.push(c.seriesId);
    g.titles.push(c.title || c.seriesId);
    if (Number.isFinite(ok) && (!g.since || ok < Date.parse(g.since))) g.since = c.lastOkAt;
    g.runs = Math.max(g.runs, Number(c.failures) || 0);
    if (!g.reasons.includes(plain(c.error))) g.reasons.push(plain(c.error));
    to.set(source, g);
  });
  return {stopped: [...stopped.values()], never: [...never.values()]};
}

// "CPI, all groups, annual change (Australia) and 3 more".
export function sourceNames(g) {
  return g.titles[0] + (g.titles.length > 1 ? ' and ' + (g.titles.length - 1) + ' more' : '');
}
