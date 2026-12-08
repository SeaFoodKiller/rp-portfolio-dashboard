/**
 * V3 Cross-Launch Test Execution Search Orchestration Service.
 *
 * Implements:
 * - `GET /portfolio/api/projects/:project/executions/search` (Strategy A+ & serial Path D k-way merge)
 * - `GET /portfolio/api/projects/:project/executions/facets` (bounded separated Launch vs Case suggestions)
 * - `GET /portfolio/api/projects/:project/items/:itemId/evidence?mode=search_preview` (fast 3–4 call preview)
 *
 * Hard invariants:
 * - 100% read-only upstream (`GET` only; banned Path A `/item/search`, Path E `/item/statistics`,
 *   and mixed `/item/attribute/keys/all` are never invoked).
 * - Pre-existing `BUG-EXT-01` (`listDebugLaunches`) is completely bypassed.
 * - `authorizeProjectViewer` runs FIRST on every single request (before feature flag, validation,
 *   session lookup, facet cache hit, or global concurrency semaphore acquisition).
 * - Global upstream concurrency `= 1` with `DRAIN_HOLD` on mid-flight abort/timeout (Decision 3c).
 * - Zero cross-request search result cache in MVP (Decision 3b).
 * - `SEARCH_ANCHOR_POSTCHECK=true` by default (`T1` pre-check + `T3` post-check, Decision 3e).
 * - Zero sensitive query text, tag values, tokens, cursors, or log bodies emitted in logs or errors.
 */
import { launchUrl, testItemUrl } from '../../../prototype/src/data/rpLinks';
import type { DefectSubtypeInfo } from '../../../prototype/src/domain/projectTypes';
import type {
  ConsistencyStatus,
  ExecutionFacetListDto,
  ExecutionFacetsResponseDto,
  ExecutionSearchItemDto,
  ExecutionSearchMode,
  ExecutionSearchResponseDto,
  ExecutionSearchWarningDto,
  FallbackReason,
  SearchPreviewEvidenceResponseDto,
  SearchWarningCode,
  TotalAccuracy,
  TruncationReason,
} from '../../../prototype/src/domain/searchTypes';
import { authorizeProjectViewer, type AuthorizedProjectContext } from '../auth';
import type { PortfolioConfig } from '../config';
import {
  deriveDisplayName,
  durationBetweenMs,
  INTERNAL_ATTR_PREFIXES,
  isStatisticalLeafItem,
  normalizeIsoTimestamp,
  parseDefectSubtypes,
  parseItemAttributes,
  parseItemBareTags,
  parseParameters,
  parsePathNames,
  parseRetries,
} from '../project/leafSelector';
import { ReportPortalClient, RpUpstreamError } from '../rpClient';
import { AnchorFilterRegistry, validateAnchorFilterSpec } from './anchorFilter';
import {
  SearchConcurrencyGate,
  type AbortCause,
  type SlotReleaseOutcome,
} from './concurrencyGate';
import { isSearchEnabledForProject, type SearchConfig } from './config';
import {
  isAbortedError,
  mapUpstreamErrorToSearchError,
  searchError,
  SearchHttpError,
} from './errors';
import {
  annotatePageDuplicatesInLaunch,
  buildBoundedSearchPreviewLogs,
  buildEvidenceLaunchContext,
  buildLaunchSessionMeta,
  compareSearchItemsDesc,
  isAdmittedSearchLaunchStatus,
  isCompletedLaunchStatus,
  LOG_PREVIEW_DEFAULT_SIZE,
  matchesOwnItemAttributes,
  normalizeSearchDefect,
  normalizeSearchItem,
  parseRawLaunchForSearch,
  toSearchableItemStatus,
  type NormalizedRawLaunch,
} from './normalize';
import {
  SearchSessionStore,
  type LaunchSessionMeta,
  type PathDLaunchCursor,
  type SearchSession,
} from './sessions';
import {
  buildHorizonProbeQuery,
  buildLaunchResolutionQuery,
  buildPathDItemQuery,
  buildStrategyAItemQuery,
} from './urlBuilder';
import {
  DAY_MS,
  MAX_PAGE,
  validateFacetsQuery,
  validateSearchQuery,
  type NormalizedSearchCriteria,
} from './validation';

const SAFE_PROJECT_RE = /^[a-zA-Z0-9_.-]+$/;
const AUTHZ_MAX_TIMEOUT_MS = 3_000;
const MIN_REMAINING_FOR_UPSTREAM_MS = 150;
const POSTCHECK_RESERVE_MS = 350;
const REFILL_ESTIMATE_HEADROOM_FACTOR = 1.2;
const MAX_CACHE_ENTRIES = 128;

interface ScopedCacheEntry<T> {
  viewerLogin: string;
  project: string;
  storedAtMs: number;
  value: T;
}

export interface ExecutionSearchServiceOptions {
  config: PortfolioConfig;
  searchConfig: SearchConfig;
  client: ReportPortalClient;
  rpPublicUiUrl: string;
  adminSeeAll?: boolean;
  gate?: SearchConcurrencyGate;
  sessions?: SearchSessionStore;
  anchorRegistry?: AnchorFilterRegistry;
  now?: () => Date;
  logger?: (entry: Record<string, unknown>) => void;
}

export interface SearchExecutionResult {
  dto: ExecutionSearchResponseDto;
  /** Strictly privacy-safe structural metadata for BFF stdout JSON logging. */
  logMeta: Record<string, unknown>;
}

export interface FacetsExecutionResult {
  dto: ExecutionFacetsResponseDto;
  logMeta: Record<string, unknown>;
}

export interface SearchPreviewEvidenceResult {
  dto: SearchPreviewEvidenceResponseDto;
  logMeta: Record<string, unknown>;
}

const WARNING_MESSAGES: Record<SearchWarningCode, string> = {
  skipped_auto_ti_included:
    'Query includes To Investigate defect locators without excluding SKIPPED items. Auto-assigned To Investigate badges on SKIPPED rows are withheld per policy (PD-DI-05).',
  unexpected_non_leaf_filtered:
    'One or more non-statistical rows returned by ReportPortal were removed by the defensive statistical leaf check.',
  result_set_changed_during_paging:
    'Upstream matching count changed between pages (a pinned launch or item was modified or deleted). Run a fresh search for an updated snapshot.',
  empty_slice_more_available:
    'No matching executions were found in the scanned candidate slice. More candidates remain; continue scanning or narrow your filters.',
  partial_launch_failure_order_gap:
    'One or more launches failed during bounded fallback retrieval. Remaining launches are shown in order without rows from failed launches.',
  horizon_boundary_tie_ambiguous:
    'Multiple launches tied on exact startTime at the anchor horizon boundary; coverage is conservatively marked as truncated.',
  iattr_post_filter_active:
    'Case tags are verified strictly against each test item\'s own attributes (excluding inherited launch tags). Exact total is withheld until all candidate pages are checked.',
  test_case_id_hash_guard_active:
    'Exact case-sensitive Test Case ID verification is active to eliminate 32-bit hash collisions. Exact total is withheld until all candidate pages are checked.',
};

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function addUnique<T>(arr: T[], item: T): void {
  if (!arr.includes(item)) arr.push(item);
}

function addWarning(list: ExecutionSearchWarningDto[], code: SearchWarningCode): void {
  if (!list.some((w) => w.code === code)) {
    list.push({ code, message: WARNING_MESSAGES[code] });
  }
}

function rawHasIssue(raw: Record<string, unknown>): boolean {
  return isRecord(raw.issue) && typeof raw.issue.issueType === 'string' && raw.issue.issueType.trim().length > 0;
}

function buildExcludedLaunchKinds(includeInterrupted: boolean): Array<'DEBUG' | 'IN_PROGRESS' | 'INTERRUPTED'> {
  return includeInterrupted ? ['DEBUG', 'IN_PROGRESS'] : ['DEBUG', 'IN_PROGRESS', 'INTERRUPTED'];
}

/**
 * Cumulative launch-item volume guard (Stage 2.1 H-03):
 * Uses Step 1 `launch.statistics.executions.total` (zero extra RP calls!) to trim oldest tail launches
 * when dense Shared System Test Launches (`1,440–2,000+` cases/launch) would push ReportPortal's
 * jOOQ Cartesian `item_attribute × launchAttribute × statistics` join into temp-disk thrashing / timeout.
 * Always keeps `>= 1` launch even if the newest single launch exceeds `maxEstimatedItems`.
 */
function applyEstimatedItemBudget(
  launches: readonly NormalizedRawLaunch[],
  maxEstimatedItems: number,
): { kept: NormalizedRawLaunch[]; trimmedCount: number; estimatedCoveredItems: number } {
  if (launches.length === 0) {
    return { kept: [], trimmedCount: 0, estimatedCoveredItems: 0 };
  }
  const kept: NormalizedRawLaunch[] = [];
  let runningTotal = 0;
  for (const launch of launches) {
    const rawTotal = launch.rpLaunch.statistics.executions.total;
    const itemCount = typeof rawTotal === 'number' && Number.isFinite(rawTotal) && rawTotal > 0 ? Math.floor(rawTotal) : 0;
    if (kept.length > 0 && runningTotal + itemCount > maxEstimatedItems) {
      break;
    }
    kept.push(launch);
    runningTotal += itemCount;
  }
  return {
    kept,
    trimmedCount: launches.length - kept.length,
    estimatedCoveredItems: runningTotal,
  };
}

export class ExecutionSearchService {
  private readonly config: PortfolioConfig;
  public readonly searchConfig: SearchConfig;
  private readonly client: ReportPortalClient;
  private readonly rpPublicUiUrl: string;
  private readonly adminSeeAll: boolean;
  public readonly gate: SearchConcurrencyGate;
  public readonly sessions: SearchSessionStore;
  public readonly anchorRegistry: AnchorFilterRegistry;
  private readonly now: () => Date;

  private readonly facetsCache = new Map<string, ScopedCacheEntry<ExecutionFacetsResponseDto>>();
  private readonly subtypesCache = new Map<string, ScopedCacheEntry<Record<string, DefectSubtypeInfo>>>();
  private cachedRpVersion: { version: string; fetchedAtMs: number } | null = null;

  constructor(opts: ExecutionSearchServiceOptions) {
    this.config = opts.config;
    this.searchConfig = opts.searchConfig;
    this.client = opts.client;
    this.rpPublicUiUrl = opts.rpPublicUiUrl.endsWith('/') ? opts.rpPublicUiUrl : `${opts.rpPublicUiUrl}/`;
    this.adminSeeAll = Boolean(opts.adminSeeAll);
    this.now = opts.now ?? (() => new Date());
    this.gate =
      opts.gate ??
      new SearchConcurrencyGate({
        maxConcurrent: opts.searchConfig.maxConcurrent,
        retryAfterSeconds: opts.searchConfig.retryAfterSeconds,
        abortDrainHoldMs: opts.searchConfig.abortDrainHoldMs,
        abortDrainHoldHeavyMs: opts.searchConfig.abortDrainHoldHeavyMs,
        nowMs: () => this.now().getTime(),
        logger: opts.logger,
      });
    this.sessions =
      opts.sessions ??
      new SearchSessionStore({
        slidingTtlMs: opts.searchConfig.sessionTtlMs,
        hardTtlMs: opts.searchConfig.sessionHardTtlMs,
        maxSessions: opts.searchConfig.maxSessions,
        maxPathDSessions: opts.searchConfig.maxPathDSessions,
        maxSessionsPerViewer: opts.searchConfig.maxSessionsPerViewer,
      });
    this.anchorRegistry = opts.anchorRegistry ?? new AnchorFilterRegistry(opts.searchConfig.expectedAnchorFilters);
  }

  /** Non-sensitive per-project feature-flag evaluator surfaced on `ProjectOverviewDto`. */
  isEnabledForProject(project: string): boolean {
    return isSearchEnabledForProject(this.searchConfig, project);
  }

  /** Computes capability booleans for `ProjectOverviewDto.features` & `.capabilities`. */
  getProjectCapabilities(project: string): {
    crossLaunchSearchEnabled: boolean;
    crossLaunchFacetsEnabled: boolean;
  } {
    const enabled = this.isEnabledForProject(project);
    return {
      crossLaunchSearchEnabled: enabled,
      crossLaunchFacetsEnabled: enabled && this.searchConfig.facetsEnabled,
    };
  }

  /** Evicts active sessions, facets cache, and subtype cache strictly for one `(viewerLogin, project)`. */
  evictForViewerProject(viewerLogin: string, project: string): void {
    this.sessions.evictForViewerProject(viewerLogin, project);
    for (const [k, entry] of this.facetsCache.entries()) {
      if (entry.viewerLogin === viewerLogin && entry.project === project) {
        this.facetsCache.delete(k);
      }
    }
    for (const [k, entry] of this.subtypesCache.entries()) {
      if (entry.viewerLogin === viewerLogin && entry.project === project) {
        this.subtypesCache.delete(k);
      }
    }
  }

  private getScopedCache<T>(map: Map<string, ScopedCacheEntry<T>>, key: string, ttlMs: number, refresh: boolean): T | null {
    if (refresh || ttlMs <= 0) return null;
    const entry = map.get(key);
    if (!entry) return null;
    if (this.now().getTime() - entry.storedAtMs >= ttlMs) {
      map.delete(key);
      return null;
    }
    return entry.value;
  }

  private setScopedCache<T>(
    map: Map<string, ScopedCacheEntry<T>>,
    key: string,
    viewerLogin: string,
    project: string,
    value: T,
    ttlMs: number,
  ): void {
    if (ttlMs <= 0) return;
    if (map.has(key)) map.delete(key);
    while (map.size >= MAX_CACHE_ENTRIES) {
      const oldest = map.keys().next().value;
      if (oldest === undefined) break;
      map.delete(oldest);
    }
    map.set(key, { viewerLogin, project, storedAtMs: this.now().getTime(), value });
  }

  private assertProjectSlug(project: string): void {
    if (!SAFE_PROJECT_RE.test(project)) {
      throw searchError(400, 'bad_request', 'Invalid project identifier.', { fields: ['project'] });
    }
  }

  private async authorizeFirst(
    token: string,
    project: string,
    signal: AbortSignal | undefined,
    remainingMs: () => number,
  ): Promise<AuthorizedProjectContext> {
    const rem = remainingMs();
    if (rem <= 0) {
      throw searchError(504, 'upstream_timeout', 'The request exceeded its time limit before authorization completed.', {
        retryable: true,
        details: { deadlineMs: this.searchConfig.totalDeadlineMs },
      });
    }
    try {
      return await authorizeProjectViewer(this.client, this.config, token, project, {
        adminSeeAll: this.adminSeeAll,
        signal,
        timeoutOverrideMs: Math.min(AUTHZ_MAX_TIMEOUT_MS, Math.max(100, rem)),
        onForbidden: (login) => {
          this.evictForViewerProject(login, project);
        },
      });
    } catch (err) {
      if (isAbortedError(err)) throw err;
      throw mapUpstreamErrorToSearchError(err, this.searchConfig.totalDeadlineMs, 'project_forbidden');
    }
  }

  private getRpVersionFast(): string {
    return this.cachedRpVersion?.version ?? '5.15.6';
  }

  private async getDefectSubtypesNonFatal(
    auth: AuthorizedProjectContext,
    token: string,
    opts: { refresh: boolean; signal?: AbortSignal; timeoutMs: number },
  ): Promise<Record<string, DefectSubtypeInfo>> {
    const key = `${auth.effectiveAuthScopeKey}:${auth.project}:subtypes`;
    const hit = this.getScopedCache(this.subtypesCache, key, this.searchConfig.subtypesCacheTtlMs, opts.refresh);
    if (hit) return hit;

    try {
      const proj = await this.client.getProject(auth.project, token, opts.signal, opts.timeoutMs);
      const parsed = parseDefectSubtypes(proj);
      this.setScopedCache(
        this.subtypesCache,
        key,
        auth.viewer.login,
        auth.project,
        parsed,
        this.searchConfig.subtypesCacheTtlMs,
      );
      return parsed;
    } catch (err) {
      if (isAbortedError(err)) throw err;
      if (err instanceof RpUpstreamError && err.code === 'unauthorized') {
        throw mapUpstreamErrorToSearchError(err, this.searchConfig.totalDeadlineMs);
      }
      // Non-fatal fallback to standard ReportPortal defect subtypes.
      return parseDefectSubtypes(null);
    }
  }

  /**
   * 1. `GET /portfolio/api/projects/:project/executions/search`
   * Exact middleware ordering per `CONCURRENCY_AND_ROLLOUT_V3.md §3`.
   */
  async searchExecutions(
    token: string,
    project: string,
    searchParams: URLSearchParams,
    opts: { signal?: AbortSignal; startedMs?: number } = {},
  ): Promise<SearchExecutionResult> {
    // Use consistent real-time wall clock (`Date.now()`) for HTTP deadline math, separate from injectable `this.now()`.
    const startedMs = opts.startedMs ?? Date.now();
    const deadlineMs = startedMs + this.searchConfig.totalDeadlineMs;
    const remainingMs = () => deadlineMs - Date.now();

    // Step 3: Validate `:project` slug
    this.assertProjectSlug(project);

    // Step 4: Per-request authorization FIRST (never acquire slot or check flag before authz!)
    const auth = await this.authorizeFirst(token, project, opts.signal, remainingMs);

    // Step 5: Feature flag & strict fail-closed project allowlist check
    if (!this.isEnabledForProject(project)) {
      throw searchError(404, 'search_feature_disabled', 'Cross-launch execution search is not enabled for this project.');
    }

    // Step 6: Strict query whitelist, ABNF tags, bounds, Decision 3a, empty-text narrowing
    const validated = validateSearchQuery(searchParams, this.now().getTime());

    // Step 7: If continuation cursor supplied, verify ownership/role/criteria BEFORE acquiring slot
    let activeSession: SearchSession | null = null;
    if (validated.kind === 'continuation') {
      activeSession = this.sessions.verifyForContinuation(
        validated.cursor,
        auth,
        validated.echoedCriteriaHash,
        this.now().getTime(),
      );
      const expectedNextPage = activeSession.currentPage + 1;
      if (expectedNextPage > MAX_PAGE) {
        throw searchError(400, 'page_depth_exceeded', `page cannot exceed ${MAX_PAGE}.`, {
          fields: ['page'],
          details: { maxPages: MAX_PAGE },
        });
      }
      if (validated.explicitPage !== null && validated.explicitPage !== expectedNextPage) {
        throw searchError(
          400,
          'invalid_page',
          'Continuation cursor targets the next sequential page. Remove cursor to restart from page 1.',
          { fields: ['page', 'cursor'], details: { expectedPage: expectedNextPage } },
        );
      }
    }

    if (remainingMs() < MIN_REMAINING_FOR_UPSTREAM_MS) {
      throw searchError(
        504,
        'upstream_timeout',
        'The search exceeded the time limit before starting upstream retrieval.',
        { retryable: true, details: { deadlineMs: this.searchConfig.totalDeadlineMs } },
      );
    }

    // Step 8: Non-blocking global concurrency semaphore (`c = 1`, `queueMax = 0`)
    const slot = this.gate.tryAcquire();
    if (!slot.acquired) {
      throw searchError(
        429,
        'search_busy',
        'Another cross-launch search is currently in progress. Please wait briefly and try again.',
        { retryable: true, retryAfterSeconds: slot.retryAfterSeconds },
      );
    }

    let abortRecord: {
      abortCause: AbortCause;
      elapsedUpstreamMs: number;
    } | null = null;
    let currentMode: string = activeSession?.executionMode ?? 'strategy_a_plus';
    const hadIattr =
      activeSession !== null
        ? activeSession.criteria.iattr.length > 0
        : validated.kind === 'fresh' && validated.criteria.iattr.length > 0;

    const callUpstream = async <T>(fn: (timeoutMs: number, signal?: AbortSignal) => Promise<T>): Promise<T> => {
      if (opts.signal?.aborted) {
        throw new RpUpstreamError('aborted', 499, 'Client aborted request');
      }
      const rem = remainingMs();
      if (rem <= 0) {
        throw new RpUpstreamError('timeout', 504, 'Search total deadline exceeded');
      }
      const callTimeout = Math.min(this.searchConfig.upstreamTimeoutMs, Math.max(100, rem));
      const callStart = Date.now();
      try {
        return await fn(callTimeout, opts.signal);
      } catch (err) {
        const elapsed = Math.max(0, Date.now() - callStart);
        if (err instanceof RpUpstreamError) {
          if (err.code === 'aborted' || opts.signal?.aborted) {
            abortRecord = { abortCause: 'client_disconnect', elapsedUpstreamMs: elapsed };
          } else if (err.code === 'timeout') {
            abortRecord = {
              abortCause: remainingMs() <= 0 ? 'deadline_exceeded' : 'upstream_timeout',
              elapsedUpstreamMs: elapsed,
            };
          }
        }
        throw err;
      }
    };

    try {
      let dto: ExecutionSearchResponseDto;
      if (activeSession !== null) {
        dto = await this.executeContinuation(activeSession, auth, token, callUpstream, remainingMs);
      } else {
        const freshCriteria = (validated as Extract<typeof validated, { kind: 'fresh' }>).criteria;
        const freshRes = await this.executeFreshSearch(
          freshCriteria,
          auth,
          token,
          callUpstream,
          remainingMs,
          (m) => {
            currentMode = m;
          },
        );
        dto = freshRes;
      }

      const logMeta = this.buildSearchLogMeta(dto, abortRecord ? 'unknown_drain' : 'confirmed_http_complete');
      return { dto, logMeta };
    } catch (err) {
      if (err instanceof SearchHttpError) throw err;
      if (isAbortedError(err)) throw err;
      throw mapUpstreamErrorToSearchError(err, this.searchConfig.totalDeadlineMs, 'forbidden');
    } finally {
      const outcome: SlotReleaseOutcome = abortRecord
        ? {
            kind: 'aborted',
            abortCause: (abortRecord as { abortCause: AbortCause; elapsedUpstreamMs: number }).abortCause,
            elapsedUpstreamMs: (abortRecord as { abortCause: AbortCause; elapsedUpstreamMs: number }).elapsedUpstreamMs,
            executionMode: currentMode,
            hadIattr,
          }
        : { kind: 'clean' };
      slot.release(outcome);
    }
  }

  private buildSearchLogMeta(dto: ExecutionSearchResponseDto, drainOutcome: string): Record<string, unknown> {
    const windowDays = Math.round(((dto.coverage.windowApplied.toMs - dto.coverage.windowApplied.fromMs) / DAY_MS) * 10) / 10;
    return {
      project: dto.project,
      executionMode: dto.executionMode,
      fallbackReason: dto.fallbackReason,
      hasScenarioName: dto.appliedCriteria.scenarioName !== null,
      scenarioNameLen: dto.appliedCriteria.scenarioName?.length ?? 0,
      hasTestCaseId: dto.appliedCriteria.testCaseId !== null,
      hasLaunchName: dto.appliedCriteria.launchName !== null,
      lattrCount: dto.appliedCriteria.lattr.length,
      iattrCount: dto.appliedCriteria.iattr.length,
      statusCount: dto.appliedCriteria.statuses.length,
      issueTypeCount: dto.appliedCriteria.issueTypes.length,
      windowDays,
      windowExplicit: dto.coverage.windowApplied.explicit,
      includeInterrupted: dto.appliedCriteria.includeInterrupted,
      page: dto.pagination.page,
      pageSize: dto.pagination.pageSize,
      candidateLaunchCount: dto.coverage.candidateLaunchCount,
      coveredLaunchCount: dto.coverage.coveredLaunchCount,
      estimatedCoveredItems: dto.coverage.estimatedCoveredItems ?? null,
      itemBudgetTrimmedCount: dto.coverage.itemBudgetTrimmedCount ?? 0,
      returnedRows: dto.pagination.returnedOnPage,
      upstreamCalls: dto.pagination.upstreamCallsOnRequest,
      rowsScanned: dto.pagination.scannedRowsOnRequest,
      droppedByPostFilter: dto.pagination.postFilteredDroppedOnRequest,
      totalAccuracy: dto.pagination.totalAccuracy,
      consistencyStatus: dto.consistencyStatus,
      truncationReasons: dto.coverage.truncationReasons,
      drainOutcome,
    };
  }

  private async resolveAnchorForFresh(
    project: string,
    token: string,
    callUpstream: <T>(fn: (timeoutMs: number, signal?: AbortSignal) => Promise<T>) => Promise<T>,
  ): Promise<
    | { kind: 'valid'; filterId: number; calls: number }
    | { kind: 'never_configured'; calls: number }
    | { kind: 'filter_forbidden'; calls: number }
  > {
    const expectedName = this.searchConfig.anchorFilterName;
    const decl = this.anchorRegistry.getDeclaration(project);

    if (decl?.filterId !== undefined) {
      let raw: unknown;
      try {
        raw = await callUpstream((timeoutMs, signal) =>
          this.client.getFilterById(project, decl.filterId!, token, { signal, timeoutMs }),
        );
      } catch (err) {
        if (err instanceof RpUpstreamError) {
          if (err.code === 'http' && err.httpStatus === 404) {
            this.anchorRegistry.recordStatus(project, 'deleted');
            throw searchError(
              409,
              'anchor_filter_deleted',
              'The project\'s configured search anchor filter is no longer present in ReportPortal. Recreate the filter or explicitly run a bounded fallback search (up to 18 launches).',
              {
                details: { filterName: expectedName, provenance: 'declarative_config' },
                canOptInBoundedFallback: true,
                boundedFallbackMaxLaunches: 18,
              },
            );
          }
          if (err.code === 'forbidden') return { kind: 'filter_forbidden', calls: 1 };
        }
        throw err;
      }
      const check = validateAnchorFilterSpec(raw, expectedName);
      if (!check.valid) {
        this.anchorRegistry.recordStatus(project, 'modified');
        throw searchError(
          409,
          'anchor_filter_modified',
          'The project\'s required search anchor filter does not match its expected Launch condition (number >= 1, sorted by startTime descending). Restore the filter or opt into bounded fallback (up to 18 launches).',
          {
            details: { filterName: expectedName, violation: check.violation },
            canOptInBoundedFallback: true,
            boundedFallbackMaxLaunches: 18,
          },
        );
      }
      this.anchorRegistry.recordObserved(project, check.filterId, this.now().getTime());
      return { kind: 'valid', filterId: check.filterId, calls: 1 };
    }

    let listResp;
    try {
      listResp = await callUpstream((timeoutMs, signal) =>
        this.client.listFiltersByName(project, expectedName, token, { size: 5, signal, timeoutMs }),
      );
    } catch (err) {
      if (err instanceof RpUpstreamError && err.code === 'forbidden') {
        return { kind: 'filter_forbidden', calls: 1 };
      }
      throw err;
    }

    const exactMatches = listResp.content.filter((entry) => isRecord(entry) && entry.name === expectedName);
    if (exactMatches.length > 1) {
      this.anchorRegistry.recordStatus(project, 'modified');
      throw searchError(
        409,
        'anchor_filter_modified',
        'Multiple anchor filters matched the expected name. Remove duplicate filters or opt into bounded fallback (up to 18 launches).',
        {
          details: { filterName: expectedName, violation: 'duplicate_filter_name' },
          canOptInBoundedFallback: true,
          boundedFallbackMaxLaunches: 18,
        },
      );
    }

    if (exactMatches.length === 0) {
      const provenance = this.anchorRegistry.classifyMissing(project);
      if (provenance !== 'never_configured') {
        this.anchorRegistry.recordStatus(project, 'deleted');
        throw searchError(
          409,
          'anchor_filter_deleted',
          'The project\'s previously configured search anchor filter is no longer present in ReportPortal. Recreate the filter or explicitly run a bounded fallback search (up to 18 launches).',
          {
            details: { filterName: expectedName, provenance },
            canOptInBoundedFallback: true,
            boundedFallbackMaxLaunches: 18,
          },
        );
      }
      this.anchorRegistry.recordStatus(project, 'never_configured');
      return { kind: 'never_configured', calls: 1 };
    }

    const check = validateAnchorFilterSpec(exactMatches[0], expectedName);
    if (!check.valid) {
      this.anchorRegistry.recordStatus(project, 'modified');
      throw searchError(
        409,
        'anchor_filter_modified',
        'The project\'s required search anchor filter does not match its expected Launch condition (number >= 1, sorted by startTime descending). Restore the filter or opt into bounded fallback (up to 18 launches).',
        {
          details: { filterName: expectedName, violation: check.violation },
          canOptInBoundedFallback: true,
          boundedFallbackMaxLaunches: 18,
        },
      );
    }

    this.anchorRegistry.recordObserved(project, check.filterId, this.now().getTime());
    return { kind: 'valid', filterId: check.filterId, calls: 1 };
  }

  private async validatePinnedAnchorById(
    project: string,
    pinnedFilterId: number,
    token: string,
    isContinuation: boolean,
    callUpstream: <T>(fn: (timeoutMs: number, signal?: AbortSignal) => Promise<T>) => Promise<T>,
  ): Promise<number> {
    const expectedName = this.searchConfig.anchorFilterName;
    let calls = 0;
    let raw: unknown;
    try {
      calls += 1;
      raw = await callUpstream((timeoutMs, signal) =>
        this.client.getFilterById(project, pinnedFilterId, token, { signal, timeoutMs }),
      );
    } catch (err) {
      if (err instanceof RpUpstreamError && err.code === 'http' && err.httpStatus === 404) {
        if (isContinuation) {
          // Check whether a new filter with the same name replaced the pinned ID (`anchor_filter_recreated`).
          try {
            const byName = await callUpstream((timeoutMs, signal) =>
              this.client.listFiltersByName(project, expectedName, token, { size: 5, signal, timeoutMs }),
            );
            const replacement = byName.content.find(
              (entry) =>
                isRecord(entry) &&
                entry.name === expectedName &&
                typeof entry.id === 'number' &&
                entry.id !== pinnedFilterId,
            );
            if (replacement) {
              throw searchError(
                409,
                'anchor_filter_recreated',
                'The search anchor filter was deleted and recreated with a new ID during pagination. Start a fresh search from page 1.',
                {
                  consistencyStatus: 'stale_refresh_required',
                  details: { filterName: expectedName },
                  canOptInBoundedFallback: true,
                  boundedFallbackMaxLaunches: 18,
                },
              );
            }
          } catch (innerErr) {
            if (innerErr instanceof SearchHttpError) throw innerErr;
            if (isAbortedError(innerErr)) throw innerErr;
          }
        }
        this.anchorRegistry.recordStatus(project, 'deleted');
        throw searchError(
          409,
          'anchor_filter_deleted',
          'The project\'s search anchor filter was deleted. Recreate the filter or explicitly run a bounded fallback search (up to 18 launches).',
          {
            ...(isContinuation ? { consistencyStatus: 'stale_refresh_required' as ConsistencyStatus } : {}),
            details: { filterName: expectedName, provenance: isContinuation ? 'active_session' : 'observed_in_process' },
            canOptInBoundedFallback: true,
            boundedFallbackMaxLaunches: 18,
          },
        );
      }
      throw err;
    }

    const check = validateAnchorFilterSpec(raw, expectedName);
    if (!check.valid) {
      this.anchorRegistry.recordStatus(project, 'modified');
      throw searchError(
        409,
        'anchor_filter_modified',
        'The project\'s search anchor filter was modified and no longer matches the required specification. Restore the filter or opt into bounded fallback (up to 18 launches).',
        {
          ...(isContinuation ? { consistencyStatus: 'stale_refresh_required' as ConsistencyStatus } : {}),
          details: { filterName: expectedName, violation: check.violation },
          canOptInBoundedFallback: true,
          boundedFallbackMaxLaunches: 18,
        },
      );
    }

    return calls;
  }

  private async confirmSingleLaunchItemReadable(
    project: string,
    firstLaunchId: number,
    token: string,
    callUpstream: <T>(fn: (timeoutMs: number, signal?: AbortSignal) => Promise<T>) => Promise<T>,
  ): Promise<boolean> {
    const probeQuery = `filter.eq.launchId=${firstLaunchId}&filter.eq.hasStats=true&filter.eq.hasChildren=false&page.page=1&page.size=1`;
    try {
      await callUpstream((timeoutMs, signal) =>
        this.client.searchItemsRaw(project, probeQuery, token, { fallbackPage: 1, fallbackSize: 1, signal, timeoutMs }),
      );
      return true;
    } catch (err) {
      if (err instanceof RpUpstreamError && err.code === 'forbidden') {
        return false;
      }
      throw err;
    }
  }

  private async executeFreshSearch(
    criteria: NormalizedSearchCriteria,
    auth: AuthorizedProjectContext,
    token: string,
    callUpstream: <T>(fn: (timeoutMs: number, signal?: AbortSignal) => Promise<T>) => Promise<T>,
    remainingMs: () => number,
    setModeForTelemetry: (mode: ExecutionSearchMode) => void,
  ): Promise<ExecutionSearchResponseDto> {
    const project = auth.project;
    let upstreamCallsOnRequest = 0;

    let plannedMode: ExecutionSearchMode = 'strategy_a_plus';
    let fallbackReason: FallbackReason | null = null;
    let anchorFilterId: number | null = null;
    let needsSingleLaunchConfirm = false;

    const isNonAdminOperator = auth.userRole !== 'ADMINISTRATOR' && auth.projectRole === 'OPERATOR';

    if (criteria.fallbackMode === 'bounded_path_d') {
      plannedMode = 'path_d_bounded';
      fallbackReason = 'explicit_user_opt_in';
    } else if (isNonAdminOperator) {
      plannedMode = 'path_d_bounded';
      fallbackReason = 'operator_filter_id_restricted';
    } else {
      const anchorRes = await this.resolveAnchorForFresh(project, token, callUpstream);
      upstreamCallsOnRequest += anchorRes.calls;
      if (anchorRes.kind === 'valid') {
        plannedMode = 'strategy_a_plus';
        anchorFilterId = anchorRes.filterId;
      } else if (anchorRes.kind === 'never_configured') {
        plannedMode = 'path_d_bounded';
        fallbackReason = 'anchor_filter_never_configured';
      } else {
        // 403 on `/filter` -> verify Step 1 `/launch` and single-launch `/item` before allowing Path D!
        plannedMode = 'path_d_bounded';
        fallbackReason = 'operator_filter_id_restricted';
        needsSingleLaunchConfirm = true;
      }
    }

    setModeForTelemetry(plannedMode);

    // Step 1: Authorized project launch resolution (`GET /v1/{project}/launch`)
    const launchPageSize =
      plannedMode === 'strategy_a_plus' ? this.searchConfig.maxLaunches : this.searchConfig.pathDMaxLaunches;
    const launchQuery = buildLaunchResolutionQuery(criteria, launchPageSize, 1);
    let launchResp;
    try {
      upstreamCallsOnRequest += 1;
      launchResp = await callUpstream((timeoutMs, signal) =>
        this.client.searchLaunchesRaw(project, launchQuery, token, {
          fallbackPage: 1,
          fallbackSize: launchPageSize,
          signal,
          timeoutMs,
        }),
      );
    } catch (err) {
      if (err instanceof RpUpstreamError && err.code === 'forbidden') {
        this.evictForViewerProject(auth.viewer.login, project);
        throw mapUpstreamErrorToSearchError(err, this.searchConfig.totalDeadlineMs, 'project_forbidden');
      }
      throw err;
    }

    // Defensive filter: ONLY completed DEFAULT launches in admitted SearchableLaunchStatus allowlist.
    const admittedLaunches: NormalizedRawLaunch[] = [];
    let defensiveDropped = 0;
    for (const rawRow of launchResp.content) {
      const parsed = parseRawLaunchForSearch(rawRow);
      if (
        !parsed ||
        parsed.mode !== 'DEFAULT' ||
        parsed.rawStatus === 'IN_PROGRESS' ||
        !isAdmittedSearchLaunchStatus(parsed.rawStatus, criteria.includeInterrupted)
      ) {
        defensiveDropped += 1;
        continue;
      }
      admittedLaunches.push(parsed);
    }

    // Preserve deterministic newest-first order (`startTime DESC, id DESC`).
    admittedLaunches.sort(
      (a, b) =>
        (Date.parse(b.rpLaunch.startTime) || 0) - (Date.parse(a.rpLaunch.startTime) || 0) ||
        b.rpLaunch.id - a.rpLaunch.id,
    );

    const rawTotalLaunches = launchResp.page.totalElements;
    const candidateLaunchCount =
      launchResp.page.totalPages <= 1
        ? admittedLaunches.length
        : Math.max(admittedLaunches.length, rawTotalLaunches - defensiveDropped);

    if (admittedLaunches.length === 0) {
      return this.buildEmptyResponse({
        project,
        executionMode: plannedMode,
        fallbackReason,
        criteria,
        candidateLaunchCount: 0,
        coveredLaunchCount: 0,
        horizonExcludedCount: 0,
        urlTrimmedCount: 0,
        upstreamCallsOnRequest,
        truncationReasons: [],
        anchorValidated: plannedMode === 'strategy_a_plus',
        totalAccuracy: 'exact',
      });
    }

    if (needsSingleLaunchConfirm) {
      upstreamCallsOnRequest += 1;
      const readable = await this.confirmSingleLaunchItemReadable(
        project,
        admittedLaunches[0].rpLaunch.id,
        token,
        callUpstream,
      );
      if (!readable) {
        this.evictForViewerProject(auth.viewer.login, project);
        throw searchError(403, 'forbidden', 'ReportPortal denied access to test items in this project.');
      }
    }

    if (plannedMode === 'strategy_a_plus' && anchorFilterId !== null) {
      // Horizon boundary probe (`anchorHorizonLimit`, default 2,000) + Dashboard L1 window hint (<= 400).
      let inOverviewWindow: boolean | null = null;
      let horizonExcludedCount = 0;
      let horizonBoundaryTieAmbiguous = false;
      const baseTruncationReasons: TruncationReason[] = [];
      let inHorizonLaunches = admittedLaunches;

      if (remainingMs() >= MIN_REMAINING_FOR_UPSTREAM_MS) {
        try {
          upstreamCallsOnRequest += 1;
          const horizonResp = await callUpstream((timeoutMs, signal) =>
            this.client.searchLaunchesRaw(
              project,
              buildHorizonProbeQuery(this.searchConfig.anchorHorizonLimit),
              token,
              { fallbackPage: this.searchConfig.anchorHorizonLimit, fallbackSize: 1, signal, timeoutMs },
            ),
          );
          const totalDefault = horizonResp.page.totalElements;
          if (Number.isFinite(totalDefault) && totalDefault <= 400) {
            inOverviewWindow = true;
          }
          if (totalDefault > this.searchConfig.anchorHorizonLimit && horizonResp.content.length > 0) {
            const boundary = parseRawLaunchForSearch(horizonResp.content[0]);
            if (boundary) {
              const cutoffMs = Date.parse(boundary.rpLaunch.startTime) || 0;
              const cutoffNum = boundary.rpLaunch.number;
              const cutoffId = boundary.rpLaunch.id;
              const kept: NormalizedRawLaunch[] = [];
              for (const l of admittedLaunches) {
                const lMs = Date.parse(l.rpLaunch.startTime) || 0;
                const lNum = l.rpLaunch.number;
                if (lMs < cutoffMs || (lMs === cutoffMs && lNum < cutoffNum)) {
                  horizonExcludedCount += 1;
                } else {
                  if (lMs === cutoffMs && lNum === cutoffNum && l.rpLaunch.id !== cutoffId) {
                    horizonBoundaryTieAmbiguous = true;
                  }
                  kept.push(l);
                }
              }
              inHorizonLaunches = kept;
              if (horizonExcludedCount > 0 || horizonBoundaryTieAmbiguous) {
                addUnique(baseTruncationReasons, 'anchor_horizon_exceeded');
              }
            }
          }
        } catch (err) {
          if (isAbortedError(err)) throw err;
          if (err instanceof RpUpstreamError && (err.code === 'unauthorized' || err.code === 'forbidden')) {
            throw err;
          }
          // Non-fatal fallback if rank probe itself errors/400s on unusual upstream versions.
        }
      }

      if (candidateLaunchCount > this.searchConfig.maxLaunches) {
        addUnique(baseTruncationReasons, 'launch_cap_exceeded');
      }

      if (inHorizonLaunches.length === 0) {
        const res = this.buildEmptyResponse({
          project,
          executionMode: 'strategy_a_plus',
          fallbackReason: null,
          criteria,
          candidateLaunchCount,
          coveredLaunchCount: 0,
          horizonExcludedCount,
          urlTrimmedCount: 0,
          upstreamCallsOnRequest,
          truncationReasons: baseTruncationReasons,
          anchorValidated: true,
          totalAccuracy: 'exact_within_bounds',
        });
        if (horizonBoundaryTieAmbiguous) addWarning(res.warnings, 'horizon_boundary_tie_ambiguous');
        return res;
      }

      const cappedLaunches = inHorizonLaunches.slice(0, this.searchConfig.maxLaunches);
      const itemBudget = applyEstimatedItemBudget(cappedLaunches, this.searchConfig.maxEstimatedItems);
      if (itemBudget.trimmedCount > 0) {
        addUnique(baseTruncationReasons, 'estimated_item_budget_exceeded');
      }
      const postFilterDeclared = criteria.iattr.length > 0 || criteria.testCaseId !== null;
      const scanPageSize = Math.min(200, postFilterDeclared ? Math.max(criteria.pageSize, 100) : criteria.pageSize);

      // URL ASCII byte length guard (<= 4,096 B) with greedy tail-trim of oldest launch IDs.
      const urlCheck = buildStrategyAItemQuery({
        apiBasePath: this.client.getApiBasePath(),
        project,
        anchorFilterId,
        anchorHorizonLimit: this.searchConfig.anchorHorizonLimit,
        launchIds: itemBudget.kept.map((l) => l.rpLaunch.id),
        criteria,
        page: 1,
        scanPageSize,
        maxUpstreamUrlBytes: this.searchConfig.maxUpstreamUrlBytes,
        allowGreedyTrim: true,
      });

      if (urlCheck.urlTrimmedCount > 0) {
        addUnique(baseTruncationReasons, 'upstream_url_budget_exceeded');
      }

      const coveredSet = new Set(urlCheck.coveredLaunchIds);
      const launchMetaById = new Map<number, LaunchSessionMeta>();
      let estimatedCoveredItems = 0;
      for (const l of itemBudget.kept) {
        if (!coveredSet.has(l.rpLaunch.id)) continue;
        const t = l.rpLaunch.statistics.executions.total;
        if (typeof t === 'number' && Number.isFinite(t) && t > 0) {
          estimatedCoveredItems += Math.floor(t);
        }
        const st = l.rawStatus as 'PASSED' | 'FAILED' | 'INTERRUPTED';
        launchMetaById.set(l.rpLaunch.id, buildLaunchSessionMeta(l, st, auth.configuredStreams, inOverviewWindow));
      }

      const draftSession: Omit<
        SearchSession,
        'token' | 'createdAtMs' | 'lastAccessedAtMs' | 'expiresAtMs' | 'hardExpiresAtMs'
      > = {
        viewerLogin: auth.viewer.login,
        effectiveGlobalRole: auth.userRole,
        effectiveProjectRole: auth.projectRole,
        effectiveAuthScopeKey: auth.effectiveAuthScopeKey,
        project,
        normalizedCriteriaHash: criteria.normalizedCriteriaHash,
        criteria,
        executionMode: 'strategy_a_plus',
        fallbackReason: null,
        anchorFilterId,
        resolvedLaunchIds: urlCheck.coveredLaunchIds,
        launchMetaById,
        candidateLaunchCount,
        coveredLaunchCount: urlCheck.coveredLaunchIds.length,
        horizonExcludedCount,
        horizonBoundaryTieAmbiguous,
        urlTrimmedCount: urlCheck.urlTrimmedCount,
        itemBudgetTrimmedCount: itemBudget.trimmedCount,
        estimatedCoveredItems,
        baseTruncationReasons,
        seenKeys: new Set<string>(),
        currentPage: 0,
        strategyA: {
          nextUpstreamPage: 1,
          upstreamTotalPages: null,
          initialRawTotalElements: null,
          bufferedRows: [],
          allUpstreamExhausted: false,
          cumulativeDroppedCount: 0,
          cumulativeEmittedCount: 0,
          hadUnexpectedLeafDrop: false,
          driftDetected: false,
          upstreamUrlBytes: urlCheck.upstreamUrlBytes,
        },
      };

      const stepResult = await this.runStrategyAPage({
        session: draftSession,
        isContinuation: false,
        auth,
        token,
        callUpstream,
        remainingMs,
        initialUpstreamCalls: upstreamCallsOnRequest,
      });

      if (stepResult.kind === 'fallback_to_path_d') {
        // filterId returned 403 while single-launch GET /item succeeded -> transition cleanly to Path D!
        setModeForTelemetry('path_d_bounded');
        upstreamCallsOnRequest = stepResult.upstreamCallsOnRequest;
        return this.startFreshPathD({
          admittedLaunches,
          candidateLaunchCount,
          fallbackReason: 'operator_filter_id_restricted',
          criteria,
          auth,
          token,
          callUpstream,
          remainingMs,
          initialUpstreamCalls: upstreamCallsOnRequest,
          inOverviewWindow,
          alreadyConfirmedReadable: true,
        });
      }

      if (stepResult.hasNext) {
        const stored = this.sessions.create(draftSession, this.now().getTime());
        stepResult.dto.pagination.nextCursor = stored.token;
        stepResult.dto.sessionExpiresAt = new Date(stored.expiresAtMs).toISOString();
      }
      return stepResult.dto;
    }

    // Path D bounded fallback (`K <= 18`, serial k-way merge)
    return this.startFreshPathD({
      admittedLaunches,
      candidateLaunchCount,
      fallbackReason: fallbackReason ?? 'anchor_filter_never_configured',
      criteria,
      auth,
      token,
      callUpstream,
      remainingMs,
      initialUpstreamCalls: upstreamCallsOnRequest,
      inOverviewWindow: null,
      alreadyConfirmedReadable: needsSingleLaunchConfirm,
    });
  }

  private async startFreshPathD(params: {
    admittedLaunches: NormalizedRawLaunch[];
    candidateLaunchCount: number;
    fallbackReason: FallbackReason;
    criteria: NormalizedSearchCriteria;
    auth: AuthorizedProjectContext;
    token: string;
    callUpstream: <T>(fn: (timeoutMs: number, signal?: AbortSignal) => Promise<T>) => Promise<T>;
    remainingMs: () => number;
    initialUpstreamCalls: number;
    inOverviewWindow: boolean | null;
    alreadyConfirmedReadable: boolean;
  }): Promise<ExecutionSearchResponseDto> {
    const selected = params.admittedLaunches.slice(0, this.searchConfig.pathDMaxLaunches);
    const baseTruncationReasons: TruncationReason[] = [];
    if (params.candidateLaunchCount > this.searchConfig.pathDMaxLaunches) {
      addUnique(baseTruncationReasons, 'fallback_launch_cap_exceeded');
    }

    const launchMetaById = new Map<number, LaunchSessionMeta>();
    const cursors: PathDLaunchCursor[] = [];
    for (const l of selected) {
      const st = l.rawStatus as 'PASSED' | 'FAILED' | 'INTERRUPTED';
      launchMetaById.set(
        l.rpLaunch.id,
        buildLaunchSessionMeta(l, st, params.auth.configuredStreams, params.inOverviewWindow),
      );
      cursors.push({
        launchId: l.rpLaunch.id,
        nextUpstreamPage: 1,
        upstreamTotalPages: null,
        upstreamTotalElements: null,
        hasExplicitTotal: true,
        exhausted: false,
        failed: false,
        failureCode: null,
        buffer: [],
        bufferIndex: 0,
        droppedByPostFilter: 0,
      });
    }

    const draftSession: Omit<
      SearchSession,
      'token' | 'createdAtMs' | 'lastAccessedAtMs' | 'expiresAtMs' | 'hardExpiresAtMs'
    > = {
      viewerLogin: params.auth.viewer.login,
      effectiveGlobalRole: params.auth.userRole,
      effectiveProjectRole: params.auth.projectRole,
      effectiveAuthScopeKey: params.auth.effectiveAuthScopeKey,
      project: params.auth.project,
      normalizedCriteriaHash: params.criteria.normalizedCriteriaHash,
      criteria: params.criteria,
      executionMode: 'path_d_bounded',
      fallbackReason: params.fallbackReason,
      anchorFilterId: null,
      resolvedLaunchIds: selected.map((l) => l.rpLaunch.id),
      launchMetaById,
      candidateLaunchCount: params.candidateLaunchCount,
      coveredLaunchCount: selected.length,
      horizonExcludedCount: 0,
      horizonBoundaryTieAmbiguous: false,
      urlTrimmedCount: 0,
      baseTruncationReasons,
      seenKeys: new Set<string>(),
      currentPage: 0,
      pathD: {
        cursors,
        cumulativeDroppedCount: 0,
        cumulativeEmittedCount: 0,
        hadUnexpectedLeafDrop: false,
        driftDetected: false,
      },
    };

    const res = await this.runPathDPage({
      session: draftSession,
      isContinuation: false,
      alreadyConfirmedReadable: params.alreadyConfirmedReadable,
      auth: params.auth,
      token: params.token,
      callUpstream: params.callUpstream,
      remainingMs: params.remainingMs,
      initialUpstreamCalls: params.initialUpstreamCalls,
    });

    if (res.hasNext) {
      const stored = this.sessions.create(draftSession, this.now().getTime());
      res.dto.pagination.nextCursor = stored.token;
      res.dto.sessionExpiresAt = new Date(stored.expiresAtMs).toISOString();
    }
    return res.dto;
  }

  private async executeContinuation(
    session: SearchSession,
    auth: AuthorizedProjectContext,
    token: string,
    callUpstream: <T>(fn: (timeoutMs: number, signal?: AbortSignal) => Promise<T>) => Promise<T>,
    remainingMs: () => number,
  ): Promise<ExecutionSearchResponseDto> {
    let upstreamCallsOnRequest = 0;

    if (session.executionMode === 'strategy_a_plus') {
      if (session.anchorFilterId === null || !session.strategyA) {
        this.sessions.delete(session.token);
        throw searchError(410, 'search_session_expired', 'Search session state is no longer valid.', {
          fields: ['cursor'],
          consistencyStatus: 'stale_refresh_required',
        });
      }

      // Mandatory pre-use re-validation of pinned anchor filter ID on EVERY continuation page!
      try {
        upstreamCallsOnRequest += await this.validatePinnedAnchorById(
          session.project,
          session.anchorFilterId,
          token,
          true,
          callUpstream,
        );
      } catch (err) {
        if (
          err instanceof SearchHttpError &&
          (err.errorCode === 'anchor_filter_deleted' ||
            err.errorCode === 'anchor_filter_recreated' ||
            err.errorCode === 'anchor_filter_modified')
        ) {
          this.sessions.delete(session.token);
        }
        throw err;
      }

      const step = await this.runStrategyAPage({
        session,
        isContinuation: true,
        auth,
        token,
        callUpstream,
        remainingMs,
        initialUpstreamCalls: upstreamCallsOnRequest,
        onInvalidateSession: () => this.sessions.delete(session.token),
      });

      if (step.kind === 'fallback_to_path_d') {
        this.sessions.delete(session.token);
        throw searchError(
          409,
          'session_permission_changed',
          'Filter access changed mid-session. Start a fresh search from page 1.',
          { fields: ['cursor'], consistencyStatus: 'stale_refresh_required' },
        );
      }

      if (step.hasNext) {
        const nextToken = this.sessions.rotateAndTouch(session, this.now().getTime());
        step.dto.pagination.nextCursor = nextToken;
        step.dto.sessionExpiresAt = new Date(session.expiresAtMs).toISOString();
      } else {
        this.sessions.delete(session.token);
        step.dto.pagination.nextCursor = null;
        step.dto.sessionExpiresAt = null;
      }
      return step.dto;
    }

    // Path D continuation (resumes exact per-launch cursors & buffers!)
    const step = await this.runPathDPage({
      session,
      isContinuation: true,
      alreadyConfirmedReadable: true,
      auth,
      token,
      callUpstream,
      remainingMs,
      initialUpstreamCalls: 0,
      onInvalidateSession: () => this.sessions.delete(session.token),
    });

    if (step.hasNext) {
      const nextToken = this.sessions.rotateAndTouch(session, this.now().getTime());
      step.dto.pagination.nextCursor = nextToken;
      step.dto.sessionExpiresAt = new Date(session.expiresAtMs).toISOString();
    } else {
      this.sessions.delete(session.token);
      step.dto.pagination.nextCursor = null;
      step.dto.sessionExpiresAt = null;
    }
    return step.dto;
  }

  private async runStrategyAPage(params: {
    session: Omit<SearchSession, 'token' | 'createdAtMs' | 'lastAccessedAtMs' | 'expiresAtMs' | 'hardExpiresAtMs'>;
    isContinuation: boolean;
    auth: AuthorizedProjectContext;
    token: string;
    callUpstream: <T>(fn: (timeoutMs: number, signal?: AbortSignal) => Promise<T>) => Promise<T>;
    remainingMs: () => number;
    initialUpstreamCalls: number;
    onInvalidateSession?: () => void;
  }): Promise<
    | { kind: 'ok'; dto: ExecutionSearchResponseDto; hasNext: boolean }
    | { kind: 'fallback_to_path_d'; upstreamCallsOnRequest: number }
  > {
    const { session, auth, token, callUpstream, remainingMs } = params;
    const state = session.strategyA!;
    const criteria = session.criteria;
    const targetPage = session.currentPage + 1;
    const pageSize = criteria.pageSize;
    const postFilterDeclared = criteria.iattr.length > 0 || criteria.testCaseId !== null;
    const scanPageSize = Math.min(200, postFilterDeclared ? Math.max(pageSize, 100) : pageSize);
    const selectedIdSet = new Set(session.resolvedLaunchIds);

    let upstreamCallsOnRequest = params.initialUpstreamCalls;
    let pagesFetchedThisRequest = 0;
    let rowsScannedThisRequest = 0;
    let droppedOnRequest = 0;
    let unexpectedNonLeafDropped = 0;
    let budgetReason: 'scan_budget_exceeded' | 'deadline_exceeded' | null = null;
    let itemCallsExecuted = 0;
    let lastPageElapsedMs = 0;
    let totalPageElapsedMs = 0;
    const postCheckReserveMs = this.searchConfig.anchorPostCheck ? POSTCHECK_RESERVE_MS : 0;
    let subtypeMap: Record<string, DefectSubtypeInfo> | null = null;
    const warnings: ExecutionSearchWarningDto[] = [];
    const emitted: ExecutionSearchItemDto[] = [];

    const ensureSubtypes = async (): Promise<Record<string, DefectSubtypeInfo>> => {
      if (subtypeMap) return subtypeMap;
      const rem = remainingMs();
      if (rem < MIN_REMAINING_FOR_UPSTREAM_MS) {
        subtypeMap = parseDefectSubtypes(null);
        return subtypeMap;
      }
      subtypeMap = await callUpstream((timeoutMs, signal) =>
        this.getDefectSubtypesNonFatal(auth, token, {
          refresh: false,
          signal,
          timeoutMs,
        }),
      );
      return subtypeMap;
    };

    // 1. Drain buffered excess survivors from previous request first (zero duplicate upstream fetches!).
    while (emitted.length < pageSize && state.bufferedRows.length > 0) {
      const nextRow = state.bufferedRows.shift()!;
      emitted.push(nextRow);
    }

    // 2. Bounded serial refill loop
    while (emitted.length < pageSize && !state.allUpstreamExhausted) {
      if (pagesFetchedThisRequest >= this.searchConfig.maxScanPages) {
        budgetReason = 'scan_budget_exceeded';
        break;
      }
      if (rowsScannedThisRequest >= this.searchConfig.maxScanRows) {
        budgetReason = 'scan_budget_exceeded';
        break;
      }
      const remMs = remainingMs();
      if (pagesFetchedThisRequest === 0) {
        if (remMs < MIN_REMAINING_FOR_UPSTREAM_MS) {
          budgetReason = 'deadline_exceeded';
          break;
        }
      } else {
        // DEF-QA-S21-001: proactively stop before launching a refill page whose expected latency
        // plus mandatory T3 anchor post-check reserve exceeds remaining request deadline.
        const avgPageElapsedMs = totalPageElapsedMs / pagesFetchedThisRequest;
        const estimatedNextPageMs = Math.max(
          MIN_REMAINING_FOR_UPSTREAM_MS,
          Math.ceil(Math.max(lastPageElapsedMs, avgPageElapsedMs) * REFILL_ESTIMATE_HEADROOM_FACTOR),
        );
        if (remMs < estimatedNextPageMs + postCheckReserveMs) {
          budgetReason = 'deadline_exceeded';
          break;
        }
      }

      const built = buildStrategyAItemQuery({
        apiBasePath: this.client.getApiBasePath(),
        project: session.project,
        anchorFilterId: session.anchorFilterId!,
        anchorHorizonLimit: this.searchConfig.anchorHorizonLimit,
        launchIds: session.resolvedLaunchIds,
        criteria,
        page: state.nextUpstreamPage,
        scanPageSize,
        maxUpstreamUrlBytes: this.searchConfig.maxUpstreamUrlBytes,
        allowGreedyTrim: false,
      });
      state.upstreamUrlBytes = built.upstreamUrlBytes;

      let resp;
      const pageFetchStartedMs = Date.now();
      try {
        upstreamCallsOnRequest += 1;
        resp = await callUpstream((timeoutMs, signal) => {
          const effectiveTimeoutMs =
            pagesFetchedThisRequest >= 1 && postCheckReserveMs > 0
              ? Math.min(timeoutMs, Math.max(MIN_REMAINING_FOR_UPSTREAM_MS, remainingMs() - postCheckReserveMs))
              : timeoutMs;
          return this.client.searchItemsRaw(session.project, built.rawQuery, token, {
            fallbackPage: state.nextUpstreamPage,
            fallbackSize: scanPageSize,
            signal,
            timeoutMs: effectiveTimeoutMs,
          });
        });
      } catch (err) {
        // DEF-QA-S21-001 fallback: if a subsequent refill page (>= 2) unexpectedly spikes and times out
        // (never client disconnect, never page 1, and T3 post-check reserve remains if enabled),
        // stop cleanly without advancing `state.nextUpstreamPage` so the caller receives an honest
        // 200 `partial_coverage` (`deadline_exceeded`) + valid `nextCursor` resuming at this exact page.
        // `callUpstream` already recorded `abortRecord`, so the concurrency gate still enforces DRAIN_HOLD.
        if (
          pagesFetchedThisRequest >= 1 &&
          !isAbortedError(err) &&
          err instanceof RpUpstreamError &&
          err.code === 'timeout' &&
          (!this.searchConfig.anchorPostCheck || remainingMs() >= MIN_REMAINING_FOR_UPSTREAM_MS)
        ) {
          budgetReason = 'deadline_exceeded';
          break;
        }
        if (err instanceof RpUpstreamError) {
          // TOCTOU delete between T1 & T2 -> 409 anchor_filter_deleted!
          if (err.code === 'http' && err.httpStatus === 404) {
            params.onInvalidateSession?.();
            this.anchorRegistry.recordStatus(session.project, 'deleted');
            throw searchError(
              409,
              'anchor_filter_deleted',
              'The search anchor filter was deleted while executing the query. Recreate the filter or opt into bounded fallback (up to 18 launches).',
              {
                ...(params.isContinuation ? { consistencyStatus: 'stale_refresh_required' as ConsistencyStatus } : {}),
                details: { filterName: this.searchConfig.anchorFilterName, provenance: 'toctou_t2_404' },
                canOptInBoundedFallback: true,
                boundedFallbackMaxLaunches: 18,
              },
            );
          }
          // 403 strictly on filterId on fresh Page 1 -> confirm single-launch item readability!
          if (err.code === 'forbidden' && !params.isContinuation && itemCallsExecuted === 0) {
            upstreamCallsOnRequest += 1;
            const readable = await this.confirmSingleLaunchItemReadable(
              session.project,
              session.resolvedLaunchIds[0],
              token,
              callUpstream,
            );
            if (readable) {
              return { kind: 'fallback_to_path_d', upstreamCallsOnRequest };
            }
            this.evictForViewerProject(auth.viewer.login, session.project);
            throw searchError(403, 'forbidden', 'ReportPortal denied access to test items in this project.');
          }
          if (err.code === 'forbidden') {
            params.onInvalidateSession?.();
            this.evictForViewerProject(auth.viewer.login, session.project);
            throw searchError(403, 'forbidden', 'ReportPortal denied access to test items in this project.');
          }
        }
        if (itemCallsExecuted > 0) params.onInvalidateSession?.();
        throw err;
      }

      const pageElapsedMs = Math.max(0, Date.now() - pageFetchStartedMs);
      lastPageElapsedMs = pageElapsedMs;
      totalPageElapsedMs += pageElapsedMs;
      itemCallsExecuted += 1;
      pagesFetchedThisRequest += 1;
      rowsScannedThisRequest += resp.content.length;

      // Cross-page raw total tracking & drift detection
      if (!resp.hasExplicitTotal) {
        state.initialRawTotalElements = null;
      } else if (state.initialRawTotalElements === null && state.nextUpstreamPage === 1 && !params.isContinuation) {
        state.initialRawTotalElements = resp.page.totalElements;
      } else if (state.initialRawTotalElements !== null && resp.page.totalElements !== state.initialRawTotalElements) {
        state.driftDetected = true;
      }

      const rawSurvivors: Record<string, unknown>[] = [];
      let needSubtypesForBatch = false;

      for (const rawEntry of resp.content) {
        if (!isRecord(rawEntry)) {
          droppedOnRequest += 1;
          unexpectedNonLeafDropped += 1;
          continue;
        }
        const rawLaunchId = typeof rawEntry.launchId === 'number' ? rawEntry.launchId : NaN;
        if (!Number.isSafeInteger(rawLaunchId) || !selectedIdSet.has(rawLaunchId)) {
          // Strict integrity guard: upstream returned a row outside our server-pinned launch set!
          params.onInvalidateSession?.();
          throw searchError(
            502,
            'upstream_integrity_error',
            'Upstream returned a test execution outside the authorized launch scope. Request aborted.',
            { retryable: false },
          );
        }
        if (!isStatisticalLeafItem(rawEntry)) {
          droppedOnRequest += 1;
          unexpectedNonLeafDropped += 1;
          continue;
        }
        if (criteria.testCaseId !== null) {
          // Exact case-sensitive verification removing Java 32-bit String::hashCode collisions.
          if (typeof rawEntry.testCaseId !== 'string' || rawEntry.testCaseId !== criteria.testCaseId) {
            droppedOnRequest += 1;
            continue;
          }
        }
        if (criteria.iattr.length > 0 && !matchesOwnItemAttributes(rawEntry.attributes, criteria.iattr)) {
          droppedOnRequest += 1;
          continue;
        }
        if (rawHasIssue(rawEntry)) needSubtypesForBatch = true;
        rawSurvivors.push(rawEntry);
      }

      const activeSubtypes = needSubtypesForBatch ? await ensureSubtypes() : (subtypeMap ?? parseDefectSubtypes(null));
      const rpVersion = this.getRpVersionFast();

      for (const rawRow of rawSurvivors) {
        const lid = rawRow.launchId as number;
        const launchMeta = session.launchMetaById.get(lid)!;
        const normalized = normalizeSearchItem(rawRow, {
          project: session.project,
          launchMeta,
          subtypeMap: activeSubtypes,
          rpPublicUiUrl: this.rpPublicUiUrl,
          rpVersion,
        });
        if (!normalized) {
          droppedOnRequest += 1;
          unexpectedNonLeafDropped += 1;
          continue;
        }
        const dedupKey = `${normalized.launchId}:${normalized.itemId}`;
        if (session.seenKeys.has(dedupKey)) {
          continue;
        }
        session.seenKeys.add(dedupKey);
        if (emitted.length < pageSize) {
          emitted.push(normalized);
        } else {
          state.bufferedRows.push(normalized);
        }
      }

      state.upstreamTotalPages = resp.page.totalPages;
      state.nextUpstreamPage += 1;
      if (resp.content.length === 0 || state.nextUpstreamPage > resp.page.totalPages) {
        state.allUpstreamExhausted = true;
      }
    }

    if (budgetReason === 'deadline_exceeded' && emitted.length === 0 && pagesFetchedThisRequest === 0) {
      params.onInvalidateSession?.();
      throw searchError(
        504,
        'upstream_timeout',
        'The search exceeded the 12-second time limit before scanning any execution page. Narrow the date window, launch tags, or scenario text and try again.',
        { retryable: true, details: { deadlineMs: this.searchConfig.totalDeadlineMs } },
      );
    }

    // Decision 3e: T3 post-use anchor filter verification (enabled by default: SEARCH_ANCHOR_POSTCHECK=true)
    let postChecked = false;
    if (itemCallsExecuted > 0 && this.searchConfig.anchorPostCheck) {
      try {
        upstreamCallsOnRequest += await this.validatePinnedAnchorById(
          session.project,
          session.anchorFilterId!,
          token,
          params.isContinuation,
          callUpstream,
        );
        postChecked = true;
      } catch (err) {
        if (
          err instanceof SearchHttpError &&
          (err.errorCode === 'anchor_filter_modified' ||
            err.errorCode === 'anchor_filter_deleted' ||
            err.errorCode === 'anchor_filter_recreated')
        ) {
          params.onInvalidateSession?.();
        }
        throw err;
      }
    }

    state.cumulativeDroppedCount += droppedOnRequest;
    state.cumulativeEmittedCount += emitted.length;
    if (unexpectedNonLeafDropped > 0) state.hadUnexpectedLeafDrop = true;
    session.currentPage = targetPage;

    const postFilterActive = postFilterDeclared || state.hadUnexpectedLeafDrop;
    const hasMoreRows = state.bufferedRows.length > 0 || !state.allUpstreamExhausted;
    const atMaxPageDepth = targetPage >= MAX_PAGE;
    const hasNext = hasMoreRows && !atMaxPageDepth;
    const allCandidatesScanned = state.allUpstreamExhausted && state.bufferedRows.length === 0;

    const truncationReasons: TruncationReason[] = [...session.baseTruncationReasons];
    if (budgetReason !== null) addUnique(truncationReasons, budgetReason);
    if (atMaxPageDepth && hasMoreRows) addUnique(truncationReasons, 'page_depth_limit_reached');

    const isLaunchSubset =
      session.coveredLaunchCount < session.candidateLaunchCount ||
      session.horizonExcludedCount > 0 ||
      session.urlTrimmedCount > 0 ||
      (session.itemBudgetTrimmedCount ?? 0) > 0;

    // Canonical 5-state `totalAccuracy` from Page 1 (BACKEND_CONTRACT_V3.md §8.3)
    let totalAccuracy: TotalAccuracy;
    let totalElements: number | null = null;
    let upperBoundTotalElements: number | null = null;
    let totalPages: number | null = null;

    if (budgetReason !== null) {
      totalAccuracy = 'partial_coverage';
    } else if (state.driftDetected || state.initialRawTotalElements === null) {
      totalAccuracy = 'unknown';
    } else if (postFilterActive && !allCandidatesScanned) {
      totalAccuracy = 'upper_bound';
      const remainingCandidateUpper = state.initialRawTotalElements - state.cumulativeDroppedCount;
      const knownFloor = state.cumulativeEmittedCount + state.bufferedRows.length;
      upperBoundTotalElements = Math.max(knownFloor, remainingCandidateUpper);
    } else {
      const exactTotal = postFilterActive ? state.cumulativeEmittedCount : state.initialRawTotalElements;
      totalAccuracy = isLaunchSubset ? 'exact_within_bounds' : 'exact';
      totalElements = exactTotal;
      totalPages = exactTotal === 0 ? 0 : Math.ceil(exactTotal / pageSize);
    }

    // Structured non-fatal warnings
    if (criteria.iattr.length > 0) addWarning(warnings, 'iattr_post_filter_active');
    if (criteria.testCaseId !== null) addWarning(warnings, 'test_case_id_hash_guard_active');
    if (
      criteria.issueTypes.some((t) => t.toLowerCase().startsWith('ti')) &&
      (criteria.statuses.length === 0 || criteria.statuses.includes('SKIPPED'))
    ) {
      addWarning(warnings, 'skipped_auto_ti_included');
    }
    if (unexpectedNonLeafDropped > 0) addWarning(warnings, 'unexpected_non_leaf_filtered');
    if (state.driftDetected) addWarning(warnings, 'result_set_changed_during_paging');
    if (session.horizonBoundaryTieAmbiguous) addWarning(warnings, 'horizon_boundary_tie_ambiguous');
    if (emitted.length === 0 && hasNext && budgetReason !== null) {
      addWarning(warnings, 'empty_slice_more_available');
    }

    const items = annotatePageDuplicatesInLaunch(emitted);
    const complete = truncationReasons.length === 0 && !isLaunchSubset;

    const dto: ExecutionSearchResponseDto = {
      schemaVersion: '3.0',
      collectedAt: this.now().toISOString(),
      project: session.project,
      executionMode: 'strategy_a_plus',
      fallbackReason: null,
      consistencyStatus: state.driftDetected ? 'drift_detected' : 'stable',
      sessionExpiresAt: null,
      appliedCriteria: {
        scenarioName: criteria.scenarioName,
        testCaseId: criteria.testCaseId,
        launchName: criteria.launchName,
        includeInterrupted: criteria.includeInterrupted,
        lattr: criteria.lattr,
        iattr: criteria.iattr,
        statuses: criteria.statuses,
        issueTypes: criteria.issueTypes,
        hasRetries: criteria.hasRetries,
        sort: criteria.sort,
      },
      items,
      pagination: {
        page: targetPage,
        pageSize,
        maxPages: MAX_PAGE,
        returnedOnPage: items.length,
        totalElements,
        upperBoundTotalElements,
        totalPages,
        totalAccuracy,
        hasNext,
        hasPrev: targetPage > 1,
        nextCursor: null,
        prevCursor: null,
        sortApplied: 'startTime DESC, itemId DESC',
        postFilterActive,
        scannedRowsOnRequest: rowsScannedThisRequest,
        upstreamCallsOnRequest,
        postFilteredDroppedOnRequest: droppedOnRequest,
        cumulativeDroppedInSession: state.cumulativeDroppedCount,
      },
      coverage: {
        complete,
        truncationReasons,
        windowApplied: criteria.windowApplied,
        candidateLaunchCount: session.candidateLaunchCount,
        coveredLaunchCount: session.coveredLaunchCount,
        anchorHorizonLimit: this.searchConfig.anchorHorizonLimit,
        maxLaunchCap: this.searchConfig.maxLaunches,
        horizonExcludedCount: session.horizonExcludedCount,
        urlTrimmedCount: session.urlTrimmedCount,
        itemBudgetTrimmedCount: session.itemBudgetTrimmedCount ?? 0,
        estimatedCoveredItems: session.estimatedCoveredItems ?? 0,
        maxEstimatedItems: this.searchConfig.maxEstimatedItems,
        upstreamUrlBytes: state.upstreamUrlBytes,
        includeInterrupted: criteria.includeInterrupted,
        excludedLaunchKinds: buildExcludedLaunchKinds(criteria.includeInterrupted),
        failedLaunchIds: [],
        unscannedLaunchIds: [],
        anchorValidation: {
          validated: true,
          postChecked,
          filterName: this.searchConfig.anchorFilterName,
          note: postChecked
            ? 'Validated Launch filter condition (number gte 1) and sort (startTime DESC) before and after item query.'
            : 'Validated Launch filter condition (number gte 1) and sort (startTime DESC) immediately prior to query.',
        },
      },
      warnings,
    };

    return { kind: 'ok', dto, hasNext };
  }

  /**
   * Strictly serial (`c = 1`) Path D bounded k-way global merge (`startTime DESC, itemId DESC`)
   * with per-launch multi-page cursors stored server-side in `SearchSession` (BACKEND_CONTRACT_V3.md §6.3).
   */
  private async runPathDPage(params: {
    session: Omit<SearchSession, 'token' | 'createdAtMs' | 'lastAccessedAtMs' | 'expiresAtMs' | 'hardExpiresAtMs'>;
    isContinuation: boolean;
    alreadyConfirmedReadable: boolean;
    auth: AuthorizedProjectContext;
    token: string;
    callUpstream: <T>(fn: (timeoutMs: number, signal?: AbortSignal) => Promise<T>) => Promise<T>;
    remainingMs: () => number;
    initialUpstreamCalls: number;
    onInvalidateSession?: () => void;
  }): Promise<{ dto: ExecutionSearchResponseDto; hasNext: boolean }> {
    const { session, auth, token, callUpstream, remainingMs } = params;
    const state = session.pathD!;
    const cursors = state.cursors;
    const criteria = session.criteria;
    const targetPage = session.currentPage + 1;
    const pageSize = criteria.pageSize;
    const postFilterDeclared = criteria.iattr.length > 0 || criteria.testCaseId !== null;
    const chunkSize = Math.min(100, postFilterDeclared ? Math.max(pageSize, 50) : pageSize);

    let upstreamCallsOnRequest = params.initialUpstreamCalls;
    let callsUsedThisRequest = 0;
    let rowsScannedThisRequest = 0;
    let droppedOnRequest = 0;
    let unexpectedNonLeafDropped = 0;
    let budgetReason: 'scan_budget_exceeded' | 'deadline_exceeded' | null = null;
    let anyLaunchCallSucceeded = params.alreadyConfirmedReadable || params.isContinuation;
    let lastCallElapsedMs = 0;
    let totalCallElapsedMs = 0;
    let subtypeMap: Record<string, DefectSubtypeInfo> | null = null;
    const emitted: ExecutionSearchItemDto[] = [];

    const ensureSubtypes = async (): Promise<Record<string, DefectSubtypeInfo>> => {
      if (subtypeMap) return subtypeMap;
      const rem = remainingMs();
      if (rem < MIN_REMAINING_FOR_UPSTREAM_MS) {
        subtypeMap = parseDefectSubtypes(null);
        return subtypeMap;
      }
      subtypeMap = await callUpstream((timeoutMs, signal) =>
        this.getDefectSubtypesNonFatal(auth, token, {
          refresh: false,
          signal,
          timeoutMs,
        }),
      );
      return subtypeMap;
    };

    const rpVersion = this.getRpVersionFast();

    while (emitted.length < pageSize) {
      // Phase 1: Ensure every active (non-exhausted, non-failed) launch has a verified head row.
      for (let i = 0; i < cursors.length; i += 1) {
        const cursor = cursors[i];
        while (!cursor.exhausted && !cursor.failed && cursor.bufferIndex >= cursor.buffer.length) {
          if (
            callsUsedThisRequest >= this.searchConfig.pathDMaxUpstreamCalls ||
            rowsScannedThisRequest >= this.searchConfig.pathDMaxScanRows
          ) {
            budgetReason = 'scan_budget_exceeded';
            break;
          }
          const remMs = remainingMs();
          if (callsUsedThisRequest === 0) {
            if (remMs < MIN_REMAINING_FOR_UPSTREAM_MS) {
              budgetReason = 'deadline_exceeded';
              break;
            }
          } else {
            // DEF-QA-S21-001: avoid starting an unaffordable Path D refill call that would timeout
            // and mark the launch permanently failed; instead stop cleanly and defer to `nextCursor`.
            const avgCallElapsedMs = totalCallElapsedMs / callsUsedThisRequest;
            const estimatedNextCallMs = Math.max(
              MIN_REMAINING_FOR_UPSTREAM_MS,
              Math.ceil(Math.max(lastCallElapsedMs, avgCallElapsedMs) * REFILL_ESTIMATE_HEADROOM_FACTOR),
            );
            if (remMs < estimatedNextCallMs) {
              budgetReason = 'deadline_exceeded';
              break;
            }
          }

          const { rawQuery } = buildPathDItemQuery({
            apiBasePath: this.client.getApiBasePath(),
            project: session.project,
            launchId: cursor.launchId,
            criteria,
            page: cursor.nextUpstreamPage,
            chunkSize,
            maxUpstreamUrlBytes: this.searchConfig.maxUpstreamUrlBytes,
          });

          let resp;
          const callStartedMs = Date.now();
          try {
            upstreamCallsOnRequest += 1;
            callsUsedThisRequest += 1;
            resp = await callUpstream((timeoutMs, signal) =>
              this.client.searchItemsRaw(session.project, rawQuery, token, {
                fallbackPage: cursor.nextUpstreamPage,
                fallbackSize: chunkSize,
                signal,
                timeoutMs,
              }),
            );
          } catch (err) {
            if (isAbortedError(err)) {
              params.onInvalidateSession?.();
              throw err;
            }
            if (err instanceof RpUpstreamError) {
              if (err.code === 'unauthorized') {
                params.onInvalidateSession?.();
                throw mapUpstreamErrorToSearchError(err, this.searchConfig.totalDeadlineMs);
              }
              if (err.code === 'forbidden' && i === 0 && !anyLaunchCallSucceeded) {
                this.evictForViewerProject(auth.viewer.login, session.project);
                throw searchError(403, 'forbidden', 'ReportPortal denied access to test items in this project.');
              }
              cursor.failed = true;
              cursor.failureCode =
                err.code === 'timeout'
                  ? 'timeout'
                  : err.code === 'forbidden'
                    ? 'forbidden'
                    : err.code === 'http' && err.httpStatus === 404
                      ? 'not_found'
                      : 'http_error';
              break;
            }
            cursor.failed = true;
            cursor.failureCode = 'http_error';
            break;
          }

          const callElapsedMs = Math.max(0, Date.now() - callStartedMs);
          lastCallElapsedMs = callElapsedMs;
          totalCallElapsedMs += callElapsedMs;
          anyLaunchCallSucceeded = true;
          rowsScannedThisRequest += resp.content.length;

          if (!resp.hasExplicitTotal) {
            cursor.hasExplicitTotal = false;
            cursor.upstreamTotalElements = null;
          } else if (cursor.upstreamTotalElements !== null && resp.page.totalElements !== cursor.upstreamTotalElements) {
            state.driftDetected = true;
            cursor.upstreamTotalElements = resp.page.totalElements;
          } else if (cursor.upstreamTotalElements === null) {
            cursor.upstreamTotalElements = resp.page.totalElements;
          }

          cursor.upstreamTotalPages = resp.page.totalPages;
          cursor.nextUpstreamPage += 1;

          const rawSurvivors: Record<string, unknown>[] = [];
          let needSubtypes = false;
          for (const rawEntry of resp.content) {
            if (!isRecord(rawEntry)) {
              droppedOnRequest += 1;
              cursor.droppedByPostFilter += 1;
              unexpectedNonLeafDropped += 1;
              continue;
            }
            const rawLid = typeof rawEntry.launchId === 'number' ? rawEntry.launchId : NaN;
            if (!Number.isSafeInteger(rawLid) || rawLid !== cursor.launchId) {
              params.onInvalidateSession?.();
              throw searchError(
                502,
                'upstream_integrity_error',
                'Upstream returned a test execution outside the queried launch.',
                { retryable: false },
              );
            }
            if (!isStatisticalLeafItem(rawEntry)) {
              droppedOnRequest += 1;
              cursor.droppedByPostFilter += 1;
              unexpectedNonLeafDropped += 1;
              continue;
            }
            if (criteria.testCaseId !== null) {
              if (typeof rawEntry.testCaseId !== 'string' || rawEntry.testCaseId !== criteria.testCaseId) {
                droppedOnRequest += 1;
                cursor.droppedByPostFilter += 1;
                continue;
              }
            }
            if (criteria.iattr.length > 0 && !matchesOwnItemAttributes(rawEntry.attributes, criteria.iattr)) {
              droppedOnRequest += 1;
              cursor.droppedByPostFilter += 1;
              continue;
            }
            if (rawHasIssue(rawEntry)) needSubtypes = true;
            rawSurvivors.push(rawEntry);
          }

          const activeSubtypes = needSubtypes ? await ensureSubtypes() : (subtypeMap ?? parseDefectSubtypes(null));
          const launchMeta = session.launchMetaById.get(cursor.launchId)!;

          const batchItems: ExecutionSearchItemDto[] = [];
          for (const rawRow of rawSurvivors) {
            const normalized = normalizeSearchItem(rawRow, {
              project: session.project,
              launchMeta,
              subtypeMap: activeSubtypes,
              rpPublicUiUrl: this.rpPublicUiUrl,
              rpVersion,
            });
            if (!normalized) {
              droppedOnRequest += 1;
              cursor.droppedByPostFilter += 1;
              unexpectedNonLeafDropped += 1;
              continue;
            }
            const key = `${normalized.launchId}:${normalized.itemId}`;
            if (session.seenKeys.has(key)) continue;
            batchItems.push(normalized);
          }

          // Keep unemitted buffer strictly ordered (`startTime DESC, itemId DESC`)
          if (batchItems.length > 0) {
            batchItems.sort(compareSearchItemsDesc);
            if (cursor.bufferIndex >= cursor.buffer.length) {
              cursor.buffer = batchItems;
              cursor.bufferIndex = 0;
            } else {
              const remaining = cursor.buffer.slice(cursor.bufferIndex);
              cursor.buffer = [...remaining, ...batchItems].sort(compareSearchItemsDesc);
              cursor.bufferIndex = 0;
            }
          }

          if (resp.content.length === 0 || cursor.nextUpstreamPage > resp.page.totalPages) {
            if (cursor.bufferIndex >= cursor.buffer.length) {
              cursor.exhausted = true;
            }
          }
        }
        if (budgetReason !== null) break;
      }

      if (budgetReason !== null) {
        // NEVER emit unverified out-of-order rows past an unrefilled launch head!
        break;
      }

      // Phase 2: Select global maximum head across all non-failed launches (`startTime DESC, itemId DESC`).
      let bestCursor: PathDLaunchCursor | null = null;
      let bestRow: ExecutionSearchItemDto | null = null;
      for (const cursor of cursors) {
        if (cursor.failed || cursor.bufferIndex >= cursor.buffer.length) continue;
        const head = cursor.buffer[cursor.bufferIndex];
        if (!bestRow || compareSearchItemsDesc(head, bestRow) < 0) {
          bestRow = head;
          bestCursor = cursor;
        }
      }

      if (!bestCursor || !bestRow) {
        break; // All non-failed launches exhausted!
      }

      bestCursor.bufferIndex += 1;
      if (bestCursor.bufferIndex >= bestCursor.buffer.length) {
        // Reclaim consumed rows immediately to keep pod memory well under 256 MiB.
        bestCursor.buffer = [];
        bestCursor.bufferIndex = 0;
        if (bestCursor.upstreamTotalPages !== null && bestCursor.nextUpstreamPage > bestCursor.upstreamTotalPages) {
          bestCursor.exhausted = true;
        }
      }

      const key = `${bestRow.launchId}:${bestRow.itemId}`;
      if (session.seenKeys.has(key)) continue;
      session.seenKeys.add(key);
      emitted.push(bestRow);
    }

    const failedLaunchIds = cursors.filter((c) => c.failed).map((c) => c.launchId);
    const unscannedLaunchIds = cursors
      .filter((c) => !c.failed && c.upstreamTotalPages === null)
      .map((c) => c.launchId);

    // If ALL launches failed and zero rows emitted -> fail honestly with 504 / 403 / 502!
    if (failedLaunchIds.length === cursors.length && emitted.length === 0) {
      params.onInvalidateSession?.();
      if (cursors.every((c) => c.failureCode === 'timeout')) {
        throw searchError(
          504,
          'upstream_timeout',
          'All launches timed out during bounded fallback search. Narrow your criteria and try again.',
          { retryable: true, details: { deadlineMs: this.searchConfig.totalDeadlineMs } },
        );
      }
      if (cursors.every((c) => c.failureCode === 'forbidden')) {
        this.evictForViewerProject(auth.viewer.login, session.project);
        throw searchError(403, 'forbidden', 'ReportPortal denied access to test items in this project.');
      }
      throw searchError(
        502,
        'upstream_unavailable',
        'ReportPortal upstream service failed across all covered launches. Please try again shortly.',
        { retryable: true },
      );
    }

    if (budgetReason === 'deadline_exceeded' && emitted.length === 0 && unscannedLaunchIds.length === cursors.length) {
      params.onInvalidateSession?.();
      throw searchError(
        504,
        'upstream_timeout',
        'The search exceeded the 12-second time limit. Narrow the date window, launch tags, or scenario text and try again.',
        { retryable: true, details: { deadlineMs: this.searchConfig.totalDeadlineMs } },
      );
    }

    state.cumulativeDroppedCount += droppedOnRequest;
    state.cumulativeEmittedCount += emitted.length;
    if (unexpectedNonLeafDropped > 0) state.hadUnexpectedLeafDrop = true;
    session.currentPage = targetPage;

    const postFilterActive = postFilterDeclared || state.hadUnexpectedLeafDrop;
    const totalBuffered = cursors.reduce(
      (sum, c) => sum + (c.failed ? 0 : Math.max(0, c.buffer.length - c.bufferIndex)),
      0,
    );
    const hasMoreRows = cursors.some(
      (c) => !c.failed && (!c.exhausted || c.bufferIndex < c.buffer.length),
    );
    const atMaxPageDepth = targetPage >= MAX_PAGE;
    const hasNext = hasMoreRows && !atMaxPageDepth;
    const allCandidatesScanned = !hasMoreRows;

    const truncationReasons: TruncationReason[] = [...session.baseTruncationReasons];
    if (failedLaunchIds.length > 0) addUnique(truncationReasons, 'partial_launch_failure');
    if (budgetReason !== null) addUnique(truncationReasons, budgetReason);
    if (atMaxPageDepth && hasMoreRows) addUnique(truncationReasons, 'page_depth_limit_reached');

    const allTotalsKnown = cursors.every(
      (c) => !c.failed && c.hasExplicitTotal && c.upstreamTotalElements !== null,
    );
    const sumRawTotals = allTotalsKnown
      ? cursors.reduce((sum, c) => sum + (c.upstreamTotalElements ?? 0), 0)
      : null;

    let totalAccuracy: TotalAccuracy;
    let totalElements: number | null = null;
    let upperBoundTotalElements: number | null = null;
    let totalPages: number | null = null;

    if (failedLaunchIds.length > 0 || budgetReason !== null) {
      totalAccuracy = 'partial_coverage';
    } else if (state.driftDetected || sumRawTotals === null) {
      totalAccuracy = 'unknown';
    } else if (postFilterActive && !allCandidatesScanned) {
      totalAccuracy = 'upper_bound';
      const remainingUpper = sumRawTotals - state.cumulativeDroppedCount;
      const floor = state.cumulativeEmittedCount + totalBuffered;
      upperBoundTotalElements = Math.max(floor, remainingUpper);
    } else {
      const exactTotal = postFilterActive ? state.cumulativeEmittedCount : sumRawTotals;
      const isSubset = session.coveredLaunchCount < session.candidateLaunchCount;
      totalAccuracy = isSubset ? 'exact_within_bounds' : 'exact';
      totalElements = exactTotal;
      totalPages = exactTotal === 0 ? 0 : Math.ceil(exactTotal / pageSize);
    }

    const warnings: ExecutionSearchWarningDto[] = [];
    if (criteria.iattr.length > 0) addWarning(warnings, 'iattr_post_filter_active');
    if (criteria.testCaseId !== null) addWarning(warnings, 'test_case_id_hash_guard_active');
    if (
      criteria.issueTypes.some((t) => t.toLowerCase().startsWith('ti')) &&
      (criteria.statuses.length === 0 || criteria.statuses.includes('SKIPPED'))
    ) {
      addWarning(warnings, 'skipped_auto_ti_included');
    }
    if (unexpectedNonLeafDropped > 0) addWarning(warnings, 'unexpected_non_leaf_filtered');
    if (state.driftDetected) addWarning(warnings, 'result_set_changed_during_paging');
    if (failedLaunchIds.length > 0) addWarning(warnings, 'partial_launch_failure_order_gap');
    if (emitted.length === 0 && hasNext && budgetReason !== null) {
      addWarning(warnings, 'empty_slice_more_available');
    }

    const items = annotatePageDuplicatesInLaunch(emitted);
    const complete =
      truncationReasons.length === 0 &&
      failedLaunchIds.length === 0 &&
      unscannedLaunchIds.length === 0 &&
      session.coveredLaunchCount === session.candidateLaunchCount;

    const dto: ExecutionSearchResponseDto = {
      schemaVersion: '3.0',
      collectedAt: this.now().toISOString(),
      project: session.project,
      executionMode: 'path_d_bounded',
      fallbackReason: session.fallbackReason,
      consistencyStatus: state.driftDetected ? 'drift_detected' : 'stable',
      sessionExpiresAt: null,
      appliedCriteria: {
        scenarioName: criteria.scenarioName,
        testCaseId: criteria.testCaseId,
        launchName: criteria.launchName,
        includeInterrupted: criteria.includeInterrupted,
        lattr: criteria.lattr,
        iattr: criteria.iattr,
        statuses: criteria.statuses,
        issueTypes: criteria.issueTypes,
        hasRetries: criteria.hasRetries,
        sort: criteria.sort,
      },
      items,
      pagination: {
        page: targetPage,
        pageSize,
        maxPages: MAX_PAGE,
        returnedOnPage: items.length,
        totalElements,
        upperBoundTotalElements,
        totalPages,
        totalAccuracy,
        hasNext,
        hasPrev: targetPage > 1,
        nextCursor: null,
        prevCursor: null,
        sortApplied: 'startTime DESC, itemId DESC',
        postFilterActive,
        scannedRowsOnRequest: rowsScannedThisRequest,
        upstreamCallsOnRequest,
        postFilteredDroppedOnRequest: droppedOnRequest,
        cumulativeDroppedInSession: state.cumulativeDroppedCount,
      },
      coverage: {
        complete,
        truncationReasons,
        windowApplied: criteria.windowApplied,
        candidateLaunchCount: session.candidateLaunchCount,
        coveredLaunchCount: session.coveredLaunchCount,
        anchorHorizonLimit: null,
        maxLaunchCap: this.searchConfig.pathDMaxLaunches,
        horizonExcludedCount: 0,
        urlTrimmedCount: 0,
        itemBudgetTrimmedCount: 0,
        maxEstimatedItems: null,
        upstreamUrlBytes: null,
        includeInterrupted: criteria.includeInterrupted,
        excludedLaunchKinds: buildExcludedLaunchKinds(criteria.includeInterrupted),
        failedLaunchIds,
        unscannedLaunchIds,
        anchorValidation: null,
      },
      warnings,
    };

    return { dto, hasNext };
  }

  private buildEmptyResponse(params: {
    project: string;
    executionMode: ExecutionSearchMode;
    fallbackReason: FallbackReason | null;
    criteria: NormalizedSearchCriteria;
    candidateLaunchCount: number;
    coveredLaunchCount: number;
    horizonExcludedCount: number;
    urlTrimmedCount: number;
    upstreamCallsOnRequest: number;
    truncationReasons: TruncationReason[];
    anchorValidated: boolean;
    totalAccuracy: 'exact' | 'exact_within_bounds';
  }): ExecutionSearchResponseDto {
    const warnings: ExecutionSearchWarningDto[] = [];
    if (
      params.criteria.issueTypes.some((t) => t.toLowerCase().startsWith('ti')) &&
      (params.criteria.statuses.length === 0 || params.criteria.statuses.includes('SKIPPED'))
    ) {
      addWarning(warnings, 'skipped_auto_ti_included');
    }
    const isStrategyA = params.executionMode === 'strategy_a_plus';
    return {
      schemaVersion: '3.0',
      collectedAt: this.now().toISOString(),
      project: params.project,
      executionMode: params.executionMode,
      fallbackReason: params.fallbackReason,
      consistencyStatus: 'stable',
      sessionExpiresAt: null,
      appliedCriteria: {
        scenarioName: params.criteria.scenarioName,
        testCaseId: params.criteria.testCaseId,
        launchName: params.criteria.launchName,
        includeInterrupted: params.criteria.includeInterrupted,
        lattr: params.criteria.lattr,
        iattr: params.criteria.iattr,
        statuses: params.criteria.statuses,
        issueTypes: params.criteria.issueTypes,
        hasRetries: params.criteria.hasRetries,
        sort: params.criteria.sort,
      },
      items: [],
      pagination: {
        page: 1,
        pageSize: params.criteria.pageSize,
        maxPages: MAX_PAGE,
        returnedOnPage: 0,
        totalElements: 0,
        upperBoundTotalElements: null,
        totalPages: 0,
        totalAccuracy: params.totalAccuracy,
        hasNext: false,
        hasPrev: false,
        nextCursor: null,
        prevCursor: null,
        sortApplied: 'startTime DESC, itemId DESC',
        postFilterActive: params.criteria.iattr.length > 0 || params.criteria.testCaseId !== null,
        scannedRowsOnRequest: 0,
        upstreamCallsOnRequest: params.upstreamCallsOnRequest,
        postFilteredDroppedOnRequest: 0,
        cumulativeDroppedInSession: 0,
      },
      coverage: {
        complete:
          params.truncationReasons.length === 0 && params.coveredLaunchCount === params.candidateLaunchCount,
        truncationReasons: params.truncationReasons,
        windowApplied: params.criteria.windowApplied,
        candidateLaunchCount: params.candidateLaunchCount,
        coveredLaunchCount: params.coveredLaunchCount,
        anchorHorizonLimit: isStrategyA ? this.searchConfig.anchorHorizonLimit : null,
        maxLaunchCap: isStrategyA ? this.searchConfig.maxLaunches : this.searchConfig.pathDMaxLaunches,
        horizonExcludedCount: params.horizonExcludedCount,
        urlTrimmedCount: params.urlTrimmedCount,
        itemBudgetTrimmedCount: 0,
        estimatedCoveredItems: 0,
        maxEstimatedItems: isStrategyA ? this.searchConfig.maxEstimatedItems : null,
        upstreamUrlBytes: null,
        includeInterrupted: params.criteria.includeInterrupted,
        excludedLaunchKinds: buildExcludedLaunchKinds(params.criteria.includeInterrupted),
        failedLaunchIds: [],
        unscannedLaunchIds: [],
        anchorValidation:
          isStrategyA && params.anchorValidated
            ? {
                validated: true,
                postChecked: false,
                filterName: this.searchConfig.anchorFilterName,
                note: 'Validated Launch filter prior to launch resolution; zero matching launches required no item query.',
              }
            : null,
      },
      warnings,
    };
  }

  /**
   * 2. `GET /portfolio/api/projects/:project/executions/facets`
   * Bounded, strictly separated Launch vs Case tag suggestions (zero counts, max 50 items, `isSample: true`).
   * Gracefully degrades returning empty lists + warning on upstream error so manual input always works.
   */
  async getFacets(
    token: string,
    project: string,
    searchParams: URLSearchParams,
    opts: { signal?: AbortSignal; startedMs?: number } = {},
  ): Promise<FacetsExecutionResult> {
    const startedMs = opts.startedMs ?? Date.now();
    const deadlineMs = startedMs + this.searchConfig.totalDeadlineMs;
    const remainingMs = () => deadlineMs - Date.now();

    this.assertProjectSlug(project);
    const auth = await this.authorizeFirst(token, project, opts.signal, remainingMs);

    if (!this.isEnabledForProject(project) || !this.searchConfig.facetsEnabled) {
      throw searchError(404, 'search_feature_disabled', 'Cross-launch tag suggestions are not enabled for this project.');
    }

    const req = validateFacetsQuery(searchParams);
    const isOperator = auth.userRole !== 'ADMINISTRATOR' && auth.projectRole === 'OPERATOR';
    const anchorFilterStatus = this.anchorRegistry.getStatusHint(project, isOperator);

    // Cache strictly keyed by `effectiveAuthScopeKey` (checked ONLY after authorizeProjectViewer!).
    const cacheKey = `${auth.effectiveAuthScopeKey}:${project}:facets:${req.source}:${req.key ?? ''}:${req.q}:${req.limit}`;
    const hit = this.getScopedCache(this.facetsCache, cacheKey, this.searchConfig.facetsCacheTtlMs, req.refresh);
    if (hit) {
      const cachedDto: ExecutionFacetsResponseDto = {
        ...hit,
        cached: true,
        anchorFilterStatus,
      };
      return {
        dto: cachedDto,
        logMeta: {
          project,
          source: req.source,
          kind: req.key ? 'values' : 'keys',
          cached: true,
          launchItems: cachedDto.launch?.items.length ?? 0,
          itemItems: cachedDto.item?.items.length ?? 0,
        },
      };
    }

    // Uncached upstream calls share the single global concurrency slot (`c = 1`, `queueMax = 0`).
    const slot = this.gate.tryAcquire();
    if (!slot.acquired) {
      throw searchError(
        429,
        'search_busy',
        'Another cross-launch search operation is in progress. You can still enter tag filters manually.',
        { retryable: true, retryAfterSeconds: slot.retryAfterSeconds },
      );
    }

    let abortRecord: { abortCause: AbortCause; elapsedUpstreamMs: number } | null = null;
    const warnings: string[] = [];
    let degraded = false;

    const fetchList = async (source: 'launch' | 'item'): Promise<ExecutionFacetListDto> => {
      const kind = req.key ? 'values' : 'keys';
      const empty: ExecutionFacetListDto = {
        source,
        kind,
        key: req.key,
        items: [],
        truncated: false,
        maxItems: 50,
        isSample: true,
        complete: false,
        countsAvailable: false,
      };

      const rem = remainingMs();
      if (rem < MIN_REMAINING_FOR_UPSTREAM_MS) {
        degraded = true;
        warnings.push(`${source === 'launch' ? 'Launch' : 'Case'} attribute suggestions timed out; manual tag entry remains available.`);
        return empty;
      }

      const timeoutMs = Math.min(this.searchConfig.upstreamTimeoutMs, Math.max(100, rem));
      const callStart = Date.now();
      try {
        let rawList: string[];
        if (source === 'launch') {
          rawList = req.key
            ? await this.client.listLaunchAttributeValues(project, req.key, req.q, token, {
                signal: opts.signal,
                timeoutMs,
              })
            : await this.client.listLaunchAttributeKeys(project, req.q, token, {
                signal: opts.signal,
                timeoutMs,
              });
        } else {
          rawList = req.key
            ? await this.client.listProjectItemAttributeValues(project, req.key, req.q, token, {
                signal: opts.signal,
                timeoutMs,
              })
            : await this.client.listProjectItemAttributeKeys(project, req.q, token, {
                signal: opts.signal,
                timeoutMs,
              });
        }

        const dedup: string[] = [];
        const seen = new Set<string>();
        for (const entry of rawList) {
          const val = entry.trim();
          if (!val) continue;
          if (kind === 'keys' && INTERNAL_ATTR_PREFIXES.some((p) => val.startsWith(p))) continue;
          if (!seen.has(val)) {
            seen.add(val);
            dedup.push(val);
          }
        }
        const truncated = dedup.length > req.limit;
        return {
          source,
          kind,
          key: req.key,
          items: dedup.slice(0, req.limit),
          truncated,
          maxItems: 50,
          isSample: true,
          complete: false,
          countsAvailable: false,
        };
      } catch (err) {
        const elapsed = Math.max(0, Date.now() - callStart);
        if (isAbortedError(err) || opts.signal?.aborted) {
          abortRecord = { abortCause: 'client_disconnect', elapsedUpstreamMs: elapsed };
          throw err;
        }
        if (err instanceof RpUpstreamError) {
          if (err.code === 'unauthorized') {
            throw mapUpstreamErrorToSearchError(err, this.searchConfig.totalDeadlineMs);
          }
          if (err.code === 'forbidden') {
            this.evictForViewerProject(auth.viewer.login, project);
            throw mapUpstreamErrorToSearchError(err, this.searchConfig.totalDeadlineMs, 'project_forbidden');
          }
          if (err.code === 'timeout') {
            abortRecord = {
              abortCause: remainingMs() <= 0 ? 'deadline_exceeded' : 'upstream_timeout',
              elapsedUpstreamMs: elapsed,
            };
          }
        }
        // Graceful degradation: empty list + generic non-sensitive warning so manual input always works!
        degraded = true;
        warnings.push(
          `${source === 'launch' ? 'Launch' : 'Case'} attribute suggestions are temporarily unavailable; manual tag entry remains available.`,
        );
        return empty;
      }
    };

    try {
      // Strictly serial (at most 2 upstream calls, never parallel!).
      const launch = req.source === 'launch' || req.source === 'both' ? await fetchList('launch') : null;
      const item = req.source === 'item' || req.source === 'both' ? await fetchList('item') : null;

      const dto: ExecutionFacetsResponseDto = {
        schemaVersion: '3.0',
        collectedAt: this.now().toISOString(),
        project,
        cached: false,
        anchorFilterStatus,
        launch,
        item,
        warnings,
      };

      if (!degraded) {
        this.setScopedCache(
          this.facetsCache,
          cacheKey,
          auth.viewer.login,
          project,
          dto,
          this.searchConfig.facetsCacheTtlMs,
        );
      }

      return {
        dto,
        logMeta: {
          project,
          source: req.source,
          kind: req.key ? 'values' : 'keys',
          cached: false,
          degraded,
          launchItems: launch?.items.length ?? 0,
          itemItems: item?.items.length ?? 0,
        },
      };
    } finally {
      slot.release(
        abortRecord
          ? {
              kind: 'aborted',
              abortCause: (abortRecord as { abortCause: AbortCause; elapsedUpstreamMs: number }).abortCause,
              elapsedUpstreamMs: (abortRecord as { abortCause: AbortCause; elapsedUpstreamMs: number }).elapsedUpstreamMs,
              executionMode: 'facets',
              hadIattr: false,
            }
          : { kind: 'clean' },
      );
    }
  }

  /**
   * 3. Fast on-demand Evidence Preview (`GET /portfolio/api/projects/:project/items/:itemId/evidence?mode=search_preview`).
   *
   * - Lightweight 3–4 PK/single-item calls; does NOT acquire the global search slot.
   * - Bypasses 400-launch overview scan, 15,000-leaf full-launch download, and `BUG-EXT-01` (`listDebugLaunches`).
   * - Decision 3f: log limit `20` (`logTime,DESC`), `8,192` chars/entry, `65,536` chars total, `logsStatus` enum.
   * - Decision 3g: `ambiguousLaunchRecords: []`, `launchCardinality: null`, `isAmbiguousInLaunch: null`.
   * - Strictly never substitutes a sibling or Dashboard `currentRun`.
   */
  async getSearchPreviewEvidence(
    token: string,
    project: string,
    itemId: number,
    opts: { launchId: number; refresh?: boolean; signal?: AbortSignal; startedMs?: number },
  ): Promise<SearchPreviewEvidenceResult> {
    const startedMs = opts.startedMs ?? Date.now();
    const deadlineMs = startedMs + this.searchConfig.totalDeadlineMs;
    const remainingMs = () => deadlineMs - Date.now();
    const refresh = Boolean(opts.refresh);

    this.assertProjectSlug(project);

    // Step 1: Project-level authz FIRST -> 401 unauthorized / 403 project_forbidden
    const auth = await this.authorizeFirst(token, project, opts.signal, remainingMs);

    const callTimeout = () => Math.min(this.searchConfig.upstreamTimeoutMs, Math.max(100, remainingMs()));

    // Step 2: Launch lookup & authorization FIRST (so OPERATOR on DEBUG -> 403 item_forbidden!)
    let rawLaunch: unknown;
    try {
      rawLaunch = await this.client.getLaunch(project, opts.launchId, token, opts.signal, callTimeout());
    } catch (err) {
      if (isAbortedError(err)) throw err;
      if (err instanceof RpUpstreamError) {
        if (err.code === 'http' && err.httpStatus === 404) {
          throw searchError(404, 'target_not_found', 'The requested launch could not be found in this project.', {
            fields: ['launchId'],
          });
        }
        throw mapUpstreamErrorToSearchError(err, this.searchConfig.totalDeadlineMs, 'item_forbidden');
      }
      throw mapUpstreamErrorToSearchError(err, this.searchConfig.totalDeadlineMs, 'item_forbidden');
    }

    const parsedLaunch = parseRawLaunchForSearch(rawLaunch);
    if (!parsedLaunch) {
      throw searchError(404, 'target_not_found', 'The requested launch could not be found in this project.', {
        fields: ['launchId'],
      });
    }
    if (
      parsedLaunch.mode !== 'DEFAULT' ||
      parsedLaunch.rawStatus === 'IN_PROGRESS' ||
      !isCompletedLaunchStatus(parsedLaunch.rawStatus)
    ) {
      throw searchError(
        404,
        'target_excluded_launch',
        'DEBUG and IN_PROGRESS launches are excluded from cross-launch search evidence preview.',
        { fields: ['launchId'] },
      );
    }

    // Step 3: Exact item lookup & ownership/leaf verification
    let rawItem: unknown;
    try {
      rawItem = await this.client.getItem(project, itemId, token, opts.signal, callTimeout());
    } catch (err) {
      if (isAbortedError(err)) throw err;
      if (err instanceof RpUpstreamError) {
        if (err.code === 'http' && err.httpStatus === 404) {
          throw searchError(404, 'target_not_found', 'The requested test execution could not be found.', {
            fields: ['itemId'],
          });
        }
        throw mapUpstreamErrorToSearchError(err, this.searchConfig.totalDeadlineMs, 'item_forbidden');
      }
      throw mapUpstreamErrorToSearchError(err, this.searchConfig.totalDeadlineMs, 'item_forbidden');
    }

    if (!isRecord(rawItem)) {
      throw searchError(404, 'target_not_found', 'The requested test execution could not be found.', {
        fields: ['itemId'],
      });
    }
    if (rawItem.launchId !== opts.launchId) {
      throw searchError(
        404,
        'target_launch_mismatch',
        'The requested test execution does not belong to the specified launch and cannot be opened.',
        { fields: ['launchId', 'itemId'] },
      );
    }
    if (!isStatisticalLeafItem(rawItem)) {
      throw searchError(
        404,
        'target_not_statistical_leaf',
        'The requested item is not a statistical leaf test execution.',
        { fields: ['itemId'] },
      );
    }

    // Step 4: Cached defect subtypes (non-fatal fallback on failure)
    const subtypes = await this.getDefectSubtypesNonFatal(auth, token, {
      refresh,
      signal: opts.signal,
      timeoutMs: callTimeout(),
    });

    // Step 5: On-demand bounded log preview (Decision 3f: size=20, logTime,DESC, 8 KiB/entry, 64 KiB total)
    let logsStatus: 'loaded' | 'empty' | 'unavailable' = 'empty';
    const logsLimitApplied = LOG_PREVIEW_DEFAULT_SIZE;
    let logsTotalCount: number | null = null;
    let logsTruncated = false;
    let logs: SearchPreviewEvidenceResponseDto['logs'] = [];

    try {
      const logResp = await this.client.listItemLogs(
        project,
        itemId,
        token,
        { size: logsLimitApplied, timeoutMs: callTimeout() },
        opts.signal,
      );
      const upstreamTotal =
        logResp.page && Number.isFinite(logResp.page.totalElements) ? logResp.page.totalElements : null;
      const bounded = buildBoundedSearchPreviewLogs(logResp.content, upstreamTotal, logsLimitApplied);
      logsStatus = bounded.logsStatus;
      logsTotalCount = bounded.logsTotalCount;
      logsTruncated = bounded.logsTruncated;
      logs = bounded.logs;
    } catch (err) {
      if (isAbortedError(err)) throw err;
      if (err instanceof RpUpstreamError && err.code === 'unauthorized') {
        throw mapUpstreamErrorToSearchError(err, this.searchConfig.totalDeadlineMs);
      }
      // Honest degradation: distinguish 'unavailable' from genuinely 'empty'!
      logsStatus = 'unavailable';
      logsTotalCount = null;
      logsTruncated = false;
      logs = [];
    }

    // Normalize item fields
    const resolvedItemId = typeof rawItem.id === 'number' && Number.isSafeInteger(rawItem.id) ? rawItem.id : itemId;
    const startTime = normalizeIsoTimestamp(rawItem.startTime) ?? new Date(0).toISOString();
    const endTime = normalizeIsoTimestamp(rawItem.endTime);
    const status = toSearchableItemStatus(rawItem.status);
    const name = typeof rawItem.name === 'string' && rawItem.name.trim() ? rawItem.name.trim() : `Item #${resolvedItemId}`;
    const rawTcId = typeof rawItem.testCaseId === 'string' ? rawItem.testCaseId.trim() : '';
    const testCaseId = rawTcId.length > 0 ? rawTcId : null;
    const testCaseHash =
      typeof rawItem.testCaseHash === 'number' && Number.isFinite(rawItem.testCaseHash) ? rawItem.testCaseHash : null;
    const codeRef = typeof rawItem.codeRef === 'string' && rawItem.codeRef.trim() ? rawItem.codeRef.trim() : null;
    const { parameters, paramsLabel } = parseParameters(rawItem.parameters);
    const { pathItemIds, suitePath } = parsePathNames(rawItem.pathNames);
    const retries = parseRetries(rawItem.retries);
    const finalDurationMs = durationBetweenMs(startTime, endTime);
    const priorAttemptsDurationMs = retries.reduce((sum, r) => sum + (r.durationMs ?? 0), 0);
    const cumulativeDurationMs = finalDurationMs !== null ? finalDurationMs + priorAttemptsDurationMs : null;
    const hasRetries = retries.length > 0;
    const retryOverheadMs = hasRetries ? priorAttemptsDurationMs : 0;
    const attemptCount = 1 + retries.length;
    const firstAttemptStatus = hasRetries ? toSearchableItemStatus(retries[0].status) : status;
    const { defect, autoTiSuppressed } = normalizeSearchDefect(status, rawItem.issue, subtypes);

    const launchContext = buildEvidenceLaunchContext(parsedLaunch, parsedLaunch.rawStatus, auth.configuredStreams);
    const baselineStatus = launchContext.qualified ? 'deferred_preview' : 'not_applicable_excluded_launch';
    const rpVersion = this.getRpVersionFast();

    const dto: SearchPreviewEvidenceResponseDto = {
      schemaVersion: '3.0',
      mode: 'search_preview',
      collectedAt: this.now().toISOString(),
      project,
      launchId: opts.launchId,
      physicalKey: `${project}:${opts.launchId}:${resolvedItemId}`,
      item: {
        itemId: resolvedItemId,
        uuid: typeof rawItem.uuid === 'string' ? rawItem.uuid : String(resolvedItemId),
        launchId: opts.launchId,
        name,
        displayName: deriveDisplayName(name),
        type: typeof rawItem.type === 'string' ? rawItem.type.toUpperCase() : 'STEP',
        status,
        testCaseId,
        testCaseHash,
        codeRef,
        parameters,
        paramsLabel,
        pathItemIds,
        suitePath,
        startTime,
        endTime,
        finalDurationMs,
        priorAttemptsDurationMs,
        cumulativeDurationMs,
        retryOverheadMs,
        attemptCount,
        hasRetries,
        firstAttemptStatus,
        retryRecovered: hasRetries && status === 'PASSED',
        retryExhausted: hasRetries && status === 'FAILED',
        retries,
        attributes: parseItemAttributes(rawItem.attributes),
        tags: parseItemBareTags(rawItem.attributes),
        defect,
        autoTiSuppressed,
        // Decision 3g: full launch leaves are NOT scanned in mode=search_preview
        launchCardinality: null,
        isAmbiguousInLaunch: null,
      },
      launchContext,
      ambiguousLaunchRecords: [],
      baselineLaunchId: null,
      baselineStatus,
      baselineRecords: [],
      logsStatus,
      logsLimitApplied,
      logsTotalCount,
      logsTruncated,
      logsOrder: 'desc',
      logs,
      history: [],
      historyMeta: {
        depthRequested: 0,
        filteredToCohort: false,
        hashCollisionFilteredCount: 0,
        exactIdUsed: Boolean(testCaseId),
        cohortRunsChecked: 0,
      },
      nativeItemUrl: testItemUrl(this.rpPublicUiUrl, rpVersion, project, opts.launchId, resolvedItemId, pathItemIds),
      nativeLaunchUrl: launchUrl(this.rpPublicUiUrl, rpVersion, project, opts.launchId),
    };

    return {
      dto,
      logMeta: {
        project,
        mode: 'search_preview',
        launchId: opts.launchId,
        itemId: resolvedItemId,
        logsStatus,
        logsReturned: logs.length,
        logsTruncated,
        baselineStatus,
      },
    };
  }
}
