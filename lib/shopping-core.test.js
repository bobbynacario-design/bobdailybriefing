import {test} from 'node:test';import assert from 'node:assert/strict';import './shopping-taste.js';import './shopping-style.js';import './shopping-core.js';
const C=globalThis.ShoppingCore,now=Date.parse('2026-10-17T04:00:00Z');
const item={id:'hm123',brand:'H&M',category:'Tops',price:500,originalPrice:1000,checkedAt:'2026-10-17T03:00:00Z',url:'https://www2.hm.com/en_ph/productpage.123.html',channel:'online',sizeSystem:'Labelled clothing',availableSizes:['M']};

test('specific needs require garment and material evidence and explain inferred use',()=>{
 const need={id:'work',text:'Breathable work polos',category:'Tops',garment:'Polo',use:'Work',material:'Cotton',budget:600},p=C.cleanPrefs({needs:[need]});
 const polo={...item,name:'Regular Fit Cotton Polo'};
 const rows=[polo,{...polo,id:'tee',name:'Cotton T-shirt'},{...polo,id:'unknown-material',name:'Polo Shirt'},{...polo,id:'wrong-use',name:'Cotton Running T-shirt'},{...polo,id:'dear',price:601},{...polo,id:'variant',priceFrom:true},{...polo,id:'wrong-size',availableSizes:['L']}];
 assert.deepEqual(C.matchItems({items:rows},p,{need:'work'},now).map(i=>i.id),['hm123']);
 assert.match(C.needMatch(polo,p.needs[0]).reasons.join(' · '),/Polo named in listing.*Cotton named in listing.*Work use suggested by garment type.*within ₱600/);
 assert.equal(C.needMatch({...polo,name:'Cotton Polo'}, {...need,use:'Active'}).matches,false);
 assert.equal(C.needMatch({...polo,name:'Dri-FIT Polo'}, {...need,material:'Quick-dry'}).matches,true);
 assert.equal(C.needMatch({...polo,name:'Cotton T-shirt'}, {...need,garment:'Shirt',use:''}).matches,false);
 assert.equal(C.needMatch({...polo,name:'Cotton Oxford Shirt'}, {...need,garment:'Shirt'}).matches,true);
});

test('old needs keep category and budget behaviour; structured choices survive cleaning',()=>{
 const old={id:'old',text:'Breathable work polos',category:'Tops',budget:600},p=C.cleanPrefs({needs:[old]});
 assert.equal(C.matchItems({items:[item]},p,{need:'old'},now).length,1);
 assert.equal(p.needs[0].garment,'');
 const structured=C.cleanPrefs({needs:[{...old,garment:'Polo',use:'Work',material:'Cotton'}]});
 assert.deepEqual(C.cleanPrefs(structured).needs,structured.needs);
 const invalid=C.cleanPrefs({needs:[{...old,garment:'__proto__',use:'Anything',material:'Magic'}]}).needs[0];
 assert.equal(invalid.garment,'');assert.equal(invalid.use,'');assert.equal(invalid.material,'');
});
test('variant minimums cannot satisfy a budget and online offers respect dates and retailer preferences',()=>{
 const p=C.cleanPrefs({needs:[{id:'budget',text:'Tops',category:'Tops',budget:600}]});
 assert.equal(C.matchItems({items:[{...item,priceFrom:true}]},p,{need:'budget'},now).length,0);
 assert.equal(C.matchItems({items:[{...item,priceFrom:true}]},p,{},now).length,1);
 for(const dates of [{validTo:'2026-10-16'},{validFrom:'2026-10-18'}])assert.equal(C.matchItems({items:[{...item,...dates}]},p,{},now).length,0);
 assert.equal(C.matchItems({items:[{...item,retailer:'ZALORA'}]},C.cleanPrefs({brands:['H&M']}),{},now).length,0);
});
test('profile uses the confirmed brands, areas and sizes; links stay on official HTTPS domains',()=>{
 const p=C.cleanPrefs();assert.equal(p.clothingSize,'M');assert.equal(p.americanSize,'S');assert.equal(p.shoeSize,8.5);assert.ok(p.areas.includes('Ortigas'));
 for(const u of ['javascript:alert(1)','https://www2.hm.com.evil.test/x','https://user@www.nike.com/ph','http://www.nike.com/ph'])assert.equal(C.safeUrl(u),'');
});
test('brands added after a profile was saved start ticked; once a save has shown them, an untick holds',()=>{
 // Bob's profile as saved on 18 Oct: the six first brands, no brandsSeen.
 const old=C.cleanPrefs({brands:['UNIQLO','H&M','Nike']});
 assert.deepEqual(old.brands,['UNIQLO','H&M','Nike',"Levi's",'Under Armour','Penshoppe','Sperry','Columbia','Hush Puppies',"Toby's",...C.BRANDS.slice(13)]);assert.deepEqual(old.brandsSeen,C.BRANDS);
 // A profile saved on 29 Oct had seen nine brands; the four added after start ticked, an untick holds.
 const nine=C.cleanPrefs({brands:['UNIQLO','H&M',"Levi's"],brandsSeen:C.BRANDS.slice(0,9)});
 assert.deepEqual(nine.brands,['UNIQLO','H&M',"Levi's",'Sperry','Columbia','Hush Puppies',"Toby's",...C.BRANDS.slice(13)]);
 const unticked=C.cleanPrefs({...old,brands:old.brands.filter(b=>b!=='Penshoppe')});
 assert.ok(!unticked.brands.includes('Penshoppe'));assert.deepEqual(C.cleanPrefs(unticked).brands,unticked.brands);
 const levis={...item,id:'lv1',brand:"Levi's",url:'https://www.levi.com.ph/products/505-regular?variant=11'};
 assert.equal(C.matchItems({items:[levis]},old,{brand:"Levi's"},now).length,1);
 assert.equal(C.safeUrl('https://www.underarmour.com.ph/products/tech?variant=1'),'https://www.underarmour.com.ph/products/tech?variant=1');
});
test('size matching never converts mens US 8.5 to a nearby size or a womens/unlabelled size',()=>{
 const p=C.cleanPrefs();assert.equal(C.sizeMatch(item,p),'match');assert.equal(C.sizeMatch({...item,sizeSystem:'US clothing',availableSizes:['S']},p),'match');
 for(const sizes of [['8'],['9']])assert.equal(C.sizeMatch({...item,category:'Footwear',sizeSystem:'US men',availableSizes:sizes},p),'unavailable');
 assert.equal(C.sizeMatch({...item,category:'Footwear',sizeSystem:'EU',availableSizes:['42']},p),'unknown');
});
test('numeric and mixed clothing labels stay visible as unchecked, while known letter mismatches stay excluded',()=>{
 const p=C.cleanPrefs();
 for(const sizes of [['42','44','46','48','50','52','54'],['28','30','32'],['28/30','30/32'],['XL','42'],['One size']]){
  const row={...item,availableSizes:sizes};assert.equal(C.sizeMatch(row,p),'unknown');assert.equal(C.matchItems({items:[row]},p,{},now).length,1);assert.equal(C.matchItems({items:[row]},p,{confirmed:true},now).length,0);
 }
 assert.equal(C.sizeMatch({...item,availableSizes:['S','L','XL']},p),'unavailable');
 assert.equal(C.sizeMatch({...item,availableSizes:['42',' m ']},p),'match');
 assert.equal(C.sizeMatch({...item,sizeSystem:'Unverified',availableSizes:['M']},p),'unknown');
});
test('filters remove stale, non-discounted, wrong-size, over-budget and expired observations',()=>{
 const p=C.cleanPrefs({needs:[{id:'need1',text:'Work tops',category:'Tops',budget:600}]});
 const rows=[item,{...item,id:'old',checkedAt:'2026-10-01'},{...item,id:'regular',originalPrice:500},{...item,id:'wrong',availableSizes:['XL']},{...item,id:'dear',price:800},{...item,id:'shoes',category:'Footwear'},{...item,id:'store',channel:'store',area:'Makati',branch:'A branch',validTo:'2026-10-16'}];
 assert.deepEqual(C.matchItems({items:rows},p,{need:'need1'},now).map(i=>i.id),['hm123']);
 assert.equal(C.matchItems({items:[{...item,availableSizes:null}]},p,{confirmed:true},now).length,0);
});
test('checked shoe sizes: 8.5 in stock matches, sold out hides, and a whole-size-only range stays unchecked',()=>{
 const p=C.cleanPrefs(),shoe={...item,brand:'Nike',category:'Footwear',sizeSystem:'US men',sizeRun:['8','8.5','9'],url:'https://www.nike.com/ph/t/x/AB1234-001'};
 assert.equal(C.sizeMatch({...shoe,availableSizes:['8','8.5']},p),'match');
 assert.equal(C.sizeMatch({...shoe,availableSizes:['8','9']},p),'unavailable');
 const slide={...shoe,sizeRun:['7','8','9','10'],availableSizes:['8','9']};
 assert.equal(C.sizeMatch(slide,p),'unknown');assert.equal(C.matchItems({items:[slide]},p,{},now).length,1);assert.equal(C.matchItems({items:[slide]},p,{confirmed:true},now).length,0);
 assert.equal(C.sizeMatch(slide,C.cleanPrefs({shoeSize:9})),'match');assert.equal(C.sizeMatch({...slide,availableSizes:['8']},C.cleanPrefs({shoeSize:9})),'unavailable');
 // A Crocs variant row from the Shopify feed has no size run: unchanged behaviour.
 assert.equal(C.sizeMatch({...shoe,sizeRun:undefined,availableSizes:['8']},p),'unavailable');
});
test('a scraped price goes stale after four days; a dated offer lasts until its end date, at most 35 days',()=>{
 const scraped={...item,checkedAt:'2026-10-12T03:00:00Z'};assert.equal(C.fresh(scraped,now),false);assert.equal(C.fresh({...item},now),true);
 const offer={...item,checkedAt:'2026-10-12T03:00:00Z',validFrom:'2026-10-10',validTo:'2026-10-22'};assert.equal(C.fresh(offer,now),true);
 assert.equal(C.fresh(offer,Date.parse('2026-10-22T15:00:00Z')),true);assert.equal(C.fresh(offer,Date.parse('2026-10-22T16:00:00Z')),false);
 assert.equal(C.fresh({...offer,checkedAt:'2026-09-01T00:00:00Z',validTo:'2026-12-31'},now),false);
});
test('waist and jacket sizes check numeric H&M labels; unset or unfamiliar numbers stay unchecked',()=>{
 // Labels as H&M PH listed them on 17 Oct.
 const pants={...item,category:'Trousers',availableSizes:['30L','34L','28','30','32']},blazer={...item,category:'Outerwear',availableSizes:['42','44','48','52']};
 assert.equal(C.sizeMatch(pants,C.cleanPrefs()),'unknown');assert.equal(C.sizeLabel(pants,C.cleanPrefs()),'add your waist size');
 assert.equal(C.sizeMatch(pants,C.cleanPrefs({waistSize:'32'})),'match');assert.equal(C.sizeMatch(pants,C.cleanPrefs({waistSize:34})),'match');assert.equal(C.sizeMatch(pants,C.cleanPrefs({waistSize:36})),'unavailable');
 assert.equal(C.sizeMatch(blazer,C.cleanPrefs({jacketSize:'48'})),'match');assert.equal(C.sizeMatch(blazer,C.cleanPrefs({jacketSize:50})),'unavailable');assert.equal(C.sizeLabel(blazer,C.cleanPrefs({jacketSize:50})),'EU 50');
 // EU trouser sizes and odd values are not read as a waist.
 assert.equal(C.sizeMatch({...pants,availableSizes:['46','48','50']},C.cleanPrefs({waistSize:32})),'unknown');
 assert.equal(C.cleanPrefs({waistSize:'32.5',jacketSize:'49'}).waistSize,null);assert.equal(C.cleanPrefs({jacketSize:'49'}).jacketSize,null);
 // Letter sizes still decide when present.
 assert.equal(C.sizeMatch({...pants,availableSizes:['S','M']},C.cleanPrefs({waistSize:30})),'match');
});
test('price memory tells a fresh low from a price that was cheaper before or has not moved',()=>{
 const seen={...item,price:700,firstSeen:'2026-10-13T00:05:00Z',checks:2,previousPrice:800,previousChecked:'2026-10-16T00:05:00Z',priorLow:750,priorLowAt:'2026-10-16T00:05:00Z',priorHigh:800};
 assert.deepEqual(C.priceMemory(seen),{kind:'low',text:'Lowest price seen since 13 Oct, down from ₱800.'});
 assert.deepEqual(C.priceMemory({...seen,price:800,previousPrice:800}),{kind:'higher',text:'Was ₱750 on 16 Oct; cheaper before.'});
 assert.equal(C.priceMemory({...seen,price:750}).kind,'matched');
 assert.deepEqual(C.priceMemory({...seen,price:800,previousPrice:800,priorLow:800,priorHigh:800}),{kind:'same',text:'Same price at every check since 13 Oct.'});
 assert.deepEqual(C.priceMemory({...item,firstSeen:'2026-10-17T03:00:00Z',checks:0}),{kind:'new',text:'First seen 17 Oct.'});
 // Cheaper before costs 5 rank points; a fall since the last check adds 5.
 const p=C.cleanPrefs(),flat={...item,availableSizes:null};
 assert.equal(C.rankValue({...flat,priorLow:400,priorHigh:500,previousPrice:500},p,null)-C.rankValue(flat,p,null),-5);
 assert.equal(C.rankValue({...flat,priorLow:600,priorHigh:600,previousPrice:600},p,null)-C.rankValue(flat,p,null),5);
});
test('an odd waist in a line cut in even waists only is a size-chart check, not hidden',()=>{
 // Size runs as H&M PH listed them on 17 Oct: wool-blend pants in even waists
 // (with long-leg "L" variants), corduroy pants with odd waists in the run.
 const p=C.cleanPrefs({waistSize:31}),pants={...item,category:'Trousers',availableSizes:['28','30','32'],sizeRun:['30L','32L','34L','36L','28','30','32','34']};
 assert.equal(C.evenWaistsOnly(pants),true);assert.equal(C.sizeMatch(pants,p),'unknown');assert.equal(C.matchItems({items:[pants]},p,{},now).length,1);assert.equal(C.matchItems({items:[pants]},p,{confirmed:true},now).length,0);
 const cord={...pants,availableSizes:['29'],sizeRun:['28','29','30','31','32','33','34','36']};assert.equal(C.sizeMatch(cord,p),'unavailable');
 assert.equal(C.sizeMatch(pants,C.cleanPrefs({waistSize:34})),'unavailable');assert.equal(C.sizeMatch(pants,C.cleanPrefs({waistSize:32})),'match');
 // Older scout rows without a run keep the strict rule.
 assert.equal(C.sizeMatch({...pants,sizeRun:undefined},p),'unavailable');
});
test("Toby's lists Nike and Adidas: an item needs both the store and its brand ticked, and the Toby's filter shows the store's items",()=>{
 const adidas={...item,id:'tb1',brand:'Adidas',retailer:"Toby's",url:'https://www.tobys.com/products/duramo?variant=1'};
 assert.equal(C.matchItems({items:[adidas]},C.cleanPrefs(),{},now).length,1);
 assert.equal(C.matchItems({items:[adidas]},C.cleanPrefs({brands:C.BRANDS.filter(b=>b!=="Toby's"),brandsSeen:C.BRANDS}),{},now).length,0,"Toby's unticked");
 assert.equal(C.matchItems({items:[adidas]},C.cleanPrefs({brands:C.BRANDS.filter(b=>b!=='Adidas'),brandsSeen:C.BRANDS}),{},now).length,0,'Adidas unticked');
 assert.equal(C.matchItems({items:[adidas,item]},C.cleanPrefs(),{brand:"Toby's"},now).length,1);
 assert.equal(C.matchItems({items:[adidas]},C.cleanPrefs(),{brand:'Adidas'},now).length,1);
});

test('new brands respect saved opt-outs, Sports Central requires brand and retailer, and unknown units stay unchecked',()=>{
 const p=C.cleanPrefs({brands:['H&M'],brandsSeen:C.BRANDS.slice(0,13),shoeSize:8.5});
 for(const b of ['Giordano','Memo','Regatta','Timberland','Skechers','Puma','Sports Central'])assert.ok(p.brands.includes(b));
 assert.ok(!p.brands.includes('Nike'));assert.equal(p.clothingSize,'M');
 const opted=C.cleanPrefs({...p,brands:p.brands.filter(b=>b!=='Memo')});assert.ok(!C.cleanPrefs(opted).brands.includes('Memo'));
 const sc={...item,id:'sc1',brand:'Skechers',retailer:'Sports Central',category:'Footwear',sizeSystem:'US men',availableSizes:['8.5'],url:'https://sportscentral.ph/products/shoe?variant=1'};
 assert.equal(C.matchItems({items:[sc]},p,{brand:'Sports Central'},now).length,1);
 for(const off of ['Skechers','Sports Central'])assert.equal(C.matchItems({items:[sc]},{...p,brands:p.brands.filter(b=>b!==off)},{},now).length,0);
 assert.equal(C.sizeMatch({...sc,sizeSystem:'Unverified',availableSizes:['8 UK']},p),'unknown');
 assert.equal(C.wholeSizesOnly({sizeRun:['8 UK','9 UK']}),false);
 for(const u of ['https://giordano.ph/products/p','https://memofashion.com/products/p','https://www.regattalifestyle.com/products/p','https://timberland.com.ph/products/p','https://sportscentral.ph/products/p'])assert.ok(C.safeUrl(u));
 assert.equal(C.safeUrl('https://sportscentral.ph.attacker.test/products/p'),'');
});
test('Picked for you: taste first, no known conflict, two confirmed choices, mixed brands and pieces',()=>{
 const p=C.cleanPrefs({taste:{colors:['Navy','White'],patterns:['Plain'],fits:['Regular']},feedback:[{id:'passed',name:'x',vote:'pass',reason:'other',features:{}}]});
 const row=(id,o)=>({...item,id,name:'Regular Fit Cotton Polo '+id,color:'Navy',...o});
 const rows=[
  row('polo'),
  row('slim',{name:'Slim Fit Polo'}),                                                         // conflicts with Regular
  row('photo',{brand:'Giordano',name:'Crew Neck Tee',color:'Canoe',photo:{color:'Navy',pattern:'Plain',fit:'Regular',look:'Classic',flags:[]}}),
  row('passed',{brand:'Memo'}),                                                               // Not for me
  row('teal',{brand:'Regatta',color:'Teal'}),                                                 // off-palette colour
  row('loud',{brand:'Levi\'s',name:'Tee',color:'',photo:{color:'Navy',pattern:'Printed / graphic',fit:'Regular',look:'Streetwear',flags:['Slogan or text']}}),
  row('polo2',{price:400}),row('polo3',{price:450,name:'Regular Fit Polo Shirt'}),             // a third H&M polo is capped
  row('shoe',{brand:'Sperry',category:'Footwear',name:'Canvas Sneaker',color:'White',photo:{color:'White',pattern:'Plain',fit:'Unclear',look:'Classic',flags:[]},availableSizes:['8.5'],sizeSystem:'US men'}),
  row('one-hit',{brand:'Puma',name:'Tee',color:'Navy'})                                        // colour only: not enough
 ];
 const r=C.picks(rows,p,now),ids=r.items.map(x=>x.item.id);
 assert.deepEqual(r.dims,['colors','patterns','fits']);
 for(const out of ['slim','passed','teal','loud','one-hit'])assert.ok(!ids.includes(out),out+' should not be picked');
 assert.ok(ids.includes('photo') && ids.includes('shoe'));assert.equal(ids.filter(id=>/^polo/.test(id)).length,2);
 // The photo-tagged deal meets all three choices, so it leads; its traits say they came from the photo.
 assert.equal(ids[0],'photo');assert.deepEqual(r.items[0].features.from,{colors:'photo',patterns:'photo',fits:'photo',looks:'photo'});
 // Shoes are judged on colour and design only.
 assert.deepEqual(r.items.find(x=>x.item.id==='shoe').hit,['colors','patterns']);
 // With no colour, design or fit choices there is nothing to pick from.
 assert.equal(C.picks(rows,C.cleanPrefs(),now).items.length,0);
});
test('the stylist picks show while fresh and still open: in the list, no conflict, not passed on',()=>{
 const p=C.cleanPrefs({taste:{colors:['Navy'],patterns:['Plain'],fits:['Regular']},feedback:[{id:'passed',name:'x',vote:'pass',reason:'other',features:{}}]});
 const row=(id,o)=>({...item,id,brand:id,name:'Regular Fit Polo '+id,color:'Navy',...o}),rows=[row('a'),row('b'),row('passed'),row('slim',{name:'Slim Fit Polo'})];
 const doc={checkedAt:new Date(now-3600000).toISOString(),considered:30,note:'Short of trousers.',model:'claude-sonnet-5-5',picks:[{id:'b',why:'Clean navy polo.',wearWith:'chinos'},{id:'gone',why:'Sold out since.'},{id:'passed',why:'x'},{id:'slim',why:'x'},{id:'a',why:''}]};
 const r=C.stylistPicks(doc,rows,p,now);
 assert.deepEqual(r.items.map(x=>x.item.id),['b']);assert.equal(r.items[0].why,'Clean navy polo.');assert.equal(r.items[0].wearWith,'chinos');assert.ok(r.items[0].hit);
 assert.equal(r.note,'Short of trousers.');assert.equal(r.considered,30);
 // Older than 36 hours, or missing, is not used.
 assert.equal(C.stylistPicks({...doc,checkedAt:new Date(now-37*3600000).toISOString()},rows,p,now),null);assert.equal(C.stylistPicks(null,rows,p,now),null);
 // A day it chose nothing comes back empty, with its note.
 assert.deepEqual(C.stylistPicks({...doc,picks:[]},rows,p,now).items,[]);
});
test('Picked for you: better-made first; the cheapest 30% of each kind stay in the list, a fabric counts',()=>{
 const p=C.cleanPrefs({taste:{colors:['Navy'],patterns:['Plain'],fits:['Regular']}});
 const tee=(id,full,price,o)=>({...item,id,brand:id,name:'Regular Fit Tee '+id,color:'Navy',originalPrice:full,price,...o});
 // A ₱599 tee at 70% off, ₱1,999 and ₱5,995 tees at 20% off, and a linen shirt.
 const rows=[tee('cheap',599,180),tee('basic',999,800),tee('mid',1999,1599),tee('good',5995,4796),tee('linen',2990,2392,{name:'Regular Fit Linen Shirt'}),tee('mid2',1999,1599)];
 const r=C.picks(rows,p,now),ids=r.items.map(x=>x.item.id);
 assert.ok(!ids.includes('cheap'),'the deepest markdown on the cheapest tee stays off the shelf');assert.equal(r.cheap,2);
 // The dearest tee and the linen shirt lead (a named fabric is worth a step up in full price).
 assert.deepEqual(ids.slice(0,2).sort(),['good','linen']);assert.equal(r.items.find(x=>x.item.id==='good').quality,1);
 const linen=r.items.find(x=>x.item.id==='linen');assert.equal(linen.fabric,'Linen');assert.ok(ids.indexOf('linen')<ids.indexOf('mid'));
 // A deal he liked stays whatever its price; fewer than five of a kind are not ranked.
 assert.ok(C.picks(rows,C.cleanPrefs({...p,feedback:[{id:'cheap',name:'x',vote:'like',reason:'other',features:{}}]}),now).items.some(x=>x.item.id==='cheap'));
 const few=C.picks(rows.slice(0,3),p,now);assert.equal(few.cheap,0);assert.ok(few.items.some(x=>x.item.id==='cheap' && x.quality===null));
});
test('a line that skips his size: hidden with nothing near it, browse only beside it, a pick only when his size is in stock',()=>{
 const p=C.cleanPrefs({waistSize:31,shoeSize:8.5,taste:{colors:['Navy'],patterns:['Plain'],fits:['Regular']}});
 const pants={...item,name:'Regular Fit Navy Plain Chinos',color:'Navy',category:'Trousers',sizeRun:['28','30','32','34','36']};
 const shoe={...item,brand:'Nike',name:'Plain Sneaker',color:'Navy',category:'Footwear',sizeSystem:'US men',sizeRun:['7','8','9','10'],url:'https://www.nike.com/ph/t/x/AB1234-001'};
 const half={...shoe,sizeRun:['8','8.5','9']},odd={...pants,sizeRun:['30','31','32']};
 const shown=i=>C.matchItems({items:[i]},p,{},now).length===1,pick=i=>C.picks([i],p,now).items.length===1;
 for(const [i,sizes,seen,picked] of [[pants,['28','36'],false,false],[pants,['30','32'],true,false],[pants,['32'],true,false],[odd,['31','32'],true,true],[odd,['30','32'],false,false],
   [shoe,['7','10'],false,false],[shoe,['8','9'],true,false],[half,['8.5','9'],true,true],[half,['8','9'],false,false],[{...pants,sizeRun:undefined},null,true,false]]){
  const x={...i,availableSizes:sizes};assert.equal(shown(x),seen,'shown '+i.category+' '+sizes);assert.equal(pick(x),picked,'picked '+i.category+' '+sizes);}
 const far={...pants,availableSizes:['28','36']};assert.equal(C.stockConfidence(far,p,now).label,'No size near yours was listed at the stock check');
 assert.equal(C.picks([{...pants,availableSizes:['30','32']}],p,now).unconfirmed,1,'counted, so the shelf can say so');
});
test('UK and unlabelled shoes are never converted, only ruled out when nothing left could be his in either system',()=>{
 const p=C.cleanPrefs({shoeSize:8.5}),shoe={...item,brand:'Puma',category:'Footwear',sizeSystem:'Unverified',sizeRun:['7 UK','8 UK','11 UK']};
 const at=(...sizes)=>C.sizeMatch({...shoe,availableSizes:sizes},p);
 // The Puma pair he saved was left in 11 UK only on 23 Dec 2026.
 assert.equal(at('11 UK'),'unavailable');assert.equal(at('5 UK','5.5','10 UK'),'unavailable');assert.equal(at('9 UK'),'unavailable');
 for(const near of ['7 UK','7.5 UK','8 UK','8.5 UK','7','9'])assert.equal(at('5 UK',near),'unknown',near);
 assert.equal(at('10','11','12'),'unavailable');
 for(const other of ['41','42 EU','W 10','One size'])assert.equal(at(other),'unknown',other);
 assert.equal(C.sizeMatch({...shoe,availableSizes:null},p),'unknown');
});
test('a deal reads at his size’s price and opens his size; history that followed another size is dropped',()=>{
 const deal={...item,brand:'Giordano',url:'https://giordano.ph/products/linen?variant=11',price:700,originalPrice:1500,priceFrom:true,priorLow:650,priorHigh:900,previousPrice:800,availableSizes:['S','M'],sizeVariants:{S:'11',M:'12'},sizePrices:{S:{price:700,originalPrice:1500},M:{price:1100,originalPrice:1500}}};
 const p=C.cleanPrefs({clothingSize:'M'}),[mine]=C.matchItems({items:[deal]},p,{},now);
 assert.equal(mine.price,1100);assert.equal(mine.priceFrom,undefined);assert.equal(mine.url,'https://giordano.ph/products/linen?variant=12');assert.equal(mine.priorLow,undefined);assert.equal(mine.previousPrice,undefined);
 assert.equal(deal.price,700,'the feed itself is left alone');assert.deepEqual(C.forSize(mine,p),mine,'twice is the same as once');
 // A price limit now works on it: ₱1,000 leaves his Medium out, ₱1,200 keeps it.
 assert.equal(C.matchItems({items:[deal]},p,{maxPrice:1000},now).length,0);assert.equal(C.matchItems({items:[deal]},p,{maxPrice:1200},now).length,1);
 const small=C.forSize(deal,C.cleanPrefs({clothingSize:'S'}));assert.equal(small.price,700);assert.equal(small.priorLow,650,'same price, so its history stands');
 const none=C.forSize(deal,C.cleanPrefs({clothingSize:'XL'}));assert.equal(none.price,700);assert.equal(none.priceFrom,true);
 // A size at full price is not a deal, whatever another size costs.
 assert.equal(C.matchItems({items:[{...deal,sizePrices:{...deal.sizePrices,M:{price:1500}}}]},p,{},now).length,0);
 // Waists, shoes and a maker's own size find their label too; a bad link part is ignored.
 const pants={...deal,category:'Trousers',availableSizes:['30','31'],sizeVariants:{30:'30',31:'31'},sizePrices:undefined};assert.match(C.forSize(pants,C.cleanPrefs({waistSize:31})).url,/variant=31$/);
 const shoe={...deal,category:'Footwear',sizeSystem:'US men',availableSizes:['8','8.5'],sizeVariants:{8:'80','8.5':'85'},sizePrices:undefined};assert.match(C.forSize(shoe,p).url,/variant=85$/);
 assert.match(C.forSize(shoe,C.cleanPrefs({brandSizes:{Giordano:{shoeSize:8}}})).url,/variant=80$/);
 assert.equal(C.forSize({...shoe,sizeVariants:{'8.5':'85&x=1'}},p).url,deal.url);
});
test('an open shopping need lifts its match into the picks, even a plain or cheap one; a fulfilled need does not',()=>{
 const mk=(id,name,full)=>({...item,id,name:'Regular Fit Navy Plain '+name,color:'Navy',price:full/2,originalPrice:full,url:'https://www2.hm.com/en_ph/'+id+'.html'});
 const rows=[mk('p1','Polo',900),...[2000,2500,3000,3500,4000].map((v,k)=>mk('s'+k,'Shirt',v))],need={id:'n1',text:'Work polo',category:'Tops',garment:'Polo'};
 const base={taste:{colors:['Navy'],patterns:['Plain'],fits:['Regular']},wardrobe:{polo:5}},at=needs=>C.picks(rows,C.cleanPrefs({...base,needs}),now);
 assert.ok(!at([]).items.some(r=>r.item.id==='p1'),'the cheapest of its kind, and he owns five');
 assert.ok(!at([{...need,garment:''}]).items.some(r=>r.need || r.item.id==='p1'),'a note under Tops alone matches nothing in particular');
 const hit=at([need]).items.find(r=>r.item.id==='p1');assert.equal(hit.need,'Work polo');
 assert.ok(!at([{...need,fulfillment:{purchaseId:'',at:'2026-10-01T00:00:00.000Z'}}]).items.some(r=>r.item.id==='p1'));
});
test('Picked for you: the stated fabric moves a piece up or down, but never a jacket or gym wear down',()=>{
 const p=C.cleanPrefs({taste:{colors:['Navy'],patterns:['Plain'],fits:['Regular']}}),tee=(id,o)=>({...item,id,brand:id,name:'Regular Fit Tee',color:'Navy',originalPrice:2000,price:1500,...o});
 const score=o=>C.picks([tee('one',o)],p,now).items[0].score,plain=score({});
 assert.equal(score({fabric:{Cotton:100}})-plain,8);assert.equal(score({fabric:{Cotton:60,Polyester:40}})-plain,0);assert.equal(score({fabric:{Polyester:100}})-plain,-12);assert.equal(score({fabric:{Linen:100}})-plain,12);
 // The figures win over the name: "Linen" that is all polyester gets no credit.
 assert.equal(score({name:'Regular Fit Linen Tee'})-plain,8);assert.equal(score({name:'Regular Fit Linen Tee',fabric:{Polyester:100}})-plain,-12);
 const shell={name:'Regular Fit Shell Jacket',category:'Outerwear'},gym={name:'Regular Fit Training Tee'},dry={name:'Regular Fit Quick-Dry Tee'};
 for(const o of [shell,gym,dry])assert.equal(score({...o,fabric:{Nylon:100}}),score(o));
 const r=C.picks([tee('a',{fabric:{Polyester:100}}),tee('b',{fabric:{Cotton:95,Spandex:5}}),tee('c')],p,now,8,{piece:3}).items;
 assert.deepEqual(r.map(x=>x.item.id),['b','c','a']);assert.equal(r[0].fabric,'95% cotton, 5% spandex');assert.equal(r[0].fabricStated,true);assert.equal(r[1].fabricStated,false);
});
test('a need for cotton or linen, and a search, read the stated fabric; a saved deal keeps it',()=>{
 const need={category:'Tops',garment:'',use:'',material:'Linen',budget:null},shirt={...item,name:'Mill Brook Shirt',category:'Tops',fabric:{Linen:55,Cotton:45}};
 assert.deepEqual(C.needMatch(shirt,need),{matches:true,reasons:['55% linen, stated by the store']});assert.equal(C.needMatch({...shirt,name:'Linen-Look Shirt',fabric:{Polyester:100}},need).matches,false);
 assert.deepEqual(C.needMatch({...shirt,name:'Linen Shirt',fabric:undefined},need).reasons,['Linen named in listing']);
 assert.equal(C.searchMatch(shirt,'linen shirt'),true);assert.equal(C.searchMatch(shirt,'cotton'),false);assert.equal(C.searchMatch(shirt,'polyester'),false);
 assert.deepEqual(C.snapshot(shirt,'').fabric,{Linen:55,Cotton:45});assert.equal(C.snapshot({...shirt,fabric:{Cotton:20}},'').fabric,undefined);
});
