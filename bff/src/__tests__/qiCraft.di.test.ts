/**
 * Quality Intelligence Suite 0.6.2 Branch — Independent BFF Functional & Decision Integrity Tests.
 *
 * Covers:
 * - CQ-T-038 / CQ-T-039 (BL062-D1, FX-10): Full HTTP + service F1 20-case reconciliation including
 *   RP native `failed=4` (2 actual FAILED + 2 INTERRUPTED folded), `exactMatchedObservedCount=12`
 *   vs `uniqueMatchedCount=10`, `10 + 2 + 8 = 20`, withheld official delta & duration delta, and
 *   sibling non-3x3 statuses (`STOPPED`, `CANCELLED`, `FAILED->INTERRUPTED`).
 * - CQ-T-036 (FX-09): Duplicate native `testCaseId`, `Aa`/`BB` 32-bit hash collision, missing ID,
 *   and immutability of ambiguity even when metadata slice contains only 1 of 2 duplicate records.
 * - CQ-T-032 / CQ-T-044 (FX-13, UJ-ACCESS-01): Dual-case independent evidence fetch isolation,
 *   read-only GET-only upstream enforcement, zero token leakage, cross-viewer cache isolation,
 *   and immediate 403 fail-closed eviction on revocation.
 * - CQ-T-051 / CQ-T-055 (CQ-SH-05, CQ-RG-02): Static scan proving zero hardcoded sample run/item
 *   IDs or prototype assertions in production source (`bff/src`, `prototype/src`), and Overview R6
 *   exclusion check.
 *
 * All expected values are derived independently from `fixtures/reference_oracles.json` and
 * `requirements_catalog.json` — never from production functions.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import type { PortfolioConfig } from '../config';
import { evaluateComparisonEligibility, reconcileLaunchPair } from '../project/reconcile';
import { ProjectQualityService } from '../project/service';
import { ReportPortalClient } from '../rpClient';
import { createPortfolioServer } from '../server';
import { PortfolioService } from '../service';
import type {
  CompareDto,
  ItemEvidenceDto,
  LeafStatus,
  LeafTestItem,
  ProjectLaunchSummary,
} from '../../../prototype/src/domain/projectTypes';

interface FakeRpUser {
  token: string;
  userId: string;
  fullName: string;
  userRole: 'USER' | 'ADMINISTRATOR';
  assignedProjects: Record<string, { projectId: number; projectRole: string; entryType: string }>;
}

interface FakeRpLaunch {
  id: number;
  name: string;
  number: number;
  status: string;
  mode: 'DEFAULT' | 'DEBUG';
  startTime: string;
  endTime: string;
  attributes: Array<{ key: string; value: string }>;
  statistics: {
    executions: { total: number; passed?: number; failed?: number; skipped?: number };
    defects?: Record<string, Record<string, number>>;
  };
}

interface FakeRpItem {
  id: number;
  launchId: number;
  name: string;
  type: 'STEP' | 'TEST';
  status: string;
  hasStats: boolean;
  hasChildren: boolean;
  startTime: string;
  endTime: string;
  testCaseId?: string | null;
  testCaseHash?: number;
  codeRef?: string;
  attributes?: Array<{ key: string; value: string }>;
  issue?: { issueType: string; comment?: string };
  statistics: { executions: Record<string, number> };
  pathNames?: { itemPaths: Array<{ id: number; name: string }> };
}

class MiniFakeRpServer {
  private server: Server | null = null;
  public port = 0;
  public users = new Map<string, FakeRpUser>();
  public launchesByProject = new Map<string, FakeRpLaunch[]>();
  public itemsByProject = new Map<string, FakeRpItem[]>();
  public logsByItem = new Map<number, Array<{ id: number; time: string; level: string; message: string }>>();
  public observedMethods: string[] = [];

  async start(): Promise<void> {
    this.server = createServer((req: IncomingMessage, res: ServerResponse) => {
      this.observedMethods.push(req.method ?? 'UNKNOWN');
      const send = (status: number, body: unknown) => {
        const buf = Buffer.from(JSON.stringify(body));
        res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': buf.length });
        res.end(buf);
      };
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      const p = url.pathname;
      if (p === '/api/info') return send(200, { build: { name: 'API Service', version: '5.15.6' } });

      const auth = req.headers.authorization ?? '';
      const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
      const user = this.users.get(token);
      if (!user) return send(401, { error: 'unauthorized' });

      if (p === '/api/users') {
        return send(200, {
          userId: user.userId,
          fullName: user.fullName,
          userRole: user.userRole,
          assignedProjects: user.assignedProjects,
        });
      }

      const projMatch = /^\/api\/v1\/project\/([^/]+)$/.exec(p);
      if (projMatch) {
        const proj = decodeURIComponent(projMatch[1]);
        if (!user.assignedProjects[proj]) return send(403, { error: 'forbidden' });
        return send(200, {
          projectName: proj,
          configuration: {
            subTypes: {
              TO_INVESTIGATE: [{ locator: 'ti001', typeRef: 'TO_INVESTIGATE', longName: 'To Investigate', shortName: 'TI', color: '#ffb74d' }],
              PRODUCT_BUG: [{ locator: 'pb001', typeRef: 'PRODUCT_BUG', longName: 'Product Bug', shortName: 'PB', color: '#e53935' }],
              AUTOMATION_BUG: [{ locator: 'ab001', typeRef: 'AUTOMATION_BUG', longName: 'Automation Bug', shortName: 'AB', color: '#f59e0b' }],
            },
          },
        });
      }

      const v1 = /^\/api\/v1\/([^/]+)\/(.+)$/.exec(p);
      if (!v1) return send(404, { error: 'not_found' });
      const proj = decodeURIComponent(v1[1]);
      const rest = v1[2];
      if (!user.assignedProjects[proj]) return send(403, { error: 'access_denied' });

      if (rest === 'launch/mode') {
        return send(200, { content: [], page: { number: 1, size: 50, totalElements: 0, totalPages: 1 } });
      }
      const launchById = /^launch\/(\d+)$/.exec(rest);
      if (launchById) {
        const hit = (this.launchesByProject.get(proj) ?? []).find((l) => l.id === Number(launchById[1]));
        return hit ? send(200, hit) : send(404, { error: 'launch_not_found' });
      }
      if (rest === 'launch') {
        const list = [...(this.launchesByProject.get(proj) ?? [])].sort(
          (a, b) => Date.parse(b.endTime) - Date.parse(a.endTime),
        );
        return send(200, { content: list, page: { number: 1, size: 100, totalElements: list.length, totalPages: 1 } });
      }
      if (rest === 'item/history') {
        return send(200, { content: [], page: { number: 1, size: 30, totalElements: 0, totalPages: 1 } });
      }
      const itemById = /^item\/(\d+)$/.exec(rest);
      if (itemById) {
        const hit = (this.itemsByProject.get(proj) ?? []).find((it) => it.id === Number(itemById[1]));
        return hit ? send(200, hit) : send(404, { error: 'item_not_found' });
      }
      if (rest === 'item') {
        const lid = Number(url.searchParams.get('filter.eq.launchId') || 0);
        const eqId = Number(url.searchParams.get('filter.eq.id') || 0);
        let items = this.itemsByProject.get(proj) ?? [];
        if (lid) items = items.filter((it) => it.launchId === lid);
        if (eqId) items = items.filter((it) => it.id === eqId);
        return send(200, { content: items, page: { number: 1, size: 200, totalElements: items.length, totalPages: 1 } });
      }
      if (rest === 'log' || rest === 'log/nested') {
        const itemId = Number(url.searchParams.get('filter.eq.item') || 0);
        const logs = this.logsByItem.get(itemId) ?? [];
        return send(200, { content: logs, page: { number: 1, size: 100, totalElements: logs.length, totalPages: 1 } });
      }
      const nestedLog = /^log\/nested\/(\d+)$/.exec(rest);
      if (nestedLog) {
        const logs = this.logsByItem.get(Number(nestedLog[1])) ?? [];
        return send(200, { content: logs, page: { number: 1, size: 100, totalElements: logs.length, totalPages: 1 } });
      }
      return send(404, { error: 'not_found', path: p });
    });

    await new Promise<void>((resolve) => {
      this.server!.listen(0, '127.0.0.1', () => {
        const addr = this.server!.address();
        this.port = typeof addr === 'object' && addr ? addr.port : 0;
        resolve();
      });
    });
  }

  async stop(): Promise<void> {
    if (!this.server) return;
    await new Promise<void>((resolve) => this.server!.close(() => resolve()));
    this.server = null;
  }
}

function makeLaunchSummary(overrides: Partial<ProjectLaunchSummary> & { launchId: number }): ProjectLaunchSummary {
  const passed = overrides.counts?.passed ?? 20;
  const failed = overrides.counts?.failed ?? 0;
  const skipped = overrides.counts?.skipped ?? 0;
  const other = overrides.counts?.other ?? 0;
  const total = overrides.counts?.total ?? passed + failed + skipped + other;
  return {
    uuid: `u-${overrides.launchId}`,
    name: overrides.name ?? 'fix-gateway-conformance-uat',
    number: overrides.number ?? 1,
    status: overrides.status ?? (failed > 0 ? 'FAILED' : 'PASSED'),
    mode: 'DEFAULT',
    startTime: overrides.startTime ?? '2026-12-13T15:30:00.000Z',
    endTime: overrides.endTime ?? '2026-12-13T15:45:00.000Z',
    wallClockDurationMs: overrides.wallClockDurationMs ?? 900_000,
    hasRetries: false,
    rerun: false,
    attributes: [],
    env: 'uat',
    runType: 'regression',
    declaredScope: 'full',
    streamAttr: 'fix-gateway',
    build: '2026.12.13',
    counts: { passed, failed, skipped, other, total },
    passRate: overrides.passRate !== undefined ? overrides.passRate : total > 0 ? passed / total : null,
    nativeDefects: { to_investigate: failed, product_bug: 0, automation_bug: 0, system_issue: 0, no_defect: 0 },
    qualified: overrides.qualified ?? true,
    diagnosticKind: overrides.diagnosticKind ?? null,
    excludedReason: overrides.excludedReason ?? null,
    scopeId: 'stream:fix-gateway-conformance-uat',
    streamId: 'fix-gateway-conformance-uat',
    ...overrides,
  };
}

function makeLeafItem(
  itemId: number,
  tcId: string | null,
  status: LeafStatus,
  opts?: { hash?: number; component?: string; launchId?: number; durationMs?: number },
): LeafTestItem {
  const dur = opts?.durationMs ?? 2000;
  return {
    itemId,
    uuid: `leaf-${itemId}`,
    launchId: opts?.launchId ?? 100,
    name: `Scenario ${tcId ?? itemId}`,
    displayName: `Scenario ${tcId ?? itemId}`,
    type: 'STEP',
    parameters: [],
    paramsLabel: '',
    status,
    testCaseId: tcId,
    testCaseHash: opts?.hash ?? 10000 + itemId,
    codeRef: `features/fix.feature:${10 + itemId}`,
    suitePath: 'FIX Suite',
    pathItemIds: [itemId],
    attributes: { component: [opts?.component ?? 'session'] },
    tags: [],
    defect:
      status === 'FAILED'
        ? {
            locator: 'ti001',
            typeRef: 'TO_INVESTIGATE',
            shortName: 'TI',
            longName: 'To Investigate',
            color: '#ffb74d',
            externalIssues: [],
          }
        : null,
    autoTiSuppressed: false,
    startTime: '2026-12-13T15:31:00.000Z',
    endTime: '2026-12-13T15:31:02.000Z',
    finalDurationMs: dur,
    priorAttemptsDurationMs: 0,
    cumulativeDurationMs: dur,
    retryOverheadMs: 0,
    attemptCount: 1,
    hasRetries: false,
    retries: [],
    firstAttemptStatus: status,
    retryRecovered: false,
    retryExhausted: false,
    launchCardinality: 1,
    isAmbiguousInLaunch: false,
  };
}

const cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop()!;
    await fn();
  }
});

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

function collectProdFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === '__tests__' || entry === 'node_modules' || entry === 'dist') continue;
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      collectProdFiles(full, out);
    } else if (/\.(ts|tsx)$/.test(entry) && !entry.includes('.test.') && entry !== 'demo.ts') {
      out.push(full);
    }
  }
  return out;
}

describe('QI Craft Independent BFF Decision Integrity (CQ-T-032, CQ-T-036, CQ-T-038, CQ-T-039, CQ-T-044, CQ-T-051, CQ-T-055)', () => {
  it('CQ-T-038 / CQ-T-039 (BL062-D1, FX-10): reconciles RP native failed=4 (2 actual FAILED + 2 INTERRUPTED folded), separates exactMatchedObservedCount=12 from 3x3 matrix=10, and withholds official delta & duration improvement', async () => {
    const rp = new MiniFakeRpServer();
    await rp.start();
    cleanups.push(() => rp.stop());

    const token = 'qi-craft-test-token-f1';
    rp.users.set(token, {
      token,
      userId: 'qa.lead',
      fullName: 'QA Lead',
      userRole: 'USER',
      assignedProjects: { trading: { projectId: 3, projectRole: 'MEMBER', entryType: 'INTERNAL' } },
    });

    // Baseline launch 3001: 20 PASSED, 15m wall clock
    const baseLaunch: FakeRpLaunch = {
      id: 3001,
      name: 'fix-gateway-conformance-uat',
      number: 15,
      status: 'PASSED',
      mode: 'DEFAULT',
      startTime: '2026-12-12T15:00:00.000Z',
      endTime: '2026-12-12T15:15:00.000Z',
      attributes: [
        { key: 'pf.stream', value: 'fix-gateway' },
        { key: 'pf.env', value: 'uat' },
        { key: 'pf.run_type', value: 'regression' },
        { key: 'pf.scope', value: 'full' },
      ],
      statistics: { executions: { total: 20, passed: 20 } },
    };

    // Candidate launch 3002: INTERRUPTED after 2m (shorter than 15m!), RP native folds 2 INTERRUPTED into failed=4
    const candLaunch: FakeRpLaunch = {
      id: 3002,
      name: 'fix-gateway-conformance-uat',
      number: 16,
      status: 'INTERRUPTED',
      mode: 'DEFAULT',
      startTime: '2026-12-13T15:00:00.000Z',
      endTime: '2026-12-13T15:02:00.000Z',
      attributes: [
        { key: 'pf.stream', value: 'fix-gateway' },
        { key: 'pf.env', value: 'uat' },
        { key: 'pf.run_type', value: 'regression' },
        { key: 'pf.scope', value: 'full' },
      ],
      statistics: {
        executions: { total: 12, passed: 8, failed: 4 },
        defects: { to_investigate: { total: 2, ti001: 2 } },
      },
    };

    rp.launchesByProject.set('trading', [baseLaunch, candLaunch]);

    const items: FakeRpItem[] = [];
    for (let i = 1; i <= 20; i += 1) {
      const tc = `fix-tc-${String(i).padStart(2, '0')}`;
      items.push({
        id: 10000 + i,
        launchId: 3001,
        name: `FIX scenario ${tc}`,
        type: 'STEP',
        status: 'PASSED',
        hasStats: true,
        hasChildren: false,
        startTime: '2026-12-12T15:01:00.000Z',
        endTime: '2026-12-12T15:01:10.000Z',
        testCaseId: tc,
        testCaseHash: 90000 + i,
        codeRef: `features/fix.feature:${20 + i}`,
        attributes: [{ key: 'component', value: i <= 10 ? 'session' : 'routing' }],
        statistics: { executions: { total: 1, passed: 1 } },
      });
    }
    for (let i = 1; i <= 12; i += 1) {
      const tc = `fix-tc-${String(i).padStart(2, '0')}`;
      const status = i <= 8 ? 'PASSED' : i <= 10 ? 'FAILED' : 'INTERRUPTED';
      items.push({
        id: 20000 + i,
        launchId: 3002,
        name: `FIX scenario ${tc}`,
        type: 'STEP',
        status,
        hasStats: true,
        hasChildren: false,
        startTime: '2026-12-13T15:01:00.000Z',
        endTime: '2026-12-13T15:01:02.000Z',
        testCaseId: tc,
        testCaseHash: 90000 + i,
        codeRef: `features/fix.feature:${20 + i}`,
        attributes: [{ key: 'component', value: i <= 10 ? 'session' : 'routing' }],
        issue: status === 'FAILED' ? { issueType: 'ti001' } : undefined,
        // RP folds INTERRUPTED leaves into failed=1 in leaf statistics as well
        statistics: { executions: { total: 1, ...(status === 'PASSED' ? { passed: 1 } : { failed: 1 }) } },
      });
    }
    rp.itemsByProject.set('trading', items);

    const tmpDir = mkdtempSync(join(tmpdir(), 'qi-craft-bff-f1-'));
    cleanups.push(() => rmSync(tmpDir, { recursive: true, force: true }));
    writeFileSync(join(tmpDir, 'index.html'), '<html></html>');

    const cfg: PortfolioConfig = {
      department: 'Post-Trade & Risk',
      streams: [
        {
          id: 'fix-gateway-conformance-uat',
          project: 'trading',
          team: 'Equities',
          name: 'FIX gateway conformance',
          environment: 'UAT',
          match: { 'pf.stream': 'fix-gateway', 'pf.env': 'uat' },
          allowedRunTypes: ['regression'],
          excludeRunTypes: ['adhoc'],
          scopeKey: 'pf.scope',
          cadenceMinutes: 1440,
          graceMinutes: 120,
          criticalPassRate: 0.9,
          attentionDropPp: 2.0,
          scopeTolerance: 0.1,
        },
      ],
    };

    const client = new ReportPortalClient({
      upstreamOrigin: `http://127.0.0.1:${rp.port}`,
      apiBasePath: '/api',
      timeoutMs: 5000,
    });
    const portfolioSvc = new PortfolioService({
      config: cfg,
      client,
      rpPublicUiUrl: 'http://rp.local/ui/',
      cacheTtlMs: 0,
      adminSeeAll: false,
    });
    const projectSvc = new ProjectQualityService({
      config: cfg,
      client,
      rpPublicUiUrl: 'http://rp.local/ui/',
      cacheTtlMs: 0,
      adminSeeAll: false,
    });
    const srv = createPortfolioServer({
      service: portfolioSvc,
      projectService: projectSvc,
      staticDir: tmpDir,
      rpPublicUiUrl: 'http://rp.local/ui/',
    });
    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', resolve));
    cleanups.push(() => new Promise<void>((resolve) => srv.close(() => resolve())));
    const addr = srv.address();
    const bffPort = typeof addr === 'object' && addr ? addr.port : 0;

    const resp = await fetch(`http://127.0.0.1:${bffPort}/portfolio/api/projects/trading/compare?base=3001&cand=3002`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(resp.status).toBe(200);
    const dto = (await resp.json()) as CompareDto;

    // Independent FX-10 oracle assertions:
    expect(dto.baselineCheck.distinctLeafCount).toBe(20);
    expect(dto.candidateCheck.distinctLeafCount).toBe(12);
    expect(dto.candidateCheck.nativeCounts.failed).toBe(4);
    expect(dto.candidateCheck.leafCounts.passed).toBe(8);
    expect(dto.candidateCheck.leafCounts.failed).toBe(2);
    expect(dto.candidateCheck.leafCounts.interrupted).toBe(2);
    expect(dto.candidateCheck.interruptedFoldedIntoFailed).toBe(2);

    // 3x3 Matrix = 10 (8 P->P, 2 P->F, 0 F->F); Outside matrix = 2 interrupted + 8 unobserved; Exact matched observed = 12
    expect(dto.matrix.PASSED.PASSED).toBe(8);
    expect(dto.matrix.PASSED.FAILED).toBe(2);
    expect(dto.matrix.FAILED.FAILED).toBe(0);
    expect(dto.confidence.uniqueMatchedCount).toBe(10);
    expect(dto.confidence.exactMatchedObservedCount).toBe(12);
    expect(dto.confidence.interruptedOutcomeCount).toBe(2);
    expect(dto.confidence.unobservedIncompleteCount).toBe(8);
    expect(
      dto.confidence.uniqueMatchedCount +
        (dto.confidence.interruptedOutcomeCount ?? 0) +
        dto.confidence.unobservedIncompleteCount,
    ).toBe(20);
    expect(dto.rows).toHaveLength(20);

    // Eligibility: official delta strictly withheld, incomplete candidate flagged, never calls short duration an improvement
    expect(dto.eligibility.allowOfficialDelta).toBe(false);
    expect(dto.eligibility.officialDeltaPp).toBeNull();
    expect(dto.eligibility.isIncompleteCandidate).toBe(true);
    expect(dto.eligibility.title.toLowerCase()).not.toContain('improv');
    expect(dto.eligibility.reason.toLowerCase()).not.toContain('improv');

    // Every interrupted row is outside 3x3 and never persistent failure
    const interruptedRows = dto.rows.filter((r) => r.category === 'interrupted_outcome');
    expect(interruptedRows).toHaveLength(2);
    for (const r of interruptedRows) {
      expect(r.isUniqueMatch).toBe(false);
      expect(r.transitionKey).toBeNull();
      expect(r.durDeltaWithheld).toBe(true);
      expect(r.durDeltaMs).toBeNull();
      expect(r.categoryLabel.toLowerCase()).not.toContain('persistent');
    }
    expect(dto.rows.filter((r) => r.category === 'failed_to_failed')).toHaveLength(0);
    // Read-only invariant: every upstream call was strictly GET
    expect(rp.observedMethods.every((m) => m === 'GET')).toBe(true);
  });

  it('CQ-T-039 (FX-10, FX-14): separates STOPPED, CANCELLED, and FAILED->INTERRUPTED outside 3x3 matrix while preserving genuine FAILED->FAILED', () => {
    const baseline = makeLaunchSummary({
      launchId: 4001,
      status: 'FAILED',
      counts: { passed: 3, failed: 2, skipped: 0, other: 0, total: 5 },
      qualified: true,
    });
    const candidate = makeLaunchSummary({
      launchId: 4002,
      status: 'STOPPED',
      counts: { passed: 1, failed: 1, skipped: 0, other: 3, total: 5 },
      passRate: null,
      qualified: false,
      diagnosticKind: 'interrupted',
      wallClockDurationMs: 60_000,
    });

    const baseLeaves = [
      makeLeafItem(1, 'tc-ok', 'PASSED', { launchId: 4001, durationMs: 5000 }),
      makeLeafItem(2, 'tc-persist', 'FAILED', { launchId: 4001, durationMs: 5000 }),
      makeLeafItem(3, 'tc-stopped', 'PASSED', { launchId: 4001, durationMs: 5000 }),
      makeLeafItem(4, 'tc-cancelled', 'PASSED', { launchId: 4001, durationMs: 5000 }),
      makeLeafItem(5, 'tc-fail-int', 'FAILED', { launchId: 4001, durationMs: 5000 }),
    ];
    const candLeaves = [
      makeLeafItem(11, 'tc-ok', 'PASSED', { launchId: 4002, durationMs: 1000 }),
      makeLeafItem(12, 'tc-persist', 'FAILED', { launchId: 4002, durationMs: 1000 }),
      makeLeafItem(13, 'tc-stopped', 'STOPPED', { launchId: 4002, durationMs: 1000 }),
      makeLeafItem(14, 'tc-cancelled', 'CANCELLED', { launchId: 4002, durationMs: 1000 }),
      makeLeafItem(15, 'tc-fail-int', 'INTERRUPTED', { launchId: 4002, durationMs: 1000 }),
    ];

    const elig = evaluateComparisonEligibility(baseline, candidate);
    expect(elig.allowOfficialDelta).toBe(false);
    expect(elig.officialDeltaPp).toBeNull();
    expect(elig.isIncompleteCandidate).toBe(true);

    const res = reconcileLaunchPair(baseline, candidate, baseLeaves, candLeaves);
    // Exactly 2 matrix entries (1 P->P, 1 F->F), 3 non-3x3 outside matrix, 5 exact matched observed
    expect(res.confidence.uniqueMatchedCount).toBe(2);
    expect(res.confidence.interruptedOutcomeCount).toBe(3);
    expect(res.confidence.exactMatchedObservedCount).toBe(5);
    expect(res.matrix.PASSED.PASSED).toBe(1);
    expect(res.matrix.FAILED.FAILED).toBe(1);

    for (const tc of ['tc-stopped', 'tc-cancelled', 'tc-fail-int']) {
      const row = res.rows.find((r) => r.testCaseId === tc)!;
      expect(row.category).toBe('interrupted_outcome');
      expect(row.isUniqueMatch).toBe(false);
      expect(row.transitionKey).toBeNull();
      expect(row.durDeltaWithheld).toBe(true);
      expect(row.durDeltaMs).toBeNull();
    }
    const persist = res.rows.find((r) => r.testCaseId === 'tc-persist')!;
    expect(persist.category).toBe('failed_to_failed');
    expect(persist.isUniqueMatch).toBe(true);
    expect(persist.transitionKey).toBe('FAILED->FAILED');
  });

  it('CQ-T-036 (FX-09): preserves duplicate identity ambiguity, Aa/BB hash collision separation, and missing-ID isolation regardless of downstream component slice', () => {
    const baseline = makeLaunchSummary({ launchId: 5001, counts: { passed: 5, failed: 0, skipped: 0, other: 0, total: 5 } });
    const candidate = makeLaunchSummary({ launchId: 5002, counts: { passed: 2, failed: 3, skipped: 0, other: 0, total: 5 } });

    // Java 32-bit hashCode collision: 'Aa' and 'BB' both hash to 2112
    const COLLIDING_HASH = 2112;
    const baseLeaves = [
      // Duplicate exact testCaseId split across TWO components (`comp-a` and `comp-b`)
      makeLeafItem(1, 'dup-tc-01', 'PASSED', { launchId: 5001, hash: 7001, component: 'comp-a' }),
      makeLeafItem(2, 'dup-tc-01', 'PASSED', { launchId: 5001, hash: 7001, component: 'comp-b' }),
      // Distinct testCaseIds sharing colliding 32-bit hash 2112
      makeLeafItem(3, 'case-Aa', 'PASSED', { launchId: 5001, hash: COLLIDING_HASH, component: 'comp-a' }),
      makeLeafItem(4, 'case-BB', 'PASSED', { launchId: 5001, hash: COLLIDING_HASH, component: 'comp-a' }),
      // Missing native testCaseId (hash-only)
      makeLeafItem(5, null, 'PASSED', { launchId: 5001, hash: 8888, component: 'comp-a' }),
    ];
    const candLeaves = [
      makeLeafItem(11, 'dup-tc-01', 'FAILED', { launchId: 5002, hash: 7001, component: 'comp-a' }),
      makeLeafItem(12, 'dup-tc-01', 'PASSED', { launchId: 5002, hash: 7001, component: 'comp-b' }),
      makeLeafItem(13, 'case-Aa', 'FAILED', { launchId: 5002, hash: COLLIDING_HASH, component: 'comp-a' }),
      makeLeafItem(14, 'case-BB', 'PASSED', { launchId: 5002, hash: COLLIDING_HASH, component: 'comp-a' }),
      makeLeafItem(15, null, 'FAILED', { launchId: 5002, hash: 8888, component: 'comp-a' }),
    ];

    const res = reconcileLaunchPair(baseline, candidate, baseLeaves, candLeaves);

    // Colliding hash pair kept strictly separated into 2 exact matches: Aa (P->F) and BB (P->P)
    expect(res.confidence.hashCollisionPairsSeparated).toBe(1);
    expect(res.confidence.uniqueMatchedCount).toBe(2);
    expect(res.matrix.PASSED.FAILED).toBe(1);
    expect(res.matrix.PASSED.PASSED).toBe(1);

    // Duplicate group stays ambiguous with BOTH base & cand records preserved; even if a UI filter
    // later slices to `component === 'comp-a'`, the row's category & `isUniqueMatch` remain immutable
    expect(res.confidence.ambiguousGroupCount).toBe(1);
    expect(res.confidence.ambiguousBaseRecords).toBe(2);
    expect(res.confidence.ambiguousCandRecords).toBe(2);
    const dupRow = res.rows.find((r) => r.testCaseId === 'dup-tc-01')!;
    expect(dupRow.category).toBe('ambiguous');
    expect(dupRow.isUniqueMatch).toBe(false);
    expect(dupRow.transitionKey).toBeNull();
    expect(dupRow.durDeltaWithheld).toBe(true);
    expect(dupRow.baseItems).toHaveLength(2);
    expect(dupRow.candItems).toHaveLength(2);

    // Hash-only missing identity stays strictly outside exact matrix
    expect(res.confidence.hashOnlyDiagnosticPairs).toBe(1);
    const hashOnly = res.rows.find((r) => r.hashOnlyDiagnostic)!;
    expect(hashOnly.category).toBe('missing_identity');
    expect(hashOnly.isUniqueMatch).toBe(false);
    expect(hashOnly.transitionKey).toBeNull();
    expect(hashOnly.durDeltaWithheld).toBe(true);
  });

  it('CQ-T-032 / CQ-T-044 (FX-13, UJ-ACCESS-01): isolates dual-case evidence per item, enforces GET-only upstream, blocks cross-viewer cache reuse, and immediately returns 403 on revocation without leaking tokens', async () => {
    const rp = new MiniFakeRpServer();
    await rp.start();
    cleanups.push(() => rp.stop());

    const secretTokenA = 'secret-viewer-a-token-do-not-leak';
    const secretTokenB = 'secret-viewer-b-token-do-not-leak';
    rp.users.set(secretTokenA, {
      token: secretTokenA,
      userId: 'dev.alice',
      fullName: 'Alice Dev',
      userRole: 'USER',
      assignedProjects: { risk: { projectId: 2, projectRole: 'MEMBER', entryType: 'INTERNAL' } },
    });
    rp.users.set(secretTokenB, {
      token: secretTokenB,
      userId: 'viewer.bob',
      fullName: 'Bob Restricted',
      userRole: 'USER',
      assignedProjects: { default_personal: { projectId: 99, projectRole: 'MEMBER', entryType: 'INTERNAL' } },
    });

    rp.launchesByProject.set('risk', [
      {
        id: 6001,
        name: 'var-engine-regression-sit',
        number: 22,
        status: 'FAILED',
        mode: 'DEFAULT',
        startTime: '2026-12-13T15:00:00.000Z',
        endTime: '2026-12-13T15:10:00.000Z',
        attributes: [
          { key: 'pf.stream', value: 'var-engine' },
          { key: 'pf.env', value: 'sit' },
          { key: 'pf.run_type', value: 'regression' },
          { key: 'pf.scope', value: 'full' },
        ],
        statistics: { executions: { total: 2, passed: 0, failed: 2 }, defects: { to_investigate: { total: 2, ti001: 2 } } },
      },
    ]);
    rp.itemsByProject.set('risk', [
      {
        id: 61001,
        launchId: 6001,
        name: 'VaR backtesting scenario 10',
        type: 'STEP',
        status: 'FAILED',
        hasStats: true,
        hasChildren: false,
        startTime: '2026-12-13T15:05:00.000Z',
        endTime: '2026-12-13T15:05:04.000Z',
        testCaseId: 'var-engine-tc-10',
        testCaseHash: 610010,
        codeRef: 'features/risk/var_engine.feature:90',
        issue: { issueType: 'ti001' },
        statistics: { executions: { total: 1, failed: 1 } },
      },
      {
        id: 61002,
        launchId: 6001,
        name: 'VaR backtesting scenario 18',
        type: 'STEP',
        status: 'FAILED',
        hasStats: true,
        hasChildren: false,
        startTime: '2026-12-13T15:06:00.000Z',
        endTime: '2026-12-13T15:06:04.000Z',
        testCaseId: 'var-engine-tc-18',
        testCaseHash: 610020,
        codeRef: 'features/risk/var_engine.feature:154',
        issue: { issueType: 'ti001' },
        statistics: { executions: { total: 1, failed: 1 } },
      },
    ]);
    rp.logsByItem.set(61001, [
      { id: 1, time: '2026-12-13T15:05:03.000Z', level: 'ERROR', message: 'AssertionError: expected reconciled delta <= 0.0001, observed 0.0184 (case-a line 90)' },
    ]);
    rp.logsByItem.set(61002, [
      { id: 2, time: '2026-12-13T15:06:03.000Z', level: 'ERROR', message: 'AssertionError: expected reconciled delta <= 0.0001, observed 0.0184 (case-b line 154)' },
    ]);

    const tmpDir = mkdtempSync(join(tmpdir(), 'qi-craft-bff-auth-'));
    cleanups.push(() => rmSync(tmpDir, { recursive: true, force: true }));
    writeFileSync(join(tmpDir, 'index.html'), '<html></html>');

    const cfg: PortfolioConfig = { department: 'Risk', streams: [] };
    const logEntries: string[] = [];
    const client = new ReportPortalClient({
      upstreamOrigin: `http://127.0.0.1:${rp.port}`,
      apiBasePath: '/api',
      timeoutMs: 5000,
    });
    const portfolioSvc = new PortfolioService({
      config: cfg,
      client,
      rpPublicUiUrl: 'http://rp.local/ui/',
      cacheTtlMs: 60_000,
      adminSeeAll: false,
    });
    const projectSvc = new ProjectQualityService({
      config: cfg,
      client,
      rpPublicUiUrl: 'http://rp.local/ui/',
      cacheTtlMs: 60_000,
      adminSeeAll: false,
    });
    const srv = createPortfolioServer({
      service: portfolioSvc,
      projectService: projectSvc,
      staticDir: tmpDir,
      rpPublicUiUrl: 'http://rp.local/ui/',
      logger: (entry) => logEntries.push(JSON.stringify(entry)),
    });
    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', resolve));
    cleanups.push(() => new Promise<void>((resolve) => srv.close(() => resolve())));
    const addr = srv.address();
    const bffPort = typeof addr === 'object' && addr ? addr.port : 0;

    // 1. Viewer A fetches both dual-case items concurrently -> strictly isolated payloads
    const [rA1, rA2] = await Promise.all([
      fetch(`http://127.0.0.1:${bffPort}/portfolio/api/projects/risk/items/61001/evidence?launchId=6001`, {
        headers: { Authorization: `Bearer ${secretTokenA}` },
      }),
      fetch(`http://127.0.0.1:${bffPort}/portfolio/api/projects/risk/items/61002/evidence?launchId=6001`, {
        headers: { Authorization: `Bearer ${secretTokenA}` },
      }),
    ]);
    expect(rA1.status).toBe(200);
    expect(rA2.status).toBe(200);
    const ev1 = (await rA1.json()) as ItemEvidenceDto;
    const ev2 = (await rA2.json()) as ItemEvidenceDto;
    expect(ev1.item.itemId).toBe(61001);
    expect(ev1.item.testCaseId).toBe('var-engine-tc-10');
    expect(ev1.item.codeRef).toBe('features/risk/var_engine.feature:90');
    expect(ev1.logs[0].message).toContain('case-a line 90');
    expect(ev2.item.itemId).toBe(61002);
    expect(ev2.item.testCaseId).toBe('var-engine-tc-18');
    expect(ev2.item.codeRef).toBe('features/risk/var_engine.feature:154');
    expect(ev2.logs[0].message).toContain('case-b line 154');

    // 2. Viewer B (NOT assigned to `risk`) MUST receive 403 even though cache is warm for Viewer A
    const rB = await fetch(`http://127.0.0.1:${bffPort}/portfolio/api/projects/risk/items/61001/evidence?launchId=6001`, {
      headers: { Authorization: `Bearer ${secretTokenB}` },
    });
    expect(rB.status).toBe(403);
    const bodyB = await rB.text();
    expect(bodyB).not.toContain('case-a line 90');
    expect(bodyB).not.toContain(secretTokenA);
    expect(bodyB).not.toContain(secretTokenB);

    // 3. Revoke Viewer A's access to `risk` -> immediate 403, zero cached stale evidence
    rp.users.set(secretTokenA, {
      ...rp.users.get(secretTokenA)!,
      assignedProjects: {},
    });
    const rRevoked = await fetch(
      `http://127.0.0.1:${bffPort}/portfolio/api/projects/risk/items/61001/evidence?launchId=6001`,
      { headers: { Authorization: `Bearer ${secretTokenA}` } },
    );
    expect(rRevoked.status).toBe(403);
    const bodyRevoked = await rRevoked.text();
    expect(bodyRevoked).not.toContain('case-a line 90');
    expect(bodyRevoked).not.toContain(secretTokenA);

    // 4. Every upstream call remained strictly read-only GET, and zero tokens leaked into server logs
    expect(rp.observedMethods.length).toBeGreaterThan(0);
    expect(rp.observedMethods.every((m) => m === 'GET')).toBe(true);
    const allLogs = logEntries.join('\n');
    expect(allLogs).not.toContain(secretTokenA);
    expect(allLogs).not.toContain(secretTokenB);
  });

  it('CQ-T-051 / CQ-T-055 (CQ-SH-05, CQ-RG-02): verifies zero hardcoded sample run/item IDs or prototype assertions in production source and confirms Overview R6 exclusion', () => {
    const prodFiles = [
      ...collectProdFiles(join(REPO_ROOT, 'bff/src')),
      ...collectProdFiles(join(REPO_ROOT, 'prototype/src')),
    ];
    expect(prodFiles.length).toBeGreaterThan(20);

    const forbiddenLiterals = [
      '597579',
      '597588',
      '23740',
      '23764',
      '23772',
      '23773',
      '23779',
      '23780',
      'expected reconciled delta <= 0.0001, observed 0.0184',
    ];

    const hits: string[] = [];
    for (const file of prodFiles) {
      const content = readFileSync(file, 'utf8');
      for (const lit of forbiddenLiterals) {
        if (content.includes(lit)) {
          hits.push(`${relative(REPO_ROOT, file)} contains "${lit}"`);
        }
      }
    }
    expect(hits).toEqual([]);

    // Confirm OverviewWorkspace.tsx retains existing dual-track trend & diagnostic tray without R6 replacement
    const ovSrc = readFileSync(join(REPO_ROOT, 'prototype/src/project/components/OverviewWorkspace.tsx'), 'utf8');
    expect(ovSrc).toContain('diag-track-tray');
    expect(ovSrc).toContain('buildDiagnosticTrack');
    expect(ovSrc).not.toContain('R6');
  });
});
