import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFightTitle, fightMarket, normFight, buildCombatJournal, buildCombatView, combatIssue, fetchCombatFights, isResolved, overdueFights } from './combat.js';

const NOW = Date.parse('2026-10-13T06:00:00Z');
test('combat timing, settlement and legacy audits stay conservative',()=>{
  const f=normFight(ev('timing','A vs. B',['A','B'],['0.6','0.4']),'boxing',NOW);
  const pre=buildCombatJournal(null,[f],'2026-10-17T20:59:59Z');
  assert.equal(buildCombatJournal(null,[f],'2026-10-17T21:00:00Z').fights.timing,undefined);
  const post=buildCombatJournal(pre,[{...f,fighters:[{name:'A',pct:99},{name:'B',pct:1}]}],'2026-10-17T21:00:01Z');
  assert.deepEqual(post.fights.timing.pct,[60,40]);
  assert.equal(normFight(ev('live','A vs. B',['A','B'],['0.99','0.01']),'boxing',Date.parse('2026-10-17T22:00:00Z')).status,'awaiting result');
  for(const [oracle,prices] of [['disputed',['1','0']],['proposed',['1','0']],['',['1','0']],['resolved',['0.99','0.01']]]){
    const e=ev('x','A vs. B',['A','B'],prices,{closed:true});e.markets[1].umaResolutionStatus=oracle;
    const pending=normFight(e,'boxing',NOW);assert.equal(pending.winner,null);assert.equal(pending.status,'awaiting result');
  }
  const noWinner=normFight(ev('void','A vs. B',['A','B'],['0.5','0.5'],{closed:true}),'boxing',NOW);
  const j=buildCombatJournal(null,[noWinner],'2026-10-20T00:00:00Z');assert.equal(j.stats.scored,0);assert.equal(j.stats.noWinner,1);
  const prior={fights:{legacy:{id:'legacy',winner:'A',winnerPct:60,pct:[60,40],names:['A','B'],date:'2026-10-17T21:00:00Z'},
    late:{id:'late',pct:[99,1],names:['A','B'],date:'2026-10-17T21:00:00Z',seenAt:'2026-10-17T22:00:00Z'}}};
  const original=JSON.stringify(prior),done=normFight(ev('late','A vs. B',['A','B'],['1','0'],{closed:true}),'boxing',NOW);
  const checked=buildCombatJournal(prior,[done],'2026-10-20T00:00:00Z');assert.equal(checked.stats.scored,0);assert.equal(checked.stats.unverifiedResults,1);assert.equal(checked.stats.timingExcluded,1);assert.equal(JSON.stringify(prior),original);
  const unknown=ev('unknown','A vs. B',['A','B'],['0.6','0.4']);delete unknown.markets[1].gameStartTime;unknown.endDate='2026-10-30T00:00:00Z';
  assert.equal(normFight(unknown,'boxing',NOW).date,null);
  const missing=ev('missing','A vs. B',['A','B'],['1',null],{closed:true});assert.equal(normFight(missing,'boxing',NOW),null);
});
function ev(id, title, names, prices, extra = {}) {
  return Object.assign({ id, title, slug: 'slug-' + id, volume: 5000, liquidity: 20000,
    markets: [{ outcomes: '["Yes","No"]', outcomePrices: '["0.4","0.6"]', sportsMarketType: 'ufc_go_the_distance' },
      { outcomes: JSON.stringify(names), outcomePrices: JSON.stringify(prices), sportsMarketType: 'moneyline', gameStartTime: '2026-10-17 21:00:00+00', closed: extra.closed || false,umaResolutionStatus:extra.closed ? 'resolved' : '' }] }, extra);
}

test('fight titles split into card, bout, weight class and card segment', () => {
  assert.deepEqual(parseFightTitle('UFC Fight Night: Mike Malott vs. Joaquin Buckley (Welterweight, Main Card)'),
    { card: 'UFC Fight Night', bout: 'Mike Malott vs. Joaquin Buckley', weightClass: 'Welterweight', segment: 'Main Card' });
  assert.deepEqual(parseFightTitle('Daniel Dubois vs. Fabio Wardley'), { card: '', bout: 'Daniel Dubois vs. Fabio Wardley', weightClass: '', segment: '' });
  assert.equal(parseFightTitle('Will Jake Paul run for office?'), null);
});

test('the moneyline gives chances only when the market is real; Filipino fighters are flagged', () => {
  const f = normFight(ev('1', 'Jerwin Ancajas vs. Someone', ['Jerwin Ancajas', 'Someone'], ['0.62', '0.38']), 'boxing', NOW);
  assert.deepEqual(f.fighters, [{ name: 'Jerwin Ancajas', pct: 62 }, { name: 'Someone', pct: 38 }]);
  assert.equal(f.filipino, true); assert.equal(f.status, 'upcoming'); assert.equal(f.date, '2026-10-17T21:00:00.000Z');
  assert.equal(f.url, 'https://polymarket.com/event/slug-1');
  const empty = normFight(ev('2', 'A vs. B', ['A', 'B'], ['0.5', '0.5'], { volume: 5, liquidity: 1 }), 'boxing', NOW);
  assert.equal(empty.priced, false); assert.equal(empty.fighters[0].pct, null);
  const past = normFight(Object.assign(ev('3', 'A vs. B', ['A', 'B'], ['0.5', '0.5']), {}), 'boxing', Date.parse('2026-10-19T00:00:00Z'));
  assert.equal(past.status, 'awaiting result');
  assert.equal(fightMarket({ markets: [{ outcomes: '["Yes","No"]' }] }), null);
});

test('the journal keeps the last pre-fight chance, then scores the winner; late-seen results stay unscored', () => {
  const up = normFight(ev('9', 'UFC 333: Dvalishvili vs. Yan (Bantamweight, Main Card)', ['Dvalishvili', 'Yan'], ['0.39', '0.61']), 'ufc', NOW);
  const j1 = buildCombatJournal(null, [up], '2026-10-13T06:00:00Z');
  const up2 = normFight(ev('9', 'UFC 333: Dvalishvili vs. Yan (Bantamweight, Main Card)', ['Dvalishvili', 'Yan'], ['0.35', '0.65']), 'ufc', NOW);
  const j2 = buildCombatJournal(j1, [up2], '2026-10-14T06:00:00Z');
  assert.deepEqual(j2.fights['9'].pct, [35, 65]);
  const done = normFight(ev('9', 'UFC 333: Dvalishvili vs. Yan (Bantamweight, Main Card)', ['Dvalishvili', 'Yan'], ['1', '0'], { closed: true }), 'ufc', NOW);
  const late = normFight(ev('10', 'X vs. Y', ['X', 'Y'], ['0', '1'], { closed: true }), 'boxing', NOW);
  const j3 = buildCombatJournal(j2, [done, late], '2026-10-25T06:00:00Z');
  assert.equal(j3.fights['9'].winnerPct, 35);
  assert.deepEqual(j3.stats.recent.map(r => [r.winner, r.winnerPct, r.loser]), [['Dvalishvili', 35, 'Yan'], ['Y', null, 'X']]);
  assert.equal(j3.stats.scored, 1); assert.equal(j3.stats.favouritesWon, 0); assert.equal(j3.stats.brier, 0.4225);
  assert.deepEqual(buildCombatJournal(j3, [done], '2026-10-26T00:00:00Z').fights['9'].winnerPct, 35);
});

// From 13 Dec 2026 nothing settled: only UMA's "resolved" was accepted.
test('every documented finished marker settles a closed fight; an open, proposed or disputed one never does', () => {
  const m = (uma, v2, closed = true) => ({ closed, umaResolutionStatus: uma, resolutionStatus: v2 });
  for (const [market, want] of [[m('resolved'), true], [m('settled'), true], [m(null, 'resolved'), true], [m('', 'resolved'), true],
    [m('settled', null, false), false], [m(null, 'resolved', false), false], [m('proposed', 'resolved'), false], [m('disputed'), false], [m('requested'), false],
    [m(null, 'active'), false], [m(''), false], [undefined, false]]) assert.equal(isResolved(market), want, JSON.stringify(market));
  const e = ev('s', 'A vs. B', ['A', 'B'], ['0', '1'], { closed: true }); e.markets[1].umaResolutionStatus = 'settled';
  assert.equal(normFight(e, 'boxing', NOW).winner, 'B');
  e.markets[1].outcomePrices = '["0.01","0.99"]';
  assert.equal(normFight(e, 'boxing', NOW).winner, null, 'a finished marker without exact 1/0 prices is still no result');
});

test('an overdue fight missing from the lists is looked up by id, scored on its saved chance, and one failed lookup costs only itself', async () => {
  const now = new Date('2027-01-02T07:00:00Z'), row = (id, date, more) => ({ id, sport: 'boxing', bout: 'A vs. B', card: '', date, names: ['A', 'B'], pct: [60, 40], seenAt: '2026-12-01T00:00:00Z', marketId: '', ...more });
  const prior = { fights: { late: row('late', '2026-12-13T13:00:00.000Z'), broken: row('broken', '2026-12-19T19:00:00.000Z'),
    done: row('done', '2026-12-12T22:00:00.000Z', { winner: 'A', settlementConfirmed: true }), old: row('old', '2026-10-17T18:00:00.000Z'), ahead: row('ahead', '2027-01-09T18:00:00.000Z') } };
  const overdue = overdueFights(prior, now.getTime());
  assert.deepEqual(overdue.map(r => r.id), ['late', 'broken', 'old'], 'recent overdue and a bounded older retry');
  const asked = [], event = ev('late', 'A vs. B', ['A', 'B'], ['0', '1'], { closed: true });
  event.markets[1].gameStartTime = '2026-12-13 13:00:00+00'; event.markets[1].umaResolutionStatus = 'settled';
  const reply = body => ({ ok: true, json: async () => body });
  const log = console.log, lines = []; console.log = x => lines.push(x);
  let fights;
  try { fights = await fetchCombatFights(async url => { asked.push(url); if (url.includes('?')) return reply([]); if (url.endsWith('/late')) return reply(event); throw Error('reset'); }, now, overdue); }
  finally { console.log = log; }
  assert.equal(asked.filter(u => !u.includes('?')).length, 3);
  assert.match(lines.join(' '), /looked up: 3, now settled 1, lookup failed 2/);
  const j = buildCombatJournal(prior, fights, now.toISOString());
  assert.equal(j.fights.late.winner, 'B'); assert.equal(j.fights.late.winnerPct, 40); assert.equal(j.fights.broken.winner, undefined);
});

test('a feed that answers but has stopped is named: unsettled recent fights, or nothing listed for three weeks', () => {
  const now = Date.parse('2026-12-16T13:00:00Z'), at = d => new Date(now + d * 86400000).toISOString();
  const rows = (n, settled, day, seen) => Object.fromEntries(Array.from({ length: n }, (_, i) => [day + '-' + i, { id: day + '-' + i, date: at(day), pct: [60, 40], seenAt: at(seen), winner: i < settled ? 'A' : undefined }]));
  assert.equal(combatIssue({ fights: rows(41, 34, -5, -6) }, now), '', '7 of 41 waiting was a normal December week');
  assert.equal(combatIssue({ fights: rows(52, 38, -5, -6) }, now), '14 of 52 recent fights still have no confirmed result');
  assert.equal(combatIssue({ fights: rows(20, 0, -1, -2) }, now), '', 'yesterday\'s card is not late yet');
  assert.equal(combatIssue({ fights: rows(10, 10, -19, -20) }, now), '', 'a quiet fortnight is normal');
  assert.equal(combatIssue({ fights: rows(10, 10, -21, -22) }, now), 'no upcoming fight has been listed since 2026-11-24');
  assert.equal(combatIssue(null, now), '');
});

test('the view groups UFC by card with the main card first and keeps three weeks of boxing', () => {
  const a = normFight(ev('a', 'UFC 333: A vs. B (Bantamweight, Prelims)', ['A', 'B'], ['0.5', '0.5'], { volume: 90000 }), 'ufc', NOW);
  const b = normFight(ev('b', 'UFC 333: C vs. D (Featherweight, Main Card)', ['C', 'D'], ['0.5', '0.5'], { volume: 10 }), 'ufc', NOW);
  const far = Object.assign(normFight(ev('c', 'E vs. F', ['E', 'F'], ['0.5', '0.5']), 'boxing', NOW), { date: '2026-12-25T00:00:00Z' });
  const v = buildCombatView([a, b, far], NOW);
  assert.equal(v.cards.length, 1); assert.deepEqual(v.cards[0].fights.map(f => f.id), ['b', 'a']);
  assert.equal(v.boxing.length, 0);
});

test('prices retain precision and score a fixed side even across rollover',()=>{
  const pre = normFight(ev('p','A vs. B',['A','B'],['0.605','0.395']),'boxing',NOW);
  assert.equal(pre.pFirst,.605);
  assert.equal(pre.fighters.reduce((a,f)=>a+f.pct,0),100);
  const j=buildCombatJournal(null,[pre],new Date(NOW).toISOString());
  const result=normFight(ev('p','A vs. B',['B','A'],['1','0'],{closed:true}),'boxing',NOW);
  const scored=buildCombatJournal(j,[result],'2026-10-18T00:00:00Z');
  assert.equal(scored.stats.brier,.366);
  assert.equal(scored.stats.favouritesWon,0);
  const rows=Object.fromEntries(Array.from({length:405},(_,i)=>[i,{...scored.fights.p,id:String(i)}]));
  const first=buildCombatJournal({fights:rows},[],'2026-12-20T00:00:00Z');
  assert.equal(first.stats.scored,405);
  assert.equal(JSON.parse(first.archive).length,5);
  const next=buildCombatJournal(first,[{...result,id:'404'}],'2026-12-21T00:00:00Z');
  assert.equal(next.stats.scored,405);
  assert.equal(next.stats.bySport.boxing.brier,.366);
  assert.equal(next.stats.legacyPrices,0);
  const legacy={...scored.fights.p,pct:[61,40]};delete legacy.pFirst;
  const normalized=buildCombatJournal({fights:{p:legacy}},[],'2026-12-21T00:00:00Z');
  assert.equal(normalized.stats.legacyPrices,1);
  assert.equal(normalized.stats.brier,Math.round((61/101)**2*1e4)/1e4);
});