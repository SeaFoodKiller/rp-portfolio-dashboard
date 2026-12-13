# Mandatory Handoff 3 — Agent B Independent Engineering Audit of Final Prototype (`index.html`)

> **From:** Agent B — Senior Backend / Full-stack Engineer  
> **To:** Agent A — Senior Product Designer / UI/UX Specialist & Lead Agent (Orchestrator)  
> **Gate:** Mandatory Handoff 3 — Cross Review (Task Section 26)  
> **Audited Artifacts (Read-Only Inspection — Zero Prod Code Edits):**
> - Revised final prototype: [`design/prototype/index.html`](../design/prototype/index.html) (`3,500` lines · `231,899` bytes · `0` external non-SVG URLs · `0` secret hits)
> - Companion design specs: `design/UI_STATE_MATRIX.md`, `design/COMPONENT_SPECIFICATION.md`, `design/INTERACTION_DESIGN.md`, `design/UX_RESEARCH.md`, `design/VISUAL_ACCEPTANCE_CHECKLIST.md` (`0` unresolved `[Pending Agent B Verification]` placeholders remaining)
> - Agent A critique: [`joint-review/AGENT_A_REVIEW_OF_ENGINEERING.md`](./AGENT_A_REVIEW_OF_ENGINEERING.md)
>
> **Authoritative Engineering Baseline:**
> - `reportportal/service-api@5.15.6` (commit **`5a23b218c5919b10717bbceef959804894f5d06e`**)
> - `reportportal/commons-dao@5.15.8` (commit **`8f8d4a7989b6fe839d205b3994f24e0057be4029`**)
> - Dashboard `v0.5.7` (`bfdc56bf98742b8db0dc898397c8cdbb9f0c4c69`)
> - Empirical POC evidence (`qi-fte-poc`): **Tier S (`1,440`)**, **Tier M (`10,080`)**, **Tier L (`43,200`)** — `100.00%` exact physical identity reconciliation, `0.0%` HTTP errors. **Tiers `XL` (`129,600`) and `Stress` (`300,000`) are `UNEXECUTED`.**
>
> **Audit Result:** **PASS WITH MINOR CONTRACT POLISH** — **`0` Blockers**, **`6` Minor contract/edge-case mismatches**, **`5` Cosmetic/jargon/mock-fidelity notes**.  
> **Independent Agent B Engineering Verdict:** **`CONDITIONAL GO`** *(aligned with Agent A; see §4 for mandatory implementation conditions & `NO-GO` triggers)*.  
> **Date:** 2026-12-05

---

## 0. Executive Summary — Section 26 Engineering Audit Questions

Static automated scan + full 3,500-line manual code audit of [`design/prototype/index.html`](../design/prototype/index.html) confirm that **every high-severity architectural and security constraint from [`HANDOFF_2_API_CONSTRAINTS.md`](./HANDOFF_2_API_CONSTRAINTS.md) was faithfully absorbed** into the final prototype. Zero banned endpoints (`Path E`), zero HTTP-500 sorts, zero HTTP-400 operators, zero unverified global scans, and zero hidden `shared.q` mutations exist.

| # | Section 26 Engineering Audit Question | Audit Verdict | Key Evidence in `index.html` |
|---|---|---|---|
| **Q1** | Does the design require unverified dynamic facet aggregation? | **NO (PASS)** | Multi-status popover (`L1226-1235`) and defect buttons (`L2741-2744`) carry **zero** counts. Zero references to `/item/statistics` (`Path E`). Local rail counts (`L1137-1142, L2370-2375`) belong strictly to the existing single-launch `v0.5.7` Failures workspace. |
| **Q2** | Does it imply unrestricted project-wide scanning? | **NO (PASS)** | Modal header permanently displays `Completed DEFAULT launches only` (`L1193`). `#fte-time-sel` defaults to `14d` and caps at `90d` / `custom ≤ 90d` (`L1239-1246, L2244-2249`). `S01` (`L2861, L2865`) declares `≤ 200` (or `≤ 18` for 0-filter projects) **before** submission. `S11a/b/c` (`L2993-2995`) disclose exact caps. |
| **Q3** | Does it depend on unsupported sorting or unsupported operators? | **NO (PASS)** | Sort `<select>` (`L3030-3037`) lists **only** `startTime_{desc,asc}`, `name_{asc,desc}`, `status_{asc,desc}` (`duration`/`endTime`/`issueType` removed). `testCaseId` locks to `Exact match` (`L1213, L2497-2500`). `validateDraft()` blocks commas `,` (`L2223-2232`) and `≥ 2` multi-value `OR` Launch keys (`L2234-2242`). Multi-launch `DEBUG`/`IN_PROGRESS` toggles removed (`L1294-1298`). *Minor mock bug:* `L2499` uses case-insensitive `.toLowerCase()` on `testCaseId` (`D-03` below). |
| **Q4** | Does it promise complete results or exact totals from incomplete / post-filtered / Path-D queries? | **NO (PASS)** | Distinct `summaryExact` (`L1455`), `summaryBounded` (`L1456` + `partial scope` pill `L3026`), and `summaryUnknown` (`L1457` + `S12` banner `L2996` + `Showing a–b · More available` footer `L1508, L3166`). Intra-launch duplicates labeled strictly `Duplicate on this page` computed over `slice` only (`L3010-3015`). |
| **Q5** | Can navigation preserve existing diagnostic integrity? | **YES (PASS)** | Strict 3-tier `navigation.kind` (`L3061-3068, L3190-3222`): `project-dashboard` performs atomic commit (`scopeId`, `anchorLaunchId`, `mode='failures'`, `localPool = status==='FAILED' ? 'failed' : 'all'`) with **zero** mutation of `sharedQ`; `inspector-or-native` opens read-only `EvidenceInspector` with **zero** mutation of `scopeId`/`anchorLaunchId`; `native-rp` links directly via `rpUrl()` (`L1837-1841`, using `userdebug/all` for `DEBUG` + `pathItemIds[]`). `S14` (`L3193-3196`) never substitutes sibling rows. |
| **Q6** | Can cancellation, stale-response guards, `429`, `409`, and `launchSnapshotIds` paging stabilization be implemented safely? | **YES (PASS — minor mock gap noted)** | Monotonic `searchEpoch` (`L2124, L2435, L2535, L2551, L2558, L2567`), clean `abortInFlight()` on cancel/close/reset/project-switch (`L2429-2436, L2463, L3353`), `S17` `429` with live disabled `Retry-After: 2s` countdown (`L2605-2623, L2959-2971`), and `S18` `409` with `K ≤ 18` fallback (`L2974-2988`). *Minor mock note:* sort/paging clicks (`L3043, L3182-3184`) slice locally rather than firing async requests (`D-05` below). |

---

## 1. Detailed Verification of All 6 Section 26 Questions

### Q1. Dynamic Facet Aggregation (`Path E` Ban)
- **Automated check:** `0` occurrences of `statistics` or `/item/statistics` in `index.html`.
- **Cross-launch modal controls:**
  - Status picker (`L1221-1236`, rendered at `L2665-2673`) displays checkbox + color dot + localized label (`Failed`, `Passed`, `Skipped`, `Interrupted`) — **zero counts**.
  - Defect classification picker (`L1312, L2741-2744`) displays `shortName` badge (`TI`/`PB`/`AB`/`SI`/`ND`) + `longName` — **zero counts**.
  - Advanced Zone B subtitle (`L1309, L1430`) explicitly states `"No dynamic facet counts."`
- **Distinction check:** The left facet rail (`L1133-1144`, `Passed → Failed: 2`, `Component` counts at `L2370-2375`) belongs exclusively to the **existing single-launch `v0.5.7` Failures workspace** (hydrated from already-loaded single-launch leaves, zero Path E call). Safe.

### Q2. Bounded Scope vs Unrestricted Project-Wide Scanning
- **Modal header scope disclosure (`L1193`):** Persistent pill `Completed DEFAULT launches only` (`en`/`zh-CN`/`zh-TW`) with full tooltip explaining `IN_PROGRESS` & `DEBUG` exclusion. Unconfigured 0-filter projects (`nick_personal`, `L1799-1800`) additionally show `Quick scope · up to 18 launches` (`L1194, L2647`).
- **Time window enforcement (`L1239-1246, L2130`):** Defaults to `14d`; fixed options `24h`, `7d`, `14d`, `30d`, `90d`, `custom` (validated `From ≤ To` and `≤ 90 days` at `L2244-2249`). **Note:** The `<option value="all">All retrieved</option>` at `L1050` is inside the *existing* Project Dashboard context ribbon `#window-select`, **not** the cross-launch modal.
- **Pre-submit disclosure (`S01`, `L2861, L2865`):** Explicitly renders `Active search boundary: Last 14 days · up to 200 launches · Explicit submit` (or `18` launches on `nick_personal`).
- **Truncated scope banners (`L2993-2995`):** Covers all 3 empirical truncation reasons from `QUERY_CONTRACT.md` §4.3:
  - `S11a`: `launch_bound_exceeded` (`200` of `540` matching launches)
  - `S11b`: `anchor_filter_missing` / `fallback_fanout_bound` (`18` launches + 1-time PM `qi-all-default-launches` `Launch number ≥ 1` hint)
  - `S11c`: `anchor_horizon_exceeded` (`2,000` newest project launches horizon)
- **Scale honesty (`L930-931, L1177`):** Explicitly states `Tiers S/M/L` verified and `XL & Stress unexecuted`.

### Q3. Unsupported Sorting & Unsupported Operators
- **Sort allowlist (`L3030-3037`, `L2520-2529`):** Verified every `<option>` in `#fte-sort-sel` maps 1:1 to `QUERY_CONTRACT.md:82` (`startTime_desc`, `startTime_asc`, `name_asc`, `name_desc`, `status_asc`, `status_desc`). Zero `duration`, `endTime`, or `issueType` sort options exist (confirmed all 3 throw HTTP `500` in `BENCH-12`).
- **`Test Case ID` exact-only (`L1213, L2657-2658`):** Switching `#fte-field-sel` to `testCaseId` renders the locked `Exact match` pill (`filter.cnt.testCaseId` returns HTTP `400`, `errorCode 40011`).
- **Multi-value Launch `OR` constraint (`L2209-2211, L2234-2242`):** Detects `orKeys.length >= 2`, highlights conflicting chips in red (`L2800-2801`), shows inline error `t.errSecondOr(k1, k2)`, and offers 1-click fix `"Keep 1 multi-value attribute"` (`L2237-2240`, `L2950-2954`). Directly guards against `FilterCriteriaResolver.java:96, 102` silent drop!
- **Comma delimiter guard (`L2223-2232, L3446, L3455`):** Rejects `,` in both Launch and Item attribute keys/values (`Condition.java:618, 710`), while permitting colons `:` (`ref: 'batch:2026:01'` demonstrated at `L1872, L1911`), CJK (`L1922`), `%`, and `_`.
- **Scenario name min-length (`L2251-2253`):** Rejects 1-character substring query (`q.trim().length === 1`), while permitting blank `q` with active filters (`QRY-04`) and `≥ 2` characters (`QRY-01`).
- **Multi-launch `DEBUG` / `IN_PROGRESS` removal (`L1294-1298, L2484-2485`):** Only `Include INTERRUPTED launches` remains; multi-launch `executeMockQuery()` strictly drops `launchMode !== 'DEFAULT' || launchStatus === 'IN_PROGRESS'`. Direct single-launch `directLaunchId` (`L2481-2482`) correctly reaches `DEBUG` launch `#4198` (`L2004-2018`, Path D `27.7 ms` P95 at Tier L).
- **Zero-defect `SKIPPED` auto-TI guard (`L2751-2765, L3088`):** Auto-pairs `FAILED` when picking a defect, warns if `ti001` is queried without `FAILED`, and suppresses defect badges on `SKIPPED` rows (`r.status === 'FAILED' && r.defect`).

### Q4. Completeness & Exact Count Honesty
- `totalAccuracy === 'exact'` (`S03`/`S05`): `L1455` shows exact `total` + `launchesChecked` + time window.
- `totalAccuracy === 'exact_within_bound'` (`S11a`/`S11b`/`S11c`): `L1456` shows `matches in newest {chk} of {avail} launches` + amber `partial scope` pill (`L3026`).
- `totalAccuracy === 'upper_bound'` / `'unavailable'` (`S12`): `L1457` withholds total (`exact total withheld`), pinned info banner (`L2996`) explains post-filtering of inherited launch attributes or 32-bit hash collisions, and footer (`L3166, L3177`) renders `Showing a–b · More available` / `Page N` (zero fabricated `of X`!).
- **Physical identity preservation:** Keyed strictly by `${r.project}:${r.launchId}:${r.itemId}` (`L3046, L3135, L3192`). Demonstrates 18 distinct instrument launches + intra-launch duplicate `#81099` on `#4245` (`L1882-1898`), labeled strictly **`Duplicate on this page`** (`L1503`) computed solely on the visible `slice` (`L3010-3015`).
- **Retry duration transparency (`L3100-3101, L3109-3113, L3263-3267`):** Shows `finalDurationMs` as primary duration, `2 att. · Σ5.5s` underneath, and expanded breakdown (`Final attempt`, `Cumulative (incl. retries)`, `Retry overhead`).

### Q5. Diagnostic Integrity & Navigation (`NAV-01..06`, Task Amendment)
- **State isolation (`shared.q` untouched):** `#pj-global-search` binds synchronously to `state.sharedQ` (`L3379`). Cross-launch search lives strictly inside isolated `state.fte` (`L2121`). Opening, copying `shared.q` (`L2445-2450`), filtering, searching, cancelling, erroring, or closing executes **zero** mutations on `sharedQ`, `sharedComp`, `scopeId`, `windowOpt`, `groupBy`, `anchorLaunchId`, or `mode` — live-verified by the prototype's `ctxSig()` integrity badge (`L2168-2170, L2271-2278`).
- **Keyboard shortcuts (`L3380-3384, L3390-3396`):** `/` stays guarded by `!modalOpen && !inField` (`L3394`); `Shift+Enter` inside `#pj-global-search` escalates cleanly (`L3381`); `Alt+Shift+F` opens modal outside inputs (`L3395`); `Esc` closes status popover before closing modal (`L3399-3403`).
- **3-Tier `navigation.kind` (`L3061-3068, L3190-3222`):**
  1. `project-dashboard` → `Inspect execution` (`L3063`): atomic commit setting `scopeId`, `anchorLaunchId`, `mode = 'failures'`, `localPool = item.status === 'FAILED' ? 'failed' : 'all'` (`L3211-3220`) — avoids `ProjectApp.tsx:1002` `onScopeChange` anchor reset and `state.ts:112` default `'failed'` trap! `sharedQ` is **never** overwritten!
  2. `inspector-or-native` (`INTERRUPTED` `#4195`, unmatched `#4192`, older-than-400 `#3710`) → `Open evidence` (`L3065`): opens read-only `EvidenceInspector` with amber banner (`L3255`) and **zero** change to `scopeId` / `anchorLaunchId` / KPIs (`L3204-3209`) — prevents `ProjectApp.tsx:567-573` silent `currentRun` fallback!
  3. `native-rp` (`DEBUG` `#4198`) → `Open in RP ↗` (`L3067`): calls `rpUrl()` (`L1837-1841`) emitting `/ui/#clearing/userdebug/all/4198/69200/79204/log` (ancestor `pathItemIds` included, zero N+1).
- **Neutral `PASSED`/`SKIPPED` evidence (`L3250, L3256-3260`):** Displays neutral pill, suppresses defect tag on non-`FAILED` rows, and adds neutral notice box (zero failure lifecycle mislabeling).
- **Deleted target `S14` (`L3193-3196, L2998`):** Marks row `Unavailable` and disables row action without wiping sibling rows or substituting another execution sharing `testCaseId`.

### Q6. Cancellation, Stale-Response, `429`, `409` & Paging Stabilization
- **`searchEpoch` + abort cleanup (`L2429-2436`):** Every open-with-seed, submit, cancel, reset, project switch, and simulator transition increments `state.searchEpoch` and clears active timers. In production, pairs 1:1 with `AbortController` (`res.on('close')` BFF upstream abort).
- **Cross-project / `401` safety:** `switchProject()` (`L3351-3360`) aborts in-flight searches and wipes `state.fte` + `state.returnSnap`. `S10a` (`L3331`) wipes `f.items` + `state.returnSnap`.
- **`S17` `429 search_busy` (`L2605-2623, L2959-2971`):** Disables `#fte-busy-retry` for the `Retry-After: 2` countdown (`Retry available in 2s…` → `Retry now`), preventing thundering-herd auto-retries under `MAX_CONCURRENT_SEARCHES = 1`.
- **`S18` `409 anchor_filter_modified` (`L2974-2988`):** Fails closed on Strategy A+ and gives immediate `"Search newest 18 launches"` + `"Open Filters in RP ↗"` actions.
- **No external CDN / XSS hygiene:** `0` external URLs; `esc()` escapes `&<>"'` on dynamic text interpolated into HTML (`L2165-2167`).

---

## 2. Concrete Discrepancies & Gaps Found (Honest Code Audit)

**Blockers: `0`** · **Minor: `6`** · **Cosmetic / Mock-Fidelity: `5`**  
*(None require re-freezing `index.html` during discovery; all `Minor` items MUST be addressed cleanly in the production React/BFF implementation spec before coding!)*

| ID | Severity | Location in `index.html` | Discrepancy vs `QUERY_CONTRACT.md` / Upstream RP `5.15.6` | Required Implementation Action |
|---|---|---|---|---|
| **D-01** | **Minor** | `L1209, L2130, L2251` | Field enum uses `'name'` instead of contract `'scenarioName'` (`QUERY_CONTRACT.md:68`), and omits an optional `op=eq` (exact scenario name, `BENCH-02`: `35.8 ms` P95) toggle. | Map UI `'name'` → BFF `field=scenarioName` (`op=cnt` default; optional `Exact` checkbox if desired). |
| **D-02** | **Minor** | `L2216-2255, L3443-3459` | Copy accurately states **`max 8 keys`** (Launch, `L1287`) and **`max 5 attributes`** (Item, `L1309`), **but `validateDraft()` & `+ Add` handlers do not enforce those limits**. Also `if (!k \|\| !v) return` (`L3445, L3454`) blocks **tag-only attributes** (key empty, e.g. `smoke-tag-only`, live-verified supported `1/1` in `API_CAPABILITY_MATRIX.md:27`!). | Enforce `<= 8` Launch clauses and `<= 5` Item clauses in both client validation and BFF `400`. Permit blank `key` + non-empty `value` for bare tags, and render `item.tags[]` alongside `item.attributes` inside expanded details (`L3116`). |
| **D-03** | **Minor** | `L2499` | Mock `testCaseId` filter calls `.toLowerCase()` (case-insensitive!). **In real RP `5.15.6` (`FilterTarget.java:592-594`), `filter.eq.testCaseId` hashes via Java `String::hashCode`, which is STRICTLY CASE-SENSITIVE!** Lowercasing `tc-set-0412` returns **`0` rows** in ReportPortal! | Label tooltip `Exact match (case-sensitive)`. BFF must hash-query verbatim case and post-filter via strict `item.testCaseId === requestedValue` (never `.toLowerCase()`!). |
| **D-04** | **Minor** | `L2511, L2751` | Two tiny edge cases in `ti001` defect filter (`PD-DI-05`):<br>1) `L2751` only auto-pairs `FAILED` when `statuses` is empty or includes `SKIPPED` — if user had `statuses: ['PASSED']` selected and clicks `TI`, it silently stays `['PASSED']` (`0` hits!).<br>2) `L2511` excludes `SKIPPED` auto-TI via `!d.statuses.includes('FAILED')` — in real RP SQL, picking **`['FAILED', 'SKIPPED']` + `ti001`** *does* return `SKIPPED` auto-TI rows! | 1) On adding a defect chip, merge/set `'FAILED'` whenever `!statuses.includes('FAILED')`.<br>2) Real BFF forwards `filter.in.issueType` + `filter.in.status` directly to RP; trigger the `defWarnSkip` warning whenever `ti*` (incl. custom `ti_*` subtypes!) is selected and `(statuses.length === 0 \|\| statuses.includes('SKIPPED'))`. |
| **D-05** | **Minor** | `L3043, L3182-3184, L2525, L2572-2576` | Mock prototype slices/sorts `f.items` synchronously in memory without firing async search, tracking **`launchSnapshotIds`**, or showing `S02` loading. Also: (a) `L2525` `status_asc` uses inconsistent `b.itemId - a.itemId` tie-breaker (and note PostgreSQL `status_enum` sort order may follow enum definition rather than alphabetical string order — verify live if needed!); (b) `L2572-2576` slices first 18 `launchId`s *after* item sort instead of selecting the **newest 18 launches by `launch.startTime DESC`**. | In production React: every sort / page / pageSize change triggers an explicit async `GET /executions/search` (passing pinned `launchSnapshotIds` on page flips `≥ 2`, new `AbortController`, monotonic `searchEpoch`, respecting `MAX_CONCURRENT_SEARCHES = 1`). In BFF Strategy C, Step 1 always takes newest `K = 18` launches ordered `startTime DESC, number DESC`. |
| **D-06** | **Minor** | `L2447, L2942, L2984, L3335` | 1) `L2447`: `/^TC-\|^API-/i.test(seedQuery)` auto-switches field to exact-only `testCaseId` on `Shift+Enter` — if user typed a *partial* prefix like `"TC-SET"` locally, auto-run returns `0` rows immediately!<br>2) `L2942` (`S10b` `OPERATOR` `403`) & `L2984` (`S18` `409`) call `triggerSimState('S11b')`, wiping the user's `draft` (`L3335`) and showing *"This project has no anchor Saved Filter yet"* even when the filter *exists*! | 1) Only auto-infer `testCaseId` on full-ID shape (or default to `scenarioName` and let `S04` offer 1-click switch to `Test Case ID`).<br>2) Preserve user's `draft` when clicking `"Search newest 18 launches"`, add `fallback=path_d` to `QUERY_CONTRACT.md`, and render distinct banner copy per `truncatedReason` (`anchor_filter_missing` vs `role_operator_fallback` vs `anchor_filter_modified`). |
| **D-07** | **Cosmetic** | `L1467, L1484, L1486, L1514, L2795, L3108, L3115` | Minor internal/engineering strings still appear in visible UI copy: `(HTTP 499)` (client aborts throw `AbortError`, not an HTTP 499 response!), `(anchor_horizon_exceeded)`, hardcoded `(TC-COL-Ea)` in hash-collision banner, `atomic handleNavigateToExecution()`, `(direct Path D)`, `nav=project-dashboard`, `Launch attributes (Step 1)`. | Replace with plain product wording in production i18n JSON; never leak dropped hash-collision sibling `testCaseId` strings into UI banners. |
| **D-08** | **Cosmetic** | `L2929-2945` | `UI_STATE_MATRIX.md` defines `S10a` for both `401 unauthorized` AND `403 project_forbidden` (which must also wipe cached results + offer `Back to Portfolio`), while the prototype simulator bar includes buttons for `S10a` (`401`) and `S10b` (`OPERATOR 403`) only. Also `S05` `page === 200` `page_depth_capped` banner and mid-paging count-shift notice (`totalElements !== prevTotalElements`) are documented in spec but not simulated in mock HTML. | Implement all 3 sub-states cleanly (`401`, `403 project_forbidden`, `403 role_operator_restricted`) + `page === 200` & count-shift notices in production React. |
| **D-09** | **Cosmetic** | `L1512, L3204-3209` | `inspNeutralNote` (`L1512`) appends `"(failScope set to 'all')"` even when opening a Tier 2 **read-only** `PASSED`/`SKIPPED` execution (`inspector-or-native`) where `localPool` was intentionally **not** mutated! | Conditionally append `failScope` note only when `!readOnly` (Tier 1 navigation). |
| **D-10** | **Cosmetic** | `L2246, L2481-2494, L2719, L2726` | 1) `L2246`: `(b - a) / 86400000 > 90` treats date-only endpoints slightly loosely by 1 day (`00:00` vs `23:59:59.999`).<br>2) `L2481`: when `directLaunchId` is set, multi-launch filters (`timeRange`/`launchAttrs`/`launchName`) are ignored silently without visually dimming them.<br>3) `L2719`: placeholder hardcodes `e.g. 4198 (DEBUG)` even on `nick_personal`.<br>4) `L2726`: dropdown selects only 1 value (2nd OR value requires `+ Add`, and picking from `<select>` overwrites prior OR values at `L2734`). | 1) Normalize `fromMs` (start of day) to `toMs` (end of day), validate `toMs - fromMs <= 90 * 86_400_000`.<br>2) Visually dim/note ignored multi-launch filters when `directLaunchId` is entered (and note **`OPERATOR` gets `403`** if entering a `DEBUG` `launchId` per `LaunchAccessValidatorImpl.java:61-64`!).<br>3) Use neutral placeholder (`e.g. 1234`).<br>4) Provide clear multi-value chip UI for the single allowed OR key. |
| **D-11** | **Cosmetic** | `L2593, L2994` | Mock simulator placeholders: `L2593` uses `Math.max(distinctL.length, 42)` for `launchesChecked` and `L2994` uses `Math.max(24, f.totalAvailLaunches \|\| 47)`. | Strictly bind to live `coverage.launchesChecked` and `coverage.totalMatchingLaunches` from BFF response (zero floor clamping). |

---

## 3. Direct Engineering Responses to Agent A's 5 Follow-Up Questions

From [`AGENT_A_REVIEW_OF_ENGINEERING.md`](./AGENT_A_REVIEW_OF_ENGINEERING.md) §3 (`L215-226`):

1. **Expose `fallbackStrategy=path_d` opt-in query param on `409 anchor_filter_modified` (`R-06`):**  
   **ENDORSED (Accept for MVP contract).** Keep default Strategy A+ **fail-closed (`409`)** so tampered anchor filters never silently narrow results. Adding an explicit optional query param (`fallback=path_d`) lets the `"Search newest 18 launches"` CTA immediately execute Strategy C (`K ≤ 18`, `c = 1` sequential on 1-CPU DBs, `482.7 ms` P95 at Tier L) returning `coverage.truncatedReasons: ['anchor_filter_modified', 'fallback_fanout_bound']`. Same mechanism cleanly serves `404 anchor_filter_not_found` and `OPERATOR` `403`.

2. **BFF-side in-memory evaluation for a 2nd multi-value `OR` Launch attribute (`R-13`):**  
   **ENDORSED AS POST-MVP (v1.1) — NOT MVP default.** Technically sound for small launch windows: when pre-2nd-OR `GET /launch` `totalElements ≤ 300` (1 page, `~360 KB`), evaluating a 2nd `OR` key in BFF memory avoids `FilterCriteriaResolver.java:96, 102` with zero writes and zero extra RP calls. However, when pre-OR `totalElements > 300`, paginating all launch pages adds extra HTTP calls + partial-count ambiguity. **MVP keeps `≤ 1` native OR key + `S13`** for predictable latency and simple semantics; promote to v1.1 if real usage telemetry shows testers frequently hitting `S13`.

3. **Commit atomic `handleNavigateToExecution()` + fix `rpLinks.ts` `DEBUG` path (`userdebug/all`) together (`NAV-01`, `NAV-04`):**  
   **ENDORSED (Mandatory Day-1 PR requirement).** Must ship together in one PR alongside explicit `failScope: status === 'FAILED' ? 'failed' : 'all'` (`state.ts:112`). Also include a quick live check of `#/{project}/userdebug/all/{launchId}/{...pathItemIds}/{itemId}/log` routing against `service-ui:5.15.6`. *(Separate follow-up ticket outside FTE: fix pre-existing `bff/src/rpClient.ts:327` `/launch/mode?filter.eq.mode=DEBUG` HTTP `400` bug.)*

4. **Add `Retry-After` telemetry & client-side jitter (`+0–400 ms`) on `429 search_busy` (`R-02`):**  
   **ENDORSED (Mandatory Day-1 observability).** Emit structured counters (`fte_search_total`, `fte_search_429`, queue depth, upstream latency, `iattrCount`, `executionMode` — **strictly zero raw query strings/terms** per `SECURITY_REVIEW.md` §5!). Keep manual user retry (zero automatic polling loops) with `Retry-After: 2` + optional `+0–400 ms` jitter. Alert threshold: sustained `> 5%` `429` rate during triage windows triggers DB vCPU scaling review + `60 s+` soak test.

5. **Provision clear anchor-filter `description` & naming convention (`R-06`):**  
   **ENDORSED.** Recommended PM setup spec for `qi-all-default-launches`:
   - `name`: `qi-all-default-launches`
   - `type`: `Launch`
   - `conditions`: `[{ "filteringField": "number", "condition": "gte", "value": "1" }]`
   - `orders`: `[{ "sortingColumn": "startTime", "isAsc": false }, { "sortingColumn": "number", "isAsc": false }]`
   - `description`: `"Managed read-only anchor used by Quality Intelligence cross-launch execution search (condition: launch number >= 1). Do not edit or delete."`

---

## 4. Independent Agent B Engineering Verdict: **`CONDITIONAL GO`**

Both independent perspectives converge on **`CONDITIONAL GO`** *(verified through **Tier L: `540` launches / `43,200` statistical cases**; **`XL` (`129,600`) & `Stress` (`300,000`) remain `UNEXECUTED`**)*.

### Mandatory Pre-Implementation / Pre-GA Conditions
1. **Path E hard-banned (`R-01`):** Enforce via code review + BFF unit test that `GET /item/statistics?providerType=filter` is **never** called.
2. **Strategy A+ with 1 permanent anchor filter (`R-06`):** Pre-provision `qi-all-default-launches` (`number gte 1`) keeping BFF **100% GET-only**; validate conditions on 60s viewer-scoped cache refresh; expose `fallback=path_d` (`K ≤ 18`, `c = 1` seq) for 0-filter projects, `OPERATOR`, and `409` recovery.
3. **Ingestion protection semaphore (`R-02`, `R-04`):** Default **`MAX_CONCURRENT_SEARCHES = 1`** (queue max `3`, `429 search_busy` + `Retry-After: 2`) on 1-CPU DBs; explicit submission only; run a **`60 s+` multi-launch ingestion soak test** and verify PostgreSQL `statement_timeout` on target staging DB before raising `c ≥ 2`.
4. **Statistical leaf & post-filter invariants (`R-09`, `R-10`, `R-14`, `R-15`):** Always send `filter.eq.statistics$executions$total=1` + verify `isStatisticalLeafItem()`; post-filter exact **case-sensitive** `testCaseId` (`D-03`); post-verify `iattr` strictly against `item.attributes`; derive `hasRetries` from `retries.length > 0`; withhold `ti*` auto-TI on `SKIPPED`; downgrade `totalAccuracy` to `"upper_bound"` (`totalElements: null`) on multi-page drops.
5. **Hard scope & URL bounds (`R-03`, `R-05`, `R-11`, `R-12`):** `MAX_LAUNCHES_PER_QUERY = 200`, upstream URL guard `≤ 4,096 B`, `anchorHorizonLimit = 2,000`, `page ≤ 200`, `size ∈ {25, 50, 100}`, `window ≤ 90d` (`14d` default), `12 s` BFF deadline / `15 s` client timeout. Do **not** lift caps for Tier XL (`130K+`) or dense (`500–2,000`-case) launches without staging `BENCH-07` benchmarks.
6. **Live non-admin RBAC gate (`R-07`):** Because sandbox user `nick` holds `ADMINISTRATOR`, execute automated integration tests against real non-admin **`PROJECT_MANAGER`, `MEMBER`, `CUSTOMER`, `OPERATOR`, and unassigned `USER`** accounts + 2-user concurrent isolation before GA.
7. **Resolve `D-01..D-06` during implementation PR** (incl. atomic `handleNavigateToExecution()`, `rpLinks.ts` `userdebug/all`, `<= 8` / `<= 5` attr caps, tag-only attr support, case-sensitive `testCaseId`, `ti001` auto-pair fix, server-backed sort/paging with `launchSnapshotIds`, and live cross-frame keyboard check `NAV-06`).

### Explicit `NO-GO` Triggers
- Real `60 s+` staging ingestion soak test under `c = 1` degrades reporting throughput by **`> 10%`**.
- `BENCH-07` exceeds `10–12 s` P95 on production launch density inside `14d` / `≤ 100` launches.
- Live non-admin `MEMBER` receives unexpected `403` on `GET /item?filterId=...`.
- Stakeholders mandate multi-launch `DEBUG`/`IN_PROGRESS` search (`> 18` launches), native `duration` sorting, substring `testCaseId`, or dynamic cross-launch facet counts without upstream RP changes or new indexing infrastructure.
- Ops refuses both the 1 permanent anchor filter per project **and** the `K ≤ 18` fallback ceiling.
