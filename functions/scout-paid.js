"use strict";
// Paid work on the Scout tab: contract and part-time remote work in claims,
// audit and accounting that is open to someone in the Philippines.
//
// Read daily from Himalayas' public jobs API (himalayas.app/api: free, no key).
// Its terms: keep each applicationLink unchanged, name Himalayas as the source,
// and drop a job once it closes. No AI and no search, so it costs nothing.
//
// The filters only sort what an ad says about itself. An ad listed as worldwide
// can still ask for someone in the US, or admit there is no project yet: those
// are set aside with the reason, never dropped without a word.
const API = "https://himalayas.app/jobs/api";
const UA = "Mozilla/5.0 (compatible; job-feed-reader/1.0)";
const SOURCE = {label: "Himalayas", url: "https://himalayas.app"};
const QUERIES = ["insurance claims", "insurance expert", "claims adjuster", "claims investigation", "loss adjuster", "property damage",
  "fraud investigation", "forensic accounting", "business interruption", "internal audit", "audit", "accounting expert", "CPA"];
const MAX = 40;
const MIN_HOURLY = 20; // US$; below this it is entry-level support work

const CLAIMS = /\b(?:claims?|insurance|adjust(?:er|or)|loss|forensic|fraud|property damage|business interruption)\b/i;
const AUDIT = /\b(?:audit\w*|controls|accounting|accountants?|CPA|financial reporting)\b/i;
const NOT_HIS = new RegExp("\\b(?:" + ["medical", "health\\w*", "dental", "bill(?:er|ing)", "paralegal", "actuar\\w*", "VA claims", "disability", "social security", "customer service",
  "bookkeep\\w*", "quickbooks", "xero", "payroll", "SOC", "software", "engineer", "developer", "sales", "assistant", "prevention", "bot", "integrity",
  "arabic", "korean", "japanese", "chinese", "mandarin", "french", "german", "spanish", "portuguese", "italian", "dutch", "hindi"].join("|") + ")\\b", "i");

// Work that is really checking or training an AI model, as most of these are.
const AI_WORK = /\bAI[- ](?:generated|written|drafted|models?|systems?|training|trainer|labs?|research labs?|agents?|tools?)\b/i;

const plain = (html) => String(html || "").replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;/g, " ").replace(/&amp;/g, "&").replace(/&#39;|&rsquo;/g, "'")
  .replace(/&ndash;|&mdash;/g, "-").replace(/&[a-z#0-9]+;/gi, " ").replace(/\s+/g, " ").trim();
const day = (seconds) => Number(seconds) > 0 ? new Date(Number(seconds) * 1000).toISOString().slice(0, 10) : "";
const num = (n) => Number(n).toLocaleString("en-US", {maximumFractionDigits: 2});

function group(title) {
  if (NOT_HIS.test(title)) return "";
  return CLAIMS.test(title) ? "claims" : AUDIT.test(title) ? "audit" : "";
}
function openToPh(job) {
  const places = (job.locationRestrictions || []).map((p) => p && p.name || p);
  return !places.length || places.includes("Philippines");
}
// The pay the listing states, and its hourly top when it is hourly.
function pay(job, text) {
  const lo = Number(job.minSalary) || 0, hi = Number(job.maxSalary) || lo, per = {hourly: "an hour", monthly: "a month", annual: "a year", weekly: "a week", daily: "a day"}[job.salaryPeriod];
  const sign = job.currency === "USD" ? "US$" : (job.currency || "") + " ";
  if (hi && per) return {label: sign + (lo && lo !== hi ? num(lo) + "–" : "") + num(hi) + " " + per, hourly: job.salaryPeriod === "hourly" && job.currency === "USD" ? hi : 0, period: job.salaryPeriod};
  const task = /\$\s?(\d[\d,]*(?:\.\d+)?)\s*(?:per|\/|a)\s*task/i.exec(text);
  return {label: task ? "US$" + task[1] + " a task" : "", hourly: 0, period: ""};
}
function hours(text) {
  const m = /(\d{1,2})(\+)?(?:\s*(?:[-–—]|to)\s*(\d{1,2}))?\s*(?:hours?|hrs)\s*(?:per|a|\/|each)\s*(?:week|wk)/i.exec(text);
  return m ? {min: Number(m[1]), label: m[1] + (m[3] ? "–" + m[3] : m[2] || "") + " hours a week"} : null;
}
// Why an ad that looks right may not be, in its own words. "" when nothing rules it out.
function setAside(text, p, h) {
  // "US-based clients" describes the client; "US-based" on its own describes him.
  if (/\bU\.?S\.?A?[- ]based\b(?!\s+(?:clients?|compan|customers?|firms?|teams?|businesses|startups?|organi|insur))/i.test(text) ||
    /\b(?:located|resid(?:e|ing)|live|living|based)\s+in\s+the\s+(?:U\.?S\.?A?|United States)\b/i.test(text) || /\bauthori[sz]ed to work in the (?:U\.?S|United States)/i.test(text)) return "us";
  if (/\bno immediate project|\btalent pool\b/i.test(text)) return "pool";
  if (p.period === "monthly" || p.period === "annual" || (h && h.min >= 30)) return "full-time";
  return "";
}
// One listing as Scout keeps it, or null when it is not his kind of work.
function parse(job, today) {
  // The pay has its own place, so "| Upto $120/hr" and "- Fully Remote" leave the title.
  const title = plain(job && job.title).replace(/^[^\p{L}\p{N}(]+/u, "").replace(/\s*\|\s*up ?to\b.*$/i, "").replace(/\s*[-–—]\s*fully remote$/i, "").slice(0, 160), kind = title && group(title);
  let link; try { link = new URL(job.applicationLink); } catch (e) { return null; }
  if (!kind || link.protocol !== "https:" || !/(^|\.)himalayas\.app$/.test(link.hostname) || !openToPh(job)) return null;
  if (!/^(?:Contractor|Part Time|Temporary)$/i.test(job.employmentType || "")) return null;
  const closes = day(job.expiryDate); if (closes && closes < today) return null;
  const text = plain(job.description), p = pay(job, text), h = hours(text);
  if (p.hourly && p.hourly < MIN_HOURLY) return null;
  const path = /\/companies\/([\w-]+)\/jobs\/([\w-]+)/.exec(link.pathname); if (!path) return null;
  const notes = [];
  if (/\b(?:US|U\.S\.) CPA\b/i.test(text)) notes.push("mentions a US CPA");
  else if (/\bCPA\b[^.]{0,40}\bequivalent\b/.test(text)) notes.push("CPA or equivalent");
  else if (/\bCPA\b/.test(text)) notes.push("mentions a CPA");
  if (/\b(?:US|U\.S\.) GAAP\b/i.test(text)) notes.push("US GAAP");
  const years = /(\d{1,2})\+\s*years?/i.exec(text); if (years) notes.push(years[1] + "+ years’ experience");
  const months = /(\d{1,2})[- ]month contract\b/i.exec(text); if (months) notes.push(months[1] + "-month contract");
  if (/\bAI interview\b/i.test(text)) notes.push("AI interview to apply");
  return {id: path[1] + "/" + path[2], title, company: plain(job.companyName).slice(0, 80), group: kind, url: job.applicationLink, pay: p.label, hourly: p.hourly,
    hours: h ? h.label : "", posted: day(job.pubDate), closes, ai: AI_WORK.test(text), notes, aside: setAside(text, p, h)};
}
// The same role is often listed more than once: "… - AI Trainer", "… | Upto $90/hr".
function sameRole(v) {
  return v.company.toLowerCase() + "|" + v.title.toLowerCase().replace(/\s*[-–—|(]\s*(?:ai trainer|fully remote|remote|global|up ?to\b.*|cpa \w+)\)?/g, "").replace(/[^a-z0-9]+/g, " ").trim() + "|" + v.pay;
}
// Ads that state their pay first, claims before accounting, then the better paid.
function order(a, b) { return (a.pay ? 0 : 1) - (b.pay ? 0 : 1) || (a.group === "claims" ? 0 : 1) - (b.group === "claims" ? 0 : 1) || b.hourly - a.hourly || (b.posted < a.posted ? -1 : b.posted > a.posted ? 1 : 0); }
function shortlist(rows) {
  const seen = new Map();
  rows.slice().sort((a, b) => b.posted < a.posted ? -1 : b.posted > a.posted ? 1 : 0).forEach((v) => { const k = sameRole(v); if (!seen.has(k)) seen.set(k, v); });
  return Array.from(seen.values()).sort(order).slice(0, MAX);
}

async function read(url, fetchImpl, ms) {
  return fetchImpl(url, {signal: AbortSignal.timeout(ms), headers: {"User-Agent": UA, Accept: "application/json"}});
}
async function search(query, fetchImpl, ms) {
  let last;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await read(API + "/search?country=PH&employment_type=" + encodeURIComponent("Contractor,Part Time,Temporary") + "&q=" + encodeURIComponent(query), fetchImpl, ms);
      if (!res.ok) throw new Error("HTTP " + res.status);
      const jobs = (await res.json()).jobs;
      if (!Array.isArray(jobs)) throw new Error("no job list in the answer");
      return jobs;
    } catch (e) { last = e; }
  }
  throw last;
}
// Today's list, merged into the last one. A job the search stopped returning is
// asked for by name: 410 or 404 means closed. When that cannot be told, it stays
// until its own closing date.
async function refresh(previous, fetchImpl, today, opts) {
  const ms = opts && opts.ms || 15000, found = new Map(), errors = [];
  for (let i = 0; i < QUERIES.length; i += 3) {
    await Promise.all(QUERIES.slice(i, i + 3).map(async (q) => {
      try { (await search(q, fetchImpl, ms)).forEach((job) => { const v = parse(job, today); if (v) found.set(v.id, v); }); }
      catch (e) { errors.push(q + ": " + String(e && e.message || e).slice(0, 80)); }
    }));
  }
  const old = (previous && Array.isArray(previous.items) ? previous.items : []).filter((v) => v && v.id);
  const missing = old.filter((v) => !found.has(v.id) && !(v.closes && v.closes < today));
  await Promise.all(missing.map(async (v) => {
    try { const res = await read(API + "/companies/" + v.id.replace("/", "/jobs/"), fetchImpl, ms); if (res.status === 404 || res.status === 410) return; } catch (e) { /* kept: unknown is not closed */ }
    found.set(v.id, v);
  }));
  const first = new Map(old.map((v) => [v.id, v.firstSeen]));
  const items = shortlist(Array.from(found.values())).map((v) => Object.assign({}, v, {firstSeen: first.get(v.id) || today}));
  const ok = errors.length < QUERIES.length;
  return {source: SOURCE, startedOn: previous && previous.startedOn || today, items, ok, failed: errors.length, searches: QUERIES.length, error: errors[0] || "",
    checkedAt: ok ? new Date().toISOString() : previous && previous.checkedAt || ""};
}

module.exports = {QUERIES, SOURCE, group, openToPh, pay, hours, setAside, parse, shortlist, refresh};
