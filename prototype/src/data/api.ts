/**
 * Portfolio data access. The UI depends only on `PortfolioApi`.
 *
 * - `HttpPortfolioApi` connects to the same-origin Portfolio BFF (`/portfolio/api/overview`)
 *   using the viewer's existing ReportPortal Bearer session. It never falls back to demo data.
 * - `DemoPortfolioApi` evaluates stream rules in-browser over generated demo launches and is
 *   preserved as an explicit development choice (`?mode=demo` or Vite dev server outside `/portfolio`).
 */
import { hydrateSnapshot, SnapshotValidationError } from '../domain/dto';
import { evaluateStream, filterForViewer } from '../domain/rules';
import type { PortfolioSnapshot, RpLaunch } from '../domain/types';
import { DEMO_OUTAGES, DEMO_VIEWER, generateDataset, requestedPortfolioSize, type GeneratedDataset } from './demoDataset';
import { resolvePortfolioApiBase } from './apiBase';
import { LocalStorageRpSessionAdapter, type RpSessionAdapter } from './rpSession';

export interface GetPortfolioOptions {
  refresh?: boolean;
  signal?: AbortSignal;
}

export interface PortfolioApi {
  readonly mode?: 'demo' | 'live';
  getPortfolio(opts?: GetPortfolioOptions): Promise<PortfolioSnapshot>;
  /** Re-attempt collection for one project (e.g. after an upstream 5xx). */
  retryProject(project: string): Promise<{ ok: boolean; httpStatus?: number }>;
  /** ReportPortal login URL used when authentication is required. */
  getLoginUrl?(): string;
}

export class PortfolioAuthError extends Error {
  constructor(
    public readonly reason: 'missing_session' | 'unauthorized',
    public readonly loginUrl: string,
    message = reason === 'missing_session' ? 'Sign in to ReportPortal to view your portfolio.' : 'Your ReportPortal session has expired.',
  ) {
    super(message);
    this.name = 'PortfolioAuthError';
  }
}

export class PortfolioApiError extends Error {
  constructor(
    public readonly code: 'timeout' | 'http' | 'invalid_json' | 'network',
    message: string,
    public readonly httpStatus?: number,
  ) {
    super(message);
    this.name = 'PortfolioApiError';
  }
}

/** Auth/authorization failures (401, signed-out, 403 forbidden) must immediately clear any prior protected snapshot (DI-01). */
export function shouldClearSnapshotOnError(err: unknown): boolean {
  return err instanceof PortfolioAuthError || (err instanceof PortfolioApiError && err.httpStatus === 403);
}

export const RP_BASE_URL = 'http://rp-2607.localhost:18080/ui/';
const RP_VERSION = '5.15.6';
const MIN = 60_000;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class DemoPortfolioApi implements PortfolioApi {
  readonly mode = 'demo' as const;
  private readonly data: GeneratedDataset;
  private readonly lastAttempt = new Map<string, Date>();

  constructor(
    private readonly loadedAt = new Date(),
    portfolioSize = typeof window !== 'undefined' ? requestedPortfolioSize(window.location.search) : undefined,
  ) {
    this.data = generateDataset(loadedAt, portfolioSize);
  }

  /** Running launches advance with wall-clock time so Refresh shows real progress. */
  private launchesAt(project: string, now: Date): RpLaunch[] {
    const elapsedMin = (now.getTime() - this.loadedAt.getTime()) / MIN;
    return (this.data.launchesByProject.get(project) ?? []).map((l) => {
      const rate = this.data.runningRates.get(l.id);
      if (!rate || l.status !== 'IN_PROGRESS') return l;
      const ex = l.statistics.executions;
      const total = Math.min(rate.cap, Math.round((ex.total ?? 0) + elapsedMin * rate.perMinute));
      return { ...l, statistics: { ...l.statistics, executions: { ...ex, total, passed: total - (ex.failed ?? 0) } } };
    });
  }

  async getPortfolio(_opts?: GetPortfolioOptions): Promise<PortfolioSnapshot> {
    await wait(280);
    const now = new Date();
    const rows = this.data.streams.map((stream) => {
      const outage = DEMO_OUTAGES[stream.project];
      const unavailable = outage
        ? {
            httpStatus: outage.httpStatus,
            since: new Date(this.loadedAt.getTime() - outage.sinceMinAgo * MIN),
            lastAttemptAt: this.lastAttempt.get(stream.project) ?? new Date(now.getTime() - MIN),
            lastGoodAt: new Date(this.loadedAt.getTime() - outage.lastGoodMinAgo * MIN),
          }
        : null;
      return evaluateStream(stream, this.launchesAt(stream.project, now), now, {
        rpVersion: RP_VERSION,
        source: 'Demo dataset (prototype) · RP field shape from rp-2607',
        unavailable,
      });
    });
    return {
      collectedAt: now,
      viewer: DEMO_VIEWER,
      rpBaseUrl: RP_BASE_URL,
      rpVersion: RP_VERSION,
      dataSource: 'demo',
      scaleTestProjects: this.data.syntheticProjects.length,
      // Authorization gate: rows for projects outside the viewer's assignments never leave the BFF.
      streams: filterForViewer(rows, [...DEMO_VIEWER.projects, ...this.data.syntheticProjects]),
    };
  }

  async retryProject(project: string): Promise<{ ok: boolean; httpStatus?: number }> {
    await wait(900);
    this.lastAttempt.set(project, new Date());
    const outage = DEMO_OUTAGES[project];
    return outage ? { ok: false, httpStatus: outage.httpStatus } : { ok: true };
  }
}

export interface HttpPortfolioApiOptions {
  apiBase?: string;
  timeoutMs?: number;
  session?: RpSessionAdapter;
  fetchImpl?: typeof fetch;
}

export class HttpPortfolioApi implements PortfolioApi {
  readonly mode = 'live' as const;
  private readonly apiBase: string;
  private readonly timeoutMs: number;
  private readonly session: RpSessionAdapter;
  private readonly fetchImpl: typeof fetch;

  constructor(opts: HttpPortfolioApiOptions = {}) {
    this.apiBase = (opts.apiBase ?? resolvePortfolioApiBase()).replace(/\/$/, '');
    this.timeoutMs = opts.timeoutMs ?? 15_000;
    this.session = opts.session ?? new LocalStorageRpSessionAdapter();
    this.fetchImpl = opts.fetchImpl ?? ((input, init) => fetch(input, init));
  }

  getLoginUrl(): string {
    return this.session.getLoginUrl();
  }

  async getPortfolio(opts?: GetPortfolioOptions): Promise<PortfolioSnapshot> {
    const token = this.session.getBearerToken();
    if (!token) {
      throw new PortfolioAuthError('missing_session', this.session.getLoginUrl());
    }

    const url = `${this.apiBase}/overview${opts?.refresh ? '?refresh=1' : ''}`;
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, this.timeoutMs);

    const onExternalAbort = () => controller.abort();
    opts?.signal?.addEventListener('abort', onExternalAbort, { once: true });

    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${token}`,
        },
        credentials: 'same-origin',
        cache: 'no-store',
        signal: controller.signal,
      });
    } catch (err) {
      if (timedOut) throw new PortfolioApiError('timeout', `Request timed out after ${this.timeoutMs} ms`);
      if (opts?.signal?.aborted) throw err;
      throw new PortfolioApiError('network', err instanceof Error ? err.message : 'Network error');
    } finally {
      clearTimeout(timer);
      opts?.signal?.removeEventListener('abort', onExternalAbort);
    }

    if (response.status === 401) {
      throw new PortfolioAuthError('unauthorized', this.session.getLoginUrl());
    }
    if (!response.ok) {
      throw new PortfolioApiError('http', `HTTP ${response.status}`, response.status);
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new PortfolioApiError('invalid_json', 'Portfolio service returned invalid JSON');
    }

    try {
      return hydrateSnapshot(payload);
    } catch (err) {
      if (err instanceof SnapshotValidationError) {
        throw new PortfolioApiError('invalid_json', err.message);
      }
      throw err;
    }
  }

  async retryProject(project: string): Promise<{ ok: boolean; httpStatus?: number }> {
    const snap = await this.getPortfolio({ refresh: true });
    const rows = snap.streams.filter((s) => s.config.project === project);
    const unavailable = rows.find((s) => s.availability === 'unavailable');
    if (unavailable) return { ok: false, httpStatus: unavailable.unavailable?.httpStatus };
    return { ok: true };
  }
}

export function createPortfolioApi(): PortfolioApi {
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    const explicit = params.get('mode');
    if (explicit === 'demo') return new DemoPortfolioApi();
    if (explicit === 'live') return new HttpPortfolioApi();
    if (import.meta.env.DEV && !window.location.pathname.startsWith('/portfolio')) {
      return new DemoPortfolioApi();
    }
  }
  return new HttpPortfolioApi();
}
