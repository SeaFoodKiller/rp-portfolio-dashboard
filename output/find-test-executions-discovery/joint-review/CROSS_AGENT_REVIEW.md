# Consolidated Cross-Agent Review — Mandatory Handoff 3

> **Role:** Lead Agent — Orchestrator (Synthesis of Independent Specialist Reviews)  
> **Gate:** Mandatory Handoff 3 (Section 26 + Task Amendment)  
> **Source Reviews:**
> - [HANDOFF_1_DESIGN_REQUIREMENTS.md](HANDOFF_1_DESIGN_REQUIREMENTS.md) *(Agent A → Agent B)*
> - [HANDOFF_2_API_CONSTRAINTS.md](HANDOFF_2_API_CONSTRAINTS.md) *(Agent B → Agent A)*
> - [AGENT_A_REVIEW_OF_ENGINEERING.md](AGENT_A_REVIEW_OF_ENGINEERING.md) *(Agent A independent critique of engineering constraints)*
> - [AGENT_B_REVIEW_OF_PROTOTYPE.md](AGENT_B_REVIEW_OF_PROTOTYPE.md) *(Agent B independent audit of `design/prototype/index.html`)*
> - [DESIGN_ENGINEERING_TRACEABILITY.md](DESIGN_ENGINEERING_TRACEABILITY.md) *(Shared requirement ↔ capability ↔ evidence matrix)*  
> **Baseline:** `rp-portfolio-dashboard` `v0.5.7` (`bfdc56b`) · `reportportal/service-api@5.15.6` (`5a23b218…`) · `reportportal/commons-dao@5.15.8` (`8f8d4a79…`) · `postgres:18.6` (`1 CPU / 1 GiB`)  
> **Date:** 2026-12-05

---

## 1. Executive Alignment Summary

Both independent specialist subagents completed their reviews without modifying any production file (`prototype/`, `bff/`, `deploy/`, `config/`, `seeder/`) and independently converged on the **same overall recommendation: `CONDITIONAL GO`** (verified through **Tier L: `540` launches / `43,200` statistical cases**; **Tiers `XL` (`129,600`) & `Stress` (`300,000`) remain `UNEXECUTED`**).

| Specialist | Review Subject | Independent Verdict | Key Caveat |
|---|---|---|---|
| **Agent A** (`fte-ui-ux-designer`) | Engineering findings, Strategy A+, `c=1` contention limit, API constraints | **`CONDITIONAL GO`** | Remains materially faster & cleaner than native RP **only if** 1-time PM anchor filter (`qi-all-default-launches`) + automatic `K ≤ 18` Path D fallback work cleanly and live `429 search_busy` rate stays low (`< 5–10%`). |
| **Agent B** (`fte-backend-engineer`) | Revised `design/prototype/index.html` (3,500 lines) & v2 `design/*.md` | **PASS WITH MINOR CONTRACT POLISH** → **`CONDITIONAL GO`** | **`0` Blockers**, **`6` Minor contract/edge-case mismatches (`D-01..D-06`)**, **`5` Cosmetic/jargon notes (`D-07..D-11`)**. Zero unverified facet counts, zero unsupported sorts, zero `Path E` references, zero leaked secrets. |
| **Lead Agent** (Orchestrator) | Scope compliance, Product Contract integrity, conflict resolution | **`CONDITIONAL GO`** | Enforces strict read-only Option B boundary (`GET`/`HEAD`), zero permanent nav tabs, single search entry point (`#pj-global-search` Option 2), and mandatory pre-GA staging gates before enabling on dense/XL projects. |

---

## 2. How Handoff 1 → Handoff 2 Reshaped the Design

The mandatory two-way handoff eliminated **9 material upstream defects** *before* a single line of production code was written:

| # | Initial v1 Assumption (`index_v1_initial.html`) | Empirical Reality Found by Agent B (`service-api@5.15.6`) | Resolved v2 Design (`index.html` & `FINAL_DESIGN.md`) |
|---|---|---|---|
| 1 | Sort by `Duration` | `duration`, `endTime`, `issueType` crash with **HTTP `500`** PG `GROUP BY` bug (`BENCH-12`) | Removed from UI; strictly allowlisted `startTime`, `name`, `status` (+ `id` tie-breaker) |
| 2 | `Test Case ID` exact or substring (`cnt`) | `filter.cnt.testCaseId` → **HTTP `400`** (`40011`); `eq` uses **32-bit Java `hashCode`** (`TC-COL-FB` returned `TC-COL-Ea`) | Locked UI to **Exact match** (case-sensitive); BFF exact post-filter + `totalElements: null` (`S12`) on multi-page drops |
| 3 | Multi-launch `Include DEBUG` / `IN_PROGRESS` checkboxes | `DefaultLaunchFilterProvider.java:64-70` hardcodes `mode = DEFAULT` & `status != IN_PROGRESS` | Removed multi-launch toggles; persistent `Completed DEFAULT launches only` badge; kept `Include INTERRUPTED` + single-launch `directLaunchId` jump |
| 4 | Multiple multi-value `OR` Launch attribute keys | `FilterCriteriaResolver.java:96,102` reads `getValue()[0]`, **silently dropping** 2nd `filter.any.compositeAttribute` (`P4`) | Max **1** multi-value `OR` Launch attribute key (`S13` inline rejection on `≥ 2`); literal `,` disallowed |
| 5 | `To Investigate` defect filter standalone | `filter.in.issueType=ti001` catches **`SKIPPED` auto-TI** items (`PD-DI-05`, live `P4`) | Auto-pairs `status = FAILED` when defect triage selected; suppresses auto-TI pill on `SKIPPED` rows |
| 6 | Item attribute filter isolated from Launch attributes | `FilterTarget.java:793-819` concatenates `LAUNCH_ATTRIBUTE` + `ITEM_ATTRIBUTE` in SQL `HAVING` (`2,403` leaked rows at Tier L!) | BFF post-verifies `iattr` strictly against `item.attributes`; drops `totalElements` to `null` when rows filtered; amber `BENCH-07` (`2.71 s` P95) advisory |
| 7 | Per-query dynamic search without concurrency limit | Tier L `P5` ingestion impact: `c=1` **`6.40%`** (PASS) vs `c=2` **`27.15%`** (FAIL) vs `c=5` **`92.36%`** (FAIL) | Explicit submit only; `MAX_CONCURRENT_SEARCHES = 1` default on 1-CPU DBs; **`S17` `429 search_busy`** with `Retry-After` countdown |
| 8 | Dynamic facet counts? *(already omitted in v1, awaited check)* | **Path E** `GET /item/statistics?providerType=filter` discards `filterId` & leaks **global cross-project DB totals** (`70,821` vs `80`!) | **Path E permanently banned**; zero facet counts anywhere in discovery UI |
| 9 | Flat navigation action (`Inspect execution`) | `ProjectApp.tsx:1002` resets `anchorLaunchId`; `L567-573` silently falls back to `currentRun` on `>400th` or excluded launches | **3-tier `navigation.kind`** (`project-dashboard` / `inspector-or-native` / `native-rp`) + atomic `handleNavigateToExecution()` helper |

---

## 3. Section 26 Specialist Question Verdicts

### 3.1 Agent A's 5 Usability Questions (Reviewing Engineering)

1. **Still faster than native ReportPortal?** **YES** — on multi-launch journeys (`UX-01..UX-04`), cuts interaction steps roughly in half and eliminates manual Saved Filter authoring + cross-launch tab-hopping (details in [PRODUCT_VALUE_EVALUATION.md](PRODUCT_VALUE_EVALUATION.md)).
2. **Are filter prerequisites too complicated?** **Acceptable under Strategy A+ + Path D fallback** — **1** one-time anchor Saved Filter (`qi-all-default-launches`, `number gte 1`) created once per project by a PM, with zero-setup **`K ≤ 18` Path D** covering single System Test / Daily Cycle batches automatically.
3. **Does the user need to understand backend mechanics?** **Mostly hidden; minor jargon cleanup required** — 11 upstream quirks translate cleanly into plain product cues (`Quick scope · up to 18 launches`, `Completed DEFAULT launches only`, `Duplicate on this page`, `Exact match`). Four internal labels leaked in `index.html` (`D-07`) and are queued for cleanup before production coding.
4. **Is latency & `c=1` concurrency acceptable?** **YES for single/small-team triage; watch `c=1` surge risk** — typical Tier L P95 is `104–404 ms` (snappy), `BENCH-07` is `2.71 s` (acceptable with `2.0 s` slow-query cue). On 1-CPU DBs, `c=1` forces brief `429 search_busy` retries during simultaneous post-cycle triage; production sizing must be soak-tested before raising `c`.
5. **Does the feature remain lightweight?** **YES** — single visible search bar (`#pj-global-search`), zero permanent tabs, zero charts, zero saved-search UI, zero dynamic facets; honesty badges remain compact inside the modal header/toolbar without bloating diagnostic workspaces.

### 3.2 Agent B's 6 Technical Audit Questions (Reviewing `index.html`)

| # | Question | Audit Result | Evidence |
|---|---|---|---|
| 1 | Unverified dynamic facet aggregation? | **PASS (None)** | Zero counts in status/defect pickers; `0` `/item/statistics` references |
| 2 | Unrestricted project-wide scanning? | **PASS (Bounded)** | `14d` default (`≤ 90d` max), `≤ 200` Strategy A+ / `≤ 18` Path D, `S11a/b/c` truncation banners, `XL/Stress` unexecuted label |
| 3 | Unsupported sorts or operators? | **PASS (None)** | `0` hits for `duration`/`endTime`/`issueType` sort; `testCaseId` exact-only; `,` & `≥ 2` OR blocked; multi-launch `DEBUG`/`IN_PROGRESS` removed |
| 4 | Promises complete results / exact totals when incomplete? | **PASS (Honest)** | Distinct exact (`S03`/`S05`), bounded (`S11a/b/c`), and withheld (`S12` `More available`) states; page-local duplicate pill |
| 5 | Preserves diagnostic integrity & navigation? | **PASS** | `shared.q` untouched on open/close/cancel (`ctxSig()`); 3-tier `navigation.kind`; `failScope='all'` for `PASSED`/`SKIPPED`; `userdebug/all` for `DEBUG` |
| 6 | Safe cancellation, `429`, `409`, paging stabilization? | **PASS** | Monotonic `searchEpoch`, `abortInFlight()`, `S10a` cache wipe, `S17` `Retry-After` countdown, `S18` `409` fail-closed + opt-in `K ≤ 18` recovery |

---

## 4. Discrepancies Logged by Agent B (`D-01..D-11`) & Lead Agent Disposition

No **Blocker** defects exist; `design/prototype/index.html` remains frozen as the discovery artifact (zero re-churn). All **6 Minor** and **5 Cosmetic** items are binding requirements for the implementation PR (tracked in [IMPLEMENTATION_BACKLOG.md](../IMPLEMENTATION_BACKLOG.md)):

| ID | Severity | Location in `index.html` | Finding | Lead Agent Disposition |
|---|---|---|---|---|
| **D-01** | Minor | `L1209` | Uses field enum `'name'` instead of contract `'scenarioName'`; omits optional `op=eq` exact-name toggle | **Must fix in MVP PR** (`scenarioName` canonical enum; keep `op=eq` optional/deferred) |
| **D-02** | Minor | `L2216-2255`, `L3443-3459` | `max 8` Launch / `max 5` Item attribute limits in copy lack runtime validation; `+ Add` blocks bare tag-only attributes; expanded row omits `tags[]` | **Must fix in MVP PR** (enforce `≤ 8` / `≤ 5` in both UI & BFF; allow tag-only `value` entries) |
| **D-03** | Minor | `L2499` | Mock `testCaseId` filter lowercases input, whereas RP `5.15.6` `String::hashCode` is **strictly case-sensitive** | **Must fix in MVP PR** (preserve exact case + hint *"Exact match (case-sensitive)"*) |
| **D-04** | Minor | `L2511`, `L2751` | Clicking `TI` when `statuses=['PASSED']` skips auto-pairing `FAILED`; mock hides `SKIPPED` auto-TI when `['FAILED','SKIPPED']` both checked | **Must fix in MVP PR** (always append `FAILED` or show explicit auto-TI note when `SKIPPED` is also selected) |
| **D-05** | Minor | `L2525`, `L2572-2576`, `L3043`, `L3182-3184` | Mock sorts/pages synchronously in memory without pinned `launchSnapshotIds`; mock `K ≤ 18` slices after item sort instead of newest 18 launches by `startTime DESC` | **Must fix in MVP PR** (server-side async sort/page with `launchSnapshotIds`; verify PG `status_enum` ordering) |
| **D-06** | Minor | `L2447`, `L2942`, `L2984` | `/^TC-|^API-/i` auto-switches partial prefixes (e.g. `"TC-SET"`) to exact-only `testCaseId` (`0` hits); `S10b`/`S18` fallback wipes draft & reuses `"no anchor"` copy | **Must fix in MVP PR** (remove aggressive regex auto-switch; preserve draft & render distinct copy per `truncatedReason`) |
| **D-07** | Cosmetic | Multiple labels | Internal jargon (`HTTP 499`, `direct Path D`, `atomic handleNavigateToExecution()`) leaks into UI strings | **Strip in MVP copy pass** (replace with plain user-facing English/zh-CN/zh-TW) |
| **D-08** | Cosmetic | State sim | Missing dedicated `403 project_forbidden` sim button; launch deletion drift tip absent | **Add automated UI test + deletion drift hint in MVP** |
| **D-09** | Cosmetic | `L3256` | Neutral banner wording assumes `failScope='all'` even on read-only `inspector-or-native` previews | **Condition banner copy on `!readOnly` in MVP** |
| **D-10** | Cosmetic | `L2718-2738` | Custom date end-of-day ms normalization, dimming Launch Name when `directLaunchId` set, multi-select widget for the 1 OR key, domain-neutral `directLaunchId` placeholder | **Include in MVP form polish** (note `OPERATOR` gets `403` on direct `DEBUG` launch) |
| **D-11** | Cosmetic | Mock note / `zh-TW` | Hardcoded `(TC-COL-Ea)` example in hint; verify HK register preference (`快取` vs `緩存` in `zh-TW` — align with existing `prototype/src/i18n/locales/zh-TW.json`) | **Align with existing `zh-TW.json` glossary in MVP** |

---

## 5. Resolution of Agent A's 5 Follow-Up Questions

| # | Proposal from Agent A | Agent B Response | Lead Agent Binding Decision |
|---|---|---|---|
| 1 | Explicit opt-in `fallback=path_d` on `409 anchor_filter_modified` (`K ≤ 18`) | Endorsed (default remains fail-closed `409`) | **Approved for MVP** — avoids dead-ending users if a PM edits/deletes the anchor filter, without silently degrading default accuracy |
| 2 | BFF in-memory 2nd multi-value Launch `OR` key when `totalElements ≤ 300` | Endorsed as post-MVP (v1.1) | **Deferred post-MVP** — keep `≤ 1` native OR key + `S13` in MVP for minimal complexity & predictable errors |
| 3 | Bundle atomic `handleNavigateToExecution()` + `rpLinks.ts` `userdebug/all` fix in same PR | Endorsed (Day-1 mandatory) | **Mandatory for MVP** — verify `userdebug/all` route live in `service-ui:5.15.6` during implementation |
| 4 | Structured `429` telemetry (`> 5%` alert, zero raw query strings) + `0–400 ms` retry jitter | Endorsed (Day-1 mandatory) | **Mandatory for MVP** — privacy-safe observability only (never log raw query text or Bearer tokens) |
| 5 | Standardized anchor filter name `qi-all-default-launches` + protective `description` | Endorsed | **Approved for MVP** — document in operations runbook; verify exact condition (`number gte 1`) + owner note |

---

## 6. Traceability Classification Snapshot

Full line-by-line mapping lives in [DESIGN_ENGINEERING_TRACEABILITY.md](DESIGN_ENGINEERING_TRACEABILITY.md) across visible prototype controls, `UX-01..10`, `QRY`, `FLT`, `LFLT`, `IFLT`, `META`, `RES`, `PAG`, `SF`, `LAT`, `ERR`, `NAV`, and simulator chrome:

- **`Verified`:** **`52`** standalone rows *(fully backed by upstream source + live/POC evidence)*
- **`Conditional`:** **`38`** standalone rows *(supported with documented bounds, post-filtering, `c=1` throttle, or Day-1 helper; sub-capabilities such as `cnt.testCaseId`, `duration`/`endTime`/`issueType` sorts, and multi-launch `DEBUG`/`IN_PROGRESS` remain `Unsupported`)*
- **`Mock-only`:** **`3`** standalone prototype harness rows *(disclosure bar, 9 journey presets, 19 state simulator buttons — stripped in production)* + **`2`** hybrid rows *(static HTML shell & drawer backed by `Verified` `v0.5.7` BFF endpoints)*
- **`Unsupported`:** **`2`** standalone rows *(`QRY-07` full-text log search, `IFLT-04` dynamic facet counts via banned Path E — excluded from `index.html`)*
