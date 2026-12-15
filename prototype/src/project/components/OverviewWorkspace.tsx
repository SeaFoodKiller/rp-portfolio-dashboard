/**
 * Project Quality Intelligence V1 — Mode 1: Overview Workspace
 *
 * Implements:
 * - Current Qualified Snapshot Strip (permanently pinned to currentRun per DI-01; honest governance per DI-02/DI-03/PD-DI-10/PD-DI-34)
 * - Dual-Track Execution & Quality Timeline (brushable, C/A/B pins, critical line ONLY from configured stream per FR-08)
 * - Historical Anchor Contextual Banner (compact amber bar when inspecting anchor != current)
 * - Component Intelligence Panel with `Summary | History` switch (B1 visual-first heatmap loaded lazily at L3 with real progress & Cancel)
 * - What Changed Investigation Feed (responds to anchor & shared metadata filters)
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  EnrichedLeafItem,
  GovernedStreamParity,
  HistoryMatrixDto,
  LaunchAnalysisDto,
  ProjectLaunchSummary,
  ProjectOverviewDto,
  ProjectScopeOption,
  ReportingGapInfo,
} from '../../domain/projectTypes';
import { localeInfo } from '../../i18n/intl';
import { useI18n } from '../../i18n/provider';
import { t } from '../../i18n/t';
import { Icon } from '../../components/primitives';
import type { L3Progress } from '../api';
import {
  fmtCount,
  fmtDeltaSafe,
  fmtDurationMs,
  fmtRateSafe,
  fmtShortDate,
  fmtShortDateTime,
  hasDistinctRawName,
  matchesSharedFilters,
  paginateSlice,
  type PageSizeOption,
  type SharedFilters,
  type ViewPreferences,
  type WindowOption,
} from '../state';
import { buildDiagnosticTrack } from '../diagnosticTrack';
import { TablePagination } from './TablePagination';
import type { CaseNavEntry } from './EvidenceInspector';

export interface OverviewWorkspaceProps {
  overview: ProjectOverviewDto;
  scope: ProjectScopeOption;
  governedParity: GovernedStreamParity | null;
  currentRun: ProjectLaunchSummary | null;
  currentBaseline: ProjectLaunchSummary | null;
  anchorRun: ProjectLaunchSummary | null;
  qualifiedCohortAsc: ProjectLaunchSummary[];
  windowQualifiedAsc?: ProjectLaunchSummary[];
  slicedQualifiedAsc: ProjectLaunchSummary[];
  slicedDiagnostics: ProjectLaunchSummary[];
  allScopeGaps: ReportingGapInfo[];
  windowGaps?: ReportingGapInfo[];
  slicedGaps: ReportingGapInfo[];
  windowOpt?: WindowOption;
  onWindowChange?: (win: WindowOption) => void;
  analysis: LaunchAnalysisDto | null;
  analysisLoading: boolean;
  analysisError: string | null;
  onRetryAnalysis: () => void;
  groupBy: string;
  shared: SharedFilters;
  onToggleSharedAttr: (dim: string, val: string) => void;
  onClearSharedDim: (dim: string) => void;
  brushRange: [number, number] | null;
  onBrushChange: (range: [number, number] | null) => void;
  onSelectAnchor: (launchId: number | null) => void;
  onSelectHeatmapCell: (dim: string, groupVal: string, launchId: number) => void;
  onComparePair: (baseId: number, candId: number) => void;
  onJumpFailures: (useCurrent: boolean) => void;
  onJumpStability: () => void;
  onOpenCase: (
    item: EnrichedLeafItem,
    launchId: number,
    specificItemId?: number,
    navContext?: { navList: CaseNavEntry[]; rowDomId?: string },
  ) => void;
  activeCaseKey?: string | null;
  onOpenDiagnostic: (launch: ProjectLaunchSummary) => void;
  onOpenGap: (gap: ReportingGapInfo) => void;
  focusedDiagnosticLaunch?: ProjectLaunchSummary | null;
  onClearFocusedDiagnostic?: () => void;
  viewPrefs: ViewPreferences;
  onToggleHeatmapValues: (show: boolean) => void;
  compView: 'summary' | 'history';
  onCompViewChange: (v: 'summary' | 'history') => void;
  historyMatrix: HistoryMatrixDto | null;
  historyLoading: boolean;
  historyProgress: L3Progress | null;
  historyError: string | null;
  historyCanceled: boolean;
  onCancelHistory: () => void;
  onRetryHistory: () => void;
  historyDepth: number;
  onHistoryDepthChange: (depth: number) => void;
}

type MatrixSort = 'delta' | 'name' | 'rate' | 'changes';
type FeedTab = 'passed_to_failed' | 'reintroduced' | 'candidate_only' | 'recovered' | 'slow' | 'unknown';

export function OverviewWorkspace(props: OverviewWorkspaceProps) {
  const {
    overview,
    scope,
    governedParity,
    currentRun,
    currentBaseline,
    anchorRun,
    qualifiedCohortAsc,
    windowQualifiedAsc,
    slicedQualifiedAsc,
    slicedDiagnostics,
    allScopeGaps,
    windowGaps,
    slicedGaps,
    windowOpt,
    onWindowChange,
    analysis: rawAnalysis,
    analysisLoading,
    analysisError,
    onRetryAnalysis,
    groupBy,
    shared,
    onToggleSharedAttr,
    onClearSharedDim,
    brushRange,
    onBrushChange,
    onSelectAnchor,
    onSelectHeatmapCell,
    onComparePair,
    onJumpFailures,
    onJumpStability,
    onOpenCase,
    activeCaseKey = null,
    onOpenDiagnostic,
    onOpenGap,
    focusedDiagnosticLaunch,
    onClearFocusedDiagnostic,
    viewPrefs,
    onToggleHeatmapValues,
    compView,
    onCompViewChange,
    historyMatrix,
    historyLoading,
    historyProgress,
    historyError,
    historyCanceled,
    onCancelHistory,
    onRetryHistory,
    historyDepth,
    onHistoryDepthChange,
  } = props;

  const { locale } = useI18n();
  const dateFmt = localeInfo(locale).format;
  const [matrixSort, setMatrixSort] = useState<MatrixSort>('delta');
  // PL-11 (CP-08): null means "no explicit user selection yet in this context" -> auto-select first non-empty bucket;
  // explicit clicks persist through routine data refreshes until scope or anchor changes!
  const [userSelectedFeedTab, setUserSelectedFeedTab] = useState<FeedTab | null>(null);
  const [compPage, setCompPage] = useState(1);
  const [compPageSize, setCompPageSize] = useState<PageSizeOption>(25);

  useEffect(() => {
    setCompPage(1);
  }, [groupBy, matrixSort, anchorRun?.launchId, scope.id]);

  useEffect(() => {
    setUserSelectedFeedTab(null);
  }, [scope.id, anchorRun?.launchId]);

  // ST-01: Timeline strictly reflects the active Window (not the entire retrieved project history!)
  const effectiveWindowQualified = windowQualifiedAsc ?? slicedQualifiedAsc;
  const effectiveWindowGaps = windowGaps ?? slicedGaps;
  void allScopeGaps;

  // Defense-in-depth (TEST-07 / UX-03 / PD-DI-31): never render stale L2 analysis for a different anchor/scope!
  const analysis = useMemo(
    () => (rawAnalysis && anchorRun && rawAnalysis.launch.launchId === anchorRun.launchId ? rawAnalysis : null),
    [rawAnalysis, anchorRun],
  );

  // Lookup true defect category CSS class by shortName (TEST-04)
  const defectTypeRefByShort = useMemo(() => {
    const m = new Map<string, string>();
    for (const st of Object.values(overview.defectSubtypes)) {
      m.set(st.shortName, st.typeRef);
    }
    return m;
  }, [overview.defectSubtypes]);

  const dragOriginXRef = useRef<number | null>(null);
  const suppressClickRef = useRef(false);
  const [hoverTip, setHoverTip] = useState<{
    xPct: number;
    yPx: number;
    flipLeft: boolean;
    html: { title: string; rows: Array<{ label: string; value: string; dot?: 'rate' | 'fail' | 'neutral' }>; hint: string };
  } | null>(null);
  const [hoveredSlotIdx, setHoveredSlotIdx] = useState<number | null>(null);
  const [hoveredDiagKey, setHoveredDiagKey] = useState<string | null>(null);
  const [expandedGapGroupKey, setExpandedGapGroupKey] = useState<string | null>(null);
  const [dragStartIdx, setDragStartIdx] = useState<number | null>(null);
  const [dragEndIdx, setDragEndIdx] = useState<number | null>(null);
  const svgWrapRef = useRef<HTMLDivElement>(null);

  // UX-14(b): Clear any active tooltip/hover state cleanly when project, scope, window, or brush changes
  useEffect(() => {
    setHoverTip(null);
    setHoveredSlotIdx(null);
    setHoveredDiagKey(null);
    setExpandedGapGroupKey(null);
  }, [overview.project, scope.id, windowOpt, brushRange?.[0], brushRange?.[1]]);

  const isHistoricalAnchor = Boolean(anchorRun && currentRun && anchorRun.launchId !== currentRun.launchId);

  // Latest qualified run baseline eligibility (strictly for Current Snapshot strip — DI-01 / ST-01).
  const currentDeltaInfo = useMemo(() => {
    if (!currentRun || !currentBaseline || currentRun.passRate === null || currentBaseline.passRate === null) {
      return { allowOfficial: false, deltaPp: null as number | null, lowConf: false, volPct: null as number | null };
    }
    if (scope.heterogeneous && currentBaseline.name !== currentRun.name) {
      return { allowOfficial: false, deltaPp: null, lowConf: false, volPct: null };
    }
    const baseTotal = currentBaseline.counts.total;
    const candTotal = currentRun.counts.total;
    if (baseTotal === 0 || candTotal === 0) {
      return { allowOfficial: false, deltaPp: null, lowConf: false, volPct: null };
    }
    const volPct = ((candTotal - baseTotal) / baseTotal) * 100;
    const lowConf = Math.abs(candTotal - baseTotal) / baseTotal > scope.scopeTolerance;
    if (lowConf) return { allowOfficial: false, deltaPp: null, lowConf: true, volPct };
    return {
      allowOfficial: true,
      deltaPp: Math.round((currentRun.passRate - currentBaseline.passRate) * 100 * 1000) / 1000,
      lowConf: false,
      volPct,
    };
  }, [currentRun, currentBaseline, scope.scopeTolerance, scope.heterogeneous]);

  const interruptedInWin = useMemo(
    () => slicedDiagnostics.filter((d) => d.diagnosticKind === 'interrupted'),
    [slicedDiagnostics],
  );
  const adhocInWin = useMemo(
    () => slicedDiagnostics.filter((d) => d.diagnosticKind === 'adhoc'),
    [slicedDiagnostics],
  );
  const debugInWin = useMemo(
    () => slicedDiagnostics.filter((d) => d.diagnosticKind === 'debug'),
    [slicedDiagnostics],
  );

  // Median wall-clock duration across qualified runs in active window.
  const medianWallMs = useMemo(() => {
    const durs = slicedQualifiedAsc
      .map((r) => r.wallClockDurationMs)
      .filter((v): v is number => v !== null && v > 0)
      .sort((a, b) => a - b);
    return durs.length > 0 ? durs[Math.floor(durs.length / 2)] : null;
  }, [slicedQualifiedAsc]);

  // Governed expected windows ONLY when cadenceConfigured === true (DI-02 / PD-DI-09 / PD-DI-10).
  const expectedGovernedWindows = scope.cadenceConfigured && !brushRange
    ? slicedQualifiedAsc.length + slicedGaps.length
    : null;

  // For governed streams where Portfolio says latest execution is INCOMPLETE or INTERRUPTED (e.g. clearing EOD #4099
  // which is both INTERRUPTED and >26h overdue), preserve exact Portfolio formal quality semantics (TEST-02 / PD-DI-04 / PD-DI-34)!
  const latestStreamIncomplete = Boolean(
    governedParity &&
      (governedParity.reportingCoverage === 'incomplete' ||
        governedParity.executionSignal === 'interrupted' ||
        governedParity.latestStatus === 'INTERRUPTED' ||
        governedParity.latestStatus === 'STOPPED' ||
        governedParity.latestStatus === 'CANCELLED'),
  );
  const latestStreamOverdue = Boolean(
    governedParity && !latestStreamIncomplete && governedParity.reportingCoverage === 'overdue',
  );

  // Anchor-scoped items for Component Summary & What Changed Feed.
  const anchorGroupCollection = useMemo(() => {
    if (!analysis) return null;
    return analysis.groupsByDimension[groupBy] ?? analysis.groupsByDimension[analysis.defaultGroupBy] ?? null;
  }, [analysis, groupBy]);

  const sortedMatrixRows = useMemo(() => {
    if (!anchorGroupCollection) return [];
    const rows = [...anchorGroupCollection.rows];
    rows.sort((a, b) => {
      if (a.isUnattributed !== b.isUnattributed && matrixSort !== 'name') return a.isUnattributed ? 1 : -1;
      switch (matrixSort) {
        case 'name':
          return a.label.localeCompare(b.label);
        case 'rate':
          return (a.passRate ?? 2) - (b.passRate ?? 2);
        case 'changes':
          return (
            b.regressed + b.reintroduced + b.recovered + b.candidateOnly -
            (a.regressed + a.reintroduced + a.recovered + a.candidateOnly)
          );
        default:
          return (
            (a.deltaPp ?? 0) - (b.deltaPp ?? 0) ||
            b.regressed + b.reintroduced - (a.regressed + a.reintroduced) ||
            b.failed - a.failed ||
            a.label.localeCompare(b.label)
          );
      }
    });
    return rows;
  }, [anchorGroupCollection, matrixSort]);

  const scopedAnchorItems = useMemo(() => {
    if (!analysis) return [];
    return analysis.items.filter((it) => matchesSharedFilters(it, shared));
  }, [analysis, shared]);

  const feedBuckets = useMemo(() => {
    return {
      passed_to_failed: scopedAnchorItems.filter((i) => i.lifecycle === 'passed_to_failed'),
      reintroduced: scopedAnchorItems.filter((i) => i.lifecycle === 'reintroduced'),
      candidate_only: scopedAnchorItems.filter((i) => i.lifecycle === 'candidate_only' && i.status === 'FAILED'),
      recovered: scopedAnchorItems.filter((i) => i.lifecycle === 'recovered'),
      slow: scopedAnchorItems.filter(
        (i) =>
          !i.durDeltaWithheld &&
          i.durDeltaMs !== null &&
          i.baselineDurationMs !== null &&
          i.baselineDurationMs > 0 &&
          i.durDeltaMs >= 1500 &&
          i.durDeltaMs / i.baselineDurationMs >= 0.45,
      ),
      unknown: scopedAnchorItems.filter(
        (i) => (i.lifecycle === 'unknown_history' || i.lifecycle === 'ambiguous') && i.status === 'FAILED',
      ),
    };
  }, [scopedAnchorItems]);

  const hasBaseline = Boolean(analysis?.baseline);
  const FEED_ORDER: FeedTab[] = ['passed_to_failed', 'reintroduced', 'candidate_only', 'recovered', 'slow', 'unknown'];
  const allFeedBucketsEmpty = FEED_ORDER.every((k) => feedBuckets[k].length === 0);
  const defaultFeedTab: FeedTab = FEED_ORDER.find((k) => feedBuckets[k].length > 0) ?? 'passed_to_failed';
  const effectiveFeedTab: FeedTab = !hasBaseline ? 'unknown' : userSelectedFeedTab ?? defaultFeedTab;
  const activeFeedList = feedBuckets[effectiveFeedTab] ?? [];

  const compPagination = useMemo(
    () => (sortedMatrixRows.length > 25 ? paginateSlice(sortedMatrixRows, compPage, compPageSize) : null),
    [sortedMatrixRows, compPage, compPageSize],
  );
  const displayedMatrixRows = compPagination ? compPagination.items : sortedMatrixRows;

  // Timeline slots strictly bound to active Window (qualified/observed runs + governed reporting gaps, ST-01)
  const timelineSlots = useMemo(() => {
    const out: Array<
      | { kind: 'run'; ts: number; date: string; run: ProjectLaunchSummary }
      | { kind: 'gap'; ts: number; date: string; gap: ReportingGapInfo }
    > = [];
    for (const r of effectiveWindowQualified) {
      out.push({
        kind: 'run',
        ts: Date.parse(r.endTime ?? r.startTime) || 0,
        date: (r.endTime ?? r.startTime).slice(0, 10),
        run: r,
      });
    }
    for (const g of effectiveWindowGaps) {
      out.push({
        kind: 'gap',
        ts: Date.parse(g.expectedAt) || 0,
        date: g.date,
        gap: g,
      });
    }
    out.sort((a, b) => a.ts - b.ts);
    return out;
  }, [effectiveWindowQualified, effectiveWindowGaps]);

  const activeDimLabel = useMemo(() => {
    if (groupBy === '__SUITE__') return t('pj.dim.suite');
    const found = analysis?.dimensions.find((d) => d.key === groupBy);
    return found ? found.label : groupBy;
  }, [analysis, groupBy]);

  const activeGroupValues = shared.attrs[groupBy] ?? [];
  const metaCoverageSummary = useMemo(() => {
    if (!analysis) return null;
    const customDims = analysis.dimensions.filter((d) => d.key !== '__SUITE__');
    if (customDims.length === 0) return t('pj.meta.noItemAttrs');
    return customDims
      .slice(0, 2)
      .map((d) => `${d.coveragePct.toFixed(0)}% ${d.key}`)
      .join(' · ');
  }, [analysis]);

  // Empty state if project has zero runs at all in selected scope (PL-02: honest "No qualified evidence" heading)
  if (!currentRun && slicedDiagnostics.length === 0) {
    return (
      <section className="pj-panel" style={{ padding: 24 }} data-testid="no-qualified-evidence-panel">
        <span className="pj-eyebrow muted">{scope.label}</span>
        <h2 style={{ marginTop: 4 }}>
          {scope.cadenceConfigured ? t('pj.ov.noQualifiedEvidence') : t('pj.ov.noRunsTitle')}
        </h2>
        <p className="pj-muted" style={{ marginTop: 6 }}>
          {t('pj.ov.noRunsDesc', { project: overview.project })}
        </p>
      </section>
    );
  }

  // ---- Adaptive Timeline geometry calculation (ST-01: clean for 0, 1, 2, 10-30, and 100-400 runs) ----
  const W = 1120;
  const H = 176;
  const padL = 48;
  const padR = 60;
  const padT = 24;
  const upperB = 132;
  const plotW = W - padL - padR;
  const nSlots = timelineSlots.length;
  const isDenseTimeline = nSlots > 30;
  // UX-14(c): inner horizontal breathing room keeps Slot-0 / Current away from Y-axes
  const innerPadX = isDenseTimeline ? 4 : 18;
  const xAt = (i: number) => {
    if (nSlots <= 1) return padL + plotW * 0.5;
    if (nSlots === 2) return padL + plotW * (i === 0 ? 0.25 : 0.75);
    return padL + innerPadX + (i / (nSlots - 1)) * (plotW - innerPadX * 2);
  };
  const barW = nSlots <= 20 ? 12 : Math.max(1.8, Math.min(10, (plotW / Math.max(1, nSlots)) * 0.62));

  const rates = effectiveWindowQualified.map((r) => (r.passRate ?? 1) * 100);
  const minRate = Math.max(0, Math.min(85, Math.floor((Math.min(...rates, 90) - 5) / 5) * 5));
  const maxRate = 100;
  const yRate = (pctVal: number) => padT + ((maxRate - pctVal) / Math.max(5, maxRate - minRate)) * (upperB - padT);
  const maxFail = Math.max(5, ...effectiveWindowQualified.map((r) => r.counts.failed));
  const barH = (f: number) => (f / maxFail) * 44;

  // Non-overlapping X-axis label thinning: prioritizes C / A / B, first, and last, then >= 72px spacing (ST-01)
  const visibleLabelIndices = new Set<number>();
  if (nSlots > 0) {
    const minLabelGap = isDenseTimeline ? 80 : 54;
    const priorityIndices: number[] = [];
    timelineSlots.forEach((sl, i) => {
      if (sl.kind === 'gap') {
        priorityIndices.push(i);
        return;
      }
      const rid = sl.run.launchId;
      if (
        currentRun?.launchId === rid ||
        (isHistoricalAnchor && anchorRun?.launchId === rid) ||
        analysis?.baseline?.launchId === rid
      ) {
        priorityIndices.push(i);
      }
    });
    priorityIndices.push(0, nSlots - 1);
    const chosenXs: number[] = [];
    const tryAdd = (idx: number) => {
      if (visibleLabelIndices.has(idx)) return;
      const x = xAt(idx);
      if (chosenXs.every((cx) => Math.abs(cx - x) >= minLabelGap)) {
        visibleLabelIndices.add(idx);
        chosenXs.push(x);
      }
    };
    for (const idx of priorityIndices) tryAdd(idx);
    const step = isDenseTimeline ? Math.max(1, Math.floor(nSlots / 12)) : 1;
    for (let i = 0; i < nSlots; i += step) tryAdd(i);
  }

  const tickStep = maxRate - minRate <= 25 ? 5 : maxRate - minRate <= 50 ? 10 : 20;
  const ticks: number[] = [];
  for (let v = minRate; v <= 100; v += tickStep) ticks.push(v);
  if (!ticks.includes(100)) ticks.push(100);

  // FR-08: Critical threshold line ONLY if explicitly configured by governance stream!
  const configuredCritPct = scope.criticalPassRate !== null ? Math.round(scope.criticalPassRate * 100) : null;

  const activeIds = new Set(slicedQualifiedAsc.map((r) => r.launchId));

  // PL-07 / CP-05: Split trend segments by active vs outside-brush runs so muted regions never keep full-opacity line/fill
  const segPaths: Array<{ d: string; muted: boolean }> = [];
  const areaPaths: Array<{ d: string; muted: boolean }> = [];
  let curSeg: Array<{ x: number; y: number; inWin: boolean }> = [];
  const flushSeg = () => {
    if (curSeg.length < 2) {
      curSeg = [];
      return;
    }
    // Emit contiguous sub-segments grouped by inWin status (sharing boundary vertex so the line stays continuous)
    let runStart = 0;
    for (let k = 1; k < curSeg.length; k += 1) {
      const segMuted = !curSeg[k - 1].inWin || !curSeg[k].inWin;
      const nextIsSame =
        k + 1 < curSeg.length && (!curSeg[k].inWin || !curSeg[k + 1].inWin) === segMuted;
      if (!nextIsSame) {
        const sub = curSeg.slice(runStart, k + 1);
        segPaths.push({
          d: 'M' + sub.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' L'),
          muted: segMuted,
        });
        areaPaths.push({
          d:
            `M${sub[0].x.toFixed(1)},${upperB} L` +
            sub.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' L') +
            ` L${sub[sub.length - 1].x.toFixed(1)},${upperB} Z`,
          muted: segMuted,
        });
        runStart = k;
      }
    }
    curSeg = [];
  };
  timelineSlots.forEach((sl, i) => {
    if (sl.kind === 'run') {
      curSeg.push({
        x: xAt(i),
        y: yRate((sl.run.passRate ?? 0) * 100),
        inWin: activeIds.has(sl.run.launchId),
      });
    } else {
      flushSeg();
    }
  });
  flushSeg();

  // Compute active selection boundary divider when a brush sub-selection mutes earlier/later runs (CP-05)
  let activeSlotRange: { firstActive: number; lastActive: number } | null = null;
  if (brushRange && nSlots > 0) {
    let firstActive = -1;
    let lastActive = -1;
    timelineSlots.forEach((sl, i) => {
      if (sl.kind === 'run' && activeIds.has(sl.run.launchId)) {
        if (firstActive === -1) firstActive = i;
        lastActive = i;
      }
    });
    if (firstActive !== -1) activeSlotRange = { firstActive, lastActive };
  }

  // Diagnostic track model: chronological rail dots + consecutive missing-date grouping (Defect 3: F1/J1)
  const xForTs = (ts: number) => {
    if (nSlots === 0) return padL + plotW * 0.5;
    let bestIdx = 0;
    for (let i = 0; i < timelineSlots.length; i += 1) {
      if (timelineSlots[i].ts <= ts) bestIdx = i;
    }
    if (timelineSlots[bestIdx]?.ts === ts) return xAt(bestIdx);
    return bestIdx < timelineSlots.length - 1 ? (xAt(bestIdx) + xAt(bestIdx + 1)) / 2 : xAt(bestIdx);
  };

  const diagTrack = buildDiagnosticTrack({
    gaps: slicedGaps,
    diagnostics: slicedDiagnostics,
    xForTs,
  });
  const activeDiagKey =
    hoveredDiagKey ?? (focusedDiagnosticLaunch ? `diag:${focusedDiagnosticLaunch.launchId}` : null);
  const expandedGapGroup =
    expandedGapGroupKey
      ? diagTrack.items.find(
          (item): item is Extract<(typeof diagTrack.items)[number], { kind: 'gap-group' }> =>
            item.kind === 'gap-group' && item.key === expandedGapGroupKey,
        ) ?? null
      : null;
  const slotStep = nSlots > 1 ? (plotW - innerPadX * 2) / (nSlots - 1) : plotW;
  const gapBandW = Math.min(32, Math.max(10, slotStep * 0.72));
  const showGapBandText = slotStep >= 36;

  // Brush overlay box
  let brushBox: { x: number; w: number } | null = null;
  if (dragStartIdx !== null && dragEndIdx !== null && nSlots > 0) {
    const lo = Math.min(dragStartIdx, dragEndIdx);
    const hi = Math.max(dragStartIdx, dragEndIdx);
    const x1 = Math.max(padL, xAt(lo) - 18);
    const x2 = Math.min(W - padR, xAt(hi) + 18);
    brushBox = { x: x1, w: Math.max(14, x2 - x1) };
  } else if (brushRange && nSlots > 0) {
    const idxs = timelineSlots
      .map((s, i) => (s.kind === 'run' && s.run.launchId >= brushRange[0] && s.run.launchId <= brushRange[1] ? i : -1))
      .filter((i) => i >= 0);
    if (idxs.length > 0) {
      const x1 = Math.max(padL, xAt(idxs[0]) - 18);
      const x2 = Math.min(W - padR, xAt(idxs[idxs.length - 1]) + 18);
      brushBox = { x: x1, w: Math.max(14, x2 - x1) };
    }
  }

  const slotIndexFromClientX = (clientX: number): number => {
    const wrap = svgWrapRef.current;
    if (!wrap || nSlots === 0) return 0;
    const rect = wrap.getBoundingClientRect();
    const svgX = ((clientX - rect.left) / Math.max(1, rect.width)) * W;
    let best = 0;
    let bestDist = Infinity;
    for (let i = 0; i < nSlots; i += 1) {
      const dist = Math.abs(xAt(i) - svgX);
      if (dist < bestDist) {
        bestDist = dist;
        best = i;
      }
    }
    return best;
  };

  const finishBrush = (endClientX: number) => {
    if (dragStartIdx === null) return;
    const endIdx = slotIndexFromClientX(endClientX);
    const lo = Math.min(dragStartIdx, endIdx);
    const hi = Math.max(dragStartIdx, endIdx);
    setDragStartIdx(null);
    setDragEndIdx(null);
    if (hi > lo) {
      const runIds = timelineSlots
        .slice(lo, hi + 1)
        .filter((s): s is Extract<typeof s, { kind: 'run' }> => s.kind === 'run')
        .map((s) => s.run.launchId);
      if (runIds.length >= 2) {
        onBrushChange([Math.min(...runIds), Math.max(...runIds)]);
      }
    }
  };

  // PL-02: Distinguish fresh Current pin (C) vs Overdue / Interrupted-latest Last Qualified pin (L)
  const isLastQualifiedPin = latestStreamOverdue || latestStreamIncomplete;
  const qualityCardEyebrow = latestStreamIncomplete
    ? t('pj.ov.currentExecIncomplete')
    : !currentRun
      ? t('pj.ov.noQualifiedEvidence')
      : latestStreamOverdue
        ? t('pj.ov.lastQualifiedQuality')
        : scope.cadenceConfigured
          ? t('pj.ov.currentQuality')
          : t('pj.ov.latestObservedQuality');

  return (
    <div>
      {/* PL-01: Contextual diagnostic focus banner when navigating from an interrupted Portfolio stream */}
      {focusedDiagnosticLaunch && (
        <div className="pj-notice danger" role="status" data-testid="focused-diagnostic-banner">
          <span>
            {t('pj.ov.focusedDiagBanner', {
              id: focusedDiagnosticLaunch.launchId,
              ran: fmtCount(focusedDiagnosticLaunch.counts.total),
              stream: scope.label,
            })}
          </span>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <button
              type="button"
              className="btn btn--sm btn--primary"
              onClick={() => onOpenDiagnostic(focusedDiagnosticLaunch)}
            >
              {t('pj.ov.inspectInterrupted', { id: focusedDiagnosticLaunch.launchId })}
            </button>
            {onClearFocusedDiagnostic && (
              <button type="button" className="btn btn--sm" onClick={onClearFocusedDiagnostic}>
                {t('pj.common.dismiss')}
              </button>
            )}
          </div>
        </div>
      )}

      {/* 1. CURRENT QUALIFIED SNAPSHOT STRIP (Permanently pinned — DI-01, DI-02, DI-03, PD-DI-34, PL-02) */}
      <section className="pj-signal-strip" aria-label={t('pj.ov.snapshotAria')}>
        {/* Coverage Cell */}
        <div className="pj-signal-coverage">
          <div className="pj-cov-top">
            <span className="pj-eyebrow">
              {scope.cadenceConfigured ? t('pj.ov.govCoverage') : t('pj.ov.obsCoverage')}
            </span>
            <span className="pj-sig-anchor">{scope.label}</span>
          </div>

          <div className="pj-cov-value">
            {expectedGovernedWindows !== null ? (
              <>
                <strong className="num">
                  {slicedQualifiedAsc.length} <small>{t('pj.ov.ofExpected', { n: expectedGovernedWindows })}</small>
                </strong>
                <div className="pj-cov-desc">
                  <b>{t('pj.ov.govWindowsReported')}</b>
                  {governedParity ? ` · ${t(`coverage.${governedParity.reportingCoverage}.label`)}` : ''}
                </div>
              </>
            ) : scope.cadenceConfigured ? (
              <>
                <strong className="num">
                  {slicedQualifiedAsc.length} <small>{t('pj.ov.runsUnit')}</small>
                </strong>
                <div className="pj-cov-desc">{t('pj.ov.brushedCohortDesc')}</div>
              </>
            ) : (
              <>
                <strong className="num">
                  {slicedQualifiedAsc.length} <small>{t('pj.ov.runsUnit')}</small>
                </strong>
                <div className="pj-cov-desc">{t('pj.ov.cadenceNotConfigured')}</div>
              </>
            )}
          </div>

          <div className="pj-cov-bar" aria-hidden="true">
            {slicedQualifiedAsc.length > 40 ? (
              <>
                <span className="counted" style={{ flex: slicedQualifiedAsc.length }} />
                {slicedGaps.length > 0 && <span className="gap" style={{ flex: slicedGaps.length }} />}
              </>
            ) : (
              <>
                {slicedQualifiedAsc.map((r) => (
                  <span key={r.launchId} className="counted" style={{ flex: 1 }} />
                ))}
                {slicedGaps.map((g) => (
                  <span key={g.gapId} className="gap" style={{ flex: 1 }} />
                ))}
              </>
            )}
          </div>

          {slicedGaps.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
              {slicedGaps.map((g) => (
                <button key={g.gapId} type="button" className="pj-excl-btn" onClick={() => onOpenGap(g)}>
                  <i className="pj-mark gap" />
                  <span>{t('pj.ov.missedWindowBtn', { date: fmtShortDate(g.date, dateFmt) })}</span>
                </button>
              ))}
            </div>
          )}

          <div className="pj-diag-sep-row">
            <span className="pj-diag-sep-lbl">{t('pj.ov.diagOutsideDenom')}</span>
            {interruptedInWin.map((d) => (
              <button key={d.launchId} type="button" className="pj-excl-btn" onClick={() => onOpenDiagnostic(d)}>
                <i className="pj-mark interrupted" />
                <span>
                  {t('pj.diag.interrupted')} #{d.launchId}
                </span>
              </button>
            ))}
            {adhocInWin.map((d) => (
              <button key={d.launchId} type="button" className="pj-excl-btn" onClick={() => onOpenDiagnostic(d)}>
                <i className="pj-mark adhoc" />
                <span>
                  {t('pj.diag.adhoc')} #{d.launchId}
                </span>
              </button>
            ))}
            {debugInWin.map((d) => (
              <button key={d.launchId} type="button" className="pj-excl-btn" onClick={() => onOpenDiagnostic(d)}>
                <i className="pj-mark debug" />
                <span>
                  {t('pj.diag.debug')} #{d.launchId}
                </span>
              </button>
            ))}
            {slicedDiagnostics.length === 0 && (
              <span className="pj-cov-desc">{t('pj.ov.noneInWindow')}</span>
            )}
          </div>
        </div>

        {/* Current Test Quality Cell (Strictly pinned to currentRun — DI-01 / PD-DI-34 / PL-02) */}
        <article className="pj-signal-cell" data-testid="current-quality-card">
          <div>
            <div className="pj-sig-head">
              <span className="pj-eyebrow muted">{qualityCardEyebrow}</span>
              {latestStreamOverdue && currentRun ? (
                <span className="pj-pill unknown_history" data-testid="overdue-freshness-badge">
                  {t('coverage.overdue.label')}
                </span>
              ) : (
                <span className="pj-sig-anchor">
                  {latestStreamIncomplete && governedParity?.latestLaunchId
                    ? `#${governedParity.latestLaunchId}`
                    : currentRun
                      ? t('pj.ov.latestPin', { id: currentRun.launchId })
                      : '—'}
                </span>
              )}
            </div>

            {latestStreamIncomplete && governedParity ? (
              <>
                <div className="pj-sig-lead">
                  <strong className="pj-neg" style={{ fontSize: 19 }}>
                    {t('coverage.incomplete.label')}
                  </strong>
                </div>
                <p className="pj-sig-detail">
                  {t('pj.ov.incompleteLatestNote', {
                    id: governedParity.latestLaunchId ?? 0,
                    ran: governedParity.latestCounts?.total ?? 0,
                  })}
                </p>
              </>
            ) : currentRun ? (
              <>
                <div className="pj-sig-lead">
                  <strong className="num">{fmtRateSafe(currentRun.passRate)}</strong>
                  <span className="pj-sig-unit num">
                    {latestStreamOverdue
                      ? t('pj.ov.overdueValueMeta', {
                          id: currentRun.launchId,
                          passed: fmtCount(currentRun.counts.passed),
                          total: fmtCount(currentRun.counts.total),
                        })
                      : t('pj.ov.passedOfTotal', {
                          passed: fmtCount(currentRun.counts.passed),
                          total: fmtCount(currentRun.counts.total),
                        })}
                  </span>
                </div>
                <p className="pj-sig-detail">
                  {currentDeltaInfo.allowOfficial && currentBaseline ? (
                    <>
                      <span
                        className={
                          (currentDeltaInfo.deltaPp ?? 0) < -0.05
                            ? 'pj-neg'
                            : (currentDeltaInfo.deltaPp ?? 0) > 0.05
                              ? 'pj-pos'
                              : ''
                        }
                      >
                        {fmtDeltaSafe(currentDeltaInfo.deltaPp)}
                      </span>{' '}
                      {t('pj.ov.likeForLikeVs', { id: currentBaseline.launchId })}
                    </>
                  ) : currentDeltaInfo.lowConf && currentBaseline ? (
                    <span className="pj-warn">
                      {t('pj.ov.officialDeltaWithheld', {
                        pct: `${(currentDeltaInfo.volPct ?? 0) >= 0 ? '+' : ''}${(currentDeltaInfo.volPct ?? 0).toFixed(1)}%`,
                        id: currentBaseline.launchId,
                      })}
                    </span>
                  ) : (
                    <span className="pj-warn">{t('pj.ov.noComparableBaseline')}</span>
                  )}
                </p>
                <p className="pj-sig-detail num">
                  {t('pj.ov.failedSkippedSummary', {
                    failed: fmtCount(currentRun.counts.failed),
                    skipped: fmtCount(currentRun.counts.skipped),
                  })}
                </p>
              </>
            ) : (
              <div className="pj-sig-lead">
                <strong className="pj-muted">{t('coverage.no-result.label')}</strong>
              </div>
            )}
          </div>
          {currentRun && (
            <button type="button" className="pj-sig-action" onClick={() => onJumpFailures(true)}>
              <span>{t('pj.ov.exploreCurrentFailures', { n: currentRun.counts.failed })}</span>
            </button>
          )}
        </article>

        {/* Execution Reliability Cell */}
        <article className="pj-signal-cell">
          <div>
            <div className="pj-sig-head">
              <span className="pj-eyebrow muted">{t('pj.ov.execReliability')}</span>
              <span className="pj-sig-anchor">{t('pj.ov.independentSignal')}</span>
            </div>
            <div className="pj-sig-lead">
              <strong className={`num${interruptedInWin.length > 0 ? ' pj-neg' : ''}`}>
                {interruptedInWin.length > 0
                  ? t('pj.ov.interruptedCount', { n: interruptedInWin.length })
                  : t('pj.ov.noInterrupts')}
              </strong>
              {interruptedInWin.length > 0 ? (
                <span className="pj-sig-unit num">
                  #{interruptedInWin[interruptedInWin.length - 1].launchId} ({fmtCount(interruptedInWin[interruptedInWin.length - 1].counts.total)} {t('pj.ov.ranUnit')})
                </span>
              ) : (
                <span className="pj-sig-unit">{t('pj.ov.allCompleted')}</span>
              )}
            </div>
            <p className="pj-sig-detail num">
              {analysis && analysis.launch.launchId === currentRun?.launchId
                ? t('pj.ov.retryRecoveredLine', {
                    n: analysis.retrySummary.retryRecovered,
                    id: currentRun.launchId,
                  })
                : currentRun?.hasRetries
                  ? t('pj.ov.retriesPresentIn', { id: currentRun.launchId })
                  : t('pj.ov.zeroRetries')}
              {' · '}
              {t('pj.ov.wallClockShort', { dur: fmtDurationMs(currentRun?.wallClockDurationMs) })}
              {medianWallMs && currentRun?.wallClockDurationMs && currentRun.wallClockDurationMs - medianWallMs > 30_000
                ? ` (+${fmtDurationMs(currentRun.wallClockDurationMs - medianWallMs)})`
                : ''}
            </p>
          </div>
          {interruptedInWin.length > 0 ? (
            <button
              type="button"
              className="pj-sig-action"
              onClick={() => onOpenDiagnostic(interruptedInWin[interruptedInWin.length - 1])}
            >
              <span>{t('pj.ov.inspectInterrupted', { id: interruptedInWin[interruptedInWin.length - 1].launchId })}</span>
            </button>
          ) : (
            <button type="button" className="pj-sig-action" onClick={onJumpStability}>
              <span>{t('pj.ov.openStability')}</span>
            </button>
          )}
        </article>

        {/* Reporting Confidence Cell (DI-03: Separate from Metadata Coverage & Comparison Confidence) */}
        <article className="pj-signal-cell">
          <div>
            <div className="pj-sig-head">
              <span className="pj-eyebrow muted">{t('pj.ov.reportingConf')}</span>
              <span className="pj-sig-anchor">
                {scope.cadenceConfigured ? t('pj.ov.governedTag') : t('pj.ov.observedTag')}
              </span>
            </div>
            <div className="pj-sig-lead">
              <strong className="text-lead" style={{ fontSize: 18 }}>
                {scope.cadenceConfigured
                  ? governedParity
                    ? t(`coverage.${governedParity.reportingCoverage}.label`)
                    : t('pj.ov.governedComplete')
                  : t('pj.ov.observedUnscheduled')}
              </strong>
            </div>
            <p className="pj-sig-detail">
              {scope.cadenceConfigured && expectedGovernedWindows !== null
                ? t('pj.ov.windowsArrived', {
                    got: slicedQualifiedAsc.length,
                    exp: expectedGovernedWindows,
                    gaps: slicedGaps.length,
                  })
                : currentRun
                  ? t('pj.ov.latestCompleteCount', { id: currentRun.launchId, total: fmtCount(currentRun.counts.total) })
                  : t('pj.ov.noCompletedRun')}
            </p>
            <p className="pj-sig-detail">
              {t('pj.ov.metadataCovPrefix')}{' '}
              <span className="mono">{metaCoverageSummary ?? '…'}</span>
            </p>
          </div>
          {slicedGaps.length > 0 ? (
            <button type="button" className="pj-sig-action" onClick={() => onOpenGap(slicedGaps[0])}>
              <span>{t('pj.ov.inspectGap', { date: fmtShortDate(slicedGaps[0].date, dateFmt) })}</span>
            </button>
          ) : currentBaseline && currentRun ? (
            <button
              type="button"
              className="pj-sig-action"
              onClick={() => onComparePair(currentBaseline.launchId, currentRun.launchId)}
            >
              <span>{t('pj.ov.reviewCompareConf')}</span>
            </button>
          ) : null}
        </article>
      </section>

      {/* 2. DUAL-TRACK EXECUTION & QUALITY TIMELINE (ST-01 + FR-08) */}
      <section className="pj-panel pj-timeline-panel" aria-label={t('pj.tl.aria')}>
        <div className="pj-panel-head">
          <div>
            <h2>{t('pj.tl.title')}</h2>
            <p className="pj-sub" data-testid="timeline-subtitle">
              {scope.cadenceConfigured
                ? t('pj.tl.sub', { n: fmtCount(slicedQualifiedAsc.length) })
                : t('pj.tl.subObserved', { n: fmtCount(slicedQualifiedAsc.length) })}
              {isDenseTimeline ? ` · ${t('pj.tl.denseHint')}` : ''}
            </p>
          </div>
          <div className="pj-timeline-controls">
            <div className="pj-legend-row" aria-hidden="true">
              <span className="pj-legend-item">
                <i className="pj-leg-line" />
                {t('pj.tl.passRate')}
              </span>
              <span className="pj-legend-item">
                <i className="pj-leg-bar" />
                {t('pj.tl.failedCases')}
              </span>
              <span className="pj-legend-item">
                <i className={`pj-pin ${isLastQualifiedPin ? 'l' : 'c'}`}>{isLastQualifiedPin ? 'L' : 'C'}</i>
                {isLastQualifiedPin ? t('pj.tl.lastQualified') : t('pj.tl.current')}
              </span>
              {isHistoricalAnchor && (
                <span className="pj-legend-item">
                  <i className="pj-pin a">A</i>
                  {t('pj.tl.anchor')}
                </span>
              )}
              {analysis?.baseline && (
                <span className="pj-legend-item">
                  <i className="pj-pin b">B</i>
                  {t('pj.tl.baseline')}
                </span>
              )}
            </div>
            {brushRange && (
              <button type="button" className="btn btn--sm" onClick={() => onBrushChange(null)}>
                {t('pj.tl.resetBrush')}
              </button>
            )}
            {analysis?.baseline && anchorRun && (
              <button
                type="button"
                className="btn btn--sm"
                onClick={() => onComparePair(analysis.baseline!.launchId, anchorRun.launchId)}
              >
                {t('pj.tl.comparePair', { base: analysis.baseline.launchId, cand: anchorRun.launchId })}
              </button>
            )}
          </div>
        </div>

        <div className="pj-timeline-body">
          {(overview.scanIncomplete || scope.heterogeneous) && (
            <div className="pj-notice info" role="status" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 3 }}>
              {overview.scanIncomplete && (
                <span data-testid="bounded-retrieval-notice">
                  {overview.totalAvailableLaunches
                    ? t('pj.ov.boundedRetrievalOf', {
                        fetched: fmtCount(overview.launches.length),
                        total: fmtCount(overview.totalAvailableLaunches),
                        project: overview.project,
                      })
                    : t('pj.ov.boundedRetrieval', {
                        fetched: fmtCount(overview.launches.length),
                        project: overview.project,
                      })}
                </span>
              )}
              {scope.heterogeneous && (
                <span data-testid="heterogeneous-scope-notice">{t('pj.ov.heterogeneousScopeNotice')}</span>
              )}
            </div>
          )}

          {effectiveWindowQualified.length === 1 && (
            <div className="pj-notice">
              <span>{t('pj.tl.singleRunNotice', { id: effectiveWindowQualified[0].launchId })}</span>
            </div>
          )}

          {nSlots === 0 ? (
            <div className="pj-tl-empty-window" data-testid="timeline-empty-window">
              <div>
                <strong>{t('pj.tl.emptyWindowTitle', { win: windowOpt ? t(`pj.win.${windowOpt}`) : '' })}</strong>
                <p className="pj-sig-detail">
                  {t('pj.tl.emptyWindowDesc', { older: fmtCount(qualifiedCohortAsc.length) })}
                </p>
              </div>
              {onWindowChange && (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {windowOpt !== '30d' && (
                    <button type="button" className="btn btn--sm" onClick={() => onWindowChange('30d')}>
                      {t('pj.win.30d')}
                    </button>
                  )}
                  <button type="button" className="btn btn--sm btn--primary" onClick={() => onWindowChange('all')}>
                    {t('pj.win.all')}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div
              className="pj-timeline-svg-wrap"
              ref={svgWrapRef}
              onMouseMove={(e) => {
                if (dragStartIdx !== null) {
                  if (dragOriginXRef.current !== null && Math.abs(e.clientX - dragOriginXRef.current) >= 8) {
                    suppressClickRef.current = true;
                  }
                  setDragEndIdx(slotIndexFromClientX(e.clientX));
                }
              }}
              onMouseUp={(e) => {
                dragOriginXRef.current = null;
                finishBrush(e.clientX);
              }}
              onMouseLeave={() => {
                setHoverTip(null);
                setHoveredSlotIdx(null);
                if (dragStartIdx !== null) {
                  dragOriginXRef.current = null;
                  setDragStartIdx(null);
                  setDragEndIdx(null);
                }
              }}
            >
              <svg
                className="pj-timeline-svg"
                viewBox={`0 0 ${W} ${H}`}
                role="img"
                aria-label={t('pj.tl.svgAria')}
                data-slot-count={nSlots}
                data-dense={isDenseTimeline ? 'true' : 'false'}
              >
                <defs>
                  <pattern id="pj-pat-rose" width="6" height="6" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
                    <rect width="6" height="6" fill="var(--critical-bg)" />
                    <line x1="0" y1="0" x2="0" y2="6" stroke="var(--critical-line)" strokeWidth="2.2" />
                  </pattern>
                  <pattern id="pj-pat-gray" width="6" height="6" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
                    <rect width="6" height="6" fill="var(--hatch-b)" />
                    <line x1="0" y1="0" x2="0" y2="6" stroke="var(--hatch-a)" strokeWidth="2.2" />
                  </pattern>
                </defs>

                {/* Horizontal drag-brush & dense-mode hover/click surface (UX-04 + ST-01) */}
                <rect
                  x={padL}
                  y={padT - 6}
                  width={plotW}
                  height={upperB - padT + 22}
                  fill="transparent"
                  style={{ cursor: isDenseTimeline ? 'pointer' : 'crosshair' }}
                  onMouseMove={(e) => {
                    if (!isDenseTimeline) return;
                    const idx = slotIndexFromClientX(e.clientX);
                    setHoveredSlotIdx(idx);
                    const sl = timelineSlots[idx];
                    if (sl && sl.kind === 'run') {
                      const r = sl.run;
                      const sx = xAt(idx);
                      const sy = yRate((r.passRate ?? 0) * 100);
                      const isCur = currentRun?.launchId === r.launchId;
                      const rawXPct = (sx / W) * 100;
                      const rows: Array<{ label: string; value: string; dot?: 'rate' | 'fail' | 'neutral' }> = [
                        ...(scope.heterogeneous ? [{ label: t('pj.tl.launchName'), value: r.name, dot: 'neutral' as const }] : []),
                        { label: t('pj.tl.passRate'), value: fmtRateSafe(r.passRate), dot: 'rate' },
                        { label: t('pj.tl.casesPfs'), value: `${r.counts.passed} / ${r.counts.failed} / ${r.counts.skipped}`, dot: r.counts.failed > 0 ? 'fail' : 'neutral' },
                        { label: t('pj.tl.wallClock'), value: fmtDurationMs(r.wallClockDurationMs), dot: 'neutral' },
                      ];
                      setHoverTip({
                        xPct: Math.min(96, Math.max(4, rawXPct)),
                        yPx: Math.max(8, Math.min(upperB - 28, sy - 10)),
                        flipLeft: rawXPct > 56,
                        html: {
                          title: `#${r.launchId}${isCur ? ` (${isLastQualifiedPin ? t('pj.tl.lastQualified') : t('pj.tl.current')})` : ''} · ${fmtShortDateTime(r.endTime ?? r.startTime, dateFmt)}`,
                          rows,
                          hint: t('pj.tl.hoverHint'),
                        },
                      });
                    }
                  }}
                  onMouseDown={(e) => {
                    const idx = slotIndexFromClientX(e.clientX);
                    dragOriginXRef.current = e.clientX;
                    suppressClickRef.current = false;
                    setDragStartIdx(idx);
                    setDragEndIdx(idx);
                  }}
                  onClick={(e) => {
                    if (!isDenseTimeline) return;
                    if (suppressClickRef.current) {
                      suppressClickRef.current = false;
                      return;
                    }
                    const idx = slotIndexFromClientX(e.clientX);
                    const sl = timelineSlots[idx];
                    if (!sl || sl.kind !== 'run') return;
                    const r = sl.run;
                    if (e.shiftKey && anchorRun && r.launchId !== anchorRun.launchId) {
                      onComparePair(Math.min(r.launchId, anchorRun.launchId), Math.max(r.launchId, anchorRun.launchId));
                      return;
                    }
                    onSelectAnchor(currentRun && r.launchId === currentRun.launchId ? null : r.launchId);
                  }}
                />

                {brushBox && (
                  <rect
                    x={brushBox.x}
                    y={padT - 4}
                    width={brushBox.w}
                    height={upperB - padT + 4}
                    fill="rgb(49 84 119 / 0.12)"
                    stroke="var(--slate)"
                    strokeWidth="1.2"
                    strokeDasharray="3 2"
                    rx="3"
                    pointerEvents="none"
                  />
                )}

                {/* Gridlines (neutral — FR-08: NO arbitrary red 90% line!) */}
                {ticks.map((v) => {
                  const y = yRate(v);
                  return (
                    <g key={v} pointerEvents="none">
                      <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="var(--line)" strokeWidth="1" />
                      <text x={padL - 8} y={y + 3.5} textAnchor="end" fontSize="10.5" fill="var(--ink-3)" className="num">
                        {v}%
                      </text>
                    </g>
                  );
                })}

                {/* Configured governance criticalPassRate threshold line ONLY when explicitly configured (FR-08) */}
                {configuredCritPct !== null && configuredCritPct >= minRate && configuredCritPct <= 100 && (
                  <g pointerEvents="none">
                    <line
                      x1={padL}
                      y1={yRate(configuredCritPct)}
                      x2={W - padR}
                      y2={yRate(configuredCritPct)}
                      stroke="var(--critical)"
                      strokeWidth="1"
                      strokeDasharray="4 3"
                      opacity="0.65"
                    />
                    <text
                      x={padL + 6}
                      y={yRate(configuredCritPct) + 11}
                      textAnchor="start"
                      fontSize="9.5"
                      fill="var(--critical)"
                      className="num"
                    >
                      {t('pj.tl.configuredThreshold', { pct: configuredCritPct })}
                    </text>
                  </g>
                )}

                <text x={W - padR + 14} y={upperB - 38} fontSize="9.5" fill="var(--critical)" opacity="0.85" pointerEvents="none">
                  {maxFail} {t('pj.tl.failShort')}
                </text>
                <text x={W - padR + 14} y={upperB} fontSize="9.5" fill="var(--ink-3)" pointerEvents="none">
                  0 {t('pj.tl.failShort')}
                </text>

                {/* Governed gap bands (CP-05: muted cleanly when outside brushed range) */}
                {timelineSlots.map((sl, i) => {
                  if (sl.kind !== 'gap') return null;
                  const gapMuted =
                    Boolean(activeSlotRange) &&
                    (i < activeSlotRange!.firstActive || i > activeSlotRange!.lastActive);
                  return (
                    <g key={sl.gap.gapId} pointerEvents="none" opacity={gapMuted ? 0.28 : 1}>
                      <rect
                        x={xAt(i) - gapBandW / 2}
                        y={padT}
                        width={gapBandW}
                        height={upperB - padT}
                        fill="var(--attention-bg)"
                        opacity="0.65"
                        rx="3"
                      />
                      {showGapBandText && (
                        <text x={xAt(i)} y={padT + 13} textAnchor="middle" fontSize="9.5" fontWeight="600" fill="var(--attention)">
                          {t('pj.tl.gapBand')}
                        </text>
                      )}
                    </g>
                  );
                })}

                {/* CP-05: Active brush selection boundary divider */}
                {activeSlotRange && activeSlotRange.firstActive > 0 && (
                  <g pointerEvents="none" data-testid="timeline-active-boundary">
                    <line
                      x1={(xAt(activeSlotRange.firstActive - 1) + xAt(activeSlotRange.firstActive)) / 2}
                      y1={padT - 6}
                      x2={(xAt(activeSlotRange.firstActive - 1) + xAt(activeSlotRange.firstActive)) / 2}
                      y2={upperB}
                      stroke="var(--slate)"
                      strokeWidth="1.2"
                      strokeDasharray="3 2"
                      opacity="0.75"
                    />
                  </g>
                )}

                {areaPaths.map((seg, idx) => (
                  <path
                    key={`a${idx}`}
                    d={seg.d}
                    fill="var(--slate)"
                    opacity={seg.muted ? 0.025 : 0.075}
                    pointerEvents="none"
                  />
                ))}
                {segPaths.map((seg, idx) => (
                  <path
                    key={`s${idx}`}
                    d={seg.d}
                    fill="none"
                    stroke="var(--slate)"
                    strokeWidth={isDenseTimeline ? 1.5 : 2}
                    strokeDasharray={seg.muted ? '3 3' : undefined}
                    opacity={seg.muted ? 0.28 : 1}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    pointerEvents="none"
                  />
                ))}

                {/* Unified vertical hover crosshair (both standard & dense modes — PL-07) */}
                {hoveredSlotIdx !== null && timelineSlots[hoveredSlotIdx]?.kind === 'run' && (
                  <g pointerEvents="none">
                    <line
                      x1={xAt(hoveredSlotIdx)}
                      y1={padT - 2}
                      x2={xAt(hoveredSlotIdx)}
                      y2={upperB}
                      stroke="var(--slate)"
                      strokeWidth="1"
                      strokeDasharray="2 2"
                      opacity="0.55"
                    />
                    {isDenseTimeline && (
                      <circle
                        cx={xAt(hoveredSlotIdx)}
                        cy={yRate(((timelineSlots[hoveredSlotIdx] as Extract<(typeof timelineSlots)[number], { kind: 'run' }>).run.passRate ?? 0) * 100)}
                        r={4.5}
                        fill="var(--surface)"
                        stroke="var(--ink)"
                        strokeWidth={2}
                      />
                    )}
                  </g>
                )}

                {/* Qualified / Observed run nodes (adaptive standard vs dense mode, ST-01) */}
                {timelineSlots.map((sl, i) => {
                  const x = xAt(i);
                  const showLabel = visibleLabelIndices.has(i);
                  if (sl.kind === 'gap') {
                    return showLabel ? (
                      <text key={`gl-${sl.gap.gapId}`} x={x} y={upperB + 15} textAnchor="middle" fontSize="10.5" fontWeight="600" fill="var(--attention)" pointerEvents="none">
                        {fmtShortDate(sl.date, dateFmt)}
                      </text>
                    ) : null;
                  }
                  const r = sl.run;
                  const y = yRate((r.passRate ?? 0) * 100);
                  const fh = barH(r.counts.failed);
                  const isCur = currentRun?.launchId === r.launchId;
                  const isAnc = isHistoricalAnchor && anchorRun?.launchId === r.launchId;
                  const isBase = analysis?.baseline?.launchId === r.launchId;
                  const inWin = activeIds.has(r.launchId);
                  const dimOpacity = inWin || isCur || isAnc ? 1 : 0.3;

                  if (isDenseTimeline) {
                    const showPin = isCur || isAnc || isBase;
                    return (
                      <g key={r.launchId} data-run-id={r.launchId} opacity={dimOpacity} pointerEvents="none">
                        {fh > 0 && (
                          <rect
                            x={x - barW / 2}
                            y={upperB - fh}
                            width={barW}
                            height={fh}
                            rx="0.8"
                            fill="var(--critical)"
                            opacity={isCur || isAnc ? 0.9 : 0.48}
                          />
                        )}
                        {showPin && (
                          <>
                            <circle
                              cx={x}
                              cy={y}
                              r={isCur || isAnc ? 5 : 4.2}
                              fill={isCur ? 'var(--ink)' : isAnc ? 'var(--attention)' : 'var(--surface)'}
                              stroke={isCur ? 'var(--ink)' : isAnc ? 'var(--attention)' : 'var(--slate)'}
                              strokeWidth={2}
                            />
                            {isCur && (
                              <g transform={`translate(${x - 8},${y - 23})`}>
                                <rect width="16" height="15" rx="3" fill={isLastQualifiedPin ? 'var(--stale)' : 'var(--ink)'} />
                                <text x="8" y="11" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="var(--on-ink)">
                                  {isLastQualifiedPin ? 'L' : 'C'}
                                </text>
                              </g>
                            )}
                            {!isCur && isAnc && (
                              <g transform={`translate(${x - 8},${y - 23})`}>
                                <rect width="16" height="15" rx="3" fill="var(--attention)" />
                                <text x="8" y="11" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="var(--on-ink)">
                                  A
                                </text>
                              </g>
                            )}
                            {!isCur && !isAnc && isBase && (
                              <g transform={`translate(${x - 8},${y - 23})`}>
                                <rect width="16" height="15" rx="3" fill="var(--wash-strong)" stroke="var(--slate)" />
                                <text x="8" y="11" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="var(--accent)">
                                  B
                                </text>
                              </g>
                            )}
                          </>
                        )}
                        {showLabel && (
                          <text
                            x={Math.max(padL + 18, Math.min(W - padR - 18, x))}
                            y={upperB + 15}
                            textAnchor="middle"
                            fontSize="10"
                            fontWeight={isCur || isAnc ? 680 : 480}
                            fill={isCur || isAnc ? 'var(--ink)' : 'var(--ink-2)'}
                            className="pj-tl-xlabel"
                          >
                            #{r.launchId}
                          </text>
                        )}
                      </g>
                    );
                  }

                  return (
                    <g
                      key={r.launchId}
                      className="pj-tl-hit"
                      data-run-id={r.launchId}
                      opacity={dimOpacity}
                      role="button"
                      tabIndex={0}
                      aria-label={t('pj.tl.nodeAria', {
                        id: r.launchId,
                        date: fmtShortDate(r.endTime ?? r.startTime, dateFmt),
                        rate: fmtRateSafe(r.passRate),
                        failed: r.counts.failed,
                      })}
                      onMouseEnter={() => {
                        setHoveredSlotIdx(i);
                        const rawXPct = (x / W) * 100;
                        const rows: Array<{ label: string; value: string; dot?: 'rate' | 'fail' | 'neutral' }> = [
                          ...(scope.heterogeneous ? [{ label: t('pj.tl.launchName'), value: r.name, dot: 'neutral' as const }] : []),
                          { label: t('pj.tl.passRate'), value: fmtRateSafe(r.passRate), dot: 'rate' },
                          { label: t('pj.tl.casesPfs'), value: `${r.counts.passed} / ${r.counts.failed} / ${r.counts.skipped}`, dot: r.counts.failed > 0 ? 'fail' : 'neutral' },
                          { label: t('pj.tl.wallClock'), value: fmtDurationMs(r.wallClockDurationMs), dot: 'neutral' },
                        ];
                        setHoverTip({
                          xPct: Math.min(96, Math.max(4, rawXPct)),
                          yPx: Math.max(8, Math.min(upperB - 28, y - 10)),
                          flipLeft: rawXPct > 56,
                          html: {
                            title: `#${r.launchId}${isCur ? ` (${isLastQualifiedPin ? t('pj.tl.lastQualified') : t('pj.tl.current')})` : ''} · ${fmtShortDateTime(r.endTime ?? r.startTime, dateFmt)}`,
                            rows,
                            hint: t('pj.tl.hoverHint'),
                          },
                        });
                      }}
                      onMouseLeave={() => {
                        setHoveredSlotIdx((prev) => (prev === i ? null : prev));
                      }}
                      onMouseDown={(e) => {
                        dragOriginXRef.current = e.clientX;
                        suppressClickRef.current = false;
                        setDragStartIdx(i);
                        setDragEndIdx(i);
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (suppressClickRef.current) {
                          suppressClickRef.current = false;
                          return;
                        }
                        if (e.shiftKey && anchorRun && r.launchId !== anchorRun.launchId) {
                          onComparePair(Math.min(r.launchId, anchorRun.launchId), Math.max(r.launchId, anchorRun.launchId));
                          return;
                        }
                        onSelectAnchor(currentRun && r.launchId === currentRun.launchId ? null : r.launchId);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onSelectAnchor(currentRun && r.launchId === currentRun.launchId ? null : r.launchId);
                        }
                      }}
                    >
                      <rect x={x - 16} y={padT} width={32} height={upperB - padT + 18} fill="transparent" />
                      {fh > 0 && (
                        <rect
                          x={x - barW / 2}
                          y={upperB - fh}
                          width={barW}
                          height={fh}
                          rx="1.5"
                          fill="var(--critical)"
                          opacity={isCur || isAnc ? 0.85 : 0.45}
                        />
                      )}
                      {(() => {
                        const belowCrit =
                          configuredCritPct !== null &&
                          r.passRate !== null &&
                          r.passRate * 100 < configuredCritPct;
                        return (
                          <circle
                            cx={x}
                            cy={y}
                            r={isCur || isAnc ? 5.5 : isBase ? 5 : 4}
                            fill={
                              isCur
                                ? belowCrit
                                  ? 'var(--critical)'
                                  : 'var(--ink)'
                                : isAnc
                                  ? 'var(--attention)'
                                  : 'var(--surface)'
                            }
                            stroke={
                              belowCrit
                                ? 'var(--critical)'
                                : isCur
                                  ? 'var(--ink)'
                                  : isAnc
                                    ? 'var(--attention)'
                                    : 'var(--slate)'
                            }
                            strokeWidth={isCur || isAnc || belowCrit ? 2.4 : 2}
                          />
                        );
                      })()}
                      {isCur && (
                        <g transform={`translate(${x - 8},${y - 24})`}>
                          <rect width="16" height="15" rx="3" fill={isLastQualifiedPin ? 'var(--stale)' : 'var(--ink)'} />
                          <text x="8" y="11" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="var(--on-ink)">
                            {isLastQualifiedPin ? 'L' : 'C'}
                          </text>
                        </g>
                      )}
                      {!isCur && isAnc && (
                        <g transform={`translate(${x - 8},${y - 24})`}>
                          <rect width="16" height="15" rx="3" fill="var(--attention)" />
                          <text x="8" y="11" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="var(--on-ink)">
                            A
                          </text>
                        </g>
                      )}
                      {!isCur && !isAnc && isBase && (
                        <g transform={`translate(${x - 8},${y - 24})`}>
                          <rect width="16" height="15" rx="3" fill="var(--wash-strong)" stroke="var(--slate)" />
                          <text x="8" y="11" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="var(--accent)">
                            B
                          </text>
                        </g>
                      )}
                      {showLabel && (
                        <text
                          x={x}
                          y={upperB + 15}
                          textAnchor="middle"
                          fontSize="10.5"
                          fontWeight={isCur || isAnc ? 680 : 480}
                          fill={isCur || isAnc ? 'var(--ink)' : 'var(--ink-2)'}
                          className="pj-tl-xlabel"
                        >
                          #{r.launchId}
                        </text>
                      )}
                    </g>
                  );
                })}

                {/* Diagnostic Firewall Track rail (chronological dots aligned to timeline; chips render below in a wrapping HTML tray to guarantee zero overlap/clipping) */}
                <line x1={padL} y1={158} x2={W - padR} y2={158} stroke="var(--line-2)" strokeWidth="1" strokeDasharray="4 3" />
                <text x={padL} y={171} fontSize="9.5" fontWeight="600" letterSpacing="0.03em" fill="var(--ink-3)">
                  {t('pj.tl.diagFirewall')}
                </text>

                {diagTrack.items.map((item) => {
                  if (item.kind !== 'gap-group') return null;
                  const isActiveGroup =
                    activeDiagKey === item.key ||
                    expandedGapGroupKey === item.key ||
                    (activeDiagKey !== null && item.dotKeys.includes(activeDiagKey));
                  if (!isActiveGroup) return null;
                  return (
                    <line
                      key={`${item.key}:span`}
                      x1={item.minX}
                      y1={158}
                      x2={item.maxX}
                      y2={158}
                      stroke="var(--attention)"
                      strokeWidth="3"
                      strokeLinecap="round"
                      opacity="0.55"
                      pointerEvents="none"
                    />
                  );
                })}

                {diagTrack.anchorDots.map((dot) => {
                  const stroke =
                    dot.kind === 'interrupted'
                      ? 'var(--critical)'
                      : dot.kind === 'gap'
                        ? 'var(--attention)'
                        : 'var(--ink-3)';
                  const isActive =
                    activeDiagKey === dot.key ||
                    activeDiagKey === dot.groupKey ||
                    expandedGapGroupKey === dot.groupKey;
                  return (
                    <g key={`${dot.key}:dot`} pointerEvents="none">
                      <line
                        x1={dot.trueX}
                        y1={isActive ? 152 : 155}
                        x2={dot.trueX}
                        y2={isActive ? 166 : 161}
                        stroke={stroke}
                        strokeWidth={isActive ? '1.8' : '1.1'}
                        opacity={isActive ? 1 : 0.65}
                      />
                      <circle
                        cx={dot.trueX}
                        cy={158}
                        r={isActive ? 4.2 : 2.8}
                        fill={stroke}
                        stroke={isActive ? 'var(--surface)' : 'none'}
                        strokeWidth={isActive ? 1.5 : 0}
                      />
                    </g>
                  );
                })}
              </svg>

              {/* Non-overlapping Diagnostic Firewall interactive chip tray (Defect 3: F1/J1) */}
              <div
                className="pj-diag-tray"
                data-testid="diag-track-tray"
                role="region"
                aria-label={t('pj.tl.diagTrayAria')}
              >
                {diagTrack.items.length > 0 ? (
                  <>
                    <div className="pj-diag-chips">
                      {diagTrack.items.map((item) => {
                        if (item.kind === 'gap-group') {
                          const fromLbl = fmtShortDate(item.startDate, dateFmt);
                          const toLbl = fmtShortDate(item.endDate, dateFmt);
                          const isExpanded = expandedGapGroupKey === item.key;
                          const isActive = activeDiagKey === item.key || isExpanded;
                          return (
                            <button
                              key={item.key}
                              type="button"
                              className={`pj-diag-chip gap gap-group${isActive ? ' is-active' : ''}`}
                              data-testid="diag-gap-group-chip"
                              aria-expanded={isExpanded}
                              aria-label={t('pj.tl.gapGroupExpandAria', {
                                count: item.gaps.length,
                                from: fromLbl,
                                to: toLbl,
                              })}
                              onMouseEnter={() => setHoveredDiagKey(item.key)}
                              onMouseLeave={() => setHoveredDiagKey((prev) => (prev === item.key ? null : prev))}
                              onFocus={() => setHoveredDiagKey(item.key)}
                              onBlur={() => setHoveredDiagKey((prev) => (prev === item.key ? null : prev))}
                              onClick={() =>
                                setExpandedGapGroupKey((prev) => (prev === item.key ? null : item.key))
                              }
                            >
                              <i className="pj-diag-dot gap" aria-hidden="true" />
                              <span>
                                {t('pj.tl.gapGroupLabel', {
                                  from: fromLbl,
                                  to: toLbl,
                                  count: item.gaps.length,
                                })}
                              </span>
                              <Icon
                                name="chevron"
                                size={11}
                                className={isExpanded ? 'pj-diag-chev is-open' : 'pj-diag-chev'}
                              />
                            </button>
                          );
                        }

                        if (item.kind === 'gap') {
                          const lbl = `${t('pj.tl.gapShort')} · ${fmtShortDate(item.gap.date, dateFmt)}`;
                          const isActive = activeDiagKey === item.key;
                          return (
                            <button
                              key={item.key}
                              type="button"
                              className={`pj-diag-chip gap${isActive ? ' is-active' : ''}`}
                              data-diag-key={item.key}
                              onMouseEnter={() => setHoveredDiagKey(item.key)}
                              onMouseLeave={() => setHoveredDiagKey((prev) => (prev === item.key ? null : prev))}
                              onFocus={() => setHoveredDiagKey(item.key)}
                              onBlur={() => setHoveredDiagKey((prev) => (prev === item.key ? null : prev))}
                              onClick={() => onOpenGap(item.gap)}
                            >
                              <i className="pj-diag-dot gap" aria-hidden="true" />
                              <span>{lbl}</span>
                            </button>
                          );
                        }

                        const d = item.launch;
                        const lbl =
                          item.diagKind === 'interrupted'
                            ? `${t('pj.diag.interrupted')} #${d.launchId} (${fmtCount(d.counts.total)})`
                            : item.diagKind === 'debug'
                              ? `${t('pj.diag.debug')} #${d.launchId}`
                              : `${t('pj.diag.adhoc')} #${d.launchId}`;
                        const isActive = activeDiagKey === item.key;
                        return (
                          <button
                            key={item.key}
                            type="button"
                            className={`pj-diag-chip ${item.diagKind}${isActive ? ' is-active' : ''}`}
                            data-diag-key={item.key}
                            onMouseEnter={() => setHoveredDiagKey(item.key)}
                            onMouseLeave={() => setHoveredDiagKey((prev) => (prev === item.key ? null : prev))}
                            onFocus={() => setHoveredDiagKey(item.key)}
                            onBlur={() => setHoveredDiagKey((prev) => (prev === item.key ? null : prev))}
                            onClick={() => onOpenDiagnostic(d)}
                          >
                            <i className={`pj-diag-dot ${item.diagKind}`} aria-hidden="true" />
                            <span>{lbl}</span>
                          </button>
                        );
                      })}
                    </div>

                    {expandedGapGroup && (
                      <div
                        className="pj-diag-group-panel"
                        data-testid="diag-gap-group-panel"
                        role="group"
                        aria-label={t('pj.tl.gapGroupListAria', {
                          from: fmtShortDate(expandedGapGroup.startDate, dateFmt),
                          to: fmtShortDate(expandedGapGroup.endDate, dateFmt),
                        })}
                      >
                        <div className="pj-diag-group-dates">
                          {expandedGapGroup.gaps.map((g) => (
                            <button
                              key={g.gapId}
                              type="button"
                              className={`pj-diag-date-btn${activeDiagKey === g.gapId ? ' is-active' : ''}`}
                              data-gap-date={g.date}
                              onMouseEnter={() => setHoveredDiagKey(g.gapId)}
                              onMouseLeave={() => setHoveredDiagKey((prev) => (prev === g.gapId ? null : prev))}
                              onFocus={() => setHoveredDiagKey(g.gapId)}
                              onBlur={() => setHoveredDiagKey((prev) => (prev === g.gapId ? null : prev))}
                              onClick={() => onOpenGap(g)}
                            >
                              {t('pj.tl.gapShort')} · {fmtShortDate(g.date, dateFmt)}
                            </button>
                          ))}
                        </div>
                        <button
                          type="button"
                          className="text-button pj-diag-group-close"
                          onClick={() => setExpandedGapGroupKey(null)}
                        >
                          {t('cx.closeBtn')}
                        </button>
                      </div>
                    )}
                  </>
                ) : (
                  <p className="pj-diag-empty">{t('pj.tl.noDiagnostics')}</p>
                )}
              </div>

              {hoverTip && (
                <div
                  className={`pj-tl-tooltip${hoverTip.flipLeft ? ' flip-left' : ''}`}
                  data-testid="timeline-tooltip"
                  style={
                    hoverTip.flipLeft
                      ? { right: `calc(${(100 - hoverTip.xPct).toFixed(2)}% + 22px)`, top: hoverTip.yPx }
                      : { left: `calc(${hoverTip.xPct.toFixed(2)}% + 22px)`, top: hoverTip.yPx }
                  }
                >
                  <div className="tt-head">{hoverTip.html.title}</div>
                  {hoverTip.html.rows.map((row) => (
                    <div key={row.label} className="tt-row">
                      <span className="tt-lbl">
                        {row.dot && <i className={`tt-dot ${row.dot}`} aria-hidden="true" />}
                        {row.label}
                      </span>
                      <b className="num">{row.value}</b>
                    </div>
                  ))}
                  <div className="tt-hint">{hoverTip.html.hint}</div>
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* 3. HISTORICAL ANCHOR BANNER (DI-01: Compact contextual bar, NEVER overwrites Current Snapshot!) */}
      {isHistoricalAnchor && anchorRun && currentRun && (
        <div className="pj-anchor-banner" role="status" aria-label={t('pj.ov.anchorBannerAria')}>
          <div className="pj-anchor-banner-left">
            <span className="pj-pin a">A</span>
            <span>
              {t('pj.ov.anchorBannerText', {
                anchorId: anchorRun.launchId,
                date: fmtShortDate(anchorRun.endTime ?? anchorRun.startTime, dateFmt),
                rate: fmtRateSafe(anchorRun.passRate),
                failed: anchorRun.counts.failed,
                currentId: currentRun.launchId,
                currentRate: fmtRateSafe(currentRun.passRate),
              })}
            </span>
          </div>
          <div className="pj-anchor-banner-actions">
            <button
              type="button"
              className="btn btn--sm"
              onClick={() => onComparePair(anchorRun.launchId, currentRun.launchId)}
            >
              {t('pj.tl.comparePair', { base: anchorRun.launchId, cand: currentRun.launchId })}
            </button>
            <button type="button" className="btn btn--sm btn--primary" onClick={() => onSelectAnchor(null)}>
              {t('pj.ov.returnToCurrent', { id: currentRun.launchId })}
            </button>
          </div>
        </div>
      )}

      {/* Reconciliation / Pagination Warning if any */}
      {analysis && analysis.warnings.length > 0 && (
        <div className="pj-notice danger" role="alert">
          <span>{analysis.warnings.join(' · ')}</span>
        </div>
      )}

      {/* 4. LOWER COORDINATED SPLIT GRID: Component Summary/History + What Changed Feed */}
      <div className="pj-overview-grid">
        {/* LEFT PANEL: Component Intelligence (`Summary | History` switch — B1) */}
        <section className="pj-panel" aria-label={t('pj.comp.panelAria', { dim: activeDimLabel })}>
          <div className="pj-panel-head pj-panel-head--comp">
            <div className="pj-panel-head-copy">
              <h2>
                {compView === 'history'
                  ? t('pj.comp.historyTitle', { dim: activeDimLabel })
                  : t('pj.comp.summaryTitle', { dim: activeDimLabel })}
              </h2>
              <p className="pj-sub">
                {compView === 'history'
                  ? t('pj.comp.historySub', { dim: activeDimLabel })
                  : analysisLoading && !analysis
                    ? t('pj.l2.loadingAnalysis')
                    : anchorRun
                      ? analysis?.baseline
                        ? t('pj.comp.summarySub', {
                            anchor: anchorRun.launchId,
                            baseline: `#${analysis.baseline.launchId}`,
                          })
                        : t('pj.comp.summarySubNoBase', { anchor: anchorRun.launchId })
                      : ''}
              </p>
            </div>
            <div className="pj-panel-head-actions">
              {activeGroupValues.length > 0 && (
                <button type="button" className="btn btn--sm" onClick={() => onClearSharedDim(groupBy)}>
                  {t('pj.common.showAll')}
                </button>
              )}
              <div
                className="pj-seg"
                role="group"
                aria-label={t('pj.comp.switchAria')}
                data-testid="comp-view-toggle"
              >
                <button
                  type="button"
                  aria-pressed={compView === 'summary'}
                  onClick={() => onCompViewChange('summary')}
                >
                  {t('pj.comp.tabSummary')}
                </button>
                <button
                  type="button"
                  aria-pressed={compView === 'history'}
                  onClick={() => onCompViewChange('history')}
                >
                  {t('pj.comp.tabHistory')}
                </button>
              </div>
            </div>
          </div>

          {compView === 'history' ? (
            <>
              <div className="pj-hm-toolbar" data-testid="history-controls-toolbar">
                <div className="pj-hm-scale">
                  <span>{t('pj.hm.failureShare')}</span>
                  <span><i className="pj-hm-swatch" style={{ background: 'var(--hm-0)' }} />0%</span>
                  <span><i className="pj-hm-swatch" style={{ background: 'var(--hm-1)' }} />≤5%</span>
                  <span><i className="pj-hm-swatch" style={{ background: 'var(--hm-2)' }} />≤12%</span>
                  <span><i className="pj-hm-swatch" style={{ background: 'var(--hm-3)' }} />≤20%</span>
                  <span><i className="pj-hm-swatch" style={{ background: 'var(--hm-4)' }} />&gt;20%</span>
                  <span><i className="pj-mark incomplete" />{t('pj.hm.incomplete')}</span>
                </div>
                <div className="pj-hm-controls">
                  <label className="pj-hm-toggle">
                    <input
                      type="checkbox"
                      checked={viewPrefs.showHeatmapValues}
                      onChange={(e) => onToggleHeatmapValues(e.target.checked)}
                    />
                    <span>{t('pj.comp.showValues')}</span>
                  </label>
                  <select
                    className="pj-ctx-select"
                    aria-label={t('pj.comp.cohortDepthAria')}
                    value={historyDepth}
                    onChange={(e) => onHistoryDepthChange(Number(e.target.value))}
                  >
                    <option value={12}>{t('pj.comp.depthRuns', { n: 12 })}</option>
                    <option value={20}>{t('pj.comp.depthRuns', { n: 20 })}</option>
                    <option value={30}>{t('pj.comp.depthRuns', { n: 30 })}</option>
                  </select>
                </div>
              </div>
              {/* L3 Honest Progress & Cancel Bar (§4.3) */}
              {historyLoading && (
                <div className="pj-progress-bar-box" role="status" aria-live="polite">
                  <div className="pj-progress-head">
                    <span>
                      {historyProgress && !historyProgress.indeterminate
                        ? t('pj.l3.loadingRuns', { loaded: historyProgress.loaded, total: historyProgress.total })
                        : t('pj.l3.loadingHistoryIndet', { total: historyProgress?.total ?? slicedQualifiedAsc.length })}
                    </span>
                    <button type="button" className="btn btn--sm" onClick={onCancelHistory}>
                      {t('pj.common.cancel')}
                    </button>
                  </div>
                  <div className="pj-progress-track">
                    <div
                      className={`pj-progress-fill${!historyProgress || historyProgress.indeterminate ? ' indeterminate' : ''}`}
                      style={
                        historyProgress && !historyProgress.indeterminate
                          ? { width: `${Math.round((historyProgress.loaded / Math.max(1, historyProgress.total)) * 100)}%` }
                          : undefined
                      }
                    />
                  </div>
                </div>
              )}

              {historyError && !historyLoading && (
                <div className="pj-notice danger" style={{ margin: 12 }}>
                  <span>{historyError}</span>
                  <button type="button" className="btn btn--sm" onClick={onRetryHistory}>
                    {t('error.retry')}
                  </button>
                </div>
              )}

              {(historyCanceled || historyMatrix?.partialCohort) && !historyLoading && (
                <div className="pj-degraded-banner">
                  <i className="pj-mark incomplete" />
                  <span>
                    {t('pj.l3.partialCohortNote', {
                      loaded: historyMatrix?.loadedLaunchIds.length ?? 0,
                      requested: historyMatrix?.requestedLaunchIds.length ?? 0,
                    })}
                  </span>
                  <button type="button" className="text-button" onClick={onRetryHistory}>
                    {t('pj.l3.reloadFull')}
                  </button>
                </div>
              )}

              {historyLoading && !historyMatrix ? (
                <div className="pj-hm-skel-grid" aria-busy="true" data-testid="history-matrix-skeleton">
                  {Array.from({ length: 6 }, (_, rIdx) => (
                    <div key={rIdx} className="pj-hm-skel-row">
                      <span className="pj-skel pj-hm-skel-label" />
                      <span className="pj-hm-skel-cells">
                        {Array.from({ length: 8 }, (_, cIdx) => (
                          <span key={cIdx} className="pj-skel pj-hm-skel-cell" />
                        ))}
                      </span>
                    </div>
                  ))}
                </div>
              ) : historyMatrix && historyMatrix.rows.length > 0 ? (
                <div className="pj-table-scroll">
                  <table className="pj-hm-table">
                    <thead>
                      <tr>
                        <th>{activeDimLabel}</th>
                        {historyMatrix.columns.map((col) => {
                          const isCurCol = col.kind === 'run' && currentRun?.launchId === col.launchId;
                          const isAncCol = col.kind === 'run' && anchorRun?.launchId === col.launchId;
                          const cls = col.kind === 'incomplete' ? 'diag-col' : isAncCol ? 'anchor-col' : '';
                          return (
                            <th key={col.launchId} className={cls} title={`#${col.launchId} · ${col.name}`}>
                              <div className="mono" style={{ fontSize: 9.5 }}>
                                #{col.launchId}
                                {isCurCol ? '·C' : ''}
                              </div>
                              <div style={{ fontWeight: 450, fontSize: 9.5 }}>
                                {col.kind === 'incomplete' ? t('pj.hm.partShort') : fmtShortDate(col.date, dateFmt)}
                              </div>
                            </th>
                          );
                        })}
                      </tr>
                    </thead>
                    <tbody>
                      {historyMatrix.rows.map((row) => {
                        const rowSel = activeGroupValues.includes(row.key);
                        const rowCls = [rowSel ? 'selected' : '', row.isUnattributed ? 'is-unattributed-row' : '']
                          .filter(Boolean)
                          .join(' ');
                        return (
                          <tr key={row.key} className={rowCls || undefined}>
                            <td>
                              <button
                                type="button"
                                className="pj-hm-row-btn"
                                onClick={() => onToggleSharedAttr(groupBy, row.key)}
                              >
                                {row.isUnattributed && <i className="pj-mark unattributed" />}
                                <span>{row.isUnattributed ? t('pj.unattributed') : row.label}</span>
                              </button>
                            </td>
                            {row.cells.map((cell, cIdx) => {
                              const col = historyMatrix.columns[cIdx];
                              const diagTd = col?.kind === 'incomplete' ? 'diag-col' : '';
                              if (cell.kind === 'incomplete') {
                                const diagLaunch = overview.launches.find((l) => l.launchId === cell.launchId);
                                return (
                                  <td key={cell.launchId} className={diagTd}>
                                    <button
                                      type="button"
                                      className="pj-hm-cell incomplete"
                                      onClick={() => diagLaunch && onOpenDiagnostic(diagLaunch)}
                                      title={t('pj.hm.incompleteTip', { id: cell.launchId, ran: cell.total })}
                                      aria-label={t('pj.hm.incompleteAria', { dim: row.label, id: cell.launchId })}
                                    >
                                      {viewPrefs.showHeatmapValues ? t('pj.hm.partShort') : ''}
                                    </button>
                                  </td>
                                );
                              }
                              if (cell.kind === 'na') {
                                return (
                                  <td key={cell.launchId} className={diagTd}>
                                    <span className="pj-hm-cell na">—</span>
                                  </td>
                                );
                              }
                              const isCellSel = rowSel && anchorRun?.launchId === cell.launchId;
                              const tip = t('pj.hm.cellTip', {
                                dim: row.label,
                                id: cell.launchId,
                                rate: fmtRateSafe(cell.passRate),
                                passed: cell.passed,
                                total: cell.total,
                                failed: cell.failed,
                              });
                              return (
                                <td key={cell.launchId} className={diagTd}>
                                  <button
                                    type="button"
                                    className={`pj-hm-cell lv${cell.level}${isCellSel ? ' selected' : ''}`}
                                    aria-label={tip}
                                    title={tip}
                                    onClick={() => onSelectHeatmapCell(groupBy, row.key, cell.launchId)}
                                  >
                                    {viewPrefs.showHeatmapValues ? (
                                      <span className="num">{Math.round((cell.passRate ?? 0) * 100)}%</span>
                                    ) : cell.failed > 0 ? (
                                      <span className="num">{cell.failed}</span>
                                    ) : (
                                      <span className="pj-hm-dot" aria-hidden="true" />
                                    )}
                                  </button>
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div style={{ padding: 20, color: 'var(--ink-2)', fontSize: 12 }}>
                  {historyCanceled ? t('pj.l3.canceledEmpty') : t('pj.hm.empty')}
                </div>
              )}
              <div className="pj-panel-foot">
                <span>{t('pj.hm.footNote')}</span>
                <button type="button" className="text-button" onClick={() => onJumpFailures(false)}>
                  {t('pj.comp.openFailures')}
                </button>
              </div>
            </>
          ) : (
            /* SUMMARY VIEW (L2 Composite Component Table) */
            <>
              {analysisError && (
                <div className="pj-notice danger" style={{ margin: 12 }}>
                  <span>{analysisError}</span>
                  <button type="button" className="btn btn--sm" onClick={onRetryAnalysis}>
                    {t('error.retry')}
                  </button>
                </div>
              )}

              {analysis && anchorGroupCollection && (
                <>
                  {analysis.dimensions.filter((d) => d.key !== '__SUITE__').length === 0 && (
                    <div className="pj-degraded-banner">
                      <i className="pj-mark unattributed" />
                      <span>{t('pj.comp.noItemMetadataBanner')}</span>
                    </div>
                  )}
                  {anchorGroupCollection.distinctUnattributed > 0 && groupBy !== '__SUITE__' && (
                    <div className="pj-degraded-banner">
                      <i className="pj-mark unattributed" />
                      <span>
                        {t('pj.comp.missingAttrBanner', {
                          missing: fmtCount(anchorGroupCollection.distinctUnattributed),
                          total: fmtCount(anchorGroupCollection.totalDistinct),
                          dim: groupBy,
                        })}
                      </span>
                    </div>
                  )}
                  {anchorGroupCollection.overlappingItems > 0 && (
                    <div className="pj-degraded-banner">
                      <i className="pj-mark counted" />
                      <span>
                        {t('pj.comp.overlapBanner', {
                          overlapping: fmtCount(anchorGroupCollection.overlappingItems),
                          distinctAttributed: fmtCount(anchorGroupCollection.distinctAttributed),
                          bucketSum: fmtCount(anchorGroupCollection.bucketSum),
                          totalDistinct: fmtCount(anchorGroupCollection.totalDistinct),
                        })}
                      </span>
                    </div>
                  )}
                </>
              )}

              {analysisLoading && !analysis ? (
                <div className="pj-skel-rows" aria-busy="true" aria-label={t('loading')}>
                  {Array.from({ length: 6 }, (_, i) => (
                    <div key={i} className="pj-skel pj-skel-row" />
                  ))}
                </div>
              ) : (
                <div className="pj-table-scroll">
                  <table className="pj-data-table" data-testid="overview-component-table">
                    <thead>
                      <tr>
                        <th>
                          <button
                            type="button"
                            className={`pj-th-sort${matrixSort === 'name' ? ' active' : ''}`}
                            onClick={() => setMatrixSort('name')}
                          >
                            {activeDimLabel}
                          </button>
                        </th>
                        <th>{t('pj.comp.colMix')}</th>
                        <th className="num-col">
                          <button
                            type="button"
                            className={`pj-th-sort${matrixSort === 'rate' ? ' active' : ''}`}
                            onClick={() => setMatrixSort('rate')}
                          >
                            {t('pj.comp.colPassRate')}
                          </button>
                        </th>
                        <th className="num-col">
                          <button
                            type="button"
                            className={`pj-th-sort${matrixSort === 'delta' ? ' active' : ''}`}
                            onClick={() => setMatrixSort('delta')}
                          >
                            {t('pj.comp.colDelta')}
                          </button>
                        </th>
                        <th>
                          <button
                            type="button"
                            className={`pj-th-sort${matrixSort === 'changes' ? ' active' : ''}`}
                            onClick={() => setMatrixSort('changes')}
                          >
                            {t('pj.comp.colLifecycle')}
                          </button>
                        </th>
                        <th>{t('pj.comp.colDefects')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {displayedMatrixRows.map((g) => {
                        const isSel = activeGroupValues.includes(g.key);
                        const pPct = g.total > 0 ? (g.passed / g.total) * 100 : 0;
                        const fPct = g.total > 0 ? (g.failed / g.total) * 100 : 0;
                        const sPct = g.total > 0 ? (g.skipped / g.total) * 100 : 0;
                        const allowDelta = Boolean(analysis?.eligibility.allowOfficialDelta);

                        return (
                          <tr
                            key={g.key}
                            className={`clickable${isSel ? ' selected' : ''}`}
                            tabIndex={0}
                            onClick={() => onToggleSharedAttr(groupBy, g.key)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                onToggleSharedAttr(groupBy, g.key);
                              }
                            }}
                          >
                            <td>
                              <div className="pj-grp-name">
                                {g.isUnattributed && <i className="pj-mark unattributed" />}
                                <span>{g.isUnattributed ? t('pj.unattributed') : g.label}</span>
                              </div>
                              <div className="pj-grp-meta num">
                                {g.passed}/{g.total} {t('pj.status.passedShort')}
                                {g.failed > 0 ? ` · ${g.failed} ${t('pj.status.failedShort')}` : ''}
                                {g.skipped > 0 ? ` · ${g.skipped} ${t('pj.status.skippedShort')}` : ''}
                              </div>
                            </td>
                            <td>
                              <div className="pj-bar-outcome" title={`${g.passed} P / ${g.failed} F / ${g.skipped} S`}>
                                <span className="b-pass" style={{ width: `${pPct.toFixed(1)}%` }} />
                                <span className="b-fail" style={{ width: `${fPct.toFixed(1)}%` }} />
                                <span className="b-skip" style={{ width: `${sPct.toFixed(1)}%` }} />
                              </div>
                            </td>
                            <td className="num-col num" style={{ fontWeight: 630 }}>
                              {fmtRateSafe(g.passRate)}
                            </td>
                            <td
                              className={`num-col num ${
                                !allowDelta || g.deltaPp === null
                                  ? 'pj-muted'
                                  : g.deltaPp < -0.05
                                    ? 'pj-neg'
                                    : g.deltaPp > 0.05
                                      ? 'pj-pos'
                                      : 'pj-muted'
                              }`}
                            >
                              {allowDelta ? fmtDeltaSafe(g.deltaPp) : '—'}
                            </td>
                            <td>
                              <div className="pj-chg-inline">
                                {g.regressed > 0 && <span className="pj-chg-tok new">{g.regressed} P→F</span>}
                                {g.reintroduced > 0 && <span className="pj-chg-tok re">{g.reintroduced} {t('pj.lc.reintroShort')}</span>}
                                {g.candidateOnly > 0 && <span className="pj-chg-tok cand">{g.candidateOnly} {t('pj.lc.candShort')}</span>}
                                {g.persistent > 0 && <span className="pj-chg-tok per">{g.persistent} {t('pj.lc.persistShort')}</span>}
                                {g.recovered > 0 && <span className="pj-chg-tok rec">{g.recovered} {t('pj.lc.recovShort')}</span>}
                                {g.ambiguous > 0 && <span className="pj-chg-tok re">{g.ambiguous} {t('pj.lc.ambigShort')}</span>}
                                {g.unknownHistory > 0 && <span className="pj-chg-tok per">{g.unknownHistory} {t('pj.lc.unkShort')}</span>}
                                {g.retryRecovered > 0 && viewPrefs.signals.retryBadge && (
                                  <span className="pj-chg-tok flat">{g.retryRecovered} {t('pj.lc.retryPassShort')}</span>
                                )}
                                {g.regressed + g.reintroduced + g.candidateOnly + g.persistent + g.recovered + g.ambiguous + g.unknownHistory === 0 &&
                                  !(g.retryRecovered > 0 && viewPrefs.signals.retryBadge) && (
                                    <span className="pj-chg-tok flat">{t('pj.lc.stable')}</span>
                                  )}
                              </div>
                            </td>
                            <td>
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 3 }}>
                                {Object.entries(g.failedDefects).length > 0 ? (
                                  Object.entries(g.failedDefects).map(([code, n]) => (
                                    <span
                                      key={code}
                                      className={`pj-def-tag ${defectTypeRefByShort.get(code) ?? 'UNCLASSIFIED'}`}
                                    >
                                      {n} {code}
                                    </span>
                                  ))
                                ) : (
                                  <span className="pj-muted">—</span>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {compPagination && (
                <TablePagination
                  page={compPagination.page}
                  pageSize={compPageSize}
                  totalItems={compPagination.totalItems}
                  totalPages={compPagination.totalPages}
                  startIndex={compPagination.startIndex}
                  endIndex={compPagination.endIndex}
                  onPageChange={setCompPage}
                  onPageSizeChange={(sz) => {
                    setCompPageSize(sz);
                    setCompPage(1);
                  }}
                  testId="overview-comp-pagination"
                />
              )}

              <div className="pj-panel-foot">
                <span>{t('pj.comp.passRatePolicy')}</span>
                <button type="button" className="text-button" onClick={() => onJumpFailures(false)}>
                  {t('pj.comp.openFailures')}
                </button>
              </div>
            </>
          )}
        </section>

        {/* RIGHT PANEL: What Changed Investigation Feed */}
        <section className="pj-panel" aria-label={t('pj.feed.aria')}>
          <div className="pj-panel-head">
            <div>
              <h2>{analysisLoading && !analysis ? t('pj.feed.title') : hasBaseline ? t('pj.feed.title') : t('pj.feed.titleNoBase')}</h2>
              <p className="pj-sub">
                {analysisLoading && !analysis
                  ? t('pj.l2.loadingAnalysis')
                  : anchorRun && analysis?.baseline
                    ? t('pj.feed.subPair', { anchor: anchorRun.launchId, base: analysis.baseline.launchId })
                    : anchorRun
                      ? t('pj.feed.subSingle', { anchor: anchorRun.launchId })
                      : ''}
              </p>
            </div>
            {analysis?.baseline && anchorRun && (
              <button
                type="button"
                className="btn btn--sm"
                onClick={() => onComparePair(analysis.baseline!.launchId, anchorRun.launchId)}
              >
                {t('pj.feed.fullDiff')}
              </button>
            )}
          </div>

          {!(analysisLoading && !analysis) && (
          <div className="pj-feed-tabs" role="tablist">
            {hasBaseline ? (
              (
                [
                  ['passed_to_failed', `${t('pj.lc.passed_to_failed')} (${feedBuckets.passed_to_failed.length})`],
                  ['reintroduced', `${t('pj.lc.reintroduced')} (${feedBuckets.reintroduced.length})`],
                  ['candidate_only', `${t('pj.lc.candidate_only')} (${feedBuckets.candidate_only.length})`],
                  ['recovered', `${t('pj.lc.recovered')} (${feedBuckets.recovered.length})`],
                  ['slow', `${t('pj.feed.slow')} (${feedBuckets.slow.length})`],
                  ['unknown', `${t('pj.feed.unknownAmbig')} (${feedBuckets.unknown.length})`],
                ] as Array<[FeedTab, string]>
              ).map(([tabKey, label]) => (
                <button
                  key={tabKey}
                  type="button"
                  className="pj-feed-tab"
                  aria-pressed={effectiveFeedTab === tabKey}
                  onClick={() => setUserSelectedFeedTab(tabKey)}
                >
                  {label}
                </button>
              ))
            ) : (
              <button type="button" className="pj-feed-tab" aria-pressed="true">
                {t('pj.feed.obsFailuresTab', { n: feedBuckets.unknown.length })}
              </button>
            )}
          </div>
          )}

          <div className="pj-feed-list">
            {analysisLoading && !analysis ? (
              <div className="pj-skel-rows">
                {Array.from({ length: 5 }, (_, i) => (
                  <div key={i} className="pj-skel pj-skel-row" />
                ))}
              </div>
            ) : activeFeedList.length > 0 ? (() => {
              const shownFeed = activeFeedList.slice(0, 40);
              const feedNavList: CaseNavEntry[] = anchorRun
                ? shownFeed.map((row) => ({
                    launchId: anchorRun.launchId,
                    itemId: row.itemId,
                    baselineId: analysis?.baseline?.launchId ?? null,
                    rowDomId: `pj-case-row-ov-${anchorRun.launchId}-${row.itemId}`,
                    label: row.displayName,
                  }))
                : [];
              return shownFeed.map((it) => {
                const rowDomId = anchorRun ? `pj-case-row-ov-${anchorRun.launchId}-${it.itemId}` : undefined;
                const isInspecting = Boolean(anchorRun && activeCaseKey === `${anchorRun.launchId}:${it.itemId}`);
                return (
                <article
                  key={it.itemId}
                  id={rowDomId}
                  data-case-row-key={anchorRun ? `${anchorRun.launchId}:${it.itemId}` : undefined}
                  className={`pj-feed-item${isInspecting ? ' is-inspecting' : ''}`}
                  role="button"
                  tabIndex={0}
                  onClick={() =>
                    anchorRun &&
                    onOpenCase(it, anchorRun.launchId, undefined, { navList: feedNavList, rowDomId })
                  }
                  onKeyDown={(e) => {
                    if ((e.key === 'Enter' || e.key === ' ') && anchorRun) {
                      e.preventDefault();
                      onOpenCase(it, anchorRun.launchId, undefined, { navList: feedNavList, rowDomId });
                    }
                  }}
                >
                  <div className="pj-fi-title">
                    {it.displayName}
                    {it.paramsLabel && <span className="mono pj-muted"> [{it.paramsLabel}]</span>}
                  </div>
                  <div className="pj-fi-tech">
                    {hasDistinctRawName(it.displayName, it.name)
                      ? `${it.name} · ${it.testCaseId ?? t('pj.id.missingShort')}`
                      : (it.testCaseId ?? t('pj.id.missingShort'))}
                  </div>
                  <div className="pj-fi-meta">
                    <span className={`pj-pill ${it.lifecycle}`}>{t(`pj.lc.${it.lifecycle}`)}</span>
                    {it.defect && (
                      <span className={`pj-def-tag ${it.defect.typeRef}`} title={it.defect.longName}>
                        {it.defect.shortName}
                      </span>
                    )}
                    {it.attributes.component?.[0] && <span>{it.attributes.component[0]}</span>}
                    <span className="mono pj-muted">{fmtDurationMs(it.finalDurationMs)}</span>
                    {it.retryRecovered && viewPrefs.signals.retryBadge && (
                      <span className="pj-pill unknown_history">
                        {t('pj.common.attemptsShort', { n: it.attemptCount })}
                      </span>
                    )}
                    {!it.durDeltaWithheld &&
                      it.durDeltaMs !== null &&
                      it.durDeltaMs >= 1500 &&
                      viewPrefs.signals.durDelta && (
                        <span className="pj-warn mono">+{fmtDurationMs(it.durDeltaMs)}</span>
                      )}
                  </div>
                </article>
                );
              });
            })() : (
              <div style={{ padding: 20, color: 'var(--ink-2)', fontSize: 12 }} data-testid="feed-empty-state">
                {hasBaseline && allFeedBucketsEmpty && anchorRun && analysis?.baseline
                  ? t('pj.feed.allBucketsEmpty', {
                      anchor: anchorRun.launchId,
                      base: analysis.baseline.launchId,
                    })
                  : t('pj.feed.empty')}
              </div>
            )}
          </div>
          <div className="pj-panel-foot">
            <span>{t('pj.feed.footHint')}</span>
            <Icon name="chevron" size={11} />
          </div>
        </section>
      </div>
    </div>
  );
}
