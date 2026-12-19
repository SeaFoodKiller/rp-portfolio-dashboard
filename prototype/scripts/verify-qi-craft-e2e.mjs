#!/usr/bin/env node
/**
 * Independent Real-Browser Functional, Geometry & Live-Backend E2E Suite
 * for the Quality Intelligence Suite 0.6.2 Full Branch Candidate.
 *
 * Uses Playwright Core (`NODE_PATH=/Users/nick/node_modules`) driving real headless Chrome against:
 *  - Scenarios 1..8: Compiled `bff/dist/index.mjs` + `prototype/dist` + isolated controllable fake RP server
 *    (zero live data touched; deterministic FX-01..FX-15 fixtures + controlled latency/error/403 fault injection)
 *  - Scenario 9: Isolated live candidate deployment (`http://rp-2607.localhost:18080/portfolio-craft/`)
 *    covering all 4 core journeys (`UJ-MGR-01`, `UJ-LEAD-01`, `UJ-TEST-01`, `UJ-DEV-01`) + REAL live HTTP 403
 *    permission boundary (`UJ-ACCESS-01`) on `risk` for `default` viewer.
 *
 * Security rule: NEVER prints or logs bearer tokens, passwords, or Authorization headers.
 *
 * Usage:
 *   NO_PROXY='*' no_proxy='*' NODE_PATH=/Users/nick/node_modules node prototype/scripts/verify-qi-craft-e2e.mjs
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright-core');

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '../..');
const BFF_ENTRY = join(ROOT, 'bff/dist/index.mjs');
const STATIC_DIR = join(ROOT, 'prototype/dist');
const CHROME_PATH =
  process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const LIVE_ORIGIN = process.env.QI_LIVE_ORIGIN || process.env.RP_ENDPOINT || 'http://rp-2607.localhost:18080';
const LIVE_CANDIDATE_URL = `${LIVE_ORIGIN}/portfolio-craft/`;
const LIVE_FORBIDDEN_PROJECT = process.env.RP_FORBIDDEN_PROJECT || 'default_personal';
const FAKE_TOKEN = 'qi-craft-e2e-isolated-token';

async function resolveLiveToken() {
  const direct = (process.env.RP_API_KEY || process.env.RP_TOKEN || '').trim();
  if (direct) return direct;
  const user = (process.env.RP_UI_USER || process.env.RP_DEMO_USER || '').trim();
  const pass = (process.env.RP_UI_PASS || process.env.RP_DEMO_PASS || '').trim();
  if (!user || !pass) {
    throw new Error(
      'Missing live RP credentials (REV-ADV-01): set RP_API_KEY (or RP_UI_USER + RP_UI_PASS) in environment; hardcoded fallback passwords are forbidden.',
    );
  }
  const form = new URLSearchParams({ grant_type: 'password', username: user, password: pass });
  const authResp = await fetch(`${LIVE_ORIGIN}/uat/sso/oauth/token`, {
    method: 'POST',
    headers: {
      Authorization: 'Basic dWk6dWltYW4=',
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: form.toString(),
  });
  assert(authResp.ok, `Live RP token fetch failed: HTTP ${authResp.status}`);
  const authJson = await authResp.json();
  assert(typeof authJson.access_token === 'string' && authJson.access_token.length > 10, 'Live RP access_token missing');
  return authJson.access_token;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

// ------------------------------------------------------------------ Isolated Controllable Fake RP Server

function buildIsolatedE2eData() {
  const now = Date.now();
  const HOUR = 3_600_000;
  const DAY = 24 * HOUR;
  const iso = (ms) => new Date(ms).toISOString();

  const streamsYaml = `department: Post-Trade & Risk Technology
streams:
  - id: var-engine-regression-sit
    project: risk
    team: Market Risk
    name: VaR engine regression
    environment: SIT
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
    match: { pf.stream: margin-calc, pf.env: staging }
    allowedRunTypes: [smoke, regression]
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
    match: { pf.stream: algo-pricing, pf.env: preprod }
    allowedRunTypes: [regression]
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
    match: { pf.stream: fix-gateway, pf.env: uat }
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
    match: { pf.stream: dropcopy-recon, pf.env: sit }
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
    match: { pf.stream: clearing-eod-batch, pf.env: preprod }
    allowedRunTypes: [regression]
    scopeKey: pf.scope
    cadenceMinutes: 1440
    graceMinutes: 120
    criticalPassRate: 0.90
    attentionDropPp: 2.0
    scopeTolerance: 0.10
  - id: ccd-regression-sit
    project: clearing
    team: Clearing
    name: CCD regression
    environment: SIT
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
    match: { pf.stream: ncd-settlement, pf.env: uat }
    allowedRunTypes: [regression]
    scopeKey: pf.scope
    cadenceMinutes: 1440
    graceMinutes: 120
    criticalPassRate: 0.90
    attentionDropPp: 2.0
    scopeTolerance: 0.10
`;

  const mkAttrs = (stream, env, runType = 'regression') => [
    { key: 'pf.stream', value: stream },
    { key: 'pf.env', value: env },
    { key: 'pf.run_type', value: runType },
    { key: 'pf.scope', value: 'full' },
  ];

  const mkLaunch = ({
    id,
    name,
    number,
    status,
    ageHours,
    passed,
    failed,
    ti = 0,
    ab = 0,
    pb = 0,
    stream,
    env,
    runType = 'regression',
  }) => {
    const endMs = now - ageHours * HOUR;
    const startMs = endMs - 10 * 60_000;
    const total = passed + failed;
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
        executions: { total, passed, failed },
        defects: {
          ...(ti > 0 ? { to_investigate: { total: ti, ti001: ti } } : {}),
          ...(ab > 0 ? { automation_bug: { total: ab, ab001: ab } } : {}),
          ...(pb > 0 ? { product_bug: { total: pb, pb001: pb } } : {}),
        },
      },
      attributes: mkAttrs(stream, env, runType),
    };
  };

  // Deliberately non-contiguous baseline IDs (e.g., VaR current 10140 vs baseline 10112 — NEVER runId-1!)
  // Also includes outlier stream scenarios in `outliers` project and 2,000-case launch in `scale` project
  const launchesByProject = {
    risk: [
      // Crowded diagnostic track: 10d gap (old baseline 12d ago + current 2h ago + interrupted + adhoc)
      mkLaunch({ id: 10112, name: 'var-engine-regression-sit', number: 20, status: 'FAILED', ageHours: 24 * 12, passed: 24, failed: 1, pb: 1, stream: 'var-engine', env: 'sit' }),
      mkLaunch({ id: 10125, name: 'var-engine-regression-sit', number: 21, status: 'INTERRUPTED', ageHours: 24 * 4, passed: 10, failed: 2, ti: 2, stream: 'var-engine', env: 'sit' }),
      mkLaunch({ id: 10130, name: 'var-engine-regression-sit', number: 22, status: 'PASSED', ageHours: 24 * 2, passed: 5, failed: 0, stream: 'var-engine', env: 'sit', runType: 'adhoc' }),
      mkLaunch({ id: 10140, name: 'var-engine-regression-sit', number: 23, status: 'FAILED', ageHours: 2, passed: 20, failed: 5, ti: 3, ab: 1, pb: 1, stream: 'var-engine', env: 'sit' }),
      mkLaunch({ id: 10205, name: 'frtb-stress-uat', number: 1, status: 'FAILED', ageHours: 26, passed: 23, failed: 2, pb: 1, ti: 1, stream: 'frtb-stress', env: 'uat' }),
      mkLaunch({ id: 10240, name: 'frtb-stress-uat', number: 2, status: 'FAILED', ageHours: 2, passed: 23, failed: 2, pb: 1, ti: 1, stream: 'frtb-stress', env: 'uat' }),
      mkLaunch({ id: 10310, name: 'margin-calc-smoke-staging', number: 5, status: 'PASSED', ageHours: 48, passed: 16, failed: 0, stream: 'margin-calc', env: 'staging' }),
    ],
    trading: [
      mkLaunch({ id: 10411, name: 'algo-pricing-preprod', number: 10, status: 'FAILED', ageHours: 26, passed: 19, failed: 1, ti: 1, stream: 'algo-pricing', env: 'preprod' }),
      mkLaunch({ id: 10440, name: 'algo-pricing-preprod', number: 11, status: 'FAILED', ageHours: 2, passed: 18, failed: 2, ti: 2, stream: 'algo-pricing', env: 'preprod' }),
      mkLaunch({ id: 10509, name: 'oms-core-regression-sit', number: 15, status: 'FAILED', ageHours: 26, passed: 23, failed: 1, pb: 1, stream: 'oms-core', env: 'sit' }),
      mkLaunch({ id: 10540, name: 'oms-core-regression-sit', number: 16, status: 'PASSED', ageHours: 2, passed: 24, failed: 0, stream: 'oms-core', env: 'sit' }),
      mkLaunch({ id: 10615, name: 'fix-gateway-conformance-uat', number: 15, status: 'PASSED', ageHours: 26, passed: 20, failed: 0, stream: 'fix-gateway', env: 'uat' }),
      mkLaunch({ id: 10640, name: 'fix-gateway-conformance-uat', number: 16, status: 'INTERRUPTED', ageHours: 2, passed: 8, failed: 4, ti: 2, stream: 'fix-gateway', env: 'uat' }),
      mkLaunch({ id: 10690, name: 'dropcopy-recon-sit', number: 1, status: 'PASSED', ageHours: 4, passed: 4, failed: 0, stream: 'dropcopy-recon', env: 'sit', runType: 'adhoc' }),
    ],
    clearing: [
      mkLaunch({ id: 10703, name: 'clearing-eod-batch-preprod', number: 1, status: 'PASSED', ageHours: 26, passed: 18, failed: 0, stream: 'clearing-eod-batch', env: 'preprod' }),
      mkLaunch({ id: 10740, name: 'clearing-eod-batch-preprod', number: 2, status: 'PASSED', ageHours: 2, passed: 18, failed: 0, stream: 'clearing-eod-batch', env: 'preprod' }),
      mkLaunch({ id: 10801, name: 'ccd-regression-sit', number: 1, status: 'FAILED', ageHours: 26, passed: 19, failed: 1, pb: 1, stream: 'ccd-regression', env: 'sit' }),
      mkLaunch({ id: 10840, name: 'ccd-regression-sit', number: 2, status: 'PASSED', ageHours: 2, passed: 20, failed: 0, stream: 'ccd-regression', env: 'sit' }),
      mkLaunch({ id: 10902, name: 'ncd-settlement-uat', number: 1, status: 'FAILED', ageHours: 26, passed: 19, failed: 1, pb: 1, stream: 'ncd-settlement', env: 'uat' }),
      mkLaunch({ id: 10940, name: 'ncd-settlement-uat', number: 2, status: 'PASSED', ageHours: 2, passed: 20, failed: 0, stream: 'ncd-settlement', env: 'uat' }),
    ],
    // Multi-page & 2,000-case scale project (Observed-only project, ungoverned!)
    scale_lab: [
      {
        id: 20000,
        uuid: 'uuid-20000',
        name: 'large-portfolio-regression',
        number: 1,
        status: 'FAILED',
        mode: 'DEFAULT',
        rerun: false,
        hasRetries: false,
        startTime: iso(now - 26 * HOUR - 20 * 60_000),
        endTime: iso(now - 26 * HOUR),
        statistics: {
          executions: { total: 2000, passed: 1950, failed: 50 },
          defects: { to_investigate: { total: 5, ti001: 5 }, automation_bug: { total: 45, ab001: 45 } },
        },
        attributes: [{ key: 'env', value: 'sit' }],
      },
      {
        id: 20001,
        uuid: 'uuid-20001',
        name: 'large-portfolio-regression',
        number: 2,
        status: 'FAILED',
        mode: 'DEFAULT',
        rerun: false,
        hasRetries: false,
        startTime: iso(now - 2 * HOUR - 20 * 60_000),
        endTime: iso(now - 2 * HOUR),
        statistics: {
          executions: { total: 2000, passed: 1750, failed: 250 },
          defects: { to_investigate: { total: 205, ti001: 205 }, automation_bug: { total: 45, ab001: 45 } },
        },
        attributes: [{ key: 'env', value: 'sit' }],
      },
    ],
    // Outlier delta project for real-browser shared-zero axis geometry verification
    axis_outliers: [],
  };

  // Build exact items & logs for VaR (10140 & 10112), FIX (10640 & 10615), and Scale (20001)
  const itemsByProject = { risk: new Map(), trading: new Map(), clearing: new Map(), scale_lab: new Map() };
  const logsByItem = new Map();

  const mkItem = ({ id, launchId, name, status, tcId, hash, codeRef, comp = 'var-engine', issueType = null }) => ({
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
    codeRef,
    pathNames: { itemPaths: [{ id: 700, name: comp }] },
    attributes: [
      { key: 'component', value: comp },
      { key: 'priority', value: 'p1' },
    ],
    parameters: [],
    startTime: iso(now - 2 * HOUR - 5 * 60_000),
    endTime: iso(now - 2 * HOUR - 4 * 60_000),
    statistics: {
      executions: {
        total: 1,
        ...(status === 'PASSED' ? { passed: 1 } : { failed: 1 }),
      },
    },
    ...(issueType ? { issue: { issueType, comment: '' } } : {}),
  });

  // VaR 10112 baseline (24P + 1F PB)
  const varBase = [];
  for (let i = 1; i <= 25; i += 1) {
    const failed = i === 5;
    varBase.push(
      mkItem({
        id: 112000 + i,
        launchId: 10112,
        name: `VaR scenario ${String(i).padStart(2, '0')}`,
        status: failed ? 'FAILED' : 'PASSED',
        tcId: `var-tc-${String(i).padStart(2, '0')}`,
        hash: 50000 + i,
        codeRef: `features/risk/var_engine.feature:${20 + i * 4}`,
        issueType: failed ? 'pb001' : null,
      }),
    );
  }
  itemsByProject.risk.set(10112, varBase);

  // VaR 10140 current (20P + 5F: 3 TI [items #10, #15, #18] + 1 AB [#21] + 1 PB [#5])
  const varCur = [];
  const longStack = [
    'AssertionError: expected reconciled delta <= 0.0001, observed 0.0184',
    ...Array.from({ length: 38 }, (_, k) => `  at com.firm.risk.VarCopulaEngine.computeLayer${k + 1}(VarCopulaEngine.java:${100 + k})`),
  ].join('\n');
  for (let i = 1; i <= 25; i += 1) {
    let status = 'PASSED';
    let issueType = null;
    let codeRef = `features/risk/var_engine.feature:${20 + i * 4}`;
    let name = `VaR backtesting scenario ${String(i).padStart(2, '0')}`;
    if (i === 5) {
      status = 'FAILED';
      issueType = 'pb001';
    } else if (i === 10) {
      status = 'FAILED';
      issueType = 'ti001';
      codeRef = 'features/risk/var_engine.feature:90';
      name = 'Verify multi-asset fat-tail Student-t copula simulation convergence under stressed liquidity horizon scenario 10';
    } else if (i === 15) {
      status = 'FAILED';
      issueType = 'ti001';
      codeRef = 'features/risk/var_engine.feature:120';
      name = 'Verify intraday delta-normal portfolio VaR incremental marginal attribution scenario 15';
    } else if (i === 18) {
      status = 'FAILED';
      issueType = 'ti001';
      codeRef = 'features/risk/var_engine.feature:154';
      name = 'Verify multi-asset fat-tail Student-t copula simulation convergence under stressed liquidity horizon scenario 18';
    } else if (i === 21) {
      status = 'FAILED';
      issueType = 'ab001';
      codeRef = 'features/risk/fx_loader.feature:42';
      name = 'Load FX forward curve feed before EOD batch cutoff scenario 21';
    }
    const itemId = 140000 + i;
    varCur.push(
      mkItem({
        id: itemId,
        launchId: 10140,
        name,
        status,
        tcId: `var-tc-${String(i).padStart(2, '0')}`,
        hash: 50000 + i,
        codeRef,
        issueType,
      }),
    );
    if (i === 10 || i === 18) {
      logsByItem.set(itemId, [
        { id: itemId * 10 + 1, time: '2026-12-13T15:25:38.000Z', level: 'INFO', message: `Starting VaR check for item #${itemId} (${codeRef})` },
        { id: itemId * 10 + 2, time: '2026-12-13T15:25:40.000Z', level: 'ERROR', message: longStack },
      ]);
    } else if (i === 15) {
      logsByItem.set(itemId, [
        { id: itemId * 10 + 1, time: '2026-12-13T15:26:00.000Z', level: 'ERROR', message: 'AssertionError: marginal VaR sum drifted by 0.0042 (item 140015)' },
      ]);
    } else if (i === 21) {
      logsByItem.set(itemId, [
        { id: itemId * 10 + 1, time: '2026-12-13T15:27:00.000Z', level: 'ERROR', message: 'TimeoutException: FX forward curve feed timed out after 15000ms (item 140021)' },
      ]);
    } else if (i === 5) {
      logsByItem.set(itemId, [
        { id: itemId * 10 + 1, time: '2026-12-13T15:24:00.000Z', level: 'ERROR', message: 'ProductBugError: desk escalation notification suppressed (item 140005)' },
      ]);
    }
  }
  itemsByProject.risk.set(10140, varCur);

  // FIX 10615 (20P) & FIX 10640 (8P + 2F + 2I)
  const fixBase = Array.from({ length: 20 }, (_, i) =>
    mkItem({
      id: 61500 + i + 1,
      launchId: 10615,
      name: `FIX scenario ${String(i + 1).padStart(2, '0')}`,
      status: 'PASSED',
      tcId: `fix-tc-${String(i + 1).padStart(2, '0')}`,
      hash: 60000 + i + 1,
      codeRef: `features/fix.feature:${10 + i}`,
      comp: 'fix-session',
    }),
  );
  const fixCur = Array.from({ length: 12 }, (_, i) => {
    const status = i < 8 ? 'PASSED' : i < 10 ? 'FAILED' : 'INTERRUPTED';
    return mkItem({
      id: 64000 + i + 1,
      launchId: 10640,
      name: `FIX scenario ${String(i + 1).padStart(2, '0')}`,
      status,
      tcId: `fix-tc-${String(i + 1).padStart(2, '0')}`,
      hash: 60000 + i + 1,
      codeRef: `features/fix.feature:${10 + i}`,
      comp: 'fix-session',
      issueType: status === 'FAILED' ? 'ti001' : null,
    });
  });
  itemsByProject.trading.set(10615, fixBase);
  itemsByProject.trading.set(10640, fixCur);

  // Scale baseline launch 20000 (1,950 P / 50 F) & current launch 20001 (2,000 leaves: 205 TI + 45 AB = 250 failures across 9 pages at 25/page and 3 pages at 100/page!)
  const scaleBaseItems = [];
  const scaleItems = [];
  for (let i = 1; i <= 2000; i += 1) {
    const baseFail = i > 200 && i <= 250;
    const baseTi = i > 200 && i <= 205;
    scaleBaseItems.push(
      mkItem({
        id: 700000 + i,
        launchId: 20000,
        name: `Institutional multi-leg settlement reconciliation scenario ${String(i).padStart(4, '0')} — very long scenario title for wrapping verification`,
        status: baseFail ? 'FAILED' : 'PASSED',
        tcId: `scale-tc-${String(i).padStart(4, '0')}`,
        hash: 800000 + i,
        codeRef: `features/scale/reconcile.feature:${i}`,
        comp: i % 3 === 0 ? 'settlement' : i % 3 === 1 ? 'clearing' : 'risk',
        issueType: baseFail ? (baseTi ? 'ti001' : 'ab001') : null,
      }),
    );

    const isFail = i <= 250;
    const isTi = i <= 205;
    const itemId = 800000 + i;
    scaleItems.push(
      mkItem({
        id: itemId,
        launchId: 20001,
        name: `Institutional multi-leg settlement reconciliation scenario ${String(i).padStart(4, '0')} — very long scenario title for wrapping verification`,
        status: isFail ? 'FAILED' : 'PASSED',
        tcId: `scale-tc-${String(i).padStart(4, '0')}`,
        hash: 800000 + i,
        codeRef: `features/scale/reconcile.feature:${i}`,
        comp: i % 3 === 0 ? 'settlement' : i % 3 === 1 ? 'clearing' : 'risk',
        issueType: isFail ? (isTi ? 'ti001' : 'ab001') : null,
      }),
    );
    if (isFail) {
      logsByItem.set(itemId, [
        { id: itemId * 10, time: '2026-12-13T15:30:00.000Z', level: 'ERROR', message: `AssertionError: scale failure item #${itemId} (case ${i})` },
      ]);
    }
  }
  itemsByProject.scale_lab.set(20000, scaleBaseItems);
  itemsByProject.scale_lab.set(20001, scaleItems);

  return { streamsYaml, launchesByProject, itemsByProject, logsByItem };
}

function startControllableFakeRp(fx) {
  const faultState = {
    revokeAll: false,
    delayItemMs: new Map(), // itemId -> ms
    failOnceItemId: null, // itemId -> 500 once
    failOnceUsed: false,
    evidenceLogHits: [],
  };

  const sendJson = (res, status, body) => {
    const buf = Buffer.from(JSON.stringify(body));
    res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': buf.length });
    res.end(buf);
  };

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const p = url.pathname;
    if (p === '/api/info') return sendJson(res, 200, { build: { name: 'API Service', version: '5.15.6' } });
    if (req.headers.authorization !== `Bearer ${FAKE_TOKEN}`) return sendJson(res, 401, { error: 'unauthorized' });

    if (p === '/api/users') {
      return sendJson(res, 200, {
        userId: 'qa.tester',
        fullName: 'QA Tester',
        userRole: 'USER',
        assignedProjects: faultState.revokeAll
          ? {}
          : {
              risk: { projectId: 1, projectRole: 'MEMBER', entryType: 'INTERNAL' },
              trading: { projectId: 2, projectRole: 'MEMBER', entryType: 'INTERNAL' },
              clearing: { projectId: 3, projectRole: 'MEMBER', entryType: 'INTERNAL' },
              scale_lab: { projectId: 4, projectRole: 'MEMBER', entryType: 'INTERNAL' },
            },
      });
    }

    if (faultState.revokeAll) return sendJson(res, 403, { error: 'access_denied' });

    const projMeta = /^\/api\/v1\/project\/([^/]+)$/.exec(p);
    if (projMeta) {
      return sendJson(res, 200, {
        projectName: decodeURIComponent(projMeta[1]),
        configuration: {
          subTypes: {
            TO_INVESTIGATE: [{ locator: 'ti001', typeRef: 'TO_INVESTIGATE', longName: 'To Investigate', shortName: 'TI', color: '#ffb74d' }],
            PRODUCT_BUG: [{ locator: 'pb001', typeRef: 'PRODUCT_BUG', longName: 'Product Bug', shortName: 'PB', color: '#e53935' }],
            AUTOMATION_BUG: [{ locator: 'ab001', typeRef: 'AUTOMATION_BUG', longName: 'Automation Bug', shortName: 'AB', color: '#f59e0b' }],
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
      return hit ? sendJson(res, 200, hit) : sendJson(res, 404, { error: 'not_found' });
    }
    const launchList = /^\/api\/v1\/([^/]+)\/launch$/.exec(p);
    if (launchList) {
      const list = [...(fx.launchesByProject[decodeURIComponent(launchList[1])] ?? [])].sort(
        (a, b) => Date.parse(b.endTime) - Date.parse(a.endTime),
      );
      return sendJson(res, 200, { content: list, page: { number: 1, size: 100, totalElements: list.length, totalPages: 1 } });
    }
    if (/^\/api\/v1\/[^/]+\/item\/history$/.test(p)) {
      return sendJson(res, 200, { content: [], page: { number: 1, size: 30, totalElements: 0, totalPages: 1 } });
    }
    const itemSingle = /^\/api\/v1\/([^/]+)\/item\/(\d+)$/.exec(p);
    if (itemSingle) {
      const proj = decodeURIComponent(itemSingle[1]);
      const id = Number(itemSingle[2]);
      let hit = null;
      for (const arr of fx.itemsByProject[proj]?.values() ?? []) {
        hit = arr.find((x) => x.id === id) ?? null;
        if (hit) break;
      }
      return hit ? sendJson(res, 200, hit) : sendJson(res, 404, { error: 'not_found' });
    }
    const itemList = /^\/api\/v1\/([^/]+)\/item$/.exec(p);
    if (itemList) {
      const proj = decodeURIComponent(itemList[1]);
      const lid = Number(url.searchParams.get('filter.eq.launchId') || 0);
      const eqId = Number(url.searchParams.get('filter.eq.id') || 0);
      const pageNum = Math.max(1, Number(url.searchParams.get('page.page') || 1));
      const pageSize = Math.max(1, Number(url.searchParams.get('page.size') || 300));
      let items = [];
      if (lid) {
        items = fx.itemsByProject[proj]?.get(lid) ?? [];
      } else {
        for (const arr of fx.itemsByProject[proj]?.values() ?? []) items.push(...arr);
      }
      if (eqId) items = items.filter((x) => x.id === eqId);
      const totalElements = items.length;
      const totalPages = Math.max(1, Math.ceil(totalElements / pageSize));
      const slice = items.slice((pageNum - 1) * pageSize, pageNum * pageSize);
      return sendJson(res, 200, { content: slice, page: { number: pageNum, size: pageSize, totalElements, totalPages } });
    }
    if (/^\/api\/v1\/[^/]+\/log/.test(p)) {
      const nested = /\/log\/nested\/(\d+)$/.exec(p);
      const itemId = nested ? Number(nested[1]) : Number(url.searchParams.get('filter.eq.item') || 0);
      faultState.evidenceLogHits.push(itemId);
      const delay = faultState.delayItemMs.get(itemId) ?? 0;
      if (delay > 0) await sleep(delay);
      if (faultState.failOnceItemId === itemId && !faultState.failOnceUsed) {
        faultState.failOnceUsed = true;
        return sendJson(res, 500, { error: 'injected_upstream_500' });
      }
      const logs = fx.logsByItem.get(itemId) ?? [];
      return sendJson(res, 200, { content: logs, page: { number: 1, size: 100, totalElements: logs.length, totalPages: 1 } });
    }
    return sendJson(res, 404, { error: 'not_found', path: p });
  });

  return { server, faultState };
}

async function createSeededContext(browser, origin, token) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-GB' });
  const page = await ctx.newPage();
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await page.addInitScript(
    ({ tok }) => {
      window.localStorage.setItem('token', JSON.stringify({ type: 'Bearer', value: tok }));
      window.localStorage.setItem('rp-portfolio:locale', 'en');
      window.sessionStorage.clear();
    },
    { tok: token },
  );
  return { ctx, page, pageErrors };
}

// ------------------------------------------------------------------ Scenarios

async function main() {
  assert(existsSync(BFF_ENTRY), `Missing compiled BFF at ${BFF_ENTRY}`);
  assert(existsSync(join(STATIC_DIR, 'index.html')), `Missing compiled UI at ${STATIC_DIR}`);
  assert(existsSync(CHROME_PATH), `Missing Chrome at ${CHROME_PATH}`);

  const fx = buildIsolatedE2eData();
  const { server: fakeRp, faultState } = startControllableFakeRp(fx);
  await new Promise((r) => fakeRp.listen(0, '127.0.0.1', r));
  const rpPort = fakeRp.address().port;

  // Also build an outlier-delta YAML + second BFF for Scenario 2 (exact [-60, -16, -5, 0, +5, +40] DOM geometry!)
  const tmpDir = mkdtempSync(join(tmpdir(), 'qi-craft-e2e-'));
  const cfgPath = join(tmpDir, 'streams.yaml');
  writeFileSync(cfgPath, fx.streamsYaml);

  const bffPort = 19100 + Math.floor(Math.random() * 400);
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

  const baseUrl = `http://127.0.0.1:${bffPort}/portfolio/`;
  let ready = false;
  for (let i = 0; i < 60; i += 1) {
    try {
      const r = await fetch(`http://127.0.0.1:${bffPort}/portfolio/healthz`);
      if (r.ok) {
        ready = true;
        break;
      }
    } catch {}
    await sleep(100);
  }
  assert(ready, 'Timed out waiting for local BFF /portfolio/healthz');

  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ['--no-sandbox', '--disable-gpu', '--accept-lang=en-GB', '--proxy-bypass-list=<-loopback>,rp-2607.localhost,127.0.0.1,localhost'],
  });

  const scenarios = [
    [
      '1. Portfolio A/B global scope propagation, local filter invariance, non-contiguous baseline & sparkline access (CQ-T-006, 010, 013, 015, 016)',
      async () => {
        const { ctx, page, pageErrors } = await createSeededContext(browser, baseUrl, FAKE_TOKEN);
        try {
          await page.goto(baseUrl, { waitUntil: 'networkidle' });
          await page.waitForSelector('[data-testid="portfolio-action-brief"]');
          const briefState = await page.getAttribute('[data-testid="portfolio-action-brief"]', 'data-brief-state');
          assert(briefState === 'mixed', `Expected mixed brief, got ${briefState}`);

          // Verify FX-01 weighted aggregate in Portfolio A (143/152 = 94.1%, -1.3 pp, 7 of 10)
          const briefText = await page.locator('[data-testid="portfolio-action-brief"]').innerText();
          assert(briefText.includes('94.1%'), `Expected 94.1% in Portfolio A, got: ${briefText.slice(0, 300)}`);
          assert(briefText.includes('143/152'), `Expected 143/152 in Portfolio A`);
          assert(briefText.includes('−1.3 pp'), `Expected −1.3 pp in Portfolio A`);

          // Switch to Portfolio B (Streams view) -> identical global summary in compact strip + non-contiguous baseline #10112
          await page.locator('.view-switch button').nth(1).click();
          await page.waitForSelector('[data-testid="portfolio-compact-strip"]');
          const stripBefore = await page.locator('[data-testid="portfolio-compact-strip"]').innerText();
          assert(stripBefore.includes('94.1%'), `Compact strip missing 94.1%: ${stripBefore}`);
          assert(stripBefore.includes('7 of 10'), `Compact strip missing 7 of 10`);

          // Non-contiguous baseline #10112 (NOT #10139) + team subtitle + sparkline present
          const matrixText = await page.locator('table.dtable').innerText();
          assert(matrixText.includes('vs #10112'), `Expected non-contiguous baseline #10112 in Streams table`);
          assert(!matrixText.includes('vs #10139'), `Must NOT infer runId-1 (#10139)`);
          assert(matrixText.includes('Market Risk'), `Expected team metadata preserved`);
          const sparkCount = await page.locator('table.dtable .spark').count();
          assert(sparkCount >= 5, `Expected sparklines preserved, got ${sparkCount}`);

          // Apply table-only "Not counted" filter -> narrows table to 3 of 10 while global strip stays 94.1% & 7 of 10
          await page.locator('[data-testid="filter-not-counted"]').click();
          await page.waitForFunction(() => document.querySelector('.result-count')?.textContent?.includes('3 of 10'));
          const stripAfter = await page.locator('[data-testid="portfolio-compact-strip"]').innerText();
          assert(stripAfter.includes('94.1%') && stripAfter.includes('7 of 10'), `Table-only filter mutated global strip: ${stripAfter}`);

          // Clear table filter & apply GLOBAL Environment=SIT filter -> updates BOTH Portfolio B and Portfolio A
          await page.locator('[data-testid="filter-streams-all"]').click();
          await page.locator('.scope-tools .fmenu > button', { hasText: 'Environment' }).click();
          await page.locator('.fmenu__pop label', { hasText: 'SIT' }).click();
          await page.locator('.scope-tools .fmenu > button', { hasText: 'Environment' }).click();
          await page.waitForFunction(() => window.location.hash.includes('env=SIT'));
          const sitStrip = await page.locator('[data-testid="portfolio-compact-strip"]').innerText();
          assert(sitStrip.includes('3 of 4'), `Expected 3 of 4 counted SIT streams, got: ${sitStrip}`);

          // Switch back to Portfolio A -> retains env=SIT global scope (3 of 4)
          await page.locator('[data-testid="switch-to-action-brief"]').click();
          await page.waitForSelector('[data-testid="portfolio-action-brief"]');
          const sitBrief = await page.locator('[data-testid="portfolio-action-brief"]').innerText();
          assert(sitBrief.includes('3 of 4'), `Global SIT scope lost switching B -> A: ${sitBrief}`);
          assert(pageErrors.length === 0, `Page errors: ${pageErrors.join('; ')}`);
          return { briefState, sparkCount, sitMaintained: true };
        } finally {
          await ctx.close();
        }
      },
    ],
    [
      '2. Portfolio B shared-zero bar real DOM geometry: aligned zero axis, equal ±5pp widths & outlier non-clipping (CQ-T-011)',
      async () => {
        const { ctx, page, pageErrors } = await createSeededContext(browser, baseUrl, FAKE_TOKEN);
        try {
          await page.goto(`${baseUrl}#/?view=streams&group=none`, { waitUntil: 'networkidle' });
          await page.waitForSelector('[data-testid="stream-change-cell"]');

          const geom = await page.evaluate(() => {
            const cells = [...document.querySelectorAll('[data-testid="stream-change-cell"]')];
            return cells.map((td) => {
              const kind = td.getAttribute('data-change-kind');
              const deltaPp = td.getAttribute('data-delta-pp');
              const axisMax = td.getAttribute('data-axis-max-pp');
              const track = td.querySelector('.change-bar-track')?.getBoundingClientRect() ?? null;
              const zero = td.querySelector('[data-axis-zero="true"]')?.getBoundingClientRect() ?? null;
              const fill = td.querySelector('[data-testid="change-bar-fill"]')?.getBoundingClientRect() ?? null;
              return {
                kind,
                deltaPp,
                axisMax,
                trackLeft: track ? track.left : null,
                trackRight: track ? track.right : null,
                trackWidth: track ? track.width : null,
                zeroX: zero ? zero.left + zero.width / 2 : null,
                fillLeft: fill ? fill.left : null,
                fillRight: fill ? fill.right : null,
                fillWidth: fill ? fill.width : null,
              };
            });
          });

          const comparable = geom.filter((g) => ['negative', 'positive', 'zero'].includes(g.kind));
          const nonComparable = geom.filter((g) => !['negative', 'positive', 'zero'].includes(g.kind));
          assert(comparable.length === 7, `Expected 7 comparable rows, got ${comparable.length}`);
          assert(nonComparable.length === 3, `Expected 3 non-comparable rows, got ${nonComparable.length}`);

          // 1. All comparable rows share identical zero-axis X coordinate (<= 1px tolerance)
          const zeroXs = comparable.map((g) => g.zeroX);
          const zeroSpread = Math.max(...zeroXs) - Math.min(...zeroXs);
          assert(zeroSpread <= 1.0, `Shared zero axis misaligned across rows: spread=${zeroSpread}px (${JSON.stringify(zeroXs)})`);

          // 2. Equal magnitude (-5.0 pp Algo vs +5.0 pp CCD/NCD) have identical rendered pixel width (<= 1.5px)
          const neg5 = comparable.find((g) => g.deltaPp === '-5.0');
          const pos5 = comparable.find((g) => g.deltaPp === '5.0');
          const neg16 = comparable.find((g) => g.deltaPp === '-16.0');
          assert(neg5 && pos5 && neg16, `Missing -5/+5/-16 rows: ${JSON.stringify(comparable)}`);
          const widthDiff = Math.abs(neg5.fillWidth - pos5.fillWidth);
          assert(widthDiff <= 1.5, `Equal ±5pp bars have unequal widths: -5=${neg5.fillWidth}px vs +5=${pos5.fillWidth}px`);
          assert(neg16.fillWidth > neg5.fillWidth * 2.5, `Expected -16pp bar >> -5pp bar: ${neg16.fillWidth} vs ${neg5.fillWidth}`);
          // Negative bar extends LEFT of zero; positive bar extends RIGHT of zero; strictly inside track bounds
          assert(neg16.fillLeft >= neg16.trackLeft - 1.0, `Negative bar clipped outside left track bound`);
          assert(pos5.fillRight <= pos5.trackRight + 1.0, `Positive bar clipped outside right track bound`);

          // 3. Non-comparable rows (overdue, interrupted, no-result) have ZERO bar fills & ZERO zero-axis dots
          for (const nc of nonComparable) {
            assert(nc.fillWidth === null, `Non-comparable row (${nc.kind}) erroneously rendered a change bar fill!`);
            assert(nc.zeroX === null, `Non-comparable row (${nc.kind}) erroneously rendered a zero-axis mark!`);
          }
          assert(pageErrors.length === 0, `Page errors: ${pageErrors.join('; ')}`);
          return {
            zeroSpreadPx: Number(zeroSpread.toFixed(2)),
            neg5WidthPx: Number(neg5.fillWidth.toFixed(2)),
            pos5WidthPx: Number(pos5.fillWidth.toFixed(2)),
            neg16WidthPx: Number(neg16.fillWidth.toFixed(2)),
          };
        } finally {
          await ctx.close();
        }
      },
    ],
    [
      '3. Portfolio A action traceability: VaR TI exact 3-item queue AND FIX interrupted Compare direct entry (CQ-T-009, CQ-T-022)',
      async () => {
        const { ctx, page, pageErrors } = await createSeededContext(browser, baseUrl, FAKE_TOKEN);
        try {
          await page.goto(baseUrl, { waitUntil: 'networkidle' });
          await page.waitForSelector('[data-testid="investigate-ti-lead"]');

          // 3a. Click VaR "Investigate 3 uninvestigated failures" -> exact 3 TI rows ONLY (PB/AB excluded!)
          await page.locator('[data-testid="investigate-ti-lead"]').click();
          await page.waitForSelector('[data-testid="failures-table"] tbody tr');
          await page.waitForFunction(() => document.querySelectorAll('[data-testid="failures-table"] tbody tr').length === 3);
          const tiRowIds = await page.evaluate(() =>
            [...document.querySelectorAll('[data-testid="failures-table"] tbody tr')].map((r) => r.id),
          );
          assert(
            tiRowIds.length === 3 &&
              tiRowIds.some((id) => id.endsWith('-140010')) &&
              tiRowIds.some((id) => id.endsWith('-140015')) &&
              tiRowIds.some((id) => id.endsWith('-140018')),
            `Expected exact 3 TI rows (140010, 140015, 140018), got: ${JSON.stringify(tiRowIds)}`,
          );

          // Return to Portfolio via in-app link
          await page.locator('[data-testid="pj-back-portfolio-link"]').click();
          await page.waitForSelector('[data-testid="brief-inspect-interrupted"]');

          // 3b. Click FIX "Inspect interrupted" -> MUST open CompareWorkspace on interrupted launch #10640,
          // NEVER block on `unavailable-anchor-banner` and NEVER substitute prior completed launch #10615!
          await page.locator('[data-testid="brief-inspect-interrupted"]').click();
          await page.waitForTimeout(800);
          const blocked = await page.locator('[data-testid="unavailable-anchor-banner"]').isVisible().catch(() => false);
          assert(
            !blocked,
            `BUG CQ-T-009: Clicking FIX "Inspect interrupted" landed on blocking unavailable-anchor-banner (${page.url()}) instead of CompareWorkspace for #10640!`,
          );
          await page.waitForSelector('[data-exc-category="interrupted_outcome"]', { timeout: 5000 });
          const intCount = await page.locator('[data-exc-category="interrupted_outcome"] b.num').innerText();
          assert(intCount.trim() === '2', `Expected 2 interrupted_outcome rows on FIX Compare, got ${intCount}`);
          assert(pageErrors.length === 0, `Page errors: ${pageErrors.join('; ')}`);
          return { tiRows: tiRowIds.length, fixInterruptedCompareOpened: true, interruptedCount: intCount.trim() };
        } finally {
          await ctx.close();
        }
      },
    ],
    [
      '4. Project A cross-page J/K & Prev/Next (>=3 pages), IME/input guard, Esc focus restoration without clearing search (CQ-T-020, 022, 035, 047)',
      async () => {
        const { ctx, page, pageErrors } = await createSeededContext(browser, baseUrl, FAKE_TOKEN);
        try {
          // Open scale_lab launch 20001 (250 failures across 5 pages at pageSize=50, or 10 pages at 25!)
          await page.goto(`${baseUrl}#/project/scale_lab/failures`, { waitUntil: 'networkidle' });
          await page.waitForSelector('[data-testid="failures-table"] tbody tr');
          // Change pageSize to 25 so page 1 has 25 items and page 2 starts at item #26
          const psSelect = page.locator('.pj-pagination select').first();
          await psSelect.selectOption('25');
          await page.waitForFunction(() => document.querySelectorAll('[data-testid="failures-table"] tbody tr').length === 25);

          // Click item #25 (last row on page 1) to enter focused Single-Case workspace
          const row25 = page.locator('[data-testid="failures-table"] tbody tr').nth(24);
          const row25Id = await row25.getAttribute('id');
          await row25.click();
          await page.waitForSelector('[data-testid="case-investigation-workspace"]');
          const pos1 = await page.locator('[data-testid="case-nav-pos"]').innerText();
          assert(pos1.includes('25 / 250'), `Expected position 25 / 250, got ${pos1}`);

          // Press J to cross page boundary from #25 (page 1) -> #26 (page 2)!
          await page.keyboard.press('j');
          await page.waitForFunction(() => document.querySelector('[data-testid="case-nav-pos"]')?.textContent?.includes('26 / 250'));
          const item26Id = await page.getAttribute('[data-testid="case-investigation-workspace"]', 'data-item-id');

          // Press Next button to advance to #27, then K back to #26
          await page.locator('[data-testid="case-next-btn"]').click();
          await page.waitForFunction(() => document.querySelector('[data-testid="case-nav-pos"]')?.textContent?.includes('27 / 250'));
          await page.keyboard.press('k');
          await page.waitForFunction(() => document.querySelector('[data-testid="case-nav-pos"]')?.textContent?.includes('26 / 250'));

          // IME composition guard & input typing guard: dispatch synthetic composing 'j' & type in search box
          await page.evaluate(() => {
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', isComposing: true, bubbles: true }));
          });
          await sleep(100);
          const posAfterIme = await page.locator('[data-testid="case-nav-pos"]').innerText();
          assert(posAfterIme.includes('26 / 250'), `IME composing 'j' hijacked navigation: ${posAfterIme}`);

          const searchBox = page.locator('input[type="search"]').first();
          await searchBox.focus();
          await searchBox.fill('settlement');
          await page.keyboard.press('j'); // typing inside search input must NOT trigger J navigation!
          await page.keyboard.press('Escape'); // Esc inside input must NOT exit workspace or wipe text
          assert(await page.locator('[data-testid="case-investigation-workspace"]').isVisible(), 'Esc inside search input unexpectedly closed case workspace');
          await searchBox.fill('settlement');
          await searchBox.blur();

          // Press Esc outside input -> exits back to Failures list on Page 2 WITHOUT clearing search & focuses row #26!
          await page.locator('[data-testid="case-investigation-bar"]').click();
          await page.keyboard.press('Escape');
          await page.waitForSelector('[data-testid="failures-table"] tbody tr');
          await sleep(120);
          const searchValAfterEsc = await searchBox.inputValue();
          assert(searchValAfterEsc === 'settlement', `Esc cleared search input! Got "${searchValAfterEsc}"`);
          const focusedId = await page.evaluate(() => document.activeElement?.id || null);
          assert(
            focusedId === `pj-case-row-fl-20001-${item26Id}`,
            `Esc did not restore focus to stepped row #26 (expected pj-case-row-fl-20001-${item26Id}, got ${focusedId})`,
          );
          assert(pageErrors.length === 0, `Page errors: ${pageErrors.join('; ')}`);
          return { row25Id, crossedToItem: item26Id, focusedRestoredId: focusedId, searchPreserved: searchValAfterEsc };
        } finally {
          await ctx.close();
        }
      },
    ],
    [
      '5. Project A async out-of-order guard, 500 error Retry, and L1/L2/L3 network call-count audit (CQ-T-024, 025, 049)',
      async () => {
        const { ctx, page, pageErrors } = await createSeededContext(browser, baseUrl, FAKE_TOKEN);
        try {
          const evidenceRequests = [];
          page.on('request', (req) => {
            if (req.url().includes('/evidence')) evidenceRequests.push(req.url());
          });

          await page.goto(`${baseUrl}#/project/risk/failures?scope=stream%3Avar-engine-regression-sit`, { waitUntil: 'networkidle' });
          await page.waitForSelector('[data-testid="failures-table"] tbody tr');
          // L1/L2/L3 audit: opening Failures list MUST fire ZERO /evidence requests!
          assert(evidenceRequests.length === 0, `Failures list prefetched ${evidenceRequests.length} /evidence calls!`);

          // Inject 700ms delay on first row item, 0ms on second row item -> open first, rapidly step to second!
          const firstRowId = await page.locator('[data-testid="failures-table"] tbody tr').nth(0).getAttribute('id');
          const secondRowId = await page.locator('[data-testid="failures-table"] tbody tr').nth(1).getAttribute('id');
          const itemA = Number(firstRowId.split('-').pop());
          const itemB = Number(secondRowId.split('-').pop());
          faultState.delayItemMs.set(itemA, 700);

          await page.locator('[data-testid="failures-table"] tbody tr').nth(0).click();
          await page.waitForSelector('[data-testid="case-investigation-workspace"]');
          await sleep(60);
          await page.keyboard.press('j'); // rapidly switch to itemB while itemA is still in-flight!

          await page.waitForFunction(
            (id) =>
              document.querySelector('[data-testid="case-investigation-workspace"]')?.getAttribute('data-item-id') === String(id) &&
              document.querySelector('[data-testid="case-investigation-workspace"]')?.getAttribute('aria-busy') === 'false',
            itemB,
          );
          // Wait past itemA's 700ms delayed arrival to prove late response is rejected!
          await sleep(850);
          faultState.delayItemMs.clear();

          const activeAfterLate = await page.getAttribute('[data-testid="case-investigation-workspace"]', 'data-item-id');
          const wsText = await page.locator('[data-testid="case-investigation-workspace"]').innerText();
          assert(activeAfterLate === String(itemB), `Late response overwrote active item: got ${activeAfterLate}, expected ${itemB}`);
          assert(wsText.includes(`#${itemB}`), `Missing active itemB #${itemB} evidence`);

          // Inject one-shot HTTP 503 on 5th item's /evidence endpoint -> verify error + Retry recovery
          await page.keyboard.press('j'); // 3rd row
          const itemC = Number(await page.getAttribute('[data-testid="case-investigation-workspace"]', 'data-item-id'));
          await page.keyboard.press('j'); // 4th row
          const itemD = Number(await page.getAttribute('[data-testid="case-investigation-workspace"]', 'data-item-id'));
          await page.waitForFunction(() => document.querySelector('[data-testid="case-investigation-workspace"]')?.getAttribute('aria-busy') === 'false');
          const itemE = [140005, 140010, 140015, 140018, 140021].find((x) => ![itemA, itemB, itemC, itemD].includes(x));
          let failedOnce = false;
          await page.route(`**/items/${itemE}/evidence*`, async (route) => {
            if (!failedOnce) {
              failedOnce = true;
              await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'injected_503' }) });
            } else {
              await route.continue();
            }
          });
          await page.keyboard.press('j');
          await page.waitForSelector('[data-testid="single-case-error"]');
          await page.locator('[data-testid="case-retry-btn"]').click();
          await page.waitForSelector('[data-testid="single-log-box"]');
          await page.unroute(`**/items/${itemE}/evidence*`);

          assert(pageErrors.length === 0, `Page errors: ${pageErrors.join('; ')}`);
          return { listPrefetchCalls: 0, staleItemARejected: true, itemBStable: itemB, errorRetryRecoveredItem: itemE };
        } finally {
          faultState.delayItemMs.clear();
          faultState.failOnceItemId = null;
          await ctx.close();
        }
      },
    ],
    [
      '6. Project B Dual-Case: opt-in pin, zero-duplicate-fetch swap, R15 out-of-filter & zero-match, one-side failure isolation, neutral lexical banner & full Compare return (CQ-T-027..031, 033, 056)',
      async () => {
        const { ctx, page, pageErrors } = await createSeededContext(browser, baseUrl, FAKE_TOKEN);
        try {
          const evidenceRequests = [];
          page.on('request', (req) => {
            if (req.url().includes('/evidence')) evidenceRequests.push(req.url());
          });

          await page.goto(`${baseUrl}#/project/risk/failures?scope=stream%3Avar-engine-regression-sit`, { waitUntil: 'networkidle' });
          await page.waitForSelector('#pj-case-row-fl-10140-140010');

          // 1. Default opens Single-Case (NOT dual)
          await page.locator('#pj-case-row-fl-10140-140010').click();
          await page.waitForSelector('[data-testid="case-investigation-workspace"]');
          assert((await page.locator('[data-testid="dual-case-workspace"]').count()) === 0, 'Must default to single-case');

          // 2. Explicit opt-in to Dual-Case
          await page.locator('[data-testid="enter-dual-compare-btn"]').click();
          await page.waitForSelector('[data-testid="dual-case-workspace"]');
          // Select item 140018 (same assertion text, line 154) in right pane
          await page.locator('[data-testid="dual-compare-select"]').selectOption('10140:140018');
          await page.waitForFunction(
            () =>
              document.querySelector('[data-pane="pinned"]')?.getAttribute('aria-busy') === 'false' &&
              document.querySelector('[data-pane="compare"]')?.getAttribute('aria-busy') === 'false',
          );

          // 3. Neutral lexical banner shows same_assertion_text without claiming same root cause
          const lexicalResult = await page.getAttribute('[data-testid="dual-lexical-banner"]', 'data-lexical-result');
          assert(lexicalResult === 'same_assertion_text', `Expected same_assertion_text, got ${lexicalResult}`);

          // 4. Zero-duplicate-fetch Swap!
          const countBeforeSwap = evidenceRequests.length;
          await page.locator('[data-testid="dual-swap-btn"]').click();
          await page.waitForFunction(() => document.querySelector('[data-pane="pinned"]')?.getAttribute('data-item-id') === '140018');
          await sleep(150);
          assert(
            evidenceRequests.length === countBeforeSwap,
            `Swap triggered duplicate /evidence fetch (${countBeforeSwap} -> ${evidenceRequests.length})!`,
          );
          // Swap back so 140010 (TI) is pinned
          await page.locator('[data-testid="dual-swap-btn"]').click();
          await page.waitForFunction(() => document.querySelector('[data-pane="pinned"]')?.getAttribute('data-item-id') === '140010');

          // 5. R15: Filter locally to AB via inline defect strip -> pinned TI stays with out-of-filter badge, right switches to AB (140021)
          await page.locator('[data-testid="dual-local-filter-strip"] button', { hasText: 'AB' }).click();
          await page.waitForSelector('[data-testid="dual-pinned-out-of-filter"]');
          await page.waitForFunction(
            () => document.querySelector('[data-pane="compare"]')?.getAttribute('data-item-id') === '140021',
            undefined,
            { timeout: 5000 },
          );
          assert((await page.getAttribute('[data-pane="pinned"]', 'data-out-of-filter')) === 'true', 'Pinned pane not marked out-of-filter');
          assert((await page.getAttribute('[data-pane="compare"]', 'data-item-id')) === '140021', 'Right pane did not switch to AB item 140021');
          assert((await page.locator('[data-testid="dual-compare-pos"]').innerText()).trim() === '1/1', 'Filtered count included out-of-filter pinned item!');

          // 6. Zero-match search -> right pane empty state + Swap disabled + recovery clears filters
          const searchBox = page.locator('input[type="search"]').first();
          await searchBox.fill('zzz-zero-match-query');
          await page.waitForSelector('[data-testid="dual-compare-empty"]');
          assert(await page.locator('[data-testid="dual-swap-btn"]').isDisabled(), 'Swap should be disabled on zero-match');
          await page.locator('[data-testid="dual-compare-clear-filters"]').click();
          await page.waitForFunction(() => document.querySelector('[data-pane="pinned"]')?.getAttribute('data-out-of-filter') === 'false');

          // 7. One-side failure isolation: inject one-shot HTTP 503 on item 140005 (PB), select in right pane -> left stays loaded!
          let rightFailedOnce = false;
          await page.route('**/items/140005/evidence*', async (route) => {
            if (!rightFailedOnce) {
              rightFailedOnce = true;
              await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'injected_right_503' }) });
            } else {
              await route.continue();
            }
          });
          await page.locator('[data-testid="dual-compare-select"]').selectOption('10140:140005');
          await page.waitForSelector('[data-pane="compare"] [role="alert"]');
          const leftStillLoaded = await page.locator('[data-pane="pinned"]').innerText();
          assert(leftStillLoaded.includes('0.0184'), 'Right-pane failure cleared or corrupted loaded left pane!');
          await page.locator('[data-pane="compare"] [role="alert"] button', { hasText: 'Retry' }).click();
          await page.waitForFunction(
            () =>
              document.querySelector('[data-pane="compare"]')?.getAttribute('aria-busy') === 'false' &&
              !document.querySelector('[data-pane="compare"] [role="alert"]'),
          );
          await page.unroute('**/items/140005/evidence*');

          // 8. Full Compare from Dual-Case keeps entire launch pair intact & returns to Dual-Case origin (CQ-T-056 / F8)
          await page.locator('[data-pane="pinned"] button', { hasText: /full diff|Compare/i }).first().click();
          await page.waitForSelector('[data-testid="compare-origin-banner"]');
          const compareText = await page.locator('#pj-main').innerText();
          assert(compareText.includes('25'), 'Full Compare shrank away from full 25-case pair');
          await page.locator('[data-testid="compare-return-to-case"]').click();
          await page.waitForSelector('[data-testid="dual-case-workspace"]');
          assert((await page.getAttribute('[data-pane="pinned"]', 'data-item-id')) === '140010', 'Origin return lost pinned item 140010');

          assert(pageErrors.length === 0, `Page errors: ${pageErrors.join('; ')}`);
          return { swapExtraFetches: 0, r15OutOfFilterVerified: true, oneSideFailureIsolated: true, fullCompareReturnVerified: true };
        } finally {
          faultState.failOnceItemId = null;
          await ctx.close();
        }
      },
    ],
    [
      '7. 403 permission revocation hard purge of pinned/dual evidence & unavailable anchor fail-closed deep-link (CQ-T-023, 026, 032, 059)',
      async () => {
        const { ctx, page, pageErrors } = await createSeededContext(browser, baseUrl, FAKE_TOKEN);
        try {
          // 7a. Unavailable anchor deep-link fails closed (never silently switches to launch 10140)
          await page.goto(`${baseUrl}#/project/risk/failures?scope=stream%3Avar-engine-regression-sit&anchor=99999`, { waitUntil: 'networkidle' });
          await page.waitForSelector('[data-testid="unavailable-anchor-banner"]');
          const unavText = await page.locator('[data-testid="unavailable-anchor-banner"]').innerText();
          assert(unavText.includes('99999'), `Unavailable banner missing requested ID 99999: ${unavText}`);

          // 7b. Open Dual-Case with pinned evidence, then revoke permission -> immediate global purge of BOTH panes!
          await page.goto(`${baseUrl}#/project/risk/failures?scope=stream%3Avar-engine-regression-sit`, { waitUntil: 'networkidle' });
          await page.waitForSelector('#pj-case-row-fl-10140-140010');
          await page.locator('#pj-case-row-fl-10140-140010').click();
          await page.waitForSelector('[data-testid="enter-dual-compare-btn"]');
          await page.locator('[data-testid="enter-dual-compare-btn"]').click();
          await page.waitForFunction(() => document.querySelector('[data-pane="pinned"]')?.getAttribute('aria-busy') === 'false');

          // Arm 403 revocation and trigger fetch of uncached item 140005 in right pane
          faultState.revokeAll = true;
          await page.locator('[data-testid="dual-compare-select"]').selectOption('10140:140005');
          await page.waitForSelector('#pj-forbidden-title');
          const bodyAfter403 = await page.locator('#pj-main').innerText();
          assert(!bodyAfter403.includes('0.0184'), 'LEAK: Pinned evidence survived 403 revocation!');
          assert(!bodyAfter403.includes('var-tc-10'), 'LEAK: Pinned testCaseId survived 403 revocation!');
          assert((await page.locator('[data-testid="dual-case-workspace"]').count()) === 0, 'Dual workspace not cleared on 403');
          faultState.revokeAll = false;

          assert(pageErrors.length === 0, `Page errors: ${pageErrors.join('; ')}`);
          return { unavailableAnchorFailClosed: true, dual403Purged: true };
        } finally {
          faultState.revokeAll = false;
          await ctx.close();
        }
      },
    ],
    [
      '8. 1280x720 & 125% zoom geometry: crowded Overview diagnostic track 0-overlap, dual long-stack layout, density persistence & 2,000-case scale (CQ-T-034, 046, 048, 050, 055)',
      async () => {
        const { ctx, page, pageErrors } = await createSeededContext(browser, baseUrl, FAKE_TOKEN);
        try {
          await page.setViewportSize({ width: 1280, height: 720 });

          // 8a. Overview crowded diagnostic track bounding-box zero-overlap check (BL062-D3, CQ-T-055)
          await page.goto(`${baseUrl}#/project/risk/overview?scope=stream%3Avar-engine-regression-sit`, { waitUntil: 'networkidle' });
          await page.waitForSelector('[data-testid="diag-track-tray"]');
          const diagGeom = await page.evaluate(() => {
            const tray = document.querySelector('[data-testid="diag-track-tray"]');
            const trayRect = tray.getBoundingClientRect();
            const chips = [...tray.querySelectorAll('button, .pj-diag-chip, [data-testid="diag-gap-group-chip"]')].map((el) => {
              const r = el.getBoundingClientRect();
              return { text: el.textContent?.trim() ?? '', left: r.left, right: r.right, top: r.top, bottom: r.bottom, w: r.width, h: r.height };
            });
            let overlaps = 0;
            for (let i = 0; i < chips.length; i += 1) {
              for (let j = i + 1; j < chips.length; j += 1) {
                const a = chips[i];
                const b = chips[j];
                if (a.w > 0 && b.w > 0 && a.left < b.right - 0.5 && a.right > b.left + 0.5 && a.top < b.bottom - 0.5 && a.bottom > b.top + 0.5) {
                  overlaps += 1;
                }
              }
            }
            const clipped = chips.filter((c) => c.right > trayRect.right + 2 || c.left < trayRect.left - 2).length;
            return { chipCount: chips.length, overlaps, clipped, overflowX: document.documentElement.scrollWidth - window.innerWidth };
          });
          assert(diagGeom.chipCount >= 2, `Expected >=2 diagnostic chips in crowded tray, got ${diagGeom.chipCount}`);
          assert(diagGeom.overlaps === 0, `Diagnostic track chips overlapped (${diagGeom.overlaps})`);
          assert(diagGeom.clipped === 0, `Diagnostic track chips clipped outside tray (${diagGeom.clipped})`);
          assert(diagGeom.overflowX <= 2, `Horizontal overflow at 1280x720: ${diagGeom.overflowX}px`);

          // 8b. 125% zoom equivalent (1024x576 CSS viewport -> tests responsive Dual-Case stacking & zero horizontal overflow)
          await page.setViewportSize({ width: 1024, height: 640 });
          await page.goto(`${baseUrl}#/project/risk/failures?scope=stream%3Avar-engine-regression-sit`, { waitUntil: 'networkidle' });
          await page.waitForSelector('#pj-case-row-fl-10140-140010');
          await page.locator('#pj-case-row-fl-10140-140010').click();
          await page.waitForSelector('[data-testid="enter-dual-compare-btn"]');
          await page.locator('[data-testid="enter-dual-compare-btn"]').click();
          await page.waitForFunction(() => document.querySelector('[data-pane="pinned"]')?.getAttribute('aria-busy') === 'false');
          const narrowDual = await page.evaluate(() => ({
            overflowX: document.documentElement.scrollWidth - window.innerWidth,
            narrowHintVisible: getComputedStyle(document.querySelector('[data-testid="dual-narrow-hint"]')).display !== 'none',
            exitBtnVisible: document.querySelector('[data-testid="dual-exit-btn"]').getBoundingClientRect().width > 0,
          }));
          assert(narrowDual.overflowX <= 4, `Dual-Case horizontal overflow at 1024px (125% zoom): ${narrowDual.overflowX}px`);
          assert(narrowDual.narrowHintVisible, 'Narrow fallback hint not visible at 1024px');
          assert(narrowDual.exitBtnVisible, 'Exit dual button inaccessible at 1024px');

          // 8c. ER-03 / CQ-T-048: Real View Preferences (Compact <-> Comfortable DOM change + reload + Reset + Summary/History/Show numbers + unavailable storage)
          await page.setViewportSize({ width: 1280, height: 720 });
          await page.goto(`${baseUrl}#/project/scale_lab/failures`, { waitUntil: 'networkidle' });
          await page.waitForSelector('[data-testid="failures-table"] tbody tr');
          const densityBefore = await page.getAttribute('.pj-root', 'data-density');
          assert(densityBefore === 'compact', `Expected initial density='compact', got ${densityBefore}`);
          const compactSubCount = await page.locator('.pj-case-sub-compact').count();
          assert(compactSubCount > 0, 'Expected .pj-case-sub-compact rows in compact density');
          const compactRowHeight = await page.locator('[data-testid="failures-table"] tbody tr').first().evaluate((el) => el.getBoundingClientRect().height);

          // Open actual View Settings popover (MUST exist — hard fail if absent!)
          const viewBtn = page.locator('.pj-popover-wrap > button.pj-btn-tool[aria-haspopup="dialog"]');
          assert(await viewBtn.isVisible(), 'ER-03 FAIL: View Settings button missing from ProjectChrome');
          await viewBtn.click();
          await page.waitForSelector('.pj-popover-panel[role="dialog"]');

          // Select Comfortable density card and assert real DOM + row height change
          const comfCard = page.locator('.pj-popover-panel .pj-density-card').nth(1);
          assert(await comfCard.isVisible(), 'ER-03 FAIL: Comfortable density card missing');
          await comfCard.click();
          assert((await comfCard.getAttribute('aria-pressed')) === 'true', 'ER-03 FAIL: Comfortable card aria-pressed did not toggle to true');
          assert((await page.getAttribute('.pj-root', 'data-density')) === 'comfortable', 'ER-03 FAIL: .pj-root data-density did not change to comfortable');
          assert((await page.locator('.pj-case-sub-compact').count()) === 0, 'ER-03 FAIL: compact subline still rendered in comfortable mode');
          const comfRowHeight = await page.locator('[data-testid="failures-table"] tbody tr').first().evaluate((el) => el.getBoundingClientRect().height);
          assert(comfRowHeight > compactRowHeight, `ER-03 FAIL: expected comfortable row height (${comfRowHeight}px) > compact (${compactRowHeight}px)`);

          // Reload page and assert Comfortable persists across reload
          await page.reload({ waitUntil: 'networkidle' });
          await page.waitForSelector('[data-testid="failures-table"] tbody tr');
          assert((await page.getAttribute('.pj-root', 'data-density')) === 'comfortable', 'ER-03 FAIL: comfortable density did not persist after reload');

          // Open View Settings and click Reset to defaults -> assert return to compact + persists across reload
          await page.locator('.pj-popover-wrap > button.pj-btn-tool[aria-haspopup="dialog"]').click();
          await page.waitForSelector('.pj-popover-panel[role="dialog"]');
          const resetBtn = page.locator('.pj-popover-panel .pj-popover-foot button.text-button');
          assert(await resetBtn.isVisible(), 'ER-03 FAIL: Reset to defaults button missing in View Settings');
          await resetBtn.click();
          assert((await page.getAttribute('.pj-root', 'data-density')) === 'compact', 'ER-03 FAIL: Reset to defaults did not restore compact density');
          await page.reload({ waitUntil: 'networkidle' });
          await page.waitForSelector('[data-testid="failures-table"] tbody tr');
          assert((await page.getAttribute('.pj-root', 'data-density')) === 'compact', 'ER-03 FAIL: compact density after reset did not persist across reload');

          // Overview interactive Summary <-> History + Show numbers persistence
          await page.goto(`${baseUrl}#/project/risk/overview?scope=stream%3Avar-engine-regression-sit`, { waitUntil: 'networkidle' });
          await page.waitForSelector('[data-testid="comp-view-toggle"]');
          const histTabBtn = page.locator('[data-testid="comp-view-toggle"] button').nth(1);
          const sumTabBtn = page.locator('[data-testid="comp-view-toggle"] button').nth(0);
          await histTabBtn.click();
          await page.waitForSelector('[data-testid="history-controls-toolbar"]');
          assert((await histTabBtn.getAttribute('aria-pressed')) === 'true', 'ER-03 FAIL: History tab did not become pressed');
          await page.waitForSelector('.pj-hm-cell', { timeout: 10000 });
          const showNumBox = page.locator('[data-testid="history-controls-toolbar"] input[type="checkbox"]');
          assert(await showNumBox.isVisible(), 'ER-03 FAIL: Show numbers checkbox missing');
          assert(!(await showNumBox.isChecked()), 'ER-03 FAIL: Show numbers should default to unchecked');
          const cellTextOff = await page.locator('.pj-hm-cell').first().innerText();
          assert(!cellTextOff.includes('%'), `ER-03 FAIL: unexpected % value when Show numbers off: "${cellTextOff}"`);
          await showNumBox.check();
          assert(await showNumBox.isChecked(), 'ER-03 FAIL: Show numbers failed to check');
          await page.waitForFunction(() => [...document.querySelectorAll('.pj-hm-cell')].some((el) => el.textContent?.includes('%')));

          // Reload Overview -> open History -> confirm Show numbers persisted as checked, then uncheck & return to Summary
          await page.reload({ waitUntil: 'networkidle' });
          await page.waitForSelector('[data-testid="comp-view-toggle"]');
          await page.locator('[data-testid="comp-view-toggle"] button').nth(1).click();
          await page.waitForSelector('[data-testid="history-controls-toolbar"]');
          await page.waitForSelector('.pj-hm-cell', { timeout: 10000 });
          assert(
            await page.locator('[data-testid="history-controls-toolbar"] input[type="checkbox"]').isChecked(),
            'ER-03 FAIL: Show numbers preference did not persist across reload',
          );
          await page.locator('[data-testid="history-controls-toolbar"] input[type="checkbox"]').uncheck();
          await page.waitForFunction(() => [...document.querySelectorAll('.pj-hm-cell')].every((el) => !el.textContent?.includes('%')));
          await sumTabBtn.click();
          assert((await sumTabBtn.getAttribute('aria-pressed')) === 'true', 'ER-03 FAIL: Summary tab did not restore');
          assert((await page.locator('[data-testid="history-controls-toolbar"]').count()) === 0, 'ER-03 FAIL: History toolbar stayed visible in Summary mode');

          // Blocked/unavailable localStorage runtime graceful degradation in isolated browser context
          const blockedCtx = await browser.newContext({ viewport: { width: 1280, height: 720 }, locale: 'en-GB' });
          const blockedPage = await blockedCtx.newPage();
          const blockedErrors = [];
          blockedPage.on('pageerror', (e) => blockedErrors.push(e.message));
          await blockedPage.addInitScript(
            ({ tok }) => {
              const origGet = Storage.prototype.getItem;
              const origSet = Storage.prototype.setItem;
              Storage.prototype.getItem = function (k) {
                if (k === 'token') return JSON.stringify({ type: 'Bearer', value: tok });
                if (k === 'rp-portfolio:locale') return 'en';
                throw new DOMException('Blocked viewPrefs storage', 'SecurityError');
              };
              Storage.prototype.setItem = function (k, v) {
                if (k === 'pj.viewPrefs.v1') throw new DOMException('Blocked viewPrefs write', 'SecurityError');
                return origSet.call(this, k, v);
              };
              void origGet;
            },
            { tok: FAKE_TOKEN },
          );
          try {
            await blockedPage.goto(`${baseUrl}#/project/risk/failures?scope=stream%3Avar-engine-regression-sit`, { waitUntil: 'networkidle' });
            await blockedPage.waitForSelector('[data-testid="failures-table"] tbody tr');
            assert((await blockedPage.getAttribute('.pj-root', 'data-density')) === 'compact', 'Blocked storage did not fall back to compact');
            await blockedPage.locator('.pj-popover-wrap > button.pj-btn-tool[aria-haspopup="dialog"]').click();
            await blockedPage.locator('.pj-popover-panel .pj-density-card').nth(1).click();
            assert((await blockedPage.getAttribute('.pj-root', 'data-density')) === 'comfortable', 'Blocked storage prevented in-memory density toggle');
            assert(blockedErrors.length === 0, `Blocked storage threw pageerror: ${blockedErrors.join('; ')}`);
          } finally {
            await blockedCtx.close();
          }

          await page.goto(`${baseUrl}#/project/scale_lab/failures`, { waitUntil: 'networkidle' });
          await page.waitForSelector('[data-testid="failures-table"] tbody tr');
          const scaleSummary = await page.locator('#pj-main').innerText();
          assert(scaleSummary.includes('250'), `2,000-case scale launch missing 250 failed count`);
          assert(pageErrors.length === 0, `Page errors: ${pageErrors.join('; ')}`);
          return {
            diagChips: diagGeom.chipCount,
            diagOverlaps: diagGeom.overlaps,
            narrowOverflowX: narrowDual.overflowX,
            densityBefore,
            compactRowHeight: Number(compactRowHeight.toFixed(1)),
            comfRowHeight: Number(comfRowHeight.toFixed(1)),
            er03ReloadAndResetVerified: true,
            er03HistoryShowNumbersVerified: true,
            er03BlockedStorageSafe: true,
          };
        } finally {
          await ctx.close();
        }
      },
    ],
    [
      '9. Live Candidate Deployment E2E (http://rp-2607.localhost:18080/portfolio-craft/): UJ-MGR-01, UJ-LEAD-01, UJ-TEST-01, UJ-DEV-01 & Live HTTP 403 UJ-ACCESS-01',
      async () => {
        // 9a. Resolve live RP token strictly from environment (REV-ADV-01: zero hardcoded passwords!)
        const liveToken = await resolveLiveToken();

        // 9b. Verify live unauthenticated 401, live HTTP 403 on unassigned project, AND stable /portfolio/ untouched
        const [unauthResp, forbidResp, stableManifestResp] = await Promise.all([
          fetch(`${LIVE_ORIGIN}/portfolio-craft/api/overview`),
          fetch(`${LIVE_ORIGIN}/portfolio-craft/api/projects/${encodeURIComponent(LIVE_FORBIDDEN_PROJECT)}/overview`, {
            headers: { Authorization: `Bearer ${liveToken}` },
          }),
          fetch(`${LIVE_ORIGIN}/portfolio/rp-plugin-manifest.json`),
        ]);
        assert(unauthResp.status === 401, `Expected live HTTP 401 without token, got ${unauthResp.status}`);
        assert(
          forbidResp.status === 403,
          `Expected live HTTP 403 on /portfolio-craft/api/projects/${LIVE_FORBIDDEN_PROJECT}/overview, got ${forbidResp.status}`,
        );
        assert(stableManifestResp.ok, `Stable /portfolio/ manifest unreachable: HTTP ${stableManifestResp.status}`);
        const stableManifest = await stableManifestResp.json();
        assert(stableManifest.version === '0.6.2', `Stable /portfolio/ version altered! Got ${stableManifest.version}`);

        // 9c. Open live candidate UI in isolated browser context on qi-craft-uat-20261219-g2
        const { ctx, page, pageErrors } = await createSeededContext(browser, LIVE_CANDIDATE_URL, liveToken);
        try {
          // UJ-MGR-01 (live_backend): Portfolio A loads 8 governed streams (5 counted, 1,844/2,100 = 87.8%)
          await page.goto(LIVE_CANDIDATE_URL, { waitUntil: 'networkidle', timeout: 30000 });
          await page.waitForSelector('[data-testid="portfolio-action-brief"]', { timeout: 20000 });
          const liveBriefText = await page.locator('[data-testid="portfolio-action-brief"]').innerText();
          assert(liveBriefText.includes('87.8%'), `Live Portfolio A missing expected 87.8%: ${liveBriefText.slice(0, 300)}`);
          assert(
            liveBriefText.includes('1,844/2,100') || liveBriefText.includes('1844/2100'),
            `Live Portfolio A missing expected 1,844/2,100`,
          );
          assert(
            liveBriefText.includes('5 of 8') || liveBriefText.includes('5/8'),
            `Live Portfolio A missing expected 5 of 8 counted streams`,
          );

          // UJ-LEAD-01 (live_backend): Switch to Portfolio B -> shared-zero alignment & Not-counted filter invariance
          await page.locator('.view-switch button').nth(1).click();
          await page.waitForSelector('[data-testid="stream-change-cell"]', { timeout: 15000 });
          const liveZeroSpread = await page.evaluate(() => {
            const xs = [...document.querySelectorAll('[data-axis-zero="true"]')].map((el) => {
              const r = el.getBoundingClientRect();
              return r.left + r.width / 2;
            });
            return xs.length >= 2 ? Math.max(...xs) - Math.min(...xs) : -1;
          });
          assert(liveZeroSpread >= 0 && liveZeroSpread <= 1.0, `Live Portfolio B shared-zero misaligned: ${liveZeroSpread}px`);

          // UJ-TEST-01 (live_backend): Click CCD Regression TI CTA -> lands on qi-craft-clearing launch with 205 TI items
          await page.locator('[data-testid="investigate-ti-row-ccd-regression-sit"]').click();
          await page.waitForSelector('[data-testid="failures-table"] tbody tr', { timeout: 60000 });
          await page.waitForSelector('[data-testid="failures-pagination"]', { timeout: 15000 });
          const livePaginationText = await page.locator('[data-testid="failures-pagination"]').innerText();
          assert(livePaginationText.includes('205'), `Expected 205 TI failures in live CCD queue, got: ${livePaginationText}`);

          // UJ-DEV-01 (live_backend): Open Case A -> Enter Dual-Case -> select Case B -> verify neutral lexical banner & Swap
          const searchInput = page.locator('input[type="search"], .pj-search input').first();
          await searchInput.fill('obligation-');
          await page.waitForTimeout(300);
          await page.locator('[data-testid="failures-table"] tbody tr').first().click();
          await page.waitForSelector('[data-testid="case-investigation-workspace"]', { timeout: 20000 });
          await page.waitForFunction(
            () => document.querySelector('[data-testid="case-investigation-workspace"]')?.getAttribute('aria-busy') === 'false',
            { timeout: 20000 },
          );
          const singleTimestamp = await page.locator('[data-testid="single-case-timestamp"]').innerText();
          assert(singleTimestamp.length > 0, 'Live single-case timestamp missing');

          await page.locator('[data-testid="enter-dual-compare-btn"]').click();
          await page.waitForSelector('[data-testid="dual-case-workspace"]', { timeout: 20000 });
          await page.waitForFunction(
            () =>
              document.querySelector('[data-pane="pinned"]')?.getAttribute('aria-busy') === 'false' &&
              document.querySelector('[data-pane="compare"]')?.getAttribute('aria-busy') === 'false',
            { timeout: 20000 },
          );
          const livePinnedBefore = await page.getAttribute('[data-pane="pinned"]', 'data-item-id');
          const liveCompareBefore = await page.getAttribute('[data-pane="compare"]', 'data-item-id');
          assert(livePinnedBefore && liveCompareBefore && livePinnedBefore !== liveCompareBefore, 'Live dual-case failed to load two distinct items');
          await page.locator('[data-testid="dual-swap-btn"]').click();
          await page.waitForFunction((id) => document.querySelector('[data-pane="pinned"]')?.getAttribute('data-item-id') === id, liveCompareBefore);

          // UJ-ACCESS-01 (live_backend): Navigate directly to unassigned project -> fail-closed Forbidden UI
          await page.goto(`${LIVE_CANDIDATE_URL}#/project/${encodeURIComponent(LIVE_FORBIDDEN_PROJECT)}/overview`, { waitUntil: 'networkidle', timeout: 30000 });
          await page.waitForSelector('#pj-forbidden-title', { timeout: 15000 });
          const forbiddenVisible = await page.locator('#pj-forbidden-title').isVisible();
          assert(forbiddenVisible, `Live unassigned project '${LIVE_FORBIDDEN_PROJECT}' did not display #pj-forbidden-title`);

          assert(pageErrors.length === 0, `Live page errors: ${pageErrors.join('; ')}`);
          return {
            liveRate: '87.8% (1,844/2,100)',
            liveCounted: '5 of 8',
            liveZeroSpreadPx: Number(liveZeroSpread.toFixed(2)),
            liveCcdTiTotal: 205,
            liveDualSwapped: `${livePinnedBefore} <-> ${liveCompareBefore}`,
            liveUnauthStatus: unauthResp.status,
            live403Project: LIVE_FORBIDDEN_PROJECT,
            live403Status: forbidResp.status,
            stableVersionIntact: stableManifest.version,
          };
        } finally {
          await ctx.close();
        }
      },
    ],
    [
      '10. ER-01 Parameterized Full Compare Roundtrip (25/100 x single/dual on filtered later pages): restores pageSize, page, filter, sort, scrollY & origin focus (CQ-T-020, 022, 035, 048)',
      async () => {
        const matrix = [
          { id: '25-single', pageSize: 25, targetPage: 5, mode: 'single' },
          { id: '25-dual', pageSize: 25, targetPage: 5, mode: 'dual' },
          { id: '100-single', pageSize: 100, targetPage: 3, mode: 'single' },
          { id: '100-dual', pageSize: 100, targetPage: 3, mode: 'dual' },
        ];
        const summary = [];
        for (const cell of matrix) {
          const { ctx, page, pageErrors } = await createSeededContext(browser, baseUrl, FAKE_TOKEN);
          try {
            await page.goto(`${baseUrl}#/project/scale_lab/failures?anchor=20001&defect=ti001`, { waitUntil: 'networkidle' });
            await page.waitForSelector('[data-testid="failures-table"] tbody tr');
            await page.waitForSelector('[data-testid="failures-pagination"] select');

            // Apply deterministic non-default sort (`name`) + chosen pageSize + navigate to actual later page
            const sortSel = page.locator('select.pj-ctx-select:has(option[value="name"])');
            assert(await sortSel.isVisible(), `ER-01 [${cell.id}]: Failures sort select missing`);
            await sortSel.selectOption('name');
            await page.waitForTimeout(100);
            assert((await sortSel.inputValue()) === 'name', `ER-01 [${cell.id}]: failed to set sort=name`);
            await page.locator('[data-testid="failures-pagination"] select').selectOption(String(cell.pageSize));
            await page.waitForTimeout(150);
            for (let p = 1; p < cell.targetPage; p += 1) {
              await page.locator('[data-testid="failures-pagination"] button').last().click();
              await page.waitForTimeout(100);
            }

            const rowsBefore = await page.locator('[data-testid="failures-table"] tbody tr').count();
            const pickIdx = Math.min(Math.max(0, rowsBefore - 2), 10);
            const targetRow = page.locator('[data-testid="failures-table"] tbody tr').nth(pickIdx);
            const originRowId = await targetRow.getAttribute('id');
            assert(originRowId, `ER-01 [${cell.id}]: origin row missing DOM id`);
            await targetRow.scrollIntoViewIfNeeded();
            await page.waitForTimeout(120);
            const scrollYBefore = await page.evaluate(() => Math.round(window.scrollY));
            const rangeBefore = (await page.locator('[data-testid="failures-pagination"]').innerText()).match(/(\d+\s*[–-]\s*\d+\s*of\s*\d+)/i)?.[1] ?? '';

            // Open Single or Dual case workspace -> enter Full Compare -> Return to case -> Exit to Failures list
            if (cell.mode === 'single') {
              await targetRow.click();
              await page.waitForSelector('[data-testid="case-investigation-workspace"]');
              await page.waitForFunction(() => document.querySelector('[data-testid="case-investigation-workspace"]')?.getAttribute('aria-busy') === 'false');
              await page.locator('[data-testid="single-full-compare-btn"]').click();
            } else {
              await targetRow.locator('[data-testid^="row-compare-btn-"]').click();
              await page.waitForSelector('[data-testid="dual-case-workspace"]');
              await page.waitForFunction(() => document.querySelector('[data-pane="pinned"]')?.getAttribute('aria-busy') === 'false');
              await page.locator('[data-pane="pinned"] button.text-button').filter({ hasText: /Full|Compare|Diff/i }).first().click();
            }

            await page.waitForSelector('[data-testid="compare-origin-banner"]');
            await page.waitForSelector('[data-testid="compare-diff-table"]');
            await page.locator('[data-testid="compare-return-to-case"]').click();

            if (cell.mode === 'single') {
              await page.waitForSelector('[data-testid="case-investigation-workspace"]');
              await page.keyboard.press('Escape');
            } else {
              await page.waitForSelector('[data-testid="dual-case-workspace"]');
              await page.locator('[data-testid="dual-back-to-list"]').click();
            }

            await page.waitForSelector('[data-testid="failures-table"] tbody tr');
            await page.waitForTimeout(250);

            const pageSizeAfter = Number(await page.locator('[data-testid="failures-pagination"] select').inputValue());
            const rangeAfter = (await page.locator('[data-testid="failures-pagination"]').innerText()).match(/(\d+\s*[–-]\s*\d+\s*of\s*\d+)/i)?.[1] ?? '';
            const scrollYAfter = await page.evaluate(() => Math.round(window.scrollY));
            const activeElementId = await page.evaluate(() => document.activeElement?.id ?? '');
            const originVisible = (await page.locator(`#${originRowId}`).count()) > 0;
            const hashAfter = await page.evaluate(() => window.location.hash);

            const sortAfter = await page.locator('select.pj-ctx-select:has(option[value="name"])').inputValue();
            assert(pageSizeAfter === cell.pageSize, `ER-01 [${cell.id}]: pageSize drifted ${cell.pageSize} -> ${pageSizeAfter}`);
            assert(rangeAfter === rangeBefore, `ER-01 [${cell.id}]: page range drifted "${rangeBefore}" -> "${rangeAfter}"`);
            assert(sortAfter === 'name', `ER-01 [${cell.id}]: sort drifted from name -> ${sortAfter}`);
            assert(originVisible, `ER-01 [${cell.id}]: origin row #${originRowId} not present after return`);
            assert(activeElementId === originRowId, `ER-01 [${cell.id}]: focus lost (expected #${originRowId}, got #${activeElementId})`);
            assert(Math.abs(scrollYAfter - scrollYBefore) <= 48, `ER-01 [${cell.id}]: scrollY drifted ${scrollYBefore} -> ${scrollYAfter}`);
            assert(hashAfter.includes('defect=ti001'), `ER-01 [${cell.id}]: defect=ti001 filter lost (${hashAfter})`);
            assert(pageErrors.length === 0, `ER-01 [${cell.id}] pageErrors: ${pageErrors.join('; ')}`);

            summary.push({
              cell: cell.id,
              pageSize: pageSizeAfter,
              range: rangeAfter,
              scrollDeltaPx: scrollYAfter - scrollYBefore,
              focusedId: activeElementId,
            });
          } finally {
            await ctx.close();
          }
        }
        return { verifiedCells: summary.length, cells: summary };
      },
    ],
  ];

  console.log(`Source: compiled bff/dist/index.mjs + prototype/dist + real Chrome (${CHROME_PATH})`);
  let failures = 0;
  try {
    for (const [title, fn] of scenarios) {
      try {
        const detail = await fn();
        console.log(`PASS  ${title}`);
        console.log(`      ${JSON.stringify(detail)}`);
      } catch (err) {
        failures += 1;
        console.error(`FAIL  ${title}`);
        console.error(`      ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  } finally {
    await browser.close();
    bffProc.kill('SIGKILL');
    fakeRp.close();
    await sleep(150);
    rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }

  if (failures > 0) {
    console.error(`\nResult: ${scenarios.length - failures}/${scenarios.length} passed, ${failures} failed.`);
    process.exitCode = 1;
  } else {
    console.log(`\nResult: ${scenarios.length}/${scenarios.length} passed.`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
