(function(root) {
  'use strict';
  function fresh() { return {picked:new Map(),reviews:{},open:false,busy:false,revision:0}; }
  var state = fresh();
  function el(id) { return document.getElementById('library-'+id); }
  function status(message) { el('status').textContent = message; }
  function get(id) { return getReportById(id) || state.picked.get(id); }
  function day() { return new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Manila'}); }
  function info(id) { return ReportQuestions.review(Object.hasOwn(state.reviews,id) ? state.reviews[id] : {}); }
  function label(status) { return ({current:'Still current',revised:'Revised',unresolved:'Unresolved'})[status] || ''; }
  function reset() {
    state = fresh();
    el('filter').value = '';
    el('query').value = '';
    el('results').replaceChildren();
    status('');
    controls();
  }
  function load() {
    var s = state;
    if (!s.loading && typeof root.fbLoadLibraryReviews === 'function') {
      s.loading = root.fbLoadLibraryReviews().then(function(items) {
        if (s !== state) return;
        s.reviews = Object.assign({},items || {},s.reviews);
        s.unavailable = false;
        paintResearchList();
      }).catch(function() {
        if (s !== state) return;
        s.unavailable = true;
        s.loading = null;
        setText('research-sub','Could not load reviews. Reopen Library to retry.');
      });
    }
    return s.loading;
  }
  function card(r) {
    var v = info(r.id), chosen = state.picked.has(r.id);
    var tags = [v.favourite ? '★ Favourite' : '',label(v.status),v.due ? (v.due <= day() ? 'Review due ' : 'Review ')+v.due : ''].filter(Boolean);
    return (tags.length ? '<div class="library-review-line">'+esc(tags.join(' · '))+'</div>' : '')+
      (state.open ? '<button type="button" class="tool-chip library-add" aria-pressed="'+chosen+'" '+(state.busy ? 'disabled' : '')+'>'+
        (chosen ? '✓ Selected' : '＋ Select report')+'</button>' : '');
  }
  function filter(rows) {
    var mode = el('filter').value;
    if (!mode) return rows;
    var today = day();
    var filtered = rows.filter(function(r) {
      var v = info(r.id);
      if (mode === 'favourite') return v.favourite;
      if (mode === 'due') return v.due && v.due <= today;
      if (mode === 'upcoming') return v.due && v.due > today;
      return v.status === mode;
    });
    if (mode === 'due' || mode === 'upcoming') filtered.sort(function(a,b) { return info(a.id).due.localeCompare(info(b.id).due); });
    return filtered;
  }
  function controls() {
    el('launch').setAttribute('aria-expanded',String(state.open));
    el('questions').hidden = !state.open;
    var picked = el('picked');
    picked.replaceChildren();
    var count = state.picked.size;
    picked.appendChild(document.createTextNode(count+' of '+ReportQuestions.maxReports+' selected'));
    state.picked.forEach(function(r,id) {
      var b = document.createElement('button');
      b.className = 'tool-chip';
      b.textContent = r.title+' ×';
      b.setAttribute('aria-label','Remove '+r.title);
      b.disabled = state.busy;
      b.onclick = function() { pick(id); };
      picked.appendChild(b);
    });
    el('query').disabled = el('clear').disabled = state.busy;
    el('preview').disabled = el('answer').disabled = state.busy || !count || el('query').value.trim().length < 3;
  }
  function edit() {
    state.revision++;
    el('results').replaceChildren();
    status('');
    controls();
  }
  function toggle() {
    state.open = !state.open;
    controls();
    paintResearchList();
    if (state.open) el('query').focus();
  }
  function pick(id) {
    if (state.busy) return;
    if (state.picked.has(id)) state.picked.delete(id);
    else {
      if (state.picked.size >= ReportQuestions.maxReports) { showToast('Choose up to five reports. Remove one to add another.','info'); return; }
      var report = getReportById(id);
      if (!report) return;
      state.picked.set(id,report);
    }
    edit();
    paintResearchList();
    var button = Array.from(document.querySelectorAll('#research-out [data-report]')).find(function(c) { return c.dataset.report === id; });
    if (button && button.querySelector('.library-add')) button.querySelector('.library-add').focus({preventScroll:true});
  }
  function clear() {
    if (state.busy) return;
    state.picked.clear();
    el('query').value = '';
    edit();
    paintResearchList();
  }
  function forget(id) {
    if (!state.picked.delete(id)) return;
    state.busy = false;
    edit();
  }
  function fromReader() {
    var r = reportSession.tools && reportSession.tools.report;
    if (!r || state.busy) return;
    if (!state.picked.has(r.id) && state.picked.size >= ReportQuestions.maxReports) {
      showToast('Remove a selected report before adding this one.','info'); return;
    }
    closeReport();
    state.picked.set(r.id,r);
    state.open = true;
    edit();
    paintResearchList();
    el('query').focus();
  }
  function sourceButton(row, isAnswer) {
    var box = document.createElement('div'), b = document.createElement('button');
    box.className = 'library-excerpt';
    var text = isAnswer ? row.excerpt : row.text;
    b.textContent = [isAnswer ? row.ref : '',row.title,row.heading,row.date].filter(Boolean).join(' · ')+' ↗';
    b.onclick = function() { openReport(row.appRef,false,row.sectionId,text); };
    box.appendChild(b);
    var quote = document.createElement('blockquote');
    quote.textContent = text;
    box.appendChild(quote);
    return box;
  }
  function preview() {
    if (el('preview').disabled) return;
    var rows = ReportQuestions.preview(Array.from(state.picked.keys(),get),el('query').value,ReportPassages.read);
    el('results').replaceChildren();
    state.picked.forEach(function(r,id) {
      var list = rows.filter(function(p) { return p.appRef === id; });
      var group = document.createElement('details'), summary = document.createElement('summary');
      summary.textContent = r.title+' · '+list.length+' passages'+(list.length && !list[0].score ? ' · No keyword match, showing opening passages' : '');
      group.appendChild(summary);
      group.open = state.picked.size === 1;
      list.forEach(function(row) { group.appendChild(sourceButton(row,false)); });
      el('results').appendChild(group);
    });
    status('Local preview · Up to four ranked passages per report. No AI request made.');
  }
  function renderAnswer(a,id) {
    var out = el('results');
    out.replaceChildren();
    var text = document.createElement('p');
    text.className = 'ask-text';
    text.textContent = a.answer;
    out.appendChild(text);
    if (a.not_found) {
      var gap = document.createElement('p');
      gap.textContent = a.not_found;
      out.appendChild(gap);
    }
    if ((a.unverified || []).length) {
      var warning = document.createElement('p');
      warning.className = 'ask-unverified';
      warning.textContent = askUnverifiedText(a);
      out.appendChild(warning);
    }
    a.sources.forEach(function(s) { out.appendChild(sourceButton(s,true)); });
    if (a.sources.length) {
      var save = document.createElement('button');
      save.className = 'btn-sec';
      save.textContent = 'Save answer to Evidence';
      save.onclick = function() {
        openEvidencePicker({id:'ask:'+id+':answer',source:'Ask',title:'Library · '+a.question,
          detail:askAnswerText(a),meta:'Selected reports · '+a.generatedAt.slice(0,10),page:'evidence',ref:id,reportRefs:a.sources});
      };
      out.appendChild(save);
      var draft = document.createElement('button');
      draft.className = 'btn-sec';
      draft.textContent = 'Draft decision';
      draft.onclick = function() {
        openDecisionFromInsight({title:a.question,source:'ask',label:'Ask my Library · '+a.generatedAt.slice(0,10),
          detail:askAnswerText(a),reportRefs:a.sources});
      };
      out.appendChild(draft);
    }
  }
  async function answer() {
    if (state.busy || el('answer').disabled || root.daybookMember || !root.fbIsDaybookOwner?.()) return;
    var ids = Array.from(state.picked.keys()), q = el('query').value.trim();
    if (!confirm('Use one paid Ask Daybook attempt to answer from '+ids.length+' selected report'+(ids.length===1?'':'s')+'? Claude will receive your question and ranked passages with their source details. No web search.')) return;
    var s = state, version = ++s.revision, uid = root._firebaseUid;
    function current() { return s === state && version === s.revision && uid === root._firebaseUid; }
    s.busy = true;
    controls();
    paintResearchList();
    status('Reading the selected reports…');
    try {
      var result = await root.fbAskResearchLibrary(q,ids);
      if (!current()) return;
      var a = result.answer;
      if (JSON.stringify(a.libraryReports.map(function(r){return r.id;})) !== JSON.stringify(ids) ||
          a.sources.some(function(src) { return !ids.includes(src.appRef); })) throw Error('Unexpected report selection.');
      _askAnswers[result.id] = a;
      paintAskHistory();
      renderAnswer(a,result.id);
      status('AI answer · '+a.looked_up+' passages considered. Check the quoted text below. Saved in Earlier questions.');
    } catch (err) {
      if (current()) status(err.message || 'Could not answer. Check Earlier questions before retrying.');
    } finally {
      if (current()) { s.busy = false; controls(); paintResearchList(); }
    }
  }

  function rememberLink(id,previousId) {
    state.reviews[id] = {previousId:previousId};
  }
  function detach() {
    reportSession.edition = null;
    document.getElementById('gen-edition').hidden = true;
    setText('gen-original','');
  }
  function newEdition() {
    var r = reportSession.tools?.report;
    if (!r || !root.fbIsDaybookOwner?.() || root.daybookMember) return;
    var box = document.getElementById('research-gen');
    if (box.inert) { showToast('A research request is starting.','info'); return; }
    var topic = document.getElementById('gen-topic');
    if (topic.value.trim() && !confirm('Replace the unsent research topic with a new edition draft?')) return;
    closeReport();
    reportSession.edition = {id:r.id,label:reportEditionLabel(r)};
    setText('gen-original','New edition of '+reportSession.edition.label);
    document.getElementById('gen-edition').hidden = false;
    document.getElementById('research-import').style.display = 'none';
    document.querySelectorAll('.research-preset-row .filter-chip').forEach(function(b) { b.classList.remove('active'); });
    document.getElementById('gen-premium').checked = false;
    updateGenCost();
    topic.value = (r.requestTopic || 'Research the latest developments in '+r.title+'. Include current figures, dates and sources.').slice(0,4000);
    box.style.display = 'block';
    topic.focus();
    box.scrollIntoView({block:'start'});
  }
  function decisionSources(refs) {
    var rows = EvidenceSetsCore.reportReferences(refs);
    if (!rows.length) return '';
    return '<details class="decision-research"><summary>Research behind this decision ('+rows.length+')</summary>'+
      rows.map(function(row) {
        var title = [row.ref,row.title || row.appRef,row.date].filter(Boolean).join(' · ');
        return '<button type="button" class="tool-chip" data-report-ref="'+esc(row.appRef)+'" data-heading="'+esc(row.sectionId)+
          '" onclick="LibraryWorkspace.openDecisionReport(this)">Open '+esc(title)+' ↗</button><blockquote>'+esc(row.excerpt)+'</blockquote>';
      }).join('')+'</details>';
  }
  function openDecisionReport(button) {
    var data = button.dataset;
    switchPage('research',document.querySelector('.ntab[data-page="research"]'));
    openReport(data.reportRef,'decision',data.heading,button.nextElementSibling.textContent);
  }
  function draftDecision(reader,fields) {
    var r = reader.report, part = reader.index.parts[reader.slot];
    var item = ReportPassages.evidence(r,reader.index,part.id ? part : null,'',reader.target===part.id ? reader.excerpt : '');
    var detail = [fields.conclusion.value.trim(),item.detail].filter(Boolean).join('\n\n');
    expandReport(false);
    openDecisionFromInsight({title:item.title,source:'evidence',detail:detail,reviewDate:fields.due.value,
      label:reportEditionLabel(r),url:item.url,reportRefs:[{appRef:r.id,sectionId:item.sectionId,title:item.title,
        date:r.dateLabel || item.meta,excerpt:item.detail}]});
  }
  async function conclusions(before,after,box) {
    var s = state;
    await load();
    if (s!==state || !box.isConnected) return;
    if (s.unavailable) { box.textContent = 'Saved conclusions unavailable.'; return; }
    var notes = [before,after].map(function(r) {
      var v = info(r.id);
      return [label(v.status),v.conclusion].filter(Boolean).join(' · ');
    });
    if (notes.some(Boolean)) box.innerHTML = '<strong>My saved conclusions</strong><div class="report-pair">'+
      notes.map(function(note) { return '<p>'+esc(note || 'No conclusion saved')+'</p>'; }).join('')+'</div>';
  }
  async function review(reader,panel) {
    var s = state, r = reader.report;
    function current() { return state===s && reportSession.tools===reader && reader.panel==='review'; }
    panel.textContent = 'Loading review…';
    await load();
    if (!current()) return;
    if (s.unavailable) { panel.textContent = 'Review unavailable. Close and reopen Review to retry.'; return; }
    var v = info(r.id);
    panel.innerHTML = '<form id="report-review"><strong>My review</strong>'+
      '<label><input type="checkbox" name="favourite"> Favourite</label>'+
      '<label>Conclusion status <select name="status"><option value="">Unreviewed</option><option value="current">Still current</option><option value="revised">Revised</option><option value="unresolved">Unresolved</option></select></label>'+
      '<label>My conclusion<textarea name="conclusion" rows="2" maxlength="800" class="research-input" placeholder="What changed or still needs checking?"></textarea></label>'+
      '<label>Review on <input name="due" type="date" class="research-input"></label>'+
      '<label>Previous edition <select name="previousId"><option value="">No linked edition</option></select></label>'+
      '<button class="btn-sec" type="submit">Save review</button> <span role="status"></span>'+
      '<p>Draft a decision with this conclusion, review date and the selected section. Save the review separately to keep your edits here.</p>'+
      '<button class="btn-sec" type="button" id="report-draft">Draft decision</button></form>';
    var form = panel.querySelector('form'), fields = form.elements;
    form.querySelector('#report-draft').onclick = function() { draftDecision(reader,fields); };
    var choices = BUILTIN_REPORTS.concat(root._reportFeed).filter(function(item) {
      return item.id!==r.id && (!item.status || item.status==='ready');
    });
    choices.forEach(function(item) { fields.previousId.add(new Option(reportEditionLabel(item),item.id)); });
    if (v.previousId && !choices.some(function(item) { return item.id===v.previousId; })) {
      fields.previousId.add(new Option('Linked edition outside this page',v.previousId));
    }
    fields.favourite.checked = v.favourite;
    ['status','conclusion','due','previousId'].forEach(function(k) { fields[k].value = v[k]; });
    form.onsubmit = async function(e) {
      e.preventDefault();
      var out = form.querySelector('[role=status]'), button = form.querySelector('button');
      if (button.disabled) return;
      var entry = ReportQuestions.review({...Object.fromEntries(new FormData(form)),favourite:fields.favourite.checked});
      if (ReportQuestions.linksBack(s.reviews,r.id,entry.previousId)) {
        out.textContent = 'Choose a previous edition that does not link back to this one.'; return;
      }
      button.disabled = true;
      out.textContent = 'Saving…';
      try {
        await root.fbSaveLibraryReview(r.id,entry);
        if (s !== state) return;
        s.reviews[r.id] = entry;
        paintResearchList();
        if (current()) out.textContent = 'Review saved.';
      } catch (_) {
        if (current()) out.textContent = 'Review not saved. Try again.';
      } finally { button.disabled = false; }
    };
  }
  async function previous(reader,panel,choices) {
    await load();
    if (reportSession.tools!==reader || reader.panel!=='compare') return;
    var next = choices.filter(function(r) { return info(r.id).previousId===reader.report.id; });
    next.forEach(function(later) {
      var button = document.createElement('button');
      button.className = 'tool-chip';
      button.textContent = 'Open next edition · '+reportEditionLabel(later);
      button.onclick = async function() {
        var original = reader.report, session = reportSession;
        await openReport(later.id,false);
        if (session!==reportSession || reportSession.tools?.report.id!==later.id) return;
        toggleReportPanel('compare',original);
      };
      panel.prepend(button);
    });
    var id = info(reader.report.id).previousId;
    if (!id) return;
    var prior = choices.find(function(r) {return r.id===id;});
    var box = document.createElement('div');
    panel.prepend(box);
    box.textContent = 'Loading previous edition…';
    try {
      if (!prior) prior = await root.fbLoadReportById(id);
      if (!prior || prior.status && prior.status!=='ready') throw Error();
      if (reportSession.tools!==reader || reader.panel!=='compare' || !box.isConnected) return;
      var button = document.createElement('button');
      button.className = 'tool-chip';
      button.textContent = 'Compare with previous · '+reportEditionLabel(prior);
      button.onclick = function() {
        var select = panel.querySelector('select'), output = panel.lastElementChild;
        if (!select) {
          panel.replaceChildren(box);
          output = document.createElement('div');
          panel.appendChild(output);
        } else {
          if (!choices.includes(prior)) select.add(new Option(reportEditionLabel(prior),String(choices.push(prior)-1)));
          select.value = String(choices.indexOf(prior));
        }
        compareReportWith(reader,prior,output);
      };
      box.replaceChildren(button);
    } catch (_) { box.textContent = 'Linked edition unavailable. The saved review is unchanged.'; }
  }
  root.LibraryWorkspace = {newEdition:newEdition,detach:detach,rememberLink:rememberLink,
    decisionSources:decisionSources,openDecisionReport:openDecisionReport,conclusions:conclusions,
    toggle:toggle,load:load,filter:filter,card:card,reset:reset,clear:clear,edit:edit,
    pick:pick,forget:forget,preview:preview,answer:answer,fromReader:fromReader,review:review,previous:previous};
})(typeof window !== 'undefined' ? window : globalThis);
