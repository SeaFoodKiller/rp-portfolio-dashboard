# Product Value & Comparative Evaluation (Section 27)

> **Role:** Lead Agent — Orchestrator  
> **Task Reference:** Section 27 (*Comparative Evaluation Against Existing Capabilities*)  
> **Evidence Sources:** [UX_RESEARCH.md](../design/UX_RESEARCH.md), [AGENT_A_REVIEW_OF_ENGINEERING.md](AGENT_A_REVIEW_OF_ENGINEERING.md), [API_FEASIBILITY_REPORT.md](../engineering/API_FEASIBILITY_REPORT.md), [PERFORMANCE_BENCHMARK.md](../engineering/PERFORMANCE_BENCHMARK.md)  
> **Date:** 2026-12-05

---

## 1. Purpose

Evaluate whether **Find Test Executions** (under verified **Strategy A+** + **`K ≤ 18` Path D** fallback) delivers **material, differentiated user value** over the four existing alternatives — recognizing explicitly that *"we must not recommend implementation solely because the Community API supports it"*.

Evaluated alternatives:
1. **Native ReportPortal Launch Filters** (`/ui/#<project>/launches/<filterId>` → open launches / saved filter views)
2. **Native ReportPortal Test Case Search** (`GET /api/v1/{project}/item/search` — verified empirically against `service-api@5.15.6`)
3. **Existing Project Quality Intelligence Dashboard (`v0.5.7`)** (`Overview` / `Failures` / `Compare` / `Stability & Timing` + `#pj-global-search`)
4. **Manual Launch-by-Launch Investigation** (opening each launch inside a cycle or product family one by one)

---

## 2. Why Native ReportPortal Test Case Search (`GET /item/search`) Does NOT Solve the Gap

A core hypothesis of Section 3 was to check whether ReportPortal's built-in Test Case Search already covers the primary workflows. **Empirical verification on `service-api@5.15.6` (`5a23b218…`) and `commons-dao@5.15.8` (`8f8d4a79…`) proves it does NOT:**

| Limitation | Source / Live Proof | Impact on Primary Journeys |
|---|---|---|
| **Prefix-only name matching (`≥ 3` chars)** | `filter.swt.name` (`TestCaseSearchHandler.java`) | Fails whenever users remember a middle business phrase (e.g. `"netting cutoff"` or `"collateral haircut"` in 200-char Cucumber titles) |
| **Silently drops `name` when attribute is passed** | `TestCaseSearchHandler.java:43-47`; live test `layer:batch` + `ZZZZ_IMPOSSIBLE_999` returned 5 rows! | Fails combined text + attribute queries with **misleading false positives** |
| **Single item attribute only; ZERO launch attributes** | `TestCaseSearchHandler.java` | **Cannot execute `UX-02` (`env` + date), `UX-03` (instrument attributes), or `UX-04` (`cycle_id`) at all** |
| **No `testCaseId` or time-range filter** | `TestCaseSearchHandler.java` | Cannot search by logical test ID or restrict to a recent window |
| **Hard page size = `10`, max offset = `300` (`400` beyond)** | `CUT_DEFAULT_PAGE_SIZE = 10` | Truncates broad investigations at 300 rows without showing total count (`Slice`, no `totalElements`) |
| **Hardcodes `ti.type = 'STEP'`** | `TestItemRepository.java:85` | Misses valid statistical `type = 'TEST'` leaves |
| **Includes `DEBUG` & `IN_PROGRESS` launches without separation** | Live Tier S: returned `10/10` rows from `DEBUG` launch `D000` (`#4302`) | Pollutes formal failure discovery with diagnostic runs |
| **`startTime,DESC` returns HTTP `500`** | Requires snake_case `start_time,DESC` | Fragile sorting contract |

**Conclusion:** Native Test Case Search is useful only for quick prefix autocomplete on short single-attribute names — it cannot support cross-launch diagnostic triage (`UX-01..UX-04`).

---

## 3. Side-by-Side Comparison Across Representative Journeys

Counts reflect **step-by-step workflow audits** (`design/UX_RESEARCH.md` & `AGENT_A_REVIEW_OF_ENGINEERING.md`) paired with **measured Tier L (`540` launches / `43,200` statistical cases) warm P95 API latencies** for Find Test Executions (`BENCH-03/04/06/07/08`). *Native RP UI click counts/durations are workflow-model estimates except where directly timed on API endpoints (clearly marked).*

### 3.1 `UX-01` — Known Scenario Name Across Launches *(e.g. find `"margin"` in `Last 14 days`)*

| Tool | User Interactions | Page Transitions | Context Switches | Cross-Launch Failures Visible Together? | API / Measured Latency (Tier L P95) | Cognitive Load |
|---|---:|---:|---:|---|---|---|
| **Manual Launch-by-Launch** | 25–60+ *(open each launch + search)* | 18–36 | High (lose mental state) | No | N/A (manual loop) | Very High |
| **Existing Project Dashboard (`v0.5.7`)** | 12–40+ *(switch Scope + Anchor repeatedly)* | 10–20 | High (mutates active context!) | No (single Anchor Launch only) | `~100–640 ms` / launch | High |
| **Native RP Test Case Search** | 3–4 | 1–2 | Medium (leaves Dashboard) | Partial *(prefix-only! fails substring, mixes `DEBUG`)* | `33.7 ms` *(incomplete result)* | Medium–High |
| **Native RP Launch Filters** | 8–12 *(build/save temp filter + open Launches/widget)* | 3–4 | High (pollutes shared project filters!) | Only by drilling into filter items | `185.3 ms` CRUD + `283 ms` query | High |
| **Find Test Executions (Proposed)** | **3** *(`/` → type → `Shift+Enter`)* | **0** *(modal overlay)* | **0** *(prior view intact!)* | **Yes** *(unmerged rows + launch attrs)* | **`366.0 ms` EN / `222.8 ms` CJK** | **Low** |

### 3.2 `UX-02` — Unknown Target Launch *(`env:sit` + `Last 14 days` + `FAILED`, no Stream known)*

| Tool | User Interactions | Page Transitions | Context Switches | Cross-Launch Failures Visible Together? | API / Measured Latency (Tier L P95) |
|---|---:|---:|---:|---|---|
| **Manual Launch-by-Launch** | 30–80+ | 20–50 | Very High | No | N/A |
| **Existing Project Dashboard (`v0.5.7`)** | 15–30 *(check every stream's Failures tab)* | 8–15 | High | No (scoped to 1 stream at a time) | Multiple `/analysis` calls |
| **Native RP Test Case Search** | **Blocked** *(no `env` or date filter)* | — | — | **No** | Unsupported |
| **Native RP Launch Filters** | 9–14 *(create/save filter with `env:sit` + dates → click into each launch or filter item view)* | 3–5 | High *(adds shared filter!)* | Yes, inside filter view *(lacks Dashboard context)* | `~199 ms` query + filter setup |
| **Find Test Executions (Proposed)** | **5** *(open → `FAILED` → `Filters` → `env:sit` → `Search`)* | **0** | **0** | **Yes** *(exact `Launch · env:sit`, bounded `≤ 200`)* | **`239.7 ms`** (`BENCH-06` A+) |

### 3.3 `UX-03` — Cross-Product Investigation *(same `testCaseId` across 18 Instrument Types)*

| Tool | User Interactions | Page Transitions | Context Switches | Preserves Launch Attributes Side-by-Side? | API / Measured Latency (Tier L P95) |
|---|---:|---:|---:|---|---|
| **Manual Launch-by-Launch** | **~54–72** *(18 launches × 3–4 clicks)* | **18–36** | Extreme | No *(user tracks in spreadsheet/notes)* | N/A |
| **Existing Project Dashboard (`v0.5.7`)** | **~36–54** *(18 stream switches)* | **18** | Very High | No | 18 × `/analysis` |
| **Native RP Test Case Search** | **Blocked** *(no `testCaseId`, no launch attrs, max 10/page)* | — | — | No | Unsupported |
| **Native RP Launch Filters** | 10–15 *(create filter + open items + hover/open each launch for instrument attr)* | 3–6 | High | Partial *(must correlate launch IDs manually)* | `~104–283 ms` |
| **Find Test Executions (Proposed)** | **4** *(open → `Test Case ID` → paste → `Search`)* | **0** | **0** | **Yes** *(all 18 `instrument_type` badges in one table!)* | **`348.4 ms` (`64.2 ms` P50, `BENCH-04`)** |

### 3.4 `UX-04` — Daily Cycle Investigation *(`cycle_id:20261204-001` + `FAILED`)*

| Tool | User Interactions | Page Transitions | Context Switches | Leaves Temporary Filters Behind? | API / Measured Latency (Tier L P95) |
|---|---:|---:|---:|---|---|
| **Manual / Dashboard v0.5.7** | 40–90 *(20–30 launches in cycle)* | 20–30 | Very High | No | N/A |
| **Native RP Test Case Search** | **Blocked** *(no `cycle_id`)* | — | — | — | Unsupported |
| **Native RP Launch Filters** | 9–13 *(create/save filter with `cycle_id`)* | 3–4 | High | **Yes** *(project-wide visible, any member can alter/delete; colon truncation bug!)* | `~185 ms` CRUD + `~104 ms` |
| **Find Test Executions (Proposed)** | **5** *(open → `FAILED` → `cycle_id` → `Search`)* | **0** | **0** | **No** *(1 permanent anchor filter, or `0` filters via `K ≤ 18` Path D!)* | **`103.9 ms` (`BENCH-08` A+) / `195.8–482.7 ms` (Path D)** |

### 3.5 Known-Launch Workflow *(Control Comparison — Already Diagnosing `#4281`)*

- **Existing Project Dashboard (`#pj-global-search`):** **1** interaction (`/` + type, **`< 10 ms` synchronous local filter**, zero HTTP traffic).
- **Verdict:** Find Test Executions does **not** compete with or degrade known-launch workflows because `#pj-global-search` remains instant and unchanged (per Task Amendment).

---

## 4. Information Duplication & Value Summary

| Dimension | Assessment |
|---|---|
| **Workflow Effort Reduction** | **~70–90% fewer clicks & page transitions** on cross-launch journeys (`UX-01..UX-04`), dropping 18–36 page hops to **0 page transitions** until the tester picks the exact instance to inspect (`UX-05`) and preserving query/page on return (`UX-06`). |
| **Context-Switch Elimination** | Keeps testers inside the Quality Intelligence Suite (and hands off directly into `EvidenceInspector` / `Failures` with `anchorRun` set atomically) instead of leaving to ReportPortal's Saved Filter editor and manually copying IDs back. |
| **Saved Filter Hygiene Gain** | Eliminates the daily creation of disposable project-wide Saved Filters (and avoids RP `5.15.6`'s silent colon-truncation bug in `UpdateUserFilterHandlerImpl.java:239-277`). |
| **Duplication Risk** | **Low** — explicitly omits pass-rate rollups, cycle charts, failure lifecycles, compare matrices, and bulk defect editing. Hands diagnosis straight back to `Overview` / `Failures` / `Compare` / `Stability & Timing` and management straight back to Native ReportPortal. |
| **Where Native RP Remains Better** | Bulk test-item editing/deletion, saved shared team views, permanent custom dashboards/widgets, searching across **> 200** launches simultaneously without narrowing, multi-launch `DEBUG` / `IN_PROGRESS` investigation (`> 1` launch), and full-text log search. |

### Target Hypothesis Result

> **CONFIRMED (with Tier L & concurrency bounds):** Find Test Executions materially reduces the effort required to locate individual test execution instances across multiple Launches compared with every existing tool, while preserving known-Launch instant filtering and avoiding diagnostic duplication.
