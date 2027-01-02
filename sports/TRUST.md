# Sports forecast and digest checks

App-only Pages releases export the latest shared Sports document before building.
Missing pointers or invalid feeds fail the release instead of replacing current
data with the older committed public snapshot. This reads existing data without
running another forecast or changing the refresh schedule.

NBA and tennis journal entries require SCHEDULED status, a known start time
strictly after the observation, and valid probabilities. Tennis projections
are removed for live, started and undated matches. Opponents must still match
the saved forecast before scoring. Legacy tennis observations missing a start
time remain in the journal; a returned fixture can verify their timing later.
Unverified records are excluded from headline accuracy, with exclusion counts
shown. Failed journal reads/writes retain the previous lane instead of silently
resetting its forecast history.

NBA bookmaker observations stop at the scheduled tip time independently of
provider status. Each saved quote has its observation time; legacy quotes with
no verifiable timestamp are excluded from the matched Brier comparison. The
UI calls this the last observed pre-tip quote, never a verified closing line.
The model's original prediction remains fixed.

### Game day and the 300-game trial

For NBA games, the first directional pick stays fixed. Game day is the last
scheduled forecast within 24 hours of both the observed and final start.
Toss-ups count for probability scoring even if the game never had a first pick.
The first-pick hit rate uses only directional picks. Exact 50/50 quotes remain
in Brier but have no favorite. Cards use the same definition and hide pregame
prices once a game starts or a feed becomes stale.

The game-day quote comes from that forecast's refresh, with less than a minute
between observation times. A missing price clears the paired quote. The last
observed pre-tip price stays separate. Matched hit rates require three
directional calls. Matched Brier requires the three probabilities.

On the first NBA journal refresh after upgrade, the runner reads the daily NBA
snapshots for existing game-day observations. It matches the ID, teams, time,
scheduled status and saved probability. It recovers the corresponding price
and checks final fixture times. Existing historical observations never enter
the prospective trial. The journal's pairedHistory marker prevents repeat reads.

The trial compares nba-form-v1 with margin-45d-v1 on the first 300 new paired
regular-season results in resolution order, breaking ties by game ID. Only
already-final regular-season scores from the preceding 45 days contribute.
Each team needs three games. Divide cumulative point margin by games plus eight,
add two points at home and subtract 1.5 for each team's own back-to-back.
The home probability is logistic with a scale of eight points. The trial
records the version and probability at forecast time. Bookmaker prices stay
independent of both models.

At 300 pairs the comparison freezes. A review requires all eligible games to
be covered, lower log loss and a 95% interval entirely below zero for the
candidate's Brier minus current Brier. The interval uses 10,000 paired
resamples of UTC game dates. Otherwise the recommendation is to extend
testing. Published picks never switch automatically.

NBA keeps the latest 500 completed games as rows. Older outcomes and their
forecast metadata stay in the archive. Large NBA and combat archives use
gzip with a gz1 prefix. Readers accept older JSON and fail on malformed
archives. The daily check independently recounts results, matched prices,
timing, Brier and trial size.

The tennis record works the same way in `sports-tennis-journal`: the newest 500
scored picks as rows, older ones in `archive`, all of them counted. Tennis has no
season end, so this one keeps growing; the daily check fails at 800 KB, which is
about 2,700 picks, well before the 1 MiB limit.

A tennis pick belongs to a pair of athletes. Stable ESPN IDs take precedence
over names and player order. Short or ambiguous names wait for verification.
A changed pairing closes the old unscored pick and frees the slot. This alone
does not establish a withdrawal. Results are read from all matches ESPN sends.
Both pages lead with upcoming Moderate and Strong picks and show coverage
alongside the full record. The daily check flags picks open for over a week.

Tennis ranks and projections need ESPN's ranking lists. Each good read is saved
in `sports-tennis-rankings`. When ESPN sends no list (fewer than 50 names), the
saved one is used for up to 21 days and the page gives its date. After that
there are no ranks or new picks, and the lane reports partial.

Combat uses market gameStartTime or event startTime. Contract expiry is not a
fight start. Chances cannot first be recorded or overwritten at/after start.
Winners require a closed market, UMA status resolved or settled (or, with no
UMA status, resolutionStatus resolved) and exact 1/0 outcome prices. Overdue
fights are looked up for 45 days, with up to three older IDs retried per run. The lane reports partial when a
quarter of recent fights (at least five) lack a result, or nothing new has been
listed for three weeks. Closed/proposed/disputed/99% outcomes remain pending. Confirmed 50/50
settlements appear as no-winner outcomes and are not scored; that settlement
alone does not establish whether the bout was drawn or cancelled. Previously
stored winners lacking confirmed settlement remain archived but are excluded
from results and accuracy until verified by a new source observation.

Combat saves an unrounded normalized probability for the first listed fighter,
then rounds once for display. Legacy scores use the ratio of stored percentages
and are identified as estimates. The latest 400 settled bouts stay as rows and
older results count from the archive. A failed journal read or write keeps the
last good feed.

The digest dates each source using lastSuccessfulAt, falling back to generatedAt.
Retained, failed, expired, unknown or future-dated lanes supply no current
probabilities. A tennis LIVE label additionally
requires a successful check within 15 minutes. Older in-play snapshots are
grouped under last reported activity, with their checked time and saved score.
These twice-daily feeds do not supply continuous live coverage.

NBA probability buckets display Moderate/Strong lean, including legacy edge
tags. The signed-in page leads with the bookmaker's favourite; the public page
shows no bookmaker odds. Neither lists gaps between the bookmaker and the model: over 171 games the model's side won 32%, the bookmaker's figure.
Fewer than 50 matched games show too few outcomes to assess reliability; larger
samples are still described as recorded comparisons rather than proof of an
edge. No extra model calls or refresh schedules are introduced.

Primary settlement reference: https://docs.polymarket.com/concepts/resolution
