#!/usr/bin/env node
/**
 * Independent UX Verification Script — ReportPortal V3.2 (option-hybrid-final.html)
 * Checkpoint 1 Round 2 — Unified Sheet & Adaptive Investigation (read-only audit).
 *
 * Re-run command:
 *   node /Users/nick/Documents/rp-portfolio-discovery/output/find-test-executions-v3/ux-verification/verify_v32.mjs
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
const SHOT_DIR = path.join(OUT_DIR, 'screenshots-v32');
const METRICS_PATH = path.join(OUT_DIR, 'metrics-v32.json');

fs.mkdirSync(SHOT_DIR, { recursive: true });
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

const FILE = 'option-hybrid-final.html';

const VIEWPORTS = [
  { id: '1280x720', label: '1280×720 (100%)', physicalW: 1280, physicalH: 720, cssW: 1280, cssH: 720, dpr: 1, zoomPct: 100, expectedDetailMode: 'split' },
  { id: '1440x900', label: '1440×900 (100%)', physicalW: 1440, physicalH: 900, cssW: 1440, cssH: 900, dpr: 1, zoomPct: 100, expectedDetailMode: 'split' },
  { id: '1728x1117', label: '1728×1117 (100%)', physicalW: 1728, physicalH: 1117, cssW: 1728, cssH: 1117, dpr: 1, zoomPct: 100, expectedDetailMode: 'split' },
  { id: '1920x1080', label: '1920×1080 (100%)', physicalW: 1920, physicalH: 1080, cssW: 1920, cssH: 1080, dpr: 1, zoomPct: 100, expectedDetailMode: 'split' },
  { id: '1280x720_z125', label: '1280×720 @ 125% (1024×576 CSS)', physicalW: 1280, physicalH: 720, cssW: 1024, cssH: 576, dpr: 1.25, zoomPct: 125, expectedDetailMode: 'overlay' },
  { id: '1440x900_z125', label: '1440×900 @ 125% (1152×720 CSS)', physicalW: 1440, physicalH: 900, cssW: 1152, cssH: 720, dpr: 1.25, zoomPct: 125, expectedDetailMode: 'overlay' },
  { id: '1920x1080_z125', label: '1920×1080 @ 125% (1536×864 CSS)', physicalW: 1920, physicalH: 1080, cssW: 1536, cssH: 864, dpr: 1.25, zoomPct: 125, expectedDetailMode: 'split' },
];

const ENTER_ANIMS = ['hybSheetIn', 'hybPopIn', 'hybInspIn'];

function startServer(rootDir) {
  return new Promise((resolve, reject) => {
    const serverRequests = [];
    const server = http.createServer((req, res) => {
      const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
      let pathname = decodeURIComponent(reqUrl.pathname);
      if (pathname === '/') pathname = '/index.html';
      const resolved = path.resolve(rootDir, '.' + pathname);
      if (!resolved.startsWith(path.resolve(rootDir))) { res.writeHead(403); res.end('Forbidden'); return; }
      if (!fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
        serverRequests.push({ path: pathname, status: 404 });
        res.writeHead(404); res.end('Not found'); return;
      }
      const ext = path.extname(resolved).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-store' });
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
    if (msg.type() === 'error') bucket.consoleErrors.push({ url: page.url(), text: msg.text() });
    else if (msg.type() === 'warning') bucket.consoleWarnings.push({ url: page.url(), text: msg.text() });
  });
  page.on('pageerror', (err) => bucket.pageErrors.push({ url: page.url(), message: err.message }));
  page.on('request', (req) => {
    const u = req.url();
    if (!u.startsWith(baseUrl) && !u.startsWith('data:') && !u.startsWith('about:')) {
      bucket.externalRequests.push({ pageUrl: page.url(), requestUrl: u, type: req.resourceType() });
    }
  });
  page.on('requestfailed', (req) => bucket.failedRequests.push({ pageUrl: page.url(), requestUrl: req.url(), failure: req.failure()?.errorText }));
  page.on('response', (res) => { if (res.status() >= 400) bucket.httpErrors.push({ pageUrl: page.url(), requestUrl: res.url(), status: res.status() }); });
}

async function measureBrowse(page, activePopName) {
  return page.evaluate((activePopName) => {
    const vw = window.innerWidth, vh = window.innerHeight, dpr = window.devicePixelRatio;
    const docOverflowPx = Math.max(0, Math.round(document.documentElement.scrollWidth - vw));
    const dlg = document.querySelector('[data-testid="fte-dialog"]');
    const canvas = document.querySelector('[data-testid="fte-canvas"]');
    const dr = dlg?.getBoundingClientRect();
    const hdr = document.querySelector('.hyb-header');
    const hr = hdr?.getBoundingClientRect();
    const b3 = document.querySelector('.hyb-band-facets');
    const b3r = b3?.getBoundingClientRect();
    const scroller = document.querySelector('[data-testid="fte-table-scroll"]');
    const sr = scroller?.getBoundingClientRect();
    const table = document.querySelector('[data-testid="fte-results-table"]');
    const thead = table?.querySelector('thead');
    const thr = thead?.getBoundingClientRect();
    const bodyTop = sr ? sr.top + (thr ? thr.height : 0) : 0;
    const bodyBot = sr ? sr.bottom : 0;
    const bodyH = Math.max(0, bodyBot - bodyTop);

    let full = 0, part = 0, heights = [], links = [], rpClip = 0, stClip = 0, cellOvl = 0, execMaxLines = 0, mixedLC = 0;
    if (table && sr) {
      for (const r of Array.from(table.querySelectorAll('tbody tr[data-testid^="fte-row-"]'))) {
        const rr = r.getBoundingClientRect();
        if (rr.height <= 0) continue;
        heights.push(rr.height);
        const visH = Math.max(0, Math.min(rr.bottom, bodyBot) - Math.max(rr.top, bodyTop));
        if (rr.top >= bodyTop - 0.75 && rr.bottom <= bodyBot + 0.75) full++;
        else if (visH >= 4) part++;
        if (visH >= 4) {
          const lk = r.querySelector('[data-testid^="fte-row-link-"]');
          if (lk) { const lr = lk.getBoundingClientRect(); links.push({ left: lr.left, right: lr.right, top: lr.top, bottom: lr.bottom }); }
          const rp = r.querySelector('a[href]');
          if (rp) { const ar = rp.getBoundingClientRect(); if (ar.width > 0 && (ar.right > sr.right + 1 || ar.left < sr.left - 1)) rpClip++; }
          const st = r.querySelector('.st-badge, .status-pill, .st-pill');
          if (st) { const br = st.getBoundingClientRect(); if (br.width > 0 && (br.right > sr.right + 1 || br.left < sr.left - 1)) stClip++; }
          const tds = Array.from(r.children).filter((e) => e.getBoundingClientRect().width > 0);
          for (let i = 0; i < tds.length - 1; i++) {
            if (tds[i].getBoundingClientRect().right > tds[i + 1].getBoundingClientRect().left + 1.5) cellOvl++;
          }
          // Check Executed cell (2nd-to-last column) line wrapping height (2 lines <= 36px vs 3 lines >= 44px)
          const execTd = tds[tds.length - 2];
          if (execTd) {
            const innerLines = Array.from(execTd.querySelectorAll('div, span')).filter((e) => e.children.length === 0 && e.getBoundingClientRect().height > 0);
            const yBuckets = new Set(innerLines.map((e) => Math.round(e.getBoundingClientRect().top / 6)));
            // Also detect wrapping inside single date element (height > 20px)
            const wrappedDate = innerLines.some((e) => e.getBoundingClientRect().height > 21);
            const approx = yBuckets.size + (wrappedDate ? 1 : 0);
            if (approx > execMaxLines) execMaxLines = approx;
          }
          // Mixed L/C micro-tag horizontal line check
          const lEls = Array.from(r.querySelectorAll('[class*="mtag--launch"], [class*="ltag"], .rmtag-l, .hyb-mtag-l, .row-mtag--launch'));
          const cEls = Array.from(r.querySelectorAll('[class*="mtag--case"], [class*="itag"], .rmtag-c, .hyb-mtag-c, .row-mtag--case'));
          const plusL = Array.from(r.querySelectorAll('span')).filter((s) => /^\+\d+[L运運]$/.test((s.textContent || '').trim()) && s.getBoundingClientRect().width > 0);
          outer: for (const le of [...lEls, ...plusL]) {
            const lr = le.getBoundingClientRect();
            if (!lr.width) continue;
            for (const ce of cEls) {
              const cr = ce.getBoundingClientRect();
              if (cr.width && Math.abs(lr.top - cr.top) < 6) { mixedLC++; break outer; }
            }
          }
        }
      }
    }
    const avgRowH = heights.length ? heights.reduce((a, b) => a + b, 0) / heights.length : 0;

    // Popover occlusion & sheet-edge clamping
    let popInfo = { visible: false, occlusionPct: 0, linksOccluded: 0, totalLinks: links.length, clippedLeftPx: 0, clippedRightPx: 0, clippedBottomPx: 0, w: 0, h: 0 };
    if (activePopName) {
      const sel = activePopName === 'chips' ? '[data-testid="fte-chips-overflow-popover"]' : `[data-testid="fte-popover-${activePopName}"]`;
      const pEl = document.querySelector(sel);
      if (pEl) {
        const pr = pEl.getBoundingClientRect();
        if (pr.width > 10 && pr.height > 10) {
          popInfo.visible = true;
          popInfo.w = Math.round(pr.width);
          popInfo.h = Math.round(pr.height);
          const bL = dr ? dr.left : 0, bR = dr ? dr.right : vw;
          popInfo.clippedLeftPx = Math.max(0, Math.round(bL - pr.left));
          popInfo.clippedRightPx = Math.max(0, Math.round(pr.right - bR));
          popInfo.clippedBottomPx = Math.max(0, Math.round(pr.bottom - vh));
          if (sr && sr.width && sr.height) {
            const ixW = Math.max(0, Math.min(pr.right, sr.right) - Math.max(pr.left, sr.left));
            const ixH = Math.max(0, Math.min(pr.bottom, sr.bottom) - Math.max(pr.top, sr.top));
            popInfo.occlusionPct = Number((((ixW * ixH) / (sr.width * sr.height)) * 100).toFixed(1));
          }
          for (const lr of links) {
            const ox = Math.max(0, Math.min(pr.right, lr.right) - Math.max(pr.left, lr.left));
            const oy = Math.max(0, Math.min(pr.bottom, lr.bottom) - Math.max(pr.top, lr.top));
            if (ox > 4 && oy > 4) popInfo.linksOccluded++;
          }
        }
      }
    }

    // Clipped header controls (top & cmd bands)
    const clippedHdr = [];
    if (hdr && dr) {
      for (const el of Array.from(hdr.querySelectorAll('.hyb-band-top button, .hyb-band-top select, .hyb-band-cmd button, .hyb-band-cmd select, .hyb-band-cmd input'))) {
        const cs = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        if (cs.display === 'none' || cs.visibility === 'hidden' || r.width === 0 || r.height === 0) continue;
        if (r.right > Math.min(vw, dr.right) + 1.5 || r.left < Math.max(0, dr.left) - 1.5) {
          clippedHdr.push({ testid: el.getAttribute('data-testid') || el.tagName, right: Math.round(r.right), sheetRight: Math.round(dr.right) });
        }
      }
    }

    // Duplicate visible data-testid check
    const counts = {};
    for (const el of Array.from(document.querySelectorAll('[data-testid]'))) {
      const cs = getComputedStyle(el), r = el.getBoundingClientRect();
      if (cs.display === 'none' || cs.visibility === 'hidden' || r.width === 0 || r.height === 0) continue;
      const k = el.getAttribute('data-testid');
      counts[k] = (counts[k] || 0) + 1;
    }
    const dupTestIds = Object.entries(counts).filter(([, c]) => c > 1).map(([id, c]) => `${id}×${c}`);

    const sortEl = document.querySelector('[data-testid="fte-sort-select"]');
    const sortWidthPx = sortEl ? Math.round(sortEl.getBoundingClientRect().width) : null;
    const sumEl = document.querySelector('[data-testid="fte-summary"]');
    const sumTruncated = sumEl ? Array.from(sumEl.querySelectorAll('span')).some((s) => s.scrollWidth > s.clientWidth + 2 && getComputedStyle(s).textOverflow === 'ellipsis') : false;

    const pillBtn = document.querySelector('[data-testid="proto-harness-restore"]');
    const nextBtn = document.querySelector('[data-testid="fte-page-next"]');
    let pillNextOverlap = 0;
    if (pillBtn && nextBtn) {
      const pr = pillBtn.getBoundingClientRect(), nr = nextBtn.getBoundingClientRect();
      if (pr.width > 0 && nr.width > 0) {
        const ox = Math.max(0, Math.min(pr.right, nr.right) - Math.max(pr.left, nr.left));
        const oy = Math.max(0, Math.min(pr.bottom, nr.bottom) - Math.max(pr.top, nr.top));
        pillNextOverlap = Math.round(ox * oy);
      }
    }

    const overflowBtn = document.querySelector('[data-testid="fte-chips-overflow-btn"]');
    const ovfBtnVis = Boolean(overflowBtn && getComputedStyle(overflowBtn).display !== 'none' && overflowBtn.getBoundingClientRect().width > 0);

    return {
      vw, vh, dpr,
      docOverflowPx,
      layoutMode: dlg?.getAttribute('data-layout-mode') || null,
      canvasWidthAttr: Number(canvas?.getAttribute('data-canvas-width') || dlg?.getAttribute('data-canvas-width') || 0),
      sheetRect: dr ? { w: Math.round(dr.width), h: Math.round(dr.height) } : null,
      headerHeightPx: hr ? Math.round(hr.height) : null,
      band3HeightPx: b3r ? Math.round(b3r.height) : null,
      table: sr ? {
        w: Math.round(sr.width), h: Math.round(sr.height),
        pctVH: Number(((sr.height / vh) * 100).toFixed(1)),
        pctVW: Number(((sr.width / vw) * 100).toFixed(1)),
        tableOverflowPx: Math.max(0, Math.round(scroller.scrollWidth - scroller.clientWidth)),
        bodyHPx: Math.round(bodyH),
      } : null,
      rows: { full, part, exactEq: avgRowH ? Number((bodyH / avgRowH).toFixed(2)) : 0, avgRowHPx: Number(avgRowH.toFixed(1)), execMaxLines, mixedLC },
      rpClip, stClip, cellOvl, clippedHdr, dupTestIds, sortWidthPx, sumTruncated, pillNextOverlap,
      chipsOverflowBtn: ovfBtnVis ? { text: overflowBtn.innerText.trim(), borderStyle: getComputedStyle(overflowBtn).borderStyle } : null,
      popover: popInfo,
    };
  }, activePopName);
}

async function sampleContrast(page) {
  return page.evaluate(() => {
    const parse = (s) => {
      if (!s || s === 'transparent') return [0, 0, 0, 0];
      const m = s.match(/rgba?\(([^)]+)\)/);
      if (!m) return [0, 0, 0, 0];
      const p = m[1].replace(/\//g, ' ').trim().split(/[\s,]+/).map(Number);
      return [p[0] || 0, p[1] || 0, p[2] || 0, p.length >= 4 && !Number.isNaN(p[3]) ? p[3] : 1];
    };
    const blend = (fg, bg) => {
      const a = fg[3];
      return [fg[0] * a + bg[0] * (1 - a), fg[1] * a + bg[1] * (1 - a), fg[2] * a + bg[2] * (1 - a), 1];
    };
    const effBg = (el) => {
      const ch = [];
      let cur = el;
      while (cur && cur.nodeType === 1) { ch.push(parse(getComputedStyle(cur).backgroundColor)); cur = cur.parentElement; }
      const dark = document.documentElement.getAttribute('data-theme') === 'dark';
      let acc = dark ? [11, 16, 23, 1] : [255, 255, 255, 1];
      for (let i = ch.length - 1; i >= 0; i--) if (ch[i][3] > 0) acc = blend(ch[i], acc);
      return acc;
    };
    const lum = ([r, g, b]) => {
      const f = (v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const cr = (fg, bg) => { const l1 = lum(blend(fg, bg)), l2 = lum(bg); return Number(((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)).toFixed(2)); };

    const targets = [
      ['contextPill', '[data-testid="fte-context-strip"]'],
      ['searchBtn', '[data-testid="fte-search-btn"]'],
      ['rowLink', '[data-testid^="fte-row-link-"]'],
      ['launchPill', '[data-testid="fte-pill-lattr"]'],
      ['casePill', '[data-testid="fte-pill-iattr"]'],
      ['launchChip', '[data-testid="fte-active-chips"] .tag-chip--launch, [data-testid="fte-active-chips"] .chip--launch, .hyb-chip-l'],
      ['caseChip', '[data-testid="fte-active-chips"] .tag-chip--case, [data-testid="fte-active-chips"] .chip--case, .hyb-chip-c'],
      ['coverageBadge', '[data-testid="fte-coverage-badge"]'],
      ['statusFailed', '.st-badge, .st-FAILED, .status-pill'],
      ['dirtyIndicator', '[data-testid="fte-dirty-indicator"]'],
      ['tableHeader', 'thead th'],
      ['pageInfo', '[data-testid="fte-page-info"]'],
      ['logHdrTitle', '.hyb-log-hdr, .hyb-log-title, .hyb-log-head span'],
      ['logHdrCount', '.hyb-log-count, .hyb-log-lines, .hyb-log-meta'],
      ['logHdrBtn', '[data-testid="fte-log-wrap-toggle"]'],
      ['logBodyText', '[data-testid="fte-log-body"] .log-msg, [data-testid="fte-log-body"] .hyb-log-msg, [data-testid="fte-log-body"]'],
      ['logBodyErr', '[data-testid="fte-log-body"] .lvl-ERROR, [data-testid="fte-log-body"] .is-err, [data-testid="fte-log-body"] .log-err'],
      ['logBodyWarn', '[data-testid="fte-log-body"] .lvl-WARN, [data-testid="fte-log-body"] .is-warn, [data-testid="fte-log-body"] .log-warn'],
      ['previewNotice', '[data-testid="fte-preview-notice"], [data-testid="fte-page-siblings"]'],
      ['inspectorMeta', '.hyb-meta-chip, .insp-id-pill, .hyb-id-chip'],
    ];
    const out = [];
    for (const [name, sel] of targets) {
      const el = document.querySelector(sel);
      if (!el) continue;
      const cs = getComputedStyle(el), r = el.getBoundingClientRect();
      if (cs.display === 'none' || cs.visibility === 'hidden' || r.width === 0 || r.height === 0) continue;
      const bg = effBg(el);
      const ratio = cr(parse(cs.color), bg);
      const fs = parseFloat(cs.fontSize), fw = parseInt(cs.fontWeight, 10) || 400;
      const isLarge = fs >= 18.66 || (fs >= 14 && fw >= 700);
      out.push({ name, fs, fw, fg: cs.color, bg: `rgb(${Math.round(bg[0])},${Math.round(bg[1])},${Math.round(bg[2])})`, ratio, aa: ratio >= (isLarge ? 3.0 : 4.5) });
    }
    return out;
  });
}

async function main() {
  const { server, baseUrl, serverRequests } = await startServer(PROTO_DIR);
  let browser;
  const trackers = { consoleErrors: [], consoleWarnings: [], pageErrors: [], externalRequests: [], failedRequests: [], httpErrors: [] };

  const results = {
    meta: {
      passVersion: 'V3.2.1-surgical-microfix-reverification',
      timestamp: new Date().toISOString(),
      nodeVersion: process.version,
      chromeExecutable: CHROME_PATH,
      chromeVersion: null,
      zoomMethod: 'Playwright browser context { viewport: { width: Math.round(W/1.25), height: Math.round(H/1.25) }, deviceScaleFactor: 1.25 } — mirrors desktop Chromium Ctrl/Cmd+`+` 125% reflow zoom (1024×576, 1152×720, 1536×864 CSS px, DPR=1.25, physical output W×H px). Limitation vs native macOS Retina zoom: excludes browser tab/URL chrome, uses base DPR 1x (so DPR=1.25 vs 2.5), sub-pixel hairline rounding may differ ≤1 px.',
    },
    hub: {},
    v31RegressionSmoke: {},
    viewportMatrix: [],
    popoverAudit: [],
    detailGeometry: [],
    liveDynamicResize: {},
    workflows: {},
    localesThemesDensities: [],
    contrastAudit: [],
    screenshotsCaptured: [],
    errors: trackers,
    serverRequestCount: 0,
  };

  try {
    browser = await chromium.launch({
      executablePath: CHROME_PATH,
      headless: true,
      args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-background-networking', '--disable-default-apps', '--disable-sync', '--disable-translate', '--metrics-recording-only', '--no-first-run'],
    });
    results.meta.chromeVersion = browser.version();
    console.log(`Launched Chrome ${browser.version()} serving ${baseUrl}`);

    // =========================================================================
    // 1. UPDATED HUB (index.html)
    // =========================================================================
    {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      attachTrackers(page, baseUrl, trackers);
      await page.goto(`${baseUrl}/index.html`, { waitUntil: 'networkidle' });
      const info = await page.evaluate(() => {
        const links = Array.from(document.querySelectorAll('a[href]')).map((a) => ({
          href: a.getAttribute('href') || '',
          resolved: a.href,
          text: (a.textContent || '').trim().slice(0, 60),
          cls: a.className,
          rect: a.getBoundingClientRect().toJSON(),
        }));
        const v32Hero = links.find((l) => l.href.includes('option-hybrid-final.html'));
        const refCtas = links.filter((l) => /option-[abc]-/.test(l.href) && (l.cls.includes('btn') || l.text.includes('→')) && !l.href.includes('?'));
        const uniqueRefCtas = [];
        for (const f of ['option-a-', 'option-b-', 'option-c-']) {
          const hit = refCtas.find((l) => l.href.includes(f));
          if (hit) uniqueRefCtas.push({ file: f, text: hit.text, top: Math.round(hit.rect.top), bottom: Math.round(hit.rect.bottom) });
        }
        const tops = uniqueRefCtas.map((c) => c.top);
        const ctaVerticalDeltaPx = tops.length >= 2 ? Math.max(...tops) - Math.min(...tops) : null;
        const backticks = (document.body.innerText || '').match(/`[^`\n]{1,40}`/g) || [];
        return {
          title: document.title,
          htmlLang: document.documentElement.lang,
          hasFavicon: Boolean(document.querySelector('link[rel~="icon"]')),
          ovf1440: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)),
          hasV32Hero: Boolean(v32Hero),
          v32HeroAboveFold: Boolean(v32Hero && v32Hero.rect.bottom <= window.innerHeight),
          v32HeroBottomPx: v32Hero ? Math.round(v32Hero.rect.bottom) : null,
          refCtas: uniqueRefCtas,
          ctaVerticalDeltaPx,
          backticks,
          allLocalHrefs: [...new Set(links.filter((l) => l.href && !l.href.startsWith('#') && !l.href.startsWith('http')).map((l) => l.resolved))],
        };
      });
      const httpChecks = [];
      for (const u of info.allLocalHrefs) {
        const resp = await page.request.get(u);
        httpChecks.push({ url: u.replace(baseUrl, ''), status: resp.status(), ok: resp.status() === 200 });
      }
      await page.screenshot({ path: path.join(SHOT_DIR, 'v32_hub_1440.png'), fullPage: false });
      results.screenshotsCaptured.push('v32_hub_1440.png');
      await page.setViewportSize({ width: 1280, height: 720 });
      const ovf1280 = await page.evaluate(() => Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)));
      results.hub = {
        ...info,
        allLocalHrefs: undefined,
        linkCount: httpChecks.length,
        allLinks200: httpChecks.every((c) => c.ok),
        failedLinks: httpChecks.filter((c) => !c.ok),
        ovf1280,
        pass: info.hasV32Hero && info.v32HeroAboveFold && httpChecks.every((c) => c.ok) && info.ovf1440 === 0 && ovf1280 === 0 && info.backticks.length === 0 && info.hasFavicon,
      };
      await ctx.close();
      console.log('1. Hub:', results.hub.pass, '| links200:', results.hub.linkCount, '| refCtaDeltaPx:', info.ctaVerticalDeltaPx);
    }

    // =========================================================================
    // 2. V3.1 BACKWARD-COMPATIBILITY REGRESSION SMOKE (option-a/b/c)
    // =========================================================================
    {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      page.setDefaultTimeout(6000);
      attachTrackers(page, baseUrl, trackers);
      for (const f of ['option-a-workspace-sheet.html', 'option-b-split-drawer.html', 'option-c-command-focus.html']) {
        const errBefore = trackers.consoleErrors.length + trackers.pageErrors.length;
        try {
          await page.goto(`${baseUrl}/${f}?view=search&project=clearing&preset=flagship&harness=collapsed`, { waitUntil: 'load' });
          await page.waitForSelector('[data-testid="fte-results-table"] tbody tr[data-testid^="fte-row-"]');
          const rows = await page.locator('tbody tr[data-testid^="fte-row-"]').count();
          await page.locator('[data-testid^="fte-row-link-"]').first().click();
          await page.waitForSelector('[data-testid="fte-inspector"]');
          await page.locator('[data-testid="fte-back-to-results"]').click();
          const closed = !(await page.locator('[data-testid="fte-inspector"]').isVisible().catch(() => false));
          await page.locator('[data-testid="fte-page-next"]').click();
          const page2 = await page.evaluate(() => window.__FTE_V3_STATE__.page === 2);
          const newErrs = (trackers.consoleErrors.length + trackers.pageErrors.length) - errBefore;
          results.v31RegressionSmoke[f] = { rows, closed, page2, newErrs, pass: rows === 50 && closed && page2 && newErrs === 0 };
        } catch (e) {
          results.v31RegressionSmoke[f] = { pass: false, error: e.message.slice(0, 200) };
        }
      }
      await ctx.close();
      console.log('2. V3.1 smoke:', Object.fromEntries(Object.entries(results.v31RegressionSmoke).map(([k, v]) => [k.slice(0, 8), v.pass])));
    }

    // =========================================================================
    // 3. VIEWPORT & 125% ZOOM MATRIX (BROWSE + POPOVERS + DETAIL GEOMETRY)
    // =========================================================================
    for (const vp of VIEWPORTS) {
      const ctx = await browser.newContext({ viewport: { width: vp.cssW, height: vp.cssH }, deviceScaleFactor: vp.dpr });
      const page = await ctx.newPage();
      page.setDefaultTimeout(6000);
      attachTrackers(page, baseUrl, trackers);

      // Browse: harness collapsed & open
      for (const harness of ['collapsed', 'open']) {
        await page.goto(`${baseUrl}/${FILE}?view=search&project=clearing&preset=flagship&harness=${harness}&theme=light&locale=en&density=compact`, { waitUntil: 'load' });
        await page.waitForSelector('[data-testid="fte-results-table"]');
        await page.waitForTimeout(190);
        let nextTrialOk = true;
        try { await page.locator('[data-testid="fte-page-next"]').click({ trial: true, timeout: 1200 }); } catch { nextTrialOk = false; }
        const m = await measureBrowse(page, null);
        results.viewportMatrix.push({ viewportId: vp.id, physical: `${vp.physicalW}x${vp.physicalH}`, zoomPct: vp.zoomPct, harness, preset: 'flagship', nextTrialOk, ...m });

        if (harness === 'collapsed') {
          if (vp.id === '1280x720') { await page.screenshot({ path: path.join(SHOT_DIR, 'v32_1280x720_browse.png') }); results.screenshotsCaptured.push('v32_1280x720_browse.png'); }
          if (vp.id === '1440x900') { await page.screenshot({ path: path.join(SHOT_DIR, 'v32_1440x900_browse.png') }); results.screenshotsCaptured.push('v32_1440x900_browse.png'); }
          if (vp.id === '1280x720_z125') { await page.screenshot({ path: path.join(SHOT_DIR, 'v32_1280_zoom125_browse.png') }); results.screenshotsCaptured.push('v32_1280_zoom125_browse.png'); }
        }
      }

      // Heavy 13-chip preset header height check (collapsed)
      await page.goto(`${baseUrl}/${FILE}?view=search&project=clearing&preset=heavy&harness=collapsed`, { waitUntil: 'load' });
      await page.waitForSelector('[data-testid="fte-dialog"]');
      await page.waitForTimeout(190);
      const mh = await measureBrowse(page, null);
      results.viewportMatrix.push({ viewportId: vp.id, physical: `${vp.physicalW}x${vp.physicalH}`, zoomPct: vp.zoomPct, harness: 'collapsed', preset: 'heavy', ...mh });
      if (vp.id === '1440x900' && mh.chipsOverflowBtn) {
        // Also add a hidden draft tag so we test amber dashed cue on +N more ▾ and screenshot overflow popover!
        await page.locator('[data-testid="fte-pill-iattr"]').click();
        await page.locator('[data-testid="fte-iattr-input"]').fill('draft_probe:pending');
        await page.locator('[data-testid="fte-iattr-add-btn"]').click();
        await page.keyboard.press('Escape');
        await page.locator('[data-testid="fte-chips-overflow-btn"]').click();
        await page.waitForTimeout(170);
        await page.screenshot({ path: path.join(SHOT_DIR, 'v32_1440x900_heavy_chips_overflow.png') });
        results.screenshotsCaptured.push('v32_1440x900_heavy_chips_overflow.png');
      }

      // All 4 facet popovers (real click + ?popover= URL deep-link) on all 7 viewports!
      const pillMap = { status: 'fte-pill-status', window: 'fte-pill-window', lattr: 'fte-pill-lattr', iattr: 'fte-pill-iattr' };
      for (const pop of ['status', 'window', 'lattr', 'iattr']) {
        await page.goto(`${baseUrl}/${FILE}?view=search&project=clearing&preset=flagship&harness=collapsed&popover=${pop}`, { waitUntil: 'load' });
        await page.waitForTimeout(160);
        const urlOpened = await page.evaluate((k) => Boolean(document.querySelector(`[data-testid="fte-popover-${k}"]`)), pop);

        await page.goto(`${baseUrl}/${FILE}?view=search&project=clearing&preset=flagship&harness=collapsed`, { waitUntil: 'load' });
        await page.waitForTimeout(160);
        await page.locator(`[data-testid="${pillMap[pop]}"]`).click();
        await page.waitForTimeout(160);
        const mp = await measureBrowse(page, pop);
        results.popoverAudit.push({ viewportId: vp.id, popover: pop, urlOpened, clickOpened: mp.popover.visible, ...mp.popover });

        if (vp.id === '1440x900' && (pop === 'lattr' || pop === 'iattr')) {
          const sn = `v32_1440x900_popover_${pop}.png`;
          await page.screenshot({ path: path.join(SHOT_DIR, sn) });
          results.screenshotsCaptured.push(sn);
        }
      }

      // Detail mode geometry (Page 3, detail=open, harness=collapsed)
      await page.goto(`${baseUrl}/${FILE}?view=search&project=clearing&preset=page3&detail=open&harness=collapsed`, { waitUntil: 'load' });
      await page.waitForSelector('[data-testid="fte-inspector"]');
      await page.waitForTimeout(210);
      const dg = await page.evaluate(() => {
        const dlg = document.querySelector('[data-testid="fte-dialog"]');
        const canvas = document.querySelector('[data-testid="fte-canvas"]');
        const list = document.querySelector('[data-testid="fte-split-list"]');
        const insp = document.querySelector('[data-testid="fte-inspector"]');
        const log = document.querySelector('[data-testid="fte-log-body"]');
        const rp = document.querySelector('[data-testid="fte-inspector-rp-link"]');
        const back = document.querySelector('[data-testid="fte-back-to-results"]');
        const sort = document.querySelector('[data-testid="fte-sort-select"]');
        const sum = document.querySelector('[data-testid="fte-summary"]');
        const lr = list?.getBoundingClientRect(), ir = insp?.getBoundingClientRect();
        const rpr = rp?.getBoundingClientRect(), br = back?.getBoundingClientRect();
        const listItems = list ? Array.from(list.querySelectorAll('[data-testid^="fte-row-link-"]')).slice(0, 8) : [];
        const avgTitleLines = listItems.length ? Number((listItems.reduce((s, el) => s + Math.max(1, Math.round(el.getBoundingClientRect().height / 16.5)), 0) / listItems.length).toFixed(2)) : null;
        const sc = document.querySelector('[data-testid="fte-table-scroll"]') || list;
        const scr = sc?.getBoundingClientRect();
        const leftRowEls = list ? Array.from(list.querySelectorAll('[data-testid^="fte-row-"]')).filter((e) => !/^fte-row-(link|error)-/.test(e.getAttribute('data-testid'))) : [];
        const leftVisibleRows = scr ? leftRowEls.filter((r) => {
          const rr = r.getBoundingClientRect();
          return rr.height > 0 && rr.top >= scr.top - 1 && rr.bottom <= scr.bottom + 1;
        }).length : 0;
        const leftPartialRows = scr ? leftRowEls.filter((r) => {
          const rr = r.getBoundingClientRect();
          const vis = Math.max(0, Math.min(rr.bottom, scr.bottom) - Math.max(rr.top, scr.top));
          return vis >= 4 && !(rr.top >= scr.top - 1 && rr.bottom <= scr.bottom + 1);
        }).length : 0;
        const sumTruncated = sum ? Array.from(sum.querySelectorAll('*')).some((el) => el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 2 && getComputedStyle(el).textOverflow === 'ellipsis') : false;
        const modeSegBtns = Array.from(document.querySelectorAll('[data-testid="fte-mode-split"], [data-testid="fte-mode-overlay"], [data-testid="fte-mode-expand"]'))
          .filter((e) => e.getBoundingClientRect().width > 0)
          .map((e) => `${e.getAttribute('data-testid')}:${e.getAttribute('aria-pressed')}`);
        const foot = insp?.querySelector('.hyb-insp-foot, .hyb-insp-footer, footer');
        const h2 = document.querySelector('[data-testid="fte-inspector-title"]');
        const h2Shadow = h2 ? getComputedStyle(h2).boxShadow : null;
        const cTagChips = list ? Array.from(list.querySelectorAll('.meta-tag--case, [class*="mtag-c"], [class*="mtag--case"], .hyb-split-tags .is-case, .hyb-split-tags [class*="case"], .rmtag-c')).slice(0, 10) : [];
        const truncCTags = cTagChips.filter((el) => el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1).map((el) => el.innerText.trim());
        const sumTxt = sum?.innerText.replace(/\s+/g, ' ').trim() || '';
        const covBadgeText = document.querySelector('[data-testid="fte-coverage-badge"]')?.innerText.trim() || '';
        const hasIdentityTestId = Boolean(document.querySelector('[data-testid="fte-inspector-identity"]'));
        return {
          layoutMode: dlg?.getAttribute('data-layout-mode'),
          canvasWidthAttr: Number(canvas?.getAttribute('data-canvas-width') || dlg?.getAttribute('data-canvas-width') || 0),
          docOverflowPx: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)),
          leftListWidthPx: lr && lr.width > 0 ? Math.round(lr.width) : 0,
          leftVisibleFullRows: leftVisibleRows,
          leftVisiblePartialRows: leftPartialRows,
          leftAvgTitleLines: avgTitleLines,
          leftSplitCTagsChecked: cTagChips.length,
          leftSplitCTagsTruncated: truncCTags,
          inspectorWidthPx: ir ? Math.round(ir.width) : 0,
          inspectorHeightPx: ir ? Math.round(ir.height) : 0,
          inspectorFooterHeightPx: foot ? Math.round(foot.getBoundingClientRect().height) : null,
          h2BoxShadowOnBoot: h2Shadow,
          hasIdentityTestId,
          summaryText: sumTxt.slice(0, 100),
          covBadgeText,
          logBoxWidthPx: log ? Math.round(log.getBoundingClientRect().width) : 0,
          backInViewport: Boolean(br && br.top >= 0 && br.bottom <= window.innerHeight && br.right <= window.innerWidth),
          rpInViewport: Boolean(rpr && rpr.top >= 0 && rpr.bottom <= window.innerHeight && rpr.right <= window.innerWidth),
          sortWidthPx: sort ? Math.round(sort.getBoundingClientRect().width) : null,
          sumTruncated,
          modeSegBtns,
        };
      });
      results.detailGeometry.push({ viewportId: vp.id, expected: vp.expectedDetailMode, modeMatchesExpected: dg.layoutMode === vp.expectedDetailMode, ...dg });

      const shotMap = {
        '1280x720': 'v32_1280x720_split_p3.png',
        '1440x900': 'v32_1440x900_split_p3.png',
        '1728x1117': 'v32_1728x1117_split_p3.png',
        '1920x1080': 'v32_1920x1080_split_p3.png',
        '1440x900_z125': 'v32_1440_zoom125_overlay_p3.png',
        '1920x1080_z125': 'v32_1920_zoom125_split_p3.png',
      };
      if (shotMap[vp.id]) {
        await page.screenshot({ path: path.join(SHOT_DIR, shotMap[vp.id]) });
        results.screenshotsCaptured.push(shotMap[vp.id]);
      }

      await ctx.close();
      console.log(`3. Viewport ${vp.id} | mode=${dg.layoutMode} (canvas=${dg.canvasWidthAttr}px) | L=${dg.leftListWidthPx} R=${dg.inspectorWidthPx}`);
    }

    // =========================================================================
    // 4. LIVE DYNAMIC RESIZE TEST (1440×900 split -> 1152×720 overlay -> 1440×900 split)
    // =========================================================================
    {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      attachTrackers(page, baseUrl, trackers);
      await page.goto(`${baseUrl}/${FILE}?view=search&project=clearing&preset=page3&harness=collapsed`, { waitUntil: 'load' });
      await page.waitForTimeout(190);
      await page.locator('[data-testid="fte-query-input"]').fill('resize-draft-keep');
      await page.evaluate(() => { document.querySelector('[data-testid="fte-table-scroll"]').scrollTop = 440; });
      const preScroll = await page.evaluate(() => document.querySelector('[data-testid="fte-table-scroll"]').scrollTop);
      await page.locator('[data-testid="fte-row-link-4314-91110"]').click();
      await page.waitForSelector('[data-testid="fte-inspector"]');
      await page.waitForTimeout(120);
      const snap = () => page.evaluate(() => ({
        vw: window.innerWidth,
        mode: document.querySelector('[data-testid="fte-dialog"]')?.getAttribute('data-layout-mode'),
        canvasW: Number(document.querySelector('[data-testid="fte-canvas"]')?.getAttribute('data-canvas-width') || 0),
        itemId: window.__FTE_V3_STATE__.activeDetail?.item?.itemId || null,
        draft: window.__FTE_V3_STATE__.draft.text,
        page: window.__FTE_V3_STATE__.page,
        savedScrollTop: window.__FTE_V3_STATE__.savedScrollTop,
        inspVisible: Boolean(document.querySelector('[data-testid="fte-inspector"]')?.getBoundingClientRect().width > 100),
      }));
      const s1 = await snap();
      await page.setViewportSize({ width: 1152, height: 720 });
      await page.waitForTimeout(220);
      const s2 = await snap();
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.waitForTimeout(220);
      const s3 = await snap();
      await page.locator('[data-testid="fte-back-to-results"]').click();
      await page.waitForTimeout(80);
      const afterBack = await page.evaluate((pre) => ({
        restoredScroll: document.querySelector('[data-testid="fte-table-scroll"]')?.scrollTop,
        deltaPx: Math.abs((document.querySelector('[data-testid="fte-table-scroll"]')?.scrollTop || 0) - pre),
        activeFocus: document.activeElement?.getAttribute?.('data-testid'),
        draft: window.__FTE_V3_STATE__.draft.text,
        page: window.__FTE_V3_STATE__.page,
      }), preScroll);
      results.liveDynamicResize = {
        s1_1440: s1, s2_1152: s2, s3_1440: s3, afterBack,
        pass: s1.mode === 'split' && s2.mode === 'overlay' && s3.mode === 'split' &&
          s1.itemId === 91110 && s2.itemId === 91110 && s3.itemId === 91110 &&
          s2.inspVisible && s3.inspVisible &&
          s2.draft === 'resize-draft-keep' && s3.draft === 'resize-draft-keep' &&
          s2.page === 3 && s3.page === 3 && afterBack.deltaPx <= 2 &&
          afterBack.activeFocus === 'fte-row-link-4314-91110' && afterBack.draft === 'resize-draft-keep',
      };
      await ctx.close();
      console.log('4. Live dynamic resize:', results.liveDynamicResize.pass, `${s1.mode}->${s2.mode}->${s3.mode} Δ=${afterBack.deltaPx}px`);
    }

    // =========================================================================
    // 5. ALL 12 PRIORITIZED USER WORKFLOWS (END-TO-END REAL CHROME)
    // =========================================================================
    {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      page.setDefaultTimeout(7000);
      attachTrackers(page, baseUrl, trackers);
      const wf = {};

      // WF-1, WF-2, WF-3, WF-4, WF-5 (unassisted flagship journey starting from Dashboard, harness=collapsed!)
      try {
        await page.goto(`${baseUrl}/${FILE}?view=dashboard&project=clearing&harness=collapsed`, { waitUntil: 'load' });
        await page.locator('body').click({ position: { x: 8, y: 8 } });
        await page.keyboard.press('/');
        const dashSlashOk = await page.evaluate(() => document.activeElement?.id === 'pj-global-search');
        await page.keyboard.type('margin');
        await page.waitForTimeout(30);
        const dashSnap = await page.evaluate(() => ({
          dashCtx: JSON.stringify(window.__FTE_V3_STATE__.dashCtx),
          localQ: window.__FTE_V3_STATE__.localQ,
          dialogClosed: !document.querySelector('[data-testid="fte-dialog"]'),
          epoch0: window.__FTE_V3_STATE__.epoch === 0,
        }));

        // Test Shift+Enter (clean seed DIV-14), Alt+Shift+F, Split btn
        await page.keyboard.press('Shift+Enter');
        const shiftSeed = await page.evaluate(() => ({
          open: Boolean(document.querySelector('[data-testid="fte-dialog"]')),
          text: window.__FTE_V3_STATE__.draft.text,
          clean: window.__FTE_V3_STATE__.draft.lattr.length === 0 && window.__FTE_V3_STATE__.draft.iattr.length === 0 && window.__FTE_V3_STATE__.draft.statuses.length === 0,
        }));
        // Check inline clear-query × button
        const hasClearBtn = await page.locator('[data-testid="fte-clear-query-btn"]').isVisible();
        await page.locator('[data-testid="fte-clear-query-btn"]').click();
        const clearedText = await page.locator('[data-testid="fte-query-input"]').inputValue();
        await page.locator('[data-testid="fte-close-btn"]').click();

        await page.locator('body').click({ position: { x: 8, y: 8 } });
        await page.keyboard.press('Alt+Shift+F');
        const altShiftFOk = await page.locator('[data-testid="fte-dialog"]').isVisible();
        await page.locator('[data-testid="fte-close-btn"]').click();

        // Open via Option 2 trailing split button
        await page.locator('[data-testid="pj-open-cross-search-btn"]').click();
        await page.waitForSelector('[data-testid="fte-dialog"]');
        await page.locator('[data-testid="fte-reset-btn"]').click();
        const epBefore = await page.evaluate(() => window.__FTE_V3_STATE__.epoch);

        // WF-1: Build Status=Failed + L:cycle_id:20261205-001 + C:component:Margin Calculation
        await page.locator('[data-testid="fte-pill-status"]').click();
        await page.locator('[data-testid="fte-status-FAILED"]').click();
        await page.locator('[data-testid="fte-pill-lattr"]').click();
        await page.locator('[data-testid="fte-lattr-input"]').fill('cycle_id:20261205-001');
        await page.locator('[data-testid="fte-lattr-add-btn"]').click();
        const suggestResetAfterAdd = await page.evaluate(() => window.__FTE_V3_STATE__.openSuggestScope === null);
        await page.locator('[data-testid="fte-pill-iattr"]').click();
        await page.locator('[data-testid="fte-iattr-input"]').fill('component:Margin Calculation');
        await page.locator('[data-testid="fte-iattr-add-btn"]').click();
        const epAfterEdit = await page.evaluate(() => window.__FTE_V3_STATE__.epoch);
        const draftCheck = await page.evaluate(() => {
          const dots = document.querySelectorAll('.hyb-pill-dot, .pill-diff-dot, .is-dirty .dot, [data-testid^="fte-pill-"].is-dirty').length;
          const dirtyInd = Boolean(document.querySelector('[data-testid="fte-dirty-indicator"]'));
          const chips = document.querySelector('[data-testid="fte-active-chips"]');
          const dashed = chips ? Array.from(chips.querySelectorAll('*')).filter((e) => getComputedStyle(e).borderStyle === 'dashed').length : 0;
          return { pillDirtyIndicators: dots, dirtyInd, dashedChips: dashed };
        });
        await page.locator('[data-testid="fte-search-btn"]').click();
        await page.waitForSelector('[data-testid="fte-results-table"] tbody tr[data-testid^="fte-row-"]');
        const p1 = await page.evaluate(() => {
          const st = window.__FTE_V3_STATE__;
          const rows = Array.from(document.querySelectorAll('tbody tr[data-testid^="fte-row-"]'));
          const sum = document.querySelector('[data-testid="fte-summary"]')?.innerText.replace(/\s+/g, ' ').trim() || '';
          const badge = document.querySelector('[data-testid="fte-coverage-badge"]')?.innerText.trim() || '';
          const lp = document.querySelector('[data-testid="fte-pill-lattr"]');
          const cp = document.querySelector('[data-testid="fte-pill-iattr"]');
          return {
            rows: rows.length,
            totalAccuracy: st.result?.totalAccuracy || st.result?.totalKind,
            upperBound: st.result?.upperBoundTotalElements,
            badge, sum,
            noObjectObject: !sum.includes('[object Object]') && /148/.test(sum) && badge.length > 0,
            defaultWindowPillText: document.querySelector('[data-testid="fte-pill-window"]')?.innerText.replace(/\s+/g, ' ').trim() || '',
            noFake138: !/\b138\b/.test(sum) && !/\b138\b/.test(badge),
            noTrap4316: !rows.some((r) => (r.getAttribute('data-testid') || '').includes('fte-row-4316-')),
            distinctScopeColors: Boolean(lp && cp && getComputedStyle(lp).color !== getComputedStyle(cp).color),
          };
        });
        wf.wf1_combinedSearch = {
          dashSlashOk, shiftSeed, hasClearBtn, clearedEmpty: clearedText === '', altShiftFOk,
          zeroQueriesWhileEditing: epAfterEdit === epBefore, suggestResetAfterAdd, draftCheck, p1,
          pass: dashSlashOk && dashSnap.dialogClosed && dashSnap.epoch0 && shiftSeed.open && shiftSeed.clean &&
            hasClearBtn && clearedText === '' && altShiftFOk && epAfterEdit === epBefore && suggestResetAfterAdd &&
            draftCheck.dirtyInd && draftCheck.dashedChips > 0 && p1.rows === 50 && p1.totalAccuracy === 'upper_bound' &&
            p1.upperBound === 148 && p1.noObjectObject && p1.noFake138 && p1.noTrap4316,
        };

        // WF-2: Page sizes (25 / 100 / 50) + paginate P1 -> P2 -> P3 + DIV-01 gated sorts
        const sortCheck = await page.evaluate(() => {
          const opts = Array.from(document.querySelector('[data-testid="fte-sort-select"]').options);
          return { enabled: opts.filter((o) => !o.disabled).map((o) => o.value), total: opts.length };
        });
        await page.locator('[data-testid="fte-page-size-select"]').selectOption('25');
        const rows25 = await page.locator('tbody tr[data-testid^="fte-row-"]').count();
        await page.locator('[data-testid="fte-page-size-select"]').selectOption('100');
        const rows100 = await page.locator('tbody tr[data-testid^="fte-row-"]').count();
        await page.locator('[data-testid="fte-page-size-select"]').selectOption('50');
        await page.locator('[data-testid="fte-page-next"]').click();
        const p2Num = await page.evaluate(() => window.__FTE_V3_STATE__.page);
        await page.locator('[data-testid="fte-page-next"]').click();
        const p3Info = await page.evaluate(() => ({
          page: window.__FTE_V3_STATE__.page,
          rows: document.querySelectorAll('tbody tr[data-testid^="fte-row-"]').length,
          acc: window.__FTE_V3_STATE__.result?.totalAccuracy,
          info: document.querySelector('[data-testid="fte-page-info"]')?.innerText.trim(),
        }));
        wf.wf2_paginationAndSizes = {
          sortCheck, rows25, rows100, p2Num, p3Info,
          pass: sortCheck.enabled.length === 1 && sortCheck.enabled[0] === 'startTime_desc' && rows25 === 25 && rows100 === 100 && p2Num === 2 && p3Info.page === 3 && p3Info.rows === 38,
        };

        // WF-3 & WF-5: Scroll Page 3 -> 3 consecutive exact details w/ uncommitted draft -> Back, Alt+←, Esc!
        const scrollTarget = await page.evaluate(() => {
          const sc = document.querySelector('[data-testid="fte-table-scroll"]');
          sc.scrollTop = Math.min(440, Math.round((sc.scrollHeight - sc.clientHeight) * 0.5));
          return sc.scrollTop;
        });
        const picked = await page.evaluate(() => {
          const sr = document.querySelector('[data-testid="fte-table-scroll"]').getBoundingClientRect();
          const thr = document.querySelector('thead')?.getBoundingClientRect();
          const topB = sr.top + (thr ? thr.height : 0) + 10;
          const valid = new Set(window.__FTE_V3_STATE__.result.rows.filter((r) => !r.unavailable).map((r) => `fte-row-${r.launchId}-${r.itemId}`));
          const out = [];
          for (const tr of document.querySelectorAll('tbody tr[data-testid^="fte-row-"]')) {
            const tid = tr.getAttribute('data-testid');
            if (!valid.has(tid)) continue;
            const rr = tr.getBoundingClientRect();
            if (rr.top >= topB && rr.bottom <= sr.bottom - 10) {
              const p = tid.replace('fte-row-', '').split('-');
              out.push({ lid: Number(p[0]), iid: Number(p[1]), link: `fte-row-link-${p[0]}-${p[1]}` });
            }
            if (out.length === 3) break;
          }
          return out;
        });
        await page.evaluate(() => {
          window.__REF__ = window.__FTE_V3_STATE__.result;
          window.__EP__ = window.__FTE_V3_STATE__.epoch;
          window.__AP__ = JSON.stringify(window.__FTE_V3_STATE__.applied);
        });
        const returns = [];
        const methods = ['back-button', 'Alt+ArrowLeft', 'Escape'];
        for (let i = 0; i < 3; i++) {
          const r = picked[i];
          const expDraft = i >= 1 ? 'draft-preserved-v32' : '';
          if (i === 1) await page.locator('[data-testid="fte-query-input"]').fill(expDraft);
          const pre = await page.evaluate(() => document.querySelector('[data-testid="fte-table-scroll"]').scrollTop);
          await page.locator(`[data-testid="${r.link}"]`).click();
          await page.waitForSelector('[data-testid="fte-inspector"]');
          const idOk = await page.evaluate(({ lid, iid }) => {
            const ad = window.__FTE_V3_STATE__.activeDetail?.item;
            const txt = document.querySelector('[data-testid="fte-inspector"]')?.innerText || '';
            return Boolean(ad && ad.project === 'clearing' && ad.launchId === lid && ad.itemId === iid && txt.includes(String(lid)) && txt.includes(String(iid)));
          }, r);
          if (methods[i] === 'back-button') await page.locator('[data-testid="fte-back-to-results"]').click();
          else await page.keyboard.press(methods[i]);
          await page.waitForTimeout(30);
          const ret = await page.evaluate(({ link, pre, expDraft, dashSnap }) => {
            const st = window.__FTE_V3_STATE__;
            const cur = document.querySelector('[data-testid="fte-table-scroll"]')?.scrollTop ?? -1;
            const foc = document.activeElement?.getAttribute?.('data-testid') || null;
            return {
              closed: !document.querySelector('[data-testid="fte-inspector"]'),
              reused: st.result === window.__REF__ && st.epoch === window.__EP__,
              appliedOk: JSON.stringify(st.applied) === window.__AP__,
              draftOk: st.draft.text === expDraft && document.querySelector('[data-testid="fte-query-input"]')?.value === expDraft,
              sortSizePageOk: st.sort === 'startTime_desc' && st.pageSize === 50 && st.page === 3,
              deltaPx: Number(Math.abs(cur - pre).toFixed(2)),
              focusOk: foc === link,
              foc,
              dashOk: JSON.stringify(st.dashCtx) === dashSnap.dashCtx && st.localQ === dashSnap.localQ,
            };
          }, { link: r.link, pre, expDraft, dashSnap });
          returns.push({ i: i + 1, method: methods[i], link: r.link, idOk, ...ret, ok: idOk && ret.closed && ret.reused && ret.appliedOk && ret.draftOk && ret.sortSizePageOk && ret.deltaPx <= 2 && ret.focusOk && ret.dashOk });
        }

        // Clickable Dashboard preserved snapshot popover!
        await page.locator('[data-testid="fte-context-strip"]').click();
        await page.waitForSelector('[data-testid="fte-popover-context"]');
        const ctxPopText = await page.locator('[data-testid="fte-popover-context"]').innerText();
        const ctxPopOk = /clearing/.test(ctxPopText) && /4235/.test(ctxPopText) && /4234/.test(ctxPopText) && /margin/.test(ctxPopText);
        await page.keyboard.press('Escape');

        wf.wf3_threeConsecutiveP3 = { scrollTarget, returns, pass: returns.every((r) => r.ok) };
        wf.wf5_returnAndContextPopover = { methods, all6Invariants: returns.every((r) => r.ok), ctxPopOk, ctxPopSample: ctxPopText.replace(/\s+/g, ' ').trim().slice(0, 140), pass: returns.every((r) => r.ok) && ctxPopOk };

        // WF-4: Continuous movement in Split View (direct row click, Prev/Next buttons, J/K, Alt+Down/Up, input guard!)
        await page.locator('[data-testid="fte-row-link-4314-91110"]').click();
        await page.waitForSelector('[data-testid="fte-inspector"]');
        await page.locator('[data-testid="fte-row-link-4314-91111"]').click(); // direct split click
        const afterDirect = await page.evaluate(() => window.__FTE_V3_STATE__.activeDetail?.item?.itemId);
        await page.locator('[data-testid="fte-inspector-prev"]').click();
        const afterPrevBtn = await page.evaluate(() => window.__FTE_V3_STATE__.activeDetail?.item?.itemId);
        await page.locator('[data-testid="fte-inspector-next"]').click();
        const afterNextBtn = await page.evaluate(() => window.__FTE_V3_STATE__.activeDetail?.item?.itemId);
        // Move focus onto non-input (back btn) then press 'k' (91111 -> 91110) and 'j' (91110 -> 91111)
        await page.locator('[data-testid="fte-back-to-results"]').focus();
        await page.keyboard.press('k');
        const afterK = await page.evaluate(() => window.__FTE_V3_STATE__.activeDetail?.item?.itemId);
        await page.keyboard.press('j');
        const afterJ = await page.evaluate(() => window.__FTE_V3_STATE__.activeDetail?.item?.itemId);
        await page.keyboard.press('Alt+ArrowUp');
        const afterAltUp = await page.evaluate(() => window.__FTE_V3_STATE__.activeDetail?.item?.itemId);
        await page.keyboard.press('Alt+ArrowDown');
        const afterAltDown = await page.evaluate(() => window.__FTE_V3_STATE__.activeDetail?.item?.itemId);
        // Typing 'jke' inside fte-query-input MUST NOT trigger stepping or expand!
        await page.locator('[data-testid="fte-query-input"]').focus();
        await page.keyboard.type('jke');
        const afterInputGuard = await page.evaluate(() => ({
          itemId: window.__FTE_V3_STATE__.activeDetail?.item?.itemId,
          mode: document.querySelector('[data-testid="fte-dialog"]')?.getAttribute('data-layout-mode'),
          val: document.querySelector('[data-testid="fte-query-input"]')?.value,
        }));
        wf.wf4_continuousNavigation = {
          afterDirect, afterPrevBtn, afterNextBtn, afterK, afterJ, afterAltUp, afterAltDown, afterInputGuard,
          pass: afterDirect === 91111 && afterPrevBtn === 91110 && afterNextBtn === 91111 &&
            afterK === 91110 && afterJ === 91111 && afterAltUp === 91110 && afterAltDown === 91111 &&
            afterInputGuard.itemId === 91111 && afterInputGuard.mode === 'split' && afterInputGuard.val.includes('jke'),
        };
      } catch (e) {
        wf.wf1_5_error = e.message.slice(0, 280);
      }

      // WF-6: Long execution evidence (22-line logs, Wrap/No wrap toggle, Copy logs, Expand 2-col, E key, dirty badge, Esc Expand->Split->Browse!)
      try {
        await page.goto(`${baseUrl}/${FILE}?view=search&project=clearing&preset=longLog&harness=collapsed`, { waitUntil: 'load' });
        await page.waitForSelector('[data-testid="fte-inspector"]');
        await page.locator('[data-testid="fte-query-input"]').fill('unsaved-before-expand');
        await page.waitForSelector('[data-testid="fte-inspector"]');
        const logInfo = await page.evaluate(() => ({
          linesCount: window.__FTE_V3_STATE__.activeDetail?.item?.logs?.length || 0,
          wrapPressedInit: document.querySelector('[data-testid="fte-log-wrap-toggle"]')?.getAttribute('aria-pressed'),
        }));
        // Toggle No wrap / Wrap
        await page.locator('[data-testid="fte-log-wrap-toggle"]').click();
        const afterToggle = await page.evaluate(() => {
          const lb = document.querySelector('[data-testid="fte-log-body"]');
          const logBoxWrap = lb?.closest('.hyb-log-box, .hyb-log-wrap, .hyb-log-card') || lb?.parentElement;
          return {
            wrapPressed: document.querySelector('[data-testid="fte-log-wrap-toggle"]')?.getAttribute('aria-pressed'),
            logHorizScrollPx: lb ? Math.max(0, Math.round(lb.scrollWidth - lb.clientWidth)) : 0,
            hasOverflowXClass: Boolean(lb?.classList.contains('has-overflow-x') || logBoxWrap?.classList.contains('has-overflow-x') || document.querySelector('.has-overflow-x')),
            docOverflowPx: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)),
          };
        });
        // Copy logs button click
        const copyBtn = page.locator('[data-action="copy-logs"]');
        await copyBtn.click();
        const copiedLabel = await copyBtn.innerText();

        // Enter Expand via 'e' shortcut
        await page.locator('[data-testid="fte-back-to-results"]').focus();
        await page.keyboard.press('e');
        await page.waitForTimeout(190);
        const expandState = await page.evaluate(() => {
          const dlg = document.querySelector('[data-testid="fte-dialog"]');
          const b2 = document.querySelector('.hyb-band-cmd');
          const b3 = document.querySelector('.hyb-band-facets');
          const dirtyBadge = document.querySelector('[data-testid="fte-expand-dirty-badge"]');
          const grid = document.querySelector('.hyb-expand-grid, .hyb-insp-grid');
          const cols = grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length : null;
          return {
            mode: dlg?.getAttribute('data-layout-mode'),
            bandsHidden: (!b2 || b2.getBoundingClientRect().height < 2) && (!b3 || b3.getBoundingClientRect().height < 2),
            dirtyBadgeVisible: Boolean(dirtyBadge && dirtyBadge.getBoundingClientRect().width > 0),
            dirtyBadgeText: dirtyBadge?.innerText.trim() || null,
            expandGridCols: cols,
            docOverflowPx: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)),
          };
        });
        await page.screenshot({ path: path.join(SHOT_DIR, 'v32_1440x900_expand_longlog.png') });
        results.screenshotsCaptured.push('v32_1440x900_expand_longlog.png');

        // Esc 1: Expand -> Split; Esc 2: Split -> Browse!
        await page.keyboard.press('Escape');
        const modeAfterEsc1 = await page.evaluate(() => document.querySelector('[data-testid="fte-dialog"]')?.getAttribute('data-layout-mode'));
        await page.keyboard.press('Escape');
        const modeAfterEsc2 = await page.evaluate(() => document.querySelector('[data-testid="fte-dialog"]')?.getAttribute('data-layout-mode'));

        // Re-open -> Expand -> Back -> next row click MUST open back in Split (not stuck in Expand!)
        await page.locator('[data-testid="fte-row-link-4301-91001"]').click();
        await page.locator('[data-testid="fte-mode-expand"]').click();
        await page.locator('[data-testid="fte-back-to-results"]').click();
        await page.locator('[data-testid="fte-row-link-4301-91001"]').click();
        const modeOnReopen = await page.evaluate(() => document.querySelector('[data-testid="fte-dialog"]')?.getAttribute('data-layout-mode'));

        // Also verify Page 3 longLog item #4314/#91102 has 22 lines
        await page.goto(`${baseUrl}/${FILE}?view=search&project=clearing&preset=page3&harness=collapsed`, { waitUntil: 'load' });
        await page.locator('[data-testid="fte-row-link-4314-91102"]').click();
        const p3LogLines = await page.evaluate(() => window.__FTE_V3_STATE__.activeDetail?.item?.logs?.length || 0);

        wf.wf6_longLogsAndExpand = {
          logInfo, afterToggle, copiedLabel, expandState, modeAfterEsc1, modeAfterEsc2, modeOnReopen, p3LogLines,
          pass: logInfo.linesCount >= 22 && p3LogLines >= 22 && afterToggle.wrapPressed !== logInfo.wrapPressedInit &&
            afterToggle.docOverflowPx === 0 && expandState.mode === 'expand' && expandState.bandsHidden &&
            expandState.dirtyBadgeVisible && expandState.docOverflowPx === 0 &&
            modeAfterEsc1 === 'split' && modeAfterEsc2 === 'browse' && modeOnReopen === 'split',
        };
      } catch (e) { wf.wf6_longLogsAndExpand = { pass: false, error: e.message.slice(0, 240) }; }

      // WF-7: Heavy 13-chip filter bar across 1280x720, 1440x900, 1440@125%, and zh-TW!
      try {
        const heavyChecks = [];
        for (const c of [
          { id: '1280x720_en', w: 1280, h: 720, loc: 'en' },
          { id: '1440x900_en', w: 1440, h: 900, loc: 'en' },
          { id: '1152x720_z125', w: 1152, h: 720, loc: 'en' },
          { id: '1440x900_zhTW', w: 1440, h: 900, loc: 'zh-TW' },
        ]) {
          await page.setViewportSize({ width: c.w, height: c.h });
          await page.goto(`${baseUrl}/${FILE}?view=search&project=clearing&preset=heavy&locale=${c.loc}&harness=collapsed`, { waitUntil: 'load' });
          await page.waitForTimeout(120);
          const beforeDirty = await page.evaluate(() => {
            const hdr = document.querySelector('.hyb-header')?.getBoundingClientRect();
            const b3 = document.querySelector('.hyb-band-facets')?.getBoundingClientRect();
            const btn = document.querySelector('[data-testid="fte-chips-overflow-btn"]');
            const totalChips = document.querySelectorAll('[data-testid="fte-active-chips"] .tag-chip, [data-testid="fte-active-chips"] .chip').length;
            const hiddenChips = document.querySelectorAll('.is-overflow-hidden').length;
            return { hdrH: Math.round(hdr?.height || 0), b3H: Math.round(b3?.height || 0), totalChips, hiddenChips, btnText: btn?.innerText.trim() || null, btnVis: Boolean(btn && getComputedStyle(btn).display !== 'none' && btn.getBoundingClientRect().width > 0) };
          });
          // Add pending draft tag -> verify overflow btn shows dashed border cue!
          await page.locator('[data-testid="fte-pill-iattr"]').click();
          await page.locator('[data-testid="fte-iattr-input"]').fill('draft_x:1');
          await page.locator('[data-testid="fte-iattr-add-btn"]').click();
          await page.keyboard.press('Escape');
          await page.waitForTimeout(40);
          const ovfBorderStyle = await page.evaluate(() => {
            const b = document.querySelector('[data-testid="fte-chips-overflow-btn"]');
            return b ? getComputedStyle(b).borderStyle : null;
          });
          let popOk = false;
          if (beforeDirty.btnVis) {
            await page.locator('[data-testid="fte-chips-overflow-btn"]').click();
            await page.waitForSelector('[data-testid="fte-chips-overflow-popover"]');
            const discardOk = await page.locator('[data-testid="fte-chips-discard-btn"]').isVisible();
            if (discardOk) await page.locator('[data-testid="fte-chips-discard-btn"]').click();
            popOk = discardOk && (await page.evaluate(() => !window.__FTE_V3_STATE__.draft.iattr.includes('draft_x:1')));
          }
          heavyChecks.push({ ...c, ...beforeDirty, ovfBorderStyle, popOk });
        }
        await page.setViewportSize({ width: 1440, height: 900 });
        wf.wf7_heavyChipOverflow = {
          heavyChecks,
          pass: heavyChecks.every((h) => h.hdrH <= 114 && h.b3H <= 36 && h.btnVis && h.hiddenChips > 0 && h.ovfBorderStyle === 'dashed' && h.popOk),
        };
      } catch (e) { wf.wf7_heavyChipOverflow = { pass: false, error: e.message.slice(0, 240) }; await page.setViewportSize({ width: 1440, height: 900 }); }

      // WF-8: Differentiating tags ranker + case-sensitive testCaseId + same-launch Duplicate ID
      try {
        await page.goto(`${baseUrl}/${FILE}?view=search&project=clearing&preset=flagship&harness=collapsed`, { waitUntil: 'load' });
        const diffTable = await page.evaluate(() => {
          const r1 = document.querySelector('[data-testid="fte-row-4301-91001"]');
          const txt = r1?.innerText || '';
          return {
            foldsCycleId: !txt.includes('cycle_id:20261205-001'),
            foldsComponent: !txt.includes('component:Margin Calculation'),
            surfacesDiffTags: /eod-critical|build:rel|run_type:system|priority:p0|layer:api|spec:iso20022/.test(txt),
            dupBadgeCount: document.querySelectorAll('tbody .dup-badge, tbody [class*="dup"]').length || (document.querySelector('tbody')?.innerText.match(/Duplicate ID/g) || []).length,
            sampleRowText: txt.replace(/\s+/g, ' ').trim().slice(0, 180),
          };
        });
        // Check heavy OR preset promotes env:sit / env:uat
        await page.goto(`${baseUrl}/${FILE}?view=search&project=clearing&preset=heavy&harness=collapsed`, { waitUntil: 'load' });
        const orPromoted = await page.evaluate(() => {
          const r = document.querySelector('tbody tr[data-testid^="fte-row-"]');
          return Boolean(r && /env:(sit|uat)/.test(r.innerText));
        });
        // Check Split list differentiating tags + paramsLabel
        await page.goto(`${baseUrl}/${FILE}?view=search&project=clearing&preset=flagship&detail=open&harness=collapsed`, { waitUntil: 'load' });
        const diffSplit = await page.evaluate(() => {
          const sl = document.querySelector('[data-testid="fte-split-list"]');
          const txt = sl?.innerText || '';
          const splitDupBadges = sl ? sl.querySelectorAll('.meta-badge.dup, [class*="dup"]').length : 0;
          return { hasSlice1And2: txt.includes('slice=1') && txt.includes('slice=2'), foldsConstantCycle: !txt.includes('cycle_id:20261205-001'), splitDupBadges };
        });
        // Case-sensitive TC-SET-0412 (14) vs tc-set-0412 (3) + check 4301::TC-SET-0412 dup badges in Browse & Split!
        await page.locator('[data-testid="fte-reset-btn"]').click();
        await page.locator('[data-testid="fte-mode-select"]').selectOption('testCaseId');
        await page.locator('[data-testid="fte-query-input"]').fill('TC-SET-0412');
        await page.locator('[data-testid="fte-search-btn"]').click();
        const up = await page.locator('tbody tr[data-testid^="fte-row-"]').count();
        const tcid4301DupBrowse = await page.locator('tbody tr[data-testid^="fte-row-4301-"] .meta-badge.dup').count();
        const has4301Tcid = (await page.locator('[data-testid^="fte-row-link-4301-"]').count()) > 0;
        let tcid4301DupSplit = 0;
        if (has4301Tcid) {
          await page.locator('[data-testid^="fte-row-link-4301-"]').first().click();
          tcid4301DupSplit = await page.locator('[data-testid="fte-split-list"] [data-testid^="fte-row-4301-"] .meta-badge.dup').count();
          await page.locator('[data-testid="fte-back-to-results"]').click();
        }
        await page.locator('[data-testid="fte-query-input"]').fill('tc-set-0412');
        await page.locator('[data-testid="fte-search-btn"]').click();
        const lo = await page.locator('tbody tr[data-testid^="fte-row-"]').count();
        wf.wf8_distinguishAndCaseSensitivity = {
          diffTable, orPromoted, diffSplit, upperCount: up, lowerCount: lo, tcid4301DupBrowse, tcid4301DupSplit,
          pass: diffTable.foldsCycleId && diffTable.foldsComponent && diffTable.surfacesDiffTags && diffTable.dupBadgeCount >= 2 && diffSplit.splitDupBadges >= 2 && orPromoted && diffSplit.hasSlice1And2 && diffSplit.foldsConstantCycle && up === 14 && lo === 3,
        };
      } catch (e) { wf.wf8_distinguishAndCaseSensitivity = { pass: false, error: e.message.slice(0, 240) }; }

      // WF-9: Shared launch (#4301) & independent launches + HYB-07 page-local siblings & unavailable sibling jump (even in Expand!)
      try {
        await page.goto(`${baseUrl}/${FILE}?view=search&project=clearing&preset=page3&harness=collapsed`, { waitUntil: 'load' });
        // Row 103 (#4314/#91103) shares TC-MRG-0244 with #91104 (valid) and #91106 (deleted_404)!
        await page.locator('[data-testid="fte-row-link-4314-91103"]').click();
        await page.waitForSelector('[data-testid="fte-page-siblings"]');
        const sibText = await page.locator('[data-testid="fte-page-siblings"]').innerText();
        const onThisPageNotice = /on this page only/i.test(sibText);
        // Switch to Expand mode and click View on unavailable sibling #91106 -> MUST show inline fte-inspector-step-error, zero substitution!
        await page.locator('[data-testid="fte-mode-expand"]').click();
        const unavailBtn = page.locator('[data-testid="fte-page-siblings"] button[data-sib-item="91106"]');
        await unavailBtn.click();
        await page.waitForTimeout(40);
        const unavailSibErr = await page.evaluate(() => ({
          errVis: Boolean(document.querySelector('[data-testid="fte-inspector-step-error"]')?.getBoundingClientRect().height > 0),
          still91103: window.__FTE_V3_STATE__.activeDetail?.item?.itemId === 91103,
        }));
        // Click valid sibling #91104
        const validBtn = page.locator('[data-testid="fte-page-siblings"] button[data-sib-item="91104"]');
        let validJumpOk = false;
        if (await validBtn.count()) {
          await validBtn.click();
          validJumpOk = await page.evaluate(() => window.__FTE_V3_STATE__.activeDetail?.item?.itemId === 91104);
        }
        // Check unique item (#4314/#91110) displays fte-preview-notice (NOT fte-page-siblings)
        await page.locator('[data-testid="fte-back-to-results"]').click();
        await page.locator('[data-testid="fte-row-link-4314-91110"]').click();
        const previewNoticeVis = await page.locator('[data-testid="fte-preview-notice"]').isVisible();
        // Check shared launch badge exists on Page 1
        await page.goto(`${baseUrl}/${FILE}?view=search&project=clearing&preset=flagship&harness=collapsed`, { waitUntil: 'load' });
        const sharedBadgeOk = await page.evaluate(() => /Shared launch/i.test(document.querySelector('[data-testid="fte-row-4301-91001"]')?.innerText || ''));
        wf.wf9_sharedLaunchAndPageSiblings = {
          onThisPageNotice, unavailSibErr, validJumpOk, previewNoticeVis, sharedBadgeOk,
          pass: onThisPageNotice && unavailSibErr.errVis && unavailSibErr.still91103 && validJumpOk && previewNoticeVis && sharedBadgeOk,
        };
      } catch (e) { wf.wf9_sharedLaunchAndPageSiblings = { pass: false, error: e.message.slice(0, 240) }; }

      // WF-10: Unavailable targets (106/109/112) + Stepper skip + ALL degraded/error states + AUD-34/35 + Cancel + Historical/Excluded
      try {
        await page.goto(`${baseUrl}/${FILE}?view=search&project=clearing&preset=page3&harness=collapsed`, { waitUntil: 'load' });
        const unavailTargets = [[4314, 91106], [4315, 91109], [4315, 91112]];
        const rowErrOk = [];
        for (const [l, i] of unavailTargets) {
          await page.locator(`[data-testid="fte-row-link-${l}-${i}"]`).click();
          const ok = await page.evaluate(({ l, i }) => Boolean(document.querySelector(`[data-testid="fte-row-error-${l}-${i}"]`)) && !document.querySelector('[data-testid="fte-inspector"]'), { l, i });
          rowErrOk.push(ok);
        }
        // Stepper skip: open row 108 -> Next (109 403) -> inline error -> Skip -> 110 -> Prev -> Skip -> 108!
        await page.locator('[data-testid="fte-row-link-4315-91108"]').click();
        await page.waitForSelector('[data-testid="fte-inspector"]');
        await page.locator('[data-testid="fte-inspector-next"]').click();
        await page.waitForTimeout(160);
        const stepErrVis = await page.locator('[data-testid="fte-inspector-step-error"]').isVisible();
        await page.screenshot({ path: path.join(SHOT_DIR, 'v32_unavailable_stepper_p3_1440.png') });
        results.screenshotsCaptured.push('v32_unavailable_stepper_p3_1440.png');
        await page.locator('[data-testid="fte-inspector-skip-btn"]').click();
        const skippedTo110 = await page.evaluate(() => window.__FTE_V3_STATE__.activeDetail?.item?.itemId === 91110);
        await page.locator('[data-testid="fte-inspector-prev"]').click();
        await page.locator('[data-testid="fte-inspector-skip-btn"]').click();
        const backTo108 = await page.evaluate(() => window.__FTE_V3_STATE__.activeDetail?.item?.itemId === 91108);

        // Simulated backend states
        await page.goto(`${baseUrl}/${FILE}?view=search&project=clearing&preset=flagship&harness=open`, { waitUntil: 'load' });
        const origCriteria = await page.evaluate(() => JSON.stringify(window.__FTE_V3_STATE__.applied));
        await page.locator('[data-testid="proto-state-select"]').selectOption('err_409_modified');
        await page.locator('[data-testid="fte-search-btn"]').click();
        const modTxt = await page.locator('[data-testid="fte-notice-banner"]').innerText();
        await page.locator('[data-testid="fte-optin-fallback-btn"]').click();
        const optInOk = await page.evaluate((o) => window.__FTE_V3_STATE__.result?.coveredLaunches <= 18 && JSON.stringify(window.__FTE_V3_STATE__.applied) === o, origCriteria);

        await page.goto(`${baseUrl}/${FILE}?view=search&project=clearing&preset=flagship&harness=open`, { waitUntil: 'load' });
        await page.locator('[data-testid="proto-state-select"]').selectOption('err_409_deleted');
        await page.locator('[data-testid="fte-search-btn"]').click();
        const delTxt = await page.locator('[data-testid="fte-notice-banner"]').innerText();
        await page.locator('[data-testid="proto-state-select"]').selectOption('path_d_unconfigured');
        await page.locator('[data-testid="fte-search-btn"]').click();
        const uncTxt = await page.locator('[data-testid="fte-notice-banner"]').innerText();

        // AUD-34: partial_cap vs partial_launch_fail
        await page.locator('[data-testid="proto-state-select"]').selectOption('partial_cap');
        await page.locator('[data-testid="fte-search-btn"]').click();
        const pCap = await page.evaluate(() => ({ kind: window.__FTE_V3_STATE__.result?.totalAccuracy || window.__FTE_V3_STATE__.result?.totalKind, ub: window.__FTE_V3_STATE__.result?.upperBoundTotalElements, txt: document.querySelector('[data-testid="fte-summary"]')?.innerText || '' }));
        await page.locator('[data-testid="proto-state-select"]').selectOption('partial_launch_fail');
        await page.locator('[data-testid="fte-search-btn"]').click();
        const pFail = await page.evaluate(() => {
          const r = window.__FTE_V3_STATE__.result;
          return {
            kind: r?.totalAccuracy || r?.totalKind,
            total: r?.total,
            ub: r?.upperBoundTotalElements,
            sum: document.querySelector('[data-testid="fte-summary"]')?.innerText.replace(/\s+/g, ' ').trim() || '',
            badge: document.querySelector('[data-testid="fte-coverage-badge"]')?.innerText.trim() || '',
          };
        });

        // 429, 410, 504, 502
        await page.locator('[data-testid="proto-state-select"]').selectOption('normal');
        await page.locator('[data-testid="fte-search-btn"]').click();
        await page.locator('[data-testid="proto-state-select"]').selectOption('err_429');
        await page.locator('[data-testid="fte-search-btn"]').click();
        const ok429 = (await page.locator('[data-testid="fte-retry-btn"]').isDisabled()) && (await page.locator('tbody tr[data-testid^="fte-row-"]').count()) === 50;
        await page.locator('[data-testid="proto-state-select"]').selectOption('err_410');
        await page.locator('[data-testid="fte-page-next"]').click();
        const ok410 = (await page.locator('[data-testid="fte-refresh-session-btn"]').isVisible()) && (await page.locator('tbody tr[data-testid^="fte-row-"]').count()) === 50;
        await page.locator('[data-testid="proto-state-select"]').selectOption('err_504');
        await page.locator('[data-testid="fte-search-btn"]').click();
        const ok504 = (await page.locator('[data-testid="fte-retry-btn"]').isVisible()) && (await page.locator('tbody tr[data-testid^="fte-row-"]').count()) === 50;
        await page.locator('[data-testid="proto-state-select"]').selectOption('err_502');
        await page.locator('[data-testid="fte-search-btn"]').click();
        const ok502 = (await page.locator('[data-testid="fte-retry-btn"]').isVisible()) && (await page.locator('tbody tr[data-testid^="fte-row-"]').count()) === 50;

        // Slow + Cancel (drop stale response)
        await page.locator('[data-testid="proto-state-select"]').selectOption('slow');
        await page.locator('[data-testid="fte-query-input"]').fill('drop-stale');
        await page.locator('[data-testid="fte-search-btn"]').click();
        await page.waitForSelector('[data-testid="fte-cancel-btn"]');
        await page.locator('[data-testid="fte-cancel-btn"]').click();
        await page.waitForTimeout(3300);
        const cancelOk = await page.evaluate(() => window.__FTE_V3_STATE__.applied?.text !== 'drop-stale' && document.querySelectorAll('tbody tr[data-testid^="fte-row-"]').length === 50);

        // No suggestions manual tag entry + comma validation + AUD-35 pre-2000 date validation
        await page.locator('[data-testid="proto-state-select"]').selectOption('normal');
        await page.locator('[data-testid="proto-nosuggest-toggle"]').click();
        await page.locator('[data-testid="fte-pill-lattr"]').click();
        await page.locator('[data-testid="fte-lattr-input"]').fill('env:a,b');
        await page.locator('[data-testid="fte-lattr-add-btn"]').click();
        const commaBlocked = await page.evaluate(() => !window.__FTE_V3_STATE__.draft.lattr.includes('env:a,b') && Boolean(document.querySelector('[data-testid="fte-lattr-error"]')?.innerText.trim()));
        await page.locator('[data-testid="fte-lattr-input"]').fill('manual_ok:1');
        await page.locator('[data-testid="fte-lattr-input"]').press('Enter');
        const manualAdded = await page.evaluate(() => window.__FTE_V3_STATE__.draft.lattr.includes('manual_ok:1'));
        const aud35 = await page.evaluate(() => window.FTE_V3.validateQuery({ mode: 'scenarioName', text: '', statuses: ['FAILED'], defects: [], window: 'custom', dateFrom: '1999-01-01', dateTo: '1999-01-10', launchName: '', includeInterrupted: false, hasRetries: false, lattr: [], iattr: [] }));

        // Historical (#3812) & excluded (#4298 INTERRUPTED, #4295 adhoc, #4294 obs:unmatched)
        await page.goto(`${baseUrl}/${FILE}?view=search&project=clearing&preset=historical&harness=collapsed`, { waitUntil: 'load' });
        await page.locator('[data-testid^="fte-row-link-3812-"]').first().click();
        const ok3812 = await page.evaluate(() => window.__FTE_V3_STATE__.activeDetail?.item?.launchId === 3812 && window.__FTE_V3_STATE__.dashCtx.anchorLaunchId === 4235);
        await page.goto(`${baseUrl}/${FILE}?view=search&project=clearing&preset=interrupted&harness=collapsed`, { waitUntil: 'load' });
        await page.locator('[data-testid^="fte-row-link-4298-"]').first().click();
        const ok4298 = await page.evaluate(() => window.__FTE_V3_STATE__.activeDetail?.item?.launchId === 4298 && window.__FTE_V3_STATE__.dashCtx.anchorLaunchId === 4235);
        await page.goto(`${baseUrl}/${FILE}?view=search&project=clearing&preset=flagship&harness=collapsed`, { waitUntil: 'load' });
        const ok4295 = (await page.locator('[data-testid^="fte-row-link-4295-"]').count()) > 0;
        await page.goto(`${baseUrl}/${FILE}?view=search&project=clearing&preset=page3&harness=collapsed`, { waitUntil: 'load' });
        const ok4294 = (await page.locator('[data-testid^="fte-row-link-4294-"]').count()) > 0;

        wf.wf10_unavailableErrorsAndExcluded = {
          rowErrOk, stepErrVis, skippedTo110, backTo108, optInOk,
          distinct409: delTxt !== uncTxt && delTxt !== modTxt,
          pCap, pFail, ok429, ok410, ok504, ok502, cancelOk, commaBlocked, manualAdded,
          aud35ApiCode: aud35?.apiCode || null, ok3812, ok4298, ok4295, ok4294,
          pass: rowErrOk.every(Boolean) && stepErrVis && skippedTo110 && backTo108 && optInOk &&
            delTxt !== uncTxt && delTxt !== modTxt && pCap.kind === 'upper_bound' &&
            pFail.kind === 'partial_coverage' && pFail.total === null && pFail.ub === null &&
            ok429 && ok410 && ok504 && ok502 && cancelOk && commaBlocked && manualAdded &&
            aud35?.apiCode === 'invalid_time_range' && ok3812 && ok4298 && ok4295 && ok4294,
        };
      } catch (e) { wf.wf10_unavailableErrorsAndExcluded = { pass: false, error: e.message.slice(0, 260) }; }

      // WF-11: Keyboard Tab trap + inert + '/' inside sheet + 5-layer Esc + trigger focus return + ZERO re-animation!
      try {
        // First probe default ?view=dashboard (harness=open!) for topbar overlap bug (DEF-V32-003)
        await page.goto(`${baseUrl}/${FILE}?view=dashboard&project=clearing&harness=open`, { waitUntil: 'load' });
        const dashOpenHit = await page.evaluate(() => {
          const b = document.querySelector('[data-testid="pj-open-cross-search-btn"]');
          const r = b?.getBoundingClientRect();
          const top = r ? document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) : null;
          return {
            hasPjRootWrapper: Boolean(document.querySelector('.pj-root')),
            btnTop: r ? Math.round(r.top) : null,
            topElClass: top?.className || top?.tagName || null,
            blockedByTopbar: Boolean(top && top !== b && !b?.contains(top)),
          };
        });
        await page.screenshot({ path: path.join(SHOT_DIR, 'v32_dashboard_harness_open_1440.png') });
        results.screenshotsCaptured.push('v32_dashboard_harness_open_1440.png');
        const dashSearchClickable = await page.locator('#pj-global-search').click({ trial: true, timeout: 1200 }).then(() => true).catch(() => false);
        const dashSplitClickable = await page.locator('[data-testid="pj-open-cross-search-btn"]').click({ trial: true, timeout: 1200 }).then(() => true).catch(() => false);
        dashOpenHit.dashSearchClickable = dashSearchClickable;
        dashOpenHit.dashSplitClickable = dashSplitClickable;
        // Open directly from default harness=open Dashboard if clickable!
        if (!dashSplitClickable) {
          await page.goto(`${baseUrl}/${FILE}?view=dashboard&project=clearing&harness=collapsed`, { waitUntil: 'load' });
        }
        await page.locator('[data-testid="pj-open-cross-search-btn"]').click();
        await page.waitForSelector('[data-testid="fte-dialog"]');
        await page.waitForTimeout(210);
        if ((await page.locator('[data-testid^="fte-row-link-"]').count()) === 0) {
          await page.locator('[data-testid="fte-search-btn"]').click();
          await page.waitForSelector('[data-testid^="fte-row-link-"]');
        }
        const aria = await page.evaluate(() => ({
          role: document.querySelector('[data-testid="fte-dialog"]')?.getAttribute('role'),
          modal: document.querySelector('[data-testid="fte-dialog"]')?.getAttribute('aria-modal'),
          hasPjRoot: Boolean(document.querySelector('.pj-root')),
          bgInert: Boolean(document.querySelector('.pj-root[inert], [inert]')),
          bgAriaHidden: Boolean(document.querySelector('.pj-topbar[aria-hidden="true"], .pj-root[aria-hidden="true"]')),
        }));
        let escFwd = null, escBack = null;
        for (let i = 0; i < 45; i++) {
          await page.keyboard.press('Tab');
          if (!(await page.evaluate(() => Boolean(document.querySelector('[data-testid="fte-dialog"]')?.contains(document.activeElement))))) {
            escFwd = i + 1; break;
          }
        }
        await page.evaluate(() => document.body.focus());
        for (let i = 0; i < 15; i++) {
          await page.keyboard.press('Shift+Tab');
          if (!(await page.evaluate(() => Boolean(document.querySelector('[data-testid="fte-dialog"]')?.contains(document.activeElement))))) {
            escBack = i + 1; break;
          }
        }
        // '/' inside sheet focuses fte-query-input
        await page.locator('[data-testid="fte-search-btn"]').focus();
        await page.keyboard.press('/');
        const slashInSheetOk = await page.evaluate(() => document.activeElement?.getAttribute('data-testid') === 'fte-query-input');

        // Zero re-animation on keystroke & locale switch
        await page.keyboard.type('z');
        const animKey = await page.evaluate((bad) => document.getAnimations().map((a) => a.animationName).filter((n) => bad.includes(n)), ENTER_ANIMS);
        await page.locator('[data-testid="fte-locale-select"]').selectOption('zh-TW');
        const animLoc = await page.evaluate((bad) => document.getAnimations().map((a) => a.animationName).filter((n) => bad.includes(n)), ENTER_ANIMS);
        await page.locator('[data-testid="fte-locale-select"]').selectOption('en');

        // Enter & Space open detail
        const firstLink = page.locator('[data-testid^="fte-row-link-"]').first();
        await firstLink.focus();
        await page.keyboard.press('Enter');
        const enterOpen = await page.locator('[data-testid="fte-inspector"]').isVisible();
        await page.keyboard.press('Escape');
        await page.keyboard.press('Space');
        const spaceOpen = await page.locator('[data-testid="fte-inspector"]').isVisible();

        // Full 5-layer Esc: open popover -> focus suggest -> Esc1 (suggest) -> Esc2 (popover) -> enter Expand -> Esc3 (Split) -> Esc4 (Browse) -> Esc5 (close dialog + focus trigger!)
        await page.locator('[data-testid="fte-mode-expand"]').click();
        await page.keyboard.press('Escape'); // Expand -> Split
        const l_split = await page.evaluate(() => document.querySelector('[data-testid="fte-dialog"]')?.getAttribute('data-layout-mode'));
        await page.locator('[data-testid="fte-pill-lattr"]').click();
        await page.locator('[data-testid="fte-lattr-input"]').focus();
        await page.keyboard.press('Escape'); // suggest -> closed
        const l_noSug = await page.evaluate(() => window.__FTE_V3_STATE__.openSuggestScope === null && window.__FTE_V3_STATE__.activePopover === 'lattr');
        await page.keyboard.press('Escape'); // popover -> closed
        const l_noPop = await page.evaluate(() => window.__FTE_V3_STATE__.activePopover === null && Boolean(window.__FTE_V3_STATE__.activeDetail));
        await page.keyboard.press('Escape'); // detail -> closed (Browse)
        const l_browse = await page.evaluate(() => !window.__FTE_V3_STATE__.activeDetail && window.__FTE_V3_STATE__.searchOpen);
        await page.keyboard.press('Escape'); // dialog -> closed + focus returns to exact trigger!
        const l_closed = await page.evaluate(() => ({
          closed: !document.querySelector('[data-testid="fte-dialog"]'),
          focus: document.activeElement?.getAttribute?.('data-testid') || document.activeElement?.id,
        }));
        wf.wf11_keyboardAndFocus = {
          dashOpenHit, aria, escFwd, escBack, slashInSheetOk, animKey, animLoc, enterOpen, spaceOpen,
          layeredEsc: { l_split, l_noSug, l_noPop, l_browse, l_closed },
          pass: !dashOpenHit.blockedByTopbar && aria.role === 'dialog' && aria.modal === 'true' && aria.bgInert && aria.bgAriaHidden &&
            !escFwd && !escBack && slashInSheetOk && animKey.length === 0 && animLoc.length === 0 && enterOpen && spaceOpen &&
            l_split === 'split' && l_noSug && l_noPop && l_browse && l_closed.closed && l_closed.focus === 'pj-open-cross-search-btn',
        };
      } catch (e) { wf.wf11_keyboardAndFocus = { pass: false, error: e.message.slice(0, 260) }; }

      // WF-12: Project switch clearing <-> payments-api + Path D Page 3 + 403 revocation!
      try {
        await page.goto(`${baseUrl}/${FILE}?view=search&project=clearing&preset=flagship&detail=open&harness=open`, { waitUntil: 'load' });
        await page.locator('[data-testid="fte-query-input"]').fill('stale-clearing');
        await page.locator('[data-testid="fte-project-select"]').selectOption('payments-api');
        const sw1 = await page.evaluate(() => {
          const st = window.__FTE_V3_STATE__;
          const txt = document.querySelector('[data-testid="fte-dialog"]')?.innerText || '';
          return { wiped: st.result === null && st.activeDetail === null && st.draft.text === '', noClearingTerms: !/cycle_id|instrument_type|Margin Calculation|Daily Cycle/.test(txt) };
        });
        await page.locator('[data-testid="fte-pill-status"]').click();
        await page.locator('[data-testid="fte-status-FAILED"]').click();
        await page.locator('[data-testid="fte-pill-window"]').click();
        await page.locator('[data-testid="fte-window-select"]').selectOption('14d');
        await page.locator('[data-testid="fte-search-btn"]').click();
        await page.waitForSelector('[data-testid="fte-results-table"]');
        await page.locator('[data-testid="proto-harness-toggle"]').click();
        await page.waitForTimeout(40);
        await page.screenshot({ path: path.join(SHOT_DIR, 'v32_payments_pathd_1440.png') });
        results.screenshotsCaptured.push('v32_payments_pathd_1440.png');
        await page.locator('[data-testid="fte-page-size-select"]').selectOption('25');
        await page.locator('[data-testid="fte-page-next"]').click();
        await page.locator('[data-testid="fte-page-next"]').click();
        const payP3 = await page.evaluate(() => ({
          covered: window.__FTE_V3_STATE__.result?.coveredLaunches,
          cand: window.__FTE_V3_STATE__.result?.candidateLaunches,
          page: window.__FTE_V3_STATE__.page,
          rows: document.querySelectorAll('tbody tr[data-testid^="fte-row-"]').length,
        }));
        // Switch back payments-api -> clearing
        await page.locator('[data-testid="fte-project-select"]').selectOption('clearing');
        const swBack = await page.evaluate(() => window.__FTE_V3_STATE__.project === 'clearing' && window.__FTE_V3_STATE__.result === null);
        // 403 revocation wipe
        await page.locator('[data-testid="proto-harness-restore"]').click();
        await page.locator('[data-testid="proto-scenario-select"]').selectOption('flagship');
        await page.locator('[data-testid^="fte-row-link-"]').first().click();
        await page.locator('[data-testid="proto-state-select"]').selectOption('err_403_revoked');
        const rev403 = await page.evaluate(() => window.__FTE_V3_STATE__.result === null && window.__FTE_V3_STATE__.activeDetail === null && Boolean(document.querySelector('[data-testid="fte-access-revoked"]')));
        wf.wf12_projectSwitchAnd403 = {
          sw1, payP3, swBack, rev403,
          pass: sw1.wiped && sw1.noClearingTerms && payP3.covered === 18 && payP3.page === 3 && payP3.rows === 22 && swBack && rev403,
        };
      } catch (e) { wf.wf12_projectSwitchAnd403 = { pass: false, error: e.message.slice(0, 240) }; }

      results.workflows = wf;
      await ctx.close();
      console.log('5. Workflows:', Object.fromEntries(Object.entries(wf).map(([k, v]) => [k.split('_')[0], v?.pass])));
    }

    // =========================================================================
    // 6. LOCALES (en-GB, zh-CN, zh-TW), THEMES (Light, Dark), DENSITIES + CONTRAST
    // =========================================================================
    {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      attachTrackers(page, baseUrl, trackers);
      const rawKeyRe = '\\b(val|flt|fte|hyb|notice|cov|harness|dash|st|sort|insp)\\.[a-zA-Z0-9_]+\\b|\\[object Object\\]|\\bundefined\\b|\\bNaN\\b';
      const jargonRe = '\\bP95\\b|\\bHAVING\\b|single-CPU|\\bPath D\\b|\\bfilterId\\b|\\bHTTP 429\\b';

      for (const locale of ['en', 'zh-CN', 'zh-TW']) {
        for (const theme of ['light', 'dark']) {
          for (const density of ['compact', 'comfortable']) {
            await page.goto(`${baseUrl}/${FILE}?view=search&project=clearing&preset=flagship&locale=${locale}&theme=${theme}&density=${density}&harness=collapsed`, { waitUntil: 'load' });
            await page.waitForSelector('[data-testid="fte-results-table"]');
            await page.waitForTimeout(160);
            const c = await page.evaluate(({ rawKeyRe, jargonRe }) => {
              const dlg = document.querySelector('[data-testid="fte-dialog"]');
              const sc = document.querySelector('[data-testid="fte-table-scroll"]');
              const txt = dlg?.innerText || '';
              const rows = Array.from(document.querySelectorAll('tbody tr[data-testid^="fte-row-"]')).slice(0, 10);
              const avgH = rows.length ? Number((rows.reduce((s, r) => s + r.getBoundingClientRect().height, 0) / rows.length).toFixed(1)) : 0;
              return {
                htmlLang: document.documentElement.lang,
                docOvf: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)),
                tblOvf: sc ? Math.max(0, Math.round(sc.scrollWidth - sc.clientWidth)) : 0,
                hdrH: Math.round(document.querySelector('.hyb-header')?.getBoundingClientRect().height || 0),
                avgH,
                sumText: document.querySelector('[data-testid="fte-summary"]')?.innerText.replace(/\s+/g, ' ').trim().slice(0, 70) || '',
                covBadge: document.querySelector('[data-testid="fte-coverage-badge"]')?.innerText.trim() || '',
                rawKey: txt.match(new RegExp(rawKeyRe))?.[0] || null,
                jargon: txt.match(new RegExp(jargonRe))?.[0] || null,
              };
            }, { rawKeyRe, jargonRe });
            results.localesThemesDensities.push({ locale, theme, density, ...c });

            if (locale === 'zh-CN' && theme === 'light' && density === 'compact') {
              await page.screenshot({ path: path.join(SHOT_DIR, 'v32_zhCN_compact_browse_1440.png') });
              results.screenshotsCaptured.push('v32_zhCN_compact_browse_1440.png');
            }
            if (locale === 'zh-TW' && theme === 'dark' && density === 'compact') {
              await page.locator('[data-testid^="fte-row-link-"]').first().click();
              await page.waitForSelector('[data-testid="fte-inspector"]');
              await page.waitForTimeout(210);
              await page.screenshot({ path: path.join(SHOT_DIR, 'v32_dark_zhTW_split_1440.png') });
              results.screenshotsCaptured.push('v32_dark_zhTW_split_1440.png');
            }
          }
        }
      }

      // WCAG AA contrast audit (Light & Dark, with detail open + dirty state so ALL elements sampled!)
      for (const theme of ['light', 'dark']) {
        await page.goto(`${baseUrl}/${FILE}?view=search&project=clearing&preset=longLog&detail=open&theme=${theme}&harness=collapsed`, { waitUntil: 'load' });
        await page.waitForSelector('[data-testid="fte-inspector"]');
        await page.waitForTimeout(180);
        await page.locator('[data-testid="fte-query-input"]').fill('d');
        await page.waitForTimeout(40);
        results.contrastAudit.push({ theme, samples: await sampleContrast(page) });
      }
      await ctx.close();
      console.log('6. Locales/themes/densities & contrast done.');
    }

    results.serverRequestCount = serverRequests.length;
    fs.writeFileSync(METRICS_PATH, JSON.stringify(results, null, 2));
    console.log(`\nSaved ${METRICS_PATH} | shots: ${results.screenshotsCaptured.length} | reqs: ${serverRequests.length}`);
    console.log(`Errors — console: ${trackers.consoleErrors.length}, pageerror: ${trackers.pageErrors.length}, failed: ${trackers.failedRequests.length}, http>=400: ${trackers.httpErrors.length}, external: ${trackers.externalRequests.length}`);
  } finally {
    if (browser) await browser.close();
    await new Promise((r) => server.close(r));
    console.log('Browser and ephemeral HTTP server closed cleanly.');
  }
}

main().catch((err) => { console.error('FATAL:', err); process.exit(1); });
