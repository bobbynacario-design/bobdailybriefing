// The flights package's production audit, with one dated exception.
//
// domutils (up to 4.0.2) can be made very slow by a deliberately malformed
// page. It comes with cheerio, which has no release on the fixed 4.1 line yet,
// and forcing it in breaks cheerio's selectors (tried 23 Dec 2026). Only the
// scheduled flight, clothing and rental jobs use it, never the site, so Bob
// approved letting these two advisories through until 31 Jan 2027. Any other
// high or critical advisory, a new domutils one included, still fails, and so
// does an audit that cannot be read. Remove this file, and put the plain audit
// back in package.json, once cheerio ships with domutils 4.1 or later.
import {execSync} from 'node:child_process';
import {fileURLToPath, pathToFileURL} from 'node:url';
import path from 'node:path';

export const EXCEPTION = {name: 'domutils', until: '2027-01-31', advisories: ['GHSA-42h4-gpjh-8xhf', 'GHSA-67qx-9g9r-35qr']};

// report: `npm audit --json`. today: YYYY-MM-DD. Returns {ok, reason, blocked, excused}.
export function judge(report, today, exception = EXCEPTION) {
  const none = {blocked: [], excused: []};
  if (!report || report.error || !report.vulnerabilities || !report.metadata || !report.metadata.vulnerabilities) return {ok: false, reason: 'the audit gave no readable result', ...none};
  const found = new Map();
  for (const item of Object.values(report.vulnerabilities)) for (const via of item.via || []) {
    if (via && typeof via === 'object' && /^(high|critical)$/.test(via.severity)) found.set(via.url, {name: via.name, id: String(via.url || '').split('/').pop(), title: via.title || ''});
  }
  const counts = report.metadata.vulnerabilities;
  if ((counts.high || 0) + (counts.critical || 0) > 0 && !found.size) return {ok: false, reason: 'the audit counts high advisories it does not name', ...none};
  const live = today <= exception.until;
  const excused = [], blocked = [];
  for (const a of found.values()) (live && a.name === exception.name && exception.advisories.includes(a.id) ? excused : blocked).push(a);
  return {ok: !blocked.length, reason: blocked.length ? blocked.length + ' high or critical advisor' + (blocked.length === 1 ? 'y' : 'ies') : '', blocked, excused};
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  let text = '', report = null;
  // npm exits 1 whenever it finds anything, so its output is read either way.
  try { text = execSync('npm --prefix flights audit --omit=dev --json', {cwd: root, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'inherit']}); }
  catch (e) { text = e.stdout || ''; }
  try { report = JSON.parse(text); } catch (e) { report = null; }
  const result = judge(report, new Date().toISOString().slice(0, 10));
  result.excused.forEach((a) => console.log('flights: allowed until ' + EXCEPTION.until + ' — ' + a.name + ' ' + a.id + ' ' + a.title));
  result.blocked.forEach((a) => console.error('flights: ' + a.name + ' ' + a.id + ' ' + a.title));
  if (!result.ok) { console.error('flights audit failed: ' + result.reason); process.exit(1); }
  console.log('flights audit passed');
}
