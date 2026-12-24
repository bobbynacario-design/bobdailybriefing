import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {checkReleaseKeys} from '../scripts/check-release-keys.js';

test('public release accepts only the reviewed browser keys and never logs credential values', t => {
  const dir = mkdtempSync(join(tmpdir(), 'daybook-keys-'));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  mkdirSync(join(dir, 'lib'));
  const source = name => readFileSync(new URL('../'+name, import.meta.url), 'utf8');
  const write = (name, text) => writeFileSync(join(dir,name),text);
  const maps = source('lib/maps-embed-config.js');
  write('lib/maps-embed-config.js', maps);
  write('sw.js', source('sw.js'));
  write('index.html', source('index.html') + maps);
  checkReleaseKeys(dir);

  for (const text of ['AIza'+'x'.repeat(35), JSON.stringify({type:'service_account'}), '-----BEGIN '+'PRIVATE KEY-----']) {
    write('public.js', text);
    assert.throws(() => checkReleaseKeys(dir), error =>
      error.message.includes('public.js') && !error.message.includes(text));
  }
  write('public.js', '');
  write('sw.js', maps);
  assert.throws(() => checkReleaseKeys(dir), /sw\.js/);
  write('sw.js', source('sw.js'));
  write('lib/.env.production', 'dummy');
  assert.throws(() => checkReleaseKeys(dir), /credential file/);
});
