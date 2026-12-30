(function(root) {
  'use strict';
  if (typeof document === 'undefined') return;
  const D = root.PracticeData, C = root.PracticeCore;
  const byId = id => document.getElementById(id);
  const esc = s => root.esc(String(s ?? ''));
  const today = () => root.WeeklyReviewCore.today();
  const week = () => root.WeeklyReviewCore.weekStart(today());
  const pesos = n => n.toLocaleString('en-PH',{style:'currency',currency:'PHP',maximumFractionDigits:0});
  const tabs = {overview:'Overview',roadmap:'Roadmap',pipeline:'Prospects',money:'Runway',expert:'Expert witness',resources:'Playbook',review:'Weekly review'};
  const questionGroups = {d:D.decisionQuestions,r:D.reflectionQuestions};
  const button = (action,label,id='') => '<button type="button" class="tool-chip" data-do="'+action+'" data-key="'+esc(id)+'">'+esc(label)+'</button>';
  const save = label => '<button type="submit" class="btn-primary">'+label+'</button>';
  const card = (title,body) => '<section class="practice-card"><h3>'+esc(title)+'</h3>'+body+'</section>';
  const fold = (title,body,open=false) => '<details class="practice-card"'+(open?' open':'')+'><summary>'+esc(title)+'</summary>'+body+'</details>';
  const link = (url,label) => '<a href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">'+esc(label)+' ↗</a>';
  const enclave = id => link(C.projectURL(id), id?'Open project in Enclave':'Open Enclave projects');
  const line = content => '<div class="practice-line">'+content+'</div>';
  const note = text => '<p>'+esc(text)+'</p>';
  const stat = (label,value) => '<div><small>'+esc(label)+'</small><strong>'+esc(value)+'</strong></div>';
  const metric = q => q.money?.months == null ? '—' : Math.floor(q.money.months*10)/10+' mo';
  let session, state, revision, pending, busy, preview, editing, phaseId, tab;
  function owner() { return !!root._firebaseUid && !root.daybookMember && root.fbIsDaybookOwner?.() === true; }
  function active(token) { return token === session && token?.uid === root._firebaseUid && owner(); }
  function status(message, error=false) {
    const box = byId('practice-status');
    box.textContent = message;
    box.classList.toggle('practice-error',error);
  }
  function reset() {
    session = state = pending = editing = preview = null;
    busy = false;
    tab = 'overview';
    for (const id of ['practice-body','practice-menu','practice-status','practice-today']) {
      const node = byId(id);
      if (node) { node.textContent = ''; node.inert = false; }
    }
    if (byId('practice-today')) byId('practice-today').hidden = true;
  }
  async function load() {
    if (!owner()) return reset();
    if (active(session) && pending) return pending;
    if (active(session) && state) return renderToday();
    reset();
    const token = session = {uid:root._firebaseUid};
    status('Loading your practice…');
    pending = Promise.resolve().then(()=>root.fbLoadPractice(token.uid)).then(data=>{
      if (!active(token)) return;
      state = data?.state || C.empty();
      revision = data?.revision || 0;
      phaseId = state.currentPhaseId;
      paint();
      status('');
    }).catch(()=>{
      if (!active(token)) return;
      state = null;
      status('Practice could not load. Check your connection and retry.',true);
      byId('practice-body').innerHTML = button('reload','Retry');
    }).finally(()=>{ if (active(token)) pending=null; });
    return pending;
  }
  async function change(update) {
    if (busy || !state || !active(session)) return;
    const token = session;
    const next = JSON.parse(JSON.stringify(state));
    update(next);
    next.started = true;
    busy = true;
    const body = byId('practice-body');
    const focus = document.activeElement?.id;
    body.inert = true;
    status('Saving…');
    try {
      const result = await root.fbSavePractice(token.uid,revision,next);
      if (!active(token)) return;
      state = next;
      revision = result;
      preview = editing = null;
      paint();
      status('Saved');
      if (tab==='overview' && document.activeElement===document.body && !focus) {
        byId('practice-status').scrollIntoView({block:'nearest'});
      }
    } catch (error) {
      if (!active(token)) return;
      body.querySelectorAll('[data-check]').forEach(el => el.checked = !!state[el.dataset.check][el.id.slice(3)]);
      status(error.code === 'practice-conflict' ? 'Saved elsewhere. Copy any edits, then reload Practice.' : 'Could not save. Check your connection and retry.',true);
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
    const q = C.summary(state,today());
    box.innerHTML = '<b>Practice · '+esc(q.current.title)+'</b> · '+q.phaseDone+'/'+q.current.tasks.length+
      (q.alerts.length ? '<br>'+esc(q.alerts.join(' · ')) : '')+
      (q.next ? '<br>'+esc(q.next.text) : '')+' '+button('open','Open Practice');
    box.hidden = false;
    root.markTodayQuiet?.(box,!q.alerts.length && !q.next);
  }
  function overview(q) {
    const p = q.current;
    return '<div class="practice-stats">'+stat('Roadmap',q.done+' / '+q.total)+stat('Open prospects',state.prospects.filter(t=>!C.won(t)).length)+stat('Cash runway',metric(q))+'</div>'+
      card(p.label+' · '+p.title,
        '<progress aria-label="Phase progress" value="'+q.phaseDone+'" max="'+p.tasks.length+'"></progress>'+
        note(q.phaseDone+' of '+p.tasks.length+' actions complete · '+q.remaining+' gate criteria left')+
        (q.next ? '<strong>Next · '+esc(q.next.text)+'</strong>' : note('All actions and criteria complete.'))+
        (q.milestone ? note('Next milestone · '+q.milestone.title) : '')+
        line(button('tab','View roadmap','roadmap')+button('tab','Review this week','review')+button('page','Decisions','decisions')))+
      (q.alerts.length ? card('Needs attention',q.alerts.map(note).join('')+line(button('tab','View prospects','pipeline')+button('tab','Check runway','money'))) : '')+
      card('Project delivery',note('Open Enclave to create projects, assign work and track delivery. Copy the project ID back here for a shortcut.')+
        '<form id="practice-link">'+line(enclave(state.projectId)+projectInput(state.projectId)+save('Save link'))+'</form>')+
      fold('Bring over Praxis records',note('Preview solo progress, prospects, runway, milestones and personal review answers. Only import your own data. Browser records may belong to another account. Existing Daybook entries take priority.')+
        line(button('local','Preview this browser')+link('https://bobbynacario-design.github.io/forensic-bi-strategy/#transfer','Export from Praxis'))+
        '<label>Or choose a Praxis export<input type="file" id="practice-file" accept=".json,application/json"></label>'+
        '<div id="practice-preview" role="status"></div>',!state.started);
  }
  function check(key,t,locked=false) {
    const date = key==='achieved' && state.milestoneDate[t.id];
    return '<label class="practice-check"><input type="checkbox" id="pr-'+t.id+'" data-check="'+key+'"'+
      (state[key][t.id]?' checked':'')+(locked?' disabled':'')+'><span>'+esc(t.text || t.title)+'</span>'+
      (t.priority || date ? '<small>'+esc(date || t.priority)+'</small>' : '')+'</label>';
  }
  function roadmap() {
    const p = C.phase(phaseId);
    return line(D.phases.map(t=>button('phase',t.label+(t.id===state.currentPhaseId?' · Current':''),t.id)).join(''))+
      card(p.label+' · '+p.title,note(p.timeframe+' · '+p.context)+
        (p.id!==state.currentPhaseId?button('activate','Make current phase',p.id):'')+
        p.tasks.map(t=>check('completed',t)).join(''))+
      card(p.gate.label,p.gate.criteria.map(t=>check('gateCompleted',t)).join('')+
        (C.cleared(state,p.id)?note('Gate cleared.'):'')+button('page','Check learning and CPE in Scout','scout'))+
      card('Milestones',D.milestonesList.map(t=>check('achieved',t)).join(''));
  }
  function expert() {
    const locked = !C.cleared(state,'C');
    return (locked ? note('Preview the pathway now. Clear Gate C on the roadmap to record progress.')+button('phase','See Gate C','C') : '')+
      D.expertWitnessPhases.map((p,i)=>fold(p.label+' · '+p.title,note(p.timeframe+' · '+p.context)+
        p.tasks.map(t=>check('completed',t,locked)).join(''),i===0)).join('');
  }
  function projectInput(id) {
    return '<label>Enclave project ID (optional)<input name="projectId" maxlength="128" pattern="[a-zA-Z0-9_\\-]+" value="'+esc(id)+'"></label>';
  }
  function prospectForm(p={}) {
    return '<form id="practice-prospect"><div class="practice-grid"><label>Name<input required name="name" maxlength="150" value="'+esc(p.name)+'"></label>'+
      '<label>Company<input name="company" maxlength="180" value="'+esc(p.company)+'"></label>'+
      '<label>Stage<select name="stage">'+D.pipelineStageDefs.map(t=>'<option value="'+t.id+'"'+(t.id===p.stage?' selected':'')+'>'+esc(t.label)+'</option>').join('')+'</select></label>'+
      '<label>Follow up<input type="date" name="followUp" value="'+esc(p.followUp)+'"></label></div>'+
      '<label>Notes<textarea name="note" rows="3" maxlength="5000">'+esc(p.note)+'</textarea></label>'+
      projectInput(p.projectId)+line(save(editing?'Update prospect':'Add prospect')+(editing?button('cancel','Cancel')+button('remove','Delete prospect',editing):''))+'</form>';
  }
  function pipeline(q) {
    const byStage = D.pipelineStageDefs.map(stage=>{
      const people = state.prospects.filter(p=>p.stage===stage.id);
      if (!people.length) return '';
      return card(stage.label+' · '+people.length,people.map(p=>
        '<div class="practice-person"><strong>'+esc([p.name,p.company].filter(Boolean).join(' · '))+'</strong>'+
        (q.due.includes(p)?' <b>Follow-up due</b>':q.stale.includes(p)?' <b>Unchanged for 14+ days</b>':'')+
        (p.followUp && !C.won(p)?note('Follow up · '+p.followUp):'')+(p.note?note(p.note):'')+
        line(button('edit','Edit',p.id)+(C.won(p)?enclave(p.projectId):''))+'</div>').join(''));
    }).join('');
    return note('Move prospects from outreach to signed work here. For won work and retainers, create or open the project in Enclave and save its ID on the prospect.')+
      line(enclave('')+button('page','Meeting briefs in Evidence','evidence'))+
      (editing ? card('Edit prospect',prospectForm(state.prospects.find(p=>p.id===editing))) : fold('Add a prospect',prospectForm(),!state.prospects.length))+byStage;
  }
  function money(q) {
    const f = state.financial || C.finance({}), m = q.money;
    const fields = (labels,values) => '<div class="practice-grid">'+Object.keys(labels).map(k=>{
      const percent = k==='taxRate' || k==='utilization';
      return '<label>'+esc(labels[k])+'<input name="'+k+'" type="number" required step="0.01" min="'+(k==='utilization'?0.01:0)+'" max="'+(percent?k==='taxRate'?99.99:100:1e12)+'" value="'+values[k]+'"></label>';
    }).join('')+'</div>';
    return (m ? '<div class="practice-stats">'+stat('Monthly costs',pesos(m.burn))+stat('Cash runway',metric(q))+stat('Net / month',pesos(m.net))+'</div>'+
      note('Full-capacity monthly billing target · '+pesos(m.target)) : '')+
      card('Runway calculator · PHP',note('Runway uses savings divided by personal and business costs, assuming no receipts. Net deducts your tax reserve from receipts before costs. The billing target adjusts costs for the reserve and billable time.')+
      '<form id="practice-money">'+fields(C.inputs,f)+'<h4>Personal costs per month</h4>'+fields(C.monthly,f.monthly)+line(save('Save and calculate'))+'</form>');
  }
  function resources() {
    const item = (title,body) => '<h4>'+esc(title)+'</h4>'+body;
    return line(button('page','Learning and CPE in Scout','scout'))+
      note('From the Praxis playbook. Check current fees, credentials and requirements before relying on these notes.')+
      fold('Services and pricing',D.pricingServices.map(p=>item(p.title,note(p.desc)+p.tiers.map(t=>item(t.tier+' · '+t.php+' · '+t.usd,note(t.scope)+note(t.note))).join(''))).join(''))+
      fold('Target clients',D.clients.map(t=>item(t.name,note(t.why)+note(t.credential))).join(''))+
      fold('Training and credentials',D.trainingResources.map(r=>item(r.category,r.items.map(t=>'<p>'+link(t.url,t.name)+' · '+esc(t.org)+'</p>'+note(t.note)).join(''))).join(''))+
      fold('Practice risks',D.risks.map(t=>item(t.label,note(t.note))).join(''))+
      fold('Professional habits',D.mindsetPillars.map(t=>item(t.title,note(t.subtitle)+t.practices.map(note).join(''))).join(''))+
      fold('AI workflows',D.aiWorkflows.map(w=>item(w.title,note(w.subtitle)+w.usecases.map(t=>fold(t.label,note(t.when)+'<textarea readonly rows="7" aria-label="Prompt">'+esc(t.prompt)+'</textarea>')).join(''))).join(''));
  }
  function review() {
    const start = week();
    const previous = Object.entries(state.reviews).reverse().filter(([id])=>id!==start);
    return card('Week of '+start,note('Capture your business reflections here. Choose commitments in This week on Today.')+
      '<form id="practice-review" data-start="'+start+'">'+Object.entries(questionGroups).map(([key,list])=>list.map((q,i)=>
        '<label>'+esc(q)+'<textarea rows="2" maxlength="2000" name="'+key+i+'">'+esc(state.reviews[start]?.answers[key+i])+'</textarea></label>').join('')).join('')+
      line(save('Save reflections')+button('page','This week on Today','today'))+'</form>')+
      previous.map(([id,r])=>fold(id+' · '+r.date,Object.entries(r.answers).map(([k,v])=>'<strong>'+esc(questionGroups[k[0]]?.[Number(k.slice(1))] || k)+'</strong>'+note(v)).join(''))).join('');
  }
  function paint() {
    if (!active(session) || !state) return;
    byId('practice-menu').innerHTML = Object.entries(tabs).map(([id,title])=>button('tab',title,id)).join('');
    byId('practice-menu').querySelector('[data-key="'+tab+'"]').setAttribute('aria-pressed','true');
    byId('practice-body').innerHTML = ({overview,roadmap,pipeline,money,expert,resources,review})[tab](C.summary(state,today()));
    byId('practice-body').querySelector('[data-do="phase"][data-key="'+phaseId+'"]')?.setAttribute('aria-pressed','true');
    renderToday();
  }
  function showPreview(source) {
    status('');
    preview = C.migrate(source,state);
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
    const {do:action,key} = target.dataset;
    if (action==='reload') { reset(); return load(); }
    if (!state) return;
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
      return change(s=>s.prospects=s.prospects.filter(p=>p.id!==key));
    }
    if (action==='activate') return change(s=>s.currentPhaseId=key);
    if (!['tab','cancel','edit','phase'].includes(action)) return;
    preview = editing = null;
    if (action==='tab') tab=key;
    if (action==='phase') { tab='roadmap'; phaseId=key; }
    if (action==='tab' && tab==='roadmap') phaseId=state.currentPhaseId;
    if (action==='edit') editing=key;
    paint();
    if (editing) byId('practice-prospect').elements.name.focus();
    else {
      const nav = byId('practice-menu');
      nav.querySelector('[aria-pressed]').focus({preventScroll:true});
      nav.scrollIntoView({block:'nearest'});
    }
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
    const data = Object.fromEntries(new FormData(form));
    try {
      if (form.id==='practice-link') return change(s=>s.projectId=C.project(data.projectId));
      if (form.id==='practice-money') {
        const financial=C.finance({...data,monthly:data});
        return change(s=>s.financial=financial);
      }
      if (form.id==='practice-review') {
        const answers = Object.fromEntries(Object.entries(data).filter(([,v])=>v.trim()));
        return change(s=>s.reviews[form.dataset.start]={answers,date:today()});
      }
      if (form.id==='practice-prospect') {
        if (!data.name.trim()) throw Error('Enter a name.');
        const prospect={...data,name:data.name.trim(),projectId:C.project(data.projectId),id:editing || crypto.randomUUID(),lastUpdated:Date.now()};
        return change(s=>{
          if (editing) s.prospects=s.prospects.map(p=>p.id===editing?prospect:p);
          else s.prospects.push(prospect);
        });
      }
    } catch(err) { fail(err); }
  }
  document.addEventListener('DOMContentLoaded',()=>{
    const page = byId('page-practice');
    page.addEventListener('click',click);
    page.addEventListener('change',changed);
    page.addEventListener('submit',submit);
    byId('practice-today').addEventListener('click',click);
  });
  root.Practice = {load,reset,renderToday,idea() {
    if (active(session) && state?.started) return C.summary(state,today()).next?.text;
  }};
})(globalThis);
