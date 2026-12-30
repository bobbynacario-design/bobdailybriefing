(function(root){
  'use strict';
  if(typeof document==='undefined')return;
  var state={token:0,feed:null,choices:{},prefs:null,calendar:null,cpe:null,paid:null,paidChoices:{},editStart:false,busy:false,building:0,loaded:false};
  var C=root.ScoutCore,el=function(id){return document.getElementById(id);};
  function esc(v){return String(v||'').replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
  function notice(v){if(el('scout-status'))el('scout-status').textContent=v;}
  // A build waits about two minutes on the search and the page checks: the
  // app's turning ring and a timer count up, with "longer than usual" past three.
  function working(text,since){var s=el('scout-status');if(!s)return;if(typeof root.aiWorkingHtml==='function')s.innerHTML=root.aiWorkingHtml(text,{since:since,slow:180});else s.textContent=text+'…';}
  // The work calendar opens unfolded (Bob, 18 Oct: calendar and CPE card near
  // the top); folding it is remembered while the page is open.
  // The CPE log starts folded at the foot of the page (Bob, 25 Dec: he is not an
  // active CIA member); opening it is remembered the same way.
  var expanded={},drafts={},notesOpen={},calendarOpen=true,cpeOpen=false,cpeYear='';
  function log(){return state.cpe&&state.cpe.entries||{};}
  function over(v,day){return C.over(v,day,log(),Date.now());}
  // Everything on the page, one card for each thing: a weekly pick found again
  // at another link is merged, and his own copy is the one kept.
  function items(){var map={};Object.values(state.choices).forEach(function(c){var v=c&&C.choiceItem(c.item);if(v)map[v.id]=v;});C.restore(state.feed&&state.feed.items).forEach(function(v){map[v.id]=v;});Object.values(state.calendar&&state.calendar.items||{}).forEach(function(v){var item=C.calendarItem(v);if(item)map[item.id]=item;});
    var all=Object.values(map),mine=function(v){return !!state.choices[v.id]||!!C.cpeIdFor(log(),v);};
    return C.mergeRepeats(all.filter(function(v){return !v.source;}),mine).concat(all.filter(function(v){return v.source;}));}
  function actions(v){var c=state.choices[v.id]||{},id=esc(v.id),d=drafts[v.id]||c;
    return '<div class="flight-actions">'+['saved','interested','more','hidden'].map(function(a,i){return '<button class="tool-chip" data-scout-id="'+id+'" data-scout-action="'+a+'" aria-pressed="'+!!c[a]+'" '+(state.busy?'disabled':'')+'>'+([c.saved?'Saved ✓':'Save',c.interested?'Interested ✓':'Interested',c.more?'More like this ✓':'More like this',c.hidden?'Unhide':'Hide'][i])+'</button>';}).join('')+
      (v.start?'<button class="tool-chip" data-scout-calendar="'+id+'">Add to Calendar .ICS</button>':'')+'</div>'+
      '<details class="scout-follow" id="scout-note-panel-'+id+'"'+(notesOpen[v.id]?' open':'')+'><summary>Notes &amp; follow-up'+(c.note||c.followUp?' · saved':'')+'</summary><label>Why join / who to meet<textarea id="scout-note-'+id+'" data-scout-draft="'+id+'" maxlength="1000">'+esc(d.note)+'</textarea></label><label>Follow up on<input type="date" id="scout-follow-'+id+'" data-scout-draft="'+id+'" value="'+esc(d.followUp)+'"></label><button class="tool-chip" data-scout-details="'+id+'" '+(state.busy?'disabled':'')+'>Save note &amp; follow-up</button></details>';
  }
  function meets(v){var parts=[];if(v.nextActive)parts.push('Next meets '+dayLabel(v.nextActive));if(v.lastActive)parts.push('Last met '+dayLabel(v.lastActive));
    return parts.length?'Community · '+parts.join(' · ')+(v.activityCheck==='unchecked'?' · its page could not be read to check':''):'Ongoing community · check the source for meetings';}
  // The work calendar (functions/scout-sources.js): every listed event you can
  // join from Manila, by date, with its CPD points; in-person ones are folded.
  var WEEKDAY=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'],MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  function dayLabel(iso){var d=new Date(iso+'T00:00:00Z');return isNaN(d)?iso:WEEKDAY[d.getUTCDay()]+' '+d.getUTCDate()+' '+MON[d.getUTCMonth()];}
  // Attended (or Going, for a session still to come) logs it toward the CIA year.
  // The Manila day (ScoutCore.today, the page's clock) decides; only on the
  // session's own day does its start time, against the time now.
  function future(v,day){var t=C.timing(v);return t.startAt&&t.localDate===day?Date.parse(t.startAt)>Date.now():t.localDate>day;}
  function cpeId(v){return C.cpeIdFor(state.cpe&&state.cpe.entries,v)||v.id;}
  function cpeButton(v,today){var raw=state.cpe&&state.cpe.entries&&state.cpe.entries[cpeId(v)],row=raw&&C.cpeEntry(raw,today),on=!!row,soon=future(v,today);
    var label=on?(row.status==='planned'?(soon?'Going ✓':'Confirm attendance'):row.status==='confirmed'?'Credit confirmed ✓':'Review CPE record'):(soon?'Going':'Attended');
    return '<button class="tool-chip scout-cpe-btn" data-cpe-id="'+esc(v.id)+'" aria-pressed="'+on+'" '+(state.busy?'disabled':'')+'>'+label+'</button>';}
  var n1=function(n){return String(Math.round(n*10)/10);};
  function bar(have,need){return '<span class="scout-bar" aria-hidden="true"><i style="width:'+Math.min(100,Math.round(100*have/(need||1)))+'%"></i></span>';}
  // The CIA CPE card: hours toward 40 and ethics toward 2 by 31 December.
  function cpeHtml(today){
    var s=C.cpeSummary(state.cpe,today,cpeYear),form=!s.hasStart||state.editStart;
    var years=Array.from(new Set([today.slice(0,4)].concat(Object.keys(state.cpe&&state.cpe.years||{}),Object.values(state.cpe&&state.cpe.entries||{}).map(function(e){return String(e.date).slice(0,4);}))))
      .filter(function(y){return /^\d{4}$/.test(y);}).sort().reverse();
    return '<section class="scout-cpe"><h2 class="flights-group">CIA CPE '+esc(s.year)+'</h2>'+
      '<label class="flights-note">Record year <select onchange="setScoutCpeYear(this.value)">'+years.map(function(y){return '<option'+(y===s.year?' selected':'')+'>'+esc(y)+'</option>';}).join('')+'</select></label>'+
      '<div class="scout-cpe-bars"><div><b>'+n1(s.earned)+'</b> of '+s.target+' hours '+bar(s.earned,s.target)+'</div><div><b>'+n1(s.ethics)+'</b> of '+s.ethicsTarget+' on ethics '+bar(s.ethics,s.ethicsTarget)+'</div></div>'+
      '<p class="flights-note">'+(s.daysLeft>=0?s.daysLeft+' day'+(s.daysLeft===1?'':'s')+' to 31 December. ':'')+(s.booked?'Planned: '+n1(s.booked)+' published CPE hour'+(s.booked===1?'':'s')+'. ':'')+(s.pending?s.pending+' session'+(s.pending===1?'':'s')+' awaiting attendance or credit confirmation. ':'')+
      (s.hasStart&&!form?'Includes the '+n1(s.start)+' hour'+(s.start===1?'':'s')+(s.startEthics?' ('+n1(s.startEthics)+' on ethics)':'')+' you had before logging here. <button class="tool-chip" onclick="editCpeStart()">Change</button>':'')+'</p>'+
      (form?'<div class="flights-controls scout-cpe-start"><label>Hours you already have for '+esc(s.year)+'<input id="scout-cpe-start" type="number" min="0" step="0.5" inputmode="decimal" value="'+(s.hasStart?n1(s.start):'')+'"></label><label>of which on ethics<input id="scout-cpe-ethics" type="number" min="0" step="0.5" inputmode="decimal" value="'+(s.hasStart?n1(s.startEthics):'')+'"></label></div><div class="flight-actions"><button class="tool-chip" onclick="saveCpeStart()" '+(state.busy?'disabled':'')+'>Save starting hours</button></div><p class="flights-note">Enter starting hours that exclude the sessions you log here. Earned totals add only attended sessions whose eligible credit you confirm.</p>':'')+
      '<button class="tool-chip" onclick="exportScoutCpe()">Export '+esc(s.year)+' CPE record .CSV</button>'+
      (s.entries.length?'<details class="flight-fold" id="scout-cpe-log"><summary class="flights-note">Logged in '+esc(s.year)+' ('+s.entries.length+')</summary><ol class="scout-cal">'+s.entries.map(function(e){
        return '<li class="scout-cal-row" data-cpe-row="'+esc(e.id)+'"><span class="scout-cal-when">'+esc(dayLabel(e.date))+(e.date>today?'<br>to come':'')+'</span><span class="scout-cal-what">'+(e.url?'<a href="'+esc(e.url)+'" target="_blank" rel="noopener noreferrer">'+esc(e.title)+'</a>':esc(e.title))+
          '<span class="scout-cpe-edit"><label>Session date <input type="date" value="'+esc(e.date)+'" data-cpe-field="date" data-cpe-entry="'+esc(e.id)+'"></label><label>Status <select data-cpe-field="status" data-cpe-entry="'+esc(e.id)+'">'+['needs-review','planned','attended','confirmed'].map(function(k){return '<option value="'+k+'"'+(e.status===k?' selected':'')+(k==='needs-review'?' disabled':'')+'>'+({'needs-review':'Review older record',planned:'Planned',attended:'Attended · credit pending',confirmed:'Credit confirmed'}[k])+'</option>';}).join('')+'</select></label><label>Actual hours <input type="number" min="0" step="0.5" value="'+n1(e.hours)+'" data-cpe-hours="'+esc(e.id)+'"></label><label><input type="checkbox" data-cpe-ethics="'+esc(e.id)+'"'+(e.ethics?' checked':'')+'> Ethics</label><label><input type="checkbox" data-cpe-field="eligible" data-cpe-entry="'+esc(e.id)+'"'+(e.eligible?' checked':'')+'> I confirm CIA eligibility</label><label>Certificate / reference <input type="text" maxlength="600" value="'+esc(e.evidence)+'" data-cpe-field="evidence" data-cpe-entry="'+esc(e.id)+'"></label><button class="tool-chip" data-cpe-remove="'+esc(e.id)+'">Remove</button></span>'+
          '<span class="flights-note">'+esc([e.organizer,e.iia?'Published IIA CPE hours; confirm actual credit':'Other-body points are not converted to CIA hours',e.confirmedAt?'Credit confirmed '+e.confirmedAt.slice(0,10):'Not counted as earned until credit is confirmed'].filter(Boolean).join(' · '))+'</span></span></li>';}).join('')+'</ol></details>':'')+
      '<p class="flights-note">Confirm actual eligible hours against your IIA record and keep the certificate or reference. Philippine CPA CPD is not tracked here.</p></section>';
  }
  // What a row's credits mean for him (ScoutCore.creditLabel; Ask says the same).
  function creditLabel(v){return C.creditLabel(v);}
  function calendarRow(v,today){var topic=C.workMatch(v),meta=[v.organizer,C.formats[v.format]||'',v.format==='in-person'&&C.joinable(v)?v.location:'',creditLabel(v),C.access[v.access]||'',v.cost].filter(Boolean);
    var t=C.timing(v);
    return '<li class="scout-cal-row" data-scout-item="'+esc(v.id)+'"><span class="scout-cal-when">'+esc(dayLabel(t.localDate)+(t.localEnd!==t.localDate?' – '+dayLabel(t.localEnd):''))+'<br>'+esc((v.pht||v.time||'Time on the page').replace(/ \((?:next|previous) day\)/,''))+'</span><div class="scout-cal-what"><a href="'+esc(v.url)+'" target="_blank" rel="noopener noreferrer">'+esc(v.title)+'</a>'+
      (C.isNew(v,state.calendar&&state.calendar.startedOn,today)?' <span class="scout-new">New</span>':'')+(topic?' <span class="scout-topic">On your work: '+esc(topic)+'</span>':'')+'<span class="flights-note">'+esc(meta.join(' · '))+'</span>'+actions(v)+cpeButton(v,today)+'</div></li>';}
  // Events for the phase he is in on the Practice page: what the weekly search
  // found, then what an organiser read for it (IIA Philippines) lists.
  function practiceRows(){return items().filter(function(v){return v.lane==='practice'&&!(state.choices[v.id]||{}).hidden&&!over(v,C.today());}).sort(function(a,b){return C.sortKey(a).localeCompare(C.sortKey(b));});}
  function practiceHtml(today){
    var all=practiceRows(),picks=all.filter(function(v){return !v.source;}),listed=all.filter(function(v){return v.source;}),open=expanded['all-practice'];
    var from=(state.calendar&&state.calendar.sources||[]).filter(function(s){return s.lane==='practice';}),failed=from.filter(function(s){return !s.ok;}),focus=state.feed&&state.feed.practice;
    if(!all.length&&!from.length&&!focus)return '';
    var change=' Change what it looks for in Practice → Roadmap → Edit phase.',more=picks.length>6||listed.length>5;
    return '<section class="scout-practice" id="scout-practice"><h2 class="flights-group">'+esc(C.lanes.practice)+(all.length?' · '+all.length:'')+'</h2>'+
      '<p class="flights-note">'+(focus?'The last weekly search looked for Phase '+esc(focus.phase+(focus.title?' · '+focus.title:''))+'.'+change:'The last weekly search did not look for your practice. From the next one it uses what you write in Practice → Roadmap → Edit phase.')+'</p>'+
      (picks.length?'<div class="deal-grid">'+(open?picks:picks.slice(0,6)).map(card).join('')+'</div>':focus?'<p class="flights-note scout-empty">'+esc(C.laneNote(state.feed.checks&&(state.feed.checks.lanes||{}).practice))+'</p>':'')+
      (listed.length?'<ol class="scout-cal">'+(open?listed:listed.slice(0,5)).map(function(v){return calendarRow(v,today);}).join('')+'</ol>':'')+
      (failed.length?'<p class="flights-note">'+esc(failed.map(function(s){return s.label;}).join(' and '))+' could not be read at the last check'+(listed.length?'; these are from the last good read':'')+'.</p>':'')+
      (more?'<button class="tool-chip" data-scout-expand="all-practice">'+(open?'Show fewer':'Show all '+all.length)+'</button>':'')+'</section>';
  }
  function calendarHtml(cal,today){
    var all=Object.values((cal&&cal.items)||{}).map(C.calendarItem).filter(function(v){return v&&v.lane!=='practice'&&!(state.choices[v.id]||{}).hidden;}).sort(function(a,b){return C.sortKey(a).localeCompare(C.sortKey(b));});
    var since=new Date(Date.parse(today+'T00:00:00Z')-14*86400000).toISOString().slice(0,10);
    var done=function(v){return C.ended(v,today,Date.now());},rows=all.filter(function(v){return !done(v);}),recent=all.filter(function(v){return done(v)&&C.timing(v).localEnd>=since;}).reverse();
    var join=rows.filter(C.joinable),away=rows.filter(function(v){return !C.joinable(v);});
    var sources=((cal&&cal.sources)||[]).filter(function(s){return s.lane!=='practice';}),failed=sources.filter(function(s){return !s.ok;});
    var line=function(v){return calendarRow(v,today);};
    return '<section class="scout-calendar">'+
      '<p class="flights-note">Read straight from '+esc(sources.map(function(s){return s.label;}).join(', ')||'the organisers')+(cal&&cal.refreshedAt?', checked '+esc(new Date(cal.refreshedAt).toLocaleString('en-GB',{timeZone:'Asia/Manila',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}))+' PHT':'')+'. '+
      (failed.length?esc(failed.map(function(s){return s.label;}).join(' and '))+' could not be read then; their events are from the last good read. ':'')+
      (cal&&cal.searched&&cal.searched.length?'The weekly search covers '+esc(cal.searched.join(', '))+'.':'')+'</p>'+
      (join.length?'<ol class="scout-cal">'+join.map(line).join('')+'</ol>':'<p class="flights-note">No listed events you can join online in the next 120 days.</p>')+
      (recent.length?'<details class="flight-fold"><summary class="flights-note">'+recent.length+' session'+(recent.length===1?'':'s')+' ended in the last two weeks: log any you attended</summary><ol class="scout-cal">'+recent.map(line).join('')+'</ol></details>':'')+
      (away.length?'<details class="flight-fold"><summary class="flights-note">'+away.length+' in-person event'+(away.length===1?'':'s')+' in Australia and New Zealand</summary><ol class="scout-cal">'+away.map(line).join('')+'</ol></details>':'')+'</section>';
  }
  // Paid work (functions/scout-paid.js): contract roles open to the Philippines,
  // read daily with no AI. What an ad says against him is shown, not hidden.
  var ASIDE={us:'Asks for someone in the US',pool:'No project yet, a waiting list','full-time':'Reads as full-time'};
  function paidDay(iso){var d=new Date(iso+'T00:00:00Z');return isNaN(d)?iso:d.getUTCDate()+' '+MON[d.getUTCMonth()];}
  function paidRows(mode,today){
    var feed=state.paid&&state.paid.items||[],mine=state.paidChoices||{},listed={};
    var rows=feed.filter(function(v){return v&&v.id&&/^https:\/\//.test(v.url||'')&&!(v.closes&&v.closes<today);});
    rows.forEach(function(v){listed[v.id]=1;});
    // One he applied to stays under Saved after its ad closes.
    if(mode==='saved')Object.keys(mine).forEach(function(id){if(mine[id].applied&&mine[id].item&&!listed[id])rows.push(Object.assign({},mine[id].item,{id:id,gone:true}));});
    return rows.filter(function(v){var c=mine[v.id]||{};return mode==='hidden'?c.hidden:mode==='saved'?c.applied&&!c.hidden:!c.hidden;});
  }
  function paidHtml(mode,today){
    var feed=state.paid,mine=state.paidChoices||{};if(!feed)return '';
    var rows=paidRows(mode,today),main=mode==='all'?rows.filter(function(v){return !v.aside;}):rows,aside=mode==='all'?rows.filter(function(v){return v.aside;}):[];
    if(mode!=='all'&&!rows.length)return '';
    var line=function(v){var c=mine[v.id]||{},meta=[v.company,v.hours,v.gone?'ad closed':v.closes===today?'closes today':v.closes?'closes '+paidDay(v.closes):''].concat(v.notes||[]).filter(Boolean),id=esc(v.id);
      return '<li class="scout-cal-row" data-paid-item="'+id+'"><span class="scout-paid-pay">'+esc(v.pay||'Pay not stated')+'</span><div class="scout-cal-what"><a href="'+esc(v.url)+'" target="_blank" rel="noopener noreferrer" data-track="paid_open">'+esc(v.title)+' ↗</a>'+
        (!v.gone&&C.isNew(v,feed.startedOn,today)?' <span class="scout-new">New</span>':'')+(v.ai?' <span class="scout-topic">Training AI</span>':'')+
        '<span class="flights-note">'+esc((v.aside?[ASIDE[v.aside]]:[]).concat(meta).join(' · '))+'</span><div class="flight-actions">'+
        '<button class="tool-chip" data-paid-id="'+id+'" data-paid-action="applied" data-track="paid_applied" aria-pressed="'+!!c.applied+'" '+(state.busy?'disabled':'')+'>'+(c.applied?'Applied '+esc(paidDay(c.appliedOn||''))+' ✓':'I applied')+'</button>'+
        '<button class="tool-chip" data-paid-id="'+id+'" data-paid-action="hidden" data-track="paid_hide" aria-pressed="'+!!c.hidden+'" '+(state.busy?'disabled':'')+'>'+(c.hidden?'Put back':'Not for me')+'</button></div></div></li>';};
    var shown=expanded.paid||mode!=='all'?main:main.slice(0,8),old=feed.checkedAt&&Date.now()-Date.parse(feed.checkedAt)>36*3600000;
    return '<section class="scout-paid" id="scout-paid"><h2 class="flights-group">Paid work · remote contracts'+(main.length?' · '+main.length:'')+'</h2>'+
      (mode==='all'?'<p class="flights-note">Claims, audit and accounting contracts open to the Philippines. Most pay you to check or train AI models. Before you apply, check that your job allows outside work, and never use client files.</p>':'')+
      (feed.ok===false||old?'<p class="flights-note scout-paid-warn">The last check failed, so this list may be out of date.</p>':feed.failed>0?'<p class="flights-note scout-paid-warn">'+esc(feed.failed+' of '+feed.searches)+' searches failed at the last check, so newer roles may be missing.</p>':'')+
      (main.length?'<ol class="scout-cal">'+shown.map(line).join('')+'</ol>'+(mode==='all'&&main.length>8?'<button class="tool-chip" data-scout-expand="paid">'+(expanded.paid?'Show fewer':'Show all '+main.length)+'</button>':''):'<p class="flights-note">Nothing that fits today.</p>')+
      (aside.length?'<details class="flight-fold" id="scout-paid-aside"'+(expanded.aside?' open':'')+'><summary class="flights-note">'+aside.length+' set aside: US only, a waiting list or full-time</summary><ol class="scout-cal">'+aside.map(line).join('')+'</ol></details>':'')+
      '<p class="flights-note">From <a href="https://himalayas.app" target="_blank" rel="noopener noreferrer">Himalayas</a>'+(feed.checkedAt?', checked '+esc(new Date(feed.checkedAt).toLocaleString('en-GB',{timeZone:'Asia/Manila',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}))+' PHT':'')+'. Pay is as advertised; confirm it before you agree to anything.</p></section>';
  }
  function card(v){var c=state.choices[v.id]||{},old=over(v,C.today()),fresh=state.feed&&C.isNew(v,state.feed.startedOn,C.today()),t=C.timing(v);
    var when=v.start?dayLabel(t.localDate)+(t.localEnd!==t.localDate?' – '+dayLabel(t.localEnd):'')+(v.pht||v.when?' · '+(v.pht||v.when).replace(/ \((?:next|previous) day\)/,''):'')+(v.dateCheck==='not-found'?' · not found on its page, check before you plan':v.dateCheck==='unchecked'?' · date and event could not be checked':v.dateCheck==='confirmed'?' · date text matched source':''):meets(v);
    return '<article class="deal-card scout-card" data-scout-item="'+esc(v.id)+'"><div class="flights-note">'+(fresh?'<span class="scout-new">New</span> ':'')+esc(v.organizer||C.lanes[v.lane])+(old?' · Past / registration closed':'')+'</div><h3>'+esc(v.title)+'</h3><p>'+esc(v.why)+'</p><dl><dt>When</dt><dd>'+esc(when)+'</dd><dt>Where</dt><dd>'+esc(v.location+(C.formats[v.format]?' · '+C.formats[v.format]:''))+'</dd><dt>Cost</dt><dd>'+esc(v.cost)+'</dd>'+(C.access[v.access]?'<dt>Who</dt><dd>'+esc(C.access[v.access])+'</dd>':'')+'<dt>Register by</dt><dd>'+esc(v.deadline?dayLabel(v.deadline)+(v.deadlineCheck==='not-found'?' · not found on its page':''):'Deadline not listed')+'</dd></dl><a href="'+esc(v.url)+'" target="_blank" rel="noopener noreferrer">View source &amp; registration ↗</a>'+actions(v)+((v.lane==='work'||v.lane==='practice')&&v.start?cpeButton(v,C.today()):'')+'</article>';
  }
  // "09:00 PHT" for a start time, so a session tonight says when.
  function clock(at){return at?', '+new Date(Date.parse(at)+480*60000).toISOString().slice(11,16)+' PHT':'';}
  function today(){var out=el('scout-today');if(!out)return;var rows=C.reminders(items(),state.choices,C.today(),log(),Date.now());out.hidden=!rows.length;out.innerHTML=rows.length?'<h3>Scout · coming up &amp; follow-ups</h3>'+rows.map(function(r){return '<p>'+(r.item.url?'<a href="'+esc(r.item.url)+'" target="_blank" rel="noopener noreferrer">'+esc(r.item.title)+'</a>':esc(r.item.title))+' · '+esc(r.label)+' '+esc(dayLabel(r.date)+clock(r.at))+'</p>';}).join('')+'<button class="tool-chip" onclick="switchPage(\'scout\',null)">Open Scout</button>':'';}
  function paint(){
    var out=el('scout-results');if(!out)return;
    var full=el('scout-full-calendar');if(full&&typeof full.open==='boolean')calendarOpen=full.open;
    items().forEach(function(v){var panel=el('scout-note-panel-'+v.id);if(panel&&typeof panel.open==='boolean')notesOpen[v.id]=panel.open;});
    var cpeFold=el('scout-cpe-fold');if(cpeFold&&typeof cpeFold.open==='boolean')cpeOpen=cpeFold.open;
    var logFold=el('scout-cpe-log'),logOpen=logFold&&logFold.open,asideFold=el('scout-paid-aside');if(asideFold&&typeof asideFold.open==='boolean')expanded.aside=asideFold.open;
    if(el('scout-cpe'))el('scout-cpe').innerHTML=state.loaded?'<details class="flight-fold" id="scout-cpe-fold"'+(cpeOpen?' open':'')+'><summary class="flights-group">CIA CPE log</summary><fieldset class="scout-cpe-controls"'+(state.busy?' disabled':'')+'>'+cpeHtml(C.today())+'</fieldset></details>':'';
    if(el('scout-cpe-log'))el('scout-cpe-log').open=!!logOpen;
    var build=el('scout-build');if(build){build.disabled=state.busy;build.textContent=state.building?'Scouting…':'Scout opportunities';}
    if(el('scout-save-prefs'))el('scout-save-prefs').disabled=state.busy;
    var mode=el('scout-view').value,lane=el('scout-lane').value,day=C.today();
    var rows=items().filter(function(v){var c=state.choices[v.id]||{};return (mode!=='all'||!v.source)&&(!lane||v.lane===lane)&&(mode==='hidden'?c.hidden:!c.hidden)&&(mode==='saved'?(c.saved||c.interested||c.note||c.followUp):mode==='hidden'||!over(v,day));});
    rows.sort(function(a,b){return (a.dateCheck==='not-found')-(b.dateCheck==='not-found')||(a.deadline||a.start||'9999').localeCompare(b.deadline||b.start||'9999');});
    var fresh=state.feed&&state.feed.generatedAt;
    el('scout-updated').textContent=fresh?'Last scouted '+new Date(fresh).toLocaleString('en-GB',{timeZone:'Asia/Manila',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})+' PHT'+(Date.now()-Date.parse(fresh)>7*86400000?' · weekly refresh due':''):'Your first shortlist is ready to scout.';
    if(lane==='paid'){out.innerHTML=paidHtml(mode,day)||'<p class="flights-note">'+(state.paid?'Nothing here yet.':'The first list arrives with the next 05:40 check.')+'</p>';today();return;}
    // A lane the latest build left empty still shows, saying why (feed.checks).
    var checks=mode==='all'&&state.feed&&state.feed.checks,stat=function(k){return ((checks&&checks.lanes)||{})[k];};
    var calendar=mode==='all'&&(!lane||lane==='work')&&state.calendar?calendarHtml(state.calendar,day):'';
    var ahead=mode==='all'&&!lane&&(state.feed||state.calendar),picks=ahead?C.weeklyPicks(items(),state.choices,day,log(),Date.now()):[];
    var overview=ahead&&!picks.length?'<section class="scout-overview"><h2 class="flights-group">Coming up this week</h2><p class="flights-note">Nothing on Scout is dated in the next seven days.</p></section>':picks.length?'<section class="scout-overview"><h2 class="flights-group">Coming up this week</h2><div class="deal-grid">'+picks.map(function(v){return '<article class="deal-card"><span class="flights-note">'+esc(C.lanes[v.lane])+'</span><a href="'+esc(v.url)+'" target="_blank" rel="noopener noreferrer">'+esc(v.title)+'</a><p>'+esc(v.why||C.workMatch(v)||(v.lane==='practice'?v.organizer:'From your work calendar'))+'</p><span class="flights-note">'+esc(v.week.label+' '+dayLabel(v.week.date))+'</span></article>';}).join('')+'</div></section>':'';
    // The practice lane has its own section near the top of the main view.
    var practice=mode==='all'&&(!lane||lane==='practice')?practiceHtml(day):'';
    var lanes=Object.keys(C.lanes).filter(function(k){return k==='practice'?mode!=='all'&&rows.some(function(v){return v.lane===k;}):rows.some(function(v){return v.lane===k;})||(checks&&(!lane||lane===k)&&!(stat(k)||{}).kept);}).map(function(k){var mine=rows.filter(function(v){return v.lane===k;}),key=mode+'-'+k,shown=expanded[key]?mine:mine.slice(0,6);
      return '<h2 class="flights-group">'+esc(C.lanes[k])+(mine.length?' · '+mine.length:'')+'</h2>'+(mine.length?'<div class="deal-grid">'+shown.map(card).join('')+'</div>'+(mine.length>6?'<button class="tool-chip" data-scout-expand="'+key+'">'+(expanded[key]?'Show fewer':'Show all '+mine.length)+'</button>':''):'<p class="flights-note scout-empty">'+esc(C.laneNote(stat(k)))+'</p>');}).join('');
    var paid=lane?'':paidHtml(mode,day);
    // Order: the week ahead, his practice, paid work, then the work calendar, then the weekly picks (the CIA CPE log is folded below all of them).
    out.innerHTML=overview+practice+paid+(calendar?'<details class="flight-fold scout-full-calendar" id="scout-full-calendar"'+(lane==='work'||calendarOpen?' open':'')+'><summary class="flights-group">Work calendar · join from Manila</summary>'+calendar+'</details>':'')+lanes||'<p class="flights-note">'+(state.feed?'No matching opportunities. Try another view, adjust your interests, or scout again.':'Build your first shortlist to find upcoming events and communities around your work and interests.')+'</p>';
    today();
    if(state.loaded && root.TodayDashboard){
      var current=items().filter(function(v){return !(state.choices[v.id]||{}).hidden && !over(v,day);});
      root.TodayDashboard.scout(current,C.reminders(current,state.choices,day,log(),Date.now()));
    }
  }
  root.resetScout=function(){expanded={};drafts={};notesOpen={};calendarOpen=true;cpeOpen=false;cpeYear='';state={token:state.token+1,feed:null,choices:{},prefs:null,calendar:null,cpe:null,paid:null,paidChoices:{},editStart:false,busy:false,building:0,loaded:false};if(el('scout-results'))el('scout-results').innerHTML='';if(el('scout-cpe'))el('scout-cpe').innerHTML='';if(el('scout-today')){el('scout-today').hidden=true;el('scout-today').innerHTML='';}if(el('scout-interests'))el('scout-interests').value='';if(el('scout-geography'))el('scout-geography').value='';notice('');};
  root.renderScout=async function(){
    if(state.loaded){paint();return;}var token=++state.token;
    try{notice('Loading Scout…');var data=await root.fbLoadScout();if(token!==state.token)return;
      state.feed=data.feed;state.choices=data.choices||{};state.prefs=C.prefs(data.prefs);state.calendar=data.calendar||null;state.cpe=data.cpe||null;state.paid=data.paid||null;state.paidChoices=data.paidChoices||{};state.loaded=true;
      el('scout-interests').value=state.prefs.interests;el('scout-geography').value=state.prefs.geography;paint();notice('');
    }catch(e){if(token===state.token)notice('Scout could not load: '+e.message);}
  };
  root.paintScout=paint;
  // Three of those events for the Practice page's Overview, by date: what he is
  // going to first, then the weekly picks and events in person, where he meets
  // people, then the soonest courses online.
  root.scoutForPractice=async function(){
    if(!state.loaded)await root.renderScout();
    var day=C.today();if(!state.loaded)return [];
    var rank=function(v){return C.goingTo(v,day,log(),Date.now())?0:!v.source||v.format==='in-person'?1:2;},rows=practiceRows(),chosen=rows.slice().sort(function(a,b){return rank(a)-rank(b);}).slice(0,3);
    return rows.filter(function(v){return chosen.includes(v);}).map(function(v){var t=C.timing(v);return {title:v.title,url:v.url,going:rank(v)===0,
      when:(v.start?dayLabel(t.localDate)+(t.localEnd!==t.localDate?' – '+dayLabel(t.localEnd):''):v.nextActive?dayLabel(v.nextActive):''),where:v.format==='in-person'?v.location:C.formats[v.format]||'',organizer:v.organizer};});
  };
  // Search and Ask open a Scout record here (index.html openScoutRecord): an
  // event or pick by its id, a CPE log entry as "cpe:<id>", the work calendar
  // when there is no id (a month, the overview). Its view, lane and folds are
  // set so it shows, then it is highlighted. False when it is not on the page.
  root.openScoutItem=function(ref){
    if(!state.loaded||!el('scout-view'))return false;ref=String(ref||'');
    var find=function(attr,id){return Array.prototype.find.call(document.querySelectorAll('['+attr+']'),function(x){return x.getAttribute(attr)===id;});};
    var mark=function(t){if(!t)return false;Array.prototype.forEach.call(document.querySelectorAll('.source-highlight'),function(x){x.classList.remove('source-highlight');});
      for(var p=t.parentElement;p;p=p.parentElement)if(p.tagName==='DETAILS')p.open=true;
      t.classList.add('source-highlight');t.tabIndex=-1;if(t.focus)t.focus({preventScroll:true});if(t.scrollIntoView)t.scrollIntoView({block:'center',behavior:'smooth'});return true;};
    if(/^cpe:/.test(ref)){var id=ref.slice(4),e=state.cpe&&state.cpe.entries&&state.cpe.entries[id];if(!e)return false;
      var year=String(e.date).slice(0,4);if(/^\d{4}$/.test(year))cpeYear=year;paint();return mark(find('data-cpe-row',id));}
    el('scout-lane').value='';
    if(!ref){el('scout-view').value='all';calendarOpen=true;paint();return mark(el('scout-full-calendar'));}
    var v=items().find(function(x){return x.id===ref;});if(!v)return false;
    var c=state.choices[ref]||{},listed=!!(state.calendar&&state.calendar.items&&state.calendar.items[ref]);
    var view=c.hidden?'hidden':listed||(!v.source&&!over(v,C.today()))?'all':'saved';
    el('scout-view').value=view;expanded[view+'-'+v.lane]=true;calendarOpen=true;paint();return mark(find('data-scout-item',ref));
  };
  root.reloadScout=function(){if(state.busy)return;state.loaded=false;return root.renderScout();};
  root.saveScoutPreferences=async function(){if(state.busy||!state.loaded)return;var token=state.token;state.busy=true;paint();
    try{var p=C.prefs({interests:el('scout-interests').value,geography:el('scout-geography').value});await root.fbSaveScoutPrefs(p);if(token!==state.token)return;state.prefs=p;notice('Preferences saved. They will shape your next scout.');}
    catch(e){if(token===state.token)notice('Preferences could not save: '+e.message);}finally{if(token===state.token){state.busy=false;paint();}}
  };
  root.buildScout=async function(){if(state.busy||!state.loaded)return;var token=state.token;state.busy=true;state.building=Date.now();paint();working('Searching organiser pages, then checking each date on its own page',state.building);
    try{var p=C.prefs({interests:el('scout-interests').value,geography:el('scout-geography').value});await root.fbSaveScoutPrefs(p);if(token!==state.token)return;state.prefs=p;var result=await root.fbBuildScout();if(token!==state.token)return;state.feed=result;try{var fresh=await root.fbLoadScout();if(token===state.token)state.calendar=fresh.calendar||state.calendar;}catch(e){}notice('Shortlist updated. Check the source for current registration and availability.');}
    catch(e){if(token===state.token)notice('Scout could not finish: '+e.message);}finally{if(token===state.token){state.busy=false;state.building=0;paint();}}
  };
  // Every CPE change is one transaction on cpe-<uid> (fbUpdateCpe).
  // What happened, in his words. A screen left open elsewhere can ask for
  // something the log has moved past: it is kept, and the page says so.
  function cpeSaid(change,next){var e=next.entries&&next.entries[change.id];
    if(change.op==='add')return e&&e.status==='planned'?'You are going. It shows on Today from a week before.':'Marked attended.';
    if(change.op==='attend')return 'Marked attended.';
    if(change.op==='cancel')return e?'Kept: this session already has an attendance record.':'No longer going.';
    if(change.op==='remove')return 'Removed.';
    return 'Saved.';}
  async function cpeChange(change,done){if(state.busy||!state.loaded)return;var token=state.token;state.busy=true;paint();
    try{var next=await root.fbUpdateCpe(change);if(token!==state.token)return;state.cpe=next;if(done)done();notice(cpeSaid(change,next));}
    catch(e){if(token===state.token){if(e.latest)state.cpe=e.latest;var said=e.latest?e.message:'CPE could not save: '+e.message;notice(said);
      // The log is at the foot of the page and the status line at the top.
      if(typeof root.showToast==='function')root.showToast(said,'error');}}finally{if(token===state.token){state.busy=false;paint();}}}
  root.saveCpeStart=function(){var year=cpeYear||C.today().slice(0,4);return cpeChange({op:'start',year:year,seen:(state.cpe&&state.cpe.years||{})[year]||null,start:el('scout-cpe-start').value,ethics:el('scout-cpe-ethics').value},function(){state.editStart=false;});};
  root.editCpeStart=function(){state.editStart=true;paint();};
  function sessionById(id){return items().find(function(v){return v.id===id;});}
  document.addEventListener('click',function(event){var t=event.target,b=t.closest&&t.closest('[data-cpe-id],[data-cpe-remove]');if(!b)return;
    if(b.dataset.cpeRemove)return cpeChange({op:'remove',id:b.dataset.cpeRemove,seen:log()[b.dataset.cpeRemove]});
    var v=sessionById(b.dataset.cpeId);if(!v)return;var id=cpeId(v),raw=state.cpe&&state.cpe.entries&&state.cpe.entries[id],row=raw&&C.cpeEntry(raw,C.today());
    // Only a record to review opens the log: it is folded at the foot of the page.
    if(row&&row.status!=='planned'){['scout-cpe-fold','scout-cpe-log'].forEach(function(k){if(el(k))el(k).open=true;});if(el('scout-cpe-log')&&el('scout-cpe-log').scrollIntoView)el('scout-cpe-log').scrollIntoView({block:'nearest'});return;}
    if(row&&!future(v,C.today()))return cpeChange({op:'attend',id:id});
    return cpeChange({op:row?'cancel':'add',id:id,item:v});});
  document.addEventListener('change',function(event){var t=event.target,id=t&&t.dataset&&(t.dataset.cpeHours||t.dataset.cpeEthics||t.dataset.cpeEntry);if(!id)return;
    var row=state.cpe&&state.cpe.entries&&state.cpe.entries[id];if(!row)return;
    if(t.dataset.cpeField){var change={op:'edit',id:id,seen:row},field=t.dataset.cpeField;change[field]=field==='eligible'?t.checked:t.value;return cpeChange(change);}
    // Only what he changed is sent, so the other field is never put back to an old value.
    cpeChange(t.dataset.cpeHours?{op:'edit',id:id,seen:row,hours:t.value}:{op:'edit',id:id,seen:row,ethics:t.checked});});
  function download(content,type,name){var objectUrl=URL.createObjectURL(new Blob([content],{type:type})),a=document.createElement('a');a.href=objectUrl;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(function(){URL.revokeObjectURL(objectUrl);},1000);}
  root.setScoutCpeYear=function(year){if(state.busy)return;cpeYear=/^\d{4}$/.test(year)?year:'';state.editStart=false;paint();};
  root.exportScoutCpe=function(){download(C.cpeCsv(state.cpe,C.today(),cpeYear),'text/csv;charset=utf-8','daybook-cpe-'+(cpeYear||C.today().slice(0,4))+'.csv');};
  document.addEventListener('input',function(event){var t=event.target,id=t&&t.dataset&&t.dataset.scoutDraft;if(id)drafts[id]={note:el('scout-note-'+id).value,followUp:el('scout-follow-'+id).value};});
  document.addEventListener('click',async function(event){var b=event.target.closest&&event.target.closest('[data-scout-calendar],[data-scout-details],[data-scout-expand]');if(!b)return;
    if(b.dataset.scoutExpand){expanded[b.dataset.scoutExpand]=!expanded[b.dataset.scoutExpand];paint();return;}
    var id=b.dataset.scoutCalendar||b.dataset.scoutDetails,v=sessionById(id);if(!v)return;
    if(b.dataset.scoutCalendar){try{download(C.ics(v),'text/calendar;charset=utf-8','scout-'+id+'.ics');notice('Calendar file exported. Import it into your calendar.');}catch(e){notice(e.message);}return;}
    if(state.busy||!state.loaded)return;
    var token=state.token,details=C.choiceDetails({note:el('scout-note-'+id).value,followUp:el('scout-follow-'+id).value});state.busy=true;paint();
    try{var choices=await root.fbScoutChoice(v,'details',details);if(token!==state.token)return;state.choices=choices;delete drafts[id];notice('Note and follow-up saved. Due follow-ups appear on Today.');}
    catch(e){if(token===state.token)notice('Note could not save: '+e.message);}finally{if(token===state.token){state.busy=false;paint();}}
  });
  document.addEventListener('click',async function(event){var b=event.target.closest&&event.target.closest('[data-paid-action]');if(!b||state.busy||!state.loaded)return;
    var id=b.dataset.paidId,action=b.dataset.paidAction,v=paidRows(el('scout-view').value,C.today()).find(function(x){return x.id===id;});if(!v)return;
    var token=state.token;state.busy=true;paint();
    try{var next=await root.fbPaidChoice(v,action,!(state.paidChoices[id]||{})[action],C.today());if(token!==state.token)return;state.paidChoices=next;notice(action==='applied'?(next[id]&&next[id].applied?'Marked as applied. It is kept under Saved & interested.':'No longer marked as applied.'):(next[id]&&next[id].hidden?'Hidden. Find it under View → Hidden.':'Put back on the list.'));}
    catch(e){if(token===state.token)notice('Choice could not save: '+e.message);}finally{if(token===state.token){state.busy=false;paint();}}
  });
  document.addEventListener('click',async function(event){var b=event.target.closest&&event.target.closest('[data-scout-action]');if(!b||state.busy||!state.loaded)return;
    var id=b.dataset.scoutId,action=b.dataset.scoutAction,v=items().find(function(v){return v.id===id;});if(!v)return;
    var token=state.token;state.busy=true;paint();
    try{var choices=await root.fbScoutChoice(v,action,!(state.choices[id]||{})[action]);if(token!==state.token)return;state.choices=choices;notice('Choice saved.');}
    catch(e){if(token===state.token)notice('Choice could not save: '+e.message);}finally{if(token===state.token){state.busy=false;paint();}}
  });
})(typeof window!=='undefined'?window:globalThis);
