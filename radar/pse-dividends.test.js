import test from 'node:test';
import assert from 'node:assert/strict';
import {parseDeclaration,toRows,mergeList,dividendYear,labelPayouts,payoutShare,refreshHistory} from './pse-dividends.js';

// The filing layout PSE Edge serves (form 6-1), cut to the parts read.
const page=({type='Regular',amount='Php0.2762',rec='Nov 10, 2026',pay='Nov 20, 2026',common=true,source=''}={})=>
  '<table><tr><th>Title of Each Class</th><th>Number of Shares</th></tr><tr><td>Common Shares</td><td>6,356,067,034</td></tr></table><p>11. Indicate the item numbers reported herein</p>'+
  '<li><input type="radio" name="T13" value="COMMON" data-type="RADIO" '+(common ? 'checked="checked" ' : '')+'/><span>Common</span></li><li><input type="radio" name="T14" value="PREFERRED" '+(common ? '' : 'checked="checked" ')+'/></li>'+
  '<table><tr> <th>Type (Regular or Special)</th> <td><span>'+type+'</span></td> </tr> <tr> <th>Amount of Cash Dividend Per Share</th> <td><span>'+amount+'</span></td> </tr>'+
  '<tr> <th>Record Date</th> <td><span>'+rec+'</span></td> </tr> <tr> <th>Payment Date</th> <td><span>'+pay+'</span></td> </tr></table>'+source;
const REIT='<tr> <th>Cut-off Date</th> <td><span>Sep 30, 2026</span></td> </tr> <tr> <th>Distributable Income</th> <td><span>1,928,732,793</span></td> </tr>';
const row=(c,ex,a,k='regular',extra={})=>({c,n:c+ex+k,t:ex,ex,rec:ex,pay:ex,a,k,...extra});

test('a declaration gives its type, pesos a share and a REIT its income and shares',()=>{
  assert.deepEqual(parseDeclaration(page({source:REIT})),{common:true,k:'regular',a:0.2762,rec:'2026-11-10',pay:'2026-11-20',cut:'2026-09-30',inc:1928732793,sh:6356067034});
  const special=parseDeclaration(page({type:'Special',amount:'Php 0.40'}));
  assert.equal(special.k,'special');assert.equal(special.a,0.4);assert.equal(special.inc,null);assert.equal(special.sh,null,'shares are only kept beside an income');
  assert.equal(parseDeclaration(page({common:false})).common,false);
  assert.equal(parseDeclaration(page({type:'Regular and Special'})).k,'mixed');assert.equal(parseDeclaration(page({type:'Cash'})).k,'unspecified');
});
test('an amendment replaces its own original, not the other dividend of the day',()=>{
  // GT Capital, March 2025: a regular and a special, both amended a minute apart.
  const filing=(at,n,k,a,amended)=>({filing:{cmpyId:'633',at,circular:n,template:(amended ? '[Amend-1]' : '')+'Declaration of Cash Dividends'},d:{common:true,k,a,rec:'2025-04-02',pay:'2025-04-16'}});
  const rows=toRows([filing('2025-03-21T11:10','C4','special',2,true),filing('2025-03-18T14:53','C1','special',2),filing('2025-03-18T14:54','C2','regular',3),filing('2025-03-21T11:09','C3','regular',3,true)]);
  assert.deepEqual(rows.map(r=>r.n),['C3','C4']);assert.equal(rows[0].ex,'2025-04-01');
  // Relabelled from regular to special (Century Pacific, June 2026).
  assert.deepEqual(toRows([filing('2026-06-30T12:02','A','regular',0.3),filing('2026-07-01T09:00','B','special',0.3,true)]).map(r=>r.n+r.k),['Bspecial']);
  assert.deepEqual(toRows([{...filing('2026-06-30T12:02','P','regular',1),d:{common:false,k:'regular',a:1,rec:'2026-07-01'}}]),[]);
});
test('the PSE list corrects dates and drops what was withdrawn, and older rows stay',()=>{
  const history={from:'2024-12-24',rows:[row('1','2025-03-03',1),row('1','2026-08-24',1.1),row('1','2026-09-09',9)]};
  const list=[{cmpyId:'1',security:'COMMON',type:'Cash',circular:'12026-08-24regular',exDate:'2026-08-25',recordDate:'2026-08-26',payDate:'2026-09-10',amount:1.1,edgeNo:'x'},
    {cmpyId:'1',security:'COMMON',type:'Cash',circular:'NEW',exDate:'2026-11-25',recordDate:'2026-11-26',payDate:null,amount:1.2,edgeNo:'abc'},
    {cmpyId:'1',security:'PREF',type:'Cash',circular:'P',exDate:'2026-11-25',amount:12},{cmpyId:'1',security:'COMMON',type:'Stock',circular:'S',exDate:'2026-11-25',amount:null}];
  const rows=mergeList(history,list,'2026-12-23').rows;
  assert.deepEqual(rows.map(r=>[r.ex,r.k]),[['2025-03-03','regular'],['2026-08-25','regular'],['2026-11-25',null]]);
  assert.equal(rows[2].e,'abc');assert.equal(mergeList(history,null,'2026-12-23'),history,'no list today: nothing changes');
});
test('this year against last: a direction only when the regular payments match',()=>{
  const at=(rows,from='2024-12-24')=>dividendYear({from,rows},'1','2026-12-22',-10);
  const ltg=at([row('1','2025-04-01',0.15),row('1','2025-04-01',1.1,'special'),row('1','2026-04-01',0.15),row('1','2026-04-01',1.15,'special'),row('2','2026-04-01',9)]);
  assert.deepEqual(ltg,{now:1.3,count:2,ret12m:-10,before:1.25,beforeCount:2,change:4,special:1.15,specialBefore:1.1});
  // Specials that went are a real cut (DMC, SM); regular payments that moved are not.
  assert.equal(at([row('1','2025-05-01',0.35),row('1','2025-05-01',0.73,'special'),row('1','2026-05-04',0.3)]).change,-72.22);
  const drift=at([row('1','2025-03-01',1),row('1','2025-09-01',1),row('1','2026-02-20',1),row('1','2026-08-20',1),row('1','2026-12-20',1)]);
  assert.equal(drift.change,undefined);assert.equal(drift.before,2);assert.equal(drift.beforeCount,2);
  const gone=at([row('1','2025-04-01',3.25)]);assert.equal(gone.now,0);assert.equal(gone.change,-100);
  // An early payout with none early the year before may have been declared before the history starts.
  assert.equal(at([row('1','2025-07-01',4.6),row('1','2026-01-02',4.6),row('1','2026-07-01',5)]).before,undefined);
  assert.equal(at([row('1','2025-07-01',4.6),row('1','2026-01-02',4.6),row('1','2026-07-01',5)],'2024-01-01').before,4.6);
  // An unread type or amount is not guessed.
  const unread=at([row('1','2025-07-01',1),row('1','2026-07-01',1,null)]);assert.equal(unread.change,0);assert.equal(unread.special,undefined);
  assert.equal(at([row('1','2025-07-01',1),row('1','2026-07-01',null)]).before,undefined);
  assert.equal(at([row('2','2026-07-01',1)]),null);assert.equal(dividendYear(null,'1','2026-12-22'),null);
});
test('the payout list takes its type from the filing',()=>{
  const history={rows:[row('1','2026-04-01',0.15),row('1','2026-04-01',0.4,'special')]},p=(amount,kind)=>({exDate:'2026-04-01',amount,kind});
  assert.deepEqual(labelPayouts(history,'1',[p(0.4,'unspecified'),p(0.15,'unspecified'),p(9,'unspecified'),p(0.4,'mixed')]).map(x=>x.kind),['special','regular','unspecified','mixed']);
  assert.deepEqual(labelPayouts(history,'1',undefined),[]);
});
test('a REIT payout is dated, compared with the quarter before and withheld when odd or old',()=>{
  const reit=(cut,ex,a,inc,sh)=>row('685',ex,a,'regular',{cut,inc,sh});
  const q2=reit('2026-06-30','2026-08-13',0.263,1241457286,4718849053),q3=reit('2026-09-30','2026-11-09',0.2762,1928732793,6356067034);
  assert.deepEqual(payoutShare({rows:[q2,q3]},'685','2026-12-22'),{pct:91,cut:'2026-09-30',perShare:0.3034,before:100});
  assert.equal(payoutShare({rows:[q3]},'685','2026-12-22').before,null);
  assert.equal(payoutShare({rows:[q3]},'685','2027-06-30'),null,'too old to show');
  assert.equal(payoutShare({rows:[{...q3,sh:1e9}]},'685','2026-12-22'),null,'14% is a misread, not a payout');
  assert.equal(payoutShare({rows:[row('685','2026-11-09',1)]},'685','2026-12-22'),null);
});
test('new declarations are read once, and a failure is left for the next run',async()=>{
  const stored={from:'2024-12-24',rows:[row('1','2025-03-03',1)]},item=(n,edgeNo)=>({cmpyId:'1',security:'COMMON',type:'Cash',circular:n,exDate:'2026-11-09',recordDate:'2026-11-10',payDate:'2026-11-20',amount:0.2762,edgeNo});
  const first=await refreshHistory(stored,[item('A','good'),item('B','bad')],'2026-12-23',{read:async e=>{if(e==='bad')throw new Error('no');return page({source:REIT});}});
  assert.equal(first.read,1);assert.equal(first.failed,1);
  const [a,b]=first.history.rows.slice(1);assert.equal(a.k,'regular');assert.equal(a.sh,6356067034);assert.equal('e' in a,false);assert.equal(b.k,null);assert.equal(b.e,'bad');
  const seen=[];await refreshHistory(first.history,[item('A','good'),item('B','bad')],'2026-12-24',{read:async e=>{seen.push(e);return page();}});assert.deepEqual(seen,['bad']);
  const seeded=await refreshHistory(null,null,'2026-12-23');assert.ok(seeded.history.rows.length>400,'the seed file starts it off');
});
