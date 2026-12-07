"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {collectSources, newPassages, collectPassages, passageLog, finalText, usageForLedger, runClaudeBriefing} = require("./claude-briefing");
const {parseBriefing} = require("./briefing-parse");
const {urlKey} = require("./briefing-evidence");

// A client that hands back the replies in order and keeps what it was sent.
function fakeClient(replies) {
  const sent = [];
  return {sent, beta: {messages: {stream(params, options) {
    sent.push({params: JSON.parse(JSON.stringify(params)), signal: options && options.signal});
    const next = replies.shift();
    return {finalMessage: () => (typeof next === "function" ? next(options) : next instanceof Error ? Promise.reject(next) : Promise.resolve(next))};
  }}}};
}
const usage = (extra) => Object.assign({input_tokens: 1000, output_tokens: 200, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, server_tool_use: {web_search_requests: 0}}, extra);
const run = (client, extra) => {
  const turns = [];
  return runClaudeBriefing(Object.assign({client, model: "claude-opus-5-5", system: "S", prompt: "P", parse: parseBriefing, searches: 40, deadlineMs: 5000,
    onTurn: async (model, u, n) => { turns.push({model, u, n}); }}, extra)).then((r) => Object.assign(r, {turns}));
};

test("collectSources keeps search results, citations and pages in tool output, not the model's own queries", () => {
  const seen = collectSources([
    {type: "thinking", thinking: "https://not-shown.example/a"},
    {type: "server_tool_use", input: {query: "https://query.example/q"}},
    {type: "web_search_tool_result", content: [{url: "https://a.example/1"}, {url: "ftp://x"}]},
    {type: "code_execution_tool_result", content: {stdout: "see https://b.example/2 and \"https://c.example/3\""}},
    {type: "text", text: "x", citations: [{url: "https://d.example/4"}]},
  ], {});
  assert.deepEqual(Object.keys(seen).sort(), ["https://a.example/1", "https://b.example/2", "https://c.example/3", "https://d.example/4"]);
});

test("collectPassages keeps each citation's quote by page, three at most, and measures the filtering code's output", () => {
  const cite = (url, q) => ({type: "web_search_result_location", url, title: "t", encrypted_index: "e", cited_text: q});
  const found = collectPassages([
    {type: "thinking", thinking: "x", citations: [cite("https://hidden.example/0", "not this")]},
    {type: "text", text: "{\"sections\":", citations: [cite("https://a.example/1", "Refunds of  P2 billion\nstart in December"),
      cite("https://a.example/1", "Refunds of P2 billion start in December"), cite("ftp://x", "no")]},
    {type: "text", text: "1}", citations: [cite("https://a.example/1", "two"), cite("https://a.example/1", "three"),
      cite("https://a.example/1", "four"), cite("https://b.example/2", ""), {url: "https://c.example/3"}]},
    {type: "web_search_tool_result", content: [{url: "https://a.example/1", encrypted_content: "zz"}]},
    {type: "bash_code_execution_tool_result", content: {stdout: "Page: https://a.example/1\nGDP grew 0.3%", stderr: "", return_code: 0}},
    {type: "code_execution_tool_result", content: {stdout: "more"}},
  ], newPassages());
  // Every http citation counts, quoted or not; whitespace is folded before de-duplicating.
  assert.equal(found.citations, 7);
  assert.deepEqual(found.byUrl, {"https://a.example/1": ["Refunds of P2 billion start in December", "two", "three"]});
  assert.deepEqual(found.filtered, {blocks: 2, chars: 43, sample: "Page: https://a.example/1\nGDP grew 0.3%"});
  assert.deepEqual(collectPassages(null, newPassages()), newPassages());
});

test("passageLog matches quotes to the stories kept, by the same url key the link check uses", () => {
  const found = newPassages();
  found.citations = 3;
  found.byUrl = {"https://www.a.example/story?utm_source=x": ["Refunds of P2 billion"], "https://b.example/gone": ["dropped story"]};
  const log = passageLog({
    ph: [{headline: "Meralco refunds", url: "https://a.example/story", groundedBy: "search"}, {headline: "No link", url: ""}],
    insurance: [{headline: "ATA welcomes freeze", url: "https://atatruck.example/n", groundedBy: "feed"}],
    note: "not a list",
  }, found, urlKey);
  assert.equal(log.citations, 3);
  assert.equal(log.pagesQuoted, 2);
  assert.equal(log.stories, 2);
  assert.equal(log.storiesQuoted, 1);
  assert.deepEqual(log.byStory, [
    {section: "ph", by: "search", headline: "Meralco refunds", url: "https://a.example/story", quotes: ["Refunds of P2 billion"]},
    {section: "insurance", by: "feed", headline: "ATA welcomes freeze", url: "https://atatruck.example/n", quotes: []},
  ]);
  assert.deepEqual(passageLog(null, null, urlKey), {citations: 0, pagesQuoted: 0, stories: 0, storiesQuoted: 0,
    filtered: {blocks: 0, chars: 0, sample: ""}, byStory: []});
});

test("finalText reads only the text after the last tool block", () => {
  assert.equal(finalText([{type: "text", text: "Let me search."}, {type: "web_search_tool_result", content: []},
    {type: "thinking", thinking: "t"}, {type: "text", text: "{\"a\":"}, {type: "text", text: "1}"}]), "{\"a\":1}");
  assert.equal(finalText([]), "");
});

test("usageForLedger counts cache reads and writes inside the input", () => {
  assert.deepEqual(usageForLedger({input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 100, cache_creation_input_tokens: 20}),
    {inputTokens: 130, outputTokens: 5, cachedTokens: 100, cacheWriteTokens: 20});
  assert.deepEqual(usageForLedger(null), {inputTokens: 0, outputTokens: 0, cachedTokens: 0, cacheWriteTokens: 0});
});

test("a paused search loop is resumed, every turn reaches the ledger, and the JSON comes back with the pages searched", async () => {
  const client = fakeClient([
    {model: "claude-opus-5-5", stop_reason: "pause_turn", usage: usage({server_tool_use: {web_search_requests: 12}}),
      content: [{type: "web_search_tool_result", content: [{url: "https://a.example/1"}]}]},
    {model: "claude-opus-5-5", stop_reason: "end_turn", usage: usage({cache_read_input_tokens: 900, server_tool_use: {web_search_requests: 3}}),
      content: [{type: "web_search_tool_result", content: [{url: "https://b.example/2"}]},
        {type: "text", text: "{\"sections\":{\"ai\":[]}}", citations: [{url: "https://b.example/2", cited_text: "quoted"}]}]},
  ]);
  const r = await run(client);
  assert.deepEqual(r.briefing, {sections: {ai: []}});
  assert.deepEqual(r.searched, ["https://a.example/1", "https://b.example/2"]);
  assert.equal(r.passages.citations, 1);
  assert.deepEqual(r.passages.byUrl, {"https://b.example/2": ["quoted"]});
  assert.equal(r.calls, 2);
  assert.equal(r.searches, 15);
  assert.deepEqual(r.stops, ["pause_turn", "end_turn"]);
  assert.deepEqual(r.turns.map((t) => [t.model, t.u.inputTokens, t.u.cachedTokens, t.n]), [["claude-opus-5-5", 1000, 0, 12], ["claude-opus-5-5", 1900, 900, 3]]);
  // The second request carries the paused turn, and the request is the trial's.
  const first = client.sent[0].params, second = client.sent[1].params;
  assert.equal(second.messages.length, 2);
  assert.equal(second.messages[1].role, "assistant");
  assert.equal(first.model, "claude-opus-5-5");
  assert.equal(first.system, "S");
  assert.equal(first.tools[0].type, "web_search_20260209");
  assert.equal(first.tools[0].max_uses, 40);
  assert.equal(first.tools[0].user_location.country, "PH");
  assert.deepEqual(first.output_config, {effort: "medium"});
  assert.ok(client.sent[0].signal, "the request can be stopped at the deadline");
});

test("a reply with no JSON is asked for it once; a second miss gives no briefing", async () => {
  const prose = {stop_reason: "end_turn", usage: usage(), content: [{type: "text", text: "Here is your briefing."}]};
  const ok = await run(fakeClient([prose, {stop_reason: "end_turn", usage: usage(), content: [{type: "text", text: "{\"x\":1}"}]}]));
  assert.deepEqual(ok.briefing, {x: 1});
  assert.equal(ok.nudged, true);
  const client = fakeClient([prose, prose, prose]);
  const miss = await run(client);
  assert.equal(miss.briefing, null);
  assert.equal(client.sent.length, 2);
  assert.match(client.sent[1].params.messages[2].content, /Return only the briefing JSON object now/);
});

test("a refusal stops at once; a cut-off reply is not asked again", async () => {
  const refused = await run(fakeClient([{stop_reason: "refusal", usage: usage(), content: []}]));
  assert.equal(refused.briefing, null);
  assert.equal(refused.calls, 1);
  const cut = await run(fakeClient([{stop_reason: "max_tokens", usage: usage(), content: [{type: "text", text: "{\"a\":"}]}]));
  assert.equal(cut.briefing, null);
  assert.equal(cut.nudged, false);
});

test("a location the search will not take is dropped and the request sent again; other errors are thrown", async () => {
  const client = fakeClient([Object.assign(new Error("user_location.country is not supported"), {status: 400}),
    {stop_reason: "end_turn", usage: usage(), content: [{type: "text", text: "{\"y\":2}"}]}]);
  const r = await run(client);
  assert.deepEqual(r.briefing, {y: 2});
  assert.equal(r.located, false);
  assert.equal(client.sent[1].params.tools[0].user_location, undefined);
  await assert.rejects(run(fakeClient([Object.assign(new Error("overloaded"), {status: 529})])), /overloaded/);
});

test("the deadline stops a request that runs too long", async () => {
  const hang = (options) => new Promise((resolve, reject) => options.signal.addEventListener("abort", () => reject(new Error("Request was aborted."))));
  await assert.rejects(run(fakeClient([hang]), {deadlineMs: 20}), /aborted/);
});

test("a server-side fallback reply is recorded as one", async () => {
  const r = await run(fakeClient([{stop_reason: "end_turn", usage: usage({iterations: [{type: "fallback_message"}]}), content: [{type: "text", text: "{\"z\":3}"}]}]));
  assert.equal(r.serverFallback, true);
});
