# Question Index improvement plan

Timestamp: 2026-12-25T17:05:31-06:00

Completed 25 December 2026. All four items passed the integrated repository and headless Chrome checks. The local verification report is in `reports/question-index-implementation.md`. Video playback and spoken screen reader feedback were not tested.

## Coordinator instructions

When implementation starts, the lead agent coordinates four specialists in one working tree. Give each specialist this plan, its numbered section and the shared rules below. All agents follow `AGENTS.md` and `$search-index-curator`. The coordinator owns this checklist, the browser runner, builds, integrated checks and the evidence under `reports/`.

| Specialist | Assignment | Start implementation when |
| --- | --- | --- |
| 1. `click` | Browser events and first-click navigation | The coordinator has verified all four baseline observations and saved the original reference order. |
| 2. `destination` | Result grouping, episode links and filter recovery | Item 1 passes for question links, Watch and blur. |
| 3. `passage` | Reference parsing, retrieval, ranking, validator parity and `queryTests` | Item 2 passes the archive check and the grouped `sues` case. |
| 4. `paging` | Incremental rendering, keyboard focus and counts | Item 3 passes, the archive check still passes and the coordinator has verified the new order against the original. |

### Dispatch and handoffs

1. **Coordinator setup.** Record the revision, pre-existing changes and runtime versions. Preserve unrelated work. Build with `npm run check:site` and serve the result as described in shared verification. Create the browser runner below and share its scenario interface and the same build with all specialists.
2. **Parallel preparation.** Each specialist reads the assigned code and writes only its browser scenario, `tests/browser/question-index-<name>.cjs`. Use the name from the table, such as `click`. Include independent baseline observations and acceptance assertions. Draft Node fixtures without adding failing tests to the shared suite yet. The coordinator completes the baseline below before releasing item 1.
3. **Implementation in order 1, 2, 3, 4.** All four specialists edit `search.js`. Items 2 and 3 also share `search-core.js` and `site.js`. Items 2 and 4 share the search layout. The coordinator authorizes one writer at a time. That specialist rereads the integrated files and edits only the assigned section's paths and tests. Other specialists can review read-only. Resolve any additional file ownership with the coordinator before editing.
4. **Specialist handoff.** Stop editing and send the coordinator the changed paths, focused commands and results, browser assertions ready to run, the handoff details in your section and any unresolved cases.
5. **Coordinator acceptance.** Review the diff and new files. Run `npm run check:site` and exercise the current and earlier scenarios against that fresh build. Share the results with the specialist and record them. Return any regression to its owner with a reproducer, pause dependent edits and repeat the affected checks after correction. Release the next specialist only when all applicable checks pass.

**Specialist test scope.** Add focused Node tests in `tests/search-<name>.test.js` where logic can be tested independently. Item 3 also owns the TypeScript tests named below. Run `npm run check:js` and `npm run test:search` for each handoff, plus `npm run check:types` for item 3. Only the coordinator runs commands that clean `dist/`, regenerate data, render Hugo or write shared reports. Run these commands sequentially.

**Browser runner.** The coordinator creates `tests/browser/question-index.cjs` using installed `puppeteer-core` in headless mode. Provide each scenario with the local base URL, a fresh browser context, readiness checks and navigation interception. Default to acceptance checks for all four scenarios or a named one such as `node tests/browser/question-index.cjs click`. Keep browser checks opt-in and the default tests network-free. Close browsers and the local server after use.

### Baseline before any implementation

Run `node tests/browser/question-index.cjs --baseline` against the unchanged build. This mode collects observations without running acceptance assertions. Each scenario returns its evidence to the coordinator even if another fails. Save the evidence under `reports/` before evaluating it. Mark setup, runtime or incomplete capture failures as blocked. Resolve them and investigate unexpected observations before releasing item 1.

- **`click`** - Use the focused input and real pointer actions in item 1. Record link attachment at press and release, navigation and Watch requests. Keep the title and Watch attempts independent.
- **`destination`** - Capture the actual `Krampus` result link and open its URL directly in a fresh page. Record the 119 index hits and zero visible episode cards. Bypass the click defect here. Reserve grouping and archive coverage assertions for item 2.
- **`passage`** - Search `Exodus 1:1` in Relevance order with no Episode restriction. Expand all batches and read the final list once. Save the 366 ordered, unique `(content_path, row_index)` pairs in `reports/question-index-order-before.json` before checking that 281/66 is at position 251.
- **`paging`** - Filter by Episode 291 alone. Expand from 100 to 119 and record focus, the next Tab target and the first new title's position in the viewport. This reproduces focus loss independently of the grouping rules.

Record the archive revision, a checksum of `site/data/questions.json` and the browser's MiniSearch version for the baseline, the item 3 ranking and the item 4 pagination run. Before each comparison, confirm the checksum and runtime match the baseline. If either differs, pause the comparison and resolve the mismatch. Use `search_id` only within a build because it depends on array position. Keep the original capture intact during subsequent runs.

## Shared rules

**Processing order.** Build the shared query model, retrieve candidates, apply the Episode restriction and check matches, then sort the complete result set. Collapse title-only duplicates in that order. Count and paginate the resulting entries. Keep the original query text for the input and URL. Derive search terms and any parsed reference separately.

Preserve numbered and special streams, aliases, highlighting, all sort modes and timestamped Watch links. Keep the existing Hugo and MiniSearch setup. Leave transcripts, curated answers, permanent card links, dependency upgrades and unrelated UI work outside scope.

Examples use the 15,720 questions on 304 pages at `d7f06fa`. Pairs such as `291/49` mean episode 291, question 49. Positions are one-based. Counts after grouping and ranking are expected outcomes for this snapshot. The local reports under `reports/site-evaluation-2026-12-25/` are ignored by Git. The checks below stand on their own.

## 1. Make the first click work

**Failure.** While the search field still has focus, the first pointer press on a result triggers a second search as the field commits its value. The pressed link leaves the DOM before the click completes. Both episode titles and Watch links are affected.

- [x] `site/assets/js/search.js` - Use `input` for Search text and Episode, and `change` for Sort. Remove redundant blur-time rendering. Initialize from the URL once and keep Clear explicit. Reset the batch only for an actual setting change or Clear.
- [x] In the `click` scenario use real keyboard and pointer events. Wait for readiness, type into an empty field, confirm focus, register the navigation observer and click once. Avoid Tab, Enter, prefilled URLs and scripted link activation in this test.

**Acceptance checks**

| Action | Expected outcome |
| --- | --- |
| Type `mummies` and click the first title | One navigation opens 291/49. Repeat with `psalm 82` for 164/40 and Episode 291 alone for 291/1. Check the selected card is visible in each case. |
| Start fresh and click Watch after typing | One new tab. The search page retains its results and URL. Verify the intended video ID and start second against the source row. For `psalm 82` the first row is 164/40, `l7sVUZAXkas` at 9,369 seconds. With Episode 291 alone it is 291/1, `fiK61qtNze0` at 795 seconds. |
| Type `sues` and click the title | The first click navigates to episode 289. After item 2, expect one unfiltered episode link, 86 visible cards and no Watch action on the episode-only result. |
| Blur without selecting a link, including after Show more | The original link stays connected. Count, batch and history stay unchanged. Verify one update per sort change, initial URL hydration and Clear separately. |

Observe new browser targets and intercept requests **before** the Watch click. Block external video traffic for new tabs as well as the opener. Capture the initial requested URL even with `noopener noreferrer`. Accept either supported YouTube URL form with the correct ID and elapsed time.

**Handoff from `click`.** Identify which events reset the batch. Supply assertions for the coordinator to verify that blur preserves the pressed node and one click navigates. For `sues`, check navigation here and leave grouping and visible cards to `destination`.

## 2. Keep the selected question visible

**Failure.** `Krampus` returns 119 title matches. Passing that text to episode 291 hides all 119 cards. In the full-title test, 301 of 304 episodes hid every card. A nonzero count can also conceal the selected question.

- [x] `site/assets/js/search-core.js` - Use the shared alias-aware matcher to classify the full query against the question and both answers, the title, and their combination. Exclude timestamps from classification. Skip classification when there are no search tokens, including an empty query.
- [x] `site/assets/js/search.js` - Apply the rules below in order. Preserve the original index query, Episode and Sort settings on return. Always leave the question's video target independent of the episode filter.

| Match | Entry and destination |
| --- | --- |
| Question and answer fields together satisfy the query | Keep the question even if its title also matches. Forward `q` only after the visibility check below. |
| Only the episode title satisfies the query on its own | Keep the first title-only occurrence per `content_path` in the selected order. Link to the unfiltered episode. Retain independently matching questions from the same episode. |
| The query needs both title and question content | Keep each question and its Watch action. Open the episode without `q`. Keep the original query intact on the index. |

- [x] **Check destination visibility separately.** Compare the proposed filter with text equivalent to the episode card's `data-filter-text`, including its time and Hugo's plain-text fields. Indexed text can retain HTML tags. Omit `q` on a mismatch or uncertainty. A time token alone cannot justify forwarding a mixed query. Avoid fetching episode pages during search. Verify this decision against actual rendered cards in tests.
- [x] `site/layouts/search/list.html` - Label an episode-only result with its title and number where available. Omit the question number and Watch action. Preserve highlighting and provide a focusable title for both entry types.
- [x] `site/layouts/questions/single.html` and `site/assets/js/site.js` - Offer Reset when an active episode filter hides every card. Clear the input and only its `q` parameter, restore cards, remove stale highlights and automatic reveals, preserve the reader's explicit expansion choice and return focus to the input.
- [x] `site/assets/js/site.js` - Decide whether to reveal a matching expanded answer using the visible question and short answer. Exclude Watch text and the timestamp from this decision. A visible card can still hide the passage that matched.

**Acceptance checks**

| Query or action | Expected outcome |
| --- | --- |
| `Krampus` and `Hysterical Context Error` | One episode entry each, opening 291 with 119 cards and 208 with 64. |
| `Octember` | Two episode links for 19 and 71 despite identical titles. |
| `mummies` and `noah` | Keep all 47 `mummies` results. Episode 291 retains its three filtered cards. On the Fallen Star special, `noah` reveals and highlights the expanded answer for question 30. |
| `John 1:42` | On 94/39, verify that the index and episode page both reveal and highlight the citation in the expanded answer. The `42` in the Watch time `2:34:42` currently prevents the episode page from revealing it. |
| `Krampus mummies` | Keep 291/14, 291/49 and 291/50 with distinct Watch links. All three can share an unfiltered episode URL. Check that each selected card is unhidden. Direct scrolling is outside scope. |
| `pharoah` within episode 274 | The spelling alias gives 94 raw hits. Expect one unfiltered episode entry and four filtered questions, 37, 38, 43 and 71. |
| `em unknown` and `em` within episode 192 | Question 10 matches the indexed `<em>` markup. For `em` only question 18 of eight indexed hits survives the current filter. Preserve each question and omit any filter that would hide it. |
| Reset an old episode 291 link ending in `?q=Krampus&source=test#episode-question-list` | All 119 cards return, focus is on the input, the other parameter and fragment survive, and reload keeps the filter clear. |

**Archive check.** Search each full title and inspect that episode's own entries. Assert coverage before visibility. Expect 304 episode links plus 135/7, 55/28 and 7/30 as independent question matches. Require zero missing expected entries, zero empty destinations and zero hidden selected cards. Compare by `content_path` and `row_index` within the same build. Two questions can share a timestamp.

**Handoff from `destination`.** Supply the archive and grouped `sues` assertions for the coordinator to run. Give `passage` the matching and filter decisions to preserve. Give `paging` the shared renderer and focusable title selector for both entry types. Identify episode entries by `content_path` and questions by `search_id` within the build.

## 3. Put explicit passage references first

**Failure.** Global search normalizes twice, while episode filtering normalizes once. Some references disappear before ranking. Others lose to unrelated numbers. The only literal `Exodus 1:1` citation currently ranks 251st of 366.

- [x] `site/assets/js/search-core.js` - Normalize compact forms and numbered books in a single repeatable pass. Separate a leading book number and a trailing chapter number before resolving written ordinals. Applying normalization twice must give the same value as once. Support `John3:16`, `Daniel7` and numbered John while preserving existing abbreviations.
- [x] `site/assets/js/search.js` and `site/assets/js/site.js` - Build the same model from original input on the index and episode pages. Remove the extra normalization in global search. Keep loose search terms separate from the exact book, chapter and verse parsed before punctuation is lost.
- [x] `src/site/search-alias-validation.ts` - Align its book list and normalization order with the browser. Test normalization parity in `src/site/search-alias-validation.test.ts` and the browser matcher tests. The validator checks exact indexed tokens. Test prefix matches, supplemental retrieval, returned identities and order in the search runtime.
- [x] `site/data/search-aliases.json` - The `passage` specialist owns only `queryTests`. Add exact-token checks for `First Samuel28` and `First Chronicles21`. Use `expectedMatches` with the source `questionPage` and `timeLabel` for 143/6 and 285/60 respectively. Keep the existing spaced forms and alias groups unchanged. The coordinator runs `npm run build:search-index` before validating the updated file.
- [x] **Include written ordinals in retrieval.** For a single verse reference to a numbered book, run the numeric lookup and pass the equivalent written form directly to MiniSearch, even when the numeric lookup finds candidates. Do not normalize the written form back into digits. Apply the Episode restriction to both sets, merge by `search_id` and retain the primary score on overlap. Admit additional rows only for an exact reference in a single field. Recognize both forms in the shared content matcher and destination filter without a global `second` to `2` alias.
- [x] **Prioritize exact references in Relevance order.** Apply this rule only when the query specifies a single book, chapter and verse. Recognize a complete reference within one field at a time, including the start of a cited range. Require the right book and complete digit boundaries. Keep prose, multiple references and chapter-only queries on the ordinary ranking path. Preserve broad candidates and their original score and tie-break order within each group. Place exact matches first before grouping and pagination. Keep Newest, Oldest and Timestamp ordering unchanged for identical candidate sets.

**Acceptance checks**

| Query or comparison | Expected outcome |
| --- | --- |
| `First Samuel28` and `First Chronicles21` | Normalize to `1 samuel 28` and `1 chronicles 21` in one pass. Keep the four and eleven current results respectively. Open the original forwarded queries and verify each selected card survives. |
| `2 Kings 19:12` and `Second Kings 19:12` | Both currently return zero. Retrieve 185/55 with “Second Kings 19:12” in its short answer, give it exact priority and keep it visible. Repeat the content check without the 3:53:21 timestamp, whose final digits would otherwise satisfy the `2` prefix. |
| `Exodus 1:1` | Rank 281/66 at 3:51:27 first. Retain the other 365 results in relative order. Give no exact priority to verse 11 or numbers spread across fields. |
| `Exodus 12:40` | Keep all 11 results. Start with 285/77, 30/5, 93/22 and 111/2, followed by 172/11. The first four cite the passage, including `12:40-49`. The fifth mentions 1265 BC and 40 years. |
| `1 John 3:1` and `John 3:1` | 153/40 earns exact priority for the epistle only. A loose Gospel match can remain. Test both “1 John” and “First John” in isolated fields. |
| Compact and spaced forms | Compare sets of question identities for `John3:16` and `John 3:16` (7), `Daniel7` and `Daniel 7` (15), `Ps82` and `Psalm 82` (12). Keep all nine `1sam28` hits. Eight match question content. The mixed hit 177/67 keeps its Watch action and omits `q` on its episode link. |

Add a fixture with a numeric-only hit, a written-only hit, a row containing both forms and a loose written match. Verify one occurrence per question, the original score on overlap, exclusion of loose supplemental hits and enforcement of the Episode filter. Recheck item 2 with the final matcher and forwarded URLs. Test retrieval, content eligibility, ranking and destination visibility separately.

**Handoff from `passage`.** Show `paging` where to access the complete ordered, grouped entries and highlight model before slicing. Return the full `Exodus 1:1` sequence in the baseline format. The coordinator runs `npm run check:search-aliases` and `npm test` and repeats the archive check.

**Order check before item 4.** The coordinator takes a copy of the original sequence, moves only 281/66 to the front and compares all 366 positions with the item 3 result. Reject missing, duplicated or reordered entries among the other 365. Save the accepted sequence separately in `reports/question-index-order-ranked.json` and release `paging` only after this comparison passes.

## 4. Preserve position across Show more

**Failure.** Expanding episode 291 from 100 to 119 currently drops focus to the page body. Tab returns to question 1. On a 390 by 844 viewport the first new card was about 26,240 pixels down the page.

- [x] `site/layouts/search/list.html` and `site/assets/css/site.css` - Put the native Show more button after the list. Keep a persistent polite count region with `role="status"` outside the list. Check the button's width and focus indicator at desktop and mobile widths.
- [x] `site/assets/js/search.js` - Cache the final ordered, grouped entries. On a new search replace the list. On Show more append up to 100 entries from the actual displayed count with the same renderer. Preserve old nodes and highlights. Avoid a new query or history write on expansion.
- [x] Focus the first added title before hiding a finished button. Prevent automatic scrolling during focus, then bring its card into view once. After layout the focused link must be visible, even if the card is taller than the viewport. Update the count once per activation. Leave focus in the active control on a settings change.

**Acceptance checks.** The raw and displayed counts below refer to the reviewed snapshot. Apply grouping to the entire sorted list before slicing.

| Query and order | Raw hits to entries | Expected behavior |
| --- | ---: | --- |
| No filters | 15,720 to 15,720 | Show 100, 200, then 300. Focus positions 101 and 201 after expansion. Earlier cards remain connected and in order. |
| Episode 291 | 119 to 119 | Focus 101 before hiding the button. Tab reaches that question's Watch link. |
| Episode 276 or `separation`, Newest | 100 to 100 or 157 to 100 | No button at exactly 100 displayed entries. Check shorter and empty results too. |
| `questions`, Oldest | 1,167 to 235 | Position 101 is the highlighted episode 121 title. Tab goes to episode 122, then 122/33. Neither episode-only entry has Watch. |
| `ski`, Newest | 251 to 200 | Episode 169 spans the raw boundary and appears once at position 98. Positions 100 and 101 are 167/34 and 167/51. Hide the button at 200. |
| `fas`, Newest | 149 to 101 | Append and focus the single remaining entry, 8/25. |

Repeat with Enter, Space and pointer activation, including at 390 by 844 pixels. Tab from the last old link to the button. After expansion, Shift+Tab from the first new title should return to that old link. Verify earlier node and highlight identity, unique entries, one count update and no duplicate navigation. Change Search text, Episode and Sort separately after expansion. Each change must reset to the first batch with the right total. Check actual spoken feedback with assistive technology before claiming it was verified.

**Handoff from `paging`.** Supply assertions for desktop and mobile focus, title navigation, forwarded filters and Watch targets on appended questions. Check that blur preserves the expanded batch and Clear restores the initial batch. Return the full sequence after expanding `Exodus 1:1` through all 366 entries. The coordinator compares every position against `reports/question-index-order-ranked.json` during integration. Standalone acceptance tests must run without prior reports. The coordinator owns both cross-build comparisons.

## Shared verification and completion (coordinator)

- [x] Record all four independent baseline observations, each specialist's handoff and both order comparisons. When the archive grows, recheck identities and capture a matching baseline from the unchanged implementation before updating counts.
- [x] If index inputs or generation change, rebuild through `npm run build:search-index` before validation. Run `npm run check:js`, `npm run check:search-aliases` and `npm test`. Run `npm run check:site` before the final browser checks. It regenerates data and search files and renders Hugo. Inspect generated diffs and leave generated question stubs untouched.
- [x] Serve the fresh `site/public` render locally under `/ancient-egypt-and-the-bible/`. Run `node tests/browser/question-index.cjs` with the runtime the page declares. At this revision the page loads MiniSearch 7.1.2 and the installed builder uses 7.2.0. Record the actual runtime. Confirm the search page retains its single heading at level one and its `noindex` directive.
- [x] Record before and after results, grouping, navigation, reference order, focus and any unverified cases in `reports/question-index-implementation.md`. Run `git diff --check` and inspect changed paths, including untracked files. Mark each item complete only after its checks pass. Close the plan after the combined browser run and repository checks pass.
