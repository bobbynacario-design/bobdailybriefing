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
  const playbook = ['pricingServices','clients','trainingResources','risks','mindsetPillars','aiWorkflows','decisionQuestions','reflectionQuestions'];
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
    return next;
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
  // Praxis wrote unscoped localStorage keys. Only read them on an explicit preview.
  const keys = ['completed','gateCompleted','achieved','milestoneDate','prospects','financial','savedReviews','currentPhaseId','lastPhasePerMode'];
  function local(storage) {
    const out = {};
    for (const key of keys) {
      const v = storage.getItem(key);
      if (v !== null) out[key] = JSON.parse(v);
    }
    return out;
  }
  function migrate(plan, source, existing) {
    const s = copy(existing);
    const entries = [];
    function take(rows, key) {
      for (const {id} of rows) {
        if (source[key]?.[id] !== true || Object.hasOwn(s[key],id)) continue;
        s[key][id] = true;
        if (key === 'achieved') s.milestoneDate[id] = text(source.milestoneDate?.[id]);
        entries.push(id);
      }
    }
    take(tasks(plan).concat(plan.track.phases.flatMap(p => p.tasks)),'completed');
    take(gates(plan),'gateCompleted');
    take(plan.milestones,'achieved');
    // Praxis could save the phase last looked at as the current one, so a
    // phase counts as reached only when something in it is ticked.
    const reached = p => p.tasks.some(t => s.completed[t.id]) || p.gate.criteria.some(g => s.gateCompleted[g.id]);
    const saved = phase(plan,source.currentPhaseId) || phase(plan,source.lastPhasePerMode?.solo);
    const start = saved && reached(saved) ? saved : plan.phases.filter(reached).pop();
    if (!existing.started && start && start.id !== s.currentPhaseId) {
      s.currentPhaseId = start.id;
      entries.push(start.label);
    }
    if (!s.financial && source.financial?.monthly) {
      s.financial = finance(source.financial);
      entries.push('Runway figures');
    }
    const people = Array.isArray(source.prospects) ? source.prospects : source.prospects?.solo;
    if (Array.isArray(people)) for (const p of people) {
      const id = 'praxis-'+String(p?.id);
      if (!text(p?.name) || !p.id || s.prospects.some(t => t.id === id)) continue;
      const stage = stages.find(t => t.id === p.stage)?.id || 'prospect';
      s.prospects.push({id,stage,name:text(p.name),company:text(p.company),note:text(p.note),
        lastUpdated:Number.isFinite(p.lastUpdated) ? p.lastUpdated : 0,followUp:'',projectId:''});
      entries.push('Prospect · '+text(p.name));
    }
    for (const [n,review] of Object.entries(source.savedReviews || {})) {
      if (!/^\d+$/.test(n) || !review?.answers || s.reviews['Praxis '+n]) continue;
      const answers = Object.fromEntries(Object.entries(review.answers).filter(([k,v]) => /^[dr]\d+$/.test(k) && text(v)));
      if (Object.keys(answers).length) {
        s.reviews['Praxis '+n] = {date:text(review.date),answers};
        entries.push('Review '+n);
      }
    }
    if (!s.projectId && project(source.projectId)) {
      s.projectId = project(source.projectId);
      entries.push('Enclave link');
    }
    if (!entries.length) throw Error('No new solo records found. Try a saved Praxis export or open Daybook in the browser where you used Praxis.');
    if (JSON.stringify(s).length > 240000) throw Error('This import is too large. Your existing records are unchanged.');
    s.started = true;
    return {state:s, entries};
  }
  root.PracticeCore = {stages,empty,cleanPlan,live,phase,current,cleared,trackLocked,items,kind,saveItem,skipItem,removeItem,savePhase,
    won,project,projectURL,monthly,inputs,finance,totals,summary,local,migrate};
})(globalThis);
