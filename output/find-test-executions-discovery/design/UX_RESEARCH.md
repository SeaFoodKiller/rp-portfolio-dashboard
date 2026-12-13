# UX Research — Find Test Executions

> **Author:** Agent A — Senior Product Designer / UI/UX Specialist  
> **Phase:** Phase 3 — **v2 Revised (Aligned to Handoff 2 Verified `service-api:5.15.6` Findings)**  
> **Baseline Snapshot:** `NickYin0125/rp-portfolio-dashboard` · branch `v1.1-product-craft` · commit `bfdc56b` · `v0.5.7` (`rp-portfolio:0.5.7`) · ReportPortal `26.0.7` (`service-api:5.15.6`)  
> **Date:** 2026-12-05  
> **Contract Principle:** *Find Test Executions locates. Project Dashboard diagnoses. Portfolio Dashboard governs. Native ReportPortal manages and aggregates.*

---

## 1. Executive Framing & Target Personas

The Project Quality Intelligence Dashboard excels **after** a tester or developer already knows which Stream/Scope and physical Launch they want to inspect. Once an Anchor Launch is selected, **Overview**, **Failures**, **Compare**, **Stability & Timing**, and the slide-over **Evidence Inspector** deliver deep, decision-integrity-hardened diagnosis.

The discovery gap appears **upstream of diagnosis**, whenever a project fans out test suites across many independent physical Launches — for example:
- Microservice or API suites emitted as separate Launches per service, region, or shard.
- Matrix suites parameterized by browser, device, environment, or tenant.
- *(Illustrative discovered financial-clearing example — never hardcoded into generic UI labels)*: A daily test cycle producing **20–30 independent Launches**, where System Test emits **18 independent Launches** (one per instrument type, each executing **60–80 similar scenarios** across business dates and environments).

### Primary Personas

| Persona | Primary Goal | Typical Entry Trigger | Primary Success Metric |
|---|---|---|---|
| **QA / Test Engineer** | Find where a specific scenario ran and failed across parallel/matrix Launches; triage failures across a shared batch/cycle attribute | Slack/Jira mention of a scenario name, `testCaseId`, or cycle attribute ID | Time & clicks from symptom to opening the target physical execution's Evidence Inspector |
| **Developer (Fix & Verify)** | Check whether a failing scenario also failed in sibling environments/configurations or passed in a newer run before debugging | Defect ticket referencing a test case name or partial assertion context | Confirming physical `(launchId, itemId)` instances without losing current diagnostic view |
| **Release / QA Lead** | Verify impact spread of a known failure across a set of related Launches (e.g., which matrix configurations failed vs passed) without asking engineers to create ad-hoc ReportPortal Saved Filters | Incident or release-readiness stand-up question | Fast scannable list of distinct physical executions with explicit completeness disclosure |

---

## 2. The Five Core Tester Questions

Every user journey and component decision maps back to five recurring discovery questions (note: illustrative examples appear in parentheses; the product itself stays **domain-neutral**):

| # | Core Tester Question | Generic Metadata Involved | Current Project Dashboard Gap | How *Find Test Executions* Answers It |
|---|---|---|---|---|
| **Q1** | *Where was this scenario executed?* | `scenarioName` (or `testCaseId`), date/time range | `pj-global-search` (`shared.q`) only filters **already-loaded items** inside the single active Anchor Launch (or Compare pair / Stability cohort of a single Scope). | Searches across multiple physical Launches in the active project and returns separate rows per `(project, launchId, itemId)`. |
| **Q2** | *Which peer configurations experienced the same failure?* *(e.g., which Instrument Types failed?)* | `scenarioName` / `testCaseId` + `status=FAILED` + Launch-level attributes | No cross-scope, cross-launch execution view exists; switching Scopes wipes active L2 analysis (`ProjectApp.tsx:996-1007`). | Lists matching physical execution rows alongside each Launch's contextual attributes so a tester scans spread in seconds — **without** creating a virtual Logical Launch or rollup KPI. |
| **Q3** | *Did this scenario fail in other Launches during the same run batch?* *(e.g., same Daily Cycle?)* | Launch-level correlation attribute (e.g., `cycle_id`, `build`, `batch_id`) + `status` | Cannot filter test items by an arbitrary Launch-level attribute across multiple Launches in Project Dashboard. | Separates **Launch-level metadata** filters from **Test Item-level metadata** filters so batch-wide execution lookup is unambiguous — **without** introducing a Cycle Dashboard. |
| **Q4** | *Which execution instance should I investigate?* | Physical identity `(project, launchId, itemId)`, status, defect tag, timestamp, duration, retry count, Launch name/attributes | Identical `testCaseId` or scenario names executed in separate Launches (or repeated inside one Launch) cannot be compared in one list prior to selecting an Anchor Launch. | Displays each physical execution as an **independent row** with timestamp, status pill, native defect tag, duration, retry badge, and Launch context; never merges duplicate `testCaseId`s. |
| **Q5** | *Can I directly navigate to its existing diagnostic context?* | `launchId`, `itemId`, target `scopeId` eligibility (`governed` / `observed` / excluded / non-governed) | User must manually switch Scope → adjust Window → locate Launch on Timeline → pin Anchor → open Failures → search scenario → click row. | Provides primary **`Inspect execution`** action that resolves existing Scope + Anchor Launch + Evidence Inspector (or offers an explicit **native ReportPortal** deep link when excluded/non-governed), plus **`Return to search results`**. |

---

## 3. Ten Required User Journeys (`UX-01` .. `UX-10`)

> **API Verification Note (Updated Post-Handoff 2):** Every journey below has been updated with Agent B's empirical status (`Verified` / `Conditional` / `Unsupported`) from [`HANDOFF_2_API_CONSTRAINTS.md`](../joint-review/HANDOFF_2_API_CONSTRAINTS.md) across progressive Tiers **S (`1,440`)**, **M (`10,080`)**, and **L (`43,200` cases / `540` launches)** on `qi-fte-poc`. **Tiers XL (`129,600`) and Stress (`300,000`) were NOT executed.** Zero `[Pending Agent B Verification]` tags remain.

### `UX-01` — Known Scenario Name — `[Verified]`
- **Goal:** Locate all recent physical execution instances of a known scenario across multiple Launches in the active project.
- **Preconditions:** Tester is on any Project Dashboard Workspace (e.g., `Failures` on Launch `#4241`, Scope `stream:settlement-sit`, `shared.q = ""`).
- **Step-by-Step Flow:**
  1. Tester activates cross-launch search via the unified `pj-global-search` component (focus → click **`Find executions across launches…`**, or type scenario name and press `Shift+Enter`, or click the compact trailing scope-expand icon button).
  2. Wide Modal opens with initial focus in the **Scenario Name / Test Case ID** primary input. Underlying workspace dims (`shared.q`, Scope, Anchor, Window remain **unmodified**). Header displays persistent **`Completed DEFAULT launches only`** disclosure pill.
  3. Tester enters `"Verify position adjustment"` (`Scenario name` uses case-insensitive substring `filter.cnt.name` — Tier L P95 **`366.0 ms` EN / `222.8 ms` CJK** `[Verified]`; switching to `Test Case ID` locks to **Exact match** `filter.eq.testCaseId` with BFF exact-string post-filter for 32-bit hash collisions `[Conditional]` — partial `cnt` returns HTTP `400` `[Unsupported]`).
  4. Default scope window **`Last 14 days`** (`launch.startTime`, `Strategy A+` cap **`200` launches**, horizon **`2,000`**; or **`18` launches** in 0-filter/`OPERATOR` fallback `[Conditional]`) is clearly visible.
  5. Tester presses `Enter` or clicks **`Search`**.
  6. Loading state displays calm progress strip (`2.0 s` slow-query threshold) + **`Cancel`** button + skeleton rows.
  7. Results render sorted by **`startTime DESC, id DESC`** (`[Verified]`). Each row shows physical Launch `#id` + name, execution timestamp, contextual Launch attributes (hydrated in O(1) from Step 1 — zero N+1!), status pill, final + cumulative retry duration, optional defect tag (`FAILED` only), and **3-tier** action button (`Inspect execution` / `Open evidence` / `Open in RP ↗`).
  8. Coverage bar clearly states the scope actually searched (`"42 launches searched within Last 14 days · 18 matching executions"` — `totalAccuracy: "exact"` via `statistics$executions$total=1`).
- **Success Criteria:** Tester identifies target execution across Launches in **≤ 3 interactions** (open → type/submit → inspect), with zero duplicate merging (`100.00%` exact identity verified across Tiers S/M/L).

### `UX-02` — Unknown Target Launch — `[Verified]`
- **Goal:** Discover failed executions using environment, date range, and failure status **without** first selecting a Stream or knowing a Launch ID.
- **Preconditions:** Tester lands on `Overview` (any default Scope). They heard "something failed in `uat` over the last 3 days."
- **Step-by-Step Flow:**
  1. Tester opens *Find Test Executions* directly (without mutating the Context Ribbon `Scope` dropdown).
  2. Leaves Scenario Name blank (`[Verified]` — Path B allows blank `q` when ≥ 1 narrowing filter is set).
  3. Selects **Status:** `Failed` in primary controls (`filter.in.status` multi-select `[Verified]`).
  4. Selects **Time range / Scope:** `Last 7 days` (or `Custom dates` capped `≤ 90 days`, `[Verified]`).
  5. Clicks **`Filters`** to expand progressive Advanced Filters; under **Launch-level metadata** (Step 1 `GET /launch`), selects `env = uat` (`[Verified]`, derived from L1 `overview.launches` + cached `/launch/attribute/keys|values`).
  6. Active filter summary chip confirms `Launch · env: uat` alongside `Item · status: Failed` and `Last 7 days`.
  7. Clicks **`Search`**.
  8. Reviews failed execution rows across *all* matching completed `DEFAULT` UAT Launches regardless of which Stream they belong to (`≤ 200` launches, Tier L P95 **`239.7 ms`**).
- **Success Criteria:** Zero need to guess or change Project Dashboard `Scope` beforehand; Launch-level filter (`env: uat`) is visually unmistakable from Item-level attributes.

### `UX-03` — Cross-Product Investigation *(Illustrative Clearing Example: 18 Instrument Types)* — `[Verified]`
- **Goal:** Given one scenario (by name or `testCaseId`), inspect its executions across 18 distinct parallel Launches representing different matrix values (e.g., 18 Instrument Types in an illustrative clearing project) and immediately spot which ones failed vs passed vs skipped.
- **Preconditions:** Project has 18 physical Launches emitted by a matrix run, each tagged with a Launch-level business attribute (e.g., `instrument_type: BOND | EQUITY | FX_FWD | IRS | CDS | …`, discovered automatically from project metadata — never hardcoded in UI labels).
- **Step-by-Step Flow:**
  1. Tester opens *Find Test Executions*, enters scenario name `"Verify end-of-day settlement netting cutoff"` (or exact `testCaseId: "TC-SET-0412"`).
  2. Optionally expands **Launch-level metadata** filters and narrows by correlation attribute (e.g., `cycle_id = 20261204-001` or `run_type = system_test`) (`[Verified]` — Tier L `k=18` P95 **`151.4 ms`** Strategy A+ / **`482.7 ms`** Path D `c=1`).
  3. Keeps **Status:** `All` first (to see full matrix presence across all 18 Launches) OR toggles `Failed` to isolate failing types.
  4. Clicks **`Search`**.
  5. Compact result rows list all 18 physical execution instances separately (even though all 18 share the same `testCaseId`!). Each row highlights its **Status pill** (`Failed` / `Passed` / `Skipped`), contextual Launch attribute chip (`instrument_type: IRS`), defect badge (`FAILED` only — auto-TI withheld on `SKIPPED`!), final + cumulative retry duration, and timestamp.
  6. Tester quickly spots failing types among 18, optionally narrows Status to `Failed` and re-submits, then opens one failing execution via **`Inspect execution`**.
- **Anti-Scope Guard:** Does **NOT** render an 18-column matrix dashboard, aggregated cross-launch pass-rate gauge, or virtual "System Test Logical Launch."

### `UX-04` — Batch / Cycle Investigation *(Illustrative Clearing Example: Daily Cycle ID)* — `[Verified]`
- **Goal:** Use a Launch-level batch identifier (e.g., `cycle_id = 20261204-001`) to locate all failed test executions belonging to the same run cycle.
- **Preconditions:** Launches share a discovered Launch-level attribute (`cycle_id`).
- **Step-by-Step Flow:**
  1. Tester opens *Find Test Executions*.
  2. Sets **Status:** `Failed`.
  3. Expands **Advanced filters** → **Launch-level metadata** section → selects or enters `cycle_id = 20261204-001` (`[Verified]` — `BENCH-08` Strategy A+ Tier L P95 **`103.9 ms`**, `0` temp Saved Filters; colons `:` supported, commas `,` disallowed).
  4. Optionally combines with an **Item-level metadata** filter (`priority: p0` or defect `ti001` — auto-pairs `status=FAILED` per `PD-DI-05` `[Conditional]`; note `BENCH-07` item-attr `HAVING` runs **`2.71 s`** P95 across `180` Tier L launches and BFF post-verifies item-only attributes).
  5. Submits search.
  6. Results display matching failed test items across all completed `DEFAULT` physical Launches carrying `cycle_id: 20261204-001`. Each row identifies its physical Launch and contextual attributes.
  7. Disclosure bar notes exact `launchesChecked` vs `totalMatchingLaunches` (or `S11` truncation banner if `> 200`, or `> 18` in 0-filter fallback).
- **Anti-Scope Guard:** Zero cycle-level pass-rate KPIs, zero cycle failure lifecycle rollups, zero saved cycle views.

### `UX-05` — Diagnostic Navigation
- **Goal:** Select an execution from search results and jump directly to its physical Launch and Test Item inside the existing Project Dashboard diagnostic context.
- **Preconditions:** Search returned results including a qualified `FAILED` item `(clearing, 4241, 81001)` belonging to governed scope `stream:settlement-sit`, and a qualified `PASSED` item `(clearing, 4245, 81409)`.
- **Step-by-Step Flow:**
  1. Tester clicks **`Inspect execution`** (or presses `Enter` on focused row) for `(clearing, 4241, 81001)`.
  2. UI resolves eligibility from result's `navigation` descriptor:
     - **Case A — Qualified `FAILED` item in a valid Project Dashboard Scope:**
       - Saves current cross-launch search session snapshot in ephemeral client memory (query, filters, page, pageSize, scroll position, last focused `(launchId, itemId)`).
       - Closes modal cleanly.
       - Transitions Project Dashboard to target `scopeId` (if different), sets `anchorLaunchId = 4241` (historical anchor if not latest), switches Workspace to `Failures` (with `failScope = 'failed'`), and opens **`EvidenceInspector`** (`<dialog class="pj-drawer">`) directly on `itemId = 81001`!
       - If target `launchId` is outside the previous Time Window, adjusts/notifies calmly without fabricating metrics (`Anchor #4241` banner renders per existing `DI-01`).
       - Displays a subtle, dismissible **`← Return to search results`** pill/bar in the Inspector header and top of the workspace (`UX-06`).
     - **Case B — Qualified `PASSED` or `SKIPPED` item in a valid Scope:**
       - Opens **`EvidenceInspector`** directly on `itemId = 81409` with its accurate neutral status pill (`Passed` / `Skipped`) and item attributes/logs — **NEVER** labels it with misleading failure lifecycle badges (`New failure`, `Persistent`, etc.) or drops the user into an empty `Failed (N)` table where their item is hidden! (If switching workspace behind Inspector, sets `Failures` table `failScope = 'all'` OR stays on current workspace with historical anchor set to `#4245` + Inspector open — keeping the transition calm and honest.)
     - **Case C — Non-governed / excluded item:** See `UX-09` below.
     - **Case D — Target deleted / HTTP 404 on load:** Displays honest inline notice (*"Execution #81001 in Launch #4241 is no longer available — it may have been deleted in ReportPortal"*) with **`Return to search results`** and **`Open project launches in RP ↗`**.
- **Success Criteria:** Exact physical `(launchId, itemId)` opens in existing `EvidenceInspector` with zero virtual Streams, zero mutation of Stream Config, and honest status rendering for Passed/Skipped items.

### `UX-06` — Return to Search
- **Goal:** After inspecting an execution in Project Dashboard, return directly to the exact previous cross-launch search results without losing query text, filters, sort order, or pagination page.
- **Preconditions:** Tester navigated from page `3` of cross-launch search (`Verify position adjustment`, `Status: Failed`, `Launch · env: sit`) to inspect `(clearing, 4241, 81001)`.
- **Step-by-Step Flow:**
  1. While inside `EvidenceInspector`, tester sees a quiet top action **`← Back to search`** (plus, after closing `EvidenceInspector`, a non-intrusive session chip **`Return to search results (p. 3)`** sits in the Context Ribbon chips area alongside a `×` dismiss button until the user clears it or switches project).
  2. Tester clicks **`← Back to search`** (or **`Return to search results`**).
  3. `EvidenceInspector` closes and the *Find Test Executions* modal re-opens **immediately** showing cached snapshot of Page `3`, exact filter selections, active Advanced Filters disclosure state, scroll position, and focus restored onto row `(4241, 81001)` (marked with a subtle `Recently inspected` left-bar accent!).
  4. A quiet timestamp note indicates when the cached results were fetched (e.g., *"Showing cached results from 14:22 · Re-run search"*), letting the tester refresh on demand without forcing an unnecessary network round-trip.
  5. Note: if the user switches **Project** (`switchProjectSafely`), the cached search session is **immediately wiped** (preserving `PD-DI-31` cross-project isolation!).
- **Success Criteria:** Zero lost query text, zero lost filters, page `3` restored instantaneously, and keyboard focus returned to the previously inspected row.

### `UX-07` — Cancel Search
- **Goal:** Open the utility, type queries, toggle filters, browse pages — even start a slow request and cancel it — then close the utility without changing **any** prior diagnostic context.
- **Preconditions:** Tester is on `Compare` workspace comparing `#4238` vs `#4241`, with `scopeId = stream:settlement-sit`, `window = 14d`, `groupBy = component`, `shared.attrs = { component: ['margin'] }`, `shared.q = "timeout"`, and `anchorLaunchId = 4235` saved in Overview.
- **Step-by-Step Flow:**
  1. Tester opens *Find Test Executions* (via `pj-global-search` focus popover, trailing icon, or shortcut).
  2. Modifies search text to `"margin call"`, adds `Status: Failed`, adds `Launch · env: uat`, runs search, pages to page `2`.
  3. Presses `Escape`, clicks `Close ×`, or clicks the modal backdrop.
  4. If a request is in flight, its dedicated `AbortController` aborts immediately (no orphaned error toast or late state update).
  5. Modal closes; focus returns smoothly to the exact element that opened it (`#pj-global-search` or trigger button).
  6. Underlying `Compare` workspace is **bit-for-bit identical**: `scopeId`, `window`, `groupBy`, `anchorLaunchId`, `compareState`, `shared.attrs`, `shared.q = "timeout"`, URL hash `?q=timeout&f=component=margin`, and `failuresLocal` are completely untouched.
- **Success Criteria:** **Zero mutation** of any existing Project Dashboard state or URL parameter when opening, querying, paging, cancelling, or closing without navigation.

### `UX-08` — Unconfigured Project (Observed Mode)
- **Goal:** Use *Find Test Executions* smoothly on a project without Stream Config (e.g., `nick_personal` or `qi-ui-stress-validation`), subject to actual ReportPortal API capabilities.
- **Preconditions:** `overview.governance.configured === false`. Project operates in Observed Mode (`obs:all` / `name:*` / `attr:*`). Some or all launches may lack structured business attributes.
- **Step-by-Step Flow:**
  1. Tester opens *Find Test Executions* on an unconfigured project.
  2. No governed-stream language or error banner blocks search.
  3. A calm neutral eyebrow/tag notes `Observed project · no configured streams`.
  4. Advanced Filters show only attributes **actually discovered** (plus generic `key:value` Launch/Item attribute fallback `[Verified]`, rejecting literal commas `,`). On a **zero-filter** project without `qi-all-default-launches`, search automatically uses bounded Path D fallback (**`K ≤ 18` launches**, `[Conditional]`) with an honest `S11b` notice when `> 18` launches match and a quiet 1-time PM setup hint to unlock `200` launches! When a project has sparse attributes, empty sections gracefully state *"No recurring business attributes discovered."*
  5. When inspecting a matching execution in a completed `DEFAULT` Launch inside `obs:all` (or `name:<launchName>`), `Inspect execution` navigates cleanly into the existing Observed scope + Anchor Launch + `EvidenceInspector`. If the launch is beyond the currently retrieved Overview scan window (`scanIncomplete`) or is `DEBUG`/`INTERRUPTED`, see `UX-09`.
- **Success Criteria:** 100% functional value on non-clearing, unconfigured projects with zero configuration prerequisites.

### `UX-09` — Non-Governed or Excluded Execution — `[Conditional]`
- **Goal:** Handle matching executions whose Launch does not belong to any configured Stream, is `INTERRUPTED`, `ad-hoc`, older than the newest-`400` L1 Overview window, or (`via direct launchId`) is `DEBUG` / `IN_PROGRESS` — **without** silently qualifying them into governed metrics or fabricating virtual Streams.
- **Preconditions:** Project `clearing` has governed Stream Config, plus ad-hoc, interrupted, unmatched-stream, historical (`> 400th`), and `DEBUG` Launches.
- **Important Multi-Launch API Constraint (`Verified` — `DefaultLaunchFilterProvider.java:64-70`):** Multi-launch cross-launch queries (`Path B/C`) strictly search **completed `DEFAULT`-mode launches only** — `DEBUG` and `IN_PROGRESS` launches are excluded upstream and disclosed via a persistent header pill. Only single-launch direct `launchId` lookup (`Path D`, `27.7 ms` P95) reaches a `DEBUG` or `IN_PROGRESS` run!
- **Step-by-Step Flow:**
  1. Multi-launch search returns a row from an `obs:unmatched` ad-hoc launch, an `INTERRUPTED` launch (`#4195`), or a historical `DEFAULT` launch (`#3102`) older than the newest `400` L1 window — OR a single-launch `launchId` lookup returns a `DEBUG` / `IN_PROGRESS` row (`#4198`).
  2. Row renders a calm, non-alarmist hatched governance tag inline (`Ad-hoc · Excluded`, `Interrupted · Excluded`, `Unmatched stream`, `Outside newest 400`, or `Debug · Excluded`).
  3. Primary action follows the **verified 3-tier navigation model (`QUERY_CONTRACT.md` §4.4)**:
     - **Tier 2 (`inspector-or-native`)** — excluded/unmatched/`> 400th` `DEFAULT` launches: offers **`Open evidence`** (`GET /items/:id/evidence?launchId=X` works via `ensureLaunchSummary()` **without** mutating `anchorRun` or governed KPIs, with explicit `"Excluded from governed KPIs"` banner!) + secondary **`Open in RP ↗`** (`pathNames.itemPaths[]` deep link).
     - **Tier 3 (`native-rp`)** — `DEBUG` or `IN_PROGRESS` (from direct `launchId` lookup) or evidence-ineligible items: primary action is **`Open in RP ↗`** only (`#/{project}/userdebug/all/{launchId}/...` for `DEBUG`).
  4. Never silently switches a governed KPI card to include an excluded launch, never attempts to anchor an excluded launch (`ProjectApp.tsx:567-573` guarded), never creates a virtual Stream, and never mutates Stream Config.
- **Success Criteria:** Honest disclosure + working read-only preview or native ReportPortal alternative; zero silent qualification.

### `UX-10` — Large-Scale Search — `[Conditional]`
- **Goal:** Keep the interface intelligible, scannable, and responsive on large projects (**verified through Tier L: `540` Launches / `43,200` statistical cases**; Tiers `XL` `129,600` & `Stress` `300,000` are **`UNEXECUTED`**) with **extremely long scenario names** (e.g., 200+ char mixed CJK/English BDD outlines and 128-char zero-whitespace tokens).
- **Preconditions:** Broad query returns hundreds/thousands of matches or traverses a bounded Launch horizon.
- **Step-by-Step Flow:**
  1. **Bounded Scope Disclosure:** Search defaults to **`Last 14 days`** (`launch.startTime`, max `90 days`), hard cap **`200` launches** (`Strategy A+`, `anchorHorizonLimit = 2,000`) or **`18` launches** (0-filter/`OPERATOR` Path D fallback). BFF enforces **`MAX_CONCURRENT_SEARCHES = 1`** to protect active ingestion (`6.40%` drop PASS at `c=1` vs `27.15%` FAIL at `c=2` on 1-CPU DBs), returning retryable **`429 search_busy`** (`Retry-After: 2`) under contention.
  2. **Explicit Submission (No Naive Keystroke Flooding):** Typing into the modal input updates draft state smoothly at 60fps; query executes only on **`Search`** click or `Enter` (never firing 15 overlapping slow queries as a tester types a long name).
  3. **Slow-Query Progress & Cancellation:** If a query runs > 2s, switches gently to slow-query messaging (*"Still searching across launches… Narrowing the time window or adding a Launch attribute can speed this up."*) with an immediately clickable **`Cancel`** button.
  4. **Honest Truncation / Unknown Totals:** If `launchesLimit` cuts off older launches (`coverage.complete === false`), a persistent amber/info disclosure strip above the results explicitly states the boundary (e.g., *"Searched the 50 most recent matching launches — older executions were not checked."*). If exact total matches are unknown, pagination displays `Showing 1–50 · More available` instead of fabricating `of 50` or `of 1,000+`.
  5. **Long Scenario-Name Wrapping (`SCALE-02`):** Scenario titles apply `overflow-wrap: anywhere; word-break: normal;` inside a generously sized column (`min-width: 280px`, flexing to ~`44%` of modal width). Long names wrap gracefully up to **2 lines** in Compact density (with subtle hover/focus full-title tooltip + expandable inline row detail toggle `Show full name & attributes`) and wrap cleanly up to **3–4 lines** (or full text) in Comfortable density — **zero** horizontal modal overflow (`docOverflowX === 0`) and zero truncated-to-gibberish buttons!
  6. **Server-Side Pagination:** Reuses the visual grammar of `TablePagination` (`25` / **`50` default** / `100` page sizes, max page **`200`** / offset `20,000`, `[Verified]`), preserving independent scroll inside the modal result body while pinning the search bar and pagination footer. **Scale honesty:** verified through **Tier L (`540` launches / `43,200` cases)**; **Tier XL (`129,600`) & Stress (`300,000`) are `UNEXECUTED`.**
- **Success Criteria:** Zero layout breakage at `1440px` and `1024px` with 180-char natural and unbreakable names; zero fabricated totals; safe cancellation on slow requests.

---

## 4. Comparative Workflow Evaluation (Baseline Framing)

*Comparing our proposed **Find Test Executions** workflow against the four existing alternatives referenced in Section 27. Note: Exact native timings & API latency measurements will be supplemented with Agent B's empirical benchmark data in Phase 2 (`PRODUCT_VALUE_EVALUATION.md`).*

### 4.1 Interaction Effort Matrix (Representative Journeys)

| Journey | Proposed: *Find Test Executions* | Alt 1: Native RP Launch Filters | Alt 2: Native RP Test Case Search | Alt 3: Existing Project Dashboard (`v0.5.7`) | Alt 4: Manual Launch-by-Launch Browsing |
|---|---|---|---|---|---|
| **`UX-01` Known scenario name** *(target launch unknown)* | **3 interactions**, **0 page exits** (open → type + Enter → click `Inspect execution`) | **6–9+ interactions** (cannot search item name directly inside Launches list without opening filter/launches one by one) | **4–6 interactions** + **1 app context switch** (leave Dashboard → RP Test Case Search → enter name → click result → back to Dashboard manually for diagnosis) | **10–25+ interactions** (must guess Scope → open Timeline → pick Launch → wait for L2 → type in `pj-global-search` → repeat per Launch) | **15–60+ interactions** (open each Launch → expand Suite → search/filter → back → next Launch) |
| **`UX-03` Same scenario across 18 Instrument Types** | **3–4 interactions**, **1 unified table** (`151.4 ms` P95 A+ / `482.7 ms` D `c=1`) showing all 18 physical instances + Launch attr chips | **Not supported** at item level without building custom Saved Filter + clicking `All items` view | **Broken/insufficient** *(Handoff 2 proved `/item/search` caps `size=10`, is prefix-only, has no `totalElements`, and silently drops `name` when `compositeAttribute` is passed!)* | **~54+ interactions** (18 manual Scope/Launch switches × 3 clicks each; loses previous Launch every switch) | **~72+ interactions** (18 Launches opened manually in tabs or sequentially) |
| **`UX-04` Failed items in a Daily Cycle (`cycle_id`)** | **4–5 interactions**, **0 temp filters created** (`103.9 ms` P95 via 1 reusable PM anchor filter `Strategy A+`) | **6–8 interactions** + creates/pollutes **persistent Saved Filter** per cycle; requires switching to RP cross-launch items view | **Not supported** *(`/item/search` cannot filter Launch attributes independently and drops `name` with `compositeAttribute`)* | **Not supported** across multiple Launches sharing `cycle_id` | **~60–90+ interactions** (filter launches by `cycle_id` → manually open 20–30 launches → filter `FAILED`) |
| **`UX-05 + UX-06` Inspect 3 failures & return to list** | **6 interactions**, **0 lost query/page** (`Inspect` → `← Back to search` × 3 inside same SPA) | **12+ interactions**, relies on browser Back or opening multiple tabs; loses diagnostic lifecycle/baseline context | **9+ interactions**, opens native log page without Project Dashboard lifecycle, baseline diff, or Cohort History Strip | N/A for cross-launch | **18+ interactions** across browser tabs |
| **Known-Launch triage** *(benchmark control)* | Not needed (and should NOT compete!) | Slower than Project Dashboard | Not needed | **1–2 interactions** (`/` → instant local filter in `pj-global-search` — **fastest, preserved unchanged!**) | Slower |

### 4.2 Qualitative Differentiator Assessment

| Dimension | Native RP Launch Filters | Native RP Test Case Search | Existing Project Dashboard | Proposed *Find Test Executions* |
|---|---|---|---|---|
| **Context switches out of Quality Intelligence** | High (full navigation to RP UI, loses theme/locale/density/anchor) | High (full navigation to RP UI) | None | **None** for qualified runs (explicit `Open in RP ↗` for excluded runs) |
| **Cross-launch failure spread visibility** | Launch-level only unless entering filter-items view | Item-level, limited to 10/page, no Launch attrs *(verified Handoff 2)* | Single Launch / pair only | **High** — compact per-execution rows with Launch attributes |
| **Persistent filter clutter / config overhead** | Medium–High (users save ad-hoc filters in RP) | Low | None | **None in UI** *(backend Saved Filter risk evaluated by Agent B in §17)* |
| **Diagnostic handoff (lifecycle, baseline diff, cohort strip)** | None (native RP log only) | None (native RP log only) | Full once Launch is found | **Direct bridge** into existing `EvidenceInspector` & Anchor Launch |
| **Information duplication risk** | Low (source of truth) | Low | Low | **Must stay low** — strictly lightweight locator rows, NO charts/rollups |
| **Cognitive load for casual tester** | High (RP query syntax + multi-level UI) | Low–Medium | Low (within 1 Launch) | **Low** (progressive disclosure: 4 primary controls; Launch vs Item split hidden until needed) |

### 4.3 Honest Condition Where *Not* Building Wins (Pre-Commitment)
In keeping with the Product Contract (`GO` / `CONDITIONAL GO` / `NO-GO`), *Find Test Executions* **only** clears the product-value bar if:
1. It stays materially faster than jumping to Native RP Test Case Search (`≤ 3–5 interactions` and acceptable P95 latency per §20).
2. Users can filter by at least core item criteria (`scenarioName` / `testCaseId` / `status`) **and** meaningful Launch-level attributes (or clearly scoped recent launches) without having to manually pre-create ReportPortal Saved Filters for every ad-hoc search.
3. Result completeness and scope bounds can be disclosed **honestly** without leaking backend plumbing jargon into the UI.

If Agent B's investigation finds that ReportPortal `5.15.6` cannot execute combined Launch + Item discovery safely without heavy filter pollution or unacceptable latency, Phase 2 must honestly narrow scope (`CONDITIONAL GO`) or recommend **`NO-GO`** in favor of a lightweight deep-link shortcut to Native ReportPortal.
