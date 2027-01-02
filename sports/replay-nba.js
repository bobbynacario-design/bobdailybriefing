// Read-only evaluation of daily NBA snapshots. No refresh, re-fitting or journal writes.
import { decodeArchive } from './forecast-archive.js';
import { pathToFileURL } from 'node:url';
import { applicationDefault, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

import { DAY, probability, final, identical, marginModel, interval } from './nba-evaluation.js';

export function replayNba(snapshots, journal) {
  const days = snapshots.filter(d => d?.refreshStatus === 'ok' && !d.fallback &&
    Number.isFinite(Date.parse(d.lastSuccessfulAt)) && Array.isArray(d.matches))
    .sort((a, b) => Date.parse(a.lastSuccessfulAt) - Date.parse(b.lastSuccessfulAt));
  const outcomes = new Map(), latest = new Map();
  const locks = new Map(decodeArchive(journal?.archive).map(c => [c[0], {
    home:c[1], away:c[2], pHome:c[3], favorite:c[4], firstSeen:c[6], utcDate:c[7], winner:c[13], resolved:true
  }]));
  for (const d of days) {
    for (const m of d.matches) {
      if (m.id && final(m) && Date.parse(m.utcDate) < Date.parse(d.lastSuccessfulAt)) outcomes.set(m.id, m);
    }
  }
  for (const d of days) {
    const at = Date.parse(d.lastSuccessfulAt);
    const estimate = marginModel(d.matches, at);
    for (const m of d.matches) {
      const result = outcomes.get(m.id);
      if (!identical(result, m) || m.status !== 'SCHEDULED' || m.stage !== 'regular-season' ||
          !probability(m.projection?.probs?.home)) continue;
      const tip = Math.min(Date.parse(result.utcDate), Date.parse(m.utcDate));
      if (!(at < tip)) continue;
      const winner = result.score.home > result.score.away ? result.home : result.away;
      const lock = journal?.preds?.[m.id] || locks.get(m.id);
      const first = Date.parse(lock?.firstSeen);
      const validLock = identical(lock, m) && lock.resolved && lock.winner === winner &&
        [m.home, m.away].includes(lock.favorite) &&
        first < Date.parse(lock.utcDate) && first <= at && probability(lock.pHome);
      const seen = Date.parse(m.market?.observedAt);
      const matched = seen < tip && Math.abs(seen - at) < 60000 && probability(m.market?.pHome);
      // Select the snapshot before checking for a quote or a directional pick.
      // A later toss-up must supersede an earlier lean in this replay.
      latest.set(m.id, {
        date: result.utcDate.slice(0, 10), y: Number(winner === m.home),
        hours: (Math.max(Date.parse(m.utcDate), Date.parse(result.utcDate)) - at) / 3600000,
        original: validLock ? lock.pHome : null, form: m.projection.probs.home,
        pick: [m.home, m.away].includes(m.projection.favorite),
        margin: estimate(m), quote: matched ? m.market.pHome : null
      });
    }
  }
  return { snapshots: days.length, finished: outcomes.size, rows: [...latest.values()] };
}

function score(rows, forecast) {
  if (!rows.length) return null;
  const loss = rows.reduce((sum, r) => sum + (forecast(r) - r.y) ** 2, 0);
  return +(loss / rows.length).toFixed(4);
}

export function summarizeReplay({ snapshots, finished, rows }) {
  const daily = rows.filter(r => r.hours <= 24 && probability(r.margin));
  const paired = daily.filter(r => probability(r.quote));
  const locked = paired.filter(r => probability(r.original));
  const picks = locked.filter(r => r.pick);
  const flagged = paired.filter(r => Math.abs(Math.round((r.form - r.quote) * 100)) >= 5);
  const split = picks.filter(r => r.quote !== 0.5 && (r.quote > 0.5) !== (r.form > 0.5));
  const hits = (list, key) => list.filter(r => (r[key] > 0.5) === !!r.y).length;
  const scores = list => ({
    n: list.length, form: score(list, r => r.form), margin: score(list, r => r.margin),
    quote: score(list, r => r.quote), marginMinusForm95: interval(list, 'margin', 'form')
  });
  return {
    snapshots, finished, projected: rows.length, withinDay: daily.length,
    paired: { ...scores(paired), formQuoteAverage: score(paired, r => (r.form + r.quote) / 2),
      marginQuoteAverage: score(paired, r => (r.margin + r.quote) / 2) },
    withOriginal: { ...scores(locked), original: score(locked, r => r.original) },
    directional: { ...scores(picks), original: score(picks, r => r.original),
      originalHits: hits(picks, 'original'), formHits: hits(picks, 'form'),
      formMinusOriginal95: interval(picks, 'form', 'original'),
      disagreements: split.length, formWinsInDisagreements: hits(split, 'form') },
    fivePointGap: scores(flagged)
  };
}

async function main(from, to) {
  const valid = s => /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s)) &&
    new Date(s).toISOString().slice(0, 10) === s;
  if (!valid(from) || !valid(to) || from > to || Date.parse(to) - Date.parse(from) >= 120 * DAY) {
    throw new Error('Pass two YYYY-MM-DD archive dates in order, up to 120 days inclusive.');
  }
  initializeApp({ credential: applicationDefault(), projectId: 'pokerhq-a67e4' });
  const db = getFirestore();
  try {
    const collection = db.collection('briefings-bob');
    const journal = await collection.doc('sports-nba-journal').get();
    if (!journal.exists) throw new Error('NBA journal missing');
    const refs = [], snapshots = [];
    for (let t = Date.parse(from); t <= Date.parse(to); t += DAY) {
      refs.push(collection.doc('sports-' + new Date(t).toISOString().slice(0, 10)));
    }
    const fieldMask = ['matches', 'lastSuccessfulAt', 'refreshStatus', 'fallback'].map(k => 'modules.nba.' + k);
    for (let i = 0; i < refs.length; i += 10) {
      const docs = await db.getAll(...refs.slice(i, i + 10), { fieldMask });
      for (const doc of docs) snapshots.push(doc.data()?.modules?.nba);
    }
    console.log(JSON.stringify(summarizeReplay(replayNba(snapshots, journal.data())), null, 2));
  } finally {
    await db.terminate();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(...process.argv.slice(2)).catch(error => { console.error(error.message); process.exitCode = 1; });
}
