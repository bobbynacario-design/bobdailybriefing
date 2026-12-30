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

test('solo records and review answers survive import without Enclave tasks or team data',()=>{
  const before=C.empty();
  before.completed.A2=false;
  const raw={completed:{A1:true,A2:true,B1:true,t1a:true,P1:true},currentPhaseId:'P1',lastPhasePerMode:{solo:'B'},
    prospects:{solo:[{id:4,name:'Alex',owner:'private'}],client:[{name:'Project X'}]},
    achieved:{m2:true},milestoneDate:{m2:'2026'},savedReviews:{2:{answers:{d0:'Offer',t1:'private'}}}};
  const {state}=C.migrate(plan(),raw,before);
  assert.equal(state.currentPhaseId,'B');
  assert.equal(state.completed.A1,true);
  assert.equal(state.completed.A2,false);
  assert.equal(state.completed.t1a,true);
  assert.equal(state.completed.P1,undefined);
  assert.equal(state.milestoneDate.m2,'2026');
  assert.equal(state.prospects.length,1);
  assert.ok(!JSON.stringify(state).includes('private'));
  assert.equal(state.reviews['Praxis 2'].answers.d0,'Offer');
  assert.throws(()=>C.migrate(plan(),raw,state),/No new/);
  assert.equal(before.completed.A1,undefined);
});
test('an imported phase counts only when something in it is ticked',()=>{
  const start = raw => C.migrate(plan(),{projectId:'link',...raw},C.empty()).state.currentPhaseId;
  assert.equal(start({currentPhaseId:'C'}),'A','a tab last looked at is not progress');
  assert.equal(start({currentPhaseId:'C',completed:{B1:true}}),'B','the furthest phase with a tick');
  assert.equal(start({currentPhaseId:'C',gateCompleted:{gC1:true}}),'C');
});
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
