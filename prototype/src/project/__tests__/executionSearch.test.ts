/**
 * Production Frontend Unit Tests for V3 Cross-Launch Test Execution Search MVP.
 *
 * Covers:
 * - `searchLogic.ts`: client-side validation mirror, query serialization (zero client launch IDs,
 *   `windowExplicit`, Decision `3a` `item_same_key_unsupported`, `comma_not_supported`, 90d limit),
 *   domain-neutral `rankSemanticTags` (`FINAL-05`, prototype-key safe `DEV-V32-07`),
 *   `groupDiffChips` (`FINAL-06` compound Launch `OR` vs `AND`),
 *   Decision 2 `computeNextLayoutMode` (`40 px` hysteresis),
 *   `UX-POLISH-01` `classifyEvidenceDensity`, `DIV-09` `findPageLocalSiblings`.
 * - `searchApi.ts`: structured `SearchErrorResponseDto` & `Retry-After` parsing,
 *   fatal `401`/`403 project_forbidden` vs non-fatal `403 item_forbidden`/`404 target_*`,
 *   graceful facets degradation.
 * - Strict default-off feature flag gating on `ProjectChrome` & `FailuresWorkspace`.
 * - Backward-compatible bare `tags[]` rendering on `EvidenceInspector`.
 */
import { createElement, createRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type {
  ItemEvidenceDto,
  LaunchAnalysisDto,
  ProjectLaunchSummary,
  ProjectOverviewDto,
} from '../../domain/projectTypes';
import type { SearchPreviewEvidenceResponseDto } from '../../domain/searchTypes';
import { activateLocale } from '../../i18n/intl';
import { I18nProvider } from '../../i18n/provider';
import { DEFAULT_VIEW_PREFS, EMPTY_FAILURES_LOCAL } from '../state';
import {
  buildContinuationQueryParams,
  buildDiffChips,
  buildSearchQueryParams,
  classifyEvidenceDensity,
  classifyZeroMatchCoverage,
  computeNextLayoutMode,
  createEmptySearchDraft,
  findPageLocalSiblings,
  formatLogTimestamp,
  getActiveLaunchOrKey,
  groupDiffChips,
  isItemBudgetTruncated,
  isItemLevelUnavailableError,
  isSearchCoverageCapped,
  parseAttributeInput,
  rankSemanticTags,
  truncateTooltip,
  validateAddCaseTag,
  validateAddLaunchTag,
  validateSearchDraft,
  type TagRankableRow,
} from '../searchLogic';
import executionSearchModalSource from '../components/ExecutionSearchModal.tsx?raw';
import { SearchEvidencePane } from '../components/SearchEvidencePane';
import enLocale from '../../i18n/locales/en.json';
import {
  fetchProjectSearchFacets,
  parseRetryAfterHeader,
  parseSearchErrorResponse,
  SearchApiError,
} from '../searchApi';
import { ProjectChrome } from '../components/ProjectChrome';
import { FailuresWorkspace } from '../components/FailuresWorkspace';
import { EvidenceInspector } from '../components/EvidenceInspector';

const FIXED_NOW_MS = Date.UTC(2026, 11, 6, 12, 0, 0); // 2026-12-06T12:00:00Z

describe('searchLogic — attribute parsing & validation mirror', () => {
  it('parses first-colon key:value preserving colons inside values and bare keyless tags', () => {
    const kv = parseAttributeInput('build:rel:2026.12.06-rc1');
    expect(kv.ok).toBe(true);
    if (kv.ok) {
      expect(kv.isBare).toBe(false);
      expect(kv.token).toEqual({ kind: 'kv', key: 'build', value: 'rel:2026.12.06-rc1' });
      expect(kv.canonical).toBe('build:rel:2026.12.06-rc1');
    }

    const bare = parseAttributeInput('eod-smoke');
    expect(bare.ok).toBe(true);
    if (bare.ok) {
      expect(bare.isBare).toBe(true);
      expect(bare.token).toEqual({ kind: 'tag', key: null, value: 'eod-smoke' });
    }
  });

  it('rejects commas, empty key/value, surrounding whitespace, control chars, and internal prefixes', () => {
    const comma = parseAttributeInput('env:sit,uat');
    expect(comma.ok).toBe(false);
    if (!comma.ok) expect(comma.issue.code).toBe('comma_not_supported');

    const emptyKey = parseAttributeInput(':sit');
    expect(emptyKey.ok).toBe(false);
    if (!emptyKey.ok) expect(emptyKey.issue.code).toBe('invalid_attribute_empty_key');

    const emptyVal = parseAttributeInput('env:');
    expect(emptyVal.ok).toBe(false);
    if (!emptyVal.ok) expect(emptyVal.issue.code).toBe('invalid_attribute_empty_value');

    const ws = parseAttributeInput('env: sit');
    expect(ws.ok).toBe(false);
    if (!ws.ok) expect(ws.issue.code).toBe('invalid_attribute_whitespace');

    const ctrl = parseAttributeInput('env:sit\u0007');
    expect(ctrl.ok).toBe(false);
    if (!ctrl.ok) expect(ctrl.issue.code).toBe('invalid_control_character');

    const internal1 = parseAttributeInput('pf.seed_batch:1');
    expect(internal1.ok).toBe(false);
    if (!internal1.ok) expect(internal1.issue.code).toBe('forbidden_internal_attribute');

    const internal2 = parseAttributeInput('seed_id:42');
    expect(internal2.ok).toBe(false);
    if (!internal2.ok) expect(internal2.issue.code).toBe('forbidden_internal_attribute');
  });

  it('enforces Launch lattr cap (8) & max 1 same-key OR, and Case iattr cap (5) & Decision 3a strict AND', () => {
    const okOr = validateAddLaunchTag(['env:sit', 'region:eu'], 'env:uat');
    expect(okOr.ok).toBe(true);
    expect(getActiveLaunchOrKey(['env:sit', 'region:eu', 'env:uat'])).toBe('env');

    const secondOr = validateAddLaunchTag(['env:sit', 'env:uat', 'region:eu'], 'region:us');
    expect(secondOr.ok).toBe(false);
    if (!secondOr.ok) expect(secondOr.issue.code).toBe('too_many_launch_or_keys');

    const eight = Array.from({ length: 8 }, (_, i) => `k${i}:v${i}`);
    const ninth = validateAddLaunchTag(eight, 'k8:v8');
    expect(ninth.ok).toBe(false);
    if (!ninth.ok) expect(ninth.issue.code).toBe('too_many_launch_attributes');

    // Decision 3a: Case tags reject repeated distinct values on the same key
    const sameCaseKey = validateAddCaseTag(['layer:api'], 'layer:ui');
    expect(sameCaseKey.ok).toBe(false);
    if (!sameCaseKey.ok) expect(sameCaseKey.issue.code).toBe('item_same_key_unsupported');

    // Exact duplicate case tag is idempotent
    const dupCase = validateAddCaseTag(['layer:api'], 'layer:api');
    expect(dupCase.ok).toBe(true);
    if (dupCase.ok) expect(dupCase.duplicate).toBe(true);

    const fiveCase = Array.from({ length: 5 }, (_, i) => `c${i}:v${i}`);
    const sixthCase = validateAddCaseTag(fiveCase, 'c5:v5');
    expect(sixthCase.ok).toBe(false);
    if (!sixthCase.ok) expect(sixthCase.issue.code).toBe('too_many_item_attributes');
  });

  it('enforces mandatory empty-text narrowing rules, text lengths, case-sensitive testCaseId, and 90d window limit', () => {
    // Default 14d_auto alone rejected
    expect(validateSearchDraft(createEmptySearchDraft(), FIXED_NOW_MS)?.code).toBe('narrowing_required');

    // includeInterrupted alone rejected
    expect(
      validateSearchDraft({ ...createEmptySearchDraft(), includeInterrupted: true }, FIXED_NOW_MS)?.code,
    ).toBe('narrowing_required');

    // All 4 statuses alone rejected
    expect(
      validateSearchDraft(
        { ...createEmptySearchDraft(), statuses: ['PASSED', 'FAILED', 'SKIPPED', 'INTERRUPTED'] },
        FIXED_NOW_MS,
      )?.code,
    ).toBe('narrowing_required');

    // Explicit 14d preset accepted!
    expect(validateSearchDraft({ ...createEmptySearchDraft(), window: '14d' }, FIXED_NOW_MS)).toBeNull();
    // Strict status subset accepted
    expect(
      validateSearchDraft({ ...createEmptySearchDraft(), statuses: ['FAILED'] }, FIXED_NOW_MS),
    ).toBeNull();
    // Defect locator accepted
    expect(
      validateSearchDraft({ ...createEmptySearchDraft(), issueTypes: ['pb001'] }, FIXED_NOW_MS),
    ).toBeNull();
    // hasRetries accepted
    expect(
      validateSearchDraft({ ...createEmptySearchDraft(), hasRetries: true }, FIXED_NOW_MS),
    ).toBeNull();

    // scenarioName min 2 non-whitespace chars
    expect(validateSearchDraft(createEmptySearchDraft(' a '), FIXED_NOW_MS)?.code).toBe(
      'scenario_name_too_short',
    );
    expect(validateSearchDraft(createEmptySearchDraft('ab'), FIXED_NOW_MS)).toBeNull();
    expect(validateSearchDraft(createEmptySearchDraft('x'.repeat(401)), FIXED_NOW_MS)?.code).toBe(
      'text_too_long',
    );

    // testCaseId rejects leading/trailing spaces; accepts exact 1-char ID
    expect(
      validateSearchDraft({ ...createEmptySearchDraft(' TC-1'), mode: 'testCaseId' }, FIXED_NOW_MS)?.code,
    ).toBe('invalid_test_case_id');
    expect(
      validateSearchDraft({ ...createEmptySearchDraft('TC-1'), mode: 'testCaseId' }, FIXED_NOW_MS),
    ).toBeNull();

    // Custom date bounds: incomplete, calendar rollover, >90d, reversed, pre-2000, valid
    expect(
      validateSearchDraft(
        { ...createEmptySearchDraft(), window: 'custom', dateFrom: '2026-12-01', dateTo: '' },
        FIXED_NOW_MS,
      )?.code,
    ).toBe('incomplete_time_range');
    expect(
      validateSearchDraft(
        { ...createEmptySearchDraft(), window: 'custom', dateFrom: '2026-02-31', dateTo: '2026-03-02' },
        FIXED_NOW_MS,
      )?.code,
    ).toBe('invalid_time_range');
    expect(
      validateSearchDraft(
        { ...createEmptySearchDraft(), window: 'custom', dateFrom: '2026-08-01', dateTo: '2026-12-06' },
        FIXED_NOW_MS,
      )?.code,
    ).toBe('window_exceeds_max');
    expect(
      validateSearchDraft(
        { ...createEmptySearchDraft(), window: 'custom', dateFrom: '1999-12-31', dateTo: '2000-01-02' },
        FIXED_NOW_MS,
      )?.code,
    ).toBe('invalid_time_range');
    expect(
      validateSearchDraft(
        { ...createEmptySearchDraft(), window: 'custom', dateFrom: '2026-11-20', dateTo: '2026-12-06' },
        FIXED_NOW_MS,
      ),
    ).toBeNull();
  });
});

describe('searchLogic — query serialization (zero client launch IDs)', () => {
  it('emits exact BFF params incl. windowExplicit=true for explicit 14d and never emits forbidden IDs', () => {
    const p14 = buildSearchQueryParams({ ...createEmptySearchDraft(), window: '14d' });
    expect(p14.get('window')).toBe('14d');
    expect(p14.get('windowExplicit')).toBe('true');
    expect(p14.get('sort')).toBe('startTime_desc');
    expect(p14.get('pageSize')).toBe('50');
    expect(p14.get('page')).toBe('1');
    expect(p14.has('fallbackMode')).toBe(false);

    const pAuto = buildSearchQueryParams({
      ...createEmptySearchDraft('CaseSensitive_ID'),
      mode: 'testCaseId',
      lattr: ['env:sit', 'env:uat'],
      iattr: ['layer:api'],
      statuses: ['FAILED', 'SKIPPED'],
      issueTypes: ['ti001'],
      includeInterrupted: true,
      hasRetries: true,
    }, { pageSize: 25, fallbackMode: 'bounded_path_d' });

    expect(pAuto.has('window')).toBe(false);
    expect(pAuto.has('windowExplicit')).toBe(false);
    expect(pAuto.get('testCaseId')).toBe('CaseSensitive_ID');
    expect(pAuto.has('scenarioName')).toBe(false);
    expect(pAuto.getAll('lattr')).toEqual(['env:sit', 'env:uat']);
    expect(pAuto.getAll('iattr')).toEqual(['layer:api']);
    expect(pAuto.getAll('status')).toEqual(['FAILED', 'SKIPPED']);
    expect(pAuto.getAll('issueType')).toEqual(['ti001']);
    expect(pAuto.get('includeInterrupted')).toBe('true');
    expect(pAuto.get('hasRetries')).toBe('true');
    expect(pAuto.get('pageSize')).toBe('25');
    expect(pAuto.get('fallbackMode')).toBe('bounded_path_d');

    for (const forbidden of [
      'launchIds',
      'launchSnapshotIds',
      'filter.in.launchId',
      'savedFilterId',
      'filterId',
    ]) {
      expect(pAuto.has(forbidden)).toBe(false);
    }

    const pCustom = buildSearchQueryParams({
      ...createEmptySearchDraft(),
      window: 'custom',
      dateFrom: '2026-12-01',
      dateTo: '2026-12-05',
    });
    expect(pCustom.has('window')).toBe(false);
    expect(pCustom.get('windowExplicit')).toBe('true');
    expect(pCustom.get('fromMs')).toBe(String(Date.UTC(2026, 11, 1, 0, 0, 0, 0)));
    expect(pCustom.get('toMs')).toBe(String(Date.UTC(2026, 11, 5, 23, 59, 59, 999)));

    const cont = buildContinuationQueryParams('s1.abcdefghijklmnopqrstuvwxyz0123456789', 2);
    expect([...cont.keys()]).toEqual(['cursor', 'page']);
    expect(cont.get('page')).toBe('2');
  });
});

describe('searchLogic — rankSemanticTags (FINAL-05) & prototype-key safety (DEV-V32-07)', () => {
  const mkRow = (
    launchId: number,
    itemId: number,
    name: string,
    testCaseId: string | null,
    launchAttrs: Array<{ key: string; value: string }>,
    launchTags: string[],
    itemAttrs: Record<string, string[]>,
    itemTags: string[] = [],
  ): TagRankableRow => ({
    launchId,
    itemId,
    name,
    testCaseId,
    attributes: itemAttrs,
    tags: itemTags,
    launch: { attributes: launchAttrs, tags: launchTags },
  });

  it('rewards short categorical key:value over bare flags & opaque versions, elevates Tier 0 sibling variance & Tier 1 OR match, and folds single-value active filters', () => {
    const rows: TagRankableRow[] = [
      mkRow(
        101,
        1,
        'Checkout charge retry',
        'tc-charge-1',
        [
          { key: 'team', value: 'payments' }, // constant single-value active filter -> folded
          { key: 'build', value: 'rel:2026.12.05-rc1' }, // opaque multi-colon + version
          { key: 'sha', value: 'deadbeef99' }, // opaque hex hash
          { key: 'region', value: 'eu-west' }, // short categorical (3 distinct across page)
          { key: 'branch', value: 'main' }, // active OR branch
        ],
        ['nightly-flag'], // bare flag penalized
        { protocol: ['grpc'], endpoint: ['v2/charges'], note: ['very-long-opaque-correlation-id-99887766'] },
        ['smoke'],
      ),
      mkRow(
        102,
        2,
        'Checkout charge retry', // same-name sibling!
        'tc-charge-1',
        [
          { key: 'team', value: 'payments' },
          { key: 'build', value: 'rel:2026.12.05-rc1' },
          { key: 'sha', value: 'deadbeef99' },
          { key: 'region', value: 'us-east' }, // sibling diff!
          { key: 'branch', value: 'release/4.8' }, // sibling diff + active OR
        ],
        ['nightly-flag'],
        { protocol: ['grpc'], endpoint: ['v2/refunds'] }, // endpoint differs between siblings
      ),
      mkRow(
        103,
        3,
        'Ledger balance check',
        'tc-ledger-1',
        [
          { key: 'team', value: 'payments' },
          { key: 'build', value: 'rel:2026.12.06-rc2' },
          { key: 'region', value: 'ap-south' },
          { key: 'branch', value: 'main' },
        ],
        ['other-flag'],
        { protocol: ['http'], endpoint: ['v1/balances'], component: ['ledger'] },
      ),
    ];

    const ranked = rankSemanticTags(rows, {
      lattr: ['team:payments', 'branch:main', 'branch:release/4.8'],
      iattr: ['protocol:grpc'],
    });

    const r1 = ranked.get('101:1')!;
    expect(r1.launch.folded).toEqual(['team:payments']);
    expect(r1.case.folded).toEqual(['protocol:grpc']);
    // Tier 0 sibling diffs (`branch:main` & `region:eu-west`) sit ahead of bare flag & opaque build/sha
    expect(r1.launch.rankedTags.slice(0, 2)).toEqual(['branch:main', 'region:eu-west']);
    // On row 3 (no siblings), active OR branch (`branch:main`) is Tier 1 ahead of bare flag & opaque build
    const r3 = ranked.get('103:3')!;
    expect(r3.launch.rankedTags[0]).toBe('branch:main');
    expect(r3.launch.rankedTags[1]).toBe('region:ap-south');
    expect(r3.launch.rankedTags.indexOf('region:ap-south')).toBeLessThan(
      r3.launch.rankedTags.indexOf('build:rel:2026.12.06-rc2'),
    );
    expect(r3.launch.rankedTags.indexOf('region:ap-south')).toBeLessThan(
      r3.launch.rankedTags.indexOf('other-flag'),
    );
  });

  it('handles prototype-named keys (__proto__, constructor, toString, hasOwnProperty) safely without pollution', () => {
    const attrs = Object.create(null) as Record<string, string[]>;
    attrs['__proto__'] = ['alpha'];
    attrs['constructor'] = ['beta'];
    attrs['toString'] = ['gamma'];
    attrs['hasOwnProperty'] = ['delta'];

    const rows: TagRankableRow[] = [
      mkRow(
        201,
        10,
        'constructor',
        '__proto__',
        [
          { key: '__proto__', value: 'pollute' },
          { key: 'constructor', value: 'one' },
          { key: 'toString', value: 'two' },
        ],
        ['valueOf'],
        attrs,
        ['toString'],
      ),
      mkRow(
        202,
        11,
        'constructor',
        '__proto__',
        [
          { key: '__proto__', value: 'safe' },
          { key: 'constructor', value: 'one' },
        ],
        [],
        { constructor: ['zeta'] },
      ),
    ];

    const ranked = rankSemanticTags(rows, { lattr: ['constructor:one'], iattr: [] });
    expect(ranked.get('201:10')?.launch.folded).toEqual(['constructor:one']);
    expect(({} as Record<string, unknown>).pollute).toBeUndefined();
    expect(truncateTooltip('a'.repeat(400), 50).length).toBe(50);
    expect(truncateTooltip('a'.repeat(400), 50).endsWith('…')).toBe(true);
  });
});

describe('searchLogic — groupDiffChips (FINAL-06)', () => {
  it('merges >= 2 same-key Launch tags into unified compound OR chip and preserves AND separation & prototype safety', () => {
    const applied = {
      ...createEmptySearchDraft(),
      lattr: ['env:sit', 'cycle:20261206'],
      iattr: ['layer:api'],
    };
    const draft = {
      ...createEmptySearchDraft(),
      lattr: ['env:sit', 'env:uat', 'cycle:20261206', 'constructor:a', 'constructor:b'],
      iattr: ['layer:api'],
    };
    const chips = buildDiffChips(draft, applied, {
      statusLabel: (s) => s,
      windowLabel: (w) => w,
      launchNameLabel: (n) => `launch:${n}`,
      includeInterruptedLabel: 'Interrupted',
      issueTypeLabel: (l) => l,
      hasRetriesLabel: 'Has retries',
    });
    const grouped = groupDiffChips(chips);

    const envGroup = grouped.find((g) => g.isOrGroup && g.key === 'env');
    expect(envGroup?.isOrGroup).toBe(true);
    if (envGroup && envGroup.isOrGroup) {
      expect(envGroup.members.map((m) => [m.value, m.chip.state])).toEqual([
        ['sit', 'applied'],
        ['uat', 'add'],
      ]);
      expect(envGroup.hasPending).toBe(true);
    }

    const ctorGroup = grouped.find((g) => g.isOrGroup && g.key === 'constructor');
    expect(ctorGroup?.isOrGroup).toBe(true);

    const singleCycle = grouped.find((g) => !g.isOrGroup && g.chip.rawTag === 'cycle:20261206');
    expect(singleCycle).toBeDefined();
    const singleCase = grouped.find((g) => !g.isOrGroup && g.chip.rawTag === 'layer:api');
    expect(singleCase).toBeDefined();
  });
});

describe('searchLogic — Decision 2 computeNextLayoutMode (40 px hysteresis)', () => {
  it('uses 1120px initial mount threshold and 1100px / 1140px hysteresis band', () => {
    expect(computeNextLayoutMode(null, 1119)).toBe('overlay');
    expect(computeNextLayoutMode(null, 1120)).toBe('split');

    // Currently overlay: stays overlay up to 1139, flips to split at 1140
    expect(computeNextLayoutMode('overlay', 1040)).toBe('overlay');
    expect(computeNextLayoutMode('overlay', 1120)).toBe('overlay');
    expect(computeNextLayoutMode('overlay', 1139)).toBe('overlay');
    expect(computeNextLayoutMode('overlay', 1140)).toBe('split');

    // Currently split: stays split down to 1100, flips to overlay at 1099
    expect(computeNextLayoutMode('split', 1230)).toBe('split');
    expect(computeNextLayoutMode('split', 1120)).toBe('split');
    expect(computeNextLayoutMode('split', 1100)).toBe('split');
    expect(computeNextLayoutMode('split', 1099)).toBe('overlay');

    // Degenerate width retains previous mode safely
    expect(computeNextLayoutMode('split', 0)).toBe('split');
    expect(computeNextLayoutMode(null, -10)).toBe('overlay');
  });
});

describe('searchLogic — UX-POLISH-01 classifyEvidenceDensity', () => {
  const mkEv = (
    logs: SearchPreviewEvidenceResponseDto['logs'],
    overrides?: {
      hasRetries?: boolean;
      logsStatus?: 'loaded' | 'empty' | 'unavailable';
      logsTruncated?: boolean;
    },
  ) => ({
    logs,
    logsStatus: overrides?.logsStatus ?? (logs.length > 0 ? 'loaded' : 'empty'),
    logsTruncated: overrides?.logsTruncated ?? false,
    item: { hasRetries: overrides?.hasRetries ?? false },
  });

  it('classifies expand, compact (0–4 short single-line logs without stack traces or retries), and rich accurately', () => {
    expect(classifyEvidenceDensity(mkEv([]), true)).toBe('expand');
    expect(classifyEvidenceDensity(mkEv([]), false)).toBe('compact');
    expect(
      classifyEvidenceDensity(
        mkEv([
          { id: 1, time: '2026-12-06T10:00:00Z', level: 'INFO', message: 'Step started' },
          { id: 2, time: '2026-12-06T10:00:01Z', level: 'INFO', message: 'Assertion passed (200 OK)' },
          { id: 3, time: '2026-12-06T10:00:02Z', level: 'INFO', message: 'x'.repeat(110) },
          { id: 4, time: '2026-12-06T10:00:03Z', level: 'INFO', message: 'Cleanup done' },
        ]),
        false,
      ),
    ).toBe('compact');

    // 5 entries -> rich
    expect(
      classifyEvidenceDensity(
        mkEv(Array.from({ length: 5 }, (_, i) => ({ id: i, time: '', level: 'INFO', message: 'ok' }))),
        false,
      ),
    ).toBe('rich');

    // Line > 110 chars -> rich
    expect(
      classifyEvidenceDensity(
        mkEv([{ id: 1, time: '', level: 'INFO', message: 'x'.repeat(111) }]),
        false,
      ),
    ).toBe('rich');

    // Multiline -> rich
    expect(
      classifyEvidenceDensity(
        mkEv([{ id: 1, time: '', level: 'ERROR', message: 'line1\nline2' }]),
        false,
      ),
    ).toBe('rich');

    // Stack trace marker -> rich
    expect(
      classifyEvidenceDensity(
        mkEv([{ id: 1, time: '', level: 'ERROR', message: 'at com.acme.MarginEngine.calc(MarginEngine.java:88)' }]),
        false,
      ),
    ).toBe('rich');

    // Retries -> rich
    expect(classifyEvidenceDensity(mkEv([], { hasRetries: true }), false)).toBe('rich');

    // Truncated -> rich
    expect(classifyEvidenceDensity(mkEv([], { logsTruncated: true }), false)).toBe('rich');

    // Entry truncated -> rich
    expect(
      classifyEvidenceDensity(
        mkEv([{ id: 1, time: '', level: 'INFO', message: 'short', truncated: true }]),
        false,
      ),
    ).toBe('rich');

    // Logs unavailable -> rich
    expect(
      classifyEvidenceDensity(mkEv([], { logsStatus: 'unavailable' }), false),
    ).toBe('rich');
  });
});

describe('searchLogic — DIV-09 findPageLocalSiblings', () => {
  it('returns strictly same-page same-launch same-testCaseId rows and ignores null IDs', () => {
    const rows = [
      { launchId: 400, itemId: 1, testCaseId: 'tc-dup' },
      { launchId: 400, itemId: 2, testCaseId: 'tc-dup' },
      { launchId: 401, itemId: 3, testCaseId: 'tc-dup' },
      { launchId: 400, itemId: 4, testCaseId: 'tc-other' },
      { launchId: 400, itemId: 5, testCaseId: null },
    ];
    expect(findPageLocalSiblings(rows, { launchId: 400, testCaseId: 'tc-dup' }).map((r) => r.itemId)).toEqual([1, 2]);
    expect(findPageLocalSiblings(rows, { launchId: 400, testCaseId: null })).toEqual([]);
  });
});

describe('searchApi — error parsing, auth separation & graceful facets', () => {
  it('distinguishes fatal 401 & 403 project_forbidden from row-level 403 item_forbidden & 404 target_*', () => {
    const unauth = parseSearchErrorResponse(401, { error: 'unauthorized', message: 'Token expired' });
    expect(unauth.isFatalAuth).toBe(true);
    expect(isItemLevelUnavailableError(unauth.code)).toBe(false);

    const projForb = parseSearchErrorResponse(403, { error: 'project_forbidden', message: 'Denied' });
    expect(projForb.isFatalAuth).toBe(true);
    expect(isItemLevelUnavailableError(projForb.code)).toBe(false);

    const itemForb = parseSearchErrorResponse(403, { error: 'item_forbidden', message: 'Item denied' });
    expect(itemForb.isFatalAuth).toBe(false);
    expect(isItemLevelUnavailableError(itemForb.code)).toBe(true);

    for (const code of [
      'target_not_found',
      'target_launch_mismatch',
      'target_not_statistical_leaf',
      'target_excluded_launch',
    ]) {
      const notFound = parseSearchErrorResponse(404, { error: code, message: 'Unavailable' });
      expect(notFound.isFatalAuth).toBe(false);
      expect(isItemLevelUnavailableError(notFound.code)).toBe(true);
    }
  });

  it('parses Retry-After seconds & HTTP-date headers with [1, 120] clamping and header precedence', () => {
    expect(parseRetryAfterHeader('7')).toBe(7);
    expect(parseRetryAfterHeader('0')).toBe(1);
    expect(parseRetryAfterHeader('999')).toBe(120);
    const futureUtc = new Date(FIXED_NOW_MS + 12_000).toUTCString();
    expect(parseRetryAfterHeader(futureUtc, FIXED_NOW_MS)).toBe(12);
    expect(parseRetryAfterHeader(futureUtc, FIXED_NOW_MS - 400)).toBe(13);

    const busy = parseSearchErrorResponse(
      429,
      { error: 'search_busy', message: 'Busy', retryable: true, retryAfterSeconds: 2 },
      '9',
      FIXED_NOW_MS,
    );
    expect(busy.code).toBe('search_busy');
    expect(busy.retryable).toBe(true);
    expect(busy.retryAfterSeconds).toBe(9);

    const conflict = parseSearchErrorResponse(409, {
      error: 'anchor_filter_deleted',
      message: 'Deleted',
      canOptInBoundedFallback: true,
      boundedFallbackMaxLaunches: 18,
    });
    expect(conflict.canOptInBoundedFallback).toBe(true);
    expect(conflict.boundedFallbackMaxLaunches).toBe(18);
  });

  it('returns null gracefully from fetchProjectSearchFacets on upstream 502 while re-throwing 403 project_forbidden', async () => {
    const okFallback = await fetchProjectSearchFacets(
      'clearing',
      { source: 'launch', q: 'env' },
      'tok-1',
      undefined,
      {
        fetchImpl: async () =>
          new Response(JSON.stringify({ error: 'upstream_unavailable', message: 'down' }), {
            status: 502,
            headers: { 'Content-Type': 'application/json' },
          }),
      },
    );
    expect(okFallback).toBeNull();

    await expect(
      fetchProjectSearchFacets('clearing', { source: 'both' }, 'tok-1', undefined, {
        fetchImpl: async () =>
          new Response(JSON.stringify({ error: 'project_forbidden', message: 'nope' }), {
            status: 403,
            headers: { 'Content-Type': 'application/json' },
          }),
      }),
    ).rejects.toBeInstanceOf(SearchApiError);
  });
});

describe('default-off feature flag gating & EvidenceInspector bare tags compatibility', () => {
  const sampleOverview: ProjectOverviewDto = {
    collectedAt: '2026-12-06T12:00:00Z',
    project: 'clearing',
    rpBaseUrl: '/ui/',
    rpVersion: '5.15.6',
    viewer: {
      login: 'analyst',
      displayName: 'Analyst',
      assignedProjects: ['clearing'],
      governedProjects: ['clearing'],
    },
    governance: { configured: false, streams: [] },
    scopes: [],
    defaultScopeId: 'obs:all',
    defectSubtypes: {},
    launches: [],
    runningLaunches: [],
    gapsByScope: {},
    scanIncomplete: false,
    warnings: [],
  };

  it('renders ZERO cross-launch triggers in ProjectChrome when flag is false, and renders split button when true', () => {
    activateLocale('en');
    const baseProps = {
      project: 'clearing',
      overview: sampleOverview,
      mode: 'failures' as const,
      onModeChange: () => {},
      onProjectSwitch: () => {},
      scopes: [],
      scopeId: 'obs:all',
      onScopeChange: () => {},
      windowOpt: '14d' as const,
      onWindowChange: () => {},
      dimensions: [],
      groupBy: '__SUITE__',
      onGroupByChange: () => {},
      shared: { attrs: {}, q: '' },
      onSearchChange: () => {},
      onRemoveSharedAttr: () => {},
      onClearShared: () => {},
      anchorLaunchId: 4302,
      currentLaunchId: 4302,
      onClearAnchor: () => {},
      brushRange: null,
      onClearBrush: () => {},
      failuresLocal: EMPTY_FAILURES_LOCAL,
      compareCandId: null,
      viewPrefs: DEFAULT_VIEW_PREFS,
      onViewPrefsChange: () => {},
      hasExternalIssues: false,
      hasLayerDim: false,
      hasPriorityDim: false,
      failCount: 3,
      compareChangedCount: null,
      diagCount: 0,
      refreshing: false,
      onRefresh: () => {},
      theme: 'light' as const,
      onToggleTheme: () => {},
      searchInputRef: createRef<HTMLInputElement>(),
    };

    const offHtml = renderToStaticMarkup(
      createElement(I18nProvider, { children: createElement(ProjectChrome, baseProps) }),
    );
    expect(offHtml).toContain('id="pj-global-search"');
    expect(offHtml).not.toContain('pj-open-cross-search-btn');
    expect(offHtml).not.toContain('pj-cross-search-popover');

    const onHtml = renderToStaticMarkup(
      createElement(I18nProvider, {
        children: createElement(ProjectChrome, {
          ...baseProps,
          crossLaunchSearchEnabled: true,
          onOpenCrossLaunchSearch: () => {},
        }),
      }),
    );
    expect(onHtml).toContain('id="pj-global-search"');
    expect(onHtml).toContain('data-testid="pj-open-cross-search-btn"');
    expect(onHtml).not.toMatch(/\bsearch\.[a-z_]+/);
  });

  it('gates zero-match cross-launch CTA in FailuresWorkspace behind crossLaunchSearchEnabled', () => {
    activateLocale('en');
    const launch: ProjectLaunchSummary = {
      launchId: 4302,
      uuid: 'u-4302',
      name: 'nightly',
      number: 1,
      status: 'PASSED',
      mode: 'DEFAULT',
      startTime: '2026-12-06T01:00:00Z',
      endTime: '2026-12-06T01:10:00Z',
      wallClockDurationMs: 600_000,
      hasRetries: false,
      rerun: false,
      attributes: [],
      env: 'sit',
      runType: 'regression',
      declaredScope: 'full',
      streamAttr: null,
      build: null,
      counts: { total: 0, passed: 0, failed: 0, skipped: 0, other: 0 },
      passRate: null,
      nativeDefects: { to_investigate: 0, product_bug: 0, automation_bug: 0, system_issue: 0, no_defect: 0 },
      qualified: true,
      diagnosticKind: null,
      excludedReason: null,
      scopeId: 'obs:all',
      streamId: null,
    };
    const analysis: LaunchAnalysisDto = {
      collectedAt: '2026-12-06T12:00:00Z',
      project: 'clearing',
      launch,
      baseline: null,
      eligibility: {
        status: 'ineligible',
        allowOfficialDelta: false,
        title: 'No baseline',
        reason: 'No baseline',
        volumeDeltaPct: null,
        isIncompleteCandidate: false,
        isIncompleteBaseline: false,
        isCrossScope: false,
        officialDeltaPp: null,
      },
      reconciliation: {
        paginationComplete: true,
        pagesFetched: 1,
        totalPages: 1,
        distinctLeafCount: 0,
        expectedTotal: 0,
        leafCounts: { passed: 0, failed: 0, skipped: 0, interrupted: 0, other: 0 },
        nativeCounts: launch.counts,
        interruptedFoldedIntoFailed: 0,
        skippedWithAutoTi: 0,
        reconciled: true,
        warnings: [],
      },
      baselineReconciliation: null,
      retrySummary: {
        retriedCases: 0,
        retryRecovered: 0,
        retryExhausted: 0,
        firstAttemptPassed: 0,
        firstAttemptPassRate: null,
        finalPassRate: null,
        totalRetryOverheadMs: 0,
        sumFinalAttemptMs: 0,
        sumCumulativeAttemptMs: 0,
      },
      failedTriage: {
        totalFailedLeaves: 0,
        investigatedCount: 0,
        toInvestigateCount: 0,
        unclassifiedCount: 0,
        skippedAutoTiCount: 0,
        byCategory: {
          TO_INVESTIGATE: 0,
          PRODUCT_BUG: 0,
          AUTOMATION_BUG: 0,
          SYSTEM_ISSUE: 0,
          NO_DEFECT: 0,
          UNCLASSIFIED: 0,
        },
        bySubtype: [],
      },
      dimensions: [],
      defaultGroupBy: '__SUITE__',
      groupsByDimension: {},
      items: [],
      hasExternalIssues: false,
      hasRetries: false,
      historyCohortSize: 0,
      warnings: [],
    };
    const common = {
      overview: sampleOverview,
      currentRun: launch,
      anchorRun: launch,
      analysis,
      loading: false,
      error: null,
      onRetry: () => {},
      groupBy: '__SUITE__',
      shared: { attrs: {}, q: 'missing-scenario' },
      local: EMPTY_FAILURES_LOCAL,
      onLocalChange: () => {},
      onToggleSharedAttr: () => {},
      onClearAnchor: () => {},
      onOpenCase: () => {},
      viewPrefs: DEFAULT_VIEW_PREFS,
    };

    const htmlOff = renderToStaticMarkup(
      createElement(I18nProvider, { children: createElement(FailuresWorkspace, common) }),
    );
    expect(htmlOff).not.toContain('pj-failures-zero-match-cta');

    const htmlOn = renderToStaticMarkup(
      createElement(I18nProvider, {
        children: createElement(FailuresWorkspace, {
          ...common,
          crossLaunchSearchEnabled: true,
          onOpenCrossLaunchSearch: () => {},
        }),
      }),
    );
    expect(htmlOn).toContain('data-testid="pj-failures-zero-match-cta"');
    expect(htmlOn).toContain('Search across all launches');
  });

  it('renders additive bare item.tags[] inside existing EvidenceInspector', () => {
    activateLocale('en');
    const ev: ItemEvidenceDto = {
      collectedAt: '2026-12-06T12:00:00Z',
      project: 'clearing',
      launchId: 4302,
      item: {
        itemId: 91005,
        uuid: 'u-1',
        launchId: 4302,
        name: 'Verify settlement',
        displayName: 'Verify settlement',
        type: 'STEP',
        status: 'PASSED',
        testCaseId: 'tc-91005',
        testCaseHash: 1234,
        codeRef: null,
        parameters: [],
        paramsLabel: '',
        pathItemIds: [10],
        suitePath: 'suite/a',
        startTime: '2026-12-06T10:00:00Z',
        endTime: '2026-12-06T10:00:02Z',
        finalDurationMs: 2000,
        priorAttemptsDurationMs: 0,
        cumulativeDurationMs: 2000,
        retryOverheadMs: 0,
        attemptCount: 1,
        hasRetries: false,
        firstAttemptStatus: 'PASSED',
        retryRecovered: false,
        retryExhausted: false,
        retries: [],
        attributes: {},
        tags: ['bare-smoke-tag'],
        defect: null,
        launchCardinality: 1,
        isAmbiguousInLaunch: false,
      },
      ambiguousLaunchRecords: [],
      baselineLaunchId: null,
      baselineRecords: [],
      logs: [],
      history: [],
      historyMeta: {
        depthRequested: 0,
        filteredToCohort: false,
        hashCollisionFilteredCount: 0,
        exactIdUsed: true,
        cohortRunsChecked: 0,
      },
    };
    const html = renderToStaticMarkup(
      createElement(I18nProvider, {
        children: createElement(EvidenceInspector, {
          target: { kind: 'case', launchId: 4302, itemId: 91005 },
          overview: sampleOverview,
          evidence: ev,
          loading: false,
          error: null,
          currentBaselineId: null,
          onClose: () => {},
          onRetryEvidence: () => {},
          onComparePair: () => {},
        }),
      }),
    );
    expect(html).toContain('bare-smoke-tag');
  });
});

describe('Stage 2 UX defect regressions (DEF-S2-001..008)', () => {
  it('DEF-S2-001 & DEF-S2-002: uses role="search" with zero <form>/type="submit" and distinct Cancel/Search button keys', () => {
    expect(executionSearchModalSource).not.toMatch(/<form[\s>]/i);
    expect(executionSearchModalSource).not.toMatch(/<\/form>/i);
    expect(executionSearchModalSource).not.toMatch(/type="submit"/);
    expect(executionSearchModalSource).toContain('role="search"');
    expect(executionSearchModalSource).toContain('key="fte-cancel"');
    expect(executionSearchModalSource).toContain('key="fte-search"');
    expect(executionSearchModalSource).toContain('!e.nativeEvent.isComposing');
  });

  it('DEF-S2-003: surfaces explicit partial-cap / bounded indicator on 0-match capped queries', () => {
    const aPlusCapped = classifyZeroMatchCoverage('strategy_a_plus', {
      coveredLaunchCount: 50,
      candidateLaunchCount: 508,
      truncationReasons: ['launch_cap_exceeded'],
    });
    expect(aPlusCapped).toMatchObject({ isCapped: true, isBounded: false, badgeKind: 'partial_cap' });

    const aPlusRatioOnly = classifyZeroMatchCoverage('strategy_a_plus', {
      coveredLaunchCount: 200,
      candidateLaunchCount: 336,
      truncationReasons: [],
    });
    expect(aPlusRatioOnly).toMatchObject({ isCapped: true, badgeKind: 'partial_cap' });

    const pathDCapped = classifyZeroMatchCoverage('path_d_bounded', {
      coveredLaunchCount: 18,
      candidateLaunchCount: 45,
      truncationReasons: ['launch_cap_exceeded'],
    });
    expect(pathDCapped).toMatchObject({ isCapped: true, isBounded: true, badgeKind: 'bounded' });

    const pathDUncapped = classifyZeroMatchCoverage('path_d_bounded', {
      coveredLaunchCount: 4,
      candidateLaunchCount: 4,
      truncationReasons: [],
    });
    expect(pathDUncapped).toMatchObject({ isCapped: false, isBounded: true, badgeKind: 'none' });
    expect(
      isSearchCoverageCapped({
        coveredLaunchCount: 12,
        candidateLaunchCount: 12,
        truncationReasons: [],
      }),
    ).toBe(false);
  });

  it('DEF-S2-004: groups >= 2 statuses and >= 2 issueTypes into compound OR chips without colliding with launch key "status"', () => {
    const applied = {
      ...createEmptySearchDraft(),
      statuses: ['PASSED', 'FAILED'] as Array<'PASSED' | 'FAILED'>,
      issueTypes: ['ti001'],
      lattr: ['status:green', 'status:amber'],
    };
    const draft = {
      ...createEmptySearchDraft(),
      statuses: ['PASSED'] as Array<'PASSED'>, // FAILED is pending remove -> still grouped for single-branch undo!
      issueTypes: ['ti001', 'pb001'],
      lattr: ['status:green', 'status:amber'],
    };
    const chips = buildDiffChips(draft, applied, {
      statusLabel: (s) => (s === 'PASSED' ? 'Passed' : 'Failed'),
      windowLabel: (w) => w,
      launchNameLabel: (n) => `launch: ${n}`,
      includeInterruptedLabel: 'Interrupted',
      issueTypeLabel: (l) => (l === 'ti001' ? 'TI' : 'PB'),
      hasRetriesLabel: 'Has retries',
    });
    const grouped = groupDiffChips(chips, {
      statusLabel: 'Status',
      issueTypeLabel: 'Defect',
    });

    const statusOr = grouped.find((g) => g.isOrGroup && g.groupType === 'status');
    expect(statusOr?.isOrGroup).toBe(true);
    if (statusOr && statusOr.isOrGroup) {
      expect(statusOr.id).toBe('or:status');
      expect(statusOr.kind).toBe('neutral');
      expect(statusOr.groupLabel).toBe('Status');
      expect(statusOr.hasPending).toBe(true);
      expect(statusOr.members.map((m) => [m.value, m.chip.state])).toEqual([
        ['Passed', 'applied'],
        ['Failed', 'remove'],
      ]);
    }

    const defectOr = grouped.find((g) => g.isOrGroup && g.groupType === 'issueType');
    expect(defectOr?.isOrGroup).toBe(true);
    if (defectOr && defectOr.isOrGroup) {
      expect(defectOr.id).toBe('or:issueType');
      expect(defectOr.kind).toBe('case');
      expect(defectOr.groupLabel).toBe('Defect');
      expect(defectOr.hasPending).toBe(true);
      expect(defectOr.members.map((m) => [m.value, m.chip.state])).toEqual([
        ['TI', 'applied'],
        ['PB', 'add'],
      ]);
    }

    const launchStatusOr = grouped.find((g) => g.isOrGroup && g.groupType === 'lattr' && g.key === 'status');
    expect(launchStatusOr?.isOrGroup).toBe(true);
    expect(launchStatusOr?.id).toBe('or:lattr:status');
    expect(launchStatusOr?.id).not.toBe(statusOr?.id);

    // Single status & single defect remain standalone ungrouped chips
    const singleChips = buildDiffChips(
      { ...createEmptySearchDraft(), statuses: ['FAILED'], issueTypes: ['pb001'] },
      null,
      {
        statusLabel: () => 'Failed',
        windowLabel: (w) => w,
        launchNameLabel: (n) => n,
        includeInterruptedLabel: 'Interrupted',
        issueTypeLabel: () => 'PB',
        hasRetriesLabel: 'Has retries',
      },
    );
    const singleGrouped = groupDiffChips(singleChips);
    expect(singleGrouped.every((g) => !g.isOrGroup)).toBe(true);
  });

  it('DEF-S2-005: formats log timestamps in viewer timezone with canonical ISO-8601 UTC title & safe fallback', () => {
    const hkt = formatLogTimestamp('2026-12-04T16:03:07Z', 'en-GB', 'Asia/Hong_Kong');
    expect(hkt).toEqual({ display: '00:03:07', title: '2026-12-04T16:03:07Z' });

    const utc = formatLogTimestamp('2026-12-04T16:03:07Z', 'en-GB', 'UTC');
    expect(utc).toEqual({ display: '16:03:07', title: '2026-12-04T16:03:07Z' });

    const withOffset = formatLogTimestamp('2026-12-04T20:03:07+04:00', 'en-GB', 'Asia/Hong_Kong');
    expect(withOffset).toEqual({ display: '00:03:07', title: '2026-12-04T16:03:07.000Z' });

    expect(formatLogTimestamp('unparseable-raw-ts', 'en-GB', 'UTC')).toEqual({
      display: 'unparseable-raw-ts',
      title: undefined,
    });
    expect(formatLogTimestamp(null)).toEqual({ display: '', title: undefined });
    expect(formatLogTimestamp('   ')).toEqual({ display: '', title: undefined });
  });

  it('DEF-S2-005 & DEF-S2-008: SearchEvidencePane renders UTC title on log timestamp and compact single-attempt group', () => {
    activateLocale('en');
    const preview: SearchPreviewEvidenceResponseDto = {
      schemaVersion: '3.0',
      mode: 'search_preview',
      collectedAt: '2026-12-06T12:00:00Z',
      project: 'qi-fte-poc',
      launchId: 4283,
      physicalKey: 'qi-fte-poc:4283:52007',
      item: {
        itemId: 52007,
        uuid: 'uuid-52007',
        launchId: 4283,
        name: 'Verify settlement cutoff',
        displayName: 'Verify settlement cutoff',
        type: 'STEP',
        status: 'FAILED',
        testCaseId: 'tc-52007',
        testCaseHash: 1001,
        codeRef: null,
        parameters: [],
        paramsLabel: '',
        pathItemIds: [1],
        suitePath: 'settlement',
        startTime: '2026-12-04T16:03:00Z',
        endTime: '2026-12-04T16:03:03Z',
        finalDurationMs: 3000,
        priorAttemptsDurationMs: 0,
        cumulativeDurationMs: 3000,
        retryOverheadMs: 0,
        attemptCount: 1,
        hasRetries: false,
        firstAttemptStatus: 'FAILED',
        retryRecovered: false,
        retryExhausted: false,
        retries: [],
        attributes: {},
        tags: [],
        defect: null,
        autoTiSuppressed: false,
        launchCardinality: null,
        isAmbiguousInLaunch: null,
      },
      launchContext: {
        launchId: 4283,
        launchNumber: 901,
        number: 901,
        mode: 'DEFAULT',
        name: 'regression-sit',
        status: 'FAILED',
        startTime: '2026-12-04T16:00:00Z',
        endTime: '2026-12-04T16:10:00Z',
        attributes: [],
        tags: [],
        scopeId: 'sit-eod',
        qualified: true,
        diagnosticKind: null,
        excludedReason: null,
        inOverviewWindow: true,
      },
      ambiguousLaunchRecords: [],
      baselineLaunchId: null,
      baselineStatus: 'deferred_preview',
      baselineRecords: [],
      logs: [
        {
          id: 1,
          time: '2026-12-04T16:03:07Z',
          level: 'ERROR',
          message: 'AssertionError: expected 200',
          truncated: false,
        },
      ],
      logsStatus: 'loaded',
      logsLimitApplied: 20,
      logsTruncated: false,
      logsTotalCount: 1,
      logsOrder: 'desc',
      history: [],
      historyMeta: {
        depthRequested: 0,
        filteredToCohort: false,
        hashCollisionFilteredCount: 0,
        exactIdUsed: true,
        cohortRunsChecked: 0,
      },
      nativeItemUrl: 'https://rp.example/ui/#qi-fte-poc/launches/all/4283/1/52007/log',
      nativeLaunchUrl: 'https://rp.example/ui/#qi-fte-poc/launches/all/4283',
    };

    const html = renderToStaticMarkup(
      createElement(I18nProvider, {
        children: createElement(SearchEvidencePane, {
          project: 'qi-fte-poc',
          rpBaseUrl: 'https://rp.example',
          rpVersion: '5.15.6',
          layoutMode: 'split',
          canSplit: true,
          canvasWidth: 1400,
          page: 1,
          pageRows: [],
          rowErrors: new Map(),
          appliedQuery: null,
          isDirty: false,
          detail: {
            evidence: preview,
            idxOnPage: 0,
            rowNumber: 1,
            rpItemUrl: preview.nativeItemUrl!,
            rpLaunchUrl: preview.nativeLaunchUrl!,
          },
          loading: false,
          skipping: false,
          stepError: null,
          hasAvailableInDirection: false,
          onBack: () => {},
          onStep: () => {},
          onSetExpand: () => {},
          onSkipToAvailable: () => {},
          onDismissStepError: () => {},
          onViewSibling: () => {},
          mismatchBannerRef: createRef<HTMLDivElement>(),
          titleRef: createRef<HTMLHeadingElement>(),
        }),
      }),
    );

    expect(html).toContain('title="2026-12-04T16:03:07Z"');
    expect(html).toContain('fte-kpi-single-group');
    expect(html).not.toContain('· Single attempt');
  });

  it('DEF-S2-007: fixes busy 429 grammar and empty-state preservation wording in en.json', () => {
    expect(enLocale['search.banner.busyCountdown']).toContain('Retry available in {seconds}s');
    expect(enLocale['search.banner.busyCountdown']).not.toContain('Retrying available');
    expect(enLocale['search.banner.busyCountdownEmpty']).toBe(
      'Search service is busy. Retry available in {seconds}s.',
    );
    expect(enLocale['search.banner.busyCountdownEmpty']).not.toContain('previous results');
  });

  it('H-03 item-volume safety cap: recognizes estimated_item_budget_exceeded as capped/bounded coverage', () => {
    const denseCov = {
      coveredLaunchCount: 3,
      candidateLaunchCount: 14,
      truncationReasons: ['estimated_item_budget_exceeded'] as const,
    };
    expect(isItemBudgetTruncated({ truncationReasons: [...denseCov.truncationReasons] })).toBe(true);
    expect(isSearchCoverageCapped({ ...denseCov, truncationReasons: [...denseCov.truncationReasons] })).toBe(true);

    // Even if covered === candidate numerically, explicit truncation reason still flags bounded coverage
    const reasonOnly = {
      coveredLaunchCount: 1,
      candidateLaunchCount: 1,
      truncationReasons: ['estimated_item_budget_exceeded' as const],
    };
    expect(isSearchCoverageCapped(reasonOnly)).toBe(true);
    expect(classifyZeroMatchCoverage('strategy_a_plus', reasonOnly)).toMatchObject({
      isCapped: true,
      isBounded: false,
      badgeKind: 'partial_cap',
    });

    expect(
      isItemBudgetTruncated({ truncationReasons: ['launch_cap_exceeded'] }),
    ).toBe(false);
    expect(executionSearchModalSource).toContain('fte-item-budget-banner');
    expect(enLocale['search.banner.itemBudget']).toContain('~{maxItems}');
  });
});
