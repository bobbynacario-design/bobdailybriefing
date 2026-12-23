import {test} from 'node:test';
import assert from 'node:assert/strict';
import './purchase-tracker.js';
import './shopping-taste.js';
import './shopping-style.js';
import './shopping-core.js';
const C=globalThis.ShoppingCore,now=Date.parse('2026-12-22T01:00:00.000Z'),AT='2026-12-22T00:20:00.000Z',SAVED='2026-12-03T01:00:00.000Z';
const shirt={id:'shirt',name:'Linen Shirt · Regular fit',brand:'Giordano',category:'Tops',color:'White',price:1000,originalPrice:2000,priorLow:900,url:'https://giordano.ph/products/linen?variant=1',checkedAt:SAVED,availableSizes:['M'],sizeSystem:'Labelled clothing'};
const save=(...items)=>({saved:items.map(i=>i.id),savedDeals:items.map(i=>C.snapshot(i,SAVED))}),prefs=save(shirt);
const row=(over={},now={})=>({state:'page',savedAt:SAVED,now:{price:800,originalPrice:2000,availableSizes:['M','L'],sizeSystem:'Labelled clothing',checkedAt:AT,...now},mark:{price:800,day:'2026-12-22'},...over}),watch=(r=row(),id='shirt')=>({updatedAt:AT,items:{[id]:r}});
const drops=(w,p=prefs,feed=null,at=now)=>C.savedDrops(feed,p,w,at);

test('a saved item that left the scan is a drop from its own page price',()=>{
 const [d]=drops(watch());assert.equal(d.item.price,800);assert.equal(d.was,1000);assert.equal(d.off,200);assert.equal(d.percent,20);assert.equal(d.size,'match');assert.equal(d.key,'shirt:2026-12-22');
 assert.equal(d.item.name,shirt.name);assert.equal(d.item.priorLow,undefined,'the saved listing’s old price history is not carried over');
 assert.deepEqual(C.savedLine([d],{}),{text:'Saved Giordano Linen Shirt now ₱800, was ₱1,000',note:'your size is in stock',keys:['shirt:2026-12-22']});
 assert.equal(C.savedLine([d],{'shirt:2026-12-22':'2026-12-22'}),null,'shown once');assert.equal(C.savedLine([],{}),null);
});
test('no alert for the same price, a small wobble, a rise, an old check, sold out or taken down',()=>{
 for(const price of [1000,951,1200])assert.equal(drops(watch(row({},{price}))).length,0,String(price));
 assert.equal(drops(watch(row({},{price:950}))).length,1);
 assert.equal(drops(watch(row({},{checkedAt:'2026-12-17T00:20:00.000Z'}))).length,0);
 for(const state of ['gone','soldout'])assert.equal(drops(watch(row({state}))).length,0);
 for(const w of [null,{},{updatedAt:AT,items:null},watch(null),watch({state:'unwatched',savedAt:SAVED}),watch(row({now:{price:'free'}}))])assert.equal(drops(w).length,0);
});
test('his size decides: known missing is silent, unconfirmed says to check',()=>{
 assert.equal(drops(watch(row({},{availableSizes:['XL']}))).length,0);
 const [d]=drops(watch(row({now:{price:800,checkedAt:AT}})));assert.equal(d.size,'unknown','the sizes seen when he saved it are not today’s');assert.match(C.savedLine([d],{}).note,/check your size/);
});
test('bought, passed on or no longer saved items are left alone',()=>{
 const bought=C.recordPurchase(prefs,shirt,'','','',SAVED);assert.equal(drops(watch(),bought).length,0);
 assert.equal(drops(watch(),{...prefs,feedback:[{id:'shirt',vote:'pass',at:SAVED}]}).length,0);
 assert.equal(drops(watch(),{saved:[],savedDeals:prefs.savedDeals}).length,0);
});
test('a newer feed or UNIQLO import wins over the watch, and a newer watch wins over a kept listing',()=>{
 const live=(price,checkedAt)=>({items:[{...shirt,price,checkedAt}]});
 assert.equal(drops(watch(),prefs,live(700,'2026-12-22T00:50:00.000Z'))[0].item.price,700);
 assert.equal(drops(watch(),prefs,live(1000,'2026-12-20T00:20:00.000Z'))[0].item.price,800);
 assert.equal(drops(watch(row({state:'gone'})),prefs,live(700,'2026-12-20T00:20:00.000Z')).length,0);
 const [d]=drops(null,prefs,live(700,AT));assert.equal(d.key,'shirt:700','before the first check: keyed by price');
});
test('the biggest fall leads the line and the rest are counted; a variant minimum says from',()=>{
 const shoe={...shirt,id:'shoe',name:'Nike Pegasus 42 · Men’s',brand:'Nike',category:'Footwear',price:5000,url:'https://www.nike.com/ph/t/pegasus/IQ-1',sizeSystem:'US men',availableSizes:['8.5']};
 const w={updatedAt:AT,items:{shirt:row(),shoe:row({now:{price:2999.5,priceFrom:true,checkedAt:AT},mark:{price:2999.5,day:'2026-12-21'}})}},list=drops(w,save(shirt,shoe));
 assert.deepEqual(list.map(d=>d.id),['shoe','shirt']);const line=C.savedLine(list,{});assert.equal(line.text,'Saved Nike Pegasus 42 now from ₱2,999.50, was ₱5,000');assert.equal(line.note,'check your size · 1 more');
 assert.equal(C.savedLine(list,{'shoe:2026-12-21':'x'}).keys.length,1);
});
test('the saved list says what happened to an item that left the scan',()=>{
 const look=w=>C.savedItems({items:[]},prefs,{},now,w)[0];
 assert.equal(look(watch()).current.price,800);assert.equal(look(watch()).kind,'changed');
 assert.match(look(watch({state:'gone',savedAt:SAVED,goneSince:'2026-12-20'})).status,/Taken down by the store · noticed 2026-12-20/);
 assert.match(look(watch({state:'soldout',savedAt:SAVED})).status,/Sold out/);assert.match(look(watch({state:'unwatched',savedAt:SAVED})).status,/pages are not checked/);assert.match(look(null).status,/Not in latest scout/);
});
test('a fall in another size is not an alert; a fall in his is, at his price and with his size’s link',()=>{
 // The case Codex raised on 23 Dec 2026: Small at ₱700, his Medium still ₱1,100.
 const saved=save({...shirt,price:1100}),sizes=(M,over={})=>row({},{price:700,priceFrom:true,availableSizes:['S','M'],sizeVariants:{S:'11',M:'12'},sizePrices:{S:{price:700,originalPrice:2000},M:{price:M,originalPrice:2000,...over}}});
 assert.equal(drops(watch(sizes(1100)),saved).length,0);
 const [d]=drops(watch(sizes(880)),saved);assert.equal(d.item.price,880);assert.equal(d.item.priceFrom,undefined);assert.equal(d.percent,20);assert.match(d.item.url,/variant=12$/);
 assert.equal(C.savedLine([d],{}).text,'Saved Giordano Linen Shirt now ₱880, was ₱1,100');
 // The same from the scan itself, and in the saved list.
 const live={items:[{...shirt,...sizes(1100).now,checkedAt:AT}]};assert.equal(drops(null,saved,live).length,0);
 const [r]=C.savedItems(live,saved,{},now,null);assert.equal(r.current.price,1100);assert.match(r.current.url,/variant=12$/);
});
test('a size known to be missing stays silent after the stock check turns old, and never borrows another size’s price',()=>{
 // His Medium is back at full price and only Small is on sale; the store then goes unread for two days.
 const saved=save({...shirt,price:1350}),old=new Date(now-49*3600000).toISOString(),small={price:700,checkedAt:old,availableSizes:['S'],sizeVariants:{S:'11'}};
 assert.equal(C.stockConfidence({...shirt,...small},C.cleanPrefs(saved),now).match,'unknown');
 assert.equal(drops(watch(row({mark:{price:700,day:'2026-12-20'}},small)),saved).length,0);
 assert.equal(drops(watch(row({},{checkedAt:old}))).length,1,'his own size, two days old, still counts');
});
const backRow=(over={},now={},state='page')=>row({state,mark:{price:1000},size:{state:'in',mine:C.savedSize(shirt,{availableSizes:['M']},prefs).mine,day:'2026-12-22',back:'2026-12-22',...over}},{price:1000,...now});
const backs=(w,p=prefs,feed=null,at=now)=>C.savedBacks(feed,p,w,at);
test('back in his size: told at any price, once, with how it compares to the price he saved',()=>{
 const [b]=backs(watch(backRow()));assert.equal(b.exact,true);assert.equal(b.size,'M');
 assert.deepEqual(C.backLine([b],{}),{text:'Saved Giordano Linen Shirt is back in your size',note:'₱1,000, the same as when you saved it',keys:['shirt:back:2026-12-22']});
 assert.equal(C.backLine([b],{'shirt:back:2026-12-22':'2026-12-22'}),null);assert.equal(C.backLine([],{}),null);
 const note=price=>C.backLine(backs(watch(backRow({},{price}))),{}).note;assert.equal(note(1500),'₱1,500, ₱500 more than when you saved it');assert.equal(note(800),'₱800, ₱200 less than when you saved it');
 assert.match(C.backLine(backs(watch(backRow({state:'near'}))),{}).text,/back in a size near yours/);
 // Two on one day: the exact size leads, the other is counted.
 const two=backs({updatedAt:AT,items:{shirt:backRow({state:'near'}),tee:backRow()}},save(shirt,{...shirt,id:'tee',name:'Plain Tee'}));assert.deepEqual(two.map(b=>b.id),['tee','shirt']);assert.match(C.backLine(two,{}).note,/ · 1 more$/);
});
test('no "back" without a return on record, after a week, for other sizes of his, or for an item he has dealt with',()=>{
 for(const over of [{back:undefined},{back:'soon'},{state:'out'},{back:'2026-12-15'},{mine:'L/S///9'}])assert.equal(backs(watch(backRow(over))).length,0,JSON.stringify(over));
 assert.equal(backs(watch(backRow({back:'2026-12-16'}))).length,1);assert.equal(backs(watch(backRow({}, {availableSizes:['XL']}))).length,0,'gone again');assert.equal(backs(watch(backRow({}, {checkedAt:'2026-12-17T00:20:00.000Z'}))).length,0,'too old to act on');
 for(const state of ['gone','soldout'])assert.equal(backs(watch(backRow({}, {}, state))).length,0);assert.equal(backs(watch({...backRow(),savedAt:'2026-11-01T00:00:00.000Z'})).length,0);
 assert.equal(backs(watch(backRow()),C.recordPurchase(prefs,shirt,'','','',SAVED)).length,0);assert.equal(backs(watch(backRow()),{...prefs,feedback:[{id:'shirt',vote:'pass',at:SAVED}]}).length,0);for(const w of [null,{},watch(null)])assert.equal(backs(w).length,0);
});
test('read in the same run, the item’s own page beats the scan that lists only the sizes on sale',()=>{
 const live={items:[{...shirt,price:700,checkedAt:AT,availableSizes:['S'],sizeVariants:{S:'11'}}]},own=watch(backRow({},{price:700,priceFrom:true,availableSizes:['S','M'],sizeVariants:{S:'11',M:'12'},sizePrices:{S:{price:700},M:{price:2000}}}));
 const [b]=backs(own,prefs,live);assert.equal(b.item.price,2000);assert.match(b.item.url,/variant=12$/);assert.equal(C.savedItems(live,prefs,{},now,own)[0].current.price,2000);assert.equal(drops(own,prefs,live).length,0);
 assert.equal(C.savedItems(live,prefs,{},now,watch(backRow({state:'out',back:undefined},{availableSizes:['S']})))[0].waiting,true);assert.equal(C.savedItems(live,prefs,{},now,own)[0].waiting,false);
 assert.deepEqual(['M','XL'].map(s=>C.savedSize(shirt,{availableSizes:[s]},prefs).state).concat(C.savedSize(shirt,{},prefs).state),['in','out',''],'the sizes seen when he saved it are not today’s');
});
