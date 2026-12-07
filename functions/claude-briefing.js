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

// What the search let Claude quote, kept to judge a "passage behind the
// figure" line (GPT's suggestion, 7 Dec 2026) before building it: the docs
// promise up to 150 characters of quoted text on every search citation, but
// not whether a reply written as one JSON object carries citations at all.
// byUrl holds up to 3 quotes a page. filtered counts the output of the code
// the search runs to filter pages, the other place page text could come from;
// sample is the start of the first one, to see its shape.
function newPassages() {
  return {citations: 0, byUrl: {}, filtered: {blocks: 0, chars: 0, sample: ""}};
}

function collectPassages(blocks, found) {
  (blocks || []).forEach((b) => {
    if (!b || b.type === "thinking" || b.type === "redacted_thinking") return;
    if (b.type === "text") {
      (b.citations || []).forEach((c) => {
        const url = c && typeof c.url === "string" ? c.url : "";
        if (!/^https?:\/\//.test(url)) return;
        found.citations++;
        const quote = typeof c.cited_text === "string" ? c.cited_text.replace(/\s+/g, " ").trim() : "";
        if (!quote) return;
        const list = found.byUrl[url] || (found.byUrl[url] = []);
        if (list.length < 3 && !list.includes(quote)) list.push(quote);
      });
      return;
    }
    const out = b.content && typeof b.content.stdout === "string" ? b.content.stdout : "";
    if (!out || !/_tool_result$/.test(String(b.type)) || b.type === "web_search_tool_result") return;
    found.filtered.blocks++;
    found.filtered.chars += out.length;
    if (!found.filtered.sample) found.filtered.sample = out.slice(0, 600);
  });
  return found;
}

// The log for the stored briefing (context.citations): per story that kept a
// link, its section, headline, link and the quotes found for that page. Read
// after every story check, so it covers only stories Bob is shown.
function passageLog(sections, found, keyOf) {
  const byKey = {};
  Object.keys((found && found.byUrl) || {}).forEach((url) => {
    const key = keyOf(url);
    if (key) byKey[key] = (byKey[key] || []).concat(found.byUrl[url]).slice(0, 3);
  });
  const stories = [];
  Object.keys(sections || {}).forEach((section) => {
    (Array.isArray(sections[section]) ? sections[section] : []).forEach((s) => {
      if (!s || typeof s.url !== "string" || !s.url) return;
      // by: "feed" stories come from the news list, not the search, so no
      // citation is expected for them.
      stories.push({section, by: String(s.groundedBy || ""), headline: String(s.headline || "").slice(0, 120), url: s.url,
        quotes: byKey[keyOf(s.url)] || []});
    });
  });
  return {
    citations: found ? found.citations : 0,
    pagesQuoted: Object.keys(byKey).length,
    stories: stories.length,
    storiesQuoted: stories.filter((s) => s.quotes.length).length,
    filtered: found ? found.filtered : {blocks: 0, chars: 0, sample: ""},
    byStory: stories,
  };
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
  const passages = newPassages();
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
  const result = (briefing) => ({briefing, searched: Object.keys(seen), passages, stops, calls, searches: searched, nudged, located, serverFallback});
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
      collectPassages(msg.content, passages);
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

module.exports = {MAX_TURNS, collectSources, newPassages, collectPassages, passageLog, finalText, usageForLedger, searchesOf, makeClient, runClaudeBriefing};
