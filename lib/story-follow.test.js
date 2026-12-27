import {test} from 'node:test';
import assert from 'node:assert/strict';
import './story-runs-core.js';
import './story-follow.js';
import './briefing-prompt-core.js';
const F=globalThis.StoryFollowCore;
const plain=(v)=>JSON.parse(JSON.stringify(v));
const story=(headline,body='',extra={})=>({headline,body,source:'ABC',url:'https://example.org/'+F.keyOf(headline),...extra});
// Seventy unrelated stories, so that the scan can tell common words from rare ones.
const pad=(n)=>'q'+String.fromCharCode(97+n%26)+String.fromCharCode(97+Math.floor(n/26)%26);
const filler=Array.from({length:70},(_,i)=>story(`Report ${pad(i)}one ${pad(i)}two on cyber market prices`,`Analysts at ${pad(i)}three expect higher prices and cyber claims for insurers, regulators said.`));
const entry=(day,...stories)=>({day,stories:stories.map((s,index)=>({section:'insurance',index,story:s}))});
const past=entry('2026-12-01',...filler);
const seed=story('Woolworths shuts online shopping after further cyber incident','The retailer took its website down. A spokesperson for Woolworths said orders would be refunded.');
const next=story('Update: Woolworths says online shopping stays shut until 2027','The outage at Woolworths has cost $180 million, and online orders stay off.');
const side=story('Directors face cover questions once Woolworths reopens','Lawyers expect shareholder suits against the retailer over refunded orders. Policies written before June may exclude governance failures, and brokers want wording tested. Premiums for large companies could climb again next renewal season.');
const other=story('Perth storm cuts power to thousands','Western Power crews worked overnight to repair lines after lightning.');
const followed=(day='2026-12-09',s=seed)=>F.start({},s,'insurance',day,1);

test('following keeps the story; the same one twice is one follow, and the thirteenth is refused',()=>{
  const one=followed(),item=one.items[one.id];
  assert.deepEqual([item.headline,item.day,item.section,item.updates.length],[seed.headline,'2026-12-09','insurance',0]);
  const again=F.start(one.items,{...seed,headline:'Update: '+seed.headline.toUpperCase()},'insurance','2026-12-10',2);
  assert.deepEqual([again.id,Object.keys(again.items).length,again.items[one.id].day],[one.id,1,'2026-12-09']);
  let items={};
  for(let i=0;i<F.LIMIT;i++)items=F.start(items,filler[i],'x','2026-12-01',i).items;
  assert.deepEqual([F.start(items,seed,'x','2026-12-09',1).error,Object.keys(items).length],['limit',F.LIMIT]);
  assert.equal(F.start({},{headline:''},'x','2026-12-09',1).error,'story');
  assert.deepEqual(plain(F.stop(one.items,one.id)),{});
});

test('a clear development joins, a looser one is asked about, an unrelated one is neither',()=>{
  const {id,items}=followed(),r=F.scan(items,[past,entry('2026-12-09',seed),entry('2026-12-17',other,next,side)]);
  assert.deepEqual(plain(r.sure.map((f)=>[f.id,f.day,f.index,f.story.headline])),[[id,'2026-12-17',1,next.headline]]);
  assert.deepEqual(r.maybe.map((f)=>f.story.headline),[side.headline]);
  assert.ok(![...r.sure,...r.maybe].some((f)=>f.story===other));
  assert.ok(!r.sure.some((f)=>f.story===filler[0]),'shared common words are not a match');
});

test('a story the build labelled is asked about however different its words, and never joins by itself',()=>{
  // 22 and 23 Dec 2026: the forecast he followed, then what it led to.
  const heat=story('Worst heat conditions since Cudlee Creek forecast for SA','Adelaide reached 39.8C on Monday. Catastrophic fire conditions and dry lightning are forecast.');
  const cuts=(follows)=>story('Preventive bushfire power cuts may not trigger business interruption cover','SA Power Networks deliberately cut supply to 11,000 customers on the Yorke Peninsula.',{follows});
  const {id,items}=followed('2026-12-22',heat),look=(list,day,s)=>F.scan(list,[past,entry('2026-12-22',heat,seed),entry(day,s,other,next)]);
  assert.equal(look(items,'2026-12-23',cuts('')).maybe.length,0,'the words alone say nothing');
  const r=look(items,'2026-12-23',cuts(id));
  assert.deepEqual([r.sure.length,plain(r.maybe.map((f)=>[f.id,f.day]))],[0,[[id,'2026-12-23']]]);
  assert.equal(look(items,'2026-12-23',cuts('fnotmine')).maybe.length,0,'a label for a story he no longer follows');
  assert.equal(look(items,'2026-12-20',cuts(id)).maybe.length,0,'nothing from before he followed it');
  assert.equal(look(F.refuse(items,id,F.keyOf(cuts(id).headline)),'2026-12-23',cuts(id)).maybe.length,0,'No is remembered');
  // The label outranks a middling likeness to another story, not a clear one.
  const two=F.start(items,seed,'insurance','2026-12-22',2),both=(s)=>{const r=look(two.items,'2026-12-23',s),of=(a)=>plain(a.filter((f)=>f.story===s).map((f)=>f.id));return [of(r.sure),of(r.maybe)];};
  assert.deepEqual([both({...side}),both({...side,follows:id})],[[[],[two.id]],[[],[id]]]);
  assert.deepEqual(both({...next,headline:next.headline+' at least',follows:id}),[[two.id],[]]);
});

test('the same headline again is a rerun, and an added report is not found twice',()=>{
  const {id,items}=followed(),days=[past,entry('2026-12-09',seed),entry('2026-12-12',{...seed,headline:'Update: '+seed.headline}),entry('2026-12-17',next)];
  const found=F.scan(items,days).sure;
  assert.deepEqual(found.map((f)=>f.day),['2026-12-17']);
  const added=F.add(items,found);
  assert.deepEqual(plain(added[id].updates.map((u)=>[u.day,u.url])),[['2026-12-17',next.url]]);
  assert.equal(F.scan(added,days).sure.length,0);
  assert.deepEqual(plain(F.add(added,found)),plain(added),'adding again changes nothing');
});

test('the four quietest of twelve are the ones the morning build does not search for',()=>{
  let items={};
  for(let i=0;i<F.LIMIT;i++)items=F.start(items,filler[i],'x','2026-12-'+(10+i),i).items;
  const ids=Object.keys(items).sort((a,b)=>items[a].day<items[b].day?-1:1);
  assert.deepEqual(F.unsearched(items),ids.slice(0,4).reverse());
  assert.equal(globalThis.BriefingPromptCore.cleanFollows(items).length,F.LIMIT,'every story he can follow is given to the build');
  // A new report brings the quietest one back in, and stopping one does too.
  assert.ok(!F.unsearched(F.add(items,[{id:ids[0],day:'2026-12-30',story:next}])).includes(ids[0]));
  assert.deepEqual(F.unsearched(F.stop(items,ids[11])),ids.slice(0,3).reverse());
  assert.deepEqual(F.unsearched(followed().items),[]);
});

test('Not this story takes a report out and keeps it out',()=>{
  const {id,items}=followed(),days=[past,entry('2026-12-17',next)],added=F.add(items,F.scan(items,days).sure);
  const refused=F.refuse(added,id,F.keyOf(next.headline));
  assert.equal(refused[id].updates.length,0);
  assert.equal(F.scan(refused,days).sure.length+F.scan(refused,days).maybe.length,0);
  assert.equal(F.add(refused,[{id,day:'2026-12-17',story:next}])[id].updates.length,0);
  assert.equal(F.refuse(added,id,added[id].key)[id].updates.length,1,'the followed story itself cannot be refused');
});

test('earlier reports join only on a strong match, and are never asked about',()=>{
  const {items}=followed('2026-12-17',next),r=F.scan(items,[past,entry('2026-12-09',seed),entry('2026-12-10',side),entry('2026-12-17',next)]);
  assert.deepEqual(r.sure.map((f)=>f.day),['2026-12-09']);
  assert.equal(r.maybe.length,0);
});

test('too few briefings on hand give no answer',()=>{
  const {items}=followed();
  assert.deepEqual(plain(F.scan(items,[entry('2026-12-09',seed),entry('2026-12-17',next)])),{sure:[],maybe:[]});
});

test('the timeline runs oldest first, and new figures are measured from the report before',()=>{
  const {id,items}=followed(),item=F.add(items,[{id,day:'2026-12-17',story:next}])[id];
  assert.deepEqual(plain(F.timeline(item).map((u)=>[u.day,!!u.followed])),[['2026-12-09',true],['2026-12-17',false]]);
  assert.deepEqual(plain(F.newFigures(item,F.keyOf(next.headline),next)),{since:'2026-12-09',figures:['$180 million']});
  assert.equal(F.newFigures(item,item.key,seed),null,'nothing comes before the first report');
});

test('saved follows are cleaned: bad rows, bad links and repeats go, and the newest reports are kept',()=>{
  const {id,items}=followed(),many=Array.from({length:40},(_,i)=>({id,day:'2026-12-'+String(10+i%20).padStart(2,'0'),story:story('Report number '+pad(i))}));
  const full=F.add(items,many)[id];
  assert.equal(full.updates.length,F.MAX_UPDATES);
  assert.equal(full.updates.at(-1).day,'2026-12-29');
  const messy=F.clean({[id]:{...items[id],url:'javascript:alert(1)',updates:[null,{headline:'x'},{headline:'Good',day:'2026-12-10'},{headline:'good!',day:'2026-12-11'}]},'../bad':items[id],f2:null});
  assert.deepEqual([Object.keys(messy),messy[id].url,messy[id].updates.length],[[id],'',1]);
  for(const none of [null,undefined,'x',[]])assert.deepEqual(plain(F.clean(none)),{});
});

test('a briefing is one entry a day, dated by its own date',()=>{
  const data=(date,h)=>({date,sections:{ph:[story(h)],watch:[story('w')]}});
  const e=F.entriesFrom([{data:data('Tuesday, December 22, 2026','a')},{data:data('2026-12-21','b')}],data('Tuesday, December 22, 2026','c'));
  assert.deepEqual(plain(e.map((x)=>[x.day,x.stories.map((s)=>s.story.headline)])),[['2026-12-21',['b']],['2026-12-22',['c']]]);
});
