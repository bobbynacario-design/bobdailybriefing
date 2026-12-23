(function(root){
  'use strict';
  var OPTIONS={fits:['Slim','Regular','Relaxed','Oversized','Boxy'],colors:['Black','White','Grey','Navy','Blue','Beige','Cream','Brown','Green','Red','Burgundy'],patterns:['Plain','Striped','Printed / graphic'],looks:['Classic','Smart','Sporty','Streetwear'],materials:['Cotton','Linen','Quick-dry'],occasions:['Work','Casual','Active']};
  // Your age only suggests choices: it ticks the looks and the details that
  // plain menswear advice usually drops at that age, and Bob changes any
  // before saving. Matching uses only the saved ticks, never the age itself.
  var AGE_SUGGESTIONS=[
    {from:16,looks:[],avoid:[]},
    {from:30,looks:[],avoid:['Cartoon or character']},
    {from:40,looks:['Classic','Smart','Sporty'],avoid:['Cartoon or character','Slogan or text','Distressed','Cropped']},
    {from:50,looks:['Classic','Smart','Sporty'],avoid:['Cartoon or character','Slogan or text','Distressed','Cropped','Bright or neon','Big logo']}
  ];
  function cleanAge(v){var n=Number(v);return v!=null && String(v).trim()!=='' && Number.isInteger(n) && n>=16 && n<=99?n:null;}
  function ageSuggestion(age){age=cleanAge(age);if(age==null)return null;var s=AGE_SUGGESTIONS.filter(function(r){return age>=r.from;}).pop();return {age:age,looks:s.looks.slice(),avoid:s.avoid.slice()};}
  var CATEGORIES=['Tops','Trousers','Shorts','Footwear','Outerwear'],REASONS=['fit','color','design','price','material','occasion','other'];
  function clean(raw){raw=raw || {};var out={budgets:{}};Object.keys(OPTIONS).forEach(function(k){out[k]=OPTIONS[k].filter(function(v){return Array.isArray(raw[k]) && raw[k].includes(v);});});CATEGORIES.forEach(function(k){var n=Number((raw.budgets || {})[k]);out.budgets[k]=Number.isFinite(n) && n>0 && n<=100000?n:null;});out.age=cleanAge(raw.age);out.avoid=PHOTO.flags.filter(function(v){return Array.isArray(raw.avoid) && raw.avoid.includes(v);});return out;}
  // Retailer shade names, read as the colour a person would call them. On the
  // 1 Dec feed 195 of 480 deals had no readable colour, mostly these (Khaki,
  // Stone, Ivory, Charcoal, Indigo). The last six are outside the colour
  // choices on purpose: a teal shirt differs from a navy-and-white palette
  // rather than being "not stated".
  var SHADES=[
    ['Cream',/\b(ivory|ecru|bone|off[- ]?white|chalk|oatmeal)\b/i],
    ['Beige',/\b(khaki(?![- ]green)|stone|sandstone|sand|tan|camel|taupe|oat|biscuit|wheat|fawn|mushroom|natural)\b/i],
    ['Grey',/\b(charcoal|heather|ash|slate|silver|pewter|iron|graphite|smoke|steel|anthracite)\b/i],
    ['Navy',/\b(midnight|sapphire|dress blues)\b/i],
    ['Blue',/\b(indigo|denim|rinse|cobalt|royal|sky|azure|chambray)\b/i],
    ['Brown',/\b(chocolate|coffee|mocha|cognac|chestnut|espresso|tobacco|rust)\b/i],
    ['Burgundy',/\b(maroon|wine|mulberry|oxblood|bordeaux|plum)\b/i],
    ['Green',/\b(khaki[- ]green|olive|sage|army|forest|moss|mint|emerald|guacamole|pine)\b/i],
    ['Red',/\b(scarlet|crimson|cherry)\b/i],
    ['Purple',/\b(purple|lilac|lavender|violet)\b/i],
    ['Pink',/\b(pink|rose|blush|coral|fuchsia|magenta)\b/i],
    ['Orange',/\b(orange|tangerine|peach|apricot)\b/i],
    ['Yellow',/\b(yellow|lemon|mustard)\b/i],
    // Columbia's "Everblue" is a teal: the photo check and the stylist both said so.
    ['Teal',/\b(teal|turquoise|aqua|cyan|everblue)\b/i],
    ['Multi',/\b(multi|multicolou?r)\b/i]
  ];
  // Main colour only: the first part of a colourway ("White/Midnight Navy/...")
  // or, with no colour field, the first colour the name mentions. Matching any
  // colour named let a multi-colour shoe fit almost every palette.
  function mainColor(item){
    var source=item.color?String(item.color).split('/')[0]:String(item.name || ''),best=null,at=Infinity,len=0;
    // The earliest colour word wins; at the same place the longer one ("Off
    // White" over "White", "Khaki Green" over "Khaki").
    OPTIONS.colors.map(function(c){return [c,new RegExp('\\b'+(c==='Grey'?'(?:grey|gray)':c)+'\\b','i')];}).concat(SHADES).forEach(function(s){var m=s[1].exec(source);if(m && (m.index<at || m.index===at && m[0].length>len)){at=m.index;len=m[0].length;best=s[0];}});
    return best?[best]:[];
  }
  // The photo check's fixed values (flights/clothing-tags.js). A tag with any
  // other value is ignored as a whole.
  var PHOTO={colors:OPTIONS.colors.concat(['Purple','Pink','Orange','Yellow','Teal','Multi']),patterns:['Plain','Striped','Printed / graphic','Patterned'],fits:['Slim','Regular','Relaxed','Oversized','Boxy','Unclear'],looks:['Classic','Smart','Sporty','Streetwear'],flags:['Big logo','Slogan or text','Cartoon or character','Bright or neon','Distressed','Cropped']};
  function cleanPhoto(p){
    if(!p || !PHOTO.colors.includes(p.color) || !PHOTO.patterns.includes(p.pattern) || !PHOTO.fits.includes(p.fit) || !PHOTO.looks.includes(p.look))return null;
    return {color:p.color,pattern:p.pattern,fit:p.fit,look:p.look,flags:(Array.isArray(p.flags)?p.flags:[]).filter(function(f,i,all){return PHOTO.flags.includes(f) && all.indexOf(f)===i;})};
  }
  // What the garment is made of, as the store states it (item.fabric, percent
  // by fibre, from flights/clothing-fabric.js). natural is the share that is
  // plant, animal or cellulose fibre; the rest is polyester, nylon and the like.
  var NATURAL=['Cotton','Linen','Hemp','Ramie','Viscose','Lyocell','Modal','Cupro','Wool','Cashmere','Silk','Leather'],SYNTHETIC=['Polyester','Nylon','Acrylic','Acetate','Polyurethane','Spandex','Other'];
  function fabricOf(item){
    var raw=item && item.fabric;if(!raw || typeof raw!=='object' || Array.isArray(raw))return null;
    var parts=Object.keys(raw).map(function(k){return {fibre:k,pct:raw[k]};}),sum=parts.reduce(function(n,p){return n+p.pct;},0);
    if(!parts.length || parts.some(function(p){return !NATURAL.includes(p.fibre) && !SYNTHETIC.includes(p.fibre) || typeof p.pct!=='number' || !(p.pct>0);}) || !(sum>=99 && sum<=101))return null;
    parts.sort(function(a,b){return b.pct-a.pct;});
    var share=function(list){return parts.reduce(function(n,p){return n+(list.includes(p.fibre)?p.pct:0);},0);};
    return {parts:parts,natural:share(NATURAL),linen:share(['Linen','Hemp','Ramie']),warm:share(['Wool','Cashmere']),share:function(fibre){return share([fibre]);},text:parts.map(function(p){return p.pct+'% '+(p.fibre==='Other'?'other fibres':p.fibre.toLowerCase());}).join(', ')};
  }
  function features(item){
    var text=String(item.name || ''),color=String(item.color || ''),both=text+' '+color,out={fits:[],colors:[],patterns:[],looks:[],materials:[],occasions:[]};
    OPTIONS.fits.forEach(function(f){if(new RegExp('\\b'+f+'(?:[- ]fit)?\\b','i').test(text))out.fits.push(f);});
    out.colors=mainColor(item);
    if(/\bplain\b|\bsolid[- ]colou?red\b/i.test(text))out.patterns.push('Plain');
    if(/\bstriped\b|\bstripes\b/i.test(both))out.patterns.push('Striped');
    if(/\bprinted\b|\bgraphic\b|\blogo\b/i.test(text))out.patterns.push('Printed / graphic');
    if(/\bUT\b/.test(text) || item.brand==='H&M' && /\/\s*[A-Z]/.test(color))if(!out.patterns.includes('Printed / graphic'))out.patterns.push('Printed / graphic');
    if(/\b(plaid|checked|floral|camo|tie-dye)\b/i.test(both))out.patternEvidence='Patterned';
    if(/\bloose[- ]fit\b/i.test(text) && !out.fits.length)out.fitEvidence='Loose';
    // Where the listing says nothing, the scout's photo check fills in colour,
    // design and cut (flights/clothing-tags.js). A trait the listing states
    // wins; out.from names the traits that came from the photo.
    var photo=cleanPhoto(item.photo);out.from={};
    if(photo){
      if(!out.colors.length){out.colors=[photo.color];out.from.colors='photo';}
      if(!out.patterns.length && !out.patternEvidence){if(photo.pattern==='Patterned')out.patternEvidence='Patterned';else out.patterns.push(photo.pattern);out.from.patterns='photo';}
      if(!out.fits.length && !out.fitEvidence && photo.fit!=='Unclear' && item.category!=='Footwear'){out.fits.push(photo.fit);out.from.fits='photo';}
      out.looks=[photo.look];out.from.looks='photo';out.look=photo.look;out.flags=photo.flags.slice();
    }
    // The store's percentages settle it: at least half the garment. A name alone
    // ("Linen-look shirt") counts only when the store gives no figures.
    out.fabric=fabricOf(item);
    if(out.fabric)['Cotton','Linen'].forEach(function(m){if(out.fabric.share(m)>=50){out.materials.push(m);out.from.materials='fabric';}});
    else{if(/\bcotton\b/i.test(text))out.materials.push('Cotton');if(/\blinen\b/i.test(text))out.materials.push('Linen');}
    if(/\bquick[- ]dry\b|\bdry-ex\b|\bdri-fit\b|\baeroready\b/i.test(text))out.materials.push('Quick-dry');
    // Occasion suggestions are deliberately narrow garment-type mappings.
    if(/\bbroadcloth\b|\boxford\b|\bblazer\b|\bdress shirt\b|\bsuit\b/i.test(text))out.occasions.push('Work');
    if(/\brunning\b|\btraining\b|\bgolf\b|\bsports?\b|\bworkout\b/i.test(text))out.occasions.push('Active');
    if(/\bt-shirt\b|\btee\b|\bhoodie\b|\bclog\b|\bclogs\b|\bsweatshirt\b/i.test(text))out.occasions.push('Casual');
    return out;
  }
  function cleanFeatures(raw){var out={};Object.keys(OPTIONS).forEach(function(k){out[k]=OPTIONS[k].filter(function(v){return Array.isArray((raw || {})[k]) && raw[k].includes(v);});});return out;}
  function cleanFeedback(rows){var seen=new Set();return (Array.isArray(rows)?rows:[]).slice(-100).reverse().filter(function(r){if(!r || !/^[a-z0-9-]{1,90}$/i.test(r.id || '') || !['like','pass'].includes(r.vote) || seen.has(r.id))return false;seen.add(r.id);return true;}).reverse().map(function(r){return {id:r.id,name:String(r.name || '').slice(0,140),vote:r.vote,reason:REASONS.includes(r.reason)?r.reason:'other',features:cleanFeatures(r.features),at:Number.isFinite(Date.parse(r.at))?r.at:''};});}
  function feedbackFor(item,vote,reason,at){return {id:item.id,name:item.name,vote:vote,reason:reason || 'other',features:features(item),at:at || new Date().toISOString()};}
  function compare(item,prefs){
    var taste=clean(prefs.taste),f=features(item),matches={},conflicts=[],unknown=[],offFabric='';
    Object.keys(OPTIONS).forEach(function(k){
      if(taste[k].length===OPTIONS[k].length)taste[k]=[];
      if(!taste[k].length || k==='fits' && item.category==='Footwear')return;
      var hits=f[k].filter(function(v){return taste[k].includes(v);});
      if(k==='patterns' && taste.patterns.length===1 && taste.patterns[0]==='Plain' && (f.patternEvidence || f.patterns.some(function(v){return v!=='Plain';})))hits=[];
      if(k==='colors' && f.colors[0]==='Cream' && (taste.colors.includes('White') || taste.colors.includes('Beige')))hits=['Cream (within your white/beige palette)'];
      if(hits.length){matches[k]=hits;return;}
      if(k==='materials' && f.fabric){offFabric=f.fabric.text;return;}
      var evidence=f[k].slice();if(k==='fits' && f.fitEvidence)evidence.push(f.fitEvidence);if(k==='patterns' && f.patternEvidence && taste.patterns.length===1 && taste.patterns[0]==='Plain')evidence.push(f.patternEvidence);
      var choice=' your '+{fits:'fit',colors:'colour',patterns:'design',looks:'look'}[k]+' choices.';
      if(evidence.length && ['fits','colors','patterns','looks'].includes(k))conflicts.push({dimension:k,source:f.from[k] || 'listing',text:f.from[k]==='photo'?'The photo looks '+evidence.join(', ').toLowerCase()+', which differs from'+choice:'Listed '+evidence.join(', ')+' differs from'+choice});
      else unknown.push(k);
    });
    // Details he leaves out (from the photo check): any one is a conflict.
    var shown=(f.flags || []).filter(function(x){return taste.avoid.includes(x);});
    if(shown.length)conflicts.push({dimension:'avoid',source:'photo',text:'The photo shows '+shown.join(', ').toLowerCase()+', which you leave out.'});
    return {taste:taste,features:f,matches:matches,conflicts:conflicts,unknown:unknown,offFabric:offFabric};
  }
  function assess(item,prefs,need){
    var comparison=compare(item,prefs),taste=comparison.taste,f=comparison.features,feedback=cleanFeedback(prefs.feedback),exact=feedback.find(function(r){return r.id===item.id;}),score=0,reasons=[],cautions=[],matched=0,learned=0;
    var photoLabels={fits:'Fit from the photo check',colors:'Colour from the photo check',patterns:'Design from the photo check',looks:'Look from the photo check'},labels={fits:'Fit named in the listing',colors:'Listed colour',patterns:'Design named in the listing',looks:'Look',materials:'Material or technology named',occasions:'Garment type for your preferred use'},weights={fits:18,colors:14,patterns:14,looks:14,avoid:20,materials:12,occasions:10};
    Object.keys(comparison.matches).forEach(function(k){score+=weights[k];matched++;reasons.push(k==='materials' && f.from.materials==='fabric'?'Fabric stated by the store: '+f.fabric.text+'.':(f.from[k]==='photo'?photoLabels[k]:labels[k])+': '+comparison.matches[k].join(', ')+'.');});
    comparison.conflicts.forEach(function(c){score-=weights[c.dimension];cautions.push(c.text);});
    if(exact){score+=exact.vote==='like'?50:-60;reasons.unshift(exact.vote==='like'?'You marked this item My style.':'You marked this item Not for me'+(exact.reason!=='other'?' ('+exact.reason+')':'')+'.');}
    var reasonDims={fit:'fits',color:'colors',design:'patterns',material:'materials',occasion:'occasions'};
    // Cross-item feedback needs two independent examples and a known shared
    // trait. Price and generic passes never become invented style preferences.
    Object.keys(OPTIONS).forEach(function(k){f[k].forEach(function(trait){var likes=0,passes=0;feedback.forEach(function(r){if(r.id===item.id || !(r.features[k] || []).includes(trait))return;var relevant=r.reason==='other'?r.vote==='like':reasonDims[r.reason]===k;if(relevant){if(r.vote==='like')likes++;else passes++;}});if(likes>=2){score+=4;learned++;if(reasons.length<3)reasons.push('Shares '+trait+' with '+likes+' items you marked My style.');}if(passes>=2){score-=6;cautions.push('Shares '+trait+' with items you passed on for '+k+'.');}});});
    if(prefs.saved.includes(item.id)){score+=2;if(reasons.length<2)reasons.push('You saved this deal.');}
    if(need && need.category!=='All' && need.category===item.category){score+=12;reasons.push('Matches the '+need.category.toLowerCase()+' category on your selected shopping need.');}
    var budget=taste.budgets[item.category];if(need && need.budget)budget=budget?Math.min(budget,need.budget):need.budget;
    if(budget && !item.priceFrom && item.price<=budget)reasons.push('₱'+Number(item.price).toLocaleString('en-PH')+' is within your ₱'+budget.toLocaleString('en-PH')+' item limit.');
    if(!reasons.length)reasons.push('You follow '+item.brand+'. No personal style match has been established yet.');
    if(!matched && !learned && !exact && Object.keys(OPTIONS).some(function(k){return taste[k].length;}))cautions.push('The listing does not establish a match to your taste choices.');
    if(comparison.offFabric)cautions.push('The store states '+comparison.offFabric+', outside your material choices.');
    if(comparison.unknown.length)cautions.push('Some preferred traits are not stated; missing details are not treated as matches.');
    return {score:Math.max(-100,Math.min(100,score)),reasons:reasons.slice(0,3),cautions:cautions.slice(0,2),label:exact?exact.vote==='like'?'You like this':'Passed item':matched?'Matches stated preferences':learned?'Similar to your feedback':'Brand match only'};
  }
  root.ShoppingTaste={OPTIONS:OPTIONS,PHOTO:PHOTO,ageSuggestion:ageSuggestion,cleanPhoto:cleanPhoto,fabricOf:fabricOf,CATEGORIES:CATEGORIES,REASONS:REASONS,clean:clean,cleanFeedback:cleanFeedback,features:features,compare:compare,feedbackFor:feedbackFor,assess:assess};
})(typeof globalThis!=='undefined'?globalThis:this);
