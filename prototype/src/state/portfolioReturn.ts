/**
 * Portfolio <-> Stream Detail <-> Project Quality navigation continuity helpers (Round 2 UX 3 & UX 4).
 *
 * - Builds direct deep links from Portfolio streams into Project Failures filtered to
 *   `To Investigate` (TI) for the exact project, reporting stream, and launch.
 * - Binds each Portfolio departure to a unique navigation id (`navId`) anchored on the browser's
 *   session history (`history.state`) and a bounded sessionStorage record map so that:
 *   1. Two-hop `Portfolio -> Stream detail -> Investigate` preserves the exact originating
 *      Portfolio hash, scroll position, and source control focus across BOTH the in-app
 *      `Portfolio` link and step-by-step Browser Back (even across `PortfolioApp` unmount/remount).
 *   2. Consumed or unrelated records are NEVER reused or re-armed — including when switching
 *      streams within the same project or opening a project/stream URL directly.
 */
import type { StreamSnapshot } from '../domain/types';
import { isIncompleteExecution } from '../components/triage';
import { projectHref } from './route';

export const PORTFOLIO_RETURN_STORAGE_KEY = 'qi.portfolioReturn.v1';

const MAX_RECORDS = 16;
const HISTORY_NAV_KEY = 'qiReturnNavId';
const HISTORY_ORIGIN_KEY = 'qiReturnOriginNavId';

export interface PortfolioReturnState {
  /** Unique token binding this record to the exact departure from Portfolio. */
  navId: string;
  /** Exact Portfolio hash (e.g. `#/?view=streams&env=UAT&sort=name`). */
  hash: string;
  /** Window vertical scroll offset when leaving Portfolio. */
  scrollY: number;
  /** DOM element id of the originating button/link to refocus on return. */
  originControlId: string | null;
  /** Project slug navigated into from Portfolio. */
  targetProject: string;
  /** Optional reporting stream id targeted when leaving Portfolio. */
  targetStreamId?: string | null;
  /** True once consumed upon returning to Portfolio; consumed records are never reused. */
  consumed: boolean;
  /** Mirrors `!consumed` while the record remains eligible for restoration. */
  pendingRestore: boolean;
}

export interface UninvestigatedFailuresTarget {
  project: string;
  streamId: string;
  launchId: number;
  count: number;
  href: string;
}

export interface HistoryAdapter {
  readonly state: unknown;
  replaceState: (data: unknown, unused: string, url?: string | URL | null) => void;
}

interface PendingHandoff {
  navId: string;
  expectedRoute: string;
}

interface PortfolioReturnStore {
  v: 2;
  records: Record<string, PortfolioReturnState>;
  order: string[];
  pendingHandoff: PendingHandoff | null;
  pendingReturnNavId: string | null;
}

export interface CapturePortfolioReturnOptions {
  targetStreamId?: string | null;
  targetHref?: string | null;
  hash?: string;
  scrollY?: number;
  activeElementId?: string | null;
  history?: HistoryAdapter | null;
}

export interface ResolvePortfolioReturnOptions {
  currentHash?: string;
  project?: string | null;
  storage?: Pick<Storage, 'getItem'> | null;
  history?: Pick<HistoryAdapter, 'state'> | null;
}

let navCounter = 0;

function nextNavId(): string {
  navCounter += 1;
  return `qi-nav-${Date.now().toString(36)}-${navCounter.toString(36)}`;
}

function getDefaultStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

function getDefaultHistory(): HistoryAdapter | null {
  try {
    return typeof window !== 'undefined' && window.history ? window.history : null;
  } catch {
    return null;
  }
}

function getCurrentHash(explicit?: string): string {
  if (typeof explicit === 'string') return explicit;
  return typeof window !== 'undefined' ? window.location.hash || '#/' : '#/';
}

function readHistoryKey(history: Pick<HistoryAdapter, 'state'> | null, key: string): string | null {
  if (!history) return null;
  try {
    const st = history.state;
    if (st && typeof st === 'object' && typeof (st as Record<string, unknown>)[key] === 'string') {
      const val = ((st as Record<string, unknown>)[key] as string).trim();
      return val || null;
    }
  } catch {
    // Ignore restricted history state access.
  }
  return null;
}

function writeHistoryPatch(
  history: HistoryAdapter | null,
  patch: Record<string, string | undefined>,
): void {
  if (!history) return;
  try {
    const base =
      history.state && typeof history.state === 'object' && !Array.isArray(history.state)
        ? { ...(history.state as Record<string, unknown>) }
        : {};
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined) delete base[k];
      else base[k] = v;
    }
    history.replaceState(base, '');
  } catch {
    // Restricted history environments degrade safely.
  }
}

function emptyStore(): PortfolioReturnStore {
  return {
    v: 2,
    records: {},
    order: [],
    pendingHandoff: null,
    pendingReturnNavId: null,
  };
}

function sanitizeRecord(raw: unknown): PortfolioReturnState | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<PortfolioReturnState>;
  if (typeof r.navId !== 'string' || !r.navId.trim() || typeof r.hash !== 'string') return null;
  const consumed = Boolean(r.consumed);
  return {
    navId: r.navId.trim(),
    hash: normalizePortfolioHash(r.hash),
    scrollY: typeof r.scrollY === 'number' && Number.isFinite(r.scrollY) ? Math.max(0, r.scrollY) : 0,
    originControlId: typeof r.originControlId === 'string' && r.originControlId ? r.originControlId : null,
    targetProject: typeof r.targetProject === 'string' ? r.targetProject : '',
    targetStreamId: typeof r.targetStreamId === 'string' && r.targetStreamId ? r.targetStreamId : null,
    consumed,
    pendingRestore: !consumed,
  };
}

function readStore(storage: Pick<Storage, 'getItem'> | null): PortfolioReturnStore {
  if (!storage) return emptyStore();
  try {
    const raw = storage.getItem(PORTFOLIO_RETURN_STORAGE_KEY);
    if (!raw) return emptyStore();
    const parsed = JSON.parse(raw) as Partial<PortfolioReturnStore>;
    if (!parsed || parsed.v !== 2 || !parsed.records || typeof parsed.records !== 'object') {
      // Drop legacy v1 or malformed payloads rather than resurrecting unbound/stale state.
      return emptyStore();
    }
    const records: Record<string, PortfolioReturnState> = {};
    const order: string[] = [];
    const rawOrder = Array.isArray(parsed.order) ? parsed.order : Object.keys(parsed.records);
    for (const id of rawOrder) {
      if (typeof id !== 'string') continue;
      const rec = sanitizeRecord(parsed.records[id]);
      if (rec && !records[rec.navId]) {
        records[rec.navId] = rec;
        order.push(rec.navId);
      }
    }
    const pendingHandoff =
      parsed.pendingHandoff &&
      typeof parsed.pendingHandoff.navId === 'string' &&
      typeof parsed.pendingHandoff.expectedRoute === 'string' &&
      records[parsed.pendingHandoff.navId] &&
      !records[parsed.pendingHandoff.navId].consumed
        ? {
            navId: parsed.pendingHandoff.navId,
            expectedRoute: parsed.pendingHandoff.expectedRoute,
          }
        : null;
    const pendingReturnNavId =
      typeof parsed.pendingReturnNavId === 'string' &&
      records[parsed.pendingReturnNavId] &&
      !records[parsed.pendingReturnNavId].consumed
        ? parsed.pendingReturnNavId
        : null;
    return { v: 2, records, order, pendingHandoff, pendingReturnNavId };
  } catch {
    return emptyStore();
  }
}

function writeStore(
  storage: Pick<Storage, 'setItem'> | null,
  store: PortfolioReturnStore,
): void {
  if (!storage) return;
  while (store.order.length > MAX_RECORDS) {
    const oldest = store.order.shift();
    if (oldest) delete store.records[oldest];
  }
  try {
    storage.setItem(PORTFOLIO_RETURN_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Restricted storage mode: degrade gracefully.
  }
}

interface ParsedDestination {
  kind: 'stream' | 'project' | 'other';
  project: string;
  streamId: string | null;
  mode: string | null;
  scope: string | null;
}

function parseDestinationRoute(rawHash: string | null | undefined): ParsedDestination {
  const cleaned = (rawHash ?? '').trim().replace(/^#/, '');
  const [pathPart, query = ''] = cleaned.split('?');
  const parts = pathPart
    .split('/')
    .filter(Boolean)
    .map((seg) => {
      try {
        return decodeURIComponent(seg);
      } catch {
        return seg;
      }
    });
  const params = new URLSearchParams(query);
  if (parts[0] === 'p' && parts[1]) {
    return {
      kind: 'stream',
      project: parts[1],
      streamId: parts[2] ?? null,
      mode: null,
      scope: null,
    };
  }
  if (parts[0] === 'project' && parts[1]) {
    return {
      kind: 'project',
      project: parts[1],
      streamId: null,
      mode: parts[2] ?? 'overview',
      scope: params.get('scope') || null,
    };
  }
  return { kind: 'other', project: '', streamId: null, mode: null, scope: null };
}

function destinationMatches(expectedRaw: string, actualRaw: string): boolean {
  const exp = parseDestinationRoute(expectedRaw);
  const act = parseDestinationRoute(actualRaw);
  if (exp.kind === 'other' || exp.kind !== act.kind) return false;
  if (exp.project !== act.project) return false;
  if (exp.kind === 'stream') {
    return !exp.streamId || !act.streamId || exp.streamId === act.streamId;
  }
  // Project route: match project and (when present in both) stream scope.
  if (exp.scope && act.scope && exp.scope !== act.scope) return false;
  return true;
}

/**
 * Returns false for modified clicks (Cmd/Ctrl/Shift/Alt or non-primary mouse button) that open a
 * new tab/window rather than navigating the current tab.
 */
export function shouldCaptureNavigationClick(ev?: {
  metaKey?: boolean;
  ctrlKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
  button?: number;
}): boolean {
  if (!ev) return true;
  if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return false;
  if (typeof ev.button === 'number' && ev.button !== 0) return false;
  return true;
}

export function normalizePortfolioHash(raw: string | null | undefined): string {
  const h = (raw ?? '').trim();
  if (!h || h === '#' || h === '#/') return '#/';
  if (!h.startsWith('#/')) return '#/';
  // Reject project or stream routes (`#/project/...`, `#/p/...`, `#/stream/...`).
  if (/^#\/(?:project|stream|p)(?:\/|\?|$)/i.test(h)) return '#/';
  return h;
}

/**
 * Returns the exact direct Failures deep-link target for a stream with uninvestigated (TI) failures
 * on its latest valid completed run, or `null` when unavailable/incomplete/zero TI.
 */
export function uninvestigatedFailuresTarget(s: StreamSnapshot): UninvestigatedFailuresTarget | null {
  if (s.availability !== 'ok' || !s.latest) return null;
  if (isIncompleteExecution(s.latest)) return null;
  const tiCount = s.latest.defects.to_investigate;
  if (s.latest.counts.failed <= 0 || tiCount <= 0) return null;
  const launchId = s.latest.launchId;
  if (!Number.isFinite(launchId) || launchId <= 0) return null;
  return {
    project: s.config.project,
    streamId: s.config.id,
    launchId,
    count: tiCount,
    href: projectHref(s.config.project, 'failures', {
      scope: `stream:${s.config.id}`,
      anchor: String(launchId),
      defect: 'TO_INVESTIGATE',
    }),
  };
}

/**
 * Captures the current Portfolio view/filters hash, scroll position, and originating control id
 * right before navigating from Portfolio into Stream Detail or Project Quality.
 *
 * Stamps the current Overview history entry (`qiReturnOriginNavId`) so Browser Back restores this
 * exact snapshot, and arms a one-shot `pendingHandoff` so the destination entry binds `qiReturnNavId`.
 */
export function capturePortfolioReturnState(
  targetProject: string,
  originControlId?: string | null,
  storage: Pick<Storage, 'getItem' | 'setItem'> | null = getDefaultStorage(),
  options?: CapturePortfolioReturnOptions,
): PortfolioReturnState {
  const rawHash = options?.hash ?? getCurrentHash();
  const hash = normalizePortfolioHash(rawHash);
  const rawScroll = options?.scrollY ?? (typeof window !== 'undefined' ? window.scrollY : 0);
  const scrollY = Number.isFinite(rawScroll) && rawScroll >= 0 ? Math.round(rawScroll) : 0;
  const activeId =
    originControlId ??
    options?.activeElementId ??
    (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement && document.activeElement.id
      ? document.activeElement.id
      : null);

  const navId = nextNavId();
  const state: PortfolioReturnState = {
    navId,
    hash,
    scrollY,
    originControlId: activeId || null,
    targetProject,
    targetStreamId: options?.targetStreamId ?? null,
    consumed: false,
    pendingRestore: true,
  };

  const store = readStore(storage);
  store.records[navId] = state;
  store.order = [...store.order.filter((id) => id !== navId), navId];
  store.pendingReturnNavId = null;

  const expectedRoute =
    options?.targetHref ??
    (options?.targetStreamId
      ? projectHref(targetProject, 'overview', { scope: `stream:${options.targetStreamId}` })
      : projectHref(targetProject, 'overview'));
  store.pendingHandoff = { navId, expectedRoute };

  writeStore(storage, store);

  const history = options?.history !== undefined ? options.history : getDefaultHistory();
  writeHistoryPatch(history, { [HISTORY_ORIGIN_KEY]: navId });

  return state;
}

/**
 * Propagates an already-bound, unconsumed Portfolio return record across an intermediate hop
 * (e.g. `StreamView -> ProjectApp` via Investigate, or switching stream tabs inside `StreamView`).
 *
 * Does NOTHING when the current route has no active, unconsumed Portfolio return binding —
 * guaranteeing stale or consumed records from prior navigations are never resurrected.
 */
export function propagatePortfolioReturnNavigation(
  targetHref: string,
  opts?: {
    navId?: string | null;
    currentHash?: string;
    project?: string | null;
    storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
    history?: Pick<HistoryAdapter, 'state'> | null;
  },
): PortfolioReturnState | null {
  const storage = opts?.storage !== undefined ? opts.storage : getDefaultStorage();
  const history = opts?.history !== undefined ? opts.history : getDefaultHistory();
  const store = readStore(storage);

  let active: PortfolioReturnState | null = null;
  if (opts?.navId) {
    const candidate = store.records[opts.navId];
    if (candidate && !candidate.consumed) active = candidate;
  } else {
    active = resolveActiveRecord(store, getCurrentHash(opts?.currentHash), opts?.project ?? null, history);
  }

  if (!active || active.consumed) {
    // Ensure no stale pending handoff leaks onto the upcoming destination.
    if (store.pendingHandoff) {
      store.pendingHandoff = null;
      writeStore(storage, store);
    }
    return null;
  }

  store.pendingHandoff = { navId: active.navId, expectedRoute: targetHref };
  store.pendingReturnNavId = null;
  writeStore(storage, store);
  return active;
}

function resolveActiveRecord(
  store: PortfolioReturnStore,
  currentHash: string,
  project: string | null,
  history: Pick<HistoryAdapter, 'state'> | null,
): PortfolioReturnState | null {
  const dest = parseDestinationRoute(currentHash);
  const effectiveProject = project || dest.project || null;

  // 1. Prefer the exact `navId` bound onto the current browser history entry.
  const boundNavId = readHistoryKey(history, HISTORY_NAV_KEY);
  if (boundNavId) {
    const rec = store.records[boundNavId];
    if (!rec || rec.consumed) return null;
    if (effectiveProject && rec.targetProject && rec.targetProject !== effectiveProject) return null;
    return rec;
  }

  // 2. Before `bindCurrentRoutePortfolioReturn` runs on initial render, accept a matching one-shot handoff.
  const handoff = store.pendingHandoff;
  if (handoff && destinationMatches(handoff.expectedRoute, currentHash)) {
    const rec = store.records[handoff.navId];
    if (!rec || rec.consumed) return null;
    if (effectiveProject && rec.targetProject && rec.targetProject !== effectiveProject) return null;
    return rec;
  }

  return null;
}

/**
 * Promotes a matching one-shot `pendingHandoff` onto the current history entry (`history.state`)
 * when StreamView or ProjectApp mounts/navigates, then clears `pendingHandoff`.
 */
export function bindCurrentRoutePortfolioReturn(
  currentHash?: string,
  project?: string | null,
  storage: Pick<Storage, 'getItem' | 'setItem'> | null = getDefaultStorage(),
  history: HistoryAdapter | null = getDefaultHistory(),
): PortfolioReturnState | null {
  const hash = getCurrentHash(currentHash);
  const store = readStore(storage);
  const boundNavId = readHistoryKey(history, HISTORY_NAV_KEY);
  const dest = parseDestinationRoute(hash);
  const effectiveProject = project || dest.project || null;

  if (boundNavId) {
    const rec = store.records[boundNavId];
    if (!rec || rec.consumed || (effectiveProject && rec.targetProject && rec.targetProject !== effectiveProject)) {
      return null;
    }
    return rec;
  }

  const handoff = store.pendingHandoff;
  if (!handoff) return null;

  if (destinationMatches(handoff.expectedRoute, hash)) {
    const rec = store.records[handoff.navId];
    store.pendingHandoff = null;
    writeStore(storage, store);
    if (!rec || rec.consumed) return null;
    if (effectiveProject && rec.targetProject && rec.targetProject !== effectiveProject) return null;
    writeHistoryPatch(history, { [HISTORY_NAV_KEY]: rec.navId });
    return rec;
  }

  return null;
}

/**
 * Resolves the active, unconsumed Portfolio return record bound to the current navigation
 * (StreamView or ProjectApp), or `null` when none applies (clean start, direct URL, consumed, or
 * unrelated project/stream navigation).
 */
export function getActivePortfolioReturn(
  opts?: ResolvePortfolioReturnOptions,
): PortfolioReturnState | null {
  const storage = opts?.storage !== undefined ? opts.storage : getDefaultStorage();
  const history = opts?.history !== undefined ? opts.history : getDefaultHistory();
  const store = readStore(storage);
  return resolveActiveRecord(store, getCurrentHash(opts?.currentHash), opts?.project ?? null, history);
}

/**
 * Returns the saved Portfolio hash for the in-app Portfolio breadcrumb link (`ProjectChrome`,
 * `ProjectApp`, `StreamView`), falling back cleanly to `#/` when no active unconsumed return
 * record is bound to the current navigation.
 */
export function getPortfolioReturnHref(opts?: ResolvePortfolioReturnOptions): string {
  const active = getActivePortfolioReturn(opts);
  return active ? active.hash : '#/';
}

/**
 * Arms a one-shot explicit return restore when clicking an in-app `Portfolio` link (in
 * `ProjectChrome`, `ProjectApp`, or `StreamView`). Strictly refuses to re-arm consumed or
 * unrelated records.
 */
export function armPortfolioReturnRestore(
  opts?: ResolvePortfolioReturnOptions & {
    navId?: string | null;
    storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
  },
): string {
  const storage = opts?.storage !== undefined ? opts.storage : getDefaultStorage();
  const history = opts?.history !== undefined ? opts.history : getDefaultHistory();
  const store = readStore(storage);

  let active: PortfolioReturnState | null = null;
  if (opts?.navId) {
    const candidate = store.records[opts.navId];
    if (candidate && !candidate.consumed) active = candidate;
  } else {
    active = resolveActiveRecord(store, getCurrentHash(opts?.currentHash), opts?.project ?? null, history);
  }

  if (!active || active.consumed) {
    if (store.pendingReturnNavId) {
      store.pendingReturnNavId = null;
      writeStore(storage, store);
    }
    return '#/';
  }

  store.pendingReturnNavId = active.navId;
  writeStore(storage, store);
  return active.hash;
}

function findRestorableOverviewRecord(
  store: PortfolioReturnStore,
  currentHash: string,
  history: Pick<HistoryAdapter, 'state'> | null,
): { record: PortfolioReturnState; source: 'link' | 'history' } | null {
  const normalized = normalizePortfolioHash(currentHash);

  // 1. Explicit in-app `Portfolio` breadcrumb click.
  if (store.pendingReturnNavId) {
    const rec = store.records[store.pendingReturnNavId];
    if (rec && !rec.consumed && rec.hash === normalized) {
      return { record: rec, source: 'link' };
    }
  }

  // 2. Browser Back returning to the exact originating Overview history entry.
  const originNavId = readHistoryKey(history, HISTORY_ORIGIN_KEY);
  if (originNavId) {
    const rec = store.records[originNavId];
    if (rec && !rec.consumed && rec.hash === normalized) {
      return { record: rec, source: 'history' };
    }
  }

  return null;
}

/**
 * Non-destructively peeks whether the current Portfolio overview mount has a pending return
 * restore (used by `OverviewView` to prevent `ProjectPanel` from stealing focus on return).
 */
export function peekPendingPortfolioReturnRestore(
  currentHash?: string,
  storage: Pick<Storage, 'getItem'> | null = getDefaultStorage(),
  history: Pick<HistoryAdapter, 'state'> | null = getDefaultHistory(),
): PortfolioReturnState | null {
  const store = readStore(storage);
  return findRestorableOverviewRecord(store, getCurrentHash(currentHash), history)?.record ?? null;
}

/**
 * Consumes a pending Portfolio return snapshot when `OverviewView` renders on the matching hash
 * (via either in-app `Portfolio` click or Browser Back). Marks the record permanently consumed so
 * it can never be reused or re-armed by subsequent unrelated navigations.
 */
export function consumePortfolioReturnRestore(
  currentHash: string,
  storage: Pick<Storage, 'getItem' | 'setItem'> | null = getDefaultStorage(),
  history: HistoryAdapter | null = getDefaultHistory(),
): PortfolioReturnState | null {
  const store = readStore(storage);
  const match = findRestorableOverviewRecord(store, currentHash, history);
  let dirty = false;

  // Entering Overview clears any dangling one-shot handoff from an aborted departure.
  if (store.pendingHandoff) {
    store.pendingHandoff = null;
    dirty = true;
  }

  if (!match) {
    // Clear mismatched explicit return pointer so it cannot fire later by accident.
    if (store.pendingReturnNavId) {
      store.pendingReturnNavId = null;
      dirty = true;
    }
    if (dirty) writeStore(storage, store);
    return null;
  }

  const restored: PortfolioReturnState = { ...match.record };
  store.records[restored.navId] = {
    ...restored,
    consumed: true,
    pendingRestore: false,
  };
  store.pendingReturnNavId = null;
  writeStore(storage, store);

  // Strip the consumed origin marker from this Overview history entry.
  if (readHistoryKey(history, HISTORY_ORIGIN_KEY) === restored.navId) {
    writeHistoryPatch(history, { [HISTORY_ORIGIN_KEY]: undefined });
  }

  return restored;
}

export function clearPortfolioReturnState(
  storage: Pick<Storage, 'removeItem'> | null = getDefaultStorage(),
): void {
  if (!storage) return;
  try {
    storage.removeItem(PORTFOLIO_RETURN_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}
