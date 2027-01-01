// Library paging and reader state are scoped to a single signed-in session.
// Keep the global search snapshot independent of the Library's paging cursor.
function newReportSession() {
  return {page:0, reader:0, upload:0, cursor:null, busy:false, failed:false, loaded:false,
    tag:'', index:null, polling:false, timer:null, current:null};
}
var reportSession = newReportSession();

function resetReportSession() {
  LibraryWorkspace.reset();
  clearInterval(reportSession.timer);
  reportSession = newReportSession();
  window._reportFeed = [];
  window._pendingReportFormat = null;
  closeReport();
  setText('research-file-name','');
  setText('research-count','');
  setText('research-loading','');
  setText('research-sub','Research reports');
  document.getElementById('research-clear').hidden = true;
  document.getElementById('research-import').style.display = 'none';
  document.getElementById('research-gen').style.display = 'none';
  document.getElementById('research-gen').inert = false;
  document.getElementById('gen-start').disabled = false;
  setText('gen-start','Generate ↗');
  document.getElementById('gen-topic').value = '';
  LibraryWorkspace.detach();
  document.getElementById('gen-premium').checked = false;
  updateGenCost();
}

// Load only the static documents shipped with this release. Never fetch links
// found inside imported reports to index their contents.
var reportFilesPromise = null;
function loadBundledReports() {
  if (!reportFilesPromise) {
    reportFilesPromise = Promise.all(BUILTIN_REPORTS.map(async function(r) {
      if (r.html) return;
      var response = await fetch(r.url);
      if (!response.ok) throw Error('Missing bundled report');
      var html = await response.text();
      if (isProvider404Html(html)) throw Error('Missing bundled report');
      r.html = html;
    })).catch(function() { reportFilesPromise = null; });
  }
  return reportFilesPromise;
}

function combinedReports(first, rest) {
  var seen = new Set();
  return first.concat(rest).filter(function(r) {
    if (!r || seen.has(r.id)) return false;
    seen.add(r.id);
    return true;
  });
}

function reportsChanged() {
  reportSession.index = null;
  // Invalidate even an in-flight search, without dropping the reader's cache.
  var state = intelligenceSearchState;
  if (state.loaded || state.loading) {
    intelligenceSearchState = Object.assign({},state,{loaded:false,loading:false,promise:null});
    if (!document.getElementById('intel-search-overlay').hidden) loadIntelligenceSearchData();
  }
  paintResearchList();
  maybeStartGenAutoRefresh();
}

function renderResearchList() {
  closeReport();
  LibraryWorkspace.load();
  if (!reportSession.loaded) return loadReportPage(false);
  paintResearchList();
  maybeStartGenAutoRefresh();
}

async function loadReportPage(older) {
  var state = reportSession, uid = window._firebaseUid;
  if (older && (!state.cursor || state.busy)) return;
  var token = ++state.page;
  state.busy = true;
  state.failed = false;
  paintResearchList();
  try {
    var results = await Promise.all([window.fbLoadReportPage(older ? state.cursor : null), loadBundledReports()]);
    if (state !== reportSession || uid !== window._firebaseUid || token !== state.page) return;
    var page = results[0];
    window._reportFeed = older ? combinedReports(window._reportFeed,page.reports) : page.reports;
    state.cursor = page.cursor;
    state.loaded = true;
    state.busy = false;
    reportsChanged();
  } catch (err) {
    if (state !== reportSession || uid !== window._firebaseUid || token !== state.page) return;
    state.failed = older ? 'older' : 'refresh';
    state.busy = false;
    state.index = null;
    paintResearchList();
  }
}

function clearReportFilters() {
  reportSession.tag = '';
  document.getElementById('library-filter').value = '';
  var search = document.getElementById('research-search');
  search.value = '';
  paintResearchList();
  search.focus();
}

function reportMatches(query) {
  var state = reportSession, core = window.IntelligenceSearchCore;
  if (!state.index) {
    var all = BUILTIN_REPORTS.concat(window._reportFeed).map(function(r) {
      return Object.assign({},r,{dek:reportDek(r)});
    });
    var byId = new Map(all.map(function(r) { return [r.id,r]; }));
    // A catalogue may be larger than the shared multi-source index. Build
    // each report independently to avoid its record cap and retain all text.
    state.index = {all:all, byId:byId, entries:all.flatMap(function(r) {
      return core.buildIndex({reports:[r],fullReports:true});
    })};
  }
  var index = state.index, needle = core.normalized(query);
  var rows = index.all;
  if (needle) {
    var hits = core.search(index.entries,needle,{source:'Research',allReports:true});
    rows = hits.map(function(hit) {
      return Object.assign({},index.byId.get(hit.ref),{snippet:hit.excerpt});
    });
    // Retain literal matching for short terms, dates and punctuation.
    var found = new Set(hits.map(function(hit) { return hit.ref; }));
    index.entries.forEach(function(item) {
      if (!found.has(item.ref) && item.searchText.includes(needle)) rows.push(index.byId.get(item.ref));
    });
  }
  if (state.tag) rows = rows.filter(function(r) {
    return r.tags.some(function(tag) { return core.normalized(tag) === core.normalized(state.tag); });
  });
  if (needle.length >= 2) rows.forEach(function(row) {
    if (row.status && row.status !== 'ready' || !row.html && !row.md || row.md && !window.marked) return;
    var indexForReport = ReportPassages.read(index.byId.get(row.id));
    row.passages = ReportPassages.matches(indexForReport,needle).filter(function(hit) { return hit.id; });
  });
  return rows;
}

function paintReportControls(total, count, search) {
  var state = reportSession;
  setText('research-sub','Search loaded reports or ask about up to five you select.');
  setText('research-count',count+' of '+total+' loaded'+(state.tag ? ' · Tag: '+state.tag : '')+
    (state.cursor ? ' · Older reports available' : ''));
  var clear = document.getElementById('research-clear');
  clear.hidden = !(search || state.tag || document.getElementById('library-filter').value);
  var footer = document.getElementById('research-loading');
  footer.replaceChildren();
  function action(label, older) {
    var button = document.createElement('button');
    button.className = 'btn-sec';
    button.textContent = label;
    button.onclick = function() { loadReportPage(older); };
    footer.appendChild(button);
  }
  if (state.busy) footer.textContent = 'Loading reports…';
  else if (state.failed) {
    footer.textContent = 'Could not load reports. Showing only available results. ';
    action('Retry',state.failed === 'older');
  } else {
    if (BUILTIN_REPORTS.some(function(r) { return !r.html; })) {
      footer.textContent = 'Bundled report text unavailable. Only its details are searchable. ';
      action('Retry',false);
    }
    if (state.cursor) action('Load older reports',true);
  }
}

function maybeStartGenAutoRefresh() {
  var state = reportSession;
  if (!window._reportFeed.some(function(r) { return r.status === 'generating'; })) {
    clearInterval(state.timer);
    state.timer = null;
  } else if (!state.timer) {
    state.timer = setInterval(function() {
      if (document.getElementById('page-research').classList.contains('active')) refreshPendingReports();
    },30000);
  }
}

async function refreshPendingReports() {
  var state = reportSession, page = state.page, uid = window._firebaseUid;
  if (state.polling || state.busy) return;
  state.polling = true;
  try {
    var pending = window._reportFeed.filter(function(r) { return r.status === 'generating'; });
    var updates = await Promise.all(pending.map(function(r) { return window.fbLoadReportById(r.id); }));
    if (state !== reportSession || uid !== window._firebaseUid || page !== state.page) return;
    var changes = new Map();
    pending.forEach(function(r,i) {
      if (!updates[i] || updates[i].status !== 'generating') changes.set(r.id,updates[i]);
    });
    if (changes.size) {
      window._reportFeed = window._reportFeed.map(function(r) {
        return changes.has(r.id) ? changes.get(r.id) : r;
      }).filter(Boolean);
      reportsChanged();
    }
  } catch (err) {
    if (state === reportSession && page === state.page) {
      setText('research-loading','Could not check pending reports. Retrying automatically.');
    }
  } finally { state.polling = false; }
}

// Keep the same sandbox in expanded view. Never write report markup into a
// top-level window, which would give it the application's origin.
function expandReport(expanded) {
  var reader = document.getElementById('research-reader-view');
  var on = expanded === undefined ? !reader.classList.contains('expanded') : expanded;
  reader.classList.toggle('expanded',on);
  var button = document.getElementById('research-expand');
  button.textContent = on ? 'Exit full screen' : '⤢ Full screen';
  button.setAttribute('aria-pressed',String(on));
}

function closeReport() {
  clearReportTools();
  reportSession.reader++;
  reportSession.current = null;
  var frame = document.getElementById('research-frame');
  frame.removeAttribute('src');
  frame.removeAttribute('srcdoc');
  expandReport(false);
  setText('research-reader-title','');
  document.getElementById('research-list-view').style.display = 'block';
  document.getElementById('research-reader-view').style.display = 'none';
}

function cleanReportDocument(html, whole) {
  if (!window.DOMPurify || !window.DOMPurify.isSupported) throw Error('Reload Daybook to load the report reader.');
  var doc = window.DOMPurify.sanitize(html,{
    WHOLE_DOCUMENT:whole, RETURN_DOM:true, USE_PROFILES:{html:true},
    FORBID_TAGS:['form','input','button','select','textarea','base','link','meta','iframe','object','embed','audio','video','source','template'].concat(whole ? [] : ['style']),
    FORBID_ATTR:['srcset','ping','autofocus','nonce','formaction','background'],
    ALLOW_DATA_ATTR:false
  });
  doc.querySelectorAll('a[href]').forEach(function(a) {
    var url = a.getAttribute('href').trim();
    if (url.startsWith('#')) return;
    if (!/^https?:\/\//i.test(url)) { a.removeAttribute('href'); return; }
    a.setAttribute('target','_blank');
    a.setAttribute('rel','noopener noreferrer');
  });
  doc.querySelectorAll('img[src]').forEach(function(img) {
    if (!/^data:image\/(png|jpeg|gif|webp);base64,/i.test(img.getAttribute('src'))) img.removeAttribute('src');
  });
  return doc;
}

function readerPolicy(nonce) {
  return '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; base-uri \'none\'; form-action \'none\'; '+
    'img-src data:; style-src \'unsafe-inline\'; script-src \'nonce-'+nonce+'\'"><meta name="referrer" content="no-referrer">';
}

function reportNonce() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)),function(n) { return n.toString(16).padStart(2,'0'); }).join('');
}

function importedReportHtml(html, readerNonce) {
  var doc = cleanReportDocument(html,true);
  var nonce = readerNonce || reportNonce();
  doc.querySelector('head').insertAdjacentHTML('afterbegin',readerPolicy(nonce)+'<meta name="viewport" content="width=device-width,initial-scale=1">');
  var body = doc.querySelector('body');
  body.insertAdjacentHTML('afterbegin','<button type="button">Print / Save PDF</button><script nonce="'+nonce+'">document.currentScript.previousElementSibling.onclick=function(){window.print()}<\/script>');
  return '<!doctype html>'+doc.outerHTML;
}

async function openReport(id, fromEvidence, sectionId, detail) {
  clearReportTools();
  var state = reportSession, token = ++state.reader, uid = window._firebaseUid;
  function current() { return state === reportSession && token === state.reader && uid === window._firebaseUid; }
  var r = getReportById(id);
  document.getElementById('research-list-view').style.display = 'none';
  document.getElementById('research-reader-view').style.display = 'block';
  // A previously hidden sandbox can retain a zero-sized document across
  // rapid closes and opens in Chromium. Mount a fresh, visible browsing
  // context and navigate it only once, after the report has been prepared.
  var previous = document.getElementById('research-frame');
  var frame = previous.cloneNode(false);
  frame.removeAttribute('src');
  frame.removeAttribute('srcdoc');
  previous.replaceWith(frame);
  setText('research-reader-title',r && r.title || 'Loading report…');
  var saved = fromEvidence==='decision' ? ' Your saved excerpt remains in the decision journal.' :
    fromEvidence ? ' Your saved excerpt remains in Evidence.' : '';
  if (fromEvidence===true) offerReturnToEvidence('');
  window.scrollTo(0,0);
  try {
    if (!r) r = await window.fbLoadReportById(id);
    if (!current()) return;
    if (!r) {
      setText('research-reader-title','Report unavailable');
      frame.srcdoc = reportEmptyHtml('This report is no longer available.'+saved);
      return;
    }
    setText('research-reader-title',r.title);
    state.current = id;
    var nonce = reportNonce();
    if (r.status === 'generating') {
      closeReport();
      showToast('Still generating — it will be ready shortly','info');
    } else if (r.status === 'error') {
      frame.srcdoc = reportEmptyHtml(r.error || 'Generation failed.');
    } else if (BUILTIN_REPORTS.includes(r) && r.url) {
      if (!r.html) await loadBundledReports();
      if (!current()) return;
      if (r.html) showReportTools(r,r.html,nonce,sectionId,detail,fromEvidence);
      else { frame.removeAttribute('srcdoc'); frame.src = r.url; }
    } else if (r.format === 'md' && String(r.md || '').trim()) {
      var rendered = await mdToReportHtml(r.md,r,nonce);
      if (current()) showReportTools(r,rendered,nonce,sectionId,detail,fromEvidence);
    } else if (r.html && !isProvider404Html(r.html)) {
      showReportTools(r,importedReportHtml(r.html,nonce),nonce,sectionId,detail,fromEvidence);
    } else frame.srcdoc = reportEmptyHtml('This report has no readable content. Import the finished HTML or Markdown.');
  } catch (err) {
    if (!current()) return;
    clearReportTools();
    setText('research-reader-title','Report unavailable');
    var message = err.code === 'permission-denied' ? 'This report is no longer available.' :
      'Unable to open this report. Check your connection or reload Daybook.';
    frame.srcdoc = reportEmptyHtml(message+saved);
  }
}
