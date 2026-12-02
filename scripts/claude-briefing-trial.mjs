// Claude side-by-side trial for the morning briefing, 2-4 Dec 2026.
//
// Bob (2 Dec) asked whether to move the briefing from gpt-5.5 to Claude. A
// model swap on an unchanged prompt has gone wrong before (8 Oct: GPT-6.1 Sol
// wrote about half the stories and no ahas), so this builds the prompt the
// server built this morning, runs it on Claude Opus 5.5 and Sonnet 5.5 with
// Claude's web search, puts each reply through the server's own checks
// (verifyGrounding, the link-rerun and aha checks, the wildcard and AI pick
// link checks) and scores it next to the briefing he was given.
//
// The same prompt: the prompt modules come from --prompt-ref (the commit the
// server runs), the news list is the snapshot this morning's briefing used, and
// the archive stops before today. Radar, Markets, his votes and the market
// figures are read when the trial runs, so a run after 06:00 sees a newer Radar.
//
// It never touches the briefing he reads. Results go to Firestore
// trial-claude-briefing/<date>, a collection the app has no rule for, so only
// the service account reads it. The log prints counts only: this repository
// is public. Read the stored days with --report (refused under CI).
//
// Morning 1 ran the server's prompt as it is (arms opus, sonnet); from 3 Dec
// the arms opusTuned and sonnetTuned run it fitted to Claude (claudePrompt).
//
// Needs GOOGLE_APPLICATION_CREDENTIALS (or radar/serviceAccountKey.json),
// ANTHROPIC_API_KEY, and OPENAI_API_KEY for the gpt arm.
//   node scripts/claude-briefing-trial.mjs [--arms opusTuned,sonnetTuned,opus,sonnet,gpt] [--prompt-ref 5c847f4] [--last-day 2026-12-04] [--force]
//   node scripts/claude-briefing-trial.mjs --report
//   node scripts/claude-briefing-trial.mjs --dry [--prompt-out file.txt]   (laptop: the prompt, and the Claude one beside it)
//   node scripts/claude-briefing-trial.mjs --ab 2026-12-03 [--arm opusTuned]   (laptop: both briefings as A and B, order drawn and stored)
//   node scripts/claude-briefing-trial.mjs --ab-pick 2026-12-03 A [why]       (records Bob's pick, then says which was which)
import {existsSync, mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
import {createHash, randomInt} from 'node:crypto';
import {fileURLToPath, pathToFileURL} from 'node:url';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const COLL = 'briefings-bob', TRIAL = 'trial-claude-briefing';
const SYSTEM = 'You produce factual, concise JSON intelligence briefings. Return strict JSON only.';
const MAX_TURNS = 8;
// USD per million tokens: Anthropic's price list (3 Nov 2026) and the app's
// LLM_PRICING_USD_PER_1K for gpt-5.5. Searches are $10 per thousand on both.
const OPUS = {input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5}, SONNET = {input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5};
// opus and sonnet: the server's prompt as it is (morning 1, 2 Dec). The tuned
// arms: the same prompt with the Claude changes below, and twice the searches.
export const ARMS = {
  opus: {model: 'claude-opus-5-5', provider: 'anthropic', rates: OPUS, tuned: false, searches: 20},
  sonnet: {model: 'claude-sonnet-5-5', provider: 'anthropic', rates: SONNET, tuned: false, searches: 20},
  opusTuned: {model: 'claude-opus-5-5', provider: 'anthropic', rates: OPUS, tuned: true, searches: 40},
  sonnetTuned: {model: 'claude-sonnet-5-5', provider: 'anthropic', rates: SONNET, tuned: true, searches: 40},
  gpt: {model: 'gpt-5.5', provider: 'openai', rates: {input: 5, output: 30, cacheRead: 0.5, cacheWrite: 0}, tuned: false}
};

// ── The prompt, fitted to Claude ──
//
// Morning 1 (2 Dec, the server's prompt as it is): Sonnet 5.5 ran no search at
// all and wrote two stories from the fetched list; Opus 5.5 wrote six, none in
// interruptions, where gpt-5.5 wrote four (three found by searching). The
// prompt was tuned on gpt-5.5, which reads it loosely. Claude reads it as
// written: "Do not web-search" (meant for insurance alone) and "No prose before
// or after" read as "answer without searching", and four "never pad" lines read
// as "write less". Anthropic's notes on Sonnet 5.5 say the same: it can hold
// off on tools until asked directly. So the tuned prompt says what the rules
// were always meant to say, and ends, after the long lists, with how to work.
export const CLAUDE_SYSTEM = 'You research and write a daily intelligence briefing for one reader. Search the web thoroughly before you write; your final message is the briefing as one strict JSON object and nothing else.';
const CLAUDE_EDITS = [
  {required: true,
    from: '- Output only valid JSON. No markdown fences. No prose before or after.',
    to: '- Your final message is only the JSON object: no markdown fences, no prose before or after it. Searching comes first (HOW TO WORK TODAY, at the very end, says how).'},
  {required: false,
    from: 'Build the insurance section ONLY from that list. Do not web-search for it and do not add stories from your own knowledge.',
    to: 'Build the insurance section ONLY from that list: no story in it from a search or from your own knowledge. This is about the insurance section alone; every other section is built from your searches today.'}
];
export function claudeWorkPlan(searches, dateLabel) {
  const wednesday = /^Wednesday\b/.test(String(dateLabel || ''));
  return [
    '',
    'HOW TO WORK TODAY — read this last; it is how the rules above are meant to be applied:',
    '1. Research first, with web_search. Every section except insurance is built from your own searches today. The fetched list above covers insurance and part of interruptions, nothing else. A briefing written without searching has failed, however closely it keeps the rules.',
    '2. You have up to ' + searches + ' searches, and a thorough briefing uses most of them. Search each beat on its own, with specific queries: the Australian regulators and trade sources that move his numbers rarely surface in a general news search.',
    '   - His core beats, about a third of the searches: AER and AEMC decisions and network cost pass-throughs (aer.gov.au, aemc.gov.au, AEMO); the electricity networks, road authorities and telcos among his accounts, each by name; linesworker and contractor enterprise agreements; heavy vehicles (NHVR, owner-driver and freight rates such as the rates Western Australia publishes, Fair Work road transport rulings, truck parts and repair lead times, prime-mover hire); outages and severe weather stopping Australian small businesses (Bureau of Meteorology warnings, network outage reports).',
    '   - His insurers and the firms that instruct him (HIS ACCOUNTS), for news that changes how claims are handled.',
    '   - global, ph and markets: BSP, the peso and PSE-listed companies; the RBA and the Australian economy; the day\'s big world story that moves trade, rates or costs.',
    '   - ai and ev; the wildcard, with a search of its own for today\'s lens' + (wednesday ? '; the AI pick, with searches of its own' : '') + '; the previous watch item, if one is given.',
    '3. Then write. A section is empty only when you searched it and found nothing that clears the bar: "never pad" rules out weak stories, not short research. Most days his beats have two to four real stories each, and global, ph and markets one or two each. A story whose url is a page your search returned is safe to include: links are checked after you write and only pages no search returned are removed, so do not leave out a real story from caution.',
    '4. Before writing the JSON, try for the aha: look across the stories you have for two from different sections that act on each other through the same actor, cost or place. Set aha to null only after that check.',
    '5. Your final message is the JSON object alone, as the Rules say. Searching and thinking come before it; nothing comes after it.'
  ].join('\n');
}
// The server's prompt with the Claude changes. A required line that is not in
// the prompt throws, so a prompt change cannot silently leave the old wording.
export function claudePrompt(prompt, searches, dateLabel) {
  let out = prompt, edits = 0;
  CLAUDE_EDITS.forEach((e) => {
    if (out.includes(e.from)) { out = out.replace(e.from, e.to); edits++; }
    else if (e.required) throw new Error('Claude prompt edit not applied: ' + e.from.slice(0, 60));
  });
  return {prompt: out + '\n' + claudeWorkPlan(searches, dateLabel), edits};
}
const SEARCH_USD = 0.01;
const AU = /\bAustralia(n)?\b|\bASX\b|\bAPRA\b|\bASIC\b|\bAER\b|\bRBA\b|\bNSW\b|\bQueensland\b|\bVictorian\b|\bSydney\b|\bMelbourne\b|\bBrisbane\b|\bPerth\b|\bAdelaide\b/i;

export const pht = (at) => new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit'}).format(at == null ? new Date() : new Date(at));

// Every URL a Claude turn's searching exposed: search results, citations on
// text, and URLs in the output of the code dynamic filtering runs (the same
// rule as radar/catalysts.js collectSources).
export function collectSources(blocks, seen) {
  (blocks || []).forEach((b) => {
    if (!b || b.type === 'thinking' || b.type === 'redacted_thinking') return;
    if (b.type === 'text') {
      (b.citations || []).forEach((c) => { if (c && /^https?:\/\//.test(c.url || '')) seen[c.url] = true; });
      return;
    }
    if (b.type === 'web_search_tool_result' && Array.isArray(b.content)) {
      b.content.forEach((r) => { if (r && /^https?:\/\//.test(r.url || '')) seen[r.url] = true; });
      return;
    }
    if (b.type === 'server_tool_use' || b.type === 'tool_use') return;
    const raw = JSON.stringify(b), re = /https?:\/\/[^\s"'\\<>)\]]+/g;
    let m;
    while ((m = re.exec(raw))) seen[m[0]] = true;
  });
  return seen;
}

// The reply's text after its last tool block, so a sentence written before
// searching is not read as part of the JSON.
export function finalText(blocks) {
  const list = blocks || [];
  let last = -1;
  list.forEach((b, i) => { if (b && b.type !== 'text' && b.type !== 'thinking' && b.type !== 'redacted_thinking') last = i; });
  return list.slice(last + 1).filter((b) => b && b.type === 'text').map((b) => b.text || '').join('');
}

export function costUsd(rates, u) {
  return ((u.input || 0) * rates.input + (u.output || 0) * rates.output + (u.cacheRead || 0) * rates.cacheRead + (u.cacheWrite || 0) * rates.cacheWrite) / 1e6 + (u.searches || 0) * SEARCH_USD;
}

// One Claude briefing: resumes a paused search loop, asks once more for the
// JSON when the reply has none, stops on a refusal. `client` is injected so
// the loop can be tested without the network.
export async function runClaude(client, model, prompt, parse, opts) {
  const {system = SYSTEM, searches = 20} = opts || {};
  const messages = [{role: 'user', content: prompt}];
  const usage = {input: 0, output: 0, cacheRead: 0, cacheWrite: 0, searches: 0, calls: 0};
  const seen = {}, stops = [], served = [];
  let nudged = false, fallback = false, located = true, text = '';
  const request = () => client.beta.messages.stream({
    model, max_tokens: 64000,
    // A declined request is re-run on another Claude model server-side; the
    // trial records it, since that reply is not the model under test.
    betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
    output_config: {effort: 'medium'},
    cache_control: {type: 'ephemeral'},
    system,
    tools: [Object.assign({type: 'web_search_20260209', name: 'web_search', max_uses: searches},
      located ? {user_location: {type: 'approximate', country: 'PH', timezone: 'Asia/Manila'}} : {})],
    messages
  }).finalMessage();
  for (let turn = 0; turn < MAX_TURNS; turn++) {
    let msg;
    try {
      msg = await request();
    } catch (e) {
      // The search provider may not take the Philippines as a location; the
      // server's gpt-5.5 call sets it, so try with it first, then without.
      if (!(located && e && e.status === 400 && /location|country|timezone/i.test(String(e.message)))) throw e;
      located = false;
      msg = await request();
    }
    usage.calls++;
    stops.push(msg.stop_reason);
    served.push(msg.model);
    const u = msg.usage || {};
    usage.input += u.input_tokens || 0;
    usage.output += u.output_tokens || 0;
    usage.cacheRead += u.cache_read_input_tokens || 0;
    usage.cacheWrite += u.cache_creation_input_tokens || 0;
    usage.searches += (u.server_tool_use && u.server_tool_use.web_search_requests) || 0;
    if ((u.iterations || []).some((e) => e && e.type === 'fallback_message')) fallback = true;
    collectSources(msg.content, seen);
    if (msg.stop_reason === 'refusal') break;
    if (msg.stop_reason === 'pause_turn') { messages.push({role: 'assistant', content: msg.content}); continue; }
    let briefing = null;
    text = finalText(msg.content);
    try { briefing = parse(text); } catch (e) { briefing = null; }
    // The reply as written, before any check, so a missing aha or wildcard can
    // be told apart from one the checks removed.
    if (briefing) return {briefing, text, searched: Object.keys(seen), usage, stops, served, fallback, nudged, located};
    if (nudged || msg.stop_reason === 'max_tokens') break;
    nudged = true;
    messages.push({role: 'assistant', content: msg.content});
    messages.push({role: 'user', content: 'Return only the briefing JSON object now: no prose before or after, no markdown fences.'});
  }
  return {briefing: null, text, searched: Object.keys(seen), usage, stops, served, fallback, nudged, located};
}

// The gpt-5.5 arm: the request the server sends (functions/index.js buildBriefingFor).
async function runOpenAI(model, prompt, parse, searchUrls) {
  const body = {
    model,
    input: [{role: 'system', content: SYSTEM}, {role: 'user', content: prompt}],
    tools: [{type: 'web_search', search_context_size: 'medium', user_location: {type: 'approximate', country: 'PH', timezone: 'Asia/Manila'}}],
    tool_choice: 'auto',
    include: ['web_search_call.action.sources']
  };
  const usage = {input: 0, output: 0, cacheRead: 0, cacheWrite: 0, searches: 0, calls: 0};
  const searched = [];
  for (let attempt = 1; attempt <= 2; attempt++) {
    const response = await fetch('https://api.openai.com/v1/responses', {method: 'POST', headers: {Authorization: 'Bearer ' + process.env.OPENAI_API_KEY, 'Content-Type': 'application/json'},
      body: JSON.stringify(body), signal: AbortSignal.timeout(480000)});
    const json = await response.json();
    if (!response.ok) throw new Error('OpenAI ' + response.status + ': ' + ((json.error && json.error.message) || ''));
    const u = json.usage || {}, cached = (u.input_tokens_details && u.input_tokens_details.cached_tokens) || 0;
    usage.calls++;
    usage.input += (u.input_tokens || 0) - cached;
    usage.cacheRead += cached;
    usage.output += u.output_tokens || 0;
    usage.searches += (json.output || []).filter((i) => i && i.type === 'web_search_call' && (!i.action || i.action.type === 'search')).length;
    searchUrls(json).forEach((url) => { if (searched.indexOf(url) < 0) searched.push(url); });
    const text = typeof json.output_text === 'string' && json.output_text.trim() ? json.output_text
      : (json.output || []).flatMap((i) => i.content || []).filter((c) => (c.type === 'output_text' || c.type === 'text') && c.text).map((c) => c.text).join('');
    try { return {briefing: parse(text), searched, usage, stops: ['completed'], served: [json.model || model], fallback: false, nudged: attempt > 1}; } catch (e) { /* once more */ }
  }
  return {briefing: null, searched, usage, stops: ['unparsed'], served: [model], fallback: false, nudged: true};
}

// The checks finishBriefing runs, in its order, then the measures.
export function scoreRun(M, makersOf, briefing, searched, ctx) {
  const {P, E} = M, {evidence, context, dateLabel} = ctx;
  const verified = E.verifyGrounding(briefing, evidence, undefined, searched);
  const b = verified.briefing;
  const linkRepeats = P.dropLinkReruns(b, context.recent);
  b.sections = linkRepeats.sections;
  b.aha = P.cleanAha(b.aha, b.sections);
  const ahaRepeat = P.dropAhaRepeat(b.aha, context.recent);
  b.aha = ahaRepeat.aha;
  const match = (url) => (url ? searched.find((s) => E.urlKey(s) === E.urlKey(url)) || '' : '');
  const wildcard = P.cleanWildcard(b.wildcard, dateLabel), wildcardUrl = wildcard && match(wildcard.url);
  b.wildcard = wildcard && wildcardUrl ? Object.assign(wildcard, {url: wildcardUrl, grounded: true}) : null;
  let pick = 'not asked';
  if (P.aiPickDay(dateLabel)) {
    const p = P.cleanAiPick(b.ai_pick), pickUrl = p && match(p.url);
    b.ai_pick = p && pickUrl ? Object.assign(p, {url: pickUrl, grounded: true}) : null;
    pick = !p ? 'none' : pickUrl ? 'kept' : 'dropped';
  } else b.ai_pick = null;
  return {briefing: b, metrics: measure(b, makersOf, {
    links: verified.stats.links, grounded: verified.stats.grounded, ungrounded: verified.stats.ungrounded,
    linkRepeatsDropped: linkRepeats.dropped.length,
    aha: ahaRepeat.dropped ? 'dropped' : b.aha ? 'kept' : 'none',
    wildcard: !wildcard ? 'none' : wildcardUrl ? 'kept' : 'dropped', aiPick: pick,
    reruns: context.recent ? P.countReruns(b, context.recent) : null
  })};
}
export function measure(b, makersOf, extra) {
  const sections = {}, aiMakers = {};
  let stories = 0, high = 0, au = 0, linked = 0;
  Object.entries((b && b.sections) || {}).forEach(([name, list]) => {
    if (!Array.isArray(list)) return;
    sections[name] = list.length;
    stories += list.length;
    list.forEach((s) => {
      if (String(s && s.relevance_level).toLowerCase() === 'high') high++;
      if (AU.test(String(s && s.headline) + ' ' + String(s && s.body))) au++;
      if (s && s.url) linked++;
    });
  });
  (((b && b.sections) || {}).ai || []).concat(b && b.ai_pick ? [b.ai_pick] : []).forEach((s) => makersOf(s).forEach((id) => { aiMakers[id] = (aiMakers[id] || 0) + 1; }));
  return Object.assign({stories, sections, high, au, linked, aiMakers}, extra);
}

// The prompt modules at a commit, into a temporary folder. None of them needs
// a package, so they load from anywhere.
export function pinnedModules(ref) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'briefing-trial-'));
  const files = {'briefing-prompt-core.js': 'lib/briefing-prompt-core.js', 'briefing-evidence.js': 'functions/briefing-evidence.js',
    'briefing-context.js': 'functions/briefing-context.js', 'briefing-parse.js': 'functions/briefing-parse.js', 'market-facts.js': 'functions/market-facts.js'};
  Object.entries(files).forEach(([name, src]) => {
    const body = ref === 'working' ? readFileSync(path.join(root, src), 'utf8') : execFileSync('git', ['show', ref + ':' + src], {cwd: root, encoding: 'utf8', maxBuffer: 64 << 20});
    writeFileSync(path.join(dir, name), body);
  });
  writeFileSync(path.join(dir, 'package.json'), '{"type": "commonjs"}');
  const req = createRequire(path.join(dir, 'index.js'));
  const sha = ref === 'working' ? 'working' : execFileSync('git', ['rev-parse', '--short', ref], {cwd: root, encoding: 'utf8'}).trim();
  return {P: req('./briefing-prompt-core.js'), E: req('./briefing-evidence.js'), C: req('./briefing-context.js'), parse: req('./briefing-parse.js').parseBriefing, F: req('./market-facts.js'), sha};
}
// Which AI makers a story is about, for scoring every arm alike: a copy of
// aiMakersOf from the balance-rule commit (lib/briefing-prompt-core.js, 2 Dec),
// kept here because that commit is not on main while the trial runs.
const MAKERS = [
  {id: 'openai', words: /\bopenai\b|\bchatgpt\b|\bgpt-?\d|\bcodex\b|\bsora\b/i, site: /(^|\.)(openai\.com|chatgpt\.com)$/},
  {id: 'anthropic', words: /\banthropic\b|\bclaude\b/i, site: /(^|\.)(anthropic\.com|claude\.com|claude\.ai)$/},
  {id: 'google', words: /\bgoogle\b|\bgemini\b|\bdeepmind\b|\bnotebooklm\b/i, site: /(^|\.)(google\.com|googleblog\.com|blog\.google|deepmind\.google)$/},
  {id: 'microsoft', words: /\bmicrosoft\b|\bcopilot\b/i, site: /(^|\.)microsoft\.com$/},
  {id: 'meta', words: /\bmeta\b|\bllama\b/i, site: /(^|\.)meta\.com$/},
  {id: 'xai', words: /\bxai\b|\bgrok\b/i, site: /(^|\.)x\.ai$/}
];
export function currentMakers() {
  const str = (v) => (v == null ? '' : String(v));
  return (story) => {
    if (!story || typeof story !== 'object') return [];
    const host = (/^https?:\/\/([^/?#:]+)/i.exec(str(story.url)) || [])[1];
    const site = host ? (MAKERS.find((m) => m.site.test(host.toLowerCase().replace(/^www\./, ''))) || {}).id : '';
    let found = MAKERS.filter((m) => m.words.test(str(story.headline)) || m.id === site);
    if (!found.length) found = MAKERS.filter((m) => m.words.test(str(story.body)));
    return found.map((m) => m.id);
  };
}

async function fetchJson(url) {
  try {
    const r = await fetch(url, {headers: {'User-Agent': 'Mozilla/5.0 (bobdailybriefing)'}, signal: AbortSignal.timeout(8000)});
    return r.ok ? await r.json() : null;
  } catch (e) { return null; }
}

// What the server loads for this morning's briefing (functions/index.js:
// loadNewsEvidence, loadStandingContext, loadMarketFacts, loadReaderFeedback,
// loadProfile), with the news snapshot and archive held to this morning's.
async function loadInputs(db, uid, M, today, live) {
  const {P, E, C, F} = M;
  const doc = (id) => db.collection(COLL).doc(id).get().then((s) => (s.exists ? s.data() : null)).catch(() => null);
  const pointed = async (pointerId, prefix) => { const p = await doc(pointerId); return p && p.value ? doc(prefix + p.value) : null; };
  const snapshot = live && live.grounding && live.grounding.snapshot;
  let newsDoc = snapshot ? await doc(snapshot) : null;
  if (!newsDoc) newsDoc = await pointed('news-latest', 'news-');
  let evidence = newsDoc ? E.buildEvidence(newsDoc) : null;
  if (evidence && evidence.unavailable) evidence = null;
  const [radar, markets, decisionsSnap, docs, accounts, grounding, boost, profile, ph, asx, sp, weather] = await Promise.all([
    pointed('radar-latest', 'radar-'), pointed('miro-latest', 'miro-'),
    db.collection('journal-bob').where('uid', '==', uid).orderBy('saved', 'desc').limit(100).get().catch(() => null),
    C.recentBriefingDocs(db.collection(COLL), uid, 30).catch(() => []),
    doc('accounts-' + uid), doc('grounding-latest'), doc('daily-boost-' + uid), doc('profile-' + uid), doc('radar-ph'),
    fetchJson('https://query1.finance.yahoo.com/v8/finance/chart/%5EAXJO?interval=1d&range=5d'),
    fetchJson('https://query1.finance.yahoo.com/v8/finance/chart/%5EGSPC?interval=1d&range=5d'),
    fetchJson('https://api.open-meteo.com/v1/forecast?latitude=14.5995&longitude=120.9842&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code&timezone=Asia%2FManila&forecast_days=1')
  ]);
  const archive = docs.map((d) => { const v = d.data() || {}; let b = null; try { b = JSON.parse(v.data); } catch (e) { b = null; } return {dateKey: pht(v.saved), briefing: b}; })
    .filter((r) => r.dateKey < today).slice(0, 15);
  let changes = [];
  try { const g = grounding && typeof grounding.value === 'string' ? JSON.parse(grounding.value) : grounding; changes = g && Array.isArray(g.changes) ? g.changes : []; } catch (e) { changes = []; }
  const kept = accounts ? P.cleanAccounts(accounts.accounts) : [];
  const context = {
    standing: C.buildStandingContext({decisions: decisionsSnap ? decisionsSnap.docs.map((d) => Object.assign({id: d.id}, d.data())) : [], radar, markets}),
    watch: C.priorWatch(archive, today), recent: P.buildRecentBriefings(archive, today), week: P.buildLastWeek(archive, today, changes),
    accounts: kept.length ? kept : P.DEFAULT_ACCOUNTS, accountsSource: kept.length ? 'his' : 'starter', reason: null
  };
  const facts = F.buildFacts({ph, asx: F.parseYahooChart(asx), sp500: F.parseYahooChart(sp), weather: F.parseOpenMeteo(weather)});
  const feedback = C.buildReaderFeedback(boost ? boost.entries : {}, today);
  return {evidence, context, facts, feedback, profile: profile ? profile.profile || null : null, newsSnapshot: newsDoc ? (snapshot || 'news-latest') : null};
}

function initDb(fnRequire) {
  const {initializeApp, cert} = fnRequire('firebase-admin/app');
  const {getFirestore} = fnRequire('firebase-admin/firestore');
  const key = [process.env.GOOGLE_APPLICATION_CREDENTIALS, path.join(root, 'radar', 'serviceAccountKey.json')].find((p) => p && existsSync(p));
  if (!key) throw new Error('No service-account key: set GOOGLE_APPLICATION_CREDENTIALS or put radar/serviceAccountKey.json in place.');
  initializeApp({projectId: 'pokerhq-a67e4', credential: cert(JSON.parse(readFileSync(key, 'utf8')))});
  return getFirestore();
}
async function ownerUid(db) {
  if (process.env.DAYBOOK_UID) return process.env.DAYBOOK_UID;
  const ids = (await db.collection(COLL).listDocuments()).map((d) => d.id).filter((id) => /^ask-[A-Za-z0-9]{20,40}$/.test(id));
  if (ids.length !== 1) throw new Error('Expected one ask-<uid> document, found ' + ids.length + '; set DAYBOOK_UID.');
  return ids[0].slice(4);
}

// Counts only: this goes to a public log.
function line(name, m, extra) {
  if (!m) return name + ': no briefing' + (extra ? ' · ' + extra : '');
  const secs = Object.entries(m.sections).map(([k, n]) => k + ' ' + n).join(', ');
  const links = m.links ? 'links ' + (m.links.verified || 0) + ' kept, ' + (m.links.removed || 0) + ' removed of ' + (m.links.searched || 0) + ' searched' : 'links n/a';
  const makers = Object.entries(m.aiMakers || {}).map(([k, n]) => k + ' ' + n).join(', ') || 'none';
  return name + ': ' + m.stories + ' stories (' + secs + '), high ' + m.high + ', AU ' + m.au + ', ' + links + ', aha ' + m.aha + ', wildcard ' + m.wildcard + ', pick ' + m.aiPick + ', AI makers ' + makers + (extra ? ' · ' + extra : '');
}

async function report(db) {
  if (process.env.CI) throw new Error('--report prints headlines; run it on the laptop, not in a public log.');
  const snap = await db.collection(TRIAL).get();
  snap.docs.sort((a, b) => a.id.localeCompare(b.id)).forEach((d) => {
    const v = d.data();
    console.log('\n══ ' + v.dateLabel + ' · prompt ' + v.promptRef + ' (' + v.promptChars + ' chars) · news ' + v.newsSnapshot + ' · live built by ' + v.liveBuiltBy);
    console.log(line('live gpt-5.5', v.live && v.live.metrics, 'cost ~$0.65 (ledger average)'));
    Object.entries(v.arms || {}).forEach(([arm, r]) => {
      console.log(line(arm + ' ' + r.model + ' (prompt ' + (r.prompt || 'as the server sends it') + ')', r.metrics, '$' + (r.costUsd || 0).toFixed(2) + ', ' + r.seconds + 's, ' + (r.usage ? r.usage.searches : 0) + ' of ' + (r.searchCap || 20) + ' searches' + (r.fallback ? ', FALLBACK ran' : '') + (r.nudged ? ', nudged' : '') + (r.error ? ', ERROR ' + r.error : '')));
    });
    const show = (label, raw, reply) => {
      let b = null; try { b = raw ? JSON.parse(raw) : null; } catch (e) { b = null; }
      if (!b) return;
      console.log('\n  ' + label + ':');
      Object.entries(b.sections || {}).forEach(([sec, list]) => (list || []).forEach((s) => console.log('   [' + sec + '] ' + (s.relevance_level === 'high' ? '(high) ' : '') + s.headline + (s.url ? '' : '  (no link)'))));
      // What the model wrote before the checks: an aha or wildcard the checks removed shows here.
      let w = null; try { w = reply ? JSON.parse(reply.slice(reply.indexOf('{'), reply.lastIndexOf('}') + 1)) : null; } catch (e) { w = null; }
      const wrote = (k) => (w ? (w[k] ? ' (it wrote one: ' + String(w[k].title || w[k].headline || '').slice(0, 80) + ')' : ' (it wrote none)') : '');
      console.log('   aha: ' + (b.aha ? b.aha.title : 'none' + wrote('aha')));
      console.log('   wildcard: ' + (b.wildcard ? b.wildcard.headline : 'none' + wrote('wildcard')));
      if (b.ai_pick || (w && w.ai_pick)) console.log('   pick: ' + (b.ai_pick ? b.ai_pick.headline : 'none' + wrote('ai_pick')));
    };
    show('live gpt-5.5', v.live && v.live.briefing);
    Object.entries(v.arms || {}).forEach(([arm, r]) => show(arm, r.briefing, r.reply));
    if (v.ab) console.log('\n  A/B: A = ' + v.ab.order[0] + ', B = ' + v.ab.order[1] + (v.ab.pick ? ' · Bob picked ' + v.ab.pick + ' (' + v.ab.order[v.ab.pick === 'A' ? 0 : 1] + ')' + (v.ab.note ? ': ' + v.ab.note : '') : ' · no pick yet'));
  });
}

// ── The blind A/B (Bob, 2 Dec) ──
//
// Counts cannot say which briefing is better to read, so Bob reads both,
// labelled A and B in an order drawn at random, and picks one. Both are shown
// as the checks left them (what the app would show), in the same layout and
// section order. The order is stored on the day's document before anything is
// shown, so it is fixed and the reveal cannot be chosen after the pick.
const AB_SECTIONS = ['global', 'ph', 'insurance', 'interruptions', 'ai', 'markets', 'ev'];
export function renderBlind(label, b) {
  const out = ['### Briefing ' + label, ''];
  AB_SECTIONS.forEach((sec) => (((b && b.sections) || {})[sec] || []).forEach((s) => {
    out.push('**[' + sec + ']' + (String(s.relevance_level).toLowerCase() === 'high' ? ' (high)' : '') + ' ' + s.headline + '**' + (s.source ? ' (' + s.source + ')' : ''));
    if (s.relevance) out.push('Why: ' + s.relevance);
    out.push('');
  }));
  out.push('**Watch:** ' + ((b && b.watch) || 'none'));
  out.push('**Aha:** ' + (b && b.aha ? b.aha.title + '. ' + (b.aha.insight || '') : 'none'));
  out.push('**Wildcard:** ' + (b && b.wildcard ? b.wildcard.headline + '. ' + (b.wildcard.bridge || '') : 'none'));
  if (b && b.ai_pick) out.push('**AI pick:** ' + b.ai_pick.headline + '. ' + (b.ai_pick.use || ''));
  return out.join('\n');
}
async function abShow(db, dateKey, arm) {
  if (process.env.CI) throw new Error('--ab prints his briefings; run it on the laptop.');
  const ref = db.collection(TRIAL).doc(dateKey), v = (await ref.get()).data();
  const r = v && v.arms && v.arms[arm];
  if (!v || !v.live || !r || !r.briefing) throw new Error('No ' + arm + ' briefing stored for ' + dateKey + '.');
  let order = v.ab && v.ab.arm === arm ? v.ab.order : null;
  if (!order) {
    order = randomInt(2) ? ['live', arm] : [arm, 'live'];
    await ref.set({ab: {arm, order, drawn: Date.now()}}, {merge: true});
  }
  const text = {live: v.live.briefing, [arm]: r.briefing};
  console.log(v.dateLabel + '\n\n' + renderBlind('A', JSON.parse(text[order[0]])) + '\n\n---\n\n' + renderBlind('B', JSON.parse(text[order[1]])));
}
async function abPick(db, dateKey, pick, note) {
  if (process.env.CI) throw new Error('--ab-pick is for the laptop.');
  if (!/^[AB]$/.test(pick || '')) throw new Error('Pick A or B.');
  const ref = db.collection(TRIAL).doc(dateKey), v = (await ref.get()).data();
  if (!v || !v.ab) throw new Error('No A/B shown for ' + dateKey + '; run --ab ' + dateKey + ' first.');
  await ref.set({ab: {pick, note: note || '', picked: Date.now()}}, {merge: true});
  const name = (k) => (k === 'live' ? 'gpt-5.5 (the briefing the app gave him)' : k + ' (' + ((v.arms[k] || {}).model || k) + ')');
  console.log(dateKey + ': A was ' + name(v.ab.order[0]) + ', B was ' + name(v.ab.order[1]) + '. Picked ' + pick + ': ' + name(v.ab.order[pick === 'A' ? 0 : 1]) + '.');
}

async function main() {
  const args = process.argv.slice(2);
  const flag = (name, fallback) => { const i = args.indexOf('--' + name); return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : fallback; };
  const fnRequire = createRequire(path.join(root, 'functions', 'package.json'));
  const db = initDb(fnRequire);
  if (args.includes('--report')) return report(db);
  if (args.includes('--ab')) return abShow(db, flag('ab', pht()), flag('arm', 'opusTuned'));
  if (args.includes('--ab-pick')) { const i = args.indexOf('--ab-pick'); return abPick(db, args[i + 1], args[i + 2], args.slice(i + 3).join(' ')); }
  const today = pht(), lastDay = flag('last-day', '');
  if (lastDay && today > lastDay) { console.log('Trial over (last day ' + lastDay + '); nothing run.'); return; }
  const arms = flag('arms', 'opus,sonnet').split(',').map((s) => s.trim()).filter((a) => ARMS[a]);
  const M = pinnedModules(flag('prompt-ref', 'HEAD')), makersOf = currentMakers();
  const uid = await ownerUid(db);
  const dateLabel = M.P.defaultDateLabel();
  // This morning's briefing, waited for up to ten minutes after a 05:55 start.
  let liveDoc = null;
  for (let i = 0; i < 10 && !liveDoc; i++) {
    const s = await db.collection(COLL).doc(M.P.briefingDocKey(dateLabel)).get();
    if (s.exists && s.data().data) liveDoc = s.data();
    else { console.log('No briefing for ' + today + ' yet; waiting a minute.'); await new Promise((r) => setTimeout(r, 60000)); }
  }
  if (!liveDoc) { console.log('No briefing for ' + today + '; nothing run.'); return; }
  const live = JSON.parse(liveDoc.data);
  const inputs = await loadInputs(db, uid, M, today, live);
  const prompt = M.P.buildBriefingPrompt({dateLabel, evidence: inputs.evidence, context: inputs.context, facts: inputs.facts, feedback: inputs.feedback, profile: inputs.profile});
  const ctx = {evidence: inputs.evidence, context: inputs.context, dateLabel};
  const ref = db.collection(TRIAL).doc(today), stored = (await ref.get()).data() || {};
  const liveMetrics = measure(live, makersOf, {links: live.links || null, grounded: live.grounding && live.grounding.grounded, aha: (live.context && live.context.aha) || (live.aha ? 'kept' : 'none'),
    wildcard: (live.context && live.context.wildcard) || 'n/a', aiPick: (live.context && live.context.aiPick) || 'not asked', reruns: live.context && live.context.recent});
  const dry = args.includes('--dry');
  console.log('Trial ' + today + (dry ? ' (dry: no model calls, nothing stored)' : '') + ' · prompt ' + M.sha + ' (' + prompt.length + ' chars) · news ' + inputs.newsSnapshot +
    ' · archive ' + (inputs.context.recent && inputs.context.recent.stats ? JSON.stringify(inputs.context.recent.stats) : 'none') + ' · live built by ' + (liveDoc.builtBy || 'button'));
  console.log(line('live gpt-5.5', liveMetrics));
  // The prompt itself carries his own material: laptop only.
  const promptOut = flag('prompt-out', '');
  if (promptOut) {
    if (process.env.CI) throw new Error('--prompt-out writes his prompt to a file; run it on the laptop.');
    writeFileSync(promptOut, prompt);
    writeFileSync(promptOut.replace(/(\.txt)?$/, '.claude.txt'), claudePrompt(prompt, 40, dateLabel).prompt);
  }
  if (dry) return;
  await ref.set({uid, saved: Date.now(), dateKey: today, dateLabel, promptRef: M.sha, promptSha: createHash('sha256').update(prompt).digest('hex').slice(0, 12), promptChars: prompt.length,
    newsSnapshot: inputs.newsSnapshot, liveBuiltBy: liveDoc.builtBy || 'button', liveSaved: liveDoc.saved || null, live: {metrics: liveMetrics, briefing: liveDoc.data}}, {merge: true});
  let Anthropic = null;
  const runArm = async (arm) => {
    const spec = ARMS[arm];
    if (!args.includes('--force') && stored.arms && stored.arms[arm] && stored.arms[arm].metrics) { console.log(arm + ': already run today; skipped (--force to rerun).'); return; }
    const t0 = Date.now();
    let run, error = '', edits = 0;
    try {
      if (spec.provider === 'anthropic') {
        if (!Anthropic) { const sdk = createRequire(path.join(root, 'radar', 'package.json'))('@anthropic-ai/sdk'); Anthropic = sdk.Anthropic || sdk.default || sdk; }
        const fitted = spec.tuned ? claudePrompt(prompt, spec.searches, dateLabel) : {prompt, edits: 0};
        edits = fitted.edits;
        run = await runClaude(new Anthropic({apiKey: process.env.ANTHROPIC_API_KEY, timeout: 15 * 60 * 1000, maxRetries: 2}), spec.model, fitted.prompt, M.parse,
          {system: spec.tuned ? CLAUDE_SYSTEM : SYSTEM, searches: spec.searches});
      } else {
        run = await runOpenAI(spec.model, prompt, M.parse, M.E.searchUrls);
      }
    } catch (e) {
      error = String(e && e.message || e).slice(0, 300);
      run = {briefing: null, searched: [], usage: (e && e.usage) || {}, stops: [], served: [], fallback: false, nudged: false};
    }
    const seconds = Math.round((Date.now() - t0) / 1000), cost = costUsd(spec.rates, run.usage || {});
    const reply = String(run.text || '').slice(0, 200000);
    const scored = run.briefing ? scoreRun(M, makersOf, run.briefing, run.searched, ctx) : null;
    const result = {model: spec.model, seconds, costUsd: Math.round(cost * 1000) / 1000, usage: run.usage || {}, stops: run.stops, served: run.served, fallback: !!run.fallback, nudged: !!run.nudged,
      located: run.located !== false, error, prompt: spec.tuned ? 'fitted to Claude' : 'as the server sends it', promptEdits: edits, searchCap: spec.searches || null, reply,
      searchedPages: run.searched.length, metrics: scored ? scored.metrics : null, briefing: scored ? JSON.stringify(scored.briefing) : ''};
    await ref.set({arms: {[arm]: result}}, {merge: true});
    console.log(line(arm + ' ' + spec.model + (spec.tuned ? ' (prompt fitted to Claude, ' + edits + ' edits)' : ''), result.metrics, '$' + cost.toFixed(2) + ', ' + seconds + 's, ' + (run.usage.searches || 0) + ' of ' + (spec.searches || '-') + ' searches, stops ' + run.stops.join('/') + (run.fallback ? ', FALLBACK ran' : '') + (run.nudged ? ', nudged' : '') + (error ? ', ERROR ' + error : '')));
  };
  await Promise.all(arms.map(runArm));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then(() => process.exit(0)).catch((e) => { console.error(e && e.stack || e); process.exit(1); });
}
