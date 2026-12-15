import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortfolioApi, PortfolioAuthError, shouldClearSnapshotOnError, type PortfolioApi } from './data/api';
import {
  clearPortalRedirectGuard,
  consumePortalRedirectGuard,
  isEmbeddedInRp,
  isPortalAutoLoginEntry,
  isProjectAppEntry,
  prepareRpLoginReturn,
  rememberLastProject,
} from './data/rpEntry';
import type { PortfolioSnapshot } from './domain/types';
import { filtersFromParams, useHashRoute, useTheme, type Route } from './state/route';
import { clearPortfolioReturnState, getPortfolioReturnHref } from './state/portfolioReturn';
import { TopBar } from './components/overview';
import { OverviewView } from './views/OverviewView';
import { StreamView } from './views/StreamView';
import { ProjectApp } from './project/ProjectApp';
import { ErrorBoundary } from './components/ErrorBoundary';
import { useI18n } from './i18n/provider';
import { t } from './i18n/t';

export function App({ api: injected }: { api?: PortfolioApi }) {
  const route = useHashRoute();
  const [theme, toggleTheme] = useTheme();
  const isProjectMode =
    route.view === 'project' ||
    (route.view === 'overview' && isProjectAppEntry(window.location.search, window.location.hash));

  if (isProjectMode) {
    return (
      <ProjectApp
        routeProject={route.view === 'project' ? route.project : null}
        routeMode={route.view === 'project' ? route.mode : 'overview'}
        routeParams={route.params}
        theme={theme}
        onToggleTheme={toggleTheme}
      />
    );
  }

  return <PortfolioApp api={injected} route={route} theme={theme} toggleTheme={toggleTheme} />;
}

function PortfolioApp({
  api: injected,
  route,
  theme,
  toggleTheme,
}: {
  api?: PortfolioApi;
  route: Exclude<Route, { view: 'project' }>;
  theme: 'light' | 'dark';
  toggleTheme: () => void;
}) {
  const api = useMemo(() => injected ?? createPortfolioApi(), [injected]);
  const { locale } = useI18n();
  const [snapshot, setSnapshot] = useState<PortfolioSnapshot | null>(null);
  const [authError, setAuthError] = useState<PortfolioAuthError | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [retrying, setRetrying] = useState(false);
  /** Toasts are stored as message ids so they re-render in a newly chosen language. */
  const [toast, setToast] = useState<{ id: string; values: Record<string, string | number> } | null>(null);
  const [now, setNow] = useState(() => new Date());
  const reqSeq = useRef(0);
  const inflight = useRef<AbortController | null>(null);

  const load = useCallback(
    async (refresh = false) => {
      inflight.current?.abort();
      const controller = new AbortController();
      inflight.current = controller;
      const seq = ++reqSeq.current;
      setRefreshing(true);
      try {
        const s = await api.getPortfolio({ refresh, signal: controller.signal });
        if (seq !== reqSeq.current) return;
        setSnapshot(s);
        setAuthError(null);
        setNow(new Date());
        setError(null);
        if (s.dataSource === 'live') {
          clearPortalRedirectGuard();
          rememberLastProject(s.viewer.projects[0] ?? s.streams[0]?.config.project ?? null);
        }
      } catch (e) {
        if (seq !== reqSeq.current || controller.signal.aborted) return;
        if (e instanceof PortfolioAuthError) {
          // 401 or signed-out clears any previous viewer snapshot immediately.
          clearPortfolioReturnState();
          setSnapshot(null);
          setError(null);
          setAuthError(e);
        } else {
          if (shouldClearSnapshotOnError(e)) {
            // 403 forbidden fails closed: clear any previously authorized snapshot immediately (DI-01).
            clearPortfolioReturnState();
            setSnapshot(null);
          }
          setAuthError(null);
          setError(e instanceof Error ? e.message : String(e));
        }
      } finally {
        if (seq === reqSeq.current) setRefreshing(false);
      }
    },
    [api],
  );

  useEffect(() => {
    void load(false);
    return () => {
      inflight.current?.abort();
    };
  }, [load]);

  // Relative times ("2 h ago") stay honest without refetching.
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  // Option 2A portal linkage:
  // 1) When arrived via `?entry=portal` while signed out (outside iframe), arm RP's native
  //    `anonymousRedirectPath` (if a project hint is known) and redirect straight to `/ui/#login`.
  // 2) While waiting on the sign-in screen, watch cross-tab `localStorage.token` updates and
  //    tab visibility so signing in to ReportPortal in another tab hydrates Portfolio automatically.
  useEffect(() => {
    if (!authError) return;
    if (
      authError.reason === 'missing_session' &&
      isPortalAutoLoginEntry() &&
      !isEmbeddedInRp() &&
      consumePortalRedirectGuard()
    ) {
      prepareRpLoginReturn();
      window.location.replace(authError.loginUrl);
      return;
    }
    const onStorage = (ev: StorageEvent) => {
      if (ev.key === 'token' && ev.newValue) void load(true);
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') void load(false);
    };
    window.addEventListener('storage', onStorage);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('storage', onStorage);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [authError, load]);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 4200);
    return () => window.clearTimeout(id);
  }, [toast]);

  const retry = useCallback(
    async (project: string) => {
      setRetrying(true);
      try {
        const r = await api.retryProject(project);
        await load(true);
        setToast(r.ok ? { id: 'toast.reachable', values: { project } } : { id: 'toast.stillUnavailable', values: { project, status: r.httpStatus ?? '' } });
      } catch (e) {
        if (e instanceof PortfolioAuthError) {
          setSnapshot(null);
          setAuthError(e);
          setError(null);
        } else {
          if (shouldClearSnapshotOnError(e)) {
            setSnapshot(null);
          }
          setAuthError(null);
          setError(e instanceof Error ? e.message : String(e));
        }
      } finally {
        setRetrying(false);
      }
    },
    [api, load],
  );

  const filters = useMemo(() => filtersFromParams(route.params), [route]);
  const title = route.view === 'stream' && snapshot ? t('doc.titleStream', { project: route.project }) : t('doc.title');
  useEffect(() => {
    document.title = title;
  }, [title, locale]);

  const isEmptyScope = Boolean(snapshot && snapshot.streams.length === 0);

  return (
    <>
      <a href="#main" className="skip-link" onClick={(e) => (e.preventDefault(), document.getElementById('main')?.focus())}>
        {t('nav.skip')}
      </a>
      <TopBar snapshot={snapshot} refreshing={refreshing} onRefresh={() => void load(true)} theme={theme} onToggleTheme={toggleTheme} now={now} />
      {authError && (
        <main className="page" id="main" tabIndex={-1}>
          <section className="auth-card" role="region" aria-labelledby="auth-title">
            <h1 id="auth-title">{t('auth.title')}</h1>
            <p>{t(authError.reason === 'unauthorized' ? 'auth.expired' : 'auth.signedOut')}</p>
            <div className="auth-card__actions">
              <a className="btn btn--primary" href={authError.loginUrl} onClick={() => prepareRpLoginReturn()}>
                {t('auth.signIn')}
              </a>
              <button type="button" className="btn" onClick={() => void load(true)}>
                {t('error.retry')}
              </button>
            </div>
          </section>
        </main>
      )}
      {error && !authError &&
        (snapshot ? (
          <div className="page">
            <div className="banner banner--unavailable" role="alert">
              <div className="banner__text">
                <strong>{t('error.service')}</strong> {error}
              </div>
              <button type="button" className="btn" onClick={() => void load(true)}>
                {t('error.retry')}
              </button>
            </div>
          </div>
        ) : (
          <main className="page" id="main" tabIndex={-1}>
            <div className="banner banner--unavailable" role="alert">
              <div className="banner__text">
                <strong>{t('error.service')}</strong> {error}
              </div>
              <button type="button" className="btn" onClick={() => void load(true)}>
                {t('error.retry')}
              </button>
            </div>
          </main>
        ))}
      {!snapshot && !error && !authError && <Skeleton />}
      {isEmptyScope && snapshot && (
        <main className="page" id="main" tabIndex={-1}>
          <section className="auth-card" role="region" aria-labelledby="empty-scope-title">
            <h1 id="empty-scope-title">{t('emptyScope.title')}</h1>
            <p>{t('emptyScope.body', { login: snapshot.viewer.login })}</p>
            <div className="auth-card__actions">
              <a className="btn btn--primary" href={snapshot.rpBaseUrl}>
                {t('emptyScope.openRp')}
              </a>
              <button type="button" className="btn" onClick={() => void load(true)}>
                {t('topbar.refresh')}
              </button>
            </div>
          </section>
        </main>
      )}
      <ErrorBoundary resetKey={window.location.hash}>
        {snapshot && !isEmptyScope && route.view === 'overview' && <OverviewView snapshot={snapshot} filters={filters} now={now} />}
        {snapshot && !isEmptyScope && route.view === 'stream' && (
          <StreamView
            snapshot={snapshot}
            project={route.project}
            streamId={route.stream}
            params={route.params}
            now={now}
            backHref={getPortfolioReturnHref({ project: route.project })}
            onRetry={retry}
            retrying={retrying}
          />
        )}
      </ErrorBoundary>
      <footer className="footer">
        <span>
          {snapshot?.dataSource === 'live' || api.mode === 'live'
            ? t('footer.live', { version: snapshot?.rpVersion ?? '5.15.6' })
            : t('footer.prototype', { version: snapshot?.rpVersion ?? '5.15.6' })}
        </span>
        <span>{t('footer.rules')}</span>
      </footer>
      <div className="toast-region" aria-live="polite">
        {toast && <div className="toast">{t(toast.id, toast.values)}</div>}
      </div>
    </>
  );
}

function Skeleton() {
  return (
    <main className="page" aria-busy="true" aria-label={t('loading')}>
      <div className="skel skel--title" />
      <div className="skel skel--line" />
      <div className="skel skel--strip" />
      <div className="skel-grid">
        <div>
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="skel skel--row" />
          ))}
        </div>
        <div className="skel skel--rail" />
      </div>
    </main>
  );
}
