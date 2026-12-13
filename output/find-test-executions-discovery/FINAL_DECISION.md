# Final Product & Technical Decision — Find Test Executions

> **Decision:** **`CONDITIONAL GO`** *(Verified through Tier L: `540` launches / `43,200` statistical cases; Tiers `XL` & `Stress` `UNEXECUTED`)*  
> **Deciding Authority:** Lead Agent — Orchestrator *(unanimous convergence with Agent A — Senior Product Designer & Agent B — Senior Backend Engineer)*  
> **Baseline:** `NickYin0125/rp-portfolio-dashboard` · branch `v1.1-product-craft` · commit `bfdc56bf98742b8db0dc898397c8cdbb9f0c4c69` (`v0.5.7`, `rp-portfolio:0.5.7`)  
> **Target ReportPortal:** `26.0.7` (`service-api@5.15.6` `5a23b218…` · `commons-dao@5.15.8` `8f8d4a79…` · `service-ui@5.15.6` · `postgres:18.6`)  
> **Date:** 2026-12-05 · **Status:** Discovery Complete — **No production code modified**

---

## 1. Executive Summary

We recommend **`CONDITIONAL GO`** to implement **Find Test Executions** as a **bounded, read-only, single-entry-point discovery utility** for Project Quality Intelligence — **NOT** as a fifth workspace, **NOT** using ReportPortal's broken native `/item/search` or leaked `/item/statistics` endpoints, and **NOT** using per-query temporary Saved Filters.

Why **`CONDITIONAL GO`** instead of `GO` or `NO-GO`:
- **Why not `NO-GO`:** A genuine, high-friction workflow gap exists when locating executions across `18–30+` independent launches per cycle/batch. Native ReportPortal Test Case Search (`GET /item/search`) **cannot** solve it (prefix-only, silently ignores `name` with attributes, zero launch attributes, `size=10`, leaks `DEBUG`). Our verified **Strategy A+** (`1` permanent broad anchor Saved Filter + `GET /launch` + `GET /item?filterId={anchorId}&filter.in.launchId={ids}`) + **`K ≤ 18` Path D fallback** stays **100% GET-only**, reconciles **`43,200 / 43,200`** physical execution identities (`0` duplicates, `0` leaks, `0%` errors), and delivers **`104–404 ms` P95** latency on typical Tier L queries (`2,710.7 ms` P95 on complex `BENCH-07`).
- **Why not unconditional `GO`:** Implementation requires strict scope restrictions and **6 pre-GA conditions** (below):
  1. Single-CPU PostgreSQL ingestion contention requires **`MAX_CONCURRENT_SEARCHES = 1`** (`6.40%` throughput drop at `c=1` vs **`27.15%` FAIL** at `c=2` and **`92.36%` FAIL** at `c=5`).
  2. Multi-launch querying requires **1** one-time pre-provisioned anchor Saved Filter per project (`qi-all-default-launches`, `number gte 1`) for `> 18` launches (auto-degrading to `K ≤ 18` Path D when absent or for `OPERATOR` role).
  3. **Tiers `XL` (`129,600` cases) & `Stress` (`300,000` cases)** and dense `500–2,000`-case multi-launch `BENCH-07` (`HAVING`) queries are **unexecuted**.
  4. Multiple upstream `service-api@5.15.6` quirks mandate explicit MVP exclusions (no `duration`/`endTime`/`issueType` sorting, no `testCaseId` substring search, no multi-launch `DEBUG`/`IN_PROGRESS`, max `1` multi-value `OR` Launch attribute key, no dynamic facet counts).

---

## 2. Product Value Assessment

Full breakdown in [joint-review/PRODUCT_VALUE_EVALUATION.md](joint-review/PRODUCT_VALUE_EVALUATION.md):
- Cuts cross-launch execution discovery (`UX-01..UX-04`) from **12–90 clicks / 10–36 page transitions** down to **3–5 clicks / 0 page transitions** while keeping the tester's underlying workspace context untouched (`UX-07`) and restoring query + page on return (`UX-06`).
- Eliminates disposable project-wide Saved Filter spam and avoids ReportPortal's **silent colon-truncation bug** (`UpdateUserFilterHandlerImpl.java:239-277`).
- Preserves known-Launch instant filtering (`/` + `#pj-global-search`, `< 10 ms` synchronous) with zero regression.

---

## 3. Recommended Interaction Pattern

Full unified specification in [joint-review/FINAL_DESIGN.md](joint-review/FINAL_DESIGN.md) and interactive mock prototype in [design/prototype/index.html](design/prototype/index.html) *(pre-constraint v1 baseline: [index_v1_initial.html](design/prototype/index_v1_initial.html))*:
- **Entry Point (Task Amendment):** **Option 2 — Progressive `"Search across launches"` action from existing `#pj-global-search`** (single visible search input, `/` preserved for local instant filtering, `23px` trailing split icon + non-blocking focus popover + `Shift+Enter` inside input + optional `Alt+Shift+F` + zero-local-match recovery link). Rejected Option 1 (inline dropdown crushes `164px` input at `1024px`) and Option 3 (permanent button exhausts `126px` toolbar slack and creates duplicate-search ambiguity).
- **Presentation Pattern (Section 7):** **Option A — Native `<dialog>` Wide Modal (`51.1 / 57.0`)** over Command Palette (`40.2`) and Right Drawer (`39.2`, which collides with existing `530×900px` `EvidenceInspector` right drawer).
- **Submission Model:** Explicit submission only (`Search` click / `Enter` / sort / page) — **no search-as-you-type**.
- **3-Tier Row Navigation:** `project-dashboard` (`Inspect execution` — atomic scope + anchor switch, `failScope='all'` for `PASSED`/`SKIPPED`) · `inspector-or-native` (`Open evidence` read-only overlay for `> 400th` / `INTERRUPTED` / `adhoc` / `obs:unmatched` — zero anchor mutation) · `native-rp` (`Open in RP ↗` with `pathNames.itemPaths[]` and `userdebug/all` for `DEBUG`).

---

## 4. Verified Technical Capabilities

Full upstream Java citations in [engineering/API_FEASIBILITY_REPORT.md](engineering/API_FEASIBILITY_REPORT.md) and [engineering/API_CAPABILITY_MATRIX.md](engineering/API_CAPABILITY_MATRIX.md):

| API Path | Upstream / Live Status | Verdict |
|---|---|---|
| **Path A:** `GET /item/search` | Prefix-only `≥ 3` chars; silently drops `name` when `compositeAttribute` is present (`TestCaseSearchHandler.java:43-47`); no launch attrs / `testCaseId` / date range; `size` clamped to `10`; offset `> 300` HTTP `400`; `ti.type='STEP'`; includes `DEBUG` & `IN_PROGRESS`; `startTime,DESC` HTTP `500` | **Rejected** |
| **Path B/C + Strategy A+:** `1` anchor `filterId` + `GET /launch` + `GET /item?filterId={id}&launchesLimit=2000&filter.in.launchId={≤200}` | 100% read-only `GET`; zero per-query Saved Filter mutations; supports Launch vs Item attr separation, colons in values, `cnt.name` (incl. CJK, `%`/`_` escaped), `eq.testCaseId` (with exact post-filter), `in.status`, `in.issueType`, `hasRetries`, `pathNames.itemPaths[]`, embedded `retries[]`, exact leaf predicate via `statistics$executions$total=1` | **Selected Primary** |
| **Path D (Strategy C):** Bounded per-launch `GET /item?filter.eq.launchId={id}` | Zero Saved Filters required; works for `OPERATOR` role, unconfigured projects (`UX-08`), single `DEBUG`/`IN_PROGRESS` `directLaunchId` (`27.7 ms` P95), and `K ≤ 18` newest launches (`195.8 ms` `c=2` / `482.7 ms` `c=1` seq at Tier L) | **Selected Fallback (`K ≤ 18`)** |
| **Path E:** `GET /item/statistics?providerType=filter` | `FilterDataProviderImpl.java:62-72` **discards `filterId`, `launchesLimit`, and `projectId`**, leaking **global cross-project DB totals** (`27,611` on empty project → `70,821` at Tier L vs `80` real!) | **PERMANENTLY BANNED** |
| **Strategy B:** Per-query temp Saved Filter CRUD | `185.3 ms` P95 at L (`1,218.9 ms` spike at S), **but** project-wide visible, any-member editable/deletable, activity-log pollution, orphan risk, colon truncation bug (`UpdateUserFilterHandlerImpl.java:239-277`), violates read-only Option B | **Rejected** |

---

## 5. Benchmark Results & Acceptance Targets

Hardware: Apple M1 Pro (8 CPU / 16 GiB RAM), Docker `kind-rp2607` (`reportportal-api`: `1 CPU / 2 GiB`, `postgres:18.6`: `1 CPU / 1 GiB`). Dataset: isolated `qi-fte-poc` (`projectId: 8`, `0` leftover Saved Filters, `0` pod restarts, `17 GiB` free disk). Full data in [engineering/PERFORMANCE_BENCHMARK.md](engineering/PERFORMANCE_BENCHMARK.md) & [engineering/evidence/benchmark-results.json](engineering/evidence/benchmark-results.json).

| Tier | Launches (`DEFAULT`) | Statistical Cases | Total `test_item` Rows | Status | Identity Accuracy |
|---|---:|---:|---:|---|---|
| **S** | 18 *(+1 DEBUG)* | 1,440 | 2,142 | **EXECUTED** | `1,440 / 1,440` (`100.00%`, `0` dups) |
| **M** | 126 *(+1 DEBUG)* | 10,080 | 12,132 | **EXECUTED** | `10,080 / 10,080` (`100.00%`, `0` dups) |
| **L** | 540 *(+1 DEBUG)* | 43,200 | 48,302 *(+948 logs)* | **EXECUTED** | `43,200 / 43,200` (`100.00%`, `0` dups, 145 pages) |
| **XL** | 1,620 | 129,600 | — | **`UNEXECUTED`** | *Not claimed* |
| **Stress** | 3,000 | 300,000 | — | **`UNEXECUTED`** | *Not claimed* |

| Target (Section 20) | Proposed Limit | Tier M Measured (`warmN=10`) | Tier L Measured (`warmN=10`) | Status |
|---|---:|---:|---:|---|
| First page — 10K cases | P95 ≤ 2,000 ms | `113.7–215.2 ms` (`BENCH-01/03/06`) | — | **PASS** |
| First page — 43K cases | P95 ≤ 3,000 ms | — | `239.7–404.1 ms` *(up to `c=5`: `1,032 ms`)* | **PASS** *(at `c ≤ 5`)* |
| First page — 130K cases | P95 ≤ 5,000 ms | — | *`UNEXECUTED` (Tier XL)* | **UNEXECUTED** |
| Subsequent page (`BENCH-09` p2) | P95 ≤ 2,000 ms | `82.7 ms` | `228.7 ms` *(deep `p432`: `143.5 ms`)* | **PASS** |
| Complex bounded query (`BENCH-07`) | P95 ≤ 8,000 ms | `845.9 ms` *(A+)* | **`2,710.7 ms`** *(A+; **`4.6×` super-linear M→L!**)* | **PASS (with caution)** |
| Execution identity accuracy | 100% | `100.00%` | `100.00%` | **PASS** |
| Cross-project data leakage | Zero | `0` *(Path B/C)* | `0` *(Path B/C; Path E BANNED)* | **PASS** |
| Stable pagination duplicates | Zero | `0` | `0` | **PASS** |
| Reporting throughput degradation (`P5`) | ≤ 10% | — | `c=1` paced: **`6.40%`** · `c=2`: `27.15%` · `c=5`: `92.36%` | **CONDITIONAL (`c=1` only)** |

---

## 6. Known Limitations, Security Findings & Integration Risks

Full registers in [engineering/SECURITY_REVIEW.md](engineering/SECURITY_REVIEW.md), [engineering/INTEGRATION_FEASIBILITY.md](engineering/INTEGRATION_FEASIBILITY.md), and [engineering/TECHNICAL_RISK_REGISTER.md](engineering/TECHNICAL_RISK_REGISTER.md):

- **Critical Security Finding (`R-01`):** Upstream `Path E` leaks global cross-project counts (`FilterDataProviderImpl.java:62-72`) → banned.
- **Role / Auth Note (`R-07`):** Because sandbox user `nick` was promoted to `ADMINISTRATOR` to create `qi-fte-poc`, live non-admin RBAC (`MEMBER` / `CUSTOMER` / `OPERATOR` / `PROJECT_MANAGER`) could only be verified in upstream Java source (`GetTestItemHandlerImpl.java:214-220`: **`OPERATOR` receives HTTP `403`** on `filterId`; `LaunchAccessValidatorImpl.java:61-64`: **`OPERATOR` receives `403`** on `DEBUG` launches). BFF `ADMIN_SEE_ALL_PROJECTS=false` was **live-verified fail-closed (`HTTP 403`)** on unassigned projects; cross-project `filterId` reuse returned **`404` (`40421`)**; unauthenticated returned **`401`**. Live non-admin verification is a mandatory **pre-GA gate**.
- **Saved Filter Tampering (`R-06`):** All RP `5.15.6` Saved Filters are project-wide visible and editable by any assigned member. BFF validates `qi-all-default-launches` condition (`number gte 1`) before use and fails closed with **`409 anchor_filter_modified`** (plus opt-in `fallback=path_d` at `K ≤ 18`).
- **Query/Data Quirks:** 32-bit `testCaseId` hash collisions (**case-sensitive**); item `compositeAttribute` inherits launch attributes (`2,403` leaked rows at L → BFF post-verify); `ti001` catches `SKIPPED` auto-TI; repeated `filter.any.compositeAttribute` silently drops via `getValue()[0]`; Tomcat `8 KB` URL cap (`1,600` IDs → `400`, capped at `200` IDs / `≤ 4,096 B`); `launchesLimit` silently drops older launches (`anchorHorizonLimit = 2,000`); no SQL `LIMIT` on autocomplete endpoints (cached `60 s` & truncated in BFF); `TestItemResource` omits `hasRetries` boolean (derive from `retries.length`).
- **Navigation Risks (`R-17`):** Existing `ProjectApp.tsx:1002` resets `anchorLaunchId` on scope switch, and `L567-573` silently falls back to `currentRun` on non-qualified / `> 400th` launches. Mitigated by atomic `handleNavigateToExecution()` + 3-tier `navigation.kind`.
- **Bonus Pre-Existing BFF Bug (`R-20`, outside FTE scope):** `bff/src/rpClient.ts:327` calls `/launch/mode?filter.eq.mode=DEBUG` which returns HTTP `400` (`40011`) on RP `5.15.6`. Logged separately (untouched).
- **Local SDK Discrepancy:** Prompt noted ReportPortal Cucumber SDK `2.0.4`; local sandbox directory `/Users/nick/Documents/crr-2.0.2` is `2.0.2` (`2.0.4` not installed locally).

---

## 7. Existing Functionality Overlap

- **`#pj-global-search` (`v0.5.7`):** Filters **already-loaded single-launch / comparison rows** in memory (`shared.q`). Zero overlap with cross-launch search; unified cleanly under **Option 2**.
- **`Failures` / `Compare` / `Stability & Timing`:** Perform **deep diagnosis** on an identified physical launch/cohort. Find Test Executions hands off straight to them without duplicating lifecycle, delta, matrix, or trend computation.
- **Native ReportPortal:** Retains ownership of bulk item mutations, shared team Saved Filters, custom widgets/dashboards, `> 200`-launch unfiltered scans, multi-launch `DEBUG`/`IN_PROGRESS` views, and log search.

---

## 8. Product Integrity Review (Section 28 — 10 Mandatory Questions)

| # | Question | Answer | Evidence |
|---|---|---|---|
| 1 | Solves a demonstrated workflow gap? | **YES** | 18–30 launches/cycle; manual browsing takes 18–36 page transitions (`PRODUCT_VALUE_EVALUATION.md`) |
| 2 | Sufficiently differentiated from Native ReportPortal? | **YES** | Native `/item/search` fails substring, combined name+attr, launch attrs, `testCaseId`, date range, and leaks `DEBUG`; Launch Filters require temp filter creation & leave Dashboard context |
| 3 | Preserves existing Project Dashboard identity? | **YES** | No logical launches, no cycle dashboards, no new baseline/stability/identity rules |
| 4 | Remains subordinate to diagnostic Workspaces? | **YES** | Zero permanent nav tab; temporary `<dialog>` overlay closing back to exact prior context |
| 5 | Works without clearing-specific hardcoding? | **YES** | Dynamic per-project attribute discovery; validated on generic OAuth/Webhook `nick_personal` mock |
| 6 | Avoids unnecessary configuration? | **YES (Conditional)** | Zero Stream Config required; **1** optional one-time anchor Saved Filter lifts cap `18 → 200` |
| 7 | Operates within existing deployment infrastructure? | **YES** | Same Node 22 BFF + React SPA pod (`GET`/`HEAD` only); zero OpenSearch/Redis/DB credentials |
| 8 | Data correctness & security guarantees sufficient? | **YES (Conditional)** | `43,200/43,200` exact identity; `Path E` banned; `ADMIN_SEE_ALL_PROJECTS=false` `403` verified; live non-admin RBAC test gated pre-GA |
| 9 | Maintenance cost proportionate to value? | **YES** | 2 read-only BFF routes + 1 modal component + small atomic nav helper; zero persistent filter lifecycle code |
| 10 | Still lightweight after incorporating technical constraints? | **YES** | Clean Wide Modal with 1 search bar, progressive disclosure, plain-language honesty pills (after `D-07` copy polish) |

---

## 9. Recommended MVP Scope & Binding Conditions

### Included in MVP
- Option 2 entry point on `#pj-global-search` + `<dialog>` Wide Modal (`en`, `zh-CN`, `zh-TW`, Light/Dark, Compact/Comfortable, `SCALE-02` wrap).
- `GET /portfolio/api/projects/:project/executions/search` (Strategy A+ primary `≤ 200` launches, horizon `2,000`; Strategy C Path D fallback `K ≤ 18` launches) + `GET /portfolio/api/projects/:project/executions/facets` (`60 s` cache, zero counts).
- Verified filters (`scenarioName` `cnt`, case-sensitive `testCaseId` `eq`, multi-status `IN`, time range `24h..90d`/`custom`, launch name `cnt`, `directLaunchId`, `≤ 8` launch attrs w/ `≤ 1` OR key, `Include INTERRUPTED`, defect `issueType` w/ `FAILED` auto-pair, `≤ 5` item attrs w/ strict `item.attributes` post-filter, `hasRetries`, bare tag-only attrs).
- Verified sorts (`startTime`, `name`, `status` + `id` tie-breaker), `launchSnapshotIds` paging stabilization, `25/50/100` rows (`max page 200`).
- `MAX_CONCURRENT_SEARCHES = 1` default (`429 search_busy` + `Retry-After: 2` + jitter), `30 s` per-viewer cache, `AbortController` + `searchEpoch`, privacy-safe `429` telemetry.
- 3-tier `navigation.kind`, atomic `handleNavigateToExecution()`, `rpLinks.ts` `userdebug/all`, and ephemeral in-memory `← Back to search`.
- All 6 minor prototype fixes (`D-01..D-06`) and 5 cosmetic copy fixes (`D-07..D-11`).

### Explicit Exclusions (Out of Scope)
- Fifth workspace / permanent nav tab · Logical Launches / cycle pass-rate dashboards / trend charts · Dynamic facet counts (`Path E` **banned**) · Per-query temporary Saved Filter CRUD (`Strategy B`) · Full-text log search (`QRY-07`) · `duration` / `endTime` / `issueType` sorting (`HTTP 500`) · `testCaseId` substring (`cnt`, `HTTP 400`) · Multi-launch `DEBUG` / `IN_PROGRESS` toggles · `≥ 2` multi-value Launch `OR` keys (deferred to post-MVP v1.1) · Saved-search management / user-configurable table layouts · Cross-project global search · OpenSearch / direct PostgreSQL access.

### 6 Mandatory Pre-GA Conditions (Must Pass Before General Rollout)
1. **Live Non-Admin RBAC Verification (`R-07`):** Test actual `MEMBER`, `CUSTOMER`, `PROJECT_MANAGER`, and `OPERATOR` non-admin tokens against Strategy A+, Path D fallback, and direct `DEBUG` launch ID.
2. **Staging Multi-Launch Ingestion Soak (`R-02`):** Run `≥ 60 s` realistic CI/CD ingestion + concurrent searches on production-sized PostgreSQL before raising `MAX_CONCURRENT_SEARCHES` above `1`; monitor `429` rate (`< 5%`).
3. **Dense-Launch & Tier XL Benchmark (`R-03`, `R-05`):** Benchmark `500–2,000`-case launches and `130K+` cases (especially `BENCH-07` `HAVING` query) before enabling `200`-launch cap on Tier XL projects; verify PG `statement_timeout` behavior on aborted connections (`R-04`).
4. **Anchor Filter Ops Runbook (`R-06`):** Publish 1-time creation guide for `qi-all-default-launches` (`number gte 1`) with protective description and tampering alert (`409`).
5. **Live `service-ui:5.15.6` Verification (`NAV-04`, `NAV-06`):** Verify `userdebug/all` deep-link routing and embedded iframe `Shift+Enter` / `Alt+Shift+F` / `Esc` keyboard focus behavior inside ReportPortal UI.
6. **PG `status_enum` Sort Check (`D-05`):** Confirm whether `status ASC/DESC` sorts alphabetically or by enum ordinal on `postgres:18.6`.

### Re-Triggering `NO-GO`
Halt rollout if any of the following occurs in staging: (a) `c=1` degrades real ingestion by `> 10%`, (b) live `429` rejections exceed `10–15%` without DB headroom, (c) `MEMBER` is blocked on live `filterId`, (d) `BENCH-07` exceeds `10–12 s` P95 on real launch density without acceptable cap reduction, or (e) stakeholders insist on multi-launch `DEBUG`/`IN_PROGRESS`, dynamic facet counts, or `0`-filter searches across `> 18` launches.

---

## 10. Supporting Evidence Index

- Contract: [PRODUCT_CONTRACT.md](PRODUCT_CONTRACT.md)
- Design Suite (`design/`): [EXISTING_UI_AUDIT.md](design/EXISTING_UI_AUDIT.md) · [UX_RESEARCH.md](design/UX_RESEARCH.md) · [INTERACTION_DESIGN.md](design/INTERACTION_DESIGN.md) · [COMPONENT_SPECIFICATION.md](design/COMPONENT_SPECIFICATION.md) · [UI_STATE_MATRIX.md](design/UI_STATE_MATRIX.md) · [VISUAL_ACCEPTANCE_CHECKLIST.md](design/VISUAL_ACCEPTANCE_CHECKLIST.md) · [v2 Prototype](design/prototype/index.html) · [v1 Baseline Prototype](design/prototype/index_v1_initial.html)
- Engineering Suite (`engineering/`): [EXISTING_ARCHITECTURE_REVIEW.md](engineering/EXISTING_ARCHITECTURE_REVIEW.md) · [API_FEASIBILITY_REPORT.md](engineering/API_FEASIBILITY_REPORT.md) · [API_CAPABILITY_MATRIX.md](engineering/API_CAPABILITY_MATRIX.md) · [SAVED_FILTER_STRATEGY.md](engineering/SAVED_FILTER_STRATEGY.md) · [QUERY_CONTRACT.md](engineering/QUERY_CONTRACT.md) · [DATA_CORRECTNESS_REPORT.md](engineering/DATA_CORRECTNESS_REPORT.md) · [SECURITY_REVIEW.md](engineering/SECURITY_REVIEW.md) · [PERFORMANCE_BENCHMARK.md](engineering/PERFORMANCE_BENCHMARK.md) · [INTEGRATION_FEASIBILITY.md](engineering/INTEGRATION_FEASIBILITY.md) · [TECHNICAL_RISK_REGISTER.md](engineering/TECHNICAL_RISK_REGISTER.md)
- Evidence & POC (`engineering/evidence/` & `poc/`): [benchmark-results.json](engineering/evidence/benchmark-results.json) · [correctness-results.json](engineering/evidence/correctness-results.json) · [deep-probes-results.json](engineering/evidence/deep-probes-results.json) · [POC README](engineering/poc/README.md) · `sanitized-api-responses/` (`42` files)
- Joint Review (`joint-review/`): [HANDOFF_1_DESIGN_REQUIREMENTS.md](joint-review/HANDOFF_1_DESIGN_REQUIREMENTS.md) · [HANDOFF_2_API_CONSTRAINTS.md](joint-review/HANDOFF_2_API_CONSTRAINTS.md) · [AGENT_A_REVIEW_OF_ENGINEERING.md](joint-review/AGENT_A_REVIEW_OF_ENGINEERING.md) · [AGENT_B_REVIEW_OF_PROTOTYPE.md](joint-review/AGENT_B_REVIEW_OF_PROTOTYPE.md) · [DESIGN_ENGINEERING_TRACEABILITY.md](joint-review/DESIGN_ENGINEERING_TRACEABILITY.md) · [CROSS_AGENT_REVIEW.md](joint-review/CROSS_AGENT_REVIEW.md) · [PRODUCT_VALUE_EVALUATION.md](joint-review/PRODUCT_VALUE_EVALUATION.md) · [FINAL_DESIGN.md](joint-review/FINAL_DESIGN.md)
- Proposed Backlog: [IMPLEMENTATION_BACKLOG.md](IMPLEMENTATION_BACKLOG.md)
