// Runs only inside the sandbox. Exchange heading numbers and user-selected
// text with the owning reader. No app data or commands are read from the frame.
function reportFrameNavigation(channel, article, initial) {
  var scope = article && document.querySelector('article') || document.body;
  var headings = Array.from(scope.querySelectorAll('h1,h2,h3,h4,h5,h6')).filter(function(h) {
    return h.textContent.trim() && !h.closest('nav,[hidden],form');
  });
  var active = 0, pinned = false, highlighted;
  function notify(type, index, selection) {
    parent.postMessage({reportChannel:channel,type:type,index:index,selection:selection},'*');
  }
  function jump(index) {
    if (!Number.isInteger(index) || index < 0 || index > headings.length) return;
    pinned = true;
    active = index;
    if (highlighted) highlighted.style.removeProperty('outline');
    highlighted = headings[index-1];
    if (highlighted) {
      highlighted.style.outline = '2px solid #b38a3c';
      highlighted.style.scrollMarginTop = '76px';
      highlighted.scrollIntoView({block:'start',behavior:'instant'});
    } else window.scrollTo(0,0);
  }
  window.addEventListener('message',function(event) {
    var m = event.data;
    if (event.source === parent && m && m.reportChannel === channel && m.type === 'jump') jump(m.index);
  });
  ['pointerdown','wheel','touchstart','keydown'].forEach(function(type) {
    document.addEventListener(type,function() { pinned = false; },{passive:true});
  });
  var scheduled = false;
  document.addEventListener('scroll',function() {
    if (scheduled || pinned) return;
    scheduled = true;
    requestAnimationFrame(function() {
      scheduled = false;
      if (pinned) return;
      var i = 0;
      while (i < headings.length && headings[i].getBoundingClientRect().top < 110) i++;
      if (i !== active) { active = i; notify('heading',i); }
    });
  },{passive:true});
  document.addEventListener('selectionchange',function() {
    var selected = window.getSelection();
    var value = String(selected || '').replace(/\s+/g,' ').trim().slice(0,421);
    var i = 0;
    if (value && selected.rangeCount) {
      var start = selected.getRangeAt(0).startContainer;
      while (i < headings.length && (headings[i].contains(start) || (headings[i].compareDocumentPosition(start) & 4))) i++;
    }
    notify('selection',i,value);
  });
  if (initial) {
    jump(initial);
    window.addEventListener('load',function() { if (pinned && active === initial) jump(initial); },{once:true});
  }
}

function reportEl(id) { return document.getElementById('report-'+id); }

// Resolve just the selected Search hit. This keeps the multi-source index
// at one entry per report and gives Save and Open the same section identity.
function resolveResearchResult(item) {
  var report = getReportById(item.ref) || intelligenceSearchState.reports.find(function(r) { return r.id === item.ref; });
  if (!report || report.md && !window.marked) return item;
  var index = ReportPassages.read(report);
  var hit = ReportPassages.matches(index,intelligenceSearchState.query)[0];
  var part = hit && hit.id ? index.parts.find(function(p) { return p.id === hit.id; }) : null;
  return ReportPassages.evidence(report,index,part,'',hit && hit.detail || item.excerpt || item.detail);
}

function clearReportTools() {
  var reader = reportSession.tools;
  if (reader) window.removeEventListener('message',reader.listener);
  reportSession.tools = null;
  reportEl('tools').hidden = true;
  reportEl('section').replaceChildren();
  reportEl('panel').replaceChildren();
  reportEl('panel').hidden = true;
  reportEl('notice').textContent = '';
  reportEl('save-selection').hidden = true;
  ['sources','compare'].forEach(function(key) { reportEl(key).setAttribute('aria-expanded','false'); });
  reportEl('review-toggle').setAttribute('aria-expanded','false');
}

function chooseReportSection(reader, slot) {
  var part = reader.index.parts[slot];
  if (!part) return;
  reader.slot = slot;
  reportEl('section').value = part.id;
  reportEl('save-section').disabled = !part.id;
  if (reader.panel === 'sources') renderReportSources(reader);
}

function jumpReportSection(id) {
  var reader = reportSession.tools;
  if (!reader) return;
  var slot = reader.index.parts.findIndex(function(p) { return p.id === id; });
  if (slot < 0) return;
  chooseReportSection(reader,slot);
  reader.selection = '';
  reportEl('save-selection').hidden = true;
  reader.frame.contentWindow.postMessage({type:'jump',index:slot,reportChannel:reader.channel},'*');
}

function showReportTools(report, html, nonce, target, detail, fromEvidence) {
  var index = ReportPassages.read(report);
  var frame = document.getElementById('research-frame');
  var reader = {report:report,index:index,frame:frame,channel:reportNonce(),selection:'',panel:'',
    target:target,excerpt:fromEvidence ? '' : detail};
  reportSession.tools = reader;
  var selector = reportEl('section');
  index.parts.forEach(function(p,i) { selector.add(new Option(i ? i+' · '+p.title : 'Report start',p.id)); });
  var slot = target ? index.parts.findIndex(function(p) { return p.id === target; }) : 0;
  var origin = fromEvidence==='decision' ? 'the decision journal' : 'Evidence';
  if (slot < 0) {
    slot = 0;
    reportEl('notice').textContent = 'The saved heading has changed. Your excerpt remains in '+origin+'.';
  } else if (fromEvidence && target && detail && !index.parts[slot].search.includes(IntelligenceSearchCore.normalized(detail.replace(/^…|…$/g,'')))) {
    reportEl('notice').textContent = 'The saved passage may have changed. The original excerpt remains in '+origin+'.';
  } else if (index.parts.length === 1) {
    reportEl('notice').textContent = 'Select text in the report to save an excerpt.';
  }
  selector.hidden = reportEl('save-section').hidden = index.parts.length === 1;
  reportEl('sources').textContent = 'Sources ('+index.sources.length+')';
  chooseReportSection(reader,slot);
  reader.listener = function(event) {
    var m = event.data;
    if (reportSession.tools !== reader || event.source !== frame.contentWindow || !m || m.reportChannel !== reader.channel ||
        !Number.isInteger(m.index) || !index.parts[m.index]) return;
    if (m.type === 'heading') chooseReportSection(reader,m.index);
    if (m.type === 'selection' && typeof m.selection === 'string') {
      reader.selection = m.selection.trim().slice(0,421);
      reader.selectedSlot = m.index;
      reportEl('save-selection').hidden = !reader.selection;
    }
  };
  window.addEventListener('message',reader.listener);
  reportEl('tools').hidden = false;
  // Only random hex tokens and an integer enter the trusted script. Report
  // text is never interpolated into JavaScript.
  var bridge = '<script nonce="'+nonce+'">('+reportFrameNavigation.toString()+')("'+reader.channel+'",'+
    Boolean(report.builtin || report.format === 'md')+','+slot+');<\/script>';
  var end = html.toLowerCase().lastIndexOf('</body>');
  frame.srcdoc = end < 0 ? html+bridge : html.slice(0,end)+bridge+html.slice(end);
}

function saveReportFinding(kind) {
  var reader = reportSession.tools;
  if (!reader) return;
  var selection = kind === 'selection' ? reader.selection : '';
  var slot = selection ? reader.selectedSlot : reader.slot;
  var part = kind === 'report' ? null : reader.index.parts[slot];
  if (kind === 'section' && !part.id || kind === 'selection' && !selection) return;
  var excerpt = part && reader.target === part.id ? reader.excerpt : '';
  var item = ReportPassages.evidence(reader.report,reader.index,part,selection,excerpt);
  openEvidencePicker(item);
}

function prepareReportPicker(item) {
  var show = item && item.source === 'Research';
  reportEl('picker-fields').hidden = !show;
  reportEl('picker-preview').textContent = show ? item.detail || '' : '';
  reportEl('picker-error').textContent = '';
  reportEl('picker-note').value = '';
  reportEl('picker-url').value = show ? item.url || '' : '';
  var links = reportEl('picker-links');
  links.replaceChildren();
  if (show) (item.sources || []).forEach(function(source) {
    links.appendChild(new Option(source.title,source.url));
  });
}

function completeReportPicker(item) {
  var raw = reportEl('picker-url').value.trim();
  if (raw && !ReportPassages.webUrl(raw)) {
    reportEl('picker-error').textContent = 'Enter a valid http or https link, or leave the link blank.';
    reportEl('picker-url').focus();
    return false;
  }
  item.url = ReportPassages.webUrl(raw);
  item.note = reportEl('picker-note').value.trim();
  return true;
}

function reportTimeline() {
  var reader = reportSession.tools;
  if (!reader) return;
  var r = reader.report;
  openEntityTimeline((r.tags || [])[0] || reader.index.parts[reader.slot].title || r.title);
}

function reportSourceLinks(sources) {
  return sources.map(function(s) {
    return '<p><a href="'+esc(s.url)+'" target="_blank" rel="noopener noreferrer">'+esc(s.title)+' ↗</a>'+
      (s.context ? '<br>'+esc(s.context) : '')+'</p>';
  }).join('');
}

function renderReportSources(reader) {
  var part = reader.index.parts[reader.slot];
  var local = new Set(part.sources.map(function(s) { return s.url; }));
  var rest = reader.index.sources.filter(function(s) { return !local.has(s.url); });
  reportEl('panel').innerHTML = '<strong>Links cited in this report</strong>'+
    '<p>These links come from the document or its citation records. Check the original before relying on a claim.</p>'+
    (part.sources.length ? '<section><strong>'+esc(part.title || 'Opening text')+'</strong>'+reportSourceLinks(part.sources)+'</section>' : '')+
    (rest.length ? '<section><strong>Other report links</strong>'+reportSourceLinks(rest)+'</section>' : '')+
    (!reader.index.sources.length ? '<p>No links were supplied. You can add one when saving evidence.</p>' : '');
}

function reportEditionLabel(r) {
  var date = r.dateLabel || (r.saved ? 'Saved '+new Date(r.saved).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}) : 'Undated');
  return r.title+' · '+date;
}

function reportValueList(values) {
  if (!values.total) return '—';
  return values.items.map(function(item) {
    return '<p><strong>'+esc(item.label)+(item.count>1 ? ' × '+item.count : '')+'</strong><br>'+esc(item.context)+'</p>';
  }).join('')+(values.total>values.items.length ? '<p>Showing 12 of '+values.total+' distinct values.</p>' : '');
}

function compareReportWith(reader, previous, output) {
  if (!previous) { output.replaceChildren(); return; }
  var diff = ReportPassages.compare(ReportPassages.read(previous),reader.index);
  var changes = diff.changes.map(function(c,i) {
    var figures = c.kind==='Changed' && (c.removedValues.total || c.addedValues.total);
    return '<section><strong>'+esc(c.kind)+' · '+esc(c.title)+'</strong><div class="report-pair">'+
      '<div><p><b>Comparison</b><br>'+esc(c.before || '—')+'</p>'+
      (c.kind!=='Added' ? '<button class="tool-chip" data-before="'+i+'">Open original</button>' : '')+'</div>'+
      '<div><p><b>Open report</b><br>'+esc(c.after || '—')+'</p>'+
      (c.kind!=='Removed' ? '<button class="tool-chip" data-after="'+i+'">Go to section</button>' : '')+'</div></div>'+
      (figures ? '<details class="report-values" open><summary>Figures and dates</summary><div class="report-pair">'+
        '<div><b>Removed</b>'+reportValueList(c.removedValues)+'</div><div><b>Added</b>'+reportValueList(c.addedValues)+'</div></div></details>' : '')+'</section>';
  }).join('');
  output.innerHTML = '<div class="report-pair"><p><b>Comparison</b><br>'+esc(reportEditionLabel(previous))+
    '</p><p><b>Open report</b><br>'+esc(reportEditionLabel(reader.report))+'</p></div><div data-conclusions></div>'+
    '<p>Section changes · '+diff.changes.length+' / Links added · '+diff.added.length+' / Links removed · '+diff.removed.length+'</p>'+
    '<p>Excerpts show the first change under each matching heading. Figures and dates are counted throughout that section. Check the context before pairing values. Renamed headings appear as removed and added.</p>'+
    (diff.added.length || diff.removed.length ? '<section class="report-pair"><div><strong>Links removed</strong>'+reportSourceLinks(diff.removed)+
      '</div><div><strong>Links added</strong>'+reportSourceLinks(diff.added)+'</div></section>' : '')+
    changes;
  LibraryWorkspace.conclusions(previous,reader.report,output.querySelector('[data-conclusions]'));
  output.onclick = function(event) {
    if (reader !== reportSession.tools) return;
    var target = event.target.dataset;
    if (target.before !== undefined) openReport(previous.id,false,diff.changes[target.before].id);
    if (target.after !== undefined) {
      jumpReportSection(diff.changes[target.after].id);
      toggleReportPanel('compare');
    }
  };
}

function toggleReportPanel(name,baseline) {
  var reader = reportSession.tools;
  if (!reader) return;
  var panel = reportEl('panel');
  reader.panel = reader.panel === name ? '' : name;
  ['compare','sources'].forEach(function(key) { reportEl(key).setAttribute('aria-expanded',String(reader.panel === key)); });
  reportEl('review-toggle').setAttribute('aria-expanded',String(reader.panel === 'review'));
  panel.replaceChildren();
  panel.hidden = !reader.panel;
  if (!reader.panel) return;
  if (name === 'sources') { renderReportSources(reader); return; }
  if (name === 'review') { LibraryWorkspace.review(reader,panel); return; }
  var current = reader.report;
  var choices = BUILTIN_REPORTS.concat(window._reportFeed).filter(function(r) {
    return r.id !== current.id && (!r.status || r.status === 'ready') && (r.md || r.html);
  });
  if (baseline && !choices.some(function(r) { return r.id===baseline.id; })) choices.push(baseline);
  function related(r) {
    return r.title === current.title || (r.tags || []).some(function(t) { return (current.tags || []).includes(t); });
  }
  choices.sort(function(a,b) { return Number(related(b))-Number(related(a)) || (b.saved||0)-(a.saved||0); });
  LibraryWorkspace.previous(reader,panel,choices);
  var label = document.createElement('label');
  label.textContent = choices.length ? 'Compare with a loaded report ' : 'Load another report in the Library to compare editions.';
  panel.appendChild(label);
  if (!choices.length) return;
  var select = document.createElement('select'), output = document.createElement('div');
  select.add(new Option('Choose a report',''));
  choices.forEach(function(r,i) { select.add(new Option(reportEditionLabel(r),String(i))); });
  select.onchange = function() { compareReportWith(reader,choices[select.value],output); };
  label.appendChild(select);
  panel.appendChild(output);
  if (baseline) {
    select.value = String(choices.findIndex(function(r) { return r.id===baseline.id; }));
    compareReportWith(reader,baseline,output);
  }
}
