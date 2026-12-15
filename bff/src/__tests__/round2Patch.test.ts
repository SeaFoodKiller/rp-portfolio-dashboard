/**
 * Round 2 Patch — Repeatable BFF Regression Tests (Defect 1: Run comparison F2/F3).
 *
 * Verifies that PASSED -> INTERRUPTED (and other non-3x3 interrupted outcomes) receive
 * their own category outside the 3x3 transition matrix, are never misclassified as
 * persistent failures (`failed_to_failed`), reconcile 100% across matrix + outside-matrix
 * categories, and keep official pass-rate delta withheld for incomplete runs.
 */
import { describe, expect, it } from 'vitest';
import { evaluateComparisonEligibility, reconcileLaunchPair } from '../project/reconcile';
import type { LeafStatus, LeafTestItem, ProjectLaunchSummary } from '../../../prototype/src/domain/projectTypes';

function makeLaunch(overrides: Partial<ProjectLaunchSummary> & { launchId: number }): ProjectLaunchSummary {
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
    startTime: '2026-12-13T15:30:00.000Z',
    endTime: '2026-12-13T15:45:00.000Z',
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
    passRate: total > 0 ? passed / total : null,
    nativeDefects: { to_investigate: failed, product_bug: 0, automation_bug: 0, system_issue: 0, no_defect: 0 },
    qualified: overrides.qualified ?? true,
    diagnosticKind: overrides.diagnosticKind ?? null,
    excludedReason: overrides.excludedReason ?? null,
    scopeId: 'stream:fix-gateway-conformance-uat',
    streamId: 'fix-gateway-conformance-uat',
    ...overrides,
  };
}

function makeLeaf(
  itemId: number,
  tcId: string,
  status: LeafStatus,
  component = 'session-layer',
  launchId = 23763,
): LeafTestItem {
  return {
    itemId,
    uuid: `item-${itemId}`,
    launchId,
    name: `FIX scenario ${tcId}`,
    displayName: `FIX scenario ${tcId}`,
    type: 'STEP',
    parameters: [],
    paramsLabel: '',
    status,
    testCaseId: tcId,
    testCaseHash: 100000 + itemId,
    codeRef: `com.firm.fix.FixSpec.${tcId}`,
    suitePath: 'FIX Conformance',
    pathItemIds: [itemId],
    attributes: { component: [component], priority: ['p1'] },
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
    finalDurationMs: 2000,
    priorAttemptsDurationMs: 0,
    cumulativeDurationMs: 2000,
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

function sumMatrix(m: {
  PASSED: { PASSED: number; FAILED: number; SKIPPED: number };
  FAILED: { PASSED: number; FAILED: number; SKIPPED: number };
  SKIPPED: { PASSED: number; FAILED: number; SKIPPED: number };
}): number {
  return (
    m.PASSED.PASSED +
    m.PASSED.FAILED +
    m.PASSED.SKIPPED +
    m.FAILED.PASSED +
    m.FAILED.FAILED +
    m.FAILED.SKIPPED +
    m.SKIPPED.PASSED +
    m.SKIPPED.FAILED +
    m.SKIPPED.SKIPPED
  );
}

describe('Round 2 Defect 1 — Run comparison PASSED -> INTERRUPTED reconciliation (F2, F3)', () => {
  it('classifies PASSED -> INTERRUPTED outside the 3x3 matrix, never as persistent failure, and reconciles all 20 FIX-shaped cases', () => {
    const baseline = makeLaunch({
      launchId: 23763,
      status: 'PASSED',
      counts: { passed: 20, failed: 0, skipped: 0, other: 0, total: 20 },
      passRate: 1.0,
      qualified: true,
    });
    const candidate = makeLaunch({
      launchId: 23764,
      status: 'INTERRUPTED',
      counts: { passed: 8, failed: 2, skipped: 0, other: 2, total: 12 },
      passRate: null,
      qualified: false,
      diagnosticKind: 'interrupted',
      excludedReason: 'Interrupted before completion',
    });

    const baseItems: LeafTestItem[] = Array.from({ length: 20 }, (_, i) =>
      makeLeaf(1001 + i, `fix-tc-${String(i + 1).padStart(2, '0')}`, 'PASSED', i < 10 ? 'session-layer' : 'order-routing'),
    );

    const candItems: LeafTestItem[] = [
      // 8 passed
      ...Array.from({ length: 8 }, (_, i) =>
        makeLeaf(2001 + i, `fix-tc-${String(i + 1).padStart(2, '0')}`, 'PASSED', 'session-layer'),
      ),
      // 2 failed
      makeLeaf(2009, 'fix-tc-09', 'FAILED', 'session-layer'),
      makeLeaf(2010, 'fix-tc-10', 'FAILED', 'session-layer'),
      // 2 interrupted
      makeLeaf(2011, 'fix-tc-11', 'INTERRUPTED', 'order-routing'),
      makeLeaf(2012, 'fix-tc-12', 'INTERRUPTED', 'order-routing'),
      // 8 remaining baseline cases (tc-13..tc-20) never ran -> unobserved_incomplete
    ];

    const elig = evaluateComparisonEligibility(baseline, candidate);
    expect(elig.allowOfficialDelta).toBe(false);
    expect(elig.officialDeltaPp).toBeNull();
    expect(elig.isIncompleteCandidate).toBe(true);

    const res = reconcileLaunchPair(baseline, candidate, baseItems, candItems);

    // 10 matrix entries: 8 passed, 2 failed; zero persistent failures
    expect(sumMatrix(res.matrix)).toBe(10);
    expect(res.matrix.PASSED.PASSED).toBe(8);
    expect(res.matrix.PASSED.FAILED).toBe(2);
    expect(res.matrix.FAILED.FAILED).toBe(0);
    expect(res.confidence.uniqueMatchedCount).toBe(10);

    // 2 interrupted rows MUST NOT be misclassified as failed_to_failed
    const interruptedRows = res.rows.filter(
      (r) => r.baseItems[0]?.status === 'PASSED' && r.candItems[0]?.status === 'INTERRUPTED',
    );
    expect(interruptedRows).toHaveLength(2);
    for (const row of interruptedRows) {
      expect(row.isUniqueMatch).toBe(false);
      expect(row.transitionKey).toBeNull();
      expect(row.category).not.toBe('failed_to_failed');
      expect(row.category as string).toBe('interrupted_outcome');
      expect(row.categoryLabel.toLowerCase()).not.toContain('persistent');
      expect(row.durDeltaWithheld).toBe(true);
    }

    // Zero failed_to_failed rows anywhere in this pair
    expect(res.rows.filter((r) => r.category === 'failed_to_failed')).toHaveLength(0);

    // 8 unobserved cases
    expect(res.confidence.unobservedIncompleteCount).toBe(8);
    expect(res.rows.filter((r) => r.category === 'unobserved_incomplete')).toHaveLength(8);

    // Exact 20-case reconciliation across matrix (10) + interrupted (2) + unobserved (8)
    const conf = res.confidence as Record<string, number | undefined>;
    expect(conf.interruptedOutcomeCount).toBe(2);
    expect(sumMatrix(res.matrix) + (conf.interruptedOutcomeCount ?? 0) + res.confidence.unobservedIncompleteCount).toBe(20);
    expect(res.rows).toHaveLength(20);
  });

  it('keeps genuine FAILED -> FAILED inside the 3x3 matrix while separating FAILED -> INTERRUPTED outside the matrix', () => {
    const baseline = makeLaunch({
      launchId: 5001,
      status: 'FAILED',
      counts: { passed: 1, failed: 2, skipped: 0, other: 0, total: 3 },
      qualified: true,
    });
    const candidate = makeLaunch({
      launchId: 5002,
      status: 'INTERRUPTED',
      counts: { passed: 1, failed: 1, skipped: 0, other: 1, total: 3 },
      passRate: null,
      qualified: false,
      diagnosticKind: 'interrupted',
    });

    const baseItems = [
      makeLeaf(1, 'tc-pass', 'PASSED'),
      makeLeaf(2, 'tc-persist', 'FAILED'),
      makeLeaf(3, 'tc-fail-int', 'FAILED'),
    ];
    const candItems = [
      makeLeaf(11, 'tc-pass', 'PASSED'),
      makeLeaf(12, 'tc-persist', 'FAILED'),
      makeLeaf(13, 'tc-fail-int', 'INTERRUPTED'),
    ];

    const elig = evaluateComparisonEligibility(baseline, candidate);
    expect(elig.allowOfficialDelta).toBe(false);
    const res = reconcileLaunchPair(baseline, candidate, baseItems, candItems);

    expect(res.matrix.PASSED.PASSED).toBe(1);
    expect(res.matrix.FAILED.FAILED).toBe(1);
    expect(sumMatrix(res.matrix)).toBe(2);

    const persistRow = res.rows.find((r) => r.testCaseId === 'tc-persist')!;
    expect(persistRow.category).toBe('failed_to_failed');
    expect(persistRow.isUniqueMatch).toBe(true);
    expect(persistRow.transitionKey).toBe('FAILED->FAILED');

    const interruptedRow = res.rows.find((r) => r.testCaseId === 'tc-fail-int')!;
    expect(interruptedRow.category as string).toBe('interrupted_outcome');
    expect(interruptedRow.isUniqueMatch).toBe(false);
    expect(interruptedRow.transitionKey).toBeNull();
  });
});
