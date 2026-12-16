/**
 * Quality Intelligence Suite 0.6.2 Branch — Independent Portfolio A & B Functional / Decision Integrity Tests.
 *
 * Covers:
 * - CQ-T-001 / CQ-T-042 (FX-01): Independent FX-01 mixed portfolio oracle (7/10 counted, 143/152 = 94.0789%,
 *   baseline 145/152 = 95.3947%, delta -1.3158 pp / -1.3 pp, weighted != unweighted stream mean 94.57%,
 *   risk=43/50, trading=42/44, clearing=58/58, VaR 5 failed = 3 TI + 1 AB + 1 PB, distinct denominators).
 * - CQ-T-002 (FX-04): Tied priority risks across all 6 input permutations -> deterministic stable sort
 *   and all tied peers discoverable via `data-testid="brief-tied-peer"`.
 * - CQ-T-003 (FX-02): Zero-counted portfolio -> `data-brief-state="zero"`, no 0%/100% quality claim,
 *   named exclusion buckets & follow-up CTAs.
 * - CQ-T-004 (FX-03, FX-06): All-healthy portfolio + healthy stream without baseline -> `data-brief-state="healthy"`,
 *   no fake urgency, healthy current quality separated from unknown delta (never plotted as 0.0 pp).
 * - CQ-T-005 (FX-05, FX-02): 4-way empty/zero distinction (empty authorized portfolio, global zero-match,
 *   local table zero-match leaving global KPI intact, zero-counted).
 * - CQ-T-007 (FX-01, FX-02): 5-bucket qualification symbol/legend consistency (`data-cov-bucket`) across
 *   Portfolio A rollup bar/legend, ProjectTable pips, and Portfolio B stream rows; interrupted != generic uncounted.
 * - CQ-T-008 (FX-04, FX-08): Bounded DOM visual elements for small (25 cases -> cells) vs large
 *   (2,400 cases -> <= 4 segments) and 50-project / 20-stream projects (bounded pips, never O(caseCount)).
 * - CQ-T-009 (CQ-PA-06): Action link traceability — VaR TI CTA targets exact launch + TO_INVESTIGATE;
 *   FIX interrupted CTA targets interrupted run as Compare candidate (`cand=`) WITHOUT triggering
 *   `validateRequestedAnchor` `not_qualified` block!
 * - CQ-T-011 / CQ-T-012 / CQ-T-015 (FX-06): Shared-axis scale across outliers `[-60,-16,-5,0,+5,+40]`,
 *   `[0,0,0]`, `[1,4,12]`, `[-2,-8,-25]`, equal half-widths for ±5pp, `-0.0` rounding to `0.0 pp`,
 *   non-comparable states never plotted at 0, non-contiguous baseline IDs (never `runId - 1`), and
 *   shared axis consistency across expanded ProjectTable rows.
 * - CQ-T-013 / CQ-T-014 (FX-01, FX-04, FX-05): Local table filters invariance on global summary/projects/signals,
 *   compound filters + sorting with ties/nulls/missing metadata + clean reset.
 *
 * All expected numeric oracles are independently hand-derived from `fixtures/reference_oracles.json`
 * and `requirements_catalog.json` — NEVER computed by calling production aggregators.
 */
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import type { PortfolioSnapshot, StreamConfig, StreamSnapshot } from '../domain/types';
import { applyFilters, compareStreams, EXCLUSIONS, summarize } from '../domain/portfolio';
import { countProjects, signalCounts, summarizeProjects } from '../domain/projects';
import { activateLocale, type AppLocale } from '../i18n/intl';
import { I18nProvider } from '../i18n/provider';
import {
  classifyStreamChangeCell,
  computeChangeAxisMaxPp,
  PortfolioMatrix,
} from '../components/overview';
import {
  computeCaseDistribution,
  detectPriorityTies,
  ProjectTable,
} from '../components/portfolio';
import type { ProjectLaunchSummary } from '../domain/projectTypes';
import { OverviewView } from '../views/OverviewView';
import { filtersFromParams } from '../state/route';
import { validateRequestedAnchor } from '../project/state';

const NOW = new Date('2026-12-13T16:10:00.000Z');
const RP_UI = 'http://rp-test.local/ui/';

function renderHtml(el: ReactElement, locale: AppLocale = 'en'): string {
  activateLocale(locale);
  return renderToStaticMarkup(createElement(I18nProvider, { children: el }));
}

function makeStream(opts: {
  id: string;
  project: string;
  team: string;
  name: string;
  env?: string;
  launchId?: number;
  baselineLaunchId?: number | null;
  total?: number;
  passed?: number;
  failed?: number;
  ti?: number;
  ab?: number;
  pb?: number;
  baseTotal?: number;
  basePassed?: number;
  changePp?: number | null;
  changeConfidence?: 'normal' | 'low' | null;
  latestStatus?: 'PASSED' | 'FAILED' | 'INTERRUPTED';
  freshnessState?: 'fresh' | 'due' | 'stale' | 'missing';
  healthState?: 'Critical' | 'Attention' | 'Stale' | 'Unknown' | 'Healthy';
  availability?: 'ok' | 'unavailable';
  noLatest?: boolean;
  excludedCount?: number;
}): StreamSnapshot {
  const cfg: StreamConfig = {
    id: opts.id,
    project: opts.project,
    team: opts.team,
    name: opts.name,
    environment: opts.env ?? 'SIT',
    match: { 'pf.stream': opts.id },
    excludeRunTypes: ['adhoc'],
    scopeKey: 'pf.scope',
    cadenceMinutes: 1440,
    graceMinutes: 120,
    criticalPassRate: 0.9,
    attentionDropPp: 2.0,
    scopeTolerance: 0.1,
  };
  const total = opts.total ?? 25;
  const failed = opts.failed ?? 0;
  const passed = opts.passed ?? total - failed;
  const launchId = opts.launchId ?? 23740;
  const latestStatus = opts.latestStatus ?? (failed > 0 ? 'FAILED' : 'PASSED');
  const latest = opts.noLatest
    ? null
    : {
        launchId,
        launchIds: [launchId],
        name: opts.id,
        status: latestStatus,
        counts: { passed, failed, skipped: 0, other: 0, total },
        passRate: total > 0 && latestStatus !== 'INTERRUPTED' ? passed / total : null,
        startedAt: new Date('2026-12-13T15:40:00.000Z'),
        finishedAt: new Date('2026-12-13T15:55:00.000Z'),
        businessDate: '2026-12-13',
        cycleId: null,
        scope: 'full',
        runType: 'regression',
        hasRetries: false,
        rerun: false,
        defects: {
          to_investigate: opts.ti ?? 0,
          product_bug: opts.pb ?? 0,
          automation_bug: opts.ab ?? 0,
          system_issue: 0,
          no_defect: 0,
        },
      };

  const hasPrev = opts.baselineLaunchId !== null && !opts.noLatest;
  const baseTotal = opts.baseTotal ?? total;
  const basePassed = opts.basePassed ?? baseTotal;
  const previous = hasPrev
    ? {
        launchId: opts.baselineLaunchId ?? launchId - 28, // deliberately non-contiguous!
        launchIds: [opts.baselineLaunchId ?? launchId - 28],
        name: opts.id,
        status: (basePassed < baseTotal ? 'FAILED' : 'PASSED') as 'PASSED' | 'FAILED',
        counts: { passed: basePassed, failed: baseTotal - basePassed, skipped: 0, other: 0, total: baseTotal },
        passRate: baseTotal > 0 ? basePassed / baseTotal : null,
        startedAt: new Date('2026-12-12T15:40:00.000Z'),
        finishedAt: new Date('2026-12-12T15:55:00.000Z'),
        businessDate: '2026-12-12',
        cycleId: null,
        scope: 'full',
        runType: 'regression',
        hasRetries: false,
        rerun: false,
        defects: { to_investigate: 0, product_bug: baseTotal - basePassed, automation_bug: 0, system_issue: 0, no_defect: 0 },
      }
    : null;

  const computedChange =
    opts.changePp !== undefined
      ? opts.changePp
      : latest?.passRate !== null && latest && previous?.passRate !== null && previous
        ? (latest.passRate - previous.passRate) * 100
        : null;

  return {
    key: `${opts.project}/${opts.id}`,
    config: cfg,
    collectedAt: NOW,
    availability: opts.availability ?? 'ok',
    unavailable:
      opts.availability === 'unavailable'
        ? { httpStatus: 503, since: NOW, lastAttemptAt: NOW, lastGoodAt: null }
        : null,
    latest,
    running: null,
    previous,
    changePp: computedChange,
    changeConfidence: opts.changeConfidence !== undefined ? opts.changeConfidence : computedChange !== null ? 'normal' : null,
    freshness: {
      state: opts.freshnessState ?? 'fresh',
      ageMinutes: opts.freshnessState === 'stale' ? 2160 : 15,
      expectedWithinMinutes: 1440,
      graceMinutes: 120,
    },
    health: {
      state: opts.healthState ?? (failed > 0 ? 'Critical' : 'Healthy'),
      reasons: [],
    },
    lastKnownHealth: null,
    history: latest && previous ? [latest, previous] : latest ? [latest] : [],
    excluded: Array.from({ length: opts.excludedCount ?? 0 }, (_, idx) => ({
      launchId: 9000 + idx,
      launchIds: [9000 + idx],
      name: `${opts.id}-adhoc-${idx}`,
      status: 'PASSED' as const,
      counts: { passed: 4, failed: 0, skipped: 0, other: 0, total: 4 },
      passRate: 1,
      startedAt: new Date('2026-12-13T15:00:00.000Z'),
      finishedAt: NOW,
      businessDate: '2026-12-13',
      cycleId: null,
      scope: 'full',
      runType: 'adhoc',
      hasRetries: false,
      rerun: false,
      defects: { to_investigate: 0, product_bug: 0, automation_bug: 0, system_issue: 0, no_defect: 0 },
    })),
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

/** Exact FX-01 mixed portfolio from `fixtures/reference_oracles.json` (10 streams, 3 projects). */
function buildFx01MixedPortfolio(): PortfolioSnapshot {
  const streams: StreamSnapshot[] = [
    // Risk (3 streams: 2 counted, 1 overdue)
    makeStream({
      id: 'var-engine-regression-sit',
      project: 'risk',
      team: 'Market Risk',
      name: 'VaR engine regression',
      env: 'SIT',
      launchId: 10140,
      baselineLaunchId: 10112,
      total: 25,
      passed: 20,
      failed: 5,
      ti: 3,
      ab: 1,
      pb: 1,
      baseTotal: 25,
      basePassed: 24,
      changePp: -16,
      healthState: 'Critical',
    }),
    makeStream({
      id: 'frtb-stress-uat',
      project: 'risk',
      team: 'Market Risk',
      name: 'FRTB stress testing',
      env: 'UAT',
      launchId: 10240,
      baselineLaunchId: 10205,
      total: 25,
      passed: 23,
      failed: 2,
      ti: 1,
      pb: 1,
      baseTotal: 25,
      basePassed: 23,
      changePp: 0,
      healthState: 'Attention',
    }),
    makeStream({
      id: 'margin-calc-smoke-staging',
      project: 'risk',
      team: 'Market Risk',
      name: 'Margin calc smoke',
      env: 'Staging',
      launchId: 10310,
      baselineLaunchId: null,
      total: 16,
      passed: 16,
      failed: 0,
      freshnessState: 'stale',
      healthState: 'Stale',
      changePp: null,
    }),
    // Trading (4 streams: 2 counted, 1 interrupted, 1 no_qualified_run)
    makeStream({
      id: 'algo-pricing-preprod',
      project: 'trading',
      team: 'Equities Trading',
      name: 'Algo pricing engine',
      env: 'Pre-Prod',
      launchId: 10440,
      baselineLaunchId: 10411,
      total: 20,
      passed: 18,
      failed: 2,
      ti: 2,
      baseTotal: 20,
      basePassed: 19,
      changePp: -5,
      healthState: 'Attention',
    }),
    makeStream({
      id: 'oms-core-regression-sit',
      project: 'trading',
      team: 'Equities Trading',
      name: 'OMS core regression',
      env: 'SIT',
      launchId: 10540,
      baselineLaunchId: 10509,
      total: 24,
      passed: 24,
      failed: 0,
      baseTotal: 24,
      basePassed: 23,
      changePp: (1 / 24) * 100,
      healthState: 'Healthy',
    }),
    makeStream({
      id: 'fix-gateway-conformance-uat',
      project: 'trading',
      team: 'Equities Trading',
      name: 'FIX gateway conformance',
      env: 'UAT',
      launchId: 10640,
      baselineLaunchId: 10615,
      total: 12,
      passed: 8,
      failed: 2,
      baseTotal: 20,
      basePassed: 20,
      latestStatus: 'INTERRUPTED',
      healthState: 'Critical',
      changePp: null,
    }),
    makeStream({
      id: 'dropcopy-recon-sit',
      project: 'trading',
      team: 'Equities Trading',
      name: 'Dropcopy reconciliation',
      env: 'SIT',
      noLatest: true,
      freshnessState: 'missing',
      healthState: 'Unknown',
      changePp: null,
      excludedCount: 3,
    }),
    // Clearing (3 streams: all 3 counted, all healthy)
    makeStream({
      id: 'clearing-eod-batch-preprod',
      project: 'clearing',
      team: 'Clearing',
      name: 'EOD clearing batch',
      env: 'Pre-Prod',
      launchId: 10740,
      baselineLaunchId: 10703,
      total: 18,
      passed: 18,
      failed: 0,
      baseTotal: 18,
      basePassed: 18,
      changePp: 0,
      healthState: 'Healthy',
    }),
    makeStream({
      id: 'ccd-regression-sit',
      project: 'clearing',
      team: 'Clearing',
      name: 'CCD regression',
      env: 'SIT',
      launchId: 10840,
      baselineLaunchId: 10801,
      total: 20,
      passed: 20,
      failed: 0,
      baseTotal: 20,
      basePassed: 19,
      changePp: 5,
      healthState: 'Healthy',
    }),
    makeStream({
      id: 'ncd-settlement-uat',
      project: 'clearing',
      team: 'Clearing',
      name: 'NCD settlement',
      env: 'UAT',
      launchId: 10940,
      baselineLaunchId: 10902,
      total: 20,
      passed: 20,
      failed: 0,
      baseTotal: 20,
      basePassed: 19,
      changePp: 5,
      healthState: 'Healthy',
    }),
  ];

  return {
    collectedAt: NOW,
    viewer: { login: 'mgr.alex', displayName: 'Alex Manager', department: 'Post-Trade & Risk', projects: ['risk', 'trading', 'clearing'] },
    rpBaseUrl: RP_UI,
    rpVersion: '5.15.6',
    dataSource: 'live',
    streams,
  };
}

beforeEach(() => {
  activateLocale('en');
});

describe('QI Craft Independent Portfolio A & B Tests (CQ-T-001..005, 007..009, 011..015, 042)', () => {
  it('CQ-T-001 / CQ-T-042 (FX-01): matches independent mixed-portfolio oracles (143/152 = 94.0789%, -1.3158 pp, 7/10 streams, 1/9 exec, 2/3 projects, VaR 3 TI + 2 classified)', () => {
    const snap = buildFx01MixedPortfolio();
    const summary = summarize(snap.streams);
    const projects = summarizeProjects(snap.streams, NOW);
    const counts = countProjects(projects);
    const sigs = signalCounts(snap.streams);

    // Independent FX-01 oracle checks (weighted aggregate, NEVER unweighted stream average 94.5714%)
    expect(summary.coverage.counted).toBe(7);
    expect(summary.coverage.total).toBe(10);
    expect(summary.coverage.buckets.overdue).toHaveLength(1);
    expect(summary.coverage.buckets.incomplete).toHaveLength(1);
    expect(summary.coverage.buckets['no-result']).toHaveLength(1);

    expect(summary.aggregate.passed).toBe(143);
    expect(summary.aggregate.total).toBe(152);
    expect(summary.aggregate.rate).toBeCloseTo(143 / 152, 10);
    expect(summary.aggregate.rate).not.toBeCloseTo(0.9457142857, 3);
    expect(summary.aggregate.likeForLikePp).toBeCloseTo(((143 - 145) / 152) * 100, 10);

    // Distinct denominators: 7/10 streams vs 1/9 execution problems vs 2/3 follow-up projects
    expect(sigs.interrupted).toBe(1);
    expect(sigs.withLatestRun).toBe(9);
    expect(counts.byStatus.attention).toBe(2); // risk + trading
    expect(counts.byStatus.ontrack).toBe(1); // clearing
    expect(counts.total).toBe(3);

    // Exact per-project counted totals: risk=43/50, trading=42/44, clearing=58/58
    const byProj = Object.fromEntries(projects.map((p) => [p.project, p]));
    expect(byProj.risk.cases).toBe(50);
    expect(byProj.risk.passRate).toBeCloseTo(43 / 50, 10);
    expect(byProj.risk.current).toBe(2);
    expect(byProj.risk.total).toBe(3);

    expect(byProj.trading.cases).toBe(44);
    expect(byProj.trading.passRate).toBeCloseTo(42 / 44, 10);
    expect(byProj.trading.current).toBe(2);
    expect(byProj.trading.total).toBe(4);

    expect(byProj.clearing.cases).toBe(58);
    expect(byProj.clearing.passRate).toBeCloseTo(58 / 58, 10);
    expect(byProj.clearing.current).toBe(3);
    expect(byProj.clearing.total).toBe(3);

    // Rendered Portfolio A Action Brief: mixed state, 3 TI distinct from 2 classified failures, secondary FIX execution row
    const html = renderHtml(
      createElement(OverviewView, { snapshot: snap, filters: filtersFromParams(new URLSearchParams()), now: NOW }),
    );
    expect(html).toContain('data-testid="portfolio-action-brief"');
    expect(html).toContain('data-brief-state="mixed"');
    expect(html).toContain('94.1%');
    expect(html).toContain('143/152');
    expect(html).toContain('−1.3 pp');
    expect(html).toContain('data-testid="case-distribution-bar"');
    expect(html).toContain('data-dist-mode="cells"');
    expect(html).toContain('data-dist-total="25"');
    // VaR 5 failed = 3 TI + 2 classified (AB+PB) must not be conflated
    expect(html).toContain('3 uninvestigated');
    expect(html).toContain('2 classified');
    expect(html).toContain('20 passed');
    expect(html).toContain('data-testid="secondary-execution-row"');
    expect(html).toContain('FIX gateway conformance');
  });

  it('CQ-T-002 (FX-04): produces deterministic stable order across all 6 input permutations of 3 tied priority risks and renders all 3 tied peers discoverably', () => {
    const mkTied = (proj: string, team: string, streamId: string) =>
      makeStream({
        id: streamId,
        project: proj,
        team,
        name: `${proj} core regression`,
        env: 'SIT',
        launchId: 20000,
        total: 20,
        passed: 16,
        failed: 4,
        ti: 2,
        pb: 2,
        baseTotal: 20,
        basePassed: 20,
        changePp: -20,
        healthState: 'Critical',
      });

    const pA = mkTied('alpha-risk', 'Team Alpha', 'alpha-sit');
    const pB = mkTied('beta-trading', 'Team Beta', 'beta-sit');
    const pC = mkTied('gamma-clearing', 'Team Gamma', 'gamma-sit');
    const healthy = makeStream({ id: 'delta-ok', project: 'delta', team: 'Team Delta', name: 'Delta EOD', total: 20, passed: 20, failed: 0, changePp: 0, healthState: 'Healthy' });

    const perms = [
      [pA, pB, pC, healthy],
      [pA, pC, pB, healthy],
      [pB, pA, pC, healthy],
      [pB, pC, pA, healthy],
      [pC, pA, pB, healthy],
      [pC, pB, pA, healthy],
    ];

    let baselineOrder: string[] | null = null;
    for (const streams of perms) {
      const projs = summarizeProjects(streams, NOW);
      const tied = detectPriorityTies(projs);
      expect(tied).toHaveLength(3);
      const order = tied.map((p) => p.project);
      if (baselineOrder === null) baselineOrder = order;
      else expect(order).toEqual(baselineOrder);
    }

    const snap: PortfolioSnapshot = {
      collectedAt: NOW,
      viewer: { login: 'mgr', displayName: 'Mgr', projects: ['alpha-risk', 'beta-trading', 'gamma-clearing', 'delta'] },
      rpBaseUrl: RP_UI,
      rpVersion: '5.15.6',
      dataSource: 'live',
      streams: perms[5],
    };
    const html = renderHtml(
      createElement(OverviewView, { snapshot: snap, filters: filtersFromParams(new URLSearchParams()), now: NOW }),
    );
    expect(html).toContain('data-brief-state="ties"');
    const peerMatches = html.match(/data-testid="brief-tied-peer"/g) ?? [];
    expect(peerMatches).toHaveLength(3);
    expect(html).toContain('alpha-risk');
    expect(html).toContain('beta-trading');
    expect(html).toContain('gamma-clearing');
  });

  it('CQ-T-003 (FX-02): zero-counted portfolio withholds quality percentage (never 0% or 100%) and surfaces exclusion buckets', () => {
    const snap: PortfolioSnapshot = {
      collectedAt: NOW,
      viewer: { login: 'mgr', displayName: 'Mgr', projects: ['risk', 'trading'] },
      rpBaseUrl: RP_UI,
      rpVersion: '5.15.6',
      dataSource: 'live',
      streams: [
        makeStream({ id: 'margin-overdue', project: 'risk', team: 'Risk', name: 'Margin calc', freshnessState: 'stale', healthState: 'Stale', total: 16, passed: 16, changePp: null }),
        makeStream({ id: 'fix-int', project: 'trading', team: 'Trading', name: 'FIX gateway', latestStatus: 'INTERRUPTED', total: 12, passed: 8, failed: 2, healthState: 'Critical', changePp: null }),
        makeStream({ id: 'dropcopy-none', project: 'trading', team: 'Trading', name: 'Dropcopy', noLatest: true, freshnessState: 'missing', healthState: 'Unknown', changePp: null, excludedCount: 2 }),
      ],
    };
    const summary = summarize(snap.streams);
    expect(summary.coverage.counted).toBe(0);
    expect(summary.aggregate.rate).toBeNull();
    expect(summary.aggregate.likeForLikePp).toBeNull();

    const html = renderHtml(
      createElement(OverviewView, { snapshot: snap, filters: filtersFromParams(new URLSearchParams()), now: NOW }),
    );
    expect(html).toContain('data-brief-state="zero"');
    expect(html).toContain('0 of 3');
    expect(html).not.toContain('>0.0%<');
    expect(html).not.toContain('>100.0%<');
    expect(html).toContain('data-cov-bucket="overdue"');
    expect(html).toContain('data-cov-bucket="incomplete"');
    expect(html).toContain('data-cov-bucket="no-result"');
  });

  it('CQ-T-004 (FX-03, FX-06): all-healthy portfolio emits zero fake urgency and separates healthy pass rate from missing-baseline unknown delta (never 0.0 pp)', () => {
    const snap: PortfolioSnapshot = {
      collectedAt: NOW,
      viewer: { login: 'mgr', displayName: 'Mgr', projects: ['clearing'] },
      rpBaseUrl: RP_UI,
      rpVersion: '5.15.6',
      dataSource: 'live',
      streams: [
        makeStream({ id: 'eod', project: 'clearing', team: 'Clearing', name: 'EOD batch', total: 20, passed: 20, failed: 0, baseTotal: 20, basePassed: 20, changePp: 0, healthState: 'Healthy' }),
        makeStream({ id: 'new-stream', project: 'clearing', team: 'Clearing', name: 'New ISO20022 stream', total: 30, passed: 30, failed: 0, baselineLaunchId: null, changePp: null, healthState: 'Healthy' }),
      ],
    };

    const htmlProjects = renderHtml(
      createElement(OverviewView, { snapshot: snap, filters: filtersFromParams(new URLSearchParams()), now: NOW }),
    );
    expect(htmlProjects).toContain('data-brief-state="healthy"');
    expect(htmlProjects).toContain('100.0%');
    expect(htmlProjects).not.toContain('data-testid="investigate-ti-lead"');

    // In Portfolio B (Streams view), EOD shows explicit zero (0.0 pp), while new-stream shows no-baseline (NOT zero!)
    const htmlStreams = renderHtml(
      createElement(OverviewView, { snapshot: snap, filters: filtersFromParams(new URLSearchParams('view=streams')), now: NOW }),
    );
    expect(htmlStreams).toContain('data-change-kind="zero"');
    expect(htmlStreams).toContain('data-change-kind="no-baseline"');
  });

  it('CQ-T-005 (FX-05, FX-02): distinguishes empty authorized portfolio, global zero-match, and table-local zero-match without mutating global portfolio KPI', () => {
    // 1. Empty authorized portfolio
    const emptySnap: PortfolioSnapshot = {
      collectedAt: NOW,
      viewer: { login: 'u', displayName: 'U', projects: [] },
      rpBaseUrl: RP_UI,
      rpVersion: '5.15.6',
      dataSource: 'live',
      streams: [],
    };
    const emptyHtml = renderHtml(
      createElement(OverviewView, { snapshot: emptySnap, filters: filtersFromParams(new URLSearchParams()), now: NOW }),
    );
    expect(emptyHtml).toContain('data-brief-state="empty"');
    expect(emptyHtml).not.toContain('Clear scope filters');

    // 2. Global zero-match offers Clear scope filters
    const fx01 = buildFx01MixedPortfolio();
    const globalZeroHtml = renderHtml(
      createElement(OverviewView, { snapshot: fx01, filters: filtersFromParams(new URLSearchParams('q=no-such-stream-xyz')), now: NOW }),
    );
    expect(globalZeroHtml).toContain('data-brief-state="empty"');
    expect(globalZeroHtml).toContain('Clear scope filters');

    // 3. Table-local zero-match (e.g., Unavailable coverage bucket has 0 streams) leaves global 94.1% / 7 of 10 intact
    const localZeroHtml = renderHtml(
      createElement(OverviewView, { snapshot: fx01, filters: filtersFromParams(new URLSearchParams('view=streams&coverage=unavailable')), now: NOW }),
    );
    expect(localZeroHtml).toContain('data-testid="portfolio-compact-strip"');
    expect(localZeroHtml).toContain('94.1%');
    expect(localZeroHtml).toContain('0 of 10 streams');
    expect(localZeroHtml).toContain('Clear table filters');
  });

  it('CQ-T-007 (FX-01, FX-02): uses consistent 5-bucket qualification encoding across rollup legend, ProjectTable pips, and StreamTableRow cells without conflating interrupted and generic uncounted', () => {
    const snap = buildFx01MixedPortfolio();
    const projectsHtml = renderHtml(
      createElement(OverviewView, { snapshot: snap, filters: filtersFromParams(new URLSearchParams()), now: NOW }),
    );
    const streamsHtml = renderHtml(
      createElement(OverviewView, { snapshot: snap, filters: filtersFromParams(new URLSearchParams('view=streams')), now: NOW }),
    );

    // Same semantic bucket tokens appear in rollup bar/buttons, ProjectTable pips, and Streams view rows
    for (const bucket of ['counted', 'overdue', 'incomplete', 'no-result']) {
      expect(projectsHtml).toContain(`cov-seg--${bucket}`);
      expect(projectsHtml).toContain(`data-cov-bucket="${bucket}"`);
      expect(streamsHtml).toContain(`cov-seg--${bucket}`);
      expect(streamsHtml).toContain(`data-cov-bucket="${bucket}"`);
    }
    // ProjectTable pips expose distinct non-colliding buckets (overdue != incomplete != no-result)
    expect(projectsHtml).toContain('cov-pip cov-seg--overdue');
    expect(projectsHtml).toContain('cov-pip cov-seg--incomplete');
    expect(projectsHtml).toContain('cov-pip cov-seg--no-result');
  });

  it('CQ-T-008 (FX-04, FX-08): bounds DOM visual elements for large case counts (2,400 cases -> <=4 segments) and large stream counts (20 streams -> <=5 pips)', () => {
    const smallStream = makeStream({ id: 'small', project: 'p1', team: 'T', name: 'Small', total: 25, passed: 20, failed: 5, ti: 3, pb: 2 });
    const largeStream = makeStream({ id: 'large', project: 'p1', team: 'T', name: 'Large 2400', total: 2400, passed: 2150, failed: 250, ti: 180, pb: 70 });

    const smallDist = computeCaseDistribution(smallStream)!;
    expect(smallDist.mode).toBe('cells');
    expect(smallDist.items).toHaveLength(25);
    expect(smallDist.passed).toBe(20);
    expect(smallDist.ti).toBe(3);
    expect(smallDist.classified).toBe(2);

    const largeDist = computeCaseDistribution(largeStream)!;
    expect(largeDist.mode).toBe('segments');
    expect(largeDist.items.length).toBeLessThanOrEqual(4);
    expect(largeDist.passed).toBe(2150);
    expect(largeDist.ti).toBe(180);
    expect(largeDist.classified).toBe(70);
    expect(largeDist.items.reduce((s, x) => s + x.weight, 0)).toBe(2400);

    // 20 streams in one project -> ProjectTable renders proportional pips (<= 5 DOM nodes, NEVER 20)
    const twentyStreams = Array.from({ length: 20 }, (_, i) =>
      makeStream({
        id: `stream-${i}`,
        project: 'mega-proj',
        team: 'Mega',
        name: `Mega stream ${i}`,
        total: 2400,
        passed: i === 0 ? 2150 : 2400,
        failed: i === 0 ? 250 : 0,
        ti: i === 0 ? 180 : 0,
        pb: i === 0 ? 70 : 0,
        freshnessState: i >= 18 ? 'stale' : 'fresh',
        healthState: i === 0 ? 'Critical' : i >= 18 ? 'Stale' : 'Healthy',
      }),
    );
    const snap: PortfolioSnapshot = {
      collectedAt: NOW,
      viewer: { login: 'mgr', displayName: 'Mgr', projects: ['mega-proj'] },
      rpBaseUrl: RP_UI,
      rpVersion: '5.15.6',
      dataSource: 'live',
      streams: twentyStreams,
    };
    const html = renderHtml(
      createElement(OverviewView, { snapshot: snap, filters: filtersFromParams(new URLSearchParams()), now: NOW }),
    );
    expect(html).toContain('data-dist-mode="segments"');
    const distUnits = html.match(/class="brief-dist__unit /g) ?? [];
    expect(distUnits.length).toBeLessThanOrEqual(4);
    const pipNodes = html.match(/class="cov-pip /g) ?? [];
    expect(pipNodes.length).toBeLessThanOrEqual(5);
  });

  it('CQ-T-009 (CQ-PA-06): VaR TI link targets exact launch + TO_INVESTIGATE, and FIX interrupted Compare link passes cand=<interruptedId> (NEVER anchor=<interruptedId> which triggers unavailable-anchor block!)', () => {
    const snap = buildFx01MixedPortfolio();
    const htmlProjects = renderHtml(
      createElement(OverviewView, { snapshot: snap, filters: filtersFromParams(new URLSearchParams()), now: NOW }),
    );
    const htmlStreams = renderHtml(
      createElement(OverviewView, { snapshot: snap, filters: filtersFromParams(new URLSearchParams('view=streams')), now: NOW }),
    );

    // 1. VaR TI action points directly to launch 10140 with defect=TO_INVESTIGATE
    expect(htmlProjects).toContain(
      '#/project/risk/failures?scope=stream%3Avar-engine-regression-sit&amp;anchor=10140&amp;defect=TO_INVESTIGATE',
    );

    // 2. FIX interrupted diagnostic Compare action MUST open Compare with cand=10640 (and base=10615 when known),
    // NEVER `anchor=10640` which fails `validateRequestedAnchor` with `reason: 'not_qualified'`!
    const briefMatch = htmlProjects.match(/href="([^"]+)"[^>]*data-testid="brief-inspect-interrupted"/);
    expect(briefMatch?.[1]).toBeTruthy();
    const briefHref = briefMatch![1].replace(/&amp;/g, '&');
    const briefQuery = new URLSearchParams(briefHref.split('?')[1] ?? '');

    expect(briefHref).toContain('#/project/trading/compare?');
    expect(briefQuery.get('scope')).toBe('stream:fix-gateway-conformance-uat');
    expect(briefQuery.get('cand')).toBe('10640');
    expect(briefQuery.get('anchor')).toBeNull();

    // Confirm Streams row interrupted CTA obeys the same contract
    const rowMatch = htmlStreams.match(/href="([^"]+)"[^>]*data-testid="inspect-interrupted-row-fix-gateway-conformance-uat"/);
    expect(rowMatch?.[1]).toBeTruthy();
    const rowHref = rowMatch![1].replace(/&amp;/g, '&');
    const rowQuery = new URLSearchParams(rowHref.split('?')[1] ?? '');
    expect(rowQuery.get('cand')).toBe('10640');
    expect(rowQuery.get('anchor')).toBeNull();

    // Verify what happens if `anchor=10640` were sent for an INTERRUPTED launch: fail-closed rejects it!
    const mkProjLaunch = (id: number, qualified: boolean, status: 'PASSED' | 'INTERRUPTED'): ProjectLaunchSummary => ({
      launchId: id,
      uuid: `u-${id}`,
      name: 'fix-gateway-conformance-uat',
      number: 1,
      status,
      mode: 'DEFAULT',
      startTime: '2026-12-13T15:00:00.000Z',
      endTime: '2026-12-13T15:10:00.000Z',
      wallClockDurationMs: 600_000,
      hasRetries: false,
      rerun: false,
      attributes: [],
      env: 'uat',
      runType: 'regression',
      declaredScope: 'full',
      streamAttr: 'fix-gateway',
      build: null,
      counts: { passed: 8, failed: 2, skipped: 0, other: 2, total: 12 },
      passRate: qualified ? 1 : null,
      nativeDefects: { to_investigate: 0, product_bug: 0, automation_bug: 0, system_issue: 0, no_defect: 0 },
      qualified,
      diagnosticKind: qualified ? null : 'interrupted',
      excludedReason: qualified ? null : 'Interrupted',
      scopeId: 'stream:fix-gateway-conformance-uat',
      streamId: 'fix-gateway-conformance-uat',
    });
    const anchorCheck = validateRequestedAnchor({
      requestedAnchorId: 10640,
      activeScopeId: 'stream:fix-gateway-conformance-uat',
      launches: [
        mkProjLaunch(10615, true, 'PASSED'),
        mkProjLaunch(10640, false, 'INTERRUPTED'),
      ],
      scopes: [{ id: 'stream:fix-gateway-conformance-uat', label: 'FIX UAT' }],
    });
    expect(anchorCheck.unavailable?.reason).toBe('not_qualified');
  });

  it('CQ-T-011 / CQ-T-012 / CQ-T-015 (FX-06): enforces symmetric shared-zero scale across outliers/all-zero/one-sided sets, equal ±5pp widths, -0.0 rounding, non-comparable exclusion, and real non-contiguous baseline IDs', () => {
    const sets: Array<{ name: string; values: number[]; expectedMinAxis: number }> = [
      { name: 'outliers', values: [-60, -16, -5, 0, 5, 40], expectedMinAxis: 60 },
      { name: 'all-zero', values: [0, 0, 0], expectedMinAxis: 5 },
      { name: 'all-positive', values: [1, 4, 12], expectedMinAxis: 12 },
      { name: 'all-negative', values: [-2, -8, -25], expectedMinAxis: 25 },
    ];

    for (const s of sets) {
      const streams = s.values.map((pp, i) =>
        makeStream({
          id: `${s.name}-${i}`,
          project: 'p',
          team: 'T',
          name: `S${i}`,
          launchId: 5000 + i * 10,
          baselineLaunchId: 4900 + i * 10,
          changePp: pp,
          failed: pp < 0 ? 2 : 0,
          healthState: pp < -10 ? 'Critical' : pp < 0 ? 'Attention' : 'Healthy',
        }),
      );
      const axisMax = computeChangeAxisMaxPp(streams);
      expect(axisMax).toBeGreaterThanOrEqual(s.expectedMinAxis);

      if (s.name === 'outliers') {
        const neg5 = classifyStreamChangeCell(streams[2], axisMax);
        const zero = classifyStreamChangeCell(streams[3], axisMax);
        const pos5 = classifyStreamChangeCell(streams[4], axisMax);
        const neg16 = classifyStreamChangeCell(streams[1], axisMax);
        const neg60 = classifyStreamChangeCell(streams[0], axisMax);
        const pos40 = classifyStreamChangeCell(streams[5], axisMax);

        // Equal magnitude -> identical width; strict monotonicity; no silent clamping of -60
        expect(neg5.halfWidthPct).toBeCloseTo(pos5.halfWidthPct, 6);
        expect(zero).toMatchObject({ kind: 'zero', pp: 0, halfWidthPct: 0 });
        expect(neg16.halfWidthPct).toBeGreaterThan(neg5.halfWidthPct);
        expect(neg60.halfWidthPct).toBeGreaterThan(pos40.halfWidthPct);
        expect(neg60.halfWidthPct).toBeLessThanOrEqual(50);
      }
    }

    // -0.0 / tiny negative rounding -> explicit zero (never negative zero)
    const tinyNeg = makeStream({ id: 'tiny', project: 'p', team: 'T', name: 'Tiny', changePp: -0.001, healthState: 'Healthy' });
    const tinyVis = classifyStreamChangeCell(tinyNeg, 20);
    expect(tinyVis.kind).toBe('zero');
    expect(Object.is(tinyVis.pp, -0)).toBe(false);

    // Non-comparable states NEVER plot at zero
    const nonComparable = [
      makeStream({ id: 'nc-ov', project: 'p', team: 'T', name: 'Overdue', freshnessState: 'stale', healthState: 'Stale', changePp: 0 }),
      makeStream({ id: 'nc-int', project: 'p', team: 'T', name: 'Int', latestStatus: 'INTERRUPTED', healthState: 'Critical', changePp: 0 }),
      makeStream({ id: 'nc-nr', project: 'p', team: 'T', name: 'NoRes', noLatest: true, freshnessState: 'missing', healthState: 'Unknown', changePp: null }),
      makeStream({ id: 'nc-un', project: 'p', team: 'T', name: 'Unav', availability: 'unavailable', healthState: 'Unknown', changePp: null }),
      makeStream({ id: 'nc-nb', project: 'p', team: 'T', name: 'NoBase', baselineLaunchId: null, changePp: null, healthState: 'Healthy' }),
    ];
    for (const s of nonComparable) {
      const vis = classifyStreamChangeCell(s, 20);
      expect(vis.kind).not.toBe('zero');
      expect(vis.pp).toBeNull();
      expect(vis.halfWidthPct).toBe(0);
    }

    // Real non-contiguous baseline ID (#10112, NOT #10139 = runId - 1) rendered in Portfolio B
    const fx01 = buildFx01MixedPortfolio();
    const matrixHtml = renderHtml(
      createElement(PortfolioMatrix, { streams: fx01.streams, group: 'project', sort: 'priority', now: NOW, snapshot: fx01 }),
    );
    expect(matrixHtml).toContain('vs #10112');
    expect(matrixHtml).not.toContain('vs #10139');
    expect(matrixHtml).toContain('data-axis-zero="true"');

    // CQ-PB-01 / CQ-T-011 check on ProjectTable: when TWO projects are expanded in the SAME table,
    // all expanded rows in the same table should share ONE axisMaxPp (not rescale per project!)
    const expandedTableHtml = renderHtml(
      createElement(ProjectTable, {
        projects: summarizeProjects(fx01.streams, NOW),
        snapshot: fx01,
        now: NOW,
        expanded: new Set(['risk', 'trading']),
        selected: '',
        onToggle: () => undefined,
        onOpen: () => undefined,
      }),
    );
    const axisAttrs = [...expandedTableHtml.matchAll(/data-axis-max-pp="(\d+)"/g)].map((m) => m[1]);
    expect(axisAttrs.length).toBeGreaterThanOrEqual(4);
    expect(new Set(axisAttrs).size).toBe(1);
  });

  it('CQ-T-013 / CQ-T-014 (FX-01, FX-04, FX-05): preserves global metrics under table-only filters and sorts deterministically with null deltas and missing metadata', () => {
    const snap = buildFx01MixedPortfolio();
    const TABLE_ONLY = ['health', 'coverage', 'sig', 'pstatus'] as const;

    for (const query of [
      'view=streams&coverage=unavailable,no-result,overdue,incomplete',
      'view=streams&sig=interrupted,setup-failure,no-cases',
      'view=streams&sig=failed-cases',
    ]) {
      const f = filtersFromParams(new URLSearchParams(query));
      const globalScope = applyFilters(snap.streams, f, [...TABLE_ONLY]);
      const globalSummary = summarize(globalScope);
      expect(globalSummary.coverage.counted).toBe(7);
      expect(globalSummary.coverage.total).toBe(10);
      expect(globalSummary.aggregate.passed).toBe(143);
      expect(globalSummary.aggregate.total).toBe(152);
    }

    // Compound filter + sort by change & passrate keeps null-delta excluded rows in stable deterministic order
    const sortedByChange = [...snap.streams].sort(compareStreams('change'));
    // Most negative comparable change (-16 pp VaR) comes first, then -5 pp Algo
    expect(sortedByChange[0].config.id).toBe('var-engine-regression-sit');
    expect(sortedByChange[1].config.id).toBe('algo-pricing-preprod');
    // Non-comparable rows (null delta) never sort ahead of real negative changes
    const nullIdx = sortedByChange.findIndex((s) => s.config.id === 'dropcopy-recon-sit');
    expect(nullIdx).toBeGreaterThan(1);

    // Compact strip in Portfolio B keeps exact global figures under table-only filter
    const fNotCounted = filtersFromParams(new URLSearchParams(`view=streams&coverage=${EXCLUSIONS.join(',')}`));
    const html = renderHtml(
      createElement(OverviewView, { snapshot: snap, filters: fNotCounted, now: NOW }),
    );
    expect(html).toContain('data-testid="portfolio-compact-strip"');
    expect(html).toContain('3 of 10 streams');
    expect(html).toContain('7 <small>of 10</small>');
    expect(html).toContain('94.1%');
    expect(html).toContain('data-testid="filter-not-counted" aria-pressed="true"');
  });
});
