# UI State Matrix — Find Test Executions

> **Author:** Agent A — Senior Product Designer / UI/UX Specialist  
> **Phase:** Phase 3 — **v2 Revised (Aligned to Handoff 2 Verified `service-api:5.15.6` Constraints)**  
> **Scope:** Complete specification of all **16 required UI states (`S01`–`S16`)** PLUS **4 newly verified operational states (`S17` `429 search_busy`, `S18` `409 anchor_filter_modified`, `S11b` `K ≤ 18` zero-filter / `OPERATOR` fallback, `S11c` `anchor_horizon_exceeded`)** + trilingual copy (`en`, `zh-CN`, `zh-TW` HK FinTech register).  
> **Verification:** Every state maps 1:1 to verified HTTP status codes & `QUERY_CONTRACT.md` §4.2–4.6. Zero `[Pending Agent B Verification]` tags remain.

---

## 1. Global Completeness & Decision Integrity Rules

Every rendered state inside *Find Test Executions* MUST obey four invariant rules:

1. **No Silent Truncation:** If only a subset of Launches was queried (e.g., `launchesLimit` cap, time-window default, or bounded fan-out ceiling), the boundary MUST be explicitly disclosed directly above the results table — **never** presented as an unrestricted all-time project result.
2. **No Fabricated Counts:** If exact `totalElements` or facet counts are unavailable or unreliable from the API (`total === null`), display `Showing {start}–{end} · More available` (or `Showing {start}–{end} (total count unavailable)`), **never** fabricate `of {items.length}` or rounded estimates unless labeled strictly with `≥`.
3. **No Stale Cross-Query / Cross-Project Bleed:** Every search dispatch increments a monotonic `searchEpoch` and attaches an independent `AbortController`. Late responses from cancelled, timed-out, superseded, or prior-project requests are **discarded silently**. Switching active project (`switchProjectSafely`) immediately wipes all cross-launch search state and cached return snapshots (`PD-DI-31`).
4. **No Silent Mutation of Diagnostic Context:** Transitioning across States 1–14 MUST NEVER mutate `shared.q`, `shared.attrs`, `scopeId`, `windowOpt`, `groupBy`, `anchorLaunchId`, `compareState`, `failuresLocal`, or the hash URL. Only State 15 (`Successful diagnostic navigation`) intentionally transitions Project Dashboard state.

---

## 2. Complete 16-State Matrix

| # | State ID & Name | Trigger Condition | Visual & Layout Treatment | Completeness / Honesty Rule | Recovery / Primary Actions | Accessibility (`role`, `aria-live`, Focus) |
|---|---|---|---|---|---|---|
| **S01** | **Initial / empty state** | Modal opened fresh with no prior cached results (first open in session, or after clicking `Reset` / project switch). May hold pre-seeded draft text from `pj-global-search` without auto-submitting. | Compact centered modal (`min-height: 360px`). Calm editorial prompt panel (`--surface-2`, `1px dashed var(--line-2)`): search icon (`20px`, `--ink-3`), concise title, 1-line explanation contrasting cross-launch discovery vs local filter, and explicit default search boundary caption (e.g., *Default scope: Last 14 days*). 2–3 lightweight **clickable example hint chips** (domain-neutral + discovered attribute hint if available, e.g., `status: Failed`). | Clearly states the active default time/launch window **before** user clicks Search. If `pj-global-search` pre-seeded text, displays a quiet note: *"Copied from current view filter — local filter unchanged."* | Focus in primary query input. Type & press `Enter` or click **`Search`**. Toggle **`Filters`**. `Esc` / **`Close`** dismisses without side effects. | `<dialog aria-modal="true" aria-labelledby="fte-title">`. Initial focus → `#fte-query-input`. No alert fired. |
| **S02** | **Search in progress** | User clicks **`Search`** (or presses `Enter`, or changes page / pageSize). Latency `0 ms – 2,000 ms`. | Reuses existing `.pj-progress-bar-box` + `.pj-progress-track` with `.pj-progress-fill.indeterminate` (`3px` `--slate` animated strip), live label (`Searching across launches…`), right-aligned **`Cancel`** button (`.btn.btn--sm`), plus 6 shimmer skeleton rows (`.pj-skel.pj-skel-row`, `36px`). Prior result rows are dimmed (`opacity: 0.45`, `pointer-events: none`) during page flip or replaced by skeletons on new query so stale data is never misread as matching the new query. | Never displays old query's total count alongside new query's input without dimming/clearing the summary strip. | **`Cancel`** aborts `AbortController` immediately → transitions to `S07`. Editing inputs remains enabled to revise query; submitting cancels the prior request automatically. | Results container sets `aria-busy="true"`. Status region `role="status" aria-live="polite"` announces `"Searching across launches"`. Focus remains on control (or **`Cancel`** reachable via `Tab`). |
| **S03** | **Search results** | Request resolves `HTTP 200` with `items.length > 0`, `coverage.complete === true`, `totalAccuracy === 'exact'` (`totalPages === 1`). | Full results table (`.pj-data-table` language) inside scrollable modal body. Sticky thead. Compact summary strip shows exact match count (`18 matching executions · 18 launches searched`), window badge (`Last 14 days`), active filter chips, and verified sort indicator (`Newest first` — `startTime DESC; id DESC`). Permanent header chip confirms `Completed DEFAULT launches only`. | States exact searched scope (`totalAccuracy: "exact"` with `statistics$executions$total=1`). Never collapses rows sharing `testCaseId` — appends subtle **`Duplicate on this page`** (`pageDuplicateInLaunch`) when duplicates occur on the current page. | **3-tier actions:** `Inspect execution` (`project-dashboard`), `Open evidence` (`inspector-or-native`), `Open in RP ↗` (`native-rp`). Expand row chevron (full name + final/cumulative retry durations + attrs). | `aria-busy="false"`. `role="status" aria-live="polite"` announces `"{total} matching executions found."` `ArrowUp`/`ArrowDown`/`Home`/`End` traversal. |
| **S04** | **No matching results** | Request resolves `HTTP 200` with `items.length === 0`. | Centered calm empty box inside `.fte-results-scroll` (dashed hairline style). Echoes active scope & key filters (`No executions matched "…" in Last 14 days · 42 completed DEFAULT launches checked`). Distinguishes complete empty vs bounded empty. | Notes that `IN_PROGRESS`, `DEBUG`, and older launches outside the selected window were not searched. | **`Expand window to 30 days`** (if `< 30d`, `Verified`), **`Clear advanced filters`**, **`Reset all`**, or **`Open in ReportPortal ↗`**. | `role="status" aria-live="polite"` announces `"No matching executions found."` Focus remains on query input. |
| **S05** | **Multiple pages** | Request resolves `HTTP 200` with `totalPages > 1` (or `hasNext === true`). | Pinned footer renders server-backed pagination (`size ∈ {25, 50, 100}`, **default `50`**, **max `page = 200`** / offset `20,000` [`PAG-01`]). Sends `launchSnapshotIds` on pages `>= 2` to prevent SQL `OFFSET` drift from newly finishing launches (`0` dups verified across `145` Tier L pages!). | If `page === 200` and `hasNext`, shows `page_depth_capped` notice advising tighter filters. If `totalElements` shifts mid-paging due to a deleted launch, shows subtle refresh hint. | **`Previous`**, **`Next`**, page-size selector (`25`/`50`/`100`, resets to Page 1). Narrow filters to reduce result set. | `<nav aria-label="Search results pagination">`. Page indicator `aria-live="polite"`. Focus preserved cleanly after page swap. |
| **S06** | **Slow query** | In-flight search exceeds **`2,000 ms`** threshold (calibrated for `BENCH-07` item-attr `HAVING` `~2.0–2.7 s` P95 at Tier L vs sub-`405 ms` typical queries!). | Progress strip transitions gently to `--amber-border` / `--attention-bg`. Live elapsed timer in monospace (`tabular-nums`, e.g., `2.4s`). When an **Item attribute** filter is active, appends tailored copy: *"Item-attribute queries scan extra metadata — narrowing to ≤ 100 launches speeds up results."* Solid secondary **`Cancel`** button. | Honest latency communication; never shows fake progress percentages! | **`Cancel`** (immediate client `AbortController` + BFF upstream abort → `S07`). Wait for completion (up to `12 s` BFF / `15 s` client timeout). | `role="status" aria-live="polite"` updates **once** at `2.0 s` — zero per-second spam! |
| **S07** | **Cancelled query** | User clicks **`Cancel`** during `S02`/`S06` (HTTP `499 client_aborted`). | Calm neutral notice banner (`.pj-notice.info`): *"Search cancelled before results finished loading."* Prior valid results (if any) stay visible underneath clearly marked as belonging to the **previous submitted query**. | Never blends partial aborted items into the table. Note: upstream RP lacks SQL query timeout (`R-04`), so BFF stops reading immediately and releases connection cleanly. | **`Search again`**, edit filters, or **`Close`**. | `role="status" aria-live="polite"` announces `"Search cancelled."` Focus moves to **`Search again`** or `#fte-query-input`. |
| **S08** | **Request timeout** | BFF exceeds **`12 s`** deadline (`HTTP 504 upstream_timeout`) or client hits **`15 s`** ceiling. | Amber warning panel explaining query exceeded the `12 s` server limit with concrete narrowing tips (`Shorten time range`, `Use exact Test Case ID`, `Add a Launch attribute` or `Reduce launches ≤ 100 when filtering item attributes`). Draft filters stay intact! | Explicitly states **zero results shown because request timed out** — never renders `0 matches`! | **`Narrow to Last 7 days & retry`** (when window > 7d), **`Retry`**, **`Open in ReportPortal ↗`**. | `role="alert"`. Focus moves to alert heading (`tabIndex={-1}`) or **`Retry`**. |
| **S09** | **API failure** | BFF returns `HTTP 502 upstream_unavailable` (RP `5xx`, network error, invalid JSON, redirect rejected). | Danger notice card (`.pj-notice.danger`). Clean human-readable message + compact error code (`HTTP 502 · upstream_unavailable` — **NEVER** raw stack traces, Bearer tokens, or cookies). Draft query & underlying workspace untouched. | Never falls back silently to local `shared.q` single-launch results or `"0 results"`. | **`Retry`**, **`Open in ReportPortal ↗`**, **`Close`**. | `role="alert"`. Focus moves to alert container (`tabIndex={-1}`). |
| **S10** | **Permission denied** | `HTTP 401 unauthorized`, `HTTP 403 project_forbidden`, or `HTTP 403 role_operator_restricted` (`OPERATOR` role blocked on `filterId` per `GetTestItemHandlerImpl.java:214-220` when `> 18` launches match). | **10a (`401` / `project_forbidden`):** Immediately wipes all cached search results & return snapshot (`PD-DI-31/32`). Shows `.auth-card`-style notice (`Sign in` / `Access denied`).<br>**10b (`role_operator_restricted`):** Keeps workspace intact; explains role caps cross-launch search to **18 most recent launches** (auto-uses Path D fallback up to `K ≤ 18`!) or offers native ReportPortal fallback. | Zero stale rows left visible after `401`/`403 project_forbidden`. Never elevates to admin credentials. | `401`: **`Sign in via ReportPortal`**. Project `403`: **`Back to Portfolio`**. `OPERATOR` `403`: **`Search newest 18 launches`** / **`Open in RP ↗`**. | `role="alert"`. Focus moves to primary safe action button. |
| **S11** | **Truncated search scope** | `HTTP 200` with `coverage.complete === false`:<br>• **`S11a` (`launch_bound_exceeded`):** `> 200` matching launches (`Strategy A+`).<br>• **`S11b` (`fallback_fanout_bound` / `anchor_filter_missing`):** `> 18` launches on 0-filter project (`UX-08`) or `OPERATOR` role (`Strategy C`).<br>• **`S11c` (`anchor_horizon_exceeded`):** matched launches rank older than **`2,000`**-launch anchor horizon! | Persistent pinned **amber** disclosure bar (`.pj-notice`) directly above results table showing exact `launchesChecked` and `totalMatchingLaunches` (both exact from Step 1 `GET /launch`!).<br>• `S11a`: *"Partial scope: searched newest **200** of **540** matching launches."*<br>• `S11b`: *"Quick scope (18 of 47 launches): this project does not yet have a cross-launch anchor filter. Ask a Project Manager to create `qi-all-default-launches` once to lift the cap to 200."*<br>• `S11c`: *"History horizon reached: matched launches older than the newest **2,000** project launches cannot be searched via cross-launch query."* | Never presents capped results as complete! Summary header displays `totalAccuracy: "exact_within_bound"` (`of 4,280 in newest 200 of 540 launches`) + `partial scope` pill. | Narrow date range, add Launch attribute, **`Open in ReportPortal ↗`**, or jump by exact `launchId`. | `role="status"`. Polite SR announcement includes `partial scope` count. |
| **S12** | **Unknown result completeness** | `HTTP 200` with `pagination.totalElements === null` (`totalAccuracy === 'upper_bound'` when BFF post-filter dropped ≥ 1 `testCaseId` 32-bit hash collision OR inherited `iattr` launch-attribute row on multi-page result; **or** `'unavailable'` if Strategy C stopped early). | Calm pinned **info** disclosure bar (`.pj-notice.info`): clearly explains *why* exact total is withheld in plain product language (e.g., *"Exact total withheld: duplicate hash or inherited launch-attribute matches were filtered out on this page."* — zero internal Java jargon!). Footer switches to **`Showing 1–50 · More available`** + `Previous` / `Page 1` / `Next`. | **Strictly forbids** showing raw un-filtered `totalElements` as exact or fabricating `~500`! | **`Next`** / **`Previous`** paging; refine filters for smaller exact-count set. | `role="status" aria-live="polite"` announces `"Showing 1 to 50. Exact total count is withheld."` |
| **S13** | **Unsupported filter combination** | Client validation **or** `HTTP 400` (`unsupported_operator`, `unsupported_sort`, `invalid_delimiter`, `filter_combination_unsupported`):<br>• `≥ 2` multi-value `OR` Launch attr keys (`FilterCriteriaResolver` silently drops duplicates!)<br>• Literal comma **`,`** in attribute value<br>• `testCaseId` partial/contains *(prevented by locking to `Exact`)*<br>• `savedFilterId` + dynamic launch filters<br>• Custom date span `> 90 days` | **Preventive (preferred):** Inline amber constraint hint next to conflicting control (`aria-describedby`) blocking bad submit **before** network call! **Reactive (`400`):** Inline amber panel showing exact `fields[]` conflict + 1-click fix button. | Clearly distinguishes *"ReportPortal API limit"* from *"0 results matched"* or *"system error"*. | 1-click **`Keep 1 multi-value attribute`** / **`Remove comma`** / **`Edit filters`**. | `aria-describedby` on preventive hint; `role="alert"` on reactive `400`. |
| **S14** | **Target execution deleted or unavailable** | `HTTP 404 target_not_found` when clicking `Inspect execution` / `Open evidence` (or `404 anchor_filter_not_found`). | Danger notice banner pinned in modal (or inside `EvidenceInspector`): *"Execution `#81001` in Launch `#4241` is no longer available — it may have been deleted in ReportPortal."* Marks row muted with `Unavailable` badge without wiping sibling rows! | Never substitutes a different `itemId` sharing the same `testCaseId`! | **`Return to search results`**, **`Re-run search`**, **`Open project launches in RP ↗`**. | `role="alert"`. Focus moves to alert banner / **`Re-run search`**. |
| **S15** | **Successful diagnostic navigation** | User clicks row action (`project-dashboard` → **`Inspect execution`**, OR `inspector-or-native` → **`Open evidence`**). | **Tier 1 (`project-dashboard`):** Modal closes; atomic `handleNavigateToExecution()` sets `scopeId` + `anchorLaunchId` + `mode='failures'` + `failScope` (`'failed'` for failed, **`'all'` for `PASSED`/`SKIPPED`** so rows are never hidden!) and opens `EvidenceInspector` with **`← Back to search`**. Brief toast notifies if Scope changed.<br>**Tier 2 (`inspector-or-native`):** Opens read-only `EvidenceInspector` with **`Excluded from governed KPIs`** / **`Outside newest-400 loaded window`** banner — **zero mutation** to active `scopeId` or `anchorRun`! | `PASSED`/`SKIPPED` show neutral status pill — never failure lifecycle! Tier 2 never anchors excluded launches (`ProjectApp.tsx:567-573` guarded). | Inspect logs, retries, history, **`Open in RP ↗`**, or **`← Back to search`** → `S16`. | `EvidenceInspector` modal focus (`titleRef`). Toast uses `role="status" aria-live="polite"`. |
| **S16** | **Return to previous results** | Click **`← Back to search`** in `EvidenceInspector`, OR dismissible **`← Return to search results (p. N)`** chip in Context Ribbon. | `EvidenceInspector` closes; modal re-opens **instantaneously** from ephemeral in-memory snapshot with identical query, Launch/Item filters, `advancedOpen`, sort, `page`, `pageSize`, `launchSnapshotIds`, and `scrollTop`. Last inspected row highlighted with `3px` `--slate` left bar + `Last viewed` tag. | Discloses cached timestamp (`Cached from HH:MM · Refresh`) — never silently re-queries mid-triage! | Inspect next execution (`ArrowDown` → `Enter`), **`Refresh`**, change page, or `Esc` / **`Close`**. | Focus restores specifically onto the last inspected `(launchId, itemId)` row! |
| **S17** *(new)* | **Search busy / rate limited (`429 search_busy`)** | `HTTP 429` (`Retry-After: 2`) when BFF concurrency guard (`MAX_CONCURRENT_SEARCHES = 1`, queue `> 3`) protects active ReportPortal test ingestion (`P5` Tier L). | Calm amber notice card (`.fte-state-box.warn`): explains another cross-launch search is currently running to protect live test reporting throughput. Live **tabular countdown** (`Retry available in 2s…` → auto-enables **`Retry now`** button; zero aggressive auto-retry loop!). Prior valid results stay preserved if triggered during page flip. | Honest contention message — never shows a scary `"System crashed"` 500 error or silently drops the click! | **`Retry now`** (enabled once countdown hits `0s`, user-initiated), **`Cancel`**, **`Close`**. | `role="status" aria-live="polite"` announces once on receipt (no per-second countdown spam). |
| **S18** *(new)* | **Anchor filter modified (`409 anchor_filter_modified`)** | `HTTP 409` when BFF's 60 s verification detects `qi-all-default-launches` was altered away from `number gte 1` by a project member (`UpdateUserFilterHandlerImpl` has no owner check). | Calm amber warning card (`.fte-state-box.warn`) stating the shared project cross-launch filter was modified, so full 200-launch search is paused to guarantee accurate results. Offers immediate **`Search newest 18 launches`** fallback (Strategy C) + plain instruction for Project Manager to restore condition `Launch number ≥ 1`. | **Fails closed on accuracy** — never runs a silently narrowed search using a tampered Saved Filter! | **`Search newest 18 launches`** (Path D fallback), **`Open Filters in RP ↗`**, **`Close`**. | `role="alert"`. Focus moves to alert heading (`tabIndex={-1}`). |

---

## 3. Exact Trilingual Copy Matrix (`en` / `zh-CN` / `zh-TW` HK FinTech Register)

> **Terminology alignment verified against `prototype/src/i18n/locales/*.json`:**
> - `en` (`en-GB`): concise editorial British/FinTech English (`Launch`, `Execution`, `Scenario`, `Scope`, `Quality Intelligence`, `Open in RP`).
> - `zh-CN`: `运行` (Launch), `执行记录` (Execution), `测试场景` (Scenario), `范围` (Scope), `跳过` (Skipped), `耗时` (Duration), `质量洞察`, `筛选` (local filter) vs `查找/搜索` (cross-launch discovery).
> - `zh-TW` (`zh-HK` Hong Kong FinTech register — **NOT** Taiwan idioms!): `運行` (Launch), `執行紀錄` (Execution), `測試場景` (Scenario), `範圍` (Scope), `略過` (Skipped), `耗時` (Duration), `質素洞察`, `現時` (current, not `目前`), `檢視` (view/inspect), `篩選` (local filter) vs `搜尋/查找` (cross-launch discovery), `項目` (project, not `專案`), `日誌` (logs, not `記錄檔`), `紀錄` (record).

| State / Key | `en` (`en-GB`) | `zh-CN` (Simplified Chinese) | `zh-TW` (`zh-HK` Hong Kong FinTech) |
|---|---|---|---|
| Entry label (`fte.title`) | `Find test executions` | `跨运行查找测试执行` | `跨運行查找測試執行` |
| Short launcher (`fte.entryShort`) | `Find executions across launches…` | `跨运行查找测试执行…` | `跨運行查找測試執行…` |
| Query handoff (`fte.entryWithQuery`) | `Search "{q}" across launches` | `跨运行搜索“{q}”` | `跨運行搜尋「{q}」` |
| Local hint (`fte.localScopeHint`) | `Current view · Instant filter` | `当前视图 · 即时筛选` | `現時檢視 · 即時篩選` |
| Pre-seed note (`fte.copiedNote`) | `Copied from current view filter — local filter unchanged.` | `已复制当前视图筛选词，未修改本地筛选条件。` | `已複製現時檢視篩選詞，未改動本地篩選條件。` |
| **S01** Empty heading | `Locate executions across launches` | `在多次运行中定位测试执行` | `在多次運行中定位測試執行` |
| **S01** Empty body | `Enter a scenario name, Test Case ID, or choose filters, then press Search. Your current workspace stays unchanged until you inspect an execution.` | `输入测试场景名称、Test Case ID 或选择筛选条件后点击搜索。在进入具体执行详情前，当前工作区保持不变。` | `輸入測試場景名稱、Test Case ID 或選擇篩選條件後點擊搜尋。在檢視具體執行詳情前，現時工作區保持不變。` |
| **S02** Searching | `Searching across launches…` | `正在跨运行搜索…` | `正在跨運行搜尋…` |
| **S03** Summary exact | `{total} matching executions · {launches} launches searched ({window})` | `共 {total} 条匹配执行 · 已检索 {launches} 次运行（{window}）` | `共 {total} 條匹配執行紀錄 · 已檢索 {launches} 次運行（{window}）` |
| **S04** No results title | `No matching executions found` | `未找到匹配的测试执行` | `未找到匹配的測試執行紀錄` |
| **S04** No results body | `Checked {launches} launches in {window}. Try expanding the time range or clearing filters.` | `已在 {window} 内检索 {launches} 次运行。请尝试扩大时间范围或清除部分筛选条件。` | `已在 {window} 內檢索 {launches} 次運行。請嘗試擴大時間範圍或清除部分篩選條件。` |
| **S05** Paging exact | `Showing {start}–{end} of {total}` | `显示第 {start}–{end} 项，共 {total} 项` | `顯示第 {start}–{end} 項，共 {total} 項` |
| **S06** Slow query | `Still searching ({sec}s)… Narrowing the time range or adding a Launch attribute can speed this up.` | `仍在搜索中（{sec}s）… 缩小时间范围或补充运行级属性可加快查询。` | `仍在搜尋中（{sec}s）… 縮小時間範圍或補充運行級屬性可加快查詢。` |
| **S07** Cancelled | `Search cancelled. Previous displayed results remain unchanged.` | `搜索已取消。先前展示的结果保持不变。` | `搜尋已取消。先前顯示的結果保持不變。` |
| **S07** Cancelled (empty) | `Search cancelled before results returned.` | `结果返回前已取消搜索。` | `結果返回前已取消搜尋。` |
| **S08** Timeout | `Search timed out after {sec}s. No partial results are shown — narrow the time range or add a Launch attribute and retry.` | `搜索在 {sec}s 后超时。未展示不完整结果，请缩小时间范围或添加运行级属性后重试。` | `搜尋在 {sec}s 後逾時。未顯示不完整結果，請縮小時間範圍或加入運行級屬性後重試。` |
| **S09** API failure | `Unable to complete cross-launch search ({code}). Your current workspace was not affected.` | `无法完成跨运行搜索（{code}）。当前工作区未受影响。` | `無法完成跨運行搜尋（{code}）。現時工作區未受影響。` |
| **S10a** 401 Session | `Your ReportPortal session has expired. Sign in again to search executions.` | `您的 ReportPortal 会话已过期，请重新登录后再搜索。` | `您的 ReportPortal 登入工作階段已過期，請重新登入後再搜尋。` |
| **S10a** 403 Project | `Access denied for project "{project}". Cached search results were cleared.` | `无权访问项目“{project}”，已清除缓存的搜索结果。` | `無權存取項目「{project}」，已清除快取的搜尋結果。` |
| **S10b** 403 Role | `Your role does not permit this cross-launch query in "{project}". Use native ReportPortal instead.` | `当前角色无权在“{project}”中执行此跨运行查询，请改用 ReportPortal 原生搜索。` | `現時角色無權在「{project}」中執行此跨運行查詢，請改用 ReportPortal 原生搜尋。` |
| **S11** Truncated scope | `Partial scope: searched the {checked} most recent matching launches (of {available}). Older executions were not checked.` | `部分检索范围：仅检索了最近 {checked} 次匹配运行（共 {available} 次），更早的执行未纳入检查。` | `部分檢索範圍：僅檢索了最近 {checked} 次匹配運行（共 {available} 次），較早的執行紀錄未納入檢查。` |
| **S12** Unknown total | `Total match count unavailable for this query.` | `当前查询无法获取精确匹配总数。` | `現時查詢無法取得精確匹配總數。` |
| **S12** Paging unknown | `Showing {start}–{end} · More available` | `显示第 {start}–{end} 项 · 还有更多` | `顯示第 {start}–{end} 項 · 尚有更多` |
| **S13** Unsupported combo | `This filter combination is not supported by ReportPortal ({detail}). Remove one filter to continue.` | `ReportPortal 不支持此筛选组合（{detail}），请移除其中一项后重试。` | `ReportPortal 不支援此篩選組合（{detail}），請移除其中一項後重試。` |
| **S14** Deleted target | `Execution #{itemId} in Launch #{launchId} is no longer available. It may have been deleted in ReportPortal.` | `运行 #{launchId} 中的执行记录 #{itemId} 已不可用，可能已在 ReportPortal 中被删除。` | `運行 #{launchId} 中的執行紀錄 #{itemId} 已不可用，可能已在 ReportPortal 中被刪除。` |
| **S15** Inspect CTA | `Inspect execution` | `查看执行` | `檢視執行` |
| **S15** Nav toast | `Opened execution #{itemId} · Launch #{launchId} ({scope})` | `已打开执行 #{itemId} · 运行 #{launchId}（{scope}）` | `已開啟執行 #{itemId} · 運行 #{launchId}（{scope}）` |
| **S15** Excluded tag | `Excluded from governed KPIs` | `不计入受控指标` | `不計入受控指標` |
| **S16** Return CTA | `Back to search` | `返回搜索结果` | `返回搜尋結果` |
| **S16** Return chip | `Return to search results (p. {page})` | `返回搜索结果（第 {page} 页）` | `返回搜尋結果（第 {page} 頁）` |
| **S16** Snapshot note | `Cached results from {time}` | `缓存结果（{time}）` | `快取結果（{time}）` |
| Primary CTA (`fte.search`) | `Search` | `搜索` | `搜尋` |
| Filters toggle | `Filters` | `高级筛选` | `進階篩選` |
| Launch metadata head | `Launch-level metadata` | `运行级元数据（Launch）` | `運行級元數據（Launch）` |
| Item metadata head | `Test item-level metadata` | `用例级元数据（Test Item）` | `用例級元數據（Test Item）` |
| Last viewed badge | `Last viewed` | `上次查看` | `上次檢視` |
| Scope pill (`LFLT-04`) | `Completed DEFAULT launches only` | `仅检索已完成的 DEFAULT 运行` | `僅檢索已完成的 DEFAULT 運行` |
| `S15` Tier 2 CTA | `Open evidence` | `查看证据` | `檢視證據` |
| `S11b` 0-filter fallback | `Quick scope: newest {checked} of {avail} launches (no anchor filter configured).` | `快速范围：仅检索最近 {checked} / {avail} 次运行（项目未配置锚点过滤器）。` | `快速範圍：僅檢索最近 {checked} / {avail} 次運行（項目未配置錨點篩選器）。` |
| `S11c` Horizon cap | `History horizon reached: launches older than the newest 2,000 runs cannot be searched.` | `已达历史上限：早于最近 2,000 次运行的记录无法跨运行检索。` | `已達歷史上限：早於最近 2,000 次運行的紀錄無法跨運行檢索。` |
| `S17` `429 search_busy` | `Search busy — another query is running to protect live test reporting. Retry in {sec}s.` | `搜索繁忙 — 为保护实时测试上报，当前仅允许串行检索。请在 {sec}s 后重试。` | `搜尋繁忙 — 為保障實時測試上報，現時僅允許串行檢索。請於 {sec}s 後重試。` |
| `S18` `409` Anchor modified | `Shared anchor filter was modified; full 200-launch search paused for accuracy.` | `共享锚点过滤器已被修改；为确保结果准确，已暂停 200 次运行全范围搜索。` | `共享錨點篩選器已被修改；為確保結果準確，已暫停 200 次運行全範圍搜尋。` |
| Duplicate row label | `Duplicate on this page` | `本页重复` | `本頁重複` |
| Exact TC-ID badge | `Exact match` | `精确匹配` | `精確匹配` |

---

## 4. State Transition Diagram

```mermaid
stateDiagram-v2
    [*] --> Closed
    Closed --> S01_Initial: Open (fresh / reset)
    Closed --> S16_Returned: Click "Return to search results"

    S01_Initial --> S02_Searching: Submit query
    S01_Initial --> S13_Unsupported: Conflicting filters
    S01_Initial --> Closed: Esc / Close / Backdrop (no mutation)

    S02_Searching --> S06_Slow: Elapsed > 2000ms
    S02_Searching --> S07_Cancelled: Click Cancel
    S02_Searching --> S03_Results: 200 OK (complete, 1 page)
    S02_Searching --> S05_MultiPage: 200 OK (totalPages > 1)
    S02_Searching --> S04_Empty: 200 OK (0 items)
    S02_Searching --> S11_Truncated: 200 OK (coverage.complete = false)
    S02_Searching --> S12_UnknownTotal: 200 OK (total = null)
    S02_Searching --> S09_Error: 5xx / Network error
    S02_Searching --> S10_Forbidden: 401 / 403 (wipe results)
    S02_Searching --> S13_Unsupported: 400 / 422 unsupported combo

    S06_Slow --> S07_Cancelled: Click Cancel
    S06_Slow --> S08_Timeout: 504 / Timeout ceiling
    S06_Slow --> S03_Results: 200 OK
    S06_Slow --> S11_Truncated: 200 OK (partial)
    S06_Slow --> S12_UnknownTotal: 200 OK (unknown total)
    S06_Slow --> S09_Error: 5xx

    S03_Results --> S15_Navigated: Inspect execution (eligible)
    S03_Results --> S14_Deleted: Inspect execution (404/410)
    S05_MultiPage --> S02_Searching: Next / Prev / PageSize
    S05_MultiPage --> S15_Navigated: Inspect execution
    S11_Truncated --> S15_Navigated: Inspect execution
    S12_UnknownTotal --> S02_Searching: Next / Prev
    S12_UnknownTotal --> S15_Navigated: Inspect execution

    S15_Navigated --> S16_Returned: Back to search
    S15_Navigated --> Closed: Dismiss return chip / switch project (wipe)
    S16_Returned --> S02_Searching: Refresh / change query / page
    S16_Returned --> S15_Navigated: Inspect next row
    S16_Returned --> Closed: Esc / Close (no mutation)
```
