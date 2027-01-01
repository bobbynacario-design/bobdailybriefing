// Shared by the instant Library preview and the server's private, report-only
// question path. Split long sections before ranking so later findings compete.
(function(root) {
  'use strict';
  var MAX_REPORTS = 5, PASSAGES_PER_REPORT = 4, LENGTH = 1100;
  var stop = new Set('what when where which who why how the are was were does did would could should can for from into with and this that have has been these those about our any their its please report reports compare summarize summarise between across'.split(' '));
  function words(text) {
    return root.IntelligenceSearchCore.normalized(text).match(/[\p{L}\p{N}]+/gu) || [];
  }
  function rank(passages, question) {
    var terms = Array.from(new Set(words(question).filter(function(w) {
      return !stop.has(w) && (w.length > 1 || /^\d$/.test(w));
    })));
    var candidates = [];
    passages.parts.forEach(function(part) {
      var heading = new Set(words(part.title));
      var body = part.text;
      for (var start = 0;start < body.length;) {
        var end = Math.min(start+LENGTH,body.length);
        if (end < body.length) {
          var boundary = body.lastIndexOf(' ',end);
          if (boundary > start+LENGTH/2) end = boundary;
        }
        var text = body.slice(start,end).trim();
        var tokens = new Set(words(text));
        var score = terms.reduce(function(sum,t) {
          return sum+(heading.has(t)?3:0)+(tokens.has(t)?2:0);
        },0);
        if (text) candidates.push({sectionId:part.id,heading:part.title,text:text,score:score});
        if (end === body.length) break;
        var next = body.indexOf(' ',end-120);
        start = next >= 0 && next < end ? next+1 : end;
      }
    });
    candidates.sort(function(a,b) { return b.score-a.score; });
    // Prefer distinct sections on a tie. Broad questions still get coverage
    // when a document does not use the question's vocabulary.
    var seen = new Set(), best = [], other = [];
    candidates.forEach(function(c) {
      var key = c.score+'|'+c.sectionId;
      (seen.has(key) ? other : best).push(c);
      seen.add(key);
    });
    return best.concat(other).sort(function(a,b) { return b.score-a.score; }).slice(0,PASSAGES_PER_REPORT);
  }
  function preview(reports, question, read) {
    var rows = [];
    reports.forEach(function(report) {
      rank(read(report),question).forEach(function(p) {
        rows.push(Object.assign({},p,{ref:'S'+(rows.length+1),appRef:report.id,
          title:String(report.title || 'Untitled report').slice(0,180),date:String(report.dateLabel || '').slice(0,64)}));
      });
    });
    return rows;
  }
  function review(raw) {
    raw = raw || {};
    var day = String(raw.due || '');
    return {favourite:raw.favourite === true,
      status:['current','revised','unresolved'].includes(raw.status) ? raw.status : '',
      conclusion:String(raw.conclusion || '').trim().slice(0,800),
      due:/^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0,10) === day ? day : '',
      previousId:String(raw.previousId || '').slice(0,160)};
  }
  function linksBack(reviews, id, previousId) {
    var seen = new Set([id]);
    while (previousId) {
      if (seen.has(previousId)) return true;
      seen.add(previousId);
      previousId = Object.hasOwn(reviews,previousId) && reviews[previousId].previousId;
    }
    return false;
  }
  var api = {rank:rank,preview:preview,review:review,linksBack:linksBack,maxReports:MAX_REPORTS};
  root.ReportQuestions = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
