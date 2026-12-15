import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runHistory} from './feed-health.js';
import './today-dashboard.js';

test('seven Manila days preserve earlier failures after recovery', () => {
  let rows = runHistory([], '2026-12-09T15:59:59Z', 'failed');
  rows = runHistory(rows, '2026-12-09T16:00:00Z', 'partial');
  rows = runHistory(rows, '2026-12-09T16:10:00Z', 'ok');
  rows = runHistory(rows, '2026-12-16T01:00:00Z', 'ok');
  assert.deepEqual(rows.map(r => r.day), ['2026-12-10','2026-12-16']);
  assert.equal(rows[0].partial,1);
  assert.equal(rows[0].runs,2);
});
test('layout rejects unknown pages and duplicates and retains a visible section', () => {
  const p = globalThis.TodayDashboard.layout({order:['briefing','briefing','unknown'],pins:['sports','bad'],hidden:['briefing','changes','glance','opportunities','attention']});
  assert.equal(p.order.length,5);
  assert.equal(p.order[0],'briefing');
  assert.deepEqual(p.pins,['sports']);
  assert.equal(p.hidden.length,4);
});
test('baseline is quiet and changes persist until reviewed without saving text', () => {
  const {compare} = globalThis.TodayDashboard;
  const a = [{id:'personal',text:'Original'}], b = [{id:'personal',text:'Changed'}];
  const {changes,seen} = compare(undefined,a);
  assert.deepEqual(changes,[]);
  assert.doesNotMatch(JSON.stringify(seen),/personal|Original/);
  const changed = compare(seen,b);
  const [item] = compare(changed.seen,b).changes;
  assert.equal(item.text,'Changed');
  changed.seen[item.key] = item.version;
  assert.deepEqual(compare(changed.seen,b).changes,[]);
  assert.equal(compare(changed.seen,a).changes.length,1);
});
