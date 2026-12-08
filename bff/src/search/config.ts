/**
 * Runtime configuration and strict fail-closed feature flag parsing for V3 Cross-Launch Search.
 *
 * Safety defaults (CONCURRENCY_AND_ROLLOUT_V3.md §6, Stop Point 2):
 * - `ENABLE_CROSS_LAUNCH_SEARCH` defaults to `false`.
 * - `SEARCH_ALLOWED_PROJECTS` defaults to `""` (strict fail-closed = 0 projects enabled even if flag is true).
 *   Requires explicit CSV of exact case-sensitive project slugs OR explicit `"*"`.
 * - `SEARCH_MAX_CONCURRENT` defaults to `1`; values `> 1` fail startup unless
 *   `SEARCH_ALLOW_UNVERIFIED_CONCURRENCY=true` is explicitly set.
 * - `SEARCH_ANCHOR_POSTCHECK` defaults to `true` (Decision 3e).
 * - `SEARCH_UPSTREAM_TIMEOUT_MS` defaults to `10_000` (independent of legacy `RP_TIMEOUT_MS=8000`).
 * - `SEARCH_TOTAL_DEADLINE_MS` defaults to `12_000`.
 */
import type { SearchAnchorFilterConfig } from '../config';

const SAFE_PROJECT_RE = /^[a-zA-Z0-9_.-]+$/;

export interface ParsedAllowedProjects {
  mode: 'none' | 'all' | 'list';
  projects: Set<string>;
}

export interface SearchConfig {
  enabled: boolean;
  allowedProjectsRaw: string;
  allowedProjects: ParsedAllowedProjects;
  coordinationMode: string;
  maxConcurrent: number;
  allowUnverifiedConcurrency: boolean;
  retryAfterSeconds: number;
  upstreamTimeoutMs: number;
  totalDeadlineMs: number;
  abortDrainHoldMs: number;
  abortDrainHoldHeavyMs: number;
  maxLaunches: number;
  maxEstimatedItems: number;
  anchorHorizonLimit: number;
  maxUpstreamUrlBytes: number;
  pathDMaxLaunches: number;
  maxScanPages: number;
  maxScanRows: number;
  pathDMaxUpstreamCalls: number;
  pathDMaxScanRows: number;
  anchorFilterName: string;
  anchorPostCheck: boolean;
  facetsEnabled: boolean;
  facetsCacheTtlMs: number;
  subtypesCacheTtlMs: number;
  sessionTtlMs: number;
  sessionHardTtlMs: number;
  maxSessions: number;
  maxPathDSessions: number;
  maxSessionsPerViewer: number;
  expectedAnchorFilters: Record<string, SearchAnchorFilterConfig>;
}

export interface SearchConfigInput {
  enabled?: boolean;
  allowedProjects?: string;
  coordinationMode?: string;
  maxConcurrent?: number;
  allowUnverifiedConcurrency?: boolean;
  retryAfterSeconds?: number;
  upstreamTimeoutMs?: number;
  totalDeadlineMs?: number;
  abortDrainHoldMs?: number;
  abortDrainHoldHeavyMs?: number;
  maxLaunches?: number;
  maxEstimatedItems?: number;
  anchorHorizonLimit?: number;
  maxUpstreamUrlBytes?: number;
  pathDMaxLaunches?: number;
  maxScanPages?: number;
  maxScanRows?: number;
  pathDMaxUpstreamCalls?: number;
  pathDMaxScanRows?: number;
  anchorFilterName?: string;
  anchorPostCheck?: boolean;
  facetsEnabled?: boolean;
  facetsCacheTtlMs?: number;
  subtypesCacheTtlMs?: number;
  sessionTtlMs?: number;
  sessionHardTtlMs?: number;
  maxSessions?: number;
  maxPathDSessions?: number;
  maxSessionsPerViewer?: number;
  expectedAnchorFilters?: Record<string, SearchAnchorFilterConfig>;
  expectedAnchorProjectsCsv?: string;
}

/**
 * Parses `SEARCH_ALLOWED_PROJECTS` strictly fail-closed:
 * - Empty / whitespace-only -> `mode: 'none'` (0 projects permitted!).
 * - Exact `"*"` -> `mode: 'all'`.
 * - Comma-separated exact case-sensitive project slugs -> `mode: 'list'`.
 */
export function parseAllowedProjects(raw: string | undefined): ParsedAllowedProjects {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return { mode: 'none', projects: new Set() };
  if (trimmed === '*') return { mode: 'all', projects: new Set() };

  const set = new Set<string>();
  for (const part of trimmed.split(',')) {
    const slug = part.trim();
    if (!slug) continue;
    if (slug === '*') {
      throw new Error('SEARCH_ALLOWED_PROJECTS cannot mix "*" wildcard with explicit project slugs');
    }
    if (!SAFE_PROJECT_RE.test(slug)) {
      throw new Error(`SEARCH_ALLOWED_PROJECTS contains invalid project slug`);
    }
    set.add(slug);
  }
  if (set.size === 0) return { mode: 'none', projects: new Set() };
  return { mode: 'list', projects: set };
}

/**
 * Parses `SEARCH_EXPECTED_ANCHOR_PROJECTS` CSV (e.g. `"clearing,risk"` or `"clearing:42,risk"`).
 */
export function parseExpectedAnchorProjectsCsv(raw: string | undefined): Record<string, SearchAnchorFilterConfig> {
  const out: Record<string, SearchAnchorFilterConfig> = {};
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return out;
  for (const part of trimmed.split(',')) {
    const token = part.trim();
    if (!token) continue;
    const colon = token.indexOf(':');
    if (colon === -1) {
      if (!SAFE_PROJECT_RE.test(token)) {
        throw new Error('SEARCH_EXPECTED_ANCHOR_PROJECTS contains invalid project slug');
      }
      out[token] = { expected: true };
    } else {
      const slug = token.slice(0, colon).trim();
      const idStr = token.slice(colon + 1).trim();
      if (!SAFE_PROJECT_RE.test(slug) || !/^\d+$/.test(idStr)) {
        throw new Error('SEARCH_EXPECTED_ANCHOR_PROJECTS entry must be <project> or <project>:<positiveIntFilterId>');
      }
      const filterId = Number.parseInt(idStr, 10);
      if (!Number.isSafeInteger(filterId) || filterId <= 0) {
        throw new Error('SEARCH_EXPECTED_ANCHOR_PROJECTS filterId must be a positive integer');
      }
      out[slug] = { expected: true, filterId };
    }
  }
  return out;
}

function clampInt(value: number, min: number, max: number, label: string): number {
  if (!Number.isFinite(value)) throw new Error(`Invalid integer for ${label}`);
  const n = Math.floor(value);
  return Math.max(min, Math.min(max, n));
}

function readIntEnv(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const raw = env[name]?.trim();
  if (!raw) return fallback;
  if (!/^-?\d+$/.test(raw)) throw new Error(`Invalid integer for ${name}`);
  const n = Number.parseInt(raw, 10);
  if (!Number.isSafeInteger(n)) throw new Error(`Invalid integer for ${name}`);
  return n;
}

function readBoolEnv(env: NodeJS.ProcessEnv, name: string, fallback: boolean): boolean {
  const raw = env[name]?.trim().toLowerCase();
  if (!raw) return fallback;
  if (raw === 'true' || raw === '1') return true;
  if (raw === 'false' || raw === '0') return false;
  throw new Error(`Invalid boolean for ${name}`);
}

export function createSearchConfig(
  overrides: SearchConfigInput = {},
  configAnchorFilters?: Record<string, SearchAnchorFilterConfig>,
): SearchConfig {
  const maxConcurrent = overrides.maxConcurrent ?? 1;
  const allowUnverifiedConcurrency = Boolean(overrides.allowUnverifiedConcurrency);
  if (!Number.isInteger(maxConcurrent) || maxConcurrent < 1) {
    throw new Error('SEARCH_MAX_CONCURRENT must be an integer >= 1');
  }
  if (maxConcurrent > 1 && !allowUnverifiedConcurrency) {
    throw new Error(
      'SEARCH_MAX_CONCURRENT > 1 is blocked to protect PostgreSQL ingestion throughput; set SEARCH_ALLOW_UNVERIFIED_CONCURRENCY=true only after staging re-verification',
    );
  }

  const allowedProjectsRaw = overrides.allowedProjects ?? '';
  const allowedProjects = parseAllowedProjects(allowedProjectsRaw);

  const mergedAnchors: Record<string, SearchAnchorFilterConfig> = {};
  if (configAnchorFilters) {
    for (const [k, v] of Object.entries(configAnchorFilters)) {
      mergedAnchors[k] = { ...v };
    }
  }
  if (overrides.expectedAnchorProjectsCsv) {
    const fromCsv = parseExpectedAnchorProjectsCsv(overrides.expectedAnchorProjectsCsv);
    for (const [k, v] of Object.entries(fromCsv)) {
      mergedAnchors[k] = { ...mergedAnchors[k], ...v };
    }
  }
  if (overrides.expectedAnchorFilters) {
    for (const [k, v] of Object.entries(overrides.expectedAnchorFilters)) {
      mergedAnchors[k] = { ...mergedAnchors[k], ...v };
    }
  }

  const anchorFilterName = (overrides.anchorFilterName ?? 'qi-all-default-launches').trim();
  if (!anchorFilterName) {
    throw new Error('SEARCH_ANCHOR_FILTER_NAME must be non-empty');
  }

  const sessionTtlMs = clampInt(overrides.sessionTtlMs ?? 300_000, 1_000, 900_000, 'SEARCH_SESSION_TTL_MS');
  const sessionHardTtlMs = Math.max(
    sessionTtlMs,
    clampInt(overrides.sessionHardTtlMs ?? 900_000, 1_000, 3_600_000, 'SEARCH_SESSION_HARD_TTL_MS'),
  );

  return {
    enabled: Boolean(overrides.enabled),
    allowedProjectsRaw,
    allowedProjects,
    coordinationMode: (overrides.coordinationMode ?? 'single-pod').trim() || 'single-pod',
    maxConcurrent,
    allowUnverifiedConcurrency,
    retryAfterSeconds: clampInt(overrides.retryAfterSeconds ?? 2, 1, 60, 'SEARCH_RETRY_AFTER_SECONDS'),
    upstreamTimeoutMs: clampInt(overrides.upstreamTimeoutMs ?? 10_000, 200, 15_000, 'SEARCH_UPSTREAM_TIMEOUT_MS'),
    totalDeadlineMs: clampInt(overrides.totalDeadlineMs ?? 12_000, 500, 30_000, 'SEARCH_TOTAL_DEADLINE_MS'),
    abortDrainHoldMs: clampInt(overrides.abortDrainHoldMs ?? 3_000, 0, 15_000, 'SEARCH_ABORT_DRAIN_HOLD_MS'),
    abortDrainHoldHeavyMs: clampInt(
      overrides.abortDrainHoldHeavyMs ?? 8_000,
      0,
      15_000,
      'SEARCH_ABORT_DRAIN_HOLD_HEAVY_MS',
    ),
    maxLaunches: clampInt(overrides.maxLaunches ?? 200, 1, 200, 'SEARCH_MAX_LAUNCHES'),
    maxEstimatedItems: clampInt(overrides.maxEstimatedItems ?? 8_000, 500, 200_000, 'SEARCH_MAX_ESTIMATED_ITEMS'),
    anchorHorizonLimit: clampInt(overrides.anchorHorizonLimit ?? 2_000, 1, 100_000, 'SEARCH_ANCHOR_HORIZON_LIMIT'),
    maxUpstreamUrlBytes: clampInt(overrides.maxUpstreamUrlBytes ?? 4_096, 256, 8_000, 'SEARCH_MAX_UPSTREAM_URL_BYTES'),
    pathDMaxLaunches: clampInt(overrides.pathDMaxLaunches ?? 18, 1, 18, 'SEARCH_PATH_D_MAX_LAUNCHES'),
    maxScanPages: clampInt(overrides.maxScanPages ?? 5, 1, 10, 'SEARCH_MAX_SCAN_PAGES'),
    maxScanRows: clampInt(overrides.maxScanRows ?? 500, 50, 1_000, 'SEARCH_MAX_SCAN_ROWS'),
    pathDMaxUpstreamCalls: clampInt(overrides.pathDMaxUpstreamCalls ?? 36, 1, 36, 'SEARCH_PATH_D_MAX_CALLS'),
    pathDMaxScanRows: clampInt(overrides.pathDMaxScanRows ?? 1_800, 50, 1_800, 'SEARCH_PATH_D_MAX_ROWS'),
    anchorFilterName,
    anchorPostCheck: overrides.anchorPostCheck ?? true,
    facetsEnabled: overrides.facetsEnabled ?? true,
    facetsCacheTtlMs: clampInt(overrides.facetsCacheTtlMs ?? 60_000, 0, 300_000, 'SEARCH_FACETS_CACHE_TTL_MS'),
    subtypesCacheTtlMs: clampInt(overrides.subtypesCacheTtlMs ?? 30_000, 0, 300_000, 'PROJECT_CACHE_TTL_MS'),
    sessionTtlMs,
    sessionHardTtlMs,
    maxSessions: clampInt(overrides.maxSessions ?? 128, 1, 1_024, 'SEARCH_MAX_SESSIONS'),
    maxPathDSessions: clampInt(overrides.maxPathDSessions ?? 20, 1, 128, 'SEARCH_MAX_PATH_D_SESSIONS'),
    maxSessionsPerViewer: clampInt(overrides.maxSessionsPerViewer ?? 8, 1, 64, 'SEARCH_MAX_SESSIONS_PER_VIEWER'),
    expectedAnchorFilters: mergedAnchors,
  };
}

export function loadSearchConfigFromEnv(
  env: NodeJS.ProcessEnv,
  configAnchorFilters?: Record<string, SearchAnchorFilterConfig>,
): SearchConfig {
  return createSearchConfig(
    {
      enabled: readBoolEnv(env, 'ENABLE_CROSS_LAUNCH_SEARCH', false),
      allowedProjects: env.SEARCH_ALLOWED_PROJECTS ?? '',
      coordinationMode: env.SEARCH_COORDINATION_MODE ?? 'single-pod',
      maxConcurrent: readIntEnv(env, 'SEARCH_MAX_CONCURRENT', 1),
      allowUnverifiedConcurrency: readBoolEnv(env, 'SEARCH_ALLOW_UNVERIFIED_CONCURRENCY', false),
      retryAfterSeconds: readIntEnv(env, 'SEARCH_RETRY_AFTER_SECONDS', 2),
      upstreamTimeoutMs: readIntEnv(env, 'SEARCH_UPSTREAM_TIMEOUT_MS', 10_000),
      totalDeadlineMs: readIntEnv(env, 'SEARCH_TOTAL_DEADLINE_MS', 12_000),
      abortDrainHoldMs: readIntEnv(env, 'SEARCH_ABORT_DRAIN_HOLD_MS', 3_000),
      abortDrainHoldHeavyMs: readIntEnv(env, 'SEARCH_ABORT_DRAIN_HOLD_HEAVY_MS', 8_000),
      maxLaunches: readIntEnv(env, 'SEARCH_MAX_LAUNCHES', 200),
      maxEstimatedItems: readIntEnv(env, 'SEARCH_MAX_ESTIMATED_ITEMS', 8_000),
      anchorHorizonLimit: readIntEnv(env, 'SEARCH_ANCHOR_HORIZON_LIMIT', 2_000),
      maxUpstreamUrlBytes: readIntEnv(env, 'SEARCH_MAX_UPSTREAM_URL_BYTES', 4_096),
      pathDMaxLaunches: readIntEnv(env, 'SEARCH_PATH_D_MAX_LAUNCHES', 18),
      maxScanPages: readIntEnv(env, 'SEARCH_MAX_SCAN_PAGES', 5),
      maxScanRows: readIntEnv(env, 'SEARCH_MAX_SCAN_ROWS', 500),
      anchorFilterName: env.SEARCH_ANCHOR_FILTER_NAME ?? 'qi-all-default-launches',
      anchorPostCheck: readBoolEnv(env, 'SEARCH_ANCHOR_POSTCHECK', true),
      facetsEnabled: readBoolEnv(env, 'SEARCH_FACETS_ENABLED', true),
      sessionTtlMs: readIntEnv(env, 'SEARCH_SESSION_TTL_MS', 300_000),
      subtypesCacheTtlMs: readIntEnv(env, 'PROJECT_CACHE_TTL_MS', 30_000),
      expectedAnchorProjectsCsv: env.SEARCH_EXPECTED_ANCHOR_PROJECTS ?? '',
    },
    configAnchorFilters,
  );
}

/** Strict fail-closed check: returns `true` ONLY when master switch is ON AND project is explicitly permitted. */
export function isSearchEnabledForProject(cfg: SearchConfig, project: string): boolean {
  if (!cfg.enabled) return false;
  if (cfg.allowedProjects.mode === 'all') return true;
  if (cfg.allowedProjects.mode === 'list') return cfg.allowedProjects.projects.has(project);
  return false;
}
