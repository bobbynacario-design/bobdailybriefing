// radar/splits.js
//
// Keeps briefings-bob/radar-splits (no uid, like the other Radar docs): the
// share splits that happened after a Radar price was stored, so Decisions can
// compare an old price with today's (lib/share-splits.js says how they are
// found). Each run compares the stored runs it has not yet cleared with the
// adjusted bars it has just fetched, so it costs no extra price request. With no
// record it reads every stored run once.
import '../lib/share-splits.js';

const { DOC, findSplits, mergeSplits } = globalThis.ShareSplits;
const FIRST_RUN = '2026-06-01';

// The prices one stored run holds, for the shares and the two index funds.
// Crypto has no splits, and its daily close moves with the hour it is read.
function pricesFromRun(doc, symbols) {
  const prices = {};
  const wanted = new Set(symbols);
  for (const [symbol, close] of Object.entries((doc && doc.benchmarks) || {})) if (wanted.has(symbol)) prices[symbol] = {close, asOf: doc.asOf};
  for (const s of (doc && Array.isArray(doc.signals) ? doc.signals : [])) {
    if (s && wanted.has(s.symbol) && s.close != null) prices[s.symbol] = {close: s.close, asOf: s.dataAsOf || doc.asOf};
  }
  return prices;
}

// prior: the stored record or null. runs: [{dateKey, doc}] from runsFrom(prior)
// up to, not including, this run. checkedThrough is the newest run compared, and
// the next run compares it again: a split after it shows on that run's prices.
function measureSplits(prior, runs, bars, symbols, nowAsOf, now) {
  const found = findSplits(runs.map((r) => ({dateKey: r.dateKey, prices: pricesFromRun(r.doc, symbols)})), bars, nowAsOf);
  const last = runs.map((r) => r.dateKey).sort().pop();
  return {version: 1, generatedAt: now, checkedThrough: last || (prior && prior.checkedThrough) || null,
    splits: mergeSplits(prior && prior.splits, found.splits), unclear: found.unclear};
}
function runsFrom(prior) { return (prior && prior.checkedThrough) || FIRST_RUN; }

export { DOC as SPLITS_DOC, pricesFromRun, measureSplits, runsFrom };
