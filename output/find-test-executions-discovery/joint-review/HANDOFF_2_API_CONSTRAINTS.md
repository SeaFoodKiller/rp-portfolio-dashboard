# Handoff 2 — API Constraints & Empirical Feasibility (Agent B → Agent A)

> **From:** Agent B — Senior Backend / Full-stack Engineer  
> **To:** Agent A — Senior Product Designer / UI/UX Specialist  
> **Gate:** Mandatory Handoff 2 (Section 24 + Task Amendment)  
> **Input Evaluated:** [`joint-review/HANDOFF_1_DESIGN_REQUIREMENTS.md`](./HANDOFF_1_DESIGN_REQUIREMENTS.md) *(every single requirement ID verified below)*  
> **Baseline Verified:**
> - `reportportal/service-api@5.15.6` (commit **`5a23b218c5919b10717bbceef959804894f5d06e`**)
> - `reportportal/commons-dao@5.15.8` (commit **`8f8d4a7989b6fe839d205b3994f24e0057be4029`**)
> - `postgres:18.6` (`1 CPU`, `1 GiB` RAM) · `reportportal-api` (`1 CPU`, `2 GiB` RAM)
> - Dashboard `v0.5.7` (`bfdc56bf98742b8db0dc898397c8cdbb9f0c4c69`)
> - Progressive POC tiers executed on isolated **`qi-fte-poc`**: **Tier S (`18` launches / `1,440` cases)**, **Tier M (`126` / `10,080`)**, **Tier L (`540` / `43,200`)** — `0` HTTP errors, **`100.00%` exact physical identity reconciliation**, `0` leftover `poc-fte-*` filters.
> - **Unexecuted tiers:** **Tier XL (`1,620` / `129,600`)** and **Stress (`3,000` / `300,000`)** — explicitly **NOT executed** and **NOT claimed passed**.
>
> **Engineering Feasibility Signal:** **`CONDITIONAL GO`** *(through Tier L, subject to mandatory revisions & guardrails in §1 & §3)*.  
> **Date:** 2026-12-05

---

## Status Legend

- **`Verified`** — Fully supported natively & empirically confirmed across Tiers S, M, L.
- **`Conditional`** — Supported **only with** explicit BFF guardrails, scope bounds, post-filtering, or mandatory UI disclosure (`S11`/`S12`/`S13`/`S10b`).
- **`Unsupported`** — Rejected (`400`/`500`), missing, or architecturally unsafe in RP `5.15.6` — **MUST remove/disable in `design/prototype/index.html`**.
- **`Too Expensive`** — Feasible only via unacceptable fan-out/DB load — **omit in MVP**.
- **`Out of Scope`** — Excluded by `PRODUCT_CONTRACT.md`.

---

## 1. Direct Answers to Agent A's Top 6 Open Questions

1. **Best API path (`A` vs `B` vs `C` vs `D`):**  
   **Primary: Strategy A+** — `1` permanent broad anchor Saved Filter per project (`qi-all-default-launches`, `number gte 1`) + Step 1 `GET /launch` + Step 2 `GET /item?filterId={anchorId}&launchesLimit=2000&filter.in.launchId={ids}`. Satisfies `UX-01..04` in **2 HTTP GET calls** with **zero per-query Saved Filter mutations**, identical SQL engine to Path C (`BENCH-20` Tier L P95: Path B `283.0 ms` ≈ Path C `258.3 ms`), and preserves colons in launch attributes (`pf.ref:batch:2026:01`).  
   **Automatic fallback: Strategy C (Path D bounded per-launch fan-out, `K <= 18` launches)** when a project has **0 anchor filters (`UX-08`)**, when viewer holds **`OPERATOR` role**, or for direct single-launch queries (`launchId`). **No visible mode split for the user** except when `> 18` launches match without an anchor filter (disclosed honestly via State `S11` banner + PM 1-time setup hint).  
   **Rejected:** **Path A** (`/item/search`) is prefix-only (`>= 3` chars), silently drops `name` when `compositeAttribute` is passed, caps `page.size = 10` & offset `300`, leaks `DEBUG`/`IN_PROGRESS`, has no `totalElements`, and throws `500` on camelCase sort. **Path E** (`/item/statistics?providerType=filter`) has a **CRITICAL upstream cross-project data leak** (`70,821` global rows returned on single-launch query!) and is **BANNED**.

2. **Saved Filter feasibility & `MEMBER` role permissions:**  
   - **Per-query temp filters (Strategy B) are REJECTED** (project-wide visibility pollution, no owner check on `PUT`/`DELETE`, activity-log spam, orphan risk on crash, colon truncation bug `pf.note:foo:bar:baz → pf.note:foo`).
   - **`MEMBER`, `CUSTOMER`, and `PROJECT_MANAGER` CAN all execute Path B/C `filterId` queries** (`GetTestItemHandlerImpl.java:214-220` only blocks `OPERATOR`!). *Caveat:* `nick` was promoted to `ADMINISTRATOR` in the sandbox to create `qi-fte-poc`, so non-admin roles are **source-verified** and require a live pre-GA test with real non-admin accounts (`SECURITY_REVIEW.md` §1).
   - **Non-admin `OPERATOR` gets HTTP `403 ACCESS_DENIED`** on any `filterId` query → auto-fallback to Strategy C (`K <= 18` `DEFAULT` launches) or structured `403 role_operator_restricted` (State `S10b`).
   - With Strategy A+, BFF stays **100% GET-only** because a PM creates **1** named filter once per project (`qi-all-default-launches`). BFF verifies its conditions (`number gte 1`) on 60s cache refresh because RP `5.15.6` has no owner check preventing another member from modifying it!

3. **Launch-level vs Item-level attribute separation:**  
   - **Launch attributes (`LFLT-01`)** are evaluated cleanly on **Step 1 `GET /launch`** (zero mixing with item attributes, preserves colons!). Parent Launch metadata (`name`, `number`, `mode`, `status`, `startTime`, `attributes[]`) comes back in that same Step 1 response — **zero N+1 hydration calls!**
   - **Item attributes (`IFLT-01`)** on Step 2 `GET /item` have an **upstream mixing bug/feature** (`FilterTarget.java:793-819`): `compositeAttribute` concatenates BOTH `LAUNCH_ATTRIBUTE` and `ITEM_ATTRIBUTE` in SQL `HAVING` (live proof `P4`: launch-only `pf.instrument_type:EQ_CASH` leaked **`563` items at M / `2,403` at L!**). **Fix:** BFF **post-verifies** `iattr` strictly against `item.attributes`. If any inherited row is dropped on a multi-page result (`totalPages > 1`), downgrade count accuracy to **`"upper_bound"` (`totalElements: null` → State `S12`)**.

4. **Statistical leaf purity & `totalElements` accuracy:**  
   - **`filter.eq.hasStats=true&filter.eq.hasChildren=false` alone leaks empty `SUITE` & childless `TEST` containers (`3` leaked across S/M/L)!**
   - Adding **`filter.eq.statistics$executions$total=1`** yields **100.00% exact statistical leaves AND exact `totalElements`** (`1,440` S, `10,080` M, `43,200` L; `0` dups/missing/extra!) for modest overhead (`+97–156 ms` P95 at Tier L, still `< 0.4 s`).
   - State **`S12` (`totalElements: null`)** is only needed when: (a) a `testCaseId` 32-bit hash collision or `iattr` inherited launch-attr false positive is dropped on a multi-page result, or (b) Strategy C fan-out stopped early. State **`S11`** is needed whenever `launchesChecked < totalMatchingLaunches` (`> 200` launches, `> 18` in zero-filter fallback, or outside `anchorHorizonLimit = 2000`).

5. **Measured `P95` latency, safe scope ceiling & ingestion safety:**  
   - **Tier M (`10,080` cases):** single-field & `BENCH-06` P95 = **`23.6–215.2 ms`**; `BENCH-07` (`HAVING` item attr) = **`845.9 ms`**.
   - **Tier L (`43,200` cases):** single-field & `BENCH-06` P95 = **`35.8–404.1 ms`**; `BENCH-07` (`180` `sit` launches + item attr `HAVING`) = **`2,710.7 ms`** *(super-linear `~4.6×` jump from M!)*.
   - **Recommended defaults & hard caps:** Default window **`14d`**; hard cap **`MAX_LAUNCHES_PER_QUERY = 200`** (URL `~1.2–1.9 KB`, safely below Tomcat's verified `8 KB` rejection at `1,600` synthetic IDs / `8,151 B`); **`anchorHorizonLimit = 2000`** (`P1` proved zero penalty up to `100,000`, `43.6 ms` P95 at `5,000`); advisory tip to narrow scope `<= 100` launches when adding Item attributes; **slow-query cue `S06` stays at `2.0 s`**; BFF deadline **`12 s`** / client timeout **`15 s`**.
   - **CRITICAL Ingestion Guard (`P5` Tier L on 1-CPU DB):** Paced **`c=1` (`1 rps`) = `6.40%` throughput drop (PASS `≤ 10%`)**, **`c=2` (`2 rps`) = `27.15%` drop (FAIL)**, **`c=5` stress = `92.36%` drop (FAIL)**. **Explicit submission ONLY** (never search-as-you-type!) + BFF concurrency cap **`MAX_CONCURRENT_SEARCHES = 1`** (returns HTTP **`429 search_busy`** with `Retry-After: 2` when queue > 3 — Agent A should wire a clean retryable busy state!).

6. **Navigation `pathItemIds` & out-of-window / excluded launches:**  
   - **`pathNames.itemPaths[]` IS already included** on every Path B `TestItemResource` (`zero` N+1 calls!) to build exact native RP `testItemUrl()` deep links.
   - **`EvidenceInspector` (`GET /items/:id/evidence?launchId=X`) CAN open older (`>400th`) and excluded `DEFAULT` launches (`INTERRUPTED`, `adhoc`, `obs:unmatched`) read-only without mutating `anchorRun`/KPIs**, because `ensureLaunchSummary()` (`service.ts:380`) fetches any launch by ID! **HOWEVER, they CANNOT become `anchorRun`** (`ProjectApp.tsx:567-573` silently falls back to `currentRun`!). Use 3-tier `navigation.kind`: `'project-dashboard'` \| `'inspector-or-native'` \| `'native-rp'`.

---

## 2. Complete Requirement-by-Requirement Evaluation Matrix

### 2.1 Prioritized User Journeys (`UX-01..10`)

| ID | Journey | Verdict | Execution Path & Key Constraints |
|---|---|---|---|
| `UX-01` | Known scenario name across multiple Launches | **`Verified`** | Strategy A+ `filter.cnt.name` (`ILIKE`, Tier L P95 `366.0 ms`) or `filter.eq.name` (`35.8–100.5 ms`). |
| `UX-02` | Unknown target Launch (`env` + date range + `FAILED`) | **`Verified`** | Step 1 `GET /launch` (`lattr` + `filter.btw.startTime`) + Step 2 `filter.in.status=FAILED` (`<= 200` launches). |
| `UX-03` | Cross-product investigation (18 Launches, distinct Launch attrs) | **`Verified`** | Exact unmerged `(project, launchId, itemId)`; launch attrs hydrated from Step 1 (Tier L `k=18` P95 `151.4 ms` A+ / `195.8 ms` D `c=2` / `482.7 ms` D `c=1`). |
| `UX-04` | Batch / Cycle investigation (`cycle_id` + `FAILED`) | **`Verified`** | `BENCH-08` Strategy A+ Tier L P95 `103.9 ms` (`0` temp Saved Filters created). |
| `UX-05` | Diagnostic navigation into Project Dashboard / `EvidenceInspector` | **`Conditional`** | Requires atomic `handleNavigateToExecution()` helper (`ProjectApp.tsx:1002` currently resets `anchorLaunchId` on `scopeId` switch) + explicit `failScope: 'all'` for `PASSED`/`SKIPPED`. |
| `UX-06` | Return to previous search results (preserve query + page) | **`Verified`** | Client in-memory snapshot + `launchSnapshotIds` stabilizes SQL `OFFSET` against newly completing launches (`0` duplicates across `145` Tier L pages). |
| `UX-07` | Cancel search / close without mutating diagnostic context | **`Conditional`** | Clean client `AbortController` + monotonic `searchSeq` + BFF upstream abort (`BENCH-18`). *Caveat:* RP `findByFilter` lacks server-side SQL query timeout (`R-04`). |
| `UX-08` | Unconfigured project (Observed Mode, 0 Saved Filters) | **`Conditional`** | Zero-filter projects auto-use **Strategy C (`K <= 18` launches)** with `S11` disclosure if `> 18` launches match (and hint that creating 1 anchor filter lifts cap to `200`). |
| `UX-09` | Non-governed / excluded execution (`DEBUG`, `ad-hoc`, `INTERRUPTED`, `>400th`) | **`Conditional`** | `ad-hoc`, `INTERRUPTED`, `obs:unmatched`, and `>400th` `DEFAULT` launches are returned with `navigation.kind: 'inspector-or-native'`. **`DEBUG` & `IN_PROGRESS` are NOT returned** by Path B/C (mandatory disclosure!). |
| `UX-10` | Large-scale search (43K verified; 130K+ unexecuted) | **`Conditional`** | Verified through **Tier L (`540L / 43,200` cases)** under `MAX_LAUNCHES_PER_QUERY = 200` & `MAX_CONCURRENT_SEARCHES = 1`. **Tier XL (`130K`) & Stress (`300K`) are `UNEXECUTED`.** |

### 2.2 Query Capabilities (`QRY-01..07`)

| Req ID | Verdict | Exact Supported Operator / Constraint & Measured Latency |
|---|---|---|
| **QRY-01** | **`Verified`** | Path B `filter.cnt.name` (case-insensitive substring `ILIKE '%...%'`, min **2 chars** recommended by BFF) and `filter.eq.name`. Tier L P95: unique `35.8 ms`, repeated `100.5 ms`, EN `cnt` `366.0 ms`, CJK `cnt` `222.8 ms`. *(Do NOT use Path A prefix-only `swt`.)* |
| **QRY-02** | **`Conditional`** | **`eq` (`filter.eq.testCaseId`) supported** (Tier L P95 `348.4 ms`), **BUT uses 32-bit `String::hashCode`** (`FilterTarget.java:592-594`; live `TC-COL-FB` returned `["TC-COL-Ea", "TC-COL-FB"]`!). BFF post-filters exact string! **`cnt` (`contains`) is `Unsupported`** (HTTP `400`, `errorCode 40011`) — **remove/disable partial option on Test Case ID!** |
| **QRY-03** | **`Verified`** | `filter.eq.hasStats=true&filter.eq.hasChildren=false&filter.eq.statistics$executions$total=1` + defensive BFF `isStatisticalLeafItem()`. Excludes suites, empty `SUITE`/`TEST` containers (`3` caught!), nested steps, hooks, and retry children (`100.00%` exact across S/M/L). |
| **QRY-04** | **`Verified`** | Path B allows blank `q` cleanly when ≥ 1 narrowing Launch or Item filter is supplied (`BENCH-01`, `BENCH-07`, `BENCH-08`, `BENCH-09`). |
| **QRY-05** | **`Conditional`** | Name + Status + Time + Launch attrs + Item attrs all combine via `AND`. **Rejected combos (wire to State `S13`):** `testCaseId + cnt`, `savedFilterId + dynamic launch filters`, `>= 2` multi-value OR launch-attr keys, comma `,` inside single attribute value, forbidden sorts (`duration`/`endTime`/`issueType`). |
| **QRY-06** | **`Conditional`** | **CJK** (`保證金`, `沪深港通`), slashes, brackets, quotes, **`%`**, and **`_`** are **SAFE** (`Condition.java:132` `DSL.escape(..., '\\')`; live `P4`: `%`=`1/4`, `_`=`1/4`!). **Colons `:`** are safe in `GET /launch` & `GET /item` query params (`1/1`). **Commas `,`** are hardcoded `VALUES_SEPARATOR` (`Condition.java:618, 710`) → BFF rejects `,` inside single attribute `key`/`value` (`400 invalid_delimiter`). |
| **QRY-07** | **`Out of Scope`** | Confirmed excluded — do NOT promise log/stack-trace search in UI. |

### 2.3 Primary Scope & Time Boundary Filters (`FLT-01..04`)

| Req ID | Verdict | Exact Constraint / Behavior |
|---|---|---|
| **FLT-01** | **`Verified`** | Applied to **`launch.startTime`** on Step 1 `GET /launch?filter.btw.startTime=<fromMs>,<toMs>` (epoch ms, avoids ISO colons). Presets `24h`, `7d`, **`14d` (default)**, `30d`, `90d`. |
| **FLT-02** | **`Verified`** | Supported cheaply on the same `filter.btw.startTime` parameter; cap span `<= 90 days` (`fromMs <= toMs`) to prevent unbounded multi-year queries. |
| **FLT-03** | **`Conditional`** | `service-api@5.15.6` enforces only `launchesLimit > 0` (no upper cap). **`P1` confirmed silent masking** if rank > `launchesLimit` (`0` rows returned!). Use `anchorHorizonLimit = 2000` + `MAX_LAUNCHES_PER_QUERY = 200`. Step 1 `GET /launch` returns **exact** `totalMatchingLaunches` so UI displays **both** `launchesChecked` and `totalMatchingLaunches` (State `S11`)! |
| **FLT-04** | **`Verified`** | Multi-select `filter.in.status=FAILED,PASSED,SKIPPED,INTERRUPTED` works natively across Path B/C/D. `INTERRUPTED` is distinct from `FAILED` (`4/4` verified on `L0017`). |

### 2.4 Launch-Level Metadata Filters (`LFLT-01..05`)

| Req ID | Verdict | Exact Constraint / Behavior |
|---|---|---|
| **LFLT-01** | **`Verified`** | Evaluated on Step 1 `GET /launch?filter.has.compositeAttribute=k1:v1,k2:v2` (`AND`, max `8` clauses, tag-only values allowed, `:` preserved, `,` rejected). Zero confusion with item attributes! |
| **LFLT-02** | **`Conditional`** | **CRITICAL parser quirk (`FilterCriteriaResolver.java:96, 102`):** RP reads **only `parameter.getValue()[0]`** and **silently drops** repeated `filter.any.compositeAttribute` params (live `P4`: `84→84` at M, `360→360` at L!). Combining **at most 1** multi-value OR key (`filter.any.compositeAttribute=env:sit,env:uat`) with distinct single-value AND keys (`filter.has.compositeAttribute=...`) **works** (`77` M / `330` L). **UI rule:** allow single-value `AND` across keys, plus **at most 1** multi-value `OR` key (or surface `S13` if a 2nd OR key is picked). |
| **LFLT-03** | **`Verified`** | `GET /launch?filter.cnt.name=...` (or `filter.eq.name=...`), max 200 chars. |
| **LFLT-04** | **`Conditional`** | **`INTERRUPTED` toggle:** **Supported** (included by default; `incInt=0` adds `filter.ne.status=INTERRUPTED` on Step 1). **`DEBUG` & `IN_PROGRESS` multi-launch checkboxes:** **`Unsupported`** in Path B/C (`DefaultLaunchFilterProvider.java:64-70` hardcodes `mode=DEFAULT` and `status != IN_PROGRESS`!). Only single-launch `launchId` lookup (Path D) can inspect `DEBUG`/`IN_PROGRESS` runs. **Remove multi-launch `Include DEBUG` / `Include IN_PROGRESS` checkboxes; replace with honest scope disclaimer chip!** |
| **LFLT-05** | **`Verified`** | Trivial & fast: direct `launchId` routes straight to Path D `GET /item?filter.eq.launchId={id}` (`27.7 ms` P95 at Tier L) — even handles `IN_PROGRESS` & `DEBUG`! |

### 2.5 Test Item-Level Metadata Filters (`IFLT-01..04`)

| Req ID | Verdict | Exact Constraint / Behavior |
|---|---|---|
| **IFLT-01** | **`Conditional`** | **Two caveats:** (1) `FilterTarget.java:793-819` leaks inherited **Launch** attributes (`P4`: `2,403` leaked items at Tier L) → BFF **must post-verify** strictly against `item.attributes` (`totalAccuracy: "upper_bound"` → `S12` if multi-page rows dropped). (2) **`BENCH-07` super-linear cost:** `2,710.7 ms` P95 across `180` launches at Tier L! Recommend narrowing hint when `iattr` is used across large launch counts. |
| **IFLT-02** | **`Conditional`** | `filter.in.issueType=<locators>` is fast (Tier L P95 `195.1 ms`). **Confirmed `PD-DI-05` trap (`P4`):** `issueType=ti001` **returns `['FAILED', 'SKIPPED']`** unless `status=FAILED` is paired! **UI rule:** Auto-pair `status=FAILED` when user picks a defect filter (or show explicit `"Includes auto-TI SKIPPED unless status=FAILED"` disclosure). |
| **IFLT-03** | **`Verified`** | `filter.eq.hasRetries=true/false` is supported natively on Path B/C. Retries never return as duplicate top-level rows (`1` parent leaf with `retries[]` embedded). |
| **IFLT-04** | **`Too Expensive` / `Unsupported`** | **Path E is BANNED** (critical cross-project leak!). Running extra Path B queries per checkbox multiplies DB load `5×–7×` and breaks ingestion budgets. **Confirm dynamic facet counts remain OMITTED in UI.** |

### 2.6 Metadata Auto-Discovery (`META-01..04`)

| Req ID | Verdict | Exact Endpoint / Strategy |
|---|---|---|
| **META-01** | **`Conditional`** | Prefer deriving common keys/values from **already-loaded L1 `overview.launches`** (zero extra RP load!) + optional cached (`60 s`) `/launch/attribute/keys` (`61.6 ms`) & `/values` (`42.1 ms`). *Caveat:* upstream SQL has **no `LIMIT` or timeout** (`ItemAttributeRepositoryCustomImpl.java:99-124`) — BFF must truncate (e.g. max 100 values) & require `>= 2` chars for value search. |
| **META-02** | **`Conditional`** | `/item/attribute/keys` (`36.5 ms`) & `/values` (`42.7 ms`) are item-only (`system=false`) and have a **10s timeout** (`L127-160`), **no SQL `LIMIT`**. Always allow freeform `key:value` fallback! Do **NOT** use `/item/attribute/keys/all` (`198.9 ms`, mixes launch + item keys). |
| **META-03** | **`Verified`** | Reuse `ProjectOverviewDto.defectSubtypes`; `locator` strings (`ti001`, `pb001`, custom `pb_*`, `si_*`) match `filter.in.issueType` directly. |
| **META-04** | **`Verified`** | Unconfigured/sparse projects return `[]` rapidly with HTTP `200` and zero stream config dependencies. |

### 2.7 Result Row Fields (`RES-01..14`)

| Req ID | Verdict | Source & Important Caveat |
|---|---|---|
| **RES-01** | **`Verified`** | `(project, launchId, itemId)` — unique key; never collapse. |
| **RES-02** | **`Verified`** | Full untruncated `name` (200+ char & CJK verified) + `parameters[]` + normalized `displayName`/`paramsLabel`. |
| **RES-03** | **`Verified`** | `testCaseId: string \| null` (`1,080/1,080` `null` rows preserved at Tier L). |
| **RES-04** | **`Verified`** | Exact leaf `status` (`PASSED`, `FAILED`, `SKIPPED`, `INTERRUPTED`). |
| **RES-05** | **`Verified`** | Hydrated in O(1) from Step 1 `GET /launch` map (**zero N+1 calls!**). |
| **RES-06** | **`Verified`** | Report **both `finalDurationMs` (final attempt) AND `cumulativeDurationMs` (sum incl. `retries[]`)** explicitly so retry rows aren't ambiguous! |
| **RES-07** | **`Verified`** | Parent `launch.attributes` hydrated from Step 1 `GET /launch` (`pf.seed_*` stripped). |
| **RES-08** | **`Verified`** | `defect` returned on `FAILED` items; **withheld (`null`)** on `SKIPPED` items with `ti*` auto-TI (`PD-DI-05`). |
| **RES-09** | **`Verified`** | `navigation: { kind, canAnchorInDashboard, canInspectEvidence, scopeId, qualified, recommendedWorkspace, recommendedFailScope, exclusionReason, nativeItemUrl, nativeLaunchUrl }`. |
| **RES-10** | **`Verified`** | Item's own `attributes` (`system=false`) + bare `tags[]`. |
| **RES-11** | **`Conditional`** | **`TestItemResource` omits `hasRetries` boolean in JSON!** BFF derives `hasRetries = retries.length > 0` and `attemptCount = 1 + retries.length` from embedded `retries[]`. |
| **RES-12** | **`Verified`** | Built from `pathNames.itemPaths[].name` already present in Path B response (zero extra calls). |
| **RES-13** | **`Conditional`** | Rename/label strictly as **`pageDuplicateInLaunch`** — flags `>= 2` rows sharing `(launchId, testCaseId)` **on the current page only** (cannot prove full-launch cardinality without scanning whole launch!). |
| **RES-14** | **`Conditional`** | Populate `errorExcerpt` **only** from `issue.comment` / `description` already on item payload — **zero N+1 log fetches**. Empty (`null`) when absent. |

### 2.8 Pagination, Sorting, Completeness & Saved Filters (`PAG-01..05`, `SF-01`)

| Req ID | Verdict | Exact Constraint / Behavior |
|---|---|---|
| **PAG-01** | **`Verified`** | `size ∈ {25, 50, 100}` (RP `MAX_PAGE_SIZE = 300,000` despite Javadoc saying `300`, BFF caps `<= 100`). Cap `page <= 200` (max offset `20,000`; Tier L `BENCH-11` mid `p432` was `143.5 ms` P95). |
| **PAG-02** | **`Verified`** | `startTime,DESC&id,DESC` deterministic across repeated calls (`0` duplicates across `145` Tier L pages). Pin `launchSnapshotIds` during paging to eliminate drift from newly finishing launches; detect launch deletion via `totalElements` delta hint. |
| **PAG-03** | **`Conditional`** | **Allowed:** `startTime` (newest/oldest), `name` (A–Z / Z–A), `status`. **`duration`, `endTime`, `issueType` are `Unsupported` (HTTP `500` PostgreSQL `GROUP BY` bug!) — MUST remove `Sort by duration` from UI!** |
| **PAG-04** | **`Verified`** | Returns `totalAccuracy: 'exact' | 'exact_within_bound' | 'upper_bound' | 'unavailable'`; sets `totalElements: null` (State `S12`) whenever exact count is unreliable. |
| **PAG-05** | **`Verified`** | Full `coverage` object (`complete`, `truncatedReasons[]`, `windowApplied`, `anchorHorizonLimit`, `totalMatchingLaunches`, `launchesChecked`, `excludedLaunchKinds: ['IN_PROGRESS', 'DEBUG']`). |
| **SF-01** | **`Conditional`** | **Zero per-query Saved Filter pollution** under Strategy A+. Requires **1** permanent project-level anchor filter (`qi-all-default-launches`, visible once in RP Filters tab) created once by PM; without it, works up to `K <= 18` launches via Strategy C fallback. |

### 2.9 Latency, Cancellation & Error Handling (`LAT-01..05`, `ERR-01`)

| Req ID | Verdict | Measured Evidence & Target Calibration |
|---|---|---|
| **LAT-01** | **`Verified`** | Tier M (`10K`): `BENCH-01 (+stat=1)` `113.7 ms`, `BENCH-03` `107.8 ms`, `BENCH-06 (A+)` `215.2 ms` (target `≤ 2,000 ms`). Keep `S06` slow-query cue at **`2.0 s`**. |
| **LAT-02** | **`Conditional`** | Tier L (`43K`): single-user `BENCH-01 (+stat=1)` `404.1 ms`, `BENCH-03` `366.0 ms`, `BENCH-06 (A+)` `239.7 ms` (**PASS `≤ 3,000 ms`** up to `c=5`: `1,032 ms`; fails at `c=10`: `3,607 ms` without BFF semaphore!). |
| **LAT-03** | **`Verified`** | Subsequent page flip: Tier M `82.7 ms`, Tier L `228.7 ms` P95 (target `≤ 2,000 ms`). |
| **LAT-04** | **`Conditional`** | `BENCH-07` (`180` `sit` launches + item attr `HAVING`): Tier M `845.9 ms`, Tier L **`2,710.7 ms` P95** (passes `≤ 8,000 ms`, steep scaling!). Recommended timeouts: BFF **`12 s`** (`504 upstream_timeout`), client **`15 s`**. |
| **LAT-05** | **`Conditional`** | Client `AbortController` + monotonic `searchSeq` + BFF `res.on('close')` abort verified (`BENCH-18`). Caveat: upstream lacks SQL query timeout (`R-04`). |
| **ERR-01** | **`Verified`** | All structured codes defined in `QUERY_CONTRACT.md` §4.6 (`400`, `401`, `403 project_forbidden` vs `role_operator_restricted`, `404`, **`409 anchor_filter_modified`**, **`429 search_busy` with `Retry-After: 2`**, `502`, `504`). |

### 2.10 Diagnostic Navigation (`NAV-01..06`)

| Req ID | Verdict | Exact Code Reference & Required Behavior |
|---|---|---|
| **NAV-01** | **`Conditional`** | **Confirmed bug if naive:** `onScopeChange` (`ProjectApp.tsx:1002`) resets `anchorLaunchId`! Future implementation needs an **atomic `handleNavigateToExecution({ scopeId, launchId, itemId, status })`** helper setting `scopeId`, `anchorLaunchId`, `mode`, `failScope`, and `inspectorTarget` in one state commit without mutating `shared.q`. |
| **NAV-02** | **`Verified`** | `GET /items/:id/evidence` works for `PASSED` & `SKIPPED`. Pass **`failScope: 'all'`** when landing in Failures workspace for non-`FAILED` rows (current default `'failed'` at `state.ts:112` hides them!), OR open `EvidenceInspector` in-place leaving active workspace untouched. |
| **NAV-03** | **`Verified`** | `ensureLaunchSummary()` (`service.ts:380`) fetches launches older than the newest-400 L1 scan cap directly → `EvidenceInspector` works read-only (`navigation.kind: 'inspector-or-native'`). **NEVER** set as `anchorRun` (`ProjectApp.tsx:567-573` silently falls back to `currentRun`!). |
| **NAV-04** | **`Conditional`** | Excluded `DEFAULT` launches (`INTERRUPTED`, `adhoc`, `obs:unmatched`) CAN open read-only `EvidenceInspector` (`'inspector-or-native'`) with explicit `"Excluded from governed diagnostics"` badge & zero KPI mutation. `DEBUG` & `IN_PROGRESS` use `'native-rp'` (and fix `rpLinks.ts` to emit `userdebug/all` for `DEBUG`!). |
| **NAV-05** | **`Verified`** | `pathNames.itemPaths[]` is returned directly on every Path B row → builds `#/{project}/launches/all/{launchId}/{...pathItemIds}/{itemId}/log` with **zero** extra API calls. |
| **NAV-06** | **`Conditional`** | Verified **zero conflicts** for `Shift+Enter` and `Alt+Shift+F` inside `prototype/src/`. *Caveat:* Live cross-frame `service-ui:5.15.6` iframe keyboard test should be confirmed in Playwright during Phase 3 / implementation. |

---

## 3. Mandatory Revision Checklist for Agent A (`design/prototype/index.html`)

Please incorporate these **9 empirical changes** before finalizing Phase 2 design deliverables and `design/prototype/index.html`:

1. **Remove `Sort by duration`** (and do not add `endTime` or `issueType` sorts) — keep **`Newest first (startTime DESC)`**, **`Oldest first`**, **`Name (A–Z / Z–A)`**, and **`Status`** (`PAG-03`, RP returns HTTP `500`!).
2. **Lock `Test Case ID` operator to `Exact match` only** — remove/disable `Contains` (`QRY-02`, RP returns HTTP `400`, errorCode `40011`). Show short tooltip: *"Exact match only (ReportPortal API constraint)"*.
3. **Remove multi-launch `Include DEBUG` & `Include IN_PROGRESS` toggles** — keep **`Include INTERRUPTED` toggle** + persistent scope pill: **`Completed DEFAULT launches only (running & DEBUG excluded)`** (`LFLT-04`). *(Only single-launch ID jump can reach running/DEBUG runs.)*
4. **Constrain multi-value Launch Attribute `OR` (`LFLT-02`):** Support `AND` across keys and **at most 1** multi-value `OR` key; trigger inline State **`S13`** if user adds a 2nd multi-value `OR` key (because `FilterCriteriaResolver` silently drops repeated `filter.any.compositeAttribute` params!). Also disallow literal `,` inside attribute values (`QRY-06`).
5. **Pair `status=FAILED` with Defect filter (`IFLT-02` / `PD-DI-05`):** Auto-select `FAILED` when user picks `TO_INVESTIGATE` (`ti001`) or display explicit notice that unchecking `FAILED` includes `SKIPPED` auto-TI rows. Suppress defect pill on `SKIPPED` rows.
6. **Add retryable `429 Search busy` state & `409 Anchor filter modified` state (`ERR-01`):** Because BFF caps `MAX_CONCURRENT_SEARCHES = 1` (protecting active ingestion per Tier L `P5`!) and validates the anchor filter's `number gte 1` condition (`R-06`).
7. **Render `3-tier` row actions (`NAV-01..04`):**
   - `project-dashboard`: `Inspect` (or `Jump to launch`) + `RP ↗`
   - `inspector-or-native` (`INTERRUPTED`, `adhoc`, `obs:unmatched`, `>400th`): `Preview evidence` *(explicit badge: `"Outside governed window"` / `"Excluded from KPIs"` — never anchors!)* + `RP ↗`
   - `native-rp`: `Open in RP ↗`
8. **Wire honest `S11` (Bounded coverage) & `S12` (Unknown exact total) copy:**
   - Default window **`14d`**, hard cap **`200` launches** (`18` launches in **zero-filter fallback** mode on unconfigured projects `UX-08` or **`OPERATOR` role** `S10b`, with concise hint about 1-time PM anchor filter setup).
   - Keep **slow-query cue `S06` at `2.0 s`** (add subtle *"Item-attribute queries scan more metadata — consider narrowing date range"* copy when `iattr` is active, reflecting `BENCH-07`'s `2.7 s` P95 at Tier L!).
   - Timeout `S08` text calibrated to **`12–15 s`**.
9. **Keep dynamic facet counts OMITTED (`IFLT-04`):** Never display per-status or per-defect live totals next to filter checkboxes (Path E is banned due to critical cross-project leak!). Label duplicate hint strictly as **`Duplicate on this page`** (`RES-13`). Disclose final vs cumulative retry duration in expanded row details (`RES-06`).

---

## 4. Reference Companion Engineering Docs
- [`engineering/API_FEASIBILITY_REPORT.md`](../engineering/API_FEASIBILITY_REPORT.md)
- [`engineering/API_CAPABILITY_MATRIX.md`](../engineering/API_CAPABILITY_MATRIX.md)
- [`engineering/SAVED_FILTER_STRATEGY.md`](../engineering/SAVED_FILTER_STRATEGY.md)
- [`engineering/QUERY_CONTRACT.md`](../engineering/QUERY_CONTRACT.md)
- [`engineering/DATA_CORRECTNESS_REPORT.md`](../engineering/DATA_CORRECTNESS_REPORT.md)
- [`engineering/PERFORMANCE_BENCHMARK.md`](../engineering/PERFORMANCE_BENCHMARK.md)
- [`engineering/SECURITY_REVIEW.md`](../engineering/SECURITY_REVIEW.md)
- [`engineering/INTEGRATION_FEASIBILITY.md`](../engineering/INTEGRATION_FEASIBILITY.md)
- [`engineering/TECHNICAL_RISK_REGISTER.md`](../engineering/TECHNICAL_RISK_REGISTER.md)
- [`engineering/EXISTING_ARCHITECTURE_REVIEW.md`](../engineering/EXISTING_ARCHITECTURE_REVIEW.md)
