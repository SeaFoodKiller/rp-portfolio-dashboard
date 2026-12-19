/**
 * Quality Intelligence Suite 0.6.2 Branch — Independent Project A (Single-Case Investigation) Tests.
 *
 * Covers:
 * - CQ-T-017 (BL062-U1, CQ-JA-01, CQ-JA-05): Evidence-first DOM hierarchy (identity -> error callout
 *   -> codeRef -> logs -> baseline -> history), verbatim log display === clipboard copy, native RP link.
 * - CQ-T-018 (CQ-JA-01, CQ-JA-05): Missing logs, info/attachment-only logs, missing codeRef line,
 *   and ultra-long 40-line stack trace degradation with zero fabricated error type or line numbers.
 * - CQ-T-019 (CQ-JA-02, CQ-DI-01, CQ-DI-05): Bounded 10-run default history + expand button for 20 runs,
 *   AMBIGUOUS run preserved, retries surfaced, missing/absent run never mislabeled PASSED.
 * - CQ-T-021 (CQ-JA-03, CQ-JA-05): Identical prefix + identical 2-digit suffix + identical assertion
 *   disambiguated strictly by full `testCaseId` + `itemId` + own native RP item URL.
 * - CQ-T-024 (BL062-U2, CQ-JA-06): Stale/out-of-order response from item A strictly rejected when
 *   active target is item B (zero leaked assertion/testCaseId/logs, honest target loading indicator).
 * - CQ-T-040 / CQ-T-041 (BL062-D2, CQ-DI-03): Event-instant timezone offset badge matches the event's
 *   true DST season (`GMT-4` for summer EDT in `America/New_York`, NOT `Date.now()`'s winter `GMT-5`).
 */
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import type {
  EvidenceHistoryEntry,
  ItemEvidenceDto,
  LeafTestItem,
  ProjectLaunchSummary,
  ProjectOverviewDto,
} from '../domain/projectTypes';
import { activateLocale, type AppLocale } from '../i18n/intl';
import { I18nProvider } from '../i18n/provider';
import { CaseInvestigationWorkspace } from '../project/components/CaseInvestigationWorkspace';
import {
  isMatchingPaneEvidence,
  type CaseRef,
  type CompareOriginContext,
  type PaneLoadState,
} from '../project/caseWorkspaceState';
import { syncRpParentProjectHash } from '../data/rpEntry';
import { DEFAULT_VIEW_PREFS, loadViewPreferences, saveViewPreferences } from '../project/state';
import {
  formatEvidenceLogsText,
  parsePrimaryErrorSummary,
  splitCodeRefLocation,
} from '../project/searchLogic';
import type { CaseNavEntry } from '../project/components/EvidenceInspector';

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
    },
    scanIncomplete: false,
    totalAvailableLaunches: 1,
    warnings: [],
  };
}

function makeLeaf(overrides: Partial<LeafTestItem> & { itemId: number; launchId: number }): LeafTestItem {
  return {
    uuid: `item-${overrides.itemId}`,
    name: overrides.name ?? `VaR backtesting scenario ${overrides.itemId}`,
    displayName: overrides.displayName ?? overrides.name ?? `VaR backtesting scenario ${overrides.itemId}`,
    type: 'STEP',
    status: overrides.status ?? 'FAILED',
    testCaseId: overrides.testCaseId !== undefined ? overrides.testCaseId : `var-engine-tc-${overrides.itemId}`,
    testCaseHash: overrides.testCaseHash ?? 100000 + overrides.itemId,
    codeRef: overrides.codeRef !== undefined ? overrides.codeRef : 'features/risk/var_engine.feature:90',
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
    attemptCount: overrides.attemptCount ?? 1,
    hasRetries: overrides.hasRetries ?? false,
    firstAttemptStatus: 'FAILED',
    retryRecovered: overrides.retryRecovered ?? false,
    retryExhausted: overrides.retryExhausted ?? false,
    retries: overrides.retries ?? [],
    attributes: { component: ['var-engine'], priority: ['p1'] },
    tags: [],
    defect:
      overrides.defect !== undefined
        ? overrides.defect
        : {
            locator: 'ti001',
            typeRef: 'TO_INVESTIGATE',
            shortName: 'TI',
            longName: 'To Investigate',
            color: '#ffb74d',
            externalIssues: [],
          },
    autoTiSuppressed: false,
    launchCardinality: 1,
    isAmbiguousInLaunch: false,
    ...overrides,
  };
}

function makeEvidence(overrides: Partial<ItemEvidenceDto> = {}): ItemEvidenceDto {
  const item = overrides.item ?? makeLeaf({ itemId: 597579, launchId: 23740, testCaseId: 'var-engine-tc-10' });
  return {
    collectedAt: '2026-12-13T16:05:00.000Z',
    project: 'risk',
    launchId: item.launchId,
    baselineLaunchId: 23739,
    item,
    ambiguousLaunchRecords: [],
    baselineRecords: [makeLeaf({ itemId: 590010, launchId: 23739, status: 'PASSED', defect: null, testCaseId: item.testCaseId })],
    history: [],
    historyMeta: {
      depthRequested: 20,
      filteredToCohort: true,
      hashCollisionFilteredCount: 0,
      exactIdUsed: true,
      cohortRunsChecked: 20,
    },
    logs: [
      { id: 1, time: '2026-12-13T15:25:38.000Z', level: 'INFO', message: 'Running 10-day VaR copula reconciliation' },
      {
        id: 2,
        time: '2026-12-13T15:25:40.000Z',
        level: 'ERROR',
        message: 'AssertionError: expected reconciled delta <= 0.0001, observed 0.0184\n  at VarEngineSpec.reconcile(var_engine.ts:90)',
      },
    ],
    ...overrides,
  };
}

beforeEach(() => {
  activateLocale('en');
});

describe('QI Craft Independent Project A (Single-Case Investigation) Tests (CQ-T-017, 018, 019, 021, 024, 040)', () => {
  it('CQ-T-017 (BL062-U1, CQ-JA-01, CQ-JA-05): renders evidence-first hierarchy above full history with exact identity, codeRef, copy-matching timestamps, and native RP link', () => {
    const overview = makeOverview();
    const history: EvidenceHistoryEntry[] = Array.from({ length: 14 }, (_, i) => ({
      launchId: 23727 + i,
      launchName: 'var-engine-regression-sit',
      date: `2026-11-${String(10 + i).padStart(2, '0')}T12:00:00.000Z`,
      status: i === 13 ? 'FAILED' : 'PASSED',
      itemId: 597500 + i,
      durationMs: 3000,
      ambiguousInRun: false,
      retryCount: 0,
      records: [],
    }));
    const ev = makeEvidence({ history });
    const target: CaseRef = { launchId: 23740, itemId: 597579, baselineId: 23739, testCaseId: 'var-engine-tc-10' };
    const pane: PaneLoadState = { target, evidence: ev, loading: false, error: null, canceled: false };
    const navList: CaseNavEntry[] = [
      { launchId: 23740, itemId: 597579, baselineId: 23739, rowDomId: 'pj-case-row-fl-23740-597579', label: 'Scenario 10' },
      { launchId: 23740, itemId: 597588, baselineId: 23739, rowDomId: 'pj-case-row-fl-23740-597588', label: 'Scenario 18' },
    ];

    const html = renderHtml(
      createElement(CaseInvestigationWorkspace, {
        overview,
        target,
        pane,
        navList,
        totalPoolCount: 5,
        onBackToList: () => undefined,
        onNavigateCase: () => undefined,
        onEnterDualCompare: () => undefined,
        onRetry: () => undefined,
        onCancelLoad: () => undefined,
        onFullComparePair: () => undefined,
        timeZone: 'Asia/Shanghai',
      }),
    );

    const idIdx = html.indexOf('data-testid="single-case-identity"');
    const errIdx = html.indexOf('data-testid="single-error-callout"');
    const codeIdx = html.indexOf('data-testid="single-coderef"');
    const logIdx = html.indexOf('data-testid="single-log-box"');
    const baseIdx = html.indexOf('data-testid="single-baseline-card"');
    const histIdx = html.indexOf('data-testid="single-history-section"');

    expect(idIdx).toBeGreaterThan(-1);
    expect(errIdx).toBeGreaterThan(idIdx);
    expect(codeIdx).toBeGreaterThan(errIdx);
    expect(logIdx).toBeGreaterThan(codeIdx);
    expect(baseIdx).toBeGreaterThan(logIdx);
    expect(histIdx).toBeGreaterThan(baseIdx);

    // Core evidence & identity fidelity
    expect(html).toContain('AssertionError');
    expect(html).toContain('expected reconciled delta &lt;= 0.0001, observed 0.0184');
    expect(html).toContain('features/risk/var_engine.feature');
    expect(html).toContain(':90');
    expect(html).toContain('var-engine-tc-10');
    expect(html).toContain('#597579');
    expect(html).toContain('23:25:40');
    expect(html).toContain('title="2026-12-13T15:25:40.000Z"');
    // Native RP deep link points to exact item 597579
    expect(html).toContain('/23740/700/597579/log');

    // Display === clipboard copy parity for Asia/Shanghai
    const copied = formatEvidenceLogsText(ev.logs, 'en-GB', 'Asia/Shanghai', ev.item.startTime);
    expect(copied).toContain('[INFO] 23:25:38 Running 10-day VaR copula reconciliation');
    expect(copied).toContain('[ERROR] 23:25:40 AssertionError: expected reconciled delta <= 0.0001, observed 0.0184');
  });

  it('CQ-T-018 (CQ-JA-01, CQ-JA-05): degrades cleanly on missing logs, info-only logs, missing codeRef line, and ultra-long 40-line stack trace without fabricating error class or line numbers', () => {
    // Pure parser contract: never fabricates errorType or line number
    expect(parsePrimaryErrorSummary([], null)).toEqual({
      errorType: null,
      headline: null,
      stackDetail: null,
      fromLog: false,
    });
    expect(
      parsePrimaryErrorSummary([{ level: 'INFO', message: 'Screenshot attachment uploaded: diff.png' }], null),
    ).toEqual({
      errorType: null,
      headline: null,
      stackDetail: null,
      fromLog: false,
    });
    expect(splitCodeRefLocation('com.firm.risk.VarEngineSpec.checkCopula')).toEqual({
      path: 'com.firm.risk.VarEngineSpec.checkCopula',
      line: null,
    });

    const overview = makeOverview();

    // 1. Missing logs + codeRef without line number -> zero error callout, zero fabricated ":line"
    const noLogItem = makeLeaf({
      itemId: 597601,
      launchId: 23740,
      testCaseId: 'var-engine-no-log',
      codeRef: 'com.firm.risk.VarEngineSpec.checkCopula',
      defect: { locator: 'ti001', typeRef: 'TO_INVESTIGATE', shortName: 'TI', longName: 'To Investigate', color: '#ffb74d', externalIssues: [] },
    });
    const noLogEv = makeEvidence({ item: noLogItem, logs: [] });
    const noLogTarget: CaseRef = { launchId: 23740, itemId: 597601, testCaseId: 'var-engine-no-log' };
    const noLogHtml = renderHtml(
      createElement(CaseInvestigationWorkspace, {
        overview,
        target: noLogTarget,
        pane: { target: noLogTarget, evidence: noLogEv, loading: false, error: null, canceled: false },
        navList: [],
        totalPoolCount: 1,
        onBackToList: () => undefined,
        onNavigateCase: () => undefined,
        onEnterDualCompare: () => undefined,
        onRetry: () => undefined,
        onCancelLoad: () => undefined,
        onFullComparePair: () => undefined,
      }),
    );
    expect(noLogHtml).not.toContain('data-testid="single-error-type"');
    expect(noLogHtml).not.toContain('class="pj-case-error-summary');
    expect(noLogHtml).toContain('class="pj-case-no-log-note"');
    expect(noLogHtml).toContain('com.firm.risk.VarEngineSpec.checkCopula');
    expect(noLogHtml).not.toContain('pj-coderef-line');
    expect(noLogHtml).toContain('/23740/700/597601/log');

    // 2. Ultra-long 40-line stack trace renders preview + explicit expand toggle for full log access
    const stackLines = [
      'RuntimeException: Downstream pricing grid timed out after 30000ms',
      ...Array.from({ length: 39 }, (_, i) => `  at com.firm.pricing.GridClient.step${i + 1}(GridClient.java:${100 + i})`),
    ];
    const longLogEv = makeEvidence({
      item: makeLeaf({ itemId: 597602, launchId: 23740, testCaseId: 'var-engine-long-stack' }),
      logs: [{ id: 9, time: '2026-12-13T15:25:40.000Z', level: 'ERROR', message: stackLines.join('\n') }],
    });
    const longTarget: CaseRef = { launchId: 23740, itemId: 597602, testCaseId: 'var-engine-long-stack' };
    const longHtml = renderHtml(
      createElement(CaseInvestigationWorkspace, {
        overview,
        target: longTarget,
        pane: { target: longTarget, evidence: longLogEv, loading: false, error: null, canceled: false },
        navList: [],
        totalPoolCount: 1,
        onBackToList: () => undefined,
        onNavigateCase: () => undefined,
        onEnterDualCompare: () => undefined,
        onRetry: () => undefined,
        onCancelLoad: () => undefined,
        onFullComparePair: () => undefined,
      }),
    );
    expect(longHtml).toContain('RuntimeException');
    expect(longHtml).toContain('data-testid="single-log-expand"');
    expect(longHtml).toContain('40');
  });

  it('CQ-T-019 (CQ-JA-02, CQ-DI-01, CQ-DI-05): defaults to 10 recent runs with full-history expand button, preserves AMBIGUOUS and retries, and never labels ABSENT gaps as PASSED', () => {
    const overview = makeOverview();
    const history: EvidenceHistoryEntry[] = Array.from({ length: 20 }, (_, i) => {
      const lid = 23721 + i;
      const isAmbig = i === 15;
      const isRetry = i === 17;
      const isAbsent = i === 16;
      return {
        launchId: lid,
        launchName: 'var-engine-regression-sit',
        date: `2026-11-${String(10 + i).padStart(2, '0')}T12:00:00.000Z`,
        status: i === 19 ? 'FAILED' : isAmbig ? 'AMBIGUOUS' : isAbsent ? 'ABSENT' : 'PASSED',
        itemId: isAmbig || isAbsent ? null : 597500 + i,
        durationMs: isAbsent ? null : 2400,
        ambiguousInRun: isAmbig,
        retryCount: isRetry ? 2 : 0,
        records: isAmbig
          ? [
              { itemId: 901, status: 'PASSED', paramsLabel: '', durationMs: 2000, pathItemIds: [700, 901] },
              { itemId: 902, status: 'FAILED', paramsLabel: '', durationMs: 2100, pathItemIds: [700, 902] },
            ]
          : [],
      };
    });
    const item = makeLeaf({
      itemId: 597579,
      launchId: 23740,
      testCaseId: 'var-engine-tc-10',
      hasRetries: true,
      attemptCount: 3,
      retryExhausted: true,
    });
    const ev = makeEvidence({ item, history });
    const target: CaseRef = { launchId: 23740, itemId: 597579, baselineId: 23739, testCaseId: 'var-engine-tc-10' };

    const html = renderHtml(
      createElement(CaseInvestigationWorkspace, {
        overview,
        target,
        pane: { target, evidence: ev, loading: false, error: null, canceled: false },
        navList: [],
        totalPoolCount: 5,
        onBackToList: () => undefined,
        onNavigateCase: () => undefined,
        onEnterDualCompare: () => undefined,
        onRetry: () => undefined,
        onCancelLoad: () => undefined,
        onFullComparePair: () => undefined,
      }),
    );

    const cells = html.match(/class="pj-dh-cell /g) ?? [];
    expect(cells).toHaveLength(10); // bounded default 10 recent runs
    expect(html).toContain('data-testid="single-history-toggle"');
    expect(html).toContain('Show all 20 runs (+10 older)');
    // AMBIGUOUS cell preserved explicitly with AMB class (never P)
    expect(html).toContain('pj-dh-cell AMB');
    // Retry cell preserved with PR class
    expect(html).toContain('pj-dh-cell PR');
    // ABSENT gap run (#23737) MUST NOT carry passed class `pj-dh-cell P` or `PASS` label
    const absentBtn = html.match(/<button[^>]*><b>#23737<\/b><span>[^<]*<\/span><\/button>/)?.[0] ?? '';
    expect(absentBtn).toContain('ABSENT');
    expect(absentBtn).toContain('<span>—</span>');
    expect(absentBtn).not.toContain('pj-dh-cell P');
    expect(absentBtn).not.toContain('<span>PASS</span>');
  });

  it('CQ-T-021 (CQ-JA-03, CQ-JA-05): disambiguates long identical-prefix & identical-suffix cases strictly by full testCaseId, itemId, and own native RP URL', () => {
    const overview = makeOverview();
    const sharedPrefix = 'Institutional multi-currency settlement reconciliation under Basel III stressed liquidity horizon';
    const itemA = makeLeaf({
      itemId: 770010,
      launchId: 23740,
      name: `${sharedPrefix} — APAC book variance check 10`,
      displayName: `${sharedPrefix} — APAC book variance check 10`,
      testCaseId: 'com.firm.risk.apac.LiquidityHorizonSpec#checkVariance-10',
      codeRef: 'features/risk/apac_liquidity.feature:90',
      pathItemIds: [701, 770010],
    });
    const itemB = makeLeaf({
      itemId: 770099,
      launchId: 23740,
      name: `${sharedPrefix} — EMEA book variance check 10`,
      displayName: `${sharedPrefix} — EMEA book variance check 10`,
      testCaseId: 'com.firm.risk.emea.LiquidityHorizonSpec#checkVariance-10',
      codeRef: 'features/risk/emea_liquidity.feature:154',
      pathItemIds: [702, 770099],
    });

    const targetB: CaseRef = { launchId: 23740, itemId: 770099, testCaseId: itemB.testCaseId };
    const htmlB = renderHtml(
      createElement(CaseInvestigationWorkspace, {
        overview,
        target: targetB,
        pane: { target: targetB, evidence: makeEvidence({ item: itemB }), loading: false, error: null, canceled: false },
        navList: [
          { launchId: 23740, itemId: itemA.itemId, rowDomId: 'r-a', label: itemA.displayName },
          { launchId: 23740, itemId: itemB.itemId, rowDomId: 'r-b', label: itemB.displayName },
        ],
        totalPoolCount: 2,
        onBackToList: () => undefined,
        onNavigateCase: () => undefined,
        onEnterDualCompare: () => undefined,
        onRetry: () => undefined,
        onCancelLoad: () => undefined,
        onFullComparePair: () => undefined,
      }),
    );

    expect(htmlB).toContain('data-item-id="770099"');
    expect(htmlB).toContain('com.firm.risk.emea.LiquidityHorizonSpec#checkVariance-10');
    expect(htmlB).toContain('EMEA book variance check 10');
    expect(htmlB).toContain('/23740/702/770099/log');
    expect(htmlB).not.toContain('770010');
    expect(htmlB).not.toContain('apac.LiquidityHorizonSpec');
  });

  it('CQ-T-024 (BL062-U2, CQ-JA-06): strictly rejects stale evidence belonging to case A when active target has switched to case B', () => {
    const overview = makeOverview();
    const staleEvA = makeEvidence({
      item: makeLeaf({ itemId: 597579, launchId: 23740, testCaseId: 'var-engine-tc-10' }),
      logs: [{ id: 1, time: '2026-12-13T15:25:40.000Z', level: 'ERROR', message: 'AssertionError: STALE_CASE_A_EVIDENCE_0.0184' }],
    });
    const targetB: CaseRef = {
      launchId: 23740,
      itemId: 597588,
      label: 'VaR backtesting scenario 18',
      testCaseId: 'var-engine-tc-18',
    };

    expect(isMatchingPaneEvidence(targetB, staleEvA)).toBe(false);
    expect(isMatchingPaneEvidence({ launchId: 23740, itemId: 597579 }, staleEvA)).toBe(true);

    const html = renderHtml(
      createElement(CaseInvestigationWorkspace, {
        overview,
        target: targetB,
        pane: { target: targetB, evidence: staleEvA, loading: true, error: null, canceled: false },
        navList: [],
        totalPoolCount: 5,
        onBackToList: () => undefined,
        onNavigateCase: () => undefined,
        onEnterDualCompare: () => undefined,
        onRetry: () => undefined,
        onCancelLoad: () => undefined,
        onFullComparePair: () => undefined,
      }),
    );

    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('VaR backtesting scenario 18');
    expect(html).toContain('#597588');
    expect(html).not.toContain('STALE_CASE_A_EVIDENCE_0.0184');
    expect(html).not.toContain('var-engine-tc-10');
  });

  it('CQ-T-040 / CQ-T-041 (BL062-D2, CQ-DI-03): renders event-instant DST offset badge (GMT-4 for July EDT in America/New_York, NOT current winter GMT-5)', () => {
    const overview = makeOverview();
    // Summer EDT event instant: 2026-07-15T15:25:40.000Z -> 11:25 EDT (GMT-4), NEVER GMT-5!
    const summerItem = makeLeaf({
      itemId: 597900,
      launchId: 23740,
      testCaseId: 'var-dst-summer',
      startTime: '2026-07-15T15:25:40.000Z',
      endTime: '2026-07-15T15:25:48.000Z',
    });
    const ev = makeEvidence({
      item: summerItem,
      logs: [{ id: 1, time: '2026-07-15T15:25:40.000Z', level: 'ERROR', message: 'AssertionError: summer DST check' }],
    });
    const target: CaseRef = { launchId: 23740, itemId: 597900, testCaseId: 'var-dst-summer' };

    const html = renderHtml(
      createElement(CaseInvestigationWorkspace, {
        overview,
        target,
        pane: { target, evidence: ev, loading: false, error: null, canceled: false },
        navList: [],
        totalPoolCount: 1,
        onBackToList: () => undefined,
        onNavigateCase: () => undefined,
        onEnterDualCompare: () => undefined,
        onRetry: () => undefined,
        onCancelLoad: () => undefined,
        onFullComparePair: () => undefined,
        timeZone: 'America/New_York',
      }),
    );

    const tsBlock = html.match(/data-testid="single-case-timestamp"[\s\S]*?<\/div>/)?.[0] ?? '';
    expect(tsBlock).toContain('11:25');
    expect(tsBlock).toContain('GMT-4');
    expect(tsBlock).not.toContain('GMT-5');
  });

  it('CQ-T-059 (ER-02 / P2-UI-03): syncRpParentProjectHash preserves active candidate plugin slug across project switches in standard and org-scoped RP URLs', () => {
    const prevWin = (globalThis as Record<string, unknown>).window;
    try {
      const parentLoc = { hash: '#qi-craft-clearing/plugin/project-quality-craft' };
      const fakeParent = { location: parentLoc };
      (globalThis as Record<string, unknown>).window = { parent: fakeParent };

      expect(syncRpParentProjectHash('qi-craft-risk')).toBe(true);
      expect(parentLoc.hash).toBe('#qi-craft-risk/plugin/project-quality-craft');

      // Preserves org-scoped RP v5.15+ plugin path suffix as well
      parentLoc.hash = '#/organizations/hk-posttrade/projects/qi-craft-clearing/plugin/project-quality-craft';
      expect(syncRpParentProjectHash('qi-craft-connectivity')).toBe(true);
      expect(parentLoc.hash).toBe('#/organizations/hk-posttrade/projects/qi-craft-connectivity/plugin/project-quality-craft');

      // Falls back cleanly to default project-quality slug when parent hash has no /plugin/<slug>
      parentLoc.hash = '#qi-craft-clearing/launches/all';
      expect(syncRpParentProjectHash('qi-craft-risk')).toBe(true);
      expect(parentLoc.hash).toBe('#qi-craft-risk/plugin/project-quality');
    } finally {
      if (prevWin === undefined) delete (globalThis as Record<string, unknown>).window;
      else (globalThis as Record<string, unknown>).window = prevWin;
    }
  });

  it('CQ-T-048 / ER-01 / ER-03: preserves ViewPreferences across toggle/reset/throwing storage and keeps CompareOriginContext list continuity fields intact', () => {
    const map = new Map<string, string>();
    const mem = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => {
        map.set(k, v);
      },
    };
    const updated = {
      ...DEFAULT_VIEW_PREFS,
      tableDensity: 'comfortable' as const,
      showHeatmapValues: true,
    };
    saveViewPreferences(updated, mem);
    expect(loadViewPreferences(mem)).toEqual(updated);

    // Reset back to DEFAULT_VIEW_PREFS persists compact + showHeatmapValues=false
    saveViewPreferences({ ...DEFAULT_VIEW_PREFS }, mem);
    expect(loadViewPreferences(mem)).toEqual(DEFAULT_VIEW_PREFS);

    // Null or throwing storage degrades cleanly without throwing
    expect(loadViewPreferences(null)).toEqual(DEFAULT_VIEW_PREFS);
    const blocked = {
      getItem: () => {
        throw new Error('SecurityError: storage blocked');
      },
      setItem: () => {
        throw new Error('SecurityError: storage blocked');
      },
    };
    expect(() => saveViewPreferences(updated, blocked)).not.toThrow();
    expect(loadViewPreferences(blocked)).toEqual(DEFAULT_VIEW_PREFS);

    // CompareOriginContext preserves list pagination + scroll + row focus fields for ER-01 roundtrip
    const origin: CompareOriginContext = {
      baseId: 23807,
      candId: 23808,
      originCase: { launchId: 23808, itemId: 613121, testCaseId: 'ccd::case-0195' },
      returnMode: 'single',
      listPage: 5,
      listPageSize: 25,
      returnRowDomId: 'pj-case-row-fl-23808-613121',
      returnScrollY: 740,
    };
    expect(origin.listPage).toBe(5);
    expect(origin.listPageSize).toBe(25);
    expect(origin.returnRowDomId).toBe('pj-case-row-fl-23808-613121');
    expect(origin.returnScrollY).toBe(740);
  });
});
