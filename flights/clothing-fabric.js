// What a garment is made of, from the store's own description: "Material
// Composition: 65% Polyester 35% Cotton" gives {Polyester:65,Cotton:35}. No AI
// and no extra page: the catalogue the scan already reads carries it. A name
// like "Linen Shirt" says nothing about how much linen; only percentages count.
// Null unless one group of named fibres adds up to 100, so a sole that is "20%
// natural" or a lining on its own never reads as the garment.
const FIBRES=[
  ['Cotton','cotton'],['Linen','linen|flax'],['Hemp','hemp'],['Ramie','ramie'],
  ['Viscose','viscose|rayon|bamboo'],['Lyocell','lyocell|tencel'],['Modal','modal'],['Cupro','cupro'],['Acetate','acetate|triacetate'],
  ['Wool','wool|merino'],['Cashmere','cashmere'],['Silk','silk'],['Leather','leather|suede'],
  ['Polyester','polyester|poly'],['Nylon','nylon|polyamide'],['Acrylic','acrylic'],['Polyurethane','polyurethane|pu'],
  ['Spandex','spandex|elastane|lycra|elastodiene|elasterell|elastic'],['Other','other(?: fib(?:er|re)s?)?|metallic(?: fib(?:er|re)s?)?']
];
// Up to three plain words may stand between the figure and the fibre: "100%
// organically grown cotton", "100% recycled nylon", "95% BCI combed cotton".
const PART=new RegExp('(\\d{1,3}(?:\\.\\d+)?)\\s*%\\s*((?:[a-z™®\'’-]+\\s+){0,3}?)('+FIBRES.map(f=>f[1]).join('|')+')\\b','gi');
const LABEL=/\b(?:material|fabric)?\s*(?:composition|content)\s*:/i;
// A part of the garment rather than the garment.
const PARTIAL=/\b(?:lining|lined|pockets?|pocketing|trims?|ribs?|ribbing|rib|cuffs?|collar|insulation|filling|fill|padding|threads?|embroidery|mesh|panels?|insole|outsole|midsole|overlays?|contrast|shell [2-9])\b[^.¶]{0,24}$/i;
const PARTIAL_AFTER=/^\s*(?:[a-z]+\s+)?(?:lining|pocketing|pockets?|trims?|ribbing|insulation|filling|fill|padding|threads?|overlays?|insoles?)\b/i;
// A heading on its own line above the figure: "Lining", then "100% polyester".
// Only words that are never a garment's own bullet ("Ribbed collar" is one).
const PARTIAL_HEADING=/¶\s*(?:inner\s+)?(?:lining|pocketing|insulation|filling|padding|trims?)\s*:?\s*¶\s*$/i;
// "100% cotton feel" describes a touch, not the cloth.
const FEEL=/^[\s-]*(?:hand[- ]?)?(?:feel|look|like|touch|inspired)\b/i;
// "Heather: 60% cotton" beside "Solid: 100% cotton": which one this colour is, the page does not say.
const BY_COLOUR=/\b(?:heather(?:ed)?|melange|solid(?: colou?rs?)?|other colou?rs?|all other)\b[^.¶]{0,12}$/i;
export function plainText(html){
  return String(html || '').replace(/<(style|script|table)\b[\s\S]*?<\/\1>/gi,' ¶ ').replace(/<(?:br|\/p|\/li|\/div|\/tr|\/h\d)\b[^>]*>/gi,' ¶ ').replace(/<[^>]+>/g,' ')
    .replace(/&nbsp;|&#160;/gi,' ').replace(/&amp;/gi,'&').replace(/&#37;|&percnt;/gi,'%').replace(/[\s\u00a0]+/g,' ').slice(0,20000);
}
function groups(text){
  const out=[];let now=null;
  for(const m of text.matchAll(PART)){
    const pct=Number(m[1]),name=FIBRES.find(f=>new RegExp('^(?:'+f[1]+')$','i').test(m[3]))[0],gap=now?text.slice(now.end,m.index):'';
    // Parts of one group sit side by side: "60% Cotton / 40% Polyester", "and".
    if(now && now.sum<100 && now.sum+pct<=101 && gap.length<=30 && !/[.:]\s/.test(gap) && !/¶.*¶/.test(gap)){now.parts[name]=(now.parts[name] || 0)+pct;now.sum+=pct;now.end=m.index+m[0].length;}
    else{now={parts:{[name]:pct},sum:pct,before:(m.index<=60?'¶ ':'')+text.slice(Math.max(0,m.index-60),m.index),end:m.index+m[0].length};out.push(now);}
  }
  return out.filter(g=>g.sum>=99 && g.sum<=101).map(g=>({...g,after:text.slice(g.end,g.end+40)}));
}
export function parseFabric(html){
  const text=plainText(html),label=LABEL.exec(text),all=groups(text);
  if(!all.length)return null;
  // The store's own composition line comes first; otherwise the first group in the prose.
  const after=label?groups(text.slice(label.index,label.index+260)):[],pool=(after.length?after:all).filter(g=>!PARTIAL.test(g.before) && !PARTIAL_HEADING.test(g.before) && !PARTIAL_AFTER.test(g.after) && !FEEL.test(g.after));
  if(!pool.length || pool.length>1 && pool.some(g=>BY_COLOUR.test(g.before)))return null;
  // Two different answers ("Black: 100% cotton. Blue: 100% polyester") are none.
  const same=JSON.stringify(Object.entries(pool[0].parts).sort());
  return pool.every(g=>JSON.stringify(Object.entries(g.parts).sort())===same)?pool[0].parts:null;
}
