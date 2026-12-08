#!/usr/bin/env node
/**
 * Targeted Live Chrome UX Check — rp-portfolio:0.6.0-rc3 (Helm Rev 54)
 * Scope: Stage 2.1 `estimated_item_budget_exceeded` coverage communication ONLY.
 *
 * SECURITY:
 * - Read-only viewer browsing / GET queries only.
 * - Credentials strictly from transient env vars (RP_USER, RP_PASS).
 * - Zero secrets, passwords, JWTs, Bearer tokens, or cookies saved, printed, or screenshotted.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('/Users/nick/node_modules/playwright-core');

const BASE_ORIGIN = process.env.RP_ORIGIN || 'http://rp-2607.localhost:18080';
const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const OUT_DIR = '/Users/nick/Documents/rp-portfolio-discovery/output/find-test-executions-v3/ux-verification/stage2';
const SHOTS_DIR = path.join(OUT_DIR, 'screenshots');

const RP_USER = process.env.RP_USER;
const RP_PASS = process.env.RP_PASS;
if (!RP_USER || !RP_PASS) {
  console.error('ERROR: Missing RP_USER or RP_PASS env vars.');
  process.exit(2);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let _activeToken = '';

function sanitizeString(s) {
  if (typeof s !== 'string') return s;
  let out = s;
  if (_activeToken && _activeToken.length > 12) out = out.split(_activeToken).join('[REDACTED_TOKEN]');
  if (RP_PASS && RP_PASS.length > 3) out = out.split(RP_PASS).join('[REDACTED_PASS]');
  out = out.replace(/Bearer\s+[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+/gi, 'Bearer [REDACTED_JWT]');
  out = out.replace(/eyJ[A-Za-z0-9\-_]{15,}\.[A-Za-z0-9\-_]{15,}\.[A-Za-z0-9\-_]{10,}/g, '[REDACTED_JWT]');
  return out;
}
function sanitizeDeep(v) {
  if (typeof v === 'string') return sanitizeString(v);
  if (Array.isArray(v)) return v.map(sanitizeDeep);
  if (v && typeof v === 'object') {
    const o = {};
    for (const [k, val] of Object.entries(v)) {
      o[k] = /^(authorization|cookie|set-cookie|password|access_token|refresh_token)$/i.test(k) ? '[REDACTED]' : sanitizeDeep(val);
    }
    return o;
  }
  return v;
}

async function obtainViewerToken() {
  const res = await fetch(`${BASE_ORIGIN}/uat/sso/oauth/token`, {
    method: 'POST',
    headers: {
      Authorization: 'Basic ' + Buffer.from('ui:uiman').toString('base64'),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({ grant_type: 'password', username: RP_USER, password: RP_PASS }),
  });
  if (!res.ok) throw new Error(`OAuth HTTP ${res.status}`);
  const j = await res.json();
  _activeToken = j.access_token;
  return j.access_token;
}

async function createAuthCtx(browser, token, { width = 1440, height = 900, locale = 'en', theme = 'light' } = {}) {
  const ctx = await browser.newContext({
    viewport: { width, height },
    locale: locale === 'zh-CN' ? 'zh-CN' : locale === 'zh-TW' ? 'zh-HK' : 'en-GB',
    colorScheme: theme === 'dark' ? 'dark' : 'light',
  });
  await ctx.addInitScript(
    (p) => {
      localStorage.setItem('token', p.tok);
      localStorage.setItem('portfolio.locale', p.locale);
      localStorage.setItem('portfolio.theme', p.theme);
      localStorage.setItem(
        'pj.viewPrefs.v1',
        JSON.stringify({
          tableDensity: 'compact',
          columns: { layer: true, priority: true, duration: true, issue: true },
          signals: { retryBadge: true, durDelta: true },
          showHeatmapValues: false,
        }),
      );
    },
    { tok: JSON.stringify({ type: 'Bearer', value: token }), locale, theme },
  );
  return ctx;
}

const live429Events = [];

async function gotoProject(page, project, mode = 'overview') {
  await page.goto(`${BASE_ORIGIN}/portfolio/#/project/${encodeURIComponent(project)}/${mode}`, {
    waitUntil: 'domcontentloaded',
    timeout: 30000,
  });
  await page.waitForSelector('#pj-global-search', { timeout: 25000 });
  await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
  await sleep(250);
}

async function openModal(page) {
  await page.waitForSelector('[data-testid="pj-open-cross-search-btn"]', { timeout: 15000 });
  await page.click('[data-testid="pj-open-cross-search-btn"]');
  await page.waitForSelector('[data-testid="fte-dialog"]', { timeout: 15000 });
  await sleep(200);
}

async function setStatuses(page, wanted) {
  await page.click('[data-testid="fte-pill-status"]');
  await page.waitForSelector('[data-testid="fte-popover-status"]');
  for (const st of ['FAILED', 'PASSED', 'SKIPPED', 'INTERRUPTED']) {
    const loc = page.locator(`[data-testid="fte-status-${st}"]`);
    if ((await loc.count()) === 0) continue;
    const isOn = (await loc.getAttribute('aria-pressed')) === 'true';
    if (isOn !== wanted.includes(st)) await loc.click();
  }
  await page.keyboard.press('Escape');
  await sleep(80);
}

async function setWindow(page, preset) {
  await page.click('[data-testid="fte-pill-window"]');
  await page.waitForSelector('[data-testid="fte-popover-window"]');
  await page.selectOption('[data-testid="fte-window-select"]', preset);
  await page.keyboard.press('Escape');
  await sleep(80);
}

async function runSearch(page, { maxRetries = 5 } = {}) {
  for (let i = 0; i <= maxRetries; i++) {
    await sleep(300);
    const p = page.waitForResponse((r) => r.url().includes('/executions/search') && r.request().method() === 'GET', { timeout: 30000 });
    await page.click('[data-testid="fte-search-btn"]');
    const res = await p;
    await page.waitForSelector('[data-testid="fte-loading-bar"]', { state: 'detached', timeout: 15000 }).catch(() => {});
    if (res.status() === 429 && i < maxRetries) {
      const ra = parseInt(res.headers()['retry-after'] || '3', 10) || 3;
      live429Events.push({ url: sanitizeString(res.url()), retryAfter: ra, attempt: i + 1 });
      console.log(`    [live-429] Retry-After=${ra}s, waiting ${ra + 1}s...`);
      await sleep((ra + 1) * 1000);
      continue;
    }
    await sleep(250);
    return res;
  }
  throw new Error('Exhausted 429 retries');
}

async function auditContrast(page, selectors) {
  return page.evaluate((sels) => {
    const parse = (s) => {
      const m = s && s.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\s*\)/i);
      return m ? { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] } : null;
    };
    const comp = (fg, bg) => ({ r: fg.r * fg.a + bg.r * (1 - fg.a), g: fg.g * fg.a + bg.g * (1 - fg.a), b: fg.b * fg.a + bg.b * (1 - fg.a), a: 1 });
    const effBg = (el) => {
      const ch = [];
      let cur = el;
      while (cur && cur.nodeType === 1) {
        const c = parse(getComputedStyle(cur).backgroundColor);
        if (c && c.a > 0) ch.unshift(c);
        cur = cur.parentElement;
      }
      let acc = document.documentElement.getAttribute('data-theme') === 'dark' ? { r: 12, g: 18, b: 26, a: 1 } : { r: 255, g: 255, b: 255, a: 1 };
      for (const c of ch) acc = comp(c, acc);
      return acc;
    };
    const lum = ({ r, g, b }) => {
      const x = [r, g, b].map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); });
      return 0.2126 * x[0] + 0.7152 * x[1] + 0.0722 * x[2];
    };
    const cr = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
    return sels.map(({ name, sel }) => {
      const el = document.querySelector(sel);
      if (!el) return { name, found: false };
      const cs = getComputedStyle(el);
      const bg = effBg(el);
      const fg = comp(parse(cs.color), bg);
      const ratio = +cr(fg, bg).toFixed(2);
      return {
        name,
        found: true,
        text: (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 64),
        fg: `rgb(${Math.round(fg.r)},${Math.round(fg.g)},${Math.round(fg.b)})`,
        bg: `rgb(${Math.round(bg.r)},${Math.round(bg.g)},${Math.round(bg.b)})`,
        ratio,
        pass: ratio >= 4.5,
      };
    });
  }, selectors);
}

async function inspectBannerAndUi(page) {
  return page.evaluate(() => {
    const dlg = document.querySelector('[data-testid="fte-dialog"]');
    const banner = document.querySelector('[data-testid="fte-item-budget-banner"]');
    const badge = document.querySelector('[data-testid="fte-coverage-badge"]');
    const capBadge = document.querySelector('[data-testid="fte-partial-cap-badge"]');
    const summary = document.querySelector('[data-testid="fte-summary"]');
    const sc = document.querySelector('[data-testid="fte-table-scroll"]');
    const empty = document.querySelector('[data-testid="fte-empty-nomatch"]');
    const dlgTxt = dlg ? dlg.innerText : '';
    const logTxt = document.querySelector('[data-testid="fte-log-body"]')?.innerText || '';
    const clean = dlgTxt.replace(logTxt, '');
    const rawKeys = [...new Set([...clean.matchAll(/\b(?:search|pj|topbar)\.[a-zA-Z0-9_.-]+\b/g)].map((m) => m[0]))];
    const brokenIcu = [...new Set([...clean.matchAll(/\{[a-zA-Z0-9_]+\}/g)].map((m) => m[0]))];
    const jargonHits = ['estimated_item_budget_exceeded', 'truncationReasons', 'launch_cap_exceeded', 'path_d_bounded', 'maxEstimatedItems']
      .filter((j) => clean.includes(j) || (badge?.getAttribute('title') || '').includes(j));
    return {
      viewport: { w: window.innerWidth, h: window.innerHeight },
      htmlLang: document.documentElement.lang,
      theme: document.documentElement.getAttribute('data-theme') || 'light',
      docOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      tableOverflow: sc ? sc.scrollWidth - sc.clientWidth : 0,
      bannerPresent: Boolean(banner),
      bannerCls: banner?.className || null,
      bannerText: banner?.innerText?.replace(/\s+/g, ' ').trim() || null,
      bannerOverflowX: banner ? banner.scrollWidth - banner.clientWidth : null,
      bannerH: banner ? Math.round(banner.getBoundingClientRect().height) : null,
      summaryText: summary?.textContent?.trim() || null,
      summaryTitle: summary?.getAttribute('title') || null,
      covBadgeText: badge?.textContent?.trim() || null,
      covBadgeCls: badge?.className || null,
      covBadgeTitle: badge?.getAttribute('title') || null,
      capBadgeText: capBadge?.textContent?.trim() || null,
      emptyText: empty?.innerText?.replace(/\s+/g, ' ').trim() || null,
      rowsCount: document.querySelectorAll('[data-testid="fte-results-table"] tbody tr[data-testid^="fte-row-"]').length,
      rawKeys,
      brokenIcu,
      hasObj: clean.includes('[object Object]'),
      jargonHits,
    };
  });
}

const out = {
  meta: {
    release: 'rp-portfolio:0.6.0-rc3',
    helmRev: 54,
    pod: 'rp-portfolio-6c7f4bf6fd-sdqdm',
    searchMaxLaunches: 50,
    searchMaxEstimatedItems: 8000,
    scope: 'Stage 2.1 estimated_item_budget_exceeded coverage communication ONLY',
    timestamp: new Date().toISOString(),
    nodeVersion: process.version,
    chromeVersion: null,
    secretsPersisted: false,
    readOnly: true,
  },
  denseProject: {},
  normalProject: {},
  screenshots: [],
};

async function snap(page, name) {
  await page.screenshot({ path: path.join(SHOTS_DIR, name) });
  out.screenshots.push(name);
  console.log(`  [shot] ${name}`);
}

async function main() {
  const token = await obtainViewerToken();
  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ['--no-proxy-server', '--disable-gpu', '--no-first-run'],
  });
  out.meta.chromeVersion = browser.version();
  console.log('Chrome:', browser.version());

  try {
    // -------------------------------------------------------------------------
    // 1A. qi-fte-dense-poc: en-GB Light (1440x900 + 1280x720) + detail + 0-match
    // -------------------------------------------------------------------------
    console.log('\n=== 1A. qi-fte-dense-poc (en-GB Light, 1440 & 1280, Detail, 0-Match) ===');
    {
      const ctx = await createAuthCtx(browser, token, { width: 1440, height: 900, locale: 'en', theme: 'light' });
      const page = await ctx.newPage();
      const consoleErrors = [];
      const pageErrors = [];
      page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(sanitizeString(m.text())); });
      page.on('pageerror', (e) => pageErrors.push(e.message));

      await gotoProject(page, 'qi-fte-dense-poc', 'overview');
      await openModal(page);
      await setStatuses(page, ['FAILED']);
      await setWindow(page, '90d');
      const res = await runSearch(page);
      const json = await res.json();
      await page.waitForSelector('[data-testid="fte-results-table"] tbody tr[data-testid^="fte-row-"]', { timeout: 15000 });
      await sleep(200);

      const ui1440 = await inspectBannerAndUi(page);
      const contrastLight = await auditContrast(page, [
        { name: 'item_budget_banner_light', sel: '[data-testid="fte-item-budget-banner"]' },
        { name: 'bounded_badge_light', sel: '[data-testid="fte-coverage-badge"]' },
      ]);
      await snap(page, 'rc3_dense_item_budget_1440.png');

      // Check 1280x720 overflow & layout on same view
      await page.setViewportSize({ width: 1280, height: 720 });
      await sleep(220);
      const ui1280 = await inspectBannerAndUi(page);
      await page.setViewportSize({ width: 1440, height: 900 });
      await sleep(180);

      // Open 1 real dense execution detail (mode=search_preview) -> verify UX-POLISH-01 & Back
      const evP = page.waitForResponse((r) => r.url().includes('/evidence'));
      await page.locator('[data-testid="fte-results-table"] tbody tr[data-testid^="fte-row-"] button[data-testid^="fte-row-link-"]').first().click();
      const evRes = await evP;
      await sleep(250);
      const detailCheck = await page.evaluate(() => {
        const measures = [...document.querySelectorAll('.fte-insp-measure')].map((e) => Math.round(e.getBoundingClientRect().width));
        return {
          open: Boolean(document.querySelector('[data-testid="fte-inspector"]')),
          title: document.querySelector('[data-testid="fte-inspector-title"]')?.textContent?.trim(),
          density: document.querySelector('[data-evidence-density]')?.getAttribute('data-evidence-density'),
          maxMeasureW: measures.length ? Math.max(...measures) : null,
          bannerStillVisibleInSplit: Boolean(document.querySelector('[data-testid="fte-item-budget-banner"]')),
          docOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        };
      });
      detailCheck.evStatus = evRes.status();
      await page.click('[data-testid="fte-back-to-results"]');
      await page.waitForSelector('[data-testid="fte-results-table"]', { timeout: 10000 });
      await sleep(150);
      detailCheck.backRestoredBrowse = (await page.locator('[data-testid="fte-results-table"] tbody tr[data-testid^="fte-row-"]').count()) > 0;

      // 0-match query on qi-fte-dense-poc!
      await page.fill('[data-testid="fte-query-input"]', 'zzznomatch999');
      const nmRes = await runSearch(page);
      const nmJson = await nmRes.json();
      await page.waitForSelector('[data-testid="fte-empty-nomatch"]', { timeout: 10000 });
      await sleep(200);
      const nmUi = await inspectBannerAndUi(page);
      const nmContrast = await auditContrast(page, [
        { name: '0match_item_budget_banner_light', sel: '[data-testid="fte-item-budget-banner"]' },
        { name: '0match_cap_badge_light', sel: '[data-testid="fte-coverage-badge"], [data-testid="fte-partial-cap-badge"]' },
      ]);
      await snap(page, 'rc3_dense_0match_budget_1440.png');

      out.denseProject.enLight = {
        backendCoverage: json.coverage,
        backendAccuracy: json.pagination?.totalAccuracy,
        ui1440,
        ui1280: { docOverflow: ui1280.docOverflow, tableOverflow: ui1280.tableOverflow, bannerPresent: ui1280.bannerPresent, bannerOverflowX: ui1280.bannerOverflowX, bannerH: ui1280.bannerH },
        contrastLight,
        detailCheck,
        zeroMatch: { backendCoverage: nmJson.coverage, ui: nmUi, contrast: nmContrast },
        consoleErrors,
        pageErrors,
      };
      console.log('  en-GB Light:', JSON.stringify({
        reasons: json.coverage?.truncationReasons,
        cov: `${json.coverage?.coveredLaunchCount}/${json.coverage?.candidateLaunchCount}`,
        estItems: `${json.coverage?.estimatedItemsCovered}/${json.coverage?.maxEstimatedItems}`,
        banner: ui1440.bannerText,
        badge: `${ui1440.covBadgeText} | title=${ui1440.covBadgeTitle}`,
        lightCR: contrastLight.map((c) => `${c.name}:${c.ratio}`),
        ovf1440: `${ui1440.docOverflow}/${ui1440.tableOverflow}`,
        ovf1280: `${ui1280.docOverflow}/${ui1280.tableOverflow}`,
        detailOk: detailCheck.open && detailCheck.backRestoredBrowse && detailCheck.evStatus === 200,
        nmSummary: nmUi.summaryText,
        nmBanner: nmUi.bannerPresent,
        errs: consoleErrors.length + pageErrors.length,
      }));
      await ctx.close();
    }

    // -------------------------------------------------------------------------
    // 1B. qi-fte-dense-poc: zh-CN (Light + Dark) at 1440 & 1280
    // -------------------------------------------------------------------------
    console.log('\n=== 1B. qi-fte-dense-poc (zh-CN Light & Dark) ===');
    {
      const ctx = await createAuthCtx(browser, token, { width: 1440, height: 900, locale: 'zh-CN', theme: 'light' });
      const page = await ctx.newPage();
      await gotoProject(page, 'qi-fte-dense-poc', 'overview');
      await openModal(page);
      await setStatuses(page, ['FAILED']);
      await setWindow(page, '90d');
      await runSearch(page);
      await page.waitForSelector('[data-testid="fte-results-table"] tbody tr[data-testid^="fte-row-"]', { timeout: 15000 });
      await sleep(180);
      const zhCnLight = await inspectBannerAndUi(page);
      const zhCnLightCR = await auditContrast(page, [
        { name: 'zhCN_banner_light', sel: '[data-testid="fte-item-budget-banner"]' },
        { name: 'zhCN_badge_light', sel: '[data-testid="fte-coverage-badge"]' },
      ]);
      await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
      await sleep(120);
      const zhCnDarkCR = await auditContrast(page, [
        { name: 'zhCN_banner_dark', sel: '[data-testid="fte-item-budget-banner"]' },
        { name: 'zhCN_badge_dark', sel: '[data-testid="fte-coverage-badge"]' },
      ]);
      await page.setViewportSize({ width: 1280, height: 720 });
      await sleep(180);
      const zhCn1280 = await inspectBannerAndUi(page);
      out.denseProject.zhCN = {
        ui1440: zhCnLight,
        ui1280Ovf: { doc: zhCn1280.docOverflow, table: zhCn1280.tableOverflow, bannerX: zhCn1280.bannerOverflowX },
        contrastLight: zhCnLightCR,
        contrastDark: zhCnDarkCR,
      };
      console.log('  zh-CN:', JSON.stringify({
        banner: zhCnLight.bannerText,
        badge: `${zhCnLight.covBadgeText} | ${zhCnLight.covBadgeTitle}`,
        lightCR: zhCnLightCR.map((c) => c.ratio),
        darkCR: zhCnDarkCR.map((c) => c.ratio),
        rawKeys: zhCnLight.rawKeys.length,
        jargon: zhCnLight.jargonHits.length,
      }));
      await ctx.close();
    }

    // -------------------------------------------------------------------------
    // 1C. qi-fte-dense-poc: zh-TW (zh-HK) Dark (1440 & 1280) + Light contrast
    // -------------------------------------------------------------------------
    console.log('\n=== 1C. qi-fte-dense-poc (zh-TW / zh-HK Dark) ===');
    {
      const ctx = await createAuthCtx(browser, token, { width: 1440, height: 900, locale: 'zh-TW', theme: 'dark' });
      const page = await ctx.newPage();
      const consoleErrors = [];
      const pageErrors = [];
      page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(sanitizeString(m.text())); });
      page.on('pageerror', (e) => pageErrors.push(e.message));

      await gotoProject(page, 'qi-fte-dense-poc', 'overview');
      await openModal(page);
      await setStatuses(page, ['FAILED']);
      await setWindow(page, '90d');
      await runSearch(page);
      await page.waitForSelector('[data-testid="fte-results-table"] tbody tr[data-testid^="fte-row-"]', { timeout: 15000 });
      await sleep(200);

      const ui1440 = await inspectBannerAndUi(page);
      const contrastDark = await auditContrast(page, [
        { name: 'item_budget_banner_dark', sel: '[data-testid="fte-item-budget-banner"]' },
        { name: 'bounded_badge_dark', sel: '[data-testid="fte-coverage-badge"]' },
      ]);
      await snap(page, 'rc3_dense_item_budget_dark_zhTW_1440.png');

      await page.setViewportSize({ width: 1280, height: 720 });
      await sleep(200);
      const ui1280 = await inspectBannerAndUi(page);

      out.denseProject.zhTWDark = {
        ui1440,
        ui1280: { docOverflow: ui1280.docOverflow, tableOverflow: ui1280.tableOverflow, bannerPresent: ui1280.bannerPresent, bannerOverflowX: ui1280.bannerOverflowX, bannerH: ui1280.bannerH },
        contrastDark,
        consoleErrors,
        pageErrors,
      };
      console.log('  zh-TW Dark:', JSON.stringify({
        banner: ui1440.bannerText,
        badge: `${ui1440.covBadgeText} | ${ui1440.covBadgeTitle}`,
        darkCR: contrastDark.map((c) => `${c.name}:${c.ratio}`),
        ovf1440: `${ui1440.docOverflow}/${ui1440.tableOverflow}`,
        ovf1280: `${ui1280.docOverflow}/${ui1280.tableOverflow}`,
        rawKeys: ui1440.rawKeys.length,
        jargon: ui1440.jargonHits.length,
        errs: consoleErrors.length + pageErrors.length,
      }));
      await ctx.close();
    }

    // -------------------------------------------------------------------------
    // 2. Normal Project (qi-fte-poc: 50 x 80 = 4,000 <= 8,000 -> NO item-budget banner!)
    // -------------------------------------------------------------------------
    console.log('\n=== 2. Normal Project (qi-fte-poc: 50x80=4,000 <= 8,000) ===');
    {
      const ctx = await createAuthCtx(browser, token, { width: 1440, height: 900, locale: 'en', theme: 'light' });
      const page = await ctx.newPage();
      const consoleErrors = [];
      const pageErrors = [];
      page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(sanitizeString(m.text())); });
      page.on('pageerror', (e) => pageErrors.push(e.message));

      await gotoProject(page, 'qi-fte-poc', 'overview');
      await openModal(page);
      await setStatuses(page, ['FAILED']);
      await setWindow(page, '90d');
      const res = await runSearch(page);
      const json = await res.json();
      await page.waitForSelector('[data-testid="fte-results-table"] tbody tr[data-testid^="fte-row-"]', { timeout: 15000 });
      await sleep(200);

      const ui = await inspectBannerAndUi(page);
      const bannerDomCount = await page.locator('[data-testid="fte-item-budget-banner"]').count();
      out.normalProject.qiftePoc = {
        backendCoverage: json.coverage,
        bannerDomCount,
        summaryText: ui.summaryText,
        covBadgeText: ui.covBadgeText,
        covBadgeTitle: ui.covBadgeTitle,
        docOverflow: ui.docOverflow,
        tableOverflow: ui.tableOverflow,
        consoleErrors,
        pageErrors,
      };
      console.log('  qi-fte-poc:', JSON.stringify({
        reasons: json.coverage?.truncationReasons,
        cov: `${json.coverage?.coveredLaunchCount}/${json.coverage?.candidateLaunchCount}`,
        bannerDomCount,
        summary: ui.summaryText,
        badgeTitle: ui.covBadgeTitle,
        errs: consoleErrors.length + pageErrors.length,
      }));
      await ctx.close();
    }
  } finally {
    await browser.close();
  }

  out.meta.live429EventsObserved = live429Events;
  const sanitized = sanitizeDeep(out);
  const str = JSON.stringify(sanitized, null, 2);
  if ((_activeToken && str.includes(_activeToken)) || (RP_PASS && str.includes(RP_PASS))) {
    throw new Error('SECURITY ABORT: unsanitized secret detected!');
  }
  const rc3Path = path.join(OUT_DIR, 'metrics-stage2-rc3.json');
  fs.writeFileSync(rc3Path, str, 'utf8');
  console.log('\nWROTE:', rc3Path, 'shots:', sanitized.screenshots.length);
}

main().catch((e) => {
  console.error('FATAL:', sanitizeString(e?.stack || e?.message || String(e)));
  process.exit(1);
});
