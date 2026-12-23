import {test} from 'node:test';import assert from 'node:assert/strict';
import {STYLIST_MODEL,SCHEMA,SYSTEM,MAX_PICKS,loadShopping,profileText,stylistDue,cleanPicks,runStylist,pickedBefore,phtDay,hash} from './clothing-stylist.js';
const now=Date.parse('2026-12-02T01:00:00.000Z'),at=new Date(now-3600000).toISOString(),lib=loadShopping();
const deal=(id,o)=>({id,brand:'H&M',name:'Regular Fit Polo '+id,color:'Navy',category:'Tops',price:700,originalPrice:1400,url:'https://www2.hm.com/en_ph/productpage.'+id+'.html',image:'https://image.hm.com/assets/hm/'+id+'.jpg',checkedAt:at,sizesCheckedAt:at,availableSizes:['M'],sizeSystem:'Labelled clothing',currency:'PHP',...o});
const feed={generatedAt:at,items:[deal('a'),deal('b',{name:'Regular Fit Linen Shirt b'}),deal('c',{image:''}),deal('d')]};
const prefs={uid:'u1',taste:{colors:['Navy'],patterns:['Plain'],fits:['Regular'],age:47,looks:['Classic','Smart']},wardrobe:{polo:1,resort:0},feedback:[{id:'x',name:'Air Jordan Ultra',vote:'like',reason:'other',features:{}}]};
const photo=async()=>({ok:true,status:200,headers:{get:()=>'image/jpeg'},arrayBuffer:async()=>new Uint8Array([1,2,3]).buffer});
// A fake Messages API with the streaming helper the stylist uses.
function fakeClient(answer={picks:[{n:2,why:'Linen in navy breathes in Manila heat and dresses up for dinner.',wear_with:'chinos, white sneakers'},{n:1,why:'A clean navy polo.',wear_with:''}],note:'Short of trousers today.'},extra={}){
  const calls=[];
  return {calls,messages:{stream:req=>{calls.push(req);return {finalMessage:async()=>{if(extra.error)throw Object.assign(Error(extra.error),{status:529});
    return {stop_reason:extra.stop || 'end_turn',usage:{input_tokens:9000,output_tokens:1200},content:[{type:'text',text:JSON.stringify(answer)}]};}};}}};
}
test('his profile reads as plain lines: age, looks, wardrobe gaps and what he liked; never his account',()=>{
  lib.TR.use([],phtDay(now));const text=profileText(prefs,lib,now);
  assert.match(text,/Age 47\./);assert.match(text,/Looks he wears: Classic, Smart\./);assert.match(text,/Gaps: polos, resort shirts./);assert.match(text,/He liked: Air Jordan Ultra/);
  assert.doesNotMatch(text,/u1/);
});
test('the stylist runs once a Manila day, once more if his profile changes, and whenever asked',()=>{
  const day='2026-12-02';
  assert.equal(stylistDue(null,{day,profileHash:'a'}),true);
  assert.equal(stylistDue({day:'2026-12-01',profileHash:'a'},{day,profileHash:'a'}),true);
  assert.equal(stylistDue({day,profileHash:'a',runsToday:1},{day,profileHash:'a'}),false);
  assert.equal(stylistDue({day,profileHash:'a',runsToday:1},{day,profileHash:'b'}),true);
  assert.equal(stylistDue({day,profileHash:'a',runsToday:2},{day,profileHash:'b'}),false);
  assert.equal(stylistDue({day,profileHash:'a',runsToday:2},{day,profileHash:'a',force:true}),true);
});
test('picks are checked against the shortlist shown: real numbers, no repeats, at most six, a reason each',()=>{
  const items=Array.from({length:9},(_,k)=>({item:{id:'i'+(k+1)}}));
  const raw={picks:[{n:3,why:' Good  cut. ',wear_with:'jeans'},{n:3,why:'again',wear_with:''},{n:0,why:'x',wear_with:''},{n:12,why:'x',wear_with:''},{n:4,why:'',wear_with:''},...[5,6,7,8,9,1].map(n=>({n,why:'ok',wear_with:''}))],note:' Thin day. '};
  const r=cleanPicks(raw,items);
  assert.deepEqual(r.picks.map(p=>p.id),['i3','i5','i6','i7','i8','i9']);assert.equal(r.picks.length,MAX_PICKS);
  assert.deepEqual(r.picks[0],{id:'i3',why:'Good cut.',wearWith:'jeans'});assert.equal(r.note,'Thin day.');
  assert.deepEqual(cleanPicks(null,items),{picks:[],note:''});
  // Every object in the response schema forbids extra keys, as JSON outputs require.
  assert.equal(SCHEMA.additionalProperties,false);assert.equal(SCHEMA.properties.picks.items.additionalProperties,false);
  // He reads the lines himself, so the stylist writes to him as you.
  assert.match(SYSTEM,/write to him as "you" and "your"/);
});
test('one stylist run: photos of the shortlist with their listings, the picks stored by deal id',async()=>{
  const client=fakeClient(),r=await runStylist({feed,prefs,uid:'u1',trips:[],previous:null,client,fetchImpl:photo,now,lib});
  assert.equal(client.calls.length,1);const req=client.calls[0];
  assert.equal(req.model,STYLIST_MODEL);assert.equal(req.output_config.format.type,'json_schema');assert.equal(req.output_config.effort,'medium');
  const content=req.messages[0].content;assert.match(content[0].text,/^His profile:\nLives in Manila\./);
  // The deal without a photo is not shown; each photo follows its own numbered line.
  assert.equal(content.filter(c=>c.type==='image').length,3);assert.match(content[1].text,/^Item 1: H&M · /);assert.equal(content[2].type,'image');
  assert.ok(!content.some(c=>c.type==='text' && /Polo c/.test(c.text)));
  const shown=content.filter(c=>c.type==='text' && /^Item \d/.test(c.text)).map(c=>c.text);
  const id=n=>feed.items.find(i=>shown[n-1].includes(i.name)).id;
  assert.deepEqual(r.doc.picks.map(p=>p.id),[id(2),id(1)]);assert.equal(r.doc.picks[0].wearWith,'chinos, white sneakers');
  assert.equal(r.doc.uid,'u1');assert.equal(r.doc.kind,'shopping-stylist');assert.equal(r.doc.day,phtDay(now));assert.equal(r.doc.runsToday,1);assert.equal(r.doc.considered,3);assert.equal(r.doc.note,'Short of trousers today.');
  assert.deepEqual(r.usage,{inputTokens:9000,outputTokens:1200,cachedTokens:0});assert.equal(r.calls,1);
  // Not due again today with the same profile.
  const again=await runStylist({feed,prefs,uid:'u1',trips:[],previous:r.doc,client,fetchImpl:photo,now,lib});
  assert.equal(again.doc,null);assert.equal(client.calls.length,1);
});
test('no key, an API error or a refusal keeps the earlier picks',async()=>{
  const base={feed,prefs,uid:'u1',trips:[],previous:null,fetchImpl:photo,now,lib};
  assert.deepEqual(await runStylist({...base,client:null}),{doc:null,summary:'stylist skipped (no ANTHROPIC_API_KEY)'});
  const failed=await runStylist({...base,client:fakeClient(undefined,{error:'Overloaded'})});
  assert.equal(failed.doc,null);assert.match(failed.error,/^529 Overloaded/);
  const refused=await runStylist({...base,client:fakeClient(undefined,{stop:'refusal'})});
  assert.equal(refused.doc,null);assert.equal(refused.calls,1);assert.equal(refused.error,'refusal');
  assert.equal(hash('a'),hash('a'));assert.notEqual(hash('a'),hash('b'));
});
test('open shopping needs and the colours he owns reach the stylist, and a changed need earns a second run',async()=>{
  const more={...prefs,wardrobe:{polo:1,resort:0,jeans:2},wardrobeColors:{polo:['Navy','White'],resort:['Blue'],jeans:['Black']},needs:[{id:'n1',text:'Linen shirt for dinners',category:'Tops',garment:'Shirt',budget:2000},{id:'n2',text:'Old need',fulfillment:{purchaseId:'',at}}]};
  const text=profileText(more,lib,now);
  assert.match(text,/Shopping list: Linen shirt for dinners \(tops, shirt, up to ₱2,000\)\./);assert.doesNotMatch(text,/Old need/);
  assert.match(text,/Colours of what he owns: polos white, navy; dark jeans black\./,'a piece he owns none of has no colours');
  assert.notEqual(hash(text),hash(profileText(prefs,lib,now)));assert.doesNotMatch(profileText(prefs,lib,now),/Shopping list|Colours of what/);
  const client=fakeClient();await runStylist({feed,prefs:more,uid:'u1',trips:[],previous:null,client,fetchImpl:photo,now,lib});
  const shown=client.calls[0].messages[0].content.filter(c=>/^Item \d/.test(c.text || '')).map(c=>c.text);
  assert.match(shown.find(t=>/Linen Shirt b/.test(t)),/on his shopping list: Linen shirt for dinners/);assert.ok(!shown.some(t=>/Polo/.test(t) && /shopping list/.test(t)));
  // 23 Dec 2026: with no colours recorded it wrote "navy polos" and "beige chinos" to a man with no chinos.
  assert.match(SYSTEM,/never chinos/);assert.match(SYSTEM,/Name a colour only when "Colours of what he owns" lists it/);
  assert.match(SYSTEM,/on his shopping list/);assert.match(SYSTEM,/in stock in his size/);
});
test('a deal whose size was not seen in stock never reaches the stylist',async()=>{
  const client=fakeClient(),odd={...feed,items:[deal('a'),deal('u',{availableSizes:null}),deal('v',{availableSizes:['S'],sizeRun:['S','M']}),deal('w',{sizesCheckedAt:new Date(now-49*3600000).toISOString()})]};
  const r=await runStylist({feed:odd,prefs,uid:'u1',trips:[],previous:null,client,fetchImpl:photo,now,lib});assert.equal(r.doc.considered,1);
});
test('past picks are remembered by first day for ninety days, so a later purchase can be traced',async()=>{
  const day='2026-12-23',previous={day:'2026-12-22',picks:[{id:'b'},{id:'c'}],picked:{a:'2026-10-01',c:'2026-12-10',old:'2026-08-01','bad id':'2026-12-01',x:'soon'}};
  assert.deepEqual(pickedBefore(previous,[{id:'c'},{id:'d'}],day),{d:day,b:'2026-12-22',c:'2026-12-10',a:'2026-10-01'});
  assert.deepEqual(pickedBefore(null,[],day),{});
  // The first run after this shipped starts from the picks already stored; an empty day keeps the record.
  const run=over=>runStylist({feed,prefs,uid:'u1',trips:[],previous:{day:'2026-12-01',picks:[{id:'z'}]},client:fakeClient(),fetchImpl:photo,now,lib,...over});
  const r=await run();assert.equal(r.doc.picked.z,'2026-12-01');assert.equal(Object.keys(r.doc.picked).length,3);
  assert.deepEqual((await run({feed:{...feed,items:[]}})).doc.picked,{z:'2026-12-01'});
});
test('the stylist reads the store’s fabric figures, and is told when there are none',async()=>{
  assert.match(SYSTEM,/mostly polyester needs a strong reason/);assert.match(SYSTEM,/never called breathable/);
  const client=fakeClient(),[one,two]=feed.items.filter(i=>i.image && i.category!=='Footwear'),told={...feed,items:feed.items.map(i=>i===one?{...i,fabric:{Cotton:60,Polyester:40}}:i)};
  await runStylist({feed:told,prefs,uid:'u1',trips:[],previous:null,client,fetchImpl:photo,now,lib});
  const said=i=>client.calls[0].messages[0].content.find(c=>c.type==='text' && /^Item /.test(c.text) && c.text.includes(i.name)).text;
  assert.match(said(one),/fabric \(store's figures\): 60% cotton, 40% polyester/);assert.match(said(two),/fabric not stated|fabric named: /);
});
