# Handoff 1 — Design Requirements (Agent A → Agent B)

> **From:** Agent A — Senior Product Designer / UI/UX Specialist  
> **To:** Agent B — Senior Backend / Full-stack Engineer  
> **Gate:** Mandatory Handoff 1 (Section 24 + Task Amendment)  
> **Phase:** Phase 1 → Phase 2 Input  
> **Baseline Snapshot:** `NickYin0125/rp-portfolio-dashboard` · branch `v1.1-product-craft` · commit `bfdc56b` · `v0.5.7` (`rp-portfolio:0.5.7`) · ReportPortal `26.0.7` (`service-api:5.15.6`, `commons-dao:5.15.8`)  
> **Companion Initial Prototype:** [`design/prototype/index_v1_initial.html`](file:///Users/nick/Documents/rp-portfolio-discovery/output/find-test-executions-discovery/design/prototype/index_v1_initial.html) *(mock data only — pre-API-constraint baseline)*  
> **Date:** 2026-12-05

---

## 1. Purpose & Non-Assumption Pledge

This document formally transfers prioritized UI/UX discovery requirements for **Find Test Executions** to Agent B for empirical verification against upstream `service-api:5.15.6` / `commons-dao:5.15.8` source code, the live ReportPortal `26.0.7` instance, existing BFF code (`bff/src/`), and progressive `S → M → L` POC benchmarks on `qi-fte-poc`.

**No requirement below is assumed technically achievable until Agent B verifies it in Handoff 2 (`HANDOFF_2_API_CONSTRAINTS.md`).** In Phase 2, Agent A will revise every unsupported, expensive, or restricted interaction honestly before producing the final prototype (`design/prototype/index.html`).

### Priority Definitions
- **`Must Have`:** Required for the feature to outperform manual browsing / native RP navigation (`GO` / `CONDITIONAL GO` threshold). If unsupported or infeasible, escalate directly to Lead Agent as a scope-reduction or `NO-GO` trigger.
- **`Should Have`:** Materially improves core workflows (`UX-02`..`UX-04`, `UX-10`), acceptable to constrain or omit in MVP with honest UI disclosure (`CONDITIONAL GO`).
- **`Optional`:** Nice-to-have polish only if cheaply supported natively by ReportPortal Community API without extra fan-out or Saved Filter overhead.
- **`Out of Scope`:** Explicitly forbidden by the Product Contract (listed to prevent accidental engineering over-building).

---

## 2. Recommended UX Architecture Summary (Context for Engineering)

1. **Entry Point (Task Amendment — Option 2 recommended):** Single visible search control in `.pj-context-bar` (`#pj-global-search`). Preserves instant synchronous local filtering (`shared.q`) and `/` shortcut **unchanged**. Adds:
   - Compact trailing split-icon button inside `.pj-ctx-search` (`22×20px`) for direct blank cross-launch open (`shared.q` untouched).
   - Non-blocking `FR-06` focus popover offering `Find executions across launches…` (or `Search "{q}" across launches →` copying `shared.q` into an **independent** draft without mutating `shared.q`).
   - `Shift+Enter` while `#pj-global-search` focused (primary zero-conflict keyboard escalation) + optional `Alt+Shift+F` direct launcher outside inputs.
   - Zero-local-match inline recovery link in table empty states.
2. **Presentation Pattern (Option A recommended):** Native `<dialog>` **Wide Modal** (`min(1160px, calc(100vw - 48px))`, compact initial height expanding to `min(86vh, 840px)`) — keeps the right edge clear for `EvidenceInspector` (`530px` slide-over drawer) and provides `~456px` width for long scenario names at `1440px`.
3. **Explicit Submission Only:** Cross-launch search is **NOT** search-as-you-type; requests fire **only** on **`Search`** click, `Enter`, or pagination change, each with an independent `AbortController` + monotonic `searchEpoch`.
4. **Return-to-Search (`UX-06`):** Ephemeral in-memory client snapshot only (zero server session storage, zero `localStorage`, wiped on project switch or `401`/`403`).

---

## 3. Prioritized User Journeys

| ID | Journey | Core Technical Dependency | Priority |
|---|---|---|---|
| `UX-01` | Known scenario name across multiple Launches | Cross-launch leaf test-item query by name substring/exact | **Must Have** |
| `UX-02` | Unknown target Launch (`env` + date range + `FAILED` without picking Stream) | Launch-level attribute + start-time window + item status across project | **Must Have** |
| `UX-03` | Cross-product investigation (same scenario across 18 Launches with distinct Launch attributes) | Unmerged physical rows `(project, launchId, itemId)` + contextual Launch attributes returned per row | **Must Have** |
| `UX-04` | Batch / Cycle investigation (Launch-level correlation attribute e.g. `cycle_id` + `FAILED`) | Combined Launch-level attribute filter + Item-level status filter without persistent Saved Filter pollution | **Must Have** |
| `UX-05` | Diagnostic navigation into existing Project Dashboard / `EvidenceInspector` | Scope resolution (`stream:*` / `obs:*`), historical anchor, direct item evidence fetch (`PASSED`/`SKIPPED`/`FAILED`) | **Must Have** |
| `UX-06` | Return to previous search results (preserve query + page) | Stable page ordering + client snapshot (no backend session required) | **Must Have** |
| `UX-07` | Cancel search / close without mutating diagnostic context | Clean HTTP abort (`AbortController` → upstream cancellation where possible) + stale-response guard | **Must Have** |
| `UX-08` | Unconfigured project (Observed Mode, no Stream Config) | Works identically without `config/` stream definitions; graceful empty attribute metadata | **Must Have** |
| `UX-09` | Non-governed / excluded execution (`DEBUG`, `ad-hoc`, `INTERRUPTED`, unmatched, outside L1 window) | Explicit `navigation.kind` eligibility flag + `pathItemIds` for exact native RP `testItemUrl()` deep link | **Must Have** |
| `UX-10` | Large-scale search (hundreds–thousands of Launches, 43K–130K+ cases, 200-char names) | Bounded launch scope, server-side pagination, honest `coverage.complete` + latency within targets | **Must Have** |

---

## 4. Query Capabilities & Operator Requirements

| Req ID | Capability / Field | Proposed Operator(s) | Priority | Open Question for Agent B |
|---|---|---|---|---|
| **QRY-01** | **Scenario Name** (`item.name`) | Case-insensitive **contains** (`cnt`) *(primary)*; fallback: prefix or exact (`eq`) | **Must Have** | Does `/item/search` vs `/item?filterId=` use case-insensitive `cnt` (substring), `ILIKE %x%`, trigram index, or prefix-only? What is the minimum character length (e.g. ≥ 3 chars)? |
| **QRY-02** | **Test Case ID** (`item.testCaseId`) | Exact match (`eq`) *(primary)*; contains (`cnt`) *(secondary)* | **Must Have** | Is `filter.eq.testCaseId` / `filter.cnt.testCaseId` indexed and fast across launches? Does `testCaseHash` ever collide in RP search APIs? |
| **QRY-03** | **Statistical leaf enforcement** | `hasStats=true && hasChildren=false` (+ verify `statistics.executions.total === 1`) | **Must Have** | Can RP APIs filter out suites, features, nested steps, named hooks, and retry parents natively without leaking non-leaf rows or inflating `page.totalElements`? |
| **QRY-04** | **Blank text query** (filter-only browse, e.g. `UX-02` / `UX-04`) | Empty `query.value` when ≥1 Launch or Item filter (e.g. `status=FAILED` + `cycle_id` or `env` + time range) is supplied | **Must Have** | Does `/item/search` require a non-empty text term, whereas `/item?filterId=` allows blank text? |
| **QRY-05** | **Combined text + multi-filter query** | `Scenario Name` AND `Status` AND `Time Range` AND `Launch attr(s)` AND `Item attr(s)` | **Should Have** | Which exact filter combinations are rejected or silently ignored by RP `5.15.6` / `commons-dao:5.15.8`? (Needed to wire State `S13`!) |
| **QRY-06** | **Special characters / CJK / whitespace in queries** | Mixed CJK (`沪深港通`), slashes, colons, brackets, commas, quotes, `%`, `_` | **Must Have** | How does RP filter parser handle commas (list separator in `filter.in.*`), colons (attribute `k:v`), and SQL `LIKE` wildcards (`%`, `_`)? |
| **QRY-07** | **Full-text log / stack-trace search** | Search inside item error logs | **Out of Scope** | Explicitly excluded in discovery to avoid heavy log-table scans (confirm we do NOT promise log search in UI). |

---

## 5. Filter Requirements (Launch-Level vs Test Item-Level)

### 5.1 Primary Scope & Time Boundary Filters

| Req ID | Filter | Level | Proposed Values / Semantics | Priority | Open Question for Agent B |
|---|---|---|---|---|---|
| **FLT-01** | **Time range (`startTime`)** | Launch *(or Item)* | Presets: `24h`, `7d`, `14d` (default), `30d`, `90d` | **Must Have** | Is time range applied to `launch.startTime` (via Saved Filter / launch query) or `item.startTime`? Which is faster/indexed? |
| **FLT-02** | **Custom date range** (`from` .. `to`) | Launch | Explicit ISO date boundaries (`btw` / `gte` + `lte`) | **Optional** | Supported cheaply alongside presets, or better restricted to fixed presets? |
| **FLT-03** | **Bounded launch horizon** (`launchesLimit`) | Launch | Explicit safety ceiling when too many launches match | **Must Have** | What max `launchesLimit` is allowed by `service-api:5.15.6` and performs within P95 targets at Tier M (126) / L (540)? Can we tell **both** `checkedLaunches` AND `totalMatchingLaunches`? |
| **FLT-04** | **Execution Status** | Test Item | Multi-select: `FAILED`, `PASSED`, `SKIPPED`, `INTERRUPTED` (`IN`) *(fallback: single `EQ`)* | **Must Have** | Are `INTERRUPTED` leaves distinct from `FAILED` in API filter queries? Does `filter.in.status` work across all candidate API paths? |

### 5.2 Advanced Launch-Level Metadata Filters

| Req ID | Filter | Proposed Semantics | Priority | Open Question for Agent B |
|---|---|---|---|---|
| **LFLT-01** | **Launch Attributes (`key:value`)** *(e.g. discovered `env`, `run_type`, `cycle_id`, `instrument_type`)* | Exact `key:value` pair matching (`has.compositeAttribute` / `compositeAttribute`) — multiple attributes combined via `AND` | **Must Have** | Can `API Path B/C` match Launch attributes AND Item attributes **separately** without conflating `compositeAttribute` inheritance? What is the max attribute count / syntax? |
| **LFLT-02** | **Multi-value on same Launch attribute key** *(e.g. `env IN (sit, uat)`)* | `OR` within same key, `AND` across keys | **Optional** | Supported by RP `compositeAttribute` / Saved Filter syntax (`has` vs `any`), or single value per key only? |
| **LFLT-03** | **Launch Name** | Substring (`cnt`) or exact (`eq`) | **Should Have** | Supported natively in Saved Filter / launch-resolution step? |
| **LFLT-04** | **Launch Mode / Qualification Inclusion** | Default `DEFAULT` completed launches; optional checkbox to include `DEBUG` / `INTERRUPTED` / `IN_PROGRESS` | **Should Have** | Does cross-launch endpoint support `mode=DEBUG` (`isLatest=false`) or only `DEFAULT` mode? Can `IN_PROGRESS` launches be included/excluded cleanly? |
| **LFLT-05** | **Launch Number / ID direct filter** | Jump to specific launch ID | **Optional** | Low priority (already selectable in Dashboard Scope/Timeline), verify only if trivial. |

### 5.3 Advanced Test Item-Level Metadata Filters

| Req ID | Filter | Proposed Semantics | Priority | Open Question for Agent B |
|---|---|---|---|---|
| **IFLT-01** | **Test Item Attributes (`key:value`)** *(e.g. discovered `component`, `layer`, `priority`)* | Exact `key:value` matching strictly on item's own attributes (not inherited launch attrs!) | **Should Have** | Does RP item query (`has.compositeAttribute` / `filter.has.attributeKey`) match ONLY item attributes or also inherited launch attributes? |
| **IFLT-02** | **Defect Classification** | Category (`TO_INVESTIGATE`, `PRODUCT_BUG`, `AUTOMATION_BUG`, `SYSTEM_ISSUE`, `NO_DEFECT`) and/or custom subtype `locator` | **Should Have** | Does filtering by `TO_INVESTIGATE` accidentally include **SKIPPED** items with RP's auto-TI defect (`PD-DI-05`) unless `status=FAILED` is also passed? |
| **IFLT-03** | **Retry Signal (`hasRetries=true`)** | Filter items with ≥ 1 retry attempt | **Optional** | Is `filter.eq.hasRetries` supported natively on cross-launch item queries? (Do retries ever return as duplicate top-level rows?) |
| **IFLT-04** | **Dynamic Facet Counts on filter options** | Exact counts next to filter checkboxes | **Optional** *(explicitly omitted in v1 UI unless cheap!)* | Confirm whether `/item/statistics` reconciles accurately with list filters (Path E check) or if dynamic facet counts are too expensive / divergent and MUST be omitted. |

---

## 6. Metadata Auto-Discovery Requirements (Zero Hardcoding)

| Req ID | Discovery Need | Priority | Open Question for Agent B |
|---|---|---|---|
| **META-01** | **Discover Launch attribute keys & top values** for active project (`env`, `run_type`, `cycle_id`, etc.) without hardcoding clearing names | **Should Have** | Can BFF derive Launch attribute keys/values cheaply from already-loaded L1 `ProjectOverviewDto.launches` or RP's `/launch/attribute/keys` & `/launch/attribute/values` endpoints? |
| **META-02** | **Discover Test Item attribute keys & top values** (`component`, `layer`, `priority`, etc.) | **Should Have** | Can RP expose `/item/attribute/keys` / `/item/attribute/values` safely across bounded launches, or only from loaded analysis / generic `key:value` input? |
| **META-03** | **Project defect subtypes** (shortName, longName, typeRef, locator) | **Should Have** | Already available in `ProjectOverviewDto.defectSubtypes` — confirm locators match RP filter parameter syntax (`filter.in.issueType`). |
| **META-04** | **Unconfigured / sparse project behavior** | **Must Have** | Confirm empty attribute lists return `[]` rapidly with zero errors on projects like `nick_personal`. |

---

## 7. Expected Result Row Fields

| Req ID | Result Field | Priority | Notes / Open Question for Agent B |
|---|---|---|---|
| **RES-01** | `project`, `launchId`, `itemId` | **Must Have** | Minimum unique **physical execution identity** (never collapse duplicates!). |
| **RES-02** | `name` (and normalized `displayName` + `paramsLabel` if available) | **Must Have** | Keep full untruncated string (incl. 200+ char & CJK); apply existing display normalization if cheap. |
| **RES-03** | `testCaseId` (`string \| null`) | **Must Have** | Display logical ID (or honest `no testCaseId`). |
| **RES-04** | `status` (`PASSED \| FAILED \| SKIPPED \| INTERRUPTED \| …`) | **Must Have** | Exact leaf execution status. |
| **RES-05** | `launchName`, `launchNumber`, `launchMode`, `launchStatus` | **Must Have** | Can cross-launch item response hydrate parent Launch metadata in O(1) batched call (or from L1 cache) instead of N+1 calls? |
| **RES-06** | `startTime` (and `endTime` / `durationMs`) | **Must Have** | Execution timestamp + duration in ms (final attempt duration vs cumulative — specify clearly!). |
| **RES-07** | Contextual **Launch-level attributes** (all or top normalized pairs) | **Must Have** | Essential for `UX-03` (seeing which of 18 parallel launches failed, e.g. `instrument_type: IRS`, `env: sit`, `cycle_id: …`)! |
| **RES-08** | **Defect info** (`locator`, `shortName`, `longName`, `typeRef`) | **Should Have** | Show on `FAILED` items only; withhold auto-TI on `SKIPPED` items. |
| **RES-09** | **Navigation eligibility descriptor** (`kind`, `scopeId`, `qualified`, `exclusionReason`, `pathItemIds`) | **Must Have** | Needed so row action honestly renders `Inspect execution` vs `Open in RP ↗` (`UX-05` / `UX-09`) with exact RP deep-link ancestor path (`pathItemIds`!). |
| **RES-10** | **Test Item attributes** (own, non-inherited) | **Should Have** | Displayed inside inline **`Show details ▾`** expanded row. |
| **RES-11** | `attemptCount` / `hasRetries` | **Should Have** | Subtle `2 att.` badge under Duration (respects `viewPrefs.signals.retryBadge`). |
| **RES-12** | `suitePath` | **Optional** | Helpful context inside inline expanded detail row (`pathNames` from RP item payload?). |
| **RES-13** | `isDuplicateInLaunch` hint (when >1 matching row shares `(launchId, testCaseId)`) | **Optional** | Client can flag visible duplicates on current page; clarify whether full-launch cardinality is unavailable without full launch load. |
| **RES-14** | `errorExcerpt` snippet per result row | **Optional** | **Only** if already present in item payload (e.g. `description`/defect comment) — **DO NOT** perform N+1 log fetches per row! |

---

## 8. Pagination, Sorting, Completeness & Saved Filter Expectations

| Req ID | Requirement | Priority | Open Question for Agent B |
|---|---|---|---|
| **PAG-01** | Server-side pagination (`page`, `size`: `25`, `50` default, `100`) | **Must Have** | What max `page.size` does `PagingHandlerMethodArgumentResolver` enforce in `service-api:5.15.6`? Is deep pagination (e.g. page 20+) safe or capped? |
| **PAG-02** | Deterministic sort + tie-breaker (`startTime DESC, id DESC`) | **Must Have** | Verify zero duplicate or skipped rows across pages on a fixed dataset (`BENCH-12`). Document drift behavior during concurrent ingestion (`BENCH-17`). |
| **PAG-03** | User-selectable secondary sort (`oldest`, `duration`, `name`) | **Optional** | Which sort fields are actually indexed & allowed without full-table sorts? We will hide any unsupported sort. |
| **PAG-04** | Exact `totalElements` / `totalPages` **OR** explicit `null` + `hasMore` | **Must Have** | When exact count is available vs unavailable/inaccurate (e.g. Path A vs Path B vs Path D), return explicit `null` so UI switches honestly to State `S12`! |
| **PAG-05** | Explicit `coverage` metadata (`complete`, `launchesChecked`, `totalMatchingLaunches`, `truncatedReason`, `windowApplied`) | **Must Have** | Needed directly for State `S11` Decision Integrity disclosure banner! |
| **SF-01** | **Zero user-facing Saved Filter management / pollution** | **Must Have** | If Path B/C needs a ReportPortal Saved Filter, can Strategy B/C avoid polluting the project's Shared Filters list and work for **`MEMBER` role** (`risk`, `trading`, `qi-ui-stress-validation`) as well as `PROJECT_MANAGER` (`clearing`)? **Flag immediately if `MEMBER` gets `403`!** |

---

## 9. Latency, Cancellation & Error Expectations

| Req ID | Interaction Expectation | Priority | Reference / Notes |
|---|---|---|---|
| **LAT-01** | First page — Tier M (~10K cases): `P95 ≤ 2s` | **Must Have** | Aligns with Task §20 preliminary target. UI triggers **slow-query cue (`S06`) at `2.0s`**. |
| **LAT-02** | First page — Tier L (~43K cases): `P95 ≤ 3s` | **Should Have** | If measured `P95` exceeds `3s`, tell Agent A so we adjust slow-query threshold & default launch window! |
| **LAT-03** | Subsequent page flip: `P95 ≤ 2s` | **Should Have** | — |
| **LAT-04** | Complex combined Launch + Item bounded query: `P95 ≤ 8s` | **Should Have** | Recommend exact BFF timeout ceiling (e.g. `12s` or `15s`) for State `S08`. |
| **LAT-05** | Client-side request cancellation (`AbortController`) + BFF upstream abort | **Must Have** | Must guarantee clean abort on **`Cancel`** click, **`Esc`** close, re-submit, and project switch (`S07`). |
| **ERR-01** | Structured error codes distinguishing `401` (expired), `403` (project vs role/filter capability), `400/422` (unsupported filter combo + conflicting fields), `404` (deleted target), `504` (timeout), `502/503/500` (upstream error) | **Must Have** | Maps 1:1 to States `S08`, `S09`, `S10a`, `S10b`, `S13`, `S14` without exposing tokens or stack traces! |

---

## 10. Diagnostic Navigation Integration Requirements (`UX-05` & `UX-09`)

| Req ID | Navigation Case | Priority | Open Question for Agent B |
|---|---|---|---|
| **NAV-01** | Qualified launch **inside** loaded L1 `overview.launches` (same or different `scopeId`) | **Must Have** | Existing `ProjectApp` supports setting `scopeId`, `anchorLaunchId`, `mode`, and `inspectorTarget({ kind: 'case', launchId, itemId })`. Verify whether switching `scopeId` + setting `anchorLaunchId` atomically avoids the existing `onScopeChange` reset (`ProjectApp.tsx:1002` clears `anchorLaunchId`)! |
| **NAV-02** | Qualified `PASSED` or `SKIPPED` item navigation | **Must Have** | Confirm `GET /items/:id/evidence` returns clean evidence for `PASSED` and `SKIPPED` leaves (we visually verified a `PASSED` item on `clearing` `#4235` works!). Confirm safe landing mode without failure mislabeling. |
| **NAV-03** | Qualified launch **older than** loaded L1 Overview scan cap (`scanIncomplete`) | **Should Have** | Can `EvidenceInspector` load `GET /items/:id/evidence?launchId=X` directly for an older launch NOT inside `overview.launches`, or must such rows fall back to `Open in RP ↗`? |
| **NAV-04** | Excluded launch (`DEBUG`, `ad-hoc`, `INTERRUPTED`, `obs:unmatched`) | **Must Have** | Same question: can `EvidenceInspector` inspect read-only without mutating governed anchor/KPIs, OR must `navigation.kind === 'native-rp'` be enforced? |
| **NAV-05** | Exact native RP deep link (`testItemUrl()`) | **Must Have** | Does the cross-launch search item response include `path` (ancestor `pathItemIds`) required to construct `#{project}/launches/all/{launchId}/{...pathItemIds}/{itemId}/log`? |
| **NAV-06** | Existing RP iframe keyboard conflict check | **Should Have** | Confirm `service-ui:5.15.6` does not capture `Shift+Enter` (inside input) or `Alt+Shift+F`. |

---

## 11. Explicit Out-of-Scope List (Shared Guardrail)

These are **intentionally excluded** and must NOT be built into the query contract:
- Fifth permanent Workspace route (`#/project/:p/search`) or permanent nav tab.
- Cross-launch pass-rate aggregation, cycle KPIs, or trend charts.
- Logical Launches / virtual merged Streams / cross-launch Compare Matrix.
- Persistent saved-search CRUD endpoints.
- New infrastructure (OpenSearch, Elasticsearch, Logstash, Redis indexing clusters, direct PostgreSQL credentials in BFF).
- Cross-project global search spanning multiple projects simultaneously (strictly **single active project** per request).

---

## 12. Top 6 Open Questions for Agent B to Answer First in Handoff 2

1. **Best API path (`A` `/item/search` vs `B` `/item?filterId=` vs `C` `/item/v2` vs `D` bounded per-launch):** Which path(s) actually satisfy `UX-01` + `UX-02` + `UX-03` + `UX-04` together, and does a hybrid path create any visible mode split in the UI?
2. **Saved Filter feasibility & `MEMBER` role permissions:** If Path B/C is needed, can a `MEMBER` user (like `nick` on `risk`, `trading`, `qi-ui-stress-validation`) search without getting `403`, and without polluting the project's Shared Filters list?
3. **Launch-level vs Item-level attribute separation:** Can the API reliably filter `Launch.attributes` separately from `TestItem.attributes` (avoiding composite-attribute confusion), and hydrate parent Launch attributes onto each result row without N+1 latency?
4. **Statistical leaf purity & `totalElements` accuracy:** Does the API return **exact** `totalElements` over pure statistical leaves (excluding suites, steps, hooks, and retry duplicates), or must we render State `S12` (unknown total) / bounded `S11`?
5. **Measured `P95` latency & safe default scope ceiling:** At Tier M (126 launches / 10K cases) and Tier L (540 launches / 43K cases), what `launchesLimit` + time window keeps `P95 ≤ 2–3s`, and which operators (`cnt` vs `eq`) cause slow sequential scans?
6. **Navigation `pathItemIds` & out-of-window launches:** Are `pathItemIds` included for native RP deep links (`UX-09`), and can `EvidenceInspector` open `GET /items/:id/evidence` for excluded/older launches without mutating governed scope?
