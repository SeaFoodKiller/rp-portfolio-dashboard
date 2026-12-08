/**
 * Strict query whitelist validation & ABNF two-level tag parsing for V3 Cross-Launch Search.
 *
 * Enforces `BACKEND_CONTRACT_V3.md §3–§4`, `API_SCHEMA_V3.md §1`, and resolved Decision `3a`:
 * - Repeated same-key distinct `iattr` clauses rejected with `400 item_same_key_unsupported`.
 * - Launch `lattr` permits at most 1 key with same-key OR (`> 1` -> `400 too_many_launch_or_keys`).
 * - Commas (`,`) rejected anywhere in `lattr`/`iattr` with `400 comma_not_supported`.
 * - First-colon split preserves colons inside values (`a:b:c` -> key `a`, value `b:c`) and bare keyless tags.
 * - Client-submitted launch ID lists (`launchIds`, `launchSnapshotIds`, `filter.in.launchId`)
 *   rejected with `400 client_launch_ids_forbidden`.
 * - Zero raw user text reflected in error messages or logs.
 */
import { createHash } from 'node:crypto';
import type {
  EnabledSearchSort,
  ParsedAttributeToken,
  SearchableItemStatus,
  SearchWindowPreset,
} from '../../../prototype/src/domain/searchTypes';
import { INTERNAL_ATTR_PREFIXES } from '../project/leafSelector';
import { searchError } from './errors';

export const DAY_MS = 86_400_000;
export const DEFAULT_WINDOW_DAYS = 14;
export const MAX_WINDOW_DAYS = 90;
export const MAX_WINDOW_MS = MAX_WINDOW_DAYS * DAY_MS; // 7_776_000_000
export const MIN_EPOCH_MS = 946_684_800_000; // 2000-01-01T00:00:00.000Z
export const MAX_FUTURE_SKEW_MS = DAY_MS; // 24h client-timezone end-of-day tolerance
export const MAX_TEXT_LEN = 400;
export const MAX_LATTR = 8;
export const MAX_IATTR = 5;
export const MAX_ATTR_RAW_LEN = 256;
export const MAX_ATTR_PART_LEN = 128;
export const MAX_ISSUE_TYPES = 10;
export const MAX_PAGE = 200;

const CONTROL_CHAR_RE = /[\u0000-\u001F\u007F]/;
const SAFE_FIELD_NAME_RE = /^[a-zA-Z0-9_.-]{1,64}$/;
const CURSOR_TOKEN_RE = /^s1\.[A-Za-z0-9_-]{32,128}$/;
const ISSUE_TYPE_RE = /^[a-z]{2}[a-z0-9_]{1,40}$/;

const FORBIDDEN_LAUNCH_ID_PARAMS = new Set(['launchSnapshotIds', 'launchIds', 'filter.in.launchId']);
const FORBIDDEN_FILTER_ID_PARAMS = new Set(['savedFilterId', 'filterId']);

const ALLOWED_SEARCH_PARAMS = new Set([
  'scenarioName',
  'testCaseId',
  'window',
  'windowExplicit',
  'fromMs',
  'toMs',
  'launchName',
  'includeInterrupted',
  'lattr',
  'iattr',
  'status',
  'issueType',
  'hasRetries',
  'sort',
  'pageSize',
  'page',
  'cursor',
  'fallbackMode',
]);

const REPEATABLE_SEARCH_PARAMS = new Set(['lattr', 'iattr', 'status', 'issueType']);

const CRITERIA_PARAM_NAMES = new Set([
  'scenarioName',
  'testCaseId',
  'window',
  'windowExplicit',
  'fromMs',
  'toMs',
  'launchName',
  'includeInterrupted',
  'lattr',
  'iattr',
  'status',
  'issueType',
  'hasRetries',
  'sort',
  'pageSize',
  'fallbackMode',
]);

const WINDOW_PRESET_MS: Record<Exclude<SearchWindowPreset, 'custom'>, number> = {
  '24h': DAY_MS,
  '7d': 7 * DAY_MS,
  '14d': 14 * DAY_MS,
  '30d': 30 * DAY_MS,
  '90d': 90 * DAY_MS,
};

const VALID_STATUSES: readonly SearchableItemStatus[] = ['PASSED', 'FAILED', 'SKIPPED', 'INTERRUPTED'];
const VALID_STATUS_SET = new Set<string>(VALID_STATUSES);

const GATED_SORTS = new Set(['startTime_asc', 'name_asc', 'name_desc', 'status_asc', 'status_desc']);
const FORBIDDEN_SORTS = new Set([
  'duration_asc',
  'duration_desc',
  'endTime_asc',
  'endTime_desc',
  'issueType_asc',
  'issueType_desc',
]);

export interface NormalizedSearchCriteria {
  scenarioName: string | null;
  testCaseId: string | null;
  launchName: string | null;
  windowApplied: {
    preset: SearchWindowPreset;
    explicit: boolean;
    fromMs: number;
    toMs: number;
    fromIso: string;
    toIso: string;
    field: 'launch.startTime';
  };
  includeInterrupted: boolean;
  lattr: ParsedAttributeToken[];
  /** Encodable `key:value` or `bareTag` strings for Step 1 `filter.has.compositeAttribute` (AND). */
  launchHasTokens: string[];
  /** Encodable `key:value` strings for the single allowed same-key OR on Step 1 `filter.any.compositeAttribute`. */
  launchAnyTokens: string[];
  iattr: ParsedAttributeToken[];
  /** Encodable `key:value` or `bareTag` strings for Step 2 `filter.has.compositeAttribute` (AND). */
  itemHasTokens: string[];
  /** Empty array when omitted (matches all 4 allowed statuses). */
  statuses: SearchableItemStatus[];
  issueTypes: string[];
  hasRetries: boolean | null;
  sort: EnabledSearchSort;
  pageSize: 25 | 50 | 100;
  fallbackMode: 'auto' | 'bounded_path_d';
  /** Deterministic SHA-256 hash using symbolic preset (or exact custom ms bounds) for cursor validation. */
  normalizedCriteriaHash: string;
}

export type ValidatedSearchRequest =
  | {
      kind: 'fresh';
      page: 1;
      criteria: NormalizedSearchCriteria;
    }
  | {
      kind: 'continuation';
      cursor: string;
      /** Non-null only when the caller explicitly passed `page=...`. */
      explicitPage: number | null;
      /** Non-null only when the caller echoed any criteria parameters alongside `cursor`. */
      echoedCriteriaHash: string | null;
    };

export interface ValidatedFacetsRequest {
  source: 'launch' | 'item' | 'both';
  key: string | null;
  q: string;
  limit: number;
  refresh: boolean;
}

function safeFieldList(name: string): string[] {
  return SAFE_FIELD_NAME_RE.test(name) ? [name] : [];
}

function formatAttrToken(tok: ParsedAttributeToken): string {
  return tok.kind === 'kv' ? `${tok.key!}:${tok.value}` : tok.value;
}

function parseSingleAttribute(raw: string, field: 'lattr' | 'iattr'): ParsedAttributeToken {
  if (CONTROL_CHAR_RE.test(raw)) {
    throw searchError(400, 'invalid_control_character', 'Attribute entries cannot contain ASCII control characters.', {
      fields: [field],
    });
  }
  if (raw.includes(',')) {
    throw searchError(
      400,
      'comma_not_supported',
      'Attribute keys and values cannot contain commas. Submit separate tag entries instead.',
      { fields: [field] },
    );
  }
  if (raw.length === 0 || raw.trim().length === 0) {
    throw searchError(400, 'invalid_attribute_syntax', 'Attribute entries cannot be empty.', {
      fields: [field],
    });
  }
  if (raw.length > MAX_ATTR_RAW_LEN) {
    throw searchError(400, 'attribute_too_long', 'Attribute entry exceeds the 256-character limit.', {
      fields: [field],
      details: { maxRawLength: MAX_ATTR_RAW_LEN },
    });
  }

  const colonIdx = raw.indexOf(':');
  if (colonIdx === -1) {
    if (raw !== raw.trim()) {
      throw searchError(
        400,
        'invalid_attribute_whitespace',
        'Bare tag entries cannot have leading or trailing whitespace.',
        { fields: [field] },
      );
    }
    if (raw.length > MAX_ATTR_PART_LEN) {
      throw searchError(400, 'attribute_too_long', 'Bare tag value exceeds the 128-character limit.', {
        fields: [field],
        details: { maxValueLength: MAX_ATTR_PART_LEN },
      });
    }
    return { kind: 'tag', key: null, value: raw };
  }

  const key = raw.slice(0, colonIdx);
  const value = raw.slice(colonIdx + 1);

  if (key.length === 0 || key.trim().length === 0) {
    throw searchError(400, 'invalid_attribute_empty_key', 'Attribute key before ":" cannot be empty.', {
      fields: [field],
    });
  }
  if (value.length === 0 || value.trim().length === 0) {
    throw searchError(400, 'invalid_attribute_empty_value', 'Attribute value after ":" cannot be empty.', {
      fields: [field],
    });
  }
  if (key !== key.trim() || value !== value.trim()) {
    throw searchError(
      400,
      'invalid_attribute_whitespace',
      'Attribute keys and values cannot have leading or trailing whitespace.',
      { fields: [field] },
    );
  }
  if (key.length > MAX_ATTR_PART_LEN || value.length > MAX_ATTR_PART_LEN) {
    throw searchError(400, 'attribute_too_long', 'Attribute keys and values must each be at most 128 characters.', {
      fields: [field],
      details: { maxPartLength: MAX_ATTR_PART_LEN },
    });
  }
  if (INTERNAL_ATTR_PREFIXES.some((prefix) => key.startsWith(prefix))) {
    throw searchError(
      400,
      'forbidden_internal_attribute',
      'Internal seed attribute prefixes are not allowed in search queries.',
      { fields: [field] },
    );
  }
  return { kind: 'kv', key, value };
}

function deduplicateAttributes(tokens: ParsedAttributeToken[]): ParsedAttributeToken[] {
  const seen = new Set<string>();
  const out: ParsedAttributeToken[] = [];
  for (const tok of tokens) {
    const key = tok.kind === 'kv' ? `kv\0${tok.key!}\0${tok.value}` : `tag\0${tok.value}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push(tok);
    }
  }
  return out;
}

function parseBoolParam(raw: string | null, field: string, fallback: boolean): boolean {
  if (raw === null) return fallback;
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  throw searchError(400, 'invalid_parameter', `Parameter "${field}" must be "true" or "false".`, {
    fields: [field],
  });
}

function computeCriteriaHash(input: {
  scenarioName: string | null;
  testCaseId: string | null;
  launchName: string | null;
  windowSpec: { preset: SearchWindowPreset; explicit: boolean; fromMs?: number; toMs?: number };
  includeInterrupted: boolean;
  lattr: ParsedAttributeToken[];
  iattr: ParsedAttributeToken[];
  statuses: SearchableItemStatus[];
  issueTypes: string[];
  hasRetries: boolean | null;
  sort: EnabledSearchSort;
  pageSize: 25 | 50 | 100;
  fallbackMode: 'auto' | 'bounded_path_d';
}): string {
  const canonicalAttr = (list: ParsedAttributeToken[]) =>
    list
      .map((t) => (t.kind === 'kv' ? `kv:${t.key!}:${t.value}` : `tag:${t.value}`))
      .sort();
  return createHash('sha256')
    .update(
      JSON.stringify({
        scenarioName: input.scenarioName,
        testCaseId: input.testCaseId,
        launchName: input.launchName,
        window: input.windowSpec,
        includeInterrupted: input.includeInterrupted,
        lattr: canonicalAttr(input.lattr),
        iattr: canonicalAttr(input.iattr),
        statuses: [...input.statuses].sort(),
        issueTypes: [...input.issueTypes].sort(),
        hasRetries: input.hasRetries,
        sort: input.sort,
        pageSize: input.pageSize,
        fallbackMode: input.fallbackMode,
      }),
    )
    .digest('hex');
}

function parseAndValidateCriteria(searchParams: URLSearchParams, nowMs: number): NormalizedSearchCriteria {
  // 1. Text params (`scenarioName` OR `testCaseId`)
  const rawScenario = searchParams.get('scenarioName');
  let scenarioName: string | null = null;
  if (rawScenario !== null) {
    if (rawScenario.length > MAX_TEXT_LEN) {
      throw searchError(400, 'text_too_long', 'scenarioName must be at most 400 characters.', {
        fields: ['scenarioName'],
        details: { maxLength: MAX_TEXT_LEN },
      });
    }
    if (CONTROL_CHAR_RE.test(rawScenario)) {
      throw searchError(400, 'invalid_control_character', 'scenarioName cannot contain ASCII control characters.', {
        fields: ['scenarioName'],
      });
    }
    if (rawScenario.length > 0) {
      const trimmed = rawScenario.trim();
      const nonWsLen = trimmed.replace(/\s+/g, '').length;
      if (nonWsLen < 2) {
        throw searchError(
          400,
          'scenario_name_too_short',
          'Scenario name contains search requires at least 2 non-whitespace characters.',
          { fields: ['scenarioName'], details: { minNonWhitespaceChars: 2 } },
        );
      }
      scenarioName = trimmed;
    }
  }

  const rawTcId = searchParams.get('testCaseId');
  let testCaseId: string | null = null;
  if (rawTcId !== null) {
    if (rawTcId.length > MAX_TEXT_LEN) {
      throw searchError(400, 'text_too_long', 'testCaseId must be at most 400 characters.', {
        fields: ['testCaseId'],
        details: { maxLength: MAX_TEXT_LEN },
      });
    }
    if (CONTROL_CHAR_RE.test(rawTcId)) {
      throw searchError(400, 'invalid_control_character', 'testCaseId cannot contain ASCII control characters.', {
        fields: ['testCaseId'],
      });
    }
    if (rawTcId.length > 0) {
      if (rawTcId.trim().length === 0 || rawTcId !== rawTcId.trim()) {
        throw searchError(
          400,
          'invalid_test_case_id',
          'testCaseId cannot be blank or contain leading or trailing whitespace.',
          { fields: ['testCaseId'] },
        );
      }
      testCaseId = rawTcId;
    }
  }

  if (scenarioName !== null && testCaseId !== null) {
    throw searchError(
      400,
      'mutually_exclusive_query_fields',
      'Specify either scenarioName or testCaseId, not both.',
      { fields: ['scenarioName', 'testCaseId'] },
    );
  }

  // 2. Launch name
  const rawLaunchName = searchParams.get('launchName');
  let launchName: string | null = null;
  if (rawLaunchName !== null) {
    if (rawLaunchName.length > MAX_TEXT_LEN) {
      throw searchError(400, 'text_too_long', 'launchName must be at most 400 characters.', {
        fields: ['launchName'],
        details: { maxLength: MAX_TEXT_LEN },
      });
    }
    if (CONTROL_CHAR_RE.test(rawLaunchName)) {
      throw searchError(400, 'invalid_control_character', 'launchName cannot contain ASCII control characters.', {
        fields: ['launchName'],
      });
    }
    if (rawLaunchName.length > 0) {
      const trimmed = rawLaunchName.trim();
      if (trimmed.length === 0) {
        throw searchError(400, 'invalid_launch_name', 'launchName must contain at least 1 non-whitespace character.', {
          fields: ['launchName'],
        });
      }
      launchName = trimmed;
    }
  }

  // 3. Time window (`window` OR `fromMs` + `toMs`)
  const rawWindow = searchParams.get('window');
  const rawFrom = searchParams.get('fromMs');
  const rawTo = searchParams.get('toMs');
  const rawWindowExplicit = searchParams.get('windowExplicit');

  if (rawWindowExplicit !== null && rawWindowExplicit !== 'true' && rawWindowExplicit !== 'false') {
    throw searchError(400, 'invalid_parameter', 'Parameter "windowExplicit" must be "true" or "false".', {
      fields: ['windowExplicit'],
    });
  }

  const hasWindow = rawWindow !== null;
  const hasFrom = rawFrom !== null;
  const hasTo = rawTo !== null;

  if (hasWindow && (hasFrom || hasTo)) {
    throw searchError(
      400,
      'conflicting_time_window',
      'Specify either preset window or custom fromMs/toMs range, not both.',
      { fields: ['window', 'fromMs', 'toMs'] },
    );
  }
  if (hasFrom !== hasTo) {
    throw searchError(
      400,
      'incomplete_time_range',
      'Both fromMs and toMs epoch-millisecond parameters are required for a custom time range.',
      { fields: ['fromMs', 'toMs'] },
    );
  }

  let preset: SearchWindowPreset = '14d';
  let windowExplicit = false;
  let fromMs: number;
  let toMs: number;

  if (!hasWindow && !hasFrom && !hasTo) {
    if (rawWindowExplicit === 'true') {
      throw searchError(
        400,
        'invalid_parameter',
        'windowExplicit=true requires an explicit window preset or custom fromMs/toMs range.',
        { fields: ['windowExplicit'] },
      );
    }
    preset = '14d';
    windowExplicit = false;
    toMs = nowMs;
    fromMs = nowMs - DEFAULT_WINDOW_DAYS * DAY_MS;
  } else if (hasWindow) {
    if (!(rawWindow! in WINDOW_PRESET_MS)) {
      throw searchError(
        400,
        'invalid_time_window',
        'window must be one of 24h, 7d, 14d, 30d, or 90d.',
        { fields: ['window'] },
      );
    }
    const key = rawWindow as Exclude<SearchWindowPreset, 'custom'>;
    preset = key;
    windowExplicit = key === '14d' ? rawWindowExplicit === 'true' : rawWindowExplicit !== 'false';
    toMs = nowMs;
    fromMs = nowMs - WINDOW_PRESET_MS[key];
  } else {
    if (!/^\d+$/.test(rawFrom!) || !/^\d+$/.test(rawTo!)) {
      throw searchError(
        400,
        'invalid_time_range',
        'fromMs and toMs must be positive base-10 integer epoch millisecond timestamps.',
        { fields: ['fromMs', 'toMs'] },
      );
    }
    fromMs = Number(rawFrom);
    toMs = Number(rawTo);
    if (!Number.isSafeInteger(fromMs) || !Number.isSafeInteger(toMs)) {
      throw searchError(400, 'invalid_time_range', 'fromMs and toMs must be valid epoch millisecond timestamps.', {
        fields: ['fromMs', 'toMs'],
      });
    }
    if (fromMs < MIN_EPOCH_MS || fromMs > toMs || toMs > nowMs + MAX_FUTURE_SKEW_MS) {
      throw searchError(
        400,
        'invalid_time_range',
        'Time range must be between 2000-01-01T00:00:00Z and current time (+24h), with fromMs <= toMs.',
        { fields: ['fromMs', 'toMs'] },
      );
    }
    if (toMs - fromMs > MAX_WINDOW_MS) {
      throw searchError(400, 'window_exceeds_max', 'Time window cannot exceed 90 days.', {
        fields: ['fromMs', 'toMs'],
        details: { maxDays: MAX_WINDOW_DAYS },
      });
    }
    preset = 'custom';
    windowExplicit = rawWindowExplicit !== 'false';
  }

  // 4. `includeInterrupted` (default false in V3!)
  const includeInterrupted = parseBoolParam(searchParams.get('includeInterrupted'), 'includeInterrupted', false);

  // 5. Launch attributes (`lattr`, max 8 raw BEFORE dedup, max 1 OR key)
  const rawLattr = searchParams.getAll('lattr');
  if (rawLattr.length > MAX_LATTR) {
    throw searchError(
      400,
      'too_many_launch_attributes',
      `At most ${MAX_LATTR} Launch attribute entries may be supplied per search.`,
      { fields: ['lattr'], details: { maxLaunchAttributes: MAX_LATTR } },
    );
  }
  const lattr = deduplicateAttributes(rawLattr.map((v) => parseSingleAttribute(v, 'lattr')));
  const launchKvGroups = new Map<string, string[]>();
  const launchBareTags: string[] = [];
  for (const tok of lattr) {
    if (tok.kind === 'tag') {
      launchBareTags.push(tok.value);
    } else {
      const list = launchKvGroups.get(tok.key!) ?? [];
      list.push(tok.value);
      launchKvGroups.set(tok.key!, list);
    }
  }
  const multiValueLaunchKeys = [...launchKvGroups.entries()].filter(([, vals]) => vals.length >= 2);
  if (multiValueLaunchKeys.length >= 2) {
    throw searchError(
      400,
      'too_many_launch_or_keys',
      'At most 1 Launch attribute key may have multiple OR values per search.',
      { fields: ['lattr'], details: { maxOrKeys: 1, suppliedOrKeyCount: multiValueLaunchKeys.length } },
    );
  }
  const launchAnyTokens: string[] = [];
  const launchHasTokens: string[] = [];
  for (const [k, vals] of launchKvGroups.entries()) {
    if (vals.length >= 2) {
      for (const v of vals) launchAnyTokens.push(`${k}:${v}`);
    } else {
      launchHasTokens.push(`${k}:${vals[0]}`);
    }
  }
  for (const tag of launchBareTags) launchHasTokens.push(tag);

  // 6. Case/Item attributes (`iattr`, max 5 raw BEFORE dedup, Decision 3a: NO repeated distinct same-key!)
  const rawIattr = searchParams.getAll('iattr');
  if (rawIattr.length > MAX_IATTR) {
    throw searchError(
      400,
      'too_many_item_attributes',
      `At most ${MAX_IATTR} Case attribute entries may be supplied per search.`,
      { fields: ['iattr'], details: { maxItemAttributes: MAX_IATTR } },
    );
  }
  const iattr = deduplicateAttributes(rawIattr.map((v) => parseSingleAttribute(v, 'iattr')));
  const seenItemKeys = new Set<string>();
  for (const tok of iattr) {
    if (tok.kind === 'kv') {
      if (seenItemKeys.has(tok.key!)) {
        throw searchError(
          400,
          'item_same_key_unsupported',
          'Repeated distinct Case attribute values on the same key are not supported in MVP.',
          { fields: ['iattr'] },
        );
      }
      seenItemKeys.add(tok.key!);
    }
  }
  const itemHasTokens = iattr.map(formatAttrToken);

  // 7. Item `status` whitelist (repeatable or CSV, strict uppercase)
  const rawStatuses = searchParams.getAll('status');
  const statusSet = new Set<SearchableItemStatus>();
  for (const rawEntry of rawStatuses) {
    const parts = rawEntry.split(',');
    for (const part of parts) {
      if (part.length === 0 || !VALID_STATUS_SET.has(part)) {
        throw searchError(
          400,
          'invalid_status',
          'status must contain only uppercase PASSED, FAILED, SKIPPED, or INTERRUPTED values.',
          { fields: ['status'] },
        );
      }
      statusSet.add(part as SearchableItemStatus);
    }
  }
  const statuses = VALID_STATUSES.filter((s) => statusSet.has(s));

  // 8. Optional item `issueType` locators (repeatable or CSV, max 10 raw tokens)
  const rawIssueParams = searchParams.getAll('issueType');
  const issueTokensRaw: string[] = [];
  for (const entry of rawIssueParams) {
    const parts = entry.split(',');
    for (const part of parts) {
      if (part.length === 0) {
        throw searchError(400, 'invalid_issue_type', 'issueType cannot contain empty values.', {
          fields: ['issueType'],
        });
      }
      issueTokensRaw.push(part);
    }
  }
  if (issueTokensRaw.length > MAX_ISSUE_TYPES) {
    throw searchError(400, 'invalid_issue_type', `At most ${MAX_ISSUE_TYPES} issueType locators may be supplied.`, {
      fields: ['issueType'],
      details: { maxIssueTypes: MAX_ISSUE_TYPES },
    });
  }
  const issueTypes: string[] = [];
  for (const tok of issueTokensRaw) {
    if (!ISSUE_TYPE_RE.test(tok)) {
      throw searchError(400, 'invalid_issue_type', 'Invalid defect issueType locator format.', {
        fields: ['issueType'],
      });
    }
    if (!issueTypes.includes(tok)) issueTypes.push(tok);
  }

  // 9. Optional `hasRetries`
  const rawHasRetries = searchParams.get('hasRetries');
  let hasRetries: boolean | null = null;
  if (rawHasRetries !== null) {
    hasRetries = parseBoolParam(rawHasRetries, 'hasRetries', false);
  }

  // 10. Sort whitelist & gating
  const rawSort = searchParams.get('sort') ?? 'startTime_desc';
  if (rawSort !== 'startTime_desc') {
    if (GATED_SORTS.has(rawSort)) {
      throw searchError(
        400,
        'sort_not_enabled',
        'Requested sort order is not enabled in this release. Use startTime_desc.',
        { fields: ['sort'] },
      );
    }
    if (FORBIDDEN_SORTS.has(rawSort)) {
      throw searchError(
        400,
        'unsupported_sort',
        'Requested sort key is not supported by ReportPortal 5.15.6 item search.',
        { fields: ['sort'] },
      );
    }
    throw searchError(400, 'invalid_sort', 'Invalid sort parameter. Use startTime_desc.', {
      fields: ['sort'],
    });
  }

  // 11. `pageSize` strict whitelist (`25 | 50 | 100`, default `50`)
  const rawPageSize = searchParams.get('pageSize');
  let pageSize: 25 | 50 | 100 = 50;
  if (rawPageSize !== null) {
    if (rawPageSize === '25') pageSize = 25;
    else if (rawPageSize === '50') pageSize = 50;
    else if (rawPageSize === '100') pageSize = 100;
    else {
      throw searchError(400, 'invalid_page_size', 'pageSize must be 25, 50, or 100.', {
        fields: ['pageSize'],
      });
    }
  }

  // 12. `fallbackMode`
  const rawFallback = searchParams.get('fallbackMode') ?? 'auto';
  if (rawFallback !== 'auto' && rawFallback !== 'bounded_path_d') {
    throw searchError(400, 'invalid_parameter', 'fallbackMode must be "auto" or "bounded_path_d".', {
      fields: ['fallbackMode'],
    });
  }

  // 13. Mandatory empty-text narrowing rule (Handoff L53)
  if (scenarioName === null && testCaseId === null) {
    const statusNarrows = statuses.length >= 1 && statuses.length < VALID_STATUSES.length;
    const hasNarrowing =
      windowExplicit ||
      launchName !== null ||
      lattr.length > 0 ||
      iattr.length > 0 ||
      statusNarrows ||
      issueTypes.length > 0 ||
      hasRetries !== null;
    if (!hasNarrowing) {
      throw searchError(
        400,
        'narrowing_required',
        'Enter a scenario name or Test Case ID, or apply at least one explicit filter (such as an explicit time window, launch name, status subset, or tag) before searching.',
        { fields: ['scenarioName', 'testCaseId', 'window'] },
      );
    }
  }

  const windowSpec =
    preset === 'custom'
      ? { preset, explicit: windowExplicit, fromMs, toMs }
      : { preset, explicit: windowExplicit };

  const normalizedCriteriaHash = computeCriteriaHash({
    scenarioName,
    testCaseId,
    launchName,
    windowSpec,
    includeInterrupted,
    lattr,
    iattr,
    statuses,
    issueTypes,
    hasRetries,
    sort: 'startTime_desc',
    pageSize,
    fallbackMode: rawFallback,
  });

  return {
    scenarioName,
    testCaseId,
    launchName,
    windowApplied: {
      preset,
      explicit: windowExplicit,
      fromMs,
      toMs,
      fromIso: new Date(fromMs).toISOString(),
      toIso: new Date(toMs).toISOString(),
      field: 'launch.startTime',
    },
    includeInterrupted,
    lattr,
    launchHasTokens,
    launchAnyTokens,
    iattr,
    itemHasTokens,
    statuses,
    issueTypes,
    hasRetries,
    sort: 'startTime_desc',
    pageSize,
    fallbackMode: rawFallback,
    normalizedCriteriaHash,
  };
}

/**
 * Validates and normalizes `GET /portfolio/api/projects/:project/executions/search` query params.
 */
export function validateSearchQuery(searchParams: URLSearchParams, nowMs: number): ValidatedSearchRequest {
  const counts = new Map<string, number>();

  for (const [key] of searchParams.entries()) {
    if (FORBIDDEN_LAUNCH_ID_PARAMS.has(key)) {
      throw searchError(
        400,
        'client_launch_ids_forbidden',
        'Caller-supplied launch ID lists are not permitted. Use the opaque server continuation cursor returned by page 1.',
        { fields: [key] },
      );
    }
    if (FORBIDDEN_FILTER_ID_PARAMS.has(key)) {
      throw searchError(
        400,
        'client_filter_id_forbidden',
        'Caller-supplied Saved Filter IDs are not permitted.',
        { fields: [key] },
      );
    }
    if (!ALLOWED_SEARCH_PARAMS.has(key)) {
      throw searchError(400, 'unknown_parameter', 'Unrecognized query parameter submitted.', {
        fields: safeFieldList(key),
      });
    }
    const next = (counts.get(key) ?? 0) + 1;
    if (next > 1 && !REPEATABLE_SEARCH_PARAMS.has(key)) {
      throw searchError(400, 'duplicate_parameter', `Parameter "${key}" may only be supplied once.`, {
        fields: [key],
      });
    }
    counts.set(key, next);
  }

  // Validate `page` first for both fresh and continuation
  const rawPage = searchParams.get('page');
  let explicitPage: number | null = null;
  if (rawPage !== null) {
    if (!/^\d+$/.test(rawPage)) {
      throw searchError(400, 'invalid_page', 'page must be a positive integer between 1 and 200.', {
        fields: ['page'],
      });
    }
    const n = Number.parseInt(rawPage, 10);
    if (!Number.isSafeInteger(n) || n < 1) {
      throw searchError(400, 'invalid_page', 'page must be a positive integer between 1 and 200.', {
        fields: ['page'],
      });
    }
    if (n > MAX_PAGE) {
      throw searchError(400, 'page_depth_exceeded', `page cannot exceed ${MAX_PAGE}.`, {
        fields: ['page'],
        details: { maxPages: MAX_PAGE },
      });
    }
    explicitPage = n;
  }

  const rawCursor = searchParams.get('cursor');
  if (rawCursor !== null) {
    if (!CURSOR_TOKEN_RE.test(rawCursor)) {
      throw searchError(400, 'invalid_cursor', 'Continuation cursor format is invalid.', {
        fields: ['cursor'],
      });
    }
    const hasCriteriaParams = [...counts.keys()].some((k) => CRITERIA_PARAM_NAMES.has(k));
    const echoedCriteriaHash = hasCriteriaParams
      ? parseAndValidateCriteria(searchParams, nowMs).normalizedCriteriaHash
      : null;
    return {
      kind: 'continuation',
      cursor: rawCursor,
      explicitPage,
      echoedCriteriaHash,
    };
  }

  if (explicitPage !== null && explicitPage > 1) {
    throw searchError(
      400,
      'cursor_required',
      'Fetching page > 1 requires the opaque server continuation cursor returned by the previous page.',
      { fields: ['page', 'cursor'] },
    );
  }

  const criteria = parseAndValidateCriteria(searchParams, nowMs);
  return { kind: 'fresh', page: 1, criteria };
}

const ALLOWED_FACETS_PARAMS = new Set(['source', 'key', 'q', 'limit', 'refresh']);

/**
 * Validates `GET /portfolio/api/projects/:project/executions/facets` query params.
 */
export function validateFacetsQuery(searchParams: URLSearchParams): ValidatedFacetsRequest {
  const seen = new Set<string>();
  for (const [k] of searchParams.entries()) {
    if (!ALLOWED_FACETS_PARAMS.has(k)) {
      throw searchError(400, 'unknown_parameter', 'Unrecognized query parameter submitted.', {
        fields: safeFieldList(k),
      });
    }
    if (seen.has(k)) {
      throw searchError(400, 'duplicate_parameter', `Parameter "${k}" may only be supplied once.`, {
        fields: [k],
      });
    }
    seen.add(k);
  }

  const rawSource = searchParams.get('source') ?? 'both';
  if (rawSource !== 'launch' && rawSource !== 'item' && rawSource !== 'both') {
    throw searchError(400, 'invalid_parameter', 'source must be "launch", "item", or "both".', {
      fields: ['source'],
    });
  }

  const rawKey = searchParams.get('key');
  let key: string | null = null;
  if (rawKey !== null && rawKey.length > 0) {
    if (CONTROL_CHAR_RE.test(rawKey)) {
      throw searchError(400, 'invalid_control_character', 'key cannot contain ASCII control characters.', {
        fields: ['key'],
      });
    }
    if (rawKey.includes(',')) {
      throw searchError(400, 'comma_not_supported', 'Attribute key cannot contain commas.', {
        fields: ['key'],
      });
    }
    if (rawKey.length > MAX_ATTR_PART_LEN) {
      throw searchError(400, 'attribute_too_long', 'Attribute key must be at most 128 characters.', {
        fields: ['key'],
        details: { maxKeyLength: MAX_ATTR_PART_LEN },
      });
    }
    if (rawKey.trim().length === 0 || rawKey !== rawKey.trim()) {
      throw searchError(400, 'invalid_attribute_whitespace', 'Attribute key cannot have leading or trailing whitespace.', {
        fields: ['key'],
      });
    }
    if (INTERNAL_ATTR_PREFIXES.some((prefix) => rawKey.startsWith(prefix))) {
      throw searchError(400, 'forbidden_internal_attribute', 'Internal seed attribute keys are not exposed.', {
        fields: ['key'],
      });
    }
    if (rawSource === 'both') {
      throw searchError(
        400,
        'invalid_parameter',
        'Requesting attribute values with key requires source="launch" or source="item".',
        { fields: ['source', 'key'] },
      );
    }
    key = rawKey;
  }

  const rawQ = searchParams.get('q') ?? '';
  if (rawQ.length > 100) {
    throw searchError(400, 'text_too_long', 'Facet filter q must be at most 100 characters.', {
      fields: ['q'],
      details: { maxLength: 100 },
    });
  }
  if (CONTROL_CHAR_RE.test(rawQ)) {
    throw searchError(400, 'invalid_control_character', 'Facet filter q cannot contain ASCII control characters.', {
      fields: ['q'],
    });
  }

  const rawLimit = searchParams.get('limit');
  let limit = 50;
  if (rawLimit !== null) {
    if (!/^\d+$/.test(rawLimit)) {
      throw searchError(400, 'invalid_parameter', 'limit must be an integer between 1 and 50.', {
        fields: ['limit'],
      });
    }
    const n = Number.parseInt(rawLimit, 10);
    if (!Number.isSafeInteger(n) || n < 1 || n > 50) {
      throw searchError(400, 'invalid_parameter', 'limit must be an integer between 1 and 50.', {
        fields: ['limit'],
      });
    }
    limit = n;
  }

  const rawRefresh = searchParams.get('refresh') ?? '0';
  if (rawRefresh !== '0' && rawRefresh !== '1' && rawRefresh !== 'true' && rawRefresh !== 'false') {
    throw searchError(400, 'invalid_parameter', 'refresh must be 0, 1, true, or false.', {
      fields: ['refresh'],
    });
  }
  const refresh = rawRefresh === '1' || rawRefresh === 'true';

  return {
    source: rawSource,
    key,
    q: rawQ.trim(),
    limit,
    refresh,
  };
}
