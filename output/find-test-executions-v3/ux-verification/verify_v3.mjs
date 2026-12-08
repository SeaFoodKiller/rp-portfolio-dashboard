#!/usr/bin/env node
/**
 * Independent UX Verification Script — ReportPortal V3.1 Find Test Executions Prototypes
 * Stage 1 (Stop Point 1) — V3.1 Post-Audit Re-Verification (read-only against offline bundle).
 *
 * Re-run command:
 *   node /Users/nick/Documents/rp-portfolio-discovery/output/find-test-executions-v3/ux-verification/verify_v3.mjs
 *
 * Requirements:
 *   - Node.js v20+
 *   - playwright-core at /Users/nick/node_modules/playwright-core
 *   - Google Chrome at /Applications/Google Chrome.app/Contents/MacOS/Google Chrome
 *
 * Intentional V3.1 DOM/contract updates accounted for transparently:
 *   - Option C Launch tags pill renamed fte-filter-toggle -> fte-pill-lattr (DEF-UX-001)
 *   - Collapsed restore pill (proto-harness-restore) moved inline inside .fte-ctx-strip (A/B)
 *     or .optc-head-right (C) when search is open, bottom-left on Dashboard (DEF-UX-005)
 *   - Page 1 iattr flagship emits canonical totalAccuracy='upper_bound' (upperBoundTotalElements=148) (DIV-02)
 *   - Non-startTime_desc sort options are <option disabled> at MVP (DIV-01)
 *   - Inspector Prev/Next stepper renders inline fte-inspector-step-error + fte-inspector-skip-btn (DEF-UX-007)
 *
 * Zero external network requests. Ephemeral HTTP server bound strictly to 127.0.0.1:0.
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('/Users/nick/node_modules/playwright-core');

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PROTO_DIR = '/Users/nick/Documents/rp-portfolio-discovery/output/find-test-executions-v3/prototype';
const OUT_DIR = '/Users/nick/Documents/rp-portfolio-discovery/output/find-test-executions-v3/ux-verification';
const SHOT_DIR = path.join(OUT_DIR, 'screenshots');
const METRICS_PATH = path.join(OUT_DIR, 'metrics.json');

fs.mkdirSync(SHOT_DIR, { recursive: true });
// Clean stale screenshots from prior run so every PNG in screenshots/ is freshly verified V3.1
for (const f of fs.readdirSync(SHOT_DIR)) {
  if (f.endsWith('.png')) fs.unlinkSync(path.join(SHOT_DIR, f));
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8',
  '.ico': 'image/x-icon',
};

const OPTIONS = [
  { id: 'a', label: 'Option A · Workspace Sheet', file: 'option-a-workspace-sheet.html' },
  { id: 'b', label: 'Option B · Split Drawer', file: 'option-b-split-drawer.html' },
  { id: 'c', label: 'Option C · Modal + Popovers', file: 'option-c-command-focus.html' },
];

const VIEWPORTS = [
  { id: '1280x720', label: '1280×720 (100%)', physicalW: 1280, physicalH: 720, cssW: 1280, cssH: 720, dpr: 1, zoomPct: 100 },
  { id: '1440x900', label: '1440×900 (100%)', physicalW: 1440, physicalH: 900, cssW: 1440, cssH: 900, dpr: 1, zoomPct: 100 },
  { id: '1728x1117', label: '1728×1117 (100%)', physicalW: 1728, physicalH: 1117, cssW: 1728, cssH: 1117, dpr: 1, zoomPct: 100 },
  { id: '1920x1080', label: '1920×1080 (100%)', physicalW: 1920, physicalH: 1080, cssW: 1920, cssH: 1080, dpr: 1, zoomPct: 100 },
  { id: '1280x720_z125', label: '1280×720 @ 125% (1024×576 CSS)', physicalW: 1280, physicalH: 720, cssW: 1024, cssH: 576, dpr: 1.25, zoomPct: 125 },
  { id: '1440x900_z125', label: '1440×900 @ 125% (1152×720 CSS)', physicalW: 1440, physicalH: 900, cssW: 1152, cssH: 720, dpr: 1.25, zoomPct: 125 },
  { id: '1920x1080_z125', label: '1920×1080 @ 125% (1536×864 CSS)', physicalW: 1920, physicalH: 1080, cssW: 1536, cssH: 864, dpr: 1.25, zoomPct: 125 },
];

const SHEET_ENTER_ANIMS = new Set(['optaEnter', 'optbEnter', 'optbDrawerIn', 'optcBgIn', 'optcSheetIn', 'optaFade', 'optaSlide', 'optbSlideIn', 'optcSubIn']);

function startServer(rootDir) {
  return new Promise((resolve, reject) => {
    const serverRequests = [];
    const server = http.createServer((req, res) => {
      const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
      let pathname = decodeURIComponent(reqUrl.pathname);
      if (pathname === '/') pathname = '/index.html';
      const resolved = path.resolve(rootDir, '.' + pathname);
      if (!resolved.startsWith(path.resolve(rootDir))) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      if (!fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
        serverRequests.push({ path: pathname, status: 404 });
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const ext = path.extname(resolved).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME[ext] || 'application/octet-stream',
        'Cache-Control': 'no-store',
      });
      serverRequests.push({ path: pathname, status: 200 });
      fs.createReadStream(resolved).pipe(res);
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}`, serverRequests });
    });
  });
}

function attachTrackers(page, baseUrl, bucket) {
  page.on('console', (msg) => {
    const type = msg.type();
    if (type === 'error') {
      bucket.consoleErrors.push({ url: page.url(), text: msg.text() });
    } else if (type === 'warning') {
      bucket.consoleWarnings.push({ url: page.url(), text: msg.text() });
    }
  });
  page.on('pageerror', (err) => {
    bucket.pageErrors.push({ url: page.url(), message: err.message });
  });
  page.on('request', (req) => {
    const u = req.url();
    if (!u.startsWith(baseUrl) && !u.startsWith('data:') && !u.startsWith('about:')) {
      bucket.externalRequests.push({ pageUrl: page.url(), requestUrl: u, type: req.resourceType() });
    }
  });
  page.on('requestfailed', (req) => {
    bucket.failedRequests.push({ pageUrl: page.url(), requestUrl: req.url(), failure: req.failure()?.errorText });
  });
  page.on('response', (res) => {
    if (res.status() >= 400) {
      bucket.httpErrors.push({ pageUrl: page.url(), requestUrl: res.url(), status: res.status() });
    }
  });
}

async function measureLayout(page, optId, filterOpen) {
  return page.evaluate(({ optId, filterOpen }) => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const dpr = window.devicePixelRatio;
    const docScrollW = document.documentElement.scrollWidth;
    const horizOverflowPx = Math.max(0, Math.round(docScrollW - vw));

    const dialog = document.querySelector('[data-testid="fte-dialog"]');
    const dialogRect = dialog ? dialog.getBoundingClientRect() : null;
    const dialogHorizOverflowPx = dialog ? Math.max(0, Math.round(dialog.scrollWidth - dialog.clientWidth)) : null;

    const scroller = document.querySelector('[data-testid="fte-table-scroll"]');
    const sRect = scroller ? scroller.getBoundingClientRect() : null;
    const table = document.querySelector('[data-testid="fte-results-table"]');
    const thead = table ? table.querySelector('thead') : null;
    const theadRect = thead ? thead.getBoundingClientRect() : null;

    let fullyVisibleRows = 0;
    let partiallyVisibleRows = 0;
    let rowHeights = [];
    let visibleRowLinkRects = [];
    let clippedStatusBadges = 0;
    let clippedRpLinks = 0;
    let cellHorizontalOverlaps = 0;
    let mixedLaunchCaseLineRows = 0;
    let visibleRowsWithDuration = 0;

    const bodyTop = sRect ? sRect.top + (theadRect ? Math.max(0, theadRect.height) : 0) : 0;
    const bodyBottom = sRect ? sRect.bottom : 0;
    const bodyHeight = Math.max(0, bodyBottom - bodyTop);

    if (table && sRect) {
      const rows = Array.from(table.querySelectorAll('tbody tr[data-testid^="fte-row-"]'));
      for (const r of rows) {
        const rr = r.getBoundingClientRect();
        if (rr.height <= 0) continue;
        rowHeights.push(rr.height);
        const visTop = Math.max(rr.top, bodyTop);
        const visBot = Math.min(rr.bottom, bodyBottom);
        const visH = Math.max(0, visBot - visTop);
        if (rr.top >= bodyTop - 0.75 && rr.bottom <= bodyBottom + 0.75) fullyVisibleRows++;
        else if (visH >= 4) partiallyVisibleRows++;

        if (visH >= 4) {
          const link = r.querySelector('[data-testid^="fte-row-link-"]');
          if (link) {
            const lr = link.getBoundingClientRect();
            visibleRowLinkRects.push({ left: lr.left, right: lr.right, top: lr.top, bottom: lr.bottom });
          }
          const stBadge = r.querySelector('.status-pill, .st-pill, .st-badge, .badge-status');
          if (stBadge) {
            const br = stBadge.getBoundingClientRect();
            if (br.width > 0 && (br.right > sRect.right + 1 || br.left < sRect.left - 1)) clippedStatusBadges++;
          }
          const rpLink = r.querySelector('a[href]');
          if (rpLink) {
            const ar = rpLink.getBoundingClientRect();
            if (ar.width > 0 && (ar.right > sRect.right + 1 || ar.left < sRect.left - 1)) clippedRpLinks++;
          }
          const tds = Array.from(r.children).filter((el) => el.getBoundingClientRect().width > 0);
          for (let i = 0; i < tds.length - 1; i++) {
            const a = tds[i].getBoundingClientRect();
            const b = tds[i + 1].getBoundingClientRect();
            if (a.right > b.left + 1.5) cellHorizontalOverlaps++;
          }
          // DEF-UX-008 check: verify no +NL badge or Launch micro-tag shares the same Y line with a Case micro-tag
          const lEls = Array.from(r.querySelectorAll('[class*="mtag--launch"], [class*="ltag"], .rmtag-l, .row-mtag--launch, .row-mtag-more--launch'));
          const cEls = Array.from(r.querySelectorAll('[class*="mtag--case"], [class*="itag"], .rmtag-c, .row-mtag--case'));
          // Also check generic overflow chips containing "+<digit>L"
          const plusL = Array.from(r.querySelectorAll('span')).filter((s) => /^\+\d+[L运運]$/.test((s.textContent || '').trim()) && s.getBoundingClientRect().width > 0);
          const allL = [...lEls, ...plusL];
          let mixed = false;
          for (const le of allL) {
            const lr = le.getBoundingClientRect();
            if (lr.width === 0) continue;
            for (const ce of cEls) {
              const cr = ce.getBoundingClientRect();
              if (cr.width === 0) continue;
              if (Math.abs(lr.top - cr.top) < 6) { mixed = true; break; }
            }
            if (mixed) break;
          }
          if (mixed) mixedLaunchCaseLineRows++;
          if (/\b\d+\.\d+s\b/.test(r.innerText)) visibleRowsWithDuration++;
        }
      }
    }

    const avgRowH = rowHeights.length ? rowHeights.reduce((a, b) => a + b, 0) / rowHeights.length : 0;
    const exactVisibleRowEquiv = avgRowH > 0 ? Number((bodyHeight / avgRowH).toFixed(2)) : 0;

    // Filter panel / popover occlusion
    let filterRect = null;
    if (filterOpen) {
      let fEl = null;
      if (optId === 'c') {
        fEl = Array.from(document.querySelectorAll('[data-testid^="fte-popover-"]')).find((el) => {
          const cs = getComputedStyle(el);
          const r = el.getBoundingClientRect();
          return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 10 && r.height > 10;
        }) || null;
      } else {
        const fp = document.querySelector('[data-testid="fte-filter-panel"]');
        if (fp) {
          const cs = getComputedStyle(fp);
          const r = fp.getBoundingClientRect();
          if (cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 10 && r.height > 10 && r.right > 0) fEl = fp;
        }
      }
      if (fEl) {
        const r = fEl.getBoundingClientRect();
        filterRect = { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
      }
    }

    const occlusion = {
      panelVisible: Boolean(filterRect),
      panelWidthPx: filterRect ? Math.round(filterRect.width) : 0,
      panelHeightPx: filterRect ? Math.round(filterRect.height) : 0,
      occlusionPctOfTableArea: 0,
      occludedVisibleScenarioLinks: 0,
      totalVisibleScenarioLinks: visibleRowLinkRects.length,
      filterBottomClippedPx: filterRect ? Math.max(0, Math.round(filterRect.bottom - vh)) : 0,
      filterRightClippedPx: filterRect ? Math.max(0, Math.round(filterRect.right - vw)) : 0,
    };

    if (filterRect && sRect && sRect.width > 0 && sRect.height > 0) {
      const ixW = Math.max(0, Math.min(filterRect.right, sRect.right) - Math.max(filterRect.left, sRect.left));
      const ixH = Math.max(0, Math.min(filterRect.bottom, sRect.bottom) - Math.max(filterRect.top, sRect.top));
      occlusion.occlusionPctOfTableArea = Number((((ixW * ixH) / (sRect.width * sRect.height)) * 100).toFixed(1));
      for (const lr of visibleRowLinkRects) {
        const ox = Math.max(0, Math.min(filterRect.right, lr.right) - Math.max(filterRect.left, lr.left));
        const oy = Math.max(0, Math.min(filterRect.bottom, lr.bottom) - Math.max(filterRect.top, lr.top));
        if (ox > 4 && oy > 4) occlusion.occludedVisibleScenarioLinks++;
      }
    }

    // Header control clipping check (including ctx-strip for inline restore pill!)
    const clippedControls = [];
    const boundRight = dialogRect ? Math.min(vw, dialogRect.right) : vw;
    const boundLeft = dialogRect ? Math.max(0, dialogRect.left) : 0;
    if (dialog) {
      const topEls = Array.from(dialog.querySelectorAll('header button, header select, header input, .fte-ctx-strip button, .opta-hdr button, .opta-hdr select, .optb-hdr button, .optb-hdr select, .optb-query-card button, .optb-query-card select, .optc-hdr button, .optc-hdr select, .optc-head button, .optc-head select'));
      const seen = new Set();
      for (const el of topEls) {
        if (seen.has(el)) continue;
        seen.add(el);
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden') continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        if (r.right > boundRight + 1.5 || r.left < boundLeft - 1.5) {
          clippedControls.push({
            testid: el.getAttribute('data-testid') || el.tagName,
            text: (el.textContent || '').trim().slice(0, 28),
            right: Math.round(r.right),
            boundRight: Math.round(boundRight),
          });
        }
      }
    }

    // Check proto-harness-restore overlap against ANY sibling interactive button (and specifically fte-page-next)
    const restorePillOverlaps = [];
    const restorePill = document.querySelector('[data-testid="proto-harness-restore"]');
    let restorePillHost = null;
    if (restorePill) {
      const pcs = getComputedStyle(restorePill);
      const pr = restorePill.getBoundingClientRect();
      if (pcs.display !== 'none' && pcs.visibility !== 'hidden' && pr.width > 0 && pr.height > 0) {
        restorePillHost = restorePill.parentElement?.className || restorePill.parentElement?.tagName || null;
        if (pr.right > boundRight + 1.5 || pr.left < boundLeft - 1.5) {
          restorePillOverlaps.push({ testid: 'VIEWPORT_EDGE', overlapPx: `${Math.round(pr.right - boundRight)}` });
        }
        const others = Array.from(document.querySelectorAll('[data-testid="fte-dialog"] button, [data-testid="fte-dialog"] select, [data-testid="fte-dialog"] a'));
        for (const c of others) {
          if (c === restorePill || restorePill.contains(c) || c.contains(restorePill)) continue;
          const ccs = getComputedStyle(c);
          if (ccs.display === 'none' || ccs.visibility === 'hidden') continue;
          const cr = c.getBoundingClientRect();
          if (cr.width === 0 || cr.height === 0) continue;
          const ox = Math.max(0, Math.min(pr.right, cr.right) - Math.max(pr.left, cr.left));
          const oy = Math.max(0, Math.min(pr.bottom, cr.bottom) - Math.max(pr.top, cr.top));
          if (ox > 2 && oy > 2) {
            restorePillOverlaps.push({
              testid: c.getAttribute('data-testid') || c.tagName,
              text: (c.textContent || '').trim().slice(0, 24),
              overlapPx: `${Math.round(ox)}x${Math.round(oy)}`,
            });
          }
        }
      }
    }

    // Duplicate visible data-testid check
    const counts = {};
    for (const el of Array.from(document.querySelectorAll('[data-testid]'))) {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      if (cs.display === 'none' || cs.visibility === 'hidden' || r.width === 0 || r.height === 0) continue;
      const id = el.getAttribute('data-testid');
      counts[id] = (counts[id] || 0) + 1;
    }
    const duplicateVisibleTestIds = Object.entries(counts).filter(([, c]) => c > 1).map(([id, count]) => ({ id, count }));

    return {
      innerWidth: vw,
      innerHeight: vh,
      devicePixelRatio: dpr,
      docScrollWidth: Math.round(docScrollW),
      horizontalOverflowPx: horizOverflowPx,
      dialogHorizOverflowPx,
      tableScroller: sRect ? {
        width: Math.round(sRect.width),
        height: Math.round(sRect.height),
        pctViewportWidth: Number(((sRect.width / vw) * 100).toFixed(1)),
        pctViewportHeight: Number(((sRect.height / vh) * 100).toFixed(1)),
        bodyHeightPx: Math.round(bodyHeight),
        theadHeightPx: theadRect ? Math.round(theadRect.height) : 0,
        tableHorizontalOverflowPx: Math.max(0, Math.round(scroller.scrollWidth - scroller.clientWidth)),
        tableScrollWidth: Math.round(scroller.scrollWidth),
        tableClientWidth: Math.round(scroller.clientWidth),
      } : null,
      rows: {
        renderedTotal: rowHeights.length,
        fullyVisible: fullyVisibleRows,
        partiallyVisible: partiallyVisibleRows,
        totalVisible: fullyVisibleRows + partiallyVisibleRows,
        exactVisibleEquiv: exactVisibleRowEquiv,
        avgRowHeightPx: Number(avgRowH.toFixed(1)),
        mixedLaunchCaseLineRows,
        visibleRowsWithDuration,
      },
      occlusion,
      clippedStatusBadges,
      clippedRpLinks,
      cellHorizontalOverlaps,
      clippedControls,
      restorePillHost,
      restorePillOverlaps,
      duplicateVisibleTestIds,
    };
  }, { optId, filterOpen });
}

async function sampleContrast(page) {
  return page.evaluate(() => {
    function parseRGBA(str) {
      if (!str || str === 'transparent') return [0, 0, 0, 0];
      const m = str.match(/rgba?\(([^)]+)\)/);
      if (!m) return [0, 0, 0, 0];
      const parts = m[1].replace(/\//g, ' ').trim().split(/[\s,]+/).map(Number);
      return [parts[0] || 0, parts[1] || 0, parts[2] || 0, parts.length >= 4 && !Number.isNaN(parts[3]) ? parts[3] : 1];
    }
    function blend(fg, bg) {
      const a = fg[3];
      return [fg[0] * a + bg[0] * (1 - a), fg[1] * a + bg[1] * (1 - a), fg[2] * a + bg[2] * (1 - a), 1];
    }
    function effectiveBg(el) {
      const chain = [];
      let cur = el;
      while (cur && cur.nodeType === 1) {
        chain.push(parseRGBA(getComputedStyle(cur).backgroundColor));
        cur = cur.parentElement;
      }
      const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
      let acc = isDark ? [11, 16, 23, 1] : [255, 255, 255, 1];
      for (let i = chain.length - 1; i >= 0; i--) {
        if (chain[i][3] > 0) acc = blend(chain[i], acc);
      }
      return acc;
    }
    function lum([r, g, b]) {
      const f = (v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    }
    function ratio(fg, bg) {
      const cFg = blend(fg, bg);
      const l1 = lum(cFg), l2 = lum(bg);
      return Number(((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)).toFixed(2));
    }
    const targets = [
      ['contextStrip', '[data-testid="fte-context-strip"]'],
      ['searchBtn', '[data-testid="fte-search-btn"]'],
      ['rowLink', '[data-testid^="fte-row-link-"]'],
      ['statusPillFailed', 'tbody tr[data-testid^="fte-row-"] .st-badge, tbody tr[data-testid^="fte-row-"] .status-pill, tbody tr[data-testid^="fte-row-"] .st-FAILED'],
      ['coverageBadge', '[data-testid="fte-coverage-badge"]'],
      ['launchTagChip', '.tag-chip--launch, .chip--launch, .ltag, [class*="ltag"]'],
      ['caseTagChip', '.tag-chip--case, .chip--case, .itag, [class*="itag"]'],
      ['dirtyIndicator', '[data-testid="fte-dirty-indicator"]'],
      ['tableHeader', 'thead th'],
      ['summaryBar', '[data-testid="fte-summary-bar"]'],
      ['pageInfo', '[data-testid="fte-page-info"]'],
    ];
    const out = [];
    for (const [name, sel] of targets) {
      const el = document.querySelector(sel);
      if (!el) continue;
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      if (cs.display === 'none' || cs.visibility === 'hidden' || r.width === 0 || r.height === 0) continue;
      const bg = effectiveBg(el);
      const cr = ratio(parseRGBA(cs.color), bg);
      const fontSize = parseFloat(cs.fontSize);
      const fontWeight = parseInt(cs.fontWeight, 10) || 400;
      const isLarge = fontSize >= 18.66 || (fontSize >= 14 && fontWeight >= 700);
      out.push({ name, fontSizePx: fontSize, fontWeight, fg: cs.color, bgRgb: `rgb(${Math.round(bg[0])}, ${Math.round(bg[1])}, ${Math.round(bg[2])})`, ratio: cr, wcagAA: cr >= (isLarge ? 3.0 : 4.5) });
    }
    return out;
  });
}

// V3.1 canonical filter-control helper (uses fte-pill-lattr on Option C!)
async function ensureFilterControlOpen(page, optId, kind) {
  if (optId === 'a' || optId === 'b') {
    const open = await page.evaluate(() => Boolean(window.__FTE_V3_STATE__?.filtersOpen));
    if (!open) await page.locator('[data-testid="fte-filter-toggle"]').click();
  } else if (optId === 'c') {
    const map = {
      status: 'fte-pill-status',
      window: 'fte-pill-window',
      lattr: 'fte-pill-lattr',
      iattr: 'fte-pill-iattr',
    };
    const active = await page.evaluate(() => window.__FTE_V3_STATE__?.activePopover);
    if (active !== kind) {
      await page.locator(`[data-testid="${map[kind]}"]`).click();
    }
  }
}

async function main() {
  const { server, baseUrl, serverRequests } = await startServer(PROTO_DIR);
  let browser;
  const trackers = {
    consoleErrors: [],
    consoleWarnings: [],
    pageErrors: [],
    externalRequests: [],
    failedRequests: [],
    httpErrors: [],
  };

  const results = {
    meta: {
      passVersion: 'V3.1-post-audit-reverification',
      timestamp: new Date().toISOString(),
      nodeVersion: process.version,
      chromeExecutable: CHROME_PATH,
      chromeVersion: null,
      baseUrl,
      zoomMethod: 'Playwright browser context { viewport: { width: Math.round(W/1.25), height: Math.round(H/1.25) }, deviceScaleFactor: 1.25 } — mirrors desktop Chromium Ctrl+`+` 125% reflow zoom (1/1.25 CSS viewport width/height, triggers identical CSS media queries and layout reflow, devicePixelRatio=1.25, physical output W×H px).',
    },
    hub: {},
    viewportMatrix: [],
    optionCPopoverAudit: [],
    restorePillProbe: [],
    remediationVerification: {},
    contrastAudit: [],
    primaryAcceptance: {},
    secondaryScenarios: {},
    localesThemesDensities: [],
    screenshotsCaptured: [],
    errors: trackers,
    serverRequestCount: 0,
  };

  try {
    browser = await chromium.launch({
      executablePath: CHROME_PATH,
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-dev-shm-usage',
        '--disable-background-networking',
        '--disable-default-apps',
        '--disable-sync',
        '--disable-translate',
        '--metrics-recording-only',
        '--no-first-run',
      ],
    });
    results.meta.chromeVersion = browser.version();
    console.log(`Launched Chrome ${browser.version()} serving ${baseUrl}`);

    // =========================================================================
    // 1. PROTOTYPE HUB (index.html) + DEF-UX-012a / 012f
    // =========================================================================
    {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      attachTrackers(page, baseUrl, trackers);
      await page.goto(`${baseUrl}/index.html`, { waitUntil: 'networkidle' });
      const hubInfo = await page.evaluate(() => {
        const links = Array.from(document.querySelectorAll('a[href]')).map((a) => ({
          href: a.getAttribute('href'),
          resolved: a.href,
          text: (a.textContent || '').trim().slice(0, 60),
          isPrimaryBtn: a.classList.contains('btn--primary'),
          rect: a.getBoundingClientRect().toJSON(),
        }));
        const primaryCtas = links.filter((l) => l.isPrimaryBtn && /option-[abc]/.test(l.href || '')).map((l) => ({
          text: l.text,
          top: Math.round(l.rect.top),
          bottom: Math.round(l.rect.bottom),
          aboveFold1440x900: l.rect.bottom <= window.innerHeight && l.rect.top >= 0,
        }));
        const visibleText = document.body.innerText || '';
        const backtickMatches = visibleText.match(/`[^`\n]{1,40}`/g) || [];
        const hasFavicon = Boolean(document.querySelector('link[rel~="icon"]'));
        const rowClaimMatch = visibleText.match(/\d+[–-]\d+\+?\s*rows/gi) || [];
        return {
          title: document.title,
          htmlLang: document.documentElement.lang,
          hasFavicon,
          horizontalOverflowPx: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)),
          hasA: links.some((l) => (l.href || '').includes('option-a-workspace-sheet.html')),
          hasB: links.some((l) => (l.href || '').includes('option-b-split-drawer.html')),
          hasC: links.some((l) => (l.href || '').includes('option-c-command-focus.html')),
          primaryCtas,
          allPrimaryCtasAboveFold: primaryCtas.length === 3 && primaryCtas.every((c) => c.aboveFold1440x900),
          literalBacktickMatches: backtickMatches,
          rowClaimMentions: rowClaimMatch,
          optionLinks: links.filter((l) => /option-[abc]/.test(l.href || '')).map((l) => ({ href: l.href, resolved: l.resolved })),
        };
      });
      const linkChecks = [];
      for (const opt of OPTIONS) {
        const target = hubInfo.optionLinks.find((l) => l.href.includes(opt.file));
        const resp = target ? await page.request.get(target.resolved) : null;
        linkChecks.push({ option: opt.id, href: target?.href || null, status: resp?.status() || null, ok: resp?.status() === 200 });
      }
      await page.screenshot({ path: path.join(SHOT_DIR, 'hub_light_1440.png'), fullPage: false });
      results.screenshotsCaptured.push('hub_light_1440.png');
      await page.setViewportSize({ width: 1280, height: 720 });
      const overflow1280Px = await page.evaluate(() => Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)));
      results.hub = {
        ...hubInfo,
        linkChecks,
        overflow1280Px,
        pass: hubInfo.hasA && hubInfo.hasB && hubInfo.hasC && linkChecks.every((c) => c.ok) && hubInfo.horizontalOverflowPx === 0 && overflow1280Px === 0,
      };
      await ctx.close();
      console.log('1. Hub verified:', results.hub.pass, '| backticks:', hubInfo.literalBacktickMatches.length, '| CTAs above fold:', hubInfo.allPrimaryCtasAboveFold, '| favicon:', hubInfo.hasFavicon);
    }

    // =========================================================================
    // 2. VIEWPORT & 125% ZOOM VISIBILITY MATRIX (ALL 3 OPTIONS × 7 VIEWPORTS)
    // =========================================================================
    for (const vp of VIEWPORTS) {
      const ctx = await browser.newContext({ viewport: { width: vp.cssW, height: vp.cssH }, deviceScaleFactor: vp.dpr });
      const page = await ctx.newPage();
      attachTrackers(page, baseUrl, trackers);

      for (const opt of OPTIONS) {
        for (const harness of ['collapsed', 'open']) {
          for (const filterState of ['open', 'closed']) {
            const extra = opt.id === 'c' ? '' : `&filters=${filterState}`;
            const url = `${baseUrl}/${opt.file}?view=search&project=clearing&preset=flagship&theme=light&locale=en&density=compact&harness=${harness}${extra}`;
            await page.goto(url, { waitUntil: 'load' });
            await page.waitForSelector('[data-testid="fte-results-table"]', { timeout: 5000 });
            await page.waitForTimeout(180);
            if (opt.id === 'c' && filterState === 'open') {
              // V3.1: Click newly renamed Launch tags pill fte-pill-lattr directly!
              await page.locator('[data-testid="fte-pill-lattr"]').click();
              await page.waitForTimeout(140);
            }
            const m = await measureLayout(page, opt.id, filterState === 'open');
            results.viewportMatrix.push({
              option: opt.id,
              viewportId: vp.id,
              viewportLabel: vp.label,
              physical: `${vp.physicalW}x${vp.physicalH}`,
              zoomPct: vp.zoomPct,
              harness,
              filterState,
              ...m,
            });

            if (harness === 'collapsed') {
              let shotName = null;
              if (vp.id === '1280x720' && filterState === 'open') shotName = `opt${opt.id}_1280x720_filters_open.png`;
              if (vp.id === '1280x720' && filterState === 'closed') shotName = `opt${opt.id}_1280x720_filters_closed.png`;
              if (vp.id === '1440x900' && filterState === 'open') shotName = `opt${opt.id}_1440x900_filters_open.png`;
              if (vp.id === '1728x1117' && filterState === 'open') shotName = `opt${opt.id}_1728x1117_filters_open.png`;
              if (vp.id === '1920x1080' && filterState === 'open') shotName = `opt${opt.id}_1920x1080_filters_open.png`;
              if (vp.id === '1440x900_z125' && filterState === 'open') shotName = `opt${opt.id}_1440x900_zoom125_filters_open.png`;
              if (vp.id === '1280x720_z125' && filterState === 'open') shotName = `opt${opt.id}_1280x720_zoom125_filters_open.png`;
              if (shotName) {
                await page.screenshot({ path: path.join(SHOT_DIR, shotName), fullPage: false });
                results.screenshotsCaptured.push(shotName);
              }
            }
            if (harness === 'open' && vp.id === '1280x720' && filterState === 'open' && opt.id === 'a') {
              await page.screenshot({ path: path.join(SHOT_DIR, 'opta_1280x720_harness_open.png'), fullPage: false });
              results.screenshotsCaptured.push('opta_1280x720_harness_open.png');
            }
          }
        }
      }
      await ctx.close();
      console.log(`2. Viewport ${vp.id} measured for A/B/C`);
    }

    // 2b. Option C ALL 4 popovers (URL deep-link + real click!) — DEF-UX-001
    for (const vp of [VIEWPORTS[0], VIEWPORTS[1], VIEWPORTS[4]]) {
      const ctx = await browser.newContext({ viewport: { width: vp.cssW, height: vp.cssH }, deviceScaleFactor: vp.dpr });
      const page = await ctx.newPage();
      attachTrackers(page, baseUrl, trackers);
      const pillMap = { status: 'fte-pill-status', window: 'fte-pill-window', lattr: 'fte-pill-lattr', iattr: 'fte-pill-iattr' };
      for (const pop of ['status', 'window', 'lattr', 'iattr']) {
        // Test URL deep-link
        await page.goto(`${baseUrl}/option-c-command-focus.html?view=search&project=clearing&preset=flagship&harness=collapsed&popover=${pop}`, { waitUntil: 'load' });
        await page.waitForTimeout(160);
        const openedByUrlParam = await page.evaluate((k) => Boolean(document.querySelector(`[data-testid="fte-popover-${k}"]`)), pop);
        // Test clean real click
        await page.goto(`${baseUrl}/option-c-command-focus.html?view=search&project=clearing&preset=flagship&harness=collapsed`, { waitUntil: 'load' });
        await page.waitForTimeout(160);
        await page.locator(`[data-testid="${pillMap[pop]}"]`).click();
        await page.waitForTimeout(120);
        const m = await measureLayout(page, 'c', true);
        const ariaExpanded = await page.locator(`[data-testid="${pillMap[pop]}"]`).getAttribute('aria-expanded');
        results.optionCPopoverAudit.push({
          viewportId: vp.id,
          popover: pop,
          openedByUrlParam,
          openedByClick: m.occlusion.panelVisible && ariaExpanded === 'true',
          ariaExpanded,
          occlusion: m.occlusion,
        });
      }
      await ctx.close();
    }

    // 2c. Restore-pill probe across ALL 7 viewports (harness=collapsed) — DEF-UX-005
    for (const vp of VIEWPORTS) {
      const ctx = await browser.newContext({ viewport: { width: vp.cssW, height: vp.cssH }, deviceScaleFactor: vp.dpr });
      const page = await ctx.newPage();
      attachTrackers(page, baseUrl, trackers);
      for (const opt of OPTIONS) {
        await page.goto(`${baseUrl}/${opt.file}?view=search&project=clearing&preset=flagship&harness=collapsed`, { waitUntil: 'load' });
        await page.waitForSelector('[data-testid="fte-page-next"]');
        await page.waitForTimeout(180);
        let trialClickOk = true;
        try {
          await page.locator('[data-testid="fte-page-next"]').click({ trial: true, timeout: 1500 });
        } catch {
          trialClickOk = false;
        }
        const hit = await page.evaluate(() => {
          const pill = document.querySelector('[data-testid="proto-harness-restore"]');
          const next = document.querySelector('[data-testid="fte-page-next"]');
          const pr = pill?.getBoundingClientRect();
          const nr = next?.getBoundingClientRect();
          const topEl = nr ? document.elementFromPoint(nr.left + nr.width / 2, nr.top + nr.height / 2) : null;
          const ox = pr && nr ? Math.max(0, Math.min(pr.right, nr.right) - Math.max(pr.left, nr.left)) : 0;
          const oy = pr && nr ? Math.max(0, Math.min(pr.bottom, nr.bottom) - Math.max(pr.top, nr.top)) : 0;
          return {
            pillVisible: Boolean(pr && pr.width > 0 && pr.height > 0),
            pillInCtxStrip: Boolean(pill?.closest('.fte-ctx-strip')),
            pillInOptCHead: Boolean(pill?.closest('.optc-head-right, .optc-hdr, header')),
            pillRightClippedPx: pr ? Math.max(0, Math.round(pr.right - window.innerWidth)) : 0,
            overlapWithNextPx: `${Math.round(ox)}x${Math.round(oy)}`,
            overlapAreaPctOfNext: nr && nr.width && nr.height ? Number((((ox * oy) / (nr.width * nr.height)) * 100).toFixed(1)) : 0,
            blockedAtCenter: topEl === pill || Boolean(pill?.contains(topEl)),
          };
        });
        results.restorePillProbe.push({ option: opt.id, viewport: vp.id, trialClickOk, ...hit });
      }
      await ctx.close();
    }
    console.log('2c. Restore-pill probe: blocked =', results.restorePillProbe.filter((x) => !x.trialClickOk || x.blockedAtCenter).length, '/', results.restorePillProbe.length);

    // =========================================================================
    // 2d. EXPLICIT REMEDIATION CHECKS (DEF-UX-001..012 + DIV-01/02/03/14)
    // =========================================================================
    {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      page.setDefaultTimeout(6000);
      attachTrackers(page, baseUrl, trackers);
      const rem = {};

      // DEF-UX-002: addTag() must NOT leave openSuggestScope stuck open; 1st Esc closes inspector
      rem.def002_suggestReset = {};
      for (const opt of OPTIONS) {
        await page.goto(`${baseUrl}/${opt.file}?view=search&project=clearing&preset=flagship&harness=collapsed`, { waitUntil: 'load' });
        await page.waitForTimeout(180);
        await ensureFilterControlOpen(page, opt.id, 'lattr');
        await page.locator('[data-testid="fte-lattr-input"]').fill('env:sit');
        await page.locator('[data-testid="fte-lattr-add-btn"]').click();
        await page.waitForTimeout(40);
        const afterAdd = await page.evaluate(() => ({
          openSuggestScope: window.__FTE_V3_STATE__.openSuggestScope,
          dropdownVisible: Boolean((document.querySelector('[data-testid="fte-lattr-suggestions"]')?.getBoundingClientRect().height || 0) > 0),
        }));
        if (opt.id === 'b') {
          await page.locator('[data-testid="fte-filter-panel"] button[data-action="apply-and-search"], [data-testid="fte-filter-panel"] button.btn--primary').first().click();
        } else {
          await page.locator('[data-testid="fte-search-btn"]').click();
        }
        await page.waitForTimeout(40);
        const afterSearch = await page.evaluate(() => ({
          openSuggestScope: window.__FTE_V3_STATE__.openSuggestScope,
          dropdownVisible: Boolean((document.querySelector('[data-testid="fte-lattr-suggestions"]')?.getBoundingClientRect().height || 0) > 0),
        }));
        await page.locator('[data-testid^="fte-row-link-"]').first().click();
        await page.waitForSelector('[data-testid="fte-inspector"]');
        await page.keyboard.press('Escape');
        await page.waitForTimeout(40);
        const closedOnFirstEsc = await page.evaluate(() => !document.querySelector('[data-testid="fte-inspector"]'));
        rem.def002_suggestReset[opt.id] = {
          afterAdd,
          afterSearch,
          closedOnFirstEsc,
          pass: afterAdd.openSuggestScope === null && !afterAdd.dropdownVisible && afterSearch.openSuggestScope === null && !afterSearch.dropdownVisible && closedOnFirstEsc,
        };
      }

      // DEF-UX-004: Option B Apply & search closes drawer & scrim
      await page.goto(`${baseUrl}/option-b-split-drawer.html?view=search&project=clearing&preset=flagship&harness=collapsed&filters=open`, { waitUntil: 'load' });
      await page.waitForTimeout(180);
      await page.locator('[data-testid="fte-filter-panel"] button.btn--primary').first().click();
      await page.waitForTimeout(80);
      rem.def004_optBDrawerClosesOnApply = await page.evaluate(() => {
        const panel = document.querySelector('[data-testid="fte-filter-panel"]');
        const nextBtn = document.querySelector('[data-testid="fte-page-next"]');
        const nr = nextBtn?.getBoundingClientRect();
        const hit = nr ? document.elementFromPoint(nr.left + nr.width / 2, nr.top + nr.height / 2) : null;
        return {
          filtersOpenAfterApply: window.__FTE_V3_STATE__.filtersOpen,
          panelVisible: Boolean(panel && panel.getBoundingClientRect().width > 0),
          nextBlockedByScrim: Boolean(hit && hit.classList?.contains('optb-filter-scrim')),
          pass: !window.__FTE_V3_STATE__.filtersOpen && !(panel && panel.getBoundingClientRect().width > 0) && !(hit && hit.classList?.contains('optb-filter-scrim')),
        };
      });

      // DEF-UX-006: Zero sheet re-animation on keystroke / status toggle / locale change!
      rem.def006_zeroReAnimation = {};
      for (const opt of OPTIONS) {
        const fp = opt.id === 'c' ? '' : '&filters=open';
        await page.goto(`${baseUrl}/${opt.file}?view=search&project=clearing&preset=flagship&harness=collapsed${fp}`, { waitUntil: 'load' });
        await page.waitForTimeout(260);
        await page.locator('[data-testid="fte-query-input"]').focus();
        await page.keyboard.type('x');
        const onKeystroke = await page.evaluate((bad) => {
          const all = document.getAnimations().map((a) => a.animationName || 'unnamed');
          const dlgOpacity = parseFloat(getComputedStyle(document.querySelector('[data-testid="fte-dialog"]')).opacity);
          return { all, badRunning: all.filter((n) => bad.includes(n)), dlgOpacity };
        }, [...SHEET_ENTER_ANIMS]);
        // Also switch locale and check right away (0ms after change!)
        await page.locator('[data-testid="fte-locale-select"]').selectOption('zh-TW');
        const onLocaleSwitch = await page.evaluate((bad) => {
          const all = document.getAnimations().map((a) => a.animationName || 'unnamed');
          const dlgOpacity = parseFloat(getComputedStyle(document.querySelector('[data-testid="fte-dialog"]')).opacity);
          return { all, badRunning: all.filter((n) => bad.includes(n)), dlgOpacity };
        }, [...SHEET_ENTER_ANIMS]);
        rem.def006_zeroReAnimation[opt.id] = {
          onKeystroke,
          onLocaleSwitch,
          pass: onKeystroke.badRunning.length === 0 && onLocaleSwitch.badRunning.length === 0 && onKeystroke.dlgOpacity === 1 && onLocaleSwitch.dlgOpacity === 1,
        };
      }

      // DEF-UX-007: Inspector Prev/Next stepper inline error + Skip button past unavailable row 109 (forbidden_403)
      rem.def007_stepperUnavailable = {};
      for (const opt of OPTIONS) {
        await page.goto(`${baseUrl}/${opt.file}?view=search&project=clearing&preset=page3&harness=collapsed`, { waitUntil: 'load' });
        await page.waitForTimeout(180);
        // Open row 108 (#4315/#91108) right before row 109 (#4315/#91109 forbidden_403)
        await page.locator('[data-testid="fte-row-link-4315-91108"]').click();
        await page.waitForSelector('[data-testid="fte-inspector"]');
        await page.locator('[data-testid="fte-inspector-next"]').click();
        await page.waitForTimeout(60);
        const errState = await page.evaluate(() => {
          const errEl = document.querySelector('[data-testid="fte-inspector-step-error"]');
          const skipEl = document.querySelector('[data-testid="fte-inspector-skip-btn"]');
          return {
            errVisible: Boolean(errEl && errEl.getBoundingClientRect().height > 0),
            errText: errEl ? errEl.innerText.replace(/\s+/g, ' ').trim() : null,
            errFocused: document.activeElement === errEl,
            skipVisible: Boolean(skipEl && skipEl.getBoundingClientRect().width > 0),
            skipText: skipEl ? skipEl.innerText.trim() : null,
            activeItemIdStill108: window.__FTE_V3_STATE__.activeDetail?.item?.itemId === 91108,
          };
        });
        if (opt.id === 'a' && errState.errVisible) {
          await page.screenshot({ path: path.join(SHOT_DIR, 'opta_stepper_error_p3_1440.png'), fullPage: false });
          results.screenshotsCaptured.push('opta_stepper_error_p3_1440.png');
        }
        let skippedToId = null;
        let errClearedAfterSkip = false;
        if (errState.skipVisible) {
          await page.locator('[data-testid="fte-inspector-skip-btn"]').click();
          await page.waitForTimeout(60);
          skippedToId = await page.evaluate(() => window.__FTE_V3_STATE__.activeDetail?.item?.itemId);
          errClearedAfterSkip = await page.evaluate(() => !document.querySelector('[data-testid="fte-inspector-step-error"]'));
        }
        // Also test Prev from row 110 -> hits row 109 error -> Skip Prev -> lands back on 108!
        let prevHitErr = false;
        let prevSkippedTo = null;
        if (skippedToId === 91110) {
          await page.locator('[data-testid="fte-inspector-prev"]').click();
          await page.waitForTimeout(60);
          prevHitErr = await page.locator('[data-testid="fte-inspector-step-error"]').isVisible();
          if (await page.locator('[data-testid="fte-inspector-skip-btn"]').isVisible()) {
            await page.locator('[data-testid="fte-inspector-skip-btn"]').click();
            await page.waitForTimeout(60);
            prevSkippedTo = await page.evaluate(() => window.__FTE_V3_STATE__.activeDetail?.item?.itemId);
          }
        }
        rem.def007_stepperUnavailable[opt.id] = {
          errState,
          skippedToId,
          errClearedAfterSkip,
          prevHitErr,
          prevSkippedTo,
          pass: errState.errVisible && errState.skipVisible && errState.activeItemIdStill108 && skippedToId === 91110 && errClearedAfterSkip && prevHitErr && prevSkippedTo === 91108,
        };
      }

      // DEF-UX-010: Option C header controls at 1152x720 (1440@125%) & 1024x576 (1280@125%)
      rem.def010_optCHeaderNarrow = {};
      for (const dims of [{ id: '1440_z125', w: 1152, h: 720 }, { id: '1280_z125', w: 1024, h: 576 }]) {
        await page.setViewportSize({ width: dims.w, height: dims.h });
        await page.goto(`${baseUrl}/option-c-command-focus.html?view=search&project=clearing&preset=flagship&harness=collapsed`, { waitUntil: 'load' });
        await page.waitForTimeout(140);
        rem.def010_optCHeaderNarrow[dims.id] = await page.evaluate(() => {
          const vis = (sel) => {
            const el = document.querySelector(sel);
            if (!el) return false;
            const cs = getComputedStyle(el);
            const r = el.getBoundingClientRect();
            return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0 && r.right <= window.innerWidth + 1;
          };
          const ctxText = document.querySelector('[data-testid="fte-context-strip"], .optc-ctx-pill')?.innerText.replace(/\s+/g, ' ').trim() || '';
          return {
            ctxPillVisible: vis('[data-testid="fte-context-strip"], .optc-ctx-pill'),
            ctxPillText: ctxText,
            densityVisible: vis('[data-testid="fte-density-toggle"]'),
            localeVisible: vis('[data-testid="fte-locale-select"]'),
            restorePillVisible: vis('[data-testid="proto-harness-restore"]'),
          };
        });
      }
      await page.setViewportSize({ width: 1440, height: 900 });

      // DEF-UX-011: Option B Split View active row top visibility, footer wrap, window select text, Duration at 1280
      await page.goto(`${baseUrl}/option-b-split-drawer.html?view=search&project=clearing&preset=page3&harness=collapsed`, { waitUntil: 'load' });
      await page.waitForTimeout(180);
      await page.evaluate(() => { document.querySelector('[data-testid="fte-table-scroll"]').scrollTop = 480; });
      await page.locator('[data-testid="fte-row-link-4315-91108"]').click();
      await page.waitForSelector('[data-testid="fte-inspector"]');
      await page.waitForTimeout(80);
      const splitCheck = await page.evaluate(() => {
        const sc = document.querySelector('[data-testid="fte-table-scroll"]')?.getBoundingClientRect();
        const activeLink = document.querySelector('[data-testid="fte-row-link-4315-91108"]')?.getBoundingClientRect();
        const pageInfo = document.querySelector('[data-testid="fte-page-info"]');
        const pageInfoH = pageInfo ? Math.round(pageInfo.getBoundingClientRect().height) : 0;
        const winSel = document.querySelector('.optb-inline-sel[data-testid="fte-window-select"], header [data-testid="fte-window-select"]');
        const winSelW = winSel ? Math.round(winSel.getBoundingClientRect().width) : null;
        return {
          activeTopPx: activeLink ? Math.round(activeLink.top) : null,
          scrollerTopPx: sc ? Math.round(sc.top) : null,
          activeRowTopClippedPx: activeLink && sc ? Math.max(0, Math.round(sc.top - activeLink.top)) : null,
          activeRowBottomClippedPx: activeLink && sc ? Math.max(0, Math.round(activeLink.bottom - sc.bottom)) : null,
          splitFooterInfoHeightPx: pageInfoH,
          splitFooterInfoText: pageInfo?.innerText.replace(/\s+/g, ' ').trim() || '',
          winSelWidthPx: winSelW,
        };
      });
      await page.setViewportSize({ width: 1280, height: 720 });
      await page.goto(`${baseUrl}/option-b-split-drawer.html?view=search&project=clearing&preset=flagship&harness=collapsed`, { waitUntil: 'load' });
      await page.waitForTimeout(100);
      const optB1280HasDur = await page.evaluate(() => {
        const firstRow = document.querySelector('tbody tr[data-testid^="fte-row-"]');
        return Boolean(firstRow && /\b\d+\.\d+s\b/.test(firstRow.innerText));
      });
      rem.def011_optBSplitAnd1280Dur = {
        ...splitCheck,
        optB1280DurationVisible: optB1280HasDur,
        pass: splitCheck.activeRowTopClippedPx === 0 && splitCheck.activeRowBottomClippedPx === 0 && optB1280HasDur,
      };
      await page.setViewportSize({ width: 1440, height: 900 });

      // DEF-UX-012b/c/d/e/f + DIV-01/03/14
      const favicons = {};
      const div01Sorts = {};
      const placeholders = {};
      const singularGrammar = {};
      const div03All4Statuses = {};
      const closeFocusReturn = {};
      for (const opt of OPTIONS) {
        await page.goto(`${baseUrl}/${opt.file}?view=search&project=payments-api&preset=flagship&locale=en&harness=collapsed`, { waitUntil: 'load' });
        await page.waitForTimeout(100);
        favicons[opt.id] = await page.evaluate(() => Boolean(document.querySelector('link[rel~="icon"]')));
        div01Sorts[opt.id] = await page.evaluate(() => {
          const sel = document.querySelector('[data-testid="fte-sort-select"]');
          const opts = sel ? Array.from(sel.options).map((o) => ({ value: o.value, disabled: o.disabled, selected: o.selected })) : [];
          const enabled = opts.filter((o) => !o.disabled).map((o) => o.value);
          return { opts, enabled, pass: enabled.length === 1 && enabled[0] === 'startTime_desc' && opts.length >= 2 };
        });
        await ensureFilterControlOpen(page, opt.id, 'lattr');
        const phEn = await page.locator('[data-testid="fte-launch-name-input"]').getAttribute('placeholder');
        await page.goto(`${baseUrl}/${opt.file}?view=search&project=payments-api&preset=flagship&locale=zh-CN&harness=collapsed`, { waitUntil: 'load' });
        await ensureFilterControlOpen(page, opt.id, 'lattr');
        const phCn = await page.locator('[data-testid="fte-launch-name-input"]').getAttribute('placeholder');
        await page.goto(`${baseUrl}/${opt.file}?view=search&project=payments-api&preset=flagship&locale=zh-TW&harness=collapsed`, { waitUntil: 'load' });
        await ensureFilterControlOpen(page, opt.id, 'lattr');
        const phTw = await page.locator('[data-testid="fte-launch-name-input"]').getAttribute('placeholder');
        placeholders[opt.id] = { phEn, phCn, phTw, cleanNoClearingIrs: !/sys-test-irs/i.test(`${phEn} ${phCn} ${phTw}`) };

        // Singular grammar check (1 matching execution)
        await page.goto(`${baseUrl}/${opt.file}?view=search&project=clearing&preset=long&locale=en&harness=collapsed`, { waitUntil: 'load' });
        const sumText = await page.locator('[data-testid="fte-summary-bar"]').innerText();
        singularGrammar[opt.id] = { sumText: sumText.replace(/\s+/g, ' ').trim(), pass: /\b1 matching execution\b(?!s)/i.test(sumText) };

        // DIV-03: selecting ALL 4 statuses alone with empty text & 14d_auto rejected as non-narrowing
        await page.locator('[data-testid="fte-reset-btn"]').click();
        await ensureFilterControlOpen(page, opt.id, 'status');
        for (const st of ['FAILED', 'PASSED', 'SKIPPED', 'INTERRUPTED']) {
          await page.locator(`[data-testid="fte-status-${st}"]`).click();
        }
        const epBefore = await page.evaluate(() => window.__FTE_V3_STATE__.epoch);
        if (opt.id === 'b') {
          await page.locator('[data-testid="fte-filter-panel"] button.btn--primary').first().click();
        } else {
          await page.locator('[data-testid="fte-search-btn"]').click();
        }
        await page.waitForTimeout(40);
        div03All4Statuses[opt.id] = await page.evaluate((epBefore) => ({
          errText: document.querySelector('[data-testid="fte-validation-error"]')?.innerText.trim() || null,
          epochUnchanged: window.__FTE_V3_STATE__.epoch === epBefore,
          pass: Boolean(document.querySelector('[data-testid="fte-validation-error"]')) && window.__FTE_V3_STATE__.epoch === epBefore,
        }), epBefore);

        // DEF-UX-012e: close overlay restores focus to exact split trigger pj-open-cross-search-btn
        // Also check bottom-left restore pill on Dashboard!
        await page.goto(`${baseUrl}/${opt.file}?view=dashboard&project=clearing&harness=collapsed`, { waitUntil: 'load' });
        const dashPill = await page.evaluate(() => {
          const p = document.querySelector('[data-testid="proto-harness-restore"]');
          const r = p?.getBoundingClientRect();
          return r ? { left: Math.round(r.left), bottom: Math.round(window.innerHeight - r.bottom), isBottomLeft: r.left < 100 && r.bottom > window.innerHeight - 60 } : null;
        });
        await page.locator('[data-testid="pj-open-cross-search-btn"]').click();
        await page.waitForSelector('[data-testid="fte-dialog"]');
        await page.keyboard.press('Escape');
        await page.waitForTimeout(40);
        const focusedAfterClose = await page.evaluate(() => document.activeElement?.getAttribute?.('data-testid') || document.activeElement?.id || document.activeElement?.tagName);
        closeFocusReturn[opt.id] = { focusedAfterClose, exactTrigger: focusedAfterClose === 'pj-open-cross-search-btn', dashPill };
      }

      rem.def012_polish = { favicons, placeholders, singularGrammar, closeFocusReturn };
      rem.div01_disabledGatedSorts = div01Sorts;
      rem.div03_all4StatusesRejected = div03All4Statuses;
      results.remediationVerification = rem;
      await ctx.close();
      console.log('2d. Remediation probes done.');
    }

    // Contrast audit on Option A (Light & Dark)
    {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      attachTrackers(page, baseUrl, trackers);
      for (const theme of ['light', 'dark']) {
        await page.goto(`${baseUrl}/option-a-workspace-sheet.html?view=search&project=clearing&preset=flagship&theme=${theme}&harness=collapsed&filters=open`, { waitUntil: 'load' });
        await page.locator('[data-testid="fte-query-input"]').fill('draft');
        await page.waitForTimeout(40);
        results.contrastAudit.push({ option: 'a', theme, samples: await sampleContrast(page) });
      }
      await ctx.close();
    }

    // =========================================================================
    // 3. FULL PRIMARY ACCEPTANCE SCENARIO — 100% UNASSISTED ON ALL 3 OPTIONS
    //    (Using harness=collapsed to ALSO prove pagination works with bar hidden!)
    // =========================================================================
    for (const opt of OPTIONS) {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      page.setDefaultTimeout(7000);
      attachTrackers(page, baseUrl, trackers);
      const report = { option: opt.id, steps: {}, pass: true };
      const fail = (msg) => { report.pass = false; (report.failures ||= []).push(msg); };

      try {
        await page.goto(`${baseUrl}/${opt.file}?view=dashboard&project=clearing&theme=light&locale=en&density=compact&harness=collapsed`, { waitUntil: 'load' });
        await page.waitForSelector('[data-testid="pj-global-search"]');

        const initDash = await page.evaluate(() => ({
          dashCtx: Object.assign({}, window.__FTE_V3_STATE__.dashCtx),
          rowCount: document.querySelectorAll('[data-testid="pj-dashboard-rows"] tbody tr').length,
          epoch: window.__FTE_V3_STATE__.epoch,
        }));
        report.steps.initDashboard = initDash;

        // '/' local filter
        await page.locator('body').click({ position: { x: 10, y: 10 } });
        await page.keyboard.press('/');
        const focusedSlash = await page.evaluate(() => document.activeElement?.id);
        if (focusedSlash !== 'pj-global-search') fail(`'/' focused ${focusedSlash}`);
        await page.keyboard.type('margin');
        await page.waitForTimeout(40);
        const afterLocal = await page.evaluate(() => ({
          localQ: window.__FTE_V3_STATE__.localQ,
          filteredRows: document.querySelectorAll('[data-testid="pj-dashboard-rows"] tbody tr').length,
          dialogOpen: Boolean(document.querySelector('[data-testid="fte-dialog"]')),
          epoch: window.__FTE_V3_STATE__.epoch,
        }));
        if (afterLocal.dialogOpen || afterLocal.epoch !== 0) fail('Local search leaked into cross-launch search');
        report.steps.localSearchSlash = { focusedSlash, ...afterLocal };

        if (opt.id === 'a') {
          await page.screenshot({ path: path.join(SHOT_DIR, 'opta_dashboard_entry_1440.png'), fullPage: false });
          results.screenshotsCaptured.push('opta_dashboard_entry_1440.png');
        }

        // Entry points: Shift+Enter (also checks DIV-14 clean seed without hidden flagship tags!), Alt+Shift+F, Zero-match CTA, Split button
        await page.locator('#pj-global-search').focus();
        await page.keyboard.press('Shift+Enter');
        await page.waitForTimeout(40);
        const shiftEnter = await page.evaluate(() => ({
          dialogOpen: Boolean(document.querySelector('[data-testid="fte-dialog"]')),
          seededText: window.__FTE_V3_STATE__.draft.text,
          cleanNoHiddenTags: window.__FTE_V3_STATE__.draft.lattr.length === 0 && window.__FTE_V3_STATE__.draft.iattr.length === 0 && window.__FTE_V3_STATE__.draft.statuses.length === 0,
          dashLocalQ: window.__FTE_V3_STATE__.localQ,
        }));
        if (!shiftEnter.dialogOpen || shiftEnter.seededText !== 'margin' || !shiftEnter.cleanNoHiddenTags) {
          fail(`Shift+Enter / DIV-14 check failed: ${JSON.stringify(shiftEnter)}`);
        }
        await page.locator('[data-testid="fte-close-btn"]').click();

        await page.locator('body').click({ position: { x: 10, y: 10 } });
        await page.keyboard.press('Alt+Shift+F');
        await page.waitForTimeout(40);
        const altShiftF = await page.evaluate(() => Boolean(document.querySelector('[data-testid="fte-dialog"]')));
        if (!altShiftF) fail('Alt+Shift+F failed');
        await page.locator('[data-testid="fte-close-btn"]').click();

        await page.locator('#pj-global-search').fill('zzzz-no-local-match');
        await page.waitForTimeout(40);
        await page.locator('[data-testid="pj-zero-match-cta"]').click();
        await page.waitForTimeout(40);
        const zeroCtaOk = await page.evaluate(() => Boolean(document.querySelector('[data-testid="fte-dialog"]')) && window.__FTE_V3_STATE__.draft.text === 'zzzz-no-local-match');
        if (!zeroCtaOk) fail('Zero-match CTA failed');
        await page.locator('[data-testid="fte-close-btn"]').click();

        await page.locator('#pj-global-search').fill('margin');
        await page.waitForTimeout(40);
        const dashSnap = await page.evaluate(() => ({ dashCtx: JSON.stringify(window.__FTE_V3_STATE__.dashCtx), localQ: window.__FTE_V3_STATE__.localQ }));

        await page.locator('[data-testid="pj-open-cross-search-btn"]').click();
        await page.waitForSelector('[data-testid="fte-dialog"]');
        report.steps.entryPoints = { shiftEnter, altShiftF, zeroCtaOk, splitBtnOpened: true };

        // Reset & build flagship query STRICTLY via real user clicks & typing (ZERO workarounds!)
        await page.locator('[data-testid="fte-reset-btn"]').click();
        const epochBeforeEdit = await page.evaluate(() => window.__FTE_V3_STATE__.epoch);

        await ensureFilterControlOpen(page, opt.id, 'status');
        await page.locator('[data-testid="fte-status-FAILED"]').click();
        const ep1 = await page.evaluate(() => window.__FTE_V3_STATE__.epoch);

        await ensureFilterControlOpen(page, opt.id, 'lattr');
        await page.locator('[data-testid="fte-lattr-input"]').fill('cycle_id:20261205-001');
        await page.locator('[data-testid="fte-lattr-add-btn"]').click();
        const ep2 = await page.evaluate(() => window.__FTE_V3_STATE__.epoch);

        await ensureFilterControlOpen(page, opt.id, 'iattr');
        await page.locator('[data-testid="fte-iattr-input"]').fill('component:Margin Calculation');
        await page.locator('[data-testid="fte-iattr-add-btn"]').click();
        const ep3 = await page.evaluate(() => window.__FTE_V3_STATE__.epoch);

        const draftCheck = await page.evaluate(() => {
          const dirtyEl = document.querySelector('[data-testid="fte-dirty-indicator"]');
          const chipsBox = document.querySelector('[data-testid="fte-active-chips"]');
          const dashedChips = chipsBox ? Array.from(chipsBox.querySelectorAll('*')).filter((el) => getComputedStyle(el).borderStyle === 'dashed').length : 0;
          return {
            dirtyVisible: Boolean(dirtyEl && getComputedStyle(dirtyEl).display !== 'none' && dirtyEl.getBoundingClientRect().width > 0),
            dashedChips,
            openSuggestScopeAfterAdds: window.__FTE_V3_STATE__.openSuggestScope,
            chipsText: chipsBox?.innerText.replace(/\s+/g, ' ').trim() || '',
          };
        });
        if (ep1 !== epochBeforeEdit || ep2 !== epochBeforeEdit || ep3 !== epochBeforeEdit) fail('Query fired during draft editing!');
        if (!draftCheck.dirtyVisible || draftCheck.dashedChips === 0) fail(`Draft diff missing: ${JSON.stringify(draftCheck)}`);
        if (draftCheck.openSuggestScopeAfterAdds !== null) fail(`Stuck openSuggestScope=${draftCheck.openSuggestScopeAfterAdds}`);
        report.steps.draftEditing = { zeroQueriesWhileEditing: ep3 === epochBeforeEdit, ...draftCheck };

        // Explicit Search submit (unassisted — NO manual drawer dismissal on Option B!)
        if (opt.id === 'b') {
          await page.locator('[data-testid="fte-filter-panel"] button.btn--primary').first().click();
        } else {
          await page.locator('[data-testid="fte-search-btn"]').click();
        }
        await page.waitForSelector('[data-testid="fte-results-table"] tbody tr[data-testid^="fte-row-"]');
        await page.waitForTimeout(50);

        const p1 = await page.evaluate(() => {
          const rows = Array.from(document.querySelectorAll('tbody tr[data-testid^="fte-row-"]'));
          const badgeEl = document.querySelector('[data-testid="fte-coverage-badge"]');
          const covBadge = badgeEl?.innerText.trim() || '';
          const dataAcc = badgeEl?.getAttribute('data-accuracy') || null;
          const summary = document.querySelector('[data-testid="fte-summary-bar"]')?.innerText.replace(/\s+/g, ' ').trim() || '';
          const res = window.__FTE_V3_STATE__.result;
          const lChip = document.querySelector('[data-testid="fte-active-chips"] [class*="launch"], .ltag');
          const cChip = document.querySelector('[data-testid="fte-active-chips"] [class*="case"], .itag');
          return {
            rowCount: rows.length,
            totalAccuracy: res?.totalAccuracy || res?.totalKind || null,
            upperBoundTotalElements: res?.upperBoundTotalElements ?? null,
            dataAccuracyAttr: dataAcc,
            covBadge,
            summary,
            leaksFakeExact138: /\b138\b/.test(summary) || /\b138\b/.test(covBadge),
            leakedTrap4316: rows.some((r) => (r.getAttribute('data-testid') || '').includes('fte-row-4316-')),
            drawerClosedIfOptB: window.__FTE_V3_STATE__.option !== 'B' || !window.__FTE_V3_STATE__.filtersOpen,
            distinctTagColors: Boolean(lChip && cChip && (getComputedStyle(lChip).color !== getComputedStyle(cChip).color || getComputedStyle(lChip).backgroundColor !== getComputedStyle(cChip).backgroundColor)),
          };
        });
        if (p1.rowCount !== 50) fail(`Page 1 rows=${p1.rowCount} (expected 50)`);
        if (p1.totalAccuracy !== 'upper_bound' || p1.upperBoundTotalElements !== 148 || p1.leaksFakeExact138) {
          fail(`DIV-02 Page 1 upper_bound mismatch: ${JSON.stringify(p1)}`);
        }
        if (p1.leakedTrap4316) fail('Inherited tag trap #4316 leaked!');
        if (!p1.drawerClosedIfOptB) fail('Option B drawer did not close on Apply & search!');
        if (!p1.distinctTagColors) fail('Launch/Case chip colours not distinct!');
        report.steps.page1 = p1;

        // Capture immediate draft-diff screenshot on Option A (wait only 25ms to prove ZERO ghosting!)
        if (opt.id === 'a') {
          await page.locator('[data-testid="fte-status-FAILED"]').click();
          await page.locator('[data-testid="fte-status-SKIPPED"]').click();
          await page.locator('[data-testid="fte-lattr-input"]').fill('env:uat');
          await page.locator('[data-testid="fte-lattr-add-btn"]').click();
          await page.waitForTimeout(25);
          await page.screenshot({ path: path.join(SHOT_DIR, 'opta_draft_diff_1440.png'), fullPage: false });
          results.screenshotsCaptured.push('opta_draft_diff_1440.png');
          await page.locator('[data-testid="fte-discard-draft-btn"]').first().click();
          await page.waitForTimeout(25);
        }

        // Paginate to Page 3 via REAL clicks with harness=collapsed (proves DEF-UX-005 & DEF-UX-004!)
        await page.locator('[data-testid="fte-page-next"]').click();
        await page.waitForTimeout(30);
        await page.locator('[data-testid="fte-page-next"]').click();
        await page.waitForTimeout(40);

        const p3 = await page.evaluate(() => {
          const res = window.__FTE_V3_STATE__.result;
          return {
            page: window.__FTE_V3_STATE__.page,
            rowCount: document.querySelectorAll('tbody tr[data-testid^="fte-row-"]').length,
            fromIndex: res?.fromIndex,
            toIndex: res?.toIndex,
            totalAccuracy: res?.totalAccuracy || res?.totalKind,
            summary: document.querySelector('[data-testid="fte-summary-bar"]')?.innerText.replace(/\s+/g, ' ').trim() || '',
            pageInfo: document.querySelector('[data-testid="fte-page-info"]')?.innerText.trim() || '',
          };
        });
        if (p3.page !== 3 || p3.rowCount !== 38) fail(`Page 3 expected 38 rows, got page=${p3.page} rows=${p3.rowCount}`);
        report.steps.page3 = p3;

        // Scroll Page 3 table to exact non-zero scrollTop
        const targetScroll = await page.evaluate(() => {
          const sc = document.querySelector('[data-testid="fte-table-scroll"]');
          const maxScroll = Math.max(0, sc.scrollHeight - sc.clientHeight);
          const desired = Math.min(480, Math.round(maxScroll * 0.55));
          sc.scrollTop = desired;
          return sc.scrollTop;
        });
        await page.waitForTimeout(30);

        const picked = await page.evaluate(() => {
          const sc = document.querySelector('[data-testid="fte-table-scroll"]').getBoundingClientRect();
          const th = document.querySelector('[data-testid="fte-results-table"] thead')?.getBoundingClientRect();
          const topBound = sc.top + (th ? th.height : 0) + 10;
          const valid = new Set(window.__FTE_V3_STATE__.result.rows.filter((r) => !r.unavailable).map((r) => `fte-row-${r.launchId}-${r.itemId}`));
          const out = [];
          for (const tr of document.querySelectorAll('tbody tr[data-testid^="fte-row-"]')) {
            const tid = tr.getAttribute('data-testid');
            if (!valid.has(tid)) continue;
            const rr = tr.getBoundingClientRect();
            if (rr.top >= topBound && rr.bottom <= sc.bottom - 10) {
              const parts = tid.replace('fte-row-', '').split('-');
              out.push({ launchId: Number(parts[0]), itemId: Number(parts[1]), link: `fte-row-link-${parts[0]}-${parts[1]}` });
            }
            if (out.length === 3) break;
          }
          return out;
        });
        if (picked.length < 3) fail(`Only ${picked.length} visible valid rows on scrolled Page 3`);

        await page.evaluate(() => {
          window.__V_REF__ = window.__FTE_V3_STATE__.result;
          window.__V_EP__ = window.__FTE_V3_STATE__.epoch;
          window.__V_AP__ = JSON.stringify(window.__FTE_V3_STATE__.applied);
          window.__V_SORT__ = window.__FTE_V3_STATE__.sort;
          window.__V_SIZE__ = window.__FTE_V3_STATE__.pageSize;
        });

        const detailReturns = [];
        for (let i = 0; i < picked.length; i++) {
          const row = picked[i];
          const expectedDraft = i >= 1 ? 'settlement-draft-keep' : '';
          if (i === 1) {
            await page.locator('[data-testid="fte-query-input"]').fill(expectedDraft);
            // Notice short 30ms wait — NO animation replay wait needed if DEF-UX-006 is fixed!
            await page.waitForTimeout(30);
          }
          const scrollBefore = await page.evaluate(() => document.querySelector('[data-testid="fte-table-scroll"]').scrollTop);
          await page.locator(`[data-testid="${row.link}"]`).click();
          await page.waitForSelector('[data-testid="fte-inspector"]');
          await page.waitForTimeout(40);

          if (i === 0) {
            await page.waitForTimeout(170); // allow legitimate one-shot 150ms .is-entering drawer slide-in to settle before screenshot
            const shotName = `opt${opt.id}_1440x900_detail_p3.png`;
            await page.screenshot({ path: path.join(SHOT_DIR, shotName), fullPage: false });
            results.screenshotsCaptured.push(shotName);
          }

          const openInfo = await page.evaluate(({ launchId, itemId }) => {
            const idText = document.querySelector('[data-testid="fte-inspector-identity"]')?.innerText.replace(/\s+/g, ' ').trim() || '';
            const back = document.querySelector('[data-testid="fte-back-to-results"]');
            const br = back?.getBoundingClientRect();
            const ad = window.__FTE_V3_STATE__.activeDetail?.item;
            return {
              exactMatch: Boolean(ad && ad.project === 'clearing' && ad.launchId === launchId && ad.itemId === itemId && idText.includes(String(launchId)) && idText.includes(String(itemId))),
              backInViewport: Boolean(br && br.width > 0 && br.height > 0 && br.top >= 0 && br.left >= 0 && br.bottom <= window.innerHeight && br.right <= window.innerWidth),
              rpBtnInViewport: (() => {
                const rp = document.querySelector('[data-testid="fte-inspector-rp-link"]');
                const rr = rp?.getBoundingClientRect();
                return Boolean(rr && rr.top >= 0 && rr.bottom <= window.innerHeight);
              })(),
              openSuggestScopeAtOpen: window.__FTE_V3_STATE__.openSuggestScope,
              savedScrollTopAtOpen: window.__FTE_V3_STATE__.savedScrollTop,
            };
          }, row);

          const method = i === 2 ? 'Escape' : 'back-button';
          if (method === 'Escape') await page.keyboard.press('Escape');
          else await page.locator('[data-testid="fte-back-to-results"]').click();
          await page.waitForTimeout(40);

          const after = await page.evaluate(({ link, scrollBefore, expectedDraft, dashSnap }) => {
            const st = window.__FTE_V3_STATE__;
            const cur = document.querySelector('[data-testid="fte-table-scroll"]')?.scrollTop ?? -1;
            const active = document.activeElement?.getAttribute?.('data-testid') || null;
            return {
              inspectorClosed: !document.querySelector('[data-testid="fte-inspector"]'),
              epochUnchanged: st.epoch === window.__V_EP__,
              resultReused: st.result === window.__V_REF__,
              appliedIntact: JSON.stringify(st.applied) === window.__V_AP__,
              draftIntact: st.draft.text === expectedDraft && document.querySelector('[data-testid="fte-query-input"]')?.value === expectedDraft,
              sortIntact: st.sort === window.__V_SORT__,
              pageSizeIntact: st.pageSize === window.__V_SIZE__,
              pageIntact: st.page === 3,
              scrollBefore,
              restoredScroll: cur,
              scrollDeltaPx: Number(Math.abs(cur - scrollBefore).toFixed(2)),
              activeElTestId: active,
              focusRestoredExact: active === link,
              dashCtxIntact: JSON.stringify(st.dashCtx) === dashSnap.dashCtx,
              dashLocalQIntact: st.localQ === dashSnap.localQ,
            };
          }, { link: row.link, scrollBefore, expectedDraft, dashSnap });

          const ok = openInfo.exactMatch && openInfo.backInViewport && after.inspectorClosed &&
            after.epochUnchanged && after.resultReused && after.appliedIntact && after.draftIntact &&
            after.sortIntact && after.pageSizeIntact && after.pageIntact && after.scrollDeltaPx <= 2 &&
            after.focusRestoredExact && after.dashCtxIntact && after.dashLocalQIntact;
          if (!ok) fail(`Detail #${i + 1} (${method}, ${row.link}) failed: ${JSON.stringify({ openInfo, after })}`);
          detailReturns.push({ index: i + 1, link: row.link, method, openInfo, after, ok });
        }
        report.steps.threeConsecutiveDetails = detailReturns;
        report.steps.targetScroll = targetScroll;

        // Bonus: Alt+ArrowLeft & Option B split direct row click
        const r0 = picked[0], r1 = picked[1];
        const preSplit = await page.evaluate(() => document.querySelector('[data-testid="fte-table-scroll"]').scrollTop);
        await page.locator(`[data-testid="${r0.link}"]`).click();
        await page.waitForSelector('[data-testid="fte-inspector"]');
        let splitDirectClick = null;
        if (opt.id === 'b') {
          await page.locator(`[data-testid="${r1.link}"]`).click();
          await page.waitForTimeout(30);
          const id1 = await page.evaluate(() => window.__FTE_V3_STATE__.activeDetail?.item?.itemId);
          await page.locator('[data-testid="fte-back-to-results"]').click();
          await page.waitForTimeout(30);
          const cur = await page.evaluate(() => document.querySelector('[data-testid="fte-table-scroll"]').scrollTop);
          const foc = await page.evaluate(() => document.activeElement?.getAttribute?.('data-testid'));
          splitDirectClick = { switchedOk: id1 === r1.itemId, deltaPx: Math.abs(cur - preSplit), focusOk: foc === r1.link };
          await page.locator(`[data-testid="${r0.link}"]`).click();
          await page.waitForSelector('[data-testid="fte-inspector"]');
        }
        await page.keyboard.press('Alt+ArrowLeft');
        await page.waitForTimeout(30);
        const altLeftClosed = await page.evaluate(() => !document.querySelector('[data-testid="fte-inspector"]'));
        report.steps.bonusNav = { altLeftClosed, splitDirectClick };
      } catch (err) {
        fail(`Exception: ${err.message.slice(0, 320).replace(/\s+/g, ' ')}`);
      }
      results.primaryAcceptance[opt.id] = report;
      await ctx.close();
      console.log(`3. Primary Acceptance Option ${opt.id.toUpperCase()}:`, report.pass, report.failures ? report.failures[0] : 'ALL PASS');
    }

    // =========================================================================
    // 4. ALL 10 SECONDARY & EDGE SCENARIOS — UNASSISTED ON ALL 3 OPTIONS
    // =========================================================================
    for (const opt of OPTIONS) {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      page.setDefaultTimeout(7000);
      attachTrackers(page, baseUrl, trackers);
      const sec = {};

      // 4.1 Project switch clearing -> payments-api (with active detail + draft) & Path D Page 3 (25/page)
      try {
        await page.goto(`${baseUrl}/${opt.file}?view=search&project=clearing&preset=flagship&harness=collapsed`, { waitUntil: 'load' });
        await page.locator('[data-testid="fte-query-input"]').fill('unsaved-clearing-draft');
        await page.locator('[data-testid^="fte-row-link-"]').first().click();
        await page.waitForSelector('[data-testid="fte-inspector"]');
        await page.locator('[data-testid="fte-project-select"]').selectOption('payments-api');
        await page.waitForTimeout(40);
        const afterSwitch = await page.evaluate(() => {
          const st = window.__FTE_V3_STATE__;
          const bodyText = document.querySelector('[data-testid="fte-dialog"]')?.innerText || '';
          return {
            project: st.project,
            resultCleared: st.result === null,
            detailClosed: st.activeDetail === null && !document.querySelector('[data-testid="fte-inspector"]'),
            draftCleared: st.draft.text === '' && st.draft.lattr.length === 0 && st.draft.iattr.length === 0,
            leaksClearingTerms: /cycle_id|instrument_type|Margin Calculation|Daily Cycle/.test(bodyText),
          };
        });
        await ensureFilterControlOpen(page, opt.id, 'status');
        await page.locator('[data-testid="fte-status-FAILED"]').click();
        await ensureFilterControlOpen(page, opt.id, 'window');
        await page.locator('[data-testid="fte-window-select"]').selectOption('14d');
        await ensureFilterControlOpen(page, opt.id, 'lattr');
        await page.locator('[data-testid="fte-lattr-input"]').focus();
        await page.waitForTimeout(30);
        const suggestText = await page.evaluate(() => document.querySelector('[data-testid="fte-lattr-suggestions"]')?.innerText || '');
        if (opt.id === 'b') {
          await page.locator('[data-testid="fte-filter-panel"] button.btn--primary').first().click();
        } else {
          await page.locator('[data-testid="fte-search-btn"]').click();
        }
        await page.waitForSelector('[data-testid="fte-results-table"]');
        await page.waitForTimeout(25);
        if (opt.id === 'a') {
          await page.screenshot({ path: path.join(SHOT_DIR, 'opta_payments_pathd_1440.png'), fullPage: false });
          results.screenshotsCaptured.push('opta_payments_pathd_1440.png');
        }
        await page.locator('[data-testid="fte-page-size-select"]').selectOption('25');
        await page.locator('[data-testid="fte-page-next"]').click();
        await page.locator('[data-testid="fte-page-next"]').click();
        const payP3 = await page.evaluate(() => ({
          coveredLaunches: window.__FTE_V3_STATE__.result?.coveredLaunches,
          candidateLaunches: window.__FTE_V3_STATE__.result?.candidateLaunches,
          page: window.__FTE_V3_STATE__.page,
          pageSize: window.__FTE_V3_STATE__.pageSize,
          rowsOnPage3: document.querySelectorAll('tbody tr[data-testid^="fte-row-"]').length,
        }));
        const genericOk = !/cycle_id|instrument_type/.test(suggestText) && /branch:|service:|smoke|nightly|pci-scope/.test(suggestText);
        sec.paymentsApiSwitchAndPathD = {
          afterSwitch,
          genericOk,
          payP3,
          pass: afterSwitch.resultCleared && afterSwitch.detailClosed && afterSwitch.draftCleared && !afterSwitch.leaksClearingTerms && genericOk && payP3.coveredLaunches <= 18 && payP3.page === 3 && payP3.rowsOnPage3 === 22,
        };
      } catch (e) { sec.paymentsApiSwitchAndPathD = { pass: false, error: e.message.slice(0, 220) }; }

      // 4.2 Unavailable targets on Page 3 (106, 109, 112)
      try {
        await page.goto(`${baseUrl}/${opt.file}?view=search&project=clearing&preset=page3&harness=collapsed`, { waitUntil: 'load' });
        const targets = await page.evaluate(() => {
          const res = window.__FTE_V3_STATE__.result;
          return res.rows.map((r, i) => ({ rowNum: res.fromIndex + i, launchId: r.launchId, itemId: r.itemId, unavailable: r.unavailable || null })).filter((r) => r.unavailable);
        });
        const checks = [];
        for (const t of targets) {
          await page.locator(`[data-testid="fte-row-link-${t.launchId}-${t.itemId}"]`).click();
          const ok = await page.evaluate(({ launchId, itemId }) => {
            const err = document.querySelector(`[data-testid="fte-row-error-${launchId}-${itemId}"]`);
            return Boolean(err && err.getBoundingClientRect().height > 0) && !document.querySelector('[data-testid="fte-inspector"]');
          }, t);
          checks.push({ ...t, ok });
        }
        if (opt.id === 'a') {
          await page.evaluate(() => document.querySelector('[data-testid^="fte-row-error-"]')?.scrollIntoView({ block: 'center' }));
          await page.waitForTimeout(25);
          await page.screenshot({ path: path.join(SHOT_DIR, 'opta_unavailable_row_p3_1440.png'), fullPage: false });
          results.screenshotsCaptured.push('opta_unavailable_row_p3_1440.png');
        }
        await page.locator('[data-testid="fte-row-link-4314-91104"]').click();
        await page.waitForSelector('[data-testid="fte-inspector"]');
        const adjOk = await page.evaluate(() => window.__FTE_V3_STATE__.activeDetail?.item?.itemId === 91104);
        sec.unavailableTargetsP3 = { checks, adjOk, pass: targets.length >= 3 && checks.every((c) => c.ok) && adjOk };
      } catch (e) { sec.unavailableTargetsP3 = { pass: false, error: e.message.slice(0, 220) }; }

      // 4.3 Long unbreakable scenario names (SCALE-02) at 1280 & 1440
      try {
        const longChecks = [];
        for (const d of [{ w: 1280, h: 720 }, { w: 1440, h: 900 }]) {
          await page.setViewportSize({ width: d.w, height: d.h });
          const fp = opt.id === 'c' ? '' : '&filters=open';
          await page.goto(`${baseUrl}/${opt.file}?view=search&project=clearing&preset=long&harness=collapsed${fp}`, { waitUntil: 'load' });
          await page.waitForTimeout(25);
          const lc = await page.evaluate(() => {
            const sc = document.querySelector('[data-testid="fte-table-scroll"]');
            const link = document.querySelector('[data-testid^="fte-row-link-"]');
            const cs = link ? getComputedStyle(link) : null;
            const tds = link ? Array.from(link.closest('tr').children).map((e) => e.getBoundingClientRect()) : [];
            let bleed = false;
            for (let i = 0; i < tds.length - 1; i++) if (tds[i].width > 0 && tds[i + 1].width > 0 && tds[i].right > tds[i + 1].left + 1.5) bleed = true;
            return {
              docOverflowPx: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)),
              tableOverflowPx: sc ? Math.max(0, Math.round(sc.scrollWidth - sc.clientWidth)) : 0,
              overflowWrap: cs?.overflowWrap,
              columnBleed: bleed,
            };
          });
          longChecks.push({ viewport: `${d.w}x${d.h}`, ...lc });
          if (opt.id === 'a' && d.w === 1280) {
            await page.waitForTimeout(160); // initial load enter animation finishes
            await page.screenshot({ path: path.join(SHOT_DIR, 'opta_longnames_1280.png'), fullPage: false });
            results.screenshotsCaptured.push('opta_longnames_1280.png');
          }
        }
        await page.setViewportSize({ width: 1440, height: 900 });
        sec.longUnbreakableNames = { longChecks, pass: longChecks.every((c) => c.docOverflowPx === 0 && c.tableOverflowPx === 0 && !c.columnBleed && c.overflowWrap === 'anywhere') };
      } catch (e) { sec.longUnbreakableNames = { pass: false, error: e.message.slice(0, 220) }; }

      // 4.4 Empty / Validation / Tag rules (incl. real Launch pill click on Option C!)
      try {
        await page.goto(`${baseUrl}/${opt.file}?view=search&project=clearing&preset=empty&harness=collapsed`, { waitUntil: 'load' });
        const emptyOk = await page.evaluate(() => document.querySelectorAll('tbody tr[data-testid^="fte-row-"]').length === 0 && /no matching|no execution/i.test(document.querySelector('[data-testid="fte-dialog"]')?.innerText || ''));
        await page.locator('[data-testid="fte-reset-btn"]').click();
        const ep0 = await page.evaluate(() => window.__FTE_V3_STATE__.epoch);
        await page.locator('[data-testid="fte-search-btn"]').click();
        const r14 = await page.evaluate((e) => Boolean(document.querySelector('[data-testid="fte-validation-error"]')) && window.__FTE_V3_STATE__.epoch === e, ep0);
        await page.locator('[data-testid="fte-query-input"]').fill('x');
        await page.locator('[data-testid="fte-search-btn"]').click();
        const r1c = await page.evaluate((e) => Boolean(document.querySelector('[data-testid="fte-validation-error"]')) && window.__FTE_V3_STATE__.epoch === e, ep0);
        await page.locator('[data-testid="fte-query-input"]').fill('a'.repeat(401));
        await page.locator('[data-testid="fte-search-btn"]').click();
        const r401 = await page.evaluate((e) => Boolean(document.querySelector('[data-testid="fte-validation-error"]')) && window.__FTE_V3_STATE__.epoch === e, ep0);
        await page.locator('[data-testid="fte-query-input"]').fill('');

        await ensureFilterControlOpen(page, opt.id, 'lattr');
        for (const tag of ['env:sit,uat', 'build:rel:2026.12.05-rc1', 'eod-critical', 'env:sit', 'env:uat', 'tier:a', 'tier:b']) {
          await page.locator('[data-testid="fte-lattr-input"]').fill(tag);
          await page.locator('[data-testid="fte-lattr-add-btn"]').click();
        }
        const lattrState = await page.evaluate(() => ({
          list: window.__FTE_V3_STATE__.draft.lattr.slice(),
          err: window.__FTE_V3_STATE__.tagError.launch,
        }));
        await ensureFilterControlOpen(page, opt.id, 'iattr');
        for (const tag of ['layer:api,ui', 'component:Margin', 'component:Settlement']) {
          await page.locator('[data-testid="fte-iattr-input"]').fill(tag);
          await page.locator('[data-testid="fte-iattr-add-btn"]').click();
        }
        const iattrState = await page.evaluate(() => ({
          list: window.__FTE_V3_STATE__.draft.iattr.slice(),
          err: window.__FTE_V3_STATE__.tagError.case,
        }));
        sec.validationAndTags = {
          emptyOk, r14, r1c, r401, lattrState, iattrState,
          pass: emptyOk && r14 && r1c && r401 &&
            !lattrState.list.includes('env:sit,uat') && lattrState.list.includes('build:rel:2026.12.05-rc1') &&
            lattrState.list.includes('eod-critical') && lattrState.list.includes('env:uat') && !lattrState.list.includes('tier:b') && Boolean(lattrState.err) &&
            !iattrState.list.includes('layer:api,ui') && iattrState.list.includes('component:Margin') && !iattrState.list.includes('component:Settlement') && Boolean(iattrState.err),
        };
      } catch (e) { sec.validationAndTags = { pass: false, error: e.message.slice(0, 220) }; }

      // 4.5 Case-sensitive testCaseId & duplicate physical IDs
      try {
        await page.goto(`${baseUrl}/${opt.file}?view=search&project=clearing&preset=flagship&harness=collapsed`, { waitUntil: 'load' });
        const dup = await page.evaluate(() => window.__FTE_V3_STATE__.result.rows.filter((r) => r.testCaseId === 'TC-MRG-0108').map((r) => ({ launchId: r.launchId, itemId: r.itemId })));
        await page.locator(`[data-testid="fte-row-link-${dup[0].launchId}-${dup[0].itemId}"]`).click();
        const id1 = await page.evaluate(() => window.__FTE_V3_STATE__.activeDetail?.item?.itemId);
        await page.locator('[data-testid="fte-back-to-results"]').click();
        await page.locator(`[data-testid="fte-row-link-${dup[1].launchId}-${dup[1].itemId}"]`).click();
        const id2 = await page.evaluate(() => window.__FTE_V3_STATE__.activeDetail?.item?.itemId);
        await page.locator('[data-testid="fte-back-to-results"]').click();
        await page.locator('[data-testid="fte-reset-btn"]').click();
        await page.locator('[data-testid="fte-mode-select"]').selectOption('testCaseId');
        await page.locator('[data-testid="fte-query-input"]').fill('TC-SET-0412');
        await page.locator('[data-testid="fte-query-input"]').press('Enter');
        const upper = await page.locator('tbody tr[data-testid^="fte-row-"]').count();
        await page.locator('[data-testid="fte-query-input"]').fill('tc-set-0412');
        await page.locator('[data-testid="fte-search-btn"]').click();
        const lower = await page.locator('tbody tr[data-testid^="fte-row-"]').count();
        sec.caseSensitiveAndDuplicates = { upper, lower, distinctDup: id1 === dup[0].itemId && id2 === dup[1].itemId && id1 !== id2, pass: upper === 14 && lower === 3 && id1 !== id2 };
      } catch (e) { sec.caseSensitiveAndDuplicates = { pass: false, error: e.message.slice(0, 220) }; }

      // 4.6 Changing criteria + Discard draft
      try {
        await page.goto(`${baseUrl}/${opt.file}?view=search&project=clearing&preset=flagship&harness=collapsed`, { waitUntil: 'load' });
        const ep0 = await page.evaluate(() => window.__FTE_V3_STATE__.epoch);
        await page.locator('[data-testid="fte-query-input"]').fill('mod');
        await ensureFilterControlOpen(page, opt.id, 'status');
        await page.locator('[data-testid="fte-status-PASSED"]').click();
        await page.locator('[data-testid="fte-status-FAILED"]').click();
        if (opt.id === 'c') await page.keyboard.press('Escape');
        await page.locator('[data-testid="fte-discard-draft-btn"]').first().click();
        const after = await page.evaluate((e) => ({
          epOk: window.__FTE_V3_STATE__.epoch === e,
          dirty: Boolean(document.querySelector('[data-testid="fte-dirty-indicator"]')),
          eq: JSON.stringify(window.__FTE_V3_STATE__.draft) === JSON.stringify(window.__FTE_V3_STATE__.applied),
        }), ep0);
        sec.discardDraft = { ...after, pass: after.epOk && !after.dirty && after.eq };
      } catch (e) { sec.discardDraft = { pass: false, error: e.message.slice(0, 220) }; }

      // 4.7 Cancel slow in-flight search
      try {
        await page.goto(`${baseUrl}/${opt.file}?view=search&project=clearing&preset=flagship&harness=open`, { waitUntil: 'load' });
        const priorFirst = await page.locator('tbody tr[data-testid^="fte-row-"]').first().getAttribute('data-testid');
        await page.locator('[data-testid="proto-state-select"]').selectOption('slow');
        await page.locator('[data-testid="fte-query-input"]').fill('zzzz-drop-me');
        await page.locator('[data-testid="fte-search-btn"]').click();
        await page.waitForTimeout(100);
        await page.locator('[data-testid="fte-cancel-btn"]').click();
        await page.waitForTimeout(3400);
        const after = await page.evaluate(() => ({
          first: document.querySelector('tbody tr[data-testid^="fte-row-"]')?.getAttribute('data-testid'),
          count: document.querySelectorAll('tbody tr[data-testid^="fte-row-"]').length,
          appliedText: window.__FTE_V3_STATE__.applied?.text,
        }));
        sec.cancelSlowInFlight = { priorFirst, ...after, pass: after.first === priorFirst && after.count === 50 && after.appliedText !== 'zzzz-drop-me' };
      } catch (e) { sec.cancelSlowInFlight = { pass: false, error: e.message.slice(0, 220) }; }

      // 4.8 Keyboard navigation, Tab/Shift+Tab focus trap (DEF-UX-003!), inert, Enter/Space, layered Esc
      try {
        await page.goto(`${baseUrl}/${opt.file}?view=dashboard&project=clearing&harness=open`, { waitUntil: 'load' });
        await page.locator('[data-testid="pj-open-cross-search-btn"]').click();
        await page.waitForSelector('[data-testid="fte-dialog"]');
        if ((await page.locator('[data-testid^="fte-row-link-"]').count()) === 0) {
          await page.locator('[data-testid="fte-search-btn"]').click();
          await page.waitForSelector('[data-testid^="fte-row-link-"]');
        }
        const aria = await page.evaluate(() => {
          const dlg = document.querySelector('[data-testid="fte-dialog"]');
          const bg = document.querySelector('.pj-root');
          return {
            role: dlg?.getAttribute('role'),
            ariaModal: dlg?.getAttribute('aria-modal'),
            hasLabel: Boolean(dlg?.getAttribute('aria-label') || dlg?.getAttribute('aria-labelledby')),
            bgInert: Boolean(bg?.hasAttribute('inert') || bg?.inert),
          };
        });
        let escapedForward = null;
        for (let t = 0; t < 45; t++) {
          await page.keyboard.press('Tab');
          const inside = await page.evaluate(() => Boolean(document.querySelector('[data-testid="fte-dialog"]')?.contains(document.activeElement)));
          if (!inside) {
            escapedForward = await page.evaluate((step) => ({ step, tag: document.activeElement?.tagName, testid: document.activeElement?.getAttribute?.('data-testid') }), t + 1);
            break;
          }
        }
        // Reset focus deliberately to body (simulating focus loss after click render) & verify Shift+Tab ALSO recaptures!
        await page.evaluate(() => document.body.focus());
        let escapedBackward = null;
        for (let t = 0; t < 15; t++) {
          await page.keyboard.press('Shift+Tab');
          const inside = await page.evaluate(() => Boolean(document.querySelector('[data-testid="fte-dialog"]')?.contains(document.activeElement)));
          if (!inside) {
            escapedBackward = await page.evaluate((step) => ({ step, tag: document.activeElement?.tagName, testid: document.activeElement?.getAttribute?.('data-testid') }), t + 1);
            break;
          }
        }
        const firstLink = page.locator('[data-testid^="fte-row-link-"]').first();
        await firstLink.focus();
        await page.keyboard.press('Tab');
        await page.keyboard.press('Shift+Tab');
        const hasVisibleFocus = await page.evaluate(() => {
          const cs = getComputedStyle(document.activeElement);
          return (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) || (cs.boxShadow && cs.boxShadow !== 'none');
        });
        await page.keyboard.press('Enter');
        const enterOk = await page.locator('[data-testid="fte-inspector"]').isVisible();
        await page.keyboard.press('Escape');
        await page.keyboard.press('Space');
        const spaceOk = await page.locator('[data-testid="fte-inspector"]').isVisible();
        await page.keyboard.press('Escape');

        // Layered Esc using lattr on ALL 3 options (proves Option C fte-pill-lattr!)
        await ensureFilterControlOpen(page, opt.id, 'lattr');
        await page.locator('[data-testid="fte-lattr-input"]').focus();
        await page.waitForTimeout(30);
        const suggestOpen = await page.evaluate(() => (document.querySelector('[data-testid="fte-lattr-suggestions"]')?.getBoundingClientRect().height || 0) > 0);
        await page.keyboard.press('Escape'); // closes suggestions
        const afterEsc1 = await page.evaluate(() => ({ suggest: window.__FTE_V3_STATE__.openSuggestScope, pop: window.__FTE_V3_STATE__.activePopover, flt: window.__FTE_V3_STATE__.filtersOpen, open: window.__FTE_V3_STATE__.searchOpen }));
        let afterEsc2 = null;
        if (opt.id === 'b' || opt.id === 'c') {
          await page.keyboard.press('Escape'); // closes drawer / popover
          afterEsc2 = await page.evaluate(() => ({ pop: window.__FTE_V3_STATE__.activePopover, flt: window.__FTE_V3_STATE__.filtersOpen, open: window.__FTE_V3_STATE__.searchOpen }));
        }
        await page.keyboard.press('Escape'); // closes dialog
        const finalEsc = await page.evaluate(() => ({
          closed: !document.querySelector('[data-testid="fte-dialog"]'),
          restoredDashFocus: document.activeElement?.getAttribute?.('data-testid') || document.activeElement?.id || document.activeElement?.tagName,
        }));
        const layeredOk = suggestOpen && afterEsc1.suggest === null && afterEsc1.open && finalEsc.closed &&
          (opt.id === 'a' || (opt.id === 'b' && !afterEsc2.flt && afterEsc2.open) || (opt.id === 'c' && afterEsc2.pop === null && afterEsc2.open));
        sec.keyboardAndA11y = {
          aria, escapedForward, escapedBackward, hasVisibleFocus, enterOk, spaceOk, suggestOpen, afterEsc1, afterEsc2, finalEsc,
          pass: aria.role === 'dialog' && aria.ariaModal === 'true' && aria.hasLabel && aria.bgInert && !escapedForward && !escapedBackward && hasVisibleFocus && enterOk && spaceOk && layeredOk,
        };
      } catch (e) { sec.keyboardAndA11y = { pass: false, error: e.message.slice(0, 220) }; }

      // 4.9 Historical (#3812) & Dashboard-excluded launches (#4298, #4295, #4294)
      try {
        await page.goto(`${baseUrl}/${opt.file}?view=search&project=clearing&preset=historical&harness=collapsed`, { waitUntil: 'load' });
        await page.locator('[data-testid^="fte-row-link-3812-"]').first().click();
        const ok3812 = await page.evaluate(() => window.__FTE_V3_STATE__.activeDetail?.item?.launchId === 3812 && window.__FTE_V3_STATE__.dashCtx.anchorLaunchId === 4235);
        await page.goto(`${baseUrl}/${opt.file}?view=search&project=clearing&preset=interrupted&harness=collapsed`, { waitUntil: 'load' });
        await page.locator('[data-testid^="fte-row-link-4298-"]').first().click();
        const ok4298 = await page.evaluate(() => window.__FTE_V3_STATE__.activeDetail?.item?.launchId === 4298 && window.__FTE_V3_STATE__.dashCtx.anchorLaunchId === 4235 && /interrupt/i.test(document.querySelector('[data-testid="fte-inspector"]')?.innerText || ''));
        await page.goto(`${baseUrl}/${opt.file}?view=search&project=clearing&preset=flagship&harness=collapsed`, { waitUntil: 'load' });
        await page.locator('[data-testid^="fte-row-link-4295-"]').first().click();
        const ok4295 = await page.evaluate(() => window.__FTE_V3_STATE__.activeDetail?.item?.launchId === 4295 && window.__FTE_V3_STATE__.dashCtx.anchorLaunchId === 4235);
        await page.goto(`${baseUrl}/${opt.file}?view=search&project=clearing&preset=page3&harness=collapsed`, { waitUntil: 'load' });
        await page.locator('[data-testid^="fte-row-link-4294-"]').first().click();
        const ok4294 = await page.evaluate(() => window.__FTE_V3_STATE__.activeDetail?.item?.launchId === 4294 && window.__FTE_V3_STATE__.dashCtx.anchorLaunchId === 4235);
        sec.historicalAndExcludedLaunches = { ok3812, ok4298, ok4295, ok4294, pass: ok3812 && ok4298 && ok4295 && ok4294 };
      } catch (e) { sec.historicalAndExcludedLaunches = { pass: false, error: e.message.slice(0, 220) }; }

      // 4.10 Simulated errors / degraded states + No tag suggestions (using real lattr pill on ALL 3 options!)
      try {
        await page.goto(`${baseUrl}/${opt.file}?view=search&project=clearing&preset=flagship&harness=open`, { waitUntil: 'load' });
        const orig = await page.evaluate(() => JSON.stringify(window.__FTE_V3_STATE__.applied));
        await page.locator('[data-testid="proto-state-select"]').selectOption('err_409_modified');
        await page.locator('[data-testid="fte-search-btn"]').click();
        const modText = await page.locator('[data-testid="fte-notice-banner"]').innerText();
        const modRows = await page.locator('tbody tr[data-testid^="fte-row-"]').count();
        await page.locator('[data-testid="fte-optin-fallback-btn"]').click();
        const optInOk = await page.evaluate((o) => window.__FTE_V3_STATE__.result?.pathKind === 'path_d_opt_in' && window.__FTE_V3_STATE__.result?.coveredLaunches <= 18 && JSON.stringify(window.__FTE_V3_STATE__.applied) === o, orig);

        await page.goto(`${baseUrl}/${opt.file}?view=search&project=clearing&preset=flagship&harness=open`, { waitUntil: 'load' });
        await page.locator('[data-testid="proto-state-select"]').selectOption('err_409_deleted');
        await page.locator('[data-testid="fte-search-btn"]').click();
        const delText = await page.locator('[data-testid="fte-notice-banner"]').innerText();
        await page.locator('[data-testid="proto-state-select"]').selectOption('path_d_unconfigured');
        await page.locator('[data-testid="fte-search-btn"]').click();
        const unconfText = await page.locator('[data-testid="fte-notice-banner"]').innerText();

        await page.locator('[data-testid="proto-state-select"]').selectOption('normal');
        await page.locator('[data-testid="fte-search-btn"]').click();
        await page.locator('[data-testid="proto-state-select"]').selectOption('err_429');
        await page.locator('[data-testid="fte-search-btn"]').click();
        await page.waitForTimeout(25);
        if (opt.id === 'a') {
          await page.screenshot({ path: path.join(SHOT_DIR, 'opta_err429_preserved_1440.png'), fullPage: false });
          results.screenshotsCaptured.push('opta_err429_preserved_1440.png');
        }
        const retryDisBefore = await page.locator('[data-testid="fte-retry-btn"]').isDisabled();
        const rows429 = await page.locator('tbody tr[data-testid^="fte-row-"]').count();
        await page.waitForTimeout(2300);
        const retryDisAfter = await page.locator('[data-testid="fte-retry-btn"]').isDisabled();

        await page.locator('[data-testid="proto-state-select"]').selectOption('normal');
        await page.locator('[data-testid="fte-search-btn"]').click();
        await page.locator('[data-testid="proto-state-select"]').selectOption('err_410');
        await page.locator('[data-testid="fte-page-next"]').click();
        const ok410 = await page.locator('[data-testid="fte-refresh-session-btn"]').isVisible() && (await page.locator('tbody tr[data-testid^="fte-row-"]').count()) === 50;

        await page.locator('[data-testid="proto-state-select"]').selectOption('err_504');
        await page.locator('[data-testid="fte-search-btn"]').click();
        const ok504 = await page.locator('[data-testid="fte-retry-btn"]').isVisible() && (await page.locator('tbody tr[data-testid^="fte-row-"]').count()) === 50;

        await page.locator('[data-testid="proto-state-select"]').selectOption('normal');
        await page.locator('[data-testid="fte-search-btn"]').click();
        await page.locator('[data-testid^="fte-row-link-"]').first().click();
        await page.waitForSelector('[data-testid="fte-inspector"]');
        await page.locator('[data-testid="proto-state-select"]').selectOption('err_403_revoked');
        const rev403 = await page.evaluate(() => window.__FTE_V3_STATE__.result === null && !document.querySelector('[data-testid="fte-inspector"]') && document.querySelectorAll('tbody tr[data-testid^="fte-row-"]').length === 0);

        await page.goto(`${baseUrl}/${opt.file}?view=search&project=clearing&preset=flagship&harness=open`, { waitUntil: 'load' });
        await page.locator('[data-testid="proto-nosuggest-toggle"]').click();
        await ensureFilterControlOpen(page, opt.id, 'lattr');
        await page.locator('[data-testid="fte-lattr-input"]').focus();
        const noSugHid = await page.evaluate(() => (document.querySelector('[data-testid="fte-lattr-suggestions"]')?.getBoundingClientRect().height || 0) === 0);
        await page.locator('[data-testid="fte-lattr-input"]').fill('manual_key:ok');
        await page.locator('[data-testid="fte-lattr-input"]').press('Enter');
        const manualOk = await page.evaluate(() => window.__FTE_V3_STATE__.draft.lattr.includes('manual_key:ok'));

        sec.errorAndDegradedStates = {
          modRows, optInOk, distinct409: delText !== unconfText && delText !== modText,
          retryDisBefore, retryDisAfter, rows429, ok410, ok504, rev403, noSugHid, manualOk,
          pass: modRows === 50 && optInOk && delText !== unconfText && delText !== modText && retryDisBefore && !retryDisAfter && rows429 === 50 && ok410 && ok504 && rev403 && noSugHid && manualOk,
        };
      } catch (e) { sec.errorAndDegradedStates = { pass: false, error: e.message.slice(0, 220) }; }

      results.secondaryScenarios[opt.id] = sec;
      await ctx.close();
      const passedCount = Object.values(sec).filter((v) => v.pass).length;
      console.log(`4. Secondary Option ${opt.id.toUpperCase()}: ${passedCount}/10 PASS`);
    }

    // =========================================================================
    // 5. LOCALES (en-GB, zh-CN, zh-TW), THEMES (light, dark), DENSITIES
    // =========================================================================
    {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      attachTrackers(page, baseUrl, trackers);
      const rawKeySrc = '\\b(val|flt|fte|notice|cov|harness|dash|st|sort|insp)\\.[a-zA-Z0-9_]+\\b|\\[object Object\\]|\\bundefined\\b|\\bNaN\\b';
      const jargonSrc = '\\bP95\\b|\\bHAVING\\b|single-CPU|\\bPath D\\b|\\bfilterId\\b|\\bHTTP 429\\b';

      for (const opt of OPTIONS) {
        for (const locale of ['en', 'zh-CN', 'zh-TW']) {
          for (const theme of ['light', 'dark']) {
            for (const density of ['compact', 'comfortable']) {
              if (opt.id !== 'a' && density === 'comfortable' && theme === 'dark') continue;
              const fp = opt.id === 'c' ? '' : '&filters=open';
              await page.goto(`${baseUrl}/${opt.file}?view=search&project=clearing&preset=flagship&locale=${locale}&theme=${theme}&density=${density}&harness=collapsed${fp}`, { waitUntil: 'load' });
              await page.waitForSelector('[data-testid="fte-results-table"]');
              await page.waitForTimeout(180);
              const chk = await page.evaluate(({ rawKeySrc, jargonSrc }) => {
                const dlg = document.querySelector('[data-testid="fte-dialog"]');
                const txt = dlg?.innerText || '';
                const sc = document.querySelector('[data-testid="fte-table-scroll"]');
                const rows = Array.from(document.querySelectorAll('tbody tr[data-testid^="fte-row-"]')).slice(0, 10);
                const avgH = rows.length ? rows.reduce((s, r) => s + r.getBoundingClientRect().height, 0) / rows.length : 0;
                return {
                  htmlLang: document.documentElement.lang,
                  docOverflowPx: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)),
                  tableOverflowPx: sc ? Math.max(0, Math.round(sc.scrollWidth - sc.clientWidth)) : 0,
                  avgRowHeightPx: Number(avgH.toFixed(1)),
                  rawKeyLeak: txt.match(new RegExp(rawKeySrc))?.[0] || null,
                  jargonLeak: txt.match(new RegExp(jargonSrc))?.[0] || null,
                };
              }, { rawKeySrc, jargonSrc });
              results.localesThemesDensities.push({ option: opt.id, viewport: '1440x900', locale, theme, density, ...chk });

              if (opt.id === 'a' && locale === 'zh-TW' && theme === 'dark' && density === 'compact') {
                // Also verify interactive switch doesn't flicker: toggle theme dark->light->dark and screenshot after 20ms!
                await page.locator('[data-testid="fte-theme-toggle"]').click();
                await page.locator('[data-testid="fte-theme-toggle"]').click();
                await page.waitForTimeout(20);
                await page.screenshot({ path: path.join(SHOT_DIR, 'opta_dark_zhTW_1440.png'), fullPage: false });
                results.screenshotsCaptured.push('opta_dark_zhTW_1440.png');
              }
              if (opt.id === 'a' && locale === 'zh-CN' && theme === 'light' && density === 'compact') {
                await page.screenshot({ path: path.join(SHOT_DIR, 'opta_zhCN_compact_1440.png'), fullPage: false });
                results.screenshotsCaptured.push('opta_zhCN_compact_1440.png');
              }
            }
          }
        }
      }
      // Check 1280x720 CJK Dark across all 3 options
      await page.setViewportSize({ width: 1280, height: 720 });
      for (const opt of OPTIONS) {
        for (const locale of ['zh-CN', 'zh-TW']) {
          const fp = opt.id === 'c' ? '' : '&filters=open';
          await page.goto(`${baseUrl}/${opt.file}?view=search&project=clearing&preset=flagship&locale=${locale}&theme=dark&density=compact&harness=collapsed${fp}`, { waitUntil: 'load' });
          await page.waitForTimeout(180);
          const m = await measureLayout(page, opt.id, opt.id !== 'c');
          results.localesThemesDensities.push({
            option: opt.id, viewport: '1280x720', locale, theme: 'dark', density: 'compact',
            docOverflowPx: m.horizontalOverflowPx,
            tableOverflowPx: m.tableScroller?.tableHorizontalOverflowPx ?? 0,
            clippedControls: m.clippedControls,
            restorePillOverlaps: m.restorePillOverlaps,
          });
        }
      }
      await ctx.close();
      console.log('5. Locales, Themes & Densities verified.');
    }

    results.serverRequestCount = serverRequests.length;
    fs.writeFileSync(METRICS_PATH, JSON.stringify(results, null, 2));
    console.log(`\nSaved V3.1 metrics to ${METRICS_PATH}`);
    console.log(`Screenshots captured: ${results.screenshotsCaptured.length}`);
    console.log(`Errors — console: ${trackers.consoleErrors.length}, pageerror: ${trackers.pageErrors.length}, failed: ${trackers.failedRequests.length}, http>=400: ${trackers.httpErrors.length}, external: ${trackers.externalRequests.length}`);
  } finally {
    if (browser) await browser.close();
    await new Promise((r) => server.close(r));
    console.log('Browser and ephemeral HTTP server closed cleanly.');
  }
}

main().catch((err) => {
  console.error('FATAL:', err);
  process.exit(1);
});
