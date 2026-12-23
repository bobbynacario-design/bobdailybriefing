import test from 'node:test';
import assert from 'node:assert/strict';
import './pse-research-core.js';
const C=globalThis.PseResearchCore;
const input={symbol:'BDO',approach:'quality',horizon:20,thesis:'Recurring earnings can support this valuation.',invalidation:'Credit costs rise and recurring earnings decline.',feePct:0.3,slippagePct:0.1};
const bars=Array.from({length:25},(_,i)=>({date:new Date(Date.UTC(2026,9,12+i)).toISOString().slice(0,10),close:100+i}));
test('paper draft requires a thesis, invalidation, explicit costs and covered universe',()=>{
  assert.equal(C.cleanPick(input).symbol,'BDO');
  for(const change of [{symbol:'OTHER'},{horizon:1},{approach:'buy'},{thesis:'yes'},{invalidation:''},{feePct:''},{slippagePct:-1},{lowMultiple:3,highMultiple:2}])assert.throws(()=>C.cleanPick({...input,...change}));
});
test('paper entry excludes known prices and completed horizon stays fixed',()=>{
  const pick={...input,recordedDay:'2026-10-13'};
  const o=C.evaluatePick(pick,bars,bars.map(b=>({...b,close:100})));
  assert.equal(o.entryDate,'2026-10-14');assert.equal(o.entryPrice,102);assert.equal(o.asOf,'2026-11-03');assert.equal(o.status,'completed');
  assert.equal(o.grossPriceReturn,19.61);assert.equal(o.netPriceReturn,18.65);assert.equal(o.benchmarkPriceReturn,0);
  assert.deepEqual(C.evaluatePick(pick,[...bars,{date:'2026-12-01',close:1}],bars.map(b=>({...b,close:100}))),o);
});
test('live marks are provisional, costs apply on both sides, and gaps never get a substituted benchmark',()=>{
  const pick={...input,recordedDay:'2026-10-13'};
  const o=C.evaluatePick(pick,bars.slice(0,7),[]);assert.equal(o.status,'tracking');assert.equal(o.netExcessReturn,null);assert.equal(o.sessions,null);
  assert.match(o.caveat,/excludes dividends/);assert.match(o.caveat,/Corporate actions are not verified/);
  assert.equal(C.evaluatePick(pick,bars.slice(0,2),[]).status,'waiting-entry');
  const falling=C.evaluatePick(pick,[{date:'2026-10-14',close:100},{date:'2026-10-15',close:90}],[]);
  assert.equal(falling.maxCloseDrawdown,-10);assert.equal(falling.netPriceReturn,-10.72);
});
test('holding horizon uses benchmark trading dates; missing stock closes delay an explicit exit',()=>{
  const pick={...input,recordedDay:'2026-10-13'};
  const missing=bars.filter(b=>!['2026-10-16','2026-11-03'].includes(b.date));
  const o=C.evaluatePick(pick,missing,bars);assert.equal(o.status,'completed');assert.equal(o.targetDate,'2026-11-03');assert.equal(o.asOf,'2026-11-04');assert.equal(o.sessions,21);
  assert.equal(C.evaluatePick(pick,missing.filter(b=>b.date<'2026-11-03'),bars).status,'awaiting-exit-quote');
});
test('missing recorded entry history does not invent a later entry',()=>{
  assert.equal(C.evaluatePick({...input,recordedDay:'2026-09-01'},bars,[]).status,'history-unavailable');
  assert.equal(C.evaluatePick({...input,recordedDay:'2026-10-13'},bars.slice(4),[],{entryDate:'2026-10-14'}).status,'history-unavailable');
});

// Reports as PSE Edge gives them: interim [quarter, same quarter last year, year to date, last year to date].
const interim=(periodEnd,parentIncome,revenue,extra={})=>({periodEnd,currency:'PHP',units:'PHP Thousands',fields:{parentIncome,revenue,assets:[1000,900],...extra}});
const annual=(periodEnd,parentIncome,revenue,extra={})=>({periodEnd,currency:'PHP',units:'PHP Thousands',fields:{parentIncome,revenue,assets:[1000,900],...extra}});
const fy25=annual('2025-12-31',[400,380],[4000,3800]);
test('each quarter is set against the months before it in the same year',()=>{
  // Q3: JFC to September 2026, ₱ thousands.
  const jfc=C.earningsPace({annual:{...annual('2023-12-31',[1,1],[1,1])},interim:interim('2026-09-30',[3259015,3033564,8126290,8650192],[88941339,77378002,252559660,226273495])},'2026-12-23');
  assert.equal(jfc.quarter,3);assert.equal(jfc.quarterLabel,'Jul–Sep');assert.equal(jfc.beforeLabel,'First half');
  assert.equal(jfc.before.growth,-13.34);assert.equal(jfc.now.growth,7.43);assert.equal(jfc.read,'Growing again');assert.equal(jfc.tone,'good');
  const q2=C.earningsPace({annual:fy25,interim:interim('2026-06-30',[90,100,210,200],[1100,1000,2100,2000])},'2026-08-20');
  assert.equal(q2.quarter,2);assert.equal(q2.beforeLabel,'First quarter');assert.equal(q2.before.growth,20);assert.equal(q2.now.growth,-10);assert.equal(q2.read,'Turned down');
  assert.match(q2.note,/Revenue rose 10\.0% in the quarter while profit fell/);
  const q1=C.earningsPace({annual:fy25,interim:interim('2026-03-31',[110,100,110,100],[1,1,1,1])},'2026-05-20');
  assert.equal(q1.quarter,1);assert.equal(q1.before,null);assert.equal(q1.beforeLabel,null);assert.equal(q1.read,'Profit up');
});
test('the full year gives the fourth quarter, only between summaries in the same money',()=>{
  const nine=interim('2026-09-30',[1,1,300,270],[1,1,3000,2900]),year=annual('2026-12-31',[360,380],[4200,3900]);
  const q4=C.earningsPace({annual:year,interim:nine},'2027-04-20');
  assert.equal(q4.quarter,4);assert.equal(q4.derived,true);assert.equal(q4.quarterLabel,'Oct–Dec');assert.equal(q4.periodEnd,'2026-12-31');
  assert.equal(q4.now.growth,-45.45);assert.equal(q4.before.growth,11.11);assert.equal(q4.beforeLabel,'First nine months');
  const millions={...year,units:'Php (in millions)',fields:{parentIncome:[0.36,0.38],revenue:[4.2,3.9],assets:[1,0.9]}};
  assert.equal(C.earningsPace({annual:millions,interim:nine},'2027-04-20').now.growth,-45.45,'thousands and millions are brought together');
  assert.match(C.earningsPace({annual:{...millions,units:'PHP Thousands'},interim:nine},'2027-04-20').reason,/comparable units/,'units that contradict the assets');
  assert.match(C.earningsPace({annual:{...year,currency:'USD'},interim:nine},'2027-04-20').reason,/comparable units/);
  // The next first quarter takes over from it.
  assert.equal(C.earningsPace({annual:year,interim:interim('2027-03-31',[1,2,1,2],[1,1,1,1])},'2027-05-20').quarter,1);
});
test('a loss on either side is named, never turned into a percentage',()=>{
  const read=(q,pq,y,py)=>{const p=C.earningsPace({annual:fy25,interim:interim('2026-09-30',[q,pq,y,py],[1,1,1,1])},'2026-12-23');return [p.read,p.now.kind,p.now.growth];};
  assert.deepEqual(read(-10,20,30,60),['Turned to a loss','to-loss',null]);
  assert.deepEqual(read(10,-20,30,60),['Back to profit','to-profit',null]);
  assert.deepEqual(read(-30,-20,30,60),['Loss widened','loss-wider',null]);
  assert.deepEqual(read(-10,-20,30,60),['Loss narrowed','loss-narrower',null]);
  const after=C.earningsPace({annual:fy25,interim:interim('2026-09-30',[20,10,5,40],[1,1,1,1])},'2026-12-23');
  assert.equal(after.before.kind,'to-loss');assert.equal(after.read,'Profit up','a loss before gives no change in growth to read');
});
test('old, missing or misaligned reports give a reason, not a figure',()=>{
  const q=interim('2026-09-30',[1,1,2,2],[1,1,1,1]);
  assert.match(C.earningsPace({annual:fy25,interim:q},'2027-06-01').reason,/200 days/);
  assert.match(C.earningsPace({annual:null,interim:q},'2026-12-23').reason,/missing/);
  assert.match(C.earningsPace({annual:annual('2025-11-30',[1,1],[1,1]),interim:q},'2026-12-23').reason,/line up/);
  assert.match(C.earningsPace({annual:fy25,interim:interim('2026-09-30',[1,null,2,2],[1,1,1,1])},'2026-12-23').reason,/Comparable profit/);
});
test('profit spread over new shares is read per share',()=>{
  const at=(q,eps)=>C.earningsPace({annual:fy25,interim:interim('2026-09-30',q,[1,1,1,1],{eps})},'2026-12-23');
  // MREIT and Maynilad to September 2026.
  const up=at([1979595909,959315179,4507869448,2888218080],[0.31,0.26,0.9,0.78]);
  assert.equal(up.now.growth,106.36);assert.equal(up.perShareGrowth,19.23);assert.equal(up.read,'Up per share');assert.match(up.note,/^That is about \+19% per share, usually because there are more shares than a year ago\./);
  const down=at([104,100,310,280],[0.55,0.7,1.7,2.03]);
  assert.equal(down.read,'Down per share');assert.equal(down.tone,'bad');assert.match(down.note,/about −21% per share/);
  assert.equal(at([129,100,380,275],[0.14,0.14,0.39,0.35]).read,'Flat per share');
  // Rounding alone, no EPS, or EPS growing faster: the profit reading stands.
  assert.equal(at([104,100,310,280],[0.05,0.05,0.2,0.2]).perShareGrowth,null);
  assert.equal(at([104,100,310,280],[null,null,1,1]).read,'Growth slowed');
  assert.equal(at([101.5,100,310,280],[0.13,0.09,0.32,0.25]).perShareGrowth,null);
  const year=C.earningsPace({annual:annual('2026-12-31',[600,300],[1,1],{eps:[1.2,1]}),interim:interim('2026-09-30',[1,1,300,200],[1,1,1,1])},'2027-04-20');
  assert.equal(year.perShareGrowth,20);assert.match(year.note,/^Over the full year that is about \+20% per share/);
});
