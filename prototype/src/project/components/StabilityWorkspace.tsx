/**
 * Project Quality Intelligence V1 — Mode 4: Stability & Timing Workspace
 *
 * Implements:
 * - FR-01: Honest "Observed variability / flaky candidates" terminology with per-test min observations (>= 5)
 * - FR-02: Strict scope consistency — Stability summary KPIs AND detail tables compute over the EXACT SAME shared metadata filter scope (PD-DI-28)
 * - FR-03: Honest AMBIGUOUS cells in cohort history strips (never picking an arbitrary duplicate)
 * - PD-DI-26 & PD-DI-27: Distinguishes first-attempt vs final outcome, retry-recovered vs retry-exhausted, launch wall-clock vs final attempt vs cumulative attempt duration & retry overhead
 * - L3 on-demand loading with honest progress/indeterminate indicator, depth expansion (12/20/30 runs), and working Cancel
 */
import { useEffect, useMemo, useState } from 'react';
import type {
  LaunchDurationPoint,
  ProjectLaunchSummary,
  ProjectOverviewDto,
  ReportingGapInfo,
  StabilityCaseRow,
  StabilityDto,
} from '../../domain/projectTypes';
import { testItemUrl } from '../../data/rpLinks';
import { localeInfo } from '../../i18n/intl';
import { useI18n } from '../../i18n/provider';
import { t } from '../../i18n/t';
import { ExternalLink } from '../../components/primitives';
import {
  formatDiagnosticExclusionReason,
  formatLeafStatus,
  formatReportingGapDetail,
} from '../i18nFormat';
import type { L3Progress } from '../api';
import {
  fmtCount,
  fmtDurationMs,
  fmtRateSafe,
  fmtShortDate,
  hasActiveSharedFilters,
  hasDistinctRawName,
  matchesSharedFilters,
  paginateSlice,
  type PageSizeOption,
  type SharedFilters,
} from '../state';
import { HistoryStrip } from './FailuresWorkspace';
import { TablePagination } from './TablePagination';
import type { CaseNavEntry } from './EvidenceInspector';

export interface StabilityWorkspaceProps {
  overview: ProjectOverviewDto;
  anchorRun: ProjectLaunchSummary | null;
  slicedDiagnostics: ProjectLaunchSummary[];
  slicedGaps: ReportingGapInfo[];
  stabilityDto: StabilityDto | null;
  loading: boolean;
  progress: L3Progress | null;
  error: string | null;
  canceled: boolean;
  depth: number;
  onDepthChange: (d: number) => void;
  onCancel: () => void;
  onRetry: () => void;
  groupBy: string;
  shared: SharedFilters;
  onSelectAnchor: (launchId: number) => void;
  onOpenCaseById: (
    launchId: number,
    itemId: number,
    navContext?: { navList: CaseNavEntry[]; rowDomId?: string },
  ) => void;
  activeCaseKey?: string | null;
  onOpenDiagnostic: (launch: ProjectLaunchSummary) => void;
  onOpenGap: (gap: ReportingGapInfo) => void;
}

function LaunchDurationChart({
  points,
  medianMs,
  anchorLaunchId,
  dateFmt,
  onSelectRun,
}: {
  points: LaunchDurationPoint[];
  medianMs: number | null;
  anchorLaunchId: number;
  dateFmt: string;
  onSelectRun: (launchId: number) => void;
}) {
  if (points.length < 2) {
    return (
      <div className="pj-empty-guard" style={{ margin: 0 }}>
        <strong>{t('pj.st.durTrendNeedTwo')}</strong>
        {points[0] && (
          <span>
            #{points[0].launchId}: {fmtDurationMs(points[0].wallClockDurationMs)} ({t('pj.st.wallClockLabel')})
          </span>
        )}
      </div>
    );
  }

  const W = 540;
  const H = 152;
  const padL = 52;
  const padR = 16;
  const padT = 16;
  const padB = 26;
  const vals = points.map((p) => p.wallClockDurationMs);
  const med = medianMs ?? vals[Math.floor(vals.length / 2)] ?? 0;
  const maxMs = Math.max(med * 1.25, ...vals, 1000) * 1.05;
  const minMs = Math.max(0, Math.min(...vals) * 0.72);
  const xAt = (i: number) => padL + (i / (points.length - 1)) * (W - padL - padR);
  const yAt = (ms: number) => padT + ((maxMs - ms) / Math.max(1000, maxMs - minMs)) * (H - padT - padB);
  const medY = yAt(med);
  const path = points.map((p, i) => `${xAt(i).toFixed(1)},${yAt(p.wallClockDurationMs).toFixed(1)}`).join(' L');

  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto', display: 'block' }} role="img" aria-label={t('pj.st.durTrendAria')}>
      <line x1={padL} y1={medY} x2={W - padR} y2={medY} stroke="var(--attention)" strokeDasharray="4 3" strokeWidth="1.2" opacity="0.7" />
      <text x={padL - 6} y={medY + 3} textAnchor="end" fontSize="10" fill="var(--attention)" className="num">
        {fmtDurationMs(med)}
      </text>
      <text x={padL - 6} y={padT + 4} textAnchor="end" fontSize="10" fill="var(--ink-3)" className="num">
        {fmtDurationMs(maxMs)}
      </text>
      <path d={`M${path}`} fill="none" stroke="var(--slate)" strokeWidth="2" strokeLinejoin="round" />
      {points.map((p, i) => {
        const x = xAt(i);
        const y = yAt(p.wallClockDurationMs);
        const isCur = p.launchId === anchorLaunchId;
        const isSlow = med > 0 && p.wallClockDurationMs > med * 1.15;
        return (
          <g
            key={p.launchId}
            className="pj-tl-hit"
            role="button"
            tabIndex={0}
            aria-label={`#${p.launchId}: ${fmtDurationMs(p.wallClockDurationMs)}`}
            onClick={() => onSelectRun(p.launchId)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onSelectRun(p.launchId);
              }
            }}
          >
            <circle
              cx={x}
              cy={y}
              r={isCur ? 5 : 3.5}
              fill={isSlow ? 'var(--critical)' : isCur ? 'var(--ink)' : 'var(--surface)'}
              stroke={isSlow ? 'var(--critical)' : 'var(--slate)'}
              strokeWidth="2"
            >
              <title>
                {t('pj.st.durPointTip', {
                  id: p.launchId,
                  date: fmtShortDate(p.date, dateFmt),
                  wall: fmtDurationMs(p.wallClockDurationMs),
                  finalSum: fmtDurationMs(p.sumFinalAttemptMs),
                })}
              </title>
            </circle>
            {(i === 0 || i === points.length - 1 || i % 2 === 0) && (
              <text x={x} y={H - 6} textAnchor="middle" fontSize="9.5" fill={isCur ? 'var(--ink)' : 'var(--ink-3)'}>
                #{p.launchId}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

export function StabilityWorkspace(props: StabilityWorkspaceProps) {
  const {
    overview,
    anchorRun,
    slicedDiagnostics,
    slicedGaps,
    stabilityDto,
    loading,
    progress,
    error,
    canceled,
    depth,
    onDepthChange,
    onCancel,
    onRetry,
    groupBy,
    shared,
    onSelectAnchor,
    onOpenCaseById,
    activeCaseKey = null,
    onOpenDiagnostic,
    onOpenGap,
  } = props;

  const { locale } = useI18n();
  const dateFmt = localeInfo(locale).format;
  const [timingTab, setTimingTab] = useState<'regressed' | 'slowest'>('regressed');

  const isFiltered = hasActiveSharedFilters(shared);

  const anchorDurationPoint = useMemo(() => {
    if (!stabilityDto) return null;
    return (
      stabilityDto.launchDurations.find((d) => d.launchId === stabilityDto.anchorLaunchId) ??
      stabilityDto.launchDurations[stabilityDto.launchDurations.length - 1] ??
      null
    );
  }, [stabilityDto]);

  // FR-02 / PD-DI-26 / PD-DI-27 / PD-DI-28 / TEST-03:
  // - When a shared filter is active, recompute BOTH KPI summary cards AND detail tables from the filtered slice (FR-02).
  // - When unfiltered, reconcile Retry Dependency & Attempt Timing KPI cards with the FULL anchor launch (including
  //   missing-ID and ambiguous-ID leaves via `anchorRetrySummary` / `anchorRun` / `launchDurations`) so totals match Overview 100%!
  const scopedCases = useMemo(() => {
    if (!stabilityDto) return [];
    return stabilityDto.cases.filter((c) => matchesSharedFilters(c, shared));
  }, [stabilityDto, shared]);

  const metrics = useMemo(() => {
    const flakyCandidates = scopedCases
      .filter((c) => c.isFlakyCandidate)
      .sort((a, b) => b.flips - a.flips || b.cohortRetryRecoveredRuns - a.cohortRetryRecoveredRuns);
    const insufficientCount = scopedCases.filter((c) => c.insufficientHistory).length;
    const retryRecovered = scopedCases.filter((c) => c.anchorRetryRecovered);
    const retryExhausted = scopedCases.filter((c) => c.anchorRetryExhausted);
    const variableOrRetried = scopedCases
      .filter((c) => c.isFlakyCandidate || c.anchorRetryRecovered || c.anchorRetryExhausted || c.cohortRetryRecoveredRuns > 0)
      .sort(
        (a, b) =>
          Number(b.isFlakyCandidate) - Number(a.isFlakyCandidate) ||
          b.flips - a.flips ||
          Number(b.anchorRetryRecovered) - Number(a.anchorRetryRecovered) ||
          b.anchorRetryOverheadMs - a.anchorRetryOverheadMs,
      );

    const anchorObserved = scopedCases.filter((c) => c.anchorStatus !== null);
    const subsetFirstAttemptPassed = anchorObserved.filter((c) => c.anchorFirstAttemptStatus === 'PASSED').length;
    const subsetFinalPassed = anchorObserved.filter((c) => c.anchorStatus === 'PASSED').length;
    const subsetFirstRate = anchorObserved.length > 0 ? subsetFirstAttemptPassed / anchorObserved.length : null;
    const subsetFinalRate = anchorObserved.length > 0 ? subsetFinalPassed / anchorObserved.length : null;
    const subsetFinalMs = anchorObserved.reduce((s, c) => s + (c.anchorFinalDurationMs ?? 0), 0);
    const subsetCumMs = anchorObserved.reduce((s, c) => s + (c.anchorCumulativeDurationMs ?? c.anchorFinalDurationMs ?? 0), 0);
    const subsetOverheadMs = anchorObserved.reduce((s, c) => s + c.anchorRetryOverheadMs, 0);

    let firstAttemptPassRate = subsetFirstRate;
    let finalPassRate = subsetFinalRate;
    let sumFinalMs = subsetFinalMs;
    let sumCumulativeMs = subsetCumMs;
    let totalRetryOverheadMs = subsetOverheadMs;
    let retryRecoveredCount = retryRecovered.length;
    let retryExhaustedCount = retryExhausted.length;

    if (!isFiltered) {
      const fullRetry = stabilityDto?.anchorRetrySummary ?? null;
      if (fullRetry) {
        firstAttemptPassRate = fullRetry.firstAttemptPassRate;
        finalPassRate = fullRetry.finalPassRate;
        sumFinalMs = fullRetry.sumFinalAttemptMs;
        sumCumulativeMs = fullRetry.sumCumulativeAttemptMs;
        totalRetryOverheadMs = fullRetry.totalRetryOverheadMs;
        retryRecoveredCount = fullRetry.retryRecovered;
        retryExhaustedCount = fullRetry.retryExhausted;
      } else {
        if (anchorRun && anchorRun.counts.total > 0) {
          finalPassRate = anchorRun.passRate ?? anchorRun.counts.passed / anchorRun.counts.total;
          const approxFirstPassed = Math.max(0, anchorRun.counts.passed - retryRecovered.length);
          firstAttemptPassRate = approxFirstPassed / anchorRun.counts.total;
        }
        if (anchorDurationPoint) {
          sumFinalMs = anchorDurationPoint.sumFinalAttemptMs;
          sumCumulativeMs = anchorDurationPoint.sumCumulativeAttemptMs;
          totalRetryOverheadMs = anchorDurationPoint.retryOverheadMs;
        }
      }
    }

    const regressedTests = scopedCases
      .filter((c) => c.isDurationRegressed)
      .sort((a, b) => (b.durationRatio ?? 0) - (a.durationRatio ?? 0));
    const slowestTests = [...anchorObserved].sort(
      (a, b) => (b.anchorFinalDurationMs ?? -1) - (a.anchorFinalDurationMs ?? -1),
    );

    return {
      flakyCandidates,
      insufficientCount,
      retryRecovered,
      retryExhausted,
      retryRecoveredCount,
      retryExhaustedCount,
      variableOrRetried,
      firstAttemptPassRate,
      finalPassRate,
      sumFinalMs,
      sumCumulativeMs,
      totalRetryOverheadMs,
      regressedTests,
      slowestTests,
    };
  }, [scopedCases, isFiltered, stabilityDto, anchorRun, anchorDurationPoint]);

  const diagRows = useMemo(() => {
    return [
      ...slicedDiagnostics.map((d) => ({
        key: `diag:${d.launchId}`,
        date: d.endTime ?? d.startTime,
        kind: d.diagnosticKind ?? 'excluded',
        title:
          d.diagnosticKind === 'interrupted'
            ? t('pj.st.diagInterruptedTitle', { id: d.launchId })
            : d.diagnosticKind === 'debug'
              ? t('pj.st.diagDebugTitle', { id: d.launchId })
              : t('pj.st.diagAdhocTitle', { id: d.launchId }),
        sub: formatDiagnosticExclusionReason(d, t),
        onClick: () => onOpenDiagnostic(d),
      })),
      ...slicedGaps.map((g) => ({
        key: g.gapId,
        date: g.expectedAt,
        kind: 'gap',
        title: t('pj.st.diagGapTitle', { date: fmtShortDate(g.date, dateFmt) }),
        sub: formatReportingGapDetail(g, t),
        onClick: () => onOpenGap(g),
      })),
    ].sort((a, b) => b.date.localeCompare(a.date));
  }, [slicedDiagnostics, slicedGaps, dateFmt, locale, onOpenDiagnostic, onOpenGap]);

  const activeDimLabel = useMemo(() => {
    if (groupBy === '__SUITE__') return t('pj.dim.suite');
    return stabilityDto?.dimensions.find((d) => d.key === groupBy)?.label ?? groupBy;
  }, [stabilityDto, groupBy]);

  const launchWallMs = anchorDurationPoint?.wallClockDurationMs ?? anchorRun?.wallClockDurationMs ?? null;
  const medWallMs = stabilityDto?.medianLaunchWallClockMs ?? null;
  const launchDeltaPct =
    launchWallMs !== null && medWallMs !== null && medWallMs > 0 ? ((launchWallMs - medWallMs) / medWallMs) * 100 : null;

  const timingList: StabilityCaseRow[] = timingTab === 'regressed' ? metrics.regressedTests : metrics.slowestTests;

  const [varPage, setVarPage] = useState(1);
  const [varPageSize, setVarPageSize] = useState<PageSizeOption>(25);
  const [timingPage, setTimingPage] = useState(1);
  const [timingPageSize, setTimingPageSize] = useState<PageSizeOption>(25);

  const stabResetKey = `${stabilityDto?.anchorLaunchId ?? 0}|${depth}|${shared.q}|${JSON.stringify(shared.attrs)}`;
  useEffect(() => {
    setVarPage(1);
    setTimingPage(1);
  }, [stabResetKey]);
  useEffect(() => {
    setTimingPage(1);
  }, [timingTab]);

  const pagedVar = useMemo(
    () => paginateSlice(metrics.variableOrRetried, varPage, varPageSize),
    [metrics.variableOrRetried, varPage, varPageSize],
  );
  const pagedTiming = useMemo(
    () => paginateSlice(timingList, timingPage, timingPageSize),
    [timingList, timingPage, timingPageSize],
  );

  return (
    <div>
      {/* L3 Progress & Depth Control Bar (§4.1, §4.3) */}
      <div
        className="pj-panel"
        style={{
          marginBottom: 12,
          padding: '8px 14px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 10,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', fontSize: 12 }}>
          <b>{t('pj.st.cohortScopeLabel')}</b>
          <span className="pj-muted">
            {stabilityDto
              ? t('pj.st.cohortAnalyzedInfo', {
                  runs: stabilityDto.qualifiedRunsAnalyzed,
                  minObs: stabilityDto.minObservationsRequired,
                })
              : t('pj.st.cohortPending')}
          </span>
          {isFiltered && (
            <span className="pj-pill neutral">{t('pj.st.filteredScopeActive')}</span>
          )}
          {stabilityDto?.partialCohort && (
            <span className="pj-pill unknown_history">
              {t('pj.l3.partialCohortBadge', {
                loaded: stabilityDto.loadedLaunchIds.length,
                requested: stabilityDto.requestedLaunchIds.length,
              })}
            </span>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span className="pj-ctx-label">{t('pj.st.depthLabel')}</span>
          <select
            className="pj-ctx-select"
            aria-label={t('pj.st.depthAria')}
            value={depth}
            onChange={(e) => onDepthChange(Number(e.target.value))}
          >
            <option value={12}>{t('pj.comp.depthRuns', { n: 12 })}</option>
            <option value={20}>{t('pj.comp.depthRuns', { n: 20 })}</option>
            <option value={30}>{t('pj.comp.depthRuns', { n: 30 })}</option>
          </select>
        </div>
      </div>

      {/* Honest L3 Progress Bar + Cancel (§4.3) */}
      {loading && (
        <section className="pj-panel" style={{ marginBottom: 12, overflow: 'hidden' }}>
          <div className="pj-progress-bar-box" role="status" aria-live="polite" style={{ borderBottom: 0 }}>
            <div className="pj-progress-head">
              <span>
                {progress && !progress.indeterminate
                  ? t('pj.l3.loadingRuns', { loaded: progress.loaded, total: progress.total })
                  : t('pj.l3.loadingStabilityIndet', { total: progress?.total ?? depth })}
              </span>
              <button type="button" className="btn btn--sm" onClick={onCancel}>
                {t('pj.common.cancel')}
              </button>
            </div>
            <div className="pj-progress-track">
              <div
                className={`pj-progress-fill${!progress || progress.indeterminate ? ' indeterminate' : ''}`}
                style={
                  progress && !progress.indeterminate
                    ? { width: `${Math.round((progress.loaded / Math.max(1, progress.total)) * 100)}%` }
                    : undefined
                }
              />
            </div>
          </div>
        </section>
      )}

      {error && !loading && (
        <div className="pj-notice danger" role="alert">
          <span>{error}</span>
          <button type="button" className="btn btn--sm" onClick={onRetry}>
            {t('error.retry')}
          </button>
        </div>
      )}

      {canceled && !loading && !stabilityDto && (
        <div className="pj-notice">
          <span>{t('pj.l3.canceledEmpty')}</span>
          <button type="button" className="btn btn--sm" onClick={onRetry}>
            {t('pj.l3.reloadFull')}
          </button>
        </div>
      )}

      {loading && !stabilityDto ? (
        <section className="pj-panel" aria-busy="true">
          <div className="pj-skel-rows">
            {Array.from({ length: 8 }, (_, i) => (
              <div key={i} className="pj-skel pj-skel-row" />
            ))}
          </div>
        </section>
      ) : stabilityDto ? (
        <>
          {stabilityDto.warnings.length > 0 && (
            <div className="pj-notice" role="status">
              <span>{stabilityDto.warnings.join(' · ')}</span>
            </div>
          )}

          {/* 1. Filter-Consistent Stability Summary Strip (FR-01, FR-02, PD-DI-26..28) */}
          <section className="pj-stab-summary" aria-label={t('pj.st.summaryAria')}>
            <article className="pj-signal-cell" data-testid="stability-variability-card">
              <span className="pj-eyebrow muted">{t('pj.st.variabilityEyebrow')}</span>
              <div className="pj-sig-lead">
                <strong className="num">
                  {stabilityDto.qualifiedRunsAnalyzed >= stabilityDto.minObservationsRequired
                    ? t('pj.st.flakyCandidatesCount', { n: metrics.flakyCandidates.length })
                    : t('pj.st.insufficientRuns')}
                </strong>
              </div>
              <p className="pj-sig-detail">
                {stabilityDto.qualifiedRunsAnalyzed >= stabilityDto.minObservationsRequired
                  ? t('pj.st.variabilityExplain', {
                      runs: stabilityDto.qualifiedRunsAnalyzed,
                      minObs: stabilityDto.minObservationsRequired,
                      insuff: fmtCount(metrics.insufficientCount),
                    })
                  : t('pj.st.insufficientExplain', {
                      runs: stabilityDto.qualifiedRunsAnalyzed,
                      minObs: stabilityDto.minObservationsRequired,
                    })}
              </p>
            </article>

            <article className="pj-signal-cell" data-testid="stability-retry-card">
              <span className="pj-eyebrow muted">{t('pj.st.retryEyebrow')}</span>
              <div className="pj-sig-lead">
                <strong className={`num${metrics.retryRecoveredCount > 0 ? ' pj-warn' : ''}`}>
                  {t('pj.st.retryRecoveredCount', { n: fmtCount(metrics.retryRecoveredCount) })}
                </strong>
                <span className="pj-sig-unit num">
                  {t('pj.st.retryExhaustedShort', { n: fmtCount(metrics.retryExhaustedCount) })}
                </span>
              </div>
              <p className="pj-sig-detail num">
                {t('pj.st.firstVsFinalLine', {
                  first: fmtRateSafe(metrics.firstAttemptPassRate),
                  final: fmtRateSafe(metrics.finalPassRate),
                  overhead: fmtDurationMs(metrics.totalRetryOverheadMs),
                })}
              </p>
            </article>

            <article className="pj-signal-cell" data-testid="stability-duration-card">
              <span className="pj-eyebrow muted">
                {t('pj.st.durationEyebrow', { id: stabilityDto.anchorLaunchId })}
              </span>
              <div className="pj-sig-lead">
                <strong className="num">{fmtDurationMs(launchWallMs)}</strong>
                <span className={`pj-sig-unit${launchDeltaPct !== null && launchDeltaPct > 12 ? ' pj-warn' : ''}`}>
                  {t('pj.st.wallClockLabel')}
                  {launchDeltaPct !== null ? ` (${launchDeltaPct >= 0 ? '+' : ''}${launchDeltaPct.toFixed(0)}%)` : ''}
                </span>
              </div>
              <p className="pj-sig-detail num">
                {t('pj.st.attemptSumsLine', {
                  finalSum: fmtDurationMs(metrics.sumFinalMs),
                  cumSum: fmtDurationMs(metrics.sumCumulativeMs),
                  regressed: metrics.regressedTests.length,
                })}
              </p>
            </article>

            <article className="pj-signal-cell">
              <span className="pj-eyebrow muted">{t('pj.st.diagEventsEyebrow')}</span>
              <div className="pj-sig-lead">
                <strong className="num">{t('pj.st.eventsCount', { n: diagRows.length })}</strong>
                <span className="pj-sig-unit">{t('pj.st.excludedFromKpis')}</span>
              </div>
              <p className="pj-sig-detail">
                {t('pj.st.idCaveatNote', {
                  missing: fmtCount(stabilityDto.missingIdExcludedCount),
                  ambig: fmtCount(stabilityDto.ambiguousExcludedCount),
                })}
              </p>
            </article>
          </section>

          {/* 2. Two-Column Analytical Body */}
          <div className="pj-stab-grid">
            <div className="pj-stab-stack">
              {/* Observed Variability & Retry Dependency Table */}
              <section className="pj-panel" aria-label={t('pj.st.varTableAria')}>
                <div className="pj-panel-head">
                  <div>
                    <h2>{t('pj.st.varTableTitle')}</h2>
                    <p className="pj-sub">{t('pj.st.varTableSub')}</p>
                  </div>
                  <span className="pj-sig-anchor num">
                    {t('pj.st.runsAnalyzedTag', { n: stabilityDto.qualifiedRunsAnalyzed })}
                  </span>
                </div>

                {stabilityDto.qualifiedRunsAnalyzed < stabilityDto.minObservationsRequired && (
                  <div className="pj-empty-guard">
                    <strong>
                      {t('pj.st.guardTitle', {
                        got: stabilityDto.qualifiedRunsAnalyzed,
                        req: stabilityDto.minObservationsRequired,
                      })}
                    </strong>
                    <span>{t('pj.st.guardBody')}</span>
                  </div>
                )}

                <div className="pj-table-scroll">
                  <table className="pj-data-table" data-testid="stability-variability-table">
                    <thead>
                      <tr>
                        <th>{t('pj.fl.colScenario')}</th>
                        <th>{activeDimLabel}</th>
                        <th>{t('pj.st.colSignal')}</th>
                        <th>{t('pj.st.colCohortHistory')}</th>
                        <th className="num-col">RP</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pagedVar.items.length > 0 ? (() => {
                        const varNavList: CaseNavEntry[] = pagedVar.items.flatMap((row) => {
                          const tLaunch = row.anchorItemId
                            ? stabilityDto.anchorLaunchId
                            : row.history.find((h) => h.itemId)?.launchId ?? stabilityDto.anchorLaunchId;
                          const tItem = row.anchorItemId ?? row.history.find((h) => h.itemId)?.itemId ?? 0;
                          if (tItem <= 0) return [];
                          return [
                            {
                              launchId: tLaunch,
                              itemId: tItem,
                              rowDomId: `pj-case-row-st-var-${tLaunch}-${tItem}`,
                              label: row.displayName,
                            },
                          ];
                        });
                        return pagedVar.items.map((c) => {
                          const dimDisp =
                            groupBy === '__SUITE__'
                              ? c.suitePath || t('pj.unattributed')
                              : c.attributes[groupBy]?.join(', ') || t('pj.unattributed');
                          const targetLaunch = c.anchorItemId ? stabilityDto.anchorLaunchId : c.history.find((h) => h.itemId)?.launchId ?? stabilityDto.anchorLaunchId;
                          const targetItem = c.anchorItemId ?? c.history.find((h) => h.itemId)?.itemId ?? 0;
                          const rowDomId = targetItem > 0 ? `pj-case-row-st-var-${targetLaunch}-${targetItem}` : undefined;
                          const isInspecting = targetItem > 0 && activeCaseKey === `${targetLaunch}:${targetItem}`;
                          return (
                            <tr
                              key={c.testCaseId}
                              className={`clickable${isInspecting ? ' is-inspecting' : ''}`}
                              id={rowDomId}
                              data-case-row-key={targetItem > 0 ? `${targetLaunch}:${targetItem}` : undefined}
                              tabIndex={0}
                              onClick={() =>
                                targetItem > 0 &&
                                onOpenCaseById(targetLaunch, targetItem, { navList: varNavList, rowDomId })
                              }
                              onKeyDown={(e) => {
                                if ((e.key === 'Enter' || e.key === ' ') && targetItem > 0) {
                                  e.preventDefault();
                                  onOpenCaseById(targetLaunch, targetItem, { navList: varNavList, rowDomId });
                                }
                              }}
                            >
                              <td>
                                <div className="pj-case-display">{c.displayName}</div>
                                <div className="pj-case-title">
                                  {hasDistinctRawName(c.displayName, c.name) ? `${c.name} · ${c.testCaseId}` : c.testCaseId}
                                </div>
                              </td>
                              <td>{dimDisp}</td>
                              <td>
                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                                  {c.isFlakyCandidate && (
                                    <span className="pj-pill reintroduced">
                                      {t('pj.st.flipsBadge', { flips: c.flips, obs: c.observations })}
                                    </span>
                                  )}
                                  {c.anchorRetryRecovered && (
                                    <span className="pj-pill unknown_history">
                                      {t('pj.st.retryRecoveredBadge', { att: c.anchorAttemptCount })}
                                    </span>
                                  )}
                                  {c.anchorRetryExhausted && (
                                    <span className="pj-pill failed">
                                      {t('pj.st.retryExhaustedBadge', { att: c.anchorAttemptCount })}
                                    </span>
                                  )}
                                  {!c.anchorRetryRecovered && !c.anchorRetryExhausted && c.cohortRetryRecoveredRuns > 0 && (
                                    <span className="pj-pill neutral">
                                      {t('pj.st.cohortRetriedBadge', { n: c.cohortRetryRecoveredRuns })}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td>
                                <HistoryStrip
                                  cells={c.history.slice(-10)}
                                  anchorLaunchId={stabilityDto.anchorLaunchId}
                                  dateFmt={dateFmt}
                                  onSelectCell={(lid, iid) => onOpenCaseById(lid, iid)}
                                />
                              </td>
                              <td className="num-col" onClick={(e) => e.stopPropagation()}>
                                {targetItem > 0 ? (
                                  <ExternalLink
                                    className="pj-rp-mini"
                                    href={testItemUrl(
                                      overview.rpBaseUrl,
                                      overview.rpVersion,
                                      overview.project,
                                      targetLaunch,
                                      targetItem,
                                      c.anchorPathItemIds,
                                    )}
                                  >
                                    RP
                                  </ExternalLink>
                                ) : (
                                  '—'
                                )}
                              </td>
                            </tr>
                          );
                        });
                      })() : (
                        <tr>
                          <td colSpan={5} style={{ textAlign: 'center', padding: 20, color: 'var(--ink-2)' }}>
                            {t('pj.st.noVariableMatch')}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
                {pagedVar.totalItems > 25 && (
                  <TablePagination
                    page={pagedVar.page}
                    pageSize={varPageSize}
                    totalItems={pagedVar.totalItems}
                    totalPages={pagedVar.totalPages}
                    startIndex={pagedVar.startIndex}
                    endIndex={pagedVar.endIndex}
                    onPageChange={setVarPage}
                    onPageSizeChange={(sz) => {
                      setVarPageSize(sz);
                      setVarPage(1);
                    }}
                    testId="stability-var-pagination"
                  />
                )}
              </section>

              {/* Diagnostic Execution Problems & Reporting Gaps Ledger */}
              <section className="pj-panel" aria-label={t('pj.st.diagLedgerAria')}>
                <div className="pj-panel-head">
                  <div>
                    <h2>{t('pj.st.diagLedgerTitle')}</h2>
                    <p className="pj-sub">{t('pj.st.diagLedgerSub')}</p>
                  </div>
                </div>
                <div className="pj-event-ledger">
                  {diagRows.length > 0 ? (
                    diagRows.map((ev) => (
                      <article key={ev.key} className="pj-event-row" onClick={ev.onClick}>
                        <i className={`pj-mark ${ev.kind}`} />
                        <div>
                          <div style={{ fontWeight: 630, fontSize: 12.5 }}>{ev.title}</div>
                          <div className="pj-grp-meta">{ev.sub}</div>
                        </div>
                        <button type="button" className="btn btn--sm" onClick={(e) => (e.stopPropagation(), ev.onClick())}>
                          {t('pj.common.inspect')}
                        </button>
                      </article>
                    ))
                  ) : (
                    <div style={{ padding: '18px 14px', color: 'var(--ink-2)', fontSize: 12 }}>
                      {t('pj.st.noDiagEvents')}
                    </div>
                  )}
                </div>
              </section>
            </div>

            {/* Right Stack: Launch Wall-Clock Duration Trend + Case Duration Regressions / Slowest */}
            <div className="pj-stab-stack">
              <section className="pj-panel" aria-label={t('pj.st.durTrendTitle')}>
                <div className="pj-panel-head">
                  <div>
                    <h2>{t('pj.st.durTrendTitle')}</h2>
                    <p className="pj-sub">
                      {t('pj.st.durTrendSub', { med: fmtDurationMs(medWallMs) })}
                    </p>
                  </div>
                </div>
                <div style={{ padding: '10px 14px' }}>
                  <LaunchDurationChart
                    points={stabilityDto.launchDurations}
                    medianMs={medWallMs}
                    anchorLaunchId={stabilityDto.anchorLaunchId}
                    dateFmt={dateFmt}
                    onSelectRun={onSelectAnchor}
                  />
                </div>
                <div className="pj-panel-foot">
                  <span>{t('pj.st.wallClockCaveat')}</span>
                </div>
              </section>

              <section className="pj-panel" aria-label={t('pj.st.timingTableAria')}>
                <div className="pj-table-toolbar">
                  <div className="pj-seg" role="group" aria-label={t('pj.st.timingTabAria')}>
                    <button
                      type="button"
                      aria-pressed={timingTab === 'regressed'}
                      onClick={() => setTimingTab('regressed')}
                    >
                      {t('pj.st.tabRegressed', { n: fmtCount(metrics.regressedTests.length) })}
                    </button>
                    <button
                      type="button"
                      aria-pressed={timingTab === 'slowest'}
                      onClick={() => setTimingTab('slowest')}
                    >
                      {t('pj.st.tabSlowest', { id: stabilityDto.anchorLaunchId })}
                    </button>
                  </div>
                  <span className="pj-muted" style={{ fontSize: 11 }}>
                    {t('pj.st.timingBasisHint')}
                  </span>
                </div>

                <div className="pj-table-scroll">
                  <table className="pj-data-table" data-testid="stability-timing-table">
                    <thead>
                      <tr>
                        <th>{t('pj.fl.colScenario')}</th>
                        <th>{activeDimLabel}</th>
                        <th className="num-col">{t('pj.st.colMedian')}</th>
                        <th className="num-col">{t('pj.st.colFinal')}</th>
                        <th className="num-col">{t('pj.st.colCumulative')}</th>
                        <th className="num-col">{t('pj.st.colShift')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pagedTiming.items.length > 0 ? (() => {
                        const timingNavList: CaseNavEntry[] = pagedTiming.items.flatMap((row) =>
                          row.anchorItemId
                            ? [
                                {
                                  launchId: stabilityDto.anchorLaunchId,
                                  itemId: row.anchorItemId,
                                  rowDomId: `pj-case-row-st-time-${stabilityDto.anchorLaunchId}-${row.anchorItemId}`,
                                  label: row.displayName,
                                },
                              ]
                            : [],
                        );
                        return pagedTiming.items.map((c) => {
                          const dimDisp =
                            groupBy === '__SUITE__'
                              ? c.suitePath || t('pj.unattributed')
                              : c.attributes[groupBy]?.join(', ') || t('pj.unattributed');
                          const rowDomId = c.anchorItemId
                            ? `pj-case-row-st-time-${stabilityDto.anchorLaunchId}-${c.anchorItemId}`
                            : undefined;
                          const isInspecting = Boolean(
                            c.anchorItemId && activeCaseKey === `${stabilityDto.anchorLaunchId}:${c.anchorItemId}`,
                          );
                          return (
                            <tr
                              key={c.testCaseId}
                              className={`clickable${isInspecting ? ' is-inspecting' : ''}`}
                              id={rowDomId}
                              data-case-row-key={c.anchorItemId ? `${stabilityDto.anchorLaunchId}:${c.anchorItemId}` : undefined}
                              tabIndex={0}
                              onClick={() =>
                                c.anchorItemId &&
                                onOpenCaseById(stabilityDto.anchorLaunchId, c.anchorItemId, {
                                  navList: timingNavList,
                                  rowDomId,
                                })
                              }
                              onKeyDown={(e) => {
                                if ((e.key === 'Enter' || e.key === ' ') && c.anchorItemId) {
                                  e.preventDefault();
                                  onOpenCaseById(stabilityDto.anchorLaunchId, c.anchorItemId, {
                                    navList: timingNavList,
                                    rowDomId,
                                  });
                                }
                              }}
                            >
                              <td>
                                <div className="pj-case-display">{c.displayName}</div>
                                <div className="pj-case-title">
                                  {c.testCaseId} · {formatLeafStatus(c.anchorStatus, t)}
                                </div>
                              </td>
                              <td>{dimDisp}</td>
                              <td className="num-col mono num pj-muted">
                                {c.medianFinalDurationMs !== null ? fmtDurationMs(c.medianFinalDurationMs) : '—'}
                              </td>
                              <td className="num-col mono num" style={{ fontWeight: 630 }}>
                                {fmtDurationMs(c.anchorFinalDurationMs)}
                              </td>
                              <td className="num-col mono num pj-muted">
                                {fmtDurationMs(c.anchorCumulativeDurationMs)}
                                {c.anchorRetryOverheadMs > 0 && (
                                  <div className="pj-warn" style={{ fontSize: 10 }}>
                                    +{fmtDurationMs(c.anchorRetryOverheadMs)}
                                  </div>
                                )}
                              </td>
                              <td className={`num-col mono num${c.isDurationRegressed ? ' pj-warn' : ' pj-muted'}`}>
                                {c.durationRatio !== null
                                  ? `${c.durationRatio >= 0 ? '+' : ''}${Math.round(c.durationRatio * 100)}%`
                                  : '—'}
                              </td>
                            </tr>
                          );
                        });
                      })() : (
                        <tr>
                          <td colSpan={6} style={{ textAlign: 'center', padding: 20, color: 'var(--ink-2)' }}>
                            {t('pj.st.noTimingMatch')}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
                {pagedTiming.totalItems > 25 && (
                  <TablePagination
                    page={pagedTiming.page}
                    pageSize={timingPageSize}
                    totalItems={pagedTiming.totalItems}
                    totalPages={pagedTiming.totalPages}
                    startIndex={pagedTiming.startIndex}
                    endIndex={pagedTiming.endIndex}
                    onPageChange={setTimingPage}
                    onPageSizeChange={(sz) => {
                      setTimingPageSize(sz);
                      setTimingPage(1);
                    }}
                    testId="stability-timing-pagination"
                  />
                )}
              </section>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
