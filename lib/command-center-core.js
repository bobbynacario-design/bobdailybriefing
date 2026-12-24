(function (root) {
  'use strict';

  function arr(value) { return Array.isArray(value) ? value : []; }
  function num(value, fallback) {
    var parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : (fallback == null ? 0 : fallback);
  }
  function text(value) { return String(value == null ? '' : value).trim(); }
  function time(value) {
    if (value == null) return null;
    var parsed = typeof value === 'number' ? value : Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  function clamp(value, low, high) { return Math.max(low, Math.min(high, value)); }

  function relevance(story) {
    var level = text(story && story.relevance_level).toLowerCase();
    if (level === 'medium') level = 'med';
    if (['high', 'med', 'low', 'none'].indexOf(level) >= 0) return level;
    var body = text(story && story.relevance).toLowerCase();
    if (!body || body.indexOf('no direct relevance') >= 0) return 'none';
    if (/claim|forensic|insurance|interruption|consulting|audit|reinsurance|catastrophe|bsp|supply chain|outage|typhoon|flood/.test(body)) return 'high';
    if (/market|economy|inflation|trade|rate|currency|weather|technology/.test(body)) return 'med';
    return 'low';
  }

  function addBriefing(items, briefing) {
    var sections = briefing && briefing.sections || {};
    Object.keys(sections).forEach(function (section) {
      arr(sections[section]).forEach(function (story, index) {
        var level = relevance(story);
        if (level !== 'high' && level !== 'med') return;
        items.push({
          id: 'briefing-' + section + '-' + index,
          source: 'Briefing', kind: 'intelligence', page: 'today',
          title: text(story.headline) || 'Briefing item',
          detail: text(story.relevance) || text(story.summary) || text(story.source),
          score: level === 'high' ? 90 : 68,
          urgency: 'monitor',
          confidence: story.grounded === true && /^https?:\/\//i.test(text(story.url)) ? 'medium' : 'low',
          basis: level === 'high' ? 'High-relevance briefing item' : 'Medium-relevance briefing item'
        });
      });
    });
  }

  function addRadar(items, radar) {
    arr(radar && radar.signals).filter(function (signal) {
      return signal && (signal.status === 'confirmed' || signal.status === 'forming');
    }).map(function (signal) {
      var rank = num(signal.score) + (signal.status === 'confirmed' ? 10 : 0) + clamp(num(signal.relStrength20d), -10, 12) * 0.4;
      return {signal: signal, rank: rank};
    }).sort(function (a, b) { return b.rank - a.rank; }).slice(0, 6).forEach(function (row) {
      var signal = row.signal;
      items.push({
        id: 'radar-' + text(signal.symbol),
        source: 'Radar', kind: 'market', page: 'radar',
        title: text(signal.symbol) + ' / ' + (signal.status === 'confirmed' ? 'confirmed setup' : 'forming setup'),
        detail: text(signal.catalyst) || text(signal.why) || ('Score ' + num(signal.score)),
        score: clamp(52 + row.rank * 0.42, 55, 96),
        urgency: signal.status === 'confirmed' ? 'act' : 'monitor',
        confidence: signal.status === 'confirmed' ? 'high' : 'medium',
        basis: signal.status + ' Radar structure / provider score ' + num(signal.score)
      });
    });
  }

  function addMarkets(items, markets) {
    arr(markets && markets.markets).map(function (market) {
      var delta = Math.abs(num(market.priceChange));
      var attention = num(market.attentionScore, num(market.priority));
      var gate = text(market.gate).toUpperCase() === 'GO';
      return {market: market, delta: delta, attention: attention, gate: gate,
        rank: (gate ? 26 : 0) + Math.min(delta * 100, 15) * 2 + Math.min(attention, 100) * 0.35};
    }).filter(function (row) {
      return row.gate || row.delta >= 0.005 || row.attention >= 45;
    }).sort(function (a, b) { return b.rank - a.rank; }).slice(0, 6).forEach(function (row) {
      var market = row.market;
      var deltaText = row.delta ? ((num(market.priceChange) > 0 ? '+' : '-') + (row.delta * 100).toFixed(1) + ' pts') : 'priority signal';
      items.push({
        id: 'market-' + text(market.slug || market.label),
        source: 'Markets', kind: 'event', page: 'miro',
        title: text(market.label || market.question || market.slug) || 'Event-market signal',
        detail: deltaText + (market.impliedYes == null ? '' : ' / ' + Math.round(num(market.impliedYes) * 100) + '% implied'),
        score: clamp(52 + row.rank * 0.55, 54, 94),
        urgency: row.gate ? 'act' : 'monitor',
        confidence: row.gate && market.panelN >= 3 ? 'medium' : 'low',
        basis: row.gate ? 'Passed the Markets research gate' : 'Material probability or attention signal'
      });
    });
  }

  // Insurance news from the news/ feed.
  //
  // Everything here is 'monitor', deliberately. A fetched headline is something
  // to READ, not something to do, and letting news claim 'act' would push
  // genuine act items — an unreviewed decision, a failed feed — below reading
  // material. The Command Center is only worth opening if 'act' means act.
  //
  // Only core and context tiers surface. Trade and general items are real news
  // but they are not attention-queue material, and the feed already keeps them
  // for the day's full list.
  function addNews(items, news, now) {
    var asOf = time(news && news.generatedAt);
    // Only a current snapshot counts as news. An older doc means the refresh has
    // been failing — which addHealth reports as a reliability item — and
    // replaying its headlines as today's queue would answer that with the wrong
    // thing. 36h spans a missed morning run without reaching back two days.
    if (asOf == null || (now - asOf) > 36 * 3600000) return;
    arr(news && news.items).filter(function (item) {
      return item && text(item.title) && (item.tier === 'core' || item.tier === 'context');
    }).slice(0, 3).forEach(function (item) {
      var core = item.tier === 'core';
      var age = item.ageDays == null ? null : num(item.ageDays);
      items.push({
        id: 'news-' + text(item.id || item.url),
        source: 'News', kind: 'intelligence', page: 'today',
        title: text(item.title),
        detail: text(item.source) + (age == null ? '' : ' / ' + age + 'd old'),
        // Carried so the queue can open the publisher directly. Every url here
        // came from a fetched feed, not from a model.
        url: text(item.url),
        score: core ? 74 : 60,
        urgency: 'monitor',
        confidence: 'high',
        basis: (core ? 'Core insurance story from ' : 'Insurance context from ') + text(item.source)
      });
    });
  }

  function addDecisions(items, decisions, today) {
    arr(decisions).filter(function (entry) {
      return entry && (entry.status || 'open') !== 'closed';
    }).forEach(function (entry) {
      var review = /^\d{4}-\d{2}-\d{2}$/.test(text(entry.reviewDate)) ? text(entry.reviewDate) : '';
      // A taken call nobody has dated asks for a review every day. One with a
      // review date still ahead waits for it: the push tells him to set one.
      var oldTaken = entry.action === 'took' && text(entry.createdDate) !== today && !(review > today);
      // The review date, now reached (any open decision, taken or not).
      var reviewDue = !!review && review <= today && !text(entry.verdict);
      if (!oldTaken && !reviewDue && text(entry.createdDate) !== today) return;
      var subject = text(entry.asset || entry.subject);
      items.push({
        id: 'decision-' + text(entry.id || entry.asset),
        source: 'Decisions', kind: 'review', page: 'decisions',
        title: reviewDue ? 'Review due: ' + subject : oldTaken ? 'Review open call: ' + subject : 'Today: ' + subject,
        detail: reviewDue && text(entry.invalidator) ? 'Wrong if: ' + text(entry.invalidator) :
          text(entry.reason) || text(entry.invalidator) || (oldTaken ? 'Open taken call needs review.' : 'Decision logged today.'),
        score: reviewDue || oldTaken ? 97 : 74,
        urgency: reviewDue || oldTaken ? 'act' : 'monitor',
        confidence: 'high',
        basis: reviewDue ? 'Review date reached' : oldTaken ? 'Older taken call still needs review' : 'Decision logged today',
        // The day the call was logged: the push says how long it has been open.
        since: /^\d{4}-\d{2}-\d{2}$/.test(text(entry.createdDate)) ? text(entry.createdDate) : ''
      });
    });
  }

  // The oldest experiment whose revisit date has come. Only the app passes it:
  // the server's Morning 5 carries it as a line on a push already going out, so
  // it can never make a push happen by itself.
  // His accounts named in today's briefing. Only the app passes them, so like
  // the experiment they can never make a push happen by themselves.
  function addAccounts(items, hits) {
    hits = arr(hits).filter(function (hit) { return hit && text(hit.name) && arr(hit.headlines).length; });
    if (!hits.length) return;
    var names = hits.slice(0, 4).map(function (hit) { return text(hit.name); }).join(', ') + (hits.length > 4 ? ' +' + (hits.length - 4) + ' more' : '');
    items.push({
      id: 'accounts-today', source: 'Accounts', kind: 'signal', page: 'today',
      title: 'Your accounts in today’s briefing: ' + names,
      detail: hits.slice(0, 2).map(function (hit) { return text(hit.name) + ': ' + text(hit.headlines[0]); }).join(' · '),
      target: text(hits[0].headlines[0]),
      score: 86, urgency: 'monitor', confidence: 'high', basis: 'Named in today’s briefing'
    });
  }

  // His meetings from the last calendar read (functions/calendar.js keeps only
  // the ones whose title names an account): today's and tomorrow's, in his
  // (Manila) time. One with its brief ready opens the brief; one without says so.
  function manilaParts(ms) {
    var parts = {};
    new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23'}).formatToParts(new Date(ms)).forEach(function (part) { parts[part.type] = part.value; });
    return {day: parts.year + '-' + parts.month + '-' + parts.day, hm: parts.hour + ':' + parts.minute};
  }
  function addMeetings(items, meetings, now, today) {
    var tomorrow = new Date(Date.parse(today + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10);
    arr(meetings && meetings.items).forEach(function (meeting) {
      var start = time(meeting && meeting.start);
      if (!start || start < now - 3600000 || !text(meeting.title)) return;
      var at = manilaParts(start), when = at.day === today ? 'Today' : at.day === tomorrow ? 'Tomorrow' : '';
      if (!when) return;
      var soon = start - now <= 3 * 3600000;
      items.push({
        id: 'meeting-' + text(meeting.id), source: 'Meetings', kind: 'personal', page: 'evidence',
        title: when + ' ' + at.hm + ' · ' + text(meeting.title),
        detail: arr(meeting.accounts).map(text).filter(Boolean).join(', ') + ' · ' + (text(meeting.briefId) ? 'Meeting brief ready' : 'No brief yet'),
        target: text(meeting.briefId),
        score: soon ? 95 : when === 'Today' ? 90 : 84, urgency: when === 'Today' ? 'act' : 'monitor', confidence: 'high',
        basis: 'On your ' + (text(meeting.calendar) || 'calendar') + ' calendar; the title names ' + (arr(meeting.accounts).map(text).join(', ') || 'one of your accounts')
      });
    });
  }

  function addExperiment(items, experiment) {
    if (!experiment || !text(experiment.plan)) return;
    items.push({
      id: 'experiment-' + text(experiment.day || experiment.plan),
      // Experiments live in Daily Boost on About you (since 17 Oct 2026).
      source: 'Experiments', kind: 'review', page: 'about',
      title: 'Experiment to review: ' + text(experiment.plan),
      detail: 'Revisit date ' + text(experiment.due) + '. Record what happened while it is fresh.',
      score: 88, urgency: 'act', confidence: 'high', basis: 'Revisit date reached'
    });
  }

  function matchTeams(match, followed) {
    if (!followed.length) return false;
    var names = [text(match.home), text(match.away), text(match.homeTeam), text(match.awayTeam)].join(' ').toLowerCase();
    return followed.some(function (team) { return names.indexOf(text(team).toLowerCase()) >= 0; });
  }
  function addSports(items, sports, follows, now) {
    var modules = sports && sports.modules || {};
    Object.keys(modules).forEach(function (key) {
      var mod = modules[key] || {};
      var followed = arr(follows && follows[key]);
      if (!followed.length) {
        followed = arr(mod.watchlist).map(function (row) { return text(row && (row.team || row.name) || row); }).filter(Boolean);
      }
      arr(mod.upcoming).filter(function (match) { return matchTeams(match || {}, followed); }).slice(0, 3).forEach(function (match, index) {
        var kickoff = time(match.utcDate || match.date || match.startTime);
        var hours = kickoff == null ? null : (kickoff - now) / 3600000;
        var home = text(match.home || match.homeTeam) || 'TBD';
        var away = text(match.away || match.awayTeam) || 'TBD';
        items.push({
          id: 'sports-' + key + '-' + text(match.id || match.utcDate || index),
          source: 'Sports', kind: 'personal', page: 'sports',
          title: home + ' vs ' + away,
          detail: text(mod.title || key.toUpperCase()) + (kickoff == null ? '' : ' / ' + new Date(kickoff).toISOString()),
          score: hours != null && hours >= 0 && hours <= 24 ? 78 : 58,
          urgency: hours != null && hours >= 0 && hours <= 24 ? 'act' : 'monitor',
          confidence: 'high',
          basis: hours != null && hours >= 0 && hours <= 24 ? 'Followed-team fixture inside 24 hours' : 'Upcoming followed-team fixture'
        });
      });
    });
  }

  // Series published as a set fold into one item per run: seven capitals'
  // diesel prices are one line on the Morning 5, not seven (grounding H-8).
  // Labour rates fold the same way: one run's network rates (both years, every
  // time band) are one line. Each rule names its figures briefly; the key is
  // part of the item id, so it must not change once published.
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function dayText(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text(iso));
    return m ? Number(m[3]) + ' ' + MONTHS[Number(m[2]) - 1] + ' ' + m[1] : text(iso);
  }
  // "FY2026-27" for a 1 July to 30 June figure, or null.
  function fyText(from, to) {
    var m = /^(\d{4})-07-01$/.exec(text(from));
    return m && text(to) === (Number(m[1]) + 1) + '-06-30' ? 'FY' + m[1] + '-' + String(Number(m[1]) + 1).slice(2) : null;
  }
  var ORDINARY_BAND = /^(business hours|normal time|ordinary time)$/i;
  var FOLDS = [
    {key: 'aud_cents_per_litre', label: 'Diesel terminal gate prices', unit: 'c/L',
      match: function (f) { return f.unitCode === 'aud_cents_per_litre'; },
      name: function (f) { var m = /, ([^,(]+) \(/.exec(text(f.title)); return m ? m[1] : text(f.jurisdiction); },
      value: function (f) { return text(f.display).replace(/ c\/L$/, ''); },
      period: function (f) { return dayText(f.observationKey); }},
    {key: 'labour_rates', label: 'Network labour rates', unit: 'per hour, excl GST',
      match: function (f) { return f.unitCode === 'aud_per_hour' && f.basisCode === 'regulated_fee_max' && /labour rate/i.test(text(f.title)); },
      name: function (f) {
        var band = (/, ([^,(]+) \(/.exec(text(f.title)) || [])[1] || '';
        return text(f.publisher) + (/\boutdoor\b/i.test(text(f.title)) ? ' outdoor' : /\boverhead construction\b/i.test(text(f.title)) ? ' overhead construction' : '') + (band && !ORDINARY_BAND.test(band) ? ' ' + band : '');
      },
      // AusNet's price list gives no GST basis, so its figures say so.
      value: function (f) { return text(f.display).replace(/\/hour$/, '') + (/\bGST not stated\b/i.test(text(f.title)) ? ' (GST not stated)' : ''); },
      period: function (f) { return fyText(f.effectiveFrom, f.effectiveTo) || dayText(f.observationKey); }},
    // Industry names carry commas ("Electricity, gas, water and waste
    // services"), so these entries are separated by semicolons.
    {key: 'wpi', label: 'Wage Price Index', unit: 'annual change', join: '; ',
      match: function (f) { return f.kind === 'index' && f.basisCode === 'annual_change' && /^Wage Price Index\b/.test(text(f.title)); },
      name: function (f) { return text(f.title).replace(/^Wage Price Index, /, '').replace(/, annual change.*$/, ''); },
      value: function (f) { return text(f.display); },
      period: function (f) { return qtrText(f.observationKey) || text(f.observationKey); }},
    // NSW fees are ex GST and VIC's incl GST, so each figure carries its own basis.
    {key: 'tow_storage', label: 'Tow and storage fees', unit: '',
      match: function (f) { return f.kind === 'regulated_fee' && (f.unitCode === 'aud_per_item' || f.unitCode === 'aud_per_day') && /\btow|\bstorage\b/i.test(text(f.title)); },
      name: function (f) { return text(f.jurisdiction) + ' ' + (/\bstorage\b/i.test(text(f.title)) ? 'storage' : 'tow'); },
      value: function (f) {
        var gst = /\bex GST\b/i.test(text(f.title)) ? ' ex GST' : /\bincl GST\b/i.test(text(f.title)) ? ' incl GST' : '';
        return text(f.display).replace(/ each$/, '') + gst;
      },
      period: function (f) { return fyText(f.effectiveFrom, f.effectiveTo) || dayText(f.observationKey); }},
    // An award's periods arrive in separate runs (FY27, then FY26 added
    // later), so they fold across runs within the week, per series, and each
    // period is listed. A lone period keeps its own item and wording.
    {key: 'award', acrossRuns: true, listPeriods: true,
      match: function (f) { return f.kind === 'award_wage'; },
      label: function (f) { return text(f.title); },
      value: function (f) { return text(f.display); },
      period: function (f) { return fyText(f.effectiveFrom, f.effectiveTo) || dayText(f.observationKey); }}
  ];
  // "Jun qtr 2026" for an ABS quarter key ("2026-Q2"), or null.
  function qtrText(key) {
    var m = /^(\d{4})-Q([1-4])$/.exec(text(key));
    return m ? MONTHS[Number(m[2]) * 3 - 1] + ' qtr ' + m[1] : null;
  }
  function foldFor(fact) { return FOLDS.filter(function (rule) { return rule.match(fact); })[0] || null; }
  function addFold(items, fold) {
    var rule = fold.rule, facts = fold.facts;
    var latestAt = fold.changes.map(function (c) { return text(c.at); }).sort().pop();
    var every = function (key) { return facts.every(function (f) { return f.checks && f.checks[key]; }); };
    var trust = every('factVerified') ? 'Fact-verified' : 'Not all fact-verified';
    if (every('sourceLinked')) trust += ' · Source-linked';
    if (every('crossChecked')) trust += ' · Cross-checked';
    // One entry per series, its latest period; earlier periods are counted.
    var latest = [], bySeries = {};
    facts.forEach(function (f) {
      var id = text(f.seriesId) || text(f.recordId).split('@')[0];
      if (!(id in bySeries)) { bySeries[id] = latest.length; latest.push(f); }
      else if (text(f.observationKey) > text(latest[bySeries[id]].observationKey)) latest[bySeries[id]] = f;
    });
    var earlier = facts.length - latest.length;
    var periods = latest.map(rule.period);
    var onePeriod = periods.every(function (p) { return p === periods[0]; });
    var parts = rule.listPeriods ? [] : latest.map(function (f, i) { return rule.name(f) + ' ' + rule.value(f) + (onePeriod ? '' : ' (' + periods[i] + ')'); });
    var publishers = [], urls = [];
    fold.changes.forEach(function (c) {
      if (text(c.publisher) && publishers.indexOf(text(c.publisher)) < 0) publishers.push(text(c.publisher));
      if (urls.indexOf(text(c.url)) < 0) urls.push(text(c.url));
    });
    var title = rule.listPeriods
      // Every period, newest first: "…: FY2026-27 $30.39/hour; FY2025-26 $29.01/hour".
      ? rule.label(facts[0]) + ': ' + facts.slice().sort(function (a, b) { return text(a.observationKey) < text(b.observationKey) ? 1 : -1; })
        .map(function (f) { return rule.period(f) + ' ' + rule.value(f); }).join(rule.join || '; ')
      : rule.label + (onePeriod ? ', ' + periods[0] : '') + (rule.unit ? ' (' + rule.unit + ')' : '') + ': ' + parts.join(rule.join || ', ') +
        (earlier ? '; and ' + earlier + ' earlier period' + (earlier > 1 ? 's' : '') : '');
    items.push({
      // Folded across runs, the id carries the latest change, so a new period is a new item.
      id: 'grounding-fold-' + fold.key + (rule.acrossRuns ? '-' + latestAt : ''), source: 'Numbers', kind: 'intelligence', page: 'evidence',
      title: title,
      detail: [publishers.join(', '), latestAt.slice(0, 10), trust, 'Consumer approval required'].filter(Boolean).join(' · '),
      // One source link only when every figure has the same one.
      url: urls.length === 1 && /^https?:\/\//i.test(urls[0]) ? urls[0] : null,
      score: 87, urgency: 'monitor', confidence: every('factVerified') ? 'high' : 'low', basis: 'Published numbers changed'
    });
  }

  // Blocked or conflict means Daybook could not read a figure, or refused it
  // (grounding/producer.js). That is a fault to fix, not news: while it lasts
  // it is one Reliability item, which never goes in the push, and the watch
  // changes into it and back to published are not items at all. The 1 Nov 2026
  // push led with "Diesel terminal gate price, Sydney…: published → blocked"
  // after the AIP page misread on 31 Oct; it read again the next morning.
  var READING_STATES = ['blocked', 'conflict'];
  // A watch change's id is "<watchId>:<new state>:<time>".
  function watchChangeState(change) { return text(change.id).split(':')[1] || ''; }
  function readingChange(change) {
    var state = watchChangeState(change);
    return change.kind === 'watch' && (READING_STATES.indexOf(state) >= 0 || state === 'published');
  }
  function addGroundingFaults(items, grounding) {
    var stuck = arr(grounding.watch).filter(function (w) { return READING_STATES.indexOf(text(w.state)) >= 0; });
    if (!stuck.length) return;
    items.push({
      id: 'health-grounding-watch', source: 'Reliability', kind: 'system', page: 'evidence',
      title: 'Numbers not published: ' + text(stuck[0].title) + (stuck.length > 1 ? ' and ' + (stuck.length - 1) + ' more' : ''),
      detail: text(stuck[0].detail),
      score: 86, urgency: 'act', confidence: 'high',
      basis: 'A watched number could not be read or failed its checks'
    });
  }

  function addGrounding(items, grounding, now) {
    if (!grounding || grounding.schema !== 'daybook-grounding-mirror/1') return;
    addGroundingFaults(items, grounding);
    var folds = {}, foldOrder = [];
    arr(grounding.changes).forEach(function (change) {
      var at = time(change.at);
      if (at == null || at > now || now - at > 7 * 86400000) return;
      if (readingChange(change)) return;
      var fact = arr(grounding.facts).find(function (r) { return r.recordId === change.id; });
      if (change.kind !== 'watch' && !fact) return;
      var rule = change.kind !== 'watch' && foldFor(fact);
      if (rule) {
        var series = text(fact.seriesId) || text(fact.recordId).split('@')[0];
        var key = rule.key + '-' + (rule.acrossRuns ? series : text(change.at));
        if (!folds[key]) { folds[key] = {key: key, rule: rule, facts: [], changes: []}; foldOrder.push(key); }
        folds[key].facts.push(fact); folds[key].changes.push(change);
        return;
      }
      items.push(changeItem(change, fact));
    });
    foldOrder.forEach(function (key) {
      var fold = folds[key];
      if (fold.rule.acrossRuns && fold.changes.length === 1) items.push(changeItem(fold.changes[0], fold.facts[0]));
      else addFold(items, fold);
    });
  }
  // One change as its own item, in the producer's own words.
  function changeItem(change, fact) {
    var checks = fact && fact.checks || {};
    var trust = checks.factVerified ? 'Fact-verified' : 'Watch state · not evidence';
    if (checks.sourceLinked) trust += ' · Source-linked';
    if (checks.crossChecked) trust += ' · Cross-checked';
    return {
      id: 'grounding-' + text(change.id), source: 'Numbers', kind: 'intelligence', page: 'evidence',
      title: text(change.summary || change.title),
      detail: [text(change.publisher), text(change.at).slice(0, 10), trust, 'Consumer approval required'].filter(Boolean).join(' · '),
      url: /^https?:\/\//i.test(text(change.url)) ? change.url : null,
      score: change.kind === 'watch' ? 89 : 87, urgency: 'monitor',
      confidence: checks.factVerified ? 'high' : 'low', basis: 'Published number or watch state changed'
    };
  }

  // Hours from `last` to `now` that fall on a feed's run days in Manila. The
  // PSE board runs Monday to Friday, so plain hours turned it red every Sunday
  // with nothing wrong (18-19 Oct 2026). A very old `last` stops leaving days
  // out after 400 days, which only reads older. From 28 Nov 2026 Radar runs on Monday, Wednesday and Friday only (Bob's
  // pick, two-fifths of its cost saved), so only those days' hours count: a
  // Monday run stays fresh through Tuesday, and a Wednesday run that never
  // came is stale by Wednesday afternoon. RUN_DAYS uses getUTCDay numbers.
  var DAY_MS = 86400000, PHT_MS = 8 * 3600000, WEEKDAYS = [1, 2, 3, 4, 5];
  var RUN_DAYS = {radar: [1, 3, 5], ph: WEEKDAYS};
  function runDayHours(last, now, days) {
    last = time(last); now = time(now);
    if (last == null || now == null || !(now > last)) return 0;
    days = Array.isArray(days) && days.length ? days : WEEKDAYS;
    var a = last + PHT_MS, b = now + PHT_MS, off = 0;
    for (var d = Math.floor(a / DAY_MS) * DAY_MS; d < b && d < a + 400 * DAY_MS; d += DAY_MS) {
      if (days.indexOf(new Date(d).getUTCDay()) < 0) off += Math.max(0, Math.min(b, d + DAY_MS) - Math.max(a, d));
    }
    return (b - a - off) / 3600000;
  }
  function weekdayHours(last, now) { return runDayHours(last, now, WEEKDAYS); }

  function addHealth(items, health, now) {
    // news runs 05:45 PHT with an 08:45 catch-up, so 30h matches radar/miro:
    // long enough to survive one missed morning, short enough that two missed
    // days cannot pass unreported. Its page is the briefing tab, because that is
    // where the snapshot is consumed — there is no separate news surface.
    // Sports is one record per lane: a single 'sports' record stayed ok for three
    // weeks while every NBA refresh failed (16 Sep - 6 Oct 2026). Combat runs
    // 08:30 + 20:30 PHT, so 18h matches the NBA and tennis lanes.
    // Radar (Mon, Wed, Fri) and PSE (Mon-Fri) count only their run days' hours.
    var specs = {radar: 30, miro: 30, ph: 30, 'sports-nba': 18, 'sports-tennis': 18, 'sports-combat': 18, news: 30, grounding: 30};
    var labels = {radar: 'Radar', miro: 'Markets', ph: 'PSE', 'sports-nba': 'NBA', 'sports-tennis': 'Tennis', 'sports-combat': 'Boxing & UFC', news: 'Insurance news', grounding: 'Numbers'};
    var pages = {radar: 'radar', miro: 'miro', ph: 'pse', 'sports-nba': 'sports', 'sports-tennis': 'sports', 'sports-combat': 'sports', news: 'today', grounding: 'evidence'};
    var feeds = health && health.feeds || {};
    Object.keys(specs).forEach(function (key) {
      var rec = feeds[key];
      if (!rec) return;
      var last = time(rec.lastOkAt || rec.lastRunAt);
      var hours = last == null ? Infinity : Math.max(0, now - last) / 3600000;
      var ageHours = last != null && RUN_DAYS[key] ? runDayHours(last, now, RUN_DAYS[key]) : hours;
      var failed = rec.status === 'failed';
      if (!failed && ageHours <= specs[key]) return;
      items.push({
        id: 'health-' + key,
        source: 'Reliability', kind: 'system', page: pages[key],
        title: labels[key] + (failed ? ' refresh failed' : ' feed is stale'),
        detail: failed ? text(rec.message || rec.stage || 'Latest run did not complete.') : ('Last good data is ' + Math.round(hours) + 'h old.'),
        score: failed || ageHours > specs[key] * 2 ? 100 : 86,
        urgency: 'act', confidence: 'high',
        basis: failed ? 'Latest managed refresh failed' : 'Feed exceeded its freshness window'
      });
    });
  }

  function preferenceState(prefs, today) {
    prefs = prefs || {};
    var daily = prefs.daily && prefs.daily.date === today ? prefs.daily : {};
    return {
      weights: prefs.sourceWeights || {},
      quiet: arr(prefs.quietSources),
      pinned: arr(daily.pinned),
      dismissed: arr(daily.dismissed)
    };
  }

  function applyPreferences(items, prefs, today) {
    var state = preferenceState(prefs, today);
    var hidden = 0;
    var visible = items.filter(function (item) {
      var pinned = state.pinned.indexOf(item.id) >= 0;
      var dismissed = state.dismissed.indexOf(item.id) >= 0;
      var quiet = item.source !== 'Reliability' && state.quiet.indexOf(item.source) >= 0;
      if (dismissed || (quiet && !pinned)) { hidden++; return false; }
      return true;
    }).map(function (item) {
      var base = Math.round(num(item.score));
      var weight = item.source === 'Reliability' ? 1 : clamp(num(state.weights[item.source], 1), 0.5, 1.5);
      var pinned = state.pinned.indexOf(item.id) >= 0;
      var score = pinned ? 110 : clamp(Math.round(base * weight), 0, 100);
      var breakdown = [item.basis || (item.source + ' priority signal'), 'Base ' + base];
      if (weight !== 1) breakdown.push('Source weight ×' + weight.toFixed(1));
      if (pinned) breakdown.push('Pinned for today');
      return Object.assign({}, item, {
        baseScore: base,
        preferenceWeight: weight,
        pinned: pinned,
        score: score,
        scoreBreakdown: breakdown
      });
    });
    return {items: visible, hidden: hidden};
  }

  function diverseTop(items, limit) {
    var picked = [], used = {};
    items.forEach(function (item) {
      if (picked.length >= limit || used[item.source]) return;
      picked.push(item); used[item.source] = true;
    });
    items.forEach(function (item) {
      if (picked.length >= limit || picked.indexOf(item) >= 0) return;
      picked.push(item);
    });
    return picked;
  }

  function buildCommandCenter(input, now) {
    input = input || {};
    now = Number.isFinite(now) ? now : Date.now();
    var today = input.today || new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit'
    }).format(new Date(now));
    var items = [];
    addBriefing(items, input.briefing);
    addNews(items, input.news, now);
    addGrounding(items, input.grounding, now);
    addRadar(items, input.radar);
    addMarkets(items, input.markets);
    addDecisions(items, input.decisions, today);
    addExperiment(items, input.experiment);
    addMeetings(items, input.meetings, now, today);
    addAccounts(items, input.accountHits);
    addSports(items, input.sports, input.sportsFollows, now);
    addHealth(items, input.health, now);
    var preferred = applyPreferences(items, input.preferences, today);
    items = preferred.items;
    items.sort(function (a, b) { return b.score - a.score || a.source.localeCompare(b.source); });
    var morningFive = diverseTop(items, 5);
    return {
      generatedAt: now,
      items: items,
      morningFive: morningFive,
      counts: {
        total: items.length,
        act: items.filter(function (item) { return item.urgency === 'act'; }).length,
        review: items.filter(function (item) { return item.source === 'Decisions'; }).length,
        sources: Object.keys(items.reduce(function (set, item) { set[item.source] = true; return set; }, {})).length,
        hidden: preferred.hidden,
        pinned: items.filter(function (item) { return item.pinned; }).length
      }
    };
  }

  var api = {buildCommandCenter: buildCommandCenter, relevance: relevance, weekdayHours: weekdayHours, runDayHours: runDayHours, RUN_DAYS: RUN_DAYS};
  root.CommandCenterCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
