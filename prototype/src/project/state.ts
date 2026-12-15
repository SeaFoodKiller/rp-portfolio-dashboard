/**
 * Project Quality Intelligence V1 — Shared Filter Ownership, View Preferences (FR-05..FR-07),
 * and Formatting Helpers.
 *
 * Strictly separates:
 * - Global Scope (`scopeId`, `window`, `groupBy`)
 * - Shared Metadata (`attrs`, `q`) — applies across ALL 4 workspaces
 * - Historical Focus (`anchorLaunchId`, `brushRange`)
 * - Workspace-Local (`Failures`: `failScope`, `lifecycle`, `defect`, `signals`, `sort`; `Compare`: `matrixCell`, `exceptionFilter`)
 * - Guided View Preferences (`Table Density`: compact/comfortable, optional columns, inline row signals)
 */
import type { ProjectLaunchSummary } from '../domain/projectTypes';
import { formatInt, formatRate, formatSignedPp } from '../i18n/format';

export type WindowOption = '7d' | '14d' | '30d' | '5r' | '10r' | '20r' | '30r' | 'all';
export type TableDensity = 'compact' | 'comfortable';

/** Matches a launch to either a governed/observed scopeId or an exact launch-name fallback scope (`name:<exactName>`, ST-01). */
export function matchesScope(launch: ProjectLaunchSummary, scopeId: string): boolean {
  if (scopeId.startsWith('name:')) {
    return launch.scopeId === 'obs:all' && launch.name === scopeId.slice(5);
  }
  return launch.scopeId === scopeId;
}

export interface ViewPreferences {
  tableDensity: TableDensity;
  columns: {
    layer: boolean;
    priority: boolean;
    duration: boolean;
    issue: boolean;
  };
  signals: {
    retryBadge: boolean;
    durDelta: boolean;
  };
  showHeatmapValues: boolean;
}

export const DEFAULT_VIEW_PREFS: ViewPreferences = {
  tableDensity: 'compact',
  columns: {
    layer: true,
    priority: true,
    duration: true,
    issue: true,
  },
  signals: {
    retryBadge: true,
    durDelta: true,
  },
  showHeatmapValues: false,
};

export const VIEW_PREFS_STORAGE_KEY = 'pj.viewPrefs.v1';

export function loadViewPreferences(
  storage: Pick<Storage, 'getItem'> | null = typeof window !== 'undefined' ? window.localStorage : null,
): ViewPreferences {
  if (!storage) return { ...DEFAULT_VIEW_PREFS, columns: { ...DEFAULT_VIEW_PREFS.columns }, signals: { ...DEFAULT_VIEW_PREFS.signals } };
  try {
    const raw = storage.getItem(VIEW_PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_VIEW_PREFS, columns: { ...DEFAULT_VIEW_PREFS.columns }, signals: { ...DEFAULT_VIEW_PREFS.signals } };
    const parsed = JSON.parse(raw) as Partial<ViewPreferences>;
    const density: TableDensity = parsed.tableDensity === 'comfortable' ? 'comfortable' : 'compact';
    return {
      tableDensity: density,
      columns: {
        layer: typeof parsed.columns?.layer === 'boolean' ? parsed.columns.layer : DEFAULT_VIEW_PREFS.columns.layer,
        priority: typeof parsed.columns?.priority === 'boolean' ? parsed.columns.priority : DEFAULT_VIEW_PREFS.columns.priority,
        duration: typeof parsed.columns?.duration === 'boolean' ? parsed.columns.duration : DEFAULT_VIEW_PREFS.columns.duration,
        issue: typeof parsed.columns?.issue === 'boolean' ? parsed.columns.issue : DEFAULT_VIEW_PREFS.columns.issue,
      },
      signals: {
        retryBadge: typeof parsed.signals?.retryBadge === 'boolean' ? parsed.signals.retryBadge : DEFAULT_VIEW_PREFS.signals.retryBadge,
        durDelta: typeof parsed.signals?.durDelta === 'boolean' ? parsed.signals.durDelta : DEFAULT_VIEW_PREFS.signals.durDelta,
      },
      showHeatmapValues: typeof parsed.showHeatmapValues === 'boolean' ? parsed.showHeatmapValues : false,
    };
  } catch {
    return { ...DEFAULT_VIEW_PREFS, columns: { ...DEFAULT_VIEW_PREFS.columns }, signals: { ...DEFAULT_VIEW_PREFS.signals } };
  }
}

export function saveViewPreferences(
  prefs: ViewPreferences,
  storage: Pick<Storage, 'setItem'> | null = typeof window !== 'undefined' ? window.localStorage : null,
): void {
  if (!storage) return;
  try {
    storage.setItem(VIEW_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Restricted storage mode: keep in-memory only.
  }
}

export interface SharedFilters {
  attrs: Record<string, string[]>;
  q: string;
}

export interface FailuresLocalFilters {
  failScope: 'failed' | 'changed' | 'all';
  lifecycle: string[];
  defect: string[];
  signals: string[];
  sort: 'priority' | 'component' | 'duration' | 'name';
}

export const EMPTY_FAILURES_LOCAL: FailuresLocalFilters = {
  failScope: 'failed',
  lifecycle: [],
  defect: [],
  signals: [],
  sort: 'priority',
};

export interface CompareLocalState {
  baseId: number | null;
  candId: number | null;
  matrixCell: string | null;
  exceptionFilter: string | null;
  viewFilter: 'changes' | 'unchanged' | 'all';
  diffGroupBy: 'category' | 'attribute';
}

export const EMPTY_COMPARE_LOCAL: CompareLocalState = {
  baseId: null,
  candId: null,
  matrixCell: null,
  exceptionFilter: null,
  viewFilter: 'changes',
  diffGroupBy: 'category',
};

export function hasActiveSharedFilters(shared: SharedFilters): boolean {
  if (shared.q.trim().length > 0) return true;
  return Object.values(shared.attrs).some((arr) => arr.length > 0);
}

/**
 * PL-03: Compact human-readable list of active shared filter tokens (e.g. `component: monte-carlo`, `search: "timeout"`).
 */
export function describeSharedFilters(
  shared: SharedFilters,
  dimLabelMap: Record<string, string> = {},
  unattributedLabel = 'Unattributed',
): string[] {
  const tokens: string[] = [];
  for (const [dim, vals] of Object.entries(shared.attrs)) {
    if (vals.length === 0) continue;
    const label = dimLabelMap[dim] ?? dim;
    const formattedVals = vals.map((v) => (v === '__UNATTRIBUTED__' ? unattributedLabel : v));
    tokens.push(`${label}: ${formattedVals.join(', ')}`);
  }
  const q = shared.q.trim();
  if (q.length > 0) {
    tokens.push(`“${q}”`);
  }
  return tokens;
}

/**
 * PL-05: Returns true ONLY when the raw ReportPortal test name carries distinct information
 * beyond the normalized `displayName`. Prevents duplicate twin-line scenario titles while
 * preserving genuinely distinct raw names and full native `testCaseId`s.
 */
export function hasDistinctRawName(displayName: string | null | undefined, rawName: string | null | undefined): boolean {
  const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
  const d = norm(displayName);
  const r = norm(rawName);
  if (!r) return false;
  return d !== r;
}

export function hasFailuresLocalFilters(local: FailuresLocalFilters): boolean {
  return local.lifecycle.length > 0 || local.defect.length > 0 || local.signals.length > 0;
}

export interface FilterableItem {
  displayName: string;
  name: string;
  testCaseId?: string | null;
  suitePath: string;
  attributes: Record<string, string[]>;
  errorExcerpt?: string | null;
}

export function matchesSharedFilters(
  item: FilterableItem,
  shared: SharedFilters,
  ignoreDim?: string | null,
): boolean {
  for (const [dim, selected] of Object.entries(shared.attrs)) {
    if (selected.length === 0 || dim === ignoreDim) continue;
    const itemVals =
      dim === '__SUITE__'
        ? item.suitePath
          ? [item.suitePath]
          : ['__UNATTRIBUTED__']
        : item.attributes[dim] && item.attributes[dim].length > 0
          ? item.attributes[dim]
          : ['__UNATTRIBUTED__'];
    if (!itemVals.some((v) => selected.includes(v))) return false;
  }

  const q = shared.q.trim().toLowerCase();
  if (q.length > 0) {
    const attrText = Object.entries(item.attributes)
      .flatMap(([k, vals]) => vals.map((v) => `${k}:${v} ${v}`))
      .join(' ');
    const hay = `${item.displayName} ${item.name} ${item.testCaseId ?? ''} ${item.suitePath} ${attrText} ${item.errorExcerpt ?? ''}`.toLowerCase();
    if (!hay.includes(q)) return false;
  }
  return true;
}

/**
 * Slices qualified launches & diagnostic launches by the active time/run-count window and optional timeline brush.
 * Guarantees diagnostic runs & gaps outside the active window's date span are excluded (DI-02).
 */
export function sliceCohortByWindow(params: {
  qualifiedAsc: ProjectLaunchSummary[];
  diagnosticsAsc: ProjectLaunchSummary[];
  windowOpt: WindowOption;
  brushRange: [number, number] | null;
  nowMs?: number;
}): {
  qualified: ProjectLaunchSummary[];
  diagnostics: ProjectLaunchSummary[];
  minMs: number;
  maxMs: number;
  windowDays: number | null;
} {
  const { qualifiedAsc, diagnosticsAsc, windowOpt, brushRange, nowMs } = params;
  const endMs = (l: ProjectLaunchSummary) => Date.parse(l.endTime ?? l.startTime) || 0;

  let qualified = [...qualifiedAsc];
  let windowDays: number | null = null;
  let explicitMinMs: number | null = null;
  let explicitMaxMs: number | null = null;

  if (brushRange) {
    const [lo, hi] = brushRange;
    qualified = qualified.filter((l) => l.launchId >= lo && l.launchId <= hi);
  } else if (windowOpt === 'all') {
    // Keep all retrieved runs in active scope
  } else if (windowOpt.endsWith('r')) {
    const count = Number.parseInt(windowOpt.slice(0, -1), 10) || 10;
    qualified = qualified.slice(-count);
  } else {
    windowDays = Number.parseInt(windowOpt.slice(0, -1), 10) || 14;
    if (typeof nowMs === 'number' && Number.isFinite(nowMs)) {
      const latestMs = qualified.length > 0 ? endMs(qualified[qualified.length - 1]) : nowMs;
      const anchorNow = Math.max(nowMs, latestMs);
      const cutoff = anchorNow - windowDays * 24 * 3600_000;
      explicitMinMs = cutoff;
      explicitMaxMs = anchorNow;
      qualified = qualified.filter((l) => endMs(l) >= cutoff);
    } else if (qualified.length > 0) {
      const latestMs = endMs(qualified[qualified.length - 1]);
      const cutoff = latestMs - windowDays * 24 * 3600_000;
      const sliced = qualified.filter((l) => endMs(l) >= cutoff);
      qualified = sliced.length > 0 ? sliced : qualified.slice(-1);
    }
  }

  const minMs = explicitMinMs ?? (qualified.length > 0 ? endMs(qualified[0]) : 0);
  const maxMs = explicitMaxMs ?? (qualified.length > 0 ? endMs(qualified[qualified.length - 1]) : nowMs ?? Date.now());
  // Allow diagnostic events up to 48h after latest qualified run when not explicitly bounded
  const diagMaxMs = brushRange || explicitMaxMs !== null ? maxMs : maxMs + 48 * 3600_000;
  const diagMinMs = explicitMinMs !== null ? explicitMinMs : qualified.length > 0 ? minMs - 12 * 3600_000 : 0;

  const diagnostics = diagnosticsAsc.filter((d) => {
    const t = endMs(d);
    return t >= diagMinMs && t <= diagMaxMs;
  });

  return { qualified, diagnostics, minMs, maxMs, windowDays };
}

export type PageSizeOption = 25 | 50 | 100;
export const PAGE_SIZE_OPTIONS: readonly PageSizeOption[] = [25, 50, 100];

export interface PaginationSlice<T> {
  items: T[];
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  startIndex: number; // 1-based inclusive (0 when empty)
  endIndex: number; // 1-based inclusive (0 when empty)
}

/**
 * Pure client-side pagination helper (ST-02): strictly applied AFTER full global filter & sort.
 * Automatically clamps out-of-range page numbers cleanly (e.g., after narrowing filters).
 */
export function paginateSlice<T>(allItems: readonly T[], requestedPage: number, pageSize: number): PaginationSlice<T> {
  const safeSize = Math.max(1, Math.floor(pageSize) || 50);
  const totalItems = allItems.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / safeSize));
  const page = Math.min(totalPages, Math.max(1, Math.floor(requestedPage) || 1));
  if (totalItems === 0) {
    return { items: [], page: 1, pageSize: safeSize, totalItems: 0, totalPages: 1, startIndex: 0, endIndex: 0 };
  }
  const offset = (page - 1) * safeSize;
  const items = allItems.slice(offset, offset + safeSize);
  return {
    items,
    page,
    pageSize: safeSize,
    totalItems,
    totalPages,
    startIndex: offset + 1,
    endIndex: offset + items.length,
  };
}

export function fmtDurationMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return '—';
  const totalSec = ms / 1000;
  if (totalSec < 60) return `${totalSec.toFixed(1)}s`;
  const mins = Math.floor(totalSec / 60);
  const remSec = Math.round(totalSec % 60);
  if (mins < 60) return `${mins}m ${String(remSec).padStart(2, '0')}s`;
  const hrs = Math.floor(mins / 60);
  const remMin = mins % 60;
  return `${hrs}h ${String(remMin).padStart(2, '0')}m`;
}

export function fmtSignedDurationMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return '—';
  const sec = ms / 1000;
  const sign = sec > 0.05 ? '+' : sec < -0.05 ? '−' : '';
  return `${sign}${Math.abs(sec).toFixed(1)}s`;
}

export function fmtShortDate(
  iso: string | null | undefined,
  localeFormat = 'en-GB',
  timeZone?: string,
): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  try {
    return new Intl.DateTimeFormat(localeFormat, {
      day: 'numeric',
      month: 'short',
      ...(timeZone ? { timeZone } : {}),
    }).format(d);
  } catch {
    return iso.slice(5, 10);
  }
}

export function fmtShortDateTime(
  iso: string | null | undefined,
  localeFormat = 'en-GB',
  timeZone?: string,
): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat(localeFormat, {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      ...(timeZone ? { timeZone } : {}),
    }).format(d);
  } catch {
    return iso.slice(0, 16).replace('T', ' ');
  }
}

export function fmtRateSafe(rate: number | null | undefined): string {
  return formatRate(rate ?? null);
}

export function fmtDeltaSafe(pp: number | null | undefined): string {
  if (pp === null || pp === undefined || !Number.isFinite(pp)) return '—';
  return formatSignedPp(pp, 2);
}

export function fmtCount(n: number): string {
  return formatInt(n);
}

/** Serialize non-sensitive analytical context into hash query params (FR-07 / Round 2 UX 3). */
export function serializeContextParams(ctx: {
  scopeId: string;
  windowOpt: WindowOption;
  groupBy: string;
  anchorLaunchId: number | null;
  shared: SharedFilters;
  compareBaseId: number | null;
  compareCandId: number | null;
  failuresDefect?: string[];
}): Record<string, string> {
  const out: Record<string, string> = {};
  if (ctx.scopeId) out.scope = ctx.scopeId;
  if (ctx.windowOpt !== '14d') out.win = ctx.windowOpt;
  if (ctx.groupBy) out.group = ctx.groupBy;
  if (ctx.anchorLaunchId) out.anchor = String(ctx.anchorLaunchId);
  if (ctx.shared.q.trim()) out.q = ctx.shared.q.trim();
  const attrPairs: string[] = [];
  for (const [k, vals] of Object.entries(ctx.shared.attrs)) {
    for (const v of vals) attrPairs.push(`${k}=${v}`);
  }
  if (attrPairs.length > 0) out.f = attrPairs.join('|');
  if (ctx.failuresDefect && ctx.failuresDefect.length > 0) {
    out.defect = ctx.failuresDefect.join(',');
  }
  if (ctx.compareBaseId) out.base = String(ctx.compareBaseId);
  if (ctx.compareCandId) out.cand = String(ctx.compareCandId);
  return out;
}

const DEFECT_PARAM_ALIASES: Record<string, string> = {
  ti: 'TO_INVESTIGATE',
  to_investigate: 'TO_INVESTIGATE',
  pb: 'PRODUCT_BUG',
  product_bug: 'PRODUCT_BUG',
  ab: 'AUTOMATION_BUG',
  automation_bug: 'AUTOMATION_BUG',
  si: 'SYSTEM_ISSUE',
  system_issue: 'SYSTEM_ISSUE',
  nd: 'NO_DEFECT',
  no_defect: 'NO_DEFECT',
};

/** Parses `defect` URL query parameter into canonical defect typeRef/locator keys (UX 3). */
export function parseDefectParam(raw: string | null | undefined): string[] {
  if (!raw) return [];
  const out: string[] = [];
  for (const token of raw.split(',')) {
    const trimmed = token.trim();
    if (!trimmed) continue;
    const normalized = DEFECT_PARAM_ALIASES[trimmed.toLowerCase()] ?? trimmed;
    if (!out.includes(normalized)) out.push(normalized);
  }
  return out;
}

/**
 * Resolves symbolic defect typeRef keys (such as `TO_INVESTIGATE`) to concrete project subtype
 * locators once `overview.defectSubtypes` is loaded, keeping the symbolic key as fallback if
 * subtypes are absent.
 */
export function resolveDefectFiltersForOverview(
  defectKeys: readonly string[],
  defectSubtypes: Record<string, { locator: string; typeRef: string }> | null | undefined,
): string[] {
  if (defectKeys.length === 0) return [];
  const subtypes = defectSubtypes ? Object.values(defectSubtypes) : [];
  const out: string[] = [];
  for (const key of defectKeys) {
    const matchingLocators = subtypes.filter((s) => s.typeRef === key).map((s) => s.locator);
    if (matchingLocators.length > 0) {
      for (const loc of matchingLocators) {
        if (!out.includes(loc)) out.push(loc);
      }
    } else if (!out.includes(key)) {
      out.push(key);
    }
  }
  return out;
}

export interface UnavailableAnchorInfo {
  requestedId: number;
  reason: 'not_found' | 'wrong_scope' | 'not_qualified';
  actualScopeId?: string;
  actualScopeLabel?: string;
  launchStatus?: string;
  diagnosticLaunch?: ProjectLaunchSummary;
}

/**
 * Validates an explicitly requested `anchor` launch ID against the live overview and active scope.
 * Never silently substitutes another run when an explicit target launch is unavailable (UX 3).
 */
export function validateRequestedAnchor(params: {
  requestedAnchorId: number | null;
  activeScopeId: string;
  launches: readonly ProjectLaunchSummary[];
  scopes: ReadonlyArray<{ id: string; label: string }>;
}): { validLaunch: ProjectLaunchSummary | null; unavailable: UnavailableAnchorInfo | null } {
  const { requestedAnchorId, activeScopeId, launches, scopes } = params;
  if (requestedAnchorId === null) {
    return { validLaunch: null, unavailable: null };
  }
  const inScopeQualified = launches.find(
    (l) => l.launchId === requestedAnchorId && l.qualified && matchesScope(l, activeScopeId),
  );
  if (inScopeQualified) {
    return { validLaunch: inScopeQualified, unavailable: null };
  }
  const anyHit = launches.find((l) => l.launchId === requestedAnchorId);
  if (!anyHit) {
    return {
      validLaunch: null,
      unavailable: { requestedId: requestedAnchorId, reason: 'not_found' },
    };
  }
  if (!matchesScope(anyHit, activeScopeId)) {
    const scopeLabel = scopes.find((s) => s.id === anyHit.scopeId)?.label ?? anyHit.scopeId;
    return {
      validLaunch: null,
      unavailable: {
        requestedId: requestedAnchorId,
        reason: 'wrong_scope',
        actualScopeId: anyHit.scopeId,
        actualScopeLabel: scopeLabel,
      },
    };
  }
  return {
    validLaunch: null,
    unavailable: {
      requestedId: requestedAnchorId,
      reason: 'not_qualified',
      launchStatus: anyHit.status,
      diagnosticLaunch: anyHit,
    },
  };
}

export function parseSharedFromParams(params: URLSearchParams): SharedFilters {
  const attrs: Record<string, string[]> = {};
  const raw = params.get('f');
  if (raw) {
    for (const part of raw.split('|')) {
      const idx = part.indexOf('=');
      if (idx <= 0) continue;
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      if (!k || !v) continue;
      const arr = attrs[k] ?? [];
      if (!arr.includes(v)) arr.push(v);
      attrs[k] = arr;
    }
  }
  return { attrs, q: params.get('q') ?? '' };
}
