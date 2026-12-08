# Exact TypeScript & JSON API Schema Contract — V3 Cross-Launch Search

> **Document ID:** `QI-FTE-V3-SCHEMA-002` · **Version:** `3.0.0-rc2` (Stop Point 1 Finalized Schema — reconciled QA `CON-01..CON-06`)  
> **Parent Contract:** [BACKEND_CONTRACT_V3.md](file:///Users/nick/Documents/rp-portfolio-discovery/output/find-test-executions-v3/contract/BACKEND_CONTRACT_V3.md)  
> **Purpose:** Single source of truth for copy-pasteable TypeScript DTOs, HTTP wire parameter contracts, canonical machine-readable enums, and realistic JSON response payloads shared across Frontend (`prototype/`), BFF (`bff/`), V3 interactive prototypes, and QA automated test suites.  
> **Authorization Gate:** STOP POINT 1 ONLY — Zero production files modified. Zero real credentials, tokens, or production search logs included.  
> **Date:** `2026-12-05`

---

## 1. HTTP Wire Query Parameter Tables

### 1.1 `GET /portfolio/api/projects/:project/executions/search`

Required headers: `Authorization: Bearer <viewer-token>`, `Accept: application/json`.  
Mandatory response headers (all statuses): `Cache-Control: private, no-store`, `Pragma: no-cache`, `Vary: Authorization`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: same-origin`.

| Param | Type / Format | Repeatable? | Default | Bounds / Whitelist | Notes / Error Code |
|---|---|---|---|---|---|
| `:project` *(path)* | `string` | No | *(required)* | `/^[a-zA-Z0-9_.-]+$/` | `400 bad_request` on invalid slug; `403 project_forbidden` if unassigned. |
| `scenarioName` | `string` | No | omitted | `0..400` chars; if non-empty, `>= 2` non-whitespace chars; no control chars `U+0000..001F, 007F` | Case-insensitive `cnt`. Mutually exclusive with `testCaseId` (`400 mutually_exclusive_query_fields`). `< 2` non-ws → `400 scenario_name_too_short`; `> 400` → `400 text_too_long`. |
| `testCaseId` | `string` | No | omitted | `1..400` chars; no leading/trailing whitespace; no control chars | **Case-sensitive exact match** (upstream hash + exact BFF post-filter). Triggers `totalAccuracy: "upper_bound"` from Page 1 if `!allCandidatesScanned`. |
| `window` | enum string | No | `'14d'` *(auto)* | `'24h' \| '7d' \| '14d' \| '30d' \| '90d'` | Applied to `launch.startTime`. Mutually exclusive with `fromMs`/`toMs` (`400 conflicting_time_window`). Auto default `14d` does **NOT** satisfy empty-text narrowing. |
| `windowExplicit` | `'true' \| 'false'` | No | `'false'` | `'true' \| 'false'` | Required to treat `window=14d` as an explicit narrowing criterion when both text params are empty. Must NOT be `'true'` if `window` & `fromMs`/`toMs` are all omitted (`400 invalid_parameter`). |
| `fromMs` | base-10 integer string | No | omitted | `>= 946684800000` (`2000-01-01T00:00:00Z`), `<= toMs` | Epoch ms lower bound on `launch.startTime`. Requires `toMs` (`400 incomplete_time_range`). |
| `toMs` | base-10 integer string | No | omitted | `>= fromMs`, `<= nowMs + 86400000`, `toMs - fromMs <= 7776000000` (90d) | Epoch ms upper bound on `launch.startTime`. Span `> 90d` → `400 window_exceeds_max`. |
| `launchName` | `string` | No | omitted | `1..400` chars; `>= 1` non-ws char if provided; no control chars | Case-insensitive `cnt` on Step 1 `GET /launch`. |
| `includeInterrupted` | `'true' \| 'false'` | No | **`'false'`** | `'true' \| 'false'` | Includes completed `INTERRUPTED` `DEFAULT` launches when `'true'`. **Does NOT widen to `DEBUG` or `IN_PROGRESS`**, and does NOT qualify as narrowing. |
| `lattr` | `key:value` or `bareTag` | **Yes** | `[]` | Max **`8`** raw entries; entry `1..256` chars; key `1..128`, value `1..128`; **no `,`**, no control chars, no edge whitespace, no `pf.seed_`/`seed_` prefix | First `:` splits key & value (`a:b:c` → key `a`, value `b:c`). Different keys = `AND`. **At most `1` key** may have `>= 2` distinct values (`OR` via `filter.any.compositeAttribute`); `>= 2` OR keys → `400 too_many_launch_or_keys`. Comma → `400 comma_not_supported`. |
| `iattr` | `key:value` or `bareTag` | **Yes** | `[]` | Max **`5`** raw entries; same syntax rules as `lattr` | Different keys & bare tags = `AND`. Repeated same key with distinct values → `400 item_same_key_unsupported`. Post-verified strictly against item's own `raw.attributes` (incl. bare tags). Triggers `totalAccuracy: "upper_bound"` from Page 1 if `!allCandidatesScanned`. |
| `status` | CSV or repeatable enum | Yes | omitted *(unfiltered: all 4)* | Subset of `PASSED,FAILED,SKIPPED,INTERRUPTED` (strict uppercase) | Invalid/lowercase/empty token → `400 invalid_status`. When omitted, matches all 4 allowed statuses and echoes as `appliedCriteria.statuses: []`. Proper subset (`1..3` distinct values) counts as empty-text narrowing. |
| `issueType` | CSV or repeatable locator | Yes | `[]` | Max `10` tokens matching `/^[a-z]{2}[a-z0-9_]{1,40}$/` | Mapped to `filter.in.issueType`. `ti*` without excluding `SKIPPED` appends warning `skipped_auto_ti_included`. |
| `hasRetries` | `'true' \| 'false'` | No | omitted | `'true' \| 'false'` | Mapped to `filter.eq.hasRetries`. Counts as narrowing. |
| `sort` | enum string | No | `'startTime_desc'` | Active: `'startTime_desc'` *(Gated: `startTime_asc`, `name_asc`, `name_desc`, `status_asc`, `status_desc` → `400 sort_not_enabled`; Forbidden: `duration_*`, `endTime_*`, `issueType_*` → `400 unsupported_sort`)* | Canonical tie-breaker `id,DESC` always appended (`startTime DESC, itemId DESC`). |
| `pageSize` | integer string | No | `'50'` | **`'25' \| '50' \| '100'`** | Any other value → `400 invalid_page_size`. |
| `page` | integer string | No | `'1'` | **`1..200`** | `> 200` → `400 page_depth_exceeded`. `page > 1` without `cursor` → `400 cursor_required`. |
| `cursor` | opaque string | No | omitted | `/^s1\.[A-Za-z0-9_-]{32,128}$/` | Opaque server-side session token. If criteria params are also passed, normalized hash MUST match session (`400 cursor_criteria_conflict`). |
| `fallbackMode` | enum string | No | `'auto'` | `'auto' \| 'bounded_path_d'` | `'bounded_path_d'` explicitly opts into `K <= 18` serial Path D fallback (e.g., after `409 anchor_filter_modified` or `409 anchor_filter_deleted`). |

**Explicitly Rejected Parameters (Strict Whitelist):**
- `launchSnapshotIds`, `launchIds`, `filter.in.launchId` → **`400 client_launch_ids_forbidden`**
- `savedFilterId`, `filterId` → **`400 client_filter_id_forbidden`**
- Any duplicate single-value parameter (e.g. `?scenarioName=a&scenarioName=b`) → **`400 duplicate_parameter`**
- Any other unrecognized param (incl. legacy V2 `field`, `op`, `q`, `incInt`, `directLaunchId`, `launchId`, `size`) → **`400 unknown_parameter`**

---

### 1.2 `GET /portfolio/api/projects/:project/executions/facets` *(Optional)*

| Param | Type / Format | Default | Bounds / Whitelist | Notes / Error Code |
|---|---|---|---|---|
| `source` | enum string | `'both'` | `'launch' \| 'item' \| 'both'` | Explicitly separates Launch vs Case suggestions. |
| `key` | `string` | omitted | `1..128` chars; no `,` or control chars | When omitted, returns attribute **keys** only. When provided, returns sample **values** for that `key` (`source` MUST be `'launch'` or `'item'`, not `'both'` → `400 invalid_parameter`). |
| `q` | `string` | `''` | `0..100` chars; no control chars | Case-insensitive substring filter passed upstream (`filter.cnt.attributeKey` / `attributeValue`). |
| `limit` | integer | `50` | `1..50` | Clamped/validated `<= 50` (`> 50` → `400 invalid_parameter`). |
| `refresh` | `'1' \| '0' \| 'true' \| 'false'` | `'0'` | boolean flag | Bypasses viewer+role-scoped `60 s` in-memory cache. |

---

### 1.3 `GET /portfolio/api/projects/:project/items/:itemId/evidence` *(Backward-Compatible Extension)*

| Param | Type / Format | Default | Bounds / Whitelist | Notes / Error Code |
|---|---|---|---|---|
| `:project` *(path)* | `string` | *(required)* | `/^[a-zA-Z0-9_.-]+$/` | Re-authorized via `authorizeProjectViewer` on every request. |
| `:itemId` *(path)* | positive int | *(required)* | `>= 1` | Physical Test Item ID. |
| `launchId` *(query)* | positive int | *(required)* | `>= 1` | Physical Launch ID. Must match `rawItem.launchId` (`404 target_launch_mismatch` if not!). |
| `mode` *(query, NEW)* | enum string | `'full'` | `'full' \| 'search_preview'` | `'full'` preserves existing Dashboard L2 behavior; `'search_preview'` performs fast 3–4 call verified lookup without 400-launch scan, 15,000-leaf download, or fabricated baseline. |
| `baselineId` *(query)* | positive int \| `'none'` | omitted | positive int or `'none'` | Ignored (`null`) in `mode=search_preview` (explicit `baselineStatus` explains why). |
| `refresh` *(query)* | `'1' \| '0' \| 'true' \| 'false'` | `'0'` | boolean flag | Bypasses `30 s` defect-subtype / leaf caches. |

---

## 2. Canonical Machine-Readable Enum Registry

Shared across BFF, Frontend, V3 interactive prototypes, and QA automation:

```typescript
/** Canonical execution engine chosen for a search session. */
export type ExecutionSearchMode = 'strategy_a_plus' | 'path_d_bounded';

/** Allowed item execution statuses in V3 cross-launch search. */
export type SearchableItemStatus = 'PASSED' | 'FAILED' | 'SKIPPED' | 'INTERRUPTED';

/**
 * Completed DEFAULT launch statuses admitted by V3 `/executions/search`
 * (`INTERRUPTED` only when `includeInterrupted=true`).
 * `STOPPED` and `CANCELLED` (present in `bff/src/normalizer.ts:16` / `analytics.ts:64`)
 * are excluded from cross-launch search results in MVP pending Stage 2 RP 5.15.6 verification (`TC-STG-002`).
 */
export type SearchableLaunchStatus = 'PASSED' | 'FAILED' | 'INTERRUPTED';

/**
 * Completed DEFAULT launch statuses observable on `/items/:itemId/evidence`
 * (`STOPPED` and `CANCELLED` are retained for backward compatibility with existing Dashboard `mode=full`
 * diagnostics and direct completed-launch inspection; `DEBUG` and `IN_PROGRESS` return `404 target_excluded_launch`
 * in `mode=search_preview`).
 */
export type CompletedLaunchStatus = SearchableLaunchStatus | 'STOPPED' | 'CANCELLED';

/** Sole canonical `baselineStatus` union for `/items/:itemId/evidence` responses. */
export type EvidenceBaselineStatus =
  | 'loaded'                         // mode=full: baseline launch resolved and loaded
  | 'none_in_cohort'                 // mode=full: no preceding qualified launch exists in same scope
  | 'not_applicable_excluded_launch' // Launch is non-qualified (INTERRUPTED / adhoc / unmatched / excluded_by_policy)
  | 'outside_window'                 // Launch lies older than the newest-400 Dashboard L1 window
  | 'deferred_preview';              // mode=search_preview: skipped baseline fetch for fast 3–4 call preview

/** Time-window presets applied strictly to `launch.startTime`. */
export type SearchWindowPreset = '24h' | '7d' | '14d' | '30d' | '90d' | 'custom';

/** Enabled sort key(s) in V3 MVP (all other sorts remain disabled/gated until staging verification). */
export type EnabledSearchSort = 'startTime_desc';

/** Gated candidate sort keys (return 400 `sort_not_enabled` until BOTH upstream & cross-page ordering verified). */
export type GatedSearchSort = 'startTime_asc' | 'name_asc' | 'name_desc' | 'status_asc' | 'status_desc';

/** Permanently forbidden upstream HTTP 500 sort keys (`FilterTarget.java:614-629, 654-666`). */
export type ForbiddenSearchSort =
  | 'duration_asc'
  | 'duration_desc'
  | 'endTime_asc'
  | 'endTime_desc'
  | 'issueType_asc'
  | 'issueType_desc';

/** Exact 5-state pagination count honesty enum (enforced from Page 1!). */
export type TotalAccuracy =
  | 'exact'                // All candidate launches covered, no post-filter pending, zero drift/failures
  | 'exact_within_bounds'  // Exact within coveredLaunchCount (< candidateLaunchCount), zero post-filter pending
  | 'upper_bound'          // Post-filter active (iattr / testCaseId / leaf drop) & !allCandidatesScanned; totalElements is null
  | 'unknown'              // Total & upper bound cannot be proved (e.g. drift detected or raw total absent)
  | 'partial_coverage';    // Partial launch failure, scan budget hit, or deadline hit mid-execution

/** Machine-readable reasons why result coverage is incomplete or bounded. */
export type TruncationReason =
  | 'launch_cap_exceeded'           // candidateLaunchCount > maxLaunchCap (200 in Strategy A+)
  | 'anchor_horizon_exceeded'       // >= 1 matched launch ranks older than anchorHorizonLimit (2,000)
  | 'upstream_url_budget_exceeded'  // Selected launch IDs trimmed to keep encoded upstream URL <= 4,096 ASCII bytes
  | 'fallback_launch_cap_exceeded'  // Path D candidateLaunchCount > 18
  | 'scan_budget_exceeded'          // Hit maxUpstreamPagesPerRequest or maxRowsScannedPerRequest in post-filter loop
  | 'deadline_exceeded'             // Approached 12,000 ms total search deadline mid-scan / mid-merge
  | 'partial_launch_failure'        // >= 1 (but not all) launches failed in Path D serial merge
  | 'page_depth_limit_reached';     // Reached max page 200 while additional matches remain

/** Exact reason why Path D bounded fallback (`K <= 18`) executed. */
export type FallbackReason =
  | 'anchor_filter_never_configured'
  | 'operator_filter_id_restricted'
  | 'explicit_user_opt_in';

/** Cross-page consistency state of an execution search session. */
export type ConsistencyStatus =
  | 'stable'                  // Launch set pinned, raw totals consistent, anchor validated
  | 'drift_detected'          // Upstream rawTotalElements changed mid-session (e.g. launch/item deleted or updated)
  | 'stale_refresh_required'; // Session expired, recreated filter, or viewer role changed

/** Row-level detail navigation capability (primary click ALWAYS preserves Dashboard context in V3!). */
export type NavigationKind =
  | 'evidence_inspector'           // Qualified DEFAULT launch within Dashboard window; supports in-place EvidenceInspector + optional Dashboard jump
  | 'evidence_inspector_readonly'  // Completed DEFAULT launch excluded from formal Dashboard cohorts (INTERRUPTED / adhoc / unmatched / >400th)
  | 'native_rp_only';              // Capability-restricted fallback; opens native ReportPortal deep link directly

/** Non-fatal structured warning codes returned in `warnings[]`. */
export type SearchWarningCode =
  | 'skipped_auto_ti_included'          // ti* issueType queried without excluding SKIPPED (PD-DI-05)
  | 'unexpected_non_leaf_filtered'      // Defensive BFF leaf check dropped >= 1 row despite statistics$executions$total=1
  | 'result_set_changed_during_paging'  // Raw upstream total drifted between pages (launch deleted or item mutated)
  | 'empty_slice_more_available'        // Scan budget hit with 0 post-filtered rows on this request; nextCursor remains valid
  | 'partial_launch_failure_order_gap'  // >= 1 Path D launch failed; remaining launches shown in order without failed run's rows
  | 'horizon_boundary_tie_ambiguous'    // Multiple launches tied exact startTime at rank 2,000; conservatively flagged
  | 'iattr_post_filter_active'          // Case attribute matching excludes inherited launch attributes via BFF verification
  | 'test_case_id_hash_guard_active';   // Case-sensitive exact testCaseId verified to reject 32-bit hash collisions

/** Canonical machine-readable error codes across all 3 endpoints. */
export type SearchErrorCode =
  // 400 — Validation & strict whitelist errors (retryable: false)
  | 'bad_request'
  | 'unknown_parameter'
  | 'duplicate_parameter'
  | 'invalid_parameter'
  | 'client_launch_ids_forbidden'
  | 'client_filter_id_forbidden'
  | 'narrowing_required'
  | 'mutually_exclusive_query_fields'
  | 'scenario_name_too_short'
  | 'invalid_test_case_id'
  | 'invalid_launch_name'
  | 'text_too_long'
  | 'invalid_control_character'
  | 'invalid_time_window'
  | 'conflicting_time_window'
  | 'incomplete_time_range'
  | 'invalid_time_range'
  | 'window_exceeds_max'
  | 'invalid_status'
  | 'invalid_issue_type'
  | 'invalid_sort'
  | 'sort_not_enabled'
  | 'unsupported_sort'
  | 'invalid_page_size'
  | 'invalid_page'
  | 'page_depth_exceeded'
  | 'cursor_required'
  | 'invalid_cursor'
  | 'cursor_criteria_conflict'
  | 'too_many_launch_attributes'
  | 'too_many_item_attributes'
  | 'comma_not_supported'
  | 'invalid_attribute_syntax'
  | 'invalid_attribute_empty_key'
  | 'invalid_attribute_empty_value'
  | 'invalid_attribute_whitespace'
  | 'attribute_too_long'
  | 'forbidden_internal_attribute'
  | 'too_many_launch_or_keys'
  | 'item_same_key_unsupported'
  | 'query_url_too_long'
  // 401 — Authentication (retryable: false)
  | 'unauthorized'
  // 403 — Authorization (retryable: false)
  | 'project_forbidden'
  | 'item_forbidden'
  | 'forbidden'
  // 404 — Not found / disabled (retryable: false)
  | 'search_feature_disabled'
  | 'target_not_found'
  | 'target_launch_mismatch'
  | 'target_not_statistical_leaf'
  | 'target_excluded_launch'
  // 405 — Method not allowed (retryable: false)
  | 'method_not_allowed'
  // 409 — State / integrity conflict (retryable: false without user action)
  | 'anchor_filter_modified'
  | 'anchor_filter_deleted'
  | 'anchor_filter_recreated'
  | 'session_permission_changed'
  // 410 — Expired / unknown / evicted session (retryable: false — re-submit Page 1)
  | 'search_session_expired'
  // 429 — Concurrency saturated or abort drain-hold active (retryable: true)
  | 'search_busy'
  // 500 / 502 / 504 — Internal or upstream failures
  | 'upstream_unavailable'
  | 'upstream_integrity_error'
  | 'upstream_timeout'
  | 'internal_error';
```

---

## 3. Copy-Pasteable TypeScript Interfaces

```typescript
export interface ParsedAttributeToken {
  kind: 'kv' | 'tag';
  key: string | null;
  value: string;
}

export interface ExecutionSearchLaunchSummaryDto {
  launchId: number;
  name: string;
  number: number;
  mode: 'DEFAULT'; // DEBUG is strictly excluded in V3 search
  status: SearchableLaunchStatus;
  startTime: string; // RFC 3339 UTC ISO-8601
  endTime: string | null;
  /** Key:value launch attributes (internal `pf.seed_*` / `seed_*` stripped). */
  attributes: Array<{ key: string; value: string }>;
  /** Bare (keyless) launch tags. */
  tags: string[];
}

export interface ExecutionSearchNavigationDto {
  kind: NavigationKind;
  /** True when user can open EvidenceInspector via `/items/:itemId/evidence?launchId=...&mode=search_preview`. */
  canInspectEvidence: boolean;
  /** True ONLY when launch is qualified DEFAULT inside newest-400 Dashboard L1 window (optional secondary action; primary click does NOT mutate Dashboard!). */
  canAnchorInDashboard: boolean;
  scopeId: string | null;
  qualified: boolean;
  /** Explicit reason when launch is excluded from formal Dashboard cohorts. */
  exclusionReason:
    | 'interrupted'
    | 'adhoc'
    | 'excluded_by_policy'
    | 'unmatched_stream'
    | 'outside_overview_window'
    | 'zero_cases'
    | null;
  /** Zero-N+1 native ReportPortal item log deep link built from `pathNames.itemPaths[]`. */
  nativeItemUrl: string;
  nativeLaunchUrl: string;
}

export interface ExecutionSearchDefectDto {
  locator: string;
  typeRef: 'TO_INVESTIGATE' | 'PRODUCT_BUG' | 'AUTOMATION_BUG' | 'SYSTEM_ISSUE' | 'NO_DEFECT' | 'UNCLASSIFIED';
  shortName: string;
  longName: string;
  color: string;
  comment?: string;
}

export interface ExecutionSearchItemDto {
  /** Canonical stable physical key: `${project}:${launchId}:${itemId}`. */
  physicalKey: string;
  project: string;
  launchId: number;
  itemId: number;
  uuid: string;
  name: string;
  displayName: string;
  type: string;
  status: SearchableItemStatus;
  /** Logical identifier — NEVER use as unique row key! */
  testCaseId: string | null;
  testCaseHash: number | null;
  parameters: Array<{ key?: string; value: string }>;
  paramsLabel: string;
  suitePath: string;
  pathItemIds: number[];
  startTime: string;
  endTime: string | null;
  finalDurationMs: number | null;
  cumulativeDurationMs: number | null;
  retryOverheadMs: number;
  /** Always derived from `1 + raw.retries.length` (RP 5.15.6 omits `hasRetries` boolean in JSON). */
  attemptCount: number;
  hasRetries: boolean;
  hasNestedSteps: boolean;
  /** Item's OWN key:value attributes ONLY (never inherited launch attributes; `pf.seed_*`/`seed_*` stripped). */
  attributes: Record<string, string[]>;
  /** Item's OWN bare (keyless) tags ONLY (fixes `leafSelector.ts:161-162` gap). */
  tags: string[];
  /** Null for PASSED items and for SKIPPED rows with withheld auto-TI (`PD-DI-05`). */
  defect: ExecutionSearchDefectDto | null;
  /** True when RP's auto-assigned `ti*` defect on a SKIPPED item was withheld per PD-DI-05. */
  autoTiSuppressed: boolean;
  launch: ExecutionSearchLaunchSummaryDto;
  navigation: ExecutionSearchNavigationDto;
  /** True ONLY when >= 2 rows on THIS returned page share `(launchId, testCaseId)`. */
  pageDuplicateInLaunch: boolean;
}

export interface ExecutionSearchPaginationDto {
  page: number;
  pageSize: 25 | 50 | 100;
  maxPages: 200;
  returnedOnPage: number;
  /** Exact number ONLY when totalAccuracy is `'exact'` or `'exact_within_bounds'`; `null` otherwise. */
  totalElements: number | null;
  /** Populated ONLY when totalAccuracy is `'upper_bound'` (`rawTotal - cumulativeDropped`); `null` otherwise. */
  upperBoundTotalElements: number | null;
  /** Populated ONLY when totalElements is non-null; `null` otherwise. */
  totalPages: number | null;
  totalAccuracy: TotalAccuracy;
  hasNext: boolean;
  hasPrev: boolean;
  /** Opaque server-side cursor for fetching `page + 1`; null when `!hasNext` or `page === 200`. */
  nextCursor: string | null;
  /** Opaque server-side cursor for `page - 1` when server retains prior offset; UI primarily uses in-memory page cache. */
  prevCursor: string | null;
  sortApplied: 'startTime DESC, itemId DESC';
  postFilterActive: boolean;
  scannedRowsOnRequest: number;
  upstreamCallsOnRequest: number;
  postFilteredDroppedOnRequest: number;
  cumulativeDroppedInSession: number;
}

export interface ExecutionSearchCoverageDto {
  complete: boolean;
  truncationReasons: TruncationReason[];
  windowApplied: {
    preset: SearchWindowPreset;
    explicit: boolean;
    fromMs: number;
    toMs: number;
    fromIso: string;
    toIso: string;
    field: 'launch.startTime';
  };
  /** Total launches matching Step 1 launch filters (from RP `page.totalElements`). */
  candidateLaunchCount: number;
  /** Number of launches actually covered in this search session (<= maxLaunchCap). */
  coveredLaunchCount: number;
  /** Configured anchor filter horizon (`launchesLimit`, default 2,000; null in Path D). */
  anchorHorizonLimit: number | null;
  /** Configured launch cap (`200` in Strategy A+, `18` in Path D). */
  maxLaunchCap: number;
  /** Launches dropped because their rank exceeded anchorHorizonLimit (2,000). */
  horizonExcludedCount: number;
  /** Launches dropped because adding their IDs would push upstream encoded URL > 4,096 ASCII bytes. */
  urlTrimmedCount: number;
  /** Encoded upstream request-target length in ASCII bytes (Strategy A+ diagnostic proof; <= 4096). */
  upstreamUrlBytes: number | null;
  includeInterrupted: boolean;
  excludedLaunchKinds: Array<'DEBUG' | 'IN_PROGRESS' | 'INTERRUPTED'>;
  /** Path D only: launch IDs inside covered set whose upstream call failed. */
  failedLaunchIds: number[];
  /** Path D only: launch IDs inside covered set not yet fetched when scan/time budget hit. */
  unscannedLaunchIds: number[];
  /** Anchor validation proof for Strategy A+. */
  anchorValidation: {
    validated: boolean;
    postChecked: boolean;
    filterName: string | null;
    note: string;
  } | null;
}

export interface ExecutionSearchWarningDto {
  code: SearchWarningCode;
  message: string;
}

export interface ExecutionSearchResponseDto {
  schemaVersion: '3.0';
  collectedAt: string;
  project: string;
  executionMode: ExecutionSearchMode;
  fallbackReason: FallbackReason | null;
  consistencyStatus: ConsistencyStatus;
  sessionExpiresAt: string | null;
  /** Echo of normalized structural criteria (safe for client state reconciliation; never logged server-side). */
  appliedCriteria: {
    scenarioName: string | null;
    testCaseId: string | null;
    launchName: string | null;
    includeInterrupted: boolean;
    lattr: ParsedAttributeToken[];
    iattr: ParsedAttributeToken[];
    /** Empty array `[]` means unfiltered (matches all 4 allowed `SearchableItemStatus` values). */
    statuses: SearchableItemStatus[];
    issueTypes: string[];
    hasRetries: boolean | null;
    sort: EnabledSearchSort;
  };
  items: ExecutionSearchItemDto[];
  pagination: ExecutionSearchPaginationDto;
  coverage: ExecutionSearchCoverageDto;
  warnings: ExecutionSearchWarningDto[];
}

export interface ExecutionFacetListDto {
  source: 'launch' | 'item';
  kind: 'keys' | 'values';
  key: string | null;
  items: string[];
  truncated: boolean;
  maxItems: 50;
  /** Always false: suggestions are bounded samples, NEVER a complete value set. */
  complete: false;
  /** Always false: dynamic cross-launch facet counts are prohibited (Path E banned). */
  countsAvailable: false;
}

export interface ExecutionFacetsResponseDto {
  schemaVersion: '3.0';
  collectedAt: string;
  project: string;
  cached: boolean;
  anchorFilterStatus: 'configured_valid' | 'never_configured' | 'modified' | 'deleted' | 'operator_restricted' | 'unknown';
  launch: ExecutionFacetListDto | null;
  item: ExecutionFacetListDto | null;
}

/** Backward-compatible extension on `ItemEvidenceDto` for `mode=search_preview`. */
export interface ItemEvidenceLaunchContextDto {
  launchId: number;
  name: string;
  number: number;
  mode: 'DEFAULT';
  /** Uses `CompletedLaunchStatus` (`STOPPED`/`CANCELLED` may only appear via existing `mode=full` or direct completed-launch lookup; `/executions/search` emits `SearchableLaunchStatus` only). */
  status: CompletedLaunchStatus;
  startTime: string;
  endTime: string | null;
  scopeId: string | null;
  qualified: boolean;
  diagnosticKind: 'interrupted' | 'adhoc' | 'excluded' | 'debug' | null;
  excludedReason: string | null;
  inOverviewWindow: boolean | null; // null when mode=search_preview skips 400-launch scan
}

export interface SearchPreviewEvidenceResponseDto {
  schemaVersion: '3.0';
  mode: 'search_preview' | 'full';
  collectedAt: string;
  project: string;
  launchId: number;
  /** Verified canonical tuple `(project, launchId, itemId)`. */
  physicalKey: string;
  item: {
    itemId: number;
    uuid: string;
    launchId: number;
    name: string;
    displayName: string;
    type: string;
    status: SearchableItemStatus;
    testCaseId: string | null;
    testCaseHash: number | null;
    codeRef: string | null;
    parameters: Array<{ key?: string; value: string }>;
    paramsLabel: string;
    pathItemIds: number[];
    suitePath: string;
    startTime: string;
    endTime: string | null;
    finalDurationMs: number | null;
    priorAttemptsDurationMs: number;
    cumulativeDurationMs: number | null;
    retryOverheadMs: number;
    attemptCount: number;
    hasRetries: boolean;
    firstAttemptStatus: SearchableItemStatus;
    retryRecovered: boolean;
    retryExhausted: boolean;
    retries: Array<{ id: number; status: string; startTime: string; endTime: string | null; durationMs: number | null }>;
    attributes: Record<string, string[]>;
    /** Bare (keyless) own item tags. */
    tags: string[];
    defect: ExecutionSearchDefectDto | null;
    autoTiSuppressed: boolean;
    launchCardinality: number | null; // null in search_preview (full launch leaves not downloaded)
    isAmbiguousInLaunch: boolean | null;
  };
  launchContext: ItemEvidenceLaunchContextDto;
  /** Always `[]` unless `mode=full` loaded full launch leaves. */
  ambiguousLaunchRecords: unknown[];
  baselineLaunchId: number | null;
  baselineStatus: EvidenceBaselineStatus;
  baselineRecords: unknown[];
  logsStatus: 'loaded' | 'empty' | 'unavailable';
  logs: Array<{ id: number; time: string; level: string; message: string }>;
  history: unknown[];
  historyMeta: {
    depthRequested: number;
    filteredToCohort: boolean;
    hashCollisionFilteredCount: number;
    exactIdUsed: boolean;
    cohortRunsChecked: number;
  };
  nativeItemUrl: string;
  nativeLaunchUrl: string;
}

/** Canonical structured error envelope returned for ALL 4xx/5xx responses. Never echoes raw query text! */
export interface SearchErrorResponseDto {
  schemaVersion: '3.0';
  error: SearchErrorCode;
  httpStatus: number;
  message: string;
  fields: string[];
  retryable: boolean;
  retryAfterSeconds?: number;
  consistencyStatus?: ConsistencyStatus;
  /** Optional non-sensitive structured metadata (never contains raw user query text or secrets!). */
  details?: Record<string, string | number | boolean | null>;
  /** True when user can safely re-submit with `fallbackMode=bounded_path_d` (`K <= 18`). */
  canOptInBoundedFallback?: boolean;
  boundedFallbackMaxLaunches?: 18;
}
```

---

## 4. Complete JSON Response Examples (All 11 Required Scenarios)

### (a) Strategy A+ Normal Page (`200 OK`, `totalAccuracy: "exact"`)
*Request:* `GET /portfolio/api/projects/clearing/executions/search?scenarioName=variation%20margin&lattr=pf.env%3Asit&status=FAILED&pageSize=25`

```json
{
  "schemaVersion": "3.0",
  "collectedAt": "2026-12-05T12:10:00.000Z",
  "project": "clearing",
  "executionMode": "strategy_a_plus",
  "fallbackReason": null,
  "consistencyStatus": "stable",
  "sessionExpiresAt": "2026-12-05T12:15:00.000Z",
  "appliedCriteria": {
    "scenarioName": "variation margin",
    "testCaseId": null,
    "launchName": null,
    "includeInterrupted": false,
    "lattr": [{ "kind": "kv", "key": "pf.env", "value": "sit" }],
    "iattr": [],
    "statuses": ["FAILED"],
    "issueTypes": [],
    "hasRetries": null,
    "sort": "startTime_desc"
  },
  "items": [
    {
      "physicalKey": "clearing:4235:42806",
      "project": "clearing",
      "launchId": 4235,
      "itemId": 42806,
      "uuid": "6c962986-c0dc-40bb-82c0-189ce601b3cf",
      "name": "Verify variation margin call settlement",
      "displayName": "Verify variation margin call settlement",
      "type": "STEP",
      "status": "FAILED",
      "testCaseId": "TC-VM-001",
      "testCaseHash": 1540291362,
      "parameters": [{ "key": "currency", "value": "HKD" }],
      "paramsLabel": "currency=HKD",
      "suitePath": "Feature: Margin Calculation",
      "pathItemIds": [42788],
      "startTime": "2026-12-05T08:05:12.100Z",
      "endTime": "2026-12-05T08:05:14.420Z",
      "finalDurationMs": 2320,
      "cumulativeDurationMs": 4120,
      "retryOverheadMs": 1800,
      "attemptCount": 2,
      "hasRetries": true,
      "hasNestedSteps": true,
      "attributes": { "component": ["margin-calc"], "layer": ["api"] },
      "tags": ["smoke-tag"],
      "defect": {
        "locator": "pb001",
        "typeRef": "PRODUCT_BUG",
        "shortName": "PB",
        "longName": "Product Bug",
        "color": "#ec3900"
      },
      "autoTiSuppressed": false,
      "launch": {
        "launchId": 4235,
        "name": "eod-batch-sit-regression",
        "number": 104,
        "mode": "DEFAULT",
        "status": "FAILED",
        "startTime": "2026-12-05T08:00:00.000Z",
        "endTime": "2026-12-05T08:12:00.000Z",
        "attributes": [
          { "key": "pf.env", "value": "sit" },
          { "key": "pf.ref", "value": "batch:2026:01" }
        ],
        "tags": []
      },
      "navigation": {
        "kind": "evidence_inspector",
        "canInspectEvidence": true,
        "canAnchorInDashboard": true,
        "scopeId": "stream:ccd-regression-sit",
        "qualified": true,
        "exclusionReason": null,
        "nativeItemUrl": "/ui/#clearing/launches/all/4235/42788/42806/log",
        "nativeLaunchUrl": "/ui/#clearing/launches/all/4235"
      },
      "pageDuplicateInLaunch": false
    }
  ],
  "pagination": {
    "page": 1,
    "pageSize": 25,
    "maxPages": 200,
    "returnedOnPage": 25,
    "totalElements": 62,
    "upperBoundTotalElements": null,
    "totalPages": 3,
    "totalAccuracy": "exact",
    "hasNext": true,
    "hasPrev": false,
    "nextCursor": "s1.exampleOpaqueTokenPage2_0000000000000000000000",
    "prevCursor": null,
    "sortApplied": "startTime DESC, itemId DESC",
    "postFilterActive": false,
    "scannedRowsOnRequest": 25,
    "upstreamCallsOnRequest": 3,
    "postFilteredDroppedOnRequest": 0,
    "cumulativeDroppedInSession": 0
  },
  "coverage": {
    "complete": true,
    "truncationReasons": [],
    "windowApplied": {
      "preset": "14d",
      "explicit": false,
      "fromMs": 1763727000000,
      "toMs": 1764936600000,
      "fromIso": "2026-11-21T12:10:00.000Z",
      "toIso": "2026-12-05T12:10:00.000Z",
      "field": "launch.startTime"
    },
    "candidateLaunchCount": 18,
    "coveredLaunchCount": 18,
    "anchorHorizonLimit": 2000,
    "maxLaunchCap": 200,
    "horizonExcludedCount": 0,
    "urlTrimmedCount": 0,
    "upstreamUrlBytes": 398,
    "includeInterrupted": false,
    "excludedLaunchKinds": ["DEBUG", "IN_PROGRESS", "INTERRUPTED"],
    "failedLaunchIds": [],
    "unscannedLaunchIds": [],
    "anchorValidation": {
      "validated": true,
      "postChecked": false,
      "filterName": "qi-all-default-launches",
      "note": "Validated Launch filter condition (number gte 1) and sort (startTime DESC) immediately prior to query."
    }
  },
  "warnings": []
}
```

### (b) Strategy A+ with `iattr` Post-Filter (`200 OK`, `totalAccuracy: "upper_bound"` from Page 1!)
*Request:* `GET /portfolio/api/projects/clearing/executions/search?lattr=pf.env%3Asit&iattr=component%3Amargin-calc&pageSize=50` *(Here `status` is omitted — echoed as `"statuses": []`, meaning unfiltered across all 4 allowed statuses. On Page 1, `100` raw candidate rows were scanned and `12` inherited launch-attribute rows were dropped, tightening `upperBoundTotalElements` from raw `1,777` down to `1,765`. Note: even if `0` rows had dropped on Page 1, `totalElements` would **still** be `null` and `totalAccuracy` **still** `"upper_bound"` immediately on Page 1 because later candidate pages are unscanned!)*

```json
{
  "schemaVersion": "3.0",
  "collectedAt": "2026-12-05T12:11:00.000Z",
  "project": "clearing",
  "executionMode": "strategy_a_plus",
  "fallbackReason": null,
  "consistencyStatus": "stable",
  "sessionExpiresAt": "2026-12-05T12:16:00.000Z",
  "appliedCriteria": {
    "scenarioName": null,
    "testCaseId": null,
    "launchName": null,
    "includeInterrupted": false,
    "lattr": [{ "kind": "kv", "key": "pf.env", "value": "sit" }],
    "iattr": [{ "kind": "kv", "key": "component", "value": "margin-calc" }],
    "statuses": [],
    "issueTypes": [],
    "hasRetries": null,
    "sort": "startTime_desc"
  },
  "items": [],
  "pagination": {
    "page": 1,
    "pageSize": 50,
    "maxPages": 200,
    "returnedOnPage": 50,
    "totalElements": null,
    "upperBoundTotalElements": 1765,
    "totalPages": null,
    "totalAccuracy": "upper_bound",
    "hasNext": true,
    "hasPrev": false,
    "nextCursor": "s1.exampleOpaqueIattrPage2_0000000000000000000000",
    "prevCursor": null,
    "sortApplied": "startTime DESC, itemId DESC",
    "postFilterActive": true,
    "scannedRowsOnRequest": 100,
    "upstreamCallsOnRequest": 3,
    "postFilteredDroppedOnRequest": 12,
    "cumulativeDroppedInSession": 12
  },
  "coverage": {
    "complete": true,
    "truncationReasons": [],
    "windowApplied": {
      "preset": "14d",
      "explicit": false,
      "fromMs": 1763727060000,
      "toMs": 1764936660000,
      "fromIso": "2026-11-21T12:11:00.000Z",
      "toIso": "2026-12-05T12:11:00.000Z",
      "field": "launch.startTime"
    },
    "candidateLaunchCount": 180,
    "coveredLaunchCount": 180,
    "anchorHorizonLimit": 2000,
    "maxLaunchCap": 200,
    "horizonExcludedCount": 0,
    "urlTrimmedCount": 0,
    "upstreamUrlBytes": 1264,
    "includeInterrupted": false,
    "excludedLaunchKinds": ["DEBUG", "IN_PROGRESS", "INTERRUPTED"],
    "failedLaunchIds": [],
    "unscannedLaunchIds": [],
    "anchorValidation": {
      "validated": true,
      "postChecked": true,
      "filterName": "qi-all-default-launches",
      "note": "Validated Launch filter before and after item query."
    }
  },
  "warnings": [
    {
      "code": "iattr_post_filter_active",
      "message": "Case tags are verified strictly against each test item's own attributes. Exact total is withheld until all candidate pages are checked."
    }
  ]
}
```
*(Note: `"items"` abbreviated to `[]` above for brevity; actual payload contains the 50 normalized `ExecutionSearchItemDto` rows.)*

### (c) Path D Bounded Fallback (`200 OK`, `K <= 18` Serial K-Way Merge)
*Request:* `GET /portfolio/api/projects/sandbox_app/executions/search?status=FAILED&window=30d&pageSize=50` *(Project never configured with `qi-all-default-launches`; `42` candidate launches matched, capped at newest `18`.)*

```json
{
  "schemaVersion": "3.0",
  "collectedAt": "2026-12-05T12:12:00.000Z",
  "project": "sandbox_app",
  "executionMode": "path_d_bounded",
  "fallbackReason": "anchor_filter_never_configured",
  "consistencyStatus": "stable",
  "sessionExpiresAt": "2026-12-05T12:17:00.000Z",
  "appliedCriteria": {
    "scenarioName": null,
    "testCaseId": null,
    "launchName": null,
    "includeInterrupted": false,
    "lattr": [],
    "iattr": [],
    "statuses": ["FAILED"],
    "issueTypes": [],
    "hasRetries": null,
    "sort": "startTime_desc"
  },
  "items": [],
  "pagination": {
    "page": 1,
    "pageSize": 50,
    "maxPages": 200,
    "returnedOnPage": 50,
    "totalElements": 143,
    "upperBoundTotalElements": null,
    "totalPages": 3,
    "totalAccuracy": "exact_within_bounds",
    "hasNext": true,
    "hasPrev": false,
    "nextCursor": "s1.exampleOpaquePathDPage2_0000000000000000000000",
    "prevCursor": null,
    "sortApplied": "startTime DESC, itemId DESC",
    "postFilterActive": false,
    "scannedRowsOnRequest": 143,
    "upstreamCallsOnRequest": 19,
    "postFilteredDroppedOnRequest": 0,
    "cumulativeDroppedInSession": 0
  },
  "coverage": {
    "complete": false,
    "truncationReasons": ["fallback_launch_cap_exceeded"],
    "windowApplied": {
      "preset": "30d",
      "explicit": true,
      "fromMs": 1762344720000,
      "toMs": 1764936720000,
      "fromIso": "2026-11-05T12:12:00.000Z",
      "toIso": "2026-12-05T12:12:00.000Z",
      "field": "launch.startTime"
    },
    "candidateLaunchCount": 42,
    "coveredLaunchCount": 18,
    "anchorHorizonLimit": null,
    "maxLaunchCap": 18,
    "horizonExcludedCount": 0,
    "urlTrimmedCount": 0,
    "upstreamUrlBytes": null,
    "includeInterrupted": false,
    "excludedLaunchKinds": ["DEBUG", "IN_PROGRESS", "INTERRUPTED"],
    "failedLaunchIds": [],
    "unscannedLaunchIds": [],
    "anchorValidation": null
  },
  "warnings": []
}
```

### (d) Partial Coverage / Multi-Bound Truncation (`200 OK`, `200` Cap + `2,000` Horizon + `4,096 B` URL + Scan Budget Exhausted)
*Scenario:* 540 matching launches in a 2,400-launch project, long CJK `scenarioName` forces trimming from `200` down to `85` newest in-horizon IDs (`<= 4,096 B`), and `iattr` post-filter exhausts `MAX_UPSTREAM_ITEM_PAGES_PER_REQUEST = 5` with `0` surviving rows yet more candidate pages remaining.

```json
{
  "schemaVersion": "3.0",
  "collectedAt": "2026-12-05T12:13:00.000Z",
  "project": "clearing",
  "executionMode": "strategy_a_plus",
  "fallbackReason": null,
  "consistencyStatus": "stable",
  "sessionExpiresAt": "2026-12-05T12:18:00.000Z",
  "appliedCriteria": {
    "scenarioName": "保證金結算驗證...",
    "testCaseId": null,
    "launchName": null,
    "includeInterrupted": true,
    "lattr": [],
    "iattr": [{ "kind": "tag", "key": null, "value": "rare-tag" }],
    "statuses": ["FAILED"],
    "issueTypes": [],
    "hasRetries": null,
    "sort": "startTime_desc"
  },
  "items": [],
  "pagination": {
    "page": 1,
    "pageSize": 50,
    "maxPages": 200,
    "returnedOnPage": 0,
    "totalElements": null,
    "upperBoundTotalElements": null,
    "totalPages": null,
    "totalAccuracy": "partial_coverage",
    "hasNext": true,
    "hasPrev": false,
    "nextCursor": "s1.exampleOpaqueContinueScan_0000000000000000000",
    "prevCursor": null,
    "sortApplied": "startTime DESC, itemId DESC",
    "postFilterActive": true,
    "scannedRowsOnRequest": 500,
    "upstreamCallsOnRequest": 8,
    "postFilteredDroppedOnRequest": 500,
    "cumulativeDroppedInSession": 500
  },
  "coverage": {
    "complete": false,
    "truncationReasons": [
      "launch_cap_exceeded",
      "anchor_horizon_exceeded",
      "upstream_url_budget_exceeded",
      "scan_budget_exceeded"
    ],
    "windowApplied": {
      "preset": "90d",
      "explicit": true,
      "fromMs": 1757160780000,
      "toMs": 1764936780000,
      "fromIso": "2026-09-06T12:13:00.000Z",
      "toIso": "2026-12-05T12:13:00.000Z",
      "field": "launch.startTime"
    },
    "candidateLaunchCount": 540,
    "coveredLaunchCount": 85,
    "anchorHorizonLimit": 2000,
    "maxLaunchCap": 200,
    "horizonExcludedCount": 14,
    "urlTrimmedCount": 101,
    "upstreamUrlBytes": 4091,
    "includeInterrupted": true,
    "excludedLaunchKinds": ["DEBUG", "IN_PROGRESS"],
    "failedLaunchIds": [],
    "unscannedLaunchIds": [],
    "anchorValidation": {
      "validated": true,
      "postChecked": true,
      "filterName": "qi-all-default-launches",
      "note": "Validated Launch filter before and after item query."
    }
  },
  "warnings": [
    {
      "code": "iattr_post_filter_active",
      "message": "Case tags are verified strictly against each test item's own attributes."
    },
    {
      "code": "empty_slice_more_available",
      "message": "No matching executions were found in the first 500 scanned candidates. More candidates remain; continue scanning or narrow your filters."
    }
  ]
}
```

### (e) `409 Conflict` — `anchor_filter_modified`
```json
{
  "schemaVersion": "3.0",
  "error": "anchor_filter_modified",
  "httpStatus": 409,
  "message": "The project's required search anchor filter does not match its expected Launch condition (number >= 1, sorted by startTime descending). Restore the filter or opt into bounded fallback (up to 18 launches).",
  "fields": [],
  "retryable": false,
  "details": {
    "filterName": "qi-all-default-launches",
    "violation": "conditions_or_sort_mismatch"
  },
  "canOptInBoundedFallback": true,
  "boundedFallbackMaxLaunches": 18
}
```

### (f) `409 Conflict` — `anchor_filter_deleted` *(Distinct from `never_configured`!)*
```json
{
  "schemaVersion": "3.0",
  "error": "anchor_filter_deleted",
  "httpStatus": 409,
  "message": "The project's previously configured search anchor filter is no longer present in ReportPortal. Recreate the filter or explicitly run a bounded fallback search (up to 18 launches).",
  "fields": [],
  "retryable": false,
  "details": {
    "filterName": "qi-all-default-launches",
    "provenance": "declarative_config"
  },
  "canOptInBoundedFallback": true,
  "boundedFallbackMaxLaunches": 18
}
```
*(When deleted and recreated with a new ID mid-session on Page 2+, `error` is `"anchor_filter_recreated"` with `consistencyStatus: "stale_refresh_required"`.)*

### (g) `429 Too Many Requests` — `search_busy`
*Response header:* `Retry-After: 2`
```json
{
  "schemaVersion": "3.0",
  "error": "search_busy",
  "httpStatus": 429,
  "message": "Another cross-launch search is currently in progress. Please wait briefly and try again.",
  "fields": [],
  "retryable": true,
  "retryAfterSeconds": 2
}
```

### (h) `400 Bad Request` — Structured Validation Errors

#### (h1) `narrowing_required` (automatic default `14d` window alone with empty text)
```json
{
  "schemaVersion": "3.0",
  "error": "narrowing_required",
  "httpStatus": 400,
  "message": "Enter a scenario name or Test Case ID, or apply at least one explicit filter (such as an explicit time window, launch name, status, or tag) before searching.",
  "fields": ["scenarioName", "testCaseId", "window"],
  "retryable": false
}
```

#### (h2) `comma_not_supported`
```json
{
  "schemaVersion": "3.0",
  "error": "comma_not_supported",
  "httpStatus": 400,
  "message": "Attribute keys and values cannot contain commas. Submit separate tag entries instead.",
  "fields": ["lattr"],
  "retryable": false
}
```

#### (h3) `scenario_name_too_short`
```json
{
  "schemaVersion": "3.0",
  "error": "scenario_name_too_short",
  "httpStatus": 400,
  "message": "Scenario name contains search requires at least 2 non-whitespace characters.",
  "fields": ["scenarioName"],
  "retryable": false,
  "details": { "minNonWhitespaceChars": 2 }
}
```

#### (h4) `too_many_launch_or_keys`
```json
{
  "schemaVersion": "3.0",
  "error": "too_many_launch_or_keys",
  "httpStatus": 400,
  "message": "At most 1 Launch attribute key may have multiple OR values per search.",
  "fields": ["lattr"],
  "retryable": false,
  "details": { "maxOrKeys": 1, "suppliedOrKeyCount": 2 }
}
```

#### (h5) `client_launch_ids_forbidden`
```json
{
  "schemaVersion": "3.0",
  "error": "client_launch_ids_forbidden",
  "httpStatus": 400,
  "message": "Caller-supplied launch ID lists are not permitted. Use the opaque server continuation cursor returned by page 1.",
  "fields": ["launchSnapshotIds"],
  "retryable": false
}
```

#### (h6) `sort_not_enabled` vs `unsupported_sort`
```json
{
  "schemaVersion": "3.0",
  "error": "sort_not_enabled",
  "httpStatus": 400,
  "message": "Requested sort order is not enabled in this release. Use startTime_desc.",
  "fields": ["sort"],
  "retryable": false
}
```

### (i) `401 Unauthorized` & `403 Forbidden`
*401 (`WWW-Authenticate: Bearer`):*
```json
{
  "schemaVersion": "3.0",
  "error": "unauthorized",
  "httpStatus": 401,
  "message": "Valid ReportPortal session token required.",
  "fields": [],
  "retryable": false
}
```
*403 (`project_forbidden` — triggers full client state wipe):*
```json
{
  "schemaVersion": "3.0",
  "error": "project_forbidden",
  "httpStatus": 403,
  "message": "Viewer is not authorized to access this project.",
  "fields": ["project"],
  "retryable": false
}
```
*403 (`item_forbidden` on detail endpoint — row-level notice only, keeps project search session):*
```json
{
  "schemaVersion": "3.0",
  "error": "item_forbidden",
  "httpStatus": 403,
  "message": "You do not have permission to view evidence for this execution.",
  "fields": ["itemId", "launchId"],
  "retryable": false
}
```

### (j) `404 Not Found` (Detail Ownership / Deletion) & `410 Gone` (`search_session_expired`)
*404 (`target_launch_mismatch` — never substitutes a different execution!):*
```json
{
  "schemaVersion": "3.0",
  "error": "target_launch_mismatch",
  "httpStatus": 404,
  "message": "The requested test execution does not belong to the specified launch and cannot be opened.",
  "fields": ["launchId", "itemId"],
  "retryable": false
}
```
*410 (`search_session_expired` — expired, evicted, pod restarted, or cross-viewer cursor):*
```json
{
  "schemaVersion": "3.0",
  "error": "search_session_expired",
  "httpStatus": 410,
  "message": "This search pagination session has expired or is no longer valid. Run the search again to start a fresh session.",
  "fields": ["cursor"],
  "retryable": false,
  "consistencyStatus": "stale_refresh_required"
}
```

### (k) `502 Bad Gateway` & `504 Gateway Timeout`
*502 (`upstream_unavailable`):*
```json
{
  "schemaVersion": "3.0",
  "error": "upstream_unavailable",
  "httpStatus": 502,
  "message": "ReportPortal upstream service could not complete the request. Please try again shortly.",
  "fields": [],
  "retryable": true
}
```
*504 (`upstream_timeout` — 10 s single-call or 12 s total deadline exceeded):*
```json
{
  "schemaVersion": "3.0",
  "error": "upstream_timeout",
  "httpStatus": 504,
  "message": "The search exceeded the 12-second time limit. Narrow the date window, launch tags, or scenario text and try again.",
  "fields": [],
  "retryable": true,
  "details": { "deadlineMs": 12000 }
}
```
