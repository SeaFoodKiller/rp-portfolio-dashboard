/**
 * Project Quality Intelligence V1 — Mode 3: Compare Workspace (B2)
 *
 * Implements:
 * - Baseline [B] / Swap / Candidate [A] selectors + dynamic scope-consistent Quick Pairs (FR-04)
 * - Explicit Comparison-Specific Scope indicator when manually selected pair differs from Context Ribbon scope (FR-04)
 * - Side-by-side independent Aggregate Eligibility & Native `testCaseId` Comparison Confidence panes (DI-03, DI-07)
 * - Interactive 3x3 Result Transition Matrix (exact unique matches ONLY) + Outside-Matched-Matrix Exceptions (B2, PD-DI-12..18, PD-DI-21)
 * - Changes-first Diff Table preserving ALL duplicate records in ambiguous groups with duration deltas withheld (DI-04, PD-DI-16, PD-DI-17)
 * - Dual-sided native ReportPortal item links
 */
import { Fragment, useEffect, useMemo, useState } from 'react';
import type {
  CompareDiffRow,
  CompareDto,
  LeafTestItem,
  ProjectLaunchSummary,
  ProjectOverviewDto,
  ProjectScopeOption,
  TransitionMatrix3x3,
} from '../../domain/projectTypes';
import { launchUrl, testItemUrl } from '../../data/rpLinks';
import { localeInfo } from '../../i18n/intl';
import { useI18n } from '../../i18n/provider';
import { t } from '../../i18n/t';
import { ExternalLink, Icon } from '../../components/primitives';
import {
  formatCompareCategory,
  formatCompareEligibility,
  formatCompareMatchBasis,
  formatLeafStatus,
} from '../i18nFormat';
import {
  describeSharedFilters,
  fmtCount,
  fmtDeltaSafe,
  fmtDurationMs,
  fmtRateSafe,
  fmtShortDateTime,
  fmtSignedDurationMs,
  hasActiveSharedFilters,
  hasDistinctRawName,
  matchesSharedFilters,
  paginateSlice,
  type CompareLocalState,
  type PageSizeOption,
  type SharedFilters,
} from '../state';
import { TablePagination } from './TablePagination';
import type { CaseNavEntry } from './EvidenceInspector';
import type { CompareOriginContext } from '../caseWorkspaceState';

export interface CompareWorkspaceProps {
  overview: ProjectOverviewDto;
  activeScope: ProjectScopeOption;
  scopes: ProjectScopeOption[];
  compareState: CompareLocalState;
  onCompareStateChange: (patch: Partial<CompareLocalState>) => void;
  onSelectPairWithScope: (baseId: number, candId: number, switchScopeId?: string) => void;
  compareDto: CompareDto | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  groupBy: string;
  shared: SharedFilters;
  onOpenDiffCase: (
    row: CompareDiffRow,
    baseLaunchId: number,
    candLaunchId: number,
    navContext?: { navList: CaseNavEntry[]; rowDomId?: string },
  ) => void;
  activeCaseKey?: string | null;
  originContext?: CompareOriginContext | null;
  onReturnToOriginCase?: () => void;
}

export interface CompareExceptionCounts {
  interrupted_outcome: number;
  candidate_only: number;
  baseline_only: number;
  unobserved_incomplete: number;
  missing_identity: number;
  ambiguous: number;
}

export function computeCompareScopedStats(
  compareDto: CompareDto | null,
  shared: SharedFilters,
  compareState: CompareLocalState,
  groupBy: string,
  tFn: typeof t = t,
) {
  const allRows = compareDto?.rows ?? [];
  const scopedRows = allRows.filter((r) => matchesSharedFilters(r, shared));
  const hiddenByShared = allRows.length - scopedRows.length;

  const matrix: TransitionMatrix3x3 = {
    PASSED: { PASSED: 0, FAILED: 0, SKIPPED: 0 },
    FAILED: { PASSED: 0, FAILED: 0, SKIPPED: 0 },
    SKIPPED: { PASSED: 0, FAILED: 0, SKIPPED: 0 },
  };
  let scopedUniqueMatched = 0;
  const exc: CompareExceptionCounts = {
    interrupted_outcome: 0,
    candidate_only: 0,
    baseline_only: 0,
    unobserved_incomplete: 0,
    missing_identity: 0,
    ambiguous: 0,
  };
  let changesCount = 0;
  let unchangedCount = 0;

  for (const r of scopedRows) {
    if (r.isUniqueMatch && r.transitionKey) {
      scopedUniqueMatched += 1;
      const [bSt, cSt] = r.transitionKey.split('->') as [
        'PASSED' | 'FAILED' | 'SKIPPED',
        'PASSED' | 'FAILED' | 'SKIPPED',
      ];
      if (matrix[bSt]?.[cSt] !== undefined) matrix[bSt][cSt] += 1;
    } else if (r.category in exc) {
      exc[r.category as keyof CompareExceptionCounts] += 1;
    }
    if (r.category === 'unchanged_passed' || r.category === 'unchanged_skipped') unchangedCount += 1;
    else changesCount += 1;
  }

  const hasMatrixOrExc = Boolean(compareState.matrixCell || compareState.exceptionFilter);
  const visibleRows = scopedRows.filter((r) => {
    if (compareState.matrixCell) return r.isUniqueMatch && r.transitionKey === compareState.matrixCell;
    if (compareState.exceptionFilter) return !r.isUniqueMatch && r.category === compareState.exceptionFilter;
    if (compareState.viewFilter === 'changes') {
      return r.category !== 'unchanged_passed' && r.category !== 'unchanged_skipped';
    }
    if (compareState.viewFilter === 'unchanged') {
      return r.category === 'unchanged_passed' || r.category === 'unchanged_skipped';
    }
    return true;
  });

  const grouped = new Map<string, CompareDiffRow[]>();
  for (const r of visibleRows) {
    const gKey =
      compareState.diffGroupBy === 'attribute'
        ? groupBy === '__SUITE__'
          ? r.suitePath || tFn('pj.unattributed')
          : r.attributes[groupBy]?.[0] || tFn('pj.unattributed')
        : formatCompareCategory(r.category, r.categoryLabel, tFn);
    const arr = grouped.get(gKey) ?? [];
    arr.push(r);
    grouped.set(gKey, arr);
  }

  return {
    scopedRows,
    hiddenByShared,
    matrix,
    scopedUniqueMatched,
    exc,
    changesCount,
    unchangedCount,
    hasMatrixOrExc,
    visibleRows,
    grouped,
  };
}

export function CompareWorkspace(props: CompareWorkspaceProps) {
  const {
    overview,
    activeScope,
    scopes,
    compareState,
    onCompareStateChange,
    onSelectPairWithScope,
    compareDto,
    loading,
    error,
    onRetry,
    groupBy,
    shared,
    onOpenDiffCase,
    activeCaseKey = null,
    originContext = null,
    onReturnToOriginCase,
  } = props;

  const { locale } = useI18n();
  const dateFmt = localeInfo(locale).format;

  const allLaunches = overview.launches;

  // Derive dynamic Quick Pairs strictly from real project launches (never hardcoded launch IDs!)
  const quickPairs = useMemo(() => {
    const pairs: Array<{
      id: string;
      label: string;
      baseId: number;
      candId: number;
      switchScopeId?: string;
    }> = [];

    const scopeQual = allLaunches.filter((l) => l.scopeId === activeScope.id && l.qualified);
    if (scopeQual.length >= 2) {
      pairs.push({
        id: 'latest-in-scope',
        label: t('pj.cp.qpLatest', { base: scopeQual[1].launchId, cand: scopeQual[0].launchId }),
        baseId: scopeQual[1].launchId,
        candId: scopeQual[0].launchId,
      });
    }

    const scopeInterrupted = allLaunches.find(
      (l) => l.scopeId === activeScope.id && l.diagnosticKind === 'interrupted',
    );
    if (scopeInterrupted && scopeQual.length >= 1) {
      const refBase =
        scopeQual.find((q) => Date.parse(q.endTime ?? q.startTime) <= Date.parse(scopeInterrupted.endTime ?? scopeInterrupted.startTime)) ??
        scopeQual[0];
      pairs.push({
        id: 'diag-interrupted',
        label: t('pj.cp.qpInterrupted', { base: refBase.launchId, cand: scopeInterrupted.launchId }),
        baseId: refBase.launchId,
        candId: scopeInterrupted.launchId,
      });
    }

    // Equal-rate or older comparable pair in same scope if >=3 qualified runs exist
    if (scopeQual.length >= 3) {
      pairs.push({
        id: 'prior-pair',
        label: t('pj.cp.qpPrior', { base: scopeQual[2].launchId, cand: scopeQual[1].launchId }),
        baseId: scopeQual[2].launchId,
        candId: scopeQual[1].launchId,
      });
    }

    // Cross-scope quick pair explicitly announcing scope switch (FR-04)
    const otherScope = scopes.find((s) => s.id !== activeScope.id && s.qualifiedCount >= 2);
    if (otherScope) {
      const otherQual = allLaunches.filter((l) => l.scopeId === otherScope.id && l.qualified);
      if (otherQual.length >= 2) {
        pairs.push({
          id: `switch:${otherScope.id}`,
          label: t('pj.cp.qpSwitchScope', {
            scope: otherScope.label,
            base: otherQual[1].launchId,
            cand: otherQual[0].launchId,
          }),
          baseId: otherQual[1].launchId,
          candId: otherQual[0].launchId,
          switchScopeId: otherScope.id,
        });
      }
    }

    return pairs;
  }, [allLaunches, activeScope, scopes]);

  const optLabel = (l: ProjectLaunchSummary) => {
    const tag = !l.qualified
      ? l.diagnosticKind === 'interrupted'
        ? ` [${t('pj.diag.interrupted').toUpperCase()}]`
        : l.diagnosticKind === 'debug'
          ? ` [${t('pj.diag.debug').toUpperCase()}]`
          : ` [${t('pj.diag.adhoc').toUpperCase()}]`
      : '';
    return `#${l.launchId} · ${fmtShortDateTime(l.endTime ?? l.startTime, dateFmt)} · ${l.name} (${l.counts.total})${tag}`;
  };

  // Apply shared metadata filters to Compare rows, recomputing 3x3 matrix & exception counts so matrix & table reconcile 100%!
  const scopedStats = useMemo(
    () => computeCompareScopedStats(compareDto, shared, compareState, groupBy, t),
    [compareDto, shared, compareState, groupBy, locale],
  );

  const [diffPage, setDiffPage] = useState(1);
  const [diffPageSize, setDiffPageSize] = useState<PageSizeOption>(50);

  const diffResetKey = `${compareState.baseId ?? 0}|${compareState.candId ?? 0}|${compareState.viewFilter}|${compareState.matrixCell ?? ''}|${compareState.exceptionFilter ?? ''}|${compareState.diffGroupBy}|${groupBy}|${shared.q}|${JSON.stringify(shared.attrs)}`;
  useEffect(() => {
    setDiffPage(1);
  }, [diffResetKey]);

  const pagedDiff = useMemo(() => {
    const flat: Array<{ gName: string; groupTotal: number; row: CompareDiffRow }> = [];
    for (const [gName, rows] of scopedStats.grouped.entries()) {
      for (const row of rows) {
        flat.push({ gName, groupTotal: rows.length, row });
      }
    }
    const slice = paginateSlice(flat, diffPage, diffPageSize);
    const pageGroups: Array<{ gName: string; groupTotal: number; rows: CompareDiffRow[] }> = [];
    for (const entry of slice.items) {
      const last = pageGroups[pageGroups.length - 1];
      if (last && last.gName === entry.gName) {
        last.rows.push(entry.row);
      } else {
        pageGroups.push({ gName: entry.gName, groupTotal: entry.groupTotal, rows: [entry.row] });
      }
    }
    return { ...slice, flat, pageGroups };
  }, [scopedStats.grouped, diffPage, diffPageSize]);

  const diffNavList = useMemo<CaseNavEntry[]>(() => {
    if (!compareDto) return [];
    const baseId = compareDto.baseline.launchId;
    const candId = compareDto.candidate.launchId;
    const out: CaseNavEntry[] = [];
    for (const { row } of pagedDiff.flat) {
      const inspectItem = row.candItems[0] ?? row.baseItems[0];
      if (!inspectItem) continue;
      const inspectLaunch = row.candItems.length > 0 ? candId : baseId;
      out.push({
        launchId: inspectLaunch,
        itemId: inspectItem.itemId,
        baselineId: inspectLaunch === candId ? baseId : null,
        rowDomId: `pj-case-row-cp-${inspectLaunch}-${inspectItem.itemId}`,
        label: row.displayName,
      });
    }
    return out;
  }, [compareDto, pagedDiff.flat]);

  useEffect(() => {
    if (!activeCaseKey || !compareDto) return;
    const idx = pagedDiff.flat.findIndex(({ row }) => {
      const it = row.candItems[0] ?? row.baseItems[0];
      if (!it) return false;
      const lid = row.candItems.length > 0 ? compareDto.candidate.launchId : compareDto.baseline.launchId;
      return `${lid}:${it.itemId}` === activeCaseKey;
    });
    if (idx < 0) return;
    const targetPage = Math.floor(idx / diffPageSize) + 1;
    if (targetPage !== diffPage) setDiffPage(targetPage);
  }, [activeCaseKey, compareDto, pagedDiff.flat, diffPageSize, diffPage]);

  // FR-04: Detect when manually selected Baseline/Candidate scope differs from active Context Ribbon scope.
  const comparisonScopeMismatch = useMemo(() => {
    if (!compareDto) return null;
    const bDiff = compareDto.baseline.scopeId !== activeScope.id;
    const cDiff = compareDto.candidate.scopeId !== activeScope.id;
    if (!bDiff && !cDiff) return null;
    const bScope = scopes.find((s) => s.id === compareDto.baseline.scopeId)?.label ?? compareDto.baseline.scopeId;
    const cScope = scopes.find((s) => s.id === compareDto.candidate.scopeId)?.label ?? compareDto.candidate.scopeId;
    return {
      bScope,
      cScope,
      samePairScope: compareDto.baseline.scopeId === compareDto.candidate.scopeId,
      targetScopeId: compareDto.candidate.scopeId,
    };
  }, [compareDto, activeScope, scopes]);

  const activeDimLabel = useMemo(() => {
    if (groupBy === '__SUITE__') return t('pj.dim.suite');
    return compareDto?.dimensions.find((d) => d.key === groupBy)?.label ?? groupBy;
  }, [compareDto, groupBy]);

  const sharedActive = hasActiveSharedFilters(shared);
  const activeSharedTokens = useMemo(() => {
    const dimLabels: Record<string, string> = { __SUITE__: t('pj.dim.suite') };
    for (const d of compareDto?.dimensions ?? []) dimLabels[d.key] = d.label;
    return describeSharedFilters(shared, dimLabels, t('pj.unattributed'));
  }, [shared, compareDto]);

  const renderSideItems = (
    items: LeafTestItem[],
    runId: number,
    missingLabel: string,
    isUnobserved: boolean,
  ) => {
    if (items.length === 0) {
      return <span className={`pj-pill ${isUnobserved ? 'unobserved' : 'absent'}`}>{missingLabel}</span>;
    }
    const renderOne = (it: LeafTestItem, showParams: boolean) => {
      const stCls =
        it.status === 'PASSED'
          ? 'passed'
          : it.status === 'FAILED'
            ? 'failed'
            : it.status === 'INTERRUPTED'
              ? 'interrupted'
              : 'skipped';
      const url = testItemUrl(
        overview.rpBaseUrl,
        overview.rpVersion,
        overview.project,
        runId,
        it.itemId,
        it.pathItemIds,
      );
      return (
        <div key={it.itemId} className="pj-side-cell" onClick={(e) => e.stopPropagation()}>
          {showParams && (
            <span className="mono pj-muted" style={{ fontSize: 10.5 }}>
              {it.paramsLabel ? `[${it.paramsLabel}]` : `#${it.itemId}`}
            </span>
          )}
          <span className={`pj-pill ${stCls}`}>{formatLeafStatus(it.status, t)}</span>
          {it.defect && (
            <span className={`pj-def-tag ${it.defect.typeRef}`} title={it.defect.longName}>
              {it.defect.shortName}
            </span>
          )}
          <span className="mono pj-muted num">{fmtDurationMs(it.finalDurationMs)}</span>
          <ExternalLink className="pj-rp-mini" href={url} title={t('pj.common.openInRp')}>
            #{runId}
          </ExternalLink>
        </div>
      );
    };

    if (items.length > 1) {
      return <div className="pj-dup-stack">{items.map((it) => renderOne(it, true))}</div>;
    }
    return renderOne(items[0], false);
  };

  const renderTmCell = (bSt: 'PASSED' | 'FAILED' | 'SKIPPED', cSt: 'PASSED' | 'FAILED' | 'SKIPPED', cls: string) => {
    const cnt = scopedStats.matrix[bSt][cSt];
    const key = `${bSt}->${cSt}`;
    const active = compareState.matrixCell === key;
    const microLabel =
      cls === 'regress'
        ? t('pj.cp.cellRegression')
        : cls === 'recover'
          ? t('pj.cp.cellRecovered')
          : cls === 'persist'
            ? t('pj.cp.cellPersistent')
            : cls === 'skipchg'
              ? t('pj.cp.cellSkipShift')
              : t('pj.cp.cellStable');
    const baseWord = t(`pj.status.${bSt.toLowerCase()}`);
    const candWord = t(`pj.status.${cSt.toLowerCase()}`);
    const aria = t('pj.cp.cellAria', { base: baseWord, cand: candWord, n: cnt });
    return (
      <button
        type="button"
        className={`pj-tm-cell num ${cnt === 0 ? 'zero' : cls}`}
        aria-pressed={active}
        aria-label={aria}
        disabled={cnt === 0 && !active}
        title={`${formatLeafStatus(bSt, t)} → ${formatLeafStatus(cSt, t)}: ${cnt} (${microLabel})`}
        onClick={() =>
          onCompareStateChange({
            matrixCell: active ? null : key,
            exceptionFilter: null,
          })
        }
      >
        <span className="pj-tm-cell-val">{fmtCount(cnt)}</span>
        {cnt > 0 && <span className="pj-tm-cell-sub">{microLabel}</span>}
      </button>
    );
  };

  const renderExcRow = (
    catKey: keyof CompareExceptionCounts,
    markCls: string,
    label: string,
    count: number,
  ) => {
    const active = compareState.exceptionFilter === catKey;
    return (
      <button
        type="button"
        className={`pj-exc-row${count === 0 && !active ? ' zero' : ''}`}
        data-exc-category={catKey}
        aria-pressed={active}
        disabled={count === 0 && !active}
        onClick={() =>
          onCompareStateChange({
            exceptionFilter: active ? null : catKey,
            matrixCell: null,
          })
        }
      >
        <span className="pj-exc-row-left">
          <i className={`pj-mark ${markCls}`} />
          <span>{label}</span>
        </span>
        <b className="num">{fmtCount(count)}</b>
      </button>
    );
  };

  const activeFilterLabel = compareState.matrixCell
    ? `${t('pj.cp.filterTransition')}: ${compareState.matrixCell
        .split('->')
        .map((s) => formatLeafStatus(s, t))
        .join(' → ')}`
    : compareState.exceptionFilter
      ? `${t('pj.cp.filterException')}: ${t(`pj.cp.exc.${compareState.exceptionFilter}`)}`
      : null;

  const localizedEligibility = compareDto ? formatCompareEligibility(compareDto, t) : null;
  const activeOrigin =
    originContext &&
    compareState.baseId === originContext.baseId &&
    compareState.candId === originContext.candId
      ? originContext
      : null;

  return (
    <div>
      {activeOrigin && onReturnToOriginCase && (
        <div className="pj-anchor-banner pj-compare-origin-banner" role="status" data-testid="compare-origin-banner">
          <div className="pj-anchor-banner-left">
            <span>
              {t('pj.case.compareOriginBanner', {
                baseId: activeOrigin.baseId,
                candId: activeOrigin.candId,
                label: activeOrigin.originCase.label ?? `#${activeOrigin.originCase.itemId}`,
              })}
            </span>
          </div>
          <button
            type="button"
            className="btn btn--sm btn--primary"
            data-testid="compare-return-to-case"
            onClick={onReturnToOriginCase}
          >
            ← {t('pj.case.returnFromCompare')}
          </button>
        </div>
      )}
      {/* 1. Baseline & Candidate Selector + Quick Pairs */}
      <section className="pj-compare-picker" aria-label={t('pj.cp.pickerAria')}>
        <div className="pj-pick-slot">
          <span className="pj-pin b">B</span>
          <span className="pj-ctx-label">{t('pj.tl.baseline')}</span>
          <select
            aria-label={t('pj.cp.baseSelectAria')}
            value={compareState.baseId ?? ''}
            onChange={(e) => {
              const id = Number(e.target.value);
              if (id > 0) onCompareStateChange({ baseId: id, matrixCell: null, exceptionFilter: null });
            }}
          >
            {!compareState.baseId && <option value="">{t('pj.cp.selectBaseline')}</option>}
            {allLaunches.map((l) => (
              <option key={l.launchId} value={l.launchId}>
                {optLabel(l)}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          className="pj-swap-btn"
          title={t('pj.cp.swapTitle')}
          aria-label={t('pj.cp.swapTitle')}
          disabled={!compareState.baseId || !compareState.candId}
          onClick={() =>
            compareState.baseId &&
            compareState.candId &&
            onCompareStateChange({
              baseId: compareState.candId,
              candId: compareState.baseId,
              matrixCell: null,
              exceptionFilter: null,
            })
          }
        >
          ⇄
        </button>

        <div className="pj-pick-slot">
          <span className="pj-pin c">A</span>
          <span className="pj-ctx-label">{t('pj.cp.candidate')}</span>
          <select
            aria-label={t('pj.cp.candSelectAria')}
            value={compareState.candId ?? ''}
            onChange={(e) => {
              const id = Number(e.target.value);
              if (id > 0) onCompareStateChange({ candId: id, matrixCell: null, exceptionFilter: null });
            }}
          >
            {!compareState.candId && <option value="">{t('pj.cp.selectCandidate')}</option>}
            {allLaunches.map((l) => (
              <option key={l.launchId} value={l.launchId}>
                {optLabel(l)}
              </option>
            ))}
          </select>
        </div>

        {quickPairs.length > 0 && (
          <div style={{ marginLeft: 'auto', display: 'flex', gap: 5, flexWrap: 'wrap', alignItems: 'center' }}>
            <span className="pj-ctx-label" style={{ marginRight: 2 }}>
              {t('pj.cp.quickPairs')}
            </span>
            {quickPairs.map((qp) => (
              <button
                key={qp.id}
                type="button"
                className="btn btn--sm"
                onClick={() => onSelectPairWithScope(qp.baseId, qp.candId, qp.switchScopeId)}
              >
                {qp.label}
              </button>
            ))}
          </div>
        )}
      </section>

      {/* FR-04: Explicit Comparison-Specific Scope Disclosure when pair differs from Context Ribbon scope */}
      {comparisonScopeMismatch && (
        <div className="pj-notice info" role="status">
          <span>
            {t('pj.cp.scopeMismatchNotice', {
              baseScope: comparisonScopeMismatch.bScope,
              candScope: comparisonScopeMismatch.cScope,
              activeScope: activeScope.label,
            })}
          </span>
          {comparisonScopeMismatch.samePairScope && (
            <button
              type="button"
              className="btn btn--sm"
              onClick={() =>
                compareState.baseId &&
                compareState.candId &&
                onSelectPairWithScope(compareState.baseId, compareState.candId, comparisonScopeMismatch.targetScopeId)
              }
            >
              {t('pj.cp.syncGlobalScope')}
            </button>
          )}
        </div>
      )}

      {error && (
        <div className="pj-notice danger" role="alert">
          <span>{error}</span>
          <button type="button" className="btn btn--sm" onClick={onRetry}>
            {t('error.retry')}
          </button>
        </div>
      )}

      {loading && !compareDto ? (
        <section className="pj-panel" aria-busy="true" aria-label={t('loading')}>
          <div className="pj-skel-rows">
            {Array.from({ length: 8 }, (_, i) => (
              <div key={i} className="pj-skel pj-skel-row" />
            ))}
          </div>
        </section>
      ) : !compareDto ? (
        <section className="pj-panel" style={{ padding: 24 }}>
          <p className="pj-muted">{t('pj.cp.selectTwoHint')}</p>
        </section>
      ) : (
        <>
          {compareDto.warnings.length > 0 && (
            <div className="pj-notice danger" role="alert">
              <span>{compareDto.warnings.join(' · ')}</span>
            </div>
          )}

          {/* 2. Side-by-Side Independent Assessments (Aggregate Eligibility vs Native testCaseId Confidence) */}
          <section className="pj-compare-assessments" aria-label={t('pj.cp.assessmentsAria')}>
            <div className={`pj-elig-pane ${compareDto.eligibility.status}`} role="status">
              <div>
                <span className="pj-eyebrow muted">{t('pj.cp.aggEligibility')}</span>
                <div className="pj-elig-title" style={{ marginTop: 2 }}>
                  <span>{localizedEligibility?.title ?? compareDto.eligibility.title}</span>
                </div>
                <p className="pj-elig-meta">{localizedEligibility?.reason ?? compareDto.eligibility.reason}</p>
              </div>
              <div className="pj-elig-kpi num">
                {compareDto.eligibility.allowOfficialDelta ? (
                  <>
                    <strong
                      className={
                        (compareDto.eligibility.officialDeltaPp ?? 0) < -0.05
                          ? 'pj-neg'
                          : (compareDto.eligibility.officialDeltaPp ?? 0) > 0.05
                            ? 'pj-pos'
                            : ''
                      }
                    >
                      {fmtDeltaSafe(compareDto.eligibility.officialDeltaPp)}
                    </strong>
                    <span>
                      {fmtRateSafe(compareDto.baseline.passRate)} → {fmtRateSafe(compareDto.candidate.passRate)}
                    </span>
                  </>
                ) : (
                  <>
                    <strong style={{ fontSize: 14 }}>{t('pj.cp.officialDeltaWithheld')}</strong>
                    <span>
                      {compareDto.eligibility.status === 'low'
                        ? `${fmtRateSafe(compareDto.baseline.passRate)} · ${fmtRateSafe(compareDto.candidate.passRate)}`
                        : t('pj.cp.diagnosticOnly')}
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="pj-recon-pane" data-testid="compare-confidence-pane">
              <div className="pj-eyebrow-row">
                <span className="pj-eyebrow muted">{t('pj.cp.compareConfidence')}</span>
                <span className="pj-scope-tag" data-testid="compare-pair-scope-tag">
                  {t('pj.cp.pairUnfiltered')}
                </span>
              </div>
              <div className="pj-recon-lead num">
                <strong>{t('pj.cp.uniqueMatchesCount', { n: fmtCount(compareDto.confidence.uniqueMatchedCount) })}</strong>
                <span className="pj-muted" style={{ fontSize: 11.5 }}>
                  {t('pj.cp.sideTotals', {
                    base: fmtCount(compareDto.baseline.counts.total),
                    cand: fmtCount(compareDto.candidate.counts.total),
                  })}
                </span>
              </div>
              <p className="pj-sig-detail">
                {t('pj.cp.matchRuleNote')}
                {compareDto.confidence.ambiguousGroupCount > 0 && (
                  <>
                    {' '}
                    <b className="pj-warn">
                      {t('pj.cp.ambigSummary', {
                        groups: compareDto.confidence.ambiguousGroupCount,
                        cand: compareDto.confidence.ambiguousCandRecords,
                      })}
                    </b>
                  </>
                )}
                {(compareDto.confidence.missingIdentityBase > 0 || compareDto.confidence.missingIdentityCand > 0) && (
                  <>
                    {' '}
                    {t('pj.cp.missingIdSummary', {
                      cand: compareDto.confidence.missingIdentityCand,
                      hashDiag: compareDto.confidence.hashOnlyDiagnosticPairs,
                    })}
                  </>
                )}
                {compareDto.confidence.hashCollisionPairsSeparated > 0 && (
                  <>
                    {' '}
                    {t('pj.cp.hashCollSeparated', { n: compareDto.confidence.hashCollisionPairsSeparated })}
                  </>
                )}
              </p>
            </div>
          </section>

          {/* 3. B2 Result Transition Matrix + Outside-Matched-Matrix Exceptions + Changes-First Diff Table */}
          <section className="pj-panel" aria-label={t('pj.cp.matrixDiffAria')}>
            <div className="pj-transition-strip">
              <div className="pj-tm-pane" data-testid="compare-transition-pane">
                <div className="pj-tm-head">
                  <div className="pj-tm-title-group">
                    <h3>
                      {t('pj.cp.transitionsTitle')}{' '}
                      <span className="pj-muted num" style={{ fontWeight: 450 }} data-testid="compare-matrix-count">
                        {sharedActive
                          ? t('pj.cp.matrixFilteredOf', {
                              scoped: fmtCount(scopedStats.scopedUniqueMatched),
                              total: fmtCount(compareDto.confidence.uniqueMatchedCount),
                            })
                          : t('pj.cp.matrixExactMatches', { n: fmtCount(scopedStats.scopedUniqueMatched) })}
                      </span>
                    </h3>
                    {sharedActive && (
                      <div className="pj-tm-filter-context" data-testid="compare-matrix-filter-context">
                        <span className="pj-scope-tag filtered">{t('pj.cp.matrixFilteredLabel')}</span>
                        <span className="pj-muted">{activeSharedTokens.join(' · ')}</span>
                        {scopedStats.hiddenByShared > 0 && (
                          <span className="pj-muted num">
                            ({t('pj.cp.hiddenByShared', { n: fmtCount(scopedStats.hiddenByShared) })})
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                  <span>
                    {compareState.matrixCell ? (
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => onCompareStateChange({ matrixCell: null, exceptionFilter: null })}
                      >
                        {t('pj.cp.clearMatrixFilter')}
                      </button>
                    ) : (
                      t('pj.cp.selectCellHint')
                    )}
                  </span>
                </div>

                <div className="pj-tm-grid" role="grid" aria-label={t('pj.cp.matrixAria')}>
                  <div className="pj-tm-col-hdr" style={{ textAlign: 'left' }}>
                    {t('pj.cp.baseAxis')}
                  </div>
                  <div className="pj-tm-col-hdr">{t('pj.cp.candPassed')}</div>
                  <div className="pj-tm-col-hdr">{t('pj.cp.candFailed')}</div>
                  <div className="pj-tm-col-hdr">{t('pj.cp.candSkipped')}</div>

                  <div className="pj-tm-row-hdr">{t('pj.status.passed')}</div>
                  {renderTmCell('PASSED', 'PASSED', 'diag')}
                  {renderTmCell('PASSED', 'FAILED', 'regress')}
                  {renderTmCell('PASSED', 'SKIPPED', 'skipchg')}

                  <div className="pj-tm-row-hdr">{t('pj.status.failed')}</div>
                  {renderTmCell('FAILED', 'PASSED', 'recover')}
                  {renderTmCell('FAILED', 'FAILED', 'persist')}
                  {renderTmCell('FAILED', 'SKIPPED', 'skipchg')}

                  <div className="pj-tm-row-hdr">{t('pj.status.skipped')}</div>
                  {renderTmCell('SKIPPED', 'PASSED', 'skipchg')}
                  {renderTmCell('SKIPPED', 'FAILED', 'regress')}
                  {renderTmCell('SKIPPED', 'SKIPPED', 'diag')}
                </div>
              </div>

              <div className="pj-tm-pane">
                <div className="pj-tm-head">
                  <h3>{t('pj.cp.outsideMatrixTitle')}</h3>
                  <span>
                    {compareState.exceptionFilter ? (
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => onCompareStateChange({ matrixCell: null, exceptionFilter: null })}
                      >
                        {t('pj.common.clear')}
                      </button>
                    ) : (
                      t('pj.cp.excludedFromMatrix')
                    )}
                  </span>
                </div>

                <div className="pj-exc-list">
                  {((compareDto.confidence.interruptedOutcomeCount ?? 0) > 0 ||
                    scopedStats.exc.interrupted_outcome > 0 ||
                    compareDto.eligibility.isIncompleteCandidate ||
                    compareDto.eligibility.isIncompleteBaseline ||
                    compareState.exceptionFilter === 'interrupted_outcome') &&
                    renderExcRow(
                      'interrupted_outcome',
                      'interrupted',
                      t('pj.cp.exc.interrupted_outcome'),
                      scopedStats.exc.interrupted_outcome,
                    )}
                  {renderExcRow('candidate_only', 'counted', t('pj.cp.exc.candidate_only'), scopedStats.exc.candidate_only)}
                  {compareDto.eligibility.isIncompleteCandidate
                    ? renderExcRow(
                        'unobserved_incomplete',
                        'incomplete',
                        t('pj.cp.exc.unobserved_incomplete'),
                        scopedStats.exc.unobserved_incomplete,
                      )
                    : renderExcRow('baseline_only', 'absent', t('pj.cp.exc.baseline_only'), scopedStats.exc.baseline_only)}
                  {renderExcRow(
                    'missing_identity',
                    'missing-id',
                    t('pj.cp.exc.missing_identity'),
                    scopedStats.exc.missing_identity,
                  )}
                  {renderExcRow('ambiguous', 'ambiguous', t('pj.cp.exc.ambiguous'), scopedStats.exc.ambiguous)}
                </div>
              </div>
            </div>

            <div className="pj-table-toolbar">
              <div className="pj-tb-left">
                <div className="pj-seg" role="group" aria-label={t('pj.cp.diffViewAria')}>
                  <button
                    type="button"
                    aria-pressed={!scopedStats.hasMatrixOrExc && compareState.viewFilter === 'changes'}
                    onClick={() => onCompareStateChange({ viewFilter: 'changes', matrixCell: null, exceptionFilter: null })}
                  >
                    {t('pj.cp.viewChanges', { n: fmtCount(scopedStats.changesCount) })}
                  </button>
                  <button
                    type="button"
                    aria-pressed={!scopedStats.hasMatrixOrExc && compareState.viewFilter === 'unchanged'}
                    onClick={() => onCompareStateChange({ viewFilter: 'unchanged', matrixCell: null, exceptionFilter: null })}
                  >
                    {t('pj.cp.viewUnchanged', { n: fmtCount(scopedStats.unchangedCount) })}
                  </button>
                  <button
                    type="button"
                    aria-pressed={!scopedStats.hasMatrixOrExc && compareState.viewFilter === 'all'}
                    onClick={() => onCompareStateChange({ viewFilter: 'all', matrixCell: null, exceptionFilter: null })}
                  >
                    {t('pj.cp.viewAll', { n: fmtCount(scopedStats.scopedRows.length) })}
                  </button>
                </div>

                {activeFilterLabel && (
                  <>
                    <button
                      type="button"
                      className="pj-chip"
                      onClick={() => onCompareStateChange({ matrixCell: null, exceptionFilter: null })}
                    >
                      <span>{activeFilterLabel}</span>
                      <Icon name="close" size={10} />
                    </button>
                    <span className="pj-muted num" style={{ fontSize: 11.5 }} data-testid="compare-selected-match-count">
                      {t('pj.cp.selectedMatchCount', { n: fmtCount(scopedStats.visibleRows.length) })}
                    </span>
                  </>
                )}

                {scopedStats.hiddenByShared > 0 && !sharedActive && (
                  <span className="pj-muted" style={{ fontSize: 11.5 }}>
                    ({t('pj.cp.hiddenByShared', { n: fmtCount(scopedStats.hiddenByShared) })})
                  </span>
                )}
              </div>

              <div className="pj-tb-right">
                <div className="pj-seg" role="group" aria-label={t('pj.cp.diffGroupAria')}>
                  <button
                    type="button"
                    aria-pressed={compareState.diffGroupBy === 'category'}
                    onClick={() => onCompareStateChange({ diffGroupBy: 'category' })}
                  >
                    {t('pj.cp.groupByTransition')}
                  </button>
                  <button
                    type="button"
                    aria-pressed={compareState.diffGroupBy === 'attribute'}
                    onClick={() => onCompareStateChange({ diffGroupBy: 'attribute' })}
                  >
                    {t('pj.cp.groupByDim', { dim: activeDimLabel })}
                  </button>
                </div>
              </div>
            </div>

            <div className="pj-table-scroll">
              <table className="pj-data-table" data-testid="compare-diff-table">
                <thead>
                  <tr>
                    <th>{t('pj.cp.colScenarioBasis')}</th>
                    <th>{activeDimLabel}</th>
                    <th>
                      {t('pj.tl.baseline')} #{compareDto.baseline.launchId}
                    </th>
                    <th className="num-col">{t('pj.cp.colDurDelta')}</th>
                    <th>
                      {t('pj.cp.candidate')} #{compareDto.candidate.launchId}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {pagedDiff.pageGroups.length > 0 ? (
                    pagedDiff.pageGroups.map((grp) => (
                      <Fragment key={`grp:${grp.gName}`}>
                        <tr className="pj-diff-group-row">
                          <th colSpan={5}>
                            {grp.gName} · {fmtCount(grp.groupTotal)}
                          </th>
                        </tr>
                        {grp.rows.map((r) => {
                          const dimDisp =
                            groupBy === '__SUITE__'
                              ? r.suitePath || t('pj.unattributed')
                              : r.attributes[groupBy]?.join(', ') || t('pj.unattributed');
                          const candMissingLbl =
                            r.category === 'unobserved_incomplete' ? t('pj.cp.notObserved') : t('pj.cp.absent');

                          const inspectItem = r.candItems[0] ?? r.baseItems[0];
                          const inspectLaunch = r.candItems.length > 0 ? compareDto.candidate.launchId : compareDto.baseline.launchId;
                          const rowDomId = inspectItem ? `pj-case-row-cp-${inspectLaunch}-${inspectItem.itemId}` : undefined;
                          const isOriginRow = Boolean(
                            activeOrigin &&
                              (r.candItems.some((it) => it.itemId === activeOrigin.originCase.itemId) ||
                                r.baseItems.some((it) => it.itemId === activeOrigin.originCase.itemId) ||
                                (activeOrigin.originCase.testCaseId && r.testCaseId === activeOrigin.originCase.testCaseId)),
                          );
                          const isInspecting = Boolean(
                            (inspectItem && activeCaseKey === `${inspectLaunch}:${inspectItem.itemId}`) || isOriginRow,
                          );

                          return (
                            <tr
                              key={r.rowId}
                              className={`clickable${isInspecting ? ' is-inspecting' : ''}${isOriginRow ? ' is-origin-highlight' : ''}`}
                              data-origin-case={isOriginRow ? 'true' : undefined}
                              id={rowDomId}
                              data-case-row-key={inspectItem ? `${inspectLaunch}:${inspectItem.itemId}` : undefined}
                              tabIndex={0}
                              onClick={() =>
                                onOpenDiffCase(r, compareDto.baseline.launchId, compareDto.candidate.launchId, {
                                  navList: diffNavList,
                                  rowDomId,
                                })
                              }
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  onOpenDiffCase(r, compareDto.baseline.launchId, compareDto.candidate.launchId, {
                                    navList: diffNavList,
                                    rowDomId,
                                  });
                                }
                              }}
                            >
                              <td>
                                <div className="pj-case-display">
                                  {r.displayName}{' '}
                                  {r.category === 'ambiguous' && (
                                    <span className="pj-pill ambiguous">
                                      {t('pj.cp.badgeAmbig', { n: r.candItems.length || r.baseItems.length })}
                                    </span>
                                  )}
                                  {r.category === 'missing_identity' && (
                                    <span className="pj-pill missing_identity">
                                      {r.hashOnlyDiagnostic ? t('pj.cp.badgeHashDiag') : t('pj.cp.badgeMissingId')}
                                    </span>
                                  )}
                                  {r.category === 'candidate_only' && (
                                    <span className="pj-pill candidate_only">{t('pj.lc.candidate_only')}</span>
                                  )}
                                  {r.category === 'interrupted_outcome' && (
                                    <span className="pj-pill interrupted">{t('pj.cp.badgeInterrupted')}</span>
                                  )}
                                  {r.category === 'unobserved_incomplete' && (
                                    <span className="pj-pill unobserved">{t('pj.cp.notObserved')}</span>
                                  )}
                                </div>
                                <div className="pj-case-title">
                                  {hasDistinctRawName(r.displayName, r.name)
                                    ? `${r.name} · ${formatCompareMatchBasis(r, compareDto, t)}`
                                    : formatCompareMatchBasis(r, compareDto, t)}
                                </div>
                              </td>
                              <td>{dimDisp}</td>
                              <td>
                                {renderSideItems(r.baseItems, compareDto.baseline.launchId, t('pj.cp.absent'), false)}
                              </td>
                              <td className="num-col mono num">
                                {r.durDeltaWithheld ? (
                                  <span className="pj-muted" title={t('pj.cp.deltaWithheldTip')}>
                                    {t('pj.cp.withheld')}
                                  </span>
                                ) : (
                                  <span className={r.durDeltaMs !== null && r.durDeltaMs >= 2000 ? 'pj-warn' : 'pj-muted'}>
                                    {fmtSignedDurationMs(r.durDeltaMs)}
                                  </span>
                                )}
                              </td>
                              <td>
                                {renderSideItems(
                                  r.candItems,
                                  compareDto.candidate.launchId,
                                  candMissingLbl,
                                  r.category === 'unobserved_incomplete',
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </Fragment>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={5} style={{ textAlign: 'center', padding: 24, color: 'var(--ink-2)' }}>
                        {t('pj.cp.emptyDiff')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {pagedDiff.totalItems > 25 && (
              <TablePagination
                page={pagedDiff.page}
                pageSize={diffPageSize}
                totalItems={pagedDiff.totalItems}
                totalPages={pagedDiff.totalPages}
                startIndex={pagedDiff.startIndex}
                endIndex={pagedDiff.endIndex}
                onPageChange={setDiffPage}
                onPageSizeChange={(sz) => {
                  setDiffPageSize(sz);
                  setDiffPage(1);
                }}
                testId="compare-pagination"
              />
            )}

            <div className="pj-panel-foot">
              <span>{t('pj.cp.footPolicy')}</span>
              <span style={{ display: 'inline-flex', gap: 10 }}>
                <ExternalLink
                  className="run-link"
                  href={launchUrl(overview.rpBaseUrl, overview.rpVersion, overview.project, compareDto.baseline.launchId)}
                >
                  {t('pj.cp.openLaunchRp', { id: compareDto.baseline.launchId })}
                </ExternalLink>
                <ExternalLink
                  className="run-link"
                  href={launchUrl(overview.rpBaseUrl, overview.rpVersion, overview.project, compareDto.candidate.launchId)}
                >
                  {t('pj.cp.openLaunchRp', { id: compareDto.candidate.launchId })}
                </ExternalLink>
              </span>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
