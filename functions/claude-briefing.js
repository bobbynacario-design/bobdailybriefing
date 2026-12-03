"use strict";

// The daily briefing on Claude. Bob picked Opus 5.5 blind over gpt-5.5 on 3
// and 4 Dec 2026, on the Claude-fitted prompt (buildBriefingPrompt with
// searchPlan). This is the loop that trial ran (scripts/claude-briefing-trial.mjs
// runClaude): one streamed request with web search, resumed when the server
// pauses a long search loop, asked once more for the JSON when the reply has
// none. `client` is injected so the loop is tested without the network.
const Anthropic = require("@anthropic-ai/sdk");

const MAX_TURNS = 8;

// Every URL the searching exposed: search results, citations on text, and URLs
// in the output of the code dynamic filtering runs (the same rule as
// radar/catalysts.js collectSources). The story-link check (verifyGrounding)
// and the wildcard and AI pick checks hold links to this list.
function collectSources(blocks, seen) {
  (blocks || []).forEach((b) => {
    if (!b || b.type === "thinking" || b.type === "redacted_thinking") return;
    if (b.type === "text") {
      (b.citations || []).forEach((c) => { if (c && /^https?:\/\//.test(c.url || "")) seen[c.url] = true; });
      return;
    }
    if (b.type === "web_search_tool_result" && Array.isArray(b.content)) {
      b.content.forEach((r) => { if (r && /^https?:\/\//.test(r.url || "")) seen[r.url] = true; });
      return;
    }
    // The model's own search requests name no page it was shown.
    if (b.type === "server_tool_use" || b.type === "tool_use") return;
    const raw = JSON.stringify(b);
    const re = /https?:\/\/[^\s"'\\<>)\]]+/g;
    let m;
    while ((m = re.exec(raw))) seen[m[0]] = true;
  });
  return seen;
}

// The reply's text after its last tool block, so a sentence written before
// searching is not read as part of the JSON.
function finalText(blocks) {
  const list = blocks || [];
  let last = -1;
  list.forEach((b, i) => { if (b && b.type !== "text" && b.type !== "thinking" && b.type !== "redacted_thinking") last = i; });
  return list.slice(last + 1).filter((b) => b && b.type === "text").map((b) => b.text || "").join("");
}

// The cost ledger's shape (llm-usage.js): cache reads and cache writes are
// parts of the input, as in haiku.js usageOf.
function usageForLedger(u) {
  const usage = u || {};
  const cachedTokens = usage.cache_read_input_tokens || 0;
  const cacheWriteTokens = usage.cache_creation_input_tokens || 0;
  return {inputTokens: (usage.input_tokens || 0) + cachedTokens + cacheWriteTokens,
    outputTokens: usage.output_tokens || 0, cachedTokens, cacheWriteTokens};
}

function searchesOf(u) {
  return (u && u.server_tool_use && u.server_tool_use.web_search_requests) || 0;
}

function makeClient(apiKey) {
  // One retry: a second failure goes to the gpt-5.5 fallback, not a third try.
  return new Anthropic.Anthropic({apiKey, timeout: 10 * 60 * 1000, maxRetries: 1});
}

// One briefing. `onTurn(model, usage, searches)` runs after each billed reply,
// so a turn is in the ledger even if a later one fails. Stops at `deadlineMs`
// (the caller still needs time for the fallback) and throws; returns
// briefing null when the replies held no readable JSON.
async function runClaudeBriefing({client, model, system, prompt, parse, searches, deadlineMs, onTurn}) {
  const messages = [{role: "user", content: prompt}];
  const seen = {};
  const stops = [];
  let calls = 0;
  let searched = 0;
  let nudged = false;
  let located = true;
  let serverFallback = false;
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), deadlineMs);
  const request = () => client.beta.messages.stream({
    model, max_tokens: 64000,
    // A declined request is re-run on another Claude model server-side
    // rather than failing; recorded as serverFallback.
    betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
    output_config: {effort: "medium"},
    cache_control: {type: "ephemeral"},
    system,
    tools: [Object.assign({type: "web_search_20260209", name: "web_search", max_uses: searches},
      located ? {user_location: {type: "approximate", country: "PH", timezone: "Asia/Manila"}} : {})],
    messages,
  }, {signal: abort.signal}).finalMessage();
  const result = (briefing) => ({briefing, searched: Object.keys(seen), stops, calls, searches: searched, nudged, located, serverFallback});
  try {
    for (let turn = 0; turn < MAX_TURNS; turn++) {
      let msg;
      try {
        msg = await request();
      } catch (e) {
        // The search provider may not take the Philippines as a location: try
        // with it, as the gpt-5.5 request does, then without.
        if (!(located && e && e.status === 400 && /location|country|timezone/i.test(String(e.message)))) throw e;
        located = false;
        msg = await request();
      }
      const u = msg.usage || {};
      calls++;
      searched += searchesOf(u);
      stops.push(msg.stop_reason);
      if ((u.iterations || []).some((it) => it && it.type === "fallback_message")) serverFallback = true;
      if (onTurn) await onTurn(model, usageForLedger(u), searchesOf(u));
      collectSources(msg.content, seen);
      if (msg.stop_reason === "refusal") break;
      if (msg.stop_reason === "pause_turn") {
        messages.push({role: "assistant", content: msg.content});
        continue;
      }
      let briefing = null;
      try { briefing = parse(finalText(msg.content)); } catch (e) { briefing = null; }
      if (briefing) return result(briefing);
      if (nudged || msg.stop_reason === "max_tokens") break;
      nudged = true;
      messages.push({role: "assistant", content: msg.content});
      messages.push({role: "user", content: "Return only the briefing JSON object now: no prose before or after, no markdown fences."});
    }
    return result(null);
  } finally {
    clearTimeout(timer);
  }
}

module.exports = {MAX_TURNS, collectSources, finalText, usageForLedger, searchesOf, makeClient, runClaudeBriefing};
