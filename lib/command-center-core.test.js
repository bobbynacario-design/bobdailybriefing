import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

const source = readFileSync(new URL('./command-center-core.js', import.meta.url), 'utf8');
const context = {Intl, Date, console};
vm.createContext(context);
vm.runInContext(source, context);
const {buildCommandCenter, weekdayHours} = context.CommandCenterCore;

test('numbers surface recent changes with explicit trust, not an unchanged snapshot', () => {
  const now = Date.parse('2026-10-03T00:00:00Z');
  const grounding = {schema:'daybook-grounding-mirror/1', facts:[{recordId:'cpi#r2', checks:{factVerified:true,sourceLinked:true,crossChecked:true}}], changes:[
    {id:'cpi#r2',kind:'correction',summary:'CPI: 3.1% → 3.2%',at:'2026-10-02T00:00:00Z',publisher:'Test Bureau',url:'https://example.org/cpi'},
    {id:'watch',kind:'watch',summary:'CPI: blocked',at:'2026-10-02T00:00:00Z',url:'javascript:alert(1)'},
    {id:'old',at:'2026-09-01T00:00:00Z'}, {id:'future',at:'2027-01-01T00:00:00Z'}
  ]};
  const items = buildCommandCenter({grounding},now).items;
  assert.equal(items.length,2);
  const fact = items.find(x=>x.id==='grounding-cpi#r2');
  assert.match(fact.detail,/Fact-verified.*Cross-checked/);
  assert.match(fact.detail,/Consumer approval required/);
  assert.equal(items.find(x=>x.id==='grounding-watch').url,null);
  assert.equal(buildCommandCenter({grounding:{...grounding,changes:[]}},now).items.length,0);
  assert.equal(buildCommandCenter({health:{feeds:{grounding:{status:'failed'}}}},now).items[0].source,'Reliability');
});

test('a run\'s diesel prices fold into one Morning 5 item; other numbers stay one each', () => {
  const now = Date.parse('2026-10-01T00:00:00Z');
  const at = '2026-09-30T20:15:00Z';
  const checks = {factVerified:true,sourceLinked:true,crossChecked:false};
  const city = (key, name, value) => ({recordId:'aip_tgp_diesel_'+key+'@2026-09-25#r1', unitCode:'aud_cents_per_litre', observationKey:'2026-09-25', display:value+' c/L',
    title:'Diesel terminal gate price, '+name+' (AIP average of four wholesalers, incl GST)', checks});
  const facts = [city('sydney','Sydney','271.5'), city('melbourne','Melbourne','269.5'), city('hobart','Hobart','270.4'),
    {recordId:'cpi#r1', unitCode:'pct', checks:{factVerified:true,sourceLinked:true,crossChecked:true}}];
  const changes = facts.map((f) => ({id:f.recordId, kind:'new', summary:f.recordId, at, publisher:'Australian Institute of Petroleum', url:'https://aip.com.au/pricing/terminal-gate-prices/'}));
  const items = buildCommandCenter({grounding:{schema:'daybook-grounding-mirror/1', facts, changes}}, now).items;
  assert.equal(items.length, 2);
  const fold = items.find((x) => /^grounding-fold-/.test(x.id));
  assert.equal(fold.title, 'Diesel terminal gate prices, 25 Sep 2026 (c/L): Sydney 271.5, Melbourne 269.5, Hobart 270.4');
  assert.equal(fold.detail, 'Australian Institute of Petroleum · 2026-09-30 · Fact-verified · Source-linked · Consumer approval required');
  assert.equal(fold.url, 'https://aip.com.au/pricing/terminal-gate-prices/');
  assert.equal(fold.id, 'grounding-fold-aud_cents_per_litre-' + at);
  assert.ok(items.some((x) => x.id === 'grounding-cpi#r1'));
  // A city published on another day says so.
  facts[2] = {...facts[2], observationKey:'2026-09-18'};
  const mixed = buildCommandCenter({grounding:{schema:'daybook-grounding-mirror/1', facts, changes}}, now).items.find((x) => /^grounding-fold-/.test(x.id));
  assert.equal(mixed.title, 'Diesel terminal gate prices (c/L): Sydney 271.5 (25 Sep 2026), Melbourne 269.5 (25 Sep 2026), Hobart 270.4 (18 Sep 2026)');
});

test('a run\'s network labour rates fold into one item: the latest year per series, earlier years counted', () => {
  const now = Date.parse('2026-10-01T00:00:00Z');
  const checks = {factVerified:true,sourceLinked:true,crossChecked:false};
  const rate = (seriesId, publisher, title, fy, value, url) => ({recordId:seriesId+'@'+fy+'-07-01#r1', seriesId, unitCode:'aud_per_hour', basisCode:'regulated_fee_max', kind:'regulated_fee',
    observationKey:fy+'-07-01', effectiveFrom:fy+'-07-01', effectiveTo:(Number(fy)+1)+'-06-30', display:'$'+value+'/hour', title, publisher, url, checks});
  const nswAt = '2026-09-30T07:08:06Z', sapnAt = '2026-09-30T04:18:52Z';
  const nsw = [
    ['ausgrid_quoted_labour_field_worker_ordinary','Ausgrid','Ausgrid Field worker R4 labour rate, business hours (quoted services, excl GST)','204.17','213.50','https://example.org/ausgrid'],
    ['endeavour_quoted_labour_field_worker_outdoor_after_hours','Endeavour Energy','Endeavour Energy outdoor Field Worker R4 labour rate, after hours (quoted services, excl GST)','357.31','373.64','https://example.org/endeavour'],
    ['endeavour_quoted_labour_field_worker_outdoor_ordinary','Endeavour Energy','Endeavour Energy outdoor Field Worker R4 labour rate, business hours (quoted services, excl GST)','204.17','213.50','https://example.org/endeavour'],
    ['essential_quoted_labour_field_worker_ordinary','Essential Energy','Essential Energy Field Worker R4 labour rate, normal time (quoted services, excl GST)','203.67','212.98','https://example.org/essential'],
    ['essential_quoted_labour_field_worker_overtime','Essential Energy','Essential Energy Field Worker R4 labour rate, overtime (quoted services, excl GST)','278.69','291.43','https://example.org/essential'],
  ].flatMap(([id,pub,title,fy26,fy27,url]) => [rate(id,pub,title,'2026',fy27,url), rate(id,pub,title,'2025',fy26,url)]);
  const sapn = [
    rate('sapn_quoted_labour_field_worker_ordinary','SA Power Networks','SA Power Networks Field Worker labour rate, ordinary time (quoted services, excl GST)','2026','198.12','https://example.org/sapn'),
    rate('sapn_quoted_labour_field_worker_overtime','SA Power Networks','SA Power Networks Field Worker labour rate, overtime (quoted services, excl GST)','2026','323.05','https://example.org/sapn'),
  ];
  // The award is an hourly figure too, but a minimum wage, not a network rate: it stays on its own.
  const award = {recordId:'fwo_ma000020_cw2_ordinary@2026-07-01#r1', seriesId:'fwo_ma000020_cw2_ordinary', unitCode:'aud_per_hour', basisCode:'award_min_wage', kind:'award_wage',
    title:'Building and Construction award, CW/ECW 2 (civil, weekly hire), ordinary hourly rate', display:'$30.39/hour', checks};
  const facts = nsw.concat(sapn, [award]);
  const changes = nsw.map((f) => ({id:f.recordId, kind:f.observationKey < '2026' ? 'earlier' : 'new', summary:f.recordId, at:nswAt, publisher:f.publisher, url:f.url}))
    .concat(sapn.map((f) => ({id:f.recordId, kind:'new', summary:f.recordId, at:sapnAt, publisher:f.publisher, url:f.url})),
      [{id:award.recordId, kind:'new', summary:'Award: $30.39/hour', at:sapnAt, publisher:'Fair Work Ombudsman'}]);
  const items = buildCommandCenter({grounding:{schema:'daybook-grounding-mirror/1', facts, changes}}, now).items.filter((x) => x.source === 'Numbers');
  assert.equal(items.length, 3, 'twelve rate changes become two items; the award stays one');
  const nswItem = items.find((x) => x.id === 'grounding-fold-labour_rates-' + nswAt);
  assert.equal(nswItem.title, 'Network labour rates, FY2026-27 (per hour, excl GST): Ausgrid $213.50, Endeavour Energy outdoor after hours $373.64, Endeavour Energy outdoor $213.50, Essential Energy $212.98, Essential Energy overtime $291.43; and 5 earlier periods');
  assert.equal(nswItem.detail, 'Ausgrid, Endeavour Energy, Essential Energy · 2026-09-30 · Fact-verified · Source-linked · Consumer approval required');
  assert.equal(nswItem.url, null, 'several sources: the item opens Evidence, not one of them');
  const sapnItem = items.find((x) => x.id === 'grounding-fold-labour_rates-' + sapnAt);
  assert.equal(sapnItem.title, 'Network labour rates, FY2026-27 (per hour, excl GST): SA Power Networks $198.12, SA Power Networks overtime $323.05');
  assert.equal(sapnItem.url, 'https://example.org/sapn');
  assert.ok(items.some((x) => x.id === 'grounding-' + award.recordId && x.title === 'Award: $30.39/hour'));
});

test('the Victorian rates fold under their own names: AusNet as overhead construction, with no GST basis', () => {
  const now = Date.parse('2026-12-26T00:00:00Z'), at = '2026-12-24T21:20:00Z', checks = {factVerified:true,sourceLinked:true,crossChecked:false};
  const rate = (seriesId, publisher, title, fy, value) => ({recordId:seriesId+'@'+fy+'-07-01#r1', seriesId, unitCode:'aud_per_hour', basisCode:'regulated_fee_max', kind:'regulated_fee',
    observationKey:fy+'-07-01', effectiveFrom:fy+'-07-01', effectiveTo:(Number(fy)+1)+'-06-30', display:'$'+value+'/hour', title, publisher, url:'https://example.org/'+publisher, checks});
  const facts = [
    rate('powercor_o','Powercor','Powercor Field labour rate, business hours (quoted services, excl GST)','2026','223.75'),
    rate('ausnet_o','AusNet','AusNet overhead construction labour rate, business hours (quoted services, GST not stated)','2026','154.52'),
    rate('ausnet_o','AusNet','AusNet overhead construction labour rate, business hours (quoted services, GST not stated)','2025','148.48'),
    rate('ausnet_a','AusNet','AusNet overhead construction labour rate, after hours (quoted services, GST not stated)','2026','270.40'),
  ];
  const changes = facts.map((f) => ({id:f.recordId, kind:'new', summary:f.recordId, at, publisher:f.publisher, url:f.url}));
  const items = buildCommandCenter({grounding:{schema:'daybook-grounding-mirror/1', facts, changes}}, now).items.filter((x) => x.source === 'Numbers');
  assert.deepEqual([...items.map((x) => x.title)], ['Network labour rates, FY2026-27 (per hour, excl GST): Powercor $223.75, AusNet overhead construction $154.52 (GST not stated), AusNet overhead construction after hours $270.40 (GST not stated); and 1 earlier period']);
});

test('a run\'s Wage Price Index and tow and storage fees each fold into one item; CPI stays its own', () => {
  const now = Date.parse('2026-10-01T00:00:00Z');
  const checks = {factVerified:true,sourceLinked:true,crossChecked:true};
  const wpiAt = '2026-09-29T08:18:00.468Z', towAt = '2026-09-27T13:59:26.704Z', cpiAt = '2026-09-30T20:30:00Z';
  const wpi = (id, title, display) => ({recordId:id+'@2026-Q2#r1', seriesId:id, kind:'index', unitCode:'pct', basisCode:'annual_change', title, display, observationKey:'2026-Q2', effectiveFrom:null, effectiveTo:null, jurisdiction:'AU', checks});
  const fee = (id, unitCode, title, display, jurisdiction) => ({recordId:id+'@2026-07-01#r1', seriesId:id, kind:'regulated_fee', unitCode, basisCode:'regulated_fee_max', title, display, jurisdiction,
    observationKey:'2026-07-01', effectiveFrom:'2026-07-01', effectiveTo:'2027-06-30', checks:{...checks, crossChecked:false}});
  const facts = [
    wpi('abs_wpi_all_industries_annual_change','Wage Price Index, all industries, annual change (Australia)','3.2%'),
    wpi('abs_wpi_construction_annual_change','Wage Price Index, Construction, annual change (Australia)','3.3%'),
    wpi('abs_wpi_electricity_gas_water_waste_annual_change','Wage Price Index, Electricity, gas, water and waste services, annual change (Australia)','3.6%'),
    fee('nsw_tow_accident_towing_light','aud_per_item','NSW accident towing, light vehicles: maximum charge per tow (ex GST)','$320.00 each','NSW'),
    fee('nsw_tow_storage_light_daily','aud_per_day','NSW storage of towed light vehicles: maximum charge per 24 hours (ex GST)','$18.00–$34.00/day','NSW'),
    fee('vic_atsa_accident_tow_base_fee','aud_per_item','VIC accident towing base fee (first 8 km, under 4 t GVM, controlled areas), incl GST','$289.60 each','VIC'),
    fee('vic_atsa_storage_motor_car_daily','aud_per_day','VIC storage of accident-damaged motor cars per day (locked yard to under cover), incl GST','$22.20–$32.80/day','VIC'),
    {recordId:'abs_cpi_all_groups_annual_change@2026-08#r1', seriesId:'abs_cpi_all_groups_annual_change', kind:'index', unitCode:'pct', basisCode:'annual_change', title:'CPI, all groups, annual change (Australia)', display:'4%', observationKey:'2026-08', checks},
  ];
  const at = (f) => /^abs_wpi/.test(f.seriesId) ? wpiAt : /^abs_cpi/.test(f.seriesId) ? cpiAt : towAt;
  const pub = (f) => /^abs_/.test(f.seriesId) ? 'Australian Bureau of Statistics' : /^nsw/.test(f.seriesId) ? 'NSW Fair Trading' : 'Victoria Government Gazette';
  const changes = facts.map((f) => ({id:f.recordId, kind:'new', summary:'CPI: 3.5% → 4%', at:at(f), publisher:pub(f), url:'https://example.org/'+f.seriesId}));
  const items = buildCommandCenter({grounding:{schema:'daybook-grounding-mirror/1', facts, changes}}, now).items.filter((x) => x.source === 'Numbers');
  assert.equal(items.length, 3, 'three WPI and four fee changes become two items; CPI stays one');
  const w = items.find((x) => x.id === 'grounding-fold-wpi-' + wpiAt);
  assert.equal(w.title, 'Wage Price Index, Jun qtr 2026 (annual change): all industries 3.2%; Construction 3.3%; Electricity, gas, water and waste services 3.6%');
  assert.equal(w.detail, 'Australian Bureau of Statistics · 2026-09-29 · Fact-verified · Source-linked · Cross-checked · Consumer approval required');
  const t = items.find((x) => x.id === 'grounding-fold-tow_storage-' + towAt);
  assert.equal(t.title, 'Tow and storage fees, FY2026-27: NSW tow $320.00 ex GST, NSW storage $18.00–$34.00/day ex GST, VIC tow $289.60 incl GST, VIC storage $22.20–$32.80/day incl GST');
  assert.equal(t.detail, 'NSW Fair Trading, Victoria Government Gazette · 2026-09-27 · Fact-verified · Source-linked · Consumer approval required');
  assert.ok(items.some((x) => x.id === 'grounding-abs_cpi_all_groups_annual_change@2026-08#r1' && x.title === 'CPI: 3.5% → 4%'));
});

test('an award\'s periods fold across runs, each period listed; a lone period keeps its own item', () => {
  const checks = {factVerified:true,sourceLinked:true,crossChecked:false};
  const title = 'Building and Construction award, CW/ECW 2 (civil, weekly hire), ordinary hourly rate';
  const period = (fy, display) => ({recordId:'fwo_ma000020_cw2_ordinary@'+fy+'-07-01#r1', seriesId:'fwo_ma000020_cw2_ordinary', kind:'award_wage', unitCode:'aud_per_hour', basisCode:'award_min_wage',
    title, display, observationKey:fy+'-07-01', effectiveFrom:fy+'-07-01', effectiveTo:(Number(fy)+1)+'-06-30', checks});
  const fy27 = period('2026', '$30.39/hour'), fy26 = period('2025', '$29.01/hour');
  const fy27At = '2026-09-27T09:35:01.492Z', fy26At = '2026-09-28T23:12:12.177Z';
  // Oldest first, so the item must find the latest change, not take the first.
  const changes = [
    {id:fy27.recordId, kind:'new', summary:title+': $30.39/hour (2026-07-01)', at:fy27At, publisher:'Fair Work Ombudsman', url:'https://example.org/fy27'},
    {id:fy26.recordId, kind:'earlier', summary:title+': $29.01/hour (2025-07-01), an earlier period; the latest is still $30.39/hour (2026-07-01)', at:fy26At, publisher:'Fair Work Ombudsman', url:'https://example.org/fy26'},
  ];
  const grounding = {schema:'daybook-grounding-mirror/1', facts:[fy27, fy26], changes};
  const both = buildCommandCenter({grounding}, Date.parse('2026-10-01T00:00:00Z')).items.filter((x) => x.source === 'Numbers');
  assert.equal(both.length, 1);
  assert.equal(both[0].title, title + ': FY2026-27 $30.39/hour; FY2025-26 $29.01/hour');
  assert.equal(both[0].id, 'grounding-fold-award-fwo_ma000020_cw2_ordinary-' + fy26At, 'the id carries the latest change');
  assert.equal(both[0].detail, 'Fair Work Ombudsman · 2026-09-28 · Fact-verified · Source-linked · Consumer approval required');
  assert.equal(both[0].url, null, 'two sources: the item opens Evidence');
  // A week after FY27's change only FY26's is recent: it keeps the producer's own words.
  const lone = buildCommandCenter({grounding}, Date.parse('2026-10-04T12:00:00Z')).items.filter((x) => x.source === 'Numbers');
  assert.deepEqual(Array.from(lone, (x) => [x.id, x.title]), [['grounding-' + fy26.recordId, changes[1].summary]]);
});

test('high relevance alone does not imply verified evidence', () => {
  const result = buildCommandCenter({briefing:{sections:{insurance:[{headline:'Unverified',relevance_level:'high'}]}}});
  assert.equal(result.items[0].confidence,'low');
  assert.equal(result.items[0].urgency,'monitor');
});

test('builds a source-diverse Morning 5 in priority order', () => {
  const now = Date.parse('2026-08-12T01:00:00Z');
  const result = buildCommandCenter({
    today: '2026-08-12',
    briefing: {sections: {global: [{headline: 'Claims disruption', relevance_level: 'high'}]}},
    radar: {signals: [{symbol: 'NVDA', status: 'confirmed', score: 88}]},
    markets: {markets: [{slug: 'rates', label: 'Rate cut', priceChange: 0.04, attentionScore: 70}]},
    decisions: [{id: 'd1', asset: 'GLD', action: 'took', status: 'open', createdDate: '2026-08-10'}],
    sports: {modules: {nba: {title: 'NBA', watchlist: [{team: 'Lakers'}], upcoming: [{id: 'g1', home: 'Lakers', away: 'Knicks', utcDate: '2026-08-12T12:00:00Z'}]}}}
  }, now);
  assert.equal(result.morningFive.length, 5);
  assert.equal(new Set(result.morningFive.map(item => item.source)).size, 5);
  assert.equal(result.morningFive[0].source, 'Decisions');
});

test('raises failed or stale feed health above content', () => {
  const now = Date.parse('2026-08-12T01:00:00Z');
  const result = buildCommandCenter({health: {feeds: {
    radar: {status: 'failed', lastOkAt: '2026-08-11T00:00:00Z', message: 'provider timeout'},
    'sports-tennis': {status: 'ok', lastOkAt: '2026-08-09T00:00:00Z'}
  }}}, now);
  assert.equal(Array.from(result.items, item => item.id).join(','), 'health-radar,health-sports-tennis');
  assert.equal(result.items[0].score, 100);
  assert.match(result.items[0].detail, /provider timeout/);
});

// 18-19 Oct 2026: the PSE board (Monday to Friday) read as stale every Sunday.
test('radar and PSE do not count the weekend; daily feeds still do', () => {
  // Fri 16 Oct 21:30 PHT -> Tue 00:30 PHT is 75 hours, 27 of them on weekdays.
  const friday = '2026-10-16T13:30:00Z';
  assert.equal(weekdayHours(friday, Date.parse('2026-10-19T16:30:00Z')), 27);
  assert.equal(weekdayHours('2026-10-20T00:00:00Z', Date.parse('2026-10-20T10:00:00Z')), 10);
  assert.equal(weekdayHours('2026-10-17T02:00:00Z', Date.parse('2026-10-18T12:00:00Z')), 0, 'all within the weekend');
  assert.equal(weekdayHours(null, Date.now()), 0);
  const ids = (now, feeds) => Array.from(buildCommandCenter({health: {feeds}}, Date.parse(now)).items, item => item.id + ':' + item.score + ':' + item.detail);
  assert.deepEqual(ids('2026-10-19T16:30:00Z', {ph: {status: 'ok', lastOkAt: friday}, miro: {status: 'ok', lastOkAt: friday}}),
    ['health-miro:100:Last good data is 75h old.']);
  // Monday's run never came: by Tue 11:30 PHT it is 38 weekday hours, and the detail gives the real age.
  assert.deepEqual(ids('2026-10-20T03:30:00Z', {ph: {status: 'ok', lastOkAt: friday}}), ['health-ph:86:Last good data is 86h old.']);
});

// From 28 Nov 2026 Radar runs on Monday, Wednesday and Friday only.
test('radar counts only Monday, Wednesday and Friday, so Tuesday and Thursday are not stale', () => {
  const {runDayHours, RUN_DAYS} = context.CommandCenterCore;
  const monday = '2026-11-30T00:00:00Z';                       // Mon 30 Nov 08:00 PHT
  assert.deepEqual(Array.from(RUN_DAYS.radar), [1, 3, 5]);
  assert.equal(runDayHours(monday, Date.parse('2026-12-01T12:00:00Z'), RUN_DAYS.radar), 16, 'Tue 20:00 PHT: only Monday counted');
  assert.equal(runDayHours(monday, Date.parse('2026-12-02T06:00:00Z'), RUN_DAYS.radar), 30, 'Wed 14:00 PHT');
  assert.equal(runDayHours('2026-12-04T00:00:00Z', Date.parse('2026-12-07T02:00:00Z'), RUN_DAYS.radar), 26, 'Fri 08:00 to Mon 10:00 PHT');
  const ids = (now, feeds) => Array.from(buildCommandCenter({health: {feeds}}, Date.parse(now)).items, item => item.id + ':' + item.score);
  assert.deepEqual(ids('2026-12-01T12:00:00Z', {radar: {status: 'ok', lastOkAt: monday}}), [], 'Tuesday evening: Monday\'s Radar is current');
  assert.deepEqual(ids('2026-12-02T07:00:00Z', {radar: {status: 'ok', lastOkAt: monday}}), ['health-radar:86'], 'Wednesday\'s run never came: stale by 15:00');
  assert.deepEqual(ids('2026-12-07T02:00:00Z', {radar: {status: 'ok', lastOkAt: '2026-12-04T00:00:00Z'}}), [], 'Friday to Monday morning is fine');
  assert.deepEqual(ids('2026-12-01T12:00:00Z', {ph: {status: 'ok', lastOkAt: monday}}), ['health-ph:86'], 'PSE still runs every weekday');
});

// 16 Sep - 6 Oct 2026: the one 'sports' record said ok while every NBA refresh
// failed. Each lane now has its own record; the umbrella one is not read.
test('a failed sports lane is raised on its own, even while the sports run itself was ok', () => {
  const now = Date.parse('2026-10-06T01:00:00Z');
  const result = buildCommandCenter({health: {feeds: {
    sports: {status: 'ok', lastOkAt: '2026-10-06T00:00:00Z'},
    'sports-nba': {status: 'failed', lastOkAt: '2026-09-15T12:31:00Z', stage: 'fetch (kept last good data)', message: 'ESPN NBA 400: Failed to get events endpoint.'},
    'sports-pba': {status: 'ok', lastOkAt: '2026-10-05T13:30:00Z'},
    'sports-tennis': {status: 'ok', lastOkAt: '2026-10-06T00:00:00Z'}
  }}}, now);
  const health = result.items.filter(item => item.source === 'Reliability');
  assert.deepEqual(Array.from(health, item => item.id), ['health-sports-nba']);
  assert.equal(health[0].title, 'NBA refresh failed'); assert.equal(health[0].page, 'sports');
  assert.match(health[0].detail, /ESPN NBA 400/);
});

test('keeps low-relevance briefing noise out of the queue', () => {
  const result = buildCommandCenter({briefing: {sections: {global: [
    {headline: 'Relevant', relevance_level: 'medium'},
    {headline: 'Noise', relevance_level: 'low'}
  ]}}}, Date.now());
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].title, 'Relevant');
});

test('applies source weights and explains the resulting score', () => {
  const result = buildCommandCenter({
    today: '2026-08-12',
    radar: {signals: [{symbol: 'NVDA', status: 'confirmed', score: 80}]},
    preferences: {sourceWeights: {Radar: 0.5}}
  }, Date.parse('2026-08-12T01:00:00Z'));
  assert.equal(result.items[0].preferenceWeight, 0.5);
  assert.equal(result.items[0].score, Math.round(result.items[0].baseScore * 0.5));
  assert.ok(Array.from(result.items[0].scoreBreakdown).some(line => /Source weight/.test(line)));
});

test('quiet sources hide ordinary items while pins override quiet and sort first', () => {
  const result = buildCommandCenter({
    today: '2026-08-12',
    briefing: {sections: {global: [{headline: 'Pinned brief', relevance_level: 'high'}]}},
    radar: {signals: [{symbol: 'NVDA', status: 'confirmed', score: 99}]},
    preferences: {
      quietSources: ['Briefing', 'Radar'],
      daily: {date: '2026-08-12', pinned: ['briefing-global-0'], dismissed: []}
    }
  }, Date.parse('2026-08-12T01:00:00Z'));
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].id, 'briefing-global-0');
  assert.equal(result.items[0].pinned, true);
  assert.equal(result.items[0].score, 110);
  assert.equal(result.counts.hidden, 1);
});

test('today dismissals remove matching items but expire on a new date', () => {
  const input = {
    today: '2026-08-12',
    radar: {signals: [{symbol: 'NVDA', status: 'confirmed', score: 90}]},
    preferences: {daily: {date: '2026-08-12', pinned: [], dismissed: ['radar-NVDA']}}
  };
  assert.equal(buildCommandCenter(input, Date.parse('2026-08-12T01:00:00Z')).items.length, 0);
  input.today = '2026-08-13';
  assert.equal(buildCommandCenter(input, Date.parse('2026-08-13T01:00:00Z')).items.length, 1);
});

// ── Insurance news (news/ feed) ──

const NEWS_NOW = Date.parse('2026-08-29T01:00:00Z');

function newsInput(over) {
  return Object.assign({
    today: '2026-08-29',
    news: {
      date: '2026-08-29',
      generatedAt: '2026-08-29T00:52:53Z',
      items: [
        {id: 'a', title: 'Supply chain cyber cover gap', url: 'https://pub/a', source: 'Insurance Business AU', tier: 'core', score: 50, ageDays: 1.7},
        {id: 'b', title: 'Code feedback published', url: 'https://pub/b', source: 'insuranceNEWS.com.au', tier: 'context', score: 41, ageDays: 0.8},
        {id: 'c', title: 'Broker network expands', url: 'https://pub/c', source: 'insuranceNEWS.com.au', tier: 'trade', score: 30, ageDays: 2}
      ]
    }
  }, over || {});
}

test('surfaces insurance news as monitor items carrying the publisher url', () => {
  const result = buildCommandCenter(newsInput(), NEWS_NOW);
  const news = result.items.filter(item => item.source === 'News');
  assert.equal(news.length, 2, 'core and context only');
  assert.equal(news[0].title, 'Supply chain cyber cover gap');
  assert.equal(news[0].url, 'https://pub/a');
  assert.equal(news[0].page, 'today');
  assert.match(news[0].basis, /^Core insurance story from Insurance Business AU/);
  assert.match(news[0].detail, /1\.7d old/);
});

test('news never claims act, so it cannot outrank real act items', () => {
  const result = buildCommandCenter(newsInput(), NEWS_NOW);
  const news = result.items.filter(item => item.source === 'News');
  assert.ok(news.length);
  assert.ok(news.every(item => item.urgency === 'monitor'));
});

test('trade and general tier stories stay out of the attention queue', () => {
  const result = buildCommandCenter(newsInput(), NEWS_NOW);
  const titles = result.items.filter(item => item.source === 'News').map(item => item.title);
  assert.ok(!titles.includes('Broker network expands'));
});

test('at most three news items reach the queue', () => {
  const many = [];
  for (let i = 0; i < 9; i++) {
    many.push({id: 'n' + i, title: 'Story ' + i, url: 'https://pub/' + i, source: 'insuranceNEWS.com.au', tier: 'core', score: 50 - i, ageDays: 1});
  }
  const result = buildCommandCenter(newsInput({news: {generatedAt: '2026-08-29T00:52:53Z', items: many}}), NEWS_NOW);
  assert.equal(result.items.filter(item => item.source === 'News').length, 3);
});

test('a stale news snapshot contributes nothing rather than replaying old headlines', () => {
  const result = buildCommandCenter(
    newsInput({news: {generatedAt: '2026-08-26T00:00:00Z', items: newsInput().news.items}}), NEWS_NOW);
  assert.equal(result.items.filter(item => item.source === 'News').length, 0);
});

test('a snapshot with no timestamp is not treated as current', () => {
  const result = buildCommandCenter(newsInput({news: {items: newsInput().news.items}}), NEWS_NOW);
  assert.equal(result.items.filter(item => item.source === 'News').length, 0);
});

test('news counts toward Morning 5 source diversity', () => {
  const result = buildCommandCenter(newsInput({
    radar: {signals: [{symbol: 'NVDA', status: 'confirmed', score: 88}]},
    decisions: [{id: 'd1', asset: 'GLD', action: 'took', status: 'open', createdDate: '2026-08-27'}]
  }), NEWS_NOW);
  assert.ok(result.morningFive.some(item => item.source === 'News'));
  assert.ok(result.counts.sources >= 3);
});

test('news honours source weights and can be quieted like any other source', () => {
  const weighted = buildCommandCenter(newsInput({
    preferences: {sourceWeights: {News: 0.5}}
  }), NEWS_NOW).items.filter(item => item.source === 'News');
  assert.equal(weighted[0].score, 37, 'base 74 x 0.5');

  const quiet = buildCommandCenter(newsInput({
    preferences: {quietSources: ['News']}
  }), NEWS_NOW).items.filter(item => item.source === 'News');
  assert.equal(quiet.length, 0);
});

test('a failed news refresh is reported as a reliability item that cannot be quieted', () => {
  const result = buildCommandCenter({
    today: '2026-08-29',
    health: {feeds: {news: {status: 'failed', lastOkAt: '2026-08-28T00:00:00Z', message: 'all 9 feeds failed'}}},
    preferences: {quietSources: ['Reliability', 'News']}
  }, NEWS_NOW);
  const health = result.items.filter(item => item.source === 'Reliability');
  assert.equal(health.length, 1);
  assert.equal(health[0].title, 'Insurance news refresh failed');
  assert.equal(health[0].page, 'today');
  assert.equal(health[0].urgency, 'act');
});

test('a news feed that has not run for over 30 hours is reported stale', () => {
  const result = buildCommandCenter({
    today: '2026-08-29',
    health: {feeds: {news: {status: 'ok', lastOkAt: '2026-08-27T00:00:00Z'}}}
  }, NEWS_NOW);
  assert.equal(result.items[0].title, 'Insurance news feed is stale');
});

test('a decision whose review date has come is a review in the Morning 5, with its wrong-if', () => {
  const result = buildCommandCenter({today: '2026-10-03', decisions: [
    {id: 'q1', asset: 'A claims documentation gap', action: 'watched', status: 'open', createdDate: '2026-09-26', reviewDate: '2026-10-03', invalidator: 'The record is produced'},
    {id: 'q2', asset: 'Not yet', action: 'watched', status: 'open', createdDate: '2026-09-26', reviewDate: '2026-10-10'},
    {id: 'q3', asset: 'Closed one', action: 'watched', status: 'closed', createdDate: '2026-09-26', reviewDate: '2026-10-01'}
  ]});
  const due = result.items.filter(item => item.source === 'Decisions');
  assert.deepEqual(Array.from(due, item => item.id), ['decision-q1']);
  assert.equal(due[0].title, 'Review due: A claims documentation gap');
  assert.equal(due[0].detail, 'Wrong if: The record is produced');
  assert.equal(due[0].urgency, 'act'); assert.equal(due[0].basis, 'Review date reached');
});

// Calls logged from Radar carry a review date two weeks on from 20 Dec 2026.
test('a taken call waits for its review date, and asks daily only when it has none', () => {
  const took = extra => Object.assign({id: 't1', asset: 'NVDA', action: 'took', status: 'open', createdDate: '2026-12-18'}, extra);
  const titles = (entry, today) => Array.from(buildCommandCenter({today, decisions: [entry]}).items, item => item.title);
  assert.deepEqual(titles(took({reviewDate: '2027-01-03'}), '2026-12-21'), [], 'dated ahead: quiet');
  assert.deepEqual(titles(took({reviewDate: '2027-01-03'}), '2027-01-03'), ['Review due: NVDA'], 'on the day');
  assert.deepEqual(titles(took({}), '2026-12-21'), ['Review open call: NVDA'], 'undated: still asks');
  assert.deepEqual(titles(took({reviewDate: '2027-01-03'}), '2026-12-18'), ['Today: NVDA'], 'the day it is logged');
});

test('a due experiment is listed only when the app passes it, and opens on Today', () => {
  const experiment = {plan: 'Ask one clearer question', due: '2026-09-24', day: '2026-09-20'};
  const result = buildCommandCenter({today: '2026-09-25', experiment});
  assert.equal(result.items.length, 1);
  const item = result.items[0];
  assert.equal(item.id, 'experiment-2026-09-20'); assert.equal(item.source, 'Experiments'); assert.equal(item.page, 'about');
  assert.equal(item.title, 'Experiment to review: Ask one clearer question');
  assert.equal(buildCommandCenter({today: '2026-09-25'}).items.length, 0, 'the server passes none, so a push never depends on it');
  assert.equal(buildCommandCenter({today: '2026-09-25', experiment: {plan: ' '}}).items.length, 0);
});

test('a review with a verdict leaves the Morning 5', () => {
  const result = buildCommandCenter({today: '2026-10-03', decisions: [
    {id: 'q1', asset: 'Graded already', action: 'watched', status: 'open', createdDate: '2026-09-26', reviewDate: '2026-10-01', verdict: 'held'}]});
  assert.equal(result.items.length, 0);
});

test('his accounts named in today’s briefing make one Morning 5 line that opens the first story', () => {
  const result = buildCommandCenter({today: '2026-09-27', accountHits: [{name: 'QBE', headlines: ['QBE lifts reserves']}, {name: 'SA Power Networks', headlines: ['SAPN pole charges rise', 'Other']}]});
  assert.equal(result.items.length, 1);
  const item = result.items[0];
  assert.equal(item.source, 'Accounts'); assert.equal(item.page, 'today');
  assert.equal(item.title, 'Your accounts in today’s briefing: QBE, SA Power Networks');
  assert.equal(item.target, 'QBE lifts reserves');
  assert.equal(buildCommandCenter({today: '2026-09-27', accountHits: [{name: 'QBE', headlines: []}]}).items.length, 0, 'no story, no line');
  assert.equal(buildCommandCenter({today: '2026-09-27'}).items.length, 0, 'the server passes none');
});

test('meetings from his calendar: today and tomorrow in Manila time, sooner ranks higher, a ready brief says so', () => {
  const now = Date.parse('2026-10-01T10:00:00Z'); // 18:00 Manila, Thu 1 Oct
  const meetings = {items: [
    {id: 'a', title: 'QBE file review', start: '2026-10-01T11:30:00Z', accounts: ['QBE'], calendar: 'Google'},
    {id: 'b', title: 'Suncorp weekly catch-up', start: '2026-10-02T00:00:00Z', accounts: ['Suncorp'], calendar: 'Outlook', briefId: 'mabc'},
    {id: 'c', title: 'Allianz on Saturday', start: '2026-10-03T03:00:00Z', accounts: ['Allianz']},
    {id: 'd', title: 'Already over', start: '2026-10-01T07:00:00Z', accounts: ['QBE']}]};
  const out = buildCommandCenter({meetings, today: '2026-10-01'}, now);
  const rows = out.items.filter((i) => i.source === 'Meetings');
  assert.deepEqual(JSON.parse(JSON.stringify(rows.map((i) => [i.title, i.score, i.urgency]))), [['Today 19:30 · QBE file review', 95, 'act'], ['Tomorrow 08:00 · Suncorp weekly catch-up', 84, 'monitor']]);
  assert.equal(rows[0].detail, 'QBE · No brief yet'); assert.equal(rows[1].detail, 'Suncorp · Meeting brief ready'); assert.equal(rows[1].target, 'mabc');
  assert.equal(rows[1].basis, 'On your Outlook calendar; the title names Suncorp');
  assert.equal(out.morningFive[0].source, 'Meetings');
  assert.equal(buildCommandCenter({meetings: null, today: '2026-10-01'}, now).items.filter((i) => i.source === 'Meetings').length, 0);
});

// 13 Oct 2026: the Boxing & UFC lane wrote sports-combat, but Command did not
// read it, so a failed fights refresh never reached Feed health or the push.
test('a failed Boxing & UFC lane is raised like the other sports lanes', () => {
  const now = Date.parse('2026-10-17T01:00:00Z');
  const result = buildCommandCenter({health: {feeds: {
    'sports-nba': {status: 'ok', lastOkAt: '2026-10-17T00:00:00Z'},
    'sports-tennis': {status: 'ok', lastOkAt: '2026-10-17T00:00:00Z'},
    'sports-combat': {status: 'failed', lastOkAt: '2026-10-16T00:30:00Z', stage: 'fetch (kept last good data)', message: 'Polymarket gamma 503'}
  }}}, now);
  const health = result.items.filter(item => item.source === 'Reliability');
  assert.deepEqual(Array.from(health, item => item.id), ['health-sports-combat']);
  assert.equal(health[0].title, 'Boxing & UFC refresh failed'); assert.equal(health[0].page, 'sports');
  assert.match(health[0].detail, /Polymarket gamma 503/);
});

// The 1 Nov 2026 push led with "Diesel terminal gate price, Sydney…: published
// → blocked": the AIP page misread on 31 Oct and read again on 1 Nov. Changes
// as the grounding mirror holds them.
test('a number Daybook could not read is one Reliability item, not news, and its recovery is nothing', () => {
  const cities = ['sydney', 'melbourne', 'brisbane', 'adelaide', 'darwin', 'perth', 'hobart'];
  const title = (c) => 'Diesel terminal gate price, ' + c[0].toUpperCase() + c.slice(1) + ' (AIP average of four wholesalers, incl GST)';
  const detail = 'Not published: the AIP terminal gate prices page did not read as expected: the page title is not "Terminal Gate Prices | Australian Institute of Petroleum".';
  const blockedAt = '2026-10-30T23:48:09.039Z', backAt = '2026-10-31T23:24:44.221Z';
  const changes = cities.map((c) => ({id: 'aip_tgp_diesel_' + c + '@series:blocked:' + blockedAt, kind: 'watch', seriesId: 'aip_tgp_diesel_' + c,
    title: title(c), summary: title(c) + ': published → blocked. ' + detail, at: blockedAt, url: 'https://aip.com.au/pricing/terminal-gate-prices/', publisher: null}))
    .concat(cities.map((c) => ({id: 'aip_tgp_diesel_' + c + '@series:published:' + backAt, kind: 'watch', seriesId: 'aip_tgp_diesel_' + c,
      title: title(c), summary: title(c) + ': blocked → published. Latest: 265.4 c/L (2026-10-23), published 2026-10-23.', at: backAt, url: 'https://aip.com.au/pricing/terminal-gate-prices/', publisher: null})))
    .concat([{id: 'abs_cpi_all_groups_annual_change@2026-09#r1', kind: 'update', summary: 'CPI, all groups, annual change (Australia): 4% → 4.3% (2026-08 → 2026-09)',
      at: '2026-10-29T00:00:19.849Z', url: 'https://www.abs.gov.au/', publisher: 'Australian Bureau of Statistics'},
    {id: 'abs_wpi@series:overdue:2026-10-29T00:00:00Z', kind: 'watch', summary: 'Wage Price Index: published → overdue. Expected by 28 Oct.', at: '2026-10-29T00:00:00Z'}]);
  const facts = [{recordId: 'abs_cpi_all_groups_annual_change@2026-09#r1', kind: 'index', checks: {factVerified: true}}];
  const watch = (state) => cities.map((c) => ({watchId: 'aip_tgp_diesel_' + c + '@series', seriesId: 'aip_tgp_diesel_' + c, title: title(c), state, detail: state === 'blocked' ? detail : 'Latest: 265.4 c/L'}));

  // 1 Nov, 06:00 Manila: blocked since the morning before.
  const sunday = buildCommandCenter({grounding: {schema: 'daybook-grounding-mirror/1', facts, changes, watch: watch('blocked')}}, Date.parse('2026-10-31T22:00:00Z')).items;
  const numbers = sunday.filter((x) => x.source === 'Numbers');
  assert.deepEqual([...numbers.map((x) => x.id)].sort(), ['grounding-abs_cpi_all_groups_annual_change@2026-09#r1', 'grounding-abs_wpi@series:overdue:2026-10-29T00:00:00Z'],
    'the CPI release and an overdue publisher stay; no blocked lines');
  const fault = sunday.filter((x) => x.source === 'Reliability');
  assert.equal(fault.length, 1, 'seven blocked series are one item');
  assert.equal(fault[0].title, 'Numbers not published: ' + title('sydney') + ' and 6 more');
  assert.equal(fault[0].detail, detail);
  assert.equal(fault[0].page, 'evidence');

  // 2 Nov: read again. No item for the recovery, and the fault is gone.
  const monday = buildCommandCenter({grounding: {schema: 'daybook-grounding-mirror/1', facts, changes, watch: watch('published')}}, Date.parse('2026-11-01T22:00:00Z')).items;
  assert.equal(monday.filter((x) => /aip_tgp/.test(x.id)).length, 0);
  assert.equal(monday.filter((x) => x.source === 'Reliability').length, 0);
});
