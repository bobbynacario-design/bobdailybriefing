// Real-data check: every personal loop is checked against Bob's live
// documents before it ships (step 5 of the 10 Oct direction, "keep
// correctness strict as it gets personal").
//
// Run locally by the owner: npm run check:real
// It needs a service-account key (GOOGLE_APPLICATION_CREDENTIALS, or
// radar/serviceAccountKey.json in this checkout or the main one) and only
// reads. Each check recomputes a figure straight from the raw documents, the
// way a person would, and compares it with what the app's own code says, so a
// check never just repeats the code it checks. It also traces the figures in
// Ask answers from the last day against the records they cite (lib/ and
// functions/ask-daybook.js). Exit code 1 when a check fails.

import {decodeArchive} from '../sports/forecast-archive.js';
import {existsSync, readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(root, 'functions', 'package.json'));
// The server's copies of the shared cores, brought up to date first.
execFileSync(process.execPath, [path.join(root, 'functions', 'sync-shared-core.js')], {stdio: 'ignore'});
const Ask = require('./ask-daybook.js');
const Search = require('./intelligence-search-core.js');
const DailyBoostCore = require('./daily-boost.js');
const Life = require('./life-records-core.js');
const Calendar = require('./daybook-calendar-core.js');
const Flights = require('./flights-core.js');
const Review = require('./weekly-review-core.js');
const HealthCore = require('./health-core.js');
const CheckupCore = require('./checkup-core.js');
const LifestyleCore = require('./lifestyle-core.js');
const ScoutCore = require('./scout-core.js');
const {initializeApp, cert, applicationDefault} = require('firebase-admin/app');
const {getFirestore} = require('firebase-admin/firestore');

function keyPath() {
  const candidates = [process.env.GOOGLE_APPLICATION_CREDENTIALS, path.join(root, 'radar', 'serviceAccountKey.json')];
  try {
    const common = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], {cwd: root, encoding: 'utf8'}).trim();
    candidates.push(path.join(path.dirname(common), 'radar', 'serviceAccountKey.json'));
  } catch (error) { /* not a git checkout */ }
  return candidates.find((p) => p && existsSync(p));
}
const key = keyPath();
if (!key) {
  console.error('No service-account key: set GOOGLE_APPLICATION_CREDENTIALS or put radar/serviceAccountKey.json in place.');
  process.exit(2);
}
// On GitHub this file is a temporary pass, not a key; Google's own library reads it.
const signIn = JSON.parse(readFileSync(key, 'utf8'));
initializeApp({projectId: 'pokerhq-a67e4', credential: signIn.type === 'service_account' ? cert(signIn) : applicationDefault()});
const db = getFirestore();
const COLL = 'briefings-bob';
const get = (coll, id) => db.collection(coll).doc(id).get().then((s) => (s.exists ? s.data() : null));
const value = (doc) => { if (!doc) return null; try { return typeof doc.value === 'string' ? JSON.parse(doc.value) : doc.value; } catch (e) { return null; } };
const pht = (at) => new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit'}).format(at || new Date());
const peso = (n) => 'PHP ' + Math.round(n).toLocaleString('en-PH');

const results = [];
function check(name, ok, detail) { results.push({name, ok: !!ok, detail: detail || ''}); }
function warn(name, detail) { results.push({name, ok: true, warn: true, detail}); }

// The owner: Ask Daybook is owner-only, so the one ask-<uid> document names him.
async function ownerUid() {
  if (process.env.DAYBOOK_UID) return process.env.DAYBOOK_UID;
  const ids = (await db.collection(COLL).listDocuments()).map((d) => d.id).filter((id) => /^ask-[A-Za-z0-9]{20,40}$/.test(id));
  if (ids.length !== 1) throw new Error('Expected one ask-<uid> document, found ' + ids.length + '; set DAYBOOK_UID.');
  return ids[0].slice(4);
}

const uid = await ownerUid();
const today = pht(), now = Date.now();
const own = (name, n) => db.collection(name).where('uid', '==', uid).orderBy('saved', 'desc').limit(n).get()
  .then((s) => s.docs.map((d) => Object.assign({id: d.id}, d.data()))).catch(() => []);
const latest = async (prefix) => { const p = await get(COLL, prefix + '-latest'); return p && p.value ? get(COLL, prefix + '-' + p.value) : null; };
const [briefings, reports, decisions, prefs, dossiers, meetings, mirrors, dailyBoost, grounding, news, radar, markets, sports, profile, accounts, usage, goals, radarJournal,
  calendarEvents, calendarMeetings, review, pokerTourneys, pokerBankroll, pokerSessions, flights, flightsSaved, flightsHistory, fx, askDoc,
  tripsBooked, flightsWatch, exactPrices, hotelTrips, hotelStays, pseWatch, psePaper, healthDays, healthBasics, lifestyle, healthResearch,
  scoutSaved, scoutCalendar, scoutCpe, scoutLatest] = await Promise.all([
  own(COLL, 100), own('reports-bob', 50), own('journal-bob', 100), get(COLL, 'command-prefs-' + uid), get(COLL, 'dossiers-' + uid), get(COLL, 'meeting-briefs-' + uid),
  get(COLL, 'weekly-mirror-' + uid), get(COLL, 'daily-boost-' + uid), get(COLL, 'grounding-latest'), latest('news'), latest('radar'), latest('miro'), latest('sports'),
  get(COLL, 'profile-' + uid), get(COLL, 'accounts-' + uid), get(COLL, 'usage-' + uid), get(COLL, 'goals-' + uid), get(COLL, 'radar-journal'),
  get(COLL, 'calendar-events-' + uid), get(COLL, 'meetings-' + uid), get(COLL, 'review-' + uid), get('pokerhq-bob', 'tourneys'), get('pokerhq-bob', 'bankroll'),
  get('pokerhq-bob', 'sessions'), get(COLL, 'flights-latest'), get(COLL, 'flights-saved-' + uid), get(COLL, 'flights-history'), get(COLL, 'radar-ph'), get(COLL, 'ask-' + uid),
  get(COLL, 'trips-booked-' + uid), get(COLL, 'flights-watch-' + uid), get(COLL, 'exact-prices-' + uid), get(COLL, 'hotel-trips-' + uid), get(COLL, 'hotel-stays-' + uid),
  get(COLL, 'pse-watch-' + uid), require('./pse-paper.js').listPicks(db, uid).catch(() => null),
  get(COLL, 'health-' + uid), get(COLL, 'health-basics-' + uid), get(COLL, 'lifestyle-' + uid), get(COLL, 'health-research-' + uid),
  get(COLL, 'scout-saved-' + uid), get(COLL, 'scout-calendar-' + uid), get(COLL, 'cpe-' + uid), get(COLL, 'scout-latest-' + uid)]);

// Ask's index, built exactly as the askDaybook function builds it.
const docs = {briefings, reports, decisions, prefs, dossiers, meetings, mirrors, dailyBoost, grounding, news, radar, markets, sports, profile, accounts, usage, goals, radarJournal,
  todayKey: today, now, calendarEvents, calendarMeetings, review, pokerTourneys, pokerBankroll, pokerSessions, flights, flightsSaved, flightsHistory, fx,
  tripsBooked, flightsWatch, exactPrices, hotelTrips, hotelStays, pseWatch, psePaper, healthDays, healthBasics, lifestyle, healthResearch,
  scoutSaved, scoutCalendar, scoutCpe, scoutLatest};
const index = Search.buildIndex(Ask.askIndexInput(docs, DailyBoostCore, {core: Life, calendar: Calendar, flights: Flights, review: Review, health: HealthCore, checkup: CheckupCore, lifestyle: LifestyleCore, scout: ScoutCore}));
const byId = Object.fromEntries(index.map((i) => [i.id, i]));
check('Ask index builds under its cap', index.length > 0 && index.length < 5000, index.length + ' records');
Life.OVERVIEW_IDS.forEach((id) => check('Overview present: ' + id, byId[id], byId[id] ? '' : 'missing'));

// PokerHQ: never the bankroll; picks and buy-ins as a person would add them.
const bank = value(pokerBankroll);
if (bank && Number(bank.amount) > 0) {
  const amount = Math.round(Number(bank.amount)), forms = [String(amount), amount.toLocaleString('en-PH'), amount.toLocaleString('en-US')];
  const leaked = index.filter((i) => ['Poker', 'Flights', 'Calendar', 'Commitments'].includes(i.source) && forms.some((f) => JSON.stringify(i).includes(f)));
  check('No record carries the PokerHQ bankroll amount', !leaked.length, leaked.map((i) => i.id).join(', '));
}
const tourneys = value(pokerTourneys) || [];
const seen = new Set(), picks = [];
tourneys.forEach((t) => {
  const day = t && t.planning === true && Calendar.pokerDate(t.date);
  if (!day || day < today || seen.has(day + '|' + String(t.name).toLowerCase().replace(/[^a-z0-9]+/g, '-'))) return;
  seen.add(day + '|' + String(t.name).toLowerCase().replace(/[^a-z0-9]+/g, '-'));
  picks.push({day, buyin: Number(t.buyin) > 0 ? Math.round(Number(t.buyin)) : 0});
});
const poker = byId['poker:overview'];
if (poker) {
  const total = picks.reduce((n, p) => n + p.buyin, 0);
  check('Poker overview: count and buy-ins match PokerHQ', picks.length ? poker.detail.startsWith(picks.length + ' upcoming ★ picks, ' + peso(total)) : /No upcoming/.test(poker.detail),
    'PokerHQ: ' + picks.length + ' picks, ' + peso(total) + ' · overview: ' + poker.detail);
  const months = {};
  picks.forEach((p) => { const m = p.day.slice(0, 7); months[m] = months[m] || {first: p.day, last: p.day, n: 0}; months[m].n++; if (p.day < months[m].first) months[m].first = p.day; if (p.day > months[m].last) months[m].last = p.day; });
  Object.keys(months).forEach((m) => {
    const {first, last, n} = months[m];
    const label = (d) => Flights.dayLabel(d, now);
    const said = n === 1 ? n + ' event on ' + label(first) : n + ' events, ' + label(first) + ' – ' + label(last);
    check('Poker overview: ' + m + ' first and last pick', poker.body.includes(said), said);
  });
}

// Calendar: leave weekdays from today, counted straight from the entries.
const days = (calendarMeetings && calendarMeetings.days) || [];
const leaveDays = new Set();
days.filter((d) => d && /\bleave\b/i.test(d.title || '')).forEach((d) => {
  for (let x = d.start, n = 0; x <= (d.end || d.start) && n < 62; x = Calendar.offset(x, 1), n++) if (x >= today && !Calendar.weekend(x)) leaveDays.add(x);
});
const cal = byId['calendar:overview'];
if (cal) {
  check('Calendar overview: leave weekdays match the entries', leaveDays.size ? cal.body.includes('Leave booked from today: ' + leaveDays.size + ' weekday') : !/Leave booked from today/.test(cal.body),
    leaveDays.size + ' leave weekdays from today');
  const next = [...leaveDays].sort()[0];
  if (next) check('Calendar overview: next time off contains the first leave day', (() => {
    const m = cal.detail.match(/next time off (.+?) \(/);
    return m && Calendar.offWindows({meetings: calendarMeetings, manual: (calendarEvents && calendarEvents.items) || []}, today).some((w) => w.start <= next && w.end >= next);
  })(), 'first leave day ' + next);
}

// Calendar: every linked meeting, counted from the raw record. An account
// meeting sits in both items and events under one id. A repeating meeting is
// named once in the next 8 weeks with how many times it comes up.
if (cal && calendarMeetings && Array.isArray(calendarMeetings.events)) {
  const ids = new Set(), named = new Set();
  (calendarMeetings.items || []).forEach((m) => { if (m && m.id && m.title && m.start) { ids.add(m.id); named.add(m.id); } });
  calendarMeetings.events.forEach((e) => { if (e && e.id && e.title && e.start) { ids.add(e.id); if ((e.accounts || []).length) named.add(e.id); } });
  check('Calendar overview: meetings match the linked calendars', cal.body.includes('for the next 90 days (' + ids.size + ', ' + named.size + ' naming your accounts)'),
    ids.size + ' meetings, ' + named.size + ' naming your accounts');
  const until = Calendar.offset(today, 56), series = {};
  calendarMeetings.events.forEach((e) => {
    if (!e || !e.recurring || !e.title) return;
    const day = new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Manila'}).format(new Date(e.start));
    if (day < today || day > until) return;
    const key = e.title.toLowerCase();
    series[key] = series[key] || {title: e.title, n: 0};
    series[key].n++;
  });
  Object.values(series).filter((s) => s.n > 1 && cal.body.includes(s.title + ' (Meeting')).forEach((s) =>
    check('Calendar overview: ' + s.title + ' repeats ' + s.n + ' times in 8 weeks', cal.body.includes(s.title + ' (Meeting; next of ' + s.n + ' in these 8 weeks)'), s.n + ' from the raw events'));
}

// Commitments: weeks with commitments, from the raw review document.
const commits = byId['commitments:overview'];
if (commits) {
  const weeks = Object.values((review && review.weeks) || {}).filter((w) => w && Array.isArray(w.commitments) && w.commitments.length).length;
  check('Commitments overview: weeks set match the review document', weeks ? commits.body.includes('Weeks with commitments: ') : commits.body.includes('You have not set any weekly commitments yet'),
    weeks + ' weeks with commitments');
  // Up to ten a week (19 Oct): each commitment of this week, as saved, reaches Ask whole.
  const thisWeek = review && review.weeks && review.weeks[Review.weekStart(today)];
  const raw = thisWeek && Array.isArray(thisWeek.commitments) ? thisWeek.commitments.filter((c) => c && String(c.text || '').trim()) : [];
  const record = byId['commitments:' + Review.weekStart(today)];
  if (raw.length) {
    const squash = (v) => String(v || '').replace(/\s+/g, ' ').trim();
    const missing = raw.filter((c) => !(record && squash(record.body).includes(squash(c.text))));
    check('Commitments: all ' + raw.length + ' of this week reach Ask', !missing.length,
      missing.length ? 'missing: ' + missing.map((c) => squash(c.text).slice(0, 40)).join(' | ') : raw.length + ' in the review document, ' + raw.length + ' in the record');
  }
}

// Flights: every fare the overview quotes is one the scout saw.
const fl = byId['flights:overview'];
if (fl && flights && Array.isArray(flights.offers)) {
  // A peso fare as advertised, or a foreign one at the PH snapshot's rate.
  const rates = (fx && fx.fx) || {};
  const pesos = new Set(flights.offers.map((o) => {
    if (o.currency === 'PHP') return Math.round(o.amount);
    const rate = rates[String(o.currency || '').toLowerCase() + 'php'];
    return rate && Number(rate.level) > 0 ? Math.round(o.amount * Number(rate.level)) : null;
  }).filter((n) => n != null));
  const quoted = [...fl.body.matchAll(/≈ PHP ([\d,]+)/g)].map((m) => Number(m[1].replace(/,/g, '')));
  const unknown = quoted.filter((n) => !pesos.has(n));
  check('Flights overview: every quoted fare is a scouted fare (foreign ones at the snapshot rate)', quoted.length && !unknown.length,
    quoted.length + ' quoted' + (unknown.length ? '; not found: ' + unknown.join(', ') : ''));
}

// Trips (Ask): every peso figure in the Trips records is one the app holds —
// a Google Flights price or its usual range, a watch target, a scouted fare
// (foreign ones at the snapshot rate), a hotel's cheapest room worked out by
// hand from the raw rates — or is worked out by hand from those: a fare over
// its target, and a trip total (one traveller: flight + room × nights; two
// sharing: two flights + room × nights).
{
  const tripsRecs = index.filter((i) => i.source === 'Trips');
  const exactRows = Object.values((exactPrices && exactPrices.items) || {}).filter((e) => e && e.result && e.result.price > 0);
  const targets = Object.values((flightsWatch && flightsWatch.items) || {}).map((w) => Math.round(Number(w && w.target))).filter((n) => n > 0);
  const rates = (fx && fx.fx) || {};
  const scouted = ((flights && flights.offers) || []).map((o) => {
    if (o.currency === 'PHP') return Math.round(o.amount);
    const r = rates[String(o.currency || '').toLowerCase() + 'php'];
    return r && Number(r.level) > 0 ? Math.round(o.amount * Number(r.level)) : null;
  }).filter((n) => n != null);
  const fresh = fx && /^\d{4}-\d{2}-\d{2}$/.test(fx.asOf || '') && (Date.parse(today) - Date.parse(fx.asOf)) / 86400000 < 4;
  const usd = fresh ? Number(rates.usdphp && rates.usdphp.level) : 0;
  const rooms = {};
  ((hotelStays && hotelStays.trips) || []).filter((t) => t.pricedAt && now - Date.parse(t.pricedAt) <= 40 * 3600000).forEach((t) => {
    const lows = (t.quotes || []).map((q) => {
      const h = (t.hotels || []).find((x) => x.key === q.key) || {};
      const ok = (q.rates || []).map((r) => r.rate).filter((r) => r > 0 && !(h.typicalMax > 0 && r > h.typicalMax * 2.5));
      return ok.length ? Math.min(...ok) : null;
    }).filter((n) => n != null);
    if (lows.length && usd > 0) rooms[t.id] = {php: Math.round(Math.min(...lows) * usd), nights: Math.round((Date.parse(t.checkOut) - Date.parse(t.checkIn)) / 86400000), t};
  });
  const allowed = new Set([...exactRows.flatMap((e) => [e.result.price, e.result.typical && e.result.typical.low, e.result.typical && e.result.typical.high]), ...targets, ...scouted,
    ...Object.values(rooms).map((r) => r.php)].filter((n) => n > 0).map(Math.round));
  [...exactRows.map((e) => e.result.price), ...scouted].forEach((p) => targets.forEach((t) => { if (p > t) allowed.add(Math.round(p - t)); }));
  // A priced stay has no airports; the planned trip it prices has them.
  const airportsOf = (id) => (((hotelTrips && hotelTrips.trips) || []).find((t) => t && t.id === id) || {}).airports || [];
  Object.values(rooms).forEach((r) => exactRows.filter((e) => airportsOf(r.t.id).includes(e.destination) && e.depart === r.t.checkIn && e.ret === r.t.checkOut)
    .forEach((e) => { allowed.add(Math.round(e.result.price + r.php * r.nights)); allowed.add(Math.round(e.result.price * 2 + r.php * r.nights)); }));
  const quoted = tripsRecs.flatMap((i) => [...(i.detail + ' ' + i.body).matchAll(/PHP ([\d,]+)(?:–([\d,]+))?/g)].flatMap((m) => [m[1], m[2]].filter(Boolean).map((v) => Number(v.replace(/,/g, '')))));
  const unknown = quoted.filter((n) => !allowed.has(n));
  check('Trips: every peso figure is a price the app holds, or a total or gap worked out by hand', tripsRecs.length && !unknown.length,
    tripsRecs.length + ' records, ' + quoted.length + ' figures' + (unknown.length ? '; not found: ' + unknown.join(', ') : ''));
  const ov = byId['trips:overview'];
  const cities = [...Object.values((flightsWatch && flightsWatch.items) || {}).map((w) => w && w.city), ...((hotelTrips && hotelTrips.trips) || []).filter((t) => t && t.checkOut >= today).map((t) => t.city)].filter(Boolean);
  if (ov) check('Trips overview names every fare watch and every planned trip', cities.every((c) => ov.body.includes(c)), cities.filter((c) => !ov.body.includes(c)).join(', ') || cities.length + ' named');
}

// PSE (Ask): every figure in the PSE records is a field the PSE job or the
// paper record wrote, for a stock he watches or a pick he made, to two
// decimals — or, by hand, a close's distance above his buy-below price.
{
  const pseRecs = index.filter((i) => i.source === 'PSE');
  const watched = Object.keys((pseWatch && pseWatch.items) || {});
  const rowOf = (s) => ((fx && fx.board) || []).find((b) => b && b.symbol === s) || ((pseWatch && pseWatch.rows) || {})[s] || null;
  const fields = ['close', 'dayChangePct', 'ret1w', 'ret1m', 'ret3m', 'retYtd', 'low52', 'high52', 'pctFromHigh', 'yield12m'];
  const allowed = new Set();
  const add = (v) => { if (typeof v === 'number' && Number.isFinite(v)) allowed.add(Math.abs(v).toFixed(2)); };
  watched.forEach((s) => {
    const r = rowOf(s), target = Number(pseWatch.items[s] && pseWatch.items[s].target);
    if (!r) return;
    fields.forEach((f) => add(r[f]));
    if (target > 0) { add(target); if (r.close > target) add(r.close - target); }
  });
  ((psePaper && psePaper.picks) || []).forEach((p) => {
    add(p.pick && p.pick.observedClose);
    ['entryPrice', 'markPrice', 'netPriceReturn', 'benchmarkPriceReturn', 'netExcessReturn', 'maxCloseDrawdown'].forEach((f) => add(p.outcome && p.outcome[f]));
  });
  // His thesis text is his own words; the computed figures are in each record's detail.
  const quoted = pseRecs.flatMap((i) => [...String(i.detail).matchAll(/(\d[\d,]*\.\d{2})/g)].map((m) => Number(m[1].replace(/,/g, '')).toFixed(2)));
  const unknown = quoted.filter((n) => !allowed.has(n));
  check('PSE: every figure is a close, return or paper-record field as written, or a gap to his buy-below', pseRecs.length && !unknown.length,
    pseRecs.length + ' records, ' + quoted.length + ' figures' + (unknown.length ? '; not found: ' + unknown.join(', ') : ''));
  const ov = byId['pse:overview'];
  if (ov) check('PSE overview names every watched stock and paper pick', [...watched, ...((psePaper && psePaper.picks) || []).map((p) => p.pick && p.pick.symbol)].filter(Boolean).every((s) => ov.body.includes(s)), watched.length + ' watched');
}

// PSE latest quarter: each growth figure worked out again from the filed amounts
// kept beside it, and never a percentage where either side is a loss.
{
  const doc = await get(COLL, 'pse-research');
  const rows = [...((doc && doc.quarters) || []), ...Object.values((pseWatch && pseWatch.rows) || {}).map((r) => r && r.quarter)].filter((q) => q && q.pace && q.pace.now);
  if (!rows.length) warn('PSE: latest quarter', 'not on this run yet (starts with the first weekday run after it ships)');
  else {
    const pct = (a, b) => (b > 0 && a >= 0 ? (a - b) * 100 / b : null);
    const bad = rows.filter(({pace: p, annual: a, interim: q}) => {
      const k = p.basis === 'parent' ? 'parentIncome' : 'netIncome', [n, pn, y, py] = q.fields[k];
      const unit = (r) => (/million/i.test(r.units) ? 1e6 : /thousand|000/i.test(r.units) ? 1e3 : 1);
      const year = p.derived ? a.fields[k].map((v) => v * unit(a) / unit(q)) : null;
      const now = year ? pct(year[0] - y, year[1] - py) : pct(n, pn), before = !p.beforeLabel ? null : year ? pct(y, py) : pct(y - n, py - pn);
      const same = (shown, own) => (shown == null ? own == null : own != null && Math.abs(shown - own) < 0.011);
      return !same(p.now.growth, now) || !same(p.before ? p.before.growth : null, before);
    });
    check('PSE: latest quarter growth matches the filed amounts, losses left as words', !bad.length, rows.length + ' companies' + (bad.length ? '; off: ' + bad.map((q) => q.symbol).join(', ') : ''));
  }
}

// PSE dividends: the 12-month total is the row's own payouts added up, the change
// is that total against the year before, and the special part never exceeds it.
{
  const rows = [...((await get(COLL, 'radar-ph')) || {}).board || [], ...Object.values((pseWatch && pseWatch.rows) || {})].filter((r) => r && r.divYear);
  if (!rows.length) warn('PSE: dividends against last year', 'not on this run yet (starts with the first weekday run after it ships)');
  else {
    const near = (a, b, by) => a != null && b != null && Math.abs(a - b) <= by;
    const bad = rows.filter((r) => {
      const y = r.divYear, paid = (r.div12mPayouts || []).reduce((t, p) => t + (p.amount || 0), 0);
      return !near(y.now, paid, 0.001) || (y.change != null && !near(y.change, (y.now / y.before - 1) * 100, 0.1)) || (y.special != null && y.special > y.now + 1e-9) || (r.payout && !(r.payout.pct >= 50 && r.payout.pct <= 130));
    });
    check('PSE: dividends against last year add up from the payouts shown', !bad.length, rows.length + ' companies, ' + rows.filter((r) => r.divYear.before != null).length + ' with a year before' + (bad.length ? '; off: ' + bad.map((r) => r.symbol).join(', ') : ''));
  }
}

// Health (Ask): with no Apple Health readings the overview says so plainly;
// with readings, its 7-day averages are worked out here by hand from the raw
// days (steps and resting heart rate rounded, sleep as hours and minutes).
{
  const ov = byId['health:overview'];
  check('Overview present: health:overview (Ask can say what is and is not connected)', !!ov, ov ? ov.detail : 'missing');
  if (ov) {
    const days = (healthDays && healthDays.days) || {};
    const week = Object.keys(days).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= today && (Date.parse(today) - Date.parse(d)) / 86400000 <= 6);
    const mean = (f) => { const v = week.map((d) => days[d] && days[d][f]).filter((x) => typeof x === 'number' && Number.isFinite(x)); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
    if (!week.length) check('Health overview: no readings in the last 7 days, and it says so', /No Apple Health readings have arrived yet|sent nothing in the last two weeks|of the last 7 days have readings/.test(ov.body), ov.body.slice(0, 160));
    else {
      const want = [];
      const st = mean('steps'), sl = mean('sleepMin'), hr = mean('restingHr');
      if (st != null) want.push('steps average ' + Math.round(st).toLocaleString('en-PH') + ' a day');
      if (sl != null) want.push('sleep average ' + Math.floor(Math.round(sl) / 60) + 'h' + String(Math.round(sl) % 60).padStart(2, '0') + ' a night');
      if (hr != null) want.push('resting heart rate average ' + Math.round(hr));
      check('Health overview: 7-day averages match a recomputation by hand', want.every((w) => ov.body.includes(w)), want.filter((w) => !ov.body.includes(w)).join('; ') || want.join('; '));
    }
    if (!healthBasics) check('Health overview: no Health basics, so no check-up schedule is claimed', ov.body.includes('Health basics are not filled in'), ov.body.slice(0, 120));
  }
}

// Scout (Ask and Search): worked out here by hand from the raw documents,
// never with ScoutCore. CPE: an entry's state (its status, else an older
// entry after today is planned and one on or before today needs review; an
// older entry from another body counts 0 hours), the hours earned (starting
// hours plus confirmed, eligible sessions to date), the hours planned, the
// sessions waiting on attendance or credit, and days to 31 December. Saved:
// his Save taps that are not hidden. Work calendar: each event's Manila day
// and time from its published time and zone (a table kept here), the events
// still to come, by month, split into those he can join from Manila (online, or
// in person in the Philippines) and those in person overseas, and the day and
// PHT start time beside each title in the month records.
{
  const ov = byId['scout:overview'];
  if (!scoutSaved && !scoutCalendar && !scoutCpe) warn('Scout: no Scout documents yet', 'nothing to check');
  else if (!ov) check('Scout overview present', false, 'missing');
  else {
    const year = today.slice(0, 4), round1 = (n) => Math.round(n * 10) / 10;
    const entries = Object.entries((scoutCpe && scoutCpe.entries) || {}).map(([id, e]) => {
      const status = ['planned', 'attended', 'confirmed'].includes(e.status) ? e.status : String(e.date) > today ? 'planned' : 'needs-review';
      const hours = !e.status && !e.iia ? 0 : Math.max(0, round1(Number(e.hours) || 0));
      return {id, date: String(e.date), status, hours, ethics: !!e.ethics, eligible: e.eligible === true};
    });
    const mine = entries.filter((e) => e.date.slice(0, 4) === year);
    const planned = mine.filter((e) => e.status === 'planned' && e.date > today);
    const waiting = mine.filter((e) => e.status !== 'confirmed' && (e.status !== 'planned' || e.date <= today));
    const base = ((scoutCpe && scoutCpe.years) || {})[year] || {};
    const earned = round1((Number(base.start) || 0) + mine.filter((e) => e.status === 'confirmed' && e.eligible && e.date <= today).reduce((t, e) => t + e.hours, 0));
    const booked = round1(planned.reduce((t, e) => t + e.hours, 0));
    const daysLeft = Math.round((Date.parse(year + '-12-31') - Date.parse(today)) / 86400000);
    const y = /: ([\d.]+) of 40 hours earned, [\d.]+ of 2 on ethics; (\d+) days? to 31 December/.exec(ov.body);
    check('Scout CPE: hours earned and days to 31 December match a count by hand', y && Number(y[1]) === earned && Number(y[2]) === daysLeft,
      'by hand ' + earned + ' hours, ' + daysLeft + ' days · overview ' + (y ? y[1] + ' hours, ' + y[2] + ' days' : 'not found'));
    const p = /Planned, you tapped Going \((\d+) sessions?, ([\d.]+) hours? of published CPE/.exec(ov.body);
    check('Scout CPE: sessions planned and their hours match a count by hand', planned.length ? p && Number(p[1]) === planned.length && Number(p[2]) === booked : ov.body.includes('Planned: none.'),
      'by hand ' + planned.length + ' planned, ' + booked + ' hours · overview ' + (p ? p[1] + ', ' + p[2] : planned.length ? 'not found' : 'none'));
    const w = /Waiting on attendance or credit confirmation(?: \((\d+)\)|: none)/.exec(ov.body);
    check('Scout CPE: sessions still needing attendance or credit confirmation match a count by hand', w && Number(w[1] || 0) === waiting.length,
      'by hand ' + waiting.length + (waiting.length ? ' (' + waiting.map((e) => e.date).join(', ') + ')' : '') + ' · overview ' + (w ? w[1] || 0 : 'not found'));
    const words = {planned: 'planned', attended: 'attended, credit not yet confirmed', confirmed: 'credit confirmed', 'needs-review': 'an older record to review'};
    const wrong = entries.filter((e) => { const r = byId['scout:cpe:' + e.id]; return !r || !r.detail.includes(words[e.status]) || (e.status === 'planned' && (e.date <= today) !== r.detail.includes('session date has passed')); });
    check('Scout CPE: every log entry is a record with its state worked out by hand', !wrong.length, entries.length + ' entries' + (wrong.length ? '; wrong: ' + wrong.map((e) => e.id + ' ' + e.status).join(', ') : ''));

    const choices = (scoutSaved && scoutSaved.items) || {};
    const saved = Object.values(choices).filter((c) => c && c.saved && !c.hidden);
    const s = /On Scout you saved (nothing|(\d+):)/.exec(ov.body);
    check('Scout: saved events match his Save taps counted by hand', s && (saved.length ? Number(s[2]) === saved.length : s[1] === 'nothing'), 'by hand ' + saved.length + ' · overview ' + (s ? s[2] || 0 : 'not found'));

    // Every session he is Going to is on Today the day before it, counted from the log itself.
    const calItems = Object.values((scoutCalendar && scoutCalendar.items) || {}).map(ScoutCore.calendarItem).filter(Boolean);
    const onPage = ScoutCore.restore(scoutLatest && scoutLatest.items).concat(calItems), log = (scoutCpe && scoutCpe.entries) || {};
    const coming = entries.filter((e) => e.status === 'planned' && e.date > today && !(choices[e.id] && choices[e.id].hidden));
    const silent = coming.filter((e) => { const eve = new Date(Date.parse(e.date) - 86400000).toISOString().slice(0, 10); return !ScoutCore.reminders(onPage, choices, eve, log).some((r) => r.item.id === e.id && (r.label === 'Going' || r.label === 'Register by')); });
    check('Scout: every session he is Going to is on Today the day before', !silent.length, coming.length + ' planned' + (silent.length ? '; missing: ' + silent.map((e) => e.date).join(', ') : ''));

    // A published time moved to Manila by hand: [the Manila day, HH:MM] or null.
    const ZONES = {PHT: 480, PHST: 480, AEDT: 660, AEST: 600, ACDT: 630, ACST: 570, AWST: 480, NZDT: 780, NZST: 720, EDT: -240, EST: -300, CDT: -300, PDT: -420, UTC: 0, GMT: 0, BST: 60};
    const manila = (day, time, zone) => {
      const t = /^(\d{1,2}):(\d{2})$/.exec(String(time || '')), off = ZONES[String(zone || '').toUpperCase()];
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day || '') || !t || off == null) return null;
      const at = new Date(Date.parse(day + 'T00:00:00Z') + (Number(t[1]) * 60 + Number(t[2]) - off + 480) * 60000).toISOString();
      return [at.slice(0, 10), at.slice(11, 16)];
    };
    const plusDays = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
    const events = Object.values((scoutCalendar && scoutCalendar.items) || {}).filter((v) => v && v.url && v.title && /^\d{4}-\d{2}-\d{2}$/.test(v.start || '')).map((v) => {
      const m = manila(v.start, v.time, v.zone), day = m ? m[0] : v.start;
      const span = /^\d{4}-\d{2}-\d{2}$/.test(v.end || '') ? Math.round((Date.parse(v.end) - Date.parse(v.start)) / 86400000) : 0;
      // One that runs past midnight here is still to come until it finishes.
      const last = manila(v.start, v.endTime, v.zone), late = m && !span && (last ? last[1] < m[1] && last[1] !== '00:00' : m[1] > '23:00');
      const on = late && now < Date.parse(plusDays(day, 1) + 'T' + (last ? last[1] : ('00' + m[1].slice(2))) + ':00+08:00');
      return {v, day, end: plusDays(day, Math.max(0, span) + (on ? 1 : 0)), clock: m && m[1], hidden: !!(choices[v.id] && choices[v.id].hidden)};
    });
    // In person, it is one he can join when the Philippine institute runs it or
    // its place says Philippines. The app goes by a list of cities instead, so a
    // city missing from that list shows up here.
    const fromManila = (v) => v.format !== 'in-person' || v.source === 'iia-ph' || /philippines/i.test(v.location || '');
    const ahead = events.filter((e) => !e.hidden && e.end >= today), join = ahead.filter((e) => fromManila(e.v)), local = join.filter((e) => e.v.format === 'in-person').length;
    const c = /: (\d+) upcoming events? you can join from Manila and (\d+) in person in Australia and New Zealand/.exec(ov.body);
    check('Scout work calendar: events to come, to join from Manila and in person overseas, match a count by hand', c && Number(c[1]) === join.length && Number(c[2]) === ahead.length - join.length,
      'by hand ' + join.length + ' to join (' + local + ' in person here), ' + (ahead.length - join.length) + ' overseas · overview ' + (c ? c[1] + ', ' + c[2] : 'not found'));
    const MONTHS = 'January February March April May June July August September October November December'.split(' '), monthWord = (m) => MONTHS[Number(m.slice(5, 7)) - 1] + ' ' + m.slice(0, 4);
    const byMonth = {};
    ahead.forEach((e) => { const m = e.day.slice(0, 7); byMonth[m] = byMonth[m] || {join: 0, away: 0}; byMonth[m][fromManila(e.v) ? 'join' : 'away']++; });
    const monthsWrong = Object.keys(byMonth).filter((m) => !ov.body.includes(monthWord(m) + ': ' + byMonth[m].join + ' to join from Manila, ' + byMonth[m].away + ' in person overseas') || !byId['scout:month:' + m]);
    check('Scout work calendar: each month\'s counts match a count by hand, and each month has its record', !monthsWrong.length,
      Object.keys(byMonth).sort().map((m) => monthWord(m) + ' ' + byMonth[m].join + '/' + byMonth[m].away).join('; ') + (monthsWrong.length ? '; wrong: ' + monthsWrong.join(', ') : ''));
    // Each one's Manila day (first and last, when it runs over several) and start
    // time, as worked out here, stands beside its title in its month's record, and
    // one held here says it is in person.
    const MON = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
    const dayWord = (day) => { const d = new Date(day + 'T00:00:00Z'); return '\\b' + d.getUTCDate() + ' ' + MON[d.getUTCMonth()] + '\\w*(?: \\d{4})?'; };
    const timed = join.filter((e) => e.clock), untimed = join.length - timed.length;
    const missing = timed.filter((e) => {
      const r = byId['scout:month:' + e.day.slice(0, 7)], last = /^\d{4}-\d{2}-\d{2}$/.test(e.v.end || '') && e.v.end > e.v.start ? e.end : '';
      const title = e.v.title.replace(/\s+/g, ' ').trim().slice(0, 40).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(dayWord(e.day) + (last ? ' – \\w{3} ' + dayWord(last) : '') + ', ' + e.clock + '(?:–\\d{2}:\\d{2})? PHT(?: \\([^)]*\\))?, [^";]+, "' + title + '[^;]*' + (e.v.format === 'in-person' ? ', in person, ' : ''));
      return !r || !re.test(r.body);
    });
    check('Scout work calendar: each event to join shows its Manila day and PHT start time, converted by hand, beside its title', !missing.length,
      timed.length + ' timed' + (untimed ? ', ' + untimed + ' without a published time or a zone known here' : '') + (missing.length ? '; not found: ' + missing.map((e) => e.day + ' ' + e.clock + ' ' + e.v.title.slice(0, 40)).join('; ') : ''));
  }
}

// Hotels: the shared document holds only scouted fare dates; your trips and
// their prices live in your own documents; the cheapest room the app shows
// is recomputed from the raw site rates (whole-stay totals left out).
// (hotelTrips and hotelStays were read with Ask's documents above.)
const hotelsShared = await get(COLL, 'hotels-latest');
if (hotelsShared && flights) {
  const fareDates = new Set((flights.offers || []).map((o) => o.departureDate + '|' + o.returnDate));
  // Domestic and Metro Manila cities also price the next two Friday–Sunday
  // weekends (b1b09c7). Those dates come from the calendar alone, so they say
  // nothing about you. By hand: the first two Fridays after the scout's date.
  const weekends = new Set();
  for (let i = 1, from = Date.parse(hotelsShared.asOf + 'T00:00:00Z'); i <= 14 && weekends.size < 2 && from > 0; i++) {
    const fri = new Date(from + i * 86400000);
    if (fri.getUTCDay() === 5) weekends.add(fri.toISOString().slice(0, 10) + '|' + new Date(from + (i + 2) * 86400000).toISOString().slice(0, 10));
  }
  const weekend = (c, s) => s.kind === 'weekend' && !!c.market && c.market !== 'international' && weekends.has(s.checkIn + '|' + s.checkOut);
  const all = (hotelsShared.cities || []).flatMap((c) => (c.stays || []).map((s) => ({c, s})));
  const stray = all.filter(({c, s}) => !fareDates.has(s.checkIn + '|' + s.checkOut) && !weekend(c, s)).map(({c, s}) => c.city + ' ' + s.checkIn + (s.kind ? ' (' + s.kind + ')' : ''));
  const weekendCount = all.filter(({c, s}) => weekend(c, s)).length;
  check('Hotels: the shared document holds only scouted fare dates and the next two weekends', !('uid' in hotelsShared) && !stray.length,
    stray.length ? 'not a fare or an upcoming weekend: ' + stray.join(', ') : (hotelsShared.cities || []).length + ' cities; ' + (all.length - weekendCount) + ' fare stays, ' + weekendCount + ' weekend stays');
}
if (hotelTrips) check('Hotels: your saved trips are scoped to you', hotelTrips.uid === uid && hotelTrips.kind === 'hotel-trips', (hotelTrips.trips || []).length + ' trips saved ' + hotelTrips.updatedAt);
if (hotelStays) {
  check('Hotels: your trip prices are scoped to you', hotelStays.uid === uid, 'priced ' + hotelStays.generatedAt);
  const asked = new Set(((hotelTrips && hotelTrips.trips) || []).map((t) => t.id));
  const extra = (hotelStays.trips || []).filter((t) => !asked.has(t.id)).map((t) => t.id);
  if (extra.length) warn('Hotels: priced trips no longer on the page', extra.join(', ') + ' (replaced at the next scout)');
  // The app shows no peso figure from a rate four or more days old.
  const fresh = fx && /^\d{4}-\d{2}-\d{2}$/.test(fx.asOf || '') && (Date.parse(today) - Date.parse(fx.asOf)) / 86400000 < 4;
  const rate = fresh ? Number(fx.fx && fx.fx.usdphp && fx.fx.usdphp.level) : 0;
  (hotelStays.trips || []).filter((t) => t.pricedAt).forEach((t) => {
    const nights = Math.round((Date.parse(t.checkOut) - Date.parse(t.checkIn)) / 86400000);
    // By hand: each hotel's lowest site rate, ignoring figures over 2.5x its
    // usual top rate, then the lowest of those, in pesos at the snapshot rate.
    const lows = (t.quotes || []).map((q) => {
      const h = (t.hotels || []).find((x) => x.key === q.key) || {};
      const ok = (q.rates || []).map((r) => r.rate).filter((r) => r > 0 && !(h.typicalMax > 0 && r > h.typicalMax * 2.5));
      return ok.length ? Math.min(...ok) : null;
    }).filter((n) => n != null);
    // A quote over 40 hours old is not shown as current at all.
    const old = !(now - Date.parse(t.pricedAt) <= 40 * 3600000);
    const mine = lows.length && rate > 0 && !old ? Math.round(Math.min(...lows) * rate) : null;
    const index = {currency: hotelStays.currency || 'USD', adults: hotelStays.adults || 2};
    const q = Flights.stayQuotes({city: t.city, hotels: t.hotels, stays: [t]}, t.checkIn, t.checkOut, index, fx, now);
    const app = q && q.cheapest ? q.cheapest.php : null;
    check('Hotels: ' + t.kind + ' ' + t.city + ' ' + t.checkIn + ' — nights and cheapest room', nights === t.nights && mine === app,
      nights + ' nights; by hand ' + (mine == null ? 'none' : 'PHP ' + mine) + ', app ' + (app == null ? 'none' : 'PHP ' + app));
  });
}

// Radar "Where money moved" (radar/themes.js): worked out again from the run's
// own signals. For a theme whose names are all judged against SPY, each name's
// 20-day lead in the score is the same measure as the strip's four weeks, so
// their plain average must match the stored figure.
if (radar && radar.themes && Array.isArray(radar.themes.rows)) {
  const sig = radar.signals || [];
  const mates = (theme) => sig.filter((x) => x.theme === theme && x.symbol !== x.benchmark);
  const spyJudged = radar.themes.rows.filter((r) => { const s = mates(r.theme); return s.length && s.every((x) => x.benchmark === 'SPY' && Number.isFinite(x.relStrength20d)); });
  let worst = 0, worstTheme = '';
  spyJudged.forEach((r) => {
    const s = mates(r.theme), avg = s.reduce((t, x) => t + x.relStrength20d, 0) / s.length, gap = Math.abs(avg - r.month);
    if (gap > worst) { worst = gap; worstTheme = r.theme; }
  });
  check('Radar: where money moved matches the score’s own 20-day leads', spyJudged.length && worst <= 0.15,
    spyJudged.length + ' SPY-judged themes, largest gap ' + worst.toFixed(2) + ' pts' + (worstTheme ? ' (' + worstTheme + ')' : '') + ', as of ' + radar.themes.asOf);
  const onRun = new Set(sig.map((x) => x.symbol));
  check('Radar: where money moved names only names on the run', radar.themes.rows.every((r) => (r.names || []).every((n) => onRun.has(n))), radar.themes.rows.length + ' themes');
} else warn('Radar: where money moved', 'not on this run yet (first run with it: Wed 2 Dec 2026)');

// The Wildcard record (radar/taker-record.js, 23 Dec 2026) against the list
// record, which scores the same names on its own: every pick both hold must
// have the same result, and the card's count must follow from them.
if (radar && radar.wildcardRecord) {
  const [wildDoc, listDoc] = await Promise.all([get(COLL, 'radar-wildcard-record'), get(COLL, 'radar-list-record')]);
  const wild = Object.values((wildDoc && wildDoc.picks && wildDoc.picks.entries) || {}).filter((e) => e.result), listed = (listDoc && listDoc.entries) || {};
  const both = wild.filter((e) => listed[e.key] && listed[e.key].result);
  check('Radar: Wildcard results match the list record', both.length > 0 && both.every((e) => e.result.excessReturn === listed[e.key].result.excessReturn), both.length + ' of ' + wild.length + ' scored picks in both');
  const w = radar.wildcardRecord;
  check('Radar: Wildcard picks that beat their benchmark', wild.length === w.resolved && wild.filter((e) => e.result.excessReturn > 0).length === w.beat, w.beat + ' of ' + w.resolved);
} else warn('Radar: Wildcard record', 'not on this run yet (starts with the first run after it ships)');

// The separate ten-session periods on the card (23 Dec 2026), recounted from
// the Taker record another way: the longest chain of scored windows in which
// each starts no earlier than the one before it ended.
if (radar && radar.takerRecord && Number.isFinite(radar.takerRecord.calendarWindows)) {
  const doc = await get(COLL, 'radar-taker-record');
  const spans = [...new Set(Object.values((doc && doc.entries) || {}).filter((e) => e.result).map((e) => e.result.start + '|' + e.result.end))].sort().map((k) => k.split('|'));
  const chain = [];
  spans.forEach((s, i) => { chain[i] = 1 + Math.max(0, ...spans.slice(0, i).map((q, j) => (q[1] <= s[0] ? chain[j] : 0))); });
  check('Radar: separate ten-session periods', Math.max(0, ...chain) === radar.takerRecord.calendarWindows, radar.takerRecord.calendarWindows + ' over ' + radar.takerRecord.resolved + ' scored picks');
} else warn('Radar: separate ten-session periods', 'not on this run yet (starts with the first run after it ships)');

// The challenger run by run (23 Dec 2026), recomputed from the two records'
// own baskets rather than the stored "differed" flags.
if (radar && radar.challengerRecord && radar.challengerRecord.paired) {
  const [chDoc, tkDoc] = await Promise.all([get(COLL, 'radar-challenger-record'), get(COLL, 'radar-taker-record')]);
  const basket = (doc, day) => Object.values((doc && doc.entries) || {}).filter((e) => e.dateKey === day);
  const avg = (list) => list.reduce((sum, e) => sum + e.result.excessReturn, 0) / list.length;
  const gaps = [...new Set(Object.values((chDoc && chDoc.entries) || {}).map((e) => e.dateKey))].map((day) => {
    const a = basket(chDoc, day), b = basket(tkDoc, day), names = (l) => l.map((e) => e.symbol).sort().join();
    if (!b.length || names(a) === names(b) || a.concat(b).some((e) => e.status === 'pending')) return null;
    const x = a.filter((e) => e.result), y = b.filter((e) => e.result);
    return x.length && y.length ? avg(x) - avg(y) : null;
  }).filter((g) => g != null);
  const p = radar.challengerRecord.paired, gap = gaps.length ? gaps.reduce((x, y) => x + y, 0) / gaps.length : 0;
  check('Radar: challenger against the picks, run by run', gaps.length === p.runs && gaps.filter((g) => g > 0).length === p.ahead && Math.abs(gap - ((p.challengerMean || 0) - (p.takerMean || 0))) < 0.02, p.runs + ' scored runs where the rules differed');
} else warn('Radar: challenger against the picks, run by run', 'not on this run yet (starts with the first run after it ships)');

// Today's badges (New, Day N, Seen <date>) and the seen-before line, for the
// last 7 briefings, over the archive the app loads (its 30 newest saved
// documents). Checked the way a person would: a headline repeated word for
// word in the last 14 days is never New, and one in the previous briefing is
// Day N; each briefing a line names is in the window and carried a story that
// shares words (or, day to day, the link); each new figure is written in the
// story now and not then, and each earlier one the reverse; and no percentage
// or amount whose number the earlier story never had is left out of the line.
await import('../lib/story-runs-core.js');
const Runs = globalThis.StoryRunsCore;
{
  const DAY = 86400000, at = (d) => Date.parse(d), short = (d) => Runs.shortDay(at(d));
  const archive = briefings.slice(0, 30).map((d) => { try { return {key: d.id, saved: d.saved, data: JSON.parse(d.data)}; } catch (e) { return null; } })
    .filter((e) => e && e.data && e.data.sections && e.data.date && !isNaN(at(e.data.date)));
  const dates = [...new Set(archive.map((e) => e.data.date))].sort((a, b) => at(b) - at(a));
  const shown = (d) => archive.find((e) => e.data.date === d).data; // newest saved for that date
  const list = (data) => Object.entries(data.sections || {}).flatMap(([sec, items]) => (sec === 'watch' ? [] : (items || []).map((s, i) => ({sec, i, s})))).filter((x) => x.s && x.s.headline);
  const plain = (h) => String(h || '').toLowerCase().replace(/^\s*update\s*:\s*/, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const sharedWords = (a, b) => { const wb = plain(b).split(' '); return [...new Set(plain(a).split(' '))].filter((w) => w.length > 2 && !['the', 'and', 'for'].includes(w) && wb.includes(w)).length; };
  const link = (u) => String(u || '').toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/[?#].*$/, '').replace(/\/+$/, '');
  const text = (s) => String(s.headline || '') + ' \n ' + String(s.body || '');
  const flat = (t) => String(t || '').toLowerCase().replace(/₱/g, 'p').replace(/per\s?cent/g, '%').replace(/[–—]/g, '-').replace(/[\s,]/g, '');
  const written = (t, fig) => new RegExp('(?<![\\d.])' + flat(fig).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?!\\d)').test(flat(t));
  const numbers = (t) => (String(t || '').match(/\d[\d,]*(?:\.\d+)?/g) || []).map((n) => n.replace(/,/g, ''));
  const plainFigures = (t) => String(t || '').match(/(?:US\$|A\$|\$|₱|\bP(?=\d))\d[\d,]*(?:\.\d+)?|\d[\d,]*(?:\.\d+)?\s?(?:%|per\s?cent)/gi) || [];
  const tally = {briefings: 0, stories: 0, new: 0, run: 0, seen: 0, lines: 0, withFigures: 0};
  const bad = {exact: [], trace: [], figures: [], missed: []};
  dates.slice(0, 7).forEach((date) => {
    const current = shown(date), runs = Runs.storyRuns(current, archive);
    const earlier = dates.filter((d) => at(d) < at(date) && at(date) - at(d) <= 14 * DAY), prev = dates.find((d) => at(d) < at(date));
    if (!prev) return;
    tally.briefings++;
    list(current).forEach(({sec, i, s}) => {
      const run = runs[sec + ':' + i], mark = Runs.badge(run), line = Runs.seenLine(run, s), name = short(date) + ' “' + s.headline.slice(0, 70) + '”';
      if (!mark) return bad.exact.push(name + ' has no badge');
      tally.stories++; tally[mark.kind]++;
      const exact = earlier.filter((d) => list(shown(d)).some((x) => plain(x.s.headline) === plain(s.headline)));
      if (exact.length && mark.kind === 'new') bad.exact.push(name + ' is word for word in ' + exact.map(short).join(', ') + ' but badged New');
      if (exact.includes(prev) && mark.kind !== 'run') bad.exact.push(name + ' is word for word in the previous briefing but badged ' + mark.text);
      if (exact.length && run.mentions.length && at(exact[0]) > run.mentions[0].when) bad.exact.push(name + ' was in ' + short(exact[0]) + ' but the line names ' + short(run.mentions[0].label) + ' first');
      run.mentions.forEach((m) => {
        const inWindow = earlier.includes(m.label), carried = list(shown(m.label)).some((x) => x.s === m.story);
        const like = sharedWords(s.headline, m.story.headline) >= 2 || (m.label === prev && link(s.url) && link(s.url) === link(m.story.url));
        if (!inWindow || !carried || !like) bad.trace.push(name + ' names ' + m.label + (inWindow ? '' : ' (outside the 14 days)') + (carried ? '' : ' (not in that briefing)') + (like ? '' : ' for “' + m.story.headline.slice(0, 60) + '”'));
      });
      if (!line) return;
      tally.lines++; if (line.added.length) tally.withFigures++;
      const now = text(s), then = text(run.mentions[0].story);
      line.added.forEach((f) => { if (!written(now, f) || written(then, f)) bad.figures.push(name + ': new figure ' + f + (written(now, f) ? ' was in it then' : ' is not in it now')); });
      line.gone.forEach((f) => { if (!written(then, f) || written(now, f)) bad.figures.push(name + ': earlier figure ' + f + (written(then, f) ? ' is still in it' : ' was not in it then')); });
      const had = new Set(numbers(then));
      // A number this story also gives more exactly, and the earlier one had
      // ("tops $3b" over "$3.13 billion", 6 Dec), is that figure rounded.
      const places = (n) => (n.split('.')[1] || '').length;
      const rounded = (n) => numbers(now).some((m) => had.has(m) && places(m) > places(n) && Number(Number(m).toFixed(places(n))) === Number(n));
      plainFigures(now).forEach((f) => {
        const n = numbers(f)[0];
        if (!had.has(n) && !rounded(n) && !line.added.some((a) => numbers(a).includes(n))) bad.missed.push(name + ': ' + f.trim() + ' is new since ' + short(run.mentions[0].label) + ' but not in the line');
      });
    });
  });
  const oldest = dates[dates.length - 1], full = briefings.length < 30;
  check('Today badges: the archive the app loads reaches back 14 days', dates.length && (full || at(dates[0]) - at(oldest) >= 14 * DAY),
    dates.length ? 'oldest ' + short(oldest) + ' for the briefing of ' + short(dates[0]) + (full ? ' (every saved briefing)' : '') : 'no briefings');
  check('Today badges: no word-for-word repeat is badged New, and a repeat of the previous briefing is Day N', !bad.exact.length, bad.exact.slice(0, 3).join(' · ') || tally.stories + ' stories');
  check('Today badges: each briefing a line names carried a story like it', !bad.trace.length, bad.trace.slice(0, 3).join(' · ') || tally.lines + ' lines');
  check('Today badges: new and earlier figures are as written in the stories', !bad.figures.length, bad.figures.slice(0, 3).join(' · ') || tally.withFigures + ' lines with new figures');
  check('Today badges: no new percentage or amount is left out of a line', !bad.missed.length, bad.missed.slice(0, 3).join(' · ') || 'none missed');
  warn('Today badges, last ' + tally.briefings + ' briefings', tally.stories + ' stories: ' + tally.new + ' New, ' + tally.run + ' Day N, ' + tally.seen + ' Seen; ' + tally.lines + ' lines, ' + tally.withFigures + ' with new figures');
}

// The AI makers count the briefing prompt is given (buildRecentBriefings over
// the fifteen documents loadStandingContext reads), against a recount from the
// same documents: the last fourteen days' ai stories and AI picks, each put to
// the makers its headline names or whose site it links, else its body names.
// The share is reported so a lean toward one maker shows in the daily check.
{
  const Prompt = require('./briefing-prompt-core.js');
  const {recentBriefingDocs} = require('./briefing-context.js');
  const docs15 = await recentBriefingDocs(db.collection(COLL), uid, 15).catch(() => []);
  const archive = docs15.map((d) => { const v = d.data() || {}; let b = null; try { b = JSON.parse(v.data); } catch (e) { b = null; } return {dateKey: pht(new Date(v.saved)), briefing: b}; });
  const recent = Prompt.buildRecentBriefings(archive, today);
  const NAMES = {openai: ['openai', 'chatgpt', 'gpt-', 'gpt6', 'gpt5', 'codex', 'sora'], anthropic: ['anthropic', 'claude'], google: ['google', 'gemini', 'deepmind', 'notebooklm'],
    microsoft: ['microsoft', 'copilot'], meta: ['meta', 'llama'], xai: ['xai', 'grok']};
  const SITES = {openai: ['openai.com', 'chatgpt.com'], anthropic: ['anthropic.com', 'claude.com', 'claude.ai'], google: ['google.com', 'googleblog.com', 'blog.google', 'deepmind.google'],
    microsoft: ['microsoft.com'], meta: ['meta.com'], xai: ['x.ai']};
  const wordsOf = (s) => ' ' + String(s || '').toLowerCase().replace(/[^a-z0-9.-]+/g, ' ') + ' ';
  const names = (s, list) => list.some((n) => (n.endsWith('-') || /\d$/.test(n) ? wordsOf(s).includes(' ' + n) : wordsOf(s).includes(' ' + n + ' ')));
  const host = (u) => { try { return new URL(u).hostname.toLowerCase().replace(/^www\./, ''); } catch (e) { return ''; } };
  const onSite = (u, list) => { const h = host(u); return !!h && list.some((d) => h === d || h.endsWith('.' + d)); };
  const since = new Date(Date.parse(today + 'T00:00:00Z') - 14 * 86400000).toISOString().slice(0, 10);
  const byDay = {};
  archive.forEach((r) => { if (r.briefing && r.briefing.sections && r.dateKey < today && r.dateKey >= since && !byDay[r.dateKey]) byDay[r.dateKey] = r.briefing; });
  const counts = Object.fromEntries(Object.keys(NAMES).map((k) => [k, 0]));
  let stories = 0;
  Object.values(byDay).forEach((b) => [].concat(Array.isArray(b.sections.ai) ? b.sections.ai : [], b.ai_pick && typeof b.ai_pick === 'object' ? [b.ai_pick] : []).forEach((s) => {
    if (!s || !String(s.headline || '').trim()) return;
    stories++;
    let found = Object.keys(NAMES).filter((k) => names(s.headline, NAMES[k]) || onSite(s.url, SITES[k]));
    if (!found.length) found = Object.keys(NAMES).filter((k) => names(s.body, NAMES[k]));
    found.forEach((k) => counts[k]++);
  }));
  const said = recent && recent.aiMakers;
  if (!said) warn('AI makers count for the briefing prompt', 'no recent briefings to count');
  else {
    const differ = Object.keys(counts).filter((k) => counts[k] !== said.counts[k]);
    check('AI makers count for the briefing prompt matches a recount', said.stories === stories && !differ.length,
      said.stories === stories && !differ.length ? stories + ' stories over ' + said.days + ' days'
        : 'prompt ' + said.stories + ' stories ' + JSON.stringify(said.counts) + ', recount ' + stories + ' ' + JSON.stringify(counts));
    const top = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    warn('AI makers, last 14 days', stories + ' ai stories and picks: ' + top.filter((t) => t[1]).map(([k, n]) => Prompt.AI_MAKERS.find((m) => m.id === k).label + ' ' + n).join(', ') +
      (stories && top[0][1] * 2 > stories ? ' (' + Prompt.AI_MAKERS.find((m) => m.id === top[0][0]).label + ' has more than half)' : ''));
  }
}

// Ask answers from the last day: their figures against the records they cite.
const answers = Object.values((askDoc && askDoc.items) || {}).filter((a) => a && Date.parse(a.generatedAt) > now - 86400000);
const todayLine = new Intl.DateTimeFormat('en-AU', {timeZone: 'Asia/Manila', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'}).format(new Date()) + ' (' + today + ')';
answers.forEach((a) => {
  if (a.web) return warn('Ask: ' + a.question.slice(0, 60), 'web answer, not traced');
  const registry = Ask.newRegistry();
  const cited = (a.sources || []).map((s) => byId[s.id]).filter(Boolean);
  Ask.lookupOutput(cited, registry);
  const untraced = Ask.untracedFigures(Ask.splitRefs(a.answer), registry, [a.question, todayLine]);
  const gone = (a.sources || []).length - cited.length;
  if (untraced.length && (gone || a.unverified)) warn('Ask: ' + a.question.slice(0, 60), 'untraced ' + untraced.join(', ') + (gone ? ' (' + gone + ' cited records have changed since)' : ' (already shown to him as unverified)'));
  else check('Ask: ' + a.question.slice(0, 60), !untraced.length, untraced.length ? 'untraced: ' + untraced.join(', ') : 'all figures traced');
});
if (!answers.length) warn('Ask answers', 'none in the last day');

// Notes drafted in the last day: their figures against the dossier they came
// from, and the links they carry against that dossier's own.
const Note = require('./client-note.js');
const [notesDoc, dossierDoc] = await Promise.all([get(COLL, 'client-notes-' + uid), get(COLL, 'dossiers-' + uid)]);
const notes = Object.values((notesDoc && notesDoc.items) || {}).filter((n) => n && Date.parse(n.generatedAt) > now - 86400000);
notes.forEach((n) => {
  const dossier = ((dossierDoc && dossierDoc.items) || {})[n.key];
  if (!dossier) return warn('Note: ' + String(n.subject).slice(0, 60), 'its dossier is no longer kept');
  const untraced = Note.traceNote(n, dossier, [todayLine, n.recipient && n.recipient.name, n.angle]);
  check('Note: ' + String(n.subject).slice(0, 60) + ' — figures', !untraced.length || (n.unverified || []).length, untraced.length ? 'untraced: ' + untraced.join(', ') + (n.unverified ? ' (shown to him)' : ' (NOT shown to him)') : 'all traced');
  const allowed = new Set(Note.noteSources(dossier).map((s) => s.url));
  check('Note: ' + String(n.subject).slice(0, 60) + ' — links', (n.sources || []).every((s) => allowed.has(s.url)), (n.sources || []).length + ' links');
});
if (notesDoc) {
  const all = Object.values(notesDoc.items || {}), used = all.filter((n) => n.usedAt);
  warn('Draft a note so far', all.length + ' drafted, ' + used.length + ' opened in mail' + (used.length ? ', average changed ' + Math.round(used.reduce((s, n) => s + (Number(n.changed) || 0), 0) / used.length * 100) + '%' : ''));
}

// Sports records, counted by hand from every stored row. NBA and tennis keep the
// newest 500 scored picks as rows and pack older ones into one text field; each
// packed row lists its cells in the order named here. No game
// may be counted twice, no day's total may fall, and the document has to stay
// clear of Firestore's limits (1 MiB, 40,000 index entries, two for each value).
{
  const day = (n) => new Date(Date.parse(today) - n * 86400000).toISOString().slice(0, 10);
  const values = (o) => (o && typeof o === 'object' ? Object.values(o).reduce((a, v) => a + values(v), 0) : 1), size = (d) => [Math.round(Buffer.byteLength(JSON.stringify(d)) / 1024), values(d) * 2];
  const nba = await get(COLL, 'sports-nba-journal'), shown = sports && sports.modules && sports.modules.nba && sports.modules.nba.projectionJournal;
  if (!nba || !shown) warn('Sports: NBA record', 'nothing stored yet');
  else {
    const packed = decodeArchive(nba.archive).map(c => ({
      id:c[0], home:c[1], away:c[2], favorite:c[4], firstSeen:c[6], utcDate:c[7],
      mktHome:c[9], mktSeenAt:c[10], gdHome:c[11], gdSeenAt:c[12], winner:c[13],
      gdSnapshot:c[15], finalTip:c[16], archived:true
    }));
    const live = Object.values(nba.preds || {}).filter(p => p.resolved), all = live.concat(packed);
    const twice = all.length - new Set(all.map(p => p.id)).size;
    const rows = all.filter(p => Date.parse(p.firstSeen) < Date.parse(p.utcDate) &&
      Date.parse(p.firstSeen) < Date.parse(p.finalTip || p.utcDate));
    const first = rows.filter(p => p.favorite), right = first.filter(p => p.favorite === p.winner).length;
    const gd = shown.gameDay || {};
    const losses = [], quoteLosses = [];
    let picks = 0, correct = 0, quoted = 0, bookRight = 0, formRight = 0, firstRight = 0, trial = 0;
    for (const p of rows) {
      const seen = Date.parse(p.gdSeenAt), tip = Date.parse(p.finalTip || p.utcDate);
      const meta = p.gdSnapshot ? JSON.parse(p.gdSnapshot) : null;
      const inWindow = t => seen < t && t - seen <= 86400000;
      if (!Number.isFinite(p.gdHome) || p.gdHome < 0 || p.gdHome > 1 || !inWindow(tip) ||
          seen < Date.parse(p.firstSeen) || (meta && !inWindow(Date.parse(meta.tip)))) continue;
      const y = Number(p.winner === p.home);
      losses.push((p.gdHome - y) ** 2);
      if (meta?.trial === 'margin-45d-v1' && meta.version === 'nba-form-v1' && Number.isFinite(meta.margin)) trial++;
      const picked = meta ? meta.pick : p.gdHome >= .55 ? p.home : p.gdHome <= .45 ? p.away : null;
      if (picked && p.favorite) { picks++; correct += Number(picked === p.winner); }
      const price = meta ? meta.quote : p.mktHome, time = Date.parse(meta ? meta.quoteAt : p.mktSeenAt);
      if (!p.favorite || !Number.isFinite(price) || price < 0 || price > 1 ||
          !(time < tip && Math.abs(time - seen) < 60000) ||
          (meta ? !(time < Date.parse(meta.tip)) : !p.archived && p.mktBrier == null)) continue;
      quoteLosses.push((price - y) ** 2);
      if (picked && price !== .5) {
        quoted++;
        bookRight += Number((price > .5 ? p.home : p.away) === p.winner);
        formRight += Number(picked === p.winner);
        firstRight += Number(p.favorite === p.winner);
      }
    }
    const meanLoss = a => a.length ? Math.round(a.reduce((s,v) => s+v,0) * 1e4 / a.length) / 1e4 : null;
    check('Sports: the NBA record matches a count by hand over every stored game',
      !twice && shown.resolved === first.length && shown.accuracy === (first.length ? Math.round(right / first.length * 100) : null) &&
      (gd.picks || 0) === picks && (gd.correct || 0) === correct && (gd.n || 0) === losses.length,
      'by hand ' + first.length + ' first picks, ' + right + ' right, game day ' + correct + '/' + picks +
      ' · ' + live.length + ' rows, ' + packed.length + ' packed · ' + twice + ' duplicates');
    if (shown.trial) {
      check('Sports: game-day timing, paired quotes and trial count agree',
        (gd.brier ?? null) === meanLoss(losses) && (gd.paired?.n || 0) === quoteLosses.length &&
        (gd.paired?.marketBrier ?? null) === meanLoss(quoteLosses) && (gd.quoted || 0) === quoted &&
        (gd.marketCorrect || 0) === bookRight && (gd.paired?.firstCorrect || 0) === firstRight &&
        (gd.paired?.formCorrect || 0) === formRight && shown.trial.n === Math.min(300, trial),
        losses.length + ' forecasts, ' + quoteLosses.length + ' matched prices, ' + quoted + ' directional, ' + trial + ' forward pairs');
    }
    const [kb, entries] = size(nba);
    check('Sports: the NBA record is clear of the database limits', kb < 800 && entries < 32000, kb + ' of 1,024 KB, about ' + entries + ' of 40,000 index entries');
  }
  const combat = await get(COLL, 'sports-combat-journal');
  if (combat) {
    const bouts = Object.values(combat.fights || {}).concat(decodeArchive(combat.archive));
    const played = bouts.filter(r => r.settlementConfirmed && r.preFightVerified && r.winner &&
      !r.void && r.winnerPct != null && r.pct && r.names.includes(r.winner));
    const prices = played.map(r => ({p:r.pFirst ?? r.pct[0] / (r.pct[0] + r.pct[1]), y:Number(r.names[0] === r.winner)}))
      .filter(r => Number.isFinite(r.p) && r.p !== .5);
    const rec = sports?.modules?.combat?.record;
    const score = prices.length ? Math.round(1e4 * prices.reduce((a,r) => a + (r.p - r.y) ** 2, 0) / prices.length) / 1e4 : null;
    if (rec?.bySport) check('Sports: combat prices and archived outcomes match',
      new Set(bouts.map(r => r.id)).size === bouts.length && rec.scored === prices.length && rec.brier === score &&
      rec.favouritesWon === prices.filter(r => (r.p > .5) === !!r.y).length, prices.length + ' scored, Brier ' + score);
    const [kb, entries] = size(combat);
    check('Sports: combat journal has storage headroom', kb < 800 && entries < 32000, kb + ' KB, about ' + entries + ' index entries');
  }
  const total = (d, k) => { const m = d && d.modules && d.modules[k]; return k === 'combat' ? m && m.record && m.record.scored : m && m.projectionJournal && m.projectionJournal.resolved; };
  const earlier = (await Promise.all([1, 2, 3].map((n) => get(COLL, 'sports-' + day(n))))).find(Boolean);
  const fell = ['nba', 'tennis', 'combat'].filter((k) => total(earlier, k) > (total(sports, k) || 0));
  const tennis = await get(COLL, 'sports-tennis-journal'), told = sports && sports.modules && sports.modules.tennis && sports.modules.tennis.projectionJournal;
  if (!tennis || !told) warn('Sports: tennis record', 'nothing stored yet');
  else {
    const packed = JSON.parse(tennis.archive || '[]').map((c) => ({id: c[0], favorite: c[8], firstSeen: c[11], utcDate: c[12], winner: c[13]}));
    const live = Object.values(tennis.preds || {}), scored = live.filter((p) => p.resolved).concat(packed), rows = scored.filter((p) => p.firstSeen < p.utcDate);
    const right = rows.filter((p) => p.favorite === p.winner).length, twice = scored.length - new Set(scored.map((p) => p.id)).size, closed = live.filter((p) => p.notPlayed).length;
    check('Sports: the tennis record matches a count by hand over every stored pick', !twice && told.resolved === rows.length && told.accuracy === Math.round(right / rows.length * 100) && told.timingExcluded === scored.length - rows.length && (told.notPlayed || 0) === closed,
      'by hand ' + rows.length + ' scored, ' + right + ' right, ' + (scored.length - rows.length) + ' without a start time, ' + closed + ' not played · shown ' + told.resolved + ', ' + told.accuracy + '%, ' + told.timingExcluded + ', ' + told.notPlayed + ' · ' + (scored.length - packed.length) + ' as rows, ' + packed.length + ' packed' + (twice ? '; ' + twice + ' counted twice' : ''));
    // Picks are matched by ESPN's player id; on 2 January 2027 none had one and nothing said so.
    const open = live.filter((p) => !p.resolved && !p.notPlayed), known = open.filter((p) => p.idA && p.idB).length;
    if (open.length && !known) warn('Sports: tennis player ids', 'none of ' + open.length + ' open picks has one, so they are matched by name');
    const [kb, entries] = size(tennis);
    check('Sports: the tennis record is clear of the database limits', kb < 800 && entries < 32000, kb + ' of 1,024 KB, about ' + entries + ' of 40,000 index entries');
  }
  // Eight tennis picks sat open from October to January with nothing saying so.
  const weekAgo = now - 7 * 86400000;
  const open = (d) => Object.values((d && d.preds) || {}).filter((p) => !p.resolved && !p.notPlayed), stuck = open(nba).concat(open(tennis)).filter((p) => Date.parse(p.utcDate) < weekAgo);
  check('Sports: no NBA or tennis pick is still open a week after its match', !stuck.length, open(nba).length + ' NBA and ' + open(tennis).length + ' tennis picks open' + (stuck.length ? '; stuck: ' + stuck.slice(0, 4).map((p) => (p.playerA || p.away) + ' v ' + (p.playerB || p.home) + ' ' + String(p.utcDate).slice(0, 10)).join(', ') : ''));
  check('Sports: no record has fewer scored picks than the day before', !fell.length, ['nba', 'tennis', 'combat'].map((k) => k + ' ' + total(earlier, k) + ' to ' + total(sports, k)).join(', '));
}

// Share splits: the stored runs either side of each one on record show the price
// falling by that ratio, and no other stored price jumps like a split between
// two runs. Read straight from the runs, without the adjusted bars Radar uses.
const splitsDoc = await get(COLL, 'radar-splits');
if (!splitsDoc) warn('Share splits', 'no list yet; the next Radar run writes it');
else {
  const {FieldPath} = require('firebase-admin/firestore');
  const from = [new Date(now - 21 * 86400000).toISOString().slice(0, 10)].concat(splitsDoc.splits.map((s) => s.lastAsOf)).sort()[0];
  const runs = (await db.collection(COLL).where(FieldPath.documentId(), '>=', 'radar-' + from).where(FieldPath.documentId(), '<=', 'radar-' + today).get()).docs.map((d) => d.data());
  const jumps = [];
  const before = {};
  runs.forEach((run) => (run.signals || []).filter((s) => s.close > 0 && s.theme !== 'Crypto').forEach((s) => {
    const was = before[s.symbol], day = s.dataAsOf || run.asOf;
    if (was && (was.close / s.close > 1.7 || s.close / was.close > 1.7)) jumps.push({symbol: s.symbol, from: was.day, to: day, times: was.close / s.close});
    before[s.symbol] = {close: s.close, day};
  }));
  splitsDoc.splits.filter((s) => s.ratio >= 2).forEach((s) => {
    const j = jumps.find((x) => x.symbol === s.symbol && x.from <= s.lastAsOf && x.to >= s.firstAsOf);
    check('Share split: ' + s.symbol + ' ' + s.label + ' shows in the stored prices', j && Math.abs(j.times / s.ratio - 1) < 0.2, j ? 'fell ' + j.times.toFixed(2) + ' times between ' + j.from + ' and ' + j.to : 'no such jump');
  });
  const missed = jumps.filter((j) => !splitsDoc.splits.some((s) => s.symbol === j.symbol && j.from <= s.lastAsOf && j.to >= s.firstAsOf));
  check('Share splits: no jump in the stored prices is left out', !missed.length, missed.length ? missed.map((j) => j.symbol + ' ' + j.from + ' to ' + j.to).join(', ') : runs.length + ' runs read');
  check('Share splits: every step was one we know', !(splitsDoc.unclear || []).length, (splitsDoc.unclear || []).map((u) => u.symbol + ' x' + u.step).join(', '));
}

const failed = results.filter((r) => !r.ok);
results.forEach((r) => console.log((r.warn ? 'WARN ' : r.ok ? 'ok   ' : 'FAIL ') + r.name + (r.detail ? ' — ' + r.detail : '')));
console.log('\n' + (results.length - failed.length) + ' of ' + results.length + ' passed' + (failed.length ? '; ' + failed.length + ' FAILED' : '') + ' · ' + today);
process.exit(failed.length ? 1 : 0);
