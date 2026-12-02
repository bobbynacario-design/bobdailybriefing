// Offline tests for the Claude briefing trial. No network, no key: the Claude
// client is a fake that replays scripted replies.
//   node --test scripts/claude-briefing-trial.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {ARMS, collectSources, finalText, costUsd, runClaude, scoreRun, pinnedModules, currentMakers, claudePrompt, CLAUDE_SYSTEM, renderBlind} from './claude-briefing-trial.mjs';

function fakeClient(script) {
  const sent = [];
  return {sent, beta: {messages: {stream(params) {
    sent.push(JSON.parse(JSON.stringify(params)));
    const next = script.shift();
    return {finalMessage: async () => { if (next instanceof Error) throw next; return next; }};
  }}}};
}
const msg = (content, stop, usage, extra) => Object.assign({content, stop_reason: stop, model: 'claude-opus-5-5', usage: usage || {}}, extra);
const search = (urls) => ({type: 'web_search_tool_result', tool_use_id: 's1', content: urls.map((url) => ({type: 'web_search_result', url, title: 't'}))});
const call = {type: 'server_tool_use', id: 's1', name: 'web_search', input: {query: 'q'}};
const parse = (t) => { const s = t.indexOf('{'), e = t.lastIndexOf('}'); if (s < 0 || e < s) throw new Error('no JSON'); return JSON.parse(t.slice(s, e + 1)); };

test('collectSources and finalText: every searched or cited page; only the text after the last tool block', () => {
  const blocks = [{type: 'text', text: 'Let me search {not json}'}, call, search(['https://a.com/1', 'https://b.com/2']),
    {type: 'text', text: '{"sections":', citations: [{url: 'https://c.com/3'}]}, {type: 'text', text: '{}}'}];
  assert.deepEqual(Object.keys(collectSources(blocks, {})).sort(), ['https://a.com/1', 'https://b.com/2', 'https://c.com/3']);
  assert.equal(finalText(blocks), '{"sections":{}}');
});

test('runClaude resumes a paused search, sums usage over turns, and sends the trial request', async () => {
  const client = fakeClient([
    msg([call, search(['https://a.com/1'])], 'pause_turn', {input_tokens: 100, output_tokens: 10, cache_creation_input_tokens: 50, server_tool_use: {web_search_requests: 6}}),
    msg([call, search(['https://b.com/2']), {type: 'text', text: '{"sections":{"ai":[]}}'}], 'end_turn', {input_tokens: 20, output_tokens: 300, cache_read_input_tokens: 150, server_tool_use: {web_search_requests: 3}})
  ]);
  const out = await runClaude(client, 'claude-opus-5-5', 'PROMPT', parse);
  assert.deepEqual(out.briefing, {sections: {ai: []}});
  assert.deepEqual(out.stops, ['pause_turn', 'end_turn']);
  assert.deepEqual(out.usage, {input: 120, output: 310, cacheRead: 150, cacheWrite: 50, searches: 9, calls: 2});
  assert.deepEqual(out.searched.sort(), ['https://a.com/1', 'https://b.com/2']);
  assert.equal(out.fallback, false);
  const req = client.sent[0];
  assert.equal(req.model, 'claude-opus-5-5');
  assert.equal(req.tools[0].type, 'web_search_20260209');
  assert.deepEqual(req.tools[0].user_location, {type: 'approximate', country: 'PH', timezone: 'Asia/Manila'});
  assert.equal(req.fallbacks, 'default');
  assert.equal(req.messages[0].content, 'PROMPT');
  // The paused turn is sent back as it was, so the search carries on.
  assert.equal(client.sent[1].messages[1].role, 'assistant');
});

test('runClaude asks once more for JSON, stops on a refusal, flags a fallback reply, retries without a location', async () => {
  const nudge = fakeClient([msg([{type: 'text', text: 'Here is a summary.'}], 'end_turn'), msg([{type: 'text', text: '{"sections":{}}'}], 'end_turn')]);
  const n = await runClaude(nudge, 'claude-sonnet-5-5', 'P', parse);
  assert.ok(n.briefing && n.nudged);
  assert.match(nudge.sent[1].messages[2].content, /Return only the briefing JSON/);

  const twice = fakeClient([msg([{type: 'text', text: 'no'}], 'end_turn'), msg([{type: 'text', text: 'still no'}], 'end_turn')]);
  assert.equal((await runClaude(twice, 'claude-sonnet-5-5', 'P', parse)).briefing, null);

  const refused = fakeClient([msg([], 'refusal'), msg([{type: 'text', text: '{}'}], 'end_turn')]);
  const r = await runClaude(refused, 'claude-opus-5-5', 'P', parse);
  assert.equal(r.briefing, null);
  assert.equal(refused.sent.length, 1);

  const fell = fakeClient([msg([{type: 'text', text: '{"sections":{}}'}], 'end_turn', {iterations: [{type: 'message'}, {type: 'fallback_message'}]})]);
  assert.equal((await runClaude(fell, 'claude-opus-5-5', 'P', parse)).fallback, true);

  const bad = Object.assign(new Error('tools.0.user_location.country: PH is not a country the search provider supports'), {status: 400});
  const noLoc = fakeClient([bad, msg([{type: 'text', text: '{"sections":{}}'}], 'end_turn')]);
  const l = await runClaude(noLoc, 'claude-opus-5-5', 'P', parse);
  assert.ok(l.briefing);
  assert.equal(l.located, false);
  assert.equal(noLoc.sent[1].tools[0].user_location, undefined);

  const other = fakeClient([Object.assign(new Error('overloaded'), {status: 529})]);
  await assert.rejects(runClaude(other, 'claude-opus-5-5', 'P', parse), /overloaded/);
});

test('costUsd: tokens at each arm\'s rates, plus a cent a search', () => {
  const u = {input: 1e6, output: 1e5, cacheRead: 1e6, cacheWrite: 1e5, searches: 20};
  assert.equal(costUsd(ARMS.opus.rates, u).toFixed(2), (4 + 2 + 0.2 + 0.5 + 0.2).toFixed(2));
  assert.equal(costUsd(ARMS.sonnet.rates, u).toFixed(2), (2 + 1 + 0.1 + 0.25 + 0.2).toFixed(2));
  assert.equal(costUsd(ARMS.gpt.rates, {input: 72000, output: 7000}).toFixed(2), '0.57');
});

test('scoreRun puts a reply through the server\'s checks: an unsearched link goes, the Wednesday pick needs a searched page', () => {
  const M = pinnedModules('working'), makersOf = currentMakers();
  const briefing = {
    sections: {
      ai: [
        {headline: 'Anthropic adds Claude for Excel', body: 'It reads workbooks.', url: 'https://www.anthropic.com/news/excel?utm=x', relevance_level: 'high'},
        {headline: 'OpenAI updates ChatGPT projects', body: 'Projects get memory.', url: 'https://made-up.example/openai', relevance_level: 'medium'}
      ],
      interruptions: [{headline: 'Port of Brisbane closes a berth', body: 'Queensland trade slows.', url: 'https://news.example/port', relevance_level: 'medium'}]
    },
    ai_pick: {step: 'rfi', headline: 'Draft RFIs with Gemini', what: 'w', use: 'u', care: 'c', url: 'https://made-up.example/gemini'}
  };
  const searched = ['https://anthropic.com/news/excel', 'https://news.example/port'];
  const {briefing: b, metrics} = scoreRun(M, makersOf, briefing, searched, {evidence: null, context: {recent: null}, dateLabel: 'Wednesday, December 2, 2026'});
  assert.equal(metrics.stories, 3);
  assert.equal(metrics.links.verified, 2);
  assert.equal(metrics.links.removed, 1);
  assert.ok(!b.sections.ai[1].url);
  assert.equal(metrics.aiPick, 'dropped');
  assert.equal(b.ai_pick, null);
  assert.equal(metrics.au, 1);
  assert.equal(metrics.high, 1);
  assert.deepEqual(metrics.aiMakers, {anthropic: 1, openai: 1});
  const thursday = scoreRun(M, makersOf, JSON.parse(JSON.stringify(briefing)), searched, {evidence: null, context: {recent: null}, dateLabel: 'Thursday, December 3, 2026'});
  assert.equal(thursday.metrics.aiPick, 'not asked');
});

test('the trial\'s maker rule gives the same answers as the prompt core\'s, where the core has one', async () => {
  const {readFileSync} = await import('node:fs');
  const vm = (await import('node:vm')).default;
  const context = vm.createContext({});
  vm.runInContext(readFileSync(new URL('../lib/briefing-prompt-core.js', import.meta.url), 'utf8'), context);
  const core = context.BriefingPromptCore.aiMakersOf, mine = currentMakers();
  const stories = [
    {headline: 'Microsoft debuts six AI models', body: 'Rivals OpenAI and Google.'},
    {headline: 'New help article', url: 'https://help.openai.com/en/articles/1'},
    {headline: 'Claude and Gemini add Excel', url: 'https://www.itpro.com/x'},
    {headline: 'A model for claims', body: 'Built on Llama by Meta.'},
    {headline: 'Grok on X', url: 'https://x.ai/news'},
    {headline: 'Nothing here', body: 'No maker.'},
    null
  ];
  assert.deepEqual(stories.map(mine), [['microsoft'], ['openai'], ['anthropic', 'google'], ['meta'], ['xai'], [], []]);
  if (typeof core === 'function') assert.deepEqual(stories.map(mine), stories.map((s) => Array.from(core(s))));
});

test('claudePrompt: the two rewordings, the work plan last, and a loud failure when the JSON rule has moved', () => {
  const server = 'Rules:\n- Output only valid JSON. No markdown fences. No prose before or after.\n' +
    'GROUNDING:\n- Build the insurance section ONLY from that list. Do not web-search for it and do not add stories from your own knowledge.\nVERIFIED STORIES\n1. A story';
  const wed = claudePrompt(server, 40, 'Wednesday, December 2, 2026');
  assert.equal(wed.edits, 2);
  assert.doesNotMatch(wed.prompt, /Do not web-search/);
  assert.match(wed.prompt, /This is about the insurance section alone; every other section is built from your searches today/);
  assert.match(wed.prompt, /Your final message is only the JSON object/);
  assert.ok(wed.prompt.lastIndexOf('HOW TO WORK TODAY') > wed.prompt.indexOf('VERIFIED STORIES'));
  assert.match(wed.prompt, /up to 40 searches/);
  assert.match(wed.prompt, /the AI pick, with searches of its own/);
  assert.doesNotMatch(claudePrompt(server, 40, 'Thursday, December 3, 2026').prompt, /AI pick/);
  // No fetched list (grounding block absent): the insurance edit is skipped, the JSON one is not.
  assert.equal(claudePrompt('- Output only valid JSON. No markdown fences. No prose before or after.', 40, '').edits, 1);
  assert.throws(() => claudePrompt('Rules: return JSON.', 40, ''), /Claude prompt edit not applied/);
  // And on the prompt the server runs today.
  const M = pinnedModules('5c847f4');
  assert.equal(claudePrompt(M.P.buildBriefingPrompt({dateLabel: 'Thursday, December 3, 2026'}), 40, 'Thursday, December 3, 2026').edits, 1);
});

test('runClaude sends the tuned system line and search cap when asked', async () => {
  const client = fakeClient([msg([{type: 'text', text: '{"sections":{}}'}], 'end_turn')]);
  const out = await runClaude(client, 'claude-sonnet-5-5', 'P', parse, {system: CLAUDE_SYSTEM, searches: 40});
  assert.equal(client.sent[0].system, CLAUDE_SYSTEM);
  assert.equal(client.sent[0].tools[0].max_uses, 40);
  assert.equal(out.text, '{"sections":{}}');
  assert.equal(ARMS.opusTuned.searches, 40);
  assert.equal(ARMS.opus.searches, 20);
});

test('renderBlind: one layout for both, sections in a fixed order, nothing that names the model', () => {
  const b = {
    sections: {ev: [{headline: 'EV story', source: 'S1', relevance: 'Why ev.', relevance_level: 'med'}],
      insurance: [{headline: 'Insurance story', source: 'S2', relevance: 'Why ins.', relevance_level: 'high', url: 'https://x.com/a'}]},
    watch: 'Watch this.', aha: null, wildcard: {headline: 'Odd study', bridge: 'Worth asking whether.'}, model: 'gpt-5.5', grounding: {mode: 'grounded'}
  };
  const out = renderBlind('A', b);
  assert.match(out, /^### Briefing A/);
  assert.ok(out.indexOf('[insurance] (high) Insurance story') < out.indexOf('[ev] EV story'));
  assert.match(out, /Why: Why ins\./);
  assert.match(out, /\*\*Aha:\*\* none/);
  assert.match(out, /\*\*Wildcard:\*\* Odd study\. Worth asking whether\./);
  assert.doesNotMatch(out, /gpt|claude|opus|sonnet|grounded|https?:/i);
  assert.equal(renderBlind('B', {}).split('\n').filter((l) => /^\*\*\[/.test(l)).length, 0);
});
