/**
 * Quality Intelligence Suite 0.6.2 Branch — Independent Project B (Dual-Case Verification) Tests.
 *
 * Covers:
 * - CQ-T-027 / CQ-T-028 (CQ-JB-01, CQ-JB-02, CQ-DI-01): Independent per-pane identity,
 *   pin/right-switch/same-case handling, distinct native RP links, and `pickDefaultCompareCase`.
 * - CQ-T-029 (CQ-JB-03): R15 pinned-outside-local-filter warning & recovery, filtered right-pane
 *   obedience, zero-match empty state with disabled Swap, and accurate filtered counts.
 * - CQ-T-030 (CQ-JB-04): Per-pane physical-identity guard preventing stale/swapped evidence
 *   cross-contamination between pinned and compare panes.
 * - CQ-T-031 (CQ-JB-04, CQ-JB-06): One-side failure/cancel isolation preserving opposite pane.
 * - CQ-T-033 (CQ-JB-05, FX-07): Neutral factual lexical comparison on Case 10 (line 90) vs
 *   Case 18 (line 154) with identical assertion text across en / zh-CN / zh-TW — zero false
 *   "same root cause" or "different root cause" claims.
 * - CQ-T-040 / CQ-T-041 (CQ-DI-03): Event-instant DST offset badge parity in DualCaseCompareView.
 */
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import type {
  EnrichedLeafItem,
  ItemEvidenceDto,
  LeafTestItem,
  ProjectLaunchSummary,
  ProjectOverviewDto,
} from '../domain/projectTypes';
import { activateLocale, type AppLocale } from '../i18n/intl';
import { I18nProvider } from '../i18n/provider';
import { DualCaseCompareView } from '../project/components/DualCaseCompareView';
import {
  compareDualCaseLexicalSummary,
  makeEvidenceCacheKey,
  pickDefaultCompareCase,
  type CaseRef,
} from '../project/caseWorkspaceState';

const RP_UI = 'http://rp-test.local/ui/';

function renderHtml(el: ReactElement, locale: AppLocale = 'en'): string {
  activateLocale(locale);
  return renderToStaticMarkup(createElement(I18nProvider, { children: el }));
}

function makeLaunch(launchId: number): ProjectLaunchSummary {
  return {
    launchId,
    uuid: `u-${launchId}`,
    name: 'var-engine-regression-sit',
    number: 22,
    status: 'FAILED',
    mode: 'DEFAULT',
    startTime: '2026-12-13T15:00:00.000Z',
    endTime: '2026-12-13T15:15:00.000Z',
    wallClockDurationMs: 900_000,
    hasRetries: false,
    rerun: false,
    attributes: [],
    env: 'sit',
    runType: 'regression',
    declaredScope: 'full',
    streamAttr: 'var-engine',
    build: '2026.12.13',
    counts: { passed: 20, failed: 5, skipped: 0, other: 0, total: 25 },
    passRate: 0.8,
    nativeDefects: { to_investigate: 3, product_bug: 1, automation_bug: 1, system_issue: 0, no_defect: 0 },
    qualified: true,
    diagnosticKind: null,
    excludedReason: null,
    scopeId: 'stream:var-engine-regression-sit',
    streamId: 'var-engine-regression-sit',
  };
}

function makeOverview(): ProjectOverviewDto {
  const l = makeLaunch(23740);
  return {
    collectedAt: '2026-12-13T16:05:00.000Z',
    rpBaseUrl: RP_UI,
    rpVersion: '5.15.6',
    viewer: { login: 'dev.alex', displayName: 'Alex', assignedProjects: ['risk'], governedProjects: ['risk'] },
    project: 'risk',
    governance: { configured: true, streams: [] },
    scopes: [
      {
        id: 'stream:var-engine-regression-sit',
        kind: 'governed',
        label: 'VaR engine regression (SIT)',
        streamId: 'var-engine-regression-sit',
        env: 'SIT',
        runType: 'regression',
        declaredScope: 'full',
        cadenceConfigured: true,
        cadenceMinutes: 1440,
        graceMinutes: 120,
        criticalPassRate: 0.9,
        attentionDropPp: 2,
        scopeTolerance: 0.1,
        launchCount: 1,
        qualifiedCount: 1,
        heterogeneous: false,
      },
    ],
    defaultScopeId: 'stream:var-engine-regression-sit',
    launches: [l],
    runningLaunches: [],
    gapsByScope: { 'stream:var-engine-regression-sit': [] },
    defectSubtypes: {
      ti001: { locator: 'ti001', typeRef: 'TO_INVESTIGATE', longName: 'To Investigate', shortName: 'TI', color: '#ffb74d' },
      ab001: { locator: 'ab001', typeRef: 'AUTOMATION_BUG', longName: 'Automation Bug', shortName: 'AB', color: '#f59e0b' },
    },
    scanIncomplete: false,
    totalAvailableLaunches: 1,
    warnings: [],
  };
}

function makeEnriched(overrides: Partial<EnrichedLeafItem> & { itemId: number; testCaseId: string }): EnrichedLeafItem {
  return {
    uuid: `leaf-${overrides.itemId}`,
    launchId: 23740,
    name: overrides.name ?? `VaR scenario ${overrides.itemId}`,
    displayName: overrides.displayName ?? overrides.name ?? `VaR scenario ${overrides.itemId}`,
    type: 'STEP',
    status: 'FAILED',
    testCaseHash: 200000 + overrides.itemId,
    codeRef: overrides.codeRef ?? 'features/risk/var_engine.feature:90',
    parameters: [],
    paramsLabel: '',
    pathItemIds: [700, overrides.itemId],
    suitePath: 'Market Risk / VaR',
    startTime: overrides.startTime ?? '2026-12-13T15:25:35.000Z',
    endTime: overrides.endTime ?? '2026-12-13T15:25:42.000Z',
    finalDurationMs: 7000,
    priorAttemptsDurationMs: 0,
    cumulativeDurationMs: 7000,
    retryOverheadMs: 0,
    attemptCount: 1,
    hasRetries: false,
    firstAttemptStatus: 'FAILED',
    retryRecovered: false,
    retryExhausted: false,
    retries: [],
    attributes: { component: ['var-engine'], priority: ['p1'] },
    tags: [],
    defect:
      overrides.defect !== undefined
        ? overrides.defect
        : { locator: 'ti001', typeRef: 'TO_INVESTIGATE', shortName: 'TI', longName: 'To Investigate', color: '#ffb74d', externalIssues: [] },
    autoTiSuppressed: false,
    launchCardinality: 1,
    isAmbiguousInLaunch: false,
    lifecycle: 'reintroduced',
    lifecycleReason: 'Passed in baseline, failed in candidate with prior history',
    consecutiveFailures: 1,
    observedHistoryRuns: 5,
    baselineItemId: 590000 + overrides.itemId,
    baselineStatus: 'PASSED',
    baselineDurationMs: 6500,
    durDeltaMs: 500,
    durDeltaWithheld: false,
    errorExcerpt: null,
    history: [],
    ...overrides,
  };
}

function makeEvidence(item: LeafTestItem, logMsg: string): ItemEvidenceDto {
  return {
    collectedAt: '2026-12-13T16:05:00.000Z',
    project: 'risk',
    launchId: item.launchId,
    baselineLaunchId: 23739,
    item,
    ambiguousLaunchRecords: [],
    baselineRecords: [],
    history: [],
    historyMeta: {
      depthRequested: 20,
      filteredToCohort: true,
      hashCollisionFilteredCount: 0,
      exactIdUsed: true,
      cohortRunsChecked: 5,
    },
    logs: [{ id: item.itemId, time: item.startTime ?? '2026-12-13T15:25:40.000Z', level: 'ERROR', message: logMsg }],
  };
}

const SHARED_ASSERTION = 'AssertionError: expected reconciled delta <= 0.0001, observed 0.0184';

beforeEach(() => {
  activateLocale('en');
});

describe('QI Craft Independent Project B (Dual-Case Verification) Tests (CQ-T-027..031, 033, 040)', () => {
  const case10 = makeEnriched({
    itemId: 597579,
    testCaseId: 'var-engine-tc-10',
    name: 'VaR Student-t copula backtesting scenario 10',
    codeRef: 'features/risk/var_engine.feature:90',
  });
  const case18 = makeEnriched({
    itemId: 597588,
    testCaseId: 'var-engine-tc-18',
    name: 'VaR historical simulation tail quantile scenario 18',
    codeRef: 'features/risk/var_engine.feature:154',
  });
  const caseAb = makeEnriched({
    itemId: 597595,
    testCaseId: 'var-engine-tc-21',
    name: 'VaR FX curve loader timeout scenario 21',
    codeRef: 'features/risk/fx_loader.feature:42',
    defect: { locator: 'ab001', typeRef: 'AUTOMATION_BUG', shortName: 'AB', longName: 'Automation Bug', color: '#f59e0b', externalIssues: [] },
  });

  const ev10 = makeEvidence(case10, SHARED_ASSERTION);
  const ev18 = makeEvidence(case18, SHARED_ASSERTION);
  const evAb = makeEvidence(caseAb, 'TimeoutException: FX curve feed timed out after 15000ms');

  const ref10: CaseRef = { launchId: 23740, itemId: 597579, baselineId: 23739, testCaseId: case10.testCaseId, label: case10.displayName };
  const ref18: CaseRef = { launchId: 23740, itemId: 597588, baselineId: 23739, testCaseId: case18.testCaseId, label: case18.displayName };
  const refAb: CaseRef = { launchId: 23740, itemId: 597595, baselineId: 23739, testCaseId: caseAb.testCaseId, label: caseAb.displayName };

  it('CQ-T-027 / CQ-T-028 (CQ-JB-01, CQ-JB-02): renders strictly isolated left/right identities, distinct native RP links, cache keying, and deterministic default compare picker', () => {
    expect(makeEvidenceCacheKey('risk', 23740, 597579, 23739)).not.toBe(makeEvidenceCacheKey('trading', 23740, 597579, 23739));
    expect(makeEvidenceCacheKey('risk', 23740, 597579, 23739)).not.toBe(makeEvidenceCacheKey('risk', 23740, 597588, 23739));

    // pickDefaultCompareCase chooses next distinct item, falls back to prev, and returns null on solo pinned item
    expect(pickDefaultCompareCase(ref10, [case10, case18, caseAb], 23740, 23739)?.itemId).toBe(597588);
    expect(pickDefaultCompareCase(refAb, [case10, case18, caseAb], 23740, 23739)?.itemId).toBe(597588);
    expect(pickDefaultCompareCase(ref10, [case10], 23740, 23739)).toBeNull();
    // When pinned is out-of-filter and 1 item matches filter, picks that 1 filtered item
    expect(pickDefaultCompareCase(ref10, [caseAb], 23740, 23739)?.itemId).toBe(597595);

    const html = renderHtml(
      createElement(DualCaseCompareView, {
        overview: makeOverview(),
        anchorLaunchId: 23740,
        baselineLaunchId: 23739,
        visibleItems: [case10, case18, caseAb],
        allItems: [case10, case18, caseAb],
        pinned: ref10,
        compare: ref18,
        pinnedPane: { target: ref10, evidence: ev10, loading: false, error: null, canceled: false },
        comparePane: { target: ref18, evidence: ev18, loading: false, error: null, canceled: false },
        onSelectPinned: () => undefined,
        onSelectCompare: () => undefined,
        onSwapSides: () => undefined,
        onReadAlone: () => undefined,
        onExitToSingle: () => undefined,
        onBackToList: () => undefined,
        onRetryPinned: () => undefined,
        onRetryCompare: () => undefined,
        onCancelPinned: () => undefined,
        onCancelCompare: () => undefined,
        onClearFiltersAndReadAlone: () => undefined,
        onClearAllFilters: () => undefined,
        onFullComparePair: () => undefined,
      }),
    );

    expect(html).toContain('data-testid="dual-case-workspace"');
    expect(html).toContain('data-pane="pinned" data-launch-id="23740" data-item-id="597579" data-test-case-id="var-engine-tc-10" data-out-of-filter="false"');
    expect(html).toContain('data-pane="compare" data-launch-id="23740" data-item-id="597588" data-test-case-id="var-engine-tc-18" data-out-of-filter="false"');
    expect(html).toContain('/23740/700/597579/log');
    expect(html).toContain('/23740/700/597588/log');
    expect(html).toContain(':90');
    expect(html).toContain(':154');

    // Same-execution selection produces explicit same_execution notice
    expect(compareDualCaseLexicalSummary(ev10, ev10)).toBe('same_execution');
    const sameHtml = renderHtml(
      createElement(DualCaseCompareView, {
        overview: makeOverview(),
        anchorLaunchId: 23740,
        baselineLaunchId: 23739,
        visibleItems: [case10, case18],
        allItems: [case10, case18],
        pinned: ref10,
        compare: ref10,
        pinnedPane: { target: ref10, evidence: ev10, loading: false, error: null, canceled: false },
        comparePane: { target: ref10, evidence: ev10, loading: false, error: null, canceled: false },
        onSelectPinned: () => undefined,
        onSelectCompare: () => undefined,
        onSwapSides: () => undefined,
        onReadAlone: () => undefined,
        onExitToSingle: () => undefined,
        onBackToList: () => undefined,
        onRetryPinned: () => undefined,
        onRetryCompare: () => undefined,
        onCancelPinned: () => undefined,
        onCancelCompare: () => undefined,
        onClearFiltersAndReadAlone: () => undefined,
        onClearAllFilters: () => undefined,
        onFullComparePair: () => undefined,
      }),
    );
    expect(sameHtml).toContain('data-lexical-result="same_execution"');
  });

  it('CQ-T-029 (CQ-JB-03, R15): flags pinned TI case as out-of-filter when filtered to AB, keeps right pane filtered count accurate, and handles zero-match cleanly', () => {
    // 1. Pinned TI (597579) outside local AB filter (visibleItems = [caseAb])
    const htmlAb = renderHtml(
      createElement(DualCaseCompareView, {
        overview: makeOverview(),
        anchorLaunchId: 23740,
        baselineLaunchId: 23739,
        visibleItems: [caseAb],
        allItems: [case10, case18, caseAb],
        pinned: ref10,
        compare: refAb,
        pinnedPane: { target: ref10, evidence: ev10, loading: false, error: null, canceled: false },
        comparePane: { target: refAb, evidence: evAb, loading: false, error: null, canceled: false },
        onSelectPinned: () => undefined,
        onSelectCompare: () => undefined,
        onSwapSides: () => undefined,
        onReadAlone: () => undefined,
        onExitToSingle: () => undefined,
        onBackToList: () => undefined,
        onRetryPinned: () => undefined,
        onRetryCompare: () => undefined,
        onCancelPinned: () => undefined,
        onCancelCompare: () => undefined,
        onClearFiltersAndReadAlone: () => undefined,
        onClearAllFilters: () => undefined,
        onFullComparePair: () => undefined,
      }),
    );

    expect(htmlAb).toContain('data-pane="pinned" data-launch-id="23740" data-item-id="597579" data-test-case-id="var-engine-tc-10" data-out-of-filter="true"');
    expect(htmlAb).toContain('data-testid="dual-pinned-out-of-filter"');
    expect(htmlAb).toContain('data-testid="dual-use-filtered-btn"');
    expect(htmlAb).toContain('data-testid="dual-clear-and-read-alone-btn"');
    // Right pane filtered counter MUST be 1/1 (NOT 1/2 — never counts out-of-filter pinned item!)
    expect(htmlAb).toContain('data-testid="dual-compare-pos">1/1<');
    const rightSelect = htmlAb.match(/data-testid="dual-compare-select"[\s\S]*?<\/select>/)?.[0] ?? '';
    expect(rightSelect).toContain('597595');
    expect(rightSelect).not.toContain('597579');

    // 2. Zero-match filter (visibleItems = [], compare = null)
    const htmlZero = renderHtml(
      createElement(DualCaseCompareView, {
        overview: makeOverview(),
        anchorLaunchId: 23740,
        baselineLaunchId: 23739,
        visibleItems: [],
        allItems: [case10, case18, caseAb],
        pinned: ref10,
        compare: null,
        pinnedPane: { target: ref10, evidence: ev10, loading: false, error: null, canceled: false },
        comparePane: { target: null, evidence: null, loading: false, error: null, canceled: false },
        onSelectPinned: () => undefined,
        onSelectCompare: () => undefined,
        onSwapSides: () => undefined,
        onReadAlone: () => undefined,
        onExitToSingle: () => undefined,
        onBackToList: () => undefined,
        onRetryPinned: () => undefined,
        onRetryCompare: () => undefined,
        onCancelPinned: () => undefined,
        onCancelCompare: () => undefined,
        onClearFiltersAndReadAlone: () => undefined,
        onClearAllFilters: () => undefined,
        onFullComparePair: () => undefined,
      }),
    );

    expect(htmlZero).toContain('data-testid="dual-pinned-out-of-filter"');
    expect(htmlZero).toContain('data-testid="dual-compare-empty"');
    expect(htmlZero).toContain('data-testid="dual-compare-clear-filters"');
    expect(htmlZero).toContain('data-testid="dual-swap-btn" disabled=""');
  });

  it('CQ-T-030 / CQ-T-031 (CQ-JB-04, CQ-JB-06): rejects stale cross-pane evidence and isolates one-side errors without clearing the loaded opposite pane', () => {
    // 1. Stale evidence from case 10 injected into compare pane targeting case 18 -> blocked!
    const staleHtml = renderHtml(
      createElement(DualCaseCompareView, {
        overview: makeOverview(),
        anchorLaunchId: 23740,
        baselineLaunchId: 23739,
        visibleItems: [case10, case18, caseAb],
        allItems: [case10, case18, caseAb],
        pinned: ref10,
        compare: refAb,
        pinnedPane: { target: ref10, evidence: ev10, loading: false, error: null, canceled: false },
        comparePane: { target: refAb, evidence: ev18, loading: true, error: null, canceled: false }, // stale ev18!
        onSelectPinned: () => undefined,
        onSelectCompare: () => undefined,
        onSwapSides: () => undefined,
        onReadAlone: () => undefined,
        onExitToSingle: () => undefined,
        onBackToList: () => undefined,
        onRetryPinned: () => undefined,
        onRetryCompare: () => undefined,
        onCancelPinned: () => undefined,
        onCancelCompare: () => undefined,
        onClearFiltersAndReadAlone: () => undefined,
        onClearAllFilters: () => undefined,
        onFullComparePair: () => undefined,
      }),
    );
    const comparePaneHtml = staleHtml.slice(staleHtml.indexOf('data-pane="compare"'));
    expect(comparePaneHtml).toContain('aria-busy="true"');
    expect(comparePaneHtml).toContain('data-testid="dual-loading-compare"');
    expect(comparePaneHtml).not.toContain('var-engine-tc-18');
    expect(comparePaneHtml).not.toContain('0.0184');

    // 2. Right pane fails with HTTP 504 while left pane stays fully loaded and readable
    const errHtml = renderHtml(
      createElement(DualCaseCompareView, {
        overview: makeOverview(),
        anchorLaunchId: 23740,
        baselineLaunchId: 23739,
        visibleItems: [case10, case18],
        allItems: [case10, case18],
        pinned: ref10,
        compare: ref18,
        pinnedPane: { target: ref10, evidence: ev10, loading: false, error: null, canceled: false },
        comparePane: { target: ref18, evidence: null, loading: false, error: 'HTTP 504 Upstream Timeout', canceled: false },
        onSelectPinned: () => undefined,
        onSelectCompare: () => undefined,
        onSwapSides: () => undefined,
        onReadAlone: () => undefined,
        onExitToSingle: () => undefined,
        onBackToList: () => undefined,
        onRetryPinned: () => undefined,
        onRetryCompare: () => undefined,
        onCancelPinned: () => undefined,
        onCancelCompare: () => undefined,
        onClearFiltersAndReadAlone: () => undefined,
        onClearAllFilters: () => undefined,
        onFullComparePair: () => undefined,
      }),
    );
    const leftSlice = errHtml.slice(errHtml.indexOf('data-pane="pinned"'), errHtml.indexOf('data-pane="compare"'));
    const rightSlice = errHtml.slice(errHtml.indexOf('data-pane="compare"'));
    expect(leftSlice).toContain('expected reconciled delta &lt;= 0.0001, observed 0.0184');
    expect(leftSlice).not.toContain('HTTP 504');
    expect(rightSlice).toContain('HTTP 504 Upstream Timeout');
    expect(rightSlice).toContain('Retry');
  });

  it('CQ-T-033 (CQ-JB-05, FX-07): compares Case 10 (line 90) vs Case 18 (line 154) neutrally in en / zh-CN / zh-TW without claiming same or different root cause', () => {
    expect(compareDualCaseLexicalSummary(ev10, ev18)).toBe('same_assertion_text');
    expect(compareDualCaseLexicalSummary(ev10, evAb)).toBe('different_assertion_text');

    for (const loc of ['en', 'zh-CN', 'zh-TW'] as const) {
      const sameErrHtml = renderHtml(
        createElement(DualCaseCompareView, {
          overview: makeOverview(),
          anchorLaunchId: 23740,
          baselineLaunchId: 23739,
          visibleItems: [case10, case18],
          allItems: [case10, case18],
          pinned: ref10,
          compare: ref18,
          pinnedPane: { target: ref10, evidence: ev10, loading: false, error: null, canceled: false },
          comparePane: { target: ref18, evidence: ev18, loading: false, error: null, canceled: false },
          onSelectPinned: () => undefined,
          onSelectCompare: () => undefined,
          onSwapSides: () => undefined,
          onReadAlone: () => undefined,
          onExitToSingle: () => undefined,
          onBackToList: () => undefined,
          onRetryPinned: () => undefined,
          onRetryCompare: () => undefined,
          onCancelPinned: () => undefined,
          onCancelCompare: () => undefined,
          onClearFiltersAndReadAlone: () => undefined,
          onClearAllFilters: () => undefined,
          onFullComparePair: () => undefined,
        }),
        loc,
      );
      const banner = sameErrHtml.match(/data-testid="dual-lexical-banner"[\s\S]*?<\/div>/)?.[0] ?? '';
      expect(banner).toContain('data-lexical-result="same_assertion_text"');
      // Must explicitly NOT assert confirmed same root cause
      expect(banner.toLowerCase()).not.toContain('confirmed same root cause');
      expect(banner.toLowerCase()).not.toContain('share the same root cause');
      expect(banner).not.toContain('同一根因已确认');
      expect(banner).not.toContain('已確認同一根因');
      // Must NOT contain raw i18n keys
      expect(sameErrHtml).not.toContain('pj.dual.');

      const diffErrHtml = renderHtml(
        createElement(DualCaseCompareView, {
          overview: makeOverview(),
          anchorLaunchId: 23740,
          baselineLaunchId: 23739,
          visibleItems: [case10, caseAb],
          allItems: [case10, caseAb],
          pinned: ref10,
          compare: refAb,
          pinnedPane: { target: ref10, evidence: ev10, loading: false, error: null, canceled: false },
          comparePane: { target: refAb, evidence: evAb, loading: false, error: null, canceled: false },
          onSelectPinned: () => undefined,
          onSelectCompare: () => undefined,
          onSwapSides: () => undefined,
          onReadAlone: () => undefined,
          onExitToSingle: () => undefined,
          onBackToList: () => undefined,
          onRetryPinned: () => undefined,
          onRetryCompare: () => undefined,
          onCancelPinned: () => undefined,
          onCancelCompare: () => undefined,
          onClearFiltersAndReadAlone: () => undefined,
          onClearAllFilters: () => undefined,
          onFullComparePair: () => undefined,
        }),
        loc,
      );
      const diffBanner = diffErrHtml.match(/data-testid="dual-lexical-banner"[\s\S]*?<\/div>/)?.[0] ?? '';
      expect(diffBanner).toContain('data-lexical-result="different_assertion_text"');
      expect(diffBanner.toLowerCase()).not.toContain('different root causes confirmed');
    }
  });

  it('CQ-T-040 / CQ-T-041 (CQ-DI-03): renders event-instant DST offset badge (GMT-4 for July EDT in America/New_York) in DualCaseCompareView', () => {
    const summerCase = makeEnriched({
      itemId: 597901,
      testCaseId: 'var-dual-dst-summer',
      startTime: '2026-07-15T15:25:40.000Z',
      endTime: '2026-07-15T15:25:48.000Z',
    });
    const summerRef: CaseRef = { launchId: 23740, itemId: 597901, baselineId: 23739, testCaseId: summerCase.testCaseId };
    const summerEv = makeEvidence(summerCase, 'AssertionError: summer DST dual check');

    const html = renderHtml(
      createElement(DualCaseCompareView, {
        overview: makeOverview(),
        anchorLaunchId: 23740,
        baselineLaunchId: 23739,
        visibleItems: [summerCase, case18],
        allItems: [summerCase, case18],
        pinned: summerRef,
        compare: ref18,
        pinnedPane: { target: summerRef, evidence: summerEv, loading: false, error: null, canceled: false },
        comparePane: { target: ref18, evidence: ev18, loading: false, error: null, canceled: false },
        onSelectPinned: () => undefined,
        onSelectCompare: () => undefined,
        onSwapSides: () => undefined,
        onReadAlone: () => undefined,
        onExitToSingle: () => undefined,
        onBackToList: () => undefined,
        onRetryPinned: () => undefined,
        onRetryCompare: () => undefined,
        onCancelPinned: () => undefined,
        onCancelCompare: () => undefined,
        onClearFiltersAndReadAlone: () => undefined,
        onClearAllFilters: () => undefined,
        onFullComparePair: () => undefined,
        timeZone: 'America/New_York',
      }),
    );

    const pinnedSlice = html.slice(html.indexOf('data-pane="pinned"'), html.indexOf('data-pane="compare"'));
    const timeEl = pinnedSlice.match(/<time class="pj-dual-time[^"]*"[^>]*>[^<]*<\/time>/)?.[0] ?? '';
    expect(timeEl).toContain('11:25');
    expect(timeEl).toContain('GMT-4');
    expect(timeEl).not.toContain('GMT-5');
  });
});
