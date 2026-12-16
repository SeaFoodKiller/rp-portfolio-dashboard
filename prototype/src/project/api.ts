/**
 * HTTP client for Project Quality Intelligence V1 (`/portfolio/api/projects/:project/*`).
 *
 * Security & correctness invariants:
 * - Same-origin Bearer auth via `LocalStorageRpSessionAdapter` (never falls back to mock/demo data).
 * - Preserves exact 401 (`PortfolioAuthError`) and 403 (`PortfolioApiError(httpStatus=403)`) errors
 *   so callers immediately clear any protected prior-project state (PD-DI-31, PD-DI-32).
 * - Supports AbortSignal cancellation on every request and chunked L3 progress reporting.
 */
import type {
  CompareDto,
  HistoryMatrixDto,
  ItemEvidenceDto,
  LaunchAnalysisDto,
  ProjectOverviewDto,
  StabilityDto,
} from '../domain/projectTypes';
import { PortfolioApiError, PortfolioAuthError } from '../data/api';
import { resolvePortfolioApiBase } from '../data/apiBase';
import { LocalStorageRpSessionAdapter, type RpSessionAdapter } from '../data/rpSession';

export interface ProjectRequestOpts {
  refresh?: boolean;
  signal?: AbortSignal;
}

export interface L3Progress {
  loaded: number;
  total: number;
  indeterminate?: boolean;
}

export interface ProjectQualityApi {
  getLoginUrl(): string;
  getOverview(project: string, opts?: ProjectRequestOpts): Promise<ProjectOverviewDto>;
  getLaunchAnalysis(
    project: string,
    launchId: number,
    opts?: ProjectRequestOpts & { baselineId?: number | null; scopeId?: string },
  ): Promise<LaunchAnalysisDto>;
  compareLaunches(
    project: string,
    baseId: number,
    candId: number,
    opts?: ProjectRequestOpts,
  ): Promise<CompareDto>;
  getItemEvidence(
    project: string,
    itemId: number,
    launchId: number,
    opts?: ProjectRequestOpts & { baselineId?: number | null },
  ): Promise<ItemEvidenceDto>;
  getHistoryMatrix(
    project: string,
    launchIds: number[],
    groupBy: string,
    opts?: ProjectRequestOpts & { onProgress?: (p: L3Progress) => void },
  ): Promise<HistoryMatrixDto>;
  getStability(
    project: string,
    launchIds: number[],
    anchorLaunchId: number,
    opts?: ProjectRequestOpts & { onProgress?: (p: L3Progress) => void },
  ): Promise<StabilityDto>;
}

export interface HttpProjectQualityApiOptions {
  apiBase?: string;
  timeoutMs?: number;
  l3TimeoutMs?: number;
  session?: RpSessionAdapter;
  fetchImpl?: typeof fetch;
}

function mergeHistoryMatrices(parts: HistoryMatrixDto[], requestedIds: number[]): HistoryMatrixDto {
  const first = parts[0];
  const colById = new Map<number, HistoryMatrixDto['columns'][number]>();
  const rowMap = new Map<string, { label: string; isUnattributed: boolean; cellByLaunch: Map<number, HistoryMatrixDto['rows'][number]['cells'][number]> }>();
  const partialLaunchIds = new Set<number>();
  const warnings: string[] = [];

  for (const part of parts) {
    for (const c of part.columns) colById.set(c.launchId, c);
    for (const pid of part.partialLaunchIds) partialLaunchIds.add(pid);
    for (const w of part.warnings) if (!warnings.includes(w)) warnings.push(w);
    for (const r of part.rows) {
      const entry = rowMap.get(r.key) ?? {
        label: r.label,
        isUnattributed: r.isUnattributed,
        cellByLaunch: new Map(),
      };
      for (const cell of r.cells) {
        entry.cellByLaunch.set(cell.launchId, cell);
      }
      rowMap.set(r.key, entry);
    }
  }

  // Keep chronological order matching requestedIds (or date fallback)
  const orderIndex = new Map(requestedIds.map((id, idx) => [id, idx]));
  const columns = [...colById.values()].sort(
    (a, b) => a.date.localeCompare(b.date) || (orderIndex.get(a.launchId) ?? 0) - (orderIndex.get(b.launchId) ?? 0),
  );

  const orderedKeys = [...rowMap.keys()].sort((a, b) => {
    if (a === '__UNATTRIBUTED__') return 1;
    if (b === '__UNATTRIBUTED__') return -1;
    return a.localeCompare(b);
  });

  const rows = orderedKeys.map((key) => {
    const info = rowMap.get(key)!;
    const cells = columns.map((col) => {
      const hit = info.cellByLaunch.get(col.launchId);
      if (hit) return hit;
      return {
        launchId: col.launchId,
        kind: col.kind === 'incomplete' ? ('incomplete' as const) : ('na' as const),
        total: 0,
        passed: 0,
        failed: 0,
        skipped: 0,
        interrupted: 0,
        passRate: null,
        failShare: null,
        level: 0 as const,
      };
    });
    return { key, label: info.label, isUnattributed: info.isUnattributed, cells };
  });

  const loadedLaunchIds = columns.map((c) => c.launchId);
  return {
    collectedAt: parts[parts.length - 1].collectedAt,
    project: first.project,
    groupBy: first.groupBy,
    requestedLaunchIds: requestedIds,
    loadedLaunchIds,
    partialCohort: parts.some((p) => p.partialCohort) || loadedLaunchIds.length < requestedIds.length,
    partialLaunchIds: [...partialLaunchIds],
    columns,
    rows,
    warnings,
  };
}

export class HttpProjectQualityApi implements ProjectQualityApi {
  private readonly apiBase: string;
  private readonly timeoutMs: number;
  private readonly l3TimeoutMs: number;
  private readonly session: RpSessionAdapter;
  private readonly fetchImpl: typeof fetch;

  constructor(opts: HttpProjectQualityApiOptions = {}) {
    this.apiBase = (opts.apiBase ?? resolvePortfolioApiBase()).replace(/\/$/, '');
    this.timeoutMs = opts.timeoutMs ?? 25_000;
    this.l3TimeoutMs = opts.l3TimeoutMs ?? 90_000;
    this.session = opts.session ?? new LocalStorageRpSessionAdapter();
    this.fetchImpl = opts.fetchImpl ?? ((input, init) => fetch(input, init));
  }

  getLoginUrl(): string {
    return this.session.getLoginUrl();
  }

  private async fetchJson<T>(
    path: string,
    opts?: { signal?: AbortSignal; timeoutMs?: number },
  ): Promise<T> {
    const token = this.session.getBearerToken();
    if (!token) {
      throw new PortfolioAuthError('missing_session', this.session.getLoginUrl());
    }

    const controller = new AbortController();
    let timedOut = false;
    const effectiveTimeout = opts?.timeoutMs ?? this.timeoutMs;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, effectiveTimeout);

    const onExternalAbort = () => controller.abort();
    if (opts?.signal?.aborted) {
      clearTimeout(timer);
      throw new DOMException('Aborted', 'AbortError');
    }
    opts?.signal?.addEventListener('abort', onExternalAbort, { once: true });

    let response: Response;
    try {
      response = await this.fetchImpl(`${this.apiBase}${path}`, {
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
      if (opts?.signal?.aborted) throw err;
      if (timedOut) throw new PortfolioApiError('timeout', `Request timed out after ${effectiveTimeout} ms`);
      throw new PortfolioApiError('network', err instanceof Error ? err.message : 'Network error');
    } finally {
      clearTimeout(timer);
      opts?.signal?.removeEventListener('abort', onExternalAbort);
    }

    if (response.status === 401) {
      throw new PortfolioAuthError('unauthorized', this.session.getLoginUrl());
    }
    if (!response.ok) {
      let detail = `HTTP ${response.status}`;
      try {
        const body = (await response.json()) as { message?: string };
        if (body?.message) detail = body.message;
      } catch {
        // Keep HTTP status fallback
      }
      throw new PortfolioApiError('http', detail, response.status);
    }

    try {
      return (await response.json()) as T;
    } catch {
      throw new PortfolioApiError('invalid_json', 'Quality Intelligence service returned invalid JSON');
    }
  }

  getOverview(project: string, opts?: ProjectRequestOpts): Promise<ProjectOverviewDto> {
    const qs = opts?.refresh ? '?refresh=1' : '';
    return this.fetchJson<ProjectOverviewDto>(
      `/projects/${encodeURIComponent(project)}/overview${qs}`,
      { signal: opts?.signal },
    );
  }

  getLaunchAnalysis(
    project: string,
    launchId: number,
    opts?: ProjectRequestOpts & { baselineId?: number | null; scopeId?: string },
  ): Promise<LaunchAnalysisDto> {
    const q = new URLSearchParams();
    if (opts?.baselineId === null) q.set('baselineId', 'none');
    else if (typeof opts?.baselineId === 'number' && opts.baselineId > 0) q.set('baselineId', String(opts.baselineId));
    if (opts?.scopeId) q.set('scopeId', opts.scopeId);
    if (opts?.refresh) q.set('refresh', '1');
    const qs = q.toString() ? `?${q.toString()}` : '';
    return this.fetchJson<LaunchAnalysisDto>(
      `/projects/${encodeURIComponent(project)}/launches/${launchId}/analysis${qs}`,
      { signal: opts?.signal },
    );
  }

  compareLaunches(
    project: string,
    baseId: number,
    candId: number,
    opts?: ProjectRequestOpts,
  ): Promise<CompareDto> {
    const q = new URLSearchParams({ base: String(baseId), cand: String(candId) });
    if (opts?.refresh) q.set('refresh', '1');
    return this.fetchJson<CompareDto>(
      `/projects/${encodeURIComponent(project)}/compare?${q.toString()}`,
      { signal: opts?.signal },
    );
  }

  getItemEvidence(
    project: string,
    itemId: number,
    launchId: number,
    opts?: ProjectRequestOpts & { baselineId?: number | null },
  ): Promise<ItemEvidenceDto> {
    const q = new URLSearchParams({ launchId: String(launchId) });
    if (opts?.baselineId === null) q.set('baselineId', 'none');
    else if (typeof opts?.baselineId === 'number' && opts.baselineId > 0) q.set('baselineId', String(opts.baselineId));
    if (opts?.refresh) q.set('refresh', '1');
    return this.fetchJson<ItemEvidenceDto>(
      `/projects/${encodeURIComponent(project)}/items/${itemId}/evidence?${q.toString()}`,
      { signal: opts?.signal },
    );
  }

  async getHistoryMatrix(
    project: string,
    launchIds: number[],
    groupBy: string,
    opts?: ProjectRequestOpts & { onProgress?: (p: L3Progress) => void },
  ): Promise<HistoryMatrixDto> {
    const uniqueIds = [...new Set(launchIds)];
    const total = uniqueIds.length;
    if (total === 0) {
      return {
        collectedAt: new Date().toISOString(),
        project,
        groupBy,
        requestedLaunchIds: [],
        loadedLaunchIds: [],
        partialCohort: false,
        partialLaunchIds: [],
        columns: [],
        rows: [],
        warnings: [],
      };
    }

    // Small cohort (<= 4 runs): single crisp request with honest indeterminate start.
    if (total <= 4) {
      opts?.onProgress?.({ loaded: 0, total, indeterminate: true });
      const q = new URLSearchParams({ launchIds: uniqueIds.join(','), groupBy });
      if (opts?.refresh) q.set('refresh', '1');
      const dto = await this.fetchJson<HistoryMatrixDto>(
        `/projects/${encodeURIComponent(project)}/history-matrix?${q.toString()}`,
        { signal: opts?.signal, timeoutMs: this.l3TimeoutMs },
      );
      opts?.onProgress?.({ loaded: dto.loadedLaunchIds.length, total, indeterminate: false });
      return dto;
    }

    // Chunked sequential retrieval (4 runs per batch) provides real completed-run progress
    // and immediate mid-flight cancellation without WebSockets or job queues (§4.3).
    const chunkSize = 4;
    const parts: HistoryMatrixDto[] = [];
    let loaded = 0;
    opts?.onProgress?.({ loaded: 0, total, indeterminate: false });

    for (let i = 0; i < uniqueIds.length; i += chunkSize) {
      if (opts?.signal?.aborted) {
        if (parts.length > 0) {
          const partial = mergeHistoryMatrices(parts, uniqueIds);
          return {
            ...partial,
            partialCohort: true,
            warnings: [...partial.warnings, `Canceled after loading ${loaded} of ${total} runs.`],
          };
        }
        throw new DOMException('Aborted', 'AbortError');
      }
      const slice = uniqueIds.slice(i, i + chunkSize);
      const q = new URLSearchParams({ launchIds: slice.join(','), groupBy });
      if (opts?.refresh) q.set('refresh', '1');
      try {
        const part = await this.fetchJson<HistoryMatrixDto>(
          `/projects/${encodeURIComponent(project)}/history-matrix?${q.toString()}`,
          { signal: opts?.signal, timeoutMs: this.l3TimeoutMs },
        );
        parts.push(part);
        loaded += part.loadedLaunchIds.length;
        opts?.onProgress?.({ loaded: Math.min(loaded, total), total, indeterminate: false });
      } catch (err) {
        if (opts?.signal?.aborted && parts.length > 0) {
          const partial = mergeHistoryMatrices(parts, uniqueIds);
          return {
            ...partial,
            partialCohort: true,
            warnings: [...partial.warnings, `Canceled after loading ${loaded} of ${total} runs.`],
          };
        }
        throw err;
      }
    }

    return mergeHistoryMatrices(parts, uniqueIds);
  }

  async getStability(
    project: string,
    launchIds: number[],
    anchorLaunchId: number,
    opts?: ProjectRequestOpts & { onProgress?: (p: L3Progress) => void },
  ): Promise<StabilityDto> {
    const uniqueIds = [...new Set(launchIds)];
    const total = uniqueIds.length;
    opts?.onProgress?.({ loaded: 0, total, indeterminate: true });

    // For deep expansions (> 12 runs), warm BFF cache in 4-run sequential chunks to provide live run progress.
    if (total > 12) {
      let warmed = 0;
      opts?.onProgress?.({ loaded: 0, total, indeterminate: false });
      for (let i = 0; i < uniqueIds.length; i += 4) {
        if (opts?.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
        const slice = uniqueIds.slice(i, i + 4);
        const wq = new URLSearchParams({ launchIds: slice.join(','), groupBy: '__SUITE__' });
        if (opts?.refresh) wq.set('refresh', '1');
        await this.fetchJson<HistoryMatrixDto>(
          `/projects/${encodeURIComponent(project)}/history-matrix?${wq.toString()}`,
          { signal: opts?.signal, timeoutMs: this.l3TimeoutMs },
        );
        warmed = Math.min(total, warmed + slice.length);
        opts?.onProgress?.({ loaded: warmed, total, indeterminate: false });
      }
    }

    const q = new URLSearchParams({
      launchIds: uniqueIds.join(','),
      anchorId: String(anchorLaunchId),
    });
    if (opts?.refresh && total <= 12) q.set('refresh', '1');

    const dto = await this.fetchJson<StabilityDto>(
      `/projects/${encodeURIComponent(project)}/stability?${q.toString()}`,
      { signal: opts?.signal, timeoutMs: this.l3TimeoutMs },
    );
    opts?.onProgress?.({ loaded: dto.loadedLaunchIds.length, total, indeterminate: false });
    return dto;
  }
}
