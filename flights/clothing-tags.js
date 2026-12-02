// Photo check for clothing deals. Product names rarely say the cut, the
// design or the look (on 1 Dec 2026 only 17% named a fit and 14% a design),
// so a small Claude Haiku call reads each new deal's photo once for its main
// colour, design, cut, look and any loud details. Tags are cached by item id in
// briefings-bob/shopping-tags, so a deal is read once however long it stays.
// The check never stops the scout: a failure keeps the earlier tags.
import Anthropic from '@anthropic-ai/sdk';

export const TAG_MODEL='claude-haiku-5-5';
export const TAG_FEATURE='clothing-photo-tags';
export const TAG_COLORS=['Black','White','Grey','Navy','Blue','Beige','Cream','Brown','Green','Red','Burgundy','Purple','Pink','Orange','Yellow','Teal','Multi'];
export const TAG_PATTERNS=['Plain','Striped','Printed / graphic','Patterned'];
export const TAG_FITS=['Slim','Regular','Relaxed','Oversized','Boxy','Unclear'];
export const TAG_LOOKS=['Classic','Smart','Sporty','Streetwear'];
export const TAG_FLAGS=['Big logo','Slogan or text','Cartoon or character','Bright or neon','Distressed','Cropped'];
const IMAGE_TYPES=['image/jpeg','image/png','image/webp','image/gif'];
const KEEP_DAYS=45,MAX_TAGS=2500,MAX_FAILS=3,FAIL_DAYS=7;

export const SYSTEM=`You tag men's clothing deals from their product photos so a shopper can filter by taste. Each numbered item has a photo and its listing text. Judge the product itself, not the background or other clothes the model wears. Use the listing text only to identify which product it is.

For each item return:
- color: the main colour of the product as most people would name it. Multi only when no single colour covers most of it.
- pattern: Plain (one colour; a small logo still counts as plain), Striped, Printed / graphic (a picture, text or a large print), or Patterned (checks, plaid, floral, camo, tie-dye, colour-block).
- fit: the cut as worn: Slim, Regular, Relaxed, Oversized or Boxy. Unclear when the photo cannot show it (folded, laid flat, a close-up) and always for footwear.
- look: Classic (clean, timeless basics), Smart (dressier: blazers, dress shirts, smart shoes), Sporty (gym, running, training, performance kit) or Streetwear (trend-led, chunky, hype or loud).
- flags: any that clearly apply: Big logo (the logo is the main feature), Slogan or text, Cartoon or character, Bright or neon, Distressed (rips or fraying), Cropped. An empty list when none apply.

Return one entry per item, using its number.`;

export const SCHEMA={type:'object',additionalProperties:false,required:['items'],properties:{items:{type:'array',items:{type:'object',additionalProperties:false,required:['n','color','pattern','fit','look','flags'],properties:{
  n:{type:'integer'},color:{type:'string',enum:TAG_COLORS},pattern:{type:'string',enum:TAG_PATTERNS},fit:{type:'string',enum:TAG_FITS},look:{type:'string',enum:TAG_LOOKS},flags:{type:'array',items:{type:'string',enum:TAG_FLAGS}}}}}}};

// Shopify and H&M serve any width on request; a 480 px photo shows colour,
// print and cut, and H&M's original is 1.7 MB.
export function smallImage(url){
  try{const u=new URL(url);if(u.protocol!=='https:')return '';if(u.host==='cdn.shopify.com')u.searchParams.set('width','480');if(u.host==='image.hm.com')u.searchParams.set('imwidth','480');return u.toString();}catch{return '';}
}

// One tag, checked against the fixed lists; anything else is dropped.
export function cleanTag(raw,at){
  if(!raw || !TAG_COLORS.includes(raw.color) || !TAG_PATTERNS.includes(raw.pattern) || !TAG_FITS.includes(raw.fit) || !TAG_LOOKS.includes(raw.look))return null;
  return {color:raw.color,pattern:raw.pattern,fit:raw.fit,look:raw.look,flags:[...new Set((Array.isArray(raw.flags)?raw.flags:[]).filter(f=>TAG_FLAGS.includes(f)))],at};
}

export function cleanTagStore(raw){
  const tags={},failed={};
  for(const [id,t] of Object.entries(raw?.tags || {})){const c=cleanTag(t,t?.at);if(c && /^[a-z0-9-]{1,90}$/i.test(id))tags[id]=c;}
  for(const [id,f] of Object.entries(raw?.failed || {}))if(f && Number.isInteger(f.n) && f.n>0)failed[id]={n:f.n,at:String(f.at || '')};
  return {tags,failed};
}

// Keep tags for deals still in the feed, and others read in the last 45 days
// (a deal can drop out and come back), newest first, at most 2,500. A failed
// photo is retried on later runs, at most three times within a week.
export function pruneTagStore(store,feedIds,now){
  const live=new Set(feedIds),keep=Object.entries(store.tags).filter(([id,t])=>live.has(id) || now-Date.parse(t.at)<=KEEP_DAYS*86400000).sort((a,b)=>Date.parse(b[1].at)-Date.parse(a[1].at)).slice(0,MAX_TAGS);
  const failed=Object.fromEntries(Object.entries(store.failed).filter(([id,f])=>live.has(id) && !store.tags[id] && now-Date.parse(f.at)<=FAIL_DAYS*86400000));
  return {tags:Object.fromEntries(keep),failed};
}

export function needsTag(item,store){
  return !!smallImage(item.image) && !store.tags[item.id] && (store.failed[item.id]?.n || 0)<MAX_FAILS;
}

// The feed carries each deal's tag as `photo`, so the app needs no second read.
export function attachTags(feed,store){
  return {...feed,items:feed.items.map(({photo,...i})=>{const t=store.tags[i.id];return t?{...i,photo:{color:t.color,pattern:t.pattern,fit:t.fit,look:t.look,flags:t.flags}}:i;})};
}

// Also used by the stylist (clothing-stylist.js).
export async function imageBlock(item,fetchImpl){
  const r=await fetchImpl(smallImage(item.image),{redirect:'follow',signal:AbortSignal.timeout(15000),headers:{accept:'image/webp,image/jpeg,image/png','user-agent':'DaybookClothingScout/1.0 (public sale listings)'}});
  if(!r.ok)throw Error('photo '+r.status);
  const type=String(r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();if(!IMAGE_TYPES.includes(type))throw Error('photo type '+type);
  const data=Buffer.from(await r.arrayBuffer());if(!data.length || data.length>3500000)throw Error('photo size '+data.length);
  return {type:'image',source:{type:'base64',media_type:type,data:data.toString('base64')}};
}

function listing(item,n){return 'Item '+n+': '+[item.brand,item.name,item.category,item.color?'listed colour '+item.color:''].filter(Boolean).join(' · ');}

// Reads one batch. Photos that cannot be fetched are counted as failures and
// left out; the rest go to the model together.
async function tagBatch(batch,{client,fetchImpl,at}){
  const blocks=await Promise.all(batch.map(i=>imageBlock(i,fetchImpl).then(b=>({item:i,block:b}),e=>({item:i,error:e.message}))));
  const ready=blocks.filter(b=>b.block),out={tags:{},failed:blocks.filter(b=>!b.block).map(b=>b.item.id),usage:null,calls:0};
  if(!ready.length)return out;
  const content=ready.flatMap((b,k)=>[{type:'text',text:listing(b.item,k+1)},b.block]);
  content.push({type:'text',text:'Tag items 1 to '+ready.length+'.'});
  const msg=await client.messages.create({model:TAG_MODEL,max_tokens:4000,system:SYSTEM,output_config:{effort:'low',format:{type:'json_schema',schema:SCHEMA}},messages:[{role:'user',content}]});
  out.calls=1;out.usage={inputTokens:msg.usage?.input_tokens || 0,outputTokens:msg.usage?.output_tokens || 0,cachedTokens:msg.usage?.cache_read_input_tokens || 0};
  const text=msg.stop_reason==='end_turn'?msg.content.filter(c=>c.type==='text').map(c=>c.text).join(''):'';
  let rows=[];try{rows=JSON.parse(text).items;}catch{rows=[];}
  ready.forEach((b,k)=>{const t=cleanTag((Array.isArray(rows)?rows:[]).find(r=>r && r.n===k+1),at);if(t)out.tags[b.item.id]=t;else out.failed.push(b.item.id);});
  return out;
}

// Tags the feed's untagged deals, in feed order, up to `max` per run.
// An API error stops the run (its tags so far are kept); the scout goes on.
export async function tagNewItems(feed,store,{client,fetchImpl=fetch,now=Date.now(),max=500,batch=8,concurrency=4,deadlineMs=240000}={}){
  const at=new Date(now).toISOString(),todo=feed.items.filter(i=>needsTag(i,store)).slice(0,max),chunks=[];
  for(let k=0;k<todo.length;k+=batch)chunks.push(todo.slice(k,k+batch));
  const next={tags:{...store.tags},failed:{...store.failed}},result={tagged:0,failed:0,calls:0,usage:{inputTokens:0,outputTokens:0,cachedTokens:0},error:'',pending:todo.length};
  const started=Date.now();let cursor=0;
  async function worker(){
    while(cursor<chunks.length && !result.error && Date.now()-started<deadlineMs){
      const chunk=chunks[cursor++];
      try{
        const r=await tagBatch(chunk,{client,fetchImpl,at});
        Object.assign(next.tags,r.tags);result.tagged+=Object.keys(r.tags).length;
        for(const id of r.failed){next.failed[id]={n:(next.failed[id]?.n || 0)+1,at};result.failed++;}
        result.calls+=r.calls;if(r.usage)for(const k of Object.keys(result.usage))result.usage[k]+=r.usage[k];
      }catch(e){result.error=(e.status?e.status+' ':'')+String(e.message || e).slice(0,200);}
    }
  }
  await Promise.all(Array.from({length:Math.min(concurrency,chunks.length)},worker));
  for(const id of Object.keys(next.tags))delete next.failed[id];
  result.pending=feed.items.filter(i=>needsTag(i,next)).length;
  return {store:next,result};
}

export function tagClient(){return process.env.ANTHROPIC_API_KEY?new Anthropic({maxRetries:2}):null;}
