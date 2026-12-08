#!/usr/bin/env node
/**
 * Independent Stage 2 Live Application UX Verification Script
 * Target: Deployed React + BFF staging app at http://rp-2607.localhost:18080/portfolio/
 *
 * SECURITY INVARIANTS:
 * - Read-only viewer browsing / GET queries only (never mutates RP data or Saved Filters).
 * - Credentials read STRICTLY from transient environment variables (RP_USER, RP_PASS).
 * - ZERO passwords, Bearer tokens, JWTs, or cookies written to disk, logs, or JSON reports.
 * - All Chrome searches executed sequentially (respecting global BFF concurrency = 1).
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
  console.error('ERROR: Missing RP_USER or RP_PASS environment variables.');
  process.exit(2);
}

fs.mkdirSync(SHOTS_DIR, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------------------
// Sanitization helper: guarantee zero secret leakage in output artifacts
// ---------------------------------------------------------------------------
let _activeToken = '';
function sanitizeString(s) {
  if (typeof s !== 'string') return s;
  let out = s;
  if (_activeToken && _activeToken.length > 12) {
    out = out.split(_activeToken).join('[REDACTED_TOKEN]');
  }
  if (RP_PASS && RP_PASS.length > 3) {
    out = out.split(RP_PASS).join('[REDACTED_PASS]');
  }
  out = out.replace(/Bearer\s+[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+/gi, 'Bearer [REDACTED_JWT]');
  out = out.replace(/eyJ[A-Za-z0-9\-_]{15,}\.[A-Za-z0-9\-_]{15,}\.[A-Za-z0-9\-_]{10,}/g, '[REDACTED_JWT]');
  return out;
}
function sanitizeDeep(val) {
  if (typeof val === 'string') return sanitizeString(val);
  if (Array.isArray(val)) return val.map(sanitizeDeep);
  if (val && typeof val === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      if (/^(authorization|cookie|set-cookie|password|access_token|refresh_token)$/i.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = sanitizeDeep(v);
      }
    }
    return out;
  }
  return val;
}

// ---------------------------------------------------------------------------
// Obtain transient staging viewer JWT strictly in-memory
// ---------------------------------------------------------------------------
async function obtainViewerToken() {
  const basic = Buffer.from('ui:uiman').toString('base64');
  const body = new URLSearchParams({
    grant_type: 'password',
    username: RP_USER,
    password: RP_PASS,
  });
  const res = await fetch(`${BASE_ORIGIN}/uat/sso/oauth/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basic}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body,
  });
  if (!res.ok) {
    throw new Error(`OAuth token request failed with HTTP ${res.status}`);
  }
  const data = await res.json();
  if (!data?.access_token || typeof data.access_token !== 'string') {
    throw new Error('OAuth token response missing access_token');
  }
  _activeToken = data.access_token;
  return data.access_token;
}

// ---------------------------------------------------------------------------
// Network & console tracker per page
// ---------------------------------------------------------------------------
function attachTrackers(page) {
  const tracker = {
    consoleErrors: [],
    pageErrors: [],
    requests: [],
    failedResponses: [],
    allowErrorUrls: [],
    reset() {
      this.consoleErrors = [];
      this.pageErrors = [];
      this.requests = [];
      this.failedResponses = [];
    },
    searchRequests() {
      return this.requests.filter((r) => r.url.includes('/executions/search'));
    },
    facetsRequests() {
      return this.requests.filter((r) => r.url.includes('/executions/facets'));
    },
    evidenceRequests() {
      return this.requests.filter((r) => r.url.includes('/evidence') || r.url.includes('/log?'));
    },
    forbiddenParamRequests() {
      return this.requests.filter((r) => /[?&](launchIds|launchSnapshotIds|filter\.in\.launchId)=/i.test(r.url));
    },
    searchChunkRequests() {
      return this.requests.filter((r) => /ExecutionSearchModal|SearchEvidencePane|searchLogic|searchApi/i.test(r.url) || /\/assets\/.*search.*\.(js|css)/i.test(r.url));
    },
  };

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      tracker.consoleErrors.push(sanitizeString(msg.text()));
    }
  });
  page.on('pageerror', (err) => {
    tracker.pageErrors.push(sanitizeString(err.message || String(err)));
  });
  page.on('request', (req) => {
    tracker.requests.push({
      method: req.method(),
      url: sanitizeString(req.url()),
      resourceType: req.resourceType(),
      ts: Date.now(),
    });
  });
  page.on('response', (res) => {
    const status = res.status();
    const url = sanitizeString(res.url());
    if (status >= 400) {
      const allowed = tracker.allowErrorUrls.some((fn) => fn(url, status));
      if (!allowed) {
        tracker.failedResponses.push({ status, url, method: res.request().method() });
      }
    }
  });
  return tracker;
}

// ---------------------------------------------------------------------------
// Authenticated BrowserContext helper (never writes token to disk)
// ---------------------------------------------------------------------------
async function createAuthContext(browser, token, { width = 1440, height = 900, deviceScaleFactor = 1, locale = 'en', theme = 'light', density = 'compact' } = {}) {
  const ctx = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor,
    locale: locale === 'zh-CN' ? 'zh-CN' : locale === 'zh-TW' ? 'zh-HK' : 'en-GB',
    colorScheme: theme === 'dark' ? 'dark' : 'light',
  });
  const initPayload = {
    tokenJson: JSON.stringify({ type: 'Bearer', value: token }),
    locale,
    theme,
    prefsJson: JSON.stringify({
      tableDensity: density,
      columns: { layer: true, priority: true, duration: true, issue: true },
      signals: { retryBadge: true, durDelta: true },
      showHeatmapValues: false,
    }),
  };
  await ctx.addInitScript((p) => {
    try {
      window.localStorage.setItem('token', p.tokenJson);
      window.localStorage.setItem('portfolio.locale', p.locale);
      window.localStorage.setItem('portfolio.theme', p.theme);
      window.localStorage.setItem('pj.viewPrefs.v1', p.prefsJson);
    } catch {
      // ignore
    }
  }, initPayload);
  return ctx;
}

// ---------------------------------------------------------------------------
// UI helpers
// ---------------------------------------------------------------------------
async function gotoProject(page, project, mode = 'overview') {
  const url = `${BASE_ORIGIN}/portfolio/#/project/${encodeURIComponent(project)}/${mode}`;
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForSelector('.pj-root', { timeout: 25000 });
  await page.waitForSelector('#pj-global-search', { timeout: 25000 });
  // Wait briefly for bootstrap & capabilities load
  await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
  await sleep(300);
}

async function openSearchModal(page) {
  await page.waitForSelector('[data-testid="pj-open-cross-search-btn"]', { timeout: 15000 });
  await page.click('[data-testid="pj-open-cross-search-btn"]');
  await page.waitForSelector('[data-testid="fte-dialog"]', { timeout: 15000 });
  await sleep(250);
}

async function selectStatus(page, statuses) {
  await page.click('[data-testid="fte-pill-status"]');
  await page.waitForSelector('[data-testid="fte-popover-status"]');
  const allStatuses = ['FAILED', 'PASSED', 'SKIPPED', 'INTERRUPTED'];
  for (const st of allStatuses) {
    const sel = `[data-testid="fte-status-${st}"]`;
    const loc = page.locator(sel);
    if ((await loc.count()) === 0) continue;
    const desired = statuses.includes(st);
    const pressed = (await loc.getAttribute('aria-pressed')) === 'true';
    if (pressed !== desired) {
      await loc.click();
    }
  }
  await page.keyboard.press('Escape');
  await sleep(100);
}

async function selectWindow(page, preset) {
  await page.click('[data-testid="fte-pill-window"]');
  await page.waitForSelector('[data-testid="fte-popover-window"]');
  await page.selectOption('[data-testid="fte-window-select"]', preset);
  await page.keyboard.press('Escape');
  await sleep(100);
}

async function addLaunchTag(page, tagText) {
  const pop = page.locator('[data-testid="fte-popover-lattr"]');
  if ((await pop.count()) === 0) {
    await page.click('[data-testid="fte-pill-lattr"]');
    await pop.waitFor({ state: 'visible', timeout: 5000 });
  }
  await page.fill('[data-testid="fte-lattr-input"]', tagText);
  await page.click('[data-testid="fte-lattr-add-btn"]');
  await sleep(80);
}

async function addCaseTag(page, tagText) {
  const pop = page.locator('[data-testid="fte-popover-iattr"]');
  if ((await pop.count()) === 0) {
    await page.click('[data-testid="fte-pill-iattr"]');
    await pop.waitFor({ state: 'visible', timeout: 5000 });
  }
  await page.fill('[data-testid="fte-iattr-input"]', tagText);
  await page.click('[data-testid="fte-iattr-add-btn"]');
  await sleep(80);
}

async function closeAnyPopover(page) {
  const hasPop = await page.locator('.fte-popover').count();
  if (hasPop > 0) {
    await page.keyboard.press('Escape');
    await sleep(100);
  }
}

const live429Events = [];
async function runSearchAndWait(page, { expectRows = true, timeout = 25000, maxBusyRetries = 4 } = {}) {
  await closeAnyPopover(page);
  for (let attempt = 0; attempt <= maxBusyRetries; attempt++) {
    await sleep(300); // respect BFF global concurrency = 1
    const respPromise = page.waitForResponse(
      (r) => r.url().includes('/executions/search') && r.request().method() === 'GET',
      { timeout },
    );
    await page.click('[data-testid="fte-search-btn"]');
    const resp = await respPromise;
    await page.waitForSelector('[data-testid="fte-loading-bar"]', { state: 'detached', timeout: 15000 }).catch(() => {});
    if (resp.status() === 429 && attempt < maxBusyRetries) {
      const ra = parseInt(resp.headers()['retry-after'] || '2', 10) || 2;
      live429Events.push({ url: sanitizeString(resp.url()), retryAfter: ra, attempt: attempt + 1, ts: new Date().toISOString() });
      console.log(`    [live-429] transient search_busy (Retry-After=${ra}s), waiting ${(ra + 1)}s...`);
      await sleep((ra + 1) * 1000);
      continue;
    }
    if (expectRows && resp.status() === 200) {
      await page.waitForSelector('[data-testid="fte-results-table"] tbody tr, [data-testid="fte-split-list"] [data-testid^="fte-row-"], [data-testid="fte-empty-nomatch"]', { timeout: 15000 });
    }
    await sleep(250);
    return resp;
  }
}

async function waitForPageClick(page, testId, timeout = 25000) {
  for (let attempt = 0; attempt <= 4; attempt++) {
    await sleep(280);
    const p = page.waitForResponse((r) => r.url().includes('/executions/search'), { timeout });
    await page.click(`[data-testid="${testId}"]`);
    const resp = await p;
    await page.waitForSelector('[data-testid="fte-loading-bar"]', { state: 'detached', timeout: 15000 }).catch(() => {});
    if (resp.status() === 429 && attempt < 4) {
      const ra = parseInt(resp.headers()['retry-after'] || '2', 10) || 2;
      live429Events.push({ url: sanitizeString(resp.url()), retryAfter: ra, attempt: attempt + 1, ts: new Date().toISOString(), via: testId });
      await sleep((ra + 1) * 1000);
      continue;
    }
    await sleep(250);
    return resp;
  }
}

async function selectPageSize50(page) {
  const psSel = page.locator('[data-testid="fte-page-size-select"]');
  if ((await psSel.count()) === 0 || (await psSel.inputValue()) === '50') return;
  for (let attempt = 0; attempt <= 3; attempt++) {
    await sleep(300);
    const p = page.waitForResponse((r) => r.url().includes('/executions/search'), { timeout: 25000 });
    if (attempt === 0) await psSel.selectOption('50');
    else await page.click('[data-testid="fte-retry-busy-btn"], [data-testid="fte-search-btn"]');
    const resp = await p;
    await page.waitForSelector('[data-testid="fte-loading-bar"]', { state: 'detached', timeout: 15000 }).catch(() => {});
    if (resp.status() === 429 && attempt < 3) {
      const ra = parseInt(resp.headers()['retry-after'] || '2', 10) || 2;
      live429Events.push({ url: sanitizeString(resp.url()), retryAfter: ra, attempt: attempt + 1, via: 'pageSize50' });
      await sleep((ra + 1) * 1000);
      continue;
    }
    await sleep(250);
    return;
  }
}

async function waitForEvidence(page, actionFn, timeout = 15000) {
  const p = page.waitForResponse((r) => r.url().includes('/evidence'), { timeout });
  await actionFn();
  const res = await p;
  await sleep(220);
  return res;
}

// ---------------------------------------------------------------------------
// DOM measurement helpers (geometry, wrapping, contrast, i18n)
// ---------------------------------------------------------------------------
async function measureBrowseGeometry(page) {
  return page.evaluate(() => {
    const docOverflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
    const sheet = document.querySelector('[data-testid="fte-dialog"]');
    const canvas = document.querySelector('[data-testid="fte-canvas"]');
    const header = document.querySelector('.fte-header');
    const b1 = document.querySelector('.fte-band-top');
    const b2 = document.querySelector('.fte-band-cmd');
    const b3 = document.querySelector('.fte-band-facets');
    const footer = document.querySelector('.fte-footer');
    const sc = document.querySelector('[data-testid="fte-table-scroll"]');
    const table = document.querySelector('[data-testid="fte-results-table"]');
    const ths = table ? [...table.querySelectorAll('thead th')].map((th) => th.textContent.trim()) : [];

    const scRect = sc ? sc.getBoundingClientRect() : null;
    const theadRect = table?.querySelector('thead')?.getBoundingClientRect() || null;
    const bodyTop = theadRect ? theadRect.bottom : scRect?.top || 0;
    const bodyBottom = scRect ? scRect.bottom : 0;
    const rows = table ? [...table.querySelectorAll('tbody tr[data-testid^="fte-row-"]')] : [];

    let fullVis = 0;
    let partialVis = 0;
    let heightSum = 0;
    let statusWrapped = 0;
    let mixedTagLines = 0;
    let maxL = 0;
    let maxC = 0;
    let execDeltas = [];
    let titleEndGaps = [];
    let overflowRows = 0;

    for (const tr of rows) {
      const r = tr.getBoundingClientRect();
      heightSum += r.height;
      if (scRect && r.bottom > bodyTop + 1 && r.top < bodyBottom - 1) {
        if (r.top >= bodyTop - 1 && r.bottom <= bodyBottom + 1) fullVis++;
        else partialVis++;
      }
      const tds = tr.querySelectorAll('td');
      if (tds.length >= 6) {
        const scenRect = tds[0].getBoundingClientRect();
        const execRect = tds[2].getBoundingClientRect();
        execDeltas.push(execRect.left - scenRect.left);
        const titleBtn = tds[0].querySelector('button[data-testid^="fte-row-link-"]');
        if (titleBtn) {
          const range = document.createRange();
          range.selectNodeContents(titleBtn);
          const lineRects = [...range.getClientRects()];
          if (lineRects.length > 0) {
            titleEndGaps.push(execRect.left - lineRects[0].right);
          }
        }
        // Status + defect single-line check
        const stCell = tds[1];
        const pills = [...stCell.querySelectorAll('.fte-status-pill, .fte-defect-pill, .pj-pill, [class*="status"], [class*="defect"]')]
          .filter((el) => el.children.length === 0 || el.tagName === 'SPAN')
          .filter((el) => el.getBoundingClientRect().width > 8 && el.getBoundingClientRect().height > 8);
        // More precise: check direct inline wrapper children of .fte-st-group / .fte-status-wrap
        const group = stCell.querySelector('.fte-st-group, .fte-status-inline, .fte-status-pair') || stCell;
        const kids = [...group.children].filter((el) => el.getBoundingClientRect().width > 0);
        if (kids.length >= 2) {
          const tops = kids.map((k) => Math.round(k.getBoundingClientRect().top));
          if (Math.max(...tops) - Math.min(...tops) > 6) statusWrapped++;
        } else if (pills.length >= 2) {
          const tops = kids.length ? kids.map((k) => Math.round(k.getBoundingClientRect().top)) : [0];
          if (Math.max(...tops) - Math.min(...tops) > 6) statusWrapped++;
        }

        // Tag counts & line separation
        const tagCell = tds[4];
        const lTags = [...tagCell.querySelectorAll('.fte-row-tag.launch')];
        const cTags = [...tagCell.querySelectorAll('.fte-row-tag.case')];
        if (lTags.length > maxL) maxL = lTags.length;
        if (cTags.length > maxC) maxC = cTags.length;
        if (lTags.length > 0 && cTags.length > 0) {
          const lYs = lTags.map((e) => Math.round(e.getBoundingClientRect().top));
          const cYs = cTags.map((e) => Math.round(e.getBoundingClientRect().top));
          const shared = lYs.some((y) => cYs.some((cy) => Math.abs(y - cy) < 5));
          if (shared) mixedTagLines++;
        }

        // Any cell content overflowing horizontally out of table
        if (tds[0].scrollWidth > tds[0].clientWidth + 2) overflowRows++;
      }
    }

    const avgRowH = rows.length ? +(heightSum / rows.length).toFixed(1) : 0;
    const bodyH = Math.max(0, bodyBottom - bodyTop);
    const visEq = avgRowH > 0 ? +(bodyH / avgRowH).toFixed(2) : 0;
    const avgExecDelta = execDeltas.length ? Math.round(execDeltas.reduce((a, b) => a + b, 0) / execDeltas.length) : null;
    const avgTitleGap = titleEndGaps.length ? Math.round(titleEndGaps.reduce((a, b) => a + b, 0) / titleEndGaps.length) : null;

    // Sort select options
    const sortSel = document.querySelector('[data-testid="fte-sort-select"]');
    const sortOpts = sortSel
      ? [...sortSel.options].map((o) => ({ value: o.value, label: o.textContent.trim(), disabled: o.disabled }))
      : [];

    // Check chip tray overflow / orphan trailing AND
    const chipsTrack = document.querySelector('[data-testid="fte-active-chips"]');
    const visibleChipKids = chipsTrack
      ? [...chipsTrack.children].filter((el) => getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().width > 0)
      : [];
    const lastKidClass = visibleChipKids.length ? visibleChipKids[visibleChipKids.length - 1].className : '';
    const lastKidText = visibleChipKids.length ? visibleChipKids[visibleChipKids.length - 1].textContent.trim() : '';
    const trailingOrphanAnd = /\band\b|^且$/i.test(lastKidText) || /sep|and/i.test(lastKidClass) && !/overflow|chip/i.test(lastKidClass);

    // Check summary text & count repetition (FINAL-08)
    const summaryText = document.querySelector('[data-testid="fte-summary"]')?.textContent?.trim() || '';
    const pageInfoText = document.querySelector('[data-testid="fte-page-info"]')?.textContent?.trim() || '';
    const covBadgeText = document.querySelector('[data-testid="fte-coverage-badge"]')?.textContent?.trim() || '';
    const covBadgeClass = document.querySelector('[data-testid="fte-coverage-badge"]')?.className || '';
    const covBadgeTitle = document.querySelector('[data-testid="fte-coverage-badge"]')?.getAttribute('title') || '';
    const capBadgeText = document.querySelector('[data-testid="fte-partial-cap-badge"]')?.textContent?.trim() || '';

    return {
      viewport: { w: window.innerWidth, h: window.innerHeight, dpr: window.devicePixelRatio },
      docOverflow,
      tableScrollOverflow: sc ? sc.scrollWidth - sc.clientWidth : null,
      tableOverflowPx: table && sc ? Math.round(table.getBoundingClientRect().width - sc.clientWidth) : null,
      sheetW: sheet ? Math.round(sheet.getBoundingClientRect().width) : null,
      sheetH: sheet ? Math.round(sheet.getBoundingClientRect().height) : null,
      layoutMode: sheet?.getAttribute('data-layout-mode') || null,
      canvasW: canvas ? Math.round(canvas.getBoundingClientRect().width) : null,
      canvasH: canvas ? Math.round(canvas.getBoundingClientRect().height) : null,
      headerH: header ? Math.round(header.getBoundingClientRect().height) : null,
      b1H: b1 ? Math.round(b1.getBoundingClientRect().height) : null,
      b2H: b2 ? Math.round(b2.getBoundingClientRect().height) : null,
      b3H: b3 ? Math.round(b3.getBoundingClientRect().height) : null,
      footerH: footer ? Math.round(footer.getBoundingClientRect().height) : null,
      tableAreaH: scRect ? Math.round(scRect.height) : null,
      tablePctVh: scRect ? +((scRect.height / window.innerHeight) * 100).toFixed(1) : null,
      headers: ths,
      rowCount: rows.length,
      fullVis,
      partialVis,
      visEq,
      avgRowH,
      statusWrapped,
      mixedTagLines,
      maxL,
      maxC,
      overflowRows,
      avgExecDelta,
      avgTitleGap,
      sortOpts,
      trailingOrphanAnd,
      summaryText,
      pageInfoText,
      covBadgeText,
      covBadgeClass,
      covBadgeTitle,
      capBadgeText,
    };
  });
}

async function measureSplitGeometry(page) {
  return page.evaluate(() => {
    const docOverflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
    const sheet = document.querySelector('[data-testid="fte-dialog"]');
    const canvas = document.querySelector('[data-testid="fte-canvas"]');
    const listPane = document.querySelector('.fte-list-pane, .fte-pane-left, [data-testid="fte-table-scroll"]')?.closest('.fte-list-pane, .fte-results-pane') || document.querySelector('[data-testid="fte-table-scroll"]');
    const insp = document.querySelector('[data-testid="fte-inspector"]');
    const splitList = document.querySelector('[data-testid="fte-split-list"]');
    const sc = document.querySelector('[data-testid="fte-table-scroll"]');
    const cards = splitList ? [...splitList.querySelectorAll('[data-testid^="fte-row-"]')] : [];
    const scRect = sc ? sc.getBoundingClientRect() : null;
    let fullVis = 0;
    let partialVis = 0;
    for (const c of cards) {
      const r = c.getBoundingClientRect();
      if (scRect && r.bottom > scRect.top + 1 && r.top < scRect.bottom - 1) {
        if (r.top >= scRect.top - 1 && r.bottom <= scRect.bottom + 1) fullVis++;
        else partialVis++;
      }
    }
    const subbar = document.querySelector('[data-testid="fte-summary-bar"]');
    const subbarEllipsized = subbar
      ? [...subbar.querySelectorAll('*')].some((el) => {
          const cs = getComputedStyle(el);
          return cs.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1;
        })
      : false;
    const subbarClipped = subbar ? subbar.scrollWidth > subbar.clientWidth + 2 : false;

    const inspScroll = document.querySelector('[data-testid="fte-inspector-scroll"]');
    const density = insp?.getAttribute('data-evidence-density') || inspScroll?.getAttribute('data-evidence-density') || document.querySelector('[data-evidence-density]')?.getAttribute('data-evidence-density') || null;
    const measures = [...document.querySelectorAll('.fte-insp-measure')]
      .filter((el) => el.getBoundingClientRect().width > 0)
      .map((el) => ({
        cls: el.className.split(' ').slice(0, 2).join('.'),
        testid: el.getAttribute('data-testid') || null,
        w: Math.round(el.getBoundingClientRect().width),
        right: Math.round(el.getBoundingClientRect().right),
      }));
    const rights = measures.map((m) => m.right);
    const deltaRight = rights.length > 1 ? Math.max(...rights) - Math.min(...rights) : 0;
    const widths = measures.map((m) => m.w);
    const maxMeasureW = widths.length ? Math.max(...widths) : null;

    const logBody = document.querySelector('[data-testid="fte-log-body"]');
    const logEmpty = document.querySelector('[data-testid="fte-log-empty"]');

    const activeCard = splitList?.querySelector('.is-active, [aria-current="true"]');
    const inactiveCard = cards.find((c) => c !== activeCard);
    const railBg = splitList ? getComputedStyle(splitList).backgroundColor : null;
    const activeBg = activeCard ? getComputedStyle(activeCard).backgroundColor : null;
    const inactiveTagBorder = inactiveCard?.querySelector('.fte-row-tag.is-diff, .fte-row-tag.launch')
      ? getComputedStyle(inactiveCard.querySelector('.fte-row-tag.is-diff, .fte-row-tag.launch')).borderTopColor
      : null;

    const inspHeadBtns = insp
      ? [...insp.querySelectorAll('.fte-insp-head button, .fte-insp-bar button')].map((b) => ({
          testid: b.getAttribute('data-testid'),
          clipped: b.scrollWidth > b.clientWidth + 1,
        }))
      : [];

    return {
      viewport: { w: window.innerWidth, h: window.innerHeight, dpr: window.devicePixelRatio },
      docOverflow,
      layoutMode: sheet?.getAttribute('data-layout-mode') || null,
      sheetW: sheet ? Math.round(sheet.getBoundingClientRect().width) : null,
      canvasW: canvas ? Math.round(canvas.getBoundingClientRect().width) : null,
      leftW: listPane ? Math.round(listPane.getBoundingClientRect().width) : null,
      rightW: insp ? Math.round(insp.getBoundingClientRect().width) : null,
      overlayScrimVisible: Boolean(document.querySelector('[data-testid="fte-overlay-scrim"]')),
      splitCardsFullVis: fullVis,
      splitCardsPartialVis: partialVis,
      subbarEllipsized,
      subbarClipped,
      evidenceDensity: density,
      maxMeasureW,
      deltaRight,
      measuresCount: measures.length,
      measures,
      logCardW: logBody ? Math.round(logBody.getBoundingClientRect().width) : null,
      logH: logBody ? Math.round(logBody.getBoundingClientRect().height) : null,
      logScrollOverflowX: logBody ? logBody.scrollWidth - logBody.clientWidth : null,
      logEmptyH: logEmpty ? Math.round(logEmpty.getBoundingClientRect().height) : null,
      railBg,
      activeBg,
      inactiveTagBorder,
      inspHeadBtnsClipped: inspHeadBtns.filter((x) => x.clipped).length,
      inspOverflowX: inspScroll ? inspScroll.scrollWidth - inspScroll.clientWidth : null,
    };
  });
}

async function checkFacetPopoversViewportClip(page) {
  const pills = ['fte-pill-status', 'fte-pill-window', 'fte-pill-lattr', 'fte-pill-iattr'];
  const pops = ['fte-popover-status', 'fte-popover-window', 'fte-popover-lattr', 'fte-popover-iattr'];
  const res = [];
  for (let i = 0; i < pills.length; i++) {
    await page.click(`[data-testid="${pills[i]}"]`);
    await sleep(90);
    const clip = await page.evaluate((popId) => {
      const el = document.querySelector(`[data-testid="${popId}"]`);
      if (!el) return { found: false };
      const r = el.getBoundingClientRect();
      return {
        found: true,
        left: Math.round(r.left),
        right: Math.round(r.right),
        top: Math.round(r.top),
        bottom: Math.round(r.bottom),
        clipped: r.left < 0 || r.top < 0 || r.right > window.innerWidth + 1 || r.bottom > window.innerHeight + 1,
      };
    }, pops[i]);
    res.push({ pill: pills[i], ...clip });
    await page.keyboard.press('Escape');
    await sleep(60);
  }
  return res;
}

async function auditContrast(page, selectors) {
  return page.evaluate((sels) => {
    const parseColor = (str) => {
      const m = str && str.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\s*\)/i);
      if (!m) return null;
      return { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] };
    };
    const composite = (fg, bg) => {
      const a = fg.a;
      return {
        r: fg.r * a + bg.r * (1 - a),
        g: fg.g * a + bg.g * (1 - a),
        b: fg.b * a + bg.b * (1 - a),
        a: 1,
      };
    };
    const effectiveBg = (el) => {
      const chain = [];
      let cur = el;
      while (cur && cur.nodeType === 1) {
        const c = parseColor(getComputedStyle(cur).backgroundColor);
        if (c && c.a > 0) chain.unshift(c);
        cur = cur.parentElement;
      }
      const rootTheme = document.documentElement.getAttribute('data-theme');
      let acc = rootTheme === 'dark' ? { r: 12, g: 18, b: 26, a: 1 } : { r: 255, g: 255, b: 255, a: 1 };
      for (const c of chain) acc = composite(c, acc);
      return acc;
    };
    const lum = ({ r, g, b }) => {
      const ch = [r, g, b].map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
    };
    const ratio = (c1, c2) => {
      const l1 = lum(c1);
      const l2 = lum(c2);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    };
    const out = [];
    for (const item of sels) {
      const el = document.querySelector(item.sel);
      if (!el) {
        out.push({ name: item.name, found: false });
        continue;
      }
      const cs = getComputedStyle(el);
      const bg = effectiveBg(el);
      const fgRaw = parseColor(cs.color);
      if (!fgRaw) {
        out.push({ name: item.name, found: true, error: 'no fg' });
        continue;
      }
      const fg = composite(fgRaw, bg);
      const cr = +ratio(fg, bg).toFixed(2);
      const fontSize = parseFloat(cs.fontSize);
      const bold = parseInt(cs.fontWeight, 10) >= 700;
      const isLarge = fontSize >= 18 || (bold && fontSize >= 14);
      const threshold = isLarge ? 3.0 : 4.5;
      out.push({
        name: item.name,
        found: true,
        text: (el.textContent || '').trim().slice(0, 32),
        fontSize,
        fontWeight: cs.fontWeight,
        fg: `rgb(${Math.round(fg.r)},${Math.round(fg.g)},${Math.round(fg.b)})`,
        bg: `rgb(${Math.round(bg.r)},${Math.round(bg.g)},${Math.round(bg.b)})`,
        ratio: cr,
        threshold,
        pass: cr >= threshold,
      });
    }
    return out;
  }, selectors);
}

async function checkI18nIntegrity(page) {
  return page.evaluate(() => {
    const dlg = document.querySelector('[data-testid="fte-dialog"]');
    const text = dlg ? dlg.innerText : '';
    const rawKeys = [...text.matchAll(/\b(?:search|pj|topbar)\.[a-zA-Z0-9_.-]+\b/g)].map((m) => m[0]);
    const brokenIcu = [...text.matchAll(/\{[a-zA-Z0-9_]+\}/g)]
      .map((m) => m[0])
      // exclude real log message JSON fragments if any
      .filter((tok) => /^\{(count|total|shown|from|to|page|itemId|launchId|row|key|value|seconds|n|max|covered|candidate)\}$/i.test(tok));
    const hasObjObj = text.includes('[object Object]') || text.includes('NaN') && /\bNaN\b/.test(text);
    const hasUndefined = /\bundefined\b/.test(text.replace(document.querySelector('[data-testid="fte-log-body"]')?.innerText || '', ''));
    return {
      htmlLang: document.documentElement.lang,
      rawKeys: [...new Set(rawKeys)],
      brokenIcu: [...new Set(brokenIcu)],
      hasObjObj,
      hasUndefined,
    };
  });
}

async function checkZeroHarness(page) {
  return page.evaluate(() => {
    const fullText = document.body.innerText || '';
    const badStrings = ['MOCK PROTOTYPE', 'V3 bar', 'consec_unavail', 'Mock dataset', 'simulated rows'];
    const foundStrings = badStrings.filter((s) => fullText.includes(s));
    const badLinks = [...document.querySelectorAll('a[href*="#rp-mock"]')].length;
    const badTestIds = [
      'proto-harness-bar',
      'proto-harness-restore',
      'proto-state-select',
      'proto-scenario-select',
      'proto-nosuggest-toggle',
    ].filter((id) => document.querySelector(`[data-testid="${id}"]`));
    const globals = [];
    if ('__FTE_V3_STATE__' in window) globals.push('__FTE_V3_STATE__');
    if ('__FTE_V33_HELPERS__' in window) globals.push('__FTE_V33_HELPERS__');
    return {
      clean: foundStrings.length === 0 && badLinks === 0 && badTestIds.length === 0 && globals.length === 0,
      foundStrings,
      badLinks,
      badTestIds,
      globals,
    };
  });
}

async function composeSideBySidePng(browser, leftPath, rightPath, outPath, leftLabel, rightLabel) {
  const lB64 = fs.readFileSync(leftPath).toString('base64');
  const rB64 = fs.readFileSync(rightPath).toString('base64');
  const p = await browser.newPage({ viewport: { width: 1920, height: 1120 } });
  await p.setContent(`
    <!doctype html>
    <html><body style="margin:0;background:#0f1722;font-family:-apple-system,BlinkMacSystemFont,sans-serif;color:#eef3f8;padding:18px;box-sizing:border-box;">
      <div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:10px;">
        <div style="font-size:18px;font-weight:700;">UX-POLISH-01 Real-Data Comparison at 1920×1080 — Adaptive Inspector Reading Measure</div>
        <div style="font-size:13px;color:#9eb3c8;">Left: data-evidence-density="compact" (800px cap) · Right: data-evidence-density="rich" (980px cap)</div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;">
        <div>
          <div style="font-size:13px;font-weight:600;padding:6px 10px;background:#1d2c40;border-radius:6px 6px 0 0;border:1px solid #304763;">${leftLabel}</div>
          <img src="data:image/png;base64,${lB64}" style="width:100%;display:block;border:1px solid #304763;border-top:0;border-radius:0 0 6px 6px;" />
        </div>
        <div>
          <div style="font-size:13px;font-weight:600;padding:6px 10px;background:#1d2c40;border-radius:6px 6px 0 0;border:1px solid #304763;">${rightLabel}</div>
          <img src="data:image/png;base64,${rB64}" style="width:100%;display:block;border:1px solid #304763;border-top:0;border-radius:0 0 6px 6px;" />
        </div>
      </div>
      <div style="margin-top:12px;display:grid;grid-template-columns:1fr 1fr;gap:16px;">
        <div>
          <div style="font-size:12px;color:#9eb3c8;margin-bottom:4px;">Right-pane Inspector crop (compact 800px):</div>
          <div style="overflow:hidden;border:1px solid #304763;border-radius:6px;height:440px;">
            <img src="data:image/png;base64,${lB64}" style="width:142%;margin-left:-38%;margin-top:-8%;display:block;" />
          </div>
        </div>
        <div>
          <div style="font-size:12px;color:#9eb3c8;margin-bottom:4px;">Right-pane Inspector crop (rich 980px):</div>
          <div style="overflow:hidden;border:1px solid #304763;border-radius:6px;height:440px;">
            <img src="data:image/png;base64,${rB64}" style="width:142%;margin-left:-38%;margin-top:-8%;display:block;" />
          </div>
        </div>
      </div>
    </body></html>
  `);
  await sleep(150);
  await p.screenshot({ path: outPath, fullPage: true });
  await p.close();
}

// ---------------------------------------------------------------------------
// Main Verification Runner
// ---------------------------------------------------------------------------
const metrics = {
  meta: {
    timestamp: new Date().toISOString(),
    targetOrigin: BASE_ORIGIN,
    nodeVersion: process.version,
    chromeVersion: null,
    zoomMethod: 'Playwright browserContext { viewport: { width: round(W/1.25), height: round(H/1.25) }, deviceScaleFactor: 1.25 } — CSS layout pixels for 1280/1440/1920 @ 125% = 1024×576, 1152×720, 1536×864 (excludes browser window chrome; base DPR 1x).',
    concurrencyGuard: 'Sequential UI searches with >= 180ms spacing (global BFF concurrency = 1)',
    readOnly: true,
    secretsPersisted: false,
  },
  suite1_flagOffAndHarness: {},
  suite2_dashboardRegression: {},
  suite3_qifteFlagship: {},
  suite4_multiProjectAndPolish: {},
  suite5_viewportZoomMatrix: {},
  suite6_embeddedRpIframe: {},
  suite7_localeThemeDensityA11y: {},
  screenshots: [],
};

async function snap(page, filename) {
  const full = path.join(SHOTS_DIR, filename);
  await page.screenshot({ path: full });
  metrics.screenshots.push(filename);
  console.log(`  [shot] ${filename}`);
}

async function main() {
  console.log('Authenticating read-only staging viewer in-memory...');
  const token = await obtainViewerToken();

  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ['--no-proxy-server', '--disable-gpu', '--no-first-run', '--no-default-browser-check'],
  });
  metrics.meta.chromeVersion = browser.version();
  console.log('Chrome version:', browser.version());

  try {
    // =========================================================================
    // SUITE 1: Zero Prototype Harness & Flag-Off Verification (risk & trading)
    // =========================================================================
    console.log('\n=== Suite 1: Flag-Off Zero-UI (risk, trading) & Hash Check ===');
    {
      const ctx = await createAuthContext(browser, token, { width: 1440, height: 900 });
      const page = await ctx.newPage();
      const tr = attachTrackers(page);

      // Quick note check on legacy hash syntax `#project=risk` vs actual `#/project/risk/overview`
      await page.goto(`${BASE_ORIGIN}/portfolio/#project=risk`, { waitUntil: 'networkidle', timeout: 20000 }).catch(() => {});
      const legacyHashView = await page.evaluate(() => ({
        hash: location.hash,
        hasPjRoot: Boolean(document.querySelector('.pj-root')),
        title: document.querySelector('h1')?.textContent?.trim() || '',
      }));

      tr.reset();
      await gotoProject(page, 'risk', 'overview');
      const btnCount = await page.locator('[data-testid="pj-open-cross-search-btn"]').count();
      const input = page.locator('#pj-global-search');
      const hasInput = (await input.count()) === 1;
      await input.focus();
      await sleep(150);
      const popCount = await page.locator('[data-testid="pj-cross-search-popover"]').count();
      const hasSearchAcrossText = await page.evaluate(() => (document.body.innerText || '').includes('Search across launches'));
      await snap(page, 's2_risk_flag_off_1440.png');

      await page.keyboard.press('Shift+Enter');
      await sleep(150);
      const modalAfterShiftEnter = await page.locator('[data-testid="fte-dialog"]').count();

      await input.blur();
      await page.keyboard.press('Alt+Shift+F');
      await sleep(150);
      const modalAfterAltShiftF = await page.locator('[data-testid="fte-dialog"]').count();

      // Test `/` local shortcut + instant filter on risk Failures
      await gotoProject(page, 'risk', 'failures');
      const initialFailRows = await page.locator('[data-testid="failures-table"] tbody tr').count();
      await page.keyboard.press('/');
      await sleep(80);
      const slashFocusedId = await page.evaluate(() => document.activeElement?.id || '');
      await page.keyboard.type('zzzz_nomatch_local_check');
      await sleep(200);
      const filteredFailRows = await page.locator('[data-testid="failures-table"] tbody tr').count();
      const zeroMatchCtaOnDisabled = await page.locator('[data-testid="pj-failures-zero-match-cta"]').count();

      const lazyChunksRisk = tr.searchChunkRequests().map((r) => r.url);
      const loadedScriptsRisk = await page.evaluate(() =>
        [...document.querySelectorAll('script[src], link[rel="stylesheet"]')].map((e) => e.src || e.href),
      );
      const execApiOnRisk = tr.requests.filter((r) => r.url.includes('/executions/')).map((r) => r.url);

      // Also check `trading`
      await gotoProject(page, 'trading', 'overview');
      const tradingBtnCount = await page.locator('[data-testid="pj-open-cross-search-btn"]').count();

      metrics.suite1_flagOffAndHarness = {
        legacyHashCheck: legacyHashView,
        risk: {
          btnCount,
          hasGlobalSearch: hasInput,
          popoverOnFocus: popCount,
          hasSearchAcrossText,
          modalAfterShiftEnter,
          modalAfterAltShiftF,
          slashFocusedId,
          initialFailRows,
          filteredFailRows,
          zeroMatchCtaOnDisabled,
          execApiCalls: execApiOnRisk.length,
          lazySearchChunksFetched: lazyChunksRisk,
          loadedAssetsCount: loadedScriptsRisk.length,
          loadedAssets: loadedScriptsRisk.map((u) => u.replace(BASE_ORIGIN, '')),
          consoleErrors: tr.consoleErrors,
          pageErrors: tr.pageErrors,
          failedResponses: tr.failedResponses,
        },
        trading: { btnCount: tradingBtnCount },
      };
      console.log('  risk flag-off:', JSON.stringify({ btnCount, popCount, modalAfterShiftEnter, modalAfterAltShiftF, slashFocusedId, zeroMatchCtaOnDisabled, execApi: execApiOnRisk.length, lazyChunks: lazyChunksRisk.length, errs: tr.consoleErrors.length + tr.pageErrors.length + tr.failedResponses.length }));
      await ctx.close();
    }

    // =========================================================================
    // SUITE 2: Existing Dashboard Regression (clearing & qi-ui-stress-validation)
    // =========================================================================
    console.log('\n=== Suite 2: Existing Dashboard Regression (clearing & stress) ===');
    {
      const ctx = await createAuthContext(browser, token, { width: 1440, height: 900 });
      const page = await ctx.newPage();
      const tr = attachTrackers(page);

      const clearingTabs = {};
      for (const mode of ['overview', 'failures', 'compare', 'stability']) {
        await gotoProject(page, 'clearing', mode);
        clearingTabs[mode] = await page.evaluate(() => ({
          hash: location.hash,
          docOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          hasCrossBtn: Boolean(document.querySelector('[data-testid="pj-open-cross-search-btn"]')),
          bodyLen: (document.body.innerText || '').trim().length,
          tables: document.querySelectorAll('table').length,
        }));
      }

      // Context invariance test on clearing -> failures with active local filter
      await gotoProject(page, 'clearing', 'failures');
      await page.keyboard.press('/');
      await page.keyboard.type('settlement');
      await sleep(200);
      const captureCtx = () =>
        page.evaluate(() => {
          const selects = [...document.querySelectorAll('.pj-context-bar select, .pj-topbar select')].map((s) => ({
            aria: s.getAttribute('aria-label'),
            value: s.value,
          }));
          const activeTab = document.querySelector('.pj-mode-nav [aria-current="page"], .pj-mode-nav .is-active')?.textContent?.trim() || '';
          const anchorText = document.querySelector('.pj-anchor-bar, [class*="anchor"]')?.textContent?.trim()?.slice(0, 140) || '';
          const q = document.querySelector('#pj-global-search')?.value || '';
          const failRows = document.querySelectorAll('[data-testid="failures-table"] tbody tr').length;
          return { hash: location.hash, activeTab, selects, anchorText, q, failRows };
        });

      const before = await captureCtx();
      await openSearchModal(page);
      const modalPrefillQuery = await page.locator('[data-testid="fte-query-input"]').inputValue();
      const harnessClearing = await checkZeroHarness(page);

      // Run a real query (clear prefilled query so we get multiple launches, pick non-anchor launch if available)
      await page.fill('[data-testid="fte-query-input"]', '');
      await selectStatus(page, ['FAILED']);
      await selectWindow(page, '90d');
      await runSearchAndWait(page);
      const clearingRowsCount = await page.locator('[data-testid="fte-results-table"] tbody tr[data-testid^="fte-row-"]').count();
      // Open last row (most likely non-anchor older launch)
      let openedLaunch = null;
      if (clearingRowsCount > 0) {
        const lastIdx = clearingRowsCount - 1;
        const link = page.locator('[data-testid="fte-results-table"] tbody tr[data-testid^="fte-row-"]').nth(lastIdx).locator('button[data-testid^="fte-row-link-"]');
        openedLaunch = await link.getAttribute('data-testid');
        await waitForEvidence(page, () => link.click());
      }
      // Close modal via close button
      await page.click('[data-testid="fte-close-btn"]');
      await page.waitForSelector('[data-testid="fte-dialog"]', { state: 'detached', timeout: 5000 });
      await sleep(150);
      const after = await captureCtx();

      const contextIdentical = JSON.stringify(before) === JSON.stringify(after);

      // Quick smoke on qi-ui-stress-validation Overview & Failures
      const stressTabs = {};
      for (const mode of ['overview', 'failures']) {
        await gotoProject(page, 'qi-ui-stress-validation', mode);
        stressTabs[mode] = await page.evaluate(() => ({
          hash: location.hash,
          docOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          hasCrossBtn: Boolean(document.querySelector('[data-testid="pj-open-cross-search-btn"]')),
        }));
      }

      metrics.suite2_dashboardRegression = {
        clearingTabs,
        modalPrefillFromSharedQ: modalPrefillQuery,
        clearingHarness: harnessClearing,
        openedDetailOnClearing: openedLaunch,
        before,
        after,
        contextIdentical,
        stressTabs,
        consoleErrors: tr.consoleErrors,
        pageErrors: tr.pageErrors,
        failedResponses: tr.failedResponses.filter((f) => f.status !== 429),
        live429ResponsesInSuite3: tr.failedResponses.filter((f) => f.status === 429).length,
        forbiddenParams: tr.forbiddenParamRequests().length,
      };
      console.log('  clearing regression:', JSON.stringify({ contextIdentical, prefill: modalPrefillQuery, rows: clearingRowsCount, harnessClean: harnessClearing.clean, errs: tr.consoleErrors.length + tr.pageErrors.length + tr.failedResponses.length }));
      await ctx.close();
    }

    // =========================================================================
    // SUITE 3: Real-Data Flagship Walkthrough (qi-fte-poc, Strategy A+, 540 launches)
    // =========================================================================
    console.log('\n=== Suite 3: qi-fte-poc Flagship Walkthrough ===');
    {
      const ctx = await createAuthContext(browser, token, { width: 1440, height: 900 });
      const page = await ctx.newPage();
      const tr = attachTrackers(page);

      await gotoProject(page, 'qi-fte-poc', 'overview');

      // 3a. Entry paths + focus restore + ARIA + inert
      const entryChecks = {};
      // (i) Option 2 icon button
      await page.click('[data-testid="pj-open-cross-search-btn"]');
      await page.waitForSelector('[data-testid="fte-dialog"]');
      const ariaState = await page.evaluate(() => {
        const dlg = document.querySelector('[data-testid="fte-dialog"]');
        const root = document.querySelector('.pj-root');
        return {
          role: dlg?.getAttribute('role'),
          ariaModal: dlg?.getAttribute('aria-modal'),
          ariaLabelledBy: dlg?.getAttribute('aria-labelledby'),
          hasTitleEl: Boolean(dlg?.getAttribute('aria-labelledby') && document.getElementById(dlg.getAttribute('aria-labelledby'))),
          pjRootInert: root?.hasAttribute('inert') || root?.inert === true,
          pjRootAriaHidden: root?.getAttribute('aria-hidden'),
        };
      });
      const lazyLoadedNow = tr.searchChunkRequests().map((r) => r.url.replace(BASE_ORIGIN, ''));
      const harnessQifte = await checkZeroHarness(page);
      await page.keyboard.press('Escape');
      await page.waitForSelector('[data-testid="fte-dialog"]', { state: 'detached' });
      const afterCloseState = await page.evaluate(() => ({
        activeTestId: document.activeElement?.getAttribute('data-testid') || document.activeElement?.id || document.activeElement?.tagName,
        pjRootInert: document.querySelector('.pj-root')?.hasAttribute('inert') || false,
        pjRootAriaHidden: document.querySelector('.pj-root')?.getAttribute('aria-hidden'),
      }));
      entryChecks.button = { opened: true, ariaState, afterCloseState, lazyLoadedNow };

      // (ii) Focus popover CTA
      await page.focus('#pj-global-search');
      await sleep(120);
      const popVis = await page.locator('[data-testid="pj-cross-search-popover"]').isVisible();
      await page.click('[data-testid="pj-cross-search-popover-btn"]');
      await page.waitForSelector('[data-testid="fte-dialog"]');
      await page.keyboard.press('Escape');
      await page.waitForSelector('[data-testid="fte-dialog"]', { state: 'detached' });
      entryChecks.popoverCta = { popoverVisible: popVis, opened: true };

      // (iii) Shift+Enter from #pj-global-search
      await page.focus('#pj-global-search');
      await page.keyboard.press('Shift+Enter');
      await page.waitForSelector('[data-testid="fte-dialog"]');
      await page.keyboard.press('Escape');
      await page.waitForSelector('[data-testid="fte-dialog"]', { state: 'detached' });
      entryChecks.shiftEnter = { opened: true };

      // (iv) Alt+Shift+F global shortcut
      await page.locator('#pj-global-search').blur();
      await page.keyboard.press('Alt+Shift+F');
      await page.waitForSelector('[data-testid="fte-dialog"]');
      await page.keyboard.press('Escape');
      await page.waitForSelector('[data-testid="fte-dialog"]', { state: 'detached' });
      entryChecks.altShiftF = { opened: true };

      // (v) Zero-local-match CTA on Failures
      await gotoProject(page, 'qi-fte-poc', 'failures');
      await page.keyboard.press('/');
      await page.keyboard.type('zzzz_no_local_match_999');
      await sleep(250);
      const zeroCtaVis = await page.locator('[data-testid="pj-failures-zero-match-cta"]').isVisible().catch(() => false);
      let zeroCtaOpened = false;
      if (zeroCtaVis) {
        const zeroBtn = page.locator('[data-testid="pj-failures-zero-match-cta"] button').first();
        await zeroBtn.click();
        await page.waitForSelector('[data-testid="fte-dialog"]');
        zeroCtaOpened = true;
        await page.keyboard.press('Escape');
        await page.waitForSelector('[data-testid="fte-dialog"]', { state: 'detached' });
      }
      await page.fill('#pj-global-search', '');
      await sleep(150);
      entryChecks.zeroLocalMatchCta = { visible: zeroCtaVis, opened: zeroCtaOpened };

      // 3b. Open modal & inspect Facet Autocomplete (Launch vs Case separated, zero counts)
      await openSearchModal(page);
      await sleep(300);
      const searchBeforeEdit = tr.searchRequests().length;
      await page.click('[data-testid="fte-pill-lattr"]');
      await page.waitForSelector('[data-testid="fte-popover-lattr"]');
      await page.focus('[data-testid="fte-lattr-input"]');
      await sleep(450);
      const launchFacetsInfo = await page.evaluate(() => {
        const pop = document.querySelector('[data-testid="fte-popover-lattr"]');
        const sug = document.querySelector('[data-testid="fte-lattr-suggestions"]');
        const items = sug ? [...sug.querySelectorAll('button, [role="option"], li')].map((e) => e.textContent.trim()) : [];
        const hasCounts = items.some((t) => /\(\d+\)|\b\d+\s*(items|launches|matches)\b/i.test(t));
        const cue = document.querySelector('[data-testid="fte-launch-logic-cue"]')?.textContent?.trim() || '';
        return { popText: (pop?.innerText || '').slice(0, 320), count: items.length, sample: items.slice(0, 6), hasCounts, cue };
      });
      await snap(page, 's2_facets_popover_1440.png');
      // Type pf.env: to fetch value suggestions
      await page.fill('[data-testid="fte-lattr-input"]', 'pf.env:');
      await sleep(450);
      const launchValSug = await page.evaluate(() => {
        const sug = document.querySelector('[data-testid="fte-lattr-suggestions"]');
        return sug ? [...sug.querySelectorAll('button, [role="option"], li')].map((e) => e.textContent.trim()) : [];
      });
      // Add pf.env:sit and pf.env:uat (compound OR!)
      await addLaunchTag(page, 'pf.env:sit');
      await addLaunchTag(page, 'pf.env:uat');
      await closeAnyPopover(page);

      // Inspect Case facets
      await page.click('[data-testid="fte-pill-iattr"]');
      await page.waitForSelector('[data-testid="fte-popover-iattr"]');
      await page.focus('[data-testid="fte-iattr-input"]');
      await sleep(350);
      const caseFacetsInfo = await page.evaluate(() => {
        const sug = document.querySelector('[data-testid="fte-iattr-suggestions"]');
        const items = sug ? [...sug.querySelectorAll('button, [role="option"], li')].map((e) => e.textContent.trim()) : [];
        const hasCounts = items.some((t) => /\(\d+\)|\b\d+\s*(items|launches|matches)\b/i.test(t));
        const cue = document.querySelector('[data-testid="fte-case-logic-cue"]')?.textContent?.trim() || '';
        return { count: items.length, sample: items.slice(0, 6), hasCounts, cue };
      });
      await addCaseTag(page, 'layer:api'); // check if layer:api or priority:p1 yields rows; wait let's use component or priority after checking
      await closeAnyPopover(page);

      // 3c. Select Status FAILED + Window 30d and verify ZERO queries while editing!
      await selectStatus(page, ['FAILED']);
      await selectWindow(page, '30d');
      const searchDuringEdit = tr.searchRequests().length - searchBeforeEdit;
      const draftBeforeSubmit = await page.evaluate(() => ({
        dirtyVisible: Boolean(document.querySelector('[data-testid="fte-dirty-indicator"]')),
        dirtyText: document.querySelector('[data-testid="fte-dirty-indicator"]')?.textContent?.trim() || '',
        chipsText: document.querySelector('[data-testid="fte-active-chips"]')?.innerText?.replace(/\s+/g, ' ').trim() || '',
        orChipCount: document.querySelectorAll('.fte-or-chip').length,
        andSepCount: document.querySelectorAll('.fte-op-and').length,
      }));

      // Remove layer:api (we don't know if layer:api exists) and add priority:p0? Let's just run with pf.env:sit OR pf.env:uat + component:margin-calc? First remove layer:api if zero, actually let's test priority:p1 which we verified exists!
      await page.click('[data-testid="fte-reset-btn"]');
      await sleep(100);
      const searchBeforeEdit2 = tr.searchRequests().length;
      await selectStatus(page, ['FAILED']);
      await selectWindow(page, '30d');
      await addLaunchTag(page, 'pf.env:sit');
      await addLaunchTag(page, 'pf.env:uat');
      await closeAnyPopover(page);
      await addCaseTag(page, 'priority:p2');
      await closeAnyPopover(page);
      const zeroWhileEditing = tr.searchRequests().length - searchBeforeEdit2 === 0;

      // Capture draft/applied OR chip visual after running search
      const evBeforeSearch = tr.evidenceRequests().length;
      await runSearchAndWait(page);
      const evAfterSearch = tr.evidenceRequests().length;
      const zeroBatchPrefetch = evAfterSearch - evBeforeSearch === 0;

      const orChipsMetrics = await page.evaluate(() => {
        const track = document.querySelector('[data-testid="fte-active-chips"]');
        const lChips = [...(track?.querySelectorAll('[class*="launch"]') || [])].map((e) => e.textContent.replace(/\s+/g, ' ').trim());
        const cChips = [...(track?.querySelectorAll('[class*="item"], [class*="case"]') || [])].map((e) => e.textContent.replace(/\s+/g, ' ').trim());
        const hasCompoundOr = Boolean(track && /\bOR\b/i.test(track.innerText));
        const hasAndSep = Boolean(track && /\bAND\b/i.test(track.innerText));
        const lBadgeTexts = [...document.querySelectorAll('[data-testid="fte-active-chips"] .fte-chip-lvl, [data-testid="fte-results-table"] .fte-rtag-lvl')].slice(0, 6).map((e) => e.textContent.trim());
        const summary = document.querySelector('[data-testid="fte-summary"]')?.textContent?.trim() || '';
        const footer = document.querySelector('[data-testid="fte-page-info"]')?.textContent?.trim() || '';
        const header = document.querySelector('.fte-header')?.innerText || '';
        // Count how many times the total numeric string (e.g. 500 or 2,000) appears across summary/footer/header
        const m = summary.match(/[\d,]+/);
        const totalTok = m ? m[0] : null;
        const occurrences = totalTok
          ? [header, summary, document.querySelector('[data-testid="fte-coverage-badge"]')?.textContent || '', footer]
              .reduce((acc, s) => acc + (s.split(totalTok).length - 1), 0)
          : 0;
        const rows = document.querySelectorAll('[data-testid="fte-results-table"] tbody tr[data-testid^="fte-row-"]').length;
        const hasNext = !document.querySelector('[data-testid="fte-page-next"]')?.disabled;
        return {
          trackText: track?.innerText?.replace(/\s+/g, ' ').trim() || '',
          lChips,
          cChips,
          hasCompoundOr,
          hasAndSep,
          lBadgeTexts,
          summary,
          footer,
          totalTok,
          totalOccurrencesInChrome: occurrences,
          rows,
          hasNext,
        };
      });
      await snap(page, 's2_qifte_or_chips_1440.png');

      // Test single-branch OR chip removal + Discard draft restore (zero network!)
      const searchBeforeBranchRm = tr.searchRequests().length;
      const branchRmBtn = page.locator('[data-testid="fte-active-chips"] .fte-or-chip button[aria-label*="sit" i], [data-testid="fte-active-chips"] .fte-or-chip button').first();
      let branchRemoveCheck = { found: false };
      if ((await branchRmBtn.count()) > 0) {
        await branchRmBtn.click();
        await sleep(120);
        const afterRm = await page.evaluate(() => ({
          trackText: document.querySelector('[data-testid="fte-active-chips"]')?.innerText?.replace(/\s+/g, ' ').trim() || '',
          dirty: Boolean(document.querySelector('[data-testid="fte-dirty-indicator"]')),
          hasDiscard: Boolean(document.querySelector('[data-testid="fte-discard-draft-btn"]')),
        }));
        if (afterRm.hasDiscard) {
          await page.click('[data-testid="fte-discard-draft-btn"]');
          await sleep(120);
        }
        const afterDiscard = await page.evaluate(() => ({
          trackText: document.querySelector('[data-testid="fte-active-chips"]')?.innerText?.replace(/\s+/g, ' ').trim() || '',
          dirty: Boolean(document.querySelector('[data-testid="fte-dirty-indicator"]')),
        }));
        branchRemoveCheck = {
          found: true,
          afterRm,
          afterDiscard,
          zeroQueriesFired: tr.searchRequests().length - searchBeforeBranchRm === 0,
        };
      }

      // 3d. Heavy chip tray overflow test (TC-UX-014)
      await addLaunchTag(page, 'pf.stream:poc-eq_cash');
      await addLaunchTag(page, 'pf.stream:poc-fx_fwd');
      await addLaunchTag(page, 'pf.run_type:regression');
      await addLaunchTag(page, 'pf.poc_tier:tier1');
      await closeAnyPopover(page);
      await addCaseTag(page, 'component:margin-calc');
      await addCaseTag(page, 'instrument_type:swap');
      await closeAnyPopover(page);
      await sleep(150);
      const overflowCheck = await page.evaluate(() => {
        const track = document.querySelector('[data-testid="fte-active-chips"]');
        const btn = document.querySelector('[data-testid="fte-chips-overflow-btn"]');
        const kids = track ? [...track.children] : [];
        let seenHidden = false;
        let anyVisAfterHidden = false;
        for (const k of kids) {
          if (k === btn || k.contains(btn)) continue;
          const hidden = getComputedStyle(k).display === 'none' || k.hasAttribute('hidden') || k.getBoundingClientRect().width === 0;
          if (hidden) seenHidden = true;
          else if (seenHidden && !k.className.includes('overflow')) anyVisAfterHidden = true;
        }
        const visKids = kids.filter((k) => k !== btn && !k.contains(btn) && getComputedStyle(k).display !== 'none' && k.getBoundingClientRect().width > 0);
        const lastText = visKids.length ? visKids[visKids.length - 1].textContent.trim() : '';
        const b3 = document.querySelector('.fte-band-facets, .fte-band-chips');
        return {
          overflowBtnVisible: Boolean(btn && btn.getBoundingClientRect().width > 0),
          overflowBtnText: btn?.textContent?.trim() || null,
          anyVisAfterHidden,
          lastVisibleChipText: lastText,
          trailingOrphanAnd: /^(AND|且)$/i.test(lastText),
          band3H: b3 ? Math.round(b3.getBoundingClientRect().height) : null,
        };
      });
      if (overflowCheck.overflowBtnVisible) {
        await page.click('[data-testid="fte-chips-overflow-btn"]');
        await sleep(100);
        overflowCheck.popoverVisible = await page.locator('[data-testid="fte-chips-overflow-popover"]').isVisible().catch(() => false);
        await page.keyboard.press('Escape');
      }
      // Discard heavy draft back to applied query (zero network!)
      if ((await page.locator('[data-testid="fte-discard-draft-btn"]').count()) > 0) {
        await page.click('[data-testid="fte-discard-draft-btn"]');
        await sleep(120);
      }

      // Switch to 50/page if needed, ensure >= 3 pages (FAILED + pf.env:sit OR pf.env:uat + 30d gives 2000 rows = 40 pages @ 50/page)
      const currentPageInfo = await page.locator('[data-testid="fte-page-info"]').textContent().catch(() => null);
      await page.click('[data-testid="fte-reset-btn"]');
      await sleep(80);
      await selectStatus(page, ['FAILED']);
      await selectWindow(page, '30d');
      await addLaunchTag(page, 'pf.env:sit');
      await addLaunchTag(page, 'pf.env:uat');
      await closeAnyPopover(page);
      await runSearchAndWait(page);
      // Set page size to 50
      await selectPageSize50(page);
      const p1Geo = await measureBrowseGeometry(page);

      // 3e. Pagination to Page 3 + opaque cursor + client cache check
      const reqCountBeforeP2 = tr.searchRequests().length;
      const p2Res = await waitForPageClick(page, 'fte-page-next');
      const p2Url = sanitizeString(p2Res.url());

      const p3Res = await waitForPageClick(page, 'fte-page-next');
      const p3Url = sanitizeString(p3Res.url());
      const p3Info = await page.locator('[data-testid="fte-page-info"]').textContent();

      // Previous page -> MUST serve from client session cache (0 network requests!)
      const reqBeforePrev = tr.searchRequests().length;
      await page.click('[data-testid="fte-page-prev"]');
      await sleep(250);
      const reqAfterPrev = tr.searchRequests().length;
      const p2InfoCached = await page.locator('[data-testid="fte-page-info"]').textContent();

      // Forward back to Page 3 -> check if cached too
      const reqBeforeNextBack = tr.searchRequests().length;
      await page.click('[data-testid="fte-page-next"]');
      await sleep(350);
      const reqAfterNextBack = tr.searchRequests().length;
      await page.waitForSelector('[data-testid="fte-loading-bar"]', { state: 'detached', timeout: 10000 }).catch(() => {});

      const paginationCheck = {
        p1Info: currentPageInfo?.trim(),
        p2HasOpaqueCursor: /[?&]cursor=s\d+\./i.test(p2Url) || /[?&]cursor=[^&]{10,}/i.test(p2Url),
        p3HasOpaqueCursor: /[?&]cursor=s\d+\./i.test(p3Url) || /[?&]cursor=[^&]{10,}/i.test(p3Url),
        p2HasLaunchIdsParam: /launchIds|launchSnapshotIds/i.test(p2Url),
        p3HasLaunchIdsParam: /launchIds|launchSnapshotIds/i.test(p3Url),
        p3Info: p3Info?.trim(),
        prevServedFromCache: reqAfterPrev === reqBeforePrev,
        prevExtraRequests: reqAfterPrev - reqBeforePrev,
        p2InfoCached: p2InfoCached?.trim(),
        nextRevisitExtraRequests: reqAfterNextBack - reqBeforeNextBack,
        totalSearchReqsP1ToP3: tr.searchRequests().length - reqCountBeforeP2,
      };

      // 3f. Uncommitted draft + scrollTop on Page 3 -> 3 consecutive exact details -> 6-point restore!
      await page.fill('[data-testid="fte-query-input"]', 'uncommitted_draft_token');
      await sleep(100);
      const targetScrollTop = await page.evaluate(() => {
        const sc = document.querySelector('[data-testid="fte-table-scroll"]');
        sc.scrollTop = 210;
        return sc.scrollTop;
      });
      await sleep(100);
      const appliedChipsBeforeOpen = await page.locator('[data-testid="fte-active-chips"]').innerText();
      const pageSizeBefore = await page.locator('[data-testid="fte-page-size-select"]').inputValue();
      const sortBefore = await page.locator('[data-testid="fte-sort-select"]').inputValue();

      // Detail #1: click scenario-name button on visible row index 6
      const row6 = page.locator('[data-testid="fte-results-table"] tbody tr[data-testid^="fte-row-"]').nth(6);
      const row6TestId = await row6.getAttribute('data-testid');
      const row6Link = row6.locator('button[data-testid^="fte-row-link-"]');
      const row6LinkTestId = await row6Link.getAttribute('data-testid');
      const row6Title = (await row6Link.textContent())?.trim();

      const evRes1 = await waitForEvidence(page, () => row6Link.click());
      const ev1Url = sanitizeString(evRes1.url());
      const split1Info = await page.evaluate(() => ({
        title: document.querySelector('[data-testid="fte-inspector-title"]')?.textContent?.trim(),
        identity: document.querySelector('[data-testid="fte-inspector-identity"]')?.textContent?.trim(),
        pos: document.querySelector('[data-testid="fte-inspector-pos"]')?.textContent?.trim(),
        rpHref: document.querySelector('[data-testid="fte-inspector-rp-link"]')?.getAttribute('href'),
        previewNote: document.querySelector('[data-testid="fte-preview-notice"]')?.textContent?.trim() || null,
        exclNotice: document.querySelector('[data-testid="fte-excl-notice"]')?.textContent?.trim() || null,
        pageSiblings: document.querySelector('[data-testid="fte-page-siblings"]')?.textContent?.trim() || null,
      }));
      await snap(page, 's2_qifte_split_p3_1440.png');
      const splitP3Geo = await measureSplitGeometry(page);

      // Check real DIV-09 page-local duplicate sibling on Page 3 if present (e.g. TC-DUP-001)
      let realSiblingCheck = { found: false };
      const dupCard = page.locator('[data-testid="fte-split-list"] [data-testid^="fte-row-"]', { hasText: /TC-DUP|2× ID|duplicate identity/i }).first();
      if ((await dupCard.count()) > 0) {
        await waitForEvidence(page, () => dupCard.locator('button[data-testid^="fte-row-link-"]').click());
        await sleep(180);
        realSiblingCheck = await page.evaluate(() => {
          const panel = document.querySelector('[data-testid="fte-page-siblings"]');
          const viewBtn = panel?.querySelector('[data-testid^="fte-view-sibling-"]');
          return {
            found: true,
            panelVisible: Boolean(panel),
            panelText: panel?.innerText?.replace(/\s+/g, ' ').trim()?.slice(0, 260) || null,
            hasViewBtn: Boolean(viewBtn),
            firstViewTestId: viewBtn?.getAttribute('data-testid') || null,
            activeTitle: document.querySelector('[data-testid="fte-inspector-title"]')?.textContent?.trim(),
            activeIdentity: document.querySelector('[data-testid="fte-inspector-identity"]')?.textContent?.trim(),
          };
        });
        if (realSiblingCheck.hasViewBtn) {
          const beforeId = realSiblingCheck.activeIdentity;
          await waitForEvidence(page, () => page.click(`[data-testid="${realSiblingCheck.firstViewTestId}"]`));
          realSiblingCheck.afterJumpIdentity = (await page.locator('[data-testid="fte-inspector-identity"]').textContent())?.trim();
          realSiblingCheck.jumpedToSibling = realSiblingCheck.afterJumpIdentity !== beforeId;
        }
        // Re-select row 6 so the 6-point return focus check compares accurately to row6LinkTestId!
        const r6Split = page.locator(`[data-testid="${row6LinkTestId}"]`);
        if ((await r6Split.count()) > 0) {
          await waitForEvidence(page, () => r6Split.click());
        }
      }

      // Return to Browse via Back button -> check ALL 6 items + zero re-search!
      const reqBeforeBack = tr.searchRequests().length;
      await page.click('[data-testid="fte-back-to-results"]');
      await page.waitForSelector('[data-testid="fte-results-table"]');
      await sleep(200);
      const return6Pt = await page.evaluate((expectedScroll) => {
        const sc = document.querySelector('[data-testid="fte-table-scroll"]');
        return {
          draftQuery: document.querySelector('[data-testid="fte-query-input"]')?.value,
          dirtyVisible: Boolean(document.querySelector('[data-testid="fte-dirty-indicator"]')),
          chipsText: document.querySelector('[data-testid="fte-active-chips"]')?.innerText,
          pageInfo: document.querySelector('[data-testid="fte-page-info"]')?.textContent?.trim(),
          pageSize: document.querySelector('[data-testid="fte-page-size-select"]')?.value,
          sort: document.querySelector('[data-testid="fte-sort-select"]')?.value,
          scrollTop: sc ? Math.round(sc.scrollTop) : null,
          scrollDeltaPx: sc ? Math.round(Math.abs(sc.scrollTop - expectedScroll)) : null,
          activeElementTestId: document.activeElement?.getAttribute('data-testid') || null,
        };
      }, targetScrollTop);
      return6Pt.expectedRowLinkTestId = row6LinkTestId;
      return6Pt.focusExactMatch = return6Pt.activeElementTestId === row6LinkTestId;
      return6Pt.chipsMatch = return6Pt.chipsText === appliedChipsBeforeOpen;
      return6Pt.pageSizeMatch = return6Pt.pageSize === pageSizeBefore;
      return6Pt.sortMatch = return6Pt.sort === sortBefore;
      return6Pt.zeroResearch = tr.searchRequests().length === reqBeforeBack;

      // Safe Browse row dblclick checks (FINAL-03)
      const row7 = page.locator('[data-testid="fte-results-table"] tbody tr[data-testid^="fte-row-"]').nth(7);
      const row7Sel = row7.locator('.fte-selectable').first();
      let selectableBlocked = null;
      if ((await row7Sel.count()) > 0) {
        await row7Sel.dblclick();
        await sleep(180);
        selectableBlocked = (await page.locator('[data-testid="fte-inspector"]').count()) === 0;
      }
      // Check dblclick on RP link does NOT open inspector (intercept popup click safely via JS event prevention check)
      const rpLinkBlocked = await page.evaluate(() => {
        const tr7 = document.querySelectorAll('[data-testid="fte-results-table"] tbody tr[data-testid^="fte-row-"]')[7];
        const a = tr7?.querySelector('a[href]');
        if (!a) return null;
        const cancelNav = (e) => e.preventDefault();
        a.addEventListener('click', cancelNav, { once: true });
        a.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
        return !document.querySelector('[data-testid="fte-inspector"]');
      });
      // Detail #2: Safe dblclick on plain <td> cell (Executed column tds[2]) of Row 7
      const row7Title = (await row7.locator('button[data-testid^="fte-row-link-"]').textContent())?.trim();
      await waitForEvidence(page, () => row7.locator('td').nth(2).dblclick());
      const detail2Check = await page.evaluate(() => ({
        inspectorOpen: Boolean(document.querySelector('[data-testid="fte-inspector"]')),
        title: document.querySelector('[data-testid="fte-inspector-title"]')?.textContent?.trim(),
        selectionText: window.getSelection()?.toString() || '',
      }));

      // Detail #3: Full-card Split single click on Row 8 (guarding .fte-selectable first!)
      const splitCard8 = page.locator('[data-testid="fte-split-list"] [data-testid^="fte-row-"]').nth(8);
      const card8Cursor = await splitCard8.evaluate((el) => getComputedStyle(el).cursor);
      const card8Sel = splitCard8.locator('.fte-selectable').first();
      let splitSelectableBlocked = null;
      if ((await card8Sel.count()) > 0) {
        const beforeId = await page.locator('[data-testid="fte-inspector-identity"]').textContent();
        await card8Sel.click();
        await sleep(180);
        const afterId = await page.locator('[data-testid="fte-inspector-identity"]').textContent();
        splitSelectableBlocked = beforeId === afterId;
      }
      const row8Title = (await splitCard8.locator('button[data-testid^="fte-row-link-"]').textContent())?.trim();
      await waitForEvidence(page, () => splitCard8.click({ position: { x: 18, y: 46 } }));
      const detail3Title = (await page.locator('[data-testid="fte-inspector-title"]').textContent())?.trim();

      // Rapid J/K stepping (AbortController race protection)
      await page.locator('[data-testid="fte-inspector"]').focus().catch(() => {});
      await page.keyboard.press('j');
      await sleep(40);
      await page.keyboard.press('j');
      await sleep(40);
      await page.keyboard.press('j');
      await sleep(40);
      await page.keyboard.press('k');
      await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
      await sleep(400);
      const afterJk = await page.evaluate(() => {
        const active = document.querySelector('[data-testid="fte-split-list"] .is-active, [data-testid="fte-split-list"] [aria-current="true"]');
        const activeTestId = active?.getAttribute('data-testid') || '';
        const itemIdFromRow = activeTestId.split('-').pop();
        const inspId = document.querySelector('[data-testid="fte-inspector-identity"]')?.textContent || '';
        const pos = document.querySelector('[data-testid="fte-inspector-pos"]')?.textContent?.trim() || '';
        return { activeTestId, itemIdFromRow, inspIdContainsItem: Boolean(itemIdFromRow && inspId.includes(itemIdFromRow)), pos };
      });

      // Alt+ArrowDown check
      const posBeforeAlt = afterJk.pos;
      await waitForEvidence(page, () => page.keyboard.press('Alt+ArrowDown'));
      const posAfterAlt = (await page.locator('[data-testid="fte-inspector-pos"]').textContent())?.trim();

      // Expand 2-col view + Copy logs + Wrap toggle + 5-layer Esc
      await page.click('[data-testid="fte-mode-expand"]');
      await sleep(200);
      const expandCheck = await page.evaluate(() => ({
        layoutMode: document.querySelector('[data-testid="fte-dialog"]')?.getAttribute('data-layout-mode'),
        dirtyBadgeInExpand: Boolean(document.querySelector('[data-testid="fte-expand-dirty-badge"]')),
        sheetW: Math.round(document.querySelector('[data-testid="fte-dialog"]')?.getBoundingClientRect().width || 0),
        hasWrapBtn: Boolean(document.querySelector('[data-testid="fte-log-wrap-toggle"]')),
        hasCopyBtn: Boolean(document.querySelector('[data-testid="fte-log-copy-btn"]')),
        docOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      }));
      await snap(page, 's2_qifte_expand_1440.png');

      // Test layered Esc: open status popover? (in Expand, header stays or hides — check!)
      const escTrace = [];
      await page.keyboard.press('Escape');
      await sleep(120);
      escTrace.push(await page.evaluate(() => document.querySelector('[data-testid="fte-dialog"]')?.getAttribute('data-layout-mode') || 'closed'));
      await page.keyboard.press('Escape');
      await sleep(120);
      escTrace.push(await page.evaluate(() => document.querySelector('[data-testid="fte-dialog"]')?.getAttribute('data-layout-mode') || 'closed'));
      // Re-open Split and test Alt+ArrowLeft back to Browse
      if (escTrace[escTrace.length - 1] === 'browse') {
        const r0 = page.locator('[data-testid="fte-results-table"] tbody tr[data-testid^="fte-row-"] button[data-testid^="fte-row-link-"]').first();
        await waitForEvidence(page, () => r0.click());
        await page.keyboard.press('Alt+ArrowLeft');
        await sleep(120);
        escTrace.push('afterAltLeft:' + (await page.evaluate(() => document.querySelector('[data-testid="fte-dialog"]')?.getAttribute('data-layout-mode') || 'closed')));
      }

      // 3g. Client-side validation checks (ZERO network fired!)
      await page.click('[data-testid="fte-reset-btn"]');
      await sleep(100);
      const reqBeforeVal = tr.searchRequests().length;
      // (i) Empty auto-14d narrowing rejection
      await page.click('[data-testid="fte-search-btn"]');
      await sleep(120);
      const valEmpty = (await page.locator('[data-testid="fte-validation-error"]').textContent().catch(() => ''))?.trim();

      // (ii) 1-char rejection
      await page.fill('[data-testid="fte-query-input"]', 'a');
      await page.click('[data-testid="fte-search-btn"]');
      await sleep(120);
      const val1Char = (await page.locator('[data-testid="fte-validation-error"]').textContent().catch(() => ''))?.trim();
      await page.fill('[data-testid="fte-query-input"]', '');

      // (iii) Comma `,` rejection in Launch tag
      await addLaunchTag(page, 'pf.env:sit,uat');
      const valComma = (await page.locator('[data-testid="fte-lattr-error"]').textContent().catch(() => ''))?.trim();
      await closeAnyPopover(page);

      // (iv) Repeated same-key `iattr` rejection
      await addCaseTag(page, 'component:margin-calc');
      await addCaseTag(page, 'component:fee-billing');
      const valSameKeyIattr = (await page.locator('[data-testid="fte-iattr-error"]').textContent().catch(() => ''))?.trim();
      await closeAnyPopover(page);
      const valZeroNet = tr.searchRequests().length === reqBeforeVal;

      // 3h. Real no-match empty state (also check partial-cap badge honesty on 0-match!)
      await page.click('[data-testid="fte-reset-btn"]');
      await sleep(80);
      await page.fill('[data-testid="fte-query-input"]', 'nonexistent_scenario_xyz_99999');
      await selectStatus(page, ['FAILED']);
      await selectWindow(page, '30d');
      const noMatchResp = await runSearchAndWait(page, { expectRows: false });
      const noMatchJson = await noMatchResp.json().catch(() => null);
      await page.waitForSelector('[data-testid="fte-empty-nomatch"]', { timeout: 10000 });
      const noMatchCheck = await page.evaluate(() => ({
        emptyText: document.querySelector('[data-testid="fte-empty-nomatch"]')?.innerText?.replace(/\s+/g, ' ').slice(0, 180),
        summaryText: document.querySelector('[data-testid="fte-summary"]')?.textContent?.trim() || '',
        hasPartialCapBadge: Boolean(document.querySelector('[data-testid="fte-partial-cap-badge"]')),
        hasCoverageBadge: Boolean(document.querySelector('[data-testid="fte-coverage-badge"]')),
        banners: [...document.querySelectorAll('[data-testid^="fte-banner-"], .fte-disc-banner')].map((e) => e.innerText.trim()),
      }));
      noMatchCheck.backendCoverage = noMatchJson?.coverage
        ? { covered: noMatchJson.coverage.coveredLaunchCount, candidates: noMatchJson.coverage.candidateLaunchCount, complete: noMatchJson.coverage.complete, reasons: noMatchJson.coverage.truncationReasons }
        : null;
      const noMatchText = noMatchCheck.emptyText;

      // 3i. Real INTERRUPTED launch cohort check (TC-UX-010)
      await page.click('[data-testid="fte-reset-btn"]');
      await sleep(80);
      await selectStatus(page, ['FAILED']);
      await selectWindow(page, '90d');
      await page.click('[data-testid="fte-pill-lattr"]');
      await page.waitForSelector('[data-testid="fte-include-interrupted"]');
      await page.check('[data-testid="fte-include-interrupted"]');
      await closeAnyPopover(page);
      await runSearchAndWait(page);
      const interruptedRowCheck = await page.evaluate(() => {
        const rows = [...document.querySelectorAll('[data-testid="fte-results-table"] tbody tr[data-testid^="fte-row-"]')];
        const hit = rows.find((r) => /interrupted/i.test(r.innerText));
        return { found: Boolean(hit), testid: hit?.getAttribute('data-testid') || null, snippet: hit?.innerText?.replace(/\s+/g, ' ').slice(0, 120) || null };
      });
      let interruptedBanner = null;
      if (interruptedRowCheck.found) {
        const btn = page.locator(`[data-testid="${interruptedRowCheck.testid}"] button[data-testid^="fte-row-link-"]`);
        await waitForEvidence(page, () => btn.click());
        interruptedBanner = (await page.locator('[data-testid="fte-excl-notice"]').textContent().catch(() => null))?.trim() || null;
      }

      // 3j. FAULT-INJECTED UI Error Resilience (strictly labeled fault-injected!)
      // Reload clean results on qi-fte-poc
      await page.click('[data-testid="fte-reset-btn"]');
      await sleep(80);
      await selectStatus(page, ['FAILED']);
      await selectWindow(page, '90d');
      await runSearchAndWait(page);
      const rowTestIds = await page.locator('[data-testid="fte-results-table"] tbody tr[data-testid^="fte-row-"]').evaluateAll((els) =>
        els.slice(0, 6).map((e) => e.getAttribute('data-testid')),
      );
      const itemIdAt = (idx) => rowTestIds[idx]?.split('-').pop();
      const iid2 = itemIdAt(2);
      const iid3 = itemIdAt(3);

      tr.allowErrorUrls.push((u, s) => (s === 403 || s === 404 || s === 429) && (u.includes('/evidence') || u.includes('/executions/search')));

      // Open row 1 (index 1) cleanly first
      await waitForEvidence(page, () =>
        page.locator(`[data-testid="${rowTestIds[1]}"] button[data-testid^="fte-row-link-"]`).click(),
      );
      const keptTitleBeforeFault = (await page.locator('[data-testid="fte-inspector-title"]').textContent())?.trim();

      const faultHandler = async (route) => {
        const url = route.request().url();
        if (url.includes(`/items/${iid2}/evidence`)) {
          return route.fulfill({
            status: 403,
            contentType: 'application/json',
            body: JSON.stringify({ schemaVersion: '3.0', error: 'item_forbidden', httpStatus: 403, message: 'Viewer lacks access to execution item (fault-injected).' }),
          });
        }
        if (url.includes(`/items/${iid3}/evidence`)) {
          return route.fulfill({
            status: 404,
            contentType: 'application/json',
            body: JSON.stringify({ schemaVersion: '3.0', error: 'target_not_found', httpStatus: 404, message: 'Execution item no longer exists (fault-injected).' }),
          });
        }
        return route.continue();
      };
      await page.route('**/items/*/evidence**', faultHandler);

      // Step to row 2 (403 item_forbidden)
      await page.click('[data-testid="fte-inspector-next"]');
      await page.waitForSelector('[data-testid="fte-inspector-step-error"]', { timeout: 8000 });
      await sleep(200);
      const step403 = await page.evaluate((tid2) => {
        const banner = document.querySelector('[data-testid="fte-inspector-step-error"]');
        const retained = document.querySelector('[data-testid="fte-retained-evidence"]');
        const sc = document.querySelector('[data-testid="fte-table-scroll"]');
        const r2 = document.querySelector(`[data-testid="${tid2}"]`);
        const scR = sc?.getBoundingClientRect();
        const r2R = r2?.getBoundingClientRect();
        return {
          bannerText: banner?.innerText?.replace(/\s+/g, ' ').trim(),
          hasRetainedFrame: Boolean(retained),
          retainedBorderStyle: retained ? getComputedStyle(retained).borderTopStyle : null,
          stillShowingTitle: document.querySelector('[data-testid="fte-inspector-title"]')?.textContent?.trim(),
          row2InView: Boolean(scR && r2R && r2R.top >= scR.top - 2 && r2R.bottom <= scR.bottom + 2),
          rowsCountKept: document.querySelectorAll('[data-testid="fte-split-list"] [data-testid^="fte-row-"]').length,
        };
      }, rowTestIds[2]);

      // Step again to row 3 (404 target_not_found -> consecutive unavailable!)
      await page.click('[data-testid="fte-inspector-next"]');
      await sleep(350);
      const step404Consec = await page.evaluate(([tid1, tid2, tid3]) => {
        const sc = document.querySelector('[data-testid="fte-table-scroll"]').getBoundingClientRect();
        const inView = (tid) => {
          const r = document.querySelector(`[data-testid="${tid}"]`)?.getBoundingClientRect();
          return r ? r.top >= sc.top - 2 && r.bottom <= sc.bottom + 2 : false;
        };
        return {
          bannerText: document.querySelector('[data-testid="fte-inspector-step-error"]')?.innerText?.replace(/\s+/g, ' ').trim(),
          stillShowingTitle: document.querySelector('[data-testid="fte-inspector-title"]')?.textContent?.trim(),
          row1InView: inView(tid1),
          row2InView: inView(tid2),
          row3InView: inView(tid3),
          skipBtnText: document.querySelector('[data-testid="fte-skip-next-avail"]')?.textContent?.trim() || null,
          stayBtnText: document.querySelector('[data-testid="fte-stay-current-btn"]')?.textContent?.trim() || null,
        };
      }, [rowTestIds[1], rowTestIds[2], rowTestIds[3]]);

      const lightMismatchContrast = await auditContrast(page, [
        { name: 'mismatch_requested_badge', sel: '.fte-mismatch-lbl--req, .fte-mismatch-lbl.is-req' },
        { name: 'mismatch_showing_badge', sel: '.fte-mismatch-lbl--cur, .fte-mismatch-lbl.is-cur' },
        { name: 'retained_badge', sel: '[data-testid="fte-retained-badge"]' },
      ]);
      await snap(page, 's2_mismatch_banner_fault_1440.png');

      // Temporarily inspect Dark contrast of Target-Mismatch Banner too!
      await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
      await sleep(100);
      const darkMismatchContrast = await auditContrast(page, [
        { name: 'mismatch_requested_badge', sel: '.fte-mismatch-lbl--req, .fte-mismatch-lbl.is-req' },
        { name: 'mismatch_showing_badge', sel: '.fte-mismatch-lbl--cur, .fte-mismatch-lbl.is-cur' },
        { name: 'retained_badge', sel: '[data-testid="fte-retained-badge"]' },
      ]);
      await snap(page, 's2_mismatch_dark_fault_1440.png');
      await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
      await sleep(80);

      // Click Skip to next available -> should load row 4 (index 4)!
      await waitForEvidence(page, () => page.click('[data-testid="fte-skip-next-avail"]'));
      const afterSkip = await page.evaluate((tid4) => ({
        bannerCleared: !document.querySelector('[data-testid="fte-inspector-step-error"]'),
        activeRow: document.querySelector('[data-testid="fte-split-list"] .is-active, [data-testid="fte-split-list"] [aria-current="true"]')?.getAttribute('data-testid'),
        expectedRow4: tid4,
        pos: document.querySelector('[data-testid="fte-inspector-pos"]')?.textContent?.trim(),
      }), rowTestIds[4]);
      await page.unroute('**/items/*/evidence**', faultHandler);

      // Fault-inject slow query + Cancel button (TC-UX-008)
      const slowHandler = async (route) => {
        await sleep(3000);
        try {
          await route.abort('aborted');
        } catch {}
      };
      await page.route('**/executions/search**', slowHandler);
      await page.click('[data-testid="fte-back-to-results"]');
      await sleep(100);
      await page.fill('[data-testid="fte-query-input"]', 'slow_cancel_probe');
      await page.click('[data-testid="fte-search-btn"]');
      await page.waitForSelector('[data-testid="fte-cancel-btn"]', { timeout: 5000 });
      const rowsDuringSlow = await page.locator('[data-testid="fte-results-table"] tbody tr[data-testid^="fte-row-"]').count();
      await page.click('[data-testid="fte-cancel-btn"]');
      await sleep(250);
      const cancelVisibleAfter = await page.locator('[data-testid="fte-cancel-btn"]').isVisible().catch(() => false);
      const rowsAfterCancel = await page.locator('[data-testid="fte-results-table"] tbody tr[data-testid^="fte-row-"]').count();
      await page.unroute('**/executions/search**', slowHandler);
      await page.fill('[data-testid="fte-query-input"]', '');

      // Fault-inject 429 search_busy with Retry-After: 2 (prior rows preserved!)
      const busyHandler = async (route) => {
        await route.fulfill({
          status: 429,
          headers: { 'Retry-After': '2' },
          contentType: 'application/json',
          body: JSON.stringify({
            schemaVersion: '3.0',
            error: 'search_busy',
            httpStatus: 429,
            retryable: true,
            retryAfterSeconds: 2,
            message: 'Another search is running; please retry shortly.',
          }),
        });
      };
      await page.route('**/executions/search**', busyHandler);
      await page.click('[data-testid="fte-search-btn"]');
      await sleep(300);
      const busy429 = await page.evaluate(() => ({
        bannerText: document.querySelector('[data-testid="fte-banner-busy"], [data-testid^="fte-banner-"]')?.innerText?.replace(/\s+/g, ' ').trim() || null,
        retryBtnText: document.querySelector('[data-testid="fte-retry-busy-btn"]')?.textContent?.trim() || null,
        retryBtnDisabled: document.querySelector('[data-testid="fte-retry-busy-btn"]')?.disabled ?? null,
        priorRowsPreserved: document.querySelectorAll('[data-testid="fte-results-table"] tbody tr[data-testid^="fte-row-"]').length,
      }));
      await sleep(2200);
      busy429.retryDisabledAfter2s = await page.locator('[data-testid="fte-retry-busy-btn"]').isDisabled().catch(() => null);
      await page.unroute('**/executions/search**', busyHandler);

      // Fault-inject 403 project_forbidden -> immediate full wipe!
      const forbHandler = async (route) => {
        await route.fulfill({
          status: 403,
          contentType: 'application/json',
          body: JSON.stringify({
            schemaVersion: '3.0',
            error: 'project_forbidden',
            httpStatus: 403,
            retryable: false,
            message: 'Viewer is no longer assigned to project.',
          }),
        });
      };
      await page.route('**/executions/search**', forbHandler);
      await page.click('[data-testid="fte-search-btn"]');
      await sleep(300);
      const forb403Wipe = await page.evaluate(() => ({
        bannerText: document.querySelector('[data-testid^="fte-banner-"]')?.innerText?.replace(/\s+/g, ' ').trim() || null,
        rowsRemaining: document.querySelectorAll('[data-testid="fte-results-table"] tbody tr[data-testid^="fte-row-"], [data-testid="fte-split-list"] [data-testid^="fte-row-"]').length,
        inspectorOpen: Boolean(document.querySelector('[data-testid="fte-inspector"]')),
      }));
      await page.unroute('**/executions/search**', forbHandler);
      tr.allowErrorUrls = [];

      // Record whether closing after 403 project_forbidden keeps/revokes entry button before clean reload
      const modalStillOpenAfter403 = (await page.locator('[data-testid="fte-dialog"]').count()) > 0;
      if (modalStillOpenAfter403) {
        await page.click('[data-testid="fte-close-btn"]').catch(() => page.keyboard.press('Escape'));
        await sleep(200);
      }
      forb403Wipe.modalStillOpenAfter403 = modalStillOpenAfter403;
      forb403Wipe.crossBtnAfterClose = await page.locator('[data-testid="pj-open-cross-search-btn"]').count();

      // 3k. Project switch wipe (qi-fte-poc -> clearing) using fresh clean page
      const pageSw = await ctx.newPage();
      await gotoProject(pageSw, 'qi-fte-poc', 'overview');
      await openSearchModal(pageSw);
      await selectStatus(pageSw, ['FAILED']);
      await selectWindow(pageSw, '30d');
      await runSearchAndWait(pageSw);
      await pageSw.fill('[data-testid="fte-query-input"]', 'stale_qifte_draft');
      await waitForEvidence(pageSw, () =>
        pageSw.locator('[data-testid="fte-results-table"] tbody tr[data-testid^="fte-row-"] button[data-testid^="fte-row-link-"]').first().click(),
      );
      // Navigate hash to clearing while modal & detail are open!
      await pageSw.evaluate(() => { window.location.hash = '#/project/clearing/overview'; });
      await sleep(700);
      await pageSw.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
      const afterSwitchOpen = await pageSw.locator('[data-testid="fte-dialog"]').count();
      if (afterSwitchOpen === 0) {
        await openSearchModal(pageSw);
      }
      const switchWipe = await pageSw.evaluate(() => ({
        modalClosedOnSwitch: false,
        projectPill: document.querySelector('[data-testid="fte-project-pill"]')?.textContent?.trim(),
        queryInput: document.querySelector('[data-testid="fte-query-input"]')?.value,
        rowsCount: document.querySelectorAll('[data-testid="fte-results-table"] tbody tr[data-testid^="fte-row-"], [data-testid="fte-split-list"] [data-testid^="fte-row-"]').length,
        inspectorOpen: Boolean(document.querySelector('[data-testid="fte-inspector"]')),
        emptyReady: Boolean(document.querySelector('[data-testid="fte-empty-ready"]')),
      }));
      switchWipe.modalClosedOnSwitch = afterSwitchOpen === 0;
      await pageSw.close();

      metrics.suite3_qifteFlagship = {
        entryChecks,
        harnessClean: harnessQifte,
        launchFacetsInfo,
        launchValSug,
        caseFacetsInfo,
        searchDuringEdit,
        zeroWhileEditing,
        draftBeforeSubmit,
        zeroBatchPrefetch,
        orChipsMetrics,
        branchRemoveCheck,
        overflowCheck,
        p1Geo,
        paginationCheck,
        detail1: { row6TestId, row6Title, ev1Url, split1Info, splitP3Geo, realSiblingCheck },
        return6Pt,
        safeDblClick: { selectableBlocked, rpLinkBlocked, row7Title, detail2Check },
        fullCardSplitClick: { card8Cursor, splitSelectableBlocked, row8Title, detail3Title, matched: row8Title === detail3Title },
        rapidJk: afterJk,
        altArrowDown: { before: posBeforeAlt, after: posAfterAlt, stepped: posBeforeAlt !== posAfterAlt },
        expandCheck,
        escTrace,
        validation: { valEmpty, val1Char, valComma, valSameKeyIattr, zeroNetworkRequests: valZeroNet },
        noMatchText,
        noMatchCheck,
        interruptedCohort: { row: interruptedRowCheck, banner: interruptedBanner },
        faultInjected: {
          note: 'UI fault-injection via Playwright route.fulfill on isolated client requests (zero live data mutation).',
          keptTitleBeforeFault,
          step403,
          step404Consec,
          lightMismatchContrast,
          darkMismatchContrast,
          afterSkip,
          slowCancel: { rowsDuringSlow, cancelVisibleAfter, rowsAfterCancel },
          busy429,
          forb403Wipe,
        },
        projectSwitchWipe: switchWipe,
        forbiddenParams: tr.forbiddenParamRequests().length,
        consoleErrors: tr.consoleErrors,
        pageErrors: tr.pageErrors,
        failedResponses: tr.failedResponses.filter((f) => f.status !== 429),
        live429ResponsesInSuite3: tr.failedResponses.filter((f) => f.status === 429).length,
      };
      console.log('  qi-fte-poc flagship:', JSON.stringify({
        zeroWhileEditing,
        zeroBatchPrefetch,
        prevCached: paginationCheck.prevServedFromCache,
        return6Focus: return6Pt.focusExactMatch,
        return6ScrollDelta: return6Pt.scrollDeltaPx,
        return6ZeroResearch: return6Pt.zeroResearch,
        dblclickClean: detail2Check.selectionText === '',
        jkMatch: afterJk.inspIdContainsItem,
        valZeroNet,
        skipRowMatch: afterSkip.activeRow === afterSkip.expectedRow4,
        busyPreserved: busy429.priorRowsPreserved,
        forbWiped: forb403Wipe.rowsRemaining === 0,
        switchWiped: switchWipe.rowsCount === 0 && switchWipe.queryInput === '',
        errs: tr.consoleErrors.length + tr.pageErrors.length + tr.failedResponses.length,
      }));
      await ctx.close();
    }

    // =========================================================================
    // SUITE 4: Multi-Project Real-Data Comparison + UX-POLISH-01 Real Evidence
    // =========================================================================
    console.log('\n=== Suite 4: Multi-Project (clearing, stress, nick_personal) & UX-POLISH-01 ===');
    {
      const ctx = await createAuthContext(browser, token, { width: 1440, height: 900 });
      const page = await ctx.newPage();
      const tr = attachTrackers(page);

      // 4a. clearing — Path D bounded (<= 18 launches)
      await gotoProject(page, 'clearing', 'overview');
      await openSearchModal(page);
      await selectStatus(page, ['FAILED']);
      await selectWindow(page, '90d');
      await runSearchAndWait(page);
      const clearingGeo = await measureBrowseGeometry(page);
      const clearingBanners = await page.evaluate(() =>
        [...document.querySelectorAll('[data-testid^="fte-banner-"], .fte-disclosure, .fte-disc-banner')].map((e) => ({
          testid: e.getAttribute('data-testid'),
          text: e.innerText.replace(/\s+/g, ' ').trim(),
        })),
      );
      const clearingCovContrast = await auditContrast(page, [
        { name: 'clearing_bounded_badge', sel: '[data-testid="fte-coverage-badge"]' },
      ]);
      const clearingTagsSample = await page.evaluate(() => {
        const rows = [...document.querySelectorAll('[data-testid="fte-results-table"] tbody tr[data-testid^="fte-row-"]')].slice(0, 3);
        return rows.map((r) => r.querySelectorAll('td')[4]?.innerText?.replace(/\s+/g, ' ').trim());
      });
      await snap(page, 's2_clearing_pathd_1440.png');

      // 4b. qi-ui-stress-validation — Ultra-long unbreakable Cucumber names + mixed CJK
      await gotoProject(page, 'qi-ui-stress-validation', 'overview');
      await openSearchModal(page);
      await selectStatus(page, ['FAILED']);
      await selectWindow(page, '90d');
      await addCaseTag(page, 'stress_kind:no-whitespace');
      await closeAnyPopover(page);
      await runSearchAndWait(page);
      const stressNoWsGeo = await measureBrowseGeometry(page);
      const stressLongest = await page.evaluate(() => {
        const btns = [...document.querySelectorAll('[data-testid="fte-results-table"] button[data-testid^="fte-row-link-"]')];
        return btns.slice(0, 3).map((b) => ({
          len: b.textContent.trim().length,
          text: b.textContent.trim().slice(0, 75),
          overflowWrap: getComputedStyle(b).overflowWrap,
          wordBreak: getComputedStyle(b).wordBreak,
          height: Math.round(b.getBoundingClientRect().height),
          scrollOverflow: b.scrollWidth - b.clientWidth,
        }));
      });
      await snap(page, 's2_stress_longnames_1440.png');

      // Mixed CJK check
      await page.click('[data-testid="fte-reset-btn"]');
      await sleep(80);
      await selectStatus(page, ['FAILED', 'PASSED']);
      await selectWindow(page, '90d');
      await addCaseTag(page, 'stress_kind:mixed-cjk');
      await closeAnyPopover(page);
      await runSearchAndWait(page);
      const stressCjkGeo = await measureBrowseGeometry(page);

      // Long real stack trace (11 lines, 231 chars -> item 51746 in launch 4281) Wrap / No-wrap + Copy logs + Expand
      await page.click('[data-testid="fte-reset-btn"]');
      await sleep(80);
      await selectStatus(page, ['FAILED']);
      await selectWindow(page, '90d');
      await runSearchAndWait(page);
      const longLogBtn = page.locator('[data-testid="fte-row-link-4281-51746"]');
      let stressLogCheck = { found: false };
      if ((await longLogBtn.count()) > 0) {
        await waitForEvidence(page, () => longLogBtn.click());
        const beforeWrap = await page.evaluate(() => {
          const lb = document.querySelector('[data-testid="fte-log-body"]');
          const wrapEl = lb?.closest('.fte-log-card, .fte-log-wrap, .fte-log-scroller') || lb;
          const btn = document.querySelector('[data-testid="fte-log-wrap-toggle"]');
          return {
            density: document.querySelector('[data-evidence-density]')?.getAttribute('data-evidence-density'),
            btnText: btn?.textContent?.trim(),
            btnPressed: btn?.getAttribute('aria-pressed'),
            scrollW: lb?.scrollWidth,
            clientW: lb?.clientWidth,
            overflowsX: lb ? lb.scrollWidth > lb.clientWidth + 2 : false,
            classList: wrapEl?.className,
            hasFadeClass: Boolean(document.querySelector('.fte-log-scroll-wrap.has-overflow-x')),
            measureW: Math.round(document.querySelector('.fte-insp-measure')?.getBoundingClientRect().width || 0),
          };
        });
        // Toggle Wrap/No wrap
        await page.click('[data-testid="fte-log-wrap-toggle"]');
        await sleep(150);
        const afterWrap = await page.evaluate(() => {
          const lb = document.querySelector('[data-testid="fte-log-body"]');
          const btn = document.querySelector('[data-testid="fte-log-wrap-toggle"]');
          return {
            btnText: btn?.textContent?.trim(),
            btnPressed: btn?.getAttribute('aria-pressed'),
            scrollW: lb?.scrollWidth,
            clientW: lb?.clientWidth,
            overflowsX: lb ? lb.scrollWidth > lb.clientWidth + 2 : false,
            hasFadeClass: Boolean(document.querySelector('.fte-log-scroll-wrap.has-overflow-x')),
          };
        });
        // Copy logs feedback (stub clipboard safely if headless blocks writeText)
        await page.evaluate(() => {
          if (!navigator.clipboard) Object.defineProperty(navigator, 'clipboard', { value: {} });
          navigator.clipboard.writeText = async () => undefined;
        });
        const copyBefore = (await page.locator('[data-testid="fte-log-copy-btn"]').textContent())?.trim();
        await page.click('[data-testid="fte-log-copy-btn"]');
        await sleep(100);
        const copyAfter = (await page.locator('[data-testid="fte-log-copy-btn"]').textContent())?.trim();
        stressLogCheck = { found: true, beforeWrap, afterWrap, copyBefore, copyAfter };
        // Also snap Expand on this rich 11-line log
        await page.click('[data-testid="fte-mode-expand"]');
        await sleep(150);
        await snap(page, 's2_stress_expand_logs_1440.png');
      }

      // 4c. nick_personal — Observed unconfigured generic project (Path D)
      await gotoProject(page, 'nick_personal', 'overview');
      await openSearchModal(page);
      await selectStatus(page, ['PASSED', 'FAILED']);
      await selectWindow(page, '90d');
      await runSearchAndWait(page);
      const nickGeo = await measureBrowseGeometry(page);
      const nickDomainNeutral = await page.evaluate(() => {
        const chromeText = [
          document.querySelector('.fte-header')?.innerText || '',
          document.querySelector('[data-testid="fte-summary-bar"]')?.innerText || '',
          document.querySelector('.fte-footer')?.innerText || '',
        ].join(' ').toLowerCase();
        const jargon = ['clearing', 'novation', 'settlement', 'hkex', 'margin-calc', 'derivative'].filter((w) => chromeText.includes(w));
        return { jargonFound: jargon, clean: jargon.length === 0 };
      });
      await snap(page, 's2_nick_observed_1440.png');

      await ctx.close();

      // 4d. UX-POLISH-01 Real-Data Measurement at 1920×1080 & 1728×1117 & 1440×900
      const ctx1920 = await createAuthContext(browser, token, { width: 1920, height: 1080 });
      const p1920 = await ctx1920.newPage();
      await gotoProject(p1920, 'qi-fte-poc', 'overview');
      await openSearchModal(p1920);
      await selectStatus(p1920, ['FAILED']);
      await selectWindow(p1920, '90d');
      await runSearchAndWait(p1920);
      // Set page size 50 to ensure retry item 53643 is visible on page 1
      await selectPageSize50(p1920);

      // Open compact item (1 log line, 97 chars, no retries: 4299/53837)
      const compactBtn = p1920.locator('[data-testid="fte-row-link-4299-53837"]');
      const firstRowBtn = p1920.locator('[data-testid="fte-results-table"] tbody tr[data-testid^="fte-row-"] button[data-testid^="fte-row-link-"]').first();
      await waitForEvidence(p1920, () => ((compactBtn).click()));
      await sleep(250);
      const polishCompact1920 = await measureSplitGeometry(p1920);
      const tmpCompact = path.join(SHOTS_DIR, '_tmp_compact_1920.png');
      await p1920.screenshot({ path: tmpCompact });

      // Check divider position before stepping to rich item (retry item 4299/53643)
      const dividerCompact = polishCompact1920.leftW;
      const retryCard = p1920.locator('[data-testid="fte-row-link-4299-53643"]');
      let polishRetry1920 = null;
      if ((await retryCard.count()) > 0) {
        await waitForEvidence(p1920, () => retryCard.click());
        await sleep(250);
        polishRetry1920 = await measureSplitGeometry(p1920);
        polishRetry1920.dividerDriftPx = Math.abs((polishRetry1920.leftW || 0) - (dividerCompact || 0));
        polishRetry1920.ribbonText = await p1920.evaluate(() => document.querySelector('.fte-ribbon, .fte-status-ribbon, .fte-timing-ribbon')?.innerText?.replace(/\s+/g, ' ').trim() || null);
      }

      // Now open stress 11-line 231-char rich item (4281/51746) at 1920×1080 for visual side-by-side!
      await gotoProject(p1920, 'qi-ui-stress-validation', 'overview');
      await openSearchModal(p1920);
      await selectStatus(p1920, ['FAILED']);
      await selectWindow(p1920, '90d');
      await runSearchAndWait(p1920);
      await waitForEvidence(p1920, () => p1920.locator('[data-testid="fte-row-link-4281-51746"]').click());
      await sleep(250);
      const polishRich1920 = await measureSplitGeometry(p1920);
      const tmpRich = path.join(SHOTS_DIR, '_tmp_rich_1920.png');
      await p1920.screenshot({ path: tmpRich });

      // Also measure zero-log slim placeholder on qi-fte-poc PASSED
      await gotoProject(p1920, 'qi-fte-poc', 'overview');
      await openSearchModal(p1920);
      await selectStatus(p1920, ['PASSED']);
      await selectWindow(p1920, '90d');
      await runSearchAndWait(p1920);
      await waitForEvidence(p1920, () =>
        p1920.locator('[data-testid="fte-results-table"] tbody tr[data-testid^="fte-row-"] button[data-testid^="fte-row-link-"]').first().click(),
      );
      await sleep(220);
      const polishZeroLog1920 = await measureSplitGeometry(p1920);

      await ctx1920.close();

      // Build side-by-side composite PNG for UX-POLISH-01
      const compPath = path.join(SHOTS_DIR, 's2_qifte_compact_vs_rich_1920.png');
      await composeSideBySidePng(
        browser,
        tmpCompact,
        tmpRich,
        compPath,
        `qi-fte-poc #53837 · 1-line (97ch) log · density="${polishCompact1920.evidenceDensity}" · maxW=${polishCompact1920.maxMeasureW}px · sheet=${polishCompact1920.sheetW}px`,
        `qi-ui-stress-validation #51746 · 11-line (231ch) stack trace · density="${polishRich1920.evidenceDensity}" · maxW=${polishRich1920.maxMeasureW}px · sheet=${polishRich1920.sheetW}px`,
      );
      metrics.screenshots.push('s2_qifte_compact_vs_rich_1920.png');
      fs.unlinkSync(tmpCompact);
      fs.unlinkSync(tmpRich);
      console.log('  [shot] s2_qifte_compact_vs_rich_1920.png');

      metrics.suite4_multiProjectAndPolish = {
        clearing: { geo: clearingGeo, banners: clearingBanners, covContrast: clearingCovContrast, tagsSample: clearingTagsSample },
        stress: { noWsGeo: stressNoWsGeo, longest: stressLongest, cjkGeo: stressCjkGeo, logCheck: stressLogCheck },
        nickPersonal: { geo: nickGeo, domainNeutral: nickDomainNeutral },
        uxPolish01_1920: {
          compact: { density: polishCompact1920.evidenceDensity, sheetW: polishCompact1920.sheetW, leftW: polishCompact1920.leftW, rightW: polishCompact1920.rightW, maxMeasureW: polishCompact1920.maxMeasureW, deltaRight: polishCompact1920.deltaRight, logCardW: polishCompact1920.logCardW },
          retry: polishRetry1920 ? { density: polishRetry1920.evidenceDensity, leftW: polishRetry1920.leftW, dividerDriftPx: polishRetry1920.dividerDriftPx, maxMeasureW: polishRetry1920.maxMeasureW, deltaRight: polishRetry1920.deltaRight, ribbonText: polishRetry1920.ribbonText } : null,
          rich: { density: polishRich1920.evidenceDensity, sheetW: polishRich1920.sheetW, leftW: polishRich1920.leftW, rightW: polishRich1920.rightW, maxMeasureW: polishRich1920.maxMeasureW, deltaRight: polishRich1920.deltaRight, logCardW: polishRich1920.logCardW },
          zeroLog: { density: polishZeroLog1920.evidenceDensity, maxMeasureW: polishZeroLog1920.maxMeasureW, logEmptyH: polishZeroLog1920.logEmptyH, logH: polishZeroLog1920.logH },
        },
        consoleErrors: tr.consoleErrors,
        pageErrors: tr.pageErrors,
        failedResponses: tr.failedResponses.filter((f) => f.status !== 429),
        live429ResponsesInSuite3: tr.failedResponses.filter((f) => f.status === 429).length,
      };
      console.log('  UX-POLISH-01 1920:', JSON.stringify(metrics.suite4_multiProjectAndPolish.uxPolish01_1920));
    }

    // =========================================================================
    // SUITE 5: Full Viewport + 125% Zoom + Dynamic Resize Hysteresis Matrix
    // =========================================================================
    console.log('\n=== Suite 5: Viewport & 125% Zoom Matrix (7 viewports) + Hysteresis ===');
    {
      const vpList = [
        { label: '1280x720', width: 1280, height: 720, dpr: 1, browseShot: 's2_qifte_browse_1280.png', splitShot: 's2_qifte_split_1280.png' },
        { label: '1440x900', width: 1440, height: 900, dpr: 1, browseShot: 's2_qifte_browse_1440.png', splitShot: null },
        { label: '1728x1117', width: 1728, height: 1117, dpr: 1, browseShot: null, splitShot: null },
        { label: '1920x1080', width: 1920, height: 1080, dpr: 1, browseShot: 's2_qifte_browse_1920.png', splitShot: 's2_qifte_split_1920.png' },
        { label: '1280@125%(1024x576)', width: 1024, height: 576, dpr: 1.25, browseShot: null, splitShot: null },
        { label: '1440@125%(1152x720)', width: 1152, height: 720, dpr: 1.25, browseShot: null, splitShot: 's2_zoom125_1152x720_overlay.png' },
        { label: '1920@125%(1536x864)', width: 1536, height: 864, dpr: 1.25, browseShot: null, splitShot: null },
      ];

      const results = {};
      for (const vp of vpList) {
        const ctx = await createAuthContext(browser, token, { width: vp.width, height: vp.height, deviceScaleFactor: vp.dpr });
        const page = await ctx.newPage();
        const tr = attachTrackers(page);
        await gotoProject(page, 'qi-fte-poc', 'overview');
        await openSearchModal(page);
        await selectStatus(page, ['FAILED']);
        await selectWindow(page, '30d');
        await runSearchAndWait(page);
        // Set 50/page for parity with option-hybrid-v33.html
        await selectPageSize50(page);
        const browse = await measureBrowseGeometry(page);
        const popovers = await checkFacetPopoversViewportClip(page);
        if (vp.browseShot) await snap(page, vp.browseShot);

        // Open first row detail
        await waitForEvidence(page, () =>
          page.locator('[data-testid="fte-results-table"] tbody tr[data-testid^="fte-row-"] button[data-testid^="fte-row-link-"]').first().click(),
        );
        await sleep(220);
        const detail = await measureSplitGeometry(page);
        if (vp.splitShot) await snap(page, vp.splitShot);

        results[vp.label] = {
          browse,
          popoversClipped: popovers.filter((p) => p.clipped || !p.found),
          popovers,
          detail,
          errors: tr.consoleErrors.length + tr.pageErrors.length + tr.failedResponses.length,
        };
        console.log(`  ${vp.label}: sheet=${browse.sheetW} canvas=${browse.canvasW} hdr=${browse.headerH} rows=${browse.fullVis}+${browse.partialVis}(${browse.visEq}) stWrap=${browse.statusWrapped} ovf=${browse.docOverflow}/${browse.tableScrollOverflow} mode=${detail.layoutMode} L|R=${detail.leftW}|${detail.rightW} popClip=${results[vp.label].popoversClipped.length}`);
        await ctx.close();
      }

      // Live Dynamic Resize + 40px Hysteresis check (1440 -> 1170 [~1120] -> 1080 -> 1170 [~1120] -> 1440)
      const ctxR = await createAuthContext(browser, token, { width: 1440, height: 900 });
      const pageR = await ctxR.newPage();
      const trR = attachTrackers(pageR);
      await gotoProject(pageR, 'qi-fte-poc', 'overview');
      await openSearchModal(pageR);
      await selectStatus(pageR, ['FAILED']);
      await selectWindow(pageR, '30d');
      await runSearchAndWait(pageR);
      await pageR.fill('[data-testid="fte-query-input"]', 'resize_draft_keep');
      await pageR.evaluate(() => { document.querySelector('[data-testid="fte-table-scroll"]').scrollTop = 160; });
      await waitForEvidence(pageR, () =>
        pageR.locator('[data-testid="fte-results-table"] tbody tr[data-testid^="fte-row-"]').nth(4).locator('button[data-testid^="fte-row-link-"]').click(),
      );
      const reqBeforeResize = trR.searchRequests().length + trR.evidenceRequests().length;
      const selBefore = await pageR.locator('[data-testid="fte-inspector-identity"]').textContent();

      const steps = [];
      for (const w of [1440, 1170, 1080, 1170, 1440]) {
        await pageR.setViewportSize({ width: w, height: 900 });
        await sleep(260);
        steps.push(await pageR.evaluate((vw) => ({
          vw,
          canvasW: Math.round(document.querySelector('[data-testid="fte-canvas"]')?.getBoundingClientRect().width || 0),
          mode: document.querySelector('[data-testid="fte-dialog"]')?.getAttribute('data-layout-mode'),
        }), w));
      }
      const reqAfterResize = trR.searchRequests().length + trR.evidenceRequests().length;
      const selAfter = await pageR.locator('[data-testid="fte-inspector-identity"]').textContent();
      await pageR.click('[data-testid="fte-back-to-results"]');
      await sleep(180);
      const scrollAfterResize = await pageR.evaluate(() => Math.round(document.querySelector('[data-testid="fte-table-scroll"]')?.scrollTop || 0));
      const draftAfterResize = await pageR.locator('[data-testid="fte-query-input"]').inputValue();
      await ctxR.close();

      metrics.suite5_viewportZoomMatrix = {
        viewports: results,
        dynamicResizeHysteresis: {
          steps,
          zeroExtraRequests: reqAfterResize === reqBeforeResize,
          selectedPreserved: selBefore === selAfter,
          draftPreserved: draftAfterResize === 'resize_draft_keep',
          scrollAfterReturn: scrollAfterResize,
          scrollDeltaPx: Math.abs(scrollAfterResize - 160),
        },
      };
      console.log('  hysteresis steps:', JSON.stringify(steps));
    }

    // =========================================================================
    // SUITE 6: Embedded ReportPortal 5.15.6 UI Iframe Check
    // =========================================================================
    console.log('\n=== Suite 6: Embedded ReportPortal Iframe Check ===');
    {
      const ctx = await createAuthContext(browser, token, { width: 1280, height: 720 });
      const page = await ctx.newPage();
      const tr = attachTrackers(page);
      let liveIframeFound = false;
      let triedUrls = [];
      let iframeInfo = null;

      for (const slug of ['project-quality', 'portfolio']) {
        const u = `${BASE_ORIGIN}/ui/#qi-fte-poc/plugin/${slug}`;
        triedUrls.push(u);
        await page.goto(u, { waitUntil: 'domcontentloaded', timeout: 25000 }).catch(() => {});
        await sleep(3000);
        const ifr = await page.evaluate(() => {
          const el = document.querySelector('iframe');
          if (!el) return null;
          const r = el.getBoundingClientRect();
          return { src: el.src, w: Math.round(r.width), h: Math.round(r.height), left: Math.round(r.left), top: Math.round(r.top) };
        });
        if (ifr && ifr.w > 200) {
          liveIframeFound = true;
          const fl = page.frameLocator('iframe').first();
          const hasBtn = await fl.locator('[data-testid="pj-open-cross-search-btn"]').waitFor({ timeout: 10000 }).then(() => true).catch(() => false);
          let openedViaBtn = false;
          let canvasW = null;
          let modeOnDetail = null;
          let escClosed = false;
          let shiftEnterOpened = false;
          if (hasBtn) {
            await fl.locator('[data-testid="pj-open-cross-search-btn"]').click();
            openedViaBtn = await fl.locator('[data-testid="fte-dialog"]').waitFor({ timeout: 10000 }).then(() => true).catch(() => false);
            if (openedViaBtn) {
              await sleep(200);
              canvasW = await fl.locator('[data-testid="fte-canvas"]').evaluate((e) => Math.round(e.getBoundingClientRect().width));
              // Run search and open detail to observe adaptive mode inside real RP iframe at 1280x720!
              await fl.locator('[data-testid="fte-pill-status"]').click();
              await fl.locator('[data-testid="fte-status-FAILED"]').click();
              await page.keyboard.press('Escape');
              await fl.locator('[data-testid="fte-pill-window"]').click();
              await fl.locator('[data-testid="fte-window-select"]').selectOption('30d');
              await page.keyboard.press('Escape');
              await sleep(180);
              await fl.locator('[data-testid="fte-search-btn"]').click();
              await fl.locator('[data-testid="fte-results-table"] tbody tr[data-testid^="fte-row-"]').first().waitFor({ timeout: 15000 }).catch(() => {});
              await sleep(200);
              await fl.locator('[data-testid="fte-results-table"] tbody tr[data-testid^="fte-row-"] button[data-testid^="fte-row-link-"]').first().click();
              await fl.locator('[data-testid="fte-inspector"]').waitFor({ timeout: 10000 }).catch(() => {});
              await sleep(250);
              modeOnDetail = await fl.locator('[data-testid="fte-dialog"]').getAttribute('data-layout-mode');
              await snap(page, 's2_rp_embedded_iframe_1280.png');
              await page.keyboard.press('Escape');
              await sleep(120);
              await page.keyboard.press('Escape');
              await sleep(150);
              escClosed = (await fl.locator('[data-testid="fte-dialog"]').count()) === 0;
              await fl.locator('#pj-global-search').focus();
              await page.keyboard.press('Shift+Enter');
              await sleep(200);
              shiftEnterOpened = (await fl.locator('[data-testid="fte-dialog"]').count()) > 0;
            }
          }
          iframeInfo = { slug, url: u, iframe: ifr, hasBtn, openedViaBtn, canvasW, modeOnDetail, escClosed, shiftEnterOpened };
          break;
        }
      }

      // Also test explicit 1080×720 narrow container (simulating 1280 - 200px expanded RP sidebar)
      const simCtx = await createAuthContext(browser, token, { width: 1080, height: 720 });
      const simPage = await simCtx.newPage();
      await gotoProject(simPage, 'qi-fte-poc', 'overview');
      await openSearchModal(simPage);
      await selectStatus(simPage, ['FAILED']);
      await selectWindow(simPage, '30d');
      await runSearchAndWait(simPage);
      await waitForEvidence(simPage, () =>
        simPage.locator('[data-testid="fte-results-table"] tbody tr[data-testid^="fte-row-"] button[data-testid^="fte-row-link-"]').first().click(),
      );
      const sim1080 = await measureSplitGeometry(simPage);
      await simCtx.close();

      metrics.suite6_embeddedRpIframe = {
        liveIframeFound,
        triedUrls,
        iframeInfo,
        simulated1080x720: {
          note: 'Simulates 1280×720 host minus 200px expanded ReportPortal sidebar',
          canvasW: sim1080.canvasW,
          layoutMode: sim1080.layoutMode,
          overlayW: sim1080.rightW,
          docOverflow: sim1080.docOverflow,
        },
        rpPageTitle: await page.title().catch(() => ''),
      };
      console.log('  embedded RP iframe:', JSON.stringify({ liveIframeFound, iframe: iframeInfo?.iframe, mode: iframeInfo?.modeOnDetail, sim1080Mode: sim1080.layoutMode, sim1080Canvas: sim1080.canvasW }));
      await ctx.close();
    }

    // =========================================================================
    // SUITE 7: Locales × Themes × Densities + WCAG AA Contrast + A11y Focus Trap
    // =========================================================================
    console.log('\n=== Suite 7: Locale × Theme × Density (12 combos) + Contrast + Focus Trap ===');
    {
      const locales = ['en', 'zh-CN', 'zh-TW'];
      const themes = ['light', 'dark'];
      const densities = ['compact', 'comfortable'];
      const combos = [];
      let lightContrast = null;
      let darkContrast = null;
      let focusTrapResult = null;

      // Single context per locale+theme+density? Faster: reuse 1 page per locale+theme and toggle density + theme cleanly!
      for (const locale of locales) {
        for (const theme of themes) {
          for (const density of densities) {
            const ctx = await createAuthContext(browser, token, { width: 1440, height: 900, locale, theme, density });
            const page = await ctx.newPage();
            const tr = attachTrackers(page);
            await gotoProject(page, 'qi-fte-poc', 'overview');
            await openSearchModal(page);
            await selectStatus(page, ['FAILED']);
            await selectWindow(page, '30d');
            await addLaunchTag(page, 'pf.env:sit');
            await addLaunchTag(page, 'pf.env:uat');
            await closeAnyPopover(page);
            await addCaseTag(page, 'priority:p2');
            await closeAnyPopover(page);
            await runSearchAndWait(page);

            const bGeo = await measureBrowseGeometry(page);
            const i18nBrowse = await checkI18nIntegrity(page);
            let browseExtraContrast = [];
            if (locale === 'en' && density === 'compact') {
              browseExtraContrast = await auditContrast(page, [
                { name: 'browse_item_id_ink4', sel: '.fte-item-id' },
                { name: 'browse_tcid_ink3', sel: '.fte-tcid' },
                { name: 'browse_row_tag_launch', sel: '.fte-row-tag.launch .fte-row-tag-txt' },
                { name: 'browse_row_tag_case', sel: '.fte-row-tag.case .fte-row-tag-txt' },
              ]);
            }

            if (locale === 'zh-CN' && theme === 'light' && density === 'compact') {
              await snap(page, 's2_zhCN_browse_1440.png');
            }

            // Open Split view
            await waitForEvidence(page, () =>
              page.locator('[data-testid="fte-results-table"] tbody tr[data-testid^="fte-row-"] button[data-testid^="fte-row-link-"]').first().click(),
            );
            const sGeo = await measureSplitGeometry(page);
            const i18nSplit = await checkI18nIntegrity(page);

            if (locale === 'zh-TW' && theme === 'dark' && density === 'compact') {
              await snap(page, 's2_dark_zhTW_split_1440.png');
            }

            // Run WCAG AA contrast audit on en compact Light & Dark
            if (locale === 'en' && density === 'compact') {
              // Make draft dirty briefly to measure dirty indicator too
              await page.fill('[data-testid="fte-query-input"]', 'contrast');
              await sleep(80);
              const contrastSels = [
                { name: 'dialog_title', sel: '#fte-dialog-title' },
                { name: 'project_pill', sel: '[data-testid="fte-project-pill"]' },
                { name: 'context_strip', sel: '[data-testid="fte-context-strip"]' },
                { name: 'search_btn', sel: '[data-testid="fte-search-btn"]' },
                { name: 'close_btn', sel: '[data-testid="fte-close-btn"]' },
                { name: 'dirty_indicator', sel: '[data-testid="fte-dirty-indicator"]' },
                { name: 'summary_text', sel: '[data-testid="fte-summary"]' },
                { name: 'coverage_badge', sel: '[data-testid="fte-coverage-badge"]' },
                { name: 'partial_cap_badge', sel: '[data-testid="fte-partial-cap-badge"]' },
                { name: 'launch_or_chip', sel: '[data-testid="fte-active-chips"] .fte-or-chip .fte-or-val' },
                { name: 'launch_or_kw', sel: '[data-testid="fte-active-chips"] .fte-or-chip .fte-or-kw' },
                { name: 'case_chip_text', sel: '[data-testid="fte-active-chips"] .fte-tag-chip--case .fte-tag-chip-text' },
                { name: 'row_tag_launch', sel: '.fte-row-tag.launch .fte-row-tag-txt' },
                { name: 'row_tag_launch_lvl', sel: '.fte-row-tag.launch em' },
                { name: 'row_tag_case', sel: '.fte-row-tag.case .fte-row-tag-txt' },
                { name: 'row_tag_case_lvl', sel: '.fte-row-tag.case em' },
                { name: 'and_sep', sel: '.fte-op-and' },
                { name: 'status_pill', sel: '.fte-status-pill' },
                { name: 'item_id_ink4', sel: '.fte-item-id' },
                { name: 'tcid_ink3', sel: '.fte-tcid' },
                { name: 'muted_ink3_meta', sel: '[data-testid="fte-inspector-pos"]' },
                { name: 'inspector_title', sel: '[data-testid="fte-inspector-title"]' },
                { name: 'inspector_identity', sel: '[data-testid="fte-inspector-identity"]' },
                { name: 'log_body_text', sel: '[data-testid="fte-log-body"]' },
                { name: 'log_ts_muted', sel: '.fte-log-ts' },
                { name: 'page_info', sel: '[data-testid="fte-page-info"]' },
                { name: 'back_btn', sel: '[data-testid="fte-back-to-results"]' },
                { name: 'rp_link', sel: '[data-testid="fte-inspector-rp-link"]' },
              ];
              const audit = [...browseExtraContrast, ...(await auditContrast(page, contrastSels))];
              if (theme === 'light') lightContrast = audit;
              else darkContrast = audit;

              // Focus trap verification in en light compact
              if (theme === 'light') {
                await page.fill('[data-testid="fte-query-input"]', '');
                focusTrapResult = await (async () => {
                  const bounds = await page.evaluate(() => {
                    const dlg = document.querySelector('[data-testid="fte-dialog"]');
                    const f = [...dlg.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
                      .filter((el) => {
                        const r = el.getBoundingClientRect();
                        return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
                      });
                    f[f.length - 1]?.focus();
                    return { count: f.length, firstTag: f[0]?.getAttribute('data-testid') || f[0]?.tagName, lastTag: f[f.length - 1]?.getAttribute('data-testid') || f[f.length - 1]?.tagName };
                  });
                  await page.keyboard.press('Tab');
                  await sleep(60);
                  const afterTab = await page.evaluate(() => ({
                    insideDialog: Boolean(document.querySelector('[data-testid="fte-dialog"]')?.contains(document.activeElement)),
                    active: document.activeElement?.getAttribute('data-testid') || document.activeElement?.tagName,
                  }));
                  await page.keyboard.press('Shift+Tab');
                  await sleep(60);
                  const afterShiftTab = await page.evaluate(() => ({
                    insideDialog: Boolean(document.querySelector('[data-testid="fte-dialog"]')?.contains(document.activeElement)),
                    active: document.activeElement?.getAttribute('data-testid') || document.activeElement?.tagName,
                  }));
                  return { bounds, afterTab, afterShiftTab, pass: afterTab.insideDialog && afterShiftTab.insideDialog };
                })();
              }
            }

            combos.push({
              locale,
              theme,
              density,
              htmlLang: i18nBrowse.htmlLang,
              docOverflow: bGeo.docOverflow,
              tableOverflow: bGeo.tableScrollOverflow,
              avgRowH: bGeo.avgRowH,
              statusWrapped: bGeo.statusWrapped,
              subbarEllipsized: sGeo.subbarEllipsized,
              subbarClipped: sGeo.subbarClipped,
              inspHeadBtnsClipped: sGeo.inspHeadBtnsClipped,
              rawKeys: [...new Set([...i18nBrowse.rawKeys, ...i18nSplit.rawKeys])],
              brokenIcu: [...new Set([...i18nBrowse.brokenIcu, ...i18nSplit.brokenIcu])],
              hasObjObj: i18nBrowse.hasObjObj || i18nSplit.hasObjObj,
              hasUndefined: i18nBrowse.hasUndefined || i18nSplit.hasUndefined,
              summaryText: bGeo.summaryText,
              errors: tr.consoleErrors.length + tr.pageErrors.length + tr.failedResponses.length,
            });
            console.log(`  ${locale}/${theme}/${density}: avgRowH=${bGeo.avgRowH} ovf=${bGeo.docOverflow}/${bGeo.tableScrollOverflow} stWrap=${bGeo.statusWrapped} subEllip=${sGeo.subbarEllipsized} rawKeys=${i18nBrowse.rawKeys.length}`);
            await ctx.close();
          }
        }
      }

      // Also check dark amber [Bounded] badge contrast on clearing
      const ctxCd = await createAuthContext(browser, token, { width: 1440, height: 900, theme: 'dark' });
      const pCd = await ctxCd.newPage();
      await gotoProject(pCd, 'clearing', 'overview');
      await openSearchModal(pCd);
      await selectStatus(pCd, ['FAILED']);
      await selectWindow(pCd, '90d');
      await runSearchAndWait(pCd);
      const darkClearingBounded = await auditContrast(pCd, [
        { name: 'clearing_bounded_badge_dark', sel: '[data-testid="fte-coverage-badge"]' },
      ]);
      await ctxCd.close();

      metrics.suite7_localeThemeDensityA11y = {
        combos,
        lightContrast,
        darkContrast: [...(darkContrast || []), ...darkClearingBounded],
        focusTrapResult,
      };
    }
  } finally {
    await browser.close();
  }

  // Write sanitized JSON report
  metrics.meta.live429EventsObserved = live429Events;
  const sanitized = sanitizeDeep(metrics);
  const jsonStr = JSON.stringify(sanitized, null, 2);
  // Extra safety assertion before writing
  if ((_activeToken && jsonStr.includes(_activeToken)) || (RP_PASS && jsonStr.includes(RP_PASS))) {
    throw new Error('SECURITY ABORT: Detected unsanitized secret in metrics payload!');
  }
  const metricsPath = path.join(OUT_DIR, 'metrics-stage2.json');
  fs.writeFileSync(metricsPath, jsonStr, 'utf8');
  console.log('\nDONE! Wrote sanitized metrics to:', metricsPath);
  console.log('Total screenshots captured:', sanitized.screenshots.length);
}

main().catch((err) => {
  console.error('FATAL:', sanitizeString(err?.stack || err?.message || String(err)));
  process.exit(1);
});
