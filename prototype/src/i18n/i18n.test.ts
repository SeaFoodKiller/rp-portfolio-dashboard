/**
 * UX-07 localisation: resource parity, message syntax, fallback, detection, persistence,
 * locale-aware formatting, and that domain results stay language-independent.
 */
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { parse, TYPE, type MessageFormatElement } from '@formatjs/icu-messageformat-parser';
import { DemoPortfolioApi } from '../data/api';
import { summarizeProjects } from '../domain/projects';
import { headlineReason, whyFirst, triageCompare } from '../domain/portfolio';
import { evidenceFor } from '../components/triage';
import type { PortfolioSnapshot } from '../domain/types';
import {
  LOCALES,
  MESSAGES,
  STORAGE_KEY,
  activateLocale,
  detectLocale,
  loadStoredLocale,
  makeIntl,
  matchBrowserLanguage,
  missingKeys,
  storeLocale,
  type AppLocale,
} from './intl';
import {
  formatAgo,
  formatBusinessDate,
  formatDurationMinutes,
  formatInt,
  formatRate,
  formatSignedPp,
  formatWhen,
} from './format';
import { t } from './t';
import {
  formatCohortTileShort,
  formatCompareCategory,
  formatCompareEligibility,
  formatCompareMatchBasis,
  formatDiagnosticExclusionReason,
  formatLeafStatus,
  formatReportingGapDetail,
} from '../project/i18nFormat';
import type { CompareDiffRow, CompareDto, CompareRowCategory, ProjectLaunchSummary } from '../domain/projectTypes';

const CODES: AppLocale[] = ['en', 'zh-CN', 'zh-TW'];

/** Top-level argument names of an ICU message (plural branch text is ignored). */
function argNames(els: MessageFormatElement[], out = new Set<string>()): Set<string> {
  for (const el of els) {
    if (el.type === TYPE.literal || el.type === TYPE.pound) continue;
    if ('value' in el && typeof el.value === 'string') out.add(el.value);
    if ('options' in el) for (const o of Object.values(el.options)) argNames(o.value, out);
  }
  return out;
}

afterEach(() => activateLocale('en'));

describe('translation resources', () => {
  it('all three locales define exactly the same message ids', () => {
    const en = Object.keys(MESSAGES.en).sort();
    expect(en.length).toBeGreaterThan(400);
    for (const c of CODES) {
      expect(missingKeys(c)).toEqual([]);
      expect(Object.keys(MESSAGES[c]).sort()).toEqual(en);
    }
  });

  it('every message parses as ICU and uses the same placeholders as English', () => {
    for (const c of CODES) {
      for (const [id, text] of Object.entries(MESSAGES[c])) {
        let ast: MessageFormatElement[] = [];
        expect(() => (ast = parse(text)), `${c} ${id}`).not.toThrow();
        expect([...argNames(ast)].sort(), `${c} ${id}`).toEqual([...argNames(parse(MESSAGES.en[id]))].sort());
      }
    }
  });

  it('Traditional Chinese uses Hong Kong terms, not Simplified characters or Taiwan-only terms', () => {
    const all = Object.values(MESSAGES['zh-TW']).join('\n');
    expect(all).not.toMatch(/[们个这来说时间项报运过态应设录据规级发质]/);
    expect(all).toMatch(/項目/);
    expect(all).not.toMatch(/專案|資料|軟體/);
    expect(MESSAGES['zh-TW']['signal.quality.title']).toBe('測試質素');
    expect(MESSAGES['zh-TW']['run.businessDate']).toBe('營業日');
  });

  it('Simplified Chinese contains no Traditional-only characters', () => {
    const all = Object.values(MESSAGES['zh-CN']).join('\n');
    expect(all).not.toMatch(/[們個這來說時間項報運過態應設錄據規級發質]/);
  });

  it('a missing translation falls back to English, never to a raw message id', () => {
    const messages = { en: { greet: 'Hello {name}', only: 'English only' }, 'zh-CN': { greet: '你好 {name}' }, 'zh-TW': {} };
    const intl = makeIntl('zh-CN', messages);
    expect(intl.formatMessage({ id: 'greet' }, { name: 'Mei' })).toBe('你好 Mei');
    expect(intl.formatMessage({ id: 'only' })).toBe('English only');
    expect(missingKeys('zh-TW', messages)).toEqual(['greet', 'only']);
    expect(makeIntl('zh-TW', messages).formatMessage({ id: 'greet' }, { name: 'Mei' })).toBe('Hello Mei');
  });

  it('offers each language by its own name', () => {
    expect(LOCALES.map((l) => [l.code, l.label, l.format])).toEqual([
      ['en', 'English', 'en-GB'],
      ['zh-CN', '简体中文', 'zh-CN'],
      ['zh-TW', '繁體中文', 'zh-HK'],
    ]);
  });
});

describe('language detection and persistence', () => {
  it('maps browser languages, with Hong Kong, Taiwan and Macau to Traditional Chinese', () => {
    expect(matchBrowserLanguage('zh-HK')).toBe('zh-TW');
    expect(matchBrowserLanguage('zh-TW')).toBe('zh-TW');
    expect(matchBrowserLanguage('zh-Hant-HK')).toBe('zh-TW');
    expect(matchBrowserLanguage('zh-MO')).toBe('zh-TW');
    expect(matchBrowserLanguage('zh')).toBe('zh-CN');
    expect(matchBrowserLanguage('zh-Hans-CN')).toBe('zh-CN');
    expect(matchBrowserLanguage('en-US')).toBe('en');
    expect(matchBrowserLanguage('fr-FR')).toBeNull();
  });

  it('an explicit choice wins; the browser language is only the initial preference; English is the fallback', () => {
    expect(detectLocale('zh-TW', ['en-GB'])).toBe('zh-TW');
    expect(detectLocale(null, ['fr-FR', 'zh-HK', 'en'])).toBe('zh-TW');
    expect(detectLocale(null, ['de-DE', 'fr-FR'])).toBe('en');
    expect(detectLocale('klingon', ['zh-CN'])).toBe('zh-CN');
    expect(detectLocale(null, [])).toBe('en');
  });

  it('persists the choice in localStorage and survives storage being unavailable', () => {
    const store = new Map<string, string>();
    const g = globalThis as { localStorage?: unknown };
    const saved = g.localStorage;
    g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    try {
      storeLocale('zh-CN');
      expect(store.get(STORAGE_KEY)).toBe('zh-CN');
      expect(loadStoredLocale()).toBe('zh-CN');
      expect(detectLocale(loadStoredLocale(), ['en-GB'])).toBe('zh-CN');
      g.localStorage = {
        getItem: () => {
          throw new Error('blocked');
        },
        setItem: () => {
          throw new Error('blocked');
        },
      };
      expect(() => storeLocale('en')).not.toThrow();
      expect(loadStoredLocale()).toBeNull();
    } finally {
      g.localStorage = saved;
    }
  });
});

describe('locale-aware formatting', () => {
  const now = new Date(2026, 10, 25, 20, 0);
  const at = (h: number, m = 0, dayOffset = 0) => new Date(2026, 10, 25 + dayOffset, h, m);
  const cases: Record<AppLocale, Record<string, string>> = {
    en: { rate: '97.6%', int: '3,538', ago: '2 hours ago', mins: '35 minutes ago', today: 'Today 18:00', yesterday: 'Yesterday 02:10', days: '9 days', pp: '−9.4 pp', bd: '24 Nov' },
    'zh-CN': { rate: '97.6%', int: '3,538', ago: '2小时前', mins: '35分钟前', today: '今天 18:00', yesterday: '昨天 02:10', days: '9 天', pp: '−9.4 个百分点', bd: '11月24日' },
    'zh-TW': { rate: '97.6%', int: '3,538', ago: '2 小時前', mins: '35 分鐘前', today: '今日 18:00', yesterday: '昨日 02:10', days: '9 日', pp: '−9.4 個百分點', bd: '11月24日' },
  };
  for (const c of CODES) {
    it(`formats numbers, rates, dates and relative times in ${c}`, () => {
      activateLocale(c);
      const e = cases[c];
      expect(formatRate(0.9763)).toBe(e.rate);
      expect(formatInt(3538)).toBe(e.int);
      expect(formatAgo(at(18), now)).toBe(e.ago);
      expect(formatAgo(at(19, 25), now)).toBe(e.mins);
      expect(formatWhen(at(18), now)).toBe(e.today);
      expect(formatWhen(at(2, 10, -1), now)).toBe(e.yesterday);
      expect(formatDurationMinutes(9 * 1440)).toBe(e.days);
      expect(formatSignedPp(-9.4, 1)).toBe(e.pp);
      expect(formatBusinessDate('2026-11-24')).toBe(e.bd);
    });
  }

  it('never rounds an imperfect pass rate up to 100%', () => {
    for (const c of CODES) {
      activateLocale(c);
      expect(formatRate(0.99996)).toBe('99.9%');
    }
  });

  it('uses English plural forms and Chinese counters', () => {
    activateLocale('en');
    expect(t('count.projects', { n: 1 })).toBe('1 project');
    expect(t('count.projects', { n: 50 })).toBe('50 projects');
    expect(t('exec.health.interp', { n: 1 })).toBe('needs management action');
    expect(t('exec.health.interp', { n: 5 })).toBe('need management action');
    expect(t('exec.health.unit', { total: 1 })).toBe('of 1 project');
    activateLocale('zh-CN');
    expect(t('count.projects', { n: 1 })).toBe('1 个项目');
    activateLocale('zh-TW');
    expect(t('count.projects', { n: 1234 })).toBe('1,234 個項目');
  });
});

describe('domain results are language-independent', () => {
  let snap: PortfolioSnapshot;
  beforeAll(async () => {
    snap = await new DemoPortfolioApi(new Date(), 8).getPortfolio();
  });

  it('statuses, codes and message ids do not depend on the active language', () => {
    const shape = () =>
      summarizeProjects(snap.streams).map((p) => ({ p: p.project, s: p.status, a: p.action?.id, i: p.issues.map((x) => `${x.signal}:${x.code}:${x.summary.id}`) }));
    activateLocale('en');
    const en = shape();
    for (const c of CODES) {
      activateLocale(c);
      expect(shape()).toEqual(en);
    }
  });

  it('renders every domain message in every language without raw ids, and keeps source identifiers verbatim', () => {
    const ranked = [...snap.streams].sort(triageCompare);
    for (const c of CODES) {
      activateLocale(c);
      for (const p of summarizeProjects(snap.streams)) {
        const texts = [
          ...p.issues.map((i) => t(i.summary)),
          p.action ? t(p.action) : '',
          ...p.streams.flatMap((s) => [t(headlineReason(s)), ...s.health.reasons.map((r) => t(r.msg)), t(evidenceFor(s, snap).caption), ...whyFirst(s, ranked).map((m) => t(m))]),
        ];
        for (const text of texts) expect(text, `${c}: ${text}`).not.toMatch(/\b(issue|reason|action|evidence|why|state|coverage)\.[a-zA-Z]/);
      }
    }
    activateLocale('zh-CN');
    const risk = summarizeProjects(snap.streams).find((p) => p.project === 'risk-engine')!;
    expect(t(risk.action!)).toBe('请 Risk 团队排查 Daily regression SIT 中 52 个未调查的失败');
    activateLocale('zh-TW');
    expect(t(risk.action!)).toBe('請 Risk 團隊處理 Daily regression SIT 中 52 個未調查的失敗');
  });
});

describe('V1.1 localization quality & terminology invariants', () => {
  it('enforces canonical terminology and avoids misleading or cross-product-divergent terms in zh-CN', () => {
    const cn = MESSAGES['zh-CN'];
    const all = Object.values(cn).join('\n');
    expect(cn['topbar.live']).toBe('真实数据');
    expect(cn['footer.live']).toContain('真实数据');
    expect(cn['topbar.live']).not.toMatch(/线上|实时/);
    expect(cn['pj.footer.note']).toContain('项目组合');
    expect(cn['pj.ov.incompleteLatestNote']).toContain('项目组合');
    expect(cn['pj.cp.selectCellHint']).toContain('下方');
    expect(cn['pj.cp.selectCellHint']).not.toContain('右侧');
    // Qualified != Passed; Reporting unified; Withheld != Visually Hidden; no medical/awkward calques
    expect(all).not.toMatch(/合格|上报|分诊|对比对|台账|舒展|置信度|仅候选新增|最后已知/);
    for (const key of ['pj.cp.withheld', 'pj.cp.officialDeltaWithheld', 'pj.ov.officialDeltaWithheld', 'pj.cp.deltaWithheldTip', 'pj.insp.ambigLaunchNote']) {
      expect(cn[key], key).toContain('暂不提供');
      expect(cn[key], key).not.toContain('已隐藏');
    }
  });

  it('enforces Hong Kong FinTech consistency across Portfolio and Project in zh-TW', () => {
    const tw = MESSAGES['zh-TW'];
    const all = Object.values(tw).join('\n');
    expect(tw['topbar.live']).toBe('真實數據');
    expect(tw['footer.live']).toContain('真實數據');
    expect(tw['topbar.live']).not.toMatch(/線上|實時/);
    expect(tw['pj.footer.note']).toContain('項目組合');
    expect(tw['pj.cp.selectCellHint']).toContain('下方');
    expect(tw['pj.cp.selectCellHint']).not.toContain('右側');
    // Zero Taiwan-only terms, zero Mainland leaks, zero intra-locale splits
    expect(all).not.toMatch(/專案|資料|軟體|雜湊|儲存格|跳過|訊號|佐證|閾值|視圖|目前|當前|上報|合格|置信|台帳|舒展|點擊|配置|對比對|最後已知|僅候選新增/);
    for (const key of ['pj.cp.withheld', 'pj.cp.officialDeltaWithheld', 'pj.ov.officialDeltaWithheld', 'pj.cp.deltaWithheldTip', 'pj.insp.ambigLaunchNote']) {
      expect(tw[key], key).toContain('暫不提供');
      expect(tw[key], key).not.toContain('已隱藏');
    }
  });

  it('localizes structured Compare eligibility, categories, match basis, statuses, and diagnostics cleanly in all 3 locales', () => {
    const mkLaunch = (overrides: Partial<ProjectLaunchSummary> = {}): ProjectLaunchSummary => ({
      launchId: 4208,
      uuid: 'u1',
      name: 'var-engine-sit-regression',
      number: 13,
      status: 'FAILED',
      mode: 'DEFAULT',
      startTime: '2026-11-28T11:47:00Z',
      endTime: '2026-11-28T12:00:00Z',
      wallClockDurationMs: 745_000,
      hasRetries: false,
      rerun: false,
      attributes: [],
      env: 'SIT',
      runType: 'regression',
      declaredScope: 'full',
      streamAttr: 'var-engine',
      build: '1',
      counts: { passed: 21, failed: 4, skipped: 0, other: 0, total: 25 },
      passRate: 0.84,
      nativeDefects: { to_investigate: 2, product_bug: 2, automation_bug: 0, system_issue: 0, no_defect: 0 },
      qualified: true,
      diagnosticKind: null,
      excludedReason: null,
      scopeId: 'stream:var',
      streamId: 'var',
      ...overrides,
    });

    const mkCheck = (n: number) => ({
      paginationComplete: true,
      pagesFetched: 1,
      totalPages: 1,
      distinctLeafCount: n,
      expectedTotal: n,
      leafCounts: { passed: n, failed: 0, skipped: 0, interrupted: 0, other: 0 },
      nativeCounts: { passed: n, failed: 0, skipped: 0, other: 0, total: n },
      interruptedFoldedIntoFailed: 0,
      skippedWithAutoTi: 0,
      reconciled: true,
      warnings: [],
    });

    const baseDto: CompareDto = {
      collectedAt: '2026-11-28T12:05:00Z',
      project: 'risk',
      baseline: mkLaunch({ launchId: 4207, status: 'PASSED', counts: { passed: 24, failed: 1, skipped: 0, other: 0, total: 25 }, passRate: 0.96 }),
      candidate: mkLaunch({ launchId: 4208 }),
      eligibility: {
        status: 'eligible',
        allowOfficialDelta: true,
        title: 'Eligible like-for-like comparison',
        reason: 'Both executions completed in the same scope (25 → 25 cases, within ±10% volume tolerance).',
        volumeDeltaPct: 0,
        isIncompleteCandidate: false,
        isIncompleteBaseline: false,
        isCrossScope: false,
        officialDeltaPp: -12,
      },
      baselineCheck: mkCheck(25),
      candidateCheck: mkCheck(25),
      confidence: {
        uniqueMatchedCount: 25,
        ambiguousGroupCount: 0,
        ambiguousBaseRecords: 0,
        ambiguousCandRecords: 0,
        missingIdentityBase: 0,
        missingIdentityCand: 0,
        hashOnlyDiagnosticPairs: 0,
        hashCollisionPairsSeparated: 0,
        candidateOnlyCount: 0,
        baselineOnlyCount: 0,
        unobservedIncompleteCount: 0,
      },
      matrix: {
        PASSED: { PASSED: 21, FAILED: 3, SKIPPED: 0 },
        FAILED: { PASSED: 0, FAILED: 1, SKIPPED: 0 },
        SKIPPED: { PASSED: 0, FAILED: 0, SKIPPED: 0 },
      },
      dimensions: [],
      rows: [],
      warnings: [],
    };

    const categories: CompareRowCategory[] = [
      'passed_to_failed',
      'failed_to_passed',
      'failed_to_failed',
      'passed_to_skipped',
      'skipped_to_passed',
      'skipped_to_failed',
      'failed_to_skipped',
      'unchanged_passed',
      'unchanged_skipped',
      'interrupted_outcome',
      'ambiguous',
      'candidate_only',
      'baseline_only',
      'unobserved_incomplete',
      'missing_identity',
    ];

    const sampleRow: CompareDiffRow = {
      rowId: 'match:tc-14',
      isUniqueMatch: true,
      transitionKey: 'PASSED->FAILED',
      category: 'passed_to_failed',
      categoryLabel: 'Passed → Failed',
      testCaseId: 'var-engine-tc-14',
      testCaseHash: 1955150603,
      matchBasis: 'Exact unique native testCaseId (var-engine-tc-14)',
      hashOnlyDiagnostic: false,
      displayName: 'Validate VaR backtesting',
      name: 'Validate VaR backtesting',
      suitePath: 'Feature: var',
      attributes: {},
      baseItems: [{ itemId: 1 } as never],
      candItems: [{ itemId: 2 } as never],
      durDeltaMs: 0,
      durDeltaWithheld: false,
    };

    for (const c of ['zh-CN', 'zh-TW'] as const) {
      activateLocale(c);
      const elig = formatCompareEligibility(baseDto);
      expect(elig.title).not.toMatch(/Eligible|Diagnostic|Low-confidence/i);
      expect(elig.reason).not.toMatch(/Both executions|withheld/i);

      const incomp = formatCompareEligibility({
        ...baseDto,
        candidate: mkLaunch({ launchId: 4216, status: 'INTERRUPTED', qualified: false, diagnosticKind: 'interrupted', counts: { passed: 13, failed: 0, skipped: 0, other: 0, total: 13 } }),
        eligibility: { ...baseDto.eligibility, status: 'ineligible', allowOfficialDelta: false, isIncompleteCandidate: true },
      });
      expect(incomp.title).not.toMatch(/Diagnostic|INTERRUPTED/);
      expect(incomp.reason).not.toMatch(/Candidate|withheld|INTERRUPTED/);

      for (const cat of categories) {
        const label = formatCompareCategory(cat, cat);
        expect(label, `${c}:${cat}`).not.toMatch(/Passed|Failed|Skipped|Unchanged|Ambiguous|Candidate-only|Baseline-only|Missing/i);
      }

      const basis = formatCompareMatchBasis(sampleRow, baseDto);
      expect(basis).toContain('var-engine-tc-14');
      expect(basis).not.toMatch(/Exact unique/i);

      expect(formatLeafStatus('PASSED')).not.toBe('PASSED');
      expect(formatLeafStatus('FAILED')).not.toBe('FAILED');
      expect(formatLeafStatus('SKIPPED')).not.toBe('SKIPPED');
      expect(formatCohortTileShort('PASSED', 0, 1)).not.toBe('PASS');
      expect(formatCohortTileShort('AMBIGUOUS', 0, 2)).not.toContain('AMB');

      const diagReason = formatDiagnosticExclusionReason(
        mkLaunch({ status: 'INTERRUPTED', qualified: false, diagnosticKind: 'interrupted' }),
      );
      expect(diagReason).not.toMatch(/Execution ended|INTERRUPTED/);

      const gapReason = formatReportingGapDetail({
        gapId: 'g1',
        date: '2026-11-24',
        scopeId: 'stream:var',
        expectedAt: '2026-11-24T12:00:00Z',
        cadenceHours: 24,
        graceHours: 4,
        detail: 'No qualified launch arrived within the configured 24h cadence (+4h grace) window between #4131 and #4132.',
      });
      expect(gapReason).toContain('#4131');
      expect(gapReason).toContain('#4132');
      expect(gapReason).not.toMatch(/No qualified launch/i);
    }

    // English preserves technical codes expected by existing UI and tests
    activateLocale('en');
    expect(formatLeafStatus('FAILED')).toBe('FAILED');
    expect(formatCohortTileShort('AMBIGUOUS', 0, 2)).toBe('AMB(2)');
    expect(formatCompareEligibility(baseDto).title).toBe('Eligible like-for-like comparison');
  });
});
