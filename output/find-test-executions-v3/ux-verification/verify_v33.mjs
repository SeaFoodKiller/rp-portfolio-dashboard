#!/usr/bin/env node
/**
 * Independent UX Verification Suite — V3.2 Final (option-hybrid-v33.html) vs V3.2.1 Baseline (option-hybrid-final.html)
 * Strictly read-only on prototype/ & design/; writes ONLY into ux-verification/.
 */
import http from 'http';
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { chromium } = require('/Users/nick/node_modules/playwright-core');

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const BASE_DIR = '/Users/nick/Documents/rp-portfolio-discovery/output/find-test-executions-v3';
const OUT_DIR = path.join(BASE_DIR, 'ux-verification');
const SHOTS_DIR = path.join(OUT_DIR, 'screenshots-v33');
const METRICS_PATH = path.join(OUT_DIR, 'metrics-v33.json');

const V33 = '/prototype/option-hybrid-v33.html';
const V321 = '/prototype/option-hybrid-final.html';
const HUB = '/prototype/index.html';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

const VIEWPORTS = [
  { id: '1280x720', physW: 1280, physH: 720, zoomPct: 100, w: 1280, h: 720, dpr: 1, expMode: 'split' },
  { id: '1440x900', physW: 1440, physH: 900, zoomPct: 100, w: 1440, h: 900, dpr: 1, expMode: 'split' },
  { id: '1728x1117', physW: 1728, physH: 1117, zoomPct: 100, w: 1728, h: 1117, dpr: 1, expMode: 'split' },
  { id: '1920x1080', physW: 1920, physH: 1080, zoomPct: 100, w: 1920, h: 1080, dpr: 1, expMode: 'split' },
  { id: '1280x720_z125', physW: 1280, physH: 720, zoomPct: 125, w: Math.round(1280 / 1.25), h: Math.round(720 / 1.25), dpr: 1.25, expMode: 'overlay' },
  { id: '1440x900_z125', physW: 1440, physH: 900, zoomPct: 125, w: Math.round(1440 / 1.25), h: Math.round(900 / 1.25), dpr: 1.25, expMode: 'overlay' },
  { id: '1920x1080_z125', physW: 1920, physH: 1080, zoomPct: 125, w: Math.round(1920 / 1.25), h: Math.round(1080 / 1.25), dpr: 1.25, expMode: 'split' },
];

fs.mkdirSync(SHOTS_DIR, { recursive: true });

// ── WCAG Contrast helpers (evaluated in page context) ──
const CONTRAST_HELPER_SRC = `
  function parseColor(str) {
    if (!str || str === 'transparent') return [0, 0, 0, 0];
    const m = str.match(/rgba?\\(([^)]+)\\)/);
    if (!m) return [0, 0, 0, 0];
    const parts = m[1].split(/[\\s,/]+/).filter(Boolean).map(Number);
    return [parts[0] || 0, parts[1] || 0, parts[2] || 0, parts.length >= 4 ? parts[3] : 1];
  }
  function blend(fg, bg) {
    const a = fg[3];
    if (a >= 0.999) return [fg[0], fg[1], fg[2], 1];
    return [
      fg[0] * a + bg[0] * (1 - a),
      fg[1] * a + bg[1] * (1 - a),
      fg[2] * a + bg[2] * (1 - a),
      1
    ];
  }
  function getEffectiveBg(el) {
    const stack = [];
    let cur = el;
    while (cur && cur.nodeType === 1) {
      const c = parseColor(getComputedStyle(cur).backgroundColor);
      if (c[3] > 0) stack.push(c);
      if (c[3] >= 0.999) break;
      cur = cur.parentElement;
    }
    let bg = [255, 255, 255, 1];
    for (let i = stack.length - 1; i >= 0; i--) bg = blend(stack[i], bg);
    return bg;
  }
  function relLum(rgb) {
    const c = rgb.slice(0, 3).map(v => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  function contrastRatio(fg, bg) {
    const L1 = relLum(fg), L2 = relLum(bg);
    return Number(((Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05)).toFixed(2));
  }
  function sampleContrast(name, sel, minReq = 4.5) {
    const el = typeof sel === 'string' ? document.querySelector(sel) : sel;
    if (!el) return { name, found: false, ratio: null, aa: false, minReq };
    const cs = getComputedStyle(el);
    const bg = getEffectiveBg(el);
    const fgRaw = parseColor(cs.color);
    const fg = blend(fgRaw, bg);
    const ratio = contrastRatio(fg, bg);
    const fsPx = parseFloat(cs.fontSize) || 12;
    const fw = parseInt(cs.fontWeight, 10) || 400;
    const isLarge = fsPx >= 18.66 || (fsPx >= 14 && fw >= 700);
    const req = minReq === 'auto' ? (isLarge ? 3.0 : 4.5) : minReq;
    return {
      name,
      found: true,
      ratio,
      req,
      aa: ratio >= req,
      fg: 'rgb(' + fg.slice(0,3).map(Math.round).join(',') + ')',
      bg: 'rgb(' + bg.slice(0,3).map(Math.round).join(',') + ')',
      fontSize: cs.fontSize,
      text: (el.textContent || '').trim().slice(0, 32)
    };
  }
`;

function startServer() {
  let requestCount = 0;
  const resolvedRoot = path.resolve(BASE_DIR);
  const server = http.createServer((req, res) => {
    requestCount++;
    const rawUrl = (req.url || '/').split('?')[0];
    let rel;
    try { rel = decodeURIComponent(rawUrl); } catch { res.writeHead(400); res.end('Bad Request'); return; }
    if (rel === '/') rel = '/prototype/index.html';
    const full = path.resolve(resolvedRoot, '.' + rel);
    if (!full.startsWith(resolvedRoot + path.sep) && full !== resolvedRoot) {
      res.writeHead(403); res.end('Forbidden'); return;
    }
    if (!fs.existsSync(full) || fs.statSync(full).isDirectory()) {
      res.writeHead(404); res.end('Not Found'); return;
    }
    const ext = path.extname(full).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    fs.createReadStream(full).pipe(res);
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({
        server,
        baseUrl: `http://127.0.0.1:${server.address().port}`,
        getRequestCount: () => requestCount,
      });
    });
  });
}

async function waitRaf(page, n = 2) {
  await page.evaluate(async (count) => {
    for (let i = 0; i < count; i++) await new Promise(r => requestAnimationFrame(r));
  }, n);
}

async function attachErrorCollectors(context, baseUrl, errors) {
  await context.route('**/*', (route) => {
    const url = route.request().url();
    if (url.startsWith(baseUrl) || url.startsWith('data:') || url.startsWith('blob:') || url === 'about:blank') {
      return route.continue();
    }
    errors.externalRequests.push(url);
    return route.abort();
  });
  context.on('page', (page) => {
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.consoleErrors.push({ url: page.url(), text: msg.text() });
      else if (msg.type() === 'warning') errors.consoleWarnings.push({ url: page.url(), text: msg.text() });
    });
    page.on('pageerror', (err) => {
      errors.pageErrors.push({ url: page.url(), text: String(err) });
    });
    page.on('requestfailed', (req) => {
      const u = req.url();
      if (!errors.externalRequests.includes(u)) {
        errors.failedRequests.push({ url: u, reason: req.failure()?.errorText || 'unknown' });
      }
    });
    page.on('response', (res) => {
      if (res.status() >= 400 && !res.url().includes('/__probe_ignore')) {
        errors.httpErrors.push({ url: res.url(), status: res.status() });
      }
    });
  });
}

async function measureBrowseGeometry(page, isV33 = true) {
  return page.evaluate((v33) => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const docOverflowPx = Math.max(0, Math.round(document.documentElement.scrollWidth - vw));
    const dialog = document.querySelector('[data-testid="fte-dialog"]');
    const canvas = document.querySelector('[data-testid="fte-canvas"]');
    const hdr = document.querySelector('.hyb-header');
    const b3 = document.querySelector('.hyb-band-facets');
    const scroll = document.querySelector('[data-testid="fte-table-scroll"]');
    const tbl = document.querySelector('[data-testid="fte-results-table"]');
    const sheetRect = dialog ? dialog.getBoundingClientRect() : null;
    const scrollRect = scroll ? scroll.getBoundingClientRect() : null;
    const tblOverflowPx = scroll ? Math.max(0, Math.round(scroll.scrollWidth - scroll.clientWidth)) : 0;
    const thead = tbl ? tbl.querySelector('thead') : null;
    const headH = thead ? thead.getBoundingClientRect().height : 0;
    const bodyTop = scrollRect ? scrollRect.top + headH : 0;
    const bodyBot = scrollRect ? scrollRect.bottom : 0;

    const rows = Array.from(document.querySelectorAll('tbody tr[data-testid^="fte-row-"]'))
      .filter(tr => !tr.getAttribute('data-testid').includes('error'));
    let full = 0, part = 0, exactEq = 0, sumH = 0, countedH = 0;
    let rpClip = 0, mixedLC = 0, statusWraps = 0, execMaxLines = 1;

    for (const tr of rows) {
      const r = tr.getBoundingClientRect();
      if (r.height > 0 && countedH < 20) { sumH += r.height; countedH++; }
      const visTop = Math.max(r.top, bodyTop);
      const visBot = Math.min(r.bottom, bodyBot);
      const vis = Math.max(0, visBot - visTop);
      if (vis >= r.height - 1.5 && r.height > 0) { full++; exactEq += 1; }
      else if (vis >= 6) { part++; exactEq += vis / r.height; }

      if (vis > 4 && scrollRect) {
        const rp = tr.querySelector('td:last-child a, td:last-child button');
        if (rp) {
          const rr = rp.getBoundingClientRect();
          if (rr.right > scrollRect.right + 1.5 || rr.width < 18) rpClip++;
        }
        // Check mixed L/C tag lines
        const lTags = Array.from(tr.querySelectorAll('.row-tag.launch, .row-tag--launch, .tag-chip--launch'));
        const cTags = Array.from(tr.querySelectorAll('.row-tag.case, .row-tag--case, .tag-chip--case'));
        for (const lt of lTags) {
          const lr = lt.getBoundingClientRect();
          for (const ct of cTags) {
            const cr = ct.getBoundingClientRect();
            if (Math.abs(lr.top - cr.top) < 6 && lr.height > 0 && cr.height > 0) mixedLC++;
          }
        }
        // Check status + defect single-line alignment
        const sp = tr.querySelector('.status-pill');
        const dt = tr.querySelector('.def-tag');
        if (sp && dt) {
          const sr = sp.getBoundingClientRect();
          const dr = dt.getBoundingClientRect();
          if (Math.abs(sr.top - dr.top) > 4) statusWraps++;
        }
        // Executed line count
        const execCell = v33
          ? tr.querySelector('td:nth-child(3)')
          : tr.querySelector('td:nth-child(5)');
        if (execCell) {
          const kids = Array.from(execCell.children).filter(el => el.getBoundingClientRect().height > 0);
          const totLines = kids.reduce((acc, el) => {
            const lh = parseFloat(getComputedStyle(el).lineHeight) || 14;
            return acc + Math.max(1, Math.round(el.getBoundingClientRect().height / lh));
          }, 0);
          if (totLines > execMaxLines) execMaxLines = totLines;
        }
      }
    }

    // Header control clipping
    const clippedHdr = [];
    if (hdr) {
      const hr = hdr.getBoundingClientRect();
      for (const el of hdr.querySelectorAll('button, select, input')) {
        const er = el.getBoundingClientRect();
        if (er.width === 0 || er.height === 0) continue;
        if (er.right > hr.right + 2 || er.left < hr.left - 2) {
          clippedHdr.push(el.getAttribute('data-testid') || el.textContent.trim().slice(0, 20));
        }
      }
    }

    // Duplicate data-testids
    const tidCounts = {};
    for (const el of document.querySelectorAll('[data-testid]')) {
      const id = el.getAttribute('data-testid');
      tidCounts[id] = (tidCounts[id] || 0) + 1;
    }
    const dupTestIds = Object.entries(tidCounts).filter(([, c]) => c > 1).map(([k]) => k);

    // Inner summary ellipsis check
    const sumEl = document.querySelector('[data-testid="fte-summary"]');
    const sumInner = sumEl ? (sumEl.querySelector('.hyb-summary-txt') || sumEl) : null;
    const sumEllipsized = sumInner ? sumInner.scrollWidth > sumInner.clientWidth + 1 : false;

    // Band 3 trailing orphan AND check
    const track = document.querySelector('[data-testid="fte-active-chips"]');
    let trailingOrphanAnd = false;
    let visibleAndCount = 0;
    let visibleUnitCount = 0;
    if (track) {
      const visChildren = Array.from(track.children).filter(el => {
        if (el.classList.contains('is-overflow-hidden')) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && getComputedStyle(el).display !== 'none';
      });
      visibleAndCount = visChildren.filter(el => el.hasAttribute('data-and-sep')).length;
      visibleUnitCount = visChildren.filter(el => el.hasAttribute('data-chip-unit')).length;
      if (visChildren.length > 0 && visChildren[visChildren.length - 1].hasAttribute('data-and-sep')) {
        trailingOrphanAnd = true;
      }
    }

    // V3 bar restore pill overlap with Next button
    const pil = document.querySelector('[data-testid="proto-harness-restore"]');
    const nxt = document.querySelector('[data-testid="fte-next-page"], [data-testid="fte-page-next"]');
    let pillNextOverlap = 0;
    if (pil && nxt) {
      const pr = pil.getBoundingClientRect();
      const nr = nxt.getBoundingClientRect();
      const ox = Math.max(0, Math.min(pr.right, nr.right) - Math.max(pr.left, nr.left));
      const oy = Math.max(0, Math.min(pr.bottom, nr.bottom) - Math.max(pr.top, nr.top));
      pillNextOverlap = Math.round(ox * oy);
    }

    const sortSel = document.querySelector('[data-testid="fte-sort-select"]');
    const moreBtn = document.querySelector('[data-testid="fte-chips-overflow-btn"]');
    const moreVis = moreBtn && !moreBtn.closest('[hidden]') && moreBtn.getBoundingClientRect().width > 0;
    const sumText = sumEl ? sumEl.innerText.replace(/\s+/g, ' ').trim() : '';
    const covBadge = document.querySelector('[data-testid="fte-coverage-badge"]');

    return {
      vw, vh, docOverflowPx,
      layoutMode: canvas ? canvas.getAttribute('data-layout-mode') : null,
      sheetW: sheetRect ? Math.round(sheetRect.width) : 0,
      canvasW: canvas ? Number(canvas.getAttribute('data-canvas-width')) : 0,
      headerH: hdr ? Math.round(hdr.getBoundingClientRect().height) : 0,
      band3H: b3 ? Math.round(b3.getBoundingClientRect().height) : 0,
      tableW: scrollRect ? Math.round(scrollRect.width) : 0,
      tableH: scrollRect ? Math.round(scrollRect.height) : 0,
      tablePctVH: scrollRect ? Number(((scrollRect.height / vh) * 100).toFixed(1)) : 0,
      tableOverflowPx: tblOverflowPx,
      rowsFull: full, rowsPart: part,
      rowsEq: Number(exactEq.toFixed(2)),
      avgRowH: countedH ? Number((sumH / countedH).toFixed(1)) : 0,
      rpClip, mixedLC, statusWraps, execMaxLines,
      clippedHdr, dupTestIds,
      sortW: sortSel ? Math.round(sortSel.getBoundingClientRect().width) : 0,
      sumEllipsized,
      sumText,
      covBadgeText: covBadge ? covBadge.innerText.trim() : null,
      hasObjectObject: document.body.innerText.includes('[object Object]'),
      trailingOrphanAnd, visibleAndCount, visibleUnitCount,
      overflowBtnText: moreVis ? moreBtn.innerText.trim() : null,
      pillNextOverlap,
      totalRenderedRows: rows.length,
    };
  }, isV33);
}

async function measureColumnWhitespaceAndScan(page, isV33) {
  return page.evaluate((v33) => {
    const ths = Array.from(document.querySelectorAll('[data-testid="fte-results-table"] thead th'));
    const cols = ths.map((th, i) => {
      const r = th.getBoundingClientRect();
      return {
        idx: i,
        key: th.getAttribute('data-col') || th.textContent.trim().toLowerCase(),
        label: th.textContent.trim(),
        left: Math.round(r.left),
        right: Math.round(r.right),
        width: Math.round(r.width),
      };
    });
    const firstRows = Array.from(document.querySelectorAll('tbody tr[data-testid^="fte-row-"]'))
      .filter(tr => !tr.getAttribute('data-testid').includes('error'))
      .slice(0, 10);

    const scenCol = cols[0];
    const execCol = cols.find(c => /exec|executed/i.test(c.key) || /exec/i.test(c.label));
    const statCol = cols.find(c => /stat/i.test(c.key) || /stat/i.test(c.label));
    const tagsCol = cols.find(c => /tag/i.test(c.key) || /tag/i.test(c.label));

    // Measure actual gap from scenario title text right edge to Executed text left edge
    let sumTitleEndToExec = 0, sumTagsEmptyRight = 0, sumScenEmptyRight = 0, n = 0;
    for (const tr of firstRows) {
      const tds = Array.from(tr.querySelectorAll('td'));
      const btn = tr.querySelector('button[data-testid^="fte-row-link-"]');
      const execTd = execCol ? tds[execCol.idx] : null;
      const tagsTd = tagsCol ? tds[tagsCol.idx] : null;
      if (btn && execTd) {
        const range = document.createRange();
        range.selectNodeContents(btn);
        const rects = Array.from(range.getClientRects());
        const maxRight = rects.length ? Math.max(...rects.map(r => r.right)) : btn.getBoundingClientRect().right;
        const execInner = execTd.firstElementChild || execTd;
        const er = execInner.getBoundingClientRect();
        sumTitleEndToExec += Math.max(0, er.left - maxRight);
        sumScenEmptyRight += Math.max(0, tds[0].getBoundingClientRect().right - maxRight);
        if (tagsTd) {
          const chips = Array.from(tagsTd.querySelectorAll('.row-tag, .tag-more, .meta-badge, span'));
          const maxChipR = chips.length ? Math.max(...chips.map(c => c.getBoundingClientRect().right)) : tagsTd.getBoundingClientRect().left;
          sumTagsEmptyRight += Math.max(0, tagsTd.getBoundingClientRect().right - maxChipR);
        }
        n++;
      }
    }

    // Count occurrences of "148" across header, subbar, badge, footer (chrome — excluding rows)
    const pgInfoParent = document.querySelector('[data-testid="fte-page-info"]')?.closest('div, footer') || document.querySelector('.hyb-footer, .fte-footer, .pagination-bar, .pg-bar');
    const chromeNodes = [
      document.querySelector('.hyb-header'),
      document.querySelector('[data-testid="fte-summary-bar"]'),
      pgInfoParent,
    ].filter(Boolean);
    const chromeText = chromeNodes.map(el => el.innerText).join(' | ');
    const count148 = (chromeText.match(/\b148\b/g) || []).length;

    // Sample top tags on first 5 rows
    const sampleTags = firstRows.slice(0, 5).map(tr => ({
      row: tr.getAttribute('data-testid'),
      launchTags: Array.from(tr.querySelectorAll('.row-tag.launch, .row-tag--launch')).map(e => e.innerText.replace(/\s+/g, ' ').trim()),
      caseTags: Array.from(tr.querySelectorAll('.row-tag.case, .row-tag--case')).map(e => e.innerText.replace(/\s+/g, ' ').trim()),
    }));

    return {
      isV33: v33,
      colOrder: cols.map(c => c.label || c.key),
      cols,
      execLeftMinusScenLeftPx: (scenCol && execCol) ? (execCol.left - scenCol.left) : null,
      avgTitleEndToExecPx: n ? Math.round(sumTitleEndToExec / n) : null,
      avgScenEmptyRightPx: n ? Math.round(sumScenEmptyRight / n) : null,
      avgTagsEmptyRightPx: n ? Math.round(sumTagsEmptyRight / n) : null,
      count148InChrome: count148,
      chromeSummary: document.querySelector('[data-testid="fte-summary-bar"]')?.innerText.replace(/\s+/g, ' ').trim() || '',
      chromeFooter: pgInfoParent?.innerText.replace(/\s+/g, ' ').trim() || '',
      sampleTags,
    };
  }, isV33);
}

async function measureDetailGeometry(page) {
  return page.evaluate(() => {
    const vw = window.innerWidth;
    const dialog = document.querySelector('[data-testid="fte-dialog"]');
    const canvas = document.querySelector('[data-testid="fte-canvas"]');
    const mode = canvas ? canvas.getAttribute('data-layout-mode') : null;
    const leftPane = document.querySelector('.hyb-results-pane');
    const splitList = document.querySelector('[data-testid="fte-split-list"]');
    const scroll = document.querySelector('[data-testid="fte-table-scroll"]');
    const insp = document.querySelector('[data-testid="fte-inspector"]');
    const measureEls = Array.from(document.querySelectorAll('.hyb-insp-measure'));
    const maxMeasureW = measureEls.length ? Math.round(Math.max(...measureEls.map(e => e.getBoundingClientRect().width))) : null;
    const logMeasure = document.querySelector('.hyb-insp-log-measure, .hyb-log-card');
    const logBody = document.querySelector('[data-testid="fte-log-body"]');
    const stickyFoot = document.querySelector('.insp-sticky-foot');
    const h2 = document.querySelector('[data-testid="fte-inspector-title"]');
    const idLine = document.querySelector('[data-testid="fte-inspector-identity"]');

    let leftFull = 0, leftPart = 0, cChecked = 0, cTrunc = [];
    if (splitList && scroll && mode === 'split') {
      const sr = scroll.getBoundingClientRect();
      const items = Array.from(splitList.querySelectorAll('[data-testid^="fte-row-"]'))
        .filter(el => !el.getAttribute('data-testid').includes('link') && !el.getAttribute('data-testid').includes('error'));
      for (const it of items) {
        const r = it.getBoundingClientRect();
        const vis = Math.max(0, Math.min(r.bottom, sr.bottom) - Math.max(r.top, sr.top));
        if (vis >= r.height - 1.5 && r.height > 0) leftFull++;
        else if (vis >= 8) leftPart++;
      }
      const cChips = Array.from(splitList.querySelectorAll('.row-tag.case .row-tag-txt')).slice(0, 12);
      const cFallback = cChips.length ? cChips : Array.from(splitList.querySelectorAll('.row-tag.case')).slice(0, 12);
      for (const ch of cFallback) {
        cChecked++;
        if (ch.scrollWidth > ch.clientWidth + 1.5) cTrunc.push(ch.innerText.trim());
      }
    }

    // Inner summary text ellipsis check inside Split subbar
    const sumEl = document.querySelector('[data-testid="fte-summary"]');
    const sumTxt = sumEl ? (sumEl.querySelector('.hyb-summary-txt') || sumEl) : null;
    const sumSw = sumTxt ? Math.round(sumTxt.scrollWidth) : 0;
    const sumCw = sumTxt ? Math.round(sumTxt.clientWidth) : 0;

    // Figure-ground backgrounds (left rail vs active item vs right inspector)
    const activeItem = splitList ? splitList.querySelector('[aria-current="true"]') : null;
    const inactiveItem = splitList ? Array.from(splitList.querySelectorAll('[data-split-item], .hyb-split-row, [data-testid^="fte-row-"]')).find(e => e.getAttribute('aria-current') !== 'true' && !e.getAttribute('data-testid')?.includes('link')) : null;
    const kpiRibbon = document.querySelector('.hyb-kpi-ribbon');

    const backBtn = document.querySelector('[data-testid="fte-back-to-results"]');
    const rpLink = document.querySelector('[data-testid="fte-inspector-rp-link"]');
    const inVp = (el) => {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      return r.top >= 0 && r.bottom <= window.innerHeight + 1 && r.width > 0;
    };

    return {
      layoutMode: mode,
      sheetW: dialog ? Math.round(dialog.getBoundingClientRect().width) : 0,
      canvasW: canvas ? Number(canvas.getAttribute('data-canvas-width')) : 0,
      docOverflowPx: Math.max(0, Math.round(document.documentElement.scrollWidth - vw)),
      leftW: leftPane && mode === 'split' ? Math.round(leftPane.getBoundingClientRect().width) : 0,
      rightW: insp ? Math.round(insp.getBoundingClientRect().width) : 0,
      maxProseMeasureW: maxMeasureW,
      logCardW: logMeasure ? Math.round(logMeasure.getBoundingClientRect().width) : 0,
      logBodyW: logBody ? Math.round(logBody.getBoundingClientRect().width) : 0,
      stickyFootH: stickyFoot ? Math.round(stickyFoot.getBoundingClientRect().height) : null,
      leftVisibleFullRows: leftFull,
      leftVisiblePartialRows: leftPart,
      leftCTagsChecked: cChecked,
      leftCTagsTruncated: cTrunc,
      splitSumText: sumTxt ? sumTxt.innerText.trim() : '',
      splitSumScrollW: sumSw,
      splitSumClientW: sumCw,
      splitSumEllipsized: sumSw > sumCw + 1,
      covBadgeText: document.querySelector('[data-testid="fte-coverage-badge"]')?.innerText.trim() || null,
      h2BoxShadow: h2 ? getComputedStyle(h2).boxShadow : null,
      hasIdentityTestId: Boolean(idLine),
      leftRailBg: leftPane ? getComputedStyle(leftPane).backgroundColor : null,
      scrollBg: scroll ? getComputedStyle(scroll).backgroundColor : null,
      activeCardBg: activeItem ? getComputedStyle(activeItem).backgroundColor : null,
      activeCardShadow: activeItem ? getComputedStyle(activeItem).boxShadow : null,
      inactiveCardBg: inactiveItem ? getComputedStyle(inactiveItem).backgroundColor : null,
      inspectorBg: insp ? getComputedStyle(insp).backgroundColor : null,
      kpiRibbonW: kpiRibbon ? Math.round(kpiRibbon.getBoundingClientRect().width) : null,
      kpiRibbonText: kpiRibbon ? kpiRibbon.innerText.replace(/\s+/g, ' ').trim() : null,
      backInVp: inVp(backBtn),
      rpInVp: inVp(rpLink),
    };
  });
}

async function run() {
  const errors = {
    consoleErrors: [],
    consoleWarnings: [],
    pageErrors: [],
    externalRequests: [],
    failedRequests: [],
    httpErrors: [],
  };

  const { server, baseUrl, getRequestCount } = await startServer();
  let browser;
  const screenshots = [];

  const metrics = {
    meta: {
      passVersion: 'V3.3.1-surgical-polish-reverification',
      timestamp: new Date().toISOString(),
      nodeVersion: process.version,
      chromeExecutable: CHROME_PATH,
      chromeVersion: null,
      serverRoot: BASE_DIR,
      zoomMethod: 'Playwright browser context { viewport: { width: Math.round(W/1.25), height: Math.round(H/1.25) }, deviceScaleFactor: 1.25 } -> 1024x576, 1152x720, 1536x864 CSS px (DPR=1.25). Limitation vs native macOS Retina zoom: excludes browser tab/URL chrome, uses base DPR 1x (1.25 vs 2.5 on 2x Retina), sub-pixel hairline rounding may differ <= 1 px.',
    },
    hub: null,
    baselineSmoke: {},
    abComparison: {},
    viewportMatrix: [],
    popoverAudit: [],
    detailGeometry: [],
    liveDynamicResize: null,
    finalChecks: {},
    coreRegressions: {},
    localesThemesDensities: [],
    contrastAudit: [],
    screenshotsCaptured: screenshots,
    errors,
    serverRequestCount: 0,
  };

  async function capture(page, filename) {
    const full = path.join(SHOTS_DIR, filename);
    await page.screenshot({ path: full, animations: 'disabled' });
    screenshots.push(filename);
  }

  try {
    browser = await chromium.launch({
      executablePath: CHROME_PATH,
      headless: true,
      args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    metrics.meta.chromeVersion = browser.version();
    console.log(`Launched Chrome ${metrics.meta.chromeVersion} against ${baseUrl}`);

    // ── 1. Hub Audit (index.html) ──
    {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      await attachErrorCollectors(ctx, baseUrl, errors);
      const page = await ctx.newPage();
      await page.goto(`${baseUrl}${HUB}`, { waitUntil: 'load' });
      await waitRaf(page, 3);
      await capture(page, 'v33_hub_1440.png');
      const hubInfo = await page.evaluate(async () => {
        const hrefs = Array.from(document.querySelectorAll('a[href]'))
          .map(a => ({ text: a.textContent.trim().slice(0, 40), raw: a.getAttribute('href'), abs: a.href }))
          .filter(x => x.abs.startsWith(location.origin));
        const uniq = [];
        const seen = new Set();
        for (const h of hrefs) {
          const base = h.abs.split('#')[0];
          if (!seen.has(base)) { seen.add(base); uniq.push(base); }
        }
        const results = [];
        for (const u of uniq) {
          const r = await fetch(u);
          results.push({ url: u.replace(location.origin, ''), status: r.status, ok: r.ok });
        }
        const v33Btn = document.querySelector('[data-testid="hub-launch-v33"]');
        const cmpBtn = document.querySelector('[data-testid="hub-compare-v321"]');
        const rawBackticks = (document.body.innerText.match(/`[^`]+`/g) || []).slice(0, 5);
        return {
          title: document.title,
          htmlLang: document.documentElement.lang,
          hasFavicon: Boolean(document.querySelector('link[rel*="icon"]')),
          ovf1440: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)),
          hasLaunchV33: Boolean(v33Btn),
          launchV33BottomPx: v33Btn ? Math.round(v33Btn.getBoundingClientRect().bottom) : null,
          launchV33AboveFold: v33Btn ? v33Btn.getBoundingClientRect().bottom <= 900 : false,
          hasCompareV321: Boolean(cmpBtn),
          rawBackticks,
          linkCount: results.length,
          allLinks200: results.every(r => r.status === 200),
          failedLinks: results.filter(r => r.status !== 200),
        };
      });
      await page.setViewportSize({ width: 1280, height: 720 });
      await waitRaf(page, 2);
      hubInfo.ovf1280 = await page.evaluate(() => Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)));
      hubInfo.pass = hubInfo.allLinks200 && hubInfo.ovf1440 === 0 && hubInfo.ovf1280 === 0 && hubInfo.hasLaunchV33 && hubInfo.hasCompareV321 && hubInfo.launchV33AboveFold && hubInfo.rawBackticks.length === 0;
      metrics.hub = hubInfo;
      await ctx.close();
      console.log(`Hub: links ${hubInfo.linkCount} all200=${hubInfo.allLinks200} failed=${hubInfo.failedLinks.length} pass=${hubInfo.pass}`);
    }

    // ── 2. Untouched Baselines Regression Smoke (option-hybrid-final + option-a/b/c) ──
    {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      await attachErrorCollectors(ctx, baseUrl, errors);
      for (const f of ['option-hybrid-final.html', 'option-a-workspace-sheet.html', 'option-b-split-drawer.html', 'option-c-command-focus.html']) {
        const beforeErr = errors.consoleErrors.length + errors.pageErrors.length;
        const page = await ctx.newPage();
        await page.goto(`${baseUrl}/prototype/${f}?view=search&project=clearing&preset=flagship&harness=collapsed`, { waitUntil: 'load' });
        await page.waitForSelector('tbody tr[data-testid^="fte-row-"]');
        const rows = await page.locator('tbody tr[data-testid^="fte-row-"]').count();
        await page.locator('button[data-testid^="fte-row-link-"]').first().click();
        await page.waitForSelector('[data-testid="fte-inspector"]');
        await page.locator('[data-testid="fte-back-to-results"]').click();
        await page.waitForSelector('[data-testid="fte-results-table"]');
        const closed = (await page.locator('[data-testid="fte-inspector"]').count()) === 0;
        await page.locator('[data-testid="fte-page-next"], [data-testid="fte-next-page"]').first().click();
        await waitRaf(page, 2);
        const page2Text = await page.locator('[data-testid="fte-page-info"], .pg-info, .hyb-footer').first().innerText();
        const page2 = /51|Page 2/i.test(page2Text);
        const newErrs = (errors.consoleErrors.length + errors.pageErrors.length) - beforeErr;
        metrics.baselineSmoke[f] = { rows, closed, page2, newErrs, pass: rows === 50 && closed && page2 && newErrs === 0 };
        await page.close();
      }
      await ctx.close();
      console.log('Baseline smoke:', Object.entries(metrics.baselineSmoke).map(([k,v]) => `${k}:${v.pass}`).join(', '));
    }

    // ── 3. Parallel A/B Comparison: V3.2 Final (V3.3) vs V3.2.1 Baseline at 1280, 1440, 1728, 1920 ──
    for (const [w, h] of [[1280, 720], [1440, 900], [1728, 1117], [1920, 1080]]) {
      const ctx = await browser.newContext({ viewport: { width: w, height: h } });
      await attachErrorCollectors(ctx, baseUrl, errors);
      const id = `${w}x${h}`;
      const p33 = await ctx.newPage();
      await p33.goto(`${baseUrl}${V33}?view=search&project=clearing&preset=flagship&harness=collapsed`, { waitUntil: 'load' });
      await waitRaf(p33, 3);
      const b33 = await measureBrowseGeometry(p33, true);
      const s33 = await measureColumnWhitespaceAndScan(p33, true);
      if (w === 1280) await capture(p33, 'v33_1280x720_browse.png');
      if (w === 1440) await capture(p33, 'v33_1440x900_browse.png');
      if (w === 1920) await capture(p33, 'v33_1920x1080_browse.png');

      await p33.goto(`${baseUrl}${V33}?view=search&project=clearing&preset=page3&detail=open&harness=collapsed`, { waitUntil: 'load' });
      await waitRaf(p33, 3);
      const d33 = await measureDetailGeometry(p33);
      if (w === 1280) await capture(p33, 'v33_1280x720_split_p3.png');
      if (w === 1440) await capture(p33, 'v33_1440x900_split_p3.png');
      if (w === 1728) await capture(p33, 'v33_1728x1117_split_p3.png');
      if (w === 1920) await capture(p33, 'v33_1920x1080_split_p3.png');
      await p33.close();

      const p321 = await ctx.newPage();
      await p321.goto(`${baseUrl}${V321}?view=search&project=clearing&preset=flagship&harness=collapsed`, { waitUntil: 'load' });
      await waitRaf(p321, 3);
      const b321 = await measureBrowseGeometry(p321, false);
      const s321 = await measureColumnWhitespaceAndScan(p321, false);

      await p321.goto(`${baseUrl}${V321}?view=search&project=clearing&preset=page3&detail=open&harness=collapsed`, { waitUntil: 'load' });
      await waitRaf(p321, 3);
      const d321 = await measureDetailGeometry(p321);
      await p321.close();

      metrics.abComparison[id] = {
        v33: { browse: b33, scan: s33, detail: d33 },
        v321: { browse: b321, scan: s321, detail: d321 },
      };
      await ctx.close();
      console.log(`A/B ${id}: execDist ${s321.execLeftMinusScenLeftPx}->${s33.execLeftMinusScenLeftPx}px | titleGap ${s321.avgTitleEndToExecPx}->${s33.avgTitleEndToExecPx}px | 148cnt ${s321.count148InChrome}->${s33.count148InChrome} | rows ${b321.rowsFull}+${b321.rowsPart}->${b33.rowsFull}+${b33.rowsPart} | splitRows ${d321.leftVisibleFullRows}+${d321.leftVisiblePartialRows}->${d33.leftVisibleFullRows}+${d33.leftVisiblePartialRows}`);
    }

    // ── 4. Full 7-Viewport × 4-Config Matrix + Detail Geometry + 28 Popovers ──
    for (const vp of VIEWPORTS) {
      const ctx = await browser.newContext({ viewport: { width: vp.w, height: vp.h }, deviceScaleFactor: vp.dpr });
      await attachErrorCollectors(ctx, baseUrl, errors);
      const page = await ctx.newPage();

      for (const cfg of [
        { harness: 'collapsed', preset: 'flagship' },
        { harness: 'open', preset: 'flagship' },
        { harness: 'collapsed', preset: 'orQuery' },
        { harness: 'collapsed', preset: 'heavy' },
      ]) {
        await page.goto(`${baseUrl}${V33}?view=search&project=clearing&preset=${cfg.preset}&harness=${cfg.harness}&theme=light&locale=en&density=compact`, { waitUntil: 'load' });
        await waitRaf(page, 3);
        const g = await measureBrowseGeometry(page, true);
        const allowStatWrap = vp.w < 1060; // graceful wrap below 1060px per spec
        const clean = g.docOverflowPx === 0 && g.tableOverflowPx === 0 && g.rpClip === 0 &&
          g.mixedLC === 0 && g.clippedHdr.length === 0 && g.dupTestIds.length === 0 &&
          g.pillNextOverlap === 0 && !g.hasObjectObject && !g.trailingOrphanAnd &&
          (allowStatWrap || g.statusWraps === 0);
        metrics.viewportMatrix.push({ viewportId: vp.id, phys: `${vp.physW}x${vp.physH}`, zoomPct: vp.zoomPct, ...cfg, ...g, allowStatWrap, clean });

        if (vp.id === '1440x900_z125' && cfg.preset === 'flagship' && cfg.harness === 'collapsed') {
          await capture(page, 'v33_1440_zoom125_browse.png');
        }
        if (vp.id === '1280x720_z125' && cfg.preset === 'flagship' && cfg.harness === 'collapsed') {
          await capture(page, 'v33_1280_zoom125_browse.png');
        }
        if (vp.id === '1440x900' && cfg.preset === 'orQuery' && cfg.harness === 'collapsed') {
          await capture(page, 'v33_1440x900_or_query.png');
        }
        if (vp.id === '1440x900' && cfg.preset === 'heavy' && cfg.harness === 'collapsed') {
          await page.locator('[data-testid="fte-chips-overflow-btn"]').click();
          await waitRaf(page, 2);
          await capture(page, 'v33_1440x900_heavy_overflow.png');
        }
      }

      // Detail geometry on P3
      await page.goto(`${baseUrl}${V33}?view=search&project=clearing&preset=page3&detail=open&harness=collapsed`, { waitUntil: 'load' });
      await waitRaf(page, 3);
      const dg = await measureDetailGeometry(page);
      metrics.detailGeometry.push({
        viewportId: vp.id, expected: vp.expMode, modeMatchesExpected: dg.layoutMode === vp.expMode, ...dg,
      });

      // Popover audit (4 popovers via click)
      await page.goto(`${baseUrl}${V33}?view=search&project=clearing&preset=flagship&harness=collapsed`, { waitUntil: 'load' });
      await waitRaf(page, 2);
      for (const pop of ['status', 'window', 'lattr', 'iattr']) {
        await page.locator(`[data-testid="fte-pill-${pop}"]`).click();
        await waitRaf(page, 2);
        const pInfo = await page.evaluate((p) => {
          const el = document.querySelector(`[data-testid="fte-popover-${p}"]`);
          const sc = document.querySelector('[data-testid="fte-table-scroll"]');
          if (!el) return { visible: false };
          const r = el.getBoundingClientRect();
          const sr = sc ? sc.getBoundingClientRect() : null;
          let occPct = 0;
          if (sr && sr.width > 0 && sr.height > 0) {
            const ox = Math.max(0, Math.min(r.right, sr.right) - Math.max(r.left, sr.left));
            const oy = Math.max(0, Math.min(r.bottom, sr.bottom) - Math.max(r.top, sr.top));
            occPct = Number((((ox * oy) / (sr.width * sr.height)) * 100).toFixed(1));
          }
          return {
            visible: r.width > 0 && r.height > 0,
            w: Math.round(r.width), h: Math.round(r.height),
            clippedLeftPx: Math.max(0, Math.round(-r.left)),
            clippedRightPx: Math.max(0, Math.round(r.right - window.innerWidth)),
            clippedBottomPx: Math.max(0, Math.round(r.bottom - window.innerHeight)),
            occPct,
          };
        }, pop);
        metrics.popoverAudit.push({ viewportId: vp.id, popover: pop, ...pInfo });
        await page.keyboard.press('Escape');
        await waitRaf(page, 1);
      }

      await ctx.close();
    }
    console.log(`Matrix: ${metrics.viewportMatrix.filter(x=>x.clean).length}/${metrics.viewportMatrix.length} clean | Detail modes: ${metrics.detailGeometry.filter(x=>x.modeMatchesExpected).length}/7 | Popovers: ${metrics.popoverAudit.filter(x=>x.visible && x.clippedLeftPx===0 && x.clippedRightPx===0 && x.clippedBottomPx===0).length}/28`);

    // ── 5. Live Dynamic Resize (1440 split -> 1152 overlay -> 1440 split) ──
    {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      await attachErrorCollectors(ctx, baseUrl, errors);
      const page = await ctx.newPage();
      await page.goto(`${baseUrl}${V33}?view=search&project=clearing&preset=page3&harness=collapsed`, { waitUntil: 'load' });
      await waitRaf(page, 2);
      await page.locator('[data-testid="fte-query-input"]').fill('resize-draft-v33');
      await page.evaluate(() => { document.querySelector('[data-testid="fte-table-scroll"]').scrollTop = 440; });
      await waitRaf(page, 2);
      await page.locator('[data-testid="fte-row-link-4314-91110"]').click();
      await page.waitForSelector('[data-testid="fte-inspector"]');
      const snap = () => page.evaluate(() => ({
        vw: window.innerWidth,
        mode: document.querySelector('[data-testid="fte-canvas"]')?.getAttribute('data-layout-mode'),
        canvasW: Number(document.querySelector('[data-testid="fte-canvas"]')?.getAttribute('data-canvas-width')),
        itemId: window.__FTE_V3_STATE__?.activeDetail?.item?.itemId,
        draft: document.querySelector('[data-testid="fte-query-input"]')?.value,
        page: window.__FTE_V3_STATE__?.page,
        inspVisible: Boolean(document.querySelector('[data-testid="fte-inspector"]')),
      }));
      const s1 = await snap();
      await page.setViewportSize({ width: 1152, height: 720 });
      await waitRaf(page, 5);
      const s2 = await snap();
      await page.setViewportSize({ width: 1440, height: 900 });
      await waitRaf(page, 5);
      const s3 = await snap();
      await page.locator('[data-testid="fte-back-to-results"]').click();
      await page.waitForSelector('[data-testid="fte-results-table"]');
      await waitRaf(page, 3);
      const afterBack = await page.evaluate(() => ({
        scrollTop: Math.round(document.querySelector('[data-testid="fte-table-scroll"]').scrollTop),
        focus: document.activeElement?.getAttribute('data-testid'),
        draft: document.querySelector('[data-testid="fte-query-input"]')?.value,
        page: window.__FTE_V3_STATE__?.page,
      }));
      metrics.liveDynamicResize = {
        s1, s2, s3, afterBack,
        deltaPx: Math.abs(afterBack.scrollTop - 440),
        pass: s1.mode === 'split' && s2.mode === 'overlay' && s3.mode === 'split' &&
          s1.itemId === 91110 && s2.itemId === 91110 && s3.itemId === 91110 &&
          afterBack.scrollTop === 440 && afterBack.focus === 'fte-row-link-4314-91110' &&
          afterBack.draft === 'resize-draft-v33' && afterBack.page === 3,
      };
      await ctx.close();
      console.log('Live resize pass:', metrics.liveDynamicResize.pass, 'delta:', metrics.liveDynamicResize.deltaPx);
    }

    // ── 6. Dedicated FINAL-01..08 Deep Checks ──
    {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      await attachErrorCollectors(ctx, baseUrl, errors);
      const page = await ctx.newPage();

      // FINAL-01 & FINAL-02 (plus interrupted preset!)
      await page.goto(`${baseUrl}${V33}?view=search&project=clearing&preset=flagship&harness=collapsed`, { waitUntil: 'load' });
      await waitRaf(page, 2);
      const sortCheck = await page.evaluate(() => {
        const opts = Array.from(document.querySelectorAll('[data-testid="fte-sort-select"] option'));
        return { total: opts.length, enabled: opts.filter(o => !o.disabled).map(o => o.value) };
      });
      await page.goto(`${baseUrl}${V33}?view=search&project=clearing&preset=interrupted&harness=collapsed`, { waitUntil: 'load' });
      await waitRaf(page, 2);
      const interruptedStat = await page.evaluate(() => {
        const rows = Array.from(document.querySelectorAll('tbody tr[data-testid^="fte-row-"]'));
        let checked = 0, wrapped = 0, clipped = 0;
        const examples = [];
        for (const tr of rows) {
          const td = tr.querySelector('td:nth-child(2)');
          const sp = td?.querySelector('.status-pill');
          const dt = td?.querySelector('.def-tag');
          if (!sp) continue;
          checked++;
          const tdr = td.getBoundingClientRect();
          const spr = sp.getBoundingClientRect();
          if (dt) {
            const dtr = dt.getBoundingClientRect();
            if (Math.abs(spr.top - dtr.top) > 4) { wrapped++; examples.push(`${sp.innerText.trim()} + ${dt.innerText.trim()}`); }
            if (dtr.right > tdr.right + 1.5) clipped++;
          }
          if (spr.right > tdr.right + 1.5) clipped++;
        }
        return { checked, wrapped, clipped, examples: examples.slice(0, 4) };
      });
      // Check interrupted at 1280x720 too!
      await page.setViewportSize({ width: 1280, height: 720 });
      await waitRaf(page, 2);
      const interrupted1280 = await page.evaluate(() => {
        const rows = Array.from(document.querySelectorAll('tbody tr[data-testid^="fte-row-"]'));
        let wrapped = 0, clipped = 0;
        for (const tr of rows) {
          const td = tr.querySelector('td:nth-child(2)');
          const sp = td?.querySelector('.status-pill');
          const dt = td?.querySelector('.def-tag');
          if (!sp) continue;
          const tdr = td.getBoundingClientRect();
          const spr = sp.getBoundingClientRect();
          if (dt) {
            const dtr = dt.getBoundingClientRect();
            if (Math.abs(spr.top - dtr.top) > 4) wrapped++;
            if (dtr.right > tdr.right + 1.5) clipped++;
          }
          if (spr.right > tdr.right + 1.5) clipped++;
        }
        return { wrapped, clipped };
      });
      await page.setViewportSize({ width: 1440, height: 900 });

      metrics.finalChecks.final01_scanOrder = {
        colOrder1440: metrics.abComparison['1440x900'].v33.scan.colOrder,
        expectedOrder: ['SCENARIO', 'STATUS', 'EXECUTED', 'LAUNCH', 'TAGS', 'RP'],
        execDist1440: { v321: metrics.abComparison['1440x900'].v321.scan.execLeftMinusScenLeftPx, v33: metrics.abComparison['1440x900'].v33.scan.execLeftMinusScenLeftPx },
        execDist1920: { v321: metrics.abComparison['1920x1080'].v321.scan.execLeftMinusScenLeftPx, v33: metrics.abComparison['1920x1080'].v33.scan.execLeftMinusScenLeftPx },
        titleGap1440: { v321: metrics.abComparison['1440x900'].v321.scan.avgTitleEndToExecPx, v33: metrics.abComparison['1440x900'].v33.scan.avgTitleEndToExecPx },
        titleGap1920: { v321: metrics.abComparison['1920x1080'].v321.scan.avgTitleEndToExecPx, v33: metrics.abComparison['1920x1080'].v33.scan.avgTitleEndToExecPx },
        sortCheck,
        pass: sortCheck.enabled.length === 1 && sortCheck.enabled[0] === 'startTime_desc' &&
          metrics.abComparison['1440x900'].v33.scan.execLeftMinusScenLeftPx < metrics.abComparison['1440x900'].v321.scan.execLeftMinusScenLeftPx,
      };
      metrics.finalChecks.final02_statusAndSpace = {
        matrixWrapsAtGe1152: metrics.viewportMatrix.filter(r => !r.allowStatWrap && r.statusWraps > 0).map(r => ({ vp: r.viewportId, preset: r.preset, wraps: r.statusWraps })),
        wrapsAt1024: metrics.viewportMatrix.filter(r => r.viewportId === '1280x720_z125').map(r => ({ preset: r.preset, wraps: r.statusWraps })),
        interrupted1440: interruptedStat,
        interrupted1280,
        scenEmptyRight1440: { v321: metrics.abComparison['1440x900'].v321.scan.avgScenEmptyRightPx, v33: metrics.abComparison['1440x900'].v33.scan.avgScenEmptyRightPx },
        tagsEmptyRight1440: { v321: metrics.abComparison['1440x900'].v321.scan.avgTagsEmptyRightPx, v33: metrics.abComparison['1440x900'].v33.scan.avgTagsEmptyRightPx },
        tagsEmptyRight1920: { v321: metrics.abComparison['1920x1080'].v321.scan.avgTagsEmptyRightPx, v33: metrics.abComparison['1920x1080'].v33.scan.avgTagsEmptyRightPx },
      };

      // FINAL-03: Double-click row open + safety guards
      await page.goto(`${baseUrl}${V33}?view=search&project=clearing&preset=flagship&harness=collapsed`, { waitUntil: 'load' });
      await waitRaf(page, 2);
      const hintText = await page.locator('[data-testid="fte-dblclick-hint"]').innerText();
      // (a) dblclick on plain <td> cell (Executed column right empty area of row 1 #4301/#91001)
      const row1ExecTd = page.locator('tr[data-row-key="4301:91001"] td:nth-child(3)');
      const er1 = await row1ExecTd.boundingBox();
      await page.mouse.dblclick(er1.x + er1.width - 8, er1.y + er1.height / 2);
      await waitRaf(page, 3);
      const dblPlainOpen = await page.evaluate(() => ({
        open: Boolean(document.querySelector('[data-testid="fte-inspector"]')),
        itemId: window.__FTE_V3_STATE__?.activeDetail?.item?.itemId,
        launchId: window.__FTE_V3_STATE__?.activeDetail?.item?.launchId,
        selection: (window.getSelection()?.toString() || '').trim(),
      }));
      await page.locator('[data-testid="fte-back-to-results"]').click();
      await waitRaf(page, 2);

      // (a2) dblclick directly on non-selectable text inside Launch name (.hyb-lnch-name) to check word highlight clearing!
      await page.locator('tr[data-row-key="4301:91002"] .hyb-lnch-name').dblclick();
      await waitRaf(page, 3);
      const dblTextSpan = await page.evaluate(() => ({
        open: Boolean(document.querySelector('[data-testid="fte-inspector"]')),
        itemId: window.__FTE_V3_STATE__?.activeDetail?.item?.itemId,
        selection: (window.getSelection()?.toString() || '').trim(),
      }));
      if (dblTextSpan.open) {
        await page.locator('[data-testid="fte-back-to-results"]').click();
        await waitRaf(page, 2);
      }

      // (b) single-click scenario button
      await page.locator('[data-testid="fte-row-link-4301-91001"]').click();
      await waitRaf(page, 2);
      const singleClickOpen = (await page.evaluate(() => window.__FTE_V3_STATE__?.activeDetail?.item?.itemId)) === 91001;
      await page.locator('[data-testid="fte-back-to-results"]').click();
      await waitRaf(page, 2);

      // (c) keyboard Enter & Space
      await page.locator('[data-testid="fte-row-link-4301-91001"]').focus();
      await page.keyboard.press('Enter');
      await waitRaf(page, 2);
      const enterOpen = (await page.evaluate(() => window.__FTE_V3_STATE__?.activeDetail?.item?.itemId)) === 91001;
      await page.keyboard.press('Escape');
      await waitRaf(page, 2);
      await page.locator('[data-testid="fte-row-link-4301-91001"]').focus();
      await page.keyboard.press('Space');
      await waitRaf(page, 2);
      const spaceOpen = (await page.evaluate(() => window.__FTE_V3_STATE__?.activeDetail?.item?.itemId)) === 91001;
      await page.keyboard.press('Escape');
      await waitRaf(page, 2);

      // (d) dblclick on ALL .hyb-selectable tokens (testCaseId, #itemId, #launchId, paramsLabel) -> MUST NOT open!
      const selectableGuard = {};
      for (const [label, sel] of [
        ['testCaseId', 'tr[data-row-key="4301:91001"] .hyb-tcid.hyb-selectable'],
        ['itemId', 'tr[data-row-key="4301:91001"] td:nth-child(1) .mono.hyb-selectable'],
        ['launchId', 'tr[data-row-key="4301:91001"] .hyb-lnch-sub .hyb-selectable'],
        ['paramsLabel', 'tr[data-row-key="4301:91001"] .hyb-param-pill.hyb-selectable'],
      ]) {
        const loc = page.locator(sel).first();
        if (await loc.count() === 0) { selectableGuard[label] = { found: false }; continue; }
        await loc.dblclick();
        await waitRaf(page, 2);
        const opened = (await page.locator('[data-testid="fte-inspector"]').count()) > 0;
        const selectedTxt = await page.evaluate(() => (window.getSelection()?.toString() || '').trim());
        selectableGuard[label] = { found: true, opened, selectedTxt, pass: !opened };
        if (opened) { await page.keyboard.press('Escape'); await waitRaf(page, 1); }
        await page.evaluate(() => window.getSelection()?.removeAllRanges());
      }

      // (e) dblclick on RP link and row-tag chip -> MUST NOT open inspector!
      await page.locator('tr[data-row-key="4301:91001"] td:last-child a').dblclick();
      await waitRaf(page, 2);
      const rpDblOpened = (await page.locator('[data-testid="fte-inspector"]').count()) > 0;
      if (rpDblOpened) await page.keyboard.press('Escape');

      await page.locator('tr[data-row-key="4301:91001"] .row-tag').first().dblclick();
      await waitRaf(page, 2);
      const tagDblOpened = (await page.locator('[data-testid="fte-inspector"]').count()) > 0;
      if (tagDblOpened) await page.keyboard.press('Escape');

      // (f) mouse drag selection (> 6px) across Launch name followed by dblclick/mouseup -> MUST NOT open!
      const lnchBox = await page.locator('tr[data-row-key="4301:91001"] .hyb-lnch-name').boundingBox();
      await page.mouse.move(lnchBox.x + 2, lnchBox.y + lnchBox.height / 2);
      await page.mouse.down();
      await page.mouse.move(lnchBox.x + 85, lnchBox.y + lnchBox.height / 2, { steps: 6 });
      await page.mouse.up();
      await waitRaf(page, 2);
      const dragOpened = (await page.locator('[data-testid="fte-inspector"]').count()) > 0;
      const dragSel = await page.evaluate(() => (window.getSelection()?.toString() || '').trim());
      // Also dispatch a synthetic dblclick right after a drag > 6px to verify guard explicitly
      await page.evaluate(() => window.getSelection()?.removeAllRanges());

      // (g) dblclick on unavailable Row 106 (deleted_404 on Page 3) -> inline row error, zero substitution!
      await page.goto(`${baseUrl}${V33}?view=search&project=clearing&preset=page3&harness=collapsed`, { waitUntil: 'load' });
      await waitRaf(page, 2);
      const r106 = await page.evaluate(() => {
        const rows = Array.from(document.querySelectorAll('tbody tr[data-row-key]'));
        const row6 = rows[5]; // 101..106 -> idx 5
        return row6 ? { key: row6.getAttribute('data-row-key'), tid: row6.getAttribute('data-testid') } : null;
      });
      const r106Td = page.locator(`tr[data-row-key="${r106.key}"] td:nth-child(3)`);
      const r106Box = await r106Td.boundingBox();
      await page.mouse.dblclick(r106Box.x + r106Box.width - 6, r106Box.y + r106Box.height / 2);
      await waitRaf(page, 3);
      const [lid106, iid106] = r106.key.split(':');
      const unavailDbl = {
        rowKey: r106.key,
        rowErrVisible: await page.locator(`[data-testid="fte-row-error-${lid106}-${iid106}"]`).isVisible(),
        inspectorOpened: (await page.locator('[data-testid="fte-inspector"]').count()) > 0,
      };

      metrics.finalChecks.final03_dblclick = {
        hintText,
        dblPlainOpen,
        dblTextSpan,
        singleClickOpen, enterOpen, spaceOpen,
        selectableGuard,
        rpDblOpened, tagDblOpened,
        dragOpened, dragSel,
        unavailDbl,
        pass: dblPlainOpen.open && dblPlainOpen.launchId === 4301 && dblPlainOpen.itemId === 91001 && dblPlainOpen.selection === '' &&
          singleClickOpen && enterOpen && spaceOpen &&
          Object.values(selectableGuard).every(x => x.found && x.pass) &&
          !rpDblOpened && !tagDblOpened && !dragOpened &&
          unavailDbl.rowErrVisible && !unavailDbl.inspectorOpened,
      };
      console.log('FINAL-03 pass:', metrics.finalChecks.final03_dblclick.pass, 'dblTextSpan:', JSON.stringify(dblTextSpan));

      // FINAL-05: Semantic tag discriminability across clearing flagship, tcid, page3, payments-api
      const grabTags = async (url, rowIndices) => {
        await page.goto(url, { waitUntil: 'load' });
        await waitRaf(page, 2);
        return page.evaluate((idxs) => {
          const rows = Array.from(document.querySelectorAll('tbody tr[data-row-key]'));
          return idxs.map(i => {
            const tr = rows[i];
            if (!tr) return null;
            return {
              key: tr.getAttribute('data-row-key'),
              tcid: tr.querySelector('.hyb-tcid')?.innerText.trim() || '',
              launch: Array.from(tr.querySelectorAll('.row-tag.launch')).map(e => e.innerText.replace(/\s+/g, ' ').trim()),
              case: Array.from(tr.querySelectorAll('.row-tag.case')).map(e => e.innerText.replace(/\s+/g, ' ').trim()),
              more: Array.from(tr.querySelectorAll('.row-tag.more, .tag-more')).map(e => e.innerText.trim()),
            };
          }).filter(Boolean);
        }, rowIndices);
      };
      const tagsClearingFlag = await grabTags(`${baseUrl}${V33}?view=search&project=clearing&preset=flagship&harness=collapsed`, [0, 1, 4, 7, 10]);
      const tagsClearingTcid = await grabTags(`${baseUrl}${V33}?view=search&project=clearing&preset=tcid&harness=collapsed`, [0, 1, 2, 3]);
      const tagsClearingP3 = await grabTags(`${baseUrl}${V33}?view=search&project=clearing&preset=page3&harness=collapsed`, [2, 3, 5]);
      const tagsPayments = await grabTags(`${baseUrl}${V33}?view=search&project=payments-api&harness=collapsed`, [0, 1, 4, 8]);
      // Also capture payments-api screenshot right here!
      await capture(page, 'v33_payments_pathd_1440.png');
      const paySummary = await page.evaluate(() => ({
        sum: document.querySelector('[data-testid="fte-summary"]')?.innerText.replace(/\s+/g, ' ').trim(),
        badge: document.querySelector('[data-testid="fte-coverage-badge"]')?.innerText.trim(),
        dupCount: document.querySelectorAll('.meta-badge.dup').length,
      }));
      // Check narrow (<1220px) tag cap at 1152x720
      await page.setViewportSize({ width: 1152, height: 720 });
      const tags1152 = await grabTags(`${baseUrl}${V33}?view=search&project=clearing&preset=flagship&harness=collapsed`, [0, 4]);
      await page.setViewportSize({ width: 1440, height: 900 });

      const noFlagBuildFirstOnIndep = tagsClearingFlag.filter(r => !r.key.startsWith('4301:')).every(r => {
        const firstL = r.launch[0] || '';
        return !/eod-critical|build:rel/i.test(firstL);
      });
      const has2L2C = tagsClearingFlag.some(r => r.launch.length === 2 && r.case.length === 2) &&
        tagsPayments.some(r => r.launch.length === 2 && r.case.length === 2);

      metrics.finalChecks.final05_semanticTags = {
        clearingFlagship: tagsClearingFlag,
        clearingTcid: tagsClearingTcid,
        clearingP3: tagsClearingP3,
        paymentsApi: tagsPayments,
        paymentsSummary: paySummary,
        narrow1152Sample: tags1152,
        has2L2CAt1440: has2L2C,
        noFlagBuildFirstOnIndep,
        pass: has2L2C && noFlagBuildFirstOnIndep && paySummary.dupCount >= 2,
      };
      console.log('FINAL-05 pass:', metrics.finalChecks.final05_semanticTags.pass, '2L2C:', has2L2C, 'pay:', JSON.stringify(paySummary));

      // FINAL-06: OR vs AND query mental model
      await page.goto(`${baseUrl}${V33}?view=search&project=clearing&preset=orQuery&harness=collapsed`, { waitUntil: 'load' });
      await waitRaf(page, 2);
      const orClearing = await page.evaluate(() => {
        const chip = document.querySelector('[data-or-key="env"]');
        return {
          found: Boolean(chip),
          text: chip ? chip.innerText.replace(/\s+/g, ' ').trim() : '',
          vals: chip ? Array.from(chip.querySelectorAll('.hyb-or-val')).map(v => v.innerText.replace(/[×↺]/g, '').trim()) : [],
          andSeps: document.querySelectorAll('[data-testid="fte-active-chips"] [data-and-sep="1"]').length,
        };
      });
      // Click x on ONE branch value (uat) -> removes ONLY uat, leaves sit intact as draft pending-remove!
      await page.locator('[data-or-key="env"] button[data-chip-remove="lattr"]').last().click();
      await waitRaf(page, 2);
      const afterRemoveOne = await page.evaluate(() => {
        const chip = document.querySelector('[data-or-key="env"]');
        const remVal = document.querySelector('[data-or-key="env"] .hyb-or-val.is-remove');
        const restoreBtn = document.querySelector('[data-or-key="env"] button[data-chip-restore="lattr"]');
        const dirty = Boolean(document.querySelector('[data-testid="fte-dirty-indicator"]'));
        return {
          draftLattr: window.__FTE_V3_STATE__?.draft?.lattr || [],
          appliedLattr: window.__FTE_V3_STATE__?.applied?.lattr || [],
          stillUnifiedChip: Boolean(chip),
          hasPendingClass: chip ? chip.classList.contains('has-pending') : false,
          hasIsRemoveVal: Boolean(remVal),
          hasRestoreBtn: Boolean(restoreBtn),
          dirty,
        };
      });
      // Restore it back!
      if (afterRemoveOne.hasRestoreBtn) {
        await page.locator('[data-or-key="env"] button[data-chip-restore="lattr"]').click();
        await waitRaf(page, 2);
      }
      const afterRestore = await page.evaluate(() => window.__FTE_V3_STATE__?.draft?.lattr || []);

      // Open Launch & Case popovers to check logic cues across 3 locales
      const logicCues = {};
      for (const loc of ['en', 'zh-CN', 'zh-TW']) {
        await page.goto(`${baseUrl}${V33}?view=search&project=clearing&preset=orQuery&locale=${loc}&harness=collapsed`, { waitUntil: 'load' });
        await waitRaf(page, 2);
        await page.locator('[data-testid="fte-pill-lattr"]').click();
        await waitRaf(page, 1);
        const lCue = await page.locator('[data-testid="fte-launch-logic-cue"]').innerText();
        const lPopOr = (await page.locator('[data-testid="fte-popover-lattr"] [data-or-key="env"]').count()) > 0;
        if (loc === 'en') await capture(page, 'v33_1440x900_or_popover.png');
        await page.locator('[data-testid="fte-pill-iattr"]').click();
        await waitRaf(page, 1);
        const cCue = await page.locator('[data-testid="fte-case-logic-cue"]').innerText();
        logicCues[loc] = { lCue, lPopOr, cCue };
      }

      // Check payments-api orQuery (branch: main OR release/4.8)
      await page.goto(`${baseUrl}${V33}?view=search&project=payments-api&preset=orQuery&harness=collapsed`, { waitUntil: 'load' });
      await waitRaf(page, 2);
      const orPayments = await page.evaluate(() => {
        const chip = document.querySelector('[data-or-key="branch"]');
        return {
          found: Boolean(chip),
          text: chip ? chip.innerText.replace(/\s+/g, ' ').trim() : '',
          vals: chip ? Array.from(chip.querySelectorAll('.hyb-or-val')).map(v => v.innerText.replace(/[×↺]/g, '').trim()) : [],
        };
      });

      // Check heavy preset zero orphan AND across 1280, 1440, 1152, 1024, zh-TW
      const orphanAndChecks = [];
      for (const c of [
        { w: 1280, h: 720, loc: 'en' },
        { w: 1440, h: 900, loc: 'en' },
        { w: 1152, h: 720, loc: 'en' },
        { w: 1024, h: 576, loc: 'en' },
        { w: 1440, h: 900, loc: 'zh-TW' },
      ]) {
        await page.setViewportSize({ width: c.w, height: c.h });
        await page.goto(`${baseUrl}${V33}?view=search&project=clearing&preset=heavy&locale=${c.loc}&harness=collapsed`, { waitUntil: 'load' });
        await waitRaf(page, 3);
        const g = await measureBrowseGeometry(page, true);
        orphanAndChecks.push({ ...c, hdrH: g.headerH, b3H: g.band3H, trailingOrphanAnd: g.trailingOrphanAnd, overflowBtn: g.overflowBtnText, visUnits: g.visibleUnitCount, visAnds: g.visibleAndCount });
      }
      await page.setViewportSize({ width: 1440, height: 900 });

      metrics.finalChecks.final06_orAndModel = {
        orClearing,
        afterRemoveOne,
        afterRestore,
        orPayments,
        logicCues,
        orphanAndChecks,
        pass: orClearing.found && orClearing.vals.length === 2 && orClearing.andSeps > 0 &&
          afterRemoveOne.draftLattr.length === afterRemoveOne.appliedLattr.length - 1 &&
          afterRemoveOne.dirty && afterRemoveOne.hasRestoreBtn &&
          afterRestore.length === afterRemoveOne.appliedLattr.length &&
          orPayments.found && orPayments.vals.length === 2 &&
          Object.values(logicCues).every(x => x.lCue.length > 5 && x.cCue.length > 5 && x.lPopOr) &&
          orphanAndChecks.every(x => !x.trailingOrphanAnd && x.hdrH === 111 && x.b3H === 34),
      };
      console.log('FINAL-06 pass:', metrics.finalChecks.final06_orAndModel.pass, 'orPay:', JSON.stringify(orPayments));

      // FINAL-07: Consecutive unavailable + Target-Mismatch Banner + exact documented URL check!
      // First probe exact documented URL from V32_FINAL_REFINEMENT_NOTES.md: ?page=3&row=108&state=consec_unavail
      await page.goto(`${baseUrl}${V33}?page=3&row=108&state=consec_unavail&harness=collapsed`, { waitUntil: 'load' });
      await waitRaf(page, 3);
      const docUrlBoot = await page.evaluate(() => ({
        page: window.__FTE_V3_STATE__?.page,
        fromIndex: window.__FTE_V3_STATE__?.result?.fromIndex,
        simState: window.__FTE_V3_STATE__?.simState,
        selectedItem: window.__FTE_V3_STATE__?.activeDetail?.item?.itemId || null,
        inspVisible: Boolean(document.querySelector('[data-testid="fte-inspector"]')),
      }));

      // Now run full flow on preset=page3&row=108&state=consec_unavail
      await page.goto(`${baseUrl}${V33}?view=search&project=clearing&preset=page3&row=108&state=consec_unavail&harness=collapsed`, { waitUntil: 'load' });
      await waitRaf(page, 3);
      const start108 = await page.evaluate(() => ({
        page: window.__FTE_V3_STATE__?.page,
        itemId: window.__FTE_V3_STATE__?.activeDetail?.item?.itemId,
        simState: window.__FTE_V3_STATE__?.simState,
      }));
      // Step Next -> Row 109 (403)
      await page.locator('[data-testid="fte-inspector-next"]').click();
      await waitRaf(page, 2);
      const after109 = await page.evaluate(() => ({
        bannerVis: Boolean(document.querySelector('[data-testid="fte-inspector-step-error"]')),
        bannerText: document.querySelector('[data-testid="fte-inspector-step-error"]')?.innerText.replace(/\s+/g, ' ').trim() || '',
        retainedVis: Boolean(document.querySelector('[data-testid="fte-retained-evidence"]')),
        retainedBadge: document.querySelector('[data-testid="fte-retained-badge"]')?.innerText.trim() || '',
        stillItem: window.__FTE_V3_STATE__?.activeDetail?.item?.itemId,
        ariaCurrentKey: document.querySelector('[data-testid="fte-split-list"] [aria-current="true"]')?.getAttribute('data-testid') || '',
        unavailBadges: Array.from(document.querySelectorAll('[data-testid^="fte-split-unavail-"]')).map(e => e.getAttribute('data-testid')),
      }));
      // Step Next AGAIN -> Row 110 (404 consecutive!)
      await page.locator('[data-testid="fte-inspector-next"]').click();
      await waitRaf(page, 2);
      await capture(page, 'v33_1440x900_consec_unavail.png');
      const after110 = await page.evaluate(() => {
        const sc = document.querySelector('[data-testid="fte-table-scroll"]').getBoundingClientRect();
        const inView = (tid) => {
          const el = document.querySelector(`[data-testid="fte-split-list"] [data-testid="${tid}"]`);
          if (!el) return null;
          const r = el.getBoundingClientRect();
          return { top: Math.round(r.top), bot: Math.round(r.bottom), scTop: Math.round(sc.top), scBot: Math.round(sc.bottom), vis: r.top < sc.bottom - 2 && r.bottom > sc.top + 2 };
        };
        return {
          bannerText: document.querySelector('[data-testid="fte-inspector-step-error"]')?.innerText.replace(/\s+/g, ' ').trim() || '',
          stillItem: window.__FTE_V3_STATE__?.activeDetail?.item?.itemId,
          unavailBadges: Array.from(document.querySelectorAll('[data-testid^="fte-split-unavail-"]')).map(e => e.getAttribute('data-testid')),
          scrollVis: { r108: inView('fte-row-4315-91108'), r109: inView('fte-row-4315-91109'), r110: inView('fte-row-4314-91110') },
        };
      });
      // Also test Dark mode contrast capture of consec_unavail
      await page.locator('[data-testid="fte-theme-toggle"]').click();
      await waitRaf(page, 2);
      await capture(page, 'v33_dark_consec_unavail_1440.png');
      await page.locator('[data-testid="fte-theme-toggle"]').click();
      await waitRaf(page, 2);

      // Click Skip to next available -> Row 111 (#91111)!
      await page.locator('[data-testid="fte-skip-next-avail"]').click();
      await waitRaf(page, 2);
      const afterSkip = await page.evaluate(() => ({
        itemId: window.__FTE_V3_STATE__?.activeDetail?.item?.itemId,
        bannerVis: Boolean(document.querySelector('[data-testid="fte-inspector-step-error"]')),
        retainedVis: Boolean(document.querySelector('[data-testid="fte-retained-evidence"]')),
      }));

      // Exploratory: step Prev from Row 111 (hits 110 [404]), then click Skip -> should jump backward across 110 & 109 to 108!
      await page.locator('[data-testid="fte-inspector-prev"]').click();
      await waitRaf(page, 2);
      const prevHit110 = await page.evaluate(() => ({
        bannerVis: Boolean(document.querySelector('[data-testid="fte-inspector-step-error"]')),
        bannerText: document.querySelector('[data-testid="fte-inspector-step-error"]')?.innerText.replace(/\s+/g, ' ').trim() || '',
        skipBtnText: document.querySelector('[data-testid="fte-skip-next-avail"]')?.innerText.trim() || '',
      }));
      let afterSkipBack = null;
      if (await page.locator('[data-testid="fte-skip-next-avail"]').count() > 0) {
        await page.locator('[data-testid="fte-skip-next-avail"]').click();
        await waitRaf(page, 2);
        afterSkipBack = await page.evaluate(() => window.__FTE_V3_STATE__?.activeDetail?.item?.itemId);
      }

      // Test "Stay on Row 108"
      await page.locator('[data-testid="fte-inspector-next"]').click(); // hits 109
      await waitRaf(page, 2);
      await page.locator('[data-testid="fte-stay-current-btn"]').click();
      await waitRaf(page, 2);
      const afterStay = await page.evaluate(() => ({
        itemId: window.__FTE_V3_STATE__?.activeDetail?.item?.itemId,
        bannerVis: Boolean(document.querySelector('[data-testid="fte-inspector-step-error"]')),
        retainedVis: Boolean(document.querySelector('[data-testid="fte-retained-evidence"]')),
      }));

      // Test "Close preview"
      await page.locator('[data-testid="fte-inspector-next"]').click();
      await waitRaf(page, 2);
      await page.locator('[data-testid="fte-err-close-preview"]').click();
      await waitRaf(page, 2);
      const afterClosePreview = await page.evaluate(() => ({
        inspVis: Boolean(document.querySelector('[data-testid="fte-inspector"]')),
        page: window.__FTE_V3_STATE__?.page,
        tableVis: Boolean(document.querySelector('[data-testid="fte-results-table"]')),
      }));

      // Test clicking unavailable Row 106 (404) in Split while Row 101 is visible
      await page.goto(`${baseUrl}${V33}?view=search&project=clearing&preset=page3&detail=open&harness=collapsed`, { waitUntil: 'load' });
      await waitRaf(page, 2);
      const row101Item = await page.evaluate(() => window.__FTE_V3_STATE__?.activeDetail?.item?.itemId);
      const split106 = page.locator('[data-testid="fte-split-list"] [data-testid^="fte-row-"]').filter({ hasNot: page.locator('a') });
      const r106Info = await page.evaluate(() => {
        const items = Array.from(document.querySelectorAll('[data-testid="fte-split-list"] > [data-testid^="fte-row-"], [data-testid="fte-split-list"] [data-row-key]'));
        const it = items[5];
        return it ? it.getAttribute('data-testid') || it.getAttribute('data-row-key') : null;
      });
      await page.locator(`[data-testid="fte-split-list"] [data-testid="${r106Info}"]`).click();
      await waitRaf(page, 2);
      const splitClick106 = await page.evaluate(() => ({
        bannerVis: Boolean(document.querySelector('[data-testid="fte-inspector-step-error"]')),
        bannerText: document.querySelector('[data-testid="fte-inspector-step-error"]')?.innerText.replace(/\s+/g, ' ').trim().slice(0, 140) || '',
        retainedVis: Boolean(document.querySelector('[data-testid="fte-retained-evidence"]')),
        stillItem: window.__FTE_V3_STATE__?.activeDetail?.item?.itemId,
      }));

      metrics.finalChecks.final07_consecUnavail = {
        docUrlBoot,
        start108,
        after109,
        after110,
        afterSkip,
        prevHit110,
        afterSkipBack,
        afterStay,
        afterClosePreview,
        row101Item,
        splitClick106,
        pass: start108.itemId === 91108 &&
          after109.bannerVis && /109/.test(after109.bannerText) && /108/.test(after109.bannerText) &&
          after109.retainedVis && after109.stillItem === 91108 && after109.unavailBadges.length >= 1 &&
          /110/.test(after110.bannerText) && after110.stillItem === 91108 &&
          afterSkip.itemId === 91111 && !afterSkip.bannerVis && !afterSkip.retainedVis &&
          afterStay.itemId === 91108 && !afterStay.bannerVis && !afterStay.retainedVis &&
          !afterClosePreview.inspVis && afterClosePreview.page === 3 &&
          splitClick106.bannerVis && splitClick106.stillItem === row101Item && splitClick106.retainedVis,
      };
      console.log('FINAL-07 pass:', metrics.finalChecks.final07_consecUnavail.pass, 'docUrlBoot:', JSON.stringify(docUrlBoot), 'skipBack:', afterSkipBack);

      // FINAL-08: Visual economy — 148 count, Split subbar zero ellipsis across 3 locales @ 1280 & 1440, single-attempt vs multi-attempt ribbon
      const splitSubbarChecks = [];
      for (const [w, h] of [[1280, 720], [1440, 900]]) {
        await page.setViewportSize({ width: w, height: h });
        for (const loc of ['en', 'zh-CN', 'zh-TW']) {
          for (const preset of ['flagship', 'page3']) {
            await page.goto(`${baseUrl}${V33}?view=search&project=clearing&preset=${preset}&detail=open&locale=${loc}&harness=collapsed`, { waitUntil: 'load' });
            await waitRaf(page, 2);
            const info = await page.evaluate(() => {
              const s = document.querySelector('[data-testid="fte-summary"] .hyb-summary-txt') || document.querySelector('[data-testid="fte-summary"]');
              const b = document.querySelector('[data-testid="fte-coverage-badge"]');
              const bar = document.querySelector('[data-testid="fte-summary-bar"]');
              const sort = document.querySelector('[data-testid="fte-sort-select"]');
              return {
                text: s?.innerText.trim() || '',
                sw: s ? Math.round(s.scrollWidth) : 0,
                cw: s ? Math.round(s.clientWidth) : 0,
                ellipsized: s ? s.scrollWidth > s.clientWidth + 1 : false,
                badge: b?.innerText.trim() || '',
                badgeClipped: (b && sort) ? b.getBoundingClientRect().right > sort.getBoundingClientRect().left + 1 : false,
                barOverflow: bar ? Math.max(0, Math.round(bar.scrollWidth - bar.clientWidth)) : 0,
              };
            });
            splitSubbarChecks.push({ vp: `${w}x${h}`, loc, preset, ...info });
          }
        }
      }
      // Also check partial_cap & partial_launch_fail inside Split at 1280x720!
      await page.setViewportSize({ width: 1280, height: 720 });
      for (const st of ['partial_cap', 'partial_launch_fail']) {
        await page.goto(`${baseUrl}${V33}?view=search&project=clearing&preset=flagship&detail=open&state=${st}&harness=collapsed`, { waitUntil: 'load' });
        await waitRaf(page, 2);
        const info = await page.evaluate(() => {
          const s = document.querySelector('[data-testid="fte-summary"] .hyb-summary-txt') || document.querySelector('[data-testid="fte-summary"]');
          const b = document.querySelector('[data-testid="fte-coverage-badge"]');
          return { text: s?.innerText.trim() || '', sw: s ? Math.round(s.scrollWidth) : 0, cw: s ? Math.round(s.clientWidth) : 0, ellipsized: s ? s.scrollWidth > s.clientWidth + 1 : false, badge: b?.innerText.trim() || '' };
        });
        splitSubbarChecks.push({ vp: '1280x720', loc: 'en', preset: st, ...info });
      }
      await page.setViewportSize({ width: 1440, height: 900 });

      // Single-attempt vs multi-attempt Inspector ribbon + Launch tags header check
      await page.goto(`${baseUrl}${V33}?view=search&project=clearing&preset=flagship&detail=open&harness=collapsed`, { waitUntil: 'load' });
      await waitRaf(page, 2);
      const multiRibbon = await page.evaluate(() => ({
        itemId: window.__FTE_V3_STATE__?.activeDetail?.item?.itemId,
        text: document.querySelector('.hyb-kpi-ribbon')?.innerText.replace(/\s+/g, ' ').trim() || '',
        launchTagHdr: Array.from(document.querySelectorAll('.hyb-inspector .insp-box h3, .hyb-inspector .insp-sub-ttl, .hyb-inspector .tag-group-lbl')).map(e => e.innerText.trim()).filter(t => /launch/i.test(t)),
      }));
      // Click row 2 (#4301/#91002 — single attempt!)
      await page.locator('[data-testid="fte-split-list"] [data-testid="fte-row-4301-91002"]').click();
      await waitRaf(page, 2);
      const singleRibbon = await page.evaluate(() => ({
        itemId: window.__FTE_V3_STATE__?.activeDetail?.item?.itemId,
        retries: window.__FTE_V3_STATE__?.activeDetail?.item?.retries?.length || 0,
        text: document.querySelector('.hyb-kpi-ribbon')?.innerText.replace(/\s+/g, ' ').trim() || '',
      }));

      metrics.finalChecks.final08_visualEconomy = {
        count148Browse1440: {
          v321: metrics.abComparison['1440x900'].v321.scan.count148InChrome,
          v33: metrics.abComparison['1440x900'].v33.scan.count148InChrome,
        },
        v33BrowseSummary: metrics.abComparison['1440x900'].v33.scan.chromeSummary,
        v33BrowseFooter: metrics.abComparison['1440x900'].v33.scan.chromeFooter,
        splitSubbarChecks,
        anySplitEllipsisNormal: splitSubbarChecks.filter(x => x.preset === 'flagship' || x.preset === 'page3').some(x => x.ellipsized || x.badgeClipped),
        anySplitEllipsisPartial: splitSubbarChecks.filter(x => x.preset.startsWith('partial')).some(x => x.ellipsized),
        multiRibbon,
        singleRibbon,
        pass: metrics.abComparison['1440x900'].v33.scan.count148InChrome === 1 &&
          !splitSubbarChecks.filter(x => x.preset === 'flagship' || x.preset === 'page3').some(x => x.ellipsized || x.badgeClipped) &&
          /Single attempt/i.test(singleRibbon.text) &&
          /Final|Cumulative/i.test(multiRibbon.text),
      };
      console.log('FINAL-08 pass:', metrics.finalChecks.final08_visualEconomy.pass, '148cnt:', metrics.finalChecks.final08_visualEconomy.count148Browse1440, 'ellipNorm:', metrics.finalChecks.final08_visualEconomy.anySplitEllipsisNormal, 'ellipPart:', metrics.finalChecks.final08_visualEconomy.anySplitEllipsisPartial);

      await ctx.close();
    }

    // ── 7. Core Regressions (6-pt return, Expand 22-line longLog, siblings, 2x ID, case-sens, Dashboard harness=open + inert, keyboard, states/errors) ──
    {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      await attachErrorCollectors(ctx, baseUrl, errors);
      const page = await ctx.newPage();

      // (a) P3 -> 3 consecutive opens -> 6-point return (Back, Alt+ArrowLeft, Escape) + Dashboard popover
      await page.goto(`${baseUrl}${V33}?view=search&project=clearing&preset=page3&harness=collapsed`, { waitUntil: 'load' });
      await waitRaf(page, 2);
      await page.locator('[data-testid="fte-query-input"]').fill('draft-keep-v33');
      await page.evaluate(() => { document.querySelector('[data-testid="fte-table-scroll"]').scrollTop = 440; });
      await waitRaf(page, 2);
      const qCountBefore = await page.evaluate(() => window.__FTE_V3_STATE__?.epoch || 0);
      const returns = [];
      for (const [id, method] of [[91110, 'back'], [91111, 'altLeft'], [91113, 'esc']]) {
        const tid = `fte-row-link-4314-${id}`;
        await page.locator(`[data-testid="${tid}"]`).click();
        await page.waitForSelector('[data-testid="fte-inspector"]');
        const openedId = await page.evaluate(() => window.__FTE_V3_STATE__?.activeDetail?.item?.itemId);
        if (method === 'back') await page.locator('[data-testid="fte-back-to-results"]').click();
        else if (method === 'altLeft') await page.keyboard.press('Alt+ArrowLeft');
        else await page.keyboard.press('Escape');
        await page.waitForSelector('[data-testid="fte-results-table"]');
        await waitRaf(page, 2);
        const st = await page.evaluate(() => ({
          scrollTop: Math.round(document.querySelector('[data-testid="fte-table-scroll"]').scrollTop),
          focus: document.activeElement?.getAttribute('data-testid'),
          draft: document.querySelector('[data-testid="fte-query-input"]')?.value,
          page: window.__FTE_V3_STATE__?.page,
          qCount: window.__FTE_V3_STATE__?.epoch || 0,
        }));
        returns.push({ id, method, openedOk: openedId === id, deltaPx: Math.abs(st.scrollTop - 440), focusOk: st.focus === tid, draftOk: st.draft === 'draft-keep-v33', pageOk: st.page === 3, noRefetch: st.qCount === qCountBefore });
      }
      await page.locator('[data-testid="fte-context-strip"]').click();
      await waitRaf(page, 1);
      const ctxPopVis = await page.locator('[data-testid="fte-popover-context"]').isVisible();
      metrics.coreRegressions.p3Return6Point = { returns, ctxPopVis, pass: returns.every(r => r.openedOk && r.deltaPx === 0 && r.focusOk && r.draftOk && r.pageOk && r.noRefetch) && ctxPopVis };

      // (b) Expand 2-col 22-line longLog + Wrap/No wrap + fade cue + Copy + dirty badge + Esc layers
      await page.goto(`${baseUrl}${V33}?view=search&project=clearing&preset=longLog&harness=collapsed`, { waitUntil: 'load' });
      await page.waitForSelector('[data-testid="fte-inspector"]');
      await page.locator('[data-testid="fte-query-input"]').fill('dirty-for-expand');
      await page.locator('[data-testid="fte-inspector-title"]').click();
      await page.locator('[data-testid="fte-log-wrap-toggle"]').click();
      await waitRaf(page, 2);
      const logInfo = await page.evaluate(() => {
        const b = document.querySelector('[data-testid="fte-log-body"]');
        const w = document.querySelector('[data-log-scroll-wrap], .hyb-log-scroll-wrap');
        return {
          lines: (b?.innerText || '').trim().split('\n').length,
          hasOvfX: Boolean(w?.classList.contains('has-overflow-x') || b?.classList.contains('has-overflow-x')),
          horizScrollPx: b ? Math.round(b.scrollWidth - b.clientWidth) : 0,
          docOvf: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)),
        };
      });
      await page.keyboard.press('e');
      await waitRaf(page, 3);
      await capture(page, 'v33_1440x900_expand_longlog.png');
      const expInfo = await page.evaluate(() => ({
        mode: document.querySelector('[data-testid="fte-canvas"]')?.getAttribute('data-layout-mode'),
        dirtyBadge: document.querySelector('[data-testid="fte-expand-dirty-badge"]')?.innerText.trim() || null,
        bandsHidden: getComputedStyle(document.querySelector('.hyb-band-cmd')).display === 'none',
        docOvf: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)),
      }));
      await page.keyboard.press('Escape');
      await waitRaf(page, 2);
      const modeAfterEsc1 = await page.evaluate(() => document.querySelector('[data-testid="fte-canvas"]')?.getAttribute('data-layout-mode'));
      await page.keyboard.press('Escape');
      await waitRaf(page, 2);
      const closedAfterEsc2 = (await page.locator('[data-testid="fte-inspector"]').count()) === 0;
      metrics.coreRegressions.expandLongLog = { logInfo, expInfo, modeAfterEsc1, closedAfterEsc2, pass: logInfo.lines === 22 && logInfo.hasOvfX && logInfo.horizScrollPx > 100 && logInfo.docOvf === 0 && expInfo.mode === 'expand' && Boolean(expInfo.dirtyBadge) && expInfo.bandsHidden && modeAfterEsc1 === 'split' && closedAfterEsc2 };

      // (c) Siblings ("On this page only") + 2x ID + case sensitivity
      await page.goto(`${baseUrl}${V33}?view=search&project=clearing&preset=page3&harness=collapsed`, { waitUntil: 'load' });
      await waitRaf(page, 2);
      const dupBtnTid = await page.evaluate(() => {
        const dupRow = document.querySelector('tbody tr[data-row-key]:has(.meta-badge.dup)');
        return dupRow?.querySelector('button[data-testid^="fte-row-link-"]')?.getAttribute('data-testid') || null;
      });
      await page.locator(`[data-testid="${dupBtnTid}"]`).click();
      await waitRaf(page, 2);
      const sibInfo = await page.evaluate(() => {
        const el = document.querySelector('[data-testid="fte-page-siblings"]');
        return { visible: Boolean(el), text: el?.innerText.replace(/\s+/g, ' ').trim() || '' };
      });
      await page.goto(`${baseUrl}${V33}?view=search&project=clearing&preset=flagship&harness=collapsed`, { waitUntil: 'load' });
      await waitRaf(page, 2);
      const dupBrowse = await page.locator('.meta-badge.dup').count();
      await page.locator('button[data-testid^="fte-row-link-"]').first().click();
      await waitRaf(page, 2);
      const dupSplit = await page.locator('[data-testid="fte-split-list"] .meta-badge.dup').count();
      // Case sensitivity TC-SET-0412 vs tc-set-0412
      await page.goto(`${baseUrl}${V33}?view=search&project=clearing&preset=tcid&harness=collapsed`, { waitUntil: 'load' });
      await waitRaf(page, 2);
      const upperCnt = await page.locator('tbody tr[data-row-key]').count();
      await page.locator('[data-testid="fte-query-input"]').fill('tc-set-0412');
      await page.locator('[data-testid="fte-search-btn"]').click();
      await waitRaf(page, 2);
      const lowerCnt = await page.locator('tbody tr[data-row-key]').count();
      metrics.coreRegressions.siblingsDupCase = {
        sibInfo, dupBrowse, dupSplit, upperCnt, lowerCnt,
        pass: sibInfo.visible && /on this page only/i.test(sibInfo.text) && dupBrowse >= 5 && dupSplit >= 5 && upperCnt === 14 && lowerCnt === 3,
      };

      // (d) Dashboard harness=open unobstructed + inert/aria-hidden + Tab trap + / + J/K + input guard + Esc -> trigger return + 0 re-anim
      await page.goto(`${baseUrl}${V33}?view=dashboard&project=clearing&harness=open`, { waitUntil: 'load' });
      await waitRaf(page, 2);
      const dashHit = await page.evaluate(() => {
        const btn = document.querySelector('[data-testid="pj-open-cross-search-btn"]');
        const inp = document.querySelector('#pj-global-search');
        const br = btn?.getBoundingClientRect();
        const ir = inp?.getBoundingClientRect();
        const topBtn = br ? document.elementFromPoint(br.left + br.width / 2, br.top + br.height / 2) : null;
        const topInp = ir ? document.elementFromPoint(ir.left + ir.width / 2, ir.top + ir.height / 2) : null;
        return {
          hasPjRoot: Boolean(document.querySelector('.pj-root')),
          btnTop: br ? Math.round(br.top) : null,
          btnClickable: Boolean(topBtn && btn && (topBtn === btn || btn.contains(topBtn))),
          inpClickable: Boolean(topInp && inp && (topInp === inp || inp.contains(topInp))),
        };
      });
      await page.locator('[data-testid="pj-open-cross-search-btn"]').click();
      await page.waitForSelector('[data-testid="fte-dialog"]');
      const ariaState = await page.evaluate(() => {
        const root = document.querySelector('.pj-root');
        const dlg = document.querySelector('[data-testid="fte-dialog"]');
        return {
          role: dlg?.getAttribute('role'),
          modal: dlg?.getAttribute('aria-modal'),
          bgInert: Boolean(root && root.hasAttribute('inert')),
          bgAriaHidden: root?.getAttribute('aria-hidden') === 'true',
        };
      });
      // Tab trap check (15 forward + 5 backward)
      let tabEscaped = false;
      for (let i = 0; i < 15; i++) {
        await page.keyboard.press('Tab');
        const inside = await page.evaluate(() => Boolean(document.activeElement?.closest('[data-testid="fte-dialog"]')));
        if (!inside) { tabEscaped = true; break; }
      }
      // Backward Shift+Tab trap check
      for (let i = 0; i < 6; i++) {
        await page.keyboard.press('Shift+Tab');
        const inside = await page.evaluate(() => Boolean(document.activeElement?.closest('[data-testid="fte-dialog"]')));
        if (!inside) { tabEscaped = true; break; }
      }
      // Slash focuses query input inside sheet
      await page.locator('[data-testid="fte-close-btn"]').focus();
      await page.keyboard.press('/');
      const slashFocused = await page.evaluate(() => document.activeElement?.getAttribute('data-testid') === 'fte-query-input');
      // Input guard for j/k/e inside input + explicit Search to load rows for J/K stepping
      await page.keyboard.type('jke');
      const inputGuardVal = await page.locator('[data-testid="fte-query-input"]').inputValue();
      await page.locator('[data-testid="fte-query-input"]').fill('');
      await page.locator('[data-testid="fte-search-btn"]').click();
      await page.waitForSelector('button[data-testid^="fte-row-link-"]');
      // J/K stepping + Alt+Down/Alt+Up
      await page.locator('button[data-testid^="fte-row-link-"]').first().click();
      await waitRaf(page, 2);
      const id0 = await page.evaluate(() => window.__FTE_V3_STATE__?.activeDetail?.item?.itemId);
      await page.keyboard.press('j');
      await waitRaf(page, 2);
      const id1 = await page.evaluate(() => window.__FTE_V3_STATE__?.activeDetail?.item?.itemId);
      await page.keyboard.press('k');
      await waitRaf(page, 2);
      const id2 = await page.evaluate(() => window.__FTE_V3_STATE__?.activeDetail?.item?.itemId);
      // Close inspector then close dialog -> focus returns to trigger
      await page.keyboard.press('Escape');
      await waitRaf(page, 1);
      await page.keyboard.press('Escape');
      await waitRaf(page, 2);
      const triggerReturn = await page.evaluate(() => ({
        closed: !document.querySelector('[data-testid="fte-dialog"]'),
        focus: document.activeElement?.getAttribute('data-testid'),
      }));
      metrics.coreRegressions.keyboardAndDashboard = {
        dashHit, ariaState, tabEscaped, slashFocused, inputGuardVal, jk: [id0, id1, id2], triggerReturn,
        pass: dashHit.hasPjRoot && dashHit.btnClickable && dashHit.inpClickable &&
          ariaState.bgInert && ariaState.bgAriaHidden && !tabEscaped && slashFocused &&
          inputGuardVal.includes('jke') && id0 !== id1 && id2 === id0 &&
          triggerReturn.closed && triggerReturn.focus === 'pj-open-cross-search-btn',
      };

      // (e) States & errors: 409, 429, 410, 504, 502, 403 wipe, partial_cap, partial_launch_fail, slow cancel
      await page.goto(`${baseUrl}${V33}?view=search&project=clearing&preset=flagship&harness=open`, { waitUntil: 'load' });
      await waitRaf(page, 2);
      const stateSel = page.locator('[data-testid="proto-state-select"]');
      await stateSel.selectOption('err_409_modified');
      await waitRaf(page, 2);
      const ok409Mod = (await page.locator('[data-testid="fte-optin-409-btn"], button[data-action="optin-modified"]').count()) > 0 || /modified|changed|updated/i.test(await page.locator('[data-testid="fte-dialog"]').innerText());
      await stateSel.selectOption('err_409_deleted');
      await waitRaf(page, 2);
      const ok409Del = /deleted|removed|no longer/i.test(await page.locator('[data-testid="fte-dialog"]').innerText());
      await stateSel.selectOption('partial_cap');
      await waitRaf(page, 2);
      const pCap = await page.evaluate(() => ({
        acc: window.__FTE_V3_STATE__?.result?.totalAccuracy,
        sum: document.querySelector('[data-testid="fte-summary"]')?.innerText.replace(/\s+/g, ' ').trim(),
        badge: document.querySelector('[data-testid="fte-coverage-badge"]')?.innerText.trim(),
      }));
      await stateSel.selectOption('partial_launch_fail');
      await waitRaf(page, 2);
      const pFail = await page.evaluate(() => ({
        acc: window.__FTE_V3_STATE__?.result?.totalAccuracy,
        total: window.__FTE_V3_STATE__?.result?.total ?? window.__FTE_V3_STATE__?.result?.totalElements ?? null,
        ub: window.__FTE_V3_STATE__?.result?.upperBoundTotalElements ?? null,
        sum: document.querySelector('[data-testid="fte-summary"]')?.innerText.replace(/\s+/g, ' ').trim(),
        badge: document.querySelector('[data-testid="fte-coverage-badge"]')?.innerText.trim(),
      }));
      await stateSel.selectOption('normal');
      await waitRaf(page, 2);
      await stateSel.selectOption('err_429');
      await waitRaf(page, 1);
      const ok429 = (await page.locator('tbody tr[data-row-key]').count()) === 50;
      await stateSel.selectOption('err_410');
      await waitRaf(page, 1);
      const ok410 = (await page.locator('tbody tr[data-row-key]').count()) === 50;
      await stateSel.selectOption('err_504');
      await waitRaf(page, 1);
      const ok504 = (await page.locator('tbody tr[data-row-key]').count()) === 50;
      await stateSel.selectOption('err_502');
      await waitRaf(page, 1);
      const ok502 = (await page.locator('tbody tr[data-row-key]').count()) === 50;
      await stateSel.selectOption('slow');
      await page.locator('[data-testid="fte-query-input"]').fill('slow-cancel-test');
      await page.locator('[data-testid="fte-search-btn"]').click();
      await page.waitForSelector('[data-testid="fte-cancel-btn"]');
      await page.locator('[data-testid="fte-cancel-btn"]').click();
      await page.waitForTimeout(300);
      const cancelOk = (await page.locator('[data-testid="fte-cancel-btn"]').count()) === 0 && (await page.locator('tbody tr[data-row-key]').count()) === 50;
      await stateSel.selectOption('err_403_revoked');
      await waitRaf(page, 2);
      const ok403 = await page.locator('[data-testid="fte-access-revoked"]').isVisible() && (await page.locator('tbody tr[data-row-key]').count()) === 0;

      metrics.coreRegressions.errorStates = {
        ok409Mod, ok409Del, pCap, pFail, ok429, ok410, ok504, ok502, cancelOk, ok403,
        pass: ok409Mod && ok409Del && pCap.acc === 'upper_bound' && pFail.acc === 'partial_coverage' && pFail.total === null && pFail.ub === null && ok429 && ok410 && ok504 && ok502 && cancelOk && ok403,
      };
      console.log('Core regressions:', Object.entries(metrics.coreRegressions).map(([k,v]) => `${k}:${v.pass}`).join(', '));
      await ctx.close();
    }

    // ── 8. Locales (en-GB, zh-CN, zh-TW) × Themes (light, dark) × Densities (compact, comfortable) = 12 combos ──
    {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      await attachErrorCollectors(ctx, baseUrl, errors);
      const page = await ctx.newPage();
      for (const locale of ['en', 'zh-CN', 'zh-TW']) {
        for (const theme of ['light', 'dark']) {
          for (const density of ['compact', 'comfortable']) {
            await page.goto(`${baseUrl}${V33}?view=search&project=clearing&preset=flagship&locale=${locale}&theme=${theme}&density=${density}&harness=collapsed`, { waitUntil: 'load' });
            await waitRaf(page, 2);
            const g = await measureBrowseGeometry(page, true);
            const check = await page.evaluate(() => {
              const txt = document.body.innerText;
              const rawKey = (txt.match(/\b(?:fte|v33|flt|insp|row|st|err)\.[a-zA-Z0-9_.]+\b/g) || [])[0] || null;
              const jargon = (txt.match(/\b(?:Path [A-D]|BFF|SQL|PostgreSQL|upperBoundTotalElements)\b/g) || [])[0] || null;
              return { htmlLang: document.documentElement.lang, rawKey, jargon };
            });
            const expLang = locale === 'en' ? 'en-GB' : (locale === 'zh-TW' ? 'zh-HK' : 'zh-CN');
            const pass = check.htmlLang === expLang && g.docOverflowPx === 0 && g.tableOverflowPx === 0 &&
              !g.hasObjectObject && !check.rawKey && !check.jargon && g.statusWraps === 0 && Boolean(g.covBadgeText);
            metrics.localesThemesDensities.push({
              locale, theme, density, htmlLang: check.htmlLang, expLang,
              hdrH: g.headerH, avgRowH: g.avgRowH, rows: `${g.rowsFull}+${g.rowsPart}`,
              docOvf: g.docOverflowPx, tblOvf: g.tableOverflowPx, statusWraps: g.statusWraps,
              sumText: g.sumText, covBadge: g.covBadgeText, rawKey: check.rawKey, jargon: check.jargon, pass,
            });
            if (locale === 'zh-CN' && theme === 'light' && density === 'compact') {
              await capture(page, 'v33_zhCN_browse_1440.png');
            }
          }
        }
      }
      // Capture Dark zh-TW Split P1 (with long camelCase + 2x ID)
      await page.goto(`${baseUrl}${V33}?view=search&project=clearing&preset=flagship&detail=open&locale=zh-TW&theme=dark&density=compact&harness=collapsed`, { waitUntil: 'load' });
      await waitRaf(page, 3);
      await capture(page, 'v33_dark_zhTW_split_1440.png');
      await ctx.close();
      console.log(`Locales: ${metrics.localesThemesDensities.filter(x=>x.pass).length}/12 pass`);
    }

    // ── 9. WCAG AA Contrast Audit (Light & Dark — incl. NEW V3.3 tokens!) ──
    {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      await attachErrorCollectors(ctx, baseUrl, errors);
      const page = await ctx.newPage();
      for (const theme of ['light', 'dark']) {
        // Browse with orQuery
        await page.goto(`${baseUrl}${V33}?view=search&project=clearing&preset=orQuery&theme=${theme}&harness=collapsed`, { waitUntil: 'load' });
        await waitRaf(page, 2);
        const browseSamples = await page.evaluate((src) => {
          eval(src);
          return [
            sampleContrast('contextPill', '[data-testid="fte-context-strip"]'),
            sampleContrast('searchBtn', '[data-testid="fte-search-btn"]'),
            sampleContrast('rowLink', 'button[data-testid^="fte-row-link-"]'),
            sampleContrast('launchPill', '[data-testid="fte-pill-lattr"]'),
            sampleContrast('casePill', '[data-testid="fte-pill-iattr"]'),
            sampleContrast('orChipKey', '[data-or-key="env"] .hyb-or-key'),
            sampleContrast('orChipVal', '[data-or-key="env"] .hyb-or-val span'),
            sampleContrast('orChipKw', '[data-or-key="env"] .hyb-or-kw'),
            sampleContrast('andSep', '[data-testid="fte-active-chips"] [data-and-sep="1"]'),
            sampleContrast('coverageBadge', '[data-testid="fte-coverage-badge"]'),
            sampleContrast('statusFailed', '.status-pill.FAILED'),
            sampleContrast('defectTag', '.def-tag'),
            sampleContrast('tableHeader', 'thead th'),
            sampleContrast('dblClickHint', '[data-testid="fte-dblclick-hint"]'),
          ];
        }, CONTRAST_HELPER_SRC);

        // Split P3 with consec_unavail banner active
        await page.goto(`${baseUrl}${V33}?view=search&project=clearing&preset=page3&row=108&state=consec_unavail&theme=${theme}&harness=collapsed`, { waitUntil: 'load' });
        await waitRaf(page, 2);
        await page.locator('[data-testid="fte-inspector-next"]').click();
        await waitRaf(page, 2);
        const splitSamples = await page.evaluate((src) => {
          eval(src);
          const inactiveTitle = Array.from(document.querySelectorAll('[data-testid="fte-split-list"] [data-testid^="fte-row-"]'))
            .find(el => el.getAttribute('aria-current') !== 'true' && !el.getAttribute('data-testid').includes('link'))
            ?.querySelector('.hyb-split-title, button, strong');
          const activeTitle = document.querySelector('[data-testid="fte-split-list"] [aria-current="true"] .hyb-split-title, [data-testid="fte-split-list"] [aria-current="true"] button');
          const splitTag = document.querySelector('[data-testid="fte-split-list"] .row-tag.launch .row-tag-txt, [data-testid="fte-split-list"] .row-tag.launch');
          return [
            sampleContrast('splitInactiveTitle', inactiveTitle),
            sampleContrast('splitActiveTitle', activeTitle),
            sampleContrast('splitMicroTag', splitTag),
            sampleContrast('splitUnavailBadge', '[data-testid^="fte-split-unavail-"]'),
            sampleContrast('mismatchTitle', '.hyb-mismatch-title'),
            sampleContrast('mismatchReqLbl', '.hyb-mismatch-lbl.is-req'),
            sampleContrast('mismatchCurLbl', '.hyb-mismatch-lbl.is-cur'),
            sampleContrast('mismatchReason', '.hyb-mismatch-reason'),
            sampleContrast('retainedBadge', '[data-testid="fte-retained-badge"]'),
            sampleContrast('logHdrTitle', '.hyb-log-hdr .hyb-log-title, .hyb-log-head strong, .hyb-log-bar'),
            sampleContrast('logBodyText', '[data-testid="fte-log-body"]'),
          ];
        }, CONTRAST_HELPER_SRC);

        // Also check payments-api Path D [Bounded] badge contrast (DEF-V33-004)
        await page.goto(`${baseUrl}${V33}?view=search&project=payments-api&theme=${theme}&harness=collapsed`, { waitUntil: 'load' });
        await waitRaf(page, 2);
        const paySamples = await page.evaluate((src) => {
          eval(src);
          return [sampleContrast('boundedBadge', '[data-testid="fte-coverage-badge"]')];
        }, CONTRAST_HELPER_SRC);

        const all = [...browseSamples, ...splitSamples, ...paySamples].filter(s => s.found);
        const fails = all.filter(s => !s.aa);
        metrics.contrastAudit.push({ theme, total: all.length, passed: all.length - fails.length, fails, samples: all });
        console.log(`Contrast ${theme}: ${all.length - fails.length}/${all.length} pass`, fails.length ? fails.map(f => `${f.name}=${f.ratio}`).join(', ') : 'ALL AA');
      }
      await ctx.close();
    }

    // ── 10. Dedicated V3.3.1 Polish Patch Verification (DEF-V33-001..006 + QA Low items) ──
    {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      await attachErrorCollectors(ctx, baseUrl, errors);
      const page = await ctx.newPage();

      // (a) DEF-V33-002: Split card body click + .hyb-selectable guard + drag >6px guard
      await page.goto(`${baseUrl}${V33}?view=search&project=clearing&preset=flagship&detail=open&harness=collapsed`, { waitUntil: 'load' });
      await waitRaf(page, 2);
      const card2 = page.locator('[data-testid="fte-split-list"] [data-testid="fte-row-4301-91002"]');
      const card2Cursor = await card2.evaluate(el => getComputedStyle(el).cursor);
      // Guard 1: clicking .hyb-selectable tokens on card 2 must NOT switch from 91001
      const splitSelGuards = {};
      for (const [label, sel] of [
        ['testCaseId', '.hyb-tcid.hyb-selectable'],
        ['launchId', '.hyb-split-lnch .hyb-selectable'],
        ['paramsLabel', '.hyb-param-pill.hyb-selectable'],
      ]) {
        const loc = card2.locator(sel).first();
        if (await loc.count() === 0) { splitSelGuards[label] = { found: false, pass: false }; continue; }
        await loc.click();
        await waitRaf(page, 1);
        const cur = await page.evaluate(() => window.__FTE_V3_STATE__?.activeDetail?.item?.itemId);
        splitSelGuards[label] = { found: true, stayedOn91001: cur === 91001, cur, pass: cur === 91001 };
        if (cur !== 91001) {
          await page.locator('[data-testid="fte-split-list"] [data-testid="fte-row-link-4301-91001"]').click();
          await waitRaf(page, 1);
        }
      }
      // Guard 2: mouse drag > 6px across card 2 body must NOT switch from 91001
      const c2b = await card2.boundingBox();
      await page.mouse.move(c2b.x + 16, c2b.y + c2b.height * 0.48);
      await page.mouse.down();
      await page.mouse.move(c2b.x + 86, c2b.y + c2b.height * 0.48, { steps: 5 });
      await page.mouse.up();
      await waitRaf(page, 1);
      const dragStayed = (await page.evaluate(() => window.__FTE_V3_STATE__?.activeDetail?.item?.itemId)) === 91001;
      await page.evaluate(() => window.getSelection()?.removeAllRanges());
      // Positive: single-click on empty lower-right card 2 body opens 91002!
      await page.mouse.click(c2b.x + c2b.width - 28, c2b.y + c2b.height - 16);
      await waitRaf(page, 2);
      const bodyClickOpened = await page.evaluate(() => window.__FTE_V3_STATE__?.activeDetail?.item?.itemId);

      // (b) DEF-V33-004: payments-api Path D [Bounded] badge class + title
      await page.goto(`${baseUrl}${V33}?view=search&project=payments-api&harness=collapsed`, { waitUntil: 'load' });
      await waitRaf(page, 2);
      const boundedInfo = await page.evaluate(() => {
        const b = document.querySelector('[data-testid="fte-coverage-badge"]');
        return {
          text: b?.innerText.trim() || '',
          cls: b?.className || '',
          hasCovBounded: Boolean(b?.classList.contains('cov-bounded')),
          title: b?.getAttribute('title') || '',
        };
      });

      // (c) DEF-V33-005: inactive Light Split row .row-tag.is-diff border vs active
      await page.goto(`${baseUrl}${V33}?view=search&project=clearing&preset=page3&detail=open&harness=collapsed`, { waitUntil: 'load' });
      await waitRaf(page, 2);
      const splitTagBorders = await page.evaluate(() => {
        const activeTag = document.querySelector('[data-testid="fte-split-list"] .hyb-split-item.is-active .row-tag.launch');
        const inactiveDiff = document.querySelector('[data-testid="fte-split-list"] .hyb-split-item:not(.is-active) .row-tag.launch.is-diff');
        return {
          activeBorder: activeTag ? getComputedStyle(activeTag).borderColor : null,
          inactiveDiffBorder: inactiveDiff ? getComputedStyle(inactiveDiff).borderColor : null,
          inactiveDiffFontWeight: inactiveDiff ? getComputedStyle(inactiveDiff).fontWeight : null,
        };
      });

      // (d) DEF-V33-006: pagination testids & Hub caption text
      await page.goto(`${baseUrl}${V33}?view=search&project=clearing&preset=flagship&harness=collapsed`, { waitUntil: 'load' });
      await waitRaf(page, 2);
      const pgTestIds = await page.evaluate(() => ({
        hasPrev: Boolean(document.querySelector('[data-testid="fte-page-prev"]')),
        hasNext: Boolean(document.querySelector('[data-testid="fte-page-next"]')),
        legacyPrev: document.querySelectorAll('[data-testid="fte-prev-page"]').length,
        legacyNext: document.querySelectorAll('[data-testid="fte-next-page"]').length,
      }));
      await page.goto(`${baseUrl}${HUB}`, { waitUntil: 'load' });
      await waitRaf(page, 2);
      const hubCaption = await page.evaluate(() => {
        const txt = document.body.innerText;
        return {
          has111: /111\s*px/i.test(txt),
          has1160: /1160\s*px/i.test(txt),
          has980: /980\s*px/i.test(txt),
          stale1180: /1180\s*px/i.test(txt),
          stale110: /110\s*px/i.test(txt),
        };
      });

      // (e) Unified 980px Split right edge at 1920x1080 + Expand unconstrained
      await page.setViewportSize({ width: 1920, height: 1080 });
      await page.goto(`${baseUrl}${V33}?view=search&project=clearing&preset=page3&row=108&state=consec_unavail&harness=collapsed`, { waitUntil: 'load' });
      await waitRaf(page, 2);
      await page.locator('[data-testid="fte-inspector-next"]').click();
      await waitRaf(page, 2);
      const measure1920 = await page.evaluate(() => {
        const m = document.querySelector('.hyb-insp-measure')?.getBoundingClientRect();
        const l = document.querySelector('.hyb-insp-log-measure')?.getBoundingClientRect();
        const b = document.querySelector('.hyb-mismatch-banner')?.getBoundingClientRect();
        return {
          proseW: m ? Math.round(m.width) : null,
          logW: l ? Math.round(l.width) : null,
          bannerW: b ? Math.round(b.width) : null,
          rightEdgeDeltaPx: (m && l && b) ? Math.round(Math.max(m.right, l.right, b.right) - Math.min(m.right, l.right, b.right)) : null,
        };
      });
      await page.keyboard.press('e');
      await waitRaf(page, 2);
      const expand1920W = await page.evaluate(() => {
        const g = document.querySelector('.hyb-expand-grid, .hyb-insp-scroll');
        const b = document.querySelector('.hyb-mismatch-banner');
        return { containerW: g ? Math.round(g.getBoundingClientRect().width) : null, bannerW: b ? Math.round(b.getBoundingClientRect().width) : null };
      });
      await page.setViewportSize({ width: 1440, height: 900 });

      // (f) QA Low: CJK localized Row {n} (v33.rowNum) in mismatch banner
      const cjkRowNum = {};
      for (const loc of ['zh-CN', 'zh-TW']) {
        await page.goto(`${baseUrl}${V33}?view=search&project=clearing&preset=page3&row=108&state=consec_unavail&locale=${loc}&harness=collapsed`, { waitUntil: 'load' });
        await waitRaf(page, 2);
        await page.locator('[data-testid="fte-inspector-next"]').click();
        await waitRaf(page, 2);
        const bt = await page.locator('[data-testid="fte-inspector-step-error"]').innerText();
        cjkRowNum[loc] = {
          sample: bt.replace(/\s+/g, ' ').trim().slice(0, 140),
          hasHardcodedRow: /\bRow\s+\d+/.test(bt),
          hasLocalized109: /第\s*109\s*[行列]/.test(bt),
        };
      }

      // (g) QA Low: layoutChipTray() stop-on-first-overflow (contiguous visible prefix!)
      const chipContig = [];
      for (const w of [1024, 1152, 1280, 1440]) {
        await page.setViewportSize({ width: w, height: 720 });
        await page.goto(`${baseUrl}${V33}?view=search&project=clearing&preset=heavy&harness=collapsed`, { waitUntil: 'load' });
        await waitRaf(page, 2);
        const seq = await page.evaluate(() => {
          const units = Array.from(document.querySelectorAll('[data-testid="fte-active-chips"] [data-chip-unit="1"]'));
          const flags = units.map(u => !u.classList.contains('is-overflow-hidden'));
          const firstHidden = flags.indexOf(false);
          const anyVisAfterHidden = firstHidden !== -1 && flags.slice(firstHidden).some(Boolean);
          return { total: units.length, firstHidden, anyVisAfterHidden };
        });
        chipContig.push({ w, ...seq });
      }

      const dk = metrics.contrastAudit.find(x => x.theme === 'dark');
      const lt = metrics.contrastAudit.find(x => x.theme === 'light');
      const findRatio = (arr, name) => arr?.samples.find(s => s.name === name)?.ratio ?? null;

      metrics.v331PatchChecks = {
        def001_contrast: {
          lightReq: findRatio(lt, 'mismatchReqLbl'), lightCur: findRatio(lt, 'mismatchCurLbl'),
          darkReq: findRatio(dk, 'mismatchReqLbl'), darkCur: findRatio(dk, 'mismatchCurLbl'),
          pass: (findRatio(dk, 'mismatchReqLbl') || 0) >= 4.5 && (findRatio(lt, 'mismatchReqLbl') || 0) >= 4.5 &&
                (findRatio(dk, 'mismatchCurLbl') || 0) >= 4.5 && (findRatio(lt, 'mismatchCurLbl') || 0) >= 4.5,
        },
        def002_splitCardClick: {
          card2Cursor, splitSelGuards, dragStayed, bodyClickOpened,
          pass: card2Cursor === 'pointer' && Object.values(splitSelGuards).every(g => g.pass) && dragStayed && bodyClickOpened === 91002,
        },
        def003_scrollIntoView: {
          r109Vis: metrics.finalChecks.final07_consecUnavail.after110.scrollVis.r109?.vis,
          r110Vis: metrics.finalChecks.final07_consecUnavail.after110.scrollVis.r110?.vis,
          detail: metrics.finalChecks.final07_consecUnavail.after110.scrollVis,
          pass: Boolean(metrics.finalChecks.final07_consecUnavail.after110.scrollVis.r109?.vis && metrics.finalChecks.final07_consecUnavail.after110.scrollVis.r110?.vis),
        },
        def004_boundedBadge: {
          ...boundedInfo,
          lightRatio: findRatio(lt, 'boundedBadge'),
          darkRatio: findRatio(dk, 'boundedBadge'),
          pass: boundedInfo.hasCovBounded && boundedInfo.title.length > 10 && (findRatio(lt, 'boundedBadge') || 0) >= 4.5 && (findRatio(dk, 'boundedBadge') || 0) >= 4.5,
        },
        def005_splitBordersAndMeasure: { splitTagBorders, measure1920, expand1920W, pass: measure1920.proseW === 980 && measure1920.logW === 980 && measure1920.bannerW === 980 && measure1920.rightEdgeDeltaPx === 0 && (expand1920W.bannerW || 0) > 1000 },
        def006_testidsAndHub: { pgTestIds, hubCaption, pass: pgTestIds.hasPrev && pgTestIds.hasNext && pgTestIds.legacyPrev === 0 && pgTestIds.legacyNext === 0 && hubCaption.has111 && hubCaption.has1160 && hubCaption.has980 && !hubCaption.stale1180 && !hubCaption.stale110 },
        qa_cjkRowNum: { ...cjkRowNum, pass: Object.values(cjkRowNum).every(x => !x.hasHardcodedRow && x.hasLocalized109) },
        qa_chipContig: { chipContig, pass: chipContig.every(x => !x.anyVisAfterHidden) },
      };
      console.log('V3.3.1 PATCH CHECKS:', Object.entries(metrics.v331PatchChecks).map(([k, v]) => `${k}:${v.pass}`).join(', '));
      await ctx.close();
    }

  } finally {
    if (browser) await browser.close();
    server.close();
  }

  metrics.serverRequestCount = getRequestCount();
  fs.writeFileSync(METRICS_PATH, JSON.stringify(metrics, null, 2), 'utf8');
  console.log(`\nDone! Requests=${metrics.serverRequestCount}, Screenshots=${screenshots.length}, Errors=${JSON.stringify({
    console: errors.consoleErrors.length,
    page: errors.pageErrors.length,
    failed: errors.failedRequests.length,
    http4xx: errors.httpErrors.length,
    external: errors.externalRequests.length,
  })}`);
}

run().catch((err) => { console.error(err); process.exit(1); });
