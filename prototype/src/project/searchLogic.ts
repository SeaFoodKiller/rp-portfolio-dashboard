/**
 * Pure, deterministic client logic for V3 Cross-Launch Test Execution Search.
 *
 * Security & correctness invariants:
 * - Uses `Map` / `Set` exclusively for dynamic keys (zero prototype-pollution issues `DEV-V32-07`).
 * - Zero hardcoded domain/clearing keywords in `rankSemanticTags` (`FINAL-05`).
 * - Exact client-side mirror of `bff/src/search/validation.ts` rules (`3.0.0-rc2` + Decision `3a`).
 * - Never emits client launch ID lists or saved-filter IDs in search query parameters.
 * - Implements delegated Decision 2 (`40 px` hysteresis adaptive Split threshold) and
 *   `UX-POLISH-01` (`classifyEvidenceDensity`).
 */
import type {
  ExecutionSearchCoverageDto,
  ExecutionSearchItemDto,
  ExecutionSearchMode,
  ParsedAttributeToken,
  SearchableItemStatus,
  SearchErrorCode,
  SearchPreviewEvidenceResponseDto,
  SearchWindowPreset,
} from '../domain/searchTypes';

export const DAY_MS = 86_400_000;
export const DEFAULT_WINDOW_DAYS = 14;
export const MAX_WINDOW_DAYS = 90;
export const MAX_WINDOW_MS = MAX_WINDOW_DAYS * DAY_MS; // 7_776_000_000
export const MIN_EPOCH_MS = 946_684_800_000; // 2000-01-01T00:00:00.000Z
export const MAX_FUTURE_SKEW_MS = DAY_MS; // 24h client-timezone tolerance
export const MAX_TEXT_LEN = 400;
export const MAX_LATTR = 8;
export const MAX_IATTR = 5;
export const MAX_ATTR_RAW_LEN = 256;
export const MAX_ATTR_PART_LEN = 128;
export const MAX_ISSUE_TYPES = 10;
export const MAX_PAGE = 200;
export const DEFAULT_TOOLTIP_MAX_LEN = 320;

export const INTERNAL_ATTR_PREFIXES: readonly string[] = ['pf.seed_', 'seed_'];
export const ALL_SEARCHABLE_STATUSES: readonly SearchableItemStatus[] = [
  'PASSED',
  'FAILED',
  'SKIPPED',
  'INTERRUPTED',
];
export const VALID_STATUS_SET = new Set<string>(ALL_SEARCHABLE_STATUSES);

// Decision 2 container-width thresholds on `.fte-canvas` (40 px hysteresis band)
export const SPLIT_INITIAL_WIDTH = 1120;
export const SPLIT_ENTER_WIDTH = 1140;
export const SPLIT_EXIT_WIDTH = 1100;
export const EXPAND_TWOCOL_MIN = 1000;
export const DUAL_TAGS_MIN = 1220;
export const COMPACT_META_TWOCOL_MIN = 900;

const CONTROL_CHAR_RE = /[\u0000-\u001F\u007F]/;
const ISSUE_TYPE_RE = /^[a-z]{2}[a-z0-9_]{1,40}$/;
const DATE_YMD_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const STACK_TRACE_MARKER_RE =
  /(?:^\s*at\s+[\w.$<>]+\([^)]*:\d+\)|\bCaused by:|Traceback \(most recent call last\)|^\s*File\s+".+",\s+line\s+\d+|\bStack\s*trace\b)/im;

const ITEM_UNAVAILABLE_ERROR_CODES = new Set<SearchErrorCode>([
  'item_forbidden',
  'target_not_found',
  'target_launch_mismatch',
  'target_not_statistical_leaf',
  'target_excluded_launch',
]);

export type SearchQueryMode = 'scenarioName' | 'testCaseId';
export type SearchDraftWindow = '14d_auto' | SearchWindowPreset;
export type AdaptiveSplitMode = 'split' | 'overlay';
export type SearchLayoutMode = 'browse' | 'split' | 'overlay' | 'expand';
export type EvidenceDensity = 'compact' | 'rich' | 'expand';
export type SearchPageSize = 25 | 50 | 100;

export interface SearchDraftQuery {
  mode: SearchQueryMode;
  text: string;
  window: SearchDraftWindow;
  dateFrom: string; // YYYY-MM-DD when window === 'custom'
  dateTo: string; // YYYY-MM-DD when window === 'custom'
  launchName: string;
  includeInterrupted: boolean;
  lattr: string[];
  iattr: string[];
  statuses: SearchableItemStatus[];
  issueTypes: string[];
  hasRetries: boolean;
}

export interface SearchValidationIssue {
  code: SearchErrorCode;
  field?: string;
  messageKey: string;
  params?: Record<string, string | number>;
}

export type ParsedClientTag =
  | { ok: true; token: ParsedAttributeToken; canonical: string; isBare: boolean }
  | { ok: false; issue: SearchValidationIssue };

export function createEmptySearchDraft(seedText = ''): SearchDraftQuery {
  return {
    mode: 'scenarioName',
    text: seedText,
    window: '14d_auto',
    dateFrom: '',
    dateTo: '',
    launchName: '',
    includeInterrupted: false,
    lattr: [],
    iattr: [],
    statuses: [],
    issueTypes: [],
    hasRetries: false,
  };
}

export function cloneSearchDraft(draft: SearchDraftQuery): SearchDraftQuery {
  return {
    mode: draft.mode,
    text: draft.text,
    window: draft.window,
    dateFrom: draft.dateFrom,
    dateTo: draft.dateTo,
    launchName: draft.launchName,
    includeInterrupted: draft.includeInterrupted,
    lattr: [...draft.lattr],
    iattr: [...draft.iattr],
    statuses: [...draft.statuses],
    issueTypes: [...draft.issueTypes],
    hasRetries: draft.hasRetries,
  };
}

function sameStringSet(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const sortedA = [...a].sort();
  const sortedB = [...b].sort();
  for (let i = 0; i < sortedA.length; i += 1) {
    if (sortedA[i] !== sortedB[i]) return false;
  }
  return true;
}

export function areSearchDraftsEqual(a: SearchDraftQuery, b: SearchDraftQuery): boolean {
  if (a.mode !== b.mode) return false;
  const textA = a.mode === 'testCaseId' ? a.text : a.text.trim();
  const textB = b.mode === 'testCaseId' ? b.text : b.text.trim();
  if (textA !== textB) return false;
  if (a.window !== b.window) return false;
  if (a.window === 'custom' && (a.dateFrom !== b.dateFrom || a.dateTo !== b.dateTo)) return false;
  if (a.launchName.trim() !== b.launchName.trim()) return false;
  if (a.includeInterrupted !== b.includeInterrupted) return false;
  if (a.hasRetries !== b.hasRetries) return false;
  if (!sameStringSet(a.lattr, b.lattr)) return false;
  if (!sameStringSet(a.iattr, b.iattr)) return false;
  if (!sameStringSet(a.statuses, b.statuses)) return false;
  if (!sameStringSet(a.issueTypes, b.issueTypes)) return false;
  return true;
}

export function formatTagParts(raw: string): { isBare: boolean; key: string | null; value: string } {
  const idx = raw.indexOf(':');
  if (idx === -1) return { isBare: true, key: null, value: raw };
  return { isBare: false, key: raw.slice(0, idx), value: raw.slice(idx + 1) };
}

/**
 * Parses and validates a single `lattr` or `iattr` tag using the exact first-colon ABNF rules
 * enforced by `bff/src/search/validation.ts`.
 */
export function parseAttributeInput(raw: string, field: 'lattr' | 'iattr' = 'lattr'): ParsedClientTag {
  if (CONTROL_CHAR_RE.test(raw)) {
    return {
      ok: false,
      issue: { code: 'invalid_control_character', field, messageKey: 'search.val.controlChar' },
    };
  }
  if (raw.includes(',')) {
    return {
      ok: false,
      issue: { code: 'comma_not_supported', field, messageKey: 'search.val.commaNotSupported' },
    };
  }
  if (raw.length === 0 || raw.trim().length === 0) {
    return {
      ok: false,
      issue: { code: 'invalid_attribute_syntax', field, messageKey: 'search.val.attrEmpty' },
    };
  }
  if (raw.length > MAX_ATTR_RAW_LEN) {
    return {
      ok: false,
      issue: {
        code: 'attribute_too_long',
        field,
        messageKey: 'search.val.attrTooLong',
        params: { max: MAX_ATTR_RAW_LEN },
      },
    };
  }

  const colonIdx = raw.indexOf(':');
  if (colonIdx === -1) {
    if (raw !== raw.trim()) {
      return {
        ok: false,
        issue: { code: 'invalid_attribute_whitespace', field, messageKey: 'search.val.attrWhitespace' },
      };
    }
    if (raw.length > MAX_ATTR_PART_LEN) {
      return {
        ok: false,
        issue: {
          code: 'attribute_too_long',
          field,
          messageKey: 'search.val.attrPartTooLong',
          params: { max: MAX_ATTR_PART_LEN },
        },
      };
    }
    return {
      ok: true,
      token: { kind: 'tag', key: null, value: raw },
      canonical: raw,
      isBare: true,
    };
  }

  const key = raw.slice(0, colonIdx);
  const value = raw.slice(colonIdx + 1);
  if (key.length === 0 || key.trim().length === 0) {
    return {
      ok: false,
      issue: { code: 'invalid_attribute_empty_key', field, messageKey: 'search.val.attrEmptyKey' },
    };
  }
  if (value.length === 0 || value.trim().length === 0) {
    return {
      ok: false,
      issue: { code: 'invalid_attribute_empty_value', field, messageKey: 'search.val.attrEmptyValue' },
    };
  }
  if (key !== key.trim() || value !== value.trim()) {
    return {
      ok: false,
      issue: { code: 'invalid_attribute_whitespace', field, messageKey: 'search.val.attrWhitespace' },
    };
  }
  if (key.length > MAX_ATTR_PART_LEN || value.length > MAX_ATTR_PART_LEN) {
    return {
      ok: false,
      issue: {
        code: 'attribute_too_long',
        field,
        messageKey: 'search.val.attrPartTooLong',
        params: { max: MAX_ATTR_PART_LEN },
      },
    };
  }
  if (INTERNAL_ATTR_PREFIXES.some((prefix) => key.startsWith(prefix))) {
    return {
      ok: false,
      issue: { code: 'forbidden_internal_attribute', field, messageKey: 'search.val.attrInternal' },
    };
  }

  return {
    ok: true,
    token: { kind: 'kv', key, value },
    canonical: `${key}:${value}`,
    isBare: false,
  };
}

/** Returns the single Launch attribute key currently having >= 2 distinct OR values, or null. */
export function getActiveLaunchOrKey(lattr: readonly string[]): string | null {
  const counts = new Map<string, Set<string>>();
  for (const raw of lattr) {
    const p = formatTagParts(raw);
    if (p.isBare || !p.key) continue;
    const set = counts.get(p.key) ?? new Set<string>();
    set.add(p.value);
    counts.set(p.key, set);
  }
  for (const [k, vals] of counts.entries()) {
    if (vals.size >= 2) return k;
  }
  return null;
}

export function validateAddLaunchTag(
  existing: readonly string[],
  raw: string,
): { ok: true; canonical: string; duplicate: boolean } | { ok: false; issue: SearchValidationIssue } {
  const parsed = parseAttributeInput(raw, 'lattr');
  if (!parsed.ok) return parsed;
  if (existing.includes(parsed.canonical)) {
    return { ok: true, canonical: parsed.canonical, duplicate: true };
  }
  if (existing.length >= MAX_LATTR) {
    return {
      ok: false,
      issue: {
        code: 'too_many_launch_attributes',
        field: 'lattr',
        messageKey: 'search.val.tooManyLattr',
        params: { max: MAX_LATTR },
      },
    };
  }
  const next = [...existing, parsed.canonical];
  const byKey = new Map<string, Set<string>>();
  for (const entry of next) {
    const p = formatTagParts(entry);
    if (p.isBare || !p.key) continue;
    const set = byKey.get(p.key) ?? new Set<string>();
    set.add(p.value);
    byKey.set(p.key, set);
  }
  let multiCount = 0;
  for (const vals of byKey.values()) {
    if (vals.size >= 2) multiCount += 1;
  }
  if (multiCount >= 2) {
    return {
      ok: false,
      issue: {
        code: 'too_many_launch_or_keys',
        field: 'lattr',
        messageKey: 'search.val.tooManyLaunchOrKeys',
      },
    };
  }
  return { ok: true, canonical: parsed.canonical, duplicate: false };
}

export function validateAddCaseTag(
  existing: readonly string[],
  raw: string,
): { ok: true; canonical: string; duplicate: boolean } | { ok: false; issue: SearchValidationIssue } {
  const parsed = parseAttributeInput(raw, 'iattr');
  if (!parsed.ok) return parsed;
  if (existing.includes(parsed.canonical)) {
    return { ok: true, canonical: parsed.canonical, duplicate: true };
  }
  if (existing.length >= MAX_IATTR) {
    return {
      ok: false,
      issue: {
        code: 'too_many_item_attributes',
        field: 'iattr',
        messageKey: 'search.val.tooManyIattr',
        params: { max: MAX_IATTR },
      },
    };
  }
  if (!parsed.isBare && parsed.token.key) {
    for (const entry of existing) {
      const p = formatTagParts(entry);
      if (!p.isBare && p.key === parsed.token.key && p.value !== parsed.token.value) {
        return {
          ok: false,
          issue: {
            code: 'item_same_key_unsupported',
            field: 'iattr',
            messageKey: 'search.val.itemSameKeyUnsupported',
            params: { key: parsed.token.key },
          },
        };
      }
    }
  }
  return { ok: true, canonical: parsed.canonical, duplicate: false };
}

/**
 * Parses `YYYY-MM-DD` start/end strings into UTC epoch-millisecond boundaries.
 * Using UTC boundaries makes validation deterministic across environments and test runners.
 */
export function parseCustomDateBounds(
  dateFrom: string,
  dateTo: string,
): { fromMs: number; toMs: number } | null {
  const fm = DATE_YMD_RE.exec(dateFrom.trim());
  const tm = DATE_YMD_RE.exec(dateTo.trim());
  if (!fm || !tm) return null;
  const fy = Number(fm[1]);
  const fmo = Number(fm[2]);
  const fd = Number(fm[3]);
  const ty = Number(tm[1]);
  const tmo = Number(tm[2]);
  const td = Number(tm[3]);

  const fromDate = new Date(Date.UTC(fy, fmo - 1, fd, 0, 0, 0, 0));
  const toDate = new Date(Date.UTC(ty, tmo - 1, td, 23, 59, 59, 999));

  // Verify calendar rollover did not occur (e.g. 2026-02-31)
  if (
    fromDate.getUTCFullYear() !== fy ||
    fromDate.getUTCMonth() !== fmo - 1 ||
    fromDate.getUTCDate() !== fd ||
    toDate.getUTCFullYear() !== ty ||
    toDate.getUTCMonth() !== tmo - 1 ||
    toDate.getUTCDate() !== td
  ) {
    return null;
  }

  return { fromMs: fromDate.getTime(), toMs: toDate.getTime() };
}

/**
 * Validates the complete draft query mirroring `bff/src/search/validation.ts` verbatim.
 * Returns `null` when valid.
 */
export function validateSearchDraft(
  draft: SearchDraftQuery,
  nowMs: number = Date.now(),
): SearchValidationIssue | null {
  // 1. Primary text field (`scenarioName` OR `testCaseId`)
  let hasTextQuery = false;
  if (draft.text.length > MAX_TEXT_LEN) {
    return {
      code: 'text_too_long',
      field: draft.mode,
      messageKey: 'search.val.textTooLong',
      params: { max: MAX_TEXT_LEN },
    };
  }
  if (CONTROL_CHAR_RE.test(draft.text)) {
    return {
      code: 'invalid_control_character',
      field: draft.mode,
      messageKey: 'search.val.controlChar',
    };
  }

  if (draft.mode === 'scenarioName') {
    if (draft.text.length > 0) {
      const trimmed = draft.text.trim();
      const nonWsLen = trimmed.replace(/\s+/g, '').length;
      if (nonWsLen < 2) {
        return {
          code: 'scenario_name_too_short',
          field: 'scenarioName',
          messageKey: 'search.val.scenarioTooShort',
        };
      }
      hasTextQuery = true;
    }
  } else if (draft.text.length > 0) {
    if (draft.text.trim().length === 0 || draft.text !== draft.text.trim()) {
      return {
        code: 'invalid_test_case_id',
        field: 'testCaseId',
        messageKey: 'search.val.invalidTestCaseId',
      };
    }
    hasTextQuery = true;
  }

  // 2. Launch name
  let hasLaunchName = false;
  if (draft.launchName.length > MAX_TEXT_LEN) {
    return {
      code: 'text_too_long',
      field: 'launchName',
      messageKey: 'search.val.textTooLong',
      params: { max: MAX_TEXT_LEN },
    };
  }
  if (CONTROL_CHAR_RE.test(draft.launchName)) {
    return {
      code: 'invalid_control_character',
      field: 'launchName',
      messageKey: 'search.val.controlChar',
    };
  }
  if (draft.launchName.length > 0) {
    if (draft.launchName.trim().length === 0) {
      return {
        code: 'invalid_launch_name',
        field: 'launchName',
        messageKey: 'search.val.invalidLaunchName',
      };
    }
    hasLaunchName = true;
  }

  // 3. Time window
  let windowExplicit = false;
  if (draft.window === 'custom') {
    if (!draft.dateFrom.trim() || !draft.dateTo.trim()) {
      return {
        code: 'incomplete_time_range',
        field: 'window',
        messageKey: 'search.val.incompleteTimeRange',
      };
    }
    const bounds = parseCustomDateBounds(draft.dateFrom, draft.dateTo);
    if (!bounds) {
      return {
        code: 'invalid_time_range',
        field: 'window',
        messageKey: 'search.val.invalidTimeRange',
      };
    }
    if (bounds.fromMs < MIN_EPOCH_MS || bounds.fromMs > bounds.toMs || bounds.toMs > nowMs + MAX_FUTURE_SKEW_MS) {
      return {
        code: 'invalid_time_range',
        field: 'window',
        messageKey: 'search.val.invalidTimeRange',
      };
    }
    if (bounds.toMs - bounds.fromMs > MAX_WINDOW_MS) {
      return {
        code: 'window_exceeds_max',
        field: 'window',
        messageKey: 'search.val.windowExceedsMax',
        params: { maxDays: MAX_WINDOW_DAYS },
      };
    }
    windowExplicit = true;
  } else if (draft.window !== '14d_auto') {
    windowExplicit = true;
  }

  // 4. Launch attributes (`lattr`, max 8 raw, max 1 OR key)
  if (draft.lattr.length > MAX_LATTR) {
    return {
      code: 'too_many_launch_attributes',
      field: 'lattr',
      messageKey: 'search.val.tooManyLattr',
      params: { max: MAX_LATTR },
    };
  }
  const launchKeys = new Map<string, Set<string>>();
  for (const raw of draft.lattr) {
    const p = parseAttributeInput(raw, 'lattr');
    if (!p.ok) return p.issue;
    if (!p.isBare && p.token.key) {
      const vals = launchKeys.get(p.token.key) ?? new Set<string>();
      vals.add(p.token.value);
      launchKeys.set(p.token.key, vals);
    }
  }
  let multiLaunchKeys = 0;
  for (const vals of launchKeys.values()) {
    if (vals.size >= 2) multiLaunchKeys += 1;
  }
  if (multiLaunchKeys >= 2) {
    return {
      code: 'too_many_launch_or_keys',
      field: 'lattr',
      messageKey: 'search.val.tooManyLaunchOrKeys',
    };
  }

  // 5. Case attributes (`iattr`, max 5 raw, Decision 3a: NO repeated distinct same-key)
  if (draft.iattr.length > MAX_IATTR) {
    return {
      code: 'too_many_item_attributes',
      field: 'iattr',
      messageKey: 'search.val.tooManyIattr',
      params: { max: MAX_IATTR },
    };
  }
  const caseKeyVal = new Map<string, string>();
  for (const raw of draft.iattr) {
    const p = parseAttributeInput(raw, 'iattr');
    if (!p.ok) return p.issue;
    if (!p.isBare && p.token.key) {
      const prev = caseKeyVal.get(p.token.key);
      if (prev !== undefined && prev !== p.token.value) {
        return {
          code: 'item_same_key_unsupported',
          field: 'iattr',
          messageKey: 'search.val.itemSameKeyUnsupported',
          params: { key: p.token.key },
        };
      }
      caseKeyVal.set(p.token.key, p.token.value);
    }
  }

  // 6. Statuses
  const distinctStatuses = new Set<SearchableItemStatus>();
  for (const st of draft.statuses) {
    if (!VALID_STATUS_SET.has(st)) {
      return { code: 'invalid_status', field: 'status', messageKey: 'search.val.invalidStatus' };
    }
    distinctStatuses.add(st);
  }

  // 7. Defect issueTypes
  if (draft.issueTypes.length > MAX_ISSUE_TYPES) {
    return {
      code: 'invalid_issue_type',
      field: 'issueType',
      messageKey: 'search.val.invalidIssueType',
    };
  }
  for (const loc of draft.issueTypes) {
    if (!ISSUE_TYPE_RE.test(loc)) {
      return {
        code: 'invalid_issue_type',
        field: 'issueType',
        messageKey: 'search.val.invalidIssueType',
      };
    }
  }

  // 8. Mandatory empty-text narrowing rule (rejects 14d_auto alone, includeInterrupted alone, all-4-statuses alone)
  if (!hasTextQuery) {
    const statusNarrows =
      distinctStatuses.size >= 1 && distinctStatuses.size < ALL_SEARCHABLE_STATUSES.length;
    const hasNarrowing =
      windowExplicit ||
      hasLaunchName ||
      draft.lattr.length > 0 ||
      draft.iattr.length > 0 ||
      statusNarrows ||
      draft.issueTypes.length > 0 ||
      draft.hasRetries;
    if (!hasNarrowing) {
      return {
        code: 'narrowing_required',
        field: 'scenarioName',
        messageKey: 'search.val.narrowingRequired',
      };
    }
  }

  return null;
}

/**
 * Serializes a validated Page 1 draft query to exact `URLSearchParams` matching
 * `bff/src/search/validation.ts` (`ALLOWED_SEARCH_PARAMS`).
 * Never includes client launch ID lists or saved-filter IDs.
 */
export function buildSearchQueryParams(
  draft: SearchDraftQuery,
  opts?: {
    pageSize?: SearchPageSize;
    fallbackMode?: 'auto' | 'bounded_path_d';
    customBounds?: { fromMs: number; toMs: number };
  },
): URLSearchParams {
  const params = new URLSearchParams();

  if (draft.mode === 'scenarioName') {
    const trimmed = draft.text.trim();
    if (trimmed.length > 0) params.set('scenarioName', trimmed);
  } else if (draft.text.length > 0) {
    // Exact case-sensitive testCaseId — never alter casing or silently trim
    params.set('testCaseId', draft.text);
  }

  const trimmedLaunch = draft.launchName.trim();
  if (trimmedLaunch.length > 0) {
    params.set('launchName', trimmedLaunch);
  }

  if (draft.window === 'custom') {
    const bounds = opts?.customBounds ?? parseCustomDateBounds(draft.dateFrom, draft.dateTo);
    if (bounds) {
      params.set('fromMs', String(Math.trunc(bounds.fromMs)));
      params.set('toMs', String(Math.trunc(bounds.toMs)));
      params.set('windowExplicit', 'true');
    }
  } else if (draft.window !== '14d_auto') {
    params.set('window', draft.window);
    // Critical BFF contract (`validation.ts:472`): `window=14d` requires `windowExplicit=true`!
    params.set('windowExplicit', 'true');
  }

  if (draft.includeInterrupted) {
    params.set('includeInterrupted', 'true');
  }

  const seenLattr = new Set<string>();
  for (const tok of draft.lattr) {
    if (!seenLattr.has(tok)) {
      seenLattr.add(tok);
      params.append('lattr', tok);
    }
  }

  const seenIattr = new Set<string>();
  for (const tok of draft.iattr) {
    if (!seenIattr.has(tok)) {
      seenIattr.add(tok);
      params.append('iattr', tok);
    }
  }

  const seenStatus = new Set<SearchableItemStatus>();
  for (const st of ALL_SEARCHABLE_STATUSES) {
    if (draft.statuses.includes(st) && !seenStatus.has(st)) {
      seenStatus.add(st);
      params.append('status', st);
    }
  }

  const seenIssue = new Set<string>();
  for (const loc of draft.issueTypes) {
    if (!seenIssue.has(loc)) {
      seenIssue.add(loc);
      params.append('issueType', loc);
    }
  }

  if (draft.hasRetries) {
    params.set('hasRetries', 'true');
  }

  params.set('sort', 'startTime_desc');
  const pageSize = opts?.pageSize ?? 50;
  params.set('pageSize', String(pageSize));
  params.set('page', '1');

  if (opts?.fallbackMode === 'bounded_path_d') {
    params.set('fallbackMode', 'bounded_path_d');
  }

  return params;
}

/** Serializes an opaque server-cursor continuation request (Page > 1). Zero client launch IDs. */
export function buildContinuationQueryParams(cursor: string, page: number): URLSearchParams {
  const params = new URLSearchParams();
  params.set('cursor', cursor);
  params.set('page', String(page));
  return params;
}

/** Flattens launch `attributes[]` + bare `tags[]` into unique canonical tag strings. */
export function flattenLaunchTags(launch: {
  attributes?: ReadonlyArray<{ key: string; value: string }>;
  tags?: readonly string[];
}): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const a of launch.attributes ?? []) {
    if (!a || !a.value) continue;
    const tok = a.key ? `${a.key}:${a.value}` : a.value;
    if (!seen.has(tok)) {
      seen.add(tok);
      out.push(tok);
    }
  }
  for (const tag of launch.tags ?? []) {
    if (tag && !seen.has(tag)) {
      seen.add(tag);
      out.push(tag);
    }
  }
  return out;
}

/** Flattens item-own `attributes` record + bare `tags[]` into unique canonical tag strings (safe own-properties only). */
export function flattenItemTags(item: {
  attributes?: Record<string, string[]>;
  tags?: readonly string[];
}): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  if (item.attributes) {
    for (const key of Object.keys(item.attributes)) {
      const vals = item.attributes[key];
      if (!Array.isArray(vals)) continue;
      for (const val of vals) {
        if (typeof val !== 'string' || val.length === 0) continue;
        const tok = key ? `${key}:${val}` : val;
        if (!seen.has(tok)) {
          seen.add(tok);
          out.push(tok);
        }
      }
    }
  }
  for (const tag of item.tags ?? []) {
    if (tag && !seen.has(tag)) {
      seen.add(tag);
      out.push(tag);
    }
  }
  return out;
}

export function truncateTooltip(text: string, maxLen: number = DEFAULT_TOOLTIP_MAX_LEN): string {
  if (text.length <= maxLen) return text;
  if (maxLen <= 1) return text.slice(0, maxLen);
  return `${text.slice(0, maxLen - 1)}…`;
}

// ── FINAL-05: Domain-Neutral Semantic-Discriminability Tag Scorer ────────────

interface TagStructureInfo {
  isBare: boolean;
  isOpaque: boolean;
  key: string | null;
  val: string;
  valLen: number;
}

function classifyTagStructure(rawTag: string): TagStructureInfo {
  const p = formatTagParts(rawTag);
  if (p.isBare || !p.key) {
    return { isBare: true, isOpaque: false, key: null, val: rawTag, valLen: rawTag.length };
  }
  const v = p.value;
  const hasExtraColon = v.includes(':');
  const hasMultiDotVersion = /\d+\.\d+\.\d+/.test(v);
  const hasLongDate = /(?:^|[^0-9])(19|20)\d{6}(?:[^0-9]|$)/.test(v);
  const hasHexHash = /(?:^|[:/_\-.])[0-9a-f]{6,}$/i.test(v) && /\d/.test(v);
  const isVeryLong = v.length > 20;
  const isOpaque = hasExtraColon || hasMultiDotVersion || hasLongDate || hasHexHash || isVeryLong;
  return { isBare: false, isOpaque, key: p.key, val: v, valLen: v.length };
}

export interface SemanticTagEntry {
  tag: string;
  tier: 0 | 1 | 2 | 3;
  score: number;
  freq: number;
  isOrMatch: boolean;
  isSiblingDiff: boolean;
  origIdx: number;
}

export interface ScopeTagRanking {
  ranked: SemanticTagEntry[];
  rankedTags: string[];
  folded: string[];
  all: string[];
}

export interface RowTagRanking {
  launch: ScopeTagRanking;
  case: ScopeTagRanking;
  siblingCount: number;
}

export type TagRankableRow = Pick<
  ExecutionSearchItemDto,
  'launchId' | 'itemId' | 'name' | 'testCaseId' | 'attributes' | 'tags'
> & {
  launch: Pick<ExecutionSearchItemDto['launch'], 'attributes' | 'tags'>;
};

/**
 * Domain-neutral 5-factor / 4-tier semantic tag scorer (`FINAL-05`).
 * Uses `Map` and `Set` exclusively so keys like `__proto__`, `constructor`, or `toString`
 * are handled safely without prototype pollution (`DEV-V32-07`).
 */
export function rankSemanticTags(
  rows: readonly TagRankableRow[],
  appliedQuery: Pick<SearchDraftQuery, 'lattr' | 'iattr'> | null,
): Map<string, RowTagRanking> {
  const result = new Map<string, RowTagRanking>();
  if (rows.length === 0) return result;

  const n = rows.length;
  const appliedLattr = appliedQuery?.lattr ?? [];
  const appliedIattr = appliedQuery?.iattr ?? [];

  const lattrKeyCounts = new Map<string, number>();
  const appliedLattrSet = new Set<string>();
  for (const tok of appliedLattr) {
    appliedLattrSet.add(tok);
    const p = formatTagParts(tok);
    if (!p.isBare && p.key) {
      lattrKeyCounts.set(p.key, (lattrKeyCounts.get(p.key) ?? 0) + 1);
    }
  }

  const singleLaunchSet = new Set<string>();
  const multiLaunchKeySet = new Set<string>();
  for (const tok of appliedLattr) {
    const p = formatTagParts(tok);
    if (!p.isBare && p.key && (lattrKeyCounts.get(p.key) ?? 0) > 1) {
      multiLaunchKeySet.add(p.key);
    } else {
      singleLaunchSet.add(tok);
    }
  }
  const singleCaseSet = new Set<string>(appliedIattr);

  const rowLaunchTags = rows.map((r) => flattenLaunchTags(r.launch));
  const rowCaseTags = rows.map((r) => flattenItemTags(r));

  const launchFreq = new Map<string, number>();
  const caseFreq = new Map<string, number>();
  const launchKeyVals = new Map<string, Set<string>>();
  const caseKeyVals = new Map<string, Set<string>>();
  const byName = new Map<string, number[]>();
  const byTcid = new Map<string, number[]>();

  const recordScope = (
    list: readonly string[],
    freqMap: Map<string, number>,
    kvMap: Map<string, Set<string>>,
  ) => {
    const seen = new Set<string>();
    for (const tag of list) {
      if (seen.has(tag)) continue;
      seen.add(tag);
      freqMap.set(tag, (freqMap.get(tag) ?? 0) + 1);
      const st = classifyTagStructure(tag);
      if (!st.isBare && st.key) {
        const vals = kvMap.get(st.key) ?? new Set<string>();
        vals.add(st.val);
        kvMap.set(st.key, vals);
      }
    }
  };

  for (let i = 0; i < n; i += 1) {
    recordScope(rowLaunchTags[i], launchFreq, launchKeyVals);
    recordScope(rowCaseTags[i], caseFreq, caseKeyVals);
    const r = rows[i];
    if (r.name) {
      const arr = byName.get(r.name) ?? [];
      arr.push(i);
      byName.set(r.name, arr);
    }
    if (r.testCaseId) {
      const arr = byTcid.get(r.testCaseId) ?? [];
      arr.push(i);
      byTcid.set(r.testCaseId, arr);
    }
  }

  const semanticScore = (tag: string, scope: 'launch' | 'case'): number => {
    const st = classifyTagStructure(tag);
    const freqMap = scope === 'launch' ? launchFreq : caseFreq;
    const kvMap = scope === 'launch' ? launchKeyVals : caseKeyVals;
    const f = freqMap.get(tag) ?? 1;
    let score = 0;

    if (st.isBare) {
      score -= 30;
    } else {
      const distinct = st.key ? (kvMap.get(st.key)?.size ?? 1) : 1;
      if (st.isOpaque) {
        score -= 28;
      } else if (st.valLen <= 16) {
        score += 24;
        if (distinct >= 2 && distinct <= 12) {
          score += 26;
          if (distinct >= 3 && distinct <= 8) score += Math.min(18, distinct * 3.5);
          else if (distinct === 2) score += 7;
          else score += 9;
        } else if (distinct > 12) {
          score -= 10;
        }
        if (st.valLen <= 10) score += 4;
      } else {
        score += 4;
      }
    }

    if (n > 1 && f < n) {
      const ratio = f / n;
      const balance = Math.max(0, 1 - Math.abs(ratio - 0.32) / 0.68);
      score += balance * 10;
    }
    return score;
  };

  const scoreScope = (
    rowIdx: number,
    scope: 'launch' | 'case',
    sibIndices: readonly number[],
  ): ScopeTagRanking => {
    const allLists = scope === 'launch' ? rowLaunchTags : rowCaseTags;
    const rawList = allLists[rowIdx];
    const freqMap = scope === 'launch' ? launchFreq : caseFreq;
    const singleSet = scope === 'launch' ? singleLaunchSet : singleCaseSet;
    const hasSibs = sibIndices.length > 1;
    let sibCounts: Map<string, number> | null = null;

    if (hasSibs) {
      sibCounts = new Map<string, number>();
      for (const si of sibIndices) {
        const seenS = new Set<string>();
        for (const tag of allLists[si]) {
          if (!seenS.has(tag)) {
            seenS.add(tag);
            sibCounts.set(tag, (sibCounts.get(tag) ?? 0) + 1);
          }
        }
      }
    }

    const ranked: SemanticTagEntry[] = [];
    const folded: string[] = [];

    for (let origIdx = 0; origIdx < rawList.length; origIdx += 1) {
      const tag = rawList[origIdx];
      if (singleSet.has(tag)) {
        folded.push(tag);
        continue;
      }
      const p = formatTagParts(tag);
      const f = freqMap.get(tag) ?? 1;
      const isOrMatch = Boolean(
        scope === 'launch' &&
          !p.isBare &&
          p.key &&
          multiLaunchKeySet.has(p.key) &&
          appliedLattrSet.has(tag),
      );
      const isSiblingDiff = Boolean(hasSibs && sibCounts && (sibCounts.get(tag) ?? 0) < sibIndices.length);
      let tier: 0 | 1 | 2 | 3;
      if (isSiblingDiff) tier = 0;
      else if (isOrMatch) tier = 1;
      else if (n > 1 && f < n) tier = 2;
      else tier = 3;

      ranked.push({
        tag,
        tier,
        score: semanticScore(tag, scope),
        freq: f,
        isOrMatch,
        isSiblingDiff,
        origIdx,
      });
    }

    ranked.sort((a, b) => {
      if (a.tier !== b.tier) return a.tier - b.tier;
      if (a.isOrMatch !== b.isOrMatch) return a.isOrMatch ? -1 : 1;
      if (Math.abs(b.score - a.score) > 0.01) return b.score - a.score;
      if (a.freq !== b.freq) return a.freq - b.freq;
      return a.origIdx - b.origIdx;
    });

    return {
      ranked,
      rankedTags: ranked.map((x) => x.tag),
      folded,
      all: [...rawList],
    };
  };

  for (let i = 0; i < n; i += 1) {
    const r = rows[i];
    const sibSet = new Set<number>([i]);
    if (r.name) {
      const sameName = byName.get(r.name);
      if (sameName && sameName.length > 1) {
        for (const si of sameName) sibSet.add(si);
      }
    }
    if (r.testCaseId) {
      const sameId = byTcid.get(r.testCaseId);
      if (sameId && sameId.length > 1) {
        for (const si of sameId) sibSet.add(si);
      }
    }
    const sibIndices = [...sibSet];
    result.set(`${r.launchId}:${r.itemId}`, {
      launch: scoreScope(i, 'launch', sibIndices),
      case: scoreScope(i, 'case', sibIndices),
      siblingCount: sibIndices.length,
    });
  }

  return result;
}

// ── FINAL-06: Diff Chips & Compound Same-Key Launch OR Grouping ──────────────

export type DiffChipKind = 'neutral' | 'launch' | 'case';
export type DiffChipState = 'applied' | 'add' | 'remove';
export type DiffChipType =
  | 'status'
  | 'window'
  | 'launchName'
  | 'includeInterrupted'
  | 'lattr'
  | 'issueType'
  | 'iattr'
  | 'hasRetries';

export interface DiffChipItem {
  id: string;
  kind: DiffChipKind;
  state: DiffChipState;
  type: DiffChipType;
  val: string;
  label: string;
  rawTag?: string;
}

export type OrGroupType = 'lattr' | 'status' | 'issueType';

export type GroupedChipToken =
  | {
      isOrGroup: true;
      id: string;
      kind: DiffChipKind;
      groupType: OrGroupType;
      key: string;
      /** Optional localized display prefix (e.g. `Status`, `Defect`); defaults to `key`. */
      groupLabel?: string;
      members: Array<{ chip: DiffChipItem; value: string }>;
      hasPending: boolean;
      state: 'applied' | 'add';
    }
  | {
      isOrGroup: false;
      id: string;
      kind: DiffChipKind;
      chip: DiffChipItem;
      state: DiffChipState;
    };

export interface GroupDiffChipOptions {
  statusLabel?: string;
  issueTypeLabel?: string;
}

export interface DiffChipLabels {
  statusLabel: (s: SearchableItemStatus) => string;
  windowLabel: (w: SearchDraftWindow, dateFrom: string, dateTo: string) => string;
  launchNameLabel: (name: string) => string;
  includeInterruptedLabel: string;
  issueTypeLabel: (locator: string) => string;
  hasRetriesLabel: string;
}

export function buildDiffChips(
  draft: SearchDraftQuery,
  applied: SearchDraftQuery | null,
  labels: DiffChipLabels,
): DiffChipItem[] {
  const chips: DiffChipItem[] = [];
  const hasApp = applied !== null;

  // Statuses
  const appStatuses = new Set(applied?.statuses ?? []);
  const draftStatuses = new Set(draft.statuses);
  for (const st of ALL_SEARCHABLE_STATUSES) {
    if (draftStatuses.has(st)) {
      chips.push({
        id: `status:${st}`,
        kind: 'neutral',
        state: hasApp && appStatuses.has(st) ? 'applied' : 'add',
        type: 'status',
        val: st,
        label: labels.statusLabel(st),
      });
    } else if (hasApp && appStatuses.has(st)) {
      chips.push({
        id: `status:${st}:rm`,
        kind: 'neutral',
        state: 'remove',
        type: 'status',
        val: st,
        label: labels.statusLabel(st),
      });
    }
  }

  // Explicit window
  const draftWinKey =
    draft.window === 'custom' ? `custom:${draft.dateFrom}:${draft.dateTo}` : draft.window;
  const appWinKey = applied
    ? applied.window === 'custom'
      ? `custom:${applied.dateFrom}:${applied.dateTo}`
      : applied.window
    : '14d_auto';
  if (draft.window !== '14d_auto') {
    chips.push({
      id: `window:${draftWinKey}`,
      kind: 'neutral',
      state: hasApp && draftWinKey === appWinKey ? 'applied' : 'add',
      type: 'window',
      val: draft.window,
      label: labels.windowLabel(draft.window, draft.dateFrom, draft.dateTo),
    });
  } else if (hasApp && applied.window !== '14d_auto') {
    chips.push({
      id: `window:${appWinKey}:rm`,
      kind: 'neutral',
      state: 'remove',
      type: 'window',
      val: applied.window,
      label: labels.windowLabel(applied.window, applied.dateFrom, applied.dateTo),
    });
  }

  // Launch name
  const dLn = draft.launchName.trim();
  const aLn = applied?.launchName.trim() ?? '';
  if (dLn) {
    chips.push({
      id: `launchName:${dLn}`,
      kind: 'launch',
      state: hasApp && dLn === aLn ? 'applied' : 'add',
      type: 'launchName',
      val: dLn,
      label: labels.launchNameLabel(dLn),
    });
  } else if (hasApp && aLn) {
    chips.push({
      id: `launchName:${aLn}:rm`,
      kind: 'launch',
      state: 'remove',
      type: 'launchName',
      val: aLn,
      label: labels.launchNameLabel(aLn),
    });
  }

  // Include interrupted launches
  if (draft.includeInterrupted) {
    chips.push({
      id: 'includeInterrupted',
      kind: 'launch',
      state: hasApp && applied.includeInterrupted ? 'applied' : 'add',
      type: 'includeInterrupted',
      val: 'true',
      label: labels.includeInterruptedLabel,
    });
  } else if (hasApp && applied.includeInterrupted) {
    chips.push({
      id: 'includeInterrupted:rm',
      kind: 'launch',
      state: 'remove',
      type: 'includeInterrupted',
      val: 'true',
      label: labels.includeInterruptedLabel,
    });
  }

  // Launch tags (`lattr`)
  const appLattr = new Set(applied?.lattr ?? []);
  const draftLattr = new Set(draft.lattr);
  for (const tok of draft.lattr) {
    chips.push({
      id: `lattr:${tok}`,
      kind: 'launch',
      state: hasApp && appLattr.has(tok) ? 'applied' : 'add',
      type: 'lattr',
      val: tok,
      label: tok,
      rawTag: tok,
    });
  }
  if (hasApp) {
    for (const tok of applied.lattr) {
      if (!draftLattr.has(tok)) {
        chips.push({
          id: `lattr:${tok}:rm`,
          kind: 'launch',
          state: 'remove',
          type: 'lattr',
          val: tok,
          label: tok,
          rawTag: tok,
        });
      }
    }
  }

  // Case defect issueTypes
  const appIssues = new Set(applied?.issueTypes ?? []);
  const draftIssues = new Set(draft.issueTypes);
  for (const loc of draft.issueTypes) {
    chips.push({
      id: `issueType:${loc}`,
      kind: 'case',
      state: hasApp && appIssues.has(loc) ? 'applied' : 'add',
      type: 'issueType',
      val: loc,
      label: labels.issueTypeLabel(loc),
    });
  }
  if (hasApp) {
    for (const loc of applied.issueTypes) {
      if (!draftIssues.has(loc)) {
        chips.push({
          id: `issueType:${loc}:rm`,
          kind: 'case',
          state: 'remove',
          type: 'issueType',
          val: loc,
          label: labels.issueTypeLabel(loc),
        });
      }
    }
  }

  // Case tags (`iattr`)
  const appIattr = new Set(applied?.iattr ?? []);
  const draftIattr = new Set(draft.iattr);
  for (const tok of draft.iattr) {
    chips.push({
      id: `iattr:${tok}`,
      kind: 'case',
      state: hasApp && appIattr.has(tok) ? 'applied' : 'add',
      type: 'iattr',
      val: tok,
      label: tok,
      rawTag: tok,
    });
  }
  if (hasApp) {
    for (const tok of applied.iattr) {
      if (!draftIattr.has(tok)) {
        chips.push({
          id: `iattr:${tok}:rm`,
          kind: 'case',
          state: 'remove',
          type: 'iattr',
          val: tok,
          label: tok,
          rawTag: tok,
        });
      }
    }
  }

  // Case hasRetries
  if (draft.hasRetries) {
    chips.push({
      id: 'hasRetries',
      kind: 'case',
      state: hasApp && applied.hasRetries ? 'applied' : 'add',
      type: 'hasRetries',
      val: 'true',
      label: labels.hasRetriesLabel,
    });
  } else if (hasApp && applied.hasRetries) {
    chips.push({
      id: 'hasRetries:rm',
      kind: 'case',
      state: 'remove',
      type: 'hasRetries',
      val: 'true',
      label: labels.hasRetriesLabel,
    });
  }

  return chips;
}

/**
 * Merges `>= 2` same-dimension OR filter values into a unified compound `OR` chip while keeping
 * cross-dimension filters and Case tags `AND`-separated (`FINAL-06`, `DEF-S2-004`):
 * - `>= 2` selected `status` values → `Status: Passed OR Failed` (`kind: 'neutral'`)
 * - `>= 2` selected `issueType` defect values → `Defect: TI OR PB` (`kind: 'case'`)
 * - `>= 2` same-key Launch `lattr` tags → `env: sit OR uat` (`kind: 'launch'`)
 * Strictly `Map`/`Set`-based (prototype-pollution safe `DEV-V32-07`).
 */
export function groupDiffChips(
  chips: readonly DiffChipItem[],
  options?: GroupDiffChipOptions,
): GroupedChipToken[] {
  const lattrByKey = new Map<string, Array<{ chip: DiffChipItem; value: string }>>();
  const statusMembers: Array<{ chip: DiffChipItem; value: string }> = [];
  const issueTypeMembers: Array<{ chip: DiffChipItem; value: string }> = [];

  for (const c of chips) {
    if (c.type === 'status') {
      statusMembers.push({ chip: c, value: c.label });
    } else if (c.type === 'issueType') {
      issueTypeMembers.push({ chip: c, value: c.label });
    } else if (c.type === 'lattr' && c.rawTag) {
      const p = formatTagParts(c.rawTag);
      if (!p.isBare && p.key) {
        const list = lattrByKey.get(p.key) ?? [];
        list.push({ chip: c, value: p.value });
        lattrByKey.set(p.key, list);
      }
    }
  }

  const emittedGroups = new Set<string>();
  const grouped: GroupedChipToken[] = [];

  for (const c of chips) {
    if (c.type === 'status' && statusMembers.length >= 2) {
      if (!emittedGroups.has('dim:status')) {
        emittedGroups.add('dim:status');
        const hasPending = statusMembers.some((m) => m.chip.state !== 'applied');
        grouped.push({
          isOrGroup: true,
          id: 'or:status',
          kind: 'neutral',
          groupType: 'status',
          key: 'status',
          groupLabel: options?.statusLabel ?? 'Status',
          members: statusMembers,
          hasPending,
          state: hasPending ? 'add' : 'applied',
        });
      }
      continue;
    }

    if (c.type === 'issueType' && issueTypeMembers.length >= 2) {
      if (!emittedGroups.has('dim:issueType')) {
        emittedGroups.add('dim:issueType');
        const hasPending = issueTypeMembers.some((m) => m.chip.state !== 'applied');
        grouped.push({
          isOrGroup: true,
          id: 'or:issueType',
          kind: 'case',
          groupType: 'issueType',
          key: 'issueType',
          groupLabel: options?.issueTypeLabel ?? 'Defect',
          members: issueTypeMembers,
          hasPending,
          state: hasPending ? 'add' : 'applied',
        });
      }
      continue;
    }

    if (c.type === 'lattr' && c.rawTag) {
      const p = formatTagParts(c.rawTag);
      const members = !p.isBare && p.key ? lattrByKey.get(p.key) : undefined;
      if (p.key && members && members.length >= 2) {
        const emitKey = `lattr:${p.key}`;
        if (!emittedGroups.has(emitKey)) {
          emittedGroups.add(emitKey);
          const hasPending = members.some((m) => m.chip.state !== 'applied');
          grouped.push({
            isOrGroup: true,
            id: `or:lattr:${p.key}`,
            kind: 'launch',
            groupType: 'lattr',
            key: p.key,
            members,
            hasPending,
            state: hasPending ? 'add' : 'applied',
          });
        }
        continue;
      }
    }

    grouped.push({
      isOrGroup: false,
      id: c.id,
      kind: c.kind,
      chip: c,
      state: c.state,
    });
  }

  return grouped;
}

// ── Decision 2: Adaptive Split Threshold with 40 px Hysteresis ───────────────

/**
 * Computes the next adaptive detail container mode (`'split' | 'overlay'`) from the
 * measured `.fte-canvas` width (`STAGE2_DESIGN_GUIDANCE.md §1`).
 * - Initial (`currentMode === null`): `>= 1120 -> 'split'`, else `'overlay'`.
 * - Hysteresis (`40 px` band): enter `'split'` at `>= 1140`; drop to `'overlay'` at `< 1100`.
 */
export function computeNextLayoutMode(
  currentMode: AdaptiveSplitMode | null,
  canvasWidth: number,
): AdaptiveSplitMode {
  if (!Number.isFinite(canvasWidth) || canvasWidth <= 0) {
    return currentMode ?? 'overlay';
  }
  if (currentMode === null) {
    return canvasWidth >= SPLIT_INITIAL_WIDTH ? 'split' : 'overlay';
  }
  if (currentMode === 'overlay') {
    return canvasWidth >= SPLIT_ENTER_WIDTH ? 'split' : 'overlay';
  }
  return canvasWidth < SPLIT_EXIT_WIDTH ? 'overlay' : 'split';
}

// ── UX-POLISH-01: Evidence Density Classifier ────────────────────────────────

/**
 * Classifies rendered search-preview evidence density for smooth inner measure calibration
 * without shifting the outer Split divider (`STAGE2_DESIGN_GUIDANCE.md §2`).
 * - `expand` when user is in Expand deep-read mode.
 * - `compact` when `!item.hasRetries`, `logsStatus !== 'unavailable'`, `!logsTruncated`,
 *   `0–4` log entries, all single-line `<= 110` chars, and no stack-trace markers.
 * - `rich` otherwise.
 */
export function classifyEvidenceDensity(
  evidence: Pick<SearchPreviewEvidenceResponseDto, 'logs' | 'logsStatus' | 'logsTruncated'> & {
    item: Pick<SearchPreviewEvidenceResponseDto['item'], 'hasRetries'>;
  },
  isExpanded: boolean,
): EvidenceDensity {
  if (isExpanded) return 'expand';
  if (evidence.item.hasRetries) return 'rich';
  if (evidence.logsStatus === 'unavailable') return 'rich';
  if (evidence.logsTruncated) return 'rich';

  const logs = evidence.logs ?? [];
  if (logs.length > 4) return 'rich';

  for (const entry of logs) {
    const msg = entry.message ?? '';
    if (entry.truncated) return 'rich';
    if (msg.includes('\n') || msg.includes('\r')) return 'rich';
    if (msg.length > 110) return 'rich';
    if (STACK_TRACE_MARKER_RE.test(msg)) return 'rich';
  }

  return 'compact';
}

// ── DIV-09 / Decision 3g: Page-Local Physical Siblings ───────────────────────

/**
 * Returns physical rows on the *currently loaded page* that share the exact same
 * `(launchId, testCaseId)` tuple. Full-launch sibling scanning is intentionally omitted
 * in `mode=search_preview` (Decision 3g).
 */
export function findPageLocalSiblings<
  T extends Pick<ExecutionSearchItemDto, 'launchId' | 'itemId' | 'testCaseId'>,
>(rows: readonly T[], target: { launchId: number; testCaseId: string | null }): T[] {
  if (!target.testCaseId) return [];
  return rows.filter(
    (r) => r.launchId === target.launchId && r.testCaseId === target.testCaseId,
  );
}

// ── Error Classification Helpers ─────────────────────────────────────────────

export function isItemLevelUnavailableError(code: string | undefined): boolean {
  return Boolean(code && ITEM_UNAVAILABLE_ERROR_CODES.has(code as SearchErrorCode));
}

export function isFatalProjectAuthError(httpStatus: number, code: string | undefined): boolean {
  if (httpStatus === 401 || code === 'unauthorized') return true;
  if (httpStatus === 403) {
    // Critical: `403 item_forbidden` is item-level and MUST NOT wipe search results!
    if (code === 'item_forbidden') return false;
    return true;
  }
  return false;
}

// ── Coverage & Log Timestamp Helpers (`DEF-S2-003`, `DEF-S2-005`) ────────────

export type CoverageCapInput = Pick<
  ExecutionSearchCoverageDto,
  'coveredLaunchCount' | 'candidateLaunchCount' | 'truncationReasons'
>;

/**
 * Returns `true` when the executed search snapshot was trimmed by the cumulative
 * estimated execution-volume safety guard (`SEARCH_MAX_ESTIMATED_ITEMS`).
 */
export function isItemBudgetTruncated(
  coverage: Pick<ExecutionSearchCoverageDto, 'truncationReasons'>,
): boolean {
  return coverage.truncationReasons.includes('estimated_item_budget_exceeded');
}

/**
 * Returns `true` when the executed search snapshot did not cover every candidate launch
 * (session launch cap, estimated item-volume budget, upstream URL budget, anchor horizon limit,
 * or `covered < candidates`).
 */
export function isSearchCoverageCapped(coverage: CoverageCapInput): boolean {
  return (
    coverage.truncationReasons.includes('launch_cap_exceeded') ||
    coverage.truncationReasons.includes('estimated_item_budget_exceeded') ||
    coverage.truncationReasons.includes('upstream_url_budget_exceeded') ||
    coverage.truncationReasons.includes('anchor_horizon_exceeded') ||
    coverage.coveredLaunchCount < coverage.candidateLaunchCount
  );
}

export interface ZeroMatchCoverageState {
  isCapped: boolean;
  isBounded: boolean;
  badgeKind: 'none' | 'bounded' | 'partial_cap';
  coveredLaunchCount: number;
  candidateLaunchCount: number;
}

/**
 * Classifies the honest coverage indicator for a `0`-match search response (`DEF-S2-003`).
 * Whenever `coveredLaunchCount < candidateLaunchCount` (or a truncation reason is reported),
 * surfaces an explicit partial-cap / bounded badge so older unscanned launches are never hidden.
 */
export function classifyZeroMatchCoverage(
  executionMode: ExecutionSearchMode,
  coverage: CoverageCapInput,
): ZeroMatchCoverageState {
  const isBounded = executionMode === 'path_d_bounded';
  const isCapped = isSearchCoverageCapped(coverage);
  return {
    isCapped,
    isBounded,
    badgeKind: !isCapped ? 'none' : isBounded ? 'bounded' : 'partial_cap',
    coveredLaunchCount: coverage.coveredLaunchCount,
    candidateLaunchCount: coverage.candidateLaunchCount,
  };
}

export interface FormattedLogTimestamp {
  display: string;
  title: string | undefined;
}

export interface FormatLogTimestampOptions {
  /** Optional reference ISO timestamp (e.g. item start time). When the log entry falls on a different local calendar day, the short local date is prepended automatically. */
  referenceTime?: string | null;
  /** Always include the short local calendar date alongside `HH:mm:ss`. */
  includeDate?: boolean;
}

function localCalendarDateKey(date: Date, timeZone?: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      ...(timeZone ? { timeZone } : {}),
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

/**
 * Formats an execution log timestamp in the viewer's local timezone (`HH:mm:ss`, 24-hour,
 * matching `fmtShortDateTime` in `Executed` headers) and exposes the full canonical ISO-8601
 * UTC timestamp in `title` (`DEF-S2-005`). Handles cross-timezone date rollovers cleanly
 * via `Intl.DateTimeFormat` (never hardcoding an offset) and falls back gracefully when
 * timestamps are missing or unparseable.
 */
export function formatLogTimestamp(
  rawTime: string | null | undefined,
  localeFormat?: string,
  timeZone?: string,
  options?: FormatLogTimestampOptions,
): FormattedLogTimestamp {
  if (!rawTime) return { display: '', title: undefined };
  const trimmed = rawTime.trim();
  if (!trimmed) return { display: '', title: undefined };
  const parsedMs = Date.parse(trimmed);
  if (!Number.isFinite(parsedMs)) {
    return { display: trimmed, title: undefined };
  }
  try {
    const date = new Date(parsedMs);
    const loc = localeFormat || 'en-GB';
    const timeFmt = new Intl.DateTimeFormat(loc, {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
      ...(timeZone ? { timeZone } : {}),
    });
    const timePart = timeFmt.format(date).replace(/^24:/, '00:');

    let needsDate = Boolean(options?.includeDate);
    if (!needsDate && options?.referenceTime) {
      const refMs = Date.parse(options.referenceTime.trim());
      if (Number.isFinite(refMs)) {
        needsDate = localCalendarDateKey(date, timeZone) !== localCalendarDateKey(new Date(refMs), timeZone);
      }
    }

    let display = timePart;
    if (needsDate) {
      const dateFmt = new Intl.DateTimeFormat(loc, {
        day: 'numeric',
        month: 'short',
        ...(timeZone ? { timeZone } : {}),
      });
      display = `${dateFmt.format(date)} ${timePart}`;
    }

    const title = /[zZ]$/.test(trimmed) ? trimmed : date.toISOString();
    return { display, title };
  } catch {
    return { display: trimmed, title: undefined };
  }
}

/**
 * Formats execution log entries for clipboard copy using the exact same local timestamp
 * formatter as the rendered inspector lines (so displayed and copied times always match).
 */
export function formatEvidenceLogsText(
  logs: ReadonlyArray<{ level?: string | null; time?: string | null; message: string }>,
  localeFormat?: string,
  timeZone?: string,
  referenceTime?: string | null,
): string {
  return logs
    .map((l) => {
      const lvl = (l.level || 'INFO').toUpperCase();
      const ts = formatLogTimestamp(l.time, localeFormat, timeZone, { referenceTime }).display;
      return `[${lvl}] ${ts ? `${ts} ` : ''}${l.message}`;
    })
    .join('\n');
}

/**
 * Formats a concise human-readable timezone offset badge (e.g. `GMT+8`, `UTC`, `GMT-5`)
 * for explicit timezone provenance beside displayed timestamps (CQ-DI-03 / F3).
 */
export function formatViewerTimeZoneBadge(
  timeZone?: string,
  referenceIso?: string | null,
): string {
  const refMs = referenceIso ? Date.parse(referenceIso) : Date.now();
  const date = Number.isFinite(refMs) ? new Date(refMs) : new Date();
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      timeZoneName: 'shortOffset',
      ...(timeZone ? { timeZone } : {}),
    }).formatToParts(date);
    const tz = parts.find((p) => p.type === 'timeZoneName')?.value?.trim();
    if (tz) return tz === 'GMT' ? 'UTC' : tz;
  } catch {
    // Fall back below.
  }
  return timeZone || 'UTC';
}

export interface ParsedErrorSummary {
  /** Genuine error/exception type parsed from log prefix (null if not present — NEVER fabricated). */
  errorType: string | null;
  /** First core assertion/error line (or full single-line error message). */
  headline: string | null;
  /** Remaining stack/detail lines if multi-line. */
  stackDetail: string | null;
  /** True when the summary came from a real ERROR/FATAL log entry rather than defect comment fallback. */
  fromLog: boolean;
}

const ERROR_TYPE_PREFIX_RE = /^([A-Z][A-Za-z0-9_$.]*(?:Error|Exception|Failure|AssertionFailed))(?::\s*|\s+-\s+|\n)(.+)$/s;

/**
 * Extracts a factual error type + headline + stack detail strictly from real item logs (or defect comment).
 * Never fabricates an error class, assertion text, or line number when absent (CQ-T-018).
 */
export function parsePrimaryErrorSummary(
  logs: ReadonlyArray<{ level?: string | null; message: string }>,
  defectComment?: string | null,
): ParsedErrorSummary {
  const errLog = logs.find((l) => {
    const lv = (l.level || '').toUpperCase();
    return (lv === 'ERROR' || lv === 'FATAL') && l.message.trim().length > 0;
  });
  const raw = errLog?.message?.trim() || defectComment?.trim() || '';
  if (!raw) {
    return { errorType: null, headline: null, stackDetail: null, fromLog: false };
  }
  const lines = raw.split(/\r?\n/);
  const firstLine = (lines[0] ?? '').trim();
  const rest = lines.slice(1).join('\n').trim();
  const m = ERROR_TYPE_PREFIX_RE.exec(firstLine);
  if (m) {
    return {
      errorType: m[1].trim(),
      headline: m[2].trim() || firstLine,
      stackDetail: rest || null,
      fromLog: Boolean(errLog),
    };
  }
  return {
    errorType: null,
    headline: firstLine,
    stackDetail: rest || null,
    fromLog: Boolean(errLog),
  };
}

export interface SplitCodeRef {
  path: string;
  line: string | null;
}

/**
 * Splits a genuine trailing `:line` suffix from `codeRef` (e.g. `features/risk/var_engine.feature:90`)
 * for visual emphasis without inventing line numbers when absent.
 */
export function splitCodeRefLocation(codeRef: string | null | undefined): SplitCodeRef | null {
  if (!codeRef) return null;
  const trimmed = codeRef.trim();
  if (!trimmed) return null;
  const match = /^(.+):(\d+)$/.exec(trimmed);
  if (match) {
    return { path: match[1], line: match[2] };
  }
  return { path: trimmed, line: null };
}

/**
 * Optional decorative short numeric suffix extracted ONLY when a `testCaseId` ends in digits
 * (strictly visual aid; full `testCaseId` + `itemId` always remains the identity key).
 */
export function shortTrailingNumericHint(testCaseId: string | null | undefined): string | null {
  if (!testCaseId) return null;
  const m = /(?:^|[-_.:/#])(\d{1,4})$/.exec(testCaseId.trim());
  return m ? m[1] : null;
}
