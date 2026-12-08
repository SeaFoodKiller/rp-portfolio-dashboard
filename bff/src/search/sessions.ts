/**
 * Bounded opaque server-side continuation session store (Decision 3b; BACKEND_CONTRACT_V3.md §8.1).
 *
 * Security & memory invariants:
 * - Zero cross-request search RESULT cache in MVP — stores only cursor/pagination state
 *   and reclaimed unemitted lookahead rows for active multi-page browsing.
 * - Opaque tokens: `s1.<base64url(32 random bytes)>` (zero search terms, launch IDs, or tokens).
 * - Strict bounds: LRU cap `128` global, Path D sub-cap `20`, per-viewer cap `8`.
 * - Sliding TTL `300s` (5 min), hard absolute TTL `900s` (15 min).
 * - Bound immutably to `viewerLogin`, `effectiveGlobalRole`, `effectiveProjectRole`,
 *   `effectiveAuthScopeKey`, `project`, `normalizedCriteriaHash`, `executionMode`, `resolvedLaunchIds`.
 * - Wrong viewer or wrong project returns `410 search_session_expired` (no existence oracle).
 * - Role / `effectiveAuthScopeKey` change for same viewer+project deletes session and returns
 *   `409 session_permission_changed`.
 */
import { randomBytes } from 'node:crypto';
import type {
  ExecutionSearchItemDto,
  ExecutionSearchLaunchSummaryDto,
  ExecutionSearchMode,
  ExecutionSearchNavigationDto,
  FallbackReason,
  TruncationReason,
} from '../../../prototype/src/domain/searchTypes';
import type { AuthorizedProjectContext } from '../auth';
import { searchError } from './errors';
import type { NormalizedSearchCriteria } from './validation';

export interface LaunchSessionMeta {
  summary: ExecutionSearchLaunchSummaryDto;
  scopeId: string | null;
  qualified: boolean;
  diagnosticKind: 'interrupted' | 'adhoc' | 'excluded' | 'debug' | null;
  excludedReason: string | null;
  exclusionReason: ExecutionSearchNavigationDto['exclusionReason'];
  inOverviewWindow: boolean | null;
}

export interface StrategyASessionState {
  nextUpstreamPage: number;
  upstreamTotalPages: number | null;
  initialRawTotalElements: number | null;
  bufferedRows: ExecutionSearchItemDto[];
  allUpstreamExhausted: boolean;
  cumulativeDroppedCount: number;
  cumulativeEmittedCount: number;
  hadUnexpectedLeafDrop: boolean;
  driftDetected: boolean;
  upstreamUrlBytes: number;
}

export interface PathDLaunchCursor {
  launchId: number;
  nextUpstreamPage: number;
  upstreamTotalPages: number | null;
  upstreamTotalElements: number | null;
  hasExplicitTotal: boolean;
  exhausted: boolean;
  failed: boolean;
  failureCode: 'timeout' | 'not_found' | 'forbidden' | 'http_error' | null;
  buffer: ExecutionSearchItemDto[];
  bufferIndex: number;
  droppedByPostFilter: number;
}

export interface PathDSessionState {
  cursors: PathDLaunchCursor[];
  cumulativeDroppedCount: number;
  cumulativeEmittedCount: number;
  hadUnexpectedLeafDrop: boolean;
  driftDetected: boolean;
}

export interface SearchSession {
  token: string;
  createdAtMs: number;
  lastAccessedAtMs: number;
  expiresAtMs: number;
  hardExpiresAtMs: number;
  // Immutable authorization & scope bindings
  readonly viewerLogin: string;
  readonly effectiveGlobalRole: string;
  readonly effectiveProjectRole: string | null;
  readonly effectiveAuthScopeKey: string;
  readonly project: string;
  readonly normalizedCriteriaHash: string;
  readonly criteria: NormalizedSearchCriteria;
  readonly executionMode: ExecutionSearchMode;
  readonly fallbackReason: FallbackReason | null;
  readonly anchorFilterId: number | null;
  readonly resolvedLaunchIds: readonly number[];
  readonly launchMetaById: Map<number, LaunchSessionMeta>;
  readonly candidateLaunchCount: number;
  readonly coveredLaunchCount: number;
  readonly horizonExcludedCount: number;
  readonly horizonBoundaryTieAmbiguous: boolean;
  readonly urlTrimmedCount: number;
  readonly itemBudgetTrimmedCount?: number;
  readonly estimatedCoveredItems?: number;
  readonly baseTruncationReasons: readonly TruncationReason[];
  readonly seenKeys: Set<string>;
  // Mutable paging state
  currentPage: number;
  strategyA?: StrategyASessionState;
  pathD?: PathDSessionState;
}

export interface SearchSessionStoreOptions {
  slidingTtlMs?: number;
  hardTtlMs?: number;
  maxSessions?: number;
  maxPathDSessions?: number;
  maxSessionsPerViewer?: number;
}

export function generateOpaqueCursorToken(): string {
  return `s1.${randomBytes(32).toString('base64url')}`;
}

export class SearchSessionStore {
  private readonly slidingTtlMs: number;
  private readonly hardTtlMs: number;
  private readonly maxSessions: number;
  private readonly maxPathDSessions: number;
  private readonly maxSessionsPerViewer: number;
  /** Insertion-ordered Map used as LRU (oldest first, most recently used last). */
  private readonly sessions = new Map<string, SearchSession>();

  constructor(opts: SearchSessionStoreOptions = {}) {
    this.slidingTtlMs = Math.max(1_000, Math.floor(opts.slidingTtlMs ?? 300_000));
    this.hardTtlMs = Math.max(this.slidingTtlMs, Math.floor(opts.hardTtlMs ?? 900_000));
    this.maxSessions = Math.max(1, Math.floor(opts.maxSessions ?? 128));
    this.maxPathDSessions = Math.max(1, Math.floor(opts.maxPathDSessions ?? 20));
    this.maxSessionsPerViewer = Math.max(1, Math.floor(opts.maxSessionsPerViewer ?? 8));
  }

  private pruneExpired(nowMs: number): void {
    for (const [tok, s] of this.sessions.entries()) {
      if (nowMs >= s.expiresAtMs || nowMs >= s.hardExpiresAtMs) {
        this.sessions.delete(tok);
      }
    }
  }

  private evictOldestMatching(predicate: (s: SearchSession) => boolean): void {
    for (const [tok, s] of this.sessions.entries()) {
      if (predicate(s)) {
        this.sessions.delete(tok);
        return;
      }
    }
  }

  private enforceCapsForInsert(viewerLogin: string, mode: ExecutionSearchMode): void {
    // 1. Per-viewer cap (`8`)
    let viewerCount = 0;
    for (const s of this.sessions.values()) {
      if (s.viewerLogin === viewerLogin) viewerCount += 1;
    }
    while (viewerCount >= this.maxSessionsPerViewer) {
      this.evictOldestMatching((s) => s.viewerLogin === viewerLogin);
      viewerCount -= 1;
    }

    // 2. Path D sub-cap (`20`)
    if (mode === 'path_d_bounded') {
      let pathDCount = 0;
      for (const s of this.sessions.values()) {
        if (s.executionMode === 'path_d_bounded') pathDCount += 1;
      }
      while (pathDCount >= this.maxPathDSessions) {
        this.evictOldestMatching((s) => s.executionMode === 'path_d_bounded');
        pathDCount -= 1;
      }
    }

    // 3. Global LRU cap (`128`)
    while (this.sessions.size >= this.maxSessions) {
      const oldest = this.sessions.keys().next().value;
      if (oldest === undefined) break;
      this.sessions.delete(oldest);
    }
  }

  private computeExpiry(createdAtMs: number, nowMs: number): { expiresAtMs: number; hardExpiresAtMs: number } {
    const hardExpiresAtMs = createdAtMs + this.hardTtlMs;
    const expiresAtMs = Math.min(hardExpiresAtMs, nowMs + this.slidingTtlMs);
    return { expiresAtMs, hardExpiresAtMs };
  }

  /** Creates and registers a new continuation session, returning its freshly minted opaque token. */
  create(
    input: Omit<SearchSession, 'token' | 'createdAtMs' | 'lastAccessedAtMs' | 'expiresAtMs' | 'hardExpiresAtMs'>,
    nowMs: number,
  ): SearchSession {
    this.pruneExpired(nowMs);
    this.enforceCapsForInsert(input.viewerLogin, input.executionMode);

    let token = generateOpaqueCursorToken();
    while (this.sessions.has(token)) {
      token = generateOpaqueCursorToken();
    }
    const { expiresAtMs, hardExpiresAtMs } = this.computeExpiry(nowMs, nowMs);
    const session: SearchSession = {
      ...input,
      token,
      createdAtMs: nowMs,
      lastAccessedAtMs: nowMs,
      expiresAtMs,
      hardExpiresAtMs,
    };
    this.sessions.set(token, session);
    return session;
  }

  /**
   * Verifies ownership, expiry, role binding, and optional echoed criteria hash BEFORE acquiring the search slot.
   * Does not rotate/consume the token yet (so a `429 search_busy` keeps the cursor reusable!).
   */
  verifyForContinuation(
    token: string,
    auth: AuthorizedProjectContext,
    echoedCriteriaHash: string | null,
    nowMs: number,
  ): SearchSession {
    this.pruneExpired(nowMs);
    const session = this.sessions.get(token);
    if (!session) {
      throw searchError(
        410,
        'search_session_expired',
        'This search pagination session has expired or is no longer valid. Run the search again to start a fresh session.',
        { fields: ['cursor'], consistencyStatus: 'stale_refresh_required' },
      );
    }

    // Wrong viewer or wrong project -> 410 (avoid cross-user session-existence oracle!)
    if (session.viewerLogin !== auth.viewer.login || session.project !== auth.project) {
      throw searchError(
        410,
        'search_session_expired',
        'This search pagination session has expired or is no longer valid. Run the search again to start a fresh session.',
        { fields: ['cursor'], consistencyStatus: 'stale_refresh_required' },
      );
    }

    // Same viewer & project, but role or effectiveAuthScopeKey changed -> invalidate & 409!
    if (
      session.effectiveGlobalRole !== auth.userRole ||
      session.effectiveProjectRole !== auth.projectRole ||
      session.effectiveAuthScopeKey !== auth.effectiveAuthScopeKey
    ) {
      this.sessions.delete(token);
      throw searchError(
        409,
        'session_permission_changed',
        'Your project permissions changed since this search began. Re-run the search to continue under your current role.',
        { fields: ['cursor'], consistencyStatus: 'stale_refresh_required' },
      );
    }

    if (echoedCriteriaHash !== null && echoedCriteriaHash !== session.normalizedCriteriaHash) {
      throw searchError(
        400,
        'cursor_criteria_conflict',
        'Submitted filter parameters do not match the active pagination session cursor. Remove cursor to run a new search.',
        { fields: ['cursor'] },
      );
    }

    return session;
  }

  /**
   * Rotates token and refreshes sliding TTL (clamped to hard ceiling) after a successful continuation page,
   * touching LRU ordering.
   */
  rotateAndTouch(session: SearchSession, nowMs: number): string {
    this.sessions.delete(session.token);
    let nextToken = generateOpaqueCursorToken();
    while (this.sessions.has(nextToken)) {
      nextToken = generateOpaqueCursorToken();
    }
    const { expiresAtMs } = this.computeExpiry(session.createdAtMs, nowMs);
    session.token = nextToken;
    session.lastAccessedAtMs = nowMs;
    session.expiresAtMs = expiresAtMs;
    this.sessions.set(nextToken, session);
    return nextToken;
  }

  delete(token: string): void {
    this.sessions.delete(token);
  }

  /** Evicts all active sessions for a specific `(viewerLogin, project)` pair (e.g., on 403 revocation). */
  evictForViewerProject(viewerLogin: string, project: string): number {
    let removed = 0;
    for (const [tok, s] of this.sessions.entries()) {
      if (s.viewerLogin === viewerLogin && s.project === project) {
        this.sessions.delete(tok);
        removed += 1;
      }
    }
    return removed;
  }

  /** Diagnostic counts for tests and telemetry (zero sensitive data). */
  getStats(nowMs: number = Date.now()): { total: number; pathD: number } {
    this.pruneExpired(nowMs);
    let pathD = 0;
    for (const s of this.sessions.values()) {
      if (s.executionMode === 'path_d_bounded') pathD += 1;
    }
    return { total: this.sessions.size, pathD };
  }
}
