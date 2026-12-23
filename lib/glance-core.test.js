import {test} from 'node:test';
import assert from 'node:assert/strict';
import './glance-core.js';
import './daybook-calendar-core.js';
import './flights-core.js';
import './rentals-core.js';
const G=globalThis.GlanceCore,C=globalThis.DaybookCalendarCore,F=globalThis.FlightsCore,R=globalThis.RentalsCore;
const T='2026-11-14',NOW=Date.parse('2026-11-14T03:00:00Z'); // Sat 14 Nov, 11:00 in Manila

test('calendar: today first, all-day before timed, a span says when it ends',()=>{
  const manual=[{id:'evt-aaaaaaaa',title:'Dentist',start:T,time:'15:30'},{id:'evt-bbbbbbbb',title:'Lunch with Mia',start:T,time:'12:00'}];
  const meetings={days:[{id:'d1',title:'0175 - Annual Leave',start:'2026-11-13',end:'2026-11-17',calendar:'Work'}]};
  const r=G.calendarLine(C,{manual,meetings},T);
  assert.equal(r.label,'Today');assert.equal(r.source,'calendar');
  assert.equal(r.text,'Annual Leave (to 17 Nov) · 12:00 Lunch with Mia · 15:30 Dentist');
});
test('calendar: with nothing today, the next entry this week; nothing further out; done items skipped',()=>{
  const manual=[{id:'evt-cccccccc',title:'Claims review',start:'2026-11-17',time:'10:00'},{id:'evt-dddddddd',title:'Done thing',start:T,done:true},{id:'evt-eeeeeeee',title:'Far away',start:'2026-11-30'}];
  assert.deepEqual(G.calendarLine(C,{manual},T),{source:'calendar',label:'Next',text:'Tue 17 Nov · 10:00 Claims review'});
  assert.equal(G.calendarLine(C,{manual:[manual[2]]},T),null);
  assert.equal(G.calendarLine(null,{},T),null);
});
test('sports: Manila times, LIVE kept, stale or far items dropped, two then a count',()=>{
  const items=[{tag:'FIGHT',at:'2026-11-14T14:00:00Z',text:'Adames vs Warburton'},{tag:'LIVE',at:'2026-11-14T02:00:00Z',text:'🇵🇭 Alexandra Eala vs Someone'},
    {tag:'FIGHT',at:'2026-11-14T22:00:00Z',text:'UFC 334: Hokit vs Gane'},{tag:'NBA',at:'2026-11-13T20:00:00Z',text:'Old game'},{tag:'NBA',at:'2026-11-16T02:00:00Z',text:'Too far'}];
  const r=G.sportsLine(items,NOW);
  assert.equal(r.text,'LIVE 🇵🇭 Alexandra Eala vs Someone · 22:00 Adames vs Warburton · +1 more');
  assert.equal(G.when('2026-11-14T22:00:00Z',NOW),'tomorrow 06:00');
  assert.equal(G.when('2026-11-16T02:00:00Z',NOW),'Mon 10:00');
  assert.equal(G.sportsLine([],NOW),null);
});
test('trip: countdown with what is open; a trip far off stays quiet; while away, the day of the trip',()=>{
  const soon={items:{b1:{city:'Cebu',destination:'CEB',depart:'2026-11-15',ret:'2026-11-18'}}};
  const r=G.tripLine(F,soon,T);
  assert.equal(r.label,'Trip');assert.match(r.text,/^Cebu tomorrow · /);
  assert.equal(G.tripLine(F,{items:{b1:{city:'Cebu',destination:'CEB',depart:'2027-02-01',ret:'2027-02-03'}}},T),null);
  assert.deepEqual(G.tripLine(F,{items:{b1:{city:'Cebu',destination:'CEB',depart:'2026-11-13',ret:'2026-11-16'}}},T),{source:'flights',label:'Trip',text:'In Cebu, day 2 of 4'});
});
test('fares: hits only, closest under target first, one shown then a count',()=>{
  const core={fareWatch:(w)=>({watch:w,best:{php:w.php,fare:{id:w.city}},hit:w.php<=w.target}),tripLabel:(f)=>'trip '+f.id};
  const watch={items:{a:{city:'Singapore',target:13500,php:13163},b:{city:'Bangkok',target:17500,php:16021},c:{city:'Tokyo',target:20000,php:25000}}};
  core.fareCheaper=F.fareCheaper;
  const hits=G.fareHits(core,watch,{},{},NOW),line=(push,h=hits)=>G.fareLine(core,h,push,T);
  assert.deepEqual(hits.map(h=>[h.watch,h.php,h.key]),[['b',16021,'b|Bangkok|16021'],['a',13163,'a|Singapore|13163']]);
  assert.equal(line({}).text,'Bangkok ≈ ₱16,021 (trip Bangkok), your target ₱17,500 · +1 more','nothing announced yet: news');
  assert.deepEqual(G.fareHits(core,{items:{c:watch.items.c}},{},{},NOW),[]);assert.equal(line({},[]),null);
  assert.deepEqual(G.fareHits(core,watch,null,{},NOW),[],'no scout, no line');
  // 23 Dec 2026: both his targets were met for weeks and showed every day.
  const lows=(b,a)=>({fareLows:[{watch:'b',php:b[0],day:b[1]},{watch:'a',php:a[0],day:a[1]}]});
  assert.equal(line(lows([16021,'2026-11-10'],[12900,'2026-11-01'])),null,'still met, nothing new');
  assert.match(line(lows([16021,T],[12900,'2026-11-01'])).text,/^Bangkok ≈ ₱16,021 [^+]*$/,'announced in this morning’s push');
  assert.match(line(lows([16021,'2026-11-10'],[13600,'2026-11-10'])).text,/^Singapore ≈ ₱13,163/,'3% under the last one announced');
  assert.equal(line({...lows([16021,'2026-11-10'],[13600,'2026-11-10']),fareAlerted:['a|Singapore|13163']}),null,'this very fare was announced before');
});
test('PSE: alerts from a recent close for stocks still on the list; an old close says nothing',()=>{
  const w={alertsAsOf:'2026-11-13',items:{BDO:{},ALI:{}},alerts:[{symbol:'BDO',text:'BDO crossed above its 200-day average'},{symbol:'SM',text:'SM no longer watched'},{symbol:'ALI',kind:'exdiv',text:'ALI goes ex-dividend'}]};
  assert.deepEqual(G.pseLine(w,T),{source:'pse',label:'PSE',text:'BDO crossed above its 200-day average',note:'close of Fri 13 Nov'});
  assert.equal(G.pseLine({...w,alertsCalendarVerified:true},T).text,'BDO crossed above its 200-day average · ALI goes ex-dividend');
  assert.equal(G.pseLine({...w,alertsAsOf:'2026-11-09'},T),null);
});
test('rentals: new and dropped listings in his areas only',()=>{
  const item=(id,extra)=>({id:'dot:'+id,url:'https://www.dotproperty.com.ph/x/'+id,price:20000,beds:0,area:'cubao',stay:'long',furnish:'furnished',firstSeen:'2026-11-13T03:00:00Z',...extra});
  const feed={generatedAt:'2026-11-14T03:00:00Z',trackingSince:'2026-10-29T00:00:00Z',items:[item('a1'),item('a2',{firstSeen:'2026-11-01T00:00:00Z',previousPrice:23000}),item('a3',{area:'clark'}),item('a4',{price:40000})]};
  const prefs={budget:25000,areas:['cubao'],sizes:['studio'],areaVersion:3};
  assert.deepEqual(G.rentalsLine(R,feed,prefs),{source:'rentals',label:'Rentals',text:'1 new in your areas · 1 price drop (up to ₱25,000)'});
  assert.equal(G.rentalsLine(R,{...feed,items:[item('a5',{firstSeen:'2026-11-01T00:00:00Z'})]},prefs),null);
});
test('rows keep a fixed order and drop empties',()=>{
  const out=G.rows([{source:'pse',text:'p'},null,{source:'calendar',text:'c'},{source:'flights',label:'Fares',text:'f'},{source:'flights',label:'Trip',text:'t'},{source:'odd',text:'x'},{source:'sports',text:''}]);
  assert.deepEqual(out.map(r=>r.source+(r.label?':'+r.label:'')),['calendar','flights:Fares','flights:Trip','pse']);
});

// 28 Nov 2026: money first. One line with Radar, Markets and PSE, each its own tap.
test('money: Radar picks while the run is current, a Markets move of 3 points or more, and PSE news',()=>{
  const radarDoc={picks:{taker:['XLV','LMT'],wildcard:[]},signals:[{symbol:'XLV',theme:'Healthcare'},{symbol:'LMT',theme:'Defense'},{symbol:'SPY'}]};
  const radar=G.radarSummary(radarDoc,'2026-11-13');
  assert.deepEqual(radar,{date:'2026-11-13',picks:[{symbol:'XLV',theme:'Healthcare'},{symbol:'LMT',theme:'Defense'}]});
  const marketsDoc={asOf:'2026-11-14',changes:{items:[{label:'Fed cuts in December',from:0.55,to:0.62},{label:'Senate convicts Sara Duterte',from:0.475,to:0.465},{label:'Bad',from:null,to:0.2}]}};
  const markets=G.marketsSummary(marketsDoc);
  assert.deepEqual(markets,{asOf:'2026-11-14',move:{label:'Fed cuts in December',from:0.55,to:0.62}},'the biggest move');
  const watch={alertsAsOf:'2026-11-13',items:{BDO:{},MREIT:{}},alerts:[{symbol:'MREIT',text:'MREIT made a new 52-week low (₱13.16)'},{symbol:'BDO',text:'BDO: Dividend declared'}]};
  const line=G.moneyLine(radar,markets,watch,T);
  assert.deepEqual(line.parts.map(p=>p.source),['radar','miro','pse']);
  assert.equal(line.text,'Radar Fri: XLV, LMT · Fed cuts in December 62% (+7 pts) · PSE: MREIT made a new 52-week low (₱13.16) · +more');
  assert.equal(line.source,'money');assert.equal(line.label,'Money');
  assert.equal(G.moneyLine({...radar,date:T},null,null,T).text,'Radar: XLV, LMT','today\'s run needs no day');
  assert.equal(G.moneyLine({...radar,date:'2026-11-09'},markets,null,T).text,'Fed cuts in December 62% (+7 pts)','a Radar run five days old is left out');
  const small=G.marketsSummary({asOf:T,changes:{items:[{label:'Senate convicts Sara Duterte',from:0.475,to:0.465}]}});
  assert.equal(G.moneyLine(null,small,null,T),null,'a one-point move is noise; nothing else, no line');
  assert.match(G.moneyLine(null,G.marketsSummary({asOf:T,changes:{items:[{label:'X',from:0.5,to:0.44}]}}),null,T).text,/X 44% \(−6 pts\)/);
  assert.equal(G.moneyLine(null,{asOf:'2026-11-10',move:{label:'Old',from:0.2,to:0.5}},null,T),null,'a Markets run over two days old is left out');
  assert.equal(G.moneyLine(radar,markets,watch,'junk'),null);
  assert.equal(G.radarSummary(null,'2026-11-13'),null);assert.deepEqual(G.marketsSummary({}),{asOf:'',move:null});
  const out=G.rows([{source:'rentals',text:'r'},line,{source:'flights',label:'Fares',text:'f'}]);
  assert.deepEqual(out.map(r=>r.source),['flights','money','rentals'],'in the slot PSE had');
});
// 28 Nov 2026: only a "book" lean within 90 days reaches Today.
test('book: the soonest trip he watches or starred whose fare asks something, within 90 days',()=>{
  const code={Taipei:'TPE','Hong Kong':'HKG',Tokyo:'NRT'};
  const read=(city,depart,lean,daysToGo,why)=>({city,destination:code[city],depart,origin:'MNL',ret:depart.slice(0,8)+'11',lean,daysToGo,price:17166,why});
  const all={items:{w:{airports:['TPE','HKG','NRT'],from:'2026-11-01',to:'2027-06-30',minNights:1,maxNights:30,target:9000}}},line=(r,w,s)=>G.bookLine(F,r,w,s),G2={bookLine:(r)=>line(r,all,[])};
  // 23 Dec 2026: Today said to book Taipei with nothing starred there.
  const tpe=read('Taipei','2027-01-03','book',36,'Up 9.5%');
  assert.equal(line([tpe],{items:{}},[]),null,'a trip Daybook priced by itself stays on Trips');
  const w=x=>({items:{w:{...all.items.w,airports:['TPE'],...x}}});
  assert.equal(line([tpe],w({airports:['SIN']}),null),null);assert.equal(line([tpe],w({}),null).label,'Book');
  assert.equal(line([tpe],w({origin:'CEB'}),[]),null,'he watches fares from Cebu, this one leaves Manila');
  assert.equal(line([tpe],w({minNights:3,maxNights:4}),[]),null,'eight nights against a three to four night watch');
  assert.equal(line([tpe],w({from:'2027-02-01'}),[]),null,'watched, but not over those dates');
  assert.equal(line([tpe],null,[{city:'Taipei',start:'2027-01-07',end:'2027-01-09'}]).label,'Book','a festival with his star');
  assert.equal(line([tpe],null,[{city:'Taipei',start:'2027-03-07',end:'2027-03-09'}]),null,'a star on another trip');
  assert.equal(line([{...tpe,lean:'review'}],all,[]).label,'Review fare');assert.equal(line([{...tpe,lean:'old'}],all,[]),null);
  assert.equal(G2.bookLine([read('Hong Kong','2026-12-19','either',21,'No clear sign either way.'),read('Taipei','2027-01-03','book',36,'Up 9.5% in two weeks, 36 days to go.')]).text,
    'Taipei Sun 3 Jan · ₱17,166 · Up 9.5% in two weeks, 36 days to go.');
  assert.equal(G2.bookLine([read('Taipei','2027-01-03','wait',36,'Down')]),null,'a wait asks nothing today');
  assert.equal(G2.bookLine([read('Tokyo','2027-04-01','book',124,'Low')]),null,'over 90 days away');
  assert.equal(line(null),null);
  assert.equal(G2.bookLine([read('Taipei','2027-01-03','book',36,'x')]).source,'flights');
});
test('rentals: the shortlist comes first until Rentals has shown it',()=>{
  const shoreId='dot:019aea25-7cd3-702d-9198-dee591f89b28',goneId='dot:0191e014-1e98-7ee2-a61a-9f2b7595b176';
  const watch={items:{[shoreId]:{state:'listed',building:'Shore Residences',area:'entertainment',beds:1,price:13000,firstSeen:'2026-10-30T22:53:50.405Z',lastSeen:'2026-11-29',prices:[{d:'2026-10-31',r:13000}]},
    [goneId]:{state:'missing',price:16000,firstSeen:'2026-10-29T12:24:11.392Z',lastSeen:'2026-11-11',prices:[{d:'2026-10-30',r:16000}]}}};
  const prefs={budget:25000,areas:['entertainment'],sizes:['1br'],areaVersion:3,saved:{[shoreId]:{status:'Shortlisted',at:'2026-10-30T23:01:58.462Z'},[goneId]:{status:'Shortlisted',at:'2026-11-02T09:25:26.308Z'}}};
  const feed={generatedAt:'2026-11-29T23:00:00Z',trackingSince:'2026-10-29T12:24:11.392Z',items:[]},now=Date.parse('2026-11-30T00:30:00Z');
  assert.deepEqual(G.rentalsLine(R,feed,prefs,watch,{},now),{source:'rentals',label:'Rentals',text:'Shortlist: A unit at ₱16,000 is no longer listed · Shore Residences listed 30+ days'});
  assert.equal(G.rentalsLine(R,feed,prefs,watch,{[goneId+':gone']:'x',[shoreId+':30']:'x'},now),null,'shown on Rentals: quiet again');
  assert.equal(G.rentalsLine(R,feed,prefs,null,{},now),null,'no watch yet: as before');
});
