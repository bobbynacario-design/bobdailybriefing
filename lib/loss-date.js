(function(root) {
  'use strict';
  // Loss-date lookup (Evidence): the published figures that applied on one day
  // in one state, a billed hourly rate set against them, and the storms and
  // outages his own briefings reported around that day.
  //
  // Your numbers carries only the latest figures. Every release on the
  // grounding-data branch keeps the earlier ones too (weekly diesel, each cash
  // rate decision), so the panel reads the release itself, on demand, and
  // checks its digests before using it. A figure that is not on file for the
  // day is named as missing; a nearby one is never offered in its place. A
  // figure that covers the day but was published later says so, and what the
  // answer leaves out travels with the copied text.
  // Nothing typed here is saved or sent. Pure helpers first, then the panel.
  var arr=function(v){return Array.isArray(v)?v:[];};
  var esc=function(v){return String(v==null?'':v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');};
  var DAY=/^\d{4}-\d{2}-\d{2}$/;
  var STATES={NSW:'New South Wales',VIC:'Victoria',QLD:'Queensland',SA:'South Australia',WA:'Western Australia',TAS:'Tasmania',NT:'Northern Territory',ACT:'ACT'};
  var GROUPS=['Network labour','Fuel','Wages','Towing and storage','Economy','Other'];

  function isDay(day){return DAY.test(String(day||'')) && !isNaN(Date.parse(day+'T00:00:00Z')) && new Date(day+'T00:00:00Z').toISOString().slice(0,10)===day;}
  function shift(day,n){return new Date(Date.parse(day+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);}

  // ── Published figures ──
  // The same words grounding/producer.js formatValue gives a live figure.
  function display(rec) {
    var unit=rec.unitCode;
    var plain=function(n){return String(Math.round(n*10000)/10000);};
    var money=function(n){return (unit.indexOf('php_')===0?'₱':'$')+Number(n).toFixed(2);};
    var one=function(n){return unit==='pct'?plain(n)+'%':unit==='pct_pa'?plain(n)+'% p.a.':unit==='index_points' || unit==='aud_cents_per_litre'?plain(n):money(n);};
    var suffix={aud_per_hour:'/hour',aud_per_day:'/day',php_per_day:'/day',aud_per_item:' each',index_points:' index points',aud_cents_per_litre:' c/L'}[unit] || '';
    if(rec.range)return one(rec.range.min)+'–'+one(rec.range.max)+suffix;
    return rec.value==null?'':one(rec.value)+suffix;
  }
  // A release record in the shape Your numbers and Copy for report use.
  function fromRelease(rec) {
    var ev=arr(rec.evidence).find(function(e){return e.role==='release' || e.role==='table';}) || arr(rec.evidence)[0] || {},scope=rec.scope || {};
    return {recordId:rec.recordId,seriesId:rec.seriesId,title:rec.title,kind:rec.kind,observationKey:rec.observationKey,revision:rec.revision || 1,lifecycle:rec.lifecycle,
      display:display(rec),value:rec.value,range:rec.range,unitCode:rec.unitCode,basisCode:rec.basisCode,jurisdiction:scope.jurisdiction,classification:scope.classification || null,
      publishedAt:rec.publishedAt,effectiveFrom:rec.effectiveFrom,effectiveTo:rec.effectiveTo,url:ev.url || null,publisher:ev.publisher || null};
  }
  // One entry per series and period: the last revision, or none if withdrawn.
  function periods(facts) {
    var last={};
    arr(facts).forEach(function(f){var k=f.seriesId+'|'+f.observationKey;if(!last[k] || (f.revision || 1)>(last[k].revision || 1))last[k]=f;});
    return Object.keys(last).map(function(k){return last[k];}).filter(function(f){return f.lifecycle!=='withdrawn';})
      .sort(function(a,b){return a.observationKey<b.observationKey?-1:a.observationKey>b.observationKey?1:0;});
  }
  // The first and last day a period covers. A weekly price holds until the next
  // reading, six days at most, so a missed week stays a gap.
  function span(f) {
    var key=String(f.observationKey || ''),q=/^(\d{4})-Q([1-4])$/.exec(key),m=/^(\d{4})-(\d{2})$/.exec(key),end=function(y,mo){return new Date(Date.UTC(y,mo,0)).toISOString().slice(0,10);};
    if(f.effectiveFrom)return [f.effectiveFrom,f.effectiveTo || '9999-12-31'];
    if(q)return [q[1]+'-'+String(q[2]*3-2).padStart(2,'0')+'-01',end(+q[1],q[2]*3)];
    if(m)return [key+'-01',end(+m[1],+m[2])];
    return isDay(key)?[key,shift(key,6)]:null;
  }
  function groupOf(f) {
    if(f.unitCode==='aud_cents_per_litre')return 'Fuel';
    if(f.kind==='award_wage')return 'Wages';
    if(f.kind==='regulated_fee')return f.unitCode==='aud_per_hour'?'Network labour':'Towing and storage';
    return f.kind==='index' || f.kind==='rate'?'Economy':'Other';
  }
  // Labour goes by the day the work was done; everything else by the loss date.
  var BY_WORK_DAY=['Network labour','Wages'];
  // By name; labour by network, business hours first, and a rate that is not
  // like the others last, because the billed-rate check opens on the first.
  function sortKey(x) {
    var f=x.fact;
    return x.group==='Network labour'?[gstUnstated(f)?1:0,f.publisher || '',/\b(after hours|overtime)\b/i.test(f.title)?1:0,f.title].join('|'):f.title;
  }
  // What applied on the day: national figures and the state's own.
  function inForce(facts,state,lossDay,workDay) {
    var figures=[],gaps=[],by={};
    periods(facts).filter(function(f){return f.jurisdiction==='AU' || f.jurisdiction===state;}).forEach(function(f){(by[f.seriesId]=by[f.seriesId] || []).push(f);});
    Object.keys(by).forEach(function(id){
      var list=by[id],day=workDay && BY_WORK_DAY.indexOf(groupOf(list[list.length-1]))>=0?workDay:lossDay,hit=list.filter(function(f){var s=span(f);return s && s[0]<=day && day<=s[1];}).pop(),newest=list[list.length-1];
      if(hit)figures.push({fact:hit,group:groupOf(hit),periods:list,day:day,late:publishedAfter(hit,day)});
      else {var first=span(list[0]);gaps.push({seriesId:id,title:newest.title,publisher:newest.publisher,group:groupOf(newest),day:day,before:!!first && day<first[0],from:first?first[0]:''});}
    });
    figures.sort(function(a,b){return GROUPS.indexOf(a.group)-GROUPS.indexOf(b.group) || (sortKey(a)<sortKey(b)?-1:1);});
    return {figures:figures,gaps:gaps,labour:figures.concat(gaps).some(function(x){return x.group==='Network labour';})};
  }
  // A quarter's index covers a loss inside it but comes out weeks after it ends.
  function publishedAfter(fact,day) {
    var out=String(fact && fact.publishedAt || '').slice(0,10);
    return isDay(out) && out>day;
  }
  // Networks with no labour rate at all on file for the day, by the day theirs
  // start, so a short list never reads as every network in the state.
  function labourMissing(found) {
    var on=arr(found.figures).filter(function(x){return x.group==='Network labour';}).map(function(x){return x.fact.publisher;}),by={},order=[];
    arr(found.gaps).filter(function(g){return g.group==='Network labour' && g.publisher && on.indexOf(g.publisher)<0;}).forEach(function(g){
      var from=g.before?g.from:'';
      if(!by[from]){by[from]=[];order.push(from);}
      if(by[from].indexOf(g.publisher)<0)by[from].push(g.publisher);
    });
    return order.sort().map(function(from){return {from:from,networks:by[from].sort()};});
  }
  // AusNet publishes no general field worker rate, and no GST basis for the one
  // that stands in for it: said wherever its figures are used.
  function gstUnstated(f){return /\bGST not stated\b/i.test(String(f && f.title || ''));}
  function labourCaveat(found) {
    var f=arr(found.figures).map(function(x){return x.fact;}).find(gstUnstated);
    return f?f.publisher+' publishes no general field worker rate: its figures are for overhead construction, and its price list does not say whether they include GST.':'';
  }
  // A billed hourly rate against one published rate. A match with another
  // period, or with the published rate plus GST, usually explains the gap.
  function compareRate(figure,billed) {
    var f=figure && figure.fact,rate=Number(billed),same=function(a,b){return Math.abs(a-b)<0.015;};
    if(!f || !(f.value>0) || !(rate>0) || !isFinite(rate))return null;
    var diff=Math.round((rate-f.value)*100)/100;
    return {published:f.value,billed:rate,diff:diff,pct:Math.round(diff/f.value*1000)/10,
      other:same(rate,f.value)?null:arr(figure.periods).find(function(p){return p!==f && p.value>0 && same(rate,p.value);}) || null,
      gst:!gstUnstated(f) && !same(rate,f.value) && same(rate/1.1,f.value)};
  }

  // ── What was reported around then ──
  var PLACES={
    NSW:/\b(NSW|New South Wales|Sydney|Newcastle|Wollongong|Hunter|Illawarra|Central Coast|Ausgrid|Endeavour|Essential Energy)\b/i,
    VIC:/\b(Victorian?|Melbourne|Geelong|Ballarat|Bendigo|Gippsland|Powercor|AusNet|Jemena|CitiPower|United Energy)\b/i,
    QLD:/\b(QLD|Queensland|Brisbane|Gold Coast|Sunshine Coast|Cairns|Townsville|Mackay|Rockhampton|Energex|Ergon)\b/i,
    SA:/\b(South Australian?|Adelaide|SA Power Networks|Cudlee Creek|Port Lincoln|Whyalla)\b|\bSA\b/,
    WA:/\b(Western Australian?|Perth|Western Power|Horizon Power|Kimberley|Pilbara|Geraldton|Bunbury)\b|\bWA\b/,
    TAS:/\b(Tasmanian?|Hobart|Launceston|TasNetworks)\b/i,
    NT:/\b(Northern Territory|Darwin|Alice Springs|Power and Water)\b/i,
    ACT:/\b(ACT|Canberra|Evoenergy)\b/};
  var HAPPENED=/\b(storms?|thunderstorms?|supercell|cyclone|floods?|flooding|flash flooding|hail(?:storm)?|bush\s?fires?|heat\s?waves?|lightning|blackouts?|outages?|without power|power (?:cut|loss)|gales?|damaging winds?|tornado|earthquake)\b/i;
  // Words that make it about cost, risk or grid planning, not that day's event.
  var ABOUT=/\b(outlook|pass.?through|AEMO|AER|PERILS|risks?|brokers?|premiums?|pricing|determination|submissions|consultations?|technology|payout|toll|bill)\b/i;
  var MONTHS=['january','february','march','april','may','june','july','august','september','october','november','december'];
  // The briefing's own date ("Tuesday, December 22, 2026"), else the day it was saved in Manila.
  function storyDay(b) {
    var date=String(b && b.data && b.data.date || ''),m=/([A-Za-z]+) (\d{1,2}), (\d{4})/.exec(date),month=m?MONTHS.indexOf(m[1].toLowerCase())+1:0;
    if(isDay(date))return date;
    if(month)return m[3]+'-'+String(month).padStart(2,'0')+'-'+m[2].padStart(2,'0');
    return b && Number(b.saved)>0?new Date(Number(b.saved)+28800000).toISOString().slice(0,10):'';
  }
  // Stories whose headline names the event and that name the state, from the day
  // before to a week after. They are leads: the source decides, not the summary.
  function eventsAround(briefings,state,day) {
    var seen={},out=[],from=shift(day,-1),to=shift(day,7),place=PLACES[state];
    if(!place)return out;
    arr(briefings).map(function(b){return {b:b,day:storyDay(b)};}).filter(function(x){return x.day && x.day>=from && x.day<=to;}).sort(function(a,b){return a.day<b.day?-1:1;}).forEach(function(x){
      var sections=x.b.data && x.b.data.sections || {};
      ['interruptions','insurance','global'].forEach(function(name){arr(sections[name]).forEach(function(s){
        var head=String(s && s.headline || '').replace(/^Update:\s*/i,''),key=head.toLowerCase();
        if(!HAPPENED.test(head) || ABOUT.test(head) || !place.test(head+' '+String(s.body || '')) || seen[key] || (s.url && seen[s.url]))return;
        seen[key]=1;if(s.url)seen[s.url]=1;
        out.push({day:x.day,headline:head,source:String(s.source || ''),url:s.grounded===true && /^https?:\/\//i.test(String(s.url || ''))?s.url:''});
      });});
    });
    return out;
  }

  root.LossDateCore={STATES:STATES,GROUPS:GROUPS,isDay:isDay,shift:shift,display:display,fromRelease:fromRelease,periods:periods,span:span,inForce:inForce,compareRate:compareRate,labourMissing:labourMissing,labourCaveat:labourCaveat,publishedAfter:publishedAfter,limits:limits,eventsAround:eventsAround,storyDay:storyDay,verdictText:verdictText};

  // ── The panel ──
  var panel={token:0,release:null,result:null,verdict:''};
  var get=function(id){return root.document.getElementById(id);};
  var call=function(name,arg,fallback){return typeof root[name]==='function'?root[name](arg):fallback;};
  function sydneyToday(){return new Intl.DateTimeFormat('en-CA',{timeZone:'Australia/Sydney',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());}
  function longDay(day){return call('groundingLongDay',day,day);}
  function shortDay(day){return call('groundingDay',day,day);}
  function shortName(title){return call('groundingShortName',title,title);}

  // One published file, used only when its bytes match the digest given for it.
  function readFile(url,sha256) {
    return root.fetch(url,{signal:AbortSignal.timeout(20000)}).then(function(res){if(!res.ok)throw Error('HTTP '+res.status);return res.arrayBuffer();}).then(function(bytes){
      return root.crypto.subtle.digest('SHA-256',bytes).then(function(hash){
        var hex=Array.from(new Uint8Array(hash)).map(function(b){return b.toString(16).padStart(2,'0');}).join('');
        if(!sha256 || hex!==sha256)throw Error('digest mismatch');
        return JSON.parse(new TextDecoder().decode(bytes));
      });
    });
  }
  // The whole release the mirror names: its digest covers the manifest, and the
  // manifest's covers facts.json.
  function loadRelease(mirror) {
    if(panel.release && panel.release.sha256===mirror.manifestSha256)return Promise.resolve(panel.release.facts);
    if(!/^https:\/\/raw\.githubusercontent\.com\//.test(String(mirror.releaseUrl || '')))return Promise.reject(Error('no release address'));
    var manifestUrl=new URL('releases/'+String(mirror.sequence).padStart(6,'0')+'/manifest.json',mirror.releaseUrl);
    return readFile(manifestUrl,mirror.manifestSha256).then(function(manifest){
      var file=arr(manifest.files).find(function(f){return f.name==='facts.json';}) || {};
      return readFile(new URL('facts.json',manifestUrl),file.sha256);
    }).then(function(doc){
      var facts=arr(Array.isArray(doc)?doc:doc.facts || doc.records).map(fromRelease);
      if(!facts.length)throw Error('no figures in the release');
      panel.release={sha256:mirror.manifestSha256,facts:facts};
      return facts;
    });
  }
  function loadFigures() {
    return root.fbLoadGrounding(true).then(function(mirror){
      if(!mirror || mirror.schema!=='daybook-grounding-mirror/1')throw Error('no figures');
      return loadRelease(mirror).then(function(facts){return {facts:facts,full:true};},function(){return {facts:arr(mirror.facts),full:false};});
    });
  }
  var settled=function(promise){return promise.then(function(value){return {ok:true,value:value};},function(){return {ok:false,value:null};});};

  function verdictText(figure,billed) {
    var c=compareRate(figure,billed);
    if(!c)return '';
    var usd=function(n){return '$'+Math.abs(n).toFixed(2);},period=function(f){return f.effectiveFrom?'from '+longDay(f.effectiveFrom)+(f.effectiveTo?' to '+longDay(f.effectiveTo):''):'';};
    var unsure=gstUnstated(figure.fact)?' The price list does not say whether that rate includes GST.':'';
    if(!c.diff)return usd(c.billed)+' an hour matches the published rate.'+unsure;
    return usd(c.billed)+' an hour is '+usd(c.diff)+(c.diff>0?' above':' below')+' the published '+usd(c.published)+' ('+Math.abs(c.pct)+'%).'+
      (c.other?' It equals the '+(c.other.effectiveFrom>figure.fact.effectiveFrom?'later':'earlier')+' rate, '+period(c.other)+'.':c.gst?' It equals the published rate plus 10% GST.':'')+unsure;
  }
  function labourFigures(){return panel.result?panel.result.found.figures.filter(function(x){return x.group==='Network labour' && x.fact.value>0;}):[];}
  root.checkLossRate=function() {
    var billed=get('loss-billed'),against=get('loss-against'),out=get('loss-verdict');
    if(!billed || !against || !out)return;
    var figure=labourFigures()[Number(against.value)],text=verdictText(figure,billed.value);
    panel.verdict=text?shortName(figure.fact.title)+': '+text:'';
    out.textContent=text;
    if(text && !panel.result.checked){panel.result.checked=true;call('trackUse','loss_rate_check');}
  };
  // What the answer does not cover, in the words that go with the copied text.
  function limits(r) {
    var out=[],gaps=r.found.gaps,unlinked=r.events.filter(function(e){return !e.url;}).length;
    if(!r.full)out.push('Only the latest figures could be read, so earlier ones may be missing.');
    if(gaps.length)out.push('Not on file for '+(r.workDay?'these dates':'this date')+': '+gaps.map(function(g){return g.title+(g.before?', on file from '+longDay(g.from):'');}).join('; ')+'.');
    if(!r.found.labour)out.push('No network labour rates on file for '+STATES[r.state]+'.');
    else if(r.found.figures.some(function(x){return x.group==='Network labour';}))out.push('Network labour rates are regulated maximum rates for quoted work: a benchmark, not what a policy or court allows.'+
      (r.workDay?'':' They are given for the date above; labour goes by the day the work was done.'));
    if(labourCaveat(r.found))out.push(labourCaveat(r.found));
    if(!r.storiesOk)out.push('Storm and outage reports could not be checked.');
    else if(r.events.length)out.push((r.events.length>unlinked?'The storm and outage reports are leads to check at the source, not proof of what caused a loss.':'')+
      (unlinked?(r.events.length>unlinked?' ':'')+unlinked+' storm or outage report'+(unlinked===1?'':'s')+' without a checked link '+(unlinked===1?'is':'are')+' left out.':''));
    return out;
  }
  function lateNote(x){return 'Published after '+longDay(x.day)+', '+(panel.result.workDay===x.day?'the day the work was done':'the loss date')+'.';}
  function figureText(x,gap){return call('groundingCitation',x.fact,x.fact.title+': '+x.fact.display)+(x.late?gap+lateNote(x):'');}
  function reportText() {
    var r=panel.result,plain=function(s){return String(s).replace(/[–—−]/g,'-').replace(/[‘’]/g,"'").replace(/[“”]/g,'"');};
    var events=r.events.filter(function(e){return e.url;}),left=limits(r);
    return plain(['Published figures for '+STATES[r.state]+' on '+longDay(r.day)+(r.workDay?' (labour and award wages on '+longDay(r.workDay)+', the day the work was done)':'')+':'].concat(r.found.figures.map(function(x){return '- '+figureText(x,'\n  ');}),
      panel.verdict?['','Billed rate check:','- '+panel.verdict]:[],
      events.length?['','Reported around that date:'].concat(events.map(function(e){return '- '+e.headline+(e.source?' ('+e.source+')':'')+'. Source: '+e.url;})):[],
      left.length?['','Limits:'].concat(left.map(function(l){return '- '+l;})):[]).join('\n'));
  }
  root.copyLossFigure=function(button) {
    var r=panel.result;if(!r)return;
    var i=button.getAttribute('data-loss-figure'),text=i==null?reportText():figureText(r.found.figures[Number(i)],'\n');
    root.copyCardText(text,button,'Copied for your report');
  };

  function figureHtml(x,i) {
    var f=x.fact,day=x.day,weekly=!f.effectiveFrom && DAY.test(f.observationKey) && f.observationKey<day;
    var link=/^https?:\/\//i.test(String(f.url || ''))?'<a href="'+esc(f.url)+'" target="_blank" rel="noopener noreferrer">'+esc(shortName(f.publisher || 'Source'))+' ↗</a>':esc(f.publisher || 'No source link');
    return '<div class="loss-row"><div><div class="gn-name">'+esc(shortName(f.title))+'</div><div class="gn-sub">'+esc(call('groundingPeriod',f,f.observationKey))+(weekly?', the last weekly price before this date':'')+' · '+link+'</div>'+
      (x.late?'<div class="loss-late">Published '+esc(shortDay(String(f.publishedAt).slice(0,10)))+', after the '+(x.day===panel.result.day?'loss':'work')+' date</div>':'')+'</div>'+
      '<span class="gn-value">'+esc(f.display)+'</span><button type="button" class="tool-chip" data-loss-figure="'+i+'" data-track="loss_copy" onclick="copyLossFigure(this)" aria-label="Copy '+esc(shortName(f.title))+' for a report">Copy</button></div>';
  }
  function missingHtml(r) {
    var missing=labourMissing(r.found);
    return missing.length?'<p class="loss-warn">No rate on file for this day from '+missing.map(function(m){
      return esc(m.networks.length>1?m.networks.slice(0,-1).join(', ')+' or '+m.networks[m.networks.length-1]:m.networks[0])+(m.from?' (on file from '+esc(shortDay(m.from))+')':'');}).join('; ')+'.</p>':'';
  }
  function labourHtml(r) {
    var labour=labourFigures(),caveat=labourCaveat(r.found);
    if(!labour.length)return '';
    return missingHtml(r)+'<div class="loss-check"><label>Billed rate, $ an hour ex GST<input id="loss-billed" type="number" inputmode="decimal" min="0" step="0.01" oninput="checkLossRate()"></label>'+
      '<label>Compare with<select id="loss-against" onchange="checkLossRate()">'+labour.map(function(x,i){return '<option value="'+i+'">'+esc(shortName(x.fact.title))+' · '+esc(x.fact.display)+'</option>';}).join('')+'</select></label></div>'+
      '<div id="loss-verdict" class="loss-verdict" role="status"></div><p class="gn-sub">These are regulated maximum rates for quoted work: a benchmark, not what a policy or court allows. '+
      (r.workDay?'They are for the day the work was done.':'Labour goes by the day the work was done: add the work date above if it was another day.')+(caveat?' '+esc(caveat):'')+'</p>';
  }
  function paint() {
    var r=panel.result,out=get('loss-out'),html='',group='';
    if(!r || !out)return;
    html='<div class="command-panel-head loss-head"><div class="command-panel-title">'+esc(STATES[r.state])+' on '+esc(longDay(r.day))+'</div>'+
      (r.found.figures.length?'<button type="button" class="tool-chip" data-track="loss_copy_all" onclick="copyLossFigure(this)">Copy all for report</button>':'')+'</div>';
    if(!r.figuresOk)html+='<p class="loss-warn">The published figures could not load. Try again.</p>';
    else if(!r.full)html+='<p class="loss-warn">Only the latest figures could be read, so earlier ones may be missing below. Try again for the full history.</p>';
    var missing=labourFigures().length?'':missingHtml(r);
    if(missing)html+='<div class="gn-group">Network labour'+(r.workDay?' · work done '+esc(shortDay(r.workDay)):'')+'</div>'+missing;
    r.found.figures.forEach(function(x,i){
      if(x.group!==group){if(group==='Network labour')html+=labourHtml(r);group=x.group;html+='<div class="gn-group">'+esc(group)+(x.day!==r.day?' · work done '+esc(shortDay(x.day)):'')+'</div>';}
      html+=figureHtml(x,i);
    });
    if(group==='Network labour')html+=labourHtml(r);
    if(r.figuresOk && !r.found.figures.length)html+='<p class="meeting-intro">No published figure on file applied on '+(r.workDay?'these dates':'this date')+'.</p>';
    if(r.figuresOk && !r.found.labour)html+='<p class="gn-sub">No network labour rates on file for '+esc(STATES[r.state])+(r.labourStates.length?'. Covered so far: '+esc(r.labourStates.join(', ')):'')+'.</p>';
    if(r.found.gaps.length)html+='<details class="loss-gaps"><summary>Not on file for '+(r.workDay?'these dates':'this date')+' · '+r.found.gaps.length+'</summary><ul>'+r.found.gaps.map(function(g){
      return '<li>'+esc(shortName(g.title))+(g.before?' (on file from '+esc(shortDay(g.from))+')':'')+'</li>';}).join('')+'</ul></details>';
    html+='<div class="gn-group">Storms and outages reported around then</div>'+(!r.storiesOk?'<p class="loss-warn">Your briefings could not load. Try again.</p>':
      r.events.length?r.events.map(function(e){return '<div class="loss-event"><span class="gn-sub">'+esc(shortDay(e.day))+'</span><span>'+(e.url?'<a href="'+esc(e.url)+'" target="_blank" rel="noopener noreferrer">'+esc(e.headline)+' ↗</a>':esc(e.headline))+
        '<span class="gn-sub"> '+esc(e.source)+(e.url?'':' · no checked link')+'</span></span></div>';}).join('')+'<p class="gn-sub">Dated by the briefing that carried them. Leads to check at the source, not proof of what caused a loss.</p>':
      '<p class="gn-sub">'+(r.read?'None in the '+r.read+' briefing'+(r.read===1?'':'s')+' from '+esc(shortDay(shift(r.day,-1)))+' to '+esc(shortDay(shift(r.day,7)))+' named one in '+esc(STATES[r.state])+'.':'No briefings on file around this date.')+'</p>');
    out.innerHTML=html;
  }
  root.lookUpLossDate=function() {
    var day=get('loss-date').value,work=get('loss-work').value,state=get('loss-state').value,status=get('loss-status'),out=get('loss-out'),token=++panel.token;
    panel.result=null;panel.verdict='';out.innerHTML='';
    if(!isDay(day) || !STATES[state]){status.textContent='Pick a date and a state.';return Promise.resolve();}
    if(day>sydneyToday()){status.textContent='That date has not happened yet.';return Promise.resolve();}
    if(work && work<day){status.textContent='The work date is before the loss date.';return Promise.resolve();}
    if(work>sydneyToday()){status.textContent='That work date has not happened yet.';return Promise.resolve();}
    if(work===day)work='';
    if(!root._firebaseUid){status.textContent='Sign in to use the lookup.';return Promise.resolve();}
    status.textContent='Looking up…';
    var from=Date.parse(shift(day,-2)+'T00:00:00+08:00'),to=Date.parse(shift(day,9)+'T00:00:00+08:00');
    return Promise.all([settled(loadFigures()),settled(root.fbLoadBriefingsBetween(from,to))]).then(function(got){
      if(token!==panel.token)return;
      var figures=got[0].value || {facts:[],full:false},stories=arr(got[1].value),near=function(b){var d=storyDay(b);return d>=shift(day,-1) && d<=shift(day,7);};
      var labourStates=periods(figures.facts).filter(function(f){return groupOf(f)==='Network labour';}).map(function(f){return f.jurisdiction;}).filter(function(s,i,all){return all.indexOf(s)===i;}).sort();
      panel.result={day:day,workDay:work,state:state,figuresOk:got[0].ok,full:figures.full,found:inForce(figures.facts,state,day,work),labourStates:labourStates,storiesOk:got[1].ok,read:stories.filter(near).length,events:eventsAround(stories,state,day)};
      status.textContent='';paint();
    });
  };
  // Signing out clears the answer: the stories in it come from his briefings.
  root.resetLossDate=function() {
    panel.token++;panel.release=null;panel.result=null;panel.verdict='';
    ['loss-out','loss-status'].forEach(function(id){var el=get(id);if(el)el.textContent='';});
    ['loss-date','loss-work','loss-state'].forEach(function(id){var el=get(id);if(el)el.value='';});
  };
})(typeof globalThis!=='undefined'?globalThis:this);
