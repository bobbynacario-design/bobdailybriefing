// The public holiday table used by PSE's Investing page, plus dated non-trading
// announcements on its home page (Eid dates are announced separately).
export const CALENDAR_SOURCE = 'https://www.pse.com.ph/investing-at-pse/';
const NOTICES_SOURCE = 'https://www.pse.com.ph/';
const AJAX = 'https://www.pse.com.ph/wp-admin/admin-ajax.php';
const MONTHS = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
// PSE's annual table omits the two Eid holidays, which are proclaimed days
// before. Dates seen in a PSE notice go here. Until a year's Eid is known, only
// the days around it are unverified (eidWindows), not the whole year.
const SUPPLEMENTS = [
  {date:'2026-03-20',source:'https://www.pse.com.ph/news-and-announcement-archive/'},
  {date:'2026-05-27',source:'https://documents.pse.com.ph/CircularOPSPDF/CN-2026-0023.pdf'}
];
function plain(s) { return String(s || '').replace(/<[^>]*>/g,' ').replace(/&nbsp;|&#160;/g,' ').replace(/\s+/g,' ').trim(); }
function day(s) {
  const m=plain(s).match(/([a-z]+)\s+(\d{1,2}),\s*(\d{4})/i);
  if(!m) return null;
  const month=MONTHS.indexOf(m[1].slice(0,3).toLowerCase())+1;
  const iso=m[3]+'-'+String(month).padStart(2,'0')+'-'+m[2].padStart(2,'0');
  return month && Number.isFinite(Date.parse(iso)) && new Date(iso+'T00:00:00Z').toISOString().slice(0,10)===iso ? iso : null;
}
// Around each Eid of a year: two days before the date the Umm al-Qura calendar
// gives to four days after, since the Philippine date follows the moon sighting
// and the proclamation (20 Mar and 27 May 2026 were both the calculated day).
const HIJRI=new Intl.DateTimeFormat('en-u-ca-islamic-umalqura',{day:'numeric',month:'numeric',timeZone:'UTC'});
const iso=t=>new Date(t).toISOString().slice(0,10);
export function eidWindows(year) {
  const out=[];
  for(let t=Date.UTC(year,0,1);t<Date.UTC(Number(year)+1,0,1);t+=86400000){
    const p=Object.fromEntries(HIJRI.formatToParts(t).map(x=>[x.type,x.value]));
    const feast=p.month==='10' && p.day==='1' ? 'fitr' : p.month==='12' && p.day==='10' ? 'adha' : null;
    if(feast)out.push({feast,from:iso(t-2*86400000),to:iso(t+4*86400000)});
  }
  return out;
}
export function calendarRequest(html) {
  const table=String(html).match(/<table id="([^"]+)"[^>]*data-config="[^"]*col-holiday_title/);
  const settings=String(html).match(/var posts_table_params = (\{[^\n]+\});/);
  if(!table || !/^ptp_[a-f0-9]+_\d+$/.test(table[1]) || !settings) throw Error('Holiday table configuration missing');
  const config=JSON.parse(settings[1]);
  if(config.ajax_action!=='ptp_load_posts' || typeof config.ajax_nonce!=='string') throw Error('Holiday table configuration changed');
  const body=new URLSearchParams({table_id:table[1],action:config.ajax_action,_ajax_nonce:config.ajax_nonce,draw:'1',start:'0',length:'100'});
  ['content','cf:holiday_title','categories','hf:categories'].forEach((c,i)=>{
    body.set('columns['+i+'][data]',c);body.set('columns['+i+'][name]',c);
    body.set('columns['+i+'][searchable]','true');body.set('columns['+i+'][orderable]','false');body.set('columns['+i+'][search][value]','');
  });
  return body.toString();
}
export function parseCalendar(table, notices, checkedAt) {
  if(!table || !Array.isArray(table.data) || !table.data.length || table.recordsTotal!==table.data.length || table.recordsFiltered!==table.data.length) throw Error('Holiday table incomplete');
  const dates=new Set(),counts={},eid={},announced=new Set(SUPPLEMENTS.map(s=>s.date));
  for(const row of table.data){
    const iso=day(row.content),year=plain(row.categories);
    if(!iso || year!==iso.slice(0,4)) throw Error('Holiday date or year unreadable');
    dates.add(iso);counts[year]=(counts[year] || 0)+1;
    const title=plain(row['cf:holiday_title'] || row.holiday_title);
    if(/fitr/i.test(title)) (eid[year] ||= {}).fitr=true;
    if(/adha/i.test(title)) (eid[year] ||= {}).adha=true;
  }
  const listed=new Set(dates);
  const years=Object.keys(counts).filter(y=>counts[y]>=10).sort();
  if(!years.length) throw Error('Annual holiday coverage unavailable');
  SUPPLEMENTS.forEach(s=>dates.add(s.date));
  for(const m of plain(notices).matchAll(/NON-TRADING DAYS?\s*\(([^)]+)\)/gi)){
    const iso=day(m[1]);if(iso){dates.add(iso);if(!listed.has(iso))announced.add(iso);}
  }
  // An Eid is settled by its row in the table, or by a closure PSE announced
  // inside its window that is no other holiday.
  const unsettled=years.flatMap(y=>eidWindows(y).filter(w=>!eid[y]?.[w.feast] && ![...announced].some(d=>d>=w.from && d<=w.to)));
  return {verified:true,years,unsettled,closedDays:[...dates].sort(),checkedAt,source:CALENDAR_SOURCE,noticesSource:NOTICES_SOURCE,supplements:SUPPLEMENTS};
}
export async function fetchPseCalendar(fetcher=fetch) {
  const get=async (url,opts)=>{
    const res=await fetcher(url,{...opts,signal:AbortSignal.timeout(25000)});
    if(!res.ok)throw Error('Holiday feed HTTP '+res.status);return res;
  };
  const html=await(await get(CALENDAR_SOURCE)).text();
  const table=await(await get(AJAX,{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:calendarRequest(html)})).json();
  const notices=await(await get(NOTICES_SOURCE)).text();
  return parseCalendar(table,notices,new Date().toISOString());
}
// null means there is no verified calendar for at least one crossed date: a
// year without a table, or a weekday that may yet be declared an Eid holiday.
export function addSessions(iso,n,calendar) {
  if(!calendar || !calendar.verified || !Array.isArray(calendar.years) || !Array.isArray(calendar.closedDays) || !Number.isInteger(n) || n<0) return null;
  if(!/^\d{4}-\d{2}-\d{2}$/.test(iso || '') || !Number.isFinite(Date.parse(iso)) || new Date(iso+'T00:00:00Z').toISOString().slice(0,10)!==iso || !calendar.years.includes(iso.slice(0,4))) return null;
  let date=iso,k=0;
  const closed=new Set(calendar.closedDays);
  for(let i=0;i<370 && k<n;i++){
    date=new Date(Date.parse(date+'T00:00:00Z')+86400000).toISOString().slice(0,10);
    if(!calendar.years.includes(date.slice(0,4))) return null;
    const wd=new Date(date+'T00:00:00Z').getUTCDay();
    if(wd===0 || wd===6 || closed.has(date))continue;
    if((calendar.unsettled || []).some(w=>date>=w.from && date<=w.to)) return null;
    k++;
  }
  return k===n ? date : null;
}
