/**
 * Fixed-origin, GET-only ReportPortal REST transport for the Option B BFF.
 *
 * Security invariants:
 * - Fixed upstream origin configured at startup (never accepts caller-supplied URLs).
 * - Fixed GET route allowlist (`/info`, `/users`, `/v1/project/{project}`,
 *   `/v1/{project}/launch*`, `/v1/{project}/item*`, `/v1/{project}/log`).
 * - Rejects HTTP 3xx redirects (`redirect: 'manual'`) so Bearer tokens are never forwarded
 *   to another destination.
 * - Bounded per-request timeouts + caller AbortSignal propagation for cancellation.
 * - Never logs raw tokens or proxies raw upstream error bodies.
 * - Enforces verified RP 5.15.6 safeguards:
 *   - Rejects prohibited sorts (`duration`, `endTime`, `issueType`) that crash RP with HTTP 500.
 *   - Bounds item page size <= 300 and history depth 1..30 (RP rejects 31 with HTTP 409).
 */

export class RpUpstreamError extends Error {
  constructor(
    public readonly code:
      | 'unauthorized'
      | 'forbidden'
      | 'redirect_rejected'
      | 'timeout'
      | 'aborted'
      | 'http'
      | 'invalid_json'
      | 'network',
    public readonly httpStatus: number,
    message: string,
  ) {
    super(message);
    this.name = 'RpUpstreamError';
  }
}

export interface RpClientOptions {
  /** Fixed upstream origin, e.g. `http://reportportal-api.reportportal.svc.cluster.local:8585`. */
  upstreamOrigin: string;
  /** Configured upstream API prefix (verified `/api` on rp-2607 `reportportal-api:8585`). */
  apiBasePath?: string;
  /** Per-request timeout in ms (default 8000). */
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export interface RpUserResponse {
  userId: string;
  fullName?: string;
  userRole?: string;
  assignedProjects?: Record<string, { projectId?: number; projectRole?: string; entryType?: string }>;
}

export interface RpInfoResponse {
  build?: { version?: string; name?: string };
}

export interface RpPageMeta {
  number: number;
  size: number;
  totalElements: number;
  totalPages: number;
}

export interface RpLaunchPageResponse {
  content: unknown[];
  page: RpPageMeta;
}

export interface RpItemPageResponse {
  content: unknown[];
  page: RpPageMeta;
}

export interface RpProjectSubtypeRaw {
  id?: number;
  locator: string;
  typeRef: string;
  longName: string;
  shortName: string;
  color: string;
}

export interface RpProjectConfigResponse {
  projectId?: number;
  projectName?: string;
  configuration?: {
    subTypes?: Record<string, RpProjectSubtypeRaw[]>;
  };
}

export interface RpHistoryEntryRaw {
  groupingField?: string | number;
  resources?: unknown[];
}

export interface RpItemHistoryResponse {
  content: RpHistoryEntryRaw[];
  page?: RpPageMeta;
}

export interface RpLogPageResponse {
  content: unknown[];
  page?: RpPageMeta;
}

export interface RpClusterPageResponse {
  content: Array<{
    id?: number;
    index?: number;
    launchId?: number;
    message?: string;
    matchedTests?: number;
  }>;
}

const SAFE_PROJECT_RE = /^[a-zA-Z0-9_.-]+$/;
const FORBIDDEN_ITEM_SORT_RE = /\b(duration|endTime|issueType)\b/i;
/** Permanently banned upstream ReportPortal 5.15.6 paths (Path A, Path E cross-project leak, mixed keys/all). */
const BANNED_UPSTREAM_PATH_RE = /\/item\/(?:search|statistics|attribute\/keys\/all)(?:$|\/|\?)/i;

function normalizeOrigin(origin: string): string {
  const parsed = new URL(origin);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`RP_UPSTREAM_URL must be http or https (got ${parsed.protocol})`);
  }
  return parsed.origin;
}

function normalizeBasePath(basePath: string): string {
  const trimmed = basePath.trim();
  if (!trimmed || trimmed === '/') return '';
  return `/${trimmed.replace(/^\/+|\/+$/g, '')}`;
}

function assertValidProject(project: string): void {
  if (!SAFE_PROJECT_RE.test(project)) {
    throw new RpUpstreamError('http', 400, 'Invalid project identifier');
  }
}

function assertPositiveInt(value: number, label: string): number {
  const n = Math.floor(value);
  if (!Number.isFinite(n) || n <= 0) {
    throw new RpUpstreamError('http', 400, `Invalid ${label}`);
  }
  return n;
}

function parsePageMeta(rawPage: unknown, fallbackPage: number, fallbackSize: number, fallbackLen: number): RpPageMeta {
  const p = typeof rawPage === 'object' && rawPage !== null ? (rawPage as Record<string, unknown>) : {};
  const number = typeof p.number === 'number' && Number.isFinite(p.number) ? p.number : fallbackPage;
  const size = typeof p.size === 'number' && Number.isFinite(p.size) ? p.size : fallbackSize;
  const totalElements =
    typeof p.totalElements === 'number' && Number.isFinite(p.totalElements) ? p.totalElements : fallbackLen;
  const totalPages =
    typeof p.totalPages === 'number' && Number.isFinite(p.totalPages)
      ? p.totalPages
      : Math.ceil(totalElements / Math.max(size, 1));
  return { number, size, totalElements, totalPages };
}

export interface RpSearchItemPageResponse {
  content: unknown[];
  page: RpPageMeta;
  /** True only when upstream explicitly included a numeric `page.totalElements`. */
  hasExplicitTotal: boolean;
}

export interface RpFilterPageResponse {
  content: unknown[];
  page?: RpPageMeta;
}

export class ReportPortalClient {
  private readonly origin: string;
  private readonly basePath: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(opts: RpClientOptions) {
    this.origin = normalizeOrigin(opts.upstreamOrigin);
    this.basePath = normalizeBasePath(opts.apiBasePath ?? '/api');
    this.timeoutMs = opts.timeoutMs ?? 8_000;
    this.fetchImpl = opts.fetchImpl ?? ((input, init) => fetch(input, init));
  }

  /** Normalized upstream API path prefix (e.g. `/api`), used for exact URL ASCII byte budgeting. */
  getApiBasePath(): string {
    return this.basePath;
  }

  private async getJsonRaw<T>(
    relativePath: string,
    token?: string,
    rawQuery?: string,
    signal?: AbortSignal,
    timeoutOverrideMs?: number,
  ): Promise<T> {
    if (BANNED_UPSTREAM_PATH_RE.test(relativePath)) {
      throw new RpUpstreamError('http', 400, 'Banned ReportPortal upstream endpoint blocked');
    }
    if (signal?.aborted) {
      throw new RpUpstreamError('aborted', 499, 'Upstream ReportPortal request canceled');
    }

    const qs = rawQuery && rawQuery.length > 0 ? `?${rawQuery}` : '';
    const url = `${this.origin}${this.basePath}${relativePath}${qs}`;
    const controller = new AbortController();
    let timedOut = false;
    const effectiveTimeout = Math.max(100, timeoutOverrideMs ?? this.timeoutMs);
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, effectiveTimeout);

    const onExternalAbort = () => controller.abort();
    signal?.addEventListener('abort', onExternalAbort, { once: true });

    const headers: Record<string, string> = { Accept: 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;

    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method: 'GET',
        headers,
        redirect: 'manual',
        signal: controller.signal,
      });
    } catch {
      if (signal?.aborted) {
        throw new RpUpstreamError('aborted', 499, 'Upstream ReportPortal request canceled');
      }
      if (timedOut) {
        throw new RpUpstreamError('timeout', 504, 'Upstream ReportPortal request timed out');
      }
      throw new RpUpstreamError('network', 502, 'Upstream ReportPortal network failure');
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onExternalAbort);
    }

    if (response.status >= 300 && response.status < 400) {
      throw new RpUpstreamError('redirect_rejected', 502, 'Upstream ReportPortal redirect rejected');
    }
    if (response.status === 401) {
      throw new RpUpstreamError('unauthorized', 401, 'ReportPortal authentication required');
    }
    if (response.status === 403) {
      throw new RpUpstreamError('forbidden', 403, 'ReportPortal access denied');
    }
    if (!response.ok) {
      throw new RpUpstreamError('http', response.status, `Upstream ReportPortal returned HTTP ${response.status}`);
    }

    try {
      return (await response.json()) as T;
    } catch {
      throw new RpUpstreamError('invalid_json', 502, 'Upstream ReportPortal returned invalid JSON');
    }
  }

  private async getJson<T>(
    relativePath: string,
    token?: string,
    query?: URLSearchParams,
    signal?: AbortSignal,
    timeoutOverrideMs?: number,
  ): Promise<T> {
    const rawQuery = query && query.toString() ? query.toString() : undefined;
    return this.getJsonRaw<T>(relativePath, token, rawQuery, signal, timeoutOverrideMs);
  }

  /** Public endpoint: `/api/info` (used to detect live service-api version for link builder). */
  async getInfo(signal?: AbortSignal, timeoutOverrideMs?: number): Promise<RpInfoResponse> {
    const data = await this.getJson<unknown>('/info', undefined, undefined, signal, timeoutOverrideMs);
    if (typeof data !== 'object' || data === null) {
      throw new RpUpstreamError('invalid_json', 502, 'Invalid /info payload');
    }
    return data as RpInfoResponse;
  }

  /** Authenticated viewer identity and `assignedProjects`: `GET /api/users`. */
  async getCurrentUser(token: string, signal?: AbortSignal, timeoutOverrideMs?: number): Promise<RpUserResponse> {
    const data = await this.getJson<unknown>('/users', token, undefined, signal, timeoutOverrideMs);
    if (typeof data !== 'object' || data === null || typeof (data as Record<string, unknown>).userId !== 'string') {
      throw new RpUpstreamError('invalid_json', 502, 'Invalid /users payload');
    }
    return data as RpUserResponse;
  }

  /** Project configuration including dynamic custom defect subtypes: `GET /api/v1/project/{project}`. */
  async getProject(
    project: string,
    token: string,
    signal?: AbortSignal,
    timeoutOverrideMs?: number,
  ): Promise<RpProjectConfigResponse> {
    assertValidProject(project);
    const data = await this.getJson<unknown>(
      `/v1/project/${encodeURIComponent(project)}`,
      token,
      undefined,
      signal,
      timeoutOverrideMs,
    );
    if (typeof data !== 'object' || data === null) {
      throw new RpUpstreamError('invalid_json', 502, 'Invalid project payload');
    }
    return data as RpProjectConfigResponse;
  }

  /**
   * Project launch list: `GET /api/v1/{project}/launch`.
   * Never uses `/launch/latest` (which groups by launch name, not reporting stream).
   */
  async listLaunches(
    project: string,
    token: string,
    params: {
      compositeAttributes?: string[];
      status?: string;
      sort?: string;
      page: number;
      size: number;
    },
    signal?: AbortSignal,
  ): Promise<RpLaunchPageResponse> {
    assertValidProject(project);
    const boundedSize = Math.max(1, Math.min(300, Math.floor(params.size)));
    const q = new URLSearchParams();
    if (params.compositeAttributes && params.compositeAttributes.length > 0) {
      q.set('filter.has.compositeAttribute', params.compositeAttributes.join(','));
    }
    if (params.status) q.set('filter.eq.status', params.status);
    if (params.sort) q.set('page.sort', params.sort);
    q.set('page.page', String(Math.max(1, Math.floor(params.page))));
    q.set('page.size', String(boundedSize));

    const data = await this.getJson<unknown>(`/v1/${encodeURIComponent(project)}/launch`, token, q, signal);
    if (typeof data !== 'object' || data === null) {
      throw new RpUpstreamError('invalid_json', 502, 'Invalid launch page response');
    }
    const rec = data as Record<string, unknown>;
    if (!Array.isArray(rec.content)) {
      throw new RpUpstreamError('invalid_json', 502, 'Launch page missing content array');
    }
    if (typeof rec.page !== 'object' || rec.page === null) {
      throw new RpUpstreamError('invalid_json', 502, 'Launch page missing page metadata');
    }
    return {
      content: rec.content,
      page: parsePageMeta(rec.page, params.page, boundedSize, rec.content.length),
    };
  }

  /**
   * Diagnostic DEBUG-mode launches: `GET /api/v1/{project}/launch/mode`.
   * Strictly isolated into Diagnostic/Excluded views, never formal quality cohorts.
   */
  async listDebugLaunches(
    project: string,
    token: string,
    params: { page?: number; size?: number; sort?: string } = {},
    signal?: AbortSignal,
  ): Promise<RpLaunchPageResponse> {
    assertValidProject(project);
    const page = Math.max(1, Math.floor(params.page ?? 1));
    const boundedSize = Math.max(1, Math.min(100, Math.floor(params.size ?? 30)));
    const q = new URLSearchParams();
    q.set('filter.eq.mode', 'DEBUG');
    if (params.sort) q.set('page.sort', params.sort);
    q.set('page.page', String(page));
    q.set('page.size', String(boundedSize));

    const data = await this.getJson<unknown>(`/v1/${encodeURIComponent(project)}/launch/mode`, token, q, signal);
    if (typeof data !== 'object' || data === null) {
      throw new RpUpstreamError('invalid_json', 502, 'Invalid debug launch page response');
    }
    const rec = data as Record<string, unknown>;
    if (!Array.isArray(rec.content)) {
      throw new RpUpstreamError('invalid_json', 502, 'Debug launch page missing content array');
    }
    return {
      content: rec.content,
      page: parsePageMeta(rec.page, page, boundedSize, rec.content.length),
    };
  }

  /** Single launch detail: `GET /api/v1/{project}/launch/{launchId}`. */
  async getLaunch(
    project: string,
    launchId: number,
    token: string,
    signal?: AbortSignal,
    timeoutOverrideMs?: number,
  ): Promise<unknown> {
    assertValidProject(project);
    const id = assertPositiveInt(launchId, 'launchId');
    return this.getJson<unknown>(
      `/v1/${encodeURIComponent(project)}/launch/${id}`,
      token,
      undefined,
      signal,
      timeoutOverrideMs,
    );
  }

  /**
   * Single-launch Test Item listing: `GET /api/v1/{project}/item`.
   * Verified RP 5.15.6 guardrails:
   * - Requires single `launchId` (`filter.in.launchId` returns HTTP 400).
   * - Blocks `duration` / `endTime` / `issueType` sorts (HTTP 500 PostgreSQL GROUP BY bug).
   * - Bounds `page.size <= 300`.
   */
  async listItems(
    project: string,
    token: string,
    params: {
      launchId: number;
      hasStats?: boolean;
      hasChildren?: boolean;
      hasRetries?: boolean;
      status?: string;
      sort?: string;
      page: number;
      size: number;
    },
    signal?: AbortSignal,
  ): Promise<RpItemPageResponse> {
    assertValidProject(project);
    const launchId = assertPositiveInt(params.launchId, 'launchId');
    if (params.sort && FORBIDDEN_ITEM_SORT_RE.test(params.sort)) {
      throw new RpUpstreamError('http', 400, 'Forbidden RP 5.15.6 item sort parameter');
    }
    const boundedSize = Math.max(1, Math.min(300, Math.floor(params.size)));
    const q = new URLSearchParams();
    q.set('filter.eq.launchId', String(launchId));
    if (typeof params.hasStats === 'boolean') q.set('filter.eq.hasStats', String(params.hasStats));
    if (typeof params.hasChildren === 'boolean') q.set('filter.eq.hasChildren', String(params.hasChildren));
    if (typeof params.hasRetries === 'boolean') q.set('filter.eq.hasRetries', String(params.hasRetries));
    if (params.status) q.set('filter.eq.status', params.status);
    if (params.sort) q.set('page.sort', params.sort);
    q.set('page.page', String(Math.max(1, Math.floor(params.page))));
    q.set('page.size', String(boundedSize));

    const data = await this.getJson<unknown>(`/v1/${encodeURIComponent(project)}/item`, token, q, signal);
    if (typeof data !== 'object' || data === null) {
      throw new RpUpstreamError('invalid_json', 502, 'Invalid item page response');
    }
    const rec = data as Record<string, unknown>;
    if (!Array.isArray(rec.content)) {
      throw new RpUpstreamError('invalid_json', 502, 'Item page missing content array');
    }
    return {
      content: rec.content,
      page: parsePageMeta(rec.page, params.page, boundedSize, rec.content.length),
    };
  }

  /** Single test item detail: `GET /api/v1/{project}/item/{itemId}`. */
  async getItem(
    project: string,
    itemId: number,
    token: string,
    signal?: AbortSignal,
    timeoutOverrideMs?: number,
  ): Promise<unknown> {
    assertValidProject(project);
    const id = assertPositiveInt(itemId, 'itemId');
    return this.getJson<unknown>(
      `/v1/${encodeURIComponent(project)}/item/${id}`,
      token,
      undefined,
      signal,
      timeoutOverrideMs,
    );
  }

  /**
   * Statistical item attribute key discovery: `GET /api/v1/{project}/item/attribute/keys`.
   * Verified DC-05: requires `filter.cnt.attributeKey=` (never uses `/item/step/attribute/keys`).
   */
  async listItemAttributeKeys(
    project: string,
    launchId: number,
    token: string,
    signal?: AbortSignal,
  ): Promise<string[]> {
    assertValidProject(project);
    const id = assertPositiveInt(launchId, 'launchId');
    const q = new URLSearchParams();
    q.set('launch', String(id));
    q.set('filter.cnt.attributeKey', '');
    const data = await this.getJson<unknown>(`/v1/${encodeURIComponent(project)}/item/attribute/keys`, token, q, signal);
    if (!Array.isArray(data)) return [];
    return data.filter((k): k is string => typeof k === 'string' && k.trim().length > 0);
  }

  /**
   * Native item history (`GET /api/v1/{project}/item/history`), strictly capped at `historyDepth <= 30`.
   * Callers MUST post-filter `resources[]` by exact `testCaseId` and eligible cohort launch IDs.
   */
  async getItemHistory(
    project: string,
    token: string,
    params: {
      itemId?: number;
      launchId?: number;
      status?: string;
      hasStats?: boolean;
      hasChildren?: boolean;
      historyDepth: number;
      type?: 'table' | 'line';
      page?: number;
      size?: number;
    },
    signal?: AbortSignal,
  ): Promise<RpItemHistoryResponse> {
    assertValidProject(project);
    const depth = Math.max(1, Math.min(30, Math.floor(params.historyDepth)));
    const q = new URLSearchParams();
    if (params.itemId !== undefined) {
      q.set('filter.eq.id', String(assertPositiveInt(params.itemId, 'itemId')));
    }
    if (params.launchId !== undefined) {
      q.set('filter.eq.launchId', String(assertPositiveInt(params.launchId, 'launchId')));
    }
    if (params.status) q.set('filter.eq.status', params.status);
    if (typeof params.hasStats === 'boolean') q.set('filter.eq.hasStats', String(params.hasStats));
    if (typeof params.hasChildren === 'boolean') q.set('filter.eq.hasChildren', String(params.hasChildren));
    q.set('historyDepth', String(depth));
    q.set('type', params.type ?? 'table');
    if (params.page !== undefined) q.set('page.page', String(Math.max(1, Math.floor(params.page))));
    if (params.size !== undefined) q.set('page.size', String(Math.max(1, Math.min(100, Math.floor(params.size)))));

    const data = await this.getJson<unknown>(`/v1/${encodeURIComponent(project)}/item/history`, token, q, signal);
    if (typeof data !== 'object' || data === null) {
      throw new RpUpstreamError('invalid_json', 502, 'Invalid item history response');
    }
    const rec = data as Record<string, unknown>;
    if (!Array.isArray(rec.content)) {
      throw new RpUpstreamError('invalid_json', 502, 'Item history missing content array');
    }
    return {
      content: rec.content as RpHistoryEntryRaw[],
      page: rec.page ? parsePageMeta(rec.page, params.page ?? 1, params.size ?? 50, rec.content.length) : undefined,
    };
  }

  /** On-demand log excerpts for Evidence Inspector: `GET /api/v1/{project}/log?filter.eq.item={itemId}`. */
  async listItemLogs(
    project: string,
    itemId: number,
    token: string,
    params: { size?: number; timeoutMs?: number } = {},
    signal?: AbortSignal,
  ): Promise<RpLogPageResponse> {
    assertValidProject(project);
    const id = assertPositiveInt(itemId, 'itemId');
    const size = Math.max(1, Math.min(50, Math.floor(params.size ?? 20)));
    const q = new URLSearchParams();
    q.set('filter.eq.item', String(id));
    q.set('page.size', String(size));
    q.set('page.sort', 'logTime,DESC');

    const data = await this.getJson<unknown>(
      `/v1/${encodeURIComponent(project)}/log`,
      token,
      q,
      signal,
      params.timeoutMs,
    );
    if (typeof data !== 'object' || data === null) {
      throw new RpUpstreamError('invalid_json', 502, 'Invalid log response');
    }
    const rec = data as Record<string, unknown>;
    return {
      content: Array.isArray(rec.content) ? rec.content : [],
      page: rec.page ? parsePageMeta(rec.page, 1, size, Array.isArray(rec.content) ? rec.content.length : 0) : undefined,
    };
  }

  /** Optional native unique error clusters: `GET /api/v1/{project}/launch/cluster/{launchId}`. */
  async listLaunchClusters(
    project: string,
    launchId: number,
    token: string,
    signal?: AbortSignal,
  ): Promise<RpClusterPageResponse> {
    assertValidProject(project);
    const id = assertPositiveInt(launchId, 'launchId');
    const data = await this.getJson<unknown>(
      `/v1/${encodeURIComponent(project)}/launch/cluster/${id}`,
      token,
      undefined,
      signal,
    );
    if (typeof data !== 'object' || data === null) return { content: [] };
    const rec = data as Record<string, unknown>;
    return {
      content: Array.isArray(rec.content) ? (rec.content as RpClusterPageResponse['content']) : [],
    };
  }

  // --- V3 Cross-Launch Search read-only GET methods (never calls banned Path A/E or mixed keys/all) ---

  /** Lookup project Saved Filters by exact name: `GET /api/v1/{project}/filter?filter.eq.name=...`. */
  async listFiltersByName(
    project: string,
    name: string,
    token: string,
    opts: { size?: number; signal?: AbortSignal; timeoutMs?: number } = {},
  ): Promise<RpFilterPageResponse> {
    assertValidProject(project);
    const size = Math.max(1, Math.min(20, Math.floor(opts.size ?? 5)));
    const rawQuery = `filter.eq.name=${encodeURIComponent(name)}&page.size=${size}`;
    const data = await this.getJsonRaw<unknown>(
      `/v1/${encodeURIComponent(project)}/filter`,
      token,
      rawQuery,
      opts.signal,
      opts.timeoutMs,
    );
    if (typeof data !== 'object' || data === null) {
      throw new RpUpstreamError('invalid_json', 502, 'Invalid filter list response');
    }
    const rec = data as Record<string, unknown>;
    if (!Array.isArray(rec.content)) {
      throw new RpUpstreamError('invalid_json', 502, 'Filter list missing content array');
    }
    return {
      content: rec.content,
      page: rec.page ? parsePageMeta(rec.page, 1, size, rec.content.length) : undefined,
    };
  }

  /** Fetch a single Saved Filter by numeric ID: `GET /api/v1/{project}/filter/{filterId}`. */
  async getFilterById(
    project: string,
    filterId: number,
    token: string,
    opts: { signal?: AbortSignal; timeoutMs?: number } = {},
  ): Promise<unknown> {
    assertValidProject(project);
    const id = assertPositiveInt(filterId, 'filterId');
    const data = await this.getJsonRaw<unknown>(
      `/v1/${encodeURIComponent(project)}/filter/${id}`,
      token,
      undefined,
      opts.signal,
      opts.timeoutMs,
    );
    if (typeof data !== 'object' || data === null) {
      throw new RpUpstreamError('invalid_json', 502, 'Invalid filter response');
    }
    return data;
  }

  /**
   * Read-only launch resolution with caller-encoded RFC 3986 query string (preserving `,` delimiter):
   * `GET /api/v1/{project}/launch?{rawQuery}`.
   */
  async searchLaunchesRaw(
    project: string,
    rawQuery: string,
    token: string,
    opts: { fallbackPage?: number; fallbackSize?: number; signal?: AbortSignal; timeoutMs?: number } = {},
  ): Promise<RpLaunchPageResponse> {
    assertValidProject(project);
    const data = await this.getJsonRaw<unknown>(
      `/v1/${encodeURIComponent(project)}/launch`,
      token,
      rawQuery,
      opts.signal,
      opts.timeoutMs,
    );
    if (typeof data !== 'object' || data === null) {
      throw new RpUpstreamError('invalid_json', 502, 'Invalid launch page response');
    }
    const rec = data as Record<string, unknown>;
    if (!Array.isArray(rec.content)) {
      throw new RpUpstreamError('invalid_json', 502, 'Launch page missing content array');
    }
    if (typeof rec.page !== 'object' || rec.page === null) {
      throw new RpUpstreamError('invalid_json', 502, 'Launch page missing page metadata');
    }
    return {
      content: rec.content,
      page: parsePageMeta(rec.page, opts.fallbackPage ?? 1, opts.fallbackSize ?? 200, rec.content.length),
    };
  }

  /**
   * Read-only item query with pre-budgeted RFC 3986 query string (`<= 4,096` ASCII bytes for Strategy A+,
   * or single-launch `filter.eq.launchId` for Path D): `GET /api/v1/{project}/item?{rawQuery}`.
   */
  async searchItemsRaw(
    project: string,
    rawQuery: string,
    token: string,
    opts: { fallbackPage?: number; fallbackSize?: number; signal?: AbortSignal; timeoutMs?: number } = {},
  ): Promise<RpSearchItemPageResponse> {
    assertValidProject(project);
    if (FORBIDDEN_ITEM_SORT_RE.test(rawQuery.split('&').filter((p) => p.startsWith('page.sort=')).join('&'))) {
      throw new RpUpstreamError('http', 400, 'Forbidden RP 5.15.6 item sort parameter');
    }
    const data = await this.getJsonRaw<unknown>(
      `/v1/${encodeURIComponent(project)}/item`,
      token,
      rawQuery,
      opts.signal,
      opts.timeoutMs,
    );
    if (typeof data !== 'object' || data === null) {
      throw new RpUpstreamError('invalid_json', 502, 'Invalid item page response');
    }
    const rec = data as Record<string, unknown>;
    if (!Array.isArray(rec.content)) {
      throw new RpUpstreamError('invalid_json', 502, 'Item page missing content array');
    }
    const rawPage = typeof rec.page === 'object' && rec.page !== null ? (rec.page as Record<string, unknown>) : null;
    const hasExplicitTotal = Boolean(rawPage && typeof rawPage.totalElements === 'number' && Number.isFinite(rawPage.totalElements));
    return {
      content: rec.content,
      page: parsePageMeta(rec.page, opts.fallbackPage ?? 1, opts.fallbackSize ?? 50, rec.content.length),
      hasExplicitTotal,
    };
  }

  /** Launch-only attribute keys autocomplete (`GET /api/v1/{project}/launch/attribute/keys`). */
  async listLaunchAttributeKeys(
    project: string,
    q: string,
    token: string,
    opts: { signal?: AbortSignal; timeoutMs?: number } = {},
  ): Promise<string[]> {
    assertValidProject(project);
    const rawQuery = `filter.cnt.attributeKey=${encodeURIComponent(q)}`;
    const data = await this.getJsonRaw<unknown>(
      `/v1/${encodeURIComponent(project)}/launch/attribute/keys`,
      token,
      rawQuery,
      opts.signal,
      opts.timeoutMs,
    );
    if (!Array.isArray(data)) {
      throw new RpUpstreamError('invalid_json', 502, 'Invalid launch attribute keys response');
    }
    return data.filter((k): k is string => typeof k === 'string' && k.length > 0);
  }

  /** Launch-only attribute values autocomplete (`GET /api/v1/{project}/launch/attribute/values`). */
  async listLaunchAttributeValues(
    project: string,
    key: string,
    q: string,
    token: string,
    opts: { signal?: AbortSignal; timeoutMs?: number } = {},
  ): Promise<string[]> {
    assertValidProject(project);
    const rawQuery = `filter.eq.attributeKey=${encodeURIComponent(key)}&filter.cnt.attributeValue=${encodeURIComponent(q)}`;
    const data = await this.getJsonRaw<unknown>(
      `/v1/${encodeURIComponent(project)}/launch/attribute/values`,
      token,
      rawQuery,
      opts.signal,
      opts.timeoutMs,
    );
    if (!Array.isArray(data)) {
      throw new RpUpstreamError('invalid_json', 502, 'Invalid launch attribute values response');
    }
    return data.filter((v): v is string => typeof v === 'string' && v.length > 0);
  }

  /** Item-only attribute keys autocomplete (`GET /api/v1/{project}/item/attribute/keys` — never `/keys/all`). */
  async listProjectItemAttributeKeys(
    project: string,
    q: string,
    token: string,
    opts: { signal?: AbortSignal; timeoutMs?: number } = {},
  ): Promise<string[]> {
    assertValidProject(project);
    const rawQuery = `filter.cnt.attributeKey=${encodeURIComponent(q)}`;
    const data = await this.getJsonRaw<unknown>(
      `/v1/${encodeURIComponent(project)}/item/attribute/keys`,
      token,
      rawQuery,
      opts.signal,
      opts.timeoutMs,
    );
    if (!Array.isArray(data)) {
      throw new RpUpstreamError('invalid_json', 502, 'Invalid item attribute keys response');
    }
    return data.filter((k): k is string => typeof k === 'string' && k.length > 0);
  }

  /** Item-only attribute values autocomplete (`GET /api/v1/{project}/item/attribute/values`). */
  async listProjectItemAttributeValues(
    project: string,
    key: string,
    q: string,
    token: string,
    opts: { signal?: AbortSignal; timeoutMs?: number } = {},
  ): Promise<string[]> {
    assertValidProject(project);
    const rawQuery = `filter.eq.attributeKey=${encodeURIComponent(key)}&filter.cnt.attributeValue=${encodeURIComponent(q)}`;
    const data = await this.getJsonRaw<unknown>(
      `/v1/${encodeURIComponent(project)}/item/attribute/values`,
      token,
      rawQuery,
      opts.signal,
      opts.timeoutMs,
    );
    if (!Array.isArray(data)) {
      throw new RpUpstreamError('invalid_json', 502, 'Invalid item attribute values response');
    }
    return data.filter((v): v is string => typeof v === 'string' && v.length > 0);
  }
}
