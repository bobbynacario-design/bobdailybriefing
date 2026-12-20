"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {buildEvidence, verifyGrounding, searchUrls, urlKey} = require("./briefing-evidence");

const NOW = Date.parse("2026-08-29T01:00:00.000Z");

function item(over) {
  return Object.assign({
    title: "A story", url: "https://news.example/a", summary: "Summary.",
    source: "insuranceNEWS.com.au", section: "Daily",
    publishedAt: "2026-08-28T00:00:00.000Z", score: 40, tier: "context",
  }, over || {});
}

function newsDoc(over) {
  return Object.assign({
    date: "2026-08-29",
    generatedAt: "2026-08-29T00:52:53.218Z",
    counts: {feeds: 9, feedsOk: 9, fetched: 204, unique: 102, kept: 40},
    items: [item()],
  }, over || {});
}

// ── buildEvidence ──

test("returns null when there is no news doc at all", () => {
  assert.equal(buildEvidence(null, {now: NOW}), null);
});

test("refuses a doc older than the staleness limit, and says so", () => {
  const out = buildEvidence(newsDoc({generatedAt: "2026-08-20T00:00:00.000Z"}), {now: NOW});
  assert.equal(out.unavailable, "stale");
  assert.equal(out.ageDays, 9);
});

test("a doc a day old is still usable", () => {
  const out = buildEvidence(newsDoc({generatedAt: "2026-08-28T01:00:00.000Z"}), {now: NOW});
  assert.equal(out.unavailable, undefined);
  assert.equal(out.ageDays, 1);
});

test("reports an empty doc rather than producing an empty block", () => {
  const out = buildEvidence(newsDoc({items: []}), {now: NOW});
  assert.equal(out.unavailable, "empty");
});

test("items without a url or without a title cannot be grounded on and are excluded", () => {
  const out = buildEvidence(newsDoc({items: [
    item({url: "", title: "No link"}),
    item({url: "https://news.example/b", title: ""}),
    item({url: "https://news.example/c", title: "Usable"}),
  ]}), {now: NOW});
  assert.equal(out.itemCount, 1);
  assert.equal(out.items[0].title, "Usable");
  assert.equal(out.poolCount, 3, "pool still reports what the day actually held");
});

test("core-tier stories are offered ahead of higher-scoring trade stories", () => {
  const out = buildEvidence(newsDoc({items: [
    item({url: "https://news.example/trade", title: "Trade", tier: "trade", score: 99}),
    item({url: "https://news.example/core", title: "Core", tier: "core", score: 10}),
  ]}), {now: NOW});
  assert.deepEqual(out.items.map((i) => i.title), ["Core", "Trade"]);
});

// 20 Dec 2026: 7 of the 14 places went to stories already run; 14 Dec: 8.
test("stories recent briefings ran are left out before the places are filled", () => {
  const items = [1, 2, 3, 4].map((i) => item({url: "https://www.news.example/story-" + i + "/?utm_source=rss", title: "Story " + i, score: 90 - i}));
  const recent = {links: ["news.example/story-1"], titles: ["insurers lift power pole reserves"]};
  items[2].title = "Insurers lift power-pole reserves";
  const out = buildEvidence(newsDoc({items}), {now: NOW, maxItems: 2, recent});
  assert.deepEqual(out.items.map((i) => i.title), ["Story 2", "Story 4"], "one by its link, one by its headline; the next fresh story takes the place");
  assert.equal(out.givenCount, 2);
  assert.equal(out.poolCount, 4, "the pool is still the whole feed");
  assert.ok(!/Story 1|reserves/.test(out.block));
});

test("a given story does not hold one of the beat places", () => {
  const beat = (n) => item({url: "https://ena.example/" + n, title: "Network " + n, tier: "context", lane: "beats", beat: "network", beatHit: true, score: 50 - n});
  const trade = [1, 2, 3].map((i) => item({url: "https://news.example/t" + i, title: "Trade " + i, tier: "core", score: 90}));
  const out = buildEvidence(newsDoc({items: trade.concat([1, 2, 3, 4].map(beat))}), {now: NOW, maxItems: 4, recent: {links: ["ena.example/1"], titles: []}});
  assert.deepEqual(out.items.map((i) => i.title).filter((t) => /Network/.test(t)), ["Network 2", "Network 3", "Network 4"]);
});

test("a feed with nothing new is offered as it was, not left empty", () => {
  const items = [1, 2].map((i) => item({url: "https://news.example/" + i, title: "Story " + i}));
  const out = buildEvidence(newsDoc({items}), {now: NOW, recent: {links: ["news.example/1", "news.example/2"], titles: []}});
  assert.equal(out.itemCount, 2);
  assert.equal(out.givenCount, 2);
  assert.equal(buildEvidence(newsDoc({items}), {now: NOW}).givenCount, 0, "no record, nothing left out");
});

test("the offer is capped and numbered from one", () => {
  const many = [];
  for (let i = 0; i < 30; i++) many.push(item({url: "https://news.example/" + i}));
  const out = buildEvidence(newsDoc({items: many}), {now: NOW, maxItems: 5});
  assert.equal(out.itemCount, 5);
  assert.equal(out.poolCount, 30);
  assert.equal(out.items[0].n, 1);
  assert.equal(out.items[4].n, 5);
});

test("the block carries the exact headline, publisher and url", () => {
  const out = buildEvidence(newsDoc({items: [item({
    title: "Claims intermediaries under ASIC watch",
    url: "https://www.insurancenews.com.au/regulatory-government/claims-intermediaries",
    source: "insuranceNEWS.com.au",
  })]}), {now: NOW});
  assert.match(out.block, /\[1\] Claims intermediaries under ASIC watch/);
  assert.match(out.block, /publisher: insuranceNEWS\.com\.au/);
  assert.match(out.block, /url: https:\/\/www\.insurancenews\.com\.au\/regulatory-government\/claims-intermediaries/);
});

test("the block names how many feeds were reached, so a degraded day is visible in the prompt", () => {
  const out = buildEvidence(newsDoc({counts: {feeds: 9, feedsOk: 6}}), {now: NOW});
  assert.match(out.block, /fetched from 6 of 9 named trade feeds/);
});

test("publishers are listed once each", () => {
  const out = buildEvidence(newsDoc({items: [
    item({url: "https://a/1", source: "insuranceNEWS.com.au"}),
    item({url: "https://a/2", source: "insuranceNEWS.com.au"}),
    item({url: "https://a/3", source: "Insurance Business AU"}),
  ]}), {now: NOW});
  assert.deepEqual(out.sources, ["insuranceNEWS.com.au", "Insurance Business AU"]);
});

test("an undated item is labelled undated, never given a date", () => {
  const out = buildEvidence(newsDoc({items: [item({publishedAt: null})]}), {now: NOW});
  assert.match(out.block, /published: undated/);
});

// ── verifyGrounding ──

function evidenceFor(urls) {
  return buildEvidence(newsDoc({
    items: urls.map((u, i) => item({url: u, title: "Story " + i})),
  }), {now: NOW});
}

function briefingWith(stories, section) {
  const sections = {global: [{headline: "G", url: "https://elsewhere/x"}]};
  sections[section || "insurance"] = stories;
  return {sections};
}

test("a supplied url is accepted and marked grounded", () => {
  const evidence = evidenceFor(["https://news.example/real"]);
  const out = verifyGrounding(briefingWith([{headline: "H", url: "https://news.example/real"}]), evidence);
  assert.equal(out.stats.grounded, 1);
  assert.equal(out.stats.unmatched, 0);
  assert.equal(out.briefing.sections.insurance[0].grounded, true);
});

test("a url differing only by tracking params, www or a trailing slash still matches, and is canonicalized", () => {
  const evidence = evidenceFor(["https://www.insurancenews.com.au/a/b"]);
  const out = verifyGrounding(
    briefingWith([{headline: "H", url: "http://insurancenews.com.au/a/b/?utm_source=x#top"}]), evidence);
  assert.equal(out.stats.grounded, 1);
  assert.equal(out.briefing.sections.insurance[0].url, "https://www.insurancenews.com.au/a/b",
    "stored url is the fetched one, not the model's rendering of it");
});

test("a url that was never supplied loses the link but keeps the story", () => {
  const evidence = evidenceFor(["https://news.example/real"]);
  const out = verifyGrounding(
    briefingWith([{headline: "Plausible headline", body: "Body.", url: "https://news.example/invented"}]), evidence);
  const story = out.briefing.sections.insurance[0];
  assert.equal(story.url, undefined, "the citation is withdrawn");
  assert.equal(story.headline, "Plausible headline", "the content is not");
  assert.equal(story.body, "Body.");
  assert.equal(story.grounded, false);
  assert.equal(out.stats.unmatched, 1);
});

test("a story with no url is ungrounded but is not counted as an unmatched citation", () => {
  const evidence = evidenceFor(["https://news.example/real"]);
  const out = verifyGrounding(briefingWith([{headline: "H"}]), evidence);
  assert.equal(out.stats.ungrounded, 1);
  assert.equal(out.stats.unmatched, 0);
});

test("a missing publisher is filled in from the matched story", () => {
  const evidence = evidenceFor(["https://news.example/real"]);
  const out = verifyGrounding(briefingWith([{headline: "H", url: "https://news.example/real"}]), evidence);
  assert.equal(out.briefing.sections.insurance[0].source, "insuranceNEWS.com.au");
});

test("only the named sections are checked; the rest of the briefing is untouched", () => {
  const evidence = evidenceFor(["https://news.example/real"]);
  const out = verifyGrounding(briefingWith([{headline: "H", url: "https://news.example/real"}]), evidence);
  assert.equal(out.briefing.sections.global[0].url, "https://elsewhere/x");
  assert.equal(out.briefing.sections.global[0].grounded, undefined);
});

test("interruptions is checked alongside insurance by default", () => {
  const evidence = evidenceFor(["https://news.example/real"]);
  const out = verifyGrounding(
    briefingWith([{headline: "H", url: "https://news.example/nope"}], "interruptions"), evidence);
  assert.equal(out.stats.bySection.interruptions.unmatched, 1);
  assert.equal(out.stats.bySection.insurance.grounded, 0);
});

test("with no evidence every citation is unmatched rather than trusted by default", () => {
  const out = verifyGrounding(briefingWith([{headline: "H", url: "https://anything/at/all"}]), null);
  assert.equal(out.stats.grounded, 0);
  assert.equal(out.stats.unmatched, 1);
  assert.equal(out.briefing.sections.insurance[0].url, undefined);
});

test("a malformed briefing is returned unchanged instead of throwing", () => {
  assert.doesNotThrow(() => verifyGrounding(null, null));
  assert.doesNotThrow(() => verifyGrounding({}, null));
  assert.doesNotThrow(() => verifyGrounding({sections: {insurance: [null, "x", 7]}}, null));
});

test("urlKey normalizes the ways a url is usually restated", () => {
  const canonical = "insurancenews.com.au/a/b";
  assert.equal(urlKey("https://www.insurancenews.com.au/a/b"), canonical);
  assert.equal(urlKey("HTTP://InsuranceNews.com.au/a/b/"), canonical);
  assert.equal(urlKey("https://insurancenews.com.au/a/b?utm=1#frag"), canonical);
  assert.equal(urlKey(""), "");
  assert.equal(urlKey(null), "");
});

// ── searchUrls + search-checked links ──

function reply() {
  return {output: [
    {type: "web_search_call", action: {type: "search", sources: [
      {type: "url", url: "https://www.reuters.com/world/port-closed/"},
      {type: "url", url: "https://www.bworldonline.com/bsp-holds?utm_source=x"},
      {type: "api", name: "oai-finance"},
      {type: "url", url: "https://reuters.com/world/port-closed"},
    ]}},
    {type: "message", content: [{type: "output_text", text: "{}", annotations: [
      {type: "url_citation", url: "https://techcrunch.com/ai-model", title: "T", start_index: 0, end_index: 1},
      {type: "file_citation", file_id: "f"},
    ]}]},
    null, "junk",
  ]};
}

test("searchUrls collects every searched page and citation once, and nothing that is not a web page", () => {
  assert.deepEqual(searchUrls(reply()), [
    "https://www.reuters.com/world/port-closed/",
    "https://www.bworldonline.com/bsp-holds?utm_source=x",
    "https://techcrunch.com/ai-model",
  ]);
  assert.deepEqual(searchUrls(null), []);
  assert.deepEqual(searchUrls({output: "nope"}), []);
});

test("with searched pages, open sections keep matching links and lose the rest", () => {
  const briefing = {sections: {
    global: [{headline: "A", url: "https://reuters.com/world/port-closed"}, {headline: "B", url: "https://made-up.example/story"}, {headline: "C"}],
    ph: [{headline: "D", url: "http://bworldonline.com/bsp-holds/"}],
    insurance: [], interruptions: [],
  }};
  const out = verifyGrounding(briefing, null, undefined, searchUrls(reply()));
  const [a, b, c] = out.briefing.sections.global;
  assert.equal(a.url, "https://www.reuters.com/world/port-closed/", "canonicalized to the searched string");
  assert.equal(a.grounded, true); assert.equal(a.groundedBy, "search");
  assert.equal(b.url, undefined); assert.equal(b.grounded, false);
  assert.deepEqual(c, {headline: "C"}, "a story without a link is left exactly as it came");
  assert.equal(out.briefing.sections.ph[0].url, "https://www.bworldonline.com/bsp-holds?utm_source=x");
  assert.equal(out.stats.links.searched, 3);
  assert.equal(out.stats.links.verified, 2);
  assert.equal(out.stats.links.removed, 1);
  assert.deepEqual(out.stats.links.bySection.global, {verified: 1, removed: 1});
});

test("on a grounded day insurance stays closed to the list, while interruptions may use a searched page", () => {
  const evidence = evidenceFor(["https://news.example/real"]);
  const briefing = {sections: {
    insurance: [{headline: "I", url: "https://reuters.com/world/port-closed"}, {headline: "J", url: "https://news.example/real"}],
    interruptions: [{headline: "P", url: "https://reuters.com/world/port-closed"}],
  }};
  const out = verifyGrounding(briefing, evidence, undefined, searchUrls(reply()));
  assert.equal(out.briefing.sections.insurance[0].url, undefined, "a search result is not the supplied list");
  assert.equal(out.briefing.sections.insurance[1].groundedBy, "feed");
  assert.equal(out.briefing.sections.interruptions[0].groundedBy, "search");
  assert.equal(out.stats.grounded, 1, "feed grounding counts only feed matches");
  assert.equal(out.stats.bySection.insurance.unmatched, 1);
  assert.equal(out.stats.links.verified, 1);
});

test("on an ungrounded day insurance links are checked against the search instead", () => {
  const briefing = {sections: {insurance: [{headline: "I", url: "https://reuters.com/world/port-closed"}]}};
  const out = verifyGrounding(briefing, {unavailable: "stale"}, undefined, searchUrls(reply()));
  assert.equal(out.briefing.sections.insurance[0].groundedBy, "search");
  assert.equal(verifyGrounding({sections: {insurance: [{headline: "I", url: "https://reuters.com/world/port-closed"}]}}, {unavailable: "stale"}).briefing.sections.insurance[0].url, undefined, "without searched pages nothing is trusted");
});

test("a feed url used in an open section is accepted as a feed link", () => {
  const evidence = evidenceFor(["https://news.example/real"]);
  const out = verifyGrounding({sections: {global: [{headline: "G", url: "https://news.example/real?ref=x"}]}}, evidence, undefined, []);
  assert.equal(out.briefing.sections.global[0].url, "https://news.example/real");
  assert.equal(out.briefing.sections.global[0].groundedBy, "feed");
});

test("up to three network or trucking stories with a keyword hit are offered alongside the insurance press", () => {
  const insurance = Array.from({length: 20}, (_, i) => item({title: "Insurance story " + i, url: "https://news.example/i" + i, score: 60 - i, tier: "core"}));
  const beats = [
    item({title: "Linesworker agreement lifts network costs", url: "https://esd.example/1", score: 25, tier: "core", lane: "beats", source: "Energy Source & Distribution"}),
    item({title: "Fuel tax relief backed by truckies", url: "https://ata.example/1", score: 22, tier: "context", lane: "beats"}),
    item({title: "Heavy vehicle parts shortage worsens", url: "https://ata.example/2", score: 21, tier: "core", lane: "beats"}),
    item({title: "NHVR rest area survey", url: "https://nhvr.example/1", score: 20, tier: "context", lane: "beats"}),
    item({title: "Driver of the year", url: "https://tb.example/1", score: 30, tier: "general", lane: "beats"}),
  ];
  const out = buildEvidence(newsDoc({items: insurance.concat(beats)}), {now: NOW});
  assert.equal(out.items.length, 14);
  const offered = out.items.map((i) => i.title);
  assert.deepEqual(offered.filter((t) => !/^Insurance story/.test(t)).sort(),
    ["Fuel tax relief backed by truckies", "Heavy vehicle parts shortage worsens", "Linesworker agreement lifts network costs"], "three beats with a keyword hit; no fluff");
  assert.equal(offered.filter((t) => /^Insurance story/.test(t)).length, 11);
  assert.match(out.block, /^VERIFIED AUSTRALIAN INSURANCE, NETWORK AND TRUCKING STORIES FETCHED TODAY/);
});

// 4-6 Oct 2026: "prime mover" trucking stories are core and every network story
// was context, so on tier alone trucking took all three places.
test("the beat places go to each beat in turn, network first, so trucking cannot take them all", () => {
  const insurance = Array.from({length: 20}, (_, i) => item({title: "Insurance story " + i, url: "https://news.example/i" + i, score: 60 - i, tier: "core"}));
  const beats = [
    item({title: "Prime mover auction", url: "https://tb.example/1", score: 25, tier: "core", lane: "beats", beat: "trucking"}),
    item({title: "Prime mover road test", url: "https://tb.example/2", score: 21, tier: "core", lane: "beats", beat: "trucking"}),
    item({title: "Heavy vehicle forum", url: "https://nhvr.example/1", score: 23, tier: "context", lane: "beats", beat: "trucking"}),
    item({title: "Powerlink appoints Zinfra for transmission works", url: "https://esd.example/1", score: 20, tier: "context", lane: "beats", beat: "network"}),
    item({title: "Ausgrid outage review", url: "https://renew.example/1", score: 18, tier: "context", lane: "beats", beat: "network"}),
  ];
  const offered = buildEvidence(newsDoc({items: insurance.concat(beats)}), {now: NOW}).items.map((i) => i.title).filter((t) => !/^Insurance story/.test(t)).sort();
  assert.deepEqual(offered, ["Ausgrid outage review", "Powerlink appoints Zinfra for transmission works", "Prime mover auction"]);
  // A doc written before items carried a beat keeps the old top-by-rank.
  const old = beats.map((b) => Object.assign({}, b, {beat: undefined}));
  const oldOffered = buildEvidence(newsDoc({items: insurance.concat(old)}), {now: NOW}).items.map((i) => i.title).filter((t) => !/^Insurance story/.test(t)).sort();
  assert.deepEqual(oldOffered, ["Heavy vehicle forum", "Prime mover auction", "Prime mover road test"]);
  // A story the feed marked as missing its own beat's terms gets no beat place.
  const marked = beats.map((b) => Object.assign({}, b, {beatHit: b.title !== "Ausgrid outage review"}));
  const markedOffered = buildEvidence(newsDoc({items: insurance.concat(marked)}), {now: NOW}).items.map((i) => i.title).filter((t) => !/^Insurance story/.test(t)).sort();
  assert.deepEqual(markedOffered, ["Powerlink appoints Zinfra for transmission works", "Prime mover auction", "Prime mover road test"]);
});
