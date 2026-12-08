/**
 * V3 Cross-Launch Test Execution Search Modal (Lazy-Loaded Production Component).
 *
 * Strictly read-only overlay preserving 100% of underlying Project Dashboard context
 * (`project`, `mode`, `scopeId`, `anchorLaunchId`, `anchorBaseline`, `shared.q`, `shared.attrs`).
 *
 * Implements:
 * - Approved V3.2 Final layout & interaction contract (`FINAL-01`..`FINAL-08`)
 * - Decision 2: `rAF`-coalesced `ResizeObserver` on `.fte-canvas` with `40 px` hysteresis
 *   (`initial >= 1120`, `enter split >= 1140`, `drop overlay < 1100`)
 * - `UX-POLISH-01`: Adaptive evidence density (`compact | rich | expand`) via `SearchEvidencePane`
 * - Strict auth & project-switch isolation (`401`/`403 project_forbidden` wipe & delegate;
 *   `403 item_forbidden` / `404 target_*` stay inline without wiping results or substituting)
 * - In-memory opaque-cursor pagination (`Previous` instant from session cache, `Next` via `nextCursor`)
 * - Accessible `role="dialog"`, `aria-modal="true"`, `inert` + `aria-hidden` on `.pj-root`,
 *   Tab/Shift+Tab focus trap, layered `Esc`, and exact trigger focus restoration on close.
 *
 * Production component: contains zero simulator scaffolding, mock datasets, placeholder URLs, or debug globals.
 */
import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { createPortal } from 'react-dom';
import type { DefectSubtypeInfo, ProjectOverviewDto } from '../../domain/projectTypes';
import type {
  ExecutionSearchItemDto,
  ExecutionSearchResponseDto,
  SearchableItemStatus,
  SearchWarningCode,
} from '../../domain/searchTypes';
import type { ProjectMode } from '../../state/route';
import { launchUrl, testItemUrl } from '../../data/rpLinks';
import { localeInfo } from '../../i18n/intl';
import { useI18n } from '../../i18n/provider';
import { t } from '../../i18n/t';
import { Icon } from '../../components/primitives';
import {
  describeSharedFilters,
  fmtCount,
  fmtDurationMs,
  fmtShortDateTime,
  PAGE_SIZE_OPTIONS,
  type SharedFilters,
  type TableDensity,
} from '../state';
import {
  ALL_SEARCHABLE_STATUSES,
  areSearchDraftsEqual,
  buildContinuationQueryParams,
  buildDiffChips,
  buildSearchQueryParams,
  classifyZeroMatchCoverage,
  cloneSearchDraft,
  computeNextLayoutMode,
  createEmptySearchDraft,
  DUAL_TAGS_MIN,
  formatTagParts,
  getActiveLaunchOrKey,
  groupDiffChips,
  isItemBudgetTruncated,
  isItemLevelUnavailableError,
  isSearchCoverageCapped,
  MAX_IATTR,
  MAX_LATTR,
  rankSemanticTags,
  truncateTooltip,
  validateAddCaseTag,
  validateAddLaunchTag,
  validateSearchDraft,
  type AdaptiveSplitMode,
  type DiffChipItem,
  type GroupedChipToken,
  type ScopeTagRanking,
  type SearchDraftQuery,
  type SearchDraftWindow,
  type SearchLayoutMode,
  type SearchPageSize,
} from '../searchLogic';
import {
  fetchProjectSearchFacets,
  fetchSearchPreviewEvidence,
  isAbortLikeError,
  readSearchBearerToken,
  SearchApiError,
  searchProjectExecutions,
} from '../searchApi';
import {
  formatSearchItemError,
  SearchEvidencePane,
  type ActiveSearchDetail,
  type InspectorStepErrorState,
} from './SearchEvidencePane';
import '../../styles/search.css';

export interface DashboardContextSnapshot {
  project: string;
  mode: ProjectMode;
  scopeLabel: string;
  anchorLaunchId: number | null;
  baselineLaunchId: number | null;
  shared: SharedFilters;
}

export interface ExecutionSearchModalProps {
  project: string;
  overview: ProjectOverviewDto;
  dashboardContext: DashboardContextSnapshot;
  tableDensity: TableDensity;
  initialQueryText?: string;
  restoreFocusEl?: HTMLElement | null;
  backgroundRootRef?: React.RefObject<HTMLElement>;
  onClose: () => void;
  onFatalAuthError: (err: SearchApiError) => void;
}

type ActivePopover = null | 'context' | 'status' | 'window' | 'lattr' | 'iattr' | 'chips';

interface SearchBannerState {
  tone: 'info' | 'warn' | 'danger';
  kind:
    | 'busy_429'
    | 'anchor_modified'
    | 'anchor_deleted'
    | 'session_refresh'
    | 'timeout'
    | 'unavailable'
    | 'feature_disabled'
    | 'cancelled'
    | 'generic';
  code?: string;
  message: string;
  canOptInBoundedFallback?: boolean;
  retryAtMs?: number;
  lastAction?: {
    kind: 'fresh' | 'next_page';
    draft: SearchDraftQuery;
    pageSize: SearchPageSize;
    fallbackMode: 'auto' | 'bounded_path_d';
    cursor?: string;
    page?: number;
  };
}

interface FacetSuggestState {
  kind: 'keys' | 'values';
  key: string | null;
  items: string[];
  loading: boolean;
  unavailable: boolean;
}

const WINDOW_CHOICES: readonly SearchDraftWindow[] = [
  '14d_auto',
  '24h',
  '7d',
  '14d',
  '30d',
  '90d',
  'custom',
];

const FALLBACK_DEFECT_SUBTYPES: readonly DefectSubtypeInfo[] = [
  { locator: 'ti001', typeRef: 'TO_INVESTIGATE', shortName: 'TI', longName: 'To Investigate', color: '#ffb74d' },
  { locator: 'pb001', typeRef: 'PRODUCT_BUG', shortName: 'PB', longName: 'Product Bug', color: '#e53935' },
  { locator: 'ab001', typeRef: 'AUTOMATION_BUG', shortName: 'AB', longName: 'Automation Bug', color: '#f7d63e' },
  { locator: 'si001', typeRef: 'SYSTEM_ISSUE', shortName: 'SI', longName: 'System Issue', color: '#0274d1' },
];

const GATED_SORT_KEYS = [
  'startTime_asc',
  'name_asc',
  'name_desc',
  'status_asc',
  'status_desc',
] as const;

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

function LockIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3.5" y="7" width="9" height="6.5" rx="1.5" />
      <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
    </svg>
  );
}

function WarnIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M8 2.2 14.2 13H1.8L8 2.2Z" />
      <path d="M8 6.3v3.2M8 11.4v.01" />
    </svg>
  );
}

function formatExclusionBadge(reason: ExecutionSearchItemDto['navigation']['exclusionReason']): {
  label: string;
  cls: string;
} | null {
  switch (reason) {
    case 'interrupted':
      return { label: t('search.row.excl.interrupted'), cls: 'fte-meta-badge interrupted' };
    case 'adhoc':
      return { label: t('search.row.excl.adhoc'), cls: 'fte-meta-badge excl' };
    case 'unmatched_stream':
      return { label: t('search.row.excl.unmatched'), cls: 'fte-meta-badge excl' };
    case 'outside_overview_window':
      return { label: t('search.row.excl.outside'), cls: 'fte-meta-badge excl' };
    case 'excluded_by_policy':
      return { label: t('search.row.excl.excluded'), cls: 'fte-meta-badge excl' };
    case 'zero_cases':
      return { label: t('search.row.excl.zero'), cls: 'fte-meta-badge excl' };
    default:
      return null;
  }
}

function formatWarningMessage(code: SearchWarningCode): string | null {
  switch (code) {
    case 'skipped_auto_ti_included':
      return t('search.banner.warn.skippedAutoTi');
    case 'result_set_changed_during_paging':
      return t('search.banner.warn.drift');
    case 'empty_slice_more_available':
      return t('search.banner.warn.emptySlice');
    case 'partial_launch_failure_order_gap':
      return t('search.banner.warn.orderGap');
    case 'horizon_boundary_tie_ambiguous':
      return t('search.banner.warn.horizon');
    case 'iattr_post_filter_active':
      return t('search.banner.warn.iattrPost');
    case 'test_case_id_hash_guard_active':
      return t('search.banner.warn.tcidGuard');
    default:
      return null;
  }
}

function renderTagText(raw: string) {
  const parts = formatTagParts(raw);
  if (parts.isBare || !parts.key) return <>{parts.value}</>;
  return (
    <>
      {parts.key}:<b>{parts.value}</b>
    </>
  );
}

function rowKeyOf(launchId: number, itemId: number): string {
  return `${launchId}:${itemId}`;
}

export function ExecutionSearchModal(props: ExecutionSearchModalProps) {
  const {
    project,
    overview,
    dashboardContext,
    tableDensity,
    initialQueryText = '',
    restoreFocusEl,
    backgroundRootRef,
    onClose,
    onFatalAuthError,
  } = props;

  const { locale } = useI18n();
  const dateFmt = localeInfo(locale).format;
  const facetsEnabled =
    (overview.features?.crossLaunchFacetsEnabled ??
      overview.capabilities?.crossLaunchFacetsEnabled) !== false;

  // Query & Draft State (strictly isolated from Project Dashboard state!)
  const [draft, setDraft] = useState<SearchDraftQuery>(() =>
    createEmptySearchDraft(initialQueryText),
  );
  const [applied, setApplied] = useState<SearchDraftQuery | null>(null);
  const [fallbackMode, setFallbackMode] = useState<'auto' | 'bounded_path_d'>('auto');
  const [pageSize, setPageSize] = useState<SearchPageSize>(50);
  const [page, setPage] = useState(1);
  const [currentResult, setCurrentResult] = useState<ExecutionSearchResponseDto | null>(null);
  const [cachedPageNumbers, setCachedPageNumbers] = useState<number[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [banner, setBanner] = useState<SearchBannerState | null>(null);
  const [busySecondsLeft, setBusySecondsLeft] = useState(0);

  // Popover & Tag input state
  const [activePopover, setActivePopover] = useState<ActivePopover>(null);
  const [lattrInput, setLattrInput] = useState('');
  const [iattrInput, setIattrInput] = useState('');
  const [lattrError, setLattrError] = useState<string | null>(null);
  const [iattrError, setIattrError] = useState<string | null>(null);
  const [openSuggestScope, setOpenSuggestScope] = useState<'launch' | 'case' | null>(null);
  const [suggestState, setSuggestState] = useState<FacetSuggestState>({
    kind: 'keys',
    key: null,
    items: [],
    loading: false,
    unavailable: false,
  });

  // Detail Preview & Return Restoration State
  const [activeDetail, setActiveDetail] = useState<ActiveSearchDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailSkipping, setDetailSkipping] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [rowErrors, setRowErrors] = useState<Map<string, string>>(() => new Map());
  const [stepError, setStepError] = useState<InspectorStepErrorState | null>(null);
  const [returningRowKey, setReturningRowKey] = useState<string | null>(null);

  // Decision 2: Adaptive Split View container measurement (`40 px` hysteresis)
  const [canvasWidth, setCanvasWidth] = useState<number>(() => {
    if (typeof window === 'undefined') return 1280;
    return Math.min(Math.round(window.innerWidth * 0.965), 1680) - 2;
  });
  const [adaptiveMode, setAdaptiveMode] = useState<AdaptiveSplitMode>(() => {
    if (typeof window === 'undefined') return 'split';
    const est = Math.min(Math.round(window.innerWidth * 0.965), 1680) - 2;
    return computeNextLayoutMode(null, est);
  });

  // Refs for cancellation, sequence safety (`DEV-V32-03`), page cache, scroll & focus
  const sheetRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const queryInputRef = useRef<HTMLInputElement>(null);
  const tableScrollRef = useRef<HTMLDivElement>(null);
  const chipsZoneRef = useRef<HTMLDivElement>(null);
  const chipsTrackRef = useRef<HTMLDivElement>(null);
  const chipMoreWrapRef = useRef<HTMLDivElement>(null);
  const chipMoreBtnRef = useRef<HTMLButtonElement>(null);
  const lattrInputRef = useRef<HTMLInputElement>(null);
  const iattrInputRef = useRef<HTMLInputElement>(null);
  const mismatchBannerRef = useRef<HTMLDivElement>(null);
  const inspTitleRef = useRef<HTMLHeadingElement>(null);

  const projectRef = useRef(project);
  projectRef.current = project;
  const pageCacheRef = useRef<Map<number, ExecutionSearchResponseDto>>(new Map());
  const searchAbortRef = useRef<AbortController | null>(null);
  const detailAbortRef = useRef<AbortController | null>(null);
  const facetAbortRef = useRef<AbortController | null>(null);
  const searchSeqRef = useRef(0);
  const detailSeqRef = useRef(0);
  const facetSeqRef = useRef(0);
  const savedBrowseScrollTopRef = useRef(0);
  const lastOpenedRowRef = useRef<{ launchId: number; itemId: number } | null>(null);
  const pointerDownPosRef = useRef<{ x: number; y: number } | null>(null);
  const lastDragEndMsRef = useRef(0);
  const returnTimerRef = useRef<number | null>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(restoreFocusEl ?? null);
  const pendingFocusRestoreRowRef = useRef<string | null>(null);
  const lastScrolledStepErrKeyRef = useRef<string | null>(null);
  const prevLayoutModeRef = useRef<SearchLayoutMode>('browse');

  const layoutMode: SearchLayoutMode = useMemo(() => {
    if (!activeDetail && !detailLoading) return 'browse';
    if (isExpanded) return 'expand';
    return adaptiveMode;
  }, [activeDetail, detailLoading, isExpanded, adaptiveMode]);

  const defectOptions = useMemo(() => {
    const entries = Object.values(overview.defectSubtypes ?? {});
    if (entries.length === 0) return [...FALLBACK_DEFECT_SUBTYPES];
    const order: Record<string, number> = {
      TO_INVESTIGATE: 0,
      PRODUCT_BUG: 1,
      AUTOMATION_BUG: 2,
      SYSTEM_ISSUE: 3,
      NO_DEFECT: 4,
    };
    return [...entries].sort(
      (a, b) =>
        (order[a.typeRef] ?? 9) - (order[b.typeRef] ?? 9) ||
        a.shortName.localeCompare(b.shortName) ||
        a.locator.localeCompare(b.locator),
    );
  }, [overview.defectSubtypes]);

  const defectMap = useMemo(() => {
    const m = new Map<string, DefectSubtypeInfo>();
    for (const d of defectOptions) m.set(d.locator, d);
    return m;
  }, [defectOptions]);

  const abortAllSearchRequests = useCallback(() => {
    searchAbortRef.current?.abort();
    searchAbortRef.current = null;
    detailAbortRef.current?.abort();
    detailAbortRef.current = null;
    facetAbortRef.current?.abort();
    facetAbortRef.current = null;
  }, []);

  const wipeAllLocalSearchState = useCallback(() => {
    abortAllSearchRequests();
    searchSeqRef.current += 1;
    detailSeqRef.current += 1;
    facetSeqRef.current += 1;
    pageCacheRef.current.clear();
    setCachedPageNumbers([]);
    setCurrentResult(null);
    setApplied(null);
    setFallbackMode('auto');
    setPage(1);
    setSearchLoading(false);
    setValidationError(null);
    setBanner(null);
    setBusySecondsLeft(0);
    setActiveDetail(null);
    setDetailLoading(false);
    setDetailSkipping(false);
    setIsExpanded(false);
    setRowErrors(new Map());
    setStepError(null);
    setActivePopover(null);
    setOpenSuggestScope(null);
    setLattrInput('');
    setIattrInput('');
    setLattrError(null);
    setIattrError(null);
    savedBrowseScrollTopRef.current = 0;
    lastOpenedRowRef.current = null;
  }, [abortAllSearchRequests]);

  // Immediately wipe and abort if `project` changes while mounted
  const mountedProjectRef = useRef(project);
  useEffect(() => {
    if (mountedProjectRef.current !== project) {
      mountedProjectRef.current = project;
      wipeAllLocalSearchState();
      setDraft(createEmptySearchDraft(''));
    }
  }, [project, wipeAllLocalSearchState]);

  // Apply `inert` + `aria-hidden="true"` to background `.pj-root` on mount;
  // strictly clean up on unmount BEFORE restoring focus to trigger element!
  useEffect(() => {
    const bgEl =
      backgroundRootRef?.current ??
      (document.querySelector('.pj-root') as HTMLElement | null);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    if (bgEl) {
      bgEl.setAttribute('inert', '');
      bgEl.setAttribute('aria-hidden', 'true');
    }

    const focusTimer = window.setTimeout(() => {
      queryInputRef.current?.focus({ preventScroll: true });
    }, 10);

    return () => {
      window.clearTimeout(focusTimer);
      if (returnTimerRef.current !== null) window.clearTimeout(returnTimerRef.current);
      abortAllSearchRequests();
      pageCacheRef.current.clear();
      document.body.style.overflow = prevOverflow;
      if (bgEl) {
        bgEl.removeAttribute('inert');
        bgEl.removeAttribute('aria-hidden');
      }
      const prevEl = restoreFocusRef.current;
      if (prevEl && prevEl !== document.body && document.contains(prevEl)) {
        prevEl.focus({ preventScroll: true });
      }
    };
  }, [abortAllSearchRequests, backgroundRootRef]);

  // Decision 2: Observe `.fte-canvas` width via rAF-coalesced ResizeObserver with 40 px hysteresis
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const initW = canvas.getBoundingClientRect().width;
    if (initW > 0) {
      setCanvasWidth(Math.round(initW));
      setAdaptiveMode(computeNextLayoutMode(null, initW));
    }
    if (typeof ResizeObserver === 'undefined') return;
    let rafId = 0;
    let latestW = initW;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.width > 0) latestW = entry.contentRect.width;
      }
      window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        if (latestW <= 0) return;
        const rounded = Math.round(latestW);
        setCanvasWidth((prev) => (Math.abs(prev - rounded) >= 1 ? rounded : prev));
        setAdaptiveMode((prev) => computeNextLayoutMode(prev, latestW));
      });
    });
    ro.observe(canvas);
    return () => {
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, []);

  // Live 429 Retry-After countdown ticker
  useEffect(() => {
    if (banner?.kind !== 'busy_429' || !banner.retryAtMs) {
      setBusySecondsLeft(0);
      return;
    }
    const tick = () => {
      const rem = Math.max(0, Math.ceil((banner.retryAtMs! - Date.now()) / 1000));
      setBusySecondsLeft(rem);
    };
    tick();
    const id = window.setInterval(tick, 350);
    return () => window.clearInterval(id);
  }, [banner]);

  // Dismiss open popover on outside click inside modal
  useEffect(() => {
    if (!activePopover) return;
    const onDocMouseDown = (ev: MouseEvent) => {
      const target = ev.target instanceof HTMLElement ? ev.target : null;
      if (!target) return;
      if (target.closest('.fte-popover, [data-popover-trigger]')) return;
      setActivePopover(null);
      setOpenSuggestScope(null);
    };
    document.addEventListener('mousedown', onDocMouseDown);
    return () => document.removeEventListener('mousedown', onDocMouseDown);
  }, [activePopover]);

  // Clamp floating popovers strictly inside `.fte-sheet` bounds
  const clampOpenPopovers = useCallback(() => {
    const sheet = sheetRef.current;
    if (!sheet) return;
    const sr = sheet.getBoundingClientRect();
    const pops = sheet.querySelectorAll<HTMLElement>('.fte-popover');
    pops.forEach((pop) => {
      pop.style.marginLeft = '';
      pop.style.marginRight = '';
      const pr = pop.getBoundingClientRect();
      let shiftX = 0;
      if (pr.right > sr.right - 8) shiftX = sr.right - 8 - pr.right;
      if (pr.left + shiftX < sr.left + 8) shiftX = sr.left + 8 - pr.left;
      if (Math.abs(shiftX) >= 1) {
        if (pop.classList.contains('is-right')) {
          pop.style.marginRight = `${Math.round(-shiftX)}px`;
        } else {
          pop.style.marginLeft = `${Math.round(shiftX)}px`;
        }
      }
    });
  }, []);

  useLayoutEffect(() => {
    if (!activePopover) return;
    clampOpenPopovers();
  }, [activePopover, canvasWidth, clampOpenPopovers]);

  // Diff chips & FINAL-06 compound same-key Launch OR grouping
  const isDirty = useMemo(() => {
    if (!applied) return false;
    return !areSearchDraftsEqual(draft, applied);
  }, [draft, applied]);

  const formatWinShort = useCallback(
    (w: SearchDraftWindow, df: string, dt: string) => {
      if (w === 'custom' && df && dt) return `${df.slice(5)}→${dt.slice(5)}`;
      return t(`search.flt.win.${w}`);
    },
    [],
  );

  const rawDiffChips = useMemo(
    () =>
      buildDiffChips(draft, applied, {
        statusLabel: (s) => t(`search.st.${s}`),
        windowLabel: formatWinShort,
        launchNameLabel: (name) => t('search.flt.launchNameChip', { name }),
        includeInterruptedLabel: t('search.flt.includeInterrupted'),
        issueTypeLabel: (loc) => defectMap.get(loc)?.shortName ?? loc,
        hasRetriesLabel: t('search.flt.retriesChip'),
      }),
    [draft, applied, defectMap, formatWinShort, locale],
  );

  const groupedTokens = useMemo(
    () =>
      groupDiffChips(rawDiffChips, {
        statusLabel: t('search.flt.status'),
        issueTypeLabel: t('search.flt.defectShort'),
      }),
    [rawDiffChips, locale],
  );

  // DOM-measured overflowed-latched single-line chip tray with zero orphan AND separators
  const layoutChipTray = useCallback(() => {
    const zone = chipsZoneRef.current;
    const track = chipsTrackRef.current;
    const moreWrap = chipMoreWrapRef.current;
    const moreBtn = chipMoreBtnRef.current;
    if (!zone || !track || !moreWrap || !moreBtn) return;

    const units = Array.from(track.querySelectorAll<HTMLElement>('[data-chip-unit="1"]'));
    const seps = Array.from(track.querySelectorAll<HTMLElement>('[data-and-sep="1"]'));
    if (units.length === 0) {
      moreWrap.hidden = true;
      return;
    }

    units.forEach((el) => el.classList.remove('is-overflow-hidden'));
    seps.forEach((el) => el.classList.remove('is-overflow-hidden'));
    moreWrap.hidden = true;

    const zoneW = zone.clientWidth;
    if (zoneW <= 0) return;

    const gap = 3;
    const sepW = seps.length > 0 ? Math.ceil(seps[0].getBoundingClientRect().width) : 0;
    let totalW = 0;
    const widths = units.map((el, idx) => {
      const w = Math.ceil(el.getBoundingClientRect().width);
      totalW += w + (idx > 0 ? gap * 2 + sepW : 0);
      return w;
    });

    if (totalW <= zoneW) {
      if (activePopover === 'chips') {
        moreWrap.hidden = false;
        moreBtn.textContent = `${t('search.chips.more', { n: 0 })} ▾`;
        moreBtn.classList.remove('has-draft');
      }
      return;
    }

    moreWrap.hidden = false;
    moreBtn.textContent = `${t('search.chips.more', { n: units.length })} ▾`;
    const reserveW = Math.ceil(moreBtn.getBoundingClientRect().width) + 6;
    const availW = Math.max(0, zoneW - reserveW);

    let usedW = 0;
    let hiddenCount = 0;
    let hiddenHasDraft = false;
    let overflowed = false;

    units.forEach((el, idx) => {
      const w = widths[idx];
      const need = usedW === 0 ? w : usedW + gap * 2 + sepW + w;
      if (!overflowed && need <= availW) {
        usedW = need;
      } else {
        overflowed = true;
        el.classList.add('is-overflow-hidden');
        if (idx > 0 && seps[idx - 1]) {
          seps[idx - 1].classList.add('is-overflow-hidden');
        }
        hiddenCount += 1;
        const st = el.getAttribute('data-chip-state');
        if (st === 'add' || st === 'remove') hiddenHasDraft = true;
      }
    });

    moreBtn.textContent = `${t('search.chips.more', { n: hiddenCount })} ▾`;
    moreBtn.classList.toggle('has-draft', hiddenHasDraft);
  }, [activePopover, locale]);

  useLayoutEffect(() => {
    if (layoutMode === 'expand') return;
    layoutChipTray();
  }, [groupedTokens, canvasWidth, layoutMode, isDirty, layoutChipTray]);

  // Facets sample autocomplete (debounced, graceful fallback, strict abort)
  const triggerFacetFetch = useCallback(
    (scope: 'launch' | 'case', rawInput: string) => {
      if (!facetsEnabled) {
        setSuggestState({ kind: 'keys', key: null, items: [], loading: false, unavailable: true });
        return;
      }
      const colonIdx = rawInput.indexOf(':');
      const isValueMode = colonIdx > 0;
      const key = isValueMode ? rawInput.slice(0, colonIdx).trim() : null;
      const q = isValueMode ? rawInput.slice(colonIdx + 1).trim() : rawInput.trim();
      const source = scope === 'launch' ? 'launch' : 'item';

      // Avoid invalid comma/control queries to facets endpoint
      if (rawInput.includes(',') || /[\u0000-\u001F\u007F]/.test(rawInput)) {
        setSuggestState({ kind: isValueMode ? 'values' : 'keys', key, items: [], loading: false, unavailable: false });
        return;
      }

      const { token } = readSearchBearerToken();
      if (!token) {
        onFatalAuthError(
          new SearchApiError({ code: 'unauthorized', httpStatus: 401, message: 'Session required' }),
        );
        return;
      }

      facetAbortRef.current?.abort();
      const ctrl = new AbortController();
      facetAbortRef.current = ctrl;
      const seq = ++facetSeqRef.current;
      const reqProject = projectRef.current;

      setSuggestState((prev) => ({
        kind: isValueMode ? 'values' : 'keys',
        key,
        items: prev.key === key && prev.kind === (isValueMode ? 'values' : 'keys') ? prev.items : [],
        loading: true,
        unavailable: false,
      }));

      void (async () => {
        try {
          const dto = await fetchProjectSearchFacets(
            reqProject,
            { source, key, q, limit: 50 },
            token,
            ctrl.signal,
          );
          if (seq !== facetSeqRef.current || reqProject !== projectRef.current || ctrl.signal.aborted) {
            return;
          }
          if (!dto) {
            setSuggestState({
              kind: isValueMode ? 'values' : 'keys',
              key,
              items: [],
              loading: false,
              unavailable: true,
            });
            return;
          }
          const list = source === 'launch' ? dto.launch : dto.item;
          if (!list) {
            setSuggestState({
              kind: isValueMode ? 'values' : 'keys',
              key,
              items: [],
              loading: false,
              unavailable: dto.warnings.length > 0,
            });
            return;
          }
          setSuggestState({
            kind: list.kind,
            key: list.key,
            items: list.items,
            loading: false,
            unavailable: false,
          });
        } catch (err) {
          if (isAbortLikeError(err) || seq !== facetSeqRef.current) return;
          if (err instanceof SearchApiError && err.isFatalAuth) {
            wipeAllLocalSearchState();
            onFatalAuthError(err);
            return;
          }
          setSuggestState({
            kind: isValueMode ? 'values' : 'keys',
            key,
            items: [],
            loading: false,
            unavailable: true,
          });
        }
      })();
    },
    [facetsEnabled, onFatalAuthError, wipeAllLocalSearchState],
  );

  useEffect(() => {
    if (!openSuggestScope) {
      facetAbortRef.current?.abort();
      return;
    }
    const raw = openSuggestScope === 'launch' ? lattrInput : iattrInput;
    const timer = window.setTimeout(() => {
      triggerFacetFetch(openSuggestScope, raw);
    }, 160);
    return () => window.clearTimeout(timer);
  }, [openSuggestScope, lattrInput, iattrInput, triggerFacetFetch]);

  // ── Core Error Mapper for Search Requests ─────────────────────────────────
  const handleSearchRequestError = useCallback(
    (
      err: unknown,
      lastAction: SearchBannerState['lastAction'],
    ) => {
      if (isAbortLikeError(err)) return;
      if (err instanceof SearchApiError) {
        if (err.isFatalAuth) {
          wipeAllLocalSearchState();
          onFatalAuthError(err);
          return;
        }
        if (err.httpStatus === 400) {
          setValidationError(err.message);
          return;
        }
        const hasPrior = currentResult !== null;
        if (err.httpStatus === 429 || err.code === 'search_busy') {
          const secs = err.retryAfterSeconds ?? 3;
          setBanner({
            tone: 'warn',
            kind: 'busy_429',
            code: err.code,
            message: t(hasPrior ? 'search.banner.busyCountdown' : 'search.banner.busyCountdownEmpty', {
              seconds: secs,
            }),
            retryAtMs: Date.now() + secs * 1000,
            lastAction,
          });
          return;
        }
        if (err.code === 'anchor_filter_modified') {
          setBanner({
            tone: 'warn',
            kind: 'anchor_modified',
            code: err.code,
            message: t('search.banner.anchorModified'),
            canOptInBoundedFallback: err.canOptInBoundedFallback !== false,
            lastAction,
          });
          return;
        }
        if (err.code === 'anchor_filter_deleted') {
          setBanner({
            tone: 'warn',
            kind: 'anchor_deleted',
            code: err.code,
            message: t('search.banner.anchorDeleted'),
            canOptInBoundedFallback: err.canOptInBoundedFallback !== false,
            lastAction,
          });
          return;
        }
        if (
          err.code === 'anchor_filter_recreated' ||
          err.code === 'session_permission_changed' ||
          err.code === 'search_session_expired' ||
          err.httpStatus === 410
        ) {
          const msg =
            err.code === 'anchor_filter_recreated'
              ? t('search.banner.anchorRecreated')
              : err.code === 'session_permission_changed'
                ? t('search.banner.permChanged')
                : t('search.banner.sessionExpired');
          setBanner({
            tone: 'warn',
            kind: 'session_refresh',
            code: err.code,
            message: msg,
            lastAction,
          });
          return;
        }
        if (err.code === 'search_feature_disabled') {
          setBanner({
            tone: 'danger',
            kind: 'feature_disabled',
            code: err.code,
            message: t('search.banner.featureDisabled'),
          });
          return;
        }
        if (err.httpStatus === 504 || err.code === 'upstream_timeout') {
          setBanner({
            tone: 'danger',
            kind: 'timeout',
            code: err.code,
            message: t('search.banner.timeout'),
            lastAction,
          });
          return;
        }
        if (err.httpStatus === 502 || err.code === 'upstream_unavailable' || err.code === 'network') {
          setBanner({
            tone: 'danger',
            kind: 'unavailable',
            code: err.code,
            message: t(hasPrior ? 'search.banner.unavailable' : 'search.banner.unavailableEmpty'),
            lastAction,
          });
          return;
        }
        setBanner({
          tone: 'danger',
          kind: 'generic',
          code: err.code,
          message:
            err.message ||
            t(hasPrior ? 'search.banner.errorGeneric' : 'search.banner.errorGenericEmpty', {
              code: err.code,
            }),
          lastAction,
        });
        return;
      }
      setBanner({
        tone: 'danger',
        kind: 'generic',
        message: t(
          currentResult !== null ? 'search.banner.errorGeneric' : 'search.banner.errorGenericEmpty',
          { code: 'unknown' },
        ),
        lastAction,
      });
    },
    [currentResult, onFatalAuthError, wipeAllLocalSearchState],
  );

  // ── Execute Fresh Page 1 Search ───────────────────────────────────────────
  const executeFreshSearch = useCallback(
    async (
      targetDraft: SearchDraftQuery,
      opts?: {
        pageSize?: SearchPageSize;
        fallbackMode?: 'auto' | 'bounded_path_d';
        closePopover?: boolean;
      },
    ) => {
      const issue = validateSearchDraft(targetDraft);
      if (issue) {
        setValidationError(t(issue.messageKey, issue.params));
        return;
      }

      const { token } = readSearchBearerToken();
      if (!token) {
        wipeAllLocalSearchState();
        onFatalAuthError(
          new SearchApiError({ code: 'unauthorized', httpStatus: 401, message: 'Session required' }),
        );
        return;
      }

      const effPageSize = opts?.pageSize ?? pageSize;
      const effFallback = opts?.fallbackMode ?? 'auto';
      const committed = cloneSearchDraft(targetDraft);
      const params = buildSearchQueryParams(committed, {
        pageSize: effPageSize,
        fallbackMode: effFallback,
      });

      if (opts?.closePopover !== false) {
        setActivePopover(null);
        setOpenSuggestScope(null);
      }

      searchAbortRef.current?.abort();
      const ctrl = new AbortController();
      searchAbortRef.current = ctrl;
      const seq = ++searchSeqRef.current;
      const reqProject = projectRef.current;

      setValidationError(null);
      setBanner(null);
      setSearchLoading(true);

      const lastAction: SearchBannerState['lastAction'] = {
        kind: 'fresh',
        draft: committed,
        pageSize: effPageSize,
        fallbackMode: effFallback,
      };

      try {
        const dto = await searchProjectExecutions(reqProject, params, token, ctrl.signal);
        if (seq !== searchSeqRef.current || reqProject !== projectRef.current || ctrl.signal.aborted) {
          return;
        }
        // New session succeeded: abort any stale detail preview from old session and swap cache cleanly
        detailAbortRef.current?.abort();
        detailSeqRef.current += 1;
        pageCacheRef.current.clear();
        pageCacheRef.current.set(1, dto);
        setCachedPageNumbers([1]);
        setApplied(committed);
        setFallbackMode(effFallback);
        setPageSize(effPageSize);
        setPage(1);
        setCurrentResult(dto);
        setRowErrors(new Map());
        setStepError(null);
        setActiveDetail(null);
        setDetailLoading(false);
        setDetailSkipping(false);
        setIsExpanded(false);
        savedBrowseScrollTopRef.current = 0;
        if (tableScrollRef.current) tableScrollRef.current.scrollTop = 0;
      } catch (err) {
        if (seq !== searchSeqRef.current || reqProject !== projectRef.current) return;
        handleSearchRequestError(err, lastAction);
      } finally {
        if (seq === searchSeqRef.current && searchAbortRef.current === ctrl) {
          setSearchLoading(false);
        }
      }
    },
    [handleSearchRequestError, onFatalAuthError, pageSize, wipeAllLocalSearchState],
  );

  // ── Cursor-Aware Pagination (Instant cached Previous, opaque nextCursor Next) ─
  const goToPage = useCallback(
    async (targetPage: number) => {
      if (!currentResult || !applied || searchLoading) return;
      if (targetPage < 1 || targetPage === page) return;

      const cached = pageCacheRef.current.get(targetPage);
      if (cached) {
        detailAbortRef.current?.abort();
        detailSeqRef.current += 1;
        setPage(targetPage);
        setCurrentResult(cached);
        setActiveDetail(null);
        setDetailLoading(false);
        setDetailSkipping(false);
        setIsExpanded(false);
        setStepError(null);
        setBanner(null);
        savedBrowseScrollTopRef.current = 0;
        if (tableScrollRef.current) tableScrollRef.current.scrollTop = 0;
        return;
      }

      if (targetPage !== page + 1 || !currentResult.pagination.hasNext || !currentResult.pagination.nextCursor) {
        return;
      }

      const { token } = readSearchBearerToken();
      if (!token) {
        wipeAllLocalSearchState();
        onFatalAuthError(
          new SearchApiError({ code: 'unauthorized', httpStatus: 401, message: 'Session required' }),
        );
        return;
      }

      const cursor = currentResult.pagination.nextCursor;
      const params = buildContinuationQueryParams(cursor, targetPage);

      searchAbortRef.current?.abort();
      const ctrl = new AbortController();
      searchAbortRef.current = ctrl;
      const seq = ++searchSeqRef.current;
      const reqProject = projectRef.current;

      setBanner(null);
      setSearchLoading(true);

      const lastAction: SearchBannerState['lastAction'] = {
        kind: 'next_page',
        draft: applied,
        pageSize,
        fallbackMode,
        cursor,
        page: targetPage,
      };

      try {
        const dto = await searchProjectExecutions(reqProject, params, token, ctrl.signal);
        if (seq !== searchSeqRef.current || reqProject !== projectRef.current || ctrl.signal.aborted) {
          return;
        }
        detailAbortRef.current?.abort();
        detailSeqRef.current += 1;
        pageCacheRef.current.set(dto.pagination.page, dto);
        setCachedPageNumbers([...pageCacheRef.current.keys()].sort((a, b) => a - b));
        setPage(dto.pagination.page);
        setCurrentResult(dto);
        setActiveDetail(null);
        setDetailLoading(false);
        setDetailSkipping(false);
        setIsExpanded(false);
        setStepError(null);
        savedBrowseScrollTopRef.current = 0;
        if (tableScrollRef.current) tableScrollRef.current.scrollTop = 0;
      } catch (err) {
        if (seq !== searchSeqRef.current || reqProject !== projectRef.current) return;
        handleSearchRequestError(err, lastAction);
      } finally {
        if (seq === searchSeqRef.current && searchAbortRef.current === ctrl) {
          setSearchLoading(false);
        }
      }
    },
    [
      applied,
      currentResult,
      fallbackMode,
      handleSearchRequestError,
      onFatalAuthError,
      page,
      pageSize,
      searchLoading,
      wipeAllLocalSearchState,
    ],
  );

  const handleSubmitSearch = useCallback(() => {
    if (!searchLoading) void executeFreshSearch(draft);
  }, [draft, executeFreshSearch, searchLoading]);

  const handleCancelSearch = useCallback(
    (ev?: ReactMouseEvent<HTMLButtonElement>) => {
      ev?.preventDefault();
      ev?.stopPropagation();
      if (!searchLoading) return;
      searchAbortRef.current?.abort();
      searchAbortRef.current = null;
      searchSeqRef.current += 1;
      setSearchLoading(false);
      setBanner({
        tone: 'info',
        kind: 'cancelled',
        message: t(
          currentResult !== null ? 'search.banner.cancelled' : 'search.banner.cancelledEmpty',
        ),
      });
    },
    [currentResult, searchLoading],
  );

  // ── Page Row Helpers ──────────────────────────────────────────────────────
  const pageRows = currentResult?.items ?? [];
  const pageOffset = currentResult ? (currentResult.pagination.page - 1) * currentResult.pagination.pageSize : 0;
  const fromIndex = pageRows.length > 0 ? pageOffset + 1 : 0;
  const toIndex = pageOffset + pageRows.length;

  const resolveRowRpItemUrl = useCallback(
    (row: ExecutionSearchItemDto) =>
      row.navigation.nativeItemUrl ||
      testItemUrl(overview.rpBaseUrl, overview.rpVersion, project, row.launchId, row.itemId, row.pathItemIds),
    [overview.rpBaseUrl, overview.rpVersion, project],
  );

  const resolveRowRpLaunchUrl = useCallback(
    (row: ExecutionSearchItemDto) =>
      row.navigation.nativeLaunchUrl ||
      launchUrl(overview.rpBaseUrl, overview.rpVersion, project, row.launchId),
    [overview.rpBaseUrl, overview.rpVersion, project],
  );

  // ── Open Execution Detail Preview (DEV-V32-03 dedicated detailAbortRef + detailSeq) ─
  const openExecutionPreview = useCallback(
    async (
      row: ExecutionSearchItemDto,
      idxOnPage: number,
      opts?: { fromStepper?: boolean; delta?: -1 | 1 },
    ) => {
      const rKey = rowKeyOf(row.launchId, row.itemId);
      const rowNum = pageOffset + idxOnPage + 1;
      const itemRpUrl = resolveRowRpItemUrl(row);
      const launchRpUrl = resolveRowRpLaunchUrl(row);
      const hasOpenDetail = activeDetail !== null;

      // Capture exact Browse table scrollTop right before leaving Browse mode
      if (!hasOpenDetail && tableScrollRef.current) {
        savedBrowseScrollTopRef.current = tableScrollRef.current.scrollTop;
      }

      const recordItemFailure = (code: string) => {
        if (isItemLevelUnavailableError(code) || code === 'native_only') {
          setRowErrors((prev) => {
            const next = new Map(prev);
            next.set(rKey, code);
            return next;
          });
        }
        if (hasOpenDetail || opts?.fromStepper) {
          const dir: -1 | 1 =
            opts?.delta ?? (activeDetail && idxOnPage < activeDetail.idxOnPage ? -1 : 1);
          setStepError({
            launchId: row.launchId,
            itemId: row.itemId,
            testCaseId: row.testCaseId,
            name: row.displayName || row.name,
            idxOnPage,
            rowNumber: rowNum,
            code,
            direction: dir,
            rpItemUrl: itemRpUrl,
          });
          window.setTimeout(() => {
            mismatchBannerRef.current?.focus({ preventScroll: true });
          }, 10);
        } else {
          // Browse mode (no Inspector open): inline row error, zero sibling substitution!
          setRowErrors((prev) => {
            const next = new Map(prev);
            next.set(rKey, code);
            return next;
          });
        }
      };

      // If BFF already flagged row as native-RP-only, do not issue doomed evidence request
      if (!row.navigation.canInspectEvidence) {
        recordItemFailure('native_only');
        return;
      }

      const { token } = readSearchBearerToken();
      if (!token) {
        wipeAllLocalSearchState();
        onFatalAuthError(
          new SearchApiError({ code: 'unauthorized', httpStatus: 401, message: 'Session required' }),
        );
        return;
      }

      detailAbortRef.current?.abort();
      const ctrl = new AbortController();
      detailAbortRef.current = ctrl;
      const seq = ++detailSeqRef.current;
      const reqProject = projectRef.current;

      setDetailSkipping(false);
      setDetailLoading(true);

      try {
        const dto = await fetchSearchPreviewEvidence(
          reqProject,
          row.itemId,
          row.launchId,
          token,
          ctrl.signal,
        );
        if (seq !== detailSeqRef.current || reqProject !== projectRef.current || ctrl.signal.aborted) {
          return;
        }
        // Clear any prior transient error on this row
        setRowErrors((prev) => {
          if (!prev.has(rKey)) return prev;
          const next = new Map(prev);
          next.delete(rKey);
          return next;
        });
        setStepError(null);
        lastOpenedRowRef.current = { launchId: row.launchId, itemId: row.itemId };
        setActiveDetail({
          evidence: dto,
          idxOnPage,
          rowNumber: rowNum,
          rpItemUrl: dto.nativeItemUrl || itemRpUrl,
          rpLaunchUrl: dto.nativeLaunchUrl || launchRpUrl,
        });
      } catch (err) {
        if (isAbortLikeError(err) || seq !== detailSeqRef.current || reqProject !== projectRef.current) {
          return;
        }
        if (err instanceof SearchApiError) {
          if (err.isFatalAuth) {
            wipeAllLocalSearchState();
            onFatalAuthError(err);
            return;
          }
          recordItemFailure(err.code);
          return;
        }
        recordItemFailure('transient');
      } finally {
        if (seq === detailSeqRef.current && detailAbortRef.current === ctrl) {
          setDetailLoading(false);
        }
      }
    },
    [
      activeDetail,
      onFatalAuthError,
      pageOffset,
      resolveRowRpItemUrl,
      resolveRowRpLaunchUrl,
      wipeAllLocalSearchState,
    ],
  );

  // FINAL-07: Scroll newly failed target card into view inside Split list
  useEffect(() => {
    const seKey = stepError ? rowKeyOf(stepError.launchId, stepError.itemId) : null;
    if (seKey && seKey !== lastScrolledStepErrKeyRef.current) {
      lastScrolledStepErrKeyRef.current = seKey;
      const sc = tableScrollRef.current;
      const failCard = sc?.querySelector<HTMLElement>(
        `[data-testid="fte-row-${stepError!.launchId}-${stepError!.itemId}"]`,
      );
      failCard?.scrollIntoView({ block: 'nearest' });
    } else if (!seKey) {
      lastScrolledStepErrKeyRef.current = null;
    }
  }, [stepError, layoutMode]);

  // Step ↑ Prev / ↓ Next (honors current `stepError` anchor when stepping repeatedly in same direction)
  const handleStep = useCallback(
    (delta: -1 | 1) => {
      if (!activeDetail || pageRows.length === 0) return;
      const baseIdx =
        stepError && ((delta > 0 && stepError.direction > 0) || (delta < 0 && stepError.direction < 0))
          ? stepError.idxOnPage
          : activeDetail.idxOnPage;
      const nextIdx = baseIdx + delta;
      if (nextIdx < 0 || nextIdx >= pageRows.length) return;
      void openExecutionPreview(pageRows[nextIdx], nextIdx, { fromStepper: true, delta });
    },
    [activeDetail, openExecutionPreview, pageRows, stepError],
  );

  // FINAL-07: Skip across real consecutive unavailable rows until next available row loads
  const hasAvailableInDirection = useMemo(() => {
    if (!stepError) return false;
    const step = stepError.direction < 0 ? -1 : 1;
    for (let i = stepError.idxOnPage + step; i >= 0 && i < pageRows.length; i += step) {
      const r = pageRows[i];
      const key = rowKeyOf(r.launchId, r.itemId);
      const knownErr = rowErrors.get(key);
      if (r.navigation.canInspectEvidence && !(knownErr && (isItemLevelUnavailableError(knownErr) || knownErr === 'native_only'))) {
        return true;
      }
    }
    return false;
  }, [pageRows, rowErrors, stepError]);

  const handleSkipToAvailable = useCallback(
    async (delta: -1 | 1) => {
      if (!activeDetail || pageRows.length === 0) return;
      const startIdx = stepError ? stepError.idxOnPage : activeDetail.idxOnPage;
      const { token } = readSearchBearerToken();
      if (!token) {
        wipeAllLocalSearchState();
        onFatalAuthError(
          new SearchApiError({ code: 'unauthorized', httpStatus: 401, message: 'Session required' }),
        );
        return;
      }

      detailAbortRef.current?.abort();
      const ctrl = new AbortController();
      detailAbortRef.current = ctrl;
      const seq = ++detailSeqRef.current;
      const reqProject = projectRef.current;

      setDetailSkipping(true);
      setDetailLoading(true);

      const newlyFailed = new Map<string, string>();
      let lastFailed: InspectorStepErrorState | null = stepError;

      try {
        for (let i = startIdx + delta; i >= 0 && i < pageRows.length; i += delta) {
          if (ctrl.signal.aborted || seq !== detailSeqRef.current || reqProject !== projectRef.current) {
            return;
          }
          const cand = pageRows[i];
          const key = rowKeyOf(cand.launchId, cand.itemId);
          const knownErr = rowErrors.get(key) ?? newlyFailed.get(key);
          if (!cand.navigation.canInspectEvidence) {
            newlyFailed.set(key, 'native_only');
            lastFailed = {
              launchId: cand.launchId,
              itemId: cand.itemId,
              testCaseId: cand.testCaseId,
              name: cand.displayName || cand.name,
              idxOnPage: i,
              rowNumber: pageOffset + i + 1,
              code: 'native_only',
              direction: delta,
              rpItemUrl: resolveRowRpItemUrl(cand),
            };
            continue;
          }
          if (knownErr && (isItemLevelUnavailableError(knownErr) || knownErr === 'native_only')) {
            continue;
          }

          try {
            const dto = await fetchSearchPreviewEvidence(
              reqProject,
              cand.itemId,
              cand.launchId,
              token,
              ctrl.signal,
            );
            if (seq !== detailSeqRef.current || reqProject !== projectRef.current || ctrl.signal.aborted) {
              return;
            }
            if (newlyFailed.size > 0) {
              setRowErrors((prev) => {
                const next = new Map(prev);
                for (const [fk, fc] of newlyFailed.entries()) next.set(fk, fc);
                next.delete(key);
                return next;
              });
            }
            setStepError(null);
            lastOpenedRowRef.current = { launchId: cand.launchId, itemId: cand.itemId };
            setActiveDetail({
              evidence: dto,
              idxOnPage: i,
              rowNumber: pageOffset + i + 1,
              rpItemUrl: dto.nativeItemUrl || resolveRowRpItemUrl(cand),
              rpLaunchUrl: dto.nativeLaunchUrl || resolveRowRpLaunchUrl(cand),
            });
            return;
          } catch (err) {
            if (isAbortLikeError(err) || seq !== detailSeqRef.current || reqProject !== projectRef.current) {
              return;
            }
            if (err instanceof SearchApiError && err.isFatalAuth) {
              wipeAllLocalSearchState();
              onFatalAuthError(err);
              return;
            }
            const code = err instanceof SearchApiError ? err.code : 'transient';
            lastFailed = {
              launchId: cand.launchId,
              itemId: cand.itemId,
              testCaseId: cand.testCaseId,
              name: cand.displayName || cand.name,
              idxOnPage: i,
              rowNumber: pageOffset + i + 1,
              code,
              direction: delta,
              rpItemUrl: resolveRowRpItemUrl(cand),
            };
            if (isItemLevelUnavailableError(code)) {
              newlyFailed.set(key, code);
              continue;
            }
            // Stop probing on transient upstream errors (502/504/network)
            break;
          }
        }

        if (newlyFailed.size > 0) {
          setRowErrors((prev) => {
            const next = new Map(prev);
            for (const [fk, fc] of newlyFailed.entries()) next.set(fk, fc);
            return next;
          });
        }
        if (lastFailed) {
          setStepError(lastFailed);
          window.setTimeout(() => mismatchBannerRef.current?.focus({ preventScroll: true }), 10);
        }
      } finally {
        if (seq === detailSeqRef.current && detailAbortRef.current === ctrl) {
          setDetailSkipping(false);
          setDetailLoading(false);
        }
      }
    },
    [
      activeDetail,
      onFatalAuthError,
      pageOffset,
      pageRows,
      resolveRowRpItemUrl,
      resolveRowRpLaunchUrl,
      rowErrors,
      stepError,
      wipeAllLocalSearchState,
    ],
  );

  // ── Exact 6-Point Return Restoration ──────────────────────────────────────
  const closeDetailAndRestore = useCallback(() => {
    detailAbortRef.current?.abort();
    detailAbortRef.current = null;
    detailSeqRef.current += 1;
    const ret = activeDetail
      ? { launchId: activeDetail.evidence.launchId, itemId: activeDetail.evidence.item.itemId }
      : lastOpenedRowRef.current;

    if (ret) {
      const key = rowKeyOf(ret.launchId, ret.itemId);
      pendingFocusRestoreRowRef.current = `fte-row-link-${ret.launchId}-${ret.itemId}`;
      setReturningRowKey(key);
      if (returnTimerRef.current !== null) window.clearTimeout(returnTimerRef.current);
      returnTimerRef.current = window.setTimeout(() => setReturningRowKey(null), 950);
    }

    setActiveDetail(null);
    setDetailLoading(false);
    setDetailSkipping(false);
    setIsExpanded(false);
    setStepError(null);
  }, [activeDetail]);

  useLayoutEffect(() => {
    const prev = prevLayoutModeRef.current;
    prevLayoutModeRef.current = layoutMode;
    if (prev !== 'browse' && layoutMode === 'browse') {
      const sc = tableScrollRef.current;
      if (sc) {
        sc.scrollTop = savedBrowseScrollTopRef.current;
      }
      const focusTestId = pendingFocusRestoreRowRef.current;
      pendingFocusRestoreRowRef.current = null;
      if (focusTestId && sc) {
        const btn = sc.querySelector<HTMLElement>(`[data-testid="${focusTestId}"]`);
        btn?.focus({ preventScroll: true });
      }
    }
  }, [layoutMode]);

  // ── Keyboard Shortcuts & Focus Trap inside Open Modal ─────────────────────
  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      const sheet = sheetRef.current;
      if (!sheet) return;

      // Focus trap (Tab / Shift+Tab)
      if (ev.key === 'Tab') {
        const focusables = Array.from(sheet.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
          (el) => el.offsetParent !== null && !el.closest('[hidden], .is-overflow-hidden'),
        );
        if (focusables.length === 0) {
          ev.preventDefault();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        if (ev.shiftKey) {
          if (!active || !sheet.contains(active) || active === first) {
            ev.preventDefault();
            last.focus();
          }
        } else if (!active || !sheet.contains(active) || active === last) {
          ev.preventDefault();
          first.focus();
        }
        return;
      }

      // Layered Escape: suggestions -> popover -> Expand->Split -> Inspector -> Modal
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        if (openSuggestScope) {
          setOpenSuggestScope(null);
          return;
        }
        if (activePopover) {
          setActivePopover(null);
          return;
        }
        if ((activeDetail || detailLoading) && isExpanded) {
          setIsExpanded(false);
          return;
        }
        if (activeDetail || detailLoading) {
          closeDetailAndRestore();
          return;
        }
        onClose();
        return;
      }

      // Alt+← returns from Inspector; Alt+↑/↓ steps rows
      if (activeDetail && ev.altKey && !ev.ctrlKey && !ev.metaKey && !ev.shiftKey) {
        if (ev.key === 'ArrowLeft') {
          ev.preventDefault();
          closeDetailAndRestore();
          return;
        }
        if (ev.key === 'ArrowDown') {
          ev.preventDefault();
          handleStep(1);
          return;
        }
        if (ev.key === 'ArrowUp') {
          ev.preventDefault();
          handleStep(-1);
          return;
        }
      }

      const targetEl = ev.target instanceof HTMLElement ? ev.target : null;
      const inInput = Boolean(
        targetEl &&
          (/^(INPUT|TEXTAREA|SELECT)$/i.test(targetEl.tagName) || targetEl.isContentEditable),
      );
      if (inInput || ev.ctrlKey || ev.metaKey || ev.altKey) return;

      if (ev.key === '/' && layoutMode !== 'expand') {
        ev.preventDefault();
        queryInputRef.current?.focus();
        queryInputRef.current?.select();
        return;
      }

      if (!activeDetail) return;
      if (ev.key === 'j' || ev.key === 'J') {
        ev.preventDefault();
        handleStep(1);
      } else if (ev.key === 'k' || ev.key === 'K') {
        ev.preventDefault();
        handleStep(-1);
      } else if (ev.key === 'e' || ev.key === 'E') {
        ev.preventDefault();
        setIsExpanded((prev) => !prev);
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [
    activeDetail,
    activePopover,
    closeDetailAndRestore,
    detailLoading,
    handleStep,
    isExpanded,
    layoutMode,
    onClose,
    openSuggestScope,
  ]);

  // ── Filter Chip Mutations ─────────────────────────────────────────────────
  const handleAddLaunchTag = useCallback(
    (rawOverride?: string) => {
      const raw = rawOverride ?? lattrInput;
      const res = validateAddLaunchTag(draft.lattr, raw);
      if (!res.ok) {
        setLattrError(t(res.issue.messageKey, res.issue.params));
        return;
      }
      setLattrError(null);
      setValidationError(null);
      setLattrInput('');
      setOpenSuggestScope(null);
      if (!res.duplicate) {
        setDraft((prev) => ({ ...prev, lattr: [...prev.lattr, res.canonical] }));
      }
    },
    [draft.lattr, lattrInput],
  );

  const handleAddCaseTag = useCallback(
    (rawOverride?: string) => {
      const raw = rawOverride ?? iattrInput;
      const res = validateAddCaseTag(draft.iattr, raw);
      if (!res.ok) {
        setIattrError(t(res.issue.messageKey, res.issue.params));
        return;
      }
      setIattrError(null);
      setValidationError(null);
      setIattrInput('');
      setOpenSuggestScope(null);
      if (!res.duplicate) {
        setDraft((prev) => ({ ...prev, iattr: [...prev.iattr, res.canonical] }));
      }
    },
    [draft.iattr, iattrInput],
  );

  const handleRemoveChip = useCallback((chip: DiffChipItem) => {
    setValidationError(null);
    setDraft((prev) => {
      switch (chip.type) {
        case 'status':
          return { ...prev, statuses: prev.statuses.filter((s) => s !== chip.val) };
        case 'window':
          return { ...prev, window: '14d_auto', dateFrom: '', dateTo: '' };
        case 'launchName':
          return { ...prev, launchName: '' };
        case 'includeInterrupted':
          return { ...prev, includeInterrupted: false };
        case 'lattr':
          return { ...prev, lattr: prev.lattr.filter((x) => x !== chip.val) };
        case 'issueType':
          return { ...prev, issueTypes: prev.issueTypes.filter((x) => x !== chip.val) };
        case 'iattr':
          return { ...prev, iattr: prev.iattr.filter((x) => x !== chip.val) };
        case 'hasRetries':
          return { ...prev, hasRetries: false };
      }
    });
  }, []);

  const handleRestoreChip = useCallback(
    (chip: DiffChipItem) => {
      if (!applied) return;
      setValidationError(null);
      setDraft((prev) => {
        switch (chip.type) {
          case 'status':
            return prev.statuses.includes(chip.val as SearchableItemStatus)
              ? prev
              : { ...prev, statuses: [...prev.statuses, chip.val as SearchableItemStatus] };
          case 'window':
            return {
              ...prev,
              window: applied.window,
              dateFrom: applied.dateFrom,
              dateTo: applied.dateTo,
            };
          case 'launchName':
            return { ...prev, launchName: applied.launchName };
          case 'includeInterrupted':
            return { ...prev, includeInterrupted: applied.includeInterrupted };
          case 'lattr':
            return prev.lattr.includes(chip.val)
              ? prev
              : { ...prev, lattr: [...prev.lattr, chip.val] };
          case 'issueType':
            return prev.issueTypes.includes(chip.val)
              ? prev
              : { ...prev, issueTypes: [...prev.issueTypes, chip.val] };
          case 'iattr':
            return prev.iattr.includes(chip.val)
              ? prev
              : { ...prev, iattr: [...prev.iattr, chip.val] };
          case 'hasRetries':
            return { ...prev, hasRetries: applied.hasRetries };
        }
      });
    },
    [applied],
  );

  const handleDiscardDraft = useCallback(() => {
    if (!applied) return;
    setDraft(cloneSearchDraft(applied));
    setValidationError(null);
    setLattrError(null);
    setIattrError(null);
    setLattrInput('');
    setIattrInput('');
  }, [applied]);

  const handleResetAll = useCallback(() => {
    wipeAllLocalSearchState();
    setDraft(createEmptySearchDraft(''));
    window.setTimeout(() => queryInputRef.current?.focus({ preventScroll: true }), 10);
  }, [wipeAllLocalSearchState]);

  // ── Semantic Row Tag Ranking (`FINAL-05`) ─────────────────────────────────
  const tagRankMap = useMemo(
    () => rankSemanticTags(pageRows, applied),
    [pageRows, applied],
  );

  const maxTagsPerScope = canvasWidth >= DUAL_TAGS_MIN ? 2 : 1;
  const launchPip = t('search.flt.launchShort');
  const casePip = t('search.flt.caseShort');

  // ── Pill Counters & Unapplied Diff Dots ───────────────────────────────────
  const pillDiffs = useMemo(() => {
    if (!applied) {
      return {
        status: draft.statuses.length > 0,
        window: draft.window !== '14d_auto',
        lattr:
          draft.lattr.length > 0 ||
          draft.launchName.trim().length > 0 ||
          draft.includeInterrupted,
        iattr:
          draft.iattr.length > 0 || draft.issueTypes.length > 0 || draft.hasRetries,
      };
    }
    const same = (a: readonly string[], b: readonly string[]) =>
      [...a].sort().join('\u0001') === [...b].sort().join('\u0001');
    return {
      status: !same(draft.statuses, applied.statuses),
      window:
        draft.window !== applied.window ||
        (draft.window === 'custom' &&
          (draft.dateFrom !== applied.dateFrom || draft.dateTo !== applied.dateTo)),
      lattr:
        !same(draft.lattr, applied.lattr) ||
        draft.launchName.trim() !== applied.launchName.trim() ||
        draft.includeInterrupted !== applied.includeInterrupted,
      iattr:
        !same(draft.iattr, applied.iattr) ||
        !same(draft.issueTypes, applied.issueTypes) ||
        draft.hasRetries !== applied.hasRetries,
    };
  }, [draft, applied]);

  const stCount = draft.statuses.length;
  const lCount =
    draft.lattr.length +
    (draft.launchName.trim() ? 1 : 0) +
    (draft.includeInterrupted ? 1 : 0);
  const cCount =
    draft.iattr.length + draft.issueTypes.length + (draft.hasRetries ? 1 : 0);
  const activeOrKey = useMemo(() => getActiveLaunchOrKey(draft.lattr), [draft.lattr]);

  // ── Chip Rendering Helper (Band 3 + Popovers) ─────────────────────────────
  const renderGroupedToken = (token: GroupedChipToken, inTrack = false) => {
    const unitAttr = inTrack ? '1' : undefined;
    if (token.isOrGroup) {
      const orKw = t('search.op.or');
      const displayKey = token.groupLabel ?? token.key;
      const tip = truncateTooltip(
        `${displayKey}: ${token.members.map((m) => m.value).join(` ${orKw} `)}`,
      );
      const kindCls = token.kind === 'launch' ? '' : ` fte-or-chip--${token.kind}`;
      return (
        <span
          key={token.id}
          className={`fte-or-chip${kindCls}${token.hasPending ? ' has-pending' : ''}`}
          data-chip-unit={unitAttr}
          data-chip-state={token.state}
          data-or-key={token.key}
          data-or-group-type={token.groupType}
          title={tip}
        >
          {token.kind === 'launch' && (
            <span className="fte-pill-pip fte-pill-pip--launch">{launchPip}</span>
          )}
          {token.kind === 'case' && (
            <span className="fte-pill-pip fte-pill-pip--case">{casePip}</span>
          )}
          <span className="fte-or-key">{displayKey}:</span>
          {token.members.map((m, mIdx) => {
            const c = m.chip;
            const vCls = `fte-or-val${c.state === 'add' ? ' is-add' : c.state === 'remove' ? ' is-remove' : ''}`;
            return (
              <Fragment key={c.id}>
                {mIdx > 0 && <span className="fte-or-kw">{orKw}</span>}
                <span className={vCls}>
                  <span>{m.value}</span>
                  {c.state === 'remove' ? (
                    <button
                      type="button"
                      className="fte-tag-chip-x"
                      aria-label={t('search.action.restoreFilter', { label: c.label })}
                      title={t('search.chips.pendingRemove')}
                      onClick={() => handleRestoreChip(c)}
                    >
                      ↺
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="fte-tag-chip-x"
                      aria-label={t('search.action.removeFilter', { label: c.label })}
                      title={t('search.action.dismiss')}
                      onClick={() => handleRemoveChip(c)}
                    >
                      ×
                    </button>
                  )}
                </span>
              </Fragment>
            );
          })}
        </span>
      );
    }

    const c = token.chip;
    const cls = `fte-tag-chip fte-tag-chip--${c.kind}${
      c.state === 'add'
        ? ' fte-tag-chip--pending-add'
        : c.state === 'remove'
          ? ' fte-tag-chip--pending-remove'
          : ''
    }`;
    const titleStr = truncateTooltip(
      c.state === 'add'
        ? `${t('search.chips.pendingAdd')} · ${c.label}`
        : c.state === 'remove'
          ? `${t('search.chips.pendingRemove')} · ${c.label}`
          : c.label,
    );

    return (
      <span
        key={token.id}
        className={cls}
        data-chip-unit={unitAttr}
        data-chip-state={c.state}
        title={titleStr}
      >
        {c.kind === 'launch' && (
          <span className="fte-pill-pip fte-pill-pip--launch">{launchPip}</span>
        )}
        {c.kind === 'case' && (
          <span className="fte-pill-pip fte-pill-pip--case">{casePip}</span>
        )}
        <span className="fte-tag-chip-text">
          {c.rawTag ? renderTagText(c.rawTag) : c.label}
        </span>
        {c.state === 'remove' ? (
          <button
            type="button"
            className="fte-tag-chip-x"
            aria-label={t('search.action.restoreFilter', { label: c.label })}
            title={t('search.chips.pendingRemove')}
            onClick={() => handleRestoreChip(c)}
          >
            ↺
          </button>
        ) : (
          <button
            type="button"
            className="fte-tag-chip-x"
            aria-label={t('search.action.removeFilter', { label: c.label })}
            title={t('search.action.dismiss')}
            onClick={() => handleRemoveChip(c)}
          >
            ×
          </button>
        )}
      </span>
    );
  };

  const renderTokensWithAnd = (tokens: readonly GroupedChipToken[], inTrack = false) => {
    const andTxt = t('search.op.and');
    return tokens.map((tok, idx) => (
      <Fragment key={tok.id}>
        {idx > 0 && (
          <span
            className="fte-op-and"
            data-and-sep={inTrack ? '1' : undefined}
            aria-hidden="true"
          >
            {andTxt}
          </span>
        )}
        {renderGroupedToken(tok, inTrack)}
      </Fragment>
    ));
  };

  // ── Differentiating Tag Line for Browse Table (`FINAL-05`) ────────────────
  const renderDiffTagLine = (scopeInfo: ScopeTagRanking, scope: 'launch' | 'case') => {
    const { ranked, folded } = scopeInfo;
    if (ranked.length === 0 && folded.length === 0) return null;
    const isLaunch = scope === 'launch';
    const pip = isLaunch ? launchPip : casePip;
    const scopeLabel = isLaunch ? t('search.flt.launch') : t('search.flt.case');

    const shown = ranked.slice(0, maxTagsPerScope);
    const remRanked = ranked.slice(maxTagsPerScope).map((x) => x.tag);
    const hiddenTotal = remRanked.length + folded.length;

    return (
      <div className={`fte-row-tag-line ${scope}-line`}>
        {shown.map((entry) => {
          const isDiff = entry.tier === 0 || entry.tier === 1;
          const tip = truncateTooltip(
            `${scopeLabel} · ${entry.tag}${entry.isOrMatch ? ` (${t('search.insp.filterMatched')})` : ''}`,
          );
          return (
            <span
              key={entry.tag}
              className={`fte-row-tag ${scope}${isDiff ? ' is-diff' : ''}`}
              title={tip}
            >
              <em>{pip}</em>
              <span className="fte-row-tag-txt">{entry.tag}</span>
            </span>
          );
        })}

        {shown.length === 0 && folded.length > 0 && (
          <>
            <span
              className="fte-row-tag is-folded-only"
              title={truncateTooltip(
                `${t('search.row.foldedNote', { n: folded.length })}: ${folded.join(', ')}`,
              )}
            >
              <em>{pip}</em>
              <span className="fte-row-tag-txt">{folded[0]}</span>
            </span>
            {folded.length > 1 && (
              <span
                className="fte-row-tag more"
                title={truncateTooltip(
                  `${t('search.row.foldedNote', { n: folded.length })}: ${folded.join(', ')}`,
                )}
              >
                +{folded.length - 1}
                {pip}
              </span>
            )}
          </>
        )}

        {shown.length > 0 && hiddenTotal > 0 && (
          <span
            className="fte-row-tag more"
            title={truncateTooltip(
              [
                remRanked.length > 0 ? remRanked.join(', ') : '',
                folded.length > 0
                  ? `${t('search.row.foldedNote', { n: folded.length })}: ${folded.join(', ')}`
                  : '',
              ]
                .filter(Boolean)
                .join(' · '),
            )}
          >
            +{hiddenTotal}
            {pip}
          </span>
        )}
      </div>
    );
  };

  // ── Coverage Subbar Text & Badge (`FINAL-08`) ─────────────────────────────
  const summaryMeta = useMemo(() => {
    if (!currentResult) return null;
    const isSplit = layoutMode === 'split';
    const pg = currentResult.pagination;
    const cov = currentResult.coverage;
    const acc = pg.totalAccuracy;
    const isBounded = currentResult.executionMode === 'path_d_bounded';
    const isCapped = isSearchCoverageCapped(cov);
    const isItemBudgetTrimmed = isItemBudgetTruncated(cov);
    const coveredStr = fmtCount(cov.coveredLaunchCount);
    const candStr = fmtCount(cov.candidateLaunchCount);
    const partialCapTip = isItemBudgetTrimmed
      ? t('search.cov.partialCapItemBudgetTip', {
          covered: coveredStr,
          candidates: candStr,
          maxItems: fmtCount(cov.maxEstimatedItems ?? 8000),
        })
      : t('search.cov.partialCapTip', { covered: coveredStr, candidates: candStr });

    if (pageRows.length === 0) {
      const zm = classifyZeroMatchCoverage(currentResult.executionMode, cov);
      if (zm.isCapped) {
        const full = t('search.sum.emptyCapped', {
          covered: coveredStr,
          candidates: candStr,
        });
        const useBoundedBadge = zm.badgeKind === 'bounded';
        return {
          text: isSplit
            ? t('search.sum.emptyCappedSplit', { covered: coveredStr, candidates: candStr })
            : full,
          tip: full,
          badgeLabel: useBoundedBadge
            ? t('search.cov.bounded')
            : isSplit
              ? t('search.cov.partialCapCompact', { covered: coveredStr, candidates: candStr })
              : t('search.cov.partialCap', { covered: coveredStr, candidates: candStr }),
          badgeCls: useBoundedBadge ? 'cov-bounded fte-cov-bounded' : 'cov-partial',
          badgeTip: useBoundedBadge
            ? t('search.cov.boundedTip', {
                total: fmtCount(0),
                covered: coveredStr,
                candidates: candStr,
              })
            : partialCapTip,
          accuracy: acc,
          showCompanionCap: false,
          companionCapTip: partialCapTip,
        };
      }
      const txt = t('search.sum.empty', { launches: cov.coveredLaunchCount });
      return {
        text: txt,
        tip: txt,
        badgeLabel: '',
        badgeCls: 'cov-exact',
        badgeTip: '',
        accuracy: acc,
        showCompanionCap: false,
        companionCapTip: partialCapTip,
      };
    }

    const fromStr = fmtCount(fromIndex);
    const toStr = fmtCount(toIndex);

    if (acc === 'partial_coverage') {
      const full = t('search.sum.browseShown', {
        from: fromStr,
        to: toStr,
        covered: coveredStr,
        candidates: candStr,
      });
      return {
        text: isSplit ? t('search.sum.splitShown', { from: fromStr, to: toStr }) : full,
        tip: full,
        badgeLabel: t('search.cov.incomplete'),
        badgeCls: 'cov-partial',
        badgeTip: t('search.cov.incompleteTip'),
        accuracy: acc,
        showCompanionCap: false,
        companionCapTip: partialCapTip,
      };
    }

    if (acc === 'upper_bound' && pg.upperBoundTotalElements !== null) {
      const upperStr = fmtCount(pg.upperBoundTotalElements);
      const full = t('search.sum.browseUpper', {
        from: fromStr,
        to: toStr,
        upper: upperStr,
        launches: cov.coveredLaunchCount,
      });
      return {
        text: isSplit
          ? t('search.sum.splitUpper', { from: fromStr, to: toStr, upper: upperStr })
          : full,
        tip: full,
        badgeLabel: t('search.cov.verifying'),
        badgeCls: 'cov-unknown',
        badgeTip: t('search.cov.upperBoundTip', { upper: upperStr }),
        accuracy: acc,
        showCompanionCap: isCapped,
        companionCapTip: partialCapTip,
      };
    }

    if (acc === 'unknown') {
      const full = t('search.sum.browseShown', {
        from: fromStr,
        to: toStr,
        covered: coveredStr,
        candidates: candStr,
      });
      return {
        text: isSplit ? t('search.sum.splitShown', { from: fromStr, to: toStr }) : full,
        tip: full,
        badgeLabel: t('search.cov.unknown'),
        badgeCls: 'cov-unknown',
        badgeTip: t('search.cov.unknownTip'),
        accuracy: acc,
        showCompanionCap: isCapped,
        companionCapTip: partialCapTip,
      };
    }

    if (acc === 'exact_within_bounds' && pg.totalElements !== null) {
      const totalStr = fmtCount(pg.totalElements);
      const boundedFull = t('search.sum.browseBounded', {
        from: fromStr,
        to: toStr,
        total: totalStr,
        covered: coveredStr,
        candidates: candStr,
      });
      // DEF-S2-006: Avoid repeating `covered/candidates launches [covered / candidates launches]`
      // side-by-side in Browse; render crisp `[Bounded]` badge with full tooltip (and compact
      // `covered/candidates` ratio in Split where text omits launch counts).
      const badgeLabel =
        isSplit && !isBounded
          ? t('search.cov.partialCapCompact', { covered: coveredStr, candidates: candStr })
          : t('search.cov.bounded');
      return {
        text: isSplit
          ? t('search.sum.splitExact', { from: fromStr, to: toStr, total: totalStr })
          : boundedFull,
        tip: boundedFull,
        badgeLabel,
        badgeCls: isBounded ? 'cov-bounded fte-cov-bounded' : 'cov-partial',
        badgeTip: isBounded
          ? t('search.cov.boundedTip', {
              total: totalStr,
              covered: coveredStr,
              candidates: candStr,
            })
          : partialCapTip,
        accuracy: acc,
        showCompanionCap: false,
        companionCapTip: partialCapTip,
      };
    }

    const totalVal = pg.totalElements ?? pageRows.length;
    const totalStr = fmtCount(totalVal);
    const full = t('search.sum.browseExact', {
      from: fromStr,
      to: toStr,
      total: totalStr,
      launches: cov.coveredLaunchCount,
    });
    return {
      text: isSplit
        ? t('search.sum.splitExact', { from: fromStr, to: toStr, total: totalStr })
        : full,
      tip: full,
      badgeLabel: t('search.cov.exact'),
      badgeCls: 'cov-exact',
      badgeTip: t('search.cov.exactTip'),
      accuracy: acc,
      showCompanionCap: false,
      companionCapTip: partialCapTip,
    };
  }, [currentResult, fromIndex, layoutMode, pageRows.length, toIndex, locale]);

  // ── Non-destructive Disclosure & Warning Banners from Live Response ───────
  const responseDisclosures = useMemo(() => {
    if (!currentResult) return [];
    const list: Array<{ key: string; tone: 'info' | 'warn'; text: string; testId?: string }> = [];
    const cov = currentResult.coverage;

    if (currentResult.executionMode === 'path_d_bounded') {
      const capStr = fmtCount(cov.maxLaunchCap);
      const pathDCapped = isSearchCoverageCapped(cov);
      if (!pathDCapped && cov.coveredLaunchCount >= cov.candidateLaunchCount) {
        list.push({
          key: 'path_d',
          tone: 'info',
          text:
            cov.coveredLaunchCount === 0
              ? t('search.banner.pathDUncappedEmpty', { cap: capStr })
              : t('search.banner.pathDUncapped', { count: cov.coveredLaunchCount, cap: capStr }),
          testId: 'fte-path-d-banner',
        });
      } else {
        const params = {
          covered: fmtCount(cov.coveredLaunchCount),
          candidates: fmtCount(cov.candidateLaunchCount),
          cap: capStr,
        };
        if (currentResult.fallbackReason === 'operator_filter_id_restricted') {
          list.push({
            key: 'path_d',
            tone: 'warn',
            text: t('search.banner.pathDRestricted', params),
            testId: 'fte-path-d-banner',
          });
        } else if (currentResult.fallbackReason === 'explicit_user_opt_in') {
          list.push({
            key: 'path_d',
            tone: 'warn',
            text: t('search.banner.pathDOptIn', params),
            testId: 'fte-path-d-banner',
          });
        } else {
          list.push({
            key: 'path_d',
            tone: 'warn',
            text: t('search.banner.pathDNeverConfigured', params),
            testId: 'fte-path-d-banner',
          });
        }
      }
    }

    if (cov.failedLaunchIds.length > 0 || cov.unscannedLaunchIds.length > 0) {
      list.push({
        key: 'partial_cov',
        tone: 'warn',
        text: t('search.banner.partialCoverage', {
          failed: fmtCount(cov.failedLaunchIds.length),
          covered: fmtCount(cov.coveredLaunchCount),
          unscanned: fmtCount(cov.unscannedLaunchIds.length),
        }),
        testId: 'fte-partial-coverage-banner',
      });
    }

    if (cov.urlTrimmedCount > 0) {
      list.push({
        key: 'url_budget',
        tone: 'warn',
        text: t('search.banner.urlBudget', {
          trimmed: fmtCount(cov.urlTrimmedCount),
          bytes: fmtCount(cov.upstreamUrlBytes ?? 4096),
        }),
        testId: 'fte-url-budget-banner',
      });
    }

    if (isItemBudgetTruncated(cov)) {
      list.push({
        key: 'item_budget',
        tone: 'info',
        text: t('search.banner.itemBudget', {
          covered: fmtCount(cov.coveredLaunchCount),
          candidates: fmtCount(cov.candidateLaunchCount),
          maxItems: fmtCount(cov.maxEstimatedItems ?? 8000),
        }),
        testId: 'fte-item-budget-banner',
      });
    }

    const seenWarn = new Set<string>();
    for (const w of currentResult.warnings) {
      if (seenWarn.has(w.code)) continue;
      seenWarn.add(w.code);
      // Avoid noisy redundancy for normal post-filter accuracy badge unless actionable
      if (w.code === 'iattr_post_filter_active' || w.code === 'test_case_id_hash_guard_active') {
        continue;
      }
      const msg = formatWarningMessage(w.code);
      if (msg) {
        list.push({
          key: `warn:${w.code}`,
          tone:
            w.code === 'skipped_auto_ti_included' || w.code === 'empty_slice_more_available'
              ? 'info'
              : 'warn',
          text: msg,
        });
      }
    }
    return list;
  }, [currentResult, locale]);

  // ── Safe Pointer Drag / Double-Click Handlers (`FINAL-03` & `FINAL-04`) ───
  const onResultsMouseDown = (ev: React.MouseEvent) => {
    pointerDownPosRef.current = { x: ev.clientX, y: ev.clientY };
  };
  const onResultsMouseUp = (ev: React.MouseEvent) => {
    if (pointerDownPosRef.current) {
      const dist = Math.hypot(
        ev.clientX - pointerDownPosRef.current.x,
        ev.clientY - pointerDownPosRef.current.y,
      );
      if (dist > 6) lastDragEndMsRef.current = Date.now();
      pointerDownPosRef.current = null;
    }
  };

  const handleBrowseTableDoubleClick = (ev: React.MouseEvent<HTMLTableSectionElement>) => {
    if (Date.now() - lastDragEndMsRef.current < 350) return;
    const target = ev.target instanceof HTMLElement ? ev.target : null;
    if (!target) return;
    if (
      target.closest(
        'button, a, input, select, textarea, label, .fte-row-tag, .fte-tag-chip, .fte-selectable, [data-no-row-open]',
      )
    ) {
      return;
    }
    const tr = target.closest<HTMLTableRowElement>('tr[data-row-key]');
    if (!tr) return;

    const sel = window.getSelection?.();
    const selTxt = sel ? sel.toString().trim() : '';
    // Keep intentional multi-word selection; clear automatic browser single-word dblclick highlight
    if (selTxt && /\s/.test(selTxt)) return;
    try {
      sel?.removeAllRanges();
    } catch {
      // ignore
    }

    const idx = Number(tr.getAttribute('data-row-idx'));
    if (Number.isInteger(idx) && idx >= 0 && idx < pageRows.length) {
      void openExecutionPreview(pageRows[idx], idx);
    }
  };

  const handleSplitCardClick = (
    ev: React.MouseEvent<HTMLDivElement>,
    row: ExecutionSearchItemDto,
    idx: number,
  ) => {
    if (Date.now() - lastDragEndMsRef.current < 250) return;
    const target = ev.target instanceof HTMLElement ? ev.target : null;
    if (!target) return;
    if (
      target.closest(
        'button, a, input, select, textarea, label, .fte-selectable, [data-no-row-open]',
      )
    ) {
      return;
    }
    const sel = window.getSelection?.();
    if (sel && sel.toString().trim().length > 0) return;
    void openExecutionPreview(row, idx, { fromStepper: Boolean(activeDetail) });
  };

  // Filtered sample autocomplete suggestions
  const filteredSuggestions = useMemo(() => {
    if (!openSuggestScope) return [];
    const existing = openSuggestScope === 'launch' ? draft.lattr : draft.iattr;
    const existingSet = new Set(existing);
    if (suggestState.kind === 'values' && suggestState.key) {
      return suggestState.items.filter((v) => !existingSet.has(`${suggestState.key}:${v}`)).slice(0, 30);
    }
    return suggestState.items.slice(0, 30);
  }, [draft.iattr, draft.lattr, openSuggestScope, suggestState]);

  const sharedAttrTokens = useMemo(
    () =>
      describeSharedFilters(
        { attrs: dashboardContext.shared.attrs, q: '' },
        {},
        t('pj.unattributed'),
      ),
    [dashboardContext.shared.attrs, locale],
  );

  const launchPopoverTokens = useMemo(() => {
    const appSet = new Set(applied?.lattr ?? []);
    const chips: DiffChipItem[] = draft.lattr.map((tok) => ({
      id: `pop-l:${tok}`,
      kind: 'launch',
      state: applied && appSet.has(tok) ? 'applied' : 'add',
      type: 'lattr',
      val: tok,
      label: tok,
      rawTag: tok,
    }));
    return groupDiffChips(chips);
  }, [applied, draft.lattr]);

  const casePopoverTokens = useMemo(() => {
    const appSet = new Set(applied?.iattr ?? []);
    return draft.iattr.map(
      (tok): GroupedChipToken => ({
        isOrGroup: false,
        id: `pop-c:${tok}`,
        kind: 'case',
        state: applied && appSet.has(tok) ? 'applied' : 'add',
        chip: {
          id: `pop-c:${tok}`,
          kind: 'case',
          state: applied && appSet.has(tok) ? 'applied' : 'add',
          type: 'iattr',
          val: tok,
          label: tok,
          rawTag: tok,
        },
      }),
    );
  }, [applied, draft.iattr]);

  const handleRetryBannerAction = () => {
    const act = banner?.lastAction;
    if (!act) {
      void executeFreshSearch(draft);
      return;
    }
    if (act.kind === 'next_page' && act.page) {
      void goToPage(act.page);
    } else {
      void executeFreshSearch(act.draft, {
        pageSize: act.pageSize,
        fallbackMode: act.fallbackMode,
      });
    }
  };

  const handleOptInBoundedFallback = () => {
    const act = banner?.lastAction;
    const baseDraft = act?.draft ?? applied ?? draft;
    const effSize = act?.pageSize ?? pageSize;
    void executeFreshSearch(baseDraft, {
      pageSize: effSize,
      fallbackMode: 'bounded_path_d',
    });
  };

  const handleRefreshSession = () => {
    const baseDraft = applied ?? draft;
    void executeFreshSearch(baseDraft, { pageSize, fallbackMode });
  };

  const isIdMode = draft.mode === 'testCaseId';
  const isSplit = layoutMode === 'split';
  const activeRowKey = activeDetail
    ? rowKeyOf(activeDetail.evidence.launchId, activeDetail.evidence.item.itemId)
    : null;
  const stepErrKey = stepError ? rowKeyOf(stepError.launchId, stepError.itemId) : null;

  const winPillLabel =
    draft.window === '14d_auto'
      ? t('search.flt.win.14d_auto')
      : formatWinShort(draft.window, draft.dateFrom, draft.dateTo);

  const gNeutral = groupedTokens.filter((tok) => tok.kind === 'neutral');
  const gLaunch = groupedTokens.filter((tok) => tok.kind === 'launch');
  const gCase = groupedTokens.filter((tok) => tok.kind === 'case');
  const overflowGroups = [
    gNeutral.length > 0 ? { id: 'gen', kind: 'neutral' as const, tokens: gNeutral } : null,
    gLaunch.length > 0 ? { id: 'l', kind: 'launch' as const, tokens: gLaunch } : null,
    gCase.length > 0 ? { id: 'c', kind: 'case' as const, tokens: gCase } : null,
  ].filter((g): g is NonNullable<typeof g> => g !== null);

  const modalNode = (
    <div
      className="fte-backdrop"
      data-density={tableDensity}
      data-testid="fte-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={sheetRef}
        className="fte-sheet"
        data-testid="fte-dialog"
        data-layout-mode={layoutMode}
        data-canvas-width={canvasWidth}
        role="dialog"
        aria-modal="true"
        aria-labelledby="fte-dialog-title"
      >
        {/* ── 3-Band Fixed-Height Unified Command Header ── */}
        <header className="fte-header">
          {/* Band 1 */}
          <div className="fte-band-top">
            <div className="fte-top-left">
              <h1 id="fte-dialog-title" className="fte-title">
                <Icon name="search" size={14} />
                <span>{t('search.title')}</span>
              </h1>
              <span className="fte-sep-v" aria-hidden="true" />
              <span
                className="fte-project-pill"
                data-testid="fte-project-pill"
                title={project}
              >
                {project}
              </span>
              <div className="fte-ctx-wrap">
                <button
                  type="button"
                  className="fte-ctx-pill"
                  data-testid="fte-context-strip"
                  data-popover-trigger="context"
                  aria-expanded={activePopover === 'context'}
                  title={t('search.ctx.title')}
                  onClick={() =>
                    setActivePopover((prev) => (prev === 'context' ? null : 'context'))
                  }
                >
                  <LockIcon />
                  <span>
                    {t('search.ctx.locked')}
                    {dashboardContext.anchorLaunchId !== null
                      ? ` · #${dashboardContext.anchorLaunchId}`
                      : ''}
                  </span>
                </button>
                {activePopover === 'context' && (
                  <div
                    className="fte-popover"
                    data-testid="fte-popover-context"
                    role="region"
                    aria-label={t('search.ctx.title')}
                  >
                    <div className="fte-pop-head">
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: 'var(--green)' }}>
                        <LockIcon />
                        <span>{t('search.ctx.title')}</span>
                      </span>
                      <button
                        type="button"
                        className="fte-btn-xs fte-btn-xs--ghost"
                        aria-label={t('search.action.close')}
                        onClick={() => setActivePopover(null)}
                      >
                        <Icon name="close" size={11} />
                      </button>
                    </div>
                    <p className="fte-pop-note">{t('search.ctx.sub')}</p>
                    <dl className="fte-ctx-dl">
                      <dt>{t('search.ctx.project')}</dt>
                      <dd className="mono">{dashboardContext.project}</dd>
                      <dt>{t('search.ctx.workspace')}</dt>
                      <dd>{t(`pj.mode.${dashboardContext.mode}`)}</dd>
                      <dt>{t('search.ctx.scope')}</dt>
                      <dd>{dashboardContext.scopeLabel || '—'}</dd>
                      <dt>{t('search.ctx.anchor')}</dt>
                      <dd className="mono">
                        {dashboardContext.anchorLaunchId !== null
                          ? `#${dashboardContext.anchorLaunchId}`
                          : t('search.ctx.none')}
                      </dd>
                      <dt>{t('search.ctx.baseline')}</dt>
                      <dd className="mono">
                        {dashboardContext.baselineLaunchId !== null
                          ? `#${dashboardContext.baselineLaunchId}`
                          : t('search.ctx.none')}
                      </dd>
                      <dt>{t('search.ctx.localFilter')}</dt>
                      <dd>
                        {dashboardContext.shared.q.trim()
                          ? `“${dashboardContext.shared.q.trim()}”`
                          : t('search.ctx.localNone')}
                      </dd>
                      {sharedAttrTokens.length > 0 && (
                        <>
                          <dt>{t('search.ctx.sharedAttrs')}</dt>
                          <dd>{sharedAttrTokens.join(', ')}</dd>
                        </>
                      )}
                    </dl>
                  </div>
                )}
              </div>
            </div>

            <div className="fte-top-right">
              <button
                type="button"
                className="fte-btn-xs fte-btn-xs--ghost fte-hide-narrow"
                data-testid="fte-reset-btn"
                onClick={handleResetAll}
              >
                {t('search.action.resetAll')}
              </button>
              <button
                type="button"
                className="fte-btn-xs fte-btn-xs--ghost"
                data-testid="fte-close-btn"
                aria-label={t('search.action.close')}
                onClick={onClose}
              >
                <Icon name="close" size={13} />
              </button>
            </div>
          </div>

          {/* Band 2: Search Command Bar (div[role="search"] for RP iframe sandbox lacking allow-forms — DEF-S2-001) */}
          <div
            role="search"
            className="fte-band-cmd"
            aria-label={t('search.title')}
          >
            <div className="fte-cmd-box">
              <select
                className="fte-mode-sel"
                data-testid="fte-mode-select"
                aria-label={t('search.mode.aria')}
                value={draft.mode}
                onChange={(e) => {
                  const nextMode = e.target.value === 'testCaseId' ? 'testCaseId' : 'scenarioName';
                  setValidationError(null);
                  setDraft((prev) => ({ ...prev, mode: nextMode }));
                }}
              >
                <option value="scenarioName">{t('search.mode.scenarioName')}</option>
                <option value="testCaseId">{t('search.mode.testCaseId')}</option>
              </select>
              {isIdMode && (
                <span className="fte-exact-badge">{t('search.mode.exactBadge')}</span>
              )}
              <input
                ref={queryInputRef}
                type="text"
                className={`fte-query-input${isIdMode ? ' is-mono' : ''}`}
                data-testid="fte-query-input"
                value={draft.text}
                placeholder={t(
                  isIdMode ? 'search.placeholder.testCaseId' : 'search.placeholder.scenarioName',
                )}
                aria-label={t(
                  isIdMode ? 'search.mode.testCaseId' : 'search.mode.scenarioName',
                )}
                autoComplete="off"
                spellCheck={false}
                onChange={(e) => {
                  setValidationError(null);
                  setDraft((prev) => ({ ...prev, text: e.target.value }));
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    handleSubmitSearch();
                  }
                }}
              />
              {draft.text.length > 0 && (
                <button
                  type="button"
                  className="fte-clear-q"
                  data-testid="fte-clear-query-btn"
                  aria-label={t('search.action.clearQuery')}
                  title={t('search.action.clearQuery')}
                  onClick={() => {
                    setValidationError(null);
                    setDraft((prev) => ({ ...prev, text: '' }));
                    queryInputRef.current?.focus();
                  }}
                >
                  ×
                </button>
              )}
            </div>

            {searchLoading ? (
              <button
                key="fte-cancel"
                type="button"
                className="fte-cancel-btn"
                data-testid="fte-cancel-btn"
                onClick={handleCancelSearch}
              >
                <span className="fte-spinner" aria-hidden="true" />
                <span>{t('search.action.cancel')}</span>
              </button>
            ) : (
              <button
                key="fte-search"
                type="button"
                className={`btn btn--primary fte-search-btn${isDirty ? ' is-dirty' : ''}`}
                data-testid="fte-search-btn"
                onClick={handleSubmitSearch}
              >
                {isDirty ? (
                  <span className="fte-dirty-dot" aria-hidden="true" />
                ) : (
                  <Icon name="search" size={13} />
                )}
                <span>{t('search.action.search')}</span>
              </button>
            )}
          </div>

          {/* Band 3: Facet Pill Popovers + Bounded Single-Line Chip Tray */}
          <div className="fte-band-facets">
            <div className="fte-pills-group">
              {/* Status Popover */}
              <div className="fte-pill-wrap">
                <button
                  type="button"
                  className={`fte-pill${stCount > 0 ? ' has-val' : ''}`}
                  data-testid="fte-pill-status"
                  data-popover-trigger="status"
                  aria-expanded={activePopover === 'status'}
                  onClick={() => {
                    setOpenSuggestScope(null);
                    setActivePopover((prev) => (prev === 'status' ? null : 'status'));
                  }}
                >
                  <span>{t('search.flt.status')}</span>
                  {stCount > 0 && <span className="fte-pill-cnt">{stCount}</span>}
                  <span className="fte-pill-chev" aria-hidden="true">▾</span>
                  {pillDiffs.status && <span className="fte-pill-diff" aria-hidden="true" />}
                </button>
                {activePopover === 'status' && (
                  <div
                    className="fte-popover is-narrow"
                    data-testid="fte-popover-status"
                    role="region"
                    aria-label={t('search.flt.status')}
                  >
                    <div className="fte-pop-head">
                      <span>{t('search.flt.status')}</span>
                      <button
                        type="button"
                        className="fte-btn-xs fte-btn-xs--ghost"
                        aria-label={t('search.action.done')}
                        onClick={() => setActivePopover(null)}
                      >
                        <Icon name="close" size={11} />
                      </button>
                    </div>
                    <div className="fte-status-grid">
                      {ALL_SEARCHABLE_STATUSES.map((st) => {
                        const on = draft.statuses.includes(st);
                        return (
                          <button
                            key={st}
                            type="button"
                            className={`fte-status-toggle st-${st}`}
                            data-testid={`fte-status-${st}`}
                            aria-pressed={on}
                            onClick={() => {
                              setValidationError(null);
                              setDraft((prev) => ({
                                ...prev,
                                statuses: prev.statuses.includes(st)
                                  ? prev.statuses.filter((x) => x !== st)
                                  : [...prev.statuses, st],
                              }));
                            }}
                          >
                            {t(`search.st.${st}`)}
                          </button>
                        );
                      })}
                    </div>
                    <div className="fte-pop-foot">
                      <button
                        type="button"
                        className="fte-btn-xs fte-btn-xs--ghost"
                        onClick={() => setActivePopover(null)}
                      >
                        {t('search.action.done')}
                      </button>
                      <button
                        type="button"
                        className="fte-btn-xs fte-btn-xs--primary"
                        onClick={() => void executeFreshSearch(draft)}
                      >
                        {t('search.action.applySearch')}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Window Popover */}
              <div className="fte-pill-wrap">
                <button
                  type="button"
                  className={`fte-pill${draft.window !== '14d_auto' ? ' has-val' : ''}`}
                  data-testid="fte-pill-window"
                  data-popover-trigger="window"
                  aria-expanded={activePopover === 'window'}
                  onClick={() => {
                    setOpenSuggestScope(null);
                    setActivePopover((prev) => (prev === 'window' ? null : 'window'));
                  }}
                >
                  <span>{winPillLabel}</span>
                  <span className="fte-pill-chev" aria-hidden="true">▾</span>
                  {pillDiffs.window && <span className="fte-pill-diff" aria-hidden="true" />}
                </button>
                {activePopover === 'window' && (
                  <div
                    className="fte-popover is-narrow"
                    data-testid="fte-popover-window"
                    role="region"
                    aria-label={t('search.flt.window')}
                  >
                    <div className="fte-pop-head">
                      <span>{t('search.flt.window')}</span>
                      <button
                        type="button"
                        className="fte-btn-xs fte-btn-xs--ghost"
                        aria-label={t('search.action.done')}
                        onClick={() => setActivePopover(null)}
                      >
                        <Icon name="close" size={11} />
                      </button>
                    </div>
                    <select
                      className="pj-ctx-select"
                      style={{ width: '100%', maxWidth: 'none' }}
                      data-testid="fte-window-select"
                      aria-label={t('search.flt.window')}
                      value={draft.window}
                      onChange={(e) => {
                        setValidationError(null);
                        const nextWin = e.target.value as SearchDraftWindow;
                        setDraft((prev) => ({
                          ...prev,
                          window: nextWin,
                        }));
                      }}
                    >
                      {WINDOW_CHOICES.map((w) => (
                        <option key={w} value={w}>
                          {t(`search.flt.win.${w}`)}
                        </option>
                      ))}
                    </select>
                    {draft.window === 'custom' && (
                      <div className="fte-date-row">
                        <label>
                          <span>{t('search.flt.dateFrom')}</span>
                          <input
                            type="date"
                            data-testid="fte-date-from"
                            value={draft.dateFrom}
                            onChange={(e) => {
                              setValidationError(null);
                              setDraft((prev) => ({ ...prev, dateFrom: e.target.value }));
                            }}
                          />
                        </label>
                        <label>
                          <span>{t('search.flt.dateTo')}</span>
                          <input
                            type="date"
                            data-testid="fte-date-to"
                            value={draft.dateTo}
                            onChange={(e) => {
                              setValidationError(null);
                              setDraft((prev) => ({ ...prev, dateTo: e.target.value }));
                            }}
                          />
                        </label>
                      </div>
                    )}
                    <p className="fte-pop-note">{t('search.flt.windowNote')}</p>
                    <div className="fte-pop-foot">
                      <button
                        type="button"
                        className="fte-btn-xs fte-btn-xs--ghost"
                        onClick={() => setActivePopover(null)}
                      >
                        {t('search.action.done')}
                      </button>
                      <button
                        type="button"
                        className="fte-btn-xs fte-btn-xs--primary"
                        onClick={() => void executeFreshSearch(draft)}
                      >
                        {t('search.action.applySearch')}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Slate-Cobalt Launch Popover */}
              <div className="fte-pill-wrap">
                <button
                  type="button"
                  className="fte-pill is-launch"
                  data-testid="fte-pill-lattr"
                  data-popover-trigger="lattr"
                  aria-expanded={activePopover === 'lattr'}
                  onClick={() => {
                    setOpenSuggestScope(null);
                    setActivePopover((prev) => (prev === 'lattr' ? null : 'lattr'));
                  }}
                >
                  <span className="fte-pill-pip fte-pill-pip--launch">{launchPip}</span>
                  <span>{t('search.flt.launch')}</span>
                  {lCount > 0 && <span className="fte-pill-cnt">{lCount}</span>}
                  <span className="fte-pill-chev" aria-hidden="true">▾</span>
                  {pillDiffs.lattr && <span className="fte-pill-diff" aria-hidden="true" />}
                </button>
                {activePopover === 'lattr' && (
                  <div
                    className="fte-popover is-launch"
                    data-testid="fte-popover-lattr"
                    role="region"
                    aria-label={t('search.flt.launchSection')}
                  >
                    <div className="fte-pop-head">
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--ltag-fg)' }}>
                        <span className="fte-pill-pip fte-pill-pip--launch">{launchPip}</span>
                        <span>{t('search.flt.launchSection')}</span>
                      </span>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <span className="mono" style={{ fontSize: 10.5, color: 'var(--ltag-fg)' }}>
                          {draft.lattr.length} / {MAX_LATTR}
                        </span>
                        <button
                          type="button"
                          className="fte-btn-xs fte-btn-xs--ghost"
                          aria-label={t('search.action.done')}
                          onClick={() => {
                            setOpenSuggestScope(null);
                            setActivePopover(null);
                          }}
                        >
                          <Icon name="close" size={11} />
                        </button>
                      </span>
                    </div>

                    <div className="fte-logic-cue fte-logic-cue--launch" data-testid="fte-launch-logic-cue">
                      {t('search.flt.launchLogicCue')}
                    </div>

                    <div>
                      <label className="fte-pop-lbl" htmlFor="fte-ln-input">
                        {t('search.flt.launchName')}
                      </label>
                      <input
                        id="fte-ln-input"
                        type="text"
                        className="fte-pop-text"
                        data-testid="fte-launch-name-input"
                        value={draft.launchName}
                        placeholder={t('search.flt.launchNamePh')}
                        onChange={(e) => {
                          setValidationError(null);
                          setDraft((prev) => ({ ...prev, launchName: e.target.value }));
                        }}
                      />
                    </div>

                    <div>
                      <label className="fte-pop-lbl" htmlFor="fte-lattr-input">
                        {t('search.flt.launchTags')}
                      </label>
                      <div className="fte-tag-input-wrap">
                        <div className="fte-tag-input-row">
                          <input
                            ref={lattrInputRef}
                            id="fte-lattr-input"
                            type="text"
                            data-testid="fte-lattr-input"
                            value={lattrInput}
                            placeholder={t('search.flt.casePh').replace('layer:api', 'env:sit')}
                            autoComplete="off"
                            spellCheck={false}
                            onFocus={() => setOpenSuggestScope('launch')}
                            onChange={(e) => {
                              setLattrError(null);
                              setLattrInput(e.target.value);
                              setOpenSuggestScope('launch');
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                                e.preventDefault();
                                handleAddLaunchTag();
                              }
                            }}
                          />
                          <button
                            type="button"
                            className="fte-btn-xs"
                            data-testid="fte-lattr-add-btn"
                            onClick={() => handleAddLaunchTag()}
                          >
                            {t('search.flt.add')}
                          </button>
                        </div>

                        {openSuggestScope === 'launch' &&
                          (suggestState.loading || filteredSuggestions.length > 0) && (
                            <div
                              className="fte-suggest-menu"
                              data-testid="fte-lattr-suggestions"
                              role="listbox"
                            >
                              <div className="fte-suggest-head">
                                {suggestState.loading
                                  ? t('search.flt.suggestLoading')
                                  : suggestState.kind === 'values' && suggestState.key
                                    ? t('search.flt.suggestHeadValues', { key: suggestState.key })
                                    : t('search.flt.suggestHeadKeys')}
                              </div>
                              {filteredSuggestions.map((item) => (
                                <button
                                  key={item}
                                  type="button"
                                  className="fte-suggest-item"
                                  onMouseDown={(e) => e.preventDefault()}
                                  onClick={() => {
                                    if (suggestState.kind === 'keys') {
                                      setLattrInput(`${item}:`);
                                      setLattrError(null);
                                      lattrInputRef.current?.focus();
                                    } else if (suggestState.key) {
                                      handleAddLaunchTag(`${suggestState.key}:${item}`);
                                    }
                                  }}
                                >
                                  <span>
                                    {suggestState.kind === 'values' && suggestState.key
                                      ? `${suggestState.key}:${item}`
                                      : `${item}:`}
                                  </span>
                                </button>
                              ))}
                            </div>
                          )}
                      </div>

                      {lattrError && (
                        <div className="fte-tag-err" data-testid="fte-lattr-error" role="alert">
                          {lattrError}
                        </div>
                      )}
                      {launchPopoverTokens.length > 0 && (
                        <div className="fte-pop-chips" style={{ marginTop: 6 }}>
                          {renderTokensWithAnd(launchPopoverTokens)}
                        </div>
                      )}
                      <div className="fte-pop-note" style={{ marginTop: 5 }}>
                        {activeOrKey && (
                          <>
                            <strong style={{ color: 'var(--ltag-fg)' }}>
                              {t('search.flt.orActive', { key: activeOrKey })}
                            </strong>
                            {' · '}
                          </>
                        )}
                        {openSuggestScope === 'launch' && suggestState.unavailable
                          ? t('search.flt.suggestUnavailable')
                          : t('search.flt.launchRule')}
                      </div>
                    </div>

                    <label className="fte-checkbox-row">
                      <input
                        type="checkbox"
                        data-testid="fte-include-interrupted"
                        checked={draft.includeInterrupted}
                        onChange={(e) => {
                          setValidationError(null);
                          setDraft((prev) => ({
                            ...prev,
                            includeInterrupted: e.target.checked,
                          }));
                        }}
                      />
                      <span>{t('search.flt.includeInterrupted')}</span>
                    </label>

                    <div className="fte-pop-foot">
                      <button
                        type="button"
                        className="fte-btn-xs fte-btn-xs--ghost"
                        onClick={() => {
                          setOpenSuggestScope(null);
                          setActivePopover(null);
                        }}
                      >
                        {t('search.action.done')}
                      </button>
                      <button
                        type="button"
                        className="fte-btn-xs fte-btn-xs--primary"
                        onClick={() => void executeFreshSearch(draft)}
                      >
                        {t('search.action.applySearch')}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Plum-Indigo Case Popover (defect subtype, iattr AND-only max 5, hasRetries) */}
              <div className="fte-pill-wrap">
                <button
                  type="button"
                  className="fte-pill is-case"
                  data-testid="fte-pill-iattr"
                  data-popover-trigger="iattr"
                  aria-expanded={activePopover === 'iattr'}
                  onClick={() => {
                    setOpenSuggestScope(null);
                    setActivePopover((prev) => (prev === 'iattr' ? null : 'iattr'));
                  }}
                >
                  <span className="fte-pill-pip fte-pill-pip--case">{casePip}</span>
                  <span>{t('search.flt.case')}</span>
                  {cCount > 0 && <span className="fte-pill-cnt">{cCount}</span>}
                  <span className="fte-pill-chev" aria-hidden="true">▾</span>
                  {pillDiffs.iattr && <span className="fte-pill-diff" aria-hidden="true" />}
                </button>
                {activePopover === 'iattr' && (
                  <div
                    className="fte-popover is-case"
                    data-testid="fte-popover-iattr"
                    role="region"
                    aria-label={t('search.flt.caseSection')}
                  >
                    <div className="fte-pop-head">
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--itag-fg)' }}>
                        <span className="fte-pill-pip fte-pill-pip--case">{casePip}</span>
                        <span>{t('search.flt.caseSection')}</span>
                      </span>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <span className="mono" style={{ fontSize: 10.5, color: 'var(--itag-fg)' }}>
                          {draft.iattr.length} / {MAX_IATTR}
                        </span>
                        <button
                          type="button"
                          className="fte-btn-xs fte-btn-xs--ghost"
                          aria-label={t('search.action.done')}
                          onClick={() => {
                            setOpenSuggestScope(null);
                            setActivePopover(null);
                          }}
                        >
                          <Icon name="close" size={11} />
                        </button>
                      </span>
                    </div>

                    <div className="fte-logic-cue fte-logic-cue--case" data-testid="fte-case-logic-cue">
                      {t('search.flt.caseLogicCue')}
                    </div>

                    <div>
                      <span className="fte-pop-lbl">
                        {t('search.flt.defect')} · {t('search.flt.defectHint')}
                      </span>
                      <div className="fte-status-grid">
                        {defectOptions.map((df) => {
                          const on = draft.issueTypes.includes(df.locator);
                          return (
                            <button
                              key={df.locator}
                              type="button"
                              className="fte-def-toggle"
                              data-toggle-defect={df.locator}
                              aria-pressed={on}
                              title={`${df.shortName} · ${df.longName} (${df.locator})`}
                              onClick={() => {
                                setValidationError(null);
                                setDraft((prev) => ({
                                  ...prev,
                                  issueTypes: prev.issueTypes.includes(df.locator)
                                    ? prev.issueTypes.filter((x) => x !== df.locator)
                                    : [...prev.issueTypes, df.locator],
                                }));
                              }}
                            >
                              {df.shortName}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <label className="fte-pop-lbl" htmlFor="fte-iattr-input">
                        {t('search.flt.caseTags')}
                      </label>
                      <div className="fte-tag-input-wrap">
                        <div className="fte-tag-input-row">
                          <input
                            ref={iattrInputRef}
                            id="fte-iattr-input"
                            type="text"
                            data-testid="fte-iattr-input"
                            value={iattrInput}
                            placeholder={t('search.flt.casePh')}
                            autoComplete="off"
                            spellCheck={false}
                            onFocus={() => setOpenSuggestScope('case')}
                            onChange={(e) => {
                              setIattrError(null);
                              setIattrInput(e.target.value);
                              setOpenSuggestScope('case');
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                                e.preventDefault();
                                handleAddCaseTag();
                              }
                            }}
                          />
                          <button
                            type="button"
                            className="fte-btn-xs"
                            data-testid="fte-iattr-add-btn"
                            onClick={() => handleAddCaseTag()}
                          >
                            {t('search.flt.add')}
                          </button>
                        </div>

                        {openSuggestScope === 'case' &&
                          (suggestState.loading || filteredSuggestions.length > 0) && (
                            <div
                              className="fte-suggest-menu"
                              data-testid="fte-iattr-suggestions"
                              role="listbox"
                            >
                              <div className="fte-suggest-head">
                                {suggestState.loading
                                  ? t('search.flt.suggestLoading')
                                  : suggestState.kind === 'values' && suggestState.key
                                    ? t('search.flt.suggestHeadValues', { key: suggestState.key })
                                    : t('search.flt.suggestHeadKeys')}
                              </div>
                              {filteredSuggestions.map((item) => (
                                <button
                                  key={item}
                                  type="button"
                                  className="fte-suggest-item"
                                  onMouseDown={(e) => e.preventDefault()}
                                  onClick={() => {
                                    if (suggestState.kind === 'keys') {
                                      setIattrInput(`${item}:`);
                                      setIattrError(null);
                                      iattrInputRef.current?.focus();
                                    } else if (suggestState.key) {
                                      handleAddCaseTag(`${suggestState.key}:${item}`);
                                    }
                                  }}
                                >
                                  <span>
                                    {suggestState.kind === 'values' && suggestState.key
                                      ? `${suggestState.key}:${item}`
                                      : `${item}:`}
                                  </span>
                                </button>
                              ))}
                            </div>
                          )}
                      </div>

                      {iattrError && (
                        <div className="fte-tag-err" data-testid="fte-iattr-error" role="alert">
                          {iattrError}
                        </div>
                      )}
                      {casePopoverTokens.length > 0 && (
                        <div className="fte-pop-chips" style={{ marginTop: 6 }}>
                          {renderTokensWithAnd(casePopoverTokens)}
                        </div>
                      )}
                      {openSuggestScope === 'case' && suggestState.unavailable && (
                        <div className="fte-pop-note" style={{ marginTop: 5 }}>
                          {t('search.flt.suggestUnavailable')}
                        </div>
                      )}
                    </div>

                    <label className="fte-checkbox-row">
                      <input
                        type="checkbox"
                        data-testid="fte-has-retries"
                        checked={draft.hasRetries}
                        onChange={(e) => {
                          setValidationError(null);
                          setDraft((prev) => ({ ...prev, hasRetries: e.target.checked }));
                        }}
                      />
                      <span>{t('search.flt.hasRetries')}</span>
                    </label>

                    <div className="fte-pop-foot">
                      <button
                        type="button"
                        className="fte-btn-xs fte-btn-xs--ghost"
                        onClick={() => {
                          setOpenSuggestScope(null);
                          setActivePopover(null);
                        }}
                      >
                        {t('search.action.done')}
                      </button>
                      <button
                        type="button"
                        className="fte-btn-xs fte-btn-xs--primary"
                        onClick={() => void executeFreshSearch(draft)}
                      >
                        {t('search.action.applySearch')}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <span className="fte-sep-v" aria-hidden="true" />

            {/* Single-line bounded chip tray */}
            <div ref={chipsZoneRef} className="fte-chips-zone" data-testid="fte-chips-zone">
              <div ref={chipsTrackRef} className="fte-chips-track" data-testid="fte-active-chips">
                {groupedTokens.length > 0 ? (
                  renderTokensWithAnd(groupedTokens, true)
                ) : (
                  <span className="fte-no-chips">{t('search.flt.win.14d_auto')}</span>
                )}
              </div>

              <div
                ref={chipMoreWrapRef}
                className="fte-chip-more-wrap"
                hidden={groupedTokens.length === 0}
              >
                <button
                  ref={chipMoreBtnRef}
                  type="button"
                  className="fte-chip-more"
                  data-testid="fte-chips-overflow-btn"
                  data-popover-trigger="chips"
                  aria-expanded={activePopover === 'chips'}
                  onClick={() =>
                    setActivePopover((prev) => (prev === 'chips' ? null : 'chips'))
                  }
                />
                {activePopover === 'chips' && (
                  <div
                    className="fte-popover is-wide is-right"
                    data-testid="fte-chips-overflow-popover"
                    role="region"
                    aria-label={t('search.chips.allTitle', { n: rawDiffChips.length })}
                  >
                    <div className="fte-pop-head">
                      <span>{t('search.chips.allTitle', { n: rawDiffChips.length })}</span>
                      <button
                        type="button"
                        className="fte-btn-xs fte-btn-xs--ghost"
                        aria-label={t('search.action.done')}
                        onClick={() => setActivePopover(null)}
                      >
                        <Icon name="close" size={11} />
                      </button>
                    </div>
                    <p className="fte-pop-note">{t('search.chips.allSub')}</p>

                    {overflowGroups.map((grp, gIdx) => (
                      <Fragment key={grp.id}>
                        {gIdx > 0 && (
                          <div className="fte-group-and-div" aria-hidden="true">
                            {t('search.op.and')}
                          </div>
                        )}
                        <div className="fte-pop-group">
                          <div
                            className="fte-pop-group-h"
                            style={{
                              color:
                                grp.kind === 'launch'
                                  ? 'var(--ltag-fg)'
                                  : grp.kind === 'case'
                                    ? 'var(--itag-fg)'
                                    : undefined,
                            }}
                          >
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                              {grp.kind === 'launch' && (
                                <span className="fte-pill-pip fte-pill-pip--launch">
                                  {launchPip}
                                </span>
                              )}
                              {grp.kind === 'case' && (
                                <span className="fte-pill-pip fte-pill-pip--case">
                                  {casePip}
                                </span>
                              )}
                              <span>
                                {grp.kind === 'launch'
                                  ? t('search.chips.groupLaunch')
                                  : grp.kind === 'case'
                                    ? t('search.chips.groupCase')
                                    : t('search.chips.groupGeneral')}
                              </span>
                            </span>
                          </div>
                          <div className="fte-pop-chips">{renderTokensWithAnd(grp.tokens)}</div>
                        </div>
                      </Fragment>
                    ))}

                    <div className="fte-pop-foot">
                      {isDirty ? (
                        <button
                          type="button"
                          className="fte-btn-xs fte-btn-xs--ghost"
                          data-testid="fte-chips-discard-btn"
                          onClick={() => {
                            handleDiscardDraft();
                            setActivePopover(null);
                          }}
                        >
                          {t('search.action.discardDraft')}
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="fte-btn-xs fte-btn-xs--ghost"
                          onClick={() => setActivePopover(null)}
                        >
                          {t('search.action.done')}
                        </button>
                      )}
                      <button
                        type="button"
                        className="fte-btn-xs fte-btn-xs--primary"
                        onClick={() => void executeFreshSearch(draft)}
                      >
                        {t('search.action.applySearch')}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {isDirty && (
              <div className="fte-draft-trail">
                <span
                  className="fte-dirty-pill"
                  data-testid="fte-dirty-indicator"
                  title={t('search.dirty.tip')}
                >
                  <span className="fte-dirty-dot" aria-hidden="true" />
                  <span>{t('search.dirty.badge')}</span>
                </span>
                <button
                  type="button"
                  className="fte-btn-xs fte-btn-xs--ghost"
                  data-testid="fte-discard-draft-btn"
                  title={t('search.action.discardDraft')}
                  onClick={handleDiscardDraft}
                >
                  {t('search.action.discard')}
                </button>
              </div>
            )}
          </div>
        </header>

        {/* Client / 400 Validation Error Bar */}
        {validationError && (
          <div className="fte-val-bar" data-testid="fte-validation-error" role="alert">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <WarnIcon />
              <span>{validationError}</span>
            </span>
            <button
              type="button"
              className="fte-btn-xs fte-btn-xs--ghost fte-btn-xs--danger"
              aria-label={t('search.action.dismiss')}
              onClick={() => setValidationError(null)}
            >
              ×
            </button>
          </div>
        )}

        {/* ── Adaptive Canvas (measured by ResizeObserver) ── */}
        <div
          ref={canvasRef}
          className="fte-canvas"
          data-testid="fte-canvas"
          data-layout-mode={layoutMode}
          data-canvas-width={canvasWidth}
        >
          {layoutMode !== 'expand' && (
            <div
              className="fte-results-pane"
              onMouseDown={onResultsMouseDown}
              onMouseUp={onResultsMouseUp}
            >
              {/* Inline Non-Destructive Error / Conflict / Busy Banner */}
              {banner && (
                <div
                  className={`fte-notice fte-notice--${banner.tone}`}
                  data-testid={`fte-banner-${banner.kind}`}
                  role={banner.tone === 'info' ? 'status' : 'alert'}
                >
                  <span className="fte-notice-body">
                    {banner.tone !== 'info' && <WarnIcon />}
                    <span>
                      {banner.kind === 'busy_429'
                        ? busySecondsLeft > 0
                          ? t(
                              currentResult !== null
                                ? 'search.banner.busyCountdown'
                                : 'search.banner.busyCountdownEmpty',
                              { seconds: busySecondsLeft },
                            )
                          : t(
                              currentResult !== null
                                ? 'search.banner.busyReady'
                                : 'search.banner.busyReadyEmpty',
                            )
                        : banner.message}
                    </span>
                  </span>
                  <span className="fte-notice-actions">
                    {(banner.kind === 'anchor_modified' || banner.kind === 'anchor_deleted') &&
                      banner.canOptInBoundedFallback && (
                        <button
                          type="button"
                          className="fte-btn-xs fte-btn-xs--primary"
                          data-testid="fte-optin-path-d-btn"
                          disabled={searchLoading}
                          onClick={handleOptInBoundedFallback}
                        >
                          {t('search.action.searchNewest18')}
                        </button>
                      )}
                    {banner.kind === 'session_refresh' && (
                      <button
                        type="button"
                        className="fte-btn-xs fte-btn-xs--primary"
                        data-testid="fte-refresh-session-btn"
                        disabled={searchLoading}
                        onClick={handleRefreshSession}
                      >
                        {t('search.action.refresh')}
                      </button>
                    )}
                    {banner.kind === 'busy_429' && (
                      <button
                        type="button"
                        className="fte-btn-xs fte-btn-xs--primary"
                        data-testid="fte-retry-busy-btn"
                        disabled={searchLoading || busySecondsLeft > 0}
                        onClick={handleRetryBannerAction}
                      >
                        {t('search.action.retry')}
                      </button>
                    )}
                    {(banner.kind === 'timeout' ||
                      banner.kind === 'unavailable' ||
                      banner.kind === 'generic') && (
                      <button
                        type="button"
                        className="fte-btn-xs"
                        data-testid="fte-retry-btn"
                        disabled={searchLoading}
                        onClick={handleRetryBannerAction}
                      >
                        {t('search.action.retry')}
                      </button>
                    )}
                    <button
                      type="button"
                      className="fte-btn-xs fte-btn-xs--ghost"
                      aria-label={t('search.action.dismiss')}
                      onClick={() => setBanner(null)}
                    >
                      ×
                    </button>
                  </span>
                </div>
              )}

              {/* Path D / Partial Coverage / URL Budget / Warning Disclosures */}
              {responseDisclosures.map((d) => (
                <div
                  key={d.key}
                  className={`fte-notice fte-notice--${d.tone}`}
                  data-testid={d.testId}
                  role="status"
                >
                  <span className="fte-notice-body">
                    <Icon name="info" size={13} />
                    <span>{d.text}</span>
                  </span>
                </div>
              ))}

              {/* In-flight loading bar preserving existing rows */}
              {searchLoading && (
                <div className="fte-loading-bar" data-testid="fte-loading-bar" role="status">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                    <span className="fte-spinner" aria-hidden="true" />
                    <span>{t('search.loading')}</span>
                  </span>
                  <button
                    type="button"
                    className="fte-btn-xs"
                    onClick={handleCancelSearch}
                  >
                    {t('search.action.cancel')}
                  </button>
                </div>
              )}

              {!currentResult ? (
                <div className="fte-empty" data-testid="fte-empty-ready">
                  <h3>{t('search.empty.readyTitle', { project })}</h3>
                  <p>{t('search.empty.readyBody')}</p>
                  <div className="fte-empty-actions">
                    <button
                      type="button"
                      className="btn btn--sm btn--primary"
                      disabled={searchLoading}
                      onClick={() => {
                        const quick: SearchDraftQuery = {
                          ...createEmptySearchDraft(''),
                          window: '7d',
                          statuses: ['FAILED'],
                        };
                        setDraft(quick);
                        void executeFreshSearch(quick);
                      }}
                    >
                      {t('search.action.tryLast7d')}
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {/* Concise non-repetitive coverage subbar (FINAL-08) */}
                  {summaryMeta && (
                    <div
                      className="fte-subbar"
                      data-testid="fte-summary-bar"
                      aria-live="polite"
                    >
                      <div className="fte-summary-wrap">
                        <strong
                          className="fte-summary-txt num"
                          data-testid="fte-summary"
                          title={summaryMeta.tip}
                        >
                          {summaryMeta.text}
                        </strong>
                        {summaryMeta.badgeLabel && (
                          <span
                            className={`fte-meta-badge ${summaryMeta.badgeCls}`}
                            data-testid="fte-coverage-badge"
                            data-total-accuracy={summaryMeta.accuracy}
                            title={summaryMeta.badgeTip || undefined}
                          >
                            {summaryMeta.badgeLabel}
                          </span>
                        )}
                        {summaryMeta.showCompanionCap && (
                          <span
                            className="fte-meta-badge cov-partial"
                            data-testid="fte-partial-cap-badge"
                            title={summaryMeta.companionCapTip}
                          >
                            {t(
                              isSplit ? 'search.cov.partialCapCompact' : 'search.cov.partialCap',
                              {
                                covered: fmtCount(currentResult.coverage.coveredLaunchCount),
                                candidates: fmtCount(currentResult.coverage.candidateLaunchCount),
                              },
                            )}
                          </span>
                        )}
                      </div>

                      <label className="fte-sort-wrap">
                        <span className="fte-sort-lbl">{t('search.sort.label')}</span>
                        <select
                          className="pj-ctx-select fte-sort-select"
                          data-testid="fte-sort-select"
                          aria-label={t('search.sort.label')}
                          value="startTime_desc"
                          onChange={() => {
                            // Only startTime_desc is enabled in MVP; gated candidates are disabled.
                          }}
                        >
                          <option value="startTime_desc">
                            {t('search.sort.startTime_desc')}
                          </option>
                          {GATED_SORT_KEYS.map((sk) => (
                            <option key={sk} value={sk} disabled>
                              {t(`search.sort.${sk}`)}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                  )}

                  {pageRows.length === 0 ? (
                    <div className="fte-empty" data-testid="fte-empty-nomatch">
                      <h3>{t('search.empty.noMatchTitle')}</h3>
                      <p>
                        {isSearchCoverageCapped(currentResult.coverage)
                          ? t('search.empty.noMatchBodyCapped', {
                              covered: fmtCount(currentResult.coverage.coveredLaunchCount),
                              candidates: fmtCount(currentResult.coverage.candidateLaunchCount),
                            })
                          : t('search.empty.noMatchBody')}
                      </p>
                      <div className="fte-empty-actions">
                        <button
                          type="button"
                          className="btn btn--sm"
                          onClick={handleResetAll}
                        >
                          {t('search.action.resetAll')}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div
                      ref={tableScrollRef}
                      className="fte-scroll"
                      data-testid="fte-table-scroll"
                    >
                      {isSplit ? (
                        /* Split Compact Sunken Rail List (FINAL-04 + FINAL-07) */
                        <div
                          className="fte-split-list"
                          data-testid="fte-split-list"
                          role="list"
                        >
                          {pageRows.map((row, idx) => {
                            const rKey = rowKeyOf(row.launchId, row.itemId);
                            const isAct = activeRowKey === rKey;
                            const isFailed = rowErrors.has(rKey) || stepErrKey === rKey;
                            const rankEntry = tagRankMap.get(rKey);
                            const topL = rankEntry?.launch.ranked[0] ?? null;
                            const topC = rankEntry?.case.ranked[0] ?? null;
                            const excl = formatExclusionBadge(row.navigation.exclusionReason);
                            const hasMeta = Boolean(
                              row.paramsLabel ||
                                row.testCaseId ||
                                row.hasRetries ||
                                row.pageDuplicateInLaunch ||
                                isFailed,
                            );

                            return (
                              <div
                                key={row.physicalKey}
                                className={`fte-split-item${isAct ? ' is-active' : ''}${isFailed ? ' is-unavailable-attempt' : ''}`}
                                role="listitem"
                                data-testid={`fte-row-${row.launchId}-${row.itemId}`}
                                aria-current={isAct ? 'true' : undefined}
                                data-attempt-unavailable={isFailed ? 'true' : undefined}
                                onClick={(e) => handleSplitCardClick(e, row, idx)}
                              >
                                <div className="fte-split-r1">
                                  <button
                                    type="button"
                                    className="fte-split-title"
                                    data-testid={`fte-row-link-${row.launchId}-${row.itemId}`}
                                    onClick={() =>
                                      void openExecutionPreview(row, idx, {
                                        fromStepper: Boolean(activeDetail),
                                      })
                                    }
                                  >
                                    {row.displayName || row.name}
                                  </button>
                                  <span className="fte-split-st">
                                    <span className={`fte-status-pill is-sm ${row.status}`}>
                                      {t(`search.st.${row.status}`)}
                                    </span>
                                    {row.defect && (
                                      <span
                                        className={`fte-def-tag ${row.defect.typeRef}`}
                                        style={{ fontSize: 9.5 }}
                                        title={row.defect.longName}
                                      >
                                        {row.defect.shortName}
                                      </span>
                                    )}
                                  </span>
                                </div>

                                <div className="fte-split-r2">
                                  <span className="fte-split-lnch">
                                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                      {row.launch.name}
                                    </span>
                                    <span className="mono fte-selectable" data-no-row-open="1">
                                      #{row.launchId}
                                    </span>
                                    {excl && <span className={excl.cls}>{excl.label}</span>}
                                  </span>
                                  <span className="fte-split-time">
                                    {fmtShortDateTime(row.startTime, dateFmt)} ·{' '}
                                    {fmtDurationMs(row.finalDurationMs)}
                                  </span>
                                </div>

                                {hasMeta && (
                                  <div className="fte-split-r3">
                                    {isFailed && (
                                      <span
                                        className="fte-unavail-pill"
                                        data-testid={`fte-split-unavail-${row.launchId}-${row.itemId}`}
                                      >
                                        {t('search.row.unavailBadge')}
                                      </span>
                                    )}
                                    {row.paramsLabel && (
                                      <span className="fte-param-pill fte-selectable" data-no-row-open="1">
                                        {row.paramsLabel}
                                      </span>
                                    )}
                                    {row.testCaseId && (
                                      <span className="fte-tcid fte-selectable" data-no-row-open="1">
                                        {row.testCaseId}
                                      </span>
                                    )}
                                    {row.hasRetries && (
                                      <span className="fte-meta-badge">
                                        {t('search.row.retries', { n: row.attemptCount })}
                                      </span>
                                    )}
                                    {row.pageDuplicateInLaunch && (
                                      <span
                                        className="fte-meta-badge dup"
                                        title={t('search.row.dupId')}
                                      >
                                        2× ID
                                      </span>
                                    )}
                                  </div>
                                )}

                                {(topL || topC) && (
                                  <div className="fte-split-tags">
                                    {topL && (
                                      <span
                                        className={`fte-row-tag launch${topL.tier <= 1 ? ' is-diff' : ''}`}
                                        title={truncateTooltip(topL.tag)}
                                      >
                                        <em>{launchPip}</em>
                                        <span className="fte-row-tag-txt">{topL.tag}</span>
                                      </span>
                                    )}
                                    {topC && (
                                      <span
                                        className={`fte-row-tag case${topC.tier <= 1 ? ' is-diff' : ''}`}
                                        title={truncateTooltip(topC.tag)}
                                      >
                                        <em>{casePip}</em>
                                        <span className="fte-row-tag-txt">{topC.tag}</span>
                                      </span>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        /* Browse Table (FINAL-01..03: Scenario | Status | Executed | Launch | Tags | RP) */
                        <table className="fte-table" data-testid="fte-results-table">
                          <colgroup>
                            <col />
                            <col className="fte-col-stat" />
                            <col className="fte-col-exec" />
                            <col className="fte-col-lnch" />
                            <col className="fte-col-tags" />
                            <col className="fte-col-rp" />
                          </colgroup>
                          <thead>
                            <tr>
                              <th data-col="scenario">{t('search.col.scenario')}</th>
                              <th data-col="status">{t('search.col.status')}</th>
                              <th data-col="executed">{t('search.col.executed')}</th>
                              <th data-col="launch">{t('search.col.launch')}</th>
                              <th data-col="tags" title={t('search.col.tagsTip')}>
                                {t('search.col.tags')}
                              </th>
                              <th data-col="rp" className="is-center">
                                {t('search.col.rp')}
                              </th>
                            </tr>
                          </thead>
                          <tbody onDoubleClick={handleBrowseTableDoubleClick}>
                            {pageRows.map((row, idx) => {
                              const rKey = rowKeyOf(row.launchId, row.itemId);
                              const isAct = activeRowKey === rKey;
                              const isRet = returningRowKey === rKey;
                              const rowErr = rowErrors.get(rKey);
                              const rankEntry = tagRankMap.get(rKey);
                              const excl = formatExclusionBadge(row.navigation.exclusionReason);
                              const rpItemHref = resolveRowRpItemUrl(row);

                              return (
                                <Fragment key={row.physicalKey}>
                                  <tr
                                    data-testid={`fte-row-${row.launchId}-${row.itemId}`}
                                    data-row-key={rKey}
                                    data-row-idx={idx}
                                    className={`fte-browse-row${isAct ? ' is-active' : ''}${isRet ? ' is-returning' : ''}${rowErr ? ' is-unavail-row' : ''}`}
                                  >
                                    <td>
                                      <button
                                        type="button"
                                        className="fte-sc-btn"
                                        data-testid={`fte-row-link-${row.launchId}-${row.itemId}`}
                                        onClick={() => void openExecutionPreview(row, idx)}
                                      >
                                        {row.displayName || row.name}
                                      </button>
                                      <div className="fte-sc-meta">
                                        {row.paramsLabel && (
                                          <span
                                            className="fte-param-pill fte-selectable"
                                            data-no-row-open="1"
                                          >
                                            {row.paramsLabel}
                                          </span>
                                        )}
                                        {row.testCaseId && (
                                          <span
                                            className="fte-tcid fte-selectable"
                                            data-no-row-open="1"
                                          >
                                            {row.testCaseId}
                                          </span>
                                        )}
                                        <span className="fte-item-id fte-selectable" data-no-row-open="1">
                                          #{row.itemId}
                                        </span>
                                        {row.hasRetries && (
                                          <span className="fte-meta-badge">
                                            {t('search.row.retries', { n: row.attemptCount })}
                                          </span>
                                        )}
                                        {row.pageDuplicateInLaunch && (
                                          <span
                                            className="fte-meta-badge dup"
                                            title={t('search.row.dupId')}
                                          >
                                            2× ID
                                          </span>
                                        )}
                                        {rowErr && (
                                          <span className="fte-unavail-pill">
                                            {t('search.row.unavailBadge')}
                                          </span>
                                        )}
                                      </div>
                                    </td>

                                    <td>
                                      <div className="fte-stat-inline">
                                        <span className={`fte-status-pill ${row.status}`}>
                                          {t(`search.st.${row.status}`)}
                                        </span>
                                        {row.defect && (
                                          <span
                                            className={`fte-def-tag ${row.defect.typeRef}`}
                                            title={row.defect.longName}
                                          >
                                            {row.defect.shortName}
                                          </span>
                                        )}
                                      </div>
                                    </td>

                                    <td>
                                      <div className="fte-exec-time">
                                        {fmtShortDateTime(row.startTime, dateFmt)}
                                      </div>
                                      <div className="fte-exec-dur">
                                        {fmtDurationMs(row.finalDurationMs)}
                                      </div>
                                    </td>

                                    <td>
                                      <div className="fte-lnch-name">{row.launch.name}</div>
                                      <div className="fte-lnch-sub">
                                        <span className="mono fte-selectable" data-no-row-open="1">
                                          #{row.launchId}
                                        </span>
                                        {excl && <span className={excl.cls}>{excl.label}</span>}
                                      </div>
                                    </td>

                                    <td>
                                      {rankEntry && (
                                        <div className="fte-row-tag-lines">
                                          {renderDiffTagLine(rankEntry.launch, 'launch')}
                                          {renderDiffTagLine(rankEntry.case, 'case')}
                                        </div>
                                      )}
                                    </td>

                                    <td className="is-center">
                                      <a
                                        className="fte-rp-link"
                                        href={rpItemHref}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        title={t('search.row.openRp')}
                                        aria-label={`${t('search.row.openRp')} #${row.itemId}`}
                                        onClick={(e) => e.stopPropagation()}
                                      >
                                        ↗
                                      </a>
                                    </td>
                                  </tr>

                                  {rowErr && (
                                    <tr
                                      className="fte-row-err-tr"
                                      data-testid={`fte-row-error-${row.launchId}-${row.itemId}`}
                                    >
                                      <td colSpan={6}>
                                        <div className="fte-row-err" role="alert">
                                          <span>
                                            {formatSearchItemError(rowErr, row.itemId, row.launchId)}
                                          </span>
                                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                                            <a
                                              href={rpItemHref}
                                              target="_blank"
                                              rel="noopener noreferrer"
                                            >
                                              {t('search.row.openRp')} ↗
                                            </a>
                                            <button
                                              type="button"
                                              className="fte-btn-xs fte-btn-xs--ghost fte-btn-xs--danger"
                                              aria-label={t('search.action.dismiss')}
                                              onClick={() =>
                                                setRowErrors((prev) => {
                                                  const next = new Map(prev);
                                                  next.delete(rKey);
                                                  return next;
                                                })
                                              }
                                            >
                                              ×
                                            </button>
                                          </span>
                                        </div>
                                      </td>
                                    </tr>
                                  )}
                                </Fragment>
                              );
                            })}
                          </tbody>
                        </table>
                      )}
                    </div>
                  )}

                  {/* Cursor-Aware Pagination Footer */}
                  <footer className={`fte-footer${isSplit ? ' is-compact' : ''}`}>
                    <div className="fte-foot-left">
                      <span
                        className="num"
                        style={{ whiteSpace: 'nowrap', fontWeight: 580, color: 'var(--ink-2)' }}
                        data-testid="fte-page-info"
                      >
                        {pageRows.length === 0
                          ? t('search.pg.pageOnly', { page: fmtCount(page) })
                          : isSplit
                            ? `${fmtCount(fromIndex)}–${fmtCount(toIndex)}`
                            : t('search.pg.clean', {
                                page: fmtCount(page),
                                from: fmtCount(fromIndex),
                                to: fmtCount(toIndex),
                              })}
                      </span>
                      {!isSplit && pageRows.length > 0 && (
                        <>
                          <span className="fte-foot-dot" aria-hidden="true">·</span>
                          <span className="fte-foot-hint" data-testid="fte-dblclick-hint">
                            {t('search.pg.dblClickHint')}
                          </span>
                        </>
                      )}
                    </div>

                    <div className="fte-foot-right">
                      <label
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          fontSize: 11,
                          color: 'var(--fte-ink-3)',
                        }}
                      >
                        {!isSplit && <span>{t('search.pg.rowsPerPage')}</span>}
                        <select
                          className="pj-ctx-select"
                          style={{ height: 24, fontSize: 11 }}
                          data-testid="fte-page-size-select"
                          aria-label={t('search.pg.rowsPerPage')}
                          value={pageSize}
                          disabled={searchLoading}
                          onChange={(e) => {
                            const nextSz = Number(e.target.value) as SearchPageSize;
                            if (!PAGE_SIZE_OPTIONS.includes(nextSz)) return;
                            setPageSize(nextSz);
                            if (applied) {
                              void executeFreshSearch(applied, {
                                pageSize: nextSz,
                                fallbackMode,
                              });
                            }
                          }}
                        >
                          {PAGE_SIZE_OPTIONS.map((sz) => (
                            <option key={sz} value={sz}>
                              {sz}
                            </option>
                          ))}
                        </select>
                      </label>

                      <nav className="fte-pager" aria-label={t('search.pg.aria')}>
                        <button
                          type="button"
                          className="fte-page-btn"
                          data-testid="fte-page-prev"
                          aria-label={t('search.pg.prev')}
                          disabled={searchLoading || page <= 1 || !pageCacheRef.current.has(page - 1)}
                          onClick={() => void goToPage(page - 1)}
                        >
                          {isSplit ? '←' : `← ${t('search.pg.prev')}`}
                        </button>

                        {!isSplit && cachedPageNumbers.length <= 6 ? (
                          cachedPageNumbers.map((pn) => (
                            <button
                              key={pn}
                              type="button"
                              className="fte-page-btn num"
                              aria-current={pn === page ? 'page' : undefined}
                              disabled={searchLoading}
                              onClick={() => void goToPage(pn)}
                            >
                              {pn}
                            </button>
                          ))
                        ) : (
                          <button
                            type="button"
                            className="fte-page-btn num"
                            aria-current="page"
                            disabled
                          >
                            {page}
                          </button>
                        )}
                        {!isSplit &&
                          currentResult.pagination.hasNext &&
                          !pageCacheRef.current.has(page + 1) && (
                            <span
                              style={{ padding: '0 2px', color: 'var(--fte-ink-4)', fontSize: 11 }}
                              aria-hidden="true"
                            >
                              …
                            </span>
                          )}

                        <button
                          type="button"
                          className="fte-page-btn"
                          data-testid="fte-page-next"
                          aria-label={t('search.pg.next')}
                          disabled={
                            searchLoading ||
                            (!pageCacheRef.current.has(page + 1) &&
                              (!currentResult.pagination.hasNext ||
                                !currentResult.pagination.nextCursor))
                          }
                          onClick={() => void goToPage(page + 1)}
                        >
                          {isSplit ? '→' : `${t('search.pg.next')} →`}
                        </button>
                      </nav>
                    </div>
                  </footer>
                </>
              )}
            </div>
          )}

          {/* Evidence Preview Pane (Split / Overlay / Expand) */}
          {layoutMode !== 'browse' && (
            <SearchEvidencePane
              project={project}
              rpBaseUrl={overview.rpBaseUrl}
              rpVersion={overview.rpVersion}
              layoutMode={layoutMode}
              canSplit={adaptiveMode === 'split'}
              canvasWidth={canvasWidth}
              page={page}
              pageRows={pageRows}
              rowErrors={rowErrors}
              appliedQuery={applied}
              isDirty={isDirty}
              detail={activeDetail}
              loading={detailLoading}
              skipping={detailSkipping}
              stepError={stepError}
              hasAvailableInDirection={hasAvailableInDirection}
              onBack={closeDetailAndRestore}
              onStep={handleStep}
              onSetExpand={setIsExpanded}
              onSkipToAvailable={(delta) => void handleSkipToAvailable(delta)}
              onDismissStepError={() => setStepError(null)}
              onViewSibling={(sib, sibIdx) => {
                if (sibIdx >= 0) {
                  void openExecutionPreview(sib, sibIdx, { fromStepper: true, delta: 1 });
                }
              }}
              mismatchBannerRef={mismatchBannerRef}
              titleRef={inspTitleRef}
            />
          )}
        </div>
      </div>
    </div>
  );

  if (typeof document === 'undefined') return modalNode;
  return createPortal(modalNode, document.body);
}

export default ExecutionSearchModal;
