/**
 * Comprehensive Stage 2 Vitest suite for V3 Cross-Launch Test Execution Search MVP.
 *
 * Covers:
 * - Default-off feature flag & strict fail-closed `SEARCH_ALLOWED_PROJECTS`
 * - Authz-first middleware ordering (401/403 before flag, validation, cache, semaphore)
 * - Strict parameter whitelist, ABNF two-level tag grammar, and resolved §4.2 decisions 3a–3g
 * - Strategy A+ exact leaf filtering, escaping, `iattr` / `testCaseId` post-filter, refill loop,
 *   5-state `totalAccuracy` from Page 1, PD-DI-05 auto-TI suppression, horizon check, 4,096 B URL trim
 * - Anchor filter integrity, declarative restart registry, and TOCTOU T1/T2/T3 (`TC-AF-01..09`)
 * - Path D bounded fallback (`K <= 18`) serial k-way merge across pages & partial launch failures
 * - Role-aware `effectiveAuthScopeKey` continuation sessions, demotion (`409`), revocation (`403`), caps
 * - Global concurrency gate `c = 1`, `429 search_busy`, abort `DRAIN_HOLD` (`3s`/`5s`), graceful drain
 * - Fast on-demand Evidence Preview (`mode=search_preview`) w/ Decision 3f log caps & 3g siblings
 * - Bounded Launch/Case facets w/ role-scoped cache & graceful degradation
 * - Mandatory headers (`Cache-Control: private, no-store`, `Pragma: no-cache`, `Vary: Authorization`)
 *   and strict redaction of query text, tags, tokens, cursors, and log payloads.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type {
  ExecutionFacetsResponseDto,
  ExecutionSearchResponseDto,
  SearchErrorResponseDto,
  SearchPreviewEvidenceResponseDto,
} from '../../../prototype/src/domain/searchTypes';
import type { ProjectOverviewDto } from '../../../prototype/src/domain/projectTypes';
import { authorizeProjectViewer } from '../auth';
import { parsePortfolioConfig, type PortfolioConfig } from '../config';
import { ProjectQualityService } from '../project/service';
import { ReportPortalClient } from '../rpClient';
import { SearchConcurrencyGate } from '../search/concurrencyGate';
import { createSearchConfig, loadSearchConfigFromEnv, type SearchConfigInput } from '../search/config';
import { SearchSessionStore } from '../search/sessions';
import { ExecutionSearchService } from '../search/service';
import { createPortfolioServer } from '../server';
import { PortfolioService } from '../service';

interface MockUser {
  token: string;
  userId: string;
  fullName?: string;
  userRole: string;
  assignedProjects: Record<string, { projectId: number; projectRole: string; entryType: string }>;
}

interface MockFilter {
  id: number;
  name: string;
  type: string;
  conditions: Array<Record<string, unknown>>;
  orders: Array<Record<string, unknown>>;
}

interface RecordedRequest {
  method: string;
  path: string;
  rawQuery: string;
  target: string;
}

class SearchFakeRpServer {
  private server: Server | null = null;
  public port = 0;
  public users = new Map<string, MockUser>();
  public filtersByProject = new Map<string, MockFilter[]>();
  public launchesByProject = new Map<string, Array<Record<string, unknown>>>();
  public itemsByProject = new Map<string, Array<Record<string, unknown>>>();
  public logsByItem = new Map<number, { content: Array<Record<string, unknown>>; totalElements?: number }>();
  public launchAttrKeys = new Map<string, string[]>();
  public launchAttrValues = new Map<string, Record<string, string[]>>();
  public itemAttrKeys = new Map<string, string[]>();
  public itemAttrValues = new Map<string, Record<string, string[]>>();
  public subtypesByProject = new Map<string, Record<string, unknown[]>>();
  public requests: RecordedRequest[] = [];
  public activeItemRequests = 0;
  public peakItemConcurrency = 0;

  // Test fault hooks
  public onItemRequest?: (url: URL, user: MockUser) => Promise<{ status: number; body?: unknown; delayMs?: number } | null>;
  public onFilterRequest?: (url: URL, user: MockUser) => Promise<{ status: number; body?: unknown } | null>;
  public onLaunchById?: (launchId: number, user: MockUser) => { status: number; body?: unknown } | null;
  public onLogsRequest?: (itemId: number) => { status: number; body?: unknown } | null;
  public onFacetsRequest?: (path: string) => { status: number; body?: unknown } | null;
  public itemDelayMs = 0;
  public forceItemTotalElements: number | null = null;
  public omitItemTotalElements = false;
  public simulateLaunchAttrInheritance = true;
  public hashCollisionGroups: string[][] = [['TC-COL-FB', 'TC-COL-Ea']];
  public horizonTotalOverride: number | null = null;
  public horizonBoundaryLaunch: Record<string, unknown> | null = null;
  public filterIdForbiddenForAll = false;
  public singleLaunchItemForbiddenForAll = false;

  get origin(): string {
    return `http://127.0.0.1:${this.port}`;
  }

  private auth(req: IncomingMessage): MockUser | null {
    const h = req.headers.authorization;
    if (!h || !h.startsWith('Bearer ')) return null;
    return this.users.get(h.slice(7).trim()) ?? null;
  }

  private send(res: ServerResponse, status: number, body: unknown): void {
    if (res.writableEnded || res.destroyed) return;
    const json = JSON.stringify(body);
    res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(json) });
    res.end(json);
  }

  async start(): Promise<void> {
    this.server = createServer(async (req, res) => {
      const rawUrl = req.url ?? '/';
      const qIdx = rawUrl.indexOf('?');
      const path = qIdx >= 0 ? rawUrl.slice(0, qIdx) : rawUrl;
      const rawQuery = qIdx >= 0 ? rawUrl.slice(qIdx + 1) : '';
      const url = new URL(rawUrl, 'http://127.0.0.1');

      this.requests.push({ method: req.method ?? 'GET', path, rawQuery, target: rawUrl });

      // Never allow mutations against upstream
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        this.send(res, 405, { error: 'method_not_allowed' });
        return;
      }

      if (path === '/api/info') {
        this.send(res, 200, { build: { name: 'API Service', version: '5.15.6' } });
        return;
      }

      if (path === '/api/users') {
        const u = this.auth(req);
        if (!u) {
          this.send(res, 401, { error: 'unauthorized' });
          return;
        }
        this.send(res, 200, {
          userId: u.userId,
          fullName: u.fullName ?? u.userId,
          userRole: u.userRole,
          assignedProjects: u.assignedProjects,
        });
        return;
      }

      const projCfgMatch = /^\/api\/v1\/project\/([^/]+)$/.exec(path);
      if (projCfgMatch) {
        const u = this.auth(req);
        if (!u) return this.send(res, 401, { error: 'unauthorized' });
        const proj = decodeURIComponent(projCfgMatch[1]);
        this.send(res, 200, {
          projectName: proj,
          configuration: { subTypes: this.subtypesByProject.get(proj) ?? {} },
        });
        return;
      }

      // Filter list by name
      const filterListMatch = /^\/api\/v1\/([^/]+)\/filter$/.exec(path);
      if (filterListMatch) {
        const u = this.auth(req);
        if (!u) return this.send(res, 401, { error: 'unauthorized' });
        if (this.onFilterRequest) {
          const override = await this.onFilterRequest(url, u);
          if (override) return this.send(res, override.status, override.body ?? {});
        }
        const proj = decodeURIComponent(filterListMatch[1]);
        const nameEq = url.searchParams.get('filter.eq.name');
        const all = this.filtersByProject.get(proj) ?? [];
        const matched = nameEq ? all.filter((f) => f.name === nameEq) : all;
        this.send(res, 200, {
          content: matched,
          page: { number: 1, size: 5, totalElements: matched.length, totalPages: matched.length > 0 ? 1 : 0 },
        });
        return;
      }

      // Filter by ID
      const filterIdMatch = /^\/api\/v1\/([^/]+)\/filter\/(\d+)$/.exec(path);
      if (filterIdMatch) {
        const u = this.auth(req);
        if (!u) return this.send(res, 401, { error: 'unauthorized' });
        if (this.onFilterRequest) {
          const override = await this.onFilterRequest(url, u);
          if (override) return this.send(res, override.status, override.body ?? {});
        }
        const proj = decodeURIComponent(filterIdMatch[1]);
        const id = Number(filterIdMatch[2]);
        const found = (this.filtersByProject.get(proj) ?? []).find((f) => f.id === id);
        if (!found) return this.send(res, 404, { errorCode: 40421, message: 'Filter not found' });
        this.send(res, 200, found);
        return;
      }

      // Facets: launch/item attribute keys/values
      const attrMatch = /^\/api\/v1\/([^/]+)\/(launch|item)\/attribute\/(keys|values)$/.exec(path);
      if (attrMatch) {
        const u = this.auth(req);
        if (!u) return this.send(res, 401, { error: 'unauthorized' });
        if (this.onFacetsRequest) {
          const override = this.onFacetsRequest(path);
          if (override) return this.send(res, override.status, override.body ?? {});
        }
        const proj = decodeURIComponent(attrMatch[1]);
        const src = attrMatch[2];
        const kind = attrMatch[3];
        if (kind === 'keys') {
          const q = (url.searchParams.get('filter.cnt.attributeKey') ?? '').toLowerCase();
          const list = (src === 'launch' ? this.launchAttrKeys.get(proj) : this.itemAttrKeys.get(proj)) ?? [];
          return this.send(res, 200, q ? list.filter((k) => k.toLowerCase().includes(q)) : list);
        }
        const key = url.searchParams.get('filter.eq.attributeKey') ?? '';
        const q = (url.searchParams.get('filter.cnt.attributeValue') ?? '').toLowerCase();
        const map = (src === 'launch' ? this.launchAttrValues.get(proj) : this.itemAttrValues.get(proj)) ?? {};
        const list = map[key] ?? [];
        return this.send(res, 200, q ? list.filter((v) => v.toLowerCase().includes(q)) : list);
      }

      // Single launch by ID
      const launchByIdMatch = /^\/api\/v1\/([^/]+)\/launch\/(\d+)$/.exec(path);
      if (launchByIdMatch) {
        const u = this.auth(req);
        if (!u) return this.send(res, 401, { error: 'unauthorized' });
        const proj = decodeURIComponent(launchByIdMatch[1]);
        const lid = Number(launchByIdMatch[2]);
        if (this.onLaunchById) {
          const override = this.onLaunchById(lid, u);
          if (override) return this.send(res, override.status, override.body ?? {});
        }
        const found = (this.launchesByProject.get(proj) ?? []).find((l) => l.id === lid);
        if (!found) return this.send(res, 404, { errorCode: 4041, message: 'Launch not found' });
        const role = u.assignedProjects[proj]?.projectRole;
        if (String(found.mode ?? 'DEFAULT').toUpperCase() === 'DEBUG' && u.userRole !== 'ADMINISTRATOR' && role === 'OPERATOR') {
          return this.send(res, 403, { errorCode: 4003, message: 'OPERATOR denied DEBUG launch' });
        }
        return this.send(res, 200, found);
      }

      // Launch list
      const launchListMatch = /^\/api\/v1\/([^/]+)\/launch$/.exec(path);
      if (launchListMatch) {
        const u = this.auth(req);
        if (!u) return this.send(res, 401, { error: 'unauthorized' });
        const proj = decodeURIComponent(launchListMatch[1]);
        const isAdmin = u.userRole === 'ADMINISTRATOR';
        if (!isAdmin && !(proj in u.assignedProjects)) {
          return this.send(res, 403, { errorCode: 4003, message: 'ACCESS_DENIED' });
        }

        const page = Math.max(1, Number(url.searchParams.get('page.page') ?? '1'));
        const size = Math.max(1, Number(url.searchParams.get('page.size') ?? '20'));

        // Horizon probe override simulation
        if (size === 1 && !url.searchParams.get('filter.btw.startTime') && this.horizonTotalOverride !== null) {
          const content = this.horizonBoundaryLaunch ? [this.horizonBoundaryLaunch] : [];
          return this.send(res, 200, {
            content,
            page: { number: page, size: 1, totalElements: this.horizonTotalOverride, totalPages: this.horizonTotalOverride },
          });
        }

        let rows = [...(this.launchesByProject.get(proj) ?? [])];
        const btw = url.searchParams.get('filter.btw.startTime');
        if (btw) {
          const [fStr, tStr] = btw.split(',');
          const fMs = Number(fStr);
          const tMs = Number(tStr);
          rows = rows.filter((l) => {
            const ms = Date.parse(String(l.startTime));
            return ms >= fMs && ms <= tMs;
          });
        }
        const statusIn = url.searchParams.get('filter.in.status');
        if (statusIn) {
          const allowed = new Set(statusIn.split(','));
          rows = rows.filter((l) => allowed.has(String(l.status ?? '').toUpperCase()) || l._bypassStatusFilter === true);
        }
        const statusEq = url.searchParams.get('filter.eq.status');
        if (statusEq) {
          rows = rows.filter((l) => String(l.status ?? '').toUpperCase() === statusEq.toUpperCase());
        }
        const cntName = url.searchParams.get('filter.cnt.name');
        if (cntName) {
          const low = cntName.toLowerCase();
          rows = rows.filter((l) => String(l.name ?? '').toLowerCase().includes(low));
        }
        const hasAttr = url.searchParams.get('filter.has.compositeAttribute');
        if (hasAttr) {
          const reqTokens = hasAttr.split(',').filter(Boolean);
          rows = rows.filter((l) => {
            const attrs = (Array.isArray(l.attributes) ? l.attributes : []) as Array<{ key?: string; value?: string }>;
            return reqTokens.every((tok) => {
              const ci = tok.indexOf(':');
              if (ci < 0) return attrs.some((a) => !a.key && a.value === tok);
              const k = tok.slice(0, ci);
              const v = tok.slice(ci + 1);
              return attrs.some((a) => a.key === k && a.value === v);
            });
          });
        }
        const anyAttr = url.searchParams.get('filter.any.compositeAttribute');
        if (anyAttr) {
          const anyTokens = anyAttr.split(',').filter(Boolean);
          rows = rows.filter((l) => {
            const attrs = (Array.isArray(l.attributes) ? l.attributes : []) as Array<{ key?: string; value?: string }>;
            return anyTokens.some((tok) => {
              const ci = tok.indexOf(':');
              if (ci < 0) return attrs.some((a) => !a.key && a.value === tok);
              const k = tok.slice(0, ci);
              const v = tok.slice(ci + 1);
              return attrs.some((a) => a.key === k && a.value === v);
            });
          });
        }

        rows.sort((a, b) => Date.parse(String(b.startTime)) - Date.parse(String(a.startTime)) || Number(b.id) - Number(a.id));
        const totalElements = rows.length;
        const totalPages = Math.ceil(totalElements / size);
        const content = rows.slice((page - 1) * size, page * size);
        return this.send(res, 200, { content, page: { number: page, size, totalElements, totalPages } });
      }

      // Single item by ID
      const itemByIdMatch = /^\/api\/v1\/([^/]+)\/item\/(\d+)$/.exec(path);
      if (itemByIdMatch) {
        const u = this.auth(req);
        if (!u) return this.send(res, 401, { error: 'unauthorized' });
        const proj = decodeURIComponent(itemByIdMatch[1]);
        const iid = Number(itemByIdMatch[2]);
        const found = (this.itemsByProject.get(proj) ?? []).find((it) => it.id === iid);
        if (!found) return this.send(res, 404, { errorCode: 4042, message: 'Item not found' });
        if (found._forbidView) return this.send(res, 403, { errorCode: 4003, message: 'Item forbidden' });
        return this.send(res, 200, found);
      }

      // Item search (`GET /v1/{p}/item`)
      const itemListMatch = /^\/api\/v1\/([^/]+)\/item$/.exec(path);
      if (itemListMatch) {
        const u = this.auth(req);
        if (!u) return this.send(res, 401, { error: 'unauthorized' });
        const proj = decodeURIComponent(itemListMatch[1]);

        this.activeItemRequests += 1;
        if (this.activeItemRequests > this.peakItemConcurrency) {
          this.peakItemConcurrency = this.activeItemRequests;
        }
        try {
          if (this.onItemRequest) {
            const override = await this.onItemRequest(url, u);
            if (override) {
              if (override.delayMs) await new Promise((r) => setTimeout(r, override.delayMs));
              return this.send(res, override.status, override.body ?? {});
            }
          }
          if (this.itemDelayMs > 0) {
            await new Promise((r) => setTimeout(r, this.itemDelayMs));
          }

          const filterIdParam = url.searchParams.get('filterId');
          const eqLaunchId = url.searchParams.get('filter.eq.launchId');

          if (filterIdParam) {
            const role = u.assignedProjects[proj]?.projectRole;
            if (this.filterIdForbiddenForAll || (u.userRole !== 'ADMINISTRATOR' && role === 'OPERATOR')) {
              return this.send(res, 403, { errorCode: 4003, message: 'filterId denied' });
            }
            const fid = Number(filterIdParam);
            const exists = (this.filtersByProject.get(proj) ?? []).some((f) => f.id === fid);
            if (!exists) {
              return this.send(res, 404, { errorCode: 40421, message: 'Filter not found' });
            }
          } else if (eqLaunchId && this.singleLaunchItemForbiddenForAll) {
            return this.send(res, 403, { errorCode: 4003, message: 'item denied' });
          }

          let rows = [...(this.itemsByProject.get(proj) ?? [])];
          const inLaunch = url.searchParams.get('filter.in.launchId');
          if (inLaunch) {
            const ids = new Set(inLaunch.split(',').map(Number));
            rows = rows.filter((it) => ids.has(Number(it.launchId)) || it._forceIncludeForeign === true);
          }
          if (eqLaunchId) {
            const lid = Number(eqLaunchId);
            rows = rows.filter((it) => Number(it.launchId) === lid || it._forceIncludeForeign === true);
          }
          if (url.searchParams.get('filter.eq.hasStats') === 'true') {
            rows = rows.filter((it) => it.hasStats === true || it._bypassLeafSql === true);
          }
          if (url.searchParams.get('filter.eq.hasChildren') === 'false') {
            rows = rows.filter((it) => it.hasChildren === false || it._bypassLeafSql === true);
          }
          if (url.searchParams.get('filter.eq.statistics$executions$total') === '1') {
            rows = rows.filter((it) => {
              if (it._bypassLeafSql === true) return true;
              const st = it.statistics as { executions?: { total?: number } } | undefined;
              return Number(st?.executions?.total ?? 0) === 1;
            });
          }

          const cntName = url.searchParams.get('filter.cnt.name');
          if (cntName !== null) {
            // Simulates RP 5.15.6 DSL.escape — literal substring (so double-escaping \% would FAIL to match "100%"!).
            const low = cntName.toLowerCase();
            rows = rows.filter((it) => String(it.name ?? '').toLowerCase().includes(low));
          }
          const eqTcId = url.searchParams.get('filter.eq.testCaseId');
          if (eqTcId !== null) {
            const group = this.hashCollisionGroups.find((g) => g.includes(eqTcId));
            const matchingIds = new Set(group ?? [eqTcId]);
            rows = rows.filter((it) => matchingIds.has(String(it.testCaseId ?? '')) || it._forceHashCollision === true);
          }
          const inStatus = url.searchParams.get('filter.in.status');
          if (inStatus) {
            const set = new Set(inStatus.split(','));
            rows = rows.filter((it) => set.has(String(it.status ?? '').toUpperCase()));
          }
          const inIssue = url.searchParams.get('filter.in.issueType');
          if (inIssue) {
            const set = new Set(inIssue.split(','));
            rows = rows.filter((it) => {
              const iss = it.issue as { issueType?: string } | undefined;
              return Boolean(iss?.issueType && set.has(iss.issueType));
            });
          }
          const eqRetries = url.searchParams.get('filter.eq.hasRetries');
          if (eqRetries !== null) {
            const want = eqRetries === 'true';
            rows = rows.filter((it) => (Array.isArray(it.retries) && it.retries.length > 0) === want);
          }
          const hasAttr = url.searchParams.get('filter.has.compositeAttribute');
          if (hasAttr) {
            const launchesMap = new Map((this.launchesByProject.get(proj) ?? []).map((l) => [Number(l.id), l]));
            const reqTokens = hasAttr.split(',').filter(Boolean);
            rows = rows.filter((it) => {
              const own = (Array.isArray(it.attributes) ? it.attributes : []) as Array<{ key?: string; value?: string; system?: boolean }>;
              const launchAttrs = this.simulateLaunchAttrInheritance
                ? ((launchesMap.get(Number(it.launchId))?.attributes as Array<{ key?: string; value?: string }>) ?? [])
                : [];
              const merged = [...own, ...launchAttrs];
              return reqTokens.every((tok) => {
                const ci = tok.indexOf(':');
                if (ci < 0) return merged.some((a) => !a.key && a.value === tok);
                const k = tok.slice(0, ci);
                const v = tok.slice(ci + 1);
                return merged.some((a) => a.key === k && a.value === v);
              });
            });
          }

          rows.sort((a, b) => Date.parse(String(b.startTime)) - Date.parse(String(a.startTime)) || Number(b.id) - Number(a.id));
          const page = Math.max(1, Number(url.searchParams.get('page.page') ?? '1'));
          const size = Math.max(1, Number(url.searchParams.get('page.size') ?? '50'));
          const totalElements = this.forceItemTotalElements ?? rows.length;
          const totalPages = Math.ceil(rows.length / size);
          const content = rows.slice((page - 1) * size, page * size);
          const pageObj = this.omitItemTotalElements
            ? { number: page, size, totalPages }
            : { number: page, size, totalElements, totalPages };
          return this.send(res, 200, { content, page: pageObj });
        } finally {
          this.activeItemRequests = Math.max(0, this.activeItemRequests - 1);
        }
      }

      // Logs
      const logMatch = /^\/api\/v1\/([^/]+)\/log$/.exec(path);
      if (logMatch) {
        const u = this.auth(req);
        if (!u) return this.send(res, 401, { error: 'unauthorized' });
        const itemId = Number(url.searchParams.get('filter.eq.item') ?? '0');
        if (this.onLogsRequest) {
          const override = this.onLogsRequest(itemId);
          if (override) return this.send(res, override.status, override.body ?? {});
        }
        const size = Math.max(1, Number(url.searchParams.get('page.size') ?? '20'));
        const rec = this.logsByItem.get(itemId) ?? { content: [] };
        const sliced = rec.content.slice(0, size);
        const total = rec.totalElements ?? rec.content.length;
        return this.send(res, 200, {
          content: sliced,
          page: { number: 1, size, totalElements: total, totalPages: Math.ceil(total / size) },
        });
      }

      this.send(res, 404, { error: 'not_found' });
    });

    await new Promise<void>((resolve) => {
      this.server!.listen(0, '127.0.0.1', () => {
        const addr = this.server!.address();
        this.port = typeof addr === 'object' && addr ? addr.port : 0;
        resolve();
      });
    });
  }

  async stop(): Promise<void> {
    if (!this.server) return;
    await new Promise<void>((resolve) => this.server!.close(() => resolve()));
    this.server = null;
  }
}

const NOW_ISO = '2026-12-06T12:00:00.000Z';
const NOW_MS = Date.parse(NOW_ISO);

function makeValidAnchor(id = 10, name = 'qi-all-default-launches', type = 'Launch'): MockFilter {
  return {
    id,
    name,
    type,
    conditions: [{ filteringField: 'number', condition: 'gte', value: '1' }],
    orders: [
      { sortingColumn: 'startTime', isAsc: false },
      { sortingColumn: 'number', isAsc: false },
    ],
  };
}

function makeLaunch(
  id: number,
  overrides: Partial<Record<string, unknown>> = {},
): Record<string, unknown> {
  return {
    id,
    uuid: `l-${id}`,
    name: `eod-batch-sit-${id}`,
    number: id,
    status: 'FAILED',
    mode: 'DEFAULT',
    rerun: false,
    hasRetries: false,
    startTime: new Date(NOW_MS - (1000 - id) * 60_000).toISOString(),
    endTime: new Date(NOW_MS - (1000 - id) * 60_000 + 30_000).toISOString(),
    statistics: { executions: { total: 10, passed: 8, failed: 2 } },
    attributes: [
      { key: 'pf.stream', value: 'ccd-regression' },
      { key: 'pf.env', value: 'sit' },
      { key: 'pf.run_type', value: 'regression' },
      { key: 'pf.ref', value: 'batch:2026:01' },
      { key: 'pf.seed_batch', value: 'secret-seed' },
      { value: 'nightly-bare' },
    ],
    ...overrides,
  };
}

function makeItem(
  id: number,
  launchId: number,
  overrides: Partial<Record<string, unknown>> = {},
): Record<string, unknown> {
  return {
    id,
    uuid: `i-${id}`,
    launchId,
    name: `Verify variation margin settlement #${id}`,
    type: 'STEP',
    status: 'FAILED',
    hasStats: true,
    hasChildren: false,
    hasNestedSteps: false,
    statistics: { executions: { total: 1, failed: 1 } },
    testCaseId: `TC-VM-${id}`,
    testCaseHash: 1000 + id,
    startTime: new Date(NOW_MS - (10_000 - id) * 1_000).toISOString(),
    endTime: new Date(NOW_MS - (10_000 - id) * 1_000 + 500).toISOString(),
    pathNames: { itemPaths: [{ id: 9000 + launchId, name: 'Feature: Margin' }] },
    parameters: [],
    retries: [],
    attributes: [
      { key: 'component', value: 'margin-calc' },
      { key: 'seed_internal', value: 'hide-me' },
      { value: 'smoke-tag' },
    ],
    issue: { issueType: 'pb001' },
    ...overrides,
  };
}

const TEST_CONFIG: PortfolioConfig = parsePortfolioConfig({
  department: 'Post-Trade',
  streams: [
    {
      id: 'ccd-regression-sit',
      project: 'clearing',
      team: 'Clearing',
      name: 'CCD regression',
      environment: 'SIT',
      match: { 'pf.stream': 'ccd-regression', 'pf.env': 'sit' },
      allowedRunTypes: ['regression'],
    },
    {
      id: 'var-sit',
      project: 'risk',
      team: 'Market Risk',
      name: 'VaR SIT',
      environment: 'SIT',
      match: { 'pf.stream': 'var', 'pf.env': 'sit' },
      allowedRunTypes: ['regression'],
    },
  ],
});

function assertPrivateNoStoreHeaders(res: Response): void {
  expect(res.headers.get('cache-control')).toBe('private, no-store');
  expect(res.headers.get('pragma')).toBe('no-cache');
  expect(res.headers.get('vary')).toBe('Authorization');
  expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  expect(res.headers.get('x-frame-options')).toBe('DENY');
}

describe('V3 Cross-Launch Execution Search MVP — BFF Contract & Invariants', () => {
  let fake: SearchFakeRpServer;
  let server: Server | null = null;
  let baseUrl = '';
  let staticDir = '';
  let logs: Record<string, unknown>[] = [];
  let activeSearchService: ExecutionSearchService | null = null;
  let currentNowMs = NOW_MS;

  async function bootServer(searchOverrides: SearchConfigInput = {}, adminSeeAll = false): Promise<ExecutionSearchService> {
    if (server) {
      await new Promise<void>((r) => server!.close(() => r()));
      server = null;
    }
    activeSearchService?.gate.dispose();

    const client = new ReportPortalClient({ upstreamOrigin: fake.origin, apiBasePath: '/api', timeoutMs: 5_000 });
    const searchConfig = createSearchConfig(
      {
        enabled: true,
        allowedProjects: 'clearing',
        anchorPostCheck: true,
        abortDrainHoldMs: 120,
        abortDrainHoldHeavyMs: 260,
        ...searchOverrides,
      },
      TEST_CONFIG.searchAnchorFilters,
    );
    const searchService = new ExecutionSearchService({
      config: TEST_CONFIG,
      searchConfig,
      client,
      rpPublicUiUrl: '/ui/',
      adminSeeAll,
      now: () => new Date(currentNowMs),
      logger: (e) => logs.push(e),
    });
    const service = new PortfolioService({ config: TEST_CONFIG, client, rpPublicUiUrl: '/ui/', adminSeeAll });
    const projectService = new ProjectQualityService({
      config: TEST_CONFIG,
      client,
      rpPublicUiUrl: '/ui/',
      adminSeeAll,
      now: () => new Date(currentNowMs),
      getSearchCapabilities: (p) => searchService.getProjectCapabilities(p),
    });

    server = createPortfolioServer({
      service,
      projectService,
      searchService,
      staticDir,
      rpPublicUiUrl: '/ui/',
      logger: (e) => logs.push(e),
    });
    await new Promise<void>((resolve) => {
      server!.listen(0, '127.0.0.1', () => {
        const addr = server!.address();
        baseUrl = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
        resolve();
      });
    });
    activeSearchService = searchService;
    return searchService;
  }

  beforeEach(async () => {
    currentNowMs = NOW_MS;
    logs = [];
    staticDir = mkdtempSync(join(tmpdir(), 'rp-fte-static-'));
    writeFileSync(join(staticDir, 'index.html'), '<!doctype html><html></html>');

    fake = new SearchFakeRpServer();
    fake.users.set('tok-alice', {
      token: 'tok-alice',
      userId: 'alice',
      fullName: 'Alice Member',
      userRole: 'USER',
      assignedProjects: { clearing: { projectId: 1, projectRole: 'MEMBER', entryType: 'INTERNAL' } },
    });
    fake.users.set('tok-bob', {
      token: 'tok-bob',
      userId: 'bob',
      fullName: 'Bob Member',
      userRole: 'USER',
      assignedProjects: {
        clearing: { projectId: 1, projectRole: 'MEMBER', entryType: 'INTERNAL' },
        risk: { projectId: 2, projectRole: 'MEMBER', entryType: 'INTERNAL' },
      },
    });
    fake.users.set('tok-op', {
      token: 'tok-op',
      userId: 'oliver',
      fullName: 'Oliver Operator',
      userRole: 'USER',
      assignedProjects: { clearing: { projectId: 1, projectRole: 'OPERATOR', entryType: 'INTERNAL' } },
    });
    fake.users.set('tok-admin', {
      token: 'tok-admin',
      userId: 'admin',
      userRole: 'ADMINISTRATOR',
      assignedProjects: { clearing: { projectId: 1, projectRole: 'PROJECT_MANAGER', entryType: 'INTERNAL' } },
    });

    fake.filtersByProject.set('clearing', [makeValidAnchor(10)]);
    fake.launchesByProject.set('clearing', [makeLaunch(101), makeLaunch(102)]);
    fake.itemsByProject.set('clearing', [
      makeItem(1001, 101, { status: 'FAILED', startTime: new Date(NOW_MS - 10_000).toISOString() }),
      makeItem(1002, 102, { status: 'PASSED', issue: undefined, startTime: new Date(NOW_MS - 5_000).toISOString() }),
    ]);
    await fake.start();
  });

  afterEach(async () => {
    // Assert zero banned endpoints and zero mutating calls in every single test!
    for (const r of fake.requests) {
      expect(['GET', 'HEAD']).toContain(r.method);
      expect(r.path).not.toMatch(/\/item\/search(?:$|\/)/i);
      expect(r.path).not.toMatch(/\/item\/statistics(?:$|\/)/i);
      expect(r.path).not.toMatch(/\/item\/attribute\/keys\/all(?:$|\/)/i);
    }
    activeSearchService?.gate.dispose();
    activeSearchService = null;
    if (server) {
      await new Promise<void>((r) => server!.close(() => r()));
      server = null;
    }
    await fake.stop();
    rmSync(staticDir, { recursive: true, force: true });
  });

  // -------------------------------------------------------------------------
  // 1. Default-Off Flags, Fail-Closed Allowlist & Middleware Ordering
  // -------------------------------------------------------------------------
  describe('Feature flag defaults, fail-closed allowlist & authz-first order', () => {
    it('ships disabled by default with strict fail-closed empty allowlist', () => {
      const cfg = loadSearchConfigFromEnv({});
      expect(cfg.enabled).toBe(false);
      expect(cfg.allowedProjects.mode).toBe('none');
      expect(cfg.anchorPostCheck).toBe(true);
      expect(cfg.upstreamTimeoutMs).toBe(10_000);
      expect(cfg.totalDeadlineMs).toBe(12_000);
      expect(cfg.maxConcurrent).toBe(1);
      expect(cfg.abortDrainHoldMs).toBe(3_000);
      expect(cfg.abortDrainHoldHeavyMs).toBe(8_000);
    });

    it('rejects SEARCH_MAX_CONCURRENT > 1 unless SEARCH_ALLOW_UNVERIFIED_CONCURRENCY=true', () => {
      expect(() => loadSearchConfigFromEnv({ SEARCH_MAX_CONCURRENT: '2' })).toThrow(/SEARCH_MAX_CONCURRENT/);
      const optIn = loadSearchConfigFromEnv({
        SEARCH_MAX_CONCURRENT: '2',
        SEARCH_ALLOW_UNVERIFIED_CONCURRENCY: 'true',
      });
      expect(optIn.maxConcurrent).toBe(2);
    });

    it('checks authorizeProjectViewer BEFORE feature flag (401/403 before 404 search_feature_disabled)', async () => {
      await bootServer({ enabled: false, allowedProjects: '' });

      // Missing token -> 401
      const r401 = await fetch(`${baseUrl}/portfolio/api/projects/clearing/executions/search?status=FAILED`);
      expect(r401.status).toBe(401);
      expect(r401.headers.get('www-authenticate')).toBe('Bearer');
      assertPrivateNoStoreHeaders(r401);

      // Unassigned project (`risk` for Alice) -> 403 project_forbidden (NOT 404!)
      const r403 = await fetch(`${baseUrl}/portfolio/api/projects/risk/executions/search?status=FAILED`, {
        headers: { Authorization: 'Bearer tok-alice' },
      });
      expect(r403.status).toBe(403);
      assertPrivateNoStoreHeaders(r403);
      expect(((await r403.json()) as SearchErrorResponseDto).error).toBe('project_forbidden');

      // Authorized viewer when flag off -> 404 search_feature_disabled
      const r404 = await fetch(`${baseUrl}/portfolio/api/projects/clearing/executions/search?status=FAILED`, {
        headers: { Authorization: 'Bearer tok-alice' },
      });
      expect(r404.status).toBe(404);
      assertPrivateNoStoreHeaders(r404);
      expect(((await r404.json()) as SearchErrorResponseDto).error).toBe('search_feature_disabled');

      // Overview exposes crossLaunchSearchEnabled=false
      const ov = (await (
        await fetch(`${baseUrl}/portfolio/api/projects/clearing/overview`, {
          headers: { Authorization: 'Bearer tok-alice' },
        })
      ).json()) as ProjectOverviewDto;
      expect(ov.features?.crossLaunchSearchEnabled).toBe(false);
      expect(ov.capabilities?.crossLaunchSearchEnabled).toBe(false);
    });

    it('enforces strict fail-closed empty allowlist even when enabled=true, plus explicit CSV and "*" wildcard', async () => {
      await bootServer({ enabled: true, allowedProjects: '   ' });
      const failClosed = await fetch(`${baseUrl}/portfolio/api/projects/clearing/executions/search?status=FAILED`, {
        headers: { Authorization: 'Bearer tok-alice' },
      });
      expect(failClosed.status).toBe(404);
      expect(((await failClosed.json()) as SearchErrorResponseDto).error).toBe('search_feature_disabled');

      // Explicit CSV: clearing allowed, risk denied (even though Bob is assigned to risk!)
      await bootServer({ enabled: true, allowedProjects: 'clearing' });
      const okClearing = await fetch(`${baseUrl}/portfolio/api/projects/clearing/executions/search?status=FAILED`, {
        headers: { Authorization: 'Bearer tok-bob' },
      });
      expect(okClearing.status).toBe(200);
      const deniedRisk = await fetch(`${baseUrl}/portfolio/api/projects/risk/executions/search?status=FAILED`, {
        headers: { Authorization: 'Bearer tok-bob' },
      });
      expect(deniedRisk.status).toBe(404);

      const ovClearing = (await (
        await fetch(`${baseUrl}/portfolio/api/projects/clearing/overview`, {
          headers: { Authorization: 'Bearer tok-bob' },
        })
      ).json()) as ProjectOverviewDto;
      expect(ovClearing.features?.crossLaunchSearchEnabled).toBe(true);
      expect(ovClearing.capabilities?.crossLaunchSearchEnabled).toBe(true);

      // Wildcard "*": permits assigned project (`risk` for Bob), still blocks unassigned ADMIN (`risk` for admin)
      await bootServer({ enabled: true, allowedProjects: '*' }, false);
      fake.launchesByProject.set('risk', []);
      const okRisk = await fetch(`${baseUrl}/portfolio/api/projects/risk/executions/search?status=FAILED`, {
        headers: { Authorization: 'Bearer tok-bob' },
      });
      expect(okRisk.status).toBe(200);
      const adminDenied = await fetch(`${baseUrl}/portfolio/api/projects/risk/executions/search?status=FAILED`, {
        headers: { Authorization: 'Bearer tok-admin' },
      });
      expect(adminDenied.status).toBe(403);
      expect(((await adminDenied.json()) as SearchErrorResponseDto).error).toBe('project_forbidden');
    });

    it('rejects POST/PUT/DELETE with 405 and guards ReportPortalClient against banned paths', async () => {
      await bootServer();
      for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
        const res = await fetch(`${baseUrl}/portfolio/api/projects/clearing/executions/search?status=FAILED`, {
          method,
          headers: { Authorization: 'Bearer tok-alice' },
        });
        expect(res.status).toBe(405);
        expect(res.headers.get('allow')).toBe('GET, HEAD');
        expect(((await res.json()) as SearchErrorResponseDto).error).toBe('method_not_allowed');
      }
      // Verify malformed percent-encoding returns 400 (not 500)
      const badSlug = await fetch(`${baseUrl}/portfolio/api/projects/%E0%A4%A/executions/search?status=FAILED`, {
        headers: { Authorization: 'Bearer tok-alice' },
      });
      expect(badSlug.status).toBe(400);
      // Verify client defense-in-depth directly
      const client = new ReportPortalClient({ upstreamOrigin: fake.origin, apiBasePath: '/api' });
      const rawCaller = client as unknown as {
        getJsonRaw: (p: string, t?: string) => Promise<unknown>;
      };
      await expect(rawCaller.getJsonRaw('/v1/clearing/item/search', 'tok-alice')).rejects.toThrow(/Banned/);
      await expect(rawCaller.getJsonRaw('/v1/clearing/item/statistics', 'tok-alice')).rejects.toThrow(/Banned/);
      await expect(rawCaller.getJsonRaw('/v1/clearing/item/attribute/keys/all', 'tok-alice')).rejects.toThrow(/Banned/);
    });
  });

  // -------------------------------------------------------------------------
  // 2. Strict Query Whitelist, ABNF Tag Grammar & Decision 3a
  // -------------------------------------------------------------------------
  describe('Strict whitelist validation, tag grammar & Decision 3a', () => {
    beforeEach(async () => {
      await bootServer();
    });

    async function expectError(qs: string, expectedStatus: number, expectedCode: string): Promise<SearchErrorResponseDto> {
      const res = await fetch(`${baseUrl}/portfolio/api/projects/clearing/executions/search?${qs}`, {
        headers: { Authorization: 'Bearer tok-alice' },
      });
      expect(res.status).toBe(expectedStatus);
      assertPrivateNoStoreHeaders(res);
      const body = (await res.json()) as SearchErrorResponseDto;
      expect(body.schemaVersion).toBe('3.0');
      expect(body.error).toBe(expectedCode);
      return body;
    }

    it('rejects forbidden client launch ID and filter ID parameters (Decision 3b)', async () => {
      await expectError('status=FAILED&launchIds=101,102', 400, 'client_launch_ids_forbidden');
      await expectError('status=FAILED&launchSnapshotIds=101', 400, 'client_launch_ids_forbidden');
      await expectError('status=FAILED&filter.in.launchId=101', 400, 'client_launch_ids_forbidden');
      await expectError('status=FAILED&savedFilterId=10', 400, 'client_filter_id_forbidden');
      await expectError('status=FAILED&filterId=10', 400, 'client_filter_id_forbidden');
    });

    it('rejects unknown/legacy params and duplicate single-value params', async () => {
      await expectError('q=margin', 400, 'unknown_parameter');
      await expectError('field=name&op=cnt', 400, 'unknown_parameter');
      await expectError('launchId=101', 400, 'unknown_parameter');
      await expectError('scenarioName=ab&scenarioName=cd', 400, 'duplicate_parameter');
    });

    it('enforces scenarioName & testCaseId bounds and mutual exclusivity', async () => {
      await expectError('scenarioName=a', 400, 'scenario_name_too_short');
      await expectError('scenarioName=%20a%20', 400, 'scenario_name_too_short');
      await expectError(`scenarioName=${'x'.repeat(401)}`, 400, 'text_too_long');
      await expectError('scenarioName=ab%0Acd', 400, 'invalid_control_character');
      await expectError('testCaseId=%20TC-1', 400, 'invalid_test_case_id');
      await expectError('scenarioName=margin&testCaseId=TC-1', 400, 'mutually_exclusive_query_fields');
    });

    it('enforces mandatory empty-text narrowing rule (rejects default 14d, includeInterrupted, all-4 statuses alone)', async () => {
      await expectError('', 400, 'narrowing_required');
      await expectError('window=14d', 400, 'narrowing_required');
      await expectError('includeInterrupted=true', 400, 'narrowing_required');
      await expectError('status=PASSED,FAILED,SKIPPED,INTERRUPTED', 400, 'narrowing_required');
      await expectError('windowExplicit=true', 400, 'invalid_parameter');

      // Valid explicit narrowings
      for (const qs of [
        'window=14d&windowExplicit=true',
        'window=7d',
        `fromMs=${NOW_MS - 3600_000}&toMs=${NOW_MS}`,
        'launchName=eod',
        'lattr=pf.env:sit',
        'iattr=component:margin-calc',
        'status=FAILED',
        'issueType=pb001',
        'hasRetries=false',
      ]) {
        const res = await fetch(`${baseUrl}/portfolio/api/projects/clearing/executions/search?${qs}`, {
          headers: { Authorization: 'Bearer tok-alice' },
        });
        expect(res.status, `expected 200 for ${qs}`).toBe(200);
      }
    });

    it('validates custom time windows, sort gating, pageSize, and page/cursor rules', async () => {
      await expectError('window=365d', 400, 'invalid_time_window');
      await expectError(`window=7d&fromMs=${NOW_MS - 1000}&toMs=${NOW_MS}`, 400, 'conflicting_time_window');
      await expectError(`fromMs=${NOW_MS - 1000}`, 400, 'incomplete_time_range');
      await expectError(`fromMs=900000000000&toMs=900001000000`, 400, 'invalid_time_range');
      await expectError(`fromMs=${NOW_MS}&toMs=${NOW_MS - 1000}`, 400, 'invalid_time_range');
      await expectError(`fromMs=${NOW_MS}&toMs=${NOW_MS + 2 * 86_400_000}`, 400, 'invalid_time_range');
      await expectError(`fromMs=${NOW_MS - 91 * 86_400_000}&toMs=${NOW_MS}`, 400, 'window_exceeds_max');

      await expectError('status=FAILED&sort=startTime_asc', 400, 'sort_not_enabled');
      await expectError('status=FAILED&sort=name_asc', 400, 'sort_not_enabled');
      await expectError('status=FAILED&sort=status_desc', 400, 'sort_not_enabled');
      await expectError('status=FAILED&sort=duration_desc', 400, 'unsupported_sort');
      await expectError('status=FAILED&sort=endTime_asc', 400, 'unsupported_sort');
      await expectError('status=FAILED&sort=issueType_asc', 400, 'unsupported_sort');
      await expectError('status=FAILED&sort=random', 400, 'invalid_sort');

      await expectError('status=FAILED&pageSize=30', 400, 'invalid_page_size');
      await expectError('status=FAILED&page=2', 400, 'cursor_required');
      await expectError('status=FAILED&page=201', 400, 'page_depth_exceeded');
      await expectError('cursor=bad-cursor', 400, 'invalid_cursor');
      await expectError('status=failed', 400, 'invalid_status');
      await expectError('status=FAILED,', 400, 'invalid_status');
    });

    it('enforces Decision 3a (400 item_same_key_unsupported), launch 1-OR-key, commas, colons, bare tags', async () => {
      // Decision 3a: repeated distinct same-key iattr rejected!
      await expectError('iattr=component:auth&iattr=component:margin', 400, 'item_same_key_unsupported');

      // Exact duplicate iattr deduplicates cleanly (still counts against raw max 5)
      const dupOk = await fetch(
        `${baseUrl}/portfolio/api/projects/clearing/executions/search?iattr=component:margin-calc&iattr=component:margin-calc`,
        { headers: { Authorization: 'Bearer tok-alice' } },
      );
      expect(dupOk.status).toBe(200);
      expect(((await dupOk.json()) as ExecutionSearchResponseDto).appliedCriteria.iattr).toHaveLength(1);

      // Raw max counts enforced BEFORE dedup
      await expectError(Array.from({ length: 6 }, () => 'iattr=component:margin-calc').join('&'), 400, 'too_many_item_attributes');
      await expectError(Array.from({ length: 9 }, () => 'lattr=pf.env:sit').join('&'), 400, 'too_many_launch_attributes');

      // Launch side: 1 key OR valid (routed to filter.any.compositeAttribute), 2 keys OR rejected!
      fake.requests = [];
      const oneOrOk = await fetch(
        `${baseUrl}/portfolio/api/projects/clearing/executions/search?lattr=pf.env:sit&lattr=pf.env:uat&lattr=pf.ref:batch:2026:01&lattr=nightly-bare`,
        { headers: { Authorization: 'Bearer tok-alice' } },
      );
      expect(oneOrOk.status).toBe(200);
      const launchReq = fake.requests.find((r) => r.path === '/api/v1/clearing/launch' && r.rawQuery.includes('filter.btw.startTime'));
      expect(launchReq?.rawQuery).toContain('filter.any.compositeAttribute=pf.env%3Asit,pf.env%3Auat');
      expect(launchReq?.rawQuery).toContain('filter.has.compositeAttribute=pf.ref%3Abatch%3A2026%3A01,nightly-bare');

      const twoOrErr = await expectError(
        'lattr=pf.env:sit&lattr=pf.env:uat&lattr=pf.run_type:smoke&lattr=pf.run_type:regression',
        400,
        'too_many_launch_or_keys',
      );
      expect(twoOrErr.details?.suppliedOrKeyCount).toBe(2);

      // Commas, empty parts, whitespace, internal prefixes, >128 length
      await expectError('lattr=region:hk,sg', 400, 'comma_not_supported');
      await expectError('iattr=a,b', 400, 'comma_not_supported');
      await expectError('lattr=:sit', 400, 'invalid_attribute_empty_key');
      await expectError('lattr=pf.env:', 400, 'invalid_attribute_empty_value');
      await expectError('lattr=pf.env:%20sit', 400, 'invalid_attribute_whitespace');
      await expectError('lattr=pf.seed_batch:01', 400, 'forbidden_internal_attribute');
      await expectError('iattr=seed_x:01', 400, 'forbidden_internal_attribute');
      await expectError(`iattr=k:${'v'.repeat(129)}`, 400, 'attribute_too_long');
    });
  });

  // -------------------------------------------------------------------------
  // 3. Strategy A+, Escaping, Post-Filter, PD-DI-05, Refill, Horizon & URL Guard
  // -------------------------------------------------------------------------
  describe('Strategy A+ execution, honesty, refill loop & bounds', () => {
    it('sends required RP 5.15.6 leaf params, preserves literal % and _, excludes non-DEFAULT/IN_PROGRESS/STOPPED/CANCELLED, bypasses BUG-EXT-01', async () => {
      fake.launchesByProject.set('clearing', [
        makeLaunch(101, { status: 'FAILED' }),
        makeLaunch(102, { status: 'INTERRUPTED', _bypassStatusFilter: true }),
        makeLaunch(103, { status: 'IN_PROGRESS', _bypassStatusFilter: true }),
        makeLaunch(104, { status: 'PASSED', mode: 'DEBUG', _bypassStatusFilter: true }),
        makeLaunch(105, { status: 'STOPPED', _bypassStatusFilter: true }),
        makeLaunch(106, { status: 'CANCELLED', _bypassStatusFilter: true }),
      ]);
      fake.itemsByProject.set('clearing', [
        makeItem(1, 101, { name: 'Check 100% wildcard_check accuracy' }),
        makeItem(2, 101, { name: 'Unrelated scenario' }),
        makeItem(3, 102, { name: 'Check 100% wildcard_check interrupted' }),
      ]);
      await bootServer();

      const res = await fetch(
        `${baseUrl}/portfolio/api/projects/clearing/executions/search?scenarioName=${encodeURIComponent('100% wildcard_check')}`,
        { headers: { Authorization: 'Bearer tok-alice' } },
      );
      expect(res.status).toBe(200);
      assertPrivateNoStoreHeaders(res);
      const body = (await res.json()) as ExecutionSearchResponseDto;
      expect(body.executionMode).toBe('strategy_a_plus');
      expect(body.items.map((i) => i.itemId)).toEqual([1]);
      expect(body.pagination.totalAccuracy).toBe('exact');
      expect(body.pagination.totalElements).toBe(1);
      expect(body.coverage.anchorValidation?.postChecked).toBe(true);
      expect(body.coverage.excludedLaunchKinds).toEqual(['DEBUG', 'IN_PROGRESS', 'INTERRUPTED']);
      // Internal seed attributes stripped on both launch and item
      expect(body.items[0].attributes).toEqual({ component: ['margin-calc'] });
      expect(body.items[0].tags).toEqual(['smoke-tag']);
      expect(body.items[0].launch.attributes.some((a) => a.key.startsWith('pf.seed_'))).toBe(false);
      expect(body.items[0].launch.tags).toEqual(['nightly-bare']);

      const itemReq = fake.requests.find((r) => r.path === '/api/v1/clearing/item');
      expect(itemReq?.rawQuery).toContain('isLatest=false');
      expect(itemReq?.rawQuery).toContain('filter.eq.hasStats=true');
      expect(itemReq?.rawQuery).toContain('filter.eq.hasChildren=false');
      expect(itemReq?.rawQuery).toContain('filter.eq.statistics$executions$total=1');
      expect(itemReq?.rawQuery).toContain('page.sort=startTime,DESC&page.sort=id,DESC');
      // NEVER backslash-escaped!
      expect(itemReq?.rawQuery).toContain('filter.cnt.name=100%25%20wildcard_check');
      expect(itemReq?.rawQuery).not.toContain('%5C%25');
      // BUG-EXT-01 bypassed (zero /launch/mode calls!)
      expect(fake.requests.some((r) => r.path.includes('/launch/mode'))).toBe(false);

      // includeInterrupted=true includes launch 102 (still excludes DEBUG/IN_PROGRESS/STOPPED/CANCELLED)
      const resInt = (await (
        await fetch(
          `${baseUrl}/portfolio/api/projects/clearing/executions/search?scenarioName=${encodeURIComponent('100%')}&includeInterrupted=true`,
          { headers: { Authorization: 'Bearer tok-alice' } },
        )
      ).json()) as ExecutionSearchResponseDto;
      expect(resInt.items.map((i) => i.itemId)).toEqual([3, 1]);
      expect(resInt.coverage.excludedLaunchKinds).toEqual(['DEBUG', 'IN_PROGRESS']);
    });

    it('post-filters inherited launch tags & bare tags on iattr, reports upper_bound from Page 1, and omits cross-request cache (3b)', async () => {
      fake.launchesByProject.set('clearing', [
        makeLaunch(101, {
          attributes: [
            { key: 'pf.env', value: 'sit' },
            { key: 'component', value: 'inherited-only' },
          ],
        }),
      ]);
      // 115 items: 55 own component:inherited-only, 60 only inherit from launch (simulates RP FilterTarget.java:793)
      const items: Array<Record<string, unknown>> = [];
      for (let i = 1; i <= 115; i += 1) {
        const ownMatch = i > 60; // newest 55 match own tag, oldest 60 only inherit!
        items.push(
          makeItem(i, 101, {
            attributes: ownMatch
              ? [{ key: 'component', value: 'inherited-only' }, { value: 'bare-ok' }]
              : [{ key: 'other', value: 'x' }],
            startTime: new Date(NOW_MS - (200 - i) * 1000).toISOString(),
          }),
        );
      }
      fake.itemsByProject.set('clearing', items);
      await bootServer();

      // Page 1: 0 dropped in first 55? Actually scanPageSize=100 scans items 115..16 (55 own + 45 inherited dropped)
      const p1 = (await (
        await fetch(`${baseUrl}/portfolio/api/projects/clearing/executions/search?iattr=component:inherited-only&pageSize=25`, {
          headers: { Authorization: 'Bearer tok-alice' },
        })
      ).json()) as ExecutionSearchResponseDto;

      expect(p1.items).toHaveLength(25);
      expect(p1.pagination.totalAccuracy).toBe('upper_bound');
      expect(p1.pagination.totalElements).toBeNull();
      expect(p1.pagination.upperBoundTotalElements).toBe(70); // 115 - 45 dropped on scan page 1
      expect(p1.pagination.hasNext).toBe(true);
      expect(p1.pagination.nextCursor).toMatch(/^s1\.[A-Za-z0-9_-]{32,128}$/);
      expect(p1.warnings.some((w) => w.code === 'iattr_post_filter_active')).toBe(true);

      // Decision 3b: repeating identical fresh Page 1 triggers new upstream query (NO cross-request search cache!)
      const callsBefore = fake.requests.filter((r) => r.path === '/api/v1/clearing/item').length;
      await fetch(`${baseUrl}/portfolio/api/projects/clearing/executions/search?iattr=component:inherited-only&pageSize=25`, {
        headers: { Authorization: 'Bearer tok-alice' },
      });
      const callsAfter = fake.requests.filter((r) => r.path === '/api/v1/clearing/item').length;
      expect(callsAfter).toBe(callsBefore + 1);

      // Continue to Page 2 (served from buffered 30 rows!) and Page 3 (drains last 5 + scans upstream page 2 of 15 inherited -> exact 55!)
      const p2 = (await (
        await fetch(`${baseUrl}/portfolio/api/projects/clearing/executions/search?cursor=${p1.pagination.nextCursor}`, {
          headers: { Authorization: 'Bearer tok-alice' },
        })
      ).json()) as ExecutionSearchResponseDto;
      expect(p2.items).toHaveLength(25);
      expect(p2.pagination.page).toBe(2);
      expect(p2.pagination.hasPrev).toBe(true);
      expect(p2.pagination.hasNext).toBe(true);

      const p3 = (await (
        await fetch(`${baseUrl}/portfolio/api/projects/clearing/executions/search?cursor=${p2.pagination.nextCursor}`, {
          headers: { Authorization: 'Bearer tok-alice' },
        })
      ).json()) as ExecutionSearchResponseDto;
      expect(p3.items).toHaveLength(5);
      expect(p3.pagination.hasNext).toBe(false);
      expect(p3.pagination.totalAccuracy).toBe('exact');
      expect(p3.pagination.totalElements).toBe(55);
      expect(p3.pagination.nextCursor).toBeNull();
    });

    it('eliminates 32-bit testCaseId hash collisions (TC-COL-FB vs TC-COL-Ea), withholds SKIPPED auto-TI (PD-DI-05), and marks pageDuplicateInLaunch (3g)', async () => {
      fake.itemsByProject.set('clearing', [
        makeItem(1, 101, { testCaseId: 'TC-COL-FB', status: 'SKIPPED', issue: { issueType: 'ti001' } }),
        makeItem(2, 101, { testCaseId: 'TC-COL-FB', status: 'FAILED', issue: { issueType: 'ti001' } }),
        makeItem(3, 101, { testCaseId: 'TC-COL-Ea', status: 'FAILED', issue: { issueType: 'ti001' } }), // hash collision!
        makeItem(4, 102, { testCaseId: 'TC-COL-FB', status: 'FAILED', issue: { issueType: 'pb001' } }), // different launch!
      ]);
      await bootServer();

      const dto = (await (
        await fetch(`${baseUrl}/portfolio/api/projects/clearing/executions/search?testCaseId=TC-COL-FB&issueType=ti001,pb001`, {
          headers: { Authorization: 'Bearer tok-alice' },
        })
      ).json()) as ExecutionSearchResponseDto;

      expect(dto.items.map((i) => i.itemId)).toEqual([4, 2, 1]); // TC-COL-Ea (#3) eliminated!
      expect(dto.warnings.some((w) => w.code === 'skipped_auto_ti_included')).toBe(true);
      expect(dto.warnings.some((w) => w.code === 'test_case_id_hash_guard_active')).toBe(true);

      const skippedRow = dto.items.find((i) => i.itemId === 1)!;
      expect(skippedRow.defect).toBeNull();
      expect(skippedRow.autoTiSuppressed).toBe(true);
      expect(skippedRow.pageDuplicateInLaunch).toBe(true); // #1 & #2 share 101::TC-COL-FB

      const failed101 = dto.items.find((i) => i.itemId === 2)!;
      expect(failed101.defect?.locator).toBe('ti001');
      expect(failed101.autoTiSuppressed).toBe(false);
      expect(failed101.pageDuplicateInLaunch).toBe(true);

      const failed102 = dto.items.find((i) => i.itemId === 4)!;
      expect(failed102.pageDuplicateInLaunch).toBe(false); // unique on launch 102
    });

    it('TC-PAGE-004: refills across empty post-filtered pages and halts cleanly on scan budget with empty_slice_more_available', async () => {
      fake.launchesByProject.set('clearing', [
        makeLaunch(101, { attributes: [{ key: 'tag', value: 'rare' }] }),
      ]);
      // 650 items: newest 600 only inherit tag:rare, oldest 50 actually own tag:rare
      const items: Array<Record<string, unknown>> = [];
      for (let i = 1; i <= 650; i += 1) {
        const owns = i <= 50;
        items.push(
          makeItem(i, 101, {
            attributes: owns ? [{ key: 'tag', value: 'rare' }] : [],
            startTime: new Date(NOW_MS - (1000 - i) * 1000).toISOString(),
          }),
        );
      }
      fake.itemsByProject.set('clearing', items);
      await bootServer({ maxScanPages: 5, maxScanRows: 500 });

      // First request scans pages 1..5 (500 rows), finds 0 -> 200 items:[], hasNext:true, nextCursor!
      const slice1 = (await (
        await fetch(`${baseUrl}/portfolio/api/projects/clearing/executions/search?iattr=tag:rare&pageSize=50`, {
          headers: { Authorization: 'Bearer tok-alice' },
        })
      ).json()) as ExecutionSearchResponseDto;
      expect(slice1.items).toHaveLength(0);
      expect(slice1.pagination.hasNext).toBe(true);
      expect(slice1.pagination.nextCursor).toBeTruthy();
      expect(slice1.pagination.scannedRowsOnRequest).toBe(500);
      expect(slice1.pagination.totalAccuracy).toBe('partial_coverage');
      expect(slice1.coverage.truncationReasons).toContain('scan_budget_exceeded');
      expect(slice1.warnings.some((w) => w.code === 'empty_slice_more_available')).toBe(true);

      // Continue scanning -> scans page 6 (100 inherited) + page 7 (50 true matches!) -> exact 50!
      const slice2 = (await (
        await fetch(`${baseUrl}/portfolio/api/projects/clearing/executions/search?cursor=${slice1.pagination.nextCursor}`, {
          headers: { Authorization: 'Bearer tok-alice' },
        })
      ).json()) as ExecutionSearchResponseDto;
      expect(slice2.items).toHaveLength(50);
      expect(slice2.pagination.hasNext).toBe(false);
      expect(slice2.pagination.totalAccuracy).toBe('exact');
      expect(slice2.pagination.totalElements).toBe(50);
    });

    it('enforces horizon boundary probe, 4,096 B CJK URL greedy tail-trim, 400 query_url_too_long, integrity guard & drift', async () => {
      // 150 6-digit launch IDs (~1,050 B) + 400 CJK chars (3,600 B encoded) > 4,096 B ceiling!
      const launches = Array.from({ length: 150 }, (_, i) =>
        makeLaunch(100_000 + i, {
          number: 100_000 + i,
          startTime: new Date(NOW_MS - (150 - i) * 60_000).toISOString(),
        }),
      );
      fake.launchesByProject.set('clearing', launches);
      fake.horizonTotalOverride = 2500;
      fake.horizonBoundaryLaunch = launches[5]; // launches 0..4 (5 launches) are strictly older than horizon!
      fake.itemsByProject.set('clearing', []);
      await bootServer();

      const cjk = '保'.repeat(400);
      const res = await fetch(
        `${baseUrl}/portfolio/api/projects/clearing/executions/search?scenarioName=${encodeURIComponent(cjk)}`,
        { headers: { Authorization: 'Bearer tok-alice' } },
      );
      expect(res.status).toBe(200);
      const dto = (await res.json()) as ExecutionSearchResponseDto;
      expect(dto.coverage.horizonExcludedCount).toBe(5);
      expect(dto.coverage.urlTrimmedCount).toBeGreaterThan(0);
      expect(dto.coverage.upstreamUrlBytes).toBeLessThanOrEqual(4_096);
      expect(dto.coverage.truncationReasons).toContain('anchor_horizon_exceeded');
      expect(dto.coverage.truncationReasons).toContain('upstream_url_budget_exceeded');
      expect(dto.coverage.coveredLaunchCount).toBe(145 - dto.coverage.urlTrimmedCount);
      // Confirm greedy trim dropped OLDEST launch IDs while keeping newest launch #100149!
      const itemCall = fake.requests.find((r) => r.path === '/api/v1/clearing/item');
      expect(itemCall?.rawQuery).toContain('filter.in.launchId=100149');
      expect(Buffer.byteLength(itemCall!.target, 'ascii')).toBeLessThanOrEqual(4_096);

      // Even 1 launch overflowing 4,096 B -> 400 query_url_too_long
      await bootServer({ maxUpstreamUrlBytes: 300 });
      const tooLong = await fetch(
        `${baseUrl}/portfolio/api/projects/clearing/executions/search?scenarioName=${encodeURIComponent('保證金結算驗證測試'.repeat(5))}`,
        { headers: { Authorization: 'Bearer tok-alice' } },
      );
      expect(tooLong.status).toBe(400);
      expect(((await tooLong.json()) as SearchErrorResponseDto).error).toBe('query_url_too_long');

      // Foreign launchId integrity guard -> 502 upstream_integrity_error
      fake.horizonTotalOverride = null;
      fake.launchesByProject.set('clearing', [makeLaunch(101)]);
      fake.itemsByProject.set('clearing', [makeItem(999, 99999, { _forceIncludeForeign: true })]);
      await bootServer();
      const leak = await fetch(`${baseUrl}/portfolio/api/projects/clearing/executions/search?status=FAILED`, {
        headers: { Authorization: 'Bearer tok-alice' },
      });
      expect(leak.status).toBe(502);
      expect(((await leak.json()) as SearchErrorResponseDto).error).toBe('upstream_integrity_error');

      // Drift detection across pages
      fake.itemsByProject.set(
        'clearing',
        Array.from({ length: 60 }, (_, i) => makeItem(i + 1, 101)),
      );
      const p1 = (await (
        await fetch(`${baseUrl}/portfolio/api/projects/clearing/executions/search?status=FAILED&pageSize=25`, {
          headers: { Authorization: 'Bearer tok-alice' },
        })
      ).json()) as ExecutionSearchResponseDto;
      expect(p1.consistencyStatus).toBe('stable');
      fake.forceItemTotalElements = 58; // raw total shifted between P1 and P2!
      const p2 = (await (
        await fetch(`${baseUrl}/portfolio/api/projects/clearing/executions/search?cursor=${p1.pagination.nextCursor}`, {
          headers: { Authorization: 'Bearer tok-alice' },
        })
      ).json()) as ExecutionSearchResponseDto;
      expect(p2.consistencyStatus).toBe('drift_detected');
      expect(p2.pagination.totalAccuracy).toBe('unknown');
      expect(p2.warnings.some((w) => w.code === 'result_set_changed_during_paging')).toBe(true);
    });
  });

  // -------------------------------------------------------------------------
  // 4. Anchor Filter Integrity, Restart Caveat & TOCTOU (`TC-AF-01..09`, 3d/3e)
  // -------------------------------------------------------------------------
  describe('Anchor filter validation, Decisions 3d & 3e (TOCTOU T1/T2/T3)', () => {
    it('accepts case-insensitive type "launch" and rejects modified condition/type/sort with 409 (zero GET /item)', async () => {
      fake.filtersByProject.set('clearing', [makeValidAnchor(10, 'qi-all-default-launches', 'launch')]);
      await bootServer();
      const ok = await fetch(`${baseUrl}/portfolio/api/projects/clearing/executions/search?status=FAILED`, {
        headers: { Authorization: 'Bearer tok-alice' },
      });
      expect(ok.status).toBe(200);

      const tamperedCases: MockFilter[] = [
        { ...makeValidAnchor(10), conditions: [{ filteringField: 'number', condition: 'gte', value: '5' }] },
        {
          ...makeValidAnchor(10),
          conditions: [
            { filteringField: 'number', condition: 'gte', value: '1' },
            { filteringField: 'name', condition: 'cnt', value: 'foo' },
          ],
        },
        { ...makeValidAnchor(10), type: 'TestItem' },
        { ...makeValidAnchor(10), orders: [{ sortingColumn: 'startTime', isAsc: true }] },
      ];
      for (const bad of tamperedCases) {
        fake.requests = [];
        fake.filtersByProject.set('clearing', [bad]);
        const res = await fetch(`${baseUrl}/portfolio/api/projects/clearing/executions/search?status=FAILED`, {
          headers: { Authorization: 'Bearer tok-alice' },
        });
        expect(res.status).toBe(409);
        const body = (await res.json()) as SearchErrorResponseDto;
        expect(body.error).toBe('anchor_filter_modified');
        expect(body.canOptInBoundedFallback).toBe(true);
        expect(fake.requests.some((r) => r.path === '/api/v1/clearing/item')).toBe(false);
      }

      // Explicit user opt-in recovers with Path D!
      const optIn = (await (
        await fetch(
          `${baseUrl}/portfolio/api/projects/clearing/executions/search?status=FAILED&fallbackMode=bounded_path_d`,
          { headers: { Authorization: 'Bearer tok-alice' } },
        )
      ).json()) as ExecutionSearchResponseDto;
      expect(optIn.executionMode).toBe('path_d_bounded');
      expect(optIn.fallbackReason).toBe('explicit_user_opt_in');
    });

    it('distinguishes declarative expected 409 deleted vs observed-only 409 deleted vs undeclared post-restart never_configured (3d)', async () => {
      // Declarative via SEARCH_EXPECTED_ANCHOR_PROJECTS -> 409 even on cold start!
      fake.filtersByProject.set('clearing', []);
      await bootServer({ expectedAnchorProjectsCsv: 'clearing' });
      const declDel = await fetch(`${baseUrl}/portfolio/api/projects/clearing/executions/search?status=FAILED`, {
        headers: { Authorization: 'Bearer tok-alice' },
      });
      expect(declDel.status).toBe(409);
      const declBody = (await declDel.json()) as SearchErrorResponseDto;
      expect(declBody.error).toBe('anchor_filter_deleted');
      expect(declBody.details?.provenance).toBe('declarative_config');

      // Observed-only: succeeds once, then deleted -> 409 observed_in_process!
      fake.filtersByProject.set('clearing', [makeValidAnchor(10)]);
      await bootServer({ expectedAnchorProjectsCsv: '' });
      expect(
        (
          await fetch(`${baseUrl}/portfolio/api/projects/clearing/executions/search?status=FAILED`, {
            headers: { Authorization: 'Bearer tok-alice' },
          })
        ).status,
      ).toBe(200);
      fake.filtersByProject.set('clearing', []);
      const obsDel = await fetch(`${baseUrl}/portfolio/api/projects/clearing/executions/search?status=FAILED`, {
        headers: { Authorization: 'Bearer tok-alice' },
      });
      expect(obsDel.status).toBe(409);
      expect(((await obsDel.json()) as SearchErrorResponseDto).details?.provenance).toBe('observed_in_process');

      // Pod restart on undeclared project -> read-only caveat routes to Path D (never_configured)
      await bootServer({ expectedAnchorProjectsCsv: '' });
      const afterRestart = (await (
        await fetch(`${baseUrl}/portfolio/api/projects/clearing/executions/search?status=FAILED`, {
          headers: { Authorization: 'Bearer tok-alice' },
        })
      ).json()) as ExecutionSearchResponseDto;
      expect(afterRestart.executionMode).toBe('path_d_bounded');
      expect(afterRestart.fallbackReason).toBe('anchor_filter_never_configured');
    });

    it('detects mid-session delete & recreate (409 anchor_filter_recreated), T1->T2 delete (409), and T1->T2 modify caught at T3 (3e)', async () => {
      fake.itemsByProject.set(
        'clearing',
        Array.from({ length: 40 }, (_, i) => makeItem(i + 1, 101)),
      );
      await bootServer({ anchorPostCheck: true });

      // Page 1 pins filter id=10
      const p1 = (await (
        await fetch(`${baseUrl}/portfolio/api/projects/clearing/executions/search?status=FAILED&pageSize=25`, {
          headers: { Authorization: 'Bearer tok-alice' },
        })
      ).json()) as ExecutionSearchResponseDto;

      // Replace id=10 with new valid id=11 -> Page 2 returns 409 anchor_filter_recreated
      fake.filtersByProject.set('clearing', [makeValidAnchor(11)]);
      const p2 = await fetch(
        `${baseUrl}/portfolio/api/projects/clearing/executions/search?cursor=${p1.pagination.nextCursor}`,
        { headers: { Authorization: 'Bearer tok-alice' } },
      );
      expect(p2.status).toBe(409);
      const p2Body = (await p2.json()) as SearchErrorResponseDto;
      expect(p2Body.error).toBe('anchor_filter_recreated');
      expect(p2Body.consistencyStatus).toBe('stale_refresh_required');

      // Fresh Page 1 adopts new valid id=11
      const freshOk = await fetch(`${baseUrl}/portfolio/api/projects/clearing/executions/search?status=FAILED`, {
        headers: { Authorization: 'Bearer tok-alice' },
      });
      expect(freshOk.status).toBe(200);

      // TOCTOU delete between T1 & T2 (GET /item returns 404)
      fake.onItemRequest = async () => {
        fake.filtersByProject.set('clearing', []);
        return { status: 404, body: { errorCode: 40421 } };
      };
      const t2Del = await fetch(`${baseUrl}/portfolio/api/projects/clearing/executions/search?status=FAILED`, {
        headers: { Authorization: 'Bearer tok-alice' },
      });
      expect(t2Del.status).toBe(409);
      expect(((await t2Del.json()) as SearchErrorResponseDto).error).toBe('anchor_filter_deleted');

      // TOCTOU modify between T1 & T2, caught at T3 post-check!
      fake.filtersByProject.set('clearing', [makeValidAnchor(11)]);
      fake.onItemRequest = async () => {
        // Mutate filter right during T2!
        fake.filtersByProject.set('clearing', [
          { ...makeValidAnchor(11), conditions: [{ filteringField: 'number', condition: 'gte', value: '999' }] },
        ]);
        return null; // allow T2 item call to succeed
      };
      const t3Mod = await fetch(`${baseUrl}/portfolio/api/projects/clearing/executions/search?status=FAILED`, {
        headers: { Authorization: 'Bearer tok-alice' },
      });
      expect(t3Mod.status).toBe(409);
      expect(((await t3Mod.json()) as SearchErrorResponseDto).error).toBe('anchor_filter_modified');
      fake.onItemRequest = undefined;
    });
  });

  // -------------------------------------------------------------------------
  // 5. Path D Bounded Fallback (`K <= 18`) — Serial K-Way Merge & Partial Failures
  // -------------------------------------------------------------------------
  describe('Path D bounded fallback — serial k-way merge & partial coverage', () => {
    it('caps at 18 launches on never_configured, preserves strict serial c=1 global DESC merge across 3 pages (0 dups/skips)', async () => {
      fake.filtersByProject.set('clearing', []);
      const launches = Array.from({ length: 22 }, (_, i) =>
        makeLaunch(200 + i, { startTime: new Date(NOW_MS - (25 - i) * 60_000).toISOString() }),
      );
      fake.launchesByProject.set('clearing', launches);

      // Interleave 65 items across 3 of the newest 18 launches (ids 221, 220, 219), including millisecond ties!
      const items: Array<Record<string, unknown>> = [];
      for (let i = 1; i <= 65; i += 1) {
        const lid = i % 3 === 0 ? 221 : i % 3 === 1 ? 220 : 219;
        // Group consecutive pairs on same millisecond to verify strict itemId DESC tie-breaker!
        const secBucket = Math.floor(i / 2);
        items.push(
          makeItem(1000 + i, lid, {
            startTime: new Date(NOW_MS - (100 - secBucket) * 1_000).toISOString(),
          }),
        );
      }
      fake.itemsByProject.set('clearing', items);
      await bootServer();

      const collected: Array<{ launchId: number; itemId: number; ts: number }> = [];
      let cursor: string | null = null;
      let pages = 0;

      while (pages < 5) {
        pages += 1;
        const url = cursor
          ? `${baseUrl}/portfolio/api/projects/clearing/executions/search?cursor=${cursor}`
          : `${baseUrl}/portfolio/api/projects/clearing/executions/search?status=FAILED&pageSize=25`;
        const res = await fetch(url, { headers: { Authorization: 'Bearer tok-alice' } });
        expect(res.status).toBe(200);
        const dto = (await res.json()) as ExecutionSearchResponseDto;
        expect(dto.executionMode).toBe('path_d_bounded');
        expect(dto.fallbackReason).toBe('anchor_filter_never_configured');
        expect(dto.coverage.candidateLaunchCount).toBe(22);
        expect(dto.coverage.coveredLaunchCount).toBe(18);
        expect(dto.coverage.truncationReasons).toContain('fallback_launch_cap_exceeded');
        expect(dto.pagination.totalAccuracy).toBe('exact_within_bounds');
        expect(dto.pagination.totalElements).toBe(65);

        for (const it of dto.items) {
          collected.push({ launchId: it.launchId, itemId: it.itemId, ts: Date.parse(it.startTime) });
        }
        cursor = dto.pagination.nextCursor;
        if (!dto.pagination.hasNext) break;
      }

      expect(pages).toBe(3); // 25 + 25 + 15 = 65
      expect(collected).toHaveLength(65);
      expect(new Set(collected.map((c) => `${c.launchId}:${c.itemId}`)).size).toBe(65);
      // Strictly non-increasing `(startTime DESC, itemId DESC)` across ALL page boundaries!
      for (let i = 1; i < collected.length; i += 1) {
        const prev = collected[i - 1];
        const curr = collected[i];
        expect(prev.ts > curr.ts || (prev.ts === curr.ts && prev.itemId > curr.itemId)).toBe(true);
      }
      // Strictly serial execution (`c = 1`)!
      expect(fake.peakItemConcurrency).toBe(1);
    });

    it('routes OPERATOR & filterId-only 403 to Path D, fails closed with 403 when single-launch item also returns 403', async () => {
      await bootServer();
      const opRes = (await (
        await fetch(`${baseUrl}/portfolio/api/projects/clearing/executions/search?status=FAILED`, {
          headers: { Authorization: 'Bearer tok-op' },
        })
      ).json()) as ExecutionSearchResponseDto;
      expect(opRes.executionMode).toBe('path_d_bounded');
      expect(opRes.fallbackReason).toBe('operator_filter_id_restricted');

      // Non-OPERATOR getting 403 strictly on filterId, with single-launch 200 -> Path D
      fake.filterIdForbiddenForAll = true;
      const memberFb = (await (
        await fetch(`${baseUrl}/portfolio/api/projects/clearing/executions/search?status=FAILED`, {
          headers: { Authorization: 'Bearer tok-alice' },
        })
      ).json()) as ExecutionSearchResponseDto;
      expect(memberFb.executionMode).toBe('path_d_bounded');
      expect(memberFb.fallbackReason).toBe('operator_filter_id_restricted');

      // Both filterId AND single-launch 403 -> fail closed 403 forbidden!
      fake.singleLaunchItemForbiddenForAll = true;
      const bothDenied = await fetch(`${baseUrl}/portfolio/api/projects/clearing/executions/search?status=FAILED`, {
        headers: { Authorization: 'Bearer tok-alice' },
      });
      expect(bothDenied.status).toBe(403);
      expect(((await bothDenied.json()) as SearchErrorResponseDto).error).toBe('forbidden');
    });

    it('discloses partial_coverage + failedLaunchIds on single-launch error, and 502 if all launches fail', async () => {
      fake.filtersByProject.set('clearing', []);
      fake.launchesByProject.set('clearing', [makeLaunch(101), makeLaunch(102)]);
      fake.itemsByProject.set('clearing', [makeItem(1, 101), makeItem(2, 102)]);
      await bootServer();

      fake.onItemRequest = async (url) => {
        if (url.searchParams.get('filter.eq.launchId') === '102') {
          return { status: 500, body: { message: 'boom' } };
        }
        return null;
      };
      const partial = (await (
        await fetch(`${baseUrl}/portfolio/api/projects/clearing/executions/search?status=FAILED`, {
          headers: { Authorization: 'Bearer tok-alice' },
        })
      ).json()) as ExecutionSearchResponseDto;
      expect(partial.items.map((i) => i.itemId)).toEqual([1]);
      expect(partial.pagination.totalAccuracy).toBe('partial_coverage');
      expect(partial.pagination.totalElements).toBeNull();
      expect(partial.coverage.failedLaunchIds).toEqual([102]);
      expect(partial.coverage.truncationReasons).toContain('partial_launch_failure');
      expect(partial.warnings.some((w) => w.code === 'partial_launch_failure_order_gap')).toBe(true);

      // All fail -> 502 upstream_unavailable
      fake.onItemRequest = async () => ({ status: 503 });
      const allFail = await fetch(`${baseUrl}/portfolio/api/projects/clearing/executions/search?status=FAILED`, {
        headers: { Authorization: 'Bearer tok-alice' },
      });
      expect(allFail.status).toBe(502);
      expect(((await allFail.json()) as SearchErrorResponseDto).error).toBe('upstream_unavailable');
    });
  });

  // -------------------------------------------------------------------------
  // 6. Role-Aware AuthScopeKey, Continuation Sessions & Concurrency DRAIN_HOLD
  // -------------------------------------------------------------------------
  describe('effectiveAuthScopeKey, continuation session security & concurrency gate (3c)', () => {
    it('changes effectiveAuthScopeKey on role demotion and handles 409 demotion, 403 revocation, 410 cross-viewer, 400 conflict', async () => {
      const client = new ReportPortalClient({ upstreamOrigin: fake.origin, apiBasePath: '/api' });
      const before = await authorizeProjectViewer(client, TEST_CONFIG, 'tok-alice', 'clearing');
      expect(before.userRole).toBe('USER');
      expect(before.projectRole).toBe('MEMBER');
      expect(before.effectiveAuthScopeKey).toHaveLength(32);

      fake.itemsByProject.set(
        'clearing',
        Array.from({ length: 40 }, (_, i) => makeItem(i + 1, 101)),
      );
      await bootServer({ allowedProjects: 'clearing,risk' });

      const aliceP1 = (await (
        await fetch(`${baseUrl}/portfolio/api/projects/clearing/executions/search?status=FAILED&pageSize=25`, {
          headers: { Authorization: 'Bearer tok-alice' },
        })
      ).json()) as ExecutionSearchResponseDto;
      const bobP1 = (await (
        await fetch(`${baseUrl}/portfolio/api/projects/clearing/executions/search?status=FAILED&pageSize=25`, {
          headers: { Authorization: 'Bearer tok-bob' },
        })
      ).json()) as ExecutionSearchResponseDto;

      // Cross-viewer cursor -> 410 (no oracle)
      const steal = await fetch(
        `${baseUrl}/portfolio/api/projects/clearing/executions/search?cursor=${aliceP1.pagination.nextCursor}`,
        { headers: { Authorization: 'Bearer tok-bob' } },
      );
      expect(steal.status).toBe(410);
      expect(((await steal.json()) as SearchErrorResponseDto).error).toBe('search_session_expired');

      // Cross-project cursor -> 410
      const crossProj = await fetch(
        `${baseUrl}/portfolio/api/projects/risk/executions/search?cursor=${bobP1.pagination.nextCursor}`,
        { headers: { Authorization: 'Bearer tok-bob' } },
      );
      expect(crossProj.status).toBe(410);

      // Echoed mismatched criteria -> 400 cursor_criteria_conflict (does not consume token!)
      const mismatch = await fetch(
        `${baseUrl}/portfolio/api/projects/clearing/executions/search?cursor=${aliceP1.pagination.nextCursor}&status=PASSED&pageSize=25`,
        { headers: { Authorization: 'Bearer tok-alice' } },
      );
      expect(mismatch.status).toBe(400);
      expect(((await mismatch.json()) as SearchErrorResponseDto).error).toBe('cursor_criteria_conflict');

      // Advance clock 5 seconds; echoed matching relative criteria still matches symbolic hash!
      currentNowMs += 5_000;
      const bobP2 = await fetch(
        `${baseUrl}/portfolio/api/projects/clearing/executions/search?cursor=${bobP1.pagination.nextCursor}&status=FAILED&pageSize=25`,
        { headers: { Authorization: 'Bearer tok-bob' } },
      );
      expect(bobP2.status).toBe(200);

      // Demote Alice MEMBER -> OPERATOR: authScopeKey unchanged, effectiveAuthScopeKey CHANGED -> 409 session_permission_changed!
      fake.users.set('tok-alice', {
        token: 'tok-alice',
        userId: 'alice',
        userRole: 'USER',
        assignedProjects: { clearing: { projectId: 1, projectRole: 'OPERATOR', entryType: 'INTERNAL' } },
      });
      const after = await authorizeProjectViewer(client, TEST_CONFIG, 'tok-alice', 'clearing');
      expect(after.authScopeKey).toBe(before.authScopeKey);
      expect(after.effectiveAuthScopeKey).not.toBe(before.effectiveAuthScopeKey);

      const demoted = await fetch(
        `${baseUrl}/portfolio/api/projects/clearing/executions/search?cursor=${aliceP1.pagination.nextCursor}`,
        { headers: { Authorization: 'Bearer tok-alice' } },
      );
      expect(demoted.status).toBe(409);
      expect(((await demoted.json()) as SearchErrorResponseDto).error).toBe('session_permission_changed');

      // Revoke Alice completely -> 403 project_forbidden, evicts Alice only (NOT Bob!)
      const bobFresh = (await (
        await fetch(`${baseUrl}/portfolio/api/projects/clearing/executions/search?status=FAILED&pageSize=25`, {
          headers: { Authorization: 'Bearer tok-bob' },
        })
      ).json()) as ExecutionSearchResponseDto;
      fake.users.set('tok-alice', { token: 'tok-alice', userId: 'alice', userRole: 'USER', assignedProjects: {} });
      const revoked = await fetch(`${baseUrl}/portfolio/api/projects/clearing/executions/search?status=FAILED`, {
        headers: { Authorization: 'Bearer tok-alice' },
      });
      expect(revoked.status).toBe(403);
      // Bob's cursor remains alive!
      const bobStillValid = await fetch(
        `${baseUrl}/portfolio/api/projects/clearing/executions/search?cursor=${bobFresh.pagination.nextCursor}`,
        { headers: { Authorization: 'Bearer tok-bob' } },
      );
      expect(bobStillValid.status).toBe(200);
    });

    it('enforces session LRU bounds (per-viewer 8, Path D 20, global 128) and sliding 300s / hard 900s TTL', () => {
      const store = new SearchSessionStore({
        slidingTtlMs: 300_000,
        hardTtlMs: 900_000,
        maxSessions: 128,
        maxPathDSessions: 20,
        maxSessionsPerViewer: 8,
      });
      const baseInput = (viewerLogin: string, mode: 'strategy_a_plus' | 'path_d_bounded') => ({
        viewerLogin,
        effectiveGlobalRole: 'USER',
        effectiveProjectRole: 'MEMBER',
        effectiveAuthScopeKey: `key-${viewerLogin}`,
        project: 'clearing',
        normalizedCriteriaHash: 'h',
        criteria: {} as never,
        executionMode: mode,
        fallbackReason: null,
        anchorFilterId: mode === 'strategy_a_plus' ? 10 : null,
        resolvedLaunchIds: [101],
        launchMetaById: new Map(),
        candidateLaunchCount: 1,
        coveredLaunchCount: 1,
        horizonExcludedCount: 0,
        horizonBoundaryTieAmbiguous: false,
        urlTrimmedCount: 0,
        baseTruncationReasons: [],
        seenKeys: new Set<string>(),
        currentPage: 1,
      });

      // Per-viewer cap = 8
      for (let i = 0; i < 10; i += 1) store.create(baseInput('alice', 'strategy_a_plus'), 1000 + i);
      expect(store.getStats(1010).total).toBe(8);

      // Path D cap = 20 across multiple viewers
      for (let u = 0; u < 5; u += 1) {
        for (let i = 0; i < 6; i += 1) store.create(baseInput(`u${u}`, 'path_d_bounded'), 2000 + u * 10 + i);
      }
      expect(store.getStats(2100).pathD).toBe(20);

      // Hard TTL 900s clamps sliding 300s reset
      const s = store.create(baseInput('ttl-user', 'strategy_a_plus'), 10_000);
      expect(s.expiresAtMs).toBe(310_000);
      store.rotateAndTouch(s, 800_000);
      expect(s.expiresAtMs).toBe(910_000); // clamped to createdAt (10_000) + hardTtl (900_000)
    });

    it('enforces c=1 (429 search_busy + Retry-After), keeps authz BEFORE slot, and triggers DRAIN_HOLD + unknown_drain on abort (3c)', async () => {
      let releaseFirst!: () => void;
      const firstReachedItem = new Promise<void>((r) => {
        fake.onItemRequest = async () => {
          r();
          await new Promise<void>((done) => {
            releaseFirst = done;
          });
          return null;
        };
      });
      const svc = await bootServer({ abortDrainHoldMs: 250, abortDrainHoldHeavyMs: 500 });

      const firstCtrl = new AbortController();
      const firstPromise = fetch(`${baseUrl}/portfolio/api/projects/clearing/executions/search?status=FAILED`, {
        headers: { Authorization: 'Bearer tok-alice' },
        signal: firstCtrl.signal,
      }).catch(() => null);

      await firstReachedItem;
      expect(svc.gate.getState()).toBe('ACTIVE');

      // Authorized 2nd search -> immediate non-blocking 429 search_busy + Retry-After: 2
      const busy = await fetch(`${baseUrl}/portfolio/api/projects/clearing/executions/search?status=FAILED`, {
        headers: { Authorization: 'Bearer tok-bob' },
      });
      expect(busy.status).toBe(429);
      expect(busy.headers.get('retry-after')).toBe('2');
      assertPrivateNoStoreHeaders(busy);
      expect(((await busy.json()) as SearchErrorResponseDto).error).toBe('search_busy');

      // Unauthorized 2nd request while slot ACTIVE -> STILL gets 403 project_forbidden (NOT 429!)
      const unauthWhileBusy = await fetch(`${baseUrl}/portfolio/api/projects/risk/executions/search?status=FAILED`, {
        headers: { Authorization: 'Bearer tok-alice' },
      });
      expect(unauthWhileBusy.status).toBe(403);
      expect(((await unauthWhileBusy.json()) as SearchErrorResponseDto).error).toBe('project_forbidden');

      // Abort 1st request mid-flight -> transitions to DRAIN_HOLD + logs privacy-safe unknown_drain!
      firstCtrl.abort();
      await firstPromise;
      // Wait briefly for server close event propagation
      await new Promise((r) => setTimeout(r, 40));
      releaseFirst();

      expect(svc.gate.getState()).toBe('DRAIN_HOLD');
      expect(svc.gate.getMetricsSnapshot().unknownDrainTotal).toBe(1);
      expect(logs.some((l) => l.event === 'search_slot_drain_hold' && l.drainOutcome === 'unknown_drain')).toBe(true);

      // Immediate retry during DRAIN_HOLD -> 429 search_busy
      fake.onItemRequest = undefined;
      const duringHold = await fetch(`${baseUrl}/portfolio/api/projects/clearing/executions/search?status=FAILED`, {
        headers: { Authorization: 'Bearer tok-bob' },
      });
      expect(duringHold.status).toBe(429);

      // Advance logical clock past hold -> returns to IDLE and succeeds!
      currentNowMs += 300;
      expect(svc.gate.getState()).toBe('IDLE');
      const afterHold = await fetch(`${baseUrl}/portfolio/api/projects/clearing/executions/search?status=FAILED`, {
        headers: { Authorization: 'Bearer tok-bob' },
      });
      expect(afterHold.status).toBe(200);
    });

    it('applies heavy 5,000ms DRAIN_HOLD for iattr abort and waits cleanly during graceful shutdown', async () => {
      let now = 1_000_000;
      const gate = new SearchConcurrencyGate({
        abortDrainHoldMs: 3_000,
        abortDrainHoldHeavyMs: 5_000,
        nowMs: () => now,
      });
      const a1 = gate.tryAcquire();
      expect(a1.acquired).toBe(true);
      if (a1.acquired) {
        a1.release({
          kind: 'aborted',
          abortCause: 'upstream_timeout',
          elapsedUpstreamMs: 2_000,
          executionMode: 'strategy_a_plus',
          hadIattr: true,
        });
      }
      const denied = gate.tryAcquire();
      expect(denied.acquired).toBe(false);
      if (!denied.acquired) {
        expect(denied.reason).toBe('drain_hold');
        expect(denied.remainingHoldMs).toBe(5_000);
        expect(denied.retryAfterSeconds).toBe(5);
      }
      now += 5_001;
      expect(gate.getState()).toBe('IDLE');

      // Graceful shutdown drains active slot before resolving
      const active = gate.tryAcquire();
      expect(active.acquired).toBe(true);
      let drained = false;
      const drainP = gate.drainForShutdown(2_000).then((r) => {
        drained = true;
        return r;
      });
      await new Promise((r) => setTimeout(r, 20));
      expect(drained).toBe(false);
      const deniedShutdown = gate.tryAcquire();
      expect(deniedShutdown.acquired).toBe(false);
      if (active.acquired) active.release({ kind: 'clean' });
      const drainRes = await drainP;
      expect(drainRes.drainedCleanly).toBe(true);
      gate.dispose();

      // Healthz returns 503 during shutdown
      const svc = await bootServer();
      svc.gate.beginShutdown();
      const hz = await fetch(`${baseUrl}/portfolio/healthz`);
      expect(hz.status).toBe(503);
    });

    it('returns 504 upstream_timeout and engages DRAIN_HOLD when upstream exceeds SEARCH_UPSTREAM_TIMEOUT_MS, and supports HEAD', async () => {
      const svc = await bootServer({
        upstreamTimeoutMs: 200,
        totalDeadlineMs: 1_500,
        abortDrainHoldMs: 300,
      });
      fake.itemDelayMs = 350;
      const tOut = await fetch(`${baseUrl}/portfolio/api/projects/clearing/executions/search?status=FAILED`, {
        headers: { Authorization: 'Bearer tok-alice' },
      });
      expect(tOut.status).toBe(504);
      assertPrivateNoStoreHeaders(tOut);
      const errBody = (await tOut.json()) as SearchErrorResponseDto;
      expect(errBody.error).toBe('upstream_timeout');
      expect(errBody.retryable).toBe(true);
      expect(svc.gate.getState()).toBe('DRAIN_HOLD');
      expect(svc.gate.getMetricsSnapshot().unknownDrainTotal).toBe(1);

      // Advance past DRAIN_HOLD, clear delay, check HEAD returns empty body with headers
      fake.itemDelayMs = 0;
      currentNowMs += 350;
      const headRes = await fetch(`${baseUrl}/portfolio/api/projects/clearing/executions/search?status=FAILED`, {
        method: 'HEAD',
        headers: { Authorization: 'Bearer tok-alice' },
      });
      expect(headRes.status).toBe(200);
      assertPrivateNoStoreHeaders(headRes);
      expect(await headRes.text()).toBe('');
    });
  });

  // -------------------------------------------------------------------------
  // 7. Fast On-Demand Evidence Preview (`mode=search_preview`, Decisions 3f & 3g)
  // -------------------------------------------------------------------------
  describe('Fast on-demand Evidence Preview (mode=search_preview, Decisions 3f & 3g)', () => {
    it('enforces 3-4 call fast lookup, Decision 3g empty siblings, 3f 8KiB/64KiB log caps & logsStatus, and bypasses BUG-EXT-01', async () => {
      fake.launchesByProject.set('clearing', [
        makeLaunch(101, { status: 'FAILED' }),
        makeLaunch(102, { status: 'INTERRUPTED' }),
      ]);
      fake.itemsByProject.set('clearing', [
        makeItem(1001, 101, { status: 'SKIPPED', issue: { issueType: 'ti001' } }),
        makeItem(1002, 102, { status: 'FAILED', issue: { issueType: 'pb_custom' } }),
      ]);
      fake.subtypesByProject.set('clearing', {
        PRODUCT_BUG: [
          { locator: 'pb_custom', typeRef: 'PRODUCT_BUG', shortName: 'PBC', longName: 'Custom PB', color: '#cc0000' },
        ],
      });
      // 10 entries: first is 9,500 chars (> 8,192 entry cap), rest are 8,000 chars (total > 65,536 payload cap!)
      const bigLogs = [
        { id: 1, time: NOW_ISO, level: 'ERROR', message: 'A'.repeat(9_500) },
        ...Array.from({ length: 9 }, (_, i) => ({
          id: i + 2,
          time: NOW_ISO,
          level: 'INFO',
          message: 'B'.repeat(8_000),
        })),
      ];
      fake.logsByItem.set(1001, { content: bigLogs, totalElements: 45 });
      fake.logsByItem.set(1002, { content: [], totalElements: 0 });
      await bootServer();
      fake.requests = [];

      const res = await fetch(
        `${baseUrl}/portfolio/api/projects/clearing/items/1001/evidence?launchId=101&mode=search_preview`,
        { headers: { Authorization: 'Bearer tok-alice' } },
      );
      expect(res.status).toBe(200);
      assertPrivateNoStoreHeaders(res);
      const body = (await res.json()) as SearchPreviewEvidenceResponseDto;

      expect(body.mode).toBe('search_preview');
      expect(body.physicalKey).toBe('clearing:101:1001');
      // Decision 3g
      expect(body.ambiguousLaunchRecords).toEqual([]);
      expect(body.item.launchCardinality).toBeNull();
      expect(body.item.isAmbiguousInLaunch).toBeNull();
      // Bare item tags + PD-DI-05 withheld auto-TI
      expect(body.item.tags).toEqual(['smoke-tag']);
      expect(body.item.defect).toBeNull();
      expect(body.item.autoTiSuppressed).toBe(true);
      // Launch context
      expect(body.launchContext.launchId).toBe(101);
      expect(body.launchContext.launchNumber).toBe(101);
      expect(body.launchContext.tags).toEqual(['nightly-bare']);
      expect(body.launchContext.qualified).toBe(true);
      expect(body.launchContext.inOverviewWindow).toBeNull();
      expect(body.baselineStatus).toBe('deferred_preview');
      // Decision 3f log bounds
      expect(body.logsStatus).toBe('loaded');
      expect(body.logsLimitApplied).toBe(20);
      expect(body.logsTotalCount).toBe(45);
      expect(body.logsTruncated).toBe(true);
      expect(body.logsOrder).toBe('desc');
      expect(body.logs[0].message.length).toBe(8_192);
      expect(body.logs[0].truncated).toBe(true);
      const totalChars = body.logs.reduce((s, l) => s + l.message.length, 0);
      expect(totalChars).toBe(65_536);

      // Verify exact lightweight call profile (zero /launch list scan, zero /launch/mode, zero /item list scan!)
      expect(fake.requests.some((r) => r.path === '/api/v1/clearing/launch')).toBe(false);
      expect(fake.requests.some((r) => r.path.includes('/launch/mode'))).toBe(false);
      expect(fake.requests.some((r) => r.path === '/api/v1/clearing/item')).toBe(false);
      const logReq = fake.requests.find((r) => r.path === '/api/v1/clearing/log');
      expect(logReq?.rawQuery).toContain('page.size=20');
      expect(logReq?.rawQuery).toContain('page.sort=logTime%2CDESC');

      // INTERRUPTED launch -> not_applicable_excluded_launch + custom subtype + empty logsStatus
      const intBody = (await (
        await fetch(`${baseUrl}/portfolio/api/projects/clearing/items/1002/evidence?launchId=102&mode=search_preview`, {
          headers: { Authorization: 'Bearer tok-alice' },
        })
      ).json()) as SearchPreviewEvidenceResponseDto;
      expect(intBody.baselineStatus).toBe('not_applicable_excluded_launch');
      expect(intBody.launchContext.diagnosticKind).toBe('interrupted');
      expect(intBody.item.defect?.shortName).toBe('PBC');
      expect(intBody.logsStatus).toBe('empty');
      expect(intBody.logsTruncated).toBe(false);

      // Log upstream failure -> graceful 200 with logsStatus='unavailable'
      fake.onLogsRequest = () => ({ status: 503 });
      const unavail = (await (
        await fetch(`${baseUrl}/portfolio/api/projects/clearing/items/1001/evidence?launchId=101&mode=search_preview`, {
          headers: { Authorization: 'Bearer tok-alice' },
        })
      ).json()) as SearchPreviewEvidenceResponseDto;
      expect(unavail.logsStatus).toBe('unavailable');
      expect(unavail.logs).toEqual([]);
      expect(unavail.logsTotalCount).toBeNull();
    });

    it('returns exact ownership/authz errors without substitution (403 item_forbidden vs project_forbidden, 404 mismatches)', async () => {
      fake.launchesByProject.set('clearing', [
        makeLaunch(101),
        makeLaunch(200, { mode: 'DEBUG', status: 'PASSED' }),
        makeLaunch(201, { mode: 'DEFAULT', status: 'IN_PROGRESS' }),
      ]);
      fake.itemsByProject.set('clearing', [
        makeItem(1001, 101),
        makeItem(1002, 101, { hasChildren: true, type: 'SUITE', statistics: { executions: { total: 5 } } }),
        makeItem(1003, 101, { _forbidView: true }),
      ]);
      await bootServer();

      // Unassigned project -> 403 project_forbidden
      const pf = await fetch(`${baseUrl}/portfolio/api/projects/risk/items/1001/evidence?launchId=101&mode=search_preview`, {
        headers: { Authorization: 'Bearer tok-alice' },
      });
      expect(pf.status).toBe(403);
      expect(((await pf.json()) as SearchErrorResponseDto).error).toBe('project_forbidden');

      // OPERATOR on DEBUG launch -> authz first -> 403 item_forbidden (NOT 404!)
      const opDbg = await fetch(
        `${baseUrl}/portfolio/api/projects/clearing/items/1001/evidence?launchId=200&mode=search_preview`,
        { headers: { Authorization: 'Bearer tok-op' } },
      );
      expect(opDbg.status).toBe(403);
      expect(((await opDbg.json()) as SearchErrorResponseDto).error).toBe('item_forbidden');

      // MEMBER on DEBUG & IN_PROGRESS -> 404 target_excluded_launch
      const memDbg = await fetch(
        `${baseUrl}/portfolio/api/projects/clearing/items/1001/evidence?launchId=200&mode=search_preview`,
        { headers: { Authorization: 'Bearer tok-alice' } },
      );
      expect(memDbg.status).toBe(404);
      expect(((await memDbg.json()) as SearchErrorResponseDto).error).toBe('target_excluded_launch');

      const memProg = await fetch(
        `${baseUrl}/portfolio/api/projects/clearing/items/1001/evidence?launchId=201&mode=search_preview`,
        { headers: { Authorization: 'Bearer tok-alice' } },
      );
      expect(memProg.status).toBe(404);
      expect(((await memProg.json()) as SearchErrorResponseDto).error).toBe('target_excluded_launch');

      // Restricted item -> 403 item_forbidden
      const itemForb = await fetch(
        `${baseUrl}/portfolio/api/projects/clearing/items/1003/evidence?launchId=101&mode=search_preview`,
        { headers: { Authorization: 'Bearer tok-alice' } },
      );
      expect(itemForb.status).toBe(403);
      expect(((await itemForb.json()) as SearchErrorResponseDto).error).toBe('item_forbidden');

      // Launch mismatch (item 1001 belongs to 101, requested under 102) -> 404 target_launch_mismatch
      fake.launchesByProject.get('clearing')!.push(makeLaunch(102));
      const mismatch = await fetch(
        `${baseUrl}/portfolio/api/projects/clearing/items/1001/evidence?launchId=102&mode=search_preview`,
        { headers: { Authorization: 'Bearer tok-alice' } },
      );
      expect(mismatch.status).toBe(404);
      expect(((await mismatch.json()) as SearchErrorResponseDto).error).toBe('target_launch_mismatch');

      // Non-statistical leaf -> 404 target_not_statistical_leaf
      const nonLeaf = await fetch(
        `${baseUrl}/portfolio/api/projects/clearing/items/1002/evidence?launchId=101&mode=search_preview`,
        { headers: { Authorization: 'Bearer tok-alice' } },
      );
      expect(nonLeaf.status).toBe(404);
      expect(((await nonLeaf.json()) as SearchErrorResponseDto).error).toBe('target_not_statistical_leaf');

      // Missing item -> 404 target_not_found
      const missing = await fetch(
        `${baseUrl}/portfolio/api/projects/clearing/items/9999/evidence?launchId=101&mode=search_preview`,
        { headers: { Authorization: 'Bearer tok-alice' } },
      );
      expect(missing.status).toBe(404);
      expect(((await missing.json()) as SearchErrorResponseDto).error).toBe('target_not_found');

      // Invalid mode -> 400 invalid_parameter
      const badMode = await fetch(
        `${baseUrl}/portfolio/api/projects/clearing/items/1001/evidence?launchId=101&mode=bogus`,
        { headers: { Authorization: 'Bearer tok-alice' } },
      );
      expect(badMode.status).toBe(400);
      expect(((await badMode.json()) as SearchErrorResponseDto).error).toBe('invalid_parameter');
    });
  });

  // -------------------------------------------------------------------------
  // 8. Bounded Facets, Cache Isolation & Strict Privacy Log Redaction
  // -------------------------------------------------------------------------
  describe('Bounded facets & strict privacy log redaction', () => {
    it('separates launch vs item suggestions, strips seed keys, caches per effectiveAuthScopeKey, and degrades gracefully on error', async () => {
      fake.launchAttrKeys.set('clearing', ['pf.env', 'pf.seed_hidden', ...Array.from({ length: 60 }, (_, i) => `lk_${i}`)]);
      fake.itemAttrKeys.set('clearing', ['component', 'seed_hidden', 'layer']);
      fake.launchAttrValues.set('clearing', { 'pf.env': ['sit', 'uat', 'preprod'] });
      await bootServer();

      const r1 = await fetch(`${baseUrl}/portfolio/api/projects/clearing/executions/facets?source=both`, {
        headers: { Authorization: 'Bearer tok-alice' },
      });
      expect(r1.status).toBe(200);
      assertPrivateNoStoreHeaders(r1);
      const f1 = (await r1.json()) as ExecutionFacetsResponseDto;
      expect(f1.cached).toBe(false);
      expect(f1.launch?.isSample).toBe(true);
      expect(f1.launch?.complete).toBe(false);
      expect(f1.launch?.countsAvailable).toBe(false);
      expect(f1.launch?.maxItems).toBe(50);
      expect(f1.launch?.items).toHaveLength(50);
      expect(f1.launch?.truncated).toBe(true);
      expect(f1.launch?.items).not.toContain('pf.seed_hidden');
      expect(f1.item?.items).toEqual(['component', 'layer']);

      // Cache hit for Alice (same role)
      const f2 = (await (
        await fetch(`${baseUrl}/portfolio/api/projects/clearing/executions/facets?source=both`, {
          headers: { Authorization: 'Bearer tok-alice' },
        })
      ).json()) as ExecutionFacetsResponseDto;
      expect(f2.cached).toBe(true);

      // NOT cached for Bob (different effectiveAuthScopeKey!)
      const fBob = (await (
        await fetch(`${baseUrl}/portfolio/api/projects/clearing/executions/facets?source=both`, {
          headers: { Authorization: 'Bearer tok-bob' },
        })
      ).json()) as ExecutionFacetsResponseDto;
      expect(fBob.cached).toBe(false);

      // refresh=1 bypasses cache
      const fRef = (await (
        await fetch(`${baseUrl}/portfolio/api/projects/clearing/executions/facets?source=both&refresh=1`, {
          headers: { Authorization: 'Bearer tok-alice' },
        })
      ).json()) as ExecutionFacetsResponseDto;
      expect(fRef.cached).toBe(false);

      // Values require source=launch|item (not both)
      const badVal = await fetch(`${baseUrl}/portfolio/api/projects/clearing/executions/facets?source=both&key=pf.env`, {
        headers: { Authorization: 'Bearer tok-alice' },
      });
      expect(badVal.status).toBe(400);

      const vals = (await (
        await fetch(`${baseUrl}/portfolio/api/projects/clearing/executions/facets?source=launch&key=pf.env&q=u`, {
          headers: { Authorization: 'Bearer tok-alice' },
        })
      ).json()) as ExecutionFacetsResponseDto;
      expect(vals.launch?.items).toEqual(['uat']);
      expect(vals.item).toBeNull();

      // Graceful degradation on upstream 500 -> 200 empty lists + warning, NOT cached!
      fake.onFacetsRequest = () => ({ status: 500 });
      const deg = (await (
        await fetch(`${baseUrl}/portfolio/api/projects/clearing/executions/facets?source=item&refresh=1`, {
          headers: { Authorization: 'Bearer tok-alice' },
        })
      ).json()) as ExecutionFacetsResponseDto;
      expect(deg.item?.items).toEqual([]);
      expect(deg.warnings.length).toBeGreaterThan(0);

      fake.onFacetsRequest = undefined;
      const recovered = (await (
        await fetch(`${baseUrl}/portfolio/api/projects/clearing/executions/facets?source=item`, {
          headers: { Authorization: 'Bearer tok-alice' },
        })
      ).json()) as ExecutionFacetsResponseDto;
      expect(recovered.cached).toBe(false);
      expect(recovered.item?.items).toEqual(['component', 'layer']);
    });

    it('never leaks scenarioName, testCaseId, launchName, tag values, tokens, cursors, or log bodies into logs or error JSON', async () => {
      const secretScenario = 'SECRET_CLIENT_ACCOUNT_998877';
      const secretTcId = 'SECRET_TC_ID_554433';
      const secretLaunch = 'SECRET_LAUNCH_NAME_221100';
      const secretTagVal = 'SECRET_INSTRUMENT_TAG_XYZ';
      const secretLog = 'SECRET_STACKTRACE_LINE_PASSWORD_ABC';
      const secretToken = 'tok-alice-super-secret-jwt';

      fake.users.set(secretToken, {
        token: secretToken,
        userId: 'alice',
        userRole: 'USER',
        assignedProjects: { clearing: { projectId: 1, projectRole: 'MEMBER', entryType: 'INTERNAL' } },
      });
      fake.itemsByProject.set(
        'clearing',
        Array.from({ length: 30 }, (_, i) => makeItem(i + 1, 101, { name: `${secretScenario} #${i}` })),
      );
      fake.logsByItem.set(1, { content: [{ id: 1, time: NOW_ISO, level: 'ERROR', message: secretLog }] });
      await bootServer();

      // 1. Successful search returning opaque cursor
      const ok = (await (
        await fetch(
          `${baseUrl}/portfolio/api/projects/clearing/executions/search?scenarioName=${secretScenario}&launchName=${secretLaunch}&lattr=pf.env:${secretTagVal}&pageSize=25`,
          { headers: { Authorization: `Bearer ${secretToken}` } },
        )
      ).json()) as ExecutionSearchResponseDto;
      const cursor = ok.pagination.nextCursor ?? '';

      // 2. Validation error with sensitive values
      const err1Text = await (
        await fetch(
          `${baseUrl}/portfolio/api/projects/clearing/executions/search?lattr=k:${secretTagVal},comma`,
          { headers: { Authorization: `Bearer ${secretToken}` } },
        )
      ).text();
      const err2Text = await (
        await fetch(
          `${baseUrl}/portfolio/api/projects/clearing/executions/search?testCaseId=%20${secretTcId}`,
          { headers: { Authorization: `Bearer ${secretToken}` } },
        )
      ).text();

      // 3. Evidence preview with sensitive log line
      await fetch(`${baseUrl}/portfolio/api/projects/clearing/items/1/evidence?launchId=101&mode=search_preview`, {
        headers: { Authorization: `Bearer ${secretToken}` },
      });

      const allLogsStr = JSON.stringify(logs);
      for (const secret of [secretScenario, secretTcId, secretLaunch, secretTagVal, secretLog, secretToken]) {
        expect(allLogsStr).not.toContain(secret);
        expect(err1Text).not.toContain(secret);
        expect(err2Text).not.toContain(secret);
      }
      if (cursor) {
        expect(allLogsStr).not.toContain(cursor);
      }
    });
  });

  // -------------------------------------------------------------------------
  // 9. Stage 2.1 Hardening: Cumulative Item-Volume Budget & Graceful Shutdown
  // -------------------------------------------------------------------------
  describe('Stage 2.1 H-03 estimated item budget guard & H-04 graceful shutdown headers', () => {
    it('trims oldest dense launches once cumulative statistics.executions.total exceeds maxEstimatedItems (zero extra RP calls)', async () => {
      // Seed 10 dense Shared System Test Launches x 1,600 statistical cases = 16,000 total cases.
      const denseLaunches = Array.from({ length: 10 }, (_, idx) =>
        makeLaunch(300 + idx, {
          name: 'shared-system-test-eod',
          number: idx + 1,
          startTime: new Date(NOW_MS - (10 - idx) * 3_600_000).toISOString(),
          statistics: { executions: { total: 1_600, passed: 1_440, failed: 160 } },
        }),
      );
      fake.launchesByProject.set('clearing', denseLaunches);
      fake.itemsByProject.set('clearing', [
        makeItem(9001, 309, { name: 'verify_margin_dense_newest', status: 'FAILED', startTime: new Date(NOW_MS - 1_000_000).toISOString() }),
        makeItem(9002, 305, { name: 'verify_margin_dense_fifth', status: 'FAILED', startTime: new Date(NOW_MS - 5_000_000).toISOString() }),
        makeItem(9003, 300, { name: 'verify_margin_dense_trimmed_oldest', status: 'FAILED', startTime: new Date(NOW_MS - 9_000_000).toISOString() }),
      ]);
      await bootServer({ maxLaunches: 50, maxEstimatedItems: 8_000 });

      const res = await fetch(
        `${baseUrl}/portfolio/api/projects/clearing/executions/search?status=FAILED&window=14d&windowExplicit=true&pageSize=25`,
        { headers: { Authorization: 'Bearer tok-alice' } },
      );
      expect(res.status).toBe(200);
      const dto = (await res.json()) as ExecutionSearchResponseDto;
      expect(dto.executionMode).toBe('strategy_a_plus');
      expect(dto.coverage.candidateLaunchCount).toBe(10);
      // 5 x 1,600 = 8,000 <= 8,000; adding 6th (9,600) stops deterministically newest-first (309..305).
      expect(dto.coverage.coveredLaunchCount).toBe(5);
      expect(dto.coverage.itemBudgetTrimmedCount).toBe(5);
      expect(dto.coverage.estimatedCoveredItems).toBe(8_000);
      expect(dto.coverage.maxEstimatedItems).toBe(8_000);
      expect(dto.coverage.truncationReasons).toContain('estimated_item_budget_exceeded');
      expect(dto.coverage.truncationReasons).not.toContain('launch_cap_exceeded');
      expect(dto.coverage.complete).toBe(false);
      expect(dto.pagination.totalAccuracy).toBe('exact_within_bounds');
      expect(dto.items.map((i) => i.launchId)).toEqual([309, 305]);

      const itemReq = fake.requests.find((r) => r.path === '/api/v1/clearing/item');
      expect(itemReq?.rawQuery).toContain('filter.in.launchId=309,308,307,306,305');
    });

    it('always keeps at least 1 launch even when a single ultra-dense launch exceeds maxEstimatedItems (e.g. 5,000 > 1,000)', async () => {
      fake.launchesByProject.set('clearing', [
        makeLaunch(402, {
          name: 'ultra-dense-newest',
          number: 2,
          startTime: new Date(NOW_MS - 3_600_000).toISOString(),
          statistics: { executions: { total: 5_000, passed: 4_500, failed: 500 } },
        }),
        makeLaunch(401, {
          name: 'ultra-dense-older',
          number: 1,
          startTime: new Date(NOW_MS - 7_200_000).toISOString(),
          statistics: { executions: { total: 5_000, passed: 4_500, failed: 500 } },
        }),
      ]);
      fake.itemsByProject.set('clearing', [
        makeItem(9101, 402, { name: 'verify_ultra_dense_leaf', status: 'FAILED' }),
        makeItem(9102, 401, { name: 'verify_ultra_dense_trimmed', status: 'FAILED' }),
      ]);
      await bootServer({ maxLaunches: 50, maxEstimatedItems: 1_000 });

      const res = await fetch(
        `${baseUrl}/portfolio/api/projects/clearing/executions/search?status=FAILED&window=14d&windowExplicit=true&pageSize=25`,
        { headers: { Authorization: 'Bearer tok-alice' } },
      );
      expect(res.status).toBe(200);
      const dto = (await res.json()) as ExecutionSearchResponseDto;
      expect(dto.coverage.coveredLaunchCount).toBe(1);
      expect(dto.coverage.itemBudgetTrimmedCount).toBe(1);
      expect(dto.coverage.estimatedCoveredItems).toBe(5_000);
      expect(dto.coverage.truncationReasons).toContain('estimated_item_budget_exceeded');
      expect(dto.items.map((i) => i.itemId)).toEqual([9101]);

      // Single 5,000-case launch alone in project -> still covered with trimmedCount=0 and no truncation!
      fake.launchesByProject.set('clearing', [
        makeLaunch(402, {
          name: 'ultra-dense-only',
          number: 1,
          startTime: new Date(NOW_MS - 3_600_000).toISOString(),
          statistics: { executions: { total: 5_000, passed: 4_500, failed: 500 } },
        }),
      ]);
      const soloRes = await fetch(
        `${baseUrl}/portfolio/api/projects/clearing/executions/search?status=FAILED&window=14d&windowExplicit=true&pageSize=25`,
        { headers: { Authorization: 'Bearer tok-alice' } },
      );
      expect(soloRes.status).toBe(200);
      const soloDto = (await soloRes.json()) as ExecutionSearchResponseDto;
      expect(soloDto.coverage.coveredLaunchCount).toBe(1);
      expect(soloDto.coverage.itemBudgetTrimmedCount).toBe(0);
      expect(soloDto.coverage.estimatedCoveredItems).toBe(5_000);
      expect(soloDto.coverage.truncationReasons).not.toContain('estimated_item_budget_exceeded');
      expect(soloDto.coverage.complete).toBe(true);
    });

    it('does not trim standard 80-case Tier-L launches up to maxLaunches=50 under default maxEstimatedItems=8000', async () => {
      const tierLLaunches = Array.from({ length: 50 }, (_, idx) =>
        makeLaunch(500 + idx, {
          name: 'tier-l-regression',
          number: idx + 1,
          startTime: new Date(NOW_MS - (50 - idx) * 60_000).toISOString(),
          statistics: { executions: { total: 80, passed: 72, failed: 8 } },
        }),
      );
      fake.launchesByProject.set('clearing', tierLLaunches);
      fake.itemsByProject.set('clearing', [makeItem(9201, 549, { name: 'verify_tierl_leaf', status: 'FAILED' })]);
      await bootServer({ maxLaunches: 50 });

      const res = await fetch(
        `${baseUrl}/portfolio/api/projects/clearing/executions/search?status=FAILED&window=14d&windowExplicit=true&pageSize=25`,
        { headers: { Authorization: 'Bearer tok-alice' } },
      );
      expect(res.status).toBe(200);
      const dto = (await res.json()) as ExecutionSearchResponseDto;
      expect(dto.coverage.coveredLaunchCount).toBe(50);
      expect(dto.coverage.itemBudgetTrimmedCount).toBe(0);
      expect(dto.coverage.estimatedCoveredItems).toBe(4_000);
      expect(dto.coverage.maxEstimatedItems).toBe(8_000);
      expect(dto.coverage.truncationReasons).toEqual([]);
      expect(dto.coverage.complete).toBe(true);
    });

    it('parses and clamps SEARCH_MAX_ESTIMATED_ITEMS via loadSearchConfigFromEnv', () => {
      expect(loadSearchConfigFromEnv({}).maxEstimatedItems).toBe(8_000);
      expect(loadSearchConfigFromEnv({ SEARCH_MAX_ESTIMATED_ITEMS: '6400' }).maxEstimatedItems).toBe(6_400);
      expect(loadSearchConfigFromEnv({ SEARCH_MAX_ESTIMATED_ITEMS: '100' }).maxEstimatedItems).toBe(500);
      expect(loadSearchConfigFromEnv({ SEARCH_MAX_ESTIMATED_ITEMS: '999999' }).maxEstimatedItems).toBe(200_000);
      expect(() => loadSearchConfigFromEnv({ SEARCH_MAX_ESTIMATED_ITEMS: 'not-a-num' })).toThrow();
    });

    it('emits Connection: close and 503 draining on /healthz during graceful shutdown (DEF-QA-S2-005)', async () => {
      const searchSvc = await bootServer();
      const healthy = await fetch(`${baseUrl}/portfolio/healthz`);
      expect(healthy.status).toBe(200);

      searchSvc.gate.beginShutdown();
      const drainingHealth = await fetch(`${baseUrl}/portfolio/healthz`);
      expect(drainingHealth.status).toBe(503);
      expect(drainingHealth.headers.get('connection')?.toLowerCase()).toBe('close');

      const drainingSearch = await fetch(
        `${baseUrl}/portfolio/api/projects/clearing/executions/search?status=FAILED&window=14d&windowExplicit=true&pageSize=25`,
        { headers: { Authorization: 'Bearer tok-alice' } },
      );
      expect(drainingSearch.status).toBe(429);
      expect(drainingSearch.headers.get('connection')?.toLowerCase()).toBe('close');
    });
  });

  // -------------------------------------------------------------------------
  // 10. Final Targeted Remediation: DEF-QA-S21-001 Bounded Refill Deadline Guard
  // -------------------------------------------------------------------------
  describe('DEF-QA-S21-001 bounded query refill and deadline handling', () => {
    it('proactively stops Strategy A+ refill before an unaffordable dense page, runs T3 post-check, avoids DRAIN_HOLD, and preserves exact cursor & physical identity', async () => {
      // Seed 1 launch with inherited launch attr `pf.env:uat`:
      // - Newest 300 items (pages 1..3) lack own `pf.env:uat` (0 survivors on pages 1..3)
      // - Page 4 contains 4 genuine Case-level `pf.env:uat` matches (including 2 duplicate testCaseId records)
      fake.launchesByProject.set('clearing', [
        makeLaunch(601, {
          name: 'shared-dense-refill-test',
          number: 1,
          startTime: new Date(NOW_MS - 3_600_000).toISOString(),
          attributes: [{ key: 'pf.env', value: 'uat' }],
          statistics: { executions: { total: 420, passed: 400, failed: 20 } },
        }),
      ]);
      const items: Record<string, unknown>[] = [];
      for (let i = 0; i < 420; i += 1) {
        const itemId = 10_420 - i;
        const startIso = new Date(NOW_MS - (i + 1) * 1_000).toISOString();
        const isPage4Match = i >= 300 && i < 304;
        const isDupPair = i === 300 || i === 301;
        items.push(
          makeItem(itemId, 601, {
            name: isPage4Match ? `dense_match_${itemId}` : `dense_inherited_only_${itemId}`,
            testCaseId: isDupPair ? 'TC-DENSE-DUP' : `TC-DENSE-${itemId}`,
            status: 'FAILED',
            startTime: startIso,
            attributes: isPage4Match ? [{ key: 'pf.env', value: 'uat' }] : [{ key: 'component', value: 'other' }],
          }),
        );
      }
      fake.itemsByProject.set('clearing', items);

      // 3 pages @ 250ms = ~750ms; remaining ~550ms < ceil(250 * 1.2) + 350 = 650ms -> stops cleanly before page 4!
      const searchSvc = await bootServer({
        totalDeadlineMs: 1_350,
        upstreamTimeoutMs: 1_000,
        abortDrainHoldHeavyMs: 500,
      });
      fake.itemDelayMs = 250;

      const res1 = await fetch(
        `${baseUrl}/portfolio/api/projects/clearing/executions/search?iattr=pf.env:uat&window=14d&windowExplicit=true&pageSize=25`,
        { headers: { Authorization: 'Bearer tok-alice' } },
      );
      expect(res1.status).toBe(200);
      const dto1 = (await res1.json()) as ExecutionSearchResponseDto;
      expect(dto1.items).toHaveLength(0);
      expect(dto1.pagination.scannedRowsOnRequest).toBeGreaterThanOrEqual(100);
      expect(dto1.pagination.scannedRowsOnRequest).toBeLessThanOrEqual(300);
      expect(dto1.pagination.totalAccuracy).toBe('partial_coverage');
      expect(dto1.coverage.complete).toBe(false);
      expect(dto1.coverage.truncationReasons).toContain('deadline_exceeded');
      expect(dto1.warnings.some((w) => w.code === 'empty_slice_more_available')).toBe(true);
      expect(dto1.coverage.anchorValidation?.postChecked).toBe(true);
      expect(dto1.pagination.hasNext).toBe(true);
      expect(dto1.pagination.nextCursor).toBeTruthy();
      expect(searchSvc.gate.getState()).toBe('IDLE');
      expect(searchSvc.gate.getMetricsSnapshot().unknownDrainTotal).toBe(0);

      // Continue with nextCursor until exhausted -> must find all 4 genuine matches with zero skips or duplicates
      fake.itemDelayMs = 0;
      const collected: ExecutionSearchResponseDto['items'] = [];
      let cursor: string | null = dto1.pagination.nextCursor;
      let lastDto = dto1;
      let hops = 0;
      while (cursor && hops < 5) {
        hops += 1;
        const cont = await fetch(
          `${baseUrl}/portfolio/api/projects/clearing/executions/search?cursor=${encodeURIComponent(cursor)}`,
          { headers: { Authorization: 'Bearer tok-alice' } },
        );
        expect(cont.status).toBe(200);
        lastDto = (await cont.json()) as ExecutionSearchResponseDto;
        collected.push(...lastDto.items);
        cursor = lastDto.pagination.nextCursor;
      }

      expect(collected.map((r) => `${r.launchId}:${r.itemId}`)).toEqual([
        '601:10120',
        '601:10119',
        '601:10118',
        '601:10117',
      ]);
      // Duplicate physical records within same launch stay distinct & annotated (Decision 3g)
      expect(collected[0].pageDuplicateInLaunch).toBe(true);
      expect(collected[1].pageDuplicateInLaunch).toBe(true);
      expect(collected[2].pageDuplicateInLaunch).toBe(false);
      expect(collected[3].pageDuplicateInLaunch).toBe(false);
      expect(lastDto.pagination.hasNext).toBe(false);
      expect(lastDto.pagination.totalAccuracy).toBe('exact');
      expect(lastDto.pagination.totalElements).toBe(4);
    });

    it('gracefully degrades an unexpected mid-flight refill page 2 timeout to 200 partial_coverage while preserving T3 post-check, DRAIN_HOLD, and cursor retry', async () => {
      fake.launchesByProject.set('clearing', [
        makeLaunch(602, {
          name: 'refill-spike-test',
          number: 1,
          startTime: new Date(NOW_MS - 3_600_000).toISOString(),
          attributes: [{ key: 'pf.env', value: 'uat' }],
        }),
      ]);
      const items: Record<string, unknown>[] = [];
      for (let i = 0; i < 200; i += 1) {
        const itemId = 20_200 - i;
        const startIso = new Date(NOW_MS - (i + 1) * 1_000).toISOString();
        // 10 matches on page 1 (indices 0..9) + 15 matches on page 2 (indices 100..114)
        const isMatch = i < 10 || (i >= 100 && i < 115);
        items.push(
          makeItem(itemId, 602, {
            name: `spike_case_${itemId}`,
            status: 'FAILED',
            startTime: startIso,
            attributes: isMatch ? [{ key: 'pf.env', value: 'uat' }] : [{ key: 'component', value: 'other' }],
          }),
        );
      }
      fake.itemsByProject.set('clearing', items);

      const searchSvc = await bootServer({
        upstreamTimeoutMs: 220,
        totalDeadlineMs: 1_500,
        abortDrainHoldHeavyMs: 300,
      });

      let page2SpikedOnce = false;
      fake.onItemRequest = async (url) => {
        if (url.searchParams.get('page.page') === '2' && !page2SpikedOnce) {
          page2SpikedOnce = true;
          return { status: 200, body: { content: [], page: { number: 2, size: 100, totalElements: 200, totalPages: 2 } }, delayMs: 400 };
        }
        return null;
      };

      const res1 = await fetch(
        `${baseUrl}/portfolio/api/projects/clearing/executions/search?iattr=pf.env:uat&window=14d&windowExplicit=true&pageSize=25`,
        { headers: { Authorization: 'Bearer tok-alice' } },
      );
      expect(res1.status).toBe(200);
      const dto1 = (await res1.json()) as ExecutionSearchResponseDto;
      expect(dto1.items).toHaveLength(10);
      expect(dto1.items.map((r) => r.itemId)).toEqual([
        20_200, 20_199, 20_198, 20_197, 20_196, 20_195, 20_194, 20_193, 20_192, 20_191,
      ]);
      expect(dto1.pagination.totalAccuracy).toBe('partial_coverage');
      expect(dto1.coverage.truncationReasons).toContain('deadline_exceeded');
      expect(dto1.coverage.anchorValidation?.postChecked).toBe(true);
      expect(dto1.pagination.hasNext).toBe(true);
      expect(dto1.pagination.nextCursor).toBeTruthy();
      // Concurrency safety preserved: timed-out page 2 STILL triggers heavy DRAIN_HOLD!
      expect(searchSvc.gate.getState()).toBe('DRAIN_HOLD');
      expect(searchSvc.gate.getMetricsSnapshot().unknownDrainTotal).toBe(1);

      // Advance past DRAIN_HOLD and continue -> must retry upstream page 2 cleanly with zero skipped rows
      currentNowMs += 350;
      const res2 = await fetch(
        `${baseUrl}/portfolio/api/projects/clearing/executions/search?cursor=${encodeURIComponent(dto1.pagination.nextCursor!)}`,
        { headers: { Authorization: 'Bearer tok-alice' } },
      );
      expect(res2.status).toBe(200);
      const dto2 = (await res2.json()) as ExecutionSearchResponseDto;
      expect(dto2.items).toHaveLength(15);
      expect(dto2.items.map((r) => r.itemId)).toEqual(
        Array.from({ length: 15 }, (_, idx) => 20_100 - idx),
      );
      expect(dto2.pagination.hasNext).toBe(false);
      expect(dto2.pagination.totalAccuracy).toBe('exact');
      expect(dto2.pagination.totalElements).toBe(25);
    });

    it('proactively stops Path D refill before an unaffordable launch fetch without permanently failing the launch, preserving global order on continuation', async () => {
      fake.filtersByProject.set('clearing', []); // No anchor filter -> Path D bounded
      fake.launchesByProject.set('clearing', [
        makeLaunch(703, { name: 'pathd-newest', number: 3, startTime: new Date(NOW_MS - 1_000_000).toISOString() }),
        makeLaunch(702, { name: 'pathd-mid', number: 2, startTime: new Date(NOW_MS - 2_000_000).toISOString() }),
        makeLaunch(701, { name: 'pathd-oldest', number: 1, startTime: new Date(NOW_MS - 3_000_000).toISOString() }),
      ]);
      fake.itemsByProject.set('clearing', [
        makeItem(30_003, 703, { name: 'case_newest', status: 'FAILED', startTime: new Date(NOW_MS - 900_000).toISOString() }),
        makeItem(30_002, 702, { name: 'case_mid', status: 'FAILED', startTime: new Date(NOW_MS - 1_900_000).toISOString() }),
        makeItem(30_001, 701, { name: 'case_oldest', status: 'FAILED', startTime: new Date(NOW_MS - 2_900_000).toISOString() }),
      ]);

      // Launch 703 (~240ms) + Launch 702 (~240ms) = ~480ms; remaining ~240ms < ceil(240 * 1.2) = 288ms -> defers Launch 701!
      const searchSvc = await bootServer({
        totalDeadlineMs: 740,
        upstreamTimeoutMs: 700,
      });
      fake.itemDelayMs = 240;

      const res1 = await fetch(
        `${baseUrl}/portfolio/api/projects/clearing/executions/search?status=FAILED&window=14d&windowExplicit=true&pageSize=25`,
        { headers: { Authorization: 'Bearer tok-alice' } },
      );
      expect(res1.status).toBe(200);
      const dto1 = (await res1.json()) as ExecutionSearchResponseDto;
      expect(dto1.executionMode).toBe('path_d_bounded');
      expect(dto1.items).toHaveLength(0); // Refuses to emit out-of-order rows before Launch 701 head is known
      expect(dto1.coverage.failedLaunchIds).toEqual([]);
      expect(dto1.coverage.unscannedLaunchIds).toEqual([701]);
      expect(dto1.coverage.truncationReasons).toContain('deadline_exceeded');
      expect(dto1.pagination.totalAccuracy).toBe('partial_coverage');
      expect(dto1.pagination.hasNext).toBe(true);
      expect(dto1.pagination.nextCursor).toBeTruthy();
      expect(searchSvc.gate.getState()).toBe('IDLE');

      fake.itemDelayMs = 0;
      const res2 = await fetch(
        `${baseUrl}/portfolio/api/projects/clearing/executions/search?cursor=${encodeURIComponent(dto1.pagination.nextCursor!)}`,
        { headers: { Authorization: 'Bearer tok-alice' } },
      );
      expect(res2.status).toBe(200);
      const dto2 = (await res2.json()) as ExecutionSearchResponseDto;
      expect(dto2.items.map((r) => `${r.launchId}:${r.itemId}`)).toEqual([
        '703:30003',
        '702:30002',
        '701:30001',
      ]);
      expect(dto2.coverage.failedLaunchIds).toEqual([]);
      expect(dto2.coverage.unscannedLaunchIds).toEqual([]);
      expect(dto2.pagination.hasNext).toBe(false);
    });
  });
});
