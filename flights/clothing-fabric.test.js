import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseFabric} from './clothing-fabric.js';
import {parseShopify,priceHistory,SOURCES} from './clothing.js';
// Wordings read from the stores' own pages on 23 Dec 2026.
test('each store’s way of writing a composition is read',()=>{
  const cases=[
    ['<p>Fabric: Knit (Single Jersey)</p><p>Material Composition: 65% Polyester 35% Cotton</p><p>Waist Height: Mid Waist</p>',{Polyester:65,Cotton:35}],
    ['<li>GIORDANO Polo (01015242)</li><li>97% Cotton 3% Lycra</li><li>Flat Knit Collar</li>',{Cotton:97,Spandex:3}],
    ['<p>This Mill Brook linen shirt is made from 100% pure linen. It features a fitted cut.</p>',{Linen:100}],
    ['With supersoft 100% cotton jersey and a relaxed fit, this tee is the essential.',{Cotton:100}],
    ['Men’s T-shirt made from plush 100% organically grown cotton farmed using methods',{Cotton:100}],
    ['<li>Fabric Description: Knit</li><li>Fabric Composition: 100% Cotton</li><li>Center Back Length: 26.5″</li>',{Cotton:100}],
    ['Material Content: Shell 1 : 100% Recycled Nylon, Shell 2 (mesh) : 100% Polyester | Lining : 100% Recycled Polyester',{Nylon:100}],
    ['Material/Content: 75% Cotton / 22% Polyester / 2% Other fibers / 1% Elastane | Half cushioned',{Cotton:75,Polyester:22,Other:2,Spandex:1}],
    ['Material Composition: 50% Rayon 26% Polyester 21% Nylon 3% Spandex',{Viscose:50,Polyester:26,Nylon:21,Spandex:3}],
    ['Material Composition: 55% Linen&nbsp;45% Cotton',{Linen:55,Cotton:45}]
  ];
  for(const [html,want] of cases)assert.deepEqual(parseFabric(html),want,html);
});
test('nothing is claimed from a part of the garment, a shoe’s foam, a mug or figures that do not add up',()=>{
  for(const html of ['','Cotton blend for comfort','Lining: 100% polyester','Finished with a 100% polyester lining for warmth','Trims in 100% cotton',
    'this foam contains at least 20% natural and 5% recycled materials','Linings and socklinings made with 100% recycled textile (RPET)','Crafted with 100% vegan materials','Quick dry 80% Softener',
    'Material Composition: 100% Polypropylene (PP)','Material Composition: 90% Plastic 10% Metal','64% Modal 3 4% Polyester 2% Elastane','Made with 60% cotton','reduced by 30-50%, with a density',
    'Solid colors: 100% Cotton. Heather: 60% Cotton, 40% Polyester',null,undefined])assert.equal(parseFabric(html),null,String(html));
  assert.deepEqual(parseFabric('Shell in 100% nylon. Lining: 100% polyester'),{Nylon:100},'the garment, not its lining');
  assert.deepEqual(parseFabric('<style>td{width:100%}</style><p>100% Cotton</p>'),{Cotton:100});
});
test('the scan keeps a garment’s fabric and never a shoe’s',()=>{
  const src=SOURCES.find(s=>s.id==='memo'),v=[{id:1,option1:'M',price:'700',compare_at_price:'1000',available:true}];
  const read=(title,product_type,body_html)=>parseShopify(src,[{id:9,title,handle:'x',vendor:'Memo',product_type,tags:[],options:[{name:'Size'}],images:[],body_html,variants:v}],'2026-12-23T00:20:00.000Z')[0];
  assert.deepEqual(read('Flat Knit T-Shirt',"Men's Basic Tee",'Material Composition: 100% Polyester').fabric,{Polyester:100});
  assert.equal(read('Flat Knit T-Shirt',"Men's Basic Tee",'Soft and light').fabric,undefined);
  const shoe=parseShopify(src,[{id:8,title:"Men's Loafer Shoes",handle:'s',vendor:'Memo',product_type:"Men's Shoes",tags:[],options:[{name:'US Size'}],images:[],body_html:'Upper: 100% leather',variants:[{...v[0],option1:'9'}]}],'2026-12-23T00:20:00.000Z')[0];
  assert.equal(shoe.category,'Footwear');assert.equal(shoe.fabric,undefined);
});
test('a lining under its own heading, a cotton feel and one answer per colour are not the garment’s fabric',()=>{
  assert.equal(parseFabric('<p>A smart jacket.</p><p>Lining</p><p>100% polyester</p>'),null);assert.equal(parseFabric('<h4>Lining:</h4><p>100% polyester</p>'),null);
  assert.deepEqual(parseFabric('<p>100% cotton feel. Fabric: 100% polyester</p>'),{Polyester:100});assert.equal(parseFabric('With a 100% cotton look'),null);
  assert.equal(parseFabric('Black: 100% cotton. Blue: 100% polyester'),null);assert.equal(parseFabric('Material Composition: Black 100% cotton, Blue 100% polyester'),null);
  assert.deepEqual(parseFabric('Made from 100% cotton. ¶ Fabric Composition: 100% Cotton'),{Cotton:100},'the same answer twice is one answer');
  assert.deepEqual(parseFabric('<li>Ribbed Collar</li><li>100% Cotton</li><li>Chest Pocket</li>'),{Cotton:100},'a bullet about the collar is not a heading');
});
test('one sale price from two regular prices keeps each size’s own regular price; the history of a mixed-price day claims nothing',()=>{
  const src=SOURCES.find(s=>s.id==='memo'),read=v=>parseShopify(src,[{id:9,title:'Regular Fit Polo',handle:'x',vendor:'Memo',product_type:"Men's Polo",tags:[],options:[{name:'Size'}],images:[],body_html:'',variants:v.map(([s,price,was],k)=>({id:k+1,option1:s,price:String(price),compare_at_price:String(was),available:true}))}],'2026-12-23T00:20:00.000Z')[0];
  const even=read([['S',700,1500],['M',700,800]]);assert.deepEqual(even.sizePrices,{S:{price:700,originalPrice:1500},M:{price:700,originalPrice:800}});assert.equal(even.priceFrom,undefined);
  assert.equal(read([['S',700,1500],['M',700,1500]]).sizePrices,undefined);
  const day=n=>'2026-12-'+n+'T00:20:00.000Z',mixed=priceHistory([read([['S',700,1500],['M',1100,1500]])],{},day(21)),level=priceHistory([read([['S',800,1500],['M',800,1500]])],mixed.history,day(22)).items[0];
  assert.equal(Object.values(mixed.history)[0][0].varied,true);assert.equal(level.priorLow,undefined);assert.equal(level.previousPrice,undefined);assert.equal(level.firstSeen,day(21));
  const plain=priceHistory([read([['S',900,1500]])],{},day(21));assert.equal(priceHistory([read([['S',800,1500]])],plain.history,day(22)).items[0].priorLow,900);
});
