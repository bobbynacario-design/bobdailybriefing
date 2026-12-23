import test from 'node:test';
import assert from 'node:assert/strict';
import {parseCalendar,calendarRequest,addSessions,fetchPseCalendar,eidWindows} from './pse-calendar.js';
const rows=Array.from({length:10},(_,i)=>({content:'January '+(i+1)+', 2026',categories:'2026'}));
const table={data:rows,recordsTotal:10,recordsFiltered:10};
test('verified holiday table includes separately announced Eid days and skips closures',()=>{
  const c=parseCalendar(table,'NON-TRADING DAY (November 02, 2026)','2026-10-13');
  assert.deepEqual(c.years,['2026']);
  assert.equal(addSessions('2026-03-19',1,c),'2026-03-23');
  assert.equal(addSessions('2026-05-26',1,c),'2026-05-28');
  assert.equal(addSessions('2026-10-30',1,c),'2026-11-03');
  assert.equal(addSessions('2026-12-31',1,c),null);
  assert.equal(addSessions('2026-10-12',1,null),null);
  assert.equal(addSessions('2026-02-30',1,c),null);
});
test('partial, malformed and unreviewed annual calendars fail closed',()=>{
  assert.throws(()=>parseCalendar({...table,recordsTotal:11},''));
  assert.throws(()=>parseCalendar({...table,data:[{content:'bad',categories:'2026'}],recordsTotal:1,recordsFiltered:1},''));
  assert.throws(()=>parseCalendar({data:rows.slice(0,9),recordsTotal:9,recordsFiltered:9},''),/coverage/);
});
test('public feed reader uses the advertised nonce and fails on unavailable notices',async()=>{
  const html='<table id="ptp_abcdef_1" data-config="col-holiday_title"></table>\nvar posts_table_params = {"ajax_action":"ptp_load_posts","ajax_nonce":"publicnonce"};';
  assert.match(calendarRequest(html),/_ajax_nonce=publicnonce/);
  assert.throws(()=>calendarRequest(html.replace('ptp_load_posts','unexpected')));
  const calls=[];
  const c=await fetchPseCalendar(async(url,opts)=>{calls.push({url,opts});return {ok:true,text:async()=>calls.length===1?html:'',json:async()=>table};});
  assert.equal(c.verified,true);assert.equal(calls.length,3);assert.equal(calls[1].opts.method,'POST');
  await assert.rejects(()=>fetchPseCalendar(async()=>({ok:false,status:503})),/503/);
});
// PSE's table as served on 23 Dec 2026: both years, neither with an Eid row.
const PUBLISHED=['January 01, 2026','February 17, 2026','April 02, 2026','April 03, 2026','April 04, 2026','April 09, 2026','May 01, 2026','June 12, 2026','August 21, 2026','August 31, 2026',
  'November 01, 2026','November 02, 2026','November 30, 2026','December 08, 2026','December 24, 2026','December 25, 2026','December 30, 2026','December 31, 2026',
  'January 01, 2027','February 6, 2027','March 25, 2027','March 26, 2027','March 27, 2027','April 09, 2027','May 01, 2027','June 12, 2027','August 21, 2027','August 30, 2027',
  'November 01, 2027','November 02, 2027','November 30, 2027','December 08, 2027','December 24, 2027','December 25, 2027','December 30, 2027','December 31, 2027']
  .map(d=>({content:d,categories:d.slice(-4),holiday_title:'Holiday'}));
const published=(extra=[],notices='')=>{const data=PUBLISHED.concat(extra);return parseCalendar({data,recordsTotal:data.length,recordsFiltered:data.length},notices,'2026-12-23');};
test('the year end is counted: AC, ex 5 Jan 2027, is a last-day reminder after the 29 Dec close',()=>{
  const c=published();
  assert.deepEqual(c.years,['2026','2027']);
  assert.equal(addSessions('2026-12-29',1,c),'2027-01-04');assert.equal(addSessions('2026-12-29',2,c),'2027-01-05');
  assert.equal(addSessions('2027-02-05',1,c),'2027-02-08');
  assert.equal(addSessions('2027-12-29',1,c),null,'2028 has no table yet');
});
test('only the days around an undeclared Eid are unverified, and 2026 stays settled by its notices',()=>{
  assert.deepEqual(eidWindows(2026),[{feast:'fitr',from:'2026-03-18',to:'2026-03-24'},{feast:'adha',from:'2026-05-25',to:'2026-05-31'}]);
  const c=published();
  assert.deepEqual(c.unsettled,[{feast:'fitr',from:'2027-03-07',to:'2027-03-13'},{feast:'adha',from:'2027-05-14',to:'2027-05-20'}]);
  assert.equal(addSessions('2027-03-04',1,c),'2027-03-05');
  assert.equal(addSessions('2027-03-05',1,c),null);assert.equal(addSessions('2027-03-11',2,c),null);
  assert.equal(addSessions('2027-03-12',1,c),'2027-03-15');assert.equal(addSessions('2027-05-13',1,c),null);
});
test('an Eid is settled by its own notice or table row, not by another holiday',()=>{
  const c=published([],'NON-TRADING DAY (March 10, 2027)');
  assert.deepEqual(c.unsettled.map(w=>w.feast),['adha']);assert.equal(addSessions('2027-03-09',1,c),'2027-03-11');
  assert.deepEqual(published([{content:'May 17, 2027',categories:'2027',holiday_title:'Eid al-Adha'}]).unsettled.map(w=>w.feast),['fitr']);
  assert.equal(published([{content:'March 9, 2027',categories:'2027',holiday_title:'Local holiday'}],'NON-TRADING DAY (March 09, 2027)').unsettled.length,2);
});
