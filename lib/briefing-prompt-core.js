(function (root) {
  'use strict';

  // lib/briefing-prompt-core.js
  //
  // THE briefing prompt. One copy, shared by the server generator
  // (functions/index.js, via the synced CJS twin) and the front end's copy-prompt
  // button — which is the whole reason this file exists.
  //
  // WHY: there used to be three. functions/index.js held the live one; index.html
  // held getGeminiPrompt() behind the copy button and getGeminiPromptLegacy()
  // behind nothing at all. They drifted, as duplicated prompts do: the legacy one
  // had no insurance section, no interruptions section, no peso and no weather,
  // and the copy button's version was missing every rule added after it was
  // written. So the prompt Bob could actually read was never the prompt that ran,
  // and there was no way to tell from inside the app.
  //
  // The optional blocks are how one prompt serves both callers. The server passes
  // evidence / context / facts and gets the full instrument; the front end passes
  // none of them and gets exactly the server's degraded path — the same prompt the
  // server would send on a morning when every feed is down. That is the honest
  // thing for the copy button to show, because it is a prompt Bob can paste
  // somewhere else and have work.
  //
  // Everything here is pure text assembly. No I/O, no clock beyond the date
  // default, no model call.

  function text(value) { return String(value == null ? '' : value).trim(); }

  // ── optional rule blocks ──────────────────────────────────────────────────
  //
  // Each returns [] when its input is absent, so a prompt built without it is
  // byte-identical to the version from before that feature existed. The fallback
  // path stays the known-good one rather than becoming a second thing to test.

  // The insurance section becomes CLOSED — only the supplied stories — because
  // that is the whole point: a section whose every item can be re-opened from the
  // app. Interruptions stays OPEN, because the feed is Australian insurance trade
  // press and a Philippine port closure or a regional supply-chain failure will
  // not be in it; forcing that section closed would trade real coverage for a
  // tidier rule.
  function groundingRules(evidence, plan) {
    if (!evidence || evidence.unavailable || !evidence.block) return [];
    return [
      '',
      'GROUNDING — this overrides the instructions above where they conflict:',
      '- A list of real, already-fetched Australian stories appears at the end of this prompt: insurance trade news, plus electricity-network and trucking trade news for the costs his claims turn on.',
      plan ? '- Build the insurance section ONLY from that list: no story in it from a search or from your own knowledge. This is about the insurance section alone; every other section is built from your searches today.'
        : '- Build the insurance section ONLY from that list. Do not web-search for it and do not add stories from your own knowledge.',
      '- Choose the 4 stories most relevant to Bob. If fewer than 4 are genuinely relevant, return fewer. Never pad. A network or trucking story belongs in insurance only when it moves a cost or a claim in his files; otherwise use it in interruptions or leave it.',
      '- For each chosen story: copy its headline as the headline, copy its publisher as the source, and copy its url EXACTLY as written.',
      '- Never invent, guess, shorten or tidy a url. A url that is not in the list is worse than no url at all.',
      '- body remains your own 2-3 sentence summary, and relevance remains the Bob-facing insight. Those are yours to write; the headline, publisher and url are not.',
      '- The interruptions section may also draw on the list where a story fits, using the same exact url. For anything else in that section, web-search as usual and give the search result url under the url rule above.',
      '- Every other section follows the url rule above: the exact url of the search result the story came from, or empty.'
    ];
  }

  // Rules for Bob's own open state. They exist because the block alone is not
  // safe: handing a model a list of positions and no instructions is how a
  // briefing turns into either a tip sheet or a pile of invented connections.
  // Both failures are worse than the generic briefing this replaces, so the two
  // prohibitions below are load-bearing, not boilerplate.
  //
  // The last rule is the actual payoff. An open call's invalidation line is the
  // one thing Bob wrote down in advance as "this is what would make me wrong";
  // news that touches it is the highest-value sentence the briefing can contain,
  // and it can be surfaced without recommending anything.
  function standingRules(context) {
    var standing = context && context.standing;
    if (!standing || !standing.block) return [];
    return [
      '',
      "STANDING CONTEXT — this is what makes the briefing Bob's rather than generic:",
      "- A STANDING CONTEXT block near the end of this prompt lists Bob's open calls, the questions he is testing, the radar setups he is tracking, and the event markets past his research gate.",
      '- It is private working state, not news. Never report any of it as a story, never echo it back as a headline, and never write as though anyone else can see it.',
      "- Where a story genuinely bears on a named call, setup or market, say so in that story's relevance field and name the asset or market explicitly.",
      '- Most stories will bear on none of it. That is the normal case and it is fine. Do not manufacture a connection — a forced link reads exactly like a real one, which makes it worse than no link at all.',
      '- Never recommend buying, selling, holding, exiting, sizing or hedging, and never tell Bob a thesis is right or wrong. Report what changed and what to watch; the call stays his.',
      '- If a story bears on the stated invalidation line of an open call or an open question, that is the single most useful thing you can surface today. Name the call or question and the condition, and stop there.'
    ];
  }

  // Rules for grading the previous briefing's watch item. The status vocabulary is
  // closed and includes no_news on purpose: without an explicit way to say "I
  // could not verify anything", the cheapest way to fill this field is to restate
  // yesterday's line in the present tense, which would read as a confirmed update.
  function watchRules(context) {
    var watch = context && context.watch;
    if (!watch || !watch.text) return [];
    return [
      '',
      'WATCH FOLLOW-UP:',
      "- The PREVIOUS WATCH block near the end of this prompt is the watch item from Bob's last briefing.",
      '- Fill watch_followup. Copy that line verbatim into prior, and set status to exactly one of: advanced, stalled, resolved, dead, no_news.',
      '-   advanced = it moved materially in the direction it was flagged for; stalled = still live, nothing moved; resolved = it happened or was settled; dead = no longer a live question; no_news = you could find nothing either way today.',
      '- note is one or two sentences on what actually happened, carrying the date, figure or filing that shows it.',
      '- If you cannot verify movement, use no_news and say so plainly. Do not guess, and do not restate the original line in the present tense as though it were an update.',
      '- Grade only that prior item. The watch field you write today is a fresh call and may be about something else entirely.'
    ];
  }

  // Rules for Bob's "more like this / less like this" votes. They steer what is
  // worth his attention, and nothing else: the block is examples of taste, not
  // news, so it must never be reported back, and it sits below every rule that
  // keeps the briefing honest (grounding, the budget, the relevance levels).
  // ── The aha: one non-obvious read a day ──
  //
  // Every story is the same unit — news, then its first-order consequence — and
  // the rules above reward being correct and specific, never being insightful.
  // Fourteen briefings in a row came out the same shape with the same kind of
  // "why it matters" line, and none of them ever put two stories together. The
  // aha is the one slot whose job is surprise: a connection across sections, a
  // consequence further downstream than any source goes, or a reason the
  // consensus read is wrong. Bob wants the early read, not the safe one, so it
  // is asked to lean early — but it has to be falsifiable, it has to be built
  // on stories actually in the briefing, and null is a real answer.
  function ahaRules() {
    return [
      '',
      'AHA — the one non-obvious read of the day:',
      '- aha is the single insight a well-read insurance and markets professional would NOT get from skimming today\'s headlines. It is not a story and does not count toward the item budget.',
      '- kind is exactly one of: connection (two stories from different sections share a cause, feed each other, or collide), second-order (a consequence two or more steps downstream of a story that no source states), contrarian (the consensus reading of a story is likely wrong, and the story itself carries the evidence).',
      // The first real aha (26 Sep) titled itself with the point one of its own
      // linked stories already made, and buried the genuinely new step in the
      // insight. The title has to be that step.
      '- title: the read itself in at most 12 words — a claim, not a topic, and the step BEYOND what the linked stories say. If a linked story\'s body or relevance line already makes a point, that point is where the aha starts, not the aha: the title is what follows from it. Test: would the author of either linked story already say this? If yes, go one step further, or return null.',
      '- insight: 2-3 sentences on what the connection or consequence is, and why it is not the obvious read.',
      '- chain: 2 to 4 short steps from what was reported to the conclusion. Each step either restates a fact from one of the linked stories or is plainly marked as inference ("so", "which means").',
      '- links: the exact headlines, copied from the sections above, of the one to three stories it is built on. A connection links at least two stories from different sections.',
      // The 26 Sep regenerate joined a Philippine storm forecast to miss land with
      // an Australian strata mould ruling because both said "storm": a shared word
      // dressed as an insight, when null was the honest answer.
      '- A connection needs a mechanism: the same actor, market, cost, place or cause running from one story into the other. Sharing a word or a theme ("storms", "AI", "rates") is not a connection.',
      '- Every linked story must be necessary: if the read still stands with one of them removed, it is not a connection. An event that causes no loss (a storm forecast to miss land) cannot carry a claims insight.',
      '- It must bear on something that can happen in his work: a claim, a cost inside a claim, a client or a cover. If no two stories genuinely act on each other today, set aha to null; that is the usual honest answer on a thin day.',
      // Its wrong_if leaned on an annual report two months out that may not
      // break the figure out at all — a test that might never answer.
      '- wrong_if: ONE checkable signal that would show the read is wrong — what it is, who publishes it, and when it is next due. Prefer the nearest one (days or weeks, not months) that bears directly on the linked stories, and only something that will actually be published in a form that answers the question — never a report that may not break the figure out. Same standard as watch_metric.',
      '- It must not restate any story\'s relevance line, and it must not be a first-order consequence ("higher rates hurt borrowers", "storms raise claims"). Among reads that hold, prefer the one that would be early rather than safe; never trade coherence for surprise.',
      '- If nothing today clears that bar, set aha to null. A missing aha is honest; a manufactured one is noise.',
      '- It is an analytical read, not news: never present an inference as reported fact, and never recommend buying, selling, holding, exiting, sizing or hedging anything.'
    ];
  }

  // What the app shows and stores of an aha: known fields, bounded, and links
  // kept only when they name a story in this briefing (a model that tidies a
  // headline would otherwise leave a chip that jumps nowhere). Null when the
  // two fields the card exists for are missing. Shared by the server generator
  // and the app, so a briefing pasted from an outside AI is held to the same.
  var AHA_KINDS = ['connection', 'second-order', 'contrarian'];
  function clipText(value, max) {
    var flat = text(value).replace(/\s+/g, ' ');
    return flat.length > max ? flat.slice(0, max - 1) + '…' : flat;
  }
  function headlineKey(value) { return text(value).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); }
  function cleanAha(aha, sections) {
    if (!aha || typeof aha !== 'object' || Array.isArray(aha)) return null;
    var title = clipText(aha.title, 140), insight = clipText(aha.insight, 700);
    if (!title || !insight) return null;
    var headlines = [];
    Object.keys(sections && typeof sections === 'object' ? sections : {}).forEach(function(id) {
      (Array.isArray(sections[id]) ? sections[id] : []).forEach(function(story) {
        if (story && text(story.headline)) headlines.push(text(story.headline));
      });
    });
    var links = [];
    (Array.isArray(aha.links) ? aha.links : []).forEach(function(link) {
      var key = headlineKey(link);
      if (!key) return;
      var match = headlines.filter(function(headline) { var other = headlineKey(headline); return other === key || (key.length > 24 && (other.indexOf(key) >= 0 || key.indexOf(other) >= 0)); })[0];
      if (match && links.indexOf(match) < 0 && links.length < 3) links.push(match);
    });
    return {
      kind: AHA_KINDS.indexOf(aha.kind) >= 0 ? aha.kind : '',
      title: title,
      insight: insight,
      chain: (Array.isArray(aha.chain) ? aha.chain : []).map(function(step) { return clipText(step, 260); }).filter(Boolean).slice(0, 4),
      links: links,
      wrong_if: clipText(aha.wrong_if, 320)
    };
  }

  // ── The wildcard: one story from outside the beats ──
  //
  // Every section is one of Bob's beats, so every story arrives in a shape he
  // could predict. The wildcard is the one that does not: real news from outside
  // insurance, markets, the two economies, AI and EVs, picked through a lens that
  // turns with the weekday so the kind of surprise changes too. It is held to the
  // story rules (a searched page, checked like any link) and earns its place
  // with a bridge back to his work, offered as an inference for him to test.
  // Sunday first, as Date#getDay counts.
  var WILDCARD_LENSES = [
    {id: 'slow-change', label: 'Slow change', ask: 'a long, quiet trend (demographic, climate, cultural or technological) that a recent report or data release has just made visible'},
    {id: 'number', label: 'A number that matters', ask: 'one striking, recently published figure from any field, and what it measures'},
    {id: 'history', label: 'History rhymes', ask: 'a current event that closely echoes a past episode: name the episode and how it played out'},
    {id: 'against', label: 'Against the grain', ask: 'a story whose evidence cuts against what most people assume'},
    {id: 'far-field', label: 'Far field', ask: 'a finding in science, engineering or medicine that changes what is possible'},
    {id: 'solved', label: 'How it was solved', ask: 'a person, team or organisation that solved a hard, practical problem in an unusual way'},
    {id: 'elsewhere', label: 'Somewhere else', ask: 'a significant story from a country or region Bob does not follow (not Australia, the Philippines or the United States)'}
  ];
  var WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  // The lens for a briefing's date label ("Sunday, September 27, 2026"), read
  // from its weekday so the server and the copied prompt always agree.
  function weekdayOf(dateLabel) {
    var word = text(dateLabel).toLowerCase().match(/^[a-z]+/), day = word ? WEEKDAYS.indexOf(word[0]) : -1;
    if (day < 0) { var parsed = Date.parse(text(dateLabel)); day = isFinite(parsed) ? new Date(parsed).getDay() : new Date().getDay(); }
    return day;
  }
  function wildcardLens(dateLabel) { return WILDCARD_LENSES[weekdayOf(dateLabel)]; }
  function lensById(id) { return WILDCARD_LENSES.filter(function(lens) { return lens.id === text(id); })[0] || null; }
  function wildcardRules(lens) {
    return [
      '',
      'WILDCARD — one story from outside the beats:',
      '- wildcard is ONE real, recent news story from outside every section above: not insurance, business interruption, markets, the Philippine or Australian economy, AI or EVs. It does not count toward the item budget.',
      '- Today\'s lens is "' + lens.label + '": ' + lens.ask + '. Set lens to "' + lens.id + '".',
      '- Pick it for surprise and quality: the story a curious professional would forward to a friend. Not weird news, not a listicle, not a celebrity item.',
      '- headline, body (2-3 sentences of what was reported), source and url follow the story rules. The url is copied exactly from a web search result for this briefing; without one, set wildcard to null.',
      '- bridge: 1-2 sentences on how it might connect to Bob\'s work (forensic BI, claims, audit, consulting, or how he reasons about risk and evidence). It is an inference for him to test, so frame it that way ("worth asking whether", "which suggests"). Never force it: a light bridge beats a strained one.',
      '- If no real story fits the lens today, set wildcard to null. Never recommend buying, selling, holding or sizing anything.'
    ];
  }
  // What the app shows and stores of a wildcard: known fields, bounded, the
  // lens it was asked for, and a url only when it is a web address. Null
  // without the three fields the card exists for. The server additionally
  // drops it unless the search returned its page.
  function cleanWildcard(raw, dateLabel) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    var headline = clipText(raw.headline, 200), body = clipText(raw.body, 700), bridge = clipText(raw.bridge, 400);
    if (!headline || !body || !bridge) return null;
    var lens = lensById(raw.lens) || (text(dateLabel) ? wildcardLens(dateLabel) : null), url = text(raw.url);
    return {lens: lens ? lens.id : '', headline: headline, body: body, source: clipText(raw.source, 120),
      url: /^https?:\/\//i.test(url) ? url.slice(0, 600) : '', bridge: bridge, grounded: raw.grounded === true};
  }

  // ── Wednesday: one AI pick for his work and income ──
  //
  // His About you profile asks for "AI updates on how i can leverage it as a
  // tool and enhance my productivity and lead me to some projects that will
  // drive my income". The ai section never gave him that: like every section
  // it is judged by whether a story moves a number in his claims, and it is
  // the last to get room (29 Nov 2026: "AI's assault on the impossible", read
  // as claims modelling). He read the ai section on 9 of 11 quiet days to 29
  // Nov. Once a week the briefing adds one practical pick: a real, recent AI
  // release matched to a step of his own work, or to paid work he could take
  // on. The steps are the report work he does (RFIs, the claim workbook,
  // invoice review, desktop reports, small-claim summaries and settlement
  // emails). Held to the wildcard's standard: a page the search returned, or
  // no pick at all.
  var AI_PICK_WEEKDAY = 3, AI_PICK_RECENT = 4;
  var AI_PICK_STEPS = [
    {id: 'rfi', label: 'Requests for information', ask: 'deciding what to ask a claimant or asset owner for, and writing the plain-English RFI email'},
    {id: 'workbook', label: 'The claim workbook', ask: "loading and reconciling the claimant's sales, wages, invoices and bank data in Excel, and refreshing the analysis after an RFI reply"},
    {id: 'invoice', label: 'Invoice review', ask: "checking an asset owner's repair invoice on a third-party damage claim: labour and contractor rates, materials, overheads and margin, betterment and the asset's age"},
    {id: 'report', label: 'The desktop report', ask: 'writing the business interruption, heavy-vehicle loss of income or stock loss report in the house Word template, from the workbook and file notes'},
    {id: 'settlement', label: 'Summary and settlement', ask: 'the one-page small-claim summary and the settlement email to the insurer'},
    {id: 'research', label: 'Evidence and benchmarks', ask: 'finding the rates, indices, rulings and industry data that support an assessment'},
    {id: 'income', label: 'New income', ask: 'a service, product or kind of client he could take on with AI, for example Philippine consulting firms or other assessors'}
  ];
  function aiPickDay(dateLabel) { return weekdayOf(dateLabel) === AI_PICK_WEEKDAY; }

  // ── AI makers: the ai section and the pick, across companies ──
  //
  // 2 Dec 2026, Bob: why is the AI news all OpenAI and nothing on Anthropic?
  // From early October the ai section was about OpenAI in about 26 of 51
  // stories and about Anthropic in 2, and 24 of the 51 links went to OpenAI's
  // own help, developer and news pages (none to Anthropic's). Anthropic shipped
  // Claude Haiku 5.5 on 7 Oct; that day's ai story was OpenAI's API tiers. The
  // briefing is written with OpenAI's web search, which ranks those pages high,
  // and nothing asked for a spread. So the prompt names the makers, allows one
  // story from a maker's own pages, and says what the last two weeks gave him,
  // counted here (buildRecentBriefings) rather than left to the model.
  var AI_MAKER_DAYS = 14;
  var AI_MAKERS = [
    {id: 'openai', label: 'OpenAI', words: /\bopenai\b|\bchatgpt\b|\bgpt-?\d|\bcodex\b|\bsora\b/i, site: /(^|\.)(openai\.com|chatgpt\.com)$/},
    {id: 'anthropic', label: 'Anthropic', words: /\banthropic\b|\bclaude\b/i, site: /(^|\.)(anthropic\.com|claude\.com|claude\.ai)$/},
    {id: 'google', label: 'Google', words: /\bgoogle\b|\bgemini\b|\bdeepmind\b|\bnotebooklm\b/i, site: /(^|\.)(google\.com|googleblog\.com|blog\.google|deepmind\.google)$/},
    {id: 'microsoft', label: 'Microsoft', words: /\bmicrosoft\b|\bcopilot\b/i, site: /(^|\.)microsoft\.com$/},
    {id: 'meta', label: 'Meta', words: /\bmeta\b|\bllama\b/i, site: /(^|\.)meta\.com$/},
    {id: 'xai', label: 'xAI', words: /\bxai\b|\bgrok\b/i, site: /(^|\.)x\.ai$/}
  ];
  function urlHost(url) {
    var m = /^https?:\/\/([^\/?#:]+)/i.exec(text(url));
    return m ? m[1].toLowerCase().replace(/^www\./, '') : '';
  }
  // The maker whose own site a story links, or ''.
  function aiMakerSite(story) {
    var host = urlHost(story && story.url);
    var maker = host ? AI_MAKERS.filter(function(m) { return m.site.test(host); })[0] : null;
    return maker ? maker.id : '';
  }
  // The makers a story is about: those its headline names or whose own site it
  // links; failing both, those its body names ("Microsoft debuts six AI models"
  // is Microsoft's story, however many rivals its body mentions).
  function aiMakersOf(story) {
    if (!story || typeof story !== 'object') return [];
    var head = text(story.headline), site = aiMakerSite(story);
    var found = AI_MAKERS.filter(function(m) { return m.words.test(head) || m.id === site; });
    if (!found.length) found = AI_MAKERS.filter(function(m) { return m.words.test(text(story.body)); });
    return found.map(function(m) { return m.id; });
  }
  function aiMakerLabel(id) {
    var maker = AI_MAKERS.filter(function(m) { return m.id === id; })[0];
    return maker ? maker.label : id;
  }
  // The last fourteen days' ai stories and AI picks, by maker: {days, stories,
  // counts: {id: n}, ownSite: {id: n}}. A story naming two makers counts for both.
  function aiMakerTally(byDay, todayKey) {
    var since = dayBefore(todayKey, AI_MAKER_DAYS), counts = {}, ownSite = {}, stories = 0, days = 0;
    AI_MAKERS.forEach(function(m) { counts[m.id] = 0; ownSite[m.id] = 0; });
    Object.keys(byDay).filter(function(key) { return key >= since; }).forEach(function(key) {
      var briefing = byDay[key], pick = briefing.ai_pick && typeof briefing.ai_pick === 'object' ? [briefing.ai_pick] : [];
      days++;
      (Array.isArray(briefing.sections.ai) ? briefing.sections.ai : []).concat(pick).forEach(function(story) {
        if (!story || typeof story !== 'object' || !text(story.headline)) return;
        stories++;
        aiMakersOf(story).forEach(function(id) { counts[id]++; });
        var site = aiMakerSite(story);
        if (site) ownSite[site]++;
      });
    });
    return {days: days, stories: stories, counts: counts, ownSite: ownSite};
  }
  function aiSectionRules(context) {
    var tally = context && context.recent && context.recent.aiMakers;
    var lines = [
      '',
      'AI SECTION — across the makers:',
      '- The ai section is what AI makers released or changed that bears on his work, from all of them: OpenAI, Anthropic, Google, Microsoft, Meta and the rest. Search for each one\'s news on its own, not only for "AI news": a search engine ranks a maker\'s own help and release-note pages high, and that says nothing about how much the news matters.',
      '- At most one ai story may link to a maker\'s own pages (its help centre, docs, blog or newsroom). When an independent report covers the same news, link that instead.',
      '- An independent report is a news outlet\'s article on that one release or change, by a journalist at a tech or business publication. A page rounding up a month\'s updates, a release or changelog tracker, an SEO guide, or a reseller\'s, partner\'s or consultancy\'s blog is not one, and a story linking one is removed. When no outlet has reported a release and it is not his one maker page, leave it out.',
      '- When two AI stories are equally worth his time, take the one from the maker he has heard least from lately.'
    ];
    if (!tally || !tally.stories) return lines;
    var named = AI_MAKERS.map(function(m) { return {label: m.label, n: tally.counts[m.id] || 0, own: tally.ownSite[m.id] || 0}; })
      .sort(function(a, b) { return b.n - a.n; });
    lines.push('- In the last ' + AI_MAKER_DAYS + ' days his ai section and AI picks had ' + tally.stories + ' stor' + (tally.stories === 1 ? 'y' : 'ies') + ' (one naming two makers counts for both): ' +
      named.map(function(m) { return m.label + ' ' + m.n + (m.own ? ' (' + m.own + ' linking its own pages)' : ''); }).join(', ') + '.');
    if (tally.stories >= 4 && named[0].n * 2 > tally.stories) {
      lines.push('- ' + named[0].label + ' had more than half of them. Today a story about ' + named[0].label + ' needs to be clearly the biggest AI news of the day; otherwise give the room to another maker\'s news, or leave the ai section short.');
    }
    return lines;
  }
  // ── AI sources: a report or the maker's own page, never a roundup ──
  //
  // 7 Dec 2026, Opus's first weekday: both ai stories linked roundups, a
  // changelog aggregator ("Claude Updates by Anthropic - December 2026",
  // releasebot.io) and a consultancy's guide ("Microsoft 365 Copilot Licensing
  // Changes: December 2026 Guide", 2tolead.com). The rule allowing one maker
  // page had sent it to any other page about the news. None of the 56 ai
  // links from 1 Oct to 6 Dec was a roundup. A roundup names no single release
  // and its reader cannot tell what changed, so the story is dropped, as a
  // wildcard is without a searched link. A maker's own "what's new" page is a
  // primary source and stays (one a day, by the rule above).
  var AI_ROUNDUP_HOSTS = /(^|\.)(releasebot\.io)$/;
  // A title ending on a month and year ("… - December 2026", "December 2026
  // Guide"), or one that calls itself a roundup.
  var AI_ROUNDUP_TITLE = /\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+20\d\d\s*(?:guide|roundup|round-up|recap|digest|edition|updates?|release notes)?\s*[)\]]?\s*$|\bwhat['’]s new\b|\beverything new\b|\b(?:weekly|monthly) (?:roundup|round-up|recap|digest)\b|\bchangelog\b/i;
  // Not the address: news sites end slugs on a month too
  // (".../microsoft-copilot-price-december-2026").
  // 'aggregator', 'roundup' or '' for an ai story or pick.
  function aiRoundup(story) {
    if (!story || typeof story !== 'object') return '';
    var host = urlHost(story.url);
    if (host && AI_ROUNDUP_HOSTS.test(host)) return 'aggregator';
    if (aiMakerSite(story)) return '';
    return AI_ROUNDUP_TITLE.test(text(story.headline)) ? 'roundup' : '';
  }
  // Removes the ai stories, and the Wednesday pick, that link a roundup.
  // Returns {briefing, dropped: [{where, headline, url, why}]}; changes the
  // briefing in place.
  function dropAiRoundups(briefing) {
    var dropped = [];
    if (!briefing || typeof briefing !== 'object') return {briefing: briefing, dropped: dropped};
    var note = function(where, story, why) { dropped.push({where: where, headline: text(story.headline).slice(0, 160), url: text(story.url).slice(0, 300), why: why}); };
    var sections = briefing.sections;
    if (sections && Array.isArray(sections.ai)) {
      sections.ai = sections.ai.filter(function(story) {
        var why = aiRoundup(story);
        if (why) note('ai', story, why);
        return !why;
      });
    }
    var pickWhy = aiRoundup(briefing.ai_pick);
    if (pickWhy) {
      note('ai_pick', briefing.ai_pick, pickWhy);
      briefing.ai_pick = null;
    }
    return {briefing: briefing, dropped: dropped};
  }
  function aiPickRules(dateLabel, context) {
    if (!aiPickDay(dateLabel)) return [];
    var recent = context && context.recent && Array.isArray(context.recent.aiPicks) ? context.recent.aiPicks : [];
    return [
      '',
      'WEDNESDAY — ONE AI PICK FOR HIS WORK AND INCOME:',
      '- Today is Wednesday, so the JSON also has "ai_pick": ONE real AI tool, model release or new capability, announced or shipped in the last 14 days, that Bob could put to work this week in a step of his own work, or that opens paid work he could take on. It is not a story in the ai section and does not count toward the item budget.',
      '- Search for it on its own, apart from the news, and across the makers (ChatGPT, Claude, Gemini, Copilot and the rest), not only the first results: new features in AI assistants, in Excel, Word and PDF tools, and AI for accounting, audit, claims handling or document review.',
      '- When two picks fit his work equally well, take the one from a different maker than his recent picks.',
      '- step is exactly one of: ' + AI_PICK_STEPS.map(function(s) { return s.id + ' (' + s.ask + ')'; }).join('; ') + '.',
      '- headline, source and url follow the story rules: the url is the maker\'s announcement or a reputable report, copied exactly from a web search result for this briefing, and never a roundup or tracker page (the ai section\'s rule). Without one, set ai_pick to null.',
      '- what: 1-2 sentences on what it is and what it does, as reported.',
      '- use: 2-3 sentences on exactly how he would use it in that step: what he gives it, what he gets back, and what he still checks himself. Concrete enough to try this week, in the words of his work (the RFI, the workbook, the invoice, the report).',
      '- payoff: one sentence on what it could save him in that step, or what he could sell on the back of it, as an estimate for him to test ("could cut", "might let you offer"). Never an invented figure, percentage or price.',
      '- care: one sentence on the risk. Claim files hold insurers\' and claimants\' confidential information: say whether it can be used without uploading claim documents, or that he must check his insurer clients\' rules on AI tools first; add any accuracy risk (figures it may invent, formulas to recheck).',
      '- Prefer something he can try himself today (a chat assistant, Excel, Word, a desktop tool) over an enterprise platform sold to insurers. Not a general "AI will change claims" story, not a funding round, and not a pick he was given recently' + (recent.length ? ' (listed below)' : '') + '.',
      '- If nothing real fits a step of his work this week, set ai_pick to null. A missing pick is honest; a stretched one wastes his time.'
    ].concat(recent.length ? ['Recent AI picks, not to repeat:'].concat(recent.map(function(p) {
      var makers = Array.isArray(p.makers) && p.makers.length ? ' (' + p.makers.map(aiMakerLabel).join(', ') + ')' : '';
      return '- ' + (p.dateLabel || p.dateKey) + ': ' + p.headline + makers;
    })) : []);
  }
  // What the app shows and stores of a pick: known fields, bounded, a known
  // step and a web address. Null without the fields the card exists for. The
  // server additionally drops it unless the search returned its page.
  function cleanAiPick(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    var step = text(raw.step), url = text(raw.url);
    var headline = clipText(raw.headline, 200), what = clipText(raw.what, 500), use = clipText(raw.use, 700), care = clipText(raw.care, 400);
    if (!headline || !what || !use || !care || !AI_PICK_STEPS.some(function(s) { return s.id === step; })) return null;
    return {step: step, headline: headline, what: what, use: use, payoff: clipText(raw.payoff, 300), care: care, source: clipText(raw.source, 120),
      url: /^https?:\/\//i.test(url) ? url.slice(0, 600) : '', grounded: raw.grounded === true};
  }

  // ── His work, and his accounts ──
  //
  // Measured on his own files (Jun–Sep 2026, about 190 claims): half are
  // third-party property damage claims for QBE (vehicles striking utility and
  // road assets), argued over how the asset owner built its invoice; about one
  // in six is loss of income for heavy-vehicle operators; most of the rest is
  // first-party BI for small businesses, mostly for Allianz. The generic
  // "insurance and BI" steer produced generic stories and "insurers are
  // exposed" lines. This names the numbers his work turns on, so a story is
  // judged by whether it moves one. Themes only: no claim, person or amount.
  // ── His profile (About you) ──
  //
  // One profile, kept on the About you page, that every AI feature reads: the
  // briefing, Ask Daybook, Go deeper, the meeting brief, the weekly read and
  // deep research. Before 1 Oct 2026 each carried its own hard-coded copy,
  // worded differently, none of which he could see or change. The defaults are
  // the briefing's words, so an unedited profile gives the briefing exactly the
  // prompt it had. Only facts about him are editable: the rules for using them
  // (relevance, grounding, no invented links, no advice) stay here in code.
  var PROFILE_FIELDS = [
    {key: 'work', label: 'Your work', max: 300, hint: 'Who you are and who you work for, in a sentence or two.'},
    {key: 'files', label: 'Your clients and files', max: 1200, hint: 'One line per kind of file, biggest share first.'},
    {key: 'matters', label: 'What moves your numbers', max: 900, hint: 'The costs, rates, rulings and events a story has to move to earn its place.'},
    {key: 'lookFor', label: 'What to look out for', max: 700, hint: 'What the briefing searches for before it fills sections with general news.'},
    {key: 'other', label: 'Anything else Daybook should know', max: 600, hint: 'Optional. Every AI feature keeps it in mind.'}
  ];
  var DEFAULT_PROFILE = {
    work: 'A forensic business-interruption and claims-quantum specialist working for Australian insurers (mainly QBE and Allianz) and their solicitors, and with Philippine consulting firms.',
    files: [
      "Most of his files are third-party property damage claims for QBE: vehicles striking utility and road assets (power and Stobie poles, streetlights, traffic signals, bridge rails, telco cable, awnings). The argument is over how the asset owner built its invoice: betterment and the asset's age, overheads and margins, labour and contractor rates, traffic control, incident response and plant hire.",
      'The next biggest share is loss of income for heavy-vehicle operators (prime movers, haulage, couriers) after an accident: downtime, parts and repair lead times, replacement hire, idle fleet and saved costs.',
      'Then first-party business interruption for small businesses (food, health clinics, retail, trades), mostly for Allianz, after power outages or surges, storms and hail, refrigeration failure or impact damage.'
    ].join('\n'),
    matters: 'electricity network costs and labour agreements (AER determinations, linesworker and contractor rates, pole replacement programmes), road-authority repair and incident-cost recovery, traffic-management rules and rates, truck parts and repair times, prime-mover hire and freight rates, fuel and driver wages, court rulings on betterment, overheads, loss of use or expert accounting evidence, grid outages and severe weather that stop small businesses trading, and how QBE and Allianz handle claims.',
    lookFor: 'electricity network charges, AER or AEMC decisions and linesworker or contractor agreements; road-authority repair and incident costs; heavy-vehicle repair times, parts shortages, prime-mover hire and freight rates; outages and severe weather stopping Australian small businesses; and news naming his accounts.',
    other: ''
  };
  // Bounded fields. A missing field is the default; a box he emptied stays
  // empty and is left out, except his work, which every prompt opens with.
  function cleanProfile(raw) {
    raw = raw && typeof raw === 'object' ? raw : {};
    var out = {};
    PROFILE_FIELDS.forEach(function(field) {
      var value = raw[field.key];
      if (typeof value !== 'string') { out[field.key] = DEFAULT_PROFILE[field.key]; return; }
      value = value.split('\n').map(function(line) { return line.replace(/\s+/g, ' ').trim(); }).filter(Boolean).join('\n');
      out[field.key] = value.slice(0, field.max).trim();
    });
    if (!out.work) out.work = DEFAULT_PROFILE.work;
    return out;
  }
  function isDefaultProfile(raw) {
    var profile = cleanProfile(raw);
    return PROFILE_FIELDS.every(function(field) { return profile[field.key] === DEFAULT_PROFILE[field.key]; });
  }
  function sentence(value) { return /[.!?]$/.test(value) ? value : value + '.'; }
  // "Bob is a forensic…" when his work reads that way, else "About Bob: …".
  function profileIdentity(raw) {
    var work = cleanProfile(raw).work.replace(/\n/g, ' ');
    var article = /^(a|an)\s/i.exec(work);
    return article ? 'Bob is ' + article[1].toLowerCase() + work.slice(article[1].length) : 'About Bob: ' + sentence(work);
  }
  // The short form the other AI features carry (not the briefing's search list).
  function profileBrief(raw) {
    var profile = cleanProfile(raw), files = profile.files.split('\n').filter(Boolean);
    var lines = [profileIdentity(profile)];
    if (files.length) lines.push('His files: ' + files.join(' '));
    if (profile.matters) lines.push('What moves his numbers: ' + sentence(profile.matters));
    if (profile.other) lines.push('Also: ' + sentence(profile.other.replace(/\n/g, ' ')));
    return lines;
  }
  function workRules(raw) {
    var profile = cleanProfile(raw);
    var lines = ['', 'HIS WORK — what the insurance, interruptions and global sections are for:'];
    profile.files.split('\n').filter(Boolean).forEach(function(line) { lines.push('- ' + line); });
    if (profile.matters) lines.push('- A story earns its place when it moves one of those numbers or triggers: ' + sentence(profile.matters));
    lines.push('- Say in the relevance line which of his numbers it moves, in plain words (for example: a linesworker pay rise flows into every pole-strike invoice the network sends). If the best you can say is that insurers are exposed, the story has not earned its place.');
    if (profile.lookFor) lines.push('- Before filling the interruptions and global sections with general news, search specifically for: ' + sentence(profile.lookFor) + ' Use what you find when it clears the bar. A fetched list, where given, also carries electricity-network and trucking trade news.');
    // 6 Oct 2026: the search found the AER's Transgrid decision, due 21 Oct, and
    // it became only the watch line; no network story ran on 3-6 Oct, though
    // about half his files are vehicles striking network assets. Asked for only
    // while his profile still has network work in it.
    if (/network|pole|utilit/i.test([profile.files, profile.matters, profile.lookFor].join(' '))) {
      lines.push('- Run at least one search on the electricity networks themselves, separately from general news: AER determinations and cost pass-throughs, network repair and contractor costs, and the network businesses among his accounts by name.');
      lines.push('- A network, road-asset or heavy-vehicle story that clears the bar runs as a story (interruptions, or insurance when it is on the fetched list) with its url. Never leave one only in the watch line: when the one thing to watch is on these beats, the story behind it is in the briefing too, and the watch says what to look for next.');
    }
    if (profile.other) lines.push('- Also keep in mind: ' + sentence(profile.other.replace(/\n/g, ' ')));
    lines.push('- This steers priority only. It never overrides grounding, the item budget or the relevance definitions above.');
    return lines;
  }

  // The organisations his files involve, as a starter list until he keeps his
  // own (Evidence, Your accounts). Names only.
  var ACCOUNT_KINDS = ['insurer', 'broker', 'utility', 'road', 'telco', 'law', 'client', 'other'];
  var DEFAULT_ACCOUNTS = [
    {name: 'QBE', aliases: ['QBE Insurance'], kind: 'insurer'},
    {name: 'Allianz', aliases: ['TIO', 'Territory Insurance Office'], kind: 'insurer'},
    {name: 'SA Power Networks', aliases: ['SAPN'], kind: 'utility'},
    {name: 'Essential Energy', aliases: [], kind: 'utility'},
    {name: 'Powercor', aliases: ['CitiPower', 'United Energy'], kind: 'utility'},
    {name: 'AusNet', aliases: ['AusNet Services'], kind: 'utility'},
    {name: 'Energex', aliases: [], kind: 'utility'},
    {name: 'Ergon Energy', aliases: ['Ergon'], kind: 'utility'},
    {name: 'Endeavour Energy', aliases: [], kind: 'utility'},
    {name: 'Ausgrid', aliases: [], kind: 'utility'},
    {name: 'Jemena', aliases: [], kind: 'utility'},
    {name: 'Transport for NSW', aliases: ['TfNSW'], kind: 'road'},
    {name: 'SA DIT', aliases: ['Department for Infrastructure and Transport'], kind: 'road'},
    {name: 'VicRoads', aliases: ['Department of Transport and Planning'], kind: 'road'},
    {name: 'Transport and Main Roads', aliases: ['TMR'], kind: 'road'},
    {name: 'Optus', aliases: [], kind: 'telco'},
    {name: 'NBN Co', aliases: ['NBN'], kind: 'telco'},
    {name: 'Telstra', aliases: [], kind: 'telco'},
    {name: 'SMD Lawyers', aliases: [], kind: 'law'},
    {name: 'Hall & Wilcox', aliases: [], kind: 'law'},
    {name: 'Hoyle Da Silva', aliases: [], kind: 'law'},
    {name: 'DWF', aliases: [], kind: 'law'},
    {name: 'Sedgwick', aliases: [], kind: 'broker'}
  ];
  // Known fields, bounded: at most 40 accounts of six aliases, no duplicates.
  function cleanAccounts(raw) {
    var seen = {};
    return (Array.isArray(raw) ? raw : []).filter(function(item) { return item && typeof item === 'object' && text(item.name); }).map(function(item) {
      return {name: clipText(item.name, 60), aliases: (Array.isArray(item.aliases) ? item.aliases : []).map(function(alias) { return clipText(alias, 60); }).filter(Boolean).slice(0, 6),
        kind: ACCOUNT_KINDS.indexOf(item.kind) >= 0 ? item.kind : 'other'};
    }).filter(function(item) { var key = item.name.toLowerCase(); if (seen[key]) return false; seen[key] = true; return true; }).slice(0, 40);
  }
  function accountKey(value) { return text(value).toLowerCase().replace(/[^a-z0-9&]+/g, ' ').trim(); }
  // The accounts a piece of text names, in list order: whole words or phrases
  // only, so "Ergon" never matches inside another word.
  function accountsInText(value, accounts) {
    var hay = ' ' + accountKey(value) + ' ';
    return cleanAccounts(accounts).filter(function(account) {
      return [account.name].concat(account.aliases).some(function(term) { var key = accountKey(term); return key.length >= 2 && hay.indexOf(' ' + key + ' ') >= 0; });
    }).map(function(account) { return account.name; });
  }
  function accountsRules(context) {
    if (!context || !cleanAccounts(context.accounts).length) return [];
    return [
      '',
      'HIS ACCOUNTS:',
      '- A HIS ACCOUNTS block near the end of this prompt names the organisations his files involve: the insurers he works for, the utilities, road authorities and telcos whose claims he assesses, and the firms that instruct him.',
      '- Search for news on them. A story that names one and is otherwise worth his attention should be preferred, and its relevance line says what it changes for his files.',
      // The same regenerate wrote "QBE and Allianz files" into an APRA story that
      // named neither, to satisfy the line above.
      '- Name an account in a relevance line only when the story itself is about that organisation. Never add an account\'s name to a story that does not mention it, not even as a comparison ("Allianz-style", "like QBE", "QBE\'s peers"); the app marks stories that name an account by itself.',
      '- A passing mention does not earn a story its place, and a quiet day for his accounts is normal. It is private context: never report the list, and never write as though anyone else can see it.'
    ];
  }
  function accountsBlock(context) {
    var accounts = context ? cleanAccounts(context.accounts) : [];
    if (!accounts.length) return [];
    return ['', 'HIS ACCOUNTS — private context, not news:', accounts.map(function(account) {
      return account.name + (account.aliases.length ? ' (' + account.aliases.join(', ') + ')' : '');
    }).join('; ')];
  }

  // Stories he follows (lib/story-follow.js, follows-<uid>): the headline he
  // followed and the last report on it, the most recently active first. All
  // twelve he can follow are listed, so news on any of them can be labelled, but
  // only the first eight are searched for: each may cost a search from the
  // build's fixed number, and it uses them all. Until 27 Dec 2026 a ninth was
  // left off the list without a word. The page asks this same function which
  // ones are searched for. The id is the label a story carries when it continues
  // one of them.
  var FOLLOWS_LISTED = 12, FOLLOWS_SEARCHED = 8, FOLLOW_ID = /^f[a-z0-9]{1,20}$/;
  function cleanFollows(raw) {
    return Object.keys(raw && typeof raw === 'object' ? raw : {}).map(function(id) {
      var item = raw[id] || {}, line = function(v) { return text(v).replace(/\s+/g, ' ').replace(/^update\s*:\s*/i, '').slice(0, 220); };
      var last = (Array.isArray(item.updates) ? item.updates : []).filter(function(u) { return u && line(u.headline) && /^\d{4}-\d{2}-\d{2}$/.test(u.day) && u.day > item.day; })
        .sort(function(a, b) { return a.day < b.day ? 1 : -1; })[0];
      return FOLLOW_ID.test(id) && line(item.headline) && /^\d{4}-\d{2}-\d{2}$/.test(item.day) ? {id: id, headline: line(item.headline), day: item.day, at: Number(item.at) || 0, last: last ? {headline: line(last.headline), day: last.day} : null} : null;
    }).filter(Boolean).sort(function(a, b) {
      // Same day: the one followed later first, so the page and the build agree.
      var x = (a.last || a).day, y = (b.last || b).day;
      return x !== y ? (x < y ? 1 : -1) : b.at - a.at || (a.id < b.id ? -1 : 1);
    }).slice(0, FOLLOWS_LISTED).map(function(f, i) { f.search = i < FOLLOWS_SEARCHED; return f; });
  }
  var FOLLOWS_UNSEARCHED = 'Listed, not searched for:';
  function followsRules(context) {
    var follows = context ? cleanFollows(context.follows) : [], more = follows.some(function(f) { return !f.search; });
    if (!follows.length) return [];
    return [
      '',
      'STORIES HE FOLLOWS:',
      '- A STORIES HE FOLLOWS block near the end of this prompt lists stories Bob asked to follow, each with the last report he was given.',
      '- Look for what has happened on each ' + (more ? 'one above the line "' + FOLLOWS_UNSEARCHED + '" ' : '') + 'since that report, with at most one search each. A material development (a new figure, decision, filing, date or reversal) earns a place in its usual section and counts toward the item budget; its body opens with what changed.',
      '- Nothing new is normal. Then leave the story out: never retell it, stretch a side story into it, or say that nothing changed.',
      '- It decides what you look for, not how relevant a story is, and every link and grounding rule applies as usual. It is private context: never mention that he follows a story.',
      // 23 Dec 2026: SA Power Networks cut 11,000 off for the fire danger in a
      // story he followed, and the app's word matching could not see the link.
      '- Label every story that continues one on the list by adding a field "follows" to that story object, holding the id in square brackets, such as "follows": "f1abc". This covers every section and stories from the fetched list, however different the wording or angle: what a forecast or warning led to, a response to it, a ruling, a cost, or its effect on a business or on cover.',
      '- The test for a label is the same event or dispute, not the same subject: another storm, another firm\'s case or a general piece on the topic gets none. One id at most per story; leave the field out otherwise. Write the id nowhere else. A label is no reason to include a story or to rate it higher.'
    ].concat(more ? ['- Spend no search on the ones below that line. When the fetched list, or a search made for another reason, turns up news on one of them, treat and label that story by the same rules.'] : []);
  }
  // A label counts only when it names a story the prompt listed. Changes the
  // stories in place and returns how many labels were kept and dropped.
  function checkFollowLabels(briefing, raw) {
    var known = cleanFollows(raw).map(function(f) { return f.id; }), out = {kept: 0, dropped: 0};
    var sections = briefing && briefing.sections && typeof briefing.sections === 'object' ? briefing.sections : {};
    Object.keys(sections).forEach(function(name) {
      (Array.isArray(sections[name]) ? sections[name] : []).forEach(function(story) {
        if (!story || typeof story !== 'object' || !text(story.follows)) { if (story) delete story.follows; return; }
        var id = text(story.follows).replace(/^\[|\]$/g, '');
        if (known.indexOf(id) >= 0) { story.follows = id; out.kept++; } else { delete story.follows; out.dropped++; }
      });
    });
    return out;
  }
  function followsBlock(context) {
    var follows = context ? cleanFollows(context.follows) : [];
    if (!follows.length) return [];
    return ['', 'STORIES HE FOLLOWS — private context, not news:'].concat(follows.map(function(f, i) {
      return (!f.search && follows[i - 1].search ? FOLLOWS_UNSEARCHED + '\n' : '') + '- [' + f.id + '] ' + f.headline + ' (' + f.day + ')' + (f.last ? '; last report: ' + f.last.headline + ' (' + f.last.day + ')' : '');
    }));
  }

  function feedbackRules(feedback) {
    if (!feedback || !feedback.block) return [];
    return [
      '',
      'READER FEEDBACK:',
      '- A READER FEEDBACK block near the end of this prompt lists recent stories Bob marked "more like this" or "less like this".',
      '- Use it to judge what kind of story is worth his attention today: favour the topics, angles and sections of the "more" list, and give the "less" kind lower priority or leave it out unless it bears directly on insurance, claims, business interruption or one of his open calls.',
      '- It is feedback, not news. Never report those stories again as new, and never mention the feedback itself in the briefing.',
      '- It adjusts priority only. It never overrides grounding, the item budget or the relevance definitions above.'
    ];
  }

  function feedbackBlock(feedback) {
    return feedback && feedback.block ? ['', feedback.block] : [];
  }

  // ── Reader feedback, from the votes ──
  //
  // Bob marks briefing stories "more like this" or "less like this" on Today
  // (lib/daily-boost.js keeps them on his synced Daily Boost days). Recent votes
  // become a short block of examples plus a per-section tally, so the model can
  // generalise the kind of story he finds useful without another model call.
  // Only the latest vote on each story counts, and a vote taken back (0) is none.
  // It lives here so the server generator and the copy button build the same
  // block from the same votes (functions/briefing-context.js re-exports it).
  var FEEDBACK_DAYS = 30, FEEDBACK_EXAMPLES = 10, DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;
  function feedbackKey(item) {
    var url = String(item.url || '').trim().toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/[?#].*$/, '').replace(/\/+$/, '');
    return url ? 'u:' + url : 'h:' + String(item.headline || '').trim().toLowerCase();
  }
  function shiftDayKey(dayKey, days) {
    return new Date(Date.parse(dayKey + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10);
  }
  // entries: the Daily Boost entries map. todayKey: PHT day key.
  // Returns {block, stats:{up, down, days}} or null when there is nothing to say.
  // The votes that count, newest first: {up, down}, each item {headline,
  // source, section, url, vote, day}. The About you page lists the same ones.
  function readerVotes(entries, todayKey) {
    if (!entries || typeof entries !== 'object' || !DAY_KEY.test(String(todayKey || ''))) return {up: [], down: []};
    var since = shiftDayKey(todayKey, -FEEDBACK_DAYS), latest = {}, order = [];
    Object.keys(entries).filter(function(key) { return DAY_KEY.test(key) && key > since && key <= todayKey; }).sort().forEach(function(key) {
      var list = entries[key] && Array.isArray(entries[key].feedback) ? entries[key].feedback : [];
      list.forEach(function(item) {
        if (!item || typeof item.headline !== 'string' || !item.headline.trim() || [1, -1, 0].indexOf(item.vote) < 0) return;
        var id = feedbackKey(item), at = order.indexOf(id);
        if (at >= 0) order.splice(at, 1);
        order.push(id); // most recently voted last
        latest[id] = {headline:item.headline.trim().slice(0, 160), source:String(item.source || '').slice(0, 60), section:String(item.section || '').slice(0, 20),
          url:String(item.url || '').slice(0, 600), vote:item.vote, day:key};
      });
    });
    var votes = order.map(function(id) { return latest[id]; }).filter(function(item) { return item.vote !== 0; }).reverse();
    return {up: votes.filter(function(item) { return item.vote === 1; }), down: votes.filter(function(item) { return item.vote === -1; })};
  }
  function buildReaderFeedback(entries, todayKey) {
    if (!entries || typeof entries !== 'object' || !DAY_KEY.test(String(todayKey || ''))) return null;
    var counted = readerVotes(entries, todayKey), up = counted.up, down = counted.down, votes = up.concat(down);
    if (!up.length && !down.length) return null;
    function line(item) { return '- ' + (item.section ? '[' + item.section + '] ' : '') + item.headline + (item.source ? ' (' + item.source + ')' : ''); }
    function tally(list) {
      var counts = {};
      list.forEach(function(item) { if (item.section) counts[item.section] = (counts[item.section] || 0) + 1; });
      return Object.keys(counts).sort(function(a, b) { return counts[b] - counts[a] || a.localeCompare(b); }).map(function(name) { return name + ' ' + counts[name]; }).join(', ');
    }
    var lines = ["READER FEEDBACK — Bob's reactions to recent briefing stories (last " + FEEDBACK_DAYS + ' days):'];
    if (up.length) lines = lines.concat(['More like this:'], up.slice(0, FEEDBACK_EXAMPLES).map(line));
    if (down.length) lines = lines.concat(['Less like this:'], down.slice(0, FEEDBACK_EXAMPLES).map(line));
    var bySection = [tally(up) && 'more useful — ' + tally(up), tally(down) && 'less useful — ' + tally(down)].filter(Boolean);
    if (bySection.length) lines.push('By section: ' + bySection.join('; ') + '.');
    var days = {};
    votes.forEach(function(item) { days[item.day] = true; });
    return {block:lines.join('\n'), stats:{up:up.length, down:down.length, days:Object.keys(days).length}};
  }

  // Rules for supplied market and weather numbers.
  //
  // WHY: the rule this replaces read "Market values should be current and
  // realistic", which is a request for plausible fiction — and these numbers sit
  // at the very top of the page, so a wrong PSEi print discredits every story
  // under it. The model is now given the real figures and told not to produce
  // any of its own. The server overwrites them afterwards regardless
  // (market-facts.applyFacts), for the same reason grounded URLs are verified
  // rather than trusted: an instruction is a request, not a guarantee.
  //
  // The prose stays the model's job. It is being handed arithmetic it cannot do
  // and asked for the explanation it can.
  function factsRules(facts) {
    if (!facts || !facts.lines || !facts.lines.length) return [];
    var rules = [
      '',
      'MARKET AND WEATHER FACTS — these override the example values in the schema:',
      '- A VERIFIED FIGURES block near the end of this prompt carries real, already-fetched numbers with the date each was observed.',
      '- Copy those figures verbatim into the matching fields. Do not recalculate, re-round, refresh or "update" them, and do not substitute a number you believe is more current.',
      '- Do not produce a market, FX or weather figure of your own for any field the block covers. These fields are not yours to estimate.',
      '- The prose around them IS yours: the peso driver and the weather impact note still need writing, and should be consistent with the supplied numbers.'
    ];
    if (facts.missing && facts.missing.length) {
      rules.push('- No verified figure was available for: ' + facts.missing.join(', ') +
        '. Leave those fields as empty strings. Do not fill them from your own knowledge or from a web search — a blank is honest and a guess is not.');
    }
    return rules;
  }

  // ── optional content blocks ───────────────────────────────────────────────

  function factsBlock(facts) {
    if (!facts || !facts.lines || !facts.lines.length) return [];
    return ['', 'VERIFIED FIGURES:'].concat(facts.lines);
  }

  // ── Recent briefings: no reruns ──
  //
  // Fourteen briefings (7–26 Sep) had up to 5–7 of ~13 stories re-running from
  // the three before, and the same watch event two days in a row: the model was
  // never shown what it had already told Bob. The last three briefings'
  // headlines and watch lines now come with the prompt, so a repeat has to earn
  // its place as an update and say what changed. Five days since 18 Nov 2026:
  // the AXIMA freight update and an APRA piece from 14 Nov came back on 18 Nov,
  // one day past a three-day list. The links and headlines of the last fourteen days
  // are kept too, so a story Bob was already given is dropped (dropLinkReruns)
  // unless it is a declared update. Links alone, for seven days, until 20 Dec
  // 2026: in the 45 days before, four stories came back 9 to 12 days later, two
  // of them high. Three had the same link; on 19 Dec the story that led the 9
  // Dec push was back under its old headline at a new link.
  var RECENT_SHOWN = 5, RECENT_HEADLINES = 14, RECENT_LINK_DAYS = 14;
  var SECTION_ORDER = ['global', 'ph', 'insurance', 'interruptions', 'ai', 'markets', 'ev'];

  // ── Recent ahas: a read he has not had ──
  //
  // 27-29 Nov 2026 the aha was about fuel three days running ("Fuel invoices
  // become the cleaner PH BI signal", "Fuel has become a claims-evidence
  // problem", "Fuel relief shifts the dispute to downtime evidence"). From 30
  // Sep, fuel, diesel or crude was the subject of 14 of 33 ahas, freight and
  // parts delays of 10, and 12 of the 33 shared a subject with an aha from the
  // three days before. 8 and 19 Nov made the same point eleven days
  // apart. The model never saw its earlier ahas: the rerun memory covered
  // stories, links, watch lines and the wildcard. Now the last fourteen days'
  // aha titles come with the prompt, and dropAhaRepeat drops an aha on a
  // subject the aha had in the last three days, or one restating a recent
  // title. The subjects are the ones it kept returning to; any other repeat is
  // left to the prompt and the restated-title test.
  //
  // 8 Dec 2026: then no aha at all from 1 Dec (1 in 9 days against 24 in 29
  // before), from gpt-5.5 and from Opus alike. The list tagged each title with
  // its subject (fuel, the grid, freight, weather: his core work), and a rule
  // banned reusing a title's "frame" ("X is becoming a Y"), the shape nearly
  // every claim takes. The models read both as a ban: "the only real links
  // today run through diesel, freight and parts costs, which recent ahas
  // already covered" (Opus, 3 Dec). Tested on the 1-8 Dec stories (Opus, aha
  // only): 2 of 8 days with those rules, 5 of 8 without, every one passing
  // dropAhaRepeat. So the titles come untagged, the frame rule is gone, and
  // the prompt says a new point on a familiar subject is fine; the computed
  // check still stops the same subject three days running.
  var AHA_RECENT_DAYS = 14, AHA_SUBJECT_DAYS = 3;
  var AHA_SUBJECTS = [
    {id: 'fuel', label: 'fuel', test: /\b(fuels?|diesel|petrol|gasoline|crude|oil|opec|refin\w*|pump)\b/i},
    {id: 'freight', label: 'freight and parts delays', test: /\b(freight|shipping|ports?|berths?|demurrage|parts|imports?|containers?)\b/i},
    {id: 'grid', label: 'the grid and power outages', test: /\b(grid|power|outages?|blackouts?|electricity|utility|utilities|poles?)\b/i},
    {id: 'rates', label: 'inflation and interest rates', test: /\b(cpi|inflation|rba|bsp|rate (?:hikes?|cuts?)|discount[- ]rate|interest rates?)\b/i},
    {id: 'weather', label: 'storms and weather', test: /\b(storms?|el ni[ñn]o|la ni[ñn]a|heat|heatwaves?|bushfires?|fires?|floods?|flooding|cyclones?|typhoons?|hail)\b/i}
  ];
  function ahaSubjects(title) {
    var t = text(title);
    return AHA_SUBJECTS.filter(function(s) { return s.test.test(t); }).map(function(s) { return s.id; });
  }
  function ahaSubjectLabel(id) {
    var s = AHA_SUBJECTS.filter(function(x) { return x.id === id; })[0];
    return s ? s.label : id;
  }
  function dayBefore(dayKey, days) {
    return new Date(Date.parse(dayKey + 'T00:00:00Z') - days * 86400000).toISOString().slice(0, 10);
  }
  // A new briefing's aha against recent.ahas (buildRecentBriefings). Returns
  // {aha, dropped}: aha null and dropped {reason, subject, label, dateKey, title} when
  // its title is on a subject in recent.ahaBlocked, or restates a recent title
  // (the headline test countReruns uses).
  function dropAhaRepeat(aha, recent) {
    if (!aha || !text(aha.title)) return {aha: aha || null, dropped: null};
    var ahas = recent && Array.isArray(recent.ahas) ? recent.ahas : [];
    var blocked = recent && Array.isArray(recent.ahaBlocked) ? recent.ahaBlocked : [];
    var subject = ahaSubjects(aha.title).filter(function(id) { return blocked.indexOf(id) >= 0; })[0];
    if (subject) {
      var by = ahas.filter(function(old) { return old.subjects.indexOf(subject) >= 0; })[0];
      return {aha: null, dropped: {reason: 'subject', subject: subject, label: ahaSubjectLabel(subject), dateKey: by ? by.dateKey : '', title: text(aha.title)}};
    }
    var same = ahas.filter(function(old) { return similarHeadline(aha.title, old.title); })[0];
    if (same) return {aha: null, dropped: {reason: 'restated', subject: '', label: '', dateKey: same.dateKey, title: text(aha.title)}};
    return {aha: aha, dropped: null};
  }
  function shortText(value, max) {
    var flat = text(value).replace(/\s+/g, ' ');
    return flat.length > max ? flat.slice(0, max - 1) + '…' : flat;
  }
  // archive: [{dateKey, briefing}] in any order; todayKey: PHT day. Same-day
  // briefings are skipped, as the watch follow-up does, so a regenerated
  // briefing is not told its own stories from an hour ago are old news.
  // Returns {days:[{dateKey, dateLabel, items:[{section, headline}], watch}], links, titles, ahas, ahaBlocked, stats} or null.
  // days: the last five briefings before today. links and titles: linkKey
  // and titleKey of every story and wildcard in briefings from the last
  // fourteen calendar days. ahas and ahaBlocked: see dropAhaRepeat.
  function linkKey(url) {
    var raw = text(url);
    if (!/^https?:\/\//i.test(raw)) return '';
    var parts = raw.replace(/^https?:\/\//i, '').replace(/^www\./i, '').split('#')[0].split('?');
    var query = (parts[1] || '').split('&').filter(function(pair) { return pair && !/^(utm_[a-z]+|fbclid|gclid|ref)=/i.test(pair); }).join('&');
    return (parts[0].replace(/\/+$/, '') + (query ? '?' + query : '')).toLowerCase();
  }
  // A headline word for word, whatever its punctuation, case or "Update:". Under
  // four words it could be two different stories, so it has no key.
  function titleKey(value) {
    var key = headlineKey(text(value).replace(/^\s*update\s*:/i, ''));
    return key.split(' ').length >= 4 ? key : '';
  }
  // Whether a recent briefing ran this page or this headline. recent: what
  // buildRecentBriefings returned, or null.
  function alreadyGiven(url, headline, recent) {
    var links = recent && Array.isArray(recent.links) ? recent.links : [], titles = recent && Array.isArray(recent.titles) ? recent.titles : [];
    var link = linkKey(url), title = titleKey(headline);
    return (!!link && links.indexOf(link) >= 0) || (!!title && titles.indexOf(title) >= 0);
  }
  function buildRecentBriefings(archive, todayKey) {
    if (!DAY_KEY.test(String(todayKey || ''))) return null;
    var byDay = {};
    (Array.isArray(archive) ? archive : []).forEach(function(row) {
      var key = row && String(row.dateKey || '');
      if (!DAY_KEY.test(key) || key >= todayKey || byDay[key] || !row.briefing || typeof row.briefing.sections !== 'object' || !row.briefing.sections) return;
      byDay[key] = row.briefing;
    });
    var days = Object.keys(byDay).sort().reverse().slice(0, RECENT_SHOWN).map(function(key) {
      var briefing = byDay[key], items = [];
      SECTION_ORDER.forEach(function(section) {
        (Array.isArray(briefing.sections[section]) ? briefing.sections[section] : []).forEach(function(story) {
          if (!story || !text(story.headline) || items.length >= RECENT_HEADLINES) return;
          // A high is marked, so a running story is not high every day by default.
          var item = {section: section, headline: shortText(story.headline, 160)};
          if (text(story.relevance_level).toLowerCase() === 'high') item.high = true;
          items.push(item);
        });
      });
      var wildcard = briefing.wildcard && typeof briefing.wildcard === 'object' ? shortText(briefing.wildcard.headline, 160) : '';
      return {dateKey: key, dateLabel: shortText(briefing.date, 60), items: items, watch: shortText(briefing.watch, 220), wildcard: wildcard};
    }).filter(function(day) { return day.items.length || day.watch || day.wildcard; });
    if (!days.length) return null;
    var links = [], titles = [], since = new Date(Date.parse(todayKey + 'T00:00:00Z') - RECENT_LINK_DAYS * 86400000).toISOString().slice(0, 10);
    Object.keys(byDay).filter(function(key) { return key >= since; }).forEach(function(key) {
      var briefing = byDay[key], stories = [briefing.wildcard];
      Object.keys(briefing.sections).forEach(function(section) { if (Array.isArray(briefing.sections[section])) stories = stories.concat(briefing.sections[section]); });
      stories.forEach(function(story) {
        if (!story || typeof story !== 'object') return;
        var k = linkKey(story.url), title = titleKey(story.headline);
        if (k && links.indexOf(k) < 0) links.push(k);
        if (title && titles.indexOf(title) < 0) titles.push(title);
      });
    });
    // ahas: every aha title of the last fourteen calendar days, newest first.
    // ahaBlocked: the subjects of those from the last three days.
    var ahaSince = dayBefore(todayKey, AHA_RECENT_DAYS), subjectSince = dayBefore(todayKey, AHA_SUBJECT_DAYS), ahaBlocked = [];
    var ahas = Object.keys(byDay).sort().reverse().filter(function(key) { return key >= ahaSince; }).map(function(key) {
      var aha = byDay[key].aha, title = aha && typeof aha === 'object' ? shortText(aha.title, 140) : '';
      return title ? {dateKey: key, dateLabel: shortText(byDay[key].date, 60), title: title, subjects: ahaSubjects(title)} : null;
    }).filter(Boolean);
    ahas.forEach(function(aha) {
      if (aha.dateKey >= subjectSince) aha.subjects.forEach(function(id) { if (ahaBlocked.indexOf(id) < 0) ahaBlocked.push(id); });
    });
    // aiPicks: the last Wednesday AI picks in the archive, newest first (aiPickRules).
    var aiPicks = Object.keys(byDay).sort().reverse().map(function(key) {
      var pick = byDay[key].ai_pick, headline = pick && typeof pick === 'object' ? shortText(pick.headline, 160) : '';
      return headline ? {dateKey: key, dateLabel: shortText(byDay[key].date, 60), headline: headline, step: text(pick.step), makers: aiMakersOf(pick)} : null;
    }).filter(Boolean).slice(0, AI_PICK_RECENT);
    // aiMakers: the last fourteen days' ai stories and picks by maker (aiSectionRules).
    return {days: days, links: links, titles: titles, ahas: ahas, ahaBlocked: ahaBlocked, aiPicks: aiPicks, aiMakers: aiMakerTally(byDay, todayKey),
      stats: {briefings: days.length, headlines: days.reduce(function(sum, day) { return sum + day.items.length; }, 0), ahas: ahas.length}};
  }
  // A new briefing's stories whose link or headline was in one of the last
  // fourteen days' briefings, unless the headline declares an "Update:". Returns
  // {sections, dropped:[{section, headline}]}; sections is a new object.
  function dropLinkReruns(briefing, recent) {
    var sections = briefing && briefing.sections && typeof briefing.sections === 'object' ? briefing.sections : {};
    var out = {}, dropped = [];
    Object.keys(sections).forEach(function(section) {
      if (!Array.isArray(sections[section])) { out[section] = sections[section]; return; }
      out[section] = sections[section].filter(function(story) {
        if (!story || typeof story !== 'object' || !alreadyGiven(story.url, story.headline, recent) || /^update\s*:/i.test(text(story.headline))) return true;
        dropped.push({section: section, headline: text(story.headline)});
        return false;
      });
    });
    return {sections: out, dropped: dropped};
  }
  function recentRules(context) {
    var recent = context && context.recent;
    if (!recent || !recent.days || !recent.days.length) return [];
    return [
      '',
      'RECENT BRIEFINGS — no reruns:',
      '- A RECENT BRIEFINGS block near the end of this prompt lists the headlines and watch lines Bob was given in his last briefings.',
      '- Do not run a story on the same event again unless something material changed since: a new figure, decision, filing, date, count or reversal. If it did, the headline must start with "Update: " and the body must open with what changed. Never retell the earlier story.',
      '- If nothing material changed, leave it out and spend the budget on something new. A shorter briefing beats a rerun.',
      // 3-6 Oct 2026: the Manila port stoppage was high three days running.
      '- An update on a story marked (high) in the block is high again only when what changed today would make him act this week. A story that is simply still running is med.',
      '- watch must not repeat either of the last two watch lines unless that event is decided or due today, and then it says what was decided or is due.',
      '- wildcard must not be a story, or a subject, listed as a Wildcard in the block.'
    ].concat(recent.ahas && recent.ahas.length ? [
      '- aha: a RECENT AHAS block near the end of this prompt lists the ahas Bob was given in the last fourteen days, so that today\'s is one he has not had: never the same point as one of them, and never on a subject that block lists under "Not today" (an aha on a listed subject is removed before Bob sees it). A new point on a subject he has had an aha on, or a title of the same shape, is fine.'
    ] : []);
  }
  function recentBlock(context) {
    var recent = context && context.recent;
    if (!recent || !recent.days || !recent.days.length) return [];
    var lines = ['', 'RECENT BRIEFINGS — already given to Bob, newest first:'];
    recent.days.forEach(function(day) {
      lines.push((day.dateLabel || day.dateKey) + ':');
      day.items.forEach(function(item) { lines.push('- [' + item.section + '] ' + (item.high ? '(high) ' : '') + item.headline); });
      if (day.watch) lines.push('  Watch: ' + day.watch);
      if (day.wildcard) lines.push('  Wildcard: ' + day.wildcard);
    });
    if (recent.ahas && recent.ahas.length) {
      lines.push('', 'RECENT AHAS — already given to Bob, newest first:');
      recent.ahas.forEach(function(aha) {
        // Untagged: a subject beside each title read as a subject he is done with.
        lines.push('- ' + (aha.dateLabel || aha.dateKey) + ': ' + aha.title);
      });
      if (recent.ahaBlocked && recent.ahaBlocked.length) lines.push('Not today (an aha in the last three days was on it): ' + recent.ahaBlocked.map(ahaSubjectLabel).join('; ') + '.');
    }
    return lines;
  }
  // How many of a new briefing's stories were declared updates, and how many
  // look like a recent headline without saying so — recorded on the briefing so
  // whether the rule holds can be read, not guessed. Similar means two or more
  // shared content words covering at least 60% of the shorter headline, the
  // same test the app uses for its New / Day N badges.
  var STOP = {the:1, and:1, for:1, with:1, from:1, into:1, over:1, after:1, amid:1, says:1, said:1, will:1, than:1, that:1, this:1, update:1};
  function contentWords(headline) {
    var out = {};
    text(headline).toLowerCase().replace(/[^a-z0-9$%.]+/g, ' ').split(' ').forEach(function(word) {
      word = word.replace(/^\.+|\.+$/g, '');
      if (word.length > 2 && !STOP[word]) out[word] = true;
    });
    return Object.keys(out);
  }
  function similarHeadline(a, b) {
    var wa = contentWords(a), wb = contentWords(b), shared = wa.filter(function(word) { return wb.indexOf(word) >= 0; }).length;
    return shared >= 2 && shared >= 0.6 * Math.min(wa.length, wb.length);
  }
  function countReruns(briefing, recent) {
    var seen = [], updates = 0, reruns = 0;
    ((recent && recent.days) || []).forEach(function(day) { day.items.forEach(function(item) { seen.push(item.headline); }); });
    var sections = briefing && briefing.sections && typeof briefing.sections === 'object' ? briefing.sections : {};
    Object.keys(sections).forEach(function(section) {
      (Array.isArray(sections[section]) ? sections[section] : []).forEach(function(story) {
        var headline = text(story && story.headline);
        if (!headline) return;
        if (/^update\s*:/i.test(headline)) updates++;
        else if (seen.some(function(old) { return similarHeadline(headline, old); })) reruns++;
      });
    });
    return {updates: updates, reruns: reruns};
  }

  // ── Monday: last week in your lines ──
  //
  // 19 Oct to 28 Nov 2026 he read the briefing every morning, about ten stories
  // a day, and the insurance and interruptions sections most. On a Monday the
  // briefing adds a look back: last week's stories and newly published Numbers,
  // sorted into the three kinds of file that make up his work (bob-work-profile,
  // from his own claim folders), each saying what it changes in an assessment.
  // It may only point at headlines and figures in the LAST WEEK block, and the
  // server drops any item it cannot match (cleanWeek), so nothing new is
  // reported here.
  var WEEK_LINES = [
    {id: 'network', label: 'Network and road assets', ask: 'third-party damage to power, road and telco assets struck by vehicles: repair and materials costs, labour, contractor and traffic-management rates, network determinations and cost pass-throughs, betterment, asset age and depreciation, overheads and margin'},
    {id: 'heavy', label: 'Heavy-vehicle loss of income', ask: 'heavy-vehicle operators off the road after a crash: downtime, repair and parts lead times, replacement-vehicle hire, freight rates, diesel and other saved or variable costs, idle fleet and mitigation'},
    {id: 'sme', label: 'Small-business BI', ask: 'first-party business interruption for small businesses (food, health clinics, retail, trades): power outages and surges, storms, hail and heat, cyber and IT outages, stock and refrigeration loss, BI cover wording and rulings, wages and running costs'}
  ];
  var WEEK_SECTIONS = ['insurance', 'interruptions', 'global'], WEEK_STORIES = 40, WEEK_NUMBERS = 10, WEEK_ITEMS = 5, WEEK_PER_LINE = 2;
  function dayOfWeek(dayKey) { return new Date(dayKey + 'T00:00:00Z').getUTCDay(); }
  function phtDay(iso) {
    var t = Date.parse(iso);
    return isFinite(t) ? new Date(t + 8 * 3600000).toISOString().slice(0, 10) : '';
  }
  // archive: [{dateKey, briefing}] as for buildRecentBriefings; changes: the
  // Numbers mirror's changes ([{title, summary, at, url, publisher}]). Only on
  // a Monday, and only with at least three things to look back on.
  // Returns {from, to, stories:[{dateKey, section, headline, relevance, url, high}], numbers:[{dateKey, title, summary, url}], stats} or null.
  function buildLastWeek(archive, todayKey, changes) {
    if (!DAY_KEY.test(String(todayKey || '')) || dayOfWeek(todayKey) !== 1) return null;
    var from = shiftDayKey(todayKey, -7), to = shiftDayKey(todayKey, -1), byDay = {}, seen = {}, stories = [], numbers = [];
    (Array.isArray(archive) ? archive : []).forEach(function(row) {
      var key = row && String(row.dateKey || '');
      if (!DAY_KEY.test(key) || key < from || key > to || byDay[key] || !row.briefing || !row.briefing.sections || typeof row.briefing.sections !== 'object') return;
      byDay[key] = row.briefing;
    });
    WEEK_SECTIONS.forEach(function(section) {
      Object.keys(byDay).sort().forEach(function(key) {
        (Array.isArray(byDay[key].sections[section]) ? byDay[key].sections[section] : []).forEach(function(story) {
          var headline = shortText(story && story.headline, 200), k = headlineKey(headline);
          if (!headline || seen[k] || stories.length >= WEEK_STORIES) return;
          seen[k] = true;
          var url = text(story.url);
          stories.push({dateKey: key, section: section, headline: headline, relevance: shortText(story.relevance, 260), url: /^https?:\/\//i.test(url) ? url : '', high: text(story.relevance_level).toLowerCase() === 'high'});
        });
      });
    });
    // One series published for several places (the diesel gate price for seven
    // cities, 23 Nov 2026) is one line: "Adelaide 246.4 c/L → 241.8 c/L; …".
    var weekChanges = (Array.isArray(changes) ? changes : []).filter(function(change) {
      var day = phtDay(change && change.at);
      return text(change && change.title) && day >= from && day <= to;
    });
    var prefix = function(title) { return text(title).split(', ')[0]; }, groups = {}, order = [];
    weekChanges.forEach(function(change) {
      var p = prefix(change.title), key = weekChanges.filter(function(c) { return prefix(c.title) === p; }).length > 1 ? 'g:' + p : 't:' + text(change.title);
      if (!groups[key]) { groups[key] = []; order.push(key); }
      groups[key].push(change);
    });
    order.forEach(function(key) {
      var list = groups[key], first = list[0], grouped = key.slice(0, 2) === 'g:';
      var title = shortText(grouped ? key.slice(2) : first.title, 200), k = headlineKey(title);
      if (seen[k] || numbers.length >= WEEK_NUMBERS) return;
      seen[k] = true;
      var summary = grouped ? list.map(function(c) {
        var place = text(c.title).slice(prefix(c.title).length + 2).split(' (')[0];
        return place + ' ' + text(c.summary).split(': ').pop().split(' (')[0];
      }).join('; ') : text(first.summary);
      var url = text(first.url);
      numbers.push({dateKey: phtDay(first.at), title: title, summary: shortText(summary, 400), url: /^https?:\/\//i.test(url) ? url : ''});
    });
    if (stories.length + numbers.length < 3) return null;
    return {from: from, to: to, stories: stories, numbers: numbers, stats: {stories: stories.length, numbers: numbers.length}};
  }
  function weekRules(context) {
    var week = context && context.week;
    if (!week) return [];
    return [
      '',
      'MONDAY — LAST WEEK IN HIS LINES:',
      '- Today is Monday, so the JSON also has "week": a look back at last week, built ONLY from the LAST WEEK block near the end of this prompt. It is not news, it does not count toward the item budget, and it never adds facts, figures, dates or names the block does not give.',
      '- Each item is {"line", "headline", "point"}. line is one of: ' + WEEK_LINES.map(function(line) { return line.id + ' (' + line.ask + ')'; }).join('; ') + '.',
      '- headline is copied exactly from the block: a story headline or a Numbers title.',
      '- point is one sentence, at most 35 words, on what it changes in an assessment of that kind: which number, cover question or piece of evidence it moves, and which way. Do not repeat the story\'s own relevance line; say what it means for that kind of file.',
      '- At most ' + WEEK_PER_LINE + ' items per line and ' + WEEK_ITEMS + ' in all. Prefer what moves a number in his files over what is merely about the field. A line with nothing that genuinely bears on it gets no item, and if nothing in the block does, week is [].'
    ];
  }
  function weekBlock(context) {
    var week = context && context.week;
    if (!week) return [];
    var lines = ['', 'LAST WEEK — what Bob was given ' + week.from + ' to ' + week.to + ':'];
    week.stories.forEach(function(story) { lines.push('- [' + story.dateKey + ' · ' + story.section + '] ' + (story.high ? '(high) ' : '') + story.headline + (story.relevance ? ' — ' + story.relevance : '')); });
    if (week.numbers.length) {
      lines.push('Numbers published last week:');
      week.numbers.forEach(function(n) { lines.push('- [' + n.dateKey + ' · Numbers] ' + n.title + (n.summary ? ' — ' + n.summary : '')); });
    }
    return lines;
  }
  // The model's week items held to the block: a known line, a headline that is
  // a story or Numbers title from it (the aha's matching), a bounded point, no
  // repeats, the per-line and total caps. Each keeps its source's day and link.
  function cleanWeek(raw, week) {
    if (!week || !Array.isArray(raw)) return null;
    var sources = week.stories.map(function(s) { return {kind: 'story', title: s.headline, dateKey: s.dateKey, url: s.url, section: s.section}; })
      .concat(week.numbers.map(function(n) { return {kind: 'number', title: n.title, dateKey: n.dateKey, url: n.url, section: 'numbers'}; }));
    var items = [], used = {}, perLine = {};
    raw.forEach(function(item) {
      if (!item || typeof item !== 'object' || items.length >= WEEK_ITEMS) return;
      var line = text(item.line), key = headlineKey(item.headline), point = clipText(item.point, 320);
      if (!WEEK_LINES.some(function(l) { return l.id === line; }) || !key || !point || (perLine[line] || 0) >= WEEK_PER_LINE) return;
      var match = sources.filter(function(s) { var other = headlineKey(s.title); return other === key || (key.length > 24 && (other.indexOf(key) >= 0 || key.indexOf(other) >= 0)); })[0];
      if (!match || used[match.title]) return;
      used[match.title] = true; perLine[line] = (perLine[line] || 0) + 1;
      items.push({line: line, headline: match.title, point: point, kind: match.kind, dateKey: match.dateKey, url: match.url, section: match.section});
    });
    return items.length ? {from: week.from, to: week.to, items: items} : null;
  }
  // A week already cleaned, as it is saved and read back: shape only, since
  // the archive it was matched against is not at hand.
  function keepWeek(week) {
    if (!week || typeof week !== 'object' || !Array.isArray(week.items) || !DAY_KEY.test(String(week.from || '')) || !DAY_KEY.test(String(week.to || ''))) return null;
    var items = week.items.filter(function(item) {
      return item && WEEK_LINES.some(function(l) { return l.id === item.line; }) && text(item.headline) && text(item.point);
    }).slice(0, WEEK_ITEMS).map(function(item) {
      var url = text(item.url);
      return {line: item.line, headline: clipText(item.headline, 200), point: clipText(item.point, 320), kind: item.kind === 'number' ? 'number' : 'story',
        dateKey: DAY_KEY.test(String(item.dateKey || '')) ? item.dateKey : '', url: /^https?:\/\//i.test(url) ? url : '', section: clipText(item.section, 20)};
    });
    return items.length ? {from: week.from, to: week.to, items: items} : null;
  }

  // A short, stable id for one story, used to keep "Go deeper" dossiers: its
  // link without scheme, www, query or fragment (else its headline), hashed
  // twice with FNV-1a so the app and the server compute the same key.
  function storyDossierKey(story) {
    var url = text(story && story.url).replace(/^https?:\/\//i, '').replace(/^www\./i, '').split('#')[0].split('?')[0].replace(/\/+$/, '').toLowerCase();
    var basis = url ? 'u:' + url : 'h:' + text(story && story.headline).toLowerCase().replace(/\s+/g, ' ');
    if (basis.length < 4) return '';
    function fnv(seed) {
      var hash = seed >>> 0;
      for (var i = 0; i < basis.length; i++) { hash ^= basis.charCodeAt(i); hash = Math.imul(hash, 16777619) >>> 0; }
      return hash.toString(36);
    }
    return 'd' + fnv(2166136261) + fnv(33554467);
  }

  // The briefing as it is saved and read back. Moved here from index.html's
  // normalise() on 1 Nov 2026, so the 05:40 server build saves exactly what a
  // tap of Generate saves. watch_followup and context are carried for the same
  // reason url/grounded are: anything not named here is silently deleted on
  // save, and the archive loses it for good.
  function normaliseBriefing(d) {
    var r = {date:d.date||'', markets:d.markets||null, peso:d.peso||d.fx||null, weather:d.weather||null, watch:d.watch||'', watch_source:d.watch_source||'', watch_followup:d.watch_followup||null, grounding:d.grounding||null, links:d.links||null, context:d.context||null, sections:{}};
    var secs = Array.isArray(d.sections) ? d.sections : Object.keys(d.sections).map(function(k){ return {id:k,stories:d.sections[k]}; });
    secs.forEach(function(sec) {
      r.sections[sec.id] = (sec.stories||[]).map(function(st) {
        return {
          headline:st.headline||'',
          body:st.body||'',
          source:st.source||'',
          // Carried through so a pasted briefing keeps the same provenance a
          // generated one has.
          url:st.url||'',
          grounded:st.grounded===true,
          groundedBy:st.groundedBy==='feed'||st.groundedBy==='search'?st.groundedBy:'',
          relevance:st.relevant===false?'':(st.relevance||''),
          relevance_level:st.relevance_level||'',
          // The insurance and interruptions sections carry a named thing to
          // check and a timeframe; they only survive the save because they
          // are named here.
          watch_metric:st.watch_metric||'',
          horizon:st.horizon||'',
          // The followed story this one continues (checkFollowLabels).
          follows:FOLLOW_ID.test(text(st.follows))?text(st.follows):''
        };
      });
    });
    // The aha and wildcard are cleaned against the briefing itself, so a
    // briefing pasted from an outside AI is held to the same as a generated one.
    r.aha = cleanAha(d.aha, r.sections);
    r.wildcard = cleanWildcard(d.wildcard, r.date);
    // Monday's look back, already matched by the server (cleanWeek).
    r.week = keepWeek(d.week);
    // Wednesday's AI pick; its link was matched by the server (finishBriefing).
    r.ai_pick = cleanAiPick(d.ai_pick);
    return r;
  }

  // The archive document id: the date label with punctuation made dashes, as
  // the app's autoSave has always written it ("Sunday--November-1--2026").
  function briefingDocKey(dateLabel) {
    return String(dateLabel || '').replace(/[^a-zA-Z0-9]/g, '-');
  }

  function standingBlock(context) {
    var standing = context && context.standing;
    return standing && standing.block ? ['', standing.block] : [];
  }

  function watchBlock(context) {
    var watch = context && context.watch;
    if (!watch || !watch.text) return [];
    var when = watch.dateLabel || watch.dateKey || 'the previous briefing';
    return [
      '',
      'PREVIOUS WATCH — what Bob was told to watch on ' + when + ':',
      watch.text + (watch.source ? ' (source given: ' + watch.source + ')' : '')
    ];
  }

  function evidenceBlock(evidence) {
    if (!evidence || evidence.unavailable || !evidence.block) return [];
    return ['', evidence.block];
  }

  function defaultDateLabel() {
    return new Date().toLocaleDateString('en-US', {
      weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
      timeZone: 'Asia/Manila'
    });
  }

  // options: {dateLabel, evidence, context, facts, feedback, profile, searchPlan} — all optional.
  //
  // The evidence block stays LAST because the grounding rules address it as the
  // list "at the end of this prompt". Everything else is referenced by heading
  // instead, so those blocks can sit between the rules and it without any rule
  // having to know the running order.
  function buildBriefingPrompt(options) {
    var opts = options || {};
    var evidence = opts.evidence;
    var context = opts.context;
    var facts = opts.facts;
    var feedback = opts.feedback;
    // The Claude wording and HOW TO WORK TODAY (searchPlanBlock); absent, the gpt-5.5 prompt.
    var plan = opts.searchPlan || null;
    var date = text(opts.dateLabel) || defaultDateLabel();
    var lens = wildcardLens(date);
    // The schema's day-only fields after the wildcard: Monday's look back, Wednesday's AI pick.
    var extras = (context && context.week ? ['  "week": [{"line": "network", "headline": "", "point": ""}]'] : [])
      .concat(aiPickDay(date) ? ['  "ai_pick": {"step": "workbook", "headline": "", "what": "", "use": "", "payoff": "", "care": "", "source": "", "url": ""}'] : []);

    return [
      'You are an intelligence briefing analyst preparing a daily briefing for Bob.',
      profileIdentity(opts.profile),
      '',
      "Generate today's briefing (" + date + ') as a single JSON object with this exact schema:',
      '{',
      '  "date": "' + date + '",',
      '  "markets": {',
      '    "psei": "6,450.23",',
      '    "psei_move": "+0.8% Up",',
      '    "asx": "8,102.50",',
      '    "asx_move": "-0.3% Down",',
      '    "sp500": "5,890.12",',
      '    "sp500_move": "+0.5% Up"',
      '  },',
      '  "peso": {',
      '    "usdphp": "58.42",',
      '    "usdphp_move": "+0.18% Peso weaker",',
      '    "driver": "Short explanation of the peso move"',
      '  },',
      '  "weather": {',
      '    "location": "Metro Manila",',
      '    "summary": "Scattered thunderstorms",',
      '    "temp_c": "27-32C",',
      '    "rain_chance": "70%",',
      '    "impact": "Claims/interruption relevance for the day"',
      '  },',
      '  "sections": {',
      '    "global": [{"headline": "", "body": "", "source": "", "url": "", "relevance": "", "relevance_level": "med"}],',
      '    "ph": [{"headline": "", "body": "", "source": "", "url": "", "relevance": "", "relevance_level": "med", "market_category": "macro", "market_subject": ""}],',
      '    "insurance": [{"headline": "", "body": "", "source": "", "url": "", "relevance": "", "relevance_level": "high", "watch_metric": "", "horizon": "weeks"}],',
      '    "interruptions": [{"headline": "", "body": "", "source": "", "url": "", "relevance": "", "relevance_level": "med", "watch_metric": "", "horizon": "days"}],',
      '    "ai": [{"headline": "", "body": "", "source": "", "url": "", "relevance": "", "relevance_level": "med"}],',
      '    "markets": [{"headline": "", "body": "", "source": "", "url": "", "relevance": "", "relevance_level": "med", "market_category": "macro", "market_subject": ""}],',
      '    "ev": [{"headline": "", "body": "", "source": "", "url": "", "relevance": "", "relevance_level": "med"}]',
      '  },',
      '  "watch": "One key development to monitor over the coming days.",',
      '  "watch_source": "Source name",',
      '  "watch_followup": {"prior": "", "status": "advanced", "note": ""},',
      '  "aha": {"kind": "connection", "title": "", "insight": "", "chain": ["", ""], "links": [""], "wrong_if": ""},',
      '  "wildcard": {"lens": "' + lens.id + '", "headline": "", "body": "", "source": "", "url": "", "bridge": ""}' + (extras.length ? ',' : ''),
    ].concat(extras.map(function(line, i) { return line + (i < extras.length - 1 ? ',' : ''); })).concat([
      '}',
      '',
      'Rules:',
      plan ? '- Your final message is only the JSON object: no markdown fences, no prose before or after it. Searching comes first (HOW TO WORK TODAY, at the very end, says how).'
        : '- Output only valid JSON. No markdown fences. No prose before or after.',
      '- The sections are: global, ph, insurance, interruptions, ai, markets, ev. Every one must be present as an array, and any of them may be empty.',
      '- Item budget: at most 14 stories across the whole briefing, and at most 4 in any one section.',
      "- Never pad. A section with nothing genuinely worth Bob's attention today returns []. An empty section is a real answer, and a quiet day should produce a short briefing rather than a padded one.",
      '- Spend the budget in priority order: insurance and interruptions first, then global, ph and markets, then ai and ev. Include an ai or ev item only if it would survive being cut for space.',
      '- watch_followup must be null unless a PREVIOUS WATCH block appears in this prompt.',
      '- The insurance section must be rich in Australian insurance, reinsurance, claims inflation, underwriting, catastrophe exposure, regulatory, audit, and forensic BI implications.',
      '- The interruptions section must focus on business interruption, supply chain disruption, transport/port/power outages, weather events, strikes, cyber outages, plant closures, and events that could affect insured losses or consulting work.',
      // This replaces "must include a specific Bob-facing insight: likely
      // claim/BI angle, data to monitor, affected industries, or consulting
      // opportunity" — four alternatives joined by OR, which a model satisfies
      // by picking the cheapest. The result was reliably a sentence like "watch
      // for claims impact": true, unfalsifiable, and no use on a Tuesday.
      //
      // Splitting it into fields with different failure modes is what forces
      // specificity. A loss mechanism has to name someone exposed; a
      // watch_metric has to name something that can actually be looked up and
      // found to have moved or not; a horizon has to commit to when. The hedge
      // ban then closes the last exit, and points it at the budget: a story you
      // can only hedge about is one to drop, not one to pad with.
      '- Every insurance and interruptions story carries two extra fields and a stricter relevance:',
      '  - relevance must state the loss mechanism in one sentence: WHO is exposed and THROUGH WHAT. Name the industry, the class of insured, or the cover in question.',
      '    Build that sentence around whatever is sharpest (the mechanism, the figure, the cover wording, the timing), not a set frame. Do not write "... are exposed through ...".',
      '  - watch_metric must name ONE checkable thing — a filing, a regulator page, an index, a published figure, a court or hearing date — with who publishes it and when it is next due. "Monitor developments" and "watch for updates" are not watch_metrics.',
      '    It must be something that will resolve or change on a known day: a named decision, hearing, release or data point. A database or page that simply updates every day or week ("the AFCA determinations database", "the court judgments list") is not a watch_metric.',
      // The 27 Sep briefing gave "next public update due 24 October 2026" for a
      // review that has no published timetable.
      '    Give its due date only if a search result or the fetched list states it (a scheduled hearing, a published release date). If none does, write "no date set" and say what to look for; never estimate a date.',
      '  - horizon must be exactly one of: days, weeks, months.',
      '- Do not hedge. If the most you can say is that something "could impact", "may be relevant", "bears watching" or "remains to be seen", you do not have a story: leave it out and spend the budget on one you can be specific about.',
      '- Include USD/PHP in the peso object, with whether the peso strengthened or weakened and a short driver.',
      "- Include today's Metro Manila weather forecast and an insurance/interruption impact note.",
      '- Use current or very recent news from today or yesterday where possible.',
      // Measured 12-26 Sep 2026: two to four stories a day only restated the
      // PSEi, ASX 200 or peso close, which the markets and peso objects already
      // show, and the cause they named was often its own story the same day.
      '- A daily index or currency close (PSEi, ASX 200, S&P 500, the peso) is not a story: the markets and peso objects already carry those numbers, and a peso record belongs in peso.driver.',
      '  A market move earns a story only when the story is about its cause (a policy decision, a named company, a fund flow, a forecast change) and that cause is not already a story in this briefing. Lead with the cause, not the close.',
      '  In the markets section, never run a story whose headline is an index or currency move ("Wall Street gains…", "ASX slips…", "PSEi rebounds…").',
      // Two changes to relevance_level, both about making the label mean
      // something. Sub-med items were being generated and then silently
      // discarded — command-center-core.js drops everything below med — so they
      // cost tokens and page space to reach a filter. And nothing capped `high`,
      // which let the model mark its whole output high at no cost; a priority
      // that applies to everything is not a priority. Three is the cap because
      // the Morning 5 is five items wide and Radar, Markets and Decisions also
      // compete for it.
      '- relevance_level must be either high or med. Do not return low or none items at all: anything that would earn one is not worth the space, and the budget is better spent on fewer, stronger stories.',
      '- high means Bob would act on it or raise it this week: it changes a claim, a reserve, a cover position, an engagement, a client conversation or a call he holds. Being about insurance, BI or his markets is what earns a story its place; it does not make it high.',
      // 6 Oct 2026: a tool for car claims was marked high on the reasoning that
      // it might carry over to heavy-vehicle files (its own Go deeper called the
      // link an inference), and a Manila port stoppage was high for cargo owners
      // and their insurers, none of them in his files.
      '- high also needs its link to his files to be in the story itself: the story names the kind of asset, operator, cost, cover, ruling or organisation his files turn on. If you reach his files only by reasoning that something might carry over (a tool for car claims that could one day apply to trucks), it is med at most.',
      '- A story about other people\'s losses or the wider market (cargo owners, importers, home insurers, the insurance industry at large) is med unless it changes one of his own files, accounts or calls this week.',
      '- med means worth knowing: it bears on his field, his clients or the economy they work in (insurance, forensic BI, claims, audit, BSP, ASX, AUD, trade, inflation, supply chain, regulation, technology), but asks nothing of him this week.',
      '- At most 3 stories in the whole briefing may be high, and high is earned, not allotted: most days have one or two, and a day with none is a real answer. Never mark a story high to reach three. If more than three qualify, they are not all high — rank them and mark the rest med.',
      '- The relevance field says why the story matters, starting with the substance. The card already labels it "Why it matters" and the whole briefing is for Bob, so do not name him or announce it:',
      '  never open with "This matters to Bob", "For Bob", "Bob should", "This matters because" or "This is relevant". No two relevance lines in the briefing may open with the same three words.',
      '- For the ph and markets sections ONLY, tag each story with market_category, one of: specific, macro, none.',
      '  - specific = about a particular Philippine stock-exchange-listed company or its shares (e.g. SM, Ayala, BDO, Jollibee, PLDT, Meralco, ICTSI, San Miguel). Put the company name in market_subject.',
      "  - macro = the Philippine market/economy broadly: PSEi, the peso, BSP, interest rates, inflation, GDP, trade, remittances, fiscal/policy, or a whole sector. Put the theme in market_subject (e.g. 'BSP rates', 'peso', 'PSEi').",
      '  - none = not related to the Philippine stock market or economy. Leave market_subject empty.',
      '  - Omit market_category for all other sections (global, insurance, interruptions, ai, ev).',
      '- Each story body should be 2-3 concise sentences.',
      // Every story used to leave url empty outside the grounded sections, so
      // most cards had nothing to click through to. A link is only worth having
      // if it is the real page: the server checks each one against the URLs the
      // search tool actually returned and strips any it cannot match, so a
      // remembered or tidied url is removed rather than shown.
      '- Every story carries url: the address of the article page it came from, copied exactly from a web search result you retrieved for this briefing.',
      '  - Never type a url from memory, and never shorten, tidy or rebuild one. Do not use a homepage, section page, tag page or search page; it must be the story itself.',
      '  - If the story did not come from a search result, leave url empty. A missing link is honest; a wrong one looks citable and is not.'
    ])
      .concat(ahaRules())
      .concat(wildcardRules(lens))
      .concat(groundingRules(evidence, plan))
      .concat(workRules(opts.profile))
      .concat(accountsRules(context))
      .concat(followsRules(context))
      .concat(standingRules(context))
      .concat(watchRules(context))
      .concat(recentRules(context))
      .concat(weekRules(context))
      .concat(aiSectionRules(context))
      .concat(aiPickRules(date, context))
      .concat(feedbackRules(feedback))
      .concat(factsRules(facts))
      .concat(standingBlock(context))
      .concat(accountsBlock(context))
      .concat(followsBlock(context))
      .concat(watchBlock(context))
      .concat(recentBlock(context))
      .concat(weekBlock(context))
      .concat(feedbackBlock(feedback))
      .concat(factsBlock(facts))
      .concat(evidenceBlock(evidence))
      .concat(searchPlanBlock(plan, date))
      .join('\n');
  }

  // ── The prompt for Claude (opts.searchPlan) ──
  //
  // The briefing moved to Claude Opus 5.5 on 4 Dec 2026, after Bob picked its
  // briefing over gpt-5.5's in two blind A/Bs (3 and 4 Dec; scripts/claude-
  // briefing-trial.mjs). On this prompt as gpt-5.5 had it, Opus wrote about half
  // the stories and none in interruptions, and Sonnet ran no search at all
  // (2 Dec): Claude reads the rules as written, so "Do not web-search" (meant
  // for insurance alone) and "No prose before or after" read as "answer without
  // searching", and the "never pad" lines as "write less". Anthropic's notes on
  // the 5.5 models say the same: they can hold off on tools until asked.
  //
  // With searchPlan ({searches: n}) those two rules say what they always meant,
  // and HOW TO WORK TODAY closes the prompt, after the long lists, where Claude
  // reads instructions best. Without it the prompt is byte-identical to the one
  // gpt-5.5 runs, so the gpt-5.5 fallback and the copy button are unchanged.
  // Every rule above still holds; this only says how to apply them.
  var CLAUDE_BRIEFING_SYSTEM = 'You research and write a daily intelligence briefing for one reader. Search the web thoroughly before you write; your final message is the briefing as one strict JSON object and nothing else.';
  function searchPlanBlock(plan, date) {
    if (!plan) return [];
    var searches = Math.max(1, Math.round(Number(plan.searches) || 40));
    return [
      '',
      'HOW TO WORK TODAY — read this last; it is how the rules above are meant to be applied:',
      '1. Research first, with web_search. Every section except insurance is built from your own searches today. The fetched list above covers insurance and part of interruptions, nothing else. A briefing written without searching has failed, however closely it keeps the rules.',
      '2. You have up to ' + searches + ' searches, and a thorough briefing uses most of them. Search each beat on its own, with specific queries: the Australian regulators and trade sources that move his numbers rarely surface in a general news search.',
      '   - His core beats, about a third of the searches: AER and AEMC decisions and network cost pass-throughs (aer.gov.au, aemc.gov.au, AEMO); the electricity networks, road authorities and telcos among his accounts, each by name; linesworker and contractor enterprise agreements; heavy vehicles (NHVR, owner-driver and freight rates such as the rates Western Australia publishes, Fair Work road transport rulings, truck parts and repair lead times, prime-mover hire); outages and severe weather stopping Australian small businesses (Bureau of Meteorology warnings, network outage reports).',
      '   - His insurers and the firms that instruct him (HIS ACCOUNTS), for news that changes how claims are handled.',
      '   - global, ph and markets: BSP, the peso and PSE-listed companies; the RBA and the Australian economy; the day\'s big world story that moves trade, rates or costs.',
      '   - ai and ev; the wildcard, with a search of its own for today\'s lens' + (aiPickDay(date) ? '; the AI pick, with searches of its own' : '') + '; the previous watch item, if one is given.',
      '3. Then write. A section is empty only when you searched it and found nothing that clears the bar: "never pad" rules out weak stories, not short research. Most days his beats have two to four real stories each, and global, ph and markets one or two each. A story whose url is a page your search returned is safe to include: links are checked after you write and only pages no search returned are removed, so do not leave out a real story from caution.',
      '4. Before writing the JSON, try for the aha: look across the stories you have for two from different sections that act on each other through the same actor, cost or place. Set aha to null only after that check.',
      '5. Your final message is the JSON object alone, as the Rules say. Searching and thinking come before it; nothing comes after it.'
    ];
  }

  // The Rules say a "Why it matters" line never names him, and Opus did once
  // (3 Dec 2026: "the same two arguments ... that Bob runs against utility
  // invoices"). The sentence naming him is dropped and the rest of the line
  // kept; a line made only of such sentences is left as written, since a blank
  // "Why" is worse. "Bob" followed by a capitalised word is someone else's name
  // (Bob Katter) and is left alone. Returns {briefing, dropped}.
  var NAMES_READER = /\bBob\b(?!\s+[A-Z][a-z])/;
  function unnameRelevance(briefing) {
    var dropped = 0;
    var sections = briefing && briefing.sections;
    if (!sections || typeof sections !== 'object') return {briefing: briefing, dropped: 0};
    Object.keys(sections).forEach(function(name) {
      (Array.isArray(sections[name]) ? sections[name] : []).forEach(function(story) {
        var line = story && typeof story.relevance === 'string' ? story.relevance : '';
        if (!NAMES_READER.test(line)) return;
        var sentences = line.match(/[^.!?]+(?:[.!?]+["')\]]*|$)\s*/g) || [line];
        var kept = sentences.filter(function(s) { return !NAMES_READER.test(s); });
        if (!kept.length) return;
        story.relevance = kept.join('').trim();
        dropped++;
      });
    });
    return {briefing: briefing, dropped: dropped};
  }

  var api = {buildBriefingPrompt: buildBriefingPrompt, defaultDateLabel: defaultDateLabel, CLAUDE_BRIEFING_SYSTEM: CLAUDE_BRIEFING_SYSTEM, unnameRelevance: unnameRelevance, buildReaderFeedback: buildReaderFeedback, cleanAha: cleanAha, buildRecentBriefings: buildRecentBriefings, countReruns: countReruns, dropLinkReruns: dropLinkReruns, alreadyGiven: alreadyGiven, dropAhaRepeat: dropAhaRepeat, ahaSubjects: ahaSubjects, buildLastWeek: buildLastWeek, cleanWeek: cleanWeek, keepWeek: keepWeek, WEEK_LINES: WEEK_LINES, linkKey: linkKey, storyDossierKey: storyDossierKey,
    normaliseBriefing: normaliseBriefing, briefingDocKey: briefingDocKey,
    cleanWildcard: cleanWildcard, wildcardLens: wildcardLens, WILDCARD_LENSES: WILDCARD_LENSES,
    cleanAiPick: cleanAiPick, aiRoundup: aiRoundup, dropAiRoundups: dropAiRoundups, aiPickDay: aiPickDay, AI_PICK_STEPS: AI_PICK_STEPS, AI_MAKERS: AI_MAKERS, AI_MAKER_DAYS: AI_MAKER_DAYS, aiMakersOf: aiMakersOf,
    DEFAULT_ACCOUNTS: DEFAULT_ACCOUNTS, ACCOUNT_KINDS: ACCOUNT_KINDS, cleanAccounts: cleanAccounts, cleanFollows: cleanFollows, checkFollowLabels: checkFollowLabels, accountsInText: accountsInText, readerVotes: readerVotes,
    PROFILE_FIELDS: PROFILE_FIELDS, DEFAULT_PROFILE: DEFAULT_PROFILE, cleanProfile: cleanProfile, isDefaultProfile: isDefaultProfile, profileIdentity: profileIdentity, profileBrief: profileBrief};
  root.BriefingPromptCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
