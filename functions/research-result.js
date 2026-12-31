"use strict";

const {reportMetadata} = require("./intelligence-search-core");

function extractResponseText(responseJson) {
  if (typeof responseJson.output_text === "string" && responseJson.output_text.trim()) {
    return responseJson.output_text.trim();
  }
  const chunks = [];
  (responseJson.output || []).forEach((item) => {
    (item.content || []).forEach((content) => {
      if ((content.type === "output_text" || content.type === "text") && content.text) {
        chunks.push(content.text);
      }
    });
  });
  return chunks.join("").trim();
}

// Offsets refer to the provider's original Markdown, before marker cleanup.
// Retain source links even when the flattened response has different spacing.
function reportCitations(response, md) {
  const citations = [], seen = new Set();
  let from = 0;
  for (const item of Array.isArray(response.output) ? response.output : []) {
    for (const chunk of Array.isArray(item?.content) ? item.content : []) {
      if (typeof chunk?.text !== "string") continue;
      const offset = md.indexOf(chunk.text, from);
      if (offset >= 0) from = offset + chunk.text.length;
      for (const a of Array.isArray(chunk.annotations) ? chunk.annotations : []) {
        if (a?.type !== "url_citation" || typeof a.url !== "string" || a.url.length > 600) continue;
        let url;
        try { url = new URL(a.url); } catch { continue; }
        if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.href.length > 600) continue;
        const citation = {url: url.href, title: String(a.title || url.hostname).slice(0,160)};
        if (Number.isInteger(a.start_index) && Number.isInteger(a.end_index) &&
            a.start_index >= 0 && a.end_index > a.start_index && a.end_index <= chunk.text.length) {
          if (offset >= 0) {
            citation.start = offset + a.start_index;
            citation.end = offset + a.end_index;
          }
          citation.context = chunk.text.slice(Math.max(0,a.start_index-120),a.start_index)
              .split("\n").pop().replace(/[*_]/g,"").trim();
        }
        const key = JSON.stringify([citation.url, citation.start, citation.context]);
        if (!seen.has(key)) citations.push(citation);
        seen.add(key);
        if (citations.length === 80) return citations;
      }
    }
  }
  return citations;
}

function researchResult(responseJson, now) {
  const json = responseJson || {};
  const status = json.status;
  const completedAt = now == null ? Date.now() : now;
  if (status === "completed") {
    const md = extractResponseText(json);
    if (md) {
      const update = {md, status: "ready", completedAt, ...reportMetadata(md)};
      const citations = reportCitations(json,md);
      if (citations.length && Buffer.byteLength(JSON.stringify({md,citations})) < 950000) update.citations = citations;
      return {terminal:true,update};
    }
    return {
      terminal: true,
      update: {status: "error", error: "Completed with empty output.", completedAt},
    };
  }
  if (["failed", "cancelled", "incomplete", "expired"].includes(status)) {
    const message = (json.error && json.error.message) || ("Job " + status + ".");
    return {terminal: true, update: {status: "error", error: message, completedAt}};
  }
  return {terminal: false, update: null};
}

module.exports = {extractResponseText, researchResult};
