import { useCallback, useEffect, useState } from 'react';
import type { FreshnessState } from '../domain/types';
import type { CoverageBucket, DisplayState, SignalFilter } from '../domain/portfolio';
import type { ProjectSort, ProjectStatus } from '../domain/projects';

export type ProjectMode = 'overview' | 'failures' | 'compare' | 'stability';

export type Route =
  | { view: 'overview'; params: URLSearchParams }
  | { view: 'stream'; project: string; stream: string | null; params: URLSearchParams }
  | { view: 'project'; project: string | null; mode: ProjectMode; params: URLSearchParams };

const PROJECT_MODES = new Set<ProjectMode>(['overview', 'failures', 'compare', 'stability']);

export function parseHash(hash: string): Route {
  const raw = hash.replace(/^#/, '') || '/';
  const [path, query = ''] = raw.split('?');
  const params = new URLSearchParams(query);
  const parts = path.split('/').filter(Boolean).map(decodeURIComponent);
  if (parts[0] === 'p' && parts[1]) return { view: 'stream', project: parts[1], stream: parts[2] ?? null, params };
  if (parts[0] === 'project') {
    const project = parts[1] ?? null;
    const rawMode = parts[2] as ProjectMode | undefined;
    const mode: ProjectMode = rawMode && PROJECT_MODES.has(rawMode) ? rawMode : 'overview';
    return { view: 'project', project, mode, params };
  }
  return { view: 'overview', params };
}

export function projectHref(project: string, mode: ProjectMode = 'overview', extra?: Record<string, string>): string {
  const q = extra && Object.keys(extra).length > 0 ? `?${new URLSearchParams(extra)}` : '';
  return `#/project/${encodeURIComponent(project)}/${mode}${q}`;
}

export function streamHref(project: string, stream: string, extra?: Record<string, string>): string {
  const q = extra ? `?${new URLSearchParams(extra)}` : '';
  return `#/p/${encodeURIComponent(project)}/${encodeURIComponent(stream)}${q}`;
}

export function useHashRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parseHash(window.location.hash));
  useEffect(() => {
    const on = () => setRoute(parseHash(window.location.hash));
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}

export function navigate(hash: string, replace = false) {
  if (replace) {
    window.history.replaceState(window.history.state, '', hash);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  } else {
    window.location.hash = hash.replace(/^#/, '');
  }
}

// ---------------------------------------------------------------- filters

export type GroupBy = 'project' | 'team' | 'none';
export type PortfolioView = 'projects' | 'streams';
export type SortBy = 'priority' | 'name' | 'passrate' | 'change' | 'age';

export interface Filters {
  health: DisplayState[];
  coverage: CoverageBucket[];
  /** Stream table only: failed test cases or an execution problem (cross-filter from the summary). */
  sig: SignalFilter[];
  team: string[];
  project: string[];
  env: string[];
  stream: string[];
  freshness: FreshnessState[];
  q: string;
  group: GroupBy;
  sort: SortBy;
  /** Table view: project roll-up (default) or stream matrix. */
  view: PortfolioView;
  /** Projects view only: filter by project status. */
  pstatus: ProjectStatus[];
  /** Projects view only: expanded project rows (shareable). */
  open: string[];
  /** Projects view only: table order. */
  psort: ProjectSort;
  /** Project shown in the contextual detail panel ('' when closed). Not a filter. */
  panel: string;
}

export const EMPTY_FILTERS: Filters = {
  health: [],
  coverage: [],
  sig: [],
  team: [],
  project: [],
  env: [],
  stream: [],
  freshness: [],
  q: '',
  group: 'project',
  sort: 'priority',
  view: 'projects',
  pstatus: [],
  open: [],
  psort: 'priority',
  panel: '',
};

const LIST_KEYS = ['health', 'coverage', 'sig', 'pstatus', 'team', 'project', 'env', 'stream', 'freshness'] as const;

export function filtersFromParams(p: URLSearchParams): Filters {
  const f: Filters = { ...EMPTY_FILTERS };
  for (const k of LIST_KEYS) {
    const v = p.get(k);
    (f[k] as string[]) = v ? v.split(',').filter(Boolean) : [];
  }
  // Links made before "No data" was split into Unavailable / No result keep working.
  if ((f.health as string[]).includes('Unknown')) {
    f.health = [...new Set([...f.health.filter((h) => (h as string) !== 'Unknown'), 'Unavailable', 'NoResult'] as DisplayState[])];
  }
  f.q = p.get('q') ?? '';
  const g = p.get('group');
  if (g === 'team' || g === 'none' || g === 'project') f.group = g;
  if (p.get('view') === 'streams') f.view = 'streams';
  f.open = (p.get('open') ?? '').split(',').filter(Boolean);
  const s = p.get('sort');
  if (s === 'name' || s === 'passrate' || s === 'change' || s === 'age' || s === 'priority') f.sort = s;
  const ps = p.get('psort');
  if (ps === 'name' || ps === 'passrate' || ps === 'change' || ps === 'coverage' || ps === 'priority') f.psort = ps;
  f.sig = f.sig.filter((v) => ['failed-cases', 'interrupted', 'setup-failure', 'no-cases'].includes(v));
  f.panel = p.get('panel') ?? '';
  return f;
}

export function filtersToHash(f: Filters): string {
  const p = new URLSearchParams();
  for (const k of LIST_KEYS) if (f[k].length) p.set(k, f[k].join(','));
  if (f.q) p.set('q', f.q);
  if (f.group !== 'project') p.set('group', f.group);
  if (f.view !== 'projects') p.set('view', f.view);
  if (f.open.length) p.set('open', f.open.join(','));
  if (f.sort !== 'priority') p.set('sort', f.sort);
  if (f.psort !== 'priority') p.set('psort', f.psort);
  if (f.panel) p.set('panel', f.panel);
  const q = p.toString();
  return `#/${q ? `?${q}` : ''}`;
}

export function activeFilterCount(f: Filters): number {
  return LIST_KEYS.reduce((n, k) => n + f[k].length, 0) + (f.q ? 1 : 0);
}

export function useMediaQuery(query: string): boolean {
  const [match, setMatch] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(query).matches
      : false,
  );
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(query);
    const on = () => setMatch(window.matchMedia(query).matches);
    on(); // re-sync: the viewport may have changed between first render and subscription
    mq.addEventListener('change', on);
    window.addEventListener('resize', on); // some emulated resizes do not fire 'change'
    return () => {
      mq.removeEventListener('change', on);
      window.removeEventListener('resize', on);
    };
  }, [query]);
  return match;
}

/** Theme preference: system by default, explicit choice remembered per viewer when storage allows. */
export function useTheme(): ['light' | 'dark', () => void] {
  const system = useMediaQuery('(prefers-color-scheme: dark)') ? 'dark' : 'light';
  const [choice, setChoice] = useState<'light' | 'dark' | null>(() => {
    try {
      const v = localStorage.getItem('portfolio.theme');
      return v === 'light' || v === 'dark' ? v : null;
    } catch {
      return null;
    }
  });
  const theme = choice ?? system;
  useEffect(() => {
    // Switch colours in one step: without this, buttons fade their background while text flips instantly.
    const html = document.documentElement;
    html.classList.add('theme-switching');
    html.dataset.theme = theme;
    const t = window.setTimeout(() => html.classList.remove('theme-switching'), 60);
    return () => window.clearTimeout(t);
  }, [theme]);
  const toggle = useCallback(() => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setChoice(next);
    try {
      localStorage.setItem('portfolio.theme', next);
    } catch {
      /* storage unavailable: preference lasts for this page only */
    }
  }, [theme]);
  return [theme, toggle];
}
