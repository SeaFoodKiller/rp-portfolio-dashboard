# Final Unified Design Specification — Find Test Executions (MVP)

> **Status:** Authoritative Pre-Implementation Discovery Design *(Post Handoff 1, Handoff 2 & Handoff 3 Reconciliation — NO production code modified)*  
> **Owner:** Lead Agent — Orchestrator *(unifying Agent A's revised `design/` specs + `design/prototype/index.html` and Agent B's `engineering/QUERY_CONTRACT.md`)*  
> **Baseline:** `rp-portfolio-dashboard` `v0.5.7` (`bfdc56b`) · ReportPortal `26.0.7` (`service-api@5.15.6`, `commons-dao@5.15.8`)  
> **Recommended Scope:** MVP under **`CONDITIONAL GO`** (verified through Tier L: `540` launches / `43,200` statistical cases)  
> **Date:** 2026-12-05

---

## 1. Product Identity & Architectural Positioning

> **Find Test Executions locates. Project Dashboard diagnoses. Portfolio Dashboard governs. Native ReportPortal manages and aggregates.**

- **Surface:** Temporary, project-level **Wide Modal** (`<dialog>`, `min(1160px, calc(100vw - 48px))`, expanding up to `min(86vh, 840px)`) launched progressively from the **existing** `#pj-global-search` control (`ProjectChrome.tsx`).
- **BFF Posture:** Strictly **read-only (`GET` / `HEAD`)**, Option B same-origin proxy, zero upstream mutations, zero direct PostgreSQL connections, zero external indexing services (OpenSearch/Logstash forbidden).
- **Domain Neutrality:** Zero hardcoded clearing terms (`Instrument Type`, `Daily Cycle`, etc.). All Launch-level and Test Item-level attributes are discovered dynamically per project (works cleanly in both Governed and Observed-only projects).
- **Physical Identity:** Every result row is uniquely keyed by `(project, launchId, itemId)` — never collapsed by logical `testCaseId`.

---

## 2. Entry Point & Search Isolation (Task Amendment)

**Selected Pattern:** **Option 2 — Progressive `"Search across launches"` action integrated into `#pj-global-search`**.

| Aspect | Specification |
|---|---|
| **Visible search controls** | **1** (`#pj-global-search` in `.pj-context-bar`) — zero redundant toolbar buttons, zero permanent navigation tabs |
| **Local contextual filtering** | **100% preserved:** `/` focuses `#pj-global-search`; typing updates `shared.q` (and URL `?q=`) synchronously across `Overview`, `Failures`, `Compare`, `Stability & Timing` unchanged |
| **Placeholder tightening** | Trim placeholder to `"Filter this view…"` (prevents truncation at `1024px` where input is `164px` wide) |
| **Trigger mechanisms** | (1) `23px` hairline-separated trailing split-icon button inside `.pj-ctx-search` (opens blank modal); (2) non-blocking `FR-06` focus popover offering `Find executions across launches…` (or `Search "{q}" across launches →`, copying `shared.q` into an **independent** draft without mutating `shared.q` — **do NOT auto-switch** partial `TC-` prefixes to exact-only `testCaseId`, per `D-06`!); (3) **`Shift+Enter`** inside `#pj-global-search`; (4) optional **`Alt+Shift+F`** global launcher outside inputs; (5) inline recovery link inside zero-local-match table empty states |
| **State isolation guarantee** | Opening, editing, running, paging, cancelling, or closing the modal **never** modifies `shared.q`, `shared.attrs`, `scopeId`, `timeWindow`, `anchorLaunchId`, `baselineLaunchId`, or active Workspace. *(Ephemeral return-to-search snapshot lives strictly in React memory — never `localStorage`, never server session; wiped on project switch or `401`/`403`.)* |

---

## 3. Presentation Pattern & Visual Architecture

**Selected Pattern:** **Option A — Native `<dialog>` Wide Modal** (scored **`51.1 / 57.0`** vs Command Palette `40.2` and Right Drawer `39.2`, avoiding collision with `EvidenceInspector`'s `530px` right slide-over drawer).

- **Design Tokens:** Exact Precision Editorial Slate tokens from `prototype/src/styles/{tokens,base,project}.css` (`en` `en-GB`, `zh-CN`, `zh-TW` `zh-HK` Hong Kong FinTech register aligned with existing `zh-TW.json` glossary; Light & Dark themes; Compact & Comfortable table densities).
- **Scenario Name Rendering:** Inherits `SCALE-02` defensive wrapping (`min-width: 0; overflow-wrap: anywhere; word-break: normal;`), full untruncated names readable (`~456px` column width at `1440px`, `~356px` at `1024px`), plus inline expandable `Details ▾` disclosure showing `suitePath`, full own item `attributes[]` + bare `tags[]` (`D-02`), `parameters`, retry attempt breakdown, and `errorExcerpt` (`issue.comment`/`description` only — zero N+1 `/log` fetches).
- **Duration Display:** Final attempt duration (`finalDurationMs`), plus subtle retry metadata when `retries.length > 0` (`2 att. · Σ5.5s` cumulative, computed directly from embedded `retries[]` because RP JSON omits `hasRetries` boolean).
- **Duplicate Hint:** Strictly page-local **`Duplicate on this page`** pill (never claiming full-launch cardinality).
- **Header Disclosure Pill:** Persistent subtle badge **`Completed DEFAULT launches only`** (reflecting upstream `DefaultLaunchFilterProvider.java:64-70`).

---

## 4. Query Controls & Verified Operator Contract

**Explicit Submission Only:** Queries fire **only** on `Search` click, `Enter`, sort change, or page change (**zero** search-as-you-type).

### 4.1 Primary Controls (Always Visible)
- **Field selector (`query.field`):** `scenarioName` *(canonical enum, `D-01`)* — case-insensitive contains `cnt` (min `2` chars when non-empty; `%`/`_` safely escaped) **OR** `testCaseId` — locked **`Exact match (case-sensitive)`** badge (`D-03`; `cnt` returns HTTP `400`; BFF post-filters 32-bit `String::hashCode` collisions). Blank text allowed when ≥ 1 Launch or Item filter is applied.
- **Status (`itemFilters.statuses`):** Multi-select popover (`FAILED`, `PASSED`, `SKIPPED`, `INTERRUPTED` → `filter.in.status`) — **zero dynamic facet counts**.
- **Time range (`launchFilters.timeRange`):** `24h`, `7d`, **`14d` (default)**, `30d`, `90d`, or `custom` (`≤ 90d`, epoch ms inclusive end-of-day, `D-10`). Applied to `launch.startTime`.
- **Advanced `Filters` toggle** (shows active filter count badge) + primary **`Search`** button.

### 4.2 Advanced Filters (Progressive Disclosure — 2 Distinct Side-by-Side Zones)

| Zone | Filter | Verified API Mapping | Guardrails / Honesty Rules |
|---|---|---|---|
| **Zone A · Launch-level** | Launch Name (`cnt`) | `GET /launch?filter.cnt.name=...` | ≤ 200 chars; dimmed if `directLaunchId` set (`D-10`) |
| **Zone A · Launch-level** | Direct Launch ID | Direct Path D `GET /item?filter.eq.launchId={id}` | Single-launch escape hatch (works for `DEBUG` & `IN_PROGRESS`; `OPERATOR` gets `403` on `DEBUG`) |
| **Zone A · Launch-level** | Launch Attributes (`key:value` + bare tags) | `filter.has.compositeAttribute` (AND) + max **1** `filter.any.compositeAttribute` (OR) | **Max `8` keys** enforced runtime (`D-02`); **max `1` multi-value OR key** (`S13` on `≥ 2`); `:` allowed, literal `,` rejected |
| **Zone A · Launch-level** | `Include INTERRUPTED launches` | Omit `filter.ne.status=INTERRUPTED` when checked | Default checked (`true`). No multi-launch `DEBUG`/`IN_PROGRESS` toggles |
| **Zone B · Test Item-level** | Defect Classification | `filter.in.issueType=<locators>` | Zero counts; auto-pairs `FAILED` (`D-04`); suppresses auto-TI pill on `SKIPPED` (`PD-DI-05`); explicit warning if `SKIPPED` also selected |
| **Zone B · Test Item-level** | Item Attributes (`key:value` + bare tags) | `filter.has.compositeAttribute` + **BFF post-filter strictly on `item.attributes`** | **Max `5` keys** enforced runtime (`D-02`); literal `,` rejected; shows amber advisory when combined with broad launch set (`BENCH-07` `2.71 s` P95 at Tier L); may yield `totalElements: null` (`S12`) |
| **Zone B · Test Item-level** | `Had native retries only` | `filter.eq.hasRetries=true` | Derived badge from `retries.length > 0` |

### 4.3 Sorting & Pagination
- **Allowed sorts (`page.sort`):** `startTime` (`DESC`/`ASC`), `name` (`ASC`/`DESC`), `status` (`ASC`/`DESC`) — always with secondary tie-breaker `id` (`DESC`/`ASC`). Verify PG `status_enum` ordering during implementation (`D-05`). **`duration`, `endTime`, `issueType` permanently banned (HTTP `500`).**
- **Pagination:** Page sizes `25`, **`50` (default)**, `100` (max page `200`). Server-side async fetch pinning `launchSnapshotIds` returned on page 1 so newly finished launches do not shift pages mid-browse (`D-05`).

---

## 5. Backend Execution Architecture

**Primary — Strategy A+ (Read-Only 2-Step Hybrid, Zero Per-Query Mutations):**
1. **Prerequisite:** **1** permanent project-level broad anchor Saved Filter named **`qi-all-default-launches`** (`number gte 1`, protective `description`, validated before use; if tampered/missing conditions → fail closed with **`409 anchor_filter_modified`** + optional explicit `fallback=path_d` opt-in).
2. **Step 1:** `GET /api/v1/{project}/launch` with dynamic time range (`filter.btw.startTime` epoch ms), Launch Name, Launch attributes (`has` + `≤ 1` `any`), and optional `ne.status=INTERRUPTED` → yields exact `totalMatchingLaunches`, `LaunchSummary` map for zero-N+1 row hydration, and capped `launchIds` (**`MAX_LAUNCHES_PER_QUERY = 200`**, `<= 4,096 B` URL guard). Checks whether selected launches stay inside **`anchorHorizonLimit = 2,000`** (`anchor_horizon_exceeded` disclosure otherwise).
3. **Step 2:** `GET /api/v1/{project}/item?filterId={anchorId}&launchesLimit=2000&isLatest=false&filter.in.launchId={ids}&filter.eq.hasStats=true&filter.eq.hasChildren=false&filter.eq.statistics$executions$total=1&...`
4. **Step 3 (BFF Post-Processing):** Exact case-sensitive `testCaseId` filter (eliminates 32-bit hash collisions), strict `item.attributes` verification (eliminates inherited launch attributes), empty-container guard, `retries[]` duration calculation, `navigation.kind` classification, and `totalAccuracy` 4-state determination (`exact` | `exact_within_bounded_launches` | `unknown_post_filtered` | `unknown_fallback`).

**Automatic Fallback — Strategy C (Bounded Path D Fan-Out, Zero Saved Filters):**
- Triggered automatically when a project has **no** anchor filter (`UX-08` unconfigured projects), viewer holds **`OPERATOR`** role (`GetTestItemHandlerImpl.java:214-220` returns `403` on `filterId`), single `directLaunchId` jump, or explicit user opt-in `fallback=path_d` after `409`.
- Capped at **`K ≤ 18` newest matching launches** (`startTime DESC`, sequential `c = 1` on 1-CPU DBs), covering an entire 18-instrument batch cleanly with explicit `S11b` scope disclosure.

**Permanently Banned Upstream Endpoints:**
- **`GET /api/v1/{project}/item/statistics?providerType=filter` (Path E)** — cross-project global DB leak (`FilterDataProviderImpl.java:62-72`).
- **`GET /api/v1/{project}/item/search` (Path A)** — prefix-only, silently drops `name` with attr, leaks `DEBUG`, `size = 10`, offset `300`.
- **Strategy B (per-query `POST/PUT/DELETE /filter`)** — violates read-only Option B, pollutes project-wide filters & activity logs, triggers colon truncation bug.

**Minimal Proposed BFF Routes (Details in [QUERY_CONTRACT.md](../engineering/QUERY_CONTRACT.md)):**
- `GET /portfolio/api/projects/:project/executions/search`
- `GET /portfolio/api/projects/:project/executions/facets` *(cached `60 s` per `authScopeKey:project`, truncated arrays, zero counts)*

**Ingestion Protection & Concurrency Controls:**
- Per-instance bounded search semaphore: **`MAX_CONCURRENT_SEARCHES = 1`** default (safe for 1-CPU DBs — **`6.40%`** ingestion delta vs `≤ 10%` target), configurable via Helm env var after staging soak tests on multi-core production DBs.
- Excess concurrent calls fail fast with **`HTTP 429 search_busy` + `Retry-After: 2`** (UI adds `0–400 ms` jitter + disabled countdown button).
- Viewer+project-scoped short-TTL search result cache (`30 s`, bypassed on `refresh=1`, evicted on `403`, keyed by `authScopeKey:project:normalizedQuery`, **never** shared across users).
- Client `AbortController` + BFF `res.on('close')` propagation + monotonic `searchEpoch` stale-response discard. Slow-query UI cue at **`2.0 s`**, upstream/BFF request timeout **`12–15 s`**.

---

## 6. Three-Tier Diagnostic Navigation & Return-to-Search

| `navigation.kind` | Matching Execution Category | Primary Row Action | Target Behavior | Anchor / KPI Mutation? |
|---|---|---|---|---|
| **`project-dashboard`** | Qualified `DEFAULT` launch inside newest-400 L1 window | **`Inspect execution`** (+ secondary `RP ↗`) | Atomic `handleNavigateToExecution({ scopeId, launchId, itemId, mode, failScope })` sets scope + anchor in 1 React batch, switches `failScope='all'` for `PASSED`/`SKIPPED` (with neutral non-failure banner), opens `EvidenceInspector` | Intentional explicit switch to target launch (restorable on close/back) |
| **`inspector-or-native`** | Qualified launch **older than 400th** L1 run, OR excluded `DEFAULT` launch (`INTERRUPTED`, `adhoc`, `obs:unmatched`) | **`Open evidence`** (+ secondary `RP ↗`) | Opens read-only `EvidenceInspector` directly over current workspace via `ensureLaunchSummary()` (`GET /launch/{id}`) | **NONE** — never triggers `ProjectApp.tsx:567-573` silent `currentRun` fallback, never qualifies excluded runs |
| **`native-rp`** | `DEBUG` launch (via direct `launchId`), `IN_PROGRESS` edge, or unresolvable scope | **`Open in RP ↗`** | Exact native deep link built from Path B `pathNames.itemPaths[]` (`userdebug/all` for `DEBUG` in `rpLinks.ts`, `launches/all` otherwise) | **NONE** |

**Return-to-Search (`UX-06`):** After `Inspect execution` / `Open evidence`, a compact contextual **`← Back to search`** pill restores the exact in-memory modal state (draft, submitted filters, pinned `launchSnapshotIds`, active page, and focused row).

---

## 7. Complete UI State Coverage (20 States)

Full specifications and trilingual `en` / `zh-CN` / `zh-TW` copy live in [UI_STATE_MATRIX.md](../design/UI_STATE_MATRIX.md):
- `S01` Initial/empty · `S02` In progress · `S03` Results (exact) · `S04` No matching results · `S05` Multi-page · `S06` Slow query (`≥ 2.0 s`) · `S07` Cancelled · `S08` Timeout (`504`) · `S09` API failure (`502`) · `S10a` Unauthenticated/Forbidden (`401`/`403 project_forbidden`) · `S10b` `OPERATOR` role restriction (`403` → `K ≤ 18` option) · `S11a` Truncated scope (`> 200` launches) · `S11b` Quick scope (`K ≤ 18`, 0-filter / `OPERATOR`) · `S11c` Anchor horizon exceeded (`> 2,000`) · `S12` Unknown exact total (`totalElements: null`, post-filtered / Path D) · `S13` Unsupported filter combination (comma, `≥ 2` OR keys, `1`-char name) · `S14` Target execution deleted/unavailable (`404`, never substitutes sibling) · `S15` Successful diagnostic navigation · `S16` Return to previous results · **`S17`** Concurrency busy (`429 search_busy` + countdown) · **`S18`** Anchor filter modified (`409 anchor_filter_modified` + opt-in `fallback=path_d`).
- **Interactive Reference Prototype:** [design/prototype/index.html](../design/prototype/index.html) *(mock data v2 — run locally via `file://`, zero external CDNs; pre-constraint baseline preserved at [index_v1_initial.html](../design/prototype/index_v1_initial.html))*.
