import { gzipSync, gunzipSync } from 'node:zlib';

// The journal is one Firestore document. Keep small archives readable and
// accept existing JSON. Never silently reset history on a decode error.
export function encodeArchive(rows) {
  const json = JSON.stringify(rows);
  return json.length < 65536 ? json : 'gz1:' + gzipSync(json).toString('base64');
}

export function decodeArchive(text) {
  const json = text?.startsWith('gz1:') ? gunzipSync(Buffer.from(text.slice(4), 'base64')).toString('utf8') : text;
  const rows = JSON.parse(json || '[]');
  if (!Array.isArray(rows)) throw new Error('Invalid Sports archive');
  return rows;
}
