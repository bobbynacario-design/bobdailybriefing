import {test} from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFileSync} from 'node:fs';
function env(overrides={}){const elements=new Map(),get=id=>{if(!elements.has(id))elements.set(id,{innerHTML:'',textContent:'',value:'',checked:false});return elements.get(id);};const c={URL,Date,Intl,console,Promise,document:{getElementById:get},fbLoadShopping:async()=>({generatedAt:new Date().toISOString(),items:[],sources:[]}),fbLoadShoppingPrefs:async()=>({}),...overrides};c.window=c;vm.createContext(c);for(const f of ['shopping-identity','shopping-taste','purchase-tracker','shopping-style','shopping-trips','shopping-core','purchase-tracker-ui','shopping-ui'])vm.runInContext(readFileSync(new URL('./'+f+'.js',import.meta.url),'utf8'),c);return {c,get};}

test('expanded brands appear in the profile and Sports Central products remain under their maker',async()=>{
 const at=new Date().toISOString(),{c,get}=env({fbLoadShopping:async()=>({generatedAt:at,items:[{id:'sc1',brand:'Skechers',retailer:'Sports Central',name:'Men Summits Shoes',category:'Footwear',price:2000,originalPrice:3500,url:'https://sportscentral.ph/products/summits',checkedAt:at,availableSizes:['8.5'],sizeSystem:'US men'}],sources:[]}),fbLoadShoppingPrefs:async()=>({brands:['H&M'],brandsSeen:['UNIQLO','H&M','ZALORA','Nike','Adidas','Crocs',"Levi's",'Under Armour','Penshoppe','Sperry','Columbia','Hush Puppies',"Toby's"]})});
 await c.renderShopping();
 for(const b of ['Giordano','Memo','Regatta','Timberland','Skechers','Puma','Sports Central'])assert.ok(get('shopping-profile').innerHTML.includes('value="'+b+'" checked'));
 get('shopping-brand').value='Sports Central';c.renderShoppingDeals();assert.match(get('shopping-results').innerHTML,/Skechers · listed at Sports Central/);assert.match(get('shopping-results').innerHTML,/Your size was listed at the stock check/);
});

test('specific needs can be added and edited without dropping preferences or the selected need',async()=>{
 let last;const {c,get}=env({crypto:{randomUUID:()=> 'new-need'},fbLoadShoppingPrefs:async()=>({saved:['kept'],wardrobe:{chinos:1},needs:[{id:'old',text:'Work',category:'Tops'}]}),fbSaveShoppingPrefs:async p=>last=p});
 await c.renderShopping();const values={text:'Work polos',category:'Tops',garment:'Polo',use:'Work',material:'Cotton',budget:'1500'};
 const form={elements:{namedItem:k=>({value:values[k] || ''})}};await c.addShoppingNeed(form);
 assert.equal(last.needs.length,2);assert.equal(last.needs[1].material,'Cotton');assert.equal(last.saved[0],'kept');assert.equal(last.wardrobe.chinos,1);assert.equal(get('shopping-need').value,'new-need');
 const fields=Object.fromEntries(['id','text','category','garment','use','material','budget'].map(k=>[k,{value:'',focus(){}}]));get('shopping-need-form').elements={namedItem:k=>fields[k]};
 c.editShoppingNeed('new-need');assert.equal(fields.garment.value,'Polo');assert.equal(fields.budget.value,1500);assert.equal(get('shopping-need-submit').textContent,'Save shopping need');
 values.id='new-need';values.budget='1000';await c.addShoppingNeed(form);assert.equal(last.needs.length,2);assert.equal(last.needs[1].budget,1000);
 await c.saveShoppingTaste({querySelectorAll:()=>[],elements:{namedItem:()=>({value:''})}});assert.equal(get('shopping-need').value,'new-need');assert.equal(last.needs[1].use,'Work');
 values.category='Footwear';await c.addShoppingNeed(form);assert.equal(last.needs[1].category,'Tops');assert.match(get('shopping-status').textContent,/Choose Tops or All/);
});

test('cards expose one verdict and price history while keeping pairing in a closed explanation',async()=>{
 const at=new Date().toISOString(),{c,get}=env({fbLoadShopping:async()=>({generatedAt:at,items:[{id:'polo',brand:'H&M',name:'Cotton Polo',category:'Tops',price:500,originalPrice:1000,url:'https://www2.hm.com/en_ph/productpage.1.html',checkedAt:at,availableSizes:['M'],sizeSystem:'Labelled clothing'}]}),fbLoadShoppingPrefs:async()=>({wardrobe:{polo:0,chinos:1,shorts:1,sneakers:1}})});
 await c.renderShopping();const html=get('shopping-results').innerHTML,split=html.indexOf('<details class="shopping-explanation">');assert.ok(split>0);
 assert.equal((html.match(/class="shopping-verdict /g) || []).length,1);assert.doesNotMatch(html,/shopping-match-label/);
 assert.match(html.slice(0,split),/Worth it[\s\S]*Fills a gap[\s\S]*Check:[\s\S]*Check price, size &amp; returns/);
 assert.doesNotMatch(html.slice(0,split),/Pair it with/);assert.match(html.slice(0,split),/shopping-price-signal[\s\S]*First seen/);assert.match(html.slice(split),/Why this recommendation[\s\S]*Pair it with/);assert.equal((html.match(/First seen/g)||[]).length,1);
 assert.match(get('shopping-glance').innerHTML,/<b>1<\/b><span>Worth it matches/);
 c.resetShopping();assert.equal(get('shopping-glance').innerHTML,'');
});
test('loading is read-only, output escapes retailer text, and reset discards a late account response',async()=>{
 let writes=0,finish;const {c,get}=env({fbSaveShoppingPrefs:async()=>writes++,fbLoadShopping:async()=>({generatedAt:new Date().toISOString(),sources:[],items:[{id:'safe-id',brand:'H&M',name:'Polo <script>',category:'Tops',price:500,originalPrice:1000,url:'https://www2.hm.com/en_ph/productpage.123.html',availableSizes:['M'],checkedAt:new Date().toISOString()}]})});
 await c.renderShopping();assert.equal(writes,0);assert.match(get('shopping-results').innerHTML,/Polo &lt;script&gt;/);assert.match(get('shopping-results').innerHTML,/delivery fee/);
 c.fbLoadShopping=()=>new Promise(r=>finish=r);const pending=c.renderShopping();c.resetShopping();finish({items:[]});await pending;assert.equal(get('shopping-results').innerHTML,'');
});
test('unreadable preferences block saving and never replace existing account preferences with defaults',async()=>{
 let writes=0;const {c,get}=env({fbLoadShoppingPrefs:async()=>{throw Error('offline');},fbSaveShoppingPrefs:async()=>writes++});await c.renderShopping();await c.toggleShoppingSave('abc');assert.equal(writes,0);assert.match(get('shopping-status').textContent,/Saving is disabled/);
});
test('taste save and feedback preserve existing sizes, brands, needs and saved deals; undo removes only feedback',async()=>{
 let last;const at=new Date().toISOString(),item={id:'polo',name:'Regular Fit Cotton Polo',brand:'H&M',color:'Navy',category:'Tops',price:500,originalPrice:1000,url:'https://www2.hm.com/en_ph/productpage.123.html',checkedAt:at};
 const {c,get}=env({fbLoadShopping:async()=>({generatedAt:at,items:[item]}),fbLoadShoppingPrefs:async()=>({brands:['H&M'],saved:['polo'],shoeSize:8.5,needs:[{id:'work',text:'Work tops',category:'Tops'}]}),fbSaveShoppingPrefs:async p=>last=p});await c.renderShopping();
 await c.saveShoppingTaste({querySelectorAll:selector=>selector.includes('taste-fits')?[{value:'Regular'}]:selector.includes('taste-colors')?[{value:'Navy'}]:[],elements:{namedItem:name=>({value:name==='budget-Tops'?'1000':''})}});
 assert.equal(last.taste.budgets.Tops,1000);assert.equal(last.saved[0],'polo');assert.equal(last.needs[0].id,'work');assert.equal(last.shoeSize,8.5);assert.equal(last.brands[0],'H&M');assert.match(get('shopping-results').innerHTML,/Fit named in the listing: Regular/);
 get('shopping-reason-polo').value='color';await c.rateShoppingDeal('polo','like');assert.equal(last.feedback[0].reason,'color');assert.equal(last.taste.colors[0],'Navy');assert.match(get('shopping-results').innerHTML,/You marked this item My style/);
 await c.undoShoppingFeedback('polo');assert.equal(last.feedback.length,0);assert.equal(last.saved[0],'polo');assert.equal(last.taste.colors[0],'Navy');
});
test('account reset discards a late feedback-save response',async()=>{
 let finish;const at=new Date().toISOString(),{c,get}=env({fbLoadShopping:async()=>({generatedAt:at,items:[{id:'polo',name:'Polo',brand:'H&M',category:'Tops',price:500,originalPrice:1000,url:'https://www2.hm.com/en_ph/productpage.123.html',checkedAt:at}]}),fbSaveShoppingPrefs:()=>new Promise(r=>finish=r)});await c.renderShopping();const pending=c.rateShoppingDeal('polo','like');c.resetShopping();finish();await pending;assert.equal(get('shopping-results').innerHTML,'');assert.equal(get('shopping-taste').innerHTML,'');
});
test('Bought it preserves the profile, updates the confirmed wardrobe count once, and undo restores it',async()=>{
 let last,writes=0;const at=new Date().toISOString(),item={id:'polo',brand:'H&M',name:'Plain Polo Shirt',category:'Tops',color:'Navy',price:500,originalPrice:1000,url:'https://www2.hm.com/en_ph/productpage.123.html',checkedAt:at,availableSizes:['M'],sizeSystem:'Labelled clothing'};
 const {c,get}=env({fbLoadShopping:async()=>({generatedAt:at,items:[item]}),fbLoadShoppingPrefs:async()=>({wardrobe:{polo:0,chinos:1,sneakers:1},taste:{colors:['Navy']},saved:['polo']}),fbSaveShoppingPrefs:async p=>{last=p;writes++;}});await c.renderShopping();assert.match(get('shopping-results').innerHTML,/Bought it/);assert.equal(writes,0);
 const form={elements:{namedItem:k=>({value:k==='piece'?'polo':k==='total'?'1':''})}};await c.recordShoppingPurchase('polo',form);assert.equal(last.wardrobe.polo,1);assert.equal(last.purchases.length,1);assert.equal(last.saved[0],'polo');assert.equal(last.taste.colors[0],'Navy');assert.match(get('shopping-results').innerHTML,/Already bought/);
 await c.recordShoppingPurchase('polo',form);assert.equal(writes,1);await c.undoShoppingPurchase('polo');assert.equal(last.purchases.length,0);assert.equal(last.wardrobe.polo,0);assert.equal(last.wardrobe.chinos,1);
});
test('a purchase save failure or account reset does not change the visible wardrobe',async()=>{
 const at=new Date().toISOString(),{c,get}=env({fbLoadShopping:async()=>({generatedAt:at,items:[{id:'polo',brand:'H&M',name:'Polo',category:'Tops',price:500,originalPrice:1000,url:'https://www2.hm.com/en_ph/productpage.123.html',checkedAt:at}]}),fbLoadShoppingPrefs:async()=>({wardrobe:{polo:0}}),fbSaveShoppingPrefs:async()=>{throw Error('offline');}});await c.renderShopping();const form={elements:{namedItem:k=>({value:k==='piece'?'polo':k==='total'?'1':''})}};await c.recordShoppingPurchase('polo',form);assert.doesNotMatch(get('shopping-results').innerHTML,/Already bought/);assert.match(get('shopping-status').textContent,/Could not save/);
 let finish;c.fbSaveShoppingPrefs=()=>new Promise(r=>finish=r);const pending=c.recordShoppingPurchase('polo',form);c.resetShopping();finish();await pending;assert.equal(get('shopping-results').innerHTML,'');assert.equal(get('shopping-style').innerHTML,'');
});
test('brand selection filters markdowns and leads; ZALORA includes its listed brands and combines with category',async()=>{
 const at=new Date().toISOString(),base={category:'Tops',price:500,originalPrice:1000,availableSizes:null,checkedAt:at},items=[{...base,id:'uq',brand:'UNIQLO',name:'Uniqlo polo',url:'https://www.uniqlo.com/ph/en/products/E123456-000/00'},{...base,id:'ad',brand:'Adidas',retailer:'ZALORA',name:'Adidas top',url:'https://www.zalora.com.ph/p/adidas'},{...base,id:'cr',brand:'Crocs',retailer:'ZALORA',category:'Footwear',name:'Crocs clogs',url:'https://www.zalora.com.ph/p/crocs'}];
 const campaigns=items.map(i=>({...i,kind:'voucher',condition:'Voucher offer'})),{c,get}=env({fbLoadShopping:async()=>({generatedAt:at,items,campaigns})});await c.renderShopping();get('shopping-brand').value='UNIQLO';c.renderShoppingDeals();assert.match(get('shopping-results').innerHTML,/Uniqlo polo/);assert.doesNotMatch(get('shopping-results').innerHTML,/Adidas top/);assert.doesNotMatch(get('shopping-campaigns').innerHTML,/Adidas top/);
 get('shopping-brand').value='ZALORA';c.renderShoppingDeals();assert.match(get('shopping-results').innerHTML,/Adidas top/);assert.match(get('shopping-results').innerHTML,/Crocs clogs/);assert.doesNotMatch(get('shopping-results').innerHTML,/Uniqlo polo/);assert.doesNotMatch(get('shopping-campaigns').innerHTML,/Uniqlo polo/);
 get('shopping-category').value='Footwear';c.renderShoppingDeals();assert.doesNotMatch(get('shopping-results').innerHTML,/Adidas top/);assert.match(get('shopping-results').innerHTML,/Crocs clogs/);c.resetShopping();assert.equal(get('shopping-brand').value,'');
});
test('numeric clothing stock remains visible and delivery caveats appear only once above multiple cards',async()=>{
 const at=new Date().toISOString(),base={brand:'H&M',name:'Jacket',category:'Outerwear',price:500,originalPrice:1000,url:'https://www2.hm.com/en_ph/productpage.123.html',sizeSystem:'Labelled clothing',availableSizes:['42','44','46'],checkedAt:at};
 const {c,get}=env({fbLoadShopping:async()=>({generatedAt:at,items:[{...base,id:'numeric'},{...base,id:'from',priceFrom:true}]})});await c.renderShopping();
 const html=get('shopping-results').innerHTML;assert.equal((html.match(/QC delivery fee/g)||[]).length,1);assert.equal((html.match(/shopping-stock-chart/g)||[]).length,2);assert.equal((html.match(/your size may cost more/g)||[]).length,1);
 get('shopping-confirmed').checked=true;c.renderShoppingDeals();assert.doesNotMatch(get('shopping-results').innerHTML,/<article/);
});
test('variant minimum prices are labelled and conditional offers render outside ranked item deals',async()=>{
 const at=new Date().toISOString(),{c,get}=env({fbLoadShopping:async()=>({generatedAt:at,sources:[],items:[{id:'adidas-1',brand:'Adidas',retailer:'ZALORA',name:'Shoes',category:'Footwear',price:1000,originalPrice:2000,priceFrom:true,url:'https://www.zalora.com.ph/p/shoes',availableSizes:null,checkedAt:at}],campaigns:[1,2,3,4].map(n=>({brand:'Adidas',retailer:'ZALORA',name:'Coupon <offer> '+n,kind:'voucher',condition:'Buy 3, Get 15% Off',price:900,originalPrice:1000,url:'https://www.zalora.com.ph/p/x'+n,checkedAt:at})).concat([{brand:'Adidas',retailer:'ZALORA',name:'Old format',kind:'conditional',terms:'raw',url:'https://www.zalora.com.ph/p/old',checkedAt:at}])})});
 await c.renderShopping();assert.match(get('shopping-results').innerHTML,/From /);assert.match(get('shopping-results').innerHTML,/listed at ZALORA/);assert.match(get('shopping-results').innerHTML,/your size may cost more/);assert.doesNotMatch(get('shopping-results').innerHTML,/Coupon/);
 const leads=get('shopping-campaigns').innerHTML;assert.equal((leads.match(/<li>/g) || []).length,1);assert.match(leads,/Coupon &lt;offer&gt; 1/);assert.match(leads,/and 1 more/);assert.doesNotMatch(leads,/Old format/);
});
test('the profile form saves waist and jacket sizes, and blank stays unset',async()=>{
 let last;const {c}=env({fbLoadShoppingPrefs:async()=>({brands:['H&M'],saved:['polo']}),fbSaveShoppingPrefs:async p=>{last=p;}});await c.renderShopping();
 const form=v=>({querySelectorAll:sel=>sel.includes('brand')?[{value:'H&M'}]:sel.includes('area')?[{value:'Makati'}]:[],elements:{namedItem:k=>({value:v[k]})}});
 await c.saveShoppingProfile(form({clothingSize:'M',americanSize:'S',shoeSize:'8.5',waistSize:'32',jacketSize:'48'}));assert.equal(last.waistSize,32);assert.equal(last.jacketSize,48);assert.deepEqual(Array.from(last.saved),['polo']);
 await c.saveShoppingProfile(form({clothingSize:'M',americanSize:'S',shoeSize:'8.5',waistSize:'',jacketSize:''}));assert.equal(last.waistSize,null);assert.equal(last.jacketSize,null);
});
test('the style guide renders, saving the wardrobe keeps the rest of the profile, and cards carry a verdict',async()=>{
 const at=new Date().toISOString(),hm={brand:'H&M',category:'Tops',price:500,originalPrice:1000,url:'https://www2.hm.com/en_ph/productpage.123.html',checkedAt:at,availableSizes:['M'],sizeSystem:'Labelled clothing'};
 let last;const {c,get}=env({fbLoadShopping:async()=>({generatedAt:at,items:[{...hm,id:'polo',name:'Regular-Fit Polo Shirt',color:'Navy'},{...hm,id:'spikes',brand:'Nike',category:'Footwear',url:'https://www.nike.com/ph/t/x/FZ9315-100',name:'Nike Victory 2 · Athletics Distance Spikes'}]}),fbLoadShoppingPrefs:async()=>({brands:['H&M','Nike'],saved:['polo'],shoeSize:9}),fbSaveShoppingPrefs:async p=>{last=p;}});
 await c.renderShopping();assert.match(get('shopping-style').innerHTML,/add one category at a time on the deal cards/);assert.match(get('shopping-style').innerHTML,/Casino night/);
 assert.match(get('shopping-results').innerHTML,/Likely to sit unworn/);assert.doesNotMatch(get('shopping-results').innerHTML,/Worth it/);
 const form={elements:{namedItem:k=>({value:{'wardrobe-polo':'0','wardrobe-chinos':'1','wardrobe-shorts':'2','wardrobe-sneakers':'1'}[k] || ''})}};
 await c.saveShoppingWardrobe(form);assert.equal(JSON.stringify(last.wardrobe),JSON.stringify({polo:0,chinos:1,shorts:2,sneakers:1}));assert.equal(JSON.stringify(last.saved),'["polo"]');assert.equal(last.shoeSize,9);
 assert.match(get('shopping-style').innerHTML,/4 pieces in your wardrobe/);assert.match(get('shopping-results').innerHTML,/Worth it/);
 get('shopping-wear').checked=true;c.renderShoppingDeals();assert.doesNotMatch(get('shopping-results').innerHTML,/Spikes/);
});
test('the style guide shows your next trips with what to pack and what is short',async()=>{
 const at=new Date().toISOString(),soon=d=>new Date(Date.now()+d*86400000).toISOString().slice(0,10);
 const {c,get}=env({fbSaveShoppingPrefs:async()=>{},fbLoadShopping:async()=>({generatedAt:at,items:[]}),fbLoadShoppingPrefs:async()=>({wardrobe:{jeans:1,chinos:0,'tee-dark':6,knit:2,sneakers:1,'smart-shoes':1,shirt:5}}),fbLoadHotelTrips:async()=>({trips:[{kind:'leave',city:'Hong Kong',checkIn:soon(40),checkOut:soon(52)},{kind:'leave-fare',city:'Hong Kong',checkIn:soon(41),checkOut:soon(49)}]})});
 await c.renderShopping();const html=get('shopping-style').innerHTML;
 assert.match(html,/Your next trips/);assert.equal((html.match(/<b>Hong Kong/g) || []).length,1);assert.match(html,/12 nights/);assert.match(html,/Preview only/);assert.doesNotMatch(html,/Packing gaps:/);const id=c.ShoppingTrips.plan({})[0].id;await c.saveShoppingTrips({querySelectorAll:()=>[{value:id}]});assert.match(get('shopping-style').innerHTML,/Packing gaps:<\/b> 1 more chinos or jeans for evenings · order by/);
 c.resetShopping();assert.equal(c.ShoppingTrips.plan({wardrobe:{}}).length,0);
});
test('deal cards carry a Pair it with line',async()=>{
 const at=new Date().toISOString(),{c,get}=env({fbLoadShopping:async()=>({generatedAt:at,items:[{id:'cream',brand:'H&M',name:'Regular-Fit Short-Sleeved Shirt',color:'Cream',category:'Tops',price:699,originalPrice:1790,url:'https://www2.hm.com/en_ph/productpage.1.html',availableSizes:['M'],sizeSystem:'Labelled clothing',checkedAt:at}]}),fbLoadShoppingPrefs:async()=>({wardrobe:{jeans:1,shorts:5,sneakers:1}})});
 await c.renderShopping();assert.match(get('shopping-results').innerHTML,/<b>Pair it with<\/b> navy, brown, grey or blue-denim bottoms \(you have dark jeans or casual shorts; check their colours\)/);
});
test('optional wardrobe colours save privately and preserve trip choices, sizes and purchases',async()=>{
 let saved;const at=new Date().toISOString(),item={id:'polo',name:'Plain Polo Shirt',category:'Tops',color:'White',brand:'H&M',price:500,originalPrice:1000,url:'https://www2.hm.com/en_ph/productpage.1.html',checkedAt:at};
 const prefs={wardrobe:{chinos:1,sneakers:1},tripPlans:['hong-kong-2026-12-19-2026-12-31'],shoeSize:8.5,purchases:[{id:'bought',name:'Other item',at,piece:'',previousCount:null,recordedCount:null}]};
 const {c,get}=env({fbLoadShopping:async()=>({items:[item]}),fbLoadShoppingPrefs:async()=>prefs,fbSaveShoppingPrefs:async p=>{saved=p;}});await c.renderShopping();
 const vals={'wardrobe-chinos':'1','wardrobe-sneakers':'1','wardrobe-colors-chinos':'Navy','wardrobe-colors-sneakers':'White'};
 await c.saveShoppingWardrobe({elements:{namedItem:k=>({value:vals[k] || ''})}});
 assert.equal(saved.wardrobeColors.chinos[0],'Navy');assert.equal(saved.shoeSize,8.5);assert.equal(saved.tripPlans[0],prefs.tripPlans[0]);assert.equal(saved.purchases.length,1);assert.match(get('shopping-results').innerHTML,/your navy chinos · your white everyday sneakers/);
});
test('failed or late trip and colour writes preserve the visible profile',async()=>{
 let finish;const {c,get}=env({fbLoadShoppingPrefs:async()=>({wardrobe:{chinos:1},wardrobeColors:{chinos:['Navy']}}),fbSaveShoppingPrefs:async()=>{throw Error('offline');}});await c.renderShopping();
 await c.saveShoppingWardrobe({elements:{namedItem:k=>({value:k==='wardrobe-chinos'?'1':k==='wardrobe-colors-chinos'?'Black':''})}});assert.match(get('shopping-style').innerHTML,/value="Navy"/);assert.match(get('shopping-status').textContent,/Could not save/);
 c.fbSaveShoppingPrefs=()=>new Promise(r=>finish=r);const pending=c.saveShoppingTrips({querySelectorAll:()=>[]});c.resetShopping();finish();await pending;assert.equal(get('shopping-style').innerHTML,'');
});
test('unrecognised wardrobe colours prompt correction without silently discarding input',async()=>{
 let writes=0;const {c,get}=env({fbSaveShoppingPrefs:async()=>writes++});await c.renderShopping();
 await c.saveShoppingWardrobe({elements:{namedItem:k=>({value:k==='wardrobe-colors-chinos'?'Navy, not-a-colour':''})}});
 assert.equal(writes,0);assert.match(get('shopping-status').textContent,/Colour not recognised: not-a-colour/);
});

test('saved snapshots survive later scouts, expiry and feed errors without claiming current fit',async()=>{
 let stored={};const at=new Date().toISOString(),item={id:'keep',brand:'H&M',name:'Keep <polo>',category:'Tops',price:500,originalPrice:1000,url:'https://www2.hm.com/en_ph/productpage.1.html',checkedAt:at,availableSizes:['M'],sizeSystem:'Labelled clothing'};
 const {c,get}=env({fbLoadShopping:async()=>({items:[item]}),fbLoadShoppingPrefs:async()=>stored,fbSaveShoppingPrefs:async p=>stored=p});
 await c.renderShopping();await c.toggleShoppingSave('keep');assert.equal(stored.savedDeals[0].price,500);
 c.fbLoadShopping=async()=>({items:[]});get('shopping-saved').checked=true;get('shopping-confirmed').checked=true;get('shopping-wear').checked=true;
 await c.renderShopping();let html=get('shopping-results').innerHTML;
 assert.match(html,/Keep &lt;polo&gt;/);assert.match(html,/Not in latest scout/);assert.match(html,/Saved ₱500/);assert.doesNotMatch(html,/Your size was listed at the stock check|<b>Worth it/);
 assert.equal(get('shopping-coverage').hidden,true);assert.equal(get('shopping-confirmed').disabled,true);assert.match(html,/Sizes listed when recorded: M/);
 await c.recordShoppingPurchase('keep',{elements:{namedItem:k=>({value:k==='piece'?'polo':k==='total'?'1':''})}});assert.equal(stored.purchases.length,1);assert.equal(stored.wardrobe.polo,1);assert.match(get('shopping-results').innerHTML,/Purchase recorded/);
 await c.undoShoppingPurchase('keep');assert.equal(stored.purchases.length,0);
 c.fbLoadShopping=async()=>({items:[{...item,price:400}]});await c.renderShopping();html=get('shopping-results').innerHTML;
 assert.match(html,/Price changed since saving/);assert.match(html,/Latest observed ₱400 · down ₱100/);assert.equal(stored.savedDeals[0].price,500);
 c.fbLoadShopping=async()=>{throw Error('offline');};await c.renderShopping();assert.match(get('shopping-results').innerHTML,/Scout unavailable/);
 stored.savedDeals[0].validTo='2020-01-01';await c.renderShopping();assert.match(get('shopping-results').innerHTML,/Expired offer/);
 await c.toggleShoppingSave('keep');assert.equal(stored.saved.length,0);assert.equal(stored.savedDeals.length,0);assert.doesNotMatch(get('shopping-results').innerHTML,/<article/);
 get('shopping-saved').checked=false;c.fbLoadShopping=async()=>({items:[item]});await c.renderShopping();assert.equal(get('shopping-coverage').hidden,false);assert.equal(get('shopping-confirmed').disabled,false);
});

test('legacy saves can retain current details and missing legacy IDs can still be removed',async()=>{
 let stored={saved:['legacy','missing']},writes=0;const at=new Date().toISOString(),item={id:'legacy',brand:'H&M',name:'Old save',category:'Tops',price:500,originalPrice:1000,url:'https://www2.hm.com/en_ph/productpage.1.html',checkedAt:at};
 const {c,get}=env({fbLoadShopping:async()=>({items:[item]}),fbLoadShoppingPrefs:async()=>stored,fbSaveShoppingPrefs:async p=>{writes++;stored=p;return p;}});
 get('shopping-saved').checked=true;await c.renderShopping();assert.equal(writes,0);assert.match(get('shopping-results').innerHTML,/Keep current details/);assert.match(get('shopping-results').innerHTML,/Older save/);
 await c.captureShoppingSaved();assert.equal(stored.savedDeals.length,1);assert.equal(stored.savedDeals[0].price,500);
 await c.toggleShoppingSave('missing');assert.deepEqual(Array.from(stored.saved),['legacy']);assert.equal(stored.savedDeals.length,1);
});

test('save uses its read baseline, adopts remotely merged fields and reports conflicts without changing local state',async()=>{
 let call;const {c,get}=env({fbLoadShoppingPrefs:async()=>({wardrobe:{polo:1}}),fbSaveShoppingPrefs:async(next,base)=>{call={next,base};return {...next,shoeSize:10,wardrobe:{polo:1,chinos:3}};}});
 await c.renderShopping();await c.saveShoppingTrips({querySelectorAll:()=>[]});
 assert.equal(call.base.shoeSize,8.5);assert.equal(call.next.shoeSize,8.5);assert.equal(call.base.wardrobe.chinos,undefined);
 assert.match(get('shopping-profile').innerHTML,/value="10"/);assert.match(get('shopping-style').innerHTML,/4 pieces in your wardrobe/);
 c.fbSaveShoppingPrefs=async()=>{const e=Error('Changed on another device. Reload to retry.');e.code='shopping-conflict';throw e;};
 await c.saveShoppingWardrobe({elements:{namedItem:k=>({value:k==='wardrobe-polo'?'5':''})}});
 assert.match(get('shopping-status').textContent,/Changed on another device/);assert.match(get('shopping-style').innerHTML,/4 pieces in your wardrobe/);
});

test('price-history signals appear beside prices and exactly once on recommendation cards',async()=>{
 const at=new Date().toISOString(),base={brand:'H&M',name:'Polo',category:'Tops',price:500,originalPrice:1000,url:'https://www2.hm.com/en_ph/productpage.1.html',checkedAt:at,firstSeen:at,availableSizes:['M'],sizeSystem:'Labelled clothing'};
 const {c,get}=env({fbLoadShopping:async()=>({items:[{...base,id:'low',priorLow:600,priorHigh:800},{...base,id:'higher',priorLow:400,priorHigh:800},{...base,id:'same',priorLow:500,priorHigh:500},{...base,id:'matched',priorLow:500,priorHigh:800},{...base,id:'first'}]})});
 await c.renderShopping();const cards=get('shopping-results').innerHTML.split('<article class="deal-card">').slice(1);
 assert.equal(cards.length,5);
 for(const card of cards){const split=card.indexOf('<details class="shopping-explanation">');assert.match(card.slice(0,split),/shopping-price-signal/);assert.doesNotMatch(card.slice(split),/shopping-memory/);}
 const html=get('shopping-results').innerHTML;
 for(const label of ['Lowest price seen','cheaper before','Same price at every check','Back to its lowest','First seen'])assert.equal(html.split(label).length-1,1);
});

test('search, price ceiling and sort combine, explain empty results, and reset without writing preferences',async()=>{
 let writes=0;const at=new Date().toISOString(),base={brand:'H&M',category:'Tops',price:500,originalPrice:1000,url:'https://www2.hm.com/en_ph/productpage.1.html',checkedAt:at,availableSizes:['M'],sizeSystem:'Labelled clothing'},items=[{...base,id:'navy',name:'Navy Polo',color:'Navy',price:600},{...base,id:'cheap',name:'White Polo',color:'White',price:300},{...base,id:'shirt',name:'Cotton Shirt',price:400}];
 const {c,get}=env({fbLoadShopping:async()=>({items}),fbLoadShoppingPrefs:async()=>({taste:{budgets:{Tops:550}},saved:['navy']}),fbSaveShoppingPrefs:async()=>writes++});
 await c.renderShopping();get('shopping-search').value='polo';get('shopping-max-price').value='350';get('shopping-sort').value='price';c.renderShoppingDeals();
 let html=get('shopping-results').innerHTML;assert.match(html,/Lowest item prices/);assert.match(html,/White Polo/);assert.doesNotMatch(html,/Navy Polo|Cotton Shirt/);
 get('shopping-max-price').value='100';c.renderShoppingDeals();assert.match(get('shopping-results').innerHTML,/Above the quick price limit/);
 get('shopping-max-price').value='-1';c.renderShoppingDeals();assert.match(get('shopping-results').innerHTML,/Enter a maximum item price/);assert.equal(get('shopping-max-price').ariaInvalid,'true');
 c.resetShoppingFilters();assert.equal(writes,0);assert.equal(get('shopping-search').value,'');assert.equal(get('shopping-max-price').value,'');assert.equal(get('shopping-sort').value,'recommended');
 html=get('shopping-results').innerHTML;assert.match(html,/Cotton Shirt/);assert.match(html,/White Polo/);assert.doesNotMatch(html,/Navy Polo/,'saved category budget still applies after reset');
});

test('brand sizes change matching, preserve other preferences, validate inputs and can return to general sizes',async()=>{
 let stored;const at=new Date().toISOString(),item={id:'large',brand:'H&M',name:'Cotton Polo',category:'Tops',price:500,originalPrice:1000,url:'https://www2.hm.com/en_ph/productpage.1.html',checkedAt:at,availableSizes:['L'],sizeSystem:'Labelled clothing'};
 const {c,get}=env({fbLoadShopping:async()=>({items:[item]}),fbLoadShoppingPrefs:async()=>({saved:['existing'],wardrobe:{polo:0},brandSizes:{Nike:{shoeSize:9}}}),fbSaveShoppingPrefs:async p=>stored=p});
 await c.renderShopping();assert.doesNotMatch(get('shopping-results').innerHTML,/<article/);
 const values={sizeBrand:'H&M',clothingSize:'L',americanSize:'',shoeSize:'',waistSize:'',jacketSize:''},form={elements:{namedItem:k=>({value:values[k]})}};
 await c.saveShoppingBrandSize(form);assert.equal(stored.brandSizes['H&M'].clothingSize,'L');assert.equal(stored.brandSizes.Nike.shoeSize,9);assert.equal(stored.saved[0],'existing');assert.equal(stored.wardrobe.polo,0);assert.match(get('shopping-results').innerHTML,/Cotton Polo/);assert.match(get('shopping-results').innerHTML,/L · H&amp;M sizes/);
 values.shoeSize='9.1';await c.saveShoppingBrandSize(form);assert.match(get('shopping-status').textContent,/valid labelled size/);assert.equal(stored.brandSizes['H&M'].shoeSize,undefined);
 const fields=Object.fromEntries(['clothingSize','americanSize','shoeSize','waistSize','jacketSize'].map(k=>[k,{value:'old'}]));c.chooseShoppingBrandSize({value:'Nike',form:{elements:{namedItem:k=>fields[k]}}});assert.equal(fields.shoeSize.value,9);assert.equal(fields.clothingSize.value,'');
 await c.removeShoppingBrandSize('H&M');assert.equal(stored.brandSizes['H&M'],undefined);assert.equal(stored.brandSizes.Nike.shoeSize,9);assert.doesNotMatch(get('shopping-results').innerHTML,/<article/);
});

test('cards separate price and stock checks and old stock cannot pass the recent-size filter',async()=>{
 const at=new Date().toISOString(),stock=new Date(Date.now()-49*3600000).toISOString(),item={id:'old-stock',brand:'H&M',name:'Plain Polo',category:'Tops',color:'Navy',price:500,originalPrice:1000,url:'https://www2.hm.com/en_ph/productpage.1.html',checkedAt:at,sizesCheckedAt:stock,availableSizes:['M'],sizeSystem:'Labelled clothing'};
 const {c,get}=env({fbLoadShopping:async()=>({items:[item]}),fbLoadShoppingPrefs:async()=>({wardrobe:{polo:0,chinos:1,shorts:1,sneakers:1}})});
 await c.renderShopping();let html=get('shopping-results').innerHTML;assert.match(html,/Price checked/);assert.match(html,/Stock checked/);assert.match(html,/over 48 hours old/);assert.doesNotMatch(html,/<b>Worth it<\/b>/);
 get('shopping-confirmed').checked=true;c.renderShoppingDeals();html=get('shopping-results').innerHTML;assert.doesNotMatch(html,/<article/);assert.match(html,/no stock check within 48 hours/);
});

test('browsing controls work in saved history and account reset clears them',async()=>{
 const at=new Date().toISOString(),item={id:'saved',name:'Old Navy Polo',brand:'H&M',category:'Tops',price:500,originalPrice:1000,color:'Navy',url:'https://www2.hm.com/en_ph/productpage.1.html',checkedAt:at};
 const {c,get}=env({fbLoadShopping:async()=>({items:[]}),fbLoadShoppingPrefs:async()=>({saved:['saved'],savedDeals:[{...item,savedAt:at}]})});
 get('shopping-saved').checked=true;await c.renderShopping();get('shopping-search').value='navy';get('shopping-max-price').value='500';get('shopping-sort').value='price';c.renderShoppingDeals();assert.match(get('shopping-results').innerHTML,/Old Navy Polo/);
 get('shopping-max-price').value='499';c.renderShoppingDeals();assert.doesNotMatch(get('shopping-results').innerHTML,/<article/);
 c.resetShopping();assert.equal(get('shopping-search').value,'');assert.equal(get('shopping-max-price').value,'');assert.equal(get('shopping-sort').value,'recommended');assert.equal(get('shopping-saved').checked,false);
});

test('wardrobe counts can be entered one category at a time and failed edits preserve visible counts',async()=>{
 let stored,writes=0;const at=new Date().toISOString(),item={id:'polo',name:'Plain Cotton Polo',brand:'H&M',category:'Tops',color:'Navy',price:500,originalPrice:1000,url:'https://www2.hm.com/en_ph/productpage.1.html',checkedAt:at,availableSizes:['M'],sizeSystem:'Labelled clothing'};
 const {c,get}=env({fbLoadShopping:async()=>({items:[item]}),fbLoadShoppingPrefs:async()=>({wardrobe:{chinos:1},wardrobeColors:{chinos:['Navy']},saved:['polo']}),fbSaveShoppingPrefs:async p=>{writes++;stored=p;return p;}});
 await c.renderShopping();assert.match(get('shopping-results').innerHTML,/Your polos · not recorded/);
 const form=value=>({elements:{namedItem:()=>({value})}});await c.saveShoppingWardrobePiece('polo',form('0'));
 assert.equal(stored.wardrobe.polo,0);assert.equal(stored.wardrobe.chinos,1);assert.equal(stored.wardrobe.jeans,undefined);assert.equal(stored.wardrobeColors.chinos[0],'Navy');assert.equal(stored.saved[0],'polo');assert.match(get('shopping-results').innerHTML,/Your polos · 0 recorded/);assert.match(get('shopping-style').innerHTML,/2 of 19 categories recorded/);
 await c.saveShoppingWardrobePiece('polo',form('2'));assert.match(get('shopping-results').innerHTML,/Your polos · 2 recorded/);
 await c.saveShoppingWardrobePiece('polo',form('21'));assert.equal(writes,2);assert.match(get('shopping-status').textContent,/from 0 to 20/);
 c.fbSaveShoppingPrefs=async()=>{throw Error('offline');};await c.saveShoppingWardrobePiece('polo',form('4'));assert.match(get('shopping-results').innerHTML,/Your polos · 2 recorded/);assert.match(get('shopping-status').textContent,/Could not save/);
 c.fbSaveShoppingPrefs=async p=>stored=p;await c.saveShoppingWardrobePiece('polo',form(''));assert.equal(stored.wardrobe.polo,undefined);assert.equal(stored.wardrobe.chinos,1);assert.match(get('shopping-results').innerHTML,/Your polos · not recorded/);
});

test('need overview separates browse-all from matching any open need and updates counts with filters',async()=>{
 const at=new Date().toISOString(),base={brand:'H&M',category:'Tops',price:500,originalPrice:1000,url:'https://www2.hm.com/en_ph/productpage.1.html',checkedAt:at,availableSizes:['M'],sizeSystem:'Labelled clothing'},items=[{...base,id:'polo',name:'Cotton Polo'},{...base,id:'shirt',name:'Cotton Shirt'},{...base,id:'shoes',name:'Sneakers',category:'Footwear',sizeSystem:'US men',availableSizes:['8.5']}];
 let writes=0;const {c,get}=env({fbLoadShopping:async()=>({items}),fbLoadShoppingPrefs:async()=>({needs:[{id:'work',text:'Work polos',garment:'Polo'},{id:'shoes',text:'Shoes',category:'Footwear'}]}),fbSaveShoppingPrefs:async()=>writes++});
 await c.renderShopping();assert.match(get('shopping-need').innerHTML,/Browse all deals/);assert.match(get('shopping-need').innerHTML,/All open needs · 2 matches/);assert.match(get('shopping-needs-overview').innerHTML,/Work polos · 1 match/);
 c.browseShoppingNeed(c.ShoppingCore.OPEN_NEEDS);assert.match(get('shopping-results').innerHTML,/Cotton Polo/);assert.match(get('shopping-results').innerHTML,/Sneakers/);assert.doesNotMatch(get('shopping-results').innerHTML,/<h3>Cotton Shirt<\/h3>/);
 get('shopping-search').value='cotton';c.renderShoppingDeals();assert.match(get('shopping-need').innerHTML,/All open needs · 1 match/);assert.match(get('shopping-needs-overview').innerHTML,/Shoes · 0 matches/);assert.equal(writes,0);
});

test('purchase, wardrobe total and chosen need commit together, then undo restores the linked need',async()=>{
 let stored,writes=0;const at=new Date().toISOString(),item={id:'polo',name:'Cotton Polo',brand:'H&M',category:'Tops',price:500,originalPrice:1000,url:'https://www2.hm.com/en_ph/productpage.1.html',checkedAt:at,availableSizes:['M'],sizeSystem:'Labelled clothing'},initial={wardrobe:{polo:0,chinos:1},needs:[{id:'work',text:'Work polos',garment:'Polo'}]};
 const {c,get}=env({fbLoadShopping:async()=>({items:[item]}),fbLoadShoppingPrefs:async()=>initial,fbSaveShoppingPrefs:async()=>{throw Error('offline');}});
 await c.renderShopping();get('shopping-need').value='work';c.renderShoppingDeals();
 assert.match(get('shopping-results').innerHTML,/Leave needs open/);assert.match(get('shopping-results').innerHTML,/No need is selected automatically/);
 const form={elements:{namedItem:k=>({value:{piece:'polo',total:'1',needId:'work'}[k] || ''})}};
 await c.recordShoppingPurchase('polo',form);assert.match(get('shopping-status').textContent,/Could not save/);assert.match(get('shopping-needs-overview').innerHTML,/Open shopping needs · 1/);assert.doesNotMatch(get('shopping-purchases').innerHTML,/Bought items · 1/);
 c.fbSaveShoppingPrefs=async p=>{writes++;stored=p;return p;};await c.recordShoppingPurchase('polo',form);
 assert.equal(writes,1);assert.equal(stored.wardrobe.polo,1);assert.equal(stored.purchases[0].needId,'work');assert.equal(stored.needs[0].fulfillment.purchaseId,'polo');assert.equal(get('shopping-need').value,c.ShoppingCore.OPEN_NEEDS);assert.match(get('shopping-results').innerHTML,/no open shopping needs/);assert.match(get('shopping-needs').innerHTML,/Fulfilled needs · 1/);assert.match(get('shopping-purchases').innerHTML,/Fulfilled need: Work polos/);
 await c.undoShoppingPurchase('polo');assert.equal(writes,2);assert.equal(stored.purchases.length,0);assert.equal(stored.wardrobe.polo,0);assert.equal(stored.needs[0].fulfillment,null);assert.match(get('shopping-results').innerHTML,/Cotton Polo/);assert.match(get('shopping-status').textContent,/linked need is open again/);
});

test('existing purchase history can fulfil or reopen a need without a live listing',async()=>{
 let stored;const at=new Date().toISOString(),initial={needs:[{id:'work',text:'Work polos',garment:'Polo'}],wardrobe:{polo:2},purchases:[{id:'old',name:'Previous polo',at,piece:'polo',previousCount:1,recordedCount:2}]};
 const {c,get}=env({fbLoadShopping:async()=>null,fbLoadShoppingPrefs:async()=>initial,fbSaveShoppingPrefs:async p=>stored=p});
 await c.renderShopping();assert.match(get('shopping-purchases').innerHTML,/Fulfil a need with this purchase/);
 await c.fulfilShoppingPurchaseNeed('old',{elements:{namedItem:()=>({value:'work'})}});assert.equal(stored.purchases.length,1);assert.equal(stored.wardrobe.polo,2);assert.equal(stored.needs[0].fulfillment.purchaseId,'old');
 await c.reopenShoppingNeed('work');assert.equal(stored.purchases[0].needId,'');assert.equal(stored.needs[0].fulfillment,null);
 await c.completeShoppingNeed('work');assert.equal(stored.needs[0].fulfillment.purchaseId,'');assert.match(get('shopping-needs').innerHTML,/marked fulfilled/);
});

test('completing a need frees a slot and stale account responses do not restore the previous list',async()=>{
 let stored,finish;const needs=Array.from({length:10},(_,n)=>({id:'need-'+n,text:'Need '+n})),{c,get}=env({crypto:{randomUUID:()=> 'new'},fbLoadShoppingPrefs:async()=>({needs}),fbSaveShoppingPrefs:async p=>stored=p});
 await c.renderShopping();await c.completeShoppingNeed('need-0');
 const values={text:'New need',category:'All',garment:'',use:'',material:'',budget:''};await c.addShoppingNeed({elements:{namedItem:k=>({value:values[k] || ''})}});
 assert.equal(stored.needs.length,11);assert.equal(c.ShoppingCore.openNeeds(stored).length,10);
 await c.reopenShoppingNeed('need-0');assert.match(get('shopping-status').textContent,/ten open needs/);assert.equal(c.ShoppingCore.openNeeds(stored).length,10);
 c.fbSaveShoppingPrefs=()=>new Promise(r=>finish=r);const pending=c.completeShoppingNeed('need-1');c.resetShopping();finish();await pending;assert.equal(get('shopping-needs-overview').innerHTML,'');assert.equal(get('shopping-needs').innerHTML,'');
});

test('alternative coverage shows source results and escaped event conditions while respecting retailer preferences',async()=>{
 const at=new Date().toISOString(),today=new Date(Date.now()+8*3600000).toISOString().slice(0,10),promo={brand:'Adidas',retailer:'Sports Central',name:'Dated Adidas event',area:'Ortigas',branch:'SM Megamall',validTo:today,checkedAt:at,url:'https://sportscentral.ph/pages/sports-central-clearance-sale',terms:'Extra 5% with card <conditions>'};
 const feed={generatedAt:at,items:[],promos:[promo],sources:[{brand:'SM clothing search',status:'checked',count:0,promoCount:0,message:'5 searches read',url:'https://www.smsupermalls.com/smdeals'}]},prefs={brands:['Adidas','Sports Central'],brandsSeen:['Adidas','Sports Central']};
 const {c,get}=env({fbLoadShopping:async()=>feed,fbLoadShoppingPrefs:async()=>prefs});await c.renderShopping();assert.match(get('shopping-coverage').innerHTML,/0 branch announcements/);assert.match(get('shopping-coverage').innerHTML,/Update UNIQLO/);assert.match(get('shopping-coverage').innerHTML,/sportscentral.ph\/collections\/adidas/);assert.match(get('shopping-stores').innerHTML,/card &lt;conditions&gt;/);
 prefs.brands=['Adidas'];await c.renderShopping();assert.doesNotMatch(get('shopping-stores').innerHTML,/Dated Adidas event/);
});

test('matching manufacturer variants expose retailer price and stock comparisons, while different colours stay separate',async()=>{
 const at=new Date().toISOString(),base={brand:'Adidas',styleCode:'JJ4008',color:'Black',category:'Tops',currency:'PHP',price:1080,originalPrice:1800,checkedAt:at,availableSizes:['M'],sizesCheckedAt:at,sizeSystem:'Labelled clothing'};
 const a={...base,id:'sc',name:'Cotton Tee',retailer:'Sports Central',url:'https://sportscentral.ph/products/tee'},b={...base,id:'toby',name:'Same Tee <test>',retailer:"Toby's",price:900,url:'https://www.tobys.com/products/tee'};
 const feed={generatedAt:at,items:[a,b],sources:[{brand:'Sports Central',status:'unavailable',checkedAt:at,lastSuccessAt:'2026-11-27T03:00:00Z',retainedCount:2,url:'https://sportscentral.ph/collections/adidas'}]}, {c,get}=env({fbLoadShopping:async()=>feed});await c.renderShopping();assert.match(get('shopping-results').innerHTML,/Compare 2 retailers/);assert.match(get('shopping-results').innerHTML,/lowest with your size recently listed/);assert.match(get('shopping-coverage').innerHTML,/Last successful check:.*27 Nov/);assert.match(get('shopping-coverage').innerHTML,/2 earlier observations retained/);
 b.color='White';c.renderShoppingDeals();assert.doesNotMatch(get('shopping-results').innerHTML,/Compare 2 retailers/);
});

function trackedForm(values={},checks={}){const fields=new Map();return {elements:{namedItem:k=>{if(!fields.has(k))fields.set(k,{value:values[k] ?? '',checked:!!checks[k],disabled:false});return fields.get(k);}},getAttribute:()=> '1',querySelector:()=>null};}
function trackerDetails(c,overrides={}){return {status:'received',retailer:'Actual retailer',purchasedOn:c.PurchaseTracker.today(),amountPaid:'425.50',receivedOn:'',fit:'fits',returnBy:c.PurchaseTracker.today(),returnByConfirmed:true,...overrides};}
test('manual purchase tracking works without a scout and Today actions disappear when an item is kept',async()=>{
 let stored,writes=0;const {c,get}=env({_firebaseUid:'owner',crypto:{randomUUID:()=> 'manual-one'},fbLoadShopping:async()=>{throw Error('no feed');},fbSaveShoppingPrefs:async p=>{stored=p;writes++;return p;}});await c.renderShopping();assert.match(get('shopping-purchases').innerHTML,/Add a purchase manually/);
 const data=trackerDetails(c);await c.addTrackedShoppingPurchase(trackedForm({...data,purchaseName:'Polo <script>'},{returnByConfirmed:true}));assert.equal(writes,1);assert.equal(stored.purchases[0].tracker.amountPaid,425.5);assert.equal(stored.wardrobe.polo,undefined);assert.match(get('today-purchases').innerHTML,/Keep or return: Polo &lt;script&gt;/);assert.match(get('shopping-purchases').innerHTML,/Polo &lt;script&gt;/);assert.doesNotMatch(get('today-purchases').innerHTML,/<script>/);
 await c.saveTrackedShoppingPurchase('purchase-manual-one',trackedForm({...data,status:'kept',purchaseNotes:'Checked fit'},{returnByConfirmed:true}));assert.equal(stored.purchases[0].tracker.status,'kept');assert.equal(get('today-purchases').hidden,true);assert.equal(stored.purchases[0].tracker.notes,'Checked fit');
});
test('marking a purchase Returned preserves history and requires explicit wardrobe and need choices',async()=>{
 let stored;const {c,get}=env({_firebaseUid:'owner',fbSaveShoppingPrefs:async p=>{stored=p;return p;}});const data=trackerDetails(c),item={id:'polo',name:'Cotton Polo',category:'Tops'};let initial=c.ShoppingCore.recordPurchase({wardrobe:{polo:0},needs:[{id:'work',text:'Work polos'}]},item,'polo',1,'work',undefined,data);c.fbLoadShoppingPrefs=async()=>initial;await c.renderShopping();
 await c.saveTrackedShoppingPurchase('polo',trackedForm({...data,status:'returned'},{returnByConfirmed:true}));assert.equal(stored.wardrobe.polo,1);assert.ok(stored.needs[0].fulfillment);assert.equal(stored.purchases.length,1);assert.match(get('shopping-purchases').innerHTML,/Cotton Polo · Returned/);assert.equal(get('today-purchases').hidden,true);
 initial=stored;await c.saveTrackedShoppingPurchase('polo',trackedForm({...data,status:'returned'},{returnByConfirmed:true,adjustWardrobe:true,reopenNeed:true}));assert.equal(stored.wardrobe.polo,0);assert.equal(stored.needs[0].fulfillment,null);assert.equal(stored.purchases[0].tracker.effects.wardrobeAdjusted,true);assert.match(get('shopping-purchases').innerHTML,/return adjustment applied/);
});
test('failed tracker saves leave Today actions and purchase state unchanged; unreadable profiles cannot write',async()=>{
 let writes=0;const {c,get}=env({_firebaseUid:'owner'}),data=trackerDetails(c),initial=c.ShoppingCore.recordPurchase({}, {id:'polo',name:'Polo'},'','','',undefined,data);c.fbLoadShoppingPrefs=async()=>initial;c.fbSaveShoppingPrefs=async()=>{writes++;throw Error('offline');};await c.renderShopping();await c.renderTodayPurchases();const before=get('today-purchases').innerHTML;
 await c.saveTrackedShoppingPurchase('polo',trackedForm({...data,status:'kept'},{returnByConfirmed:true}));assert.equal(writes,1);assert.equal(get('today-purchases').innerHTML,before);assert.match(get('shopping-status').textContent,/Could not save/);
 c.fbLoadShoppingPrefs=async()=>{throw Error('offline');};await c.renderShopping();await c.saveTrackedShoppingPurchase('polo',trackedForm(data));assert.equal(writes,1);assert.match(get('shopping-purchases').innerHTML,/saving is disabled/);
});
test('Today refreshes are read-only, retryable and discard callbacks from a previous account',async()=>{
 let reads=0,writes=0,finish;const {c,get}=env({_firebaseUid:'owner',fbSaveShoppingPrefs:async()=>writes++});const data=trackerDetails(c),prefs=c.ShoppingCore.recordPurchase({}, {id:'one',name:'Private item'},'','','',undefined,data);
 c.fbLoadShoppingPrefs=async()=>{reads++;return prefs;};await c.renderTodayPurchases();assert.equal(reads,1);assert.equal(writes,0);assert.match(get('today-purchases').innerHTML,/Private item/);
 c.fbLoadShoppingPrefs=()=>new Promise(r=>finish=r);const pending=c.renderTodayPurchases();await Promise.resolve();c.resetShopping();c._firebaseUid='different';finish(prefs);await pending;assert.equal(get('today-purchases').innerHTML,'');assert.equal(get('today-purchases').hidden,true);
 c.fbLoadShoppingPrefs=async()=>{throw Error('offline');};await c.renderTodayPurchases();assert.match(get('today-purchases').innerHTML,/could not be loaded/);c.fbLoadShoppingPrefs=async()=>({purchases:[]});await c.renderTodayPurchases();assert.equal(get('today-purchases').hidden,true);
 c.daybookMember=true;c.fbLoadShoppingPrefs=()=>assert.fail('member must not read owner-only purchase UI');await c.renderTodayPurchases();assert.equal(writes,0);
});
test('Today opens the chosen purchase in Clothing and the all-purchases action opens its panel',async()=>{
 const {c,get}=env({_firebaseUid:'owner'}),data=trackerDetails(c),initial=c.ShoppingCore.recordPurchase({}, {id:'one',name:'Polo'},'','','',undefined,data);c.fbLoadShoppingPrefs=async()=>initial;let page,scrolled=0;c.switchPage=async id=>{page=id;await c.renderShopping();};get('purchase-entry-one').scrollIntoView=()=>scrolled++;
 await c.openShoppingPurchase('one');assert.equal(page,'shopping');assert.match(get('shopping-purchases').innerHTML,/id="purchase-entry-one"[^>]* open/);assert.ok(scrolled>0);await c.openShoppingPurchases();assert.match(get('shopping-purchases').innerHTML,/id="shopping-purchases-panel" open/);
});
test('Bought it records orders without changing usable counts, and rejects an unconfirmed return deadline',async()=>{
 let stored,writes=0;const item={id:'polo',name:'Polo',brand:'H&M',category:'Tops',price:500,originalPrice:1000,url:'https://www2.hm.com/en_ph/productpage.1.html',checkedAt:new Date().toISOString()};const {c,get}=env({_firebaseUid:'owner',fbLoadShopping:async()=>({items:[item]}),fbLoadShoppingPrefs:async()=>({wardrobe:{polo:0}}),fbSaveShoppingPrefs:async p=>{writes++;stored=p;return p;}});await c.renderShopping();const data=trackerDetails(c,{status:'ordered',fit:'unchecked'});
 await c.recordShoppingPurchase('polo',trackedForm({...data,purchaseTracked:'1',piece:'polo',total:'1'}));assert.equal(writes,0);assert.match(get('shopping-status').textContent,/Confirm the return deadline/);
 await c.recordShoppingPurchase('polo',trackedForm({...data,purchaseTracked:'1',piece:'polo',total:'1'},{returnByConfirmed:true}));assert.equal(writes,1);assert.equal(stored.wardrobe.polo,0);assert.equal(stored.purchases[0].recordedCount,null);assert.equal(stored.purchases[0].tracker.status,'ordered');
});
test('Picked for you sits above the list, names the matched choices and where they came from',async()=>{
 const at=new Date().toISOString(),deal=(id,o)=>({id,brand:'H&M',name:'Regular Fit Polo',color:'Navy',category:'Tops',price:500,originalPrice:1000,url:'https://www2.hm.com/en_ph/productpage.'+id+'.html',checkedAt:at,sizesCheckedAt:at,availableSizes:['M'],sizeSystem:'Labelled clothing',currency:'PHP',...o});
 let saved;const {c,get}=env({fbLoadShopping:async()=>({generatedAt:at,photoTags:{tagged:1,of:2},sources:[],items:[deal('a'),deal('b',{brand:'Giordano',name:'Crew Tee',color:'Canoe',photo:{color:'Navy',pattern:'Plain',fit:'Relaxed',look:'Classic',flags:[]}})]}),
  fbLoadShoppingPrefs:async()=>({taste:{colors:['Navy'],patterns:['Plain'],fits:['Regular','Relaxed']}}),fbSaveShoppingPrefs:async p=>saved=p});
 await c.renderShopping();const html=get('shopping-picks-slot').innerHTML;
 // The shelf has its own slot above search and the filters; the list stays under them.
 assert.match(html,/Picked for you · 2/);assert.doesNotMatch(get('shopping-results').innerHTML,/Picked for you/);assert.match(get('shopping-results').innerHTML,/Worth checking first/);
 const page=readFileSync(new URL('../index.html',import.meta.url),'utf8'),slot=page.indexOf('id="shopping-picks-slot"'),search=page.indexOf('id="shopping-search"'),list=page.indexOf('id="shopping-results"');
 assert.ok(slot>0 && slot<search && search<list,'Picked for you sits above the filters, the list below them');assert.match(html,/Better-made pieces first/);assert.match(html,/Your style:<\/b> Navy \(photo\) · Plain \(photo\) · Relaxed fit \(photo\)<\/p>/);assert.match(html,/Your style:<\/b> Navy · Regular fit/);
 // Not for me on a pick takes it off the shelf.
 await c.rateShoppingDeal('b','pass');assert.equal(saved.feedback[0].vote,'pass');assert.match(get('shopping-picks-slot').innerHTML,/Picked for you · 1/);
 // Another sort hides the shelf; no taste asks for one.
 get('shopping-sort').value='price';c.renderShoppingDeals();assert.equal(get('shopping-picks-slot').innerHTML,'');assert.doesNotMatch(get('shopping-results').innerHTML,/Picked for you/);
 const bare=env({fbLoadShopping:async()=>({generatedAt:at,sources:[],items:[deal('a')]})});await bare.c.renderShopping();assert.match(bare.get('shopping-picks-slot').innerHTML,/Set your taste/);
});
test('the stylist picks lead the shelf with their reason; a day it chose nothing says so above the best-made deals',async()=>{
 const at=new Date().toISOString(),deal=(id,o)=>({id,brand:'H&M',name:'Regular Fit Polo '+id,color:'Navy',category:'Tops',price:500,originalPrice:1000,url:'https://www2.hm.com/en_ph/productpage.'+id+'.html',checkedAt:at,sizesCheckedAt:at,availableSizes:['M'],sizeSystem:'Labelled clothing',currency:'PHP',...o});
 const feed={generatedAt:at,photoTags:{tagged:0,of:2},sources:[],items:[deal('a'),deal('b')]},prefs={taste:{colors:['Navy'],patterns:['Plain'],fits:['Regular']}};
 let saved;const {c,get}=env({fbLoadShopping:async()=>feed,fbLoadShoppingPrefs:async()=>prefs,fbSaveShoppingPrefs:async p=>saved=p,
  fbLoadShoppingStylist:async()=>({checkedAt:at,considered:30,note:'Short of trousers today.',picks:[{id:'b',why:'A navy polo with a proper collar for dinner.',wearWith:'chinos, loafers'}]})});
 await c.renderShopping();let html=get('shopping-picks-slot').innerHTML;
 assert.match(html,/Picked for you · 1/);assert.match(html,/Chosen by Claude Sonnet .* from the photos of the 30 best-made deals with your size seen in stock/);assert.match(html,/Short of trousers today\./);
 assert.match(html,/<b>Why:<\/b> A navy polo with a proper collar for dinner\./);assert.match(html,/<b>Goes with:<\/b> chinos, loafers/);
 // Not for me takes it off; with no stylist pick left the shelf goes back to the best-made deals.
 await c.rateShoppingDeal('b','pass');html=get('shopping-picks-slot').innerHTML;assert.equal(saved.feedback[0].vote,'pass');assert.doesNotMatch(html,/Chosen by Claude Sonnet/);assert.match(html,/Better-made pieces first/);
 const none=env({fbLoadShopping:async()=>feed,fbLoadShoppingPrefs:async()=>prefs,fbLoadShoppingStylist:async()=>({checkedAt:at,considered:30,note:'Mostly gym kit today.',picks:[]})});
 await none.c.renderShopping();html=none.get('shopping-picks-slot').innerHTML;
 assert.match(html,/The stylist found nothing worth your money in today’s shortlist\. Mostly gym kit today\./);assert.match(html,/Picked for you · 2/);
});
test('your age ticks suggestions in the open form; the saved taste keeps age, looks and details to leave out',async()=>{
 let saved;const {c,get}=env({fbSaveShoppingPrefs:async p=>saved=p,fbLoadShoppingPrefs:async()=>({taste:{colors:['Navy']}})});await c.renderShopping();
 const form=get('shopping-taste').innerHTML;assert.match(form,/name="taste-age"/);assert.match(form,/Looks you wear/);assert.match(form,/name="taste-looks" value="Streetwear"/);assert.match(form,/name="taste-avoid" value="Cartoon or character"/);
 const box=(name,value,checked=false)=>({name,value,checked}),inputs=[...['Classic','Smart','Sporty','Streetwear'].map(v=>box('taste-looks',v,true)),...['Big logo','Slogan or text','Cartoon or character','Bright or neon','Distressed','Cropped'].map(v=>box('taste-avoid',v))];
 const fake={querySelectorAll:q=>{const name=/name="([^"]+)"/.exec(q)[1];return inputs.filter(n=>n.name===name && (!q.includes(':checked') || n.checked));},elements:{namedItem:k=>({value:k==='taste-age'?'45':''})}};
 c.suggestShoppingAge({value:'45',form:fake});
 assert.deepEqual(inputs.filter(n=>n.checked).map(n=>n.value),['Classic','Smart','Sporty','Slogan or text','Cartoon or character','Distressed','Cropped']);assert.match(get('shopping-status').textContent,/at 45/);
 assert.equal(saved,undefined);await c.saveShoppingTaste(fake);
 assert.equal(saved.taste.age,45);assert.deepEqual([...saved.taste.looks],['Classic','Smart','Sporty']);assert.deepEqual([...saved.taste.avoid],['Slogan or text','Cartoon or character','Distressed','Cropped']);
});
test('what happens to a pick is counted: seen once a day, opened, saved, rated and bought, apart from the free list',async()=>{
 const at=new Date().toISOString(),deal=id=>({id,brand:'H&M',name:'Regular Fit Polo '+id,color:'Navy',category:'Tops',price:500,originalPrice:1000,url:'https://www2.hm.com/en_ph/productpage.'+id+'.html',checkedAt:at,sizesCheckedAt:at,availableSizes:['M'],sizeSystem:'Labelled clothing',currency:'PHP'});
 const feed={generatedAt:at,sources:[],items:[deal('a'),deal('b')]},used=[],marked=new Set(),timers=[],watching=[],stored={};let prefs={taste:{colors:['Navy'],patterns:['Plain'],fits:['Regular']},saved:['b']},stylist={checkedAt:at,considered:2,note:'',picks:[{id:'b',why:'A navy polo.',wearWith:''}],picked:{gone:'2026-11-20',b:'2026-12-01'}};
 const {c,get}=env({fbLoadShopping:async()=>feed,fbLoadShoppingPrefs:async()=>prefs,fbSaveShoppingPrefs:async p=>prefs=p,fbLoadShoppingStylist:async()=>stylist,
  localStorage:{getItem:k=>stored[k] ?? null,setItem:(k,v)=>{stored[k]=v;}},trackUse:k=>used.push(k),manilaDateKey:()=>'2026-12-23',readMarkSeen:(d,id)=>!marked.has(id) && !!marked.add(id),setTimeout:f=>{timers.push(f);return timers.length;},clearTimeout:n=>{timers[n-1]=null;},
  IntersectionObserver:class{constructor(cb){this.cb=cb;watching.push(this);this.off=[];}observe(x){this.card=x;}unobserve(x){this.off.push(x);}disconnect(){this.gone=true;}}});
 const card={getAttribute:k=>({'data-pick':'b','data-pick-kind':'pick'})[k]};get('shopping-picks-slot').querySelectorAll=()=>[card];
 await c.renderShopping();let html=get('shopping-picks-slot').innerHTML;
 assert.match(html,/data-pick="b" data-pick-kind="pick"/);assert.match(html,/<a data-track="pick_open" href=/);assert.match(html,/data-track="pick_like"/);assert.match(html,/data-track="pick_pass"/);
 assert.doesNotMatch(html,/pick_save/,'already saved: the tap would remove it');assert.match(get('shopping-results').innerHTML,/<a data-track="deal_open" href=/);
 const w=watching.at(-1),entry=(on,ratio)=>w.cb([{target:card,isIntersecting:on,intersectionRatio:ratio,intersectionRect:{height:100},rootBounds:{height:800}}]),fire=()=>timers.splice(0).forEach(f=>f && f());
 entry(true,0.3);fire();assert.deepEqual(used,[],'a sliver is not seen');entry(true,0.8);entry(false,0);fire();assert.deepEqual(used,[],'scrolled past');
 entry(true,0.8);fire();assert.deepEqual(used,['pick_seen']);assert.deepEqual(w.off,[card]);
 c.renderShoppingDeals();assert.equal(w.gone,true);const again=watching.at(-1);again.cb([{target:card,isIntersecting:true,intersectionRatio:1,intersectionRect:{height:100},rootBounds:{height:800}}]);fire();assert.deepEqual(used,['pick_seen'],'once a day');
 const form={elements:{namedItem:k=>k==='piece' || k==='total'?{value:''}:null}};
 await c.recordShoppingPurchase('a',form);assert.deepEqual(used,['pick_seen'],'never a pick');
 await c.recordShoppingPurchase('b',form);assert.deepEqual(used,['pick_seen','pick_bought']);
 // Chosen for him once, but its card was never on screen here: not the stylist's sale.
 await c.undoShoppingPurchase('b');delete stored.daybook_clothing_picks_v1;await c.recordShoppingPurchase('b',form);assert.deepEqual(used,['pick_seen','pick_bought']);assert.equal(prefs.purchases.length,2);
 // With no stylist picks the shelf is the free list, counted apart.
 stylist=null;prefs={taste:prefs.taste};await c.renderShopping();html=get('shopping-picks-slot').innerHTML;assert.match(html,/data-pick-kind="shelf"/);assert.match(html,/data-track="shelf_save"/);assert.doesNotMatch(html,/data-track="pick_/);
});
test('cards show the fabric only where the store states it',async()=>{
 const at=new Date().toISOString(),deal=(id,o)=>({id,brand:'Memo',name:'Straight Fit Trousers '+id,category:'Trousers',price:1079,originalPrice:1799,url:'https://memofashion.com/products/'+id,checkedAt:at,...o});
 const {c,get}=env({fbLoadShopping:async()=>({generatedAt:at,items:[deal('told',{fabric:{Polyester:96,Spandex:4}}),deal('quiet'),deal('odd',{fabric:{'<img>':100}})],sources:[]})});
 await c.renderShopping();const html=get('shopping-results').innerHTML;
 assert.equal(html.split('Fabric: ').length-1,1);assert.match(html,/Fabric: 96% polyester, 4% spandex \(store’s figures\)\./);assert.doesNotMatch(html,/<img>/);
});
