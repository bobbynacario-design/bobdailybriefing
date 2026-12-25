import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const core=readFileSync(new URL('./scout-core.js',import.meta.url),'utf8');
const ui=readFileSync(new URL('./scout-ui.js',import.meta.url),'utf8');
const sandbox={URL,Intl,Date};vm.createContext(sandbox);vm.runInContext(core,sandbox);const C=sandbox.ScoutCore;
const event=(i,extra={})=>({title:'Exhibit '+i,lane:'interests',url:'https://events.example/'+i,start:'2026-11-01',end:'2026-12-01',...extra});
function environment(data,extra={}){const elements={},listeners={};const el=id=>elements[id]||(elements[id]={value:'',innerHTML:'',textContent:'',hidden:false});
  const ctx={URL,Intl,Date,console,setTimeout,document:{getElementById:el,addEventListener(k,fn){(listeners[k]||=([])).push(fn);}},fbLoadScout:async()=>data,...extra};ctx.window=ctx;
  vm.createContext(ctx);vm.runInContext(core,ctx);vm.runInContext(ui,ctx);ctx.ScoutCore.today=()=>'2026-10-18';el('scout-view').value='all';
  const click=async(selector,dataset)=>{for(const fn of listeners.click)await fn({target:{closest:s=>s.includes(selector)?{dataset}:null}});await new Promise(r=>setTimeout(r,0));};
  return {ctx,el,click};
}
test('retained lists keep all valid picks while generation retains its separate quota',()=>{
  const generated=C.clean(Array.from({length:18},(_,i)=>event(i)));assert.equal(generated.length,12);
  const rolled=C.rollPicks([],Array.from({length:18},(_,i)=>C.clean([event(i)])[0]),'2026-10-18');
  assert.equal(C.restore(rolled).length,18);
  assert.equal(C.restore([event(1,{url:'javascript:alert(1)'})]).length,0);
});
test('the UI names the full retained count and Show all reveals the remainder',async()=>{
  const {ctx,el,click}=environment({feed:{items:Array.from({length:18},(_,i)=>event(i))},choices:{}});
  await ctx.renderScout();assert.match(el('scout-results').innerHTML,/Interests &amp; discovery · 18/);assert.match(el('scout-results').innerHTML,/Show all 18/);
  assert.doesNotMatch(el('scout-results').innerHTML,/>Exhibit 17</);
  await click('data-scout-expand',{scoutExpand:'all-interests'});assert.match(el('scout-results').innerHTML,/>Exhibit 17</);
});
test('date checks reject preceding wrong years, missing years and unrelated script dates',()=>{
  const pad=' More event details.'.repeat(25);
  assert.equal(C.dateCheck(C.pageText('2025 Annual conference: 10 November'+pad),'2026-11-10'),'not-found');
  assert.equal(C.dateCheck(C.pageText('10 November'+pad),'2026-11-10'),'not-found');
  assert.equal(C.dateCheck(C.pageText('<script>var updated="2026-11-10"</script>10 November 2025'+pad),'2026-11-10'),'not-found');
  assert.equal(C.dateCheck(C.pageText('2026 Annual conference: 10 November'+pad),'2026-11-10'),'confirmed');
  assert.equal(C.dateCheck(C.pageText('Another event 10 November 2026'+pad),'2026-11-10','Claims seminar'),'unchecked');
  assert.equal(C.dateCheck(C.pageText('Claims seminar 10 November 2026'+pad),'2026-11-10','Claims seminar'),'confirmed');
});
test('Going never becomes earned by the passage of time, including across year boundaries',()=>{
  const v=event(1,{start:'2026-12-31',end:'2026-12-31',time:'13:00',zone:'EST',cpeHours:1});
  const t=C.timing(v);assert.equal(t.startAt,'2026-12-31T18:00:00.000Z');assert.equal(t.localDate,'2027-01-01');
  const doc=C.applyCpe(null,{op:'add',id:'session',item:v},Date.parse('2026-12-30T00:00:00Z'));
  assert.equal(doc.entries.session.date,'2027-01-01');assert.equal(C.cpeSummary(doc,'2027-01-02').earned,0);
  assert.equal(C.cpeSummary(doc,'2027-01-02').pending,1);
  assert.throws(()=>C.applyCpe(doc,{op:'edit',id:'session',status:'confirmed',hours:1,eligible:true},Date.parse('2026-12-31T17:00:00Z')),/not started/);
  const attended=C.applyCpe(doc,{op:'edit',id:'session',status:'attended'},Date.parse('2027-01-01T00:00:00Z'));
  assert.equal(C.cpeSummary(attended,'2027-01-02').earned,0);
});
test('overnight calendar sessions stay on the Manila day, sort by their instant and export UTC',()=>{
  const v=event(1,{start:'2026-11-04',end:'2026-11-04',time:'13:00',zone:'EST',title:'Claims, evidence; review\nNotes'});
  assert.equal(C.expired(v,'2026-11-05'),false);assert.equal(C.expired(v,'2026-11-06'),true);
  const ics=C.ics(C.calendarItem(v));assert.match(ics,/DTSTART:20261104T180000Z/);assert.match(ics,/SUMMARY:Claims\\, evidence\\; review/);
  assert.doesNotMatch(ics,/\r\nNotes/);
  const rows=C.mergeCalendar(null,{events:[v],sources:[]},'2026-11-05');assert.equal(Object.values(rows.items)[0].localDate,'2026-11-05');
  const multi=C.ics(event(2,{start:'2026-11-01',end:'2026-11-03'}));assert.match(multi,/DTEND;VALUE=DATE:20261104/);
  const folded=C.ics(event(3,{title:'学'.repeat(70)}));for(const line of folded.split('\r\n'))assert.ok(Buffer.byteLength(line)<=75);
});
test('calendar rows can be saved, hidden and given follow-ups using their stable calendar identity',async()=>{
  const v=event(1,{start:'2026-10-21',end:'2026-10-21',lane:'work',source:'anziif-webinars',format:'online'}),id=C.calendarId(v),writes=[];
  const {ctx,el,click}=environment({feed:{items:[]},choices:{},calendar:{sources:[],items:{[id]:v}}},{fbScoutChoice:async(item,action,value)=>{writes.push({item,action,value});return {[id]:{item,...(action==='details'?value:{[action]:value})}};}});
  await ctx.renderScout();assert.match(el('scout-results').innerHTML,new RegExp('data-scout-id="'+id+'" data-scout-action="saved"'));
  el('scout-full-calendar').open=true;el('scout-note-panel-'+id).open=true;
  await click('data-scout-action',{scoutId:id,scoutAction:'saved'});assert.equal(writes[0].item.id,id);assert.match(el('scout-today').innerHTML,/Coming up Wed 21 Oct/);
  assert.match(el('scout-results').innerHTML,/id="scout-full-calendar" open/,'saving must not collapse the calendar');
  assert.match(el('scout-results').innerHTML,new RegExp('id="scout-note-panel-'+id+'" open'),'saving keeps the notes editor open');
  el('scout-note-'+id).value='Discuss recovery evidence with the group';el('scout-follow-'+id).value='2026-10-18';
  await click('data-scout-details',{scoutDetails:id});assert.equal(writes[1].value.note,'Discuss recovery evidence with the group');assert.match(el('scout-today').innerHTML,/Follow up Sun 18 Oct/);
  await click('data-scout-action',{scoutId:id,scoutAction:'hidden'});assert.equal(el('scout-today').hidden,true);
  el('scout-view').value='hidden';ctx.paintScout();assert.match(el('scout-results').innerHTML,/Exhibit 1/);
});
test('the weekly overview offers each available lane once and does not fill missing lanes',()=>{
  const rows=[event(1,{lane:'work',start:'2026-10-21'}),event(2,{lane:'people',kind:'community',start:'',end:'',nextActive:'2026-10-22'}),event(3,{start:'2026-10-19'}),event(4,{start:'2026-10-20'})];
  const picks=C.weeklyPicks(C.restore(rows),{},'2026-10-18');assert.deepEqual(Array.from(picks,v=>v.lane),['work','people','interests']);
  assert.equal(C.weeklyPicks(C.restore([rows[0]]),{},'2026-10-18').length,1);
});
test('CPE export preserves evidence and unconfirmed states without spreadsheet formula execution',()=>{
  const doc={years:{2026:{start:4,ethics:1}},entries:{old:{date:'2026-01-02',title:'=HYPERLINK("bad")',hours:1,evidence:'Certificate 123'},new:{date:'2026-02-03',title:'Session',status:'confirmed',hours:2,eligible:true,evidence:'Provider record'}}};
  const csv=C.cpeCsv(doc,'2026-10-18');assert.match(csv,/needs-review/);assert.match(csv,/Certificate 123/);assert.match(csv,/'=HYPERLINK/);assert.match(csv,/Provider record/);
});
test('the account API persists calendar notes on the first write and keeps them when Save is cleared',async()=>{
  const html=readFileSync(new URL('../index.html',import.meta.url),'utf8'),start=html.indexOf('window.fbScoutChoice = async function('),code=html.slice(start,html.indexOf('\n};',start)+3);
  let stored=null,creates=0;
  const ctx={ScoutCore:C,getUid:()=> 'owner',db:{},COLL:'briefings-bob',doc:(db,coll,id)=>id,
    setDoc:async(ref,value)=>{stored={...(stored||{}),...value};creates++;},
    runTransaction:async(db,fn)=>{let pending;const result=await fn({get:async()=>{if(!stored)throw Object.assign(new Error('Missing document'),{code:'permission-denied'});return {exists:()=>true,data:()=>structuredClone(stored)};},set:(ref,value)=>{pending=value;}});stored=pending;return result;}};ctx.window=ctx;vm.createContext(ctx);vm.runInContext(code,ctx);
  const v=C.calendarItem(event(1,{lane:'work',source:'anziif-webinars'}));
  await ctx.fbScoutChoice(v,'details',{note:'Meet the group',followUp:'2026-11-03'});assert.equal(creates,1);assert.equal(stored.items[v.id].note,'Meet the group');assert.equal(stored.uid,'owner');
  await ctx.fbScoutChoice(v,'saved',true);await ctx.fbScoutChoice(v,'saved',false);assert.equal(stored.items[v.id].note,'Meet the group');
  await ctx.fbScoutChoice(v,'details',{note:'',followUp:''});assert.equal(Object.keys(stored.items).length,0);
});
// Search and Ask open a record on the Scout tab (18 Oct): the right view and
// lane, its lane expanded past six, the CPE log's year, then the row marked.
test('a Scout record from Search or Ask opens on its row: view, lane, fold and CPE year set first',async()=>{
  const picks=Array.from({length:8},(_,i)=>event(i)),last=C.clean([picks[7]])[0];
  const cal={source:'iia-webinars',organizer:'IIA',title:'Ethics hour',url:'https://www.theiia.org/en/e',start:'2026-11-10',end:'2026-11-10',time:'12:00',zone:'EST',format:'online',location:'Online',cpeHours:1};
  const cid=C.calendarId(cal),cpe={entries:{old:{title:'Fraud',url:'https://www.theiia.org/en/f',date:'2025-11-04',status:'attended',hours:1,iia:true}}};
  const {ctx,el}=environment({feed:{items:picks},choices:{},calendar:{sources:[],items:{[cid]:Object.assign({id:cid},cal)}},cpe});
  const marked=[];
  ctx.document.querySelectorAll=sel=>{const attr=(/^\[(.+)\]$/.exec(sel)||[])[1];if(!attr)return [];
    return [...(el('scout-results').innerHTML+el('scout-cpe').innerHTML).matchAll(new RegExp(attr+'="([^"]+)"','g'))]
      .map(m=>({getAttribute:()=>m[1],parentElement:null,classList:{add:()=>marked.push(attr+':'+m[1]),remove(){}},focus(){},scrollIntoView(){}}));};
  await ctx.renderScout();
  el('scout-lane').value='people';el('scout-view').value='saved';
  assert.equal(ctx.openScoutItem(last.id),true,'a pick');
  assert.equal(el('scout-view').value,'all');assert.equal(el('scout-lane').value,'');
  assert.match(el('scout-results').innerHTML,/>Exhibit 7</,'its lane is expanded past six');
  assert.equal(ctx.openScoutItem(cid),true,'a work-calendar row');
  assert.equal(ctx.openScoutItem('cpe:old'),true,'a CPE entry from another year');
  assert.match(el('scout-cpe').innerHTML,/CIA CPE 2025/);
  assert.deepEqual(marked,['data-scout-item:'+last.id,'data-scout-item:'+cid,'data-cpe-row:old']);
  assert.equal(ctx.openScoutItem('nope'),false);assert.equal(ctx.openScoutItem('cpe:nope'),false);
});
// 25 Dec 2026: the Codex review's bugs and what his own Scout data showed.
const work=(i,extra={})=>event(i,{lane:'work',start:'2026-10-21',end:'2026-10-21',time:'12:00',zone:'AEDT',...extra});
const plan=(v,extra={})=>({title:v.title,url:v.url,date:'2026-10-21',startAt:'2026-10-21T01:00:00.000Z',status:'planned',hours:0,...extra});
test('Going puts a session on Today with its time, even after registration closes or once its listing has gone',()=>{
  const v=C.clean([work(1,{deadline:'2026-10-17'})])[0],entries={[v.id]:plan(v)},labels=(items,choices,day,log)=>Array.from(C.reminders(items,choices,day,log),r=>[r.label,r.date]);
  assert.equal(C.reminders([v],{},'2026-10-18').length,0,'not saved and not Going: no line');
  assert.equal(C.reminders([v],{[v.id]:{saved:true}},'2026-10-18',{}).length,0,'only saved: registration closing ends it');
  assert.deepEqual(labels([v],{},'2026-10-18',entries),[['Going','2026-10-21']]);
  assert.equal(C.reminders([v],{},'2026-10-18',entries)[0].at,'2026-10-21T01:00:00.000Z');
  assert.deepEqual(labels([v],{},'2026-10-21',entries),[['Going','2026-10-21']],'on the day');
  assert.equal(C.reminders([v],{},'2026-10-22',entries).length,0,'the day after');
  assert.equal(C.reminders([C.clean([work(1)])[0]],{},'2026-10-13',entries).length,0,'more than a week ahead');
  assert.equal(C.reminders([v],{[v.id]:{hidden:true}},'2026-10-18',entries).length,0,'hidden stays hidden');
  assert.deepEqual(labels([],{},'2026-10-18',entries),[['Going','2026-10-21']],'from the log entry when the pick has rolled off');
  assert.deepEqual(labels([C.clean([work(1,{deadline:'2026-10-19'})])[0]],{},'2026-10-18',entries),[['Register by','2026-10-19']],'registration still open comes first');
  assert.equal(C.reminders([v],{},'2026-10-18',{[v.id]:plan(v,{status:'attended'})}).length,0);
  assert.equal(C.over(v,'2026-10-18',entries),false);assert.equal(C.over(v,'2026-10-18',{}),true);
  // An older tap has no status: ahead, it is still a plan.
  assert.equal(C.reminders([v],{},'2026-10-18',{[v.id]:{title:v.title,url:v.url,date:'2026-10-21'}}).length,1);
});
test('tapping Going shows the session on Today, keeps the page where it is, and a second tap undoes it',async()=>{
  const now=Date.now(),soon=new Date(now+2*86400000).toISOString().slice(0,10),v=work(1,{start:soon,end:soon,source:'anziif-webinars',format:'online'}),id=C.calendarId(v),sent=[];let doc=null,scrolled=0;
  const {ctx,el,click}=environment({feed:{items:[]},choices:{},calendar:{sources:[],items:{[id]:v}},cpe:null},{fbUpdateCpe:async change=>{sent.push(change.op);doc=C.applyCpe(doc,change,now);return doc;}});
  ctx.ScoutCore.today=()=>C.today(now);el('scout-cpe-log').scrollIntoView=()=>{scrolled++;};
  await ctx.renderScout();assert.equal(el('scout-today').hidden,true);
  await click('data-cpe-id',{cpeId:id});assert.match(el('scout-today').innerHTML,/Exhibit 1<\/a> · Going \w{3} \d+ \w{3}, 09:00 PHT|Exhibit 1<\/a> · Going \w{3} \d+ \w{3}, 10:00 PHT/);
  assert.match(el('scout-status').textContent,/It shows on Today from a week before/);assert.equal(scrolled,0,'Going does not jump to the log');
  await click('data-cpe-id',{cpeId:id});assert.equal(el('scout-today').hidden,true);assert.deepEqual(sent,['add','cancel']);
});
test('the week ahead holds only what is dated in it: no months-old exhibit, no group without a meeting',()=>{
  const day='2026-12-25',rows=C.restore([event(1,{title:'Retrospective',start:'2026-08-26',end:'2027-02-28'}),
    event(2,{lane:'people',kind:'community',start:'',end:'',lastActive:'2026-12-10'})]);
  assert.equal(C.weeklyPicks(rows,{},day).length,0,'his real page on 25 Dec');
  const why=(extra,log)=>{const v=C.restore([event(3,extra)])[0],p=C.weeklyPicks([v],{},day,log&&{[v.id]:log})[0];return p?[p.week.label,p.week.date]:null;};
  assert.deepEqual(why({start:'2026-12-30',end:'2026-12-30'}),['Starts','2026-12-30']);
  assert.deepEqual(why({start:'2026-08-26',end:'2026-12-31'}),['Last day','2026-12-31']);
  assert.deepEqual(why({start:'2027-01-24',end:'2027-01-24',deadline:'2026-12-28'}),['Register by','2026-12-28']);
  assert.equal(why({start:'2027-01-24',end:'2027-01-24',deadline:'2026-12-28',deadlineCheck:'not-found'}),null,'a deadline its page does not show');
  assert.equal(why({start:'2026-12-30',end:'2026-12-30',dateCheck:'not-found'}),null);assert.equal(why({start:'2027-01-02',end:'2027-01-02'}),null,'eight days out');
  assert.deepEqual(why({lane:'people',kind:'community',start:'',end:'',nextActive:'2027-01-01'}),['Meets','2027-01-01']);
  assert.deepEqual(why({start:'2026-12-30',end:'2026-12-30',deadline:'2026-12-20'},{title:'x',date:'2026-12-30',status:'planned'}),['Going','2026-12-30'],'Going, registration closed');
});
test('the overview says why each card is there, and a quiet week says so',async()=>{
  const busy=environment({feed:{items:[event(1,{start:'2026-10-21',end:'2026-10-21'})]},choices:{}});await busy.ctx.renderScout();
  assert.match(busy.el('scout-results').innerHTML,/Coming up this week<\/h2>.*Starts Wed 21 Oct/s);
  const quiet=environment({feed:{items:[event(1)]},choices:{}});await quiet.ctx.renderScout();
  assert.match(quiet.el('scout-results').innerHTML,/Nothing on Scout is dated in the next seven days/);
  const none=environment({feed:null,choices:{}});await none.ctx.renderScout();assert.doesNotMatch(none.el('scout-results').innerHTML,/Coming up this week/);
});
test('one thing found at several links is one card, and his own copy is the one kept',async()=>{
  const met=(url,title,extra={})=>event(0,{title,url,start:'2026-11-08',end:'2027-05-30',organizer:'Metropolitan Museum of Manila',...extra}),group=(url,title,extra={})=>event(0,{title,url,lane:'people',kind:'community',start:'',end:'',...extra});
  // As his list read on 25 Dec.
  const list=C.restore([met('https://metmuseum.ph/','Miniaturismo to Modernism and Alfonso Ossorio: In My End Is My Beginning',{firstSeen:'2026-11-29',lastSeen:'2026-12-13'}),
    met('https://metmuseum.ph/home','Miniaturismo to Modernism: Philippine Art from the 19th Century',{firstSeen:'2026-12-06',lastSeen:'2026-12-06'}),
    met('https://metmuseummanila.squarespace.com/','Miniaturismo to Modernism: Philippine Art from the 19th Century',{firstSeen:'2026-11-15',lastSeen:'2026-11-15'}),
    group('https://aicla.org/events/','AICLA Events and Loss Adjusting Community',{lastActive:'2026-12-10',lastSeen:'2026-12-20'}),group('https://aicla.org/','AICLA Events and Divisions',{lastActive:'2026-12-04',lastSeen:'2026-12-06'}),
    group('https://www.aila.com.au/e/1','AILA & AICLA - Insurance Response to Arson',{lastActive:'2026-11-24'})]);
  const out=C.mergeRepeats(list);
  assert.deepEqual(Array.from(out,v=>v.url),['https://metmuseum.ph/','https://aicla.org/events/','https://www.aila.com.au/e/1']);
  assert.equal(out[0].firstSeen,'2026-11-15','not New again under another link');
  const kept=C.mergeRepeats(list,v=>v.url==='https://aicla.org/')[1];assert.equal(kept.url,'https://aicla.org/');assert.equal(kept.lastActive,'2026-12-10','with the latest meeting');
  const two=C.mergeRepeats(list,v=>/aicla/.test(v.url));assert.equal(two.filter(v=>/aicla\.org/.test(v.url)).length,2,'two he chose both stay');
  // Different things stay apart: another day, another city, another group on a shared host, another run at the same museum.
  const apart=C.restore([event(1,{lane:'work',title:'Claims seminar Sydney',start:'2026-11-03',end:'2026-11-03'}),event(2,{lane:'work',title:'Claims seminar Melbourne',start:'2026-11-03',end:'2026-11-03'}),
    event(3,{lane:'work',title:'Claims seminar Sydney',start:'2026-12-03',end:'2026-12-03'}),group('https://www.meetup.com/a','Manila Data Circle'),group('https://www.meetup.com/b','Manila Founders Circle Breakfast'),
    met('https://metmuseum.ph/other','Modernism in Print',{end:'2027-01-30'})]);
  assert.equal(C.mergeRepeats(apart.concat(list[0])).length,7);
  const rolled=C.rollPicks([list[1]],[list[0]],'2026-12-27');assert.equal(rolled.length,1);assert.equal(rolled[0].firstSeen,'2026-12-06');
  assert.equal(C.rollPicks([list[1]],[list[0]],'2026-12-27',v=>v.id===list[1].id)[0].url,'https://metmuseum.ph/home');
  // On the page: the copy he saved shows, once, with its Save still on it.
  const {ctx,el}=environment({feed:{items:list.slice(0,3)},choices:{[list[2].id]:{saved:true,item:list[2]}}});await ctx.renderScout();
  const html=el('scout-results').innerHTML;assert.match(html,/Interests &amp; discovery · 1</);assert.match(html,/Saved ✓/);assert.match(html,/squarespace/);
});
test('a screen left open on another device cannot undo a CPE record',()=>{
  const now=Date.parse('2026-12-12T04:00:00Z'),v=work(1,{start:'2026-12-10',end:'2026-12-10'}),id='s1';
  let d=C.applyCpe(null,{op:'add',id,item:v},now);d=C.applyCpe(d,{op:'edit',id,hours:1,eligible:true,evidence:'Certificate 9',status:'confirmed'},now);
  const same=next=>{assert.equal(next.entries[id].status,'confirmed');assert.equal(next.entries[id].evidence,'Certificate 9');assert.equal(next.entries[id].confirmedAt,d.entries[id].confirmedAt);assert.equal(C.cpeSummary(next,'2026-12-12').earned,1);};
  same(C.applyCpe(d,{op:'add',id,item:v},now));same(C.applyCpe(d,{op:'cancel',id},now));same(C.applyCpe(d,{op:'attend',id},now));
    assert.equal(C.applyCpe(d,{op:'remove',id,seen:d.entries[id]},now).entries[id],undefined,'Remove on a screen that shows it confirmed');
  assert.equal(Object.keys(C.applyCpe({entries:{old:{url:v.url,date:'2026-12-10',status:'attended'}}},{op:'add',id,item:v},now).entries).length,1,'the same session under an older id is not logged twice');
  const planned=C.applyCpe(null,{op:'add',id,item:work(1,{start:'2026-12-20',end:'2026-12-20'})},now);assert.equal(planned.entries[id].status,'planned');
  assert.throws(()=>C.applyCpe(planned,{op:'attend',id},now),/not started/);assert.equal(C.applyCpe(planned,{op:'cancel',id},now).entries[id],undefined);
});
test('an organiser page that suddenly lists nothing counts as failed, and its events stay',()=>{
  const ev=i=>({url:'https://a/'+i,start:'2027-01-2'+i,end:'2027-01-2'+i,source:'iia-webinars',title:'W'+i}),run=events=>({events,sources:[{id:'iia-webinars',label:'IIA webinars',ok:true,count:events.length}]});
  let cal=C.mergeCalendar(null,run([ev(1),ev(2)]),'2026-12-25');
  for(const day of ['2026-12-26','2026-12-27','2026-12-28'])cal=C.mergeCalendar(cal,run([]),day);
  assert.equal(Object.keys(cal.items).length,2);assert.equal(cal.sources[0].ok,false);assert.match(cal.sources[0].error,/listed nothing, with 2 events/);
  cal=C.mergeCalendar(cal,run([ev(1)]),'2026-12-29');assert.equal(cal.sources[0].ok,true);cal=C.mergeCalendar(cal,run([ev(1)]),'2026-12-30');
  assert.deepEqual(Object.values(cal.items).map(v=>v.title),['W1'],'a real withdrawal still goes after two readings');
  cal=C.mergeCalendar(C.mergeCalendar(cal,run([]),'2026-12-31'),run([]),'2027-01-01');assert.equal(Object.keys(cal.items).length,0,'one last event withdrawn is believable');
});
test('the CIA CPE log is folded until he opens it, and a record to review opens it',async()=>{
  const v=work(1,{start:'2026-10-15',end:'2026-10-15',source:'anziif-webinars',format:'online'}),id=C.calendarId(v);
  const {ctx,el,click}=environment({feed:{items:[]},choices:{},calendar:{sources:[],items:{[id]:v}},cpe:{entries:{[id]:plan(v,{date:'2026-10-15',status:'attended'})}}});await ctx.renderScout();
  assert.match(el('scout-cpe').innerHTML,/^<details class="flight-fold" id="scout-cpe-fold"><summary class="flights-group">CIA CPE log<\/summary>/);
  el('scout-cpe-fold').open=true;ctx.paintScout();assert.match(el('scout-cpe').innerHTML,/id="scout-cpe-fold" open>/,'a repaint keeps it open');
  el('scout-cpe-fold').open=false;ctx.paintScout();assert.match(el('scout-cpe').innerHTML,/id="scout-cpe-fold">/);
  await click('data-cpe-id',{cpeId:id});assert.equal(el('scout-cpe-fold').open,true);assert.equal(el('scout-cpe-log').open,true);
});
// 25 Dec, Codex's second pass over this round: four more, and their near relatives.
test('an edit from an old screen is refused, keeps the confirmed credit, and hands back the latest log',()=>{
  const now=Date.parse('2026-12-12T04:00:00Z'),id='s1',old={title:'Claims',url:'https://a.example/1',date:'2026-12-10',status:'attended',hours:0,ethics:false,eligible:false,evidence:''};
  const doc={years:{2026:{start:10,ethics:1}},entries:{[id]:{...old,hours:2,eligible:true,evidence:'Certificate 9',status:'confirmed',confirmedAt:'2026-12-11T00:00:00.000Z'}}},before=JSON.stringify(doc);
  for(const change of [{hours:1},{ethics:true},{evidence:'typed on the old screen'},{eligible:false},{status:'attended'},{status:'planned'},{date:'2026-12-09'}])for(const seen of [old,undefined])
    assert.throws(()=>C.applyCpe(doc,{op:'edit',id,seen,...change},now),e=>/changed on another screen/.test(e.message)&&e.latest===doc,JSON.stringify(change));
  assert.throws(()=>C.applyCpe(doc,{op:'remove',id,seen:old},now),/another screen/);assert.throws(()=>C.applyCpe(doc,{op:'remove',id},now),/another screen/);
  assert.throws(()=>C.applyCpe({entries:{[id]:{...old,evidence:'Certificate 9'}}},{op:'edit',id,seen:old,evidence:'x'},now),/another screen/,'not only a confirmed one');
  assert.throws(()=>C.applyCpe(doc,{op:'start',year:'2026',start:0,ethics:0,seen:null},now),/another screen/,'starting hours too');
  assert.equal(JSON.stringify(doc),before,'nothing was touched');
  const next=C.applyCpe(doc,{op:'edit',id,seen:doc.entries[id],hours:3},now);assert.equal(next.entries[id].hours,3);assert.equal(next.entries[id].status,'confirmed');
  assert.equal(C.applyCpe(doc,{op:'start',year:'2026',start:12,ethics:1,seen:{start:10,ethics:1}},now).years[2026].start,12);
});
test('on the page an old screen shows the latest record and says nothing was saved',async()=>{
  const id='s1',old={title:'Claims',url:'https://a.example/1',date:'2026-10-10',status:'attended',hours:1,ethics:false,eligible:false,evidence:'',iia:true},listeners={};
  let stored={entries:{[id]:{...old,hours:2,eligible:true,evidence:'Certificate 9',status:'confirmed',confirmedAt:'2026-10-11T00:00:00.000Z'}}},writes=0;const toasts=[];
  const {ctx,el}=environment({feed:{items:[]},choices:{},cpe:{entries:{[id]:old}}},{fbUpdateCpe:async change=>{const next=C.applyCpe(stored,change,Date.parse('2026-10-18T04:00:00Z'));writes++;stored=next;return next;},showToast:(m,kind)=>toasts.push([kind,m])});
  const real=ctx.document.addEventListener;ctx.document.addEventListener=(k,fn)=>{(listeners[k]||=[]).push(fn);real(k,fn);};vm.runInContext(ui,ctx);ctx.ScoutCore.today=()=>'2026-10-18';
  await ctx.renderScout();assert.match(el('scout-cpe').innerHTML,/<b>0<\/b> of 40 hours/);
  const change=async target=>{for(const fn of listeners.change)await fn({target});await new Promise(r=>setTimeout(r,0));};
  await change({dataset:{cpeHours:id},value:'1.5'});
  assert.equal(writes,0);assert.equal(stored.entries[id].hours,2);assert.match(el('scout-status').textContent,/changed on another screen, so nothing was saved/);assert.equal(toasts.length,1,'also said where he is looking');assert.equal(toasts[0][0],'error');
  assert.match(el('scout-cpe').innerHTML,/<b>2<\/b> of 40 hours/,'the latest is on the page');assert.match(el('scout-cpe').innerHTML,/Certificate 9/);
  await change({dataset:{cpeHours:id},value:'1.5'});assert.equal(writes,1);assert.equal(stored.entries[id].hours,1.5,'made again on the latest record, it saves');
});
test('two events that only look alike stay two cards',()=>{
  const v=(url,extra={})=>C.clean([{title:'Claims inflation webinar',lane:'work',kind:'event',url,start:'2027-01-13',organizer:'ANZIIF',format:'online',time:'10:00',timezone:'AEDT',...extra}])[0],cards=(...list)=>C.mergeRepeats(list).length;
  assert.equal(cards(v('https://a.example/1'),v('https://b.example/2',{organizer:'CPA Australia',time:'15:00'})),2,'another organiser and time');
  assert.equal(cards(v('https://a.example/1'),v('https://b.example/2',{organizer:'CPA Australia'})),2,'another organiser, same time');
  assert.equal(cards(v('https://a.example/1'),v('https://a.example/2',{time:'15:00'})),2,'another time, same organiser');
  assert.equal(cards(v('https://a.example/1'),v('https://a.example/2',{time:'15:00',timezone:''})),2,'another time with no zone given');
  assert.equal(cards(v('https://a.example/1',{organizer:''}),v('https://b.example/2',{organizer:'',time:''})),2,'nothing says who runs them');
  assert.equal(cards(v('https://a.example/1',{title:'Claims handling: part 1',time:''}),v('https://a.example/2',{title:'Claims handling: part 2',time:''})),2,'two parts');
  assert.equal(cards(v('https://a.example/1',{format:'in-person',location:'Sydney',time:''}),v('https://a.example/2',{format:'in-person',location:'Melbourne',time:''})),2,'two cities');
  assert.equal(cards(v('https://a.example/1',{title:'Claims workshop',time:''}),v('https://a.example/2',{title:'Claims workshop advanced',time:''})),2);
  const show=(url,title)=>v(url,{title,start:'2026-11-08',end:'2027-05-30',time:'',organizer:'Metropolitan Museum of Manila'});
  assert.equal(cards(show('https://m.example/1','Modern Philippine Prints'),show('https://m.example/2','Modern Philippine Sculpture')),2,'two shows with the same run');
  // The same one is still one: the same instant in another zone, or a body under two names.
  assert.equal(cards(v('https://a.example/1'),v('https://b.example/2',{time:'07:00',timezone:'PHT'})),1);
  assert.equal(cards(v('https://www.collaw.example/a',{organizer:'The College of Law Australia'}),v('https://pay.collaw.example/b',{organizer:'College of Law'})),1);
  assert.equal(cards(v('https://a.example/1',{organizer:'AICLA'}),v('https://b.example/2',{organizer:'Australasian Institute of Chartered Loss Adjusters'})),1);
});
test('follow-ups never push a session he is Going to off Today',()=>{
  const day='2026-10-18',due=C.restore(Array.from({length:7},(_,i)=>event(i,{start:'2027-03-01',end:'2027-03-01'}))),choices=Object.fromEntries(due.map(v=>[v.id,{followUp:'2026-10-01'}]));
  const a=C.clean([work(8)])[0],b=C.clean([work(9,{deadline:'2026-10-20'})])[0],entries={[a.id]:plan(a),[b.id]:plan(b),gone:plan({title:'Rolled off',url:'https://gone.example/1'})};
  const rows=C.reminders([...due,a,b],choices,day,entries);
  assert.equal(rows.filter(r=>r.label==='Follow up').length,5,'still five of the rest at most');
  assert.deepEqual(Array.from(rows.filter(r=>r.label!=='Follow up'),r=>[r.item.title,r.label]),[['Exhibit 9','Register by'],['Exhibit 8','Going'],['Rolled off','Going']]);
  assert.equal(C.reminders(due,choices,day,{}).length,5);
});
test('a session that runs past midnight in Manila stays until it finishes, and not after',()=>{
  // 10:30 to 11:30 in New York on Christmas Day is 23:30 to 00:30 in Manila; also across New Year, and with no published end.
  const at=iso=>Date.parse(iso);
  for(const [start,next,extra] of [['2026-12-25','2026-12-26',{endTime:'11:30'}],['2026-12-31','2027-01-01',{endTime:'11:30'}],['2026-12-25','2026-12-26',{}]]){
    const v=C.clean([event(1,{lane:'work',start,end:start,time:'10:30',timezone:'EST',deadline:start,...extra})],null,next==='2027-01-01'?start:undefined)[0],during=at(next+'T00:10:00+08:00'),after=at(next+'T00:31:00+08:00');
    assert.equal(C.timing(v).localEnd,start,'shown under the evening it starts');assert.equal(C.timing(v).lastDay,next);
    const log=C.applyCpe(null,{op:'add',id:v.id,item:v},at(start+'T04:00:00Z')).entries;
    assert.equal(C.ended(v,next,during),false);assert.equal(C.ended(v,next,after),true);assert.equal(C.ended(v,C.today(at(next+'T12:00:00Z')+86400000)),true,'two days on');
    for(const items of [[v],[]]){assert.deepEqual(Array.from(C.reminders(items,{},next,log,during),r=>[r.label,r.date]),[['Going',start]]);assert.equal(C.reminders(items,{},next,log,after).length,0);}
    assert.equal(C.weeklyPicks([v],{},next,log,during)[0].week.label,'Going');assert.equal(C.weeklyPicks([v],{},next,log,after).length,0);
    assert.equal(C.reminders([{...v,deadline:''}],{[v.id]:{saved:true}},next,{},during).length,1,'saved, too');
  }
  assert.equal(C.ended(event(1,{start:'2026-12-25',end:'2026-12-25',time:'10:30',endTime:'11:00',zone:'EST'}),'2026-12-26'),true,'finishing on midnight is that day');
  // The weekly search reads the Manila day too: 13:00 in New York on the 24th is the 25th here.
  const late={title:'Late webinar',lane:'work',url:'https://a.example/late',start:'2026-12-24',time:'13:00',endTime:'14:00',timezone:'EST'};
  assert.equal(C.clean([late],null,'2026-12-25').length,1);assert.equal(C.clean([late],null,'2026-12-26').length,0);
});
