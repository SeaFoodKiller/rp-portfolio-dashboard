/**
 * Normalization, own-attribute post-filtering, PD-DI-05 auto-TI suppression, launch classification,
 * page-local duplicate annotation (Decision 3g), and bounded log truncation (Decision 3f).
 */
import { launchUrl, testItemUrl } from '../../../prototype/src/data/rpLinks';
import type { DefectSubtypeInfo, DiagnosticKind } from '../../../prototype/src/domain/projectTypes';
import { attrs, counts, exclusionReason, matchesStream } from '../../../prototype/src/domain/rules';
import type {
  CompletedLaunchStatus,
  ExecutionSearchDefectDto,
  ExecutionSearchItemDto,
  ExecutionSearchLaunchSummaryDto,
  ExecutionSearchNavigationDto,
  ItemEvidenceLaunchContextDto,
  ParsedAttributeToken,
  SearchableItemStatus,
  SearchableLaunchStatus,
  SearchPreviewLogEntryDto,
} from '../../../prototype/src/domain/searchTypes';
import type { LaunchStatus, RpAttribute, RpLaunch, StreamConfig } from '../../../prototype/src/domain/types';
import {
  deriveDisplayName,
  durationBetweenMs,
  INTERNAL_ATTR_PREFIXES,
  isStatisticalLeafItem,
  normalizeIsoTimestamp,
  parseIssue,
  parseItemAttributes,
  parseItemBareTags,
  parseParameters,
  parsePathNames,
  parseRetries,
} from '../project/leafSelector';
import type { LaunchSessionMeta } from './sessions';

export const LOG_PREVIEW_DEFAULT_SIZE = 20;
export const LOG_PREVIEW_MAX_SIZE = 50;
export const LOG_PREVIEW_MAX_ENTRY_CHARS = 8_192;
export const LOG_PREVIEW_MAX_TOTAL_CHARS = 65_536;

const NON_FORMAL_RUN_TYPES = new Set(['adhoc', 'ad-hoc', 'debug', 'manual', 'experimental', 'dev']);
const INCOMPLETE_STATUSES = new Set(['INTERRUPTED', 'STOPPED', 'CANCELLED']);
const COMPLETED_LAUNCH_STATUSES = new Set<CompletedLaunchStatus>([
  'PASSED',
  'FAILED',
  'INTERRUPTED',
  'STOPPED',
  'CANCELLED',
]);
const SEARCHABLE_ITEM_STATUSES = new Set<SearchableItemStatus>(['PASSED', 'FAILED', 'SKIPPED', 'INTERRUPTED']);

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function nonNegInt(v: unknown): number | undefined {
  if (v === undefined || v === null) return undefined;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return undefined;
  return Math.floor(n);
}

/** Splits non-system launch attributes into clean key:value entries (seed prefixes stripped) + bare tags. */
export function parseLaunchAttributesAndTags(rawAttrs: unknown): {
  attributes: Array<{ key: string; value: string }>;
  tags: string[];
  rpAttributes: RpAttribute[];
} {
  const attributes: Array<{ key: string; value: string }> = [];
  const tags: string[] = [];
  const rpAttributes: RpAttribute[] = [];
  if (!Array.isArray(rawAttrs)) return { attributes, tags, rpAttributes };

  const seenKv = new Set<string>();
  const seenTag = new Set<string>();

  for (const entry of rawAttrs) {
    if (!isRecord(entry)) continue;
    if (entry.system === true) continue;
    if (typeof entry.value !== 'string') continue;
    const val = entry.value.trim();
    if (!val) continue;
    const rawKey = typeof entry.key === 'string' ? entry.key.trim() : '';
    if (rawKey.length > 0) {
      rpAttributes.push({ key: rawKey, value: val });
      if (INTERNAL_ATTR_PREFIXES.some((p) => rawKey.startsWith(p))) continue;
      const dedup = `${rawKey}\0${val}`;
      if (!seenKv.has(dedup)) {
        seenKv.add(dedup);
        attributes.push({ key: rawKey, value: val });
      }
    } else {
      rpAttributes.push({ value: val });
      if (!seenTag.has(val)) {
        seenTag.add(val);
        tags.push(val);
      }
    }
  }
  return { attributes, tags, rpAttributes };
}

/**
 * Exact post-filter verifying an item's OWN `raw.attributes` (never inherited launch tags!).
 * Follows `BACKEND_CONTRACT_V3.md §4.3`.
 */
export function matchesOwnItemAttributes(rawAttrs: unknown, required: readonly ParsedAttributeToken[]): boolean {
  if (required.length === 0) return true;
  if (!Array.isArray(rawAttrs) || rawAttrs.length === 0) return false;

  return required.every((tok) => {
    if (tok.kind === 'kv') {
      return rawAttrs.some(
        (a) =>
          isRecord(a) &&
          a.system !== true &&
          typeof a.key === 'string' &&
          a.key === tok.key &&
          a.value === tok.value,
      );
    }
    return rawAttrs.some(
      (a) =>
        isRecord(a) &&
        a.system !== true &&
        (a.key === undefined || a.key === null || a.key === '') &&
        a.value === tok.value,
    );
  });
}

export interface NormalizedRawLaunch {
  rpLaunch: RpLaunch;
  attributes: Array<{ key: string; value: string }>;
  tags: string[];
  mode: 'DEFAULT' | 'DEBUG';
  rawStatus: string;
}

/** Lenient-endTime launch parser for search & evidence preview (preserves INTERRUPTED even if endTime omitted). */
export function parseRawLaunchForSearch(raw: unknown): NormalizedRawLaunch | null {
  if (!isRecord(raw)) return null;
  const id = typeof raw.id === 'number' && Number.isSafeInteger(raw.id) && raw.id > 0 ? raw.id : null;
  if (id === null) return null;
  const rawStatus = typeof raw.status === 'string' ? raw.status.trim().toUpperCase() : '';
  if (!rawStatus) return null;
  const modeRaw = typeof raw.mode === 'string' ? raw.mode.trim().toUpperCase() : 'DEFAULT';
  if (modeRaw !== 'DEFAULT' && modeRaw !== 'DEBUG') return null;

  const startTime = normalizeIsoTimestamp(raw.startTime) ?? new Date(0).toISOString();
  const endTime = normalizeIsoTimestamp(raw.endTime);

  const statsRaw = isRecord(raw.statistics) ? raw.statistics : {};
  const execRaw = isRecord(statsRaw.executions) ? statsRaw.executions : {};
  const executions: RpLaunch['statistics']['executions'] = {};
  const passed = nonNegInt(execRaw.passed);
  const failed = nonNegInt(execRaw.failed);
  const skipped = nonNegInt(execRaw.skipped);
  const total = nonNegInt(execRaw.total);
  if (passed !== undefined) executions.passed = passed;
  if (failed !== undefined) executions.failed = failed;
  if (skipped !== undefined) executions.skipped = skipped;
  if (total !== undefined) executions.total = total;

  const { attributes, tags, rpAttributes } = parseLaunchAttributesAndTags(raw.attributes);

  const rpLaunch: RpLaunch = {
    id,
    uuid: typeof raw.uuid === 'string' ? raw.uuid : String(id),
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name : `launch-${id}`,
    number: typeof raw.number === 'number' && Number.isFinite(raw.number) ? raw.number : 1,
    status: rawStatus as LaunchStatus,
    mode: modeRaw,
    rerun: Boolean(raw.rerun),
    hasRetries: Boolean(raw.hasRetries),
    startTime,
    endTime,
    statistics: { executions },
    attributes: rpAttributes,
  };

  return { rpLaunch, attributes, tags, mode: modeRaw, rawStatus };
}

export function isAdmittedSearchLaunchStatus(
  status: string,
  includeInterrupted: boolean,
): status is SearchableLaunchStatus {
  if (status === 'PASSED' || status === 'FAILED') return true;
  if (includeInterrupted && status === 'INTERRUPTED') return true;
  return false;
}

export function isCompletedLaunchStatus(status: string): status is CompletedLaunchStatus {
  return COMPLETED_LAUNCH_STATUSES.has(status as CompletedLaunchStatus);
}

function attrOf(launch: RpLaunch, ...keys: string[]): string | null {
  const a = attrs(launch);
  for (const k of keys) {
    if (a[k] && a[k].trim()) return a[k].trim();
  }
  return null;
}

/**
 * Classifies a completed `DEFAULT` launch against configured streams using the shared
 * `prototype/src/domain/rules.ts` governance engine (zero divergence from Dashboard L1).
 */
export function classifyCompletedLaunch(
  launch: RpLaunch,
  configuredStreams: readonly StreamConfig[],
  inOverviewWindow: boolean | null,
): {
  scopeId: string | null;
  qualified: boolean;
  diagnosticKind: DiagnosticKind | null;
  excludedReason: string | null;
  exclusionReason: ExecutionSearchNavigationDto['exclusionReason'];
} {
  const configured = configuredStreams.length > 0;
  const c = counts(launch.statistics.executions);
  const env = attrOf(launch, 'pf.env', 'env');
  const runType = attrOf(launch, 'pf.run_type', 'run_type');
  const declaredScope = attrOf(launch, 'pf.scope', 'scope');

  if (configured) {
    const matchedStream = configuredStreams.find((s) => matchesStream(launch, s)) ?? null;
    if (!matchedStream) {
      const diagnosticKind: DiagnosticKind = INCOMPLETE_STATUSES.has(launch.status)
        ? 'interrupted'
        : runType && NON_FORMAL_RUN_TYPES.has(runType.toLowerCase())
          ? runType.toLowerCase() === 'debug'
            ? 'debug'
            : 'adhoc'
          : 'excluded';
      return {
        scopeId: 'obs:unmatched',
        qualified: false,
        diagnosticKind,
        excludedReason: 'Launch does not match a configured reporting stream',
        exclusionReason: 'unmatched_stream',
      };
    }

    const scopeId = `stream:${matchedStream.id}`;
    const ex = exclusionReason(launch, matchedStream);
    if (ex !== null) {
      const isAdhoc = Boolean(runType && NON_FORMAL_RUN_TYPES.has(runType.toLowerCase()));
      return {
        scopeId,
        qualified: false,
        diagnosticKind: isAdhoc ? (runType!.toLowerCase() === 'debug' ? 'debug' : 'adhoc') : 'excluded',
        excludedReason: `Excluded by stream policy (${ex.id}${runType ? `: ${runType}` : ''})`,
        exclusionReason: isAdhoc ? 'adhoc' : 'excluded_by_policy',
      };
    }
    if (INCOMPLETE_STATUSES.has(launch.status)) {
      return {
        scopeId,
        qualified: false,
        diagnosticKind: 'interrupted',
        excludedReason: `Execution ended ${launch.status} — partial pass rate excluded from quality curve`,
        exclusionReason: 'interrupted',
      };
    }
    if (c.total === 0) {
      return {
        scopeId,
        qualified: false,
        diagnosticKind: 'excluded',
        excludedReason: 'Execution recorded zero statistical test items',
        exclusionReason: 'zero_cases',
      };
    }
    return {
      scopeId,
      qualified: true,
      diagnosticKind: null,
      excludedReason: null,
      exclusionReason: inOverviewWindow === false ? 'outside_overview_window' : null,
    };
  }

  // Unconfigured / observed-only project
  const scopeId =
    env || runType || declaredScope ? `obs:${env ?? 'any'}|${runType ?? 'default'}|${declaredScope ?? 'all'}` : 'obs:all';
  if (runType && NON_FORMAL_RUN_TYPES.has(runType.toLowerCase())) {
    return {
      scopeId,
      qualified: false,
      diagnosticKind: runType.toLowerCase() === 'debug' ? 'debug' : 'adhoc',
      excludedReason: `Non-formal run type (${runType}) excluded from quality calculations`,
      exclusionReason: 'adhoc',
    };
  }
  if (INCOMPLETE_STATUSES.has(launch.status)) {
    return {
      scopeId,
      qualified: false,
      diagnosticKind: 'interrupted',
      excludedReason: `Execution ended ${launch.status} — isolated from quality KPIs as diagnostic execution event`,
      exclusionReason: 'interrupted',
    };
  }
  if (c.total === 0) {
    return {
      scopeId,
      qualified: false,
      diagnosticKind: 'excluded',
      excludedReason: 'Execution recorded zero statistical test items',
      exclusionReason: 'zero_cases',
    };
  }
  return {
    scopeId,
    qualified: true,
    diagnosticKind: null,
    excludedReason: null,
    exclusionReason: inOverviewWindow === false ? 'outside_overview_window' : null,
  };
}

export function buildLaunchSessionMeta(
  parsed: NormalizedRawLaunch,
  status: SearchableLaunchStatus,
  configuredStreams: readonly StreamConfig[],
  inOverviewWindow: boolean | null,
): LaunchSessionMeta {
  const cls = classifyCompletedLaunch(parsed.rpLaunch, configuredStreams, inOverviewWindow);
  const summary: ExecutionSearchLaunchSummaryDto = {
    launchId: parsed.rpLaunch.id,
    name: parsed.rpLaunch.name,
    number: parsed.rpLaunch.number,
    mode: 'DEFAULT',
    status,
    startTime: parsed.rpLaunch.startTime,
    endTime: parsed.rpLaunch.endTime,
    attributes: parsed.attributes,
    tags: parsed.tags,
  };
  return {
    summary,
    scopeId: cls.scopeId,
    qualified: cls.qualified,
    diagnosticKind: cls.diagnosticKind,
    excludedReason: cls.excludedReason,
    exclusionReason: cls.exclusionReason,
    inOverviewWindow,
  };
}

export function buildEvidenceLaunchContext(
  parsed: NormalizedRawLaunch,
  status: CompletedLaunchStatus,
  configuredStreams: readonly StreamConfig[],
): ItemEvidenceLaunchContextDto {
  const cls = classifyCompletedLaunch(parsed.rpLaunch, configuredStreams, null);
  return {
    launchId: parsed.rpLaunch.id,
    launchNumber: parsed.rpLaunch.number,
    name: parsed.rpLaunch.name,
    number: parsed.rpLaunch.number,
    mode: 'DEFAULT',
    status,
    startTime: parsed.rpLaunch.startTime,
    endTime: parsed.rpLaunch.endTime,
    attributes: parsed.attributes,
    tags: parsed.tags,
    scopeId: cls.scopeId,
    qualified: cls.qualified,
    diagnosticKind: cls.diagnosticKind,
    excludedReason: cls.excludedReason,
    inOverviewWindow: null,
  };
}

export function normalizeSearchDefect(
  status: SearchableItemStatus,
  rawIssue: unknown,
  subtypeMap: Record<string, DefectSubtypeInfo>,
): { defect: ExecutionSearchDefectDto | null; autoTiSuppressed: boolean } {
  const parsed = parseIssue(rawIssue, subtypeMap);
  if (status === 'PASSED') {
    return { defect: null, autoTiSuppressed: false };
  }
  if (!parsed) {
    return { defect: null, autoTiSuppressed: false };
  }
  // PD-DI-05: withhold RP's auto-assigned `ti*` (TO_INVESTIGATE) defect badge on SKIPPED executions.
  if (status === 'SKIPPED' && (parsed.locator.toLowerCase().startsWith('ti') || parsed.typeRef === 'TO_INVESTIGATE')) {
    return { defect: null, autoTiSuppressed: true };
  }
  return {
    defect: {
      locator: parsed.locator,
      typeRef: parsed.typeRef,
      shortName: parsed.shortName,
      longName: parsed.longName,
      color: parsed.color,
      ...(parsed.comment !== undefined ? { comment: parsed.comment } : {}),
    },
    autoTiSuppressed: false,
  };
}

export function toSearchableItemStatus(rawStatus: unknown): SearchableItemStatus {
  const up = typeof rawStatus === 'string' ? rawStatus.trim().toUpperCase() : 'FAILED';
  return SEARCHABLE_ITEM_STATUSES.has(up as SearchableItemStatus) ? (up as SearchableItemStatus) : 'FAILED';
}

export function normalizeSearchItem(
  raw: Record<string, unknown>,
  opts: {
    project: string;
    launchMeta: LaunchSessionMeta;
    subtypeMap: Record<string, DefectSubtypeInfo>;
    rpPublicUiUrl: string;
    rpVersion: string;
  },
): ExecutionSearchItemDto | null {
  if (!isStatisticalLeafItem(raw)) return null;
  const itemId = typeof raw.id === 'number' && Number.isSafeInteger(raw.id) && raw.id > 0 ? raw.id : null;
  const launchId = typeof raw.launchId === 'number' && Number.isSafeInteger(raw.launchId) && raw.launchId > 0 ? raw.launchId : null;
  if (itemId === null || launchId === null) return null;

  const startTime = normalizeIsoTimestamp(raw.startTime) ?? new Date(0).toISOString();
  const endTime = normalizeIsoTimestamp(raw.endTime);
  const status = toSearchableItemStatus(raw.status);
  const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : `Item #${itemId}`;
  const rawTcId = typeof raw.testCaseId === 'string' ? raw.testCaseId.trim() : '';
  const testCaseId = rawTcId.length > 0 ? rawTcId : null;
  const testCaseHash =
    typeof raw.testCaseHash === 'number' && Number.isFinite(raw.testCaseHash) ? raw.testCaseHash : null;
  const { parameters, paramsLabel } = parseParameters(raw.parameters);
  const { pathItemIds, suitePath } = parsePathNames(raw.pathNames);
  const retries = parseRetries(raw.retries);
  const finalDurationMs = durationBetweenMs(startTime, endTime);
  const priorAttemptsDurationMs = retries.reduce((sum, r) => sum + (r.durationMs ?? 0), 0);
  const cumulativeDurationMs = finalDurationMs !== null ? finalDurationMs + priorAttemptsDurationMs : null;
  // Derived strictly from `raw.retries.length` (RP 5.15.6 omits `hasRetries` boolean in JSON).
  const hasRetries = retries.length > 0;
  const attemptCount = 1 + retries.length;
  const retryOverheadMs = hasRetries ? priorAttemptsDurationMs : 0;
  const hasNestedSteps = raw.hasNestedSteps === true;
  const attributes = parseItemAttributes(raw.attributes);
  const tags = parseItemBareTags(raw.attributes);
  const { defect, autoTiSuppressed } = normalizeSearchDefect(status, raw.issue, opts.subtypeMap);

  const canAnchorInDashboard = opts.launchMeta.qualified && opts.launchMeta.inOverviewWindow === true;
  const navKind: ExecutionSearchNavigationDto['kind'] = canAnchorInDashboard
    ? 'evidence_inspector'
    : 'evidence_inspector_readonly';

  const baseUi = opts.rpPublicUiUrl.endsWith('/') ? opts.rpPublicUiUrl : `${opts.rpPublicUiUrl}/`;

  return {
    physicalKey: `${opts.project}:${launchId}:${itemId}`,
    project: opts.project,
    launchId,
    itemId,
    uuid: typeof raw.uuid === 'string' ? raw.uuid : String(itemId),
    name,
    displayName: deriveDisplayName(name),
    type: typeof raw.type === 'string' ? raw.type.toUpperCase() : 'STEP',
    status,
    testCaseId,
    testCaseHash,
    parameters,
    paramsLabel,
    suitePath,
    pathItemIds,
    startTime,
    endTime,
    finalDurationMs,
    cumulativeDurationMs,
    retryOverheadMs,
    attemptCount,
    hasRetries,
    hasNestedSteps,
    attributes,
    tags,
    defect,
    autoTiSuppressed,
    launch: opts.launchMeta.summary,
    navigation: {
      kind: navKind,
      canInspectEvidence: true,
      canAnchorInDashboard,
      scopeId: opts.launchMeta.scopeId,
      qualified: opts.launchMeta.qualified,
      exclusionReason: opts.launchMeta.exclusionReason,
      nativeItemUrl: testItemUrl(baseUi, opts.rpVersion, opts.project, launchId, itemId, pathItemIds),
      nativeLaunchUrl: launchUrl(baseUi, opts.rpVersion, opts.project, launchId),
    },
    pageDuplicateInLaunch: false,
  };
}

/**
 * Computes `pageDuplicateInLaunch` strictly within the returned result page keyed by
 * `${launchId}::${testCaseId}` (Decision 3g / DEV-V32-01). Never claims full-launch uniqueness!
 */
export function annotatePageDuplicatesInLaunch(items: ExecutionSearchItemDto[]): ExecutionSearchItemDto[] {
  const countsMap = new Map<string, number>();
  for (const item of items) {
    if (!item.testCaseId) continue;
    const key = `${item.launchId}::${item.testCaseId}`;
    countsMap.set(key, (countsMap.get(key) ?? 0) + 1);
  }
  return items.map((item) => {
    if (!item.testCaseId) return { ...item, pageDuplicateInLaunch: false };
    const key = `${item.launchId}::${item.testCaseId}`;
    return { ...item, pageDuplicateInLaunch: (countsMap.get(key) ?? 0) >= 2 };
  });
}

/**
 * Enforces Decision 3f conservative log preview bounds:
 * - Default limit `20` (wrapper cap `50`), sorted `logTime,DESC` (`logsOrder: 'desc'`).
 * - Max `8,192` chars per log entry (`truncated: true` on trimmed entries).
 * - Max `65,536` chars total log message payload per evidence preview response.
 */
export function buildBoundedSearchPreviewLogs(
  rawContent: unknown[],
  upstreamTotalCount: number | null,
  limitApplied: number = LOG_PREVIEW_DEFAULT_SIZE,
  opts: { maxEntryChars?: number; maxTotalChars?: number } = {},
): {
  logsStatus: 'loaded' | 'empty';
  logsLimitApplied: number;
  logsTotalCount: number | null;
  logsTruncated: boolean;
  logsOrder: 'desc';
  logs: SearchPreviewLogEntryDto[];
} {
  const maxEntryChars = Math.max(1, opts.maxEntryChars ?? LOG_PREVIEW_MAX_ENTRY_CHARS);
  const maxTotalChars = Math.max(1, opts.maxTotalChars ?? LOG_PREVIEW_MAX_TOTAL_CHARS);

  const logs: SearchPreviewLogEntryDto[] = [];
  let totalChars = 0;
  let logsTruncated = upstreamTotalCount !== null && upstreamTotalCount > rawContent.length;

  for (const row of rawContent) {
    if (!isRecord(row)) continue;
    const rawMsg = typeof row.message === 'string' ? row.message : '';
    if (rawMsg.length === 0) continue;

    const remaining = maxTotalChars - totalChars;
    if (remaining <= 0) {
      logsTruncated = true;
      break;
    }

    let message = rawMsg;
    let entryTruncated = false;
    if (message.length > maxEntryChars) {
      message = message.slice(0, maxEntryChars);
      entryTruncated = true;
    }
    if (message.length > remaining) {
      message = message.slice(0, remaining);
      entryTruncated = true;
    }
    if (entryTruncated) logsTruncated = true;

    totalChars += message.length;
    logs.push({
      id: typeof row.id === 'number' && Number.isFinite(row.id) ? row.id : 0,
      time: normalizeIsoTimestamp(row.time) ?? '',
      level: typeof row.level === 'string' ? row.level.toUpperCase() : 'INFO',
      message,
      ...(entryTruncated ? { truncated: true } : {}),
    });
  }

  return {
    logsStatus: logs.length > 0 ? 'loaded' : 'empty',
    logsLimitApplied: limitApplied,
    logsTotalCount: upstreamTotalCount,
    logsTruncated,
    logsOrder: 'desc',
    logs,
  };
}

/** Strict total-order comparator (`startTime DESC, itemId DESC`) used by Path D k-way merge. */
export function compareSearchItemsDesc(a: ExecutionSearchItemDto, b: ExecutionSearchItemDto): number {
  const ta = Date.parse(a.startTime) || 0;
  const tb = Date.parse(b.startTime) || 0;
  if (tb !== ta) return tb - ta;
  return b.itemId - a.itemId;
}
