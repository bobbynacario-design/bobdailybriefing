import test from 'node:test';
import assert from 'node:assert/strict';
import './intelligence-search-core.js';
import './report-passages.js';
import './evidence-sets-core.js';

const core = globalThis.ReportPassages, sets = globalThis.EvidenceSetsCore;
const report = {id:'r1',title:'Ports',dateLabel:'Dec 2026',tags:['Trade']};
const index = core.build([{heading:'Shipping costs'},{text:'Storage and handling charges increased.'},
  {url:'https://example.org/ports',title:'Port bulletin'},
  {heading:'Shipping costs'},{text:'Export fees fell by 10%.'}]);

test('repeated headings and selected passages have distinct evidence identities and survive export',()=>{
  const now='2026-12-01T00:00:00Z';
  let state=sets.createSet({},'Costs',now,'review').state;
  const a=core.evidence(report,index,index.parts[1]);
  const b=core.evidence(report,index,index.parts[2]);
  const c=core.evidence(report,index,index.parts[1],'handling charges');
  const whole=core.evidence(report,index);
  assert.equal(a.url,'https://example.org/ports');
  assert.equal(b.url,'');
  assert.notEqual(a.id,b.id);
  for(const entry of [a,b,c,whole]) {
    const saved=sets.addItem(state,'review',entry,now);
    assert.ok(saved.changed);
    state=saved.state;
  }
  assert.equal(sets.addItem(state,'review',a,now).changed,false);
  const restored=sets.normalize(JSON.parse(JSON.stringify(state)));
  assert.equal(restored.sets[0].items.length,4);
  assert.equal(restored.sets[0].items[2].sectionId,b.sectionId);
  const note=sets.researchNote(restored,'review');
  assert.ok(note.includes('research / r1 #'+a.sectionId));
  assert.ok(note.includes('research / r1 #'+b.sectionId));
  assert.match(note,/Link: https:\/\/example.org\/ports/);
  assert.equal('sources' in restored.sets[0].items[0],false);
});

test('long text provides a bounded excerpt from the hit and headings rank above body matches',()=>{
  const data=core.build([{heading:'Evidence'},{text:'Earlier facts. '.repeat(3500)+'Costs at Manila ports increased. '+'Later details. '.repeat(50)},
    {heading:'Manila ports'},{text:'The fee schedule changed.'}]);
  const hits=core.matches(data,'manila ports');
  assert.equal(hits[0].title,'Manila ports');
  assert.match(hits[1].detail,/Costs at Manila ports increased/);
  assert.ok(hits[1].detail.length<=420);
  assert.equal(core.matches(data,'unrelated').length,0);
});

test('a source is tied to a passage only with unambiguous context, and unsafe links are dropped',()=>{
  const data=core.build([{heading:'A'},{text:'Common context in both. Unique reading here.'},
    {heading:'B'},{text:'Common context in both.'}],[
    {url:'https://example.org/shared',context:'Common context in both.'},
    {url:'https://example.org/unique',context:'Unique reading here.'},
    {url:'file:///private',context:'Unique reading here.'}]);
  assert.equal(data.parts[1].sources.length,1);
  assert.equal(data.parts[2].sources.length,0);
  assert.equal(data.sources.length,2);
  assert.equal(core.webUrl('https://user:password@example.org'),'');
  assert.equal(core.webUrl('not a url'),'');
});

test('edition comparison detects changed figures far into a section, additions, removals and links',()=>{
  const make=(n,title,link)=>core.build([{heading:'Rates'},{text:'Unchanged. '.repeat(600)+'Current price '+n+' units.'},
    {heading:title},{text:'Detail'},{url:link}]);
  const prev=make(120,'Old','https://example.org/old');
  const next=make(135,'New','https://example.org/new');
  const diff=core.compare(prev,next);
  assert.deepEqual(diff.changes.map(x=>x.kind),['Changed','Added','Removed']);
  assert.match(diff.changes[0].before,/120 units/);
  assert.match(diff.changes[0].after,/135 units/);
  assert.equal(diff.added[0].url,'https://example.org/new');
  assert.equal(diff.removed[0].url,'https://example.org/old');
  assert.deepEqual(core.compare(next,next),{changes:[],added:[],removed:[]});
});

test('a second change far beyond the excerpt surfaces with its units, date and context',()=>{
  const make=(intro,fee,deadline)=>core.build([{heading:'Storage'},{text:intro+'. '+'Background. '.repeat(900)+
    'Storage fee '+fee+' due '+deadline+'. Unchanged 25%.'}]);
  const diff=core.compare(make('Early','PHP 1,200.50','11 Dec 2026'),make('New','₱2,500','2027-01-15'));
  const change=diff.changes[0];
  assert.doesNotMatch(change.before,/fee/);
  assert.deepEqual(change.removedValues.items.map(x=>x.label),['PHP 1,200.50','11 Dec 2026']);
  assert.deepEqual(change.addedValues.items.map(x=>x.label),['₱2,500','2027-01-15']);
  assert.match(change.addedValues.items[0].context,/Storage fee/);
  assert.equal(change.id,'storage-1');
});

test('value comparisons ignore reordering, count duplicates and bound large lists',()=>{
  const make=text=>core.build([{heading:'Values'},{text}]);
  const change=core.compare(make('10% 10% 10% 2 days'),make('2 days 10%')).changes[0];
  assert.equal(change.removedValues.items[0].count,2);
  assert.equal(change.addedValues.total,0);
  const many=core.compare(make('None'),make(Array.from({length:50},(_,i)=>i+'%').join(' '))).changes[0];
  assert.equal(many.addedValues.total,50);
  assert.equal(many.addedValues.items.length,12);
});

test('saved Library answers retain bounded source snapshots after Ask history expires',()=>{
  const state=sets.createSet({},'Evidence',Date.now(),'set').state;
  const saved=sets.addItem(state,'set',{id:'ask:test:answer',source:'Ask',title:'Rates',reportRefs:[
    {ref:'S1',appRef:'r1',sectionId:'prices-1',title:'Rates',excerpt:'a'.repeat(900),html:'private'},
    {appRef:'outside/path'}]});
  const rows=sets.normalize(JSON.parse(JSON.stringify(saved.state))).sets[0].items[0].reportRefs;
  assert.equal(rows.length,1);
  assert.equal(rows[0].sectionId,'prices-1');
  assert.equal(rows[0].excerpt.length,420);
  assert.equal('html' in rows[0],false);
});
