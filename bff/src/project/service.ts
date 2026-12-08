/**
 * Project Quality Intelligence BFF Orchestration Service.
 *
 * Security, caching & cancellation invariants (§4.1–4.5):
 * - Revalidates viewer membership via `GET /api/users` on EVERY request (never caches raw tokens).
 * - Fails closed on 401/403 and evicts viewer-scoped project cache entries immediately on 403.
 * - Uses bounded viewer+project-scoped in-memory cache (no Redis/DB/Kafka/microservices).
 * - Never caches incomplete/partial launch pagination results as complete snapshots (PD-DI-29).
 * - Supports `?refresh=1` cache bypass so mutable defect classifications refresh immediately (PD-DI-33).
 * - Propagates `AbortSignal` from client disconnects/cancellations straight through to upstream RP fetches.
 */
import type {
  CompareDto,
  DefectSubtypeInfo,
  HistoryMatrixDto,
  HistoryRetrievalStatus,
  HistoryStripCell,
  ItemEvidenceDto,
  ItemLogEntry,
  LaunchAnalysisDto,
  LeafTestItem,
  ProjectLaunchSummary,
  ProjectOverviewDto,
  StabilityDto,
} from '../../../prototype/src/domain/projectTypes';
import type { ProjectSearchCapabilitiesDto } from '../../../prototype/src/domain/searchTypes';
import type { RpLaunch } from '../../../prototype/src/domain/types';
import { authorizeProjectViewer, type AuthorizedProjectContext } from '../auth';
import type { PortfolioConfig } from '../config';
import { normalizeLaunch, normalizeLaunchPage } from '../normalizer';
import { ReportPortalClient, RpUpstreamError, type RpHistoryEntryRaw } from '../rpClient';
import {
  buildExactCohortHistoryFromLeaves,
  buildHistoryMatrix,
  buildProjectOverview,
  buildStabilityAnalytics,
  byLaunchTimeAsc,
  computeAttributeDimensions,
  computeDimensionGroups,
  computeFailedTriage,
  computeRetrySummary,
  enrichAnchorLeaves,
  extractPostFilteredHistory,
  launchEndMs,
} from './analytics';
import {
  fetchLaunchLeaves,
  normalizeIsoTimestamp,
  parseDefectSubtypes,
  type LaunchLeafFetchResult,
} from './leafSelector';
import { evaluateComparisonEligibility, reconcileLaunchPair } from './reconcile';

export interface ProjectQualityServiceOptions {
  config: PortfolioConfig;
  client: ReportPortalClient;
  rpPublicUiUrl: string;
  /** Short TTL for viewer+project-scoped leaf/config cache (default 30s; bypassed on `?refresh=1`). */
  cacheTtlMs?: number;
  maxCacheEntries?: number;
  adminSeeAll?: boolean;
  /** Native `/item/history` page size bound (1..100, default 100 matching ReportPortalClient limit). */
  historyPageSize?: number;
  /** Maximum `/item/history` pages fetched per launch analysis (1..100, default 30 = up to 3,000 failed groups). */
  historyMaxPages?: number;
  /** Bounded upstream concurrency for `/item/history` pagination (1..4, default 2). */
  historyConcurrency?: number;
  /** Optional per-project V3 cross-launch search capability resolver (additive overview metadata). */
  getSearchCapabilities?: (project: string) => ProjectSearchCapabilitiesDto;
  now?: () => Date;
}

interface CacheEntry<T> {
  value: T;
  storedAtMs: number;
}

interface CachedHistorySnapshot {
  historyByTcId: Map<string, HistoryStripCell[]>;
  status: HistoryRetrievalStatus;
}

const MAX_L3_LAUNCHES = 30;
const DEFAULT_OVERVIEW_MAX_PAGES = 4;
const DEFAULT_HISTORY_PAGE_SIZE = 100;
const DEFAULT_HISTORY_MAX_PAGES = 30;
const DEFAULT_HISTORY_CONCURRENCY = 2;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export class ProjectQualityService {
  private readonly config: PortfolioConfig;
  private readonly client: ReportPortalClient;
  private readonly rpPublicUiUrl: string;
  private readonly cacheTtlMs: number;
  private readonly maxCacheEntries: number;
  private readonly adminSeeAll: boolean;
  private readonly historyPageSize: number;
  private readonly historyMaxPages: number;
  private readonly historyConcurrency: number;
  private readonly getSearchCapabilities?: (project: string) => ProjectSearchCapabilitiesDto;
  private readonly now: () => Date;

  private readonly leafCache = new Map<string, CacheEntry<LaunchLeafFetchResult>>();
  private readonly historyCache = new Map<string, CacheEntry<CachedHistorySnapshot>>();
  private readonly subtypeCache = new Map<string, CacheEntry<Record<string, DefectSubtypeInfo>>>();
  private cachedRpVersion: { version: string; fetchedAtMs: number } | null = null;

  constructor(opts: ProjectQualityServiceOptions) {
    this.config = opts.config;
    this.client = opts.client;
    this.rpPublicUiUrl = opts.rpPublicUiUrl.endsWith('/') ? opts.rpPublicUiUrl : `${opts.rpPublicUiUrl}/`;
    this.cacheTtlMs = Math.max(0, opts.cacheTtlMs ?? 30_000);
    this.maxCacheEntries = Math.max(16, opts.maxCacheEntries ?? 120);
    this.adminSeeAll = Boolean(opts.adminSeeAll);
    this.historyPageSize = Math.max(1, Math.min(100, Math.floor(opts.historyPageSize ?? DEFAULT_HISTORY_PAGE_SIZE)));
    this.historyMaxPages = Math.max(1, Math.min(100, Math.floor(opts.historyMaxPages ?? DEFAULT_HISTORY_MAX_PAGES)));
    this.historyConcurrency = Math.max(1, Math.min(4, Math.floor(opts.historyConcurrency ?? DEFAULT_HISTORY_CONCURRENCY)));
    this.getSearchCapabilities = opts.getSearchCapabilities;
    this.now = opts.now ?? (() => new Date());
  }

  private evictProjectCache(authScopeKey: string, project: string): void {
    const prefix = `${authScopeKey}:${project}:`;
    for (const k of this.leafCache.keys()) {
      if (k.startsWith(prefix)) this.leafCache.delete(k);
    }
    for (const k of this.historyCache.keys()) {
      if (k.startsWith(prefix)) this.historyCache.delete(k);
    }
    for (const k of this.subtypeCache.keys()) {
      if (k.startsWith(prefix)) this.subtypeCache.delete(k);
    }
  }

  private evictAllForViewerProject(login: string, project: string): void {
    // Also clear any prior scope keys for this viewer+project when permission changes or 403 occurs.
    for (const k of this.leafCache.keys()) {
      if (k.includes(`:${project}:`)) this.leafCache.delete(k);
    }
    for (const k of this.historyCache.keys()) {
      if (k.includes(`:${project}:`)) this.historyCache.delete(k);
    }
    for (const k of this.subtypeCache.keys()) {
      if (k.includes(`:${project}:`)) this.subtypeCache.delete(k);
    }
    void login;
  }

  private setBounded<T>(map: Map<string, CacheEntry<T>>, key: string, value: T): void {
    if (this.cacheTtlMs <= 0) return;
    if (map.size >= this.maxCacheEntries) {
      const oldestKey = map.keys().next().value;
      if (oldestKey !== undefined) map.delete(oldestKey);
    }
    map.set(key, { value, storedAtMs: this.now().getTime() });
  }

  private getFresh<T>(map: Map<string, CacheEntry<T>>, key: string, refresh: boolean): T | null {
    if (refresh || this.cacheTtlMs <= 0) return null;
    const entry = map.get(key);
    if (!entry) return null;
    if (this.now().getTime() - entry.storedAtMs > this.cacheTtlMs) {
      map.delete(key);
      return null;
    }
    return entry.value;
  }

  private async resolveRpVersion(signal?: AbortSignal): Promise<string> {
    const nowMs = this.now().getTime();
    if (this.cachedRpVersion && nowMs - this.cachedRpVersion.fetchedAtMs < 5 * 60_000) {
      return this.cachedRpVersion.version;
    }
    try {
      const info = await this.client.getInfo(signal);
      const version = info.build?.version?.trim() || '5.15.6';
      this.cachedRpVersion = { version, fetchedAtMs: nowMs };
      return version;
    } catch {
      return this.cachedRpVersion?.version ?? '5.15.6';
    }
  }

  private async authorize(
    token: string,
    project: string,
    signal?: AbortSignal,
  ): Promise<AuthorizedProjectContext> {
    try {
      return await authorizeProjectViewer(this.client, this.config, token, project, {
        adminSeeAll: this.adminSeeAll,
        signal,
      });
    } catch (err) {
      if (err instanceof RpUpstreamError && err.code === 'forbidden') {
        this.evictAllForViewerProject('', project);
      }
      throw err;
    }
  }

  private async getDefectSubtypes(
    auth: AuthorizedProjectContext,
    token: string,
    refresh: boolean,
    signal?: AbortSignal,
  ): Promise<Record<string, DefectSubtypeInfo>> {
    const key = `${auth.authScopeKey}:${auth.project}:subtypes`;
    const cached = this.getFresh(this.subtypeCache, key, refresh);
    if (cached) return cached;

    try {
      const proj = await this.client.getProject(auth.project, token, signal);
      const parsed = parseDefectSubtypes(proj);
      this.setBounded(this.subtypeCache, key, parsed);
      return parsed;
    } catch (err) {
      if (err instanceof RpUpstreamError) {
        if (err.code === 'unauthorized' || err.code === 'aborted') throw err;
        if (err.code === 'forbidden') {
          this.evictProjectCache(auth.authScopeKey, auth.project);
          throw err;
        }
      }
      return parseDefectSubtypes(null);
    }
  }

  private async scanProjectLaunches(
    auth: AuthorizedProjectContext,
    token: string,
    signal?: AbortSignal,
  ): Promise<{
    defaultLaunches: RpLaunch[];
    debugLaunches: RpLaunch[];
    scanIncomplete: boolean;
    totalAvailableLaunches: number | null;
    warnings: string[];
  }> {
    const warnings: string[] = [];
    const byId = new Map<number, RpLaunch>();
    let scanIncomplete = false;
    let totalAvailableLaunches: number | null = null;

    // 1. Running launches (separate query so IN_PROGRESS never displaces completed runs).
    try {
      const runResp = await this.client.listLaunches(
        auth.project,
        token,
        { status: 'IN_PROGRESS', sort: 'startTime,DESC', page: 1, size: 10 },
        signal,
      );
      for (const l of normalizeLaunchPage(runResp.content).launches) {
        if (l.status === 'IN_PROGRESS') byId.set(l.id, l);
      }
    } catch (err) {
      if (err instanceof RpUpstreamError && (err.code === 'unauthorized' || err.code === 'forbidden' || err.code === 'aborted')) {
        if (err.code === 'forbidden') this.evictProjectCache(auth.authScopeKey, auth.project);
        throw err;
      }
      warnings.push('Could not query in-progress launches.');
    }

    // 2. Bounded DEFAULT launches (up to 400 launches across 4 sequential pages).
    for (let page = 1; page <= DEFAULT_OVERVIEW_MAX_PAGES; page += 1) {
      const resp = await this.client.listLaunches(
        auth.project,
        token,
        { sort: 'endTime,DESC', page, size: 100 },
        signal,
      );
      if (totalAvailableLaunches === null && Number.isFinite(resp.page.totalElements)) {
        totalAvailableLaunches = resp.page.totalElements;
      }
      for (const l of normalizeLaunchPage(resp.content).launches) {
        if (l.status !== 'IN_PROGRESS') byId.set(l.id, l);
      }
      if (page >= resp.page.totalPages || resp.content.length === 0) {
        break;
      }
      if (page === DEFAULT_OVERVIEW_MAX_PAGES && resp.page.totalPages > DEFAULT_OVERVIEW_MAX_PAGES) {
        scanIncomplete = true;
        const totalTxt = totalAvailableLaunches !== null ? ` of ${totalAvailableLaunches.toLocaleString('en-US')}` : '';
        warnings.push(
          `Launch list bounded to newest ${byId.size}${totalTxt} launches (${DEFAULT_OVERVIEW_MAX_PAGES} of ${resp.page.totalPages} pages).`,
        );
      }
    }

    // 3. Best-effort DEBUG launches (strictly isolated into diagnostic track).
    const debugLaunches: RpLaunch[] = [];
    try {
      const dbgResp = await this.client.listDebugLaunches(
        auth.project,
        token,
        { sort: 'startTime,DESC', page: 1, size: 30 },
        signal,
      );
      for (const l of normalizeLaunchPage(dbgResp.content).launches) {
        debugLaunches.push(l);
      }
    } catch (err) {
      if (err instanceof RpUpstreamError && (err.code === 'unauthorized' || err.code === 'aborted')) throw err;
      // Optional diagnostic track: some roles/versions may restrict /launch/mode.
    }

    return { defaultLaunches: [...byId.values()], debugLaunches, scanIncomplete, totalAvailableLaunches, warnings };
  }

  private async getLaunchLeavesCached(
    auth: AuthorizedProjectContext,
    launch: ProjectLaunchSummary,
    token: string,
    subtypes: Record<string, DefectSubtypeInfo>,
    opts: { refresh: boolean; signal?: AbortSignal; fetchAttributeKeys?: boolean },
  ): Promise<LaunchLeafFetchResult> {
    const cacheKey = `${auth.authScopeKey}:${auth.project}:leaves:${launch.launchId}`;
    const hit = this.getFresh(this.leafCache, cacheKey, opts.refresh);
    if (hit) return hit;

    try {
      const res = await fetchLaunchLeaves(this.client, auth.project, launch, token, subtypes, {
        signal: opts.signal,
        fetchAttributeKeys: opts.fetchAttributeKeys,
      });
      // Never cache partial/incomplete or unreconciled pagination results as complete (PD-DI-29 / TEST-09).
      if (res.reconciliation.paginationComplete && res.reconciliation.reconciled) {
        this.setBounded(this.leafCache, cacheKey, res);
      }
      return res;
    } catch (err) {
      if (err instanceof RpUpstreamError && err.code === 'forbidden') {
        this.evictProjectCache(auth.authScopeKey, auth.project);
      }
      throw err;
    }
  }

  private async resolveOverviewAndLaunches(
    auth: AuthorizedProjectContext,
    token: string,
    refresh: boolean,
    signal?: AbortSignal,
  ): Promise<{ overview: ProjectOverviewDto; subtypes: Record<string, DefectSubtypeInfo> }> {
    const [rpVersion, subtypes, scan] = await Promise.all([
      this.resolveRpVersion(signal),
      this.getDefectSubtypes(auth, token, refresh, signal),
      this.scanProjectLaunches(auth, token, signal),
    ]);

    const overview = buildProjectOverview({
      project: auth.project,
      now: this.now(),
      rpBaseUrl: this.rpPublicUiUrl,
      rpVersion,
      viewer: auth.viewer,
      configuredStreams: auth.configuredStreams,
      defaultLaunches: scan.defaultLaunches,
      debugLaunches: scan.debugLaunches,
      defectSubtypes: subtypes,
      scanIncomplete: scan.scanIncomplete,
      totalAvailableLaunches: scan.totalAvailableLaunches,
      warnings: scan.warnings,
    });

    return { overview, subtypes };
  }

  private async ensureLaunchSummary(
    auth: AuthorizedProjectContext,
    overview: ProjectOverviewDto,
    launchId: number,
    token: string,
    signal?: AbortSignal,
  ): Promise<ProjectLaunchSummary> {
    const existing =
      overview.launches.find((l) => l.launchId === launchId) ??
      overview.runningLaunches.find((l) => l.launchId === launchId);
    if (existing) return existing;

    // Fallback direct fetch if launch is older than newest 400.
    const raw = await this.client.getLaunch(auth.project, launchId, token, signal);
    const norm = normalizeLaunch(raw);
    if (!norm) {
      throw new RpUpstreamError('http', 404, `Launch #${launchId} not found`);
    }
    const rebuilt = buildProjectOverview({
      project: auth.project,
      now: this.now(),
      rpBaseUrl: this.rpPublicUiUrl,
      rpVersion: overview.rpVersion,
      viewer: auth.viewer,
      configuredStreams: auth.configuredStreams,
      defaultLaunches: norm.mode === 'DEFAULT' ? [norm] : [],
      debugLaunches: norm.mode === 'DEBUG' ? [norm] : [],
      defectSubtypes: overview.defectSubtypes,
      scanIncomplete: false,
      warnings: [],
    });
    const found = rebuilt.launches[0] ?? rebuilt.runningLaunches[0];
    if (!found) throw new RpUpstreamError('http', 404, `Launch #${launchId} not found`);
    return found;
  }

  /** L1: Immediate launch-level overview, governance parity, dual-track timeline, defect subtypes. */
  async getProjectOverview(
    token: string,
    project: string,
    opts: { refresh?: boolean; signal?: AbortSignal } = {},
  ): Promise<ProjectOverviewDto> {
    const auth = await this.authorize(token, project, opts.signal);
    const { overview } = await this.resolveOverviewAndLaunches(auth, token, Boolean(opts.refresh), opts.signal);
    if (this.getSearchCapabilities) {
      const caps = this.getSearchCapabilities(auth.project);
      overview.features = caps;
      overview.capabilities = caps;
    }
    return overview;
  }

  /** L2: Selected launch leaf items, component summary, failures triage, retries, pair lifecycle + failed-item history. */
  async getLaunchAnalysis(
    token: string,
    project: string,
    launchId: number,
    opts: { baselineId?: number | null; scopeId?: string | null; refresh?: boolean; signal?: AbortSignal } = {},
  ): Promise<LaunchAnalysisDto> {
    const auth = await this.authorize(token, project, opts.signal);
    const refresh = Boolean(opts.refresh);
    const { overview, subtypes } = await this.resolveOverviewAndLaunches(auth, token, refresh, opts.signal);

    const launch = await this.ensureLaunchSummary(auth, overview, launchId, token, opts.signal);
    const effectiveScopeId = opts.scopeId || launch.scopeId;
    const scopeOpt = overview.scopes.find((s) => s.id === effectiveScopeId) ?? overview.scopes.find((s) => s.id === launch.scopeId);
    const scopeTolerance = scopeOpt?.scopeTolerance ?? 0.1;

    // Determine eligible comparable cohort launches in the same scope up to anchor timestamp.
    const matchesEffectiveScope = (l: ProjectLaunchSummary) =>
      effectiveScopeId.startsWith('name:') ? l.name === effectiveScopeId.slice(5) : l.scopeId === effectiveScopeId;
    const sameScopeQualified = overview.launches
      .filter((l) => matchesEffectiveScope(l) && l.qualified && launchEndMs(l) <= launchEndMs(launch))
      .sort(byLaunchTimeAsc);

    let baseline: ProjectLaunchSummary | null = null;
    if (opts.baselineId && opts.baselineId !== launchId) {
      const candidateBase = await this.ensureLaunchSummary(auth, overview, opts.baselineId, token, opts.signal);
      // Enforce chronological direction: an explicit baseline in Launch Analysis must not be newer than the anchor (UX-03).
      if (launchEndMs(candidateBase) <= launchEndMs(launch)) {
        baseline = candidateBase;
      }
    } else if (opts.baselineId !== null) {
      // Auto-select immediately preceding comparable qualified launch in same scope.
      // For heterogeneous `obs:all`, only match an identical launch name automatically (ST-01).
      const prevCandidates = sameScopeQualified.filter(
        (l) =>
          l.launchId !== launch.launchId &&
          l.counts.total > 0 &&
          (effectiveScopeId !== 'obs:all' || l.name === launch.name),
      );
      baseline = prevCandidates.length > 0 ? prevCandidates[prevCandidates.length - 1] : null;
    }

    const eligibility = evaluateComparisonEligibility(baseline, launch, scopeTolerance);

    // Fetch anchor leaves sequentially (and baseline leaves sequentially if baseline exists — keeping upstream concurrency = 1!).
    const anchorFetch = await this.getLaunchLeavesCached(auth, launch, token, subtypes, {
      refresh,
      signal: opts.signal,
      fetchAttributeKeys: true,
    });
    const baselineFetch = baseline
      ? await this.getLaunchLeavesCached(auth, baseline, token, subtypes, {
          refresh,
          signal: opts.signal,
          fetchAttributeKeys: false,
        })
      : null;

    const reconcile =
      baseline && baselineFetch ? reconcileLaunchPair(baseline, launch, baselineFetch.leaves, anchorFetch.leaves) : null;

    // Fetch complete paginated post-filtered native history for failed leaf items with bounded concurrency.
    // ReportPortal 5.15.6 `/item/history` paginates over anchor `testCaseHash` groups (`page.size <= 100`
    // avoids >8s single-page timeout spikes on large suites). Only complete snapshots are cached per viewer+project.
    const failedLeaves = anchorFetch.leaves.filter((l) => l.status === 'FAILED' && l.testCaseId && !l.isAmbiguousInLaunch);
    const hasEarlierCohortRuns = baseline
      ? sameScopeQualified.some(
          (l) => l.launchId !== launch.launchId && l.launchId !== baseline.launchId && launchEndMs(l) <= launchEndMs(baseline),
        )
      : false;
    const cohortDepth = Math.min(30, Math.max(24, sameScopeQualified.length * 3));

    const { historyByTcId, incompleteHistoryTcIds, historyRetrieval, historyWarning } =
      failedLeaves.length > 0 && sameScopeQualified.length >= 2
        ? await this.fetchFailedCohortHistory({
            auth,
            launch,
            anchorLeaves: anchorFetch.leaves,
            failedLeaves,
            sameScopeQualified,
            cohortDepth,
            hasEarlierCohortRuns,
            token,
            refresh,
            signal: opts.signal,
          })
        : {
            historyByTcId: new Map<string, HistoryStripCell[]>(),
            incompleteHistoryTcIds: new Set<string>(),
            historyRetrieval: {
              complete: true,
              pagesFetched: 0,
              totalPages: 0,
              failedItemsCovered: 0,
              failedItemsRequested: new Set(failedLeaves.map((f) => f.testCaseId!)).size,
              cappedByMaxPages: false,
              failedPages: [],
            } as HistoryRetrievalStatus,
            historyWarning: null as string | null,
          };

    const enrichedItems = enrichAnchorLeaves({
      anchorLaunch: launch,
      baselineLaunch: baseline,
      anchorLeaves: anchorFetch.leaves,
      reconcile,
      historyByTcId,
      incompleteHistoryTcIds,
      hasEarlierCohortRuns,
    });

    const { dimensions, defaultGroupBy } = computeAttributeDimensions(anchorFetch.leaves, anchorFetch.discoveredAttrKeys);
    const groupsByDimension: Record<string, ReturnType<typeof computeDimensionGroups>> = {};
    for (const dim of dimensions) {
      groupsByDimension[dim.key] = computeDimensionGroups({
        dimension: dim.key,
        anchorItems: enrichedItems,
        baselineLeaves: baselineFetch?.leaves ?? null,
        allowOfficialDelta: eligibility.allowOfficialDelta && anchorFetch.reconciliation.paginationComplete,
      });
    }

    const retrySummary = computeRetrySummary(anchorFetch.leaves);
    const failedTriage = computeFailedTriage(anchorFetch.leaves);
    const warnings = [...anchorFetch.reconciliation.warnings];
    if (baselineFetch && !baselineFetch.reconciliation.paginationComplete) {
      warnings.push(`Baseline #${baseline?.launchId} pagination was incomplete; comparison accuracy may be affected.`);
    }
    if (historyWarning) {
      warnings.push(historyWarning);
    }

    return {
      collectedAt: this.now().toISOString(),
      project: auth.project,
      launch,
      baseline,
      eligibility,
      reconciliation: anchorFetch.reconciliation,
      baselineReconciliation: baselineFetch?.reconciliation ?? null,
      retrySummary,
      failedTriage,
      dimensions,
      defaultGroupBy,
      groupsByDimension,
      items: enrichedItems,
      hasExternalIssues: enrichedItems.some((i) => (i.defect?.externalIssues.length ?? 0) > 0),
      hasRetries: retrySummary.retriedCases > 0,
      historyCohortSize: sameScopeQualified.length,
      historyRetrieval,
      warnings,
    };
  }

  /**
   * Paginates native ReportPortal `/item/history` for all failed leaves in the anchor launch
   * (`page.size <= 100`, bounded concurrency `historyConcurrency`, capped at `historyMaxPages`).
   * Merges observations across pages via an O(F·D) inverted index and deduplicates in `extractPostFilteredHistory`.
   * Never caches partial or failed retrievals; flags any uncovered `testCaseId`s explicitly.
   */
  private async fetchFailedCohortHistory(params: {
    auth: AuthorizedProjectContext;
    launch: ProjectLaunchSummary;
    anchorLeaves: LeafTestItem[];
    failedLeaves: LeafTestItem[];
    sameScopeQualified: ProjectLaunchSummary[];
    cohortDepth: number;
    hasEarlierCohortRuns: boolean;
    token: string;
    refresh: boolean;
    signal?: AbortSignal;
  }): Promise<{
    historyByTcId: Map<string, HistoryStripCell[]>;
    incompleteHistoryTcIds: Set<string>;
    historyRetrieval: HistoryRetrievalStatus;
    historyWarning: string | null;
  }> {
    const {
      auth,
      launch,
      anchorLeaves,
      failedLeaves,
      sameScopeQualified,
      cohortDepth,
      hasEarlierCohortRuns,
      token,
      refresh,
      signal,
    } = params;

    const uniqueFailedTcIds = new Set(failedLeaves.map((f) => f.testCaseId!));
    const cohortIdsKey = sameScopeQualified.map((l) => l.launchId).join(',');
    const cacheKey = `${auth.authScopeKey}:${auth.project}:hist:${launch.launchId}:d${cohortDepth}:f${uniqueFailedTcIds.size}:c${cohortIdsKey}`;
    const cached = this.getFresh(this.historyCache, cacheKey, refresh);
    if (cached && cached.status.complete) {
      return {
        historyByTcId: cached.historyByTcId,
        incompleteHistoryTcIds: new Set<string>(),
        historyRetrieval: cached.status,
        historyWarning: null,
      };
    }

    const pageSize = Math.min(this.historyPageSize, Math.max(50, failedLeaves.length + 10));
    const isFatalUpstream = (err: unknown): boolean =>
      err instanceof RpUpstreamError && (err.code === 'unauthorized' || err.code === 'forbidden' || err.code === 'aborted');

    let firstResp;
    try {
      firstResp = await this.client.getItemHistory(
        auth.project,
        token,
        {
          launchId: launch.launchId,
          hasStats: true,
          hasChildren: false,
          status: 'FAILED',
          historyDepth: cohortDepth,
          type: 'table',
          page: 1,
          size: pageSize,
        },
        signal,
      );
    } catch (err) {
      if (isFatalUpstream(err) || signal?.aborted) {
        if (err instanceof RpUpstreamError && err.code === 'forbidden') {
          this.evictProjectCache(auth.authScopeKey, auth.project);
        }
        throw err;
      }
      const status: HistoryRetrievalStatus = {
        complete: false,
        pagesFetched: 0,
        totalPages: 1,
        failedItemsCovered: 0,
        failedItemsRequested: uniqueFailedTcIds.size,
        cappedByMaxPages: false,
        failedPages: [1],
      };
      return {
        historyByTcId: new Map<string, HistoryStripCell[]>(),
        incompleteHistoryTcIds: new Set(uniqueFailedTcIds),
        historyRetrieval: status,
        historyWarning: hasEarlierCohortRuns
          ? `Cohort history retrieval failed on page 1 (0/${uniqueFailedTcIds.size} failed cases covered). Baseline-to-candidate transitions are preserved, but earlier reintroduced failures cannot be confirmed.`
          : `Cohort history retrieval failed on page 1 (0/${uniqueFailedTcIds.size} failed cases covered).`,
      };
    }

    const expectedTotalElements = firstResp.page?.totalElements ?? firstResp.content.length;
    const totalPages = Math.max(1, firstResp.page?.totalPages ?? 1);
    const cappedByMaxPages = totalPages > this.historyMaxPages;
    const targetLastPage = Math.min(totalPages, this.historyMaxPages);
    let pagesFetched = 1;
    let truncatedEmptyPage = firstResp.content.length === 0 && (totalPages > 1 || expectedTotalElements > 0);
    const failedPages: number[] = [];
    const pageContents: Array<RpHistoryEntryRaw[] | null> = new Array(targetLastPage).fill(null);
    pageContents[0] = firstResp.content;

    if (targetLastPage >= 2 && !truncatedEmptyPage) {
      const batchAbort = new AbortController();
      const onExternalAbort = () => batchAbort.abort();
      if (signal) {
        if (signal.aborted) batchAbort.abort();
        else signal.addEventListener('abort', onExternalAbort, { once: true });
      }

      let nextPage = 2;
      let fatalErr: unknown = null;
      const workerCount = Math.min(this.historyConcurrency, targetLastPage - 1);

      const worker = async (): Promise<void> => {
        while (!fatalErr && !batchAbort.signal.aborted) {
          const pageNum = nextPage;
          nextPage += 1;
          if (pageNum > targetLastPage) break;
          try {
            const resp = await this.client.getItemHistory(
              auth.project,
              token,
              {
                launchId: launch.launchId,
                hasStats: true,
                hasChildren: false,
                status: 'FAILED',
                historyDepth: cohortDepth,
                type: 'table',
                page: pageNum,
                size: pageSize,
              },
              batchAbort.signal,
            );
            pagesFetched += 1;
            pageContents[pageNum - 1] = resp.content;
            if (resp.content.length === 0 && pageNum < totalPages) {
              truncatedEmptyPage = true;
            }
          } catch (err) {
            if (isFatalUpstream(err) || signal?.aborted) {
              fatalErr = err;
              batchAbort.abort();
              return;
            }
            failedPages.push(pageNum);
          }
        }
      };

      try {
        await Promise.all(Array.from({ length: workerCount }, () => worker()));
      } finally {
        if (signal) signal.removeEventListener('abort', onExternalAbort);
      }

      if (fatalErr) {
        if (fatalErr instanceof RpUpstreamError && fatalErr.code === 'forbidden') {
          this.evictProjectCache(auth.authScopeKey, auth.project);
        }
        throw fatalErr;
      }
    }

    failedPages.sort((a, b) => a - b);

    // Single linear O(F·D) pass indexing history groups by exact native testCaseId (merging overlapping pages).
    const groupsByTcId = new Map<string, RpHistoryEntryRaw[]>();
    for (const content of pageContents) {
      if (!content) continue;
      for (const group of content) {
        const resources = Array.isArray(group.resources) ? group.resources : [];
        const touchedInGroup = new Set<string>();
        for (const r of resources) {
          if (!isRecord(r) || typeof r.testCaseId !== 'string') continue;
          const tcId = r.testCaseId.trim();
          if (!tcId || !uniqueFailedTcIds.has(tcId) || touchedInGroup.has(tcId)) continue;
          touchedInGroup.add(tcId);
          const list = groupsByTcId.get(tcId);
          if (list) list.push(group);
          else groupsByTcId.set(tcId, [group]);
        }
      }
    }

    // Pre-index anchor launch leaf records by exact testCaseId in O(N).
    const anchorRecsByTcId = new Map<string, LeafTestItem[]>();
    for (const leaf of anchorLeaves) {
      if (!leaf.testCaseId || !uniqueFailedTcIds.has(leaf.testCaseId)) continue;
      const list = anchorRecsByTcId.get(leaf.testCaseId);
      if (list) list.push(leaf);
      else anchorRecsByTcId.set(leaf.testCaseId, [leaf]);
    }

    const historyByTcId = new Map<string, HistoryStripCell[]>();
    const incompleteHistoryTcIds = new Set<string>();
    const anchorMs = launchEndMs(launch);

    for (const tcId of uniqueFailedTcIds) {
      const matchingGroups = groupsByTcId.get(tcId);
      if (matchingGroups && matchingGroups.length > 0) {
        const { strip } = extractPostFilteredHistory({
          rawEntries: matchingGroups,
          exactTestCaseId: tcId,
          cohortLaunchesAsc: sameScopeQualified,
          anchorEndMs: anchorMs,
          anchorLaunchOverride: { launchId: launch.launchId, records: anchorRecsByTcId.get(tcId) ?? [] },
        });
        historyByTcId.set(tcId, strip);
      } else {
        incompleteHistoryTcIds.add(tcId);
      }
    }

    const pagesIncomplete =
      cappedByMaxPages || failedPages.length > 0 || truncatedEmptyPage || pagesFetched < totalPages;
    const complete = !pagesIncomplete && incompleteHistoryTcIds.size === 0;

    const status: HistoryRetrievalStatus = {
      complete,
      pagesFetched,
      totalPages,
      failedItemsCovered: historyByTcId.size,
      failedItemsRequested: uniqueFailedTcIds.size,
      cappedByMaxPages,
      failedPages,
    };

    if (complete) {
      this.setBounded(this.historyCache, cacheKey, { historyByTcId, status });
    }

    let historyWarning: string | null = null;
    if (pagesIncomplete || (hasEarlierCohortRuns && incompleteHistoryTcIds.size > 0)) {
      const reasons: string[] = [];
      if (cappedByMaxPages) reasons.push(`capped at ${this.historyMaxPages} of ${totalPages} pages`);
      if (failedPages.length > 0) reasons.push(`failed page(s): ${failedPages.join(', ')}`);
      if (truncatedEmptyPage) reasons.push('upstream returned empty page before totalPages');
      if (reasons.length === 0 && incompleteHistoryTcIds.size > 0) {
        reasons.push(`${incompleteHistoryTcIds.size} failed case(s) omitted from upstream history response`);
      }
      historyWarning =
        `Cohort history retrieval was incomplete (${pagesFetched}/${totalPages} pages; ` +
        `${historyByTcId.size}/${uniqueFailedTcIds.size} failed cases covered — ${reasons.join('; ')}). ` +
        `Baseline-to-candidate transitions are preserved, but earlier lifecycle classifications (such as Reintroduced) ` +
        `cannot be confirmed for uncovered cases.`;
    }

    return { historyByTcId, incompleteHistoryTcIds, historyRetrieval: status, historyWarning };
  }

  /** L2: Exact pair comparison (Aggregate Eligibility + 3x3 Transition Matrix + Outside-Matched-Matrix Exceptions). */
  async compareLaunches(
    token: string,
    project: string,
    baseLaunchId: number,
    candLaunchId: number,
    opts: { refresh?: boolean; signal?: AbortSignal } = {},
  ): Promise<CompareDto> {
    const auth = await this.authorize(token, project, opts.signal);
    const refresh = Boolean(opts.refresh);
    const { overview, subtypes } = await this.resolveOverviewAndLaunches(auth, token, refresh, opts.signal);

    const baseline = await this.ensureLaunchSummary(auth, overview, baseLaunchId, token, opts.signal);
    const candidate = await this.ensureLaunchSummary(auth, overview, candLaunchId, token, opts.signal);
    const scopeOpt = overview.scopes.find((s) => s.id === candidate.scopeId);
    const eligibility = evaluateComparisonEligibility(baseline, candidate, scopeOpt?.scopeTolerance ?? 0.1);

    // Fetch sequentially (c=1) to keep PostgreSQL throughput optimal.
    const baseFetch = await this.getLaunchLeavesCached(auth, baseline, token, subtypes, { refresh, signal: opts.signal });
    const candFetch = await this.getLaunchLeavesCached(auth, candidate, token, subtypes, { refresh, signal: opts.signal });

    const recon = reconcileLaunchPair(baseline, candidate, baseFetch.leaves, candFetch.leaves);
    const { dimensions } = computeAttributeDimensions([...candFetch.leaves, ...baseFetch.leaves]);

    const warnings = [...baseFetch.reconciliation.warnings, ...candFetch.reconciliation.warnings];
    // Withhold official delta if pagination was incomplete on either launch (PD-DI-29).
    const finalEligibility =
      !baseFetch.reconciliation.paginationComplete || !candFetch.reconciliation.paginationComplete
        ? {
            ...eligibility,
            status: 'ineligible' as const,
            allowOfficialDelta: false,
            officialDeltaPp: null,
            title: 'Pagination incomplete — official delta withheld',
            reason: 'One or both launches had incomplete leaf pagination; partial results cannot produce an official aggregate delta.',
          }
        : eligibility;

    return {
      collectedAt: this.now().toISOString(),
      project: auth.project,
      baseline,
      candidate,
      baselineCheck: baseFetch.reconciliation,
      candidateCheck: candFetch.reconciliation,
      eligibility: finalEligibility,
      confidence: recon.confidence,
      matrix: recon.matrix,
      dimensions,
      rows: recon.rows,
      warnings,
    };
  }

  /** L2 On-Demand Evidence Inspector: item details, ambiguous siblings, baseline match, logs, and post-filtered history. */
  async getItemEvidence(
    token: string,
    project: string,
    itemId: number,
    opts: { launchId: number; baselineId?: number | null; refresh?: boolean; signal?: AbortSignal },
  ): Promise<ItemEvidenceDto> {
    const auth = await this.authorize(token, project, opts.signal);
    const refresh = Boolean(opts.refresh);
    const { overview, subtypes } = await this.resolveOverviewAndLaunches(auth, token, refresh, opts.signal);

    const launch = await this.ensureLaunchSummary(auth, overview, opts.launchId, token, opts.signal);
    const launchFetch = await this.getLaunchLeavesCached(auth, launch, token, subtypes, { refresh, signal: opts.signal });
    const item = launchFetch.leaves.find((l) => l.itemId === itemId);
    if (!item) {
      throw new RpUpstreamError('http', 404, `Test item #${itemId} not found in launch #${opts.launchId}`);
    }

    const ambiguousLaunchRecords = item.testCaseId
      ? launchFetch.leaves.filter((l) => l.testCaseId === item.testCaseId)
      : [item];

    const sameScopeQualified = overview.launches
      .filter(
        (l) =>
          l.scopeId === launch.scopeId &&
          (launch.scopeId !== 'obs:all' || l.name === launch.name) &&
          l.qualified &&
          launchEndMs(l) <= launchEndMs(launch),
      )
      .sort(byLaunchTimeAsc);

    let baselineLaunch: ProjectLaunchSummary | null = null;
    if (opts.baselineId && opts.baselineId !== opts.launchId) {
      baselineLaunch = await this.ensureLaunchSummary(auth, overview, opts.baselineId, token, opts.signal);
    } else if (opts.baselineId !== null) {
      const prevs = sameScopeQualified.filter((l) => l.launchId !== launch.launchId && l.counts.total > 0);
      baselineLaunch = prevs.length > 0 ? prevs[prevs.length - 1] : null;
    }

    let baselineRecords = [] as typeof launchFetch.leaves;
    if (baselineLaunch && item.testCaseId) {
      const baseFetch = await this.getLaunchLeavesCached(auth, baselineLaunch, token, subtypes, {
        refresh,
        signal: opts.signal,
      });
      baselineRecords = baseFetch.leaves.filter((l) => l.testCaseId === item.testCaseId);
    }

    // Fetch on-demand log excerpts (never preloaded for table rows).
    let logs: ItemLogEntry[] = [];
    try {
      const logResp = await this.client.listItemLogs(auth.project, item.itemId, token, { size: 20 }, opts.signal);
      logs = logResp.content
        .filter(isRecord)
        .map((row) => ({
          id: typeof row.id === 'number' ? row.id : 0,
          time: normalizeIsoTimestamp(row.time) ?? '',
          level: typeof row.level === 'string' ? row.level.toUpperCase() : 'INFO',
          message: typeof row.message === 'string' ? row.message : '',
        }))
        .filter((l) => l.message.length > 0);
    } catch (err) {
      if (err instanceof RpUpstreamError && (err.code === 'unauthorized' || err.code === 'aborted')) throw err;
      logs = [];
    }

    // Fetch bounded post-filtered native history (`historyDepth <= 30`, exact `testCaseId` filter, eligible cohort only).
    // Uses `min(30, max(24, runs * 3))` + exact anchor launch override, and upgrades to exact cached-leaf cohort
    // reconstruction whenever duplicate IDs, hash collisions, or row-cap saturation risk falsifying history (TEST-01).
    const depthRequested = Math.min(30, Math.max(24, sameScopeQualified.length * 3));
    let history: ItemEvidenceDto['history'] = [];
    let hashCollisionFilteredCount = 0;

    if (item.testCaseId && sameScopeQualified.length > 0) {
      let needsExactLeafVerify = ambiguousLaunchRecords.length > 1;
      try {
        const histResp = await this.client.getItemHistory(
          auth.project,
          token,
          { itemId: item.itemId, historyDepth: depthRequested, type: 'table' },
          opts.signal,
        );
        const extracted = extractPostFilteredHistory({
          rawEntries: histResp.content,
          exactTestCaseId: item.testCaseId,
          cohortLaunchesAsc: sameScopeQualified,
          anchorEndMs: launchEndMs(launch),
          anchorLaunchOverride: { launchId: launch.launchId, records: ambiguousLaunchRecords },
        });
        history = extracted.entries;
        hashCollisionFilteredCount = extracted.hashCollisionFilteredCount;
        if (
          extracted.hashCollisionFilteredCount > 0 ||
          extracted.rawResourcesSeen >= depthRequested - 1 ||
          extracted.entries.some((e) => e.ambiguousInRun)
        ) {
          needsExactLeafVerify = true;
        }
      } catch (err) {
        if (err instanceof RpUpstreamError && (err.code === 'unauthorized' || err.code === 'aborted')) throw err;
      }

      if (needsExactLeafVerify && sameScopeQualified.length <= 20) {
        try {
          const cohortRunsAsc: Array<{ launch: ProjectLaunchSummary; leaves: typeof launchFetch.leaves }> = [];
          for (const run of sameScopeQualified) {
            if (run.launchId === launch.launchId) {
              cohortRunsAsc.push({ launch: run, leaves: launchFetch.leaves });
            } else {
              const fetched = await this.getLaunchLeavesCached(auth, run, token, subtypes, {
                refresh,
                signal: opts.signal,
              });
              cohortRunsAsc.push({ launch: run, leaves: fetched.leaves });
            }
          }
          const exact = buildExactCohortHistoryFromLeaves({
            exactTestCaseId: item.testCaseId,
            cohortRunsAsc,
          });
          history = exact.entries;
        } catch (err) {
          if (err instanceof RpUpstreamError && (err.code === 'unauthorized' || err.code === 'aborted')) throw err;
          // Retain post-filtered history with anchorLaunchOverride if any cohort launch fetch fails.
        }
      }
    }

    return {
      collectedAt: this.now().toISOString(),
      project: auth.project,
      launchId: launch.launchId,
      item,
      ambiguousLaunchRecords,
      baselineLaunchId: baselineLaunch?.launchId ?? null,
      baselineRecords,
      logs,
      history,
      historyMeta: {
        depthRequested,
        filteredToCohort: true,
        hashCollisionFilteredCount,
        exactIdUsed: Boolean(item.testCaseId),
        cohortRunsChecked: sameScopeQualified.length,
      },
    };
  }

  /** L3: Bounded on-demand Historical Component Health Matrix (sequential fetch, cancellable, partial-safe). */
  async getHistoryMatrix(
    token: string,
    project: string,
    opts: { launchIds: number[]; groupBy: string; refresh?: boolean; signal?: AbortSignal },
  ): Promise<HistoryMatrixDto> {
    const auth = await this.authorize(token, project, opts.signal);
    const refresh = Boolean(opts.refresh);
    const { overview, subtypes } = await this.resolveOverviewAndLaunches(auth, token, refresh, opts.signal);

    const boundedIds = [...new Set(opts.launchIds.filter((n) => Number.isFinite(n) && n > 0))].slice(0, MAX_L3_LAUNCHES);
    const runs: Array<{ launch: ProjectLaunchSummary; leaves: LaunchLeafFetchResult['leaves']; paginationComplete: boolean }> = [];
    const warnings: string[] = [];
    let partialCohort = false;

    for (const lid of boundedIds) {
      if (opts.signal?.aborted) {
        throw new RpUpstreamError('aborted', 499, 'History matrix request canceled');
      }
      try {
        const launch = await this.ensureLaunchSummary(auth, overview, lid, token, opts.signal);
        const fetched = await this.getLaunchLeavesCached(auth, launch, token, subtypes, { refresh, signal: opts.signal });
        runs.push({ launch, leaves: fetched.leaves, paginationComplete: fetched.reconciliation.paginationComplete });
        if (!fetched.reconciliation.paginationComplete) {
          warnings.push(`Launch #${lid} pagination incomplete.`);
        }
      } catch (err) {
        if (err instanceof RpUpstreamError && (err.code === 'unauthorized' || err.code === 'forbidden' || err.code === 'aborted')) {
          throw err;
        }
        partialCohort = true;
        warnings.push(`Skipped launch #${lid} due to upstream retrieval error.`);
      }
    }

    return buildHistoryMatrix({
      project: auth.project,
      now: this.now(),
      groupBy: opts.groupBy,
      requestedLaunchIds: boundedIds,
      runs,
      partialCohort,
      warnings,
    });
  }

  /** L3: Bounded on-demand Stability & Timing Analytics (sequential fetch, cancellable, partial-safe). */
  async getStability(
    token: string,
    project: string,
    opts: { launchIds: number[]; anchorLaunchId?: number; refresh?: boolean; signal?: AbortSignal },
  ): Promise<StabilityDto> {
    const auth = await this.authorize(token, project, opts.signal);
    const refresh = Boolean(opts.refresh);
    const { overview, subtypes } = await this.resolveOverviewAndLaunches(auth, token, refresh, opts.signal);

    const boundedIds = [...new Set(opts.launchIds.filter((n) => Number.isFinite(n) && n > 0))].slice(0, MAX_L3_LAUNCHES);
    const runs: Array<{ launch: ProjectLaunchSummary; leaves: LaunchLeafFetchResult['leaves']; paginationComplete: boolean }> = [];
    const warnings: string[] = [];
    let partialCohort = false;

    for (const lid of boundedIds) {
      if (opts.signal?.aborted) {
        throw new RpUpstreamError('aborted', 499, 'Stability analysis request canceled');
      }
      try {
        const launch = await this.ensureLaunchSummary(auth, overview, lid, token, opts.signal);
        const fetched = await this.getLaunchLeavesCached(auth, launch, token, subtypes, { refresh, signal: opts.signal });
        runs.push({ launch, leaves: fetched.leaves, paginationComplete: fetched.reconciliation.paginationComplete });
        if (!fetched.reconciliation.paginationComplete) {
          warnings.push(`Launch #${lid} had incomplete pagination and was excluded from formal variability/timing baselines.`);
        }
      } catch (err) {
        if (err instanceof RpUpstreamError && (err.code === 'unauthorized' || err.code === 'forbidden' || err.code === 'aborted')) {
          throw err;
        }
        partialCohort = true;
        warnings.push(`Skipped launch #${lid} due to upstream retrieval error.`);
      }
    }

    const effectiveAnchor = opts.anchorLaunchId ?? boundedIds[boundedIds.length - 1] ?? 0;

    return buildStabilityAnalytics({
      project: auth.project,
      now: this.now(),
      anchorLaunchId: effectiveAnchor,
      requestedLaunchIds: boundedIds,
      runs,
      partialCohort,
      warnings,
    });
  }
}
