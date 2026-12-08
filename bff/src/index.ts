/**
 * Portfolio & Project Quality Intelligence BFF process entrypoint.
 *
 * Includes graceful `SIGTERM` / `SIGINT` drain waiting for any active global cross-launch
 * search slot and `DRAIN_HOLD` window to clear before exiting (Decision 3c / Helm `Recreate`).
 */
import { resolve } from 'node:path';
import { loadPortfolioConfigFile } from './config';
import { ProjectQualityService } from './project/service';
import { ReportPortalClient } from './rpClient';
import { loadSearchConfigFromEnv } from './search/config';
import { ExecutionSearchService } from './search/service';
import { createPortfolioServer } from './server';
import { PortfolioService } from './service';

function requiredEnv(name: string): string {
  const v = process.env[name]?.trim();
  if (!v) throw new Error(`Missing required environment variable: ${name}`);
  return v;
}

function intEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n)) throw new Error(`Invalid integer for ${name}`);
  return n;
}

function writeLog(entry: Record<string, unknown>): void {
  process.stdout.write(`${JSON.stringify(entry)}\n`);
}

function main() {
  const port = intEnv('PORT', 8090);
  const host = process.env.HOST?.trim() || '0.0.0.0';
  const configPath = requiredEnv('PORTFOLIO_CONFIG');
  const upstreamOrigin = requiredEnv('RP_UPSTREAM_URL');
  const apiBasePath = process.env.RP_API_BASE_PATH ?? '/api';
  const rpPublicUiUrl = process.env.RP_PUBLIC_UI_URL?.trim() || '/ui/';
  const basePath = process.env.PORTFOLIO_BASE_PATH?.trim() || '/portfolio';
  const staticDir = resolve(process.env.STATIC_DIR?.trim() || '../prototype/dist');

  const config = loadPortfolioConfigFile(configPath);
  const searchConfig = loadSearchConfigFromEnv(process.env, config.searchAnchorFilters);
  const client = new ReportPortalClient({
    upstreamOrigin,
    apiBasePath,
    timeoutMs: intEnv('RP_TIMEOUT_MS', 10_000),
  });

  const adminSeeAll = process.env.ADMIN_SEE_ALL_PROJECTS === 'true';

  if (searchConfig.maxConcurrent > 1) {
    writeLog({
      ts: new Date().toISOString(),
      level: 'warn',
      event: 'search_unverified_concurrency_enabled',
      searchMaxConcurrent: searchConfig.maxConcurrent,
      note: 'SEARCH_MAX_CONCURRENT > 1 enabled via SEARCH_ALLOW_UNVERIFIED_CONCURRENCY=true; staging ingestion soak required.',
    });
  }

  const service = new PortfolioService({
    config,
    client,
    rpPublicUiUrl,
    cacheTtlMs: intEnv('CACHE_TTL_MS', 0),
    adminSeeAll,
    scanBounds: {
      pageSize: intEnv('SCAN_PAGE_SIZE', 50),
      maxPages: intEnv('SCAN_MAX_PAGES', 10),
      maxScanMs: intEnv('SCAN_MAX_MS', 12_000),
    },
  });

  const searchService = new ExecutionSearchService({
    config,
    searchConfig,
    client,
    rpPublicUiUrl,
    adminSeeAll,
    logger: writeLog,
  });

  const projectService = new ProjectQualityService({
    config,
    client,
    rpPublicUiUrl,
    cacheTtlMs: intEnv('PROJECT_CACHE_TTL_MS', 30_000),
    adminSeeAll,
    getSearchCapabilities: (project) => searchService.getProjectCapabilities(project),
  });

  let shuttingDown = false;
  const server = createPortfolioServer({
    service,
    projectService,
    searchService,
    isShuttingDown: () => shuttingDown,
    staticDir,
    basePath,
    rpPublicUiUrl,
    logger: writeLog,
  });

  server.listen(port, host, () => {
    writeLog({
      ts: new Date().toISOString(),
      event: 'listening',
      host,
      port,
      basePath,
      configuredStreams: config.streams.length,
      rpApiBasePath: apiBasePath,
      searchEnabled: searchConfig.enabled,
      searchAllowedProjectsMode: searchConfig.allowedProjects.mode,
      searchAllowedProjectsCount: searchConfig.allowedProjects.projects.size,
      searchCoordinationMode: searchConfig.coordinationMode,
      searchMaxConcurrent: searchConfig.maxConcurrent,
      searchMaxLaunches: searchConfig.maxLaunches,
      searchMaxEstimatedItems: searchConfig.maxEstimatedItems,
      searchUpstreamTimeoutMs: searchConfig.upstreamTimeoutMs,
      searchTotalDeadlineMs: searchConfig.totalDeadlineMs,
      searchAbortDrainHoldMs: searchConfig.abortDrainHoldMs,
      searchAbortDrainHoldHeavyMs: searchConfig.abortDrainHoldHeavyMs,
      searchAnchorPostCheck: searchConfig.anchorPostCheck,
      searchFacetsEnabled: searchConfig.facetsEnabled,
      searchExpectedAnchorProjectCount: Object.keys(searchConfig.expectedAnchorFilters).length,
    });
  });

  const shutdown = (signalName: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    searchService.gate.beginShutdown();
    writeLog({
      ts: new Date().toISOString(),
      event: 'shutdown_started',
      signal: signalName,
      gateState: searchService.gate.getState(),
    });

    // Hard upper guard well inside Helm terminationGracePeriodSeconds (40s = 5s preStop + 27s guard + 8s headroom).
    const forceTimer = setTimeout(() => {
      writeLog({
        ts: new Date().toISOString(),
        event: 'shutdown_timeout_forced_exit',
        gateState: searchService.gate.getState(),
      });
      process.exit(0);
    }, 27_000);
    if (typeof forceTimer.unref === 'function') forceTimer.unref();

    const serverClosed = new Promise<void>((res) => server.close(() => res()));
    // Close only idle keep-alive sockets immediately after preStop endpoint drain so active requests finish cleanly (DEF-QA-S2-005).
    if (typeof server.closeIdleConnections === 'function') {
      server.closeIdleConnections();
    }
    // Wait up to 24s for any single in-flight search (<=12s) + heavy abort DRAIN_HOLD (<=8s) to settle
    // before exiting so Helm Recreate never overlaps two search-serving pods.
    const gateDrained = searchService.gate.drainForShutdown(24_000);

    void Promise.all([gateDrained, serverClosed]).then(([drainRes]) => {
      clearTimeout(forceTimer);
      searchService.gate.dispose();
      writeLog({
        ts: new Date().toISOString(),
        event: 'shutdown_complete',
        drainedCleanly: drainRes.drainedCleanly,
        stateAtExit: drainRes.stateAtExit,
      });
      process.exit(0);
    });
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main();
