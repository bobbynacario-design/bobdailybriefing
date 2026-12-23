(function(root) {
  'use strict';
  var kinds=['meeting','task','travel','sale','review','personal','allday','poker'];
  // Poker plans pushed into his calendars by title: card symbols, game and
  // tournament words, tour and series names, and the Manila card rooms he
  // plays. Tour acronyms match in capitals only, so "apt" or "Ept" never do.
  var POKER_WORDS=/♠|\bpoker\b|\bhold ?'?em\b|\bomaha\b|\btourn(?:ament|ey)s?\b|\bmain event\b|\bdeep ?stack\b|\bfreeze ?out\b|\bfreeroll\b|\bfinal table\b|\bcash game\b|\bcard (?:club|room)\b|\bpokerstars\b|\bgg ?poker\b|\btriton\b|\bred dragon\b|\bmanila millions\b|\bokada\b|\bsolaire\b|\bresorts world\b|\bcity of dreams\b|\brvs cup\b/i;
  var POKER_TAGS=/\b(?:WSOP|WPT|EPT|APPT|APT|PLO)\b|\[METRO\]/;
  function poker(title){title=String(title || '');return POKER_WORDS.test(title) || POKER_TAGS.test(title);}
  var arr=function(v){return Array.isArray(v)?v:[];};
  var text=function(v,n){return String(v==null?'':v).trim().slice(0,n || 1000);};
  function date(v) {
    if(!/^(19|20)\d{2}-\d{2}-\d{2}$/.test(v || ''))return '';
    var d=new Date(v+'T00:00:00Z');
    return Number.isFinite(d.getTime()) && d.toISOString().slice(0,10)===v?v:'';
  }
  function offset(day,n){return date(day)?new Date(Date.parse(day+'T00:00:00Z')+n*86400000).toISOString().slice(0,10):'';}
  function pht(raw) {
    var d=new Date(raw===undefined?Date.now():raw);
    if(!Number.isFinite(d.getTime()))return null;
    var p={};new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(d).forEach(function(x){p[x.type]=x.value;});
    return {day:p.year+'-'+p.month+'-'+p.day,time:p.hour+':'+p.minute};
  }
  function manual(raw) {
    raw=raw || {};
    if(!/^[a-zA-Z0-9_-]{8,80}$/.test(raw.id || ''))return {error:'Invalid event identifier.'};
    var title=text(raw.title,160),start=date(raw.start),end=date(raw.end || raw.start),time=text(raw.time,5);
    if(!title)return {error:'Enter a title.'};
    if(!start || !end || end<start)return {error:'Choose valid dates; the end must be on or after the start.'};
    if(time && (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time) || end!==start))return {error:'Use one date for a timed event, or remove the time for a multi-day plan.'};
    return {event:{id:raw.id,title:title,start:start,end:end,time:time,kind:['meeting','task','travel','personal','poker'].includes(raw.kind)?raw.kind:'personal',location:text(raw.location,200),notes:text(raw.notes,1000),done:raw.done===true,updatedAt:text(raw.updatedAt,40)}};
  }
  function build(input) {
    input=input || {};var events=[];
    function add(e) {if(date(e.start) && date(e.end || e.start) && (e.end || e.start)>=e.start && e.title)events.push(Object.assign({end:e.start,time:'',done:false,detail:'',page:'',ref:''},e));}
    arr(input.manual).forEach(function(r){var m=manual(r);if(m.event)add(Object.assign({},m.event,{id:'manual-'+m.event.id,ref:m.event.id,origin:'manual',detail:m.event.notes,source:'Your event'}));});
    // Meetings from his linked calendars: the account meetings in the next 36
    // hours (items, carrying their brief) first, then every meeting the last
    // read listed for 90 days (events). An account meeting is in both under
    // one id and shows once. A meeting naming an account leads to its brief;
    // the rest are shown as they are. recurring marks a repeating series.
    var meetings=input.meetings || {},matched=arr(meetings.items).length;
    arr(meetings.items).concat(arr(meetings.events)).forEach(function(m,i){
      if(!m || !m.start || !text(m.title))return;
      var s=pht(m.start),end=m.end?pht(m.end):s;
      if(!s || !end)return;
      var last=end.time==='00:00' && Date.parse(m.end)>Date.parse(m.start)?offset(end.day,-1):end.day,calendar=text(m.calendar,40);
      var account=i<matched || arr(m.accounts).length>0;
      add({id:'meeting-'+text(m.id,100),kind:'meeting',title:text(m.title,160),start:s.day,end:last,time:s.time,utcStart:new Date(m.start).toISOString(),utcEnd:m.end && Date.parse(m.end)>Date.parse(m.start)?new Date(m.end).toISOString():'',
        detail:account?'Imported account meeting · '+calendar:'',source:account?'Connected calendar':(calendar || 'Connected')+' calendar',page:account?(m.briefId?'evidence':'about'):'',ref:text(m.briefId,120),recurring:m.recurring===true});
    });
    // All-day entries from his linked calendars: leave and holidays pushed
    // from Zoho People, birthdays and the like. Title and dates only. Zoho
    // sends leave one day at a time ("0175 - Annual Leave"), so the employee
    // number before a leave title is dropped and back-to-back days with the
    // same title join into one span.
    var days=arr(input.meetings && input.meetings.days).filter(function(d){return d && date(d.start) && text(d.title);}).map(function(d){
      return {id:text(d.id,100),title:text(d.title,160).replace(/^\d{2,8}\s*[-–]\s*(?=.*\bleave\b)/i,''),start:d.start,end:date(d.end) && d.end>=d.start?d.end:d.start,calendar:text(d.calendar,40)};
    }).sort(function(a,b){return a.title.toLowerCase().localeCompare(b.title.toLowerCase()) || a.calendar.localeCompare(b.calendar) || a.start.localeCompare(b.start);});
    var spans=[];
    days.forEach(function(d){
      var last=spans[spans.length-1];
      if(last && last.title.toLowerCase()===d.title.toLowerCase() && last.calendar===d.calendar && d.start<=offset(last.end,1)){if(d.end>last.end)last.end=d.end;}
      else spans.push(Object.assign({},d));
    });
    spans.forEach(function(d){add({id:'day-'+d.id,kind:poker(d.title)?'poker':'allday',title:d.title,start:d.start,end:d.end,source:(d.calendar || 'Connected')+' calendar',detail:''});});
    arr(input.decisions).forEach(function(d){if(d && d.status!=='closed' && !d.verdict && date(d.reviewDate))add({id:'decision-'+text(d.id,100),kind:'review',title:'Review: '+text(d.asset || d.subject || 'Decision',140),start:d.reviewDate,source:'Decisions',page:'decisions',ref:text(d.id,100),detail:text(d.reason)});});
    arr(input.evidence && input.evidence.sets).forEach(function(s){var q=s && s.question;if(q && q.status!=='closed' && date(q.deadline))add({id:'question-'+text(s.id,100),kind:'task',title:'Research due: '+text(s.name || q.prompt,140),start:q.deadline,source:'Questions & Evidence',page:'evidence',ref:text(s.id,100),detail:text(q.prompt)});});
    var saved=input.saved || {};
    Object.keys(saved).forEach(function(id){var d=saved[id];
      if(!d || d.kind!=='advertised-fare' || !date(d.departureDate) || !root.FlightsCore || !root.FlightsCore.officialUrl(d.bookingUrl))return;
      add({id:'trip-'+id,kind:'travel',title:(d.originName || d.origin)+' → '+(d.destinationName || d.destination),start:d.departureDate,end:d.returnDate || d.departureDate,source:'Saved flight',page:'flights',ref:id,destination:d.destination,saved:true,detail:'Tentative saved fare · not a booked ticket. '+text(d.airline,80),tentative:true});
    });
    // Trips he booked (trips-booked-<uid>): the trip itself, and the dated
    // things to do before it that are not ticked (visa, arrival card, eTravel,
    // check-in), each on the day it can first be done or must be done by.
    var booked=input.booked && input.booked.items || {},F=root.FlightsCore,today=pht().day;
    if(F && typeof F.cleanBooked==='function') Object.keys(booked).forEach(function(id){
      var t=F.cleanBooked(booked[id]);if(!t)return;
      add({id:'booked-'+id,kind:'travel',title:t.city+' (booked)',start:t.depart,end:t.ret || t.depart,source:'Booked trip',page:'flights',ref:'',detail:[t.origin+' → '+t.destination,t.airline,t.flight,t.hotel ? 'Staying at '+t.hotel : ''].filter(Boolean).join(' · ')});
      F.bookedChecklist(t,today).filter(function(i){return !i.done && ['entry','arrival','etravel','checkin'].indexOf(i.key)>=0 && (i.from || i.by);}).forEach(function(i){
        add({id:'booked-'+id+'-'+i.key,kind:'task',title:text(t.city+': '+i.text,160),start:i.from || i.by,source:'Booked trip',page:'flights',ref:'',detail:i.by ? 'Due by '+i.by : ''});
      });
    });
    // Check-ups from Health basics on About you (lib/checkup-core.js
    // calendarEntries): what is due sits on today, the rest on its month.
    arr(input.checkups).forEach(function(e){if(e && e.id)add({id:text(e.id,60),kind:'task',title:text(e.title,160),start:e.start,source:'Health basics',page:'about',ref:'',detail:text(e.detail,600)});});
    // Grooming on About you (lib/grooming-core.js calendarEntries): what is due
    // and not planned sits on today, the next due day of the rest on its day.
    // A planned session is already here as one of his own events.
    arr(input.grooming).forEach(function(e){if(e && e.id)add({id:text(e.id,60),kind:'task',title:text(e.title,160),start:e.start,source:'Grooming',page:'about',ref:'',detail:text(e.detail,600)});});
    var seen=new Set();arr(input.flights && input.flights.offers).concat(Object.values(saved)).forEach(function(d){
      if(!d || !d.campaign || !date(d.bookingEnd) || seen.has(d.id) || !root.FlightsCore || !root.FlightsCore.officialUrl(d.bookingUrl))return;seen.add(d.id);
      add({id:'sale-'+d.id,kind:'sale',title:'Sale ends: '+text(d.airline || d.title,130),start:d.bookingEnd,source:'Flights',page:'flights',ref:d.id,saved:!!saved[d.id],detail:'Booking deadline in Philippine time; base fares and route seats need confirmation.'});
    });
    var unique=new Set();return events.filter(function(e){if(unique.has(e.id))return false;unique.add(e.id);return true;}).sort(function(a,b){return a.start.localeCompare(b.start) || a.time.localeCompare(b.time) || a.title.localeCompare(b.title);});
  }
  function onDay(events,day){return arr(events).filter(function(e){return e.start<=day && e.end>=day;});}
  function grid(month) {
    if(!/^\d{4}-\d{2}$/.test(month) || !date(month+'-01'))return [];
    var first=new Date(month+'-01T00:00:00Z'),begin=first.getTime()-first.getUTCDay()*86400000;
    return Array.from({length:42},function(_,i){var day=new Date(begin+i*86400000).toISOString().slice(0,10);return {day:day,other:day.slice(0,7)!==month};});
  }
  function filtered(events,kind,done){return arr(events).filter(function(e){return (!kind || kind==='all' || e.kind===kind) && (done || !e.done);});}
  // A repeating meeting (a weekly team catch-up) is one he skips while away,
  // so only one-off meetings count as overlapping a trip or time off.
  function clashes(e){return e.kind!=='allday' && !e.done && !(e.kind==='meeting' && e.recurring);}
  function conflicts(events) {
    var out=[];
    arr(events).filter(function(e){return e.kind==='travel' && !e.done;}).forEach(function(t){
      arr(events).filter(function(e){return e.kind==='meeting' && clashes(e) && e.start<=t.end && e.end>=t.start;}).forEach(function(m){out.push({trip:t,meeting:m});});
    });return out;
  }
  function ics(events,now) {
    var escape=function(v){return text(v,2000).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'').replace(/\\/g,'\\\\').replace(/\r\n|\r|\n/g,'\\n').replace(/;/g,'\\;').replace(/,/g,'\\,');};
    var stamp=function(v){return new Date(v).toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z');};
    var lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Daybook//Personal Calendar//EN','CALSCALE:GREGORIAN'];
    arr(events).forEach(function(e){
      if(!date(e.start) || !date(e.end))return;
      lines.push('BEGIN:VEVENT','UID:'+encodeURIComponent(e.id)+'@daybook','DTSTAMP:'+stamp(now || Date.now()));
      if(e.utcStart) {lines.push('DTSTART:'+stamp(e.utcStart));if(e.utcEnd)lines.push('DTEND:'+stamp(e.utcEnd));}
      else if(e.time)lines.push('DTSTART:'+stamp(e.start+'T'+e.time+':00+08:00'));
      else lines.push('DTSTART;VALUE=DATE:'+e.start.replace(/-/g,''),'DTEND;VALUE=DATE:'+offset(e.end,1).replace(/-/g,''));
      lines.push('SUMMARY:'+escape(e.title),'DESCRIPTION:'+escape((e.detail || '')+'\nSource: '+e.source));
      if(e.location)lines.push('LOCATION:'+escape(e.location));
      if(e.tentative)lines.push('STATUS:TENTATIVE','TRANSP:TRANSPARENT');
      lines.push('END:VEVENT');
    });lines.push('END:VCALENDAR');
    return lines.map(function(line){var chunks=[],chunk='',bytes=0;for(var c of line){var n=new TextEncoder().encode(c).length;if(bytes+n>75){chunks.push(chunk);chunk=' ';bytes=1;}chunk+=c;bytes+=n;}chunks.push(chunk);return chunks.join('\r\n');}).join('\r\n')+'\r\n';
  }
  function weekend(day){var w=new Date(day+'T00:00:00Z').getUTCDay();return w===0 || w===6;}
  // A day nobody works, by its title. Every all-day entry reaches Daybook
  // through one calendar, so only the name tells Boxing Day from "Manifesto
  // Check-in", which until 23 Dec 2026 counted as a day off and put his return
  // to work a day late. Australian public holidays (his employer's, sent by
  // Zoho People) and Philippine ones by name, or a title that says holiday or
  // office closed. "Holiday Inn" and "holiday party" are neither, and a title
  // that only mentions one ("New Year kickoff") is not one: past the holiday's
  // name, only words such as "observed" or a state may be left. An unknown
  // name is treated as a working day: that shows up as a leave day to check,
  // while a false day off hides one.
  var HOLIDAY_NAMES=/\b(?:new year'?s?(?: day| eve)?|australia day|labou?r day|(?:king|queen)'?s birthday|good friday|(?:holy|black|easter) saturday|easter (?:sunday|monday|tuesday|friday)|anzac day|canberra day|reconciliation day|melbourne cup(?: day)?|adelaide cup(?: day)?|western australia day|wa day|royal (?:queensland|hobart|national) show(?: day)?|ekka(?: wednesday)?|(?:friday before (?:the )?)?afl grand final(?: friday| eve)?|picnic day|proclamation day|christmas(?: day| eve)|boxing day|maundy thursday|araw ng kagitingan|day of valor|independence day|ninoy aquino day|national heroes'? day|all (?:saints|souls)'? day|bonifacio day|immaculate conception|rizal day|last day of the year|chinese new year|lunar new year|eid'?l (?:fitr|adha)|eid al-?(?:fitr|adha))\b/i;
  var HOLIDAY_WORDS=/\bholiday(?:s)?\s*(?:\([^)]*\)|observed|in lieu|[-–:,].*)?$|\b(?:public|bank|company|national|special|substitute|regular) holiday\b|\bnon-?working (?:day|holiday)\b|\b(?:office|company|christmas|year-?end) (?:closed|closure|shut ?down)\b|\bday off\b|\brest day\b/i;
  var HOLIDAY_NOT=/\bholiday (?:inn|party|lunch|dinner|drinks|schedule|roster|card|gift|shopping)\b|\b(?:party|lunch|dinner|drinks|sale|webinar|meeting|check-?in|planning|deadline|kick-?off|briefing|roster|handover|request|reminder|workshop|training|review|campaign|launch|report)\b/i;
  var HOLIDAY_REST=/\b(?:holidays?|observed|in lieu|additional|substitute|regular|special|non-?working|public|bank|national|company|long weekend|happy|feast|of|the|and|for|in|day|eve|nsw|new south wales|vic|victoria|qld|queensland|sa|south australia|wa|western australia|tas|tasmania|act|nt|northern territory|australia|philippines|ph|au|melbourne|sydney|brisbane|perth|adelaide|hobart|darwin|canberra|manila)\b/gi;
  function holiday(title) {
    title=String(title || '').replace(/[\u2018\u2019]/g,"'").trim();
    if(!title || poker(title) || HOLIDAY_NOT.test(title)) return false;
    if(HOLIDAY_WORDS.test(title)) return true;
    if(!HOLIDAY_NAMES.test(title)) return false;
    var rest=title.replace(/\([^)]*\)|\[[^\]]*\]/g,' ').replace(new RegExp(HOLIDAY_NAMES.source,'gi'),' ').replace(HOLIDAY_REST,' ');
    return !/\p{L}{2,}/u.test(rest);
  }
  // A leave entry by its title: Zoho's "0175 - Annual Leave", or his own event
  // with "leave" in it. Leaving somewhere ("Leave for airport") and work about
  // leave ("Leave request deadline") are not. One rule for Trips, the weekly
  // review and Ask.
  var LEAVE_NOT=/^\s*leave\s+(?:for|by|at|home|early)\b|\b(?:request|deadline|reminder|policy|approval|approve|form|balance|credits?|planner|planning|handover|cover|coverage|calendar|roster|schedule|meeting|training|webinar|review|submit|apply|file|encashment|report)\b/i;
  function leaveTitle(title) {
    title=String(title || '').replace(/\([^)]*\)/g,' ');
    return /\bleave\b/i.test(title) && !LEAVE_NOT.test(title);
  }
  // Time off for trip planning: leave entries (Zoho's "0175 - Annual Leave",
  // or his own events with "leave" in the title) joined with the weekends and
  // public or company holidays next to them. Other all-day entries (a
  // check-in, a birthday, an assessment) are not time off. Blocks of three
  // days or more that have not ended.
  function offWindows(input,today) {
    input=input || {};today=date(today) || pht().day;
    var leave={},bridge={};
    var mark=function(set,start,end,title){for(var d=start,n=0;d<=end && n<62;d=offset(d,1),n++){set[d]=set[d] || [];if(title && set[d].indexOf(title)<0)set[d].push(title);}};
    arr(input.meetings && input.meetings.days).forEach(function(d){
      if(!d || !date(d.start) || !text(d.title))return;
      var end=date(d.end) && d.end>=d.start?d.end:d.start,title=text(d.title,160);
      if(leaveTitle(title))mark(leave,d.start,end);else if(holiday(title))mark(bridge,d.start,end,title);
    });
    arr(input.manual).forEach(function(r){var m=manual(r);if(m.event && !m.event.time && leaveTitle(m.event.title))mark(leave,m.event.start,m.event.end);});
    var off=function(d){return !!(leave[d] || bridge[d] || weekend(d));},used={},windows=[];
    Object.keys(leave).sort().forEach(function(day) {
      if(used[day])return;
      var start=day,end=day,n=0;
      while(n++<31 && off(offset(start,-1)))start=offset(start,-1);
      n=0;while(n++<31 && off(offset(end,1)))end=offset(end,1);
      var count=0,leaveDays=0,holidays=[];
      for(var d=start;d<=end;d=offset(d,1)){used[d]=true;count++;if(leave[d])leaveDays++;(bridge[d] || []).forEach(function(t){if(holidays.indexOf(t)<0)holidays.push(t);});}
      if(end>=today && count>=3)windows.push({start:start,end:end,days:count,leave:leaveDays,holidays:holidays,back:offset(end,1)});
    });
    return windows.sort(function(a,b){return a.start.localeCompare(b.start);});
  }
  // Poker series abroad worth a flight, by the city named in the entry's
  // title. Manila, Cebu and Clark series are home games and are left out.
  var POKER_CITIES=[['Taipei',['TPE']],['Kaohsiung',['KHH']],['Jeju',['CJU']],['Incheon',['ICN']],['Seoul',['ICN','GMP']],['Busan',['PUS']],['Macau',['MFM']],['Macao',['MFM']],
    ['Hong Kong',['HKG']],['Tokyo',['NRT','HND','TYO']],['Osaka',['KIX','ITM']],['Sydney',['SYD']],['Melbourne',['MEL']],['Brisbane',['BNE']],['Gold Coast',['OOL']],['Perth',['PER']],['Adelaide',['ADL']],
    ['Auckland',['AKL']],['Ho Chi Minh',['SGN']],['Saigon',['SGN']],['Hanoi',['HAN']],['Da Nang',['DAD']],['Phnom Penh',['PNH']],['Sihanoukville',['KOS']],['Las Vegas',['LAS']],['Vegas',['LAS']]];
  function pokerCity(title) {
    title=String(title || '');
    for(var i=0;i<POKER_CITIES.length;i++)if(new RegExp('\\b'+POKER_CITIES[i][0]+'\\b','i').test(title))return {city:POKER_CITIES[i][0]==='Vegas'?'Las Vegas':POKER_CITIES[i][0]==='Macao'?'Macau':POKER_CITIES[i][0]==='Saigon'?'Ho Chi Minh':POKER_CITIES[i][0],airports:POKER_CITIES[i][1]};
    return null;
  }
  // Weekdays in [start, end] not already inside one of the time-off windows.
  function leaveNeeded(start,end,windows) {
    var n=0;for(var d=start,i=0;d<=end && i<62;d=offset(d,1),i++)if(!weekend(d) && !arr(windows).some(function(w){return w.start<=d && w.end>=d;}))n++;
    return n;
  }
  // PokerHQ (same Firebase project, pokerhq-bob/tourneys) is where poker
  // events live; Daybook only reads them to plan the travel. Older imports
  // carry "July 8, 2026" or "July 8 - 19, 2026" instead of ISO dates.
  var MONTHS='january february march april may june july august september october november december'.split(' ');
  function pokerDate(raw) {
    raw=String(raw || '').trim();
    if(/^\d{4}-\d{2}-\d{2}$/.test(raw))return date(raw);
    var m=raw.match(/^([A-Za-z]+)\s+(\d{1,2})(?:\s*[-–]\s*\d{1,2})?,\s*(\d{4})$/),i=m?MONTHS.indexOf(m[1].toLowerCase()):-1;
    return i>=0?date(m[3]+'-'+String(i+1).padStart(2,'0')+'-'+String(m[2]).padStart(2,'0')):'';
  }
  var RANK={target:0,stretch:1,skip:2};
  function eventName(name){return text(name,140).replace(/\s*[-–]?\s*\bDay\s*\d+[A-Z]?\b.*$/i,'').trim() || text(name,140);}
  // PokerHQ's own grade for a buy-in (calendar.js gradeBuyin): "can I afford
  // it" against the live bankroll and its rule. Not a decision to play.
  function pokerGrade(buyin,bankroll) {
    var br=Number(bankroll && bankroll.amount) || 0,rule=Number(bankroll && bankroll.rule) || 5,b=Number(buyin) || 0;
    if(!br)return 'skip';
    return b<=br/rule?'target':b<=br/(rule*0.6)?'stretch':'skip';
  }
  // Upcoming PokerHQ tournaments abroad, grouped into festivals: same city,
  // no more than six days between the events he imported. One event imported
  // twice counts once. picks are the events he starred (★ Playing These, the
  // "planning" flag); affordable are those PokerHQ grades target or stretch for
  // his bankroll now, or by the grade saved at import when the bankroll is
  // unavailable (gradeSource says which).
  function pokerFestivals(tourneys,today,bankroll) {
    today=date(today) || pht().day;
    var live=!!(bankroll && Number(bankroll.amount)>0),byKey={},rows=[];
    arr(tourneys).forEach(function(t) {
      if(!t)return;
      var day=pokerDate(t.date),place=pokerCity(t.venue) || pokerCity(t.name);
      if(!day || !place || day<today)return;
      var buyin=Number(t.buyin)>0?Math.round(Number(t.buyin)):null;
      var row={day:day,city:place.city,airports:place.airports,venue:text(t.venue,160).split(',')[0].trim(),name:text(t.name,140),planning:t.planning===true,
        grade:live?pokerGrade(buyin,bankroll):RANK[t.status]!==undefined?t.status:'skip',buyin:buyin,main:t.type==='main',url:/^https:\/\/[^\s"<>]+$/.test(t.url || '')?t.url:''};
      var key=day+'|'+place.city+'|'+row.name.toLowerCase().replace(/[^a-z0-9]+/g,''),prior=byKey[key];
      if(prior){prior.planning=prior.planning || row.planning;if(RANK[row.grade]<RANK[prior.grade])prior.grade=row.grade;if(!prior.url)prior.url=row.url;return;}
      byKey[key]=row;rows.push(row);
    });
    rows.sort(function(a,b){return a.city.localeCompare(b.city) || a.day.localeCompare(b.day);});
    var groups=[];
    rows.forEach(function(r){var g=groups[groups.length-1];if(g && g.city===r.city && r.day<=offset(g.end,6)){g.rows.push(r);g.end=r.day;}else groups.push({city:r.city,airports:r.airports,start:r.day,end:r.day,rows:[r]});});
    return groups.map(function(g) {
      var main=g.rows.filter(function(r){return r.main;})[0],buyins=g.rows.map(function(r){return r.buyin;}).filter(Boolean);
      var picks=g.rows.filter(function(r){return r.planning;}),affordable=g.rows.filter(function(r){return r.grade!=='skip';});
      var urls={};g.rows.forEach(function(r){if(r.url)urls[r.url]=(urls[r.url] || 0)+1;});
      return {city:g.city,airports:g.airports,venue:(main || g.rows[0]).venue,label:eventName((main || picks[0] || g.rows[0]).name),start:g.start,end:g.end,events:g.rows.length,
        main:main?{name:eventName(main.name),day:main.day,buyin:main.buyin}:null,picks:picks,affordable:affordable,gradeSource:live?'bankroll':'import',
        buyinMin:buyins.length?Math.min.apply(null,buyins):null,buyinMax:buyins.length?Math.max.apply(null,buyins):null,
        url:Object.keys(urls).sort(function(a,b){return urls[b]-urls[a];})[0] || ''};
    }).sort(function(a,b){return a.start.localeCompare(b.start);});
  }
  root.DaybookCalendarCore={poker:poker,holiday:holiday,leaveTitle:leaveTitle,clashes:clashes,offWindows:offWindows,pokerCity:pokerCity,pokerFestivals:pokerFestivals,pokerGrade:pokerGrade,pokerDate:pokerDate,leaveNeeded:leaveNeeded,weekend:weekend,date:date,offset:offset,pht:pht,manual:manual,build:build,onDay:onDay,grid:grid,filtered:filtered,conflicts:conflicts,ics:ics,kinds:kinds};
  if(typeof module!=='undefined' && module.exports)module.exports=root.DaybookCalendarCore;
})(typeof globalThis!=='undefined'?globalThis:this);
