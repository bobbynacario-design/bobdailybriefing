// lib/feed-health.js
//
// Shared run-health recorder for the local refresh scripts (radar, ph, miro,
// sports). The only I/O is a merge-write on the single doc
// briefings-bob/feed-health, which the app reads to render its freshness strip.
//
// WHY this exists: on 2026-07-27 the radar had been silently missing roughly one
// day in four for a month — the machine was asleep at 06:00, or the catch-up run
// fired before Wi-Fi was up and died on the first fetch. Nothing surfaced that.
// Diagnosing it needed a 990 KB append-only log plus the Windows power-event log.
// A feed that stops updating must be visible IN THE APP, with its cause.
//
// Shape:
//   { updated, feeds: { <feed>: {
//       lastRunAt,   // the script ran and reached a recorded outcome
//       lastOkAt,    // last usable refresh (ok, partial or skipped)
//       status,      // 'ok' | 'partial' | 'skipped' | 'failed'
//       asOf,        // data date the run produced/confirmed
//       durationMs,
//       stage,       // on failure: which step died ('fetch-bars', 'write', ...)
//       message      // short error text, never a stack
//   } } }
//
// Each script merge-writes ONLY its own key, so concurrent runs never clobber
// each other and fields that are not sent (notably lastOkAt on a failed run)
// survive untouched.
//
// A run killed outright — machine asleep, process hard-killed — writes nothing
// at all. That is intentional and is the point: the app treats a stale
// lastRunAt as "this never ran", which is a different failure from "it ran and
// broke". Only handled outcomes are recorded.
//
// Telemetry must NEVER break a feature, so every function here swallows errors.
//
// ESM module — imported by the refresh scripts via `../lib/feed-health.js`.

var HEALTH_DOC = 'feed-health';

// Seven Manila calendar days. Keep the worst outcome even after recovery.
export function runHistory(history, now, status) {
  const day = time => new Date(time + 8 * 3600000).toISOString().slice(0, 10);
  const time = Date.parse(now), today = day(time), start = day(time - 6 * 86400000);
  const rows = (Array.isArray(history) ? history : []).filter(r => r.day >= start && r.day < today);
  const prev = (Array.isArray(history) ? history : []).find(r => r.day === today);
  return rows.concat({day: today, runs: (prev?.runs || 0) + 1,
    failed: (prev?.failed || 0) + Number(status === 'failed'),
    partial: (prev?.partial || 0) + Number(status === 'partial')});
}

// Record one feed's run outcome. No-throw.
//   feed  — 'radar' | 'ph' | 'miro' | 'sports'
//   rec   — { status, asOf, durationMs, stage, message }
async function recordRunHealth(db, feed, rec) {
  try {
    if (!db || !feed) return;
    rec = rec || {};
    var now = new Date().toISOString();
    var status = rec.status || 'ok';
    var entry = {
      lastRunAt: now,
      status: status,
      stage: rec.stage || null,
      message: String(rec.message || '').slice(0, 300)
    };
    // 'skipped' means the run found today's data already written — the feed is
    // healthy, so it counts as OK for freshness purposes.
    if (status !== 'failed') entry.lastOkAt = now;
    if (rec.asOf) entry.asOf = String(rec.asOf);
    if (rec.durationMs != null && isFinite(rec.durationMs)) {
      entry.durationMs = Math.round(rec.durationMs);
    }
    if (Array.isArray(rec.checks)) entry.checks = rec.checks;
    const ref = db.collection('briefings-bob').doc(HEALTH_DOC);
    const save = async tx => {
      const snap = tx ? await tx.get(ref) : await ref.get();
      const previous = snap.data()?.feeds?.[feed];
      if (previous?.lastRunAt > now) return;
      entry.history = runHistory(previous?.history, now, status);
      if (status === 'ok' || status === 'skipped') entry.lastFullAt = now;
      else if (!previous?.lastFullAt && previous?.lastOkAt && previous.status === 'ok') entry.lastFullAt = previous.lastOkAt;
      const update = {updated: now, feeds: {[feed]: entry}};
      if (tx) tx.set(ref, update, {merge: true});
      else await ref.set(update, {merge: true});
    };
    if (db.runTransaction) await db.runTransaction(save);
    else await save();
    console.log('feed-health: ' + feed + ' = ' + status +
      (entry.asOf ? ' (asOf ' + entry.asOf + ')' : '') +
      (entry.stage ? ' at ' + entry.stage : ''));
  } catch (e) {
    console.log('recordRunHealth failed (' + (e.message || e) + ') — health not recorded.');
  }
}

// Tiny helper so a script can track which step it is on and report that step
// when it dies. Usage: var stage = makeStage(); stage.set('fetch-bars'); ...
// then on failure pass stage.get() as rec.stage.
function makeStage(initial) {
  var current = initial || 'start';
  return {
    set: function (s) { current = s; return s; },
    get: function () { return current; }
  };
}

export { recordRunHealth, makeStage };
