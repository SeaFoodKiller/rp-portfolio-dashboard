/**
 * Round 2 Patch — Comprehensive Frontend Regression & UX Automated Test Suite.
 *
 * Covers:
 * - Defect 1 (F2, F3): CompareWorkspace interrupted_outcome category, unfiltered & shared-filtered
 *   reconciliation totals (10 + 2 + 8 = 20), never mislabeled persistent failure, official delta withheld.
 * - Defect 2 (J5, N1): EvidenceInspector & formatLogTimestamp across time zones (UTC, Asia/Shanghai,
 *   America/New_York, Asia/Kolkata), midnight date rollovers in both directions, missing/empty/unparseable
 *   timestamps, UTC hover title, and identical displayed vs copied text.
 * - Defect 3 (F1, J1): OverviewWorkspace & buildDiagnosticTrack crowded missing-date grouping,
 *   non-overlapping HTML diagnostic tray, and full date/run inspectability.
 * - UX 1: Logs, error summary, and native RP link above run history; default recent 10 runs with
 *   expandable full history and preserved baseline comparison selection.
 * - UX 2: Previous/Next & J/K drawer navigation, boundary indicators, editable-target guard,
 *   and stale/out-of-order response rejection (`isMatchingEvidenceResponse`).
 * - UX 3: Portfolio "Investigate N uninvestigated failures" link (project + stream + anchor + TI),
 *   Overview retention, and fail-closed unavailable-anchor validation (never silently switching runs).
 * - UX 4: Portfolio return state capture/restore across in-app Portfolio link & browser Back
 *   without leaking state across projects.
 * - UX 5: "Not counted" table-only filter invariance on global metrics, shared-zero change bars,
 *   explicit 0.0 for unchanged results vs distinct patterns for overdue, interrupted, no valid run,
 *   unavailable, and no baseline.
 */
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import type {
  CompareDiffRow,
  CompareDto,
  CompareRowCategory,
  EvidenceHistoryEntry,
  ItemEvidenceDto,
  LaunchReconciliationCheck,
  LeafTestItem,
  ProjectLaunchSummary,
  ProjectOverviewDto,
  ProjectScopeOption,
  ReportingGapInfo,
} from '../domain/projectTypes';
import type { PortfolioSnapshot, StreamConfig, StreamSnapshot } from '../domain/types';
import { applyFilters, EXCLUSIONS, summarize } from '../domain/portfolio';
import { countProjects, signalCounts, summarizeProjects } from '../domain/projects';
import { activateLocale, type AppLocale } from '../i18n/intl';
import { I18nProvider } from '../i18n/provider';
import {
  classifyStreamChangeCell,
  computeChangeAxisMaxPp,
  PortfolioMatrix,
} from '../components/overview';
import { ManagementAttention } from '../components/portfolio';
import { ProjectPanel } from '../components/ProjectPanel';
import { OverviewView } from '../views/OverviewView';
import { CompareWorkspace, computeCompareScopedStats } from '../project/components/CompareWorkspace';
import {
  DEFAULT_VISIBLE_HISTORY_RUNS,
  EvidenceInspector,
  isEditableKeyTarget,
  isMatchingEvidenceResponse,
  selectRecentHistoryEntries,
  type CaseNavEntry,
} from '../project/components/EvidenceInspector';
import { OverviewWorkspace } from '../project/components/OverviewWorkspace';
import { buildDiagnosticTrack } from '../project/diagnosticTrack';
import { formatEvidenceLogsText, formatLogTimestamp } from '../project/searchLogic';
import {
  DEFAULT_VIEW_PREFS,
  EMPTY_COMPARE_LOCAL,
  parseDefectParam,
  resolveDefectFiltersForOverview,
  serializeContextParams,
  validateRequestedAnchor,
  type SharedFilters,
} from '../project/state';
import {
  PORTFOLIO_RETURN_STORAGE_KEY,
  armPortfolioReturnRestore,
  bindCurrentRoutePortfolioReturn,
  capturePortfolioReturnState,
  clearPortfolioReturnState,
  consumePortfolioReturnRestore,
  getActivePortfolioReturn,
  getPortfolioReturnHref,
  normalizePortfolioHash,
  peekPendingPortfolioReturnRestore,
  propagatePortfolioReturnNavigation,
  shouldCaptureNavigationClick,
  uninvestigatedFailuresTarget,
  type HistoryAdapter,
} from '../state/portfolioReturn';
import { filtersFromParams } from '../state/route';

const RP_UI = 'http://rp-test.local/ui/';
const NOW = new Date('2026-12-13T16:10:00.000Z');

function renderHtml(el: ReactElement, locale: AppLocale = 'en'): string {
  activateLocale(locale);
  return renderToStaticMarkup(createElement(I18nProvider, { children: el }));
}

function makeLaunch(overrides: Partial<ProjectLaunchSummary> & { launchId: number }): ProjectLaunchSummary {
  const passed = overrides.counts?.passed ?? 20;
  const failed = overrides.counts?.failed ?? 0;
  const skipped = overrides.counts?.skipped ?? 0;
  const other = overrides.counts?.other ?? 0;
  const total = overrides.counts?.total ?? passed + failed + skipped + other;
  return {
    launchId: overrides.launchId,
    uuid: `u-${overrides.launchId}`,
    name: overrides.name ?? 'fix-gateway-conformance-uat',
    number: overrides.number ?? 1,
    status: overrides.status ?? (failed > 0 ? 'FAILED' : 'PASSED'),
    mode: 'DEFAULT',
    startTime: overrides.startTime ?? '2026-12-13T15:30:00.000Z',
    endTime: overrides.endTime ?? '2026-12-13T15:45:00.000Z',
    wallClockDurationMs: 900_000,
    hasRetries: false,
    rerun: false,
    attributes: [],
    env: 'uat',
    runType: 'regression',
    declaredScope: 'full',
    streamAttr: 'fix-gateway-conformance',
    build: '2026.12.13',
    counts: { passed, failed, skipped, other, total },
    passRate: overrides.passRate !== undefined ? overrides.passRate : total > 0 ? passed / total : null,
    nativeDefects: { to_investigate: failed, product_bug: 0, automation_bug: 0, system_issue: 0, no_defect: 0 },
    qualified: overrides.qualified ?? true,
    diagnosticKind: overrides.diagnosticKind ?? null,
    excludedReason: overrides.excludedReason ?? null,
    scopeId: overrides.scopeId ?? 'stream:fix-gateway-conformance-uat',
    streamId: overrides.streamId ?? 'fix-gateway-conformance-uat',
  };
}

function makeLeafItem(
  overrides: Partial<LeafTestItem> & { itemId: number; launchId: number },
): LeafTestItem {
  return {
    uuid: `leaf-${overrides.itemId}`,
    name: overrides.name ?? `Scenario ${overrides.itemId}`,
    displayName: overrides.displayName ?? overrides.name ?? `Scenario ${overrides.itemId}`,
    type: 'STEP',
    status: overrides.status ?? 'PASSED',
    testCaseId: overrides.testCaseId ?? `tc-${overrides.itemId}`,
    testCaseHash: overrides.testCaseHash ?? 10000 + overrides.itemId,
    codeRef: overrides.codeRef ?? `com.firm.Spec.case${overrides.itemId}`,
    parameters: [],
    paramsLabel: overrides.paramsLabel ?? '',
    pathItemIds: [overrides.itemId],
    suitePath: overrides.suitePath ?? 'Default Suite',
    startTime: overrides.startTime ?? '2026-12-13T15:59:55Z',
    endTime: overrides.endTime ?? '2026-12-13T16:00:08Z',
    finalDurationMs: overrides.finalDurationMs ?? 2000,
    priorAttemptsDurationMs: 0,
    cumulativeDurationMs: overrides.cumulativeDurationMs ?? 2000,
    retryOverheadMs: 0,
    attemptCount: 1,
    hasRetries: false,
    firstAttemptStatus: overrides.status ?? 'PASSED',
    retryRecovered: false,
    retryExhausted: false,
    retries: [],
    attributes: overrides.attributes ?? { component: ['monte-carlo'] },
    tags: [],
    defect: overrides.defect ?? null,
    autoTiSuppressed: false,
    launchCardinality: 1,
    isAmbiguousInLaunch: false,
    ...overrides,
  };
}

function makeOverview(launches: ProjectLaunchSummary[], gaps: ReportingGapInfo[] = []): ProjectOverviewDto {
  const scopeId = launches[0]?.scopeId ?? 'stream:fix-gateway-conformance-uat';
  const scope: ProjectScopeOption = {
    id: scopeId,
    kind: 'governed',
    label: 'FIX gateway conformance (UAT)',
    streamId: scopeId.replace(/^stream:/, ''),
    env: 'UAT',
    runType: 'regression',
    declaredScope: 'full',
    cadenceConfigured: true,
    cadenceMinutes: 1440,
    graceMinutes: 120,
    criticalPassRate: 0.9,
    attentionDropPp: 5,
    scopeTolerance: 0.1,
    launchCount: launches.length,
    qualifiedCount: launches.filter((l) => l.qualified).length,
    heterogeneous: false,
  };
  return {
    collectedAt: '2026-12-13T16:05:00.000Z',
    rpBaseUrl: RP_UI,
    rpVersion: '5.15.6',
    viewer: {
      login: 'nick',
      displayName: 'Nick',
      assignedProjects: ['trading', 'risk'],
      governedProjects: ['trading', 'risk'],
    },
    project: 'trading',
    governance: {
      configured: true,
      streams: [],
    },
    scopes: [scope],
    defaultScopeId: scopeId,
    launches,
    runningLaunches: [],
    gapsByScope: { [scopeId]: gaps },
    defectSubtypes: {
      ti001: {
        locator: 'ti001',
        typeRef: 'TO_INVESTIGATE',
        longName: 'To Investigate',
        shortName: 'TI',
        color: '#ffb74d',
      },
      pb001: {
        locator: 'pb001',
        typeRef: 'PRODUCT_BUG',
        longName: 'Product Bug',
        shortName: 'PB',
        color: '#e53935',
      },
    },
    scanIncomplete: false,
    totalAvailableLaunches: launches.length,
    warnings: [],
  };
}

function makeCheck(n: number): LaunchReconciliationCheck {
  return {
    paginationComplete: true,
    pagesFetched: 1,
    totalPages: 1,
    distinctLeafCount: n,
    expectedTotal: n,
    leafCounts: { passed: n, failed: 0, skipped: 0, interrupted: 0, other: 0 },
    nativeCounts: { passed: n, failed: 0, skipped: 0, other: 0, total: n },
    interruptedFoldedIntoFailed: 0,
    skippedWithAutoTi: 0,
    reconciled: true,
    warnings: [],
  };
}

function makeStreamSnapshot(overrides: {
  id: string;
  project: string;
  team?: string;
  name: string;
  env?: string;
  availability?: 'ok' | 'unavailable';
  freshnessState?: 'fresh' | 'due' | 'stale' | 'missing';
  healthState?: 'Critical' | 'Attention' | 'Stale' | 'Unknown' | 'Healthy';
  latestStatus?: 'PASSED' | 'FAILED' | 'INTERRUPTED';
  passed?: number;
  failed?: number;
  total?: number;
  ti?: number;
  pb?: number;
  launchId?: number;
  prevPassed?: number;
  prevTotal?: number;
  changePp?: number | null;
  changeConfidence?: 'normal' | 'low' | null;
  noLatest?: boolean;
}): StreamSnapshot {
  const cfg: StreamConfig = {
    id: overrides.id,
    project: overrides.project,
    team: overrides.team ?? 'Risk',
    name: overrides.name,
    environment: overrides.env ?? 'SIT',
    match: { 'pf.stream': overrides.id },
    excludeRunTypes: ['adhoc'],
    scopeKey: 'pf.scope',
    cadenceMinutes: 1440,
    graceMinutes: 120,
    criticalPassRate: 0.9,
    attentionDropPp: 3,
    scopeTolerance: 0.1,
  };
  const total = overrides.total ?? 25;
  const failed = overrides.failed ?? 0;
  const passed = overrides.passed ?? total - failed;
  const latest = overrides.noLatest
    ? null
    : {
        launchId: overrides.launchId ?? 23740,
        launchIds: [overrides.launchId ?? 23740],
        name: overrides.id,
        status: overrides.latestStatus ?? (failed > 0 ? 'FAILED' : 'PASSED'),
        counts: { passed, failed, skipped: 0, other: 0, total },
        passRate: total > 0 && overrides.latestStatus !== 'INTERRUPTED' ? passed / total : null,
        startedAt: new Date('2026-12-13T15:50:00Z'),
        finishedAt: new Date('2026-12-13T16:00:00Z'),
        businessDate: '2026-12-13',
        cycleId: null,
        scope: 'full',
        runType: 'regression',
        hasRetries: false,
        rerun: false,
        defects: {
          to_investigate: overrides.ti ?? 0,
          product_bug: overrides.pb ?? 0,
          automation_bug: 0,
          system_issue: 0,
          no_defect: 0,
        },
      };
  const prevTotal = overrides.prevTotal ?? total;
  const prevPassed = overrides.prevPassed ?? prevTotal;
  const previous =
    overrides.changePp === null && overrides.noLatest
      ? null
      : overrides.prevTotal === 0
        ? null
        : {
            launchId: (overrides.launchId ?? 23740) - 1,
            launchIds: [(overrides.launchId ?? 23740) - 1],
            name: overrides.id,
            status: 'PASSED' as const,
            counts: { passed: prevPassed, failed: prevTotal - prevPassed, skipped: 0, other: 0, total: prevTotal },
            passRate: prevTotal > 0 ? prevPassed / prevTotal : null,
            startedAt: new Date('2026-12-12T15:50:00Z'),
            finishedAt: new Date('2026-12-12T16:00:00Z'),
            businessDate: '2026-12-12',
            cycleId: null,
            scope: 'full',
            runType: 'regression',
            hasRetries: false,
            rerun: false,
            defects: { to_investigate: 0, product_bug: 0, automation_bug: 0, system_issue: 0, no_defect: 0 },
          };

  return {
    key: `${overrides.project}:${overrides.id}`,
    config: cfg,
    collectedAt: NOW,
    availability: overrides.availability ?? 'ok',
    unavailable:
      overrides.availability === 'unavailable'
        ? { httpStatus: 503, since: NOW, lastAttemptAt: NOW, lastGoodAt: null }
        : null,
    latest,
    running: null,
    previous,
    changePp: overrides.changePp !== undefined ? overrides.changePp : 0,
    changeConfidence: overrides.changeConfidence !== undefined ? overrides.changeConfidence : 'normal',
    freshness: {
      state: overrides.freshnessState ?? 'fresh',
      ageMinutes: overrides.freshnessState === 'stale' ? 2000 : 10,
      expectedWithinMinutes: 1440,
      graceMinutes: 120,
    },
    health: {
      state: overrides.healthState ?? (failed > 0 ? 'Critical' : 'Healthy'),
      reasons: [],
    },
    lastKnownHealth: null,
    history: latest && previous ? [latest, previous] : latest ? [latest] : [],
    excluded: [],
    provenance: {
      queryVersion: 'v1',
      calculationVersion: 'v1',
      source: 'live',
      rpVersion: '5.15.6',
      passRatePolicy: 'policy.passRate',
      attemptPolicy: 'policy.attempt',
    },
  };
}

function makeMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k: string) => map.get(k) ?? null,
    key: (i: number) => [...map.keys()][i] ?? null,
    removeItem: (k: string) => void map.delete(k),
    setItem: (k: string, v: string) => void map.set(k, v),
  };
}

beforeEach(() => {
  activateLocale('en');
});

describe('Round 2 Defect 1 (UI) — CompareWorkspace interrupted category, unfiltered & filtered totals (F2, F3)', () => {
  const baseLaunch = makeLaunch({
    launchId: 23763,
    status: 'PASSED',
    counts: { passed: 20, failed: 0, skipped: 0, other: 0, total: 20 },
    passRate: 1,
    qualified: true,
  });
  const candLaunch = makeLaunch({
    launchId: 23764,
    status: 'INTERRUPTED',
    counts: { passed: 8, failed: 2, skipped: 0, other: 2, total: 12 },
    passRate: null,
    qualified: false,
    diagnosticKind: 'interrupted',
  });

  const makeRow = (
    idx: number,
    category: CompareRowCategory,
    isUniqueMatch: boolean,
    transitionKey: string | null,
    candStatus: 'PASSED' | 'FAILED' | 'INTERRUPTED' | null,
    component: string,
  ): CompareDiffRow => ({
    rowId: `row-${idx}`,
    isUniqueMatch,
    transitionKey,
    category,
    categoryLabel: candStatus ? `PASSED → ${candStatus}` : 'Not observed in incomplete execution',
    testCaseId: `fix-tc-${String(idx).padStart(2, '0')}`,
    testCaseHash: 1000 + idx,
    matchBasis: `Exact unique native testCaseId (fix-tc-${String(idx).padStart(2, '0')})`,
    hashOnlyDiagnostic: false,
    displayName: `FIX conformance case ${idx}`,
    name: `FIX conformance case ${idx}`,
    suitePath: 'FIX Conformance',
    attributes: { component: [component] },
    baseItems: [
      makeLeafItem({
        itemId: 1000 + idx,
        launchId: 23763,
        name: `FIX conformance case ${idx}`,
        status: 'PASSED',
        testCaseId: `fix-tc-${String(idx).padStart(2, '0')}`,
        attributes: { component: [component] },
      }),
    ],
    candItems: candStatus
      ? [
          makeLeafItem({
            itemId: 2000 + idx,
            launchId: 23764,
            name: `FIX conformance case ${idx}`,
            status: candStatus,
            testCaseId: `fix-tc-${String(idx).padStart(2, '0')}`,
            attributes: { component: [component] },
          }),
        ]
      : [],
    durDeltaMs: isUniqueMatch ? 0 : null,
    durDeltaWithheld: !isUniqueMatch,
  });

  const rows: CompareDiffRow[] = [
    ...Array.from({ length: 8 }, (_, i) =>
      makeRow(i + 1, 'unchanged_passed', true, 'PASSED->PASSED', 'PASSED', i < 4 ? 'session' : 'routing'),
    ),
    makeRow(9, 'passed_to_failed', true, 'PASSED->FAILED', 'FAILED', 'session'),
    makeRow(10, 'passed_to_failed', true, 'PASSED->FAILED', 'FAILED', 'routing'),
    makeRow(11, 'interrupted_outcome', false, null, 'INTERRUPTED', 'session'),
    makeRow(12, 'interrupted_outcome', false, null, 'INTERRUPTED', 'routing'),
    ...Array.from({ length: 8 }, (_, i) =>
      makeRow(13 + i, 'unobserved_incomplete', false, null, null, i < 4 ? 'session' : 'routing'),
    ),
  ];

  const dto: CompareDto = {
    collectedAt: '2026-12-13T16:00:00Z',
    project: 'trading',
    baseline: baseLaunch,
    candidate: candLaunch,
    eligibility: {
      status: 'ineligible',
      allowOfficialDelta: false,
      title: 'Diagnostic only — incomplete candidate (INTERRUPTED)',
      reason: 'Candidate #23764 ended INTERRUPTED (12 vs 20 baseline cases). Official pass-rate delta withheld.',
      volumeDeltaPct: -40,
      isIncompleteCandidate: true,
      isIncompleteBaseline: false,
      isCrossScope: false,
      officialDeltaPp: null,
    },
    baselineCheck: makeCheck(20),
    candidateCheck: makeCheck(12),
    confidence: {
      uniqueMatchedCount: 10,
      ambiguousGroupCount: 0,
      ambiguousBaseRecords: 0,
      ambiguousCandRecords: 0,
      missingIdentityBase: 0,
      missingIdentityCand: 0,
      hashOnlyDiagnosticPairs: 0,
      hashCollisionPairsSeparated: 0,
      candidateOnlyCount: 0,
      baselineOnlyCount: 0,
      unobservedIncompleteCount: 8,
      interruptedOutcomeCount: 2,
    },
    matrix: {
      PASSED: { PASSED: 8, FAILED: 2, SKIPPED: 0 },
      FAILED: { PASSED: 0, FAILED: 0, SKIPPED: 0 },
      SKIPPED: { PASSED: 0, FAILED: 0, SKIPPED: 0 },
    },
    dimensions: [
      {
        key: 'component',
        label: 'component',
        distinctAttributed: 20,
        distinctUnattributed: 0,
        overlappingItems: 0,
        totalDistinct: 20,
        coveragePct: 100,
        values: ['session', 'routing'],
      },
    ],
    rows,
    warnings: [],
  };

  it('renders interrupted_outcome outside the matrix (count 2), reconciles 10 + 2 + 8 = 20, and never labels Persistent in any locale', () => {
    const overview = makeOverview([baseLaunch, candLaunch]);
    const shared: SharedFilters = { attrs: {}, q: '' };

    for (const loc of ['en', 'zh-CN', 'zh-TW'] as const) {
      const html = renderHtml(
        createElement(CompareWorkspace, {
          overview,
          activeScope: overview.scopes[0],
          scopes: overview.scopes,
          compareState: { ...EMPTY_COMPARE_LOCAL, baseId: 23763, candId: 23764, viewFilter: 'changes' },
          onCompareStateChange: () => undefined,
          onSelectPairWithScope: () => undefined,
          compareDto: dto,
          loading: false,
          error: null,
          onRetry: () => undefined,
          groupBy: 'component',
          shared,
          onOpenDiffCase: () => undefined,
        }),
        loc,
      );

      expect(html).toContain('data-exc-category="interrupted_outcome"');
      const excMatch = html.match(/data-exc-category="interrupted_outcome"[\s\S]*?<b class="num">(\d+)<\/b>/);
      expect(excMatch?.[1]).toBe('2');

      expect(html).not.toContain('Failed → Failed (Persistent)');
      expect(html).not.toContain('持续失败');
      expect(html).not.toContain('持續失敗');
      if (loc === 'en') {
        expect(html).toContain('Official headline delta withheld');
        expect(html).toContain('(10 exact matches)');
        expect(html).toContain('All (20)');
      }
    }
  });

  it('reconciles filtered totals accurately under shared metadata filters and exception filtering', () => {
    const filteredShared: SharedFilters = { attrs: { component: ['session'] }, q: '' };
    const stats = computeCompareScopedStats(
      dto,
      filteredShared,
      { ...EMPTY_COMPARE_LOCAL, baseId: 23763, candId: 23764, viewFilter: 'all' },
      'component',
    );
    // session slice: 4 P->P, 1 P->F, 1 P->INTERRUPTED, 4 unobserved = 10 total
    expect(stats.scopedRows).toHaveLength(10);
    expect(stats.scopedUniqueMatched).toBe(5);
    expect(stats.matrix.PASSED.PASSED).toBe(4);
    expect(stats.matrix.PASSED.FAILED).toBe(1);
    expect(stats.exc.interrupted_outcome).toBe(1);
    expect(stats.exc.unobserved_incomplete).toBe(4);
    const excSum = Object.values(stats.exc).reduce((a, b) => a + b, 0);
    expect(stats.scopedUniqueMatched + excSum).toBe(stats.scopedRows.length);

    // Selecting the interrupted_outcome exception filter isolates the 1 matching session row
    const excFiltered = computeCompareScopedStats(
      dto,
      filteredShared,
      { ...EMPTY_COMPARE_LOCAL, baseId: 23763, candId: 23764, exceptionFilter: 'interrupted_outcome' },
      'component',
    );
    expect(excFiltered.visibleRows).toHaveLength(1);
    expect(excFiltered.visibleRows[0].testCaseId).toBe('fix-tc-11');
  });
});

describe('Round 2 Defect 2 (UI) — EvidenceInspector local timestamps, time zones, date rollovers & copy parity (J5, N1)', () => {
  const overview = makeOverview([makeLaunch({ launchId: 23740 })]);
  const evidence: ItemEvidenceDto = {
    collectedAt: '2026-12-13T16:05:00Z',
    project: 'risk',
    launchId: 23740,
    baselineLaunchId: 23739,
    item: makeLeafItem({
      itemId: 597579,
      launchId: 23740,
      name: 'VaR backtesting scenario 10',
      status: 'FAILED',
      testCaseId: 'var-engine-tc-10',
      startTime: '2026-12-13T15:59:55Z',
      endTime: '2026-12-13T16:00:08Z',
      finalDurationMs: 13000,
      cumulativeDurationMs: 13000,
      defect: {
        locator: 'ti001',
        typeRef: 'TO_INVESTIGATE',
        shortName: 'TI',
        longName: 'To Investigate',
        color: '#ffb74d',
        externalIssues: [],
      },
    }),
    ambiguousLaunchRecords: [],
    baselineRecords: [],
    history: [],
    historyMeta: {
      depthRequested: 20,
      filteredToCohort: true,
      hashCollisionFilteredCount: 0,
      exactIdUsed: true,
      cohortRunsChecked: 0,
    },
    logs: [
      { id: 1, time: '2026-12-13T15:59:58Z', level: 'INFO', message: 'Starting VaR run' },
      { id: 2, time: '2026-12-13T16:00:07Z', level: 'ERROR', message: 'Expected <= 0.0001, got 0.0184' },
      { id: 3, time: '', level: 'INFO', message: 'No timestamp entry' },
    ],
  };

  it('formats timestamps across time zones without hardcoding +8h, handles midnight date rollover in both directions, and keeps display === copy', () => {
    // Asia/Shanghai (+08:00): crosses midnight from Dec 13 23:59:55 to Dec 14 00:00:07
    const shCross = formatLogTimestamp('2026-12-13T16:00:07Z', 'en-GB', 'Asia/Shanghai', {
      referenceTime: '2026-12-13T15:59:55Z',
    });
    expect(shCross.display).toBe('14 Dec 00:00:07');
    expect(shCross.title).toBe('2026-12-13T16:00:07Z');

    // America/New_York (-05:00): UTC Dec 14 02:15:30 rolls BACK to local Dec 13 21:15:30
    const nyCross = formatLogTimestamp('2026-12-14T02:15:30Z', 'en-GB', 'America/New_York', {
      referenceTime: '2026-12-14T05:05:00Z',
    });
    expect(nyCross.display).toBe('13 Dec 21:15:30');
    expect(nyCross.title).toBe('2026-12-14T02:15:30Z');

    // Asia/Kolkata (+05:30): non-integer offset proves no hardcoded 8-hour shift
    const kol = formatLogTimestamp('2026-12-13T16:00:07Z', 'en-GB', 'Asia/Kolkata');
    expect(kol).toEqual({ display: '21:30:07', title: '2026-12-13T16:00:07Z' });

    // Missing & unparseable timestamps degrade cleanly
    expect(formatLogTimestamp('', 'en-GB', 'Asia/Shanghai')).toEqual({ display: '', title: undefined });
    expect(formatLogTimestamp(null, 'en-GB', 'Asia/Shanghai')).toEqual({ display: '', title: undefined });
    expect(formatLogTimestamp('bad-ts', 'en-GB', 'Asia/Shanghai')).toEqual({ display: 'bad-ts', title: undefined });

    // Rendered drawer HTML in Asia/Shanghai matches copied log text verbatim
    const html = renderHtml(
      createElement(EvidenceInspector, {
        target: { kind: 'case', launchId: 23740, itemId: 597579 },
        overview,
        evidence,
        loading: false,
        error: null,
        currentBaselineId: 23739,
        onClose: () => undefined,
        onRetryEvidence: () => undefined,
        onComparePair: () => undefined,
        timeZone: 'Asia/Shanghai',
      }),
      'en',
    );
    expect(html).toContain('title="2026-12-13T16:00:07Z"');
    expect(html).toContain('23:59:58');
    expect(html).toContain('14 Dec 00:00:07');
    expect(html).not.toContain('> 16:00:07<');

    const copied = formatEvidenceLogsText(evidence.logs, 'en-GB', 'Asia/Shanghai', evidence.item.startTime);
    expect(copied).toBe(
      [
        '[INFO] 23:59:58 Starting VaR run',
        '[ERROR] 14 Dec 00:00:07 Expected <= 0.0001, got 0.0184',
        '[INFO] No timestamp entry',
      ].join('\n'),
    );
  });
});

describe('Round 2 Defect 3 (UI) — OverviewWorkspace diagnostic track crowding & grouping (F1, J1)', () => {
  const gaps: ReportingGapInfo[] = [
    ...Array.from({ length: 8 }, (_, i) => {
      const day = String(i + 2).padStart(2, '0');
      return {
        gapId: `gap-2026-12-${day}`,
        date: `2026-12-${day}`,
        scopeId: 'stream:fix-gateway-conformance-uat',
        expectedAt: `2026-12-${day}T10:00:00Z`,
        cadenceHours: 24,
        graceHours: 4,
        detail: `No qualified launch arrived on 2026-12-${day}`,
      };
    }),
    // Non-consecutive isolated missing date later in window
    {
      gapId: 'gap-2026-12-12',
      date: '2026-12-12',
      scopeId: 'stream:fix-gateway-conformance-uat',
      expectedAt: '2026-12-12T10:00:00Z',
      cadenceHours: 24,
      graceHours: 4,
      detail: 'No qualified launch arrived on 2026-12-12',
    },
  ];
  const diagnostics = [
    makeLaunch({
      launchId: 23735,
      startTime: '2026-12-10T10:00:00Z',
      endTime: '2026-12-10T10:10:00Z',
      status: 'INTERRUPTED',
      counts: { passed: 8, failed: 2, skipped: 0, other: 2, total: 12 },
      passRate: null,
      qualified: false,
      diagnosticKind: 'interrupted',
    }),
    makeLaunch({
      launchId: 23738,
      startTime: '2026-12-11T10:00:00Z',
      endTime: '2026-12-11T10:05:00Z',
      counts: { passed: 5, failed: 0, skipped: 0, other: 0, total: 5 },
      qualified: false,
      diagnosticKind: 'adhoc',
    }),
  ];

  it('groups consecutive missing dates cleanly while keeping isolated dates & diagnostic runs individually inspectable with zero SVG pill overlaps', () => {
    const track = buildDiagnosticTrack({
      gaps,
      diagnostics,
      xForTs: (ts) => (ts / 1e10) % 900,
    });
    // 8 consecutive dates -> 1 gap-group; + 1 interrupted + 1 adhoc + 1 isolated gap = 4 track items
    expect(track.items).toHaveLength(4);
    expect(track.items[0].kind).toBe('gap-group');
    if (track.items[0].kind === 'gap-group') {
      expect(track.items[0].gaps).toHaveLength(8);
      expect(track.items[0].startDate).toBe('2026-12-02');
      expect(track.items[0].endDate).toBe('2026-12-09');
    }
    expect(track.items[1].kind).toBe('launch');
    expect(track.items[2].kind).toBe('launch');
    expect(track.items[3].kind).toBe('gap');
    // Every individual date & run retains its own timeline anchor dot (9 gaps + 2 launches = 11 dots)
    expect(track.anchorDots).toHaveLength(11);

    const qualifiedRuns = [
      makeLaunch({ launchId: 23730, startTime: '2026-12-01T10:00:00Z', endTime: '2026-12-01T10:15:00Z' }),
      makeLaunch({ launchId: 23740, startTime: '2026-12-13T10:00:00Z', endTime: '2026-12-13T10:15:00Z' }),
    ];
    const overview = makeOverview([...qualifiedRuns, ...diagnostics], gaps);
    const html = renderHtml(
      createElement(OverviewWorkspace, {
        overview,
        scope: overview.scopes[0],
        governedParity: null,
        currentRun: qualifiedRuns[1],
        currentBaseline: qualifiedRuns[0],
        anchorRun: qualifiedRuns[1],
        qualifiedCohortAsc: qualifiedRuns,
        windowQualifiedAsc: qualifiedRuns,
        slicedQualifiedAsc: qualifiedRuns,
        slicedDiagnostics: diagnostics,
        allScopeGaps: gaps,
        windowGaps: gaps,
        slicedGaps: gaps,
        windowOpt: '14d',
        onWindowChange: () => undefined,
        analysis: null,
        analysisLoading: false,
        analysisError: null,
        onRetryAnalysis: () => undefined,
        groupBy: '__SUITE__',
        shared: { attrs: {}, q: '' },
        onToggleSharedAttr: () => undefined,
        onClearSharedDim: () => undefined,
        brushRange: null,
        onBrushChange: () => undefined,
        onSelectAnchor: () => undefined,
        onSelectHeatmapCell: () => undefined,
        onComparePair: () => undefined,
        onJumpFailures: () => undefined,
        onJumpStability: () => undefined,
        onOpenCase: () => undefined,
        onOpenDiagnostic: () => undefined,
        onOpenGap: () => undefined,
        focusedDiagnosticLaunch: null,
        onClearFocusedDiagnostic: () => undefined,
        viewPrefs: DEFAULT_VIEW_PREFS,
        onToggleHeatmapValues: () => undefined,
        compView: 'summary',
        onCompViewChange: () => undefined,
        historyMatrix: null,
        historyLoading: false,
        historyProgress: null,
        historyError: null,
        historyCanceled: false,
        onCancelHistory: () => undefined,
        onRetryHistory: () => undefined,
        historyDepth: 12,
        onHistoryDepthChange: () => undefined,
      }),
      'en',
    );

    const svgPillMatches = [...html.matchAll(/<rect x="([^"]+)" y="177" width="([^"]+)" height="22"/g)];
    expect(svgPillMatches).toHaveLength(0);
    expect(html).toContain('data-testid="diag-track-tray"');
    expect(html).toContain('data-testid="diag-gap-group-chip"');
    expect(html).toContain('(8)');
    expect(html).toContain('#23735');
    expect(html).toContain('#23738');
  });
});

describe('Round 2 UX 1 & UX 2 — Logs-first drawer, 10-run default history, case navigation & stale-response guard', () => {
  const overview = makeOverview([makeLaunch({ launchId: 23740 })]);
  const fullHistory: EvidenceHistoryEntry[] = Array.from({ length: 20 }, (_, i) => ({
    launchId: 23721 + i,
    launchName: 'var-engine-regression-sit',
    date: `2026-11-${String(i + 10).padStart(2, '0')}T12:00:00Z`,
    status: i === 19 ? 'FAILED' : 'PASSED',
    itemId: 597500 + i,
    durationMs: 2000,
    ambiguousInRun: false,
    retryCount: 0,
    records: [],
  }));

  const evidence: ItemEvidenceDto = {
    collectedAt: '2026-12-13T16:05:00Z',
    project: 'risk',
    launchId: 23740,
    baselineLaunchId: 23739,
    item: makeLeafItem({
      itemId: 597579,
      launchId: 23740,
      name: 'VaR backtesting scenario 10',
      status: 'FAILED',
      testCaseId: 'var-engine-tc-10',
    }),
    ambiguousLaunchRecords: [],
    baselineRecords: [],
    history: fullHistory,
    historyMeta: {
      depthRequested: 20,
      filteredToCohort: true,
      hashCollisionFilteredCount: 0,
      exactIdUsed: true,
      cohortRunsChecked: 20,
    },
    logs: [{ id: 1, time: '2026-12-13T16:00:07Z', level: 'ERROR', message: 'Assertion drift 0.0184' }],
  };

  it('UX 1: renders error summary, execution logs, and native ReportPortal link ABOVE run history, defaulting to 10 recent runs with expand button', () => {
    const navList: CaseNavEntry[] = [
      { launchId: 23740, itemId: 597579, rowDomId: 'pj-case-row-fl-23740-597579', label: 'Scenario 10' },
      { launchId: 23740, itemId: 597585, rowDomId: 'pj-case-row-fl-23740-597585', label: 'Scenario 15' },
      { launchId: 23740, itemId: 597588, rowDomId: 'pj-case-row-fl-23740-597588', label: 'Scenario 18' },
    ];
    const html = renderHtml(
      createElement(EvidenceInspector, {
        target: { kind: 'case', launchId: 23740, itemId: 597579, rowDomId: navList[0].rowDomId },
        overview,
        evidence,
        loading: false,
        error: null,
        currentBaselineId: 23739,
        onClose: () => undefined,
        onRetryEvidence: () => undefined,
        onComparePair: () => undefined,
        navList,
        onNavigateCase: () => undefined,
        timeZone: 'Asia/Shanghai',
      }),
      'en',
    );

    const errIdx = html.indexOf('data-testid="inspector-error-callout"');
    const logIdx = html.indexOf('data-testid="inspector-log-box"');
    const rpIdx = html.indexOf('data-testid="inspector-rp-actions"');
    const histIdx = html.indexOf('data-testid="inspector-cohort-history"');
    expect(errIdx).toBeGreaterThan(-1);
    expect(logIdx).toBeGreaterThan(errIdx);
    expect(rpIdx).toBeGreaterThan(logIdx);
    expect(histIdx).toBeGreaterThan(rpIdx);

    // Defaults to 10 recent runs (23731..23740) and renders expand button for all 20
    const recent = selectRecentHistoryEntries(fullHistory, 23740, DEFAULT_VISIBLE_HISTORY_RUNS);
    expect(recent).toHaveLength(10);
    expect(recent[0].launchId).toBe(23731);
    expect(recent[9].launchId).toBe(23740);
    const tileMatches = html.match(/class="pj-dh-cell /g) ?? [];
    expect(tileMatches).toHaveLength(10);
    expect(html).toContain('data-testid="inspector-history-toggle"');
    expect(html).toContain('Show all 20 runs (+10 older)');

    // UX 2: Prev disabled at start (1 / 3), Next enabled, Start-of-list indicator shown
    expect(html).toContain('1 / 3');
    expect(html).toContain('data-testid="inspector-prev" disabled=""');
    expect(html).not.toContain('data-testid="inspector-next" disabled=""');
    expect(html).toContain('Start of list');
  });

  it('UX 2: rejects stale/out-of-order evidence responses for another case and ignores J/K while typing in editable controls', () => {
    // Stale evidence from item 597579 MUST NOT render when target switched to item 597585
    const nextTarget = { kind: 'case' as const, launchId: 23740, itemId: 597585 };
    expect(isMatchingEvidenceResponse(nextTarget, evidence)).toBe(false);
    expect(isMatchingEvidenceResponse({ kind: 'case', launchId: 23740, itemId: 597579 }, evidence)).toBe(true);

    const staleHtml = renderHtml(
      createElement(EvidenceInspector, {
        target: nextTarget,
        overview,
        evidence, // stale payload from item 597579!
        loading: true,
        error: null,
        currentBaselineId: 23739,
        onClose: () => undefined,
        onRetryEvidence: () => undefined,
        onComparePair: () => undefined,
      }),
      'en',
    );
    expect(staleHtml).not.toContain('Assertion drift 0.0184');
    expect(staleHtml).not.toContain('var-engine-tc-10');
    expect(staleHtml).toContain('aria-busy="true"');

    // Editable target detection leaves typing alone
    expect(isEditableKeyTarget({ tagName: 'INPUT' } as unknown as EventTarget)).toBe(true);
    expect(isEditableKeyTarget({ tagName: 'TEXTAREA' } as unknown as EventTarget)).toBe(true);
    expect(isEditableKeyTarget({ tagName: 'SELECT' } as unknown as EventTarget)).toBe(true);
    expect(isEditableKeyTarget({ tagName: 'DIV', isContentEditable: true } as unknown as EventTarget)).toBe(true);
    expect(isEditableKeyTarget({ tagName: 'BUTTON', isContentEditable: false } as unknown as EventTarget)).toBe(false);
  });
});

describe('Round 2 UX 3 & UX 4 — TI direct link, unavailable target guard & Portfolio state restoration', () => {
  it('UX 3: generates exact TI deep links in Management Attention & ProjectPanel and never silently switches unavailable anchor runs', () => {
    const varStream = makeStreamSnapshot({
      id: 'var-engine-regression-sit',
      project: 'risk',
      team: 'Risk',
      name: 'VaR engine regression',
      env: 'SIT',
      launchId: 23740,
      passed: 20,
      failed: 5,
      total: 25,
      ti: 3,
      pb: 2,
      changePp: -20,
      healthState: 'Critical',
    });
    const interruptedStream = makeStreamSnapshot({
      id: 'fix-gateway-conformance-uat',
      project: 'trading',
      team: 'Equities',
      name: 'FIX gateway conformance',
      env: 'UAT',
      launchId: 23764,
      latestStatus: 'INTERRUPTED',
      passed: 8,
      failed: 2,
      total: 12,
      ti: 2,
      changePp: null,
      healthState: 'Critical',
    });

    // Counted stream with 3 TI produces exact failures URL with scope + anchor + defect=TO_INVESTIGATE
    const ti = uninvestigatedFailuresTarget(varStream);
    expect(ti).toEqual({
      project: 'risk',
      streamId: 'var-engine-regression-sit',
      launchId: 23740,
      count: 3,
      href: '#/project/risk/failures?scope=stream%3Avar-engine-regression-sit&anchor=23740&defect=TO_INVESTIGATE',
    });
    // Incomplete/interrupted stream does not offer a qualified TI deep link
    expect(uninvestigatedFailuresTarget(interruptedStream)).toBeNull();

    const snap: PortfolioSnapshot = {
      collectedAt: NOW,
      viewer: { login: 'nick', displayName: 'Nick', projects: ['risk', 'trading'] },
      rpBaseUrl: RP_UI,
      rpVersion: '5.15.6',
      dataSource: 'live',
      streams: [varStream, interruptedStream],
    };
    const projects = summarizeProjects(snap.streams, NOW);

    const attnHtml = renderHtml(
      createElement(ManagementAttention, {
        projects,
        totalInPortfolio: projects.length,
        snapshot: snap,
        inTable: new Set(projects.map((p) => p.project)),
        selected: '',
        onOpen: () => undefined,
        onClearScope: () => undefined,
      }),
      'en',
    );
    expect(attnHtml).toContain('Investigate 3 uninvestigated failures');
    expect(attnHtml).toContain('defect=TO_INVESTIGATE');
    expect(attnHtml).toContain('anchor=23740');

    const panelHtml = renderHtml(
      createElement(ProjectPanel, {
        p: projects[0],
        snapshot: snap,
        now: NOW,
        modal: false,
        onClose: () => undefined,
      }),
      'en',
    );
    expect(panelHtml).toContain('Investigate 3 uninvestigated failures');
    // Retains access to Project Overview
    expect(panelHtml).toContain('#/project/risk/overview?scope=stream%3Avar-engine-regression-sit');

    // URL defect parsing & serialization round-trip
    expect(parseDefectParam('ti')).toEqual(['TO_INVESTIGATE']);
    expect(parseDefectParam('TO_INVESTIGATE')).toEqual(['TO_INVESTIGATE']);
    expect(
      resolveDefectFiltersForOverview(['TO_INVESTIGATE'], {
        ti001: { locator: 'ti001', typeRef: 'TO_INVESTIGATE' },
      }),
    ).toEqual(['ti001']);
    expect(
      serializeContextParams({
        scopeId: 'stream:var-engine-regression-sit',
        windowOpt: '14d',
        groupBy: 'component',
        anchorLaunchId: 23740,
        shared: { attrs: {}, q: '' },
        compareBaseId: null,
        compareCandId: null,
        failuresDefect: ['ti001'],
      }).defect,
    ).toBe('ti001');

    // Fail-closed anchor validation: never silently switches to another run
    const launches = [
      makeLaunch({ launchId: 23740, scopeId: 'stream:var-engine-regression-sit', qualified: true }),
      makeLaunch({
        launchId: 23764,
        scopeId: 'stream:var-engine-regression-sit',
        status: 'INTERRUPTED',
        qualified: false,
        diagnosticKind: 'interrupted',
      }),
      makeLaunch({ launchId: 23800, scopeId: 'stream:other-stream', qualified: true }),
    ];
    const scopes = [
      { id: 'stream:var-engine-regression-sit', label: 'VaR SIT' },
      { id: 'stream:other-stream', label: 'Other Stream' },
    ];
    expect(
      validateRequestedAnchor({
        requestedAnchorId: 23740,
        activeScopeId: 'stream:var-engine-regression-sit',
        launches,
        scopes,
      }).unavailable,
    ).toBeNull();
    expect(
      validateRequestedAnchor({
        requestedAnchorId: 99999,
        activeScopeId: 'stream:var-engine-regression-sit',
        launches,
        scopes,
      }).unavailable?.reason,
    ).toBe('not_found');
    expect(
      validateRequestedAnchor({
        requestedAnchorId: 23764,
        activeScopeId: 'stream:var-engine-regression-sit',
        launches,
        scopes,
      }).unavailable?.reason,
    ).toBe('not_qualified');
    expect(
      validateRequestedAnchor({
        requestedAnchorId: 23800,
        activeScopeId: 'stream:var-engine-regression-sit',
        launches,
        scopes,
      }).unavailable?.reason,
    ).toBe('wrong_scope');
  });

  function makeHistoryEntry(initialState: unknown = null): HistoryAdapter {
    let state = initialState;
    return {
      get state() {
        return state;
      },
      replaceState(data: unknown) {
        state = data;
      },
    };
  }

  it('UX 4: binds return state to the active navigation, restores once via link or Back, and never reuses consumed/stale records', () => {
    const storage = makeMemoryStorage();
    const sitHash = '#/?coverage=unavailable%2Cno-result%2Coverdue%2Cincomplete&env=SIT&group=none&view=streams&sort=name';
    const tiHref = '#/project/risk/failures?scope=stream%3Avar-engine-regression-sit&anchor=23740&defect=TO_INVESTIGATE';

    const overviewHistory = makeHistoryEntry();
    const projectHistory = makeHistoryEntry();

    // 1. Depart Overview (SIT) -> risk/VaR TI
    const captured = capturePortfolioReturnState('risk', 'portfolio-ti-row-risk/var-engine-regression-sit', storage, {
      targetStreamId: 'var-engine-regression-sit',
      targetHref: tiHref,
      hash: sitHash,
      scrollY: 420,
      history: overviewHistory,
    });

    // Before useEffect binds history.state, synchronous render sees matching pendingHandoff
    expect(getPortfolioReturnHref({ currentHash: tiHref, project: 'risk', storage, history: projectHistory })).toBe(sitHash);

    // Mount binds history.state onto the project entry and clears pendingHandoff
    expect(bindCurrentRoutePortfolioReturn(tiHref, 'risk', storage, projectHistory)?.navId).toBe(captured.navId);
    expect(getPortfolioReturnHref({ currentHash: tiHref, project: 'risk', storage, history: projectHistory })).toBe(sitHash);

    // Unrelated project entry (empty history.state, no pendingHandoff) does NOT inherit risk's record
    const unrelatedHistory = makeHistoryEntry();
    expect(
      getPortfolioReturnHref({
        currentHash: '#/project/trading/overview?scope=stream%3Afix-gateway-conformance-uat',
        project: 'trading',
        storage,
        history: unrelatedHistory,
      }),
    ).toBe('#/');

    // Clicking in-app Portfolio link arms restore for this exact navId
    expect(armPortfolioReturnRestore({ navId: captured.navId, project: 'risk', storage, history: projectHistory })).toBe(sitHash);

    // Mismatched Overview hash does NOT consume or restore
    expect(consumePortfolioReturnRestore('#/?view=projects', storage, makeHistoryEntry())).toBeNull();

    // Re-arm and return to matching SIT Overview: restores once, then permanently consumed
    expect(armPortfolioReturnRestore({ navId: captured.navId, project: 'risk', storage, history: projectHistory })).toBe(sitHash);
    expect(peekPendingPortfolioReturnRestore(sitHash, storage, makeHistoryEntry())?.originControlId).toBe(
      'portfolio-ti-row-risk/var-engine-regression-sit',
    );
    const restored = consumePortfolioReturnRestore(sitHash, storage, makeHistoryEntry());
    expect(restored).toMatchObject({
      navId: captured.navId,
      hash: sitHash,
      scrollY: 420,
      originControlId: 'portfolio-ti-row-risk/var-engine-regression-sit',
      targetProject: 'risk',
      consumed: false,
      pendingRestore: true,
    });
    expect(consumePortfolioReturnRestore(sitHash, storage, overviewHistory)).toBeNull();

    // Consumed record MUST NEVER be resolved or re-armed again (even on the old project history entry!)
    expect(getActivePortfolioReturn({ currentHash: tiHref, project: 'risk', storage, history: projectHistory })).toBeNull();
    expect(getPortfolioReturnHref({ currentHash: tiHref, project: 'risk', storage, history: projectHistory })).toBe('#/');
    expect(armPortfolioReturnRestore({ navId: captured.navId, project: 'risk', storage, history: projectHistory })).toBe('#/');
    expect(consumePortfolioReturnRestore(sitHash, storage, overviewHistory)).toBeNull();

    // normalizePortfolioHash rejects #/project/..., #/p/..., and #/stream/...
    expect(normalizePortfolioHash('#/project/risk/failures?defect=ti001')).toBe('#/');
    expect(normalizePortfolioHash('#/p/trading/fix-gateway-conformance-uat')).toBe('#/');
    expect(normalizePortfolioHash('#/stream/foo')).toBe('#/');

    // Modified clicks (Cmd/Ctrl/middle click) are ignored
    expect(shouldCaptureNavigationClick({ metaKey: true, button: 0 })).toBe(false);
    expect(shouldCaptureNavigationClick({ ctrlKey: true, button: 0 })).toBe(false);
    expect(shouldCaptureNavigationClick({ shiftKey: true, button: 0 })).toBe(false);
    expect(shouldCaptureNavigationClick({ button: 1 })).toBe(false);
    expect(shouldCaptureNavigationClick({ button: 0 })).toBe(true);

    // Legacy v1 or malformed payloads are discarded rather than resurrected
    storage.setItem(
      PORTFOLIO_RETURN_STORAGE_KEY,
      JSON.stringify({ hash: sitHash, scrollY: 420, originControlId: 'old', targetProject: 'risk', pendingRestore: false }),
    );
    expect(getPortfolioReturnHref({ currentHash: tiHref, project: 'risk', storage, history: makeHistoryEntry() })).toBe('#/');

    clearPortfolioReturnState(storage);
    expect(getPortfolioReturnHref({ currentHash: tiHref, project: 'risk', storage, history: makeHistoryEntry() })).toBe('#/');
  });

  it('UX 4: two-hop Stream detail -> Investigate preserves UAT state across both in-app Portfolio link and Browser Back x2 without stale same-project reuse', () => {
    const storage = makeMemoryStorage();
    const sitHash = '#/?coverage=unavailable%2Cno-result%2Coverdue%2Cincomplete&env=SIT&group=none&view=streams&sort=name';
    const uatHash = '#/?coverage=unavailable%2Cno-result%2Coverdue%2Cincomplete&env=UAT&group=none&view=streams&sort=name';
    const omsTiHref = '#/project/trading/failures?scope=stream%3Aoms-core-regression-sit&anchor=23750&defect=TO_INVESTIGATE';
    const fixStreamHref = '#/p/trading/fix-gateway-conformance-uat';
    const fixInvestigateHref = '#/project/trading/overview?scope=stream%3Afix-gateway-conformance-uat&diag=23764';

    // Step 1: Same-project visit #1: trading/OMS (SIT) via direct TI -> return (consumes nav-1)
    const sitOverviewHist = makeHistoryEntry();
    const omsProjHist = makeHistoryEntry();
    const nav1 = capturePortfolioReturnState('trading', 'portfolio-ti-row-trading/oms-core-regression-sit', storage, {
      targetStreamId: 'oms-core-regression-sit',
      targetHref: omsTiHref,
      hash: sitHash,
      scrollY: 310,
      history: sitOverviewHist,
    });
    bindCurrentRoutePortfolioReturn(omsTiHref, 'trading', storage, omsProjHist);
    // Return via Browser Back to SIT overview -> consumes nav-1
    const restoredSit = consumePortfolioReturnRestore(sitHash, storage, sitOverviewHist);
    expect(restoredSit?.navId).toBe(nav1.navId);
    expect(restoredSit?.originControlId).toBe('portfolio-ti-row-trading/oms-core-regression-sit');

    // Step 2a: Direct unrelated navigation to another stream in the SAME project (`trading/FIX`) must NOT reuse consumed nav-1
    const directFixHist = makeHistoryEntry();
    expect(getPortfolioReturnHref({ currentHash: fixInvestigateHref, project: 'trading', storage, history: directFixHist })).toBe('#/');
    expect(propagatePortfolioReturnNavigation(fixInvestigateHref, { currentHash: fixStreamHref, project: 'trading', storage, history: directFixHist })).toBeNull();

    // Step 2b: Switch to UAT, click trading/FIX Stream detail -> Investigate (same project `trading`)
    const uatOverviewHist = makeHistoryEntry();
    const fixStreamHist = makeHistoryEntry();
    const fixProjHist = makeHistoryEntry();
    const nav2 = capturePortfolioReturnState('trading', 'portfolio-detail-row-trading/fix-gateway-conformance-uat', storage, {
      targetStreamId: 'fix-gateway-conformance-uat',
      targetHref: fixStreamHref,
      hash: uatHash,
      scrollY: 385,
      history: uatOverviewHist,
    });

    // Arrive at StreamView -> bind nav2
    expect(bindCurrentRoutePortfolioReturn(fixStreamHref, 'trading', storage, fixStreamHist)?.navId).toBe(nav2.navId);
    expect(getPortfolioReturnHref({ currentHash: fixStreamHref, project: 'trading', storage, history: fixStreamHist })).toBe(uatHash);

    // Click Investigate inside StreamView -> propagate nav2 to ProjectApp
    expect(
      propagatePortfolioReturnNavigation(fixInvestigateHref, {
        navId: nav2.navId,
        currentHash: fixStreamHref,
        project: 'trading',
        storage,
        history: fixStreamHist,
      })?.navId,
    ).toBe(nav2.navId);

    // Arrive at ProjectApp -> Portfolio link ALREADY targets UAT before click
    expect(getPortfolioReturnHref({ currentHash: fixInvestigateHref, project: 'trading', storage, history: fixProjHist })).toBe(uatHash);
    expect(bindCurrentRoutePortfolioReturn(fixInvestigateHref, 'trading', storage, fixProjHist)?.navId).toBe(nav2.navId);

    // Browser Back #1 -> StreamView (simulating PortfolioApp unmount/remount: only storage + fixStreamHist remain)
    expect(getPortfolioReturnHref({ currentHash: fixStreamHref, project: 'trading', storage, history: fixStreamHist })).toBe(uatHash);

    // Browser Back #2 -> OverviewView (uatOverviewHist) restores UAT scroll & FIX Stream detail link focus once
    const restoredUat = consumePortfolioReturnRestore(uatHash, storage, uatOverviewHist);
    expect(restoredUat).toMatchObject({
      navId: nav2.navId,
      hash: uatHash,
      scrollY: 385,
      originControlId: 'portfolio-detail-row-trading/fix-gateway-conformance-uat',
      targetProject: 'trading',
    });
    // Consumed: neither fixProjHist nor fixStreamHist nor uatOverviewHist can reuse nav2
    expect(getPortfolioReturnHref({ currentHash: fixInvestigateHref, project: 'trading', storage, history: fixProjHist })).toBe('#/');
    expect(getPortfolioReturnHref({ currentHash: fixStreamHref, project: 'trading', storage, history: fixStreamHist })).toBe('#/');
    expect(consumePortfolioReturnRestore(uatHash, storage, uatOverviewHist)).toBeNull();
  });

  it('UX 4: StreamTableRow renders unique DOM id on Stream detail link for focus restoration', () => {
    const s = makeStreamSnapshot({
      id: 'fix-gateway-conformance-uat',
      project: 'trading',
      name: 'FIX gateway conformance',
      env: 'UAT',
      passed: 8,
      failed: 2,
      total: 10,
      latestStatus: 'INTERRUPTED',
      healthState: 'Critical',
    });
    const snap: PortfolioSnapshot = {
      collectedAt: NOW,
      viewer: { login: 'nick', displayName: 'Nick', projects: ['trading'] },
      rpBaseUrl: RP_UI,
      rpVersion: '5.15.6',
      dataSource: 'live',
      streams: [s],
    };
    const html = renderHtml(
      createElement(PortfolioMatrix, {
        streams: [s],
        group: 'none',
        sort: 'name',
        now: NOW,
        snapshot: snap,
      }),
    );
    expect(html).toContain(`id="portfolio-detail-row-${s.key}"`);
    expect(html).toContain('href="#/p/trading/fix-gateway-conformance-uat"');
  });
});

describe('Round 2 UX 5 — Portfolio Streams "Not counted" filter invariance & shared-zero change bars', () => {
  const streams: StreamSnapshot[] = [
    makeStreamSnapshot({
      id: 'var-sit',
      project: 'risk',
      name: 'VaR engine',
      passed: 20,
      failed: 5,
      total: 25,
      ti: 3,
      changePp: -20.0,
      healthState: 'Critical',
    }),
    makeStreamSnapshot({
      id: 'frtb-sit',
      project: 'risk',
      name: 'FRTB IMA',
      passed: 23,
      failed: 2,
      total: 25,
      changePp: 0.0,
      healthState: 'Attention',
    }),
    makeStreamSnapshot({
      id: 'algo-sit',
      project: 'trading',
      name: 'Algo SOR',
      passed: 18,
      failed: 2,
      total: 20,
      changePp: -5.0,
      healthState: 'Attention',
    }),
    makeStreamSnapshot({
      id: 'clearing-eod',
      project: 'clearing',
      name: 'Clearing EOD',
      passed: 25,
      failed: 0,
      total: 25,
      changePp: +4.0,
      healthState: 'Healthy',
    }),
    makeStreamSnapshot({
      id: 'margin-overdue',
      project: 'clearing',
      name: 'Margin Overdue',
      freshnessState: 'stale',
      healthState: 'Stale',
      changePp: null,
    }),
    makeStreamSnapshot({
      id: 'fix-interrupted',
      project: 'trading',
      name: 'FIX Conformance',
      latestStatus: 'INTERRUPTED',
      passed: 8,
      failed: 2,
      total: 12,
      changePp: null,
      healthState: 'Critical',
    }),
    makeStreamSnapshot({
      id: 'settlement-empty',
      project: 'clearing',
      name: 'Settlement Batch',
      noLatest: true,
      freshnessState: 'missing',
      healthState: 'Unknown',
      changePp: null,
    }),
  ];

  it('distinguishes explicit zero change (0.0 pp) from overdue, interrupted, and no-valid-run streams on a shared zero axis', () => {
    const axisMax = computeChangeAxisMaxPp(streams);
    expect(axisMax).toBe(20);

    expect(classifyStreamChangeCell(streams[0], axisMax).kind).toBe('negative');
    expect(classifyStreamChangeCell(streams[1], axisMax)).toMatchObject({ kind: 'zero', pp: 0, halfWidthPct: 0 });
    expect(classifyStreamChangeCell(streams[3], axisMax).kind).toBe('positive');
    expect(classifyStreamChangeCell(streams[4], axisMax).kind).toBe('overdue');
    expect(classifyStreamChangeCell(streams[5], axisMax).kind).toBe('interrupted');
    expect(classifyStreamChangeCell(streams[6], axisMax).kind).toBe('no-result');

    const snap: PortfolioSnapshot = {
      collectedAt: NOW,
      viewer: { login: 'nick', displayName: 'Nick', projects: ['risk', 'trading', 'clearing'] },
      rpBaseUrl: RP_UI,
      rpVersion: '5.15.6',
      dataSource: 'live',
      streams,
    };

    const html = renderHtml(
      createElement(PortfolioMatrix, {
        streams,
        group: 'project',
        sort: 'priority',
        now: NOW,
        snapshot: snap,
      }),
      'en',
    );

    expect(html).toContain('data-testid="change-axis-scale"');
    expect(html).toContain('−20 · 0 · +20');
    expect(html).toContain('data-change-kind="zero"');
    expect(html).toContain('0.0 pp');
    expect(html).toContain('data-change-kind="overdue"');
    expect(html).toContain('data-change-kind="interrupted"');
    expect(html).toContain('data-change-kind="no-result"');
    // Keeps sparklines intact
    expect(html).toContain('class="spark"');
  });

  it('table-only "Not counted" quick filter narrows the Streams table to excluded streams while leaving global summary metrics unchanged', () => {
    const snap: PortfolioSnapshot = {
      collectedAt: NOW,
      viewer: { login: 'nick', displayName: 'Nick', projects: ['risk', 'trading', 'clearing'] },
      rpBaseUrl: RP_UI,
      rpVersion: '5.15.6',
      dataSource: 'live',
      streams,
    };

    const baseFilters = filtersFromParams(new URLSearchParams('view=streams'));
    const notCountedFilters = filtersFromParams(
      new URLSearchParams(`view=streams&coverage=${EXCLUSIONS.join(',')}`),
    );

    // Table-only filter narrows visible rows from 7 -> 3 non-counted streams
    expect(applyFilters(streams, baseFilters)).toHaveLength(7);
    const filteredRows = applyFilters(streams, notCountedFilters);
    expect(filteredRows).toHaveLength(3);
    expect(filteredRows.map((s) => s.config.id).sort()).toEqual([
      'fix-interrupted',
      'margin-overdue',
      'settlement-empty',
    ]);

    // Global scope summary, project counts, and signals MUST stay 100% invariant
    const TABLE_ONLY = ['health', 'coverage', 'sig', 'pstatus'] as const;
    const globalBase = summarize(applyFilters(streams, baseFilters, [...TABLE_ONLY]));
    const globalNotCounted = summarize(applyFilters(streams, notCountedFilters, [...TABLE_ONLY]));
    expect(globalNotCounted).toEqual(globalBase);
    expect(countProjects(summarizeProjects(applyFilters(streams, notCountedFilters, [...TABLE_ONLY]), NOW))).toEqual(
      countProjects(summarizeProjects(applyFilters(streams, baseFilters, [...TABLE_ONLY]), NOW)),
    );
    expect(signalCounts(applyFilters(streams, notCountedFilters, [...TABLE_ONLY]))).toEqual(
      signalCounts(applyFilters(streams, baseFilters, [...TABLE_ONLY])),
    );

    // Rendered OverviewView shows Not counted pill active with count 3, while Executive Summary keeps 4 of 7 counted
    const html = renderHtml(
      createElement(OverviewView, { snapshot: snap, filters: notCountedFilters, now: NOW }),
      'en',
    );
    expect(html).toContain('data-testid="filter-not-counted" aria-pressed="true"');
    expect(html).toContain('Not counted');
    expect(html).toContain('3 of 7 streams');
    expect(html).toContain('4 <small>of 7</small>');
  });
});
