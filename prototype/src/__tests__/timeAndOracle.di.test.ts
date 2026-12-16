/**
 * Quality Intelligence Suite 0.6.2 Branch — Independent Timezone/DST Oracle, Trilingual Craft Parity,
 * and Production Zero-Hardcoded-Sample-ID / R6-Exclusion Integrity Tests.
 *
 * Covers:
 * - CQ-T-040 (BL062-D2, CQ-DI-03, FX-11): UTC, Asia/Shanghai, Asia/Kolkata, America/New_York,
 *   forward & backward midnight rollovers, DST spring-forward (2026-03-08) & fall-back ambiguous
 *   hour (2026-11-01), event-vs-launch-time separation, and verbatim display === clipboard copy.
 * - CQ-T-045 (CQ-SH-02, CQ-PA-05, FX-15): Complete en / zh-CN / zh-TW coverage and placeholder parity
 *   for all Portfolio A/B (`pf.brief.*`, `pf.cmp.*`) and Project A/B (`pj.case.*`, `pj.dual.*`) keys.
 * - CQ-T-051 / CQ-T-055 (CQ-SH-05, CQ-RG-02): Frozen-clock determinism, static scan proving zero
 *   hardcoded sample run/item IDs or prototype assertions in production source (`bff/src`, `prototype/src`),
 *   and Overview R6 exclusion check.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parse, TYPE, type MessageFormatElement } from '@formatjs/icu-messageformat-parser';
import en from '../i18n/locales/en.json';
import zhCN from '../i18n/locales/zh-CN.json';
import zhTW from '../i18n/locales/zh-TW.json';
import {
  formatEvidenceLogsText,
  formatLogTimestamp,
  formatViewerTimeZoneBadge,
} from '../project/searchLogic';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

function collectProdFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === '__tests__' || entry === 'node_modules' || entry === 'dist') continue;
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      collectProdFiles(full, out);
    } else if (/\.(ts|tsx)$/.test(entry) && !entry.includes('.test.') && entry !== 'demo.ts') {
      out.push(full);
    }
  }
  return out;
}

describe('QI Craft Independent Timezone/DST, i18n Craft Parity & Oracle Integrity (CQ-T-040, CQ-T-045, CQ-T-051)', () => {
  it('CQ-T-040 (BL062-D2, FX-11): formats fixed instants across UTC/Shanghai/Kolkata/New_York, midnight rollovers, and DST spring-forward & fall-back ambiguous hours without hardcoded +8h', () => {
    const baseInstant = '2026-12-13T15:25:40.000Z';

    // 1. Multi-timezone exact independent expected values
    expect(formatLogTimestamp(baseInstant, 'en-GB', 'UTC')).toEqual({
      display: '15:25:40',
      title: baseInstant,
    });
    expect(formatLogTimestamp(baseInstant, 'en-GB', 'Asia/Shanghai')).toEqual({
      display: '23:25:40',
      title: baseInstant,
    });
    expect(formatLogTimestamp(baseInstant, 'en-GB', 'Asia/Kolkata')).toEqual({
      display: '20:55:40',
      title: baseInstant,
    });
    expect(formatLogTimestamp(baseInstant, 'en-GB', 'America/New_York')).toEqual({
      display: '10:25:40',
      title: baseInstant,
    });

    // 2. Forward midnight rollover (`2026-12-13T20:15:00.000Z` -> Dec 14 04:15:00 in Asia/Shanghai, same day in UTC)
    const crossFwd = '2026-12-13T20:15:00.000Z';
    expect(
      formatLogTimestamp(crossFwd, 'en-GB', 'Asia/Shanghai', { referenceTime: '2026-12-13T15:59:55.000Z' }),
    ).toEqual({
      display: '14 Dec 04:15:00',
      title: crossFwd,
    });
    expect(
      formatLogTimestamp(crossFwd, 'en-GB', 'UTC', { referenceTime: '2026-12-13T15:59:55.000Z' }),
    ).toEqual({
      display: '20:15:00',
      title: crossFwd,
    });

    // 3. Backward midnight rollover (`2026-12-14T02:15:30.000Z` -> Dec 13 21:15:30 in America/New_York)
    const crossBack = '2026-12-14T02:15:30.000Z';
    expect(
      formatLogTimestamp(crossBack, 'en-GB', 'America/New_York', { referenceTime: '2026-12-14T05:05:00.000Z' }),
    ).toEqual({
      display: '13 Dec 21:15:30',
      title: crossBack,
    });

    // 4. DST Fall-Back ambiguous hour in America/New_York (2026-11-01): 05:30Z (EDT) vs 06:30Z (EST)
    // Both show local 01:30:00, MUST remain strictly distinguishable by canonical UTC title & event offset badge!
    const fallEdt = '2026-11-01T05:30:00.000Z';
    const fallEst = '2026-11-01T06:30:00.000Z';
    const fEdt = formatLogTimestamp(fallEdt, 'en-GB', 'America/New_York');
    const fEst = formatLogTimestamp(fallEst, 'en-GB', 'America/New_York');
    expect(fEdt.display).toBe('01:30:00');
    expect(fEst.display).toBe('01:30:00');
    expect(fEdt.title).toBe(fallEdt);
    expect(fEst.title).toBe(fallEst);
    expect(fEdt.title).not.toBe(fEst.title);
    expect(formatViewerTimeZoneBadge('America/New_York', fallEdt)).toBe('GMT-4');
    expect(formatViewerTimeZoneBadge('America/New_York', fallEst)).toBe('GMT-5');
    expect(formatViewerTimeZoneBadge('UTC', baseInstant)).toBe('UTC');
    expect(formatViewerTimeZoneBadge('Asia/Shanghai', baseInstant)).toBe('GMT+8');

    // 5. DST Spring-Forward in America/New_York (2026-03-08): 01:59:59 EST -> 03:00:01 EDT (skips 02:xx)
    const springBefore = '2026-03-08T06:59:59.000Z';
    const springAfter = '2026-03-08T07:00:01.000Z';
    expect(formatLogTimestamp(springBefore, 'en-GB', 'America/New_York').display).toBe('01:59:59');
    expect(formatLogTimestamp(springAfter, 'en-GB', 'America/New_York').display).toBe('03:00:01');
    expect(formatViewerTimeZoneBadge('America/New_York', springBefore)).toBe('GMT-5');
    expect(formatViewerTimeZoneBadge('America/New_York', springAfter)).toBe('GMT-4');

    // 6. Event timestamp preserved (never replaced by earlier launch start time) & display === copy verbatim
    const logs = [
      { level: 'INFO', time: baseInstant, message: 'Event at 15:25:40Z' },
      { level: 'ERROR', time: crossFwd, message: 'Rollover error at 20:15:00Z' },
      { level: 'INFO', time: null, message: 'Timestamp absent' },
    ];
    const copied = formatEvidenceLogsText(logs, 'en-GB', 'Asia/Shanghai', '2026-12-13T15:00:00.000Z');
    expect(copied).toBe(
      [
        '[INFO] 23:25:40 Event at 15:25:40Z',
        '[ERROR] 14 Dec 04:15:00 Rollover error at 20:15:00Z',
        '[INFO] Timestamp absent',
      ].join('\n'),
    );
  });

  it('CQ-T-045 (CQ-SH-02, FX-15): verifies full en / zh-CN / zh-TW parity and non-misleading terminology across all new Portfolio A/B & Project A/B locale keys', () => {
    const enMap = en as Record<string, string>;
    const cnMap = zhCN as Record<string, string>;
    const twMap = zhTW as Record<string, string>;

    const craftPrefixes = ['pf.brief.', 'pf.cmp.', 'pj.case.', 'pj.dual.'];
    const craftKeys = Object.keys(enMap).filter((k) => craftPrefixes.some((p) => k.startsWith(p)));
    expect(craftKeys.length).toBeGreaterThanOrEqual(40);

    const extractPlaceholders = (s: string) => {
      const out = new Set<string>();
      const walk = (els: MessageFormatElement[]) => {
        for (const el of els) {
          if (el.type === TYPE.literal || el.type === TYPE.pound) continue;
          if ('value' in el && typeof el.value === 'string') out.add(el.value);
          if ('options' in el) for (const o of Object.values(el.options)) walk(o.value);
        }
      };
      walk(parse(s));
      return [...out].sort();
    };

    for (const k of craftKeys) {
      expect(cnMap[k], `Missing zh-CN key: ${k}`).toBeTruthy();
      expect(twMap[k], `Missing zh-TW key: ${k}`).toBeTruthy();
      expect(extractPlaceholders(cnMap[k]), `zh-CN placeholder mismatch on ${k}`).toEqual(extractPlaceholders(enMap[k]));
      expect(extractPlaceholders(twMap[k]), `zh-TW placeholder mismatch on ${k}`).toEqual(extractPlaceholders(enMap[k]));
    }

    // Forbidden misleading terms in CJK craft copy
    for (const k of craftKeys) {
      expect(cnMap[k]).not.toMatch(/线上数据|实时数据|确认同一根因/);
      expect(twMap[k]).not.toMatch(/線上數據|實時數據|確認同一根因/);
    }
  });

  it('CQ-T-051 / CQ-T-055 (CQ-SH-05, CQ-RG-02): verifies zero hardcoded sample run/item IDs or prototype assertions in production source and confirms Overview R6 exclusion', () => {
    const prodFiles = [
      ...collectProdFiles(join(REPO_ROOT, 'bff/src')),
      ...collectProdFiles(join(REPO_ROOT, 'prototype/src')),
    ];
    expect(prodFiles.length).toBeGreaterThan(20);

    const forbiddenLiterals = [
      '597579',
      '597588',
      '23740',
      '23764',
      '23772',
      '23773',
      '23779',
      '23780',
      'expected reconciled delta <= 0.0001, observed 0.0184',
    ];

    const hits: string[] = [];
    for (const file of prodFiles) {
      const content = readFileSync(file, 'utf8');
      for (const lit of forbiddenLiterals) {
        if (content.includes(lit)) {
          hits.push(`${relative(REPO_ROOT, file)} contains "${lit}"`);
        }
      }
    }
    expect(hits).toEqual([]);

    // Confirm OverviewWorkspace.tsx retains existing dual-track trend & diagnostic tray without R6 replacement
    const ovSrc = readFileSync(join(REPO_ROOT, 'prototype/src/project/components/OverviewWorkspace.tsx'), 'utf8');
    expect(ovSrc).toContain('diag-track-tray');
    expect(ovSrc).toContain('buildDiagnosticTrack');
    expect(ovSrc).not.toContain('R6');
  });
});
