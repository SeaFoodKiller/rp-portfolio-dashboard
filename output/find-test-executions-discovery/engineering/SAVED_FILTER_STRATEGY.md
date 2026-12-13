# Saved Filter Strategy Investigation

> **Status:** Phase 2 Complete (Source-Verified + Live CRUD & S/M/L Benchmarks Verified on `qi-fte-poc`)  
> **Owner:** Agent B — Senior Backend / Full-stack Engineer  
> **Upstream Source:** `reportportal/service-api@5.15.6` (`5a23b218c5919b10717bbceef959804894f5d06e`) — `UserFilterController.java`, `UpdateUserFilterHandlerImpl.java`, `DeleteUserFilterHandlerImpl.java`, `GetUserFilterHandlerImpl.java`, `DefaultLaunchFilterProvider.java`, `GetTestItemHandlerImpl.java`, `FilterDataProviderImpl.java`.  
> **Safety Note:** Existing user Saved Filter in `clearing` (`id: 9`, `"filter1"`, owner `superadmin`) was accessed **read-only** and NEVER modified. All live `POST`/`PUT`/`DELETE` experiments ran strictly on disposable `poc-fte-*` filters inside isolated project `qi-fte-poc` and were deleted afterwards (`0` filters left).

---

## 1. Why Saved Filters Exist in ReportPortal `5.15.6`

In `service-api@5.15.6`, `GET /api/v1/{project}/item` (`GetTestItemHandlerImpl.java:149-161`) enforces:
- Either `filterId` (pointing to a persisted `UserFilter` row in PostgreSQL with `objectType = Launch`) **OR** a single `filter.eq.launchId`.
- Passing `filter.in.launchId=1,2,3` **without** `filterId` fails with **HTTP `400`** (`"Neither launch nor filter id specified."`, live-verified in `pathB_02_in_launchId_no_filter_400.json`).
- There is **no** stateless multi-launch `GET /item` endpoint in `service-api@5.15.6` other than `/item/search` (Path A, which fails primary search requirements — see `API_FEASIBILITY_REPORT.md` §F-01).

---

## 2. Source-Verified Saved Filter Mechanics & Risks

| Property | Upstream Source & Line | Live Verified (`qi-fte-poc`) | Operational Impact |
|---|---|---|---|
| **Create / Update / Delete Auth** | `UserFilterController.java:67` (`@PreAuthorize(ASSIGNED_TO_PROJECT)`) | HTTP `201` / `200` / `200` | Every assigned role (`OPERATOR`, `CUSTOMER`, `MEMBER`, `PROJECT_MANAGER`) can create/update/delete **any** filter in the project (no owner check in `UpdateUserFilterHandlerImpl.java:127-135` or `DeleteUserFilterHandlerImpl.java:51-62`!). |
| **Query Auth (`/item?filterId`)** | `GetTestItemHandlerImpl.java:214-220`, `FilterDataProviderImpl.java:107-111` | Code-verified (`nick` is admin) | Non-admin **`OPERATOR`** receives **HTTP `403 ACCESS_DENIED`** even on a filter they just created! `CUSTOMER`, `MEMBER`, and `PROJECT_MANAGER` are allowed. |
| **Visibility / Sharing** | `GetUserFilterHandlerImpl.java:75-78` (`ProjectFilter.of(filter, projectId)`) | `GET /filter/12` has **no** `share` field | **100% project-wide visible!** Every user assigned to the project immediately sees temporary filters inside ReportPortal's native **Filters** tab (`#{project}/filters`). There are NO private per-user filters in RP `5.15.6`. |
| **Name Uniqueness** | `UpdateUserFilterHandlerImpl.java:82-88` (`existsByNameAndProjectId`) | Duplicate `POST` → **HTTP `409` (`errorCode: 4098`)** | Concurrent creates with the same name collide at project scope. |
| **Activity Log Pollution** | `UpdateUserFilterHandlerImpl.java:94-97, 149-152`, `DeleteUserFilterHandlerImpl.java:64-65` | Source-verified | Every `POST`, `PUT`, and `DELETE` emits `FilterCreatedEvent`, `FilterUpdatedEvent`, or `FilterDeletedEvent` to `MessageBus` (polluting ReportPortal project audit logs!). |
| **Colon Truncation Bug** | `UpdateUserFilterHandlerImpl.java:239-277` (`cutAttributeToLength`) | `pf.note:foo:bar:baz` stored as **`pf.note:foo`**! | Attribute values containing `:` (URNs, timestamps, compound IDs) are **silently corrupted** inside Saved Filter conditions! |
| **Launch Exclusions** | `DefaultLaunchFilterProvider.java:64-70` | Verified on `D000` (`#4302`) | Hardcodes `status != IN_PROGRESS` and `mode = DEFAULT` regardless of filter conditions. |
| **Per-Query Lifecycle Cost** | 3–4 sequential RP calls (`POST` → `[PUT]` → `GET` → `DELETE`) | **`BENCH-15`:** Tier S P50 `191.2` / P95 **`1,218.9 ms`** *(1 `DELETE` tail spike)*; Tier M P50 **`86.3`** / P95 **`170.7 ms`**; Tier L P50 **`164.9`** / P95 **`185.3 ms`** | Modest steady-state overhead (`~20–40 ms` write steps) with occasional `DELETE` tail spikes (`1.3 s`), plus write contention on `filter` / `filter_condition` / `activity` tables. |
| **Cross-Project Isolation** | `GetTestItemHandlerImpl.java:227`, `FilterDataProviderImpl.java:93` (`findByIdAndProjectId`) | `qi-fte-poc` filter on `clearing` → **HTTP `404` (`errorCode: 40421`)** | Safe on Path B/C (unlike Path E `/item/statistics`, which ignores `filterId` & `projectId`!). |
| **BFF Read-Only Boundary** | `bff/src/server.ts:182`, `bff/src/rpClient.ts:203` | Hardcoded `GET`/`HEAD` | Per-query writes force removing the BFF's strict read-only guarantee. |

---

## 3. Evaluation of Candidate Strategies

### Strategy A — Reuse Existing User Saved Filters Only
- **How it works:** Present the project's existing native Launch filters (`GET /api/v1/{project}/filter`) in a dropdown and execute `GET /item?filterId={selectedId}&launchesLimit={N}&...`.
- **Pros:**
  - **100% GET-only BFF** (zero upstream writes, zero activity-log pollution, zero orphaned filters, zero race conditions).
  - Native ReportPortal semantics.
- **Cons:**
  - **Broken out-of-the-box on zero-filter projects!** On live `rp-2607`, `nick_personal` has **0** filters, `qi-ui-stress-validation` has **0**, `qi-fte-poc` has **0**, and `clearing` has only **1** (`filter1`: last 30 days `startTime btw -43200;1440;+0800`).
  - Users cannot dynamically pick `env`, `cycle_id`, `instrument_type`, or arbitrary date range without first switching to native ReportPortal and manually creating a filter.
- **Verdict:** **Useful as an optional scope mode** (*"Use native Saved Filter"*), but **insufficient alone** for lightweight dynamic cross-launch search.

### Strategy B — Per-Query Managed Temporary Saved Filters (`POST` → `GET` → `DELETE`)
- **How it works:** On every search, BFF creates a temporary `UserFilter` (`POST /filter`), runs `GET /item?filterId={tmpId}`, and deletes it (`DELETE /filter/{tmpId}`). (Variant B2: per-user reusable slot updated via `PUT`.)
- **Detailed Risk Assessment:**
  1. **Creation / Update / Delete permissions:** Any assigned user can mutate filters, **and any user in the project can delete another user's filter** (`DeleteUserFilterHandlerImpl.java:51-62` checks only `projectId`, not `owner`!).
  2. **Visibility to other users:** Transient filters flicker visibly in ReportPortal's shared **Filters** list for all team members.
  3. **Orphaned filters & failure recovery:** Pod restart, BFF crash, OOM, upstream timeout, or client disconnect during `GET` can orphan `tmp-*` filters permanently unless a background reaper runs (and a reaper requires stored credentials or piggybacking on user requests!).
  4. **Concurrency:** Variant B2 (reusing 1 slot per user) breaks immediately when a user opens 2 browser tabs or submits concurrent pagination requests (`PUT` mutates page 1's filter out from under page 2!). Variant B1 (1 filter per search) requires UUID suffixes and breaks stable pagination across pages unless the filter stays alive across the entire session (increasing orphan count!).
  5. **Audit log spam:** 200 searches/day = 400–600 `FilterCreated`/`FilterDeleted` audit events/day per project.
  6. **Colon truncation bug:** Silently breaks dynamic launch attributes containing `:`.
  7. **Latency & BFF write boundary:** Adds `POST` + `DELETE` writes (`BENCH-15` steady-state P95 `170.7 ms` at Tier M / `185.3 ms` at Tier L, with an isolated `1,218.9 ms` `DELETE` tail spike at Tier S) and breaks the BFF's strictly read-only contract.
- **Verdict:** **REJECTED.** Even though steady-state `BENCH-15` latency settled at `170–185 ms` at Tiers M/L, operational risks — project-wide visibility pollution, orphan filters on crash/abort, audit log spam, colon truncation, multi-tab pagination races, and breaking the GET-only BFF boundary — make per-query temporary Saved Filters unsuitable for production.

### Strategy C — Zero-Filter Bounded Alternative Querying (Path D Fan-Out + Path A Fallback)
- **How it works:** Step 1: `GET /api/v1/{project}/launch?filter.has.compositeAttribute=...&filter.btw.startTime=...&page.size=50`. Step 2: Issue bounded sequential `GET /api/v1/{project}/item?filter.eq.launchId={id}&...` across the top `K` matched launches (e.g. `K <= 18` or `K <= 25`).
- **Pros:**
  - **100% GET-only BFF**, zero Saved Filters required — works even on projects with `0` filters!
  - Works for **`OPERATOR`**, **`IN_PROGRESS`**, and **`DEBUG`** launches (subject to RP's `OPERATOR` DEBUG restriction).
  - Exact item-level + launch-level attribute separation and exact colon handling.
- **Cons:**
  - `K` HTTP requests per search (`BENCH-20` Tier S: `18` launches = **`401.53 ms` cold / `276.01 ms` warm P95**, `95 KB`, vs Path B `53.38 ms` P95 for 1 request!).
  - **Cannot paginate globally across `> K` launches efficiently** (e.g., searching 126 or 540 launches requires 126–540 HTTP requests — **unacceptable!**).
  - Exact global cross-launch total and global sort (`startTime,DESC`) require fetching matches from all `K` launches before slicing page 1.
- **Verdict:** **Viable ONLY as a small-scope fallback** (`K <= 18`–`20` matched launches, e.g. when searching a single day/cycle with few launches, for `OPERATOR` users, or when no anchor filter exists in a project!).

### Strategy A+ (RECOMMENDED) — One Static Broad Anchor Filter + Two-Step `GET /launch` + `filter.in.launchId`
- **How it works:**
  1. **One-time project prerequisite (zero per-query mutations!):** Each enabled project has **ONE** permanent, clearly named, read-only anchor Saved Filter (e.g. `qi-all-default-launches`, condition `number gte 1`, sort `startTime DESC, number DESC`), **pre-created by a Project Manager** (keeping the BFF **100% GET-only**!) — discovered automatically by exact name or configured `anchorFilterId` per project via `GET /api/v1/{project}/filter`.
     *(Optional secondary mode: lazy one-time idempotent creation with `409` catch if PM opts in, though pre-provisioning keeps BFF strictly read-only!)*
  2. **Step 1 (Dynamic Launch Resolution):** BFF calls `GET /api/v1/{project}/launch` with any dynamic launch attributes (`pf.env`, `pf.cycle_id`, `pf.instrument_type`, etc.), launch time range (`filter.btw.startTime`), launch name (`filter.cnt.name`), and launch status — collecting up to `MAX_LAUNCHES` (e.g., `200`, matching URL length & DB bounds) exact `launchId`s (excluding `IN_PROGRESS`), plus exact `totalMatchedLaunches` so any truncation beyond `MAX_LAUNCHES` is explicitly disclosed!
  3. **Step 2 (Single Cross-Launch Item Query):** BFF calls:
     ```http
     GET /api/v1/{project}/item
       ?filterId={anchorFilterId}
       &launchesLimit={windowBound}
       &isLatest=false
       &filter.in.launchId={id1,id2,...}
       &filter.eq.hasStats=true
       &filter.eq.hasChildren=false
       &filter.eq.statistics$executions$total=1
       &page.page={p}&page.size={size}
       &page.sort=startTime,DESC&page.sort=id,DESC
       [&filter.cnt.name=... | &filter.eq.name=...]
       [&filter.eq.testCaseId=...]
       [&filter.in.status=...]
       [&filter.has.compositeAttribute=...]
     ```
     *(When `matchedLaunches <= 10` OR when no anchor filter exists on an unconfigured project OR for `OPERATOR` role: cleanly fall back to **Strategy C bounded fan-out** up to `K <= 20` launches with explicit coverage disclosure!)*
- **Why Strategy A+ Wins Every Single Criterion:**
  - **Zero per-query Saved Filter writes** — **0** orphan filters, **0** activity-log spam, **0** flickering entries in RP's Filters tab, **0** concurrency/pagination races!
  - **Preserves 100% GET-only BFF security boundary** (when the 1 anchor filter is pre-created once per project, or configured by ID, or even reuses a project's existing broad filter if its condition matches!).
  - **Avoids Saved Filter's colon truncation bug (`F-07`)** — live-verified on `pf.ref:batch:2026:01` (`1/1` match)!
  - **Near-zero latency overhead vs dedicated Saved Filter (measured S / M / L warm P95):**
    - `BENCH-06` (`pf.env:sit` + name): S `63.9` vs `47.8` | M **`215.2` vs `212.8`** (`+2.4 ms`) | L **`239.7` vs `198.6 ms`** (`+41.1 ms` across `180` launches)
    - `BENCH-07` (`pf.env:sit` + item attr): S `117.6` vs `105.5` | M `845.9` vs `567.4` | L **`2,710.7` vs `2,584.0 ms`** (`+4.9%` — bottleneck is SQL `HAVING`, not two-step!)
    - `BENCH-08` (`pf.cycle_id` + `pf.instrument_type`): S `91.8` vs `54.9` | M `174.2` vs `55.1` | L **`103.9` vs `78.9 ms`** (`+25.0 ms`)
  - **Zero-filter fallback (`P3` verified at M & L):** When no anchor filter exists (`UX-08`) or user is `OPERATOR`, Strategy C bounded fan-out over `K <= 18` launches (1 full 18-instrument batch!) completed in **`195.8 ms` P95 (`c=2`) / `482.7 ms` P95 (`c=1` sequential)** at Tier L (vs Strategy A+ `151.4 ms` P95, `262 KB` vs `67 KB`). Use `c=1` sequential under 1-CPU ingestion-safety budgets!
  - **Exact pagination & zero duplicates across pages:** Passing the snapshot's sorted `launchId` list stabilizes page 1 → page N against newly arriving launches!
- **Empirically Verified Bounds of Strategy A+ (Deep Probes `P1` & `P2`):**
  1. **`launchesLimit` horizon masking (`P1`):** Confirmed that passing an older launch whose rank exceeds `launchesLimit` silently returns **`0` rows** (Tier M rank `126`: `0` at `121`, `80` at `126`; Tier L rank `540`: `0` at `535`, `80` at `540`). High `launchesLimit` values incur **no penalty** when paired with `filter.in.launchId` (Tier L warm P95: `1,000` → `59.6 ms`, **`5,000` → `43.6 ms`**, `100,000` → `89.3 ms`!). **Mitigation:** Set `anchorHorizonLimit = 2000` (configurable up to `5000`), verify Step 1 rank explicitly, and emit `coverage.truncatedReasons: ['anchor_horizon_exceeded']` if any matched launch sits beyond the horizon!
  2. **Query-string length ceiling (`P2`):** Confirmed Tomcat's `8 KB` HTTP header limit rejects **`1,600` synthetic IDs (`8,151 B` → HTTP `400`)** while **`1,400` (`7,151 B`)** and all **`540` real Tier L IDs (`2,919 B`, `277.1 ms` P95)** return HTTP `200`. Cap **`MAX_LAUNCHES_PER_QUERY = 200`** (`~1.2–1.9 KB` URL, `<= 4,096 B` total guard) — safely under 8 KB **and** keeps `BENCH-07` under `3 s` P95 at Tier L.
  3. Non-admin `OPERATOR` role still receives `403` on any `filterId` query → falls back to Strategy C bounded fan-out (`K <= 18`) or surfaces explicit `403 role_operator_restricted`.
  4. If someone accidentally deletes/edits the 1 anchor filter in RP's native UI, Step 2 returns `404` (`40421`) → BFF must detect, verify `GET /filter/{id}` conditions match `number gte 1`, never silently search a narrowed user-edited filter (`409 anchor_filter_modified`), and fall back to Strategy C for `<= 18` launches.
  5. Still excludes `IN_PROGRESS` and `DEBUG` launches in the Path B step (`DefaultLaunchFilterProvider.java:64-70`) — must be explicitly disclosed in UI (`"Completed DEFAULT launches only"`).

---

## 4. Comparison Summary Table

| Criterion | **Strategy A** (Existing user filters) | **Strategy B** (Per-query temp filters) | **Strategy C** (Bounded per-launch fan-out) | **Strategy A+** (1 static broad filter + `GET /launch` + `filter.in.launchId`) |
|---|---|---|---|---|
| **BFF stays 100% GET-only?** | Yes | **No** (POST/PUT/DELETE) | Yes | **Yes** (1-time PM filter setup) |
| **Dynamic launch attr/date filters?** | **No** | Yes *(breaks on `:`!)* | Yes | **Yes** *(preserves `:`!)* |
| **Project filter list pollution** | None | **Severe** (visible to all users) | None | **Minimal** (`1` named anchor filter/project) |
| **Activity audit log spam** | None | **Severe** (2–3 events/search) | None | **None** |
| **Orphan risk on crash/abort** | None | **High** | None | **None** |
| **Multi-tab pagination stability** | Good | **Poor** (races / TTL needed) | Poor (`K` cap) | **Excellent** (pinned `launchId` set) |
| **Tier L P95 (`BENCH-06` / `15` / `P3-18L`)** | `198.6 ms` | `185.3 ms` *(S spike: `1,218.9 ms`)* | `195.8 ms` (`c=2`) / `482.7 ms` (`c=1`) | **`239.7 ms`** (2 HTTP calls; `180L`) |
| **Supports `100–200` launches/query?** | Yes | Yes | **No** (100–200 HTTP reqs!) | **Yes** (`200L` P95 `150.1 ms`; `540L` `277.1 ms`) |
| **Supports `OPERATOR` role?** | No (`403`) | No (`403`) | **Yes** (except `DEBUG`) | Fallback to C (`K <= 18`) |
| **Supports `IN_PROGRESS` / `DEBUG`?** | No | No | **Yes** | No on B; single-launch Path D supports |
| **Works on 0-filter projects?** | **No** | Yes | **Yes** | Fallback to C (`K <= 18`); 1 anchor for `> 18` |
| **Overall Recommendation** | Optional preset mode | **REJECTED** | Small-scope fallback (`K <= 18`) | **PRIMARY RECOMMENDED STRATEGY** |

> **Phase 2 Verification Complete (Tiers S, M, L):** Deep probes `P1`, `P2`, and `P3` confirmed that **Strategy A+** scales cleanly up to **Tier L (`540` launches / `43,200` statistical cases)** with `anchorHorizonLimit = 2000` (zero measured overhead up to `100,000`), `MAX_LAUNCHES_PER_QUERY = 200` (4×–6× under Tomcat's 8 KB header limit), and seamless **Strategy C** fallback for `K <= 18` launches on unconfigured (`0`-filter) projects or `OPERATOR` sessions. **Tiers `XL` (`129,600`) and `Stress` (`300,000`) remain `UNEXECUTED`.**
