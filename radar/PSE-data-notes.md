# PSE data reliability

Price bars dated today are excluded before 15:45 Manila time; future bars are
always excluded. This covers the index, board, radar inputs and non-index watch
rows. Index and stock session dates are displayed separately. Breadth and its
near-high/low lists use only rows from the newest completed stock session;
older rows remain visible with their own dates.

PSE Edge's chart repeats some sessions; bars are kept one per date. The latest
session comes from the stock page when the page follows on from the chart. One
known fault is allowed: a previous close that is one session old under the right
date (Maynilad), with the day's range within 15% of the chart's last close.

A PSEi close missed by a late run is recovered from Yahoo's previous close only
when the board's own bars date it and PSE Edge's index page gives the same
figure. The index's day change is left empty when the day before is not stored.

Dividend deadlines use PSE's public annual holiday table at
https://www.pse.com.ph/investing-at-pse/ and dated non-trading announcements.
The annual table omits separately proclaimed Eid dates. The reviewed 2026
supplements are March 20 (PSE announcement archive) and May 27 (circular
CN-2026-0023); their source URLs are stored with the calendar. In later years
only the seven days around each expected Eid are unverified (`unsettled`), until
the table, a PSE notice or a supplement gives its date; a deadline that touches
one is not shown. Incomplete feeds, missing calendars and years without a table
suppress deadline alerts in Markets and the morning push. Ex-dates and other alerts
remain available. There is no weekday-only fallback.

Gross trailing dividend yield is declared common-share cash with ex-dates in
the preceding 365 days divided by that row's completed closing price, before
tax. It includes specials, does not annualize them, and is not a forecast.
Breakdowns preserve explicit regular/special classifications; unstated types
remain unconfirmed. Missing amounts or a truncated history mark the result as
a lower bound. Legacy snapshots show unverified history until refreshed.

The latest quarter's profit (`quarters` on pse-research, `quarter` on a watched
stock outside the 30) compares growth on the same months a year earlier: Q2 with
Q1, Q3 with the first half, and Q4, derived as the full year less nine months,
with those nine months. Q4 needs both summaries in the same currency and units,
with total assets of similar size. A percentage is given only between two
profits; losses are named instead. Summaries are read weekly, and again for
three days after a company files a quarterly or annual report.

The public holiday feed adds three HTTP requests per PSE refresh and no model
calls. Website, morning-push functions and the next PSE refresh must all receive
these changes before the full rollout is visible.

## Dividends against last year (pse-dividends.js, 23 Dec 2026)

- PSE Edge's dividend list keeps about 12 months, for the market and per company. Its filing search reaches back two years. `pse-dividend-history.json` is every company's common cash declarations found on 23 Dec 2026 (990 filings, 24 Dec 2024 on); the job copies it to `briefings-bob/pse-dividends` once and adds to that. Anything declared before 24 Dec 2024 is gone.
- The list wins for the months it covers: it has the real ex-date and leaves out withdrawn filings. Older ex-dates are the weekday before the record date, right for 9 in 10 of the rows that can be checked.
- A percentage needs the same number of regular payments in both years. SMC's ex-dates put five payments in one year. Specials are compared as they come: losing one is a real cut.
- An amendment replaces a filing of the same type first. GT Capital amended a regular and a special a minute apart.
- A REIT's payout is dividend a share, times common shares on the filing's cover, over the distributable income in the same filing. Only filings that state all three count, and only 50% to 130%. New shares issued after the period make it approximate.
- Checked against a separate reading of the filings (Codex, 143 declarations): all 31 stocks agree for both years.
