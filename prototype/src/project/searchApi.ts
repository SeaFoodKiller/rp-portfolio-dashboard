/**
 * Same-origin HTTP client for V3 Cross-Launch Test Execution Search routes:
 * - `GET /portfolio/api/projects/:project/executions/search`
 * - `GET /portfolio/api/projects/:project/executions/facets`
 * - `GET /portfolio/api/projects/:project/items/:itemId/evidence?launchId=<id>&mode=search_preview`
 *
 * Security & privacy invariants:
 * - Uses viewer's own Bearer token from `LocalStorageRpSessionAdapter`.
 * - Never sends client launch ID lists (`launchIds`, `launchSnapshotIds`, `filter.in.launchId`).
 * - Separates fatal `401` / `403 project_forbidden` (caller wipes state) from row-level
 *   `403 item_forbidden` / `404 target_*` (caller keeps results intact, zero substitution).
 * - Parses structured `SearchErrorResponseDto` and `Retry-After` headers safely.
 */
import type {
  ConsistencyStatus,
  ExecutionFacetsResponseDto,
  ExecutionSearchResponseDto,
  SearchErrorCode,
  SearchErrorResponseDto,
  SearchPreviewEvidenceResponseDto,
} from '../domain/searchTypes';
import { LocalStorageRpSessionAdapter } from '../data/rpSession';
import { resolvePortfolioApiBase } from '../data/apiBase';
import { isFatalProjectAuthError } from './searchLogic';

export type SearchClientErrorCode =
  | SearchErrorCode
  | 'timeout'
  | 'network'
  | 'invalid_json'
  | 'http';

export class SearchApiError extends Error {
  public readonly code: SearchClientErrorCode;
  public readonly httpStatus: number;
  public readonly fields: string[];
  public readonly retryable: boolean;
  public readonly retryAfterSeconds?: number;
  public readonly consistencyStatus?: ConsistencyStatus;
  public readonly details?: Record<string, string | number | boolean | null>;
  public readonly canOptInBoundedFallback?: boolean;
  public readonly boundedFallbackMaxLaunches?: 18;

  constructor(opts: {
    code: SearchClientErrorCode;
    httpStatus: number;
    message: string;
    fields?: string[];
    retryable?: boolean;
    retryAfterSeconds?: number;
    consistencyStatus?: ConsistencyStatus;
    details?: Record<string, string | number | boolean | null>;
    canOptInBoundedFallback?: boolean;
    boundedFallbackMaxLaunches?: 18;
  }) {
    super(opts.message);
    this.name = 'SearchApiError';
    this.code = opts.code;
    this.httpStatus = opts.httpStatus;
    this.fields = opts.fields ?? [];
    this.retryable = opts.retryable ?? false;
    this.retryAfterSeconds = opts.retryAfterSeconds;
    this.consistencyStatus = opts.consistencyStatus;
    this.details = opts.details;
    this.canOptInBoundedFallback = opts.canOptInBoundedFallback;
    this.boundedFallbackMaxLaunches = opts.boundedFallbackMaxLaunches;
  }

  get isFatalAuth(): boolean {
    return isFatalProjectAuthError(this.httpStatus, this.code);
  }
}

export interface SearchFetchOptions {
  apiBase?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export interface FacetsQueryParams {
  source: 'launch' | 'item' | 'both';
  key?: string | null;
  q?: string;
  limit?: number;
  refresh?: boolean;
}

const DEFAULT_SEARCH_TIMEOUT_MS = 32_000;
const DEFAULT_FACETS_TIMEOUT_MS = 12_000;
const DEFAULT_PREVIEW_TIMEOUT_MS = 20_000;

/** Parses HTTP `Retry-After` (delta-seconds or HTTP-date), clamped to `[1, 120]` seconds. */
export function parseRetryAfterHeader(
  raw: string | null | undefined,
  nowMs: number = Date.now(),
): number | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (/^\d+$/.test(trimmed)) {
    const secs = Number.parseInt(trimmed, 10);
    if (!Number.isFinite(secs)) return undefined;
    return Math.min(120, Math.max(1, secs));
  }
  const parsedDate = Date.parse(trimmed);
  if (Number.isFinite(parsedDate)) {
    const diffSec = Math.ceil((parsedDate - nowMs) / 1000);
    return Math.min(120, Math.max(1, diffSec));
  }
  return undefined;
}

/** Converts an HTTP error status, optional JSON body, and optional `Retry-After` header into `SearchApiError`. */
export function parseSearchErrorResponse(
  httpStatus: number,
  body: unknown,
  retryAfterHeader?: string | null,
  nowMs: number = Date.now(),
): SearchApiError {
  const headerRetryAfter = parseRetryAfterHeader(retryAfterHeader, nowMs);

  if (typeof body === 'object' && body !== null) {
    const rec = body as Partial<SearchErrorResponseDto> & { error?: string; message?: string };
    const rawCode = typeof rec.error === 'string' && rec.error.trim().length > 0 ? rec.error.trim() : null;
    const message =
      typeof rec.message === 'string' && rec.message.trim().length > 0
        ? rec.message
        : `HTTP ${httpStatus}`;
    const bodyRetryAfter =
      typeof rec.retryAfterSeconds === 'number' && Number.isFinite(rec.retryAfterSeconds)
        ? Math.min(120, Math.max(1, Math.ceil(rec.retryAfterSeconds)))
        : undefined;
    const retryAfterSeconds = headerRetryAfter ?? bodyRetryAfter;

    const code: SearchClientErrorCode =
      (rawCode as SearchErrorCode | null) ??
      (httpStatus === 401
        ? 'unauthorized'
        : httpStatus === 403
          ? 'forbidden'
          : httpStatus === 429
            ? 'search_busy'
            : httpStatus === 504
              ? 'upstream_timeout'
              : httpStatus === 502
                ? 'upstream_unavailable'
                : 'http');

    return new SearchApiError({
      code,
      httpStatus,
      message,
      fields: Array.isArray(rec.fields) ? rec.fields.filter((f): f is string => typeof f === 'string') : [],
      retryable:
        typeof rec.retryable === 'boolean'
          ? rec.retryable
          : httpStatus === 429 || httpStatus === 502 || httpStatus === 504,
      retryAfterSeconds,
      consistencyStatus: rec.consistencyStatus,
      details:
        typeof rec.details === 'object' && rec.details !== null
          ? (rec.details as Record<string, string | number | boolean | null>)
          : undefined,
      canOptInBoundedFallback: rec.canOptInBoundedFallback === true,
      boundedFallbackMaxLaunches: rec.boundedFallbackMaxLaunches === 18 ? 18 : undefined,
    });
  }

  const fallbackCode: SearchClientErrorCode =
    httpStatus === 401
      ? 'unauthorized'
      : httpStatus === 403
        ? 'forbidden'
        : httpStatus === 410
          ? 'search_session_expired'
          : httpStatus === 429
            ? 'search_busy'
            : httpStatus === 504
              ? 'upstream_timeout'
              : httpStatus === 502
                ? 'upstream_unavailable'
                : 'http';

  return new SearchApiError({
    code: fallbackCode,
    httpStatus,
    message: `HTTP ${httpStatus}`,
    retryable: httpStatus === 429 || httpStatus === 502 || httpStatus === 504,
    retryAfterSeconds: headerRetryAfter,
  });
}

export function readSearchBearerToken(): { token: string | null; loginUrl: string } {
  const adapter = new LocalStorageRpSessionAdapter();
  return { token: adapter.getBearerToken(), loginUrl: adapter.getLoginUrl() };
}

async function performSearchGet<T>(
  url: string,
  token: string,
  signal: AbortSignal | undefined,
  timeoutMs: number,
  fetchImpl: typeof fetch,
): Promise<T> {
  if (!token) {
    throw new SearchApiError({
      code: 'unauthorized',
      httpStatus: 401,
      message: 'Valid ReportPortal session token required.',
    });
  }

  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const onExternalAbort = () => controller.abort();
  signal?.addEventListener('abort', onExternalAbort, { once: true });

  let response: Response;
  try {
    response = await fetchImpl(url, {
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
    if (signal?.aborted) {
      throw err instanceof DOMException && err.name === 'AbortError'
        ? err
        : new DOMException('Aborted', 'AbortError');
    }
    if (timedOut) {
      throw new SearchApiError({
        code: 'upstream_timeout',
        httpStatus: 504,
        message: 'The request timed out before completing.',
        retryable: true,
      });
    }
    throw new SearchApiError({
      code: 'network',
      httpStatus: 0,
      message: err instanceof Error ? err.message : 'Network error',
      retryable: true,
    });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onExternalAbort);
  }

  if (!response.ok) {
    let parsedBody: unknown = null;
    try {
      parsedBody = await response.json();
    } catch {
      parsedBody = null;
    }
    throw parseSearchErrorResponse(response.status, parsedBody, response.headers.get('Retry-After'));
  }

  try {
    return (await response.json()) as T;
  } catch {
    throw new SearchApiError({
      code: 'invalid_json',
      httpStatus: 502,
      message: 'Search service returned invalid JSON.',
      retryable: true,
    });
  }
}

export function isAbortLikeError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === 'AbortError') ||
    (err instanceof Error && err.name === 'AbortError')
  );
}

/**
 * Executes `GET /portfolio/api/projects/:project/executions/search`.
 * Works for both fresh Page 1 queries and opaque-cursor continuation requests.
 */
export async function searchProjectExecutions(
  project: string,
  params: URLSearchParams,
  token: string,
  signal?: AbortSignal,
  opts: SearchFetchOptions = {},
): Promise<ExecutionSearchResponseDto> {
  const apiBase = (opts.apiBase ?? resolvePortfolioApiBase()).replace(/\/$/, '');
  const fetchImpl = opts.fetchImpl ?? ((input, init) => fetch(input, init));
  const qs = params.toString();
  const url = `${apiBase}/projects/${encodeURIComponent(project)}/executions/search${qs ? `?${qs}` : ''}`;
  return performSearchGet<ExecutionSearchResponseDto>(
    url,
    token,
    signal,
    opts.timeoutMs ?? DEFAULT_SEARCH_TIMEOUT_MS,
    fetchImpl,
  );
}

/**
 * Executes `GET /portfolio/api/projects/:project/executions/facets`.
 * Degrades gracefully by returning `null` on non-auth errors so manual tag entry always remains usable.
 * Re-throws `AbortError` and fatal `401` / `403 project_forbidden` errors.
 */
export async function fetchProjectSearchFacets(
  project: string,
  params: FacetsQueryParams,
  token: string,
  signal?: AbortSignal,
  opts: SearchFetchOptions = {},
): Promise<ExecutionFacetsResponseDto | null> {
  const apiBase = (opts.apiBase ?? resolvePortfolioApiBase()).replace(/\/$/, '');
  const fetchImpl = opts.fetchImpl ?? ((input, init) => fetch(input, init));
  const q = new URLSearchParams();
  // BFF contract (`validation.ts:904`): requesting values with `key` requires `source='launch'|'item'`.
  const source = params.key && params.source === 'both' ? 'launch' : params.source;
  q.set('source', source);
  if (params.key) q.set('key', params.key);
  if (params.q && params.q.trim().length > 0) q.set('q', params.q.trim().slice(0, 100));
  if (typeof params.limit === 'number' && params.limit >= 1 && params.limit <= 50) {
    q.set('limit', String(Math.trunc(params.limit)));
  }
  if (params.refresh) q.set('refresh', '1');
  const url = `${apiBase}/projects/${encodeURIComponent(project)}/executions/facets?${q.toString()}`;

  try {
    return await performSearchGet<ExecutionFacetsResponseDto>(
      url,
      token,
      signal,
      opts.timeoutMs ?? DEFAULT_FACETS_TIMEOUT_MS,
      fetchImpl,
    );
  } catch (err) {
    if (isAbortLikeError(err)) throw err;
    if (err instanceof SearchApiError && err.isFatalAuth) throw err;
    return null;
  }
}

/**
 * Executes `GET /portfolio/api/projects/:project/items/:itemId/evidence?launchId=<id>&mode=search_preview`.
 * Preserves structured `403 item_forbidden` and `404 target_*` errors without marking them fatal auth.
 */
export async function fetchSearchPreviewEvidence(
  project: string,
  itemId: number,
  launchId: number,
  token: string,
  signal?: AbortSignal,
  opts: SearchFetchOptions = {},
): Promise<SearchPreviewEvidenceResponseDto> {
  const apiBase = (opts.apiBase ?? resolvePortfolioApiBase()).replace(/\/$/, '');
  const fetchImpl = opts.fetchImpl ?? ((input, init) => fetch(input, init));
  const q = new URLSearchParams({
    launchId: String(launchId),
    mode: 'search_preview',
  });
  const url = `${apiBase}/projects/${encodeURIComponent(project)}/items/${encodeURIComponent(String(itemId))}/evidence?${q.toString()}`;
  return performSearchGet<SearchPreviewEvidenceResponseDto>(
    url,
    token,
    signal,
    opts.timeoutMs ?? DEFAULT_PREVIEW_TIMEOUT_MS,
    fetchImpl,
  );
}
