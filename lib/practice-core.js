// Private practice planning only. The plan itself (phases, actions, playbook)
// is a private account document and never ships with the site; this file only
// knows its shape. Enclave IDs are navigation targets, never project records.
(function(root) {
  'use strict';
  const stages = [['prospect','Prospects'],['outreach','Outreach'],['meeting','Meeting'],['proposal','Proposal'],['won','Won'],['retainer','Retainer']]
    .map(([id,label]) => ({id,label}));
  const monthly = {rent:'Rent', food:'Food', transport:'Transport', utilities:'Utilities', insurance:'Insurance', other:'Other'};
  const inputs = {savings:'Available savings', bizOverhead:'Monthly business costs', projectedMonthly:'Expected monthly receipts', taxRate:'Tax reserve (%)', utilization:'Billable time (%)'};
  const base = 'https://bobbynacario-design.github.io/enclave/?page=projects';
  const playbook = ['pricingServices','clients','trainingResources','risks','mindsetPillars','aiWorkflows'];
  const text = x => typeof x === 'string' ? x.trim() : '';
  const list = x => Array.isArray(x) ? x : [];
  const copy = x => JSON.parse(JSON.stringify(x));
  const isDay = x => /^\d{4}-\d{2}-\d{2}$/.test(text(x)) && Number.isFinite(Date.parse(x));
  const project = id => /^[a-zA-Z0-9_-]{1,128}$/.test(text(id)) ? id.trim() : '';
  const projectURL = id => base + (project(id) ? '&projectId=' + encodeURIComponent(project(id)) : '');
  const won = p => p.stage === 'won' || p.stage === 'retainer';

  // A missing or partial document reads as an empty plan, so prospects, runway
  // and reviews keep working without one.
  function cleanPlan(raw) {
    const p = raw && typeof raw === 'object' ? raw : {};
    const items = x => list(x).filter(t => t && text(t.id) && text(t.text));
    const steps = x => list(x).filter(t => t && text(t.id)).map(t => ({...t,tasks:items(t.tasks)}));
    const plan = {...p,
      phases:steps(p.phases).map(t => ({...t,gate:{...t.gate,criteria:items(t.gate?.criteria)}})),
      track:{...p.track,phases:steps(p.track?.phases)},
      milestones:items(p.milestones)};
    for (const key of playbook) plan[key] = list(p[key]);
    return plan;
  }
  // Skipped items stay in the plan, so they can be restored, and count nowhere.
  const live = items => items.filter(t => !t.skipped);
  const tasks = plan => plan.phases.flatMap(p => p.tasks);
  const gates = plan => plan.phases.flatMap(p => p.gate.criteria);
  const none = {id:'',label:'',title:'',timeframe:'',context:'',tasks:[],gate:{label:'',criteria:[]}};
  const phase = (plan,id) => plan.phases.find(p => p.id === id);
  const current = (plan,s) => phase(plan,s.currentPhaseId) || plan.phases[0] || none;
  const cleared = (plan,s,id) => !!phase(plan,id) && live(phase(plan,id).gate.criteria).every(g => !!s.gateCompleted[g.id]);

  // The second track can be ticked only once the gate the plan names is cleared.
  const trackLocked = (plan,s) => !!phase(plan,plan.track.opensAfter) && !cleared(plan,s,plan.track.opensAfter);

  // Where an item sits: a phase or track phase id, 'gate:<phase>' or 'milestones'.
  function items(plan, where) {
    if (where === 'milestones') return plan.milestones;
    if (/^gate:/.test(where)) return phase(plan,where.slice(5))?.gate.criteria;
    return (phase(plan,where) || plan.track.phases.find(p => p.id === where))?.tasks;
  }
  const whereIs = (plan, item) => [...plan.phases.flatMap(p => [p.id,'gate:'+p.id]),...plan.track.phases.map(p => p.id)]
    .find(where => items(plan,where).includes(item)) || '';
  const kind = (plan, where) => phase(plan,where) ? 'action' : plan.track.phases.some(p => p.id === where) ? 'step' : 'check';
  function saveItem(plan, where, id, data) {
    const next = copy(plan), rows = items(next,where), words = text(data.text).slice(0,500);
    if (!rows) throw Error('That part of the plan has gone. Reload Practice.');
    if (!words) throw Error('Write the action first.');
    if (text(data.due) && !isDay(data.due)) throw Error('Check the due date.');
    let item = rows.find(t => t.id === id);
    if (id && !item) throw Error('That action has gone. Reload Practice.');
    if (!item) rows.push(item = {id:data.newId,added:true});
    item.text = words;
    const type = kind(next,where);
    if (type === 'action') item.priority = data.priority === 'Must' ? 'Must' : 'Should';
    if (type !== 'check') { if (text(data.due)) item.due = text(data.due); else delete item.due; }
    if (type === 'action' && typeof data.steps === 'string') {
      const steps = splitSteps(data.steps,smallSteps(item),data.newId);
      if (steps.length) item.steps = steps; else delete item.steps;
    }
    return next;
  }
  // One small step a line. A line that is unchanged, or reworded in place, stays
  // the same step, so what he has done of it still counts.
  function splitSteps(lines, old, newId) {
    const rows = lines.split('\n').map(text).filter(Boolean).slice(0,20).map(v=>v.slice(0,400));
    const kept = rows.map(v=>old.find(o=>o.text===v));
    return rows.map((v,i)=>kept[i] || (old[i] && !kept.includes(old[i]) ? {...old[i],text:v} : {id:newId+'-'+(i+1),text:v}));
  }
  function skipItem(plan, where, id, skipped) {
    const next = copy(plan), item = items(next,where)?.find(t => t.id === id);
    if (!item) throw Error('That action has gone. Reload Practice.');
    if (skipped) item.skipped = true; else delete item.skipped;
    return next;
  }
  // Only what was added in Daybook can be deleted; the rest is skipped.
  function removeItem(plan, where, id) {
    const next = copy(plan), rows = items(next,where), at = rows ? rows.findIndex(t => t.id === id && t.added) : -1;
    if (at < 0) throw Error('That action has gone. Reload Practice.');
    rows.splice(at,1);
    return next;
  }
  function savePhase(plan, id, data) {
    const next = copy(plan), p = phase(next,id);
    if (!p) throw Error('That phase has gone. Reload Practice.');
    if (!text(data.title)) throw Error('Give the phase a name.');
    p.title = text(data.title).slice(0,120);
    p.timeframe = text(data.timeframe).slice(0,120);
    p.context = text(data.context).slice(0,2000);
    p.gate.label = text(data.gate).slice(0,160) || 'Gate '+p.id;
    // What Scout's weekly search looks for in this phase (ScoutCore.practiceFocus).
    if ('scout' in data) { if (text(data.scout)) p.scout = text(data.scout).slice(0,600); else delete p.scout; }
    return next;
  }

  function empty() {
    return {completed:{},gateCompleted:{},achieved:{},milestoneDate:{},currentPhaseId:'A',
      financial:null,prospects:[],reviews:{},projectId:'',started:false};
  }
  function finance(f) {
    const value = (v, min=0, max=1e12) => {
      const n = Number(v);
      if (!Number.isFinite(n) || n<min || n>max || v === '' || v == null) throw Error('Check the amounts, tax reserve and billable time.');
      return n;
    };
    const result = {monthly:{}};
    for (const k of Object.keys(monthly)) result.monthly[k] = value(f.monthly?.[k] ?? 0);
    for (const k of ['savings','projectedMonthly','bizOverhead']) result[k] = value(f[k] ?? 0);
    result.taxRate = value(f.taxRate ?? 25,0,99.99);
    result.utilization = value(f.utilization ?? 70,0.01,100);
    return result;
  }
  function totals(f) {
    if (!f) return null;
    const burn = Object.values(f.monthly).reduce((a,b) => a+b,0) + f.bizOverhead;
    return {burn, months:burn ? f.savings/burn : null,
      net:f.projectedMonthly*(1-f.taxRate/100)-burn, target:burn/(1-f.taxRate/100)/(f.utilization/100)};
  }
  function summary(plan, s, today, now=Date.now()) {
    const at = current(plan,s);
    const count = rows => live(rows).filter(t => s.completed[t.id]).length;
    const open = live(at.tasks).filter(t => !s.completed[t.id]);
    const soon = new Date(Date.parse(today+'T00:00:00Z')+7*86400000).toISOString().slice(0,10);
    const byDue = (a,b) => a.due < b.due ? -1 : a.due > b.due ? 1 : 0;
    // Overdue comes first, from any phase that can be ticked. Then, in the
    // current phase, a date within the week, then the first Must.
    const late = live(tasks(plan).concat(trackLocked(plan,s) ? [] : plan.track.phases.flatMap(p => p.tasks)))
      .filter(t => t.due && t.due <= today && !s.completed[t.id]).sort(byDue);
    const own = open.filter(t => t.due && t.due <= soon).sort(byDue)[0] || open.find(t => t.priority === 'Must') || open[0] ||
      live(at.gate.criteria).find(g => !s.gateCompleted[g.id]);
    const next = late[0] || own;
    const due = s.prospects.filter(p => !won(p) && p.followUp && p.followUp <= today);
    const stale = s.prospects.filter(p => ['meeting','proposal'].includes(p.stage) &&
      p.lastUpdated > 0 && now - p.lastUpdated >= 14*86400000 && !due.includes(p));
    const money = totals(s.financial);
    const alerts = [];
    if (late.length) alerts.push(late.length+' action'+(late.length===1?'':'s')+' due');
    if (due.length) alerts.push(due.length+' follow-up'+(due.length===1?'':'s')+' due');
    if (stale.length) alerts.push(stale.length+' meeting or proposal'+(stale.length===1?'':'s')+' unchanged for 14+ days');
    if (money && money.months !== null && money.months < 6) alerts.push('Runway below six months');
    return {current:at, next, where:next ? whereIs(plan,next) : '', late, due, stale, alerts, money, done:count(tasks(plan)), total:live(tasks(plan)).length,
      phaseDone:count(at.tasks), phaseTotal:live(at.tasks).length,
      // Low runway is a standing figure, not something due today.
      urgent:late.length+due.length+stale.length>0,
      following:own ? null : plan.phases[plan.phases.indexOf(at)+1] || null,
      milestone:live(plan.milestones).find(m=>!s.achieved[m.id])};
  }
  // ── The daily step (About you) ──
  // One ten-minute piece a day: the next small step of an unticked action, a
  // drill from the playbook, or one of its AI prompts. The words are part of the
  // private plan: task.steps, and daily on a habit or a prompt. What he did is
  // part of his progress, as did:[{day,kind,id,text}].
  const kinds = {step:'Practice',drill:'Drill',prompt:'AI to try'};
  const rhythm = ['step','step','drill','step','prompt','step','drill']; // Sunday first
  const smallSteps = t => list(t.steps).filter(x => x && text(x.id) && text(x.text));
  const shift = (day,n) => new Date(Date.parse(day+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
  const lastDone = (s,id) => list(s.did).reduce((d,r) => r.id===id && r.day>d ? r.day : d,'');
  const stepsDone = (s,t) => smallSteps(t).filter(x => lastDone(s,x.id)).length;

  // One entry per action, because its steps follow on from each other. Earlier
  // phases come first: their checks are what the later work rests on. A step
  // can wait for another action (after) to be ticked, such as advice to get
  // before contacting anyone. An action without small steps is offered whole.
  function nextSteps(plan, s, today) {
    const soon = shift(today,7), dated = t => t.due && t.due<=soon ? t.due : '9999';
    const reached = plan.phases.slice(0,plan.phases.indexOf(current(plan,s))+1);
    const open = live(tasks(plan)).filter(t => !s.completed[t.id]);
    return reached.flatMap((p,at) => p.tasks.filter(t => open.includes(t)).map(t => ({t,p,at})))
      .sort((a,b) => dated(a.t)<dated(b.t) ? -1 : dated(a.t)>dated(b.t) ? 1 : a.at-b.at || (b.t.priority==='Must')-(a.t.priority==='Must'))
      .flatMap(({t,p}) => {
        const all = smallSteps(t);
        const next = all.length ? all.find(x => !lastDone(s,x.id)) : lastDone(s,t.id)>shift(today,-7) ? null : t;
        if (!next || open.some(o => o.id===next.after)) return [];
        return [{kind:'step',id:next.id,text:next.text,phase:p.id,action:all.length?t.text:'',at:all.indexOf(next)+1,of:all.length}];
      });
  }
  // The least recently done first; among the new ones, one from each group in turn.
  const inTurn = (s, groups) => groups.flatMap((g,i) => g.map((x,n) => ({x,i,n,last:lastDone(s,x.id)})))
    .sort((a,b) => a.last<b.last ? -1 : a.last>b.last ? 1 : a.n-b.n || a.i-b.i).map(r => r.x);
  const words = d => !!d && !!text(d.id) && !!text(d.text);
  function pools(plan, s, today) {
    return {step:nextSteps(plan,s,today),
      drill:inTurn(s,plan.mindsetPillars.map(p => list(p.daily).filter(words).map(d => ({kind:'drill',id:d.id,text:d.text,from:p.title})))),
      prompt:inTurn(s,plan.aiWorkflows.map(w => list(w.usecases).filter(u => words(u.daily))
        .map(u => ({kind:'prompt',id:u.daily.id,text:text(u.daily.title) || u.label,from:w.title,prompt:u.daily.text}))))};
  }
  // view: {kind,id,rest}, what he chose on this device today. rest holds the
  // day each one was passed over; it stays away for a week.
  const resting = (view, id, today) => (view.rest?.[id] || '')>shift(today,-7);
  function daily(plan, s, today, view={}) {
    const all = pools(plan,s,today), has = Object.keys(kinds).filter(k => all[k].length);
    const planned = rhythm[new Date(today+'T00:00:00Z').getUTCDay()];
    const kind = [view.kind,planned,...has].find(k => has.includes(k)) || '';
    const pool = kind ? all[kind].filter(x => lastDone(s,x.id)!==today) : [];
    return {kind, kinds:has, pool,
      item:pool.find(x => x.id===view.id) || pool.find(x => !resting(view,x.id,today)) || pool[0] || null,
      today:list(s.did).filter(r => r.day===today)};
  }
  function another(plan, s, today, view={}) {
    const now = daily(plan,s,today,view);
    if (!now.item) return view;
    const rest = {...view.rest,[now.item.id]:today};
    const others = now.pool.filter(x => x!==now.item);
    let next = others.find(x => !resting({rest},x.id,today));
    if (!next) {
      // Every one has been passed over: go round again from the first.
      for (const x of now.pool) delete rest[x.id];
      next = others[0] || now.item;
    }
    return {...view,kind:now.kind,id:next.id,rest};
  }
  const doStep = (s, item, day) => { s.did = [...list(s.did),{day,kind:item.kind,id:item.id,text:item.text.slice(0,400)}]; };
  const undoStep = (s, id, day) => { s.did = list(s.did).filter(r => r.id!==id || r.day!==day); };
  // The action whose small steps are all done but which is not ticked yet.
  const readyToTick = (plan, s, id) => live(tasks(plan)).find(t => !s.completed[t.id] && smallSteps(t).some(x => x.id===id) && stepsDone(s,t)===smallSteps(t).length);
  function didCount(s, today) {
    const monday = shift(today,-((new Date(today+'T00:00:00Z').getUTCDay()+6)%7)), rows = list(s.did).filter(r => r.day<=today);
    return {year:rows.filter(r => r.day.slice(0,4)===today.slice(0,4)).length, week:rows.filter(r => r.day>=monday).length};
  }
  root.PracticeCore = {kinds,smallSteps,stepsDone,daily,another,doStep,undoStep,readyToTick,didCount,stages,empty,cleanPlan,live,phase,current,cleared,trackLocked,items,kind,saveItem,skipItem,removeItem,savePhase,
    won,project,projectURL,monthly,inputs,finance,totals,summary};
})(globalThis);
