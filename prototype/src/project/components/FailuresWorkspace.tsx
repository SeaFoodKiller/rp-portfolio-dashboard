/**
 * Project Quality Intelligence V1 — Mode 2: Failure Explorer Workspace
 *
 * Implements:
 * - Sticky Faceted Rail explicitly distinguishing `Local` (lifecycle, defect, signals) vs `Shared` (discovered attributes)
 * - Two coordinated charts: Failures by active dimension + Native defect classification (strictly FAILED leaves, excluding skipped auto-TI per PD-DI-05)
 * - High-density Scenario Table respecting `Table Density` (FR-05), readable names + technical ID, clickable 9x14px History Strip (honest AMBIGUOUS per FR-03), and native RP deep links
 */
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import type {
  EnrichedLeafItem,
  HistoryStripCell,
  LaunchAnalysisDto,
  ProjectLaunchSummary,
  ProjectOverviewDto,
} from '../../domain/projectTypes';
import { testItemUrl } from '../../data/rpLinks';
import { localeInfo } from '../../i18n/intl';
import { useI18n } from '../../i18n/provider';
import { t } from '../../i18n/t';
import { ExternalLink, Icon } from '../../components/primitives';
import { formatLeafStatus, formatLifecycleTooltip } from '../i18nFormat';
import {
  fmtCount,
  fmtDurationMs,
  fmtShortDate,
  hasActiveSharedFilters,
  hasDistinctRawName,
  hasFailuresLocalFilters,
  matchesSharedFilters,
  paginateSlice,
  type FailuresLocalFilters,
  type PageSizeOption,
  type SharedFilters,
  type ViewPreferences,
} from '../state';
import { TablePagination } from './TablePagination';
import type { CaseNavEntry } from './EvidenceInspector';
import {
  emptyPaneState,
  leafItemToCaseRef,
  pickDefaultCompareCase,
  type CaseRef,
  type FailuresViewMode,
  type PaneLoadState,
} from '../caseWorkspaceState';
import { CaseInvestigationWorkspace } from './CaseInvestigationWorkspace';
import { DualCaseCompareView } from './DualCaseCompareView';

export interface FailuresWorkspaceProps {
  overview: ProjectOverviewDto;
  currentRun: ProjectLaunchSummary | null;
  anchorRun: ProjectLaunchSummary | null;
  analysis: LaunchAnalysisDto | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  groupBy: string;
  shared: SharedFilters;
  local: FailuresLocalFilters;
  onLocalChange: (next: FailuresLocalFilters) => void;
  onToggleSharedAttr: (dim: string, val: string) => void;
  onClearAnchor: () => void;
  onOpenCase: (
    item: EnrichedLeafItem,
    launchId: number,
    specificItemId?: number,
    navContext?: { navList: CaseNavEntry[]; rowDomId?: string },
  ) => void;
  activeCaseKey?: string | null;
  viewPrefs: ViewPreferences;
  crossLaunchSearchEnabled?: boolean;
  onOpenCrossLaunchSearch?: (seedQuery?: string, triggerEl?: HTMLElement | null) => void;
  // Project A & Project B workspace integration (optional for backward compatibility with standalone tests)
  failuresView?: FailuresViewMode;
  singlePane?: PaneLoadState;
  pinnedPane?: PaneLoadState;
  comparePane?: PaneLoadState;
  onEnterSingleCase?: (target: CaseRef, returnScrollY?: number) => void;
  onEnterDualCase?: (pinned: CaseRef, compare: CaseRef | null, returnScrollY?: number) => void;
  onUpdateDualPinned?: (next: CaseRef) => void;
  onUpdateDualCompare?: (next: CaseRef | null) => void;
  onSwapDualSides?: () => void;
  onExitDualToSingle?: (target?: CaseRef) => void;
  onBackToFailuresList?: () => void;
  onRetrySingleEvidence?: () => void;
  onCancelSingleEvidence?: () => void;
  onRetryPinnedEvidence?: () => void;
  onCancelPinnedEvidence?: () => void;
  onRetryCompareEvidence?: () => void;
  onCancelCompareEvidence?: () => void;
  onFullComparePairFromCase?: (
    baseId: number,
    candId: number,
    originCase: CaseRef,
    returnMode: 'single' | 'dual',
  ) => void;
  onClearAllFilters?: () => void;
  /** Controlled pagination state preserved across Compare roundtrips (ER-01). */
  page?: number;
  onPageChange?: (next: number) => void;
  pageSize?: PageSizeOption;
  onPageSizeChange?: (next: PageSizeOption) => void;
}

const LC_ORDER: Record<string, number> = {
  passed_to_failed: 0,
  reintroduced: 1,
  candidate_only: 2,
  ambiguous: 3,
  unknown_history: 4,
  persistent: 5,
  recovered: 6,
  interrupted: 7,
  skipped: 8,
  passing: 9,
};

const PRIO_ORDER: Record<string, number> = { p0: 0, p1: 1, p2: 2, p3: 3 };

function toggleInList(list: string[], val: string): string[] {
  return list.includes(val) ? list.filter((x) => x !== val) : [...list, val];
}

export function HistoryStrip({
  cells,
  anchorLaunchId,
  dateFmt,
  onSelectCell,
}: {
  cells: HistoryStripCell[];
  anchorLaunchId: number;
  dateFmt: string;
  onSelectCell: (launchId: number, itemId: number) => void;
}) {
  return (
    <div className="pj-hist-strip" role="group" aria-label={t('pj.fl.historyStripAria')}>
      {cells.map((h, idx) => {
        const cls =
          h.status === 'AMBIGUOUS'
            ? 'AMB'
            : h.status === 'FAILED'
              ? 'F'
              : h.status === 'SKIPPED'
                ? 'S'
                : h.status === 'INTERRUPTED'
                  ? 'I'
                  : h.status === 'ABSENT'
                    ? 'A'
                    : h.retryCount > 0
                      ? 'PR'
                      : 'P';
        const isCur = h.launchId === anchorLaunchId;
        const tip =
          h.status === 'AMBIGUOUS'
            ? `#${h.launchId} (${fmtShortDate(h.date, dateFmt)}): ${t('pj.fl.ambigCellTip', { count: h.ambiguousCount })}`
            : `#${h.launchId} (${fmtShortDate(h.date, dateFmt)}): ${formatLeafStatus(h.status, t)}${h.retryCount > 0 ? ` (${t('pj.common.attemptsShort', { n: h.retryCount + 1 })})` : ''}${h.durationMs !== null ? ` · ${fmtDurationMs(h.durationMs)}` : ''}`;

        const cellEl =
          h.status === 'ABSENT' || h.status === 'AMBIGUOUS' || h.itemId === null ? (
            <span
              className={`pj-hcell ${cls}${isCur ? ' cur' : ''}`}
              title={tip}
              aria-label={tip}
            />
          ) : (
            <button
              type="button"
              className={`pj-hcell ${cls}${isCur ? ' cur' : ''}`}
              title={`${tip} — ${t('pj.fl.clickCellInspect')}`}
              aria-label={tip}
              onClick={(e) => {
                e.stopPropagation();
                onSelectCell(h.launchId, h.itemId!);
              }}
            />
          );

        return (
          <Fragment key={h.launchId}>
            {isCur && idx > 0 && <span className="pj-hcell-sep" aria-hidden="true" />}
            {cellEl}
          </Fragment>
        );
      })}
    </div>
  );
}

export function FailuresWorkspace(props: FailuresWorkspaceProps) {
  const {
    overview,
    currentRun,
    anchorRun,
    analysis,
    loading,
    error,
    onRetry,
    groupBy,
    shared,
    local,
    onLocalChange,
    onToggleSharedAttr,
    onClearAnchor,
    onOpenCase,
    activeCaseKey = null,
    viewPrefs,
    crossLaunchSearchEnabled = false,
    onOpenCrossLaunchSearch,
    failuresView = { kind: 'list' },
    singlePane = emptyPaneState(),
    pinnedPane = emptyPaneState(),
    comparePane = emptyPaneState(),
    onEnterSingleCase,
    onEnterDualCase,
    onUpdateDualPinned,
    onUpdateDualCompare,
    onSwapDualSides,
    onExitDualToSingle,
    onBackToFailuresList,
    onRetrySingleEvidence,
    onCancelSingleEvidence,
    onRetryPinnedEvidence,
    onCancelPinnedEvidence,
    onRetryCompareEvidence,
    onCancelCompareEvidence,
    onFullComparePairFromCase,
    onClearAllFilters,
    page: controlledPage,
    onPageChange,
    pageSize: controlledPageSize,
    onPageSizeChange,
  } = props;

  const { locale } = useI18n();
  const dateFmt = localeInfo(locale).format;
  const isHistoricalAnchor = Boolean(anchorRun && currentRun && anchorRun.launchId !== currentRun.launchId);
  const [localPage, setLocalPage] = useState(1);
  const [localPageSize, setLocalPageSize] = useState<PageSizeOption>(50);
  const page = controlledPage ?? localPage;
  const setPage = onPageChange ?? setLocalPage;
  const pageSize = controlledPageSize ?? localPageSize;
  const setPageSize = onPageSizeChange ?? setLocalPageSize;
  const pendingRestoreRef = useRef<{ rowDomId?: string; scrollY?: number } | null>(null);
  const prevViewKindRef = useRef<FailuresViewMode['kind']>(failuresView.kind);

  const filterResetKey = `${anchorRun?.launchId ?? 0}|${local.failScope}|${local.sort}|${local.lifecycle.join(',')}|${local.defect.join(',')}|${local.signals.join(',')}|${shared.q}|${JSON.stringify(shared.attrs)}`;
  const prevFilterResetKeyRef = useRef(filterResetKey);
  useEffect(() => {
    if (prevFilterResetKeyRef.current !== filterResetKey) {
      prevFilterResetKeyRef.current = filterResetKey;
      setPage(1);
    }
  }, [filterResetKey, setPage]);

  const allItems = analysis?.items ?? [];

  const basePool = useMemo(() => {
    return allItems.filter((it) => {
      if (local.failScope === 'failed') return it.status === 'FAILED';
      if (local.failScope === 'changed') return it.lifecycle !== 'passing' && it.lifecycle !== 'skipped';
      return true;
    });
  }, [allItems, local.failScope]);

  const filterItems = (items: EnrichedLeafItem[], ignoreKind?: 'local' | 'shared', ignoreDim?: string) =>
    items.filter((it) => {
      if (!matchesSharedFilters(it, shared, ignoreKind === 'shared' ? ignoreDim : null)) return false;

      if (!(ignoreKind === 'local' && ignoreDim === 'lifecycle') && local.lifecycle.length > 0) {
        if (!local.lifecycle.includes(it.lifecycle)) return false;
      }
      if (!(ignoreKind === 'local' && ignoreDim === 'defect') && local.defect.length > 0) {
        const key = it.defect?.locator ?? '__UNCLASSIFIED__';
        const cat = it.defect?.typeRef ?? 'UNCLASSIFIED';
        if (!local.defect.includes(key) && !local.defect.includes(cat)) return false;
      }
      if (!(ignoreKind === 'local' && ignoreDim === 'signals') && local.signals.length > 0) {
        for (const sg of local.signals) {
          if (sg === 'retry' && !(it.retries.length > 0)) return false;
          if (sg === 'issue' && !(it.defect && it.defect.externalIssues.length > 0)) return false;
          if (
            sg === 'slow' &&
            !(
              !it.durDeltaWithheld &&
              it.durDeltaMs !== null &&
              it.baselineDurationMs !== null &&
              it.baselineDurationMs > 0 &&
              it.durDeltaMs >= 1500 &&
              it.durDeltaMs / it.baselineDurationMs >= 0.45
            )
          ) {
            return false;
          }
        }
      }
      return true;
    });

  const visibleItems = useMemo(() => {
    const list = filterItems(basePool);
    return [...list].sort((a, b) => {
      switch (local.sort) {
        case 'component': {
          const ga = a.attributes[groupBy]?.[0] ?? a.suitePath ?? '~';
          const gb = b.attributes[groupBy]?.[0] ?? b.suitePath ?? '~';
          return ga.localeCompare(gb) || (LC_ORDER[a.lifecycle] ?? 9) - (LC_ORDER[b.lifecycle] ?? 9);
        }
        case 'duration':
          return (b.finalDurationMs ?? -1) - (a.finalDurationMs ?? -1);
        case 'name':
          return a.displayName.localeCompare(b.displayName);
        default: {
          const pa = PRIO_ORDER[(a.attributes.priority?.[0] ?? '').toLowerCase()] ?? 9;
          const pb = PRIO_ORDER[(b.attributes.priority?.[0] ?? '').toLowerCase()] ?? 9;
          return (
            (LC_ORDER[a.lifecycle] ?? 9) - (LC_ORDER[b.lifecycle] ?? 9) ||
            pa - pb ||
            a.displayName.localeCompare(b.displayName)
          );
        }
      }
    });
  }, [basePool, shared, local, groupBy]);

  const pagedItems = useMemo(
    () => paginateSlice(visibleItems, page, pageSize),
    [visibleItems, page, pageSize],
  );

  // Build ordered navigation list matching active filters and sort order (UX 2)
  const caseNavList = useMemo<CaseNavEntry[]>(() => {
    if (!anchorRun) return [];
    const baseId = analysis?.baseline?.launchId ?? null;
    return visibleItems.map((row) => ({
      launchId: anchorRun.launchId,
      itemId: row.itemId,
      baselineId: baseId,
      rowDomId: `pj-case-row-fl-${anchorRun.launchId}-${row.itemId}`,
      label: row.displayName,
    }));
  }, [anchorRun, analysis?.baseline?.launchId, visibleItems]);

  // Keep the paginated table in sync when J/K or Next/Prev crosses a page boundary so Esc focuses the current row
  const effectiveActiveKey =
    failuresView.kind === 'single'
      ? `${failuresView.active.launchId}:${failuresView.active.itemId}`
      : failuresView.kind === 'dual'
        ? `${failuresView.pinned.launchId}:${failuresView.pinned.itemId}`
        : activeCaseKey;

  useEffect(() => {
    if (!effectiveActiveKey || !anchorRun) return;
    const idx = visibleItems.findIndex((it) => `${anchorRun.launchId}:${it.itemId}` === effectiveActiveKey);
    if (idx < 0) return;
    const targetPage = Math.floor(idx / pageSize) + 1;
    if (targetPage !== page) setPage(targetPage);
  }, [effectiveActiveKey, anchorRun, visibleItems, pageSize, page]);

  // Track return row & scroll position while in Single/Dual mode, and restore cleanly on return to List
  useEffect(() => {
    const prevKind = prevViewKindRef.current;
    prevViewKindRef.current = failuresView.kind;
    if (failuresView.kind === 'single') {
      pendingRestoreRef.current = {
        rowDomId: failuresView.active.rowDomId ?? failuresView.returnRowDomId,
        scrollY: failuresView.returnScrollY,
      };
      return;
    }
    if (failuresView.kind === 'dual') {
      pendingRestoreRef.current = {
        rowDomId: failuresView.pinned.rowDomId ?? failuresView.returnRowDomId,
        scrollY: failuresView.returnScrollY,
      };
      return;
    }
    if (prevKind !== 'list' && pendingRestoreRef.current) {
      const restore = pendingRestoreRef.current;
      pendingRestoreRef.current = null;
      const apply = () => {
        const hasScrollTarget = typeof restore.scrollY === 'number' && typeof window !== 'undefined';
        if (hasScrollTarget) {
          window.scrollTo({ top: restore.scrollY!, behavior: 'auto' });
        }
        if (restore.rowDomId) {
          const el = document.getElementById(restore.rowDomId);
          if (el && document.contains(el)) {
            if (!hasScrollTarget) {
              el.scrollIntoView?.({ block: 'nearest' });
            } else {
              const rect = el.getBoundingClientRect();
              const vh = window.innerHeight || 0;
              if (vh > 0 && (rect.bottom < 0 || rect.top > vh)) {
                el.scrollIntoView?.({ block: 'nearest' });
              }
            }
            el.focus({ preventScroll: true });
          }
        }
      };
      const raf = window.requestAnimationFrame(apply);
      const timer = window.setTimeout(apply, 30);
      return () => {
        window.cancelAnimationFrame(raf);
        window.clearTimeout(timer);
      };
    }
  }, [failuresView]);

  // Dual-Case right-pane filter obedience (CQ-JB-03): Right pane strictly obeys current `visibleItems`
  // while Left (`pinned`) stays pinned (showing R15 out-of-filter badge if excluded by local filters).
  useEffect(() => {
    if (failuresView.kind !== 'dual' || !anchorRun || !onUpdateDualCompare) return;
    const curCompare = failuresView.compare;
    const baseId = analysis?.baseline?.launchId ?? null;
    if (visibleItems.length === 0) {
      if (curCompare !== null) onUpdateDualCompare(null);
      return;
    }
    const stillVisible =
      curCompare !== null &&
      curCompare.launchId === anchorRun.launchId &&
      visibleItems.some((it) => it.itemId === curCompare.itemId);
    if (!stillVisible) {
      const next =
        pickDefaultCompareCase(failuresView.pinned, visibleItems, anchorRun.launchId, baseId) ??
        leafItemToCaseRef(visibleItems[0], anchorRun.launchId, baseId);
      onUpdateDualCompare(next);
    }
  }, [failuresView, visibleItems, anchorRun, analysis?.baseline?.launchId, onUpdateDualCompare]);

  // Facet counts (disjunctive per facet so counts reconcile accurately!)
  const lcCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const it of filterItems(basePool, 'local', 'lifecycle')) {
      m.set(it.lifecycle, (m.get(it.lifecycle) ?? 0) + 1);
    }
    return m;
  }, [basePool, shared, local]);

  const defectCounts = useMemo(() => {
    const m = new Map<string, { locator: string; shortName: string; longName: string; typeRef: string; count: number }>();
    for (const it of filterItems(basePool, 'local', 'defect')) {
      if (it.status !== 'FAILED') continue;
      const loc = it.defect?.locator ?? '__UNCLASSIFIED__';
      const cur = m.get(loc) ?? {
        locator: loc,
        shortName: it.defect?.shortName ?? 'NONE',
        longName: it.defect?.longName ?? t('pj.defect.unclassified'),
        typeRef: it.defect?.typeRef ?? 'UNCLASSIFIED',
        count: 0,
      };
      cur.count += 1;
      m.set(loc, cur);
    }
    return [...m.values()].sort((a, b) => b.count - a.count || a.shortName.localeCompare(b.shortName));
  }, [basePool, shared, local]);

  const signalCounts = useMemo(() => {
    const pool = filterItems(basePool, 'local', 'signals');
    return {
      retry: pool.filter((i) => i.retries.length > 0).length,
      issue: pool.filter((i) => (i.defect?.externalIssues.length ?? 0) > 0).length,
      slow: pool.filter(
        (i) =>
          !i.durDeltaWithheld &&
          i.durDeltaMs !== null &&
          i.baselineDurationMs !== null &&
          i.baselineDurationMs > 0 &&
          i.durDeltaMs >= 1500 &&
          i.durDeltaMs / i.baselineDurationMs >= 0.45,
      ).length,
    };
  }, [basePool, shared, local]);

  // Discovered custom item dimensions (never hardcoded; hides empty dimensions on metadata-poor projects)
  const facetDimensions = useMemo(() => {
    if (!analysis) return [];
    const custom = analysis.dimensions.filter((d) => d.key !== '__SUITE__' && d.distinctAttributed > 0);
    return custom.length > 0 ? custom.slice(0, 5) : analysis.dimensions.slice(0, 1);
  }, [analysis]);

  const dimFacetCounts = useMemo(() => {
    const out: Record<string, Array<{ value: string; label: string; count: number }>> = {};
    for (const dim of facetDimensions) {
      const pool = filterItems(basePool, 'shared', dim.key);
      const m = new Map<string, number>();
      for (const it of pool) {
        const vals =
          dim.key === '__SUITE__'
            ? it.suitePath
              ? [it.suitePath]
              : ['__UNATTRIBUTED__']
            : it.attributes[dim.key]?.length
              ? it.attributes[dim.key]
              : ['__UNATTRIBUTED__'];
        for (const v of vals) m.set(v, (m.get(v) ?? 0) + 1);
      }
      const selected = shared.attrs[dim.key] ?? [];
      for (const sel of selected) {
        if (!m.has(sel)) m.set(sel, 0);
      }
      out[dim.key] = [...m.entries()]
        .map(([value, count]) => ({
          value,
          label: value === '__UNATTRIBUTED__' ? t('pj.unattributed') : value,
          count,
        }))
        .sort((a, b) => {
          if (a.value === '__UNATTRIBUTED__') return 1;
          if (b.value === '__UNATTRIBUTED__') return -1;
          return b.count - a.count || a.label.localeCompare(b.label);
        });
    }
    return out;
  }, [facetDimensions, basePool, shared, local]);

  // Coordinated top charts
  const activeDimLabel = useMemo(() => {
    if (groupBy === '__SUITE__') return t('pj.dim.suite');
    return analysis?.dimensions.find((d) => d.key === groupBy)?.label ?? groupBy;
  }, [analysis, groupBy]);

  const chartBars = useMemo(() => {
    const failedPool = filterItems(
      basePool.filter((i) => i.status === 'FAILED'),
      'shared',
      groupBy,
    );
    const m = new Map<string, number>();
    for (const it of failedPool) {
      const vals =
        groupBy === '__SUITE__'
          ? it.suitePath
            ? [it.suitePath]
            : ['__UNATTRIBUTED__']
          : it.attributes[groupBy]?.length
            ? it.attributes[groupBy]
            : ['__UNATTRIBUTED__'];
      for (const v of vals) m.set(v, (m.get(v) ?? 0) + 1);
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [basePool, shared, local, groupBy]);
  const maxBar = Math.max(1, ...chartBars.map((x) => x[1]));
  const totalChartFailures = useMemo(() => chartBars.reduce((s, [, n]) => s + n, 0), [chartBars]);

  const visibleFailedDefects = useMemo(() => {
    const failedOnly = visibleItems.filter((i) => i.status === 'FAILED');
    const bySubtype = new Map<
      string,
      { locator: string; shortName: string; longName: string; typeRef: string; count: number }
    >();
    for (const it of failedOnly) {
      const loc = it.defect?.locator ?? '__UNCLASSIFIED__';
      const cur = bySubtype.get(loc) ?? {
        locator: loc,
        shortName: it.defect?.shortName ?? 'NONE',
        longName: it.defect?.longName ?? t('pj.defect.unclassified'),
        typeRef: it.defect?.typeRef ?? 'UNCLASSIFIED',
        count: 0,
      };
      cur.count += 1;
      bySubtype.set(loc, cur);
    }
    return {
      total: failedOnly.length,
      subtypes: [...bySubtype.values()].sort((a, b) => b.count - a.count),
    };
  }, [visibleItems]);

  const failedTotal = allItems.filter((i) => i.status === 'FAILED').length;
  const changedTotal = allItems.filter((i) => i.lifecycle !== 'passing' && i.lifecycle !== 'skipped').length;
  const hasLayerCol = viewPrefs.columns.layer && Boolean(analysis?.dimensions.some((d) => d.key === 'layer'));
  const hasPrioCol = viewPrefs.columns.priority && Boolean(analysis?.dimensions.some((d) => d.key === 'priority'));
  const hasIssueCol = viewPrefs.columns.issue && Boolean(analysis?.hasExternalIssues);

  if (loading && !analysis) {
    return (
      <section className="pj-panel" aria-busy="true" aria-label={t('loading')}>
        <div className="pj-skel-rows">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="pj-skel pj-skel-row" />
          ))}
        </div>
      </section>
    );
  }

  if (error && !analysis) {
    return (
      <div className="pj-notice danger" role="alert">
        <span>{error}</span>
        <button type="button" className="btn btn--sm" onClick={onRetry}>
          {t('error.retry')}
        </button>
      </div>
    );
  }

  if (!anchorRun || !analysis) {
    return (
      <section className="pj-panel" style={{ padding: 24 }}>
        <p className="pj-muted">{t('pj.ov.noRunsTitle')}</p>
      </section>
    );
  }

  const clearFiltersHandler = () => {
    if (onClearAllFilters) {
      onClearAllFilters();
    } else {
      onLocalChange({ ...local, failScope: 'failed', lifecycle: [], defect: [], signals: [] });
    }
  };

  const openCaseForRow = (
    it: EnrichedLeafItem,
    launchId: number,
    specificItemId?: number,
    rowDomId?: string,
  ) => {
    const baseId = launchId === analysis.launch.launchId ? analysis.baseline?.launchId ?? null : null;
    if (onEnterSingleCase) {
      onEnterSingleCase(
        {
          launchId,
          itemId: specificItemId ?? it.itemId,
          baselineId: baseId,
          rowDomId,
          label: it.displayName,
          testCaseId: it.testCaseId,
          itemSnapshot: it,
        },
        typeof window !== 'undefined' ? window.scrollY : 0,
      );
    } else {
      onOpenCase(it, launchId, specificItemId, { navList: caseNavList, rowDomId });
    }
  };

  const openDualForRow = (it: EnrichedLeafItem) => {
    if (!onEnterDualCase) return;
    const baseId = analysis.baseline?.launchId ?? null;
    const pinnedRef = leafItemToCaseRef(it, anchorRun.launchId, baseId);
    const compareRef = pickDefaultCompareCase(pinnedRef, visibleItems, anchorRun.launchId, baseId);
    onEnterDualCase(pinnedRef, compareRef, typeof window !== 'undefined' ? window.scrollY : 0);
  };

  // ---- Project A: Full-width Focused Single-Case Investigation ----
  if (failuresView.kind === 'single' && onEnterSingleCase && onBackToFailuresList) {
    const activeRef = failuresView.active;
    const matchedSnapshot =
      activeRef.launchId === anchorRun.launchId
        ? allItems.find((it) => it.itemId === activeRef.itemId) ?? activeRef.itemSnapshot ?? null
        : activeRef.itemSnapshot ?? null;
    const sourceOutsideFilter =
      activeRef.launchId === anchorRun.launchId &&
      !visibleItems.some((it) => it.itemId === activeRef.itemId);

    return (
      <div>
        {isHistoricalAnchor && currentRun && (
          <div className="pj-anchor-banner" role="status">
            <div className="pj-anchor-banner-left">
              <span className="pj-pin a">A</span>
              <span>
                {t('pj.fl.anchorBanner', {
                  anchorId: anchorRun.launchId,
                  date: fmtShortDate(anchorRun.endTime ?? anchorRun.startTime, dateFmt),
                  failed: failedTotal,
                  currentId: currentRun.launchId,
                })}
              </span>
            </div>
            <button type="button" className="btn btn--sm btn--primary" onClick={onClearAnchor}>
              {t('pj.ov.returnToCurrent', { id: currentRun.launchId })}
            </button>
          </div>
        )}
        <CaseInvestigationWorkspace
          overview={overview}
          target={activeRef}
          pane={singlePane}
          navList={caseNavList}
          totalPoolCount={basePool.length}
          itemSnapshot={matchedSnapshot}
          sourceOutsideFilter={sourceOutsideFilter}
          onBackToList={onBackToFailuresList}
          onNavigateCase={(entry) => {
            const snap = allItems.find((it) => it.itemId === entry.itemId) ?? null;
            onEnterSingleCase(
              {
                launchId: entry.launchId,
                itemId: entry.itemId,
                baselineId: entry.baselineId ?? analysis.baseline?.launchId ?? null,
                rowDomId: entry.rowDomId,
                label: entry.label ?? snap?.displayName,
                testCaseId: snap?.testCaseId ?? null,
                itemSnapshot: snap,
              },
              failuresView.returnScrollY,
            );
          }}
          onEnterDualCompare={(pinnedRef) => {
            if (!onEnterDualCase) return;
            const compareRef = pickDefaultCompareCase(
              pinnedRef,
              visibleItems,
              anchorRun.launchId,
              analysis.baseline?.launchId ?? null,
            );
            onEnterDualCase(pinnedRef, compareRef, failuresView.returnScrollY);
          }}
          onRetry={onRetrySingleEvidence ?? (() => undefined)}
          onCancelLoad={onCancelSingleEvidence ?? onBackToFailuresList}
          onFullComparePair={(baseId, candId, originCase) => {
            onFullComparePairFromCase?.(baseId, candId, originCase, 'single');
          }}
          onClearAllFilters={clearFiltersHandler}
        />
      </div>
    );
  }

  // ---- Project B: On-Demand Dual-Case Side-by-Side Verification ----
  if (
    failuresView.kind === 'dual' &&
    onUpdateDualPinned &&
    onUpdateDualCompare &&
    onSwapDualSides &&
    onExitDualToSingle &&
    onBackToFailuresList
  ) {
    const hasAnyFilters = hasFailuresLocalFilters(local) || hasActiveSharedFilters(shared);
    return (
      <div>
        {isHistoricalAnchor && currentRun && (
          <div className="pj-anchor-banner" role="status">
            <div className="pj-anchor-banner-left">
              <span className="pj-pin a">A</span>
              <span>
                {t('pj.fl.anchorBanner', {
                  anchorId: anchorRun.launchId,
                  date: fmtShortDate(anchorRun.endTime ?? anchorRun.startTime, dateFmt),
                  failed: failedTotal,
                  currentId: currentRun.launchId,
                })}
              </span>
            </div>
            <button type="button" className="btn btn--sm btn--primary" onClick={onClearAnchor}>
              {t('pj.ov.returnToCurrent', { id: currentRun.launchId })}
            </button>
          </div>
        )}

        {/* Compact inline local filter bar so users can filter the right queue in-place (enables R15 pinned workflow) */}
        <div className="pj-dual-filter-strip" data-testid="dual-local-filter-strip">
          <span className="pj-chips-label">{t('pj.fl.facetDefect')}</span>
          <button
            type="button"
            className={`pj-chip${local.defect.length === 0 ? ' active' : ''}`}
            aria-pressed={local.defect.length === 0}
            onClick={() => onLocalChange({ ...local, defect: [] })}
          >
            {t('pf.cmp.quickAll')} ({failedTotal})
          </button>
          {defectCounts.map((d) => {
            const active = local.defect.includes(d.locator) || local.defect.includes(d.typeRef);
            return (
              <button
                key={d.locator}
                type="button"
                className={`pj-chip${active ? ' alert' : ''}`}
                data-testid={`dual-filter-defect-${d.shortName}`}
                aria-pressed={active}
                onClick={() => {
                  const next = active
                    ? local.defect.filter((x) => x !== d.locator && x !== d.typeRef)
                    : [d.locator];
                  onLocalChange({ ...local, defect: next });
                }}
              >
                <span>
                  {d.shortName} · {d.longName} ({d.count})
                </span>
              </button>
            );
          })}
          {hasAnyFilters && (
            <button
              type="button"
              className="pj-chip clear-btn"
              data-testid="dual-strip-clear-filters"
              onClick={clearFiltersHandler}
            >
              {t('pj.case.clearAllFilters')}
            </button>
          )}
        </div>

        <DualCaseCompareView
          overview={overview}
          anchorLaunchId={anchorRun.launchId}
          baselineLaunchId={analysis.baseline?.launchId ?? null}
          visibleItems={visibleItems}
          allItems={allItems}
          pinned={failuresView.pinned}
          compare={failuresView.compare}
          pinnedPane={pinnedPane}
          comparePane={comparePane}
          onSelectPinned={onUpdateDualPinned}
          onSelectCompare={onUpdateDualCompare}
          onSwapSides={onSwapDualSides}
          onReadAlone={(target) => onExitDualToSingle(target)}
          onExitToSingle={() => onExitDualToSingle(failuresView.pinned)}
          onBackToList={onBackToFailuresList}
          onRetryPinned={onRetryPinnedEvidence ?? (() => undefined)}
          onRetryCompare={onRetryCompareEvidence ?? (() => undefined)}
          onCancelPinned={onCancelPinnedEvidence ?? (() => undefined)}
          onCancelCompare={onCancelCompareEvidence ?? (() => undefined)}
          onClearFiltersAndReadAlone={(target) => {
            clearFiltersHandler();
            onExitDualToSingle(target);
          }}
          onClearAllFilters={clearFiltersHandler}
          onFullComparePair={(baseId, candId, originCase) => {
            onFullComparePairFromCase?.(baseId, candId, originCase, 'dual');
          }}
        />
      </div>
    );
  }

  return (
    <div>
      {isHistoricalAnchor && currentRun && (
        <div className="pj-anchor-banner" role="status">
          <div className="pj-anchor-banner-left">
            <span className="pj-pin a">A</span>
            <span>
              {t('pj.fl.anchorBanner', {
                anchorId: anchorRun.launchId,
                date: fmtShortDate(anchorRun.endTime ?? anchorRun.startTime, dateFmt),
                failed: failedTotal,
                currentId: currentRun.launchId,
              })}
            </span>
          </div>
          <button type="button" className="btn btn--sm btn--primary" onClick={onClearAnchor}>
            {t('pj.ov.returnToCurrent', { id: currentRun.launchId })}
          </button>
        </div>
      )}

      <div className="pj-failures-layout">
        {/* Sticky Facet Rail (Local vs Shared ownership) */}
        <aside className="pj-facet-rail" aria-label={t('pj.fl.facetsAria')}>
          <div className="pj-facet-head">
            <h2>{t('pj.fl.facetsTitle')}</h2>
            {hasFailuresLocalFilters(local) && (
              <button
                type="button"
                className="text-button"
                style={{ fontSize: 11 }}
                onClick={() => onLocalChange({ ...local, lifecycle: [], defect: [], signals: [] })}
              >
                {t('pj.fl.resetLocal')}
              </button>
            )}
          </div>

          <div className="pj-facet-section">
            <div className="pj-facet-title">
              <span>{t('pj.fl.facetLifecycle')}</span>
              <span className="pj-facet-owner">{t('pj.owner.local')}</span>
            </div>
            {(
              [
                'passed_to_failed',
                'reintroduced',
                'persistent',
                'candidate_only',
                'ambiguous',
                'unknown_history',
                'recovered',
              ] as const
            )
              .filter((k) => (lcCounts.get(k) ?? 0) > 0 || local.lifecycle.includes(k))
              .map((k) => {
                const checked = local.lifecycle.includes(k);
                return (
                  <button
                    key={k}
                    type="button"
                    className={`pj-facet-opt${checked ? ' checked' : ''}`}
                    aria-pressed={checked}
                    onClick={() => onLocalChange({ ...local, lifecycle: toggleInList(local.lifecycle, k) })}
                  >
                    <span className="pj-facet-opt-left">
                      <span className="pj-facet-box">{checked ? '✓' : ''}</span>
                      <span>{t(`pj.lc.${k}`)}</span>
                    </span>
                    <span className="pj-facet-cnt num">{lcCounts.get(k) ?? 0}</span>
                  </button>
                );
              })}
          </div>

          <div className="pj-facet-section">
            <div className="pj-facet-title">
              <span>{t('pj.fl.facetDefect')}</span>
              <span className="pj-facet-owner">{t('pj.owner.local')}</span>
            </div>
            {defectCounts.length > 0 ? (
              defectCounts.map((d) => {
                const checked = local.defect.includes(d.locator) || local.defect.includes(d.typeRef);
                return (
                  <button
                    key={d.locator}
                    type="button"
                    className={`pj-facet-opt${checked ? ' checked' : ''}`}
                    aria-pressed={checked}
                    onClick={() => {
                      const next = checked
                        ? local.defect.filter((x) => x !== d.locator && x !== d.typeRef)
                        : [...local.defect, d.locator];
                      onLocalChange({ ...local, defect: next });
                    }}
                  >
                    <span className="pj-facet-opt-left">
                      <span className="pj-facet-box">{checked ? '✓' : ''}</span>
                      <span>
                        {d.shortName} · {d.longName}
                      </span>
                    </span>
                    <span className="pj-facet-cnt num">{d.count}</span>
                  </button>
                );
              })
            ) : (
              <div style={{ fontSize: 11, color: 'var(--ink-3)', padding: '2px 4px' }}>{t('pj.fl.noFacetValues')}</div>
            )}
          </div>

          {facetDimensions.map((dim) => {
            const entries = dimFacetCounts[dim.key] ?? [];
            const selected = shared.attrs[dim.key] ?? [];
            return (
              <div key={dim.key} className="pj-facet-section">
                <div className="pj-facet-title">
                  <span>{dim.key === '__SUITE__' ? t('pj.dim.suite') : dim.label}</span>
                  <span className="pj-facet-owner">{t('pj.owner.shared')}</span>
                </div>
                {entries.slice(0, 12).map((ent) => {
                  const checked = selected.includes(ent.value);
                  return (
                    <button
                      key={ent.value}
                      type="button"
                      className={`pj-facet-opt${checked ? ' checked' : ''}`}
                      aria-pressed={checked}
                      onClick={() => onToggleSharedAttr(dim.key, ent.value)}
                    >
                      <span className="pj-facet-opt-left">
                        <span className="pj-facet-box">{checked ? '✓' : ''}</span>
                        <span>{ent.label}</span>
                      </span>
                      <span className="pj-facet-cnt num">{ent.count}</span>
                    </button>
                  );
                })}
              </div>
            );
          })}

          <div className="pj-facet-section">
            <div className="pj-facet-title">
              <span>{t('pj.fl.facetSignals')}</span>
              <span className="pj-facet-owner">{t('pj.owner.local')}</span>
            </div>
            {(
              [
                ['retry', t('pj.fl.sigHadRetries'), signalCounts.retry],
                ...(analysis.hasExternalIssues ? ([['issue', t('pj.fl.sigHasIssue'), signalCounts.issue]] as const) : []),
                ['slow', t('pj.fl.sigSlow'), signalCounts.slow],
              ] as Array<[string, string, number]>
            ).map(([k, lbl, cnt]) => {
              const checked = local.signals.includes(k);
              return (
                <button
                  key={k}
                  type="button"
                  className={`pj-facet-opt${checked ? ' checked' : ''}`}
                  aria-pressed={checked}
                  onClick={() => onLocalChange({ ...local, signals: toggleInList(local.signals, k) })}
                >
                  <span className="pj-facet-opt-left">
                    <span className="pj-facet-box">{checked ? '✓' : ''}</span>
                    <span>{lbl}</span>
                  </span>
                  <span className="pj-facet-cnt num">{cnt}</span>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Main Failure Workspace */}
        <div style={{ minWidth: 0 }}>
          {!analysis.baseline && (
            <div className="pj-notice">
              <span>{t('pj.fl.noBaselineNotice', { id: anchorRun.launchId, failed: failedTotal })}</span>
            </div>
          )}
          {analysis.warnings.length > 0 && (
            <div className="pj-notice danger" role="alert">
              <span>{analysis.warnings.join(' · ')}</span>
            </div>
          )}

          {/* Coordinated Summary Charts */}
          <div className="pj-fail-charts">
            <section className="pj-mini-chart">
              <div className="pj-mini-chart-head">
                <h3>{t('pj.fl.failuresByDim', { dim: activeDimLabel })}</h3>
                <span>{t('pj.fl.clickBarFilter')}</span>
              </div>
              <div className="pj-hbar-list">
                {chartBars.length > 0 ? (
                  chartBars.slice(0, 8).map(([k, n]) => {
                    const active = (shared.attrs[groupBy] ?? []).includes(k);
                    const lbl = k === '__UNATTRIBUTED__' ? t('pj.unattributed') : k;
                    const sharePct = totalChartFailures > 0 ? Math.round((n / totalChartFailures) * 100) : 0;
                    return (
                      <button
                        key={k}
                        type="button"
                        className={`pj-hbar-row${active ? ' active' : ''}`}
                        onClick={() => onToggleSharedAttr(groupBy, k)}
                      >
                        <span className="pj-hbar-label" title={lbl}>
                          {lbl}
                        </span>
                        <span className="pj-hbar-track">
                          <span className="pj-hbar-fill" style={{ width: `${((n / maxBar) * 100).toFixed(1)}%` }} />
                        </span>
                        <span className="pj-hbar-val num">
                          {n} <small className="pj-hbar-pct">{sharePct}%</small>
                        </span>
                      </button>
                    );
                  })
                ) : (
                  <span className="pj-muted" style={{ fontSize: 12 }}>
                    {t('pj.fl.noFailuresSlice')}
                  </span>
                )}
              </div>
            </section>

            <section className="pj-mini-chart">
              <div className="pj-mini-chart-head">
                <h3>{t('pj.fl.defectClassification')}</h3>
                <span className="num">{t('pj.fl.failedItemsCount', { n: visibleFailedDefects.total })}</span>
              </div>
              {visibleFailedDefects.total > 0 ? (
                <>
                  <div className="pj-defect-stack" role="img" aria-label={t('pj.fl.defectClassification')}>
                    {visibleFailedDefects.subtypes.map((d) => (
                      <div
                        key={d.locator}
                        className={`pj-defect-seg ${d.typeRef}`}
                        style={{ flex: d.count }}
                        title={`${d.shortName} · ${d.longName}: ${d.count}`}
                        onClick={() => onLocalChange({ ...local, defect: toggleInList(local.defect, d.locator) })}
                      />
                    ))}
                  </div>
                  <div className="pj-defect-legend pj-defect-legend-grid">
                    {visibleFailedDefects.subtypes.map((d) => {
                      const active = local.defect.includes(d.locator) || local.defect.includes(d.typeRef);
                      const pct = visibleFailedDefects.total > 0 ? Math.round((d.count / visibleFailedDefects.total) * 100) : 0;
                      return (
                        <button
                          key={d.locator}
                          type="button"
                          className={`pj-defect-chip${active ? ' active' : ''}`}
                          onClick={() => {
                            const next = active
                              ? local.defect.filter((x) => x !== d.locator && x !== d.typeRef)
                              : [...local.defect, d.locator];
                            onLocalChange({ ...local, defect: next });
                          }}
                        >
                          <span className="pj-defect-chip-left">
                            <span className={`pj-def-tag ${d.typeRef}`}>{d.shortName}</span>
                            <span className="pj-defect-chip-name">{d.longName}</span>
                          </span>
                          <span className="pj-defect-chip-stat num">
                            <b>{d.count}</b>
                            <small>{pct}%</small>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </>
              ) : (
                <span className="pj-muted" style={{ fontSize: 12 }}>
                  {t('pj.fl.noFailuresSlice')}
                </span>
              )}
              {analysis.failedTriage.skippedAutoTiCount > 0 && (
                <p className="pj-sig-detail" style={{ marginTop: 7 }}>
                  {t('pj.fl.skippedTiExcludedNote', { n: analysis.failedTriage.skippedAutoTiCount })}
                </p>
              )}
            </section>
          </div>

          {/* Scenario Table Panel */}
          <section className="pj-panel" aria-label={t('pj.fl.tableAria')}>
            <div className="pj-table-toolbar">
              <div className="pj-tb-left">
                <div className="pj-seg" role="group" aria-label={t('pj.fl.scopeAria')}>
                  <button
                    type="button"
                    aria-pressed={local.failScope === 'failed'}
                    onClick={() => onLocalChange({ ...local, failScope: 'failed' })}
                  >
                    {t('pj.fl.scopeFailed', { n: fmtCount(failedTotal) })}
                  </button>
                  <button
                    type="button"
                    aria-pressed={local.failScope === 'changed'}
                    onClick={() => onLocalChange({ ...local, failScope: 'changed' })}
                  >
                    {t('pj.fl.scopeChanged', { n: fmtCount(changedTotal) })}
                  </button>
                  <button
                    type="button"
                    aria-pressed={local.failScope === 'all'}
                    onClick={() => onLocalChange({ ...local, failScope: 'all' })}
                  >
                    {t('pj.fl.scopeAll', { n: fmtCount(allItems.length) })}
                  </button>
                </div>
                <span className="pj-muted num" style={{ fontSize: 12 }}>
                  {pagedItems.totalPages > 1
                    ? t('pj.pg.showingRange', {
                        start: fmtCount(pagedItems.startIndex),
                        end: fmtCount(pagedItems.endIndex),
                        total: fmtCount(pagedItems.totalItems),
                      })
                    : t('pj.fl.showingOf', { shown: fmtCount(visibleItems.length), total: fmtCount(basePool.length) })}
                </span>
              </div>

              <div className="pj-tb-right">
                <div className="pj-hist-legend" aria-label={t('pj.fl.historyLegendAria')}>
                  <span><i style={{ background: 'var(--counted-bar)', opacity: 0.78 }} />{t('pj.leg.pass')}</span>
                  <span><i style={{ background: 'var(--counted-bar)', boxShadow: 'inset 0 -3px 0 #d59d3c' }} />{t('pj.leg.retry')}</span>
                  <span><i style={{ background: 'var(--critical)' }} />{t('pj.leg.fail')}</span>
                  <span><i style={{ background: 'var(--overdue-bar)' }} />{t('pj.leg.skip')}</span>
                  <span><i style={{ background: 'var(--hatch-ambiguous)', boxShadow: 'inset 0 0 0 1px var(--plum)' }} />{t('pj.leg.ambig')}</span>
                  <span><i style={{ boxShadow: 'inset 0 0 0 1px var(--line-2)' }} />{t('pj.leg.absent')}</span>
                </div>
                <select
                  className="pj-ctx-select"
                  aria-label={t('pj.fl.sortAria')}
                  value={local.sort}
                  onChange={(e) => onLocalChange({ ...local, sort: e.target.value as FailuresLocalFilters['sort'] })}
                >
                  <option value="priority">{t('pj.fl.sortPriority')}</option>
                  <option value="component">{t('pj.fl.sortGroup', { dim: activeDimLabel })}</option>
                  <option value="duration">{t('pj.fl.sortDuration')}</option>
                  <option value="name">{t('pj.fl.sortName')}</option>
                </select>
              </div>
            </div>

            {hasFailuresLocalFilters(local) && (
              <div className="pj-degraded-banner" style={{ gap: 6, flexWrap: 'wrap' }}>
                <span className="pj-chips-label">{t('pj.fl.localFiltersPrefix')}</span>
                {local.lifecycle.map((v) => (
                  <button
                    key={`lc:${v}`}
                    type="button"
                    className="pj-chip"
                    onClick={() => onLocalChange({ ...local, lifecycle: local.lifecycle.filter((x) => x !== v) })}
                  >
                    <span>{t('pj.fl.chipLifecycle', { val: t(`pj.lc.${v}`) })}</span>
                    <Icon name="close" size={10} />
                  </button>
                ))}
                {local.defect.map((v) => {
                  const defectDisp =
                    overview.defectSubtypes[v]?.shortName ??
                    (v === 'TO_INVESTIGATE'
                      ? 'TI'
                      : v === 'PRODUCT_BUG'
                        ? 'PB'
                        : v === 'AUTOMATION_BUG'
                          ? 'AB'
                          : v === 'SYSTEM_ISSUE'
                            ? 'SI'
                            : v === 'NO_DEFECT'
                              ? 'ND'
                              : v);
                  return (
                  <button
                    key={`def:${v}`}
                    type="button"
                    className="pj-chip alert"
                    data-testid={`failures-defect-chip-${v}`}
                    onClick={() => onLocalChange({ ...local, defect: local.defect.filter((x) => x !== v) })}
                  >
                    <span>{t('pj.fl.chipDefect', { val: defectDisp })}</span>
                    <Icon name="close" size={10} />
                  </button>
                  );
                })}
                {local.signals.map((v) => (
                  <button
                    key={`sig:${v}`}
                    type="button"
                    className="pj-chip"
                    onClick={() => onLocalChange({ ...local, signals: local.signals.filter((x) => x !== v) })}
                  >
                    <span>
                      {t('pj.fl.chipSignal', {
                        val:
                          v === 'retries'
                            ? t('pj.fl.sigHadRetries')
                            : v === 'issue'
                              ? t('pj.fl.sigHasIssue')
                              : t('pj.fl.sigSlow'),
                      })}
                    </span>
                    <Icon name="close" size={10} />
                  </button>
                ))}
                <button
                  type="button"
                  className="pj-chip clear-btn"
                  onClick={() => onLocalChange({ ...local, lifecycle: [], defect: [], signals: [] })}
                >
                  {t('pj.common.clear')}
                </button>
              </div>
            )}

            <div className="pj-table-scroll">
              <table className="pj-data-table" data-testid="failures-table">
                <thead>
                  <tr>
                    <th>{t('pj.fl.colScenario')}</th>
                    <th>{t('pj.fl.colLifecycle')}</th>
                    <th>{activeDimLabel}</th>
                    {hasLayerCol && <th>{t('pj.fl.colLayer')}</th>}
                    {hasPrioCol && <th>{t('pj.fl.colPriority')}</th>}
                    <th>{hasIssueCol ? t('pj.fl.colDefectIssue') : t('pj.fl.colDefect')}</th>
                    <th>{t('pj.fl.colHistory')}</th>
                    {viewPrefs.columns.duration && <th className="num-col">{t('pj.fl.colDuration')}</th>}
                    <th className="num-col">RP</th>
                  </tr>
                </thead>
                <tbody>
                  {pagedItems.items.length > 0 ? (
                    pagedItems.items.map((it) => {
                      const dimVals =
                        groupBy === '__SUITE__'
                          ? it.suitePath || t('pj.unattributed')
                          : it.attributes[groupBy]?.join(', ') || t('pj.unattributed');
                      const prioVal = it.attributes.priority?.[0]?.toUpperCase() ?? '—';
                      const layerVal = it.attributes.layer?.[0] ?? '—';
                      const itemUrl = testItemUrl(
                        overview.rpBaseUrl,
                        overview.rpVersion,
                        overview.project,
                        anchorRun.launchId,
                        it.itemId,
                        it.pathItemIds,
                      );
                      const durSlow =
                        !it.durDeltaWithheld &&
                        it.durDeltaMs !== null &&
                        it.baselineDurationMs !== null &&
                        it.baselineDurationMs > 0 &&
                        it.durDeltaMs >= 1500 &&
                        it.durDeltaMs / it.baselineDurationMs >= 0.45;

                      const rowDomId = `pj-case-row-fl-${anchorRun.launchId}-${it.itemId}`;
                      const isInspecting = activeCaseKey === `${anchorRun.launchId}:${it.itemId}`;

                      return (
                        <tr
                          key={it.itemId}
                          className={`clickable${isInspecting ? ' is-inspecting' : ''}`}
                          id={rowDomId}
                          data-case-row-key={`${anchorRun.launchId}:${it.itemId}`}
                          tabIndex={0}
                          onClick={() => openCaseForRow(it, anchorRun.launchId, undefined, rowDomId)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              openCaseForRow(it, anchorRun.launchId, undefined, rowDomId);
                            }
                          }}
                        >
                          <td className="pj-col-scenario">
                            {(() => {
                              const showRaw = hasDistinctRawName(it.displayName, it.name);
                              const idLabel = `${it.testCaseId ?? t('pj.id.missingShort')}${it.isAmbiguousInLaunch ? ` (${t('pj.id.dupCount', { n: it.launchCardinality })})` : ''}`;
                              const techLine = showRaw ? `${it.name} · ${idLabel}` : idLabel;
                              if (viewPrefs.tableDensity === 'compact') {
                                return (
                                  <>
                                    <div className="pj-case-display">
                                      {it.displayName}
                                      {it.paramsLabel && <span className="mono pj-muted"> [{it.paramsLabel}]</span>}
                                    </div>
                                    <div className="pj-case-sub-compact">
                                      <span className="pj-case-title-inline" title={techLine}>
                                        {techLine}
                                      </span>
                                      {it.errorExcerpt && (
                                        <span className="pj-case-err-inline" title={it.errorExcerpt}>
                                          · {it.errorExcerpt}
                                        </span>
                                      )}
                                    </div>
                                  </>
                                );
                              }
                              return (
                                <>
                                  <div className="pj-case-display">
                                    {it.displayName}
                                    {it.paramsLabel && <span className="mono pj-muted"> [{it.paramsLabel}]</span>}
                                  </div>
                                  <div className="pj-case-title">{techLine}</div>
                                  {it.errorExcerpt && (
                                    <div className="pj-case-err" title={it.errorExcerpt}>
                                      {it.errorExcerpt}
                                    </div>
                                  )}
                                </>
                              );
                            })()}
                          </td>
                          <td>
                            <span
                              className={`pj-pill ${it.lifecycle}`}
                              title={formatLifecycleTooltip(
                                it,
                                anchorRun.launchId,
                                analysis?.baseline?.launchId ?? null,
                                t,
                              )}
                            >
                              {t(`pj.lc.${it.lifecycle}`)}
                            </span>
                            {it.lifecycle === 'persistent' && it.consecutiveFailures >= 2 && (
                              <div className="pj-grp-meta num">
                                {it.historyIncomplete ? '≥' : ''}
                                {it.consecutiveFailures}×
                              </div>
                            )}
                            {it.historyIncomplete && (
                              <div className="pj-grp-meta">{t('pj.lc.partialHistoryShort')}</div>
                            )}
                          </td>
                          <td className="pj-col-dim" title={dimVals}>
                            {dimVals}
                          </td>
                          {hasLayerCol && <td className="mono pj-muted">{layerVal}</td>}
                          {hasPrioCol && (
                            <td
                              className="mono"
                              style={{
                                fontWeight: prioVal === 'P0' ? 680 : 500,
                                color: prioVal === 'P0' ? 'var(--critical)' : 'var(--ink-2)',
                              }}
                            >
                              {prioVal}
                            </td>
                          )}
                          <td>
                            {it.defect ? (
                              <span className={`pj-def-tag ${it.defect.typeRef}`} title={it.defect.longName}>
                                {it.defect.shortName}
                              </span>
                            ) : (
                              <span className="pj-muted">—</span>
                            )}
                            {hasIssueCol && it.defect && it.defect.externalIssues.length > 0 && (
                              <span className="mono" style={{ marginLeft: 4, color: 'var(--accent)', fontWeight: 600 }}>
                                {it.defect.externalIssues[0].ticketId}
                              </span>
                            )}
                          </td>
                          <td>
                            <HistoryStrip
                              cells={it.history}
                              anchorLaunchId={anchorRun.launchId}
                              dateFmt={dateFmt}
                              onSelectCell={(lid, iid) => openCaseForRow(it, lid, iid, rowDomId)}
                            />
                          </td>
                          {viewPrefs.columns.duration && (
                            <td className="num-col num mono">
                              <div>{fmtDurationMs(it.finalDurationMs)}</div>
                              {it.retries.length > 0 && viewPrefs.signals.retryBadge && (
                                <div className="pj-warn" style={{ fontSize: 10 }}>
                                  {t('pj.common.attemptsShort', { n: it.attemptCount })}
                                </div>
                              )}
                              {durSlow && viewPrefs.signals.durDelta && it.durDeltaMs !== null && (
                                <div className="pj-warn" style={{ fontSize: 10 }}>
                                  +{fmtDurationMs(it.durDeltaMs)}
                                </div>
                              )}
                            </td>
                          )}
                          <td className="num-col" onClick={(e) => e.stopPropagation()}>
                            <div className="pj-row-actions">
                              {onEnterDualCase && (
                                <button
                                  type="button"
                                  className="pj-row-compare-btn"
                                  data-testid={`row-compare-btn-${it.itemId}`}
                                  title={t('pj.case.pinAndCompare')}
                                  onClick={() => openDualForRow(it)}
                                >
                                  {t('pj.case.compareActionShort')}
                                </button>
                              )}
                              <ExternalLink className="pj-rp-mini" href={itemUrl} title={t('pj.common.openInRp')}>
                                RP
                              </ExternalLink>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan={9} className="pj-zero-match-cell">
                        <div className="pj-zero-match-stack">
                          <div className="pj-zero-match-box" data-testid="failures-zero-match-banner">
                            {allItems.length > 0 ? (
                              <p className="pj-zero-match-summary num">
                                {t('pj.case.zeroMatchSummary', {
                                  runId: anchorRun.launchId,
                                  failed: failedTotal,
                                  total: allItems.length,
                                })}
                              </p>
                            ) : (
                              <div className="pj-zero-match-title">{t('pj.fl.emptyMatch')}</div>
                            )}
                            <div className="pj-zero-match-actions">
                              {(hasFailuresLocalFilters(local) || hasActiveSharedFilters(shared) || local.failScope !== 'failed') && (
                                <button
                                  type="button"
                                  className="btn btn--sm btn--primary"
                                  data-testid="failures-clear-all-filters"
                                  onClick={clearFiltersHandler}
                                >
                                  {t('pj.case.clearAllFilters')}
                                </button>
                              )}
                            </div>
                          </div>
                          {crossLaunchSearchEnabled && onOpenCrossLaunchSearch && (
                            <div className="pj-empty-cross-cta pj-empty-cross-cta--centered" data-testid="pj-failures-zero-match-cta">
                              <span>{t('search.entry.zeroMatchHint')}</span>
                              <button
                                type="button"
                                className="btn btn--sm"
                                onClick={(e) => onOpenCrossLaunchSearch(shared.q, e.currentTarget)}
                              >
                                {t('search.entry.zeroMatchCta')}
                              </button>
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {visibleItems.length > 25 && (
              <TablePagination
                page={pagedItems.page}
                pageSize={pageSize}
                totalItems={pagedItems.totalItems}
                totalPages={pagedItems.totalPages}
                startIndex={pagedItems.startIndex}
                endIndex={pagedItems.endIndex}
                onPageChange={setPage}
                onPageSizeChange={(sz) => {
                  setPageSize(sz);
                  setPage(1);
                }}
                testId="failures-pagination"
              />
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
