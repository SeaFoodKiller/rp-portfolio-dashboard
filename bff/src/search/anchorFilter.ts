/**
 * Anchor Saved Filter (`qi-all-default-launches`) discovery, exact 6-assertion validation,
 * and provenance tracking (Decisions 3d & 3e; BACKEND_CONTRACT_V3.md §5.2–§5.3 & §6.2).
 *
 * Security invariants:
 * - Zero cross-request TTL caching of filter validity (re-validated before EVERY use).
 * - Post-use `T3` validation supported and enabled by default (`SEARCH_ANCHOR_POSTCHECK=true`).
 * - 100% read-only (`GET /v1/{project}/filter` and `GET /v1/{project}/filter/{id}` only).
 * - Distinguishes `configured_filter_deleted` (`409`) vs `never_configured` (Path D eligible)
 *   via declarative config (`searchAnchorFilters` / `SEARCH_EXPECTED_ANCHOR_PROJECTS`) and
 *   in-process observed filter IDs (honest restart caveat for undeclared projects).
 */
import type { SearchAnchorFilterStatus } from '../../../prototype/src/domain/searchTypes';
import type { SearchAnchorFilterConfig } from '../config';

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export type AnchorValidationResult =
  | { valid: true; filterId: number; name: string }
  | { valid: false; violation: string };

/**
 * Exact 6-assertion validation of the pre-provisioned anchor Saved Filter:
 * 1. `id`: positive safe integer
 * 2. `name`: exact case-sensitive match against `expectedName`
 * 3. `type`: case-insensitive match `'launch'` (rejects `'TestItem'`, `'Log'`, etc.)
 * 4. `conditions`: exact length 1
 * 5. `conditions[0]`: `filteringField === 'number'`, `condition === 'gte'`, `value === '1'`, `negative !== true`
 * 6. `orders`: length >= 1 (at most 2); `orders[0]` is `{ sortingColumn: 'startTime', isAsc: false }`;
 *    optional `orders[1]` must be `{ sortingColumn: 'number' | 'id', isAsc: false }`.
 */
export function validateAnchorFilterSpec(raw: unknown, expectedName: string): AnchorValidationResult {
  if (!isRecord(raw)) return { valid: false, violation: 'invalid_resource' };

  const id = raw.id;
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) {
    return { valid: false, violation: 'invalid_id' };
  }
  if (typeof raw.name !== 'string' || raw.name !== expectedName) {
    return { valid: false, violation: 'name_mismatch' };
  }
  if (typeof raw.type !== 'string' || raw.type.trim().toLowerCase() !== 'launch') {
    return { valid: false, violation: 'type_mismatch' };
  }
  if (!Array.isArray(raw.conditions) || raw.conditions.length !== 1) {
    return { valid: false, violation: 'conditions_count_mismatch' };
  }
  const c0 = raw.conditions[0];
  if (!isRecord(c0)) {
    return { valid: false, violation: 'conditions_or_sort_mismatch' };
  }
  if (
    c0.filteringField !== 'number' ||
    c0.condition !== 'gte' ||
    c0.value !== '1' ||
    c0.negative === true
  ) {
    return { valid: false, violation: 'conditions_or_sort_mismatch' };
  }

  if (!Array.isArray(raw.orders) || raw.orders.length < 1 || raw.orders.length > 2) {
    return { valid: false, violation: 'orders_mismatch' };
  }
  const o0 = raw.orders[0];
  if (!isRecord(o0) || o0.sortingColumn !== 'startTime' || o0.isAsc !== false) {
    return { valid: false, violation: 'orders_mismatch' };
  }
  if (raw.orders.length === 2) {
    const o1 = raw.orders[1];
    if (
      !isRecord(o1) ||
      (o1.sortingColumn !== 'number' && o1.sortingColumn !== 'id') ||
      o1.isAsc !== false
    ) {
      return { valid: false, violation: 'orders_mismatch' };
    }
  }

  return { valid: true, filterId: id, name: raw.name };
}

export type MissingAnchorProvenance = 'declarative_config' | 'observed_in_process' | 'never_configured';

/**
 * In-process registry pairing declarative `expectedAnchorFilters` with observed filter IDs
 * seen during the current pod lifetime. Does NOT cache filter validity!
 */
export class AnchorFilterRegistry {
  private readonly declared: Record<string, SearchAnchorFilterConfig>;
  private readonly observed = new Map<string, { filterId: number; lastSeenAtMs: number }>();
  private readonly lastStatus = new Map<string, SearchAnchorFilterStatus>();

  constructor(declared: Record<string, SearchAnchorFilterConfig> = {}) {
    this.declared = { ...declared };
  }

  getDeclaration(project: string): SearchAnchorFilterConfig | null {
    const d = this.declared[project];
    if (!d) return null;
    if (d.expected === false && d.filterId === undefined) return null;
    return d;
  }

  recordObserved(project: string, filterId: number, nowMs: number): void {
    this.observed.set(project, { filterId, lastSeenAtMs: nowMs });
    this.lastStatus.set(project, 'configured_valid');
  }

  recordStatus(project: string, status: SearchAnchorFilterStatus): void {
    this.lastStatus.set(project, status);
  }

  getObservedFilterId(project: string): number | null {
    return this.observed.get(project)?.filterId ?? null;
  }

  classifyMissing(project: string): MissingAnchorProvenance {
    const decl = this.getDeclaration(project);
    if (decl && (decl.expected === true || decl.filterId !== undefined)) {
      return 'declarative_config';
    }
    if (this.observed.has(project)) {
      return 'observed_in_process';
    }
    return 'never_configured';
  }

  /** Lightweight non-authoritative hint for `/executions/facets` (never used to bypass pre-check!). */
  getStatusHint(project: string, isOperatorRestricted: boolean): SearchAnchorFilterStatus {
    if (isOperatorRestricted) return 'operator_restricted';
    const seen = this.lastStatus.get(project);
    if (seen) return seen;
    return 'unknown';
  }
}
