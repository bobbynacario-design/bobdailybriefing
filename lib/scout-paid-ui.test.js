import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const read=(p)=>readFileSync(new URL(p,import.meta.url),'utf8');
const core=read('./scout-core.js'),ui=read('./scout-ui.js'),html=read('../index.html').replace(/\r\n/g,'\n'),DAY='2026-12-22';
const job=(id,extra={})=>({id:'acme/'+id,title:'Job '+id,company:'Acme',group:'audit',url:'https://himalayas.app/companies/acme/jobs/'+id,pay:'US$85 an hour',hours:'',posted:'2026-12-01',closes:'2027-01-30',ai:false,notes:[],aside:'',firstSeen:'2026-12-01',...extra});
const paid=(items,extra={})=>({items,ok:true,failed:0,searches:13,startedOn:'2026-12-01',checkedAt:new Date().toISOString(),...extra});
function environment(data,extra={}){const elements={},listeners={};const el=(id)=>elements[id]||(elements[id]={value:'',innerHTML:'',textContent:'',hidden:false});
  const ctx={URL,Intl,Date,console,setTimeout,document:{getElementById:el,addEventListener(k,fn){(listeners[k]||=[]).push(fn);}},fbLoadScout:async()=>({feed:null,choices:{},...data}),...extra};ctx.window=ctx;
  vm.createContext(ctx);vm.runInContext(core,ctx);vm.runInContext(ui,ctx);ctx.ScoutCore.today=()=>DAY;el('scout-view').value='all';
  const click=async(selector,dataset)=>{for(const fn of listeners.click)await fn({target:{closest:(s)=>s.includes(selector)?{dataset}:null}});await new Promise((r)=>setTimeout(r,0));};
  return {ctx,el,click,out:()=>el('scout-results').innerHTML};
}

test('paid work shows its pay, tags and terms; one ruled out by its own ad is set aside with the reason',async()=>{
  const e=environment({paid:paid([job('one',{ai:true,hours:'10–20 hours a week',notes:['CPA or equivalent'],firstSeen:'2026-12-21'}),job('two',{pay:''}),job('us',{aside:'us'}),job('gone',{closes:'2026-12-21'}),job('today',{closes:DAY})])});
  await e.ctx.renderScout();const out=e.out(),fold=out.indexOf('1 set aside');
  assert.match(out,/remote contracts · 3</);
  assert.match(out,/US\$85 an hour/);assert.match(out,/Pay not stated/);assert.match(out,/Training AI/);
  assert.match(out,/Acme · 10–20 hours a week · closes 30 Jan · CPA or equivalent/);assert.match(out,/closes today/);
  assert.equal((out.match(/scout-new/g)||[]).length,1);
  assert.doesNotMatch(out,/Job gone/);
  assert.ok(fold>0 && out.indexOf('Job us')>fold && out.indexOf('Asks for someone in the US')>fold);
  assert.match(out,/href="https:\/\/himalayas\.app"/);
});

test('ad text cannot add markup, and only https links are shown',async()=>{
  const e=environment({paid:paid([job('x',{title:'<img src=x onerror=alert(1)>',notes:['<b>hi</b>']}),job('bad',{url:'javascript:alert(1)'})])});
  await e.ctx.renderScout();
  assert.doesNotMatch(e.out(),/<img|<b>hi|javascript:/);assert.match(e.out(),/&lt;img src=x/);
});

test('eight show until Show all; the Paid work lane shows only paid work',async()=>{
  const e=environment({paid:paid(Array.from({length:11},(_,i)=>job('j'+i)))});
  await e.ctx.renderScout();assert.match(e.out(),/Show all 11/);assert.doesNotMatch(e.out(),/Job j9/);
  await e.click('data-scout-expand',{scoutExpand:'paid'});assert.match(e.out(),/Job j9/);
  e.el('scout-lane').value='people';e.ctx.paintScout();assert.doesNotMatch(e.out(),/Job j1/);
  e.el('scout-lane').value='paid';e.ctx.paintScout();assert.match(e.out(),/Job j1/);
});

test('a failed or old check is said, not hidden, and no list yet shows nothing',async()=>{
  const down=environment({paid:paid([job('a')],{ok:false})});await down.ctx.renderScout();assert.match(down.out(),/last check failed/);
  const old=environment({paid:paid([job('a')],{checkedAt:'2026-01-01T00:00:00Z'})});await old.ctx.renderScout();assert.match(old.out(),/last check failed/);
  const partly=environment({paid:paid([job('a')],{failed:12})});await partly.ctx.renderScout();assert.match(partly.out(),/12 of 13 searches failed at the last check, so newer roles may be missing/);assert.doesNotMatch(partly.out(),/last check failed/);
  const fine=environment({paid:paid([job('a')])});await fine.ctx.renderScout();assert.doesNotMatch(fine.out(),/failed/);
  const none=environment({paid:null});await none.ctx.renderScout();assert.doesNotMatch(none.out(),/Paid work/);
  none.el('scout-lane').value='paid';none.ctx.paintScout();assert.match(none.out(),/next 05:40 check/);
});

test('Not for me moves a job to Hidden; Applied keeps it under Saved after its ad closes',async()=>{
  let saved={};
  const e=environment({paid:paid([job('a'),job('b')])},{fbPaidChoice:async(v,action,value,day)=>{const row={...saved[v.id],item:v,[action]:value};if(action==='applied')row.appliedOn=value?day:'';saved={...saved,[v.id]:row};return saved;}});
  await e.ctx.renderScout();
  await e.click('data-paid-action',{paidId:'acme/a',paidAction:'hidden'});assert.doesNotMatch(e.out(),/Job a/);assert.match(e.out(),/Job b/);
  await e.click('data-paid-action',{paidId:'acme/b',paidAction:'applied'});assert.match(e.out(),/Applied 22 Dec ✓/);
  e.el('scout-view').value='hidden';e.ctx.paintScout();assert.match(e.out(),/Job a[\s\S]*Put back/);assert.doesNotMatch(e.out(),/Job b/);
  await e.click('data-paid-action',{paidId:'acme/a',paidAction:'hidden'});assert.doesNotMatch(e.out(),/Job a/);
  const later=environment({paid:paid([]),paidChoices:saved});await later.ctx.renderScout();
  later.el('scout-view').value='saved';later.ctx.paintScout();assert.match(later.out(),/Job b[\s\S]*ad closed/);
});

test('a choice is saved to his own record, created on first use, and cleared when undone',async()=>{
  const start=html.indexOf('window.fbPaidChoice = async function('),code=html.slice(start,html.indexOf('\n};',start)+3);assert.ok(start>0);
  let stored=null,creates=0;
  const ctx={Date,Object,String,Error,db:{},COLL:'c',getUid:()=>'owner',doc:(d,c,id)=>id,
    setDoc:async(ref,v)=>{creates++;assert.equal(ref,'scout-paid-choices-owner');stored={...v};},
    runTransaction:async(d,fn)=>{if(!stored)throw Object.assign(new Error('denied'),{code:'permission-denied'});return fn({get:async()=>({exists:()=>true,data:()=>stored}),set:(ref,v)=>{stored=JSON.parse(JSON.stringify(v));}});}};
  ctx.window=ctx;vm.createContext(ctx);vm.runInContext(code,ctx);const v=job('a');
  await ctx.fbPaidChoice(v,'applied',true,DAY);
  assert.deepEqual([creates,stored.uid,stored.items[v.id].applied,stored.items[v.id].appliedOn,stored.items[v.id].item.url],[1,'owner',true,DAY,v.url]);
  await ctx.fbPaidChoice(v,'applied',false,DAY);assert.equal(Object.keys(stored.items).length,0);
  await assert.rejects(()=>ctx.fbPaidChoice(v,'delete',true,DAY),/Invalid choice/);
  stored.items=Object.fromEntries(Array.from({length:205},(_,i)=>['h/'+i,{hidden:true,at:i}]).concat([['old/applied',{applied:true,at:0}]]));
  await ctx.fbPaidChoice(v,'hidden',true,DAY);
  assert.equal(Object.keys(stored.items).length,200);assert.ok(stored.items['old/applied'] && stored.items[v.id]);assert.equal(stored.items['h/0'],undefined);
});
