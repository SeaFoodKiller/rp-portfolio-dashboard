#!/usr/bin/env node
/**
 * Repeatable real-browser regression test for Portfolio <-> Stream Detail <-> Project Quality
 * return navigation, scroll preservation, and focus restoration.
 *
 * Architecture:
 * - Zero external npm dependencies (uses Node 22 built-in fetch/WebSocket + Chrome CDP, matching
 *   `bff/scripts/verify-browser-offline.mjs`).
 * - Runs against the REAL compiled `bff/dist/index.mjs` and `prototype/dist` bundle served inside a
 *   same-origin ReportPortal-style host page (`<iframe src="/portfolio/?embed=rp">`) backed by an
 *   isolated in-memory ReportPortal API fixture modeled on the `clearing` / `risk` / `trading`
 *   streams (leaving live ReportPortal data and deployments untouched).
 * - Uses real pointer clicks (CDP `Input.dispatchMouseEvent`) and real browser session history
 *   (`Page.getNavigationHistory` + `Page.navigateToHistoryEntry`), inspecting DOM & `activeElement`
 *   inside the plugin iframe.
 *
 * Usage:
 *   node prototype/scripts/verify-portfolio-return.mjs
 *
 * Environment overrides:
 *   CHROME_PATH   Path to Chrome / Chromium / Edge executable.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '../..');
const BFF_ENTRY = join(ROOT, 'bff/dist/index.mjs');
const STATIC_DIR = join(ROOT, 'prototype/dist');
const TOKEN = 'portfolio-return-regression-token';
const SCROLL_TOLERANCE_PX = 10;
const VIEWPORT = { width: 1280, height: 700 };

function resolveChromeBinary() {
  const candidates = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  for (const p of candidates) {
    if (existsSync(p)) return p;
  }
  throw new Error(`No Chrome/Edge/Chromium binary found. Set CHROME_PATH. Tried: ${candidates.join(', ')}`);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------ Isolated RP Fixture Model

function buildIsolatedFixture() {
  const now = Date.now();
  const HOUR = 3_600_000;
  const DAY = 24 * HOUR;
  const iso = (ms) => new Date(ms).toISOString();

  const streamsYaml = `department: Post-Trade & Risk Technology
streams:
  - id: ccd-regression-sit
    project: clearing
    team: Clearing
    name: CCD regression
    environment: SIT
    description: Continuous clearing cycle SIT regression
    match: { pf.stream: ccd-regression, pf.env: sit }
    allowedRunTypes: [regression]
    scopeKey: pf.scope
    cadenceMinutes: 1440
    graceMinutes: 120
    criticalPassRate: 0.90
    attentionDropPp: 2.0
    scopeTolerance: 0.10
  - id: ncd-settlement-uat
    project: clearing
    team: Clearing
    name: NCD settlement
    environment: UAT
    description: Net clearing and DvP settlement UAT regression
    match: { pf.stream: ncd-settlement, pf.env: uat }
    allowedRunTypes: [regression]
    scopeKey: pf.scope
    cadenceMinutes: 1440
    graceMinutes: 120
    criticalPassRate: 0.90
    attentionDropPp: 2.0
    scopeTolerance: 0.10
  - id: clearing-eod-batch-preprod
    project: clearing
    team: Clearing
    name: EOD clearing batch
    environment: Pre-Prod
    description: End-of-day clearing settlement batch pre-production regression
    match: { pf.stream: clearing-eod-batch, pf.env: preprod }
    allowedRunTypes: [regression]
    scopeKey: pf.scope
    cadenceMinutes: 1440
    graceMinutes: 120
    criticalPassRate: 0.90
    attentionDropPp: 2.0
    scopeTolerance: 0.10
  - id: var-engine-regression-sit
    project: risk
    team: Market Risk
    name: VaR engine regression
    environment: SIT
    description: Value-at-Risk Monte Carlo and historical simulation SIT regression
    match: { pf.stream: var-engine, pf.env: sit }
    allowedRunTypes: [regression]
    scopeKey: pf.scope
    cadenceMinutes: 1440
    graceMinutes: 120
    criticalPassRate: 0.90
    attentionDropPp: 2.0
    scopeTolerance: 0.10
  - id: frtb-stress-uat
    project: risk
    team: Market Risk
    name: FRTB stress testing
    environment: UAT
    description: FRTB IMA/SBA capital and stress scenario UAT regression
    match: { pf.stream: frtb-stress, pf.env: uat }
    allowedRunTypes: [regression]
    scopeKey: pf.scope
    cadenceMinutes: 1440
    graceMinutes: 120
    criticalPassRate: 0.90
    attentionDropPp: 2.0
    scopeTolerance: 0.10
  - id: margin-calc-smoke-staging
    project: risk
    team: Market Risk
    name: Margin calc smoke
    environment: Staging
    description: Initial and variation margin calculator staging smoke
    match: { pf.stream: margin-calc, pf.env: staging }
    allowedRunTypes: [smoke, regression]
    scopeKey: pf.scope
    cadenceMinutes: 1440
    graceMinutes: 120
    criticalPassRate: 0.90
    attentionDropPp: 2.0
    scopeTolerance: 0.10
  - id: oms-core-regression-sit
    project: trading
    team: Equities Trading
    name: OMS core regression
    environment: SIT
    description: Order management system routing and execution SIT regression
    match: { pf.stream: oms-core, pf.env: sit }
    allowedRunTypes: [regression]
    scopeKey: pf.scope
    cadenceMinutes: 1440
    graceMinutes: 120
    criticalPassRate: 0.90
    attentionDropPp: 2.0
    scopeTolerance: 0.10
  - id: fix-gateway-conformance-uat
    project: trading
    team: Equities Trading
    name: FIX gateway conformance
    environment: UAT
    description: FIX 4.4 and 5.0 session and dropcopy conformance UAT regression
    match: { pf.stream: fix-gateway, pf.env: uat }
    allowedRunTypes: [regression]
    scopeKey: pf.scope
    cadenceMinutes: 1440
    graceMinutes: 120
    criticalPassRate: 0.90
    attentionDropPp: 2.0
    scopeTolerance: 0.10
  - id: algo-pricing-preprod
    project: trading
    team: Equities Trading
    name: Algo pricing engine
    environment: Pre-Prod
    description: VWAP/TWAP execution and smart order router pre-production regression
    match: { pf.stream: algo-pricing, pf.env: preprod }
    allowedRunTypes: [regression]
    scopeKey: pf.scope
    cadenceMinutes: 1440
    graceMinutes: 120
    criticalPassRate: 0.90
    attentionDropPp: 2.0
    scopeTolerance: 0.10
  - id: dropcopy-recon-sit
    project: trading
    team: Equities Trading
    name: Dropcopy reconciliation
    environment: SIT
    description: Intraday trade dropcopy and T+0 position reconciliation SIT regression
    match: { pf.stream: dropcopy-recon, pf.env: sit }
    allowedRunTypes: [regression]
    scopeKey: pf.scope
    cadenceMinutes: 1440
    graceMinutes: 120
    criticalPassRate: 0.90
    attentionDropPp: 2.0
    scopeTolerance: 0.10
`;

  const attrs = (stream, env, runType = 'regression') => [
    { key: 'pf.stream', value: stream },
    { key: 'pf.env', value: env },
    { key: 'pf.run_type', value: runType },
    { key: 'pf.scope', value: 'full' },
  ];

  const mkLaunch = ({ id, name, number, status, ageHours, passed, failed, skipped = 0, ti = 0, pb = 0, stream, env }) => {
    const endMs = now - ageHours * HOUR;
    const startMs = endMs - 12 * 60_000;
    const total = passed + failed + skipped;
    return {
      id,
      uuid: `uuid-${id}`,
      name,
      number,
      status,
      mode: 'DEFAULT',
      rerun: false,
      hasRetries: false,
      startTime: iso(startMs),
      endTime: iso(endMs),
      statistics: {
        executions: { total, passed, failed, skipped },
        defects: {
          ...(ti > 0 ? { to_investigate: { total: ti, ti001: ti } } : {}),
          ...(pb > 0 ? { product_bug: { total: pb, pb001: pb } } : {}),
        },
      },
      attributes: attrs(stream, env),
    };
  };

  const mkLeaf = ({ id, launchId, name, status, tcId, hash, component, issueType = null }) => ({
    id,
    uuid: `item-${id}`,
    launchId,
    name,
    type: 'STEP',
    status,
    hasStats: true,
    hasChildren: false,
    testCaseId: tcId,
    testCaseHash: hash,
    codeRef: `com.firm.qa.${component}.Spec.${tcId}`,
    pathNames: { itemPaths: [{ id: 100, name: component }] },
    attributes: [
      { key: 'component', value: component },
      { key: 'priority', value: 'p1' },
    ],
    parameters: [],
    startTime: iso(now - 36 * HOUR - 5 * 60_000),
    endTime: iso(now - 36 * HOUR - 4 * 60_000),
    statistics: {
      executions: {
        total: 1,
        ...(status === 'PASSED' ? { passed: 1 } : {}),
        ...(status === 'FAILED' ? { failed: 1 } : {}),
      },
    },
    ...(issueType ? { issue: { issueType, comment: '' } } : {}),
  });

  // SIT streams are all 36h old (overdue -> Not counted, matching live 2026-12-15 trace R01-R10).
  // UAT streams: FIX is interrupted (Not counted), FRTB & NCD are 36h old (overdue -> Not counted).
  const launchesByProject = {
    clearing: [
      mkLaunch({ id: 24001, name: 'ccd-regression-sit', number: 1, status: 'PASSED', ageHours: 60, passed: 20, failed: 0, stream: 'ccd-regression', env: 'sit' }),
      mkLaunch({ id: 24002, name: 'ccd-regression-sit', number: 2, status: 'FAILED', ageHours: 36, passed: 19, failed: 1, pb: 1, stream: 'ccd-regression', env: 'sit' }),
      mkLaunch({ id: 24011, name: 'ncd-settlement-uat', number: 1, status: 'PASSED', ageHours: 60, passed: 25, failed: 0, stream: 'ncd-settlement', env: 'uat' }),
      mkLaunch({ id: 24012, name: 'ncd-settlement-uat', number: 2, status: 'FAILED', ageHours: 36, passed: 24, failed: 1, pb: 1, stream: 'ncd-settlement', env: 'uat' }),
      mkLaunch({ id: 24021, name: 'clearing-eod-batch-preprod', number: 1, status: 'PASSED', ageHours: 26, passed: 25, failed: 0, stream: 'clearing-eod-batch', env: 'preprod' }),
      mkLaunch({ id: 24022, name: 'clearing-eod-batch-preprod', number: 2, status: 'PASSED', ageHours: 2, passed: 25, failed: 0, stream: 'clearing-eod-batch', env: 'preprod' }),
    ],
    risk: [
      mkLaunch({ id: 23739, name: 'var-engine-regression-sit', number: 21, status: 'PASSED', ageHours: 60, passed: 25, failed: 0, stream: 'var-engine', env: 'sit' }),
      mkLaunch({ id: 23740, name: 'var-engine-regression-sit', number: 22, status: 'FAILED', ageHours: 36, passed: 20, failed: 5, ti: 3, pb: 2, stream: 'var-engine', env: 'sit' }),
      mkLaunch({ id: 23801, name: 'frtb-stress-uat', number: 1, status: 'PASSED', ageHours: 60, passed: 25, failed: 0, stream: 'frtb-stress', env: 'uat' }),
      mkLaunch({ id: 23802, name: 'frtb-stress-uat', number: 2, status: 'FAILED', ageHours: 36, passed: 23, failed: 2, pb: 2, stream: 'frtb-stress', env: 'uat' }),
    ],
    trading: [
      mkLaunch({ id: 23749, name: 'oms-core-regression-sit', number: 15, status: 'PASSED', ageHours: 60, passed: 20, failed: 0, stream: 'oms-core', env: 'sit' }),
      mkLaunch({ id: 23750, name: 'oms-core-regression-sit', number: 16, status: 'FAILED', ageHours: 36, passed: 18, failed: 2, ti: 2, stream: 'oms-core', env: 'sit' }),
      mkLaunch({ id: 23763, name: 'fix-gateway-conformance-uat', number: 15, status: 'PASSED', ageHours: 60, passed: 20, failed: 0, stream: 'fix-gateway', env: 'uat' }),
      mkLaunch({ id: 23764, name: 'fix-gateway-conformance-uat', number: 16, status: 'INTERRUPTED', ageHours: 36, passed: 8, failed: 2, ti: 2, stream: 'fix-gateway', env: 'uat' }),
      mkLaunch({ id: 23769, name: 'algo-pricing-preprod', number: 10, status: 'PASSED', ageHours: 26, passed: 20, failed: 0, stream: 'algo-pricing', env: 'preprod' }),
      mkLaunch({ id: 23770, name: 'algo-pricing-preprod', number: 11, status: 'FAILED', ageHours: 2, passed: 18, failed: 2, ti: 2, stream: 'algo-pricing', env: 'preprod' }),
      mkLaunch({ id: 23780, name: 'dropcopy-recon-sit', number: 8, status: 'PASSED', ageHours: 60, passed: 20, failed: 0, stream: 'dropcopy-recon', env: 'sit' }),
      mkLaunch({ id: 23781, name: 'dropcopy-recon-sit', number: 9, status: 'FAILED', ageHours: 36, passed: 18, failed: 2, pb: 2, stream: 'dropcopy-recon', env: 'sit' }),
    ],
  };

  const makeItemsForLaunch = (launch) => {
    const out = [];
    const total = launch.statistics.executions.total;
    const failed = launch.statistics.executions.failed;
    const ti = launch.statistics.defects?.to_investigate?.total ?? 0;
    for (let i = 0; i < total; i += 1) {
      const isFailed = i < failed;
      const issueType = isFailed ? (i < ti ? 'ti001' : 'pb001') : null;
      out.push(
        mkLeaf({
          id: launch.id * 100 + i + 1,
          launchId: launch.id,
          name: `${launch.name} scenario ${String(i + 1).padStart(2, '0')}`,
          status: isFailed ? 'FAILED' : 'PASSED',
          tcId: `${launch.name}-tc-${String(i + 1).padStart(2, '0')}`,
          hash: launch.id * 10 + i + 1,
          component: i % 2 === 0 ? 'core' : 'settlement',
          issueType,
        }),
      );
    }
    return out;
  };

  const itemsByProject = {};
  for (const [proj, launches] of Object.entries(launchesByProject)) {
    const map = new Map();
    for (const l of launches) map.set(l.id, makeItemsForLaunch(l));
    itemsByProject[proj] = map;
  }

  return { streamsYaml, launchesByProject, itemsByProject };
}

function startFakeRp(fx) {
  const sendJson = (res, status, body) => {
    const buf = Buffer.from(JSON.stringify(body));
    res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': buf.length });
    res.end(buf);
  };
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const p = url.pathname;
    if (p === '/api/info') return sendJson(res, 200, { build: { name: 'API Service', version: '5.15.6' } });
    if (p === '/api/users') {
      if (req.headers.authorization !== `Bearer ${TOKEN}`) return sendJson(res, 401, { error: 'unauthorized' });
      return sendJson(res, 200, {
        userId: 'qa.reviewer',
        fullName: 'QA Reviewer',
        userRole: 'USER',
        assignedProjects: {
          clearing: { projectId: 1, projectRole: 'MEMBER', entryType: 'INTERNAL' },
          risk: { projectId: 2, projectRole: 'MEMBER', entryType: 'INTERNAL' },
          trading: { projectId: 3, projectRole: 'MEMBER', entryType: 'INTERNAL' },
        },
      });
    }
    const projMeta = /^\/api\/v1\/project\/([^/]+)$/.exec(p);
    if (projMeta) {
      return sendJson(res, 200, {
        projectName: decodeURIComponent(projMeta[1]),
        configuration: {
          subTypes: {
            TO_INVESTIGATE: [{ locator: 'ti001', typeRef: 'TO_INVESTIGATE', longName: 'To Investigate', shortName: 'TI', color: '#ffb74d' }],
            PRODUCT_BUG: [{ locator: 'pb001', typeRef: 'PRODUCT_BUG', longName: 'Product Bug', shortName: 'PB', color: '#e53935' }],
          },
        },
      });
    }
    if (/^\/api\/v1\/[^/]+\/launch\/mode$/.test(p)) {
      return sendJson(res, 200, { content: [], page: { number: 1, size: 50, totalElements: 0, totalPages: 1 } });
    }
    const launchSingle = /^\/api\/v1\/([^/]+)\/launch\/(\d+)$/.exec(p);
    if (launchSingle) {
      const hit = (fx.launchesByProject[decodeURIComponent(launchSingle[1])] ?? []).find((l) => l.id === Number(launchSingle[2]));
      return hit ? sendJson(res, 200, hit) : sendJson(res, 404, { message: 'Not found' });
    }
    const launchList = /^\/api\/v1\/([^/]+)\/launch$/.exec(p);
    if (launchList) {
      const proj = decodeURIComponent(launchList[1]);
      let list = [...(fx.launchesByProject[proj] ?? [])];
      const eqStatus = url.searchParams.get('filter.eq.status');
      if (eqStatus) list = list.filter((l) => l.status === eqStatus);
      list.sort((a, b) => Date.parse(b.endTime ?? b.startTime) - Date.parse(a.endTime ?? a.startTime));
      return sendJson(res, 200, { content: list, page: { number: 1, size: 100, totalElements: list.length, totalPages: 1 } });
    }
    const itemHist = /^\/api\/v1\/([^/]+)\/item\/history$/.exec(p);
    if (itemHist) {
      return sendJson(res, 200, { content: [], page: { number: 1, size: 30, totalElements: 0, totalPages: 1 } });
    }
    const itemList = /^\/api\/v1\/([^/]+)\/item$/.exec(p);
    if (itemList) {
      const proj = decodeURIComponent(itemList[1]);
      const lid = Number(url.searchParams.get('filter.eq.launchId') || 0);
      const items = fx.itemsByProject[proj]?.get(lid) ?? [];
      return sendJson(res, 200, { content: items, page: { number: 1, size: 200, totalElements: items.length, totalPages: 1 } });
    }
    if (/^\/api\/v1\/[^/]+\/log/.test(p)) {
      return sendJson(res, 200, { content: [], page: { number: 1, size: 50, totalElements: 0, totalPages: 1 } });
    }
    sendJson(res, 404, { error: 'not_found', path: p });
  });
  return server;
}

/**
 * Same-origin host shell mimicking ReportPortal 5.15.6's REMOTE `projectPages` sandboxed iframe:
 *   GET /ui/ -> HTML with <iframe id="rp-plugin-frame" src="/portfolio/?embed=rp" sandbox="allow-same-origin allow-scripts allow-popups">
 *   GET /portfolio/* -> proxied to the compiled Portfolio BFF.
 */
function startHostProxy(bffPort) {
  const hostHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>ReportPortal Host Shell</title>
  <style>
    html, body { margin: 0; padding: 0; height: 100%; overflow: hidden; }
    #rp-plugin-frame { display: block; width: 100%; height: 100vh; border: 0; }
  </style>
</head>
<body>
  <iframe
    id="rp-plugin-frame"
    src="/portfolio/?embed=rp"
    sandbox="allow-same-origin allow-scripts allow-popups"
    title="Quality Intelligence Plugin"
  ></iframe>
</body>
</html>`;

  return createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (url.pathname === '/ui' || url.pathname === '/ui/') {
      const buf = Buffer.from(hostHtml);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': buf.length });
      res.end(buf);
      return;
    }
    const proxyReq = httpRequest(
      {
        hostname: '127.0.0.1',
        port: bffPort,
        path: req.url,
        method: req.method,
        headers: { ...req.headers, host: `127.0.0.1:${bffPort}` },
      },
      (proxyRes) => {
        res.writeHead(proxyRes.statusCode ?? 502, proxyRes.headers);
        proxyRes.pipe(res);
      },
    );
    proxyReq.on('error', (err) => {
      res.writeHead(502, { 'Content-Type': 'text/plain' });
      res.end(String(err));
    });
    req.pipe(proxyReq);
  });
}

// ------------------------------------------------------------------ Chrome CDP Harness

class CdpSession {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.consoleErrors = [];
    this.pageErrors = [];
    ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id) {
        const p = this.pending.get(m.id);
        if (p) {
          this.pending.delete(m.id);
          if (m.error) p.reject(new Error(`${p.method}: ${m.error.message}`));
          else p.resolve(m.result);
        }
      } else {
        if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
          this.consoleErrors.push(m.params.args.map((a) => a.value ?? a.description ?? '').join(' '));
        }
        if (m.method === 'Runtime.exceptionThrown') {
          this.pageErrors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
        }
      }
    });
  }
  send(method, params = {}) {
    return new Promise((resolvePromise, rejectPromise) => {
      const id = ++this.id;
      this.pending.set(id, { resolve: resolvePromise, reject: rejectPromise, method });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async evalTop(expr) {
    const r = await this.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result?.value;
  }
  /** Evaluates JS inside the plugin iframe (`#rp-plugin-frame`). */
  async evalFrame(fnBody) {
    const wrapped = `(() => {
      const frame = document.getElementById('rp-plugin-frame');
      if (!frame || !frame.contentWindow || !frame.contentDocument) throw new Error('Plugin iframe not mounted');
      const win = frame.contentWindow;
      const doc = frame.contentDocument;
      return (${fnBody})(win, doc);
    })()`;
    return this.evalTop(wrapped);
  }
  async waitForFrame(predicateBody, label, timeoutMs = 10000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      try {
        const ok = await this.evalFrame(predicateBody);
        if (ok) return;
      } catch {
        // iframe still loading
      }
      await sleep(60);
    }
    const diag = await this.evalFrame(`(win, doc) => ({
      href: win.location.href,
      hash: win.location.hash,
      scrollY: win.scrollY,
      activeTag: doc.activeElement?.tagName,
      activeId: doc.activeElement?.id || null,
      text: doc.body?.innerText?.slice(0, 400),
    })`).catch((e) => ({ error: String(e) }));
    throw new Error(`Timed out waiting for [${label}]: ${JSON.stringify(diag)}`);
  }
  /** Performs a real Chrome pointer click on an element inside the plugin iframe. */
  async clickInFrame(findElementBody, label) {
    const box = await this.evalFrame(`(win, doc) => {
      const el = (${findElementBody})(win, doc);
      if (!el) return null;
      el.scrollIntoView({ block: 'center', inline: 'nearest' });
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
    }`);
    if (!box || box.w === 0 || box.h === 0) {
      throw new Error(`Cannot click [${label}]: element missing or zero-size (${JSON.stringify(box)})`);
    }
    const frameOffset = await this.evalTop(`(() => {
      const r = document.getElementById('rp-plugin-frame').getBoundingClientRect();
      return { x: r.left, y: r.top };
    })()`);
    const x = frameOffset.x + box.x;
    const y = frameOffset.y + box.y;
    await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
    await sleep(80);
  }
  /** Navigates one step back in the real Chrome tab session history (same as browser Back button). */
  async browserBack() {
    const hist = await this.send('Page.getNavigationHistory');
    if (hist.currentIndex <= 0) {
      throw new Error(`Cannot navigate Back: currentIndex=${hist.currentIndex}`);
    }
    const prevEntry = hist.entries[hist.currentIndex - 1];
    await this.send('Page.navigateToHistoryEntry', { entryId: prevEntry.id });
    await sleep(140);
  }
  close() {
    try {
      this.ws.close();
    } catch {}
  }
}

async function openFreshTab(dbgPort, hostBaseUrl) {
  const created = await (await fetch(`http://127.0.0.1:${dbgPort}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = new WebSocket(created.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.addEventListener('open', res, { once: true });
    ws.addEventListener('error', rej, { once: true });
  });
  const cdp = new CdpSession(ws);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: VIEWPORT.width,
    height: VIEWPORT.height,
    deviceScaleFactor: 2,
    mobile: false,
  });

  // Seed RP auth token in same-origin localStorage, clear sessionStorage so every test starts cleanly.
  await cdp.send('Page.navigate', { url: `${hostBaseUrl}/ui/#qi-ui-stress-validation/plugin/portfolio` });
  await cdp.waitForFrame(`(win, doc) => !!doc.getElementById('auth-title') || !!doc.querySelector('.page--overview')`, 'initial plugin mount');
  await cdp.evalFrame(`(win) => {
    win.localStorage.setItem('token', JSON.stringify({ type: 'Bearer', value: ${JSON.stringify(TOKEN)} }));
    win.sessionStorage.clear();
  }`);
  await cdp.send('Page.navigate', { url: `${hostBaseUrl}/ui/#qi-ui-stress-validation/plugin/portfolio` });
  await cdp.send('Page.reload', {});
  await cdp.waitForFrame(
    `(win, doc) => !!doc.querySelector('.page--overview') && !!doc.querySelector('.view-switch')`,
    'portfolio overview loaded',
  );
  return {
    cdp,
    close: async () => {
      const errs = [...cdp.consoleErrors, ...cdp.pageErrors];
      cdp.close();
      await fetch(`http://127.0.0.1:${dbgPort}/json/close/${created.id}`).catch(() => {});
      if (errs.length > 0) {
        throw new Error(`Unexpected browser console/page errors: ${JSON.stringify(errs)}`);
      }
    },
  };
}

// ------------------------------------------------------------------ Shared UI Drivers & Assertions

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function configureStreamsNotCountedFlatName(cdp, envValue) {
  // 1. Streams view
  const isStreams = await cdp.evalFrame(`(win, doc) => {
    const btns = [...doc.querySelectorAll('.view-switch button')];
    return btns[1]?.getAttribute('aria-pressed') === 'true';
  }`);
  if (!isStreams) {
    await cdp.clickInFrame(`(win, doc) => doc.querySelectorAll('.view-switch button')[1]`, 'Streams view button');
    await cdp.waitForFrame(`(win, doc) => doc.querySelectorAll('.view-switch button')[1]?.getAttribute('aria-pressed') === 'true'`, 'Streams view active');
  }

  // 2. Not counted table filter
  const notCountedOn = await cdp.evalFrame(`(win, doc) => doc.querySelector('[data-testid="filter-not-counted"]')?.getAttribute('aria-pressed') === 'true'`);
  if (!notCountedOn) {
    await cdp.clickInFrame(`(win, doc) => doc.querySelector('[data-testid="filter-not-counted"]')`, 'Not counted filter');
    await cdp.waitForFrame(`(win, doc) => doc.querySelector('[data-testid="filter-not-counted"]')?.getAttribute('aria-pressed') === 'true'`, 'Not counted active');
  }

  // 3. Flat (group=none)
  await cdp.evalFrame(`(win, doc) => {
    const sel = doc.querySelector('.table-sort select[aria-label="Group rows by"]');
    if (!sel) throw new Error('Group rows by select not found');
    if (sel.value !== 'none') {
      const setter = Object.getOwnPropertyDescriptor(win.HTMLSelectElement.prototype, 'value').set;
      setter.call(sel, 'none');
      sel.dispatchEvent(new win.Event('change', { bubbles: true }));
    }
  }`);
  await cdp.waitForFrame(`(win, doc) => doc.querySelector('.table-sort select[aria-label="Group rows by"]')?.value === 'none'`, 'Group=none');

  // 4. Sort: Name
  await cdp.evalFrame(`(win, doc) => {
    const sel = doc.querySelector('.table-sort select[aria-label="Sort by"]');
    if (!sel) throw new Error('Sort by select not found');
    if (sel.value !== 'name') {
      const setter = Object.getOwnPropertyDescriptor(win.HTMLSelectElement.prototype, 'value').set;
      setter.call(sel, 'name');
      sel.dispatchEvent(new win.Event('change', { bubbles: true }));
    }
  }`);
  await cdp.waitForFrame(`(win, doc) => doc.querySelector('.table-sort select[aria-label="Sort by"]')?.value === 'name'`, 'Sort=name');

  // 5. Global Environment scope filter
  await setGlobalEnvFilter(cdp, envValue);
}

async function setGlobalEnvFilter(cdp, envValue) {
  // Remove any active env chip first via real click
  const existingChips = await cdp.evalFrame(`(win, doc) =>
    [...doc.querySelectorAll('.scope-selected .scope-chip')].map((el) => el.textContent.trim())
  `);
  for (const label of existingChips) {
    if (['SIT', 'UAT', 'Pre-Prod', 'Staging'].includes(label) && label !== envValue) {
      await cdp.clickInFrame(
        `(win, doc) => [...doc.querySelectorAll('.scope-selected .scope-chip')].find((el) => el.textContent.trim() === ${JSON.stringify(label)})`,
        `remove env chip ${label}`,
      );
      await sleep(80);
    }
  }
  const alreadySelected = await cdp.evalFrame(`(win, doc) =>
    [...doc.querySelectorAll('.scope-selected .scope-chip')].some((el) => el.textContent.trim() === ${JSON.stringify(envValue)})
  `);
  if (!alreadySelected) {
    // Open Environment FilterMenu via real click
    await cdp.clickInFrame(
      `(win, doc) => [...doc.querySelectorAll('.scope-tools .fmenu > button')].find((b) => b.textContent.includes('Environment'))`,
      'Environment filter menu button',
    );
    await cdp.waitForFrame(`(win, doc) => !!doc.querySelector('.fmenu__pop')`, 'Environment filter menu open');
    await cdp.clickInFrame(
      `(win, doc) => [...doc.querySelectorAll('.fmenu__pop label')].find((l) => l.textContent.trim().startsWith(${JSON.stringify(envValue)}))`,
      `Environment option ${envValue}`,
    );
    // Close menu by clicking button again
    await cdp.clickInFrame(
      `(win, doc) => [...doc.querySelectorAll('.scope-tools .fmenu > button')].find((b) => b.textContent.includes('Environment'))`,
      'Close Environment filter menu',
    );
    await cdp.waitForFrame(
      `(win, doc) => new URLSearchParams(win.location.hash.split('?')[1] || '').get('env') === ${JSON.stringify(envValue)}`,
      `env=${envValue} applied`,
    );
  }
}

async function capturePortfolioSnapshot(cdp) {
  return cdp.evalFrame(`(win, doc) => {
    const hash = win.location.hash || '#/';
    const q = new URLSearchParams(hash.split('?')[1] || '');
    const viewBtns = [...doc.querySelectorAll('.view-switch button')];
    const activeView = viewBtns[1]?.getAttribute('aria-pressed') === 'true' ? 'streams' : 'projects';
    const notCountedPressed = doc.querySelector('[data-testid="filter-not-counted"]')?.getAttribute('aria-pressed') === 'true';
    const groupValue = doc.querySelector('.table-sort select[aria-label="Group rows by"]')?.value ?? null;
    const sortValue = doc.querySelector('.table-sort select[aria-label="Sort by"]')?.value ?? null;
    const resultCount = doc.querySelector('.result-count')?.textContent?.trim() ?? null;
    const scopeChips = [...doc.querySelectorAll('.scope-selected .scope-chip')].map((el) => el.textContent.trim());
    const orderedStreams = [...doc.querySelectorAll('table.dtable tbody tr.drow a.detail-link')].map((a) => {
      const href = a.getAttribute('href') || '';
      const m = /^#\\/p\\/([^/?]+)\\/([^/?]+)/.exec(href);
      return {
        streamKey: m ? decodeURIComponent(m[1]) + '/' + decodeURIComponent(m[2]) : href,
        href,
        id: a.id || null,
        rowTitle: a.closest('tr')?.querySelector('th .row-title')?.textContent?.replace(/\\s+/g, ' ').trim() ?? '',
      };
    });
    const active = doc.activeElement;
    return {
      hash,
      envParam: q.get('env') ?? '',
      panelParam: q.get('panel') ?? '',
      panelOpen: !!doc.querySelector('aside.cx'),
      activeView,
      notCountedPressed,
      groupValue,
      sortValue,
      resultCount,
      scopeChips,
      orderedStreams,
      scrollY: Math.round(win.scrollY),
      scrollHeight: doc.documentElement.scrollHeight,
      clientHeight: win.innerHeight,
      activeElement: active
        ? {
            tag: active.tagName,
            id: active.id || null,
            className: typeof active.className === 'string' ? active.className : '',
            href: active.getAttribute?.('href') ?? null,
            text: (active.textContent?.replace(/\\s+/g, ' ').trim() ?? '').slice(0, 80),
          }
        : null,
    };
  }`);
}

async function scrollToStreamDetailAndRecord(cdp, project, streamId) {
  const detailHref = `#/p/${encodeURIComponent(project)}/${encodeURIComponent(streamId)}`;
  await cdp.evalFrame(`(win, doc) => {
    const a = doc.querySelector('a.detail-link[href=${JSON.stringify(detailHref)}]');
    if (!a) throw new Error('Stream detail link not found: ' + ${JSON.stringify(detailHref)});
    const rect = a.getBoundingClientRect();
    const targetY = Math.max(0, Math.round(win.scrollY + rect.top - win.innerHeight / 2));
    win.scrollTo({ top: targetY, behavior: 'auto' });
  }`);
  await sleep(80);
  const state = await capturePortfolioSnapshot(cdp);
  const sourceLink = state.orderedStreams.find((r) => r.href === detailHref);
  assert(sourceLink, `Expected stream ${project}/${streamId} in starting list, got: ${JSON.stringify(state.orderedStreams)}`);
  assert(
    state.scrollY > 80,
    `Expected non-trivial starting scrollY (>80) so scroll restoration is meaningfully tested, got scrollY=${state.scrollY} (scrollHeight=${state.scrollHeight}, clientHeight=${state.clientHeight})`,
  );
  return { state, sourceLink };
}

function assertPortfolioRestored(actual, expected, expectedFocus, label) {
  assert(actual.hash === expected.hash, `[${label}] hash mismatch: got ${actual.hash}, expected ${expected.hash}`);
  assert(actual.activeView === expected.activeView, `[${label}] view mismatch: got ${actual.activeView}, expected ${expected.activeView}`);
  assert(actual.envParam === expected.envParam, `[${label}] env mismatch: got ${actual.envParam}, expected ${expected.envParam}`);
  assert(actual.notCountedPressed === expected.notCountedPressed, `[${label}] Not counted mismatch: got ${actual.notCountedPressed}, expected ${expected.notCountedPressed}`);
  assert(actual.groupValue === expected.groupValue, `[${label}] group mismatch: got ${actual.groupValue}, expected ${expected.groupValue}`);
  assert(actual.sortValue === expected.sortValue, `[${label}] sort mismatch: got ${actual.sortValue}, expected ${expected.sortValue}`);
  assert(actual.resultCount === expected.resultCount, `[${label}] resultCount mismatch: got ${actual.resultCount}, expected ${expected.resultCount}`);
  assert(
    JSON.stringify(actual.orderedStreams.map((r) => r.streamKey)) === JSON.stringify(expected.orderedStreams.map((r) => r.streamKey)),
    `[${label}] ordered stream IDs mismatch: got ${JSON.stringify(actual.orderedStreams.map((r) => r.streamKey))}, expected ${JSON.stringify(expected.orderedStreams.map((r) => r.streamKey))}`,
  );
  const scrollDelta = Math.abs(actual.scrollY - expected.scrollY);
  assert(
    scrollDelta <= SCROLL_TOLERANCE_PX,
    `[${label}] scrollY mismatch: got ${actual.scrollY}, expected ${expected.scrollY} (delta=${scrollDelta}px > ±${SCROLL_TOLERANCE_PX}px)`,
  );
  assert(
    actual.activeElement && actual.activeElement.tag === 'A',
    `[${label}] focus lost inside plugin: activeElement=${JSON.stringify(actual.activeElement)}, expected ${JSON.stringify(expectedFocus)}`,
  );
  if (expectedFocus.id) {
    assert(
      actual.activeElement.id === expectedFocus.id,
      `[${label}] focused element id mismatch: got ${actual.activeElement.id} (${actual.activeElement.href}), expected ${expectedFocus.id} (${expectedFocus.href})`,
    );
  }
  if (expectedFocus.href) {
    assert(
      actual.activeElement.href === expectedFocus.href,
      `[${label}] focused element href mismatch: got ${actual.activeElement.href}, expected ${expectedFocus.href}`,
    );
  }
}

async function waitForOverviewRestored(cdp, expectedHash, label) {
  await cdp.waitForFrame(`(win, doc) => !!doc.querySelector('.page--overview') && !!doc.querySelector('table.dtable')`, `${label}: overview rendered`);
  // Wait briefly for the post-mount scroll & focus restoration timer to settle.
  await sleep(160);
  return capturePortfolioSnapshot(cdp);
}

// ------------------------------------------------------------------ Scenarios

/**
 * Runs the shared SIT -> risk/VaR TI -> return -> switch UAT -> trading/FIX Stream detail -> Investigate
 * setup without resetting storage/state between SIT and UAT, then returns the captured UAT baseline
 * and pre-click Project Portfolio link href.
 */
async function runSitThenUatTwoHopSetup(cdp, sitReturnVia) {
  // 1. Streams -> Not counted -> Flat -> Name -> SIT
  await configureStreamsNotCountedFlatName(cdp, 'SIT');
  const sitStart = await capturePortfolioSnapshot(cdp);
  assert(sitStart.orderedStreams.length >= 2, `Expected SIT streams, got ${sitStart.orderedStreams.length}`);

  // Scroll to risk / VaR and click Investigate TI
  const varTiSelector = `[data-testid="investigate-ti-row-var-engine-regression-sit"]`;
  await cdp.evalFrame(`(win, doc) => {
    const el = doc.querySelector(${JSON.stringify(varTiSelector)});
    if (!el) throw new Error('risk/VaR Investigate TI link not found');
    const r = el.getBoundingClientRect();
    win.scrollTo({ top: Math.max(0, Math.round(win.scrollY + r.top - win.innerHeight / 2)), behavior: 'auto' });
  }`);
  await sleep(80);
  const sitBeforeTi = await capturePortfolioSnapshot(cdp);
  const varTiLink = await cdp.evalFrame(`(win, doc) => {
    const el = doc.querySelector(${JSON.stringify(varTiSelector)});
    return { id: el.id, href: el.getAttribute('href') };
  }`);

  await cdp.clickInFrame(`(win, doc) => doc.querySelector(${JSON.stringify(varTiSelector)})`, 'risk/VaR Investigate TI');
  await cdp.waitForFrame(
    `(win, doc) => !!doc.querySelector('[data-testid="pj-back-portfolio-link"]') && win.location.hash.startsWith('#/project/risk/failures')`,
    'risk/VaR failures page',
  );

  // Return to Portfolio from SIT TI (either via in-app link or browser Back)
  if (sitReturnVia === 'link') {
    await cdp.clickInFrame(`(win, doc) => doc.querySelector('[data-testid="pj-back-portfolio-link"]')`, 'Portfolio link from risk/VaR');
  } else {
    await cdp.browserBack();
  }
  const sitAfterReturn = await waitForOverviewRestored(cdp, sitBeforeTi.hash, 'SIT return');
  assertPortfolioRestored(sitAfterReturn, sitBeforeTi, varTiLink, `SIT TI return (${sitReturnVia})`);

  // 2. WITHOUT resetting state, switch global env to UAT
  await setGlobalEnvFilter(cdp, 'UAT');
  const { state: uatBefore, sourceLink: fixDetailLink } = await scrollToStreamDetailAndRecord(
    cdp,
    'trading',
    'fix-gateway-conformance-uat',
  );

  // 3. Click FIX row's Stream detail -> verify StreamView -> click Investigate
  await cdp.clickInFrame(
    `(win, doc) => doc.querySelector('a.detail-link[href="#/p/trading/fix-gateway-conformance-uat"]')`,
    'FIX Stream detail link',
  );
  await cdp.waitForFrame(
    `(win, doc) => !!doc.querySelector('[data-testid="streamview-investigate-link"]') && win.location.hash.startsWith('#/p/trading/fix-gateway-conformance-uat')`,
    'FIX StreamView loaded',
  );
  const streamBackHrefBefore = await cdp.evalFrame(`(win, doc) => doc.querySelector('.crumbs__back')?.getAttribute('href')`);
  assert(
    streamBackHrefBefore === uatBefore.hash,
    `StreamView Portfolio breadcrumb mismatch before Investigate: got ${streamBackHrefBefore}, expected ${uatBefore.hash}`,
  );

  await cdp.clickInFrame(`(win, doc) => doc.querySelector('[data-testid="streamview-investigate-link"]')`, 'StreamView Investigate');
  await cdp.waitForFrame(
    `(win, doc) => !!doc.querySelector('[data-testid="pj-back-portfolio-link"]') && win.location.hash.startsWith('#/project/trading/')`,
    'trading/FIX Project Quality loaded',
  );
  // Wait for overview fetch + URL canonicalization (`replaceState`) to complete before checking!
  await cdp.waitForFrame(`(win, doc) => !!doc.querySelector('.pj-ctx-select')`, 'trading overview loaded');
  await sleep(160);

  const projectPortfolioHref = await cdp.evalFrame(
    `(win, doc) => doc.querySelector('[data-testid="pj-back-portfolio-link"]')?.getAttribute('href')`,
  );

  return { uatBefore, fixDetailLink, projectPortfolioHref };
}

async function scenario1_sitThenUat_inAppLink(dbgPort, hostBaseUrl) {
  const { cdp, close } = await openFreshTab(dbgPort, hostBaseUrl);
  try {
    const { uatBefore, fixDetailLink, projectPortfolioHref } = await runSitThenUatTwoHopSetup(cdp, 'link');
    const preClickMatches = projectPortfolioHref === uatBefore.hash;

    // Click the Project Portfolio link regardless so we can report the full post-click outcome on failure.
    await cdp.clickInFrame(`(win, doc) => doc.querySelector('[data-testid="pj-back-portfolio-link"]')`, 'Project Portfolio link');
    const restored = await waitForOverviewRestored(cdp, uatBefore.hash, 'UAT in-app return');

    assert(
      preClickMatches,
      `[Path A pre-click] Project Portfolio link targets wrong hash before click: got ${projectPortfolioHref}, expected ${uatBefore.hash} (post-click landed on ${restored.hash}, focused=${JSON.stringify(restored.activeElement)})`,
    );
    assert(fixDetailLink.id, `[Path A] FIX Stream detail link must have a unique DOM id for focus restoration`);
    assertPortfolioRestored(restored, uatBefore, fixDetailLink, 'Path A (in-app Portfolio link)');
    return {
      preClickHref: projectPortfolioHref,
      restoredHash: restored.hash,
      scrollBefore: uatBefore.scrollY,
      scrollAfter: restored.scrollY,
      focusedId: restored.activeElement?.id,
      focusedHref: restored.activeElement?.href,
      rows: restored.orderedStreams.map((r) => r.streamKey),
    };
  } finally {
    await close();
  }
}

async function scenario2_sitThenUat_browserBackTwice(dbgPort, hostBaseUrl) {
  const { cdp, close } = await openFreshTab(dbgPort, hostBaseUrl);
  try {
    const { uatBefore, fixDetailLink, projectPortfolioHref } = await runSitThenUatTwoHopSetup(cdp, 'back');

    // Back #1: MUST land on Stream detail first (and StreamView breadcrumb must still target UAT!)
    await cdp.browserBack();
    await cdp.waitForFrame(
      `(win, doc) => !!doc.querySelector('[data-testid="streamview-investigate-link"]') && win.location.hash.startsWith('#/p/trading/fix-gateway-conformance-uat')`,
      'Back #1 lands on Stream detail',
    );
    const streamBackHrefAfterBack1 = await cdp.evalFrame(`(win, doc) => doc.querySelector('.crumbs__back')?.getAttribute('href')`);

    // Back #2: MUST land on the original UAT Portfolio list with scroll & FIX Stream detail focus!
    await cdp.browserBack();
    const restored = await waitForOverviewRestored(cdp, uatBefore.hash, 'Back #2 lands on UAT Portfolio');

    const issues = [];
    if (projectPortfolioHref !== uatBefore.hash) {
      issues.push(`pre-back Project Portfolio link=${projectPortfolioHref} (expected ${uatBefore.hash})`);
    }
    if (streamBackHrefAfterBack1 !== uatBefore.hash) {
      issues.push(`Back #1 StreamView breadcrumb=${streamBackHrefAfterBack1} (expected ${uatBefore.hash})`);
    }
    if (!fixDetailLink.id) {
      issues.push('FIX Stream detail link missing unique DOM id');
    }
    try {
      assertPortfolioRestored(restored, uatBefore, fixDetailLink, 'Path B (Browser Back x2)');
    } catch (e) {
      issues.push(e instanceof Error ? e.message : String(e));
    }
    assert(issues.length === 0, issues.join(' | '));
    return {
      preBackProjectHref: projectPortfolioHref,
      back1StreamBreadcrumbHref: streamBackHrefAfterBack1,
      restoredHash: restored.hash,
      scrollBefore: uatBefore.scrollY,
      scrollAfter: restored.scrollY,
      focusedId: restored.activeElement?.id,
      focusedHref: restored.activeElement?.href,
      rows: restored.orderedStreams.map((r) => r.streamKey),
    };
  } finally {
    await close();
  }
}

async function scenario3_cleanStart(dbgPort, hostBaseUrl) {
  // 3a: Clean start -> UAT -> FIX Stream detail -> Investigate -> in-app Portfolio link
  const runClean = async (mode) => {
    const { cdp, close } = await openFreshTab(dbgPort, hostBaseUrl);
    try {
      await configureStreamsNotCountedFlatName(cdp, 'UAT');
      const { state: uatBefore, sourceLink: fixDetailLink } = await scrollToStreamDetailAndRecord(
        cdp,
        'trading',
        'fix-gateway-conformance-uat',
      );
      await cdp.clickInFrame(`(win, doc) => doc.querySelector('a.detail-link[href="#/p/trading/fix-gateway-conformance-uat"]')`, 'FIX Stream detail');
      await cdp.waitForFrame(`(win, doc) => !!doc.querySelector('[data-testid="streamview-investigate-link"]')`, 'StreamView');
      await cdp.clickInFrame(`(win, doc) => doc.querySelector('[data-testid="streamview-investigate-link"]')`, 'Investigate');
      await cdp.waitForFrame(`(win, doc) => !!doc.querySelector('[data-testid="pj-back-portfolio-link"]') && !!doc.querySelector('.pj-ctx-select')`, 'Project Quality');
      await sleep(140);

      const href = await cdp.evalFrame(`(win, doc) => doc.querySelector('[data-testid="pj-back-portfolio-link"]')?.getAttribute('href')`);
      assert(href === uatBefore.hash, `[Clean start ${mode}] Portfolio link mismatch: got ${href}, expected ${uatBefore.hash}`);

      if (mode === 'link') {
        await cdp.clickInFrame(`(win, doc) => doc.querySelector('[data-testid="pj-back-portfolio-link"]')`, 'Portfolio link');
      } else {
        await cdp.browserBack();
        await cdp.waitForFrame(`(win, doc) => !!doc.querySelector('[data-testid="streamview-investigate-link"]')`, 'Clean start Back #1 StreamView');
        await cdp.browserBack();
      }
      const restored = await waitForOverviewRestored(cdp, uatBefore.hash, `Clean start ${mode}`);
      assertPortfolioRestored(restored, uatBefore, fixDetailLink, `Clean start (${mode})`);
      return { mode, scrollDelta: Math.abs(restored.scrollY - uatBefore.scrollY), focusedId: restored.activeElement?.id };
    } finally {
      await close();
    }
  };
  const linkRes = await runClean('link');
  const backRes = await runClean('back');

  // 3b: Direct deep-link into Project Quality with no prior Portfolio navigation -> Portfolio link is `#/`
  const { cdp, close } = await openFreshTab(dbgPort, hostBaseUrl);
  try {
    await cdp.evalFrame(`(win) => { win.location.hash = '#/project/trading/overview?scope=stream%3Afix-gateway-conformance-uat'; }`);
    await cdp.waitForFrame(`(win, doc) => !!doc.querySelector('[data-testid="pj-back-portfolio-link"]')`, 'Direct project mount');
    const href = await cdp.evalFrame(`(win, doc) => doc.querySelector('[data-testid="pj-back-portfolio-link"]')?.getAttribute('href')`);
    assert(href === '#/', `[Clean direct project] Expected fallback '#/', got ${href}`);
    return { linkRes, backRes, directFallbackHref: href };
  } finally {
    await close();
  }
}

async function scenario4_sameProjectStreamSwitching(dbgPort, hostBaseUrl) {
  // 4a: Sequential within project `trading`: trading/OMS (SIT) TI -> return -> switch UAT -> trading/FIX Stream detail -> Investigate -> return (link & back)
  const runSameProjectSeq = async (returnMode) => {
    const { cdp, close } = await openFreshTab(dbgPort, hostBaseUrl);
    try {
      await configureStreamsNotCountedFlatName(cdp, 'SIT');
      const omsTiSel = `[data-testid="investigate-ti-row-oms-core-regression-sit"]`;
      await cdp.clickInFrame(`(win, doc) => doc.querySelector(${JSON.stringify(omsTiSel)})`, 'trading/OMS Investigate TI');
      await cdp.waitForFrame(`(win, doc) => !!doc.querySelector('[data-testid="pj-back-portfolio-link"]') && win.location.hash.startsWith('#/project/trading/failures')`, 'trading/OMS failures');
      await cdp.clickInFrame(`(win, doc) => doc.querySelector('[data-testid="pj-back-portfolio-link"]')`, 'Return from trading/OMS');
      await waitForOverviewRestored(cdp, '', 'SIT return from trading/OMS');

      // Switch to UAT (still project `trading`, different stream `fix-gateway-conformance-uat`)
      await setGlobalEnvFilter(cdp, 'UAT');
      const { state: uatBefore, sourceLink: fixDetailLink } = await scrollToStreamDetailAndRecord(
        cdp,
        'trading',
        'fix-gateway-conformance-uat',
      );
      await cdp.clickInFrame(`(win, doc) => doc.querySelector('a.detail-link[href="#/p/trading/fix-gateway-conformance-uat"]')`, 'trading/FIX Stream detail');
      await cdp.waitForFrame(`(win, doc) => !!doc.querySelector('[data-testid="streamview-investigate-link"]')`, 'trading/FIX StreamView');
      await cdp.clickInFrame(`(win, doc) => doc.querySelector('[data-testid="streamview-investigate-link"]')`, 'trading/FIX Investigate');
      await cdp.waitForFrame(`(win, doc) => !!doc.querySelector('[data-testid="pj-back-portfolio-link"]') && !!doc.querySelector('.pj-ctx-select')`, 'trading/FIX Project Quality');
      await sleep(140);

      const href = await cdp.evalFrame(`(win, doc) => doc.querySelector('[data-testid="pj-back-portfolio-link"]')?.getAttribute('href')`);
      assert(href === uatBefore.hash, `[Same-project seq ${returnMode}] Portfolio link reused stale trading/OMS SIT record: got ${href}, expected ${uatBefore.hash}`);

      if (returnMode === 'link') {
        await cdp.clickInFrame(`(win, doc) => doc.querySelector('[data-testid="pj-back-portfolio-link"]')`, 'Portfolio link');
      } else {
        await cdp.browserBack();
        await cdp.waitForFrame(`(win, doc) => !!doc.querySelector('[data-testid="streamview-investigate-link"]')`, 'Same-project Back #1 StreamView');
        await cdp.browserBack();
      }
      const restored = await waitForOverviewRestored(cdp, uatBefore.hash, `Same-project seq ${returnMode}`);
      assertPortfolioRestored(restored, uatBefore, fixDetailLink, `Same-project seq (${returnMode})`);
      return { returnMode, focusedId: restored.activeElement?.id };
    } finally {
      await close();
    }
  };
  const seqLink = await runSameProjectSeq('link');
  const seqBack = await runSameProjectSeq('back');

  // 4b: Consumed same-project record MUST NOT be reused on an unrelated direct navigation into another stream of `trading`
  const { cdp: cdpConsumed, close: closeConsumed } = await openFreshTab(dbgPort, hostBaseUrl);
  let consumedDirectHref = null;
  try {
    await configureStreamsNotCountedFlatName(cdpConsumed, 'SIT');
    await cdpConsumed.clickInFrame(`(win, doc) => doc.querySelector('[data-testid="investigate-ti-row-oms-core-regression-sit"]')`, 'trading/OMS TI');
    await cdpConsumed.waitForFrame(`(win, doc) => !!doc.querySelector('[data-testid="pj-back-portfolio-link"]')`, 'trading/OMS project');
    await cdpConsumed.clickInFrame(`(win, doc) => doc.querySelector('[data-testid="pj-back-portfolio-link"]')`, 'Return to SIT (consumes record)');
    await waitForOverviewRestored(cdpConsumed, '', 'SIT restored & consumed');

    // Unrelated direct navigation to another stream in the SAME project (`trading/FIX`)
    await cdpConsumed.evalFrame(`(win) => { win.location.hash = '#/project/trading/overview?scope=stream%3Afix-gateway-conformance-uat'; }`);
    await cdpConsumed.waitForFrame(`(win, doc) => !!doc.querySelector('[data-testid="pj-back-portfolio-link"]') && win.location.hash.includes('fix-gateway-conformance-uat')`, 'Direct trading/FIX');
    consumedDirectHref = await cdpConsumed.evalFrame(`(win, doc) => doc.querySelector('[data-testid="pj-back-portfolio-link"]')?.getAttribute('href')`);
    assert(
      consumedDirectHref === '#/',
      `[Same-project consumed direct] Stale consumed trading/OMS record was reused: got ${consumedDirectHref}, expected '#/'`,
    );
  } finally {
    await closeConsumed();
  }

  // 4c: Switching stream tab inside StreamView within `trading` (FIX UAT -> tab OMS SIT -> Investigate OMS -> return to UAT FIX)
  const { cdp: cdpTab, close: closeTab } = await openFreshTab(dbgPort, hostBaseUrl);
  let tabSwitchRes = null;
  try {
    await configureStreamsNotCountedFlatName(cdpTab, 'UAT');
    const { state: uatBefore, sourceLink: fixDetailLink } = await scrollToStreamDetailAndRecord(
      cdpTab,
      'trading',
      'fix-gateway-conformance-uat',
    );
    await cdpTab.clickInFrame(`(win, doc) => doc.querySelector('a.detail-link[href="#/p/trading/fix-gateway-conformance-uat"]')`, 'FIX Stream detail');
    await cdpTab.waitForFrame(`(win, doc) => !!doc.querySelector('.stabs')`, 'StreamView tabs');
    await cdpTab.clickInFrame(`(win, doc) => doc.querySelector('.stabs a[href="#/p/trading/oms-core-regression-sit"]')`, 'Switch to OMS tab in StreamView');
    await cdpTab.waitForFrame(`(win, doc) => win.location.hash.startsWith('#/p/trading/oms-core-regression-sit')`, 'OMS StreamView active');
    await cdpTab.clickInFrame(`(win, doc) => doc.querySelector('[data-testid="streamview-investigate-link"]')`, 'Investigate OMS from StreamView');
    await cdpTab.waitForFrame(`(win, doc) => !!doc.querySelector('[data-testid="pj-back-portfolio-link"]') && !!doc.querySelector('.pj-ctx-select')`, 'Project Quality OMS');
    await sleep(140);

    const href = await cdpTab.evalFrame(`(win, doc) => doc.querySelector('[data-testid="pj-back-portfolio-link"]')?.getAttribute('href')`);
    assert(href === uatBefore.hash, `[StreamView tab switch] Portfolio link mismatch: got ${href}, expected ${uatBefore.hash}`);
    await cdpTab.clickInFrame(`(win, doc) => doc.querySelector('[data-testid="pj-back-portfolio-link"]')`, 'Portfolio link after tab switch');
    const restored = await waitForOverviewRestored(cdpTab, uatBefore.hash, 'Return after StreamView tab switch');
    assertPortfolioRestored(restored, uatBefore, fixDetailLink, 'StreamView same-project tab switch');
    tabSwitchRes = { href, focusedId: restored.activeElement?.id };
  } finally {
    await closeTab();
  }

  return { seqLink, seqBack, consumedDirectHref, tabSwitchRes };
}

async function scenario5_directTiAndPanelReturns(dbgPort, hostBaseUrl) {
  // 5a: Direct TI return (both link & back)
  const runTi = async (mode) => {
    const { cdp, close } = await openFreshTab(dbgPort, hostBaseUrl);
    try {
      await configureStreamsNotCountedFlatName(cdp, 'SIT');
      const sel = `[data-testid="investigate-ti-row-var-engine-regression-sit"]`;
      await cdp.evalFrame(`(win, doc) => {
        const el = doc.querySelector(${JSON.stringify(sel)});
        const r = el.getBoundingClientRect();
        win.scrollTo({ top: Math.max(0, Math.round(win.scrollY + r.top - win.innerHeight / 2)), behavior: 'auto' });
      }`);
      await sleep(80);
      const before = await capturePortfolioSnapshot(cdp);
      const linkInfo = await cdp.evalFrame(`(win, doc) => {
        const el = doc.querySelector(${JSON.stringify(sel)});
        return { id: el.id, href: el.getAttribute('href') };
      }`);
      await cdp.clickInFrame(`(win, doc) => doc.querySelector(${JSON.stringify(sel)})`, 'Direct TI click');
      await cdp.waitForFrame(`(win, doc) => !!doc.querySelector('[data-testid="pj-back-portfolio-link"]') && (win.location.hash.includes('defect=TO_INVESTIGATE') || win.location.hash.includes('defect=ti001'))`, 'TI Failures');
      await sleep(120);
      const pjHref = await cdp.evalFrame(`(win, doc) => doc.querySelector('[data-testid="pj-back-portfolio-link"]')?.getAttribute('href')`);
      assert(pjHref === before.hash, `[Direct TI ${mode}] Portfolio link mismatch: got ${pjHref}, expected ${before.hash}`);
      if (mode === 'link') {
        await cdp.clickInFrame(`(win, doc) => doc.querySelector('[data-testid="pj-back-portfolio-link"]')`, 'Portfolio link');
      } else {
        await cdp.browserBack();
      }
      const after = await waitForOverviewRestored(cdp, before.hash, `Direct TI ${mode}`);
      assertPortfolioRestored(after, before, linkInfo, `Direct TI (${mode})`);
      return { mode, focusedId: after.activeElement?.id };
    } finally {
      await close();
    }
  };

  // 5b: Project details panel return (both link & back)
  const runPanel = async (mode) => {
    const { cdp, close } = await openFreshTab(dbgPort, hostBaseUrl);
    try {
      await configureStreamsNotCountedFlatName(cdp, 'UAT');
      // Open trading Project details panel via Management Attention button `#mrow-trading`
      await cdp.clickInFrame(`(win, doc) => doc.getElementById('mrow-trading')`, 'Open trading Project details panel');
      await cdp.waitForFrame(`(win, doc) => !!doc.querySelector('aside.cx') && !!doc.getElementById('panel-investigate-primary-stream')`, 'trading panel open');
      await sleep(80);
      const before = await capturePortfolioSnapshot(cdp);
      assert(before.panelParam === 'trading' && before.panelOpen, `[Panel ${mode}] Expected trading panel open`);
      const panelLinkInfo = await cdp.evalFrame(`(win, doc) => {
        const el = doc.getElementById('panel-investigate-primary-stream');
        return { id: el.id, href: el.getAttribute('href') };
      }`);

      await cdp.clickInFrame(`(win, doc) => doc.getElementById('panel-investigate-primary-stream')`, 'Panel Investigate primary stream');
      await cdp.waitForFrame(`(win, doc) => !!doc.querySelector('[data-testid="pj-back-portfolio-link"]') && !!doc.querySelector('.pj-ctx-select')`, 'Panel -> Project Quality');
      await sleep(140);
      const pjHref = await cdp.evalFrame(`(win, doc) => doc.querySelector('[data-testid="pj-back-portfolio-link"]')?.getAttribute('href')`);
      assert(pjHref === before.hash, `[Panel ${mode}] Portfolio link mismatch: got ${pjHref}, expected ${before.hash}`);

      if (mode === 'link') {
        await cdp.clickInFrame(`(win, doc) => doc.querySelector('[data-testid="pj-back-portfolio-link"]')`, 'Portfolio link from panel flow');
      } else {
        await cdp.browserBack();
      }
      const after = await waitForOverviewRestored(cdp, before.hash, `Panel return ${mode}`);
      assert(after.panelOpen && after.panelParam === 'trading', `[Panel ${mode}] Panel not reopened on return`);
      assertPortfolioRestored(after, before, panelLinkInfo, `Panel return (${mode})`);
      return { mode, focusedId: after.activeElement?.id, panelParam: after.panelParam };
    } finally {
      await close();
    }
  };

  return {
    tiLink: await runTi('link'),
    tiBack: await runTi('back'),
    panelLink: await runPanel('link'),
    panelBack: await runPanel('back'),
  };
}

// ------------------------------------------------------------------ Runner

async function main() {
  if (!existsSync(BFF_ENTRY)) throw new Error(`Missing compiled BFF at ${BFF_ENTRY}. Run 'npm run build' in bff/ first.`);
  if (!existsSync(join(STATIC_DIR, 'index.html'))) throw new Error(`Missing compiled UI at ${STATIC_DIR}. Run 'npm run build' in prototype/ first.`);

  const chromeBin = resolveChromeBinary();
  const fx = buildIsolatedFixture();
  const fakeRp = startFakeRp(fx);
  await new Promise((r) => fakeRp.listen(0, '127.0.0.1', r));
  const rpPort = fakeRp.address().port;

  const tmpDir = mkdtempSync(join(tmpdir(), 'qi-return-e2e-'));
  const cfgPath = join(tmpDir, 'streams.yaml');
  writeFileSync(cfgPath, fx.streamsYaml);

  const bffPort = 18940 + Math.floor(Math.random() * 400);
  const bffProc = spawn(process.execPath, [BFF_ENTRY], {
    env: {
      ...process.env,
      PORT: String(bffPort),
      HOST: '127.0.0.1',
      PORTFOLIO_CONFIG: cfgPath,
      STATIC_DIR,
      RP_UPSTREAM_URL: `http://127.0.0.1:${rpPort}`,
      RP_API_BASE_PATH: '/api',
      RP_PUBLIC_UI_URL: 'http://rp-2607.localhost:18080/ui/',
      CACHE_TTL_MS: '0',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const hostProxy = startHostProxy(bffPort);
  await new Promise((r) => hostProxy.listen(0, '127.0.0.1', r));
  const hostPort = hostProxy.address().port;
  const hostBaseUrl = `http://127.0.0.1:${hostPort}`;

  let chromeProc = null;
  const chromeProfile = mkdtempSync(join(tmpdir(), 'qi-return-chrome-'));

  try {
    // Wait for BFF ready
    let bffReady = false;
    for (let i = 0; i < 60; i += 1) {
      try {
        const r = await fetch(`http://127.0.0.1:${bffPort}/portfolio/healthz`);
        if (r.ok) {
          bffReady = true;
          break;
        }
      } catch {}
      await sleep(100);
    }
    if (!bffReady) throw new Error('Timed out waiting for compiled BFF /portfolio/healthz');

    const dbgPort = 9700 + Math.floor(Math.random() * 300);
    chromeProc = spawn(
      chromeBin,
      [
        '--headless=new',
        '--disable-gpu',
        '--no-first-run',
        '--no-default-browser-check',
        `--user-data-dir=${chromeProfile}`,
        `--remote-debugging-port=${dbgPort}`,
        '--accept-lang=en-GB',
        `--window-size=${VIEWPORT.width},${VIEWPORT.height}`,
        'about:blank',
      ],
      { stdio: 'ignore' },
    );

    let cdpReady = false;
    for (let i = 0; i < 60; i += 1) {
      try {
        const list = await (await fetch(`http://127.0.0.1:${dbgPort}/json/list`)).json();
        if (Array.isArray(list)) {
          cdpReady = true;
          break;
        }
      } catch {}
      await sleep(150);
    }
    if (!cdpReady) throw new Error('Timed out waiting for Chrome DevTools endpoint');

    console.log(`Source: isolated RP fixture + compiled bff/dist/index.mjs + prototype/dist (same-origin iframe ?embed=rp, viewport=${VIEWPORT.width}x${VIEWPORT.height}, scrollTolerance=±${SCROLL_TOLERANCE_PX}px)`);

    const cases = [
      ['1. SIT TI -> return -> UAT FIX Stream detail -> Investigate -> in-app Portfolio link', scenario1_sitThenUat_inAppLink],
      ['2. SIT TI -> return -> UAT FIX Stream detail -> Investigate -> Browser Back x2', scenario2_sitThenUat_browserBackTwice],
      ['3. Clean start (no prior SIT record) + direct project fallback', scenario3_cleanStart],
      ['4. Same-project stream switching (trading OMS -> FIX, consumed direct, StreamView tab switch)', scenario4_sameProjectStreamSwitching],
      ['5. Direct TI & Project details panel returns preserved (link + Back)', scenario5_directTiAndPanelReturns],
    ];

    let failures = 0;
    for (const [name, fn] of cases) {
      try {
        const detail = await fn(dbgPort, hostBaseUrl);
        console.log(`PASS  ${name}`);
        console.log(`      ${JSON.stringify(detail)}`);
      } catch (err) {
        failures += 1;
        console.error(`FAIL  ${name}`);
        console.error(`      ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    if (failures > 0) {
      console.error(`\nResult: ${cases.length - failures}/${cases.length} passed, ${failures} failed.`);
      process.exitCode = 1;
    } else {
      console.log(`\nResult: ${cases.length}/${cases.length} passed.`);
    }
  } finally {
    if (chromeProc) chromeProc.kill('SIGKILL');
    bffProc.kill('SIGKILL');
    hostProxy.close();
    fakeRp.close();
    await sleep(150);
    rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    rmSync(chromeProfile, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
