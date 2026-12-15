/**
 * Pure presentation-layer localization helpers for structured backend DTO fields
 * (Compare eligibility, diff categories, match basis, leaf statuses, diagnostic
 * exclusions, reporting gaps, and failure lifecycle tooltips).
 *
 * Preserves all BFF API contracts and analytical calculations unchanged; always
 * falls back gracefully to the backend string if an unexpected shape arrives.
 */
import type {
  CompareDiffRow,
  CompareDto,
  CompareRowCategory,
  EnrichedLeafItem,
  ProjectLaunchSummary,
  ReportingGapInfo,
} from '../domain/projectTypes';
import type { MsgValue } from '../domain/messages';
import { t } from '../i18n/t';

export type TranslateFn = (id: string, values?: Record<string, MsgValue>) => string;

const STATUS_CODE_KEYS: Record<string, string> = {
  PASSED: 'pj.status.code.PASSED',
  FAILED: 'pj.status.code.FAILED',
  SKIPPED: 'pj.status.code.SKIPPED',
  INTERRUPTED: 'pj.status.code.INTERRUPTED',
  IN_PROGRESS: 'pj.status.code.IN_PROGRESS',
  STOPPED: 'pj.status.code.STOPPED',
  ABSENT: 'pj.status.code.ABSENT',
  AMBIGUOUS: 'pj.status.code.AMBIGUOUS',
};

const COMPARE_CATEGORY_KEYS: Record<CompareRowCategory, string> = {
  passed_to_failed: 'pj.cp.cat.passed_to_failed',
  failed_to_passed: 'pj.cp.cat.failed_to_passed',
  failed_to_failed: 'pj.cp.cat.failed_to_failed',
  passed_to_skipped: 'pj.cp.cat.passed_to_skipped',
  skipped_to_passed: 'pj.cp.cat.skipped_to_passed',
  skipped_to_failed: 'pj.cp.cat.skipped_to_failed',
  failed_to_skipped: 'pj.cp.cat.failed_to_skipped',
  unchanged_passed: 'pj.cp.cat.unchanged_passed',
  unchanged_skipped: 'pj.cp.cat.unchanged_skipped',
  interrupted_outcome: 'pj.cp.cat.interrupted_outcome',
  ambiguous: 'pj.cp.cat.ambiguous',
  candidate_only: 'pj.cp.cat.candidate_only',
  baseline_only: 'pj.cp.cat.baseline_only',
  unobserved_incomplete: 'pj.cp.cat.unobserved_incomplete',
  missing_identity: 'pj.cp.cat.missing_identity',
};

export function formatLeafStatus(status: string | null | undefined, tFn: TranslateFn = t): string {
  if (!status) return '—';
  const key = STATUS_CODE_KEYS[status.toUpperCase()];
  return key ? tFn(key) : status;
}

export function formatCohortTileShort(
  status: string,
  retryCount: number,
  recordCount: number,
  tFn: TranslateFn = t,
): string {
  if (status === 'AMBIGUOUS') return tFn('pj.insp.tileAmbig', { n: recordCount });
  if (status === 'PASSED') return retryCount > 0 ? tFn('pj.insp.tilePassRetry') : tFn('pj.insp.tilePass');
  if (status === 'FAILED') return tFn('pj.insp.tileFail');
  if (status === 'SKIPPED') return tFn('pj.insp.tileSkip');
  return '—';
}

export function formatCompareCategory(
  category: CompareRowCategory,
  fallbackLabel: string,
  tFn: TranslateFn = t,
): string {
  const key = COMPARE_CATEGORY_KEYS[category];
  return key ? tFn(key) : fallbackLabel;
}

export function formatCompareMatchBasis(
  row: CompareDiffRow,
  dto: CompareDto,
  tFn: TranslateFn = t,
): string {
  if (row.category === 'ambiguous' && row.testCaseId) {
    return tFn('pj.cp.basis.ambiguous', {
      id: row.testCaseId,
      baseN: row.baseItems.length,
      candN: row.candItems.length,
    });
  }
  if (row.category === 'candidate_only') {
    return tFn('pj.cp.basis.candidateOnly', { candId: dto.candidate.launchId });
  }
  if (row.category === 'unobserved_incomplete') {
    return tFn('pj.cp.basis.unobservedIncomplete', {
      candId: dto.candidate.launchId,
      status: formatLeafStatus(dto.candidate.status, tFn),
    });
  }
  if (row.category === 'baseline_only') {
    return tFn('pj.cp.basis.baselineOnly', { baseId: dto.baseline.launchId });
  }
  if (row.category === 'missing_identity') {
    if (row.hashOnlyDiagnostic && row.testCaseHash !== null) {
      return tFn('pj.cp.basis.hashDiag', { hash: String(row.testCaseHash) });
    }
    if (row.candItems.length > 0 && row.baseItems.length === 0) {
      return row.testCaseHash !== null
        ? tFn('pj.cp.basis.missingIdHash', { runId: dto.candidate.launchId, hash: String(row.testCaseHash) })
        : tFn('pj.cp.basis.missingId', { runId: dto.candidate.launchId });
    }
    if (row.baseItems.length > 0 && row.candItems.length === 0) {
      if (dto.eligibility.isIncompleteCandidate) {
        return tFn('pj.cp.basis.missingIdBaseIncomplete', { runId: dto.baseline.launchId });
      }
      return row.testCaseHash !== null
        ? tFn('pj.cp.basis.missingIdHash', { runId: dto.baseline.launchId, hash: String(row.testCaseHash) })
        : tFn('pj.cp.basis.missingId', { runId: dto.baseline.launchId });
    }
  }
  if (row.testCaseId && row.baseItems.length === 1 && row.candItems.length === 1) {
    return tFn('pj.cp.basis.exactUnique', { id: row.testCaseId });
  }
  return row.matchBasis;
}

export function formatDiagnosticExclusionReason(
  launch: ProjectLaunchSummary,
  tFn: TranslateFn = t,
): string {
  if (launch.mode === 'DEBUG' || launch.diagnosticKind === 'debug') {
    return tFn('pj.diag.reason.debug');
  }
  if (launch.diagnosticKind === 'interrupted') {
    return tFn('pj.diag.reason.interrupted', { status: formatLeafStatus(launch.status, tFn) });
  }
  if (launch.status === 'IN_PROGRESS') {
    return tFn('pj.diag.reason.inProgress');
  }
  if (launch.counts.total === 0) {
    return tFn('pj.diag.reason.empty');
  }
  if (launch.diagnosticKind === 'adhoc') {
    return tFn('pj.diag.reason.adhoc', { runType: launch.runType ?? 'adhoc' });
  }
  if (launch.scopeId === 'obs:unmatched') {
    return tFn('pj.diag.reason.unmatchedStream');
  }
  if (launch.diagnosticKind === 'excluded') {
    return tFn('pj.diag.reason.policy');
  }
  return launch.excludedReason ?? tFn('pj.insp.diagDefaultReason');
}

export function formatCompareEligibility(
  dto: CompareDto,
  tFn: TranslateFn = t,
): { title: string; reason: string } {
  const { eligibility, baseline, candidate, baselineCheck, candidateCheck } = dto;
  const baseTotal = baseline.counts.total;
  const candTotal = candidate.counts.total;

  // Extract configured tolerance % if reported by backend (defaults to 10%).
  const tolMatch = eligibility.reason.match(/±(\d+)%/);
  const tolPct = tolMatch ? Number(tolMatch[1]) : 10;

  // 1. Incomplete leaf pagination override (from service.ts).
  if (!baselineCheck.paginationComplete || !candidateCheck.paginationComplete) {
    return {
      title: tFn('pj.cp.elig.paginationTitle'),
      reason: tFn('pj.cp.elig.paginationReason'),
    };
  }

  // 2. Incomplete candidate.
  if (eligibility.isIncompleteCandidate) {
    const st = formatLeafStatus(candidate.status, tFn);
    return {
      title: tFn('pj.cp.elig.incompCandTitle', { status: st }),
      reason: tFn('pj.cp.elig.incompCandReason', {
        candId: candidate.launchId,
        status: st,
        candTotal,
        baseTotal,
      }),
    };
  }

  // 3. Incomplete baseline.
  if (eligibility.isIncompleteBaseline) {
    const st = formatLeafStatus(baseline.status, tFn);
    return {
      title: tFn('pj.cp.elig.incompBaseTitle', { status: st }),
      reason: tFn('pj.cp.elig.incompBaseReason', {
        baseId: baseline.launchId,
        status: st,
      }),
    };
  }

  // 4. Non-qualified execution (debug / ad-hoc / policy excluded).
  if (!candidate.qualified || !baseline.qualified) {
    const nonQual = !candidate.qualified ? candidate : baseline;
    return {
      title: tFn('pj.cp.elig.nonQualTitle'),
      reason: tFn('pj.cp.elig.nonQualReason', {
        detail: formatDiagnosticExclusionReason(nonQual, tFn),
      }),
    };
  }

  // 5. Empty execution.
  if (baseTotal === 0 || candTotal === 0) {
    return {
      title: tFn('pj.cp.elig.emptyTitle'),
      reason: tFn('pj.cp.elig.emptyReason'),
    };
  }

  // 6. Cross-scope or heterogeneous observed launches.
  if (eligibility.isCrossScope) {
    const hasDeclared =
      Boolean(baseline.env || baseline.runType || baseline.declaredScope) ||
      Boolean(candidate.env || candidate.runType || candidate.declaredScope);
    if (!hasDeclared && baseline.streamId === null && candidate.streamId === null && baseline.name !== candidate.name) {
      return {
        title: tFn('pj.cp.elig.heteroTitle'),
        reason: tFn('pj.cp.elig.heteroReason', {
          baseName: baseline.name,
          candName: candidate.name,
        }),
      };
    }
    return {
      title: tFn('pj.cp.elig.crossScopeTitle'),
      reason: tFn('pj.cp.elig.crossScopeReason', {
        baseScope: `${baseline.env ?? '—'} / ${baseline.runType ?? '—'} / ${baseline.declaredScope ?? '—'}`,
        candScope: `${candidate.env ?? '—'} / ${candidate.runType ?? '—'} / ${candidate.declaredScope ?? '—'}`,
      }),
    };
  }

  // 7. Volume shifted beyond tolerance.
  if (eligibility.status === 'low') {
    const pctNum = eligibility.volumeDeltaPct ?? 0;
    const pctStr = `${pctNum >= 0 ? '+' : ''}${pctNum.toFixed(1)}%`;
    return {
      title: tFn('pj.cp.elig.lowVolTitle'),
      reason: tFn('pj.cp.elig.lowVolReason', {
        pct: pctStr,
        baseTotal,
        candTotal,
        tolPct,
      }),
    };
  }

  // 8. Eligible like-for-like comparison.
  if (eligibility.status === 'eligible' && eligibility.allowOfficialDelta) {
    return {
      title: tFn('pj.cp.elig.eligibleTitle'),
      reason: tFn('pj.cp.elig.eligibleReason', {
        baseTotal,
        candTotal,
        tolPct,
      }),
    };
  }

  return { title: eligibility.title, reason: eligibility.reason };
}

export function formatReportingGapDetail(gap: ReportingGapInfo, tFn: TranslateFn = t): string {
  const between = gap.detail.match(/between #(\d+) and #(\d+)/);
  if (between) {
    return tFn('pj.insp.gapDetailBetween', {
      cadence: gap.cadenceHours,
      grace: gap.graceHours,
      from: Number(between[1]),
      to: Number(between[2]),
    });
  }
  return tFn('pj.insp.gapDetailGeneric', {
    cadence: gap.cadenceHours,
    grace: gap.graceHours,
  });
}

export function formatLifecycleTooltip(
  item: EnrichedLeafItem,
  anchorId: number,
  baselineId: number | null,
  tFn: TranslateFn = t,
): string {
  if (item.lifecycle === 'ambiguous') {
    return tFn('pj.lc.tip.ambiguous', { id: item.testCaseId ?? '—' });
  }
  if (item.lifecycle === 'candidate_only' && baselineId !== null) {
    return tFn(item.historyIncomplete ? 'pj.lc.tip.candidateOnlyPartial' : 'pj.lc.tip.candidateOnly', {
      anchor: anchorId,
      base: baselineId,
    });
  }
  if (item.lifecycle === 'reintroduced' && baselineId !== null) {
    return tFn('pj.lc.tip.reintroduced', {
      base: baselineId,
      anchor: anchorId,
      runs: item.observedHistoryRuns,
    });
  }
  if (item.lifecycle === 'passed_to_failed' && baselineId !== null) {
    return tFn(item.historyIncomplete ? 'pj.lc.tip.passedToFailedPartial' : 'pj.lc.tip.passedToFailed', {
      base: baselineId,
      anchor: anchorId,
      runs: item.observedHistoryRuns,
    });
  }
  if (item.lifecycle === 'persistent' && baselineId !== null) {
    return tFn(item.historyIncomplete ? 'pj.lc.tip.persistentPartial' : 'pj.lc.tip.persistent', {
      base: baselineId,
      anchor: anchorId,
      streak: item.consecutiveFailures,
      runs: item.observedHistoryRuns,
    });
  }
  if (item.lifecycle === 'recovered' && baselineId !== null) {
    return tFn('pj.lc.tip.recovered', { base: baselineId, anchor: anchorId });
  }
  if (item.lifecycle === 'unknown_history') {
    if (!item.testCaseId) {
      return tFn('pj.lc.tip.missingId', { anchor: anchorId });
    }
    if (baselineId === null) {
      return tFn('pj.lc.tip.noBaseline', { anchor: anchorId });
    }
  }
  return item.lifecycleReason;
}
