/**
 * Exact RFC 3986 upstream URL construction & 4,096 ASCII-byte budget guard (BACKEND_CONTRACT_V3.md §4.4, §5.1).
 *
 * Key ReportPortal 5.15.6 invariants:
 * - DO NOT backslash-escape `%` or `_` inside `filter.cnt.name` (`Condition.java:132` already calls
 *   `DSL.escape(val, '\\')`; double-escaping breaks literal `"100%"` / `"wildcard_check"` matching!).
 * - Encode individual tokens with `encodeURIComponent`, keeping `,` literal ONLY as the BFF-inserted
 *   `VALUES_SEPARATOR` between already-validated comma-free tokens (saves 2 bytes per separator and
 *   matches live-verified `deep_probes.py` / Tomcat handling).
 * - Always pass `isLatest=false`, `filter.eq.hasStats=true`, `filter.eq.hasChildren=false`,
 *   `filter.eq.statistics$executions$total=1`, and `page.sort=startTime,DESC&page.sort=id,DESC`.
 * - Greedy tail-trim removes the oldest `launchId`s until `Buffer.byteLength(target, 'ascii') <= maxUpstreamUrlBytes`.
 *   If even 1 launch exceeds the ceiling, fails with `400 query_url_too_long`.
 */
import { searchError } from './errors';
import type { NormalizedSearchCriteria } from './validation';

function encodeCsvTokens(tokens: readonly string[]): string {
  return tokens.map((t) => encodeURIComponent(t)).join(',');
}

/** Builds Step 1 `GET /v1/{project}/launch` raw query string. */
export function buildLaunchResolutionQuery(
  criteria: NormalizedSearchCriteria,
  pageSize: number,
  page: number = 1,
): string {
  const parts: string[] = [
    `filter.btw.startTime=${criteria.windowApplied.fromMs},${criteria.windowApplied.toMs}`,
    `filter.in.status=${criteria.includeInterrupted ? 'PASSED,FAILED,INTERRUPTED' : 'PASSED,FAILED'}`,
  ];
  if (criteria.launchName !== null) {
    parts.push(`filter.cnt.name=${encodeURIComponent(criteria.launchName)}`);
  }
  if (criteria.launchHasTokens.length > 0) {
    parts.push(`filter.has.compositeAttribute=${encodeCsvTokens(criteria.launchHasTokens)}`);
  }
  if (criteria.launchAnyTokens.length > 0) {
    parts.push(`filter.any.compositeAttribute=${encodeCsvTokens(criteria.launchAnyTokens)}`);
  }
  parts.push('page.sort=startTime,DESC');
  parts.push('page.sort=id,DESC');
  parts.push(`page.page=${Math.max(1, Math.floor(page))}`);
  parts.push(`page.size=${Math.max(1, Math.min(200, Math.floor(pageSize)))}`);
  return parts.join('&');
}

/** Builds lightweight 1-row rank-boundary probe query for `anchorHorizonLimit` (default `2,000`). */
export function buildHorizonProbeQuery(horizonLimit: number): string {
  return `page.page=${Math.max(1, Math.floor(horizonLimit))}&page.size=1&page.sort=startTime,DESC&page.sort=number,DESC`;
}

function appendCommonItemFilters(parts: string[], criteria: NormalizedSearchCriteria): void {
  parts.push('filter.eq.hasStats=true');
  parts.push('filter.eq.hasChildren=false');
  parts.push('filter.eq.statistics$executions$total=1');

  if (criteria.scenarioName !== null) {
    // Do NOT backslash-escape `%` or `_` (RP `Condition.java:132` already escapes them via DSL.escape!).
    parts.push(`filter.cnt.name=${encodeURIComponent(criteria.scenarioName)}`);
  }
  if (criteria.testCaseId !== null) {
    parts.push(`filter.eq.testCaseId=${encodeURIComponent(criteria.testCaseId)}`);
  }
  if (criteria.statuses.length > 0 && criteria.statuses.length < 4) {
    parts.push(`filter.in.status=${criteria.statuses.join(',')}`);
  }
  if (criteria.issueTypes.length > 0) {
    parts.push(`filter.in.issueType=${encodeCsvTokens(criteria.issueTypes)}`);
  }
  if (criteria.hasRetries !== null) {
    parts.push(`filter.eq.hasRetries=${criteria.hasRetries ? 'true' : 'false'}`);
  }
  if (criteria.itemHasTokens.length > 0) {
    parts.push(`filter.has.compositeAttribute=${encodeCsvTokens(criteria.itemHasTokens)}`);
  }
  parts.push('page.sort=startTime,DESC');
  parts.push('page.sort=id,DESC');
}

export interface StrategyAUrlBuildResult {
  rawQuery: string;
  target: string;
  coveredLaunchIds: number[];
  urlTrimmedCount: number;
  upstreamUrlBytes: number;
}

/**
 * Builds the exact Strategy A+ Step 2 `GET /v1/{project}/item` raw query string for a pinned page,
 * or greedily trims the oldest `launchId`s on Page 1 so the request-target stays `<= maxUpstreamUrlBytes`
 * (reserving 3-digit `page.page` headroom so continuation pages up to `200` never overflow!).
 */
export function buildStrategyAItemQuery(params: {
  apiBasePath: string;
  project: string;
  anchorFilterId: number;
  anchorHorizonLimit: number;
  launchIds: readonly number[];
  criteria: NormalizedSearchCriteria;
  page: number;
  scanPageSize: number;
  maxUpstreamUrlBytes: number;
  allowGreedyTrim: boolean;
}): StrategyAUrlBuildResult {
  const pathPrefix = `${params.apiBasePath}/v1/${encodeURIComponent(params.project)}/item?`;
  const fixedTailParts: string[] = [];
  appendCommonItemFilters(fixedTailParts, params.criteria);
  fixedTailParts.push(`page.size=${params.scanPageSize}`);
  const tailWithoutPage = fixedTailParts.join('&');

  const headPrefix = `filterId=${params.anchorFilterId}&launchesLimit=${params.anchorHorizonLimit}&isLatest=false&filter.in.launchId=`;

  const makeQuery = (ids: readonly number[], pageNum: number): string =>
    `${headPrefix}${ids.join(',')}&${tailWithoutPage}&page.page=${pageNum}`;

  // Reserve 4-digit page headroom (up to 2000 upstream refill pages) when trimming on fresh Page 1
  const budgetPageNum = params.allowGreedyTrim ? Math.max(params.page, 200) : params.page;
  const working = [...params.launchIds];
  let urlTrimmedCount = 0;

  while (working.length > 0) {
    const budgetTarget = `${pathPrefix}${makeQuery(working, budgetPageNum)}`;
    const budgetBytes = Buffer.byteLength(budgetTarget, 'ascii');
    if (budgetBytes <= params.maxUpstreamUrlBytes) {
      const actualQuery = makeQuery(working, params.page);
      const actualTarget = `${pathPrefix}${actualQuery}`;
      return {
        rawQuery: actualQuery,
        target: actualTarget,
        coveredLaunchIds: working,
        urlTrimmedCount,
        upstreamUrlBytes: Buffer.byteLength(actualTarget, 'ascii'),
      };
    }
    if (!params.allowGreedyTrim) {
      throw searchError(
        400,
        'query_url_too_long',
        'Encoded upstream search URL exceeds the 4,096-byte safety limit. Shorten text or tags and re-run.',
        { details: { maxUpstreamUrlBytes: params.maxUpstreamUrlBytes } },
      );
    }
    working.pop();
    urlTrimmedCount += 1;
  }

  throw searchError(
    400,
    'query_url_too_long',
    'Even a single launch exceeds the 4,096-byte upstream URL limit with the supplied text and tags. Shorten scenarioName, testCaseId, or attribute filters.',
    {
      fields: ['scenarioName', 'testCaseId', 'iattr'],
      details: { maxUpstreamUrlBytes: params.maxUpstreamUrlBytes },
    },
  );
}

/** Builds a single-launch Path D `GET /v1/{project}/item` raw query string with exact criteria preservation. */
export function buildPathDItemQuery(params: {
  apiBasePath: string;
  project: string;
  launchId: number;
  criteria: NormalizedSearchCriteria;
  page: number;
  chunkSize: number;
  maxUpstreamUrlBytes: number;
}): { rawQuery: string; upstreamUrlBytes: number } {
  const parts: string[] = [`filter.eq.launchId=${params.launchId}`];
  appendCommonItemFilters(parts, params.criteria);
  parts.push(`page.page=${Math.max(1, Math.floor(params.page))}`);
  parts.push(`page.size=${Math.max(1, Math.min(100, Math.floor(params.chunkSize)))}`);
  const rawQuery = parts.join('&');
  const target = `${params.apiBasePath}/v1/${encodeURIComponent(params.project)}/item?${rawQuery}`;
  const bytes = Buffer.byteLength(target, 'ascii');
  if (bytes > params.maxUpstreamUrlBytes) {
    throw searchError(
      400,
      'query_url_too_long',
      'Encoded upstream search URL exceeds the 4,096-byte safety limit. Shorten text or tags and try again.',
      {
        fields: ['scenarioName', 'testCaseId', 'iattr'],
        details: { maxUpstreamUrlBytes: params.maxUpstreamUrlBytes },
      },
    );
  }
  return { rawQuery, upstreamUrlBytes: bytes };
}
