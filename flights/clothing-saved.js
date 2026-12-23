// The saved-price watch: every saved deal followed by its own page, into
// briefings-bob/shopping-saved-<uid>. The scan keeps only each store's deepest
// markdowns, so on 22 Dec 2026 three of Bob's seven saves had left it within
// three weeks and nobody was checking their price: one was still on sale at the
// same ₱3,600, another's page was gone. No AI. The app (ShoppingCore.savedDrops)
// says what counts as a drop worth telling; this only records what it saw.
import {load} from 'cheerio';
import {SOURCES,parseShopify,nikeId} from './clothing.js';
export const SAVED_PAGES=40,DROP=0.05;
const HEADERS={accept:'text/html,application/json','user-agent':'DaybookClothingScout/1.0 (public sale listings)'};
const dayOf=v=>new Date((typeof v==='number'?v:Date.parse(v))+8*3600000).toISOString().slice(0,10);
// levi.com.ph for www.levi.com.ph; Columbia's product data answers on columbiasportswear.ph.
const bare=h=>h.replace(/^www\./,'').replace(/\.com\.ph$/,'.ph');
// Only what can change; the name, photo and link stay in the saved snapshot.
const FACTS=['price','originalPrice','priceFrom','sizePrices','sizeVariants','availableSizes','sizeRun','sizeSystem','validFrom','validTo','checkedAt','sizesCheckedAt','fabric'];
export const facts=i=>Object.fromEntries(FACTS.filter(k=>i[k]!=null).map(k=>[k,i[k]]));

// Shopify's /products/<handle>.js in the shape of the collection list the scan
// reads, so the same parser gives the same id, sizes and price. Prices are in centavos.
export function productFromJs(j){
  return {id:j.id,title:j.title,handle:j.handle,vendor:j.vendor,product_type:j.type,tags:j.tags,images:[],
    options:(j.options || []).map(o=>typeof o==='string'?{name:o}:o),
    variants:(j.variants || []).map(v=>({...v,price:Number(v.price)/100,compare_at_price:Number(v.compare_at_price || 0)/100}))};
}
export function shopifyFacts(saved,json,sources,checkedAt){
  const product=productFromJs(json);
  for(const s of sources){const hit=parseShopify(s,[product],checkedAt,{any:true}).find(i=>i.id===saved.id);if(hit)return facts(hit);}
  return null;
}
// Nike's product page carries its price as data, but calls every size ACTIVE,
// sold out or not (22 Dec 2026: a Jordan pair the scan's browser found without
// an 8.5 listed one). So sizes are left unsaid, and the app says to check.
export function nikeFacts(saved,html,checkedAt){
  let p;try{p=JSON.parse(load(html)('#__NEXT_DATA__').text()).props.pageProps.selectedProduct;}catch{return undefined;}
  if(!p || nikeId(p.styleColor)!==saved.id || p.prices?.currency!=='PHP' || !(p.prices.currentPrice>0))return undefined;
  return facts({price:p.prices.currentPrice,originalPrice:p.prices.initialPrice>p.prices.currentPrice?p.prices.initialPrice:null,checkedAt});
}
// H&M, Crocs, Adidas, UNIQLO and ZALORA are followed only while the scan lists
// them (ZALORA's product pages put up a human check, so they are never opened).
export function pageOf(saved){
  let u;try{u=new URL(saved.url);}catch{return null;}
  if(u.protocol!=='https:')return null;
  if(u.hostname==='www.nike.com' && u.pathname.startsWith('/ph/t/'))return {kind:'nike',url:u.origin+u.pathname};
  const sources=SOURCES.filter(s=>s.shopify && new URL(s.url).hostname===u.hostname);
  return sources.length && /^\/products\/[^/]+$/.test(u.pathname)?{kind:'shopify',url:u.origin+u.pathname+'.js',sources}:null;
}
export async function readSaved(saved,checkedAt,fetchImpl=fetch){
  const page=pageOf(saved);if(!page)return {state:'unwatched'};
  try{
    const get=url=>fetchImpl(url,{redirect:'manual',signal:AbortSignal.timeout(18000),headers:HEADERS});
    let r=await get(page.url);
    if(r.status>=300 && r.status<400){
      const from=new URL(page.url),to=new URL(r.headers.get('location') || '',from);
      // A store may answer on its bare domain. Anywhere else means the product has gone.
      if(to.protocol!=='https:' || bare(to.hostname)!==bare(from.hostname) || to.pathname!==from.pathname)return {state:'gone',why:'the store page now leads elsewhere'};
      r=await get(to.origin+to.pathname);
    }
    if(r.status===404 || r.status===410)return {state:'gone',why:'the store took the page down'};
    if(!r.ok)return {state:'unchecked',why:'HTTP '+r.status};
    const text=await r.text();if(text.length>4000000)return {state:'unchecked',why:'page too large'};
    const now=page.kind==='nike'?nikeFacts(saved,text,checkedAt):shopifyFacts(saved,JSON.parse(text),page.sources,checkedAt);
    if(now===undefined)return {state:'unchecked',why:'no peso price on the page'};
    if(!now)return {state:'soldout'};
    // A price under a tenth of the saved one is another currency, not a sale.
    if(now.price<saved.price/10)return {state:'unchecked',why:'the price did not read as pesos'};
    return {state:'page',now};
  }catch{return {state:'unchecked',why:'the page could not be read'};}
}
// The price a new fall is measured from, and the day of the last real fall. A
// 5% fall is news; a rise of 5% lifts the mark, so the next sale is news again.
export function nextMark(prior,saved,price,day){
  const m=prior && prior.savedAt===saved.savedAt && prior.mark?.price>0?prior.mark:{price:saved.price};
  if(price<=m.price*(1-DROP))return {price,day};
  if(price>=m.price*(1+DROP) && m.price<saved.price)return {...m,price:Math.min(price,saved.price)};
  return m;
}
// Whether his size is in stock, and the day it came back: {state:'in'|'near'|
// 'out', mine, day, back?}. "near" is a line that never made his exact size.
// back is set only when a read finds it after an earlier read did not, for the
// same save and the same sizes of his; a day nothing could be read says nothing.
export function nextSize(prior,read,day){
  if(!['in','near','out'].includes(read?.state))return prior;
  if(!prior || prior.mine!==read.mine)return {state:read.state,mine:read.mine,day};
  if(read.state==='out')return prior.state==='out'?prior:{state:'out',mine:read.mine,day};
  if(prior.state==='out')return {state:read.state,mine:read.mine,day,back:day};
  return {...prior,state:read.state};
}
// saved: ShoppingCore.cleanPrefs(prefs).savedDeals. items: this run's feed.
// Returns {id:{state, now, mark, savedAt, goneSince, why}}: listed (in today's
// scan), page (read from its own page), soldout, gone, unwatched (this store's
// pages are not read) or unchecked (failed today; the last facts are kept with
// their own date, and the app ignores a price over four days old).
// priceOf gives the price of his size where sizes differ (ShoppingCore.forSize),
// so the mark moves when his size falls, not when another one does.
// sizeOf reads his size from those facts (ShoppingCore.savedSize); sizes reads
// Nike's size grid in the browser, for saves whose page left the sizes unsaid.
export async function watchSaved({saved,items,prior={},checkedAt,read=readSaved,pages=SAVED_PAGES,pause=400,priceOf=(s,now)=>now.price,sizeOf=()=>({state:''}),sizes=null}){
  const today=dayOf(checkedAt),live=new Map((items || []).map(i=>[i.id,i])),out={},queue=[],reads=new Map();
  prior=prior || {};
  const put=(s,r)=>{
    const p=prior[s.id],same=p && p.savedAt===s.savedAt?p:null,now=r.now || same?.now;
    const state=r.state==='unchecked' && same?.state==='gone'?'gone':r.state,none=r.state==='soldout'?sizeOf(s,{}):null,size=nextSize(same?.size,r.sizeUnsure?null:r.now?sizeOf(s,r.now):none?.mine?{...none,state:'out'}:null,today);
    out[s.id]={state,savedAt:s.savedAt,...(now?{now}:{}),...(r.now?{mark:nextMark(p,s,priceOf(s,r.now),today)}:same?.mark?{mark:same.mark}:{}),...(size?{size}:{}),
      ...(state==='gone'?{goneSince:same?.goneSince || today,why:r.state==='gone'?r.why:same.why}:r.why?{why:r.why}:{})};
  };
  for(const s of saved || []){const i=live.get(s.id);if(!i || dayOf(i.checkedAt)!==today){queue.push(s);continue;}
    // The scan lists only the sizes on sale. When his is not among them, the
    // item's own page says whether it is sold out or just at full price.
    const listed={state:'listed',now:facts(i)};reads.set(s.id,listed);
    if(sizeOf(s,listed.now).state==='out' && pageOf(s)?.kind==='shopify'){listed.sizeUnsure=true;queue.push(s);}
  }
  // The longest unread first, so a list past the limit still takes turns.
  const last=s=>Date.parse(prior[s.id]?.now?.checkedAt) || 0;
  let n=0;
  for(const s of queue.sort((a,b)=>last(a)-last(b))){
    if(!pageOf(s)){reads.set(s.id,{state:'unwatched'});continue;}
    if(n>=pages){if(!reads.has(s.id))reads.set(s.id,{state:'unchecked',why:'waiting its turn'});continue;}
    if(n++ && pause)await new Promise(r=>setTimeout(r,pause));
    const r=await read(s,checkedAt);if(r.state==='page' || r.state==='soldout' || !reads.has(s.id))reads.set(s.id,r);
  }
  const unsaid=(saved || []).filter(s=>pageOf(s)?.kind==='nike' && reads.get(s.id)?.now && !Array.isArray(reads.get(s.id).now.availableSizes));
  if(sizes && unsaid.length){
    const {found}=await sizes(unsaid.map(s=>({id:s.id,url:pageOf(s).url}))).catch(()=>({found:new Map()}));
    for(const s of unsaid)if(found.has(s.id)){const r=reads.get(s.id);r.now={...r.now,...found.get(s.id),sizeSystem:s.category==='Footwear'?'US men':'Labelled clothing'};}
  }
  for(const s of saved || [])put(s,reads.get(s.id));
  return out;
}
export function savedSummary(rows,day=''){
  const v=Object.values(rows || {}),out=v.filter(r=>r.size?.state==='out').length,back=v.filter(r=>day && r.size?.back===day).length,n=(...s)=>v.filter(r=>s.includes(r.state)).length;
  return v.length+' saved items: '+n('listed','page')+' priced'+(n('soldout')?', '+n('soldout')+' sold out':'')+(n('gone')?', '+n('gone')+' taken down':'')+(n('unwatched')?', '+n('unwatched')+' outside the scan':'')+(n('unchecked')?', '+n('unchecked')+' unread':'')+(out?', '+out+' without his size':'')+(back?', '+back+' back in his size today':'');
}
