import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {existsSync,readFileSync} from 'node:fs';
import {samplePlan} from '../scripts/practice-sample-plan.mjs';
const window = {};
for (const module of ['practice-core','weekly-review-core']) {
  vm.runInNewContext(readFileSync(new URL('./'+module+'.js', import.meta.url),'utf8'),{window,globalThis:window});
}
const C = window.PracticeCore;
const plan = () => C.cleanPlan(JSON.parse(JSON.stringify(samplePlan)));
const same = (a,b,m) => assert.deepEqual(JSON.parse(JSON.stringify(a)),b,m);

test('gates and weekly commitment use the active solo phase',()=>{
  const s=C.empty(), p=plan();
  const first=C.summary(p,s,'2026-12-30').next;
  assert.equal(first.id,'A1');
  assert.equal(C.summary(p,s,'2026-12-30').where,'A');
  assert.equal(C.summary(p,{...s,completed:{A1:true,A2:true,A3:true,A4:true}},'2026-12-30').where,'gate:A');
  s.completed[first.id]=true;
  const q=C.summary(p,s,'2026-12-30');
  assert.equal(q.done,1);
  assert.equal(q.total,10);
  assert.equal(q.next.id,'A2');
  assert.ok(!C.cleared(p,s,'B'));
  for (const g of C.phase(p,'B').gate.criteria) s.gateCompleted[g.id]=true;
  assert.ok(C.cleared(p,s,'B'));
  assert.ok(window.WeeklyReviewCore.suggestions({practiceMove:q.next.text},'2026-12-28').some(i=>i.area==='work' && i.text===q.next.text));
});
test('a finished phase offers the one after it, and the last offers none',()=>{
  const s=C.empty(), p=plan();
  const finish=id=>{const at=C.phase(p,id);at.tasks.forEach(t=>s.completed[t.id]=true);at.gate.criteria.forEach(t=>s.gateCompleted[t.id]=true);};
  assert.equal(C.summary(p,s,'2026-12-30').following,null);
  finish('A');
  assert.equal(C.summary(p,s,'2026-12-30').following.id,'B');
  const late=C.summary(C.saveItem(p,'C','C1',{text:'Late',priority:'Must',due:'2026-12-01'}),s,'2026-12-30');
  same([late.next.id,late.following.id],['C1','B'],'something overdue elsewhere does not hide the next phase');
  s.currentPhaseId='C';finish('C');
  assert.equal(C.summary(p,s,'2026-12-30').following,null);
});
test('actions can be edited, added, dated, skipped, restored and deleted without touching the saved plan',()=>{
  const p=plan(), before=JSON.stringify(p);
  let next=C.saveItem(p,'A','A1',{text:'  Call two firms ',priority:'Should',due:'2027-01-05'});
  same(C.items(next,'A')[0],{id:'A1',text:'Call two firms',priority:'Should',due:'2027-01-05'});
  next=C.saveItem(next,'A','A1',{text:'Call two firms',priority:'Must',due:''});
  same(C.items(next,'A')[0],{id:'A1',text:'Call two firms',priority:'Must'},'an emptied date is removed');
  next=C.saveItem(next,'A','',{text:'Mine',priority:'Must',due:'',newId:'own-1'});
  same(C.items(next,'A').at(-1),{id:'own-1',added:true,text:'Mine',priority:'Must'});
  next=C.saveItem(next,'gate:A','gA1',{text:'New check',priority:'Must',due:'2027-01-05'});
  same(C.items(next,'gate:A')[0],{id:'gA1',text:'New check'},'a criterion takes no date or priority');
  next=C.saveItem(next,'t1','t1a',{text:'Step',priority:'Must',due:'2027-02-01'});
  same(C.items(next,'t1')[0],{id:'t1a',text:'Step',due:'2027-02-01'});
  next=C.skipItem(next,'milestones','m1',true);
  assert.equal(C.items(next,'milestones')[0].skipped,true);
  next=C.skipItem(next,'milestones','m1',false);
  same(C.items(next,'milestones')[0],{id:'m1',text:'Sample milestone one'});
  assert.throws(()=>C.removeItem(next,'A','A1'),/gone/,'what came with the plan is skipped, not deleted');
  assert.equal(C.items(C.removeItem(next,'A','own-1'),'A').length,4);
  assert.throws(()=>C.saveItem(p,'A','A1',{text:'  '}),/Write the action/);
  assert.throws(()=>C.saveItem(p,'A','A1',{text:'x',due:'tomorrow'}),/due date/);
  assert.throws(()=>C.saveItem(p,'A','missing',{text:'x'}),/gone/);
  const phase=C.phase(C.savePhase(p,'B',{title:'New name',timeframe:'',context:'Why',gate:''}),'B');
  same([phase.title,phase.timeframe,phase.context,phase.gate.label],['New name','','Why','Gate B']);
  assert.equal(JSON.stringify(p),before);
});
test('skipped items leave the counts, the next action and the gate',()=>{
  const s=C.empty();
  let p=C.skipItem(plan(),'A','A1',true);
  s.completed.A1=true;
  const q=C.summary(p,s,'2026-12-30');
  same([q.next.id,q.done,q.total,q.phaseDone,q.phaseTotal],['A2',0,9,0,3]);
  s.gateCompleted.gA1=true;
  assert.ok(!C.cleared(p,s,'A'));
  p=C.skipItem(p,'gate:A','gA2',true);
  assert.ok(C.cleared(p,s,'A'));
  assert.equal(C.summary(C.skipItem(p,'milestones','m1',true),s,'2026-12-30').milestone.id,'m2');
});
test('Today is claimed by something due, never by an open action or low runway alone',()=>{
  const s=C.empty(), now=Date.UTC(2026,11,30);
  s.financial=C.finance({monthly:{rent:30},savings:60});
  let q=C.summary(plan(),s,'2026-12-30',now);
  assert.equal(q.urgent,false);
  same(q.alerts,['Runway below six months']);
  const dated=(id,due)=>C.saveItem(plan(),id[0]==='t'?'t1':id[0],id,{text:'Dated',priority:'Should',due});
  assert.equal(C.summary(dated('A4','2026-12-31'),s,'2026-12-30',now).urgent,false);
  assert.equal(C.summary(dated('A4','2027-01-06'),s,'2026-12-30',now).next.id,'A4','a date this week comes before an undated Must');
  assert.equal(C.summary(dated('A4','2027-01-07'),s,'2026-12-30',now).next.id,'A1');
  const waiting=C.summary(dated('t1b','2026-12-30'),s,'2026-12-30',now);
  same([waiting.urgent,waiting.next.id],[false,'A1'],'a locked track cannot be ticked, so its dates wait');
  s.gateCompleted={gB1:true,gB2:true};
  for (const [id,where] of [['A4','A'],['C3','C'],['t1b','t1']]) {
    q=C.summary(dated(id,'2026-12-30'),s,'2026-12-30',now);
    same([q.next.id,q.where],[id,where],'what is due is the next action, in any phase');
    assert.equal(q.urgent,true);
    assert.equal(q.late[0].id,id);
    assert.equal(q.alerts[0],'1 action due');
  }
  s.completed.t1b=true;
  assert.equal(C.summary(dated('t1b','2026-12-30'),s,'2026-12-30',now).urgent,false);
});
test('handoff is a link only and won deals stop generating reminders',()=>{
  const s=C.empty();
  const now=Date.UTC(2026,11,30);
  const p={stage:'proposal',lastUpdated:now-14*86400000};
  s.prospects=[p,{...p,stage:'meeting',followUp:'2026-12-30'},{...p,stage:'won',followUp:'2026-01-01'}];
  const q=C.summary(plan(),s,'2026-12-30',now);
  assert.equal(q.due.length,1);
  assert.equal(q.stale.length,1);
  assert.equal(q.urgent,true);
  assert.equal(C.projectURL('test-1'),'https://bobbynacario-design.github.io/enclave/?page=projects&projectId=test-1');
  assert.equal(C.projectURL('foo&action=delete'),C.projectURL(''));
});
test('runway includes business overhead, preserves zero tax and has no invented savings',()=>{
  assert.equal(C.totals(C.finance({})).months,null);
  const f=C.finance({monthly:{rent:30},bizOverhead:10,savings:200,projectedMonthly:50,taxRate:0,utilization:50});
  assert.equal(C.totals(f).months,5);
  assert.equal(C.totals(f).target,80);
  assert.equal(C.totals(f).net,10);
  assert.throws(()=>C.finance({utilization:0}));
  assert.throws(()=>C.finance({taxRate:100}));
});
test('a missing or broken plan reads as an empty one',()=>{
  for (const raw of [null,undefined,'x',{},{phases:[null,{title:'no id'}],track:null,milestones:'x'}]) {
    const q=C.summary(C.cleanPlan(raw),C.empty(),'2026-12-30');
    same([q.total,q.done,q.urgent,q.next===undefined,q.following],[0,0,false,true,null]);
  }
});
test('the plan stays out of the public site',()=>{
  assert.ok(!existsSync(new URL('./practice-data.js',import.meta.url)),'the plan is an account document, not a file here');
  const shipped=['../index.html','../sw.js','./practice-core.js','./practice-ui.js'].map(f=>readFileSync(new URL(f,import.meta.url),'utf8')).join('\n');
  assert.doesNotMatch(shipped,/PracticeData|practice-data\.js/);
});
test('a phase keeps what Scout should look for, and other edits leave it alone',()=>{
  const p=plan(),edit=(q,data)=>C.savePhase(q,'B',{title:'Outreach',timeframe:'',context:'',gate:'Gate B',...data});
  const set=edit(p,{scout:'  Sample events  '});
  assert.equal(C.phase(set,'B').scout,'Sample events');
  assert.equal(C.phase(edit(set,{}),'B').scout,'Sample events');
  assert.ok(!('scout' in C.phase(edit(set,{scout:' '}),'B')));
  assert.equal(C.phase(edit(p,{scout:'x'.repeat(700)}),'B').scout.length,600);
});
// 2026-12-30 is a Wednesday (a step day), 2026-12-31 the prompt day, 2027-01-02 a drill day.
test('the daily step follows the plan in order, one per action, and waits for what must be ticked first',()=>{
  const s=C.empty(), p=plan(), W='2026-12-30';
  const ids=()=>C.daily(p,s,W).pool.map(x=>x.id);
  same(ids(),['A1','A2-1','A4'],'an action without small steps is offered whole; A3 waits for A2');
  same(C.daily(p,s,W).kinds,['step','drill','prompt']);
  same([C.daily(p,s,'2026-12-31').kind,C.daily(p,s,'2027-01-02').kind],['prompt','drill']);
  s.completed.A1=true;
  let q=C.daily(p,s,W);
  same(q.item,{kind:'step',id:'A2-1',text:'Sample small step one',phase:'A',action:'Sample action A2',at:1,of:2});
  C.doStep(s,q.item,W);
  same(s.did,[{day:W,kind:'step',id:'A2-1',text:'Sample small step one'}]);
  assert.equal(C.readyToTick(p,s,'A2-1'),undefined);
  same(ids(),['A2-2','A4']);
  C.doStep(s,C.daily(p,s,W).item,W);
  assert.equal(C.readyToTick(p,s,'A2-2').id,'A2');
  same(ids(),['A4'],'all done but not ticked: nothing more from A2, and A3 still waits');
  s.completed.A2=true;
  assert.equal(C.readyToTick(p,s,'A2-2'),undefined);
  same(ids(),['A3-1','A4']);
  C.undoStep(s,'A2-1',W);
  same(s.did.map(r=>r.id),['A2-2']);
  const skipped=C.skipItem(p,'A','A2',true);
  same(C.daily(skipped,C.empty(),W).pool.map(x=>x.id),['A1','A3-1','A4'],'a skipped check holds nothing back');
});
test('earlier phases come first, a date within the week comes before them, and later phases wait',()=>{
  const s={...C.empty(),currentPhaseId:'B'}, p=plan();
  same(C.daily(p,s,'2026-12-30').pool.map(x=>x.phase),['A','A','A','B','B','B']);
  const dated=due=>C.saveItem(p,'B','B3',{text:'Dated',priority:'Should',due});
  assert.equal(C.daily(dated('2027-01-05'),s,'2026-12-30').item.id,'B3');
  assert.equal(C.daily(dated('2027-01-20'),s,'2026-12-30').item.id,'A1');
  same(C.daily(C.cleanPlan({}),C.empty(),'2026-12-30'),{kind:'',kinds:[],pool:[],item:null,today:[]});
});
test('a whole action comes back after a week; drills and prompts go round, least recent first',()=>{
  const s=C.empty(), p=plan();
  C.doStep(s,C.daily(p,s,'2026-12-30').item,'2026-12-30');
  assert.ok(!C.daily(p,s,'2027-01-05').pool.some(x=>x.id==='A1'));
  assert.ok(C.daily(p,s,'2027-01-06').pool.some(x=>x.id==='A1'));
  const drill=day=>{const x=C.daily(p,s,day,{kind:'drill'}).item;C.doStep(s,x,day);return x.id;};
  same([drill('2027-01-07'),drill('2027-01-08'),drill('2027-01-09')],['d1','d2','d1']);
  const prompt=C.daily(p,s,'2027-01-07',{kind:'prompt'});
  same(prompt.item,{kind:'prompt',id:'p1',text:'Try the sample',from:'Sample workflow',prompt:'Sample prompt, ready to paste'});
  C.doStep(s,prompt.item,'2027-01-07');
  const none=C.daily(p,s,'2027-01-07',{kind:'prompt'});
  same([none.kind,none.item],['prompt',null],'the only one is done today');
});
test('Try another passes each one over for a week and goes round when all have been',()=>{
  const s=C.empty(), p=plan(), W='2026-12-30';
  let view={};
  const seen=[C.daily(p,s,W).item.id];
  for (let i=0;i<15;i++) { view=C.another(p,s,W,view); seen.push(C.daily(p,s,W,view).item.id); }
  same(seen.slice(0,7),['A1','A2-1','A4','A1','A2-1','A4','A1']);
  assert.ok(seen.every((id,i)=>!i || id!==seen[i-1]),'never the same one twice running');
  view=C.another(p,s,W,{});
  assert.equal(C.daily(p,s,'2027-01-01',{rest:view.rest}).item.id,'A2-1','still resting two days later');
  assert.equal(C.daily(p,s,'2027-01-06',{rest:view.rest}).item.id,'A1','back after a week');
  const one={...C.empty(),completed:{A1:true,A4:true}};
  assert.equal(C.daily(p,one,W,C.another(p,one,W,{})).item.id,'A2-1','the only one left stays');
});
test('the count is this week from Monday, and this year',()=>{
  const s=C.empty();
  s.did=['2026-12-31','2027-01-01','2027-01-03','2027-01-04','2027-01-05'].map(day=>({day,kind:'step',id:day,text:'x'}));
  same(C.didCount(s,'2027-01-05'),{year:4,week:2});
  same(C.didCount(s,'2027-01-03'),{year:2,week:3});
  same(C.didCount(C.empty(),'2027-01-03'),{year:0,week:0});
});
test('small steps are edited one a line and keep their place when reworded',()=>{
  const p=plan(), A2=at=>C.items(at,'A').find(t=>t.id==='A2');
  const save=steps=>C.saveItem(p,'A','A2',{text:'Act',priority:'Must',steps,newId:'own-9'});
  same(A2(save('Sample small step one\n\n  Reworded two  \nThird')).steps,
    [{id:'A2-1',text:'Sample small step one'},{id:'A2-2',text:'Reworded two'},{id:'own-9-3',text:'Third'}]);
  same(A2(save('Sample small step two\nSample small step one')).steps.map(x=>x.id),['A2-2','A2-1'],'moved lines stay themselves');
  assert.ok(!('steps' in A2(save(' \n'))));
  same(A2(C.saveItem(p,'A','A2',{...A2(p),due:'2027-01-05'})).steps,A2(p).steps,'setting a date leaves them alone');
  assert.equal(C.items(C.saveItem(p,'A','A3',{text:'x',steps:'Waits still',newId:'n'}),'A')[2].steps[0].after,'A2');
});
