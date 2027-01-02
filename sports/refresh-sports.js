// sports/refresh-sports.js
//
// Local runner for the Daily Briefer Sports tab. First lane: FIFA World Cup.
// Current forward lanes: NBA Momentum Radar and Tennis (the PBA lane was removed on 2026-10-09).
// It fetches provider data, normalises it into a small UI document, and writes:
//   briefings-bob/sports-YYYY-MM-DD
//   briefings-bob/sports-latest
//
// Run:
//   cd sports
//   npm install
//   set FOOTBALL_DATA_TOKEN=...
//   node refresh-sports.js
//
// Optional:
//   set SPORTS_FOLLOW_TEAMS=Australia,Philippines,England
//   node refresh-sports.js --dry-run
//   node refresh-sports.js --module nba --dry-run

import { readFileSync, existsSync, writeFileSync } from 'fs';
import { fileURLToPath, pathToFileURL } from 'url';
import { dirname, join } from 'path';
import { initializeApp, cert, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { encodeArchive, decodeArchive } from './forecast-archive.js';
import { marginModel, captureGameDay, evaluateGameDay, onGameDay, sameQuote } from './nba-evaluation.js';
import { buildNbaProjections } from './nba-projections.js';
import '../lib/sports-trust-core.js';
const Trust=globalThis.SportsTrust;
import { fetchCombatFights, buildCombatJournal, buildCombatView, combatIssue, overdueFights } from './combat.js';
import { fetchRetry } from '../lib/http.js';
import { recordRunHealth } from '../lib/feed-health.js';

var __dirname = dirname(fileURLToPath(import.meta.url));
var __radar = join(__dirname, '..', 'radar');

(function loadDotEnv() {
  [join(__dirname, '.env'), join(__radar, '.env')].forEach(function (p) {
    try {
      if (!existsSync(p)) return;
      readFileSync(p, 'utf8').split(/\r?\n/).forEach(function (line) {
        if (/^\s*(#|$)/.test(line)) return;
        var m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*?)\s*$/);
        if (!m) return;
        var val = m[2].replace(/^['"]|['"]$/g, '');
        if (process.env[m[1]] === undefined) process.env[m[1]] = val;
      });
      console.log('Loaded ' + p);
    } catch (e) { console.warn('.env load failed (' + p + '):', e.message); }
  });
})();

var PROJECT_ID = 'pokerhq-a67e4';
var COLL = 'briefings-bob';
var FOOTBALL_DATA = 'https://api.football-data.org/v4';
var ESPN_NBA = 'https://site.api.espn.com/apis';
var ESPN_TENNIS = 'https://site.api.espn.com/apis/site/v2/sports/tennis';
var SPORTS_RUN_STARTED = Date.now();
var _sportsDb = null;
var FOOTBALL_DATA_TOKEN = process.env.FOOTBALL_DATA_TOKEN || '';
var FOLLOW_TEAMS = (process.env.SPORTS_FOLLOW_TEAMS || '')
  .split(',')
  .map(function (s) { return s.trim().toLowerCase(); })
  .filter(Boolean);
var NBA_FOLLOW_TEAMS = (process.env.NBA_FOLLOW_TEAMS || 'Lakers,Warriors,Knicks,Spurs,Mavericks')
  .split(',')
  .map(function (s) { return s.trim(); })
  .filter(Boolean);
var NBA_FOLLOW_PLAYERS = (process.env.NBA_FOLLOW_PLAYERS || '')
  .split(',')
  .map(function (s) { return s.trim(); })
  .filter(Boolean);
// Tennis players followed across EVERY tournament (250s, 125s, qualifying),
// not just the tiers. Filipino players carry a flag.
var TENNIS_FOLLOW_PLAYERS = (process.env.TENNIS_FOLLOW_PLAYERS || 'Alexandra Eala')
  .split(',')
  .map(function (s) { return s.trim(); })
  .filter(Boolean);
var TENNIS_FILIPINO = ['Alexandra Eala'];
var ARGV = process.argv.slice(2);
var DRY_RUN = ARGV.indexOf('--dry-run') !== -1;
var MODULE_ARG = argValue('--module') || process.env.SPORTS_MODULE || 'all';
var SELECTED_MODULES = MODULE_ARG.split(',')
  .map(function (s) { return s.trim().toLowerCase(); })
  .filter(Boolean);
if (!SELECTED_MODULES.length) SELECTED_MODULES = ['all'];

function argValue(name) {
  var idx = ARGV.indexOf(name);
  if (idx >= 0 && ARGV[idx + 1] && ARGV[idx + 1].indexOf('--') !== 0) return ARGV[idx + 1];
  var prefix = name + '=';
  var hit = ARGV.find(function (a) { return a.indexOf(prefix) === 0; });
  return hit ? hit.slice(prefix.length) : '';
}

function wantsModule(name) {
  if (name === 'worldcup') return wantsWorldCup();
  return SELECTED_MODULES.indexOf('all') >= 0 || SELECTED_MODULES.indexOf(name) >= 0;
}
// The 2026 World Cup ended on 19 Jul; from 18 Nov 2026 it is no longer carried
// in each day's doc (85 KB of 544, downloaded on every Sports open). Its final
// archive is in every sports-<day> doc up to sports-2026-11-18, which are never
// deleted. Only an explicit --module worldcup run fetches it now, never "all".
function wantsWorldCup() {
  return SELECTED_MODULES.indexOf('worldcup') >= 0;
}

function phtDateKey() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(new Date());
}

function phtToday() {
  return new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Manila' }));
}

function num(v) {
  // Treat null/undefined/'' as "no value" so an UNPLAYED match (football-data
  // sends score.fullTime = {home:null, away:null}) stores null, not 0. Otherwise
  // Number(null) === 0 rendered every scheduled/TIMED match as a fake "0-0".
  // A real played 0-0 still passes through as 0 (Number(0) === 0).
  if (v === null || v === undefined || v === '') return null;
  var n = Number(v);
  return isNaN(n) ? null : n;
}

async function footballData(path) {
  if (!FOOTBALL_DATA_TOKEN) throw new Error('Missing FOOTBALL_DATA_TOKEN.');
  var url = FOOTBALL_DATA + path;
  var res = await fetchRetry(url, {
    headers: { 'X-Auth-Token': FOOTBALL_DATA_TOKEN, 'accept': 'application/json' }
  }, 'football-data ' + path);
  if (!res.ok) {
    throw new Error('football-data ' + res.status + ': ' + (await res.text()).slice(0, 300));
  }
  return res.json();
}

async function espnNba(path) {
  var url = ESPN_NBA + path;
  var res = await fetchRetry(url, {
    headers: { 'accept': 'application/json', 'user-agent': 'BobDailyBriefing/1.0' }
  }, 'ESPN NBA ' + path);
  if (!res.ok) {
    throw new Error('ESPN NBA ' + res.status + ': ' + (await res.text()).slice(0, 300));
  }
  return res.json();
}

function dateKeyUtc(date) {
  return date.toISOString().slice(0, 10).replace(/-/g, '');
}

function shiftedDate(date, days) {
  var d = new Date(date.getTime());
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}

// ESPN's team-sport scoreboards stopped taking a date range on 16 Sep 2026:
// every dates=YYYYMMDD-YYYYMMDD, past or future, answers 400 "Failed to get
// events endpoint." (NBA, WNBA and NFL alike; tennis ranges still work). A day,
// a month (YYYYMM) or a year still answers. So the NBA window is read one
// calendar month at a time, each well under the 1000 limit (a limit above 1000
// returns only 25 events), then trimmed back to the window.
function monthKeysBetween(start, end) {
  var keys = [];
  var d = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1));
  while (d.getTime() <= end.getTime()) {
    keys.push(d.toISOString().slice(0, 7).replace('-', ''));
    d.setUTCMonth(d.getUTCMonth() + 1);
  }
  return keys;
}

// The month pages' events inside [start, end] (end day included), once each.
// ESPN's months run on US Eastern time, so a late game on the last evening of a
// month can sit in either page; the id keeps it single.
function mergeNbaEventPages(pages, start, end) {
  var from = Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate());
  var to = Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate()) + 86400000;
  var seen = {};
  var out = [];
  (pages || []).forEach(function (page) {
    ((page && page.events) || []).forEach(function (event) {
      var at = Date.parse(event && event.date);
      if (!event || !event.id || seen[event.id] || !isFinite(at) || at < from || at >= to) return;
      seen[event.id] = true;
      out.push(event);
    });
  });
  return out;
}

async function fetchNbaEvents(start, end) {
  var pages = await Promise.all(monthKeysBetween(start, end).map(function (month) {
    return espnNba('/site/v2/sports/basketball/nba/scoreboard?dates=' + month + '&limit=1000').then(function (page) {
      if (((page && page.events) || []).length >= 1000) console.warn('NBA: ' + month + ' hit the 1000-event limit; some games may be missing.');
      return page;
    });
  }));
  return mergeNbaEventPages(pages, start, end);
}

function nbaSeasonYear(date) {
  // ESPN labels a season by its ending year. The next season begins appearing
  // in its feed around September, so July/August still belongs to the prior one.
  return date.getUTCMonth() >= 8 ? date.getUTCFullYear() + 1 : date.getUTCFullYear();
}

function nbaCompetitor(comp, homeAway) {
  return ((comp && comp.competitors) || []).find(function (c) {
    return c.homeAway === homeAway;
  }) || {};
}

function nbaStatus(event) {
  var state = (((event || {}).status || {}).type || {}).state || '';
  if (state === 'post') return 'FINISHED';
  if (state === 'in') return 'LIVE';
  return 'SCHEDULED';
}

function nbaTeamName(competitor) {
  var team = (competitor && competitor.team) || {};
  return team.displayName || [team.location, team.name].filter(Boolean).join(' ') || team.shortDisplayName || 'TBD';
}

function nbaPlayoffRound(headline) {
  var label = String(headline || '').replace(/\s*-\s*Game\s+\d+.*$/i, '').trim();
  var conference = /^East\b/i.test(label) ? 'East' : (/^West\b/i.test(label) ? 'West' : 'League');
  if (/1st Round/i.test(label)) return { key: conference.toLowerCase() + '-first', label: label, conference: conference, order: conference === 'East' ? 10 : 11 };
  if (/Semifinals/i.test(label)) return { key: conference.toLowerCase() + '-semifinals', label: label, conference: conference, order: conference === 'East' ? 20 : 21 };
  if (/\bFinals\b/i.test(label) && conference !== 'League') return { key: conference.toLowerCase() + '-finals', label: label, conference: conference, order: conference === 'East' ? 30 : 31 };
  if (/NBA Finals/i.test(label)) return { key: 'nba-finals', label: 'NBA Finals', conference: 'League', order: 40 };
  return null;
}

// Bookmaker odds ride on ESPN's scoreboard (DraftKings). American odds turn
// into implied chances; dividing by their sum removes the bookmaker's margin.
function americanToProb(odds) {
  var n = Number(String(odds == null ? '' : odds).replace('+', ''));
  if (!isFinite(n) || n === 0 || Math.abs(n) < 100) return null;
  return n < 0 ? -n / (-n + 100) : 100 / (n + 100);
}
function noVig(home, away) {
  var h = americanToProb(home), a = americanToProb(away);
  return h && a ? Math.round(h / (h + a) * 1000) / 1000 : null;
}
function nbaMarket(comp) {
  var o = ((comp && comp.odds) || [])[0];
  if (!o) return null;
  var ml = o.moneyline || {}, side = function (k, when) { return ml[k] && ml[k][when] && ml[k][when].odds || null; };
  var market = {
    provider: (o.provider && (o.provider.displayName || o.provider.name)) || '',
    details: o.details || '',
    spreadHome: o.spread == null || !isFinite(Number(o.spread)) ? null : Number(o.spread),
    total: o.overUnder == null || !isFinite(Number(o.overUnder)) ? null : Number(o.overUnder),
    mlHome: side('home', 'close'), mlAway: side('away', 'close'),
    pHome: noVig(side('home', 'close'), side('away', 'close')),
    pHomeOpen: noVig(side('home', 'open'), side('away', 'open')),
    observedAt:new Date().toISOString()
  };
  return market.pHome == null && market.spreadHome == null ? null : market;
}

function normNbaGame(event) {
  var comp = ((event && event.competitions) || [])[0] || {};
  var home = nbaCompetitor(comp, 'home');
  var away = nbaCompetitor(comp, 'away');
  var status = nbaStatus(event);
  var hasScore = status === 'FINISHED' || status === 'LIVE';
  var season = (event && event.season) || {};
  var notes = Array.isArray(comp.notes) ? comp.notes : (comp.notes ? [comp.notes] : []);
  var headline = ((notes[0] || {}).headline) || '';
  var round = nbaPlayoffRound(headline);
  var series = comp.series || null;
  var seriesCompetitors = series && series.competitors || [];
  var homeTeamId = String(((home || {}).team || {}).id || home.id || '');
  var awayTeamId = String(((away || {}).team || {}).id || away.id || '');
  function seriesWins(teamId) {
    var row = seriesCompetitors.find(function (item) { return String(item.id || '') === teamId; });
    return row && row.wins != null ? Number(row.wins) : null;
  }
  return {
    id: String((event && event.id) || comp.id || ''),
    utcDate: (event && event.date) || comp.date || '',
    status: status,
    stage: season.slug || ((comp.type || {}).abbreviation || ''),
    group: '',
    home: nbaTeamName(home),
    away: nbaTeamName(away),
    venue: ((comp.venue || {}).fullName) || '',
    market: nbaMarket(comp),
    score: {
      home: hasScore ? num(home.score) : null,
      away: hasScore ? num(away.score) : null
    },
    round: round ? round.key : '',
    roundLabel: round ? round.label : '',
    roundOrder: round ? round.order : null,
    conference: round ? round.conference : '',
    series: series ? {
      summary: series.summary || '',
      completed: Boolean(series.completed),
      homeWins: seriesWins(homeTeamId),
      awayWins: seriesWins(awayTeamId)
    } : null
  };
}

function statValue(entry, name, fallback) {
  var row = ((entry && entry.stats) || []).find(function (s) { return s.name === name; });
  if (!row || row.value == null || isNaN(Number(row.value))) return fallback;
  return Number(row.value);
}

function normNbaStandings(json) {
  var out = [];
  ((json && json.children) || []).forEach(function (conference) {
    var conferenceName = conference.abbreviation || conference.name || '';
    ((((conference || {}).standings || {}).entries) || []).forEach(function (entry) {
      var team = entry.team || {};
      out.push({
        conference: conferenceName,
        position: statValue(entry, 'playoffSeed', null),
        team: team.displayName || [team.location, team.name].filter(Boolean).join(' ') || team.shortDisplayName || 'TBD',
        abbreviation: team.abbreviation || '',
        wins: statValue(entry, 'wins', 0),
        losses: statValue(entry, 'losses', 0),
        pct: round2(statValue(entry, 'winPercent', 0)),
        streak: (((entry.stats || []).find(function (s) { return s.name === 'streak'; }) || {}).displayValue) || '',
        lastTen: (((entry.stats || []).find(function (s) { return s.name === 'Last Ten Games'; }) || {}).displayValue) || '',
        differential: round2(statValue(entry, 'differential', 0))
      });
    });
  });
  return out.sort(function (a, b) {
    return String(a.conference).localeCompare(String(b.conference)) || (a.position || 99) - (b.position || 99);
  });
}

function nbaGameResult(match, team) {
  if (!match || match.status !== 'FINISHED' || !match.score || match.score.home == null || match.score.away == null) return '';
  var own = match.home === team ? match.score.home : match.score.away;
  var opp = match.home === team ? match.score.away : match.score.home;
  return own > opp ? 'W' : 'L';
}

function nbaPointDiff(match, team) {
  if (!match || !match.score || match.score.home == null || match.score.away == null) return 0;
  return match.home === team ? match.score.home - match.score.away : match.score.away - match.score.home;
}

var NBA_MIN_LABEL_GAMES = 3;

function buildNbaMomentum(matches, standings) {
  var byTeam = {};
  (matches || []).filter(function (m) { return m.status === 'FINISHED'; }).forEach(function (m) {
    [m.home, m.away].forEach(function (team) {
      if (!team || team === 'TBD') return;
      if (!byTeam[team]) byTeam[team] = [];
      byTeam[team].push(m);
    });
  });
  var standingByTeam = {};
  (standings || []).forEach(function (s) { standingByTeam[s.team] = s; });
  return Object.keys(byTeam).map(function (team) {
    var games = byTeam[team].slice().sort(function (a, b) { return String(a.utcDate).localeCompare(String(b.utcDate)); }).slice(-5);
    var form = games.map(function (m) { return nbaGameResult(m, team); });
    var wins = form.filter(function (r) { return r === 'W'; }).length;
    var diff = games.reduce(function (sum, m) { return sum + nbaPointDiff(m, team); }, 0);
    var averageDiff = games.length ? diff / games.length : 0;
    var standing = standingByTeam[team] || {};
    var seasonPct = standing.pct == null ? 0.5 : standing.pct;
    var score = Math.round(clamp((wins / Math.max(1, games.length)) * 65 + clamp(50 + averageDiff * 2.5, 0, 100) * 0.25 + seasonPct * 100 * 0.10, 0, 100));
    // One or two games cannot carry RISING/FADING (a 1-0 opener read 85,
    // RISING). The score stays for projections, which apply their own 3-game rule.
    var early = games.length < NBA_MIN_LABEL_GAMES;
    var label = early ? 'EARLY' : (score >= 72 ? 'RISING' : (score >= 58 ? 'WATCH' : (score <= 38 ? 'FADING' : 'STEADY')));
    return {
      team: team,
      score: score,
      label: label,
      recentForm: form.join(''),
      recentGames: games.length,
      recentWins: wins,
      averagePointDiff: round2(averageDiff),
      seasonPct: round2(seasonPct),
      note: early
        ? 'Only ' + games.length + (games.length === 1 ? ' game' : ' games') + ' played; the label waits for ' + NBA_MIN_LABEL_GAMES + '.'
        : (label === 'RISING'
          ? 'Recent wins and point differential are both trending positively.'
          : (label === 'FADING'
            ? 'Recent results and scoring margin are below the league momentum line.'
            : 'Recent form is mixed and needs another result for confirmation.'))
    };
  }).sort(function (a, b) {
    return (a.label === 'EARLY') - (b.label === 'EARLY') || b.score - a.score || b.averagePointDiff - a.averagePointDiff;
  });
}

function nbaRestDays(previousDate, gameDate) {
  if (!previousDate || !gameDate) return null;
  var gapHours = (new Date(gameDate).getTime() - new Date(previousDate).getTime()) / 3600000;
  if (!isFinite(gapHours) || gapHours <= 0) return null;
  return Math.max(0, Math.round(gapHours / 24) - 1);
}

function addNbaRestSignals(matches) {
  var ordered = (matches || []).slice().sort(function (a, b) {
    return String(a.utcDate).localeCompare(String(b.utcDate));
  });
  var previousByTeam = {};
  return ordered.map(function (match) {
    var copy = Object.assign({}, match);
    copy.rest = {};
    [['home', match.home], ['away', match.away]].forEach(function (pair) {
      var side = pair[0];
      var team = pair[1];
      var previous = previousByTeam[team] || null;
      var days = nbaRestDays(previous && previous.utcDate, match.utcDate);
      copy.rest[side] = {
        days: days,
        backToBack: days === 0,
        previousGame: previous ? previous.utcDate : ''
      };
      previousByTeam[team] = match;
    });
    return copy;
  });
}

// Collapse whitespace and trim, for provider free text.
function cleanText(value) {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

function normNbaInjuries(json) {
  var out = [];
  ((json && json.injuries) || []).forEach(function (teamRow) {
    var team = teamRow.displayName || teamRow.name || '';
    (teamRow.injuries || []).forEach(function (row) {
      var athlete = row.athlete || {};
      out.push({
        team: team,
        player: athlete.displayName || athlete.fullName || '',
        status: row.status || 'Unknown',
        date: row.date || '',
        note: cleanText(row.shortComment || row.longComment || '').slice(0, 240)
      });
    });
  });
  return out.filter(function (row) { return row.team && row.player; }).sort(function (a, b) {
    return String(b.date).localeCompare(String(a.date));
  });
}

function normNbaPlayerWatch(events, followedPlayers) {
  followedPlayers = followedPlayers || [];
  var followedKeys = followedPlayers.map(teamKey);
  var seen = {};
  var out = [];
  (events || []).slice().sort(function (a, b) {
    return String(b.date || '').localeCompare(String(a.date || ''));
  }).forEach(function (event) {
    if (nbaStatus(event) !== 'FINISHED') return;
    var comp = ((event && event.competitions) || [])[0] || {};
    (comp.competitors || []).forEach(function (competitor) {
      var leaders = competitor.leaders || [];
      var category = leaders.find(function (row) { return row.name === 'rating'; }) ||
        leaders.find(function (row) { return row.name === 'points'; });
      var leader = category && (category.leaders || [])[0];
      var athlete = leader && leader.athlete || {};
      var player = athlete.displayName || athlete.fullName || '';
      if (!player || seen[player]) return;
      seen[player] = true;
      out.push({
        player: player,
        team: nbaTeamName(competitor),
        line: leader.displayValue || (leader.value == null ? '' : String(leader.value)),
        category: category.displayName || category.name || 'Game leader',
        date: event.date || comp.date || '',
        pinned: followedKeys.indexOf(teamKey(player)) >= 0
      });
    });
  });
  followedPlayers.forEach(function (player) {
    if (seen[player] || out.some(function (row) { return teamKey(row.player) === teamKey(player); })) return;
    out.push({
      player: player,
      team: '',
      line: 'No recent game-leader line in the current window.',
      category: 'Pinned player',
      date: '',
      pinned: true
    });
  });
  return out.sort(function (a, b) {
    return Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || String(b.date).localeCompare(String(a.date));
  }).slice(0, 16);
}

// League leaders from ESPN's site v3 leaders feed (top five per category).
// PER and 3P% are left out: ESPN's PER list is not minimum-qualified (a two-way
// player led 2025-26) and its 3P% values arrive rounded to 0.4/0.5.
var NBA_LEADER_CATEGORIES = [
  { key: 'pointsPerGame', label: 'Points', unit: 'PPG' },
  { key: 'reboundsPerGame', label: 'Rebounds', unit: 'RPG' },
  { key: 'assistsPerGame', label: 'Assists', unit: 'APG' },
  { key: '3PointsMadePerGame', label: '3-pointers made', unit: '3PM' },
  { key: 'stealsPerGame', label: 'Steals', unit: 'SPG' },
  { key: 'blocksPerGame', label: 'Blocks', unit: 'BPG' },
  { key: 'fieldGoalPercentage', label: 'Field goal %', unit: 'FG%', pct: true },
  { key: 'FreeThrowPct', label: 'Free throw %', unit: 'FT%', pct: true }
];

function nbaLeaderTeam(team) {
  return team && team.abbreviation ? { abbr: team.abbreviation, name: team.displayName || team.abbreviation } : null;
}

// ESPN ignores the season asked for until that season has stats: before opening
// night season=2027 answers with 2025-26. The label comes from requestedSeason
// (what ESPN says it sent), and `final` is true once that season's regular
// season has ended. `teams` are the player's teams that season; `now` is his
// current team when it differs (offseason trades).
function normNbaLeaders(json, nowIso) {
  var season = (json && json.requestedSeason) || {};
  var type = season.type || {};
  var byKey = {};
  (((json && json.leaders) || {}).categories || []).forEach(function (c) { if (c && c.name) byKey[c.name] = c; });
  var categories = NBA_LEADER_CATEGORIES.map(function (def) {
    var rows = ((byKey[def.key] || {}).leaders || []).slice(0, 5).map(function (row, i) {
      var athlete = row.athlete || {};
      var value = Number(row.value);
      var teams = (row.teams || []).map(nbaLeaderTeam).filter(Boolean);
      var now = nbaLeaderTeam(row.team);
      if (!teams.length && now) teams = [now];
      var moved = now && !teams.some(function (t) { return t.abbr === now.abbr; });
      return {
        rank: i + 1,
        player: athlete.displayName || athlete.fullName || '',
        short: athlete.shortName || '',
        position: (athlete.position && athlete.position.abbreviation) || '',
        teams: teams,
        now: moved ? now : null,
        value: isFinite(value) ? Math.round(value * 10) / 10 : null
      };
    }).filter(function (row) { return row.player && row.value != null; });
    return rows.length ? { key: def.key, label: def.label, unit: def.unit, pct: Boolean(def.pct), leaders: rows } : null;
  }).filter(Boolean);
  var end = Date.parse(type.endDate || '');
  var now = Date.parse(nowIso || new Date().toISOString());
  return {
    season: season.displayName || '',
    seasonYear: season.year || null,
    seasonType: type.name || '',
    final: isFinite(end) && isFinite(now) ? now > end : false,
    categories: categories,
    checkedAt: nowIso || new Date().toISOString()
  };
}

function buildNbaBracket(matches) {
  var bySeries = {};
  (matches || []).filter(function (match) { return match.round; }).forEach(function (match) {
    var teams = [match.home, match.away].sort();
    var key = match.round + '|' + teams.join('|');
    if (!bySeries[key] || String(match.utcDate) > String(bySeries[key].utcDate)) bySeries[key] = match;
  });
  var byRound = {};
  Object.keys(bySeries).forEach(function (key) {
    var match = bySeries[key];
    if (!byRound[match.round]) {
      byRound[match.round] = {
        key: match.round,
        label: match.roundLabel || match.round,
        conference: match.conference || '',
        order: match.roundOrder == null ? 99 : match.roundOrder,
        series: []
      };
    }
    byRound[match.round].series.push({
      home: match.home,
      away: match.away,
      homeWins: match.series && match.series.homeWins,
      awayWins: match.series && match.series.awayWins,
      summary: match.series && match.series.summary || '',
      completed: Boolean(match.series && match.series.completed),
      lastGame: match.utcDate
    });
  });
  var rounds = Object.keys(byRound).map(function (key) { return byRound[key]; }).sort(function (a, b) { return a.order - b.order; });
  return { active: rounds.length > 0, rounds: rounds };
}

function buildTeamProfiles(kind, standings, momentum, matches, injuries) {
  var standingByTeam = {};
  var momentumByTeam = {};
  (standings || []).forEach(function (row) { standingByTeam[row.team] = row; });
  (momentum || []).forEach(function (row) { momentumByTeam[row.team] = row; });
  var teams = Object.keys(standingByTeam);
  Object.keys(momentumByTeam).forEach(function (team) { if (teams.indexOf(team) < 0) teams.push(team); });
  return teams.map(function (team) {
    var teamMatches = (matches || []).filter(function (match) { return match.home === team || match.away === team; });
    var next = teamMatches.filter(function (match) { return match.status !== 'FINISHED'; }).sort(function (a, b) {
      return String(a.utcDate).localeCompare(String(b.utcDate));
    })[0] || null;
    var latest = teamMatches.filter(function (match) { return match.status === 'FINISHED'; }).sort(function (a, b) {
      return String(b.utcDate).localeCompare(String(a.utcDate));
    })[0] || null;
    var standing = standingByTeam[team] || {};
    var form = momentumByTeam[team] || {};
    var teamInjuries = (injuries || []).filter(function (row) { return row.team === team; });
    return {
      team: team,
      kind: kind,
      conference: standing.conference || '',
      position: standing.position == null ? null : standing.position,
      wins: standing.wins == null ? (standing.w || 0) : standing.wins,
      losses: standing.losses == null ? (standing.l || 0) : standing.losses,
      points: standing.points == null ? null : standing.points,
      pct: standing.pct == null ? null : standing.pct,
      streak: standing.streak || '',
      momentumScore: form.score == null ? null : form.score,
      momentumLabel: form.label || '',
      recentForm: form.recentForm || '',
      // Both forward lanes are basketball now, so the margin is always points.
      // A standings team with no finished game in the window has no momentum row
      // at all, and Firestore rejects the whole document over one undefined.
      margin: form.averagePointDiff == null ? null : form.averagePointDiff,
      next: next,
      latest: latest,
      availabilityCount: teamInjuries.length,
      availability: teamInjuries.slice(0, 5)
    };
  }).sort(function (a, b) {
    return String(a.conference).localeCompare(String(b.conference)) || (a.position || 99) - (b.position || 99) || String(a.team).localeCompare(String(b.team));
  });
}

function buildModuleChanges(kind, current, previous) {
  current = current || {};
  previous = previous || null;
  var result = {
    since: previous && (previous.lastSuccessfulAt || previous.generatedAt) || '',
    generatedAt: current.lastSuccessfulAt || current.generatedAt || new Date().toISOString(),
    items: []
  };
  if (!previous) return result;

  var previousMatches = {};
  (previous.matches || []).forEach(function (match) { if (match && match.id) previousMatches[match.id] = match; });
  (current.recent || []).forEach(function (match) {
    var before = match && match.id ? previousMatches[match.id] : null;
    if (!match || !match.id || (before && before.status === 'FINISHED')) return;
    result.items.push({
      type: 'result', importance: 'high', at: match.utcDate || '',
      title: (match.home || 'TBD') + ' ' + match.score.home + '-' + match.score.away + ' ' + (match.away || 'TBD'),
      detail: 'New final result' + (match.stage ? ' / ' + match.stage : '')
    });
  });
  (current.upcoming || []).forEach(function (match) {
    if (!match || !match.id || previousMatches[match.id]) return;
    result.items.push({
      type: 'fixture', importance: 'medium', at: match.utcDate || '',
      title: (match.home || 'TBD') + ' vs ' + (match.away || 'TBD'),
      detail: 'New fixture' + (match.venue ? ' / ' + match.venue : '')
    });
  });

  var previousStandings = {};
  (previous.standings || []).forEach(function (row) { if (row && row.team) previousStandings[row.team] = row; });
  (current.standings || []).forEach(function (row) {
    var before = previousStandings[row.team];
    if (!before) return;
    var positionChanged = row.position != null && before.position != null && row.position !== before.position;
    var recordChanged = row.wins !== before.wins || row.losses !== before.losses || row.points !== before.points;
    if (!positionChanged && !recordChanged) return;
    var detail = [];
    if (positionChanged) detail.push('#' + before.position + ' to #' + row.position);
    if (recordChanged) detail.push(row.wins + '-' + row.losses);
    result.items.push({
      type: 'standing', importance: positionChanged ? 'high' : 'medium', team: row.team,
      title: row.team + (positionChanged ? (row.position < before.position ? ' moved up' : ' moved down') : ' record updated'),
      detail: detail.join(' / ')
    });
  });

  var previousMomentum = {};
  (previous.momentum || []).forEach(function (row) { if (row && row.team) previousMomentum[row.team] = row; });
  (current.momentum || []).forEach(function (row) {
    var before = previousMomentum[row.team];
    if (!before) return;
    var delta = Number(row.score || 0) - Number(before.score || 0);
    if (row.label === before.label && Math.abs(delta) < 8) return;
    result.items.push({
      type: 'momentum', importance: Math.abs(delta) >= 15 ? 'high' : 'medium', team: row.team,
      title: row.team + ' is ' + String(row.label || 'steady').toLowerCase(),
      detail: 'Momentum ' + (delta > 0 ? '+' : '') + delta + ' / form ' + (row.recentForm || '-')
    });
  });

  if (kind === 'nba') {
    var previousAvailability = {};
    (previous.injuries || []).forEach(function (row) {
      if (row && row.player) previousAvailability[teamKey(row.team) + '|' + teamKey(row.player)] = row;
    });
    (current.injuries || []).forEach(function (row) {
      var before = previousAvailability[teamKey(row.team) + '|' + teamKey(row.player)];
      if (before && before.status === row.status && before.note === row.note) return;
      result.items.push({
        type: 'availability', importance: 'medium', team: row.team,
        title: row.player + ' / ' + (row.status || 'Update'),
        detail: row.team + (row.note ? ' / ' + row.note : '')
      });
    });
  }

  var priority = { result: 0, fixture: 1, standing: 2, momentum: 3, availability: 4 };
  result.items.sort(function (a, b) {
    var aPriority = priority[a.type] == null ? 9 : priority[a.type];
    var bPriority = priority[b.type] == null ? 9 : priority[b.type];
    return aPriority - bPriority || String(b.at || '').localeCompare(String(a.at || ''));
  });
  var limits = { result: 4, fixture: 6, standing: 3, momentum: 3, availability: 4 };
  var counts = {};
  result.items = result.items.filter(function (item) {
    counts[item.type] = (counts[item.type] || 0) + 1;
    return counts[item.type] <= (limits[item.type] || 2);
  }).slice(0, 12);
  if (!result.items.length && previous.changes && (previous.changes.items || []).length) {
    var previousChangeDay = phtDateKeyFor(previous.changes.generatedAt || previous.lastSuccessfulAt);
    var currentChangeDay = phtDateKeyFor(result.generatedAt);
    if (previousChangeDay && previousChangeDay === currentChangeDay) {
      result.since = previous.changes.since || result.since;
      result.generatedAt = previous.changes.generatedAt || result.generatedAt;
      result.items = (previous.changes.items || []).filter(function (item) {
        counts[item.type] = (counts[item.type] || 0) + 1;
        return counts[item.type] <= (limits[item.type] || 2);
      }).slice(0, 12);
    }
  }
  return result;
}

function phtDateKeyFor(value) {
  if (!value || isNaN(new Date(value).getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(new Date(value));
}

function teamName(t) {
  return (t && (t.shortName || t.name || t.tla)) || 'TBD';
}

function normMatch(m) {
  var score = m.score && m.score.fullTime ? m.score.fullTime : {};
  return {
    id: String(m.id || ''),
    utcDate: m.utcDate || '',
    status: m.status || 'SCHEDULED',
    stage: m.stage || '',
    group: m.group || '',
    home: teamName(m.homeTeam),
    away: teamName(m.awayTeam),
    venue: m.venue || '',
    score: {
      home: num(score.home),
      away: num(score.away)
    }
  };
}

function normStanding(row) {
  return {
    group: row.group || '',
    position: row.position || null,
    team: teamName(row.team),
    playedGames: row.playedGames || 0,
    won: row.won || 0,
    draw: row.draw || 0,
    lost: row.lost || 0,
    points: row.points || 0,
    goalsFor: row.goalsFor || 0,
    goalsAgainst: row.goalsAgainst || 0,
    goalDifference: row.goalDifference || 0
  };
}

function normScorer(row) {
  return {
    player: row.player && row.player.name ? row.player.name : '',
    team: teamName(row.team),
    goals: row.goals || 0,
    assists: row.assists == null ? null : row.assists,
    penalties: row.penalties == null ? null : row.penalties
  };
}

function followedMatch(m) {
  if (!FOLLOW_TEAMS.length) return false;
  var h = String(m.home || '').toLowerCase();
  var a = String(m.away || '').toLowerCase();
  return FOLLOW_TEAMS.some(function (needle) {
    return h.indexOf(needle) !== -1 || a.indexOf(needle) !== -1;
  });
}

function matchTeams(m) {
  return [m.home, m.away].filter(function (t) { return t && t !== 'TBD'; });
}

function matchPoints(m, team) {
  if (!m.score || m.score.home == null || m.score.away == null) return 0;
  var isHome = m.home === team;
  var gf = isHome ? m.score.home : m.score.away;
  var ga = isHome ? m.score.away : m.score.home;
  if (gf > ga) return 3;
  if (gf === ga) return 1;
  return 0;
}

function matchGoalDiff(m, team) {
  if (!m.score || m.score.home == null || m.score.away == null) return 0;
  return m.home === team ? m.score.home - m.score.away : m.score.away - m.score.home;
}

function matchGoalsFor(m, team) {
  if (!m.score || m.score.home == null || m.score.away == null) return 0;
  return m.home === team ? m.score.home : m.score.away;
}

function matchGoalsAgainst(m, team) {
  if (!m.score || m.score.home == null || m.score.away == null) return 0;
  return m.home === team ? m.score.away : m.score.home;
}

function pct(n, d) {
  return d ? Math.round((n / d) * 100) : 0;
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(hi, n));
}

function teamKey(s) {
  return String(s || '').toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function ageYears(dob, asOf) {
  if (!dob) return null;
  var d = new Date(dob);
  if (isNaN(d.getTime())) return null;
  return (asOf.getTime() - d.getTime()) / 31557600000;
}

function buildSquadProfiles(teams, asOf) {
  asOf = asOf || new Date();
  return (teams || []).map(function (team) {
    var squad = team.squad || [];
    var positions = { Goalkeeper: 0, Defence: 0, Midfield: 0, Offence: 0, Other: 0 };
    var ages = [];
    squad.forEach(function (p) {
      var pos = p.position && positions[p.position] != null ? p.position : 'Other';
      positions[pos]++;
      var age = ageYears(p.dateOfBirth, asOf);
      if (age != null) ages.push(age);
    });
    var n = squad.length || 0;
    var avgAge = ages.length ? ages.reduce(function (a, b) { return a + b; }, 0) / ages.length : null;
    var prime = ages.filter(function (a) { return a >= 24 && a <= 30; }).length;
    var young = ages.filter(function (a) { return a < 23; }).length;
    var veteran = ages.filter(function (a) { return a >= 32; }).length;
    var depthScore = clamp((n / 26) * 100, 0, 100);
    var balanceScore = (
      clamp((positions.Goalkeeper / 2) * 100, 0, 100) +
      clamp((positions.Defence / 6) * 100, 0, 100) +
      clamp((positions.Midfield / 6) * 100, 0, 100) +
      clamp((positions.Offence / 4) * 100, 0, 100)
    ) / 4;
    var primeScore = n ? (prime / n) * 100 : 0;
    var ageScore = avgAge == null ? 50 : clamp(100 - Math.abs(avgAge - 27.5) * 9, 35, 100);
    var volatilityPenalty = n ? ((young / n) * 10 + (veteran / n) * 8) : 0;
    var score = Math.round(depthScore * 0.20 + balanceScore * 0.25 + primeScore * 0.25 + ageScore * 0.30 - volatilityPenalty);
    score = clamp(score, 0, 100);
    var label = score >= 72 ? 'DEEP' : (score >= 60 ? 'BALANCED' : (score >= 48 ? 'THIN SPOTS' : 'UNPROVEN'));
    return {
      team: teamName(team),
      score: score,
      label: label,
      squadSize: n,
      avgAge: avgAge == null ? null : round2(avgAge),
      primeShare: n ? round2(prime / n) : null,
      youngShare: n ? round2(young / n) : null,
      veteranShare: n ? round2(veteran / n) : null,
      positions: positions,
      note: label === 'DEEP'
        ? 'Deep, balanced squad profile with a strong prime-age core.'
        : (label === 'BALANCED'
          ? 'Squad profile is balanced enough to support the form read.'
          : 'Squad profile has thinner age or position balance, so form needs confirmation.')
    };
  }).sort(function (a, b) {
    return b.score - a.score || b.squadSize - a.squadSize;
  });
}

function buildTeamMomentum(matches, standings) {
  var finished = matches.filter(function (m) {
    return String(m.status || '').toUpperCase() === 'FINISHED'
      && m.score && m.score.home != null && m.score.away != null;
  });
  var standingByTeam = {};
  (standings || []).forEach(function (s) {
    standingByTeam[s.team] = s;
  });

  var opponents = {};
  finished.forEach(function (m) {
    matchTeams(m).forEach(function (team) {
      var opp = m.home === team ? m.away : m.home;
      if (!opponents[team]) opponents[team] = [];
      opponents[team].push(opp);
    });
  });

  var teams = {};
  finished.forEach(function (m) {
    matchTeams(m).forEach(function (team) {
      if (!teams[team]) teams[team] = [];
      teams[team].push(m);
    });
  });

  function opponentQuality(team) {
    var opps = opponents[team] || [];
    if (!opps.length) return 0;
    var avg = opps.reduce(function (sum, opp) {
      var s = standingByTeam[opp];
      return sum + (s && s.playedGames ? (s.points / s.playedGames) : 1);
    }, 0) / opps.length;
    return round2(avg);
  }

  return Object.keys(teams).map(function (team) {
    var all = teams[team].slice().sort(function (a, b) {
      return String(a.utcDate).localeCompare(String(b.utcDate));
    });
    var recent = all.slice(-5);
    var last3 = all.slice(-3);
    var played = all.length;
    var points = all.reduce(function (sum, m) { return sum + matchPoints(m, team); }, 0);
    var recentPoints = recent.reduce(function (sum, m) { return sum + matchPoints(m, team); }, 0);
    var recentMax = recent.length * 3;
    var gf = all.reduce(function (sum, m) { return sum + matchGoalsFor(m, team); }, 0);
    var ga = all.reduce(function (sum, m) { return sum + matchGoalsAgainst(m, team); }, 0);
    var gd = gf - ga;
    var gdTrend = last3.reduce(function (sum, m) { return sum + matchGoalDiff(m, team); }, 0);
    var cleanSheets = all.filter(function (m) { return matchGoalsAgainst(m, team) === 0; }).length;
    var oppQ = opponentQuality(team);
    var attackRate = played ? gf / played : 0;
    var defenseRate = played ? ga / played : 0;
    var formScore = recentMax ? pct(recentPoints, recentMax) : 0;
    var gdScore = clamp(50 + gdTrend * 10, 0, 100);
    var attackScore = clamp(attackRate * 32, 0, 100);
    var defenseScore = clamp(100 - defenseRate * 34, 0, 100);
    var oppScore = clamp(oppQ * 34, 0, 100);
    var score = Math.round(formScore * 0.34 + gdScore * 0.22 + attackScore * 0.18 + defenseScore * 0.16 + oppScore * 0.10);
    var label = score >= 72 ? 'RISING' : (score >= 58 ? 'WATCH' : (score <= 38 ? 'FADING' : 'STEADY'));
    return {
      team: team,
      score: score,
      label: label,
      played: played,
      points: points,
      pointsPerMatch: round2(played ? points / played : 0),
      recentForm: recent.map(function (m) {
        var p = matchPoints(m, team);
        return p === 3 ? 'W' : (p === 1 ? 'D' : 'L');
      }).join(''),
      recentPoints: recentPoints,
      recentMatches: recent.length,
      goalsFor: gf,
      goalsAgainst: ga,
      goalDifference: gd,
      goalDiffTrend: gdTrend,
      attackRate: round2(attackRate),
      defenseRate: round2(defenseRate),
      cleanSheetRate: pct(cleanSheets, played),
      opponentQuality: oppQ,
      note: label === 'RISING'
        ? 'Form, scoring and recent goal difference are moving in the right direction.'
        : (label === 'FADING'
          ? 'Recent results or goal trend are weakening relative to the field.'
          : 'Needs one more positive result to confirm the move.')
    };
  }).sort(function (a, b) {
    return b.score - a.score || b.goalDiffTrend - a.goalDiffTrend || b.pointsPerMatch - a.pointsPerMatch;
  });
}

// World Football Elo (eloratings.net) → 0-100. Elo ~1400-2150 across this field.
function eloScore(elo) {
  if (elo == null) return null;
  return clamp(Math.round((elo - 1400) * 100 / 750), 0, 100);
}
// Projection power. Elo is the strength anchor (the real, slowly-moving team
// rating); momentum form is the secondary nudge. Squad shape was dropped from the
// blend (it scored roster age/balance, not quality — it ranked Sweden #1). Elo-only
// when a team has not played yet (fixes the cold start); momentum-only if Elo is
// unavailable (e.g. fetch failed, or in the point-in-time journal which passes none).
function sportsProjectionPower(t, squad, elo) {
  var es = eloScore(elo);
  var mom = null;
  if (t) {
    var score = Number(t.score || 0);
    var ppm = t.pointsPerMatch == null ? 1 : Number(t.pointsPerMatch);
    var gdTrend = Number(t.goalDiffTrend || 0);
    var attack = t.attackRate == null ? 1 : Number(t.attackRate);
    var defense = t.defenseRate == null ? 1 : Number(t.defenseRate);
    var form = clamp((ppm / 3) * 100, 0, 100);
    var gd = clamp(50 + gdTrend * 8, 0, 100);
    var attackScore = clamp(attack * 30, 0, 100);
    var defenseScore = clamp(100 - defense * 30, 0, 100);
    mom = score * 0.46 + form * 0.22 + gd * 0.16 + attackScore * 0.09 + defenseScore * 0.07;
  }
  if (es == null && mom == null) return null;
  if (es == null) return Math.round(mom);
  if (mom == null) return Math.round(es);
  return Math.round(es * 0.6 + mom * 0.4);
}

// Convert the power gap into win/draw/loss probabilities. Logistic on the gap
// for the win split, plus a draw band that peaks (~27%, football's base rate)
// when teams are even and fades as the gap widens. Neutral-venue tournament, so
// there is deliberately no home-advantage term.
function projectionProbabilities(hp, ap) {
  var diff = hp - ap;
  // k=0.035 keeps a single knockout match realistic: even a ~50-point power gap
  // tops out near ~85% (not 98%). Steeper k looked confident but got punished by
  // log-loss on the inevitable upsets. Draw band ~30pt wide.
  var pHomeCore = 1 / (1 + Math.exp(-0.035 * diff));
  var pDraw = 0.27 * Math.exp(-Math.pow(diff / 30, 2));
  var r3 = function (x) { return Math.round(x * 1000) / 1000; };
  return { home: r3((1 - pDraw) * pHomeCore), draw: r3(pDraw), away: r3((1 - pDraw) * (1 - pHomeCore)) };
}
function projectionFromMomentum(m, momentumMap, squadMap, eloByKey) {
  if (!m || !m.home || !m.away || !momentumMap) return null;
  var home = momentumMap[teamKey(m.home)];
  var away = momentumMap[teamKey(m.away)];
  var homeSquad = squadMap ? squadMap[teamKey(m.home)] : null;
  var awaySquad = squadMap ? squadMap[teamKey(m.away)] : null;
  var homeElo = eloByKey ? eloByKey[teamKey(m.home)] : null;
  var awayElo = eloByKey ? eloByKey[teamKey(m.away)] : null;
  if (!home && !away && !homeSquad && !awaySquad && homeElo == null && awayElo == null) return null;
  var hp = sportsProjectionPower(home, homeSquad, homeElo);
  var ap = sportsProjectionPower(away, awaySquad, awayElo);
  if (hp == null && ap == null) return null;
  if (hp == null) hp = 48;
  if (ap == null) ap = 48;
  var gap = hp - ap;
  var abs = Math.abs(gap);
  var favorite = abs < 4 ? null : (gap > 0 ? m.home : m.away);
  var tag = abs < 4 ? 'Toss-up' : (abs < 12 ? 'Watch only' : (abs < 22 ? 'Moderate edge' : 'Strong edge'));
  return {
    favorite: favorite,
    tag: tag,
    gap: gap,
    homePower: hp,
    awayPower: ap,
    probs: projectionProbabilities(hp, ap),
    homeElo: homeElo == null ? null : homeElo,
    awayElo: awayElo == null ? null : awayElo,
    homeSquad: homeSquad ? homeSquad.score : null,
    awaySquad: awaySquad ? awaySquad.score : null
  };
}

function matchWinner(m) {
  if (!m.score || m.score.home == null || m.score.away == null) return null;
  if (m.score.home > m.score.away) return m.home;
  if (m.score.away > m.score.home) return m.away;
  return 'Draw';
}

function buildProjectionJournal(matches, squadProfiles) {
  var finished = matches.filter(function (m) {
    return String(m.status || '').toUpperCase() === 'FINISHED'
      && m.score && m.score.home != null && m.score.away != null;
  }).sort(function (a, b) {
    return String(a.utcDate).localeCompare(String(b.utcDate));
  });
  var rows = [];
  var projected = 0, aligned = 0, missed = 0, tossUps = 0, tossUpDraws = 0;
  var decisive = 0, decisiveAligned = 0, decisiveMissed = 0, watchOnly = 0, watchOnlyAligned = 0;
  var probRows = [], outcomeCounts = [0, 0, 0];   // for Brier / log-loss vs a base-rate baseline
  var squadMap = {};
  (squadProfiles || []).forEach(function (s) { squadMap[teamKey(s.team)] = s; });
  var byTag = {};
  function bucket(tag) {
    if (!byTag[tag]) byTag[tag] = { tag: tag, evaluated: 0, aligned: 0, misses: 0 };
    return byTag[tag];
  }
  finished.forEach(function (m, idx) {
    var prior = finished.slice(0, idx);
    if (!prior.length) return;
    var momentum = buildTeamMomentum(prior, []);
    var byTeam = {};
    momentum.forEach(function (t) { byTeam[teamKey(t.team)] = t; });
    var p = projectionFromMomentum(m, byTeam, squadMap);
    var actual = matchWinner(m);
    if (!p || !actual) return;
    if (p.probs) {
      var oi = actual === 'Draw' ? 1 : (actual === m.home ? 0 : 2);
      probRows.push({ p: [p.probs.home, p.probs.draw, p.probs.away], oi: oi });
      outcomeCounts[oi]++;
    }
    var didAlign = false;
    var b = bucket(p.tag);
    b.evaluated++;
    if (!p.favorite) {
      tossUps++;
      didAlign = actual === 'Draw';
      if (didAlign) tossUpDraws++;
    } else {
      projected++;
      didAlign = p.favorite === actual;
      if (didAlign) aligned++;
      else missed++;
      if (p.tag === 'Strong edge' || p.tag === 'Moderate edge') {
        decisive++;
        if (didAlign) decisiveAligned++;
        else decisiveMissed++;
      } else {
        watchOnly++;
        if (didAlign) watchOnlyAligned++;
      }
    }
    if (didAlign) b.aligned++;
    else b.misses++;
    rows.push({
      date: m.utcDate,
      home: m.home,
      away: m.away,
      score: String(m.score.home) + '-' + String(m.score.away),
      projected: p.favorite || 'Toss-up',
      result: actual,
      tag: p.tag,
      gap: p.gap,
      aligned: didAlign
    });
  });
  var evaluated = projected + tossUps;
  // Probabilistic scoring: multi-class Brier + log-loss vs a base-rate (climatology)
  // baseline computed from the evaluated set's own outcome frequencies. Beating the
  // baseline means the per-match probabilities add information beyond "average match".
  var nb = probRows.length;
  var brier = null, logLoss = null, baselineBrier = null, baselineLogLoss = null, brierSkill = null;
  if (nb) {
    var base = [outcomeCounts[0] / nb, outcomeCounts[1] / nb, outcomeCounts[2] / nb];
    var bs = 0, ls = 0, bbs = 0, bls = 0;
    probRows.forEach(function (e) {
      for (var i = 0; i < 3; i++) { var y = e.oi === i ? 1 : 0; bs += Math.pow(e.p[i] - y, 2); bbs += Math.pow(base[i] - y, 2); }
      ls += -Math.log(Math.max(1e-9, e.p[e.oi]));
      bls += -Math.log(Math.max(1e-9, base[e.oi]));
    });
    brier = round2(bs / nb); logLoss = round2(ls / nb);
    baselineBrier = round2(bbs / nb); baselineLogLoss = round2(bls / nb);
    brierSkill = bbs > 0 ? round2((bbs - bs) / bbs) : null;
  }
  var accuracyRates = ['Strong edge', 'Moderate edge', 'Watch only', 'Toss-up'].map(function (tag) {
    var b = byTag[tag] || { tag: tag, evaluated: 0, aligned: 0, misses: 0 };
    return {
      tag: tag,
      evaluated: b.evaluated,
      aligned: b.aligned,
      misses: b.misses,
      accuracy: b.evaluated ? round2(b.aligned / b.evaluated) : null,
      metric: tag === 'Toss-up' ? 'draw rate' : 'favorite alignment'
    };
  }).filter(function (r) { return r.evaluated > 0; });
  return {
    evaluated: evaluated,
    projected: projected,
    aligned: aligned,
    missed: missed,
    decisive: decisive,
    decisiveAligned: decisiveAligned,
    decisiveMissed: decisiveMissed,
    watchOnly: watchOnly,
    watchOnlyAligned: watchOnlyAligned,
    tossUps: tossUps,
    tossUpDraws: tossUpDraws,
    accuracy: projected ? round2(aligned / projected) : null,
    decisiveAccuracy: decisive ? round2(decisiveAligned / decisive) : null,
    watchOnlyAccuracy: watchOnly ? round2(watchOnlyAligned / watchOnly) : null,
    coverage: evaluated ? round2(projected / evaluated) : null,
    probScored: nb,
    brier: brier,
    logLoss: logLoss,
    baselineBrier: baselineBrier,
    baselineLogLoss: baselineLogLoss,
    brierSkill: brierSkill,
    accuracyRates: accuracyRates,
    note: 'Point-in-time audit of the FORM model (match form uses only results before kickoff). Live fixture projections additionally blend current World-Football-Elo strength — not shown here because dated Elo snapshots are not freely available, so injecting today\'s Elo would leak hindsight into a backtest of past matches.',
    recent: rows.slice(-8).reverse()
  };
}

// World Cup team name -> eloratings.net 2-letter code. Mostly ISO alpha-2; the
// football exceptions are England (EN) and Scotland (SQ — NOT SC, which is
// Seychelles). Verified against eloratings.net/World.tsv for this 48-team field.
var TEAM_ELO_CODE = {
  'Algeria': 'DZ', 'Argentina': 'AR', 'Australia': 'AU', 'Austria': 'AT', 'Belgium': 'BE',
  'Bosnia-H.': 'BA', 'Brazil': 'BR', 'Canada': 'CA', 'Cape Verde': 'CV', 'Colombia': 'CO',
  'Congo DR': 'CD', 'Croatia': 'HR', 'Curaçao': 'CW', 'Czechia': 'CZ', 'Ecuador': 'EC',
  'Egypt': 'EG', 'England': 'EN', 'France': 'FR', 'Germany': 'DE', 'Ghana': 'GH',
  'Haiti': 'HT', 'Iran': 'IR', 'Iraq': 'IQ', 'Ivory Coast': 'CI', 'Japan': 'JP',
  'Jordan': 'JO', 'Korea Republic': 'KR', 'Mexico': 'MX', 'Morocco': 'MA', 'Netherlands': 'NL',
  'New Zealand': 'NZ', 'Norway': 'NO', 'Panama': 'PA', 'Paraguay': 'PY', 'Portugal': 'PT',
  'Qatar': 'QA', 'Saudi Arabia': 'SA', 'Scotland': 'SQ', 'Senegal': 'SN', 'South Africa': 'ZA',
  'Spain': 'ES', 'Sweden': 'SE', 'Switzerland': 'CH', 'Tunisia': 'TN', 'Turkey': 'TR',
  'USA': 'US', 'Uruguay': 'UY', 'Uzbekistan': 'UZ'
};

// World Football Elo from eloratings.net — a thin SPA over public TSV (no key, no
// rate limit). World.tsv columns: rank | rank | 2-letter code | Elo | … Returns a
// { code: elo } map, or null on failure (projection then falls back to momentum).
async function fetchEloRatings() {
  try {
    var res = await fetchRetry('https://www.eloratings.net/World.tsv', { headers: { 'User-Agent': 'Mozilla/5.0' } }, 'eloratings World.tsv');
    if (!res || !res.ok) { console.warn('Elo fetch HTTP ' + (res && res.status)); return null; }
    var txt = await res.text();
    var map = {};
    txt.split(/\r?\n/).forEach(function (line) {
      var c = line.split('\t');
      if (c.length > 3 && /^[A-Z]{2}$/.test(c[2])) { var e = Number(c[3]); if (!isNaN(e)) map[c[2]] = e; }
    });
    return Object.keys(map).length ? map : null;
  } catch (e) { console.warn('Elo fetch failed:', e.message || e); return null; }
}

// Index a stored match list by id, keeping only the ones that were FINISHED with
// a real score. Used to defend against provider regressions on the next fetch.
function extractFinished(matches) {
  var map = {};
  (matches || []).forEach(function (m) {
    var st = String(m.status || '').toUpperCase();
    if ((st === 'FINISHED' || st === 'AWARDED') && m.score && m.score.home != null && m.score.away != null) {
      map[String(m.id)] = m;
    }
  });
  return map;
}

// No-regress guard. football-data.org intermittently serves a STALE snapshot of
// the matches endpoint where an already-FINISHED match reverts to TIMED/0-0 (or
// drops out entirely). Writing that blindly clobbers a good final result and
// silently removes it from momentum/standings/recent — which is exactly what
// blanked the Ecuador 2-1 Germany result. So: if we hold a previously-FINISHED
// result for a match and the fresh fetch is NOT finished-with-score, keep the
// stored result; and re-add any finished match the fetch dropped. Mirrors the PH
// writePhSnapshot no-regress pattern. Mutates + returns `matches`.
function mergeNoRegress(matches, prevFinished) {
  if (!prevFinished || !Object.keys(prevFinished).length) return matches;
  var present = {};
  matches.forEach(function (m) { present[String(m.id)] = true; });
  var restored = [], readded = [];
  matches.forEach(function (m) {
    var prev = prevFinished[String(m.id)];
    if (!prev) return;
    var st = String(m.status || '').toUpperCase();
    var hasScore = m.score && m.score.home != null && m.score.away != null;
    if (!((st === 'FINISHED' || st === 'AWARDED') && hasScore)) {
      m.status = prev.status;
      m.score = { home: prev.score.home, away: prev.score.away };
      restored.push(prev.home + ' ' + prev.score.home + '-' + prev.score.away + ' ' + prev.away);
    }
  });
  Object.keys(prevFinished).forEach(function (id) {
    if (!present[id]) { matches.push(prevFinished[id]); readded.push(prevFinished[id].home + ' vs ' + prevFinished[id].away); }
  });
  if (restored.length) console.warn('NO-REGRESS: provider reverted ' + restored.length +
    ' already-final match(es); kept stored result: ' + restored.join('; '));
  if (readded.length) console.warn('NO-REGRESS: provider dropped ' + readded.length +
    ' finished match(es); re-added: ' + readded.join('; '));
  return matches;
}

async function fetchWorldCup(prevFinished) {
  var query = '?season=2026';
  var matchesJson = await footballData('/competitions/WC/matches' + query);
  var standingsJson = null;
  var scorersJson = null;
  var teamsJson = null;
  try { standingsJson = await footballData('/competitions/WC/standings' + query); }
  catch (e) { console.warn('Standings skipped:', e.message); }
  try { scorersJson = await footballData('/competitions/WC/scorers' + query + '&limit=20'); }
  catch (e) { console.warn('Scorers skipped:', e.message); }
  try { teamsJson = await footballData('/competitions/WC/teams' + query); }
  catch (e) { console.warn('Teams/squads skipped:', e.message); }

  var matches = (matchesJson.matches || []).map(normMatch);
  matches = mergeNoRegress(matches, prevFinished);   // refuse a stale provider regression
  matches.sort(function (a, b) {
    return String(a.utcDate).localeCompare(String(b.utcDate));
  });
  var now = phtToday().getTime();
  var upcoming = matches.filter(function (m) {
    return String(m.status).toUpperCase() !== 'FINISHED' && new Date(m.utcDate).getTime() >= now - 3 * 3600000;
  }).slice(0, 12);
  var recent = matches.filter(function (m) {
    return String(m.status).toUpperCase() === 'FINISHED';
  }).sort(function (a, b) {
    return String(b.utcDate).localeCompare(String(a.utcDate));
  }).slice(0, 8);
  // Surface provider lag on every run: matches that kicked off >2.5h ago but the
  // feed has not marked FINISHED. These are excluded from momentum/recent until
  // the provider posts the result (free tier has no live feed → results lag).
  var pendingResults = matches.filter(function (m) {
    var st = String(m.status).toUpperCase();
    if (st === 'FINISHED' || st === 'AWARDED' || st === 'IN_PLAY' || st === 'PAUSED' ||
        st === 'CANCELLED' || st === 'POSTPONED' || st === 'SUSPENDED') return false;
    var t = new Date(m.utcDate).getTime();
    return !isNaN(t) && t < now - 2.5 * 3600000;
  });
  if (pendingResults.length) {
    console.warn('NOTE: ' + pendingResults.length + ' match(es) kicked off >2.5h ago but the provider ' +
      'has not posted a result yet (free-tier lag); excluded from momentum until FINISHED:');
    pendingResults.forEach(function (m) {
      console.warn('  - ' + m.home + ' vs ' + m.away + ' (' + m.utcDate + ', status ' + m.status + ')');
    });
  }
  var standings = [];
  (standingsJson && standingsJson.standings || []).forEach(function (g) {
    (g.table || []).forEach(function (row) {
      standings.push(normStanding(Object.assign({ group: g.group || '' }, row)));
    });
  });
  var scorers = (scorersJson && scorersJson.scorers || []).map(normScorer);
  var squadProfiles = buildSquadProfiles((teamsJson && teamsJson.teams) || [], new Date());
  var momentum = buildTeamMomentum(matches, standings);
  var eloRaw = await fetchEloRatings();
  var eloByKey = {};
  if (eloRaw) Object.keys(TEAM_ELO_CODE).forEach(function (name) {
    var c = TEAM_ELO_CODE[name];
    if (eloRaw[c] != null) eloByKey[teamKey(name)] = eloRaw[c];
  });
  // Strength-aware power per team — the SAME 0.6·Elo + 0.4·form blend the fixture
  // projections use. The Market Lens compares this against market-implied shares.
  // Pure form-momentum compresses every team into ~65-89 after the group stage, so
  // a 2-win minnow shows an absurd title share and a single loss barely moves it;
  // anchoring on Elo makes the model share reflect real strength and a loss move it.
  momentum.forEach(function (t) {
    var elo = eloByKey[teamKey(t.team)];
    t.elo = (elo == null ? null : elo);
    t.power = sportsProjectionPower(t, null, elo); // falls back to form-only if Elo missing
  });
  // Journal stays Elo-free: today's Elo already reflects the matches it would be
  // "predicting", so injecting it into the point-in-time backtest would leak
  // hindsight. The audit measures the form model; live fixtures add the Elo prior.
  var projectionJournal = buildProjectionJournal(matches, squadProfiles);
  projectionJournal.eloInformed = Object.keys(eloByKey).length > 0;
  // Attach a stored, Elo-informed projection to each upcoming fixture — the front
  // end just renders it (single source of truth, no client-side recompute). Elo on
  // an UPCOMING match is not lookahead: the match has not been played.
  var momByTeam = {}; momentum.forEach(function (t) { momByTeam[teamKey(t.team)] = t; });
  var sqByTeam = {}; squadProfiles.forEach(function (s) { sqByTeam[teamKey(s.team)] = s; });
  upcoming.forEach(function (m) { m.projection = projectionFromMomentum(m, momByTeam, sqByTeam, eloByKey); });

  return {
    name: matchesJson.competition && matchesJson.competition.name || 'FIFA World Cup',
    season: matchesJson.filters && matchesJson.filters.season ? String(matchesJson.filters.season) : '2026',
    provider: 'football-data.org',
    providerNote: 'World Cup data from football-data.org. Coverage depends on your API plan and competition availability.',
    matches: matches,
    upcoming: upcoming,
    recent: recent,
    watchlist: matches.filter(followedMatch).slice(0, 10),
    standings: standings,
    scorers: scorers,
    squadProfiles: squadProfiles,
    momentum: momentum,
    projectionJournal: projectionJournal,
    risingTeams: momentum.filter(function (t) { return t.label === 'RISING'; }).slice(0, 6),
    watchTeams: momentum.filter(function (t) { return t.label === 'WATCH'; }).slice(0, 6),
    fadingTeams: momentum.filter(function (t) { return t.label === 'FADING'; }).slice(0, 6)
  };
}

function setupDoc(reason) {
  return {
    generatedAt: new Date().toISOString(),
    asOf: phtDateKey(),
    title: 'Sports briefing setup',
    sports: activeSportsList(),
    modules: buildForwardModules(reason),
    worldCup: {
      name: 'FIFA World Cup',
      season: '2026',
      provider: 'football-data.org',
      providerNote: reason + ' Add FOOTBALL_DATA_TOKEN to sports/.env, then run node sports/refresh-sports.js.',
      matches: [],
      upcoming: [],
      recent: [],
      watchlist: [],
      standings: [],
      scorers: [],
      squadProfiles: [],
      momentum: [],
      projectionJournal: {
        evaluated: 0,
        projected: 0,
        aligned: 0,
        missed: 0,
        decisive: 0,
        decisiveAligned: 0,
        decisiveMissed: 0,
        watchOnly: 0,
        watchOnlyAligned: 0,
        tossUps: 0,
        tossUpDraws: 0,
        accuracy: null,
        decisiveAccuracy: null,
        watchOnlyAccuracy: null,
        coverage: null,
        accuracyRates: [],
        note: 'Point-in-time audit starts after completed matches exist.',
        recent: []
      },
      risingTeams: [],
      watchTeams: [],
      fadingTeams: []
    }
  };
}

function activeSportsList() {
  var out = [];
  if (wantsModule('nba')) out.push('nba');
  if (wantsModule('tennis')) out.push('tennis');
  if (wantsModule('combat')) out.push('combat');
  if (wantsWorldCup()) out.push('worldcup');
  if (!out.length) out = ['nba', 'tennis', 'combat'];
  return out;
}

function emptyModule(kind, title, phase, provider, note) {
  var attemptedAt = new Date().toISOString();
  return {
    enabled: true,
    kind: kind,
    title: title,
    phase: phase,
    provider: provider,
    providerNote: note,
    upcoming: [],
    recent: [],
    standings: [],
    momentum: [],
    watchlist: [],
    keyDates: [],
    generatedAt: attemptedAt,
    refreshAttemptedAt: attemptedAt,
    lastSuccessfulAt: '',
    refreshStatus: 'error',
    fallback: false,
    staleAfterHours: 168
  };
}

function nbaMatchWinner(match) {
  var s = match && match.score;
  if (!match || match.status !== 'FINISHED' || !s || s.home == null || s.away == null) return null;
  if (s.home === s.away) return null; // basketball has no draws; a tie means bad data
  return s.home > s.away ? match.home : match.away;
}
function collectNbaMatches(mod) {
  return ((mod && mod.matches) || []).filter(function (m) { return m && m.id; });
}
function brierOf(p, happened) { p = Math.max(0.01, Math.min(0.99, p)); return Math.round(Math.pow(p - happened, 2) * 1e4) / 1e4; }
function scoreNbaRow(pr, winner) {
  var outcomeHome = winner === pr.home ? 1 : 0, pHome = Math.max(0.01, Math.min(0.99, pr.pHome));
  pr.resolved = true;
  pr.winner = winner;
  pr.correct = pr.favorite === winner;
  pr.brier = brierOf(pr.pHome, outcomeHome);
  pr.logLoss = Math.round((-(outcomeHome * Math.log(pHome) + (1 - outcomeHome) * Math.log(1 - pHome))) * 1e4) / 1e4;
  return outcomeHome;
}
// Scored NBA and tennis picks past the newest 500 move to an archive, as one JSON
// string, and still count. They cannot all stay in the map: Firestore stops a
// document at 40,000 index entries, every field of every row counts twice, and a
// full NBA season of rows would pass that at about 900 games. Scores are worked
// out again on reading.
var JOURNAL_ROWS_KEPT = 500;
function packRows(rows, cols) {
  const cells = rows.map(p => cols.map(k => p[k] ?? null));
  return cols === NBA_ARCHIVE_COLS ? encodeArchive(cells) : JSON.stringify(cells);
}
function unpackRows(text, cols) {
  return decodeArchive(text).map(function (cells) {
    var p = {};
    cols.forEach(function (k, i) { if (cells[i] != null) p[k] = cells[i]; });
    return p;
  });
}
// The map keeps every open lock and the newest 500 scored; older ones go to the archive.
function splitJournal(live) {
  var keep = {}, scored = live.filter(function (p) { return p.resolved; }).sort(function (a, b) { return String(b.resolvedAt).localeCompare(String(a.resolvedAt)); });
  live.forEach(function (p) { if (!p.resolved) keep[p.id] = p; });
  scored.slice(0, JOURNAL_ROWS_KEPT).forEach(function (p) { keep[p.id] = p; });
  return { keep: keep, older: scored.slice(JOURNAL_ROWS_KEPT) };
}
var NBA_ARCHIVE_COLS = ['id', 'home', 'away', 'pHome', 'favorite', 'tag', 'firstSeen', 'utcDate', 'modelVersion', 'mktHome', 'mktSeenAt', 'gdHome', 'gdSeenAt', 'winner', 'resolvedAt', 'gdSnapshot', 'finalTip'];
function packNbaRows(rows) {
  // A quote that was not scored at the time must not be scored later.
  return packRows(rows.map(function (p) { return p.mktBrier == null ? Object.assign({}, p, { mktHome: null, mktSeenAt: null }) : p; }), NBA_ARCHIVE_COLS);
}
function unpackNbaRows(text) {
  return unpackRows(text, NBA_ARCHIVE_COLS).map(function (p) {
    p.favPct = Math.round(Math.max(p.pHome, 1 - p.pHome) * 100);
    var outcomeHome = scoreNbaRow(p, p.winner);
    if (p.mktHome != null) p.mktBrier = brierOf(p.mktHome, outcomeHome);
    return p;
  });
}
function buildNbaJournal(prior, matches, nowIso) {
  const estimate = marginModel(matches || [], Date.parse(nowIso));
  var preds = {}, archived = unpackNbaRows(prior && prior.archive), inArchive = {};
  archived.forEach(function (p) { inArchive[p.id] = true; });
  var priorPreds = (prior && prior.preds) || {};
  Object.keys(priorPreds).forEach(function (k) { preds[k] = Object.assign({}, priorPreds[k]); });
  (matches || []).forEach(function (m) {
    var finished = m.status === 'FINISHED';
    const scheduled = m.status === 'SCHEDULED' && Trust.before(nowIso, m.utcDate);
    const projection = m.projection;
    let pr = preds[m.id];
    if (pr && (pr.resolved || pr.home !== m.home || pr.away !== m.away)) return;
    // Start a probability-only record within 24 hours even when neither side
    // is favored. Its first directional pick, if one arrives, is immutable.
    if (scheduled && !inArchive[m.id] && (!pr || !pr.favorite) &&
        (projection?.favorite || onGameDay(nowIso, m.utcDate)) &&
        Trust.probability(projection?.probs?.home) && Trust.probability(projection?.probs?.away) &&
        (!pr || projection.favorite)) {
      pr = preds[m.id] = {
        ...(pr?.mktSeenAt ? { mktHome:pr.mktHome, mktSeenAt:pr.mktSeenAt, marketTimingVerified:true } : {}),
        id: m.id, home: m.home, away: m.away,
        pHome: projection.probs.home, favorite: projection.favorite || null,
        favPct: Math.round(Math.max(projection.probs.home, projection.probs.away) * 100),
        tag: projection.tag, firstSeen: nowIso, utcDate: m.utcDate, modelVersion: projection.modelVersion, resolved: false
      };
    }
    if (pr && scheduled) {
      // The last observed quote is a separate benchmark from the paired quote.
      const seen = m.market?.observedAt;
      if (Trust.probability(m.market?.pHome) && Trust.before(seen, m.utcDate) &&
          Date.parse(seen) <= Date.parse(nowIso) && !(Date.parse(pr.mktSeenAt) > Date.parse(seen))) {
        pr.mktHome = m.market.pHome;
        pr.mktSeenAt = seen;
        pr.marketTimingVerified = true;
      }
      captureGameDay(pr, m, nowIso, estimate);
    }
    if (finished && preds[m.id] && !preds[m.id].resolved) {
      var winner = nbaMatchWinner(m);
      if (winner && Trust.before(preds[m.id].firstSeen,m.utcDate) && m.home===preds[m.id].home && m.away===preds[m.id].away) {
        pr.finalTip = m.utcDate;
        var outcomeHome = scoreNbaRow(pr, winner);
        pr.resolvedAt = nowIso;
        if (Trust.probability(pr.mktHome) && Trust.before(pr.mktSeenAt,m.utcDate)) pr.mktBrier = brierOf(pr.mktHome, outcomeHome);
        // The game moved after that forecast: it was not the game-day one.
        if (pr.gdSeenAt && !onGameDay(pr.gdSeenAt, m.utcDate)) { delete pr.gdHome; delete pr.gdSeenAt; delete pr.gdSnapshot; }
      }
    }
  });
  var live = Object.keys(preds).map(function (k) { return preds[k]; }), all = archived.concat(live);
  const verified = all.filter(p => p.resolved && Trust.before(p.firstSeen, p.utcDate) && Trust.before(p.firstSeen, p.finalTip || p.utcDate));
  const resolved = verified.filter(p => p.favorite);
  const evaluation = evaluateGameDay(verified);
  var decisive = resolved.filter(function (p) { return Trust.decisive(p.tag); });
  function acc(list) { return list.length ? Math.round(list.filter(function (p) { return p.correct; }).length / list.length * 100) : null; }
  function mean(list, f) { return list.length ? list.reduce(function (a, p) { return a + f(p); }, 0) / list.length : null; }
  var brier = mean(resolved, function (p) { return p.brier; });
  var logLoss = mean(resolved, function (p) { return p.logLoss; });
  var byTag = ['Toss-up', 'Watch only', 'Moderate lean', 'Strong lean'].map(function (tag) {
    var l = resolved.filter(function (p) { return Trust.tag(p.tag) === tag; });
    return { tag: tag, n: l.length, accuracy: acc(l),
      expected: l.length ? Math.round(mean(l, p => Math.max(p.pA ?? p.pHome, 1 - (p.pA ?? p.pHome))) * 1000) / 10 : null };
  }).filter(function (r) { return r.n > 0; });
  var recent = resolved.slice().sort(function (a, b) { return String(b.resolvedAt).localeCompare(String(a.resolvedAt)); }).slice(0, 8)
    .map(function (p) { return { home: p.home, away: p.away, favorite: p.favorite, favPct: p.favPct, tag: p.tag, winner: p.winner, correct: p.correct }; });
  var stats = {
    resolved: resolved.length,
    pending: all.filter(p => !p.resolved && p.favorite && Trust.before(p.firstSeen, p.utcDate)).length,
    timingExcluded:all.filter(function(p){return p.resolved && !Trust.before(p.firstSeen,p.utcDate);}).length,
    accuracy: acc(resolved),
    decisive: decisive.length,
    decisiveCorrect: decisive.filter(p => p.correct).length,
    decisiveAccuracy: acc(decisive),
    brier: brier == null ? null : Math.round(brier * 1e4) / 1e4,
    baselineBrier: 0.25,
    brierSkill: brier == null ? null : Math.round((0.25 - brier) * 1e4) / 1e4,
    logLoss: logLoss == null ? null : Math.round(logLoss * 1e4) / 1e4,
    byTag: byTag,
    recent: recent,
    // Like for like: both scored on the same games that had odds.
    market: (function () {
      var both = resolved.filter(p => p.mktBrier != null && Trust.probability(p.mktHome) && Trust.before(p.mktSeenAt, p.finalTip || p.utcDate));
      const favorites = both.filter(p => p.mktHome !== 0.5);
      if (!both.length) return null;
      return { n: both.length, modelBrier: Math.round(mean(both, function (p) { return p.brier; }) * 1e4) / 1e4,
        marketBrier: Math.round(mean(both, function (p) { return p.mktBrier; }) * 1e4) / 1e4,
        favorites: favorites.length, modelCorrect: favorites.filter(p => p.correct).length,
        marketCorrect: both.filter(function (p) { return p.mktHome !== 0.5 && (p.mktHome > 0.5 ? p.home : p.away) === p.winner; }).length };
    })(),
    gameDay: evaluation.gameDay, trial: evaluation.trial
  };
  var split = splitJournal(live);
  return { preds: split.keep, archive: split.older.length ? packNbaRows(archived.concat(split.older)) : (prior && prior.archive) || '', stats: stats, updatedAt: nowIso };
}
// One-time upgrade for the old daily reconstruction. The last pre-tip quote
// is often from a later refresh. Recover only a matching archived observation.
// Read final times from completed fixtures, never use final form as a forecast.
export async function recoverNbaPairs(db, prior, current) {
  if (!db || !prior || prior.pairedHistory) return prior;
  const older = unpackNbaRows(prior.archive);
  const preds = Object.fromEntries(Object.entries(prior.preds || {}).map(([k,p]) => [k,{...p}]));
  const wanted = new Map([...older,...Object.values(preds)].filter(p =>
    !p.gdSnapshot && p.gdSeenAt && Trust.probability(p.gdHome)).map(p => [p.id,p]));
  if (!wanted.size) return prior;
  const days = new Set([...wanted.values()].map(p => phtDateKeyFor(p.gdSeenAt)).filter(Boolean));
  const refs = [...days].sort().map(day => db.collection(COLL).doc('sports-' + day));
  const fieldMask = ['matches','lastSuccessfulAt','fallback','refreshStatus'].map(k => 'modules.nba.' + k);
  const inspect = lane => {
    if (!lane || lane.fallback || lane.refreshStatus !== 'ok') return;
    for (const m of lane.matches || []) {
      const p = wanted.get(m.id);
      if (!p || p.home !== m.home || p.away !== m.away) continue;
      if (m.status === 'FINISHED' && nbaMatchWinner(m) === p.winner && Trust.before(p.firstSeen,m.utcDate)) {
        p.finalTip = m.utcDate;
      } else if (m.status === 'SCHEDULED' && m.projection?.probs?.home === p.gdHome &&
                 onGameDay(p.gdSeenAt, m.utcDate) && sameQuote(p.gdSeenAt, lane.lastSuccessfulAt, m.utcDate)) {
        const q = m.market;
        const matched = Trust.probability(q?.pHome) && sameQuote(p.gdSeenAt,q.observedAt,m.utcDate);
        p.gdSnapshot = JSON.stringify({ historical:true, tip:m.utcDate, version:m.projection.modelVersion,
          pick:m.projection.favorite || null, quote:matched ? q.pHome : null, quoteAt:matched ? q.observedAt : null });
      }
    }
  };
  for (let i=0; i<refs.length; i+=10) {
    const batch = await db.getAll(...refs.slice(i,i+10), {fieldMask});
    for (const doc of batch) inspect(doc.data()?.modules?.nba);
  }
  inspect(current);
  return {...prior, preds, archive:older.length ? packNbaRows(older) : ''};
}

async function updateNbaJournal(db, module, dryRun) {
  var nowIso = new Date().toISOString();
  var matches = collectNbaMatches(module);
  var prior = null;
  if (db) {
    try {
      var snap = await db.collection(COLL).doc('sports-nba-journal').get();
      if (snap.exists) prior = snap.data() || null;
    } catch (e) { throw new Error('NBA journal unavailable; retaining prior snapshot: ' + (e.message || e)); }
  }
  prior = await recoverNbaPairs(db, prior, module);
  var journal = buildNbaJournal(prior, matches, nowIso);
  journal.pairedHistory = true;
  if (db && !dryRun) {
    try { await db.collection(COLL).doc('sports-nba-journal').set(journal); }
    catch (e) { throw new Error('NBA journal write failed; retaining prior snapshot: ' + (e.message || e)); }
  }
  module.projectionJournal = journal.stats;
  for (const match of module.upcoming || []) {
    const p = journal.preds[match.id];
    if (p && !p.resolved && p.home === match.home && p.away === match.away && p.favorite) {
      match.firstPick = { team: p.favorite, pct: p.favPct, at: p.firstSeen };
      if (p.gdSeenAt && onGameDay(p.gdSeenAt, match.utcDate)) match.gameDayAt = p.gdSeenAt;
    }
  }
  console.log('NBA journal: ' + journal.stats.resolved + ' scored, ' + journal.stats.pending + ' pending' +
    (journal.stats.accuracy != null ? ', ' + journal.stats.accuracy + '% overall / ' + (journal.stats.decisiveAccuracy == null ? '—' : journal.stats.decisiveAccuracy + '%') + ' decisive' : '') + '.');
  return journal.stats;
}


function buildNbaModule() {
  var m = emptyModule(
    'nba',
    'NBA Momentum Radar',
    'feed unavailable',
    'ESPN basketball feed',
    'NBA data is temporarily unavailable. The refresh job will keep the last good snapshot when one exists.'
  );
  m.watchlist = NBA_FOLLOW_TEAMS.map(function (team) {
    return { team: team, note: 'Pinned for the NBA watchlist.' };
  });
  return m;
}

function isNbaPreseason(stage) { return /^pre-?season$/i.test(String(stage || '')); }

function nbaModulePhase(now, upcoming) {
  var next = (upcoming || [])[0];
  if (next && next.stage === 'post-season') return 'playoffs';
  if (next && next.stage === 'preseason') return 'preseason';
  if (next) return 'regular season';
  var month = now.getUTCMonth();
  return month >= 5 && month <= 8 ? 'offseason' : 'schedule pending';
}

function nbaWatchlist(standings, momentum) {
  return NBA_FOLLOW_TEAMS.map(function (needle) {
    var key = teamKey(needle);
    var standing = (standings || []).find(function (s) { return teamKey(s.team).indexOf(key) !== -1; });
    var team = standing ? standing.team : needle;
    var form = (momentum || []).find(function (m) { return m.team === team; });
    var details = [];
    if (standing) details.push(standing.wins + '-' + standing.losses + ' ' + standing.conference);
    if (form && form.recentForm) details.push('last ' + form.recentGames + ': ' + form.recentForm);
    return { team: team, note: details.join(' / ') || 'Pinned for the NBA watchlist.' };
  });
}

// The league's average regular-season games per team in this window; early in
// a season it says how few games the leaders stand on.
function nbaTeamGames(matches) {
  var teams = {};
  (matches || []).forEach(function (m) {
    if (m.status !== 'FINISHED' || m.stage !== 'regular-season') return;
    [m.home, m.away].forEach(function (t) { teams[t] = (teams[t] || 0) + 1; });
  });
  var counts = Object.keys(teams).map(function (t) { return teams[t]; });
  return counts.length ? Math.round(counts.reduce(function (a, b) { return a + b; }, 0) / counts.length) : 0;
}

async function fetchNbaModule(prior) {
  var now = new Date();
  var offseason = now.getUTCMonth() >= 5 && now.getUTCMonth() <= 8;
  var start = shiftedDate(now, offseason ? -150 : -45);
  var end = shiftedDate(now, offseason ? 120 : 30);
  var seasonYear = nbaSeasonYear(now);
  var payloads = await Promise.all([
    fetchNbaEvents(start, end).then(function (events) { return { events: events }; }),
    espnNba('/v2/sports/basketball/nba/standings?season=' + seasonYear),
    espnNba('/site/v2/sports/basketball/nba/injuries').catch(function (e) {
      console.warn('NBA injuries unavailable:', e.message || e);
      return null;
    }),
    espnNba('/site/v3/sports/basketball/nba/leaders?season=' + seasonYear + '&seasontype=2&limit=5').catch(function (e) {
      console.warn('NBA leaders unavailable:', e.message || e);
      return null;
    })
  ]);
  var events = (payloads[0] && payloads[0].events) || [];
  var standings = normNbaStandings(payloads[1]);
  if (!standings.length && seasonYear > now.getUTCFullYear()) {
    standings = normNbaStandings(await espnNba('/v2/sports/basketball/nba/standings?season=' + (seasonYear - 1)));
    seasonYear--;
  }
  var matches = addNbaRestSignals(events.map(normNbaGame).filter(function (m) { return m.id && m.utcDate; }));
  var upcoming = matches.filter(function (m) { return m.status !== 'FINISHED'; }).slice(0, 20);
  var recent = matches.filter(function (m) { return m.status === 'FINISHED'; }).slice(-20).reverse();
  // ESPN's slug is 'preseason'; the old 'pre-season' check let exhibition games
  // drive form (a 0-2 preseason read as FADING).
  var momentum = buildNbaMomentum(matches.filter(function (m) { return !isNbaPreseason(m.stage); }), standings);
  var projectionModel = buildNbaProjections(matches, momentum, now);
  var injuries = normNbaInjuries(payloads[2]).slice(0, 60);
  var playerWatch = normNbaPlayerWatch(events, NBA_FOLLOW_PLAYERS);
  // A failed leaders read keeps the last good table (it carries its own checkedAt).
  var leaders = payloads[3] ? normNbaLeaders(payloads[3], now.toISOString()) : null;
  if (!leaders || !leaders.categories.length) leaders = (prior && prior.leaders) || leaders;
  if (leaders && leaders.seasonYear === seasonYear) leaders.teamGames = nbaTeamGames(matches);
  var bracket = buildNbaBracket(matches);
  var teamProfiles = buildTeamProfiles('nba', standings, momentum, matches, injuries);
  var keyDates = [];
  if (upcoming[0]) {
    keyDates.push({
      date: String(upcoming[0].utcDate).slice(0, 10),
      label: 'Next NBA game',
      note: upcoming[0].away + ' at ' + upcoming[0].home
    });
  }
  if (recent[0]) {
    keyDates.push({
      date: String(recent[0].utcDate).slice(0, 10),
      label: 'Latest NBA result',
      note: recent[0].away + ' ' + recent[0].score.away + ', ' + recent[0].home + ' ' + recent[0].score.home
    });
  }
  if (!upcoming.length) {
    keyDates.push({
      date: phtDateKey(),
      label: 'Schedule monitor',
      note: 'No future NBA fixture is published in the current provider window yet.'
    });
  }
  var generatedAt = new Date().toISOString();
  return {
    enabled: true,
    kind: 'nba',
    title: 'NBA Momentum Radar',
    phase: nbaModulePhase(now, upcoming),
    provider: 'ESPN basketball feed',
    providerNote: 'NBA schedule, results, standings, game leaders, league leaders and availability are refreshed from ESPN\'s public basketball feed. Momentum uses each team\'s latest five completed games in the rolling window.',
    season: String(seasonYear - 1) + '-' + String(seasonYear).slice(-2),
    asOf: phtDateKey(),
    generatedAt: generatedAt,
    refreshAttemptedAt: generatedAt,
    lastSuccessfulAt: generatedAt,
    refreshStatus: 'ok',
    fallback: false,
    staleAfterHours: upcoming.length ? 36 : 168,
    matches: matches,
    upcoming: upcoming,
    recent: recent,
    standings: standings,
    momentum: momentum,
    injuries: injuries,
    availabilityStatus: payloads[2] ? 'ok' : 'unavailable',
    playerWatch: playerWatch,
    leaders: leaders,
    followedPlayers: NBA_FOLLOW_PLAYERS,
    projectionModel: projectionModel,
    bracket: bracket,
    teamProfiles: teamProfiles,
    watchlist: nbaWatchlist(standings, momentum),
    keyDates: keyDates
  };
}

// ── Tennis: Grand Slams + Masters 1000 (ATP + WTA), ESPN public feed ──────────
// A Slam is ONE ESPN event carrying every draw (Men's/Women's Singles + doubles);
// each match has round.{id,displayName}, competitor.winner/seed, and per-set
// linescores. The draw reconstructs into a bracket straight from the feed — no
// hardcoded map, same principle as the FIFA knockout bracket. Singles only.
var TENNIS_SLAMS = [
  { token: 'australian open', surface: 'Hard' },
  { token: 'roland garros', surface: 'Clay' },
  { token: 'french open', surface: 'Clay' },
  { token: 'wimbledon', surface: 'Grass' },
  { token: 'us open', surface: 'Hard' }
];
// ESPN names carry sponsors/cities, so match on distinctive tokens. Slams are
// checked first so Roland Garros never falls through to a "paris" Masters token.
var TENNIS_MASTERS = [
  // WTA-only 1000s. The same names are ATP 500s, so `tours` keeps each feed's
  // event in its own tier (Eala's Wuhan was missed before this).
  { token: 'wuhan', surface: 'Hard', tours: ['wta'] },
  { token: 'china open', surface: 'Hard', tours: ['wta'] },
  { token: 'qatar', surface: 'Hard', tours: ['wta'] },
  { token: 'dubai', surface: 'Hard', tours: ['wta'] },
  { token: 'indian wells', surface: 'Hard' },
  { token: 'miami open', surface: 'Hard' },
  { token: 'monte-carlo', surface: 'Clay' },
  { token: 'monte carlo', surface: 'Clay' },
  { token: 'madrid', surface: 'Clay' },
  { token: 'internazionali bnl', surface: 'Clay' },
  { token: 'italian open', surface: 'Clay' },
  { token: 'rome', surface: 'Clay' },
  { token: 'canadian open', surface: 'Hard' },
  { token: 'national bank open', surface: 'Hard' },
  { token: 'rogers cup', surface: 'Hard' },
  { token: 'cincinnati', surface: 'Hard' },
  { token: 'western & southern', surface: 'Hard' },
  { token: 'shanghai', surface: 'Hard', tours: ['atp'] },
  { token: 'paris masters', surface: 'Hard (indoor)' },
  { token: 'rolex paris', surface: 'Hard (indoor)' }
];
// ATP/WTA 500s — the tier below Masters 1000. ESPN gives no level field, so this
// is a curated, deliberately CONSERVATIVE token list: only events that are
// unambiguously 500 across both tours are listed. Names that collide with a
// different level on the other tour (e.g. "China Open" = ATP 500 but WTA 1000;
// bare "Stuttgart" = ATP 250 but WTA 500) are matched by a tour-safe token or
// left out rather than risk a mis-tag. Missing a 500 is safer than promoting a
// 250/1000 into this tier. Extend as needed each season.
var TENNIS_500 = [
  { token: 'china open', surface: 'Hard', tours: ['atp'] },
  { token: 'qatar', surface: 'Hard', tours: ['atp'] },
  { token: 'dubai', surface: 'Hard', tours: ['atp'] },
  { token: 'rotterdam', surface: 'Hard (indoor)' },
  { token: 'rio open', surface: 'Clay' },
  { token: 'acapulco', surface: 'Hard' },
  { token: 'barcelona', surface: 'Clay' },
  { token: 'bmw open', surface: 'Clay' },
  { token: 'queen', surface: 'Grass' },
  { token: 'halle', surface: 'Grass' },
  { token: 'terra wortmann', surface: 'Grass' },
  { token: 'hamburg', surface: 'Clay' },
  { token: 'dc open', surface: 'Hard' },
  // Kinoshita sponsors both Tokyo (ATP 500) and the WTA's Osaka 250.
  { token: 'japan open', surface: 'Hard', tours: ['atp'] },
  { token: 'erste bank', surface: 'Hard (indoor)' },
  { token: 'swiss indoors', surface: 'Hard (indoor)' },
  { token: 'brisbane', surface: 'Hard' },
  { token: 'adelaide', surface: 'Hard' },
  { token: 'porsche', surface: 'Clay (indoor)' },
  { token: 'charleston', surface: 'Clay' },
  { token: 'berlin', surface: 'Grass' },
  { token: 'eastbourne', surface: 'Grass' },
  { token: 'san diego', surface: 'Hard' },
  { token: 'pan pacific', surface: 'Hard', tours: ['wta'] },
  { token: 'toray', surface: 'Hard', tours: ['wta'] },
  { token: 'ningbo', surface: 'Hard', tours: ['wta'] },
  { token: 'abu dhabi', surface: 'Hard' }
];

// tour ('atp' | 'wta') comes from the feed the event was read from; a token
// with `tours` only matches that tour. Without a tour, tour-specific tokens
// are skipped rather than guessed.
function classifyTennis(name, tour) {
  var n = String(name || '').toLowerCase();
  function hit(t) { return n.indexOf(t.token) !== -1 && (!t.tours || (tour && t.tours.indexOf(tour) !== -1)); }
  var lists = [['slam', TENNIS_SLAMS], ['masters1000', TENNIS_MASTERS], ['tour500', TENNIS_500]];
  for (var i = 0; i < lists.length; i++) {
    var found = lists[i][1].filter(hit)[0];
    if (found) return { tier: lists[i][0], surface: found.surface, tours: found.tours || null };
  }
  return { tier: 'other', surface: '' };
}

async function espnTennis(tour, dates) {
  var url = ESPN_TENNIS + '/' + tour + '/scoreboard?dates=' + dates + '&limit=1000';
  var res = await fetchRetry(url, {
    headers: { 'accept': 'application/json', 'user-agent': 'BobDailyBriefing/1.0' }
  }, 'ESPN tennis ' + tour);
  if (!res.ok) throw new Error('ESPN tennis ' + tour + ' ' + res.status + ': ' + (await res.text()).slice(0, 200));
  return res.json();
}

function tennisMatchStatus(comp) {
  var t = (comp && comp.status && comp.status.type) || {};
  if (t.completed === true || t.state === 'post') return 'FINISHED';
  if (t.state === 'in') return 'LIVE';
  return 'SCHEDULED';
}

function tennisPlayer(competitor) {
  var ath = (competitor && competitor.athlete) || {};
  var name = ath.displayName || ath.shortName || '';
  if (!name) return null; // doubles teams / empty slots carry no athlete — skip
  var sets = (competitor.linescores || []).map(function (ls) {
    return { g: ls.value == null ? null : Math.round(ls.value), tb: ls.tiebreak == null ? null : ls.tiebreak };
  });
  // ESPN keeps a player's id on the competitor, not on the athlete inside it.
  // An empty TBD slot has a negative placeholder there, which names nobody.
  var id = String(competitor.id == null ? '' : competitor.id);
  return {
    name: name,
    athleteId: /^\d+$/.test(id) ? id : null,
    shortOnly: !ath.displayName,
    seed: competitor.seed == null ? null : competitor.seed,
    winner: competitor.winner === true,
    sets: sets
  };
}

function normTennisMatch(comp) {
  var players = (comp.competitors || []).map(tennisPlayer);
  if (players.length !== 2 || !players[0] || !players[1]) return null; // singles only
  var round = comp.round || {};
  // ESPN marks some empty slots of a future draw as played: TBD v TBD,
  // finished. On 2 Jan 2027 that made the Australian Open read live 15 days
  // early and pushed Brisbane, the real next event, behind Adelaide.
  var empty = players.every(function (p) { return /^TBD$/i.test(p.name); });
  return {
    id: comp.id,
    roundId: Number(round.id) || 0,
    round: round.displayName || '',
    status: empty ? 'SCHEDULED' : tennisMatchStatus(comp),
    date: comp.date || comp.startDate || '',
    players: players
  };
}

// Group a singles grouping's matches into rounds, keep the latter stages (bounds
// the Firestore payload — a full 128-draw is ~127 matches per draw), and read the
// champion off the Final.
function buildTennisDraw(comps) {
  // Qualifying rounds live in the same grouping but carry HIGHER round ids than
  // the main Final (e.g. 11/12/14 vs Final=7), so they must be dropped before the
  // bracket/champion is read — otherwise "Qualifying Final" is mistaken for the
  // title match.
  var matches = (comps || []).map(normTennisMatch).filter(Boolean)
    .filter(function (m) { return !/qualif/i.test(m.round); });
  var byRound = {};
  matches.forEach(function (m) {
    if (!byRound[m.roundId]) byRound[m.roundId] = { id: m.roundId, name: m.round, matches: [] };
    byRound[m.roundId].matches.push(m);
  });
  var rounds = Object.keys(byRound).map(function (k) { return byRound[k]; })
    .sort(function (a, b) { return a.id - b.id; });
  var champion = null, runnerUp = null, finalStatus = '';
  var finalRound = rounds.filter(function (r) { return /^final$/i.test(r.name); })[0] || rounds[rounds.length - 1];
  if (finalRound && /final/i.test(finalRound.name) && finalRound.matches.length) {
    var fm = finalRound.matches[0];
    finalStatus = fm.status;
    if (fm.status === 'FINISHED') {
      var w = fm.players.filter(function (p) { return p.winner; })[0];
      var l = fm.players.filter(function (p) { return !p.winner; })[0];
      champion = w ? w.name : null;
      runnerUp = l ? l.name : null;
    }
  }
  // Counted over every round, before the slice: early rounds that are not
  // stored still show the event has started.
  var played = matches.filter(function (m) { return m.status === 'FINISHED' || m.status === 'LIVE'; }).length;
  return {
    rounds: rounds.slice(-5), // R16 → Final for a slam
    roundsTotal: rounds.length,
    played: played,
    champion: champion,
    runnerUp: runnerUp,
    finalStatus: finalStatus
  };
}

function normTennisEvent(event, tour) {
  var cls = classifyTennis(event && event.name, tour);
  if (cls.tier === 'other') return null; // ignore 250/500-level events
  var groupings = event.groupings || [];
  function drawFor(label) {
    var g = groupings.filter(function (gr) {
      return String((gr.grouping || {}).displayName || '').toLowerCase() === label;
    })[0];
    return g && (g.competitions || []).length ? buildTennisDraw(g.competitions) : null;
  }
  // A tour-specific match (China Open: WTA 1000, ATP 500) keeps only that
  // tour's draw, even when ESPN carries both in one event.
  var only = cls.tours && tour ? tour : null;
  var men = only === 'wta' ? null : drawFor("men's singles");
  var women = only === 'atp' ? null : drawFor("women's singles");
  tour = (men && women) ? 'combined' : (men ? 'ATP' : (women ? 'WTA' : 'combined'));
  return {
    id: event.id,
    name: event.name,
    tier: cls.tier,
    surface: cls.surface,
    tour: tour,
    startDate: event.date || '',
    draws: { men: men, women: women }
  };
}

// Collect classified tournaments across both tours, keyed by event id so a
// combined Slam (both draws in one event) isn't duplicated; merge a WTA-feed
// women's draw into an already-seen event when the id matches.
function collectTennis(atpEvents, wtaEvents) {
  var byId = {}, order = [];
  function add(tour, event) {
    var t = normTennisEvent(event, tour);
    if (!t) return;
    var key = t.id + '|' + t.tier; // one ESPN event can be two tiers
    if (byId[key]) {
      var ex = byId[key];
      if (!ex.draws.men && t.draws.men) ex.draws.men = t.draws.men;
      if (!ex.draws.women && t.draws.women) ex.draws.women = t.draws.women;
      ex.tour = (ex.draws.men && ex.draws.women) ? 'combined' : (ex.draws.men ? 'ATP' : 'WTA');
    } else {
      byId[key] = t;
      order.push(key);
    }
  }
  (atpEvents || []).forEach(function (e) { add('atp', e); });
  (wtaEvents || []).forEach(function (e) { add('wta', e); });
  return order.map(function (id) { return byId[id]; });
}

function tennisTournamentTiming(t) {
  var draws = [t.draws.men, t.draws.women].filter(Boolean);
  var anyLive = false, anyFinal = false, anyScheduled = false, lastDate = '', firstDate = '';
  draws.forEach(function (d) {
    (d.rounds || []).forEach(function (r) {
      r.matches.forEach(function (m) {
        if (m.status === 'LIVE') anyLive = true;
        if (m.status === 'FINISHED') anyFinal = true;
        if (m.status === 'SCHEDULED') anyScheduled = true;
        if (m.date && (!lastDate || m.date > lastDate)) lastDate = m.date;
        if (m.date && (!firstDate || m.date < firstDate)) firstDate = m.date;
      });
    });
    if (d.played > 0) anyFinal = true;
  });
  var completed = draws.length > 0 && draws.every(function (d) { return d.finalStatus === 'FINISHED'; });
  var status;
  if (anyLive) status = 'live';                        // a match is in progress
  else if (completed) status = 'completed';            // every draw's final is done
  else if (anyFinal && anyScheduled) status = 'live';  // mid-tournament (some played, some to come)
  else if (anyScheduled && !anyFinal) status = 'upcoming'; // draw posted, nothing played yet
  else if (anyFinal && !anyScheduled) status = 'completed';
  else status = 'upcoming';
  return { status: status, firstDate: firstDate, lastDate: lastDate, completed: completed };
}

function pickTennisTier(tournaments, tier, nowMs) {
  var list = tournaments.filter(function (t) { return t.tier === tier; });
  list.forEach(function (t) {
    var tm = tennisTournamentTiming(t);
    t.lastDate = tm.lastDate || t.startDate;
    t.firstDate = tm.firstDate || t.startDate;
    // No draw posted yet → decide by start date.
    // An event that has not started is upcoming whatever its placeholder draw
    // says (Basel and Ningbo showed as completed a week before their start).
    var starts = new Date(t.firstDate || t.startDate).getTime();
    if (starts > nowMs && !tm.firstDate) t.status = 'upcoming';
    else if (starts > nowMs && tm.status === 'completed') t.status = 'upcoming';
    else t.status = tm.status;
    if (t.status === 'upcoming' && t.startDate) {
      t.countdownDays = Math.max(0, Math.round((new Date(t.startDate).getTime() - nowMs) / 86400000));
    }
  });
  var live = list.filter(function (t) { return t.status === 'live'; });
  var upcoming = list.filter(function (t) { return t.status === 'upcoming'; })
    .sort(function (a, b) { return new Date(a.startDate) - new Date(b.startDate); });
  var completed = list.filter(function (t) { return t.status === 'completed'; })
    .sort(function (a, b) { return new Date(b.lastDate || b.startDate) - new Date(a.lastDate || a.startDate); });
  return {
    current: live[0] || upcoming[0] || null,
    // Every live event: Shanghai (ATP) and Wuhan (WTA) run the same week.
    live: live,
    next: upcoming[0] || null,
    recent: completed.slice(0, 2)
  };
}

// ── Projection: per-player win probability from ATP/WTA ranking points ────────
// The tennis analog of the FIFA Elo→logistic model. ESPN publishes current
// rankings with points; we map name→{rank,points} and turn a scheduled match
// into a win probability via a logistic on the LOG-points gap (ranking points
// are roughly log-distributed in skill terms). Capped 15–85% — even lopsided
// tennis matches rarely price beyond that over a single best-of-3/5. A model
// for framing, never advice; only attached to not-yet-finished matches so it is
// never applied with hindsight to a known result.
async function espnTennisRankings(tour) {
  var url = ESPN_TENNIS + '/' + tour + '/rankings';
  var res = await fetchRetry(url, {
    headers: { 'accept': 'application/json', 'user-agent': 'BobDailyBriefing/1.0' }
  }, 'ESPN tennis rankings ' + tour);
  if (!res.ok) throw new Error('ESPN tennis rankings ' + tour + ' ' + res.status);
  return res.json();
}

function tennisRatingMap(json) {
  var map = {};
  var lists = (json && json.rankings) || [];
  // Singles only — skip doubles / race-to-finals lists so their points don't leak in.
  lists.filter(function (l) { return !/doubles|race/i.test(l.name || ''); }).forEach(function (lst) {
    (lst.ranks || []).forEach(function (e) {
      var ath = e.athlete;
      var name = (typeof ath === 'string') ? ath : (ath && ath.displayName);
      if (!name || e.points == null) return;
      if (!map[name] || e.current < map[name].rank) map[name] = { rank: e.current, points: e.points };
    });
  });
  return map;
}

// ESPN's rankings came back empty for both tours from 2 Jan 2027, with a normal
// HTTP 200, so every rank and new pick left the page with nothing saying why.
// Each good read is saved (briefings-bob/sports-tennis-rankings) and used while
// ESPN sends none, for three weeks: rankings move weekly, so older ones would
// misjudge players. A full list is about 150 names; a stub is not a list.
var TENNIS_RANKS_KEPT_DAYS = 21, TENNIS_RANKS_LEAST = 50;
function settleTennisRanks(saved, fresh, nowIso) {
  var out = { maps: {}, rankings: {}, save: {} };
  ['atp', 'wta'].forEach(function (tour) {
    var now = (fresh && fresh[tour]) || {}, old = (saved && saved[tour]) || {}, map = {};
    if (Object.keys(now).length >= TENNIS_RANKS_LEAST) {
      out.maps[tour] = now;
      out.rankings[tour] = { state: 'live', asOf: nowIso };
      out.save[tour] = { asOf: nowIso, ranks: JSON.stringify(now) };
      return;
    }
    var age = Date.parse(nowIso) - Date.parse(old.asOf);
    if (age >= 0 && age <= TENNIS_RANKS_KEPT_DAYS * 86400000) {
      try { map = JSON.parse(old.ranks) || {}; } catch (e) { map = {}; }
    }
    out.maps[tour] = map;
    out.rankings[tour] = { state: Object.keys(map).length ? 'kept' : 'none', asOf: old.asOf || '' };
  });
  return out;
}
async function tennisRanks(db, fresh, dryRun, nowIso) {
  var ref = db && db.collection(COLL).doc('sports-tennis-rankings'), saved = null;
  if (ref) {
    try { var snap = await ref.get(); saved = snap.exists ? snap.data() : null; }
    catch (e) { console.warn('saved tennis rankings unavailable:', e.message || e); }
  }
  var ranks = settleTennisRanks(saved, fresh, nowIso);
  // Merged by tour, so a tour ESPN left out keeps its last good list.
  if (ref && !dryRun && Object.keys(ranks.save).length) {
    try { await ref.set(ranks.save, { merge: true }); }
    catch (e) { console.warn('tennis rankings not saved:', e.message || e); }
  }
  console.log('Tennis rankings: ' + ['atp', 'wta'].map(function (t) {
    return t.toUpperCase() + ' ' + ranks.rankings[t].state + ' (' + Object.keys(ranks.maps[t]).length + ' players, ' + (ranks.rankings[t].asOf || 'never read').slice(0, 10) + ')';
  }).join(', ') + '.');
  return ranks;
}
// No usable list at all for a tour: no ranks and no new picks, so not fine.
function tennisRanksIssue(rankings) {
  var gone = ['atp', 'wta'].filter(function (t) { return rankings[t].state === 'none'; });
  if (!gone.length) return '';
  var since = gone.map(function (t) { return rankings[t].asOf; }).filter(Boolean).sort()[0];
  return 'no ' + gone.map(function (t) { return t.toUpperCase(); }).join(' or ') + ' rankings from ESPN' + (since ? ' since ' + since.slice(0, 10) : '') + ', so no new picks there';
}

function tennisWinProb(ptsA, ptsB) {
  if (!ptsA || !ptsB) return null;
  var p = 1 / (1 + Math.exp(-0.5 * (Math.log(ptsA) - Math.log(ptsB))));
  return Math.max(0.15, Math.min(0.85, p));
}

function tennisProjTag(edge) {
  var e = Math.abs(edge); // |p − 0.5|
  if (e < 0.06) return 'Toss-up';
  if (e < 0.14) return 'Lean';
  if (e < 0.24) return 'Moderate';
  return 'Strong';
}

function enrichTennisDraw(draw, map,nowIso=new Date().toISOString()) {
  if (!draw || !map) return;
  (draw.rounds || []).forEach(function (r) {
    r.matches.forEach(function (m) {
      (m.players || []).forEach(function (p) {
        var info = map[p.name];
        if (info) { p.rank = info.rank; p.points = info.points; }
      });
      delete m.proj;
      if (m.status !== 'SCHEDULED' || !Trust.before(nowIso,m.date)) return;
      var a = (m.players || [])[0], b = (m.players || [])[1];
      if (!a || !b || !a.points || !b.points) return;
      var pa = tennisWinProb(a.points, b.points);
      if (pa == null) return;
      m.proj = {
        a: Math.round(pa * 1000) / 1000,
        favorite: (pa >= 0.5 ? a.name : b.name),
        favPct: Math.round(Math.max(pa, 1 - pa) * 100),
        tag: tennisProjTag(pa - 0.5)
      };
    });
  });
}

// Scores read from the winner's side ("6-4 3-6 7-6(5)"); an unfinished match
// reads from the first player's side.
function tennisScoreLine(players, fromIdx) {
  var a = players[fromIdx], b = players[1 - fromIdx];
  var n = Math.max((a.sets || []).length, (b.sets || []).length), parts = [];
  for (var i = 0; i < n; i++) {
    var x = (a.sets || [])[i] || {}, y = (b.sets || [])[i] || {};
    if (x.g == null || y.g == null) continue;
    var tb = (x.tb != null && y.tb != null) ? '(' + Math.min(x.tb, y.tb) + ')' : '';
    parts.push(x.g + '-' + y.g + tb);
  }
  return parts.join(' ');
}

var TENNIS_TIER_LABEL = { slam: 'Grand Slam', masters1000: '1000', tour500: '500', other: '' };

// Every singles match of each followed player across both feeds and all
// events: last results, the next match with a ranking-points projection, and
// a 150-day record. Pure: events in, rows out.
function buildFollowedPlayers(atpEvents, wtaEvents, follows, atpMap, wtaMap, nowMs) {
  var want = {};
  (follows || []).forEach(function (n) { want[String(n).toLowerCase()] = n; });
  var rows = {};
  // The draw decides the tour: a Slam's women's draw rides in the ATP feed too.
  function scan(events) {
    (events || []).forEach(function (event) {
      (event.groupings || []).forEach(function (g) {
        var label = String((g.grouping || {}).displayName || '').toLowerCase();
        if (!/singles/.test(label)) return;
        var tour = /women/.test(label) ? 'wta' : 'atp', map = (tour === 'wta' ? wtaMap : atpMap) || {};
        var cls = classifyTennis(event && event.name, tour);
        (g.competitions || []).forEach(function (comp) {
          var m = normTennisMatch(comp);
          if (!m) return;
          m.players.forEach(function (p, idx) {
            var key = want[p.name.toLowerCase()];
            if (!key) return;
            var opp = m.players[1 - idx], me = map[p.name] || {}, them = map[opp.name] || {};
            var row = rows[key] || (rows[key] = { name: key, tour: tour.toUpperCase(), rank: me.rank || null, points: me.points || null,
              filipino: TENNIS_FILIPINO.indexOf(key) >= 0, matches: [] });
            if (!row.rank && me.rank) { row.rank = me.rank; row.points = me.points; }
            var item = { id: m.id, event: event.name || '', eventId: event.id, tier: TENNIS_TIER_LABEL[cls.tier] || '',
              round: m.round, date: m.date, status: m.status, opponent: opp.name, oppRank: them.rank || null };
            if (m.status === 'FINISHED') {
              item.won = p.winner === true;
              item.score = tennisScoreLine(m.players, item.won ? idx : 1 - idx);
            } else if (m.status === 'LIVE') {
              item.score = tennisScoreLine(m.players, idx);
            } else if (me.points && them.points && Date.parse(m.date) > nowMs) {
              var pr = tennisWinProb(me.points, them.points);
              item.proj = { pct: Math.round(pr * 100), tag: tennisProjTag(pr - 0.5) };
            }
            if (!row.matches.some(function (x) { return x.id === item.id; })) row.matches.push(item);
          });
        });
      });
    });
  }
  scan(atpEvents);
  scan(wtaEvents);
  return (follows || []).map(function (name) {
    var row = rows[name] || { name: name, tour: '', rank: null, points: null, filipino: TENNIS_FILIPINO.indexOf(name) >= 0, matches: [] };
    var done = row.matches.filter(function (x) { return x.status === 'FINISHED'; }).sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
    var ahead = row.matches.filter(function (x) { return x.status !== 'FINISHED'; }).sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); });
    return { name: row.name, tour: row.tour, rank: row.rank, points: row.points, filipino: row.filipino,
      recent: done.slice(0, 6), live: ahead.filter(function (x) { return x.status === 'LIVE'; })[0] || null,
      next: ahead.filter(function (x) { return x.status === 'SCHEDULED' && Date.parse(x.date) > nowMs - 6 * 3600000; })[0] || null,
      record: { won: done.filter(function (x) { return x.won; }).length, lost: done.filter(function (x) { return !x.won; }).length },
      form: done.slice(0, 5).map(function (x) { return x.won ? 'W' : 'L'; }).join('') };
  });
}

async function fetchTennisModule(db, dryRun, feed) {
  var now = new Date();
  var dates = dateKeyUtc(shiftedDate(now, -150)) + '-' + dateKeyUtc(shiftedDate(now, 90));
  var results = await Promise.all([
    espnTennis('atp', dates).catch(function (e) { console.warn('ATP fetch failed:', e.message || e); return null; }),
    espnTennis('wta', dates).catch(function (e) { console.warn('WTA fetch failed:', e.message || e); return null; }),
    espnTennisRankings('atp').catch(function (e) { console.warn('ATP rankings failed:', e.message || e); return null; }),
    espnTennisRankings('wta').catch(function (e) { console.warn('WTA rankings failed:', e.message || e); return null; })
  ]);
  var atp = (results[0] && results[0].events) || [];
  var wta = (results[1] && results[1].events) || [];
  if (!atp.length && !wta.length) throw new Error('ESPN tennis returned no events for ' + dates + '.');
  if (feed) feed.matches = tennisFeedMatches(atp.concat(wta));
  var tournaments = collectTennis(atp, wta);
  var ranks = await tennisRanks(db, { atp: tennisRatingMap(results[2]), wta: tennisRatingMap(results[3]) }, dryRun, now.toISOString());
  var atpMap = ranks.maps.atp, wtaMap = ranks.maps.wta;
  tournaments.forEach(function (t) {
    enrichTennisDraw(t.draws.men, atpMap);
    enrichTennisDraw(t.draws.women, wtaMap);
  });
  var nowMs = now.getTime();
  var followed = buildFollowedPlayers(atp, wta, TENNIS_FOLLOW_PLAYERS, atpMap, wtaMap, nowMs);
  var slam = pickTennisTier(tournaments, 'slam', nowMs);
  var masters = pickTennisTier(tournaments, 'masters1000', nowMs);
  var tour500 = pickTennisTier(tournaments, 'tour500', nowMs);
  var phase = (slam.current && slam.current.status === 'live') ? 'grand slam live'
    : (masters.current && masters.current.status === 'live') ? 'masters 1000 live'
    : (tour500.current && tour500.current.status === 'live') ? 'atp/wta 500 live'
    : 'between events';
  var generatedAt = new Date().toISOString();
  return {
    enabled: true,
    kind: 'tennis',
    title: 'Tennis — Majors & Masters',
    phase: phase,
    provider: 'ESPN tennis feed',
    providerNote: 'ATP and WTA singles draws for the Grand Slams, Masters 1000 and 500 events, from ESPN\'s public tennis feed. Brackets and scores are reconstructed round-by-round. Scheduled matches carry a win-probability projection derived from current ATP/WTA ranking points (a logistic model capped 15–85%) — framing, not advice.',
    asOf: phtDateKey(),
    generatedAt: generatedAt,
    refreshAttemptedAt: generatedAt,
    lastSuccessfulAt: generatedAt,
    refreshStatus: 'ok',
    fallback: false,
    staleAfterHours: (phase === 'between events') ? 168 : 12,
    rankings: ranks.rankings,
    issue: tennisRanksIssue(ranks.rankings),
    tiers: { slam: slam, masters: masters, tour500: tour500 },
    followed: followed
  };
}

function buildTennisModule() {
  var m = emptyModule(
    'tennis',
    'Tennis — Majors & Masters',
    'feed unavailable',
    'ESPN tennis feed',
    'Tennis data is temporarily unavailable. The refresh job will keep the last good snapshot when one exists.'
  );
  m.tiers = {
    slam: { current: null, next: null, recent: [] },
    masters: { current: null, next: null, recent: [] },
    tour500: { current: null, next: null, recent: [] }
  };
  return m;
}

function tennisModuleHasData(mod) {
  if (!mod || !mod.tiers) return false;
  return ['slam', 'masters', 'tour500'].some(function (k) {
    var tier = mod.tiers[k] || {};
    return tier.current || (tier.recent && tier.recent.length);
  });
}

// ── Projection journal — forward-accumulating Brier/accuracy scoreboard ───────
// The tennis analog of the miro journal. The projection uses TODAY's rankings,
// so past predictions can't be reconstructed point-in-time without hindsight;
// instead each scheduled-match projection is LOCKED the first time it is seen
// and SCORED once the match finishes. State persists across daily runs in
// briefings-bob/sports-tennis-journal; only compact stats ride in the daily doc.
function collectTennisMatches(mod) {
  var out = {}, order = [];
  var tiers = (mod && mod.tiers) || {};
  ['slam', 'masters', 'tour500'].forEach(function (tk) {
    var tier = tiers[tk] || {};
    var events = [];
    if (tier.current) events.push(tier.current);
    (tier.live || []).forEach(function (t) { if (events.indexOf(t) < 0) events.push(t); });
    if (tier.next && (!tier.current || tier.next.id !== tier.current.id)) events.push(tier.next);
    (tier.recent || []).forEach(function (e) { events.push(e); });
    events.forEach(function (t) {
      ['men', 'women'].forEach(function (tour) {
        var draw = t.draws && t.draws[tour];
        if (!draw) return;
        (draw.rounds || []).forEach(function (r) {
          r.matches.forEach(function (m) {
            if (!m.id || out[m.id]) return;
            out[m.id] = { id: m.id, tournament: t.name, tier: tk, tour: tour, surface: t.surface || null, format: tk === 'slam' && tour === 'men' ? 5 : 3, round: m.round, status: m.status, date:m.date, players: m.players || [], proj: m.proj || null };
            order.push(m.id);
          });
        });
      });
    });
  });
  return order.map(function (id) { return out[id]; });
}

// Every singles match ESPN sent, on the page or not. The page keeps the last two
// finished tournaments of a tier: on 1 Nov 2026 Basel, Vienna and Tokyo ended
// together, Tokyo dropped off, and the pick on its final was never scored.
function tennisFeedMatches(events) {
  var out = {};
  (events || []).forEach(function (e) {
    (e.groupings || []).forEach(function (g) {
      (g.competitions || []).forEach(function (c) {
        var m = normTennisMatch(c);
        if (m && m.id && !out[m.id]) out[m.id] = m;
      });
    });
  });
  return Object.keys(out).map(function (k) { return out[k]; });
}
// Accents, capitals and word order do not make a different player.
function tennisNameKey(name) {
  return String(name || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().split(/[^\p{L}]+/u).filter(Boolean).sort().join(' ');
}
// Match by stable identity across name changes and reversed draw order.
// A shortened name alone cannot establish that a player withdrew.
function tennisPair(pick, players) {
  if (players?.length !== 2 || players.some(p => !p?.name || /^TBD$/i.test(p.name))) return 'unknown';
  const ids = [pick.idA, pick.idB], names = [pick.playerA, pick.playerB];
  const matches = (i, p) => ids[i] && p.athleteId
    ? String(ids[i]) === String(p.athleteId)
    : tennisNameKey(names[i]) === tennisNameKey(p.name);
  const direct = matches(0, players[0]) && matches(1, players[1]);
  const reversed = matches(0, players[1]) && matches(1, players[0]);
  if (direct && reversed) return 'unknown';
  if (direct || reversed) return direct ? 'same' : 'reversed';
  if (ids.every(Boolean) && players.every(p => p.athleteId)) return 'changed';
  const abbreviated = name => tennisNameKey(name).split(' ').some(word => word.length < 2) || !String(name).trim().includes(' ');
  if (players.some(p => p.shortOnly || abbreviated(p.name)) || names.some(abbreviated)) return 'unknown';
  // With no ids, treat a possible spelling correction as inconclusive.
  const sharesName = (a, b) => tennisNameKey(a).split(' ').some(word => tennisNameKey(b).split(' ').includes(word));
  return players.some(p => !names.some(n => sharesName(n, p.name))) ? 'changed' : 'unknown';
}

function scoreTennisRow(pr, winner) {
  var outcomeA = (winner === pr.playerA) ? 1 : 0;
  var pA = Math.max(0.01, Math.min(0.99, pr.pA));
  pr.resolved = true;
  pr.winner = winner;
  pr.correct = (pr.favorite === winner);
  pr.brier = Math.round(Math.pow(pA - outcomeA, 2) * 1e4) / 1e4;
  pr.logLoss = Math.round((-(outcomeA * Math.log(pA) + (1 - outcomeA) * Math.log(1 - pA))) * 1e4) / 1e4;
}
// A pick with no start time is archived without one and stays out of the accuracy.
var TENNIS_ARCHIVE_COLS = ['id', 'tournament', 'tier', 'tour', 'round', 'playerA', 'playerB', 'pA', 'favorite', 'favPct', 'tag', 'firstSeen', 'utcDate', 'winner', 'resolvedAt', 'idA', 'idB', 'context'];
function unpackTennisRows(text) {
  return unpackRows(text, TENNIS_ARCHIVE_COLS).map(function (p) { scoreTennisRow(p, p.winner); return p; });
}
function buildTennisJournal(prior, matches, nowIso) {
  var preds = {}, archived = unpackTennisRows(prior && prior.archive), inArchive = {};
  archived.forEach(function (p) { inArchive[p.id] = true; });
  var priorPreds = (prior && prior.preds) || {};
  Object.keys(priorPreds).forEach(function (k) { preds[k] = Object.assign({},priorPreds[k]); });
  (matches || []).forEach(function (m) {
    var finished = m.status === 'FINISHED';
    var old = preds[m.id];
    const pairing = old && !old.resolved ? tennisPair(old, m.players) : null;
    if (pairing === 'unknown') {
      old.identityUnverified = true;
      return;
    }
    if (pairing) delete old.identityUnverified;
    if (pairing === 'changed') {
      // Kept as a record of its own, never scored, so the slot is free for a
      // pick on the match that will be played.
      var n = 1;
      while (preds[m.id + '-replaced-' + n]) n++;
      old.id = m.id + '-replaced-' + n;
      old.notPlayed = nowIso;
      old.playedInstead = m.players[0].name + ' v ' + m.players[1].name;
      preds[old.id] = old;
      delete preds[m.id];
    }
    if (!preds[m.id] && !inArchive[m.id] && m.status==='SCHEDULED' && Trust.before(nowIso,m.date) && m.proj && Trust.probability(m.proj.a)) {
      preds[m.id] = {
        id: m.id, tournament: m.tournament, tier: m.tier, tour: m.tour, round: m.round,
        playerA: (m.players[0] || {}).name, playerB: (m.players[1] || {}).name,
        idA: m.players[0]?.athleteId || null, idB: m.players[1]?.athleteId || null,
        context: JSON.stringify({ version: 'tennis-points-v1', surface: m.surface, bestOf: m.format,
          pointsA: m.players[0]?.points, pointsB: m.players[1]?.points }),
        pA: m.proj.a, favorite: m.proj.favorite, favPct: m.proj.favPct, tag: m.proj.tag,
        firstSeen: nowIso, utcDate:m.date, resolved: false
      };
    }
    var existing=preds[m.id];
    if(existing && !existing.utcDate && m.date)existing.utcDate=m.date;
    if (existing && pairing && pairing !== 'changed') {
      const order = pairing === 'same' ? m.players : [m.players[1], m.players[0]];
      if (!existing.idA && order[0].athleteId) existing.idA = order[0].athleteId;
      if (!existing.idB && order[1].athleteId) existing.idB = order[1].athleteId;
      if (finished && Trust.before(existing.firstSeen,m.date) && order.filter(p => p.winner).length === 1) {
        const winner = order[0].winner ? existing.playerA : existing.playerB;
        scoreTennisRow(existing, winner);
        existing.resolvedAt = nowIso;
      }
    }
  });
  var live = Object.keys(preds).map(function (k) { return preds[k]; }), all = archived.concat(live);
  var resolved = all.filter(function (p) { return p.resolved && Trust.before(p.firstSeen,p.utcDate); });
  var decisive = resolved.filter(function (p) { return p.tag === 'Moderate' || p.tag === 'Strong'; });
  function acc(list) { return list.length ? Math.round(list.filter(function (p) { return p.correct; }).length / list.length * 100) : null; }
  function mean(list, f) { return list.length ? list.reduce(function (a, p) { return a + f(p); }, 0) / list.length : null; }
  var brier = mean(resolved, function (p) { return p.brier; });
  var logLoss = mean(resolved, function (p) { return p.logLoss; });
  var byTag = ['Toss-up', 'Lean', 'Moderate', 'Strong'].map(function (tag) {
    var l = resolved.filter(function (p) { return p.tag === tag; });
    return { tag: tag, n: l.length, accuracy: acc(l),
      expected: l.length ? Math.round(mean(l, p => Math.max(p.pA ?? p.pHome, 1 - (p.pA ?? p.pHome))) * 1000) / 10 : null };
  }).filter(function (r) { return r.n > 0; });
  var recent = resolved.slice().sort(function (a, b) { return String(b.resolvedAt).localeCompare(String(a.resolvedAt)); }).slice(0, 8)
    .map(function (p) { return { tournament: p.tournament, round: p.round, favorite: p.favorite, favPct: p.favPct, tag: p.tag, winner: p.winner, correct: p.correct }; });
  var stats = {
    resolved: resolved.length,
    pending: all.filter(function(p){return !p.resolved && !p.notPlayed && Trust.before(p.firstSeen,p.utcDate);}).length,
    identityUnverified: live.filter(p => p.identityUnverified).length,
    notPlayed: all.filter(function(p){return !!p.notPlayed;}).length,
    timingExcluded:all.filter(function(p){return !p.notPlayed && !Trust.before(p.firstSeen,p.utcDate);}).length,
    accuracy: acc(resolved),
    decisive: decisive.length,
    decisiveCorrect: decisive.filter(p => p.correct).length,
    decisiveAccuracy: acc(decisive),
    brier: brier == null ? null : Math.round(brier * 1e4) / 1e4,
    baselineBrier: 0.25,
    brierSkill: brier == null ? null : Math.round((0.25 - brier) * 1e4) / 1e4,
    logLoss: logLoss == null ? null : Math.round(logLoss * 1e4) / 1e4,
    byTag: byTag,
    recent: recent
  };
  var split = splitJournal(live);
  return { preds: split.keep, archive: split.older.length ? packRows(archived.concat(split.older), TENNIS_ARCHIVE_COLS) : (prior && prior.archive) || '', stats: stats, updatedAt: nowIso };
}

// Picks are made only for matches on the page; feed (every match ESPN sent, no
// chances attached) settles the open ones whose tournament has left it. Scored
// picks are not looked at again, so the record does not shift by itself.
async function updateTennisJournal(db, module, dryRun, feed) {
  var nowIso = new Date().toISOString();
  var matches = collectTennisMatches(module), shown = {};
  matches.forEach(function (m) { shown[m.id] = true; });
  var prior = null;
  if (db) {
    try {
      var snap = await db.collection(COLL).doc('sports-tennis-journal').get();
      if (snap.exists) prior = snap.data() || null;
    } catch (e) { throw new Error('Tennis journal unavailable; retaining prior snapshot: '+(e.message || e)); }
  }
  var saved = (prior && prior.preds) || {};
  matches = matches.concat((feed || []).filter(function (m) { return !shown[m.id] && saved[m.id] && !saved[m.id].resolved; }));
  var journal = buildTennisJournal(prior, matches, nowIso);
  if (db && !dryRun) {
    try { await db.collection(COLL).doc('sports-tennis-journal').set(journal); }
    catch (e) { throw new Error('Tennis journal write failed; retaining prior snapshot: '+(e.message || e)); }
  }
  module.projectionJournal = journal.stats; // compact stats only in the daily doc
  console.log('Tennis journal: ' + journal.stats.resolved + ' scored, ' + journal.stats.pending + ' pending, ' + journal.stats.notPlayed + ' not played' +
    (journal.stats.accuracy != null ? ', ' + journal.stats.accuracy + '% overall / ' + (journal.stats.decisiveAccuracy == null ? '—' : journal.stats.decisiveAccuracy + '%') + ' decisive' : '') + '.');
  return journal.stats;
}

// ── Boxing & UFC (lane 4) — Polymarket, see combat.js ─────────────────────────
function buildCombatModule() {
  var m = emptyModule('combat', 'Boxing & UFC', 'feed unavailable', 'Polymarket',
    'Fight data is temporarily unavailable. The refresh job keeps the last good snapshot when one exists.');
  m.cards = []; m.boxing = []; m.results = []; m.record = null;
  return m;
}
function combatModuleHasData(mod) {
  return !!mod && ((mod.cards || []).length > 0 || (mod.boxing || []).length > 0 || (mod.results || []).length > 0);
}
function combatRecord(stats){
  return {scored:stats.scored,favouritesWon:stats.favouritesWon,brier:stats.brier,
    ...(stats.bySport ? {bySport:stats.bySport, legacyPrices:stats.legacyPrices, overdue:stats.overdue} : {}),
    unverifiedResults:stats.unverifiedResults,timingExcluded:stats.timingExcluded,noWinner:stats.noWinner};
}
async function fetchCombatModule(db, dryRun) {
  var now = new Date(), nowIso = now.toISOString();
  var prior = null;
  if (db) {
    try { var snap = await db.collection(COLL).doc('sports-combat-journal').get(); prior = snap.exists ? snap.data() : null; }
    catch (e) { throw new Error('Combat journal read failed: ' + e.message); }
  }
  var fights = await fetchCombatFights(fetch, now, overdueFights(prior, now.getTime()));
  if (!fights.length) throw new Error('Polymarket returned no boxing or UFC fights.');
  var journal = buildCombatJournal(prior, fights, nowIso);
  if (db && !dryRun) {
    try { await db.collection(COLL).doc('sports-combat-journal').set(journal); }
    catch (e) { throw new Error('Combat journal write failed: ' + e.message); }
  }
  var view = buildCombatView(fights, now.getTime());
  return {
    enabled: true, kind: 'combat', title: 'Boxing & UFC',
    phase: view.cards.length || view.boxing.length ? 'fights ahead' : 'quiet week',
    provider: 'Polymarket',
    providerNote: 'Fights and chances from Polymarket, one market per fight. A chance shows only when the market has traded or holds real orders; an empty book reads 50/50 and says nothing. Polymarket lists most UFC cards but only some boxing, so Filipino fights in Asia are often missing. Access to Polymarket may be restricted where you are; the figures here are read-only.',
    asOf: phtDateKey(), generatedAt: nowIso, refreshAttemptedAt: nowIso, lastSuccessfulAt: nowIso,
    refreshStatus: 'ok', fallback: false, staleAfterHours: 36,
    issue: combatIssue(journal, now.getTime()),
    cards: view.cards, boxing: view.boxing, results: journal.stats.recent,
    record:combatRecord(journal.stats)
  };
}

// ── Lane preservation guards ─────────────────────────────────────────────────
// All lanes share ONE Firestore doc, but a module-scoped run (--module tennis)
// only builds its own lane — every other lane has to be carried forward from the
// previous doc. On 2026-08-01 the scheduled 08:00 tennis run fired before the
// machine's network was up: the prev-doc read threw (DNS), nothing was carried
// forward, and the write went ahead with a tennis-only doc. That silently erased
// NBA, the then PBA lane and the FIFA archive, and every later run inherited the loss.
// The World Cup left this list on 18 Nov 2026 (wantsWorldCup): a lane listed
// here is pulled back from earlier docs when a run lacks it.
var LANE_KEYS = ['nba', 'tennis', 'combat'];
var LANE_LOOKBACK_DAYS = 21;

// ── Per-lane feed health ─────────────────────────────────────────────────────
// One 'sports' health record used to cover every lane, and a lane that failed
// but kept its last good snapshot still counted as ok. ESPN refused the NBA
// date range from 16 Sep to 6 Oct 2026 and the app's Feeds strip said Sports was
// fine for all three weeks. So each scheduled lane a run asked for gets its own
// record (feeds sports-nba, sports-tennis): ok only when that lane
// refreshed, failed with its error when it fell back. The paused World Cup lane
// has no schedule, so it has no record.
var HEALTH_LANES = ['nba', 'tennis', 'combat'];
function laneHealth(doc, wants) {
  return HEALTH_LANES.filter(function (key) { return wants(key); }).map(function (key) {
    var mod = (doc && doc.modules && doc.modules[key]) || {};
    var ok = mod.refreshStatus === 'ok';
    // A lane that answered but has visibly stopped (combatIssue, or no usable
    // tennis rankings) is not fine.
    if (ok && mod.issue) return { feed: 'sports-' + key, status: 'partial', stage: 'results', message: String(mod.issue) };
    return {
      feed: 'sports-' + key,
      status: ok ? 'ok' : 'failed',
      stage: ok ? null : (mod.refreshStatus === 'fallback' ? 'fetch (kept last good data)' : 'fetch'),
      message: ok ? '' : String(mod.refreshError || mod.setupNote || mod.providerNote || 'refresh failed')
    };
  });
}
// A run that stops before writing: every lane it was asked for failed with it.
async function recordLanesFailed(db, stage, message) {
  var asked = HEALTH_LANES.filter(function (key) { return wantsModule(key); });
  for (var h = 0; h < asked.length; h++) {
    await recordRunHealth(db, 'sports-' + asked[h], {
      status: 'failed', stage: stage, message: message, durationMs: Date.now() - SPORTS_RUN_STARTED
    });
  }
}

function laneValue(docData, key) {
  if (!docData) return null;
  return key === 'worldcup' ? (docData.worldCup || null) : ((docData.modules || {})[key] || null);
}

function setLane(docData, key, value) {
  if (key === 'worldcup') { docData.worldCup = value; return; }
  docData.modules = docData.modules || {};
  docData.modules[key] = value;
}

function moduleHasData(key, mod) {
  if (!mod) return false;
  if (key === 'tennis') return tennisModuleHasData(mod);
  if (key === 'combat') return combatModuleHasData(mod);
  if (key === 'worldcup') return (mod.matches || []).length > 0;
  return (mod.matches || []).length > 0 || (mod.standings || []).length > 0 || (mod.upcoming || []).length > 0;
}

// Lanes this run neither refreshed nor carried forward — i.e. lanes that would
// vanish from the tab if we wrote the doc as it stands.
function lanesMissing(doc, isRequested) {
  return LANE_KEYS.filter(function (key) {
    return !isRequested(key) && !moduleHasData(key, laneValue(doc, key));
  });
}

function shiftDateKey(dateKey, days) {
  var d = new Date(dateKey + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// Walk back day by day for any lane the previous doc could not supply, so one
// bad write self-heals on the next run instead of persisting forever.
async function recoverLanes(db, doc, dateKey, lanes, maxDays) {
  var pending = lanes.slice();
  for (var back = 1; back <= maxDays && pending.length; back++) {
    var key = shiftDateKey(dateKey, -back);
    var snap = await db.collection(COLL).doc('sports-' + key).get();
    if (!snap.exists) continue;
    var data = snap.data() || {};
    pending = pending.filter(function (lane) {
      var value = laneValue(data, lane);
      if (!moduleHasData(lane, value)) return true;
      setLane(doc, lane, value);
      console.log('Lane recovery: restored ' + lane + ' from sports-' + key + '.');
      return false;
    });
  }
  return pending;
}

function buildForwardModules(reason) {
  var modules = {};
  if (wantsModule('nba')) modules.nba = buildNbaModule();
  if (wantsModule('tennis')) modules.tennis = buildTennisModule();
  if (wantsModule('combat')) modules.combat = buildCombatModule();
  if (wantsModule('all')) {
    if (!modules.nba) modules.nba = buildNbaModule();
    if (!modules.tennis) modules.tennis = buildTennisModule();
    if (!modules.combat) modules.combat = buildCombatModule();
  }
  Object.keys(modules).forEach(function (k) {
    modules[k].setupNote = reason || '';
  });
  return modules;
}

function initAdmin() {
  var keyPaths = [
    join(__dirname, 'serviceAccountKey.json'),
    join(__radar, 'serviceAccountKey.json')
  ];
  var keyPath = keyPaths.find(function (p) { return existsSync(p); });
  if (keyPath) {
    var sa = JSON.parse(readFileSync(keyPath, 'utf8'));
    initializeApp({ credential: cert(sa), projectId: PROJECT_ID });
    console.log('firebase-admin: using ' + keyPath);
  } else {
    initializeApp({ credential: applicationDefault(), projectId: PROJECT_ID });
    console.log('firebase-admin: using application default credentials');
  }
  _sportsDb = getFirestore();
  return _sportsDb;
}

function mergeConcurrentSportsDoc(incoming, existing, requestedLanes) {
  var merged = Object.assign({}, incoming, {
    modules: Object.fromEntries(Object.entries((incoming && incoming.modules) || {}).filter(function (pair) { return LANE_KEYS.indexOf(pair[0]) >= 0; })) // retired lanes (PBA) drop out
  });
  var requested = requestedLanes || [];
  LANE_KEYS.forEach(function (lane) {
    if (requested.indexOf(lane) >= 0) return;
    var current = laneValue(existing, lane);
    if (moduleHasData(lane, current)) setLane(merged, lane, current);
  });
  merged.sports = LANE_KEYS.filter(function (lane) {
    return moduleHasData(lane, laneValue(merged, lane));
  });
  return merged;
}

async function writeDoc(db, dateKey, doc) {
  var docRef = db.collection(COLL).doc('sports-' + dateKey);
  var pointerRef = db.collection(COLL).doc('sports-latest');
  var requested = SELECTED_MODULES.indexOf('all') >= 0 ? LANE_KEYS.slice() : SELECTED_MODULES.slice();
  return db.runTransaction(async function (tx) {
    var currentSnap = await tx.get(docRef);
    var merged = mergeConcurrentSportsDoc(doc, currentSnap.exists ? currentSnap.data() : null, requested);
    tx.set(docRef, merged);
    tx.set(pointerRef, { value: dateKey });
    return merged;
  });
}

function scheduleReadiness(history, moduleName, minimumDistinctDays) {
  minimumDistinctDays = minimumDistinctDays || 3;
  var days = {};
  (history || []).forEach(function (run) {
    var status = run && run.modules && run.modules[moduleName];
    if (!status || status.refreshStatus !== 'ok' || !run.completedAt) return;
    var day = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit'
    }).format(new Date(run.completedAt));
    days[day] = true;
  });
  var successfulDays = Object.keys(days).sort();
  return {
    ready: successfulDays.length >= minimumDistinctDays,
    successfulDays: successfulDays,
    requiredDays: minimumDistinctDays,
    remainingDays: Math.max(0, minimumDistinctDays - successfulDays.length)
  };
}

function recordRunHistory(doc) {
  var historyPath = join(__dirname, 'run-history.json');
  var history = [];
  try {
    if (existsSync(historyPath)) history = JSON.parse(readFileSync(historyPath, 'utf8'));
    if (!Array.isArray(history)) history = [];
  } catch (e) {
    console.warn('run history read failed; starting a new local history:', e.message || e);
    history = [];
  }
  var modules = {};
  Object.keys((doc && doc.modules) || {}).forEach(function (key) {
    var mod = doc.modules[key] || {};
    var requested = wantsModule(key);
    modules[key] = {
      refreshStatus: requested ? (mod.refreshStatus || 'unknown') : 'not-requested',
      lastSuccessfulAt: mod.lastSuccessfulAt || mod.generatedAt || '',
      matches: (mod.matches || []).length,
      standings: (mod.standings || []).length
    };
  });
  history.push({
    completedAt: new Date().toISOString(),
    requestedModules: SELECTED_MODULES.slice(),
    modules: modules
  });
  writeFileSync(historyPath, JSON.stringify(history.slice(-90), null, 2));
  Object.keys(modules).forEach(function (key) {
    var readiness = scheduleReadiness(history, key, 3);
    console.log('Schedule gate ' + key + ': ' + readiness.successfulDays.length + '/3 successful PHT days' +
      (readiness.ready ? ' (ready).' : ' (' + readiness.remainingDays + ' remaining).'));
  });
}

export async function loadPublicMiroSports(db) {
  try {
    var lat = await db.collection(COLL).doc('miro-latest').get();
    var key = lat.exists ? (lat.data() || {}).value : null;
    if (!key) return null;
    var snap = await db.collection(COLL).doc('miro-' + key).get();
    if (!snap.exists) return null;
    var d = snap.data() || {};
    var markets = (d.markets || []).filter(function (m) {
      return String(m.theme || '').toLowerCase() === 'sports';
    }).map(function (m) {
      return {
        label: m.label || m.question || '',
        question: m.question || m.label || '',
        theme: m.theme || '',
        impliedYes: m.impliedYes == null ? null : m.impliedYes,
        status: m.status || '',
        volumeNum: m.volumeNum == null ? null : m.volumeNum,
        liquidityNum: m.liquidityNum == null ? null : m.liquidityNum
      };
    });
    return {
      asOf: d.asOf || key,
      generatedAt: d.generatedAt || null,
      markets: markets
    };
  } catch (e) {
    console.warn('public miro mirror skipped:', e.message || e);
    return null;
  }
}

async function main() {
  if (SELECTED_MODULES.some(function (key) { return !['all', 'nba', 'tennis', 'combat', 'worldcup'].includes(key); })) throw new Error('Supported sports modules: nba, tennis, combat, worldcup, all');
  var dateKey = phtDateKey();

  // Init Firestore up front (unless dry-run) so we can read the last-good doc
  // BEFORE fetching — the per-match no-regress guard needs prior FINISHED results.
  var db = null;
  if (!DRY_RUN) {
    try { db = initAdmin(); } catch (e) { console.warn('admin init failed:', e.message || e); }
  }
  var prevFinished = {};
  var prevDocData = null;
  var prevReadFailed = false;
  if (db) {
    try {
      var latSnap0 = await db.collection(COLL).doc('sports-latest').get();
      var prevKey0 = latSnap0.exists ? (latSnap0.data() || {}).value : null;
      if (prevKey0) {
        var prevSnap0 = await db.collection(COLL).doc('sports-' + prevKey0).get();
        prevDocData = prevSnap0.exists ? (prevSnap0.data() || {}) : null;
        var prevMatches0 = prevDocData ? (((prevDocData || {}).worldCup || {}).matches || []) : [];
        prevFinished = extractFinished(prevMatches0);
        console.log('No-regress baseline: ' + Object.keys(prevFinished).length + ' finished match(es) from sports-' + prevKey0 + '.');
      }
    } catch (e) {
      prevReadFailed = true;
      console.warn('prev-doc read for no-regress failed:', e.message || e);
    }
  }

  var doc = {
    generatedAt: new Date().toISOString(),
    asOf: dateKey,
    title: 'Sports briefing',
    sports: activeSportsList(),
    modules: buildForwardModules('')
  };
  // Module-specific refreshes share one Firestore/public document. Preserve the
  // other forward lanes so a scheduled tennis run cannot erase NBA (and vice versa).
  ['nba', 'tennis'].forEach(function (key) {
    if (!wantsModule(key) && prevDocData && prevDocData.modules && prevDocData.modules[key]) {
      doc.modules[key] = prevDocData.modules[key];
    }
  });
  // The finished World Cup is no longer carried forward (wantsWorldCup).
  if (wantsModule('nba')) {
    try {
      doc.modules.nba = await fetchNbaModule(prevDocData && prevDocData.modules && prevDocData.modules.nba);
      await updateNbaJournal(db, doc.modules.nba, DRY_RUN);
      console.log('NBA: loaded ' + doc.modules.nba.matches.length + ' games, ' +
        doc.modules.nba.standings.length + ' standings rows and ' + doc.modules.nba.momentum.length + ' momentum rows.');
    } catch (e) {
      console.warn('NBA fetch failed:', e.message || e);
      var priorNba = prevDocData && prevDocData.modules && prevDocData.modules.nba;
      if (priorNba && ((priorNba.matches || []).length || (priorNba.standings || []).length)) {
        doc.modules.nba = priorNba;
        doc.modules.nba.lastSuccessfulAt = priorNba.lastSuccessfulAt || priorNba.generatedAt || '';
        doc.modules.nba.refreshAttemptedAt = new Date().toISOString();
        doc.modules.nba.refreshStatus = 'fallback';
        doc.modules.nba.fallback = true;
        doc.modules.nba.staleAfterHours = priorNba.staleAfterHours || 168;
        doc.modules.nba.providerNote = 'Showing the last good NBA snapshot because the current refresh failed: ' + (e.message || e);
        console.warn('NBA: retained the last good module snapshot.');
      } else {
        doc.modules.nba = buildNbaModule();
        doc.modules.nba.setupNote = 'NBA fetch failed: ' + (e.message || e);
      }
      doc.modules.nba.refreshError = String(e.message || e);
    }
  }
  if (wantsModule('tennis')) {
    try {
      var tennisFeed = {};
      doc.modules.tennis = await fetchTennisModule(db, DRY_RUN, tennisFeed);
      var ts = doc.modules.tennis.tiers;
      console.log('Tennis: slam current=' + ((ts.slam.current && ts.slam.current.name) || 'none') +
        ', masters current=' + ((ts.masters.current && ts.masters.current.name) || 'none') +
        ', 500 current=' + ((ts.tour500.current && ts.tour500.current.name) || 'none') +
        ', recent slams=' + ts.slam.recent.length + ', recent masters=' + ts.masters.recent.length +
        ', recent 500s=' + ts.tour500.recent.length + '.');
      await updateTennisJournal(db, doc.modules.tennis, DRY_RUN, tennisFeed.matches);
    } catch (e) {
      console.warn('Tennis fetch failed:', e.message || e);
      var priorTennis = prevDocData && prevDocData.modules && prevDocData.modules.tennis;
      if (tennisModuleHasData(priorTennis)) {
        doc.modules.tennis = priorTennis;
        doc.modules.tennis.lastSuccessfulAt = priorTennis.lastSuccessfulAt || priorTennis.generatedAt || '';
        doc.modules.tennis.refreshAttemptedAt = new Date().toISOString();
        doc.modules.tennis.refreshStatus = 'fallback';
        doc.modules.tennis.fallback = true;
        doc.modules.tennis.staleAfterHours = priorTennis.staleAfterHours || 168;
        doc.modules.tennis.providerNote = 'Showing the last good tennis snapshot because the current refresh failed: ' + (e.message || e);
        console.warn('Tennis: retained the last good module snapshot.');
      } else {
        doc.modules.tennis = buildTennisModule();
        doc.modules.tennis.setupNote = 'Tennis fetch failed: ' + (e.message || e);
      }
      doc.modules.tennis.refreshError = String(e.message || e);
    }
  }
  if (wantsModule('combat')) {
    try {
      doc.modules.combat = await fetchCombatModule(db, DRY_RUN);
      var cm = doc.modules.combat;
      console.log('Combat: ' + cm.cards.length + ' UFC card(s), ' + cm.boxing.length + ' boxing fight(s), ' + cm.results.length + ' recent result(s); favourites won ' +
        (cm.record.scored ? cm.record.favouritesWon + '/' + cm.record.scored : 'n/a') + '.');
    } catch (e) {
      console.warn('Combat fetch failed:', e.message || e);
      var priorCombat = prevDocData && prevDocData.modules && prevDocData.modules.combat;
      if (combatModuleHasData(priorCombat)) {
        doc.modules.combat = priorCombat;
        doc.modules.combat.refreshAttemptedAt = new Date().toISOString();
        doc.modules.combat.refreshStatus = 'fallback';
        doc.modules.combat.fallback = true;
      } else {
        doc.modules.combat = buildCombatModule();
        doc.modules.combat.setupNote = 'Combat fetch failed: ' + (e.message || e);
      }
      doc.modules.combat.refreshError = String(e.message || e);
    }
  }
  ['nba'].forEach(function (key) {
    if (!wantsModule(key) || !doc.modules[key]) return;
    var previousModule = prevDocData && prevDocData.modules && prevDocData.modules[key];
    if (doc.modules[key].refreshStatus === 'fallback' && previousModule && previousModule.changes) {
      doc.modules[key].changes = previousModule.changes;
      return;
    }
    doc.modules[key].changes = buildModuleChanges(key, doc.modules[key], previousModule);
  });
  var isFallback = false;
  if (wantsModule('worldcup')) {
    if (!FOOTBALL_DATA_TOKEN) {
      doc.worldCup = setupDoc('No football-data.org token configured.').worldCup;
      isFallback = true;
    } else {
      try {
        doc.worldCup = await fetchWorldCup(prevFinished);
      } catch (e) {
        console.warn('World Cup fetch failed:', e.message || e);
        doc.worldCup = setupDoc('World Cup fetch failed: ' + (e.message || e)).worldCup;
        isFallback = true;
      }
    }
    if (isFallback && prevDocData && prevDocData.worldCup && (prevDocData.worldCup.matches || []).length) {
      doc.worldCup = prevDocData.worldCup;
      isFallback = false;
      console.warn('World Cup: retained the last good module snapshot.');
    }
  }

  // Any lane this run neither refreshed nor inherited from the previous doc gets
  // pulled forward from the most recent day that still has it.
  var missingLanes = lanesMissing(doc, wantsModule);
  if (missingLanes.length && db) {
    console.warn('Lanes absent after carry-forward: ' + missingLanes.join(', ') + ' — searching earlier docs.');
    try {
      missingLanes = await recoverLanes(db, doc, dateKey, missingLanes, LANE_LOOKBACK_DAYS);
    } catch (e) { console.warn('lane recovery failed:', e.message || e); }
  }
  doc.sports = LANE_KEYS.filter(function (key) { return moduleHasData(key, laneValue(doc, key)); });
  if (!doc.sports.length) doc.sports = activeSportsList();

  console.log('\n===== briefings-bob/sports-' + dateKey + ' =====');
  console.log('  generatedAt=' + doc.generatedAt + ' lanes=' + (doc.sports || []).join(',') +
    ' moduleRun=' + MODULE_ARG);

  if (DRY_RUN) {
    // SPORTS_DRY_OUT=<file> saves the built doc for inspection.
    if (process.env.SPORTS_DRY_OUT) writeFileSync(process.env.SPORTS_DRY_OUT, JSON.stringify(doc));
    console.log('\n--dry-run: NOT writing sports-' + dateKey + ' / sports-latest.');
    return;
  }
  if (!db) { console.error('No Firestore handle (admin init failed) — cannot write.'); process.exitCode = 1; return; }
  // No-clobber guard: a transient football-data failure must not overwrite a good
  // doc with the empty setup fallback (that blanks the tab). If we only have a
  // fallback and a prior doc with real matches exists, keep the prior one.
  if (isFallback) {
    try {
      var latSnap = await db.collection(COLL).doc('sports-latest').get();
      var prevKey = latSnap.exists ? (latSnap.data() || {}).value : null;
      if (prevKey) {
        var prevSnap = await db.collection(COLL).doc('sports-' + prevKey).get();
        var prevMatches = prevSnap.exists ? (((prevSnap.data() || {}).worldCup || {}).matches || []) : [];
        if (prevMatches.length > 0) {
          console.log('\nFetch failed/empty, but a good prior doc exists (sports-' + prevKey + ', ' +
            prevMatches.length + ' matches) — NOT overwriting with the empty fallback.');
          return;
        }
      }
    } catch (e) { console.warn('last-good check failed (writing fallback anyway):', e.message || e); }
  }
  // Lane no-clobber guard: if the prior doc could not be read we cannot know what
  // this write would drop, so a run that is short a lane must not write at all.
  // Without this, a scheduled run that fires before the network is up erases
  // every lane it did not build itself.
  if (prevReadFailed && missingLanes.length) {
    console.error('\nPrevious doc unreadable and ' + missingLanes.join(', ') +
      ' could not be recovered — NOT writing, because the write would erase those lanes. Re-run once the network is back.');
    await recordLanesFailed(db, 'write', 'Not written: the previous sports doc could not be read, so the write would have erased ' + missingLanes.join(', ') + '.');
    process.exitCode = 1;
    return;
  }
  doc = await writeDoc(db, dateKey, doc);
  console.log('\nWrote briefings-bob/sports-' + dateKey + ' and sports-latest = ' + dateKey + '.');
  // Public mirror for the friction-free shared page (sports.html on GitHub Pages
  // reads this static file — no Firebase, no sign-in). Only on real data, never
  // the empty fallback. The refresh-sports.ps1 wrapper commits/pushes it.
  var hasForwardData = doc.modules && ['nba'].some(function (key) {
    var mod = doc.modules[key];
    return mod && (((mod.matches || []).length > 0) || ((mod.standings || []).length > 0));
  });
  if (!isFallback || hasForwardData) {
    try {
      var pubPath = join(__dirname, '..', 'sports-public.json');
      var publicDoc = doc;
      var miro = await loadPublicMiroSports(db);
      if (miro) publicDoc = Object.assign({}, doc, { miro: miro });
      writeFileSync(pubPath, JSON.stringify(publicDoc));
      console.log('Wrote ' + pubPath + ' (public mirror).');
    } catch (e) { console.warn('public mirror write failed:', e.message || e); }
  }
  try { recordRunHistory(doc); } catch (e) { console.warn('run history write failed:', e.message || e); }
  await recordRunHealth(db, 'sports', {
    status: 'ok', asOf: dateKey, durationMs: Date.now() - SPORTS_RUN_STARTED,
    message: 'lanes=' + (doc.sports || []).join(',') + '; module=' + MODULE_ARG
  });
  var lanes = laneHealth(doc, wantsModule);
  for (var h = 0; h < lanes.length; h++) {
    await recordRunHealth(db, lanes[h].feed, {
      status: lanes[h].status, asOf: dateKey, stage: lanes[h].stage, message: lanes[h].message,
      durationMs: Date.now() - SPORTS_RUN_STARTED
    });
  }
}

// Run only when executed directly (node refresh-sports.js), not when imported by
// a test — so the pure guard helpers below can be unit-tested without network/DB.
var __invoked = process.argv[1] ? pathToFileURL(process.argv[1]).href : '';
if (import.meta.url === __invoked) {
  main().then(function () {
    process.exit(0);
  }).catch(async function (e) {
    console.error('\nrefresh-sports failed:', e.message || e);
    if (_sportsDb && !DRY_RUN) {
      await recordRunHealth(_sportsDb, 'sports', {
        status: 'failed', stage: 'refresh', durationMs: Date.now() - SPORTS_RUN_STARTED,
        message: e.message || String(e)
      });
      // The run died before writing, so every lane it was asked for failed too.
      await recordLanesFailed(_sportsDb, 'refresh', e.message || String(e));
    }
    process.exit(1);
  });
}

export {
  laneHealth,
  mergeNoRegress,
  extractFinished,
  normMatch,
  monthKeysBetween,
  mergeNbaEventPages,
  normNbaGame,
  normNbaStandings,
  buildNbaMomentum,
  addNbaRestSignals,
  normNbaInjuries,
  normNbaPlayerWatch,
  normNbaLeaders,
  nbaTeamGames,
  nbaPlayoffRound,
  buildNbaBracket,
  nbaSeasonYear,
  buildNbaJournal,
  buildTeamProfiles,
  buildModuleChanges,
  scheduleReadiness,
  classifyTennis,
  americanToProb,
  noVig,
  nbaMarket,
  isNbaPreseason,
  buildTennisDraw,
  normTennisEvent,
  tennisTournamentTiming,
  collectTennis,
  buildFollowedPlayers,
  tennisScoreLine,
  pickTennisTier,
  tennisRatingMap,
  settleTennisRanks,
  tennisRanks,
  tennisRanksIssue,
  tennisWinProb,
  tennisProjTag,
  enrichTennisDraw,
  collectTennisMatches,
  buildTennisJournal,
  updateTennisJournal,
  tennisFeedMatches,
  combatRecord,
  moduleHasData,
  lanesMissing,
  laneValue,
  setLane,
  mergeConcurrentSportsDoc,
  shiftDateKey
};
