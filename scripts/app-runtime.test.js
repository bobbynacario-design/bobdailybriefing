import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8').replace(/\r\n/g,'\n');
const radarCore=readFileSync(new URL('../lib/radar-assistant-core.js',import.meta.url),'utf8');
// The Radar theme strip's constants, read from the page itself.
const radarThemeConsts=()=>['RADAR_THEME_STEADY','RADAR_COUNT_WORDS'].map(n=>html.match(new RegExp('var '+n+' = [^;]*;'))[0]).join('\n');
test('Radar keeps Taker Nuggets and adds a tiered change report and collapsed, dated watch plans',()=>{
  const esc=v=>String(v ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;');
  const {context,element}=environment(['radarWatchPlanHtml','radarForecastText','renderRadarChanges','renderRadarTakerNuggets','radarTakerPicks','radarTakerRank','commandAuditTime','radarOneBetNote','radarThemeChange','radarThemePts','radarThemeSpan'],
    {esc,URL,radarData:null,radarSourceLink:(url,title)=>'<a href="'+esc(url)+'">'+esc(title)+'</a>',radarTakerCard:s=>'<article>'+esc(s.symbol)+'</article>',
      radarRegimeState:{txt:'Supportive'},radarFilter:'All',radarStatusFilter:'All',radarTakerSymbols:{}});
  vm.runInContext(radarCore,context);
  vm.runInContext(radarThemeConsts(),context);
  const s={symbol:'AMD',theme:'AI Semis',benchmark:'QQQ',score:85,status:'forming',regimeScore:80,close:100,stop:95,target:110,relStrength20d:4,sma20:98,sma50:96,
    read:{why:'Demand',wouldBreak:'Guidance cut'}};
  const signals=[s,{...s,symbol:'SMH',score:80},{...s,symbol:'SOXX',score:82},{...s,symbol:'PWR',score:60},{...s,symbol:'LOW',score:50}];
  const current={asOf:new Date().toISOString().slice(0,10),generatedAt:new Date().toISOString(),signals};
  context.radarAssistantData=context.RadarAssistantCore.build(current,null);
  // Taker: the original rule, three chip names allowed, stance copy back.
  context.renderRadarTakerNuggets(signals);
  const taker=element('radar-taker').innerHTML;
  assert.match(taker,/Taker Nuggets/);assert.match(taker,/Supportive stance/);
  assert.match(taker,/<article>AMD<\/article><article>SOXX<\/article><article>SMH<\/article>/);assert.doesNotMatch(taker,/PWR|LOW/);
  assert.deepEqual(Object.keys(context.radarTakerSymbols),['AMD','SOXX','SMH']);
  assert.match(taker,/Same theme:<\/b> All three are AI Semis: one bet, not three\. If AI Semis turns, they move together\.<\/div>/);
  context.renderRadarTakerNuggets([{...s,status:'invalidated'}]);assert.match(element('radar-taker').innerHTML,/No clean taker setup/);
  // Watch plan: collapsed, Manila time, no fixed event line, no repeat of the read on cards that show it.
  const plan=context.radarWatchPlanHtml(s);
  assert.match(plan,/^<details class="radar-forecast"><summary>Conditional watch plan/);assert.match(plan,/If the next daily snapshot/);
  assert.match(plan,/Individual asset date unavailable/);assert.match(plan,/not a live quote/);assert.match(plan,/Review by .+ Manila time/);
  assert.doesNotMatch(plan,/Next event|upcoming event/);
  assert.match(plan,/Evidence to reassess[\s\S]*Guidance cut/,'a card without the read keeps the evidence line');
  assert.doesNotMatch(context.radarWatchPlanHtml(s,true),/Evidence to reassess/,'a card showing the read does not repeat it');
  // Change report: status/level changes lead, smaller moves collapse.
  context.renderRadarChanges();assert.match(element('radar-changes').innerHTML,/No comparable earlier/);
  assert.doesNotMatch(element('radar-changes').innerHTML,/Watch plans are hidden/);
  const item=(symbol,material,extra={})=>({symbol,material,severity:material?3:1,basis:'price / technical',reasons:['Moved '+symbol+'.'],sourceUrl:'',sourceDate:'',...extra});
  context.radarAssistantData.changes={status:'ok',from:'2026-10-07',to:'2026-10-08',items:[
    item('AVGO',true,{basis:'news',reasons:['New update: <test>'],sourceUrl:'https://issuer.example/news',sourceDate:'2026-10-08'}),
    item('XLE',false),item('XOM',false),item('GLD',false),item('SLV',false)]};
  context.renderRadarChanges();let out=element('radar-changes').innerHTML;
  assert.match(out,/&lt;test>/);assert.match(out,/href="https:\/\/issuer.example\/news"/);
  assert.match(out,/<summary>4 smaller moves \(price, score, benchmark lead or news\)<\/summary>/);
  assert.ok(out.indexOf('AVGO')<out.indexOf('<summary>4 smaller'),'material changes come before the collapsed list');
  context.radarAssistantData.changes.items=['A','B','C','D','E'].map(x=>item(x,true));
  context.renderRadarChanges();assert.match(element('radar-changes').innerHTML,/<summary>2 more status or level changes<\/summary>/);
  context.radarAssistantData.changes.items=[item('XLE',false)];
  context.renderRadarChanges();out=element('radar-changes').innerHTML;
  assert.match(out,/No status changes, and no name crossed its earlier stop or target/);assert.match(out,/1 smaller move \(/);
  // An expired snapshot (every weekend) hides the plans and says so once.
  context.radarAssistantData=context.RadarAssistantCore.build({...current,generatedAt:new Date(Date.now()-40*3600000).toISOString()},null);
  assert.equal(context.radarWatchPlanHtml(s),'');
  context.renderRadarChanges();assert.match(element('radar-changes').innerHTML,/Watch plans are hidden until the next radar run: their review time passed at .+ Manila time/);
});
test('Radar history loader skips same-date snapshots, bounds reads and lets the UI handle missing history',async()=>{
  const dates=[];
  const context={Date,db:{},COLL:'briefings-bob',doc:(db,coll,key)=>key,getDoc:async(key)=>{
    dates.push(key);
    return {exists:()=>true,data:()=>({asOf:key==='radar-2026-10-08'?'2026-10-08':'2026-10-07',signals:[]})};
  }};
  context.window=context;vm.createContext(context);
  const start=html.indexOf('window.fbLoadRadarPrevious = async function(');
  vm.runInContext(html.slice(start,html.indexOf('\n};',start)+3),context);
  const prior=await context.fbLoadRadarPrevious({asOf:'2026-10-08'});
  assert.equal(prior.asOf,'2026-10-07');assert.equal(dates.length,2);
  dates.length=0;context.getDoc=async(key)=>{dates.push(key);return {exists:()=>false};};
  assert.equal(await context.fbLoadRadarPrevious({asOf:'2026-10-08'}),null);assert.equal(dates.length,8);
  assert.equal(await context.fbLoadRadarPrevious({asOf:'recent'}),null);assert.equal(dates.length,8);
});
test('Radar forecasts show horizon, uncertainty, cases and sources without treating estimates as confidence',()=>{
  const {context}=environment(['radarForecastHtml','radarForecastNote','radarForecastText','radarForecastBaselineHtml'],{esc:v=>String(v ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;'),radarSourceLink:(url,title)=>'<a>'+title+'</a>'});
  const out=context.radarForecastHtml({forecast:{key:'AAA|date',probability:.6,benchmark:'SPY',generatedAt:'2026-10-09',dataAsOf:'2026-10-08',evidenceBasis:'technical only',outlook:'<conditional>',bullCase:'Demand improves',bearCase:'Demand weakens',wouldChange:'Guidance cut',sources:[{url:'https://issuer.example',title:'Issuer'}]}});
  assert.match(out,/60% to beat SPY/);assert.match(out,/10 matched sessions · uncalibrated/);assert.match(out,/technical only/);
  assert.match(out,/Bull case/);assert.match(out,/Bear case/);assert.match(out,/What changes the view/);assert.match(out,/&lt;conditional>/);
  assert.match(context.radarForecastHtml({forecast:{status:'unavailable'}}),/Forecast unavailable/);
  assert.equal(context.radarForecastHtml({}),'');
  const note=context.radarForecastNote({forecastRun:{status:'ok'},forecastJournal:{stats:{resolved:0,pending:5,unavailable:0,panelBrier:null}}});
  assert.match(note,/0 resolved · 5 pending/);assert.match(note,/rankings remain unchanged/);assert.doesNotMatch(note,/Brier/);
  assert.match(note,/accuracy has not been measured/);
  const record=context.radarForecastNote({forecastRun:{status:'ok'},forecastJournal:{stats:{resolved:160,pending:5,unavailable:2,panelBrier:.26,baseRateBrier:.25,
    effectiveSample:16,since:'2026-06-01',byTheme:[{theme:'AI semis',resolved:80,effectiveSample:9},{theme:'Crypto',resolved:70,effectiveSample:7},{theme:'Energy/geo',resolved:10,effectiveSample:0}]}}});
  assert.match(record,/Full forward record since Mon 1 Jun( 2026)?: 160 resolved · 5 pending · 2 unavailable/);
  assert.match(record,/panel 0.260 vs historical base rate 0.250 and neutral 0.250/);
  assert.match(record,/Effective sample: 16 non-overlapping 10-session windows summed across symbols \(AI semis 9, Crypto 7\)\. Overlapping windows are correlated/);
  assert.doesNotMatch(record,/Energy\/geo|reliab|proven|edge/i);
  const legacy=context.radarForecastNote({forecastRun:{status:'ok'},forecastJournal:{stats:{resolved:3,pending:5,unavailable:0,panelBrier:.2,baseRateBrier:.25}}});
  assert.match(legacy,/ Forward record: 3 resolved/);assert.doesNotMatch(legacy,/Full forward record|Effective sample/);
  const baseline=context.radarForecastBaselineHtml({probability:.52,baseRate:.56,baseRateN:75});
  assert.match(baseline,/Panel 52%/);assert.match(baseline,/historical outperformance 56%/);
  assert.match(baseline,/4.0 percentage points below history/);assert.match(baseline,/75 non-overlapping historical windows/);
  assert.match(context.radarForecastBaselineHtml({probability:.52,baseRate:.5,baseRateN:3}),/baseline: unavailable/);
  const overlap=context.radarForecastNote({forecastRun:{status:'ok'},signals:[{symbol:'AMD',forecast:{key:'a'}},{symbol:'SOXX',forecast:{key:'b'}},{symbol:'SMH',forecast:{key:'c'}}]});
  assert.match(overlap,/Shared semiconductor exposure: AMD, SOXX, SMH/);assert.match(overlap,/not independent confirmation/);
  const clipped=('Known close was 620.83. '+ 'A long conditional clause '.repeat(20)).slice(0,320);
  assert.equal(context.radarForecastText(clipped,320),'Known close was 620.83.');
  assert.equal(context.radarForecastText('Guidance cut',240),'Guidance cut','valid short fragments are preserved');
  assert.equal(context.radarForecastText(clipped,320,2),clipped,'new stored prose is not edited by the legacy display repair');
});
test('Markets controls display independent states and disable edits when settings cannot be read',()=>{
  const {context,element}=environment(['setMiroLlmControlUi'],{esc:String});
  for(const id of ['miro-llm-toggle','miro-news-toggle']) element(id).classList={remove(){},add(){}};
  context.setMiroLlmControlUi({llmPaused:true,explanationsPaused:false});
  assert.equal(element('miro-llm-toggle').textContent,'Resume forecasting panel');
  assert.equal(element('miro-news-toggle').textContent,'Pause news research');
  assert.match(element('miro-llm-status').textContent,/panel paused; sourced news explanations enabled/);
  context.setMiroLlmControlUi({llmPaused:true});
  assert.equal(element('miro-news-toggle').textContent,'Resume news research');
  context.setMiroLlmControlUi({unavailable:true});
  assert.equal(element('miro-llm-toggle').disabled,true);assert.equal(element('miro-news-toggle').disabled,true);
});
test('Markets setting writes merge only their own switch and return both current settings',async()=>{
  let stored={llmPaused:true,explanationsPaused:false},writes=[];
  const context={Date,db:{},COLL:'briefings-bob',getUid:()=> 'owner',doc:()=>({}),setDoc:async(ref,body,options)=>{writes.push({body,options});stored={...stored,...body};}};
  context.window=context;context.fbLoadMiroControl=async()=>({...stored});vm.createContext(context);
  for(const name of ['fbSetMiroLlmPaused','fbSetMiroExplanationsPaused']) {
    const start=html.indexOf('window.'+name+' = async function(');
    vm.runInContext(html.slice(start,html.indexOf('\n};',start)+3),context);
  }
  const panel=await context.fbSetMiroLlmPaused(false);
  assert.equal(panel.explanationsPaused,false);assert.equal(writes[0].body.explanationsPaused,undefined);
  const news=await context.fbSetMiroExplanationsPaused(true);
  assert.equal(news.llmPaused,false);assert.equal(writes[1].body.llmPaused,undefined);
  assert.equal(writes.every(w=>w.options.merge),true);
});
test('Markets shows sourced drivers, direction, reversal and explicit uncertainty with escaped content',()=>{
  const {context}=environment(['miroMoveExplanationHtml','miroChangesHtml','miroDeltaHtml','miroPct','miroMoveRunHtml','miroPriceLink','miroPriceSourceHtml','miroCheckedAt'],{esc:v=>String(v ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;'),URL});
  const explanation={status:'plausible',driver:'Inflation <cooled>',mechanism:'This reduces the chance of a hike.',wouldReverse:'A rebound could reverse the move.',eventDate:'2026-10-08',sources:[{url:'https://central-bank.example/release',title:'Official release'}]};
  const out=context.miroChangesHtml({markets:[{slug:'rates',priceCheckedAt:'2026-10-12T06:15:00Z'}],changes:{items:[{slug:'rates',label:'No rate hikes',theme:'Macro',from:.6,to:.7,change:.1,moveExplanation:explanation}]}},['Macro']);
  assert.match(out,/60\.0% → 70\.0%/);assert.match(out,/Price checked 12 Oct, \d{1,2}:15 [ap]m · <a href="https:\/\/polymarket\.com\/market\/rates"[^>]*>Polymarket ↗<\/a> — access may be restricted/);assert.match(out,/Possible driver · inference/);assert.match(out,/Inflation &lt;cooled>/);
  assert.match(out,/What could reverse it/);assert.match(out,/central-bank\.example/);
  assert.doesNotMatch(out,/<cooled>/);
  assert.match(context.miroMoveExplanationHtml({moveExplanation:{status:'unknown'}}),/No supported driver/);
  assert.match(context.miroMoveExplanationHtml({moveExplanation:{status:'unknown',reason:'search-failed'}}),/research unavailable/);
  assert.equal(context.miroMoveExplanationHtml({moveExplanation:{...explanation,sources:[{url:'javascript:alert(1)'}]}}),'');
  assert.match(context.miroMoveRunHtml({moveRun:{reason:'paused'}}),/research is paused/);
});
test('Markets shows when each panel read was made, the fact sheet it read, and how the panel is grounded',()=>{
  const {context}=environment(['miroPanelReadHtml','miroGroundingHtml','miroModelName'],{esc:v=>String(v ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;'),URL});
  const facts={asOf:'2026-10-12',summary:'The trial <opened> on 6 October.',nextDates:'Vote 3 November',sources:[{url:'https://www.rappler.com/trial',title:'Trial'},{url:'javascript:alert(1)'}]};
  const out=context.miroPanelReadHtml({haircutProb:.4,panelRead:{readAt:'2026-10-12T22:15:00Z',reason:'weekly',facts}});
  assert.match(out,/Panel read 2026-10-12 · weekly refresh/);assert.match(out,/What the panel read · facts as of Mon 12 Oct( 2026)?/);
  assert.match(out,/The trial &lt;opened> on 6 October\./);assert.match(out,/<b>Next:<\/b> Vote 3 November/);
  assert.match(out,/href="https:\/\/www\.rappler\.com\/trial"[^>]*>rappler\.com ↗/);assert.doesNotMatch(out,/javascript:/);
  assert.equal(context.miroPanelReadHtml({haircutProb:null,panelRead:{readAt:'2026-10-12T00:00:00Z'}}),'','no panel figure, no read line');
  assert.doesNotMatch(context.miroPanelReadHtml({haircutProb:.4,panelRead:{readAt:'2026-10-12T00:00:00Z',reason:'new'}}),/details/);
  const note=context.miroGroundingHtml({meta:{model:'claude-haiku-5-5',panelGrounding:'weekly-factsheet',llmPaused:false,panelPlan:{read:2,kept:5,rereadDays:7,factSheet:{status:'failed'}}}});
  assert.match(note,/Panel: Claude Haiku 5\.5 personas reading a weekly fact sheet/);assert.match(note,/this refresh: 2 read, 5 kept/);assert.match(note,/fact sheet failed this time/);
  assert.equal(context.miroGroundingHtml({meta:{model:'none',panelGrounding:'weekly-factsheet',llmPaused:true,panelWebSearch:false}}),'','paused: no note');
  assert.match(context.miroGroundingHtml({meta:{panelWebSearch:false,llmPaused:false}}),/without web grounding/,'older docs keep the old note');
});

test('Markets accuracy stays cautious below 30 resolved forecasts',()=>{
  const {context}=environment(['miroHealthHtml','miroContestHtml','miroContestDates','miroModelName'],{esc:String});
  for(const nResolved of [0,1,7,29])for(const skill of [-.1,.1]){
    const out=context.miroHealthHtml({stats:{nResolved,skill}},{meta:{}});
    assert.match(out,/Too few outcomes to assess/);assert.doesNotMatch(out,/Beating market baseline|Not beating market baseline/);
  }
  assert.match(context.miroHealthHtml({stats:{nResolved:30,skill:.1}},{meta:{}}),/Beating market baseline/);
  assert.match(context.miroHealthHtml({stats:{nResolved:30,skill:-.1}},{meta:{}}),/Not beating market baseline/);
  assert.match(context.miroHealthHtml({stats:{nResolved:30,skill:null}},{meta:{}}),/Assessment unavailable/);
});

test('Markets never presents a missing-quote legacy GO as a research flag',()=>{
  const {context}=environment(['miroCard','miroVerdict','miroPct','miroNum','miroPriceLink','miroPriceSourceHtml','miroCheckedAt','miroPanelPlain'],{esc:String,miroProbabilityRead:()=>'',miroMoveExplanationHtml:()=>'',miroPanelReadHtml:()=>''});
  const m={slug:'rates',label:'Rates',gate:'GO',haircutProb:.7,panelProb:.8,impliedYes:.2,noBook:true,edge:.25,priceCheckedAt:'2026-10-12T06:15:00Z'};
  const out=context.miroCard(m);
  assert.doesNotMatch(out,/RESEARCH FLAG|est\. edge after costs/);
  assert.match(out,/Price comparison only — quotes unavailable/);assert.match(out,/Price checked 12 Oct, \d{1,2}:15 [ap]m · <a [^>]*>Polymarket ↗<\/a> — access may be restricted/);
  assert.match(context.miroCard({...m,slug:'bad slug',priceCheckedAt:''}),/Price checked time unavailable<\/div>/);
  assert.match(out,/price comparison after assumed costs/);
  assert.match(out,/only a comparison with the last price, not a gap you could trade/);assert.doesNotMatch(out,/Worth a closer look/);
  assert.equal(context.miroVerdict({...m,noBook:false,yesBid:.19,yesAsk:.21}).label,'RESEARCH FLAG');
});
test('Daily Boost account writes merge against the transaction snapshot', async()=>{
  let written;
  const day='2026-09-25';
  const remote={[day]:{spark:1,note:'Laptop reflection',updatedAt:200,fieldClocks:{note:200}},'2026-09-24':{spark:2,note:'Yesterday',updatedAt:100}};
  const context={Date,db:{},COLL:'briefings-bob',getUid:()=> 'alice',doc:()=>({}),runTransaction:async(db,work)=>work({get:async()=>({exists:()=>true,data:()=>({entries:remote})}),set:(ref,body)=>{written=body;}})};
  context.window=context; vm.createContext(context);
  vm.runInContext(readFileSync(new URL('../lib/daily-boost.js',import.meta.url),'utf8'),context);
  const start=html.indexOf('window.fbSaveDailyBoost = async function(');
  vm.runInContext(html.slice(start,html.indexOf('\n};',start)+3),context);
  const result=await context.fbSaveDailyBoost('alice',{[day]:{spark:1,note:'Older reflection',updatedAt:300,fieldClocks:{note:100},reminders:[{headline:'Release',metric:'Check',due:day}]}},['2026-09-24']);
  assert.equal(written.entries[day].note,'Laptop reflection');
  assert.equal(written.entries[day].reminders.length,1);
  assert.equal(written.entries['2026-09-24'].note,'Yesterday','stale deletion requests cannot delete the latest snapshot');
  assert.equal(result[day].note,'Laptop reflection');
});
// Execute actual application handlers in a tiny DOM/data adapter. These tests
// cover behavior; artifact presence is checked separately by check-site.js.
function handler(name) {
  const found=html.indexOf('function '+name+'(');
  assert.ok(found>=0,name);
  // Keep the async keyword, so an extracted async function can still await.
  const start=html.slice(found-6,found)==='async '?found-6:found;
  return html.slice(start,html.indexOf('\n}',found)+2);
}
function environment(names, extra={}) {
  const elements=new Map();
  const element=id => {
    if(!elements.has(id)) {
      const classes=new Set();
      elements.set(id,{id,textContent:'',innerHTML:'',style:{},className:'',value:'',parentNode:{},
        classList:{contains:c=>classes.has(c),add:c=>classes.add(c),remove:c=>classes.delete(c),toggle:(c,on)=>((on===undefined?!classes.has(c):on)?(classes.add(c),true):(classes.delete(c),false))}});
    }
    return elements.get(id);
  };
  const context={console,Date,Promise,document:{getElementById:element},setText:(id,value)=>{element(id).textContent=value;},...extra};
  context.window=context; vm.createContext(context);
  names.forEach(name=>vm.runInContext(handler(name),context));
  // Shared by many renderers: the day-first date labels and the feed strip's open state.
  ['HERO_DAYS','HERO_MONTHS','_feedHealthOpen'].forEach(name=>{const s=html.indexOf('var '+name+' =');vm.runInContext(html.slice(s,html.indexOf('\n',s)),context);});
  if(!names.includes('shortDayLabel')) vm.runInContext(handler('shortDayLabel'),context);
  vm.runInContext(readFileSync(new URL('../lib/sports-trust-core.js',import.meta.url),'utf8'),context);
  vm.runInContext(readFileSync(new URL('../lib/sports-forecast-ui.js',import.meta.url),'utf8'),context);
  return {context,element};
}

// The Today-tab section selectors: every section belongs to one that has a chip,
// so no section (Insurance, Interruptions) is reachable only under All.
const secMetaSource=()=>{const s=html.indexOf('var SEC_META = {');return html.slice(s,html.indexOf('\n};',s)+3)+'\n'+html.slice(html.indexOf('var SEC_GROUP_LABELS'),html.indexOf('\n',html.indexOf('var SEC_GROUP_LABELS')));};
test('every briefing section has a section selector, and each selector counts its own stories',()=>{
  const {context}=environment(['sectionGroupCounts']);
  vm.runInContext(secMetaSource(),context);
  const chips=[...html.matchAll(/<button class="secgroup-chip[^"]*" data-group="([a-z]+)"/g)].map(m=>m[1]);
  assert.deepEqual(chips,['all','insurance','global','ph','ai']);
  const groups=vm.runInContext('Object.keys(SEC_META).filter(function(id){return id!=="watch";}).map(function(id){return SEC_META[id].group;})',context);
  groups.forEach(g=>assert.ok(chips.includes(g),'a section in group "'+g+'" has no selector chip'));
  chips.filter(g=>g!=='all').forEach(g=>assert.ok(groups.includes(g),'the "'+g+'" chip selects no section'));
  // The 30 September briefing: 9 stories, 7 of them Insurance and Interruptions.
  const counts=context.sectionGroupCounts({sections:{global:[1],ph:[],insurance:[1,2,3,4],interruptions:[1,2,3],ai:[],markets:[1],ev:[]}});
  assert.deepEqual({...counts},{all:9,insurance:7,global:1,ph:0,ai:1});
  assert.deepEqual({...context.sectionGroupCounts(null)},{all:0,insurance:0,global:0,ph:0,ai:0});
  // Section blocks are tagged by selector, and an empty selector is disabled, not a blank page.
  assert.ok(html.includes(`todayHTML += '<div data-group="'+esc(meta.group)+'"`));
  assert.match(html,/chip\.disabled = empty;/);
});

// The Today header gives the briefing's day in words; the saved label is left as it is.
test('the Today header says the day in words, with the year only when it is not this year',()=>{
  const {context}=environment(['heroDateLabel']);
  ['HERO_DAYS','HERO_MONTHS'].forEach(name=>{const s=html.indexOf('var '+name+' =');vm.runInContext(html.slice(s,html.indexOf('\n',s)),context);});
  const now=new Date(2026,11,8,6,0);
  assert.equal(context.heroDateLabel('Tuesday, December 8, 2026',now),'Tuesday 8 December');
  assert.equal(context.heroDateLabel('2026-12-08',now),'Tuesday 8 December');
  assert.equal(context.heroDateLabel('Thursday, January 1, 2026',new Date(2026,0,1)),'Thursday 1 January');
  // An older briefing from another year keeps its year; the weekday is worked out, not copied.
  assert.equal(context.heroDateLabel('Wednesday, December 31, 2025',now),'Wednesday 31 December 2025');
  assert.equal(context.heroDateLabel('Monday, December 8, 2026',now),'Tuesday 8 December');
  // Anything it cannot read is shown as saved.
  ['Paste briefing to begin','February 30, 2026','2026-13-01','',null].forEach(v=>assert.equal(context.heroDateLabel(v,now),String(v||'')));
  // data.date itself is not rewritten: it keys the saved briefing and the Generate/Rebuild check.
  assert.ok(html.includes("document.getElementById('hero-date').textContent = heroDateLabel(data.date);"));
  assert.ok(!html.includes('id="brief-summary"'),'the four-box stats row is gone');
  assert.match(html,/<details class="import-panel" id="briefing-tools"><summary>Briefing tools[^<]*<\/summary>\s*<div class="brief-desk" id="brief-desk">/);
});

// Page headers (Sports, Markets, Radar) give a day as "Tue 8 Dec", never "2026-12-08".
test('a day on a page reads day-first, with the year only when it is not this year',()=>{
  const {context}=environment(['shortDayLabel','sportsStageLabel']);
  const now=new Date('2026-12-08T04:00:00Z');
  assert.equal(context.shortDayLabel('2026-12-08',now),'Tue 8 Dec');
  assert.equal(context.shortDayLabel('2026-10-08',now),'Thu 8 Oct');
  assert.equal(context.shortDayLabel('2025-12-31',now),'Wed 31 Dec 2025');
  // A timestamp is read as the Manila day: 20:30 UTC on the 7th is the morning of the 8th there.
  assert.equal(context.shortDayLabel('2026-12-07T20:30:00Z',now),'Tue 8 Dec');
  ['', null, undefined, 'today', '2026-02-30', '2026-13-01'].forEach(v=>assert.equal(context.shortDayLabel(v,now),v==null?'':String(v)));
  assert.equal(context.sportsStageLabel('regular-season'),'Regular season');
  assert.equal(context.sportsStageLabel('PLAY_IN'),'Play in');
  assert.equal(context.sportsStageLabel(''),'Match');
  ['Sports briefing','sports-brief-phase','active signals · refreshed','facts as of','radar-asof'].forEach(bit=>assert.ok(html.includes(bit),bit));
  assert.doesNotMatch(html,/esc\(mod\.asOf \|\| ''\)/,'a Sports header prints its day through shortDayLabel');
});

test('feed health on a phone: feeds that are fine fold into one chip, a late one stays out',()=>{
  const {context,element}=environment(['feedAge','feedAgeText','briefingHealthRec','feedStatus','renderFeedHealth','toggleFeedHealth'],{esc:v=>String(v ?? ''),_briefingHistory:[]});
  vm.runInContext(html.slice(html.indexOf('var FEED_SPEC'),html.indexOf('\n];',html.indexOf('var FEED_SPEC'))+3),context);
  const fresh=new Date(Date.now()-3600000).toISOString(), old=new Date(Date.now()-30*86400000).toISOString();
  const feeds={};vm.runInContext('FEED_SPEC',context).forEach(s=>{feeds[s.key]={status:'ok',lastOkAt:fresh,lastRunAt:fresh};});
  feeds['sports-nba']={status:'ok',lastOkAt:old,lastRunAt:old};
  context.renderFeedHealth({feeds});
  const out=element('feed-health').innerHTML;
  assert.match(out,/feed-pill bad"[^>]*><span class="feed-dot"><\/span>NBA /,'the stale feed keeps its own pill, not folded');
  assert.match(out,/<button type="button" class="feed-health-more" aria-expanded="false" onclick="toggleFeedHealth\(this\)"><span class="feed-dot"><\/span>\d+ more up to date<\/button>/);
  assert.equal(element('feed-health').classList.contains('show-all'),false);
  context.toggleFeedHealth(null);
  assert.equal(element('feed-health').classList.contains('show-all'),true);
  context.renderFeedHealth({feeds});
  assert.match(element('feed-health').innerHTML,/aria-expanded="true"/,'a refresh keeps it open');
  assert.match(html,/\.feed-health:not\(\.show-all\) \.feed-pill\.is-ok\{display:none\}/);
});

// The invite-only sign-in page (Enclave-style) and the owner's Invites panel.
test('sign-in messages are plain, the denied card is escaped, and the form says what to fix',()=>{
  const {context}=environment(['authMessageFor','authDeniedHtml','authFormProblem'],{esc:v=>String(v ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;'),AUTH_MIN_PASSWORD:8,AUTH_CONTACT:'bobbynacario@gmail.com'});
  assert.match(context.authMessageFor('auth/invalid-credential'),/Email or password is incorrect\. If you usually continue with Google, you don’t have a password yet/);
  assert.match(context.authMessageFor('auth/email-already-in-use'),/already an account for this email\. Sign in instead/);
  assert.match(context.authMessageFor('auth/operation-not-allowed'),/Email sign-in isn’t switched on yet/);
  assert.equal(context.authMessageFor('auth/weak-password'),'Use at least 8 characters for your password.');
  assert.equal(context.authMessageFor('something/else'),'Couldn’t sign in. Please try again.');
  const denied=context.authDeniedHtml('no-invite','<eve>@example.com');
  assert.match(denied,/No invite found/); assert.ok(!denied.includes('<eve>')); assert.match(denied,/&lt;eve>@example\.com is not on the invite list/);
  assert.match(denied,/href="mailto:bobbynacario@gmail\.com\?subject=Daybook%20access%20request">Request access<\/a>/);
  assert.match(context.authDeniedHtml('rules-error'),/Couldn’t check access/);
  assert.equal(context.authDeniedHtml('ok'),'');
  assert.equal(context.authFormProblem('register','','a@b.co','longenough'),'Enter your name.');
  assert.equal(context.authFormProblem('signin','','not-an-email','x'),'Enter the email address your invitation was sent to.');
  assert.equal(context.authFormProblem('register','Ann','a@b.co','short'),'Use at least 8 characters for your password.');
  assert.equal(context.authFormProblem('signin','','a@b.co','short'),'',"a short password is only refused when creating one");
  // The page and the access gate are wired: nothing loads until the check passes.
  assert.match(html,/if \(access === 'ok'\) \{\n    window\._firebaseUid = user\.uid;/);
  assert.match(html,/const DAYBOOK_OWNER = 'bobbynacario@gmail\.com';/);
  ['auth-signin-view','auth-verify-view','auth-form','auth-denied','auth-btn','login-install-btn'].forEach(id=>assert.ok(html.includes('id="'+id+'"'),id));
  // Controls that set their own display (.login-link) must still obey `hidden`.
  assert.match(html,/\.login-card \[hidden\],#invites-card\[hidden\]\{display:none!important\}/);
});
test('invites: addresses are normalised, and the list puts the owner first with no Remove',()=>{
  const {context}=environment(['normalizeInviteEmail','inviteRowsHtml','groundingDay'],{esc:v=>String(v ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;')});
  assert.equal(context.normalizeInviteEmail('  Alice@Example.COM '),'alice@example.com');
  ['','alice','alice@','@example.com','a b@example.com','alice@example','a/b@example.com'].forEach(v=>assert.equal(context.normalizeInviteEmail(v),'',v));
  const rows=context.inviteRowsHtml([
    {email:'alice@example.com',role:'member',name:'Alice <A>',invitedAt:'2026-09-30T09:00:00Z'},
    {email:'bobbynacario@gmail.com',role:'owner',name:'Bob',invitedAt:'2026-09-30T08:28:49Z'},
  ]);
  assert.ok(rows.indexOf('Bob')<rows.indexOf('Alice'),'owner first');
  assert.equal((rows.match(/data-invite-remove=/g)||[]).length,1,'only the member can be removed');
  assert.match(rows,/data-invite-remove="alice@example\.com"/);
  assert.match(rows,/Alice &lt;A>/); assert.match(rows,/alice@example\.com · invited 30 Sep 2026/);
  assert.equal(context.inviteRowsHtml([]),'<p class="invite-empty">No invites yet.</p>');
});
// An invited member shares the feeds but not the AI features (GENERATION_OWNERS).
test('a member gets the member view: the AI controls hide, the notes show, nothing owner-only loads',()=>{
  const root={attrs:{},setAttribute(k,v){this.attrs[k]=v;},removeAttribute(k){delete this.attrs[k];}};
  let owner=false, usageReads=0;
  const {context,element}=environment(['applyDaybookRole','accountOpensLabel','renderLlmUsage'],{fbIsDaybookOwner:()=>owner,fbLoadLlmUsage:async()=>{usageReads++;return null;}});
  context.document.documentElement=root;
  context.applyDaybookRole();
  assert.equal(root.attrs['data-daybook-role'],'member'); assert.equal(context.daybookMember,true);
  assert.equal(context.accountOpensLabel(),'the timeline','an account badge opens the timeline, not a meeting brief');
  element('llm-usage-out').innerHTML='untouched'; context.renderLlmUsage();
  assert.equal(usageReads,0,'the owner’s AI spend is not read'); assert.equal(element('llm-usage-out').innerHTML,'untouched');
  owner=true; context.applyDaybookRole();
  assert.equal(root.attrs['data-daybook-role'],'owner'); assert.equal(context.daybookMember,false);
  assert.equal(context.accountOpensLabel(),'a meeting brief');
  context.renderLlmUsage(); assert.equal(usageReads,1);
  // Every control the server refuses for a member is marked owner-only.
  ['btn-sec owner-only" id="openai-generate-btn"','tool-chip owner-only" id="boost-compact-week"','boost-mirror owner-only" id="boost-mirror-panel"',
    'meeting-panel owner-only" id="meeting-panel"','paste-zone owner-only" id="research-gen"','btn-primary owner-only" onclick="toggleResearchGen()"',
    'help-card help-wide owner-only">\n      <summary class="help-h"><svg class="ico" aria-hidden="true"><use href="#i-coins"/></svg> LLM usage'].forEach(s=>assert.ok(html.includes(s),s));
  assert.ok(html.includes('html[data-daybook-role="member"] .owner-only,html[data-daybook-role="member"] [data-card-act="deeper"],html[data-daybook-role="member"] .acct-row [data-account]{display:none!important}'));
  assert.ok(html.includes('html:not([data-daybook-role="member"]) .member-only{display:none!important}'));
  assert.ok(html.includes('class="help-card help-wide member-only" id="member-access-card"'));
  assert.match(html,/var TODAY_EMPTY_HTML = '<div class="empty-state">Awaiting briefing input<\/div><p class="member-only member-note">/);
  assert.equal((html.match(/'today-out'\)\.innerHTML ?= ?TODAY_EMPTY_HTML;/g)||[]).length,2,'sign-out and Clear both restore the member note');
  // The role is set before anything renders, and cleared with the session.
  assert.match(html,/function onSignedIn\(\) \{\n  applyDaybookRole\(\);/);
  assert.match(html,/function clearPrivateSession\(\) \{\n  window\.daybookMember = false;\n  document\.documentElement\.removeAttribute\('data-daybook-role'\);/);
});
test('Command: the Morning push switch shows the delivery state, and waits for preferences to load',async()=>{
  const calls=[];
  const {context,element}=environment(['renderCommandDeliveryControls','toggleCommandDelivery'],{esc:v=>String(v ?? ''),commandSources:['Radar'],commandAuditTime:()=>'',commandPrefsAvailable:false,
    commandPreferences:{delivery:{enabled:false,quietStart:'22:00',quietEnd:'06:00',sourceThresholds:{}},deliveryState:{audit:[]}}});
  context.enableCommandDelivery=async()=>{calls.push('enable');context.commandPreferences.delivery.enabled=true;};
  context.muteCommandDelivery=async()=>{calls.push('mute');context.commandPreferences.delivery.enabled=false;};
  const quick=element('command-delivery-quick'); quick.attrs={}; quick.setAttribute=(k,v)=>{quick.attrs[k]=v;}; quick.hidden=true;
  context.renderCommandDeliveryControls();
  assert.equal(quick.hidden,true,'hidden until preferences load, so a save cannot overwrite them');
  context.commandPrefsAvailable=true; context.renderCommandDeliveryControls();
  assert.equal(quick.hidden,false); assert.equal(quick.textContent,'Morning push · off'); assert.equal(quick.attrs['aria-pressed'],'false');
  assert.match(quick.title,/^Tap to get the Morning 5 as one notification each morning on this device/);
  await context.toggleCommandDelivery(quick);
  assert.deepEqual(calls,['enable']); assert.equal(quick.textContent,'Morning push · on'); assert.equal(quick.attrs['aria-pressed'],'true'); assert.equal(quick.disabled,false);
  assert.match(quick.title,/Tap to mute/);
  await context.toggleCommandDelivery(quick);
  assert.deepEqual(calls,['enable','mute']); assert.equal(quick.textContent,'Morning push · off');
  assert.ok(html.includes('<button type="button" class="tool-chip" id="command-delivery-quick" hidden aria-pressed="false" onclick="toggleCommandDelivery(this)">Morning push · off</button><button class="tool-chip" onclick="renderCommandCenter()">Refresh</button>'),'next to Refresh on the Morning 5 panel');
});
test('search results for the personal sources open where they live',async()=>{
  const calls=[];
  const story={headline:'Allianz flood claims',date:'Saturday, September 26, 2026',section:'insurance'};
  const archived={key:'Saturday--September-26--2026',data:{date:story.date,sections:{insurance:[{headline:'Other'},{headline:'Allianz flood claims'}]}}};
  const {context,element}=environment(['openIndexedIntelligenceItem','openEvidencePageResult','openDossierResult','openWeeklyReadResult','openNewsRecord','openReflectionDay'],{
    _briefingHistory:[],intelligenceSearchState:{briefings:[archived]},_meetingBriefs:{m1:{topic:'Suncorp'}},
    switchPage:page=>calls.push('page:'+page),selectEvidenceSet:id=>calls.push('set:'+id),evidenceEncode:v=>encodeURIComponent(v),
    loadMeetingBriefs:async()=>{},showMeetingBrief:id=>calls.push('brief:'+id),showToast:msg=>calls.push('toast:'+msg),
    savedDossiers:async()=>({dk1:{story}}),loadBriefing:key=>calls.push('load:'+key),
    highlightSourceTitle:(title,page,id)=>calls.push('highlight:'+id),openSavedDossierOn:t=>calls.push('dossier:'+t.section+'/'+t.index),
    openWeeklyRead:()=>calls.push('weekly')});
  context.document.querySelector=()=>null;
  ['meeting-panel','grounding-panel'].forEach(id=>{element(id).scrollIntoView=()=>calls.push('scroll:'+id);});
  await context.openIndexedIntelligenceItem({source:'Evidence',ref:'set 1'});
  await context.openIndexedIntelligenceItem({source:'Meeting',ref:'m1'});
  await context.openIndexedIntelligenceItem({source:'Numbers',ref:'nsw-labour'});
  assert.equal(element('grounding-panel').open,true,'Your numbers opens');
  context.openIndexedIntelligenceItem({source:'Weekly read',ref:'2026-09-27'});
  await context.openDossierResult('dk1');
  // The weekly read lives in Daily Boost on About you (17 Oct): openWeeklyRead
  // brings that page up itself, so the opener no longer switches to Today first.
  assert.deepEqual(calls,['page:evidence','set:set%201','page:evidence','brief:m1','scroll:meeting-panel','page:evidence','scroll:grounding-panel',
    'weekly','load:Saturday--September-26--2026','highlight:briefing-insurance-1','dossier:insurance/1']);
  // A reflection day: Daily Boost opens it (and its page); without it, About you.
  calls.length=0; context.openDailyBoostDay=day=>{calls.push('day:'+day);return true;}; context.openReflectionDay('2026-09-20');
  context.openDailyBoostDay=()=>false; context.openReflectionDay('2026-09-21');
  assert.deepEqual(calls,['day:2026-09-20','page:about']);
  assert.equal(context._briefingHistory[0].key,archived.key,'the archived briefing is put where Today can open it');
  calls.length=0; await context.openDossierResult('missing'); assert.deepEqual(calls,[],'an unknown dossier does nothing');
  context.intelligenceSearchState.briefings=[]; context._briefingHistory=[]; await context.openDossierResult('dk1');
  assert.match(calls[0],/^toast:The briefing that dossier came from is no longer in your archive/);
  assert.ok(html.includes("  if (item.source === 'Dossier') return openDossierResult(item.ref);"),'wired into the opener search uses');
});
// Ask Daybook (functions/ask-daybook.js), in the Search overlay.
const ASK_FNS=['looksLikeFollowUp','askUnverifiedText','askAnswerHtml','paintAskHistory','runAskDaybook','askError','showAskAnswer','newAskQuestion','openAskSource','saveAskAnswer','askCostText','paintAskCost','askAnswerText','askDecisionSubject','handleAskSend'];
function askEnvironment(extra={}){
  const env=environment(ASK_FNS,{esc:escHtml,_firebaseUid:'bob',aiWorkingHtml:text=>'<working>'+text,runIntelligenceSearch:()=>{},...extra});
  vm.runInContext(html.match(/var _askThread = [^\n]*;/)[0],env.context);
  vm.runInContext(html.match(/var FOLLOW_UP_START = [^\n]*;/)[0],env.context);
  env.element('intel-search-input').focus=()=>{};
  return env;
}
test('Ask Daybook: an answer shows its refs as buttons and links, escaped, and drops any it did not find',()=>{
  const {context}=askEnvironment();
  const out=context.askAnswerHtml({question:'Why <ETH>?',answer:'You took ETH [S1] & it rose [W1]; see [S9] [W4].',not_found:'No price since July.',
    sources:[{ref:'S1',source:'Decisions',title:'ETH',date:'2026-07-21'}],web_sources:[{ref:'W1',title:'CoinDesk',url:'https://coindesk.com/eth'}],
    follow_ups:['What would change it?'],looked_up:3,lookups:2,web:true,generatedAt:'2026-10-01T02:00:00Z'},true);
  assert.match(out,/<p class="ask-q">Following up · Why &lt;ETH>\?<\/p>/);
  assert.match(out,/You took ETH <button type="button" class="ask-ref" data-ask-ref="S1" title="Decisions: ETH">S1<\/button> &amp; it rose <a class="ask-ref" href="https:\/\/coindesk.com\/eth" target="_blank" rel="noopener noreferrer" title="CoinDesk">W1<\/a>; see\.<\/p>/,'a dropped ref takes its space with it');
  assert.match(out,/<p class="ask-gap">No price since July\.<\/p>/);
  assert.match(out,/<li><button type="button" class="ask-ref" data-ask-ref="S1">S1<\/button><span>Decisions · ETH · 2026-07-21<\/span><\/li>/);
  assert.match(out,/data-ask-follow="What would change it\?"/);
  assert.match(out,/3 of your items looked at · 2 lookups · with the web/);
  assert.equal(context.askAnswerHtml(null),'');
  assert.equal(context.askCostText(false),'Lower-cost saved-record answer'); assert.equal(context.askCostText(true),'About $0.30–0.35 with the web');
});
test('Ask Daybook: requested bullet lines render separately and keep HTML escaped',()=>{
  const {context}=askEnvironment();
  const out=context.askAnswerHtml({question:'Three bullets',answer:'- Claims [S1].\n- <script> [S1].\n- Evidence [S1].',sources:[{ref:'S1',source:'Profile',title:'Work'}],follow_ups:[]});
  assert.equal((out.match(/<br>/g)||[]).length,2);
  assert.match(out,/&lt;script>/);
  assert.doesNotMatch(out,/<script>/);
});

test('Ask Daybook: a question goes to the server, a follow-up carries the thread, and New question clears it',async()=>{
  const sent=[]; let opened=null, closed=0, n=0;
  const answer=q=>({question:q,answer:'Answer '+(n)+' [S1]',sources:[{ref:'S1',source:'Evidence',title:'Saved',id:'evidence:set1:k1',page:'evidence',appRef:'set1'}],generatedAt:'2026-10-01T0'+n+':00:00Z'});
  const {context,element}=askEnvironment({fbAskDaybook:async(q,thread,web)=>{sent.push({q,thread:JSON.parse(JSON.stringify(thread)),web});n++;return {id:'a'+n,answer:answer(q)};},
    closeIntelligenceSearch:()=>{closed++;},openIndexedIntelligenceItem:item=>{opened=item;}});
  element('intel-search-input').value='hi';
  await context.runAskDaybook();
  assert.match(element('ask-out').innerHTML,/Type a question in the box first/); assert.equal(sent.length,0,'too short: nothing is sent');
  element('intel-search-input').value='What have I got on QBE?';
  await context.runAskDaybook();
  assert.deepEqual(sent[0],{q:'What have I got on QBE?',thread:[],web:false});
  assert.match(element('ask-out').innerHTML,/<p class="ask-q">What have I got on QBE\?<\/p>/);
  element('ask-web').checked=true;
  await context.runAskDaybook('and Suncorp?');
  assert.deepEqual(sent[1],{q:'and Suncorp?',thread:[{q:'What have I got on QBE?',a:'Answer 1 [S1]'}],web:true},'the follow-up carries the thread, and the web tick');
  assert.match(element('ask-out').innerHTML,/Following up · and Suncorp\?/);
  assert.equal(element('ask-history').hidden,false); assert.match(element('ask-history').innerHTML,/Earlier questions \(2\)/);
  context.openAskSource('S1');
  assert.equal(closed,1); assert.deepEqual({...opened},{id:'evidence:set1:k1',source:'Evidence',title:'Saved',page:'evidence',ref:'set1'},'a ref opens its record');
  context.newAskQuestion();
  assert.equal(element('ask-out').hidden,true); assert.equal(element('intel-search-input').value,'');
  element('ask-web').checked=false;
  await context.runAskDaybook('Fresh question?');
  assert.deepEqual(sent[2].thread,[],'New question starts afresh');
  context.showAskAnswer('a1');
  await context.runAskDaybook('more on that?');
  assert.deepEqual(sent[3].thread,[{q:'What have I got on QBE?',a:'Answer 1 [S1]'}],'an earlier answer can be followed up');
  // 1 Oct: an unrelated question carried the last one along, and was labelled a follow-up.
  await context.runAskDaybook('Why did I make the ETH call, and was I right?');
  assert.deepEqual(sent[4].thread,[],'an unrelated question starts afresh'); assert.doesNotMatch(element('ask-out').innerHTML,/Following up/);
  await context.runAskDaybook('Which of my accounts were in the news this week, ranked?',true);
  assert.equal(sent[5].thread.length,1,'a suggested follow-up always continues'); assert.match(element('ask-out').innerHTML,/Following up · Which of my accounts/);
  ['and Suncorp?','what about IAG?','is that still open?','IAG instead?'].forEach(q=>assert.equal(context.looksLikeFollowUp(q),true,q));
  ['Why did I make the ETH call?',"What's new with Suncorp this week?",'What have I got on QBE since August?'].forEach(q=>assert.equal(context.looksLikeFollowUp(q),false,q));
});
test('Ask Daybook: errors are plain, and a saved answer keeps its sources but not its ref marks',async()=>{
  let saved=null;
  const {context,element}=askEnvironment({fbAskDaybook:async()=>{throw Object.assign(new Error('x'),{code:'functions/resource-exhausted'});},openEvidencePicker:item=>{saved=item;}});
  element('intel-search-input').value='What about IAG?';
  await context.runAskDaybook();
  assert.match(element('ask-out').innerHTML,/That is twenty questions today/);
  assert.match(context.askError({code:'functions/not-found'}),/needs a functions deploy/);
  assert.match(context.askError({code:'functions/permission-denied'}),/owner’s account only/);
  vm.runInContext("_askAnswers.a1={question:'Why ETH?',answer:'Staking yield [S1], up since [W1].',not_found:'',sources:[{ref:'S1',source:'Decisions',title:'ETH',date:'2026-07-21'}],web_sources:[{ref:'W1',title:'CoinDesk',url:'https://coindesk.com/eth'}],generatedAt:'2026-10-01T02:00:00Z'}; _askShown='a1';",context);
  context.saveAskAnswer();
  assert.equal(saved.id,'ask:a1:answer','an :answer id keeps its long text in Evidence'); assert.equal(saved.source,'Ask'); assert.equal(saved.title,'Ask: Why ETH?');
  assert.equal(saved.detail,'Staking yield, up since.\nSources:\nS1 Decisions · ETH · 2026-07-21\nW1 CoinDesk https://coindesk.com/eth');
  // Members never see it: the bar, the answer and the key hint are owner-only.
  ['<div class="ask-bar owner-only" id="ask-bar">','<div class="ask-out owner-only" id="ask-out" hidden','<span class="owner-only"> · a question + Enter asks</span>','<details class="help-card owner-only">\n      <summary class="help-h"><svg class="ico" aria-hidden="true"><use href="#i-search"/></svg> Ask Daybook']
    .forEach(s=>assert.ok(html.includes(s),s));
});
// Send to… (October 2026): an answer goes to Evidence, a decision draft, To check, your take or the clipboard.
test('Ask Daybook: Send to… takes an answer to a decision draft, To check, your take or the clipboard',()=>{
  const calls=[];
  const {context,element}=askEnvironment({closeIntelligenceSearch:()=>calls.push('close'),openDecisionFromInsight:input=>calls.push({decision:input}),
    switchPage:id=>calls.push('page:'+id),showToast:(m,kind)=>calls.push('toast:'+kind),copyCardText:(text,button,message)=>calls.push({copy:text,message}),
    manilaDateKey:()=>'2026-10-03',DailyBoostCore:{dateKey:()=>'2026-10-03'},
    addDailyBoostCheck:check=>{calls.push({check});return {ok:true,message:'Added to To check for Sat 10 Oct.'};},noteDailyBoostInsight:title=>{calls.push({take:title});return true;}});
  context.document.querySelector=()=>null;
  const out=context.askAnswerHtml({question:'Why is SOXX on the radar?',answer:'Score 88 [S1].',sources:[{ref:'S1',source:'Radar',title:'SOXX',date:'2026-10-03'}]});
  assert.ok(out.includes('<details class="ask-send" id="ask-send"><summary class="tool-chip">Send to…</summary>'),'one Send to… button');
  ['onclick="saveAskAnswer()">Evidence<','data-ask-send="decision"','data-ask-send="check"','data-ask-send="take"','data-ask-send="copy"'].forEach(part=>assert.ok(out.includes(part),part));
  vm.runInContext("_askAnswers.a1={question:'Why is SOXX on the radar?',answer:'The scan scores it 88 [S1].',sources:[{ref:'S1',source:'Radar',title:'SOXX',date:'2026-10-03'}],generatedAt:'2026-10-03T09:49:53Z'}; _askShown='a1';",context);
  context.handleAskSend('decision');
  const draft=calls.find(c=>c.decision).decision;
  assert.equal(calls[0],'close','Search closes before the journal opens');
  assert.equal(draft.title,'SOXX','an answer about one Radar name is a draft about that name');
  assert.equal(draft.source,'ask'); assert.equal(draft.reviewDate,'2026-10-10'); assert.equal(draft.label,'Ask Daybook · 2026-10-03');
  assert.equal(draft.detail,['Asked: Why is SOXX on the radar?','The scan scores it 88.','Sources:','S1 Radar · SOXX · 2026-10-03'].join('\n'),'no ref marks; the sources follow');
  assert.equal(context.askDecisionSubject({question:'Which picks?',sources:[{source:'Radar',title:'SOXX'},{source:'Radar',title:'AMD'}]}),'Which picks?','several names: the question');
  assert.equal(context.askDecisionSubject({question:'Why ETH?',sources:[{source:'Decisions',title:'ETH'},{source:'Briefing',title:'ETH ETFs'}]}),'Why ETH?','a mix of kinds: the question');
  element('ask-check-date').focus=()=>{};
  context.handleAskSend('check');
  assert.equal(element('ask-send-check').hidden,false); assert.equal(element('ask-check-date').value,'2026-10-10','a week out by default'); assert.equal(element('ask-check-date').min,'2026-10-03');
  context.handleAskSend('confirm-check');
  assert.deepEqual({...calls.find(c=>c.check).check},{metric:'Ask again: Why is SOXX on the radar?',headline:'Why is SOXX on the radar?',source:'Ask Daybook · 2026-10-03',url:'',due:'2026-10-10'});
  assert.equal(element('ask-send-status').textContent,'Added to To check for Sat 10 Oct.'); assert.equal(element('ask-send-check').hidden,true);
  context.handleAskSend('take');
  // The note is on About you; noteDailyBoostInsight brings that page up itself (lib/daily-boost.js).
  assert.ok(!calls.includes('page:today'),'no detour to Today'); assert.equal(calls.find(c=>c.take).take,'Why is SOXX on the radar?');
  context.handleAskSend('copy');
  const copied=calls.find(c=>c.copy);
  assert.equal(copied.copy,['Q: Why is SOXX on the radar?','The scan scores it 88.','Sources:','S1 Radar · SOXX · 2026-10-03'].join('\n')); assert.equal(copied.message,'Answer copied');
  // The journal can hold an Ask draft, and each destination is counted.
  assert.ok(html.includes('<option value="ask">Ask Daybook</option>')); assert.ok(html.includes("['data-ask-send', 'ask_send_']"));
});
test('Ask Daybook: Enter asks a question, still opens a search result, and never asks for a member',()=>{
  const calls=[];
  const {context}=environment(['intelligenceSearchKey','looksLikeQuestion'],{QUESTION_START:vm.runInNewContext(html.match(/var QUESTION_START = (\/[^\n]*\/i);/)[1]),
    intelligenceSearchState:{results:[{id:'r1'}],active:0},runAskDaybook:()=>calls.push('ask'),openIntelligenceSearchResult:i=>calls.push('open:'+i),closeIntelligenceSearch:()=>calls.push('close')});
  ['What have I got on QBE','Why did I make the ETH call','QBE since August?','Did Suncorp lift its allowance','compare QBE and IAG'].forEach(q=>assert.equal(context.looksLikeQuestion(q),true,q));
  ['QBE','heavy vehicle','Whatever','Isuzu trucks','labour rate',''].forEach(q=>assert.equal(context.looksLikeQuestion(q),false,q));
  const key=(key,value,mods={})=>{const e={key,target:{value},preventDefault(){this.prevented=true;},...mods};context.intelligenceSearchKey(e);return e;};
  key('Enter','What have I got on QBE'); key('Enter','QBE'); key('Enter','QBE',{ctrlKey:true});
  assert.deepEqual(calls,['ask','open:0','ask'],'a question asks; a keyword opens the top result; Ctrl+Enter always asks');
  calls.length=0; context.daybookMember=true;
  key('Enter','What have I got on QBE'); key('Enter','QBE',{ctrlKey:true});
  assert.deepEqual(calls,['open:0','open:0'],'a member only ever opens results');
});
test('Search with no matches says what to do: ask a question, see the answer, or use fewer words',()=>{
  const {context,element}=environment(['paintIntelligenceSearchResults','looksLikeQuestion'],{QUESTION_START:vm.runInNewContext(html.match(/var QUESTION_START = (\/[^\n]*\/i);/)[1]),intelligenceSearchState:{results:[]}});
  const show=(typed,answered,member)=>{element('intel-search-input').value=typed;element('ask-out').hidden=!answered;context.daybookMember=member;context.paintIntelligenceSearchResults();return element('intel-search-results').innerHTML;};
  assert.match(show('What have I got on QBE',false,false),/That reads as a question: press Enter/);
  assert.match(show('qbe storm excess',false,false),/For a question, press Enter or tap Ask Daybook; for a search, try fewer words/);
  assert.match(show('What have I got on QBE',true,false),/the answer is above/);
  assert.match(show('What have I got on QBE',false,true),/No matching intelligence found/,'a member sees the plain message');
});
test('report pages use a snapshot cursor, include equal dates, and check the owner on direct reads',async()=>{
  const docs=Array.from({length:51},(_,i)=>({id:'r'+i,exists:()=>true,data:()=>({uid:'one',saved:123,title:'Report '+i})}));
  let uid='one',queries=[];
  const c={getUid:()=>uid,db:{},RCOLL:'reports-bob',collection:()=>null,
    doc:(_db,_coll,id)=>id,getDoc:async id=>docs.find(d=>d.id===id)||{exists:()=>false},
    query:(_, ...clauses)=>clauses,where:(_,op,id)=>({op,id}),orderBy:(field,dir)=>({field,dir}),
    startAfter:cursor=>({cursor}),limit:size=>({size}),getDocs:async clauses=>{
      queries.push(clauses);
      const from=docs.indexOf(clauses.find(x=>x.cursor)?.cursor)+1;
      return {docs:docs.slice(from,from+clauses.at(-1).size)};
    }};
  c.window=c;
  vm.createContext(c);
  vm.runInContext(readFileSync(new URL('../lib/intelligence-search-core.js',import.meta.url),'utf8'),c);
  vm.runInContext(html.slice(html.indexOf('function readReportDocument('),html.indexOf('window.fbDeleteReport =')),c);
  const first=await c.fbLoadReportPage(),next=await c.fbLoadReportPage(first.cursor);
  assert.equal(first.reports.length,50);
  assert.equal(first.cursor,docs[49]);
  assert.equal(queries[0][0].id,'one');
  assert.equal(queries[1][2].cursor,docs[49]);
  assert.equal(next.reports.length,1);
  assert.equal(next.reports[0].id,'r50');
  assert.equal(next.cursor,null);
  assert.equal((await c.fbLoadReportById('r50')).title,'Report 50');
  assert.equal(await c.fbLoadReportById('missing'),null);
  const stale=c.fbLoadReportPage();
  uid='two';
  await assert.rejects(stale,/Account changed/);
  assert.equal(await c.fbLoadReportById('r50'),null);
});

test('reports: citation markers leave the text and the summary, never code blocks, and a marker-only summary falls back',()=>{
  const {context}=environment(['stripCites','reportDek']);
  vm.runInContext(readFileSync(new URL('../lib/intelligence-search-core.js',import.meta.url),'utf8'),context);
  assert.equal(context.stripCites('He cited it. citeturn1view0\n```\nkeep citex here\n```'),'He cited it. \n```\nkeep citex here\n```','code blocks are left as written');
  assert.equal(context.reportDek({dek:'iturn35image0',md:'---\ntitle: Munger\n---\n# Munger\n\n**The viral summary** is mostly faithful. citeturn2view0\n\nMore.'}),'The viral summary is mostly faithful.');
  assert.equal(context.reportDek({dek:'A real summary.',md:'x'}),'A real summary.');
  assert.equal(context.reportDek({dek:'',md:''}),'');
});
test('Search: under an answer, a question’s keyword matches fold away until asked for',()=>{
  const {context,element}=environment(['paintIntelligenceSearchResults','showKeywordMatches','looksLikeQuestion'],{QUESTION_START:vm.runInNewContext(html.match(/var QUESTION_START = (\/[^\n]*\/i);/)[1]),
    esc:escHtml,intelligenceSearchState:{results:[{id:'r1',title:'Charlie Munger and Inversion Thinking',source:'Research',excerpt:'',meta:''}],active:0,showMatches:false}});
  element('ask-out').hidden=false; element('intel-search-input').value='describe me in one word?';
  context.paintIntelligenceSearchResults();
  assert.match(element('intel-search-results').innerHTML,/Show 1 keyword match<\/button><br>They only share words with your question; the answer is above\./);
  context.showKeywordMatches();
  assert.match(element('intel-search-results').innerHTML,/Charlie Munger and Inversion Thinking/);
  context.intelligenceSearchState.showMatches=false; element('intel-search-input').value='munger inversion';
  context.paintIntelligenceSearchResults();
  assert.match(element('intel-search-results').innerHTML,/Charlie Munger/,'keywords, not a question: shown as usual');
  assert.match(html,/intelligenceSearchState\.active = 0;\n  intelligenceSearchState\.showMatches = false;/,'a new search folds them again');
});
test('Search: a key typed on the tick box or a button goes into the box, and ticking the web hands focus back',()=>{
  const {context,element}=environment(['intelligenceSearchTypeAhead','focusSearchInput'],{runIntelligenceSearch:q=>{context.searched=q;}});
  const input=element('intel-search-input'); let focused=0; input.focus=()=>{focused++;}; input.value='QB';
  const press=(key,target,mods={})=>{const e={key,target,preventDefault(){this.prevented=true;},...mods};context.intelligenceSearchTypeAhead(e);return e;};
  const box={tagName:'INPUT',type:'checkbox'}, button={tagName:'BUTTON'}, select={tagName:'SELECT'};
  assert.equal(press('E',box).prevented,true); assert.equal(input.value,'QBE'); assert.equal(context.searched,'QBE'); assert.equal(focused,1);
  press('?',button); assert.equal(input.value,'QBE?');
  [press(' ',box),press('Enter',button),press('a',select),press('k',button,{ctrlKey:true}),press('x',input)].forEach(e=>assert.equal(e.prevented,undefined,'Space, Enter, the Earlier list, shortcuts and the box itself are left alone'));
  assert.equal(input.value,'QBE?');
  assert.ok(html.includes('<input type="checkbox" id="ask-web" onchange="paintAskCost(); focusSearchInput()">'));
  assert.ok(html.includes('aria-labelledby="intel-search-label" onkeydown="intelligenceSearchTypeAhead(event)"'));
});
// About you: the one profile every AI feature reads, and what it has picked up.
const ABOUT_FNS=['aboutReadHtml','aboutBadge','aboutFieldsHtml','aboutValues','paintAboutProfile','aboutEdited','saveAboutProfile','resetAboutProfile','undoAboutProfile','aboutItem','aboutDate','aboutLearnedHtml','aboutWeightText'];
function aboutEnvironment(extra={}){
  const env=environment(ABOUT_FNS,{esc:escHtml,_firebaseUid:'bob',confirm:()=>true,...extra});
  vm.runInContext(readFileSync(new URL('../lib/briefing-prompt-core.js',import.meta.url),'utf8'),env.context);
  vm.runInContext(html.match(/var _aboutProfile = [^\n]*;/)[0],env.context);
  return env;
}
test('About you: the five boxes start from the profile the AI used, and a save keeps his words, tidied',async()=>{
  let saved=null;
  const {context,element}=aboutEnvironment({fbSaveProfile:async p=>{saved=p;}});
  const core=context.BriefingPromptCore;
  context.paintAboutProfile(core.cleanProfile(null));
  const fields=element('about-fields').innerHTML;
  assert.equal((fields.match(/<textarea /g)||[]).length,5);
  assert.match(fields,/<span class="about-label" id="about-label-files">Your clients and files<\/span>/); assert.match(fields,/Most of his files are third-party property damage claims for QBE/);
  assert.match(fields,/maxlength="1200"/); assert.equal(element('about-state').textContent,'The starting profile');
  // Each part reads as text until Edit; the box is there, hidden, to be read on save.
  assert.equal((fields.match(/<div class="about-editor" id="about-editor-[a-zA-Z]+" hidden>/g)||[]).length,5);
  assert.equal((fields.match(/data-about-edit="/g)||[]).length,5);
  assert.match(fields,/<ol class="about-lines"><li>Most of his files are third-party/,'his files read as a ranked list, one per line');
  assert.equal((fields.match(/>Starting text</g)||[]).length,4); assert.match(fields,/id="about-badge-other">Optional</);
  assert.match(fields,/aria-labelledby="about-label-work" aria-describedby="about-hint-work"/);
  assert.equal(element('about-glance-profile').textContent,'The starting profile');
  // The boxes he edits (stand-ins for the textareas).
  const values={work:'I assess <BI> claims for Allianz.',files:'  Small-business BI  \n\n Some QBE pole strikes ',matters:'',lookFor:'storms',other:''};
  Object.keys(values).forEach(k=>{element('about-'+k).value=values[k];});
  const box=element('about-work'); box.getAttribute=n=>n==='data-about-field'?'work':n==='maxlength'?'300':null;
  context.aboutEdited(box);
  assert.equal(element('about-count-work').textContent,'33 / 300'); assert.equal(element('about-status').textContent,'Not saved yet.');
  assert.equal(element('about-read-work').innerHTML,'<p>I assess &lt;BI> claims for Allianz.</p>','the text view follows the box');
  assert.equal(element('about-badge-work').textContent,'Your words'); assert.equal(element('about-badge-work').className,'about-badge is-own');
  assert.equal(element('about-savebar').className,'about-savebar is-dirty'); assert.equal(element('about-glance-profile').textContent,'Changes not saved yet');
  await context.saveAboutProfile();
  assert.deepEqual({...saved},{work:'I assess <BI> claims for Allianz.',files:'Small-business BI\nSome QBE pole strikes',matters:'',lookFor:'storms',other:''});
  assert.match(element('about-status').textContent,/^Saved\. The next briefing, answer, dossier or brief uses it\./);
  assert.equal(element('about-state').textContent,'In your own words'); assert.equal(element('about-savebar').className,'about-savebar');
  assert.equal(element('about-glance-profile').textContent,'4 of 5 parts in your words');
  const after=element('about-fields').innerHTML;
  assert.match(after,/I assess &lt;BI> claims/,'escaped in the box');
  assert.match(after,/id="about-badge-matters">Left out</); assert.match(after,/Empty: left out of every prompt\./);
  context.resetAboutProfile();
  assert.match(element('about-fields').innerHTML,/Most of his files are third-party/); assert.match(element('about-status').textContent,/Tap Save profile to use it/);
  assert.equal(element('about-savebar').className,'about-savebar is-dirty','putting the start back is a change to save');
  context.undoAboutProfile();
  assert.match(element('about-fields').innerHTML,/I assess &lt;BI> claims/,'Undo goes back to what is saved'); assert.equal(element('about-status').textContent,'');
  assert.equal(element('about-savebar').className,'about-savebar');
});
test('About you: what it has picked up says what each thing steers, and never guesses',()=>{
  const {context}=aboutEnvironment();
  const out=context.aboutLearnedHtml({votes:{up:[{headline:'Trucking <operator> back',section:'interruptions',vote:1}],down:[]},
    calls:[{asset:'ETH',action:'took',createdDate:'2026-07-21',conviction:4,reason:''}],setups:[{symbol:'ETH',status:'forming'}],
    accounts:24,ownAccounts:true,goals:[],weights:context.aboutWeightText({sourceWeights:{Sports:0.5,Markets:0.5,Radar:1},quietSources:[]}),used:[{label:'Evidence',count:44}]});
  assert.match(out,/<strong>Your story votes<\/strong><span class="about-item-when">last 30 days<\/span>/);
  assert.match(out,/<div class="about-steers">Steers: the briefing<\/div>/);
  assert.match(out,/<p class="about-tally"><span class="is-up">▲ 1 more like this<\/span><span class="is-down">▼ 0 less like this<\/span><\/p>/);
  assert.match(out,/<span class="about-sr">More like this: <\/span>Trucking &lt;operator> back<span class="about-vote-sec">interruptions<\/span><\/span><button type="button" class="about-link-btn" data-about-vote="0">Take back<\/button>/);
  assert.match(out,/<b>ETH<\/b>took · 21 July 2026 · conviction 4\/5<br><span class="about-quiet">No reason recorded<\/span>/);
  assert.match(out,/<span class="about-chip is-forming">ETH <small>forming<\/small><\/span>/);
  assert.match(out,/<p class="about-big">24<small>accounts<\/small><\/p><p class="about-quiet">Your own list\.<\/p>/);
  assert.match(out,/None set\./); assert.match(out,/<span class="about-chip">Markets: Low<\/span><span class="about-chip">Sports: Low<\/span><\/div><p[^>]*>Everything else is Normal\./);
  assert.match(out,/Steers: nothing yet/); assert.match(out,/<li><span>Evidence<\/span><span class="about-bar-track" aria-hidden="true"><span style="width:100%"><\/span><\/span><b>44<\/b><\/li>/);
  assert.match(out,/Nothing is added without you\./);
  assert.equal((out.match(/<div class="about-item( is-wide)?">/g)||[]).length,7); assert.equal((out.match(/class="about-item is-wide"/g)||[]).length,1);
  // The page and its tab are the owner's, like the AI features it describes.
  ['<button class="ntab owner-only" data-page="about"','<button class="mob-tab owner-only" id="mob-about"','<section class="command-panel about-panel owner-only" id="about-profile"']
    .forEach(s=>assert.ok(html.includes(s),s));
  assert.match(html,/if \(v && window\.voteBriefingStory\) window\.voteBriefingStory\(\{headline: v\.headline, source: v\.source, section: v\.section, url: v\.url\}, v\.vote\);/,'Take back votes the same way again, which takes it back');
});
// Your calendars (functions/calendar.js), on About you.
const CAL_FNS=['calendarLinkFor','calendarLinkLabel','calendarLinksHtml','meetingTime','calendarComingMeetings','calendarComingHtml','paintCalendar','calendarLinksToSave','saveCalendarLinks'];
function calendarEnvironment(extra={}){
  const env=environment(CAL_FNS,{esc:escHtml,_firebaseUid:'bob',URL,...extra});
  vm.runInContext(html.match(/var CALENDAR_SERVICES = \[[\s\S]*?\n\];/)[0],env.context);
  vm.runInContext(html.match(/var _calendarLinks = [^\n]*;/)[0],env.context);
  return env;
}
const GOOGLE_LINK='https://calendar.google.com/calendar/ical/bob%40gmail.com/private-0123456789abcdef/basic.ics';
test('calendars: each box takes only its own service’s https link, and a saved link is never shown in full',()=>{
  const {context,element}=calendarEnvironment();
  const [google,outlook]=vm.runInContext('CALENDAR_SERVICES',context);
  assert.equal(context.calendarLinkFor(google,'  '+GOOGLE_LINK+' '),GOOGLE_LINK);
  assert.equal(context.calendarLinkFor(google,'https://outlook.office365.com/owa/calendar/a/b/calendar.ics'),'','an Outlook link in the Google box');
  assert.equal(context.calendarLinkFor(outlook,'https://outlook.office365.com/owa/calendar/a/b/calendar.ics').length>0,true);
  ['http://calendar.google.com/x.ics','https://calendar.google.com.evil.io/x.ics','not a link'].forEach(v=>assert.equal(context.calendarLinkFor(google,v),'',v));
  vm.runInContext('_calendarLinks=[{service:"Google",url:'+JSON.stringify(GOOGLE_LINK)+'}];',context);
  context.paintCalendar();
  const shown=element('calendar-links').innerHTML;
  assert.match(shown,/Saved: bob@gmail\.com/,'which calendar it is'); assert.ok(!shown.includes('private-0123456789abcdef'),'the secret part is never shown');
  assert.equal(context.calendarLinkLabel({url:'https://outlook.office365.com/owa/calendar/abc@x.com/0f1e2d3c4b5a/calendar.ics'}),'calendar …4b5a');
  assert.match(shown,/data-calendar-remove="Google"/); assert.match(shown,/aria-label="Outlook \/ Microsoft 365 link"/);
  // A saved calendar is a status row, its paste box hidden until Replace; one not connected shows its box.
  assert.match(shown,/<div class="calendar-row is-saved">/); assert.match(shown,/<div class="calendar-row is-off">/);
  assert.match(shown,/<div class="calendar-row-input" hidden><input type="url" id="calendar-Google"/);
  assert.match(shown,/<div class="calendar-row-input"><input type="url" id="calendar-Outlook"/);
  assert.match(shown,/data-calendar-replace="Google">Replace</);
  vm.runInContext('_calendarReplacing={Google:true};',context); context.paintCalendar();
  assert.match(element('calendar-links').innerHTML,/<div class="calendar-row-input"><input type="url" id="calendar-Google"[^>]*placeholder="Paste the new link to replace it" aria-label="New Google Calendar link">/);
  assert.match(element('calendar-links').innerHTML,/data-calendar-replace="Google">Cancel</);
  vm.runInContext('_calendarReplacing={};_calendarRemoved={Google:true};',context); context.paintCalendar();
  assert.match(element('calendar-links').innerHTML,/<div class="calendar-row is-removed">[\s\S]*Removed when you tap Save and check now\.[\s\S]*data-calendar-keep="Google">Keep it</);
  assert.equal(element('about-glance-calendar').textContent,'Google · no meetings ahead');
});
test('calendars: a paste replaces, a saved link stays, a removed one goes, and a bad paste is named',()=>{
  const {context,element}=calendarEnvironment();
  vm.runInContext('_calendarLinks=[{service:"Google",url:'+JSON.stringify(GOOGLE_LINK)+'}];',context);
  element('calendar-Google').value=''; element('calendar-Outlook').value='https://outlook.office365.com/owa/calendar/a/b/calendar.ics';
  assert.deepEqual(JSON.parse(JSON.stringify(context.calendarLinksToSave())),{links:[{service:'Google',url:GOOGLE_LINK},{service:'Outlook',url:'https://outlook.office365.com/owa/calendar/a/b/calendar.ics'}],bad:[]});
  vm.runInContext('_calendarRemoved={Google:true};',context);
  assert.deepEqual(JSON.parse(JSON.stringify(context.calendarLinksToSave().links.map(l=>l.service))),['Outlook']);
  element('calendar-Outlook').value='https://evil.example.com/cal.ics';
  assert.deepEqual(JSON.parse(JSON.stringify(context.calendarLinksToSave().bad)),['Outlook / Microsoft 365']);
});
test('calendars: saving reads them at once and shows what it found, without the links',async()=>{
  let saved=null;
  const record={checkedAt:'2026-10-01T10:00:00Z',items:[{id:'m1',title:'Suncorp weekly catch-up',start:'2026-10-02T00:00:00Z',accounts:['Suncorp'],calendar:'Outlook'}],
    sources:[{service:'Google',ok:true,events:23,matched:0},{service:'Outlook',ok:false,error:'the calendar answered HTTP 404 (was the link reset?)'}]};
  const {context,element}=calendarEnvironment({fbSaveCalendar:async l=>{saved=l;},fbCheckCalendarNow:async()=>record});
  element('calendar-Google').value=GOOGLE_LINK; element('calendar-Outlook').value='';
  await context.saveCalendarLinks();
  assert.deepEqual(JSON.parse(JSON.stringify(saved)),[{service:'Google',url:GOOGLE_LINK}]);
  assert.equal(element('calendar-status').textContent,'Saved and read.');
  const coming=element('calendar-coming').innerHTML;
  assert.match(coming,/<span class="calendar-title">Suncorp weekly catch-up<\/span><span class="calendar-meta"><span class="about-chip is-account">Suncorp<\/span><span>Outlook<\/span><span>No brief yet<\/span><\/span><\/span><button type="button" class="tool-chip" data-meeting-open="0">Build brief<\/button>/);
  assert.match(coming,/Coming up · next 36 hours<\/span><span class="calendar-checked">Checked /);
  // What each read found sits on that calendar's row; a calendar not connected shows no stale read.
  const rows=element('calendar-links').innerHTML;
  assert.match(rows,/<div class="calendar-row is-ok">[\s\S]*<span class="calendar-read">23 events in the next 36 hours, 0 naming your accounts<\/span>/);
  assert.ok(!rows.includes('could not read') && !rows.includes('Could not read'),'Outlook is not connected, so its old error is not shown');
  assert.equal(element('about-glance-calendar').textContent,'Google · 1 meeting ahead');
  vm.runInContext('_calendarLinks=[{service:"Google",url:'+JSON.stringify(GOOGLE_LINK)+'},{service:"Outlook",url:"https://outlook.office365.com/owa/calendar/a/b/calendar.ics"}];_meetings.items[0].briefId="brief-1";',context);
  context.paintCalendar();
  assert.match(element('calendar-links').innerHTML,/<div class="calendar-row is-error">[\s\S]*<span class="calendar-read is-error">Could not read: the calendar answered HTTP 404 \(was the link reset\?\)<\/span>/);
  assert.match(element('calendar-coming').innerHTML,/<span class="is-ready">Brief ready<\/span><\/span><\/span><button type="button" class="tool-chip" data-meeting-open="0">Open brief<\/button>/);
  assert.equal(element('about-glance-calendar').textContent,'Google + Outlook · 1 meeting ahead');
  element('calendar-Google').value='https://example.com/x.ics';
  await context.saveCalendarLinks();
  assert.match(element('calendar-status').textContent,/That is not a Google Calendar calendar link/);
  // The page and its section are the owner's.
  assert.ok(html.includes('<section class="command-panel about-panel owner-only" id="about-calendar"'));
});
test('calendars: every meeting in the next 36 hours is listed; only account meetings get a brief button',async()=>{
  const at=(h)=>new Date(Date.now()+h*3600000).toISOString();
  const qbe={id:'mq',title:'QBE catch-up',start:at(20),end:at(21),accounts:['QBE'],calendar:'Outlook'};
  const record={checkedAt:at(-1),items:[qbe],events:[
    {id:'mt',title:'Team Catch Up',start:at(3),end:at(3.5),calendar:'Outlook',recurring:true},qbe,
    {id:'mo',title:'Ended earlier',start:at(-3),end:at(-2),calendar:'Outlook'},{id:'mf',title:'Next week',start:at(80),end:at(81),calendar:'Outlook'}],
    sources:[{service:'Outlook',ok:true,events:2,matched:1,allDay:0,listed:26}]};
  const {context,element}=calendarEnvironment({fbSaveCalendar:async()=>{},fbCheckCalendarNow:async()=>record});
  vm.runInContext('_calendarLinks=[{service:"Outlook",url:"https://outlook.office365.com/owa/calendar/a/b/calendar.ics"}];',context);
  element('calendar-Google').value='';element('calendar-Outlook').value='';
  await context.saveCalendarLinks();
  const coming=element('calendar-coming').innerHTML;
  assert.deepEqual([...coming.matchAll(/<span class="calendar-title">([^<]+)<\/span>/g)].map(m=>m[1]),['Team Catch Up','QBE catch-up'],'soonest first; ended and later ones left out; the account meeting once');
  assert.match(coming,/<span class="calendar-title">Team Catch Up<\/span><span class="calendar-meta"><span>Outlook<\/span><\/span><\/span><\/li>/,'no brief state or button');
  assert.match(coming,/<span class="about-chip is-account">QBE<\/span><span>Outlook<\/span><span>No brief yet<\/span><\/span><\/span><button type="button" class="tool-chip" data-meeting-open="0">Build brief<\/button>/);
  assert.match(element('calendar-links').innerHTML,/<span class="calendar-read">26 meetings and 0 all-day entries \(leave, holidays\) in the next 90 days; 2 in the next 36 hours, 1 naming your accounts<\/span>/);
  assert.equal(element('about-glance-calendar').textContent,'Outlook · 2 meetings ahead');
  vm.runInContext('_meetings={checkedAt:'+JSON.stringify(at(-1))+',items:[],events:[]};',context);context.paintCalendar();
  assert.match(element('calendar-coming').innerHTML,/<p class="calendar-none">No meetings in the next 36 hours\.<\/p>/);
});
test('a meeting in the Morning 5 opens its brief, or Build brief with the meeting filled in',async()=>{
  const calls=[];
  const {context,element}=environment(['openMeetingFromCommand'],{openEvidencePageResult:async item=>calls.push('open:'+item.source+':'+item.ref),switchPage:page=>calls.push('page:'+page)});
  context.document.querySelector=()=>null;
  element('meeting-panel').scrollIntoView=()=>calls.push('scroll'); element('meeting-topic').focus=()=>calls.push('focus');
  await context.openMeetingFromCommand({source:'Meetings',title:'Tomorrow 08:00 · Suncorp weekly catch-up',target:'mabc'});
  assert.deepEqual(calls,['open:Meeting:mabc'],'a ready brief opens');
  calls.length=0;
  await context.openMeetingFromCommand({source:'Meetings',title:'Today 19:30 · QBE file review',target:''});
  assert.deepEqual(calls,['page:evidence','scroll','focus']);
  assert.equal(element('meeting-topic').value,'QBE file review','the meeting, without its time');
  assert.match(element('meeting-status').textContent,/No brief yet for this meeting\. Tap Build brief/);
  // Wired: the Morning 5 opener sends meetings here, and a member's Command reads no meetings quietly.
  assert.ok(readFileSync(new URL('../lib/ui-shell.js',import.meta.url),'utf8').includes("if (item.source === 'Meetings' && root.openMeetingFromCommand) { await root.openMeetingFromCommand(item); return; }"));
  assert.ok(html.includes("read(window.daybookMember || !window.fbLoadMeetings ? function() { return null; } : function() { return window.fbLoadMeetings(window._firebaseUid); })"));
  assert.ok(html.includes("var commandSources = ['Briefing','News','Numbers','Radar','Markets','Decisions','Sports','Meetings'];"));
});
test('feed health: a member sees no Briefing pill, since their account has no briefings',()=>{
  const specStart=html.indexOf('var FEED_SPEC = [');
  const {context,element}=environment(['feedAge','feedAgeText','briefingHealthRec','feedStatus','renderFeedHealth'],{esc:v=>String(v ?? ''),_briefingHistory:[]});
  vm.runInContext(html.slice(specStart,html.indexOf('\n];',specStart)+3),context);
  const health={feeds:{radar:{lastOkAt:new Date().toISOString(),status:'ok'}}};
  context.renderFeedHealth(health);
  assert.match(element('feed-health').innerHTML,/Briefing <span/); assert.match(element('feed-health').innerHTML,/Briefing has no run recorded yet/);
  context.daybookMember=true; context.renderFeedHealth(health);
  assert.doesNotMatch(element('feed-health').innerHTML,/Briefing/); assert.match(element('feed-health').innerHTML,/Radar <span/);
});
// 16 Sep - 6 Oct 2026: one Sports pill stayed green while every NBA refresh failed.
test('feed health: each sports lane has its own pill, and a lane that kept old data says why',()=>{
  const specStart=html.indexOf('var FEED_SPEC = [');
  const {context,element}=environment(['feedAge','feedAgeText','briefingHealthRec','feedStatus','renderFeedHealth'],{esc:v=>String(v ?? ''),_briefingHistory:[]});
  vm.runInContext(html.slice(specStart,html.indexOf('\n];',specStart)+3),context);
  const now=new Date().toISOString(), old=new Date(Date.now()-21*86400000).toISOString();
  context.renderFeedHealth({feeds:{sports:{status:'ok',lastOkAt:now},
    'sports-nba':{status:'failed',lastOkAt:old,stage:'fetch (kept last good data)',message:'ESPN NBA 400: Failed to get events endpoint.'},
    'sports-pba':{status:'ok',lastOkAt:now},'sports-tennis':{status:'ok',lastOkAt:now}}});
  const out=element('feed-health').innerHTML;
  assert.match(out,/feed-pill bad[^>]*><span class="feed-dot"><\/span>NBA <span class="feed-age">21d/);
  assert.doesNotMatch(out,/>PBA </,'retired PBA health records are ignored'); assert.match(out,/>Tennis </);
  assert.doesNotMatch(out,/>Sports </,'the umbrella record has no pill');
  assert.match(out,/NBA last run failed at fetch \(kept last good data\) \(ESPN NBA 400: Failed to get events endpoint\.\); last good data 21d old\./);
});
// 18-19 Oct 2026: the PSE pill went red every Sunday because the board runs Monday to Friday.
test('feed health: Radar and PSE pills count only their run days, other feeds count every day',()=>{
  const NOW=Date.parse('2026-10-19T16:30:00Z'); // Tue 00:30 PHT
  class FixedDate extends Date { constructor(...a){ super(...(a.length?a:[NOW])); } static now(){ return NOW; } }
  const specStart=html.indexOf('var FEED_SPEC = [');
  const {context,element}=environment(['feedAge','feedAgeText','briefingHealthRec','feedStatus','renderFeedHealth'],{esc:v=>String(v ?? ''),_briefingHistory:[],Date:FixedDate,Intl});
  vm.runInContext(readFileSync(new URL('../lib/command-center-core.js',import.meta.url),'utf8'),context);
  vm.runInContext(html.slice(specStart,html.indexOf('\n];',specStart)+3),context);
  context.renderFeedHealth({feeds:{ph:{status:'ok',lastOkAt:'2026-10-16T13:30:00Z'},miro:{status:'ok',lastOkAt:'2026-10-16T13:30:00Z'},
    radar:{status:'ok',lastOkAt:'2026-10-16T00:30:00Z'}}});
  const out=element('feed-health').innerHTML;
  assert.match(out,/feed-pill is-ok"[^>]*><span class="feed-dot"><\/span>PSE <span class="feed-age">3d/,'Friday night to Monday night is not stale');
  assert.match(out,/feed-pill bad[^>]*><span class="feed-dot"><\/span>Markets </,'a daily feed still counts the weekend');
  assert.match(out,/feed-pill warn[^>]*><span class="feed-dot"><\/span>Radar </,'a missing Monday radar is still flagged');
  assert.match(out,/Radar has not refreshed in 4d; expects 06:00 \+ 08:30 catch-up, Mon, Wed and Fri\./);
  assert.doesNotMatch(out,/PSE has not refreshed/);
  // From 28 Nov 2026 Radar runs Mon, Wed and Fri: Monday's run is current all Tuesday.
  context.renderFeedHealth({feeds:{radar:{status:'ok',lastOkAt:'2026-10-19T00:30:00Z'}}});
  assert.match(element('feed-health').innerHTML,/feed-pill is-ok"[^>]*><span class="feed-dot"><\/span>Radar /,'Tuesday: Monday\'s Radar is not stale');
});
test('the Radar heading names the run it shows, since Radar runs Mon, Wed and Fri',()=>{
  const {context}=environment(['radarRunLabel'],{Intl});
  assert.equal(context.radarRunLabel('2026-11-30T04:01:56.536Z'),' · Mon 30 Nov’s run · runs Mon, Wed and Fri');
  assert.equal(context.radarRunLabel(''),' · runs Mon, Wed and Fri');
});

const NUMBERS=['groundingShortName','groundingDay','groundingPeriod','groundingStatus','groundingLongDay','groundingCitation','groundingNumbersHtml'];
const escHtml=v=>String(v ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;');
// Copy for report, on figures from the real 29 Nov 2026 release (000030).
test('a figure copies as one report line: period, publisher, date, link, in hyphens only',()=>{
  const {context}=environment(NUMBERS,{esc:escHtml});
  const cite=context.groundingCitation;
  const checks={sourceLinked:true,factVerified:true,crossChecked:false};
  const cpi={seriesId:'abs_cpi_all_groups_annual_change',kind:'index',title:'CPI, all groups, annual change (Australia)',display:'4.9%',observationKey:'2026-10',publishedAt:'2026-11-25',publisher:'Australian Bureau of Statistics',url:'https://www.abs.gov.au/statistics/economy/price-indexes-and-inflation/consumer-price-index-australia/oct-2026',checks};
  assert.equal(cite(cpi),'CPI, all groups, annual change (Australia): 4.9% for October 2026 (Australian Bureau of Statistics, published 25 November 2026). Source: https://www.abs.gov.au/statistics/economy/price-indexes-and-inflation/consumer-price-index-australia/oct-2026');
  assert.equal(cite({title:'Wage Price Index, all industries, annual change (Australia)',display:'3.5%',observationKey:'2026-Q3',publishedAt:'2026-11-18',publisher:'Australian Bureau of Statistics',classification:'Total hourly rates of pay excluding bonuses; private and public sectors; all industries; seasonally adjusted',url:'https://www.abs.gov.au/x'}),
    'Wage Price Index, all industries, annual change (Australia): 3.5% for the September quarter 2026 (Australian Bureau of Statistics, published 18 November 2026). Classification: Total hourly rates of pay excluding bonuses; private and public sectors; all industries; seasonally adjusted. Source: https://www.abs.gov.au/x',
    'a basis the title does not give (seasonally adjusted) is kept');
  assert.equal(cite({title:'RBA cash rate target',display:'4.85% p.a.',observationKey:'2026-11-04',effectiveFrom:'2026-11-04',effectiveTo:null,publishedAt:'2026-11-03',publisher:'Reserve Bank of Australia',url:'https://www.rba.gov.au/media-releases/2026/mr-26-30.html'}),
    'RBA cash rate target: 4.85% p.a., effective 4 November 2026 (Reserve Bank of Australia, published 3 November 2026). Source: https://www.rba.gov.au/media-releases/2026/mr-26-30.html');
  assert.equal(cite({title:'Diesel terminal gate price, Sydney (AIP average of four wholesalers, incl GST)',display:'244.5 c/L',observationKey:'2026-11-20',publishedAt:'2026-11-20',publisher:'Australian Institute of Petroleum',classification:'Diesel, terminal gate, Sydney; the day’s average of four wholesalers; incl GST',url:'https://aip.com.au/pricing/terminal-gate-prices/'}),
    'Diesel terminal gate price, Sydney (AIP average of four wholesalers, incl GST): 244.5 c/L on 20 November 2026 (Australian Institute of Petroleum, published 20 November 2026). Source: https://aip.com.au/pricing/terminal-gate-prices/',
    'a classification that repeats the title is left out');
  assert.equal(cite({title:'NSW storage of towed light vehicles: maximum charge per 24 hours (ex GST)',display:'$18.00–$34.00/day',observationKey:'2026-07-01',effectiveFrom:'2026-07-01',effectiveTo:'2027-06-30',publishedAt:'2026-07-01',publisher:'NSW Fair Trading',
    classification:'Light motor vehicle (not a motorcycle), storage within an authorised holding yard, for each 24 hours or part of 24 hours',url:'https://www.nsw.gov.au/tow'}),
    'NSW storage of towed light vehicles: maximum charge per 24 hours (ex GST) - $18.00-$34.00/day, effective 1 July 2026 to 30 June 2027 (NSW Fair Trading, published 1 July 2026). Classification: Light motor vehicle (not a motorcycle), storage within an authorised holding yard, for each 24 hours or part of 24 hours. Source: https://www.nsw.gov.au/tow',
    'hyphens only, and no second colon');
  assert.equal(cite({title:'VIC accident towing base fee (first 8 km, under 4 t GVM, controlled areas), incl GST',display:'$289.60 each',observationKey:'2026-07-01',effectiveFrom:'2026-07-01',effectiveTo:'2027-06-30',publishedAt:'2026-05-22',publisher:'Victoria Government Gazette (Secretary, Department of Transport and Planning)',url:'https://www.gazette.vic.gov.au/g.pdf'}).split(' Source:')[0],
    'VIC accident towing base fee (first 8 km, under 4 t GVM, controlled areas), incl GST: $289.60 each, effective 1 July 2026 to 30 June 2027 (Victoria Government Gazette, Secretary, Department of Transport and Planning, published 22 May 2026).',
    'no brackets inside the brackets');
  assert.equal(cite({title:'Building and Construction award, CW/ECW 2 (civil, weekly hire), ordinary hourly rate',display:'$29.01/hour',observationKey:'2025-07-01',effectiveFrom:'2025-07-01',effectiveTo:'2026-06-30',publishedAt:'2025-07-17',publisher:'Fair Work Ombudsman',
    classification:'Level 2 (CW/ECW 2); Weekly hire - full-time and part-time - Civil construction',url:'https://web.archive.org/web/20251123050747id_/https://calculate.fairwork.gov.au/Download/AwardSummary?awardCode=ma000020&effectiveDate=&fileType=pdf&krn='}),
    'Building and Construction award, CW/ECW 2 (civil, weekly hire), ordinary hourly rate: $29.01/hour, effective 1 July 2025 to 30 June 2026 (Fair Work Ombudsman, published 17 July 2025). Classification: Level 2 (CW/ECW 2); Weekly hire - full-time and part-time - Civil construction. Source: https://calculate.fairwork.gov.au/Download/AwardSummary?awardCode=ma000020&effectiveDate=&fileType=pdf&krn= (archived copy: https://web.archive.org/web/20251123050747/https://calculate.fairwork.gov.au/Download/AwardSummary?awardCode=ma000020&effectiveDate=&fileType=pdf&krn=)',
    'an archived source: the original address, then the archived copy as a reader would open it');
  assert.equal(cite({title:'T',display:'1%',observationKey:'2026-10',publisher:'P',url:'javascript:alert(1)'}),'T: 1% for October 2026 (P).','no published date, no unsafe link');
  // Each row, and each earlier period, has its own button carrying its line.
  const out=context.groundingNumbersHtml({schema:'daybook-grounding-mirror/1',sequence:30,facts:[cpi,{...cpi,observationKey:'2026-09',display:'4.3%',publishedAt:'2026-10-28',url:'https://www.abs.gov.au/sep'}],watch:[]});
  assert.match(out,/<button type="button" class="tool-chip gn-cite" data-cite="CPI, all groups, annual change \(Australia\): 4\.9% for October 2026 \(Australian Bureau of Statistics, published 25 November 2026\)\. Source: https:\/\/www\.abs\.gov\.au\/[^"]*" onclick="copyGroundingCitation\(this\)"[^>]*>Copy for report<\/button>/);
  assert.match(out,/Earlier: <b>4\.3%<\/b>[^\n]*data-cite="CPI, all groups, annual change \(Australia\): 4\.3% for September 2026 \(Australian Bureau of Statistics, published 28 October 2026\)\. Source: https:\/\/www\.abs\.gov\.au\/sep"[^>]*>Copy<\/button>/);
});
test('numbers escape source content and separate fact trust from watch states',()=>{
  const {context}=environment(NUMBERS,{esc:escHtml});
  assert.match(context.groundingNumbersHtml(null),/No release published/);
  const out=context.groundingNumbersHtml({schema:'daybook-grounding-mirror/1',sequence:2,facts:[
    {seriesId:'cpi',kind:'index',title:'<script>bad</script>',display:'3.1%',observationKey:'2026-08',publishedAt:'2026-09-01',url:'javascript:alert(1)',publisher:'Test',checks:{factVerified:true,sourceLinked:true,crossChecked:false}}
  ],watch:[{seriesId:'award',state:'awaiting_publication',detail:'Not yet',url:'https://example.org'}]});
  assert.ok(!out.includes('<script>'));
  assert.ok(!out.includes('javascript:'));
  assert.match(out,/Fact-verified/);
  assert.match(out,/Not cross-checked/);
  assert.match(out,/Watch state, not evidence/);
  assert.match(out,/<details class="gn-row" open><summary>.*Awaiting/, 'a series that needs attention opens by itself, with a chip');
});
test('numbers read as one row per series, grouped, with earlier periods inside the latest',()=>{
  const {context}=environment(NUMBERS,{esc:escHtml});
  const fact=(o)=>Object.assign({checks:{sourceLinked:true,factVerified:true,crossChecked:false},publisher:'Fair Work Ombudsman',url:'https://example.org'},o);
  const out=context.groundingNumbersHtml({schema:'daybook-grounding-mirror/1',sequence:9,updatedAt:'2026-09-29T02:00:00Z',facts:[
    fact({seriesId:'award',kind:'award_wage',title:'Building award, CW/ECW 2 (civil, weekly hire), ordinary hourly rate',display:'$30.39/hour',observationKey:'2026-07-01',publishedAt:'2026-07-02',effectiveFrom:'2026-07-01',effectiveTo:'2027-06-30'}),
    fact({seriesId:'rba',kind:'rate',title:'RBA cash rate target',display:'4.35% p.a.',observationKey:'2026-08-12',publishedAt:'2026-08-11',effectiveFrom:'2026-08-12',effectiveTo:null,publisher:'Reserve Bank of Australia'}),
    fact({seriesId:'award',kind:'award_wage',title:'Building award, CW/ECW 2 (civil, weekly hire), ordinary hourly rate',display:'$29.01/hour',observationKey:'2025-07-01',publishedAt:'2025-07-17',effectiveFrom:'2025-07-01',effectiveTo:'2026-06-30'}),
  ],watch:[
    {seriesId:'award',state:'published',detail:'Latest: $30.39/hour (2026-07-01), published 2026-07-02.'},
    {seriesId:'rba',state:'published',expectedBy:'2026-09-29',detail:'Latest: 4.35% p.a. (2026-08-12), published 2026-08-11. Next: a Monetary Policy Board decision, scheduled by the RBA for 2026-09-29.'},
    {seriesId:'sg',title:'Superannuation guarantee charge percentage (the Act)',state:'published',detail:'Reviewed 2026-09-28: compilation 78. More words.',url:'https://example.org/sg'},
  ]});
  assert.equal((out.match(/class="gn-row"/g)||[]).length,3,'the award is one row, not two');
  assert.deepEqual([...out.matchAll(/class="gn-group">([^<]*)</g)].map(m=>m[1]),['Economy','Wages','Reminders · reviewed by hand, not figures']);
  assert.match(out,/All up to date/);
  assert.match(out,/2 figures · 1 reminder/);
  assert.match(out,/<span class="gn-name">Building award, CW\/ECW 2<\/span><span class="gn-sub">FY2026-27 · Fair Work Ombudsman · 1 earlier period<\/span><\/span><span class="gn-value">\$30\.39\/hour</);
  assert.match(out,/Earlier: <b>\$29\.01\/hour<\/b> · FY2025-26 · published 17 Jul 2025/);
  assert.match(out,/from 12 Aug 2026 · Reserve Bank of Australia · next 29 Sep/);
  assert.match(out,/Next: a Monetary Policy Board decision/);
  assert.match(out,/<span class="gn-sub">Reviewed 2026-09-28: compilation 78\.<\/span>/);
  assert.ok(!/ open>/.test(out),'nothing opens by itself when all is well');
  // Periods read as words: a quarter, a month, a financial year, an open start.
  assert.equal(context.groundingPeriod({observationKey:'2026-Q2'}),'Jun qtr 2026');
  assert.equal(context.groundingPeriod({observationKey:'2026-Q4'}),'Dec qtr 2026');
  assert.equal(context.groundingPeriod({observationKey:'2026-07'}),'Jul 2026');
  assert.equal(context.groundingPeriod({effectiveFrom:'2025-07-01',effectiveTo:'2026-06-30'}),'FY2025-26');
  assert.equal(context.groundingPeriod({effectiveFrom:'2026-09-30',effectiveTo:null}),'from 30 Sep 2026');
  // A one-day price (diesel, H-8) reads as its date.
  assert.equal(context.groundingPeriod({observationKey:'2026-09-25',effectiveFrom:null,effectiveTo:null}),'25 Sep 2026');
});
test('diesel terminal gate prices sit together under Fuel, one row per capital',()=>{
  const {context}=environment(NUMBERS,{esc:escHtml});
  const city=(key,name,display)=>({seriesId:'aip_tgp_diesel_'+key,kind:'rate',unitCode:'aud_cents_per_litre',title:'Diesel terminal gate price, '+name+' (AIP average of four wholesalers, incl GST)',
    display,observationKey:'2026-09-25',publishedAt:'2026-09-25',effectiveFrom:null,effectiveTo:null,publisher:'Australian Institute of Petroleum',url:'https://aip.com.au/pricing/terminal-gate-prices/',
    checks:{sourceLinked:true,factVerified:true,crossChecked:false}});
  const out=context.groundingNumbersHtml({schema:'daybook-grounding-mirror/1',sequence:14,updatedAt:'2026-10-01T00:00:00Z',facts:[
    {seriesId:'rba',kind:'rate',unitCode:'pct_pa',title:'RBA cash rate target',display:'4.6% p.a.',observationKey:'2026-09-30',publishedAt:'2026-09-29',effectiveFrom:'2026-09-30',effectiveTo:null,publisher:'Reserve Bank of Australia',url:'https://example.org',checks:{sourceLinked:true,factVerified:true,crossChecked:true}},
    city('sydney','Sydney','271.5 c/L'),city('melbourne','Melbourne','269.5 c/L')],watch:[]});
  assert.deepEqual([...out.matchAll(/class="gn-group">([^<]*)</g)].map(m=>m[1]),['Economy','Fuel']);
  assert.match(out,/<span class="gn-name">Diesel terminal gate price, Sydney<\/span><span class="gn-sub">25 Sep 2026 · Australian Institute of Petroleum<\/span><\/span><span class="gn-value">271\.5 c\/L</);
});
// The Philippine figures arrive last in the release (they were added last).
test('every figure is marked AU or PH in front of its name, and a Philippine figure sits just after its Australian twin',()=>{
  const {context}=environment(NUMBERS,{esc:escHtml});
  const fact=(o)=>Object.assign({checks:{sourceLinked:true,factVerified:true,crossChecked:true},url:'https://example.org',jurisdiction:'AU'},o);
  const out=context.groundingNumbersHtml({schema:'daybook-grounding-mirror/1',sequence:34,facts:[
    fact({seriesId:'abs_cpi_all_groups_annual_change',kind:'index',basisCode:'annual_change',title:'CPI, all groups, annual change (Australia)',display:'4.9%',observationKey:'2026-10',publishedAt:'2026-11-25',publisher:'Australian Bureau of Statistics'}),
    fact({seriesId:'abs_wpi_total',kind:'index',basisCode:'annual_change',title:'Wage Price Index, all industries, annual change (Australia)',display:'3.5%',observationKey:'2026-Q3',publishedAt:'2026-11-18',publisher:'Australian Bureau of Statistics'}),
    fact({seriesId:'rba_cash_rate_target',kind:'rate',basisCode:'policy_rate_target',title:'RBA cash rate target',display:'4.85% p.a.',observationKey:'2026-11-04',publishedAt:'2026-11-03',effectiveFrom:'2026-11-04',effectiveTo:null,publisher:'Reserve Bank of Australia'}),
    fact({seriesId:'fwo_a',kind:'award_wage',basisCode:'statutory_rate',title:'Building award, CW/ECW 2 (civil, weekly hire), ordinary hourly rate',display:'$30.39/hour',observationKey:'2026-07-01',publishedAt:'2026-07-02',effectiveFrom:'2026-07-01',effectiveTo:'2027-06-30',publisher:'Fair Work Ombudsman'}),
    fact({seriesId:'fwo_b',jurisdiction:'NSW',kind:'award_wage',basisCode:'statutory_rate',title:'Clerks award, Level 2, ordinary hourly rate',display:'$27.10/hour',observationKey:'2026-07-01',publishedAt:'2026-07-02',effectiveFrom:'2026-07-01',effectiveTo:'2027-06-30',publisher:'Fair Work Ombudsman'}),
    fact({seriesId:'psa_cpi_headline_annual_change',kind:'index',basisCode:'annual_change',jurisdiction:'PH',title:'Philippine CPI, all items, annual change (headline inflation, 2018=100)',display:'7.4%',observationKey:'2026-11',publishedAt:'2026-12-04',publisher:'Bangko Sentral ng Pilipinas (source: Philippine Statistics Authority)'}),
    fact({seriesId:'bsp_target_rrp_rate',kind:'rate',basisCode:'policy_rate_target',jurisdiction:'PH',title:'BSP target RRP rate (policy rate)',display:'5.5% p.a.',observationKey:'2026-10-22',publishedAt:'2026-10-22',publisher:'Bangko Sentral ng Pilipinas'}),
    fact({seriesId:'rtwpb_ncr_minimum_wage_non_agriculture',kind:'award_wage',basisCode:'statutory_rate',jurisdiction:'PH',checks:{sourceLinked:true,factVerified:true,crossChecked:false},title:'NCR daily minimum wage, non-agriculture (Metro Manila)',display:'₱755.00/day',observationKey:'2026-09-26',publishedAt:'2026-09-11',effectiveFrom:'2026-09-26',effectiveTo:null,publisher:'National Wages and Productivity Commission (RTWPB-NCR)'}),
  ],watch:[]});
  const names=[...out.matchAll(/<span class="gn-name"><span class="gn-cc gn-cc-(au|ph)" title="(?:Australia|Philippines)">(AU|PH)<\/span>([^<]*)/g)].map(m=>m[2]+' '+m[3]);
  assert.deepEqual(names,['AU CPI, all groups, annual change','PH Philippine CPI, all items, annual change','AU Wage Price Index, all industries, annual change','AU RBA cash rate target','PH BSP target RRP rate',
    'AU Building award, CW/ECW 2','AU Clerks award, Level 2, ordinary hourly rate','PH NCR daily minimum wage, non-agriculture'],'each PH row follows its twin; the wage follows the last award; a state (NSW) reads as AU');
  assert.equal((out.match(/class="gn-cc gn-cc-ph"/g)||[]).length,3); assert.equal((out.match(/class="gn-cc gn-cc-au"/g)||[]).length,5);
  assert.match(out,/<span class="gn-name"><span class="gn-cc gn-cc-ph" title="Philippines">PH<\/span>BSP target RRP rate<\/span><span class="gn-sub">22 Oct 2026 · Bangko Sentral ng Pilipinas<\/span><\/span><span class="gn-value">5\.5% p\.a\.</);
  assert.match(out,/<span class="gn-sub">from 26 Sep 2026 · National Wages and Productivity Commission<\/span><\/span><span class="gn-value">₱755\.00\/day</);
  assert.match(out,/data-cite="Philippine CPI, all items, annual change \(headline inflation, 2018=100\): 7\.4% for November 2026 \(Bangko Sentral ng Pilipinas, source: Philippine Statistics Authority, published 4 December 2026\)\. Source: https:\/\/example\.org"/);
  // A PH figure with no Australian twin in its group keeps its own place.
  const alone=context.groundingNumbersHtml({schema:'daybook-grounding-mirror/1',sequence:34,facts:[fact({seriesId:'x',kind:'rate',jurisdiction:'PH',title:'Some PH rate',display:'1%',observationKey:'2026-11',publishedAt:'2026-12-01',publisher:'P'})],watch:[]});
  assert.match(alone,/>PH<\/span>Some PH rate</);
  // A figure with no jurisdiction (older test data) carries no mark.
  assert.match(context.groundingNumbersHtml({schema:'daybook-grounding-mirror/1',sequence:1,facts:[{seriesId:'y',kind:'rate',title:'Plain',display:'1%',observationKey:'2026-11',publisher:'P'}],watch:[]}),/<span class="gn-name">Plain<\/span>/);
});
test('aha actions preserve sources and invalidation when saved or scheduled',()=>{
  const data={date:'2026-09-26',aha:{title:'A useful connection',insight:'A provisional reading',chain:['First observation'],wrong_if:'The delay is temporary',links:['Source headline']}};
  let evidence, check, trial, decision;
  const {context,element}=environment(['ahaSnapshot','handleAhaAction'],{_currentData:data,DailyBoostCore:{dateKey:()=> '2026-09-26'},getAllStories:()=>[{story:{headline:'Other headline',source:'X',url:'https://example.com/other'}},{story:{headline:'Source headline',source:'Publisher',url:'https://example.com/source'}}],currentBriefingKey:()=> '2026-09-26',openEvidencePicker:item=>evidence=item,
    addDailyBoostCheck:item=>{check=item;return {ok:true,message:'Added to To check for Sat 3 Oct.'};},createDailyBoostExperiment:(...args)=>{trial=args;return {ok:true,message:'Saved'};},openDecisionFromInsight:value=>{decision=value;}});
  context.handleAhaAction('save');
  assert.equal(evidence.id,'briefing:2026-09-26:aha');
  assert.match(evidence.detail,/Wrong if: The delay is temporary/); assert.match(evidence.detail,/https:\/\/example.com\/source/);
  context.handleAhaAction('decision');
  assert.equal(decision.title,'A useful connection'); assert.equal(decision.source,'briefing');
  assert.equal(decision.invalidator,'The delay is temporary'); assert.match(decision.detail,/https:\/\/example.com\/source/);
  element('aha-review-date').value='2026-10-03'; context.handleAhaAction('confirm-check');
  // A dated check in To check, not the day's one experiment.
  assert.equal(trial,undefined);
  assert.equal(check.metric,'Check whether: The delay is temporary'); assert.equal(check.headline,'A useful connection');
  assert.equal(check.due,'2026-10-03'); assert.equal(check.url,'https://example.com/source','the link of a story the read is built on');
  assert.equal(check.source,'Today’s aha · 2026-09-26');
  assert.match(element('aha-action-status').textContent,/To check/);
  assert.equal(element('aha-review').hidden,true);
});
test('a dossier opens as a compact decision draft: the read, the BI angle, the first question',()=>{
  const {context}=environment(['dossierDecisionDetail']);
  const text=context.dossierDecisionDetail({summary:'A claim escalated.',bi_angle:'Loss of use.',client_questions:['Who owns the delay?','Q2','Q3'],background:['Long background that stays out'],story:{headline:'Strata storm claim'}});
  assert.equal(text,'A claim escalated.\nBI angle: Loss of use.\nFirst question: Who owns the delay?\nFull dossier: Go deeper on the story “Strata storm claim”.');
  assert.ok(!text.includes('Long background'));
});
test('a hand-typed ticker is still uppercased; an insight subject keeps its case',async()=>{
  const saved=[];
  const run=async(fields)=>{
    const {context}=environment(['saveDecisionForm'],{getDecisionField:id=>fields[id]||'',showToast:()=>{},fbSaveDecision:async entry=>{saved.push(entry);},decisionEditingId:null,decisionEditingSaved:null,decisionEditingCreatedDate:'',
      decisionEditingVerdict:fields.was||'',decisionEditingVerdictDate:fields.wasDate||'',
      manilaDateKey:()=> '2026-09-26',decisionNum:v=>v?Number(v):null,decisionLinkedSignal:null,decisionBeatFromForm:()=>null,closeDecisionForm:()=>{},decisionRefPrice:{},renderDecisions:()=>{}});
    await context.saveDecisionForm();
    return saved[saved.length-1];
  };
  assert.equal((await run({'decision-asset':'nvda','decision-source':'manual'})).asset,'NVDA');
  assert.equal((await run({'decision-asset':'brk.b','decision-source':'manual'})).asset,'BRK.B');
  assert.equal((await run({'decision-asset':'A claims documentation gap','decision-source':'manual'})).asset,'A claims documentation gap');
  assert.equal((await run({'decision-asset':'client question','decision-source':'briefing','decision-review-date':'2026-10-03'})).asset,'client question');
  assert.equal(saved[saved.length-1].reviewDate,'2026-10-03');
  assert.equal((await run({'decision-asset':'sol','decision-source':'radar'})).asset,'SOL');
  const kept=await run({'decision-asset':'x','decision-verdict':'held',was:'held',wasDate:'2026-09-20'});
  assert.equal(kept.verdictDate,'2026-09-20','an unchanged verdict keeps its day');
  assert.equal((await run({'decision-asset':'x','decision-verdict':'broke',was:'held',wasDate:'2026-09-20'})).verdictDate,'2026-09-26','a changed one is dated today');
  assert.equal((await run({'decision-asset':'x'})).verdictDate,'','no verdict, no date');
});
// Called it?: verdicts graded against the conviction each read was written with.
test('Called it? compares how reads held, band by conviction, and says what it shows',()=>{
  const names=['decisionIsInsight','calledItSummary','calledItHtml','esc'];
  const {context}=environment(names,{VERDICT_LABELS:{held:'held',broke:'broke',unclear:'unclear'}});
  const e=(conviction,verdict,extra)=>Object.assign({conviction,verdict,status:'open'},extra||{});
  const few=context.calledItSummary([e(5,'held'),e(4,'broke')],'2026-09-26');
  assert.match(few.read,/after five held-or-broke verdicts/);
  const overconfident=context.calledItSummary([e(5,'broke'),e(4,'broke'),e(5,'held'),e(4,'broke'),e(1,'held'),e(2,'held'),e(1,'held'),e(2,'broke'),e(3,'unclear',{source:'briefing'})],'2026-09-26');
  assert.equal(overconfident.bands.high.rate,25); assert.equal(overconfident.bands.low.rate,75);
  assert.match(overconfident.read,/Your confident reads held less often than your tentative ones \(25% against 75%\)/);
  assert.equal(overconfident.insights.unclear,1,'an insight decision counts as an insight');
  const earned=context.calledItSummary([e(5,'held'),e(4,'held'),e(5,'held'),e(1,'broke'),e(2,'broke'),e(1,'held')],'2026-09-26');
  assert.match(earned.read,/earning its keep: high-conviction reads held 100% of the time, tentative ones 33%/);
  const murky=context.calledItSummary([e(3,'held'),e(3,'broke'),e(3,'held'),e(3,'held'),e(3,'broke'),e(3,'unclear'),e(3,'unclear'),e(3,'unclear'),e(3,'unclear'),e(3,'unclear')],'2026-09-26');
  assert.match(murky.read,/Grade reads at both ends/); assert.match(murky.read,/Many verdicts are unclear/);
  const waiting=context.calledItSummary([{status:'open',reviewDate:'2026-09-25'},{status:'open',reviewDate:'2026-10-01'},{status:'closed',reviewDate:'2026-09-20'}],'2026-09-26');
  assert.equal(waiting.waiting,1);
  const html=context.calledItHtml(overconfident);
  assert.ok(html.includes('Very sure (4–5)') && html.includes('<b>25%</b>') && html.includes('Tentative (1–2)'));
  assert.equal(context.calledItHtml(context.calledItSummary([],'2026-09-26')),'','nothing graded or waiting, no panel');
});
test('a read due for review gets one-tap verdicts; an insight is settled by its verdict, a market call is not',async()=>{
  const saved=[]; let rendered=0;
  const decisions=[{id:'q1',asset:'A claims documentation gap',source:'briefing',status:'open',conviction:4,reviewDate:'2026-09-26',invalidator:'The record is produced',linkedSignal:{kind:'insight'}},
    {id:'c1',asset:'NVDA',source:'radar',action:'took',status:'open',conviction:3,reviewDate:'2026-09-20'}];
  const {context}=environment(['decisionIsInsight','decisionVerdictHtml','setDecisionVerdict','esc'],{VERDICT_LABELS:{held:'held',broke:'broke',unclear:'unclear'},decisionEntries:decisions,
    manilaDateKey:()=> '2026-09-26',decisionPill:(t,c)=>'<pill '+(c||'')+'>'+t+'</pill>',fbSaveDecision:async entry=>{saved.push(entry);},showToast:()=>{},decisionRefPrice:{},renderDecisions:()=>{rendered++;}});
  const due=context.decisionVerdictHtml(decisions[0]);
  assert.ok(due.includes('wrong if The record is produced') && due.includes("setDecisionVerdict('q1','held')") && due.includes('Check in a week'));
  assert.equal(context.decisionVerdictHtml({id:'x',status:'open',source:'radar',reviewDate:'2026-10-09'}),'','a market call not yet due has no buttons');
  assert.ok(context.decisionVerdictHtml({id:'x',status:'open',source:'radar',createdDate:'2026-09-20'}).includes('Check in a week'),'one nobody dated can be reviewed at any time');
  assert.equal(context.decisionVerdictHtml({id:'x',status:'open',source:'radar',createdDate:'2026-09-26'}),'','but not on the day it is logged');
  assert.equal(context.decisionVerdictHtml({id:'x',status:'closed',source:'radar',createdDate:'2026-09-20'}),'','nor once closed');
  assert.ok(context.decisionVerdictHtml({id:'x',verdict:'broke',verdictDate:'2026-09-24'}).includes('<pill rel-low>broke</pill>'));
  await context.setDecisionVerdict('q1','held');
  assert.equal(saved[0].verdict,'held'); assert.equal(saved[0].verdictDate,'2026-09-26');
  assert.equal(saved[0].status,'closed','a question opened from an insight is settled'); assert.equal(saved[0].closedDate,'2026-09-26');
  await context.setDecisionVerdict('c1','broke');
  assert.equal(saved[1].verdict,'broke'); assert.equal(saved[1].status,'open','the position stays open');
  await context.setDecisionVerdict('q1','later');
  assert.equal(saved[2].reviewDate,'2026-10-03'); assert.equal(saved[2].verdict,undefined);
  await context.setDecisionVerdict('q1','nonsense');
  assert.equal(saved.length,3); assert.equal(rendered,3);
});
// 20 Dec 2026: four calls logged from Radar since October were open, with no
// review date and so no verdict.
test('a call logged from Radar comes back for review in two weeks',async()=>{
  const saved=[],toasts=[]; let form=null;
  const {context}=environment(['radarDecisionSnapshot','radarDecisionDraft','quickLogDecisionFromRadar','openDecisionFormFromRadar'],{
    radarAsOf:'2026-12-18',radarRegimeState:null,radarTakerRank:()=>71,manilaDateKey:()=> '2026-12-20',findRadarSignal:symbol=>symbol==='AVGO'?{symbol,name:'Broadcom',status:'confirmed',score:71,close:400,stop:380,why:'Leads its group',invalidation:'Closes below 380'}:null,
    fbSaveDecision:async entry=>{saved.push(entry);},showToast:(text,kind)=>{toasts.push(kind+': '+text);},switchPage:()=>{},openDecisionForm:entry=>{form=entry;}});
  context.document.querySelector=()=>({});
  for(const action of ['watched','skipped','took']) await context.quickLogDecisionFromRadar('AVGO',action);
  assert.deepEqual(saved.map(e=>e.action+' '+e.createdDate+' '+e.reviewDate),['watched 2026-12-18 2027-01-03','skipped 2026-12-18 2027-01-03','took 2026-12-18 2027-01-03'],'two weeks from the tap, not from the scan');
  assert.match(toasts[0],/^ok: Watched logged for AVGO\. Back for review Sun 3 Jan/);
  context.openDecisionFormFromRadar('AVGO');
  assert.equal(form.reviewDate,'2027-01-03','the Note form starts with the same date, to change or clear');
  await context.quickLogDecisionFromRadar('NOPE','watched');
  assert.equal(saved.length,3);
});
test('an insight opens a reviewable decision form without saving it',()=>{
  let page, draft, saved=0, scrolled=0;
  const {context}=environment(['openDecisionFromInsight'],{document:{getElementById:()=>null,querySelector:()=>({})},switchPage:name=>{page=name;},openDecisionForm:value=>{draft=value;},manilaDateKey:()=> '2026-09-26',scrollTo:()=>{scrolled++;},fbSaveDecision:()=>{saved++;}});
  context.openDecisionFromInsight({title:'A claims documentation gap',source:'briefing',detail:'Two sources point to a missing record.',invalidator:'The record is produced',reviewDate:'2026-10-03',label:'Today’s aha',url:'https://example.com/source'});
  assert.equal(page,'decisions'); assert.equal(saved,0); assert.equal(scrolled,1);
  assert.equal(draft.asset,'A claims documentation gap'); assert.equal(draft.reviewDate,'2026-10-03');
  assert.equal(draft.invalidator,'The record is produced'); assert.equal(draft.linkedSignal.kind,'insight');
});
test('absent Command dependency produces a recovery action, not initial placeholders', () => {
  const {context,element}=environment(['renderCommandCenter']);
  context.renderCommandCenter();
  assert.match(element('command-five').innerHTML,/Reload app/);
  assert.match(element('command-queue').textContent,/source tabs remain available/);
});
// The phone header pins only its section row by sticking at minus the top row's
// height. That offset is plain CSS arithmetic, so it breaks silently if the
// padding, the row height or the row gap changes without it, or if the rule
// moves above the older phone rule that would then override it.
test('the phone header offset matches the top row it hides', () => {
  const block=html.indexOf('/* Phones: the brand and the controls share the top row');
  assert.ok(block>0,'phone header block');
  const rules=html.slice(block,html.indexOf('\n}',block));
  const sticky=/\.nav\{row-gap:([^;]+);top:calc\(-([^ ]+) - (\d+)px - ([^)]+)\)\}/.exec(rules);
  assert.ok(sticky,'the nav sticks at a calculated negative offset');
  const [,rowGap,pad,height,gap]=sticky;
  assert.equal(gap,rowGap,'the offset uses the row gap');
  assert.match(rules,new RegExp('\\.nav-brand\\{[^}]*height:'+height+'px'),'the brand row is the height the offset hides');
  assert.match(rules,new RegExp('\\.nav-right\\{[^}]*height:'+height+'px'),'and so are the controls');
  assert.match(rules,/\.nav-center\{flex-wrap:nowrap\}/,'the sections stay on one row');
  const older=/@media\(max-width:768px\)\{\.nav-center\{display:flex\}\.nav-brand\{font-size:13px\}\.nav\{padding:([^;}]+)\}/.exec(html);
  assert.ok(older,'the older phone rule');
  assert.equal(pad,older[1],'the offset uses the nav padding');
  assert.ok(block>older.index,'the block comes after the older phone rule, so it wins');
});
test('each Command item shows once, and marks itself where it is shown', () => {
  const day='2026-09-27', now='2026-09-27T01:00:00.000Z';
  const mk=(i,source)=>({id:'n-'+i,source,title:'Item '+i,detail:'Detail '+i,urgency:'act',confidence:'high',score:90-i,scoreBreakdown:['base'],kind:'signal'});
  const items=[mk(1,'Briefing'),mk(2,'News'),mk(3,'Radar'),mk(4,'Decisions'),mk(5,'Markets'),mk(6,'News'),mk(7,'Sports'),mk(8,'Radar')];
  const {context,element}=environment(['commandStateButtons','commandReviewItem','commandItemHtml','paintCommandCenter','renderCommandReview'],{
    esc:s=>String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'),
    manilaDateKey:()=>day,renderCommandControls:()=>{},commandFilter:'all',commandCenterInputs:null});
  vm.runInContext(readFileSync(new URL('../lib/command-review-core.js',import.meta.url),'utf8'),context);
  const core=context.CommandReviewCore;
  // Captured this morning: 1, 2, 3, 7 and 9. Item 7 has since dropped out of the
  // top five into the queue, and item 9 is gone from today's feeds.
  let review=core.captureDay({days:{}},{morningFive:[items[0],items[1],items[2],items[6],mk(9,'Radar')]},day,now).review;
  review=core.setItemState(review,day,items[0],'acted',now).review;
  review=core.setItemState(review,day,items[6],'reviewed',now).review;
  context.commandPreferences={review};
  context.commandCenterData={items,morningFive:items.slice(0,5),counts:{act:8,review:0,total:8,sources:5,hidden:0},generatedAt:now};
  element('command-review-today').querySelector=()=>null;
  context.paintCommandCenter();
  const five=element('command-five').innerHTML, queue=element('command-queue').innerHTML, rest=element('command-review-today').innerHTML;
  assert.equal(five.match(/command-five-item/g).length,5);
  assert.equal(five.match(/command-review-state /g).length,15,'every Morning 5 card carries Acted / Reviewed / Ignored');
  assert.match(five,/command-five-item handled/); assert.match(five,/aria-pressed="true"[^>]*>Acted/);
  ['Item 1<','Item 5<'].forEach(title=>assert.ok(!queue.includes(title),'the queue leaves out the Morning 5'));
  assert.equal(queue.match(/command-queue-item/g).length,3);
  assert.equal(element('command-queue-meta').textContent,'3 of 3 beyond the Morning 5');
  const seven=queue.slice(queue.indexOf('n-7'),queue.indexOf('n-8')), eight=queue.slice(queue.indexOf('n-8'));
  const oneTap=/command-item-btn[^"]*" onclick="event\.stopPropagation\(\);setCommandReviewState/;
  assert.match(seven,/aria-pressed="true"[^>]*>Reviewed/,'a marked queue item carries its state');
  assert.doesNotMatch(seven,oneTap,'and no separate one-tap button');
  assert.match(eight,oneTap,'an unmarked queue item keeps its one tap'); assert.doesNotMatch(eight,/command-review-state/);
  assert.ok(rest.includes('Item 9') && !rest.includes('Item 7<'),'the rest of today’s list is only what is not on screen');
  assert.match(rest,/was Morning 5 #5/); assert.match(rest,/2 of 5 handled · closing marks the rest ignored/);
  assert.equal(element('command-review-week-line').textContent,'0/1 days closed · 40% of Morning 5 handled');
});
test('missing verification metadata renders an explicit unknown state', () => {
  const {context,element}=environment(['renderGroundingLine']);
  context.renderGroundingLine({grounding:null},{parentNode:{}});
  assert.match(element('grounding-line').textContent,/source links unknown/i);
  assert.equal(element('grounding-line').className,'qa-line warn');
});
test('opening an archived briefing asks for a read-only render', () => {
  let options;
  const {context}=environment(['loadBriefing'],{_briefingHistory:[{key:'archive',data:{date:'test'}}],renderBriefing:value=>{options=value;},switchPage:()=>{}});
  context.document.querySelector=()=>null;
  context.loadBriefing('archive');
  assert.equal(options.readOnly,true);
});
test('search shows partial source coverage and retry can recover', async () => {
  const {context,element}=environment(['intelligenceSearchRead','loadIntelligenceSearchData','scoutSearchRecords'],{setTimeout,clearTimeout,intelligenceSearchState:{loading:false},runIntelligenceSearch:()=>{}});
  vm.runInContext(readFileSync(new URL('../lib/app-reliability.js',import.meta.url),'utf8'),context);
  vm.runInContext(readFileSync(new URL('../lib/intelligence-search-core.js',import.meta.url),'utf8'),context);
  ['SearchBriefings','Reports','Decisions','Miro','Sports','News'].forEach(name=>{context['fbLoad'+name]=async()=>[];});
  context.evidenceSetState={data:{sets:[]}}; context.loadEvidenceSets=async()=>{}; context.savedDossiers=async()=>({}); context.fbLoadGrounding=async()=>null;
  context.fbLoadRadar=async()=>{throw Error('Denied');};
  await context.loadIntelligenceSearchData();
  assert.match(element('intel-search-coverage').textContent,/Unavailable: Radar/);
  context.fbLoadRadar=async()=>null;
  await context.loadIntelligenceSearchData();
  assert.match(element('intel-search-coverage').textContent,/All sources loaded/);
});
test('a search response from a signed-out session cannot repopulate the index', async () => {
  let complete;
  const {context}=environment(['intelligenceSearchRead','loadIntelligenceSearchData','scoutSearchRecords'],{setTimeout,clearTimeout,intelligenceSearchState:{loading:false},runIntelligenceSearch:()=>{}});
  vm.runInContext(readFileSync(new URL('../lib/app-reliability.js',import.meta.url),'utf8'),context);
  context.IntelligenceSearchCore={buildIndex:()=>{throw Error('Must not build an old account index');}};
  context.fbLoadSearchBriefings=()=>new Promise(resolve=>{complete=resolve;});
  const pending=context.loadIntelligenceSearchData();
  await Promise.resolve();
  context.intelligenceSearchState={loading:false,index:[]};
  complete([]); await pending;
  assert.equal(context.intelligenceSearchState.index.length,0);
});
test('local history fallback never reads another account cache', () => {
  const saved=new Map();
  const {context}=environment(['briefingCacheKey'],{localStorage:{getItem:k=>saved.get(k) || null,setItem:(k,v)=>saved.set(k,v)},_firebaseUid:'account-a'});
  vm.runInContext(readFileSync(new URL('../lib/app-reliability.js',import.meta.url),'utf8'),context);
  for(const name of ['lsSaveBriefing','lsLoadHistory']) {
    const start=html.indexOf('window.'+name+' = function(');
    vm.runInContext(html.slice(start,html.indexOf('\n};',start)+3),context);
  }
  context.lsSaveBriefing('date',{private:'A'});
  context._firebaseUid='account-b'; context.lsLoadHistory();
  assert.equal(context._briefingHistory.length,0);
  context._firebaseUid='account-a'; context.lsLoadHistory();
  assert.equal(context._briefingHistory[0].data.private,'A');
  context._firebaseUid=null; context.lsSaveBriefing('other',{private:'No account'});
  assert.equal(saved.size,1);
});
test('secondary text palette meets 4.5:1 against each standard surface', () => {
  function luminance(hex) {
    const channels=hex.replace('#','').match(/../g).map(c=>parseInt(c,16)/255).map(c=>c<=0.04045?c/12.92:((c+0.055)/1.055)**2.4);
    return channels[0]*0.2126+channels[1]*0.7152+channels[2]*0.0722;
  }
  for(const selector of [':root','body.light']) {
    const block=html.slice(html.indexOf(selector+'{')).split('}')[0];
    const variable=name=>block.match(new RegExp('--'+name+':(#[0-9A-Fa-f]{6})'))[1];
    for(const text of ['txt2','txt3']) for(const background of ['bg','bg2','bg3','bg4']) {
      const values=[luminance(variable(text)),luminance(variable(background))].sort((a,b)=>b-a);
      assert.ok((values[0]+0.05)/(values[1]+0.05)>=4.5,selector+' '+text+' on '+background);
    }
  }
});
test('a card citation carries headline, source, the briefing date and a web link only', () => {
  const {context}=environment(['briefingCitation']);
  assert.equal(context.briefingCitation({headline:'Port strike halts Botany terminal',source:'Lloyd’s List',url:'https://lloydslist.com/port'},'Friday, September 25, 2026'),
    '“Port strike halts Botany terminal” — Lloyd’s List, 25 September 2026. https://lloydslist.com/port');
  assert.equal(context.briefingCitation({headline:' H ',source:'',url:'javascript:alert(1)'},'2026-09-05'),'“H” — 5 September 2026.');
  assert.equal(context.briefingCitation({headline:'H',source:'S'},'Friday, 25 September 2026'),'“H” — S, 25 September 2026.');
  assert.equal(context.briefingCitation({headline:'H',source:'S'},'Late edition'),'“H” — S, Late edition.');
  assert.equal(context.briefingCitation({headline:'H'},''),'“H”.');
});
// The copied prompt is the one an outside AI sees, so it has to carry Bob's
// story votes the same way the server generator does, and nothing when there are none.
test('the copied AI prompt carries the reader feedback from synced votes', () => {
  let entries={};
  const {context}=environment(['getBriefingFeedback','getRecentBriefings','getGeminiPrompt','activeAccounts'],{_accounts:null,_aboutProfile:null,getTodayBriefingDateLabel:()=> 'Friday, September 25, 2026',
    DailyBoostCore:{dateKey:()=> '2026-09-25'},dailyBoostFeedbackEntries:()=>entries});
  vm.runInContext(readFileSync(new URL('../lib/briefing-prompt-core.js',import.meta.url),'utf8'),context);
  assert.doesNotMatch(context.getGeminiPrompt(),/READER FEEDBACK/);
  // About you: the copied prompt carries his saved profile, as the server's does.
  context._aboutProfile={work:'I assess BI claims for Allianz.',files:'Small-business BI.'};
  assert.match(context.getGeminiPrompt(),/\nAbout Bob: I assess BI claims for Allianz\.\n/);
  context._aboutProfile=null;
  entries={'2026-09-24':{feedback:[{headline:'Insurer lifts BI reserves again',source:'Insurance News',section:'insurance',vote:1},{headline:'Rates hold again',section:'markets',vote:-1}]},
    '2026-09-25':{feedback:[{headline:'Rates hold again',section:'markets',vote:0}]}};
  const prompt=context.getGeminiPrompt();
  assert.match(prompt,/READER FEEDBACK:\n- A READER FEEDBACK block near the end of this prompt/);
  assert.match(prompt,/More like this:\n- \[insurance\] Insurer lifts BI reserves again \(Insurance News\)/);
  assert.doesNotMatch(prompt,/Less like this/,'a vote taken back is no vote');
  assert.equal(prompt,context.BriefingPromptCore.buildBriefingPrompt({dateLabel:'Friday, September 25, 2026',feedback:context.BriefingPromptCore.buildReaderFeedback(entries,'2026-09-25'),
    context:{recent:context.getRecentBriefings(),accounts:context.BriefingPromptCore.DEFAULT_ACCOUNTS}}),'the same prompt the server builds, with the starter accounts');
  assert.match(prompt,/HIS ACCOUNTS — private context, not news:\nQBE \(QBE Insurance\)/);
  delete context.dailyBoostFeedbackEntries;
  assert.doesNotMatch(context.getGeminiPrompt(),/READER FEEDBACK/,'no Daily Boost, no block');
});
// New / Day N / Seen matching and the seen-before line: lib/story-runs-core.test.js.
test('a save that pushes a day out of the window archives it in the same transaction', async()=>{
  const writes=[];
  const remote={};
  for (let i=0;i<90;i++) { const day=new Date(Date.UTC(2026,5,20+i)).toISOString().slice(0,10); remote[day]={spark:1,note:'Day '+i,updatedAt:10,opened:[{headline:'x',url:'https://x.example'}]}; }
  const context={Date,db:{},COLL:'briefings-bob',getUid:()=> 'alice',doc:(db,coll,id)=>({id}),
    runTransaction:async(db,work)=>work({get:async()=>({exists:()=>true,data:()=>({entries:remote})}),set:(ref,body,options)=>writes.push({id:ref.id,body,options})})};
  context.window=context; vm.createContext(context);
  vm.runInContext(readFileSync(new URL('../lib/daily-boost.js',import.meta.url),'utf8'),context);
  const start=html.indexOf('window.fbSaveDailyBoost = async function(');
  vm.runInContext(html.slice(start,html.indexOf('\n};',start)+3),context);
  await context.fbSaveDailyBoost('alice',{'2026-09-18':{spark:2,note:'A new day',updatedAt:20}},[]);
  assert.deepEqual(writes.map(w=>w.id),['daily-boost-archive-alice-2026','daily-boost-alice'],'archive first, then the day doc');
  const archive=writes[0];
  assert.deepEqual({...archive.options},{merge:true},'a merge write, which needs no read of a doc that may not exist');
  assert.equal(archive.body.uid,'alice'); assert.equal(archive.body.kind,'daily-boost-archive');
  assert.deepEqual(Object.keys(archive.body.entries),['2026-06-20']);
  assert.equal(archive.body.entries['2026-06-20'].note,'Day 0');
  assert.equal(archive.body.entries['2026-06-20'].opened,undefined);
  assert.equal(Object.keys(writes[1].body.entries).length,90);
  assert.ok(!writes[1].body.entries['2026-06-20']);
});
test('a card saved to Evidence points at the saved briefing, or the key autoSave would give it', () => {
  const {context}=environment(['currentBriefingKey'],{_currentData:{date:'Friday, September 25, 2026'},_briefingHistory:[]});
  assert.equal(context.currentBriefingKey(),'Friday--September-25--2026');
  context._briefingHistory=[{key:'stored-key',data:{date:'Friday, September 25, 2026'}}];
  assert.equal(context.currentBriefingKey(),'stored-key');
});
// Wildcard Upside (October 2026): early forming names only, ranked by score.
const WILD=['radarWildcardNearMiss','radarNearMissCard','radarUpsidePct','radarUpsideLabel','radarMedian','radarWildcardFloor','radarWildcardRank','radarWildcardWhy','radarWildcardCard','radarStatusClass','radarLevel','renderRadarWildcards','radarWildcardPicks','radarReadHtml','radarForecastHtml','radarForecastText','radarForecastBaselineHtml','radarWatchPlanHtml','radarSourceLink','radarSourceHost'];
const EARLY_MIN=Number(html.match(/var RADAR_EARLY_MIN = ([\d.]+);/)[1]);
const wildEnv=(signals,taker={},extra={})=>environment(WILD.concat('radarWildcardRecordLine'),{radarData:null,esc:v=>String(v ?? ''),uiIcon:()=>'',URL,radarSignals:signals,radarTakerSymbols:taker,radarFilter:'All',radarStatusFilter:'All',RADAR_EARLY_MIN:EARLY_MIN,...extra});
const sig=(symbol,o)=>Object.assign({symbol,theme:'T',status:'forming',early:false,score:60,entry:100,stop:96,target:108,accumulation:1.2,relStrength20d:2},o);
test('Wildcard picks only early forming names, by score, never a Taker name', () => {
  const list=[
    sig('EARLY_HI',{early:true,score:70,accumulation:2.1}),
    sig('EARLY_LO',{early:true,score:55,accumulation:1.7}),
    sig('PLAIN',{score:90}),                                      // forming but not early: excluded however high it scores
    sig('CONF',{status:'confirmed',early:false,score:95}),        // confirmed: Taker territory
    sig('TAKEN',{early:true,score:99,accumulation:3})             // early, but Taker already has it
  ];
  const {context,element}=wildEnv(list,{TAKEN:true});
  context.renderRadarWildcards(list);
  const out=element('radar-wildcards').innerHTML;
  assert.match(out,/EARLY_HI[\s\S]*EARLY_LO/,'both early names, higher score first');
  ['PLAIN','CONF','TAKEN'].forEach(s=>assert.ok(!out.includes(s),s+' must not appear'));
  assert.match(out,/up-day volume 2\.1× down-day volume over 20 sessions/);
  assert.equal(context.radarWildcardRank(sig('X',{score:61})),61,'the rank is the score itself');
  assert.equal(context.radarWildcardRank(sig('X',{target:null})),-999,'no target, no rank');
});
test('the Wildcard box shows its own live record, and claims nothing from the back-test', () => {
  const list=[sig('EARLY',{early:true,score:70,accumulation:2.1})];
  const {context,element}=wildEnv(list,{},{radarData:{wildcardRecord:{resolved:34}},CallsScoreCore:{wildcardLine:w=>'Record: 5 of '+w.resolved+' beat their benchmark since 5 Oct.'}});
  context.renderRadarWildcards(list);
  assert.match(element('radar-wildcards').innerHTML,/screen lights up\. Record: 5 of 34 beat their benchmark since 5 Oct\.<\/div>/);
  assert.ok(!html.includes('Historically they earned most') && !html.includes('have earned about nothing so far'));
});
test('Wildcard says when the radar doc predates the early flag, instead of showing an empty zone', () => {
  const old=[{symbol:'OLD',status:'forming',score:70,entry:100,stop:96,target:108}];
  const {context,element}=wildEnv(old);
  context.renderRadarWildcards(old);
  assert.match(element('radar-wildcards').innerHTML,/Early names appear from the next radar run/);
  const none=[sig('PLAIN',{})];
  const fresh=wildEnv(none);
  fresh.context.renderRadarWildcards(none);
  const empty=fresh.element('radar-wildcards').innerHTML;
  assert.match(empty,/No forming name outside the Taker list clears every bar today/);
  assert.match(empty,/The closest one, to watch:[\s\S]*PLAIN[\s\S]*Closest miss/,'an empty box shows its closest miss');
});
// The closest miss (17 Oct 2026): on 13, 15 and 16 Oct no forming name reached
// the early line, so the box was empty. The 16 Oct field, as the scan wrote it.
test('an empty Wildcard shows the closest miss: fewest bars missed, then most up-day volume, then score', () => {
  const field=[
    sig('XLY',{score:57,accumulation:1.35,relStrength20d:0.6,entry:113.4,target:118.8}),   // misses only the early line
    sig('XLE',{score:69,accumulation:1.28,entry:100,target:108.5}),                        // same, less up-day volume
    sig('XLI',{score:42,accumulation:1.4,entry:100,target:102.5}),                         // more volume, but under the upside bar too
    sig('XLV',{score:66,accumulation:1.5,entry:100,target:105}),                           // in Taker
    sig('ZZ',{status:'confirmed',score:80,accumulation:1.55}),                             // confirmed: not a Wildcard candidate
    sig('NOTGT',{target:null,accumulation:1.59})];                                         // no target
  const {context}=wildEnv(field,{XLV:true});
  const nm=context.radarWildcardNearMiss(field,{XLV:true},3.9);
  assert.equal(nm.s.symbol,'XLY');assert.deepEqual([...nm.misses],['early']);
  const tie=context.radarWildcardNearMiss([sig('A',{score:50,accumulation:1.3}),sig('B',{score:60,accumulation:1.3})],{},3);
  assert.equal(tie.s.symbol,'B','equal volume: the higher score');
  assert.equal(context.radarWildcardNearMiss([sig('C',{status:'confirmed'})],{},3),null,'nothing forming, nothing to show');
  const card=context.radarNearMissCard(nm,3.9);
  assert.ok(card.includes('Missed on up-day volume 1.35× down-day volume, under the 1.6× early line. Clears: score 57, 4.8% to target, leading its benchmark by +0.6 pts (20d). It becomes an early pick when up-day volume reaches 1.6× down-day volume.'),card);
  assert.ok(card.includes('Watch, not a pick') && card.includes('radar-near-miss'));
  const two=context.radarNearMissCard(context.radarWildcardNearMiss([sig('D',{score:30,accumulation:1.1,target:101})],{},3),3);
  assert.ok(two.includes('Missed on up-day volume 1.10× down-day volume, under the 1.6× early line; 1.0% to target, under today’s 3.0% bar; score 30, under 42.') && two.includes('It needs 3 more bars cleared'),two);
  // The page's early line is the scan's.
  const cfg=readFileSync(new URL('../radar/config.js',import.meta.url),'utf8');
  assert.equal(EARLY_MIN,Number(cfg.match(/var EARLY_ACCUMULATION_MIN = ([\d.]+);/)[1]));
});
// Explain the moves (October 2026): the read the radar run writes for the six
// names shown first, with its sources; a name without one falls back to its catalyst.
const escRead=v=>String(v ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const readEnv=()=>environment(['radarReadHtml','radarSourceLink','radarSourceHost'],{esc:escRead,uiIcon:()=>'',URL});
test('a focus card shows why it is moving, what would break it, and its sources, all escaped', () => {
  const {context}=readEnv();
  const out=context.radarReadHtml({symbol:'A',read:{why:'Beat <b>estimates</b>.',wouldBreak:'A close below 95.',
    sources:[{url:'https://www.reuters.com/a',title:'R "story"'},{url:'javascript:alert(1)',title:'x'}]}});
  assert.match(out,/Why it&rsquo;s moving<\/span>Beat &lt;b&gt;estimates&lt;\/b&gt;\./);
  assert.match(out,/What would break it<\/span>A close below 95\./);
  assert.match(out,/href="https:\/\/www\.reuters\.com\/a" target="_blank" rel="noopener noreferrer" title="R &quot;story&quot;">reuters\.com ↗/);
  assert.ok(!out.includes('javascript:'),'only http(s) links are rendered');
});
test('a card without a read shows its catalyst and link, and an old card shows nothing', () => {
  const {context}=readEnv();
  const cat=context.radarReadHtml({catalyst:'Deal signed.',catalystAsOf:'2026-10-02',catalystUrl:'https://ft.com/z',catalystSource:'FT'});
  assert.match(cat,/radar-read-cat[\s\S]*Deal signed\.[\s\S]*2026-10-02[\s\S]*ft\.com ↗/);
  assert.equal(context.radarReadHtml({catalyst:''}),'');
  assert.equal(context.radarReadHtml({}),'');
});
test('the Radar says why a day has no catalysts, and stays quiet when tagging worked', () => {
  const {context}=environment(['radarCatalystNote'],{esc:escRead});
  assert.match(context.radarCatalystNote({error:'not configured'}),/not set up/);
  assert.match(context.radarCatalystNote({error:'overloaded',tagged:0}),/tagging call failed \(overloaded\)/);
  assert.match(context.radarCatalystNote({error:'',tagged:0}),/no name had a sourced catalyst/);
  assert.equal(context.radarCatalystNote({error:'',tagged:22}),'');
  assert.equal(context.radarCatalystNote(undefined),'');
});
// The cost table prices Claude's cache writes above input, and web searches per use.
const pricingSource=()=>{const s=html.indexOf('var LLM_PRICING_USD_PER_1K = {');return html.slice(s,html.indexOf('\n};',s)+3)+'\n'+html.slice(html.indexOf('var LLM_LOCAL_PREFIX'),html.indexOf('\n',html.indexOf('var LLM_LOCAL_PREFIX')));};
test('the cost table prices Claude tokens with cache writes, and web searches at a cent each', () => {
  const {context}=environment(['llmPriceUsd']);
  vm.runInContext(pricingSource(),context);
  const claude=context.llmPriceUsd('claude-opus-5-5',{inputTokens:312251,cachedTokens:268355,cacheWriteTokens:43870,outputTokens:9955});
  assert.ok(Math.abs(claude-(26*4+268355*0.2+43870*5+9955*20)/1e6)<1e-9,'uncached in at $4, cache reads $0.20, writes $5, out $20 per 1M');
  assert.equal(context.llmPriceUsd('web-search',{calls:25}),0.25);
  assert.ok(Math.abs(context.llmPriceUsd('claude-haiku-5-5',{inputTokens:10000,outputTokens:2000})-0.002)<1e-12);
  assert.ok(Math.abs(context.llmPriceUsd('claude-haiku-5-5/over-100k',{inputTokens:100001,cachedTokens:90000,cacheWriteTokens:1,outputTokens:100})-(10000*0.5+90000*0.05+0.625+100*2.5)/1e6)<1e-12);
  assert.ok(Math.abs(context.llmPriceUsd('gpt-5.5',{inputTokens:1000,cachedTokens:400,outputTokens:100})-(600*0.005+400*0.0005+100*0.030)/1000)<1e-12,'OpenAI pricing unchanged');
  assert.equal(context.llmPriceUsd('o3-deep-research',{inputTokens:5}),null);
});
// The Functions record OpenAI's web searches as "<feature>-search|web-search".
test('the cost table prices OpenAI search lines per use and keeps them out of the call total', async () => {
  const ledger={entries:{
    'briefing|gpt-5.5':{feature:'briefing',model:'gpt-5.5',calls:2,inputTokens:156000,cachedTokens:24000,outputTokens:14000,firstSeen:'2026-10-08T00:00:00Z'},
    'briefing-search|web-search':{feature:'briefing-search',model:'web-search',calls:30,inputTokens:0,outputTokens:0,cachedTokens:0,firstSeen:'2026-10-08T00:00:00Z'},
    'ask-daybook-search|web-search':{feature:'ask-daybook-search',model:'web-search',calls:3,inputTokens:0,outputTokens:0,cachedTokens:0,firstSeen:'2026-10-08T00:00:00Z'}}};
  const {context,element}=environment(['llmPriceUsd','llmUsd','llmInt','llmTrendHtml','renderLlmUsage'],{esc:escRead,fbLoadLlmUsage:async()=>ledger,LLM_RATES_AS_OF:'test'});
  vm.runInContext(readFileSync(new URL('../lib/llm-trend-core.js',import.meta.url),'utf8'),context);
  vm.runInContext(pricingSource(),context);
  context.renderLlmUsage();
  await new Promise(r=>setImmediate(r));
  const out=element('llm-usage-out').innerHTML;
  assert.match(out,/<td>briefing-search<\/td><td>web-search<\/td><td class="num">30 searches<\/td><td class="num">—<\/td><td class="num">—<\/td><td class="num">\$0\.3000<\/td>/);
  assert.match(out,/<td>ask-daybook-search<\/td><td>web-search<\/td><td class="num">3 searches<\/td>[\s\S]*?\$0\.0300/);
  const tokens=(132000*0.005+24000*0.0005+14000*0.030)/1000;
  assert.match(out,new RegExp('<tr class="llm-tot"><td>Total</td><td></td><td class="num">2</td>[\\s\\S]*?\\$'+(tokens+0.33).toFixed(2)+'</td>'),'searches add to the cost, not to the call count');
  assert.match(element('llm-trend-out').innerHTML,/API cost trend · past 7 days/);
  assert.match(element('llm-trend-out').innerHTML,/no daily ledger record/);
});
test('an early name carries an early chip with its up-day volume', () => {
  const {context}=environment(['radarContext'],{uiIcon:()=>''});
  assert.match(context.radarContext({early:true,accumulation:1.84}),/early · up-day vol 1\.8×/);
  assert.equal(context.radarContext({early:false}),'');
});

test('the verification line warns when the briefing was built on an earlier morning\'s news', () => {
  const {context,element}=environment(['renderGroundingLine']);
  const g={mode:'grounded',snapshot:'news-2026-10-01',snapshotDate:'2026-10-01',grounded:4,ungrounded:0,feedsOk:14,feedsTotal:15};
  context.renderGroundingLine({date:'Friday, October 2, 2026',grounding:g},{parentNode:{}});
  assert.equal(element('grounding-line').className,'qa-line warn');
  assert.match(element('grounding-line').textContent,/^Built on yesterday’s news \(news-2026-10-01\): today’s had not arrived when this was generated\. Regenerate once it lands for today’s stories\. Insurance sources matched to news-2026-10-01/);
  context.renderGroundingLine({date:'Saturday, October 3, 2026',grounding:g},{parentNode:{}});
  assert.match(element('grounding-line').textContent,/^Built on 2-day-old news/);
  context.renderGroundingLine({date:'Saturday, October 3, 2026',grounding:{...g,snapshot:'news-2026-10-03',snapshotDate:'2026-10-03'}},{parentNode:{}});
  assert.equal(element('grounding-line').className,'qa-line ok');
  assert.doesNotMatch(element('grounding-line').textContent,/Built on/);
  // An older briefing saved without a snapshot date says nothing about it.
  context.renderGroundingLine({date:'Saturday, October 3, 2026',grounding:{mode:'grounded',grounded:2,ungrounded:0}},{parentNode:{}});
  assert.equal(element('grounding-line').className,'qa-line ok');
});
test('the verification line says when the reader\'s feedback shaped the briefing', () => {
  const {context,element}=environment(['renderGroundingLine']);
  context.renderGroundingLine({grounding:{mode:'grounded',grounded:2,ungrounded:0},context:{feedback:{up:4,down:2,days:3}}},{parentNode:{}});
  assert.match(element('grounding-line').textContent,/Tuned by your feedback: 4 more, 2 less\./);
  context.renderGroundingLine({grounding:{mode:'grounded',grounded:2,ungrounded:0},context:{feedback:null}},{parentNode:{}});
  assert.doesNotMatch(element('grounding-line').textContent,/Tuned by your feedback/);
});
// Today's aha: the card shows the read escaped, with its steps, link chips and
// wrong-if; nothing at all when there is no aha; and normalise() keeps it,
// cleaned against the briefing's own stories, so it survives the save.
test('the aha card renders the read, and nothing when there is none', () => {
  const {context}=environment(['esc','uiIcon','ahaHtml'],{AHA_KIND_LABELS:{'connection':'Connection','second-order':'Second-order','contrarian':'Contrarian'}});
  const html=context.ahaHtml({kind:'connection',title:'Grid alerts are a <reinsurance> story',insight:'Two stories, one exposure.',chain:['Reserves are thin.','Retentions went up.'],links:['Visayas grid on yellow alert anew','Tower renews reinsurance program'],wrong_if:'NGCP margin above 300 MW.'});
  assert.match(html,/TODAY’S AHA/);
  assert.match(html,/<span class="aha-kind">Connection<\/span>/);
  assert.match(html,/Grid alerts are a &lt;reinsurance&gt; story/,'escaped');
  assert.match(html,/<ol class="aha-chain"><li>Reserves are thin\.<\/li><li>Retentions went up\.<\/li><\/ol>/);
  assert.match(html,/data-aha-link="1"[^>]*>↓ Tower renews reinsurance program<\/button>/);
  assert.match(html,/<strong>Wrong if:<\/strong> NGCP margin above 300 MW\./);
  assert.match(context.ahaHtml({title:'T',insight:'I',kind:''}),/<span class="aha-kind">Read<\/span>/);
  assert.doesNotMatch(context.ahaHtml({title:'T',insight:'I'}),/aha-chain|aha-links|aha-wrong/,'empty parts are left out');
  assert.equal(context.ahaHtml(null),'');
  assert.equal(context.ahaHtml({title:'Only a title'}),'');
});
test('normalise keeps a cleaned aha, so it is saved with the briefing', () => {
  const {context}=environment(['normalise']);
  vm.runInContext(readFileSync(new URL('../lib/briefing-prompt-core.js',import.meta.url),'utf8'),context);
  const data=context.normalise({date:'Saturday, September 26, 2026',sections:{interruptions:[{headline:'Visayas grid on yellow alert anew',body:'b'}]},
    aha:{kind:'second-order',title:'Cold chains carry the grid risk',insight:'Spoilage, not outage.',chain:['a','b'],links:['Visayas grid on yellow alert anew','Not in this briefing'],wrong_if:'x',extra:1}});
  assert.equal(data.aha.kind,'second-order');
  assert.deepEqual([...data.aha.links],['Visayas grid on yellow alert anew']);
  assert.equal(data.aha.extra,undefined);
  assert.equal(context.normalise({date:'d',sections:{global:[]}}).aha,null,'an older briefing without one');
});
// The PDF parses section pip colours; markets uses var(--amber), which parsed
// as NaN and failed every export with a markets story.
test('every section colour resolves to numbers for the PDF', () => {
  const {context}=environment(['pdfRgb'],{document:{body:{},getElementById:()=>({})},getComputedStyle:()=>({getPropertyValue:name=>name==='--amber'?' #7F4F00':''})});
  const start=html.indexOf('var SEC_META = {');
  vm.runInContext(html.slice(start,html.indexOf('};',start)+2),context);
  vm.runInContext('this.SEC_META_ = SEC_META;',context);
  Object.entries(context.SEC_META_).forEach(([id,meta])=>{
    const rgb=[...context.pdfRgb(meta.pip)];
    assert.equal(rgb.length,3,id);
    rgb.forEach(v=>assert.ok(Number.isInteger(v)&&v>=0&&v<=255,id+' '+meta.pip+' → '+rgb));
  });
  assert.deepEqual([...context.pdfRgb('var(--amber)')],[127,79,0]);
  assert.deepEqual([...context.pdfRgb('#fff')],[255,255,255]);
  assert.deepEqual([...context.pdfRgb('var(--unknown)')],[201,168,76],'an unresolved colour falls back to gold, never NaN');
});
// The copied prompt gets the last briefings from the loaded history, so an
// outside AI is held to the same no-rerun rule as the generator.
test('the copied AI prompt carries the last briefings, and the verification line reports reruns', () => {
  const {context,element}=environment(['getBriefingFeedback','getRecentBriefings','getGeminiPrompt','renderGroundingLine','activeAccounts'],{_accounts:null,_aboutProfile:null,getTodayBriefingDateLabel:()=> 'Saturday, September 26, 2026',
    DailyBoostCore:{dateKey:d=>d?new Date(d).toISOString().slice(0,10):'2026-09-26'},dailyBoostFeedbackEntries:()=>({}),
    _briefingHistory:[{key:'t',saved:Date.parse('2026-09-26T02:00:00Z'),data:{date:'Today',sections:{global:[{headline:'Today story'}]}}},
      {key:'f',saved:Date.parse('2026-09-25T02:00:00Z'),data:{date:'Friday, September 25, 2026',watch:'NGCP alerts',sections:{interruptions:[{headline:'Visayas grid on yellow alert anew'}]}}}]});
  vm.runInContext(readFileSync(new URL('../lib/briefing-prompt-core.js',import.meta.url),'utf8'),context);
  const prompt=context.getGeminiPrompt();
  assert.match(prompt,/RECENT BRIEFINGS — already given to Bob, newest first:\nFriday, September 25, 2026:\n- \[interruptions\] Visayas grid on yellow alert anew\n  Watch: NGCP alerts/);
  assert.doesNotMatch(prompt,/Today story/,'today’s own briefing is not old news');
  context._briefingHistory=undefined;
  assert.doesNotMatch(context.getGeminiPrompt(),/RECENT BRIEFINGS/,'no history loaded, no block');
  const line={parentNode:{}};
  context.renderGroundingLine({grounding:{mode:'ungrounded',reason:'x'},context:{recent:{briefings:3,headlines:30,updates:2,reruns:0}}},line);
  assert.match(element('grounding-line').textContent,/Nothing re-run from your last 3 briefings \(2 updates\)\./);
  context.renderGroundingLine({grounding:{mode:'ungrounded',reason:'x'},context:{recent:{briefings:3,headlines:30,updates:1,reruns:2}}},line);
  assert.match(element('grounding-line').textContent,/2 stories look like a recent one; 1 marked Update\./);
  assert.doesNotMatch(element('grounding-line').textContent,/aha/,'no aha note without one');
  // 29 Nov 2026 would have been the third fuel aha in a row (dropAhaRepeat).
  context.renderGroundingLine({grounding:{mode:'ungrounded',reason:'x'},context:{aha:'dropped: on fuel, like the aha of 2026-11-28',recent:{briefings:5}}},line);
  assert.match(element('grounding-line').textContent,/ Today’s aha left out: on fuel again, like 28 Nov’s\.$/);
  context.renderGroundingLine({grounding:{mode:'ungrounded',reason:'x'},context:{aha:'dropped: restates the aha of 2026-11-20',recent:{briefings:5}}},line);
  assert.match(element('grounding-line').textContent,/ Today’s aha left out: it restated 20 Nov’s\.$/);
  context.renderGroundingLine({grounding:{mode:'ungrounded',reason:'x'},context:{aha:'kept',recent:{briefings:5}}},line);
  assert.doesNotMatch(element('grounding-line').textContent,/aha/,'a kept aha says nothing');
});
// Keyboard reading: J/K move a visible ring through the briefing, O opens the
// current story's source, M marks it read, and nothing fires while typing.
test('J and K move through the stories, O opens the source, M marks read, typing is left alone', () => {
  const clicks=[];
  const card=(name,withLink=true)=>{
    const classes=new Set(), attrs={};
    return {name,offsetParent:{},classList:{add:c=>classes.add(c),remove:c=>classes.delete(c),has:c=>classes.has(c)},
      hasAttribute:a=>a in attrs,setAttribute:(a,v)=>{attrs[a]=v;},focus(){},scrollIntoView(){},
      querySelector:sel=>sel.includes('a.src')?(withLink?{click:()=>clicks.push('open:'+name)}:null):sel.includes('card-act')?{click:()=>clicks.push('read:'+name)}:null};
  };
  const cards=[card('aha',false),card('first'),card('second')];
  const page={querySelectorAll:()=>cards};
  const {context}=environment(['readingCards','focusReadingCard','readingKey'],{_kbCard:null});
  context.document.querySelector=sel=>sel==='.page.active'?page:null;
  const press=(key,extra={})=>{ let prevented=false; context.readingKey(Object.assign({key,target:{tagName:'BODY'},preventDefault(){prevented=true;}},extra)); return prevented; };
  assert.equal(press('j'),true); assert.equal(context._kbCard.name,'aha');
  press('j'); assert.equal(context._kbCard.name,'first');
  assert.equal(cards[0].classList.has('is-kb'),false,'the ring moves'); assert.equal(cards[1].classList.has('is-kb'),true);
  press('o'); press('m'); assert.deepEqual(clicks,['open:first','read:first']);
  press('j'); press('j'); assert.equal(context._kbCard.name,'second','stops at the last story');
  press('k'); assert.equal(context._kbCard.name,'first');
  assert.equal(press('j',{target:{tagName:'TEXTAREA'}}),false,'not while typing');
  assert.equal(press('j',{ctrlKey:true}),false,'not with a modifier');
  assert.equal(press('o',{repeat:true}),false,'a held O does not open tab after tab');
  context._kbCard=null; press('k'); assert.equal(context._kbCard.name,'second','K starts from the bottom');
  press('o'); assert.equal(clicks.length,3);
});
// Display: Auto follows the device, a saved Light/Dark choice wins, text size
// steps 90-125% and is written to the page zoom variable, all kept on the device.
test('display settings: Auto follows the device, Light and Dark stick, text size steps within bounds', () => {
  const store=new Map(), classes=new Set(), vars={}, attrs={};
  const el=id=>({id,textContent:'',title:'',disabled:false,setAttribute:(a,v)=>{attrs[id+':'+a]=v;}});
  const nodes={'theme-btn':el('theme-btn'),'text-size-label':el('text-size-label'),'text-smaller':el('text-smaller'),'text-larger':el('text-larger')};
  const options=['auto','light','dark'].map(choice=>({getAttribute:()=>choice,setAttribute:(a,v)=>{attrs['opt-'+choice]=v;}}));
  const system={matches:false};
  const {context}=environment(['displayRead','displayWrite','themeChoice','textSize','applyDisplay','setTheme','stepTextSize','applyThemeChrome','toggleTheme'],{
    THEME_KEY:'briefing_theme',SIZE_KEY:'briefing_text_size',TEXT_SIZES:[0.9,1,1.1,1.25],systemLight:system,
    localStorage:{getItem:k=>store.has(k)?store.get(k):null,setItem:(k,v)=>store.set(k,String(v)),removeItem:k=>store.delete(k)}});
  Object.assign(context.document,{body:{classList:{toggle:(c,on)=>{on?classes.add(c):classes.delete(c);},contains:c=>classes.has(c)}},
    documentElement:{style:{setProperty:(k,v)=>{vars[k]=v;}}},querySelector:()=>null,querySelectorAll:()=>options,getElementById:id=>nodes[id]||null});
  context.applyDisplay();
  assert.equal(classes.has('light'),false,'Auto on a dark device'); assert.match(nodes['theme-btn'].innerHTML,/#i-contrast/); assert.equal(attrs['opt-auto'],'true');
  system.matches=true; context.applyDisplay();
  assert.equal(classes.has('light'),true,'Auto follows the device to light');
  context.setTheme('dark'); assert.equal(classes.has('light'),false); assert.equal(store.get('briefing_theme'),'dark'); assert.match(nodes['theme-btn'].innerHTML,/#i-moon/);
  context.setTheme('auto'); assert.equal(store.has('briefing_theme'),false,'Auto is the default, nothing stored');
  store.set('briefing_theme','light'); context.applyDisplay(); assert.match(nodes['theme-btn'].innerHTML,/#i-sun/,'a choice made with the old toggle is kept');
  context.toggleTheme(); assert.equal(store.get('briefing_theme'),'dark','the old toggle still works');
  assert.equal(vars['--reading-zoom'],'1');
  context.stepTextSize(1); context.stepTextSize(1); context.stepTextSize(1);
  assert.equal(vars['--reading-zoom'],'1.25'); assert.equal(nodes['text-size-label'].textContent,'125%'); assert.equal(nodes['text-larger'].disabled,true);
  context.stepTextSize(-1); context.stepTextSize(-1); context.stepTextSize(-1); context.stepTextSize(-1);
  assert.equal(vars['--reading-zoom'],'0.9'); assert.equal(nodes['text-smaller'].disabled,true);
  context.stepTextSize(1); assert.equal(store.has('briefing_text_size'),false,'100% stores nothing');
  store.set('briefing_text_size','3'); context.applyDisplay(); assert.equal(vars['--reading-zoom'],'1','an odd stored value falls back to 100%');
});
// Anything waiting on a model shows a turning ring and a timer counting up; past
// the usual time it says so, and it never claims a stage the server did not report.
test('the working indicator counts up from when the work started and flags a long wait', () => {
  const now = Date.parse('2026-09-26T05:00:00Z');
  const {context} = environment(['esc', 'aiElapsed', 'aiWorkingHtml', 'aiTickSoon'], {Date: class extends Date { static now() { return now; } }, AI_SLOW_NOTE: 'longer than usual', _aiTicker: 1});
  assert.equal(context.aiElapsed(0), '0:00'); assert.equal(context.aiElapsed(65999), '1:05'); assert.equal(context.aiElapsed(-5), '0:00');
  const fresh = context.aiWorkingHtml('Reading <this> story.', {slow: 180});
  assert.ok(fresh.includes('data-ai-since="' + now + '"') && fresh.includes('data-ai-slow="180"'));
  assert.ok(fresh.includes('Reading &lt;this&gt; story.'), 'escaped');
  assert.ok(fresh.includes('<span class="ai-time" aria-hidden="true">0:00</span><span class="ai-slow"></span>'), 'no note yet');
  const started = context.aiWorkingHtml('Generating', {since: '2026-09-26T04:40:00Z', slow: 1200});
  assert.ok(started.includes('>20:00</span>') && !started.includes('longer than usual'), 'an ISO start time, exactly at the limit');
  const late = context.aiWorkingHtml('Generating', {since: now - 1201000, slow: 1200});
  assert.ok(late.includes('>20:01</span><span class="ai-slow">longer than usual</span>'), 'past the limit on first paint');
  assert.ok(!context.aiWorkingHtml('Checking', {since: 'junk'}).includes('data-ai-slow'), 'no limit, no note; a bad start time counts from now');
});

// The wildcard: one story from outside the beats, with its lens, its checked
// link, a bridge back to Bob's work, and the story actions (but no votes).
// Wednesday's AI pick: its step, what it is, how to use it, what it could pay,
// the care with claim files, and a counted link.
test('the AI pick card shows its step, use, payoff and care, with a counted link, all escaped', () => {
  const {context}=environment(['esc','uiIcon','aiPickStepLabel','aiPickHtml'],{BriefingPromptCore:{AI_PICK_STEPS:[{id:'workbook',label:'The claim workbook'}]}});
  const pick={step:'workbook',headline:'Spreadsheet agent <beta>',what:'Builds and checks formulas from a plain request.',use:'Give it the sales tab and ask for a monthly trend.',
    payoff:'Could cut the reconciliation time.',care:'Use a copy with names removed; recheck every formula.',source:'Maker',url:'https://maker.example/news',grounded:true};
  const html=context.aiPickHtml(pick);
  assert.ok(html.includes('AI FOR YOUR WORK') && html.includes('The claim workbook') && html.includes('Wednesday pick · a tool to try, not news to act on'));
  assert.ok(html.includes('Spreadsheet agent &lt;beta&gt;'),'escaped');
  assert.ok(html.includes('→ In your work:</strong> Give it the sales tab'));
  assert.ok(html.includes('Could pay off:</strong> Could cut the reconciliation time.'));
  assert.ok(html.includes('Careful:</strong> Use a copy with names removed'));
  assert.ok(html.includes('href="https://maker.example/news"') && html.includes('data-track="aipick_link"') && html.includes('Linked · found by search'));
  assert.ok(html.includes('class="card ai-pick-card"'),'counted by the reading tracker');
  assert.ok(context.aiPickHtml({...pick,url:'',grounded:false}).includes('No checked link'));
  assert.ok(!context.aiPickHtml({...pick,payoff:''}).includes('Could pay off'));
  assert.equal(context.aiPickHtml(null),'');
  assert.equal(context.aiPickStepLabel('gone'),'Your work');
});
test('Share briefing carries the AI pick, and the line under the title says when there was none', () => {
  const {context,element}=environment(['capFirst','shareUrl','dossierShareLines','storyShareLines','briefingShare','scoreRelevance','renderGroundingLine'],{HIGH_KEYS:[],MED_KEYS:[],
    SEC_META:{watch:{label:'ONE THING TO WATCH'}},AHA_KIND_LABELS:{},wildcardLensLabel:()=>'Wildcard',aiPickStepLabel:id=>id==='income'?'New income':'Your work'});
  const share=context.briefingShare({date:'Wednesday, December 2, 2026',sections:{},ai_pick:{step:'income',headline:'Document review agents for small firms',what:'Reported.',use:'Offer a fixed-fee review.',payoff:'Might let you offer reviews.',care:'Check client rules.',source:'Maker',url:'https://maker.example/a'}},()=>null);
  const lines=share.text.split('\n');
  ['── AI FOR YOUR WORK · New income ──','Document review agents for small firms','In your work: Offer a fixed-fee review.','Could pay off: Might let you offer reviews.','Careful: Check client rules.','Source: Maker — https://maker.example/a']
    .forEach(line=>assert.ok(lines.includes(line),line));
  const line={parentNode:{}};
  context.renderGroundingLine({grounding:{mode:'ungrounded',reason:'x'},context:{aiPick:'none'}},line);
  assert.match(element('grounding-line').textContent,/ No AI pick this Wednesday: nothing new fitted your work\.$/);
  context.renderGroundingLine({grounding:{mode:'ungrounded',reason:'x'},context:{aiPick:'dropped: link not a searched page'}},line);
  assert.match(element('grounding-line').textContent,/ This Wednesday’s AI pick left out: its link was not a page the search returned\.$/);
  context.renderGroundingLine({grounding:{mode:'ungrounded',reason:'x'},context:{aiPick:'kept'}},line);
  assert.doesNotMatch(element('grounding-line').textContent,/AI pick/);
});
test('the wildcard card shows its lens, link, bridge and story actions, all escaped', () => {
  const {context}=environment(['esc','uiIcon','srcHTML','wildcardLensLabel','wildcardHtml'],{BriefingPromptCore:{WILDCARD_LENSES:[{id:'far-field',label:'Far field'}]}});
  const html=context.wildcardHtml({lens:'far-field',headline:'Bacteria <eat> plastic',body:'Reported.',source:'Nature',url:'https://nature.com/x',bridge:'Worth asking whether',grounded:true});
  assert.ok(html.includes('Bacteria &lt;eat&gt; plastic'),'escaped');
  assert.ok(html.includes('Far field') && html.includes('From outside your usual beats'));
  assert.ok(html.includes('Linked · found by search') && html.includes('href="https://nature.com/x"'));
  assert.ok(!/verified/i.test(html),'a chip never claims more than a real link');
  assert.ok(html.includes('→ Back to your work:</strong> Worth asking whether'));
  ['note','cite','evidence','deeper'].forEach(a=>assert.ok(html.includes('data-card-act="'+a+'" data-sec="wildcard" data-idx="0"'),a));
  assert.ok(!html.includes('data-card-act="more"'),'no votes on the wildcard');
  assert.ok(html.includes('class="card wildcard-card"'),'a card, so Go deeper opens under it');
  assert.ok(context.wildcardHtml({lens:'x',headline:'H',body:'B',bridge:'Br'}).includes('No checked link'));
  assert.equal(context.wildcardLensLabel('gone'),'Wildcard');
  assert.equal(context.wildcardHtml(null),'');
});

// A saved dossier in Evidence reads as a document, including one saved before
// line breaks were kept: its parts are found again from the snapshot's markers.
test('a saved dossier reads as a document in Evidence, even an old flattened copy', () => {
  const {context}=environment(['esc','evidenceDetailLines','evidenceDetailHtml'],{_evidenceOpen:{},EVIDENCE_LABEL:/^(BI angle|Exposed|Would change the read|Wrong if|Built on):\s*/});
  const flat='Dossier · Strata storm claim turns toxic A claim escalated after rain. - Rain in March. - Mould followed. A$3.98bn — declared events (ICA) 12% — premium rise (APRA) '+
    'BI angle: Loss of use. Exposed: Strata insurers; Landlords Q1. Who owns the delay? Q2. How are mould <claims> reserved? Would change the read: AFCA ruling next month. '+
    'Source: Strata claims - insuranceNEWS — https://insurancenews.com.au/strata Source: AFCA — https://afca.org.au/d/1';
  const item={key:'k1',id:'briefing:2026-09-26:insurance:0:dossier',title:'Dossier: Strata storm claim turns toxic',detail:flat};
  assert.deepEqual([...context.evidenceDetailLines(item)],['A claim escalated after rain.','- Rain in March.','- Mould followed.','A$3.98bn — declared events (ICA)','12% — premium rise (APRA)',
    'BI angle: Loss of use.','Exposed: Strata insurers; Landlords','Q1. Who owns the delay?','Q2. How are mould <claims> reserved?','Would change the read: AFCA ruling next month.',
    'Source: Strata claims - insuranceNEWS — https://insurancenews.com.au/strata','Source: AFCA — https://afca.org.au/d/1']);
  const multi=Object.assign({},item,{detail:'Dossier · Strata storm claim turns toxic\nA claim escalated.\n- Rain in March.\nA$3.98bn — declared events (ICA)\nQ1. Who owns the delay?\nSource: AFCA — https://afca.org.au/d/1'});
  assert.deepEqual([...context.evidenceDetailLines(multi)],['A claim escalated.','- Rain in March.','A$3.98bn — declared events (ICA)','Q1. Who owns the delay?','Source: AFCA — https://afca.org.au/d/1'],'a new copy splits on its own lines');
  const html=context.evidenceDetailHtml(item);
  assert.ok(html.includes('<div class="evidence-doc-label">How it came about</div><ul><li>Rain in March.</li><li>Mould followed.</li></ul>'));
  ['The numbers','Questions to ask','Sources'].forEach(label=>assert.ok(html.includes('<div class="evidence-doc-label">'+label+'</div>'),label));
  assert.ok(html.includes('<li><strong>A$3.98bn</strong> — declared events (ICA)</li>'));
  assert.ok(html.includes('<p><strong>BI angle:</strong> Loss of use.</p>'));
  assert.ok(html.includes('<ol><li>Who owns the delay?</li><li>How are mould &lt;claims&gt; reserved?</li></ol>'),'escaped');
  assert.ok(html.includes('<a href="https://insurancenews.com.au/strata" target="_blank" rel="noopener noreferrer">Strata claims - insuranceNEWS ↗</a>'));
  assert.ok(!html.includes('Dossier · Strata storm'),'the lead repeats the title, so it goes');
  assert.ok(html.includes('is-folded') && html.includes('data-evidence-more="k1" aria-expanded="false">Show all'),'long, so it opens folded');
  context._evidenceOpen.k1=true;
  assert.ok(context.evidenceDetailHtml(item).includes('is-folded is-open') && context.evidenceDetailHtml(item).includes('Show less'),'stays open across a repaint');
  const aha={key:'k2',id:'briefing:2026-09-26:aha',title:'Alert counts understate exposure',detail:'Analytical insight · 2026-09-26\nAlert counts understate exposure\nWrong if: ASD data shows otherwise.\nSource: Cyber alerts — insuranceNEWS — https://x.com/a'};
  const ahaHtml=context.evidenceDetailHtml(aha);
  assert.ok(ahaHtml.includes('<p><strong>Wrong if:</strong> ASD data shows otherwise.</p>') && ahaHtml.includes('>Cyber alerts — insuranceNEWS ↗</a>'));
  assert.ok(!ahaHtml.includes('evidence-more'),'short, so no fold');
  assert.equal(context.evidenceDetailHtml({id:'briefing:2026-09-26:insurance:0',detail:'One <line>.'}),'<div class="evidence-item-detail">One &lt;line&gt;.</div>','an ordinary story is unchanged');
});

// Open source on a saved briefing item lands on its card: a story by position,
// a dossier on its story's card (not a "Dossier: …" headline no card has).
test('Open source finds the card a saved briefing item came from', () => {
  const {context}=environment(['evidenceBriefingTarget']);
  const plain=o=>JSON.parse(JSON.stringify(o));
  assert.deepEqual(plain(context.evidenceBriefingTarget({id:'briefing:Saturday--September-26--2026:ai:0:dossier',title:'Dossier: Australia steps up response to AI'})),
    {title:'Australia steps up response to AI',commandId:'briefing-ai-0',section:'ai',index:'0',dossier:true});
  assert.deepEqual(plain(context.evidenceBriefingTarget({id:'briefing:Saturday--September-26--2026:insurance:2',title:'Strata storm claim'})),
    {title:'Strata storm claim',commandId:'briefing-insurance-2',section:'insurance',index:'2',dossier:false});
  const wild=context.evidenceBriefingTarget({id:'briefing:Sunday--September-27--2026:wildcard:0:dossier',title:'Dossier: Fog into water'});
  assert.equal(wild.commandId,'','the wildcard card is found by headline'); assert.equal(wild.title,'Fog into water'); assert.equal(wild.dossier,true);
  const aha=context.evidenceBriefingTarget({id:'briefing:Saturday--September-26--2026:aha',title:'Alert counts understate exposure'});
  assert.equal(aha.commandId,''); assert.equal(aha.dossier,false); assert.equal(aha.title,'Alert counts understate exposure');
});

// Go deeper: the dossier renders escaped, leaves out empty parts, links only its
// checked sources, and gives Evidence a plain-text copy.
test('the dossier renders escaped, skips empty parts, and copies to Evidence as text', () => {
  const {context}=environment(['esc','uiIcon','capFirst','dossierHtml','dossierSnapshot','dossierError']);
  const d={summary:'A claim <escalated>.',background:['Rain in March.'],numbers:[{figure:'A$3.98bn',what:'declared events',source:'ICA'}],bi_angle:'Loss of use.',exposed:['Strata insurers'],
    client_questions:['How are mould claims reserved?','Who owns the delay?','What about accommodation?'],would_change:'AFCA ruling next month.',sources:[{title:'insuranceNEWS',url:'https://insurancenews.com.au/strata'}],
    story:{headline:'Strata storm claim turns toxic',source:'insuranceNEWS'},model:'gpt-5.5',generatedAt:'2026-09-26T02:00:00Z'};
  const html=context.dossierHtml(d);
  assert.ok(html.includes('A claim &lt;escalated&gt;.'),'escaped');
  ['How it came about','The numbers','The BI and claims angle','Who is exposed','Questions to ask a client','What would change this read','Sources'].forEach(t=>assert.ok(html.includes(t),t));
  assert.ok(html.includes('<strong>A$3.98bn</strong> — declared events'));
  assert.ok(html.includes('href="https://insurancenews.com.au/strata" target="_blank" rel="noopener noreferrer"'));
  assert.ok(html.includes('data-dossier-act="save"') && html.includes('data-dossier-act="rebuild"') && html.includes('data-dossier-act="close"'));
  const bare=context.dossierHtml({summary:'Only this.'});
  ['How it came about','The numbers','Who is exposed','Sources'].forEach(t=>assert.ok(!bare.includes(t),'no empty '+t));
  assert.equal(context.dossierHtml(null),'');
  const text=context.dossierSnapshot(d);
  assert.ok(text.startsWith('Dossier · Strata storm claim turns toxic'));
  assert.ok(text.includes('Q3. What about accommodation?') && text.includes('Source: insuranceNEWS — https://insurancenews.com.au/strata'));
  assert.ok(text.includes('A claim <escalated>.') && !text.includes('&lt;'),'plain text, not escaped HTML');
  assert.ok(context.dossierError({code:'functions/resource-exhausted'}).includes('ten dossiers today'));
  assert.ok(context.dossierError({code:'functions/internal',message:'internal'}).includes('needs a functions deploy'));
  const tags=context.dossierHtml({summary:'S',exposed:['Australian health insurers','government service providers','iPhone makers','eBay sellers','3PL operators']});
  ['Australian health insurers','Government service providers','iPhone makers','eBay sellers','3PL operators'].forEach(t=>assert.ok(tags.includes('<span>'+t+'</span>'),t));
  assert.equal(context.capFirst(''),'');
});

// Share: whoever gets it has no Daybook account, so the plain text carries each
// story's link and every Go deeper already built; a phone shares, a computer copies.
test('Share briefing carries every story link and the Go deeper built on it, as plain text', () => {
  const {context}=environment(['capFirst','shareUrl','dossierShareLines','storyShareLines','briefingShare','scoreRelevance'],{HIGH_KEYS:[],MED_KEYS:[],
    SEC_META:{insurance:{label:'INSURANCE SIGNALS'},ai:{label:'AI & TECHNOLOGY'},watch:{label:'ONE THING TO WATCH'}},AHA_KIND_LABELS:{connection:'Connection'},wildcardLensLabel:lens=>lens==='history'?'History rhymes':'Wildcard'});
  const data={date:'Tuesday, October 6, 2026',aha:null,watch:'AER decision by 21 October',watch_source:'AER',
    sections:{insurance:[{headline:'El Nino outcomes',body:'Hotter spring.',relevance:'Bushfire BI.',relevance_level:'high',source:'insuranceNEWS',url:'https://insurancenews.com.au/el-nino'},
      {headline:'Renewal notices',body:'52 notices.',relevance:'Complaints.',relevance_level:'med',source:'IB',url:'javascript:alert(1)'}],ai:[]},
    wildcard:{lens:'history',headline:'Nobel for optogenetics',body:'Light switches neurons.',bridge:'Mechanism over correlation.',source:'AP',url:'https://apnews.com/x'}};
  const dossier={summary:'BirdsEyeView sees <fire> risk.',background:['BoM says El Nino is under way.'],numbers:[{figure:'+2.45 °C',what:'Nino3.4',source:'BoM'}],bi_angle:'Prevention of access.',
    exposed:['bushfire-prone retailers'],client_questions:['Mapped the feeds?','Waiting periods?'],would_change:'Cyclone outlook.',sources:[{title:'BoM outlook',url:'https://bom.gov.au/x'},{title:'Not a web link',url:'ftp://x'}]};
  const share=context.briefingShare(data,st=>st.url==='https://insurancenews.com.au/el-nino'?dossier:null);
  assert.equal(share.title,'Daybook briefing · Tuesday, October 6, 2026');
  assert.equal(share.stories,3,'two section stories and the wildcard'); assert.equal(share.deeper,1);
  const lines=share.text.split('\n');
  assert.equal(lines[1],'3 stories with links · Go deeper on 1');
  ['El Nino outcomes [HIGH]','Why it matters: Bushfire BI.','Source: insuranceNEWS — https://insurancenews.com.au/el-nino','GOING DEEPER','BirdsEyeView sees <fire> risk.',
    '• +2.45 °C — Nino3.4 (BoM)','The BI and claims angle: Prevention of access.','Who is exposed: Bushfire-prone retailers','2. Waiting periods?','What would change this read: Cyclone outlook.',
    '• BoM outlook — https://bom.gov.au/x','Renewal notices','Source: IB','── WILDCARD · History rhymes ──','Back to your work: Mechanism over correlation.','Source: AP — https://apnews.com/x',
    '── ONE THING TO WATCH ──','AER decision by 21 October (AER)'].forEach(line=>assert.ok(lines.includes(line),line));
  assert.ok(!share.text.includes('javascript:') && !share.text.includes('ftp://'),'only web links travel');
  assert.ok(!share.text.includes('AI & TECHNOLOGY'),'an empty section is left out');
  assert.ok(lines.indexOf('GOING DEEPER')>lines.indexOf('El Nino outcomes [HIGH]') && lines.indexOf('GOING DEEPER')<lines.indexOf('Renewal notices'),'the dossier sits under its own story');
  const none=context.briefingShare({date:'D',sections:{insurance:[{headline:'Only',source:'S',url:'https://s.com/a'}]}},()=>null);
  assert.equal(none.text.split('\n')[1],'1 story with links'); assert.ok(!none.text.includes('GOING DEEPER'));
  assert.equal(context.dossierShareLines({summary:''}).length,0);
});
test('a computer copies the share; a phone opens the share sheet and copies only if it fails', async () => {
  const copied=[]; let shared=null, fail=null;
  const extra=coarse=>({matchMedia:()=>({matches:coarse}),copyCardText:(text,button,message)=>copied.push(message),
    navigator:{share:data=>{shared=data;return fail?Promise.reject(fail):Promise.resolve();}}});
  let {context}=environment(['shareOrCopy'],extra(false));
  context.shareOrCopy('T','text',{},'Copied'); assert.deepEqual(copied,['Copied']); assert.equal(shared,null);
  ({context}=environment(['shareOrCopy'],extra(true)));
  context.shareOrCopy('T','text',{},'Copied'); await new Promise(r=>setImmediate(r));
  assert.equal(JSON.stringify(shared),JSON.stringify({title:'T',text:'text'})); assert.equal(copied.length,1,'shared, not copied');
  fail={name:'AbortError'}; context.shareOrCopy('T','text',{},'Copied'); await new Promise(r=>setImmediate(r));
  assert.equal(copied.length,1,'closing the sheet is not an error');
  fail={name:'NotAllowedError'}; context.shareOrCopy('T','text',{},'Copied'); await new Promise(r=>setImmediate(r));
  assert.equal(copied.length,2,'a refused share falls back to copying');
});

// Your accounts: a badge on each story that names one of his accounts or open
// calls, the accounts named in a briefing, and the list's one-line text form.
function promptCore(){
  const context={}; vm.createContext(context);
  vm.runInContext(readFileSync(new URL('../lib/briefing-prompt-core.js',import.meta.url),'utf8'),context);
  return context.BriefingPromptCore;
}
test('stories that name an account or an open call get badges; the rest get none',()=>{
  const core=promptCore();
  const {context}=environment(['esc','storyText','activeAccounts','accountBadgesHtml','accountHitsIn'],{BriefingPromptCore:core,_accounts:null});
  const st={headline:'SAPN lifts pole replacement charges',body:'Essential Energy follows.',relevance:'Flows into every pole-strike invoice.'};
  const html=context.accountBadgesHtml(st,['NVDA']);
  assert.ok(html.includes('data-account="SA Power Networks"') && html.includes('data-account="Essential Energy"'),'the starter list, by alias too');
  assert.ok(!html.includes('data-call'),'no call named');
  const call=context.accountBadgesHtml({headline:'NVDA slides after earnings'},['NVDA']);
  assert.ok(call.includes('data-call="NVDA"') && call.includes('>Your call: NVDA</button>'));
  assert.equal(context.accountBadgesHtml({headline:'A quiet day in retail'},[]),'');
  // An account named only in the model's commentary never makes a badge.
  assert.equal(context.accountBadgesHtml({headline:'Court backs AIG over double cover dispute',body:'The Federal Court ruled for AIG.',relevance:'Allianz-style liability programs lose contribution recovery.'},[]),'',
    'a badge comes from what the story is about, never from the relevance line');
  assert.equal(context.accountBadgesHtml({headline:'Fog into drinking water',body:'A Chilean project.',bridge:'Worth asking what QBE would make of it.'},[]),'','nor from the wildcard bridge');
  const hits=context.accountHitsIn({sections:{insurance:[st,{headline:'QBE flags storm claims'}],global:[{headline:'Nothing relevant'}]}});
  assert.deepEqual([...hits.map(h=>h.name)],['QBE','SA Power Networks','Essential Energy'],'in list order');
  assert.deepEqual([...hits[1].headlines],['SAPN lifts pole replacement charges']);
});
test('the accounts list edits as one line per account, keeping each kind',()=>{
  const core=promptCore();
  const {context}=environment(['accountsToText','accountsFromText','guessAccountKind','accountKind'],{BriefingPromptCore:core,
    ACCOUNT_KIND_WORDS:{utility:'utility',utilities:'utility',law:'law',client:'client',insurer:'insurer',broker:'broker',other:'other'}});
  const text=context.accountsToText([{name:'QBE',aliases:['QBE Insurance'],kind:'insurer'},{name:'Optus',aliases:[],kind:'telco'}]);
  assert.equal(text,'QBE | QBE Insurance\nOptus');
  const back=context.accountsFromText('QBE | QBE Insurance, QBE AU\nOptus\n\nCebu Cold Chain Co | CCC',[{name:'QBE',aliases:[],kind:'insurer'},{name:'Optus',aliases:[],kind:'telco'}]);
  assert.deepEqual([...back.map(a=>a.name+'/'+a.kind+'/'+a.aliases.join(','))],['QBE/insurer/QBE Insurance,QBE AU','Optus/telco/','Cebu Cold Chain Co/other/CCC']);
  // A new name is grouped by its words; the third part sets it; a grouped name keeps its group.
  const more=context.accountsFromText('Western Power\nChubb\nGallagher | Arthur J. Gallagher\nDouglas Transport Pty Ltd\nKMF Haulage | | client\nAusgrid\nHall & Wilcox | | law',[{name:'Ausgrid',aliases:[],kind:'utility'}]);
  assert.deepEqual([...more.map(a=>a.name+'/'+a.kind)],['Western Power/utility','Chubb/insurer','Gallagher/broker','Douglas Transport Pty Ltd/other','KMF Haulage/client','Ausgrid/utility','Hall & Wilcox/law'],
    'a transport operator is not mistaken for a road authority');
  assert.equal(context.accountKind({name:'Western Power',aliases:[],kind:'other'}),'utility','a name saved under Others shows in its group without re-saving');
  assert.equal(context.accountKind({name:'Transport for NSW',aliases:[],kind:'road'}),'road');
  assert.equal(context.guessAccountKind({name:'SA DIT',aliases:['Department for Infrastructure and Transport']}),'road','aliases count');
});

// Meeting brief: his own material on a topic, gathered from the search index,
// saved evidence and dossiers; then a brief rendered, copied and saved.
function searchCore(){
  const context={Date,Intl}; vm.createContext(context);
  vm.runInContext(readFileSync(new URL('../lib/intelligence-search-core.js',import.meta.url),'utf8'),context);
  return context.IntelligenceSearchCore;
}
test('a meeting brief gathers his own recent material on the topic, capped per kind',async()=>{
  const now=Date.parse('2026-09-27T01:00:00Z'), day=n=>new Date(now-n*86400000).toISOString();
  const core=searchCore();
  const index=core.buildIndex({decisions:[{id:'d1',asset:'Suncorp reserving call',reason:'BI reserves look light',status:'open',createdDate:'2026-09-20',saved:now-7*86400000}]})
    .concat(Array.from({length:9},(_,i)=>({id:'n'+i,source:'News',title:'Suncorp story '+i,detail:'d',searchText:core.normalized('News Suncorp story '+i),saved:now-i*86400000,entities:[]})))
    .concat([{id:'old',source:'News',title:'Suncorp ancient',detail:'',searchText:core.normalized('News Suncorp ancient'),saved:now-90*86400000,entities:[]}])
    .concat(['Meeting','Weekly read','Numbers','Evidence','Dossier'].map((source,i)=>({id:'skip'+i,source,title:'Suncorp '+source+' row',detail:'',searchText:core.normalized(source+' Suncorp row'),saved:now-86400000,entities:[]})));
  const {context}=environment(['meetingTokens','meetingMatches','meetingMaterial'],{IntelligenceSearchCore:core,MEETING_DAYS:42,MEETING_MAX:24,MEETING_SKIP_SOURCES:vm.runInNewContext(html.match(/var MEETING_SKIP_SOURCES = (\[[^\]]*\]);/)[1]),Date:class extends Date{static now(){return now;}},
    intelligenceSearchState:{loaded:true,loadedAt:now,index},loadIntelligenceSearchData:async()=>{},dailyBoostSearchEntries:()=>[],
    evidenceSetState:{data:{sets:[{items:[{title:'Suncorp lifts reserves',detail:'Summary line.\n- bullet',note:'check the APRA data',url:'https://example.com/s',capturedAt:day(2)},{title:'Unrelated',detail:'Nothing here',capturedAt:day(1)},
      {id:'briefing:x:insurance:0:dossier',title:'Dossier: Storm claims test Suncorp',detail:'Dossier · Storm claims test Suncorp\nClaims rise.',note:'Raise this with the broker',url:'https://abc.net.au/x',capturedAt:day(3)}]}]}},
    savedDossiers:async()=>({k1:{story:{headline:'Storm claims test Suncorp',url:'https://abc.net.au/x'},summary:'Claims rise.',bi_angle:'Loss of use.',generatedAt:day(3)},k2:{story:{headline:'Other insurer'},summary:'No match',generatedAt:day(1)}})});
  const found=await context.meetingMaterial('Suncorp');
  assert.equal(found.counts.News,6,'no more than six of one kind');
  assert.equal(found.counts.Decisions,1); assert.equal(found.counts.Evidence,1);
  assert.equal(found.counts.Dossier,1,'a dossier and its Evidence copy are one item');
  const kept=found.items.find(item=>item.kind==='Dossier');
  assert.equal(kept.title,'Storm claims test Suncorp'); assert.match(kept.text,/His note: Raise this with the broker/,'the copy with his note wins');
  assert.ok(!found.items.some(item=>/ancient/.test(item.title)),'older than six weeks stays out');
  assert.ok(!found.items.some(item=>/ row$/.test(item.title)),'the Evidence, Dossier, Meeting, Weekly read and Numbers rows in Search are not material (it adds evidence and dossiers itself)');
  const ev=found.items.find(item=>item.kind==='Evidence');
  assert.match(ev.text,/Summary line\..*His note: check the APRA data/); assert.equal(ev.url,'https://example.com/s');
  assert.equal(kept.url,'https://abc.net.au/x');
  assert.ok(found.items.every((item,i,all)=>!i||all[i-1].date>=item.date),'newest first');
});
test('a meeting brief renders escaped, copies as text, and says what it used',()=>{
  const {context}=environment(['esc','uiIcon','meetingBriefHtml','meetingBriefSnapshot','meetingCountsText','meetingError']);
  const b={topic:'Suncorp <Q3>',where_things_stand:'Reserves lifted.',recent:[{when:'20 Sep',what:'Reserves up',source:'insuranceNEWS',url:'https://x.com/a'},{what:'No link'}],
    his_threads:['On 18 Sep you noted the wording.'],questions:['Q one?','Q two?','Q three?'],watch:'APRA data, 30 Nov.',sources:[{title:'S',url:'https://x.com/a'}],materialCount:4,generatedAt:'2026-09-27T01:00:00Z'};
  const html=context.meetingBriefHtml(b);
  assert.ok(html.includes('Meeting brief · Suncorp &lt;Q3&gt;') && html.includes('4 of your items'));
  ['Lately','Your threads','Ask in the meeting','Watch afterwards','Sources'].forEach(t=>assert.ok(html.includes(t),t));
  assert.ok(html.includes('<strong>20 Sep</strong> — Reserves up <a class="dossier-src" href="https://x.com/a" target="_blank" rel="noopener noreferrer">(insuranceNEWS ↗)</a>'),'the text is plain; the source is the link');
  assert.ok(html.includes('<li>No link</li>'));
  assert.equal(context.meetingBriefHtml(null),'');
  const snap=context.meetingBriefSnapshot(b);
  assert.equal(snap.split('\n')[0],'Meeting brief · Suncorp <Q3>');
  assert.ok(snap.includes('- 20 Sep: Reserves up (insuranceNEWS)') && snap.includes('Thread: On 18 Sep you noted the wording.') && snap.includes('Q3. Q three?') && snap.includes('Watch: APRA data, 30 Nov.') && snap.includes('Source: S — https://x.com/a'));
  assert.equal(context.meetingCountsText({News:2,Dossier:1,Decisions:1}),'Using 4 of your items: 2 news stories, 1 dossier, 1 decision.');
  assert.match(context.meetingCountsText({}),/leans on the web search/);
  assert.match(context.meetingError({code:'functions/resource-exhausted'}),/five meeting briefs today/);
});
test('a saved meeting brief reads as a document in Evidence',()=>{
  const {context}=environment(['esc','evidenceDetailLines','evidenceDetailHtml'],{_evidenceOpen:{},EVIDENCE_LABEL:/^(BI angle|Exposed|Would change the read|Wrong if|Built on|Watch):\s*/});
  const item={key:'k',id:'meeting:m1:brief',title:'Meeting brief: Suncorp',detail:'Meeting brief · Suncorp\nReserves lifted.\n- 20 Sep: Reserves up (insuranceNEWS)\nThread: On 18 Sep you noted the wording.\nQ1. Q one?\nWatch: APRA data.\nSource: S — https://x.com/a'};
  const html=context.evidenceDetailHtml(item);
  assert.ok(!html.includes('Meeting brief · Suncorp'),'the title line is not repeated');
  assert.ok(html.includes('<div class="evidence-doc-label">Lately</div><ul><li>20 Sep: Reserves up (insuranceNEWS)</li></ul>'));
  assert.ok(html.includes('<div class="evidence-doc-label">Your threads</div><ul><li>On 18 Sep you noted the wording.</li></ul>'));
  assert.ok(html.includes('<p><strong>Watch:</strong> APRA data.</p>') && html.includes('<ol><li>Q one?</li></ol>'));
});

// What you use: counts only. A button is named by a data attribute, its inline
// handler or its id, never by its text; counts batch and survive a failed save.
function fakeEl(attrs, tag){
  return {tagName:tag||'BUTTON',id:attrs.id||'',parentElement:attrs.parent||null,
    getAttribute:n=>attrs[n]==null?null:attrs[n],hasAttribute:n=>attrs[n]!=null};
}
test('usage names come from attributes, handlers or ids, never from text',()=>{
  const names=['usageKey','usageNameFor'];
  const {context}=environment(names,{USAGE_ATTRS:[['data-card-act','card_'],['data-aha-act','aha_'],['data-account','account_brief',true],['data-track','']]});
  assert.equal(context.usageNameFor(fakeEl({'data-card-act':'deeper'})),'card_deeper');
  assert.equal(context.usageNameFor(fakeEl({'data-account':'QBE'})),'account_brief','the account name is not recorded');
  assert.equal(context.usageNameFor(fakeEl({onclick:"openEvidenceItem('a','b')"})),'fn_openevidenceitem');
  assert.equal(context.usageNameFor(fakeEl({onclick:"event.stopPropagation();commandTogglePin('n-1')"})),'fn_commandtogglepin','a handler that first stops the tap is still named');
  assert.equal(context.usageNameFor(fakeEl({onclick:'event.stopPropagation()'})),'','stopping the tap alone names nothing');
  assert.equal(context.usageNameFor(fakeEl({id:'meeting-run'})),'btn_meeting-run');
  assert.equal(context.usageNameFor(fakeEl({'data-track':'mirror_try'})),'mirror_try');
  assert.equal(context.usageNameFor(fakeEl({},'SUMMARY')),'','nothing to name it by: not counted');
  assert.equal(context.usageNameFor(fakeEl({parent:{id:'boost-library'}},'SUMMARY')),'open_boost-library');
  assert.equal(context.usageNameFor(null),'');
});
test('usage counts batch into one save per window, and a failed save keeps them',async()=>{
  const saves=[]; let failNext=false, timer=null;
  const {context}=environment(['usageKey','trackUse','flushUsage'],{_usage:{day:'',counts:{},timer:null,pruned:false},_firebaseUid:'alice',manilaDateKey:()=> '2026-09-26',
    setTimeout:fn=>{timer=fn;return 1;},clearTimeout:()=>{},fbAddUsage:async(uid,day,counts,drop)=>{if(failNext){failNext=false;throw new Error('offline');} saves.push({day,counts:{...counts},drop:[...drop]});}});
  context.trackUse('card_deeper'); context.trackUse('card_deeper'); context.trackUse('page_today');
  assert.equal(saves.length,0,'nothing saved yet');
  timer(); await new Promise(r=>setTimeout(r,0));
  assert.deepEqual(saves[0].counts,{card_deeper:2,page_today:1});
  assert.equal(saves[0].drop.length,60,'old days dropped once a session'); assert.equal(saves[0].drop[0],'2026-07-27');
  failNext=true; context.trackUse('aha_save'); context.flushUsage(); await new Promise(r=>setTimeout(r,0));
  context.trackUse('aha_save'); context.flushUsage(); await new Promise(r=>setTimeout(r,0));
  assert.deepEqual(saves[1].counts,{aha_save:2},'the failed count is carried into the next save');
  context._firebaseUid=null; context.trackUse('card_more'); context.flushUsage(); await new Promise(r=>setTimeout(r,0));
  assert.equal(saves.length,2,'not signed in: nothing saved'); assert.equal(context._usage.counts.card_more,1,'but the count is kept');
  context._firebaseUid='alice'; context.flushUsage(); await new Promise(r=>setTimeout(r,0));
  assert.deepEqual(saves[2].counts,{card_more:1},'saved after sign-in');
});
// Briefing reading (18 Nov 2026): a card counts as seen after 1.5 s mostly in
// view, once per story per day on a device, by section only, today's briefing only.
test('briefing reading counts a story once it stays in view, by section, once a day',()=>{
  const used=[], timers=[], store=new Map();
  let observer=null, shown=true, day='2026-11-18';
  const card=(attrs,cls='card')=>({attrs,classList:{contains:c=>cls.split(' ').includes(c)},getAttribute:n=>attrs[n]==null?null:attrs[n],hasAttribute:n=>attrs[n]!=null});
  const cards=[card({'data-section':'insurance','data-command-id':'briefing-insurance-0','data-rel':'high'}),card({'data-section':'ai','data-command-id':'briefing-ai-0','data-rel':'med'}),card({},'aha-card')];
  const {context}=environment(['readMarkSeen','briefingCardSeen','watchBriefingReading'],{
    READ_KEY:'daybook_seen_v1',READ_SEEN_MS:1500,_readSeen:{day:'',ids:[]},_readObserver:null,_readTimers:[],
    trackUse:k=>used.push(k),manilaDateKey:()=>day,todayBriefingShown:()=>shown,
    localStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v)},
    setTimeout:fn=>{timers.push(fn);return timers.length;},clearTimeout:id=>{timers[id-1]=null;},
    IntersectionObserver:function(cb){observer={cb,watched:new Set(),observe(c){this.watched.add(c);},unobserve(c){this.watched.delete(c);},disconnect(){this.watched.clear();}};return observer;}});
  context.document.visibilityState='visible';
  context.document.getElementById=id=>id==='today-out'?{querySelectorAll:()=>cards}:null;
  const view=(c,ratio,h=100)=>observer.cb([{target:c,isIntersecting:ratio>0,intersectionRatio:ratio,intersectionRect:{height:h},rootBounds:{height:800}}]);
  const fire=()=>{const due=timers.splice(0);due.forEach(fn=>fn&&fn());};
  context.watchBriefingReading();
  assert.equal(observer.watched.size,3);
  view(cards[0],0.7); view(cards[0],0.2); fire();
  assert.deepEqual(used,[],'scrolled past before 1.5 s: not seen');
  view(cards[0],0.7); fire();
  assert.deepEqual(used,['seen_story','seen_insurance','seen_high'],'section and HIGH only, never the headline');
  view(cards[1],0.35,500); fire();
  assert.deepEqual(used.slice(3),['seen_story','seen_ai','seen_last'],'a tall card filling half the screen counts; the last story card is marked');
  view(cards[2],1); fire();
  assert.equal(used[used.length-1],'seen_aha');
  // Re-rendered the same day (a reload): nothing counts twice.
  const before=used.length; context._readSeen={day:'',ids:[]};
  context.watchBriefingReading(); view(cards[0],0.9); fire();
  assert.equal(used.length,before,'kept on the device for the day');
  day='2026-11-19'; context.watchBriefingReading(); view(cards[0],0.9); fire();
  assert.equal(used.length,before+3,'a new day counts again');
  shown=false; observer=null; context.watchBriefingReading();
  assert.equal(observer,null,'an older briefing is not watched');
});
// 28 Nov 2026: Monday's look back opens the briefing.
test('Monday\'s look back draws its lines in order, links its sources and counts as seen once',()=>{
  const {context}=environment(['weekHtml','weekDayLabel'],{esc:escHtml,Intl});
  vm.runInContext(html.slice(html.indexOf('var WEEK_LINE_LABELS = '),html.indexOf('function weekDayLabel(')),context);
  const out=context.weekHtml({from:'2026-11-23',to:'2026-11-29',items:[
    {line:'sme',headline:'Cyclone shutdown fails to trigger BI payout',point:'Cover wording on <prevention of access> decides it.',kind:'story',dateKey:'2026-11-21',url:'https://x.test/a'},
    {line:'network',headline:'AER opens reset track',point:'Labour rates.',kind:'story',dateKey:'2026-11-26',url:''},
    {line:'heavy',headline:'Diesel terminal gate prices',point:'Saved fuel.',kind:'number',dateKey:'2026-11-27',url:'https://aip.test/tgp'}]});
  assert.match(out,/LAST WEEK IN YOUR LINES/);assert.match(out,/Mon 23 Nov – Sun 29 Nov · from last week’s briefings and Numbers, not new news/);
  assert.ok(out.indexOf('Network and road assets')<out.indexOf('Heavy-vehicle loss of income') && out.indexOf('Heavy-vehicle loss of income')<out.indexOf('Small-business BI'),'his three lines in a fixed order');
  assert.match(out,/<a href="https:\/\/x\.test\/a" target="_blank" rel="noopener" data-track="week_link">Cyclone shutdown fails to trigger BI payout ↗<\/a>/);
  assert.match(out,/AER opens reset track <span class="week-meta">Thu 26 Nov<\/span>/,'no link: plain headline');
  assert.match(out,/Numbers · Fri 27 Nov/);assert.match(out,/&lt;prevention of access/,'escaped');
  assert.equal(context.weekHtml(null),'');assert.equal(context.weekHtml({items:[]}),'');
  assert.match(html,/var todayHTML = weekHtml\(data\.week\) \+ ahaHtml\(data\.aha\);/,'first on the briefing');
  assert.match(handler('briefingCardSeen'),/'week-card'\) \? 'week'/);
  assert.match(handler('watchBriefingReading'),/\.week-card, \.aha-card/);
});
// 28 Nov 2026: Radar and Markets open with their track record in plain words.
test('the trust card draws each verdict in its tone, escaped, and both pages place it first',()=>{
  const {context,element}=environment(['trustCardHtml','renderTrustCard'],{esc:escHtml});
  const card={title:'Can you trust these calls?',rows:[{label:'Taker picks',tone:'bad',verdict:'Behind their benchmarks',detail:'33 of 88 <scored>'},{label:'Forecasts',tone:'flat',verdict:'No better than a coin flip',detail:'d'}],bottom:'So far the Taker picks have lagged.'};
  context.renderTrustCard('radar-trust',card);
  const out=element('radar-trust').innerHTML;
  assert.match(out,/<section class="trust-card" aria-label="Track record"><div class="trust-title">Can you trust these calls\?<\/div>/);
  assert.match(out,/<span class="trust-label">Taker picks<\/span><span class="trust-verdict is-bad">Behind their benchmarks<\/span><div class="trust-detail">33 of 88 &lt;scored/);
  assert.match(out,/<p class="trust-bottom">So far the Taker picks have lagged\.<\/p><\/section>$/);
  context.renderTrustCard('radar-trust',null);assert.equal(element('radar-trust').innerHTML,'','no record: nothing drawn');
  assert.match(html,/<div id="radar-trust"><\/div>\s*<div id="radar-regime"><\/div>/,'first on Radar, above the regime line');
  assert.match(html,/<div id="miro-trust"><\/div>\s*<details class="miro-settings"/,'first on Markets');
  assert.match(html,/radarJournal = both\[1\];\s*renderTrustCard\('radar-trust', window\.CallsScoreCore && data \? window\.CallsScoreCore\.radarCard\(data, radarJournal\) : null\);/);
  assert.match(html,/renderTrustCard\('miro-trust', window\.CallsScoreCore \? window\.CallsScoreCore\.marketsCard\(journal\) : null\);/);
  assert.match(html,/<script src="\.\/lib\/calls-score-core\.js"><\/script>/);
  assert.match(readFileSync(new URL('../sw.js',import.meta.url),'utf8'),/'\.\/lib\/calls-score-core\.js',/,'kept for offline');
});
test('the usage summary ranks the last 30 days and names what has gone unused',()=>{
  const {context}=environment(['usageSummary'],{USAGE_LABELS:{card_deeper:'Go deeper',page_today:'Today',account_brief:'Account: meeting brief'},USAGE_WATCH:['card_deeper','account_brief']});
  const s=context.usageSummary({'2026-09-26':{page_today:3,card_deeper:1},'2026-09-20':{page_today:2},'2026-07-01':{account_brief:9},'2026-09-25':{x:0}},'2026-09-26',30);
  assert.equal(s.activeDays,2,'a day with only zero counts is not active');
  assert.deepEqual([...s.used.map(u=>u.label+':'+u.count+':'+u.days)],['Today:5:2','Go deeper:1:1']);
  assert.deepEqual([...s.unused],['Account: meeting brief'],'older than 30 days does not count');
});

// A tap on a push (sw.js notificationclick). The github.io address is shared
// with PokerHQ and SonicVault, so their windows show up in matchAll too.
const SCOPE='https://bobbynacario-design.github.io/bobdailybriefing/';
function serviceWorker(windows,opened=[]){
  const handlers={};
  const self={addEventListener:(type,fn)=>{handlers[type]=fn;},registration:{scope:SCOPE},location:{origin:'https://bobbynacario-design.github.io'}};
  const context={self,URL,Promise,console:{warn(){}},importScripts:()=>{throw new Error('offline');},caches:{},
    clients:{matchAll:async()=>windows,openWindow:async url=>{opened.push(url);return {url};}}};
  vm.createContext(context);
  vm.runInContext(readFileSync(new URL('../sw.js',import.meta.url),'utf8'),context);
  return async(data,action='')=>{
    let done; const event={action,notification:{data,close(){}},waitUntil:p=>{done=p;}};
    handlers.notificationclick(event); await done;
  };
}
function windowClient(url,calls,{canNavigate=true}={}){
  return {url,focus:async function(){calls.push('focus '+url);return this;},
    navigate:async function(to){calls.push('navigate '+to);if(!canNavigate)throw new TypeError('not controlled');this.url=to;return this;},
    postMessage:m=>calls.push('message '+m.type+' '+m.url)};
}
test('a tap on a push raises Daybook first, then moves it to the page, and never touches another app’s window',async()=>{
  const calls=[];
  const tap=serviceWorker([windowClient('https://bobbynacario-design.github.io/pokerhq/#table',calls),windowClient(SCOPE+'#today',calls)]);
  await tap({url:SCOPE+'#command'});
  assert.deepEqual(calls,['focus '+SCOPE+'#today','navigate '+SCOPE+'?from=push#command'],'raised while the tap allows it, then moved (marked as a push tap); PokerHQ left alone');
  // Already there: raised and told (so the tap counts), not reloaded.
  const here=[]; await serviceWorker([windowClient(SCOPE+'#command',here)])({url:SCOPE+'#command'});
  assert.deepEqual(here,['focus '+SCOPE+'#command','message daybook-open '+SCOPE+'?from=push#command']);
  // A Daybook window the worker does not control is told to go there itself.
  const loose=[]; await serviceWorker([windowClient(SCOPE+'#today',loose,{canNavigate:false})])({url:SCOPE+'#today'.replace('today','command')});
  assert.deepEqual(loose,['focus '+SCOPE+'#today','navigate '+SCOPE+'?from=push#command','message daybook-open '+SCOPE+'?from=push#command']);
});
// 25 Dec 2026: the iPhone raises Daybook on a tap and tells nobody (WebKit bug
// 268797), so each push shown leaves a note the page can check the list against.
function pushWorker(show=async()=>{}){
  const store=new Map(), shown=[], handlers={};
  const cache={keys:async()=>[...store.keys()].map(url=>({url})),match:async k=>store.get(k.url||k)&&new Response(store.get(k.url||k)),delete:async k=>store.delete(k.url||k),put:async(k,res)=>{store.set(k,await res.text());}};
  const self={addEventListener:(type,fn)=>{handlers[type]=fn;},registration:{scope:SCOPE,showNotification:async(title,o)=>{shown.push({title,...o});return show();}},location:{origin:'https://bobbynacario-design.github.io'}};
  const context={self,URL,Promise,Response,Date,console:{warn(){}},importScripts:()=>{throw new Error('offline');},caches:{open:async()=>cache},clients:{}};
  vm.createContext(context);
  vm.runInContext(readFileSync(new URL('../sw.js',import.meta.url),'utf8'),context);
  return {context,store,shown,handlers};
}
test('each push shown leaves one note per tag, with the id its tap will carry; old notes are cleared',async()=>{
  const {context,store,shown,handlers}=pushWorker();
  store.set(SCOPE+'push-note/morning-2026-12-20',JSON.stringify({url:'./#command',tap:'old',at:Date.now()-2*86400000})); store.set(SCOPE+'push-tap','not json');
  await context.showPush({title:'Your Morning 5 is ready',body:'x',signature:'morning-2026-12-25',url:'./#command'});
  await context.showPush({title:'Starting soon',signature:'soon-a|b/c',url:'./#today'});
  await context.showPush({title:'Your Morning 5 is ready',signature:'morning-2026-12-25',url:'./#command'});
  const notes=()=>[...store.keys()].filter(k=>k.includes('/push-note/')).sort();
  assert.deepEqual(notes(),[SCOPE+'push-note/morning-2026-12-25',SCOPE+'push-note/soon-a%7Cb%2Fc']); assert.equal(store.has(SCOPE+'push-tap'),false);
  const note=JSON.parse(store.get(SCOPE+'push-note/morning-2026-12-25'));
  assert.equal(note.tap,shown[2].data.tap,'the note is for the push now on the list'); assert.notEqual(shown[0].data.tap,shown[2].data.tap); assert.equal(note.url,'./#command'); assert.ok(Date.now()-note.at<5000);
  assert.deepEqual([shown[0].tag,shown[0].renotify,shown[0].actions.length,shown[0].body],['morning-2026-12-25',true,2,'x'],'shown as before');
  const done=[]; handlers.notificationclose({notification:{tag:'soon-a|b/c'},waitUntil:p=>{done.push(p);}}); await Promise.all(done);
  assert.deepEqual(notes(),[SCOPE+'push-note/morning-2026-12-25'],'swiped away is not a tap');
  // Noted only once it is on the list, and a full disk never costs the push.
  const refused=pushWorker(async()=>{throw new TypeError('no permission');}); await assert.rejects(refused.context.showPush({title:'T'})); assert.equal(refused.store.size,0);
  const full=pushWorker(); full.context.caches.open=async()=>{throw new Error('full');}; await full.context.showPush({title:'T'}); assert.equal(full.shown.length,1);
  assert.ok(readFileSync(new URL('../sw.js',import.meta.url),'utf8').includes("key.indexOf('bob-briefing-shell-') === 0"),'a new release keeps the notes');
});
test('the tap a browser does report carries the same id',async()=>{
  const calls=[]; await serviceWorker([windowClient(SCOPE+'#today',calls)])({url:'./#command',tap:'abc123'});
  assert.deepEqual(calls,['focus '+SCOPE+'#today','navigate '+SCOPE+'?from=push&tap=abc123#command']);
});
test('with no Daybook window open, a tap opens one; Mute and stray links stay inside Daybook',async()=>{
  const opened=[], calls=[];
  const tap=serviceWorker([windowClient('https://bobbynacario-design.github.io/sonicvault/',calls)],opened);
  await tap({url:SCOPE+'#today'});
  await tap({url:SCOPE+'#command'},'mute');
  await tap({url:'https://bobbynacario-design.github.io/pokerhq/'});
  await tap(undefined);
  assert.deepEqual(opened,[SCOPE+'?from=push#today',SCOPE+'?mute=delivery&from=push#command',SCOPE+'?from=push#command',SCOPE+'?from=push#command']);
  assert.deepEqual(calls,[],'the other app’s window is never raised or moved');
});
// The app page opens from the cache and refreshes behind itself (sw.js
// openShell, 17 Oct 2026): from the network it took 3–4 s after each release.
function shellWorker({cached=null,network,windows=[],others={}}={}){
  const handlers={}, store=new Map(), posted=[], fetched=[], added=[];
  if(cached) store.set(SCOPE,cached);
  store.set(SCOPE+'offline.html',page('',`offline`));
  const key=k=>typeof k==='string'?new URL(k,SCOPE).href:k.url;
  const cache={match:async k=>store.get(key(k)),put:async(k,v)=>{store.set(key(k),v);},addAll:async reqs=>{reqs.forEach(r=>added.push([r.url,r.cache]));}};
  const self={addEventListener:(type,fn)=>{handlers[type]=fn;},registration:{scope:SCOPE},location:{origin:'https://bobbynacario-design.github.io'},skipWaiting:async()=>{}};
  const context={self,URL,Promise,console:{warn(){}},importScripts:()=>{throw new Error('offline');},
    caches:{open:async()=>cache,match:async k=>others[key(k)]||store.get(key(k)),keys:async()=>[],delete:async()=>true},
    Request:function(u,init){this.url=new URL(u,SCOPE).href;this.cache=init&&init.cache;},
    fetch:async(u,init)=>{fetched.push([typeof u==='string'?u:u.url,init&&init.cache]);if(network instanceof Error)throw network;return network;},
    clients:{matchAll:async()=>windows.map(w=>({url:w,postMessage:m=>posted.push(m.type+' '+w)}))}};
  vm.createContext(context);
  vm.runInContext(readFileSync(new URL('../sw.js',import.meta.url),'utf8'),context);
  const open=async(url,mode='navigate')=>{
    let response; const waits=[];
    handlers.fetch({request:{method:'GET',url,mode},respondWith:p=>{response=p;},waitUntil:p=>{waits.push(p);}});
    const res=await response; await Promise.all(waits); return res;
  };
  return {open,store,posted,fetched,added,handlers};
}
function page(etag,body){return {status:200,body,headers:{get:h=>h==='etag'?etag||null:null},clone(){return this;}};}
test('the app page opens from the cache at once, refreshes behind itself, and says so only when a release arrived',async()=>{
  const daybook=SCOPE+'#today', poker='https://bobbynacario-design.github.io/pokerhq/';
  const w=shellWorker({cached:page('W/"v1"','old'),network:page('W/"v2"','new'),windows:[daybook,poker]});
  const res=await w.open(SCOPE+'?from=push');
  assert.equal(res.body,'old','the cached page, without waiting for the network');
  assert.deepEqual(w.fetched,[[SCOPE,'no-cache']],'one fresh copy fetched behind it, revalidated with the server');
  assert.equal(w.store.get(SCOPE).body,'new','kept for the next open');
  assert.deepEqual(w.posted,['daybook-update '+daybook],'Daybook is told; PokerHQ never is');
  // The same release again: refreshed quietly.
  const same=shellWorker({cached:page('W/"v1"','old'),network:page('W/"v1"','old'),windows:[daybook]});
  assert.equal((await same.open(SCOPE+'index.html')).body,'old'); assert.deepEqual(same.posted,[]);
  // Offline with a cached page: the page, and no error.
  const off=shellWorker({cached:page('W/"v1"','old'),network:new TypeError('offline')});
  assert.equal((await off.open(SCOPE)).body,'old');
});
test('with nothing cached the app page comes from the network, or the offline page; other requests stay network-first',async()=>{
  const first=shellWorker({network:page('W/"v1"','new')});
  assert.equal((await first.open(SCOPE)).body,'new'); assert.equal(first.store.get(SCOPE).body,'new');
  const none=shellWorker({network:new TypeError('offline')});
  assert.equal((await none.open(SCOPE)).body,'offline');
  // The shared sports feed is data: always asked of the network first.
  const data=shellWorker({cached:page('W/"v1"','old'),network:page('W/"d2"','feed')});
  assert.equal((await data.open(SCOPE+'sports-public.json','cors')).body,'feed');
  assert.deepEqual(data.fetched,[[SCOPE+'sports-public.json','no-cache']]);
  // Another page under Daybook (the public sports page) is not the app shell.
  const other=shellWorker({cached:page('W/"v1"','old'),network:page('W/"s1"','sports page')});
  assert.equal((await other.open(SCOPE+'sports.html')).body,'sports page');
});
test('an outside library is never answered from another github.io app\'s cache',async()=>{
  const lib='https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';
  // PokerHQ keeps the same address, saved without CORS: a script with an
  // integrity check cannot use that copy, and Export PDF would stop working.
  const w=shellWorker({others:{[lib]:page('','PokerHQ copy')},network:page('','fresh copy')});
  assert.equal((await w.open(lib,'cors')).body,'fresh copy');
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(w.store.get(lib).body,'fresh copy','kept in Daybook\'s own cache');
  const kept=shellWorker({others:{[lib]:page('','PokerHQ copy')},network:new TypeError('offline')});
  kept.store.set(lib,page('','own copy'));
  assert.equal((await kept.open(lib,'cors')).body,'own copy','offline it still opens from its own');
});
test('a new release precaches past the browser cache, so it never stores the page it replaces',async()=>{
  const w=shellWorker();
  let done; w.handlers.install({waitUntil:p=>{done=p;}}); await done;
  assert.ok(w.added.length>10 && w.added.every(([,mode])=>mode==='reload'),JSON.stringify(w.added.slice(0,3)));
  assert.ok(w.added.some(([url])=>url===SCOPE),'the app page itself');
});
test('a release arriving while open reloads only a page just opened and not being typed in; otherwise it offers Reload',()=>{
  const run=({age,active})=>{
    const reloads=[];
    const {context,element}=environment(['appUpdateArrived','showUpdateBanner'],{briefingOpenedAt:Date.now()-age});
    element('update-banner').classList={added:[],add(c){this.added.push(c);}};
    context.document.activeElement=active;
    context.location={reload:()=>reloads.push('reload')};
    context.appUpdateArrived();
    return {reloads,banner:element('update-banner').classList.added};
  };
  assert.deepEqual(run({age:2000,active:{tagName:'BODY'}}),{reloads:['reload'],banner:[]},'just opened: straight into the new release');
  assert.deepEqual(run({age:2000,active:{tagName:'INPUT'}}),{reloads:[],banner:['show']},'typing an Ask question: offered, not forced');
  assert.deepEqual(run({age:120000,active:{tagName:'BODY'}}),{reloads:[],banner:['show']},'reading for a while: offered, not forced');
  assert.ok(html.includes("if (hadController || window.__briefingUpdateReloading) appUpdateArrived();"),'the first worker taking over is not a release');
  assert.ok(html.includes("if (event.data && event.data.type === 'daybook-update') { appUpdateArrived(); return; }"));
  assert.ok(html.includes("if (waiting && waiting.state === 'installed') waiting.postMessage({ type: 'SKIP_WAITING' });"),'Reload never waits on a worker already in charge');
});
test('a Daybook window told to open a page goes there, and only within Daybook',()=>{
  const used=[];
  const {context}=environment(['openFromServiceWorker','countPushTap'],{URL,_pushTapId:'',trackUse:name=>used.push(name)});
  const loc={origin:'https://bobbynacario-design.github.io',pathname:'/bobdailybriefing/',search:'',hash:'#today',assigned:null,
    get href(){return this.origin+this.pathname+this.search+this.hash;},set href(v){this.assigned=v;}};
  context.location=loc;
  assert.equal(context.openFromServiceWorker({type:'daybook-open',url:SCOPE+'#command'}),true); assert.equal(loc.hash,'#command'); assert.equal(loc.assigned,null,'a page change is a hash change, no reload');
  assert.deepEqual(used,[],'only a push tap is counted');
  // A push tap: counted once, the mark dropped, still only a hash change.
  loc.hash='#today';
  assert.equal(context.openFromServiceWorker({type:'daybook-open',url:SCOPE+'?from=push#command'}),true);
  assert.deepEqual(used,['push_open']); assert.equal(loc.hash,'#command'); assert.equal(loc.assigned,null,'the mark alone never reloads the page');
  assert.equal(context.openFromServiceWorker({type:'daybook-open',url:SCOPE+'?mute=delivery&from=push#command'}),true); assert.equal(loc.assigned,SCOPE+'?mute=delivery#command','Mute loads the page so it can act, without the mark');
  assert.deepEqual(used,['push_open','push_open']);
  loc.assigned=null;
  ['#today','#today'].forEach(hash=>{loc.hash=hash;context.openFromServiceWorker({type:'daybook-open',url:SCOPE+'?from=push&tap=abc123#command'});});
  assert.deepEqual(used,['push_open','push_open','push_open'],'the same tap told twice counts once'); assert.equal(loc.hash,'#command'); assert.equal(loc.assigned,null,'the id never reloads the page');
  ['https://bobbynacario-design.github.io/pokerhq/#x','https://evil.example.com/bobdailybriefing/','not a url'].forEach(url=>assert.equal(context.openFromServiceWorker({type:'daybook-open',url}),false,url));
  assert.equal(context.openFromServiceWorker({type:'other',url:SCOPE}),false); assert.equal(context.openFromServiceWorker(null),false);
  assert.equal(loc.assigned,null); assert.equal(loc.hash,'#command');
  // The worker's messages: a release notice (17 Oct), otherwise a page to open.
  assert.ok(html.includes("if (event.data && event.data.type === 'daybook-update') { appUpdateArrived(); return; }\r\n    openFromServiceWorker(event.data);") ||
    html.includes("if (event.data && event.data.type === 'daybook-update') { appUpdateArrived(); return; }\n    openFromServiceWorker(event.data);"));
});
// Step 3 of the 11 Oct audit: Ask was only behind Search (17 asks in 16 days, most of them tests).
test('Ask on Today opens Search with the question and asks it as a new thread, with three one-tap questions',()=>{
  const calls=[];
  const {context,element}=environment(['askFromToday','todayAskQuestions','renderTodayAsk'],{esc:escHtml,_askThread:[{q:'old',a:'x'}],_currentData:{hit:true},
    openIntelligenceSearch:()=>calls.push('open'),runAskDaybook:q=>calls.push('ask '+q),
    accountHitsIn:b=>b && b.hit?[{name:'Allianz',headlines:['Storm claims rise']}]:[],activeAccounts:()=>[{name:'QBE'}]});
  const input=element('today-ask-input');input.value='  What is new on SA Power Networks?  ';
  let prevented=false;
  assert.equal(context.askFromToday({preventDefault(){prevented=true;}}),false,'the form never submits the page');
  assert.ok(prevented);assert.deepEqual(calls,['open','ask What is new on SA Power Networks?']);
  assert.equal(element('intel-search-input').value,'What is new on SA Power Networks?');assert.equal(input.value,'');
  assert.deepEqual([...context._askThread],[],'a question from Today is not a follow-up to the last one');
  input.focus=()=>calls.push('focus');input.value='hi';context.askFromToday(null);
  assert.deepEqual(calls.slice(2),['focus'],'too short: nothing asked, the box gets the cursor');calls.pop();
  context.askFromToday(null,'When’s my next time off?');assert.deepEqual(calls.slice(2),['open','ask When’s my next time off?'],'a one-tap question asks at once');
  assert.deepEqual([...context.todayAskQuestions({hit:true})],['What should I focus on this week?','What’s new on Allianz this week?','When’s my next time off?']);
  assert.equal(context.todayAskQuestions(null)[1],'What’s new on QBE this week?','no account in today’s briefing: the top of his list');
  context.renderTodayAsk();
  const chips=element('today-ask-chips').innerHTML;
  assert.equal((chips.match(/data-track="today_ask_chip"/g) || []).length,3);assert.match(chips,/data-q="What’s new on Allianz this week\?"/);
  assert.ok(/<div id="today-more-body">\s*<section class="today-ask owner-only" id="today-ask" data-quiet="1"/.test(html),'unused 19 Oct to 28 Nov 2026: it waits in More on Today, owner-only like Ask itself');
});
// 28 Nov 2026: he read the briefing every morning and used none of the cards above it.
test('Today keeps a card above the briefing only while it has something live, and never moves one while the fold is open',()=>{
  const nodes=new Map();
  const node=(id,parent,attrs={})=>{
    const n={id,hidden:false,open:false,attrs:{...attrs},children:[],parentNode:null,textContent:'',
      classList:{contains:c=>(n.className||'').split(' ').includes(c)},
      hasAttribute:a=>a in n.attrs,setAttribute:(a,v)=>{n.attrs[a]=String(v);},removeAttribute:a=>{delete n.attrs[a];},
      insertBefore(child,ref){if(child.parentNode)child.parentNode.children.splice(child.parentNode.children.indexOf(child),1);const i=ref?n.children.indexOf(ref):-1;if(i<0)n.children.push(child);else n.children.splice(i,0,child);child.parentNode=n;return child;},
      closest:sel=>{let p=n;while(p){if('#'+p.id===sel)return p;p=p.parentNode;}return null;}};
    nodes.set(id,n);if(parent)parent.insertBefore(n,null);return n;
  };
  const cards=node('today-cards'),slot=node('today-checkin-slot'),more=node('today-more'),body=node('today-more-body',more);node('today-more-names',more);
  more.hidden=true;
  ['today-body','today-checkups','today-grooming','weekly-review'].forEach(id=>node(id,cards).hidden=true);
  node('checkin',slot).hidden=true;
  const ask=node('today-ask',body,{'data-quiet':'1'});ask.className='today-ask owner-only';
  const week=node('weekly-card',body,{'data-quiet':'1'});week.hidden=true;
  const {context}=environment(['markTodayQuiet','arrangeTodayCards','revealTodayCard'],{document:{getElementById:id=>nodes.get(id)||null}});
  vm.runInContext(html.slice(html.indexOf('var TODAY_CARDS = '),html.indexOf('function markTodayQuiet(')),context);
  const ids=n=>n.children.map(c=>c.id);
  context.arrangeTodayCards();
  assert.equal(more.hidden,false);assert.equal(nodes.get('today-more-names').textContent,'Ask','the heading names only what shows inside');
  // His Today on 28 Nov: a week with no commitments, Health silent since 30 Oct, a check-in offering ideas.
  week.hidden=false;
  const health=nodes.get('today-body');context.markTodayQuiet(health,true);health.hidden=false;
  const checkin=nodes.get('checkin');context.markTodayQuiet(checkin,true);checkin.hidden=false;
  context.arrangeTodayCards();
  assert.deepEqual(ids(body),['today-ask','weekly-card','today-body','checkin']);
  assert.equal(nodes.get('today-more-names').textContent,'Ask · This week · Apple Health · Check-in');
  assert.deepEqual(ids(cards),['today-checkups','today-grooming','weekly-review']);assert.deepEqual(ids(slot),[]);
  // A due check-up is live where it stands; Health sending again comes back up, in its place.
  nodes.get('today-checkups').hidden=false;context.markTodayQuiet(health,false);context.arrangeTodayCards();
  assert.deepEqual(ids(cards),['today-body','today-checkups','today-grooming','weekly-review']);
  // While the fold is open nothing moves, even a card that became live.
  more.open=true;context.markTodayQuiet(week,false);context.markTodayQuiet(checkin,false);context.arrangeTodayCards();
  assert.deepEqual(ids(body),['today-ask','weekly-card','checkin']);
  more.open=false;context.arrangeTodayCards();
  assert.deepEqual(ids(cards),['weekly-card','today-body','today-checkups','today-grooming','weekly-review'],'closed again: This week goes back in its place');
  assert.deepEqual(ids(slot),['checkin'],'the check-in returns above the Generate button');
  assert.deepEqual(ids(body),['today-ask']);
  // A member never sees Ask, so with nothing else inside the fold is hidden.
  context.daybookMember=true;context.arrangeTodayCards();assert.equal(more.hidden,true);context.daybookMember=false;
  ask.hidden=true;context.arrangeTodayCards();assert.equal(more.hidden,true,'nothing inside: no fold');
  // A link to a card in the fold opens it first.
  context.markTodayQuiet(week,true);context.arrangeTodayCards();context.revealTodayCard(week);assert.equal(more.open,true);
  // The renderers mark their own cards.
  assert.ok(handler('renderTodayBody').includes('markTodayQuiet(el, !line.text);'),'a Health line saying only that it has not sent is quiet');
  assert.match(handler('renderTodayGrooming'),/markTodayQuiet\(el, true\);\s*el\.innerHTML = 'Grooming: set the day/,'the grooming set-up prompt is quiet');
  assert.match(handler('renderTodayGrooming'),/markTodayQuiet\(el, false\);\s*el\.innerHTML = 'Grooming: ' \+ line\.items/,'grooming due or planned is live');
  assert.match(html,/renderTodayResearch\(\);\s*watchTodayCards\(\);\s*setApplicationLocked\(false\);/,'watching starts on sign-in');
  assert.match(html,/<div id="today-checkin-slot"><section class="checkin" id="checkin" hidden/);
  assert.ok(html.indexOf('id="today-more"')>html.indexOf('id="today-five"'),'the fold is the last thing on Today');
});

test('a page opened by a push tap counts it once and takes the mark off the address',()=>{
  const used=[], replaced=[];
  const {context}=environment(['consumePushTap','countPushTap'],{URL,_pushTapId:'',trackUse:name=>used.push(name),history:{replaceState:(s,t,u)=>replaced.push(u)}});
  context.window={location:{href:SCOPE+'?mute=delivery&from=push#command'}};
  assert.equal(context.consumePushTap(),true);
  assert.deepEqual(used,['push_open']); assert.deepEqual(replaced,['/bobdailybriefing/?mute=delivery#command'],'Mute is left for its own handler');
  context.window={location:{href:SCOPE+'#command'}};
  assert.equal(context.consumePushTap(),false); assert.deepEqual(used,['push_open'],'an ordinary visit is not a push tap');
  assert.ok(/consumePushTap\(\);\s*consumeBriefingDeliveryMute\(\);/.test(html),'run on sign-in, before the mute handler');
  context.window={location:{href:SCOPE+'?from=push&tap=abc123#command'}};
  assert.equal(context.consumePushTap(),true); assert.equal(replaced.at(-1),'/bobdailybriefing/#command','the id goes with the mark');
  assert.deepEqual(used,['push_open','push_open']);
});
test('on the iPhone, a push gone from the phone’s list was tapped: counted once, and its page opens',async()=>{
  const used=[], opened=[], store=new Map(); let showing=[];
  const cache={keys:async()=>[...store.keys()].map(url=>({url})),match:async k=>{const v=store.get(k.url);return v&&{json:async()=>v};},delete:async k=>store.delete(k.url)};
  const navigator={standalone:true,serviceWorker:{getRegistration:async()=>({getNotifications:async()=>showing.map(tag=>({tag}))})}};
  const {context}=environment(['readPushNotes','countPushTap'],{URL,navigator,_pushTapId:'',_firebaseUid:'u',location:{href:SCOPE+'#sports'},caches:{open:async()=>cache},trackUse:name=>used.push(name),openFromServiceWorker:m=>opened.push(m.url)});
  const leave=(tag,tap,age=0,url='./#command')=>store.set(SCOPE+'push-note/'+encodeURIComponent(tag),{url,tap,at:Date.now()-age});
  const read=()=>context.readPushNotes();
  assert.equal(await read(),false,'no push, nothing happens');
  leave('morning-1','a',90*60000); showing=['morning-1'];
  assert.equal(await read(),false,'still on the list: opened from the icon, not tapped'); assert.equal(store.size,1);
  showing=[]; assert.equal(await read(),true); assert.deepEqual(used,['push_open']); assert.deepEqual(opened,[SCOPE+'#command']);
  assert.equal(await read(),false,'taken'); assert.equal(used.length,1);
  // Two pushes: the one tapped is the one that is gone.
  leave('morning-2','b',3600000); leave('soon-a|b','c',0,'./#today'); showing=['morning-2'];
  assert.equal(await read(),true); assert.equal(opened.at(-1),SCOPE+'#today'); assert.deepEqual([...store.keys()],[SCOPE+'push-note/morning-2']);
  // A tap the worker did report has been counted under the same id.
  showing=[]; context.countPushTap('b'); assert.equal(await read(),false); assert.equal(used.length,3); assert.equal(opened.length,2);
  leave('morning-0','z',2*86400000); assert.equal(await read(),false,'over a day old'); assert.equal(store.size,0);
  leave('morning-3','d'); await Promise.all([read(),read()]); assert.equal(used.length,4,'two looks at once count one tap'); assert.equal(opened.length,3);
  leave('morning-4','e'); context._firebaseUid=null; assert.equal(await read(),false,'kept until he is signed in'); context._firebaseUid='u';
  navigator.standalone=undefined; assert.equal(await read(),false,'elsewhere the browser reports the tap'); assert.equal(store.size,1);
  navigator.standalone=true; context.caches={open:async()=>{throw new Error('blocked');}}; assert.equal(await read(),false,'no cache, no error');
});
test('Daybook checks for a tapped push each time it comes to the front, and for a few seconds after',()=>{
  const timers=new Map(); let n=0;
  const {context}=environment(['watchPushTap'],{_pushTapTimers:[],readPushNotes(){},setTimeout:(fn,ms)=>{timers.set(++n,ms);return n;},clearTimeout:id=>timers.delete(id)});
  context.document.visibilityState='visible'; context.watchPushTap(); context.watchPushTap();
  assert.deepEqual([...timers.values()],[0,1000,3000,6000],'one set of looks at a time');
  context.document.visibilityState='hidden'; context.watchPushTap(); assert.equal(timers.size,0);
  assert.ok(html.includes("document.addEventListener('visibilitychange', watchPushTap);")&&html.includes("window.addEventListener('focus', watchPushTap);"));
  assert.match(html,/consumeBriefingDeliveryMute\(\);\s*watchPushTap\(\);/,'and after sign-in');
  // A push that arrives while Daybook is open is shown by the page, with the same note.
  assert.match(html,/cache\.put\('\.\/push-note\/' \+ encodeURIComponent\(tag\)/);
});


test('sports hides retired PBA even in legacy data and renders NBA probability splits without a draw', () => {
  const {context}=environment(['sportsAvailableModules','sportsWinProbHtml','sportsProb'],{esc:escHtml});
  const keys=context.sportsAvailableModules({modules:{nba:{},pba:{},tennis:{}},worldCup:{}}).map(m=>m.key);
  assert.deepEqual(Array.from(keys),['nba','tennis']);
  assert.deepEqual(Array.from(context.sportsAvailableModules({worldCup:{}}).map(m=>m.key)),['worldcup']);
  const game={home:'Home',away:'Away',status:'SCHEDULED',utcDate:new Date(Date.now()+3600000).toISOString(),projection:{favorite:'Home',tag:'Moderate edge',probs:{home:.65,draw:0,away:.35}}};
  const output=context.sportsWinProbHtml(game);
  assert.match(output,/Home 65%/);assert.match(output,/Away 35%/);assert.doesNotMatch(output,/draw/i);
  const publicHtml=readFileSync(new URL('../sports.html',import.meta.url),'utf8');
  const script=publicHtml.split('<script>')[1].split('</script>')[0];
  const elements=new Map();const element=id=>{if(!elements.has(id))elements.set(id,{innerHTML:'',textContent:''});return elements.get(id);};
  const publicContext={Date,URLSearchParams,location:{search:'?module=pba'},localStorage:{getItem:()=>null},document:{getElementById:element},console};
  vm.createContext(publicContext);
  vm.runInContext(readFileSync(new URL('../lib/sports-trust-core.js',import.meta.url),'utf8'),publicContext);
  vm.runInContext(readFileSync(new URL('../lib/sports-forecast-ui.js',import.meta.url),'utf8'),publicContext);
  vm.runInContext(script.slice(0,script.lastIndexOf("fetch('./sports-public.json")),publicContext);
  publicContext.renderSports({title:'Sports',modules:{nba:{title:'NBA',generatedAt:new Date().toISOString(),upcoming:[game]},pba:{title:'PBA',upcoming:[game]}}});
  assert.equal(element('page-title').textContent,'NBA');
  assert.match(element('sports-out').innerHTML,/Home 65%/);
  assert.doesNotMatch(element('sports-out').innerHTML,/PBA|draw 0%/);
  const checked=new Date().toISOString();
  const model={n:1,picks:1,correct:1,brier:.1,logLoss:.3};
  publicContext.renderSports({modules:{nba:{generatedAt:checked,upcoming:[{...game,market:{pHome:.8,observedAt:checked}}],
    projectionJournal:{resolved:1,accuracy:100,decisive:0,gameDay:{n:1,picks:0,brier:.25},
      trial:{n:1,target:300,eligible:1,decision:'collecting',form:model,margin:model}}}}});
  const nba=element('sports-out').innerHTML;
  assert.match(nba,/Our model favors Home 65%/);assert.match(nba,/Model leans \(uncalibrated\): <b>Home<\/b> 65%/);
  assert.doesNotMatch(nba,/bookmaker|80%|O\/U|Quote checked/i,'no odds on the public page');
  assert.match(nba,/45-day margin trial · 1.300/);assert.match(nba,/Brier 0.25 across 1/);
  const scored={resolved:458,accuracy:61,brier:.2358,decisive:0,market:{n:458,favorites:456,modelBrier:.2358,marketBrier:.2075,modelCorrect:279,marketCorrect:310},
    gameDay:{n:447,picks:354,correct:237,firstCorrect:220,brier:.2232,quoted:345,marketCorrect:247,paired:{n:439,firstCorrect:216,formCorrect:231,firstBrier:.2349,formBrier:.2235,marketBrier:.2055}},
    trial:{n:9,target:300,eligible:9,decision:'collecting',form:model,margin:model,market:{n:9,form:.2,margin:.2,quote:.2}}};
  const [open,shut]=publicContext.nbaJournalHtml(scored).split('<details class="sports-more">');
  assert.match(open,/our model picked the winner in 237 of 354 games \(67%\)\.<\/div>/);assert.match(open,/220 of the same games \(62%\)/);
  assert.match(shut,/45-day margin trial · 9.300/);assert.match(shut,/Verified pre-start locks only/);assert.doesNotMatch(open+shut,/bookmaker/i);
  publicContext.location.search='?module=tennis';
  const call={id:'t',status:'SCHEDULED',date:game.utcDate,players:[{name:'<A>'},{name:'B'}],proj:{tag:'Strong',favorite:'<A>',favPct:78}};
  const event={id:'e',name:'Test Open',draws:{women:{rounds:[{matches:[call,{...call,id:'weak',proj:{tag:'Lean',favorite:'Weak',favPct:56}}]}]}}};
  const tennis={generatedAt:checked,rankings:{atp:{state:'live'},wta:{state:'kept',asOf:checked}},tiers:{tour500:{current:event,next:event}},
    projectionJournal:{resolved:10,accuracy:60,decisive:3,decisiveCorrect:2,timingExcluded:4,notPlayed:2}};
  publicContext.renderSports({modules:{tennis}});
  const tennisOutput=element('sports-out').innerHTML;
  assert.match(tennisOutput,/30% coverage/);assert.match(tennisOutput,/2 picks are excluded/);assert.match(tennisOutput,/4 predictions excluded/);
  assert.match(tennisOutput,/last ones it sent/);assert.equal(tennisOutput.split('&lt;A&gt; 78%').length,2);
  assert.doesNotMatch(tennisOutput,/<A>|Weak 56%/);
  assert.doesNotMatch(publicContext.SportsForecast.tennisLead({...tennis,fallback:true},String),/Test Open/);
});

// The 11 Oct prune: folded pages have no tab of their own, so a #trends,
// #history or #journal link must still open its page.
test('a folded page opens by its hash with no tab of its own, and a missing page does nothing',()=>{
  const opened=[];
  const page=(active)=>({classList:{contains:(c)=>c==='page' || (c==='active' && active)}});
  const pages={'page-trends':page(false),'page-radar':page(true)};
  const {context}=environment(['navFromHash'],{location:{hash:'#trends'},switchPage:(id,btn)=>opened.push([id,btn])});
  context.document={querySelector:()=>null,getElementById:(id)=>pages[id] || null};
  context.navFromHash();
  assert.deepEqual(opened,[['trends',null]]);
  context.location.hash='#radar';context.navFromHash();
  context.location.hash='#nope';context.navFromHash();
  assert.equal(opened.length,1,'an open page and a missing page are left alone');
});

// Strict correctness (11 Oct): figures the server could not trace are listed under the answer and in the copied text.
test('Ask Daybook: figures not found in the cited records are shown under the answer and kept in the copy',()=>{
  const {context}=askEnvironment();
  const a={question:'What poker?',answer:'They run to Sat 31 Oct [S1].',unverified:['31 Oct','PHP <12,500>'],sources:[{ref:'S1',source:'Poker',title:'Poker overview'}],follow_ups:[]};
  const out=context.askAnswerHtml(a);
  assert.ok(out.includes('<p class="ask-unverified">Not in the records it cited: 31 Oct, PHP &lt;12,500>. Check before relying on them.</p>'),'listed and escaped');
  assert.ok(context.askAnswerText(a).includes('\nNot in the records it cited: 31 Oct, PHP <12,500>. Check before relying on them.\nSources:'));
  assert.ok(!context.askAnswerHtml({question:'q',answer:'Fine [S1].',sources:[{ref:'S1',source:'Poker',title:'x'}]}).includes('ask-unverified'),'nothing to list, no line');
  assert.equal(context.askUnverifiedText({unverified:['31 Oct']}),'Not in the records it cited: 31 Oct. Check before relying on it.');
});
// The PSE tab: PSEi stocks from PSE Edge, breadth mood, and an index card that
// says only what its stored history supports.
const pseEnv=()=>{
  const esc=v=>String(v ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;');
  const {context}=environment(['jSign','phRet','phSparkline','pesoPx','pesoShort','pseMoodHtml','pseIndexTrend','pseIndexHtml','pseDay','pseStar','pseStockRow','pseDividendLine','pseYieldDetails','pseDocLink','pseListHtml','pseBoardHtml'],{esc});
  const s=html.indexOf('var PSE_MOOD = {');vm.runInContext(html.slice(s,html.indexOf('\n};',s)+3),context);
  return context;
};
test('PSE index card never calls missing averages a downtrend, and counts the days still needed',()=>{
  const c=pseEnv();
  const one=c.pseIndexTrend({historyDays:1,aboveSma20:null,aboveSma50:null,aboveSma200:null});
  assert.match(one.txt,/^Trend: not enough history yet\. 200-day average once 199 more trading days are stored$/);
  const sixty=c.pseIndexTrend({historyDays:60,aboveSma20:false,aboveSma50:false,aboveSma200:null});
  assert.equal(sixty.txt,'Below its 20 and 50-day averages. 200-day average once 140 more trading days are stored');
  assert.doesNotMatch(sixty.txt,/Downtrend/);
  assert.match(c.pseIndexTrend({aboveSma20:false,aboveSma50:false,aboveSma200:false}).txt,/^Downtrend/);
  const card=c.pseIndexHtml({name:'PSEi',currency:'PHP',close:5743.18,dayChangePct:0.74,historyDays:60,aboveSma20:false,aboveSma50:false,aboveSma200:null,ret1w:0,ret1m:-5.26,ret3m:-8.34,retYtd:null,high52:null,low52:null,rsi14:38.05,spark:[1,2]},{usdphp:{level:62.88,dayChangePct:0.1,ret1m:0.66}});
  assert.match(card,/5,743\.18/);assert.match(card,/60 days of closes stored/);assert.match(card,/peso weaker 1m/);
  assert.doesNotMatch(card,/52-wk/,'no 52-week range without a year of history');
});
test('PSE mood, lists and board: weak breadth, lows nearest first, links only for numeric ids, escaped',()=>{
  const c=pseEnv();
  const mood=c.pseMoodHtml({count:30,asOf:'2026-10-12',above200:4,with200:30,advancers:10,decliners:19,unchanged:1,medianRet1m:-5.35,medianRetYtd:-15.98,mood:'weak',staleSymbols:[]});
  assert.match(mood,/>Weak</);assert.match(mood,/<b>4 of 30<\/b> above their 200-day average/);assert.match(mood,/Today 10 rose, 19 fell, 1 unchanged/);
  const said=c.pseMoodHtml({count:30,asOf:'2026-10-12',advancers:10,decliners:19,unchanged:1,medianRet1m:-5.35,medianRetYtd:-15.98,mood:'weak',staleSymbols:[]},'A broad fall.');
  assert.match(said,/<b>A broad fall\.<\/b>/);assert.doesNotMatch(said,/Today 10 rose/,'the sentence replaces the count');assert.match(said,/The middle PSEi stock is/);
  const row=(symbol,o)=>Object.assign({symbol,name:symbol+' Corp',cmpyId:'260',asOf:'2026-10-12',close:100,dayChangePct:0,ret1m:-1,retYtd:-2,rangePos:50,low52:90,high52:120,above200:false,avgValue20:254085476},o);
  const d={boardList:'PSEi members per PSE circular CN-2026-0035',breadth:{asOf:'2026-10-12',nearLow:['BDO','SMPH'],nearHigh:['AEV']},board:[
    row('ICT',{dayChangePct:2.91,rangePos:71,above200:true}),row('BDO',{rangePos:6,dayChangePct:-0.88,close:112}),row('SMPH',{rangePos:2,dayChangePct:-1.5}),
    row('AEV',{rangePos:98,dayChangePct:0.4}),row('X<Y',{cmpyId:'1" onclick="x',name:'<b>bad</b>',asOf:'2026-10-09',dayChangePct:9})]};
  const out=c.pseBoardHtml(d);
  assert.ok(out.indexOf('>SMPH<')<out.indexOf('>BDO<'),'nearest the low first');
  assert.match(out,/Near a 52-week low/);assert.match(out,/Near a 52-week high/);assert.match(out,/All 5 PSEi stocks, largest first/);
  assert.match(out,/href="https:\/\/edge\.pse\.com\.ph\/companyPage\/stockData\.do\?cmpy_id=260"/);
  assert.match(out,/₱112\.00/);assert.match(out,/₱254M\/day traded/);assert.match(out,/below 200-day/);
  assert.doesNotMatch(out,/onclick|<b>bad/,'a bad id gets no link and names are escaped');
  const moves=out.slice(out.indexOf('Today’s biggest moves'),out.indexOf('Near a 52-week high'));
  assert.doesNotMatch(moves,/X&lt;Y/,'an older close is not one of today’s moves');
  assert.ok(moves.indexOf('>ICT<')<moves.indexOf('>SMPH<'),'risers before fallers');
});
test('PSE watchlist: rows from the board or the list, a buy-below line, missing codes named, alerts only for the latest close',t=>{
  // Fixed clock: a day label carries its year outside this year (shortDayLabel).
  t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-10-12T10:00:00Z')});
  const esc=v=>String(v ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;');
  const {context:c}=environment(['jSign','phRet','pesoPx','pesoShort','pseDay','pseDocLink','pseNewsHtml','pseStar','pseStockRow','pseDividendLine','pseYieldDetails','pseWatchHtml'],{esc});
  vm.runInContext('var PSE_CODE = /^[A-Z0-9]{1,8}$/;',c);
  const d={breadth:{asOf:'2026-10-12'},board:[{symbol:'BDO',name:'BDO Unibank',cmpyId:'260',asOf:'2026-10-12',close:112,dayChangePct:-0.88}]};
  const w={items:{BDO:{target:115},MREIT:{},NOPE:{},'bad code':{}},rows:{MREIT:{symbol:'MREIT',name:'MREIT, Inc.',asOf:'2026-10-12',close:14.2}},missing:['NOPE'],
    alerts:[{symbol:'BDO',kind:'target',text:'BDO ₱112.00, at or below your ₱115.00'}],alertsAsOf:'2026-10-12'};
  const out=c.pseWatchHtml(d,w,null);
  assert.match(out,/Your watchlist · 3/);
  assert.match(out,/After the Mon 12 Oct close:<\/b> BDO ₱112\.00, at or below your ₱115\.00/);
  assert.match(out,/Buy-below ₱115\.00 · <span style="color:var\(--green\)">at or below it at this close/);
  assert.match(out,/MREIT, Inc\./);assert.match(out,/Not found on PSE Edge: check the code/);
  assert.equal((out.match(/class="pse-star on"/g)||[]).length,3,'each watched code has a filled star');
  assert.doesNotMatch(out,/bad code/,'an invalid code never renders or reaches a handler');
  assert.doesNotMatch(c.pseWatchHtml(d,{...w,alertsAsOf:'2026-10-09'},null),/After the/,'yesterday’s alerts are not shown as today’s');
  const deadline={...w,alerts:[{symbol:'BDO',kind:'exdiv',text:'Dividend deadline'}]};
  assert.doesNotMatch(c.pseWatchHtml(d,deadline,null),/Dividend deadline/);
  assert.match(c.pseWatchHtml(d,{...deadline,alertsCalendarVerified:true},null),/Dividend deadline/);
  assert.match(c.pseWatchHtml({...d,board:[{...d.board[0],asOf:'2026-10-09'}]},w,null),/comparison pending a current close/);
  const edit=c.pseWatchHtml(d,w,'BDO');
  assert.match(edit,/id="pse-target-input" type="number"[^>]*value="115"/);assert.match(edit,/pseSaveTarget\('BDO', true\)/);
  const empty=c.pseWatchHtml(d,{items:{}},null);
  assert.match(empty,/tap ☆ on any row below, or add any PSE code/);assert.match(empty,/id="pse-watch-code"/);
  assert.match(c.pseStockRow(d.board[0],{}),/class="pse-star" aria-pressed="false"[^>]*onclick="pseToggleWatch\('BDO'\)">☆/);
  assert.doesNotMatch(c.pseStockRow(d.board[0]),/pse-star/,'signed out: no star');
});
test('PSE watchlist saves only clean codes and replaces items whole, leaving the job’s fields alone',async()=>{
  const writes=[];
  const {context}=environment([],{});
  const src=html.slice(html.indexOf('window.fbSavePseWatch = async function'),html.indexOf('\n};',html.indexOf('window.fbSavePseWatch = async function'))+3);
  Object.assign(context,{getUid:()=>'u1',COLL:'briefings-bob',db:{},doc:(db,coll,id)=>coll+'/'+id,setDoc:async(ref,body,opts)=>writes.push({ref,body,opts})});
  vm.runInContext(src,context);
  await context.fbSavePseWatch({BDO:{target:'115.5',addedAt:'2026-10-13T00:00:00Z'},'x<y':{},JGS:{target:-3},MREIT:{target:'abc'}});
  assert.equal(writes[0].ref,'briefings-bob/pse-watch-u1');
  assert.deepEqual(JSON.parse(JSON.stringify(writes[0].body.items)),{BDO:{addedAt:'2026-10-13T00:00:00Z',target:115.5},JGS:{addedAt:writes[0].body.items.JGS.addedAt},MREIT:{addedAt:writes[0].body.items.MREIT.addedAt}});
  assert.equal(writes[0].body.uid,'u1');assert.equal(writes[0].body.kind,'pse-watch');
  assert.deepEqual(JSON.parse(JSON.stringify(writes[0].opts)),{mergeFields:['uid','kind','items','updatedAt']});
});
test('PSE dividends, IPOs and company news: linked documents, honest empty states, yields on rows',()=>{
  const esc=v=>String(v ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;');
  const {context:c}=environment(['jSign','phRet','pesoPx','pesoShort','pseDay','pseDocLink','pseNewsHtml','pseIposHtml','pseDividendsHtml','pseStar','pseStockRow','pseDividendLine','pseYieldDetails','pseListHtml'],{esc});
  const edge='a'.repeat(32);
  const board=[{symbol:'BDO',name:'BDO Unibank',close:112,yield12m:3.93,div12mPartial:false,nextEx:null},
    {symbol:'PLUS',name:'DigiPlus',close:7.44,yield12m:11.16},{symbol:'RCR',name:'RL Commercial REIT',close:6.22,yield12m:7.08,div12mPartial:true,nextEx:{exDate:'2026-10-20'}}];
  const d={board,events:{dividends:[{symbol:'RCR',exDate:'2026-10-20',payDate:'2026-11-03',type:'Cash',amount:0.1117,rate:'0.1117/share',edgeNo:edge}],
    ipos:[{company:'Mynt, Inc.',latestAt:'2026-10-05T17:41',notices:[{title:'Final Prospectus',at:'2026-10-05T17:37',edgeNo:edge},
      {title:'Application and Settlement Procedures for Local Small Investors',at:'2026-10-05T17:40',edgeNo:'b'.repeat(32)}]}],
    news:[{symbol:'SMC',label:'Material information',at:'2026-10-12T06:37',edgeNo:'c'.repeat(32)},{symbol:'X<',label:'Press <release>',at:'2026-10-11T09:00',edgeNo:'bad id'}]}};
  const div=c.pseDividendsHtml(d,null);
  assert.match(div,/>RCR<.*₱0\.1117 a share · Cash<\/a> · payment 3 Nov.*ex 20 Oct/s);
  assert.ok(div.indexOf('>PLUS<')<div.indexOf('>BDO<'),'highest yield first');
  assert.match(div,/a high yield after a price drop can mean the market expects a cut/);
  assert.match(c.pseDividendsHtml({board,events:{dividends:[]}},null),/No PSEi stock goes ex-dividend in the next 45 days/);
  assert.match(c.pseStockRow(board[2]),/yield ≥7\.1%.*ex-div 20 Oct/s,'a partly read year shows as at least');
  const detail=c.pseStockRow({...board[0],asOf:'2026-10-12',div12mAsOf:'2026-10-12',div12mCoverage:'incomplete',div12mPartial:true,
    div12mPayouts:[{kind:'special',amount:1,exDate:'2026-07-01',payDate:'2026-07-20',edgeNo:edge}]});
  assert.match(detail,/gross trailing yield/);assert.match(detail,/History coverage incomplete/);
  assert.match(detail,/Special · ₱1\.00 per share/);assert.match(detail,/ex 2026-07-01 · payment 2026-07-20/);
  assert.match(detail,/close Mon 12 Oct/);assert.match(detail,/Declaration ↗/);
  const ipo=c.pseIposHtml(d.events.ipos);
  assert.match(ipo,/<b>Mynt, Inc\.<\/b>/);assert.match(ipo,/latest notice 5 Oct/);
  assert.match(ipo,/openDiscViewer\.do\?edge_no=b{32}" target="_blank" rel="noopener noreferrer">How small investors apply ↗/);
  assert.equal(c.pseIposHtml([]),'');
  const news=c.pseNewsHtml(d.events.news,10);
  assert.match(news,/edge_no=c{32}[^>]*>Material information<\/a>/);assert.match(news,/12 Oct/);
  assert.doesNotMatch(news,/edge_no=bad|<release>|>X<</,'bad ids get no link, text is escaped');
  assert.match(c.pseNewsHtml(d.events.news,1),/<summary>1 more<\/summary>/);
});
test('PSE breadth sentence: broad, uneven, narrow or flat, and silent when the days differ',()=>{
  const {context:c}=environment(['pseBreadthLine']);
  const say=(move,ups,downs,size=1,flat=0)=>c.pseBreadthLine({asOf:'2026-12-22',dayChangePct:move},{asOf:'2026-12-22'},
    [...Array(ups).fill(size),...Array(downs).fill(-size),...Array(flat).fill(0)].map(v=>({asOf:'2026-12-22',dayChangePct:v})));
  assert.equal(say(1.22,22,8),'A broad rise: the PSEi gained 1.2%, 22 of 30 stocks rose and the middle stock gained 1.0%.');
  assert.equal(say(0.8,11,19),'A narrow rise: the PSEi gained 0.8% but only 11 of 30 stocks rose, so a few large ones made the move.');
  assert.equal(say(-0.9,13,17),'An uneven fall: the PSEi lost 0.9% with 17 of 30 stocks down, and the middle stock lost 1.0%.');
  assert.match(say(-2,3,27),/^A broad fall: the PSEi lost 2\.0%, 27 of 30 stocks fell/);
  assert.equal(say(0.1,12,16,1,2),'The PSEi barely moved; under it 12 of 30 stocks rose and 16 fell.');
  assert.equal(say(1,9,9),'','18 stocks are too few');assert.equal(say(null,22,8),'','no day move across a missing close');
  assert.equal(c.pseBreadthLine({asOf:'2026-12-21',dayChangePct:1},{asOf:'2026-12-22'},[]),'');assert.equal(c.pseBreadthLine(null,null,null),'');
});
test('PSE dividend line: against last year, how much was special, and what the price did',()=>{
  const esc=v=>String(v ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;');
  const {context:c}=environment(['jSign','phRet','pseDay','pseDividendLine'],{esc});
  const line=(divYear,payout)=>c.pseDividendLine({divYear,payout}).replace(/<[^>]*>/g,'');
  assert.equal(line({now:1.3,count:5,ret12m:2.03,before:1.25,beforeCount:5,change:4,special:1.15,specialBefore:1.1}),
    'Dividends, 12 months: ₱1.30 a share, up from ₱1.25 · 88% special, which it also paid the year before · price +2.03% over the same time.');
  assert.match(line({now:0.83,count:1,ret12m:-67.65,before:0.86,beforeCount:1,change:-3.49,special:0,specialBefore:0}),/down from ₱0\.86 · price .*67\.65% over the same time, and that fall is what raised the yield\.$/);
  // The dividend fell further than the price: the yield went down.
  const dmc=line({now:0.3,count:1,ret12m:-50,before:1.08,beforeCount:3,change:-72.22,special:0,specialBefore:0.73});
  assert.match(dmc,/down from ₱1\.08 · no special this time \(₱0\.73 the year before\)/);assert.doesNotMatch(dmc,/raised the yield/);
  assert.match(line({now:0,count:0,ret12m:null,before:3.25,beforeCount:3,change:-100,special:0,specialBefore:2}),/: none, after ₱3\.25 a share the 12 months before\.$/);
  assert.match(line({now:9.605,count:2,ret12m:null,special:0}),/no full earlier year to compare/);
  assert.match(line({now:1.14,count:1,ret12m:null,before:0,beforeCount:0,special:0,specialBefore:0}),/none in the 12 months before/);
  assert.match(line({now:3,count:3,ret12m:null,before:2,beforeCount:2,special:0,specialBefore:0}),/₱3\.00 a share in 3 payments, ₱2\.00 in 2 the 12 months before/);
  assert.match(line({now:1.0527,count:4,ret12m:null,before:1.0019,beforeCount:4,change:5.07,special:0,specialBefore:0},{pct:91,cut:'2026-09-30',before:100}),/Paid out about 91% of its distributable income for the quarter to 30 Sep, 100% the quarter before\.$/);
  assert.match(line({now:1.53,count:2,ret12m:null,before:1.54,beforeCount:1,change:-0.65,special:0.43,specialBefore:0}),/₱1\.53 a share, about the same as the ₱1\.54 before · 28% special, none the year before/);
  assert.match(line({now:0.4584,count:4,ret12m:null,before:0.42,beforeCount:4,change:9.14}),/₱0\.4584 a share, up from ₱0\.42\.$/);
  assert.equal(c.pseDividendLine({close:1}),'','nothing before the first run with the history');
});
test('PSE radar: honest verdict from the walk-back, top five as cards, everything ranked, escaped',()=>{
  const esc=v=>String(v ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;');
  const {context:c}=environment(['jSign','phRet','pesoPx','pseDay','pseMonthYear','pseStar','pseRadarVerdict','pseRadarEvidenceHtml','pseRadarCard','pseRadarHtml'],{esc});
  vm.runInContext(html.slice(html.indexOf('var PSE_STATUS = {'),html.indexOf('\n',html.indexOf('var PSE_STATUS = {'))),c);
  vm.runInContext('var PSE_CODE = /^[A-Z0-9]{1,8}$/;',c);
  const buckets=(top,bottom)=>({'80-100':{n:542,avgExcessReturn:top,excessWinRate:46.9},'60-79':{n:1332,avgExcessReturn:0.18,excessWinRate:39.3},'40-59':{n:1454,avgExcessReturn:-0.03,excessWinRate:36.8},'0-39':{n:1419,avgExcessReturn:bottom,excessWinRate:29.2}});
  // The 12 Oct reading: ordered bands, IC about zero.
  const j={byScoreBucket:buckets(0.62,-0.23),informationCoefficient:{meanIC:-0.011,tStatOverlapAdj:-0.14},
    coverage:{firstDate:'2025-12-02',lastDate:'2026-10-09',emitDates:208,effectiveWindows:10.4},journalConfig:{horizonBars:20}};
  assert.match(c.pseRadarVerdict(j).text,/^Not proven on PSE\. .*close to a coin flip\. Use it as a trend screen, not a buy list\.$/);
  assert.match(c.pseRadarVerdict({...j,byScoreBucket:buckets(-0.5,0.4)}).text,/^Not working on PSE/);
  assert.match(c.pseRadarVerdict({...j,informationCoefficient:{meanIC:0.03,tStatOverlapAdj:0.8}}).text,/^Weak evidence on PSE/);
  assert.match(c.pseRadarVerdict({...j,informationCoefficient:{meanIC:0.07,tStatOverlapAdj:2.4}}).text,/^Holding up on PSE so far/);
  const ev=c.pseRadarEvidenceHtml(j);
  assert.match(ev,/Does the score work on PSE\? Not proven on PSE<\/summary>/);
  assert.match(ev,/from Dec 2025 to Oct 2026 \(208 days\)/);assert.match(ev,/only about 10 independent tests/);
  assert.match(ev,/<td>80–100<\/td><td>542<\/td><td><span style="color:var\(--green\)">\+0\.62%<\/span><\/td><td>46\.9%<\/td>/);
  assert.match(ev,/were not fitted to PSE/);
  const sig=(sym,score,status,o)=>Object.assign({symbol:sym,name:sym+' Corp',sector:'Holding firms',score,status,regimeScore:72,relStrength20d:13,entry:40.8,stop:37.94,target:46.52,rr:2,why:'Why <'+sym+'>',invalidation:'Off below 37.94'},o);
  const signals=[sig('AEV',95,'confirmed',{early:true,dataAsOf:'2026-10-09'}),sig('AC',79,'forming'),sig('LTG',68,'forming'),sig('SM',67,'forming'),sig('TEL',63,'forming'),sig('BDO',20,'invalidated',{entry:10,stop:12})];
  const pr={radar:{asOf:'2026-10-12',benchmark:{symbol:'PSE30',ret20:-4.73},regime:{score:25,pse30AboveSma20:false},
    sectors:[{sector:'Property',regimeScore:25},{sector:'Holding firms',regimeScore:72}],signals},journal:j};
  const out=c.pseRadarHtml(pr,{AEV:{}},[{symbol:'AEV',cmpyId:'188'}]);
  assert.match(out,/Scored after the 12 Oct close/);
  assert.match(out,/close Fri 9 Oct/,'older radar inputs display their own date');
  assert.match(out,/PSE30 <b style="color:var\(--red\)">below<\/b> its 20-day/);
  assert.ok(out.indexOf('Holding firms <b>72')<out.indexOf('Property <b>25'),'strongest sector first');
  assert.equal((out.match(/class="card pse-rcard"/g)||[]).length,5,'top five as cards');
  assert.match(out,/#1<\/span><button[^>]*class="pse-star on"[\s\S]*?cmpy_id=188/);
  assert.match(out,/Plan: in near ₱40\.80 · stop ₱37\.94 · target ₱46\.52 \(2:1\)/);
  assert.match(out,/<b style="color:var\(--gold\)">early<\/b>/);
  assert.match(out,/Why &lt;AEV>/);assert.doesNotMatch(out,/Why <AEV>/);
  assert.match(out,/All 6 ranked/);assert.match(out,/6\. BDO/);
  assert.doesNotMatch(c.pseRadarCard(signals[5],6,null,{}),/Plan:/,'no plan when the stop is above the entry');
  assert.equal(c.pseRadarHtml(null,null,[]),'');
});
test('PSE watchlist box suggests as you type: exact code, code prefix, company-name word, then contains',()=>{
  const esc=v=>String(v ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;');
  const {context:c}=environment(['pseSuggestMatches','pseSuggestHtml'],{esc});
  const dir=[{s:'AC',n:'Ayala Corporation',sec:'Holding Firms'},{s:'ACEN',n:'ACEN CORPORATION',sec:'Industrial'},{s:'ALI',n:'Ayala Land, Inc.',sec:'Property'},
    {s:'ALLHC',n:'AyalaLand Logistics Holdings Corp.',sec:'Property'},{s:'BDO',n:'BDO Unibank, Inc.',sec:'Financials'},{s:'JFC',n:'Jollibee Foods Corporation',sec:'Industrial'},
    {s:'MREIT',n:'MREIT, Inc.',sec:'Property'},{s:'RCR',n:'RL Commercial REIT, Inc.',sec:'Property'},{s:'X<',n:'<b>Bad</b>',sec:'?'}];
  const syms=q=>Array.from(c.pseSuggestMatches(dir,q,null,8),m=>m.s);
  assert.deepEqual(syms('ac'),['AC','ACEN'],'exact code first, then codes starting with it');
  assert.deepEqual(syms('jol'),['JFC'],'a company-name word');
  assert.deepEqual(syms('ayala'),['AC','ALI','ALLHC'],'every company with a word starting "ayala", shortest code first');
  assert.deepEqual(syms('reit'),['RCR','MREIT'],'a name with the word REIT before a code that only contains it');
  assert.deepEqual(syms('nibank'),['BDO'],'two or more letters can match inside a name');
  assert.deepEqual(syms('  '),[]);assert.equal(c.pseSuggestMatches(null,'bdo',null,8).length,0);
  assert.equal(c.pseSuggestMatches(dir,'a',null,2).length,2,'capped');
  const m=c.pseSuggestMatches(dir,'bdo',{BDO:{}},8);
  assert.equal(m[0].watching,true);
  const h=c.pseSuggestHtml(m.concat([{s:'JFC',n:'Jollibee <Foods>',sec:'Industrial',watching:false}]),1);
  assert.match(h,/id="pse-sug-0" class="pse-sug" aria-selected="false"[^>]*onclick="pseSuggestPick\('BDO'\)"><b>BDO<\/b>/);
  assert.match(h,/★ following/);
  assert.match(h,/class="pse-sug active" aria-selected="true"/);
  assert.match(h,/Jollibee &lt;Foods>/);assert.doesNotMatch(h,/<Foods>/);
});

test('PSE paper saving preserves failed drafts, reuses the save identifier and prevents double submissions',async()=>{
  const calls=[];let fail=true,release;
  const {context:c,element}=environment(['pseDraftInput','pseCommitPick'],{pseRender:()=>{},pseReloadPaper:()=>{},
    _firebaseUid:'u1',_psePaperUid:'u1',_pseSessionEpoch:1,_psePaperLoadToken:0,_psePaper:[],_psePaperBusy:false,
    _pseDraft:{symbol:'BDO',requestId:'stable-save-id',company:{priceDate:'2026-10-12',price:112,checkedAt:'2026-10-13T01:00:00Z'}},
    fbRecordPsePaper:async input=>{calls.push(input);if(fail)throw Error('uncertain connection');await new Promise(r=>{release=r;});return {id:'stable-save-id',pick:{symbol:'BDO'}};}});
  vm.runInContext(readFileSync(new URL('../lib/pse-research-core.js',import.meta.url),'utf8'),c);
  for(const [id,value] of Object.entries({'pse-pick-approach':'quality','pse-pick-horizon':'20','pse-pick-thesis':'Recurring earnings support the valuation.',
    'pse-pick-invalidation':'Credit costs rise and profit declines.','pse-pick-fee':'0.3','pse-pick-slip':'0.1'}))element(id).value=value;
  await c.pseCommitPick();assert.match(c._pseDraft.status,/Could not confirm/);assert.equal(c._pseDraft.requestId,'stable-save-id');assert.equal(c._psePaperBusy,false);
  fail=false;const saving=c.pseCommitPick();await c.pseCommitPick();assert.equal(calls.length,2);assert.equal(calls[1].requestId,calls[0].requestId);
  release();await saving;assert.equal(c._pseDraft,null);assert.equal(c._psePaper.length,1);assert.equal(c._psePaperBusy,false);
});
test('PSE loads the shared tab without waiting for paper history and discards history from a previous account',async()=>{
  let release;const {context:c}=environment(['renderPh'],{pseRender:()=>{},_firebaseUid:'u1',_psePaperUid:null,_pseSessionEpoch:0,_psePaperLoadToken:0,
    _pseDir:[],fbLoadPh:async()=>({index:{close:5700},board:[]}),fbLoadPseResearch:async()=>({companies:[]}),fbLoadPsePaper:()=>new Promise(r=>{release=r;})});
  await c.renderPh();assert.equal(c._pseDoc.index.close,5700);assert.match(c._psePaperError,/Loading/);
  c._firebaseUid='u2';release({picks:[{id:'private-old-pick'}]});await Promise.resolve();await Promise.resolve();assert.equal(c._psePaper.length,0);
});
test('PSE session reset clears private drafts, paper history and pending load generations',()=>{
  const {context:c,element}=environment(['resetPseResearch'],{_pseSessionEpoch:0,_psePaperLoadToken:0,_pseDraft:{thesis:'private'},_psePaper:[{id:'private'}],_psePaperUid:'u1'});
  c.resetPseResearch();assert.equal(c._pseDraft,null);assert.equal(c._psePaper.length,0);assert.equal(c._psePaperUid,null);assert.equal(c._pseSessionEpoch,1);
  assert.match(element('pse-out').innerHTML,/Sign in/);assert.ok(html.includes('if (window.resetPseResearch) window.resetPseResearch();'));
});

test('tennis flags a clear ranking upset ahead of long matches; NBA preseason note names the opener',()=>{
  const {context}=environment(['tennisNotable','sportsPhaseNote','sportsDate'],{esc:escHtml});
  const m=(w,l,sets)=>({status:'FINISHED',players:[{name:'W',winner:true,rank:w,sets:sets||[{g:7},{g:7}]},{name:'L',rank:l,sets:sets||[{g:5},{g:6}]}]});
  assert.equal(context.tennisNotable(m(39,3),3).txt,'Upset · #39 beat #3');
  assert.equal(context.tennisNotable(m(56,4),3).txt,'Upset · #56 beat #4');
  assert.equal(context.tennisNotable(m(43,12,[{g:3},{g:7},{g:6}]),3).txt,'Upset · #43 beat #12');
  assert.equal(context.tennisNotable(m(18,14),3),null);
  assert.equal(context.tennisNotable(m(26,10,[{g:7},{g:4},{g:7}]),3).txt,'Upset · #26 beat #10');
  assert.equal(context.tennisNotable(m(18,14,[{g:7},{g:4},{g:7}]),3).txt,'Final-set decider');
  const note=context.sportsPhaseNote({phase:'preseason',upcoming:[{utcDate:'2026-10-13T00:00:00Z',stage:'preseason'}],
    matches:[{utcDate:'2026-10-22T00:00:00Z',stage:'regular-season'},{utcDate:'2026-10-21T23:30:00Z',stage:'regular-season'},{utcDate:'2026-10-13T00:00:00Z',stage:'preseason'}]},'nba');
  assert.ok(note.includes('exhibition games and reset on opening night (22 Oct, 07:30 PHT)'));assert.doesNotMatch(note,/last completed season/);
});

test('the tennis record says how many picks a withdrawal closed', () => {
  const r = environment(['tennisJournalHtml', 'jTile'], {esc: escHtml, SportsTrust: {tag: (x) => x}}).context.tennisJournalHtml, j = {resolved: 342, pending: 10, accuracy: 60, byTag: [], recent: []};
  assert.match(r({...j, notPlayed: 7}), /7 picks are excluded after a change of players\./);
  assert.match(r({...j, notPlayed: 1}), /1 pick is excluded/);
  assert.doesNotMatch(r({...j, notPlayed: 0}) + r(j), /withdrew/);
});
test('Your players: live, next with the model side, recent results and record, escaped',()=>{
  const {context}=environment(['tennisFollowedHtml','tennisRankTxt','sportsDate','sportsDateOnly'],{esc:escHtml});
  const html=context.tennisFollowedHtml([{name:'Alexandra Eala',tour:'WTA',rank:19,filipino:true,record:{won:24,lost:12},form:'LLLWW',
    next:{round:'Round 2',opponent:'Iva <Jovic>',oppRank:11,event:'Japan Open',tier:'500',date:new Date(Date.now()+3600000).toISOString(),proj:{pct:42,tag:'Lean'}},
    recent:[{won:false,round:'Round 1',event:'Wuhan Open',tier:'1000',opponent:'Shi Han',score:'4-6 6-3 6-3',date:'2026-10-12T13:05:00Z'}]}]);
  assert.match(html,/🇵🇭 Alexandra Eala/);assert.match(html,/WTA · #19 · 24–12 in the last 5 months · form L L L W W/);
  assert.ok(html.includes('Round 2 vs Iva &lt;Jovic> (#11) · Japan Open (500)'));assert.doesNotMatch(html,/<Jovic/);assert.match(html,/model favours opponent 58%/);
  assert.match(html,/lost to Shi Han 4-6 6-3 6-3/);
  assert.match(context.tennisFollowedHtml([{name:'A',recent:[]}]),/No match scheduled yet/);
  assert.equal(context.tennisFollowedHtml([]),'');
  // Between events the last champion leads, until the next one is two days off.
  const view=environment(['tennisTierView','tennisSoon','tennisTourAvail','sportsDate','sportsDateOnly'],{esc:escHtml,tennisEvent:null,tennisTour:'men',tennisNotableStrip:()=>'',tennisBracket:()=>''}).context.tennisTierView;
  const tier=(days)=>({current:{id:'b',name:'Brisbane',status:'upcoming',countdownDays:days,startDate:'2027-01-03T05:00:00Z'},recent:[{id:'a',name:'Basel',status:'completed'}]}),open=(html)=>/sports-tennis-name">([^<]+)</.exec(html)[1];
  assert.equal(open(view(tier(9))),'Basel');assert.equal(open(view(tier(2))),'Brisbane');assert.match(view(tier(2)),/in 2 days/);
  assert.match(view(tier(0)),/<span>starting<\/span>[\s\S]*sports-tennis-when">Starting</);
  // Ranks kept from an earlier day say so; a page saved before this has no note.
  const r=environment(['tennisRanksNote','shortDayLabel'],{esc:escHtml}).context.tennisRanksNote,T='2027-01-01T05:00:00.000Z',s=(state)=>({state,asOf:T});
  assert.match(r({atp:s('kept'),wta:s('kept')}),/ESPN is not sending player rankings\. Ranks and picks here use the last ones it sent, on [^<]*1 Jan[^<]*\.</);
  assert.match(r({atp:s('live'),wta:s('none')}),/No women’s ranks or new picks: ESPN has sent no usable rankings since [^<]*1 Jan[^<]*\.</);
  assert.equal(r({atp:s('live'),wta:s('live')}),'');assert.equal(r(undefined),'');
  assert.ok(!r({atp:{state:'none',asOf:''},wta:{state:'none',asOf:''}}).includes('since'));
});

test('NBA cards lead with the bookmaker favourite and the move since open, never the model gap; the journal compares both',()=>{
  const {context}=environment(['sportsMarketHtml','sportsBookFavourite','sportsConfidentCalls','sportsShortTeam','nbaJournalHtml','jTile','sportsDate','sportsDateOnly'],{esc:escHtml,uiIcon:()=>''});
  const now=Date.now(),at=h=>new Date(now+h*3600000).toISOString(),mod={generatedAt:at(-1)};
  const g={home:'Orlando Magic',away:'Atlanta Hawks',status:'SCHEDULED',utcDate:at(3),market:{observedAt:at(-1),provider:'Draft Kings',details:'ORL -2.5',total:233.5,pHome:0.551,pHomeOpen:0.5},edge:{gap:11,side:'Orlando Magic',size:11}};
  const h=context.sportsMarketHtml(g,mod);
  assert.ok(h.includes('Draft Kings: ORL -2.5 · O/U 233.5 · Magic 55% · Hawks 45% · moved Magic +5 since open'));
  assert.ok(h.indexOf('Bookmaker favours Orlando Magic 55%')<h.indexOf('Draft Kings:'));assert.doesNotMatch(h,/Difference from bookmaker|model/);
  assert.match(context.sportsMarketHtml({...g,market:{observedAt:at(-1),pHome:.31}},mod),/Bookmaker favours Atlanta Hawks 69%/);
  assert.match(context.sportsMarketHtml({...g,market:{observedAt:at(-1),pHome:.502}},mod),/Bookmaker favours Orlando Magic 50.2%/);
  assert.doesNotMatch(context.sportsMarketHtml({...g,market:{provider:'X',spreadHome:-2,details:'ORL -2'}}),/favours|even/);
  assert.match(context.sportsMarketHtml({...g,market:{observedAt:at(-1),pHome:.5}},mod),/Bookmaker: even/);
  for(const change of [{status:'LIVE'},{utcDate:at(-.5)},{market:{pHome:.8}},{market:{pHome:.8,observedAt:at(4)}}]){
    assert.equal(context.sportsMarketHtml({...g,...change},mod),'');
    assert.equal(context.sportsConfidentCalls([{...g,...change}],mod),'');
  }
  assert.equal(context.sportsMarketHtml(g,{...mod,fallback:true}),'');
  assert.equal(context.sportsMarketHtml(g,{generatedAt:at(-25)}),'');
  // The strip above the games: the bookmaker's 65%+ favourites; the model only when no game has odds.
  const u=(home,pHome,more)=>({home,away:'Z',status:'SCHEDULED',utcDate:at(3),market:pHome==null?null:{pHome,observedAt:at(-1)},projection:{favorite:'Z',tag:'Strong lean',probs:{home:.2,away:.8}},...more});
  const strip=context.sportsConfidentCalls([u('A',.78),u('B',.6),u('C',.3),u('D',null),u('E',.9,{status:'LIVE'})],mod);
  assert.match(strip,/clear favourites: <b>A<\/b> 78% · <b>Z<\/b> 70%<\/div>/);
  assert.equal(context.sportsConfidentCalls([u('B',.6)],mod),'');
  assert.equal(context.sportsMarketHtml({home:'A',away:'B'}),'');
  const j=context.nbaJournalHtml({resolved:3,pending:1,accuracy:67,decisiveAccuracy:50,brier:0.2,brierSkill:0.05,market:{n:3,modelBrier:0.24,marketBrier:0.2}});
  assert.ok(j.includes('model Brier 0.24, last observed pre-tip quote 0.2 (lower is better). Too few matched games to assess reliability.'));
  assert.doesNotMatch(j,/undefined|NaN|Last forecast/,'a feed from before the game-day figures');
  const full={resolved:458,accuracy:61,brier:.2358,market:{n:439,modelBrier:.2349,marketBrier:.2055,modelCorrect:268,marketCorrect:303},gameDay:{n:439,picks:348,correct:232,firstCorrect:216,quoted:348,marketCorrect:248,brier:.2235}};
  const f=context.nbaJournalHtml(full);
  assert.match(f,/232\/348/);
  assert.doesNotMatch(f,/248|303/,'legacy stats cannot establish simultaneous quotes or exclude even prices');
  const paired=context.nbaJournalHtml({...full,market:{...full.market,favorites:438},gameDay:{...full.gameDay,quoted:345,paired:{n:439,firstCorrect:216,formCorrect:231,firstBrier:.2349,formBrier:.2235,marketBrier:.2055}}});
  assert.match(paired,/231\/345/);assert.match(paired,/248\/345/);assert.match(paired,/303\/438/);
  const only=context.nbaJournalHtml({resolved:0,gameDay:{n:1,picks:0,brier:.245}});
  assert.match(only,/Brier 0.245/);
  // Two plain lines and the main figures first; the statistics wait behind one line.
  const [shown,folded]=paired.split('<details class="sports-more">');
  assert.match(shown,/our model picked the winner in 231 of 345 games \(67%\)\. The bookmaker’s favourite won 248 \(72%\)\./);
  assert.match(shown,/first pick, often made weeks earlier, was right in 216 of the same games \(63%\)\./);
  assert.ok(shown.indexOf('First-pick hit rate')>0);assert.doesNotMatch(shown,/log loss|Matched Brier|skill/i);
  assert.match(folded,/Matched Brier/);assert.match(folded,/Model vs bookmaker/);
  assert.match(f.split('<details')[0],/232 of 348 games \(67%\)\.<\/div>/,'an older feed names no bookmaker in the lines');
  assert.doesNotMatch(context.nbaJournalHtml({resolved:0}),/details|undefined|NaN/,'nothing to fold, no empty line');
});

test('NBA league leaders: season named, last season says when the new one starts, followed teams in gold, moves noted',()=>{
  const {context}=environment(['nbaLeadersHtml','nbaLeadersCount','nbaLeaderValue','sportsFollowed','sportsFollowKey','sportsTeamKey','sportsDate','sportsDateOnly'],{esc:escHtml});
  const lal={abbr:'LAL',name:'Los Angeles Lakers'},mil={abbr:'MIL',name:'Milwaukee Bucks'},mia={abbr:'MIA',name:'Miami Heat'};
  const leaders={season:'2025-26',final:true,checkedAt:'2026-10-18T05:48:00Z',categories:[
    {key:'pointsPerGame',label:'Points',unit:'PPG',pct:false,leaders:[{rank:1,player:'Luka Doncic',teams:[lal],now:null,value:33.5},{rank:2,player:'Giannis Antetokounmpo',teams:[mil],now:mia,value:30}]},
    {key:'fieldGoalPercentage',label:'Field goal %',unit:'FG%',pct:true,leaders:[{rank:1,player:'Rudy Gobert',teams:[{abbr:'MIN',name:'Minnesota Timberwolves'}],now:null,value:68.2}]}]};
  const mod={watchlist:[{team:'Los Angeles Lakers'}],leaders,matches:[{stage:'regular-season',utcDate:'2026-10-20T23:30:00Z',status:'SCHEDULED'},{stage:'preseason',utcDate:'2026-10-02T00:00:00Z',status:'FINISHED'}]};
  const before=Date.parse('2026-10-18T06:00:00Z');
  const h=context.nbaLeadersHtml(mod,before);
  assert.equal(context.nbaLeadersCount(leaders),'2025-26 final');
  assert.match(h,/Regular-season final leaders \(2025-26\)\. The new season's leaders replace them once games are played; opening night is 21 Oct\./);
  assert.match(h,/<li class="top mine">.*Luka Doncic.*LAL.*33\.5<\/span>/);
  assert.match(h,/Giannis Antetokounmpo<span class="nba-leader-team">MIL · now MIA<\/span><\/span><span class="nba-leader-val">30\.0</);
  assert.match(h,/68\.2%/);
  assert.match(h,/Gold names play for a team you follow\./);
  assert.match(context.nbaLeadersHtml(mod,Date.parse('2026-10-22T00:00:00Z')),/The new season has started; ESPN has not published its leaders yet\./);
  const early=context.nbaLeadersHtml({...mod,leaders:{...leaders,season:'2026-27',final:false,teamGames:2}},before);
  assert.match(early,/Early: about 2 games per team/);
  assert.equal(context.nbaLeadersCount({...leaders,final:false}),'2025-26 so far');
  assert.doesNotMatch(context.nbaLeadersHtml({...mod,watchlist:[]},before),/Gold names/);
  assert.match(context.nbaLeadersHtml({}),/not available on this refresh/);
});

test('Boxing & UFC: cards with prelims folded, Filipino fighters first, upsets named with their pre-fight chance',()=>{
  const {context}=environment(['sportsCombatHtml','combatFightHtml','combatResultHtml','sportsFreshnessHtml','sportsDate','sportsDateOnly'],{esc:escHtml});
  const f=(id,a,b,pa,seg,extra)=>Object.assign({id,sport:'ufc',bout:a+' vs. '+b,card:'UFC 333',weightClass:'Bantamweight',segment:seg,date:'2026-10-24T14:00:00Z',fighters:[{name:a,pct:pa},{name:b,pct:pa==null?null:100-pa}],status:'upcoming',url:'https://polymarket.com/event/x'},extra||{});
  const html=context.sportsCombatHtml({title:'Boxing & UFC',phase:'fights ahead',cards:[{name:'UFC 333',date:'2026-10-24T14:00:00Z',fights:[f('1','Merab Dvalishvili','Petr <Yan>',39,'Main Card'),f('2','A','B',null,'Prelims')]}],
    boxing:[f('3','Jerwin Ancajas','Someone',62,'',{sport:'boxing',filipino:true,card:''})],
    results:[{settlementConfirmed:true,winner:'Payton Talbott',loser:'Deiveson Figueiredo',winnerPct:30,card:'UFC 332',date:'2026-10-04T02:00:00Z'},{settlementConfirmed:true,winner:'X',loser:'Y',winnerPct:null}],record:{scored:5,favouritesWon:3,brier:0.21}});
  assert.ok(html.indexOf('Filipino fighters')<html.indexOf('UFC 333 · '));
  assert.ok(html.includes('39% · 61%'));assert.doesNotMatch(html,/<Yan>/);
  assert.ok(html.includes('<details><summary class="sports-change-detail">Prelims · 1 fight</summary>'));assert.ok(html.includes('no real market yet'));
  assert.ok(html.includes('upset: won as a 30% underdog'));assert.ok(html.includes('pre-fight chance not recorded'));
  assert.ok(html.includes('Favourites won 3 of 5 fights with a recorded pre-fight price (Brier 0.21, 0.25 = coin flip).'));
  assert.ok(html.includes('rel="noopener noreferrer">Polymarket ↗</a>'));
});

test('sports digest: next 24 hours for followed teams, players and fight cards; your results before upsets; no model gaps',()=>{
  const names=['sportsDigestHtml','sportsDigestItems','sportsFollowed','sportsFollowKey','sportsIsFollowedMatch','sportsTeamKey','sportsShortTeam','sportsDate','tennisRankTxt','tennisNotable'];
  const {context}=environment(names,{esc:escHtml,localStorage:{getItem:()=>null,setItem:()=>{}}});
  const now=Date.parse('2026-10-13T06:00:00Z');
  const d={modules:{
    nba:{watchlist:[{team:'Los Angeles Lakers'}],matches:[
      {id:'1',status:'SCHEDULED',stage:'regular-season',home:'Los Angeles Lakers',away:'Golden State Warriors',utcDate:'2026-10-14T02:00:00Z',market:{pHome:0.551,observedAt:'2026-10-13T05:00:00Z',details:'LAL -2.5'},edge:{size:7,side:'Golden State Warriors'}},
      {id:'2',status:'FINISHED',stage:'preseason',home:'Los Angeles Lakers',away:'Utah Jazz',utcDate:'2026-10-13T01:00:00Z',score:{home:109,away:119}},
      {id:'3',status:'SCHEDULED',stage:'regular-season',home:'Boston Celtics',away:'Miami Heat',utcDate:'2026-10-14T00:00:00Z',edge:{size:4,side:'Miami Heat'}}]},
    tennis:{followed:[{name:'Alexandra Eala',filipino:true,recent:[{won:false,opponent:'Shi Han',score:'4-6 6-3 6-3',date:'2026-10-12T13:05:00Z',event:'Wuhan Open',round:'Round 1'}]}],
      tiers:{masters:{live:[{id:'s',name:'Shanghai',draws:{men:{rounds:[{name:'Round 3',matches:[
        {status:'FINISHED',date:'2026-10-12T10:00:00Z',players:[{name:'Zizou Bergs',winner:true,rank:39},{name:'Carlos Alcaraz',rank:3}]},
        {status:'FINISHED',date:'2026-10-12T11:00:00Z',players:[{name:'Botic',winner:true,rank:41},{name:'Fils',rank:11}]}]}]}}}]}}},
    combat:{cards:[{name:'UFC Fight Night',date:'2026-10-13T21:00:00Z',fights:[{fighters:[{name:'Malott',pct:53},{name:'Buckley',pct:47}]}]}],boxing:[],
      results:[{settlementConfirmed:true,winner:'Talbott',loser:'Figueiredo',winnerPct:30,date:'2026-10-12T02:00:00Z',card:'UFC 332'}]}}};
  Object.values(d.modules).forEach(function(m){m.generatedAt='2026-10-13T05:00:00Z';m.refreshStatus='ok';m.staleAfterHours=12;});
  const h=context.sportsDigestHtml(d,now);
  assert.ok(h.includes('Golden State Warriors at Los Angeles Lakers'));assert.ok(h.includes('Lakers 55% · Warriors 45% (LAL -2.5)'));
  assert.ok(h.includes('UFC Fight Night: Malott 53% vs Buckley 47%'));
  assert.ok(h.includes('Utah Jazz beat Los Angeles Lakers 119-109 (preseason)'));
  assert.ok(h.indexOf('Alexandra Eala lost to Shi Han')<h.indexOf('Zizou Bergs beat Carlos Alcaraz'));
  assert.ok(h.indexOf('Zizou Bergs')<h.indexOf('Botic beat Fils'));
  assert.ok(h.includes('Talbott beat Figueiredo as a 30% underdog'));
  assert.doesNotMatch(h,/Difference from bookmaker|model \+/);
  assert.doesNotMatch(h,/Boston Celtics/);
  assert.ok(context.sportsDigestHtml({modules:{}},now).includes('Nothing on for your teams'));
});

test('digest dates every source and never promotes retained scores or probabilities as current',()=>{
  const names=['sportsDigestHtml','sportsDigestItems','sportsFollowed','sportsFollowKey','sportsIsFollowedMatch','sportsTeamKey','sportsShortTeam','sportsDate','tennisRankTxt','tennisNotable'];
  const {context:c}=environment(names,{esc:escHtml,localStorage:{getItem:()=>null,setItem:()=>{}}});
  const now=Date.parse('2026-10-13T06:00:00Z'),checked='2026-10-13T05:55:00Z';
  const nba={generatedAt:checked,watchlist:[{team:'H'}],projectionJournal:{resolved:12},matches:[{home:'H',away:'A',status:'SCHEDULED',utcDate:'2026-10-14T01:00:00Z',market:{pHome:.7,observedAt:checked},edge:{size:8,side:'H'}}]};
  const tennis={generatedAt:checked,followed:[{name:'Player',live:{date:'2026-10-13T05:00:00Z',opponent:'Opponent',score:'6-4',event:'Open',round:'R1'}}]};
  const d={modules:{nba,tennis}};
  const fresh=c.sportsDigestHtml(d,now);assert.match(fresh,/>LIVE</);assert.match(fresh,/checked/);assert.match(fresh,/H 70% · A 30%/);
  const old=c.sportsDigestHtml({modules:{nba:{...nba,fallback:true},tennis:{...tennis,generatedAt:'2026-10-12T00:00:00Z'}}},now);
  assert.doesNotMatch(old,/>LIVE<|70%|Difference from bookmaker/);assert.match(old,/LAST SEEN/);assert.match(old,/last reported score 6-4/);assert.match(old,/retained snapshot/);assert.match(old,/stale or unverified/);
  const aged=c.sportsDigestHtml({modules:{tennis:{...tennis,generatedAt:'2026-10-13T05:00:00Z'}}},now);assert.doesNotMatch(aged,/>LIVE</);assert.match(aged,/not a live update/);
});
// 28 Nov 2026: tennis between seasons, and the NBA Cup knockouts for every team.
test('the digest shows NBA Cup knockout games for any team, and the tennis season ahead while nothing is on',()=>{
  const names=['sportsDigestHtml','sportsDigestItems','sportsFollowed','sportsFollowKey','sportsIsFollowedMatch','sportsTeamKey','sportsShortTeam','sportsDate','tennisRankTxt','tennisNotable'];
  const {context:c}=environment(names,{esc:escHtml,Intl,localStorage:{getItem:()=>null,setItem:()=>{}}});
  const now=Date.parse('2026-12-08T04:00:00Z'),checked='2026-12-08T03:55:00Z';
  const nba={generatedAt:checked,refreshStatus:'ok',staleAfterHours:12,watchlist:[{team:'Los Angeles Lakers'}],matches:[
    {home:'TBD',away:'TBD',status:'SCHEDULED',utcDate:'2026-12-08T05:00:00Z',roundLabel:'NBA Cup - Semifinals',round:'league-semifinals'},
    {home:'Orlando Magic',away:'New York Knicks',status:'FINISHED',utcDate:'2026-12-07T01:00:00Z',score:{home:101,away:110},roundLabel:'NBA Cup - Quarterfinals'},
    {home:'Los Angeles Lakers',away:'Phoenix Suns',status:'SCHEDULED',utcDate:'2026-12-08T10:00:00Z',roundLabel:'NBA Cup - Quarterfinals'},
    {home:'Boston Celtics',away:'Miami Heat',status:'SCHEDULED',utcDate:'2026-12-08T11:00:00Z',roundLabel:''}]};
  const tennis={generatedAt:checked,refreshStatus:'ok',staleAfterHours:12,tiers:{
    tour500:{current:{name:'Brisbane International',startDate:'2027-01-01T05:00Z'},live:[]},
    slam:{current:{name:'Australian Open',startDate:'2027-01-10T05:00Z'},live:[]},
    masters:{current:{name:'Qatar Ladies Open',startDate:'2027-02-05T05:00Z'},live:[]}},
    followed:[{name:'Alexandra Eala',filipino:true,rank:15,recent:[{event:'Hong Kong Open',round:'Final',won:false,date:'2026-11-08T08:05Z',opponent:'Claire Liu'}]}]};
  const x=c.sportsDigestItems({modules:{nba,tennis}},now);
  assert.deepEqual([...x.today.map(r=>r.tag+' '+r.text)],['NBA CUP NBA Cup semifinal: teams to be decided','NBA CUP NBA Cup quarterfinal: Phoenix Suns at Los Angeles Lakers'],
    'a knockout game for any team, a followed team once and as a Cup game; an ordinary game of a team he does not follow is left out');
  assert.equal(x.overnight[0].text,'NBA Cup quarterfinal: New York Knicks beat Orlando Magic 110-101');
  assert.deepEqual([...x.season.map(r=>r.text)],['Next: Brisbane International, Fri 1 Jan · Australian Open in 34 days (Sun 10 Jan)','🇵🇭 Alexandra Eala · world no. 15 · last played Hong Kong Open, Final (lost)']);
  assert.match(c.sportsDigestHtml({modules:{nba,tennis}},now),/Coming up/);
  // The glance strip reads today: the semifinal is on it.
  vm.runInContext(readFileSync(new URL('../lib/glance-core.js',import.meta.url),'utf8'),c);
  assert.match(c.GlanceCore.sportsLine(x.today,now).text,/NBA Cup semifinal: teams to be decided/);
  // A player with a match coming, or an event on, and there is no off-season line.
  const on={...tennis,followed:[{...tennis.followed[0],next:{date:'2026-12-08T09:00:00Z',opponent:'X',event:'Exhibition',round:'R1'}}]};
  assert.deepEqual([...c.sportsDigestItems({modules:{tennis:on}},now).season],[]);
  const soon=c.sportsDigestItems({modules:{tennis}},Date.parse('2026-12-31T00:00:00Z'));
  assert.deepEqual([...soon.season],[],'within two days of the next event: the event itself takes over');
});
test('combat unresolved and no-winner outcomes never appear as wins or accuracy hits',()=>{
  const {context:c}=environment(['combatResultHtml'],{esc:escHtml});
  assert.match(c.combatResultHtml({bout:'A vs B',winner:'A'}),/Settlement unverified/);
  assert.doesNotMatch(c.combatResultHtml({bout:'A vs B',winner:'A'}),/beat/);
  assert.match(c.combatResultHtml({bout:'A vs B',void:true,settlementConfirmed:true}),/not scored/);
});

test('Markets: each panel card says its numbers in plain words, and one glossary explains the terms',()=>{
  const {context}=environment(['miroPanelPlain','miroHowToHtml','miroPct','miroVerdict'],{esc:escHtml});
  const m={impliedYes:0.625,panelProb:0.088,haircutProb:0.323,panelN:5,panelDispersion:0.025,edge:0.292,edgeSide:'NO',gate:'GO',yesBid:0.62,yesAsk:0.63,spread:0.01};
  const h=context.miroPanelPlain(m);
  assert.ok(h.includes('Traders price YES at <b>62.5%</b>. Our 5 AI readers, who never see that price, put it at <b>8.8%</b> (they disagree by about ±2.5 pts).'));
  assert.ok(h.includes('<b>32.3%</b> is our working estimate.'));assert.ok(h.includes('That makes NO look cheap by about <b>29.2 pts</b> after trading costs.'));
  assert.ok(h.includes('Worth a closer look, not a bet'));
  assert.ok(context.miroPanelPlain({...m,gate:'NO-GO',gateReason:'wide-spread'}).includes('not flagged because wide spread.'));
  assert.ok(context.miroPanelPlain({...m,edge:-0.01}).includes('no meaningful gap'));
  assert.ok(context.miroPanelPlain({...m,edge:0.01,gate:'NO-GO',gateReason:'no-edge'}).includes('a gap of only 1.0 pts, too small to matter.'));
  assert.equal(context.miroPanelPlain({impliedYes:0.5}),'');
  const g=context.miroHowToHtml();assert.match(g,/How to read a market card/);assert.match(g,/haircut/);assert.match(g,/est. edge after costs/);
});

test('Markets model contest: shadow reads shown but never used, and the contest scored after the haircut beside the price',()=>{
  const {context}=environment(['miroPanelPlain','miroPct','miroVerdict','miroModelName','miroContestHtml','miroContestDates'],{esc:escHtml});
  const m={impliedYes:0.625,panelProb:0.104,haircutProb:0.33,panelN:5,edge:0.28,edgeSide:'NO',gate:'GO',yesBid:0.62,yesAsk:0.63,spread:0.01,
    panelRead:{shadow:{'claude-sonnet-5-5':[0.2,0.2,0.2],'claude-fable-5-1':[0.18,0.25,0.2]}}};
  const h=context.miroPanelPlain(m);
  assert.ok(h.includes('Other models on the same facts, not used for this card: Claude Sonnet 5.5 20.0%, Claude Fable 5.1 21.0%.'));
  assert.equal(context.miroModelName('claude-fable-5-1'),'Claude Fable 5.1');
  const open=context.miroContestHtml({nOpen:7,nResolved:0,live:'claude-haiku-5-5',models:[]});
  assert.ok(open.includes('7 markets locked for Claude Haiku 5.5 (live)'));
  const done=context.miroContestHtml({nOpen:5,nResolved:2,live:'claude-haiku-5-5',models:[
    {model:'claude-haiku-5-5',n:2,brierCut:0.3,brierPrice:0.2},{model:'claude-fable-5-1',n:2,brierCut:0.18,brierPrice:0.2}]});
  assert.ok(done.indexOf('Claude Fable 5.1 0.18 vs price 0.2 on 2')<done.indexOf('Claude Haiku 5.5 (live) 0.3'));
  assert.ok(done.includes('Under 20 resolved, this is not yet a basis for switching.'));
  assert.equal(context.miroContestHtml(null),'');
  // Its end date (17 Oct 2026): when it stops taking markets, when the open ones close, and what 7 markets can show.
  const dated=context.miroContestHtml({nOpen:7,nResolved:0,live:'claude-haiku-5-5',models:[],closesToNewAfter:'2026-12-31',openMarketsCloseBy:'2027-01-31'});
  assert.ok(dated.includes('No new markets join after 31 Dec 2026. The open markets close by 31 Jan 2027, so results arrive as they resolve. With 7 markets it can show a lean, not settle a switch (that needs about 20).'),dated);
  assert.ok(!open.includes('No new markets join'),'an older record without the dates says nothing about them');
});
// Your Scout tab in Search (18 Oct): the records Ask reads, built in the page;
// a title word finds a saved event, and a Scout result opens on its row.
test('Search reads your Scout tab and a Scout result opens on its row',async()=>{
  const calls=[];
  const {context}=environment(['scoutSearchRecords','openScoutRecord','openIndexedIntelligenceItem'],{URL,Intl,
    switchPage:page=>{calls.push('page:'+page);return Promise.resolve();},showToast:msg=>calls.push('toast:'+msg)});
  context.document.querySelector=()=>null;
  ['daybook-calendar-core','flights-core','scout-core','life-records-core','intelligence-search-core'].forEach(f=>vm.runInContext(readFileSync(new URL('../lib/'+f+'.js',import.meta.url),'utf8'),context));
  const S=context.ScoutCore,cal={source:'anziif-webinars',organizer:'ANZIIF',title:'Claims inflation outlook',url:'https://anziif.com/w1',start:'2099-11-12',end:'2099-11-12',time:'12:00',zone:'AEDT',format:'online',location:'Online'};
  const id=S.calendarId(cal),data={feed:null,choices:{[id]:{item:S.calendarItem(cal),saved:true}},calendar:{items:{[id]:Object.assign({id},cal)},sources:[]},cpe:null};
  const rows=context.scoutSearchRecords(data),row=rows.find(r=>r.id==='scout:cal:'+id);
  assert.ok(row && row.source==='Scout' && row.page==='scout' && row.ref===id && row.detail.includes('you saved it'),JSON.stringify(row));
  assert.ok(rows.some(r=>r.id==='scout:overview') && rows.some(r=>r.id==='scout:month:2099-11'));
  assert.equal(context.scoutSearchRecords({feed:null,choices:{},calendar:null,cpe:null}).length,0,'nothing on Scout, nothing in Search');
  assert.equal(context.scoutSearchRecords(null).length,0);
  const Core=context.IntelligenceSearchCore,hits=Core.search(Core.buildIndex({records:rows}),'inflation',{limit:5});
  assert.equal(hits[0].id,'scout:cal:'+id,'a word in its title finds the saved event first');
  let opened;context.openScoutItem=ref=>{opened=ref;return ref===id;};
  await context.openIndexedIntelligenceItem(hits[0]);assert.equal(opened,id);
  await context.openIndexedIntelligenceItem({source:'Scout',ref:'gone'});
  assert.deepEqual(calls,['page:scout','page:scout','toast:Scout opened. That item is not on the page any more.']);
});
// The 05:40 build (functions/morning-briefing.js) saves builtBy:'schedule'. The
// banner says it was built for him, and once today's briefing is showing the
// button rebuilds it.
test('a briefing built at 05:40 says so, and the button then reads Rebuild', () => {
  const {context,element}=environment(['autoLoadNote','todayBriefingShown','setGenerateLabel','getTodayBriefingDateLabel']);
  const saved=Date.parse('2026-11-01T21:43:00Z'); // 05:43 in Manila on 2 Nov
  assert.equal(context.autoLoadNote({builtBy:'schedule',saved}),'Built for you at 05:43 PHT \u00b7 Rebuild makes a fresh one');
  assert.equal(context.autoLoadNote({saved}),'Today\'s briefing auto-loaded from 05:43 PHT');
  assert.equal(context.autoLoadNote({}),'Today\'s briefing auto-loaded from cache');
  const btn=element('openai-generate-btn');
  context._currentData=null; context.setGenerateLabel();
  assert.equal(btn.textContent,'Generate');
  context._currentData={date:context.getTodayBriefingDateLabel()}; context.setGenerateLabel();
  assert.equal(btn.textContent,'Rebuild');
  context._currentData={date:'Saturday, October 31, 2026'}; context.setGenerateLabel();
  assert.equal(btn.textContent,'Generate','an older briefing from the archive');
  btn.disabled=true; btn.textContent='working'; context._currentData={date:context.getTodayBriefingDateLabel()}; context.setGenerateLabel();
  assert.equal(btn.textContent,'working','left alone while a build runs');
});
// 9-11 Nov 2026: with billing off there was no briefing for three days, and
// Today opened on an empty desk with a bare "Generate failed". It now opens on
// the newest earlier briefing, dated, and swaps to today's when that arrives.
test('with no briefing for today, Today opens on the newest earlier one and says which', () => {
  const tracked=[];
  const {context,element}=environment(['autoLoadToday','todayBriefingIn','standInNote','setAutoLoadBanner','autoLoadNote','getTodayBriefingDateLabel'],
    {esc:v=>String(v ?? '').replace(/</g,'&lt;'),_currentData:null,_fallbackDate:'',_generateFailure:'',trackUse:k=>tracked.push(k)});
  context.renderBriefing=()=>{context._currentData=JSON.parse(element('raw-input').value);};
  const older={key:'Friday--November-6--2026',saved:2,data:{date:'Friday, November 6, 2026'}};
  const newest={key:'Sunday--November-8--2026',saved:3,data:{date:'Sunday, November 8, 2026'}};
  context._briefingHistory=[older,newest];
  context.autoLoadToday();
  assert.equal(context._currentData.date,'Sunday, November 8, 2026','the newest by save time, whatever the list order');
  assert.match(element('auto-load-banner').innerHTML,/class="auto-load-banner warn"/);
  assert.match(element('auto-load-banner').innerHTML,/No briefing for today yet · showing Sunday, November 8, 2026/);
  assert.deepEqual(tracked,['briefing_standin_seen']);
  // A second pass with nothing new changes nothing and counts nothing.
  context.autoLoadToday(); assert.deepEqual(tracked,['briefing_standin_seen']);
  // Today's arrives (the 05:40 build, or the first sync after the cache): it replaces the stand-in.
  const todayLabel=context.getTodayBriefingDateLabel();
  context._briefingHistory=[{key:'today',saved:4,builtBy:'schedule',data:{date:todayLabel}},newest];
  context.autoLoadToday();
  assert.equal(context._currentData.date,todayLabel);
  assert.match(element('auto-load-banner').innerHTML,/class="auto-load-banner"><span class="alb-text">Built for you/);
  assert.equal(context._fallbackDate,'');
  // A briefing he opened himself is never replaced.
  context._currentData={date:'Friday, November 6, 2026'}; context._briefingHistory=[newest];
  context.autoLoadToday(); assert.equal(context._currentData.date,'Friday, November 6, 2026');
});
test('the 1st of a month is not taken for the 11th when looking for today\'s briefing', () => {
  class Day extends Date { constructor(...a){ super(...(a.length?a:['2026-11-01T04:00:00'])); } }
  const {context}=environment(['todayBriefingIn'],{Date:Day,RegExp});
  assert.equal(context.todayBriefingIn([{key:'a',data:{date:'Wednesday, November 11, 2026'}}]),null);
  assert.equal(context.todayBriefingIn([{key:'a',data:{date:'Sunday, November 1, 2026'}}]).key,'a');
});
test('a failed Generate says why, and the reason stays on the page', () => {
  const {context}=environment(['generateFailureReason'],{navigator:{onLine:true}});
  const why=context.generateFailureReason;
  assert.match(why({code:'functions/internal',message:'internal'}),/refused the request before the build started.*billing/,'the platform refused it (billing off, 11 Nov 2026)');
  assert.equal(why({code:'functions/internal',message:'OpenAI returned invalid briefing JSON twice.'}),'OpenAI returned invalid briefing JSON twice.','Daybook\'s own errors keep their message');
  assert.match(why({code:'functions/unauthenticated',message:'x'}),/Sign in again/);
  assert.match(why({code:'functions/deadline-exceeded',message:'deadline-exceeded'}),/longer than 25 minutes/);
  assert.match(why({code:'functions/unavailable',message:'unavailable'}),/answered “unavailable”/);
  assert.equal(why(null),'No reason was given.');
  context.navigator.onLine=false; assert.equal(why({code:'functions/internal',message:'internal'}),'This device is offline.');
});

// 28 Nov 2026: money first. Radar, Markets and PSE in one line, each its own tap.
test('At a glance: the Money line opens Radar, Markets or PSE, and reads Radar and Markets once per run', async()=>{
  const today='2026-11-14',store={},loads={radar:0,miro:0};
  const health={feeds:{radar:{lastOkAt:'r-1'},miro:{lastOkAt:'m-1'}}};
  const {context,element}=environment(['renderTodayGlance','glanceCache','glanceFeed','glanceRowHtml','checkupToday','sportsFollowKey'],{
    esc:escHtml,URL,localStorage:{getItem:k=>store[k] ?? null,setItem:(k,v)=>{store[k]=v;}},WeeklyReviewCore:{today:()=>today},sportsCachedData:null,
    trackUse:()=>{},_firebaseUid:'u1',fbLoadDaybookEvents:async()=>[],fbLoadMeetings:async()=>null,fbLoadBookedTrips:async()=>({items:{}}),
    fbLoadPseWatch:async()=>({alertsAsOf:'2026-11-13',items:{MREIT:{}},alerts:[{symbol:'MREIT',text:'MREIT made a new 52-week low (₱13.16)'}]}),
    fbLoadFeedHealth:async()=>health,fbLoadFlightWatch:async()=>({items:{}}),fbLoadRentalPrefs:async()=>null,
    fbLoadRadar:async()=>{loads.radar++;return {generatedAt:'2026-11-13T04:01:56Z',picks:{taker:['XLV','LMT']},signals:[{symbol:'XLV',theme:'Healthcare'}]};},
    fbLoadMiro:async()=>{loads.miro++;return {asOf:'2026-11-14',changes:{items:[{label:'Fed cuts in December',from:0.55,to:0.62}]}};},
    sportsDigestItems:()=>({today:[]})});
  ['glance-core','daybook-calendar-core','flights-core','rentals-core'].forEach(n=>vm.runInContext(readFileSync(new URL('../lib/'+n+'.js',import.meta.url),'utf8'),context));
  const s=html.indexOf('var GLANCE_CACHE');vm.runInContext(html.slice(s,html.indexOf('\nfunction glanceCache',s)),context);
  await context.renderTodayGlance();
  const out=element('today-glance').innerHTML;
  assert.match(out,/<div class="glance-row glance-money"><span class="glance-tag">Money<\/span>/);
  assert.match(out,/data-track="glance_radar" onclick="switchPage\('radar',null\)">Radar Fri: XLV, LMT<\/button>/);
  assert.match(out,/data-track="glance_miro" onclick="switchPage\('miro',null\)">Fed cuts in December 62% \(\+7 pts\)<\/button>/);
  assert.match(out,/data-track="glance_pse" onclick="switchPage\('pse',null\)">PSE: MREIT made a new 52-week low \(₱13\.16\)<\/button>/);
  assert.doesNotMatch(out,/<span class="glance-tag">PSE</,'PSE is in the Money line, not a line of its own');
  await context.renderTodayGlance();
  assert.deepEqual(loads,{radar:1,miro:1},'same runs: the big feeds are not read again');
  health.feeds.radar.lastOkAt='r-2';await context.renderTodayGlance();
  assert.deepEqual(loads,{radar:2,miro:1},'a new Radar run is read');
});
// 23 Dec 2026: the real save for booked trips and fare watches, on a fake
// Firestore: one entry changes on the latest copy, nothing is dropped silently.
test('own lists: one trip or watch changes at a time, and a full list says so', async()=>{
  const from=html.indexOf('async function fbChangeOwnItem('),to=html.indexOf('// Private per-trip checklists.',from),src=html.slice(from,to)+html.slice(html.indexOf('window.fbChangeFlightWatch = '),html.indexOf('window.fbLoadHotelStays = '));
  let saved=null,uid='u1',denied=0;const writes=[];
  const context={console,Date,Object,getUid:()=>uid,db:{},COLL:'briefings-bob',doc:(_,c,id)=>({id}),
    setDoc:async(ref,data,opt)=>{assert.equal(opt.merge,true);saved=Object.assign({},saved,data);},
    runTransaction:async(_,work)=>{if(!saved){denied++;throw Object.assign(new Error('denied'),{code:'permission-denied'});}
      return work({get:async()=>({exists:()=>true,data:()=>JSON.parse(JSON.stringify(saved))}),set:(ref,data,opt)=>{writes.push([ref.id,[...opt.mergeFields]]);saved=JSON.parse(JSON.stringify(data));}});}};
  context.window=context;vm.createContext(context);
  vm.runInContext(readFileSync(new URL('../lib/flights-core.js',import.meta.url),'utf8'),context);vm.runInContext(src,context);
  const trip=(city)=>({city,destination:'TPE',depart:'2027-01-03',ret:'2027-01-11'});
  await context.fbChangeBookedTrip('baaaa1',()=>trip('Taipei'));
  assert.equal(denied,1,'the first trip ever creates the document');assert.deepEqual(writes,[['trips-booked-u1',['uid','kind','items','updatedAt']]]);
  saved.items.bbbbb2=trip('Tokyo');
  await context.fbChangeBookedTrip('baaaa1',t=>({...t,done:{tax:true}}));
  assert.deepEqual(Object.keys(saved.items),['baaaa1','bbbbb2']);assert.deepEqual(saved.items.baaaa1.done,{tax:true});
  for(let i=0;i<98;i++)saved.items['bfill'+i]=trip('T'+i);
  await assert.rejects(context.fbChangeBookedTrip('bccccc3',()=>trip('One too many')),/100 booked trips saved/);
  assert.equal(Object.keys(saved.items).length,100);
  await context.fbChangeBookedTrip('bbbbb2',()=>null);assert.equal(saved.items.bbbbb2,undefined);
  await assert.rejects(context.fbChangeBookedTrip('../x',()=>trip('x')),/Reload/);await assert.rejects(context.fbChangeBookedTrip('baaaa1',()=>({city:'x'})),/Check the dates/);
  saved={items:{}};const watch={city:'Tokyo',airports:['NRT'],origin:'All',from:'2027-01-01',to:'2027-03-01',minNights:3,maxNights:10,target:15000};
  for(let i=0;i<12;i++)await context.fbChangeFlightWatch('wfill'+i,()=>watch);
  await assert.rejects(context.fbChangeFlightWatch('wextra',()=>watch),/already watch 12 cities/);
  assert.ok(!/fbSaveBookedTrips|fbSaveFlightWatch/.test(html+readFileSync(new URL('../lib/flights-ui.js',import.meta.url),'utf8')),'the whole-list saves are gone');
});
// 23 Dec 2026: Today told him to book Taipei with nothing starred there, and
// showed two met fare targets every day.
test('At a glance: a fare to book needs his star or watch, and a met target shows only when it is news', async()=>{
  const today='2026-12-23',store={},loads={flights:0,stars:0},prefs={deliveryState:{fareLows:[{watch:'wabc1',php:12000,day:'2026-12-10'}],fareAlerted:[]}};
  const exact={checkedAt:'2026-12-23T05:37:36Z',items:{a:{origin:'MNL',destination:'TPE',city:'Taipei',depart:'2027-01-03',ret:'2027-01-11',reason:'poker',checkedAt:'2026-12-23T05:37:36Z',
    result:{price:14000,airline:'Cebu Pacific',level:'low',typical:{low:10500,high:15000}}}}};
  let tourneys=[{date:'2027-01-07',name:'WPT Prime Main',venue:'Asia Poker Arena, Taipei',status:'target',buyin:5000,type:'side',planning:false}];
  const now=Date.now(),day=n=>new Date(now+n*86400000).toISOString().slice(0,10);
  const {context,element}=environment(['renderTodayGlance','glanceCache','glanceFeed','glanceRowHtml','checkupToday','sportsFollowKey'],{
    esc:escHtml,URL,localStorage:{getItem:k=>store[k] ?? null,setItem:(k,v)=>{store[k]=v;}},WeeklyReviewCore:{today:()=>today},sportsCachedData:null,
    trackUse:()=>{},_firebaseUid:'u1',fbLoadDaybookEvents:async()=>[],fbLoadMeetings:async()=>null,fbLoadBookedTrips:async()=>({items:{}}),fbLoadPseWatch:async()=>null,
    fbLoadFeedHealth:async()=>({feeds:{flights:{lastOkAt:'f-1'}}}),fbLoadRentalPrefs:async()=>null,fbLoadExactPrices:async()=>exact,
    fbLoadFlightWatch:async()=>({updatedAt:'w1',items:{wabc1:{city:'Tokyo',airports:['NRT'],origin:'All',from:day(1),to:day(90),minNights:3,maxNights:10,target:20000}}}),
    fbLoadFlights:async()=>{loads.flights++;return {offers:[{id:'a'.repeat(20),kind:'advertised-fare',airline:'Philippine Airlines',origin:'MNL',destination:'NRT',destinationName:'Tokyo',departureDate:day(30),returnDate:day(35),tripType:'round-trip',cabin:'Economy',
      currency:'PHP',amount:12000,sourceUrl:'https://flights.philippineairlines.com/en-ph/',bookingUrl:'https://flights.philippineairlines.com/en-ph/',checkedAt:new Date(now-3600000).toISOString()}]};},
    fbLoadPh:async()=>null,fbRecentCommandPrefs:async()=>prefs,fbLoadPokerHQTourneys:async()=>{loads.stars++;return tourneys;}});
  ['flights-core','glance-core','daybook-calendar-core'].forEach(n=>vm.runInContext(readFileSync(new URL('../lib/'+n+'.js',import.meta.url),'utf8'),context));
  const s=html.indexOf('var GLANCE_CACHE');vm.runInContext(html.slice(s,html.indexOf('\nfunction glanceCache',s)),context);
  const shown=async()=>{await context.renderTodayGlance();return element('today-glance').hidden?'':element('today-glance').innerHTML;};
  assert.equal(await shown(),'','nothing starred in Taipei, and the target was met and announced on 10 Dec: quiet');
  assert.deepEqual(loads,{flights:1,stars:1});
  await shown();assert.deepEqual(loads,{flights:1,stars:1},'the big records are read once per run');
  tourneys=[{...tourneys[0],planning:true}];exact.checkedAt='2026-12-23T13:00:00Z';prefs.deliveryState.fareLows[0].day=today;
  const out=await shown();
  assert.match(out,/<span class="glance-tag">Book<\/span><span class="glance-text">Taipei Sun 3 Jan · ₱14,000 · Google calls this low/,'starred: on Today');
  assert.match(out,/<span class="glance-tag">Fares<\/span><span class="glance-text">Tokyo ≈ ₱12,000/,'announced this morning: on Today');
  context.fbRecentCommandPrefs=async()=>null;assert.doesNotMatch(await shown(),/Fares<\/span>/,'the push record unread: no repeat');
});
test('At a glance: small records paint at once; a big feed is read again only after a new run', async()=>{
  const today='2026-11-14',store={},loads={flights:0,rentals:0,sports:0},seen=[];
  const health={feeds:{rentals:{lastOkAt:'run-1'},sports:{lastOkAt:'run-1'},flights:{lastOkAt:'run-1'}}};
  const condo={id:'dot:a1',url:'https://www.dotproperty.com.ph/x/a1',price:20000,beds:0,area:'cubao',stay:'long',firstSeen:'2026-11-13T03:00:00Z'};
  let events=[{id:'evt-aaaaaaaa',title:'Dentist',start:today,time:'15:30'}];
  const {context,element}=environment(['renderTodayGlance','glanceCache','glanceFeed','glanceRowHtml','checkupToday','sportsFollowKey'],{
    esc:escHtml,URL,localStorage:{getItem:k=>store[k] ?? null,setItem:(k,v)=>{store[k]=v;}},WeeklyReviewCore:{today:()=>today},sportsCachedData:null,
    trackUse:k=>seen.push(k),_firebaseUid:'u1',fbLoadDaybookEvents:async()=>events,fbLoadMeetings:async()=>null,fbLoadBookedTrips:async()=>({items:{}}),
    fbLoadPseWatch:async()=>null,fbLoadFeedHealth:async()=>health,fbLoadFlightWatch:async()=>({items:{}}),
    fbLoadRentalPrefs:async()=>({budget:25000,areas:['cubao'],sizes:['studio'],areaVersion:3,updatedAt:'p1'}),
    fbLoadRentals:async()=>{loads.rentals++;return {feed:{generatedAt:'2026-11-14T03:00:00Z',trackingSince:'2026-10-29T00:00:00Z',items:[condo]}};},
    fbLoadFlights:async()=>{loads.flights++;return null;},
    fbLoadSports:async()=>{loads.sports++;return {};},
    sportsDigestItems:()=>({today:[{tag:'FIGHT',at:new Date(Date.now()+3600000).toISOString(),text:'UFC 334: Hokit vs Gane',sub:'x'}]})});
  ['glance-core','daybook-calendar-core','flights-core','rentals-core'].forEach(n=>vm.runInContext(readFileSync(new URL('../lib/'+n+'.js',import.meta.url),'utf8'),context));
  const s=html.indexOf('var GLANCE_CACHE');vm.runInContext(html.slice(s,html.indexOf('\nfunction glanceCache',s)),context);
  await context.renderTodayGlance();
  const el=element('today-glance');
  assert.equal(el.hidden,false);
  assert.match(el.innerHTML,/Today<\/span><span class="glance-text">15:30 Dentist/);
  assert.match(el.innerHTML,/UFC 334: Hokit vs Gane/);
  assert.match(el.innerHTML,/1 new in your areas \(up to ₱25,000\)/);
  assert.match(el.innerHTML,/data-track="glance_sports" onclick="switchPage\('sports',null\)"/);
  assert.ok(el.innerHTML.indexOf('glance_calendar')<el.innerHTML.indexOf('glance_sports'),'calendar leads');
  assert.deepEqual(loads,{flights:0,rentals:1,sports:1},'no fare watch, so the flights feed is never read');
  assert.deepEqual(seen,['glance_seen']);
  await context.renderTodayGlance();
  assert.deepEqual(loads,{flights:0,rentals:1,sports:1},'same runs: nothing big read again');
  assert.match(element('today-glance').innerHTML,/1 new in your areas/);
  health.feeds.rentals.lastOkAt='run-2';
  await context.renderTodayGlance();
  assert.equal(loads.rentals,2,'a new rentals run is read');
  events=[];context.fbLoadRentals=async()=>({feed:{items:[]}});health.feeds.rentals.lastOkAt='run-3';context.sportsDigestItems=()=>({today:[]});health.feeds.sports.lastOkAt='run-2';
  await context.renderTodayGlance();
  assert.equal(element('today-glance').hidden,true,'nothing to say: hidden');
});

test('purchase follow-ups load on sign-in independently of briefing success and are a live Today card',()=>{
 const start=html.indexOf('function onSignedIn()'),end=html.indexOf('  watchTodayCards();',start),signed=html.slice(start,end);assert.ok(signed.includes('renderTodayPurchases()'));
 assert.match(html,/<section class="today-body owner-only is-notable" id="today-purchases" hidden/);assert.ok(html.includes("['today-purchases', 'Purchases']"));assert.ok(html.includes('./lib/purchase-tracker.js'));assert.ok(html.includes('./lib/purchase-tracker-ui.js'));
});


test('packing preparation loads on sign-in and cached Today visits independently of the scout',()=>{
 const start=html.indexOf('function onSignedIn()'),end=html.indexOf('  watchTodayCards();',start);assert.ok(html.slice(start,end).includes('renderTodayPacking()'));
 const today=html.indexOf('function renderTodayFive(force)');assert.ok(html.slice(today,html.indexOf('if (!force',today)).includes('renderTodayPacking()'));
 assert.match(html,/<section class="today-body owner-only is-notable" id="today-packing" hidden/);assert.ok(html.includes("['today-packing', 'Trip preparation']"));assert.ok(html.includes('window.resetTripPacking()'));
 assert.ok(html.indexOf('./lib/shopping-core.js')<html.indexOf('./lib/trip-packing-ui.js'));assert.ok(html.includes('id="trip-packing" class="owner-only"'));
});

test('Radar: where money moved, ranked by theme, and Taker picks that are one bet',()=>{
  const esc=v=>String(v ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;');
  const {context}=environment(['radarThemesHtml','radarThemeChange','radarThemePts','radarThemeSpan','radarOneBetNote'],{esc}); vm.runInContext(radarThemeConsts(),context);
  const themes={yardstick:'SPY',asOf:'2026-11-30',weekAgo:'2026-11-20',sessions:{week:5,month:20},rows:[
    {theme:'Consumer',names:['XLY'],week:0.9,month:7.3,monthWeekAgo:8.6},
    {theme:'Financials',names:['XLF'],week:-1.9,month:3.7,monthWeekAgo:6.8},
    {theme:'Healthcare',names:['XLV'],week:-2.6,month:2.3,monthWeekAgo:8},
    {theme:'Defense',names:['ITA','LMT','RTX'],week:0.7,month:2.2,monthWeekAgo:6.2},
    {theme:'AI semis',names:['NVDA','AMD'],week:4.5,month:-10.5,monthWeekAgo:-13},
    {theme:'Crypto',names:['BTC'],week:-9.8,month:-21.8,monthWeekAgo:-17.5},
    {theme:'Crypto eq',names:['COIN','MSTR'],week:-3.9,month:-30.1,monthWeekAgo:-33.2}]};
  const out=context.radarThemesHtml(themes);
  assert.match(out,/Where money moved · 4 weeks against the S&amp;P 500/);
  assert.match(out,/Ahead: <b>Consumer<\/b> <span class="pos">\+7\.3<\/span>, <b>Financials<\/b> <span class="pos">\+3\.7<\/span>, <b>Healthcare<\/b> <span class="pos">\+2\.3<\/span><\/div>/);
  assert.match(out,/Behind: <b>AI semis<\/b> <span class="neg">-10\.5<\/span>, <b>Crypto<\/b> <span class="neg">-21\.8<\/span>, <b>Crypto eq<\/b> <span class="neg">-30\.1<\/span><\/div>/);
  assert.match(out,/Biggest change on a week ago: <b>Healthcare<\/b> slipping \(<span class="neg">-5\.7<\/span>\), <b>Crypto<\/b> slipping \(<span class="neg">-4\.3<\/span>\)<\/div>/,'largest moves first, steady ones never listed');
  assert.match(out,/<details id="radar-themes-detail"><summary>All 7 themes<\/summary>/);
  assert.match(out,/<td>Defense<span class="radar-themes-names">ITA, LMT, RTX<\/span><\/td><td><span class="pos">\+2\.2<\/span><\/td><td><span class="pos">\+0\.7<\/span><\/td><td>slipping <span class="neg">-4\.0<\/span><\/td>/);
  assert.match(out,/<td>Consumer[\s\S]*?<td>steady<\/td>/,'under 1.5 points is steady');
  assert.match(out,/AI semis[\s\S]*?gaining <span class="pos">\+2\.5<\/span>/);
  assert.match(out,/as of Mon 30 Nov( 2026)?\. It shows where money went, not where it goes next, and never changes the score\./);
  assert.equal(context.radarThemesHtml(null),'','no strip before the first run that has it');
  assert.equal(context.radarThemesHtml({rows:[themes.rows[0]]}),'');
  assert.equal(context.radarThemeChange({month:1,monthWeekAgo:null}),null);
  // One bet: two of three, with the theme's figure; all of two; none.
  const p=(symbol,theme)=>({symbol,theme});
  const two=context.radarOneBetNote([p('XLY','Consumer'),p('RTX','Defense'),p('ITA','Defense')],themes);
  assert.equal(two,'<div class="radar-one-bet"><b>Same theme:</b> RTX and ITA are both Defense, so this is two bets, not three. If Defense turns, they move together. Defense is <span class="pos">+2.2</span> against SPY over 4 weeks, slipping on a week ago.</div>');
  assert.match(context.radarOneBetNote([p('XOM','Energy/geo'),p('XLE','Energy/geo')],null),/Both are Energy\/geo: one bet, not two\. If Energy\/geo turns, they move together\.<\/div>$/);
  assert.equal(context.radarOneBetNote([p('XLY','Consumer'),p('RTX','Defense'),p('XLV','Healthcare')],themes),'');
  assert.equal(context.radarOneBetNote([p('XLY','Consumer')],themes),'');
  assert.equal(context.radarOneBetNote(null,null),'');
  assert.match(context.radarOneBetNote([p('A','<x>'),p('B','<x>')],null),/Both are &lt;x>/,'theme names are escaped');
});
test('Help says in one line what happened to the Clothing stylist’s picks, next to the free lists',()=>{
  const {context}=environment(['stylistUseLine']),u=o=>Object.entries(o).map(([key,count])=>({key,count}));
  assert.equal(context.stylistUseLine(u({page_shopping:40})),'');
  assert.equal(context.stylistUseLine(u({pick_seen:60})),'Clothing stylist’s picks: 60 seen · 0 opened at the store · 0 bought.');
  assert.equal(context.stylistUseLine(u({pick_seen:60,pick_open:4,pick_save:2,pick_pass:1,pick_bought:1,shelf_seen:8,deal_open:9})),
    'Clothing stylist’s picks: 60 seen · 4 opened at the store · 2 saved · 1 Not for me · 1 bought. Best-made list on days without picks: 8 seen · 0 opened at the store. Full list: 9 opened.');
});

// Share splits (28 Dec 2026): his SOXX call logged at 588.61 on 2 Oct read as
// 76% down after the 3-for-1 of 5 Nov, when the fund had fallen 28%.
const SPLIT_NAMES=['decisionSignalMap','decDayMs','decisionSpanDates','loadDecisionMarketContext','decisionSplitFactor','decisionLoggedPrice','decisionSeries','decisionNearestRun','decisionBenchSymbol','decisionCloseOn','decisionBenchOn','gradeDecision',
  'decisionLive','decisionDaysOpen','decRound','decisionNum','decisionLiveHtml','decisionSpark','decisionGradeHtml','decChip','decPx','decMoney','jSign','esc'];
const splitRuns={'2026-10-03':{asOf:'2026-10-02',benchmarks:{QQQ:749.49},signals:[{symbol:'SOXX',close:588.61}]},'2026-11-04':{asOf:'2026-11-03',benchmarks:{QQQ:685.32},signals:[{symbol:'SOXX',close:464.86}]},
  '2026-11-05':{asOf:'2026-11-04',benchmarks:{QQQ:691.68},signals:[{symbol:'SOXX',close:150.4}]},'2026-12-04':{asOf:'2026-12-03',benchmarks:{QQQ:700},signals:[{symbol:'SOXX',close:147.23}]}};
const splitList=[{symbol:'SOXX',ratio:3,label:'3-for-1',lastAsOf:'2026-11-03',lastClose:464.86,firstAsOf:'2026-11-04'}];
const soxxCall=extra=>({id:'s',asset:'SOXX',action:'watched',direction:'none',status:'open',createdDate:'2026-10-02',entryPrice:null,size:null,exitPrice:null,linkedSignal:{date:'2026-10-02',status:'forming',score:88,close:588.61,stop:543.57,benchmark:'QQQ'},...extra});
async function splitContext(entry,splits) {
  const label=html.slice(html.indexOf('var DECISION_REF_LABEL = {'),html.indexOf('};',html.indexOf('var DECISION_REF_LABEL = {'))+2);
  const {context}=environment(SPLIT_NAMES,{decisionRadarLive:null,decisionRadarAsOf:null,decisionRefPrice:{},decisionSplits:null,decisionDatedCache:{},DECISION_STATUS_RANK:{invalidated:0,forming:1,confirmed:2},DECISION_SPARK_MAX_DAYS:90,
    manilaDateKey:()=>'2026-12-28',fbLoadRadar:async()=>({asOf:'2026-12-24',signals:[{symbol:'SOXX',close:141.72,stop:138.18,status:'forming',score:54,benchmark:'QQQ'}]}),
    fbLoadRadarByDate:async d=>splitRuns[d]||null,fbLoadRadarSplits:async()=>splits?{splits}:null});
  vm.runInContext(readFileSync(new URL('../lib/share-splits.js',import.meta.url),'utf8'),context);
  vm.runInContext(label,context);
  await context.loadDecisionMarketContext([entry]);
  return context;
}
test('a call logged before a share split is compared on today’s scale, and the row says so',async()=>{
  const c=await splitContext(soxxCall(),splitList),live=c.decisionLive(soxxCall());
  assert.equal(live.assetMove,-27.8); assert.equal(Math.round(live.ref*100)/100,196.2);
  assert.ok(live.series.every(p=>p.c>140&&p.c<200),'the line has no cliff in it: '+live.series.map(p=>p.c.toFixed(1)));
  assert.match(c.decisionLiveHtml(live),/adjusted for a 3-for-1 split/);
  const before=await splitContext(soxxCall(),null);
  assert.equal(before.decisionLive(soxxCall()).assetMove,-75.9,'with no list the old price stands');
  assert.doesNotMatch(before.decisionLiveHtml(before.decisionLive(soxxCall())),/split/);
});
test('with a price and size typed, a split changes neither the money nor the risk',async()=>{
  const paid=soxxCall({direction:'long',entryPrice:600,size:10}),c=await splitContext(paid,splitList),l=c.decisionLive(paid);
  assert.equal(l.pnlPct,-29.1); assert.equal(l.pnlAbs,-1748.4,'30 shares now, from 200 to 141.72');
  assert.equal(l.rMultiple,-3.1,'the stop he had, 543.57, is on the same scale');
  const broker=soxxCall({direction:'long',entryPrice:200,size:30}),b=(await splitContext(broker,splitList)).decisionLive(broker);
  assert.equal(b.pnlAbs,-1748.4,'typed as the broker shows it since: the same');
});
test('a closed call is graded across a split, and one closed before it is unchanged',async()=>{
  const after=soxxCall({direction:'long',status:'closed',closedDate:'2026-12-04'}),c=await splitContext(after,splitList),g=c.gradeDecision(after);
  assert.equal(g.assetReturn,-24.96); assert.match(c.decisionGradeHtml(after,g),/adjusted for a 3-for-1 split/);
  const typed=soxxCall({direction:'long',status:'closed',closedDate:'2026-11-04',entryPrice:600,size:10,exitPrice:460});
  const withList=(await splitContext(typed,splitList)).gradeDecision(typed),without=(await splitContext(typed,null)).gradeDecision(typed);
  assert.equal(withList.assetReturn,-23.33); assert.equal(without.assetReturn,-23.33); assert.equal(withList.pnlAbs,-1400); assert.equal(without.pnlAbs,-1400);
});
test('the page loads the split list and keeps its script for offline',()=>{
  assert.match(html,/<script src="\.\/lib\/share-splits\.js"><\/script>/); assert.match(html,/doc\(db, COLL, 'radar-splits'\)/);
  assert.match(readFileSync(new URL('../sw.js',import.meta.url),'utf8'),/'\.\/lib\/share-splits\.js',/);
});

// Open calls (28 Dec 2026): five of his calls were open and none had a row on
// Decisions; four of them had no review date, so none ever would.
const OPEN_NAMES=['renderDecisions','decisionOpenCalls','decisionOpenCallHtml','decisionOpenCallsHtml','renderDecisionPanel','decisionRow','decisionVerdictHtml','decisionIsInsight','decisionLinkedText','decisionPill','radarStatusClass','decisionOutcomeOf','buildDecisionStats'];
const openCall=(asset,createdDate,extra)=>({id:'dec-'+asset+'-'+createdDate,asset,createdDate,source:'radar',action:'watched',direction:'none',status:'open',conviction:3,reviewDate:'',verdict:'',linkedSignal:{date:createdDate,status:'forming',score:80},...extra});
async function openPage(entries) {
  const names=[...new Set([...SPLIT_NAMES.filter(n=>n!=='loadDecisionMarketContext'),...OPEN_NAMES])];
  const {context,element}=environment(names,{decisionRadarLive:{SOXX:{symbol:'SOXX',close:141.72,stop:138.18,status:'forming',score:54},AMD:{symbol:'AMD',close:481.58,stop:500,status:'invalidated',score:30}},decisionRadarAsOf:'2026-12-24',decisionSplits:null,decisionDatedCache:{},
    decisionRefPrice:Object.fromEntries(entries.filter(e=>e.ref).map(e=>[e.id,{px:e.ref,src:'logged',split:1}])),DECISION_STATUS_RANK:{invalidated:0,forming:1,confirmed:2},DECISION_MISTAKE_LABELS:{none:'None'},VERDICT_LABELS:{held:'held',broke:'broke',unclear:'unclear'},decisionEntries:[],decisionRadarJournal:null,
    manilaDateKey:()=>'2026-12-28',ensureDecisionMistakeOptions:()=>{},fbLoadDecisions:async()=>entries,loadDecisionMarketContext:async()=>{},decisionPulseHtml:s=>'<pulse>'+s.taken+'/'+s.skipped+'/'+s.watched+'</pulse>',decisionOpenBook:()=>({}),decisionOpenBookHtml:()=>'',calledItHtml:()=>'',calledItSummary:()=>({}),decisionVsRadarHtml:()=>'',decisionPatternDeckHtml:()=>''});
  vm.runInContext(readFileSync(new URL('../lib/share-splits.js',import.meta.url),'utf8'),context);
  const label=html.indexOf('var DECISION_REF_LABEL = {');vm.runInContext(html.slice(label,html.indexOf('};',label)+2),context);
  context.shortDayLabel=day=>day; // the real label adds the year once it is not this one
  await context.renderDecisions();
  return {out:element('decisions-out').innerHTML,sub:element('decisions-sub').textContent};
}
const openRows=out=>[...out.matchAll(/<details class="open-call">.*?<span class="open-call-name">(.*?)<\/span>.*?<span class="open-call-review( none)?">(.*?)<\/span><\/summary>/g)].map(m=>m[1]+' | '+m[3]+(m[2]||''));
test('every open call has a row on Decisions, once: undated first, then by review date, then the reviewed',async()=>{
  const entries=[openCall('ETH','2026-12-24',{reviewDate:'2027-01-10'}),openCall('AMD','2026-11-12',{ref:585.69}),openCall('SOXX','2026-10-02',{ref:196.2}),openCall('SMH','2026-10-02',{verdict:'broke',verdictDate:'2026-12-20'}),
    openCall('AVGO','2026-12-10',{reviewDate:'2026-12-24'}),openCall('NVDA','2026-12-28',{reviewDate:'2027-01-11'}),openCall('XOM','2026-10-15',{status:'closed',closedDate:'2026-11-29'}),openCall('PWR','2026-12-01',{action:'took'})];
  const {out,sub}=await openPage(entries);
  assert.deepEqual(openRows(out),['SOXX | no review date none','AMD | no review date none','ETH | review 2027-01-10','SMH | read broke']);
  entries.forEach(e=>assert.equal(out.split('data-command-id="decision-'+e.id+'"').length-1,1,e.asset+' is on the page once'));
  assert.match(out,/Open Calls<span>4 more &middot; tap one/); assert.equal(sub,'1 today / 2 needs review / 7 open / 1 closed');
  assert.match(out,/<pulse>1\/0\/7<\/pulse>/,'a call he took is counted as taken');
});
test('an open call shows its move and what broke, and opens to review or close it',async()=>{
  const {out}=await openPage([openCall('AMD','2026-11-12',{ref:585.69}),openCall('SOXX','2026-10-02',{ref:196.2})]);
  const row=name=>out.split('<details class="open-call">').find(r=>r.includes('open-call-name">'+name+'<')),line=name=>row(name).split('</summary>')[0];
  assert.match(line('SOXX'),/watched 2026-10-02/); assert.match(line('SOXX'),/-27\.8%/); assert.doesNotMatch(line('SOXX'),/dec-chip/);
  assert.match(line('AMD'),/-17\.8%/); assert.match(line('AMD'),/setup weakened/); assert.match(line('AMD'),/below stop/);
  ["setDecisionVerdict('dec-SOXX-2026-10-02','held')","setDecisionVerdict('dec-SOXX-2026-10-02','later')","closeOutDecision('dec-SOXX-2026-10-02')","editDecision('dec-SOXX-2026-10-02')"].forEach(part=>assert.ok(row('SOXX').includes(part),part));
  assert.match(out,/Open Calls<span>2 &middot; tap one/);
});
test('a note outside Radar still gets a row, its title is escaped, and with nothing open there is no panel',async()=>{
  const {out}=await openPage([openCall('A <b>claims</b> gap','2026-12-01',{source:'manual',linkedSignal:null,reviewDate:'2027-01-05'})]);
  assert.deepEqual(openRows(out),['A &lt;b&gt;claims&lt;/b&gt; gap | review 2027-01-05']); assert.doesNotMatch(out.split('</summary>')[0],/dec-live-move/);
  assert.doesNotMatch((await openPage([openCall('XOM','2026-10-15',{status:'closed'})])).out,/Open Calls/);
});
