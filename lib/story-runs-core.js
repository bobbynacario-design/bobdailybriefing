(function(root) {
  'use strict';
  // New, Day N or Seen: how a briefing story stands against the briefings
  // before it, and the "seen before" line (2 Dec 2026, Bob's pick). Pure: the
  // app hands it the briefing on screen and the archive it already loaded.
  //
  // Day N counts briefings in a row, as since Sep 2026. Seen covers what Day N
  // missed: a story that skips a day and comes back inside two weeks. From 18
  // Nov to 2 Dec 2026, 12 of 147 stories repeated one from the previous 14
  // days and only one of them ran on consecutive days, so 11 were badged New,
  // five of them word for word ("Cyclone pool data sheds light on small claim
  // costs", 17 and 26 Nov).
  //
  // The line names the briefing(s) it was in, the earlier headline, and which
  // figures are new since the last time (or says there are none). Figures are
  // compared as text; nothing is inferred and no model is asked.
  var WINDOW_DAYS = 14, DAY = 86400000;
  var STOP = ['the','and','for','with','after','over','from','into','amid','says','say','its','are','was','has','have','will','than','that','this','new','more','but','not','who','what','how','why','out','off','per','update'];
  var DAYS = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  var MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

  // Content words of a headline, once each. "Update:" (the briefing's own mark
  // for a story it re-runs) is not a word of the story.
  function words(headline) {
    return String(headline || '').toLowerCase().replace(/^\s*update\s*:\s*/, '').replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(function(word, index, all) {
      return word.length > 2 && STOP.indexOf(word) < 0 && all.indexOf(word) === index;
    });
  }
  function linkKey(url) {
    return String(url || '').trim().toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/[?#].*$/, '').replace(/\/+$/, '');
  }
  // Two headlines are the same story when they share at least two content
  // words and 60% of the shorter one's (the model rewords a running story).
  function sameByWords(a, b) {
    var wa = words(a && a.headline), wb = words(b && b.headline);
    if (!wa.length || !wb.length) return false;
    var shared = wa.filter(function(word) { return wb.indexOf(word) >= 0; }).length;
    return shared >= 2 && shared / Math.min(wa.length, wb.length) >= 0.6;
  }
  // Day to day a shared link also counts. Further back it does not: notice and
  // release-note pages carry a different item under the same link (AEMO's
  // outage list put two different outages, 24 and 27 Nov, on one link).
  function sameStory(a, b) {
    var ua = linkKey(a && a.url), ub = linkKey(b && b.url);
    return !!(ua && ua === ub) || sameByWords(a, b);
  }
  function when(date, saved) {
    var at = Date.parse(date || '');
    if (!isNaN(at)) return at;
    at = typeof saved === 'number' ? saved : Date.parse(saved || '');
    return isNaN(at) ? 0 : at;
  }
  function stories(data) {
    var out = [];
    Object.keys(data && data.sections || {}).forEach(function(section) {
      if (section === 'watch') return;
      (data.sections[section] || []).forEach(function(story, index) { if (story && story.headline) out.push({section:section, index:index, story:story}); });
    });
    return out;
  }
  function shortDay(at) {
    var d = new Date(at);
    return isNaN(d.getTime()) ? '' : DAYS[d.getDay()] + ' ' + d.getDate() + ' ' + MONTHS[d.getMonth()];
  }

  // Figures in a story: amounts, percentages, quantities with a unit, and bare
  // numbers from 100 up. Without a currency or unit, a year or a number under
  // 100 is not a figure ("Nov. 22", "5 p.m.", "October 28-29").
  // An amount keeps its scale: "$3b" and "P2B" were read as "$3" and "P2"
  // until 7 Dec 2026, so a headline's "$3b" showed as a new figure "$3".
  var FIGURE = /(?:US\$|A\$|NZ\$|\$|₱|\bP(?=\d))?\d[\d,]*(?:\.\d+)?(?:\s?[–-]\s?\d[\d,]*(?:\.\d+)?)?(?:\s?(?:%|per\s?cent\b|bps\b|basis points\b|MW\b|GW\b|MWh\b|GWh\b|kWh\b|kV\b|bn\b|b\b|billion\b|tn\b|trillion\b|mn\b|m\b|million\b|k\b|thousand\b|km\b|litres?\b|days?\b|weeks?\b|months?\b|hours?\b|tonnes?\b))?/gi;
  var CURRENCY = /^(?:us\$|a\$|nz\$|\$|p)/;
  function figureKey(text) {
    var key = String(text).toLowerCase().replace(/₱/g, 'p').replace(/per\s?cent/g, '%').replace(/[–]/g, '-').replace(/[\s,]/g, '')
      .replace(/(litre|day|week|month|hour|tonne)s$/, '$1');
    // One spelling per scale: $3b, $3bn and $3 billion are one figure. A bare
    // "5m" may be metres, so m is millions only after a currency.
    key = key.replace(/(\d)(?:billion|bn|b)$/, '$1bn').replace(/(\d)(?:trillion|tn)$/, '$1tn').replace(/(\d)(?:thousand|k)$/, '$1k')
      .replace(/(\d)(?:million|mn)$/, '$1mn');
    return CURRENCY.test(key) ? key.replace(/(\d)m$/, '$1mn') : key;
  }
  // A single value's parts, or null for a range: {pre: currency, value,
  // places: decimals written, unit}.
  function figureParts(key) {
    var m = /^(us\$|a\$|nz\$|\$|p)?(\d+(?:\.(\d+))?)([a-z%]*)$/.exec(key);
    return m ? {pre: m[1] || '', value: Number(m[2]), places: m[3] ? m[3].length : 0, unit: m[4]} : null;
  }
  // "$3b" in a headline over "$3.13 billion" in the body: the same amount,
  // rounded. Same currency and scale, and the more exact one rounds to it.
  function roundsTo(rough, exact) {
    var a = figureParts(rough.key), b = figureParts(exact.key);
    return !!(a && b && a.pre === b.pre && a.unit === b.unit && b.places > a.places &&
      Number(b.value.toFixed(a.places)) === a.value);
  }
  function figures(text) {
    var out = [], keys = [];
    (String(text || '').match(FIGURE) || []).forEach(function(raw) {
      var figure = raw.trim().replace(/[.,]$/, '');
      var marked = /^(?:US\$|A\$|NZ\$|\$|₱|P)/i.test(figure) || /[a-z%]$/i.test(figure);
      if (!marked && figure.replace(/,/g, '').split(/\s?[–-]\s?/).every(function(n) { return /^\d+$/.test(n) && (Number(n) < 100 || /^(19|20)\d\d$/.test(n)); })) return;
      var key = figureKey(figure);
      if (keys.indexOf(key) >= 0) return;
      keys.push(key); out.push({text:figure, key:key});
    });
    // A rounded figure the story also gives exactly is that figure, once.
    return out.filter(function(f) { return !out.some(function(g) { return g !== f && roundsTo(f, g); }); });
  }
  // Figures in the story now that were not in it then, and the reverse.
  function figureChange(now, then) {
    var a = figures(now), b = figures(then);
    var inB = b.map(function(f) { return f.key; }), inA = a.map(function(f) { return f.key; });
    return {
      added: a.filter(function(f) { return inB.indexOf(f.key) < 0; }).map(function(f) { return f.text; }),
      gone: b.filter(function(f) { return inA.indexOf(f.key) < 0; }).map(function(f) { return f.text; })
    };
  }
  function storyText(story) { return String(story && story.headline || '') + ' \n ' + String(story && story.body || ''); }

  // {"section:index": {days, seen, mentions}} for the briefing on screen.
  //   days      its briefings in a row, today's included (1 = not in the last one)
  //   seen      the dates of those earlier briefings in a row
  //   mentions  every earlier briefing in the last two weeks that carried it,
  //             newest first: {label, when, story}
  // Nothing is marked when there is no earlier briefing to compare with.
  function storyRuns(current, history, options) {
    var windowDays = options && options.windowDays || WINDOW_DAYS;
    var runs = {}, label = String(current && current.date || ''), now = when(label, null) || Date.now(), labels = {};
    var earlier = (history || []).filter(function(entry) { return entry && entry.data && entry.data.sections && String(entry.data.date || '') !== label; })
      .map(function(entry) { return {when:when(entry.data.date, entry.saved), label:String(entry.data.date || entry.key || ''), stories:stories(entry.data).map(function(item) { return item.story; })}; })
      .filter(function(entry) { return entry.when && entry.when < now; })
      .sort(function(a, b) { return b.when - a.when; })
      .filter(function(entry) { if (labels[entry.label]) return false; labels[entry.label] = true; return true; });
    if (!earlier.length) return runs;
    stories(current).forEach(function(item) {
      var seen = [], mentions = [];
      for (var i = 0; i < earlier.length && earlier[i].stories.some(function(other) { return sameStory(item.story, other); }); i++) seen.push(earlier[i].label);
      earlier.forEach(function(entry, index) {
        if (now - entry.when > windowDays * DAY) return;
        var match = null;
        entry.stories.some(function(other) { if (index < seen.length ? sameStory(item.story, other) : sameByWords(item.story, other)) { match = other; return true; } return false; });
        if (match) mentions.push({label:entry.label, when:entry.when, story:match});
      });
      runs[item.section + ':' + item.index] = {days:seen.length + 1, seen:seen, mentions:mentions};
    });
    return runs;
  }

  // The badge: New, Day N, or Seen <day> for a story back after a gap.
  function badge(run) {
    if (!run) return null;
    if (run.days > 1) return {text:'Day ' + run.days, kind:'run', title:'Also in: ' + run.seen.join(' · ')};
    if (run.mentions && run.mentions.length) return {text:'Seen ' + shortDay(run.mentions[0].when).replace(/^\w+ /, ''), kind:'seen', title:'Not in the previous briefing; in: ' + run.mentions.map(function(m) { return m.label; }).join(' · ')};
    return {text:'New', kind:'new', title:'Not in the previous briefing'};
  }

  // The line under a story that was in an earlier briefing in the last two
  // weeks, compared with the last time it was:
  //   In your briefing Sat 28 Nov: “BSP projects November inflation at 7.2–8.2%”.
  //   New figures: 7.6% (then 7.2–8.2%).
  // Up to three dates are named, newest first; the figures named are capped
  // at four new and three earlier.
  function seenLine(run, story) {
    if (!run || !run.mentions || !run.mentions.length) return null;
    var last = run.mentions[0], change = figureChange(storyText(story), storyText(last.story));
    var dates = run.mentions.slice(0, 3).map(function(m) { return shortDay(m.when); });
    var more = run.mentions.length > 3 ? ' and ' + (run.mentions.length - 3) + ' more' : '';
    var lead = 'In your briefing ' + dates.join(', ') + more;
    var sameHeadline = words(story && story.headline).join(' ') === words(last.story.headline).join(' ');
    var figuresText = change.added.length
      ? 'New figures: ' + change.added.slice(0, 4).join(', ') + (change.gone.length ? ' (then ' + change.gone.slice(0, 3).join(', ') + ')' : '') + '.'
      : 'No new figures since then.';
    return {
      lead: lead, headline: last.story.headline, sameHeadline: sameHeadline, added: change.added, gone: change.gone, figures: figuresText,
      text: lead + (sameHeadline ? ', with the same headline. ' : ': “' + last.story.headline + '”. ') + figuresText
    };
  }

  root.StoryRunsCore = {WINDOW_DAYS:WINDOW_DAYS, words:words, linkKey:linkKey, sameByWords:sameByWords, sameStory:sameStory, when:when, stories:stories,
    shortDay:shortDay, figures:figures, figureChange:figureChange, storyRuns:storyRuns, badge:badge, seenLine:seenLine};
  if (typeof module !== 'undefined' && module.exports) module.exports = root.StoryRunsCore;
})(typeof globalThis !== 'undefined' ? globalThis : this);
