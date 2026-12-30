// Private practice planning only. Enclave IDs are navigation targets, never project records.
(function(root) {
  'use strict';
  const D = root.PracticeData;
  const tasks = D.phases.flatMap(p => p.tasks);
  const all = tasks.concat(D.expertWitnessPhases.flatMap(p => p.tasks));
  const gates = D.phases.flatMap(p => p.gate.criteria);
  const monthly = {rent:'Rent', food:'Food', transport:'Transport', utilities:'Utilities', insurance:'Insurance', other:'Other'};
  const inputs = {savings:'Available savings', bizOverhead:'Monthly business costs', projectedMonthly:'Expected monthly receipts', taxRate:'Tax reserve (%)', utilization:'Billable time (%)'};
  const base = 'https://bobbynacario-design.github.io/enclave/?page=projects';
  const text = x => typeof x === 'string' ? x.trim() : '';
  const project = id => /^[a-zA-Z0-9_-]{1,128}$/.test(text(id)) ? id.trim() : '';
  const projectURL = id => base + (project(id) ? '&projectId=' + encodeURIComponent(project(id)) : '');
  const phase = id => D.phases.find(p => p.id === id);
  const cleared = (s,id) => phase(id).gate.criteria.every(g => !!s.gateCompleted[g.id]);
  const won = p => p.stage === 'won' || p.stage === 'retainer';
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
  function summary(s, today, now=Date.now()) {
    const current = phase(s.currentPhaseId);
    const count = rows => rows.filter(t => s.completed[t.id]).length;
    const open = current.tasks.filter(t => !s.completed[t.id]);
    const next = open.find(t => t.priority === 'Must') || open[0] || current.gate.criteria.find(g => !s.gateCompleted[g.id]);
    const due = s.prospects.filter(p => !won(p) && p.followUp && p.followUp <= today);
    const stale = s.prospects.filter(p => ['meeting','proposal'].includes(p.stage) &&
      p.lastUpdated > 0 && now - p.lastUpdated >= 14*86400000 && !due.includes(p));
    const money = totals(s.financial);
    const alerts = [];
    if (due.length) alerts.push(due.length+' follow-up'+(due.length===1?'':'s')+' due');
    if (stale.length) alerts.push(stale.length+' meeting or proposal'+(stale.length===1?'':'s')+' unchanged for 14+ days');
    if (money && money.months !== null && money.months < 6) alerts.push('Runway below six months');
    return {current, next, due, stale, alerts, money, done:count(tasks), total:tasks.length,
      phaseDone:count(current.tasks), remaining:current.gate.criteria.filter(g=>!s.gateCompleted[g.id]).length,
      milestone:D.milestonesList.find(m=>!s.achieved[m.id])};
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
  function migrate(source, existing) {
    const s = JSON.parse(JSON.stringify(existing));
    const entries = [];
    function copy(list, key) {
      for (const {id} of list) {
        if (source[key]?.[id] !== true || Object.hasOwn(s[key],id)) continue;
        s[key][id] = true;
        if (key === 'achieved') s.milestoneDate[id] = text(source.milestoneDate?.[id]);
        entries.push(id);
      }
    }
    copy(all,'completed');
    copy(gates,'gateCompleted');
    copy(D.milestonesList,'achieved');
    const active = phase(source.currentPhaseId) || phase(source.lastPhasePerMode?.solo);
    if (!existing.started && active && active.id !== 'A') {
      s.currentPhaseId = active.id;
      entries.push(active.label);
    }
    if (!s.financial && source.financial?.monthly) {
      s.financial = finance(source.financial);
      entries.push('Runway figures');
    }
    const people = Array.isArray(source.prospects) ? source.prospects : source.prospects?.solo;
    if (Array.isArray(people)) for (const p of people) {
      const id = 'praxis-'+String(p?.id);
      if (!text(p?.name) || !p.id || s.prospects.some(t => t.id === id)) continue;
      const stage = D.pipelineStageDefs.find(t => t.id === p.stage)?.id || 'prospect';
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
  root.PracticeCore = {empty,phase,cleared,won,project,projectURL,monthly,inputs,finance,totals,summary,local,migrate};
})(globalThis);
