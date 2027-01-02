# Daybook

Private daily briefing desk: briefing, markets, decisions and a daily spark.
(The repository and Pages URL keep the original `bobdailybriefing` name.)

## Features

- **Practice** lives in Home → Practice (`#practice`). The owner can pin it to Today.
  Two private account documents hold it: progress, prospects, runway and weekly
  reflections in `briefings-bob/practice-<uid>`, and the plan itself (phases,
  actions, gates, milestones, the second track and the playbook) in
  `briefings-bob/practice-plan-<uid>`. **The plan's text never goes in this
  repository**, which is public; tests use `scripts/practice-sample-plan.mjs`.
  Any action, gate criterion or milestone can be edited or skipped, new ones
  added, and actions given a due date. Skipped items count nowhere and can be
  restored. The playbook is read-only.
  A transaction checks the saved revision before writing. Text typed but not
  saved survives a change of tab and a reload after a conflict, until sign-out
  or closing the page. Overview, Today and This week share one next action: the
  oldest overdue one from any phase that can be ticked, then the current phase's
  own. Overview can tick it (with an undo) or set its date. Practice takes its
  place on Today when an action or follow-up is due or a meeting or proposal has
  stalled; otherwise it waits under More on Today.
- **Active Enclave projects** on Practice → Overview shows each active membership
  with the same completed and total task counts used in Enclave’s project list.
  Sign in to both apps with the same verified email in one browser profile.
  Daybook opens a separate Firebase context for Enclave while the overview is
  visible. It checks Enclave access, listens to member projects and passes only
  display fields to the summary. No task documents are queried. Leaving the
  overview or signing out clears the summary and closes its connection.
  The read-only display is separate from the optional saved ID shortcuts on
  Overview and won prospects. All project changes stay in Enclave.

- **Personalise Today** lets the owner pin pages and reorder or hide Needs your
  attention, What’s changed, Your day, Opportunities and Daily briefing.
  This browser stores the layout and per-account fingerprints of reviewed items.
  The first snapshot establishes a baseline. New and changed items stay in the
  queue while present until opened or marked reviewed. Restore layout keeps reviews.
- **Feed details** shows seven Manila days of refresh outcomes from the rollout
  onwards. A dash means no recorded run. A partial Numbers refresh keeps the
  last usable figures and lists unavailable checks with the last known verification.
  Three consecutive errors prompt attention. The owner can retry transient errors
  once every five minutes. The retry job skips healthy checks and explicit access
  refusals. Scheduled refreshes continue independently.

- **Scout** — a balanced weekly overview, retained opportunities with explicit Show all, and a folded work calendar from ANZIIF, AICLA and IIA. **For your practice** lists IIA Philippines events (read daily, no AI) and weekly picks for the current Practice phase; only that phase's "What Scout should look for" text is sent to the search, never the rest of the private plan. Shared Save/Interested/Hide controls and private notes/follow-up dates work on both weekly picks and calendar events; coming events and due follow-ups surface on Today. ICS downloads use actual UTC starts or labelled all-day dates when times are unknown. PHT dates govern overnight-event ordering, retention and CPE years. Generation remains limited to 12 picks, independently of reading retained/saved history. Date-text checks require a bound year and check event-title context; they do not establish availability. CIA CPE uses explicit planned/attended/confirmed states, actual eligible hours and evidence references, with annual CSV export. Older CPE entries require review; points from another body do not become CIA hours. Weekly and manual builds share eight metered attempts per month; direct calendar listings refresh daily at 05:40 PHT. The private scout documents and CPE record use the existing account-scoped Firestore rules.

- **Your goals** — one to three goals on their own account doc
  (`briefings-bob/goals-<uid>`, so the Daily Boost transaction can never drop
  them), each with a theme guessed from its words, a concrete next move, and an
  optional target date. A due move shows on the goal in Daily Boost (About you);
  completing it ticks the goal for today, clears the move, and opens the editor
  to capture the next one. The rotation leans towards
  goal themes on the same terms as More like this (`lean` in `sparkFor` /
  `nextSpark`; at most one day in four, never two days running), and the why line
  names the goal. **Moved a goal today?** ticks (`goalTicks` on the day, synced
  and archived) feed a two-week record per goal, the weekly read gets a HIS GOALS
  block and answers each goal, and the Morning 5 passes the same lean so its spark
  matches the app.
- **Today** — **At a glance** sits at the top (one line each for the calendar,
  sports in the next 24 hours, a booked trip or a fare at target, a Money line
  from Radar, Markets and PSE, and new or cheaper rentals), then the briefing. A
  card goes above the briefing only on a day it has something live: This week
  with commitments or a week to review, the Apple Health line while Health is
  sending, due check-ups or grooming, trip packing, purchase follow-ups, a
  check-in about a commitment. The rest wait, closed, in **More on Today** at the
  bottom (Ask is always there), and come back up by themselves the day they are
  live (`arrangeTodayCards`). This week’s health research and the Morning 5 sit
  below the briefing. Daily Boost (spark, goals, experiments, To check, weekly
  read) moved to About you on 17 Oct 2026, and the old **Start here** card went
  with that move.
- **Make today a little more interesting** — the top of About you, owner only
  (`PracticeCore.daily`, `renderStep` in `lib/practice-ui.js`). One ten-minute
  piece a day: the next small step of an unticked Practice action, a drill, or an
  AI prompt to copy (step, step, drill, step, prompt, step, drill from Sunday).
  The words live only in the private plan document: `steps:[{id,text,after?}]` on
  an action, `daily:[{id,text}]` on a habit and `daily:{id,title,text}` on a prompt.
  `after` names an action that has to be ticked first. What he did is
  `did:[{day,kind,id,text}]` in `practice-<uid>`; today's choice and what was
  passed over (seven days) stay on the device, as ids. Small steps are edited one
  a line on Practice → Roadmap. No AI call and no Function.
- **From your past** — every third day (never on the Sunday look-back) a note
  written at least two weeks ago (its own words; blank Note this / My take lines
  do not count) or an experiment at least a week old marked Helped, Keep doing or
  Adapt comes back: “Still useful?” **Use today** prefills today’s note or
  experiment box (never replacing an experiment already saved), **Later** rests
  it about two weeks, **Dismiss** retires it; anything shown rests a month. The
  pick and choice sync on the day (`resurfaced`) and are archived.
- **Learn from your daily practice** — under the quest, “Did this help?” offers
  Helpful, Not today and More like this, plus an optional sentence. The latest
  response each day stays tied to its spark, syncs, and appears in reflection
  exports and the weekly mirror. Feedback nudges the rotation rather than taking
  it over: a theme asked for (one More like this, or two Helpfuls, in 30 days)
  comes back at most once every four days as its next unused spark, never two
  days running, and a Not today spark is passed over when it comes round; Sunday
  look-backs and the 14-day no-repeat rule still hold. When feedback moved the
  pick, the why line names it (“Because you asked for more like …”). Tap the
  selected response again to clear it.
- **Review and reuse experiments** — choose Helped, Mixed, Didn't help, or Haven't
  tried, then Keep doing, Adapt, or Let go. A review needs an outcome or a written
  finding; keep/adapt can prefill a new plan for today without overwriting an
  existing experiment. These choices also inform the weekly mirror.
- **Check findings safely** — Note what you found opens a draft beside the check.
  Only Save finding & check off completes it. Completed checks free an open slot
  (ten open checks per day, thirty saved checks total); their findings remain
  available in exports and the weekly mirror.

- **From insight to action** — weekly read-back suggestions have a review date,
  **Open as decision** prepares an unsaved decision-journal draft, and **Try this**
  saves an experiment without replacing one already
  saved today. Theme day citations open the matching daily entry; explicit ISO
  dates in the prose also link when inside that read's seven-day window. Missing
  entries are explained instead of guessed. The read-back waits for confirmed
  reflection sync, stops on save failure, and retains a fresh result when an older
  history request finishes later.
- **His work and his accounts** — the briefing prompt carries a work profile
  measured on his own files (themes only: QBE third-party utility and road-asset
  damage, heavy-vehicle loss of income, Allianz small-business BI) and the
  quantities stories should move (`workRules`). His accounts
  (`briefings-bob/accounts-<uid>`, else `DEFAULT_ACCOUNTS` in the shared prompt
  core) go into a private HIS ACCOUNTS block; `accountsInText` matches whole
  words and aliases. On Today a story naming an account gets a badge (opens a
  meeting brief) and one naming an open market call gets "Your call"; the Morning
  5 lists the accounts named today (app-only, so never a push). Evidence has the
  editable list with 30-day story counts, Brief and Timeline.
- **Called it?** — decisions carry `verdict` (held / broke / unclear) and
  `verdictDate`. A due review shows one-tap verdicts on its row (an insight
  question is closed by its verdict; a market call keeps its status); a verdict
  takes the review out of Needs review, the Morning 5 and the briefing's open
  questions. The Decisions panel compares hit rates by conviction band
  (4–5, 3, 1–2) with a plain read of what they show (`calledItSummary`), and the
  weekly read gets "Graded" lines for the week's verdicts.
- **Meeting brief** — `generateMeetingBrief` (`functions/meeting-brief.js`). The
  app gathers up to 24 of Bob's items on the topic from the last six weeks (the
  search index, saved evidence and dossiers; at most six of any kind) and sends
  them with the topic; the model adds a web search. Links are kept only when the
  search returned the page or it came with his material. Stored on
  `briefings-bob/meeting-briefs-<uid>` (latest twenty), five a day, metered as
  `meeting-brief`. It lives on the Evidence page, saves to Evidence as a
  document, and Open source on a saved one reopens it.
- **Aha actions** — **Open as decision** prepares an unsaved journal draft with
  the interpretation, evidence, invalidator, and review date. The same action is
  available on dossiers, saved Evidence, and weekly suggestions. **Save insight** opens the Evidence picker with a snapshot of
  the interpretation, sources and “Wrong if” condition. **Write my take** opens
  the daily reflection without truncating an existing note. **Check this later**
  puts the “Wrong if” condition in **⏰ To check** on the date you choose, linked to
  a story the read is built on, so it comes back that day and in the Morning 5
  push, and never uses up the day’s one experiment (`addDailyBoostCheck`).

- **Personal daily practice** — choose motivation, clarity, curiosity, calm, or
  a challenge to select a fitting spark. Save favourites and filter the library
  to revisit them. One experiment per day captures an action, review date, and
  outcome; the experiments panel (open experiments plus those reviewed in the
  last two weeks) remains visible when the spark is tucked away.
  A due experiment rides as a line on a Morning 5 notification that is already
  being sent (it never causes an additional push), and the Morning 5 in the app
  lists it with **Done** and **Drop** on its card; the full review is under Your
  experiments in Daily Boost (About you). A decision whose review
  date has come is listed the same way ("Review due: …"). Decisions opened from
  an insight reach the briefing as **open questions**, a block of their own, so
  they never push market calls out of the ten open calls it sees.
  Experiments follow the existing 90-entry retention and appear in the reflection export.
  Favourites carry forward into new daily entries and sync with the account.
- **Safer reflection sync** — atomic account transactions merge edits by field
  and individual story/reminder, including removal markers. Conflicting note text
  is retained in “Recovered reflection versions” (up to three per day, kept two
  weeks, each with Use this version, which keeps the replaced note, and Dismiss,
  which sticks across devices), rather than silently discarded. A note builds on
  the version the device last synced, so typing between syncs, or while a save is
  in flight, is never mistaken for a conflict; saves send a snapshot. Legacy entries migrate on sync. Watch
  reminders accept an explicit date of today, and their Due date can be changed
  in place.

- **Help** — the Help tab opens with what Daybook knows about you, then a
  plain-language Today section (At a glance, the briefing, More on Today, Morning
  5), then This week, the spark, reading the briefing, reminders and experiments,
  sync/search/archive, Ask and keys, before the Radar, Journal, Markets and
  Sports guides.

- **Daily Boost** — folded under the daily step on About you since 30 Dec 2026 (on
  Today until 17 Oct 2026, when it moved so the briefing leads): a rotating perspective and a small, actionable
  quest. Choose a two-minute step or ten-minute exploration, switch quests, mark a
  small win, and capture a reflection. The reflection saves as it is typed; the
  line beside the box reads “Saving…”, then “✓ Saved 9:41 PM · on all your
  devices” (or “on this device”) and fades, and **Done ✓** (Ctrl/Cmd+Enter)
  sends a pending edit at once and closes the keyboard. Browse or search 50 curated sparks across
  eight themes, including Work craft (forensic, claims and reporting habits),
  each with a short and deeper quest. Prompts rotate by PHT date through a
  theme-interleaved order, so consecutive days (and each “Try another quest”)
  land on a different theme, and sparks used in the last 14 days are skipped.
  Sundays (PHT) bring a Weekly look-back instead: the notes from the six days
  before, one of which can be carried forward, and that note rides along on the
  spark card from Monday to Saturday. The look-back sits outside the rotation
  and can also be chosen from the library on another day. Ten evidence sparks
  are briefing-linked (Turn a headline into a question, Look for the exception,
  Test one assumption, Find the missing voice, Build a question ladder,
  Separate seeing from assuming, Give disagreement a fair hearing, and the claims
  sparks Read it as the insured would, Test the “but for” story and Look for the
  missing document): their quests name the top story of the briefing shown on
  Today (highest relevance first; the claims sparks prefer insurance and
  interruptions stories; labelled with its date when it is not today’s), with a
  button that jumps to that card. The story is fixed on the day’s entry once the
  quest is started, and with no briefing loaded each spark keeps its own words.
  Each briefing card has **✎ Note this**: it opens today’s reflection on About you with
  “On <headline> (<source>): ” filled in and keeps the story, with its link, on
  the day (up to six). Noted stories show under the reflection as chips that jump
  back to the card, open the source, or come off the list. **⧉ Copy citation**
  copies “Headline” — Source, 25 September 2026. https://… (briefing date,
  day-month-year; the link only when the story has a web link) for reports,
  RFIs and emails. **＋ Evidence** saves the story, with its link, to an Evidence
  set (the same item a Search result would make, reopening this briefing); saved
  items show **Source ↗**, and research notes print the link. Opening a card's source link (click or middle-click) keeps the
  story on the day, and any card opened in the last seven days shows **✓ Opened**
  on every device (up to 20 a day, kept two weeks, trimmed on the account copy
  too). The Sunday look-back adds **Stories from your week**: everything opened,
  noted or taken to a linked spark over the week, once each, with its link and
  **✎ Write about it**. A small line under the spark title says why it is there
  (today’s rotation, Sunday look-back, picked from the library, or swapped to) and
  what it is paired with (e.g. “paired with today’s top insurance story”).
  Quick keys on About you: **N** jumps to the note, **D** marks the quest done (or
  undoes it), **T** tucks the card away or reopens it. They are ignored while
  typing, with Ctrl/Cmd/Alt held, on any other page, or behind an overlay; the hint shows
  only on devices with a keyboard and mouse. Reflections are searchable with
  **Ctrl+K** alongside briefings, research and decisions: by the note’s words or
  the headlines of the stories that day was about, indexed fresh on each search.
  A result opens that day: today goes to the note, an earlier day is pinned to the
  top of “Your recent discoveries”, opened and highlighted. The Morning 5 push
  adds a second line, “Today’s spark: …”: the spark already on today’s entry,
  else the default the app would show, worked out on the server from the synced
  history with the same code (lib/daily-boost.js, synced into functions/).
  They work independently of live feeds and require no model calls. Reflections
  and completion sync across devices through the signed-in account
  (`briefings-bob/daily-boost-<uid>`, private to that account under the existing
  rules), keeping up to 90 dated entries with the seven most recent prior entries
  shown. Older days are not lost: the save that pushes a day out of that window
  first copies it (note, spark, stories, reminders, experiment, carried note;
  not reading history or sync bookkeeping) into a yearly archive,
  `daily-boost-archive-<uid>-<year>`, in the same transaction. The archive loads
  after sign-in, so Ctrl+K search, opening a result and Copy all reflections
  reach every day; the discoveries list shows how many are archived. Each device keeps a working copy; the account copy is merged in on
  sign-in and on return, independent fields and list items merge, and changed days are
  written 1.5 s after an edit or at once when the page is left. Progress is
  gentle, with no streak penalties. Once today’s quest is done
  (or tucked away with “Tuck away · briefing first”), returning to About you shows it
  as a one-line strip with your note; it reopens on
  request and starts fresh the next day. A Monday-to-Sunday dot row counts this
  week’s small wins (no streaks), and “Copy all reflections” puts every stored
  entry on the clipboard as plain text, falling back to a selectable box.

- **Your week, read back** — a panel in Daily Boost on About you (open by itself
  on Sundays).
  **Read my week back** calls `generateWeeklyMirror`, which reads the last seven
  PHT days server-side — Daily Boost notes, quests, noted/opened/voted stories,
  reminders and experiments, plus journal decisions logged or closed that week
  (process only: no prices or sizes) — and asks the model for a strict-JSON read:
  the week in a line, up to three recurring themes with their days, what gave or
  took energy, where what he said and did part ways, where his attention went,
  how he decided, a follow-up on the question and try of the last read at least
  five days old (never one from the day before), one small
  thing he has not done yet, and one question to sit with
  (`functions/weekly-mirror.js`). The rules are evidence-only (every point cites a
  day; a quiet week is called thin), no diagnosis or flattery, and no trading
  advice. Today is marked as still in progress, with the read time, so its
  unfinished quest is never held against him; “Note this” lines left without a
  comment count as noted stories, not as his words (and a blank “Write my take”
  line on the aha is dropped, while a written one is kept as his take); energy comes only from his
  own words or explicit choices; and a theme needs two or more days (the app
  labels single-day themes “What stood out”). An empty week makes no model call. Up to three reads a day
  (`MIRROR_DAILY_CAP`); the latest twelve are kept on
  `briefings-bob/weekly-mirror-<uid>` and shown by `lib/weekly-mirror.js`. Cost is
  metered as `weekly-mirror` in the Help tab. On Sundays, until that day’s read exists, the Morning 5 push
  carries “It’s Sunday: read your week back.” (or, on a quiet morning, is a single
  “Your week is ready to read back” push, once: `weeklyReadDue`,
  `deliveryState.lastWeeklyNudge`), and the collapsed spark strip offers **Read my
  week back**. **Write my answer** under the question saves a reply on
  that read (`mirrors.<day>.answer`, with the question it answered) by a merge
  write; the next read’s follow-up quotes it, and a regenerated read keeps it.

- **New, Day N or Seen** — each briefing card is marked **New**, **Day N** (its
  Nth briefing in a row) or **Seen 17 Nov** (back after a gap, in a briefing of
  the last two weeks), compared with the archive by headline wording (two
  content words and 60% of the shorter headline shared, since running stories
  are reworded daily; a shared link also counts day to day, not further back,
  because notice pages carry different items under one link). A story that was
  in an earlier briefing gets a line under it: “In your briefing Sat 28 Nov:
  “BSP projects November inflation at 7.2–8.2%”. New figures: 7.6% (then
  7.2–8.2%).”, or “No new figures since then.” Figures are amounts,
  percentages, quantities with a unit and numbers from 100 up, compared as
  written; an amount keeps its scale (“$3b” is not “$3”), and a headline's
  rounded figure is the exact one the same story gives (“tops $3b” over
  “$3.13 billion”). No model is asked (`lib/story-runs-core.js`). From 18 Nov to 2 Dec
  2026 that was 11 of 147 stories, 10 of which the old badge called New.
  Nothing is marked when there is no earlier briefing to compare with. A **reading
  progress** line at the top of the briefing counts stories read (“4 of 11 read ·
  1 high-relevance left”) with a meter and **Next unread** (highest relevance
  first). A story counts as read when its source was opened, it was noted, or it
  was **Mark read** by hand (which also works for stories with no link, and can be
  undone); cards show ✓ Opened, ✓ Noted or ✓ Read, synced with Daily Boost.
  Insurance and interruptions cards that name a watch metric have **⏰ Remind
  me**: the reminder is due on a date named in the metric (“due 12 Oct”), else
  by its horizon (days 3, weeks 14, months 30 days). Due and overdue reminders
  appear in a **⏰ To check** panel in Daily Boost (About you) with ✓ Checked, ✎ Note what
  you found (starts today’s note) and Snooze a week; upcoming ones fold beneath.
  Reminders live on the day they were set, sync, and appear in copied reflections.
  Due reminders also reach the Morning 5 push: a “⏰ To check: …” line in the
  regular notification, or, on a morning the Morning 5 has not changed, a push
  of their own (“⏰ To check today”, opening Today). Each reminder is announced
  once, so checking one off never re-sends the rest; a snoozed one returns when
  it is due again. Quiet hours still apply.

- **Follow** on a story card keeps the story in `briefings-bob/follows-<uid>`
  (12 at most, 25 reports each). Later briefings are compared with it by the
  words they share, weighted by how rare each is in the last 30 briefings: a
  clear match joins by itself, a doubtful one asks first, and **Not this story**
  keeps a wrong one out (`lib/story-follow.js`). The build's prompt lists
  them all: the model searches for news on the eight most recently active, spends
  no search on the rest (the panel says which those are), and labels
  a story that continues any of them (`follows`, kept only when it is an id the prompt
  listed); a labelled story asks first, however different its wording.
- **Command Center** — a zero-extra-cost cross-feed “Morning 5” and attention
  queue. It ranks current briefing items, Radar setups, Markets changes, open
  decision reviews, followed sports fixtures, and feed-health warnings while
  preserving a direct link back to the source tab. Source weights, quiet
  sources, daily pins/dismissals, and score explanations sync with the signed-in
  account; reliability warnings cannot be silenced. Optional Firebase web-push
  delivery sends a materially changed Morning 5 during the PHT morning window,
  with quiet hours, source thresholds, a test action, audit history, and mute.
  An account-synced review loop classifies each priority as acted, reviewed, or
  ignored and shows seven-day review discipline, source-level misses, and linked
  closed decision outcomes without treating workflow metrics as forecast skill.

- **Daily briefing** — OpenAI-generated intelligence desk (see below).
- **Library → Reports** — Search titles, dates, tags and the full text of
  loaded reports. Click a tag to narrow results or **Clear filters** to start
  over. **Load older reports** adds the next 50 saved reports. **Refresh**
  returns to the latest page. A report saved in Evidence can reopen directly
  even when it falls outside the current page. If it is gone, the saved
  excerpt stays in Evidence. Ask Daybook still reads up to 50 saved reports.
  Library search and reopening reports use no paid generation.
  Markdown headers supply titles, summaries, dates and tags. Earlier generated
  reports recover missing fields when opened, without a database migration.
  Imported HTML and Markdown open in the same isolated reader in regular and
  full-screen views. Imported scripts and remote images are disabled. Print
  and Save PDF use the browser's print dialog. Without the Mermaid library,
  diagrams remain readable as source text.
  Search results group matching sections under each report. Select a heading
  to open it, then use **Save section**, **Save selection** after highlighting
  text, or **Save to Evidence** for a report reference. Add a source link and
  a personal note in the picker. **Sources** lists supplied links and **View
  timeline** opens the first topic tag, falling back to the heading or title.
  **Compare reports** compares the open report with another loaded report
  locally. It matches headings by name and occurrence, shows excerpts around
  the first difference per section, and lists added and removed source URLs.
  **Review** saves a favourite, conclusion, status, review date and previous
  edition. Filter loaded reports by favourite, review date or status. Use
  **Compare with previous** to check a linked edition. Compare saved conclusions,
  links and changes in figures and dates across matching sections. **New edition**
  opens an editable topic. Only a confirmed generation starts a paid search.
  The new report links to the original and leaves its evidence intact.
  **Draft decision** carries a review or Library answer into the decision journal.
  **Research behind this decision** keeps the original excerpts and section links.
  **Ask my Library** accepts one to five selected reports, including older
  editions. Preview up to four passages per report locally for free. An owner
  can confirm a paid answer against the Ask Daybook allowance. The answer
  includes matched quotations that reopen the corresponding report sections.
  See [Working questions](docs/working-questions.md) for the evidence workflow.
- **Unified search** — press `Ctrl+K` (`Cmd+K` on macOS) to search up to 100
  archived briefings plus research reports, decisions, and current Radar,
  Markets, and Sports snapshots. Ranking runs locally with no model call and
  every result opens its original source surface. Search results and Command
  Center priorities can be saved into account-synced **Evidence** sets with
  provenance, capture time, and personal notes. **Entity Timeline** groups the
  same stored records around a selected asset, company, event, team, or topic
  while keeping archive gaps explicit.
- **📡 Market Radar** — daily ranking of ~30 assets across 11 themes, with a
  performance journal. The top five eligible signals also receive Haiku bull/bear
  scenarios and a Sonnet review using existing sourced news, with a separate
  forward forecast record. Docs: [`radar/README.md`](radar/README.md).
- **🎲 Markets** — daily "scenario read" over curated Polymarket event markets:
  sourced explanations of the largest probability changes, with reported drivers
  separated from plausible inferences and concrete developments to watch for a
  reversal. News research and the forecasting panel can be paused independently.
  market price vs an independent AI panel, executable edge, GO/NO-GO, and a
  Brier-score journal. The honest version of "MiroFish" — research framing, never
  a bet or execution. Docs: [`miro/README.md`](miro/README.md).
- **⚽ Sports** — a provider-backed sports briefing tab. NBA is the default lane,
  with rolling results, conference standings, a last-five momentum model, rest/
  back-to-back flags, recent game leaders, availability, and a configurable team
  watchlist from ESPN's public basketball feed. NBA now adds estimated form
  probabilities and a forward accuracy journal; Tennis covers ATP/WTA draws
  and projections. FIFA World Cup remains available as an archive. Each module shows
  explicit current, stale, failed, or fallback freshness status. The local
  runner writes `briefings-bob/sports-*` docs and a `sports-public.json` mirror.

- **💰 LLM usage & cost** (Help tab) — model calls across the app (OpenAI,
  Claude Haiku and Claude Opus) record token usage to a shared
  ledger (`briefings-bob/llm-usage`); the Help tab ranks the spend by feature in
  USD from a single auditable rate table (raw API cost, no markup; unconfirmed
  model rates shown "unpriced", never guessed).

Each feed retains a local Node refresh script for dry runs and recovery. Managed
GitHub Actions schedules now run production refreshes and write Firestore; the
front end remains a static reader.

## Checks

`npm test` runs every package's tests, the UI functions in a vm
(`test:ui`), the app smoke check and the release build (`check:site`).
`npm run test:browser` then loads the built release in a real Chromium
(`scripts/browser-smoke.test.mjs`): with the signed-in fixture from
`scripts/preview-audit.js` (fake data, no Firebase) every page opens without
an error, Note this reaches the note on About you, Ctrl+K opens search and a
phone-width Today does not scroll sideways; as shipped, the service worker
installs this release's cache, takes over the page and serves it offline. CI
runs both, so a failure stops the publish. Locally it uses Playwright's
Chromium if installed, else Chrome or Edge (`SMOKE_BROWSER_CHANNEL` picks one).
`node scripts/preview-audit.js` serves the same fixture at
http://127.0.0.1:4173 to look at by hand.

## Sports refresh

The Sports tab defaults to NBA. NBA ingestion needs no API key. The archived FIFA
module still uses football-data.org; keep that token local/server-side.

```powershell
cd C:\Users\AO\projects\bobdailybriefing\sports
npm install
set FOOTBALL_DATA_TOKEN=your_token_here
set SPORTS_FOLLOW_TEAMS=Australia,England
set NBA_FOLLOW_TEAMS=Lakers,Warriors,Knicks,Spurs,Mavericks
set NBA_FOLLOW_PLAYERS=Jalen Brunson,Victor Wembanyama,Stephen Curry
npm run dry-run:nba
npm run refresh
npm run refresh:nba
```

Use `npm run dry-run:nba` to inspect NBA only, or `npm run dry-run` to inspect the
combined document without writing `briefings-bob/sports-<date>` and
`briefings-bob/sports-latest`.

**Auto-refresh:** managed GitHub Actions run the production cadence. The Windows
scheduler remains a recovery option. After three successful PHT days for a
module, install its guarded local task:

```powershell
.\install-sports-schedule.ps1 -Module nba
```

NBA installs at 09:00 and 15:00 PHT, and tennis at
08:00 and 20:00 PHT. Each module writes a bounded ignored log. Transactional
writes preserve lanes committed concurrently by another module.

### NBA projections

PBA has been retired from the app, public page, and managed refresh schedule.
NBA projections use recent wins/margins, standing percentage, a small home
advantage, and back-to-back adjustment. Both teams need at least three completed
non-preseason games, with form no older than 45 days. Preseason, live, postponed,
and already-started games receive no new projection. Missing or stale form
means no estimate, rather than an invented 50/50 opponent.

These are heuristic estimates, not calibrated forecasts. Injuries and confirmed
lineups are displayed separately and do not change the model. No LLM API is used.
The NBA journal preserves the first directional pick and the last game-day
estimate, including toss-ups for probability scoring. Both Sports pages show
a prospective 300-game margin trial and Moderate and Strong tennis picks with
their coverage. Bookmaker odds and comparisons appear only in the signed-in
app, never on the public page. See
[Sports scoring and checks](sports/TRUST.md) for the timing and archive rules.
Run `npm --prefix sports test` to test locally.

## Model API generation

Weekly Mirror uses `claude-haiku-5-5` at low effort; saved-record Ask Daybook uses
the same model at medium effort to improve evidence selection and concise synthesis.
Ask with **Also check the web** continues to use the configured OpenAI model.
The daily briefing, dossiers, meeting briefs, Markets panel and Deep Research
keep their existing models; radar catalysts retain Claude Opus 5.5.
Haiku uses the native Messages API, requires a saved-record lookup before an Ask
answer, and retains the existing citation checks. Usage is recorded per call,
including rejected or truncated answers. Requests over 100,000 input tokens
(including cache reads and writes) are billed in a separate `/over-100k` ledger
entry so the higher Haiku rate is applied correctly.

Ask interprets explicit sentence, bullet and word limits before answering, and
distinguishes describing the person from describing their work or life beyond
work. Both providers check format, word count and citation refs before saving an
answer. A failed check gets one rewrite using the same conversation evidence,
with tools disabled; a second failure is not saved. Short or personal-description
requests omit follow-up suggestions. A conforming answer costs no extra call.
Answers lead with the central point and include only details that answer the
question, resolve ambiguity or supply a material qualification. One-sentence
answers default to a 30-word ceiling (an explicit word limit overrides it).
Short personal descriptions focus on the core role and one defining aim rather
than listing clients and claim types; explicitly requested names are retained.
Comparison figures and recorded invalidators remain specific.
Profile facts come through cited lookups; the prompt carries account aliases
only to help retrieval. Questions about one attribute omit unrelated record
fields, and descriptions preserve the difference between an aim and an achievement.

Before deploying these two functions, set `ANTHROPIC_API_KEY` in **Firebase
Secret Manager** (the GitHub radar secret does not automatically populate it):

```powershell
firebase functions:secrets:set ANTHROPIC_API_KEY --project pokerhq-a67e4
firebase deploy --only functions:bobdailybriefing:generateWeeklyMirror,functions:bobdailybriefing:askDaybook --project pokerhq-a67e4
```

The static app changes need the normal Pages publish as well. Verify a weekly
read and an Ask question with the web checkbox both off and on after deployment.
Offline adapter tests cover tool replay, lookup limits, citation filtering,
refusals, truncation, credentials and pricing tiers. These are protocol checks;
answer quality and real latency still need comparison on representative inputs.

For a small paid smoke test against Haiku using synthetic notes only (no
Firestore writes), supply `ANTHROPIC_API_KEY` in the environment and run
`npm --prefix functions run sync:shared-core` followed by
`node functions/haiku-smoke.js`. It checks a weekly read, a cited saved-record
answer, a missing-record answer, and five scope/format cases including
"Describe me in 1 sentence", work-only, beyond-work, three bullets and a word
limit, plus a crowded profile, explicitly requested client names, a numerical
comparison and a recorded invalidator. These synthetic checks do not establish
accuracy on all real questions.

The browser app does not call OpenAI directly. It calls the Firebase callable
function `generateBobDailyBriefing`, which keeps the API key server-side.

Setup:

```powershell
cd C:\Users\AO\projects\bobdailybriefing\functions
npm install
firebase functions:secrets:set OPENAI_API_KEY --project pokerhq-a67e4
firebase functions:secrets:set OPENAI_WEBHOOK_SECRET --project pokerhq-a67e4
npm run deploy
```

After deploy, sign in to the app and use `OPENAI GENERATE`.

Create an OpenAI project webhook subscribed to response completion events and
point it at the deployed `openaiWebhook` function URL. The 15-minute poller is
retained only as recovery if webhook delivery fails. See
[`docs/phase-1-operations.md`](docs/phase-1-operations.md) for cutover steps.

Morning 5 web-push setup and verification are documented in
[`docs/phase-2-delivery.md`](docs/phase-2-delivery.md).
The review-state model and metric definitions are documented in
[`docs/phase-2-review-loop.md`](docs/phase-2-review-loop.md).

The prompt itself lives in one place — `lib/briefing-prompt-core.js`, shared by the
server generator and the app’s copy-prompt button, so what Bob can read is what
actually runs. The generated briefing is shaped by four things beyond it:

- **Grounding** — the insurance section is built only from the day's fetched
  news snapshot, and returned URLs are verified against what was supplied
  (`functions/briefing-evidence.js`).
- **Source links** — every story asks for the url of the article it came from.
  The generator requests the full list of pages its web search returned
  (`include: web_search_call.action.sources`) and keeps a story link only if it
  matches that list or the news snapshot; anything else is removed and counted
  in `briefing.links`. Insurance stays closed to the snapshot on a grounded day.
  Kept links open from the card's source chip ("Source matched" for the news
  feed, "Link verified" for a search result).
- **Display** — the 🌓 button opens a small menu: theme **Auto** (follows the
  device’s light or dark setting, live), **Light** or **Dark**, and text size **A−** /
  **A+** from 90% to 125%. Text size scales each page with CSS `zoom`
  (`--reading-zoom`), because the type is set in px; the header and overlays stay
  as they are. Both are kept in this device’s storage (`briefing_theme`,
  `briefing_text_size`); a theme chosen with the old toggle is kept.
- **Keyboard reading** — on a briefing, **J** / **K** move a gold ring to the next
  or previous story (the aha card first), **O** opens its source (and counts it
  opened), **M** marks it read or unread, **U** jumps to the next unread story.
  Like the Daily Boost keys, they do nothing while typing, with a modifier held, or
  behind an overlay; a held O never opens tab after tab.
- **Go deeper** — every briefing card has **Go deeper**: `generateStoryDossier`
  builds a short working dossier from a web search (summary, how it came about,
  up to five sourced figures, the BI and claims angle, who is exposed, exactly
  three questions for a client, what would change the read, and sources kept only
  when the search returned them; `functions/story-dossier.js`). It opens under the
  card, is kept per account (`briefings-bob/dossiers-<uid>`, latest forty, keyed by
  `storyDossierKey`) so reopening costs nothing, and **Save to Evidence** files it
  with its sources. Owner-only, ten new ones a day (`DOSSIER_DAILY_CAP`), metered
  as `story-dossier`.
- **No reruns** — the prompt carries the headlines and watch lines of the last
  three briefings (`buildRecentBriefings`, same-day skipped). A story on the same
  event comes back only if something material changed, as “Update: …” opening
  with what changed; otherwise it is left out, and the watch line may not repeat
  the last two unless that event is decided or due. `countReruns` records
  declared updates and silent repeats on `briefing.context.recent`, and the
  verification line reports them (“Nothing re-run from your last 3 briefings”).
  The copied AI prompt builds the same block from the loaded history.
- **Today’s aha** — every briefing asks for one non-obvious read (`aha`): a
  connection between two stories from different sections, a second-order effect
  further downstream than any source goes, or a contrarian case that the
  consensus reading is wrong — with a 2–4 step chain, the headlines it is built
  on, and one checkable `wrong_if` signal (the nearest one that bears on those
  stories, and one that will actually be published in a form that answers it).
  Its title must be the step beyond what the linked stories already say. It must
  not restate a relevance line or a first-order consequence, leans early rather than safe, never advises a trade,
  and is null when nothing clears the bar. `cleanAha` in
  `lib/briefing-prompt-core.js` (shared by the generator and the paste path)
  bounds the fields and keeps only links that name a story in the briefing; the
  app shows it as a card at the top, with chips that jump to those stories, and
  in the Markdown and PDF exports.
- **Reader feedback** — each briefing card has ▲ More like this / ▼ Less like
  this (the newest vote on a story counts; the same button takes it back). Votes
  sync on the Daily Boost days, and the generator turns the last 30 days into a
  READER FEEDBACK block of up to ten examples each way plus a per-section tally
  (`buildReaderFeedback` in `lib/briefing-prompt-core.js`), with rules that it
  steers priority only, never overrides grounding, the budget or relevance
  levels, and is never reported back. The verification line shows “Tuned by
  your feedback: N more, M less.” **Copy AI prompt** carries the same block,
  built on the device from the synced votes, so a briefing generated in an
  outside AI and pasted back is steered by them too (votes on a pasted briefing
  are saved like any other).
- **Standing context** — Bob's open decision-journal calls with their
  invalidation lines, confirmed/forming Radar setups, and event markets past the
  research gate are put in front of the model as private state
  (`functions/briefing-context.js`). Stories that bear on a named call are said
  to do so; connections are never manufactured, and the briefing never
  recommends an entry, exit or size. Missing feeds degrade section by section
  and never block generation.
- **Verified figures** — PSEi and USD/PHP come from the `radar-ph` snapshot;
  ASX 200 and the S&P 500 from Yahoo; the Metro Manila forecast from open-meteo.
  The model is given the real numbers and forbidden from producing its own, then
  the server overwrites the fields anyway and **blanks any figure no source could
  confirm** (`functions/market-facts.js`). Every value carries its as-of date and
  source, shown under the ticker’s “As of / details”. Prose — the peso driver, the
  weather impact note — stays the model’s.
- **Watch follow-up** — the previous briefing's `watch` line is carried into
  today's prompt and graded `advanced`, `stalled`, `resolved`, `dead` or
  `no_news` in `watch_followup`, rendered as the LAST WATCH card. Same-day
  regenerations are skipped so the model never grades its own line.

Section quotas are a budget, not a floor: at most 14 stories overall and 4 per
section, spent on insurance and interruptions first. Sections may be empty, and
a quiet day is expected to produce a shorter briefing rather than a padded one.

Notes:

- ChatGPT Pro is a ChatGPT subscription, not the API endpoint.
- This app uses the OpenAI API through Firebase Functions.
- The default model is `gpt-5.5`; override with `OPENAI_MODEL` if needed.

### Daybook Calendar

Home > Calendar combines a PokerHQ-style month grid and list agenda, with private manual events in `briefings-bob/calendar-events-{uid}`. Updates use transactions, per-event timestamps to detect conflicting edits, and a 250-event limit. Imported account meetings come from the existing next-36-hour feed, and all-day entries (leave, public holidays; title and dates only) from the same linked calendars for 90 days, stored as `days` in `meetings-{uid}`. Zoho People leave and holidays arrive through Zoho's own sync to Google Calendar or Microsoft 365. The section is not a full external calendar sync. It also reads decision review dates, working-question deadlines from Command preferences, saved flight samples as tentative travel plans, and campaign booking deadlines. Calendar reads saved data only and makes no model calls. `.ICS` export includes the selected month and category, uses exclusive all-day end dates, and preserves meeting UTC times. No external calendar writes or reminders are created.
