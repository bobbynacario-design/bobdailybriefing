(function(root) {
  'use strict';
  if (typeof document === 'undefined') return;
  const C = root.PracticeCore;
  const byId = id => document.getElementById(id);
  const esc = s => root.esc(String(s ?? ''));
  const today = () => root.WeeklyReviewCore.today();
  const week = () => root.WeeklyReviewCore.weekStart(today());
  const pesos = n => n.toLocaleString('en-PH',{style:'currency',currency:'PHP',maximumFractionDigits:0});
  const tabs = {overview:'Overview',roadmap:'Roadmap',pipeline:'Prospects',money:'Runway',track:'Second track',resources:'Playbook',review:'Weekly review'};
  const weekly = 'Who will you contact this week?';
  // Reviews imported from Praxis answered the plan's longer lists, by number.
  const asked = key => key==='contact' ? weekly :
    ({d:plan.decisionQuestions,r:plan.reflectionQuestions})[key[0]]?.[Number(key.slice(1))] || key;
  const button = (action,label,id='') => '<button type="button" class="tool-chip" data-do="'+action+'" data-key="'+esc(id)+'">'+esc(label)+'</button>';
  const save = label => '<button type="submit" class="btn-primary">'+label+'</button>';
  const icon = name => root.uiIcon(name);
  const tabIcons = {overview:'home',roadmap:'timeline',pipeline:'trends',money:'coins',track:'shield',resources:'research',review:'calendar'};
  const heading = (symbol, title) => '<h3>'+icon(symbol)+esc(title)+'</h3>';
  const section = (symbol, title, body) => '<section class="practice-card">'+heading(symbol,title)+body+'</section>';
  const fold = (title,body,open=false,symbol='',total='') =>
    '<details class="practice-card"'+(open?' open':'')+'><summary>'+(symbol?icon(symbol):'')+
    '<span>'+esc(title)+'</span>'+(total?'<small class="practice-count">'+esc(total)+'</small>':'')+
    '</summary><div class="practice-fold-body">'+body+'</div></details>';
  const link = (url,label) => '<a href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">'+esc(label)+' ↗</a>';
  const enclave = id => link(C.projectURL(id), id?'Open project in Enclave':'Open Enclave projects');
  const line = content => '<div class="practice-line">'+content+'</div>';
  const note = text => '<p>'+esc(text)+'</p>';
  const stat = (label,value) => '<div><small>'+esc(label)+'</small><strong>'+esc(value)+'</strong></div>';
  const metric = q => q.money?.months == null ? '—' : Math.floor(q.money.months*10)/10+' mo';
  const eyebrow = text => '<div class="practice-kicker">'+esc(text)+'</div>';
  const formatDay = date => /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date))
    ? new Date(date+'T00:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}) : date;
  const count = (items,values) => C.live(items).filter(item=>values[item.id]).length;
  const tally = (items,values) => count(items,values)+' / '+C.live(items).length;
  let session, state, revision, plan, planRevision, pending, busy, preview, editing, phaseId, tab;
  // The plan item or phase open for editing: {where,id} ('' id adds one).
  let item, painted;
  // The next action whose date is being set on Overview.
  let dating;
  // Text typed but not saved, by form. It outlives a change of tab, a save
  // elsewhere on the page and a reload after a conflict; signing out clears it.
  const drafts = new Map();
  function owner() { return !!root._firebaseUid && !root.daybookMember && root.fbIsDaybookOwner?.() === true; }
  function active(token) { return token === session && token?.uid === root._firebaseUid && owner(); }
  function status(message, error=false) {
    const box = byId('practice-status');
    box.textContent = message;
    box.classList.toggle('practice-error',error);
  }
  function reset(keepDrafts=false) {
    closeProjects();
    session = state = plan = pending = preview = painted = null;
    busy = false;
    if (keepDrafts!==true) {
      drafts.clear();
      editing = item = dating = null;
      tab = 'overview';
    }
    for (const id of ['practice-body','practice-menu','practice-status','practice-today']) {
      const node = byId(id);
      if (node) { node.textContent = ''; node.inert = false; }
    }
    if (byId('practice-today')) byId('practice-today').hidden = true;
  }
  async function load(keepDrafts=false) {
    if (!owner()) return reset();
    if (active(session) && pending) return pending;
    if (active(session) && state) { showProjects(); return renderToday(); }
    reset(keepDrafts);
    const token = session = {uid:root._firebaseUid};
    status('Loading your practice…');
    pending = Promise.resolve().then(()=>Promise.all([root.fbLoadPractice(token.uid),root.fbLoadPracticePlan(token.uid)])).then(([data,saved])=>{
      if (!active(token)) return;
      plan = C.cleanPlan(saved?.plan);
      planRevision = saved?.revision || 0;
      state = data?.state || C.empty();
      revision = data?.revision || 0;
      if (keepDrafts!==true || !C.phase(plan,phaseId)) phaseId = C.current(plan,state).id;
      paint();
      status('');
    }).catch(()=>{
      if (!active(token)) return;
      state = plan = null;
      status('Practice could not load. Check your connection and retry.',true);
      byId('practice-body').innerHTML = button('reload','Retry');
    }).finally(()=>{ if (active(token)) pending=null; });
    return pending;
  }
  // Progress and the plan are two account documents, each with its own revision.
  function change(update, draft, then) {
    if (busy || !state || !active(session)) return;
    const next = JSON.parse(JSON.stringify(state));
    update(next);
    next.started = true;
    return write(token=>root.fbSavePractice(token.uid,revision,next),saved=>{ state=next; revision=saved; then?.(); },draft);
  }
  function changePlan(next, draft, then=()=>{ item=null; }) {
    if (busy || !state || !active(session)) return;
    const id = item?.id;
    return write(token=>root.fbSavePracticePlan(token.uid,planRevision,next),saved=>{ plan=next; planRevision=saved; then(); },draft).then(()=>{ if (!item) focusEdit(id); });
  }
  // Back to the row's own button once its form has closed.
  function focusEdit(id) {
    [...byId('practice-body').querySelectorAll('.practice-edit')].find(el=>el.dataset.key===id)?.focus({preventScroll:true});
  }
  async function write(send, accept, draft) {
    const token = session;
    busy = true;
    const body = byId('practice-body');
    const focus = document.activeElement?.id;
    body.inert = true;
    status('Saving…');
    try {
      const result = await send(token);
      if (!active(token)) return;
      accept(result);
      if (draft) drafts.delete(draft);
      preview = null;
      paint();
      status('Saved');
      if (tab==='money') body.querySelector('.practice-results').scrollIntoView({block:'nearest'});
      if ((tab==='overview' || tab==='review') && !focus) {
        byId('practice-status').scrollIntoView({block:'nearest'});
      }
    } catch (error) {
      if (!active(token)) return;
      body.querySelectorAll('[data-check]').forEach(el => el.checked = !!state[el.dataset.check][el.id.slice(3)]);
      status(error.code === 'practice-conflict' ? 'Saved elsewhere. Reload Practice; what you typed stays here.' : 'Could not save. Check your connection and retry.',true);
      byId('practice-status').insertAdjacentHTML('beforeend',' '+button('reload','Reload Practice'));
      byId('practice-status').scrollIntoView({block:'nearest'});
    } finally {
      if (active(token)) {
        busy = body.inert = false;
        if (focus && body.contains(byId(focus))) byId(focus).focus({preventScroll:true});
      }
    }
  }
  function renderToday() {
    const box = byId('practice-today');
    if (!box || !state?.started || !active(session)) { if (box) box.hidden = true; return; }
    const q = C.summary(plan,state,today());
    box.innerHTML = '<div class="practice-brief">'+icon('practice')+'<div><strong>Practice'+(q.current.title?' · '+esc(q.current.title):'')+'</strong> <small>'+
      q.phaseDone+' of '+q.phaseTotal+' complete</small>'+
      (q.next ? '<div>'+esc(q.next.text)+'</div>' : '')+
      (q.alerts.length ? '<div class="practice-warning">'+esc(q.alerts.join(' · '))+'</div>' : '')+
      '</div>'+button('open','Open Practice')+'</div>';
    box.hidden = false;
    // In its place only when something is due; otherwise under More on Today.
    root.markTodayQuiet?.(box,!q.urgent);
  }

  // Selection and completion are independent. A later active phase does not
  // imply that earlier work was completed.
  function phaseNav(selected) {
    return '<nav class="practice-phases" style="--phases:'+plan.phases.length+'" aria-label="Roadmap phases">'+plan.phases.map(p=>{
      const current = C.current(plan,state).id===p.id;
      const done = count(p.tasks,state.completed);
      const label = p.label+' · '+p.title+(current?' (current)':'')+' · '+done+' of '+C.live(p.tasks).length+' complete';
      return '<button type="button" data-do="phase" data-key="'+esc(p.id)+'" aria-label="'+esc(label)+
        '" title="'+esc(label)+'" aria-pressed="'+(selected===p.id)+'"'+(current?' aria-current="step"':'')+'>'+
        '<span>'+esc(p.id)+'</span><small>'+esc(p.title)+'</small></button>';
    }).join('')+'</nav>';
  }
  function phaseHeader(p) {
    const done = count(p.tasks,state.completed), total = C.live(p.tasks).length;
    const pct = total ? Math.round(100*done/total) : 100;
    return '<div class="practice-phase-head"><div>'+
      eyebrow((p.id===C.current(plan,state).id?'Current phase ':'Phase ')+p.id+(p.timeframe?' · '+p.timeframe:''))+
      '<h2>'+esc(p.title)+'</h2><p>'+done+' of '+total+' actions · '+
      count(p.gate.criteria,state.gateCompleted)+' of '+C.live(p.gate.criteria).length+' gate criteria met</p></div>'+
      '<div class="practice-ring" role="progressbar" aria-label="Phase actions" aria-valuenow="'+pct+'">'+
      '<svg viewBox="0 0 72 72" aria-hidden="true"><circle cx="36" cy="36" r="32"/>'+
      '<circle cx="36" cy="36" r="32" pathLength="100" stroke-dasharray="'+pct+' 100"/></svg>'+pct+'%</div></div>';
  }
  function glance(id,label,value) {
    return '<button type="button" class="practice-metric" data-do="tab" data-key="'+id+'">'+
      icon(tabIcons[id])+'<span>'+esc(label)+'</span><strong>'+esc(value)+'</strong></button>';
  }
  // Project summaries live only while the owner is viewing Overview. Keep
  // their rendering separate so updates cannot reset a form or save to Practice.
  let projectView;
  function closeProjects() {
    const view = projectView;
    projectView = null;
    if (!view) return;
    clearTimeout(view.timer);
    view.frame.onload = null;
    view.frame.removeEventListener('error',view.failed);
    try { view.unsubscribe?.(); } finally {
      view.frame.remove();
      view.box.replaceChildren();
    }
  }
  function projectRows(rows) {
    if (!rows.length) return note('No active projects in Enclave.');
    const known = rows.every(r=>r.total!==null);
    const done = rows.reduce((n,r)=>n+r.done,0), total = rows.reduce((n,r)=>n+r.total,0);
    const open = rows.filter(r=>r.total===null || r.done<r.total), rest = rows.filter(r=>!open.includes(r));
    const summary = rows.length+' active project'+(rows.length===1?'':'s')+
      (known && total ? ' · '+done+' of '+total+' tasks done · '+(total-done)+' open' : '');
    function row(p) {
      const percent = p.total ? Math.round(100*p.done/p.total) : 0;
      const name = C.project(p.id) ? link(C.projectURL(p.id),p.name) : esc(p.name);
      const progress = p.total===null ? 'Progress unavailable' : p.total===0 ? 'No tasks yet' :
        p.done+' of '+p.total+' done';
      return '<li><div>'+name+'</div><span>'+progress+'</span>'+
        (p.total ? '<div class="enclave-meter"><progress max="'+p.total+'" value="'+p.done+'" aria-label="'+
          esc(p.name)+' task progress"></progress><strong>'+percent+'%</strong></div>' : '')+'</li>';
    }
    const table = rows => '<ul class="enclave-list">'+rows.map(row).join('')+'</ul>';
    return '<div class="enclave-totals">'+esc(summary)+'</div>'+(open.length ? table(open) : '')+
      (rest.length ? '<details class="enclave-rest"><summary>'+rest.length+(open.length?' more':'')+' with no open tasks</summary>'+table(rest)+'</details>' : '');
  }
  function showProjects() {
    const box = byId('practice-enclave');
    if (!box || !active(session) || tab!=='overview' || document.hidden ||
        !byId('page-practice').classList.contains('active') || projectView?.box===box) return;
    closeProjects();
    const token = session;
    const user = root._firebaseUser;
    if (!user?.emailVerified || user.uid!==token.uid || !user.email) {
      box.innerHTML = note('Sign in to Daybook to see Enclave projects.');
      return;
    }
    const frame = document.createElement('iframe');
    frame.hidden = true;
    frame.title = 'Enclave read-only connection';
    const view = projectView = {box,frame};
    const current = () => projectView===view && active(token) && box.isConnected;
    const messages = {
      loading:'Checking Enclave…',
      waiting:'Waiting for Enclave to reconnect…',
      'signed-out':'Sign in to Enclave in this browser to see your active projects.',
      'different-account':'Sign in to Enclave with the same verified email you use for Daybook.',
      denied:'Enclave access is unavailable for this account.',
      error:'Could not load Enclave progress. Check your connection and try again.'
    };
    function report(status,rows) {
      if (!current()) return;
      clearTimeout(view.timer);
      const pending = status==='loading' || status==='waiting';
      if (pending) view.timer = setTimeout(view.failed,15000);
      box.setAttribute('aria-busy',String(pending));
      const fold = box.querySelector('details');
      if (fold) view.open = fold.open;
      box.innerHTML = status==='ready' ? projectRows(rows) : note(messages[status] || messages.error);
      if (view.open) box.querySelector('details')?.setAttribute('open','');
    }
    view.failed = () => report('error');
    frame.addEventListener('error',view.failed);
    frame.onload = () => {
      if (!current()) return;
      try {
        view.unsubscribe = frame.contentWindow.watchEnclaveProjects(user.email.toLowerCase(),report);
      } catch { view.failed(); }
    };
    report('loading');
    frame.src = './assets/enclave-summary.html';
    byId('page-practice').appendChild(frame);
  }

  const noPlan = () => section('timeline','No plan saved for this account','<p>Prospects, runway and reviews work without one.</p>');
  // The next action, wherever it sits, can be ticked or dated on Overview.
  function nextAction(q) {
    const t = q.next;
    if (!t) return eyebrow('Phase complete')+'<strong>All actions and gate criteria are complete.</strong>';
    const from = plan.track.phases.some(p=>p.id===q.where) ? plan.track.title :
      q.where.replace('gate:','')===q.current.id ? '' : C.phase(plan,q.where)?.title;
    const at = ' data-where="'+esc(q.where)+'" data-key="'+esc(t.id)+'"';
    return eyebrow('Next action'+(from?' · '+from:''))+'<strong>'+esc(t.text)+'</strong>'+
      (t.due?'<small'+(t.due<=today()?' class="practice-warning"':'')+'>'+esc(dueText(t))+'</small>':'')+
      (dating===t.id ? '<form id="practice-date"'+at+' data-draft="'+esc('date:'+t.id)+'">'+
        '<label>Due<input type="date" name="due" value="'+esc(t.due)+'"></label>'+line(save('Save date')+button('cancel-date','Cancel'))+'</form>' :
        line('<button type="button" class="tool-chip" data-do="done"'+at+' aria-label="Done: '+esc(t.text)+'">Done</button>'+
          (C.kind(plan,q.where)==='check' ? '' : '<button type="button" class="tool-chip" id="practice-set-date" data-do="date"'+at+'>'+(t.due?'Change date':'Set date')+'</button>')));
  }
  function overview(q) {
    const p = q.current;
    const focus = !plan.phases.length ? noPlan() : '<section class="practice-card practice-focus">'+phaseHeader(p)+phaseNav(p.id)+
      '<div class="practice-next">'+nextAction(q)+'</div>'+
      line((q.following?startNext(q.following):'<button type="button" data-do="tab" data-key="roadmap" class="btn-primary">View roadmap →</button>')+
        button('tab','Review this week','review'))+'</section>';
    const summary = '<section class="practice-card practice-glance"><h3>At a glance</h3>'+
      glance('roadmap','Roadmap actions',q.done+' / '+q.total)+
      glance('pipeline','Open prospects',state.prospects.filter(t=>!C.won(t)).length)+
      glance('money','Cash runway',q.money?.months==null?'Set up':metric(q))+
      '<div class="practice-milestone">'+icon('trophy')+'<div>'+eyebrow(q.milestone?'Next milestone':'Milestones')+
      '<strong>'+esc(q.milestone?.text || 'All milestones reached')+'</strong></div></div></section>';
    const attention = q.alerts.length ? '<section class="practice-card practice-heading practice-attention"><div>'+
      heading('alert','Needs attention')+note(q.alerts.join(' · '))+'</div>'+
      line((q.due.length || q.stale.length ? button('tab','View prospects','pipeline'):'')+
      (q.money?.months!=null && q.money.months<6 ? button('tab','Check runway','money'):''))+'</section>' : '';
    const project = '<section class="practice-card practice-delivery"><div class="practice-heading"><div>'+
      heading('practice','Active Enclave projects')+note('Read only · Manage tasks, deadlines and files in Enclave.')+'</div>'+
      line(button('refresh-projects','Refresh')+enclave(''))+'</div>'+
      '<div id="practice-enclave" role="status" aria-live="polite"></div>'+
      '<div class="enclave-shortcut">'+(state.projectId?enclave(state.projectId):'')+
      '<details><summary>'+(state.projectId?'Edit project link':'Link an Enclave project')+
      '</summary><form id="practice-link" data-draft="link">'+projectInput(state.projectId)+save('Save link')+'</form></details></div></section>';
    const transfer = fold('Bring over Praxis records',
      note('Preview your own browser records or a saved export. Existing Daybook entries take priority.')+
      line(button('local','Preview this browser'))+
      '<label>Or choose a saved Praxis export<input type="file" id="practice-file" accept=".json,application/json"></label>'+
      '<div id="practice-preview" role="status"></div>',!state.started,'history');
    return '<div class="practice-split">'+focus+summary+'</div>'+attention+project+transfer;
  }

  const dueText = t => (t.due<today()?'Overdue · ':t.due===today()?'Due today · ':'Due ')+formatDay(t.due);
  const startNext = p => '<button type="button" class="btn-primary" data-do="activate" data-key="'+esc(p.id)+'">Start phase '+esc(p.id)+' · '+esc(p.title)+'</button>';
  function check(key,t,where,locked=false) {
    if (item?.where===where && item.id===t.id) return itemForm(where,t);
    const done = !!state[key][t.id];
    const date = key==='achieved' && state.milestoneDate[t.id];
    return '<div class="practice-row"><label class="practice-check"><input type="checkbox" id="pr-'+esc(t.id)+'" data-check="'+key+'"'+
      (done?' checked':'')+(locked?' disabled':'')+'><span>'+esc(t.text)+
      (t.due && !done ? '<em class="practice-due'+(t.due<=today()?' practice-warning':'')+'">'+esc(dueText(t))+'</em>' : '')+'</span>'+
      (t.priority || date ? '<small class="'+(t.priority==='Must'?'practice-must':'')+'">'+esc(date?formatDay(date):t.priority)+'</small>' : '')+'</label>'+
      '<button type="button" class="practice-edit" data-do="edit-item" data-where="'+esc(where)+'" data-key="'+esc(t.id)+'" aria-label="Edit: '+esc(t.text)+'">Edit</button></div>';
  }
  // One list of the plan: its live items, a way to add one, and what was skipped.
  function checklist(key,where,locked=false) {
    const rows = C.items(plan,where), skipped = rows.filter(t=>t.skipped);
    const word = {action:'an action',step:'a step',check:where==='milestones'?'a milestone':'a criterion'}[C.kind(plan,where)];
    return C.live(rows).map(t=>check(key,t,where,locked)).join('')+
      (item?.where===where && !item.id ? itemForm(where,{}) :
        line('<button type="button" class="tool-chip" data-do="add-item" data-where="'+esc(where)+'">+ Add '+word+'</button>'))+
      (skipped.length ? '<details class="practice-skipped" data-fold="'+esc(where)+'"><summary><span>Skipped · '+skipped.length+'</span></summary>'+skipped.map(t=>
        '<div class="practice-row"><span>'+esc(t.text)+'</span><button type="button" class="practice-edit" data-do="restore-item" data-where="'+esc(where)+
        '" data-key="'+esc(t.id)+'" aria-label="Restore: '+esc(t.text)+'">Restore</button></div>').join('')+'</details>' : '');
  }
  function itemForm(where,t) {
    const type = C.kind(plan,where), id = t.id || '';
    return '<form class="practice-item-form" id="practice-item" data-draft="'+esc('item:'+where+':'+id)+'">'+
      '<label>'+(type==='action'?'Action':type==='step'?'Step':where==='milestones'?'Milestone':'Criterion')+
      '<textarea name="text" rows="2" required maxlength="500">'+esc(t.text)+'</textarea></label>'+
      (type==='check' ? '' : '<div class="practice-grid">'+(type==='action' ? '<label>Priority<select name="priority">'+
        ['Must','Should'].map(v=>'<option'+(v===(t.priority || 'Should')?' selected':'')+'>'+v+'</option>').join('')+'</select></label>' : '')+
        '<label>Due (optional)<input type="date" name="due" value="'+esc(t.due)+'"></label></div>')+
      line(save('Save')+button('cancel-item','Cancel')+(id ? button('skip-item','Skip') : '')+
        (t.added ? button('remove-item','Delete') : ''))+'</form>';
  }
  function phaseForm(p) {
    return '<form id="practice-phase" data-draft="'+esc('phase:'+p.id)+'"><div class="practice-grid"><label>Phase name<input required name="title" maxlength="120" value="'+esc(p.title)+'"></label>'+
      '<label>When<input name="timeframe" maxlength="120" value="'+esc(p.timeframe)+'"></label></div>'+
      '<label>What it is for<textarea name="context" rows="3" maxlength="2000">'+esc(p.context)+'</textarea></label>'+
      '<label>Gate name<input name="gate" maxlength="160" value="'+esc(p.gate.label)+'"></label>'+
      line(save('Save phase')+button('cancel-item','Cancel'))+'</form>';
  }
  function roadmap(q) {
    const p = C.phase(plan,phaseId) || q.current;
    if (!plan.phases.length) return noPlan();
    const isCurrent = p.id===q.current.id;
    const gate = section('shield',p.gate.label,checklist('gateCompleted','gate:'+p.id)+
      (C.cleared(plan,state,p.id)?note('Gate cleared.'):'')+line(button('page','Check learning and CPE in Scout','scout')));
    const milestones = fold('Milestones',checklist('achieved','milestones'),false,'trophy',tally(plan.milestones,state.achieved));
    return '<div class="practice-card practice-path">'+phaseNav(p.id)+'</div>'+
      '<div class="practice-split"><section class="practice-card">'+
      (item?.where==='phase' && item.id===p.id ? phaseForm(p) : phaseHeader(p)+(p.context?note(p.context):'')+
        line((!isCurrent?button('activate','Make current phase',p.id):q.following?startNext(q.following):'')+button('edit-phase','Edit phase',p.id)))+
      checklist('completed',p.id)+'</section><div>'+gate+milestones+'</div></div>';
  }
  // A second pathway beside the phases, locked until the gate the plan names.
  function track() {
    const opens = plan.track.opensAfter, locked = C.trackLocked(plan,state);
    return (locked ? '<div class="practice-notice">'+icon('lock')+'<span>Preview the pathway now. Clear Gate '+esc(opens)+' to record progress.</span>'+
      button('phase','See Gate '+opens,opens)+'</div>' : '')+
      plan.track.phases.map((p,i)=>fold('Phase '+(i+1)+' · '+p.title,
        note([p.timeframe,p.context].filter(Boolean).join(' · '))+checklist('completed',p.id,locked),i===0,'shield',tally(p.tasks,state.completed))).join('');
  }
  function projectInput(id) {
    return '<label>Enclave project ID (optional)<input name="projectId" maxlength="128" pattern="[a-zA-Z0-9_\\-]+" value="'+esc(id)+'"></label>';
  }
  function prospectForm(p={}) {
    return '<form id="practice-prospect" data-draft="prospect:'+esc(p.id || '')+'"><div class="practice-grid"><label>Name<input required name="name" maxlength="150" value="'+esc(p.name)+'"></label>'+
      '<label>Company<input name="company" maxlength="180" value="'+esc(p.company)+'"></label>'+
      '<label>Stage<select name="stage">'+C.stages.map(t=>'<option value="'+t.id+'"'+(t.id===p.stage?' selected':'')+'>'+esc(t.label)+'</option>').join('')+'</select></label>'+
      '<label>Follow up<input type="date" name="followUp" value="'+esc(p.followUp)+'"></label></div>'+
      '<label>Notes<textarea name="note" rows="3" maxlength="5000">'+esc(p.note)+'</textarea></label>'+
      projectInput(p.projectId)+line(save(editing?'Update prospect':'Add prospect')+(editing?button('cancel','Cancel')+button('remove','Delete prospect',editing):''))+'</form>';
  }
  function pipeline(q) {
    const byStage = C.stages.map(stage=>{
      const people = state.prospects.filter(p=>p.stage===stage.id);
      if (!people.length) return '';
      const rows = people.map(p=>{
        const flag = q.due.includes(p)?'Follow-up due':q.stale.includes(p)?'Unchanged for 14+ days':'';
        return '<div class="practice-person"><div><strong>'+esc(p.name)+'</strong>'+
          (p.company?' · '+esc(p.company):'')+
          (flag?'<div class="practice-warning">'+flag+'</div>':'')+
          (p.followUp && !C.won(p)?note('Follow up · '+formatDay(p.followUp)):'')+(p.note?note(p.note):'')+'</div>'+
          line((C.won(p)?enclave(p.projectId):'')+button('edit','Edit',p.id))+'</div>';
      }).join('');
      return section('trends',stage.label+' · '+people.length,rows);
    }).join('');
    return '<div class="practice-heading"><div><h2>Prospects</h2>'+
      note('Track outreach and proposals here. Link signed work to its Enclave project.')+'</div>'+
      line(button('page','Meeting briefs','evidence')+enclave(''))+'</div>'+
      (editing ? section('note','Edit prospect',prospectForm(state.prospects.find(p=>p.id===editing))) :
        fold('Add a prospect',prospectForm(),!state.prospects.length || drafts.has('prospect:'),'note'))+byStage;
  }
  function money(q) {
    const f = state.financial || C.finance({}), m = q.money;
    const fields = (labels,values) => '<div class="practice-grid">'+Object.keys(labels).map(k=>{
      const percent = k==='taxRate' || k==='utilization';
      return '<label>'+esc(labels[k])+'<input name="'+k+'" type="number" inputmode="decimal" required step="0.01" min="'+(k==='utilization'?0.01:0)+'" max="'+(percent?k==='taxRate'?99.99:100:1e12)+'" value="'+values[k]+'"></label>';
    }).join('')+'</div>';
    const summary = '<div class="practice-card practice-results"><h3>'+icon('coins')+'Monthly outlook</h3>'+
      stat('Cash runway',metric(q))+stat('Monthly costs',m?pesos(m.burn):'—')+stat('Net after reserve',m?pesos(m.net):'—')+
      stat('Billing target at full capacity',m?pesos(m.target):'—')+
      note(!m?'Save your figures to see your cash runway and billing target.':m.months===null?'Enter monthly costs to calculate runway.':'Based on your saved figures.')+'</div>';
    return '<div class="practice-split">'+section('sliders','Runway calculator · PHP',
      '<form id="practice-money" data-draft="money">'+fields(C.inputs,f)+'<h4>Personal costs per month</h4>'+fields(C.monthly,f.monthly)+line(save('Save and calculate'))+'</form>')+
      '<div>'+summary+fold('How the figures work',note('Runway divides savings by combined personal and business costs, assuming no receipts.')+
        note('Net deducts the tax reserve from expected receipts before costs. The billing target adjusts costs for the reserve and billable time.'),false,'help')+'</div></div>';
  }
  function resources() {
    const entry = (title,body) => '<div class="practice-entry"><h4>'+esc(title)+'</h4>'+body+'</div>';
    return '<div class="practice-heading"><div><h2>Playbook</h2>'+
      note('Check current fees, credentials and requirements before using these notes.')+'</div>'+button('page','Learning and CPE in Scout','scout')+'</div>'+
      fold('Services and pricing',plan.pricingServices.map(p=>entry(p.title,note(p.desc)+
        '<div class="practice-tiers">'+p.tiers.map(t=>'<div>'+eyebrow(t.tier)+'<strong>'+esc(t.php)+'</strong><small>'+esc(t.usd)+'</small>'+note(t.scope)+note(t.note)+'</div>').join('')+'</div>')).join(''),false,'coins')+
      fold('Target clients',plan.clients.map(t=>entry(t.name,note(t.why)+note(t.credential))).join(''),false,'radar')+
      fold('Training and credentials',plan.trainingResources.map(r=>entry(r.category,r.items.map(t=>'<p>'+link(t.url,t.name)+' · '+esc(t.org)+'</p>'+note(t.note)).join(''))).join(''),false,'trophy')+
      fold('Practice risks',plan.risks.map(t=>entry(t.label,note(t.note))).join(''),false,'shield')+
      fold('Professional habits',plan.mindsetPillars.map(t=>entry(t.title,note(t.subtitle)+'<ul>'+t.practices.map(v=>'<li>'+esc(v)+'</li>').join('')+'</ul>')).join(''),false,'journal')+
      fold('AI workflows',plan.aiWorkflows.map(w=>entry(w.title,note(w.subtitle)+w.usecases.map(t=>fold(t.label,note(t.when)+'<textarea readonly rows="7" aria-label="Prompt">'+esc(t.prompt)+'</textarea>')).join(''))).join(''),false,'sparkle');
  }
  function review() {
    // Text typed for last week stays with last week until it is saved.
    const start = [...drafts.keys()].find(k=>k.startsWith('review:'))?.slice(7) || week();
    const previous = Object.entries(state.reviews).reverse().filter(([id])=>id!==start);
    return '<section class="practice-card"><div class="practice-heading"><h2>Week of '+formatDay(start)+'</h2>'+
      line(button('page','This week on Today','today'))+'</div>'+
      '<form id="practice-review" data-draft="review:'+start+'" data-start="'+start+'">'+
      '<label>'+esc(weekly)+'<textarea rows="3" maxlength="2000" name="contact">'+esc(state.reviews[start]?.answers.contact)+'</textarea></label>'+
      line(save('Save'))+'</form></section>'+
      previous.map(([id,r])=>fold(formatDay(id)+' · '+formatDay(r.date),Object.entries(r.answers).map(([k,v])=>'<strong>'+esc(asked(k))+'</strong>'+note(v)).join(''),false,'history')).join('');
  }
  function paint() {
    if (!active(session) || !state) return;
    // Saving on Overview keeps the live project list instead of reloading it.
    const projects = tab==='overview' && projectView?.box;
    if (!projects) closeProjects();
    if (editing && !state.prospects.some(p=>p.id===editing)) editing = null;
    if (tab==='track' && !plan.track.phases.length) tab = 'overview';
    const body = byId('practice-body');
    // Folds opened on a checklist stay open while the same list repaints.
    const view = tab+':'+(tab==='roadmap'?phaseId:'');
    const folds = () => [...body.querySelectorAll('details')].map(el=>[el.dataset.fold || el.querySelector('summary span')?.textContent,el]);
    const open = painted===view && (tab==='roadmap' || tab==='track') ? new Map(folds().map(([name,el])=>[name,el.open])) : null;
    painted = view;
    byId('practice-menu').innerHTML = Object.entries(tabs).filter(([id])=>id!=='track' || plan.track.phases.length).map(([id,title])=>
      '<button type="button" data-do="tab" data-key="'+id+'" aria-pressed="'+(id===tab)+'">'+icon(tabIcons[id])+esc(id==='track' && plan.track.title || title)+'</button>').join('');
    body.innerHTML = ({overview,roadmap,pipeline,money,track,resources,review})[tab](C.summary(plan,state,today()));
    if (open) folds().forEach(([name,el])=>{ if (open.has(name)) el.open = open.get(name); });
    if (projects) byId('practice-enclave').replaceWith(projects);
    body.querySelectorAll('form[data-draft]').forEach(restoreDraft);
    renderToday();
    showProjects();
  }
  function restoreDraft(form) {
    const kept = drafts.get(form.dataset.draft);
    if (!kept) return;
    for (const [name,value] of Object.entries(kept)) if (form.elements[name]) form.elements[name].value = value;
    markDraft(form);
  }
  function markDraft(form) {
    if (!form.querySelector('.practice-draft')) form.insertAdjacentHTML('beforeend','<div class="practice-line practice-draft"><small>Not saved yet</small>'+button('discard','Discard')+'</div>');
  }
  function typed(e) {
    const form = e.target.closest?.('form[data-draft]');
    if (!form || !active(session)) return;
    drafts.set(form.dataset.draft,Object.fromEntries(new FormData(form)));
    markDraft(form);
  }
  function showPreview(source) {
    status('');
    preview = C.migrate(plan,source,state);
    byId('practice-preview').innerHTML = note('Add '+preview.entries.length+' items to your private Daybook?')+
      note(preview.entries.join(' · '))+
      fold('Review the resulting private records','<pre style="white-space:pre-wrap">'+esc(JSON.stringify(preview.state,null,2))+'</pre>')+
      line(button('import','Import these records')+button('cancel','Cancel'));
  }
  function fail(err) {
    status(err.message || 'Check your entry and retry.',true);
    byId('practice-status').scrollIntoView({block:'nearest'});
  }
  function click(e) {
    const target = e.target.closest('[data-do]');
    if (!target || !active(session) || busy) return;
    if (target.closest('#practice-menu') && target.getAttribute('aria-pressed')==='true') return;
    const {do:action,key} = target.dataset;
    if (action==='reload') { state = null; return load(true); }
    if (!state) return;
    if (action==='refresh-projects') { closeProjects(); return showProjects(); }
    if (action==='open') {
      if (!editing && !preview && tab!=='review' && tab!=='money' && tab!=='pipeline') {
        tab='overview';
        paint();
      }
      return root.switchPage('practice');
    }
    if (action==='page') return root.switchPage(key);
    status('');
    if (action==='local') {
      preview = null;
      byId('practice-preview').textContent = '';
      try { showPreview(C.local(root.localStorage)); } catch(err) { fail(err); }
      return;
    }
    if (action==='import' && preview) return change(s=>Object.assign(s,preview.state));
    if (action==='remove' && root.confirm('Delete this prospect from Daybook? The Enclave project will stay intact.')) {
      return change(s=>s.prospects=s.prospects.filter(p=>p.id!==key),'prospect:'+key);
    }
    if (action==='activate') { phaseId = key; return change(s=>s.currentPhaseId=key); }
    if (action==='discard') {
      drafts.delete(target.closest('form').dataset.draft);
      return paint();
    }
    if (action==='done' || action==='undo') return tick(target.dataset,action==='done');
    if (action==='date' || action==='cancel-date') {
      if (action==='cancel-date') drafts.delete('date:'+dating);
      dating = action==='date' ? key : null;
      paint();
      return (byId('practice-date')?.elements.due || byId('practice-set-date'))?.focus({preventScroll:true});
    }
    if (planClick(action,target)) return;
    if (!['tab','cancel','edit','phase'].includes(action)) return;
    preview = null;
    if (action==='cancel') { drafts.delete('prospect:'+(editing || '')); editing = null; }
    if (action==='tab') tab=key;
    if (action==='phase') { tab='roadmap'; phaseId=key; }
    if (action==='tab' && tab==='roadmap' && !item) phaseId=C.current(plan,state).id;
    if (action==='edit') editing=key;
    paint();
    if (action==='edit') byId('practice-prospect').elements.name.focus();
    else {
      const nav = byId('practice-menu');
      const selected = action==='phase' ? byId('practice-body').querySelector('[aria-pressed="true"]') : nav.querySelector('[aria-pressed="true"]');
      selected?.focus({preventScroll:true});
      nav.scrollIntoView({block:'nearest'});
    }
  }
  // Done on Overview, with a way back because the next action takes its place.
  async function tick({where,key},done) {
    const box = C.kind(plan,where)==='check' ? 'gateCompleted' : 'completed', name = C.items(plan,where).find(t=>t.id===key)?.text;
    await change(s=>s[box][key]=done);
    if (!done || !state?.[box][key]) return;
    status('Done: '+name);
    byId('practice-status').insertAdjacentHTML('beforeend',' <button type="button" class="tool-chip" data-do="undo" data-where="'+esc(where)+'" data-key="'+esc(key)+'">Undo</button>');
    byId('practice-status').lastChild.focus({preventScroll:true});
  }
  // Editing the plan itself. Returns true when the tap was one of these.
  function planClick(action,target) {
    const {where,key=''} = target.dataset;
    const opens = {'edit-item':{where,id:key},'add-item':{where,id:''},'edit-phase':{where:'phase',id:key}}[action];
    if (opens) {
      item = opens;
      paint();
      const form = byId('practice-item') || byId('practice-phase');
      form?.querySelector('textarea,input').focus({preventScroll:true});
      form?.scrollIntoView({block:'nearest'});
      return true;
    }
    const draft = target.closest('form')?.dataset.draft;
    if (action==='cancel-item') { const id = item?.id; drafts.delete(draft); item = null; paint(); focusEdit(id); return true; }
    try {
      if (action==='restore-item') { changePlan(C.skipItem(plan,where,key,false)); return true; }
      if (action==='skip-item') { changePlan(C.skipItem(plan,item.where,item.id,true),draft); return true; }
      if (action==='remove-item') {
        if (root.confirm('Delete this from your plan?')) changePlan(C.removeItem(plan,item.where,item.id),draft);
        return true;
      }
    } catch(err) { fail(err); return true; }
    return false;
  }
  async function changed(e) {
    if (!state || !active(session) || busy) return;
    const input = e.target;
    if (input.id==='practice-file') {
      const token=session, file=input.files[0];
      preview = null;
      byId('practice-preview').textContent = '';
      if (!file) return;
      try {
        if (file.size>2000000) throw Error('Choose a smaller export.');
        const data = JSON.parse(await file.text());
        if (!active(token) || !input.isConnected || input.files[0]!==file || busy) return;
        if (data.format!=='praxis-solo-v1') throw Error('Choose a Praxis solo export.');
        showPreview(data);
      } catch(err) { if (active(token)) fail(err); }
      return;
    }
    if (!input.dataset.check) return;
    const key=input.dataset.check, id=input.id.slice(3);
    return change(s=>{
      s[key][id]=input.checked;
      if (key==='achieved') {
        if (input.checked) s.milestoneDate[id]=today();
        else delete s.milestoneDate[id];
      }
    });
  }
  function submit(e) {
    e.preventDefault();
    if (!state || !active(session) || busy) return;
    const form = e.target;
    const data = Object.fromEntries(new FormData(form)), draft = form.dataset.draft;
    try {
      if (form.id==='practice-item') return changePlan(C.saveItem(plan,item.where,item.id,{...data,newId:'own-'+crypto.randomUUID()}),draft);
      if (form.id==='practice-date') {
        const {where,key} = form.dataset;
        return changePlan(C.saveItem(plan,where,key,{...C.items(plan,where).find(t=>t.id===key),due:data.due}),draft,()=>{ dating=null; })
          .then(()=>byId('practice-set-date')?.focus({preventScroll:true}));
      }
      if (form.id==='practice-phase') return changePlan(C.savePhase(plan,item.id,data),draft);
      if (form.id==='practice-link') return change(s=>s.projectId=C.project(data.projectId),draft);
      if (form.id==='practice-money') {
        const financial=C.finance({...data,monthly:data});
        return change(s=>s.financial=financial,draft);
      }
      if (form.id==='practice-review') {
        return change(s=>{
          const start = form.dataset.start, answers = {...s.reviews[start]?.answers,contact:data.contact.trim()};
          if (!answers.contact) delete answers.contact;
          if (Object.keys(answers).length) s.reviews[start]={answers,date:today()};
          else delete s.reviews[start];
        },draft);
      }
      if (form.id==='practice-prospect') {
        if (!data.name.trim()) throw Error('Enter a name.');
        const was=editing;
        const prospect={...data,name:data.name.trim(),projectId:C.project(data.projectId),id:was || crypto.randomUUID(),lastUpdated:Date.now()};
        return change(s=>{
          if (was) s.prospects=s.prospects.map(p=>p.id===was?prospect:p);
          else s.prospects.push(prospect);
        },draft,()=>{ editing=null; });
      }
    } catch(err) { fail(err); }
  }
  document.addEventListener('DOMContentLoaded',()=>{
    const page = byId('page-practice');
    page.addEventListener('click',click);
    page.addEventListener('input',typed);
    page.addEventListener('change',changed);
    page.addEventListener('submit',submit);
    byId('practice-today').addEventListener('click',click);
  });
  document.addEventListener('visibilitychange',()=>document.hidden ? closeProjects() : showProjects());
  root.addEventListener('pagehide',closeProjects);
  root.addEventListener('pageshow',showProjects);
  root.Practice = {load,reset,renderToday,closeProjects,idea() {
    if (active(session) && state?.started) return C.summary(plan,state,today()).next?.text;
  }};
})(globalThis);
