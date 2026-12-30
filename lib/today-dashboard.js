// Today reuses the existing feed snapshots and page actions. Keep only
// fingerprints and layout preferences on this device, never story text.
(function (root) {
  'use strict';
  const sections = {attention:'Needs your attention', changes:'What’s changed', glance:'Your day', opportunities:'Opportunities', briefing:'Daily briefing'};
  const pages = {shopping:'Clothing', sports:'Sports', radar:'Radar', flights:'Trips', scout:'Scout', practice:'Practice', miro:'Markets', calendar:'Calendar', rentals:'Rentals', evidence:'Evidence', decisions:'Decisions', pse:'PSE', research:'Library', about:'About you'};
  const defaults = ['shopping','sports','radar','flights'];
  const byId = id => document.getElementById(id);
  const escape = s => root.esc(String(s ?? ''));
  const valid = (list, keys) => [...new Set(Array.isArray(list) ? list : [])].filter(k => keys.includes(k));
  function layout(value = {}) {
    const keys = Object.keys(sections);
    return {order:[...new Set([...valid(value.order, keys), ...keys])],
      hidden:valid(value.hidden, keys).slice(0, keys.length - 1),
      pins:valid(value.pins ?? defaults, Object.keys(pages))};
  }
  function fingerprint(text) {
    let value = 2166136261;
    for (const c of text) value = Math.imul(value ^ c.charCodeAt(0), 16777619);
    return (value >>> 0).toString(36);
  }
  // The first successful snapshot is a baseline. An unread change survives
  // navigation and reloads. A changed value can return to an earlier value.
  function compare(prev, rows) {
    const seen = {...prev};
    const changes = [];
    for (const row of rows) {
      const key = fingerprint(row.id), version = fingerprint(row.version || row.text);
      if (prev && seen[key] !== version) changes.push({...row, key, version});
      else seen[key] = version;
    }
    return {seen, changes};
  }
  let uid, prefs, groups, key, volatile, expanded, urgentOpen, timer, notice = '', busy = false, attentionIds = new Set();
  const active = () => uid && uid === root._firebaseUid && !root.daybookMember;
  function save() {
    try { localStorage.setItem(key, JSON.stringify(prefs)); }
    catch { volatile = true; }
    if (volatile) byId('dash-save').textContent = 'Storage unavailable. Changes last for this session.';
  }
  function arrange() {
    const host = byId('today-layout');
    for (const id of prefs.order) {
      const node = byId('today-' + id);
      node.classList.toggle('dash-off', prefs.hidden.includes(id));
      host.appendChild(node);
      // The live cards (trip preparation, purchases, check-ups) sit after it but
      // are not part of it: hiding the section used to hide them as well.
      if (id === 'attention') host.appendChild(byId('today-cards'));
    }
    // While Needs your attention is hidden, What's changed keeps its new items.
    if (Object.keys(groups).length) renderChanges();
    // data-track: each tap is counted in usage-<uid> (Help → What you use), so
    // the pins and sections can be judged by use like the glance lines.
    byId('dash-links').innerHTML = prefs.pins.map(p => '<button class="tool-chip" data-page-link="'+p+'" data-track="dash_pin_'+p+'">'+pages[p]+'</button>').join('');
    byId('dash-options').innerHTML = prefs.order.map((id,i) => {
      const label = sections[id], on = !prefs.hidden.includes(id);
      return '<div class="dash-option"><label><input type="checkbox" data-section="'+id+'" data-track="dash_section_toggle" '+(on?'checked ':'')+(on && prefs.hidden.length === 4?'disabled':'')+'> '+label+'</label>' +
        ['up','down'].map((d,n) => '<button class="tool-chip" data-move="'+id+'" data-delta="'+(n?1:-1)+'" data-track="dash_move" aria-label="Move '+label+' '+d+'" '+(i===(n?4:0)?'disabled':'')+'>'+(n?'↓':'↑')+'</button>').join('')+'</div>';
    }).join('') + '<div class="glance-head">Pinned pages</div><div class="dash-pins">'+Object.entries(pages).map(([id,name]) =>
      '<label><input type="checkbox" data-pin="'+id+'" data-track="dash_pin_toggle" '+(prefs.pins.includes(id)?'checked':'')+'> '+name+'</label>').join('')+'</div>';
  }
  function start(clear = false) {
    const custom = byId('today-custom');
    if (!custom) return;
    clearTimeout(timer);
    uid = clear ? null : root._firebaseUid;
    groups = {}; volatile = false; expanded = false; urgentOpen = false; busy = false; notice = ''; attentionIds = new Set();
    custom.hidden = !active();
    for (const node of byId('today-layout').children) {
      node.classList.remove('dash-off');
      if (['today-attention','today-changes','today-opportunities','today-glance'].includes(node.id)) {
        node.hidden = true; node.replaceChildren();
      }
    }
    if (!active()) {
      prefs = null;
      custom.replaceChildren();
      const host = byId('today-layout');
      for (const name of ['attention','changes','glance','opportunities','cards','briefing']) host.appendChild(byId('today-'+name));
      return;
    }
    key = 'daybook.today.v1.'+uid;
    let data;
    try { data = JSON.parse(localStorage.getItem(key)); } catch { volatile = true; }
    prefs = {...layout(data || {}), seen:data?.seen || {}};
    // 'signals' fingerprinted Markets rows with their daily move and kept Sports
    // games. Its replacement, 'morning', starts from a quiet baseline instead.
    delete prefs.seen.signals;
    custom.innerHTML = '<div class="dash-bar"><div id="dash-links"></div><button class="tool-chip" id="dash-edit" aria-expanded="false" aria-controls="dash-form"><svg class="ico" aria-hidden="true"><use href="#i-sliders"/></svg><span>Personalise Today</span></button></div>'+
      '<div id="dash-form" hidden><div class="glance-head">Visible sections · saved on this device</div><div id="dash-options"></div><button class="tool-chip" id="dash-reset">Restore layout</button> <button class="tool-chip" id="dash-done">Done</button></div><div id="dash-save" role="status"></div>';
    custom.onclick = e => {
      const b = e.target.closest('button');
      if (!b || !active()) return;
      const d = b.dataset;
      if (d.pageLink) return root.switchPage(d.pageLink, null);
      if (b.id === 'dash-edit' || b.id === 'dash-done') {
        const form = byId('dash-form');
        form.hidden = !form.hidden;
        byId('dash-edit').setAttribute('aria-expanded', String(!form.hidden));
        if (form.hidden) byId('dash-edit').focus();
        return;
      }
      if (d.move) {
        const i = prefs.order.indexOf(d.move), j = i + Number(d.delta);
        [prefs.order[i],prefs.order[j]] = [prefs.order[j],prefs.order[i]];
      } else if (b.id === 'dash-reset') Object.assign(prefs,layout());
      arrange(); save();
      if (d.move) custom.querySelector('[data-section="'+d.move+'"]').focus();
    };
    custom.onchange = e => {
      const {section,pin} = e.target.dataset;
      if (!active() || (!section && !pin)) return;
      const list = section ? prefs.hidden : prefs.pins, id = section || pin;
      if (list.includes(id)) list.splice(list.indexOf(id),1); else list.push(id);
      arrange(); save();
      custom.querySelector('[data-'+(section?'section':'pin')+'="'+id+'"]').focus();
    };
    arrange(); save();
  }
  function record(group, rows) {
    const result = compare(prefs.seen[group], rows);
    prefs.seen[group] = result.seen;
    groups[group] = result.changes.map(r => ({...r, group}));
    save(); renderChanges();
  }
  function openRow(row) {
    if (row.scout) return root.openScoutRecord(row.scout);
    if (row.command) return root.commandOpenItem(encodeURIComponent(row.command));
    if (row.drops) return root.openShoppingDrops();
    if (row.page) return root.switchPage(row.page, null);
  }
  function lines(rows, track) {
    return rows.map((r,i) => '<div class="dash-line"><button class="glance-row" data-open="'+i+'" data-track="'+track+'_open"><span class="glance-tag">'+escape(r.label)+'</span><span class="glance-text">'+escape(r.text)+'</span></button>'+
      '<button class="tool-chip" data-read="'+i+'" data-track="'+track+'_read" aria-label="Mark reviewed · '+escape(r.text)+'">✓</button></div>').join('');
  }
  function renderChanges() {
    // An item already under Needs your attention is not listed twice, including
    // one behind its Show more button.
    const el = byId('today-changes'), listed = !prefs.hidden.includes('attention');
    const rows = Object.values(groups).flat().filter(r => !listed || !attentionIds.has(r.id));
    el.hidden = false;
    const visible = expanded ? rows : rows.slice(0,4);
    el.innerHTML = '<div class="dash-bar"><div class="glance-head">What’s changed · '+rows.length+'</div>'+
      (rows.length?'<button class="tool-chip" data-all data-track="dash_change_all">Mark all reviewed</button>':'')+'</div>'+
      (rows.length ? lines(visible,'dash_change') : '<div class="dash-note">No unreviewed changes on this device.</div>')+
      (rows.length>4?'<button class="tool-chip" data-expand data-track="dash_change_more">'+(expanded?'Show less':'Show '+(rows.length-4)+' more')+'</button>':'');
    el.onclick = e => {
      const b = e.target.closest('button');
      if (!b || !active()) return;
      if (b.hasAttribute('data-expand')) { expanded = !expanded; renderChanges(); return; }
      const selected = b.hasAttribute('data-all') ? rows : [rows[Number(b.dataset.open ?? b.dataset.read)]];
      for (const row of selected) {
        prefs.seen[row.group][row.key] = row.version;
        groups[row.group] = groups[row.group].filter(x => x !== row);
      }
      save(); renderChanges();
      if (b.hasAttribute('data-open')) openRow(selected[0]);
    };
  }
  // A row's version is its title. A Markets row shows its move but changes only
  // when a new question enters the list: the Money line under Opportunities
  // already carries the biggest move of 3 points or more (16 Dec 2026 replay: four
  // Markets rows came back as "changed" every morning on small moves).
  const row = item => ({id:item.id, label:item.source, command:item.id, version:item.title,
    text:item.title + (item.source === 'Markets' ? ' · '+item.detail : '')});
  // Needs your attention: act items Morning 5 has not settled today. A ✓ (or
  // opening one) puts it away on this device until its title changes. Without
  // it the same three (RTX, ITA, an unpublished Numbers figure) led Today
  // every day from 11 to 16 Dec. Games are left out: one within 24 hours is
  // marked act, but it asks nothing of him and Your day already lists it.
  function urgentRows(items, stateOf, ack = {}) {
    return items.filter(i => i.urgency === 'act' && i.source !== 'Sports' && (stateOf(i.id) || 'pending') === 'pending').map(row)
      .map(r => ({...r, key:fingerprint(r.id), version:fingerprint(r.version)}))
      .filter(r => ack[r.key] !== r.version);
  }
  function attention(items) {
    const ack = prefs.seen.attention || {};
    const urgent = urgentRows(items, id => root.commandReviewItem(id)?.state, ack);
    attentionIds = new Set(urgent.map(r => r.id));
    const box = byId('today-attention'), more = urgent.length - 3;
    box.hidden = !urgent.length;
    box.innerHTML = '<div class="glance-head">Needs your attention · '+urgent.length+'</div>'+lines(urgentOpen ? urgent : urgent.slice(0,3),'dash_attention')+
      (more>0?'<button class="tool-chip" data-expand aria-expanded="'+!!urgentOpen+'" data-track="dash_attention_more">'+(urgentOpen?'Show less':'Show '+more+' more')+'</button>':'');
    box.onclick = e => {
      if (e.target.closest('[data-expand]')) {
        if (!active()) return;
        urgentOpen = !urgentOpen; attention(items);
        box.querySelector('[data-expand]').focus();
        return;
      }
      const b = e.target.closest('[data-open],[data-read]');
      const r = b && urgent[Number(b.dataset.open ?? b.dataset.read)];
      if (!r || !active()) return;
      prefs.seen.attention = {...ack, [r.key]:r.version};
      // Settled here means reviewed in What's changed too (same id and title).
      if (prefs.seen.morning) prefs.seen.morning[r.key] = r.version;
      if (groups.morning) groups.morning = groups.morning.filter(x => x.key !== r.key);
      save(); attention(items); renderChanges();
      if (b.hasAttribute('data-open')) openRow(r);
    };
  }
  // Sports games are left out: Your day already lists today's.
  const morningRows = items => items.filter(i => ['Radar','Markets','Numbers','News','Decisions','Meetings','Reliability'].includes(i.source)).map(row);
  function priorities(items) {
    if (!active()) return;
    attention(items);
    record('morning', morningRows(items));
  }
  // A saved item back in his size, or now cheaper than when he saved it. The
  // small watch record is read first; his profile only when it holds either.
  async function savedNews() {
    const C = root.ShoppingCore, watch = C && root.fbLoadShoppingWatch ? await root.fbLoadShoppingWatch() : null;
    if (!Object.values(watch?.items || {}).some(r => r?.mark?.day || r?.size?.back)) return null;
    const prefs = await root.fbLoadShoppingPrefs(), seen = root.shoppingDropSeen ? root.shoppingDropSeen() : {}, backs = C.savedBacks(null,prefs,watch);
    // Back in his size already gives the price, so its fall is not a second line.
    return {back:C.backLine(backs,seen), cheaper:C.savedLine(C.savedDrops(null,prefs,watch).filter(d => !backs.some(b => b.id === d.id)),seen)};
  }
  async function glance(rows,feeds,today) {
    if (!active()) return;
    const user = uid, token = root._glanceToken, day = byId('today-glance'), opp = byId('today-opportunities');
    const isDay = r => ['calendar','sports'].includes(r.source) || r.label === 'Trip';
    const daily = rows.filter(isDay), offers = rows.filter(r => !isDay(r));
    day.hidden = !daily.length;
    day.innerHTML = '<div class="glance-head">Your day</div>'+daily.map(root.glanceRowHtml).join('');
    const paint = extra => {
      opp.innerHTML = '<div class="glance-head">Opportunities</div>'+extra+offers.map(root.glanceRowHtml).join('');
      opp.hidden = !offers.length && !extra;
    };
    paint('');
    // Calendar is left out: its line changes every day and Your day shows it.
    const updates = rows.filter(r => ['flights','rentals'].includes(r.source)).map(r =>
      ({id:r.source+r.label,label:r.label,text:r.text,page:r.source}));
    const errors = (feeds.grounding?.checks || []).filter(c => c.error);
    if (errors.length) updates.push({id:'numbers-alert',label:'Numbers',page:'evidence',
      text:errors.length+' checks unavailable · '+errors[0].title, version:errors.map(c => c.seriesId+c.error).sort().join('|')});
    record('glance',updates);
    if (!root.fbLoadShoppingStylist) return;
    try {
      // A missing private record must not hide the other rows.
      const quiet = load => Promise.resolve().then(load).catch(() => null);
      const [stylist,news] = await Promise.all([quiet(() => root.fbLoadShoppingStylist()), quiet(savedNews)]), back = news?.back, cheaper = news?.cheaper;
      if (!active() || uid !== user || token !== root._glanceToken) return;
      const picks = stylist?.day === today && Array.isArray(stylist.picks) ? stylist.picks : [];
      const text = picks.length+' stylist '+(picks.length===1?'pick':'picks')+' for today';
      record('clothing',[...(back ? [{id:'back',label:'Clothing',drops:true,text:back.text,version:back.keys.join('|')}] : []),...(cheaper ? [{id:'saved',label:'Clothing',drops:true,text:cheaper.text,version:cheaper.keys.join('|')}] : []),
        ...(picks.length ? [{id:'stylist',label:'Clothing',page:'shopping',text,version:JSON.stringify(picks.map(p=>p.id).sort())}] : [])]);
      const line = (n,track) => n ? '<button class="glance-row" data-track="'+track+'" onclick="openShoppingDrops()"><span class="glance-tag">Clothing</span><span class="glance-text">'+escape(n.text)+' <span class="glance-note">· '+escape(n.note)+'</span></span></button>' : '';
      const saved = line(back,'glance_back')+line(cheaper,'glance_saved');
      if (saved || picks.length) paint(saved+(!picks.length ? '' : '<button class="glance-row" data-track="glance_clothing" onclick="switchPage(\'shopping\',null)"><span class="glance-tag">Clothing</span><span>'+text+' →</span></button>'));
    } catch { /* The rows already painted stay. */ }
  }
  function scout(items, reminders) {
    if (!active()) return;
    const due = new Map(reminders.map(r => [r.item.id,r.label+' '+r.date]));
    record('scout',items.map(item => ({id:item.id, scout:item.id, label:'Scout',
      text:item.title + (due.has(item.id)?' · '+due.get(item.id):item.start?' · '+item.start:'')})));
  }
  function stamp(value) {
    const date = new Date(value);
    return !value || !Number.isFinite(+date) ? 'Unknown' : date.toLocaleString('en-GB',{timeZone:'Asia/Manila',month:'short', day:'numeric', hour:'2-digit', minute:'2-digit'});
  }
  function health(host,specs,feeds,expanded) {
    const panel = document.createElement('details');
    panel.id = 'feed-details'; panel.open = !!expanded;
    const days = Array.from({length:7},(_,i) => new Date(Date.now()+28800000-(6-i)*86400000).toISOString().slice(0,10));
    const rows = specs.filter(s => s.key !== 'briefing').map(s => {
      const rec = feeds[s.key], status = root.feedStatus(s,rec);
      const label = !rec?'Unknown':rec.status==='failed'?'Failed':rec.status==='partial'?'Partial':
        status.why?'Late':rec.status==='skipped'?'Reused':/^unchanged/i.test(rec.message)?'Unchanged':'Current';
      return '<div class="feed-log"><div><b>'+escape(s.label)+'</b> · '+label+'<div>Last usable '+stamp(rec?.lastOkAt)+'</div></div><div class="feed-days">'+days.map(day=>{
        const d = rec?.history?.find(x => x.day === day);
        const info = escape(day+' · '+(d ? d.runs+' runs, '+d.failed+' failed, '+d.partial+' partial' : 'no record'));
        return '<span title="'+info+'" aria-label="'+info+'" class="'+(d?.failed?'log-red':d?.partial?'log-warning':'')+'">'+(d ? d.failed?'×':d.partial?'~':'✓':'–')+'</span>';
      }).join('')+'</div></div>';
    }).join('');
    const numbers = feeds.grounding || {}, checks = [...(numbers.checks || [])].sort((a,b)=>b.failures-a.failures);
    const retryable = checks.filter(c => c.error && !c.blocked);
    const checksHtml = checks.map(c => '<div class="feed-check"><b>'+escape(c.title)+'</b>'+
      (c.error ? '<div class="'+(c.failures>=3?'log-red':'log-warning')+'">'+(c.blocked?'Access refused':c.failures>=3?'Needs attention':'Unavailable')+' · '+c.failures+' consecutive failures · '+escape(c.error)+'</div>' : '')+
      '<div>Last verified '+stamp(c.lastOkAt)+(c.error?' · Last attempt '+stamp(c.lastCheckedAt):'')+'</div></div>');
    const failed = checks.filter(c=>c.error).length;
    panel.innerHTML = '<summary>Feed details</summary><div class="feed-report"><div class="dash-bar"><strong>Numbers · automatic checks</strong>'+
      (active() && retryable.length ? '<button class="tool-chip" id="retry-numbers" '+(busy?'disabled':'')+'>Retry failed checks ('+retryable.length+')</button>':'')+'</div>'+
      '<div role="status" id="retry-status">'+escape(notice)+'</div><div>Last complete refresh '+stamp(numbers.lastFullAt || (numbers.status==='ok'?numbers.lastOkAt:null))+' PHT</div>'+
      checksHtml.slice(0,failed).join('')+(checks.length>failed ? '<details><summary>Verified checks ('+(checks.length-failed)+')</summary>'+checksHtml.slice(failed).join('')+'</details>':'')+
      '<h3>Last seven days · Manila time</h3><div>Oldest to today · ✓ usable · ~ partial · × failed · – no record</div>'+rows+'</div>';
    host.appendChild(panel);
    const btn = panel.querySelector('#retry-numbers');
    if (btn) btn.onclick = async () => {
      if (!active() || busy) return;
      const user = uid;
      busy = true; btn.disabled = true;
      const message = text => { notice = text; const out = byId('retry-status'); if (out) out.textContent = text; };
      message('Requesting retry…');
      try {
        const result = await root.fbRetryNumbers();
        if (!active() || user !== uid) return;
        if (!result.count) { busy = false; message('No outstanding checks to retry.'); await root.loadFeedHealth(); return; }
        message('Retry requested. Waiting for updated checks…');
        let attempts = 0;
        const poll = async () => {
          if (!active() || user !== uid) return;
          let fresh;
          try { fresh = await root.fbLoadFeedHealth(true); } catch { /* Try again below. */ }
          if (!active() || user !== uid) return;
          const rec = fresh?.feeds?.grounding;
          if (rec && rec.lastRunAt !== numbers.lastRunAt) {
            busy = false; message('Numbers updated · '+rec.status+'.');
            root._feedHealthData = fresh; root.renderFeedHealth(fresh);
            root.renderTodayFive(true); root.renderTodayGlance(); return;
          }
          if (++attempts >= 20) {
            busy = false; message('No update yet. Reopen Daybook to check the latest result.');
            const b = byId('retry-numbers'); if (b) b.disabled = false; return;
          }
          timer = setTimeout(poll,15000);
        };
        timer = setTimeout(poll,15000);
      } catch (err) {
        if (!active() || user !== uid) return;
        busy = false; btn.disabled = false;
        message(err.code === 'functions/resource-exhausted' ? 'Please wait five minutes between retries.' : 'Could not request a retry. Scheduled checks will continue.');
      }
    };
  }
  root.TodayDashboard = {start, priorities, glance, health, scout, compare, layout, morningRows, urgentRows};
})(globalThis);
