# ReportPortal 5.15.6 API Feasibility Report — Find Test Executions

> **Status:** Phase 2 Complete (Source-Verified + Live-Verified on `rp-2607` & `qi-fte-poc` Tiers **S, M, and L**)  
> **Owner:** Agent B — Senior Backend / Full-stack Engineer  
> **Upstream Repositories Verified:**
> - `reportportal/service-api` — release `5.15.6`, branch `rc/5.15.6`, exact commit **`5a23b218c5919b10717bbceef959804894f5d06e`** (`GET /api/info` live-confirmed)
> - `reportportal/commons-dao` — tag `5.15.8` (tag object `462927dd2ec7a15a1b8abab76272fd8c42796170`), exact commit **`8f8d4a7989b6fe839d205b3994f24e0057be4029`** (pinned in `service-api/build.gradle:114` as `com.github.reportportal:commons-dao:5.15.8`)
> - Database: `postgres:18.6` (`reportportal-postgresql-0`, limits `1 CPU`, `1 GiB` RAM) | API pod: `reportportal-api` (`1 CPU`, `2 GiB` RAM)
>
> **Evidence Index:**
> - Sanitized read-only & lifecycle API captures (`42` files): `engineering/evidence/sanitized-api-responses/`
> - Benchmark metrics (`BENCH-01..20`, **Tiers S [`1,440`], M [`10,080`], L [`43,200`]**): `engineering/evidence/benchmark-results.json`
> - Deep probes (`P1..P5`, **Tiers M & L**): `engineering/evidence/deep-probes-results.json`
> - Physical identity reconciliation (**Tiers S, M, L** — 100.00% exact): `engineering/evidence/correctness-results.json`
> - **Unexecuted tiers:** `XL` (`129,600`) and `Stress` (`300,000`) — **NOT executed and NOT claimed passed**.

---

## 1. Executive Verdict (`CONDITIONAL GO` through Tier L)

1. **Path A (`GET /api/v1/{project}/item/search`) is NOT sufficient** for primary cross-launch discovery journeys: it is prefix-only (`>= 3` chars), mutually exclusive between `name` and single `compositeAttribute` (silently ignoring `name` when `compositeAttribute` is present), ignores launch attributes/time ranges/`testCaseId`, clamps `page.size` to **`10`**, rejects offsets `> 300` (max ~310 items), returns **no `totalElements`**, hardcodes `type = 'STEP'`, includes `DEBUG` and `IN_PROGRESS` launches, and throws HTTP `500` on camelCase `page.sort=startTime,DESC`.
2. **Path B (`GET /api/v1/{project}/item?filterId=...`) and Path C (`GET /api/v1/{project}/item/v2?providerType=filter`) share the exact same underlying query** (`DefaultLaunchFilterProvider` → `testItemRepository.findByFilter(...)`) and **ARE functionally capable** of rich cross-launch filtering, exact pagination totals, and deterministic multi-key sorting (`startTime,DESC&id,DESC`) — **with 6 mandatory caveats** (Saved Filter dependency, `OPERATOR` role `403`, exclusion of `IN_PROGRESS` & `DEBUG` launches, 32-bit `testCaseId` hash collisions, `compositeAttribute` mixing launch + item attributes, and `FilterCriteriaResolver` dropping repeated identical filter param keys).
3. **Strategy A+ (`GET /launch` + 1 static broad anchor `filterId` + `filter.in.launchId`) verified across S, M, and L!** Combining one permanent broad anchor Saved Filter (`number >= 1`) with `GET /api/v1/{project}/launch` (dynamic launch attributes/time/name filtering, preserving colon-containing values!) and `GET /api/v1/{project}/item?filterId={anchorId}&launchesLimit={horizon}&filter.in.launchId={ids}` achieves **100% dynamic launch + item filtering with ZERO per-query Saved Filter writes** — adding only `~2–41 ms` overhead vs a dedicated Saved Filter on `BENCH-06` (`198.6` vs `239.7 ms` P95 at Tier L) and `~4.9%` on `BENCH-07` (`2,584.0` vs `2,710.7 ms` P95 at Tier L). Zero-filter fallback **Path D** covers up to `K <= 18` launches cleanly (`195.8 ms` `c=2` / `482.7 ms` `c=1` P95 at Tier L).
4. **Path E (`GET /api/v1/{project}/item/statistics?providerType=filter`) has a CRITICAL UPSTREAM DEFECT & SECURITY LEAK:** It parses `filterId` and **discards it completely**, calling `accumulateStatisticsByFilter(filter)` without `filterId`, `launchesLimit`, or **`projectId`**, leaking aggregated execution/defect counts **across ALL projects in PostgreSQL** (`27,611` pre-seed → `29,071` Tier S → `37,701` Tier M → **`70,821` Tier L**!). **STRICTLY FORBIDDEN** for production use.
5. **Confirmed Tier L Concurrency & Ingestion Guardrails (`P5` & `BENCH-07`):**
   - **`P5` Ingestion Contention at Tier L (`1 CPU` API / `1 CPU` PG, 80-item ingestion):** Paced **`c=1` (`1 rps`)** caused **`6.40%`** throughput drop (**PASS** vs `≤ 10%` target); paced **`c=2` (`2 rps`)** caused **`27.15%`** drop (**FAIL**); unthrottled **`c=5`** collapsed throughput by **`92.36%`** (`1.422 s → 18.602 s`). Default BFF semaphore **must be `MAX_CONCURRENT_SEARCHES = 1`** on 1-CPU DBs, with explicit submission only!
   - **`BENCH-07` (`compositeAttribute` `HAVING`) scaled super-linearly:** `117.6 ms` (S, 6L) → `845.9 ms` (M, 42L) → **`2,710.7 ms` P95 (L, 180L)**. Bounding `MAX_LAUNCHES_PER_QUERY <= 200` keeps it under `3 s` at Tier L while avoiding Tomcat's verified `8 KB` URL cap (`1,400` synth IDs = `200`, `1,600` = `400`).

---

## 2. Detailed Upstream Source & Runtime Findings

Every material finding below follows Section 16's required 6-part citation format: repository, exact version/commit, file & line range, runtime experiment, observed result, and remaining uncertainty.

### F-01 — Path A (`GET /item/search`): Mutually Exclusive Name vs Attribute, Prefix-Only, Size 10, Offset 300, No Totals

- **Repository / Version / Commit:**
  - `reportportal/service-api@5.15.6` (`5a23b218c5919b10717bbceef959804894f5d06e`)
  - `reportportal/commons-dao@5.15.8` (`8f8d4a7989b6fe839d205b3994f24e0057be4029`)
- **File & Line Ranges:**
  - `TestItemController.java:536-549` (accepts ONLY `filter.swt.name`, `filter.has.compositeAttribute`, `filter.in.status`, `Pageable`)
  - `TestCaseSearchHandler.java:38-59` (`if (hasText(attribute))` completely skips `searchByName`; returns Spring Data `Slice` with `PageMetadata(page, size, hasNext)` — no `totalElements` / `totalPages`)
  - `TestCaseSearchHandler.java:71-89` (`attribute.split(":")` takes `[0]` and `[1]`, silently dropping text after a 2nd colon)
  - `TestCaseSearchHandler.java:95-113` (clamps `pageSize` to `CUT_DEFAULT_PAGE_SIZE = 10`; rejects `offset > CUT_DEFAULT_OFFSET = 300`; rejects missing params; rejects `namePart.length() < 3`)
  - `PagingHandlerMethodArgumentResolver.java:46-47` (`CUT_DEFAULT_PAGE_SIZE = 10`, `CUT_DEFAULT_OFFSET = 300`)
  - `TestItemRepository.java:79-180` (6 native SQL queries: hardcodes `ti.has_children = false AND ti.has_stats = true AND ti.retry_of IS NULL AND ti.type = 'STEP'`, `lower(ti.name) LIKE :name%`, `ia.item_id` only, NO `l.mode` filter, NO `l.status` filter, `@QueryHint("javax.persistence.query.timeout", "10000")`)
- **Runtime Experiments:**
  - `clearing` & `qi-ui-stress-validation` read-only GETs (`pathA_01` through `pathA_11` in `sanitized-api-responses/`), plus `qi-fte-poc` Tier S `BENCH-20` & `debugModeLaunchIsolation`.
- **Observed Results:**
  - No params → HTTP `400` (`errorCode: 40016`).
  - 2-char prefix → HTTP `400` (`"must contain more than 2 symbols"`).
  - `filter.cnt.name` → HTTP `400` (parameter ignored).
  - `page.size=50` → HTTP `200`, silently clamped to `page: { number: 1, size: 10, hasNext: true }`.
  - Mid-string substring → HTTP `200`, `0` rows returned; uppercase prefix → matched (`lower(ti.name)` case-insensitive).
  - `page.page=31&page.size=10` (offset 300) → HTTP `200`; `page.page=32&page.size=10` (offset 310) → HTTP `400` (`"Total amount must be lower or equals than 300"`).
  - `filter.has.compositeAttribute=layer:batch` + `filter.swt.name=ZZZZ_IMPOSSIBLE_999` → HTTP `200`, **5 rows returned** (proves `name` is silently dropped!).
  - Launch attribute `pf.env:sit` → `0` rows; comma-separated `layer:batch,priority:p2` → `0` rows.
  - `page.sort=startTime,DESC` (camelCase) → **HTTP `500`** (`JDBC exception executing SQL`); `page.sort=start_time,DESC` (snake_case) → HTTP `200` (`29.1 ms`).
  - `qi-fte-poc` DEBUG launch `D000` (`#4302`): Path A returned **`10` items** (leaks `DEBUG` launches!).
  - Latency (`BENCH-20`, Tier S): `cold=31.50 ms`, `warm P50=14.77 ms`, `warm P95=16.91 ms` (10 rows, `9,257 B`).
- **Remaining Uncertainty:** Whether Hibernate 6 in Spring Boot `3.5.16` honors the legacy `javax.persistence.query.timeout` hint (vs `jakarta.persistence.query.timeout`) under a genuine `>10 s` query was not triggered at Tier S; Tier M/L may reveal if PostgreSQL lacks a `lower(name) text_pattern_ops` index.

### F-02 — Path B (`GET /item?filterId=...`) & Path C (`GET /item/v2?providerType=filter`): Equivalent Engine, Mandatory `filterId` + `launchesLimit > 0`

- **Repository / Version / Commit:** `service-api@5.15.6` (`5a23b218…`), `commons-dao@5.15.8` (`8f8d4a79…`)
- **File & Line Ranges:**
  - Path B: `TestItemController.java:244-265`, `GetTestItemHandlerImpl.java:144-172, 222-240`
  - Path C: `TestItemController.java:268-284`, `GetTestItemHandlerImpl.java:175-198`, `FilterDataProviderImpl.java:75-105`
  - Shared launch filter builder: `DefaultLaunchFilterProvider.java:47-95`
  - Shared repository query: `TestItemRepositoryCustomImpl.java:226-258` (builds `launchesTable` subquery via `QueryUtils.createQueryBuilderWithLatestLaunchesOption`, joins `TEST_ITEM.LAUNCH_ID = launches.id`, executes page fetch + `dsl.fetchCount(...)` via `PageableExecutionUtils.getPage`)
  - Latest grouping: `QueryUtils.java:45-65` (`isLatest=true` applies `SELECT DISTINCT ON (launch.name) ... ORDER BY launch.name, launch.number DESC` — NEVER safe for general cross-launch search because it hides prior runs sharing a launch name!)
- **Runtime Experiments:**
  - `pathB_01`..`pathB_09`, `pathC_01`..`pathC_04` on `clearing`; `BENCH-01..20` on `qi-fte-poc` Tier S.
- **Observed Results:**
  - `GET /item` with neither `filter.eq.launchId` nor `filterId` (including `filter.in.launchId` alone!) → HTTP `400` (`"Neither launch nor filter id specified."`).
  - `launchesLimit=0` → HTTP `400` (`"Launches limit should be greater than 0"`). Path C requires explicit `launchesLimit` query param (no default `0`).
  - Both Path B (`filterId=9&launchesLimit=10`) and Path C (`providerType=filter&filterId=9&launchesLimit=10`) returned **identical** `totalElements: 192, totalPages: 4` on `clearing` and `totalElements: 90, payload: 52,526 B` on `qi-fte-poc` Tier S (`BENCH-20`).
  - Cross-project `filterId` reuse (`qi-fte-poc` filter on `clearing`) → HTTP `404` (`errorCode: 40421`, `USER_FILTER_NOT_FOUND_IN_PROJECT`).
  - Minor upstream quirk at `TestItemController.java:277-279`: Path C has a hardcoded check `if ("libg-140".equalsIgnoreCase(projectName)) return null;` (no effect on normal projects; Path B lacks it).
  - Path B & C both hardcode `launch.status != 'IN_PROGRESS'` (`DefaultLaunchFilterProvider.java:64-68`) and `launch.mode = 'DEFAULT'` (`L69-70`). `INTERRUPTED` launches (`L0017`, `#4300`) **ARE** included (`4/4` `INTERRUPTED` items returned). `DEBUG` launch (`D000`, `#4302`) returned **`0`** rows.
  - Note: In `BENCH-20` Tier S, Path C showed a higher warm P95 (`314.36 ms`, P50 `94.71 ms`) than Path B (`53.38 ms`, P50 `38.03 ms`) despite identical repository SQL — likely GC/CPU jitter immediately after `BENCH-16`/`17` (`n=7` warm samples); re-verify at Tier M/L.
- **Remaining Uncertainty:** Tiers M (`10,080`) and L (`43,200`) are now verified (`BENCH-20`: Path B `138.5` / `283.0 ms` vs Path C `122.7` / `258.3 ms` P95 — confirming identical engine performance!). `dsl.fetchCount()` cost at **Tier XL (`129,600`) and Stress (`300,000`)** remains **unexecuted**.

### F-03 — Two-Step Hybrid (`filterId` + `filter.in.launchId`) Avoids Per-Query Saved Filter Creation

- **Repository / Version / Commit:** `service-api@5.15.6` (`5a23b218…`), `commons-dao@5.15.8` (`8f8d4a79…`)
- **File & Line Ranges:**
  - `GetTestItemHandlerImpl.java:152-155, 222-240` (passes caller's `@FilterFor(TestItem.class)` verbatim alongside `launchesTable`)
  - `FilterTarget.java:734-735` (`CRITERIA_LAUNCH_ID` mapped to `TEST_ITEM.LAUNCH_ID`, `Long.class`, allows `Condition.IN`)
  - `Condition.java:239-262` (`IN` parses comma-separated IDs)
- **Runtime Experiments:**
  - `clearing`: `pathB_05_filterId_plus_in_launchId.json` (`filterId=9&launchesLimit=100&filter.in.launchId=4229,4235`).
  - `qi-fte-poc` Tier S: `BENCH-06_two_step_in_launchId`, `BENCH-07_two_step_in_launchId`, `BENCH-08_two_step_in_launchId`.
- **Observed Results:**
  - `clearing`: HTTP `200`, `totalElements: 38`, returned items strictly from launches `[4229, 4235]`.
  - `qi-fte-poc` Tier S (exact same `totalElements` as dedicated Saved Filter on all 3 benchmarks!):
    - `BENCH-06` (`pf.env:sit` + name `position`, `36` hits): dedicated filter `47.78 ms` P95 vs two-step **`63.93 ms` P95** (`+16.15 ms`).
    - `BENCH-07` (`pf.env:sit` + `component:margin-calc`, `59` hits): dedicated filter `105.50 ms` P95 vs two-step **`117.62 ms` P95** (`+12.12 ms`).
    - `BENCH-08` (`pf.cycle_id` + `pf.instrument_type`, `83` raw hits): dedicated filter `54.93 ms` P95 vs two-step **`91.83 ms` P95** (`+36.90 ms`).
  - Colon-containing attribute (`pf.ref:batch:2026:01`) matched **`1/1`** launch on `GET /launch`, avoiding Saved Filter's colon truncation bug (`F-07`)!
- **Remaining Uncertainty:** URL ceiling is now empirically verified (`P2`): `1,400` synthetic IDs (`7,151 B`) = HTTP `200`, **`1,600` (`8,151 B`) = HTTP `400`** (Tomcat `8 KB` header limit); all `540` real Tier L IDs (`2,919 B`) returned `200` in `277.1 ms` P95. Capping BFF `MAX_LAUNCHES_PER_QUERY = 200` (`~1.2–1.9 KB`, hard URL guard `<= 4,096 B`) leaves ample margin for long production JWTs. Tier XL (`1,620` launches) remains unexecuted.

### F-04 — Path E (`GET /item/statistics?providerType=filter`): CRITICAL Upstream Cross-Project Data Leak & Filter Ignore Bug

- **Repository / Version / Commit:** `service-api@5.15.6` (`5a23b218…`), `commons-dao@5.15.8` (`8f8d4a79…`)
- **File & Line Ranges:**
  - `TestItemController.java:287-298`
  - `FilterDataProviderImpl.java:62-72`: parses `filterId` via `ControllerUtils::safeParseLong` to verify it is numeric, **throws away the return value**, NEVER calls `filterRepository.findByIdAndProjectId(...)`, NEVER invokes `DefaultLaunchFilterProvider`, and directly executes `return testItemRepository.accumulateStatisticsByFilter(filter);`
  - `TestItemRepositoryCustomImpl.java:161-180`: builds `WITH filtered AS (...) SELECT sum(s_counter), name FROM statistics ...` using ONLY URL query parameters (`filter`) — **ZERO `project_id` predicate!**
- **Runtime Experiments:**
  - `pathE_01`..`pathE_04` on `clearing` & empty `qi-fte-poc`; `BENCH-14` on Tier S `qi-fte-poc`.
- **Observed Results:**
  - Before seeding `qi-fte-poc` (`0` launches):
    - `clearing` with real `filterId=9&launchesLimit=1`: HTTP `200`, `executions.total = 27,611`
    - `clearing` with **fake** `filterId=999999&launchesLimit=1`: HTTP `200`, `executions.total = 27,611`
    - **Empty `qi-fte-poc` (`0` launches)** with fake `filterId=999999`: HTTP `200`, **`executions.total = 27,611`** (failed `4,466`, passed `23,116`, skipped `29`, plus custom defect subtype locators `si_qe3uv7i7qsmd`, `pb_1iupyg844...` from other projects!)
  - After seeding `qi-fte-poc` Tier S (`BENCH-14`):
    - Path B list (`cyc_fid`, `launchesLimit=1`): `totalElements = 83` (single launch `L0000` = `80` leaves + `3` empty containers)
    - Path E `providerType=launch&launchId=4301`: `executions.total = 80` (**accurate** for single launch)
    - Path E `providerType=filter` (real `cyc_fid` AND fake `999999`): **`executions.total = 29,071`** (`27,611 + 1,460`, ignoring filter, limit, AND project!)
- **Remaining Uncertainty:** None — defect is 100% deterministic. **Action:** `GET /item/statistics?providerType=filter` is **banned**; do NOT expose dynamic cross-launch status/defect facet totals derived from Path E!

### F-05 — `filter.eq.testCaseId` Uses 32-bit Java `String::hashCode` (Confirmed False Positives!)

- **Repository / Version / Commit:** `commons-dao@5.15.8` (`8f8d4a79…`)
- **File & Line Ranges:** `FilterTarget.java:592-594`:
  ```java
  new CriteriaHolderBuilder().newBuilder(CRITERIA_TEST_CASE_ID, TEST_ITEM.TEST_CASE_HASH, String.class)
      .withValueConverter(String::hashCode)
      .withAllowedConditions(Condition.EQUALS, Condition.NOT_EQUALS).get()
  ```
- **Runtime Experiments:**
  - `pathB_08_filterId_cnt_testCaseId_400.json` (`clearing`)
  - `qi-fte-poc` Tier S `BENCH-13`: seeded `TC-COL-FB` and `TC-COL-Ea` (both hash to `-1716730521`), queried `filter.eq.testCaseId=TC-COL-FB`.
- **Observed Results:**
  - `filter.cnt.testCaseId=TC` → HTTP `400` (`errorCode: 40011`, `"Condition 'cnt' is not allowed for filter 'testCaseId'"`).
  - `filter.eq.testCaseId=TC-COL-FB` → HTTP `200`, returned **BOTH `["TC-COL-Ea", "TC-COL-FB"]`** (`hashCollisionFalsePositiveConfirmed: true`)!
- **Remaining Uncertainty:** None. BFF **must** post-filter returned rows by exact `item.testCaseId === requestedValue`, and must disclose/adjust `totalElements` whenever a collision row is dropped on a fetched page (for multi-page results with a hash collision, exact total across unfetched pages is unknown unless all pages are checked!).

### F-06 — `filter.has.compositeAttribute` on `TestItem` Mixes Launch + Item Attributes in `HAVING`

- **Repository / Version / Commit:** `commons-dao@5.15.8` (`8f8d4a79…`)
- **File & Line Ranges:** `FilterTarget.java:793-819` (concatenates 6 `array_agg` expressions across BOTH `LAUNCH_ATTRIBUTE` and `ITEM_ATTRIBUTE` where `system = false`); `QueryBuilder.java:83-98` (forces `HAS`/`ANY` into SQL `HAVING` after `GROUP BY`).
- **Runtime Experiments:**
  - `clearing`: `filter.has.compositeAttribute=pf.env:sit` returned `410` items even though `pf.env` is strictly a launch attribute.
  - `qi-fte-poc` Tier S `compositeAttributeOverlapLaunchVsItem`: inside `pf.env:sit` launches (`env_fid`), `filter.has.compositeAttribute=pf.env:uat` returned `1` item (`L0000` idx `17`, which holds `pf.env:uat` as an item attribute!).
  - `tagOnlyAttributeOnItem`: `filter.has.compositeAttribute=smoke-tag-only` returned `1/1`.
- **Remaining Uncertainty:** Measured across S, M, and L (`BENCH-07`): `105.5 / 117.6 ms` (S, 6L) → `567.4 / 845.9 ms` (M, 42L) → **`2,584.0 / 2,710.7 ms` P95 (L, 180L)** — confirming steep super-linear scaling of `array_agg` `HAVING`! Scaling on dense launches (`500–2,000` cases/launch) and Tier XL (`129,600` cases) remains unexecuted.

### F-07 — Saved Filter Value Truncation on Colons (`:`) & Project-Wide Visibility

- **Repository / Version / Commit:** `service-api@5.15.6` (`5a23b218…`)
- **File & Line Ranges:**
  - `UpdateUserFilterHandlerImpl.java:239-277` (`cutAttributeToLength` splits on `:` and keeps ONLY `[0]` + `:` + `[1]`!)
  - `UpdateUserFilterHandlerImpl.java:82-88, 94-97, 149-152` & `DeleteUserFilterHandlerImpl.java:64-65` (project-wide unique filter name; publishes `FilterCreatedEvent` / `FilterUpdatedEvent` / `FilterDeletedEvent` to `MessageBus` activity stream)
  - `GetUserFilterHandlerImpl.java:75-78` (returns all project filters via `ProjectFilter.of(filter, projectId)` — **no private owner-only visibility flag**)
- **Runtime Experiments:** `saved_filter_lifecycle_qi_fte_poc.json` (disposable filter `id: 12` on `qi-fte-poc`, deleted cleanly afterwards).
- **Observed Results:**
  - `PUT` condition `pf.note:foo:bar:baz` stored as **`pf.note:foo`** (silently dropped `:bar:baz`!).
  - Duplicate name → HTTP `409` (`errorCode: 4098`).
  - `GET /filter/12` returned `{ owner: "nick", locked: false, id: 12, ... }` with no `share` flag (visible to all project members).
- **Remaining Uncertainty:** None.

### F-08 — Non-Admin `OPERATOR` Role Blocked from `filterId` Queries

- **Repository / Version / Commit:** `service-api@5.15.6` (`5a23b218…`), `commons-dao@5.15.8` (`8f8d4a79…`)
- **File & Line Ranges:**
  - `GetTestItemHandlerImpl.java:214-220` (`if (userRole != ADMINISTRATOR) expect(projectRole == OPERATOR, false).verify(ACCESS_DENIED)`)
  - `FilterDataProviderImpl.java:107-111` (identical check on Path C & Path E)
  - `ProjectRole.java:25-30` (`OPERATOR(0)`, `CUSTOMER(1)`, `MEMBER(2)`, `PROJECT_MANAGER(3)`)
  - `UserFilterController.java:67` (`@PreAuthorize(ASSIGNED_TO_PROJECT)` — all roles, **including `OPERATOR`**, can hit `/filter` CRUD, yet `OPERATOR` is blocked from querying `/item?filterId=...`!)
  - `ReportPortalPermissionEvaluator.java:77-80` & `ProjectExtractor.java:74-76, 117-133` (`ADMINISTRATOR` bypasses `assignedProjects` natively!)
- **Runtime Experiments:** Direct `OPERATOR` token **not** tested live because sandbox user `nick` holds `userRole: ADMINISTRATOR` (documented in `SECURITY_REVIEW.md` caveat). BFF fail-closed `ADMIN_SEE_ALL_PROJECTS=false` **was** live-verified (`superadmin_personal` → HTTP `403`).
- **Remaining Uncertainty:** Live HTTP response code/body for an actual `OPERATOR` or `CUSTOMER` non-admin account was not executed (requires a non-admin test user if Lead Agent later approves).

### F-09 — Empty Containers & `filter.eq.statistics$executions$total=1` & Missing `hasRetries` JSON Field

- **Repository / Version / Commit:** `service-api@5.15.6` (`5a23b218…`), `commons-dao@5.15.8` (`8f8d4a79…`)
- **File & Line Ranges:** `StartTestItemHandlerImpl.java:141-143` (sets `treeParent.hasChildren = true` ONLY when child has `hasStats == true`); `QueryBuilder.java:69-79, 96` (`statistics` filter runs via `LEFT OUTER JOIN statistics` + `HAVING`).
- **Runtime Experiments:** `qi-fte-poc` Tier S `fullIdentityReconciliation`, `BENCH-01` vs `BENCH-01_with_stat_total_eq_1`, `emptyTestTypeContainerBehavior`.
- **Observed Results:**
  - Childless `SUITE` (1) and childless `TEST` finished `PASSED` (2) in `L0000` were persisted with `hasStats: true, hasChildren: false, statistics: { executions: {}, defects: {} }`.
  - Without `filter.eq.statistics$executions$total=1`: `totalElements = 1,443` (`3` empty containers leaked!). Latency: `cold=88.77 ms`, `warm P50=51.91 ms`, `warm P95=60.87 ms`.
  - **With** `filter.eq.statistics$executions$total=1`: `totalElements = 1,440` (S), `10,080` (M), **`43,200` (L)** (**100.00% exact match to manifest!**). Verified `P4` warm P95 overhead at Tier L: unfiltered `202.2 → 358.3 ms` (`+156.1 ms`); `cnt.name` filtered `242.9 → 339.5 ms` (`+96.6 ms`) — always keep enabled!
  - Retried leaf `TC-CORE-001` (`#51762` / `L0000`): returned as **1** statistical leaf with `retries: [attempt1]` embedded, while `hasRetries` field is omitted (`null`/absent) in `TestItemResource` JSON!
  - Parent of `hasStats: false` hook + nested step (`#51782`): `hasChildren = false`, `hasNestedSteps = true`, `statistics.executions.total = 1`.

### F-10 — Pagination Limit (`MAX_PAGE_SIZE = 300000`) & Prohibited Sorts (`HTTP 500`)

- **Repository / Version / Commit:** `service-api@5.15.6` (`5a23b218…`), `commons-dao@5.15.8` (`8f8d4a79…`)
- **File & Line Ranges:** `PagingHandlerMethodArgumentResolver.java:48-49` (`DEFAULT_PAGE_SIZE = 50`, `MAX_PAGE_SIZE = 300000` despite Javadoc saying `300`); `FilterTarget.java:614-629, 654-666` (`endTime`, `duration`, `issueType` lack `withAggregateCriteria`).
- **Runtime Experiments:** `clearing` `page.size=500`; `qi-fte-poc` `BENCH-12`.
- **Observed Results:**
  - `page.size=500` returned HTTP `200` with `size: 500` (BFF MUST still enforce `<= 100` for search UI / `<= 300` max internally to protect memory!).
  - `BENCH-12` confirmed HTTP `200` for `startTime`, `name`, `id`, `status`, `type`; HTTP **`500`** for `duration`, `endTime`, `issueType`. Multi-key `startTime,DESC&id,DESC` was 100% deterministic across repeated calls and produced `0` duplicates across all `29` pages (`1,440` items).

### F-11 — Bonus Pre-Existing Finding: `GET /launch/mode?filter.eq.mode=DEBUG` Returns HTTP `400`

- **Observed Live on `qi-fte-poc` (2026-12-05):** `GET /api/v1/qi-fte-poc/launch/mode?filter.eq.mode=DEBUG` returns **HTTP `400`** (`errorCode: 40011`: `"Filters for 'mode' aren't applicable for project's launches."`), whereas `GET /api/v1/qi-fte-poc/launch/mode` (no `filter.eq.mode`) returns **HTTP `200`** with `DEBUG` launches.
- **Impact:** Existing `bff/src/rpClient.ts:327` (`q.set('filter.eq.mode', 'DEBUG')`) fails silently inside `bff/src/project/service.ts:300-303`. Logged as a discovery finding (production code untouched per contract).

### F-12 — Repeated Filter Query Param Silent Drop (`LFLT-02`), `LIKE` Escaping (`QRY-06`) & Auto-TI on `SKIPPED` (`IFLT-02`)

- **Repository / Version / Commit:**
  - `reportportal/service-api@5.15.6` (`5a23b218c5919b10717bbceef959804894f5d06e`)
  - `reportportal/commons-dao@5.15.8` (`8f8d4a7989b6fe839d205b3994f24e0057be4029`)
- **File & Line Ranges:**
  - `FilterCriteriaResolver.java:96, 102` (reads **only `parameter.getValue()[0]`** for each `filter.*` parameter key!)
  - `Condition.java:132` (`DSL.escape(value, '\\')` for `cnt` `ILIKE`), `Condition.java:618, 710` (hardcoded `,` `VALUES_SEPARATOR`)
- **Runtime Experiments:** `deep_probes.py` `P4` on `qi-fte-poc` at **Tier M (`126` launches)** and **Tier L (`540` launches)** (`evidence/deep-probes-results.json`).
- **Observed Results:**
  - **Repeated `filter.any.compositeAttribute`:** Single `any` (`sit`/`uat`) = `84` (M) / `360` (L); **repeated 2× `filter.any.compositeAttribute`** = **`84` (M) / `360` (L)** (2nd param silently ignored!); **`1 any + 1 has`** combined cleanly = **`77` (M) / `330` (L)**!
  - **`LIKE` wildcard escaping:** Probe launch (4 items incl. `100%` and `wildcard_check`): `filter.cnt.name=%` matched **`1/4`**; `filter.cnt.name=_` matched **`1/4`** (both escaped properly!).
  - **Auto-TI on `SKIPPED` (`PD-DI-05`):** `filter.in.issueType=ti001` returned **`['FAILED', 'SKIPPED']`**; adding `filter.in.status=FAILED` narrowed cleanly to **`['FAILED']`**.
  - **Item `compositeAttribute` inheritance (`IFLT-01`):** `filter.has.compositeAttribute=pf.instrument_type:EQ_CASH` (launch-only attr) leaked **`563` items (M) / `2,403` items (L)**.
- **Remaining Uncertainty:** None — deterministic upstream parser and SQL behavior.

---

## 3. Progressive S / M / L Benchmark Summary (`qi-fte-poc` — `1,440` → `10,080` → `43,200` Stat Cases)

> Full Cold / P50 / P95 / P99, sample counts, payload bytes, HTTP reqs, and `P1–P5` deep probes are in [`PERFORMANCE_BENCHMARK.md`](./PERFORMANCE_BENCHMARK.md) (`evidence/benchmark-results.json`, `evidence/deep-probes-results.json`).  
> **Unexecuted tiers:** **`XL` (`129,600`)** and **`Stress` (`300,000`)** were **NOT executed** and are **NOT claimed passed**.  
> **HTTP error rate:** `0.0%` across every single S, M, and L benchmark. **Reconciliation:** `100.00%` exact (`1,440`, `10,080`, `43,200`, `0` duplicates/missing/extra).

| Benchmark | Tier S (`18L / 1.4K`) Warm **P95** (ms) | Tier M (`126L / 10.1K`) Warm **P95** (ms) | Tier L (`540L / 43.2K`) Cold / P50 / **P95** (ms) | Notes (`L` hits / reqs) |
|---|---:|---:|---|---|
| `BENCH-01` (raw / **`+stat=1`**) | 60.9 / **130.9** | 313.4 / **113.7** | 441.7 / 304.7 / **404.1** (`+stat=1`) | `43,200` exact (`43,203` raw) |
| `BENCH-02` (unique / repeated) | 25.1 / 38.5 | 23.6 / 108.8 | **35.8** / **100.5** P95 | `1` / `540` hits |
| `BENCH-03` (EN `cnt` / CJK `cnt`) | 86.0 / 118.8 | 107.8 / 67.7 | **366.0** / **222.8** P95 | `2,700` / `540` hits |
| `BENCH-04` (`eq.testCaseId`) | 49.8 | 63.7 | 62.3 / 64.2 / **348.4** | `540` hits *(post-filter hash!)* |
| `BENCH-05` (`cnt.name` + `FAILED`) | 180.1 | 158.3 | 436.2 / 231.8 / **350.2** | `2,160` hits |
| `BENCH-06` (filter / **A+ 2-step**) | 47.8 / **63.9** | 212.8 / **215.2** | 198.6 / **239.7** P95 | `1,080` hits (`180` `sit` launches) |
| `BENCH-07` (filter / **A+ 2-step**) | 105.5 / **117.6** | 567.4 / **845.9** | 2,584.0 / **2,710.7** P95 | **Super-linear `HAVING`!** (`1,777` hits) |
| `BENCH-08` (filter / **A+ 2-step**) | 54.9 / **91.8** | 55.1 / **174.2** | 78.9 / **103.9** P95 | `83` raw hits (`1` launch) |
| `BENCH-09` (p1 / p2) | 45.6 / 44.4 | 107.8 / 82.7 | **306.6** / **228.7** P95 | `35,100` `PASSED` hits |
| `BENCH-10` (zero-result) | 17.2 | 40.2 | 78.4 / 73.1 / **92.9** | `0` hits (`77 B`) |
| `BENCH-11` (mid / last page) | 72.5 / 82.3 | 90.3 / 40.5 | **143.5** / **52.9** P95 | `p432` / `p865` |
| `BENCH-14` Path E global leak | `29,071` | `37,701` | **`70,821`** (vs `80` real!) | **BANNED** |
| `BENCH-15` Saved Filter CRUD | **1,218.9*** | 170.7 | 198.4 / 164.9 / **185.3** | *S had 1 `DELETE` tail spike |
| `BENCH-16` (`c=1/5/10/20`) | 189 / 664 / 784 / 1,672 | 112 / 623 / 1,396 / 3,539 | **253 / 1,032 / 3,607 / 13,515** | Peak `5.32 RPS` at `c=5` (1 CPU) |
| `P5` Ingest drop (`c=1` / `c=2` / `c=5`) | — *(stress `83.1%`)* | warmup / warmup / `77.1%` | **`6.4%` / `27.2%` / `92.4%`** | **Cap BFF concurrency at `c=1`!** |
| `BENCH-20` (A / B / C / D-18L) | 16.9 / 53.4 / 314.4 / 276.0 | 24.3 / 138.5 / 122.7 / 422.5 | **33.7 / 283.0 / 258.3 / 384.9** | Path B ≈ Path C identically |
| **`P2` `in.launchId` URL cap** | — | `1,400`=`200` / `1,600`=`400` | `540` real IDs = **`277.1 ms`**, `1,600` synth = **`400`** | Tomcat `8 KB` header cap |
| **`P1` `launchesLimit` horizon** | — | rank 126: `0` at 121 / `80` at 126 | rank 540: **`0` at 535 / `80` at 540** | `limit=5000` P95 **`43.6 ms`** |
