"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {collectSources, finalText, usageForLedger, runClaudeBriefing} = require("./claude-briefing");
const {parseBriefing} = require("./briefing-parse");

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
      content: [{type: "web_search_tool_result", content: [{url: "https://b.example/2"}]}, {type: "text", text: "{\"sections\":{\"ai\":[]}}"}]},
  ]);
  const r = await run(client);
  assert.deepEqual(r.briefing, {sections: {ai: []}});
  assert.deepEqual(r.searched, ["https://a.example/1", "https://b.example/2"]);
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
