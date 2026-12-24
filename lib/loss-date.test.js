import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync,readdirSync} from 'node:fs';
import './loss-date.js';
const L=globalThis.LossDateCore;
const {formatValue}=createRequire(import.meta.url)('../grounding/producer.js');
const plain=(v)=>JSON.parse(JSON.stringify(v));
const fact=(seriesId,observationKey,value,extra={})=>({seriesId,observationKey,value,range:null,title:seriesId,kind:'regulated_fee',unitCode:'aud_per_hour',jurisdiction:'NSW',revision:1,lifecycle:'superseded',effectiveFrom:null,effectiveTo:null,...extra});
const year=(from,to)=>({effectiveFrom:from,effectiveTo:to});
const labour=[fact('labour','2025-07-01',204.17,year('2025-07-01','2026-06-30')),fact('labour','2026-07-01',213.5,{...year('2026-07-01','2027-06-30'),lifecycle:'current'})];
const cash=[['2026-08-12',4.35],['2026-09-30',4.6],['2026-12-09',4.85]].map(([d,v])=>fact('cash',d,v,{kind:'rate',unitCode:'pct_pa',jurisdiction:'AU',effectiveFrom:d}));
const values=(r)=>Object.fromEntries(r.figures.map((x)=>[x.fact.seriesId,x.fact.value]));

test('the rate year follows the date, first and last day included',()=>{
  assert.equal(values(L.inForce(labour,'NSW','2026-06-30')).labour,204.17);
  assert.equal(values(L.inForce(labour,'NSW','2026-07-01')).labour,213.5);
  assert.equal(values(L.inForce(labour,'NSW','2027-06-30')).labour,213.5);
});

test('an open-ended rate holds until the next decision, and never applies before its own start',()=>{
  assert.equal(values(L.inForce(cash,'QLD','2026-09-29')).cash,4.35);
  assert.equal(values(L.inForce(cash,'QLD','2026-09-30')).cash,4.6);
  assert.equal(values(L.inForce(cash,'QLD','2026-12-22')).cash,4.85);
  const early=L.inForce(cash,'QLD','2026-08-11');
  assert.equal(early.figures.length,0);
  assert.deepEqual(plain(early.gaps.map((g)=>[g.seriesId,g.before,g.from])),[['cash',true,'2026-08-12']]);
});

test('weekly, monthly and quarterly figures cover their own period only',()=>{
  const diesel=['2026-10-02','2026-10-16'].map((d)=>fact('diesel',d,200,{unitCode:'aud_cents_per_litre'}));
  assert.equal(L.inForce(diesel,'NSW','2026-10-08').figures.length,1);
  assert.equal(L.inForce(diesel,'NSW','2026-10-09').figures.length,0,'a missed week stays a gap');
  assert.deepEqual(plain(L.span(fact('cpi','2026-02',1))),['2026-02-01','2026-02-28']);
  assert.deepEqual(plain(L.span(fact('wpi','2026-Q4',1))),['2026-10-01','2026-12-31']);
});

test('only the state asked for and national figures show; Philippine ones never do',()=>{
  const all=[...labour,...cash,fact('sa','2026-07-01',198.12,{jurisdiction:'SA',...year('2026-07-01','2027-06-30')}),fact('ph','2026-07-01',5,{jurisdiction:'PH',...year('2026-07-01',null)})];
  assert.deepEqual(Object.keys(values(L.inForce(all,'SA','2026-12-10'))).sort(),['cash','sa']);
  const vic=L.inForce(all,'VIC','2026-12-10');
  assert.deepEqual([Object.keys(values(vic)),vic.labour],[['cash'],false]);
});

test('the last revision counts, and a withdrawn figure is not used',()=>{
  const fixed={...labour[0],value:205,revision:2};
  assert.equal(values(L.inForce([fixed,labour[0]],'NSW','2026-01-01')).labour,205);
  assert.equal(L.inForce([labour[0],{...labour[0],revision:2,lifecycle:'withdrawn'}],'NSW','2026-01-01').figures.length,0);
});

test('a billed rate shows its gap, and names another year or GST when that explains it',()=>{
  const june=L.inForce(labour,'NSW','2026-06-20').figures[0];
  const later=L.compareRate(june,213.5);
  assert.deepEqual([later.diff,later.pct,later.other.observationKey,later.gst],[9.33,4.6,'2026-07-01',false]);
  const gst=L.compareRate(june,'224.59');
  assert.deepEqual([gst.diff,gst.pct,gst.other,gst.gst],[20.42,10,null,true]);
  const under=L.compareRate(june,180);
  assert.deepEqual([under.diff,under.pct,under.other,under.gst],[-24.17,-11.8,null,false]);
  assert.equal(L.compareRate(june,204.17).diff,0);
  for(const bad of ['',0,-5,'abc',Infinity])assert.equal(L.compareRate(june,bad),null,String(bad));
  assert.match(L.verdictText(june,213.5),/^\$213\.50 an hour is \$9\.33 above the published \$204\.17 \(4\.6%\)\. It equals the later rate, from /);
});

test('figures read the way the publisher writes them',()=>{
  for(const [unitCode,value,range] of [['aud_per_hour',204.17],['aud_per_item',320],['aud_per_day',null,{min:18,max:34}],['pct',4],['pct_pa',4.85],['aud_cents_per_litre',227.4],['index_points',102.35],['php_per_day',755]]){
    const rec={unitCode,value,range:range || null};
    assert.equal(L.display(rec),formatValue(rec),unitCode);
  }
});

test('storms and outages: the state and days asked for, once each, with only checked links',()=>{
  const story=(headline,extra={})=>({headline,body:'',source:'ABC',url:'https://example.org/'+headline.length,grounded:true,...extra});
  const briefing=(date,...interruptions)=>({saved:1,data:{date,sections:{interruptions}}});
  const list=[
    briefing('Wednesday, December 16, 2026',story('Second day of Sydney storms leaves 13,100 without power'),story('Update: Sydney storm hits')),
    briefing('Tuesday, December 15, 2026',story('Sydney storm hits',{grounded:false}),story('Perth storm cuts power'),story('AEMO lists NSW outage for next week'),story('Endeavour Energy technology restores power outages in minutes'),story('Ausgrid opens a new depot')),
    briefing('December 1, 2026',story('Newcastle hail storm')),
  ];
  assert.deepEqual(plain(L.eventsAround(list,'NSW','2026-12-15').map((e)=>[e.day,e.headline,!!e.url])),[['2026-12-15','Sydney storm hits',false],['2026-12-16','Second day of Sydney storms leaves 13,100 without power',true]]);
  assert.deepEqual(plain(L.eventsAround(list,'WA','2026-12-15').map((e)=>e.headline)),['Perth storm cuts power']);
  assert.equal(L.eventsAround(list,'NSW','2026-12-08').length,1,'a week after is still in');
  assert.equal(L.eventsAround(list,'NSW','2026-12-07').length,0);
});

test('a briefing is dated by its own date, whatever form it takes',()=>{
  assert.equal(L.storyDay({saved:0,data:{date:'May 7, 2026'}}),'2026-05-07');
  assert.equal(L.storyDay({saved:0,data:{date:'2026-05-07'}}),'2026-05-07');
  assert.equal(L.storyDay({saved:Date.parse('2026-12-21T21:42:36Z'),data:{}}),'2026-12-22');
  assert.equal(L.storyDay({data:{}}),'');
});

test('only real calendar days are accepted',()=>{
  assert.equal(L.isDay('2026-02-28'),true);
  for(const bad of ['2026-02-30','2026-2-3','',null,'20 June'])assert.equal(L.isDay(bad),false,String(bad));
});

test('a figure published after the date it covers is marked; one out by then is not',()=>{
  const wpi=fact('wpi','2026-Q3',4.1,{kind:'index',unitCode:'pct',jurisdiction:'AU',publishedAt:'2026-11-18'});
  const late=(day)=>L.inForce([wpi],'NSW',day).figures.map((x)=>x.late);
  assert.deepEqual(plain(late('2026-08-15')),[true]);
  assert.deepEqual([L.publishedAfter(wpi,'2026-11-17'),L.publishedAfter(wpi,'2026-11-18'),L.publishedAfter(wpi,'2026-11-19')],[true,false,false]);
  assert.equal(L.publishedAfter({publishedAt:'2026-11-18T01:30:00Z'},'2026-11-18'),false);
  assert.equal(L.publishedAfter({},'2026-08-15'),false,'no publication date, no claim');
});

test('with a work date, labour and award wages go by it and the rest by the loss date',()=>{
  const award=[['2025-07-01','2026-06-30',30],['2026-07-01','2027-06-30',31]].map(([a,b,v])=>fact('award',a,v,{kind:'award_wage',jurisdiction:'AU',...year(a,b)}));
  const tow=[['2025-07-01','2026-06-30',320],['2026-07-01','2027-06-30',330]].map(([a,b,v])=>fact('tow',a,v,{unitCode:'aud_per_item',...year(a,b)}));
  const all=[...labour,...award,...tow];
  assert.deepEqual(values(L.inForce(all,'NSW','2026-06-20','2026-07-10')),{labour:213.5,award:31,tow:320});
  for(const none of ['',undefined])assert.deepEqual(values(L.inForce(all,'NSW','2026-06-20',none)),{labour:204.17,award:30,tow:320});
  const later=fact('labour2','2026-07-01',1,{...year('2026-07-01','2027-06-30'),publishedAt:'2026-07-05'});
  assert.equal(L.inForce([later],'NSW','2026-07-02','2026-07-10').figures[0].late,false,'measured from the work date');
  assert.deepEqual(plain(L.inForce(labour,'NSW','2026-06-20','2027-08-01').gaps.map((g)=>[g.day,g.before])),[['2027-08-01',false]]);
});

test('the limits name what is missing, partial or only a benchmark',()=>{
  const story={headline:'x',url:'https://example.org/'},base={state:'NSW',full:true,storiesOk:true,events:[]};
  const text=(r)=>L.limits({...base,...r}).join('\n');
  const good=text({found:L.inForce(labour,'NSW','2026-06-20')});
  assert.match(good,/regulated maximum rates.*goes by the day the work was done/);
  assert.doesNotMatch(good,/missing|Not on file|could not/);
  const poor=text({state:'VIC',full:false,storiesOk:false,found:L.inForce(cash,'VIC','2026-08-11')});
  for(const part of [/earlier ones may be missing/,/Not on file for this date: cash, on file from 2026-08-12\./,/No network labour rates on file for Victoria\./,/could not be checked/])assert.match(poor,part);
  assert.doesNotMatch(poor,/regulated maximum/);
  assert.doesNotMatch(text({workDay:'2026-07-10',found:L.inForce(labour,'NSW','2026-06-20','2026-07-10')}),/given for the date above/);
  const found=L.inForce([],'NSW','2026-06-20');
  assert.match(text({found,events:[story,{headline:'y',url:''}]}),/not proof of what caused a loss\. 1 storm or outage report without a checked link is left out\./);
  assert.match(text({found,events:[{headline:'y',url:''},{headline:'z',url:''}]}),/^2 storm or outage reports without a checked link are left out\.$/m);
});

// The five Victorian networks, from the reviewed captures themselves.
const manual=new URL('../grounding/manual/',import.meta.url);
const vic=readdirSync(manual).filter((f)=>/^(powercor|citipower|united_energy|jemena|ausnet)_/.test(f)).flatMap((f)=>JSON.parse(readFileSync(new URL(f,manual),'utf8'))).map((r)=>L.fromRelease({...r,revision:1,lifecycle:'current'}));

test('Victoria: every network this year, and last year the ones not on file are named',()=>{
  const names=(r)=>r.figures.map((x)=>x.fact.publisher).filter((p,i,all)=>all.indexOf(p)===i).sort();
  const now=L.inForce(vic,'VIC','2026-12-10');
  assert.deepEqual([now.figures.length,plain(names(now)),plain(L.labourMissing(now))],[10,['AusNet','CitiPower','Jemena','Powercor','United Energy'],[]]);
  assert.deepEqual(plain(now.figures.map((x)=>x.fact.publisher+(/after hours/.test(x.fact.title)?' after':''))),
    ['CitiPower','CitiPower after','Jemena','Jemena after','Powercor','Powercor after','United Energy','United Energy after','AusNet','AusNet after'],'business hours first, and AusNet last: the billed-rate check opens on the first');
  const last=L.inForce(vic,'VIC','2026-06-30');
  assert.deepEqual(plain(names(last)),['AusNet','Jemena']);
  assert.deepEqual(plain(L.labourMissing(last)),[{from:'2026-07-01',networks:['CitiPower','Powercor','United Energy']}]);
  const before=L.inForce(vic,'VIC','2024-05-01');
  assert.equal(before.figures.length,0);
  assert.deepEqual(plain(L.labourMissing(before)),[{from:'2025-07-01',networks:['AusNet','Jemena']},{from:'2026-07-01',networks:['CitiPower','Powercor','United Energy']}]);
  assert.deepEqual(plain(L.labourMissing(L.inForce(vic,'VIC','2027-07-01'))),[{from:'',networks:['AusNet','CitiPower','Jemena','Powercor','United Energy']}],'no start date is given for a year not out yet');
  // One band missing is not a network missing; other groups never count.
  const part=vic.filter((f)=>!/jemena.*after_hours/.test(f.seriesId) || f.observationKey>'2026');
  assert.ok(!L.labourMissing(L.inForce(part,'VIC','2026-01-10')).some((m)=>m.networks.includes('Jemena')));
  assert.deepEqual(plain(L.labourMissing(L.inForce(cash,'VIC','2026-08-11'))),[]);
});

test('AusNet’s rate says what it is and that its GST basis is not given; the others do not',()=>{
  const now=L.inForce(vic,'VIC','2026-12-10'),of=(id)=>now.figures.find((x)=>x.fact.seriesId===id);
  const aus=of('ausnet_quoted_labour_overhead_construction_ordinary'),pow=of('powercor_quoted_labour_field_ordinary');
  assert.match(aus.fact.title,/^AusNet overhead construction labour rate/);
  assert.match(L.labourCaveat(now),/^AusNet publishes no general field worker rate: its figures are for overhead construction, .*whether they include GST\.$/);
  assert.equal(L.labourCaveat(L.inForce(labour,'NSW','2026-07-10')),'');
  // A rate 10% above it cannot be called GST when the price list never says.
  assert.equal(L.compareRate(aus,169.97).gst,false);
  assert.match(L.verdictText(aus,169.97),/10% *\)\. The price list does not say whether that rate includes GST\.$/);
  assert.match(L.verdictText(aus,154.52),/matches the published rate\. The price list does not say/);
  assert.equal(L.compareRate(pow,246.13).gst,true);
  assert.match(L.verdictText(pow,246.13),/It equals the published rate plus 10% GST\.$/);
  const base={state:'VIC',full:true,storiesOk:true,events:[]};
  assert.match(L.limits({...base,found:now}).join('\n'),/AusNet publishes no general field worker rate/);
  assert.match(L.limits({...base,found:L.inForce(vic,'VIC','2026-06-30')}).join('\n'),/Not on file for this date: .*Powercor Field labour rate, business hours \(quoted services, excl GST\), on file from 2026-07-01/);
  assert.doesNotMatch(L.limits({...base,state:'NSW',found:L.inForce(labour,'NSW','2026-07-10')}).join('\n'),/AusNet|GST/);
});
