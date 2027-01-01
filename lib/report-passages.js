// A report remains one record in Search. Its headings, excerpts and citations
// are indexed locally only when a matching card or the reader needs them.
(function(root) {
  'use strict';
  var cache = new WeakMap();
  function flat(value) { return String(value || '').replace(/\s+/g,' ').trim(); }
  function norm(value) { return root.IntelligenceSearchCore.normalized(value); }
  function clip(text, limit) {
    text = flat(text);
    if (text.length <= limit) return text;
    return text.slice(0,limit-1).replace(/\s+\S*$/,'')+'…';
  }
  function snippet(text, at, size) {
    text = flat(text);
    if (text.length <= size) return text;
    var start = Math.max(0,Math.min(text.length-size,at-Math.floor(size/3)));
    var boundary = text.lastIndexOf('. ',at);
    if (boundary >= start && boundary < at) start = boundary+2;
    var part = text.slice(start);
    return (start ? '…' : '')+clip(part,size-(start ? 1 : 0));
  }
  function webUrl(value) {
    if (typeof value !== 'string' || !/^https?:\/\//i.test(value) || value.length>600) return '';
    try {
      var url = new URL(value);
      return !url.username && !url.password && url.href.length<=600 ? url.href : '';
    } catch (_) { return ''; }
  }
  function sourceList(values) {
    var result = [], seen = new Set();
    (Array.isArray(values) ? values : []).forEach(function(v) {
      var url = webUrl(v && v.url);
      if (!url || seen.has(url)) return;
      seen.add(url);
      result.push({url:url,title:clip(v.title,160) || new URL(url).hostname,context:clip(v.context,160)});
    });
    return result;
  }
  function newPart(title, counts) {
    var slug = norm(title).replace(/[^\p{L}\p{N}]+/gu,'-').slice(0,66).replace(/^-|-$/g,'') || 'section';
    var occurrence = (counts.get(slug) || 0)+1;
    counts.set(slug,occurrence);
    return {id:title ? slug+'-'+occurrence : '', title:clip(title,140), text:'', sources:[]};
  }
  function build(blocks, citations) {
    var counts = new Map(), part = newPart('',counts), parts = [part], links = [];
    blocks.forEach(function(block) {
      if (block.heading) {
        part = newPart(block.heading,counts);
        parts.push(part);
      }
      if (block.text) part.text += ' '+block.text;
      if (block.url) { part.sources.push(block); links.push(block); }
    });
    parts.forEach(function(p) {
      p.text = flat(p.text).replace(/\s+([.,;:!?])/g,'$1');
      p.search = norm(p.title+' '+p.text);
    });
    // Only associate an annotation with a section when its surrounding text
    // occurs in exactly one section. Unmatched links remain report-level.
    (Array.isArray(citations) ? citations : []).forEach(function(c) {
      if (!c || !webUrl(c.url)) return;
      var cue = norm(c.context);
      var matches = cue.length >= 12 ? parts.filter(function(p) { return p.search.includes(cue); }) : [];
      if (matches.length === 1) matches[0].sources.push(c);
      links.push(c);
    });
    parts.forEach(function(p) { p.sources = sourceList(p.sources); });
    return {parts:parts,sources:sourceList(links)};
  }

  function read(report) {
    var saved = cache.get(report);
    if (saved && saved.md === report.md && saved.html === report.html && saved.citations === report.citations) return saved.index;
    var md = report.format === 'md', built = !!report.builtin;
    var template = document.createElement('template');
    // Template content is inert. Never attach these nodes to the app document.
    template.innerHTML = md ? root.marked.parse(root.stripCites(root.IntelligenceSearchCore.parseFrontMatter(report.md).body),
      {gfm:true,breaks:false}) : report.html || '';
    var content = template.content;
    if (built) content = content.querySelector('article') || content;
    content.querySelectorAll('script,style,link,title,template,iframe,object,button,form,svg,noscript,nav,[hidden]').forEach(function(el) { el.remove(); });
    if (md) { var first = content.querySelector('h1'); if (first) first.remove(); }
    var blocks = [];
    function walk(node) {
      if (node.nodeType === 3) { blocks.push({text:node.nodeValue}); return; }
      if (node.nodeType !== 1 && node.nodeType !== 11) return;
      if (/^H[1-6]$/.test(node.tagName) && flat(node.textContent)) {
        blocks.push({heading:flat(node.textContent)});
        node.querySelectorAll('a[href]').forEach(addLink);
        return;
      }
      if (node.tagName === 'A') addLink(node);
      node.childNodes.forEach(walk);
    }
    function addLink(a) {
      var url = webUrl(a.getAttribute('href'));
      if (url) blocks.push({url:url,title:flat(a.textContent),context:clip(a.parentElement && a.parentElement.textContent,160)});
    }
    walk(content);
    var index = build(blocks,report.citations);
    cache.set(report,{md:report.md,html:report.html,citations:report.citations,index:index});
    return index;
  }

  function matches(index, query) {
    var q = norm(query), words = q.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    if (q.length < 2 || !words.length) return [];
    var hits = [];
    index.parts.forEach(function(p) {
      if (!words.every(function(w) { return p.search.includes(w); })) return;
      var heading = norm(p.title), body = norm(p.text), at = body.indexOf(q);
      var score = heading === q ? 4 : heading.includes(q) ? 3 : at >= 0 ? 2 : 1;
      var position = at >= 0 ? at : Math.max(0,body.indexOf(words.find(function(w) { return body.includes(w); }) || ''));
      hits.push({id:p.id,title:p.title,score:score,excerpt:snippet(p.text,position,220),detail:snippet(p.text,position,420)});
    });
    return hits.sort(function(a,b) { return b.score-a.score; });
  }

  // Compare occurrences within each heading. Separate lists avoid claiming
  // that the nth amount in a rewrite measures the same thing as the old nth.
  var month = '(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)';
  var datePattern = String.raw`\b(?:\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{1,2} MONTH(?:,? \d{4})?|MONTH (?:\d{1,2},? )?\d{4})\b`.replace(/MONTH/g,month);
  var amountPattern = /(?:[-+−] *)?(?:(?:US\$|A\$|[$₱€£]|PHP|AUD|USD|EUR|GBP) *)?\d+(?:[,.]\d+)*(?: *(?:%|(?:million|billion|trillion|thousand|bn|bps|percent|days?|hours?|months?|years?|units?|km|kg|m|k)\b))?/;
  var values = new RegExp('('+datePattern+')|'+amountPattern.source,'gi');
  function readings(text) {
    var map = new Map();
    for (var match of text.matchAll(values)) {
      var key = match[0].toLowerCase();
      var value = map.get(key);
      if (!value) {
        value = {label:match[0],at:match.index,count:0};
        map.set(key,value);
      }
      value.count++;
    }
    return map;
  }
  function differences(text, own, other) {
    var items = [], total = 0;
    own.forEach(function(v,key) {
      var count = v.count - (other.get(key)?.count || 0);
      if (count <= 0) return;
      total++;
      if (items.length < 12) {
        var start = Math.max(0,v.at-44), end = v.at+v.label.length+50;
        items.push({label:v.label,count:count,context:(start?'…':'')+text.slice(start,end)+(end<text.length?'…':'')});
      }
    });
    return {items:items,total:total};
  }
  function compare(before, after) {
    var old = new Map(before.parts.map(function(p) { return [p.id,p]; })), changes = [];
    after.parts.forEach(function(p) {
      var prev = old.get(p.id);
      old.delete(p.id);
      if (!prev) { changes.push({kind:'Added',id:p.id,title:p.title,after:clip(p.text,300)}); return; }
      if (prev.text === p.text && prev.title === p.title) return;
      var i = 0;
      while (i<prev.text.length && prev.text[i]===p.text[i]) i++;
      var left = readings(prev.text), right = readings(p.text);
      changes.push({kind:'Changed',id:p.id,title:p.title || 'Opening text',before:snippet(prev.text,i,300),after:snippet(p.text,i,300),
        removedValues:differences(prev.text,left,right),addedValues:differences(p.text,right,left)});
    });
    old.forEach(function(p) { changes.push({kind:'Removed',id:p.id,title:p.title,before:clip(p.text,300)}); });
    function extra(a,b) {
      var urls = new Set(b.sources.map(function(s) { return s.url; }));
      return a.sources.filter(function(s) { return !urls.has(s.url); });
    }
    return {changes:changes,added:extra(after,before),removed:extra(before,after)};
  }

  function evidence(report, index, part, selection, excerpt) {
    var section = part && part.id || '', title = part && part.title || '';
    var id = 'report:'+report.id;
    if (section) id += ':section:'+section;
    if (selection) {
      // Compact deterministic identity allows two selections in one section.
      var hash = 0;
      for (var i=0;i<selection.length;i++) hash = (Math.imul(hash,31)+selection.charCodeAt(i))>>>0;
      id += ':selection:'+hash.toString(36);
    }
    var sources = part ? part.sources : index.sources;
    var detail = selection || excerpt || (part ? part.text || part.title : report.dek || index.parts.find(function(p){return p.text;})?.text);
    return {id:id,source:'Research',page:'research',ref:report.id,sectionId:section,
      title:clip((title ? title+' · ' : selection ? 'Selection · ' : '')+report.title,220),detail:clip(detail,420),
      meta:clip([report.dateLabel,(report.tags || []).join(' · ')].filter(Boolean).join(' · '),140),
      url:sources.length === 1 ? sources[0].url : '',sources:sources};
  }
  root.ReportPassages = {build:build,read:read,matches:matches,compare:compare,evidence:evidence,webUrl:webUrl,clip:clip};
  if (typeof module !== 'undefined' && module.exports) module.exports = root.ReportPassages;
})(typeof globalThis !== 'undefined' ? globalThis : this);
