(function(root) {
  'use strict';
  // "This week" on Today: the week's commitments with a daily tick, and the weekly
  // review that scores the week and sets the next. Saved to
  // briefings-bob/review-<uid> through fbUpdateReview, which applies each change
  // to the latest copy inside a transaction, so a tick on another device is kept.
  var state={token:0,weeks:null,loadedAt:0,available:false,busy:false,inputs:null,editing:false};
  var el=function(id){return document.getElementById(id);};
  var esc=function(v){return String(v==null?'':v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');};
  var W=function(){return root.WeeklyReviewCore;};
  var DOW=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
  function label(d){return new Intl.DateTimeFormat('en-GB',{timeZone:'UTC',weekday:'short',day:'numeric',month:'short'}).format(new Date(d+'T00:00:00Z'));}
  function range(start){return label(start)+' – '+label(W().offset(start,6));}
  function note(t){var n=el('weekly-status');if(n)n.textContent=t || '';}
  function areaOptions(selected){return W().AREAS.map(function(a){return '<option value="'+a[0]+'"'+(a[0]===selected?' selected':'')+'>'+esc(a[1])+'</option>';}).join('');}

  // Today keeps a card in "More on Today" while it has nothing live (index.html,
  // arrangeTodayCards). The week is live with commitments this week or next, or
  // a set week waiting for its review; a bare "choose your commitments" is not.
  function quiet(box,on){if(typeof root.markTodayQuiet==='function')root.markTodayQuiet(box,on);}
  function weekLive() {
    var C=W(),d=C.today(),start=C.weekStart(d),has=function(k){return !!(state.weeks[k] && state.weeks[k].commitments.length);};
    return has(start) || has(C.offset(start,7)) || !!C.plan(state.weeks,d).review;
  }
  function paintCard(){var card=el('weekly-card');if(!card)return;card.innerHTML=cardHtml();quiet(card,!weekLive());}
  function cardHtml() {
    var C=W(),d=C.today(),start=C.weekStart(d),week=state.weeks[start],p=C.plan(state.weeks,d),days=C.weekDays(start);
    var list=week?week.commitments:[],nextWeek=state.weeks[C.offset(start,7)],upcoming=!list.length && nextWeek && nextWeek.commitments.length?nextWeek.commitments:[];
    var ask=p.review?(p.review===start?'Sunday: review this week'+(p.set?' and set next week’s commitments.':'.'):'Last week is not reviewed yet.')
      :p.set===start?'Choose your commitments for this week.':'Plan next week: choose your commitments.';
    var due=p.due?'<div class="weekly-due"><span>'+esc(ask)+'</span>'+
      '<button type="button" class="tool-chip weekly-primary" onclick="openWeeklyReview()" '+(state.available && !state.busy?'':'disabled')+'>'+(p.review?'Start weekly review':p.set===start?'Set this week':'Plan next week')+'</button></div>':'';
    var soon=upcoming.length?'<div class="flights-note">Next week, starts Monday:</div><ul class="weekly-list">'+upcoming.map(function(c){return '<li class="weekly-item"><div class="weekly-item-text"><span class="weekly-area">'+esc(C.areaLabel(c.area))+'</span> '+esc(c.text)+'</div></li>';}).join('')+'</ul>':'';
    var rows=list.map(function(c){
      var pr=C.progress(c,d);
      return '<li class="weekly-item"><div class="weekly-item-text"><span class="weekly-area">'+esc(C.areaLabel(c.area))+'</span> '+esc(c.text)+(c.measure?'<div class="flights-note">How you’ll know: '+esc(c.measure)+'</div>':'')+(root.HealthCore && root.HealthCore.targetOf(c.text+' '+(c.measure || ''))?'<div class="flights-note weekly-auto-note">Ticks itself from Apple Health ('+esc(root.HealthCore.targetOf(c.text+' '+(c.measure || '')).label)+')'+(root.HealthCore.targetOf(c.text+' '+(c.measure || '')).basis==='asleep'?' · needs recorded sleep (an Apple Watch or sleep app); time in bed does not count':'')+'</div>':'')+'</div>'+
        '<div class="weekly-dots" aria-label="'+esc('Ticked on '+pr.ticked+' of '+pr.elapsed+' days so far')+'">'+days.map(function(x,i){var on=c.ticks.indexOf(x)>=0,auto=on && (c.auto || []).indexOf(x)>=0;return '<span class="weekly-dot'+(on?' is-on':'')+(auto?' is-auto':'')+(x===d?' is-today':'')+(x>d?' is-future':'')+'" title="'+esc(DOW[i]+(auto?' · done, from Apple Health':on?' · done':''))+'"></span>';}).join('')+'</div>'+
        '<button type="button" class="tool-chip" aria-pressed="'+pr.today+'" onclick="weeklyTick(\''+esc(c.id)+'\')" '+(state.available && !state.busy?'':'disabled')+'>'+(pr.today?'✓ Done today':'Did it today')+'</button></li>';
    }).join('');
    return '<div class="weekly-head"><h2 id="weekly-title">This week</h2><span class="flights-note">'+esc(range(start))+'</span>'+
      (list.length && !p.due?'<button type="button" class="tool-chip" onclick="openWeeklyReview()" '+(state.available && !state.busy?'':'disabled')+'>Edit</button>':'')+'</div>'+
      due+(rows?'<ul class="weekly-list">'+rows+'</ul>':'')+soon+'<p class="flights-note" id="weekly-status" role="status"></p>';
  }
  root.renderWeeklyCard=async function(force) {
    var card=el('weekly-card');if(!card)return;
    var uid=root._firebaseUid;
    if(!uid || typeof root.fbLoadReview!=='function'){card.hidden=true;return;}
    card.hidden=false;
    if(state.weeks && !force && Date.now()-state.loadedAt<60000){paintCard();return;}
    var token=++state.token;
    if(!state.weeks)card.innerHTML='<div class="weekly-head"><h2 id="weekly-title">This week</h2></div><p class="flights-note">Loading your week…</p>';
    try {
      var weeks=await root.fbLoadReview();
      if(token!==state.token || uid!==root._firebaseUid)return;
      state.weeks=W().cleanWeeks(weeks);state.available=true;state.loadedAt=Date.now();
      paintCard();
    } catch(e) {
      if(token!==state.token)return;
      state.weeks=state.weeks || {};state.available=false;
      paintCard();note('Your week could not load, so changes are paused to protect it. Reload to try again.');
    }
  };
  async function update(mutate,done,fail) {
    if(state.busy || !state.available)return;
    var uid=root._firebaseUid,token=state.token;state.busy=true;
    paintCard();
    try {
      var weeks=await root.fbUpdateReview(function(latest){return mutate(W().cleanWeeks(latest));});
      if(token!==state.token || uid!==root._firebaseUid)return;
      state.weeks=W().cleanWeeks(weeks);state.loadedAt=Date.now();state.busy=false;
      paintCard();
      if(done)done();
    } catch(e) {
      if(token!==state.token)return;
      var msg=e && e.message || 'Could not save. Try again.';
      state.busy=false;paintCard();note(msg);
      if(fail)fail(msg);
    }
  }
  root.weeklyTick=function(id) {
    var C=W(),d=C.today(),start=C.weekStart(d);
    return update(function(weeks){
      var week=weeks[start],c=week && week.commitments.filter(function(x){return x.id===id;})[0];
      if(!c)throw new Error('That commitment is no longer in this week. Reload to see the latest.');
      if(c.ticks.indexOf(d)>=0) {
        c.ticks=c.ticks.filter(function(x){return x!==d;});
        if((c.auto || []).indexOf(d)>=0){c.auto=c.auto.filter(function(x){return x!==d;});c.autoOff=(c.autoOff || []).concat(d);}
      } else c.ticks=c.ticks.concat(d);
      return weeks;
    });
  };

  // Records the review draws on, read only when the review opens. Each one is
  // optional: a source that fails is simply left out of the facts.
  async function loadInputs() {
    var uid=root._firebaseUid,owner=!root.daybookMember;
    var calls=[
      typeof root.fbLoadUsage==='function'?root.fbLoadUsage(uid):null,
      typeof root.fbLoadDecisions==='function'?root.fbLoadDecisions(true):null,
      owner && typeof root.fbLoadMeetings==='function'?root.fbLoadMeetings(uid):null,
      typeof root.fbLoadDaybookEvents==='function'?root.fbLoadDaybookEvents():null,
      owner && typeof root.fbLoadPokerHQTourneys==='function'?root.fbLoadPokerHQTourneys():null,
      typeof root.fbLoadGoals==='function'?root.fbLoadGoals(uid):null,
      owner && typeof root.fbLoadWeeklyMirror==='function'?root.fbLoadWeeklyMirror(uid):null,
      typeof root.fbLoadCommandPrefs==='function'?root.fbLoadCommandPrefs(true):null,
      owner && typeof root.fbLoadHealthBasics==='function'?root.fbLoadHealthBasics(uid):null,
      typeof root.fbLoadLifestyle==='function'?root.fbLoadLifestyle(uid):null,
      owner && typeof root.fbLoadHealthResearch==='function'?root.fbLoadHealthResearch(uid):null];
    var r=await Promise.allSettled(calls.map(function(c){return Promise.resolve(c);}));
    var v=function(i){return r[i].status==='fulfilled'?r[i].value:null;};
    var K=root.DaybookCalendarCore,meetings=v(2),manual=v(3) || [];
    var events=K?K.build({meetings:meetings,manual:manual}):[];
    var windows=K && meetings?K.offWindows({meetings:meetings,manual:manual}).map(function(w){return Object.assign({},w,{label:label(w.start)+' – '+label(w.end)});}):[];
    var starred=K?(v(4) || []).filter(function(t){return t && t.planning===true;}).map(function(t){var dd=K.pokerDate(t.date);return dd?{day:dd,name:String(t.name || 'Tournament').slice(0,100),venue:String(t.venue || '').split(',')[0].trim().slice(0,60),label:label(dd)}:null;}).filter(Boolean):[];
    var mirrors=v(6) || {},lastKey=Object.keys(mirrors).sort().pop(),last=lastKey && mirrors[lastKey];
    var prefs=v(7),sets=prefs && prefs.evidenceSets && Array.isArray(prefs.evidenceSets.sets)?prefs.evidenceSets.sets:[];
    return {practiceMove:root.Practice?.idea(),usage:v(0),decisions:v(1) || [],evidenceSets:sets,calendarDays:meetings && meetings.days || [],events:events,pokerStarred:starred,goals:v(5) || [],windows:windows,
      tryNext:last && last.try_next && last.try_next.action || '',
      checkupIdea:root.CheckupCore && v(8)?root.CheckupCore.idea(root.CheckupCore.plan(v(8),W().today())):null,
      lifestyle:v(9),research:v(10),
      researchTry:typeof root.healthResearchTry==='function'?root.healthResearchTry(v(10)):null};
  }
  function rowHtml(c,i) {
    return '<div class="weekly-row" data-id="'+esc(c.id || '')+'"><select aria-label="Area" class="weekly-row-area">'+areaOptions(c.area || W().FOCUS[i] || 'life')+'</select>'+
      '<input class="weekly-row-text" maxlength="140" placeholder="'+(i===0?'What will you do? e.g. Submit two reports before Friday':'Another commitment (optional)')+'" value="'+esc(c.text || '')+'" aria-label="Commitment '+(i+1)+'">'+
      '<input class="weekly-row-measure" maxlength="100" placeholder="How you’ll know (optional)" value="'+esc(c.measure || '')+'" aria-label="How you will know, commitment '+(i+1)+'"></div>';
  }
  // Three rows to start, or the week's own plus one empty, up to MAX (ten).
  function setRows(p,set) {
    var existing=state.weeks[set] && state.weeks[set].commitments || [];
    var rows='',n=Math.min(W().MAX,Math.max(3,existing.length+1));
    for(var i=0;i<n;i++)rows+=rowHtml(existing[i] || {},i);
    return rows;
  }
  function formRows(){return document.querySelectorAll?Array.prototype.slice.call(document.querySelectorAll('#weekly-rows .weekly-row')):[];}
  function formNote(t){var n=el('weekly-review-status');if(n)n.textContent=t || '';}
  function addRowShown(){var b=el('weekly-add-row');if(b)b.hidden=formRows().length>=W().MAX;}
  // One more empty row at the end; the rows already typed in are left as they are.
  function addRow() {
    var box=el('weekly-rows'),rows=formRows();
    if(!box || rows.length>=W().MAX || typeof box.insertAdjacentHTML!=='function')return null;
    box.insertAdjacentHTML('beforeend',rowHtml({},rows.length));
    rows=formRows();addRowShown();
    return rows[rows.length-1] || null;
  }
  root.weeklyAddRow=function() {
    var row=addRow();
    if(!row){formNote('That is ten, the most a week holds.');return;}
    formNote('');var input=row.querySelector('.weekly-row-text');if(input && input.focus)input.focus();
  };
  function reviewHtml(p,inputs) {
    var C=W(),html='<div class="weekly-review-head"><h2>Weekly review</h2><button type="button" class="tool-chip" onclick="closeWeeklyReview()">Close</button></div>';
    if(p.review) {
      var L=root.LifestyleCore,lifestyleFacts=L && inputs.lifestyle?L.weekFacts(inputs.lifestyle.days,p.review).map(function(f){return f.text;}):[];
      var lb=C.lookback(Object.assign({weeks:state.weeks},inputs,{lifestyleFacts:lifestyleFacts}),p.review),week=state.weeks[p.review];
      html+='<section class="weekly-step"><h3>1 · Looking back · '+esc(range(p.review))+'</h3>'+
        (lb.facts.length?'<ul class="weekly-facts">'+lb.facts.map(function(f){return '<li><span class="weekly-area">'+esc(f.source)+'</span> '+esc(f.text)+'</li>';}).join('')+'</ul>':'')+
        (lb.thin?'<p class="flights-note">Not much was recorded this week. That is a record, not a verdict: the review only sees what was saved.</p>':'')+
        (typeof root.healthResearchReviewHtml==='function'?root.healthResearchReviewHtml(inputs.research,p.review):'')+'</section>'+
        '<section class="weekly-step"><h3>2 · How did they go?</h3>'+week.commitments.map(function(c){
          return '<fieldset class="weekly-result" data-id="'+esc(c.id)+'"><legend>'+esc(c.text)+' <span class="flights-note">· ticked '+c.ticks.length+' of 7 days</span></legend>'+
            C.RESULTS.map(function(r){return '<label><input type="radio" name="weekly-res-'+esc(c.id)+'" value="'+r+'"'+(c.result===r?' checked':'')+'> '+(r==='done'?'Done':r==='partly'?'Partly':'Missed')+'</label>';}).join('')+'</fieldset>';
        }).join('')+'<label class="weekly-reflect">One line: what helped, or what got in the way? (optional)<textarea id="weekly-reflection" maxlength="400">'+esc(week.reflection)+'</textarea></label></section>';
    }
    if(p.set) {
      var ideas=C.suggestions(Object.assign({weeks:state.weeks},inputs),p.set),have=(state.weeks[p.set] && state.weeks[p.set].commitments || []).map(function(c){return c.text.toLowerCase();});
      html+='<section class="weekly-step"><h3>'+(p.review?'3 · ':'')+'Commitments for '+esc(range(p.set))+'</h3><p class="flights-note">Three is a good start; add more if you want, up to ten. Small and checkable beats ambitious: something you can tick on a good day.</p>'+
        '<div id="weekly-rows">'+setRows(p,p.set)+'</div>'+
        '<button type="button" class="tool-chip" id="weekly-add-row" onclick="weeklyAddRow()"'+(Math.max(3,have.length+1)>=C.MAX?' hidden':'')+'>＋ Add another</button>'+
        (ideas.length?'<div class="flights-note">Ideas from your records (tap one to add it):</div><div class="weekly-ideas">'+ideas.map(function(s,i){return '<button type="button" class="tool-chip" id="weekly-idea-'+i+'" title="'+esc(s.why)+'" onclick="weeklyUseIdea('+i+')">'+(have.indexOf(s.text.toLowerCase())>=0?'✓ ':'＋ ')+esc(s.text)+'</button>';}).join('')+'</div>':'')+
        '<p class="flights-note" id="weekly-review-status" role="status"></p></section>';
      state.ideas=ideas;
    }
    html+='<div class="weekly-actions"><button type="button" class="tool-chip weekly-primary" onclick="saveWeeklyReview()">'+(p.review?'Save review':'Save commitments')+'</button>'+
      (typeof root.openWeeklyRead==='function' && !root.daybookMember?'<button type="button" class="tool-chip" onclick="openWeeklyRead()">Read your week back (AI)</button>':'')+'</div>';
    return html;
  }
  root.openWeeklyReview=async function() {
    var box=el('weekly-review');if(!box || !state.weeks || !state.available)return;
    var C=W(),d=C.today(),p=C.plan(state.weeks,d);
    if(!p.due)p={review:'',set:C.weekStart(d),due:false};
    state.plan=p;box.hidden=false;box.innerHTML='<p class="flights-note">Gathering your week…</p>';
    if(box.scrollIntoView)box.scrollIntoView({behavior:'smooth',block:'start'});
    var token=state.token;
    try { state.inputs=await loadInputs(); } catch(e) { state.inputs={}; }
    if(token!==state.token)return;
    box.innerHTML=reviewHtml(p,state.inputs);
  };
  root.closeWeeklyReview=function(){var box=el('weekly-review');if(box){box.hidden=true;box.innerHTML='';}};
  // One tap: the idea goes in the first empty row, or a new row when all are
  // filled (up to ten). Save commitments keeps it with the rest.
  root.weeklyUseIdea=function(i) {
    var idea=state.ideas && state.ideas[i];if(!idea)return;
    var rows=formRows(),value=function(r){return r.querySelector('.weekly-row-text').value.trim();};
    if(rows.some(function(r){return value(r).toLowerCase()===idea.text.toLowerCase();})){formNote('That one is already on your list.');return;}
    var row=rows.filter(function(r){return !value(r);})[0] || addRow();
    if(!row){formNote('That is ten, the most a week holds. Clear one to use this idea.');return;}
    row.querySelector('.weekly-row-text').value=idea.text;row.querySelector('.weekly-row-area').value=idea.area;
    var chip=el('weekly-idea-'+i);if(chip)chip.textContent='✓ '+idea.text;
    formNote('Added: '+idea.text.replace(/[.!?]+$/,'')+'. Save commitments to keep it.');
  };
  // Reads the open review form: results for the reviewed week, rows for the set week.
  function readForm(p) {
    var q=function(s){return document.querySelectorAll?Array.prototype.slice.call(document.querySelectorAll(s)):[];};
    var results={};q('#weekly-review .weekly-result').forEach(function(f){var c=f.querySelector('input:checked');if(c)results[f.getAttribute('data-id')]=c.value;});
    var rows=q('#weekly-rows .weekly-row').map(function(r){return {id:r.getAttribute('data-id') || '',area:r.querySelector('.weekly-row-area').value,text:r.querySelector('.weekly-row-text').value.trim(),measure:r.querySelector('.weekly-row-measure').value.trim()};}).filter(function(r){return r.text;});
    return {results:results,reflection:el('weekly-reflection')?el('weekly-reflection').value:'',rows:rows};
  }
  root.saveWeeklyReview=function() {
    var p=state.plan,C=W();if(!p)return Promise.resolve();
    var form=readForm(p),now=new Date().toISOString();
    if(p.review && Object.keys(form.results).length<state.weeks[p.review].commitments.length){note('Mark each commitment done, partly or missed first.');return Promise.resolve();}
    return update(function(weeks) {
      if(p.review) {
        var w=weeks[p.review];if(!w)throw new Error('That week changed on another device. Reload and review again.');
        w.commitments.forEach(function(c){if(form.results[c.id])c.result=form.results[c.id];});
        w.reflection=String(form.reflection || '').trim().slice(0,400);w.reviewedAt=now;
      }
      if(p.set) {
        var prior=weeks[p.set] || {start:p.set,commitments:[]};
        var kept={};prior.commitments.forEach(function(c){kept[c.id]=c;});
        prior.commitments=form.rows.slice(0,C.MAX).map(function(r){var old=kept[r.id];var same=old && old.text===r.text;return {id:old?old.id:C.newId(),area:r.area,text:r.text,measure:r.measure,ticks:same?old.ticks:[],result:same?old.result:'',auto:same?old.auto || []:[],autoOff:same?old.autoOff || []:[]};});
        prior.setAt=now;weeks[p.set]=prior;
      }
      return weeks;
    },function() {
      root.closeWeeklyReview();
      note(p.review?'Week reviewed'+(p.set?' and next week set':'')+'.':'Commitments saved. Tick one on any day you move it forward.');
    });
  };
  // ── Morning check-in, by the Generate button (step 2 of the 11 Oct audit) ──
  // One question, one tap (WeeklyReviewCore.checkin). A pick or a tick is saved
  // to the week exactly like the card's own; "Not now" and "No" only hide the
  // question for the day on this device, a convenience kept in localStorage.
  var CHECKIN_STORE='daybook-checkin';
  function answeredToday(d) {
    var keys=state.answered && state.answered.day===d?Object.assign({},state.answered.keys):{};
    try { var s=JSON.parse(root.localStorage.getItem(CHECKIN_STORE) || 'null'); if(s && s.day===d && s.keys && typeof s.keys==='object')Object.assign(keys,s.keys); } catch(e) {}
    return keys;
  }
  function markAnswered(d,key) {
    var keys=answeredToday(d);keys[key]=true;state.answered={day:d,keys:keys};
    try { root.localStorage.setItem(CHECKIN_STORE,JSON.stringify({day:d,keys:keys})); } catch(e) {}
  }
  function checkinNote(t){var n=el('checkin-status');if(n)n.textContent=t || '';}
  // Lane 5: once the commitment question is done (or there is none), one
  // lifestyle question about yesterday (lib/lifestyle-core.js), one tap, a
  // different one each day. Answers go to lifestyle-<uid>.
  async function lifestyleDoc(force) {
    if(typeof root.fbLoadLifestyle!=='function')return null;
    if(force || !state.lifestyle || Date.now()-(state.lifestyleAt || 0)>600000){
      try { state.lifestyle=await root.fbLoadLifestyle(root._firebaseUid) || {}; state.lifestyleAt=Date.now(); } catch(e) { return null; }
    }
    return state.lifestyle;
  }
  function lifestyleHtml(q) {
    return '<div class="checkin-q">'+esc(q.q)+'</div><div class="checkin-choices">'+
      q.options.map(function(o){return '<button type="button" class="tool-chip checkin-choice" data-track="lifestyle_'+esc(q.id)+'" onclick="checkinLifestyle(\''+esc(o[0])+'\')">'+esc(o[1])+'</button>';}).join('')+
      '<button type="button" class="tool-chip" data-track="lifestyle_later" onclick="checkinLifestyleLater()">Not now</button></div>'+
      '<p class="flights-note">About '+esc(label(q.day))+'. One question a day; the answers add up in your Sunday review.</p>';
  }
  function checkinHtml(q) {
    var C=W(),off=state.busy || !state.available?' disabled':'';
    var html='<div class="checkin-kicker">Morning check-in · one tap</div>';
    if(q.kind==='set') {
      html+='<div class="checkin-q">One thing for '+(q.next?'next week':'this week')+' <span class="flights-note">'+esc(range(q.week))+'</span></div><div class="checkin-choices">'+
        q.ideas.map(function(s,i){return '<button type="button" class="tool-chip checkin-choice" data-track="checkin_pick" title="'+esc(s.why)+'" onclick="checkinPick('+i+')"'+off+'><span class="weekly-area">'+esc(C.areaLabel(s.area))+'</span> '+esc(s.text)+'</button>';}).join('')+
        '<button type="button" class="tool-chip" data-track="checkin_later" onclick="checkinLater()"'+off+'>Not now</button></div>'+
        '<p class="flights-note">Ideas from your records, in your focus order. Your pick goes on This week at the top, where you can change it.</p>';
    } else {
      html+='<div class="checkin-q">Did you move this forward '+(q.day===C.offset(C.today(),-1)?'yesterday, ':'on ')+esc(label(q.day))+'?</div>'+
        '<div class="checkin-item"><span class="weekly-area">'+esc(C.areaLabel(q.commitment.area))+'</span> '+esc(q.commitment.text)+'</div><div class="checkin-choices">'+
        '<button type="button" class="tool-chip weekly-primary" data-track="checkin_yes" onclick="checkinAnswer(true)"'+off+'>Yes, I did</button>'+
        '<button type="button" class="tool-chip" data-track="checkin_no" onclick="checkinAnswer(false)"'+off+'>No</button></div>';
    }
    return html+'<p class="flights-note" id="checkin-status" role="status"></p>';
  }
  root.renderCheckin=async function() {
    var box=el('checkin');if(!box)return;
    if(!root._firebaseUid || typeof root.fbLoadReview!=='function'){box.hidden=true;return;}
    var token=state.checkinToken=(state.checkinToken || 0)+1;
    if(!state.weeks && typeof root.renderWeeklyCard==='function')await root.renderWeeklyCard();
    if(token!==state.checkinToken)return;
    if(!state.weeks || !state.available){box.hidden=true;return;}
    var C=W(),d=C.today(),p=C.plan(state.weeks,d),ideas=[];
    // His records feed the ideas; read only when a week needs setting, and reused for ten minutes.
    if(p.set && !answeredToday(d)['set:'+p.set]) {
      if(!state.inputs || Date.now()-(state.inputsAt || 0)>600000){try { state.inputs=await loadInputs(); } catch(e) { state.inputs={}; }state.inputsAt=Date.now();}
      if(token!==state.checkinToken)return;
      ideas=C.suggestions(Object.assign({weeks:state.weeks},state.inputs),p.set);
    }
    var q=state.checkin=C.checkin(state.weeks,d,ideas,answeredToday(d)),done=state.checkinNote,life=null;
    state.checkinNote='';
    if(!q && root.LifestyleCore) {
      var doc=await lifestyleDoc();
      if(token!==state.checkinToken)return;
      life=state.lifestyleQ=doc?root.LifestyleCore.pick(doc,d,!!answeredToday(d).lifestyle):null;
    }
    if(!q && !life && !done){box.hidden=true;box.innerHTML='';return;}
    quiet(box,!!(q && q.kind==='set'));
    box.hidden=false;
    box.innerHTML=q?checkinHtml(q):'<div class="checkin-kicker">Morning check-in'+(life?' · one tap':'')+'</div>'+(life?lifestyleHtml(life):'')+'<p class="flights-note" id="checkin-status" role="status"></p>';
    if(done)checkinNote(done);
  };
  root.checkinPick=function(i) {
    var q=state.checkin,idea=q && q.kind==='set' && q.ideas[i];if(!idea)return Promise.resolve();
    var C=W();
    return update(function(weeks) {
      var w=weeks[q.week] || {start:q.week,commitments:[]};
      if(!w.commitments.some(function(c){return c.text.toLowerCase()===idea.text.toLowerCase();})) {
        if(w.commitments.length>=C.MAX)throw new Error('That week already has ten commitments, the most it holds.');
        w.commitments.push({id:C.newId(),area:idea.area,text:idea.text,measure:'',ticks:[],result:''});
      }
      if(!w.setAt)w.setAt=new Date().toISOString();
      weeks[q.week]=w;return weeks;
    },function() {
      state.checkinNote='Set for '+(q.next?'next week':'this week')+': '+idea.text+'. It is on This week at the top; tick it on a day you move it forward.';
      return root.renderCheckin();
    },checkinNote);
  };
  root.checkinAnswer=function(yes) {
    var q=state.checkin;if(!q || q.kind!=='tick')return Promise.resolve();
    var d=W().today();
    if(!yes){markAnswered(d,q.key);state.checkinNote='Noted. Tick it on This week on a day you do.';return root.renderCheckin();}
    return update(function(weeks) {
      var w=weeks[q.week],c=w && w.commitments.filter(function(x){return x.id===q.commitment.id;})[0];
      if(!c)throw new Error('That commitment is no longer in that week. Reload to see the latest.');
      if(c.ticks.indexOf(q.day)<0)c.ticks=c.ticks.concat(q.day);
      return weeks;
    },function() {
      markAnswered(d,q.key);state.checkinNote='Ticked for '+label(q.day)+'.';
      return root.renderCheckin();
    },checkinNote);
  };
  root.checkinLifestyle=async function(value) {
    var q=state.lifestyleQ,d=W().today();
    if(!q || typeof root.fbSaveLifestyle!=='function')return;
    try {
      await root.fbSaveLifestyle(q.day,q.id,value,d);
      var doc=state.lifestyle || {};doc.days=doc.days || {};doc.days[q.day]=Object.assign({},doc.days[q.day]);doc.days[q.day][q.id]=value;doc.askedOn=d;state.lifestyle=doc;
      state.checkinNote='Noted for '+label(q.day)+'.';
    } catch(e) {
      state.checkinNote='Could not save that answer. Check the connection and try again.';
    }
    return root.renderCheckin();
  };
  root.checkinLifestyleLater=function(){markAnswered(W().today(),'lifestyle');return root.renderCheckin();};
  root.checkinLater=function(){var q=state.checkin;if(!q)return Promise.resolve();markAnswered(W().today(),q.key);return root.renderCheckin();};
  root.resetWeeklyReview=function(){state.token++;state.weeks=null;state.available=false;state.busy=false;state.inputs=null;state.plan=null;state.checkin=null;state.answered=null;state.checkinNote='';state.lifestyle=null;state.lifestyleQ=null;root.closeWeeklyReview();if(el('weekly-card')){el('weekly-card').hidden=true;el('weekly-card').innerHTML='';}if(el('checkin')){el('checkin').hidden=true;el('checkin').innerHTML='';}};
})(typeof window!=='undefined'?window:globalThis);
