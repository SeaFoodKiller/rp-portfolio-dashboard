/**
 * Shared V3 Cross-Launch Test Execution Search DTO & Enum contracts (`3.0.0-rc2` + §4.2 decisions 3a–3g).
 *
 * Consumed by both `bff/src/**` and `prototype/src/**`.
 * Source of truth: `API_SCHEMA_V3.md`, `BACKEND_CONTRACT_V3.md`, `HUMAN_ACCEPTANCE_RECORD.md`.
 */

/** Canonical execution engine chosen for a search session. */
export type ExecutionSearchMode = 'strategy_a_plus' | 'path_d_bounded';

/** Allowed item execution statuses in V3 cross-launch search. */
export type SearchableItemStatus = 'PASSED' | 'FAILED' | 'SKIPPED' | 'INTERRUPTED';

/**
 * Completed DEFAULT launch statuses admitted by V3 `/executions/search`
 * (`INTERRUPTED` only when `includeInterrupted=true`).
 * `STOPPED` and `CANCELLED` are excluded from cross-launch search results in MVP.
 */
export type SearchableLaunchStatus = 'PASSED' | 'FAILED' | 'INTERRUPTED';

/**
 * Completed DEFAULT launch statuses observable on `/items/:itemId/evidence`.
 * `DEBUG` and `IN_PROGRESS` return `404 target_excluded_launch` in `mode=search_preview`.
 */
export type CompletedLaunchStatus = SearchableLaunchStatus | 'STOPPED' | 'CANCELLED';

/** Sole canonical `baselineStatus` union for `/items/:itemId/evidence` responses. */
export type EvidenceBaselineStatus =
  | 'loaded'
  | 'none_in_cohort'
  | 'not_applicable_excluded_launch'
  | 'outside_window'
  | 'deferred_preview';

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

/** Exact 5-state pagination count honesty enum (enforced from Page 1). */
export type TotalAccuracy =
  | 'exact'
  | 'exact_within_bounds'
  | 'upper_bound'
  | 'unknown'
  | 'partial_coverage';

/** Machine-readable reasons why result coverage is incomplete or bounded. */
export type TruncationReason =
  | 'launch_cap_exceeded'
  | 'estimated_item_budget_exceeded'
  | 'anchor_horizon_exceeded'
  | 'upstream_url_budget_exceeded'
  | 'fallback_launch_cap_exceeded'
  | 'scan_budget_exceeded'
  | 'deadline_exceeded'
  | 'partial_launch_failure'
  | 'page_depth_limit_reached';

/** Exact reason why Path D bounded fallback (`K <= 18`) executed. */
export type FallbackReason =
  | 'anchor_filter_never_configured'
  | 'operator_filter_id_restricted'
  | 'explicit_user_opt_in';

/** Cross-page consistency state of an execution search session. */
export type ConsistencyStatus = 'stable' | 'drift_detected' | 'stale_refresh_required';

/** Row-level detail navigation capability (primary click preserves Dashboard context in V3). */
export type NavigationKind =
  | 'evidence_inspector'
  | 'evidence_inspector_readonly'
  | 'native_rp_only';

/** Non-fatal structured warning codes returned in `warnings[]`. */
export type SearchWarningCode =
  | 'skipped_auto_ti_included'
  | 'unexpected_non_leaf_filtered'
  | 'result_set_changed_during_paging'
  | 'empty_slice_more_available'
  | 'partial_launch_failure_order_gap'
  | 'horizon_boundary_tie_ambiguous'
  | 'iattr_post_filter_active'
  | 'test_case_id_hash_guard_active';

/** Project-level anchor filter observation status for facets response. */
export type SearchAnchorFilterStatus =
  | 'configured_valid'
  | 'never_configured'
  | 'modified'
  | 'deleted'
  | 'operator_restricted'
  | 'unknown';

/** Canonical machine-readable error codes across search, facets, and evidence preview endpoints. */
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

/** Non-sensitive per-project feature flags surfaced on `ProjectOverviewDto`. */
export interface ProjectSearchCapabilitiesDto {
  crossLaunchSearchEnabled: boolean;
  crossLaunchFacetsEnabled?: boolean;
}

export interface ParsedAttributeToken {
  kind: 'kv' | 'tag';
  key: string | null;
  value: string;
}

export interface ExecutionSearchLaunchSummaryDto {
  launchId: number;
  name: string;
  number: number;
  mode: 'DEFAULT';
  status: SearchableLaunchStatus;
  startTime: string;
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
  /** True ONLY when launch is qualified DEFAULT confirmed inside newest-400 Dashboard L1 window. */
  canAnchorInDashboard: boolean;
  scopeId: string | null;
  qualified: boolean;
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
  /** Logical identifier — NEVER use as unique row key. */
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
  /** Derived from `1 + raw.retries.length`. */
  attemptCount: number;
  hasRetries: boolean;
  hasNestedSteps: boolean;
  /** Item's OWN key:value attributes ONLY (never inherited launch attributes; `pf.seed_*`/`seed_*` stripped). */
  attributes: Record<string, string[]>;
  /** Item's OWN bare (keyless) tags ONLY. */
  tags: string[];
  /** Null for PASSED items and for SKIPPED rows with withheld auto-TI (`PD-DI-05`). */
  defect: ExecutionSearchDefectDto | null;
  /** True when RP's auto-assigned `ti*` defect on a SKIPPED item was withheld per PD-DI-05. */
  autoTiSuppressed: boolean;
  launch: ExecutionSearchLaunchSummaryDto;
  navigation: ExecutionSearchNavigationDto;
  /** True ONLY when >= 2 rows on THIS returned page share `${launchId}::${testCaseId}` (Decision 3g). */
  pageDuplicateInLaunch: boolean;
}

export interface ExecutionSearchPaginationDto {
  page: number;
  pageSize: 25 | 50 | 100;
  maxPages: 200;
  returnedOnPage: number;
  /** Exact number ONLY when `totalAccuracy` is `'exact'` or `'exact_within_bounds'`; `null` otherwise. */
  totalElements: number | null;
  /** Populated ONLY when `totalAccuracy` is `'upper_bound'`; `null` otherwise. */
  upperBoundTotalElements: number | null;
  /** Populated ONLY when `totalElements` is non-null; `null` otherwise. */
  totalPages: number | null;
  totalAccuracy: TotalAccuracy;
  hasNext: boolean;
  hasPrev: boolean;
  /** Opaque server-side cursor for fetching `page + 1`; `null` when `!hasNext` or `page === 200`. */
  nextCursor: string | null;
  /** Opaque server-side cursor for `page - 1` (null in MVP; UI retains prior pages in memory). */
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
  /** Number of launches actually covered in this search session (`<= maxLaunchCap`). */
  coveredLaunchCount: number;
  /** Configured anchor filter horizon (`launchesLimit`, default 2,000; `null` in Path D). */
  anchorHorizonLimit: number | null;
  /** Configured launch cap (`200` in Strategy A+, `18` in Path D). */
  maxLaunchCap: number;
  /** Launches dropped because their rank exceeded `anchorHorizonLimit`. */
  horizonExcludedCount: number;
  /** Launches dropped because adding their IDs would push upstream encoded URL > `maxUpstreamUrlBytes`. */
  urlTrimmedCount: number;
  /** Launches dropped because cumulative `statistics.executions.total` exceeded `maxEstimatedItems` (always keeps >= 1 launch). */
  itemBudgetTrimmedCount?: number;
  /** Sum of Step 1 `statistics.executions.total` across actually covered launches (Strategy A+ diagnostic proof). */
  estimatedCoveredItems?: number;
  /** Configured cumulative estimated test-case safety guard (`SEARCH_MAX_ESTIMATED_ITEMS`, default `8000`; `null` in Path D). */
  maxEstimatedItems?: number | null;
  /** Encoded upstream request-target length in ASCII bytes (Strategy A+ diagnostic proof; `<= 4096`). */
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
  /** Always true: suggestions are bounded samples, never complete value sets. */
  isSample: true;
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
  anchorFilterStatus: SearchAnchorFilterStatus;
  launch: ExecutionFacetListDto | null;
  item: ExecutionFacetListDto | null;
  /** Non-fatal degradation notices when an upstream suggestion call failed (manual input remains usable). */
  warnings: string[];
}

/** Backward-compatible extension on `ItemEvidenceDto` for `mode=search_preview`. */
export interface ItemEvidenceLaunchContextDto {
  launchId: number;
  /** Alias matching `number` for UI ergonomics. */
  launchNumber: number;
  name: string;
  number: number;
  mode: 'DEFAULT';
  status: CompletedLaunchStatus;
  startTime: string;
  endTime: string | null;
  /** Key:value launch attributes (internal `pf.seed_*` / `seed_*` stripped). */
  attributes: Array<{ key: string; value: string }>;
  /** Bare (keyless) launch tags. */
  tags: string[];
  scopeId: string | null;
  qualified: boolean;
  diagnosticKind: 'interrupted' | 'adhoc' | 'excluded' | 'debug' | null;
  excludedReason: string | null;
  inOverviewWindow: boolean | null;
}

/** On-demand bounded log entry for `mode=search_preview` (Decision 3f). */
export interface SearchPreviewLogEntryDto {
  id: number;
  time: string;
  level: string;
  message: string;
  /** Present and true when `message` was truncated by entry (8,192 chars) or total payload (65,536 chars) cap. */
  truncated?: boolean;
}

export interface SearchPreviewEvidenceResponseDto {
  schemaVersion: '3.0';
  mode: 'search_preview' | 'full';
  collectedAt: string;
  project: string;
  launchId: number;
  /** Verified canonical tuple `${project}:${launchId}:${itemId}`. */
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
    /** Always `null` in `mode=search_preview` (Decision 3g: full launch leaves are not scanned). */
    launchCardinality: number | null;
    /** Always `null` in `mode=search_preview` (Decision 3g). */
    isAmbiguousInLaunch: boolean | null;
  };
  launchContext: ItemEvidenceLaunchContextDto;
  /** Always `[]` in `mode=search_preview` (Decision 3g: zero implicit full-launch sibling scan). */
  ambiguousLaunchRecords: unknown[];
  baselineLaunchId: number | null;
  baselineStatus: EvidenceBaselineStatus;
  baselineRecords: unknown[];
  logsStatus: 'loaded' | 'empty' | 'unavailable';
  /** Maximum log entries requested upstream (`20` default, hard ceiling `50`; Decision 3f). */
  logsLimitApplied: number;
  /** Upstream `page.totalElements` when available; `null` when unavailable or omitted (Decision 3f). */
  logsTotalCount: number | null;
  /** True when more upstream entries exist beyond `logsLimitApplied` or any text was trimmed by 8 KiB / 64 KiB cap. */
  logsTruncated: boolean;
  /** Upstream log ordering (`logTime,DESC`, newest bounded excerpt first; Decision 3f). */
  logsOrder: 'desc';
  logs: SearchPreviewLogEntryDto[];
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

/** Canonical structured error envelope returned for ALL 4xx/5xx responses on search routes. Never echoes raw query text. */
export interface SearchErrorResponseDto {
  schemaVersion: '3.0';
  error: SearchErrorCode;
  httpStatus: number;
  message: string;
  fields: string[];
  retryable: boolean;
  retryAfterSeconds?: number;
  consistencyStatus?: ConsistencyStatus;
  /** Optional non-sensitive structured metadata (never contains raw user query text or secrets). */
  details?: Record<string, string | number | boolean | null>;
  /** True when caller can explicitly re-submit with `fallbackMode=bounded_path_d` (`K <= 18`). */
  canOptInBoundedFallback?: boolean;
  boundedFallbackMaxLaunches?: 18;
}
