import {createHash} from 'node:crypto';
import {readFileSync, readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

// Public client keys reviewed in Google Cloud. On rotation, verify restrictions
// before updating the fingerprint. Never include matched values in CI errors.
const firebase = '4cc086bb528fbe5ad95ccf7535ee449b680c41eb3fa72184b22c42eb19e2704c';
const maps = 'c3947fb041e78e3bb5444161cb7c48e0573342ebda2a2a2138fa6cfb0b60eed2';
const approved = new Map([
  ['index.html', [firebase, maps]], // build-site bundles the Maps config
  ['sw.js', [firebase]],
  ['lib/maps-embed-config.js', [maps]],
]);

export function checkReleaseKeys(directory) {
  const root = directory instanceof URL ? fileURLToPath(directory) : directory;
  const required = new Set(approved.keys());
  for (const entry of readdirSync(root, {recursive:true, withFileTypes:true})) {
    const file = path.join(entry.parentPath, entry.name);
    const name = path.relative(root, file).split(path.sep).join('/');
    if (entry.isSymbolicLink() || /^(?:\.env(?:\..*)?|serviceAccountKey.*\.json|.*-firebase-adminsdk-.*\.json|gha-creds-.*\.json|.*\.(?:key|pem|p12|pfx))$/i.test(entry.name)) {
      throw Error('Unexpected credential file or link in public release: '+name);
    }
    if (!entry.isFile()) continue;
    const contents = readFileSync(file, 'utf8');
    if (/-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----|"type"\s*:\s*"service_account"/.test(contents)) {
      throw Error('Private credential in public release: '+name);
    }
    const hashes = new Set((contents.match(/AIza[\w-]{35}/g) || []).map(key=>createHash('sha256').update(key).digest('hex')));
    const expected = approved.get(name) || [];
    if (hashes.size !== expected.length || !expected.every(hash=>hashes.has(hash))) {
      throw Error('Missing or unreviewed Google browser key in '+name);
    }
    required.delete(name);
  }
  if (required.size) throw Error('Missing browser configuration: '+[...required].join(', '));
}
