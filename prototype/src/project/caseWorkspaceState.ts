/**
 * Shared state types and pure helpers for Project A (Single-Case Investigation)
 * and Project B (On-Demand Dual-Case Verification).
 *
 * Strictly enforces:
 * - Physical execution identity (`launchId:itemId`) + full native `testCaseId`
 * - Neutral factual lexical comparison (NEVER infers or claims root-cause sameness)
 * - In-session cache keying scoped by project + launchId + itemId + baselineId
 */
import type { EnrichedLeafItem, ItemEvidenceDto } from '../domain/projectTypes';
import type { PageSizeOption } from './state';
import { parsePrimaryErrorSummary } from './searchLogic';

export interface CaseRef {
  launchId: number;
  itemId: number;
  baselineId?: number | null;
  rowDomId?: string;
  label?: string;
  testCaseId?: string | null;
  itemSnapshot?: EnrichedLeafItem | null;
}

export interface PaneLoadState {
  target: CaseRef | null;
  evidence: ItemEvidenceDto | null;
  loading: boolean;
  error: string | null;
  canceled: boolean;
}

export type FailuresViewMode =
  | { kind: 'list' }
  | { kind: 'single'; active: CaseRef; returnRowDomId?: string; returnScrollY?: number }
  | { kind: 'dual'; pinned: CaseRef; compare: CaseRef | null; returnRowDomId?: string; returnScrollY?: number };

export interface CompareOriginContext {
  baseId: number;
  candId: number;
  originCase: CaseRef;
  returnMode: 'single' | 'dual';
  pinnedCase?: CaseRef;
  compareCase?: CaseRef | null;
  returnRowDomId?: string;
  returnScrollY?: number;
  listPage?: number;
  listPageSize?: PageSizeOption;
}

export function emptyPaneState(target: CaseRef | null = null): PaneLoadState {
  return {
    target,
    evidence: null,
    loading: false,
    error: null,
    canceled: false,
  };
}

export function makeEvidenceCacheKey(
  project: string,
  launchId: number,
  itemId: number,
  baselineId?: number | null,
): string {
  return `${project}:${launchId}:${itemId}:${baselineId ?? 'none'}`;
}

/**
 * Strict physical-identity guard ensuring a stale or out-of-order response from an earlier
 * item or launch never renders inside a single-case or dual-case pane.
 */
export function isMatchingPaneEvidence(
  target: CaseRef | null,
  evidence: ItemEvidenceDto | null,
): evidence is ItemEvidenceDto {
  if (!target || !evidence) return false;
  return evidence.launchId === target.launchId && evidence.item.itemId === target.itemId;
}

/**
 * Converts an `EnrichedLeafItem` from the current Failures launch analysis into a `CaseRef`.
 */
export function leafItemToCaseRef(
  item: EnrichedLeafItem,
  launchId: number,
  baselineId?: number | null,
): CaseRef {
  return {
    launchId,
    itemId: item.itemId,
    baselineId: baselineId ?? null,
    rowDomId: `pj-case-row-fl-${launchId}-${item.itemId}`,
    label: item.displayName,
    testCaseId: item.testCaseId,
    itemSnapshot: item,
  };
}

/**
 * Chooses the initial right-side comparison case when the user enters Dual-Case mode:
 * picks the next distinct item in the active filtered list, falling back to the previous distinct item,
 * or null if fewer than 2 filtered items exist.
 */
export function pickDefaultCompareCase(
  pinned: CaseRef,
  visibleItems: readonly EnrichedLeafItem[],
  anchorLaunchId: number,
  baselineId?: number | null,
): CaseRef | null {
  if (visibleItems.length === 0) return null;
  const idx = visibleItems.findIndex(
    (it) => anchorLaunchId === pinned.launchId && it.itemId === pinned.itemId,
  );
  if (idx >= 0) {
    if (idx + 1 < visibleItems.length) {
      return leafItemToCaseRef(visibleItems[idx + 1], anchorLaunchId, baselineId);
    }
    if (idx - 1 >= 0) {
      return leafItemToCaseRef(visibleItems[idx - 1], anchorLaunchId, baselineId);
    }
    return null;
  }
  const firstDistinct = visibleItems.find(
    (it) => !(anchorLaunchId === pinned.launchId && it.itemId === pinned.itemId),
  );
  return firstDistinct ? leafItemToCaseRef(firstDistinct, anchorLaunchId, baselineId) : null;
}

export type DualLexicalComparison = 'none' | 'same_execution' | 'same_assertion_text' | 'different_assertion_text';

function normText(s: string | null | undefined): string {
  return (s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Pure lexical comparison of error summary text between two loaded cases.
 * Strictly factual — never claims same or different root cause.
 */
export function compareDualCaseLexicalSummary(
  left: ItemEvidenceDto | null,
  right: ItemEvidenceDto | null,
): DualLexicalComparison {
  if (!left || !right) return 'none';
  if (left.launchId === right.launchId && left.item.itemId === right.item.itemId) {
    return 'same_execution';
  }
  const leftSummary = parsePrimaryErrorSummary(left.logs, left.item.defect?.comment);
  const rightSummary = parsePrimaryErrorSummary(right.logs, right.item.defect?.comment);
  if (!leftSummary.headline && !rightSummary.headline) return 'none';
  if (
    leftSummary.headline &&
    rightSummary.headline &&
    normText(leftSummary.errorType) === normText(rightSummary.errorType) &&
    normText(leftSummary.headline) === normText(rightSummary.headline)
  ) {
    return 'same_assertion_text';
  }
  return 'different_assertion_text';
}
