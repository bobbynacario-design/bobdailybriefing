import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

// Load the shared core the way the BROWSER does — as a plain script into a bare
// global — so the UMD tail and the absence of any Node dependency are both
// covered. The server's require() path is exercised by the functions suite.
const context = vm.createContext({});
vm.runInContext(readFileSync(new URL('./briefing-prompt-core.js', import.meta.url), 'utf8'), context);
const {buildBriefingPrompt, defaultDateLabel} = context.BriefingPromptCore;

const DATE = 'Thursday, September 11, 2026';

const evidence = {block: 'FETCHED AUSTRALIAN INSURANCE STORIES:\n1. A | B | https://example.com/a'};
const context_ = {
  standing: {block: 'STANDING CONTEXT — open state.\n\nOPEN CALLS (his decision journal):\n- PLTR / long'},
  watch: {text: 'Whether the port reopens.', source: 'AFR', dateLabel: 'Wednesday, September 10, 2026'}
};
const facts = {
  values: {psei: '6,450.23 (as of 2026-09-10, Yahoo PSEI.PS)'},
  lines: ['- PSEi: 6,450.23, +0.81% Up (as of 2026-09-10, Yahoo PSEI.PS)'],
  missing: [],
  available: 1
};

// ── the bare prompt ──

test('exposes itself on the global for the browser', () => {
  assert.equal(typeof context.BriefingPromptCore.buildBriefingPrompt, 'function');
});

test('uses the supplied date label throughout', () => {
  const prompt = buildBriefingPrompt({dateLabel: DATE});
  assert.ok(prompt.includes("Generate today's briefing (" + DATE + ')'));
  assert.ok(prompt.includes('"date": "' + DATE + '"'));
});

test('falls back to a Manila date label when none is given', () => {
  const prompt = buildBriefingPrompt({});
  assert.ok(prompt.includes(defaultDateLabel()));
  assert.equal(buildBriefingPrompt(), buildBriefingPrompt({}));
});

test('carries the whole schema and the budget rules with no options at all', () => {
  const prompt = buildBriefingPrompt({dateLabel: DATE});
  ['global', 'ph', 'insurance', 'interruptions', 'ai', 'markets', 'ev'].forEach((section) => {
    assert.ok(prompt.includes('"' + section + '":'), 'missing section ' + section);
  });
  assert.match(prompt, /at most 14 stories/);
  assert.match(prompt, /watch_followup must be null/);
  assert.match(prompt, /"watch_followup"/);
});

// Each optional block must leave no trace when absent, so the degraded path
// stays the prompt that was already known to work.
test('omits every optional block when nothing is supplied', () => {
  const prompt = buildBriefingPrompt({dateLabel: DATE});
  assert.doesNotMatch(prompt, /GROUNDING/);
  assert.doesNotMatch(prompt, /STANDING CONTEXT/);
  assert.doesNotMatch(prompt, /WATCH FOLLOW-UP/);
  // The watch_followup rule names "a PREVIOUS WATCH block" even when there is
  // none — that is the rule doing its job — so match the block header itself.
  assert.doesNotMatch(prompt, /PREVIOUS WATCH —/);
  assert.doesNotMatch(prompt, /VERIFIED FIGURES/);
  assert.doesNotMatch(prompt, /MARKET AND WEATHER FACTS/);
});

// ── relevance discipline ──

test('only high and med are askable, and high is capped', () => {
  const prompt = buildBriefingPrompt({dateLabel: DATE});
  assert.match(prompt, /relevance_level must be either high or med/);
  assert.match(prompt, /At most 3 stories in the whole briefing may be high/);
  assert.match(prompt, /high is earned, not allotted: most days have one or two, and a day with none is a real answer\. Never mark a story high to reach three\./);
  assert.match(prompt, /high means Bob would act on it or raise it this week/);
  assert.match(prompt, /it does not make it high/, 'a section does not confer high');
  // Sub-med items are discarded downstream, so asking for them buys nothing.
  assert.doesNotMatch(prompt, /- low means/);
  assert.doesNotMatch(prompt, /- none means/);
});

test('no schema example still shows a level that is no longer allowed', () => {
  const prompt = buildBriefingPrompt({dateLabel: DATE});
  const schema = prompt.slice(prompt.indexOf('"sections": {'), prompt.indexOf('"watch":'));
  assert.doesNotMatch(schema, /"relevance_level": "(low|none)"/);
  assert.match(schema, /"relevance_level": "high"/);
  assert.match(schema, /"relevance_level": "med"/);
  // Three highs in the example (global, insurance, interruptions) became the
  // daily split. One high shows the shape without setting a count.
  assert.equal((schema.match(/"relevance_level": "high"/g) || []).length, 1);
});

// ── breaking the template ──

test('relevance lines start with the substance, not a stock opener', () => {
  const prompt = buildBriefingPrompt({dateLabel: DATE});
  assert.match(prompt, /never open with "This matters to Bob", "For Bob", "Bob should", "This matters because" or "This is relevant"/);
  assert.match(prompt, /No two relevance lines in the briefing may open with the same three words\./);
  assert.match(prompt, /Do not write "\.\.\. are exposed through \.\.\."/);
  assert.match(prompt, /WHO is exposed and THROUGH WHAT/, 'the loss mechanism is still required, just not in one frame');
  assert.doesNotMatch(prompt, /The relevance field must explain why it matters to Bob/, 'the line that invited "This matters to Bob because"');
});

test('an index or currency close is not a story on its own', () => {
  const prompt = buildBriefingPrompt({dateLabel: DATE});
  assert.match(prompt, /A daily index or currency close \(PSEi, ASX 200, S&P 500, the peso\) is not a story/);
  assert.match(prompt, /a peso record belongs in peso\.driver/);
  assert.match(prompt, /Lead with the cause, not the close\./);
});

// ── structured insight ──

test('insurance and interruptions carry watch_metric and horizon', () => {
  const prompt = buildBriefingPrompt({dateLabel: DATE});
  const schema = prompt.slice(prompt.indexOf('"sections": {'), prompt.indexOf('"watch":'));
  ['insurance', 'interruptions'].forEach((section) => {
    const line = schema.split('\n').find((row) => row.includes('"' + section + '":'));
    assert.match(line, /"watch_metric": ""/, section + ' needs watch_metric');
    assert.match(line, /"horizon":/, section + ' needs horizon');
  });
  // The other sections do not carry them.
  ['global', 'ai', 'ev'].forEach((section) => {
    const line = schema.split('\n').find((row) => row.includes('"' + section + '":'));
    assert.doesNotMatch(line, /watch_metric/, section + ' must not carry watch_metric');
  });
});

test('the four OR-ed alternatives are gone, replaced by named requirements', () => {
  const prompt = buildBriefingPrompt({dateLabel: DATE});
  assert.doesNotMatch(prompt, /likely claim\/BI angle, data to monitor, affected industries, or consulting opportunity/);
  assert.match(prompt, /WHO is exposed and THROUGH WHAT/);
  assert.match(prompt, /watch_metric must name ONE checkable thing/);
  assert.match(prompt, /horizon must be exactly one of: days, weeks, months/);
});

// The escape hatch a model reaches for when it has nothing: close it, and point
// it at the budget rather than at padding.
test('hedging vocabulary is banned by name', () => {
  const prompt = buildBriefingPrompt({dateLabel: DATE});
  assert.match(prompt, /Do not hedge/);
  ['could impact', 'may be relevant', 'bears watching', 'remains to be seen'].forEach((phrase) => {
    assert.ok(prompt.includes(phrase), 'hedge ban should name: ' + phrase);
  });
  assert.match(prompt, /"Monitor developments" and "watch for updates" are not watch_metrics/);
});

// ── optional blocks ──

test('grounding rules appear only with usable evidence', () => {
  assert.match(buildBriefingPrompt({dateLabel: DATE, evidence}), /GROUNDING/);
  assert.doesNotMatch(buildBriefingPrompt({dateLabel: DATE, evidence: {unavailable: 'stale'}}), /GROUNDING/);
  assert.doesNotMatch(buildBriefingPrompt({dateLabel: DATE, evidence: {}}), /GROUNDING/);
});

test('standing rules state the no-advice and no-forced-link prohibitions', () => {
  const prompt = buildBriefingPrompt({dateLabel: DATE, context: context_});
  assert.match(prompt, /Never recommend buying, selling, holding, exiting, sizing or hedging/);
  assert.match(prompt, /Do not manufacture a connection/);
  assert.match(prompt, /stated invalidation line of an open call/);
});

test('watch rules and the previous-watch block travel together', () => {
  const prompt = buildBriefingPrompt({dateLabel: DATE, context: context_});
  assert.match(prompt, /WATCH FOLLOW-UP:/);
  assert.match(prompt, /PREVIOUS WATCH — what Bob was told to watch on Wednesday, September 10, 2026:/);
  assert.match(prompt, /\(source given: AFR\)/);
  const noWatch = buildBriefingPrompt({dateLabel: DATE, context: {standing: context_.standing}});
  assert.doesNotMatch(noWatch, /WATCH FOLLOW-UP/);
  assert.match(noWatch, /STANDING CONTEXT/);
});

test('facts rules forbid the model producing figures of its own', () => {
  const prompt = buildBriefingPrompt({dateLabel: DATE, facts});
  assert.match(prompt, /MARKET AND WEATHER FACTS/);
  assert.match(prompt, /Do not produce a market, FX or weather figure of your own/);
  assert.match(prompt, /VERIFIED FIGURES:/);
  assert.match(prompt, /- PSEi: 6,450\.23/);
});

// A blank is honest; a guess is not — and the model must be told which fields
// are blank rather than left to fill them.
test('facts rules name the unavailable figures and require a blank', () => {
  const partial = Object.assign({}, facts, {missing: ['ASX 200', 'S&P 500']});
  const prompt = buildBriefingPrompt({dateLabel: DATE, facts: partial});
  assert.match(prompt, /No verified figure was available for: ASX 200, S&P 500/);
  assert.match(prompt, /a blank is honest and a guess is not/);
});

test('facts with no lines contribute nothing', () => {
  const prompt = buildBriefingPrompt({dateLabel: DATE, facts: {values: {}, lines: [], missing: [], available: 0}});
  assert.doesNotMatch(prompt, /VERIFIED FIGURES/);
  assert.doesNotMatch(prompt, /MARKET AND WEATHER FACTS/);
});

// ── ordering ──

// The grounding rules address the evidence as the list "at the end of this
// prompt", so it has to actually be last however many blocks are added.
test('the evidence block stays last with every option supplied', () => {
  const prompt = buildBriefingPrompt({dateLabel: DATE, evidence, context: context_, facts});
  assert.ok(prompt.trimEnd().endsWith('https://example.com/a'));
  const order = ['GROUNDING —', 'STANDING CONTEXT — this is what makes', 'WATCH FOLLOW-UP:',
    'MARKET AND WEATHER FACTS', 'OPEN CALLS', 'PREVIOUS WATCH —', 'VERIFIED FIGURES:',
    'FETCHED AUSTRALIAN INSURANCE STORIES:'];
  const positions = order.map((needle) => prompt.indexOf(needle));
  positions.forEach((at, i) => assert.ok(at > 0, 'missing marker: ' + order[i]));
  positions.slice(1).forEach((at, i) => assert.ok(at > positions[i],
    order[i + 1] + ' must follow ' + order[i]));
});

test('rules come before every content block', () => {
  const prompt = buildBriefingPrompt({dateLabel: DATE, evidence, context: context_, facts});
  assert.ok(prompt.indexOf('MARKET AND WEATHER FACTS') < prompt.indexOf('OPEN CALLS'));
});

// ── source links ──

test('every section asks for the article url, taken only from a search result', () => {
  const prompt = buildBriefingPrompt({dateLabel: DATE});
  ['global', 'ph', 'insurance', 'interruptions', 'ai', 'markets', 'ev'].forEach((section) => {
    const line = prompt.split('\n').find((row) => row.includes('"' + section + '": [{'));
    assert.match(line, /"url": ""/, section + ' has no url field');
  });
  assert.match(prompt, /Every story carries url: the address of the article page/);
  assert.match(prompt, /never use a homepage|Do not use a homepage/);
  assert.match(prompt, /If the story did not come from a search result, leave url empty/);
});

test('grounding no longer tells the open sections to leave url empty', () => {
  const prompt = buildBriefingPrompt({dateLabel: DATE, evidence});
  assert.doesNotMatch(prompt, /Leave url empty in every other section/);
  assert.match(prompt, /Every other section follows the url rule above/);
  assert.match(prompt, /Build the insurance section ONLY from that list/);
});

// ── reader feedback ──

test('reader feedback adds its rules and block, and stays out when absent', () => {
  const feedback = {block: 'READER FEEDBACK — Bob\'s reactions to recent briefing stories (last 30 days):\nMore like this:\n- [insurance] Insurer lifts BI reserves'};
  const withIt = buildBriefingPrompt({dateLabel: DATE, feedback, evidence});
  assert.match(withIt, /READER FEEDBACK:\n- A READER FEEDBACK block near the end of this prompt/);
  assert.match(withIt, /never mention the feedback itself/);
  assert.match(withIt, /It never overrides grounding, the item budget or the relevance definitions/);
  assert.ok(withIt.indexOf('- [insurance] Insurer lifts BI reserves') < withIt.indexOf('FETCHED AUSTRALIAN INSURANCE STORIES'), 'the evidence list stays last');
  const without = buildBriefingPrompt({dateLabel: DATE, evidence});
  assert.doesNotMatch(without, /READER FEEDBACK/);
});

// The copy button builds the feedback block in the browser from the same
// function the server uses (the functions suite checks its exact output).
test('the reader-feedback summariser is on the browser global too', () => {
  const {buildReaderFeedback} = context.BriefingPromptCore;
  assert.equal(typeof buildReaderFeedback, 'function');
  assert.equal(buildReaderFeedback(null, '2026-09-25'), null);
  assert.equal(buildReaderFeedback({}, 'not a day'), null);
  const feedback = buildReaderFeedback({'2026-09-25': {feedback: [{headline: 'Port strike halts Botany', section: 'interruptions', vote: 1}]}}, '2026-09-25');
  assert.equal(feedback.stats.up, 1);
  assert.match(buildBriefingPrompt({dateLabel: DATE, feedback}), /- \[interruptions\] Port strike halts Botany/);
});

// ── the aha ──

test('every prompt asks for one aha, with the rules that keep it honest', () => {
  const prompt = buildBriefingPrompt({dateLabel: DATE});
  assert.match(prompt, /"aha": \{"kind": "connection", "title": "", "insight": "", "chain": \["", ""\], "links": \[""\], "wrong_if": ""\}/);
  assert.match(prompt, /AHA — the one non-obvious read of the day:/);
  assert.match(prompt, /would NOT get from skimming today's headlines\. It is not a story and does not count toward the item budget/);
  assert.match(prompt, /kind is exactly one of: connection .*, second-order .*, contrarian /);
  assert.match(prompt, /links: the exact headlines, copied from the sections above/);
  assert.match(prompt, /wrong_if: ONE checkable signal/);
  // The two tightenings from the first real aha.
  assert.match(prompt, /the step BEYOND what the linked stories say/);
  assert.match(prompt, /Test: would the author of either linked story already say this\? If yes, go one step further, or return null/);
  assert.match(prompt, /Prefer the nearest one \(days or weeks, not months\) that bears directly on the linked stories/);
  assert.match(prompt, /never a report that may not break the figure out/);
  assert.match(prompt, /it must not be a first-order consequence/);
  assert.match(prompt, /Among reads that hold, prefer the one that would be early rather than safe; never trade coherence for surprise\./);
  // The 26 Sep regenerate joined two stories on the word "storm".
  assert.match(prompt, /A connection needs a mechanism: the same actor, market, cost, place or cause running from one story into the other\. Sharing a word or a theme/);
  assert.match(prompt, /Every linked story must be necessary: if the read still stands with one of them removed, it is not a connection\./);
  assert.match(prompt, /An event that causes no loss \(a storm forecast to miss land\) cannot carry a claims insight\./);
  assert.match(prompt, /If no two stories genuinely act on each other today, set aha to null/);
  assert.match(prompt, /If nothing today clears that bar, set aha to null/);
  assert.match(prompt, /never recommend buying, selling, holding, exiting, sizing or hedging anything/);
});

test('the aha rules sit with the rules, before every content block', () => {
  const prompt = buildBriefingPrompt({dateLabel: DATE, evidence, context: context_, facts});
  assert.ok(prompt.indexOf('AHA — the one non-obvious read') < prompt.indexOf('GROUNDING —'));
  assert.ok(prompt.trimEnd().endsWith('https://example.com/a'), 'the evidence list is still last');
});

test('cleanAha keeps known fields, bounds them, and keeps only links to stories in the briefing', () => {
  const {cleanAha} = context.BriefingPromptCore;
  const sections = {
    interruptions: [{headline: 'Visayas grid on yellow alert anew'}],
    insurance: [{headline: 'Tower renews reinsurance program'}],
    markets: [{headline: 'US Treasury yields hit multi-decade highs despite oil pullback'}],
  };
  const aha = cleanAha({
    kind: 'connection', title: '  Grid alerts are a  reinsurance story ', insight: 'Two stories, one exposure.',
    chain: ['Visayas reserves are thin.', 'Cold-chain spoilage claims follow outages.', 'Retentions went up at renewal.', 'So insurers keep more of it.', 'A fifth step is dropped.'],
    links: ['visayas grid on yellow alert anew', 'Tower renews reinsurance program.', 'A headline the briefing never had', 'US Treasury yields hit multi-decade highs', 'Visayas grid on yellow alert anew'],
    wrong_if: 'NGCP reserve margin above 300 MW through Friday (NGCP daily outlook).', extra: '<script>',
  }, sections);
  assert.equal(aha.title, 'Grid alerts are a reinsurance story');
  assert.equal(aha.chain.length, 4);
  assert.deepEqual([...aha.links], ['Visayas grid on yellow alert anew', 'Tower renews reinsurance program', 'US Treasury yields hit multi-decade highs despite oil pullback'],
    'case and punctuation are forgiven, a long prefix matches, an unknown headline and a duplicate are dropped');
  assert.equal(aha.extra, undefined);
  assert.equal(cleanAha(Object.assign({}, aha, {kind: 'hunch'}), sections).kind, '');
  assert.deepEqual([...cleanAha({title: 'T', insight: 'I', links: ['US Treasury']}, sections).links], [], 'a short fragment is not a match');
  assert.equal(cleanAha({title: 'Only a title'}, sections), null);
  assert.equal(cleanAha(null, sections), null);
  assert.equal(cleanAha(['not', 'an', 'object'], sections), null);
});

// ── recent briefings: no reruns ──

const archiveRows = [
  {dateKey: '2026-09-26', briefing: {date: 'Saturday, September 26, 2026', watch: 'Today’s own watch', sections: {global: [{headline: 'Today, not old news'}]}}},
  {dateKey: '2026-09-25', briefing: {date: 'Friday, September 25, 2026', watch: 'NGCP Visayas grid alerts through the weekend', sections: {markets: [{headline: 'US Treasury yields hit multi-decade highs'}], interruptions: [{headline: 'Visayas grid on yellow alert anew'}], global: [{headline: 'Oil eases'}]}}},
  {dateKey: '2026-09-24', briefing: {date: 'Thursday, September 24, 2026', watch: 'RBA decision on Tuesday', sections: {insurance: [{headline: 'Tower renews reinsurance program'}]}}},
  {dateKey: '2026-09-23', briefing: {date: 'Wednesday, September 23, 2026', sections: {ph: [{headline: 'BSP holds rates'}]}}},
  {dateKey: '2026-09-22', briefing: {date: 'Tuesday', sections: {ph: [{headline: 'Too old to show'}]}}},
];

test('recent briefings: the five before today, sections in order, with their watch lines', () => {
  const {buildRecentBriefings} = context.BriefingPromptCore;
  const rows = archiveRows.concat([
    {dateKey: '2026-09-20', briefing: {date: 'Sunday', sections: {ph: [{headline: 'The fifth briefing back'}]}}},
    {dateKey: '2026-09-19', briefing: {date: 'Saturday', sections: {ph: [{headline: 'The sixth is past the list'}]}}}]);
  const recent = buildRecentBriefings(rows, '2026-09-26');
  assert.deepEqual([...recent.days.map((day) => day.dateKey)], ['2026-09-25', '2026-09-24', '2026-09-23', '2026-09-22', '2026-09-20'], 'today skipped, newest first, five shown');
  assert.deepEqual([...recent.days[0].items.map((item) => item.section)], ['global', 'interruptions', 'markets'], 'in section order');
  assert.equal(recent.days[0].watch, 'NGCP Visayas grid alerts through the weekend');
  assert.deepEqual({...recent.stats}, {briefings: 5, headlines: 7, ahas: 0});
  const many = [{dateKey: '2026-09-25', briefing: {sections: {global: Array.from({length: 20}, (_, i) => ({headline: 'Story ' + i}))}}}];
  assert.equal(buildRecentBriefings(many, '2026-09-26').days[0].items.length, 14, 'capped at fourteen headlines a day');
  assert.equal(buildRecentBriefings([], '2026-09-26'), null);
  assert.equal(buildRecentBriefings([archiveRows[0]], '2026-09-26'), null, 'only today: nothing recent');
  assert.equal(buildRecentBriefings(archiveRows, 'not a day'), null);
});

test('the no-rerun rules and the recent block appear only with recent briefings, and the evidence stays last', () => {
  const {buildRecentBriefings} = context.BriefingPromptCore;
  const recent = buildRecentBriefings(archiveRows, '2026-09-26');
  const prompt = buildBriefingPrompt({dateLabel: DATE, evidence, context: Object.assign({}, context_, {recent}), facts});
  assert.match(prompt, /RECENT BRIEFINGS — no reruns:/);
  assert.match(prompt, /the headline must start with "Update: " and the body must open with what changed\. Never retell the earlier story\./);
  assert.match(prompt, /A shorter briefing beats a rerun\./);
  assert.match(prompt, /watch must not repeat either of the last two watch lines unless that event is decided or due today/);
  assert.match(prompt, /RECENT BRIEFINGS — already given to Bob, newest first:\nFriday, September 25, 2026:\n- \[global\] Oil eases\n- \[interruptions\] Visayas grid on yellow alert anew/);
  assert.match(prompt, /  Watch: NGCP Visayas grid alerts through the weekend/);
  assert.ok(prompt.indexOf('RECENT BRIEFINGS — no reruns') < prompt.indexOf('RECENT BRIEFINGS — already given'), 'rules before content');
  assert.ok(prompt.trimEnd().endsWith('https://example.com/a'), 'the evidence list is still last');
  assert.doesNotMatch(buildBriefingPrompt({dateLabel: DATE, context: context_}), /RECENT BRIEFINGS/);
});

// 3-6 Oct 2026: the Manila port stoppage was high three days running, and a
// car-claims tool was high through an inferred link to trucks.
test('a recent high is marked, and high needs its link to his files in the story itself', () => {
  const {buildRecentBriefings} = context.BriefingPromptCore;
  const rows = [{dateKey: '2026-10-05', briefing: {date: 'Monday, October 5, 2026', sections: {interruptions: [
    {headline: 'Port users blame shipping lines for Manila congestion', relevance_level: 'High'}, {headline: 'Rate restoration notice', relevance_level: 'med'}]}}}];
  const recent = buildRecentBriefings(rows, '2026-10-06');
  assert.equal(recent.days[0].items[0].high, true); assert.equal(recent.days[0].items[1].high, undefined);
  const prompt = buildBriefingPrompt({dateLabel: DATE, context: Object.assign({}, context_, {recent})});
  assert.match(prompt, /Monday, October 5, 2026:\n- \[interruptions\] \(high\) Port users blame shipping lines for Manila congestion\n- \[interruptions\] Rate restoration notice/);
  assert.match(prompt, /An update on a story marked \(high\) in the block is high again only when what changed today would make him act this week\. A story that is simply still running is med\./);
  const plain = buildBriefingPrompt({dateLabel: DATE});
  assert.match(plain, /high also needs its link to his files to be in the story itself: the story names the kind of asset, operator, cost, cover, ruling or organisation his files turn on/);
  assert.match(plain, /\(a tool for car claims that could one day apply to trucks\), it is med at most\./);
  assert.match(plain, /A story about other people's losses or the wider market \(cargo owners, importers, home insurers, the insurance industry at large\) is med unless it changes one of his own files, accounts or calls this week\./);
  assert.ok(plain.indexOf('high also needs its link') > plain.indexOf('- high means Bob would act on it') && plain.indexOf('high also needs its link') < plain.indexOf('- At most 3 stories'), 'with the other relevance rules');
});

test('countReruns tells declared updates from silent repeats', () => {
  const {buildRecentBriefings, countReruns} = context.BriefingPromptCore;
  const recent = buildRecentBriefings(archiveRows, '2026-09-26');
  const briefing = {sections: {
    interruptions: [{headline: 'Update: Visayas grid alert lifted as reserves recover'}, {headline: 'Visayas grid on yellow alert again'}],
    insurance: [{headline: 'Tower renews its reinsurance program'}, {headline: 'APRA targets regulatory burden'}],
    markets: [{headline: 'Peso strengthens on remittances'}],
  }};
  assert.deepEqual({...countReruns(briefing, recent)}, {updates: 1, reruns: 2});
  assert.deepEqual({...countReruns(briefing, null)}, {updates: 1, reruns: 0});
});

// 18 Nov 2026: the AXIMA November Market Update and an APRA piece from 14 Nov
// came back word for word, four days on, past the three-day headline list.
// 19 Dec 2026: the high that led the 9 Dec push came back ten days on, past a
// seven-day list and under a new link.
test('a story citing a page from the last fourteen days is left out, unless it is a declared update', () => {
  const {buildRecentBriefings, dropLinkReruns, linkKey} = context.BriefingPromptCore;
  const day = (d, sections, wildcard) => ({dateKey: '2026-11-' + d, briefing: {date: 'Nov ' + d, sections, wildcard}});
  const rows = [
    day('17', {insurance: [{headline: 'Coles cyber incident', url: 'https://www.insurancenews.com.au/coles?utm_source=rss'}]}),
    day('14', {interruptions: [{headline: 'AXIMA November Market Update', url: 'https://axima.com.au/november-market-update/'}]}, {headline: 'Nauru', url: 'https://example.org/nauru'}),
    day('08', {interruptions: [{headline: 'Fuel cost recovery obligations revived', url: 'https://example.org/fuel-order'}]}),
    day('04', {global: [{headline: 'Fourteen days back', url: 'https://example.org/fourteen'}]}),
    day('03', {global: [{headline: 'Fifteen days back', url: 'https://example.org/fifteen'}]}),
  ];
  const recent = buildRecentBriefings(rows, '2026-11-18');
  assert.ok(recent.links.includes('axima.com.au/november-market-update'), 'scheme, www, tracking and the trailing slash are dropped');
  assert.ok(recent.links.includes('insurancenews.com.au/coles'));
  assert.ok(recent.links.includes('example.org/nauru'), 'the wildcard link counts');
  assert.ok(recent.links.includes('example.org/fourteen'));
  assert.equal(linkKey('https://example.org/a?id=2'), 'example.org/a?id=2', 'a real query is kept');
  const briefing = {sections: {
    interruptions: [{headline: 'AXIMA November Market Update', url: 'http://axima.com.au/november-market-update'}, {headline: 'New outage notice', url: 'https://aemo.com.au/notice-9'}, {headline: 'Fuel cost recovery obligations revived', url: 'https://example.org/fuel-order'}],
    insurance: [{headline: 'Update: Coles finds no data loss', url: 'https://insurancenews.com.au/coles'}, {headline: 'No link at all'}],
    global: [{headline: 'Older page is fine', url: 'https://example.org/fifteen'}],
    markets: 'not a list',
  }};
  const out = dropLinkReruns(briefing, recent);
  assert.deepEqual([...out.dropped.map((d) => d.section + ': ' + d.headline)], ['interruptions: AXIMA November Market Update', 'interruptions: Fuel cost recovery obligations revived'], 'four and ten days on');
  assert.deepEqual([...out.sections.interruptions.map((s) => s.headline)], ['New outage notice']);
  assert.equal(out.sections.insurance.length, 2, 'a declared update and a story with no link stay');
  assert.equal(out.sections.global.length, 1, 'a page from fifteen days back may come back');
  assert.equal(out.sections.markets, 'not a list');
  assert.equal(briefing.sections.interruptions.length, 3, 'the briefing passed in is not changed');
  assert.equal(dropLinkReruns(briefing, null).dropped.length, 0);
  const moved = {sections: {interruptions: [
    {headline: 'Fuel-cost recovery obligations REVIVED', url: 'https://example.org/fuel-order?g=new'},
    {headline: 'Update: Fuel cost recovery obligations revived', url: 'https://example.org/fuel-order?g=newer'},
    {headline: 'Fuel cost recovery paused again', url: 'https://example.org/fuel-pause'}]}};
  assert.deepEqual([...dropLinkReruns(moved, recent).dropped.map((d) => d.headline)], ['Fuel-cost recovery obligations REVIVED'], 'the same headline at a new link');
  const short = buildRecentBriefings([day('16', {markets: [{headline: 'Peso slips', url: 'https://example.org/p1'}]})], '2026-11-18');
  assert.equal(dropLinkReruns({sections: {markets: [{headline: 'Peso slips', url: 'https://example.org/p2'}]}}, short).dropped.length, 0, 'two or three words can be another story');
  assert.ok(!recent.links.includes('example.org/fifteen'), 'fifteen days back is not in the list');
});

// ── recent ahas: a read he has not had ──

// 27-29 Nov 2026: the aha was about fuel three days running.
const ahaDay = (d, title, sections) => ({dateKey: '2026-11-' + d, briefing: {date: 'November ' + d, sections: sections || {global: [{headline: 'Story on the ' + d + 'th'}]}, aha: title ? {title, insight: 'Why.'} : null}});
const ahaRows = [
  ahaDay('28', 'Fuel has become a claims-evidence problem'),
  ahaDay('27', 'Fuel invoices become the cleaner PH BI signal'),
  ahaDay('26', 'Grid-cost evidence is moving upstream'),
  ahaDay('25', null),
  ahaDay('24', 'Peak freight can turn El Niño into BI severity'),
  ahaDay('20', 'Dependency proof is moving off the premises'),
  ahaDay('15', 'Grid resilience is becoming a claims-cost line'),
  ahaDay('14', 'Dependency cover just got a live outage test'),
];

test('aha subjects: the ones it kept returning to, read from the title', () => {
  const {ahaSubjects} = context.BriefingPromptCore;
  const of = (title) => [...ahaSubjects(title)];
  assert.deepEqual(of('Fuel relief shifts the dispute to downtime evidence'), ['fuel']);
  assert.deepEqual(of('Diesel volatility, not CPI, is the claims variable'), ['fuel', 'rates']);
  assert.deepEqual(of('Cheaper crude will not clear parts-delay risk'), ['fuel', 'freight']);
  assert.deepEqual(of('Demurrage, not diesel, is the next freight-claim driver'), ['fuel', 'freight']);
  assert.deepEqual(of('The import boom is now a parts-delay risk'), ['freight']);
  assert.deepEqual(of('Grid-cost evidence is moving upstream'), ['grid']);
  assert.deepEqual(of('The access trigger is weaker than the outage quantum'), ['grid']);
  assert.deepEqual(of('Pole strikes are becoming service-platform losses'), ['grid']);
  assert.deepEqual(of('A rate hike can hide a fuel-cost turn'), ['fuel', 'rates']);
  assert.deepEqual(of('Peak freight can turn El Niño into BI severity'), ['freight', 'weather']);
  assert.deepEqual(of('Storm severity is not the claims severity'), ['weather']);
  assert.deepEqual(of('Dependency proof is moving off the premises'), [], 'no listed subject');
  assert.deepEqual(of('The audit trail is becoming the insured asset'), []);
  assert.deepEqual(of('Spoilage claims follow the heatwave'), ['weather']);
  assert.deepEqual(of(''), []);
});

test('recent ahas: fourteen days of titles, and the subjects of the last three days', () => {
  const {buildRecentBriefings} = context.BriefingPromptCore;
  const recent = buildRecentBriefings(ahaRows, '2026-11-29');
  assert.deepEqual([...recent.ahas.map((a) => a.dateKey)], ['2026-11-28', '2026-11-27', '2026-11-26', '2026-11-24', '2026-11-20', '2026-11-15'],
    'newest first, a day without an aha skipped, 14 Nov is past fourteen days');
  assert.deepEqual({...recent.ahas[0], subjects: [...recent.ahas[0].subjects]}, {dateKey: '2026-11-28', dateLabel: 'November 28', title: 'Fuel has become a claims-evidence problem', subjects: ['fuel']});
  assert.deepEqual([...recent.ahaBlocked], ['fuel', 'grid'], '26-28 Nov; 24 Nov freight is five days back');
  assert.equal(recent.stats.ahas, 6);
  assert.equal(recent.days.length, 5, 'the headline list is still five briefings');
  const quiet = buildRecentBriefings([ahaDay('28', null)], '2026-11-29');
  assert.deepEqual([...quiet.ahas], []); assert.deepEqual([...quiet.ahaBlocked], []);
});

test('an aha on a subject from the last three days, or restating a recent title, is dropped', () => {
  const {buildRecentBriefings, dropAhaRepeat} = context.BriefingPromptCore;
  const recent = buildRecentBriefings(ahaRows, '2026-11-29');
  const today = {kind: 'connection', title: 'Fuel relief shifts the dispute to downtime evidence', insight: 'The 29 Nov aha.'};
  const out = dropAhaRepeat(today, recent);
  assert.equal(out.aha, null);
  assert.deepEqual({...out.dropped}, {reason: 'subject', subject: 'fuel', label: 'fuel', dateKey: '2026-11-28', title: today.title}, 'named by the newest aha on it');
  assert.equal(dropAhaRepeat({title: 'Outage logs are replacing invoices', insight: 'I'}, recent).dropped.label, 'the grid and power outages', 'the grid was 26 Nov');
  const fresh = {title: 'Truck sales slump makes replacement hire the downtime test', insight: 'I'};
  assert.equal(dropAhaRepeat(fresh, recent).aha, fresh, 'a new subject is kept as it is');
  assert.equal(dropAhaRepeat({title: 'Freight peaks again before Christmas', insight: 'I'}, recent).aha.title, 'Freight peaks again before Christmas', 'freight was five days back');
  const restated = dropAhaRepeat({title: 'Dependency proof moves off the premises', insight: 'I'}, recent);
  assert.equal(restated.aha, null);
  assert.deepEqual({...restated.dropped}, {reason: 'restated', subject: '', label: '', dateKey: '2026-11-20', title: 'Dependency proof moves off the premises'});
  assert.equal(dropAhaRepeat(null, recent).aha, null); assert.equal(dropAhaRepeat(null, recent).dropped, null);
  assert.equal(dropAhaRepeat(today, null).aha, today, 'no recent briefings: nothing to compare');
});

test('the prompt lists recent ahas and the subjects not to use today', () => {
  const {buildRecentBriefings} = context.BriefingPromptCore;
  const recent = buildRecentBriefings(ahaRows, '2026-11-29');
  const prompt = buildBriefingPrompt({dateLabel: 'Sunday, November 29, 2026', evidence, context: Object.assign({}, context_, {recent}), facts});
  assert.match(prompt, /RECENT AHAS — already given to Bob, newest first:\n- November 28: Fuel has become a claims-evidence problem\n- November 27: Fuel invoices become the cleaner PH BI signal\n- November 26: Grid-cost evidence is moving upstream\n- November 24: Peak freight can turn El Niño into BI severity\n- November 20: Dependency proof is moving off the premises\n/);
  assert.doesNotMatch(prompt, /\[fuel\]|\[the grid/, 'titles carry no subject tags');
  assert.match(prompt, /Not today \(an aha in the last three days was on it\): fuel; the grid and power outages\./);
  assert.match(prompt, /- aha: a RECENT AHAS block near the end of this prompt lists the ahas Bob was given in the last fourteen days, so that today's is one he has not had: never the same point as one of them/);
  assert.match(prompt, /an aha on a listed subject is removed before Bob sees it\)\. A new point on a subject he has had an aha on, or a title of the same shape, is fine\./);
  assert.doesNotMatch(prompt, /reuse a listed title's frame/, 'no frame rule: it left the aha null (1-8 Dec 2026)');
  assert.ok(prompt.indexOf('RECENT AHAS — already given') > prompt.indexOf('RECENT BRIEFINGS — already given'), 'after the headlines');
  assert.ok(prompt.trimEnd().endsWith('https://example.com/a'), 'the evidence list is still last');
  const none = buildBriefingPrompt({dateLabel: DATE, context: Object.assign({}, context_, {recent: buildRecentBriefings(archiveRows, '2026-09-26')})});
  assert.doesNotMatch(none, /RECENT AHAS|one he has not had/, 'no ahas in the archive: no block, no rule');
});

// ── the wildcard: one story from outside the beats ──

test('the wildcard lens turns with the weekday: seven distinct lenses', () => {
  const {wildcardLens, WILDCARD_LENSES} = context.BriefingPromptCore;
  const days = ['Sunday, September 27, 2026', 'Monday, September 28, 2026', 'Tuesday, September 29, 2026', 'Wednesday, September 30, 2026',
    'Thursday, October 1, 2026', 'Friday, October 2, 2026', 'Saturday, October 3, 2026'];
  assert.deepEqual(days.map((day) => wildcardLens(day).id), ['slow-change', 'number', 'history', 'against', 'far-field', 'solved', 'elsewhere']);
  assert.equal(new Set(WILDCARD_LENSES.map((lens) => lens.id)).size, 7);
  assert.equal(wildcardLens('Thursday, 10 September 2026').id, 'far-field', 'day-first labels too');
  assert.equal(wildcardLens('2026-10-01').id, 'far-field', 'a bare date is parsed');
});

test('the prompt asks for one wildcard through the day\'s lens, outside every section', () => {
  const prompt = buildBriefingPrompt({dateLabel: 'Monday, September 28, 2026'});
  assert.match(prompt, /"wrong_if": ""\},\n  "wildcard": \{"lens": "number", "headline": "", "body": "", "source": "", "url": "", "bridge": ""\}\n\}/, 'the schema stays one valid object');
  assert.match(prompt, /Today's lens is "A number that matters": one striking, recently published figure from any field/);
  assert.match(prompt, /not insurance, business interruption, markets, the Philippine or Australian economy, AI or EVs\. It does not count toward the item budget\./);
  assert.match(prompt, /The url is copied exactly from a web search result for this briefing; without one, set wildcard to null\./);
  assert.match(prompt, /Never force it: a light bridge beats a strained one\./);
  assert.match(buildBriefingPrompt({dateLabel: DATE}), /"lens": "far-field"/, 'DATE is a Thursday');
});

test('cleanWildcard keeps the known fields, a web link and the lens, or returns null', () => {
  const {cleanWildcard} = context.BriefingPromptCore;
  const kept = cleanWildcard({lens: 'history', headline: ' A canal reopens ', body: 'Reported.', source: 'BBC', url: 'https://bbc.co.uk/x', bridge: 'Worth asking whether…', grounded: true, extra: '<x>'}, DATE);
  assert.deepEqual({...kept}, {lens: 'history', headline: 'A canal reopens', body: 'Reported.', source: 'BBC', url: 'https://bbc.co.uk/x', bridge: 'Worth asking whether…', grounded: true});
  assert.equal(cleanWildcard({lens: 'made-up', headline: 'H', body: 'B', bridge: 'Br'}, DATE).lens, 'far-field', 'an unknown lens falls back to the day\'s');
  assert.equal(cleanWildcard({headline: 'H', body: 'B', bridge: 'Br', url: 'javascript:alert(1)'}).url, '');
  assert.equal(cleanWildcard({headline: 'H', body: 'B', bridge: 'Br', grounded: 'yes'}).grounded, false);
  assert.equal(cleanWildcard({headline: 'H', body: 'B'}), null, 'no bridge, no card');
  assert.equal(cleanWildcard(null), null);
  assert.equal(cleanWildcard(['x']), null);
});

test('recent wildcards are listed so they are not repeated', () => {
  const {buildRecentBriefings} = context.BriefingPromptCore;
  const rows = [{dateKey: '2026-09-25', briefing: {date: 'Friday, September 25, 2026', sections: {}, wildcard: {headline: 'A Roman aqueduct still carries water'}}}];
  const recent = buildRecentBriefings(rows, '2026-09-26');
  assert.equal(recent.days[0].wildcard, 'A Roman aqueduct still carries water', 'a day with only a wildcard still counts');
  const prompt = buildBriefingPrompt({dateLabel: DATE, context: Object.assign({}, context_, {recent})});
  assert.match(prompt, /\n  Wildcard: A Roman aqueduct still carries water/);
  assert.match(prompt, /- wildcard must not be a story, or a subject, listed as a Wildcard in the block\./);
  assert.doesNotMatch(buildBriefingPrompt({dateLabel: DATE}), /listed as a Wildcard/, 'only with a recent block');
});

// ── Wednesday: one AI pick for his work and income ──

test('the AI pick is asked for on Wednesdays only, tied to a step of his work, with a searched link', () => {
  const {aiPickDay, AI_PICK_STEPS} = context.BriefingPromptCore;
  assert.equal(aiPickDay('Wednesday, December 2, 2026'), true);
  assert.equal(aiPickDay('Thursday, December 3, 2026'), false);
  assert.equal(aiPickDay('2026-12-02'), true, 'a bare date is read too');
  assert.deepEqual([...AI_PICK_STEPS.map((s) => s.id)], ['rfi', 'workbook', 'invoice', 'report', 'settlement', 'research', 'income']);
  const wed = buildBriefingPrompt({dateLabel: 'Wednesday, December 2, 2026'});
  assert.match(wed, /WEDNESDAY — ONE AI PICK FOR HIS WORK AND INCOME:/);
  assert.match(wed, /step is exactly one of: rfi \(deciding what to ask a claimant or asset owner for, and writing the plain-English RFI email\); workbook \(/);
  assert.match(wed, /income \(a service, product or kind of client he could take on with AI/);
  assert.match(wed, /copied exactly from a web search result for this briefing, and never a roundup or tracker page \(the ai section's rule\)\. Without one, set ai_pick to null\./);
  assert.match(wed, /Never an invented figure, percentage or price\./);
  assert.match(wed, /Claim files hold insurers' and claimants' confidential information: say whether it can be used without uploading claim documents/);
  assert.match(wed, /If nothing real fits a step of his work this week, set ai_pick to null\./);
  assert.match(wed, /"bridge": ""\},\n  "ai_pick": \{"step": "workbook", "headline": "", "what": "", "use": "", "payoff": "", "care": "", "source": "", "url": ""\}\n\}/, 'the schema stays one valid object');
  const thu = buildBriefingPrompt({dateLabel: 'Thursday, December 3, 2026'});
  assert.doesNotMatch(thu, /ai_pick|AI PICK/);
});

test('the Monday look back and the Wednesday pick never share a day, and each closes the schema', () => {
  const week = {from: '2026-11-23', to: '2026-11-29', stories: [], numbers: [], stats: {}};
  const mon = buildBriefingPrompt({dateLabel: 'Monday, November 30, 2026', context: Object.assign({}, context_, {week})});
  assert.match(mon, /"bridge": ""\},\n  "week": \[\{"line": "network", "headline": "", "point": ""\}\]\n\}/);
  assert.doesNotMatch(mon, /ai_pick/);
});

test('recent picks are listed so they are not repeated; cleanAiPick keeps the known fields', () => {
  const {buildRecentBriefings, cleanAiPick} = context.BriefingPromptCore;
  const rows = [
    {dateKey: '2026-11-25', briefing: {date: 'Wednesday, November 25, 2026', sections: {global: [{headline: 'G'}]}, ai_pick: {step: 'workbook', headline: 'Excel adds an agent mode for workbooks'}}},
    {dateKey: '2026-11-18', briefing: {date: 'Wednesday, November 18, 2026', sections: {global: [{headline: 'G2'}]}, ai_pick: {step: 'rfi', headline: 'A PDF assistant that drafts follow-up questions'}}},
    {dateKey: '2026-11-17', briefing: {date: 'Tuesday, November 17, 2026', sections: {global: [{headline: 'G3'}]}}},
  ];
  const recent = buildRecentBriefings(rows, '2026-12-02');
  assert.deepEqual([...recent.aiPicks.map((p) => p.dateKey + ' ' + p.step)], ['2026-11-25 workbook', '2026-11-18 rfi']);
  const prompt = buildBriefingPrompt({dateLabel: 'Wednesday, December 2, 2026', context: Object.assign({}, context_, {recent})});
  assert.match(prompt, /not a pick he was given recently \(listed below\)\.[\s\S]*Recent AI picks, not to repeat:\n- Wednesday, November 25, 2026: Excel adds an agent mode for workbooks\n- Wednesday, November 18, 2026: A PDF assistant that drafts follow-up questions/);
  const pick = cleanAiPick({step: 'invoice', headline: ' A model that reads scanned invoices ', what: 'Reported.', use: 'Give it the invoice.', payoff: 'Could cut the review.', care: 'Check client rules.', source: 'Maker', url: 'https://maker.example/news', grounded: true, extra: '<x>'});
  assert.deepEqual({...pick}, {step: 'invoice', headline: 'A model that reads scanned invoices', what: 'Reported.', use: 'Give it the invoice.', payoff: 'Could cut the review.', care: 'Check client rules.', source: 'Maker', url: 'https://maker.example/news', grounded: true});
  assert.equal(cleanAiPick({...pick, step: 'golf'}), null, 'an unknown step');
  assert.equal(cleanAiPick({...pick, care: ''}), null, 'no pick without its care line');
  assert.equal(cleanAiPick({...pick, url: 'javascript:alert(1)'}).url, '');
  assert.equal(cleanAiPick({...pick, grounded: 'yes'}).grounded, false);
  assert.equal(cleanAiPick(null), null);
});

// ── AI makers across the ai section and the pick ──

test('a story is about the makers its headline names or whose own site it links, else those its body names', () => {
  const {aiMakersOf} = context.BriefingPromptCore;
  // Real ai stories, 23-29 Nov 2026.
  assert.deepEqual([...aiMakersOf({headline: 'OpenAI rolls ChatGPT Space out to Plus users', url: 'https://help-lb.openai.com/en/articles/x'})], ['openai']);
  assert.deepEqual([...aiMakersOf({headline: 'Anthropic beta lets Claude review, fix and approve code', url: 'https://www.itpro.com/x'})], ['anthropic']);
  assert.deepEqual([...aiMakersOf({headline: 'Microsoft debuts six AI models as it pushes toward frontier', body: 'It now competes with OpenAI and Anthropic.', url: 'https://www.axios.com/x'})], ['microsoft'],
    'the body naming rivals does not make it their story');
  assert.deepEqual([...aiMakersOf({headline: 'Google makes Workspace MCP servers generally available', url: 'https://workspaceupdates.googleblog.com/x'})], ['google']);
  assert.deepEqual([...aiMakersOf({headline: 'Agents now complete half of long research tasks', url: 'https://openai.com/index/x'})], ['openai'], 'its own site');
  assert.deepEqual([...aiMakersOf({headline: 'AI agents move from demo to operating-model problem', body: 'Copilot pilots stall.', url: 'https://www.kiplinger.com/x'})], ['microsoft'], 'the body when the headline names none');
  assert.deepEqual([...aiMakersOf({headline: 'Companies still don\'t quite know what to do with AI', body: 'A survey.'})], []);
  assert.deepEqual([...aiMakersOf({headline: 'Metaverse and metadata', body: ''})], [], 'whole words only');
  assert.deepEqual([...aiMakersOf(null)], []);
});

test('the last fourteen days of ai stories and picks are counted by maker, and the prompt is told when one has more than half', () => {
  const {buildRecentBriefings} = context.BriefingPromptCore;
  const day = (key, ai, pick) => ({dateKey: key, briefing: {date: key, sections: {global: [{headline: 'G ' + key}], ai}, ai_pick: pick || null}});
  const openai = (h) => ({headline: h, url: 'https://help.openai.com/en/articles/' + h.length});
  const rows = [
    day('2026-12-01', [openai('OpenAI adds time awareness for agents')]),
    day('2026-11-28', [openai('OpenAI and Cisco target vulnerability overload')]),
    day('2026-11-26', [{headline: 'Anthropic beta lets Claude review code', url: 'https://www.itpro.com/a'}]),
    day('2026-11-25', [openai('OpenAI puts GPT-6.2 in the API'), {headline: 'Google makes Workspace MCP servers available', url: 'https://workspaceupdates.googleblog.com/a'}],
      {step: 'workbook', headline: 'ChatGPT can work inside Excel', url: 'https://help.openai.com/en/articles/20001063'}),
    day('2026-11-17', [openai('OpenAI ships an old thing')]),
  ];
  const recent = buildRecentBriefings(rows, '2026-12-02');
  assert.equal(recent.aiMakers.days, 4, '17 Nov is outside the fourteen days');
  assert.equal(recent.aiMakers.stories, 6);
  assert.equal(recent.aiMakers.counts.openai, 4);
  assert.equal(recent.aiMakers.counts.anthropic, 1);
  assert.equal(recent.aiMakers.ownSite.openai, 4);
  assert.deepEqual([...recent.aiPicks[0].makers], ['openai']);
  const prompt = buildBriefingPrompt({dateLabel: 'Wednesday, December 2, 2026', context: Object.assign({}, context_, {recent})});
  assert.match(prompt, /AI SECTION — across the makers:\n- The ai section is what AI makers released or changed that bears on his work, from all of them: OpenAI, Anthropic, Google, Microsoft, Meta and the rest\./);
  assert.match(prompt, /At most one ai story may link to a maker's own pages/);
  assert.match(prompt, /In the last 14 days his ai section and AI picks had 6 stories \(one naming two makers counts for both\): OpenAI 4 \(4 linking its own pages\), Anthropic 1, Google 1 \(1 linking its own pages\), Microsoft 0, Meta 0, xAI 0\./);
  assert.match(prompt, /- OpenAI had more than half of them\. Today a story about OpenAI needs to be clearly the biggest AI news of the day/);
  assert.match(prompt, /Recent AI picks, not to repeat:\n- 2026-11-25: ChatGPT can work inside Excel \(OpenAI\)/);
  assert.match(prompt, /across the makers \(ChatGPT, Claude, Gemini, Copilot and the rest\), not only the first results/);
  // A spread that no one maker leads by half: the count is given, the warning is not.
  const even = buildRecentBriefings([rows[2], rows[3]], '2026-12-02');
  const evenPrompt = buildBriefingPrompt({dateLabel: 'Thursday, December 3, 2026', context: Object.assign({}, context_, {recent: even})});
  assert.match(evenPrompt, /had 4 stories/);
  assert.doesNotMatch(evenPrompt, /had more than half of them/);
  // With no archive the rules still stand, without a count.
  const bare = buildBriefingPrompt({dateLabel: 'Thursday, December 3, 2026'});
  assert.match(bare, /AI SECTION — across the makers:/);
  assert.doesNotMatch(bare, /In the last 14 days his ai section/);
});

// ── his work and his accounts ──

test('the prompt says what his work turns on, and asks the relevance line to name the number it moves', () => {
  const prompt = buildBriefingPrompt({dateLabel: DATE});
  assert.match(prompt, /claims-quantum specialist working for Australian insurers \(mainly QBE and Allianz\) and their solicitors/);
  assert.match(prompt, /HIS WORK — what the insurance, interruptions and global sections are for:/);
  assert.match(prompt, /vehicles striking utility and road assets/);
  assert.match(prompt, /loss of income for heavy-vehicle operators/);
  assert.match(prompt, /first-party business interruption for small businesses/);
  assert.match(prompt, /AER determinations, linesworker and contractor rates/);
  assert.match(prompt, /If the best you can say is that insurers are exposed, the story has not earned its place\./);
  assert.match(prompt, /This steers priority only\. It never overrides grounding/);
});

test('stories he follows: named with the last report, eight searched for and the rest only listed, and no block without them', () => {
  const {cleanFollows} = context.BriefingPromptCore;
  const follows = {f1: {headline: 'Woolworths shuts online shopping', day: '2026-12-09', updates: [{headline: 'Update: Woolworths restores some systems', day: '2026-12-11'}, {headline: 'Before he followed it', day: '2026-12-01'}, null]},
    f2: {headline: 'Road user\ncharge frozen', day: '2026-12-17'}, f3: {headline: '', day: '2026-12-17'}, f4: {headline: 'No day'}};
  const prompt = buildBriefingPrompt({dateLabel: DATE, context: Object.assign({}, context_, {follows})});
  assert.match(prompt, /STORIES HE FOLLOWS — private context, not news:\n- \[f2\] Road user charge frozen \(2026-12-17\)\n- \[f1\] Woolworths shuts online shopping \(2026-12-09\); last report: Woolworths restores some systems \(2026-12-11\)\n/);
  assert.match(prompt, /with at most one search each/);
  assert.match(prompt, /Label every story that continues one on the list by adding a field "follows"/);
  assert.doesNotMatch(prompt, /No day|Before he followed/);
  const many = Object.fromEntries(Array.from({length: 12}, (_, i) => ['f' + i, {headline: 'Story ' + i, day: '2026-12-' + (10 + i)}]));
  assert.deepEqual([cleanFollows(many).length, cleanFollows(many)[0].headline], [12, 'Story 11']);
  assert.deepEqual([...cleanFollows(many).filter((f) => !f.search).map((f) => f.id)], ['f3', 'f2', 'f1', 'f0'], 'the four quietest are listed only');
  assert.doesNotMatch(prompt, /not searched for|below that line/i, 'eight or fewer: nothing about a second group');
  const all = buildBriefingPrompt({dateLabel: DATE, context: Object.assign({}, context_, {follows: many})});
  assert.match(all, /- \[f4\] Story 4 \(2026-12-14\)\nListed, not searched for:\n- \[f3\] Story 3 \(2026-12-13\)\n- \[f2\][^\n]*\n- \[f1\][^\n]*\n- \[f0\] Story 0 \(2026-12-10\)\n/);
  assert.equal(all.split('\nListed, not searched for:\n').length, 2, 'one line between the groups');
  assert.match(all, /on each one above the line "Listed, not searched for:" since that report, with at most one search each/);
  assert.match(all, /Spend no search on the ones below that line\./);
  assert.equal(cleanFollows(Object.assign({f12: {headline: 'Thirteenth', day: '2026-12-01'}}, many)).length, 12);
  // Three followed on one day: the latest first, whatever order they are stored in.
  const day = {f1: {headline: 'A', day: '2026-12-23', at: 1}, f2: {headline: 'B', day: '2026-12-23', at: 3}, f3: {headline: 'C', day: '2026-12-23', at: 2}};
  for (const ids of [['f1', 'f2', 'f3'], ['f3', 'f2', 'f1'], ['f2', 'f1', 'f3']]) assert.deepEqual([...cleanFollows(Object.fromEntries(ids.map((id) => [id, day[id]]))).map((f) => f.id)], ['f2', 'f3', 'f1']);
  for (const none of [undefined, null, {}, 'x']) assert.doesNotMatch(buildBriefingPrompt({dateLabel: DATE, context: Object.assign({}, context_, {follows: none})}), /STORIES HE FOLLOWS/);
});

test('follow labels: only an id the prompt listed is kept, and it survives the save', () => {
  const {checkFollowLabels, normaliseBriefing} = context.BriefingPromptCore;
  const follows = {f1: {headline: 'Worst heat forecast for SA', day: '2026-12-22'}, 'bad id': {headline: 'x', day: '2026-12-22'}};
  const story = (label) => Object.assign({headline: 'H'}, label === undefined ? {} : {follows: label});
  const briefing = () => ({date: 'd', sections: {insurance: [story('f1'), story('[f1]'), story('f9'), story('bad id')], global: [story(), story(''), story(7), null], odd: 'x'}});
  const b = briefing(), n = checkFollowLabels(b, follows);
  assert.deepEqual([n.kept, n.dropped], [2, 3]);
  assert.deepEqual(b.sections.insurance.map((s) => s.follows), ['f1', 'f1', undefined, undefined]);
  assert.ok(b.sections.global.every((s) => !s || !('follows' in s)));
  const twelve = Object.fromEntries(Array.from({length: 12}, (_, i) => ['f' + i, {headline: 'Story ' + i, day: '2026-12-' + (10 + i)}]));
  assert.equal(checkFollowLabels({sections: {insurance: [story('f0')]}}, twelve).kept, 1, 'a story listed but not searched for can be labelled');
  assert.equal(checkFollowLabels(briefing(), null).kept, 0, 'nothing followed, nothing kept');
  assert.equal(checkFollowLabels({}, follows).kept + checkFollowLabels(null, follows).kept, 0);
  b.sections.global.pop(); delete b.sections.odd;
  assert.deepEqual([...normaliseBriefing(b).sections.insurance.map((s) => s.follows)], ['f1', 'f1', '', '']);
  assert.equal(normaliseBriefing({date: 'd', sections: {global: [story('<img>')]}}).sections.global[0].follows, '', 'a pasted briefing is held to the same');
});

test('his accounts: a starter list, cleaned, matched as whole words, and given to the briefing as private context', () => {
  const {DEFAULT_ACCOUNTS, cleanAccounts, accountsInText} = context.BriefingPromptCore;
  assert.ok(DEFAULT_ACCOUNTS.some((a) => a.name === 'QBE') && DEFAULT_ACCOUNTS.some((a) => a.name === 'SA Power Networks'));
  const clean = cleanAccounts([{name: ' QBE ', aliases: ['QBE Insurance', ''], kind: 'insurer'}, {name: 'qbe'}, {name: ''}, {name: 'New firm', kind: 'weird'}, null]);
  assert.deepEqual(clean.map((a) => a.name), ['QBE', 'New firm'], 'duplicates and blanks dropped');
  assert.equal(clean[1].kind, 'other');
  assert.equal(cleanAccounts(Array.from({length: 60}, (_, i) => ({name: 'A' + i}))).length, 40);
  const list = [{name: 'Ergon Energy', aliases: ['Ergon']}, {name: 'SA Power Networks', aliases: ['SAPN']}, {name: 'Hall & Wilcox'}, {name: 'QBE'}];
  assert.deepEqual([...accountsInText('SAPN lifts pole charges; Hall & Wilcox acts', list)], ['SA Power Networks', 'Hall & Wilcox']);
  assert.deepEqual([...accountsInText('An ergonomic chair for QBE staff', list)], ['QBE'], 'whole words only: ergonomic is not Ergon');
  assert.deepEqual([...accountsInText('Ergon crews restore power', list)], ['Ergon Energy']);
  assert.deepEqual([...accountsInText('', list)], []);
  const prompt = buildBriefingPrompt({dateLabel: DATE, context: Object.assign({}, context_, {accounts: list})});
  assert.match(prompt, /HIS ACCOUNTS:\n- A HIS ACCOUNTS block near the end of this prompt names the organisations his files involve/);
  assert.match(prompt, /Search for news on them\./);
  assert.match(prompt, /never report the list/);
  assert.match(prompt, /HIS ACCOUNTS — private context, not news:\nErgon Energy \(Ergon\); SA Power Networks \(SAPN\); Hall & Wilcox; QBE/);
  assert.doesNotMatch(buildBriefingPrompt({dateLabel: DATE}), /HIS ACCOUNTS/, 'no list, no block');
});

// The 26 Sep regenerate: an account name-dropped, generic watch metrics, an
// index-close story, and nothing from his beats.
test('accounts are named only when the story is about them, and his beats are searched first', () => {
  const prompt = buildBriefingPrompt({dateLabel: DATE, context: Object.assign({}, context_, {accounts: [{name: 'QBE'}]})});
  assert.match(prompt, /Name an account in a relevance line only when the story itself is about that organisation\. Never add an account's name to a story that does not mention it/);
  assert.match(prompt, /not even as a comparison \("Allianz-style", "like QBE", "QBE's peers"\)/);
  assert.match(prompt, /Before filling the interruptions and global sections with general news, search specifically for: electricity network charges/);
  assert.match(prompt, /heavy-vehicle repair times, parts shortages, prime-mover hire and freight rates/);
});
// 6 Oct 2026: the AER's Transgrid decision was found but ran only as the watch
// line, and no network story ran on 3-6 Oct.
test('the networks get a search of their own, and a beat story is never only the watch line', () => {
  const prompt = buildBriefingPrompt({dateLabel: DATE});
  assert.match(prompt, /Run at least one search on the electricity networks themselves, separately from general news: AER determinations and cost pass-throughs/);
  assert.match(prompt, /Never leave one only in the watch line: when the one thing to watch is on these beats, the story behind it is in the briefing too/);
  const noNetworks = buildBriefingPrompt({dateLabel: DATE, profile: {files: 'Small-business BI for Allianz.', matters: 'storms', lookFor: 'hail'}});
  assert.doesNotMatch(noNetworks, /search on the electricity networks/, 'a profile without network work is not asked for it');
});
test('a watch metric must resolve on a known day, and markets never run an index move', () => {
  const prompt = buildBriefingPrompt({dateLabel: DATE});
  assert.match(prompt, /It must be something that will resolve or change on a known day: a named decision, hearing, release or data point\. A database or page that simply updates every day or week/);
  assert.match(prompt, /In the markets section, never run a story whose headline is an index or currency move/);
  assert.match(prompt, /Give its due date only if a search result or the fetched list states it \(a scheduled hearing, a published release date\)\. If none does, write "no date set"/);
});
test('the fetched list carries network and trucking news, used in insurance only when it moves a claim', () => {
  const prompt = buildBriefingPrompt({dateLabel: DATE, evidence});
  assert.match(prompt, /insurance trade news, plus electricity-network and trucking trade news for the costs his claims turn on/);
  assert.match(prompt, /A network or trucking story belongs in insurance only when it moves a cost or a claim in his files/);
});

// ── his profile (About you): one profile every AI feature reads ──

test('the profile: unedited, the briefing is unchanged; a missing field is the default, an emptied box is left out', () => {
  const {cleanProfile, isDefaultProfile, DEFAULT_PROFILE, PROFILE_FIELDS} = context.BriefingPromptCore;
  assert.deepEqual(Array.from(PROFILE_FIELDS.map((f) => f.key)), ['work', 'files', 'matters', 'lookFor', 'other']);
  assert.equal(buildBriefingPrompt({dateLabel: DATE, profile: DEFAULT_PROFILE}), buildBriefingPrompt({dateLabel: DATE}), 'the default profile is exactly the old prompt');
  assert.equal(isDefaultProfile(null), true); assert.equal(isDefaultProfile({other: 'x'}), false);
  const clean = cleanProfile({work: '', files: '  QBE pole strikes  \n\n  Heavy-vehicle LOI ', matters: '', other: 'x'.repeat(900)});
  assert.equal(clean.work, DEFAULT_PROFILE.work, 'his work is never empty');
  assert.equal(clean.files, 'QBE pole strikes\nHeavy-vehicle LOI', 'lines kept, spaces tidied, blank lines dropped');
  assert.equal(clean.matters, '', 'an emptied box stays empty');
  assert.equal(clean.lookFor, DEFAULT_PROFILE.lookFor, 'a missing field is the default');
  assert.equal(clean.other.length, 600);
});
test('the briefing uses his own words when he edits them, and keeps the rules', () => {
  const prompt = buildBriefingPrompt({dateLabel: DATE, profile: {work: 'I assess BI claims for Allianz.', files: 'Small-business BI for Allianz.\nSome QBE pole strikes.', matters: 'storms and grid outages', lookFor: '', other: 'Prefers Australian sources'}});
  assert.equal(prompt.split('\n')[1], 'About Bob: I assess BI claims for Allianz.');
  assert.match(prompt, /\n- Small-business BI for Allianz\.\n- Some QBE pole strikes\.\n- A story earns its place when it moves one of those numbers or triggers: storms and grid outages\.\n/);
  assert.doesNotMatch(prompt, /search specifically for/, 'an emptied search box drops that line');
  assert.match(prompt, /- Also keep in mind: Prefers Australian sources\./);
  assert.match(prompt, /If the best you can say is that insurers are exposed, the story has not earned its place\./, 'the rules stay');
  assert.match(prompt, /This steers priority only\. It never overrides grounding/);
  assert.doesNotMatch(prompt, /Stobie poles/, 'the old file mix is gone');
  assert.equal(buildBriefingPrompt({dateLabel: DATE, profile: {work: 'An insurance assessor.'}}).split('\n')[1], 'Bob is an insurance assessor.');
});
test('the short profile the other AI features carry', () => {
  const {profileBrief, DEFAULT_PROFILE} = context.BriefingPromptCore;
  const lines = Array.from(profileBrief(DEFAULT_PROFILE));
  assert.equal(lines[0], 'Bob is a forensic business-interruption and claims-quantum specialist working for Australian insurers (mainly QBE and Allianz) and their solicitors, and with Philippine consulting firms.');
  assert.match(lines[1], /^His files: Most of his files are third-party property damage claims for QBE.*heavy-vehicle operators.*mostly for Allianz/);
  assert.match(lines[2], /^What moves his numbers: electricity network costs/);
  assert.equal(lines.length, 3, 'no "Also" line when Anything else is empty');
  assert.deepEqual(Array.from(profileBrief({work: 'Allianz BI only', files: '', matters: '', other: 'Uses Australian spelling'})), ['About Bob: Allianz BI only.', 'Also: Uses Australian spelling.']);
});
test('the votes that count are the ones the briefing reads, with their links', () => {
  const {readerVotes, buildReaderFeedback} = context.BriefingPromptCore;
  const entries = {'2026-09-28': {feedback: [{headline: 'A', url: 'https://x.com/a', section: 'insurance', vote: 1}, {headline: 'B', vote: -1}]}, '2026-09-29': {feedback: [{headline: 'B', vote: 0}]}};
  const votes = readerVotes(entries, '2026-10-01');
  assert.deepEqual(Array.from(votes.up.map((v) => v.url)), ['https://x.com/a']); assert.equal(votes.down.length, 0, 'a vote taken back is none');
  assert.match(buildReaderFeedback(entries, '2026-10-01').block, /More like this:\n- \[insurance\] A/);
  const none = readerVotes(null, '2026-10-01'); assert.equal(none.up.length + none.down.length, 0);
});
// The saved shape moved here from index.html on 1 Nov 2026, so the 05:40
// server build and a tap of Generate save the same document.
test('a briefing saves the same shape whichever side builds it', () => {
  const {normaliseBriefing, briefingDocKey} = context.BriefingPromptCore;
  const saved = normaliseBriefing({date: 'Sunday, November 1, 2026', fx: {usdphp: 58.1}, extra: 'dropped', facts: {mode: 'verified'},
    context: {recent: {reruns: 0}}, sections: [{id: 'insurance', stories: [{headline: 'H', body: 'B', url: 'https://x.com/a', grounded: true, groundedBy: 'feed',
      relevance: 'R', relevance_level: 'high', watch_metric: 'APRA data', horizon: 'Weeks', junk: 1}, {headline: 'Off profile', relevant: false, relevance: 'gone', groundedBy: 'model'}]}],
    aha: {kind: 'connection', title: 'T', insight: 'I', links: ['H', 'Not here']}});
  assert.deepEqual(Object.keys(saved), ['date', 'markets', 'peso', 'weather', 'watch', 'watch_source', 'watch_followup', 'grounding', 'links', 'context', 'sections', 'aha', 'wildcard', 'week', 'ai_pick']);
  assert.equal(saved.ai_pick, null, 'no pick on a Sunday');
  assert.equal(saved.peso.usdphp, 58.1, 'fx is read as peso');
  assert.deepEqual(Object.keys(saved.sections.insurance[0]), ['headline', 'body', 'source', 'url', 'grounded', 'groundedBy', 'relevance', 'relevance_level', 'watch_metric', 'horizon', 'follows']);
  assert.equal(saved.sections.insurance[1].relevance, '', 'a story marked not relevant loses its line');
  assert.equal(saved.sections.insurance[1].groundedBy, '');
  assert.deepEqual(Array.from(saved.aha.links), ['H']);
  assert.equal(saved.wildcard, null);
  assert.equal(normaliseBriefing({date: 'd', sections: {global: []}}).aha, null, 'an older briefing without one');
  // The ids already in Firestore, e.g. Saturday--October-31--2026.
  assert.equal(briefingDocKey('Saturday, October 31, 2026'), 'Saturday--October-31--2026');
  assert.equal(briefingDocKey(''), '');
});

// 28 Nov 2026: a Monday look back, sorted into his three kinds of file.
test('Monday: last week in his lines is built only from last week, and only what matches it is kept', () => {
  const {buildLastWeek, cleanWeek, normaliseBriefing} = context.BriefingPromptCore;
  const plain = (v) => JSON.parse(JSON.stringify(v));
  const day = (key, sections) => ({dateKey: key, briefing: {sections}});
  const st = (headline, extra = {}) => Object.assign({headline, body: 'b', source: 's', url: 'https://x.test/' + headline.length, relevance: 'Why: ' + headline, relevance_level: 'med'}, extra);
  const archive = [
    day('2026-11-30', {insurance: [st('Today is not last week')]}),
    day('2026-11-29', {insurance: [st('AER opens 2029-34 reset track for NSW distributors', {relevance_level: 'high'})], ai: [st('An AI story is left out')]}),
    day('2026-11-26', {interruptions: [st('AEMO lists Hazelwood-South Morang 500 kV outage for next week')], global: [st('Freight rates climb on east coast routes')]}),
    day('2026-11-24', {insurance: [st('AER opens 2029-34 reset track for NSW distributors')]}),
    day('2026-11-22', {insurance: [st('Two weeks ago is not last week')]})
  ];
  const changes = [
    {title: 'Diesel terminal gate prices', summary: 'Sydney 244.5 c/L', at: '2026-11-27T01:00:00Z', url: 'https://aip.test/tgp'},
    {title: 'CPI, all groups, annual change', summary: '4.3% to 4.9%', at: '2026-11-20T01:00:00Z', url: 'https://abs.test/cpi'}
  ];
  assert.equal(buildLastWeek(archive, '2026-12-01', changes), null, 'only on a Monday');
  const week = buildLastWeek(archive, '2026-11-30', changes);
  assert.equal(week.from, '2026-11-23'); assert.equal(week.to, '2026-11-29');
  assert.deepEqual(plain(week.stories.map((s) => s.headline)), ['AER opens 2029-34 reset track for NSW distributors', 'AEMO lists Hazelwood-South Morang 500 kV outage for next week', 'Freight rates climb on east coast routes'],
    'insurance first, then interruptions and global; a repeat headline once; not today, not two weeks ago, not ai');
  assert.equal(week.stories[0].dateKey, '2026-11-24', 'the first day it ran');
  assert.deepEqual(plain(week.numbers.map((n) => n.title)), ['Diesel terminal gate prices'], 'Numbers published last week only');
  assert.equal(buildLastWeek([archive[2]], '2026-11-30', []), null, 'fewer than three things: no look back');
  // 23 Nov 2026: one diesel release for seven cities is one line.
  const diesel = (city, a, b) => ({title: 'Diesel terminal gate price, ' + city + ' (AIP average of four wholesalers, incl GST)', summary: 'Diesel terminal gate price, ' + city + ' (AIP average of four wholesalers, incl GST): ' + a + ' c/L → ' + b + ' c/L (2026-11-13 → 2026-11-20)', at: '2026-11-23T01:00:00Z', url: 'https://aip.test/tgp'});
  const grouped = buildLastWeek(archive, '2026-11-30', [diesel('Adelaide', 246.4, 241.8), diesel('Sydney', 249.4, 244.5)]);
  assert.deepEqual(plain(grouped.numbers), [{dateKey: '2026-11-23', title: 'Diesel terminal gate price', summary: 'Adelaide 246.4 c/L → 241.8 c/L; Sydney 249.4 c/L → 244.5 c/L', url: 'https://aip.test/tgp'}]);

  const prompt = buildBriefingPrompt({dateLabel: 'Monday, November 30, 2026', context: {week}});
  assert.match(prompt, /"week": \[\{"line": "network", "headline": "", "point": ""\}\]/);
  assert.match(prompt, /LAST WEEK — what Bob was given 2026-11-23 to 2026-11-29:/);
  assert.match(prompt, /\[2026-11-27 · Numbers\] Diesel terminal gate prices — Sydney 244\.5 c\/L/);
  JSON.parse(prompt.slice(prompt.indexOf('{'), prompt.indexOf('\n}\n') + 2).replace(/"lens": "[^"]*"/, '"lens": "x"'));
  assert.doesNotMatch(buildBriefingPrompt({dateLabel: 'Tuesday, December 1, 2026', context: {}}), /"week"|LAST WEEK/, 'other days: no week at all');

  const kept = cleanWeek([
    {line: 'network', headline: 'AER opens 2029-34 reset track for NSW distributors', point: 'Network labour and overhead claims will cite the new determination.'},
    {line: 'heavy', headline: 'Diesel terminal gate prices', point: 'Saved fuel costs in a downtime claim move with these prices.'},
    {line: 'sme', headline: 'A story nobody was given', point: 'Invented.'},
    {line: 'poker', headline: 'Freight rates climb on east coast routes', point: 'Unknown line.'},
    {line: 'heavy', headline: 'AER opens 2029-34 reset track for NSW distributors', point: 'Same story twice.'},
    {line: 'heavy', headline: 'freight rates climb on east coast routes', point: 'Hire and freight lines in a loss-of-income claim rise.'},
    {line: 'heavy', headline: 'AEMO lists Hazelwood-South Morang 500 kV outage for next week', point: 'A third heavy item is over the cap.'}
  ], week);
  assert.deepEqual(plain(kept.items.map((i) => i.line + ': ' + i.headline)), ['network: AER opens 2029-34 reset track for NSW distributors', 'heavy: Diesel terminal gate prices', 'heavy: Freight rates climb on east coast routes'],
    'an invented headline, an unknown line, a repeat and a third item in one line are dropped; the stored title is used');
  assert.equal(kept.items[1].kind, 'number'); assert.equal(kept.items[1].url, 'https://aip.test/tgp'); assert.equal(kept.items[0].dateKey, '2026-11-24');
  assert.equal(cleanWeek([{line: 'sme', headline: 'Nothing', point: 'x'}], week), null);
  assert.equal(cleanWeek([{line: 'network', headline: 'AER opens 2029-34 reset track for NSW distributors', point: 'p'}], null), null, 'no block, no week');

  const saved = normaliseBriefing({date: 'Monday, November 30, 2026', sections: {insurance: []}, week: kept});
  assert.deepEqual(plain(saved.week), plain(kept), 'the save keeps it');
  assert.equal(normaliseBriefing({date: 'x', sections: {}, week: {from: 'bad', to: '2026-11-29', items: kept.items}}).week, null);
  assert.equal(normaliseBriefing({date: 'x', sections: {}}).week, null);
});

test('searchPlan: the Claude wording and HOW TO WORK TODAY last; without it the prompt is the gpt-5.5 one', () => {
  const core = context.BriefingPromptCore;
  const wed = 'Wednesday, December 2, 2026', fri = 'Friday, December 4, 2026';
  const gpt = buildBriefingPrompt({dateLabel: wed, evidence});
  assert.match(gpt, /- Output only valid JSON\. No markdown fences\. No prose before or after\./);
  assert.match(gpt, /Do not web-search for it and do not add stories from your own knowledge\./);
  assert.doesNotMatch(gpt, /HOW TO WORK TODAY/);
  const claude = buildBriefingPrompt({dateLabel: wed, evidence, searchPlan: {searches: 40}});
  assert.doesNotMatch(claude, /Do not web-search/);
  assert.doesNotMatch(claude, /No prose before or after\.$/m);
  assert.match(claude, /- Your final message is only the JSON object: no markdown fences, no prose before or after it\. Searching comes first/);
  assert.match(claude, /This is about the insurance section alone; every other section is built from your searches today\./);
  // Last, after the fetched list, and Wednesday's pick gets searches of its own.
  const plan = claude.indexOf('HOW TO WORK TODAY —');
  assert.ok(plan > claude.indexOf('FETCHED AUSTRALIAN INSURANCE STORIES'));
  assert.match(claude.slice(plan), /up to 40 searches/);
  assert.match(claude, /the AI pick, with searches of its own/);
  assert.doesNotMatch(buildBriefingPrompt({dateLabel: fri, evidence, searchPlan: {searches: 40}}), /AI pick, with searches/);
  // No fetched list: only the JSON rule changes, and the plan still closes the prompt.
  const bare = buildBriefingPrompt({dateLabel: fri, searchPlan: {searches: 25}});
  assert.match(bare, /up to 25 searches/);
  assert.ok(bare.trimEnd().endsWith('nothing comes after it.'));
  assert.match(core.CLAUDE_BRIEFING_SYSTEM, /Search the web thoroughly before you write/);
});

test('unnameRelevance drops the sentence that names him and keeps the rest of the Why line', () => {
  const {unnameRelevance} = context.BriefingPromptCore;
  const b = {sections: {
    ph: [{headline: 'Meralco refunds', relevance: 'A regulator refused replacement cost for old assets. These are the same arguments that Bob runs against utility invoices. Consulting clients can cite it.'}],
    global: [{headline: 'Katter on fuel', relevance: 'Bob Katter wants a diesel rebate for regional hauliers.'}],
    insurance: [{headline: 'Only him', relevance: "This matters to Bob."}, {headline: 'Possessive', relevance: "Diesel feeds saved costs. It lifts Bob's heavy-vehicle numbers."}],
    ai: [{headline: 'Clean', relevance: 'Nothing to do here.'}]
  }};
  const out = unnameRelevance(b);
  assert.equal(out.dropped, 2);
  assert.equal(b.sections.ph[0].relevance, 'A regulator refused replacement cost for old assets. Consulting clients can cite it.');
  assert.equal(b.sections.global[0].relevance, 'Bob Katter wants a diesel rebate for regional hauliers.');
  assert.equal(b.sections.insurance[0].relevance, 'This matters to Bob.');
  assert.equal(b.sections.insurance[1].relevance, 'Diesel feeds saved costs.');
  assert.equal(b.sections.ai[0].relevance, 'Nothing to do here.');
  assert.equal(JSON.stringify(unnameRelevance(null)), '{"briefing":null,"dropped":0}');
});

test('dropAiRoundups removes ai stories and a pick that link a roundup or tracker, and keeps reports and maker pages', () => {
  const {aiRoundup, dropAiRoundups} = context.BriefingPromptCore;
  // The two ai stories of 7 Dec 2026.
  const releasebot = {headline: 'Claude Updates by Anthropic - December 2026', url: 'https://releasebot.io/updates/anthropic/claude'};
  const guide = {headline: 'Microsoft 365 Copilot Licensing Changes: December 2026 Guide', url: 'https://www.2tolead.com/insights/microsoft-365-copilot-licensing-changes-december-2026'};
  assert.equal(aiRoundup(releasebot), 'aggregator');
  assert.equal(aiRoundup(guide), 'roundup');
  assert.equal(aiRoundup({headline: 'Everything new in Gemini this week', url: 'https://example-blog.com/gemini'}), 'roundup');
  // News reports, a month inside a sentence or a slug, and the maker's own pages stay.
  assert.equal(aiRoundup({headline: 'Microsoft updates Copilot pricing from December 2026 for business plans', url: 'https://www.theverge.com/2026/12/1/copilot'}), '');
  assert.equal(aiRoundup({headline: 'Copilot price rise lands for business users', url: 'https://www.axios.com/2026/12/03/microsoft-copilot-price-december-2026'}), '');
  assert.equal(aiRoundup({headline: "What's new in Microsoft 365 Copilot - November 2026", url: 'https://techcommunity.microsoft.com/blog/whats-new'}), '');
  assert.equal(aiRoundup({headline: 'Anthropic ships Claude Haiku 5.5', url: 'https://www.itpro.com/ai/anthropic-haiku'}), '');
  assert.equal(aiRoundup(null), '');
  const b = {sections: {ai: [releasebot, {headline: 'Anthropic ships Claude Haiku 5.5', url: 'https://www.itpro.com/ai/anthropic-haiku'}, guide], insurance: [guide]},
    ai_pick: {headline: 'Copilot updates - December 2026', url: 'https://some-partner.com/copilot'}};
  const out = dropAiRoundups(b);
  assert.equal(JSON.stringify(out.dropped.map((d) => d.where + ':' + d.why)), '["ai:aggregator","ai:roundup","ai_pick:roundup"]');
  assert.equal(JSON.stringify(b.sections.ai.map((s) => s.headline)), '["Anthropic ships Claude Haiku 5.5"]');
  assert.equal(b.sections.insurance.length, 1, 'only the ai section and the pick are held to it');
  assert.equal(b.ai_pick, null);
  assert.equal(dropAiRoundups(null).dropped.length, 0);
  // The prompt says what counts as a report, for the section and the pick.
  const wed = buildBriefingPrompt({dateLabel: 'Wednesday, December 9, 2026'});
  assert.match(wed, /An independent report is a news outlet's article on that one release or change/);
  assert.match(wed, /and never a roundup or tracker page \(the ai section's rule\)/);
});
