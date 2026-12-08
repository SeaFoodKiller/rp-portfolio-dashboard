/**
 * Portfolio stream configuration loader and startup validator.
 *
 * Maps the YAML/JSON pilot config onto the shared `StreamConfig` domain model and enforces
 * positive qualification (`allowedRunTypes`) for live mode.
 */
import { readFileSync } from 'node:fs';
import { parse as parseYaml } from 'yaml';
import type { StreamConfig } from '../../prototype/src/domain/types';

export interface SearchAnchorFilterConfig {
  expected?: boolean;
  filterId?: number;
}

export interface PortfolioConfig {
  department: string;
  streams: StreamConfig[];
  /** Optional declarative registry of projects expected to have `qi-all-default-launches` provisioned (Decision 3d). */
  searchAnchorFilters?: Record<string, SearchAnchorFilterConfig>;
}

export class ConfigValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigValidationError';
  }
}

const STREAM_DEFAULTS = {
  scopeKey: 'pf.scope',
  cadenceMinutes: 1440,
  graceMinutes: 120,
  criticalPassRate: 0.9,
  attentionDropPp: 2.0,
  scopeTolerance: 0.1,
  excludeRunTypes: ['debug', 'adhoc', 'rerun'],
};

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function nonEmptyString(v: unknown, field: string): string {
  if (typeof v !== 'string' || v.trim().length === 0) {
    throw new ConfigValidationError(`${field} must be a non-empty string`);
  }
  return v.trim();
}

function positiveNumber(v: unknown, fallback: number, field: string, max?: number): number {
  const n = v === undefined ? fallback : v;
  if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) {
    throw new ConfigValidationError(`${field} must be a positive number`);
  }
  if (max !== undefined && n > max) {
    throw new ConfigValidationError(`${field} must be <= ${max}`);
  }
  return n;
}

function nonNegativeNumber(v: unknown, fallback: number, field: string, max?: number): number {
  const n = v === undefined ? fallback : v;
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) {
    throw new ConfigValidationError(`${field} must be a non-negative number`);
  }
  if (max !== undefined && n > max) {
    throw new ConfigValidationError(`${field} must be <= ${max}`);
  }
  return n;
}

export function parsePortfolioConfig(raw: unknown): PortfolioConfig {
  if (!isRecord(raw)) throw new ConfigValidationError('Config root must be a YAML/JSON object');
  const department = nonEmptyString(raw.department, 'department');
  if (!Array.isArray(raw.streams) || raw.streams.length === 0) {
    throw new ConfigValidationError('streams must be a non-empty array');
  }

  const seenKeys = new Set<string>();
  const streams: StreamConfig[] = raw.streams.map((entry, idx) => {
    const p = `streams[${idx}]`;
    if (!isRecord(entry)) throw new ConfigValidationError(`${p} must be an object`);

    const id = nonEmptyString(entry.id, `${p}.id`);
    const project = nonEmptyString(entry.project, `${p}.project`);
    if (project === 'REPLACE_WITH_AUTHORIZED_TEST_PROJECT') {
      throw new ConfigValidationError(`${p}.project still contains placeholder REPLACE_WITH_AUTHORIZED_TEST_PROJECT`);
    }
    if (!/^[a-zA-Z0-9_.-]+$/.test(project)) {
      throw new ConfigValidationError(`${p}.project contains invalid characters`);
    }
    const key = `${project}/${id}`;
    if (seenKeys.has(key)) throw new ConfigValidationError(`Duplicate stream key: ${key}`);
    seenKeys.add(key);

    const team = nonEmptyString(entry.team, `${p}.team`);
    const name = nonEmptyString(entry.name, `${p}.name`);
    const environment = nonEmptyString(entry.environment, `${p}.environment`);

    if (!isRecord(entry.match) || Object.keys(entry.match).length === 0) {
      throw new ConfigValidationError(`${p}.match must be a non-empty key/value map`);
    }
    const match: Record<string, string> = {};
    for (const [mk, mv] of Object.entries(entry.match)) {
      const k = nonEmptyString(mk, `${p}.match key`);
      const v = nonEmptyString(mv, `${p}.match[${k}]`);
      if (k.includes(',') || v.includes(',')) {
        throw new ConfigValidationError(`${p}.match[${k}] cannot contain commas (RP_ATTRIBUTES delimiter)`);
      }
      match[k] = v;
    }
    if (!match['pf.stream'] || !match['pf.env']) {
      throw new ConfigValidationError(`${p}.match must specify both pf.stream and pf.env`);
    }

    if (!Array.isArray(entry.allowedRunTypes) || entry.allowedRunTypes.length === 0) {
      throw new ConfigValidationError(`${p}.allowedRunTypes must be a non-empty allowlist for live qualification`);
    }
    const allowedRunTypes = entry.allowedRunTypes.map((rt, rIdx) => nonEmptyString(rt, `${p}.allowedRunTypes[${rIdx}]`));

    const excludeRunTypes = Array.isArray(entry.excludeRunTypes)
      ? entry.excludeRunTypes.map((rt, rIdx) => nonEmptyString(rt, `${p}.excludeRunTypes[${rIdx}]`))
      : [...STREAM_DEFAULTS.excludeRunTypes];

    const scopeKey = entry.scopeKey === undefined ? STREAM_DEFAULTS.scopeKey : nonEmptyString(entry.scopeKey, `${p}.scopeKey`);
    const description = entry.description === undefined ? undefined : nonEmptyString(entry.description, `${p}.description`);

    return {
      id,
      project,
      team,
      name,
      environment,
      ...(description ? { description } : {}),
      match,
      allowedRunTypes,
      excludeRunTypes,
      scopeKey,
      cadenceMinutes: positiveNumber(entry.cadenceMinutes, STREAM_DEFAULTS.cadenceMinutes, `${p}.cadenceMinutes`),
      graceMinutes: nonNegativeNumber(entry.graceMinutes, STREAM_DEFAULTS.graceMinutes, `${p}.graceMinutes`),
      criticalPassRate: positiveNumber(entry.criticalPassRate, STREAM_DEFAULTS.criticalPassRate, `${p}.criticalPassRate`, 1.0),
      attentionDropPp: positiveNumber(entry.attentionDropPp, STREAM_DEFAULTS.attentionDropPp, `${p}.attentionDropPp`, 100),
      scopeTolerance: nonNegativeNumber(entry.scopeTolerance, STREAM_DEFAULTS.scopeTolerance, `${p}.scopeTolerance`, 1.0),
    };
  });

  let searchAnchorFilters: Record<string, SearchAnchorFilterConfig> | undefined;
  if (raw.searchAnchorFilters !== undefined) {
    if (!isRecord(raw.searchAnchorFilters)) {
      throw new ConfigValidationError('searchAnchorFilters must be an object mapping project slug to filter config');
    }
    const parsedMap: Record<string, SearchAnchorFilterConfig> = {};
    for (const [projKey, entryVal] of Object.entries(raw.searchAnchorFilters)) {
      const pKey = nonEmptyString(projKey, 'searchAnchorFilters key');
      if (!/^[a-zA-Z0-9_.-]+$/.test(pKey)) {
        throw new ConfigValidationError(`searchAnchorFilters[${pKey}] contains invalid project characters`);
      }
      if (!isRecord(entryVal)) {
        throw new ConfigValidationError(`searchAnchorFilters[${pKey}] must be an object`);
      }
      const cfgEntry: SearchAnchorFilterConfig = {};
      if (entryVal.expected !== undefined) {
        if (typeof entryVal.expected !== 'boolean') {
          throw new ConfigValidationError(`searchAnchorFilters[${pKey}].expected must be a boolean`);
        }
        cfgEntry.expected = entryVal.expected;
      }
      if (entryVal.filterId !== undefined) {
        if (typeof entryVal.filterId !== 'number' || !Number.isSafeInteger(entryVal.filterId) || entryVal.filterId <= 0) {
          throw new ConfigValidationError(`searchAnchorFilters[${pKey}].filterId must be a positive integer`);
        }
        cfgEntry.filterId = entryVal.filterId;
        if (cfgEntry.expected === undefined) cfgEntry.expected = true;
      }
      parsedMap[pKey] = cfgEntry;
    }
    if (Object.keys(parsedMap).length > 0) {
      searchAnchorFilters = parsedMap;
    }
  }

  return {
    department,
    streams,
    ...(searchAnchorFilters ? { searchAnchorFilters } : {}),
  };
}

export function loadPortfolioConfigFile(filePath: string): PortfolioConfig {
  const rawText = readFileSync(filePath, 'utf8');
  const parsed: unknown = parseYaml(rawText);
  return parsePortfolioConfig(parsed);
}
