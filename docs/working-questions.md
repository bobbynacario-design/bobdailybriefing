# Working questions

Open Research → Questions & Evidence. Create a named set or select an existing one, enter the question and its purpose, and save it. Search terms drive Find evidence; use a short topic rather than a full sentence for broader results. Save search results into the same set.

Keep your assessment and unresolved evidence requests in their own fields. A target date and Active/Closed status help distinguish ongoing work. Mark evidence reviewed records a checkpoint; the counter measures saved items added after that checkpoint, not newly published articles or automatic monitoring.

Export research note downloads Markdown and displays a copyable version. It separates personal assessment from saved excerpts, with source labels, capture dates, and app references. Excerpts are compact snapshots, not verified quotations. Open source remains the route to the original record.

## Saving findings from the Library

1. Search Reports for a phrase and open a matching heading. Use the section menu to move between findings.
2. Use **Save section** to capture the matching excerpt or the start of a section. To choose your own passage, highlight it in the reader and use **Save selection**. This works even in HTML with no headings. **Save to Evidence** keeps the report reference and a summary.
3. Review the excerpt, limited to 420 characters. Check the suggested source link, choose another available citation or paste an HTTP or HTTPS link. Add an optional personal note and choose your working question.
4. In Evidence, **Open source** reopens the report at the saved heading. **Source ↗** opens the external link when one was saved. If a heading changes or the report is removed, your saved excerpt is still available.

For example, search the bundled Mindanao report for “Rapid evidence collection”. Save that section, then choose “Documentation templates” and save it to the same set. Each appears separately in the exported research note. Saving the same section again is treated as a duplicate. A distinct text selection can be saved separately.

**Sources** includes web links in the document and available citation records from newly generated reports. A citation without a unique text match stays at report level. Source links are supplied references and require independent checking. Legacy reports do not acquire missing source links automatically.

**Compare reports** uses the selected report as the baseline and the open report as the current edition. It compares text and links without a model call. A renamed heading appears as a removal and addition. Excerpts show the first text difference. **Figures and dates** checks the full text under each matched heading, showing up to 12 distinct removed and added values per side with nearby text. It counts repeated values and ignores reordering. A value can change meaning without changing its spelling. Use **Open original** or **Go to section** to verify the context.

Working questions use the existing account-scoped evidence document and transactional conflict handling. Unsaved form drafts survive in-app selection changes during the session. Save before closing the app. Signing out clears session drafts. Existing sets remain valid without a question. Creating a working question and collecting evidence require no model calls.

## Asking about selected reports

1. Open **Ask my Library** in Reports. Select one to five reports. You can change filters or load older reports without losing your selection.
2. Enter a question and choose **Preview passages**. This free local search ranks up to four passages per report. If the preview misses an important passage, try words from its heading or text.
3. The owner can choose **Ask selected reports** and confirm one paid Ask Daybook attempt. The server reads the chosen reports again and sends Claude the question, ranked passages, titles, dates and headings. It excludes web search, profile data, earlier conversations and other reports.
4. Check each quotation against its linked heading. The server omits findings with unmatched quotations. A matching quote can still be misinterpreted, and the passages may omit relevant details elsewhere in the report.
5. Use **Save answer to Evidence** for a snapshot. Reopen the answer in **Earlier questions** to follow its citations. For a durable link to a particular finding, also save the original section.

## Reviewing recurring reports

Open **Review** in the reader. Mark a favourite, record your conclusion, choose **Still current**, **Revised** or **Unresolved**, and set the next review date. To link editions, choose a loaded report under **Previous edition** and save. In **Compare reports**, **Compare with previous** can retrieve that linked edition even when it is outside the current page.

The Library filters apply to loaded reports. **Review due** includes today and overdue dates in Manila time. **Upcoming reviews** lists future dates. Change or clear the date after reviewing. Reviews are saved to your account and do not trigger reminders, report refreshes or paid requests.

### Creating an updated edition

The owner can select **New edition** in the reader. Review the original topic or the suggested topic based on the title. Edit any dates and choose the model. **Generate** shows the cost confirmation. Cancelling that confirmation keeps the draft and sends no request. **Remove link** keeps the topic for an independent report.

The new search uses the usual deep research settings. It does not send the earlier report body or private review as context. The new report and previous edition link are saved together when the job starts. When the result is ready, open **Compare reports** to view both saved conclusions, links, figures and text. From an older report, **Open next edition** opens a linked successor in the loaded collection and compares it with the original. Load older reports if a successor is outside the current page.

### Keeping the evidence behind a decision

1. Select the relevant heading and open **Review**. Save changes you want to keep in the Library. **Draft decision** copies the conclusion, review date and current passage into a journal draft. You can also start from a Library answer or a saved report finding in Evidence.
2. Edit the decision and choose **Save decision**. Editing the reason leaves the source snapshot intact.
3. Expand **Research behind this decision** in the journal. Each saved excerpt opens its report by ID and heading, including reports outside the loaded page. If a report is removed the excerpt remains in the journal. Earlier decisions without report IDs cannot be linked automatically.

Validation: full test suite; legacy normalization, question round trips, export structure, and simultaneous question/evidence edits; browser fixture covering create, save, search, attach evidence, review checkpoint, export preview, and draft preservation. The fixture does not write production data.
