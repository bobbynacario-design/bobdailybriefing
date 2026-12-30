import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const window = {};
for (const module of ['practice-data','practice-core','weekly-review-core']) {
  vm.runInNewContext(readFileSync(new URL('./'+module+'.js', import.meta.url),'utf8'),{window,globalThis:window});
}
const C = window.PracticeCore, D = window.PracticeData;
test('solo records and review answers survive import without Enclave tasks or team data',()=>{
  const before=C.empty();
  before.completed.A2=false;
  const raw={completed:{A1:true,A2:true,ew1a:true,P1:true},currentPhaseId:'P1',lastPhasePerMode:{solo:'B'},
    prospects:{solo:[{id:4,name:'Alex',owner:'private'}],client:[{name:'Project X'}]},
    achieved:{m2:true},milestoneDate:{m2:'2026'},savedReviews:{2:{answers:{d0:'Offer',t1:'private'}}}};
  const {state}=C.migrate(raw,before);
  assert.equal(state.currentPhaseId,'B');
  assert.equal(state.completed.A1,true);
  assert.equal(state.completed.A2,false);
  assert.equal(state.completed.ew1a,true);
  assert.equal(state.completed.P1,undefined);
  assert.equal(state.milestoneDate.m2,'2026');
  assert.equal(state.prospects.length,1);
  assert.ok(!JSON.stringify(state).includes('private'));
  assert.equal(state.reviews['Praxis 2'].answers.d0,'Offer');
  assert.throws(()=>C.migrate(raw,state),/No new/);
  assert.equal(before.completed.A1,undefined);
});
test('gates and weekly commitment use the active solo phase',()=>{
  const s=C.empty();
  const first=C.summary(s,'2026-12-30').next;
  s.completed[first.id]=true;
  const q=C.summary(s,'2026-12-30');
  assert.equal(q.done,1);
  assert.equal(q.total,46);
  assert.notEqual(q.next.id,first.id);
  assert.ok(!C.cleared(s,'C'));
  for (const g of C.phase('C').gate.criteria) s.gateCompleted[g.id]=true;
  assert.ok(C.cleared(s,'C'));
  assert.ok(window.WeeklyReviewCore.suggestions({practiceMove:q.next.text},'2026-12-28').some(i=>i.area==='work' && i.text===q.next.text));
});
test('handoff is a link only and won deals stop generating reminders',()=>{
  const s=C.empty();
  const now=Date.UTC(2026,11,30);
  const p={stage:'proposal',lastUpdated:now-14*86400000};
  s.prospects=[p,{...p,stage:'meeting',followUp:'2026-12-30'},{...p,stage:'won',followUp:'2026-01-01'}];
  const q=C.summary(s,'2026-12-30',now);
  assert.equal(q.due.length,1);
  assert.equal(q.stale.length,1);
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
test('only solo data is available in reference material',()=>{
  assert.equal(D.phases.length,5);
  assert.equal(D.expertWitnessPhases.length,4);
  assert.equal(D.milestonesList.length,12);
  assert.equal(D.clientPhases,undefined);
});
