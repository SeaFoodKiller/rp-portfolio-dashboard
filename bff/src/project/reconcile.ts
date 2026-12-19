/**
 * Exact Native `testCaseId` Reconciliation & Eligibility Engine (DC-02, DI-04, DI-07, AUDIT-01, AUDIT-09).
 *
 * Guarantees:
 * - Launch-level identity cardinality is evaluated over ALL statistical leaves BEFORE any component/metadata filter.
 * - Exact unique non-empty `testCaseId` pairs (1:1) populate the 3x3 Result Transition Matrix & exact final-attempt duration deltas.
 * - Distinct non-empty `testCaseId` values with identical 32-bit `testCaseHash` remain strictly separated (PD-DI-14).
 * - Duplicate `testCaseId` groups preserve EVERY record on both sides and withhold result/duration deltas (PD-DI-16, PD-DI-17).
 * - Candidate-only items stay outside the 3x3 matrix and are never labeled confirmed regressions (PD-DI-18).
 * - Incomplete candidates (INTERRUPTED/STOPPED/CANCELLED) withhold official aggregate deltas and label missing baseline cases
 *   `Not observed in incomplete execution` (PD-DI-11, PD-DI-21).
 * - Missing `testCaseId` items stay outside the exact 3x3 matrix; unique hash-only pairs may be annotated as lower-confidence
 *   diagnostic associations with duration deltas withheld (PD-DI-15).
 * - Zero fixture-name heuristics; 100% item conservation on both sides (AUDIT-01).
 */
import type {
  CompareDiffRow,
  CompareRowCategory,
  ComparisonEligibility,
  LeafStatus,
  LeafTestItem,
  ProjectLaunchSummary,
  TransitionMatrix3x3,
} from '../../../prototype/src/domain/projectTypes';

const INCOMPLETE_LAUNCH_STATUSES = new Set(['INTERRUPTED', 'STOPPED', 'CANCELLED']);

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

export function evaluateComparisonEligibility(
  baseline: ProjectLaunchSummary | null,
  candidate: ProjectLaunchSummary | null,
  scopeTolerance = 0.1,
): ComparisonEligibility {
  if (!baseline || !candidate) {
    return {
      status: 'ineligible',
      allowOfficialDelta: false,
      title: 'No comparable baseline',
      reason: 'A like-for-like aggregate comparison requires two completed executions in the same scope.',
      volumeDeltaPct: null,
      isIncompleteCandidate: Boolean(candidate && INCOMPLETE_LAUNCH_STATUSES.has(candidate.status)),
      isIncompleteBaseline: Boolean(baseline && INCOMPLETE_LAUNCH_STATUSES.has(baseline.status)),
      isCrossScope: false,
      officialDeltaPp: null,
    };
  }

  const isIncompleteCandidate = INCOMPLETE_LAUNCH_STATUSES.has(candidate.status);
  const isIncompleteBaseline = INCOMPLETE_LAUNCH_STATUSES.has(baseline.status);
  const isCrossScope =
    baseline.scopeId !== candidate.scopeId &&
    (baseline.declaredScope !== candidate.declaredScope ||
      baseline.env !== candidate.env ||
      baseline.runType !== candidate.runType);

  const baseTotal = baseline.counts.total;
  const candTotal = candidate.counts.total;
  const volumeDeltaPct = baseTotal > 0 ? round3(((candTotal - baseTotal) / baseTotal) * 100) : null;

  if (isIncompleteCandidate) {
    return {
      status: 'ineligible',
      allowOfficialDelta: false,
      title: `Diagnostic only — incomplete candidate (${candidate.status})`,
      reason: `Candidate #${candidate.launchId} ended ${candidate.status} (${candTotal} vs ${baseTotal} baseline items). Official pass-rate delta is withheld; unexecuted cases are marked unobserved.`,
      volumeDeltaPct,
      isIncompleteCandidate: true,
      isIncompleteBaseline,
      isCrossScope,
      officialDeltaPp: null,
    };
  }

  if (isIncompleteBaseline) {
    return {
      status: 'ineligible',
      allowOfficialDelta: false,
      title: `Diagnostic only — incomplete baseline (${baseline.status})`,
      reason: `Baseline #${baseline.launchId} ended ${baseline.status}. Official aggregate delta is withheld.`,
      volumeDeltaPct,
      isIncompleteCandidate: false,
      isIncompleteBaseline: true,
      isCrossScope,
      officialDeltaPp: null,
    };
  }

  if (!baseline.qualified || !candidate.qualified) {
    return {
      status: 'ineligible',
      allowOfficialDelta: false,
      title: 'Diagnostic comparison (non-qualified execution)',
      reason: `At least one execution is excluded from formal qualification (${!candidate.qualified ? candidate.excludedReason ?? candidate.diagnosticKind ?? 'excluded' : baseline.excludedReason ?? baseline.diagnosticKind ?? 'excluded'}). Official pass-rate delta is withheld.`,
      volumeDeltaPct,
      isIncompleteCandidate: false,
      isIncompleteBaseline: false,
      isCrossScope,
      officialDeltaPp: null,
    };
  }

  if (baseTotal === 0 || candTotal === 0 || baseline.passRate === null || candidate.passRate === null) {
    return {
      status: 'ineligible',
      allowOfficialDelta: false,
      title: 'Empty execution — official delta withheld',
      reason: 'An execution with zero statistical test observations cannot produce an official aggregate pass-rate delta.',
      volumeDeltaPct,
      isIncompleteCandidate: false,
      isIncompleteBaseline: false,
      isCrossScope,
      officialDeltaPp: null,
    };
  }

  if (isCrossScope) {
    return {
      status: 'ineligible',
      allowOfficialDelta: false,
      title: 'Cross-scope diagnostic comparison',
      reason: `Baseline (${baseline.env ?? '—'} / ${baseline.runType ?? '—'} / ${baseline.declaredScope ?? '—'}) and candidate (${candidate.env ?? '—'} / ${candidate.runType ?? '—'} / ${candidate.declaredScope ?? '—'}) have different declared scopes. Official delta is withheld.`,
      volumeDeltaPct,
      isIncompleteCandidate: false,
      isIncompleteBaseline: false,
      isCrossScope: true,
      officialDeltaPp: null,
    };
  }

  // ST-01: Ungoverned launches falling back to `obs:all` with different launch names are heterogeneous —
  // never assume formal aggregate comparability across unrelated launches.
  if (baseline.scopeId === 'obs:all' && candidate.scopeId === 'obs:all' && baseline.name !== candidate.name) {
    return {
      status: 'ineligible',
      allowOfficialDelta: false,
      title: 'Heterogeneous observed launches (not formally comparable)',
      reason: `Baseline "${baseline.name}" and candidate "${candidate.name}" lack shared governance scope attributes and have different launch names. Official pass-rate delta is withheld.`,
      volumeDeltaPct,
      isIncompleteCandidate: false,
      isIncompleteBaseline: false,
      isCrossScope: true,
      officialDeltaPp: null,
    };
  }

  const driftRatio = Math.abs(candTotal - baseTotal) / Math.max(baseTotal, 1);
  if (driftRatio > scopeTolerance) {
    const sign = (volumeDeltaPct ?? 0) >= 0 ? '+' : '';
    return {
      status: 'low',
      allowOfficialDelta: false,
      title: 'Low-confidence comparison — volume shifted',
      reason: `Executed case count shifted ${sign}${(volumeDeltaPct ?? 0).toFixed(1)}% (${baseTotal} → ${candTotal}), exceeding ±${Math.round(scopeTolerance * 100)}% tolerance. Official like-for-like delta is withheld.`,
      volumeDeltaPct,
      isIncompleteCandidate: false,
      isIncompleteBaseline: false,
      isCrossScope: false,
      officialDeltaPp: null,
    };
  }

  const officialDeltaPp = round3((candidate.passRate - baseline.passRate) * 100);
  return {
    status: 'eligible',
    allowOfficialDelta: true,
    title: 'Eligible like-for-like comparison',
    reason: `Both executions completed in the same scope (${baseTotal} → ${candTotal} cases, within ±${Math.round(scopeTolerance * 100)}% volume tolerance).`,
    volumeDeltaPct,
    isIncompleteCandidate: false,
    isIncompleteBaseline: false,
    isCrossScope: false,
    officialDeltaPp,
  };
}

function mergeAttributes(items: LeafTestItem[]): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const item of items) {
    for (const [k, vals] of Object.entries(item.attributes)) {
      const list = out[k] ?? [];
      for (const v of vals) {
        if (!list.includes(v)) list.push(v);
      }
      out[k] = list;
    }
  }
  return out;
}

function transitionCategory(bStatus: LeafStatus, cStatus: LeafStatus): {
  category: CompareRowCategory;
  label: string;
} {
  if (bStatus === 'PASSED' && cStatus === 'FAILED') return { category: 'passed_to_failed', label: 'Passed → Failed' };
  if (bStatus === 'FAILED' && cStatus === 'PASSED') return { category: 'failed_to_passed', label: 'Failed → Passed (Recovered)' };
  if (bStatus === 'FAILED' && cStatus === 'FAILED') return { category: 'failed_to_failed', label: 'Failed → Failed (Persistent)' };
  if (bStatus === 'PASSED' && cStatus === 'SKIPPED') return { category: 'passed_to_skipped', label: 'Passed → Skipped' };
  if (bStatus === 'SKIPPED' && cStatus === 'PASSED') return { category: 'skipped_to_passed', label: 'Skipped → Passed' };
  if (bStatus === 'SKIPPED' && cStatus === 'FAILED') return { category: 'skipped_to_failed', label: 'Skipped → Failed' };
  if (bStatus === 'FAILED' && cStatus === 'SKIPPED') return { category: 'failed_to_skipped', label: 'Failed → Skipped' };
  if (bStatus === 'PASSED' && cStatus === 'PASSED') return { category: 'unchanged_passed', label: 'Unchanged · Passed' };
  if (bStatus === 'SKIPPED' && cStatus === 'SKIPPED') return { category: 'unchanged_skipped', label: 'Unchanged · Skipped' };
  return { category: 'interrupted_outcome', label: `${bStatus} → ${cStatus}` };
}

function isMatrixStatus(s: LeafStatus): s is 'PASSED' | 'FAILED' | 'SKIPPED' {
  return s === 'PASSED' || s === 'FAILED' || s === 'SKIPPED';
}

export interface ReconcileResult {
  matrix: TransitionMatrix3x3;
  rows: CompareDiffRow[];
  confidence: {
    uniqueMatchedCount: number;
    ambiguousGroupCount: number;
    ambiguousBaseRecords: number;
    ambiguousCandRecords: number;
    missingIdentityBase: number;
    missingIdentityCand: number;
    hashOnlyDiagnosticPairs: number;
    hashCollisionPairsSeparated: number;
    candidateOnlyCount: number;
    baselineOnlyCount: number;
    unobservedIncompleteCount: number;
    interruptedOutcomeCount: number;
    exactMatchedObservedCount: number;
  };
  /** Fast lookup for unique exact matches keyed by `testCaseId`. */
  uniqueMatchByTcId: Map<string, { base: LeafTestItem; cand: LeafTestItem }>;
  ambiguousTcIds: Set<string>;
}

const CATEGORY_ORDER: Record<CompareRowCategory, number> = {
  passed_to_failed: 0,
  skipped_to_failed: 1,
  failed_to_failed: 2,
  failed_to_passed: 3,
  passed_to_skipped: 4,
  skipped_to_passed: 5,
  failed_to_skipped: 6,
  interrupted_outcome: 7,
  ambiguous: 8,
  candidate_only: 9,
  unobserved_incomplete: 10,
  baseline_only: 11,
  missing_identity: 12,
  unchanged_skipped: 13,
  unchanged_passed: 14,
};

export function reconcileLaunchPair(
  baseline: ProjectLaunchSummary,
  candidate: ProjectLaunchSummary,
  baseLeaves: LeafTestItem[],
  candLeaves: LeafTestItem[],
): ReconcileResult {
  const isIncompleteCand = INCOMPLETE_LAUNCH_STATUSES.has(candidate.status);

  const baseByTcId = new Map<string, LeafTestItem[]>();
  const candByTcId = new Map<string, LeafTestItem[]>();
  const baseNoId: LeafTestItem[] = [];
  const candNoId: LeafTestItem[] = [];

  // Track 32-bit testCaseHash -> distinct non-empty testCaseIds to detect hash collisions kept separated (PD-DI-14).
  const hashToDistinctTcIds = new Map<number, Set<string>>();

  const recordHash = (item: LeafTestItem) => {
    if (item.testCaseId && item.testCaseHash !== null) {
      const set = hashToDistinctTcIds.get(item.testCaseHash) ?? new Set<string>();
      set.add(item.testCaseId);
      hashToDistinctTcIds.set(item.testCaseHash, set);
    }
  };

  for (const item of baseLeaves) {
    if (item.testCaseId) {
      const arr = baseByTcId.get(item.testCaseId) ?? [];
      arr.push(item);
      baseByTcId.set(item.testCaseId, arr);
      recordHash(item);
    } else {
      baseNoId.push(item);
    }
  }

  for (const item of candLeaves) {
    if (item.testCaseId) {
      const arr = candByTcId.get(item.testCaseId) ?? [];
      arr.push(item);
      candByTcId.set(item.testCaseId, arr);
      recordHash(item);
    } else {
      candNoId.push(item);
    }
  }

  let hashCollisionPairsSeparated = 0;
  for (const tcIds of hashToDistinctTcIds.values()) {
    if (tcIds.size > 1) hashCollisionPairsSeparated += 1;
  }

  const matrix: TransitionMatrix3x3 = {
    PASSED: { PASSED: 0, FAILED: 0, SKIPPED: 0 },
    FAILED: { PASSED: 0, FAILED: 0, SKIPPED: 0 },
    SKIPPED: { PASSED: 0, FAILED: 0, SKIPPED: 0 },
  };

  const rows: CompareDiffRow[] = [];
  const uniqueMatchByTcId = new Map<string, { base: LeafTestItem; cand: LeafTestItem }>();
  const ambiguousTcIds = new Set<string>();

  let uniqueMatchedCount = 0;
  let ambiguousGroupCount = 0;
  let ambiguousBaseRecords = 0;
  let ambiguousCandRecords = 0;
  let candidateOnlyCount = 0;
  let baselineOnlyCount = 0;
  let unobservedIncompleteCount = 0;
  let interruptedOutcomeCount = 0;

  const allTcIds = new Set<string>([...baseByTcId.keys(), ...candByTcId.keys()]);

  for (const tcId of allTcIds) {
    const bItems = baseByTcId.get(tcId) ?? [];
    const cItems = candByTcId.get(tcId) ?? [];
    const rep = cItems[0] ?? bItems[0];

    // 1. Ambiguous duplicate group: cardinality > 1 on either side (PD-DI-16, PD-DI-17).
    if (bItems.length > 1 || cItems.length > 1) {
      ambiguousGroupCount += 1;
      ambiguousBaseRecords += bItems.length;
      ambiguousCandRecords += cItems.length;
      ambiguousTcIds.add(tcId);
      rows.push({
        rowId: `ambig:${tcId}`,
        isUniqueMatch: false,
        transitionKey: null,
        category: 'ambiguous',
        categoryLabel: 'Ambiguous native identity groups (deltas withheld)',
        testCaseId: tcId,
        testCaseHash: rep.testCaseHash,
        matchBasis: `Ambiguous native testCaseId "${tcId}" (${bItems.length} base · ${cItems.length} cand records preserved)`,
        hashOnlyDiagnostic: false,
        displayName: rep.displayName,
        name: rep.name,
        suitePath: rep.suitePath,
        attributes: mergeAttributes([...bItems, ...cItems]),
        baseItems: bItems,
        candItems: cItems,
        durDeltaMs: null,
        durDeltaWithheld: true,
      });
      continue;
    }

    // 2. Exact unique 1:1 native testCaseId match (PD-DI-13, PD-DI-14).
    if (bItems.length === 1 && cItems.length === 1) {
      const b = bItems[0];
      const c = cItems[0];
      uniqueMatchByTcId.set(tcId, { base: b, cand: c });

      // Only standard final outcomes (PASSED/FAILED/SKIPPED) enter the 3x3 transition matrix.
      const entersMatrix = isMatrixStatus(b.status) && isMatrixStatus(c.status);
      if (entersMatrix) {
        uniqueMatchedCount += 1;
        matrix[b.status as 'PASSED' | 'FAILED' | 'SKIPPED'][c.status as 'PASSED' | 'FAILED' | 'SKIPPED'] += 1;
      } else {
        interruptedOutcomeCount += 1;
      }

      const { category, label } = transitionCategory(b.status, c.status);
      const rawDurDeltaMs =
        b.finalDurationMs !== null && c.finalDurationMs !== null ? c.finalDurationMs - b.finalDurationMs : null;

      rows.push({
        rowId: `match:${tcId}`,
        isUniqueMatch: entersMatrix,
        transitionKey: entersMatrix ? `${b.status}->${c.status}` : null,
        category,
        categoryLabel: label,
        testCaseId: tcId,
        testCaseHash: c.testCaseHash ?? b.testCaseHash,
        matchBasis: `Exact unique native testCaseId (${tcId})`,
        hashOnlyDiagnostic: false,
        displayName: c.displayName,
        name: c.name,
        suitePath: c.suitePath || b.suitePath,
        attributes: mergeAttributes([b, c]),
        baseItems: [b],
        candItems: [c],
        durDeltaMs: entersMatrix ? rawDurDeltaMs : null,
        durDeltaWithheld: !entersMatrix,
      });
      continue;
    }

    // 3. Candidate-only (PD-DI-18 — never labeled confirmed regression).
    if (bItems.length === 0 && cItems.length === 1) {
      const c = cItems[0];
      candidateOnlyCount += 1;
      rows.push({
        rowId: `cand:${tcId}:${c.itemId}`,
        isUniqueMatch: false,
        transitionKey: null,
        category: 'candidate_only',
        categoryLabel: 'Candidate-only (no baseline observation)',
        testCaseId: tcId,
        testCaseHash: c.testCaseHash,
        matchBasis: `Exact testCaseId present only in #${candidate.launchId} (not a confirmed regression)`,
        hashOnlyDiagnostic: false,
        displayName: c.displayName,
        name: c.name,
        suitePath: c.suitePath,
        attributes: c.attributes,
        baseItems: [],
        candItems: [c],
        durDeltaMs: null,
        durDeltaWithheld: true,
      });
      continue;
    }

    // 4. Baseline-only OR Not observed in incomplete execution (PD-DI-21).
    if (bItems.length === 1 && cItems.length === 0) {
      const b = bItems[0];
      if (isIncompleteCand) {
        unobservedIncompleteCount += 1;
        rows.push({
          rowId: `unobs:${tcId}:${b.itemId}`,
          isUniqueMatch: false,
          transitionKey: null,
          category: 'unobserved_incomplete',
          categoryLabel: 'Not observed in incomplete execution',
          testCaseId: tcId,
          testCaseHash: b.testCaseHash,
          matchBasis: `Not executed before candidate #${candidate.launchId} ended ${candidate.status}`,
          hashOnlyDiagnostic: false,
          displayName: b.displayName,
          name: b.name,
          suitePath: b.suitePath,
          attributes: b.attributes,
          baseItems: [b],
          candItems: [],
          durDeltaMs: null,
          durDeltaWithheld: true,
        });
      } else {
        baselineOnlyCount += 1;
        rows.push({
          rowId: `base:${tcId}:${b.itemId}`,
          isUniqueMatch: false,
          transitionKey: null,
          category: 'baseline_only',
          categoryLabel: 'Baseline-only (absent in candidate)',
          testCaseId: tcId,
          testCaseHash: b.testCaseHash,
          matchBasis: `Exact testCaseId present only in baseline #${baseline.launchId}`,
          hashOnlyDiagnostic: false,
          displayName: b.displayName,
          name: b.name,
          suitePath: b.suitePath,
          attributes: b.attributes,
          baseItems: [b],
          candItems: [],
          durDeltaMs: null,
          durDeltaWithheld: true,
        });
      }
    }
  }

  // 5. Missing native `testCaseId` items — strictly outside exact 3x3 matrix (PD-DI-15).
  // Allow clearly flagged lower-confidence hash-only diagnostic association when unique on both sides.
  const baseNoIdByHash = new Map<number, LeafTestItem[]>();
  const candNoIdByHash = new Map<number, LeafTestItem[]>();
  for (const item of baseNoId) {
    if (item.testCaseHash !== null) {
      const arr = baseNoIdByHash.get(item.testCaseHash) ?? [];
      arr.push(item);
      baseNoIdByHash.set(item.testCaseHash, arr);
    }
  }
  for (const item of candNoId) {
    if (item.testCaseHash !== null) {
      const arr = candNoIdByHash.get(item.testCaseHash) ?? [];
      arr.push(item);
      candNoIdByHash.set(item.testCaseHash, arr);
    }
  }

  const matchedBaseNoId = new Set<number>();
  const matchedCandNoId = new Set<number>();
  let hashOnlyDiagnosticPairs = 0;

  for (const [hash, bArr] of baseNoIdByHash.entries()) {
    const cArr = candNoIdByHash.get(hash) ?? [];
    // Only form diagnostic hash-only hint when unique on both sides and not colliding with any exact testCaseId hash.
    if (bArr.length === 1 && cArr.length === 1 && !hashToDistinctTcIds.has(hash)) {
      const b = bArr[0];
      const c = cArr[0];
      matchedBaseNoId.add(b.itemId);
      matchedCandNoId.add(c.itemId);
      hashOnlyDiagnosticPairs += 1;
      rows.push({
        rowId: `hashdiag:${hash}:${b.itemId}:${c.itemId}`,
        isUniqueMatch: false,
        transitionKey: null,
        category: 'missing_identity',
        categoryLabel: 'Missing native identity (outside matched matrix)',
        testCaseId: null,
        testCaseHash: hash,
        matchBasis: `Low-confidence hash-only diagnostic hint (32-bit testCaseHash ${hash}; excluded from exact matrix & duration deltas)`,
        hashOnlyDiagnostic: true,
        displayName: c.displayName,
        name: c.name,
        suitePath: c.suitePath || b.suitePath,
        attributes: mergeAttributes([b, c]),
        baseItems: [b],
        candItems: [c],
        durDeltaMs: null,
        durDeltaWithheld: true,
      });
    }
  }

  for (const c of candNoId) {
    if (matchedCandNoId.has(c.itemId)) continue;
    rows.push({
      rowId: `noid-cand:${c.itemId}`,
      isUniqueMatch: false,
      transitionKey: null,
      category: 'missing_identity',
      categoryLabel: 'Missing native identity (outside matched matrix)',
      testCaseId: null,
      testCaseHash: c.testCaseHash,
      matchBasis: `Missing native testCaseId in #${candidate.launchId}${c.testCaseHash !== null ? ` (hash ${c.testCaseHash} unmatched)` : ''}`,
      hashOnlyDiagnostic: false,
      displayName: c.displayName,
      name: c.name,
      suitePath: c.suitePath,
      attributes: c.attributes,
      baseItems: [],
      candItems: [c],
      durDeltaMs: null,
      durDeltaWithheld: true,
    });
  }

  for (const b of baseNoId) {
    if (matchedBaseNoId.has(b.itemId)) continue;
    rows.push({
      rowId: `noid-base:${b.itemId}`,
      isUniqueMatch: false,
      transitionKey: null,
      category: 'missing_identity',
      categoryLabel: 'Missing native identity (outside matched matrix)',
      testCaseId: null,
      testCaseHash: b.testCaseHash,
      matchBasis: isIncompleteCand
        ? `Missing native testCaseId in #${baseline.launchId} (candidate incomplete)`
        : `Missing native testCaseId in #${baseline.launchId}${b.testCaseHash !== null ? ` (hash ${b.testCaseHash} unmatched)` : ''}`,
      hashOnlyDiagnostic: false,
      displayName: b.displayName,
      name: b.name,
      suitePath: b.suitePath,
      attributes: b.attributes,
      baseItems: [b],
      candItems: [],
      durDeltaMs: null,
      durDeltaWithheld: true,
    });
  }

  rows.sort(
    (a, b) =>
      CATEGORY_ORDER[a.category] - CATEGORY_ORDER[b.category] ||
      a.displayName.localeCompare(b.displayName) ||
      a.rowId.localeCompare(b.rowId),
  );

  return {
    matrix,
    rows,
    confidence: {
      uniqueMatchedCount,
      ambiguousGroupCount,
      ambiguousBaseRecords,
      ambiguousCandRecords,
      missingIdentityBase: baseNoId.length,
      missingIdentityCand: candNoId.length,
      hashOnlyDiagnosticPairs,
      hashCollisionPairsSeparated,
      candidateOnlyCount,
      baselineOnlyCount,
      unobservedIncompleteCount,
      interruptedOutcomeCount,
      exactMatchedObservedCount: uniqueMatchedCount + interruptedOutcomeCount,
    },
    uniqueMatchByTcId,
    ambiguousTcIds,
  };
}
