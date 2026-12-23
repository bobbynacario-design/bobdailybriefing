import {test} from 'node:test';import assert from 'node:assert/strict';import './shopping-taste.js';import './shopping-style.js';import './shopping-core.js';
const T=globalThis.ShoppingTaste,C=globalThis.ShoppingCore,now=Date.parse('2026-10-17T08:00:00Z');
const base={id:'polo',brand:'H&M',name:'Regular Fit Cotton Polo Shirt',color:'Navy',category:'Tops',price:790,originalPrice:990,url:'https://www2.hm.com/en_ph/productpage.123.html',checkedAt:'2026-10-17T07:00:00Z',availableSizes:null,sizeSystem:'Unverified'};
test('cold start stays honest; only named traits support taste claims',()=>{
 const p=C.cleanPrefs();assert.match(T.assess(base,p).reasons.join(' '),/No personal style match/);assert.equal(T.features(base).patterns.length,0);
 const wanted=C.cleanPrefs({taste:{fits:['Regular'],colors:['Navy'],patterns:['Plain'],materials:['Cotton']}}),a=T.assess(base,wanted);assert.equal(a.label,'Matches stated preferences');assert.match(a.reasons.join(' '),/Regular/);assert.match(a.reasons.join(' '),/Navy/);assert.doesNotMatch(a.reasons.join(' '),/Plain|comfortable|breathable/);assert.match(a.cautions.join(' '),/not stated/);
 const noDetails=T.assess({...base,name:'Brand collection',color:''},wanted);assert.equal(noDetails.label,'Brand match only');assert.equal(noDetails.score,0);
});
test('taste reorders deals of similar depth but cannot bury a much deeper markdown; budgets and stock remain hard gates',()=>{
 const p=C.cleanPrefs({taste:{fits:['Regular'],colors:['Navy'],budgets:{Tops:1000}}}),other={...base,id:'other',name:'Slim Fit Printed Polo',color:'Red'};
 // 20% off in your taste (20 + 20) beats 25% off against it (25 - 20).
 assert.deepEqual(C.matchItems({items:[{...other,price:742},base]},p,{},now).map(i=>i.id),['polo','other']);assert.match(T.assess(other,p).cautions.join(' '),/differs/);
 // 90% off against your taste (90 - 20) still leads 20% off in it (40).
 assert.deepEqual(C.matchItems({items:[base,{...other,price:500,originalPrice:5000}]},p,{},now).map(i=>i.id),['other','polo']);
 // Your size listed is worth 15 points: at the same discount it leads an unchecked size.
 assert.deepEqual(C.matchItems({items:[base,{...base,id:'sized',availableSizes:['M'],sizeSystem:'Labelled clothing'}]},C.cleanPrefs(),{},now).map(i=>i.id),['sized','polo']);
 assert.equal(C.matchItems({items:[{...base,price:1200,originalPrice:2000},{...base,id:'from',priceFrom:true},{...base,id:'wrong',availableSizes:['XL'],sizeSystem:'Labelled clothing'}]},p,{},now).length,0);
});
test('two relevant examples support cautious shared-trait explanations; price passes teach no style dislike',()=>{
 const f=n=>T.feedbackFor({...base,id:'like'+n},'like','color','2026-10-17T07:00:00Z');
 const p=C.cleanPrefs({feedback:[f(1)]});assert.doesNotMatch(T.assess(base,p).reasons.join(' '),/Shares/);
 p.feedback.push(f(2));const a=T.assess(base,p);assert.match(a.reasons.join(' '),/Shares Navy with 2 items/);assert.equal(a.label,'Similar to your feedback');
 const price=C.cleanPrefs({feedback:[1,2].map(n=>T.feedbackFor({...base,id:'pass'+n},'pass','price'))});assert.equal(T.assess(base,price).score,0);
 const colors=C.cleanPrefs({feedback:[1,2].map(n=>T.feedbackFor({...base,id:'pass'+n},'pass','color'))});assert.ok(T.assess(base,colors).score<0);assert.match(T.assess(base,colors).cautions.join(' '),/Navy/);
});
test('My style beats a saved deal; generic passes affect only the rated item',()=>{
 const liked={...base,id:'liked'},saved={...base,id:'saved'},passed={...base,id:'passed'};
 const p=C.cleanPrefs({saved:['saved'],feedback:[T.feedbackFor(liked,'like'),T.feedbackFor(passed,'pass')]});assert.deepEqual(C.matchItems({items:[passed,saved,liked]},p,{},now).map(i=>i.id),['liked','saved','passed']);
 assert.equal(T.assess(base,p).score,0);assert.match(T.assess(passed,p).reasons[0],/Not for me/);
});
test('profile cleaning bounds feedback and preserves taste through other edits',()=>{
 const raw={brands:['H&M'],saved:['polo'],needs:[{id:'work',text:'Work tops',category:'Tops'}],taste:{fits:['Regular','invented'],budgets:{Tops:'1000',Footwear:-1}},feedback:[T.feedbackFor(base,'like'),{...T.feedbackFor(base,'pass'),features:{colors:['Navy','made-up']}},...Array.from({length:110},(_,i)=>T.feedbackFor({...base,id:'item-'+i},'like'))]};
 const p=C.cleanPrefs(raw);assert.deepEqual(p.taste.fits,['Regular']);assert.equal(p.taste.budgets.Tops,1000);assert.equal(p.taste.budgets.Footwear,null);assert.equal(p.feedback.length,100);p.shoeSize=9;const q=C.cleanPrefs(p);assert.deepEqual(q.taste,p.taste);assert.deepEqual(q.feedback,p.feedback);assert.deepEqual(q.saved,['polo']);assert.equal(q.needs.length,1);
});
test('ticking every option in a group is no preference, and only the main colour counts',()=>{
 const every=C.cleanPrefs({taste:{occasions:T.OPTIONS.occasions.slice(),colors:T.OPTIONS.colors.slice()}});
 const tee={...base,id:'tee',name:'Oversized Cotton T-Shirt',color:'Cream'};
 assert.equal(T.assess(tee,every).score,0);assert.equal(T.assess(tee,every).label,'Brand match only');
 // Nike colourway as listed on 17 Oct: the trim colours no longer match a palette.
 assert.deepEqual(T.features({...base,color:'Photon Dust/Volt/White/Black'}).colors,[]);
 assert.deepEqual(T.features({...base,color:'White/Midnight Navy/Light Smoke Grey'}).colors,['White']);
 assert.deepEqual(T.features({...base,color:'Dark khaki green'}).colors,['Green']);
 assert.deepEqual(T.features({...base,name:'Bayaband Clog In Black White',color:''}).colors,['Black']);
});
test('retailer shade names read as the colour a person would call them',()=>{
 // Colour fields from the 1 Dec feed that read as "not stated" before.
 const c=color=>T.features({...base,color}).colors;
 assert.deepEqual(c('Khaki'),['Beige']);assert.deepEqual(c('Stone / Black'),['Beige']);assert.deepEqual(c('Warm Sandstone / Core Black / Lucid Lemon'),['Beige']);
 assert.deepEqual(c('Charcoal'),['Grey']);assert.deepEqual(c('11 Dark Heather Grey'),['Grey']);assert.deepEqual(c('Iron'),['Grey']);
 assert.deepEqual(c('Ivory'),['Cream']);assert.deepEqual(c('Bone'),['Cream']);assert.deepEqual(c('Off White'),['Cream']);
 assert.deepEqual(c('72 Dk Indigo'),['Blue']);assert.deepEqual(c("Levi's American Legend 7 Dress Blues"),['Navy']);assert.deepEqual(c('Mulberry'),['Burgundy']);
 assert.deepEqual(c('Dark khaki green'),['Green']);assert.deepEqual(c('Navy Blue'),['Navy']);assert.deepEqual(c('White/Midnight Navy'),['White']);
 assert.deepEqual(T.features({...base,name:"Men's Bear Head Down Jacket (Guacamole)",color:''}).colors,['Green']);
 // Off-palette shades now differ from the palette instead of being unknown.
 assert.deepEqual(c('Turquoise/marine life'),['Teal']);
 const p=C.cleanPrefs({taste:{colors:['Navy','White']}});assert.match(T.compare({...base,color:'Turquoise/marine life'},p).conflicts[0].text,/Teal differs from your colour/);
 // Cream stays inside a white/beige palette.
 assert.match(T.assess({...base,color:'Ivory'},C.cleanPrefs({taste:{colors:['White']}})).reasons.join(' '),/within your white\/beige palette/);
 // Codes and invented names stay unknown rather than guessed.
 assert.deepEqual(c('M4W6'),[]);assert.deepEqual(c('Canoe'),[]);assert.deepEqual(c('Photon Dust/Volt/White/Black'),[]);
});
test('the photo check fills what the listing leaves out, and the listing wins where it speaks',()=>{
 const photo={color:'Navy',pattern:'Plain',fit:'Relaxed',look:'Classic',flags:['Big logo','Invented']};
 const silent={...base,id:'silent',name:'Cotton Shirt',color:'Canoe',photo},f=T.features(silent);
 assert.deepEqual([f.colors,f.patterns,f.fits,f.look,f.flags],[['Navy'],['Plain'],['Relaxed'],'Classic',['Big logo']]);assert.deepEqual(f.from,{colors:'photo',patterns:'photo',fits:'photo',looks:'photo'});
 // Named in the listing: Regular fit and Navy stay, the photo adds design only.
 const named=T.features({...base,photo:{...photo,color:'Black',fit:'Oversized'}});assert.deepEqual([named.colors,named.fits,named.patterns],[['Navy'],['Regular'],['Plain']]);assert.deepEqual(named.from,{patterns:'photo',looks:'photo'});
 // Footwear never takes a cut, and an invented value drops the whole tag.
 assert.deepEqual(T.features({...silent,category:'Footwear'}).fits,[]);assert.equal(T.features({...silent,photo:{...photo,look:'Goth'}}).look,undefined);
 const p=C.cleanPrefs({taste:{fits:['Regular'],colors:['Navy'],patterns:['Plain']}}),a=T.assess(silent,p);
 assert.match(a.reasons.join(' '),/Colour from the photo check: Navy/);assert.match(a.reasons.join(' '),/Design from the photo check: Plain/);
 assert.match(T.compare(silent,p).conflicts[0].text,/^The photo looks relaxed, which differs from your fit choices\.$/);
 // A patterned photo counts against a plain-only taste.
 assert.match(T.compare({...silent,photo:{...photo,pattern:'Patterned'}},p).conflicts.map(x=>x.text).join(' '),/photo looks patterned/);
});
test('age only suggests looks and details; matching uses the saved looks and leave-out ticks',()=>{
 assert.deepEqual(T.ageSuggestion(45),{age:45,looks:['Classic','Smart','Sporty'],avoid:['Cartoon or character','Slogan or text','Distressed','Cropped']});
 assert.deepEqual(T.ageSuggestion('26'),{age:26,looks:[],avoid:[]});assert.equal(T.ageSuggestion(''),null);assert.equal(T.ageSuggestion(12),null);assert.equal(T.ageSuggestion(40.5),null);
 const p=C.cleanPrefs({taste:{age:'45',looks:['Classic','Smart','Sporty'],avoid:['Slogan or text','Made up'],colors:['Navy']}});
 assert.equal(p.taste.age,45);assert.deepEqual(p.taste.avoid,['Slogan or text']);assert.deepEqual(C.cleanPrefs(p).taste,p.taste);
 const tee={...base,id:'tee',name:'Tee',color:'',photo:{color:'Navy',pattern:'Printed / graphic',fit:'Regular',look:'Streetwear',flags:['Slogan or text']}};
 const texts=T.compare(tee,p).conflicts.map(c=>c.text);
 assert.ok(texts.includes('The photo looks streetwear, which differs from your look choices.'));assert.ok(texts.includes('The photo shows slogan or text, which you leave out.'));
 assert.equal(globalThis.ShoppingStyle.verdict(tee,p,now).kind,'check');
 const classic={...tee,photo:{...tee.photo,look:'Classic',flags:[]}};assert.equal(T.compare(classic,p).conflicts.length,0);assert.match(T.assess(classic,p).reasons.join(' '),/Look from the photo check: Classic/);
 // No photo check: looks and details are unknown, never a conflict.
 assert.equal(T.compare({...tee,photo:undefined,color:'Navy'},p).conflicts.length,0);
 // Age alone changes nothing.
 assert.equal(T.compare(tee,C.cleanPrefs({taste:{age:60}})).conflicts.length,0);
});
test('the store’s fabric figures settle a material; a name counts only without them; bad figures count for nothing',()=>{
 const p=C.cleanPrefs({taste:{materials:['Cotton','Linen']}}),poly={...base,name:'Linen-Look Cotton Feel Shirt',fabric:{Polyester:96,Spandex:4}},blend={...base,name:'Polo Shirt',fabric:{Cotton:65,Polyester:35}};
 assert.deepEqual(T.features(poly).materials,[]);assert.deepEqual(T.features(blend).materials,['Cotton']);assert.deepEqual(T.features({...base,name:'Shirt',fabric:{Cotton:49,Polyester:51}}).materials,[]);
 assert.deepEqual(T.features({...base,name:'Quick-Dry Tee',fabric:{Polyester:100}}).materials,['Quick-dry']);
 assert.match(T.assess(blend,p).reasons.join(' '),/Fabric stated by the store: 65% cotton, 35% polyester\./);
 const off=T.assess(poly,p);assert.match(off.cautions.join(' '),/The store states 96% polyester, 4% spandex, outside your material choices/);assert.doesNotMatch(off.cautions.join(' '),/not stated/);assert.equal(T.compare(poly,p).conflicts.length,0);
 assert.deepEqual(T.fabricOf({fabric:{Linen:55,Viscose:45}}).parts.map(x=>x.fibre),['Linen','Viscose']);assert.equal(T.fabricOf({fabric:{Wool:60,Polyester:40}}).natural,60);
 for(const fabric of [null,[],'cotton',{},{Cotton:60},{Cotton:'100'},{'<b>':100},{Cotton:130,Nylon:-30}]){assert.equal(T.fabricOf({fabric}),null);assert.deepEqual(T.features({...base,fabric}).materials,['Cotton']);}
});
test('Columbia’s Everblue is a teal, not one of his blues',()=>{
 const pants={...base,brand:'Columbia',name:'High Cascades Softshell Pants',category:'Trousers',color:'Everblue'},p=C.cleanPrefs({taste:{colors:['Navy','Blue']}});
 assert.deepEqual(T.features(pants).colors,['Teal']);assert.equal(T.compare(pants,p).conflicts[0].dimension,'colors');
});
