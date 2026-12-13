# ReportPortal 5.15.6 API Capability Matrix — Find Test Executions

> **Status:** Phase 2 Complete (Source-Verified + Live-Verified on `rp-2607` & `qi-fte-poc` Tiers S/M/L)  
> **Owner:** Agent B — Senior Backend / Full-stack Engineer  
> **Target Deployment:** ReportPortal `26.0.7` (`reportportal/service-api:5.15.6` commit `5a23b218c5919b10717bbceef959804894f5d06e`; `reportportal/commons-dao:5.15.8` commit `8f8d4a7989b6fe839d205b3994f24e0057be4029`; `postgres:18.6`)

Legend: **Yes** = supported natively & verified | **Partial** = supported with strict caveats | **No** = rejected (`400`/`500`) or absent | **BROKEN** = upstream defect verified in source + live runtime

---

## 1. Candidate API Paths — Side-by-Side Comparison

| Capability / Dimension | **Path A** `GET /item/search` | **Path B** `GET /item?filterId=...` | **Path C** `GET /item/v2?providerType=filter` | **Path B/C Hybrid** (`1 static filterId` + `GET /launch` + `filter.in.launchId`) | **Path D** `GET /item?filter.eq.launchId={id}` (per-launch fan-out) | **Path E** `GET /item/statistics?providerType=filter` |
|---|---|---|---|---|---|---|
| **Upstream Controller & Handler** | `TestItemController.java:536-549` → `TestCaseSearchHandler.java:38-122` | `TestItemController.java:244-265` → `GetTestItemHandlerImpl.java:144-172, 222-240` | `TestItemController.java:268-284` → `FilterDataProviderImpl.java:75-105` | Same as Path B/C + `LaunchController.java:252-262` | `TestItemController.java:244-265` → `GetTestItemHandlerImpl.java:156-158` | `TestItemController.java:287-298` → `FilterDataProviderImpl.java:62-72` |
| **Requires Saved Filter?** | **No** | **Yes** (`filterId` + `launchesLimit > 0`) | **Yes** (`filterId` + `launchesLimit > 0`, explicit required) | **1 reusable broad filter** per project (zero per-query mutations!) | **No** | Parses `filterId` **then ignores it!** |
| **Cross-launch in 1 request?** | **Yes** (whole project) | **Yes** (up to `launchesLimit` launches) | **Yes** (up to `launchesLimit` launches) | **2 requests total** (`GET /launch` + `GET /item`) | **No** (`N` sequential requests for `N` launches) | **BROKEN** (sums ALL projects globally!) |
| **Scenario Name — Exact (`eq`)** | **No** (prefix only) | **Yes** (`filter.eq.name`) | **Yes** (`filter.eq.name`) | **Yes** (`filter.eq.name`) | **Yes** (`filter.eq.name`) | N/A (**BROKEN**) |
| **Scenario Name — Substring (`cnt`, case-insensitive)** | **No** (`filter.cnt.name` ignored → HTTP `400`) | **Yes** (`filter.cnt.name` → `ILIKE '%...%'`) | **Yes** (`filter.cnt.name` → `ILIKE '%...%'`) | **Yes** (`filter.cnt.name`) | **Yes** (`filter.cnt.name`) | N/A (**BROKEN**) |
| **Scenario Name — Prefix (`swt`, case-insensitive)** | **Yes** (`filter.swt.name`, **`>= 3` chars** required) | **No** (`Condition.java` has no `swt`; use `cnt`) | **No** (use `cnt`) | **No** (use `cnt`) | **No** (use `cnt`) | N/A |
| **Mixed EN / CJK (`zh-CN`/`zh-TW`) name search** | Partial (prefix only, `lower()`) | **Yes** (`ILIKE '%保證金%'`) | **Yes** | **Yes** | **Yes** | N/A |
| **Test Case ID — Exact (`eq`)** | **No** | **Partial** (`filter.eq.testCaseId` hashes via **32-bit `String::hashCode`** — MUST post-filter exact string!) | **Partial** (same 32-bit hash!) | **Partial** (same 32-bit hash — BFF post-filters!) | **Partial** (same 32-bit hash!) | N/A |
| **Test Case ID — Substring / IN (`cnt` / `in`)** | **No** | **No** (HTTP `400`, `errorCode 40011`) | **No** (HTTP `400`, `errorCode 40011`) | **No** (HTTP `400`) | **No** (HTTP `400`) | N/A |
| **Combine Name + Item Attribute** | **No — BROKEN UX** (`attribute` silently ignores `name`! `TestCaseSearchHandler.java:43-47`) | **Yes** (`AND`) | **Yes** (`AND`) | **Yes** (`AND`) | **Yes** (`AND`) | N/A |
| **Multiple Item Attributes (`AND` / `OR`)** | **No** (single `k:v` or bare `v` only; comma returns `0`) | **Partial** (`filter.has.compositeAttribute` = AND, `any` = OR, **but inherits Launch attributes too!** `FilterTarget.java:793-819`) | **Partial** (same launch+item mix) | **Partial** (same launch+item mix; BFF can post-check item-only) | **Partial** (same launch+item mix) | N/A |
| **Attribute value containing `:` (colon)** | **BROKEN** (`split(":")` drops 3rd+ segment; `TestCaseSearchHandler.java:74`) | **BROKEN inside Saved Filter** (`UpdateUserFilterHandlerImpl.java:259-277` truncates after 1st `:`) | **BROKEN inside Saved Filter** | **Yes on `GET /launch`** (no `cutAttributeToLength` truncation!) | **Yes** on query param | N/A |
| **Tag-only attribute (no key)** | **Yes** (`ia.key IS NULL AND ia.value = :v`) | **Yes** (`filter.has.compositeAttribute=tag`) | **Yes** | **Yes** | **Yes** | N/A |
| **Launch-level Attribute filter** | **No** (queries `ia.item_id` only; returns `0`) | **Yes** (inside Saved Filter `conditions`) | **Yes** (inside Saved Filter) | **Yes** (on Step 1 `GET /launch?filter.has.compositeAttribute=...`) | **Yes** (Step 1 `GET /launch`) | **BROKEN** (ignored!) |
| **Launch Time-Range (`startTime` / `endTime`)** | **No** | **Yes** (inside Saved Filter `btw`/`gte`/`lte`) | **Yes** | **Yes** (on Step 1 `GET /launch`) | **Yes** (Step 1 `GET /launch`) | **BROKEN** (ignored!) |
| **Launch Name filter** | **No** | **Yes** (inside Saved Filter) | **Yes** | **Yes** (on Step 1 `GET /launch?filter.cnt.name=...`) | **Yes** (Step 1 `GET /launch`) | **BROKEN** (ignored!) |
| **Item Status filter (`PASSED`/`FAILED`/`SKIPPED`/`INTERRUPTED`)** | **Yes** (`filter.in.status`) | **Yes** (`filter.eq.status` / `filter.in.status`) | **Yes** | **Yes** | **Yes** | N/A |
| **Defect type (`issueType` / `ticketId`)** | **No** | **Yes** (`filter.in.issueType`, `filter.has.ticketId`, `filter.cnt.issueComment`) | **Yes** | **Yes** | **Yes** | N/A |
| **Retry flag filter (`hasRetries`)** | **No** | **Yes** (`filter.eq.hasRetries=true/false`) | **Yes** | **Yes** | **Yes** | N/A |
| **Statistical Leaf enforcement** | **Partial** (`has_children=false AND has_stats=true AND retry_of IS NULL AND type='STEP'` — **excludes statistical `TEST` leaves**) | **Yes** (`filter.eq.hasStats=true&filter.eq.hasChildren=false&filter.eq.statistics$executions$total=1`) | **Yes** (same) | **Yes** (same) | **Yes** (same) | **No** |
| **Excludes Empty `SUITE` / `TEST` (`total: 0`)** | **Yes** (via `type='STEP'`) | **Only with** `filter.eq.statistics$executions$total=1` (or BFF post-filter) | Same as Path B | Same as Path B | Same as Path B | N/A |
| **Excludes Retried Prior Attempts** | **Yes** (`retry_of IS NULL`) | **Yes** (retries returned embedded in `retries[]`) | **Yes** | **Yes** | **Yes** | N/A |
| **`DEBUG` Mode Launches** | **INCLUDED** (no `l.mode` predicate!) | **EXCLUDED** (hardcoded `mode = DEFAULT`, `DefaultLaunchFilterProvider.java:69-70`) | **EXCLUDED** | **EXCLUDED** | **Yes** (if launchId is a `DEBUG` launch) | **INCLUDED (BROKEN)** |
| **`IN_PROGRESS` (Running) Launches** | **INCLUDED** (no `l.status` predicate!) | **EXCLUDED** (hardcoded `status != IN_PROGRESS`, `DefaultLaunchFilterProvider.java:64-68`) | **EXCLUDED** | **EXCLUDED** | **Yes** (if launchId is `IN_PROGRESS`) | **INCLUDED (BROKEN)** |
| **`INTERRUPTED` Launches (`DEFAULT` mode)** | **INCLUDED** | **INCLUDED** | **INCLUDED** | **INCLUDED** | **INCLUDED** | **INCLUDED (BROKEN)** |
| **Max `page.size`** | **10** (hard clamped from any larger value! `CUT_DEFAULT_PAGE_SIZE=10`) | `300,000` in source (`MAX_PAGE_SIZE=300000`, BFF caps `<= 100/300`) | Same as Path B | Same as Path B | Same as Path B | N/A (single summary) |
| **Max pagination offset** | **300** (page 32 at size 10 → HTTP `400`!) | `Integer.MAX_VALUE` (SQL `OFFSET` cost grows linearly!) | Same as Path B | Same as Path B | Same as Path B | N/A |
| **Exact `totalElements` / `totalPages`** | **No** (Spring `Slice`: `hasNext` boolean only!) | **Yes** (exact for DB query; subtract any hash-collision / empty-container rows if not in SQL) | **Yes** | **Yes** (exact for the passed `launchId` set) | **No** (until all `N` launches scanned) | **BROKEN** (global DB sum!) |
| **Multi-key Deterministic Sorting** | **No safe camelCase** (`startTime` → **HTTP 500**; requires raw DB column `start_time`!) | **Yes** (`page.sort=startTime,DESC&page.sort=id,DESC`) | **Yes** | **Yes** | **Yes** (per launch only) | N/A |
| **Sort by `duration` / `endTime` / `issueType`** | **Unsafe** (joined column `test_item_results` missing unless status passed) | **No — HTTP 500** (PostgreSQL `GROUP BY` bug!) | **No — HTTP 500** | **No — HTTP 500** | **No — HTTP 500** | N/A |
| **Returns `pathNames` (for deep link)?** | **Yes** (via `resourceUpdaterProviders`) | **Yes** (`launchPathName` + `itemPaths[]`) | **Yes** | **Yes** | **Yes** | N/A |
| **Returns embedded `retries[]`?** | Yes (via `resourceUpdaterProviders`) | **Yes** (`retries[]` populated; `hasRetries` field omitted in JSON) | **Yes** | **Yes** | **Yes** | N/A |
| **Non-admin `OPERATOR` role permitted?** | **Yes** (`@PreAuthorize(ASSIGNED_TO_PROJECT)`) | **NO — HTTP 403** (`GetTestItemHandlerImpl.java:214-220`) | **NO — HTTP 403** (`FilterDataProviderImpl.java:107-111`) | **NO — HTTP 403** (uses `filterId`) | **Yes** (except `DEBUG` launches: `403`, `LaunchAccessValidatorImpl.java:61-64`) | **NO — HTTP 403** |
| **Non-admin `CUSTOMER` / `MEMBER` / `PROJECT_MANAGER`** | **Yes** | **Yes** (`!= OPERATOR`) | **Yes** (`!= OPERATOR`) | **Yes** (`!= OPERATOR`) | **Yes** | **Yes (CRITICAL LEAK!)** |
| **Cross-project `filterId` isolation** | N/A | **Yes** (`findByIdAndProjectId` → `404`) | **Yes** (`findByIdAndProjectId` → `404`) | **Yes** | **Yes** (`LaunchAccessValidatorImpl.java:53-60`) | **NO — LEAKS ALL PROJECTS!** |
| **Query timeout protection in RP** | `@QueryHint("javax.persistence.query.timeout", "10000")` | **None** in `TestItemRepositoryCustomImpl.findByFilter` | **None** | **None** | **None** | **None** |

---

## 2. Supporting Metadata & Autocomplete Endpoints (Verified)

| Endpoint | Source File & Lines | Scope | Returns Launch vs Item Attrs? | Limit / Timeout | Auth (`@PreAuthorize`) | Live Verified (`clearing`) |
|---|---|---|---|---|---|---|
| `GET /api/v1/{project}/launch/attribute/keys?filter.cnt.attributeKey=` | `LaunchController.java:287-295`, `ItemAttributeRepositoryCustomImpl.java:99-110` | Project | **Launch only** (`system=false`) | **No `LIMIT`**, no query timeout | `ProjectExtractor.extractProjectDetails` membership check (`LaunchController.java:98-102` omits class-level `@PreAuthorize`, enforced at method call) | **HTTP 200** (`61.6 ms`, `182 B`) |
| `GET /api/v1/{project}/launch/attribute/values?filter.eq.attributeKey={k}&filter.cnt.attributeValue=` | `LaunchController.java:298-307`, `ItemAttributeRepositoryCustomImpl.java:113-124` | Project | **Launch only** (`system=false`) | **No `LIMIT`**, no query timeout | `ProjectExtractor` membership | **HTTP 200** (`42.1 ms`, `['preprod','sit','uat']`) |
| `GET /api/v1/{project}/launch/names?filter.cnt.name=` | `LaunchController.java:346-354` | Project | Launch names | — | `ProjectExtractor` membership | **HTTP 200** (`22.4 ms`, `1,143 B`) |
| `GET /api/v1/{project}/item/attribute/keys?filter.cnt.attributeKey=` (`launch` optional!) | `TestItemController.java:389-399`, `ItemAttributeRepositoryCustomImpl.java:127-143` | Project (or 1 launch) | **Item only** (`system=false`, incl. non-stat items) | **No `LIMIT`**, **10s timeout** | `ASSIGNED_TO_PROJECT` | **HTTP 200** (`36.5 ms`, `['layer','priority','component']`) |
| `GET /api/v1/{project}/item/attribute/values?filter.eq.attributeKey={k}&filter.cnt.attributeValue=` | `TestItemController.java:402-414`, `ItemAttributeRepositoryCustomImpl.java:146-160` | Project (or 1 launch) | **Item only** (`system=false`) | **No `LIMIT`**, **10s timeout** | `ASSIGNED_TO_PROJECT` | **HTTP 200** (`42.7 ms`, `317 B`) |
| `GET /api/v1/{project}/item/attribute/keys/all?filterId={id}&launchesLimit={n}&filter.cnt.attributeKey=` | `TestItemController.java:417-430`, `ItemAttributeRepositoryCustomImpl.java:64-96` | Filtered launches | **MIXED** (`UNION ALL` of leaf item + launch keys!) | **`LIMIT 50`**, ordered by key length | `ASSIGNED_TO_PROJECT` | **HTTP 200** (`198.9 ms`, mixed keys — avoid if separating launch vs item!) |
| `GET /api/v1/{project}/item/v2?providerType=widget\|cluster\|baseline` | `DataProviderType.java:26-33`, `ProviderTypeConfig.java:54-68` | N/A | N/A | Requires materialized cumulative widget, clusterId + single launchId, or 2 launchIds | `ASSIGNED_TO_PROJECT` | Not viable for ad-hoc cross-launch search |
| `POST /api/v1/{project}/item/bulk` | `TestItemController.java:525-534`, `GetTestItemHandlerImpl.java:336-355` | Project | Fetch by explicit `itemId[]` (max 300) | Fails `400` if any ID missing/foreign | `ASSIGNED_TO_PROJECT` | Useful only when exact `itemId`s are already known |
| `GET /api/v1/{project}/filter` (`POST`/`PUT`/`DELETE`) | `UserFilterController.java:66-174` | **Project-wide (all visible to all assigned users!)** | Launch Saved Filters | Project-unique filter `name` (`409` on duplicate) | `ASSIGNED_TO_PROJECT` (**all roles!**) | **HTTP 200/201/409** verified on `qi-fte-poc` |

---

## 3. Verified Sort Fields on `GET /api/v1/{project}/item` (Path B & Path C)

| `page.sort` Parameter | HTTP Status | Safe for Production? | Root Cause (`commons-dao@5.15.8`) |
|---|---|---|---|
| `startTime,DESC` / `startTime,ASC` | **200** | **Yes** | `TEST_ITEM.START_TIME` in inner query & outer `GROUP BY` (`FilterTarget.java:582, 959`) |
| `id,DESC` / `id,ASC` | **200** | **Yes** (mandatory tie-breaker!) | `TEST_ITEM.ITEM_ID` primary key (`FilterTarget.java:576, 955`) |
| `name,ASC` / `name,DESC` | **200** | **Yes** | `TEST_ITEM.NAME` (`FilterTarget.java:577, 956`) |
| `status,ASC` / `status,DESC` | **200** | **Yes** | Uses `withAggregateCriteria(DSL.max(TEST_ITEM_RESULTS.STATUS))` (`FilterTarget.java:613`) |
| `type,ASC` / `type,DESC` | **200** | **Yes** | Uses `withAggregateCriteria(DSL.max(TEST_ITEM.TYPE))` (`FilterTarget.java:580`) |
| `duration,DESC` / `ASC` | **500** | **FORBIDDEN** | Missing `withAggregateCriteria(...)` on joined `TEST_ITEM_RESULTS.DURATION` (`FilterTarget.java:622-629`) |
| `endTime,DESC` / `ASC` | **500** | **FORBIDDEN** | Missing `withAggregateCriteria(...)` on joined `TEST_ITEM_RESULTS.END_TIME` (`FilterTarget.java:614-621`) |
| `issueType,ASC` / `DESC` | **500** | **FORBIDDEN** | Missing `withAggregateCriteria(...)` on joined `ISSUE_TYPE.LOCATOR` (`FilterTarget.java:654-666`) |

---

## 4. `TestItem` vs `Launch` Filter Operators (`Condition.java`)

All verified markers in `reportportal/commons-dao@5.15.8` (`Condition.java:59-608`):

- `eq` (equals; `!` forbidden)
- `ne` (not equals)
- `cnt` (case-insensitive substring `ILIKE '%...%'` with `\` escaping via `DSL.escape(..., '\\')` at `Condition.java:132` — live-verified on `qi-fte-poc` that literal `%` and `_` are properly escaped and do **not** act as wildcards; strings only — **disallowed on `testCaseId`!**)
- `in` (comma-separated list; non-aggregated fields only — works on `launchId`, `status`, `issueType`, `type`, `id`)
- `ea` (`= ANY(array)`, same target rules as `in`)
- `has` (PostgreSQL array contains `@>` — **AND** semantics across comma-separated values; evaluated in **`HAVING`**!)
- `any` (PostgreSQL array overlap `&&` — **OR** semantics across comma-separated values; evaluated in **`HAVING`**!)
- `ex` (exists / non-null; `array_length > 0` for aggregated fields)
- `gt`, `gte`, `lt`, `lte` (numbers & timestamps; **epoch milliseconds** recommended to avoid colon truncation)
- `btw` (inclusive between: `val1,val2` or dynamic `startMinOffset;endMinOffset;+HH:MM` e.g. `-43200;1440;+0800`)
- `under` / `level` (`ltree` `path` field only)
- `!` prefix negates supported conditions (except `eq`).

### Query Parameter Parsing Constraint (`FilterCriteriaResolver.java:96, 102`)

In `reportportal/service-api@5.15.6` (`5a23b218…`), `FilterCriteriaResolver.resolveArgument()` reads **`parameter.getValue()[0]` only** — if the same filter key (e.g. `filter.any.compositeAttribute`) is passed twice in one query string to represent `(k1 IN (a,b)) AND (k2 IN (c,d))`, **the second occurrence is silently dropped!** Combining **1** `filter.any.compositeAttribute` (same-key OR) with **1** `filter.has.compositeAttribute` (distinct-key AND) **does** work because the query parameter keys differ (`LFLT-02`, live-verified in `evidence/deep-probes-results.json`).

### Attribute & List Delimiter Rules (`Condition.java:618, 710`)

- Comma (`,`) is hardcoded as `VALUES_SEPARATOR` for `in`, `ea`, `has`, `any`, and `btw`. Any literal comma inside an attribute value splits into separate tokens; BFF rejects commas in single attribute keys/values (`400 invalid_delimiter`).
- Colon (`:`) separates attribute `key:value`. Values containing additional colons (e.g. `pf.ref:batch:2026:01`) are **preserved** on `GET /launch` / `GET /item` query params (`1/1` live-verified), but **silently truncated** inside persisted Saved Filters (`UpdateUserFilterHandlerImpl.java:239-277`) and Path A `/item/search` (`TestCaseSearchHandler.java:74`).
