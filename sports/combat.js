import { encodeArchive, decodeArchive } from './forecast-archive.js';
// sports/combat.js — Boxing & UFC from Polymarket (lane 4).
//
// Polymarket lists most UFC cards and a share of boxing, one event per fight,
// with a moneyline market whose two outcomes are the fighters. Prices are the
// crowd's chances. A finished fight resolves to 1/0 and its pre-fight price is
// gone, so a small journal keeps each fight's last price before it starts:
// results can then say who won as the underdog, and how often favourites won.
// No key; no model calls.

const GAMMA = 'https://gamma-api.polymarket.com/events';
import '../lib/sports-trust-core.js';
const Trust=globalThis.SportsTrust;
const DAY = 86400000;

// Filipino fighters to flag. Editable with COMBAT_FILIPINO (comma list).
export const COMBAT_FILIPINO = ['Manny Pacquiao', 'Jerwin Ancajas', 'John Riel Casimero', 'Marlon Tapales', 'Melvin Jerusalem',
  'Pedro Taduran', 'Vincent Astrolabio', 'Dave Apolinario', 'Christian Araneta', 'Carl Jammes Martin', 'Eumir Marcial',
  'Mark Magsayo', 'Reymart Gaballo', 'Jade Bornea', 'Kenneth Llover', 'Charly Suarez', 'Regie Suganob', 'Jonas Sultan',
  'Joshua Pacio', 'Danny Kingad', 'Jeremy Pacatiw', 'Kevin Belingon', 'Eduard Folayang', 'Lito Adiwang', 'Stephen Loman', 'Rolando Dy'];

function list(v) { try { return Array.isArray(v) ? v : JSON.parse(v || '[]'); } catch (e) { return []; } }
function when(v) { const t = Date.parse(String(v || '').replace(' ', 'T').replace(/\+00$/, 'Z')); return Number.isFinite(t) ? new Date(t).toISOString() : null; }
function norm(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim(); }

// How Polymarket says a market is finished. Older markets carry UMA's
// "resolved". Its own client also lists "settled", and markets on its newer
// protocol leave the UMA field empty and use resolutionStatus. While only
// "resolved" counted, no market created after about 12 Dec 2026 ever settled.
const UMA_FINAL = new Set(['resolved', 'settled']);
export function isResolved(market) {
  if (!market || market.closed !== true) return false;
  const uma = String(market.umaResolutionStatus || '').toLowerCase();
  return uma ? UMA_FINAL.has(uma) : String(market.resolutionStatus || '').toLowerCase() === 'resolved';
}
// For the run log: what an unfinished market says about itself.
export function settlementMarker(market) {
  const m = market || {};
  return 'closed=' + (m.closed === true) + ' uma=' + (m.umaResolutionStatus || '-') + ' v2=' + (m.resolutionStatus || '-') + ' prices=' + list(m.outcomePrices).join('/');
}

// "UFC Fight Night: Mike Malott vs. Joaquin Buckley (Welterweight, Main Card)"
export function parseFightTitle(title) {
  const m = String(title || '').match(/^(?:(.+?):\s*)?(.+?\s+vs\.?\s+.+?)(?:\s*\(([^,)]+)(?:,\s*([^)]+))?\))?$/i);
  if (!m) return null;
  return { card: (m[1] || '').trim(), bout: m[2].trim(), weightClass: (m[3] || '').trim(), segment: (m[4] || '').trim() };
}

// The fighters' market: two named outcomes, moneyline when Polymarket says so.
export function fightMarket(event) {
  const named = (event.markets || []).filter(m => { const o = list(m.outcomes); return o.length === 2 && !/^(yes|no)$/i.test(o[0]); });
  return named.find(m => m.sportsMarketType === 'moneyline') || named[0] || null;
}

export function normFight(event, sport, nowMs, filipino) {
  const parsed = parseFightTitle(event && event.title);
  const market = event && fightMarket(event);
  if (!parsed || !market) return null;
  const names = list(market.outcomes), prices = list(market.outcomePrices).map(p=>typeof p==='number' || typeof p==='string' && p.trim()!=='' ? Number(p) : NaN);
  if (names.length !== 2 || prices.length !== 2 || prices.some(p => !Trust.probability(p))) return null;
  const volume = Number(event.volume) || 0, liquidity = Number(event.liquidity) || 0;
  // An empty book sits at 50/50; only a traded or deep market says anything.
  const priced = volume >= 1000 || liquidity >= 1000;
  // Contract expiry is not a verified fight start time.
  const date = when(market.gameStartTime) || when(event.startTime);
  const closed = market.closed === true || event.closed === true;
  const oracleResolved=isResolved(market);
  const winnerIdx=oracleResolved && ((prices[0]===1 && prices[1]===0) || (prices[0]===0 && prices[1]===1)) ? prices.indexOf(1) : -1;
  const noWinner=oracleResolved && prices[0]===0.5 && prices[1]===0.5;
  const settlementConfirmed=winnerIdx>=0 || noWinner;
  const total = prices[0] + prices[1];
  const pFirst = total > 0 ? prices[0] / total : null;
  const pct = Math.round(pFirst * 100);
  const preStart=Trust.before(new Date(nowMs).toISOString(),date);
  const flag = new Set((filipino || COMBAT_FILIPINO).map(norm));
  return {
    id: String(event.id), sport, card: parsed.card, bout: parsed.bout, weightClass: parsed.weightClass, segment: parsed.segment,
    date, volume: Math.round(volume), liquidity: Math.round(liquidity), priced,
    pFirst: priced && !closed && preStart ? pFirst : null,
    fighters: names.map((name, i) => ({ name, pct: priced && !closed && preStart && pFirst != null ? (i ? 100 - pct : pct) : null })),
    filipino: names.some(n => flag.has(norm(n))),
    status:winnerIdx>=0 ? 'finished' : noWinner ? 'void' : closed || (date && !preStart) ? 'awaiting result' : date ? 'upcoming' : 'start unconfirmed',
    winner: winnerIdx >= 0 ? names[winnerIdx] : null,
    settlementConfirmed,void:noWinner,marketId:String(market.id || ''),
    url: event.slug ? 'https://polymarket.com/event/' + event.slug : null
  };
}

// Keeps each fight's last priced chance before it starts, then scores it.
export function buildCombatJournal(prior, fights, nowIso) {
  const archive = decodeArchive(prior?.archive);
  const rows = Object.fromEntries(archive.map(r => [r.id, r]));
  Object.assign(rows, prior?.fights);
  for (const f of fights) {
    const old = rows[f.id] ? Object.assign({}, rows[f.id]) : null;
    if (f.status === 'upcoming' && Trust.before(nowIso,f.date) && !(old && old.winner) && f.priced && f.fighters[0].pct != null) {
      rows[f.id] = Object.assign(old || {}, { id: f.id, sport: f.sport, bout: f.bout, card: f.card, date: f.date,
        names: f.fighters.map(x => x.name), pct: f.fighters.map(x => x.pct), pFirst: f.pFirst ?? null, seenAt: nowIso,marketId:f.marketId || '' });
    } else if (f.settlementConfirmed && (f.status==='finished' || f.status==='void')) {
      // Seen only after it ended: the result stands, its pre-fight chance is unknown.
      const base = old || { id: f.id, sport: f.sport, bout: f.bout, card: f.card, date: f.date, names: f.fighters.map(x => x.name), pct: null };
      const i = base.names.indexOf(f.winner);
      const preFightVerified=Trust.before(base.seenAt,base.date) && Trust.before(base.seenAt,f.date) &&
        base.names.length===f.fighters.length && f.fighters.every(x=>base.names.includes(x.name)) && (!base.marketId || base.marketId===f.marketId);
      rows[f.id] = Object.assign(base, { winner: f.winner, winnerPct: !f.void && preFightVerified && base.pct && i >= 0 ? base.pct[i] : null,
        settlementConfirmed:true,preFightVerified,void:!!f.void,resolvedAt:base.resolvedAt || nowIso });
    } else if(old && f.status==='awaiting result') {
      rows[f.id]=Object.assign(old,{settlementConfirmed:false});
    }
  }
  const all = Object.values(rows);
  const scored = [];
  for (const r of all) {
    if (!r.settlementConfirmed || !r.preFightVerified || r.void || !r.winner || !r.pct || r.winnerPct == null) continue;
    const exact = Trust.probability(r.pFirst);
    const p = exact ? r.pFirst : r.pct[0] / (r.pct[0] + r.pct[1]);
    if (!Trust.probability(p) || p === 0.5 || !r.names.includes(r.winner)) continue;
    const firstWon = r.winner === r.names[0];
    scored.push({sport:r.sport, exact, correct:(p > .5) === firstWon, loss:(p - Number(firstWon)) ** 2});
  }
  const summary = list => ({ scored:list.length, favouritesWon:list.filter(r => r.correct).length,
    brier:list.length ? Math.round(list.reduce((sum, r) => sum + r.loss, 0) / list.length * 1e4) / 1e4 : null });
  const bySport = Object.fromEntries(['boxing','ufc'].map(sport => [sport, summary(scored.filter(r => r.sport === sport))]));
  const recent = all.filter(r => r.settlementConfirmed && (r.winner || r.void)).sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 12)
    .map(r => ({ id: r.id, sport: r.sport, bout: r.bout, card: r.card, date: r.date, winner: r.winner, winnerPct: r.winnerPct,
      loser: r.names.find(n => n !== r.winner) || '',void:!!r.void,settlementConfirmed:true }));
  // Keep settled history out of the indexed map without dropping its scores.
  const settled = all.filter(r => r.winner || r.void).sort((a,b) => String(b.resolvedAt).localeCompare(String(a.resolvedAt)));
  const open = all.filter(r => !r.winner && !r.void);
  const keep = Object.fromEntries([...open, ...settled.slice(0,400)].map(r => [r.id,r]));
  return { fights: keep, archive: encodeArchive(settled.slice(400)), updatedAt: nowIso,
    stats: { ...summary(scored), recent, bySport, legacyPrices:scored.filter(r => !r.exact).length,
      overdue:open.filter(r => Date.parse(r.date) < Date.parse(nowIso)).length,
      unverifiedResults:all.filter(r=>r.winner && !r.settlementConfirmed).length,
      timingExcluded:all.filter(r=>r.settlementConfirmed && r.winner && !r.preFightVerified).length,
      noWinner:all.filter(r=>r.settlementConfirmed && r.void).length } };
}

// Upcoming fights in the next 3 weeks plus ones awaiting a result; UFC grouped
// by card. Most-traded first within a card, so the headline bout leads.
export function buildCombatView(fights, nowMs) {
  const soon = fights.filter(f => !['finished','void'].includes(f.status) && f.date && Date.parse(f.date) < nowMs + 21 * DAY && Date.parse(f.date) > nowMs - 3 * DAY);
  const byCard = {};
  for (const f of soon.filter(f => f.sport === 'ufc')) {
    const key = (f.card || 'UFC') + '|' + String(f.date).slice(0, 10);
    (byCard[key] = byCard[key] || { name: f.card || 'UFC', date: f.date, fights: [] }).fights.push(f);
  }
  const cards = Object.values(byCard).map(c => {
    // Main card before prelims, then the most traded.
    c.fights.sort((a, b) => Number(/prelim/i.test(a.segment)) - Number(/prelim/i.test(b.segment)) || b.volume - a.volume);
    c.date = c.fights.map(f => f.date).sort()[0];
    return c;
  }).sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const boxing = soon.filter(f => f.sport === 'boxing').sort((a, b) => String(a.date).localeCompare(String(b.date)) || b.volume - a.volume);
  return { cards, boxing };
}

async function gamma(fetchImpl, query) {
  const res = await fetchImpl(GAMMA + '?' + query, { headers: { accept: 'application/json', 'user-agent': 'BobDailyBriefing/1.0' }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error('Polymarket ' + res.status);
  const json = await res.json();
  return Array.isArray(json) ? json : [];
}

// Recorded fights past their start with no result yet. The closed list only
// reaches back ten days, so these are looked up one by one, for 45 days.
export function overdueFights(journal, nowMs) {
  const due = Object.values(journal?.fights || {}).filter(r => !r.winner && !r.void && Date.parse(r.date) < nowMs);
  const recent = due.filter(r => nowMs - Date.parse(r.date) <= 45 * DAY);
  const older = due.filter(r => nowMs - Date.parse(r.date) > 45 * DAY);
  // Recheck a rotating handful of older unresolved IDs without unbounded requests.
  const offset = Math.floor(nowMs / DAY) * 3;
  for (let i = 0; i < Math.min(3, older.length); i++) recent.push(older[(offset + i) % older.length]);
  return recent.map(r => ({id: String(r.id), sport: r.sport}));
}

// A feed can answer normally and still have stopped. Two signs: recent fights
// go unsettled (a normal week never passed 17% from Oct to mid-Dec 2026; the
// December stall would have shown on the 16th), or nothing new is listed for
// three weeks (UFC cards appear about five days ahead, so two can be a normal
// winter break). Returns '' when neither holds.
export function combatIssue(journal, nowMs) {
  const rows = Object.values((journal && journal.fights) || {}).filter(r => r.date && r.pct);
  const due = rows.filter(r => { const age = nowMs - Date.parse(r.date); return age >= 3 * DAY && age <= 21 * DAY; });
  const waiting = due.filter(r => !r.winner && !r.void);
  if (waiting.length >= 5 && waiting.length / due.length >= 0.25) return waiting.length + ' of ' + due.length + ' recent fights still have no confirmed result';
  const listed = rows.map(r => r.seenAt || '').sort().at(-1);
  if (listed && nowMs - Date.parse(listed) > 21 * DAY) return 'no upcoming fight has been listed since ' + listed.slice(0, 10);
  return '';
}

async function gammaEvent(fetchImpl, id) {
  const res = await fetchImpl(GAMMA + '/' + encodeURIComponent(id), { headers: { accept: 'application/json', 'user-agent': 'BobDailyBriefing/1.0' }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error('Polymarket ' + res.status);
  return res.json();
}

export async function fetchCombatFights(fetchImpl = fetch, now = new Date(), overdue = []) {
  const since = new Date(now.getTime() - 10 * DAY).toISOString();
  const filipino = process.env.COMBAT_FILIPINO ? process.env.COMBAT_FILIPINO.split(',').map(s => s.trim()).filter(Boolean) : COMBAT_FILIPINO;
  const pages = await Promise.all([
    ['boxing', 'tag_slug=boxing&closed=false&limit=200'], ['ufc', 'tag_slug=ufc&closed=false&limit=200'],
    ['boxing', 'tag_slug=boxing&closed=true&limit=200&end_date_min=' + since], ['ufc', 'tag_slug=ufc&closed=true&limit=200&end_date_min=' + since]
  ].map(([sport, q]) => gamma(fetchImpl, q).then(events => events.map(event => ({ sport, event })))));
  const fights = new Map(), events = new Map();
  const take = ({ sport, event }, replace) => {
    const f = normFight(event, sport, now.getTime(), filipino);
    if (f && (replace || !fights.has(f.id))) { fights.set(f.id, f); events.set(f.id, event); }
  };
  pages.flat().forEach(x => take(x));
  // One failed lookup costs only that fight; the next run asks again.
  const ask = overdue.filter(r => !(fights.get(r.id) || {}).settlementConfirmed);
  let missed = 0;
  for (let i = 0; i < ask.length; i += 6) {
    await Promise.all(ask.slice(i, i + 6).map(r => gammaEvent(fetchImpl, r.id).then(event => take({ sport: r.sport, event }, true)).catch(() => { missed++; })));
  }
  const markers = {};
  for (const [id, f] of fights) if (f.status === 'awaiting result') {
    const k = settlementMarker(fightMarket(events.get(id)));
    markers[k] = (markers[k] || 0) + 1;
  }
  const waiting = Object.entries(markers).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, n]) => n + ' x ' + k);
  if (ask.length) console.log('Overdue fights looked up: ' + ask.length + ', now settled ' + ask.filter(r => (fights.get(r.id) || {}).settlementConfirmed).length + ', lookup failed ' + missed + '.');
  if (waiting.length) console.log('Awaiting a result, by marker: ' + waiting.join('; '));
  return [...fights.values()];
}
