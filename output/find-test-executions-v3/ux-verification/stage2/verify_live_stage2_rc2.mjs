#!/usr/bin/env node
/**
 * Focused Independent Re-Verification Script — rp-portfolio:0.6.0-rc2 (Helm Rev 26)
 * Verifies fixes for ALL 8 defects DEF-S2-001..008 + core regression spot-checks.
 *
 * SECURITY:
 * - Read-only viewer browsing / GET queries only.
 * - Credentials read strictly from transient env vars (RP_USER, RP_PASS).
 * - Zero passwords, JWTs, Bearer tokens, or cookies saved, printed, or screenshotted.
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

async function clickSearchRetry(page, { maxRetries = 5, viaEnter = false } = {}) {
  for (let i = 0; i <= maxRetries; i++) {
    await sleep(300);
    const p = page.waitForResponse((r) => r.url().includes('/executions/search') && r.request().method() === 'GET', { timeout: 25000 });
    if (viaEnter && i === 0) await page.press('[data-testid="fte-query-input"]', 'Enter');
    else await page.click('[data-testid="fte-search-btn"]');
    const res = await p;
    await page.waitForSelector('[data-testid="fte-loading-bar"]', { state: 'detached', timeout: 15000 }).catch(() => {});
    if (res.status() === 429 && i < maxRetries) {
      const ra = parseInt(res.headers()['retry-after'] || '3', 10) || 3;
      live429Events.push({ url: sanitizeString(res.url()), retryAfter: ra, attempt: i + 1 });
      console.log(`    [live-429] Retry-After=${ra}s, waiting ${ra + 1}s...`);
      await sleep((ra + 1) * 1000);
      continue;
    }
    await sleep(220);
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
      const fgRaw = parse(cs.color);
      const fg = comp(fgRaw, bg);
      const ratio = +cr(fg, bg).toFixed(2);
      return {
        name,
        found: true,
        text: (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 36),
        fg: `rgb(${Math.round(fg.r)},${Math.round(fg.g)},${Math.round(fg.b)})`,
        bg: `rgb(${Math.round(bg.r)},${Math.round(bg.g)},${Math.round(bg.b)})`,
        ratio,
        pass: ratio >= 4.5,
      };
    });
  }, selectors);
}

async function checkI18nClean(page) {
  return page.evaluate(() => {
    const dlg = document.querySelector('[data-testid="fte-dialog"]');
    const txt = dlg ? dlg.innerText : '';
    const logTxt = document.querySelector('[data-testid="fte-log-body"]')?.innerText || '';
    const clean = txt.replace(logTxt, '');
    const rawKeys = [...new Set([...clean.matchAll(/\b(?:search|pj|topbar)\.[a-zA-Z0-9_.-]+\b/g)].map((m) => m[0]))];
    const brokenIcu = [...new Set([...clean.matchAll(/\{[a-zA-Z0-9_]+\}/g)].map((m) => m[0]))];
    return { lang: document.documentElement.lang, rawKeys, brokenIcu, hasObj: clean.includes('[object Object]') };
  });
}

const out = {
  meta: {
    release: 'rp-portfolio:0.6.0-rc2',
    helmRev: 26,
    pod: 'rp-portfolio-c6c4f8998-29cxt',
    searchMaxLaunches: 50,
    abortDrainHoldHeavyMs: 8000,
    timestamp: new Date().toISOString(),
    nodeVersion: process.version,
    chromeVersion: null,
    hostTimezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    secretsPersisted: false,
    readOnly: true,
  },
  defects: {},
  regressionSpotChecks: {},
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
  console.log('Chrome:', browser.version(), 'TZ:', out.meta.hostTimezone);

  try {
    // =========================================================================
    // 1. DEF-S2-001 (P0): Live Embedded ReportPortal 5.15.6 Sandboxed Iframe
    // =========================================================================
    console.log('\n=== 1. DEF-S2-001: Live Embedded RP 5.15.6 Iframe ===');
    {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, locale: 'en-GB' });
      const page = await ctx.newPage();
      const blockedErrors = [];
      const pageErrors = [];
      page.on('console', (m) => {
        if (/Blocked form submission/i.test(m.text())) blockedErrors.push(m.text());
      });
      page.on('pageerror', (e) => pageErrors.push(e.message));

      // Standard RP login (NEVER screenshotted!)
      await page.goto(`${BASE_ORIGIN}/ui/#login`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('input[name="login"], input[type="text"]', { timeout: 15000 });
      await page.fill('input[name="login"], input[type="text"]', RP_USER);
      await page.fill('input[name="password"], input[type="password"]', RP_PASS);
      await page.click('button[type="submit"]');
      await page.waitForFunction(() => !location.hash.includes('login'), { timeout: 15000 });
      await sleep(800);

      await page.goto(`${BASE_ORIGIN}/ui/#qi-fte-poc/plugin/project-quality`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('iframe', { timeout: 15000 });
      await sleep(2200);

      const iframeMeta = await page.evaluate(() => {
        const ifr = document.querySelector('iframe');
        const r = ifr.getBoundingClientRect();
        return {
          src: ifr.src,
          sandbox: ifr.getAttribute('sandbox'),
          hasAllowForms: (ifr.getAttribute('sandbox') || '').includes('allow-forms'),
          w: Math.round(r.width),
          h: Math.round(r.height),
          sidebarW: Math.round(document.querySelector('[class*="sidebar"]')?.getBoundingClientRect().width || 0),
        };
      });

      const frame = page.frames().find((f) => f.url().includes('/portfolio/'));
      await frame.waitForSelector('[data-testid="pj-open-cross-search-btn"]', { timeout: 15000 });
      await frame.click('[data-testid="pj-open-cross-search-btn"]');
      await frame.waitForSelector('[data-testid="fte-dialog"]', { timeout: 10000 });
      await sleep(200);

      const modalFormCheck = await frame.evaluate(() => ({
        formCount: document.querySelectorAll('[data-testid="fte-dialog"] form').length,
        submitBtnCount: document.querySelectorAll('[data-testid="fte-dialog"] [type="submit"]').length,
        searchRoleCount: document.querySelectorAll('[data-testid="fte-dialog"] [role="search"]').length,
        searchBtnType: document.querySelector('[data-testid="fte-search-btn"]')?.getAttribute('type'),
        canvasW: Math.round(document.querySelector('[data-testid="fte-canvas"]')?.getBoundingClientRect().width || 0),
      }));

      // (a) Press Enter inside fte-query-input inside sandboxed iframe!
      await frame.click('[data-testid="fte-pill-status"]');
      await frame.click('[data-testid="fte-status-FAILED"]');
      await frame.click('[data-testid="fte-pill-window"]');
      await frame.selectOption('[data-testid="fte-window-select"]', '90d');
      await frame.click('[data-testid="fte-pill-window"]');
      await frame.fill('[data-testid="fte-query-input"]', 'circuit');
      await sleep(250);
      let enterStatus = null;
      for (let i = 0; i < 4; i++) {
        const p = page.waitForResponse((r) => r.url().includes('/executions/search'), { timeout: 20000 });
        await frame.press('[data-testid="fte-query-input"]', 'Enter');
        const r = await p;
        enterStatus = r.status();
        if (enterStatus === 429) { await sleep(4000); continue; }
        break;
      }
      await frame.waitForSelector('[data-testid="fte-results-table"] tbody tr[data-testid^="fte-row-"]', { timeout: 15000 });
      const rowsAfterEnter = await frame.locator('[data-testid="fte-results-table"] tbody tr[data-testid^="fte-row-"]').count();
      const summaryAfterEnter = (await frame.locator('[data-testid="fte-summary"]').textContent())?.trim();

      // (b) Edit criteria & click primary Search button (type="button") inside sandboxed iframe!
      await frame.fill('[data-testid="fte-query-input"]', 'novation');
      await sleep(300);
      let clickStatus = null;
      let clickCov = null;
      for (let i = 0; i < 4; i++) {
        const p = page.waitForResponse((r) => r.url().includes('/executions/search'), { timeout: 20000 });
        await frame.click('[data-testid="fte-search-btn"]');
        const r = await p;
        clickStatus = r.status();
        if (clickStatus === 429) { await sleep(4000); continue; }
        const j = await r.json().catch(() => null);
        clickCov = j ? { covered: j.coverage?.coveredLaunchCount, candidates: j.coverage?.candidateLaunchCount, maxCap: j.coverage?.maxLaunchCap } : null;
        break;
      }
      await frame.waitForSelector('[data-testid="fte-results-table"] tbody tr[data-testid^="fte-row-"]', { timeout: 15000 });
      await sleep(250);
      const rowsAfterClick = await frame.locator('[data-testid="fte-results-table"] tbody tr[data-testid^="fte-row-"]').count();
      const summaryAfterClick = (await frame.locator('[data-testid="fte-summary"]').textContent())?.trim();
      await snap(page, 'rc2_rp_iframe_search_1280.png');

      // (c) Verify Shift+Enter + Esc inside iframe
      await page.keyboard.press('Escape');
      await sleep(150);
      const closedByEsc = (await frame.locator('[data-testid="fte-dialog"]').count()) === 0;
      await frame.focus('#pj-global-search');
      await page.keyboard.press('Shift+Enter');
      await sleep(200);
      const reopenedShiftEnter = (await frame.locator('[data-testid="fte-dialog"]').count()) === 1;

      out.defects['DEF-S2-001'] = {
        status: blockedErrors.length === 0 && modalFormCheck.formCount === 0 && modalFormCheck.submitBtnCount === 0 && enterStatus === 200 && rowsAfterEnter > 0 && clickStatus === 200 && rowsAfterClick > 0 ? 'VERIFIED_FIXED' : 'FAIL',
        iframeMeta,
        modalFormCheck,
        enterSubmit: { httpStatus: enterStatus, rows: rowsAfterEnter, summary: summaryAfterEnter },
        buttonClickSubmit: { httpStatus: clickStatus, rows: rowsAfterClick, summary: summaryAfterClick, coverage: clickCov },
        shortcuts: { closedByEsc, reopenedShiftEnter },
        blockedFormErrors: blockedErrors,
        pageErrors,
      };
      console.log('  DEF-S2-001:', out.defects['DEF-S2-001'].status, JSON.stringify({ enterRows: rowsAfterEnter, clickRows: rowsAfterClick, blocked: blockedErrors.length, forms: modalFormCheck.formCount, maxCap: clickCov?.maxCap }));
      await ctx.close();
    }

    // =========================================================================
    // 2–6. Standalone Checks (DEF-S2-002 .. DEF-S2-008) on qi-fte-poc
    // =========================================================================
    {
      const ctx = await createAuthCtx(browser, token, { width: 1440, height: 900 });
      const page = await ctx.newPage();
      const consoleErrors = [];
      const pageErrors = [];
      const allow429OrAbort = { on: false };
      page.on('console', (m) => {
        if (m.type() === 'error') {
          const t = sanitizeString(m.text());
          if (allow429OrAbort.on && /(429|Too Many Requests)/i.test(t)) return;
          consoleErrors.push(t);
        }
      });
      page.on('pageerror', (e) => pageErrors.push(e.message));

      await gotoProject(page, 'qi-fte-poc', 'overview');
      await openModal(page);

      // --- 2. DEF-S2-002 (P1): Header Cancel Abort (empty + non-empty) ---
      console.log('\n=== 2. DEF-S2-002: Header Cancel Abort ===');
      let interceptedReqs = 0;
      const pendingResolvers = [];
      const holdHandler = async (route) => {
        interceptedReqs++;
        await new Promise((res) => {
          const done = () => { route.abort('aborted').catch(() => {}); res(); };
          pendingResolvers.push(done);
          setTimeout(done, 8000);
        });
      };
      await page.route('**/executions/search**', holdHandler);
      await setStatuses(page, ['FAILED']);
      await setWindow(page, '30d');
      await page.fill('[data-testid="fte-query-input"]', 'cancel_empty_probe');

      // (a) Empty initial screen
      await page.click('[data-testid="fte-search-btn"]');
      await page.waitForSelector('[data-testid="fte-cancel-btn"]', { timeout: 5000 });
      await sleep(120);
      const reqsBeforeCancelEmpty = interceptedReqs;
      await page.click('[data-testid="fte-cancel-btn"]');
      await sleep(350);
      const cancelEmpty = await page.evaluate(() => ({
        cancelBtnCount: document.querySelectorAll('[data-testid="fte-cancel-btn"]').length,
        searchBtnCount: document.querySelectorAll('[data-testid="fte-search-btn"]').length,
        loadingBar: Boolean(document.querySelector('[data-testid="fte-loading-bar"]')),
        banner: document.querySelector('[data-testid="fte-banner-cancelled"], [data-testid^="fte-banner-"]')?.innerText?.replace(/\s+/g, ' ').replace(/\s*×$/, '').trim() || null,
      }));
      cancelEmpty.reqsBefore = reqsBeforeCancelEmpty;
      cancelEmpty.reqsAfter = interceptedReqs;
      cancelEmpty.noDuplicateSubmit = interceptedReqs === reqsBeforeCancelEmpty;
      cancelEmpty.noMisleadingPrevText = !/previous results/i.test(cancelEmpty.banner || '');
      for (const fn of pendingResolvers.splice(0)) fn();
      await page.unroute('**/executions/search**', holdHandler);

      // Load real 50 rows first for (b) non-empty cancel + DEF-S2-007a 429 tests
      await page.fill('[data-testid="fte-query-input"]', '');
      // --- 6b (part 1). DEF-S2-007a: 429 on EMPTY initial state first! ---
      console.log('\n=== 6b(i). DEF-S2-007a: 429 Copy on Empty State ===');
      allow429OrAbort.on = true;
      const busy3Handler = (route) =>
        route.fulfill({
          status: 429,
          headers: { 'Retry-After': '2' },
          contentType: 'application/json',
          body: JSON.stringify({ schemaVersion: '3.0', error: 'search_busy', httpStatus: 429, retryable: true, retryAfterSeconds: 2, message: 'Busy' }),
        });
      await page.route('**/executions/search**', busy3Handler);
      await page.click('[data-testid="fte-search-btn"]');
      await sleep(250);
      const busyEmptyCountdown = (await page.locator('[data-testid^="fte-banner-"]').innerText()).replace(/\s+/g, ' ').trim();
      await snap(page, 'rc2_429_empty_1440.png');
      await sleep(2200);
      const busyEmptyReady = (await page.locator('[data-testid^="fte-banner-"]').innerText()).replace(/\s+/g, ' ').trim();
      await page.unroute('**/executions/search**', busy3Handler);
      allow429OrAbort.on = false;

      // Now execute real search (FAILED, 90d, 50/page)
      await setWindow(page, '90d');
      const exactResp = await clickSearchRetry(page);
      const exactJson = await exactResp.json();
      await page.waitForSelector('[data-testid="fte-results-table"] tbody tr[data-testid^="fte-row-"]');
      const baseRowCount = await page.locator('[data-testid="fte-results-table"] tbody tr[data-testid^="fte-row-"]').count();

      // Check DEF-S2-006a: Browse exact_within_bounds single non-duplicated badge!
      const browseExactSummary = await page.evaluate(() => ({
        summary: document.querySelector('[data-testid="fte-summary"]')?.textContent?.trim() || '',
        covBadge: document.querySelector('[data-testid="fte-coverage-badge"]')?.textContent?.trim() || '',
        covClass: document.querySelector('[data-testid="fte-coverage-badge"]')?.className || '',
        capBadge: document.querySelector('[data-testid="fte-partial-cap-badge"]')?.textContent?.trim() || null,
      }));
      browseExactSummary.backendCov = {
        covered: exactJson.coverage?.coveredLaunchCount,
        candidates: exactJson.coverage?.candidateLaunchCount,
        maxCap: exactJson.coverage?.maxLaunchCap,
        accuracy: exactJson.pagination?.totalAccuracy,
      };

      // (b) Header Cancel on NON-EMPTY 50-row state!
      interceptedReqs = 0;
      await page.route('**/executions/search**', holdHandler);
      await page.fill('[data-testid="fte-query-input"]', 'cancel_nonempty_probe');
      await page.click('[data-testid="fte-search-btn"]');
      await page.waitForSelector('[data-testid="fte-cancel-btn"]', { timeout: 5000 });
      await sleep(120);
      const reqsBeforeCancelNonEmpty = interceptedReqs;
      await page.click('[data-testid="fte-cancel-btn"]');
      await sleep(350);
      const cancelNonEmpty = await page.evaluate(() => ({
        cancelBtnCount: document.querySelectorAll('[data-testid="fte-cancel-btn"]').length,
        searchBtnCount: document.querySelectorAll('[data-testid="fte-search-btn"]').length,
        loadingBar: Boolean(document.querySelector('[data-testid="fte-loading-bar"]')),
        rowsPreserved: document.querySelectorAll('[data-testid="fte-results-table"] tbody tr[data-testid^="fte-row-"]').length,
        banner: document.querySelector('[data-testid="fte-banner-cancelled"], [data-testid^="fte-banner-"]')?.innerText?.replace(/\s+/g, ' ').replace(/\s*×$/, '').trim() || null,
      }));
      cancelNonEmpty.reqsBefore = reqsBeforeCancelNonEmpty;
      cancelNonEmpty.reqsAfter = interceptedReqs;
      cancelNonEmpty.noDuplicateSubmit = interceptedReqs === reqsBeforeCancelNonEmpty;
      for (const fn of pendingResolvers.splice(0)) fn();
      await page.unroute('**/executions/search**', holdHandler);
      await page.fill('[data-testid="fte-query-input"]', '');

      out.defects['DEF-S2-002'] = {
        status: cancelEmpty.noDuplicateSubmit && cancelEmpty.cancelBtnCount === 0 && !cancelEmpty.loadingBar && cancelEmpty.noMisleadingPrevText && cancelNonEmpty.noDuplicateSubmit && cancelNonEmpty.cancelBtnCount === 0 && !cancelNonEmpty.loadingBar && cancelNonEmpty.rowsPreserved === baseRowCount ? 'VERIFIED_FIXED' : 'FAIL',
        cancelEmpty,
        cancelNonEmpty,
      };
      console.log('  DEF-S2-002:', out.defects['DEF-S2-002'].status, JSON.stringify({ emptyBanner: cancelEmpty.banner, emptyReqs: `${cancelEmpty.reqsBefore}->${cancelEmpty.reqsAfter}`, nonEmptyBanner: cancelNonEmpty.banner, nonEmptyRows: cancelNonEmpty.rowsPreserved }));

      // --- 6b (part 2). DEF-S2-007a: 429 on NON-EMPTY state ---
      allow429OrAbort.on = true;
      await page.route('**/executions/search**', busy3Handler);
      await page.click('[data-testid="fte-search-btn"]');
      await sleep(250);
      const busyNonEmptyCountdown = (await page.locator('[data-testid^="fte-banner-"]').innerText()).replace(/\s+/g, ' ').trim();
      const rowsKeptOn429 = await page.locator('[data-testid="fte-results-table"] tbody tr[data-testid^="fte-row-"]').count();
      await sleep(2200);
      const busyNonEmptyReady = (await page.locator('[data-testid^="fte-banner-"]').innerText()).replace(/\s+/g, ' ').trim();
      await page.unroute('**/executions/search**', busy3Handler);
      allow429OrAbort.on = false;

      // --- 5. DEF-S2-005 (P2): Local Log Timestamps + 6c. DEF-S2-008 (P3): Expand Short-Log Height ---
      console.log('\n=== 5 & 6c. DEF-S2-005 (Local Log TS) & DEF-S2-008 (Expand Short Log) ===');
      const evP = page.waitForResponse((r) => r.url().includes('/evidence'));
      await page.locator('[data-testid="fte-results-table"] tbody tr[data-testid^="fte-row-"] button[data-testid^="fte-row-link-"]').first().click();
      const evRes = await evP;
      const evJson = await evRes.json();
      await sleep(250);
      const rawLogIso = evJson?.logs?.[0]?.time || null;
      const expectedLocalHms = rawLogIso
        ? new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(new Date(rawLogIso))
        : null;
      const qifteLogTs = await page.evaluate(() => {
        const tsEl = document.querySelector('.fte-log-ts');
        const ribbon = document.querySelector('.fte-insp-ribbon, .fte-status-ribbon, .fte-insp-status-bar');
        const metaLine = document.querySelector('.fte-insp-kicker, .fte-insp-launchline, .fte-insp-eyebrow');
        return {
          headerLine: document.querySelector('[data-testid="fte-inspector-scroll"]')?.innerText?.split('\n')?.[0] || '',
          tsText: tsEl?.textContent?.trim() || null,
          tsTitle: tsEl?.getAttribute('title') || null,
          ribbonText: ribbon?.innerText?.replace(/\s+/g, ' ').trim() || null,
          density: document.querySelector('[data-evidence-density]')?.getAttribute('data-evidence-density'),
        };
      });
      await snap(page, 'rc2_local_log_ts_1440.png');

      // Expand on this 1-line log (DEF-S2-008)
      await page.click('[data-testid="fte-mode-expand"]');
      await sleep(220);
      const expandShortLog = await page.evaluate(() => {
        const body = document.querySelector('[data-testid="fte-log-body"]');
        const card = body?.closest('.fte-log-card');
        const singleAttemptEl = [...document.querySelectorAll('[data-testid="fte-inspector"] span, [data-testid="fte-inspector"] div')]
          .find((e) => e.children.length === 0 && /Single attempt/i.test(e.textContent || ''));
        const durEl = singleAttemptEl?.previousElementSibling;
        return {
          layoutMode: document.querySelector('[data-testid="fte-dialog"]')?.getAttribute('data-layout-mode'),
          density: document.querySelector('[data-evidence-density]')?.getAttribute('data-evidence-density'),
          logBodyH: body ? Math.round(body.getBoundingClientRect().height) : null,
          logBodyMinH: body ? getComputedStyle(body).minHeight : null,
          logCardH: card ? Math.round(card.getBoundingClientRect().height) : null,
          singleAttemptText: singleAttemptEl?.textContent || null,
          gapToPrevPx: singleAttemptEl && durEl ? Math.round(singleAttemptEl.getBoundingClientRect().left - durEl.getBoundingClientRect().right) : null,
        };
      });
      await snap(page, 'rc2_expand_shortlog_1440.png');
      await page.click('[data-testid="fte-back-to-results"]');
      await sleep(150);

      // --- 7b. Quick P1 -> P2 -> P3 + cached Previous + 6-point return on 50L ---
      console.log('\n=== 7b. Regression: qi-fte-poc 50L P1->P3 + 6-pt Return ===');
      let searchReqsP = 0;
      const countSearch = (req) => { if (req.url().includes('/executions/search')) searchReqsP++; };
      page.on('request', countSearch);
      const goNext = async () => {
        for (let i = 0; i < 4; i++) {
          await sleep(250);
          const p = page.waitForResponse((r) => r.url().includes('/executions/search'), { timeout: 20000 });
          await page.click('[data-testid="fte-page-next"]');
          const r = await p;
          if (r.status() === 429) { await sleep(4000); continue; }
          await sleep(200);
          return sanitizeString(r.url());
        }
      };
      const p2Url = await goNext();
      const p3Url = await goNext();
      const reqBeforePrev = searchReqsP;
      await page.click('[data-testid="fte-page-prev"]');
      await sleep(200);
      const prevCached = searchReqsP === reqBeforePrev;
      await page.click('[data-testid="fte-page-next"]');
      await sleep(200);
      const nextRevisitCached = searchReqsP === reqBeforePrev;

      // 6-pt return check on Page 3
      await page.fill('[data-testid="fte-query-input"]', 'rc2_draft_keep');
      await page.evaluate(() => { document.querySelector('[data-testid="fte-table-scroll"]').scrollTop = 195; });
      const r5Btn = page.locator('[data-testid="fte-results-table"] tbody tr[data-testid^="fte-row-"]').nth(5).locator('button[data-testid^="fte-row-link-"]');
      const r5Tid = await r5Btn.getAttribute('data-testid');
      const evP3 = page.waitForResponse((r) => r.url().includes('/evidence'));
      await r5Btn.click();
      await evP3;
      await sleep(180);
      const reqBeforeBack = searchReqsP;
      await page.click('[data-testid="fte-back-to-results"]');
      await sleep(180);
      const ret6 = await page.evaluate((tid) => ({
        draft: document.querySelector('[data-testid="fte-query-input"]')?.value,
        pageInfo: document.querySelector('[data-testid="fte-page-info"]')?.textContent?.trim(),
        scrollTop: Math.round(document.querySelector('[data-testid="fte-table-scroll"]')?.scrollTop || 0),
        activeTid: document.activeElement?.getAttribute('data-testid') || null,
        focusMatch: document.activeElement?.getAttribute('data-testid') === tid,
      }), r5Tid);
      ret6.scrollDeltaPx = Math.abs(ret6.scrollTop - 195);
      ret6.zeroResearch = searchReqsP === reqBeforeBack;
      page.off('request', countSearch);

      // --- 3. DEF-S2-003 (P2): 0-Match Capped Strategy A+ Query ---
      console.log('\n=== 3. DEF-S2-003: 0-Match Capped Query ===');
      await page.click('[data-testid="fte-reset-btn"]');
      await sleep(80);
      await page.fill('[data-testid="fte-query-input"]', 'zzznomatch999');
      await setStatuses(page, ['FAILED']);
      await setWindow(page, '90d');
      const nmResp = await clickSearchRetry(page);
      const nmJson = await nmResp.json();
      await page.waitForSelector('[data-testid="fte-empty-nomatch"]', { timeout: 10000 });
      await sleep(180);
      const nmUi = await page.evaluate(() => ({
        summary: document.querySelector('[data-testid="fte-summary"]')?.textContent?.trim() || '',
        covBadge: document.querySelector('[data-testid="fte-coverage-badge"]')?.textContent?.trim() || null,
        covBadgeCls: document.querySelector('[data-testid="fte-coverage-badge"]')?.className || null,
        capBadge: document.querySelector('[data-testid="fte-partial-cap-badge"]')?.textContent?.trim() || null,
        capBadgeCls: document.querySelector('[data-testid="fte-partial-cap-badge"]')?.className || null,
        emptyTitle: document.querySelector('[data-testid="fte-empty-nomatch"] h2, [data-testid="fte-empty-nomatch"] h3, [data-testid="fte-empty-nomatch"] strong')?.textContent?.trim() || '',
        emptyBody: document.querySelector('[data-testid="fte-empty-nomatch"]')?.innerText?.replace(/\s+/g, ' ').trim() || '',
      }));
      const nmBadgeContrast = await auditContrast(page, [
        { name: '0match_cap_or_cov_badge', sel: '[data-testid="fte-partial-cap-badge"], [data-testid="fte-coverage-badge"]' },
      ]);
      await snap(page, 'rc2_0match_cap_1440.png');
      const coveredStr = String(nmJson.coverage?.coveredLaunchCount);
      const candStr = String(nmJson.coverage?.candidateLaunchCount);
      out.defects['DEF-S2-003'] = {
        status: nmUi.summary.includes(coveredStr) && nmUi.summary.includes(candStr) && Boolean(nmUi.covBadge || nmUi.capBadge) && nmUi.emptyBody.includes(candStr) && nmBadgeContrast.every((c) => !c.found || c.pass) ? 'VERIFIED_FIXED' : 'CHECK',
        backendCoverage: { covered: nmJson.coverage?.coveredLaunchCount, candidates: nmJson.coverage?.candidateLaunchCount, reasons: nmJson.coverage?.truncationReasons },
        ui: nmUi,
        badgeContrast: nmBadgeContrast,
      };
      console.log('  DEF-S2-003:', out.defects['DEF-S2-003'].status, JSON.stringify({ summary: nmUi.summary, covBadge: nmUi.covBadge, capBadge: nmUi.capBadge }));

      // --- 4. DEF-S2-004 (P2): Multi-Selected Status & Defect Compound OR Chips ---
      console.log('\n=== 4. DEF-S2-004: Multi-Status & Multi-Defect OR Chips ===');
      await page.click('[data-testid="fte-reset-btn"]');
      await sleep(80);
      await setStatuses(page, ['PASSED', 'FAILED']);
      await setWindow(page, '30d');
      // Add Launch OR (pf.env:sit + pf.env:uat)
      await page.click('[data-testid="fte-pill-lattr"]');
      await page.fill('[data-testid="fte-lattr-input"]', 'pf.env:sit');
      await page.click('[data-testid="fte-lattr-add-btn"]');
      await page.fill('[data-testid="fte-lattr-input"]', 'pf.env:uat');
      await page.click('[data-testid="fte-lattr-add-btn"]');
      await page.keyboard.press('Escape');
      // Select 2 defect subtypes: TI + PB inside Case popover
      await page.click('[data-testid="fte-pill-iattr"]');
      await page.waitForSelector('[data-testid="fte-popover-iattr"]');
      await page.locator('[data-testid="fte-popover-iattr"]').getByRole('button', { name: 'TI', exact: true }).click();
      await page.locator('[data-testid="fte-popover-iattr"]').getByRole('button', { name: 'PB', exact: true }).click();
      await page.keyboard.press('Escape');
      await sleep(180);

      const orChipsInfo = await page.evaluate(() => {
        const track = document.querySelector('[data-testid="fte-active-chips"]');
        const orChips = [...document.querySelectorAll('[data-testid="fte-active-chips"] .fte-or-chip')].map((el) => ({
          cls: el.className,
          text: el.innerText.replace(/\s+/g, ' ').trim(),
        }));
        const andCount = document.querySelectorAll('[data-testid="fte-active-chips"] .fte-op-and').length;
        return {
          fullTrackText: track?.innerText?.replace(/\s+/g, ' ').trim() || '',
          orChipsCount: orChips.length,
          orChips,
          andCount,
          hasPassedAndFailed: /Passed\s*×?\s*AND\s*Failed|Failed\s*×?\s*AND\s*Passed/i.test(track?.innerText || ''),
          hasTiAndPb: /TI\s*×?\s*AND\s*PB|PB\s*×?\s*AND\s*TI/i.test(track?.innerText || ''),
        };
      });

      const orLightContrast = await auditContrast(page, [
        { name: 'status_or_chip_val', sel: '.fte-or-chip--status .fte-or-val, .fte-or-chip--neutral .fte-or-val, .fte-or-chip:nth-of-type(1) .fte-or-val' },
        { name: 'status_or_kw', sel: '.fte-or-chip--status .fte-or-kw, .fte-or-chip--neutral .fte-or-kw, .fte-or-chip:nth-of-type(1) .fte-or-kw' },
        { name: 'launch_or_val', sel: '.fte-or-chip--launch .fte-or-val' },
        { name: 'launch_or_kw', sel: '.fte-or-chip--launch .fte-or-kw' },
        { name: 'defect_or_val', sel: '.fte-or-chip--case .fte-or-val, .fte-or-chip--defect .fte-or-val' },
        { name: 'defect_or_kw', sel: '.fte-or-chip--case .fte-or-kw, .fte-or-chip--defect .fte-or-kw' },
      ]);
      // Run generic selector across every .fte-or-chip's .fte-or-val and .fte-or-kw too!
      const allOrLight = await page.evaluate(() => {
        const parse = (s) => { const m = s && s.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\s*\)/i); return m ? { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] } : null; };
        const comp = (fg, bg) => ({ r: fg.r * fg.a + bg.r * (1 - fg.a), g: fg.g * fg.a + bg.g * (1 - fg.a), b: fg.b * fg.a + bg.b * (1 - fg.a), a: 1 });
        const effBg = (el) => { const ch = []; let c = el; while (c && c.nodeType === 1) { const p = parse(getComputedStyle(c).backgroundColor); if (p && p.a > 0) ch.unshift(p); c = c.parentElement; } let acc = document.documentElement.getAttribute('data-theme') === 'dark' ? { r: 12, g: 18, b: 26, a: 1 } : { r: 255, g: 255, b: 255, a: 1 }; for (const p of ch) acc = comp(p, acc); return acc; };
        const lum = ({ r, g, b }) => { const x = [r, g, b].map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); }); return 0.2126 * x[0] + 0.7152 * x[1] + 0.0722 * x[2]; };
        const cr = (a, b) => +((Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05)).toFixed(2);
        return [...document.querySelectorAll('[data-testid="fte-active-chips"] .fte-or-chip')].map((chip, i) => {
          const val = chip.querySelector('.fte-or-val');
          const kw = chip.querySelector('.fte-or-kw');
          const keyEl = chip.querySelector('.fte-or-key');
          const m = (el) => { if (!el) return null; const bg = effBg(el); const fg = comp(parse(getComputedStyle(el).color), bg); const r = cr(fg, bg); return { txt: el.textContent.replace(/\s+/g,' ').trim(), ratio: r, pass: r >= 4.5 }; };
          return { idx: i, cls: chip.className, key: m(keyEl), val: m(val), kw: m(kw) };
        });
      });

      // Run search so chips render in applied state too, capture screenshot!
      await clickSearchRetry(page);
      await snap(page, 'rc2_or_status_defect_1440.png');

      // Dark mode contrast check on all 3 compound OR chips!
      await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
      await sleep(100);
      const allOrDark = await page.evaluate(() => {
        const parse = (s) => { const m = s && s.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\s*\)/i); return m ? { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] } : null; };
        const comp = (fg, bg) => ({ r: fg.r * fg.a + bg.r * (1 - fg.a), g: fg.g * fg.a + bg.g * (1 - fg.a), b: fg.b * fg.a + bg.b * (1 - fg.a), a: 1 });
        const effBg = (el) => { const ch = []; let c = el; while (c && c.nodeType === 1) { const p = parse(getComputedStyle(c).backgroundColor); if (p && p.a > 0) ch.unshift(p); c = c.parentElement; } let acc = { r: 12, g: 18, b: 26, a: 1 }; for (const p of ch) acc = comp(p, acc); return acc; };
        const lum = ({ r, g, b }) => { const x = [r, g, b].map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); }); return 0.2126 * x[0] + 0.7152 * x[1] + 0.0722 * x[2]; };
        const cr = (a, b) => +((Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05)).toFixed(2);
        return [...document.querySelectorAll('[data-testid="fte-active-chips"] .fte-or-chip')].map((chip, i) => {
          const m = (el) => { if (!el) return null; const bg = effBg(el); const fg = comp(parse(getComputedStyle(el).color), bg); const r = cr(fg, bg); return { txt: el.textContent.replace(/\s+/g,' ').trim(), ratio: r, pass: r >= 4.5 }; };
          return { idx: i, cls: chip.className, key: m(chip.querySelector('.fte-or-key')), val: m(chip.querySelector('.fte-or-val')), kw: m(chip.querySelector('.fte-or-kw')) };
        });
      });
      await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
      await sleep(80);

      // Single-branch remove check on Status OR chip (click first × inside first .fte-or-chip)
      await page.locator('[data-testid="fte-active-chips"] .fte-or-chip').first().locator('button').first().click();
      await sleep(120);
      const afterRemove1Status = (await page.locator('[data-testid="fte-active-chips"]').innerText()).replace(/\s+/g, ' ').trim();
      const keptOtherStatus = /Failed|Passed/i.test(afterRemove1Status);
      // Single-branch remove on Defect OR chip (last .fte-or-chip)
      await page.locator('[data-testid="fte-active-chips"] .fte-or-chip').last().locator('button').first().click();
      await sleep(120);
      const afterRemove1Defect = (await page.locator('[data-testid="fte-active-chips"]').innerText()).replace(/\s+/g, ' ').trim();

      const orContrastOk = [...allOrLight, ...allOrDark].every((c) => (!c.key || c.key.pass) && (!c.val || c.val.pass) && (!c.kw || c.kw.pass));
      out.defects['DEF-S2-004'] = {
        status: orChipsInfo.orChipsCount === 3 && !orChipsInfo.hasPassedAndFailed && !orChipsInfo.hasTiAndPb && keptOtherStatus && orContrastOk ? 'VERIFIED_FIXED' : 'CHECK',
        orChipsInfo,
        afterRemove1Status,
        afterRemove1Defect,
        allOrLight,
        allOrDark,
        orContrastOk,
      };
      console.log('  DEF-S2-004:', out.defects['DEF-S2-004'].status, JSON.stringify({ orCount: orChipsInfo.orChipsCount, contrastOk: orContrastOk, track: orChipsInfo.fullTrackText }));

      // --- 6a (part 2). DEF-S2-006b: Split upper_bound compact cap badge (no ellipsis!) ---
      await page.click('[data-testid="fte-reset-btn"]');
      await sleep(80);
      await setStatuses(page, ['FAILED']);
      await setWindow(page, '30d');
      await page.click('[data-testid="fte-pill-lattr"]');
      await page.fill('[data-testid="fte-lattr-input"]', 'pf.env:sit');
      await page.click('[data-testid="fte-lattr-add-btn"]');
      await page.fill('[data-testid="fte-lattr-input"]', 'pf.env:uat');
      await page.click('[data-testid="fte-lattr-add-btn"]');
      await page.keyboard.press('Escape');
      await page.click('[data-testid="fte-pill-iattr"]');
      await page.fill('[data-testid="fte-iattr-input"]', 'priority:p2');
      await page.click('[data-testid="fte-iattr-add-btn"]');
      await page.keyboard.press('Escape');
      await clickSearchRetry(page);
      const evUb = page.waitForResponse((r) => r.url().includes('/evidence'));
      await page.locator('[data-testid="fte-results-table"] tbody tr[data-testid^="fte-row-"] button[data-testid^="fte-row-link-"]').first().click();
      await evUb;
      await sleep(200);
      const splitUpperSubbar = await page.evaluate(() => {
        const sb = document.querySelector('[data-testid="fte-summary-bar"]');
        const ellip = sb ? [...sb.querySelectorAll('*')].some((el) => getComputedStyle(el).textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1) : false;
        return {
          summary: document.querySelector('[data-testid="fte-summary"]')?.textContent?.trim(),
          covBadge: document.querySelector('[data-testid="fte-coverage-badge"]')?.textContent?.trim(),
          capBadge: document.querySelector('[data-testid="fte-partial-cap-badge"]')?.textContent?.trim() || null,
          subbarText: sb?.innerText?.replace(/\s+/g, ' ').trim(),
          ellipsized: ellip,
          clipped: sb ? sb.scrollWidth > sb.clientWidth + 2 : false,
        };
      });
      await snap(page, 'rc2_split_upper_cap_1440.png');
      const i18nEn = await checkI18nClean(page);

      // --- 5b & 6b(iii): qi-ui-stress-validation (local log ts on 11-line stack trace + uncapped 4/4 info banner) ---
      await gotoProject(page, 'qi-ui-stress-validation', 'overview');
      await openModal(page);
      await setStatuses(page, ['FAILED']);
      await setWindow(page, '90d');
      await clickSearchRetry(page);
      const stressBanner = await page.evaluate(() => {
        const els = [...document.querySelectorAll('[data-testid^="fte-disc-"], [data-testid^="fte-banner-"], .fte-notice, .fte-disc')];
        return els.map((e) => ({ testid: e.getAttribute('data-testid'), cls: e.className, text: e.innerText.replace(/\s+/g, ' ').trim() }));
      });
      const evSt = page.waitForResponse((r) => r.url().includes('/evidence'));
      await page.locator('[data-testid="fte-row-link-4281-51746"]').click();
      const evStRes = await evSt;
      const evStJson = await evStRes.json();
      await sleep(200);
      const stRawIso = evStJson?.logs?.[0]?.time || null;
      const stExpectedLocal = stRawIso
        ? new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(new Date(stRawIso))
        : null;
      const stressLogTs = await page.evaluate(() => ({
        headerLine: document.querySelector('[data-testid="fte-inspector-scroll"]')?.innerText?.split('\n')?.[0] || '',
        tsText: document.querySelector('.fte-log-ts')?.textContent?.trim() || null,
        tsTitle: document.querySelector('.fte-log-ts')?.getAttribute('title') || null,
      }));

      // --- 6b(iv): nick_personal uncapped Path D info banner ---
      await gotoProject(page, 'nick_personal', 'overview');
      await openModal(page);
      await setStatuses(page, ['PASSED', 'FAILED']);
      await setWindow(page, '90d');
      await clickSearchRetry(page);
      const nickBanner = await page.evaluate(() => {
        const els = [...document.querySelectorAll('[data-testid^="fte-disc-"], [data-testid^="fte-banner-"], .fte-notice, .fte-disc')];
        return els.map((e) => ({ testid: e.getAttribute('data-testid'), cls: e.className, text: e.innerText.replace(/\s+/g, ' ').trim() }));
      });
      const nickChips = (await page.locator('[data-testid="fte-active-chips"]').innerText()).replace(/\s+/g, ' ').trim();
      await snap(page, 'rc2_nick_uncapped_1440.png');

      // Record DEF-S2-005, 006, 007, 008
      const ts1Ok = Boolean(expectedLocalHms && qifteLogTs.tsText?.includes(expectedLocalHms) && qifteLogTs.tsTitle && qifteLogTs.tsTitle.includes(rawLogIso.slice(0, 19)));
      const ts2Ok = Boolean(stExpectedLocal && stressLogTs.tsText?.includes(stExpectedLocal) && stressLogTs.tsTitle && stressLogTs.tsTitle.includes(stRawIso.slice(0, 19)));
      out.defects['DEF-S2-005'] = {
        status: ts1Ok && ts2Ok ? 'VERIFIED_FIXED' : 'CHECK',
        qifte: { rawIso: rawLogIso, expectedLocalHms, ...qifteLogTs, ok: ts1Ok },
        stress: { rawIso: stRawIso, expectedLocalHms: stExpectedLocal, ...stressLogTs, ok: ts2Ok },
      };
      console.log('  DEF-S2-005:', out.defects['DEF-S2-005'].status, JSON.stringify({ qifteTs: qifteLogTs.tsText, qifteExp: expectedLocalHms, qifteTitle: qifteLogTs.tsTitle, stressTs: stressLogTs.tsText, stressExp: stExpectedLocal }));

      const browseNoDup = !(browseExactSummary.summary.includes('/') && browseExactSummary.covBadge.includes('/'));
      out.defects['DEF-S2-006'] = {
        status: browseNoDup && Boolean(splitUpperSubbar.capBadge) && !splitUpperSubbar.ellipsized && !splitUpperSubbar.clipped ? 'VERIFIED_FIXED' : 'CHECK',
        browseExactSummary,
        browseNoDup,
        splitUpperSubbar,
      };
      console.log('  DEF-S2-006:', out.defects['DEF-S2-006'].status, JSON.stringify({ sum: browseExactSummary.summary, badge: browseExactSummary.covBadge, splitCap: splitUpperSubbar.capBadge, ellip: splitUpperSubbar.ellipsized }));

      const busyEmptyOk = /Retry available in \d+s/i.test(busyEmptyCountdown) && !/Retrying/i.test(busyEmptyCountdown) && !/previous results/i.test(busyEmptyCountdown) && !/previous results/i.test(busyEmptyReady);
      const busyNonEmptyOk = /Retry available in \d+s/i.test(busyNonEmptyCountdown) && !/Retrying/i.test(busyNonEmptyCountdown) && /previous results/i.test(busyNonEmptyCountdown) && rowsKeptOn429 === baseRowCount;
      const nickInfoOk = nickBanner.some((b) => /info/i.test(b.cls) && !/only the newest/i.test(b.text));
      const stressInfoOk = stressBanner.some((b) => /info/i.test(b.cls) && !/only the newest/i.test(b.text));
      out.defects['DEF-S2-007'] = {
        status: busyEmptyOk && busyNonEmptyOk && nickInfoOk && stressInfoOk ? 'VERIFIED_FIXED' : 'CHECK',
        busyEmptyCountdown,
        busyEmptyReady,
        busyNonEmptyCountdown,
        busyNonEmptyReady,
        rowsKeptOn429,
        nickBanner,
        nickChips,
        stressBanner,
      };
      console.log('  DEF-S2-007:', out.defects['DEF-S2-007'].status, JSON.stringify({ busyEmptyOk, busyNonEmptyOk, nickInfoOk, stressInfoOk }));

      out.defects['DEF-S2-008'] = {
        status: expandShortLog.logBodyH !== null && expandShortLog.logBodyH < 180 ? 'VERIFIED_FIXED' : 'CHECK',
        expandShortLog,
      };
      console.log('  DEF-S2-008:', out.defects['DEF-S2-008'].status, JSON.stringify(expandShortLog));

      // --- 7c. Regression: clearing dashboard context invariance ---
      await gotoProject(page, 'clearing', 'failures');
      await page.keyboard.press('/');
      await page.keyboard.type('settlement');
      await sleep(150);
      const snapCtx = () =>
        page.evaluate(() => ({
          hash: location.hash,
          q: document.querySelector('#pj-global-search')?.value || '',
          selects: [...document.querySelectorAll('.pj-context-bar select, .pj-topbar select')].map((s) => s.value),
          rows: document.querySelectorAll('[data-testid="failures-table"] tbody tr').length,
        }));
      const beforeClr = await snapCtx();
      await openModal(page);
      await page.fill('[data-testid="fte-query-input"]', '');
      await setStatuses(page, ['FAILED']);
      await setWindow(page, '90d');
      await clickSearchRetry(page);
      await page.click('[data-testid="fte-close-btn"]');
      await sleep(150);
      const afterClr = await snapCtx();

      out.regressionSpotChecks.qifte50LPaginationAnd6Pt = {
        coveredLaunchCount: exactJson.coverage?.coveredLaunchCount,
        maxLaunchCap: exactJson.coverage?.maxLaunchCap,
        p2HasOpaqueCursor: /[?&]cursor=s\d+\./i.test(p2Url),
        p3HasOpaqueCursor: /[?&]cursor=s\d+\./i.test(p3Url),
        prevCached,
        nextRevisitCached,
        ret6,
      };
      out.regressionSpotChecks.clearingContextIdentical = JSON.stringify(beforeClr) === JSON.stringify(afterClr);
      out.regressionSpotChecks.i18nEn = i18nEn;
      out.regressionSpotChecks.consoleErrors = consoleErrors;
      out.regressionSpotChecks.pageErrors = pageErrors;

      await ctx.close();
    }

    // --- 7a. Flag-off risk (0 lazy chunk) ---
    console.log('\n=== 7a. Regression: risk Flag-Off ===');
    {
      const ctx = await createAuthCtx(browser, token, { width: 1440, height: 900 });
      const page = await ctx.newPage();
      const reqs = [];
      const errs = [];
      page.on('request', (r) => reqs.push(r.url()));
      page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
      page.on('pageerror', (e) => errs.push(e.message));
      await gotoProject(page, 'risk', 'overview');
      await page.focus('#pj-global-search');
      await sleep(120);
      const btn = await page.locator('[data-testid="pj-open-cross-search-btn"]').count();
      const pop = await page.locator('[data-testid="pj-cross-search-popover"]').count();
      const lazy = reqs.filter((u) => /ExecutionSearchModal|SearchEvidencePane/i.test(u)).length;
      const exec = reqs.filter((u) => u.includes('/executions/')).length;
      out.regressionSpotChecks.riskFlagOff = { btn, pop, lazy, exec, errs };
      console.log('  risk flag-off:', JSON.stringify(out.regressionSpotChecks.riskFlagOff));
      await ctx.close();
    }

    // --- 7d. Quick zh-CN & zh-TW spot check on new i18n keys (OR chips + 0-match + Split cap) ---
    console.log('\n=== 7d. i18n Spot-Check (zh-CN & zh-TW) ===');
    out.regressionSpotChecks.cjkSpot = {};
    for (const loc of ['zh-CN', 'zh-TW']) {
      const ctx = await createAuthCtx(browser, token, { width: 1440, height: 900, locale: loc });
      const page = await ctx.newPage();
      await gotoProject(page, 'qi-fte-poc', 'overview');
      await openModal(page);
      await setStatuses(page, ['PASSED', 'FAILED']);
      await setWindow(page, '90d');
      await page.fill('[data-testid="fte-query-input"]', 'zzznomatch999');
      await clickSearchRetry(page);
      await page.waitForSelector('[data-testid="fte-empty-nomatch"]', { timeout: 10000 });
      const i18n = await checkI18nClean(page);
      const summary = (await page.locator('[data-testid="fte-summary"]').textContent())?.trim();
      const chip = (await page.locator('[data-testid="fte-active-chips"] .fte-or-chip').first().innerText()).replace(/\s+/g, ' ').trim();
      out.regressionSpotChecks.cjkSpot[loc] = { ...i18n, summary, statusOrChip: chip };
      console.log(`  ${loc}:`, JSON.stringify(out.regressionSpotChecks.cjkSpot[loc]));
      await ctx.close();
    }
  } finally {
    await browser.close();
  }

  out.meta.live429EventsObserved = live429Events;
  const sanitized = sanitizeDeep(out);
  const str = JSON.stringify(sanitized, null, 2);
  if ((_activeToken && str.includes(_activeToken)) || (RP_PASS && str.includes(RP_PASS))) {
    throw new Error('SECURITY ABORT: unsanitized secret!');
  }
  const rc2Path = path.join(OUT_DIR, 'metrics-stage2-rc2.json');
  fs.writeFileSync(rc2Path, str, 'utf8');
  console.log('\nWROTE:', rc2Path, 'shots:', sanitized.screenshots.length);
}

main().catch((e) => {
  console.error('FATAL:', sanitizeString(e?.stack || e?.message || String(e)));
  process.exit(1);
});
