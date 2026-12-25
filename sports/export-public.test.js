import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {latestSports} from './export-public.js';

function database(pointer, doc) {
  return {collection(name) {
    assert.equal(name, 'briefings-bob');
    return {doc(id) { return {async get() {
      assert.ok(id === 'sports-latest' || id === 'sports-2026-10-13');
      const data = id === 'sports-latest' ? pointer : doc;
      return {exists: !!data, data: () => data};
    }}; }};
  }};
}
test('app releases export the shared snapshot with all lanes and audit fields intact', async () => {
  const doc = {generatedAt: '2026-10-13T08:18:25Z', modules: {
    nba: {refreshStatus: 'ok'}, tennis: {projectionJournal: {timingExcluded: 82}},
    combat: {record: {timingExcluded: 44, noWinner: 5}}
  }};
  assert.deepEqual(await latestSports(database({value: '2026-10-13'}, doc)), doc);
});
test('missing pointers or feeds stop publication instead of shipping the Git fallback', async () => {
  for (const pointer of [null, {}, {value: '../private'}]) {
    await assert.rejects(latestSports(database(pointer, null)), /pointer/);
  }
  for (const doc of [null, {}, {generatedAt: 'invalid', modules: {nba: {}}},
    {generatedAt: '2026-10-13T08:18:25Z', modules: {}}]) {
    await assert.rejects(latestSports(database({value: '2026-10-13'}, doc)), /feed/);
  }
});
test('static publishing hydrates Sports before building the release artifact', () => {
  const workflow = readFileSync(new URL('../.github/workflows/publish-pages.yml', import.meta.url), 'utf8');
  assert.ok(workflow.indexOf('google-github-actions/auth@') > 0);
  assert.ok(workflow.indexOf('google-github-actions/auth@') < workflow.indexOf('node sports/export-public.js'));
  assert.ok(workflow.indexOf('node sports/export-public.js') < workflow.indexOf('run: npm run check:site'));
});
test('every GitHub job signs in to Google with a temporary pass, never a stored key', () => {
  const dir = new URL('../.github/workflows/', import.meta.url);
  let signIns = 0;
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.yml'))) {
    const text = readFileSync(new URL(file, dir), 'utf8').replace(/\r\n/g, '\n');
    assert.doesNotMatch(text, /credentials_json|FIREBASE_SERVICE_ACCOUNT_JSON/, file + ' uses a stored key');
    const [head, body] = text.split(/^jobs:\n/m);
    for (const job of body.split(/^(?=  [a-z][a-z-]*:\n)/m).filter((j) => j.includes('google-github-actions/auth@'))) {
      signIns += 1;
      const name = file + ' ' + job.trim().split(':')[0];
      assert.match(job, /^ +workload_identity_provider: projects\/\d+\/locations\/global\/workloadIdentityPools\/github\/providers\/daybook$/m, name);
      assert.match(job, /^ +service_account: \S+\.iam\.gserviceaccount\.com$/m, name);
      // A job's own permissions replace the file's, so the pass has to be asked for there.
      const own = job.match(/^    permissions:\n(?:      .*\n)+/m);
      assert.match(own ? own[0] : head, /^ +id-token: write/m, name + ' cannot ask for a pass');
      // Google refuses pull requests, so such a job would always fail.
      assert.doesNotMatch(head, /^  pull_request/m, name);
    }
  }
  assert.equal(signIns, 11);
});
