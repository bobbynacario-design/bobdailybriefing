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
test('a Markets move alone is not a change, and Sports games stay on Your day', () => {
  const {compare, morningRows} = globalThis.TodayDashboard;
  const day = (pts, implied) => [
    {id:'market-recession', source:'Markets', title:'US recession by end-2026', detail:pts+' pts / '+implied+'% implied'},
    {id:'sports-nba-1', source:'Sports', title:'Indiana Pacers vs Golden State Warriors'},
    {id:'radar-RTX', source:'Radar', title:'RTX / forming setup'}];
  const first = morningRows(day('+0.6', 34));
  assert.deepEqual(first.map(r => r.label), ['Markets','Radar']);
  assert.match(first[0].text, /\+0\.6 pts \/ 34% implied/);
  const {seen} = compare(undefined, first);
  assert.deepEqual(compare(seen, morningRows(day('-1.2', 33))).changes, []);
  const next = day('-1.2', 33); next[2].title = 'RTX / confirmed setup';
  assert.deepEqual(compare(seen, morningRows(next)).changes.map(r => r.text), ['RTX / confirmed setup']);
});
test('Needs your attention takes every unsettled act item, and never a game', () => {
  const {urgentRows} = globalThis.TodayDashboard;
  const act = (id, source, title = id) => ({id, source, title, urgency:'act'});
  const items = [act('decision-1','Decisions'), act('meeting-1','Meetings'), act('sports-nba-1','Sports'), act('health-ph','Reliability'),
    act('radar-RTX','Radar'), act('radar-ITA','Radar'), {id:'radar-SMH', source:'Radar', title:'SMH', urgency:'monitor'}];
  const ids = (states = {}, ack) => urgentRows(items, id => states[id], ack).map(r => r.id);
  assert.deepEqual(ids(), ['decision-1','meeting-1','health-ph','radar-RTX','radar-ITA']);
  assert.deepEqual(ids({'meeting-1':'reviewed', 'decision-1':'pending'}), ['decision-1','health-ph','radar-RTX','radar-ITA']);
  const [first] = urgentRows(items, () => undefined);
  const ack = {[first.key]:first.version};
  assert.deepEqual(ids({}, ack), ['meeting-1','health-ph','radar-RTX','radar-ITA']);
  items[0].title = 'Reworded';
  assert.equal(ids({}, ack)[0], 'decision-1');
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
