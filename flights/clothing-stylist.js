// The stylist pick for Clothing (Bob, 2 Dec 2026: "the suggested is so
// mediocre"; he chose a daily stylist). Matching his settings cannot tell a
// good piece from a plain one, so once a day Claude Sonnet looks at the photos
// of the strongest deals in his size (the quality-first shortlist from
// ShoppingCore.picks) next to his profile, and picks up to six he would
// actually wear, each with one line on why; fewer, or none, when nothing is
// good enough. The result goes to briefings-bob/shopping-stylist-<uid>, which
// the app's Picked for you shelf reads. It never stops the scout.
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {imageBlock,smallImage} from './clothing-tags.js';

export const STYLIST_MODEL='claude-sonnet-5-5';
export const STYLIST_FEATURE='clothing-stylist';
export const SHORTLIST=40,MAX_PICKS=6,RUNS_PER_DAY=2;

const require=createRequire(import.meta.url);
export function loadShopping(){
  for(const f of ['shopping-identity','shopping-taste','shopping-style','shopping-trips','shopping-core'])require('../lib/'+f+'.js');
  return {C:globalThis.ShoppingCore,T:globalThis.ShoppingTaste,S:globalThis.ShoppingStyle,TR:globalThis.ShoppingTrips};
}

export const SYSTEM=`You are a menswear stylist choosing from today's clothing sale for one man. You see his profile and a numbered shortlist of deals seen in stock in his size, each with its product photo and listing. The shortlist already leaves out the cheapest pieces and anything that clashes with his settings, so your job is judgement: which of these would he look good in, wear often, and be glad he bought?

Judge from the photo and the listing:
- How well made and well designed it looks: fabric, finish, proportions, details. A plain piece can be excellent; a busy or cheap-looking one is not.
- Whether it suits his age, the looks he wears and his life in Manila (hot and humid; cold air-con in casinos and offices). Pieces for the trips he lists count.
- Whether it is on his shopping list: those are things he has asked for, so a good match comes first. A poor one is still not worth his money.
- Whether it fills a real gap in his wardrobe or pairs well with what he owns, in the colours he owns where he has listed them. A piece he already has plenty of needs to be clearly better than what he has.
- Versatility: what it goes with and how many occasions it covers.
- Fabric, where a listing gives "fabric (store's figures)": those are facts. For Manila, cotton, linen and other natural or cellulose fibres beat polyester and nylon. An everyday top, trousers or shorts that is mostly polyester needs a strong reason to be picked, and is never called breathable, cool or comfortable in the heat. "Fabric not stated" means nobody told you: judge the look and name no fabric.
Gym and running kit only when it also works as everyday wear, unless the gap is for gym clothes.

Pick at most six, best first, at most two from one brand and at most two of one kind of piece. Pick fewer, or none, when the rest are not worth his money; never pad the list. For each pick write:
- why: one sentence of at most 25 words on what makes it good for him. Concrete: the fabric, cut, colour or detail you can see, and when he would wear it. Do not repeat the price or discount, and do not claim a fabric or feature that neither the photo nor the listing shows. When the store gives fabric figures, say the main one ("100% cotton", "mostly polyester").
- wear_with: a few words naming pieces he owns that it goes with, or an empty string. Only kinds his wardrobe line counts above 0: with chinos 0/2, never chinos. Name a colour only when "Colours of what he owns" lists it for that piece; without that line, name pieces with no colour ("polos, dark jeans").
Then one short note (at most 25 words) on today's shortlist as a whole, e.g. what it is short of.

He reads every line on his own phone, so write to him as "you" and "your" ("fills your chinos gap"), never "he" or "his".`;

export const SCHEMA={type:'object',additionalProperties:false,required:['picks','note'],properties:{
  picks:{type:'array',items:{type:'object',additionalProperties:false,required:['n','why','wear_with'],properties:{n:{type:'integer'},why:{type:'string'},wear_with:{type:'string'}}}},
  note:{type:'string'}}};

const peso=n=>'₱'+Math.round(n).toLocaleString('en-US');
const line=s=>String(s || '').replace(/\s+/g,' ').trim();
export function phtDay(now){return new Date(now+8*3600000).toISOString().slice(0,10);}

// His profile as the stylist reads it. Only what the Clothing tab holds:
// taste, wardrobe counts and colours, his open shopping needs, selected trips,
// and what he liked or passed on.
export function profileText(prefs,{C,T,S,TR},now){
  const p=C.cleanPrefs(prefs),t=T.clean(p.taste),list=xs=>xs.length?xs.join(', '):'not set';
  const out=['Lives in Manila.',t.age?'Age '+t.age+'.':'Age not given.','Looks he wears: '+list(t.looks)+'.','Colours he wears: '+list(t.colors)+'.','Designs: '+list(t.patterns)+'.','Fits: '+list(t.fits)+'.','Leaves out: '+list(t.avoid)+'.','Uses: '+list(t.occasions)+'.'];
  const w=p.wardrobe || {},known=S.PIECES.filter(x=>Object.prototype.hasOwnProperty.call(w,x.id));
  if(known.length){
    out.push('Wardrobe (owned / suggested): '+known.map(x=>x.many+' '+w[x.id]+'/'+x.target).join('; ')+'.');
    const colours=known.filter(x=>w[x.id]>0 && p.wardrobeColors[x.id]?.length).map(x=>x.many+' '+p.wardrobeColors[x.id].join(', ').toLowerCase());if(colours.length)out.push('Colours of what he owns: '+colours.join('; ')+'.');
    const gaps=known.filter(x=>w[x.id]<x.target).map(x=>x.many);if(gaps.length)out.push('Gaps: '+gaps.join(', ')+'.');
  }
  const needs=C.openNeeds(p).map(n=>line(n.text)+' ('+[n.category!=='All'?n.category.toLowerCase():'',n.garment.toLowerCase(),n.material.toLowerCase(),n.use?'for '+n.use.toLowerCase():'',n.budget?'up to '+peso(n.budget):''].filter(Boolean).join(', ')+')').map(s=>s.replace(' ()',''));
  if(needs.length)out.push('Shopping list: '+needs.join('; ')+'.');
  const trips=TR.plan(p,now).filter(x=>x.active && !x.started);
  if(trips.length)out.push('Trips: '+trips.map(x=>x.name+' ('+x.dates+')').join('; ')+'.');
  const said=v=>p.feedback.filter(f=>f.vote===v).slice(-8).map(f=>line(f.name)).filter(Boolean);
  if(said('like').length)out.push('He liked: '+said('like').join('; ')+'.');
  if(said('pass').length)out.push('He passed on: '+said('pass').join('; ')+'.');
  return out.join('\n');
}

export function hash(text){return createHash('sha256').update(text).digest('hex').slice(0,16);}

// Once a Manila day, and once more if he changes his profile that day.
export function stylistDue(prev,{day,profileHash,force}){
  if(force)return true;
  if(!prev || prev.day!==day)return true;
  return prev.profileHash!==profileHash && (prev.runsToday || 1)<RUNS_PER_DAY;
}

export function shortlist(feed,prefs,now,{C}){
  const rows=C.browseResult(feed,prefs,{},now).items;
  return C.picks(rows,prefs,now,SHORTLIST,{brand:5,piece:6,shoes:10});
}

function listing(r,n){
  const i=r.item,off=Math.round((1-i.price/i.originalPrice)*100),ph=i.photo;
  return 'Item '+n+': '+[i.brand,line(i.name),i.category,(i.priceFrom?'from ':'')+peso(i.price)+' (was '+peso(i.originalPrice)+', '+off+'% off)',i.color?'listed colour '+line(i.color):'',ph?'photo check: '+[ph.look,ph.fit!=='Unclear'?ph.fit:'',ph.pattern].filter(Boolean).join(', ').toLowerCase():'',r.fabricStated?"fabric (store's figures): "+r.fabric:r.fabric?'fabric named: '+r.fabric.toLowerCase():i.category==='Footwear'?'':'fabric not stated',r.need?'on his shopping list: '+line(r.need):'',r.gap || r.covered || ''].filter(Boolean).join(' · ');
}

// Checks the model's answer against the shortlist it was shown.
export function cleanPicks(raw,items){
  const seen=new Set(),out=[];
  for(const r of Array.isArray(raw?.picks)?raw.picks:[]){
    const k=Number.isInteger(r?.n)?r.n-1:-1;if(k<0 || k>=items.length || seen.has(k))continue;
    const why=line(r.why).slice(0,240);if(!why)continue;seen.add(k);
    out.push({id:items[k].item.id,why,wearWith:line(r.wear_with).slice(0,120)});if(out.length>=MAX_PICKS)break;
  }
  return {picks:out,note:line(raw?.note).slice(0,240)};
}

// Every deal the stylist has picked, by the day it first did, so a purchase
// weeks later can still be traced to a pick (the app counts pick_bought).
export const PICKED_DAYS=90,PICKED_MAX=400;
export function pickedBefore(previous,picks,day){
  const cut=new Date(Date.parse(day)-PICKED_DAYS*86400000).toISOString().slice(0,10),out={};
  const add=(id,d)=>{if(/^[a-z0-9-]{1,90}$/i.test(id || '') && /^\d{4}-\d{2}-\d{2}$/.test(d || '') && d>=cut && d<=day && !(out[id]<=d))out[id]=d;};
  for(const [id,d] of Object.entries(previous?.picked || {}))add(id,d);
  for(const p of previous?.picks || [])add(p.id,previous.day);
  for(const p of picks || [])add(p.id,day);
  return Object.fromEntries(Object.entries(out).sort((a,b)=>b[1].localeCompare(a[1])).slice(0,PICKED_MAX));
}

// One stylist run. Returns the doc to store (or null when not due) and a
// summary; an API error comes back in `error` with the earlier picks kept.
export async function runStylist({feed,prefs,uid,trips,previous,client,fetchImpl=fetch,now=Date.now(),force=false,lib=loadShopping()}){
  const day=phtDay(now);lib.TR.use(Array.isArray(trips)?trips:[],day);
  const profile=profileText(prefs,lib,now),profileHash=hash(profile);
  if(!client)return {doc:null,summary:'stylist skipped (no ANTHROPIC_API_KEY)'};
  if(!stylistDue(previous,{day,profileHash,force}))return {doc:null,summary:'stylist already ran today ('+(previous.picks || []).length+' picks)'};
  const list=shortlist(feed,prefs,now,lib),withPhoto=list.items.filter(r=>smallImage(r.item.image));
  const base={uid,kind:'shopping-stylist',model:STYLIST_MODEL,day,checkedAt:new Date(now).toISOString(),feedAt:feed.generatedAt || '',profileHash,runsToday:previous?.day===day?(previous.runsToday || 1)+1:1};
  if(!withPhoto.length)return {doc:{...base,considered:0,picks:[],picked:pickedBefore(previous,[],day),note:'No deal in your size passed the quality-first shortlist today.',usage:null,calls:0},summary:'stylist: empty shortlist'};
  const blocks=await Promise.all(withPhoto.map(r=>imageBlock(r.item,fetchImpl).then(b=>({r,b}),()=>null)));
  const shown=blocks.filter(Boolean),items=shown.map(x=>x.r);
  const content=[{type:'text',text:'His profile:\n'+profile},...shown.flatMap((x,k)=>[{type:'text',text:listing(x.r,k+1)},x.b]),{type:'text',text:'Choose from items 1 to '+shown.length+'.'}];
  try{
    const msg=await client.messages.stream({model:STYLIST_MODEL,max_tokens:16000,system:SYSTEM,output_config:{effort:'medium',format:{type:'json_schema',schema:SCHEMA}},messages:[{role:'user',content}]}).finalMessage();
    const usage={inputTokens:msg.usage?.input_tokens || 0,outputTokens:msg.usage?.output_tokens || 0,cachedTokens:msg.usage?.cache_read_input_tokens || 0};
    if(msg.stop_reason!=='end_turn')return {doc:null,usage,calls:1,summary:'stylist stopped: '+msg.stop_reason,error:String(msg.stop_reason)};
    let raw=null;try{raw=JSON.parse(msg.content.filter(c=>c.type==='text').map(c=>c.text).join(''));}catch{raw=null;}
    if(!raw)return {doc:null,usage,calls:1,summary:'stylist answer unreadable',error:'unreadable'};
    const picked=cleanPicks(raw,items);
    return {doc:{...base,considered:items.length,...picked,picked:pickedBefore(previous,picked.picks,day),usage,calls:1},usage,calls:1,summary:'stylist picked '+picked.picks.length+' of '+items.length+' shortlisted deals'};
  }catch(e){
    const error=(e.status?e.status+' ':'')+String(e.message || e).slice(0,200);
    return {doc:null,summary:'stylist failed: '+error,error};
  }
}
