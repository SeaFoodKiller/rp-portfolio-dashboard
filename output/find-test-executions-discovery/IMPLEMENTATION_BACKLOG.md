# Proposed Implementation Backlog — Find Test Executions (MVP)

> **Status:** **PROPOSAL ONLY** *(Pending explicit GO approval & pre-GA staging gates in [FINAL_DECISION.md](FINAL_DECISION.md) — NO production implementation performed during discovery)*  
> **Decision Basis:** `CONDITIONAL GO` (verified through Tier L: `540` launches / `43,200` statistical cases; `v0.5.7` baseline `bfdc56b`)  
> **Authoritative Spec:** [joint-review/FINAL_DESIGN.md](joint-review/FINAL_DESIGN.md) · [engineering/QUERY_CONTRACT.md](engineering/QUERY_CONTRACT.md)  
> **Date:** 2026-12-05

---

## Pre-Implementation Gate (Phase 0 — Must Complete Before Coding/GA)

| ID | Task | Owner | Acceptance Criteria | Risk Ref |
|---|---|---|---|---|
| **FTE-001** | Live non-admin RBAC verification (`MEMBER`, `CUSTOMER`, `PROJECT_MANAGER`, `OPERATOR`) | QA / Security | Verify with real non-admin RP tokens: `MEMBER`/`CUSTOMER`/`PM` succeed on Strategy A+; `OPERATOR` gets `403` on `filterId` & auto-degrades to Path D `K ≤ 18`; `OPERATOR` gets `403` on direct `DEBUG` launch; unassigned project fails closed with BFF `403`. | `R-07` |
| **FTE-002** | Staging multi-launch ingestion soak test (`≥ 60 s`) | Platform / Backend | Run realistic concurrent CI/CD reporting + search queries on production-sized PG; verify throughput drop `≤ 10%` at `MAX_CONCURRENT_SEARCHES = 1` (and measure safe ceiling if `> 1` desired). | `R-02` |
| **FTE-003** | Dense-launch (`500–2K`) & Tier XL (`130K+`) benchmark + PG `statement_timeout` check | Backend / DBA | Extend `engineering/poc/` scripts on staging; measure `BENCH-07` (`HAVING`) P95 & verify whether client disconnect cancels PG SQL (`R-04`). Lock default caps (`200` vs lower on XL). | `R-03`, `R-04`, `R-05` |
| **FTE-004** | Live `service-ui:5.15.6` verification (`userdebug/all`, iframe shortcuts, PG `status_enum` sort) | Full-stack | Confirm `userdebug/all` deep-link route works, `Shift+Enter` / `Alt+Shift+F` / `Esc` work inside RP embedded iframe, and record exact `status ASC/DESC` order on `postgres:18.6`. | `NAV-04`, `NAV-06`, `D-05` |

---

## Epic 1 — Read-Only BFF Search & Facets API (`bff/`)

| ID | Story | Est. | Key Acceptance Criteria | Refs |
|---|---|---:|---|---|
| **FTE-101** | Add `rpClient.ts` read-only methods (`listFilters`, `listItemsByFilter`, `listLaunchAttributeKeys/Values`, `listItemAttributeKeys/Values`) | S | Strictly `GET`-only (no `POST`/`PUT`/`DELETE`); never call banned `/item/statistics` (`Path E`) or `/item/search` (`Path A`); pass `AbortSignal` through; enforce `MAX_URL_BYTES ≤ 4,096` guard. | `R-01`, `P2` |
| **FTE-102** | Shared TypeScript DTO types in `prototype/src/domain/projectTypes.ts` | S | Canonical `field: 'scenarioName' | 'testCaseId'` (`D-01`), `totalAccuracy` 4-state enum, `coverage`, `truncatedReasons[]`, `navigation.kind` 3-tier union, structured error codes (`400`, `401`, `403`, `404`, `409`, `429`, `502`, `504`). | `D-01`, `QUERY_CONTRACT` |
| **FTE-103** | Implement Strategy A+ anchor filter resolution & integrity validator | M | Discover project filter `qi-all-default-launches` (cached short TTL per `authScopeKey:project`); validate condition strictly `number gte 1`; if modified/corrupted return **`409 anchor_filter_modified`** (unless explicit `fallback=path_d` passed). | `R-06`, `SF-01` |
| **FTE-104** | Implement `GET /portfolio/api/projects/:project/executions/search` (Strategy A+ + Strategy C fallback) | L | Step 1 `GET /launch` (epoch ms `btw`, `≤ 8` launch attrs + bare tags `D-02`, `≤ 1` `filter.any`, comma rejected, `MAX_LAUNCHES=200`, `anchorHorizonLimit=2000`, pinned `launchSnapshotIds` `D-05`); Step 2 `GET /item` with `hasStats=true&hasChildren=false&statistics$executions$total=1`; exact **case-sensitive** `testCaseId` post-filter (`D-03`); strict `item.attributes` post-filter (`≤ 5` attrs + tags); `retries[]` final + cumulative duration; allowlisted sorts (`startTime`, `name`, `status` + `id` tie-breaker); automatic `K ≤ 18` Path D sequential fallback when no anchor filter / `OPERATOR` / `directLaunchId` / opt-in `fallback=path_d`. | `D-01..D-05`, `P1..P4` |
| **FTE-105** | Concurrency semaphore, per-viewer cache, cancellation & privacy-safe telemetry | M | Configurable `MAX_CONCURRENT_SEARCHES` (default **`1`**, Helm value); excess requests return **`429 search_busy`** + `Retry-After: 2`; `30 s` viewer+project cache (never shared across users, bypassed on `refresh=1`, evicted on `403`, never caches partial errors); `res.on('close')` aborts upstream; structured metrics for `429` rate (`> 5%` alert) with **zero raw query strings or tokens**. | `R-02`, `P5`, `LAT-05` |
| **FTE-106** | Implement `GET /portfolio/api/projects/:project/executions/facets` | S | Reuse L1 `overview.launches` first; bounded calls to `/launch/attribute/*` & `/item/attribute/*` (never `/item/attribute/keys/all`); truncate arrays (`max 100`), cache `60 s` per `authScopeKey:project`, **zero dynamic counts**. | `R-18`, `META-01..04` |
| **FTE-107** | Automated BFF Vitest suite (`executionsSearch.test.ts`) | M | Fake RP 5.15.6 server testing: exact physical identity `(project, launchId, itemId)`, 32-bit `testCaseId` hash collision + case sensitivity, launch-attr leak into `iattr`, `ti001` + `SKIPPED` auto-TI, empty container exclusion, `2×` `filter.any` rejection (`400`), comma rejection, `duration` sort rejection (`400`), `409 anchor_filter_modified` + `fallback=path_d`, `OPERATOR` `403` → `K ≤ 18` fallback, `429 search_busy`, cross-viewer cache isolation, `401`/`403` fail-closed, `anchor_horizon_exceeded`. | §18, §21, §26 |

---

## Epic 2 — Frontend Integration & Wide Modal UI (`prototype/`)

| ID | Story | Est. | Key Acceptance Criteria | Refs |
|---|---|---:|---|---|
| **FTE-201** | Entry-point Option 2 in `ProjectChrome.tsx` (`#pj-global-search`) | M | Trim placeholder to `"Filter this view…"`; add `23px` trailing split icon + non-blocking `FR-06` focus popover + `Shift+Enter` + optional `Alt+Shift+F` outside inputs + empty-table recovery link. `/` & instant `shared.q` local filtering **100% unchanged**. Remove aggressive `TC-` regex auto-switch (`D-06`). | Task Amendment, `D-06` |
| **FTE-202** | `FindExecutionsModal.tsx` (`<dialog>` Wide Modal, primary + progressive filters) | L | Reproduces verified [design/prototype/index.html](design/prototype/index.html) tokens (`Light`/`Dark`, `Compact`/`Comfortable`, `1440px`/`1024px`/`968px` iframe). Explicit submit only; `scenarioName` vs `testCaseId` (`Exact match · case-sensitive`); zero facet counts; Launch vs Item side-by-side panels; runtime `≤ 8` / `≤ 5` + bare tag-only support (`D-02`); `ti001` auto-pair `FAILED` incl. when `PASSED` pre-selected & explicit note if `SKIPPED` checked (`D-04`); dimmed Launch Name when `directLaunchId` set (`D-10`); end-of-day custom date ms normalization (`D-10`); `SCALE-02` wrapping; inline `Details ▾` w/ `tags[]`; `Duplicate on this page`; final + `Σ` retry duration. | `D-01..D-10`, `VA-01..44` |
| **FTE-203** | All 20 UI states, `AbortController`, `searchEpoch`, `429` countdown & `409` recovery | M | Implement `S01..S18` (incl. dedicated `403 project_forbidden` sub-view `D-08`, `429` `Retry-After` countdown + `0–400 ms` jitter, `409` opt-in `K ≤ 18` preserving user draft `D-06`, distinct copy per `truncatedReason`, `S06` `2.0 s` slow cue, `S12` `More available`, launch deletion drift tip `D-08`). Strip all internal jargon (`D-07`). | `UI_STATE_MATRIX`, `D-06..D-08` |
| **FTE-204** | Atomic `handleNavigateToExecution()` + `rpLinks.ts` `userdebug/all` + `← Back to search` | M | Atomic scope + anchor React batch in `ProjectApp.tsx` (bypassing `onScopeChange` `L1002` reset & `L567-573` silent `currentRun` fallback); 3-tier row actions; `failScope='all'` for `PASSED`/`SKIPPED` (banner copy conditioned on `!readOnly`, `D-09`); fix `userdebug/all` in `rpLinks.ts`; ephemeral in-memory return-to-search snapshot (zero `localStorage`, cleared on project switch / `401`/`403`). | `NAV-01..05`, `R-17`, `D-09` |
| **FTE-205** | Trilingual localization (`en.json`, `zh-CN.json`, `zh-TW.json`) | S | Add all keys sorted alphabetically; match existing Hong Kong FinTech register in `zh-TW.json` (`D-11`); pass `i18n.test.ts` parity & ICU syntax checks with zero missing keys. | `D-11`, `VA-31..33` |
| **FTE-206** | Automated UI Vitest + Headless Chrome visual/a11y acceptance (`VA-01..44`) | M | Unit tests for state isolation (`shared.q` untouched on open/close/cancel), validation (`S13`), `ti001` auto-pair, `searchEpoch` stale discard; Chrome verification at `1440`/`1024`/`968px`, Light/Dark, Compact/Comfortable, `en`/`zh-CN`/`zh-TW`, keyboard nav (`Tab`/`Arrow`/`Enter`/`Esc`), `0` console errors. | `VISUAL_ACCEPTANCE_CHECKLIST` |

---

## Epic 3 — Helm Config, Operations Runbook & Rollout

| ID | Story | Est. | Key Acceptance Criteria | Refs |
|---|---|---:|---|---|
| **FTE-301** | Optional Helm tuning values (`bff.searchMaxConcurrent`, `bff.searchMaxLaunches`, `bff.searchAnchorFilterName`) | S | Backwards-compatible defaults (`1`, `200`, `qi-all-default-launches`); feature-flag toggle (`bff.enableExecutionSearch`, optional staged rollout); `helm lint` clean across default/executive/pilot values. | `R-02`, `R-06` |
| **FTE-302** | Anchor Filter PM Runbook & release docs update | S | 1-page setup guide for creating `qi-all-default-launches` (`Launch number >= 1`, protective description), `409` remediation, `K ≤ 18` unconfigured-project note, and `429` alert threshold (`> 5%`). | `R-06`, §8 |

---

## Separate / Deferred Items (NOT in FTE MVP)

| ID | Item | Category | Reason |
|---|---|---|---|
| **BUG-EXT-01** | Fix pre-existing `bff/src/rpClient.ts:327` `/launch/mode?filter.eq.mode=DEBUG` HTTP `400` (`40011`) | Separate BFF Bugfix | Pre-existing `v0.5.7` issue discovered during audit (`R-20`); track independently of Find Test Executions. |
| **FTE-V11-01** | BFF in-memory 2nd multi-value Launch `OR` attribute key (when `totalElements ≤ 300`) | Deferred Post-MVP (v1.1) | Avoids complexity in MVP while preserving predictable native `≤ 1` OR semantics. |
| **FTE-V11-02** | Optional exact Scenario Name operator (`op=eq`) toggle (`D-01`) | Deferred Post-MVP (v1.1) | Low priority since `cnt` already matches exact names (just slightly broader). |
| **FTE-V11-03** | Upgrade `#pj-global-search` trailing icon to labelled text pill at `≥ 1280px` | Reversible UX Check | Trigger **only** if post-release usability testing records `< 70%` unassisted discovery. |
| **N/A** | `duration` sort, `cnt.testCaseId`, multi-launch `DEBUG`/`IN_PROGRESS`, dynamic facet counts (`Path E`), log search, logical launches, saved searches | Permanently Excluded | Blocked by upstream `service-api@5.15.6` defects/leaks or forbidden by Product Contract. |
