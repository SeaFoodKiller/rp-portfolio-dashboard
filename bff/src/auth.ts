/**
 * Viewer authentication & authorization gate.
 *
 * Security invariants:
 * - Rechecks membership via `GET /api/users` on EVERY request (never caches raw Bearer tokens).
 * - Fails closed when membership cannot be verified.
 * - Intersects `assignedProjects` with configured portfolio projects explicitly — for
 *   administrators too by default (unless `adminSeeAll` is explicitly enabled).
 * - For single-project Quality Intelligence requests (`authorizeProjectViewer`), verifies
 *   explicitly that `project` is in `assignedProjects` (fails closed with 403 otherwise).
 * - Computes an opaque SHA-256 authorization context key (`authScopeKey`) from login +
 *   sorted authorized projects (never from the raw token) for viewer-scoped cache isolation.
 */
import { createHash } from 'node:crypto';
import type { StreamConfig, Viewer } from '../../prototype/src/domain/types';
import type { PortfolioConfig } from './config';
import { ReportPortalClient, RpUpstreamError } from './rpClient';

export interface AuthorizedContext {
  viewer: Viewer;
  /** Configured projects the viewer is authorized to read. */
  visibleProjects: string[];
  /** Non-secret scope key isolating cached snapshots to this viewer's exact authorization set. */
  authScopeKey: string;
}

export interface AuthorizedProjectContext {
  viewer: {
    login: string;
    displayName: string;
    assignedProjects: string[];
    governedProjects: string[];
  };
  project: string;
  /** Normalized uppercase ReportPortal global user role (e.g. 'USER' | 'ADMINISTRATOR'). */
  userRole: string;
  /** Normalized uppercase ReportPortal project role (e.g. 'OPERATOR' | 'CUSTOMER' | 'MEMBER' | 'PROJECT_MANAGER'), or null if unassigned (e.g. adminSeeAll). */
  projectRole: string | null;
  configuredStreams: StreamConfig[];
  /** Legacy 24-hex scope key preserved for existing Dashboard cache callers. */
  authScopeKey: string;
  /** Role-aware 32-hex SHA-256 scope key isolating sessions/caches across role changes (V3 §9.1). */
  effectiveAuthScopeKey: string;
}

export function extractBearerToken(authHeader: string | undefined): string | null {
  if (!authHeader) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(authHeader.trim());
  return match ? match[1] : null;
}

export async function authorizeViewer(
  client: ReportPortalClient,
  config: PortfolioConfig,
  token: string,
  opts: { adminSeeAll?: boolean; signal?: AbortSignal } = {},
): Promise<AuthorizedContext> {
  const user = await client.getCurrentUser(token, opts.signal);
  const assigned = new Set(Object.keys(user.assignedProjects ?? {}));
  const configuredProjects = [...new Set(config.streams.map((s) => s.project))];

  const isAdmin = user.userRole === 'ADMINISTRATOR';
  const visibleProjects =
    isAdmin && opts.adminSeeAll
      ? [...configuredProjects].sort()
      : configuredProjects.filter((p) => assigned.has(p)).sort();

  const authScopeKey = createHash('sha256')
    .update(JSON.stringify({ login: user.userId, projects: visibleProjects }))
    .digest('hex')
    .slice(0, 24);

  const viewer: Viewer = {
    login: user.userId,
    displayName: (user.fullName && user.fullName.trim()) || user.userId,
    projects: visibleProjects,
    department: config.department,
  };

  return { viewer, visibleProjects, authScopeKey };
}

/**
 * Single-project authorization gate for Project Quality Intelligence.
 * Active project from iframe hash or URL is navigation state only — never authorization proof.
 */
export async function authorizeProjectViewer(
  client: ReportPortalClient,
  config: PortfolioConfig,
  token: string,
  project: string,
  opts: {
    adminSeeAll?: boolean;
    signal?: AbortSignal;
    timeoutOverrideMs?: number;
    onForbidden?: (login: string) => void;
  } = {},
): Promise<AuthorizedProjectContext> {
  if (!/^[a-zA-Z0-9_.-]+$/.test(project)) {
    throw new RpUpstreamError('http', 400, 'Invalid project identifier');
  }
  const user = await client.getCurrentUser(token, opts.signal, opts.timeoutOverrideMs);
  const assignedList = Object.keys(user.assignedProjects ?? {}).sort();
  const assigned = new Set(assignedList);
  const normalizedUserRole = String(user.userRole ?? 'USER').trim().toUpperCase() || 'USER';
  const isAdmin = normalizedUserRole === 'ADMINISTRATOR';
  const permitted = assigned.has(project) || (isAdmin && Boolean(opts.adminSeeAll));

  if (!permitted) {
    opts.onForbidden?.(user.userId);
    throw new RpUpstreamError('forbidden', 403, 'Viewer is not authorized for this project');
  }

  const rawProjectRole = user.assignedProjects?.[project]?.projectRole;
  const normalizedProjectRole =
    typeof rawProjectRole === 'string' && rawProjectRole.trim().length > 0
      ? rawProjectRole.trim().toUpperCase()
      : null;

  const configuredProjects = [...new Set(config.streams.map((s) => s.project))];
  const governedProjects =
    isAdmin && opts.adminSeeAll
      ? [...configuredProjects].sort()
      : configuredProjects.filter((p) => assigned.has(p)).sort();

  const configuredStreams = config.streams.filter((s) => s.project === project);
  const authScopeKey = createHash('sha256')
    .update(JSON.stringify({ login: user.userId, project, assigned: assignedList }))
    .digest('hex')
    .slice(0, 24);

  const assignedRoles = assignedList.map((p) => [
    p,
    String(user.assignedProjects?.[p]?.projectRole ?? '').trim().toUpperCase(),
  ]);
  const effectiveAuthScopeKey = createHash('sha256')
    .update(
      JSON.stringify({
        login: user.userId,
        userRole: normalizedUserRole,
        project,
        projectRole: normalizedProjectRole,
        adminSeeAll: Boolean(opts.adminSeeAll),
        assignedRoles,
      }),
    )
    .digest('hex')
    .slice(0, 32);

  return {
    viewer: {
      login: user.userId,
      displayName: (user.fullName && user.fullName.trim()) || user.userId,
      assignedProjects: assignedList,
      governedProjects,
    },
    project,
    userRole: normalizedUserRole,
    projectRole: normalizedProjectRole,
    configuredStreams,
    authScopeKey,
    effectiveAuthScopeKey,
  };
}

export { RpUpstreamError };
