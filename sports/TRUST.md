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

Beside that first pick, NBA keeps the last forecast made within a day of
tip-off and scores it on the same games, with the bookmaker's favourite. It
freezes at tip-off, and is dropped when a game moved after it was made. A game
that had become too close to call counts in its Brier score only.

The newest 500 scored NBA games stay as rows; older ones are packed into the
`archive` text field of the same document and still count in every figure.
Keeping them all as rows would pass Firestore's 40,000 index entries at about
900 games. An unreadable archive stops the write. check:real recounts the whole
record by hand each day.

The tennis record works the same way in `sports-tennis-journal`: the newest 500
scored picks as rows, older ones in `archive`, all of them counted. Tennis has no
season end, so this one keeps growing; the daily check fails at 800 KB, which is
about 2,700 picks, well before the 1 MiB limit.

A tennis pick belongs to two players, not to a slot in the draw. When someone
withdraws and another player takes the slot, the pick is closed as not played
and never scored, and the new pairing gets its own pick if the match has not
started. The page says how many were closed this way. Results are read from
every match ESPN sends, so a pick is still scored after its tournament has left
the page. The daily check fails if an NBA or tennis pick is still open a week
after its match.

Tennis ranks and projections need ESPN's ranking lists. Each good read is saved
in `sports-tennis-rankings`. When ESPN sends no list (fewer than 50 names), the
saved one is used for up to 21 days and the page gives its date. After that
there are no ranks or new picks, and the lane reports partial.

Combat uses market gameStartTime or event startTime. Contract expiry is not a
fight start. Chances cannot first be recorded or overwritten at/after start.
Winners require a closed market, UMA status resolved or settled (or, with no
UMA status, resolutionStatus resolved) and exact 1/0 outcome prices. Overdue
fights are looked up one by one for 45 days. The lane reports partial when a
quarter of recent fights (at least five) lack a result, or nothing new has been
listed for three weeks. Closed/proposed/disputed/99% outcomes remain pending. Confirmed 50/50
settlements appear as no-winner outcomes and are not scored; that settlement
alone does not establish whether the bout was drawn or cancelled. Previously
stored winners lacking confirmed settlement remain archived but are excluded
from results and accuracy until verified by a new source observation.

The digest dates each source using lastSuccessfulAt, falling back to generatedAt.
Retained, failed, expired, unknown or future-dated lanes supply no current
probabilities. A tennis LIVE label additionally
requires a successful check within 15 minutes. Older in-play snapshots are
grouped under last reported activity, with their checked time and saved score.
These twice-daily feeds do not supply continuous live coverage.

NBA probability buckets display Moderate/Strong lean, including legacy edge
tags. The page leads with the bookmaker's favourite and lists no gaps between it
and the model: over 171 games the model's side won 32%, the bookmaker's figure.
Fewer than 50 matched games show too few outcomes to assess reliability; larger
samples are still described as recorded comparisons rather than proof of an
edge. No extra model calls or refresh schedules are introduced.

Primary settlement reference: https://docs.polymarket.com/concepts/resolution
