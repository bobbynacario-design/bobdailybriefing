import {test} from 'node:test';import assert from 'node:assert/strict';
import {TAG_MODEL,SCHEMA,smallImage,cleanTag,cleanTagStore,pruneTagStore,needsTag,attachTags,tagNewItems} from './clothing-tags.js';
const now=Date.parse('2026-12-02T01:00:00.000Z'),at=new Date(now).toISOString();
const item=(id,image='https://cdn.shopify.com/s/files/1/'+id+'.jpg?v=1')=>({id,brand:'Penshoppe',name:'Relaxed Resort Shirt '+id,category:'Tops',color:'Ivory',image,price:499,originalPrice:1099});
const photo=(type='image/jpeg')=>async()=>({ok:true,status:200,headers:{get:()=>type},arrayBuffer:async()=>new Uint8Array([1,2,3]).buffer});
// A fake Messages API: answers each numbered item in the request.
function fakeClient(answer=n=>({n,color:'Cream',pattern:'Plain',fit:'Relaxed',look:'Classic',flags:[]})){
  const calls=[];
  return {calls,messages:{create:async req=>{calls.push(req);const n=req.messages[0].content.filter(c=>c.type==='image').length;
    return {stop_reason:'end_turn',usage:{input_tokens:400*n,output_tokens:40*n},content:[{type:'text',text:JSON.stringify({items:Array.from({length:n},(_,k)=>answer(k+1)).filter(Boolean)})}]};}}};
}
test('Shopify and H&M photos are requested at 480 px; other hosts stay as listed and http is refused',()=>{
  assert.equal(smallImage('https://cdn.shopify.com/s/files/1/a.jpg?v=1'),'https://cdn.shopify.com/s/files/1/a.jpg?v=1&width=480');
  assert.equal(smallImage('https://image.hm.com/assets/hm/79/a.jpg'),'https://image.hm.com/assets/hm/79/a.jpg?imwidth=480');
  assert.equal(smallImage('https://static.nike.com/a/images/t_PDP_1280_v1/a.png'),'https://static.nike.com/a/images/t_PDP_1280_v1/a.png');
  assert.equal(smallImage('http://cdn.shopify.com/a.jpg'),'');assert.equal(smallImage(''),'');
});
test('a tag keeps only the fixed values; anything invented drops the tag or the flag',()=>{
  assert.deepEqual(cleanTag({color:'Navy',pattern:'Striped',fit:'Slim',look:'Smart',flags:['Big logo','Sparkly','Big logo']},at),{color:'Navy',pattern:'Striped',fit:'Slim',look:'Smart',flags:['Big logo'],at});
  assert.equal(cleanTag({color:'Mauve',pattern:'Plain',fit:'Slim',look:'Classic',flags:[]},at),null);
  assert.equal(cleanTag({color:'Navy',pattern:'Plain',fit:'Slim',look:'Goth',flags:[]},at),null);
  // Every object in the response schema forbids extra keys, as JSON outputs require.
  assert.equal(SCHEMA.additionalProperties,false);assert.equal(SCHEMA.properties.items.items.additionalProperties,false);
});
test('new deals are read once, in batches, and the feed carries each tag as photo',async()=>{
  const feed={items:[item('a'),item('b'),item('c'),{...item('d'),image:''}]},client=fakeClient();
  const {store,result}=await tagNewItems(feed,{tags:{},failed:{}},{client,fetchImpl:photo(),now,batch:2});
  assert.equal(client.calls.length,2);assert.equal(client.calls[0].model,TAG_MODEL);assert.equal(client.calls[0].output_config.format.type,'json_schema');assert.equal(client.calls[0].output_config.effort,'low');
  assert.deepEqual(Object.keys(store.tags).sort(),['a','b','c']);assert.equal(result.tagged,3);assert.equal(result.calls,2);assert.deepEqual(result.usage,{inputTokens:1200,outputTokens:120,cachedTokens:0});
  // Each photo sits right after its own numbered listing line.
  const content=client.calls[0].messages[0].content;assert.match(content[0].text,/^Item 1: Penshoppe · Relaxed Resort Shirt a · Tops · listed colour Ivory$/);assert.equal(content[1].type,'image');assert.equal(content[1].source.media_type,'image/jpeg');
  const out=attachTags(feed,store);assert.deepEqual(out.items[0].photo,{color:'Cream',pattern:'Plain',fit:'Relaxed',look:'Classic',flags:[]});assert.equal(out.items[3].photo,undefined);
  // A second run has nothing to read.
  const again=fakeClient(),second=await tagNewItems(feed,store,{client:again,fetchImpl:photo(),now});assert.equal(again.calls.length,0);assert.equal(second.result.pending,0);
});
test('a photo that cannot be fetched or a missing answer is retried at most three times',async()=>{
  const feed={items:[item('a'),item('b')]};
  let store={tags:{},failed:{}};
  for(let run=0;run<3;run++)({store}=await tagNewItems(feed,store,{client:fakeClient(n=>n===1?null:{n,color:'Black',pattern:'Plain',fit:'Regular',look:'Classic',flags:[]}),fetchImpl:photo(),now}));
  assert.equal(store.failed.a.n,3);assert.ok(store.tags.b);assert.equal(needsTag(feed.items[0],store),false);
  const avif=await tagNewItems({items:[item('x')]},{tags:{},failed:{}},{client:fakeClient(),fetchImpl:photo('image/avif'),now});
  assert.equal(avif.store.failed.x.n,1);assert.equal(avif.result.calls,0);
});
test('an API error stops the run, keeps the tags read so far and never throws',async()=>{
  let n=0;const client={messages:{create:async req=>{if(++n>1){const e=Error('rate limited');e.status=429;throw e;}return fakeClient().messages.create(req);}}};
  const {store,result}=await tagNewItems({items:['a','b','c','d'].map(id=>item(id))},{tags:{},failed:{}},{client,fetchImpl:photo(),now,batch:2,concurrency:1});
  assert.equal(Object.keys(store.tags).length,2);assert.match(result.error,/^429 rate limited/);assert.equal(result.pending,2);
  // A refusal or truncated answer counts as a failed read, not a tag.
  const refused={messages:{create:async()=>({stop_reason:'refusal',usage:{input_tokens:10,output_tokens:0},content:[]})}};
  const r=await tagNewItems({items:[item('z')]},{tags:{},failed:{}},{client:refused,fetchImpl:photo(),now});assert.equal(r.store.failed.z.n,1);
});
test('the tag store keeps live deals and recent reads, and drops old failures',()=>{
  const old='2026-10-01T00:00:00.000Z',raw={tags:{live:{color:'Navy',pattern:'Plain',fit:'Slim',look:'Classic',flags:[],at:old},gone:{color:'Navy',pattern:'Plain',fit:'Slim',look:'Classic',flags:[],at:old},recent:{color:'Navy',pattern:'Plain',fit:'Slim',look:'Classic',flags:[],at},bad:{color:'?'}},failed:{live:{n:1,at},gone:{n:2,at},stale:{n:1,at:old}}};
  const p=pruneTagStore(cleanTagStore(raw),['live','stale'],now);
  assert.deepEqual(Object.keys(p.tags).sort(),['live','recent']);assert.deepEqual(Object.keys(p.failed),[]);
});
