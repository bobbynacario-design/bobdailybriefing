import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseShopify,nikeId,SOURCES} from './clothing.js';
import {readSaved,watchSaved,nextMark,nextSize,savedSummary,pageOf} from './clothing-saved.js';
const AT='2026-12-22T00:20:00.000Z',DAY='2026-12-22';
const source=SOURCES.find(s=>s.id==='giordano'),hush=SOURCES.find(s=>s.id==='hushpuppies');
const variant=(id,color,size,price,was,available=true)=>({id,option1:color,option2:size,price,compare_at_price:was,available});
// The collection list prices in pesos; the product's own page in centavos.
const list=(over={})=>({id:7,title:"Men's Linen Shirt",handle:'linen-shirt',vendor:'Giordano',product_type:'Shirts',tags:[],options:[{name:'Color'},{name:'Size'}],images:[],
  variants:[variant(1,'White','M','1000.00','2000.00'),variant(2,'White','L','1000.00','2000.00'),variant(3,'Navy','M','1500.00','2000.00')],...over});
const page=(prices={},available={})=>{const p=list();return {id:p.id,title:p.title,handle:p.handle,vendor:p.vendor,type:p.product_type,tags:[],options:p.options,
  variants:p.variants.map(v=>({...v,price:Math.round((prices[v.id] ?? Number(v.price))*100),compare_at_price:200000,available:available[v.id] ?? true}))};};
const white={...parseShopify(source,[list()],AT).find(i=>i.color==='White'),savedAt:'2026-12-02T01:00:00.000Z'};
const answer=(body,status=200,headers={})=>async()=>new Response(status>=300?null:typeof body==='string'?body:JSON.stringify(body),{status,headers});

test('a saved item is priced from its own page, in its own colour, with its sizes in stock',async()=>{
  let asked;const r=await readSaved(white,AT,async(url,o)=>{asked=[url,o.redirect];return answer(page({1:800,2:800,3:100},{2:false}))();});
  assert.deepEqual(asked,['https://giordano.ph/products/linen-shirt.js','manual']);
  assert.equal(r.state,'page');assert.equal(r.now.price,800);assert.deepEqual(r.now.availableSizes,['M']);assert.equal(r.now.sizeSystem,'Labelled clothing');assert.equal(r.now.checkedAt,AT);assert.equal(r.now.name,undefined);
  const mixed=await readSaved(white,AT,answer(page({1:800})));assert.equal(mixed.now.price,800);assert.equal(mixed.now.priceFrom,true,'one size costs more');
});
test('back at full price is a price, not a missing item; no size left is sold out',async()=>{
  const full=await readSaved(white,AT,answer(page({1:2000,2:2000})));assert.equal(full.state,'page');assert.equal(full.now.price,2000);assert.equal(full.now.originalPrice,undefined);
  assert.deepEqual(await readSaved(white,AT,answer(page({}, {1:false,2:false}))),{state:'soldout'});
});
test('a removed page is gone; an error, a bad page or another currency is only unread',async()=>{
  assert.equal((await readSaved(white,AT,answer('',404))).state,'gone');
  for(const f of [answer('',503),answer('<html>busy</html>'),async()=>{throw Error('offline');}])assert.equal((await readSaved(white,AT,f)).state,'unchecked');
  const dollars=await readSaved(white,AT,answer(page({1:17,2:17})));assert.equal(dollars.state,'unchecked');assert.match(dollars.why,/pesos/);
});
test('a store answering on its bare domain is followed once; any other redirect means the product has gone',async()=>{
  const levi={id:'x',price:1000,url:'https://www.levi.com.ph/products/a?variant=1'},seen=[];
  const to=(loc,then)=>async url=>{seen.push(url);return seen.length===1?answer('',301,{location:loc})():then();};
  await readSaved(levi,AT,to('https://levi.com.ph/products/a.js',answer('',503)));assert.deepEqual(seen,['https://www.levi.com.ph/products/a.js','https://levi.com.ph/products/a.js']);
  for(const loc of ['https://levi.com.ph/collections/all','https://elsewhere.example/products/a.js','http://levi.com.ph/products/a.js','/']){seen.length=0;assert.equal((await readSaved(levi,AT,to(loc,answer(page())))).state,'gone');assert.equal(seen.length,1);}
  seen.length=0;const columbia={id:'x',price:1000,url:'https://www.columbiasportswear.com.ph/products/a'};await readSaved(columbia,AT,to('https://columbiasportswear.ph/products/a.js',answer('',503)));assert.equal(seen.length,2);
});
test('Nike gives its price without claiming a size is in stock, and only for the same shoe',async()=>{
  const shoe={id:nikeId('IQ3928-001'),price:4977,category:'Footwear',url:'https://www.nike.com/ph/t/pegasus/IQ3928-001'};
  const html=(p={})=>'<script id="__NEXT_DATA__" type="application/json">'+JSON.stringify({props:{pageProps:{selectedProduct:{styleColor:'IQ3928-001',prices:{currency:'PHP',currentPrice:3999,initialPrice:8295},sizes:[{label:'8.5',status:'ACTIVE'}],...p}}}})+'</script>';
  const r=await readSaved(shoe,AT,answer(html()));assert.deepEqual(r,{state:'page',now:{price:3999,originalPrice:8295,checkedAt:AT}});
  for(const p of [{styleColor:'OTHER-1'},{prices:{currency:'USD',currentPrice:70}},{prices:null}])assert.equal((await readSaved(shoe,AT,answer(html(p)))).state,'unchecked');
});
test('stores whose pages are not read are never opened',async()=>{
  for(const url of ['https://www.zalora.com.ph/p/shirt-1','https://www2.hm.com/en_ph/productpage.1.html','https://www.uniqlo.com/ph/en/products/E1','http://giordano.ph/products/a','https://giordano.ph/collections/sale','not a link']){
    assert.equal(pageOf({url}),null);assert.deepEqual(await readSaved({id:'x',price:1,url},AT,()=>assert.fail('opened '+url)),{state:'unwatched'});}
});
test("today's scan is used as it is; only the others are opened, and an old scan price is not today's",async()=>{
  const other={...white,id:'other'},stale={...white,id:'stale'},opened=[];
  const rows=await watchSaved({saved:[white,other,stale],items:[{...white,price:900},{...stale,checkedAt:'2026-12-20T00:20:00.000Z'}],checkedAt:AT,pause:0,read:async s=>{opened.push(s.id);return {state:'page',now:{price:1000,checkedAt:AT}};}});
  assert.deepEqual(opened,['other','stale']);assert.equal(rows[white.id].state,'listed');assert.equal(rows[white.id].now.price,900);assert.deepEqual(rows[white.id].mark,{price:900,day:DAY});assert.deepEqual(rows.other.mark,{price:1000});
});
test('a fall is news once; a small wobble is not, and a new sale after the price went back up is',()=>{
  const s={price:1000,savedAt:'a'},step=(m,price,day)=>nextMark(m && {savedAt:'a',mark:m},s,price,day);
  let m=step(null,960,'d1');assert.deepEqual(m,{price:1000});
  m=step(m,800,'d2');assert.deepEqual(m,{price:800,day:'d2'});
  assert.deepEqual(step(m,790,'d3'),m);assert.deepEqual(step(m,820,'d3'),m);assert.deepEqual(step(m,750,'d3'),{price:750,day:'d3'});
  m=step(m,1400,'d4');assert.deepEqual(m,{price:1000,day:'d2'},'never above the saved price');
  assert.deepEqual(step(m,800,'d9'),{price:800,day:'d9'});
  assert.deepEqual(nextMark({savedAt:'old',mark:{price:500,day:'d1'}},s,900,'d5'),{price:900,day:'d5'},'saved again: starts from the new price');
});
test('an unread day keeps the last price with its own date, and a page taken down stays down',async()=>{
  const prior={[white.id]:{state:'page',savedAt:white.savedAt,now:{price:800,checkedAt:'2026-12-21T00:20:00.000Z'},mark:{price:800,day:'2026-12-20'}}},go=(r,p=prior)=>watchSaved({saved:[white],items:[],prior:p,checkedAt:AT,pause:0,read:async()=>r}).then(o=>o[white.id]);
  const un=await go({state:'unchecked',why:'HTTP 503'});assert.equal(un.state,'unchecked');assert.equal(un.now.checkedAt,'2026-12-21T00:20:00.000Z');assert.deepEqual(un.mark,{price:800,day:'2026-12-20'});
  const gone=await go({state:'gone',why:'the store took the page down'});assert.equal(gone.goneSince,DAY);assert.equal(gone.now.price,800);
  const still=await go({state:'unchecked',why:'HTTP 503'},{[white.id]:{...gone,goneSince:'2026-12-10'}});assert.equal(still.state,'gone');assert.equal(still.goneSince,'2026-12-10');assert.match(still.why,/took the page down/);
  assert.equal((await go({state:'page',now:{price:900,checkedAt:AT}},{[white.id]:gone})).state,'page','back on sale');
});
test('past the page limit the longest unread go first, and the summary counts each state',async()=>{
  const saved=['a','b','c'].map(id=>({...white,id})),prior={a:{savedAt:white.savedAt,now:{price:1,checkedAt:'2026-12-21T00:00:00Z'}},b:{savedAt:white.savedAt,now:{price:1,checkedAt:'2026-12-19T00:00:00Z'}}},opened=[];
  const rows=await watchSaved({saved,items:[],prior,checkedAt:AT,pages:2,pause:0,read:async s=>{opened.push(s.id);return s.id==='c'?{state:'soldout'}:{state:'page',now:{price:1000,checkedAt:AT}};}});
  assert.deepEqual(opened,['c','b']);assert.equal(rows.a.why,'waiting its turn');assert.equal(savedSummary(rows),'3 saved items: 1 priced, 1 sold out, 1 unread');
  assert.deepEqual(await watchSaved({saved:[],items:[],prior:null,checkedAt:AT}),{});
});
test('the daily scan still drops full-price colours and keeps three at most',()=>{
  const v=['A','B','C','D'].map((c,i)=>variant(i+1,c,'M','1000.00',i===3?null:String(2000+i*100)));
  assert.deepEqual(parseShopify(hush,[list({variants:v})],AT).map(i=>i.color),['C','B','A']);assert.equal(parseShopify(hush,[list({variants:v})],AT,{any:true}).length,4);
});
test('the mark follows his size: another size falling is not his news, his own falling is',async()=>{
  const priceOf=(s,now)=>now.sizePrices?.M?.price ?? now.price,run=(prior,prices)=>watchSaved({saved:[white],items:[],prior,checkedAt:AT,pause:0,priceOf,read:s=>readSaved(s,AT,answer(page(prices)))});
  const other=await run({}, {1:1000,2:700}),mine=await run(other,{1:800,2:700});
  assert.equal(other[white.id].now.price,700);assert.equal(other[white.id].now.sizeVariants.M,'1');assert.deepEqual(other[white.id].mark,{price:1000});
  assert.deepEqual(mine[white.id].mark,{price:800,day:DAY});
});
test('his size is news only when it returns after a read that did not find it',()=>{
  const r=(state,mine='M')=>({state,mine});
  assert.deepEqual(nextSize(undefined,r('in'),'d1'),{state:'in',mine:'M',day:'d1'},'in stock all along is not back');
  const out=nextSize(nextSize(undefined,r('in'),'d1'),r('out'),'d2');assert.deepEqual(out,{state:'out',mine:'M',day:'d2'});
  assert.deepEqual(nextSize(out,r('out'),'d3'),out);assert.deepEqual(nextSize(out,r(''),'d3'),out,'sizes unsaid');assert.deepEqual(nextSize(out,null,'d3'),out,'unread');
  const back=nextSize(out,r('in'),'d5');assert.deepEqual(back,{state:'in',mine:'M',day:'d5',back:'d5'});assert.deepEqual(nextSize(back,r('in'),'d6'),back);
  assert.equal(nextSize(back,r('out'),'d7').back,undefined);assert.equal(nextSize(out,r('near'),'d5').back,'d5');
  assert.deepEqual(nextSize(out,r('in','L'),'d5'),{state:'in',mine:'L',day:'d5'},'he changed his size, the store did not restock');
});
const sizeOf=(s,now)=>({state:!Array.isArray(now.availableSizes)?'':now.availableSizes.includes('M')?'in':'out',mine:'M'});
test('a size missing from the scan is settled on the item’s own page: sold out, or only at full price',async()=>{
  const onSale={...white,price:900,availableSizes:['L']},run=(read,prior={})=>watchSaved({saved:[white],items:[onSale],prior,checkedAt:AT,pause:0,sizeOf,read}).then(o=>o[white.id]);
  const full=await run(s=>readSaved(s,AT,answer(page({1:2000,2:900}))));assert.equal(full.state,'page');assert.equal(full.size.state,'in');assert.equal(full.now.sizePrices.M.price,2000);
  const sold=await run(s=>readSaved(s,AT,answer(page({2:900},{1:false}))));assert.deepEqual(sold.size,{state:'out',mine:'M',day:DAY});
  const prior={[white.id]:{state:'page',savedAt:white.savedAt,size:{state:'out',mine:'M',day:'2026-12-20'}}};
  assert.deepEqual((await run(s=>readSaved(s,AT,answer(page({1:2000}))),prior)).size,{state:'in',mine:'M',day:DAY,back:DAY});
  // The page could not be read: the scan's price stands and nothing is said about his size.
  const blind=await run(async()=>({state:'unchecked',why:'HTTP 503'}),prior);assert.equal(blind.state,'listed');assert.equal(blind.now.price,900);assert.deepEqual(blind.size,prior[white.id].size);
  const none=await run(async()=>({state:'soldout'}));assert.equal(none.state,'soldout');assert.equal(none.size.state,'out');
  // In the scan with his size: its page is not opened. Saved again: the old wait is dropped.
  let opened=0;await watchSaved({saved:[white],items:[{...white,price:900}],checkedAt:AT,pause:0,sizeOf,read:async()=>{opened++;}});assert.equal(opened,0);
  assert.equal((await watchSaved({saved:[{...white,savedAt:AT}],items:[{...white,price:900}],prior,checkedAt:AT,pause:0,sizeOf}))[white.id].size.back,undefined);
});
test('Nike’s size grid is read for a save its page left unsaid; a failed browser changes nothing',async()=>{
  const shoe={id:'nike-1',brand:'Nike',category:'Footwear',price:5000,savedAt:'a',url:'https://www.nike.com/ph/t/book-2/IQ-1'},prior={'nike-1':{state:'page',savedAt:'a',size:{state:'out',mine:'M',day:'2026-12-20'}}},asked=[];
  const run=sizes=>watchSaved({saved:[shoe,white],items:[],prior,checkedAt:AT,pause:0,sizeOf,sizes,read:async s=>({state:'page',now:{price:4500,checkedAt:AT,...(s===white?{availableSizes:['M']}:{})}})}).then(o=>o['nike-1']);
  const got=await run(async list=>{asked.push(...list);return {found:new Map([['nike-1',{sizeRun:['M'],availableSizes:['M'],sizesCheckedAt:AT}]])};});
  assert.deepEqual(asked,[{id:'nike-1',url:'https://www.nike.com/ph/t/book-2/IQ-1'}]);assert.equal(got.size.back,DAY);assert.equal(got.now.sizeSystem,'US men');assert.equal(got.now.price,4500);
  for(const sizes of [null,async()=>({found:new Map(),stopped:'human check'}),async()=>{throw Error('no browser');}]){const r=await run(sizes);assert.deepEqual(r.size,prior['nike-1'].size);assert.equal(r.now.price,4500);}
  assert.equal(savedSummary({a:{state:'page',size:{state:'in',back:DAY}},b:{state:'listed',size:{state:'out'}}},DAY),'2 saved items: 2 priced, 1 without his size, 1 back in his size today');
});
