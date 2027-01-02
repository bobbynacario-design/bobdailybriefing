import { buildNbaProjections } from './nba-projections.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  laneHealth,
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
  recoverNbaPairs,
  updateTennisJournal,
  tennisFeedMatches,
  combatRecord,
  buildTeamProfiles,
  buildModuleChanges,
  scheduleReadiness,
  classifyTennis,
  americanToProb,
  noVig,
  nbaMarket,
  isNbaPreseason,
  pickTennisTier,
  collectTennis,
  buildFollowedPlayers,
  settleTennisRanks,
  tennisRanks,
  tennisRanksIssue,
  buildTennisDraw,
  normTennisEvent,
  tennisTournamentTiming,
  tennisWinProb,
  tennisProjTag,
  enrichTennisDraw,
  buildTennisJournal,
  moduleHasData,
  lanesMissing,
  laneValue,
  setLane,
  mergeConcurrentSportsDoc,
  shiftDateKey
} from './refresh-sports.js';

function tComp(roundId, roundName, state, players) {
  return {
    id: roundName + '-' + roundId,
    date: '2026-07-10T12:00:00Z',
    round: { id: String(roundId), displayName: roundName },
    status: { type: { state: state, completed: state === 'post' } },
    competitors: players.map(function (p) {
      return {
        athlete: { displayName: p.name },
        winner: !!p.winner,
        seed: p.seed == null ? null : p.seed,
        linescores: (p.sets || []).map(function (s) { return { value: s[0], tiebreak: s[1] == null ? null : s[1] }; })
      };
    })
  };
}
function tEvent(name, comps) {
  return { id: name, name: name, date: '2026-07-01T00:00:00Z', groupings: [{ grouping: { displayName: "Men's Singles" }, competitions: comps }] };
}

function event(id, date, state, home, away, homeScore, awayScore) {
  return {
    id: id,
    date: date,
    season: { slug: 'regular-season' },
    status: { type: { state: state } },
    competitions: [{
      venue: { fullName: 'Test Arena' },
      competitors: [
        { id: 'home-' + id, homeAway: 'home', score: homeScore, team: { id: 'home-' + id, displayName: home } },
        { id: 'away-' + id, homeAway: 'away', score: awayScore, team: { id: 'away-' + id, displayName: away } }
      ]
    }]
  };
}

// 16 Sep 2026: ESPN's NBA scoreboard began answering every date range with 400
// "Failed to get events endpoint.", so the window is read month by month.
// 16 Sep - 6 Oct 2026: NBA failed every run and kept its old snapshot, while the
// one 'sports' health record said ok.
test('each scheduled lane a run asked for gets its own health record; a kept snapshot is a failure', function () {
  var doc = { modules: {
    nba: { refreshStatus: 'fallback', refreshError: 'ESPN NBA 400: {"code":400,"message":"Failed to get events endpoint."}', providerNote: 'Showing the last good NBA snapshot' },
    tennis: { refreshStatus: 'error', setupNote: 'Tennis fetch failed: fetch failed' }
  } };
  var all = laneHealth(doc, function () { return true; });
  assert.deepEqual(all.map(function (r) { return r.feed + '=' + r.status; }), ['sports-nba=failed', 'sports-tennis=failed', 'sports-combat=failed'], 'the paused World Cup lane has no record; an absent combat lane is not ok');
  assert.equal(all[0].message, 'ESPN NBA 400: {"code":400,"message":"Failed to get events endpoint."}');
  assert.equal(all[0].stage, 'fetch (kept last good data)');
  assert.equal(all[1].message, 'Tennis fetch failed: fetch failed'); assert.equal(all[1].stage, 'fetch');
  var ok = laneHealth({ modules: { tennis: { refreshStatus: 'ok' } } }, function (key) { return key === 'tennis'; })[0];
  assert.equal(ok.status, 'ok'); assert.equal(ok.stage, null); assert.equal(ok.message, '');
  var nbaOnly = laneHealth(doc, function (key) { return key === 'nba'; });
  assert.deepEqual(nbaOnly.map(function (r) { return r.feed; }), ['sports-nba'], 'a lane the run did not ask for keeps its own record');
  assert.equal(laneHealth({ modules: {} }, function (key) { return key === 'tennis'; })[0].status, 'failed', 'a missing lane is not ok');
  var stalled = laneHealth({ modules: { combat: { refreshStatus: 'ok', issue: '14 of 52 recent fights still have no confirmed result' } } }, function (key) { return key === 'combat'; })[0];
  assert.deepEqual([stalled.status, stalled.stage, stalled.message], ['partial', 'results', '14 of 52 recent fights still have no confirmed result'], 'a lane that answers but has stopped is not ok');
});

test('reads the NBA window as calendar months and keeps each game inside it once', function () {
  var start = new Date('2026-08-22T03:00:00Z');
  var end = new Date('2026-11-05T03:00:00Z');
  assert.deepEqual(monthKeysBetween(start, end), ['202608', '202609', '202610', '202611']);
  assert.deepEqual(monthKeysBetween(new Date('2026-12-20T00:00:00Z'), new Date('2027-01-10T00:00:00Z')), ['202612', '202701'], 'across a year end');
  assert.deepEqual(monthKeysBetween(new Date('2026-10-06T00:00:00Z'), new Date('2026-10-06T00:00:00Z')), ['202610']);
  var oct = { events: [{ id: '1', date: '2026-10-03T23:00Z' }, { id: '2', date: '2026-11-01T00:30Z' }] };
  var nov = { events: [{ id: '2', date: '2026-11-01T00:30Z' }, { id: '3', date: '2026-11-05T23:30Z' }, { id: '4', date: '2026-11-06T00:00Z' }] };
  var aug = { events: [{ id: '0', date: '2026-08-21T23:59Z' }, { id: '5', date: '2026-08-22T00:00Z' }] };
  var ids = mergeNbaEventPages([aug, null, oct, nov], start, end).map(function (e) { return e.id; });
  assert.deepEqual(ids, ['5', '1', '2', '3'], 'a game in two month pages counts once; the end day is included; outside the window is dropped');
  assert.deepEqual(mergeNbaEventPages([{ events: [{ id: '', date: '2026-10-01T00:00Z' }, { id: '9', date: 'not a date' }] }], start, end), []);
});

test('normalizes completed and scheduled NBA games without fake zero scores', function () {
  var finalGame = normNbaGame(event('1', '2026-01-01T00:00:00Z', 'post', 'New York Knicks', 'Boston Celtics', '112', '108'));
  assert.equal(finalGame.status, 'FINISHED');
  assert.deepEqual(finalGame.score, { home: 112, away: 108 });

  var scheduled = normNbaGame(event('2', '2026-01-02T00:00:00Z', 'pre', 'Los Angeles Lakers', 'Golden State Warriors', '0', '0'));
  assert.equal(scheduled.status, 'SCHEDULED');
  assert.deepEqual(scheduled.score, { home: null, away: null });
});

test('normalizes NBA standings by conference and seed', function () {
  var rows = normNbaStandings({ children: [{
    abbreviation: 'West',
    standings: { entries: [{
      team: { displayName: 'San Antonio Spurs', abbreviation: 'SA' },
      stats: [
        { name: 'playoffSeed', value: 2 },
        { name: 'wins', value: 62 },
        { name: 'losses', value: 20 },
        { name: 'winPercent', value: 0.756 }
      ]
    }] }
  }] });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].conference, 'West');
  assert.equal(rows[0].position, 2);
  assert.equal(rows[0].wins, 62);
});

test('ranks a winning NBA team above a losing team', function () {
  var games = [
    normNbaGame(event('1', '2026-01-01T00:00:00Z', 'post', 'Knicks', 'Celtics', '120', '100')),
    normNbaGame(event('2', '2026-01-02T00:00:00Z', 'post', 'Knicks', 'Celtics', '110', '105'))
  ];
  var momentum = buildNbaMomentum(games, [
    { team: 'Knicks', pct: 0.65 },
    { team: 'Celtics', pct: 0.60 }
  ]);
  assert.equal(momentum[0].team, 'Knicks');
  assert.equal(momentum[0].recentForm, 'WW');
  assert.equal(momentum[1].recentForm, 'LL');
});

// Opening night 2026-10-21: a team with one or two games has no trend yet, so
// the label waits for three. The score stays, because projections gate on
// recentGames themselves.
test('holds NBA momentum labels until a team has played three games', function () {
  var games = [
    normNbaGame(event('1', '2026-10-21T00:00:00Z', 'post', 'Knicks', 'Celtics', '130', '90')),
    normNbaGame(event('2', '2026-10-21T00:00:00Z', 'post', 'Lakers', 'Suns', '101', '100')),
    normNbaGame(event('3', '2026-10-23T00:00:00Z', 'post', 'Lakers', 'Suns', '110', '100')),
    normNbaGame(event('4', '2026-10-25T00:00:00Z', 'post', 'Lakers', 'Suns', '108', '100'))
  ];
  var momentum = buildNbaMomentum(games, []);
  var byTeam = Object.fromEntries(momentum.map(function (row) { return [row.team, row]; }));
  assert.equal(byTeam.Knicks.label, 'EARLY');
  assert.equal(byTeam.Knicks.recentGames, 1);
  assert.ok(byTeam.Knicks.score > 72, 'score is kept for projections');
  assert.match(byTeam.Knicks.note, /Only 1 game played; the label waits for 3/);
  assert.equal(byTeam.Celtics.label, 'EARLY');
  assert.equal(byTeam.Lakers.label, 'RISING');
  assert.equal(byTeam.Suns.label, 'FADING');
  // Labelled teams lead the table, early ones follow, whatever their score.
  assert.deepEqual(momentum.map(function (row) { return row.team; }), ['Lakers', 'Suns', 'Knicks', 'Celtics']);
});

test('uses ESPN ending-year season labels', function () {
  assert.equal(nbaSeasonYear(new Date('2026-07-18T00:00:00Z')), 2026);
  assert.equal(nbaSeasonYear(new Date('2026-10-01T00:00:00Z')), 2027);
});

test('adds NBA rest and back-to-back signals from the schedule', function () {
  var games = [
    normNbaGame(event('1', '2026-01-01T01:00:00Z', 'post', 'Knicks', 'Celtics', '110', '100')),
    normNbaGame(event('2', '2026-01-02T01:00:00Z', 'pre', 'Knicks', 'Warriors', '0', '0')),
    normNbaGame(event('3', '2026-01-04T01:00:00Z', 'pre', 'Knicks', 'Spurs', '0', '0'))
  ];
  var enriched = addNbaRestSignals(games);
  assert.equal(enriched[1].rest.home.days, 0);
  assert.equal(enriched[1].rest.home.backToBack, true);
  assert.equal(enriched[2].rest.home.days, 1);
  assert.equal(enriched[2].rest.home.backToBack, false);
});

test('normalizes ESPN NBA availability and recent game leaders', function () {
  var injuries = normNbaInjuries({ injuries: [{
    displayName: 'New York Knicks',
    injuries: [{ status: 'Day-To-Day', date: '2026-07-18T00:00:00Z', shortComment: 'Ankle soreness.', athlete: { displayName: 'Test Player' } }]
  }] });
  assert.equal(injuries[0].team, 'New York Knicks');
  assert.equal(injuries[0].status, 'Day-To-Day');

  var game = event('4', '2026-06-14T00:30:00Z', 'post', 'San Antonio Spurs', 'New York Knicks', '90', '94');
  game.competitions[0].competitors[0].leaders = [{
    name: 'rating', displayName: 'Rating',
    leaders: [{ displayValue: '19 PTS, 14 REB, 5 BLK', athlete: { displayName: 'Victor Wembanyama' } }]
  }];
  var watch = normNbaPlayerWatch([game]);
  assert.equal(watch[0].player, 'Victor Wembanyama');
  assert.equal(watch[0].line, '19 PTS, 14 REB, 5 BLK');
});

test('league leaders: season label comes from what ESPN sent, season teams kept, a later move noted, junk categories dropped', function () {
  function team(id, abbr, name) { return { id: id, abbreviation: abbr, displayName: name }; }
  function leader(name, short, value, teams, now) {
    return { value: value, displayValue: String(Math.round(value * 10) / 10), athlete: { displayName: name, shortName: short, position: { abbreviation: 'G' } }, team: now, teams: teams };
  }
  var lal = team('13', 'LAL', 'Los Angeles Lakers'), lac = team('12', 'LAC', 'LA Clippers'), cle = team('5', 'CLE', 'Cleveland Cavaliers');
  var mil = team('15', 'MIL', 'Milwaukee Bucks'), mia = team('14', 'MIA', 'Miami Heat');
  // Asked for 2026-27 before opening night; ESPN answers with 2025-26.
  var json = {
    requestedSeason: { year: 2026, displayName: '2025-26', type: { name: 'Regular Season', endDate: '2026-04-13T06:59:00.000+00:00' } },
    leaders: { categories: [
      { name: 'pointsPerGame', leaders: [leader('Luka Doncic', 'L. Doncic', 33.484375, [lal], lal), leader('Giannis Antetokounmpo', 'G. Antetokounmpo', 30.1, [mil], mia)] },
      { name: 'assistsPerGame', leaders: [leader('James Harden', 'J. Harden', 8.04, [lac, cle], cle)] },
      { name: 'fieldGoalPercentage', leaders: [leader('Rudy Gobert', 'R. Gobert', 68.22799682617188, [], team('16', 'MIN', 'Minnesota Timberwolves'))] },
      { name: 'PER', leaders: [leader('Two Way', 'T. Way', 32.8, [lal], lal)] },
      { name: '3PointPct', leaders: [leader('Luke Kennard', 'L. Kennard', 0.5, [lal], lal)] },
      { name: 'reboundsPerGame', leaders: [] }
    ] }
  };
  var out = normNbaLeaders(json, '2026-10-18T05:00:00Z');
  assert.equal(out.season, '2025-26');
  assert.equal(out.seasonYear, 2026);
  assert.equal(out.final, true);
  assert.deepEqual(out.categories.map(function (c) { return c.key; }), ['pointsPerGame', 'assistsPerGame', 'fieldGoalPercentage']);
  var pts = out.categories[0];
  assert.equal(pts.label, 'Points');
  assert.equal(pts.leaders[0].value, 33.5);
  assert.equal(pts.leaders[0].now, null);
  assert.equal(pts.leaders[1].teams[0].abbr, 'MIL');
  assert.equal(pts.leaders[1].now.abbr, 'MIA');
  assert.deepEqual(out.categories[1].leaders[0].teams.map(function (t) { return t.abbr; }), ['LAC', 'CLE']);
  assert.equal(out.categories[1].leaders[0].now, null);
  // No season teams listed: the current team stands in, and is not a "move".
  assert.equal(out.categories[2].leaders[0].teams[0].abbr, 'MIN');
  assert.equal(out.categories[2].leaders[0].now, null);
  assert.equal(out.categories[2].pct, true);
  // Mid-season the same season is not final.
  assert.equal(normNbaLeaders(json, '2026-01-10T00:00:00Z').final, false);
  assert.deepEqual(normNbaLeaders(null, '2026-10-18T05:00:00Z').categories, []);
});

test('team games: average finished regular-season games per team, preseason ignored', function () {
  var g = function (home, away, stage, status) { return { home: home, away: away, stage: stage, status: status || 'FINISHED' }; };
  assert.equal(nbaTeamGames([
    g('A', 'B', 'regular-season'), g('C', 'D', 'regular-season'), g('A', 'C', 'regular-season'), g('B', 'D', 'regular-season'),
    g('A', 'D', 'preseason'), g('B', 'C', 'regular-season', 'SCHEDULED')
  ]), 2);
  assert.equal(nbaTeamGames([]), 0);
});

test('normalizes ESPN playoff rounds and builds current series bracket rows', function () {
  assert.equal(nbaPlayoffRound('West Semifinals - Game 4').key, 'west-semifinals');
  var playoff = event('5', '2026-05-15T00:00:00Z', 'post', 'New York Knicks', 'Boston Celtics', '112', '105');
  playoff.season.slug = 'post-season';
  playoff.competitions[0].notes = [{ headline:'East Finals - Game 6' }];
  playoff.competitions[0].series = {
    summary:'NY wins series 4-2', completed:true,
    competitors:[{ id:'home-5', wins:4 }, { id:'away-5', wins:2 }]
  };
  var match = normNbaGame(playoff);
  var bracket = buildNbaBracket([match]);
  assert.equal(match.round, 'east-finals');
  assert.equal(match.series.homeWins, 4);
  assert.equal(bracket.rounds[0].series[0].summary, 'NY wins series 4-2');
  assert.equal(bracket.rounds[0].series[0].completed, true);
});

// buildNbaMomentum keys off FINISHED games, so out of season a standings team
// can have no momentum row at all. Every profile field is null-guarded for that
// except margin, which shipped `undefined` straight into the Firestore write and
// took the whole sports document down with it - all four lanes, not just NBA.
test('a standings team with no momentum row still writes a Firestore-safe profile', function () {
  var profiles = buildTeamProfiles('nba', [
    { team:'Played FC', position:1, wins:1, losses:0, pct:1 },
    { team:'Idle FC', position:2, wins:0, losses:0, pct:0 }
  ], [
    { team:'Played FC', score:70, label:'WATCH', recentForm:'W', averagePointDiff:4.5 }
  ], [], []);
  var idle = profiles.find(function (row) { return row.team === 'Idle FC'; });
  assert.equal(idle.margin, null);
  assert.equal(idle.momentumScore, null);
  profiles.forEach(function (profile) {
    assert.deepEqual(Object.keys(profile).filter(function (key) { return profile[key] === undefined; }), [],
      profile.team + ' carries an undefined field, which Firestore rejects');
  });
});

test('builds a concise refresh delta from results, fixtures and standings movement', function () {
  var previous = {
    lastSuccessfulAt:'2026-07-20T00:00:00Z',
    matches:[
      { id:'done-later', status:'SCHEDULED' },
      { id:'known-next', status:'SCHEDULED' }
    ],
    standings:[{ team:'Creamline', position:2, wins:1, losses:0, points:3 }],
    momentum:[{ team:'Creamline', score:55, label:'WATCH', recentForm:'W' }]
  };
  var current = {
    lastSuccessfulAt:'2026-07-22T00:00:00Z',
    recent:[{ id:'done-later', utcDate:'2026-07-21T10:00:00Z', status:'FINISHED', stage:'Match-Up', home:'Creamline', away:'Akari', score:{ home:3, away:1 } }],
    upcoming:[{ id:'new-next', utcDate:'2026-07-25T10:00:00Z', status:'SCHEDULED', home:'Creamline', away:'PLDT', venue:'Test Arena' }],
    standings:[{ team:'Creamline', position:1, wins:2, losses:0, points:6 }],
    momentum:[{ team:'Creamline', score:74, label:'RISING', recentForm:'WW' }]
  };
  var changes = buildModuleChanges('nba', current, previous);
  assert.equal(changes.since, '2026-07-20T00:00:00Z');
  assert.deepEqual(changes.items.map(function (item) { return item.type; }), ['result', 'fixture', 'standing', 'momentum']);
  assert.match(changes.items[2].detail, /#2 to #1/);

  var repeated = buildModuleChanges('nba', {
    lastSuccessfulAt:'2026-07-22T04:00:00Z', recent:[], upcoming:[], standings:[], momentum:[]
  }, {
    lastSuccessfulAt:'2026-07-22T00:00:00Z', matches:[], standings:[], momentum:[],
    changes:changes
  });
  assert.equal(repeated.items.length, 4);
  assert.equal(repeated.since, '2026-07-20T00:00:00Z');
});

test('classifies tennis events into slam / masters1000 / other', function () {
  assert.equal(classifyTennis('Wimbledon').tier, 'slam');
  assert.equal(classifyTennis('Wimbledon').surface, 'Grass');
  assert.equal(classifyTennis('US Open').tier, 'slam');
  assert.equal(classifyTennis("Internazionali BNL d'Italia").tier, 'masters1000');
  assert.equal(classifyTennis("Internazionali BNL d'Italia").surface, 'Clay');
  // WTA-125 whose name shares the "internazionali" word must NOT be a Masters
  assert.equal(classifyTennis('Internazionali Femminili di Brescia').tier, 'other');
  // 500-level events land in the tour500 tier; a 250 stays 'other'
  assert.equal(classifyTennis('Mubadala DC Open').tier, 'tour500');
  assert.equal(classifyTennis('Mifel Tennis Open by Telcel Oppo').tier, 'other');
});

test('tennis draw reads the main-draw Final champion and drops qualifying rounds', function () {
  var comps = [
    tComp(7, 'Final', 'post', [
      { name: 'Jannik Sinner', winner: true, sets: [[6], [6], [6]] },
      { name: 'Alexander Zverev', winner: false, sets: [[3], [4], [4]] }
    ]),
    tComp(6, 'Semifinal', 'post', [
      { name: 'Jannik Sinner', winner: true, sets: [[6], [6]] },
      { name: 'Novak Djokovic', winner: false, sets: [[4], [4]] }
    ]),
    // qualifying carries a HIGHER round id than the Final — must not be read as the title
    tComp(14, 'Qualifying Final', 'post', [
      { name: 'Some Qualifier', winner: true, sets: [[6], [6]] },
      { name: 'Other Qualifier', winner: false, sets: [[3], [3]] }
    ])
  ];
  var draw = buildTennisDraw(comps);
  assert.equal(draw.champion, 'Jannik Sinner');
  assert.equal(draw.runnerUp, 'Alexander Zverev');
  assert.equal(draw.finalStatus, 'FINISHED');
  var names = draw.rounds.map(function (r) { return r.name; });
  assert.ok(names.indexOf('Qualifying Final') < 0, 'qualifying round dropped');
  assert.ok(names.indexOf('Final') >= 0);
});

test('tennis timing: only-scheduled is upcoming, a finished final is completed', function () {
  var upcoming = normTennisEvent(tEvent('US Open', [
    tComp(7, 'Final', 'pre', [{ name: 'A' }, { name: 'B' }]),
    tComp(6, 'Semifinal', 'pre', [{ name: 'C' }, { name: 'D' }])
  ]));
  assert.equal(tennisTournamentTiming(upcoming).status, 'upcoming');
  var done = normTennisEvent(tEvent('Wimbledon', [
    tComp(7, 'Final', 'post', [
      { name: 'A', winner: true, sets: [[6], [6]] },
      { name: 'B', winner: false, sets: [[4], [4]] }
    ])
  ]));
  assert.equal(tennisTournamentTiming(done).status, 'completed');
});

test('tennis win-probability model favours ranking points, is symmetric, and is capped', function () {
  assert.equal(tennisWinProb(3000, 3000), 0.5);
  var fav = tennisWinProb(8000, 2000);
  assert.ok(fav > 0.5 && fav <= 0.85);
  assert.ok(Math.abs(tennisWinProb(8000, 2000) + tennisWinProb(2000, 8000) - 1) < 1e-9);
  assert.equal(tennisWinProb(15000, 200), 0.85); // extreme gap capped, never 99%
  assert.equal(tennisWinProb(0, 500), null);      // unranked → no projection
  assert.equal(tennisProjTag(0), 'Toss-up');
  assert.equal(tennisProjTag(0.30), 'Strong');
});

test('enrichTennisDraw sets ranks and projects only unfinished matches', function () {
  var map = { 'Jannik Sinner': { rank: 1, points: 13000 }, 'Novak Djokovic': { rank: 5, points: 3800 } };
  var draw = { rounds: [{ id: 6, name: 'Semifinal', matches: [
    { id: 'sf1', status: 'SCHEDULED',date:'2026-07-30T12:00:00Z', players: [{ name: 'Jannik Sinner' }, { name: 'Novak Djokovic' }] },
    { id: 'sf2', status: 'FINISHED', players: [{ name: 'Jannik Sinner', winner: true }, { name: 'Novak Djokovic', winner: false }] }
  ] }] };
  enrichTennisDraw(draw, map,'2026-07-30T00:00:00Z');
  var sched = draw.rounds[0].matches[0], fin = draw.rounds[0].matches[1];
  assert.equal(sched.players[0].rank, 1);
  assert.ok(sched.proj && sched.proj.favorite === 'Jannik Sinner' && sched.proj.favPct > 50);
  assert.equal(fin.proj, undefined); // a finished result is never projected
});

test('tennis projection journal locks a scheduled pick and scores it when finished', function () {
  var sched = [{ id: 'x1', tournament: 'DC Open', tier: 'tour500', tour: 'women', round: 'Round 2', status: 'SCHEDULED',date:'2026-07-30T12:00:00Z',
    players: [{ name: 'Jessica Pegula' }, { name: 'Diana Shnaider' }],
    proj: { a: 0.70, favorite: 'Jessica Pegula', favPct: 70, tag: 'Moderate' } }];
  var j1 = buildTennisJournal(null, sched, '2026-07-30T00:00:00Z');
  assert.equal(j1.stats.resolved, 0);
  assert.equal(j1.stats.pending, 1);
  assert.equal(j1.preds['x1'].resolved, false);

  var finished = [{ id: 'x1', tournament: 'DC Open', tier: 'tour500', tour: 'women', round: 'Round 2', status: 'FINISHED',date:'2026-07-30T12:00:00Z',
    players: [{ name: 'Jessica Pegula', winner: true }, { name: 'Diana Shnaider', winner: false }] }];
  var j2 = buildTennisJournal(j1, finished, '2026-07-31T00:00:00Z');
  assert.equal(j2.stats.resolved, 1);
  assert.equal(j2.stats.accuracy, 100);
  assert.ok(Math.abs(j2.preds['x1'].brier - 0.09) < 1e-9); // (0.70 − 1)^2

  // a finished match that was never locked while scheduled is ignored — no hindsight
  var j3 = buildTennisJournal(null, finished, '2026-07-31T00:00:00Z');
  assert.equal(j3.stats.resolved, 0);
});

test('scheduler readiness requires successful refreshes on three distinct PHT days', function () {
  var history = [
    { completedAt:'2026-07-18T00:00:00Z', modules:{ nba:{ refreshStatus:'ok' } } },
    { completedAt:'2026-07-18T05:00:00Z', modules:{ nba:{ refreshStatus:'ok' } } },
    { completedAt:'2026-07-19T00:00:00Z', modules:{ nba:{ refreshStatus:'fallback' } } },
    { completedAt:'2026-07-20T00:00:00Z', modules:{ nba:{ refreshStatus:'ok' } } }
  ];
  var blocked = scheduleReadiness(history, 'nba', 3);
  assert.equal(blocked.ready, false);
  assert.equal(blocked.successfulDays.length, 2);
  var ready = scheduleReadiness(history.concat([
    { completedAt:'2026-07-21T00:00:00Z', modules:{ nba:{ refreshStatus:'ok' } } }
  ]), 'nba', 3);
  assert.equal(ready.ready, true);
});

// ── Lane preservation (the 2026-08-01 tennis-only clobber) ───────────────────
function laneDoc() {
  return {
    worldCup: { matches: [{ id: 1, status: 'FINISHED' }] },
    modules: {
      nba: { matches: [{ id: 'a' }], standings: [{ team: 'BOS' }] },
      tennis: { tiers: { slam: { current: { name: 'US Open' } }, masters: {}, tour500: {} } },
      combat: { cards: [{ name: 'UFC 333', fights: [] }], boxing: [], results: [] }
    }
  };
}

test('moduleHasData recognises real lane data and rejects empty scaffolding', function () {
  var d = laneDoc();
  ['nba', 'tennis', 'combat', 'worldcup'].forEach(function (k) {
    assert.equal(moduleHasData(k, laneValue(d, k)), true, k + ' should count as populated');
  });
  assert.equal(moduleHasData('nba', { matches: [], standings: [], upcoming: [] }), false);
  assert.equal(moduleHasData('worldcup', { matches: [] }), false);
  assert.equal(moduleHasData('tennis', { tiers: { slam: {}, masters: {}, tour500: {} } }), false);
  assert.equal(moduleHasData('nba', null), false);
});

test('lanesMissing flags every lane a module-scoped run would erase', function () {
  var onlyTennis = { modules: { tennis: laneDoc().modules.tennis } };
  var wantsTennis = function (k) { return k === 'tennis'; };
  assert.deepEqual(lanesMissing(onlyTennis, wantsTennis), ['nba', 'combat'], 'the finished World Cup is not a lane to restore (18 Nov 2026)');
  // Lanes carried forward from the previous doc are not missing.
  assert.deepEqual(lanesMissing(laneDoc(), wantsTennis), []);
  // A lane this run is responsible for is never reported (its own fallback owns it).
  assert.deepEqual(lanesMissing({ modules: {} }, function () { return true; }), []);
});

test('setLane restores into the right slot for modules and the legacy worldCup key', function () {
  var target = { modules: {} };
  var source = laneDoc();
  setLane(target, 'nba', laneValue(source, 'nba'));
  setLane(target, 'worldcup', laneValue(source, 'worldcup'));
  setLane(target, 'combat', laneValue(source, 'combat'));
  assert.equal(target.modules.nba.matches.length, 1);
  assert.equal(target.worldCup.matches.length, 1);
  assert.deepEqual(lanesMissing(target, function (k) { return k === 'tennis'; }), []);
});

test('concurrent module writes preserve lanes committed by another runner', function () {
  var current = laneDoc();
  current.modules.tennis = { tiers: { slam: { current: { name: 'New tennis snapshot' } }, masters: {}, tour500: {} } };
  current.modules.pba = { standings: [{ team: 'Barangay Ginebra San Miguel' }], upcoming: [] };
  var incoming = laneDoc();
  incoming.generatedAt = '2026-08-11T01:00:00Z';
  incoming.modules.nba = { matches: [{ id: 'new-nba' }], standings: [] };
  incoming.modules.tennis = { tiers: { slam: { current: { name: 'stale carried tennis' } }, masters: {}, tour500: {} } };

  var merged = mergeConcurrentSportsDoc(incoming, current, ['nba']);
  assert.equal(merged.modules.nba.matches[0].id, 'new-nba');
  assert.equal(merged.modules.tennis.tiers.slam.current.name, 'New tennis snapshot');
  assert.equal(merged.modules.pba, undefined, 'the removed PBA lane is not carried forward from an older doc');
  assert.equal(merged.worldCup.matches.length, 1, 'an explicit World Cup run still writes what it fetched');
  assert.deepEqual(merged.sports.sort(), ['combat', 'nba', 'tennis']);
});

// 18 Nov 2026: the World Cup ended in July and was 85 KB of every 544 KB doc.
test('a new write does not carry the finished World Cup from the doc it replaces', function () {
  var incoming = laneDoc();
  delete incoming.worldCup;
  var merged = mergeConcurrentSportsDoc(incoming, laneDoc(), ['nba']);
  assert.equal(merged.worldCup, undefined);
  assert.deepEqual(merged.sports.sort(), ['combat', 'nba', 'tennis']);
});

test('shiftDateKey walks back across month boundaries', function () {
  assert.equal(shiftDateKey('2026-08-01', -1), '2026-07-31');
  assert.equal(shiftDateKey('2026-08-03', -21), '2026-07-13');
  assert.equal(shiftDateKey('2026-03-01', -1), '2026-02-28');
});

function nbaProjectionFixture() {
  const matches = Array.from({length:5}, (_,i) => ({id:'r'+i, home:'Home', away:'Away', status:'FINISHED', stage:'regular-season', utcDate:'2026-10-0'+(i+1)+'T12:00:00Z', score:{home:110,away:90}}));
  matches.push({id:'next',home:'Home',away:'Away',status:'SCHEDULED',stage:'regular-season',utcDate:'2026-10-10T12:00:00Z'});
  const momentum = [{team:'Home',score:85,recentGames:5},{team:'Away',score:25,recentGames:5}];
  return {matches,momentum,now:new Date('2026-10-09T00:00:00Z')};
}
test('NBA estimates require recent form on both sides and skip preseason, live and started games', () => {
  const {matches,momentum,now} = nbaProjectionFixture();
  const next=matches.at(-1);
  const model=buildNbaProjections(matches,momentum,now);
  assert.equal(model.projected,1);
  assert.equal(next.projection.favorite,'Home');
  assert.equal(next.projection.probs.home + next.projection.probs.away,1);
  assert.ok(next.projection.probs.home <= .85);
  assert.equal(next.projection.tag,'Moderate lean','a sub-75% estimate is not labelled a strong lean');
  assert.ok(matches.slice(0,-1).every(m=>!m.projection));
  for(const [field,value] of [['stage','pre-season'],['status','IN_PLAY'],['status','POSTPONED'],['utcDate','2026-10-08T12:00:00Z']]) {
    const changed={...next,[field]:value};buildNbaProjections([...matches.slice(0,-1),changed],momentum,now);assert.equal(changed.projection,undefined);
  }
  buildNbaProjections(matches,momentum.slice(0,1),now);assert.equal(next.projection,undefined);
  buildNbaProjections(matches,momentum.map(r=>({...r,recentGames:2})),now);assert.equal(next.projection,undefined);
  buildNbaProjections(matches,momentum,new Date('2026-12-01'));assert.equal(next.projection,undefined);
});
test('NBA home/rest adjustment is modest and favors the rested side', () => {
  const {matches,momentum,now}=nbaProjectionFixture();const next=matches.at(-1);
  momentum.forEach(r=>r.score=50);
  buildNbaProjections(matches,momentum,now);const rested=next.projection.probs.home;
  assert.equal(next.projection.tag,'Toss-up');
  next.rest={home:{backToBack:true}};
  buildNbaProjections(matches,momentum,now);assert.ok(next.projection.probs.home < rested);
});
test('NBA journal freezes pre-tip estimates and scores only previously locked games without mutating prior state', () => {
  const {matches,momentum,now}=nbaProjectionFixture();buildNbaProjections(matches,momentum,now);
  const first=buildNbaJournal(null,matches,now.toISOString());
  assert.equal(first.stats.pending,1);assert.equal(first.stats.resolved,0);
  const original=JSON.stringify(first);
  const next={...matches.at(-1),projection:{...matches.at(-1).projection,probs:{home:.51,away:.49}}};
  const again=buildNbaJournal(first,[next],'2026-10-09T12:00:00Z');
  assert.equal(again.preds.next.pHome,first.preds.next.pHome);
  const done={...next,status:'FINISHED',score:{home:120,away:95}};
  const result=buildNbaJournal(first,[done],'2026-10-11T00:00:00Z');
  assert.equal(result.stats.resolved,1);assert.equal(result.stats.accuracy,100);
  assert.equal(JSON.stringify(first),original);
  assert.equal(buildNbaJournal(null,[done],'2026-10-11T00:00:00Z').stats.resolved,0);
  assert.equal(buildNbaJournal(null,[next],'2026-10-10T13:00:00Z').stats.pending,0);
});

test('tennis tiers follow the feed: WTA 1000s and ATP 500s that share a name land apart', function () {
  assert.equal(classifyTennis('Dongfeng Voyah Wuhan Open', 'wta').tier, 'masters1000');
  assert.equal(classifyTennis('China Open', 'wta').tier, 'masters1000');
  assert.equal(classifyTennis('China Open', 'atp').tier, 'tour500');
  assert.equal(classifyTennis('Qatar TotalEnergies Open', 'wta').tier, 'masters1000');
  assert.equal(classifyTennis('Qatar ExxonMobil Open', 'atp').tier, 'tour500');
  assert.equal(classifyTennis('Kinoshita Group Japan Open', 'wta').tier, 'other');
  assert.equal(classifyTennis('Kinoshita Group Japan Open', 'atp').tier, 'tour500');
  assert.equal(classifyTennis('Rolex Shanghai Masters', 'atp').tier, 'masters1000');
  assert.equal(classifyTennis('China Open').tier, 'other');
  assert.equal(normTennisEvent({ id: 'w', name: 'Dongfeng Voyah Wuhan Open', groupings: [] }, 'wta').tier, 'masters1000');
});

test('an event that has not started is upcoming even when its placeholder draw reads as finished', function () {
  var now = Date.parse('2026-10-13T05:00:00Z');
  function event(id, start, state) {
    var e = normTennisEvent({ id: id, name: 'Swiss Indoors Basel', date: start, groupings: [{ grouping: { displayName: "Men's Singles" },
      competitions: [tComp(7, 'Final', state, [{ name: 'A', winner: true }, { name: 'B' }])].map(function (c) { c.date = start; return c; }) }] }, 'atp');
    return e;
  }
  var tier = pickTennisTier([event('future', '2026-10-26T04:00:00Z', 'post'), event('past', '2026-10-05T04:00:00Z', 'post')], 'tour500', now);
  assert.equal(tier.current.id, 'future');
  assert.equal(tier.current.status, 'upcoming');
  assert.deepEqual(tier.recent.map(function (e) { return e.id; }), ['past']);
});

// 2 Jan 2027, as ESPN sent it: finished TBD v TBD slots, one of them the final.
test('empty slots marked finished in a future draw do not start the event or crown a champion', function () {
  var now = Date.parse('2027-01-02T07:00:00Z');
  function event(id, name, start, comps) {
    return normTennisEvent({ id: id, name: name, date: start, groupings: [{ grouping: { displayName: "Women's Singles" },
      competitions: comps.map(function (c) { c.date = c.date || start; return c; }) }] }, 'wta');
  }
  var tbd = [{ name: 'TBD' }, { name: 'TBD' }], real = [{ name: 'A' }, { name: 'B' }];
  var adelaide = event('ade', 'Adelaide International', '2027-01-11T05:00Z', [tComp(5, 'Semifinal', 'pre', tbd), tComp(7, 'Final', 'post', tbd)]);
  var brisbane = event('bne', 'Brisbane International', '2027-01-03T05:00Z', [tComp(1, 'Round 1', 'pre', real), tComp(7, 'Final', 'pre', tbd)]);
  var tier = pickTennisTier([adelaide, brisbane], 'tour500', now);
  assert.equal(tier.current.id, 'bne'); assert.deepEqual(tier.live, []);
  assert.equal(adelaide.status, 'upcoming'); assert.equal(adelaide.draws.women.played, 0); assert.equal(adelaide.draws.women.champion, null);
  var begun = event('bne', 'Brisbane International', '2027-01-03T05:00Z', [tComp(1, 'Round 1', 'post', [{ name: 'A', winner: true }, { name: 'B' }]), tComp(7, 'Final', 'pre', tbd)]);
  assert.equal(pickTennisTier([begun], 'tour500', now).current.status, 'live', 'one real result still makes it live');
});

test('preseason games, under either ESPN spelling, never count as form', function () {
  assert.equal(isNbaPreseason('preseason'), true);
  assert.equal(isNbaPreseason('pre-season'), true);
  assert.equal(isNbaPreseason('regular-season'), false);
  var games = [{ status: 'FINISHED', stage: 'preseason', home: 'A', away: 'B', utcDate: '2026-10-10T00:00:00Z', score: { home: 90, away: 110 } }];
  var projections = buildNbaProjections(games.concat([{ id: 'x', status: 'SCHEDULED', stage: 'regular-season', home: 'A', away: 'B', utcDate: '2026-10-22T00:00:00Z' }]),
    [{ team: 'A', score: 10, recentGames: 3 }, { team: 'B', score: 90, recentGames: 3 }], new Date('2026-10-13T00:00:00Z'));
  assert.equal(projections.projected, 0);
});

test('a big draw that has started reads live even when only later, unplayed rounds are stored', function () {
  var comps = [tComp(1, 'Round 1', 'post', [{ name: 'Shi Han', winner: true }, { name: 'Alexandra Eala' }])];
  ['Round 2', 'Round 3', 'Round of 16', 'Quarterfinal', 'Semifinal', 'Final'].forEach(function (r, i) { comps.push(tComp(i + 2, r, 'pre', [{ name: 'X' + i }, { name: 'Y' + i }])); });
  var e = normTennisEvent({ id: 'wuhan', name: 'Dongfeng Voyah Wuhan Open', groupings: [{ grouping: { displayName: "Women's Singles" }, competitions: comps }] }, 'wta');
  assert.equal(e.draws.women.rounds.length, 5);
  assert.equal(e.draws.women.played, 1);
  assert.equal(tennisTournamentTiming(e).status, 'live');
});

test('one ESPN event carrying both tours splits into each tour tier with only its own draw', function () {
  var ev = { id: 'cn', name: 'China Open', groupings: [
    { grouping: { displayName: "Men's Singles" }, competitions: [tComp(7, 'Final', 'post', [{ name: 'M1', winner: true }, { name: 'M2' }])] },
    { grouping: { displayName: "Women's Singles" }, competitions: [tComp(7, 'Final', 'post', [{ name: 'W1', winner: true }, { name: 'W2' }])] }] };
  var list = collectTennis([ev], [ev]);
  assert.equal(list.length, 2);
  var atp = list.find(function (t) { return t.tier === 'tour500'; }), wta = list.find(function (t) { return t.tier === 'masters1000'; });
  assert.equal(atp.draws.women, null); assert.equal(atp.draws.men.champion, 'M1');
  assert.equal(wta.draws.men, null); assert.equal(wta.draws.women.champion, 'W1');
});

test('followed players are found in every event and draw, ranked by their own tour, with results and the next match', function () {
  function ev(id, name, label, comps) { return { id: id, name: name, groupings: [{ grouping: { displayName: label }, competitions: comps }] }; }
  var c1 = tComp(1, 'Round 1', 'post', [{ name: 'Shi Han', winner: true, sets: [[4], [6], [6]] }, { name: 'Alexandra Eala', sets: [[6], [3], [3]] }]); c1.date = '2026-10-12T13:05Z';
  var c2 = tComp(3, 'Round 3', 'post', [{ name: 'Alexandra Eala', winner: true, sets: [[7, 7], [6]] }, { name: 'Iva Jovic', sets: [[6, 5], [4]] }]); c2.date = '2026-09-05T23:15Z';
  var c3 = tComp(2, 'Round 2', 'pre', [{ name: 'Alexandra Eala' }, { name: 'Iva Jovic' }]); c3.date = '2026-10-20T03:00Z';
  var men = tComp(1, 'Round 1', 'post', [{ name: 'Alexandra Eala Jr', winner: true }, { name: 'X' }]);
  var atpFeed = [ev('us', 'US Open', "Women's Singles", [c2]), ev('us', 'US Open', "Men's Singles", [men])];
  var wtaFeed = [ev('wu', 'Dongfeng Voyah Wuhan Open', "Women's Singles", [c1]), ev('sg', 'Singapore Tennis Open', "Women's Singles", [c3])];
  var rows = buildFollowedPlayers(atpFeed, wtaFeed, ['Alexandra Eala', 'Nobody'], { 'Iva Jovic': { rank: 900, points: 1 } },
    { 'Alexandra Eala': { rank: 19, points: 2241 }, 'Iva Jovic': { rank: 11, points: 3500 } }, Date.parse('2026-10-13T00:00:00Z'));
  var e = rows[0];
  assert.equal(e.tour, 'WTA'); assert.equal(e.rank, 19); assert.equal(e.filipino, true);
  assert.deepEqual(e.recent.map(function (m) { return [m.event, m.tier, m.won, m.score, m.oppRank]; }),
    [['Dongfeng Voyah Wuhan Open', '1000', false, '4-6 6-3 6-3', null], ['US Open', 'Grand Slam', true, '7-6(5) 6-4', 11]]);
  assert.equal(e.next.opponent, 'Iva Jovic'); assert.equal(e.next.tier, ''); assert.ok(e.next.proj.pct < 50);
  assert.deepEqual(e.record, { won: 1, lost: 1 }); assert.equal(e.form, 'LW');
  assert.deepEqual(rows[1].recent, []); assert.equal(rows[1].next, null);
});

test('bookmaker odds become margin-free chances; the closing line is scored like for like', function () {
  assert.equal(Math.round(americanToProb('-135') * 1000), 574);
  assert.equal(Math.round(americanToProb('+114') * 1000), 467);
  assert.equal(americanToProb('EVEN'), null);
  assert.equal(noVig('-135', '+114'), 0.551);
  var comp = { odds: [{ provider: { displayName: 'Draft Kings' }, details: 'ORL -2.5', spread: -2.5, overUnder: 233.5,
    moneyline: { home: { close: { odds: '-135' }, open: { odds: '-120' } }, away: { close: { odds: '+114' }, open: { odds: '+100' } } } }] };
  var mk = nbaMarket(comp);
  assert.deepEqual([mk.provider, mk.spreadHome, mk.total, mk.pHome, mk.pHomeOpen], ['Draft Kings', -2.5, 233.5, 0.551, 0.522]);
  assert.equal(nbaMarket({}), null);
  var g = { id: 'g', status: 'SCHEDULED', home: 'Orlando Magic', away: 'Atlanta Hawks', utcDate: '2026-11-01T00:00:00Z', market: mk,
    projection: { favorite: 'Orlando Magic', tag: 'Moderate edge', modelVersion: 'v', probs: { home: 0.66, away: 0.34 } } };
  var j1 = buildNbaJournal(null, [g], '2026-10-30T00:00:00Z');
  g.market = Object.assign({}, mk, { pHome: 0.6, observedAt: '2026-10-31T00:00:00Z' });
  var j2 = buildNbaJournal(j1, [g], '2026-10-31T00:00:00Z');
  assert.equal(j2.preds.g.mktHome, 0.6); assert.equal(j2.preds.g.pHome, 0.66);
  var done = Object.assign({}, g, { status: 'FINISHED', score: { home: 90, away: 100 } });
  var j3 = buildNbaJournal(j2, [done], '2026-11-01T05:00:00Z');
  assert.equal(j3.preds.g.brier, 0.4356); assert.equal(j3.preds.g.mktBrier, 0.36);
  assert.deepEqual(j3.stats.market, { n: 1, modelBrier: 0.4356, marketBrier: 0.36, favorites: 1, modelCorrect: 0, marketCorrect: 0 });
});

test('NBA freezes bookmaker observations at tip-off and excludes unverified legacy quote timing',()=>{
  const g={id:'g',status:'SCHEDULED',home:'H',away:'A',utcDate:'2026-10-13T10:00:00Z',market:{pHome:0.6,observedAt:'2026-10-13T09:00:00Z'},projection:{favorite:'H',tag:'Moderate lean',probs:{home:0.7,away:0.3}}};
  const pre=buildNbaJournal(null,[g],'2026-10-13T09:00:00Z');
  for(const now of ['2026-10-13T10:00:00Z','2026-10-13T11:00:00Z']){
    const after=buildNbaJournal(pre,[{...g,market:{pHome:0.99}}],now);assert.equal(after.preds.g.mktHome,0.6);assert.equal(after.preds.g.mktSeenAt,'2026-10-13T09:00:00Z');
  }
  const done={...g,status:'FINISHED',score:{home:110,away:90}};
  const legacy={preds:{g:{...pre.preds.g,mktBrier:0.01,resolved:true,brier:0.09,correct:true}}};delete legacy.preds.g.mktSeenAt;
  const scored=buildNbaJournal(legacy,[done],'2026-10-13T12:00:00Z');assert.equal(scored.stats.resolved,1);assert.equal(scored.stats.market,null);
});
test('the last forecast inside a day of tip-off is scored beside the first pick, which never moves',()=>{
  const tip='2026-12-10T18:00:00Z',g=(p,more)=>({id:'g',status:'SCHEDULED',home:'H',away:'A',utcDate:tip,market:{pHome:0.4,observedAt:'2026-12-10T07:00:00Z'},projection:{favorite:p>=.55?'H':p<=.45?'A':null,tag:'x',probs:{home:p,away:1-p}},...more});
  const over={status:'FINISHED',score:{home:100,away:101}};
  let j=buildNbaJournal(null,[g(.7)],'2026-12-01T00:00:00Z');assert.equal(j.preds.g.gdHome,undefined,'nine days out is not game day');
  j=buildNbaJournal(j,[g(.6)],'2026-12-10T01:00:00Z');assert.equal(j.preds.g.gdHome,.6);
  j=buildNbaJournal(j,[g(.42)],'2026-12-10T07:00:00Z');
  j=buildNbaJournal(j,[g(.9)],tip);assert.equal(j.preds.g.gdHome,.42,'nothing at or after tip-off');
  const done=buildNbaJournal(j,[g(.9,over)],'2026-12-10T23:00:00Z');
  assert.equal(done.preds.g.pHome,.7);assert.equal(done.preds.g.correct,false);
  assert.deepEqual(done.stats.gameDay,{n:1,picks:1,correct:1,firstCorrect:0,quoted:1,marketCorrect:1,brier:.1764,legacy:0,paired:{n:1,firstBrier:.49,formBrier:.1764,marketBrier:.16,firstCorrect:0,formCorrect:1}});
  // It became a toss-up: no pick, Brier only.
  const toss=buildNbaJournal(buildNbaJournal(j,[g(.51)],'2026-12-10T12:00:00Z'),[g(.9,over)],'2026-12-10T23:00:00Z').stats.gameDay;
  assert.deepEqual([toss.n,toss.picks,toss.correct,toss.brier],[1,0,0,.2601]);
  // Put back three days: that forecast was no longer the game-day one.
  const later=buildNbaJournal(j,[g(.9,{...over,utcDate:'2026-12-13T18:00:00Z'})],'2026-12-13T23:00:00Z');
  assert.equal(later.stats.gameDay,null);assert.equal(later.stats.resolved,1);
  // Other opponents under the same id leave it alone.
  assert.equal(buildNbaJournal(j,[g(.8,{away:'B'})],'2026-12-10T12:00:00Z').preds.g.gdHome,.42);
});

test('a full season keeps counting: games past the newest 500 move to the archive and every figure stays the same',()=>{
  const day=86400000,start=Date.parse('2026-10-20T00:00:00Z'),iso=t=>new Date(t).toISOString();
  const row=i=>{const tip=start+Math.floor(i/8)*day+18*3600000,p=[.7,.38,.58,.81][i%4],home='H'+i,away='A'+i,winner=i%3?home:away,y=winner===home?1:0,q=i%5?.62:null,clip=x=>Math.round((x-y)**2*1e4)/1e4;
    const r={id:'n'+i,home,away,pHome:p,favorite:p>.5?home:away,favPct:Math.round(Math.max(p,1-p)*100),tag:p>.75||p<.25?'Strong lean':'Moderate lean',firstSeen:iso(tip-20*day),utcDate:iso(tip),modelVersion:'v',resolved:true,winner,
      correct:(p>.5?home:away)===winner,brier:clip(p),logLoss:Math.round(-Math.log(y?p:1-p)*1e4)/1e4,resolvedAt:iso(tip+4*3600000),gdHome:p>.5?.52:.3,gdSeenAt:iso(tip-9*3600000)};
    return q==null?r:{...r,mktHome:q,mktSeenAt:iso(tip-9*3600000),marketTimingVerified:true,mktBrier:clip(q)};};
  const all=Array.from({length:1350},(_,i)=>row(i)),preds=n=>Object.fromEntries(all.slice(0,n).map(r=>[r.id,r]));
  const once=buildNbaJournal({preds:preds(1350)},[],'2027-06-20T00:00:00Z');
  assert.equal(once.stats.resolved,1350);assert.equal(Object.keys(once.preds).length,500);
  assert.ok(once.preds.n1349&&!once.preds.n0);
  const again=buildNbaJournal(once,[],'2027-06-20T00:00:00Z');
  assert.deepEqual(again.stats,once.stats,'the same figures when 850 of them come back from the archive');assert.equal(again.archive,once.archive);
  // Rolling over in steps, as it will in season, ends in the same place.
  let j=buildNbaJournal({preds:preds(600)},[],'2027-06-20T00:00:00Z');
  for(let n=600;n<1350;n+=250)j=buildNbaJournal({...j,preds:{...j.preds,...Object.fromEntries(all.slice(n,n+250).map(r=>[r.id,r]))}},[],'2027-06-20T00:00:00Z');
  assert.deepEqual(j.stats,once.stats);
  // An archived game still in the feed is not locked a second time.
  const old={id:'n0',status:'SCHEDULED',home:'H0',away:'A0',utcDate:'2027-06-21T00:00:00Z',projection:{favorite:'H0',tag:'x',probs:{home:.6,away:.4}}};
  assert.equal(buildNbaJournal(once,[old],'2027-06-20T00:00:00Z').stats.pending,0);
  const leaves=o=>o&&typeof o==='object'?Object.values(o).reduce((a,v)=>a+leaves(v),0):1;
  assert.ok(JSON.stringify(once).length<900000,'inside the 1 MiB document limit');assert.ok(leaves(once)*2<32000,'inside the 40,000 index entries, with room for 230 open picks');
  assert.throws(()=>buildNbaJournal({preds:{},archive:'[broken'},[],'2027-06-20T00:00:00Z'),'an unreadable archive stops the write instead of dropping it');
});

test('tennis locks only scheduled future matches and rejects unknown times, live locks and replacement opponents',()=>{
  const g={id:'g',status:'SCHEDULED',date:'2026-10-13T10:00:00Z',players:[{name:'A'},{name:'B'}],proj:{a:0.7,favorite:'A',favPct:70,tag:'Moderate'}};
  const now='2026-10-13T09:00:00Z',pre=buildTennisJournal(null,[g],now),original=JSON.stringify(pre);
  for(const changed of [{...g,status:'LIVE'},{...g,date:null},{...g,date:now}])assert.equal(buildTennisJournal(null,[changed],now).stats.pending,0);
  const wrong={...g,status:'FINISHED',players:[{name:'A',winner:true},{name:'C'}]};assert.equal(buildTennisJournal(pre,[wrong],'2026-10-13T12:00:00Z').stats.resolved,0);
  const draw={rounds:[{matches:[{...g,status:'LIVE',proj:g.proj}]}]};enrichTennisDraw(draw,{A:{rank:1,points:1000},B:{rank:2,points:900}},now);assert.equal(draw.rounds[0].matches[0].proj,undefined);
  const legacy={preds:{g:{...pre.preds.g,resolved:true,brier:0.09,correct:true}}};delete legacy.preds.g.utcDate;
  const audited=buildTennisJournal(legacy,[],now);assert.equal(audited.stats.resolved,0);assert.equal(audited.stats.timingExcluded,1);assert.ok(audited.preds.g);assert.equal(JSON.stringify(pre),original);
});

test('the tennis record keeps counting past 500: older picks move to the archive and every figure stays the same',()=>{
  const day=86400000,start=Date.parse('2026-08-17T00:00:00Z'),iso=t=>new Date(t).toISOString(),now='2027-12-31T00:00:00Z';
  const row=i=>{const at=start+Math.floor(i/5)*day+15*3600000,pA=[.7,.38,.543,.15][i%4],a='Zoë A'+i,b='B'+i,winner=i%3?a:b,y=winner===a?1:0,fav=pA>.5?a:b,pct=Math.round(Math.max(pA,1-pA)*100);
    const r={id:'t'+i,tournament:'Event '+(i>>6),tier:'masters',tour:i%2?'men':'women',round:'Round '+(i%4+1),playerA:a,playerB:b,pA,favorite:fav,favPct:pct,tag:pct>=75?'Strong':pct>=65?'Moderate':pct>=55?'Lean':'Toss-up',
      firstSeen:iso(at-2*day),utcDate:iso(at),resolved:true,winner,correct:fav===winner,brier:Math.round((pA-y)**2*1e4)/1e4,logLoss:Math.round(-Math.log(y?pA:1-pA)*1e4)/1e4,resolvedAt:iso(at+4*3600000)};
    if(i<40)delete r.utcDate; // August 2026: start times were not saved yet
    return r;};
  const all=Array.from({length:1300},(_,i)=>row(i)),preds=(from,to)=>Object.fromEntries(all.slice(from,to).map(r=>[r.id,r]));
  const open={...row(2000),resolved:false},gone={...row(2001),id:'t2001-replaced-1',resolved:false,notPlayed:iso(start),playedInstead:'C v D'};
  for(const p of [open,gone])for(const k of ['winner','correct','brier','logLoss','resolvedAt'])delete p[k];
  const input={preds:{...preds(0,1300),t2000:open,'t2001-replaced-1':gone}},saved=JSON.stringify(input),once=buildTennisJournal(input,[],now),s=once.stats;
  assert.equal(s.resolved,1260);assert.equal(s.timingExcluded,40);assert.equal(s.pending,1);assert.equal(s.notPlayed,1);
  assert.equal(s.accuracy,Math.round(all.slice(40).filter(r=>r.correct).length/1260*100));
  assert.equal(Object.keys(once.preds).length,502,'the newest 500 scored, and every pick not scored');assert.ok(once.preds.t1299&&!once.preds.t0&&once.preds.t2000&&once.preds['t2001-replaced-1']);
  assert.equal(JSON.stringify(input),saved,'the saved record is not edited in place');
  const again=buildTennisJournal(once,[],now);
  assert.deepEqual(again.stats,s,'the same figures when 800 of them come back from the archive');assert.equal(again.archive,once.archive);assert.deepEqual(again.preds,once.preds);
  // Rolling over in steps, as it will through the year, ends in the same place.
  let j=buildTennisJournal({preds:preds(0,480)},[],now);assert.equal(j.archive,'','nothing is packed before 500');
  for(let n=480;n<1300;n+=41)j=buildTennisJournal({...j,preds:{...j.preds,...preds(n,n+41)}},[],now);
  assert.deepEqual({...j.stats,pending:1,notPlayed:1},s);assert.equal(JSON.parse(j.archive).length,800);
  // An archived match still in the feed is neither picked nor scored a second time.
  const m={id:'t50',tournament:'E',tier:'masters',tour:'women',round:'Final',status:'SCHEDULED',date:'2028-01-02T00:00:00Z',players:[{name:'X'},{name:'Y'}],proj:{a:.6,favorite:'X',favPct:60,tag:'Lean'}};
  assert.deepEqual(buildTennisJournal(once,[m],now).stats,s);assert.deepEqual(buildTennisJournal(once,[{...m,status:'FINISHED',date:now,players:[{name:'X',winner:true},{name:'Y'}]}],now).stats,s);
  const leaves=o=>o&&typeof o==='object'?Object.values(o).reduce((a,v)=>a+leaves(v),0):1;
  assert.ok(JSON.stringify(once).length<800000,'inside the 1 MiB document limit');assert.ok(leaves(once)*2<32000,'inside the 40,000 index entries');
  assert.throws(()=>buildTennisJournal({preds:{},archive:'[broken'},[],now),'an unreadable archive stops the write instead of dropping it');
});
test('a withdrawal closes the tennis pick unscored and the new pairing gets its own',()=>{
  // Ningbo, 20 October 2026: Wang Xiyu withdrew and Parks took the slot.
  const m=(names,over)=>({id:'185543',tournament:'BNB Ningbo Open',tier:'tour500',tour:'women',round:'Round 1',status:'SCHEDULED',date:'2026-10-20T05:00Z',
    players:names.map(name=>({name})),proj:{a:0.42,favorite:names[1],favPct:58,tag:'Lean'},...over});
  const won=(names,w)=>m(names,{status:'FINISHED',proj:null,players:names.map(name=>({name,winner:name===w}))});
  const first=buildTennisJournal(null,[m(['Wang Xiyu','Sara Bejlek'])],'2026-10-17T14:42:00Z');
  const saved=JSON.stringify(first);
  // An empty slot is not a replacement: the pick waits.
  const waiting=buildTennisJournal(first,[m(['TBD','Sara Bejlek'],{proj:null})],'2026-10-19T10:00:00Z');
  assert.equal(waiting.stats.pending,1);assert.equal(waiting.stats.notPlayed,0);
  const swapped=buildTennisJournal(waiting,[m(['Alycia Parks','Sara Bejlek'])],'2026-10-20T03:02:00Z');
  assert.equal(swapped.stats.notPlayed,1);assert.equal(swapped.stats.pending,1);
  assert.equal(swapped.preds['185543'].playerA,'Alycia Parks');assert.equal(swapped.preds['185543'].firstSeen,'2026-10-20T03:02:00Z');
  const old=swapped.preds['185543-replaced-1'];
  assert.equal(old.playerA,'Wang Xiyu');assert.equal(old.id,'185543-replaced-1');assert.equal(old.playedInstead,'Alycia Parks v Sara Bejlek');assert.equal(old.resolved,false);
  const done=buildTennisJournal(swapped,[won(['Alycia Parks','Sara Bejlek'],'Sara Bejlek')],'2026-10-21T02:57:00Z');
  assert.equal(done.stats.resolved,1);assert.equal(done.stats.accuracy,100);assert.equal(done.stats.pending,0);assert.equal(done.stats.notPlayed,1);
  assert.equal(done.preds['185543'].winner,'Sara Bejlek');assert.equal(done.preds['185543-replaced-1'].winner,undefined);
  // First seen after the match is over: closed, and no pick made with hindsight.
  const late=buildTennisJournal(first,[won(['Alycia Parks','Sara Bejlek'],'Sara Bejlek')],'2026-10-21T02:57:00Z');
  assert.deepEqual([late.stats.resolved,late.stats.pending,late.stats.notPlayed],[0,0,1]);assert.equal(late.preds['185543'],undefined);
  // Running the same day twice changes nothing more, and a second withdrawal keeps both.
  assert.deepEqual(Object.keys(buildTennisJournal(late,[won(['Alycia Parks','Sara Bejlek'],'Sara Bejlek')],'2026-10-21T09:00:00Z').preds),['185543-replaced-1']);
  assert.equal(buildTennisJournal(swapped,[m(['Magda Linette','Sara Bejlek'])],'2026-10-20T04:00:00Z').preds['185543-replaced-2'].playerA,'Alycia Parks');
  assert.equal(JSON.stringify(first),saved,'the saved record is not edited in place');
});
test('the same two players spelled another way are still the same tennis match',()=>{
  const pick={id:'s1',tournament:'T',tier:'masters',tour:'men',round:'Final',status:'SCHEDULED',date:'2026-10-20T05:00Z',players:[{name:'Gaël Monfils'},{name:'Wang Xiyu'}],proj:{a:0.6,favorite:'Gaël Monfils',favPct:60,tag:'Lean'}};
  const pre=buildTennisJournal(null,[pick],'2026-10-19T00:00:00Z');
  const end=buildTennisJournal(pre,[{...pick,status:'FINISHED',proj:null,players:[{name:'Xiyu Wang',winner:false},{name:'Gael MONFILS',winner:true}]}],'2026-10-21T00:00:00Z');
  assert.equal(end.stats.notPlayed,0);assert.equal(end.stats.resolved,1);assert.equal(end.preds.s1.winner,'Gaël Monfils');assert.equal(end.preds.s1.correct,true);
});
test('a tennis pick is scored from ESPN after its tournament has left the page',async()=>{
  // Tokyo, 1 November 2026: three tournaments ended that day and the page keeps two.
  const final={id:'185689',date:'2026-11-01T03:05Z',round:{id:'7',displayName:'Final'},status:{type:{state:'post',completed:true}},
    competitors:[{athlete:{displayName:'Diana Shnaider'},winner:true},{athlete:{displayName:'Leylah Fernandez'},winner:false}]};
  const other={...final,id:'9',date:'2030-01-01T00:00Z',status:{type:{state:'pre'}},competitors:[{athlete:{displayName:'A'}},{athlete:{displayName:'B'}}]};
  const doubles={id:'d',competitors:[{},{}]};
  const feed=tennisFeedMatches([{groupings:[{competitions:[final,other,doubles]}]},{groupings:[{competitions:[final]}]},{}]);
  assert.deepEqual(feed.map(x=>x.id).sort(),['185689','9']);
  const pick={id:'185689',tournament:'Toray',tier:'tour500',tour:'women',round:'Final',playerA:'Diana Shnaider',playerB:'Leylah Fernandez',pA:0.543,favorite:'Diana Shnaider',favPct:54,tag:'Toss-up',firstSeen:'2026-10-31T16:34:08.265Z',utcDate:'2026-11-01T03:00Z',resolved:false};
  // An older scored pick with no start time stays as it is, out of the accuracy.
  const old={...pick,id:'8',resolved:true,winner:'Diana Shnaider',correct:true,brier:0.2,logLoss:0.6};delete old.utcDate;feed.push({...feed.find(x=>x.id==='185689'),id:'8'});
  let wrote;const db={collection:()=>({doc:()=>({get:async()=>({exists:true,data:()=>({preds:{185689:pick,8:old}})}),set:async j=>{wrote=j;}})})};
  await updateTennisJournal(db,{tiers:{}},false);assert.equal(wrote.stats.pending,1,'without the feed it waits');
  const page={tiers:{}};await updateTennisJournal(db,page,false,feed);
  assert.equal(wrote.stats.resolved,1);assert.equal(wrote.preds['185689'].winner,'Diana Shnaider');assert.equal(wrote.stats.pending,0);
  assert.deepEqual(wrote.preds[8],old);assert.equal(wrote.stats.timingExcluded,1);
  assert.deepEqual(Object.keys(wrote.preds).sort(),['185689','8'],'a match that is not on the page never gets a pick');
  assert.deepEqual(Object.keys(page),['tiers','projectionJournal'],'the feed is not saved with the page');
});

test('the last good tennis rankings stand in for three weeks when ESPN sends none',async()=>{
  const list=(n,tag)=>Object.fromEntries(Array.from({length:n},(_,i)=>[tag+i,{rank:i+1,points:9000-i}])),T='2027-01-01T05:00:00.000Z';
  const first=settleTennisRanks(null,{atp:list(150,'M'),wta:list(150,'W')},T);
  assert.deepEqual(first.rankings,{atp:{state:'live',asOf:T},wta:{state:'live',asOf:T}});assert.equal(tennisRanksIssue(first.rankings),'');
  // 2 January: both lists empty. The saved ones are used and keep their own date.
  const kept=settleTennisRanks(first.save,{atp:{},wta:{}},'2027-01-02T05:00:00.000Z');
  assert.deepEqual(kept.maps.wta.W3,{rank:4,points:8997});assert.deepEqual(kept.rankings.wta,{state:'kept',asOf:T});
  assert.deepEqual(kept.save,{},'an old list is never saved again as a new one');assert.equal(tennisRanksIssue(kept.rankings),'');
  // A stub is not a list, and one tour can come back before the other.
  const half=settleTennisRanks(first.save,{atp:list(3,'X'),wta:list(150,'N')},'2027-01-05T05:00:00.000Z');
  assert.equal(half.rankings.atp.state,'kept');assert.ok(half.maps.atp.M0&&!half.maps.atp.X0);assert.deepEqual(Object.keys(half.save),['wta']);
  // Past three weeks, or unreadable, they are not used and the lane says so.
  const old=settleTennisRanks(first.save,{},'2027-01-22T05:00:01.000Z');
  assert.deepEqual(old.maps,{atp:{},wta:{}});assert.equal(tennisRanksIssue(old.rankings),'no ATP or WTA rankings from ESPN since 2027-01-01, so no new picks there');
  assert.equal(settleTennisRanks(first.save,{},'2027-01-22T05:00:00.000Z').rankings.atp.state,'kept');
  assert.equal(settleTennisRanks({atp:{asOf:T,ranks:'[broken'}},{},T).rankings.atp.state,'none');
  assert.equal(tennisRanksIssue(settleTennisRanks(null,{atp:list(150,'M')},T).rankings),'no WTA rankings from ESPN, so no new picks there');
  // Only good lists are written, merged by tour; a dry run writes nothing and a failed read still plays on.
  const writes=[],db=(get)=>({collection:()=>({doc:(id)=>({get,set:async(v,o)=>{writes.push([id,Object.keys(v),o]);}})})}),saved=async()=>({exists:true,data:()=>first.save});
  await tennisRanks(db(saved),{atp:{},wta:{}},false,T);await tennisRanks(db(saved),{atp:list(150,'M'),wta:{}},true,T);assert.deepEqual(writes,[]);
  const r=await tennisRanks(db(async()=>{throw Error('offline');}),{atp:list(150,'M'),wta:{}},false,T);
  assert.deepEqual(writes,[['sports-tennis-rankings',['atp'],{merge:true}]]);assert.equal(r.rankings.wta.state,'none');
});

test('tennis journal failures cannot reset the saved history or publish unpersisted accuracy',async()=>{
  let writes=0;
  const db={collection:()=>({doc:()=>({get:async()=>{throw Error('offline');},set:async()=>{writes++;}})})};
  await assert.rejects(()=>updateTennisJournal(db,{tiers:{}},false),/retaining prior snapshot/);assert.equal(writes,0);
  const module={tiers:{}},failedWrite={collection:()=>({doc:()=>({get:async()=>({exists:true,data:()=>({preds:{}})}),set:async()=>{throw Error('write failed');}})})};
  await assert.rejects(()=>updateTennisJournal(failedWrite,module,false),/retaining prior snapshot/);assert.equal(module.projectionJournal,undefined);
});
test('combat audit exclusions survive the shared/public module summary',()=>{
  const stats={scored:4,favouritesWon:3,brier:0.2,unverifiedResults:7,timingExcluded:2,noWinner:1,recent:[]};
  assert.deepEqual(combatRecord(stats),{scored:4,favouritesWon:3,brier:0.2,unverifiedResults:7,timingExcluded:2,noWinner:1});
});

const trialTime = h => new Date(Date.UTC(2027, 0, 10, h)).toISOString();
const trialGame = (p, q, at = 12) => ({
  id:'trial', home:'A', away:'B', status:'SCHEDULED', stage:'regular-season', utcDate:trialTime(18),
  projection:{ modelVersion:'nba-form-v1', favorite:p >= .55 ? 'A' : p <= .45 ? 'B' : null, tag:'Watch only', probs:{home:p,away:1-p} },
  market:q == null ? null : {pHome:q, observedAt:trialTime(at)}
});
const trialFinal = { ...trialGame(.6), status:'FINISHED', score:{home:98, away:90} };
const trialHistory = [1,2,3].map(i => ({ ...trialFinal, id:'past'+i, utcDate:trialTime(-48*i) }));
const grade = prior => buildNbaJournal(prior, [trialFinal], trialTime(22));
const observe = (prior, p, q, at=12) => buildNbaJournal(prior, [...trialHistory, trialGame(p,q,at)], trialTime(at));

test('a quote from a different refresh never follows a changed game-day forecast', () => {
  const first = observe(null,.7,.62,2);
  const updated = observe(first,.39,null,12);
  const {stats, preds} = grade(updated);
  assert.equal(preds.trial.pHome,.7);
  assert.equal(stats.market.marketBrier,.1444);
  assert.equal(stats.gameDay.quoted,0);
  assert.equal(stats.gameDay.paired.n,0);
  assert.equal(stats.trial.n,1);
  assert.equal(stats.trial.form.brier,.3721);
  assert.equal(stats.trial.market.n,0);
  assert.equal(stats.gameDay.correct,0);
  const tied = grade(observe(first,.39,.5));
  assert.equal(tied.stats.market.n,1);
  assert.equal(tied.stats.market.favorites,0);
  assert.equal(tied.stats.gameDay.quoted,0);
  assert.equal(tied.stats.gameDay.paired.marketBrier,.25);
  assert.equal(tied.stats.trial.market.n,1);
  const late = buildNbaJournal(first,[trialGame(.62,.9,19)],trialTime(13));
  assert.equal(grade(late).stats.gameDay.quoted,0);
  assert.equal(late.preds.trial.mktHome,.62);
  const absent = grade(first);
  delete absent.preds.trial.gdSeenAt;
  assert.equal(grade(absent).stats.gameDay,null);
  const historical = grade(first);
  delete historical.preds.trial.gdSnapshot;
  historical.preds.trial.mktSeenAt = trialTime(10);
  assert.equal(grade(historical).stats.gameDay.quoted,0);
  assert.equal(grade(historical).stats.trial.n,0);
});

test('all-toss games contribute probabilities without creating fictitious first picks', () => {
  const first = observe(null,.53,.7);
  const s = grade(first).stats;
  assert.equal(s.resolved,0);
  assert.equal(s.gameDay.picks,0);
  assert.equal(s.gameDay.n,1);
  assert.equal(s.gameDay.brier,.2209);
  assert.equal(s.trial.n,1);
  assert.equal(s.trial.form.picks,0);
  assert.equal(s.trial.form.brier,.2209);
  assert.equal(s.trial.margin.brier,Math.round((1/(1+Math.exp(-(48/11+2)/8))-1)**2*1e4)/1e4);
  assert.equal(grade(observe(first,.72,.68,15)).stats.accuracy,100);
  const moved = buildNbaJournal(first,[{...trialFinal,utcDate:trialTime(50)}],trialTime(56));
  assert.equal(moved.stats.trial.n,0);
  assert.equal(moved.stats.gameDay,null);
});

test('trial freezes its first 300 forward pairs across archive rollover', () => {
  const base = grade(observe(null,.55,.64)).preds.trial;
  const preds = {};
  for (let i=0;i<820;i++) {
    const at = h => trialTime(i*24+h);
    preds[i] = {...base,id:String(i),firstSeen:at(12),utcDate:at(18),finalTip:at(18),
      gdSeenAt:at(12),mktSeenAt:at(12),resolvedAt:at(22),
      gdSnapshot:JSON.stringify({...JSON.parse(base.gdSnapshot),tip:at(18),quoteAt:at(12),margin:i<300?.8:.1})};
  }
  const j=buildNbaJournal({preds},[],trialTime(20000));
  assert.equal(j.stats.trial.n,300);
  assert.equal(j.stats.trial.margin.brier,.04);
  assert.equal(j.stats.trial.decision,'review');
  assert.equal(j.stats.trial.market.n,300);
  assert.equal(j.stats.gameDay.n,820);
  const oneMissing = {...preds[0],gdSnapshot:JSON.stringify({...JSON.parse(preds[0].gdSnapshot),margin:null})};
  const incomplete = buildNbaJournal({preds:{...preds,0:oneMissing}},[],trialTime(20000));
  assert.equal(incomplete.stats.trial.eligible,301);
  assert.equal(incomplete.stats.trial.decision,'extend');
  assert.ok(j.archive.startsWith('gz1:'));

  assert.deepEqual(buildNbaJournal(j,[],trialTime(20010)).stats,j.stats);
});

test('tennis athlete ids survive abbreviation, reversal and ambiguous missing ids',()=>{
  const players=[{name:'Alice Smith',athleteId:'1'},{name:'Bob Doe',athleteId:'2'}];
  const m={id:'t1',players,date:trialTime(15),status:'SCHEDULED',proj:{a:.7,tag:'Moderate',favorite:'Alice Smith',favPct:70}};
  const prior=buildTennisJournal(null,[m],trialTime(9));
  const end = (a,prev=prior) => buildTennisJournal(prev,[{...m,status:'FINISHED',players:[players[1],{...a,winner:true}]}],trialTime(20));
  const unknown=end({name:'A. Smith',shortOnly:true});
  assert.equal(unknown.stats.identityUnverified,1);
  assert.equal(unknown.stats.notPlayed,0);
  const verified=end({name:'A. Smith',athleteId:'1'},unknown);
  assert.equal(verified.stats.identityUnverified,0);
  assert.equal(verified.stats.accuracy,100);
  assert.equal(verified.preds.t1.winner,'Alice Smith');
  assert.equal(end({name:'Alice Smith',athleteId:'3'}).stats.notPlayed,1);
});

test('a tennis player id is read from where ESPN sends it, on the page and in the whole feed',()=>{
  // The shape of ESPN's own feed on 2 January 2027: the id is beside the athlete.
  const side=(id,name)=>({id,uid:'s:850~l:900~a:'+id,type:'athlete',athlete:{guid:'c837b059',displayName:name,shortName:name[0]+'. '+name.split(' ').pop(),fullName:name}});
  const comp={id:'187373',date:'2027-01-04T05:00Z',round:{id:'1',displayName:'Round 1'},status:{type:{state:'pre'}},competitors:[side('14147','Melisa Ercan'),side('-4','TBD')]};
  const ids=m=>m.players.map(p=>p.athleteId);
  const event={id:'e',name:'US Open',date:'2027-01-04T00:00Z',groupings:[{grouping:{displayName:"Women's Singles"},competitions:[comp]}]};
  assert.deepEqual(ids(tennisFeedMatches([event])[0]),['14147',null],'a TBD placeholder is not a player');
  const draws=Object.values(normTennisEvent(event,'wta').draws).filter(Boolean);
  assert.deepEqual(ids(draws[0].rounds[0].matches[0]),['14147',null]);
  // A saved pick with no ids takes them by name, then a namesake in the slot closes it.
  const at=(id,a,b)=>tennisFeedMatches([{groupings:[{competitions:[{...comp,id,competitors:[a,b]}]}]}]);
  const pick={id:'5',playerA:'Anna Kalinskaya',playerB:'Coco Gauff',pA:.4,favorite:'Coco Gauff',favPct:60,tag:'Lean',firstSeen:'2027-01-01T00:00:00Z',utcDate:'2027-01-04T05:00Z',resolved:false};
  const named=buildTennisJournal({preds:{5:pick}},at('5',side('1','Anna Kalinskaya'),side('2','Coco Gauff')),'2027-01-02T00:00:00Z');
  assert.deepEqual([named.preds['5'].idA,named.preds['5'].idB],['1','2']);
  const swapped=buildTennisJournal(named,at('5',side('3','Anna Bondar'),side('2','Coco Gauff')),'2027-01-03T00:00:00Z');
  assert.equal(swapped.stats.notPlayed,1);assert.equal(swapped.stats.identityUnverified,0);
});

test('historical pairing verifies each archived quote and never seeds the forward trial',async()=>{
  const old=grade(observe(null,.69,.31));
  const p=old.preds.trial;
  delete p.gdSnapshot;
  p.mktSeenAt=trialTime(17);
  const db={collection:()=>({doc:k=>k}),getAll:async()=>[{data:()=>({modules:{nba:{
    refreshStatus:'ok',lastSuccessfulAt:trialTime(12),matches:[trialGame(.69,.67)]}}})}]};
  const prior=await recoverNbaPairs(db,old,{refreshStatus:'ok',matches:[trialFinal]});
  const s=grade(prior).stats;
  assert.equal(p.gdSnapshot,undefined);
  assert.equal(s.trial.n,0);
  assert.equal(s.gameDay.legacy,1);
  assert.equal(s.gameDay.marketCorrect,1);
  assert.equal(s.gameDay.paired.marketBrier,.1089);
  assert.equal(s.market.marketCorrect,0);
  const different={...old,preds:{trial:{...p,gdHome:.55}}};
  assert.equal(grade(await recoverNbaPairs(db,different)).stats.gameDay.quoted,0);
  assert.equal(await recoverNbaPairs({},Object.assign(prior,{pairedHistory:true})),prior);
});
