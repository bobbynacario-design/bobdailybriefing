import {test} from 'node:test';
import assert from 'node:assert/strict';
import {judge, EXCEPTION} from '../scripts/audit-flights.mjs';

const adv = (name, id, severity = 'high') => ({name, severity, url: 'https://github.com/advisories/' + id, title: 't'});
const report = (vias, high = vias.length) => ({vulnerabilities: {a: {via: ['cheerio', ...vias]}}, metadata: {vulnerabilities: {high, critical: 0}}});
const known = EXCEPTION.advisories.map((id) => adv('domutils', id));

test('the two known domutils advisories pass until the end date, then block again', () => {
  assert.equal(judge(report(known), '2026-12-23').ok, true); assert.equal(judge(report(known), '2026-12-23').excused.length, 2);
  assert.equal(judge(report(known), '2027-01-31').ok, true);
  assert.equal(judge(report(known), '2027-02-01').ok, false);
});
test('anything else high still blocks', () => {
  assert.equal(judge(report([...known, adv('domutils', 'GHSA-new')]), '2026-12-23').ok, false, 'a new domutils advisory');
  assert.equal(judge(report([adv('undici', EXCEPTION.advisories[0])]), '2026-12-23').ok, false, 'another package');
  assert.equal(judge(report([...known, adv('undici', 'GHSA-x', 'critical')]), '2026-12-23').blocked.length, 1);
  assert.equal(judge(report([adv('semver', 'GHSA-y', 'moderate')], 0), '2026-12-23').ok, true, 'moderate never blocked');
});
test('an audit that cannot be read fails', () => {
  [null, {}, {error: {code: 'ENOTFOUND'}}, {vulnerabilities: {}}, report([], 3)].forEach((r) => assert.equal(judge(r, '2026-12-23').ok, false));
  assert.equal(judge(report([], 0), '2026-12-23').ok, true, 'a clean audit passes');
});
