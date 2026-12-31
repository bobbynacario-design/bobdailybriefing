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

**Compare reports** uses the selected report as the baseline and the open report as the current edition. It compares text and links without a model call. A renamed heading appears as a removal and addition. Check the full text for other changes, especially in long sections.

Questions use the existing account-scoped evidence document and transactional conflict handling. Unsaved form drafts survive in-app selection changes during the session; save before closing the app. Signing out clears session drafts. Existing sets remain valid without a question. No additional model calls, background jobs, or database rules are required.

Validation: full test suite; legacy normalization, question round trips, export structure, and simultaneous question/evidence edits; browser fixture covering create, save, search, attach evidence, review checkpoint, export preview, and draft preservation. The fixture does not write production data.
