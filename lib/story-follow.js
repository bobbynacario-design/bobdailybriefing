(function(root) {
  'use strict';
  // Follow a story (22 Dec 2026, Bob's pick): Follow on a briefing card keeps
  // the story, and every later briefing is checked for what happened next.
  //
  // A development rarely repeats the headline ("Trucking industry welcomes fuel
  // tax freeze", 7 Dec 2026; "Canberra scraps 1 January rise in heavy vehicle
  // road user charge", 17 Dec), so StoryRunsCore's headline match is too narrow.
  // Stories are compared by the words they share, headline words counted twice,
  // each weighted by how rare it is in the briefings on hand. Tried on Bob's
  // briefings of Nov and Dec 2026, a clear match was nearly always the same
  // story and a middling one only sometimes, so a clear one joins the story and
  // a middling one asks him first. The same headline again is a rerun, not a
  // development.
  //
  // Words alone miss a development told in other words: "Worst heat conditions
  // since Cudlee Creek forecast for SA" (22 Dec), then "Preventive bushfire
  // power cuts may not trigger business interruption cover" (23 Dec), 0.06. So
  // the morning build, which is given the list, labels a story that continues
  // one of them (story.follows, checked in briefing-prompt-core.js). A label
  // is the model's opinion: it asks him, and never joins by itself.
  //
  // follows-<uid>: {uid, kind, items:{id:{headline, body, source, url, section,
  // day, at, updates:[{key, day, headline, body, source, url}], not:[key]}}}.
  // Pure helpers first, then the button, the lines and the panel.
  var LIMIT=12,MAX_UPDATES=25,MAX_NOT=60,MIN_STORIES=60;
  // Likeness from 0 to 1. NAMED: both headlines carry a name that is this
  // story's own (Woolworths, Flinders Island). VIA: like a report already in
  // the story rather than the one he followed. EARLIER: reports from before the
  // day he followed it join only on this, with no name and nothing asked.
  var SURE=0.25,SURE_NAMED=0.15,MAYBE=0.19,MAYBE_NAMED=0.12,VIA_SURE=0.35,VIA_MAYBE=0.27,EARLIER=0.3,STRANGER=0.11;
  var STOP={};
  ('the and for with after over from into amid says say its are was has have will than that this new more but not who what how why out off per update about their they been which also when where while could would should may can all any one two three year month week day said some most between before during against under through because were his her our your you australia australian')
    .split(' ').forEach(function(w){STOP[w]=1;});
  var MONTHS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  var arr=function(v){return Array.isArray(v)?v:[];};
  var text=function(v,n){return String(v==null?'':v).replace(/\s+/g,' ').trim().slice(0,n);};
  var webLink=function(v){return /^https?:\/\//i.test(String(v || ''))?String(v).slice(0,600):'';};
  var isDay=function(v){return /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));};
  var esc=function(v){return String(v==null?'':v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');};
  var values=function(o){return Object.keys(o).map(function(k){return o[k];});};

  // ── Words ──
  function bare(headline){return text(headline,400).replace(/^update\s*:\s*/i,'');}
  function tokens(value) {
    return String(value || '').toLowerCase().split(/[^a-z0-9’']+/).map(function(w){
      return w.replace(/^['’]+|['’]+$/g,'').replace(/['’]s$/,'').replace(/ies$/,'y').replace(/([^s])s$/,'$1');
    }).filter(function(w){return w.length>2 && !STOP[w] && !/^\d/.test(w);});
  }
  // One story, one key, whatever the punctuation, case or "Update:".
  function keyOf(headline){return bare(headline).toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,160);}
  // Kept per story object: the same thirty briefings are read at every pass.
  var bags=new WeakMap();
  function bag(story) {
    if(!story || typeof story!=='object')return makeBag(story);
    if(!bags.has(story))bags.set(story,makeBag(story));
    return bags.get(story);
  }
  function makeBag(story) {
    var head={},all={},names={},body=String(story && story.body || ''),re=/[a-z,;0-9’'"“)\]-]\s+\(?([A-Z][A-Za-z0-9’'-]{2,})/g,m;
    tokens(bare(story && story.headline)).forEach(function(w){head[w]=all[w]=1;});
    tokens(body).forEach(function(w){all[w]=1;});
    // Capitals inside a sentence of the body are names. Headlines are often in
    // title case, so theirs prove nothing.
    while((m=re.exec(body))){tokens(m[1]).forEach(function(w){names[w]=1;});re.lastIndex=m.index+m[0].length-1;}
    return {head:head,words:Object.keys(all),has:all,names:names};
  }
  // How rare each word is in the briefings on hand.
  function corpus(entries) {
    var bags=[],count={};
    arr(entries).forEach(function(e){arr(e.stories).forEach(function(s){var b=bag(s.story);bags.push(b);b.words.forEach(function(w){count[w]=(count[w] || 0)+1;});});});
    return {bags:bags,count:count,size:bags.length};
  }
  function size(b,c) {
    if(b.sizedFor===c)return b.length;
    var sum=0;b.weights={};
    b.words.forEach(function(w){var x=Math.log((c.size+1)/(1+Math.min(c.size,c.count[w] || 0)))*(b.head[w]?2:1);b.weights[w]=x;sum+=x*x;});
    b.sizedFor=c;b.length=Math.sqrt(sum);
    return b.length;
  }
  function likeness(a,b,c) {
    var sum=0,shared=0,la=size(a,c),lb=size(b,c);
    a.words.forEach(function(w){if(b.has[w]){shared++;sum+=a.weights[w]*b.weights[w];}});
    return shared<3 || !la || !lb?0:sum/la/lb;
  }

  // ── Saved follows ──
  function report(raw) {
    raw=raw || {};
    var headline=text(raw.headline,220),key=keyOf(headline);
    return key && isDay(raw.day)?{key:key,day:raw.day,headline:headline,body:text(raw.body,700),source:text(raw.source,80),url:webLink(raw.url)}:null;
  }
  function byDay(a,b){return a.day<b.day?-1:a.day>b.day?1:0;}
  function clean(raw) {
    var out={};
    Object.keys(raw && typeof raw==='object'?raw:{}).slice(0,LIMIT*2).forEach(function(id){
      var r=raw[id],seed=report(r);if(!seed || !/^f[a-z0-9]{1,20}$/.test(id))return;
      var seen={};seen[seed.key]=1;
      seed.section=text(r.section,30);seed.at=Number(r.at) || 0;seed.not=arr(r.not).map(function(k){return text(k,160);}).filter(Boolean).slice(-MAX_NOT);
      seed.updates=arr(r.updates).map(report).filter(function(u){if(!u || seen[u.key] || seed.not.indexOf(u.key)>=0)return false;seen[u.key]=1;return true;}).sort(byDay).slice(-MAX_UPDATES);
      out[id]=seed;
    });
    return out;
  }
  function hash(value){var h=5381;String(value).split('').forEach(function(ch){h=((h*33)^ch.charCodeAt(0))>>>0;});return h.toString(36);}
  // Each change takes the saved items and returns new ones, so it can run
  // against whatever another device saved in the meantime.
  function start(raw,story,section,day,now) {
    var items=clean(raw),seed=report({headline:story && story.headline,body:story && story.body,source:story && story.source,url:story && story.url,day:day});
    if(!seed)return {items:items,id:'',error:'story'};
    var id='f'+hash(seed.key),already=find(items,seed.key);
    if(already)return {items:items,id:already.id,error:''};
    if(Object.keys(items).length>=LIMIT)return {items:items,id:'',error:'limit'};
    seed.section=text(section,30);seed.at=Number(now) || 0;seed.not=[];seed.updates=[];items[id]=seed;
    return {items:items,id:id,error:''};
  }
  function stop(raw,id){var items=clean(raw);delete items[id];return items;}
  function add(raw,found) {
    var items=clean(raw);
    arr(found).forEach(function(f){
      var item=items[f.id],u=report(Object.assign({},f.story,{day:f.day}));
      if(!item || !u || u.key===item.key || item.not.indexOf(u.key)>=0 || item.updates.some(function(x){return x.key===u.key;}))return;
      item.updates=item.updates.concat(u).sort(byDay).slice(-MAX_UPDATES);
    });
    return items;
  }
  function refuse(raw,id,key) {
    var items=clean(raw),item=items[id];
    if(!item || !key || key===item.key)return items;
    item.not=item.not.filter(function(k){return k!==key;}).concat(key).slice(-MAX_NOT);
    item.updates=item.updates.filter(function(u){return u.key!==key;});
    return items;
  }
  // The follow a headline belongs to: the story he followed, or a report in it.
  function find(items,key) {
    var hit=null;
    Object.keys(items || {}).some(function(id){
      var item=items[id],update=item.key===key?null:item.updates.find(function(u){return u.key===key;});
      if(item.key!==key && !update)return false;
      hit={id:id,item:item,update:update};return true;
    });
    return hit;
  }

  // ── What happened next ──
  // entries: [{day, stories:[{section, index, story}]}], the briefings on hand.
  // Returns {sure, maybe}: stories not yet in any follow, each given to the one
  // it is most like. Too few briefings on hand say nothing about which words
  // are rare, so then there is no answer.
  function scan(raw,entries) {
    var items=clean(raw),ids=Object.keys(items),out={sure:[],maybe:[]},taken={};
    if(!ids.length)return out;
    var c=corpus(entries);
    if(c.size<MIN_STORIES)return out;
    var follows=ids.map(function(id){
      var item=items[id],seed=bag(item),reports=item.updates.map(bag);
      var near=function(b){return Math.max(likeness(seed,b,c),reports.reduce(function(n,r){return Math.max(n,likeness(r,b,c));},0));};
      // A name marks this story only if other stories hardly use it: ASIC and
      // Microsoft are in too many.
      var own=Object.keys(seed.head).filter(function(w){return seed.names[w] && c.bags.filter(function(b){return b.has[w] && near(b)<STRANGER;}).length<=2;});
      return {id:id,item:item,seed:seed,own:own,reports:reports};
    });
    arr(entries).forEach(function(e){arr(e.stories).forEach(function(s){
      var key=keyOf(s.story && s.story.headline),b;
      if(!key || taken[key] || find(items,key))return;
      b=bag(s.story);
      var best=null;
      follows.forEach(function(f){
        if(f.item.not.indexOf(key)>=0)return;
        var told=!!(s.story && s.story.follows===f.id && e.day>=f.item.day);
        // Full: a report older than those kept would be dropped again at once.
        if(f.item.updates.length>=MAX_UPDATES && e.day<=f.item.updates[0].day)return;
        var score=likeness(f.seed,b,c),named=f.own.some(function(w){return b.head[w];}),via=f.reports.reduce(function(n,r){return Math.max(n,likeness(r,b,c));},0);
        var level=e.day<f.item.day?(score>=EARLIER?2:0):score>=SURE || (named && score>=SURE_NAMED) || via>=VIA_SURE?2:score>=MAYBE || (named && score>=MAYBE_NAMED) || via>=VIA_MAYBE?1:0;
        if(told && !level)level=1;
        var rank=level*10+(told?5:0)+Math.max(score,via);
        if(level && (!best || rank>best.rank))best={rank:rank,level:level,id:f.id};
      });
      if(!best)return;
      taken[key]=1;
      out[best.level===2?'sure':'maybe'].push({id:best.id,key:key,day:e.day,section:s.section,index:s.index,story:s.story});
    });});
    return out;
  }
  // The morning build is given every story he follows and searches for only the
  // most recently active. Asked of the build's own code (cleanFollows), so the
  // page cannot say one thing and the build do another.
  function unsearched(items) {
    var P=root.BriefingPromptCore;
    return P?P.cleanFollows(items).filter(function(f){return !f.search;}).map(function(f){return f.id;}):[];
  }
  // The followed story and its reports, oldest first.
  function timeline(item){return [Object.assign({},item,{followed:true})].concat(item.updates).sort(byDay);}
  // Figures in this report that the one before it did not have.
  function newFigures(item,key,story) {
    var R=root.StoryRunsCore,line=timeline(item),at=line.findIndex(function(u){return u.key===key;}),before=line.slice(0,Math.max(at,0)).filter(function(u){return u.day<line[at].day;}).pop();
    if(!R || !before)return null;
    var words=function(s){return String(s.headline || '')+' \n '+String(s.body || '');};
    var added=R.figureChange(words(story || line[at]),words(before)).added.slice(0,4);
    return added.length?{since:before.day,figures:added}:null;
  }
  function dayOf(data,saved) {
    var date=String(data && data.date || '');
    if(isDay(date))return date;
    var at=Date.parse(date),d=new Date(isNaN(at)?Number(saved):at);
    return isNaN(d.getTime())?'':d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
  }
  // One entry a day, from the saved briefings and the one on screen.
  function entriesFrom(history,current) {
    var R=root.StoryRunsCore,days={};
    arr(history).concat(current?[{data:current}]:[]).forEach(function(h){var day=dayOf(h && h.data,h && h.saved);if(day && h.data.sections)days[day]={day:day,stories:R.stories(h.data)};});
    return values(days).sort(byDay);
  }

  root.StoryFollowCore={LIMIT:LIMIT,MAX_UPDATES:MAX_UPDATES,keyOf:keyOf,clean:clean,start:start,stop:stop,add:add,refuse:refuse,find:find,scan:scan,unsearched:unsearched,timeline:timeline,newFigures:newFigures,dayOf:dayOf,entriesFrom:entriesFrom};

  // ── In the briefing ──
  var state={uid:'',items:null,loading:false,busy:false,maybe:[],tried:{},open:null,read:''};
  var uid=function(){return root._firebaseUid || '';};
  var toast=function(message,kind){if(typeof root.showToast==='function')root.showToast(message,kind || 'ok');};
  function shortDay(day){var p=String(day).split('-');return Number(p[2])+' '+MONTHS[Number(p[1])-1];}
  function link(u,track){return u.url?'<a href="'+esc(u.url)+'" target="_blank" rel="noopener noreferrer" data-track="'+track+'">'+esc(u.headline)+' ↗</a>':esc(u.headline);}
  function act(name,id,key,label){return '<button type="button" class="card-act" data-follow-act="'+name+'" data-track="follow_'+name+'" data-follow-id="'+esc(id)+'"'+(key?' data-follow-key="'+esc(key)+'"':'')+(state.busy?' disabled':'')+'>'+label+'</button>';}
  function timelineHtml(id,item) {
    return '<details class="follow-time" data-follow-time="'+esc(id)+'"><summary data-track="follow_timeline">Timeline · '+(item.updates.length+1)+(item.updates.length?' reports':' report')+'</summary><ol>'+timeline(item).reverse().map(function(u){
      return '<li><span class="follow-day">'+esc(shortDay(u.day))+'</span><span>'+link(u,'follow_open')+(u.source?' <span class="follow-note">'+esc(u.source)+'</span>':'')+(u.followed?' <span class="follow-note">· followed from here</span>':'')+'</span>'+
        (u.followed?'':act('not',id,u.key,'✕').replace('<button','<button aria-label="Not this story: '+esc(u.headline)+'" title="Not this story"'))+'</li>';
    }).join('')+'</ol><div class="follow-acts">'+act('stop',id,'','Stop following')+'</div></details>';
  }
  function rowHtml(id,now,skipped) {
    var item=state.items[id],newest=timeline(item).pop();
    return '<div class="follow-row"><div class="follow-title">'+esc(bare(item.headline))+'</div>'+
      (now.length?now.map(function(u){return '<div class="follow-last"><b>New:</b> <button type="button" class="follow-jump" data-follow-act="jump" data-track="follow_jump" data-follow-key="'+esc(u.key)+'">'+esc(bare(u.headline))+' ↓</button></div>';}).join(''):
        '<div class="follow-last">'+(newest.key===item.key?'Nothing since '+esc(shortDay(item.day)):'Last on '+esc(shortDay(newest.day))+': '+esc(bare(newest.headline)))+'</div>')+(skipped?'<div class="follow-note">Not searched for now. Still marked if news on it turns up.</div>':'')+timelineHtml(id,item)+'</div>';
  }
  // Closed when the briefing has nothing new; with something new, the quiet
  // stories fold away under it, so the panel stays short above the briefing.
  function panelHtml(day) {
    var last=function(id){return timeline(state.items[id]).pop().day;},fresh={},news=0,skip={},left=unsearched(state.items);
    left.forEach(function(id){skip[id]=1;});
    var ids=Object.keys(state.items).sort(function(a,b){return (skip[a] || 0)-(skip[b] || 0) || (last(a)<last(b)?1:-1);});
    ids.forEach(function(id){fresh[id]=state.items[id].updates.filter(function(u){return u.day===day;});news+=fresh[id].length;});
    var row=function(id){return rowHtml(id,fresh[id],skip[id]);},busy=ids.filter(function(id){return fresh[id].length;}),quiet=ids.filter(function(id){return !fresh[id].length;});
    return '<details id="follow-list"'+((state.open==null?news>0:state.open)?' open':'')+'><summary><span class="follow-name">Stories you follow</span> <span class="follow-note">'+ids.length+' · '+(news?news+' new report'+(news===1?'':'s')+' in this briefing':'nothing new in this briefing')+'</span></summary>'+
      busy.map(row).join('')+(busy.length && quiet.length?'<details class="follow-row follow-quiet" data-follow-time="quiet"><summary class="follow-note">'+quiet.length+' with nothing new</summary>'+quiet.map(row).join('')+'</details>':quiet.map(row).join(''))+
      (left.length?'<div class="follow-row follow-note">The morning briefing searches for the '+(ids.length-left.length)+' stories with the latest reports. Stop following one to bring the next one in.</div>':'')+'</details>';
  }
  function lineHtml(hit,ask,key,story) {
    if(ask){var asked=state.items[ask.id];return asked?'<span>Part of a story you follow? <q>'+esc(bare(asked.headline))+'</q></span><span class="follow-acts">'+act('add',ask.id,key,'Yes, add it')+act('not',ask.id,key,'No')+'</span>':'';}
    if(!hit || !hit.update)return '';
    var figures=newFigures(hit.item,key,story);
    return '<span>From a story you follow: <q>'+esc(bare(hit.item.headline))+'</q>.'+(figures?' <b>New figures since '+esc(shortDay(figures.since))+': '+esc(figures.figures.join(', '))+'.</b>':'')+'</span><span class="follow-acts">'+act('not',hit.id,key,'Not this story')+'</span>';
  }
  // A pass over the cards, like the New and Seen badges, so it works whether
  // the archive, the follows or the briefing arrives last.
  function paint() {
    var out=root.document.getElementById('today-out'),data=root._currentData,ready=!!(data && data.sections && state.items && state.uid===uid());
    if(!out)return;
    out.querySelectorAll('[data-card-act="follow"]').forEach(function(button){
      var card=button.closest('.card'),story=data && (data.sections[button.dataset.sec] || [])[Number(button.dataset.idx)],key=keyOf(story && story.headline);
      var hit=ready && key?find(state.items,key):null,ask=ready && !hit?state.maybe.find(function(m){return m.key===key;}):null;
      var on=!!(hit && !hit.update),line=card && card.querySelector('.follow-line'),html=ready?lineHtml(hit,ask,key,story):'',body=card && card.querySelector('.card-main > .card-body');
      button.textContent=on?'✓ Following':'＋ Follow';button.setAttribute('aria-pressed',String(on));button.hidden=!!(hit && hit.update);button.disabled=state.busy;
      if(!html || !body){if(line)line.remove();return;}
      if(!line){line=root.document.createElement('div');line.className='follow-line';body.insertAdjacentElement('afterend',line);}
      line.innerHTML=html;
    });
    var panel=root.document.getElementById('follow-panel');
    if(!ready || !Object.keys(state.items).length){if(panel)panel.remove();return;}
    if(!panel || panel.parentElement!==out){panel=root.document.createElement('section');panel.id='follow-panel';panel.className='follow-panel';panel.setAttribute('data-group','today');panel.setAttribute('aria-label','Stories you follow');out.insertAdjacentElement('afterbegin',panel);
      if(typeof root.applyRelevanceFilter==='function')root.applyRelevanceFilter();}
    // Drawing again must not shut what he has open.
    var opened=Array.prototype.map.call(panel.querySelectorAll('[data-follow-time][open]'),function(d){return d.dataset.followTime;});
    panel.innerHTML=panelHtml(dayOf(data));
    panel.querySelectorAll('[data-follow-time]').forEach(function(d){if(opened.indexOf(d.dataset.followTime)>=0)d.open=true;});
    var list=root.document.getElementById('follow-list');
    if(list)list.querySelector('summary').addEventListener('click',function(){state.open=!list.open;});
  }
  // Clear matches are saved once found, so a story keeps its reports after
  // they leave the briefings on hand.
  function look() {
    if(!state.items || !root._currentData || !root.StoryRunsCore){state.maybe=[];state.read='';return;}
    // The page asks at every load and render: read again only when something
    // changed, a second briefing generated on the same day included.
    var day=dayOf(root._currentData),read=[day,root._currentData.date,arr(root._briefingHistory).length].concat(root.StoryRunsCore.stories(root._currentData).map(function(s){return keyOf(s.story && s.story.headline)+'@'+(s.story && s.story.follows || '');}),Object.keys(state.items).map(function(id){var i=state.items[id];return id+i.updates.map(function(u){return u.key;})+'!'+i.not;})).join('|');
    if(read===state.read)return;
    state.read=read;
    var found=scan(state.items,entriesFrom(root._briefingHistory,root._currentData));
    state.maybe=found.maybe.filter(function(f){return f.day===day;});
    var fresh=found.sure.filter(function(f){return !state.tried[f.id+f.key];});
    if(!fresh.length)return;
    fresh.forEach(function(f){state.tried[f.id+f.key]=1;});
    state.items=add(state.items,fresh);
    var who=uid();
    root.fbUpdateFollows(function(saved){return add(saved,fresh);}).then(function(items){if(items && who===uid()){state.items=clean(items);paint();}})
      .catch(function(e){console.warn('Follow: reports not saved',e);});
  }
  root.applyStoryFollows=function() {
    var who=uid();
    if(state.uid!==who){state.uid=who;state.items=null;state.maybe=[];state.tried={};state.open=null;state.loading=false;state.read='';}
    if(who && !state.items && !state.loading && typeof root.fbLoadFollows==='function'){
      state.loading=true;
      root.fbLoadFollows(who).then(function(items){if(state.uid!==who)return;state.items=clean(items);look();paint();})
        .catch(function(e){console.warn('Follow: could not load',e);}).then(function(){if(state.uid===who)state.loading=false;});
    }
    look();paint();
  };
  function save(change,done) {
    var who=uid();
    if(!who || !state.items){
      toast(who?'Your followed stories have not loaded yet. Try again in a moment.':'Sign in to follow a story','warn');
      if(who)root.applyStoryFollows();
      return Promise.resolve();
    }
    if(state.busy)return Promise.resolve();
    state.busy=true;paint();
    return root.fbUpdateFollows(change).then(function(items){if(who!==uid())return;state.items=clean(items);if(done)done();})
      .catch(function(e){console.warn('Follow: not saved',e);if(who===uid())toast(e && e.follow || 'Could not save. Check your connection and try again.','warn');})
      .then(function(){state.busy=false;if(who!==uid())return;look();paint();});
  }
  // The Follow button on a card: start, or stop when it is pressed.
  root.toggleStoryFollow=function(story,section) {
    var data=root._currentData,day=dayOf(data),hit=state.items?find(state.items,keyOf(story && story.headline)):null;
    if(hit)return save(function(items){return stop(items,hit.id);},function(){toast('Stopped following');});
    return save(function(items){
      var next=start(items,story,section,day,Date.now());
      if(next.error)throw Object.assign(Error(next.error),{follow:next.error==='limit'?'You already follow '+LIMIT+' stories. Stop one to add another.':'This story cannot be followed.'});
      return next.items;
    },function(){toast('Following. New reports on it will be marked in your briefing.');});
  };
  root.resetStoryFollows=function(){state={uid:'',items:null,loading:false,busy:false,maybe:[],tried:{},open:null,read:''};if(root.document)paint();};
  if(root.document)root.document.addEventListener('click',function(event){
    var button=event.target && event.target.closest?event.target.closest('[data-follow-act]'):null;
    if(!button)return;
    var name=button.dataset.followAct,id=button.dataset.followId,key=button.dataset.followKey;
    if(name==='jump'){
      var target=Array.prototype.find.call(root.document.querySelectorAll('#today-out [data-card-act="follow"]'),function(b){var s=(root._currentData.sections[b.dataset.sec] || [])[Number(b.dataset.idx)];return keyOf(s && s.headline)===key;});
      if(target)target.closest('.card').scrollIntoView({behavior:'smooth',block:'center'});
    } else if(name==='stop')save(function(items){return stop(items,id);},function(){toast('Stopped following');});
    else if(name==='not')save(function(items){return refuse(items,id,key);});
    else if(name==='add'){
      var ask=state.maybe.find(function(m){return m.id===id && m.key===key;});
      if(ask)save(function(items){return add(items,[ask]);},function(){toast('Added to the story');});
    }
  });
})(typeof globalThis!=='undefined'?globalThis:this);
