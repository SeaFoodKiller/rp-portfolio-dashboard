/**
 * Project Quality Intelligence V1 — Top-Level Application Controller.
 *
 * Enforces:
 * - Same-origin RP parent-iframe active-project tracking (`window.parent` `hashchange`, EV-21 / CTX-01..04)
 * - Immediate state wipe + in-flight request abort on project switch, 401, or 403 (PD-DI-31, PD-DI-32)
 * - Strictly layered L1 -> L2 -> L3 on-demand loading with honest progress & cancellation (§4.1–4.4)
 * - Explicit filter ownership & safe URL/localStorage context restoration (DI-06, FR-07)
 */
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  CompareDiffRow,
  CompareDto,
  EnrichedLeafItem,
  HistoryMatrixDto,
  ItemEvidenceDto,
  LaunchAnalysisDto,
  ProjectLaunchSummary,
  ProjectOverviewDto,
  ReportingGapInfo,
  StabilityDto,
} from '../domain/projectTypes';
import { PortfolioApiError, PortfolioAuthError, shouldClearSnapshotOnError } from '../data/api';
import { resolvePortfolioApiBase } from '../data/apiBase';
import {
  detectRpParentProject,
  getReturnProjectHint,
  isEmbeddedInRp,
  prepareRpLoginReturn,
  rememberLastProject,
  sanitizeProjectSlug,
  subscribeRpParentProject,
  syncRpParentProjectHash,
} from '../data/rpEntry';
import { navigate, projectHref, type ProjectMode } from '../state/route';
import {
  armPortfolioReturnRestore,
  bindCurrentRoutePortfolioReturn,
  clearPortfolioReturnState,
  getActivePortfolioReturn,
  shouldCaptureNavigationClick,
} from '../state/portfolioReturn';
import { useI18n } from '../i18n/provider';
import { t } from '../i18n/t';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { HttpProjectQualityApi, type L3Progress, type ProjectQualityApi } from './api';
import {
  EMPTY_COMPARE_LOCAL,
  EMPTY_FAILURES_LOCAL,
  loadViewPreferences,
  matchesScope,
  parseDefectParam,
  parseSharedFromParams,
  resolveDefectFiltersForOverview,
  saveViewPreferences,
  serializeContextParams,
  sliceCohortByWindow,
  validateRequestedAnchor,
  type CompareLocalState,
  type FailuresLocalFilters,
  type PageSizeOption,
  type SharedFilters,
  type UnavailableAnchorInfo,
  type ViewPreferences,
  type WindowOption,
} from './state';
import { ProjectChrome } from './components/ProjectChrome';
import { OverviewWorkspace } from './components/OverviewWorkspace';
import { FailuresWorkspace } from './components/FailuresWorkspace';
import { CompareWorkspace } from './components/CompareWorkspace';
import { StabilityWorkspace } from './components/StabilityWorkspace';
import { EvidenceInspector, type CaseNavEntry, type InspectorTarget } from './components/EvidenceInspector';
import {
  emptyPaneState,
  makeEvidenceCacheKey,
  type CaseRef,
  type CompareOriginContext,
  type FailuresViewMode,
  type PaneLoadState,
} from './caseWorkspaceState';
import type { SearchApiError } from './searchApi';

const ExecutionSearchModal = lazy(() => import('./components/ExecutionSearchModal'));

export interface ProjectAppProps {
  routeProject: string | null;
  routeMode: ProjectMode;
  routeParams: URLSearchParams;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  api?: ProjectQualityApi;
}

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError';
}

function resolveInitialProject(routeProject: string | null): string | null {
  const fromRoute = sanitizeProjectSlug(routeProject);
  if (fromRoute) return fromRoute;
  const fromParent = detectRpParentProject();
  if (fromParent) return fromParent;
  const fromHint = getReturnProjectHint();
  if (fromHint) return fromHint;
  return null;
}

const VALID_WINDOWS = new Set<WindowOption>(['7d', '14d', '30d', '5r', '10r', '20r', '30r', 'all']);

export function ProjectApp({
  routeProject,
  routeMode,
  routeParams,
  theme,
  onToggleTheme,
  api: injectedApi,
}: ProjectAppProps) {
  const api = useMemo(() => injectedApi ?? new HttpProjectQualityApi(), [injectedApi]);
  const { locale } = useI18n();
  const pjRootRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchTriggerElRef = useRef<HTMLElement | null>(null);
  const [searchModalOpen, setSearchModalOpen] = useState(false);
  const [searchSeedQuery, setSearchSeedQuery] = useState('');
  const [searchModalKey, setSearchModalKey] = useState(0);

  const [activeProject, setActiveProject] = useState<string | null>(() => resolveInitialProject(routeProject));
  const [mode, setMode] = useState<ProjectMode>(routeMode);
  const routeScopeParam = routeParams.get('scope') ?? '';
  const routeDiagParam = routeParams.get('diag') ?? '';
  const routeAnchorParam = routeParams.get('anchor') ?? '';
  const routeDefectParam = routeParams.get('defect') ?? '';
  const routeBaseParam = routeParams.get('base') ?? '';
  const routeCandParam = routeParams.get('cand') ?? '';
  const lastAppliedRouteRef = useRef<{
    project: string | null;
    mode: ProjectMode;
    scope: string;
    diag: string;
    anchor: string;
    defect: string;
    base: string;
    cand: string;
  }>({
    project: sanitizeProjectSlug(routeProject),
    mode: routeMode,
    scope: routeScopeParam,
    diag: routeDiagParam,
    anchor: routeAnchorParam,
    defect: routeDefectParam,
    base: routeBaseParam,
    cand: routeCandParam,
  });
  const requestedScopeRef = useRef<string>(routeScopeParam);
  const requestedDiagRef = useRef<number | null>(
    Number.isFinite(Number(routeDiagParam)) && Number(routeDiagParam) > 0 ? Number(routeDiagParam) : null,
  );
  const requestedAnchorRef = useRef<number | null>(
    Number.isFinite(Number(routeAnchorParam)) && Number(routeAnchorParam) > 0 ? Number(routeAnchorParam) : null,
  );

  // L1 Overview state (retain knownProjects across ordinary project switches; wipe on 401/403 — UX-10)
  const [knownProjects, setKnownProjects] = useState<string[]>([]);
  const [overview, setOverview] = useState<ProjectOverviewDto | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(false);
  const [authError, setAuthError] = useState<PortfolioAuthError | null>(null);
  const [forbiddenError, setForbiddenError] = useState<string | null>(null);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [unavailableScopeTarget, setUnavailableScopeTarget] = useState<string | null>(null);
  const [unavailableAnchor, setUnavailableAnchor] = useState<UnavailableAnchorInfo | null>(null);
  const [focusedDiagLaunchId, setFocusedDiagLaunchId] = useState<number | null>(null);

  // Analytical context state (Global / Shared / Historical / Local / Compare / View Prefs)
  const [scopeId, setScopeId] = useState<string>(() => routeParams.get('scope') ?? '');
  const [windowOpt, setWindowOpt] = useState<WindowOption>(() => {
    const w = routeParams.get('win') as WindowOption | null;
    return w && VALID_WINDOWS.has(w) ? w : '14d';
  });
  const [groupBy, setGroupBy] = useState<string>(() => routeParams.get('group') ?? '');
  const [shared, setShared] = useState<SharedFilters>(() => parseSharedFromParams(routeParams));
  const [anchorLaunchId, setAnchorLaunchId] = useState<number | null>(() => {
    const a = Number(routeParams.get('anchor'));
    return Number.isFinite(a) && a > 0 ? a : null;
  });
  const [brushRange, setBrushRange] = useState<[number, number] | null>(null);
  const [failuresLocal, setFailuresLocal] = useState<FailuresLocalFilters>(() => {
    const defect = parseDefectParam(routeParams.get('defect'));
    return defect.length > 0 ? { ...EMPTY_FAILURES_LOCAL, failScope: 'failed', defect } : EMPTY_FAILURES_LOCAL;
  });
  const [compareState, setCompareState] = useState<CompareLocalState>(() => {
    const b = Number(routeParams.get('base'));
    const c = Number(routeParams.get('cand'));
    return {
      ...EMPTY_COMPARE_LOCAL,
      baseId: Number.isFinite(b) && b > 0 ? b : null,
      candId: Number.isFinite(c) && c > 0 ? c : null,
    };
  });
  const [viewPrefs, setViewPrefs] = useState<ViewPreferences>(() => loadViewPreferences());
  const [compView, setCompView] = useState<'summary' | 'history'>('summary');
  const [historyDepth, setHistoryDepth] = useState<number>(12);
  const [stabilityDepth, setStabilityDepth] = useState<number>(12);

  // L2 Launch Analysis state
  const [analysis, setAnalysis] = useState<LaunchAnalysisDto | null>(null);
  const [analysisLoading, setAnalysisLoading] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  // L2 Compare state
  const [compareDto, setCompareDto] = useState<CompareDto | null>(null);
  const [compareLoading, setCompareLoading] = useState(false);
  const [compareError, setCompareError] = useState<string | null>(null);

  // L2 On-demand Inspector state (Overview / Compare / Stability drawer & Diagnostic / Gap modals)
  const [inspectorTarget, setInspectorTarget] = useState<InspectorTarget | null>(null);
  const [inspectorNavList, setInspectorNavList] = useState<CaseNavEntry[]>([]);
  const [evidenceDto, setEvidenceDto] = useState<ItemEvidenceDto | null>(null);
  const [evidenceLoading, setEvidenceLoading] = useState(false);
  const [evidenceError, setEvidenceError] = useState<string | null>(null);
  const evidenceReqSeqRef = useRef(0);

  // Project A (Single-Case) & Project B (Dual-Case) workspace state with strict independent per-pane isolation
  const [failuresView, setFailuresView] = useState<FailuresViewMode>({ kind: 'list' });
  const [failuresPage, setFailuresPage] = useState<number>(1);
  const [failuresPageSize, setFailuresPageSize] = useState<PageSizeOption>(50);
  const [singlePane, setSinglePane] = useState<PaneLoadState>(() => emptyPaneState());
  const [pinnedPane, setPinnedPane] = useState<PaneLoadState>(() => emptyPaneState());
  const [comparePane, setComparePane] = useState<PaneLoadState>(() => emptyPaneState());
  const pinnedPaneRef = useRef<PaneLoadState>(pinnedPane);
  pinnedPaneRef.current = pinnedPane;
  const comparePaneRef = useRef<PaneLoadState>(comparePane);
  comparePaneRef.current = comparePane;
  const [compareOrigin, setCompareOrigin] = useState<CompareOriginContext | null>(null);
  const evCacheRef = useRef<Map<string, ItemEvidenceDto>>(new Map());
  const singleAbortRef = useRef<AbortController | null>(null);
  const pinnedAbortRef = useRef<AbortController | null>(null);
  const compareAbortRef = useRef<AbortController | null>(null);
  const singleReqSeqRef = useRef(0);
  const pinnedReqSeqRef = useRef(0);
  const compareReqSeqRef = useRef(0);
  const lastViewerLoginRef = useRef<string | null>(null);

  // L3 History Matrix state
  const [historyMatrix, setHistoryMatrix] = useState<HistoryMatrixDto | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyProgress, setHistoryProgress] = useState<L3Progress | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyCanceled, setHistoryCanceled] = useState(false);

  // L3 Stability state
  const [stabilityDto, setStabilityDto] = useState<StabilityDto | null>(null);
  const [stabilityLoading, setStabilityLoading] = useState(false);
  const [stabilityProgress, setStabilityProgress] = useState<L3Progress | null>(null);
  const [stabilityError, setStabilityError] = useState<string | null>(null);
  const [stabilityCanceled, setStabilityCanceled] = useState(false);

  // Monotonic project epoch + per-layer AbortControllers & sequence tokens (PD-DI-31, CTX-01..04)
  const epochRef = useRef(0);
  const l1AbortRef = useRef<AbortController | null>(null);
  const l2AbortRef = useRef<AbortController | null>(null);
  const cmpAbortRef = useRef<AbortController | null>(null);
  const evAbortRef = useRef<AbortController | null>(null);
  const hmAbortRef = useRef<AbortController | null>(null);
  const stAbortRef = useRef<AbortController | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const refreshRequestedRef = useRef(false);

  const abortAllRequests = useCallback(() => {
    l1AbortRef.current?.abort();
    l2AbortRef.current?.abort();
    cmpAbortRef.current?.abort();
    evAbortRef.current?.abort();
    singleAbortRef.current?.abort();
    pinnedAbortRef.current?.abort();
    compareAbortRef.current?.abort();
    hmAbortRef.current?.abort();
    stAbortRef.current?.abort();
  }, []);

  /**
   * Hard context purge for Project A/B + Inspector + evidence cache (CQ-JA-07, CQ-JB-04, UJ-ACCESS-01).
   * Must run on any project/scope/anchor/mode/viewer change or 401/403 so pinned or single-case
   * evidence NEVER leaks across contexts or sessions.
   */
  const purgeCaseWorkspace = useCallback((opts?: { keepOrigin?: boolean }) => {
    evAbortRef.current?.abort();
    singleAbortRef.current?.abort();
    pinnedAbortRef.current?.abort();
    compareAbortRef.current?.abort();
    evidenceReqSeqRef.current += 1;
    singleReqSeqRef.current += 1;
    pinnedReqSeqRef.current += 1;
    compareReqSeqRef.current += 1;
    evCacheRef.current.clear();
    setInspectorTarget(null);
    setInspectorNavList([]);
    setEvidenceDto(null);
    setEvidenceError(null);
    setFailuresView({ kind: 'list' });
    setSinglePane(emptyPaneState());
    setPinnedPane(emptyPaneState());
    setComparePane(emptyPaneState());
    if (!opts?.keepOrigin) {
      setCompareOrigin(null);
    }
  }, []);

  const wipeProtectedState = useCallback(() => {
    setOverview(null);
    setAnalysis(null);
    setCompareDto(null);
    setHistoryMatrix(null);
    setStabilityDto(null);
    purgeCaseWorkspace();
    setAnalysisError(null);
    setCompareError(null);
    setHistoryError(null);
    setStabilityError(null);
    setSearchModalOpen(false);
    setSearchSeedQuery('');
    setSearchModalKey((n) => n + 1);
  }, [purgeCaseWorkspace]);

  const handleFatalAuthOrForbidden = useCallback(
    (err: unknown): boolean => {
      if (err instanceof PortfolioAuthError) {
        abortAllRequests();
        wipeProtectedState();
        clearPortfolioReturnState();
        setKnownProjects([]);
        setForbiddenError(null);
        setOverviewError(null);
        setAuthError(err);
        return true;
      }
      if (shouldClearSnapshotOnError(err)) {
        abortAllRequests();
        wipeProtectedState();
        clearPortfolioReturnState();
        setKnownProjects([]);
        setAuthError(null);
        setOverviewError(null);
        setForbiddenError(t('pj.auth.forbiddenBody'));
        return true;
      }
      return false;
    },
    [abortAllRequests, wipeProtectedState],
  );

  // Switch active project safely (CTX-01..04 / PD-DI-31 / ST-03 / UX-13 / PL-01):
  // Immediately abort in-flight requests and clear stale state while preserving locale, theme, and Table Density.
  const switchProjectSafely = useCallback(
    (
      nextProject: string,
      opts?: {
        nextMode?: ProjectMode;
        nextScope?: string;
        nextDiag?: number | null;
        nextAnchor?: number | null;
        nextDefect?: string[];
        nextBase?: number | null;
        nextCand?: number | null;
        fromRouteSync?: boolean;
        fromParentSync?: boolean;
      },
    ) => {
      const clean = sanitizeProjectSlug(nextProject);
      if (!clean || clean === activeProject) return;
      const targetMode = opts?.nextMode ?? mode;
      const targetScope = opts?.fromRouteSync ? opts.nextScope ?? '' : '';
      const targetDiag = opts?.fromRouteSync ? opts.nextDiag ?? null : null;
      const targetAnchor = opts?.fromRouteSync ? opts.nextAnchor ?? null : null;
      const targetDefect = opts?.fromRouteSync ? opts.nextDefect ?? [] : [];
      const targetBase = opts?.fromRouteSync ? opts.nextBase ?? null : null;
      const targetCand = opts?.fromRouteSync ? opts.nextCand ?? null : null;
      epochRef.current += 1;
      abortAllRequests();
      wipeProtectedState();
      setAuthError(null);
      setForbiddenError(null);
      setOverviewError(null);
      setUnavailableScopeTarget(null);
      setUnavailableAnchor(null);
      setFocusedDiagLaunchId(null);
      requestedScopeRef.current = targetScope;
      requestedDiagRef.current = targetDiag;
      requestedAnchorRef.current = targetAnchor;
      setScopeId(targetScope);
      setGroupBy('');
      setShared({ attrs: {}, q: '' });
      setAnchorLaunchId(targetAnchor);
      setBrushRange(null);
      setFailuresLocal(
        targetDefect.length > 0
          ? { ...EMPTY_FAILURES_LOCAL, failScope: 'failed', defect: targetDefect }
          : EMPTY_FAILURES_LOCAL,
      );
      setFailuresPage(1);
      setCompareState(
        targetBase || targetCand
          ? { ...EMPTY_COMPARE_LOCAL, baseId: targetBase, candId: targetCand }
          : EMPTY_COMPARE_LOCAL,
      );
      setCompView('summary');
      setHistoryCanceled(false);
      setStabilityCanceled(false);
      setActiveProject(clean);
      if (opts?.nextMode) {
        setMode(opts.nextMode);
      }
      if (!opts?.fromRouteSync) {
        if (isEmbeddedInRp()) {
          if (!opts?.fromParentSync) {
            syncRpParentProjectHash(clean);
          }
        } else {
          // Push history entry for explicit user project switch so browser Back returns cleanly (ST-03 / UX-13)
          navigate(projectHref(clean, targetMode), Boolean(opts?.fromParentSync));
        }
      }
    },
    [activeProject, abortAllRequests, wipeProtectedState, mode],
  );

  // Route project, mode, stream, anchor, and defect switches via URL hash MUST apply atomically (UX-05 / UX-13 / PL-01 / Round 2 UX 3)
  useEffect(() => {
    const clean = sanitizeProjectSlug(routeProject);
    const prev = lastAppliedRouteRef.current;
    if (
      clean === prev.project &&
      routeMode === prev.mode &&
      routeScopeParam === prev.scope &&
      routeDiagParam === prev.diag &&
      routeAnchorParam === prev.anchor &&
      routeDefectParam === prev.defect &&
      routeBaseParam === prev.base &&
      routeCandParam === prev.cand
    ) {
      return;
    }
    lastAppliedRouteRef.current = {
      project: clean,
      mode: routeMode,
      scope: routeScopeParam,
      diag: routeDiagParam,
      anchor: routeAnchorParam,
      defect: routeDefectParam,
      base: routeBaseParam,
      cand: routeCandParam,
    };

    const parsedDiag =
      Number.isFinite(Number(routeDiagParam)) && Number(routeDiagParam) > 0 ? Number(routeDiagParam) : null;
    const parsedAnchor =
      Number.isFinite(Number(routeAnchorParam)) && Number(routeAnchorParam) > 0 ? Number(routeAnchorParam) : null;
    const parsedDefect = parseDefectParam(routeDefectParam);
    const parsedBase =
      Number.isFinite(Number(routeBaseParam)) && Number(routeBaseParam) > 0 ? Number(routeBaseParam) : null;
    const parsedCand =
      Number.isFinite(Number(routeCandParam)) && Number(routeCandParam) > 0 ? Number(routeCandParam) : null;

    if (clean && clean !== activeProject) {
      switchProjectSafely(clean, {
        nextMode: routeMode,
        nextScope: routeScopeParam,
        nextDiag: parsedDiag,
        nextAnchor: parsedAnchor,
        nextDefect: parsedDefect,
        nextBase: parsedBase,
        nextCand: parsedCand,
        fromRouteSync: true,
      });
      return;
    }

    if (routeMode !== mode) {
      purgeCaseWorkspace();
      setMode(routeMode);
    }

    if ((routeBaseParam !== prev.base || routeCandParam !== prev.cand) && (parsedBase !== null || parsedCand !== null)) {
      setCompareOrigin(null);
      setCompareState((cur) => ({
        ...cur,
        baseId: parsedBase ?? cur.baseId,
        candId: parsedCand ?? cur.candId,
        matrixCell: null,
        exceptionFilter: null,
      }));
    }

    if (routeDefectParam !== prev.defect) {
      const resolvedDefect = resolveDefectFiltersForOverview(parsedDefect, overview?.defectSubtypes);
      setFailuresLocal((cur) => ({
        ...cur,
        failScope: resolvedDefect.length > 0 ? 'failed' : cur.failScope,
        defect: resolvedDefect,
      }));
    }

    const effectiveNextScope = routeScopeParam || scopeId;
    if (routeScopeParam && routeScopeParam !== scopeId) {
      purgeCaseWorkspace();
      requestedScopeRef.current = routeScopeParam;
      requestedDiagRef.current = parsedDiag;
      requestedAnchorRef.current = parsedAnchor;
      if (overview) {
        if (overview.scopes.some((s) => s.id === routeScopeParam)) {
          setUnavailableScopeTarget(null);
          setScopeId(routeScopeParam);
          setBrushRange(null);
          setAnalysis(null);
          setHistoryMatrix(null);
          setStabilityDto(null);
          if (parsedAnchor !== null) {
            const v = validateRequestedAnchor({
              requestedAnchorId: parsedAnchor,
              activeScopeId: routeScopeParam,
              launches: overview.launches,
              scopes: overview.scopes,
            });
            setUnavailableAnchor(v.unavailable);
            setAnchorLaunchId(v.validLaunch ? v.validLaunch.launchId : parsedAnchor);
          } else {
            setUnavailableAnchor(null);
            setAnchorLaunchId(null);
          }
          if (parsedDiag && overview.launches.some((l) => l.launchId === parsedDiag)) {
            setFocusedDiagLaunchId(parsedDiag);
          }
        } else {
          setUnavailableScopeTarget(routeScopeParam);
          setUnavailableAnchor(null);
          setFocusedDiagLaunchId(null);
        }
      } else {
        setScopeId(routeScopeParam);
        setAnchorLaunchId(parsedAnchor);
      }
    } else if (routeAnchorParam !== prev.anchor) {
      purgeCaseWorkspace();
      requestedAnchorRef.current = parsedAnchor;
      if (overview && effectiveNextScope) {
        const v = validateRequestedAnchor({
          requestedAnchorId: parsedAnchor,
          activeScopeId: effectiveNextScope,
          launches: overview.launches,
          scopes: overview.scopes,
        });
        setUnavailableAnchor(v.unavailable);
        setAnchorLaunchId(v.validLaunch ? v.validLaunch.launchId : parsedAnchor);
      } else {
        setUnavailableAnchor(null);
        setAnchorLaunchId(parsedAnchor);
      }
    } else if (parsedDiag && overview?.launches.some((l) => l.launchId === parsedDiag)) {
      setFocusedDiagLaunchId(parsedDiag);
    }
  }, [
    routeProject,
    routeMode,
    routeScopeParam,
    routeDiagParam,
    routeAnchorParam,
    routeDefectParam,
    routeBaseParam,
    routeCandParam,
    activeProject,
    mode,
    scopeId,
    overview,
    purgeCaseWorkspace,
    switchProjectSafely,
  ]);

  // Subscribe to ReportPortal 5.15.6 parent-frame project switches (`window.parent` `hashchange`, EV-21)
  useEffect(() => {
    return subscribeRpParentProject((nextProject) => {
      switchProjectSafely(nextProject, { fromParentSync: true });
    });
  }, [switchProjectSafely]);

  // If no project slug was provided in standalone mode, resolve via Portfolio overview's authorized projects
  useEffect(() => {
    if (activeProject) return;
    let cancelled = false;
    (async () => {
      try {
        const headers: Record<string, string> = { Accept: 'application/json' };
        if (typeof window !== 'undefined') {
          try {
            const raw = localStorage.getItem('token');
            if (raw) {
              const parsed = JSON.parse(raw) as { type?: string; value?: string };
              if (parsed.type === 'Bearer' && parsed.value) {
                headers.Authorization = `Bearer ${parsed.value}`;
              }
            }
          } catch {
            // ignore storage errors
          }
        }
        const resp = await fetch(`${resolvePortfolioApiBase()}/overview`, { headers });
        if (!cancelled && resp.ok) {
          const data = (await resp.json()) as { viewer?: { projects?: string[] } };
          const first = data.viewer?.projects?.[0];
          if (first) setActiveProject(first);
        }
      } catch {
        // Ignore; user will see sign-in or project prompt
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeProject]);

  // Save view preferences safely (FR-05, FR-07)
  const handleViewPrefsChange = useCallback((next: ViewPreferences) => {
    setViewPrefs(next);
    saveViewPreferences(next);
  }, []);

  // Document title & `/` global search shortcut
  useEffect(() => {
    document.title = activeProject
      ? t('pj.doc.title', { project: activeProject })
      : t('pj.brand.tag');
  }, [activeProject, locale]);

  // Strict default-off per-project feature flag for V3 Cross-Launch Test Execution Search
  const crossLaunchSearchEnabled = Boolean(
    overview?.features?.crossLaunchSearchEnabled ??
      overview?.capabilities?.crossLaunchSearchEnabled,
  );

  const handleOpenCrossLaunchSearch = useCallback(
    (seedQuery?: string, triggerEl?: HTMLElement | null) => {
      if (!crossLaunchSearchEnabled || !overview || !activeProject) return;
      searchTriggerElRef.current =
        triggerEl ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
      setSearchSeedQuery((seedQuery ?? shared.q).trim());
      setSearchModalKey((n) => n + 1);
      setSearchModalOpen(true);
    },
    [activeProject, crossLaunchSearchEnabled, overview, shared.q],
  );

  const handleSearchFatalAuth = useCallback(
    (err: SearchApiError) => {
      setSearchModalOpen(false);
      setSearchSeedQuery('');
      setSearchModalKey((n) => n + 1);
      if (err.httpStatus === 401 || err.code === 'unauthorized') {
        handleFatalAuthOrForbidden(new PortfolioAuthError('unauthorized', api.getLoginUrl()));
      } else {
        handleFatalAuthOrForbidden(new PortfolioApiError('http', err.message, 403));
      }
    },
    [api, handleFatalAuthOrForbidden],
  );

  useEffect(() => {
    if (!crossLaunchSearchEnabled && searchModalOpen) {
      setSearchModalOpen(false);
      setSearchSeedQuery('');
    }
  }, [crossLaunchSearchEnabled, searchModalOpen]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (searchModalOpen) return;
      if (
        crossLaunchSearchEnabled &&
        e.altKey &&
        e.shiftKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        (e.key === 'F' || e.key === 'f' || e.code === 'KeyF')
      ) {
        if (!inspectorTarget && overview && activeProject) {
          e.preventDefault();
          handleOpenCrossLaunchSearch(shared.q);
        }
        return;
      }
      const el = e.target instanceof HTMLElement ? e.target : null;
      if (e.key === '/' && !inspectorTarget && !/input|textarea|select/i.test(el?.tagName ?? '')) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    activeProject,
    crossLaunchSearchEnabled,
    handleOpenCrossLaunchSearch,
    inspectorTarget,
    overview,
    searchModalOpen,
    shared.q,
  ]);

  // ---- LAYER 1: Fetch Project Overview (fast launch-level load) ----
  const loadOverview = useCallback(
    async (refresh = false) => {
      if (!activeProject) return;
      l1AbortRef.current?.abort();
      const ctrl = new AbortController();
      l1AbortRef.current = ctrl;
      const epoch = epochRef.current;

      setOverviewLoading(true);
      setOverviewError(null);
      try {
        const dto = await api.getOverview(activeProject, { refresh, signal: ctrl.signal });
        if (epoch !== epochRef.current || ctrl.signal.aborted) return;
        // Viewer switch detection (UJ-ACCESS-01): purge cached evidence & return state if viewer identity changed
        if (lastViewerLoginRef.current && dto.viewer.login && lastViewerLoginRef.current !== dto.viewer.login) {
          purgeCaseWorkspace();
          clearPortfolioReturnState();
        }
        lastViewerLoginRef.current = dto.viewer.login || null;
        setOverview(dto);
        setKnownProjects(dto.viewer.assignedProjects);
        setAuthError(null);
        setForbiddenError(null);
        rememberLastProject(dto.project);

        // Validate requested/restored scopeId & anchor launch against live project scopes (FR-07 / PL-01 / Round 2 UX 3):
        // Never silently substitute an unrelated healthy stream or another run when an explicit target is unavailable!
        const reqScope = requestedScopeRef.current;
        let resolvedScopeId = dto.defaultScopeId;
        if (reqScope) {
          if (dto.scopes.some((s) => s.id === reqScope)) {
            resolvedScopeId = reqScope;
            setUnavailableScopeTarget(null);
            setScopeId(reqScope);
            const reqDiag = requestedDiagRef.current;
            if (reqDiag && dto.launches.some((l) => l.launchId === reqDiag)) {
              setFocusedDiagLaunchId(reqDiag);
            }
            requestedDiagRef.current = null;
          } else {
            setUnavailableScopeTarget(reqScope);
            setUnavailableAnchor(null);
            setFocusedDiagLaunchId(null);
            requestedDiagRef.current = null;
            return;
          }
        } else {
          setUnavailableScopeTarget(null);
          setScopeId((prev) => {
            resolvedScopeId = prev && dto.scopes.some((s) => s.id === prev) ? prev : dto.defaultScopeId;
            return resolvedScopeId;
          });
        }

        const reqAnchor = requestedAnchorRef.current;
        if (reqAnchor !== null) {
          const check = validateRequestedAnchor({
            requestedAnchorId: reqAnchor,
            activeScopeId: resolvedScopeId,
            launches: dto.launches,
            scopes: dto.scopes,
          });
          setUnavailableAnchor(check.unavailable);
          setAnchorLaunchId(check.validLaunch ? check.validLaunch.launchId : reqAnchor);
        } else {
          setUnavailableAnchor(null);
        }

        // Normalize symbolic defect URL params (e.g. TO_INVESTIGATE) to project subtype locators cleanly
        setFailuresLocal((prev) => {
          if (prev.defect.length === 0) return prev;
          const resolved = resolveDefectFiltersForOverview(prev.defect, dto.defectSubtypes);
          const same = resolved.length === prev.defect.length && resolved.every((v, i) => v === prev.defect[i]);
          return same ? prev : { ...prev, defect: resolved };
        });
      } catch (err) {
        if (epoch !== epochRef.current || isAbortError(err)) return;
        if (handleFatalAuthOrForbidden(err)) return;
        setOverviewError(err instanceof Error ? err.message : String(err));
      } finally {
        if (epoch === epochRef.current && l1AbortRef.current === ctrl) setOverviewLoading(false);
      }
    },
    [activeProject, api, handleFatalAuthOrForbidden, purgeCaseWorkspace],
  );

  useEffect(() => {
    void loadOverview(refreshRequestedRef.current);
    return () => {
      l1AbortRef.current?.abort();
    };
  }, [loadOverview, refreshTick]);

  // Derived scope, cohort, currentRun, baseline, anchorRun
  const activeScope = useMemo(() => {
    if (!overview) return null;
    return overview.scopes.find((s) => s.id === scopeId) ?? overview.scopes[0] ?? null;
  }, [overview, scopeId]);

  const governedParity = useMemo(() => {
    if (!overview || !activeScope?.streamId) return null;
    return overview.governance.streams.find((g) => g.streamId === activeScope.streamId) ?? null;
  }, [overview, activeScope]);

  const scopeCohort = useMemo(() => {
    if (!overview || !activeScope) {
      return {
        qualifiedAsc: [] as ProjectLaunchSummary[],
        diagnosticsAsc: [] as ProjectLaunchSummary[],
        allGaps: [] as ReportingGapInfo[],
      };
    }
    const inScope = overview.launches.filter((l) => matchesScope(l, activeScope.id));
    const byAsc = (a: ProjectLaunchSummary, b: ProjectLaunchSummary) =>
      (Date.parse(a.endTime ?? a.startTime) || 0) - (Date.parse(b.endTime ?? b.startTime) || 0) ||
      a.launchId - b.launchId;
    const qualifiedAsc = inScope.filter((l) => l.qualified).sort(byAsc);
    const diagnosticsAsc = inScope.filter((l) => !l.qualified).sort(byAsc);
    const allGaps = overview.gapsByScope[activeScope.id] ?? [];
    return { qualifiedAsc, diagnosticsAsc, allGaps };
  }, [overview, activeScope]);

  // ST-01: Window-sliced cohort (strictly binds Timeline, Coverage, and Diagnostics to the active Window)
  const windowSliced = useMemo(() => {
    const nowMs = overview ? Date.parse(overview.collectedAt) || Date.now() : Date.now();
    const res = sliceCohortByWindow({
      qualifiedAsc: scopeCohort.qualifiedAsc,
      diagnosticsAsc: scopeCohort.diagnosticsAsc,
      windowOpt,
      brushRange: null,
      nowMs,
    });
    const slicedGaps = scopeCohort.allGaps.filter((g) => {
      const ts = Date.parse(g.expectedAt) || 0;
      return ts >= res.minMs && ts <= res.maxMs;
    });
    return { ...res, slicedGaps };
  }, [overview, scopeCohort, windowOpt]);

  // Optional brush sub-selection inside the active Window
  const sliced = useMemo(() => {
    if (!brushRange) return windowSliced;
    const res = sliceCohortByWindow({
      qualifiedAsc: windowSliced.qualified,
      diagnosticsAsc: windowSliced.diagnostics,
      windowOpt,
      brushRange,
    });
    const slicedGaps = windowSliced.slicedGaps.filter((g) => {
      const ts = Date.parse(g.expectedAt) || 0;
      return ts >= res.minMs && ts <= res.maxMs;
    });
    return { ...res, slicedGaps };
  }, [windowSliced, windowOpt, brushRange]);

  const currentRun = useMemo(() => {
    const q = scopeCohort.qualifiedAsc;
    return q.length > 0 ? q[q.length - 1] : null;
  }, [scopeCohort.qualifiedAsc]);

  const currentBaseline = useMemo(() => {
    const q = scopeCohort.qualifiedAsc;
    if (!currentRun || q.length < 2) return null;
    for (let i = q.length - 2; i >= 0; i -= 1) {
      if (q[i].counts.total <= 0) continue;
      // ST-01: Never auto-pair unrelated launch names across a heterogeneous `obs:all` scope
      if (activeScope?.heterogeneous && q[i].name !== currentRun.name) continue;
      return q[i];
    }
    return null;
  }, [scopeCohort.qualifiedAsc, currentRun, activeScope?.heterogeneous]);

  const anchorRun = useMemo(() => {
    if (unavailableAnchor) return null;
    if (anchorLaunchId !== null) {
      const hit = scopeCohort.qualifiedAsc.find((r) => r.launchId === anchorLaunchId);
      if (hit) return hit;
      // Never silently substitute currentRun while an explicit anchor target was requested
      if (requestedAnchorRef.current === anchorLaunchId) return null;
    }
    return currentRun;
  }, [unavailableAnchor, anchorLaunchId, scopeCohort.qualifiedAsc, currentRun]);

  // Chronologically immediately preceding qualified launch before anchorRun (UX-03 / ST-01)
  const anchorBaseline = useMemo(() => {
    if (!anchorRun) return null;
    const idx = scopeCohort.qualifiedAsc.findIndex((r) => r.launchId === anchorRun.launchId);
    if (idx <= 0) return null;
    for (let i = idx - 1; i >= 0; i -= 1) {
      const cand = scopeCohort.qualifiedAsc[i];
      if (cand.counts.total <= 0) continue;
      if (activeScope?.heterogeneous && cand.name !== anchorRun.name) continue;
      return cand;
    }
    return null;
  }, [anchorRun, scopeCohort.qualifiedAsc, activeScope?.heterogeneous]);

  // Never render stale L2 analysis belonging to a previous scope or anchor (TEST-07 / PD-DI-31)
  const effectiveAnalysis = useMemo(() => {
    if (!analysis || !anchorRun) return null;
    return analysis.launch.launchId === anchorRun.launchId ? analysis : null;
  }, [analysis, anchorRun]);

  // Keep valid default Compare pair initialized when scope/launches load
  useEffect(() => {
    if (!overview) return;
    setCompareState((prev) => {
      const validBase = prev.baseId && overview.launches.some((l) => l.launchId === prev.baseId) ? prev.baseId : null;
      const validCand = prev.candId && overview.launches.some((l) => l.launchId === prev.candId) ? prev.candId : null;
      if (validBase && validCand) return prev;
      const defaultCand = currentRun?.launchId ?? overview.launches[0]?.launchId ?? null;
      const defaultBase =
        validCand && currentRun && currentRun.launchId !== validCand
          ? currentRun.launchId
          : currentBaseline?.launchId ??
            overview.launches.find((l) => l.launchId !== (validCand ?? defaultCand))?.launchId ??
            null;
      return { ...prev, baseId: validBase ?? defaultBase, candId: validCand ?? defaultCand };
    });
  }, [overview, currentRun, currentBaseline]);

  // Sync non-sensitive analytical context to hash URL for reload preservation (FR-07 / UX-13 / PL-01 / Round 2 UX 3)
  useEffect(() => {
    if (!activeProject || !overview || !activeScope || unavailableScopeTarget || unavailableAnchor) return;
    // Do not clobber an external hash navigation (project or mode change) before route-sync settles (UX-13)
    const routeProj = sanitizeProjectSlug(routeProject);
    if ((routeProj && routeProj !== activeProject) || routeMode !== lastAppliedRouteRef.current.mode) return;
    const params = serializeContextParams({
      scopeId: activeScope.id,
      windowOpt,
      groupBy,
      anchorLaunchId: anchorRun && currentRun && anchorRun.launchId !== currentRun.launchId ? anchorRun.launchId : null,
      shared,
      compareBaseId: mode === 'compare' ? compareState.baseId : null,
      compareCandId: mode === 'compare' ? compareState.candId : null,
      failuresDefect: mode === 'failures' ? failuresLocal.defect : undefined,
    });
    const targetHash = projectHref(activeProject, mode, params);
    if (window.location.hash !== targetHash) {
      window.history.replaceState(window.history.state, '', targetHash);
    }
  }, [
    activeProject,
    routeProject,
    routeMode,
    overview,
    activeScope,
    mode,
    windowOpt,
    groupBy,
    anchorRun,
    currentRun,
    shared,
    compareState.baseId,
    compareState.candId,
    failuresLocal.defect,
    unavailableScopeTarget,
    unavailableAnchor,
  ]);

  // ---- LAYER 2: Fetch Launch Analysis for selected anchorRun ----
  const loadAnalysis = useCallback(
    async (refresh = false) => {
      if (!activeProject || !anchorRun || unavailableScopeTarget) return;
      l2AbortRef.current?.abort();
      const ctrl = new AbortController();
      l2AbortRef.current = ctrl;
      const epoch = epochRef.current;

      setAnalysis((prev) => (prev && prev.launch.launchId === anchorRun.launchId ? prev : null));
      setAnalysisLoading(true);
      setAnalysisError(null);
      try {
        const dto = await api.getLaunchAnalysis(activeProject, anchorRun.launchId, {
          baselineId: anchorBaseline?.launchId ?? null,
          scopeId: activeScope?.id,
          refresh,
          signal: ctrl.signal,
        });
        if (epoch !== epochRef.current || ctrl.signal.aborted) return;
        setAnalysis(dto);
        setGroupBy((prev) =>
          prev && dto.dimensions.some((d) => d.key === prev) ? prev : dto.defaultGroupBy,
        );
      } catch (err) {
        if (epoch !== epochRef.current || isAbortError(err)) return;
        if (handleFatalAuthOrForbidden(err)) return;
        setAnalysisError(err instanceof Error ? err.message : String(err));
      } finally {
        if (epoch === epochRef.current && l2AbortRef.current === ctrl) setAnalysisLoading(false);
      }
    },
    [activeProject, anchorRun, anchorBaseline, activeScope?.id, api, handleFatalAuthOrForbidden],
  );

  useEffect(() => {
    if (!overview || !anchorRun) return;
    void loadAnalysis(refreshRequestedRef.current);
    return () => {
      l2AbortRef.current?.abort();
    };
  }, [overview, anchorRun, loadAnalysis, refreshTick]);

  // ---- LAYER 2: Fetch Compare pair on demand when Compare tab is active ----
  const loadCompare = useCallback(
    async (refresh = false) => {
      if (!activeProject || !compareState.baseId || !compareState.candId) return;
      cmpAbortRef.current?.abort();
      const ctrl = new AbortController();
      cmpAbortRef.current = ctrl;
      const epoch = epochRef.current;

      setCompareLoading(true);
      setCompareError(null);
      try {
        const dto = await api.compareLaunches(activeProject, compareState.baseId, compareState.candId, {
          refresh,
          signal: ctrl.signal,
        });
        if (epoch !== epochRef.current || ctrl.signal.aborted) return;
        setCompareDto(dto);
      } catch (err) {
        if (epoch !== epochRef.current || isAbortError(err)) return;
        if (handleFatalAuthOrForbidden(err)) return;
        setCompareError(err instanceof Error ? err.message : String(err));
      } finally {
        if (epoch === epochRef.current && cmpAbortRef.current === ctrl) setCompareLoading(false);
      }
    },
    [activeProject, compareState.baseId, compareState.candId, api, handleFatalAuthOrForbidden],
  );

  useEffect(() => {
    if (mode !== 'compare' || !overview || !compareState.baseId || !compareState.candId) return;
    void loadCompare(refreshRequestedRef.current);
    return () => {
      cmpAbortRef.current?.abort();
    };
  }, [mode, overview, compareState.baseId, compareState.candId, loadCompare, refreshTick]);

  // ---- LAYER 2 On-Demand: Fetch Item Evidence ONLY when Inspector opens for a case ----
  const loadEvidence = useCallback(
    async (target: Extract<InspectorTarget, { kind: 'case' }>) => {
      if (!activeProject) return;
      evAbortRef.current?.abort();
      const ctrl = new AbortController();
      evAbortRef.current = ctrl;
      const epoch = epochRef.current;
      const reqSeq = ++evidenceReqSeqRef.current;

      setEvidenceLoading(true);
      setEvidenceError(null);
      setEvidenceDto(null);
      try {
        const dto = await api.getItemEvidence(activeProject, target.itemId, target.launchId, {
          baselineId: target.baselineId,
          signal: ctrl.signal,
        });
        // Reject stale, aborted, out-of-order, or identity-mismatched responses during rapid J/K switching (UX 2)
        if (
          epoch !== epochRef.current ||
          reqSeq !== evidenceReqSeqRef.current ||
          ctrl.signal.aborted ||
          dto.launchId !== target.launchId ||
          dto.item.itemId !== target.itemId
        ) {
          return;
        }
        setEvidenceDto(dto);
      } catch (err) {
        if (epoch !== epochRef.current || reqSeq !== evidenceReqSeqRef.current || isAbortError(err)) return;
        if (handleFatalAuthOrForbidden(err)) return;
        setEvidenceError(err instanceof Error ? err.message : String(err));
      } finally {
        if (epoch === epochRef.current && reqSeq === evidenceReqSeqRef.current && evAbortRef.current === ctrl) {
          setEvidenceLoading(false);
        }
      }
    },
    [activeProject, api, handleFatalAuthOrForbidden, purgeCaseWorkspace],
  );

  useEffect(() => {
    if (inspectorTarget?.kind === 'case') {
      void loadEvidence(inspectorTarget);
    } else {
      evAbortRef.current?.abort();
      setEvidenceDto(null);
      setEvidenceError(null);
    }
    return () => {
      evAbortRef.current?.abort();
    };
  }, [inspectorTarget, loadEvidence]);

  // ---- Independent Per-Pane On-Demand Evidence Loader for Project A (Single) & Project B (Pinned / Compare) ----
  const loadPaneEvidence = useCallback(
    async (paneKind: 'single' | 'pinned' | 'compare', target: CaseRef | null, forceRefresh = false) => {
      const abortRef =
        paneKind === 'single' ? singleAbortRef : paneKind === 'pinned' ? pinnedAbortRef : compareAbortRef;
      const seqRef =
        paneKind === 'single' ? singleReqSeqRef : paneKind === 'pinned' ? pinnedReqSeqRef : compareReqSeqRef;
      const setPane =
        paneKind === 'single' ? setSinglePane : paneKind === 'pinned' ? setPinnedPane : setComparePane;

      abortRef.current?.abort();
      const reqSeq = ++seqRef.current;

      if (!activeProject || !target) {
        setPane(emptyPaneState(target));
        return;
      }

      const cacheKey = makeEvidenceCacheKey(activeProject, target.launchId, target.itemId, target.baselineId);
      if (!forceRefresh) {
        const cached = evCacheRef.current.get(cacheKey);
        if (cached && cached.launchId === target.launchId && cached.item.itemId === target.itemId) {
          setPane({
            target,
            evidence: cached,
            loading: false,
            error: null,
            canceled: false,
          });
          return;
        }
      }

      const ctrl = new AbortController();
      abortRef.current = ctrl;
      const epoch = epochRef.current;

      setPane({
        target,
        evidence: null,
        loading: true,
        error: null,
        canceled: false,
      });

      try {
        const dto = await api.getItemEvidence(activeProject, target.itemId, target.launchId, {
          baselineId: target.baselineId,
          signal: ctrl.signal,
        });
        // Reject stale, aborted, out-of-order, or identity-mismatched responses
        if (
          epoch !== epochRef.current ||
          reqSeq !== seqRef.current ||
          ctrl.signal.aborted ||
          dto.launchId !== target.launchId ||
          dto.item.itemId !== target.itemId
        ) {
          return;
        }
        evCacheRef.current.set(cacheKey, dto);
        setPane({
          target,
          evidence: dto,
          loading: false,
          error: null,
          canceled: false,
        });
      } catch (err) {
        if (epoch !== epochRef.current || reqSeq !== seqRef.current) return;
        if (isAbortError(err)) {
          setPane((prev) =>
            prev.target && prev.target.launchId === target.launchId && prev.target.itemId === target.itemId
              ? { ...prev, loading: false, canceled: true }
              : prev,
          );
          return;
        }
        // 401 / 403 triggers immediate global purge of BOTH panes (including pinned!) & session state (CQ-JB-04)
        if (handleFatalAuthOrForbidden(err)) return;
        setPane({
          target,
          evidence: null,
          loading: false,
          error: err instanceof Error ? err.message : String(err),
          canceled: false,
        });
      }
    },
    [activeProject, api, handleFatalAuthOrForbidden],
  );

  // Drive Single-Case pane fetch whenever single target changes
  const singleTargetKey =
    mode === 'failures' && failuresView.kind === 'single'
      ? `${failuresView.active.launchId}:${failuresView.active.itemId}:${failuresView.active.baselineId ?? 'none'}`
      : '';
  const singleTargetRef = useRef<CaseRef | null>(null);
  singleTargetRef.current = mode === 'failures' && failuresView.kind === 'single' ? failuresView.active : null;

  useEffect(() => {
    if (!singleTargetKey || !singleTargetRef.current) {
      singleAbortRef.current?.abort();
      return;
    }
    void loadPaneEvidence('single', singleTargetRef.current);
  }, [singleTargetKey, loadPaneEvidence]);

  // Drive Dual-Case Left (Pinned) pane fetch independently
  const pinnedTargetKey =
    mode === 'failures' && failuresView.kind === 'dual'
      ? `${failuresView.pinned.launchId}:${failuresView.pinned.itemId}:${failuresView.pinned.baselineId ?? 'none'}`
      : '';
  const pinnedTargetRef = useRef<CaseRef | null>(null);
  pinnedTargetRef.current = mode === 'failures' && failuresView.kind === 'dual' ? failuresView.pinned : null;

  useEffect(() => {
    if (!pinnedTargetKey || !pinnedTargetRef.current) {
      pinnedAbortRef.current?.abort();
      return;
    }
    void loadPaneEvidence('pinned', pinnedTargetRef.current);
  }, [pinnedTargetKey, loadPaneEvidence]);

  // Drive Dual-Case Right (Compare) pane fetch independently
  const compareTargetKey =
    mode === 'failures' && failuresView.kind === 'dual' && failuresView.compare
      ? `${failuresView.compare.launchId}:${failuresView.compare.itemId}:${failuresView.compare.baselineId ?? 'none'}`
      : '';
  const compareTargetRef = useRef<CaseRef | null>(null);
  compareTargetRef.current = mode === 'failures' && failuresView.kind === 'dual' ? failuresView.compare : null;

  useEffect(() => {
    if (mode !== 'failures' || failuresView.kind !== 'dual') {
      compareAbortRef.current?.abort();
      return;
    }
    if (!compareTargetKey || !compareTargetRef.current) {
      compareAbortRef.current?.abort();
      compareReqSeqRef.current += 1;
      setComparePane(emptyPaneState(null));
      return;
    }
    void loadPaneEvidence('compare', compareTargetRef.current);
  }, [mode, failuresView.kind, compareTargetKey, loadPaneEvidence]);

  // ---- LAYER 3 On-Demand: Historical Component Matrix (ONLY when user switches to `History`) ----
  const historyTargetIds = useMemo(() => {
    const qualIds = sliced.qualified.slice(-historyDepth).map((r) => r.launchId);
    const intIds = sliced.diagnostics.filter((d) => d.diagnosticKind === 'interrupted').slice(-2).map((d) => d.launchId);
    return [...qualIds, ...intIds];
  }, [sliced.qualified, sliced.diagnostics, historyDepth]);

  const loadHistoryMatrix = useCallback(
    async (refresh = false) => {
      if (!activeProject || historyTargetIds.length === 0) return;
      hmAbortRef.current?.abort();
      const ctrl = new AbortController();
      hmAbortRef.current = ctrl;
      const epoch = epochRef.current;

      setHistoryLoading(true);
      setHistoryError(null);
      setHistoryCanceled(false);
      setHistoryProgress({ loaded: 0, total: historyTargetIds.length, indeterminate: historyTargetIds.length <= 4 });
      try {
        const dto = await api.getHistoryMatrix(activeProject, historyTargetIds, groupBy || '__SUITE__', {
          refresh,
          signal: ctrl.signal,
          onProgress: (p) => {
            if (epoch === epochRef.current) setHistoryProgress(p);
          },
        });
        if (epoch !== epochRef.current) return;
        setHistoryMatrix(dto);
        if (ctrl.signal.aborted) setHistoryCanceled(true);
      } catch (err) {
        if (epoch !== epochRef.current) return;
        if (isAbortError(err)) {
          setHistoryCanceled(true);
          return;
        }
        if (handleFatalAuthOrForbidden(err)) return;
        setHistoryError(err instanceof Error ? err.message : String(err));
      } finally {
        if (epoch === epochRef.current && hmAbortRef.current === ctrl) setHistoryLoading(false);
      }
    },
    [activeProject, historyTargetIds, groupBy, api, handleFatalAuthOrForbidden],
  );

  useEffect(() => {
    if (mode !== 'overview' || compView !== 'history' || !overview || historyTargetIds.length === 0) return;
    void loadHistoryMatrix(refreshRequestedRef.current);
    return () => {
      hmAbortRef.current?.abort();
    };
  }, [mode, compView, overview, historyTargetIds, groupBy, loadHistoryMatrix, refreshTick]);

  // ---- LAYER 3 On-Demand: Stability & Timing (ONLY when Stability tab is active) ----
  const stabilityTargetIds = useMemo(
    () => sliced.qualified.slice(-stabilityDepth).map((r) => r.launchId),
    [sliced.qualified, stabilityDepth],
  );

  const loadStability = useCallback(
    async (refresh = false) => {
      if (!activeProject || stabilityTargetIds.length === 0) return;
      stAbortRef.current?.abort();
      const ctrl = new AbortController();
      stAbortRef.current = ctrl;
      const epoch = epochRef.current;

      setStabilityLoading(true);
      setStabilityError(null);
      setStabilityCanceled(false);
      setStabilityProgress({ loaded: 0, total: stabilityTargetIds.length, indeterminate: true });
      try {
        const anchorId = anchorRun?.launchId ?? stabilityTargetIds[stabilityTargetIds.length - 1];
        const dto = await api.getStability(activeProject, stabilityTargetIds, anchorId, {
          refresh,
          signal: ctrl.signal,
          onProgress: (p) => {
            if (epoch === epochRef.current) setStabilityProgress(p);
          },
        });
        if (epoch !== epochRef.current || ctrl.signal.aborted) return;
        setStabilityDto(dto);
      } catch (err) {
        if (epoch !== epochRef.current) return;
        if (isAbortError(err)) {
          setStabilityCanceled(true);
          return;
        }
        if (handleFatalAuthOrForbidden(err)) return;
        setStabilityError(err instanceof Error ? err.message : String(err));
      } finally {
        if (epoch === epochRef.current && stAbortRef.current === ctrl) setStabilityLoading(false);
      }
    },
    [activeProject, stabilityTargetIds, anchorRun, api, handleFatalAuthOrForbidden],
  );

  useEffect(() => {
    if (mode !== 'stability' || !overview || stabilityTargetIds.length === 0) return;
    void loadStability(refreshRequestedRef.current);
    return () => {
      stAbortRef.current?.abort();
    };
  }, [mode, overview, stabilityTargetIds, loadStability, refreshTick]);

  // Clear one-shot refresh flag after tick settles
  useEffect(() => {
    refreshRequestedRef.current = false;
  }, [refreshTick]);

  // Interaction callbacks
  const handleRefreshAll = () => {
    evCacheRef.current.clear();
    refreshRequestedRef.current = true;
    setRefreshTick((n) => n + 1);
  };

  const handleToggleSharedAttr = useCallback((dim: string, val: string) => {
    setShared((prev) => {
      const cur = prev.attrs[dim] ?? [];
      const next = cur.includes(val) ? cur.filter((x) => x !== val) : [...cur, val];
      const nextAttrs = { ...prev.attrs };
      if (next.length > 0) nextAttrs[dim] = next;
      else delete nextAttrs[dim];
      return { ...prev, attrs: nextAttrs };
    });
  }, []);

  const handleClearSharedDim = useCallback((dim: string) => {
    setShared((prev) => {
      const nextAttrs = { ...prev.attrs };
      delete nextAttrs[dim];
      return { ...prev, attrs: nextAttrs };
    });
  }, []);

  const handleClearShared = useCallback(() => {
    setShared({ attrs: {}, q: '' });
  }, []);

  const handleComparePair = useCallback(
    (baseId: number, candId: number, switchScopeId?: string) => {
      purgeCaseWorkspace();
      if (switchScopeId && switchScopeId !== scopeId) {
        setScopeId(switchScopeId);
        setAnchorLaunchId(null);
        setBrushRange(null);
      }
      setCompareState((prev) => ({
        ...prev,
        baseId,
        candId,
        matrixCell: null,
        exceptionFilter: null,
      }));
      setMode('compare');
    },
    [scopeId, purgeCaseWorkspace],
  );

  const handleFullComparePairFromCase = useCallback(
    (baseId: number, candId: number, originCase: CaseRef, returnMode: 'single' | 'dual') => {
      evAbortRef.current?.abort();
      setInspectorTarget(null);
      const savedReturnScrollY = failuresView.kind !== 'list' ? failuresView.returnScrollY : undefined;
      const savedReturnRowDomId =
        failuresView.kind !== 'list'
          ? failuresView.returnRowDomId ?? originCase.rowDomId
          : originCase.rowDomId;
      setCompareOrigin({
        baseId,
        candId,
        originCase,
        returnMode,
        pinnedCase: failuresView.kind === 'dual' ? failuresView.pinned : originCase,
        compareCase: failuresView.kind === 'dual' ? failuresView.compare : null,
        returnRowDomId: savedReturnRowDomId,
        returnScrollY: savedReturnScrollY,
        listPage: failuresPage,
        listPageSize: failuresPageSize,
      });
      setCompareState((prev) => ({
        ...prev,
        baseId,
        candId,
        matrixCell: null,
        exceptionFilter: null,
      }));
      setMode('compare');
    },
    [failuresView, failuresPage, failuresPageSize],
  );

  const handleReturnFromCompareToCase = useCallback(() => {
    if (!compareOrigin) return;
    const orig = compareOrigin;
    setCompareOrigin(null);
    if (orig.listPageSize) {
      setFailuresPageSize(orig.listPageSize);
    }
    if (orig.listPage && orig.listPage >= 1) {
      setFailuresPage(orig.listPage);
    }
    if (orig.returnMode === 'dual' && orig.pinnedCase) {
      setFailuresView({
        kind: 'dual',
        pinned: orig.pinnedCase,
        compare: orig.compareCase ?? null,
        returnRowDomId: orig.returnRowDomId ?? orig.pinnedCase.rowDomId,
        returnScrollY: orig.returnScrollY,
      });
    } else {
      setFailuresView({
        kind: 'single',
        active: orig.originCase,
        returnRowDomId: orig.returnRowDomId ?? orig.originCase.rowDomId,
        returnScrollY: orig.returnScrollY,
      });
    }
    setMode('failures');
  }, [compareOrigin]);

  const handleEnterSingleCase = useCallback((target: CaseRef, returnScrollY?: number) => {
    setInspectorTarget(null);
    setFailuresView((prev) => ({
      kind: 'single',
      active: target,
      returnRowDomId: target.rowDomId ?? (prev.kind !== 'list' ? prev.returnRowDomId : undefined),
      returnScrollY: returnScrollY ?? (prev.kind !== 'list' ? prev.returnScrollY : undefined),
    }));
  }, []);

  const handleEnterDualCase = useCallback((pinned: CaseRef, compare: CaseRef | null, returnScrollY?: number) => {
    setInspectorTarget(null);
    setFailuresView((prev) => ({
      kind: 'dual',
      pinned,
      compare,
      returnRowDomId: pinned.rowDomId ?? (prev.kind !== 'list' ? prev.returnRowDomId : undefined),
      returnScrollY: returnScrollY ?? (prev.kind !== 'list' ? prev.returnScrollY : undefined),
    }));
  }, []);

  const handleSwapDualSides = useCallback(() => {
    setFailuresView((prev) => {
      if (prev.kind !== 'dual' || !prev.compare) return prev;
      return {
        ...prev,
        pinned: prev.compare,
        compare: prev.pinned,
      };
    });
    // Swap pane states as clean sibling updates alongside cache reuse (zero duplicate fetch when both loaded)
    const prevPinned = pinnedPaneRef.current;
    const prevCompare = comparePaneRef.current;
    setPinnedPane(prevCompare);
    setComparePane(prevPinned);
  }, []);

  const handleExitDualToSingle = useCallback((target?: CaseRef) => {
    compareAbortRef.current?.abort();
    compareReqSeqRef.current += 1;
    setComparePane(emptyPaneState());
    setFailuresView((prev) => {
      if (prev.kind !== 'dual') return { kind: 'list' };
      const chosen = target ?? prev.pinned;
      return {
        kind: 'single',
        active: chosen,
        returnRowDomId: chosen.rowDomId ?? prev.returnRowDomId,
        returnScrollY: prev.returnScrollY,
      };
    });
  }, []);

  const handleBackToFailuresList = useCallback(() => {
    singleAbortRef.current?.abort();
    pinnedAbortRef.current?.abort();
    compareAbortRef.current?.abort();
    singleReqSeqRef.current += 1;
    pinnedReqSeqRef.current += 1;
    compareReqSeqRef.current += 1;
    setFailuresView({ kind: 'list' });
  }, []);

  const handleClearAllFailuresFilters = useCallback(() => {
    setShared({ attrs: {}, q: '' });
    setFailuresLocal({ ...EMPTY_FAILURES_LOCAL, failScope: 'failed' });
  }, []);

  const handleModeChangeSafely = useCallback(
    (nextMode: ProjectMode) => {
      if (nextMode === mode) return;
      purgeCaseWorkspace();
      setMode(nextMode);
    },
    [mode, purgeCaseWorkspace],
  );

  const handleSelectAnchorSafely = useCallback(
    (nextAnchor: number | null) => {
      purgeCaseWorkspace();
      setAnchorLaunchId(nextAnchor);
    },
    [purgeCaseWorkspace],
  );

  const handleSelectHeatmapCell = useCallback(
    (dim: string, groupVal: string, launchId: number) => {
      setAnchorLaunchId(currentRun && launchId === currentRun.launchId ? null : launchId);
      setShared((prev) => ({
        ...prev,
        attrs: { ...prev.attrs, [dim]: [groupVal] },
      }));
    },
    [currentRun],
  );

  const handleOpenCase = useCallback(
    (
      item: EnrichedLeafItem,
      launchId: number,
      specificItemId?: number,
      navContext?: { navList: CaseNavEntry[]; rowDomId?: string },
    ) => {
      setInspectorNavList(navContext?.navList ?? []);
      setInspectorTarget({
        kind: 'case',
        launchId,
        itemId: specificItemId ?? item.itemId,
        baselineId: launchId === analysis?.launch.launchId ? analysis?.baseline?.launchId ?? null : undefined,
        rowDomId: navContext?.rowDomId,
      });
    },
    [analysis],
  );

  const handleOpenDiffCase = useCallback(
    (
      row: CompareDiffRow,
      baseLaunchId: number,
      candLaunchId: number,
      navContext?: { navList: CaseNavEntry[]; rowDomId?: string },
    ) => {
      const inspectItem = row.candItems[0] ?? row.baseItems[0];
      if (!inspectItem) return;
      const inspectLaunch = row.candItems.length > 0 ? candLaunchId : baseLaunchId;
      setInspectorNavList(navContext?.navList ?? []);
      setInspectorTarget({
        kind: 'case',
        launchId: inspectLaunch,
        itemId: inspectItem.itemId,
        baselineId: inspectLaunch === candLaunchId ? baseLaunchId : null,
        rowDomId: navContext?.rowDomId,
      });
    },
    [],
  );

  const handleOpenCaseById = useCallback(
    (launchId: number, itemId: number, navContext?: { navList: CaseNavEntry[]; rowDomId?: string }) => {
      setInspectorNavList(navContext?.navList ?? []);
      setInspectorTarget({ kind: 'case', launchId, itemId, rowDomId: navContext?.rowDomId });
    },
    [],
  );

  const handleNavigateCase = useCallback((entry: CaseNavEntry) => {
    setInspectorTarget({
      kind: 'case',
      launchId: entry.launchId,
      itemId: entry.itemId,
      baselineId: entry.baselineId,
      rowDomId: entry.rowDomId,
    });
  }, []);

  useEffect(() => {
    bindCurrentRoutePortfolioReturn(window.location.hash, activeProject);
  }, [routeProject, routeMode, routeParams, activeProject]);

  const activeCaseKey =
    inspectorTarget?.kind === 'case'
      ? `${inspectorTarget.launchId}:${inspectorTarget.itemId}`
      : mode === 'failures' && failuresView.kind === 'single'
        ? `${failuresView.active.launchId}:${failuresView.active.itemId}`
        : mode === 'failures' && failuresView.kind === 'dual'
          ? `${failuresView.pinned.launchId}:${failuresView.pinned.itemId}`
          : null;
  const activePortfolioReturn = getActivePortfolioReturn({ project: activeProject });
  const portfolioReturnHref = activePortfolioReturn?.hash ?? '#/';

  const dimensions = effectiveAnalysis?.dimensions ?? compareDto?.dimensions ?? stabilityDto?.dimensions ?? [];
  const hasLayerDim = dimensions.some((d) => d.key === 'layer');
  const hasPriorityDim = dimensions.some((d) => d.key === 'priority');
  const compareChangedCount = compareDto
    ? compareDto.rows.filter((r) => r.category !== 'unchanged_passed' && r.category !== 'unchanged_skipped').length
    : null;

  const handleCloseCrossLaunchSearch = useCallback(() => {
    setSearchModalOpen(false);
  }, []);

  return (
    <>
    <div ref={pjRootRef} className="pj-root" data-density={viewPrefs.tableDensity}>
      <a
        href="#pj-main"
        className="skip-link"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById('pj-main')?.focus();
        }}
      >
        {t('nav.skip')}
      </a>

      <ProjectChrome
        project={activeProject ?? '—'}
        knownProjects={knownProjects}
        overview={overview}
        mode={mode}
        onModeChange={handleModeChangeSafely}
        onProjectSwitch={switchProjectSafely}
        scopes={overview?.scopes ?? []}
        scopeId={activeScope?.id ?? ''}
        onScopeChange={(nextScope) => {
          purgeCaseWorkspace();
          requestedScopeRef.current = '';
          requestedDiagRef.current = null;
          requestedAnchorRef.current = null;
          setUnavailableScopeTarget(null);
          setUnavailableAnchor(null);
          setFocusedDiagLaunchId(null);
          setScopeId(nextScope);
          setAnchorLaunchId(null);
          setBrushRange(null);
          setAnalysis(null);
          setHistoryMatrix(null);
          setStabilityDto(null);
        }}
        windowOpt={windowOpt}
        onWindowChange={(w) => {
          setWindowOpt(w);
          setBrushRange(null);
        }}
        dimensions={dimensions}
        groupBy={groupBy || effectiveAnalysis?.defaultGroupBy || '__SUITE__'}
        onGroupByChange={setGroupBy}
        shared={shared}
        onSearchChange={(q) => setShared((prev) => ({ ...prev, q }))}
        onRemoveSharedAttr={handleToggleSharedAttr}
        onClearShared={handleClearShared}
        anchorLaunchId={anchorRun?.launchId ?? null}
        currentLaunchId={currentRun?.launchId ?? null}
        onClearAnchor={() => {
          purgeCaseWorkspace();
          requestedAnchorRef.current = null;
          setUnavailableAnchor(null);
          setAnchorLaunchId(null);
        }}
        brushRange={brushRange}
        onClearBrush={() => setBrushRange(null)}
        failuresLocal={failuresLocal}
        compareCandId={compareState.candId}
        viewPrefs={viewPrefs}
        onViewPrefsChange={handleViewPrefsChange}
        hasExternalIssues={Boolean(effectiveAnalysis?.hasExternalIssues)}
        hasLayerDim={hasLayerDim}
        hasPriorityDim={hasPriorityDim}
        failCount={anchorRun ? anchorRun.counts.failed : null}
        compareChangedCount={compareChangedCount}
        diagCount={sliced.diagnostics.length + sliced.slicedGaps.length}
        refreshing={overviewLoading || analysisLoading}
        onRefresh={handleRefreshAll}
        theme={theme}
        onToggleTheme={onToggleTheme}
        searchInputRef={searchInputRef}
        crossLaunchSearchEnabled={crossLaunchSearchEnabled}
        onOpenCrossLaunchSearch={crossLaunchSearchEnabled ? handleOpenCrossLaunchSearch : undefined}
      />

      <main className="pj-shell pj-main" id="pj-main" tabIndex={-1}>
        {authError ? (
          <section className="auth-card" role="region" aria-labelledby="pj-auth-title">
            <h1 id="pj-auth-title">{t('auth.title')}</h1>
            <p>{t(authError.reason === 'unauthorized' ? 'auth.expired' : 'auth.signedOut')}</p>
            <div className="auth-card__actions">
              <a className="btn btn--primary" href={authError.loginUrl} onClick={() => prepareRpLoginReturn()}>
                {t('auth.signIn')}
              </a>
              <button type="button" className="btn" onClick={handleRefreshAll}>
                {t('error.retry')}
              </button>
            </div>
          </section>
        ) : forbiddenError ? (
          <section className="auth-card" role="region" aria-labelledby="pj-forbidden-title">
            <h1 id="pj-forbidden-title">{t('pj.auth.forbiddenTitle')}</h1>
            <p>{forbiddenError}</p>
            <div className="auth-card__actions">
              <a className="btn btn--primary" href="#/">
                {t('pj.nav.backPortfolio')}
              </a>
              <button type="button" className="btn" onClick={handleRefreshAll}>
                {t('error.retry')}
              </button>
            </div>
          </section>
        ) : overviewError && !overview ? (
          <div className="pj-notice danger" role="alert">
            <span>{overviewError}</span>
            <button type="button" className="btn btn--sm" onClick={handleRefreshAll}>
              {t('error.retry')}
            </button>
          </div>
        ) : unavailableScopeTarget && overview ? (
          <section className="pj-panel pj-unavailable-scope" role="alert" data-testid="unavailable-scope-banner">
            <div className="pj-panel-head">
              <div>
                <span className="pj-eyebrow muted">{t('pj.scope.unavailableEyebrow')}</span>
                <h2>{t('pj.scope.unavailableTitle', { target: unavailableScopeTarget.replace(/^stream:/, '') })}</h2>
              </div>
              <a
                className="btn btn--sm"
                href={portfolioReturnHref}
                onClick={(e) => {
                  if (!shouldCaptureNavigationClick(e)) return;
                  if (activePortfolioReturn) {
                    armPortfolioReturnRestore({ navId: activePortfolioReturn.navId, project: activeProject });
                  }
                }}
              >
                {t('pj.nav.backPortfolio')}
              </a>
            </div>
            <div style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 12 }}>
              <p className="pj-muted" style={{ fontSize: 13 }}>
                {t('pj.scope.unavailableBody', {
                  target: unavailableScopeTarget.replace(/^stream:/, ''),
                  project: overview.project,
                })}
              </p>
              {overview.scopes.length > 0 && (
                <div>
                  <div className="pj-ctx-label" style={{ marginBottom: 8 }}>
                    {t('pj.scope.chooseAvailable')}
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    {overview.scopes.map((sc) => (
                      <button
                        key={sc.id}
                        type="button"
                        className="btn btn--sm"
                        onClick={() => {
                          requestedScopeRef.current = '';
                          requestedDiagRef.current = null;
                          setUnavailableScopeTarget(null);
                          setScopeId(sc.id);
                          setAnchorLaunchId(null);
                          setBrushRange(null);
                          setAnalysis(null);
                        }}
                      >
                        {sc.label} ({sc.qualifiedCount})
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </section>
        ) : unavailableAnchor && overview && activeScope ? (
          <section className="pj-panel pj-unavailable-scope" role="alert" data-testid="unavailable-anchor-banner">
            <div className="pj-panel-head">
              <div>
                <span className="pj-eyebrow muted">{t('pj.anchor.unavailableEyebrow')}</span>
                <h2>{t('pj.anchor.unavailableTitle', { id: unavailableAnchor.requestedId })}</h2>
              </div>
              <a
                className="btn btn--sm"
                href={portfolioReturnHref}
                onClick={(e) => {
                  if (!shouldCaptureNavigationClick(e)) return;
                  if (activePortfolioReturn) {
                    armPortfolioReturnRestore({ navId: activePortfolioReturn.navId, project: activeProject });
                  }
                }}
              >
                {t('pj.nav.backPortfolio')}
              </a>
            </div>
            <div style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 12 }}>
              <p className="pj-muted" style={{ fontSize: 13 }}>
                {unavailableAnchor.reason === 'wrong_scope'
                  ? t('pj.anchor.unavailableWrongScope', {
                      id: unavailableAnchor.requestedId,
                      requestedScope: activeScope.label,
                      actualScope: unavailableAnchor.actualScopeLabel ?? '—',
                    })
                  : unavailableAnchor.reason === 'not_qualified'
                    ? t('pj.anchor.unavailableNotQualified', {
                        id: unavailableAnchor.requestedId,
                        status: unavailableAnchor.launchStatus ?? '—',
                      })
                    : t('pj.anchor.unavailableNotFound', {
                        id: unavailableAnchor.requestedId,
                        scope: activeScope.label,
                        project: overview.project,
                      })}
              </p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {unavailableAnchor.reason === 'not_qualified' && unavailableAnchor.diagnosticLaunch && (
                  <button
                    type="button"
                    className="btn btn--sm btn--primary"
                    onClick={() => setInspectorTarget({ kind: 'diagnostic', launch: unavailableAnchor.diagnosticLaunch! })}
                  >
                    {t('pj.anchor.inspectDiagnostic', { id: unavailableAnchor.requestedId })}
                  </button>
                )}
                {unavailableAnchor.reason === 'wrong_scope' && unavailableAnchor.actualScopeId && (
                  <button
                    type="button"
                    className="btn btn--sm btn--primary"
                    onClick={() => {
                      const nextSc = unavailableAnchor.actualScopeId!;
                      const reqId = unavailableAnchor.requestedId;
                      requestedScopeRef.current = nextSc;
                      requestedAnchorRef.current = reqId;
                      setScopeId(nextSc);
                      const recheck = validateRequestedAnchor({
                        requestedAnchorId: reqId,
                        activeScopeId: nextSc,
                        launches: overview.launches,
                        scopes: overview.scopes,
                      });
                      setUnavailableAnchor(recheck.unavailable);
                      setAnchorLaunchId(recheck.validLaunch ? recheck.validLaunch.launchId : reqId);
                    }}
                  >
                    {t('pj.anchor.openInActualScope', {
                      scope: unavailableAnchor.actualScopeLabel ?? unavailableAnchor.actualScopeId,
                    })}
                  </button>
                )}
                {currentRun && (
                  <button
                    type="button"
                    className="btn btn--sm"
                    data-testid="unavailable-anchor-open-latest"
                    onClick={() => {
                      requestedAnchorRef.current = null;
                      setUnavailableAnchor(null);
                      setAnchorLaunchId(null);
                    }}
                  >
                    {t('pj.anchor.openLatestQualified', { id: currentRun.launchId })}
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn--sm"
                  data-testid="unavailable-anchor-open-overview"
                  onClick={() => {
                    requestedAnchorRef.current = null;
                    setUnavailableAnchor(null);
                    setAnchorLaunchId(null);
                    setMode('overview');
                  }}
                >
                  {t('pj.mode.overview')}
                </button>
              </div>
            </div>
          </section>
        ) : !overview || !activeScope ? (
          <section className="pj-panel" aria-busy="true" aria-label={t('loading')}>
            <div className="pj-skel-rows">
              {Array.from({ length: 8 }, (_, i) => (
                <div key={i} className="pj-skel pj-skel-row" />
              ))}
            </div>
          </section>
        ) : (
          <ErrorBoundary resetKey={`${activeProject}:${mode}:${activeScope.id}`}>
            {mode === 'overview' && (
              <OverviewWorkspace
                overview={overview}
                scope={activeScope}
                governedParity={governedParity}
                currentRun={currentRun}
                currentBaseline={currentBaseline}
                anchorRun={anchorRun}
                qualifiedCohortAsc={scopeCohort.qualifiedAsc}
                windowQualifiedAsc={windowSliced.qualified}
                slicedQualifiedAsc={sliced.qualified}
                slicedDiagnostics={sliced.diagnostics}
                allScopeGaps={scopeCohort.allGaps}
                windowGaps={windowSliced.slicedGaps}
                slicedGaps={sliced.slicedGaps}
                windowOpt={windowOpt}
                onWindowChange={(w) => {
                  setWindowOpt(w);
                  setBrushRange(null);
                }}
                analysis={effectiveAnalysis}
                analysisLoading={analysisLoading}
                analysisError={analysisError}
                onRetryAnalysis={() => void loadAnalysis(true)}
                groupBy={groupBy || effectiveAnalysis?.defaultGroupBy || '__SUITE__'}
                shared={shared}
                onToggleSharedAttr={handleToggleSharedAttr}
                onClearSharedDim={handleClearSharedDim}
                brushRange={brushRange}
                onBrushChange={setBrushRange}
                onSelectAnchor={handleSelectAnchorSafely}
                onSelectHeatmapCell={handleSelectHeatmapCell}
                onComparePair={handleComparePair}
                onJumpFailures={(useCurrent) => {
                  purgeCaseWorkspace();
                  if (useCurrent) setAnchorLaunchId(null);
                  setFailuresLocal((prev) => ({ ...prev, failScope: 'failed' }));
                  setMode('failures');
                }}
                onJumpStability={() => handleModeChangeSafely('stability')}
                onOpenCase={handleOpenCase}
                activeCaseKey={activeCaseKey}
                onOpenDiagnostic={(launch) => setInspectorTarget({ kind: 'diagnostic', launch })}
                onOpenGap={(gap: ReportingGapInfo) => setInspectorTarget({ kind: 'gap', gap })}
                focusedDiagnosticLaunch={
                  focusedDiagLaunchId
                    ? overview.launches.find((l) => l.launchId === focusedDiagLaunchId) ?? null
                    : null
                }
                onClearFocusedDiagnostic={() => setFocusedDiagLaunchId(null)}
                viewPrefs={viewPrefs}
                onToggleHeatmapValues={(show) => handleViewPrefsChange({ ...viewPrefs, showHeatmapValues: show })}
                compView={compView}
                onCompViewChange={setCompView}
                historyMatrix={historyMatrix}
                historyLoading={historyLoading}
                historyProgress={historyProgress}
                historyError={historyError}
                historyCanceled={historyCanceled}
                onCancelHistory={() => hmAbortRef.current?.abort()}
                onRetryHistory={() => void loadHistoryMatrix(true)}
                historyDepth={historyDepth}
                onHistoryDepthChange={setHistoryDepth}
              />
            )}

            {mode === 'failures' && (
              <FailuresWorkspace
                overview={overview}
                currentRun={currentRun}
                anchorRun={anchorRun}
                analysis={effectiveAnalysis}
                loading={analysisLoading}
                error={analysisError}
                onRetry={() => void loadAnalysis(true)}
                groupBy={groupBy || effectiveAnalysis?.defaultGroupBy || '__SUITE__'}
                shared={shared}
                local={failuresLocal}
                onLocalChange={setFailuresLocal}
                onToggleSharedAttr={handleToggleSharedAttr}
                onClearAnchor={() => {
                  purgeCaseWorkspace();
                  requestedAnchorRef.current = null;
                  setUnavailableAnchor(null);
                  setAnchorLaunchId(null);
                }}
                onOpenCase={handleOpenCase}
                activeCaseKey={activeCaseKey}
                viewPrefs={viewPrefs}
                crossLaunchSearchEnabled={crossLaunchSearchEnabled}
                onOpenCrossLaunchSearch={crossLaunchSearchEnabled ? handleOpenCrossLaunchSearch : undefined}
                failuresView={failuresView}
                singlePane={singlePane}
                pinnedPane={pinnedPane}
                comparePane={comparePane}
                onEnterSingleCase={handleEnterSingleCase}
                onEnterDualCase={handleEnterDualCase}
                onUpdateDualPinned={(next) =>
                  setFailuresView((prev) => (prev.kind === 'dual' ? { ...prev, pinned: next } : prev))
                }
                onUpdateDualCompare={(next) =>
                  setFailuresView((prev) => (prev.kind === 'dual' ? { ...prev, compare: next } : prev))
                }
                onSwapDualSides={handleSwapDualSides}
                onExitDualToSingle={handleExitDualToSingle}
                onBackToFailuresList={handleBackToFailuresList}
                onRetrySingleEvidence={() => {
                  if (failuresView.kind === 'single') {
                    void loadPaneEvidence('single', failuresView.active, true);
                  }
                }}
                onCancelSingleEvidence={() => {
                  singleAbortRef.current?.abort();
                  handleBackToFailuresList();
                }}
                onRetryPinnedEvidence={() => {
                  if (failuresView.kind === 'dual') {
                    void loadPaneEvidence('pinned', failuresView.pinned, true);
                  }
                }}
                onCancelPinnedEvidence={() => pinnedAbortRef.current?.abort()}
                onRetryCompareEvidence={() => {
                  if (failuresView.kind === 'dual' && failuresView.compare) {
                    void loadPaneEvidence('compare', failuresView.compare, true);
                  }
                }}
                onCancelCompareEvidence={() => compareAbortRef.current?.abort()}
                onFullComparePairFromCase={handleFullComparePairFromCase}
                onClearAllFilters={handleClearAllFailuresFilters}
                page={failuresPage}
                onPageChange={setFailuresPage}
                pageSize={failuresPageSize}
                onPageSizeChange={setFailuresPageSize}
              />
            )}

            {mode === 'compare' && (
              <CompareWorkspace
                overview={overview}
                activeScope={activeScope}
                scopes={overview.scopes}
                compareState={compareState}
                onCompareStateChange={(patch) => {
                  if (patch.baseId !== undefined || patch.candId !== undefined) {
                    setCompareOrigin(null);
                  }
                  setCompareState((prev) => ({ ...prev, ...patch }));
                }}
                onSelectPairWithScope={handleComparePair}
                compareDto={compareDto}
                loading={compareLoading}
                error={compareError}
                onRetry={() => void loadCompare(true)}
                groupBy={groupBy || analysis?.defaultGroupBy || '__SUITE__'}
                shared={shared}
                onOpenDiffCase={handleOpenDiffCase}
                activeCaseKey={activeCaseKey}
                originContext={compareOrigin}
                onReturnToOriginCase={handleReturnFromCompareToCase}
              />
            )}

            {mode === 'stability' && (
              <StabilityWorkspace
                overview={overview}
                anchorRun={anchorRun}
                slicedDiagnostics={sliced.diagnostics}
                slicedGaps={sliced.slicedGaps}
                stabilityDto={stabilityDto}
                loading={stabilityLoading}
                progress={stabilityProgress}
                error={stabilityError}
                canceled={stabilityCanceled}
                depth={stabilityDepth}
                onDepthChange={setStabilityDepth}
                onCancel={() => stAbortRef.current?.abort()}
                onRetry={() => void loadStability(true)}
                groupBy={groupBy || analysis?.defaultGroupBy || '__SUITE__'}
                shared={shared}
                onSelectAnchor={handleSelectAnchorSafely}
                onOpenCaseById={handleOpenCaseById}
                activeCaseKey={activeCaseKey}
                onOpenDiagnostic={(launch) => setInspectorTarget({ kind: 'diagnostic', launch })}
                onOpenGap={(gap) => setInspectorTarget({ kind: 'gap', gap })}
              />
            )}

            <EvidenceInspector
              target={inspectorTarget}
              overview={overview}
              evidence={evidenceDto}
              loading={evidenceLoading}
              error={evidenceError}
              currentBaselineId={currentBaseline?.launchId ?? currentRun?.launchId ?? null}
              onClose={() => setInspectorTarget(null)}
              onRetryEvidence={() => {
                if (inspectorTarget?.kind === 'case') void loadEvidence(inspectorTarget);
              }}
              onComparePair={handleComparePair}
              navList={inspectorNavList}
              onNavigateCase={handleNavigateCase}
            />
          </ErrorBoundary>
        )}
      </main>

      <footer className="footer">
        <span>{t('footer.live', { version: overview?.rpVersion ?? '5.15.6' })}</span>
        <span>{t('pj.footer.note')}</span>
      </footer>
    </div>

    {crossLaunchSearchEnabled && searchModalOpen && overview && activeProject && (
      <ErrorBoundary resetKey={`fte:${activeProject}:${searchModalKey}`}>
        <Suspense fallback={null}>
          <ExecutionSearchModal
            key={`${activeProject}:${searchModalKey}`}
            project={activeProject}
            overview={overview}
            dashboardContext={{
              project: activeProject,
              mode,
              scopeLabel: activeScope?.label ?? '',
              anchorLaunchId: anchorRun?.launchId ?? null,
              baselineLaunchId: anchorBaseline?.launchId ?? null,
              shared,
            }}
            tableDensity={viewPrefs.tableDensity}
            initialQueryText={searchSeedQuery}
            restoreFocusEl={searchTriggerElRef.current}
            backgroundRootRef={pjRootRef}
            onClose={handleCloseCrossLaunchSearch}
            onFatalAuthError={handleSearchFatalAuth}
          />
        </Suspense>
      </ErrorBoundary>
    )}
    </>
  );
}
