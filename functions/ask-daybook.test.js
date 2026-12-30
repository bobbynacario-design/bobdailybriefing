"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const Ask = require("./ask-daybook");
const Core = require("./intelligence-search-core");

const now = Date.parse("2026-10-01T02:00:00Z");
const docs = {
  briefings: [{id: "Sunday--September-20--2026", saved: Date.parse("2026-09-20T00:00:00Z"), data: JSON.stringify({date: "Sunday, September 20, 2026", sections: {
    insurance: [{headline: "Suncorp lifts hazard allowance", body: "Suncorp raised its natural-hazard budget together with IAG."}],
    markets: [{headline: "Ethereum ETF flows turn positive", body: "ETH rallied on inflows."}]}})},
  {id: "broken", saved: 1, data: "{not json"}],
  decisions: [{id: "d-eth", asset: "ETH", reason: "Staking yield and ETF flows", invalidator: "ETF outflows for a month", status: "open", action: "took", createdDate: "2026-07-21", saved: Date.parse("2026-07-21T00:00:00Z")}],
  prefs: {evidenceSets: {sets: [{id: "set1", name: "Crypto", items: [{key: "k1", source: "Briefing", title: "ETH staking yields compress", detail: "Yields fell.", note: "Revisit in October", capturedAt: "2026-09-21T01:00:00Z"}]}]}},
  dailyBoost: {entries: {"2026-09-24": {spark: 3, note: "Two matters shared the same missing lease schedule.", done: true, stories: [{headline: "Port strike halts exports"}]}, "2026-09-23": {spark: 1, note: ""}}},
  grounding: {facts: [{recordId: "r4", seriesId: "nsw", title: "Ausgrid Field worker R4 labour rate", display: "$152.30 an hour", jurisdiction: "NSW", publishedAt: "2026-09-29T00:00:00Z"}]},
};
const boostCore = {clean: (entries) => entries, sparkTitle: (i) => "Spark " + i};

test("questions and threads are bounded, and old refs are stripped from the thread", () => {
  assert.equal(Ask.cleanQuestion("  hi "), null);
  assert.equal(Ask.cleanQuestion("What about QBE?"), "What about QBE?");
  assert.ok(Ask.cleanQuestion("x".repeat(900)).length <= 400);
  const thread = Ask.cleanThread([{q: "one", a: "a1 [S1]"}, {q: "two", a: "a2"}, {q: "", a: "skip"}, {q: "three", a: "QBE lifted it [S2] [W1]."}, {q: "four", a: "a4"}]);
  assert.deepEqual(thread.map((t) => t.q), ["two", "three", "four"], "the last three exchanges");
  assert.equal(thread[1].a, "QBE lifted it.");
});

test("a lookup plan is parsed and bounded: terms, known sources, real dates", () => {
  const plan = Ask.cleanPlan(JSON.stringify({terms: ["ETH", "Ethereum", "", "x".repeat(90), "a", "b", "c", "d", "e", "f"], sources: ["Decisions", "Twitter"], since: "2026-08-01", until: "soon"}));
  assert.equal(plan.terms.length, 8); assert.equal(plan.terms[0], "ETH"); assert.ok(plan.terms[2].length <= 60);
  assert.deepEqual(plan.sources, ["Decisions"]);
  assert.equal(plan.since, "2026-08-01"); assert.equal(plan.until, "");
  assert.equal(plan.limit, Ask.LOOKUP_LIMIT);
  assert.deepEqual(Ask.cleanPlan("{bad json").terms, []);
});

test("the server's index matches the app's: briefings, decisions, evidence, notes and numbers", () => {
  const index = Core.buildIndex(Ask.askIndexInput(docs, boostCore));
  const sources = [...new Set(index.map((item) => item.source))].sort();
  assert.deepEqual(sources, ["Activity", "Briefing", "Decisions", "Evidence", "Numbers", "Profile", "Reflections"], "About you rides along as Profile and Activity");
  assert.equal(index.filter((item) => item.source === "Reflections").length, 1, "a day with no note or story is left out");
  assert.equal(index.find((item) => item.source === "Reflections").title, "2026-09-24 · Spark 3");
  const eth = Core.searchPlan(index, Ask.cleanPlan({terms: ["ETH", "Ethereum"], sources: ["Decisions"]}), {now});
  assert.deepEqual(eth.map((item) => item.id), ["decision:d-eth"]);
  assert.deepEqual(Ask.askIndexInput({}, null).briefings, []);
});

test("lookup results carry a stable ref and say whose words each record is", () => {
  const index = Core.buildIndex(Ask.askIndexInput(docs, boostCore));
  const registry = Ask.newRegistry();
  const first = JSON.parse(Ask.lookupOutput(Core.searchPlan(index, {terms: ["ETH"]}, {now}), registry));
  const refs = first.results.map((r) => r.ref);
  assert.deepEqual(refs, refs.map((_, i) => "S" + (i + 1)));
  const decision = first.results.find((r) => r.title === "ETH");
  assert.equal(decision.kind, "His decision journal"); assert.equal(decision.date, "2026-07-21");
  assert.match(decision.text, /Staking yield and ETF flows/); assert.match(decision.text, /ETF outflows for a month/, "the invalidator comes with it");
  const evidence = first.results.find((r) => r.title === "ETH staking yields compress");
  assert.match(evidence.kind, /saved to Evidence/); assert.match(evidence.text, /Note: Revisit in October/);
  const again = JSON.parse(Ask.lookupOutput(Core.searchPlan(index, {terms: ["staking"]}, {now}), registry));
  assert.equal(again.results.find((r) => r.title === "ETH").ref, decision.ref, "the same record keeps its ref");
  assert.deepEqual(JSON.parse(Ask.lookupOutput([], registry)), {results: [], note: "Nothing in his Daybook matched these terms."});
});

test("an answer keeps only refs a lookup returned and links the search returned", () => {
  const index = Core.buildIndex(Ask.askIndexInput(docs, boostCore));
  const registry = Ask.newRegistry();
  Ask.lookupOutput(Core.searchPlan(index, {terms: ["ETH"], sources: ["Decisions"]}, {now}), registry);
  const raw = {answer: "You took ETH on 21 Jul for staking yield [S1]. It rose 4% this week [S9] [W1] [W2].", not_found: "No price since July.",
    follow_ups: ["What would change the call?", "b", "c"],
    web_sources: [{title: "Made up", url: "https://invented.example/x"}, {title: "CoinDesk", url: "https://www.coindesk.com/eth"}]};
  const kept = Ask.cleanAnswer(raw, registry, ["https://coindesk.com/eth"], true);
  assert.equal(kept.answer, "You took ETH on 21 Jul for staking yield [S1]. It rose 4% this week [W2].");
  assert.deepEqual(kept.sources.map((s) => [s.ref, s.source, s.id, s.page]), [["S1", "Decisions", "decision:d-eth", "decisions"]]);
  assert.deepEqual(kept.web_sources, [{ref: "W2", title: "CoinDesk", url: "https://www.coindesk.com/eth"}]);
  assert.equal(kept.follow_ups.length, 2); assert.equal(kept.not_found, "No price since July."); assert.equal(kept.looked_up, 1);
  const offline = Ask.cleanAnswer(raw, registry, ["https://coindesk.com/eth"], false);
  assert.deepEqual(offline.web_sources, [], "no web links when the web was off"); assert.doesNotMatch(offline.answer, /\[W/);
  assert.equal(Ask.cleanAnswer({answer: ""}, registry, [], false), null);
  // 1 Oct: a Suncorp question found nothing in his Daybook and the answer did not say so.
  const empty = Ask.newRegistry();
  assert.equal(Ask.cleanAnswer({answer: "From the web [W1].", web_sources: []}, empty, [], true).not_found, "Nothing in your Daybook matched; this answer is from the web.");
  assert.equal(Ask.cleanAnswer({answer: "Nothing found."}, empty, [], false).not_found, "Nothing in your Daybook matched this.");
  assert.equal(Ask.cleanAnswer({answer: "x", not_found: "No Suncorp items since Monday."}, empty, [], true).not_found, "No Suncorp items since Monday.", "the model's own line wins");
  assert.equal(Ask.cleanAnswer({answer: "x [S1]"}, registry, [], false).not_found, "", "when a lookup found records, nothing is added");
  assert.equal(Ask.cleanAnswer(null, registry, [], false), null);
});

test("the prompt carries his accounts, the rules for whose words, and the web rule", () => {
  const prompt = Ask.buildAskPrompt({question: "What about Suncorp?", today: "Thursday 1 October 2026 (2026-10-01)", accounts: [{name: "Suncorp", aliases: ["AAMI", "GIO"]}], web: false});
  assert.match(prompt, /- Suncorp \| AAMI, GIO/); assert.match(prompt, /QUESTION: What about Suncorp\?$/);
  assert.ok(prompt.startsWith("Today is Thursday 1 October 2026"));
  assert.doesNotMatch(Ask.buildAskPrompt({question: "q?", today: "t", accounts: [], web: false, profile: {work: "I assess BI claims.", files: "Allianz BI.", matters: "", other: ""}}),
    /I assess BI claims|Allianz BI|Bob is a forensic/, "profile claims are supplied only through cited lookup records");
  assert.match(prompt, /Do not use the web/); assert.match(prompt, /never fill the gap from memory/); assert.match(prompt, /Never give investment advice/);
  assert.match(Ask.buildAskPrompt({question: "q?", today: "t", accounts: [], web: true}), /You may also search the web/);
  const input = Ask.buildAskInput({question: "and IAG?", thread: [{q: "What about Suncorp?", a: "It lifted its allowance [S1]."}], today: "t", accounts: [], web: false});
  assert.deepEqual(input.map((m) => m.role), ["system", "user", "assistant", "user"]);
  assert.equal(input[2].content, "It lifted its allowance.");
  assert.match(input[3].content, /QUESTION: and IAG\?$/);
});

test("the lookup loop answers each lookup, stops at three, and then makes the model answer", async () => {
  const sent = [], looked = [];
  const call = (n) => ({id: "r" + n, output: [{type: "function_call", name: "search_daybook", call_id: "c" + n, arguments: JSON.stringify({terms: ["t" + n]})}]});
  const replies = [call(1), call(2), {id: "r3", output: [
    {type: "function_call", name: "search_daybook", call_id: "c3", arguments: "{\"terms\":[\"t3\"]}"},
    {type: "function_call", name: "search_daybook", call_id: "c4", arguments: "{\"terms\":[\"t4\"]}"},
    {type: "function_call", name: "other_tool", call_id: "c5", arguments: "{}"}]},
  {id: "r4", output: [{type: "message", content: [{type: "output_text", text: "{\"answer\":\"done\"}"}]}]}];
  const {json, lookups} = await Ask.runLookups({
    firstBody: {input: "first", tool_choice: "auto"},
    call: async (body) => { sent.push(body); return replies[sent.length - 1]; },
    lookup: (plan) => { looked.push(plan.terms[0]); return "{\"results\":[]}"; },
  });
  assert.equal(lookups, 3); assert.deepEqual(looked, ["t1", "t2", "t3"], "the fourth lookup is refused");
  assert.equal(json.id, "r4");
  assert.deepEqual(sent.map((b) => b.tool_choice), ["auto", "auto", "auto", "none"], "after the third lookup, tools are off");
  assert.equal(sent[1].previous_response_id, "r1");
  const last = sent[3].input;
  assert.deepEqual(last.map((o) => o.call_id), ["c3", "c4", "c5"]);
  assert.match(last[1].output, /Lookup limit reached/); assert.match(last[2].output, /Unknown tool/);
  const direct = await Ask.runLookups({firstBody: {}, call: async () => ({id: "x", output: []}), lookup: () => { throw new Error("no lookup"); }});
  assert.equal(direct.lookups, 0, "an answer with no lookups ends the loop at once");
});

test("a refused key is reported plainly, and no key fragment ever reaches the app", () => {
  const refused = Ask.providerError(401, "Incorrect API key provided: sk-ant-a*****************Ab12. You can find your API key at https://platform.openai.com/account/api-keys.");
  assert.equal(refused.code, "failed-precondition");
  assert.match(refused.message, /refused the server's API key/); assert.doesNotMatch(refused.message, /sk-/);
  assert.equal(Ask.providerError(429, "Rate limit").code, "aborted", "not resource-exhausted, which the app reads as the daily limit");
  const other = Ask.providerError(500, "Upstream error for key sk-proj-abc123 at gateway");
  assert.equal(other.code, "internal"); assert.equal(other.message, "Upstream error for key [key] at gateway");
});
test("the stored map keeps the latest twenty answers", () => {
  let items = {};
  for (let i = 0; i < 25; i++) items = Ask.keepAnswers(items, "a" + i, {generatedAt: new Date(now + i * 1000).toISOString()});
  assert.equal(Object.keys(items).length, 20); assert.ok(!items.a0 && items.a24);
});

// About you, as records Ask can look up and cite (1 Oct: "describe me in one
// word" cited a court story, because his profile was not a source).
test("About you records: his profile boxes in his words, and only what he recorded or tapped", () => {
  const todayKey = "2026-10-01";
  const records = Ask.aboutRecords({
    profile: {profile: {work: "A forensic BI specialist.", files: "QBE pole strikes", matters: "", lookFor: "", other: "Keen on AI tools"}, updatedAt: "2026-10-01T03:20:14Z"},
    dailyBoost: {entries: {"2026-09-29": {feedback: [{headline: "Trucking operator back", section: "interruptions", vote: 1}, {headline: "Crypto flows", section: "markets", vote: -1}]}}},
    decisions: [{asset: "ETH", action: "took", status: "open", createdDate: "2026-07-21", conviction: 4, reason: ""}, {asset: "RTX", status: "closed"}],
    accounts: {accounts: [{name: "QBE"}, {name: "Allianz"}]},
    prefs: {sourceWeights: {Sports: 0.5, Radar: 1}, quietSources: []},
    usage: {days: {"2026-09-30": {page_today: 30, page_evidence: 11, "open_grounding-panel": 5, card_more: 2}, "2026-09-01": {page_help: 99}}},
    goals: {goals: []},
  }, todayKey);
  const byId = Object.fromEntries(records.map((r) => [r.id, r]));
  assert.deepEqual(records.filter((r) => r.source === "Profile").map((r) => r.id), ["profile:work", "profile:files", "profile:other"], "an emptied box is left out");
  assert.equal(byId["profile:other"].detail, "Keen on AI tools"); assert.equal(byId["profile:other"].meta, "About you, saved 2026-10-01"); assert.equal(byId["profile:other"].page, "about");
  assert.equal(byId["activity:votes"].detail, "1 more like this (interruptions 1); 1 less like this (markets 1)");
  assert.equal(byId["activity:calls"].detail, "ETH (took, 2026-07-21, conviction 4/5, no reason recorded)", "a closed call is not open");
  assert.equal(byId["activity:accounts"].detail, "2 accounts: QBE, Allianz");
  assert.equal(byId["activity:priorities"].detail, "Sports: Low; every other source Normal");
  assert.equal(byId["activity:usage"].detail, "Today 30 · Evidence 11 · Your numbers 5", "the last 14 days, pages and Your numbers only");
  assert.ok(!byId["activity:goals"], "no goals, no record");
  const bare = Ask.aboutRecords({}, todayKey);
  assert.deepEqual(bare.map((r) => r.source), ["Profile", "Profile", "Profile", "Profile"], "with nothing saved: the starting profile only, no activity invented");
  assert.equal(bare[0].meta, "About you, the starting profile");
});
test("a question about him reads all of About you; other lookups still need words", () => {
  const index = Core.buildIndex(Object.assign(Ask.askIndexInput(docs, boostCore), {records: Ask.aboutRecords({decisions: docs.decisions, profile: {profile: {other: "Keen on AI tools"}}}, "2026-10-01")}));
  const about = Ask.lookupRecords(index, Ask.cleanPlan({terms: [], sources: ["Profile", "Activity"]}), Core, now);
  assert.ok(about.length >= 5 && about.every((r) => r.source === "Profile" || r.source === "Activity"));
  assert.deepEqual(Ask.lookupRecords(index, Ask.cleanPlan({terms: [], sources: ["Briefing"]}), Core, now), [], "no words, no briefing lookup");
  assert.deepEqual(Ask.lookupRecords(index, Ask.cleanPlan({terms: []}), Core, now), []);
  assert.equal(Ask.lookupRecords(index, Ask.cleanPlan({terms: ["AI tools"], sources: ["Profile"]}), Core, now)[0].id, "profile:other", "words work too");
  const registry = Ask.newRegistry();
  const out = JSON.parse(Ask.lookupOutput(about, registry));
  assert.ok(out.results.some((r) => r.kind === "His own profile (his words, from About you)"));
  assert.ok(out.results.some((r) => r.kind === "What he recorded or tapped in the app (counts and lists, not his words)"));
  const prompt = Ask.buildAskPrompt({question: "describe me in one word", today: "t", accounts: [], web: false});
  assert.match(prompt, /A question about Bob himself .* look up sources Profile and Activity first, with terms empty to read them all/);
  assert.match(prompt, /Never cite a briefing story, news item or report as evidence of who he is\./);
  assert.ok(Ask.SEARCH_TOOL.parameters.properties.sources.items.enum.includes("Profile"));
});

test("a Radar lookup returns the whole card, highest score first, and the prompt says how to ask it", () => {
  const long = "x ".repeat(400).trim();
  const signal = (symbol, score, o) => Object.assign({symbol, score, status: "forming", theme: "AI semis", why: symbol + " holds its averages. " + long,
    entry: 100, stop: 95, target: 110, rr: 2, invalidation: "The idea is off if " + symbol + " closes back below 95."}, o);
  const index = Core.buildIndex(Ask.askIndexInput({radar: {generatedAt: "2026-10-01T00:00:00Z", picks: {taker: ["SOXX"], wildcard: []},
    signals: [signal("AMD", 40), signal("SOXX", 88, {read: {why: "Chips rallied.", wouldBreak: "A close below 95."}})]},
  radarJournal: {byScoreBucket: {"80-100": {n: 2858, excessWinRate: 55.7, avgExcessReturn: 2.23}}},
  briefings: [{id: "b", saved: now, data: {date: "1 Oct 2026", sections: {ai: [{headline: "Chip story", body: long}]}}}]}, boostCore));
  const out = JSON.parse(Ask.lookupOutput(Core.searchPlan(index, {terms: ["radar"], sources: ["Radar"]}, {now}), Ask.newRegistry())).results;
  assert.deepEqual(out.map((r) => r.title), ["Radar overview: today's Taker and Wildcard picks", "SOXX", "AMD"], "the overview, then by score");
  assert.ok(out[0].text.startsWith("Taker picks: SOXX 88. Wildcard picks: none. — By score band: 80-100 (55.7% beat their benchmark, average excess +2.23%): SOXX (Taker)."), "the overview reaches the model whole");
  assert.equal(out[0].kind, "The Radar's overview of today's scan, computed by the app (not AI-written)"); assert.equal(out[1].kind, "A Radar signal (the app's daily market scan)");
  assert.equal(out[1].meta, "Taker pick · forming · score 88");
  assert.ok(out[1].text.length > 450 && out[1].text.length <= 1200, "a Radar record gets the longer clip");
  assert.ok(out[1].text.includes("What would break it: A close below 95."));
  assert.ok(out[1].text.includes("Score band 80-100 record over 2858 past signals: 55.7% beat their benchmark, average excess +2.23%."), "the server reads the journal");
  const story = JSON.parse(Ask.lookupOutput(Core.searchPlan(index, {terms: ["chip story"]}, {now}), Ask.newRegistry())).results[0];
  assert.ok(story.text.length <= 450, "other records keep the short clip");
  const prompt = Ask.buildAskPrompt({question: "What are today's Taker picks?", today: "t", accounts: [], web: false});
  assert.match(prompt, /A question about the Radar .* look up sources Radar; the term "radar" reads today's names, highest score first/);
  assert.ok(prompt.includes("A name is early only when its meta says early.")); assert.match(prompt, /The Radar holds today's scan only/); assert.match(prompt, /never a recommendation/);
  assert.ok(prompt.includes("Its \"Score reason\", score, status, early flag, levels and score-band record are computed from prices and volume"), "the score reason is computed");
  assert.ok(prompt.includes("Its catalyst and its \"Why it's moving\" / \"What would break it\" read are AI-written from news it found: \"the Radar's read says…\", never plain fact"), "the read is AI-written");
  assert.ok(prompt.includes("open with its score, status and pick (from meta). State as a caveat what its record shows against it"));
  assert.ok(prompt.includes("under 50% beat their benchmark, or average excess between -0.25 and +0.25 points, the card's own noise line"), "the band caveat is concrete");
  assert.match(prompt, /never as a forecast/);
  assert.ok(prompt.includes("Its \"Radar overview\" record is computed across the whole scan"), "the model knows the overview");
  assert.ok(prompt.includes("A question about today's picks, several Radar names or the Radar as a whole: build the answer from the Radar overview record and cite it."), "picks answers come from the overview");
  assert.ok(prompt.includes("say plainly which group has no clear edge") && prompt.includes("never open each name with its own status"), "no per-name status");
  assert.ok(prompt.includes("- A question about one Radar name: open with its score"), "the one-name rule is for one name only");
  assert.match(prompt, /never one this answer already covers/);
});

// ── his life data: calendar, commitments, PokerHQ ★ picks, Flights ──
test("life data: the server reads his calendar, commitments, PokerHQ picks and Flights, with computed overviews", () => {
  const life = {core: require("./life-records-core"), calendar: require("./daybook-calendar-core"), flights: require("./flights-core"), review: require("./weekly-review-core")};
  const fare = {id: "b".repeat(20), kind: "advertised-fare", airline: "Philippine Airlines", origin: "MNL", originName: "Manila", destination: "TPE", destinationName: "Taipei",
    currency: "PHP", amount: 16000, tripType: "round-trip", cabin: "Economy", departureDate: "2026-12-21", returnDate: "2026-12-24",
    sourceUrl: "https://www.philippineairlines.com/deals", bookingUrl: "https://www.philippineairlines.com/book", checkedAt: "2026-10-01T01:00:00Z"};
  const lifeDocs = {todayKey: "2026-10-01", now,
    calendarEvents: {uid: "u", items: [{id: "evt-aaaaaaaa", title: "Dentist", start: "2026-10-06", end: "2026-10-06", kind: "personal"}]},
    calendarMeetings: {days: ["21", "22", "23", "24"].map((d) => ({id: "l" + d, title: "0175 - Annual Leave", start: "2026-12-" + d, end: "2026-12-" + d, calendar: "Google"}))},
    review: {weeks: {"2026-09-28": {commitments: [{id: "c-aaaaaa", text: "Walk 30 minutes", area: "health", ticks: ["2026-09-29"]}]}}},
    // PokerHQ stores its values as JSON strings.
    pokerTourneys: {value: JSON.stringify([{date: "2026-10-20", name: "Tuesday Grind", venue: "Okada Manila", buyin: 300, planning: true}, {date: "2026-10-21", name: "Not starred", buyin: 500}])},
    pokerBankroll: {value: JSON.stringify({amount: 76543, rule: 5})},
    pokerSessions: {value: "[]"},
    flights: {asOf: "2026-10-01", offers: [fare]}, flightsSaved: {savedOffers: {}}};
  const input = Ask.askIndexInput(lifeDocs, boostCore, life);
  const ids = input.records.map((r) => r.id);
  ["calendar:overview", "commitments:overview", "poker:overview", "flights:overview", "calendar:manual-evt-aaaaaaaa", "commitments:2026-09-28", "poker:2026-10-20:tuesday-grind"]
    .forEach((id) => assert.ok(ids.includes(id), id));
  assert.ok(!ids.some((id) => /not-starred/.test(id)), "only starred tournaments");
  assert.ok(!JSON.stringify(input.records).includes("76543") && !JSON.stringify(input.records).includes("76,543"), "the bankroll amount never reaches a record");
  assert.deepEqual(Ask.askIndexInput(lifeDocs, boostCore).records.filter((r) => /^(calendar|poker):/.test(r.id)), [], "without the cores, no life records");
  // His Trips (17 Oct 2026): the server passes his booked trips and fare watches through.
  const withTrips = Ask.askIndexInput(Object.assign({}, lifeDocs, {
    tripsBooked: {items: {b1: {destination: "TPE", city: "Taipei", depart: "2026-12-21", ret: "2026-12-24", travellers: 1}}},
    flightsWatch: {items: {w1: {city: "Taipei", airports: ["TPE"], from: "2026-12-01", to: "2026-12-31", minNights: 2, maxNights: 5, target: 17000}}}}), boostCore, life).records;
  const trips = Object.fromEntries(withTrips.filter((r) => r.source === "Trips").map((r) => [r.id, r]));
  assert.deepEqual(Object.keys(trips).sort(), ["trips:booked:b1", "trips:overview", "trips:watch:w1"]);
  assert.ok(trips["trips:watch:w1"].detail.includes("best scouted fare ≈ PHP 16,000") && trips["trips:watch:w1"].detail.includes("at or under your target"), trips["trips:watch:w1"].detail);
  assert.ok(Ask.originOf("Trips", "trips:overview").startsWith("An overview of his Trips computed by the app"));
  // His PSE watchlist and paper picks: closes from radar-ph (read as fx), the paper record as listPicks returns it.
  const withPse = Ask.askIndexInput(Object.assign({}, lifeDocs, {
    fx: {asOf: "2026-10-01", board: [{symbol: "BDO", name: "BDO Unibank", asOf: "2026-09-30", close: 113.5}]},
    pseWatch: {items: {BDO: {addedAt: "2026-09-29T00:00:00Z"}}},
    psePaper: {picks: [{id: "p1", pick: {symbol: "ICT", approach: "quality", horizon: 60, thesis: "Profit up", recordedDay: "2026-09-29"}, outcome: {status: "waiting-entry"}}]}}), boostCore, life).records;
  const pse = Object.fromEntries(withPse.filter((r) => r.source === "PSE").map((r) => [r.id, r]));
  assert.deepEqual(Object.keys(pse).sort(), ["pse:overview", "pse:paper:p1", "pse:watch:bdo"]);
  assert.ok(pse["pse:watch:bdo"].detail.startsWith("close PHP 113.50 on Wed 30 Sep"), pse["pse:watch:bdo"].detail);
  assert.ok(pse["pse:paper:p1"].detail.includes("waiting for its entry close"));
  assert.ok(!Ask.askIndexInput(lifeDocs, boostCore, life).records.some((r) => r.source === "PSE"), "no PSE documents, no PSE records");
  // His health: with the health cores, an overview always exists, so Ask can say Apple Health is not connected yet.
  const healthLife = Object.assign({}, life, {health: require("./health-core"), checkup: require("./checkup-core"), lifestyle: require("./lifestyle-core")});
  const bare = Ask.askIndexInput(lifeDocs, boostCore, healthLife).records.find((r) => r.id === "health:overview");
  assert.ok(bare && bare.body.startsWith("No Apple Health readings have arrived yet"), bare && bare.body);
  const withHealth = Ask.askIndexInput(Object.assign({}, lifeDocs, {healthDays: {days: {"2026-09-30": {steps: 7000, sleepMin: 420, sleepKind: "asleep"}}}}), boostCore, healthLife).records;
  assert.ok(withHealth.some((r) => r.id === "health:day:2026-09-30" && r.detail === "7,000 steps · slept 7h00"));
  assert.ok(Ask.originOf("Health", "health:research:x").startsWith("A health-research summary written for him by AI"), "research is marked AI-written");
  // His Scout tab: the work calendar, his choices and his CPE log, each month computed, times in PHT.
  const Scout = require("./scout-core");
  const webinar = {source: "iia-webinars", organizer: "IIA", title: "Ethics for auditors", url: "https://www.theiia.org/en/e", start: "2026-11-10", end: "2026-11-10",
    time: "12:00", endTime: "13:00", zone: "EST", format: "online", location: "Online", cpeHours: 1};
  const wid = Scout.calendarId(webinar), scoutLife = Object.assign({}, life, {scout: Scout});
  const scoutDocs = Object.assign({}, lifeDocs, {scoutSaved: {items: {}},
    scoutCalendar: {startedOn: "2026-09-20", items: {[wid]: Object.assign({id: wid}, webinar)}, sources: [{id: "iia-webinars", label: "IIA webinars", ok: true}]},
    scoutCpe: {entries: {[wid]: {title: webinar.title, url: webinar.url, date: "2026-11-11", status: "planned", hours: 1, ethics: true, eligible: false, iia: true, organizer: "IIA"}}}});
  const scoutInput = Ask.askIndexInput(scoutDocs, boostCore, scoutLife);
  const scout = Object.fromEntries(scoutInput.records.filter((r) => r.source === "Scout").map((r) => [r.id, r]));
  assert.deepEqual(Object.keys(scout).sort(), ["scout:cal:" + wid, "scout:cpe:" + wid, "scout:month:2026-11", "scout:overview"]);
  assert.ok(scout["scout:cal:" + wid].detail.startsWith("Wed 11 Nov, 01:00–02:00 PHT (12:00 EST on Tue 10 Nov) · IIA · Online · CIA CPE: 1 hour"), scout["scout:cal:" + wid].detail);
  assert.ok(scout["scout:overview"].body.includes("Planned, you tapped Going (1 session, 1 hour of published CPE, 1 on ethics)"), scout["scout:overview"].body);
  assert.ok(!Ask.askIndexInput(lifeDocs, boostCore, scoutLife).records.some((r) => r.source === "Scout"), "no Scout documents, no Scout records");
  assert.ok(Ask.originOf("Scout", "scout:cal:x").startsWith("An event on his Scout work calendar, read straight from the organiser's own listing"));
  assert.ok(Ask.originOf("Scout", "scout:pick:x").includes("its reason is AI-written"), "a shortlist pick's reason is the AI's");
  assert.ok(Ask.originOf("Scout", "scout:cpe:x").startsWith("An entry in his CIA CPE log on Scout"));
  assert.ok(Ask.originOf("Scout", "scout:overview").startsWith("An overview of his Scout tab computed by the app"));
  // "Webinars in November" finds the computed month first, whole, even bounded to the month.
  const scoutOut = JSON.parse(Ask.lookupOutput(Core.searchPlan(Core.buildIndex(scoutInput), {terms: ["webinar", "November"], sources: ["Scout"], since: "2026-11-01", until: "2026-11-30"}, {now}), Ask.newRegistry())).results;
  assert.equal(scoutOut[0].title, "Work calendar, November 2026: webinars and events to join from Manila, and in person overseas");
  assert.equal(scoutOut[0].kind, "A month of his Scout work calendar computed by the app from the organisers' listings (not AI-written)");
  assert.ok(scoutOut[0].text.startsWith("1 event to join from Manila and 0 in person in Australia and New Zealand. — To join from Manila (times PHT): Wed 11 Nov, 01:00–02:00 PHT (12:00 EST on Tue 10 Nov), IIA, \"Ethics for auditors\", CIA CPE: 1 hour, you tapped Going."), scoutOut[0].text);
  assert.ok(scoutOut.some((r) => r.title === "CPE log: Ethics for auditors"), "the CPE entry in November");

  const index = Core.buildIndex(input);
  const registry = Ask.newRegistry();
  const out = JSON.parse(Ask.lookupOutput(Core.searchPlan(index, {terms: ["overview", "leave"], sources: ["Calendar", "Flights"], since: "2026-12-01"}, {now}), registry)).results;
  assert.deepEqual(out.map((r) => r.title).slice(0, 2), ["Calendar overview: your time off, leave, holidays and what is coming up",
    "Flights overview: fares for your time off, cheapest destinations and poker trips"], "overviews are undated, so a date-bounded lookup still finds them");
  assert.equal(out[0].kind, "An overview of his calendar computed by the app: time off, leave and what is coming up (not AI-written)");
  assert.ok(out[0].text.length > 450, "an overview gets the long clip");
  assert.ok(out[0].text.includes("Sat 19 Dec – Thu 24 Dec (December 2026): 6 days off for 4 leave days"), "the overview reaches the model with its figures");
  assert.ok(out.some((r) => r.title === "Annual Leave" && r.kind.startsWith("An entry on his calendar")), "the leave itself, dated in December");
  const flightsText = out.find((r) => r.title.startsWith("Flights overview")).text;
  assert.ok(flightsText.includes("scouted fares inside these dates: Taipei from Manila ≈ PHP 16,000"), "the fare inside his leave");
  assert.ok(Ask.originOf("Poker", "poker:2026-10-20:tuesday-grind").includes("his decision to play"));
  assert.ok(Ask.originOf("Commitments", "commitments:2026-09-28").includes("his words"));
  ["Calendar", "Commitments", "Poker", "Flights"].forEach((s) => assert.ok(Ask.ASK_SOURCES.includes(s) && Ask.SEARCH_TOOL.parameters.properties.sources.items.enum.includes(s), s));
  assert.deepEqual(Ask.cleanPlan({terms: ["leave"], sources: ["Calendar", "Nope"]}).sources, ["Calendar"]);
});

test("the prompt says how to ask about his time and plans, and keeps PokerHQ and fares honest", () => {
  const prompt = Ask.buildAskPrompt({question: "When is my next leave?", today: "t", accounts: [], web: false});
  assert.ok(prompt.includes("look up sources Calendar, Commitments, Poker, Flights and Trips as fits, with the term \"overview\""), "planning lookups start from the overviews");
  assert.ok(prompt.includes("Trips prices are checks, not bookings") && prompt.includes("A trip is booked only when the record says \"Booked trip\""), "a priced trip is not a booking");
  assert.ok(prompt.includes("never call a day free or say he has nothing on"), "the calendar is not every appointment");
  assert.ok(prompt.includes("follow his focus order as the overview states it (money, then work, then health, then poker)"));
  assert.ok(prompt.includes("a grade (target, stretch, skip) is only PokerHQ's check of a buy-in against his bankroll rule") && prompt.includes("never state or guess it"));
  assert.ok(prompt.includes("never that a seat is available at that price"));
  assert.ok(prompt.includes("\"you committed to…\""), "commitments are his words");
  assert.match(Ask.SEARCH_TOOL.description, /his calendar \(events, leave, holidays\), weekly commitments, PokerHQ ★ picks, Flights \(the fare scout\) and Trips/);
  assert.ok(Ask.SEARCH_TOOL.parameters.properties.sources.items.enum.includes("Trips"), "Trips can be asked for by name");
  assert.ok(Ask.SEARCH_TOOL.parameters.properties.sources.items.enum.includes("PSE") && Ask.SEARCH_TOOL.description.includes("PSE watchlist and paper picks"));
  assert.ok(prompt.includes("A close is a completed PSE session on the date given, never a live price") && prompt.includes("never tell him to buy, sell or hold"), "PSE answers report, never advise");
  assert.ok(prompt.includes("an association is never a cause") && prompt.includes("Never diagnose or advise treatment"), "health answers stay within the records");
  assert.ok(Ask.SEARCH_TOOL.parameters.properties.sources.items.enum.includes("Health"));
  assert.ok(prompt.includes("look up source Scout with the term \"overview\"") && prompt.includes("More like this is not a save") && prompt.includes("so give the Manila date"), "Scout answers start from the overview and keep his taps apart");
  assert.ok(Ask.SEARCH_TOOL.parameters.properties.sources.items.enum.includes("Scout") && Ask.SEARCH_TOOL.description.includes("his CIA CPE log"));
});

test("refs written together are split, so each is kept, listed and checked", () => {
  const registry = Ask.newRegistry();
  Ask.lookupOutput([{id: "a", source: "Poker", title: "Tuesday Grind", detail: "PHP 300"}, {id: "b", source: "Poker", title: "Saturday Survivor", detail: "PHP 3,000"}], registry);
  const clean = Ask.cleanAnswer({answer: "From PHP 300 to PHP 3,000 [S1, S2]. Graded target [S2; S1]. Unknown [S1, S9]."}, registry, [], false, "q");
  assert.equal(clean.answer, "From PHP 300 to PHP 3,000 [S1] [S2]. Graded target [S2] [S1]. Unknown [S1].");
  assert.deepEqual(clean.sources.map((s) => s.ref), ["S1", "S2"], "both refs are listed");
  assert.equal(Ask.splitRefs("[W1,W2] and [S3 and S4]"), "[W1] [W2] and [S3] [S4]");
  const review = Ask.reviewAnswer(JSON.stringify({answer: "Two picks [S1, S2].", not_found: "", follow_ups: []}), {question: "What poker have I starred?", registry, searched: [], web: false});
  assert.deepEqual(review.problems, [], "a combined ref is not a problem once split");
  const prompt = Ask.buildAskPrompt({question: "q", today: "t", accounts: [], web: false});
  assert.ok(prompt.includes("Each ref goes in its own brackets: [S1] [S2], never [S1, S2]."));
  assert.ok(prompt.includes("the overview's ideas from his records") && prompt.includes("never round to a month's start or end"));
});

// ── strict correctness: figures and dates must be in the returned records ──
test("every figure and date in an answer must be stated by a returned record, or be marked as calculated", () => {
  const registry = Ask.newRegistry();
  Ask.lookupOutput([{id: "poker:overview", source: "Poker", title: "Poker overview", detail: "12 upcoming ★ picks, PHP 30,300 in buy-ins.",
    body: "Oct 2026: 11 events, Tue 13 Oct – Thu 29 Oct, PHP 15,300. Scout checked 2026-10-11. Leave Mon 21 Dec – Thu 24 Dec. Band record 55.7% beat."},
  {id: "calendar:x", source: "Calendar", title: "Dentist", detail: "Tue 20 Oct at 09:30", saved: Date.parse("2026-10-20T00:00:00Z")}], registry);
  const extra = ["Sunday 11 October 2026 (2026-10-11)"];
  const trace = (answer) => Ask.untracedFigures(answer, registry, extra);
  assert.deepEqual(trace("You starred 12 picks, PHP 30,300 in all [S1]. October runs Tue 13 Oct to Thu 29 Oct, PHP 15,300 [S1]. 55.7% beat [S1]."), [], "all stated");
  assert.deepEqual(trace("October runs from Tue 13 Oct to Sat 31 Oct [S1]."), ["31 Oct"], "a date no record states");
  assert.deepEqual(trace("Ten of them come to PHP 12,500 [S1]. That is 61%."), ["PHP 12,500", "61%"], "an unlabelled sum and a percentage");
  assert.deepEqual(trace("Ten of them come to PHP 12,500, calculated from their buy-ins, ending 30 Nov [S1]."), ["30 Nov"], "a calculated sentence keeps its numbers, not its dates");
  assert.deepEqual(trace("Your leave runs Mon 21 to Thu 24 Dec [S1], the dentist is at 09:30 on 20 Oct [S2], checked on 11 Oct, today 11 October 2026."), [],
    "a range in one month, an ISO date in a record, a time, and today's date");
  assert.deepEqual(trace("Your leave runs Mon 22 to Thu 24 Dec [S1]."), ["22 to Thu 24 Dec"], "a range with a wrong end");
  assert.deepEqual(trace("Picks 89, 88 and 76 [S1]."), ["89", "88", "76"], "no trailing comma in a flagged figure");
  assert.deepEqual(trace("You have 3 open calls and ten picks [S1]."), [], "small counts and words are left alone");

  const clean = Ask.cleanAnswer({answer: "October ends Sat 31 Oct [S1]."}, registry, [], false, "q", extra);
  assert.deepEqual(clean.unverified, ["31 Oct"]);
  assert.equal(Ask.cleanAnswer({answer: "October ends Sat 31 Oct [S1]."}, registry, [], true, "q", extra).unverified, undefined, "a web answer is not traced");
  assert.equal(Ask.cleanAnswer({answer: "October runs to Thu 29 Oct [S1]."}, registry, [], false, "q", extra).unverified, undefined, "nothing untraced, no field");
});

test("an untraced figure gets one correction; if it survives, the answer is kept with it listed, while other problems still fail", async () => {
  const registry = Ask.newRegistry();
  Ask.lookupOutput([{id: "o", source: "Poker", title: "Poker overview", detail: "11 events, Tue 13 Oct – Thu 29 Oct, PHP 15,300."}], registry);
  const reply = (answer) => JSON.stringify({answer, not_found: "", follow_ups: [], web_sources: []});
  const context = {question: "What poker have I starred?", registry, searched: [], web: false, extra: []};
  let prompt = "";
  const fixed = await Ask.refineAnswer({...context, raw: reply("They run to Sat 31 Oct [S1]."), revise: async (p) => { prompt = p; return reply("They run to Thu 29 Oct [S1]."); }});
  assert.match(prompt, /These figures are not in the records the lookups returned: 31 Oct\. Remove each one/);
  assert.match(prompt, /put the word "calculated" in that sentence/);
  assert.equal(JSON.parse(fixed).answer, "They run to Thu 29 Oct [S1].");
  const kept = await Ask.refineAnswer({...context, raw: reply("They run to Sat 31 Oct [S1]."), revise: async () => reply("They still run to Sat 31 Oct [S1].")});
  assert.deepEqual(Ask.cleanAnswer(JSON.parse(kept), registry, [], false, context.question, []).unverified, ["31 Oct"], "kept, and listed under the answer");
  await assert.rejects(Ask.refineAnswer({...context, question: "In one sentence, what poker have I starred?", raw: reply("One [S1]. Two [S1]."), revise: async () => reply("Still one [S1]. Still two [S1].")}),
    /did not meet your requested format/, "a format problem still fails after one correction");
});
