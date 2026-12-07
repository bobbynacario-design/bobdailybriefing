import {test} from 'node:test';
import assert from 'node:assert/strict';
import './story-runs-core.js';
const R = globalThis.StoryRunsCore;

const day = (date, sections) => ({key: date, saved: Date.parse(date), data: {date, sections}});

test('Day N: stories run by briefings in a row, matched by wording or by link', () => {
  const current = {date: 'Friday, September 25, 2026', sections: {
    interruptions: [{headline: 'Botany port strike enters third day', url: 'https://lloydslist.com/day3'}],
    insurance: [{headline: 'Insurer lifts BI reserves after flood', url: 'https://insurancenews.com.au/reserves?utm=x'}, {headline: 'APRA consults on claims handling'}],
    watch: [{headline: 'Port strike halts Botany terminal'}]
  }};
  const history = [
    day('Thursday, September 24, 2026', {interruptions: [{headline: 'Port strike halts Botany terminal'}], insurance: [{headline: 'Flood reserves rise at two insurers', url: 'https://insurancenews.com.au/reserves'}]}),
    day('Wednesday, September 23, 2026', {interruptions: [{headline: 'Stevedores plan Botany port strike'}]}),
    day('Monday, September 21, 2026', {insurance: [{headline: 'APRA consults on claims handling'}]}),
    day('Friday, September 25, 2026', {insurance: [{headline: 'Same-day earlier version', url: 'https://x.example/a'}]}),
    day('Saturday, September 26, 2026', {insurance: [{headline: 'APRA consults on claims handling'}]})
  ];
  const runs = R.storyRuns(current, history);
  assert.equal(runs['interruptions:0'].days, 3, 'reworded headline matched on wording, two briefings back');
  assert.deepEqual(runs['interruptions:0'].seen, ['Thursday, September 24, 2026', 'Wednesday, September 23, 2026']);
  assert.equal(runs['insurance:0'].days, 2, 'matched by link although the headline changed');
  assert.equal(runs['insurance:1'].days, 1, 'not in the previous briefing');
  assert.equal(runs['watch:0'], undefined, 'the watch item is not a story card');
  assert.deepEqual(R.storyRuns(current, []), {}, 'nothing to compare: nothing marked');
  assert.equal(R.sameStory({headline: 'Claims inflation rises'}, {headline: 'Claims backlog grows'}), false, 'one shared word is not the same story');
  assert.deepEqual(R.badge(runs['interruptions:0']), {text: 'Day 3', kind: 'run', title: 'Also in: Thursday, September 24, 2026 · Wednesday, September 23, 2026'});
});

test('Seen: back after a gap inside two weeks, badged with the day it was last in', () => {
  // The real repeat of 26 Nov 2026: word for word, nine days after 17 Nov.
  const story = {headline: 'Cyclone pool data sheds light on small claim costs', body: 'ARPC data on cyclone-pool claims highlights how low-level cyclone damage still produces material household financial impacts. The article points to small-claim cost build-up and resilience as the high-risk season begins.'};
  const earlier = {headline: 'Cyclone pool data sheds light on small claim costs', body: 'ARPC data has put low-level cyclone damage and household out-of-pocket exposure back on the agenda as the high-risk season begins. The issue is not just large catastrophe losses; frequent small repairs, excesses and resilience gaps can determine whether insureds recover economically.'};
  const current = {date: 'Thursday, November 26, 2026', sections: {insurance: [story]}};
  const history = [
    day('Wednesday, November 25, 2026', {insurance: [{headline: 'Insurer outage review widens'}]}),
    day('Tuesday, November 17, 2026', {insurance: [earlier]}),
    day('Friday, November 13, 2026', {insurance: [earlier]})
  ];
  const run = R.storyRuns(current, history)['insurance:0'];
  assert.equal(run.days, 1, 'not yesterday, so not Day 2');
  assert.deepEqual(run.mentions.map(m => m.label), ['Tuesday, November 17, 2026', 'Friday, November 13, 2026']);
  assert.deepEqual(R.badge(run), {text: 'Seen 17 Nov', kind: 'seen', title: 'Not in the previous briefing; in: Tuesday, November 17, 2026 · Friday, November 13, 2026'});
  const line = R.seenLine(run, story);
  assert.equal(line.text, 'In your briefing Tue 17 Nov, Fri 13 Nov, with the same headline. No new figures since then.');
  // 15 days back is outside the window.
  const far = R.storyRuns({date: 'Thursday, November 26, 2026', sections: {insurance: [story]}}, [day('Wednesday, November 25, 2026', {}), day('Wednesday, November 11, 2026', {insurance: [earlier]})]);
  assert.deepEqual(far['insurance:0'].mentions.map(m => m.label), [], '15 days back is not seen');
  assert.equal(R.badge(far['insurance:0']).text, 'New');
  const edge = R.storyRuns({date: 'Thursday, November 26, 2026', sections: {insurance: [story]}}, [day('Wednesday, November 25, 2026', {}), day('Thursday, November 12, 2026', {insurance: [earlier]})]);
  assert.equal(edge['insurance:0'].mentions.length, 1, 'exactly 14 days back is seen');
});

test('Seen: a shared link alone counts only day to day, and "Update:" is not a word', () => {
  // AEMO's outage list: two different outages under one link, 24 and 27 Nov 2026.
  const link = 'https://aemo.com.au/en/energy-systems/electricity/national-electricity-market-nem/system-operations/network-outages';
  const current = {date: 'Friday, November 27, 2026', sections: {interruptions: [{headline: 'AEMO lists Hazelwood–South Morang 500 kV outage for next week', url: link}],
    ai: [{headline: 'Update: OpenAI puts GPT-6.2 Astra and Sol in the API'}]}};
  const history = [
    day('Thursday, November 26, 2026', {}),
    day('Tuesday, November 24, 2026', {interruptions: [{headline: 'AEMO lists another Koorangie-Wemen outage for today', url: link}]}),
    day('Sunday, November 22, 2026', {ai: [{headline: 'OpenAI adds GPT-6.2 Astra and Sol to enterprise workspaces'}]})
  ];
  const runs = R.storyRuns(current, history);
  assert.equal(runs['interruptions:0'].mentions.length, 0, 'same link, different outage: not seen');
  assert.equal(runs['ai:0'].mentions.length, 1, 'the Update: re-run is matched to the first report');
  assert.ok(!R.words('Update: Visayas grid stays tight').includes('update'));
  // Day to day the link still makes it Day 2, and that briefing is a mention.
  const dayToDay = R.storyRuns({date: 'Wednesday, November 25, 2026', sections: {interruptions: [{headline: 'AEMO lists Hazelwood outage', url: link}]}}, [history[1]]);
  assert.equal(dayToDay['interruptions:0'].days, 2);
  assert.equal(dayToDay['interruptions:0'].mentions.length, 1);
});

test('figures: amounts, percentages and quantities; never years, dates or small counts', () => {
  const text = (list) => R.figures(list).map(f => f.text);
  assert.deepEqual(text('NGCP placed the Visayas grid under yellow alert from 5 p.m. to 8 p.m. on November 21, with 675.7 MW unavailable. GMA reported supply of 2,543 MW against peak demand of 2,427 MW.'),
    ['675.7 MW', '2,543 MW', '2,427 MW']);
  assert.deepEqual(text('The Bangko Sentral projected November headline inflation at 7.2–8.2%, for October 28-29 and the 24-hour action in 2026.'), ['7.2–8.2%']);
  assert.deepEqual(text('Diesel up by ₱1.20 per litre, gasoline down P0.30, 56 days of diesel, more than 6,000 personnel, US$4.5 billion and 7 per cent.'),
    ['₱1.20', 'P0.30', '56 days', '6,000', 'US$4.5 billion', '7 per cent']);
  assert.deepEqual(R.figureChange('Diesel rises P1.20 a litre; 56 days of diesel', 'Diesel rises by ₱1.20 per litre with 56 days in stock'), {added: [], gone: []}, '₱ and P, day and days are the same figure');
});

test('figures keep their scale, and a rounded headline figure is the exact one in the body', () => {
  const text = (list) => R.figures(list).map(f => f.text);
  // Read as "$3" and "P2" before 7 Dec 2026.
  assert.deepEqual(text('Meralco customers to get nearly P2B in refunds; a $5m grant, 50k fans, A$1.2 tn, a 5m wall, 120 km'),
    ['P2B', '$5m', '50k', 'A$1.2 tn', '5m', '120 km']);
  assert.deepEqual(R.figureChange('Grant of $5m and $3bn', 'Grant of $5 million and $3 billion'), {added: [], gone: []}, 'm and million, bn and billion are one figure after a currency');
  assert.deepEqual(R.figureChange('A 5m wall', 'A 5 million wall'), {added: ['5m'], gone: ['5 million']}, 'a bare m may be metres');
  // The real 6 Dec 2026 line said "New figures: $3." for the Perils storms bill.
  const now = {headline: 'Perils’ final November 2025 storms bill tops $3b', body: 'PERILS has set its final industry loss for the November 2025 storms at $3.13 billion.'};
  const then = {headline: 'PERILS sets final loss for November 2025 storms at $3.13 billion', body: 'The final industry loss is $3.13 billion.'};
  assert.deepEqual(text(now.headline + ' \n ' + now.body), ['$3.13 billion']);
  const run = R.storyRuns({date: 'Sunday, December 6, 2026', sections: {insurance: [now]}}, [day('Saturday, December 5, 2026', {}), day('Monday, November 30, 2026', {insurance: [then]})])['insurance:0'];
  assert.equal(R.seenLine(run, now).figures, 'No new figures since then.');
  // Only a true rounding collapses, and only within one story.
  assert.deepEqual(text('Loss of $3.2b, put at $3.13 billion'), ['$3.2b', '$3.13 billion']);
  assert.deepEqual(text('Loss of $3b, or A$3.13 billion'), ['$3b', 'A$3.13 billion'], 'another currency is another figure');
  assert.deepEqual(R.figureChange('Loss tops $3b', 'Loss at $3.13 billion'), {added: ['$3b'], gone: ['$3.13 billion']});
});

test('the line: when it was in your briefing, the earlier headline, and what is new since', () => {
  // The real follow-up of 30 Nov 2026 to the BSP forecast of 28 Nov.
  const now = {headline: 'Economists see slower November inflation but BSP pressure stays', body: 'Economists expect Philippine inflation to ease to 7.6% in November as lower fuel and food prices offset higher electricity costs. Analysts still see sticky underlying pressure from El Niño risks, peso weakness, wages and fare effects.'};
  const then = {headline: 'BSP projects November inflation at 7.2–8.2%', body: 'The Bangko Sentral ng Pilipinas projected November headline inflation at 7.2–8.2%, citing higher electricity rates and LPG prices as upside pressure, partly offset by lower pump prices and better agricultural supply.'};
  const run = R.storyRuns({date: 'Monday, November 30, 2026', sections: {ph: [now]}}, [day('Sunday, November 29, 2026', {}), day('Saturday, November 28, 2026', {ph: [then]})])['ph:0'];
  assert.equal(R.badge(run).text, 'Seen 28 Nov');
  const line = R.seenLine(run, now);
  assert.equal(line.text, 'In your briefing Sat 28 Nov: “BSP projects November inflation at 7.2–8.2%”. New figures: 7.6% (then 7.2–8.2%).');
  assert.deepEqual({added: line.added, gone: line.gone, sameHeadline: line.sameHeadline}, {added: ['7.6%'], gone: ['7.2–8.2%'], sameHeadline: false});
  // The real 25 Nov strike follow-up: a figure new, none gone.
  const strike = {headline: 'MANIBELA extends Metro Manila transport strike to November 25', body: 'MANIBELA extended its transport strike until Wednesday, November 25, after beginning the stoppage on Monday. GMA reported the NCRPO had deployed more than 6,000 personnel as the strike began.'};
  const planned = {headline: 'Manibela to hold transport strike on Nov. 23-24', body: 'GMA reported that transport group Manibela plans a two-day strike from November 23 to 24. ALTODAP said it would not join.'};
  const strikeRun = R.storyRuns({date: 'Wednesday, November 25, 2026', sections: {ph: [strike]}}, [day('Tuesday, November 24, 2026', {}), day('Monday, November 23, 2026', {ph: [planned]})])['ph:0'];
  assert.equal(R.seenLine(strikeRun, strike).figures, 'New figures: 6,000.');
  // Day 2 gets the line too; with more than three earlier briefings the rest are counted.
  const many = [1, 2, 3, 4].map(n => day(new Date(Date.UTC(2026, 10, 30 - n, 12)).toDateString().replace(/^(\w+) (\w+) (\d+) (\d+)$/, (m, d, mo, dd, y) => ({Sun: 'Sunday', Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday', Thu: 'Thursday', Fri: 'Friday', Sat: 'Saturday'})[d] + ', November ' + Number(dd) + ', ' + y), {ph: [then]}));
  const long = R.storyRuns({date: 'Monday, November 30, 2026', sections: {ph: [then]}}, many)['ph:0'];
  assert.equal(long.days, 5);
  assert.equal(R.seenLine(long, then).lead, 'In your briefing Sun 29 Nov, Sat 28 Nov, Fri 27 Nov and 1 more');
  assert.equal(R.seenLine({days: 1, seen: [], mentions: []}, now), null, 'never seen: no line');
});
