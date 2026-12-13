# Proposed Technical Query Contract — Find Test Executions (BFF)

> **Status:** Phase 2 Proposal *(Pre-Implementation Specification — NO production endpoint implemented)*  
> **Owner:** Agent B — Senior Backend / Full-stack Engineer  
> **Task Reference:** Section 22 (*Proposed Technical Contract*) + Task Amendment  
> **Primary Execution Strategy:** **Strategy A+** (1 pre-provisioned broad anchor Saved Filter per project + Step 1 `GET /launch` + Step 2 `GET /item?filterId={anchorId}&launchesLimit={horizon}&filter.in.launchId={ids}`), with **Strategy C** bounded per-launch fan-out fallback (`K <= 18` launches) when no anchor filter exists or viewer has `OPERATOR` role.  
> **BFF Boundary:** **100% read-only (`GET` / `HEAD`)** — zero upstream writes, zero direct PostgreSQL access, zero OpenSearch/new indexing services.

---

## 1. Proposed BFF Endpoints (Minimal Surface)

1. **`GET /portfolio/api/projects/:project/executions/search`** — Execute a bounded, explicitly submitted cross-launch statistical leaf search. *(Prefer `GET` with normalized query params to preserve `bff/src/server.ts:182`'s strict `GET`/`HEAD` security gate; canonical equivalent JSON representation is shown in §2 for contract clarity.)*
2. **`GET /portfolio/api/projects/:project/executions/facets`** — Optional lightweight autocomplete/discovery endpoint returning sanitized Launch attribute keys/values, Item attribute keys/values, and anchor-filter availability (cached `60 s` per `authScopeKey:project`, truncated to safe limits — **zero facet counts**!).

> **Explicitly NOT added:** No `POST`/`PUT`/`DELETE` saved-search routes, no `/statistics` cross-launch route (Path E banned due to cross-project leak), no cross-project global `/api/executions/search` route, no WebSocket/job-queue endpoint.

---

## 2. Canonical Request Contract

### 2.1 Logical Request Shape (JSON Representation)

```json
{
  "project": "clearing",
  "query": {
    "field": "scenarioName",
    "operator": "cnt",
    "value": "Verify position adjustment"
  },
  "launchFilters": {
    "timePreset": "14d",
    "startTimeFrom": null,
    "startTimeTo": null,
    "name": null,
    "nameOperator": "cnt",
    "launchId": null,
    "launchNumber": null,
    "includeInterrupted": true,
    "attributes": [
      { "key": "pf.env", "values": ["sit"] },
      { "key": "pf.cycle_id", "values": ["20261204-001"] }
    ],
    "savedFilterId": null
  },
  "itemFilters": {
    "statuses": ["FAILED"],
    "issueTypes": [],
    "hasRetries": null,
    "attributes": [
      { "key": "component", "value": "margin-calc" }
    ]
  },
  "sort": "startTime_desc",
  "pagination": {
    "page": 1,
    "size": 50
  },
  "launchSnapshotIds": null
}
```

### 2.2 GET Query Parameter Mapping (`GET /portfolio/api/projects/:project/executions/search`)

| Query Param | Type / Values | Default | Validation / RP Mapping |
|---|---|---|---|
| `field` | `scenarioName` \| `testCaseId` | `scenarioName` | Required when `q` is non-empty. |
| `op` | `cnt` \| `eq` | `cnt` (for `scenarioName`), `eq` (for `testCaseId`) | **`field=testCaseId&op=cnt` → HTTP `400` (`unsupported_operator`)** — RP `5.15.6` forbids `cnt` on `testCaseId` (`errorCode 40011`). |
| `q` | `string` (0..400 chars) | `""` | **May be blank** ONLY when ≥ 1 narrowing filter (`launchFilters` time/attr/name/id OR `itemFilters` status/issueType/attr/hasRetries) is active. When `op=cnt`, min `2` non-whitespace chars recommended (reject `1`-char scans or require explicit launch attr). |
| `window` | `24h` \| `7d` \| `14d` \| `30d` \| `90d` \| `custom` | `14d` | Applied to **`launch.startTime`** (`filter.btw.startTime=<fromMs>,<toMs>` epoch ms). `custom` requires `fromMs` & `toMs` with `0 < toMs - fromMs <= 90 days` (hard cap prevents unbounded multi-year scans). |
| `fromMs`, `toMs` | Positive epoch ms integers | — | Validated `fromMs <= toMs`. Never uses ISO `:` strings. |
| `lname`, `lnameOp` | `string` (≤ 200), `cnt` \| `eq` | — | Mapped to Step 1 `GET /launch?filter.{cnt\|eq}.name=...`. |
| `launchId` | Positive integer | — | Direct single-launch query (routes directly to Path D `GET /item?filter.eq.launchId={id}` — even works for `IN_PROGRESS` & `DEBUG`!). |
| `incInt` | `1` \| `0` | `1` | When `0`, adds `filter.ne.status=INTERRUPTED` on Step 1 `GET /launch`. (`IN_PROGRESS` & `DEBUG` are **always excluded** in multi-launch Path B mode.) |
| `lattr` | Repeatable `key=value` (or `value` tag-only) | `[]` | Max `8` clauses. Values **may** contain `:` (preserved on `GET /launch`!). Values containing `,` are rejected with HTTP `400` (`invalid_delimiter`, RP `VALUES_SEPARATOR`). Distinct single-value keys join with `,` into a single `filter.has.compositeAttribute` (AND). **Same-key OR (`LFLT-02`):** **At most 1 multi-value key** via `filter.any.compositeAttribute=k:v1,k:v2` can be sent natively alongside `filter.has.compositeAttribute`; requesting `>= 2` multi-value OR keys is rejected with `400 filter_combination_unsupported` (or evaluated in BFF over bounded `GET /launch` rows) because `FilterCriteriaResolver.java:96, 102` reads **only `parameter.getValue()[0]`** and silently discards repeated `filter.any.compositeAttribute` parameters! |
| `iattr` | Repeatable `key=value` (or `value` tag-only) | `[]` | Max `5` clauses. Sent as `filter.has.compositeAttribute` on Step 2 `GET /item` **AND post-verified strictly against `item.attributes`** (because RP `FilterTarget.java:793-819` merges `LAUNCH_ATTRIBUTE` + `ITEM_ATTRIBUTE`!). |
| `status` | CSV subset of `PASSED,FAILED,SKIPPED,INTERRUPTED` | all | Mapped to `filter.in.status=...`. |
| `issueType` | CSV of project defect locators (e.g. `ti001,pb001,pb_custom`) | `[]` | Mapped to `filter.in.issueType=...`. **PD-DI-05 guard:** If `ti001` (or any `ti*`) is requested **without** `status`, BFF defaults or warns clearly that `SKIPPED` auto-TI rows also carry `ti001` (UI passes `status=FAILED` for pure failed defect triage). |
| `hasRetries` | `true` \| `false` | omitted | Mapped to `filter.eq.hasRetries=...`. |
| `savedFilterId` | Positive integer | omitted | Optional **Strategy A** preset mode: searches an existing native RP Saved Filter (`GET /item?filterId={savedFilterId}`). Mutually exclusive with `lattr`/`window`/`lname` (returns `400 filter_combination_unsupported` if combined). |
| `sort` | `startTime_desc` \| `startTime_asc` \| `name_asc` \| `name_desc` \| `status_asc` \| `status_desc` | `startTime_desc` | Always appends deterministic tie-breaker `page.sort=id,DESC` (or `id,ASC`). **`duration`, `endTime`, `issueType` are strictly forbidden** (`400 unsupported_sort` — RP throws HTTP `500` PostgreSQL `GROUP BY` error!). |
| `page` | Integer `1..200` | `1` | Caps deep `OFFSET` to `<= 20,000` rows (`page * size`) to protect PostgreSQL memory/CPU. |
| `size` | `25` \| `50` \| `100` | `50` | Strictly bounded `<= 100` (even though RP allows `300,000`). |
| `refresh` | `1` \| `0` | `0` | Bypasses short-TTL (`15–30 s`) viewer-scoped anchor/launch metadata cache. |

---

## 3. Canonical Response Contract

```json
{
  "collectedAt": "2026-12-05T02:15:00.123Z",
  "project": "clearing",
  "executionMode": "strategy_a_plus",
  "items": [
    {
      "project": "clearing",
      "launchId": 4235,
      "itemId": 42806,
      "uuid": "6c962986-c0dc-40bb-82c0-189ce601b3cf",
      "name": "Verify position adjustment after corporate action",
      "displayName": "Verify position adjustment after corporate action",
      "type": "STEP",
      "status": "FAILED",
      "testCaseId": "TC-CORE-001",
      "testCaseHash": 1540291362,
      "parameters": [{ "key": "currency", "value": "HKD" }],
      "paramsLabel": "currency=HKD",
      "suitePath": "Feature: EQ_CASH Clearing Suite 1",
      "pathItemIds": [42788],
      "startTime": "2026-12-05T00:05:12.100Z",
      "endTime": "2026-12-05T00:05:14.420Z",
      "finalDurationMs": 2320,
      "cumulativeDurationMs": 4120,
      "attemptCount": 2,
      "hasRetries": true,
      "hasNestedSteps": true,
      "attributes": {
        "component": ["margin-calc"],
        "layer": ["api"],
        "priority": ["p0"]
      },
      "tags": ["smoke-tag-only"],
      "defect": {
        "locator": "pb001",
        "typeRef": "PRODUCT_BUG",
        "shortName": "PB",
        "longName": "Product Bug",
        "color": "#ec3900",
        "comment": "Rounding delta on corporate action split"
      },
      "errorExcerpt": "Rounding delta on corporate action split",
      "launch": {
        "launchId": 4235,
        "name": "fte-poc-eq_cash-sit-regression",
        "number": 1,
        "mode": "DEFAULT",
        "status": "FAILED",
        "startTime": "2026-12-05T00:00:00.000Z",
        "endTime": "2026-12-05T00:10:00.000Z",
        "attributes": [
          { "key": "pf.env", "value": "sit" },
          { "key": "pf.cycle_id", "value": "20261205-001" },
          { "key": "pf.instrument_type", "value": "EQ_CASH" }
        ]
      },
      "navigation": {
        "kind": "project-dashboard",
        "canAnchorInDashboard": true,
        "canInspectEvidence": true,
        "scopeId": "stream:clearing-eod-batch-preprod",
        "qualified": true,
        "recommendedWorkspace": "failures",
        "recommendedFailScope": "failed",
        "exclusionReason": null,
        "nativeItemUrl": "/ui/#clearing/launches/all/4235/42788/42806/log",
        "nativeLaunchUrl": "/ui/#clearing/launches/all/4235"
      },
      "pageDuplicateInLaunch": false
    }
  ],
  "pagination": {
    "page": 1,
    "size": 50,
    "returnedOnPage": 1,
    "totalElements": 18,
    "totalPages": 1,
    "totalAccuracy": "exact",
    "hasNext": false,
    "sortApplied": "startTime,DESC;id,DESC",
    "postFilteredDroppedOnPage": 0
  },
  "coverage": {
    "complete": true,
    "truncatedReasons": [],
    "windowApplied": {
      "preset": "14d",
      "fromIso": "2026-11-21T02:15:00.000Z",
      "toIso": "2026-12-05T02:15:00.000Z"
    },
    "anchorHorizonLimit": 2000,
    "totalMatchingLaunches": 18,
    "launchesChecked": 18,
    "excludedLaunchKinds": ["IN_PROGRESS", "DEBUG"],
    "note": "Searches completed DEFAULT-mode launches only; IN_PROGRESS and DEBUG launches are excluded by ReportPortal cross-launch filtering."
  },
  "warnings": []
}
```

---

## 4. Exact Semantic Rules & Guarantees

### 4.1 Result Identity & Statistical Leaf Purity
- Unique row key: **`(project, launchId, itemId)`**. Multiple executions sharing `testCaseId` (either across launches or inside the same launch) are **never merged or deduplicated**.
- Default leaf filter sent to RP:
  `filter.eq.hasStats=true&filter.eq.hasChildren=false&filter.eq.statistics$executions$total=1`
  **plus** defensive BFF assertion `isStatisticalLeafItem(raw)` (`leafSelector.ts:244-252`).
- `hasRetries` and `attemptCount` are derived strictly from `raw.retries.length` (because RP `5.15.6` omits the `hasRetries` boolean in `TestItemResource` JSON!).
- Defect object on `SKIPPED` rows: withheld (`defect: null`) when `issue.issueType` is `ti*` auto-TI (matching `PD-DI-05`), with `warnings` disclosure if user filtered on `ti001` without restricting `status=FAILED`.
- `pageDuplicateInLaunch`: set `true` ONLY when `>= 2` rows **on the current page** share `(launchId, testCaseId)` (never claims full-launch cardinality without scanning the full launch).
- Internal attributes (`pf.seed_*`, `seed_*`) are stripped from `item.attributes` and `launch.attributes`. Tag-only item attributes (`key` absent/empty) are returned separately in `tags: string[]`.

### 4.2 Count Accuracy (`pagination.totalAccuracy`)
| Value | When Returned | UI Behavior |
|---|---|---|
| `"exact"` | Path B/C with `statistics$executions$total=1`, zero hash-collision rows dropped, zero item-only `compositeAttribute` inheritance rows dropped, and `coverage.complete === true`. | Show `"Showing 1–50 of 1,440 executions"`. |
| `"exact_within_bound"` | Same as above, except `coverage.complete === false` (e.g. `launchesChecked = 200 < totalMatchingLaunches = 540`). | Show `"1–50 of 16,000 in newest 200 of 540 matching launches"` + State `S11` banner. |
| `"upper_bound"` | Exact `testCaseId` post-filter dropped ≥1 32-bit hash collision **OR** `iattr` post-filter dropped ≥1 inherited launch-attribute match on a multi-page result (`totalPages > 1`). | `totalElements` = `null` (or raw `upperBoundTotalElements`), never displayed as exact! Show State `S12` disclosure. |
| `"unavailable"` | Strategy C bounded fan-out stopped early or partial failure. | `totalElements: null`, `totalPages: null`, `hasNext: boolean` (State `S12`). |

### 4.3 `coverage.truncatedReasons` Enum
- `"launch_bound_exceeded"` — `totalMatchingLaunches > MAX_LAUNCHES_PER_QUERY` (proposed `200`, verified against P2 URL/latency probes).
- `"anchor_horizon_exceeded"` — One or more Step 1 matched launches sit older than the anchor filter's `launchesLimit` (`anchorHorizonLimit`) rank, so RP's `INNER JOIN` would drop them! (Step 1 compares launch rank against `anchorHorizonLimit` and drops out-of-horizon IDs explicitly, never silently!)
- `"fallback_fanout_bound"` — Running under Strategy C bounded fan-out (`OPERATOR` role or project has no anchor Saved Filter), capped at `K <= 18` launches.
- `"anchor_filter_missing"` — Project lacks the pre-provisioned `qi-all-default-launches` filter and matched `> 18` launches.
- `"page_depth_capped"` — Requested page exceeded max safe offset ceiling (`page <= 200`).

### 4.4 Navigation Eligibility (`item.navigation.kind`)
| `kind` | Condition | Allowed Actions |
|---|---|---|
| `"project-dashboard"` | `launch.mode === 'DEFAULT'`, `launch.qualified === true`, AND `launchId` is within newest `400` launches loaded by L1 `overview.launches`. | Open `EvidenceInspector` directly **OR** jump to launch (`scopeId`, `anchorLaunchId`, `mode: 'failures'`, `failScope: status === 'FAILED' ? 'failed' : 'all'`) **OR** `Open in RP ↗`. |
| `"inspector-or-native"` | `launch.mode === 'DEFAULT'` AND (`launch.qualified === false` [e.g. `INTERRUPTED`, `adhoc`, `obs:unmatched`] **OR** older than newest `400` L1 window). | Open read-only `EvidenceInspector` (zero mutation to active `anchorRun`/KPIs) **OR** `Open in RP ↗`. **Cannot** set as `anchorRun`! |
| `"native-rp"` | `launch.mode === 'DEBUG'`, `launch.status === 'IN_PROGRESS'`, or evidence endpoint ineligible. | `Open in RP ↗` only (`DEBUG` uses `#/{project}/userdebug/all/{launchId}/...`). |

### 4.5 Execution Mode & BFF Protections
- **Per-process upstream concurrency semaphore (calibrated to Tier L `P5`!):** Default **`MAX_CONCURRENT_SEARCHES = 1`** on 1-CPU ReportPortal/PostgreSQL deployments (where Tier L paced `c=1` caused `6.40%` ingestion drop vs **`27.15%` at `c=2`** and **`92.36%` at `c=5`**!). Queue max `3` waiting requests with fail-fast HTTP `429 search_busy` (`Retry-After: 2`). Only raise to `2–3` on multi-CPU production PostgreSQL deployments after a `60 s+` ingestion soak test.
- **Launch & URL bounds (calibrated to Tier L `P1`, `P2`, `BENCH-07`):**
  - `MAX_LAUNCHES_PER_QUERY = 200` (`~1.2–1.9 KB` URL, plus hard upstream URL guard `<= 4,096 B` — safely under Tomcat's verified `8 KB` header rejection at `1,600` synthetic IDs / `8,151 B`). Advisory: when `iattr` (`compositeAttribute` `HAVING`) is active, consider narrowing to `<= 100` launches on dense projects (`BENCH-07` at `180` launches × `80` cases = `2,710.7 ms` P95).
  - `anchorHorizonLimit = 2000` (configurable up to `5,000`; `P1` verified zero latency penalty up to `100,000` at Tier L: `43.6 ms` P95 at `5,000`).
  - Strategy C zero-filter / `OPERATOR` fallback: **`K <= 18` launches** (1 full 18-instrument batch), running **`c = 1` sequential** (`482.7 ms` P95 at Tier L) under the 1-CPU ingestion-safety budget (or `c = 2`, `195.8 ms` P95, on multi-CPU DBs).
- **Timeouts:** Per-upstream-request timeout `10,000 ms`, total BFF search deadline `12,000 ms` (frontend `HttpProjectQualityApi` timeout `15,000 ms`; frontend slow-query indicator `S06` at **`2,000 ms`** — matches Tier M/L single-field sub-405 ms speed while gracefully informing users during `~2.1–2.7 s` `BENCH-07` item-attribute `HAVING` queries!).
- **Cancellation:** Frontend cancels via `AbortController` on `Cancel`, `Esc`, re-submit, or project switch; BFF observes `res.on('close')` and aborts upstream `fetch()` via `AbortSignal` (`499 client_aborted`). Monotonic `searchSeq` discards any late response on the client.
- **Anchor filter verification:** Before using `qi-all-default-launches`, BFF reads `GET /v1/{project}/filter/{id}` (cached 60s per `authScopeKey:project`) and verifies `type === 'Launch'` and `conditions` is strictly `[{ filteringField: 'number', condition: 'gte', value: '1' }]` — guarding against accidental project-member edits (`UpdateUserFilterHandlerImpl` has no owner check!).

### 4.6 Structured Error Schema (`ERR-01`)

All error responses return `Cache-Control: private, no-store`, `Vary: Authorization`, zero raw upstream stack traces or tokens:

```json
{
  "error": "unsupported_operator",
  "httpStatus": 400,
  "message": "Partial (contains) matching is not supported for Test Case ID in ReportPortal 5.15.6. Use exact match instead.",
  "fields": ["field", "op"],
  "retryable": false
}
```

| HTTP | `error` code | Trigger | `retryable` |
|---:|---|---|---|
| `400` | `bad_request` | Invalid param format, `size > 100`, `fromMs > toMs`, window `> 90d`, empty query with no filters | `false` |
| `400` | `unsupported_operator` | `field=testCaseId&op=cnt` | `false` |
| `400` | `unsupported_sort` | `sort` contains `duration`, `endTime`, or `issueType` | `false` |
| `400` | `invalid_delimiter` | Attribute key/value contains `,` | `false` |
| `400` | `filter_combination_unsupported` | Combining `savedFilterId` with dynamic launch filters (`lattr`/`window`/`lname`) | `false` |
| `401` | `unauthorized` | Missing/expired Bearer token (`WWW-Authenticate: Bearer`) | `false` |
| `403` | `project_forbidden` | Viewer not in `assignedProjects` (fails closed even for `ADMIN` with `adminSeeAll=false`) | `false` |
| `403` | `role_operator_restricted` | `OPERATOR` querying `> 18` launches where RP denies `filterId` | `false` |
| `404` | `anchor_filter_not_found` | Configured `savedFilterId` deleted or belongs to another project | `false` |
| `404` | `target_not_found` | Direct `launchId` or clicked execution deleted | `false` |
| `409` | `anchor_filter_modified` | Pre-provisioned anchor filter conditions were altered away from `number gte 1` | `false` |
| `429` | `search_busy` | BFF search concurrency limiter saturated (`Retry-After: 2`) | `true` |
| `502` | `upstream_unavailable` | RP `5xx` / network / invalid JSON / redirect rejected | `true` |
| `504` | `upstream_timeout` | Search exceeded `12 s` deadline | `true` |

> **Empirical Calibration Summary:** All bounds above (`MAX_LAUNCHES_PER_QUERY = 200`, `anchorHorizonLimit = 2000`, `MAX_CONCURRENT_SEARCHES = 1`, `K = 18` Strategy C fallback, `12 s` deadline) are calibrated against measured **Tier S (`1,440`), Tier M (`10,080`), and Tier L (`43,200`)** results in [`PERFORMANCE_BENCHMARK.md`](./PERFORMANCE_BENCHMARK.md). **Tiers `XL` (`129,600`) and `Stress` (`300,000`) are `UNEXECUTED`**; re-validate bounds in staging before raising ceilings on larger projects.
