/**
 * ReportPortal 5.15.6 entry & embedded-iframe coordination helpers.
 *
 * Bridges two seamless manager entry paths without storing or touching credentials:
 * 1. Embedded inside ReportPortal via the REMOTE `projectPages` plugin (`?embed=rp`).
 * 2. Direct corporate portal bookmark (`?entry=portal`, optionally `&project=<slug>`):
 *    - When signed out, writes ReportPortal 5.15.6's `sessionStorage.anonymousRedirectPath`
 *      for the known/remembered project (`/clearing/plugin/portfolio`) and redirects straight
 *      to `/ui/#login`, so ReportPortal automatically lands back in Portfolio after login.
 *    - Stores only a sanitized, non-sensitive project slug (`pf.lastProject`) — never tokens.
 */

export const RP_ANON_REDIRECT_KEY = 'anonymousRedirectPath';
export const PF_LAST_PROJECT_KEY = 'pf.lastProject';
export const PF_REDIRECT_GUARD_KEY = 'pf.portalRedirectAt';
export const RP_PLUGIN_PAGE_SLUG = 'portfolio';
export const RP_PROJECT_PLUGIN_SLUG = 'project-quality';
const REDIRECT_COOLDOWN_MS = 15_000;

const SAFE_PROJECT_SLUG = /^[a-zA-Z0-9._-]{1,128}$/;

export function sanitizeProjectSlug(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  return SAFE_PROJECT_SLUG.test(trimmed) ? trimmed : null;
}

/**
 * Parses the active ReportPortal project slug from a ReportPortal UI hash:
 * - RP 5.x: `#<project>/plugin/<slug>` or `#/<project>/launches/...`
 * - RP 6.x: `#/organizations/<org>/projects/<project>/...`
 * Navigation state ONLY — never treated as authorization proof.
 */
export function parseProjectFromRpHash(hash: string | null | undefined): string | null {
  if (!hash) return null;
  const cleaned = hash.replace(/^#\/?/, '').split('?')[0] ?? '';
  const parts = cleaned.split('/').filter(Boolean).map((p) => {
    try {
      return decodeURIComponent(p);
    } catch {
      return p;
    }
  });
  if (parts.length === 0) return null;
  if (parts[0] === 'organizations' && parts[2] === 'projects' && parts[3]) {
    return sanitizeProjectSlug(parts[3]);
  }
  const reserved = new Set(['login', 'administrate', 'user-profile', 'userProfile', 'api', 'notfound']);
  if (reserved.has(parts[0])) return null;
  return sanitizeProjectSlug(parts[0]);
}

/** Reads the active project from the same-origin ReportPortal parent window hash when embedded. */
export function detectRpParentProject(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    if (window.parent && window.parent !== window) {
      return parseProjectFromRpHash(window.parent.location.hash);
    }
  } catch {
    // Cross-origin parent or sandboxed frame without parent hash access.
  }
  return null;
}

/**
 * Subscribes to ReportPortal 5.15.6 parent-frame project switches (`window.parent` `hashchange`).
 * Verified EV-21: RP keeps the same iframe instance alive when users switch projects.
 */
export function subscribeRpParentProject(onProjectChange: (project: string) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  let parentWin: Window | null = null;
  try {
    if (window.parent && window.parent !== window) {
      // Touch location.hash to confirm same-origin access before binding.
      void window.parent.location.hash;
      parentWin = window.parent;
    }
  } catch {
    return () => {};
  }
  if (!parentWin) return () => {};
  const handler = () => {
    try {
      const next = parseProjectFromRpHash(parentWin!.location.hash);
      if (next) onProjectChange(next);
    } catch {
      // Ignore if parent frame navigated away.
    }
  };
  parentWin.addEventListener('hashchange', handler);
  return () => {
    try {
      parentWin?.removeEventListener('hashchange', handler);
    } catch {
      // Ignore cleanup errors if parent unloaded.
    }
  };
}

/**
 * Syncs the same-origin ReportPortal parent frame URL hash when the user switches
 * projects via the in-app selector while embedded inside RP (ST-03), keeping the
 * Project Quality plugin page active rather than navigating back to RP's native Dashboard.
 */
export function syncRpParentProjectHash(project: string): boolean {
  const clean = sanitizeProjectSlug(project);
  if (!clean || typeof window === 'undefined') return false;
  try {
    if (window.parent && window.parent !== window) {
      const currentHash = window.parent.location.hash;
      const currentProj = parseProjectFromRpHash(currentHash);
      if (currentProj === clean) return true;
      const orgMatch = /^#\/?organizations\/([^/]+)\/projects\/[^/]+(\/.*)?$/.exec(currentHash);
      if (orgMatch) {
        const suffix = orgMatch[2] || `/plugin/${RP_PROJECT_PLUGIN_SLUG}`;
        window.parent.location.hash = `#/organizations/${orgMatch[1]}/projects/${encodeURIComponent(clean)}${suffix}`;
      } else {
        const pluginMatch = /^#\/?[^/?]+(\/plugin\/[^?]+)$/.exec(currentHash);
        const suffix = pluginMatch ? pluginMatch[1] : `/plugin/${RP_PROJECT_PLUGIN_SLUG}`;
        window.parent.location.hash = `#${encodeURIComponent(clean)}${suffix}`;
      }
      return true;
    }
  } catch {
    // Cross-origin or sandboxed parent: in-iframe state switch still succeeds safely.
  }
  return false;
}

export function isProjectAppEntry(
  search: string = typeof window !== 'undefined' ? window.location.search : '',
  hash: string = typeof window !== 'undefined' ? window.location.hash : '',
): boolean {
  const params = new URLSearchParams(search);
  if (params.get('app') === 'project') return true;
  return /^#\/?project(\/|\?|$)/.test(hash);
}

export function isEmbeddedInRp(
  search: string = typeof window !== 'undefined' ? window.location.search : '',
  isFramed?: boolean,
): boolean {
  const params = new URLSearchParams(search);
  if (params.get('embed') === 'rp') return true;
  if (typeof isFramed === 'boolean') return isFramed;
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function isPortalAutoLoginEntry(
  search: string = typeof window !== 'undefined' ? window.location.search : '',
): boolean {
  const params = new URLSearchParams(search);
  return params.get('entry') === 'portal';
}

export function rememberLastProject(
  project: string | null | undefined,
  storage: Storage | null = typeof window !== 'undefined' ? window.localStorage : null,
): void {
  const safe = sanitizeProjectSlug(project);
  if (!safe || !storage) return;
  try {
    storage.setItem(PF_LAST_PROJECT_KEY, safe);
  } catch {
    // Ignore restricted storage modes.
  }
}

export function getReturnProjectHint(
  search: string = typeof window !== 'undefined' ? window.location.search : '',
  storage: Storage | null = typeof window !== 'undefined' ? window.localStorage : null,
): string | null {
  const params = new URLSearchParams(search);
  const fromQuery = sanitizeProjectSlug(params.get('project'));
  if (fromQuery) return fromQuery;
  if (!storage) return null;
  try {
    return sanitizeProjectSlug(storage.getItem(PF_LAST_PROJECT_KEY));
  } catch {
    return null;
  }
}

/**
 * Sets ReportPortal 5.15.6's native `sessionStorage.anonymousRedirectPath` so that
 * completing login on `/ui/#login` returns directly to `#/<project>/plugin/portfolio`.
 * Returns the configured path when set, or `null` when no project hint is available.
 */
export function prepareRpLoginReturn(opts?: {
  search?: string;
  local?: Storage | null;
  session?: Storage | null;
}): string | null {
  const search = opts?.search ?? (typeof window !== 'undefined' ? window.location.search : '');
  const local = opts?.local !== undefined ? opts.local : typeof window !== 'undefined' ? window.localStorage : null;
  const session = opts?.session !== undefined ? opts.session : typeof window !== 'undefined' ? window.sessionStorage : null;
  const project = getReturnProjectHint(search, local);
  if (!project || !session) return null;
  const rpPath = `/${project}/plugin/${RP_PLUGIN_PAGE_SLUG}`;
  try {
    // ReportPortal 5.15.6 parses sessionStorage['anonymousRedirectPath'] via JSON.parse(...)
    session.setItem(RP_ANON_REDIRECT_KEY, JSON.stringify(rpPath));
    return rpPath;
  } catch {
    return null;
  }
}

/**
 * Prevents auto-redirect loops (e.g. if user hits Back or login fails within 15s).
 * Returns true if an automatic redirect is permitted now, and stamps the guard.
 */
export function consumePortalRedirectGuard(
  session: Storage | null = typeof window !== 'undefined' ? window.sessionStorage : null,
  nowMs: number = Date.now(),
): boolean {
  if (!session) return false;
  try {
    const prev = Number(session.getItem(PF_REDIRECT_GUARD_KEY) || '0');
    if (Number.isFinite(prev) && prev > 0 && nowMs - prev < REDIRECT_COOLDOWN_MS) {
      return false;
    }
    session.setItem(PF_REDIRECT_GUARD_KEY, String(nowMs));
    return true;
  } catch {
    return false;
  }
}

export function clearPortalRedirectGuard(
  session: Storage | null = typeof window !== 'undefined' ? window.sessionStorage : null,
): void {
  if (!session) return;
  try {
    session.removeItem(PF_REDIRECT_GUARD_KEY);
  } catch {
    // Ignore.
  }
}

/**
 * Builds a clean standalone URL (preserving current hash view/filters, removing `?embed=rp`
 * and `?entry=portal`) for opening Portfolio in a dedicated full browser tab.
 */
export function buildFullTabUrl(
  loc: Pick<Location, 'pathname' | 'search' | 'hash'> = typeof window !== 'undefined'
    ? window.location
    : { pathname: '/portfolio/', search: '', hash: '' },
): string {
  const params = new URLSearchParams(loc.search);
  params.delete('embed');
  params.delete('entry');
  const qs = params.toString();
  return `${loc.pathname}${qs ? `?${qs}` : ''}${loc.hash || ''}`;
}
