/**
 * Portfolio & Project Quality Intelligence HTTP server:
 * Serves the built React UI under `/portfolio/` and the read-only BFF APIs under `/portfolio/api/*`.
 *
 * Route contract:
 * - GET /portfolio                                         -> 302 Location: /portfolio/
 * - GET /portfolio/healthz                                 -> 200 {"status":"ok"}
 * - GET /portfolio/rp-plugin-manifest.json                 -> 200 REMOTE manifest (Portfolio + Project Quality)
 * - GET /portfolio/api/overview                            -> PortfolioSnapshotDto (unchanged)
 * - GET /portfolio/api/projects/:project/overview          -> ProjectOverviewDto (L1)
 * - GET /portfolio/api/projects/:project/launches/:id/analysis -> LaunchAnalysisDto (L2)
 * - GET /portfolio/api/projects/:project/compare           -> CompareDto (L2)
 * - GET /portfolio/api/projects/:project/items/:id/evidence -> ItemEvidenceDto | SearchPreviewEvidenceResponseDto
 * - GET /portfolio/api/projects/:project/executions/search  -> ExecutionSearchResponseDto (V3 bounded search)
 * - GET /portfolio/api/projects/:project/executions/facets  -> ExecutionFacetsResponseDto (V3 bounded facets)
 * - GET /portfolio/api/projects/:project/history-matrix    -> HistoryMatrixDto (L3 on-demand)
 * - GET /portfolio/api/projects/:project/stability         -> StabilityDto (L3 on-demand)
 * - GET /portfolio/api/*                                   -> 404 JSON (strictly separated from SPA fallback)
 * - GET /portfolio/*                                       -> static assets + SPA fallback
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { extractBearerToken } from './auth';
import { buildRpRemotePluginManifest } from './manifest';
import type { ProjectQualityService } from './project/service';
import { RpUpstreamError } from './rpClient';
import {
  isAbortedError,
  mapUpstreamErrorToSearchError,
  searchError,
  SearchHttpError,
  toSearchErrorBody,
} from './search/errors';
import type { ExecutionSearchService } from './search/service';
import type { PortfolioService } from './service';

export interface PortfolioServerOptions {
  service: PortfolioService;
  projectService?: ProjectQualityService;
  searchService?: ExecutionSearchService;
  isShuttingDown?: () => boolean;
  staticDir: string;
  basePath?: string;
  rpPublicUiUrl?: string;
  logger?: (entry: Record<string, unknown>) => void;
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ico': 'image/x-icon',
};

const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'same-origin',
};

const SEARCH_PRIVATE_HEADERS: Record<string, string> = {
  'Cache-Control': 'private, no-store',
  Pragma: 'no-cache',
  Vary: 'Authorization',
};

const UI_HTML_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'same-origin',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'self'; base-uri 'self'",
};

function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  extraHeaders: Record<string, string> = {},
  headOnly: boolean = false,
): void {
  if (res.writableEnded) return;
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    ...extraHeaders,
  });
  res.end(headOnly ? undefined : payload);
}

function sendSearchError(
  res: ServerResponse,
  err: unknown,
  finishLog: (status: number, extra?: Record<string, unknown>) => void,
  extraLog: Record<string, unknown>,
  deadlineMs: number,
  headOnly: boolean,
): void {
  if (isAbortedError(err)) {
    if (!res.writableEnded) res.end();
    finishLog(499, { ...extraLog, errorCode: 'client_aborted' });
    return;
  }
  const normalized =
    err instanceof SearchHttpError ? err : mapUpstreamErrorToSearchError(err, deadlineMs, 'forbidden');
  const headers: Record<string, string> = { ...SEARCH_PRIVATE_HEADERS };
  if (normalized.httpStatus === 401) headers['WWW-Authenticate'] = 'Bearer';
  if (normalized.httpStatus === 429) {
    headers['Retry-After'] = String(normalized.retryAfterSeconds ?? 2);
  }
  sendJson(res, normalized.httpStatus, toSearchErrorBody(normalized), headers, headOnly);
  // Strictly privacy-safe log fields (never log err.message, query strings, or Authorization!).
  finishLog(normalized.httpStatus, { ...extraLog, errorCode: normalized.errorCode });
}

function safeStaticFile(rootDir: string, relativePath: string): string | null {
  const cleaned = relativePath.replace(/^\/+/, '');
  const resolvedRoot = resolve(rootDir);
  const candidate = resolve(resolvedRoot, normalize(cleaned));
  if (candidate !== resolvedRoot && !candidate.startsWith(`${resolvedRoot}/`)) return null;
  if (!existsSync(candidate)) return null;
  const st = statSync(candidate);
  return st.isFile() ? candidate : null;
}

function parsePositiveIntParam(raw: string | null | undefined): number | null {
  if (!raw) return null;
  if (!/^\d+$/.test(raw.trim())) return null;
  const n = Number.parseInt(raw.trim(), 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function parseIntListParam(raw: string | null): number[] {
  if (!raw) return [];
  const out: number[] = [];
  for (const part of raw.split(',')) {
    const n = parsePositiveIntParam(part);
    if (n !== null && !out.includes(n)) out.push(n);
  }
  return out;
}

function handleUpstreamError(
  res: ServerResponse,
  err: unknown,
  finishLog: (status: number, extra?: Record<string, unknown>) => void,
): void {
  if (err instanceof RpUpstreamError) {
    if (err.code === 'aborted') {
      if (!res.writableEnded) res.end();
      finishLog(499, { reason: 'client_aborted' });
      return;
    }
    if (err.code === 'unauthorized') {
      sendJson(
        res,
        401,
        { error: 'unauthorized', message: 'ReportPortal session rejected' },
        { ...SEARCH_PRIVATE_HEADERS, 'WWW-Authenticate': 'Bearer' },
      );
      finishLog(401, { reason: 'upstream_401' });
      return;
    }
    if (err.code === 'forbidden') {
      sendJson(
        res,
        403,
        { error: 'forbidden', message: 'Viewer is not authorized to access this project' },
        SEARCH_PRIVATE_HEADERS,
      );
      finishLog(403, { reason: 'forbidden' });
      return;
    }
    if (err.code === 'http' && (err.httpStatus === 400 || err.httpStatus === 404)) {
      sendJson(
        res,
        err.httpStatus,
        { error: err.httpStatus === 400 ? 'bad_request' : 'not_found', message: err.message },
        SEARCH_PRIVATE_HEADERS,
      );
      finishLog(err.httpStatus, { reason: 'client_error' });
      return;
    }
    const status = err.code === 'timeout' ? 504 : 502;
    sendJson(
      res,
      status,
      { error: 'upstream_unavailable', message: 'ReportPortal request failed' },
      SEARCH_PRIVATE_HEADERS,
    );
    finishLog(status, { reason: err.code });
    return;
  }
  sendJson(res, 500, { error: 'internal_error', message: 'Quality Intelligence service error' }, SEARCH_PRIVATE_HEADERS);
  finishLog(500);
}

export function createPortfolioServer(opts: PortfolioServerOptions): Server {
  const basePath = (opts.basePath ?? '/portfolio').replace(/\/+$/, '');
  const staticRoot = resolve(opts.staticDir);
  const log = opts.logger ?? ((entry) => process.stdout.write(`${JSON.stringify(entry)}\n`));

  return createServer(async (req: IncomingMessage, res: ServerResponse) => {
    // DEF-QA-S2-005 (H-04): instruct reverse proxies (Traefik) not to reuse keep-alive sockets on a draining pod.
    if (opts.isShuttingDown?.() || opts.searchService?.gate.isShuttingDown()) {
      res.setHeader('Connection', 'close');
    }
    const startedMs = Date.now();
    const method = req.method ?? 'GET';
    const rawUrl = req.url ?? '/';
    const parsed = new URL(rawUrl, 'http://portfolio.local');
    const pathname = parsed.pathname;

    const finishLog = (status: number, extra: Record<string, unknown> = {}) => {
      log({
        ts: new Date().toISOString(),
        method,
        path: pathname,
        status,
        durationMs: Date.now() - startedMs,
        ...extra,
      });
    };

    const headOnly = method === 'HEAD';
    if (method !== 'GET' && method !== 'HEAD') {
      const isSearchRoute = pathname.includes('/executions/');
      if (isSearchRoute) {
        const err = searchError(405, 'method_not_allowed', 'Only GET and HEAD methods are allowed on this read-only endpoint.');
        sendJson(res, 405, toSearchErrorBody(err), { ...SEARCH_PRIVATE_HEADERS, Allow: 'GET, HEAD' });
      } else {
        sendJson(res, 405, { error: 'method_not_allowed' }, { 'Cache-Control': 'no-store', Allow: 'GET, HEAD' });
      }
      finishLog(405, { errorCode: 'method_not_allowed' });
      return;
    }

    if (pathname === basePath) {
      res.writeHead(302, {
        ...SECURITY_HEADERS,
        Location: `${basePath}/${parsed.search}`,
        'Cache-Control': 'no-store',
      });
      res.end();
      finishLog(302);
      return;
    }

    if (pathname === `${basePath}/healthz` || pathname === '/healthz') {
      const draining = Boolean(opts.isShuttingDown?.() || opts.searchService?.gate.isShuttingDown());
      if (draining) {
        sendJson(res, 503, { status: 'draining' }, { 'Cache-Control': 'no-store' }, headOnly);
        finishLog(503, { reason: 'draining' });
        return;
      }
      sendJson(res, 200, { status: 'ok' }, { 'Cache-Control': 'no-store' }, headOnly);
      finishLog(200);
      return;
    }

    if (pathname === `${basePath}/rp-plugin-manifest.json`) {
      const hostHeader = req.headers.host;
      const proto = req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
      const requestOrigin = hostHeader ? `${proto}://${hostHeader}` : undefined;
      const manifest = buildRpRemotePluginManifest({
        publicUiUrl: opts.rpPublicUiUrl ?? '/ui/',
        basePath,
        requestOrigin,
      });
      sendJson(res, 200, manifest, { 'Cache-Control': 'no-store' });
      finishLog(200);
      return;
    }

    // BFF API routes — strictly separated from SPA fallback.
    if (pathname === `${basePath}/api` || pathname.startsWith(`${basePath}/api/`)) {
      const apiSubpath = pathname.slice(`${basePath}/api`.length);

      // Existing Portfolio Overview endpoint (100% preserved).
      if (apiSubpath === '/overview') {
        const token = extractBearerToken(req.headers.authorization);
        if (!token) {
          sendJson(
            res,
            401,
            { error: 'unauthorized', message: 'Bearer session required' },
            { 'Cache-Control': 'private, no-store', Vary: 'Authorization', 'WWW-Authenticate': 'Bearer' },
          );
          finishLog(401, { reason: 'missing_token' });
          return;
        }

        const refresh = parsed.searchParams.get('refresh') === '1' || parsed.searchParams.get('refresh') === 'true';
        try {
          const dto = await opts.service.getOverview(token, { refresh });
          sendJson(res, 200, dto, { 'Cache-Control': 'private, no-store', Vary: 'Authorization' });
          finishLog(200, { streams: dto.streams.length, refresh });
        } catch (err) {
          handleUpstreamError(res, err, finishLog);
        }
        return;
      }

      // Project Quality Intelligence & V3 Cross-Launch Search routes: /api/projects/:project/*
      const projectRouteMatch = /^\/projects\/([^/]+)\/(.+)$/.exec(apiSubpath);
      if (projectRouteMatch && (opts.projectService || opts.searchService)) {
        const tail = projectRouteMatch[2];
        const rawMode = parsed.searchParams.get('mode');
        const isV3SearchContractRoute =
          tail === 'executions/search' ||
          tail === 'executions/facets' ||
          (/^items\/[^/]+\/evidence$/.test(tail) && rawMode !== null && rawMode !== 'full');
        const searchDeadlineMs = opts.searchService?.searchConfig.totalDeadlineMs ?? 12_000;

        let project: string;
        try {
          project = decodeURIComponent(projectRouteMatch[1]);
        } catch {
          if (isV3SearchContractRoute) {
            sendSearchError(
              res,
              searchError(400, 'bad_request', 'Invalid project identifier.', { fields: ['project'] }),
              finishLog,
              {},
              searchDeadlineMs,
              headOnly,
            );
          } else {
            sendJson(res, 400, { error: 'bad_request', message: 'Invalid project identifier' }, SEARCH_PRIVATE_HEADERS, headOnly);
            finishLog(400, { errorCode: 'bad_request' });
          }
          return;
        }

        const token = extractBearerToken(req.headers.authorization);
        if (!token) {
          if (isV3SearchContractRoute) {
            sendSearchError(
              res,
              searchError(401, 'unauthorized', 'Valid ReportPortal session token required.'),
              finishLog,
              { project, reason: 'missing_token' },
              searchDeadlineMs,
              headOnly,
            );
          } else {
            sendJson(
              res,
              401,
              { error: 'unauthorized', message: 'Bearer session required' },
              { ...SEARCH_PRIVATE_HEADERS, 'WWW-Authenticate': 'Bearer' },
              headOnly,
            );
            finishLog(401, { reason: 'missing_token', project });
          }
          return;
        }

        const refresh = parsed.searchParams.get('refresh') === '1' || parsed.searchParams.get('refresh') === 'true';
        const reqAbort = new AbortController();
        const onClose = () => {
          if (!res.writableEnded) reqAbort.abort();
        };
        res.on('close', onClose);

        try {
          // V3 Search: GET /executions/search
          if (tail === 'executions/search' && opts.searchService) {
            try {
              const { dto, logMeta } = await opts.searchService.searchExecutions(token, project, parsed.searchParams, {
                signal: reqAbort.signal,
                startedMs,
              });
              sendJson(res, 200, dto, SEARCH_PRIVATE_HEADERS, headOnly);
              finishLog(200, logMeta);
            } catch (err) {
              sendSearchError(res, err, finishLog, { project }, searchDeadlineMs, headOnly);
            }
            return;
          }

          // V3 Facets: GET /executions/facets
          if (tail === 'executions/facets' && opts.searchService) {
            try {
              const { dto, logMeta } = await opts.searchService.getFacets(token, project, parsed.searchParams, {
                signal: reqAbort.signal,
                startedMs,
              });
              sendJson(res, 200, dto, SEARCH_PRIVATE_HEADERS, headOnly);
              finishLog(200, logMeta);
            } catch (err) {
              sendSearchError(res, err, finishLog, { project }, searchDeadlineMs, headOnly);
            }
            return;
          }

          // 4. On-demand Evidence: /items/:itemId/evidence?launchId=&mode=full|search_preview&baselineId=
          const evAnyMatch = /^items\/([^/]+)\/evidence$/.exec(tail);
          if (evAnyMatch && rawMode !== null && rawMode !== 'full') {
            if (rawMode !== 'search_preview') {
              sendSearchError(
                res,
                searchError(400, 'invalid_parameter', 'mode must be "full" or "search_preview".', { fields: ['mode'] }),
                finishLog,
                { project },
                searchDeadlineMs,
                headOnly,
              );
              return;
            }
            if (!opts.searchService) {
              sendSearchError(
                res,
                searchError(404, 'search_feature_disabled', 'Evidence search preview is not enabled.'),
                finishLog,
                { project },
                searchDeadlineMs,
                headOnly,
              );
              return;
            }
            const itemId = parsePositiveIntParam(evAnyMatch[1]);
            const launchId = parsePositiveIntParam(parsed.searchParams.get('launchId'));
            if (!itemId || !launchId) {
              sendSearchError(
                res,
                searchError(400, 'bad_request', 'Positive integer itemId and launchId query parameter are required.', {
                  fields: [!itemId ? 'itemId' : '', !launchId ? 'launchId' : ''].filter(Boolean),
                }),
                finishLog,
                { project },
                searchDeadlineMs,
                headOnly,
              );
              return;
            }
            try {
              const { dto, logMeta } = await opts.searchService.getSearchPreviewEvidence(token, project, itemId, {
                launchId,
                refresh,
                signal: reqAbort.signal,
                startedMs,
              });
              sendJson(res, 200, dto, SEARCH_PRIVATE_HEADERS, headOnly);
              finishLog(200, logMeta);
            } catch (err) {
              sendSearchError(res, err, finishLog, { project, mode: 'search_preview', itemId, launchId }, searchDeadlineMs, headOnly);
            }
            return;
          }

          if (!opts.projectService) {
            sendJson(res, 404, { error: 'not_found' }, SEARCH_PRIVATE_HEADERS, headOnly);
            finishLog(404, { project });
            return;
          }

          // 1. L1: /overview
          if (tail === 'overview') {
            const dto = await opts.projectService.getProjectOverview(token, project, {
              refresh,
              signal: reqAbort.signal,
            });
            if (opts.searchService) {
              const caps = opts.searchService.getProjectCapabilities(project);
              dto.features = caps;
              dto.capabilities = caps;
            }
            sendJson(res, 200, dto, { 'Cache-Control': 'private, no-store', Vary: 'Authorization' }, headOnly);
            finishLog(200, { project, launches: dto.launches.length, refresh });
            return;
          }

          // 2. L2: /launches/:launchId/analysis
          const analysisMatch = /^launches\/(\d+)\/analysis$/.exec(tail);
          if (analysisMatch) {
            const launchId = parsePositiveIntParam(analysisMatch[1]);
            if (!launchId) {
              sendJson(res, 400, { error: 'bad_request', message: 'Invalid launchId' }, { 'Cache-Control': 'private, no-store' });
              finishLog(400, { project });
              return;
            }
            const rawBase = parsed.searchParams.get('baselineId');
            const baselineId = rawBase === 'none' ? null : parsePositiveIntParam(rawBase) ?? undefined;
            const scopeId = parsed.searchParams.get('scopeId') || undefined;
            const dto = await opts.projectService.getLaunchAnalysis(token, project, launchId, {
              baselineId,
              scopeId,
              refresh,
              signal: reqAbort.signal,
            });
            sendJson(res, 200, dto, { 'Cache-Control': 'private, no-store', Vary: 'Authorization' });
            finishLog(200, { project, launchId, items: dto.items.length, refresh });
            return;
          }

          // 3. L2: /compare?base=&cand=
          if (tail === 'compare') {
            const baseId = parsePositiveIntParam(parsed.searchParams.get('base'));
            const candId = parsePositiveIntParam(parsed.searchParams.get('cand'));
            if (!baseId || !candId) {
              sendJson(
                res,
                400,
                { error: 'bad_request', message: 'Query parameters base and cand must be positive integers' },
                { 'Cache-Control': 'private, no-store' },
              );
              finishLog(400, { project });
              return;
            }
            const dto = await opts.projectService.compareLaunches(token, project, baseId, candId, {
              refresh,
              signal: reqAbort.signal,
            });
            sendJson(res, 200, dto, { 'Cache-Control': 'private, no-store', Vary: 'Authorization' });
            finishLog(200, { project, baseId, candId, rows: dto.rows.length, refresh });
            return;
          }

          // 4. L2 On-demand: /items/:itemId/evidence?launchId=&baselineId=
          const evMatch = /^items\/(\d+)\/evidence$/.exec(tail);
          if (evMatch) {
            const itemId = parsePositiveIntParam(evMatch[1]);
            const launchId = parsePositiveIntParam(parsed.searchParams.get('launchId'));
            if (!itemId || !launchId) {
              sendJson(
                res,
                400,
                { error: 'bad_request', message: 'itemId and launchId query parameter are required' },
                SEARCH_PRIVATE_HEADERS,
                headOnly,
              );
              finishLog(400, { project });
              return;
            }
            const rawBase = parsed.searchParams.get('baselineId');
            const baselineId = rawBase === 'none' ? null : parsePositiveIntParam(rawBase) ?? undefined;
            const dto = await opts.projectService.getItemEvidence(token, project, itemId, {
              launchId,
              baselineId,
              refresh,
              signal: reqAbort.signal,
            });
            sendJson(res, 200, dto, SEARCH_PRIVATE_HEADERS, headOnly);
            finishLog(200, { project, itemId, launchId, mode: 'full', logs: dto.logs.length });
            return;
          }

          // 5. L3 On-demand: /history-matrix?launchIds=...&groupBy=...
          if (tail === 'history-matrix') {
            const launchIds = parseIntListParam(parsed.searchParams.get('launchIds'));
            const groupBy = parsed.searchParams.get('groupBy')?.trim() || 'component';
            if (launchIds.length === 0) {
              sendJson(
                res,
                400,
                { error: 'bad_request', message: 'launchIds query parameter is required' },
                { 'Cache-Control': 'private, no-store' },
              );
              finishLog(400, { project });
              return;
            }
            const dto = await opts.projectService.getHistoryMatrix(token, project, {
              launchIds,
              groupBy,
              refresh,
              signal: reqAbort.signal,
            });
            sendJson(res, 200, dto, { 'Cache-Control': 'private, no-store', Vary: 'Authorization' });
            finishLog(200, { project, runs: dto.loadedLaunchIds.length, groupBy, refresh });
            return;
          }

          // 6. L3 On-demand: /stability?launchIds=...&anchorId=...
          if (tail === 'stability') {
            const launchIds = parseIntListParam(parsed.searchParams.get('launchIds'));
            const anchorLaunchId = parsePositiveIntParam(parsed.searchParams.get('anchorId')) ?? undefined;
            if (launchIds.length === 0) {
              sendJson(
                res,
                400,
                { error: 'bad_request', message: 'launchIds query parameter is required' },
                { 'Cache-Control': 'private, no-store' },
              );
              finishLog(400, { project });
              return;
            }
            const dto = await opts.projectService.getStability(token, project, {
              launchIds,
              anchorLaunchId,
              refresh,
              signal: reqAbort.signal,
            });
            sendJson(res, 200, dto, { 'Cache-Control': 'private, no-store', Vary: 'Authorization' });
            finishLog(200, { project, runs: dto.loadedLaunchIds.length, cases: dto.cases.length, refresh });
            return;
          }

          sendJson(res, 404, { error: 'not_found' }, { 'Cache-Control': 'private, no-store' });
          finishLog(404, { project });
        } catch (err) {
          handleUpstreamError(res, err, finishLog);
        } finally {
          res.off('close', onClose);
        }
        return;
      }

      sendJson(res, 404, { error: 'not_found' }, { 'Cache-Control': 'private, no-store' });
      finishLog(404);
      return;
    }

    // Static UI under /portfolio/
    if (!pathname.startsWith(`${basePath}/`)) {
      sendJson(res, 404, { error: 'not_found' }, { 'Cache-Control': 'no-store' });
      finishLog(404);
      return;
    }

    const rel = pathname.slice(basePath.length + 1);
    const isAssetRequest = rel.startsWith('assets/') || /\.[a-zA-Z0-9]{1,8}$/.test(rel);
    const filePath = rel ? safeStaticFile(staticRoot, rel) : safeStaticFile(staticRoot, 'index.html');

    if (filePath) {
      const ext = extname(filePath).toLowerCase();
      const body = readFileSync(filePath);
      const isHtml = ext === '.html';
      res.writeHead(200, {
        ...(isHtml ? UI_HTML_HEADERS : SECURITY_HEADERS),
        'Content-Type': MIME[ext] ?? 'application/octet-stream',
        'Content-Length': body.byteLength,
        'Cache-Control': isHtml ? 'no-cache' : 'public, max-age=31536000, immutable',
      });
      res.end(method === 'HEAD' ? undefined : body);
      finishLog(200);
      return;
    }

    if (isAssetRequest) {
      sendJson(res, 404, { error: 'asset_not_found' }, { 'Cache-Control': 'no-store' });
      finishLog(404);
      return;
    }

    const indexPath = join(staticRoot, 'index.html');
    if (existsSync(indexPath)) {
      const body = readFileSync(indexPath);
      res.writeHead(200, {
        ...UI_HTML_HEADERS,
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Length': body.byteLength,
        'Cache-Control': 'no-cache',
      });
      res.end(method === 'HEAD' ? undefined : body);
      finishLog(200);
      return;
    }

    sendJson(res, 503, { error: 'ui_bundle_missing' }, { 'Cache-Control': 'no-store' });
    finishLog(503);
  });
}
