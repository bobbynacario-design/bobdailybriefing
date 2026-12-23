// radar/pse-dividends.js
//
// What each PSE company's cash dividend was a year ago, how much of it was
// special, and what share of its distributable income a REIT paid out.
//
// PSE Edge's dividend list keeps about 12 months, so last year's payouts are
// not on it. The declarations themselves are: each filing states its type
// (Regular or Special), the amount and, for a REIT, the distributable income
// and shares behind it. They are kept in briefings-bob/pse-dividends, for every
// listed company (so nothing here says what anyone follows):
//   {from, updatedAt, rows: [{c, n, t, ex, rec, pay, a, k, cut, inc, sh}]}
//     c company id   n circular number   t announced   ex/rec/pay dates
//     a pesos a common share   k regular | special | mixed | unspecified
//     cut, inc, sh  period end, distributable income, common shares (REITs)
// First built 23 Dec 2026 as pse-dividend-history.json with
//   node radar/pse-dividends.js --seed <cache folder>
// PSE's search reaches back two years, so declarations before 24 Dec 2024
// cannot be recovered. The daily job starts from that file, then adds to the
// stored doc. The functions down to "fetching" are pure (pse-dividends.test.js).
import {readFileSync,writeFileSync,existsSync,mkdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname,join} from 'node:path';
import {edgeDay,pesoAmount,parseFilings} from './pse-events.js';

const EDGE='https://edge.pse.com.ph',HEADERS={'User-Agent':'Mozilla/5.0'};
const SEED=join(dirname(fileURLToPath(import.meta.url)),'pse-dividend-history.json');
const KEEP_DAYS=800;

const text=html=>String(html || '').replace(/<[^>]*>/g,' ').replace(/&amp;/g,'&').replace(/&nbsp;/g,' ').replace(/\s+/g,' ').trim();
const addDays=(iso,n)=>new Date(Date.parse(iso+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
const round=(v,p=2)=>Math.round(v*10**p)/10**p;
const plain=s=>{const m=/^(?:php|₱|p)?\s*([\d,]+(?:\.\d+)?)$/i.exec(String(s || '').trim());return m ? Number(m[1].replace(/,/g,'')) : null;};

// One "Declaration of Cash Dividends" filing (form 6-1).
function parseDeclaration(html){
  const cell=label=>{const m=new RegExp('<th[^>]*>\\s*'+label+'\\s*</th>\\s*<td[^>]*>([\\s\\S]*?)</td>','i').exec(html);return m ? text(m[1]) : '';};
  const type=cell('Type \\(Regular or Special\\)'),special=/special/i.test(type),regular=/regular/i.test(type);
  const shares=/Common(?:\s+Shares?|\s+Stock)?(?:\s*\([^)]*\))?\s+([\d,]{7,})/i.exec(text((/Title of Each Class([\s\S]*?)Indicate the item numbers/i.exec(html) || [])[1]));
  const income=plain(cell('Distributable Income'));
  return {
    common:/value="COMMON"[^>]*checked|checked[^>]*value="COMMON"/i.test(html),
    k:special && regular ? 'mixed' : special ? 'special' : regular ? 'regular' : 'unspecified',
    a:pesoAmount(cell('Amount of Cash Dividend Per Share')),
    rec:edgeDay(cell('Record Date')),pay:edgeDay(cell('Payment Date')),
    cut:income ? edgeDay(cell('Cut-off Date')) : null,inc:income || null,sh:income && shares ? plain(shares[1]) : null
  };
}

// The session before the record date is the ex-date, but for holidays; PSE's
// list gives the real one, and replaces this while the payout is on it.
function exFrom(record){
  if(!record)return null;
  let d=addDays(record,-1);
  while([0,6].includes(new Date(d+'T00:00:00Z').getUTCDay()))d=addDays(d,-1);
  return d;
}
const bare=s=>String(s || '').replace(/^\s*\[amend-\d+\]\s*/i,'').trim();
// Filings (parseFilings) with their parsed declarations -> history rows. An
// amendment replaces the company's latest earlier filing it matches.
function toRows(items){
  const rows=[];
  items.slice().sort((x,y)=>x.filing.at<y.filing.at ? -1 : 1).forEach(({filing:f,d})=>{
    if(!d.common || !d.rec)return;
    const row={c:f.cmpyId,n:f.circular,t:f.at.slice(0,10),ex:exFrom(d.rec),rec:d.rec,pay:d.pay,a:d.a,k:d.k};
    if(d.inc)Object.assign(row,{cut:d.cut,inc:d.inc,sh:d.sh});
    if(bare(f.template)!==String(f.template).trim()){
      // The same kind first: GT Capital amended a regular and a special for one
      // record date a minute apart, and the second must not remove the first.
      const near=rows.filter(r=>r.c===row.c && r.t>=addDays(row.t,-120)).reverse();
      const old=near.find(r=>r.k===row.k && r.rec===row.rec) || near.find(r=>r.k===row.k && r.a===row.a) || near.find(r=>r.rec===row.rec && r.a===row.a);
      if(old)rows.splice(rows.indexOf(old),1);
    }
    rows.push(row);
  });
  return rows;
}

// Today's PSE list over the stored rows. The list is the authority for the
// months it covers: it carries the real ex-date and drops what was withdrawn.
// A payout the job has not read yet has k null and keeps its document id (e).
function mergeList(history,list,today){
  const cash=(list || []).filter(d=>/common/i.test(d.security || '') && /cash/i.test(d.type || '') && d.exDate && d.circular && d.cmpyId);
  if(!cash.length)return history;
  const old=Object.fromEntries(history.rows.map(r=>[r.n,r])),listed={},covered=addDays(today,-330);
  cash.forEach(d=>{
    const was=old[d.circular];
    listed[d.circular]={...(was || {c:d.cmpyId,n:d.circular,t:null,k:null,e:d.edgeNo}),ex:d.exDate,rec:d.recordDate,pay:d.payDate,a:d.amount==null && was ? was.a : d.amount};
  });
  const keep=history.rows.filter(r=>!listed[r.n] && r.ex<=covered && r.ex>addDays(today,-KEEP_DAYS));
  return {...history,rows:keep.concat(Object.values(listed)).sort((x,y)=>x.ex===y.ex ? (x.n<y.n ? -1 : 1) : x.ex<y.ex ? -1 : 1)};
}

// The 12 months to asOf against the 12 before. A direction only when both have
// the same number of regular payments: their ex-dates drift, so five against
// three is a calendar effect, not a raise. A special that came or went, or a
// year with nothing at all, is a real change. No `before` when an early payout
// could have been declared before the history starts (AC, SMC in Dec 2026).
function dividendYear(history,cmpyId,asOf,ret12m){
  if(!history || !asOf)return null;
  const mid=addDays(asOf,-365),start=addDays(asOf,-730),mine=history.rows.filter(r=>r.c===cmpyId);
  const span=(from,to)=>mine.filter(r=>r.ex>from && r.ex<=to);
  const now=span(mid,asOf),before=span(start,mid);
  if(!now.length && !before.length)return null;
  const sum=(rows,k)=>round(rows.filter(r=>!k || r.k===k).reduce((t,r)=>t+(r.a || 0),0),4);
  const early=(rows,from)=>rows.some(r=>r.ex<=addDays(from,45));
  const unseen=start<addDays(history.from,45) && early(now,mid) && !early(before,start);
  const read=now.concat(before).every(r=>r.a!=null),typed=now.every(r=>r.k==='regular' || r.k==='special');
  const regular=rows=>rows.filter(r=>r.k!=='special').length,none=!now.length || !before.length;
  const same=none || regular(now)===regular(before),out={now:sum(now),count:now.length,ret12m:ret12m==null ? null : ret12m};
  if(read && !unseen)Object.assign(out,{before:sum(before),beforeCount:before.length});
  if(read && !unseen && same && out.before>0)out.change=round((out.now/out.before-1)*100);
  if(typed){
    out.special=sum(now,'special');
    if(out.before!=null && before.every(r=>r.k==='regular' || r.k==='special'))out.specialBefore=sum(before,'special');
  }
  return out;
}

// PSE's list does not say regular or special; the filing does.
function labelPayouts(history,cmpyId,payouts){
  return (payouts || []).map(p=>{
    const r=p.kind==='unspecified' && history.rows.find(x=>x.c===cmpyId && x.ex===p.exDate && x.a===p.amount && x.k);
    return r ? {...p,kind:r.k} : p;
  });
}

// What a REIT paid out of the distributable income its declaration states, for
// the latest period and the one before. Shares are those on the filing's cover.
function payoutShare(history,cmpyId,asOf){
  const rows=((history && history.rows) || []).filter(r=>r.c===cmpyId && r.inc && r.sh && r.a && r.cut && r.cut<=asOf).sort((x,y)=>x.cut<y.cut ? 1 : -1);
  const one=r=>{const pct=r && round(r.a*r.sh/r.inc*100,1);return pct>=50 && pct<=130 ? {pct,cut:r.cut} : null;};
  const latest=one(rows[0]);
  if(!latest || latest.cut<addDays(asOf,-200))return null;
  const prior=rows[1] && rows[1].cut>=addDays(latest.cut,-100) ? one(rows[1]) : null;
  return {...latest,perShare:round(rows[0].inc/rows[0].sh,4),before:prior ? prior.pct : null};
}

export {parseDeclaration,exFrom,toRows,mergeList,dividendYear,labelPayouts,payoutShare,text,addDays,round};

// ── fetching ──
async function get(path,options={}){
  let last;
  for(let i=0;i<3;i++){
    try {
      const res=await fetch(EDGE+path,{headers:HEADERS,...options,signal:AbortSignal.timeout(25000)});
      if(!res.ok)throw new Error('HTTP '+res.status);
      return await res.text();
    }catch(e){last=e;await new Promise(r=>setTimeout(r,1200*(i+1)));}
  }
  throw last;
}
async function fetchDeclaration(edgeNo){
  const file=/downloadHtml\.do\?file_id=(\d+)/.exec(await get('/openDiscViewer.do?edge_no='+edgeNo));
  if(!file)throw new Error('no document behind '+edgeNo);
  return get('/downloadHtml.do?file_id='+file[1]);
}
async function listDeclarations(from,to){
  const mdy=iso=>iso.slice(5,7)+'-'+iso.slice(8)+'-'+iso.slice(0,4),out=[];
  for(let p=1,pages=1;p<=pages;p++){
    const got=parseFilings(await get('/announcements/search.ax',{method:'POST',headers:{...HEADERS,'Content-Type':'application/x-www-form-urlencoded'},
      body:new URLSearchParams({tmplNm:'Declaration of Cash Dividends',keyword:'',companyId:'',fromDate:mdy(from),toDate:mdy(to),pageNo:String(p),sortType:'',dateSortType:'DESC',cmpySortType:'ASC'}).toString()}));
    pages=got.pages;out.push(...got.items);
  }
  return out;
}
async function pool(items,size,work){
  let next=0;
  await Promise.all(Array.from({length:size},async()=>{while(next<items.length){const i=next++;await work(items[i],i);}}));
}
// The stored history (the seed file the first time), today's PSE list over it,
// and up to `cap` unread declarations read. A filing that will not load stays
// unread and is tried again next run. `list` null: the history as it stands.
async function refreshHistory(stored,list,today,options={}){
  const base=stored && stored.rows && stored.rows.length ? stored : JSON.parse(readFileSync(SEED,'utf8'));
  const history=mergeList(base,list,today),read=options.read || fetchDeclaration;
  const unread=history.rows.filter(r=>r.k==null && r.e).slice(0,options.cap || 40);
  let failed=0;
  await pool(unread,3,async r=>{
    try {
      const d=parseDeclaration(await read(r.e));
      r.k=d.k;if(r.a==null)r.a=d.a;
      if(d.inc)Object.assign(r,{cut:d.cut,inc:d.inc,sh:d.sh});
      delete r.e;
    }catch{failed++;}
  });
  return {history:{...history,updatedAt:new Date().toISOString()},read:unread.length-failed,failed};
}
export {fetchDeclaration,listDeclarations,pool,refreshHistory,SEED};

// node radar/pse-dividends.js --seed <cache folder>: two years of filings, once.
if(process.argv[1]===fileURLToPath(import.meta.url) && process.argv[2]==='--seed'){
  const cache=process.argv[3],today=new Date().toISOString().slice(0,10),from=addDays(today,-729);
  mkdirSync(cache,{recursive:true});
  const filings=await listDeclarations(from,today),items=[];
  await pool(filings,4,async f=>{
    const path=join(cache,f.edgeNo+'.html');
    if(!existsSync(path))writeFileSync(path,await fetchDeclaration(f.edgeNo));
    items.push({filing:f,d:parseDeclaration(readFileSync(path,'utf8'))});
  });
  const rows=toRows(items).sort((x,y)=>x.ex===y.ex ? (x.n<y.n ? -1 : 1) : x.ex<y.ex ? -1 : 1);
  writeFileSync(SEED,'{"from":"'+from+'","rows":[\n'+rows.map(r=>JSON.stringify(r)).join(',\n')+'\n]}\n');
  console.log(filings.length+' declarations, '+rows.length+' common cash dividends kept');
}
